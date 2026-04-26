import { useCallback, useEffect, useState } from 'react';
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

export const useNotificationPreferences = () => {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULTS);
  const [loading, setLoading] = useState(true);

  // Load + subscribe
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const load = async () => {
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
        // Row missing — create defaults
        await supabase.from('notification_preferences').insert({ user_id: user.id });
      }
      setLoading(false);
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
  }, [user]);

  const update = useCallback(
    async (partial: Partial<NotificationPrefs>) => {
      if (!user) return;
      setPrefs((p) => ({ ...p, ...partial }));
      await supabase
        .from('notification_preferences')
        .upsert({ user_id: user.id, ...partial }, { onConflict: 'user_id' });
    },
    [user],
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