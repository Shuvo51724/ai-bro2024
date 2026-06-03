import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

  // Keep latest prefs / notifier in refs so the realtime subscription effect
  // does NOT re-run (and tear down the channel) every time they change.
  const prefsRef = useRef(prefs);
  const showNotificationRef = useRef(showNotification);
  useEffect(() => { prefsRef.current = prefs; }, [prefs]);
  useEffect(() => { showNotificationRef.current = showNotification; }, [showNotification]);

  // One-shot initial load — fires only when the sheet opens for the first time
  // (enabled=true) or once for the badge count. Independent of the realtime
  // subscription so prefs/showNotification changes never re-trigger it.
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
    return () => { cancelled = true; };
  }, [user, enabled, hasLoadedList, enrich]);

  // Realtime subscription — created ONCE per user.id. Reads latest prefs /
  // notifier via refs so notification-preference toggles don't recreate it.
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`notifications-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        async (payload) => {
          const row = payload.new as AppNotification;
          // Always bump the badge counter; also push into the list if loaded.
          setUnreadCountServer((c) => c + 1);
          setNotifications((prev) => {
            // If list hasn't been loaded yet, leave it empty — the lazy load
            // path will fetch it when the user opens the sheet.
            if (prev.length === 0 && !prev.some((n) => n.id === row.id)) return prev;
            return [row, ...prev].slice(0, 50);
          });
          // Enrich asynchronously without blocking.
          void enrich([row]).then(([e]) => {
            setNotifications((prev) => prev.map((n) => (n.id === e.id ? e : n)));
          });
          const currentPrefs = prefsRef.current;
          if (currentPrefs.enabled) {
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
            if (currentPrefs.desktop) {
              showNotificationRef.current(title, {
                body,
                tag: `notif-${row.id}`,
                icon: '/placeholder.svg',
              });
            }
            if (currentPrefs.sound) playNotifySound();
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => {
          const row = payload.new as AppNotification;
          setNotifications((prev) => prev.map((n) => (n.id === row.id ? { ...n, ...row } : n)));
          if (row.read) setUnreadCountServer((c) => Math.max(0, c - 1));
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, enrich]);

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