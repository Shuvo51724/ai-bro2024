import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar,
} from 'recharts';
import { format, subDays } from 'date-fns';

interface SessionRow {
  id: string;
  user_id: string | null;
  session_id: string;
  ip: string | null;
  country: string | null;
  region: string | null;
  browser: string | null;
  os: string | null;
  device_type: string | null;
  login_time: string;
  last_active: string;
}

interface VisitRow { path: string; visited_at: string; }

const PAGE_SIZE = 25;

const AnalyticsPanel = () => {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [usernames, setUsernames] = useState<Record<string, string>>({});
  const [totalUsers, setTotalUsers] = useState<number>(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);

  const fetchAll = async () => {
    setLoading(true);
    const since = subDays(new Date(), 30).toISOString();
    const [sessRes, visitRes, profRes, userCount] = await Promise.all([
      supabase.from('user_sessions').select('*').gte('login_time', since)
        .order('last_active', { ascending: false }).limit(2000),
      supabase.from('page_visits').select('path,visited_at').gte('visited_at', since).limit(5000),
      supabase.from('profiles').select('user_id,username'),
      supabase.from('profiles').select('user_id', { count: 'exact', head: true }),
    ]);
    setSessions((sessRes.data ?? []) as SessionRow[]);
    setVisits((visitRes.data ?? []) as VisitRow[]);
    const map: Record<string, string> = {};
    (profRes.data ?? []).forEach((p: any) => { map[p.user_id] = p.username; });
    setUsernames(map);
    setTotalUsers(userCount.count ?? 0);
    setLoading(false);
  };

  useEffect(() => {
    void fetchAll();
    const ch = supabase
      .channel('admin-analytics')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_sessions' }, () => fetchAll())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  const now = Date.now();
  const activeNow = sessions.filter(s => now - new Date(s.last_active).getTime() < 5 * 60_000).length;
  const sessionsToday = sessions.filter(s =>
    new Date(s.login_time).toDateString() === new Date().toDateString()).length;
  const avgMinutes = useMemo(() => {
    if (!sessions.length) return 0;
    const total = sessions.reduce((acc, s) =>
      acc + (new Date(s.last_active).getTime() - new Date(s.login_time).getTime()), 0);
    return Math.round(total / sessions.length / 60_000);
  }, [sessions]);

  // Sessions per day chart
  const perDay = useMemo(() => {
    const buckets: Record<string, number> = {};
    for (let i = 29; i >= 0; i--) {
      buckets[format(subDays(new Date(), i), 'MMM dd')] = 0;
    }
    sessions.forEach(s => {
      const k = format(new Date(s.login_time), 'MMM dd');
      if (k in buckets) buckets[k]++;
    });
    return Object.entries(buckets).map(([day, count]) => ({ day, count }));
  }, [sessions]);

  const topCountries = useMemo(() => {
    const m: Record<string, number> = {};
    sessions.forEach(s => { if (s.country) m[s.country] = (m[s.country] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([country, count]) => ({ country, count }));
  }, [sessions]);

  const topPages = useMemo(() => {
    const m: Record<string, number> = {};
    visits.forEach(v => { m[v.path] = (m[v.path] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([path, count]) => ({ path, count }));
  }, [visits]);

  const filtered = useMemo(() => {
    if (!search.trim()) return sessions;
    const q = search.toLowerCase();
    return sessions.filter(s => {
      const u = s.user_id ? (usernames[s.user_id] || '').toLowerCase() : '';
      return u.includes(q) || (s.country || '').toLowerCase().includes(q)
        || (s.ip || '').includes(q) || (s.browser || '').toLowerCase().includes(q);
    });
  }, [sessions, usernames, search]);

  const pageRows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Total users" value={totalUsers} />
        <Kpi label="Sessions today" value={sessionsToday} />
        <Kpi label="Active now" value={activeNow} hint="last 5 min" />
        <Kpi label="Avg session" value={`${avgMinutes}m`} />
      </div>

      {/* Sessions per day */}
      <Card className="p-4">
        <h3 className="text-sm font-medium mb-3">Sessions — last 30 days</h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={perDay}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={11} interval="preserveStartEnd" />
              <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} allowDecimals={false} />
              <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8 }} />
              <Line type="monotone" dataKey="count" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card className="p-4">
          <h3 className="text-sm font-medium mb-3">Top countries</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topCountries} layout="vertical">
                <XAxis type="number" stroke="hsl(var(--muted-foreground))" fontSize={11} allowDecimals={false} />
                <YAxis dataKey="country" type="category" stroke="hsl(var(--muted-foreground))" fontSize={11} width={70} />
                <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8 }} />
                <Bar dataKey="count" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-4">
          <h3 className="text-sm font-medium mb-3">Top pages</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topPages} layout="vertical">
                <XAxis type="number" stroke="hsl(var(--muted-foreground))" fontSize={11} allowDecimals={false} />
                <YAxis dataKey="path" type="category" stroke="hsl(var(--muted-foreground))" fontSize={11} width={90} />
                <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8 }} />
                <Bar dataKey="count" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Sessions table */}
      <Card className="p-4">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h3 className="text-sm font-medium">Sessions ({filtered.length})</h3>
          <Input
            placeholder="Search user, country, IP, browser…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            className="max-w-xs"
          />
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>IP</TableHead>
                <TableHead>Country</TableHead>
                <TableHead>Browser</TableHead>
                <TableHead>OS</TableHead>
                <TableHead>Device</TableHead>
                <TableHead>Login</TableHead>
                <TableHead>Last active</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-8">Loading…</TableCell></TableRow>
              ) : pageRows.length === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-8">No sessions yet</TableCell></TableRow>
              ) : pageRows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.user_id ? (usernames[s.user_id] || '—') : '—'}</TableCell>
                  <TableCell className="font-mono text-xs">{s.ip || '—'}</TableCell>
                  <TableCell>{[s.country, s.region].filter(Boolean).join(', ') || '—'}</TableCell>
                  <TableCell>{s.browser || '—'}</TableCell>
                  <TableCell>{s.os || '—'}</TableCell>
                  <TableCell className="capitalize">{s.device_type || '—'}</TableCell>
                  <TableCell className="text-xs">{format(new Date(s.login_time), 'MMM dd, HH:mm')}</TableCell>
                  <TableCell className="text-xs">{format(new Date(s.last_active), 'MMM dd, HH:mm')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-between mt-3 text-sm">
            <span className="text-muted-foreground">Page {page + 1} of {totalPages}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Prev</Button>
              <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};

const Kpi = ({ label, value, hint }: { label: string; value: number | string; hint?: string }) => (
  <Card className="p-4">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className="text-2xl font-semibold mt-1">{value}</div>
    {hint && <div className="text-[10px] text-muted-foreground mt-0.5">{hint}</div>}
  </Card>
);

export default AnalyticsPanel;
