import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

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
  }, [user, enrich]);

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