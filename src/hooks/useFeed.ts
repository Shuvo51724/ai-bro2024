import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface FeedAuthor {
  user_id: string;
  username: string;
  avatar_url: string | null;
  unique_id: string | null;
}

export interface FeedReaction {
  user_id: string;
  emoji: string;
}

export interface FeedMedia {
  url: string;
  type: 'image' | 'video';
  duration_seconds: number | null;
}

export interface FeedPost {
  id: string;
  user_id: string;
  caption: string | null;
  media_url: string;
  media_type: 'image' | 'video';
  duration_seconds: number | null;
  created_at: string;
  edited_at: string | null;
  media: FeedMedia[];
  author: FeedAuthor | null;
  reactions: FeedReaction[];
  comment_count: number;
}

const PAGE_SIZE = 20;

/**
 * Loads posts (newest first), enriches with author + reactions + comment counts,
 * and keeps everything in sync via realtime channels.
 */
export const useFeed = () => {
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);

  const enrich = useCallback(async (rows: any[]): Promise<FeedPost[]> => {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const userIds = Array.from(new Set(rows.map((r) => r.user_id)));

    const [authorsRes, reactionsRes, commentsRes, mediaRes] = await Promise.all([
      supabase.from('profiles').select('user_id, username, avatar_url, unique_id').in('user_id', userIds),
      supabase.from('post_reactions').select('post_id, user_id, emoji').in('post_id', ids),
      supabase.from('post_comments').select('post_id').in('post_id', ids),
      supabase.from('post_media').select('post_id, media_url, media_type, duration_seconds, position').in('post_id', ids).order('position', { ascending: true }),
    ]);

    const authorMap = new Map((authorsRes.data || []).map((a: any) => [a.user_id, a]));
    const reactionsByPost = new Map<string, FeedReaction[]>();
    (reactionsRes.data || []).forEach((r: any) => {
      const arr = reactionsByPost.get(r.post_id) || [];
      arr.push({ user_id: r.user_id, emoji: r.emoji });
      reactionsByPost.set(r.post_id, arr);
    });
    const commentCountByPost = new Map<string, number>();
    (commentsRes.data || []).forEach((c: any) => {
      commentCountByPost.set(c.post_id, (commentCountByPost.get(c.post_id) || 0) + 1);
    });
    const mediaByPost = new Map<string, FeedMedia[]>();
    (mediaRes.data || []).forEach((m: any) => {
      const arr = mediaByPost.get(m.post_id) || [];
      arr.push({ url: m.media_url, type: m.media_type, duration_seconds: m.duration_seconds });
      mediaByPost.set(m.post_id, arr);
    });

    return rows.map((r) => {
      const media = mediaByPost.get(r.id) || (r.media_url ? [{ url: r.media_url, type: r.media_type, duration_seconds: r.duration_seconds }] : []);
      return {
        id: r.id,
        user_id: r.user_id,
        caption: r.caption,
        media_url: media[0]?.url ?? r.media_url,
        media_type: (media[0]?.type ?? r.media_type) as 'image' | 'video',
        duration_seconds: media[0]?.duration_seconds ?? r.duration_seconds,
        created_at: r.created_at,
        edited_at: r.edited_at ?? null,
        media,
        author: (authorMap.get(r.user_id) as any) ?? null,
        reactions: reactionsByPost.get(r.id) || [],
        comment_count: commentCountByPost.get(r.id) || 0,
      };
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from('posts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    const rows = data || [];
    // 1) Show posts immediately with bare data so the feed paints fast.
    const bare: FeedPost[] = rows.map((r: any) => ({
      id: r.id,
      user_id: r.user_id,
      caption: r.caption,
      media_url: r.media_url,
      media_type: r.media_type as 'image' | 'video',
      duration_seconds: r.duration_seconds,
      created_at: r.created_at,
      edited_at: r.edited_at ?? null,
      media: r.media_url ? [{ url: r.media_url, type: r.media_type, duration_seconds: r.duration_seconds }] : [],
      author: null,
      reactions: [],
      comment_count: 0,
    }));
    setPosts(bare);
    setInitialLoading(false);
    // 2) Enrich in background and patch in.
    const enriched = await enrich(rows);
    setPosts(enriched);
    setLoading(false);
  }, [enrich]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel('feed-posts')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, async (payload) => {
        const [post] = await enrich([payload.new]);
        setPosts((prev) => (prev.some((p) => p.id === post.id) ? prev : [post, ...prev]));
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'posts' }, (payload) => {
        const id = (payload.old as any)?.id;
        if (id) setPosts((prev) => prev.filter((p) => p.id !== id));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'posts' }, async (payload) => {
        const id = (payload.new as any)?.id;
        if (!id) return;
        const { data } = await supabase.from('posts').select('*').eq('id', id).maybeSingle();
        if (!data) return;
        const [updated] = await enrich([data]);
        setPosts((prev) => prev.map((p) => (p.id === id ? { ...updated, reactions: p.reactions, comment_count: p.comment_count } : p)));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_media' }, async (payload) => {
        const row: any = payload.new || payload.old;
        const postId = row?.post_id;
        if (!postId) return;
        const { data } = await supabase.from('post_media').select('post_id, media_url, media_type, duration_seconds, position').eq('post_id', postId).order('position', { ascending: true });
        const media: FeedMedia[] = (data || []).map((m: any) => ({ url: m.media_url, type: m.media_type, duration_seconds: m.duration_seconds }));
        setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, media, media_url: media[0]?.url ?? p.media_url, media_type: (media[0]?.type ?? p.media_type) as 'image' | 'video' } : p)));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_reactions' }, (payload) => {
        const row: any = payload.new || payload.old;
        if (!row?.post_id) return;
        setPosts((prev) =>
          prev.map((p) => {
            if (p.id !== row.post_id) return p;
            let next = p.reactions;
            if (payload.eventType === 'DELETE') {
              next = next.filter((r) => r.user_id !== row.user_id);
            } else if (payload.eventType === 'INSERT') {
              next = [...next.filter((r) => r.user_id !== row.user_id), { user_id: row.user_id, emoji: row.emoji }];
            } else if (payload.eventType === 'UPDATE') {
              next = next.map((r) => (r.user_id === row.user_id ? { user_id: row.user_id, emoji: row.emoji } : r));
            }
            return { ...p, reactions: next };
          }),
        );
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, (payload) => {
        const row: any = payload.new || payload.old;
        if (!row?.post_id) return;
        setPosts((prev) =>
          prev.map((p) => {
            if (p.id !== row.post_id) return p;
            const delta = payload.eventType === 'INSERT' ? 1 : payload.eventType === 'DELETE' ? -1 : 0;
            return { ...p, comment_count: Math.max(0, p.comment_count + delta) };
          }),
        );
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [load, enrich]);

  return { posts, loading, initialLoading, reload: load };
};