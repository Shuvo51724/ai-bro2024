import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { playNotifySound } from '@/lib/notification-sound';
import { useNotificationPreferences } from './useNotificationPreferences';
import { useNotifications } from './useNotifications';

export interface AppNotification {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: 'post_like' | 'post_comment' | 'story_view' | 'story_reaction' | 'message_mention' | 'comment_reaction';
  post_id: string | null;
  comment_id: string | null;
  story_id: string | null;
  message_id: string | null;
  conversation_id: string | null;
  emoji: string | null;
  preview: string | null;
  read: boolean;
  created_at: string;
  actor?: { username: string; avatar_url: string | null } | null;
}

/**
 * Loads the current user's in-app notifications and keeps them live via
 * postgres_changes. Exposes helpers for marking individual or all notifications
 * as read.
 */
export const useInAppNotifications = () => {
  const { user } = useAuth();
  const { prefs } = useNotificationPreferences();
  const { showNotification } = useNotifications();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  const enrich = useCallback(async (rows: AppNotification[]) => {
    const actorIds = Array.from(new Set(rows.map((r) => r.actor_id).filter((x): x is string => !!x)));
    if (!actorIds.length) return rows;
    const { data: profiles } = await supabase
      .from('profiles')
      .select('user_id, username, avatar_url')
      .in('user_id', actorIds);
    const map = new Map((profiles || []).map((p) => [p.user_id, p]));
    return rows.map((r) => ({
      ...r,
      actor: r.actor_id ? (map.get(r.actor_id) as any) ?? null : null,
    }));
  }, []);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      setLoading(false);
      return;
    }
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      const { data } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);
      if (cancelled) return;
      const enriched = await enrich((data || []) as AppNotification[]);
      if (!cancelled) {
        setNotifications(enriched);
        setLoading(false);
      }
    };
    load();

    const channel = supabase
      .channel(`notifications-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        async (payload) => {
          const row = payload.new as AppNotification;
          const [enriched] = await enrich([row]);
          setNotifications((prev) => [enriched, ...prev].slice(0, 50));
          if (prefs.enabled) {
            const actorName = enriched.actor?.username || 'Someone';
            const titleMap: Record<string, string> = {
              post_like: `${actorName} liked your post`,
              post_comment: `${actorName} commented on your post`,
              comment_reaction: `${actorName} reacted to your comment`,
              story_view: `${actorName} viewed your story`,
              story_reaction: `${actorName} reacted to your story`,
              message_mention: `${actorName} mentioned you`,
            };
            const title = titleMap[enriched.type] || `${actorName} sent you a notification`;
            const body = enriched.preview || enriched.emoji || '';
            if (prefs.desktop) {
              showNotification(title, {
                body,
                tag: `notif-${enriched.id}`,
                icon: enriched.actor?.avatar_url || '/placeholder.svg',
              });
            }
            if (prefs.sound) playNotifySound();
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => {
          const row = payload.new as AppNotification;
          setNotifications((prev) => prev.map((n) => (n.id === row.id ? { ...n, ...row } : n)));
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [user, enrich, prefs, showNotification]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const markRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    await supabase.from('notifications').update({ read: true }).eq('id', id);
  }, []);

  const markAllRead = useCallback(async () => {
    if (!user) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await supabase.from('notifications').update({ read: true }).eq('user_id', user.id).eq('read', false);
  }, [user]);

  return { notifications, loading, unreadCount, markRead, markAllRead };
};