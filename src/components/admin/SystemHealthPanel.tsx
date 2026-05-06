import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { safeDistanceToNow } from '@/lib/date-utils';
import {
  Activity,
  Database,
  HardDrive,
  RefreshCw,
  Camera,
  TrendingUp,
  TrendingDown,
  Minus,
  Layers,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';

interface TableStat {
  table_name: string;
  total_bytes: number;
  index_bytes: number;
  row_estimate: number;
}

interface DbHealth {
  database_bytes: number;
  captured_at: string;
  tables: TableStat[];
}

interface Snapshot {
  table_name: string;
  total_bytes: number;
  captured_at: string;
}

const formatBytes = (bytes: number) => {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
};

const formatNum = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n.toString();

const COLORS = ['hsl(var(--primary))', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

const SystemHealthPanel = () => {
  const { toast } = useToast();
  const [health, setHealth] = useState<DbHealth | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [capturing, setCapturing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [{ data: healthData, error: healthErr }, snapsRes] = await Promise.all([
        supabase.rpc('get_db_health' as any),
        supabase
          .from('db_size_snapshots' as any)
          .select('table_name,total_bytes,captured_at')
          .gte(
            'captured_at',
            new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
          )
          .order('captured_at', { ascending: true }),
      ]);
      if (healthErr) throw healthErr;
      setHealth(healthData as unknown as DbHealth);
      setSnapshots((snapsRes.data as any[]) || []);
    } catch (err: any) {
      toast({ title: 'Failed to load', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const captureNow = async () => {
    setCapturing(true);
    try {
      const { data, error } = await supabase.functions.invoke('capture-db-snapshot');
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      toast({
        title: 'Snapshot captured',
        description: `${(data as any)?.tables_captured ?? 0} tables recorded.`,
      });
      await load();
    } catch (err: any) {
      toast({ title: 'Capture failed', description: err.message, variant: 'destructive' });
    } finally {
      setCapturing(false);
    }
  };

  // Compute growth vs ~24h ago per table
  const growthMap = useMemo(() => {
    const map: Record<string, number> = {};
    if (!snapshots.length) return map;
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const byTable: Record<string, Snapshot[]> = {};
    for (const s of snapshots) {
      (byTable[s.table_name] ||= []).push(s);
    }
    for (const [name, list] of Object.entries(byTable)) {
      const before = [...list]
        .reverse()
        .find((s) => new Date(s.captured_at).getTime() <= cutoff);
      const latest = list[list.length - 1];
      if (before && latest) {
        map[name] = latest.total_bytes - before.total_bytes;
      }
    }
    return map;
  }, [snapshots]);

  // Build chart data: top 5 tables by current size
  const chartData = useMemo(() => {
    if (!health || !snapshots.length) return { data: [], topTables: [] as string[] };
    const topTables = [...health.tables]
      .sort((a, b) => b.total_bytes - a.total_bytes)
      .slice(0, 5)
      .map((t) => t.table_name);
    const topSet = new Set(topTables);

    // Group by day
    const buckets: Record<string, Record<string, number>> = {};
    for (const s of snapshots) {
      if (!topSet.has(s.table_name)) continue;
      const day = s.captured_at.slice(0, 10);
      buckets[day] ||= {};
      // Take latest of the day (snapshots are sorted asc)
      buckets[day][s.table_name] = s.total_bytes / 1024 / 1024; // MB
    }
    const data = Object.entries(buckets)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, vals]) => ({ day: day.slice(5), ...vals }));
    return { data, topTables };
  }, [health, snapshots]);

  const sortedTables = useMemo(
    () => (health ? [...health.tables].sort((a, b) => b.total_bytes - a.total_bytes) : []),
    [health]
  );

  const largest = sortedTables[0];
  const totalRows = sortedTables.reduce((sum, t) => sum + Number(t.row_estimate || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header / actions */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-display font-bold text-foreground">System Health</h2>
          <p className="text-xs text-muted-foreground">
            Track disk usage and table growth to confirm cleanup &amp; indexing are working.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={captureNow} disabled={capturing}>
            <Camera className={`h-3.5 w-3.5 mr-1 ${capturing ? 'animate-pulse' : ''}`} />
            {capturing ? 'Capturing...' : 'Capture snapshot'}
          </Button>
        </div>
      </div>

      {/* Live stat cards */}
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Card className="bg-card border-border">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Total DB Size</p>
                <p className="text-2xl font-bold font-display text-foreground">
                  {health ? formatBytes(health.database_bytes) : '—'}
                </p>
              </div>
              <Database className="h-6 w-6 text-primary opacity-40" />
            </div>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Largest Table</p>
                <p className="text-sm font-bold font-display text-foreground truncate">
                  {largest?.table_name || '—'}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {largest ? formatBytes(largest.total_bytes) : ''}
                </p>
              </div>
              <HardDrive className="h-6 w-6 text-online opacity-40 shrink-0" />
            </div>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Total Rows</p>
                <p className="text-2xl font-bold font-display text-foreground">
                  {formatNum(totalRows)}
                </p>
                <p className="text-[10px] text-muted-foreground">across {sortedTables.length} tables</p>
              </div>
              <Layers className="h-6 w-6 text-typing opacity-40" />
            </div>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Snapshots Stored</p>
                <p className="text-2xl font-bold font-display text-foreground">
                  {snapshots.length}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {snapshots.length
                    ? `last ${safeDistanceToNow(snapshots[snapshots.length - 1].captured_at)} ago`
                    : 'no snapshots yet'}
                </p>
              </div>
              <Activity className="h-6 w-6 text-destructive opacity-40" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Trend chart */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-3">
          <CardTitle className="font-display text-base">
            Top Tables — Size Trend (last 30 days, MB)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {chartData.data.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-sm text-muted-foreground gap-2">
              <TrendingUp className="h-8 w-8 opacity-30" />
              <p>No history yet. Click <span className="font-semibold">Capture snapshot</span> to start tracking.</p>
              <p className="text-xs">Repeat daily — the chart fills in over time.</p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData.data}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={11} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      background: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    formatter={(v: number) => `${v.toFixed(2)} MB`}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {chartData.topTables.map((t, i) => (
                    <Line
                      key={t}
                      type="monotone"
                      dataKey={t}
                      stroke={COLORS[i % COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Table breakdown */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-3">
          <CardTitle className="font-display text-base">Table Breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-[420px]">
            <div className="space-y-1">
              <div className="grid grid-cols-12 gap-2 text-[10px] uppercase tracking-wider text-muted-foreground px-3 py-2 border-b border-border">
                <div className="col-span-4">Table</div>
                <div className="col-span-2 text-right">Rows</div>
                <div className="col-span-2 text-right">Total</div>
                <div className="col-span-2 text-right">Indexes</div>
                <div className="col-span-2 text-right">24h Δ</div>
              </div>
              {sortedTables.map((t) => {
                const delta = growthMap[t.table_name];
                const hasDelta = typeof delta === 'number';
                const isUp = hasDelta && delta > 0;
                const isDown = hasDelta && delta < 0;
                return (
                  <div
                    key={t.table_name}
                    className="grid grid-cols-12 gap-2 items-center px-3 py-2 rounded hover:bg-secondary/30 text-sm"
                  >
                    <div className="col-span-4 font-mono text-xs text-foreground truncate">
                      {t.table_name}
                    </div>
                    <div className="col-span-2 text-right text-muted-foreground">
                      {formatNum(Number(t.row_estimate || 0))}
                    </div>
                    <div className="col-span-2 text-right text-foreground font-medium">
                      {formatBytes(t.total_bytes)}
                    </div>
                    <div className="col-span-2 text-right text-muted-foreground text-xs">
                      {formatBytes(t.index_bytes)}
                    </div>
                    <div className="col-span-2 text-right">
                      {hasDelta ? (
                        <Badge
                          variant="secondary"
                          className={`text-[10px] gap-1 ${
                            isUp
                              ? 'bg-destructive/15 text-destructive'
                              : isDown
                              ? 'bg-online/15 text-online'
                              : ''
                          }`}
                        >
                          {isUp ? (
                            <TrendingUp className="h-3 w-3" />
                          ) : isDown ? (
                            <TrendingDown className="h-3 w-3" />
                          ) : (
                            <Minus className="h-3 w-3" />
                          )}
                          {delta === 0 ? '0' : formatBytes(Math.abs(delta))}
                        </Badge>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">—</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </CardContent>
      </Card>
    </div>
  );
};

export default SystemHealthPanel;