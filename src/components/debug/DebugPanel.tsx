import { useEffect, useState } from 'react';
import { Bug, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  type DebugEvent,
  type DebugEventKind,
  clearDebugBuffer,
  getDebugBuffer,
  subscribeDebug,
} from '@/lib/debug-bus';

const KIND_STYLES: Record<DebugEventKind, string> = {
  seen: 'bg-primary/15 text-primary',
  delivered: 'bg-blue-500/15 text-blue-400',
  auth: 'bg-amber-500/15 text-amber-400',
  rls: 'bg-rose-500/15 text-rose-400',
  info: 'bg-muted text-muted-foreground',
  error: 'bg-destructive/15 text-destructive',
};

const fmtTime = (ts: number) => {
  const d = new Date(ts);
  return d.toLocaleTimeString(undefined, { hour12: false }) +
    '.' + String(d.getMilliseconds()).padStart(3, '0');
};

const STORAGE_KEY = 'chatvibe:debug-panel-open';
const ENABLE_KEY = 'chatvibe:debug-enabled';

const DebugPanel = () => {
  // Only render the floating launcher when explicitly enabled (developer-only).
  // Toggle from devtools: localStorage.setItem('chatvibe:debug-enabled','1')
  // The Ctrl/Cmd+Shift+D shortcut still works to open the panel on demand.
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(ENABLE_KEY) === '1'; } catch { return false; }
  });
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
  });
  const [events, setEvents] = useState<DebugEvent[]>(() => getDebugBuffer());
  const [filter, setFilter] = useState<DebugEventKind | 'all'>('all');

  useEffect(() => {
    return subscribeDebug((e) => {
      setEvents((prev) => {
        const next = [...prev, e];
        return next.length > 200 ? next.slice(next.length - 200) : next;
      });
    });
  }, []);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, open ? '1' : '0'); } catch { /* ignore */ }
  }, [open]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === 'd') {
        ev.preventDefault();
        // Shortcut also enables the panel for the session so the launcher persists.
        try { localStorage.setItem(ENABLE_KEY, '1'); } catch { /* ignore */ }
        setEnabled(true);
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filtered = filter === 'all' ? events : events.filter((e) => e.kind === filter);

  // Hide entirely in normal usage — events still collect in the buffer.
  if (!enabled && !open) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Open debug panel (Ctrl/Cmd+Shift+D)"
        className="fixed bottom-3 right-3 z-[60] flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card/90 text-muted-foreground shadow-lg backdrop-blur hover:text-foreground"
      >
        <Bug className="h-4 w-4" />
      </button>
    );
  }

  const kinds: (DebugEventKind | 'all')[] = ['all', 'seen', 'delivered', 'auth', 'rls', 'error', 'info'];

  return (
    <div className="fixed bottom-3 right-3 z-[60] flex h-[60vh] w-[min(420px,95vw)] flex-col rounded-xl border border-border bg-card/95 shadow-2xl backdrop-blur">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Bug className="h-4 w-4 text-primary" />
        <span className="text-sm font-medium">Debug</span>
        <span className="text-[10px] text-muted-foreground">{filtered.length}/{events.length}</span>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-7 w-7"
            onClick={() => { clearDebugBuffer(); setEvents([]); }} title="Clear">
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7"
            onClick={() => setOpen(false)} title="Close (Ctrl/Cmd+Shift+D)">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border px-2 py-1.5">
        {kinds.map((k) => (
          <button key={k} type="button" onClick={() => setFilter(k)}
            className={cn(
              'rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide transition-colors',
              filter === k ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/70',
            )}>
            {k}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2 font-mono text-[11px] leading-tight">
        {filtered.length === 0 ? (
          <p className="px-2 py-3 text-center text-muted-foreground">No events yet.</p>
        ) : (
          <ul className="space-y-1">
            {filtered.slice().reverse().map((e) => (
              <li key={e.id} className="rounded-md border border-border/60 bg-background/40 p-1.5">
                <div className="flex items-center gap-1.5">
                  <span className={cn('rounded px-1.5 py-0.5 text-[9px] uppercase', KIND_STYLES[e.kind])}>
                    {e.kind}
                  </span>
                  <span className="text-muted-foreground">{fmtTime(e.ts)}</span>
                  <span className="text-foreground/70">{e.source}</span>
                </div>
                <p className="mt-0.5 break-all text-foreground/90">{e.message}</p>
                {e.data !== undefined && (
                  <pre className="mt-1 max-h-32 overflow-auto rounded bg-muted/40 p-1 text-[10px] text-muted-foreground">
                    {(() => { try { return JSON.stringify(e.data, null, 2); } catch { return String(e.data); } })()}
                  </pre>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default DebugPanel;
