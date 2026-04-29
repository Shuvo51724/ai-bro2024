// Lightweight in-app debug event bus. Components push events; the DebugPanel
// subscribes and renders them. Zero external deps, no impact when panel closed.

export type DebugEventKind = 'seen' | 'delivered' | 'auth' | 'rls' | 'info' | 'error';

export interface DebugEvent {
  id: string;
  ts: number;
  kind: DebugEventKind;
  source: string;          // e.g. 'ChatView', 'AuthContext'
  message: string;
  data?: unknown;
}

type Listener = (e: DebugEvent) => void;

const listeners = new Set<Listener>();
const buffer: DebugEvent[] = [];
const MAX = 200;

export function logDebug(
  kind: DebugEventKind,
  source: string,
  message: string,
  data?: unknown,
) {
  const ev: DebugEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
    kind,
    source,
    message,
    data,
  };
  buffer.push(ev);
  if (buffer.length > MAX) buffer.splice(0, buffer.length - MAX);
  listeners.forEach((l) => {
    try { l(ev); } catch { /* ignore */ }
  });
}

export function subscribeDebug(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function getDebugBuffer(): DebugEvent[] {
  return buffer.slice();
}

export function clearDebugBuffer() {
  buffer.length = 0;
}
