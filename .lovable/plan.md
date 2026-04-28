# Storage Quota Plan (Free Plan Friendly)

Current usage measured from your project:
- `stories`: 74 MB / 31 files (avg 2.4 MB) — the main problem
- `message-attachments`: 3.1 MB / 19 files
- `avatars`: 632 KB / 2 files

Total storage used: ~78 MB of the 1 GB free quota. Plenty of room — but stories will fill it fast if videos are uncapped.

---

## 1. Upload-side caps (prevent the problem)

**`CreateStoryDialog.tsx`** — before uploading:
- Images: keep existing WebP compression, also reject if the original file is bigger than 25 MB before compression.
- Videos: reject if file > **25 MB** OR duration > **40 seconds**. Probe duration with a hidden `<video>` element + `loadedmetadata`. Show a clear toast: "Videos must be under 25 MB and 40 seconds."

**Chat image uploads** (verify `ChatView.tsx` / wherever images attach to messages): ensure they all route through `compressImage(file, 800, 800, 0.8)` like stories do. If any path skips compression, fix it.

**Voice notes** (`VoiceRecorder.tsx`): already capped at 5 min + opus. No change.

---

## 2. Auto-cleanup (the biggest win)

Right now `stories` rows expire after 24h but the **files in the bucket are never deleted**. Same goes for files orphaned when a message is unsent.

**New edge function `cleanup-storage`** (runs every 6 hours via `pg_cron` + `pg_net`):
- Delete expired story rows (`expires_at < now()`) and remove their storage objects.
- Walk `stories` bucket, delete any object whose `media_url` is no longer referenced by a row (orphans).
- Walk `message-attachments` bucket, delete any object not referenced by a `messages.file_url`.
- Skip `avatars` (small, referenced by profiles).

Schedule via SQL:
```sql
select cron.schedule('cleanup-storage-6h', '0 */6 * * *', $$
  select net.http_post(
    url := 'https://<project>.supabase.co/functions/v1/cleanup-storage',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer <anon>"}'::jsonb,
    body := '{}'::jsonb
  );
$$);
```

---

## 3. Admin Storage Manager (new section in `/admin`)

A new "Storage" tab on `src/pages/Admin.tsx` with:

**Live usage panel** — calls a new edge function `storage-stats` (admin-only, validates `has_role`) that returns:
- per-bucket: file count, total bytes, % of 1 GB quota
- total used vs 1 GB free-plan limit, with a progress bar that turns amber > 70%, red > 90%
- breakdown by content type: text messages count, image messages count, voice notes count, video messages count, stories count

**Bulk delete buttons** (each behind a confirmation dialog typing `DELETE` to confirm):
- Delete all **text messages**
- Delete all **chat images** (image-type messages + their files)
- Delete all **chat videos** (video-type messages + their files)
- Delete all **voice notes** (audio-type messages + their files)
- Delete all **stories** (rows + bucket files)
- Delete all **message attachments bucket** (nuke + reset)
- Delete all **orphaned files** (safe option — only removes unreferenced storage objects)

Each action calls a new admin-only edge function `admin-bulk-delete` that:
1. Validates caller is admin via `has_role` RPC
2. Accepts `{ category: 'text'|'image'|'video'|'voice'|'story'|'attachments_all'|'orphans' }`
3. Deletes DB rows first (so realtime fires `DELETE` to clients), then storage objects
4. Returns counts deleted

---

## Technical notes

- Edge functions use `verify_jwt = false` + in-code JWT validation, then `has_role(user, 'admin')` check before any destructive action.
- Bulk delete pages through storage in batches of 100 (Supabase Storage list limit) to avoid timeouts.
- Add a `confirmation_text` parameter (`"DELETE"`) on bulk-delete to prevent accidents.
- `storage-stats` is read-only; `admin-bulk-delete` is destructive — keep them as two separate functions for clearer security boundaries.

---

## Files to create / edit

**Create**
- `supabase/functions/cleanup-storage/index.ts`
- `supabase/functions/storage-stats/index.ts`
- `supabase/functions/admin-bulk-delete/index.ts`
- `src/components/admin/StorageManager.tsx`

**Edit**
- `src/components/stories/CreateStoryDialog.tsx` — add 25 MB + 40 s video guards
- `src/pages/Admin.tsx` — add "Storage" tab mounting `StorageManager`
- `supabase/config.toml` — register the 3 new functions if needed

**SQL (insert tool, not migration — contains project URL + anon key)**
- Enable `pg_cron` and `pg_net`
- Schedule `cleanup-storage-6h` cron job

No schema changes needed — all existing tables are fine.

Approve and I'll build it.