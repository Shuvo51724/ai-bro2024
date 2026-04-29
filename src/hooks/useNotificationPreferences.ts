import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export interface NotificationPrefs {
  enabled: boolean;
  mentions_only: boolean;
  sound: boolean;
  desktop: boolean;
  muted_conversations: string[];
}

const DEFAULTS: NotificationPrefs = {
  enabled: true,
  mentions_only: false,
  sound: true,
  desktop: true,
  muted_conversations: [],
};

interface NotificationPrefsContextValue {
  prefs: NotificationPrefs;
  loading: boolean;
  update: (partial: Partial<NotificationPrefs>) => Promise<void>;
  toggleMute: (conversationId: string) => Promise<boolean>;
  isMuted: (conversationId: string) => boolean;
}

const NotificationPrefsContext = createContext<NotificationPrefsContextValue | null>(null);

const useNotificationPrefsInternal = (): NotificationPrefsContextValue => {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULTS);
  const [loading, setLoading] = useState(true);

  // Load + subscribe
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const load = async () => {
      try {
        const { data } = await supabase
          .from('notification_preferences')
          .select('enabled, mentions_only, sound, desktop, muted_conversations')
          .eq('user_id', user.id)
          .maybeSingle();
        if (cancelled) return;
        if (data) {
          setPrefs({
            enabled: data.enabled,
            mentions_only: data.mentions_only,
            sound: data.sound,
            desktop: data.desktop,
            muted_conversations: (data.muted_conversations as string[]) || [],
          });
        } else {
          await supabase.from('notification_preferences').insert({ user_id: user.id });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();

    const channel = supabase
      .channel(`notif-prefs-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notification_preferences', filter: `user_id=eq.${user.id}` },
        (payload) => {
          const row = payload.new as Partial<NotificationPrefs> | null;
          if (row) {
            setPrefs((p) => ({
              ...p,
              ...row,
              muted_conversations: (row.muted_conversations as string[]) ?? p.muted_conversations,
            }));
          }
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const update = useCallback(
    async (partial: Partial<NotificationPrefs>) => {
      if (!user) return;
      setPrefs((p) => ({ ...p, ...partial }));
      await supabase
        .from('notification_preferences')
        .upsert({ user_id: user.id, ...partial }, { onConflict: 'user_id' });
    },
    [user?.id],
  );

  const toggleMute = useCallback(
    async (conversationId: string) => {
      const isMuted = prefs.muted_conversations.includes(conversationId);
      const next = isMuted
        ? prefs.muted_conversations.filter((id) => id !== conversationId)
        : [...prefs.muted_conversations, conversationId];
      await update({ muted_conversations: next });
      return !isMuted;
    },
    [prefs.muted_conversations, update],
  );

  const isMuted = useCallback(
    (conversationId: string) => prefs.muted_conversations.includes(conversationId),
    [prefs.muted_conversations],
  );

  return { prefs, loading, update, toggleMute, isMuted };
};

export const NotificationPrefsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const value = useNotificationPrefsInternal();
  return React.createElement(NotificationPrefsContext.Provider, { value }, children);
};

/**
 * Reads notification preferences from the shared provider so we only
 * fetch + subscribe once per signed-in user instead of in every consumer.
 */
export const useNotificationPreferences = (): NotificationPrefsContextValue => {
  const ctx = useContext(NotificationPrefsContext);
  if (ctx) return ctx;
  // Fallback for legacy mounting — still works, just not shared.
  return useNotificationPrefsInternal();
};