import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';

export interface ReactionRow {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
}

export interface AggregatedReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  userIds: string[];
}

/**
 * Manages message reactions for a conversation.
 * - Loads all reactions for messages in the conversation up-front.
 * - Subscribes to realtime INSERT/DELETE on message_reactions, filtering by
 *   known message ids (postgres_changes can't filter by a join).
 * - Optimistic toggle so the UI feels instant.
 */
export function useMessageReactions(conversationId: string | null | undefined) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<ReactionRow[]>([]);
  const knownMessageIds = useRef<Set<string>>(new Set());

  const [trackedIds, setTrackedIds] = useState<string[]>([]);

  // ChatView calls this with the currently-rendered message ids. We refetch
  // reactions for exactly that set instead of the entire conversation history.
  const trackMessageIds = useCallback((ids: string[]) => {
    const set = knownMessageIds.current;
    let changed = false;
    for (const id of ids) {
      // Skip optimistic temp ids (e.g. "tmp-…") — they aren't valid uuids.
      if (!id || id.startsWith('tmp-')) continue;
      if (!set.has(id)) { set.add(id); changed = true; }
    }
    if (changed) setTrackedIds(Array.from(set));
  }, []);

  // Reset known set when switching conversations.
  useEffect(() => {
    knownMessageIds.current = new Set();
    setTrackedIds([]);
    setRows([]);
  }, [conversationId]);

  // Fetch reactions for the tracked message ids only.
  useEffect(() => {
    if (!conversationId || trackedIds.length === 0) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('message_reactions')
        .select('id, message_id, user_id, emoji')
        .in('message_id', trackedIds);
      if (cancelled) return;
      if (error) {
        console.error('[reactions] fetch failed', error);
        return;
      }
      setRows(data || []);
    })();
    return () => { cancelled = true; };
  }, [conversationId, trackedIds]);

  // Realtime subscription scoped to the *currently tracked* message ids using
  // postgres_changes `in.()` filter, so we don't receive every reaction in the DB.
  // Re-subscribe only when the tracked window actually changes (key: first+last+count).
  const trackedKey = trackedIds.length
    ? `${trackedIds[0]}|${trackedIds[trackedIds.length - 1]}|${trackedIds.length}`
    : '';

  useEffect(() => {
    if (!conversationId || trackedIds.length === 0) return;

    // postgres_changes filter format: `column=in.(uuid1,uuid2,...)`
    const filter = `message_id=in.(${trackedIds.join(',')})`;

    const channel = supabase
      .channel(`reactions-${conversationId}-${trackedIds.length}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'message_reactions', filter },
        (payload) => {
          const r = payload.new as ReactionRow;
          setRows((prev) => {
            const filtered = prev.filter(
              (x) => !(x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji),
            );
            return [...filtered, r];
          });
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'message_reactions', filter },
        (payload) => {
          const r = payload.old as Partial<ReactionRow>;
          if (!r.id) return;
          setRows((prev) => prev.filter((x) => x.id !== r.id));
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, trackedKey]);

  const reactionsByMessage = useMemo(() => {
    const out: Record<string, AggregatedReaction[]> = {};
    const buckets = new Map<string, Map<string, ReactionRow[]>>();
    for (const r of rows) {
      let byEmoji = buckets.get(r.message_id);
      if (!byEmoji) {
        byEmoji = new Map();
        buckets.set(r.message_id, byEmoji);
      }
      const arr = byEmoji.get(r.emoji) || [];
      arr.push(r);
      byEmoji.set(r.emoji, arr);
    }
    for (const [msgId, byEmoji] of buckets) {
      const list: AggregatedReaction[] = [];
      for (const [emoji, arr] of byEmoji) {
        list.push({
          emoji,
          count: arr.length,
          reactedByMe: !!user && arr.some((r) => r.user_id === user.id),
          userIds: arr.map((r) => r.user_id),
        });
      }
      list.sort((a, b) => b.count - a.count);
      out[msgId] = list;
    }
    return out;
  }, [rows, user]);

  const toggle = useCallback(
    async (messageId: string, emoji: string) => {
      if (!user) return;
      const existing = rows.find(
        (r) => r.message_id === messageId && r.user_id === user.id && r.emoji === emoji,
      );
      if (existing) {
        // Optimistic remove
        setRows((prev) => prev.filter((r) => r.id !== existing.id));
        const { error } = await supabase
          .from('message_reactions')
          .delete()
          .match({ message_id: messageId, user_id: user.id, emoji });
        if (error) {
          setRows((prev) => [...prev, existing]);
          toast({ title: 'Could not remove reaction', description: error.message, variant: 'destructive' });
        }
      } else {
        // Optimistic add with synthetic id
        const tempId = `tmp-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
        const optimistic: ReactionRow = { id: tempId, message_id: messageId, user_id: user.id, emoji };
        knownMessageIds.current.add(messageId);
        setRows((prev) => [...prev, optimistic]);
        const { data, error } = await supabase
          .from('message_reactions')
          .insert({ message_id: messageId, user_id: user.id, emoji })
          .select('id, message_id, user_id, emoji')
          .single();
        if (error) {
          setRows((prev) => prev.filter((r) => r.id !== tempId));
          toast({ title: 'Could not add reaction', description: error.message, variant: 'destructive' });
          return;
        }
        if (data) {
          // Replace synthetic with real row (and dedupe in case realtime arrived first)
          setRows((prev) => {
            const withoutTemp = prev.filter((r) => r.id !== tempId);
            const withoutDupe = withoutTemp.filter(
              (r) => !(r.message_id === data.message_id && r.user_id === data.user_id && r.emoji === data.emoji),
            );
            return [...withoutDupe, data as ReactionRow];
          });
        }
      }
    },
    [rows, user, toast],
  );

  return { reactionsByMessage, toggle, trackMessageIds };
}