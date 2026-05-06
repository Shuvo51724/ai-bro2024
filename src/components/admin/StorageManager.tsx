import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Database,
  HardDrive,
  Image as ImageIcon,
  Video,
  Mic,
  FileText,
  Sparkles,
  Trash2,
  RefreshCw,
  AlertTriangle,
  Eraser,
  Clock,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { safeDistanceToNow } from "@/lib/date-utils";

interface Stats {
  buckets: Record<string, { files: number; bytes: number }>;
  totalBytes: number;
  limitBytes: number;
  percentUsed: number;
  messagesByType: Record<string, number>;
  storyCount: number;
}

interface CleanupRun {
  id: string;
  started_at: string;
  finished_at: string | null;
  trigger: "manual" | "scheduled";
  status: "running" | "success" | "error";
  expired_stories_deleted: number;
  story_orphans_deleted: number;
  attachment_orphans_deleted: number;
  page_visits_deleted?: number;
  user_sessions_deleted?: number;
  notifications_deleted?: number;
  cleanup_runs_deleted?: number;
  orphan_story_views_deleted?: number;
  error: string | null;
}

interface CleanupSettings {
  enabled: boolean;
  frequency: "daily" | "weekly";
}

type Category =
  | "text"
  | "image"
  | "video"
  | "voice"
  | "story"
  | "attachments_all"
  | "orphans";

const fmtBytes = (b: number) => {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
};

const ACTIONS: { key: Category; label: string; icon: any; danger?: boolean; desc: string }[] = [
  { key: "text", label: "All text messages", icon: FileText, desc: "Removes every text-only message." },
  { key: "image", label: "All chat images", icon: ImageIcon, desc: "Removes image messages and their files." },
  { key: "video", label: "All chat videos", icon: Video, desc: "Removes video messages and their files." },
  { key: "voice", label: "All voice notes", icon: Mic, desc: "Removes audio messages and their files." },
  { key: "story", label: "All stories", icon: Sparkles, desc: "Removes every story and its media." },
  { key: "attachments_all", label: "Wipe attachments bucket", icon: HardDrive, danger: true, desc: "Deletes every file in the message-attachments bucket." },
  { key: "orphans", label: "Clean orphan files (safe)", icon: RefreshCw, desc: "Only removes storage files no longer referenced by any row." },
];

