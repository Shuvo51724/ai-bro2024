import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Single shared Supabase Presence channel that tracks who is online.
 * Replaces broadcasting profile UPDATE rows over realtime, which fired on
 * every heartbeat for every user in the DB.
 */

type Listener = (online: Set<string>) => void;

const onlineSet = new Set<string>();
const listeners = new Set<Listener>();
let channel: ReturnType<typeof supabase.channel> | null = null;
let trackedUserId: string | null = null;
let refCount = 0;

const emit = () => {
  const snap = new Set(onlineSet);
  for (const l of listeners) l(snap);
};

const ensureChannel = (userId: string) => {
  if (channel && trackedUserId === userId) return;
  if (channel) { supabase.removeChannel(channel); channel = null; }
  trackedUserId = userId;

  const ch = supabase.channel('online-users', {
    config: { presence: { key: userId } },
  });

  ch.on('presence', { event: 'sync' }, () => {
    const state = ch.presenceState() as Record<string, unknown[]>;
    onlineSet.clear();
    for (const key of Object.keys(state)) onlineSet.add(key);
    emit();
  });

  ch.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      await ch.track({ online_at: new Date().toISOString() });
    }
  });

  channel = ch;
};

const teardown = () => {
  if (channel) supabase.removeChannel(channel);
  channel = null;
  trackedUserId = null;
  onlineSet.clear();
  emit();
};

export function useOnlineUsers(userId: string | null | undefined): Set<string> {
  const [snap, setSnap] = useState<Set<string>>(() => new Set(onlineSet));

  useEffect(() => {
    if (!userId) return;
    refCount++;
    ensureChannel(userId);
    const l: Listener = (s) => setSnap(s);
    listeners.add(l);
    setSnap(new Set(onlineSet));
    return () => {
      listeners.delete(l);
      refCount--;
      if (refCount <= 0) {
        refCount = 0;
        // small delay so route changes don't thrash
        setTimeout(() => { if (refCount === 0) teardown(); }, 5000);
      }
    };
  }, [userId]);

  return snap;
}

export function isOnline(snap: Set<string>, userId: string | null | undefined): boolean {
  return !!userId && snap.has(userId);
}