# Add row-level cleanup for old telemetry & logs

Extend the existing cleanup system to delete old database rows (not just storage files). This is the missing piece from "Option A — Quick cleanup".

## What gets cleaned

| Table | Rule | Why |
|---|---|---|
| `page_visits` | delete rows older than **30 days** | Grows on every route change, only useful for recent analytics |
| `user_sessions` | delete rows older than **90 days** AND `ended_at IS NOT NULL` (or `last_active` > 90d ago) | Telemetry value drops off after 90 days |
| `cleanup_runs` | keep last **100 rows**, delete the rest | Only need recent run history |
| `story_views` | delete rows whose `story_id` no longer exists | Orphaned after stories expire |
| `notifications` | delete `read = true` rows older than **30 days** | Read notifications aren't useful long-term |

Stories (`expires_at < now()`) are already deleted by the existing `cleanup-storage` function — no change there.

## How it's wired

**1. New SECURITY DEFINER SQL function `cleanup_old_rows()`**
- Runs all the DELETEs above in one transaction
- Returns a JSON summary: `{ page_visits: 1234, user_sessions: 56, cleanup_runs: 10, story_views: 8, notifications: 200 }`
- Admin-only (checks `has_role(auth.uid(), 'admin')`)

**2. Extend `cleanup-storage` edge function**
- After existing storage cleanup, call `cleanup_old_rows()` via service role
- Add the row counts to the `cleanup_runs` log

**3. Extend `cleanup_runs` table**
- Add columns: `page_visits_deleted`, `user_sessions_deleted`, `notifications_deleted`, `cleanup_runs_deleted`, `orphan_story_views_deleted` (all `int default 0`)

**4. UI updates in `StorageManager.tsx`**
- "Run cleanup" button already exists — it'll now also clean rows (no UI change needed for trigger)
- Add a "Last cleanup" summary card showing what got deleted in each category

**5. Admin Storage tab — new "Retention rules" section (read-only display)**
Shows the current rules so you/other admins know what's auto-deleted:
- Page visits: 30 days
- User sessions: 90 days
- Notifications (read): 30 days
- Cleanup logs: keep last 100

(Rules are hardcoded in the SQL function for now — making them configurable would require a `retention_settings` table, which we can add later if you want.)

## What this does NOT change

- Existing pg_cron schedule (if any) keeps running — it'll just clean more now
- Existing `cleanup-storage` storage-pruning logic untouched
- System Health widget (built last round) keeps working — you'll see the deletes reflected as drops in the trend chart, which is the whole point

## Files touched

- **NEW** migration: `cleanup_old_rows()` function + new columns on `cleanup_runs`
- **EDIT** `supabase/functions/cleanup-storage/index.ts` — call the new RPC, log counts
- **EDIT** `src/components/admin/StorageManager.tsx` — show last cleanup breakdown + retention rules card

Approve and I'll build it.
