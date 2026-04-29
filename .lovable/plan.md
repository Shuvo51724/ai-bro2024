# Fix slowness + add scheduled cleanup

Two things in one pass:
1. **Urgent:** the chat is slow because the reactions query is broken on every chat open and several hot tables are missing foreign keys (so PostgREST joins and RLS subqueries are unindexed).
2. **Requested:** admin-controlled automatic daily/weekly cleanup with a visible log.

## 1. Why the chat is slow (root cause)

Console shows on every chat open:
```
Could not find a relationship between 'message_reactions' and 'messages' in the schema cache
```
`useMessageReactions` runs:
```ts
.from('message_reactions').select('id, ..., messages!inner(conversation_id)')
```
There is **no foreign key** from `message_reactions.message_id` → `messages.id`, so PostgREST rejects the join. Reactions never load, the hook sits in an error state, and React keeps re-rendering. Same missing-FK situation exists on `message_seen_by`, `message_deletions`, `messages.conversation_id`, `messages.sender_id`, `conversation_participants.*`, etc. Without FKs, RLS policies that do `EXISTS (SELECT 1 FROM messages m WHERE m.id = ...)` also hit unindexed paths on inserts.

### Fix
- Add the missing **foreign keys** (and matching indexes where absent):
  - `message_reactions.message_id` → `messages(id) ON DELETE CASCADE`
  - `message_seen_by.message_id` → `messages(id) ON DELETE CASCADE`
  - `message_deletions.message_id` → `messages(id) ON DELETE CASCADE`
  - `messages.conversation_id` → `conversations(id) ON DELETE CASCADE`
  - `messages.reply_to` → `messages(id) ON DELETE SET NULL`
  - `conversation_participants.conversation_id` → `conversations(id) ON DELETE CASCADE`
  - `story_views.story_id` → `stories(id) ON DELETE CASCADE`
- Add composite index `idx_messages_conv_created (conversation_id, created_at DESC)` to speed up the per-conversation message list and the "last message" query in `ConversationList`.
- Reload PostgREST schema cache (`NOTIFY pgrst, 'reload schema'`).

After this, the reactions hook stops erroring and chat open / send latency drops.

## 2. Scheduled cleanup (admin-controlled) with logs

### New table `cleanup_runs`
Stores every run (manual or scheduled) so the admin can see history.
- `id uuid pk`, `started_at timestamptz`, `finished_at timestamptz`
- `trigger text` ('manual' | 'scheduled')
- `status text` ('success' | 'error')
- `orphan_files_deleted int`, `expired_stories_deleted int`
- `error text null`
- RLS: only admins can SELECT; service role inserts.

### New table `cleanup_settings` (single row)
- `id int pk default 1 check (id=1)`
- `enabled boolean default false`
- `frequency text check in ('daily','weekly') default 'daily'`
- `updated_at`, `updated_by uuid`
- RLS: admins SELECT/UPDATE.

### Edge function changes
Update existing `cleanup-storage` to:
- Insert a `cleanup_runs` row at start, update on finish with counts/error.
- Accept an optional `{ trigger: 'scheduled' | 'manual' }` body for logging.

### Cron jobs (pg_cron + pg_net, both already enabled)
Create two cron schedules but **gate execution inside SQL** by reading `cleanup_settings`:
- `cleanup-daily` at `0 3 * * *` — runs only if `enabled = true AND frequency='daily'`.
- `cleanup-weekly` at `0 3 * * 0` — runs only if `enabled = true AND frequency='weekly'`.

Each job calls the edge function via `net.http_post` with the service role key (inserted via Supabase insert tool, not migration, since it contains project-specific secrets).

### Admin UI (Admin → Storage tab)
Add a new card "Scheduled Cleanup":
- Toggle: Enabled / Disabled
- Radio: Daily / Weekly (3:00 AM UTC)
- "Run now" button (calls the existing manual cleanup, which now also logs)
- **Cleanup History** table: last 20 runs (when, trigger, files deleted, stories deleted, status, error if any). Auto-refreshes after a manual run.

## Technical details

**Files to add/edit**
- Migration: add FKs, composite index, `cleanup_runs`, `cleanup_settings` + RLS, schema reload.
- Insert (not migration): two `cron.schedule` calls with the function URL + service role key.
- `supabase/functions/cleanup-storage/index.ts` — wrap work in run-logging + accept `trigger` param.
- `src/components/admin/StorageManager.tsx` — add Scheduled Cleanup card + history table; reuse existing manual "Clear Cache".

**Safety**
- Cron jobs are no-ops when `enabled=false`, so creating them is safe immediately.
- All FKs use `ON DELETE CASCADE` only where it matches existing app behavior (deleting a message removes its reactions/seen/deletion rows).

**Out of scope**
- Not changing the chat UI itself; the slowness fix is purely DB-level.
- Not changing notification logic.

After approval I'll run the migration, deploy the function, schedule the cron jobs, and update the admin UI.
