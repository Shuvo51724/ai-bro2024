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
export const useInAppNotifications = (options?: { enabled?: boolean }) => {
  const enabled = options?.enabled ?? true;
  const { user } = useAuth();
  const { prefs } = useNotificationPreferences();
  const { showNotification } = useNotifications();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [unreadCountServer, setUnreadCountServer] = useState(0);
  const [hasLoadedList, setHasLoadedList] = useState(false);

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

    const loadList = async () => {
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
        setHasLoadedList(true);
      }
    };

    const loadCount = async () => {
      const { count } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('read', false);
      if (!cancelled) setUnreadCountServer(count || 0);
    };

    if (enabled && !hasLoadedList) {
      void loadList();
    } else if (!hasLoadedList) {
      void loadCount();
    }

    const channel = supabase
      .channel(`notifications-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        async (payload) => {
          const row = payload.new as AppNotification;
          // Only enrich + insert into the list if we've actually loaded it.
          // Otherwise just bump the lightweight unread badge counter.
          if (hasLoadedList) {
            const [enriched] = await enrich([row]);
            setNotifications((prev) => [enriched, ...prev].slice(0, 50));
          } else {
            setUnreadCountServer((c) => c + 1);
          }
          if (prefs.enabled) {
            const actorName = row.actor_id ? 'Someone' : 'Someone';
            const titleMap: Record<string, string> = {
              post_like: `${actorName} liked your post`,
              post_comment: `${actorName} commented on your post`,
              comment_reaction: `${actorName} reacted to your comment`,
              story_view: `${actorName} viewed your story`,
              story_reaction: `${actorName} reacted to your story`,
              message_mention: `${actorName} mentioned you`,
            };
            const title = titleMap[row.type] || `${actorName} sent you a notification`;
            const body = row.preview || row.emoji || '';
            if (prefs.desktop) {
              showNotification(title, {
                body,
                tag: `notif-${row.id}`,
                icon: '/placeholder.svg',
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
          if (!hasLoadedList && row.read) {
            setUnreadCountServer((c) => Math.max(0, c - 1));
          }
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [user, enabled, hasLoadedList, enrich, prefs, showNotification]);

  const unreadCount = useMemo(
    () => (hasLoadedList ? notifications.filter((n) => !n.read).length : unreadCountServer),
    [hasLoadedList, notifications, unreadCountServer],
  );

  const markRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    await supabase.from('notifications').update({ read: true }).eq('id', id);
    setUnreadCountServer((c) => Math.max(0, c - 1));
  }, []);

  const markAllRead = useCallback(async () => {
    if (!user) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await supabase.from('notifications').update({ read: true }).eq('user_id', user.id).eq('read', false);
    setUnreadCountServer(0);
  }, [user]);

  return { notifications, loading, unreadCount, markRead, markAllRead };
};