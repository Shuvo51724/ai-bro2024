/** Treat a user as "online" only if their heartbeat is fresh (< 60s). */
export const ONLINE_FRESHNESS_MS = 60 * 1000;

export const isUserOnline = (
  p: { is_online?: boolean | null; last_seen?: string | null } | null | undefined,
): boolean => {
  if (!p) return false;
  if (!p.last_seen) return false;
  const t = Date.parse(p.last_seen);
  if (!Number.isFinite(t)) return false;
  return Date.now() - t < ONLINE_FRESHNESS_MS;
};

/** React hook: return a tick value that increments every `intervalMs` to force re-renders. */
import { useEffect, useState } from 'react';
export const usePresenceTick = (intervalMs = 30 * 1000) => {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return tick;
};
