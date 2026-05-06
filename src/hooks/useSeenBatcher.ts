import { useCallback, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { logDebug } from '@/lib/debug-bus';

/**
 * Batches `message_seen_by` upserts to one network call per ~300ms window
 * instead of one per incoming message. Also caches the session check.
 */
let cachedHasSession: boolean | null = null;
let cachedAt = 0;
const SESSION_TTL_MS = 30_000;

const checkSession = async (): Promise<boolean> => {
  const now = Date.now();
  if (cachedHasSession !== null && now - cachedAt < SESSION_TTL_MS) {
    return cachedHasSession;
  }
  try {
    const { data } = await supabase.auth.getSession();
    cachedHasSession = !!data?.session;
    cachedAt = now;
  } catch {
    cachedHasSession = false;
    cachedAt = now;
  }
  return cachedHasSession;
};

// Invalidate cache on auth state changes.
supabase.auth.onAuthStateChange(() => {
  cachedHasSession = null;
  cachedAt = 0;
});

export function useSeenBatcher() {
  const { user } = useAuth();
  const pendingRef = useRef<Set<string>>(new Set());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    timerRef.current = null;
    if (!user || pendingRef.current.size === 0) return;
    const ids = Array.from(pendingRef.current);
    pendingRef.current.clear();

    const ok = await checkSession();
    if (!ok) {
      logDebug('auth', 'useSeenBatcher.flush', 'no session, skipping');
      return;
    }

    const rows = ids.map((id) => ({ message_id: id, user_id: user.id }));
    const { error } = await supabase
      .from('message_seen_by')
      .upsert(rows, { onConflict: 'message_id,user_id', ignoreDuplicates: true });
    if (error) {
      logDebug('error', 'useSeenBatcher.flush', `upsert failed (${ids.length}): ${error.message}`);
    } else {
      logDebug('seen', 'useSeenBatcher.flush', `marked ${ids.length} as seen`);
    }
  }, [user]);

  const markSeen = useCallback((messageIds: string[]) => {
    if (!user || !messageIds.length) return;
    for (const id of messageIds) pendingRef.current.add(id);
    if (timerRef.current) return;
    timerRef.current = setTimeout(() => { void flush(); }, 300);
  }, [user, flush]);

  // Flush on unmount + page hide
  useEffect(() => {
    const onHide = () => { void flush(); };
    window.addEventListener('beforeunload', onHide);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') onHide();
    });
    return () => {
      window.removeEventListener('beforeunload', onHide);
      void flush();
    };
  }, [flush]);

  return markSeen;
}