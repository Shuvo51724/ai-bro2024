import { supabase } from '@/integrations/supabase/client';

/**
 * Shared, deduped fetch for the current user's conversation_participants list.
 * Multiple hooks (global message notifications, audio call signaling, etc.)
 * need the same data on startup — without this they each fire the request,
 * and React StrictMode in dev doubles the request count again.
 */

let cache: { userId: string; ids: string[]; at: number } | null = null;
let inflight: Promise<string[]> | null = null;
const TTL_MS = 30 * 1000;

export async function getMyConversationIds(userId: string): Promise<string[]> {
  const now = Date.now();
  if (cache && cache.userId === userId && now - cache.at < TTL_MS) {
    return cache.ids;
  }
  if (inflight) return inflight;
  inflight = (async () => {
    const { data } = await supabase
      .from('conversation_participants')
      .select('conversation_id')
      .eq('user_id', userId);
    const ids = Array.from(new Set((data || []).map((d) => d.conversation_id)));
    cache = { userId, ids, at: Date.now() };
    return ids;
  })().finally(() => { inflight = null; });
  return inflight;
}

export function invalidateMyConversationIds() {
  cache = null;
}