# System Health Widget for Admin Dashboard

Add a new admin dashboard tab that tracks disk usage, table growth, and cleanup effectiveness over time — so you can verify that cleanup jobs and indexing are actually reducing I/O pressure.

## What you'll see

A new **"System Health"** tab in `/admin`, alongside Users / Storage / Analytics, with four sections:

### 1. Live Database Stats (top row, 4 cards)
- **Total DB Size** — full Postgres database size (MB/GB)
- **Largest Table** — name + size of biggest table right now
- **Total Rows (tracked tables)** — sum of rows across hot tables
- **Last Snapshot** — when health data was last captured

### 2. Table Size Breakdown (table)
Live snapshot of every public table with:
- Table name
- Row count
- Total size (data + indexes)
- Index size
- Growth vs. 24h ago (▲ +1.2 MB / ▼ -300 KB)

Sorted by size descending. This makes it obvious which table is growing fastest (likely `messages`, `page_visits`, `user_sessions`).

### 3. Growth Trend Chart (line chart, last 30 days)
Multi-line chart showing daily size of the top 5 tables. Lets you visually confirm:
- After cleanup → the line drops
- After indexing → growth slope flattens

### 4. Cleanup Effectiveness (small panel)
- Rows deleted in last cleanup run
- Disk freed estimate (rows × avg row size)
- Link to the existing Storage tab for "Run cleanup now"

## How the data is collected

Postgres doesn't expose live I/O numbers via the JS client, so we capture **snapshots** of `pg_total_relation_size()` and `pg_stat_user_tables` and store them in a small history table. The chart reads from this history.

### Technical details

**1. New table: `db_size_snapshots`**
- `table_name` (text)
- `total_bytes` (bigint) — pg_total_relation_size
- `index_bytes` (bigint) — pg_indexes_size
- `row_estimate` (bigint) — from pg_stat_user_tables.n_live_tup
- `captured_at` (timestamptz)
- RLS: only admins can read; only the edge function (service role) writes

**2. New SECURITY DEFINER function: `get_db_health()`**
Returns current sizes for all public tables in one call. Used for the live "right now" view without needing a snapshot.

**3. New edge function: `capture-db-snapshot`**
- Iterates public tables, writes one row per table to `db_size_snapshots`
- Can be triggered manually from the UI ("Capture snapshot now" button)
- Scheduled via pg_cron to run every 6 hours so the trend chart fills in automatically

**4. New component: `src/components/admin/SystemHealthPanel.tsx`**
- Calls `get_db_health()` for live cards + table
- Reads `db_size_snapshots` aggregated by day for the trend chart (uses existing `recharts`)
- "Capture now" + "Refresh" buttons

**5. Wire into `Admin.tsx`**
Add a fourth `<TabsTrigger value="health">System Health</TabsTrigger>` next to Analytics.

## What this does NOT do

- Doesn't show real-time CPU/memory I/O percentages (that "62%" gauge lives in the Cloud provider's infra layer and isn't exposed to the database). Instead it gives you the actionable signal: **which tables are growing and how fast** — which is the underlying cause of high I/O.
- Doesn't auto-clean anything — it's a monitoring widget. Cleanup stays in the existing Storage tab.

## Files touched

- **NEW** migration: `db_size_snapshots` table + RLS + `get_db_health()` function + pg_cron schedule
- **NEW** `supabase/functions/capture-db-snapshot/index.ts`
- **NEW** `src/components/admin/SystemHealthPanel.tsx`
- **EDIT** `src/pages/Admin.tsx` — add the new tab

Approve and I'll build it.