const StorageManager = () => {
  const { toast } = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<Category | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState<Category | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [settings, setSettings] = useState<CleanupSettings>({ enabled: false, frequency: "daily" });
  const [savingSettings, setSavingSettings] = useState(false);
  const [runs, setRuns] = useState<CleanupRun[]>([]);
  const [runningNow, setRunningNow] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("storage-stats");
      if (error) throw error;
      setStats(data as Stats);
    } catch (err: any) {
      toast({ title: "Failed to load stats", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const loadSettings = async () => {
    const { data } = await supabase
      .from("cleanup_settings")
      .select("enabled, frequency")
      .eq("id", 1)
      .maybeSingle();
    if (data) setSettings({ enabled: data.enabled, frequency: data.frequency as "daily" | "weekly" });
  };

  const loadRuns = async () => {
    const { data } = await supabase
      .from("cleanup_runs")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(20);
    if (data) setRuns(data as CleanupRun[]);
  };

  useEffect(() => {
    load();
    loadSettings();
    loadRuns();
  }, []);

  const saveSettings = async (next: Partial<CleanupSettings>) => {
    const merged = { ...settings, ...next };
    setSettings(merged);
    setSavingSettings(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("cleanup_settings")
      .update({
        enabled: merged.enabled,
        frequency: merged.frequency,
        updated_at: new Date().toISOString(),
        updated_by: u.user?.id ?? null,
      })
      .eq("id", 1);
    setSavingSettings(false);
    if (error) {
      toast({ title: "Couldn't save schedule", description: error.message, variant: "destructive" });
    } else {
      toast({
        title: "Schedule updated",
        description: merged.enabled
          ? `Cleanup will run ${merged.frequency} at 03:00 UTC.`
          : "Scheduled cleanup disabled.",
      });
    }
  };

  const runCleanupNow = async () => {
    setRunningNow(true);
    try {
      const { data, error } = await supabase.functions.invoke("cleanup-storage", {
        body: { trigger: "manual" },
      });
      if (error) throw error;
      const d = data as any;
      toast({
        title: "Cleanup finished",
        description: `Stories: ${d.expiredStories ?? 0} • Story files: ${d.storyOrphans ?? 0} • Attach files: ${d.attachmentOrphans ?? 0} • Visits: ${d.pageVisits ?? 0} • Sessions: ${d.userSessions ?? 0} • Notifs: ${d.notifications ?? 0} • Old logs: ${d.cleanupRuns ?? 0} • Orphan views: ${d.orphanStoryViews ?? 0}`,
      });
    } catch (err: any) {
      toast({ title: "Cleanup failed", description: err.message, variant: "destructive" });
    } finally {
      setRunningNow(false);
      loadRuns();
      load();
    }
  };

  const runDelete = async () => {
    if (!pending) return;
    setBusy(pending);
    try {
      const { data, error } = await supabase.functions.invoke("admin-bulk-delete", {
        body: { category: pending, confirmation_text: confirmText },
      });
      if (error) throw error;
      const d = data as { deletedRows: number; deletedFiles: number };
      toast({
        title: "Done",
        description: `Deleted ${d.deletedRows} rows and ${d.deletedFiles} files.`,
      });
      setPending(null);
      setConfirmText("");
      load();
    } catch (err: any) {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const pct = stats?.percentUsed ?? 0;
  const barColor = pct > 90 ? "bg-destructive" : pct > 70 ? "bg-amber-500" : "bg-primary";

  const clearCache = async () => {
    setClearingCache(true);
    let serverDeleted = 0;
    try {
      // 1. Server-side: trigger cleanup-storage (removes orphan files + expired stories)
      try {
        const { data } = await supabase.functions.invoke("cleanup-storage");
        serverDeleted = (data as any)?.deletedFiles ?? (data as any)?.deleted ?? 0;
      } catch {
        // non-fatal
      }

      // 2. Client-side: caches API
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }

      // 3. Service workers
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }

      // 4. Local/session storage (preserve auth so admin stays logged in)
      try {
        const authKeys: { k: string; v: string }[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && (k.startsWith("sb-") || k.includes("supabase.auth"))) {
            authKeys.push({ k, v: localStorage.getItem(k) || "" });
          }
        }
        localStorage.clear();
        sessionStorage.clear();
        authKeys.forEach(({ k, v }) => localStorage.setItem(k, v));
      } catch {
        // ignore
      }

      toast({
        title: "Cache cleared",
        description: `Cleared browser cache + ${serverDeleted} orphan files. Reloading…`,
      });

      setTimeout(() => window.location.reload(), 1200);
    } catch (err: any) {
      toast({ title: "Clear failed", description: err.message, variant: "destructive" });
      setClearingCache(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Scheduled cleanup */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-3">
          <CardTitle className="font-display text-base flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" /> Scheduled Cleanup
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between gap-4 rounded-lg bg-secondary/20 p-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Automatic cleanup</p>
              <p className="text-xs text-muted-foreground">
                Runs at 03:00 UTC and removes expired stories + orphan files.
              </p>
            </div>
            <Switch
              checked={settings.enabled}
              disabled={savingSettings}
              onCheckedChange={(v) => saveSettings({ enabled: v })}
            />
          </div>

          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Frequency</p>
            <RadioGroup
              value={settings.frequency}
              onValueChange={(v) => saveSettings({ frequency: v as "daily" | "weekly" })}
              className="flex gap-4"
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem value="daily" id="freq-daily" disabled={savingSettings} />
                <Label htmlFor="freq-daily" className="text-sm cursor-pointer">Daily</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="weekly" id="freq-weekly" disabled={savingSettings} />
                <Label htmlFor="freq-weekly" className="text-sm cursor-pointer">Weekly (Sundays)</Label>
              </div>
            </RadioGroup>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <p className="text-xs text-muted-foreground">
              You can also run a cleanup right now.
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={runCleanupNow}
              disabled={runningNow}
            >
              {runningNow ? (
                <><RefreshCw className="h-4 w-4 mr-1.5 animate-spin" /> Running…</>
              ) : (
                <><RefreshCw className="h-4 w-4 mr-1.5" /> Run cleanup now</>
              )}
            </Button>
          </div>

          {/* History */}
          <div className="pt-2">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">History (last 20)</p>
              <Button size="sm" variant="ghost" onClick={loadRuns} className="h-7">
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
            {runs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No runs yet.</p>
            ) : (
              <div className="rounded-lg border border-border overflow-hidden">
                <div className="grid grid-cols-12 gap-2 bg-secondary/30 px-3 py-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <div className="col-span-3">When</div>
                  <div className="col-span-2">Trigger</div>
                  <div className="col-span-2">Stories</div>
                  <div className="col-span-2">Story files</div>
                  <div className="col-span-2">Attach. files</div>
                  <div className="col-span-1 text-right">Status</div>
                </div>
                <div className="max-h-72 overflow-y-auto">
                  {runs.map((r) => (
                    <div key={r.id} className="grid grid-cols-12 gap-2 px-3 py-2 text-xs border-t border-border items-center">
                      <div className="col-span-3 text-foreground" title={new Date(r.started_at).toLocaleString()}>
                        {safeDistanceToNow(r.started_at, { addSuffix: true })}
                      </div>
                      <div className="col-span-2 text-muted-foreground capitalize">{r.trigger}</div>
                      <div className="col-span-2 text-foreground">{r.expired_stories_deleted}</div>
                      <div className="col-span-2 text-foreground">{r.story_orphans_deleted}</div>
                      <div className="col-span-2 text-foreground">{r.attachment_orphans_deleted}</div>
                      <div className="col-span-1 flex justify-end">
                        {r.status === "success" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        ) : r.status === "error" ? (
                          <XCircle className="h-4 w-4 text-destructive" aria-label={r.error ?? "error"} />
                        ) : (
                          <RefreshCw className="h-4 w-4 text-muted-foreground animate-spin" />
                        )}
                      </div>
                      {r.status === "error" && r.error && (
                        <div className="col-span-12 text-[11px] text-destructive/80 -mt-1">
                          {r.error}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Retention rules */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-3">
          <CardTitle className="font-display text-base flex items-center gap-2">
            <Trash2 className="h-4 w-4 text-primary" /> Retention Rules
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground mb-3">
            Each cleanup run also purges old rows below. Rules are fixed for now.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { label: "Page visits", rule: "Older than 30 days" },
              { label: "User sessions", rule: "Inactive > 90 days" },
              { label: "Read notifications", rule: "Older than 30 days" },
              { label: "Cleanup logs", rule: "Keep last 100" },
              { label: "Orphan story views", rule: "When story deleted" },
              { label: "Expired stories", rule: "After 24h (existing)" },
            ].map((r) => (
              <div key={r.label} className="flex items-center justify-between rounded-lg bg-secondary/20 px-3 py-2">
                <span className="text-sm text-foreground">{r.label}</span>
                <span className="text-xs text-muted-foreground">{r.rule}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Clear cache */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-3">
          <CardTitle className="font-display text-base flex items-center gap-2">
            <Eraser className="h-4 w-4 text-primary" /> Clear Cache
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-muted-foreground max-w-md">
            Removes orphaned storage files on the server, then clears this browser's service worker, cache storage, and local data. You'll stay logged in. The page will reload.
          </p>
          <Button
            onClick={clearCache}
            disabled={clearingCache}
            variant="outline"
            className="shrink-0"
          >
            {clearingCache ? (
              <><RefreshCw className="h-4 w-4 mr-1.5 animate-spin" /> Clearing…</>
            ) : (
              <><Eraser className="h-4 w-4 mr-1.5" /> Clear Cache Now</>
            )}
          </Button>
        </CardContent>
      </Card>

      {/* Usage panel */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-3 flex-row items-center justify-between">
          <CardTitle className="font-display text-base flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-primary" /> Storage Usage
          </CardTitle>
          <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {!stats ? (
            <p className="text-sm text-muted-foreground">{loading ? "Loading…" : "No data."}</p>
          ) : (
            <>
              <div>
                <div className="flex items-baseline justify-between mb-1.5">
                  <span className="text-sm text-muted-foreground">
                    {fmtBytes(stats.totalBytes)} of {fmtBytes(stats.limitBytes)} used
                  </span>
                  <span className={`text-sm font-semibold ${pct > 90 ? "text-destructive" : pct > 70 ? "text-amber-500" : "text-foreground"}`}>
                    {pct}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                  <div className={`h-full ${barColor} transition-all`} style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
                {pct > 70 && (
                  <p className="mt-2 text-xs flex items-center gap-1.5 text-amber-500">
                    <AlertTriangle className="h-3 w-3" />
                    Approaching free-plan limit. Consider cleaning orphans or old media.
                  </p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {Object.entries(stats.buckets).map(([name, b]) => (
                  <div key={name} className="rounded-lg bg-secondary/30 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{name}</p>
                    <p className="text-lg font-bold font-display text-foreground">{fmtBytes(b.bytes)}</p>
                    <p className="text-xs text-muted-foreground">{b.files} files</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 pt-2">
                {[
                  { l: "Text", v: stats.messagesByType.text, i: FileText },
                  { l: "Images", v: stats.messagesByType.image, i: ImageIcon },
                  { l: "Videos", v: stats.messagesByType.video, i: Video },
                  { l: "Voice", v: stats.messagesByType.audio, i: Mic },
                  { l: "Files", v: stats.messagesByType.file, i: Database },
                  { l: "Stories", v: stats.storyCount, i: Sparkles },
                ].map((m) => (
                  <div key={m.l} className="rounded-lg bg-secondary/20 p-2.5">
                    <div className="flex items-center justify-between">
                      <m.i className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-sm font-semibold text-foreground">{m.v ?? 0}</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{m.l}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Bulk actions */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-3">
          <CardTitle className="font-display text-base flex items-center gap-2">
            <Trash2 className="h-4 w-4 text-destructive" /> Bulk Delete
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2">
            {ACTIONS.map((a) => (
              <button
                key={a.key}
                disabled={!!busy}
                onClick={() => { setPending(a.key); setConfirmText(""); }}
                className={`flex items-start gap-3 rounded-lg p-3 text-left transition-colors ${
                  a.danger
                    ? "bg-destructive/10 hover:bg-destructive/20 border border-destructive/30"
                    : "bg-secondary/20 hover:bg-secondary/40 border border-transparent"
                } disabled:opacity-50`}
              >
                <a.icon className={`h-4 w-4 mt-0.5 shrink-0 ${a.danger ? "text-destructive" : "text-foreground"}`} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{a.label}</p>
                  <p className="text-xs text-muted-foreground">{a.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Confirm dialog */}
      <Dialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="sm:max-w-sm bg-card">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-destructive" /> Confirm Deletion
            </DialogTitle>
            <DialogDescription>
              This is permanent. Type <span className="font-mono font-bold text-destructive">DELETE</span> to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="DELETE"
            className="bg-secondary/50"
            autoFocus
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPending(null)} disabled={!!busy}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={confirmText !== "DELETE" || !!busy}
              onClick={runDelete}
            >
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default StorageManager;