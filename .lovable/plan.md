# Fix: Videos fail to upload in chat

## Why it's failing

The `message-attachments` Supabase Storage bucket is the bottleneck:

- **File size limit: 25 MB.** A 30-second iPhone clip is typically 40–80 MB, so the upload returns a 4xx and the user sees "Upload failed: <name>".
- **Restricted MIME allowlist:** only `video/mp4`, `video/webm`, `video/quicktime` are allowed. Common phone formats like `video/3gpp` (Android), `video/x-matroska` (.mkv), `video/x-msvideo` (.avi), and the plain `video/mov` alias are rejected before bytes even land.

There is no client-side guard, no validation, and no helpful error — the user just sees a generic toast.

## What we'll change

### 1. Migration: relax the bucket limits

Update the `message-attachments` bucket to:
- **`file_size_limit`: 200 MB** (`209715200`) — comfortable for short phone videos without inviting abuse.
- **`allowed_mime_types`:** add `video/3gpp`, `video/3gpp2`, `video/x-matroska`, `video/x-msvideo`, `video/avi`, `video/mpeg`, `video/ogg`, `video/x-m4v`, plus extra audio aliases `audio/x-m4a`, `audio/aac`. Keep all existing image / pdf / audio entries.

### 2. Client-side guard + clearer errors — `src/components/chat/ChatView.tsx`

- Add a `MAX_VIDEO_BYTES = 200 * 1024 * 1024` constant.
- In the file picker handler (where files get added to `pendingFiles`), reject any video over the limit up-front with a toast: "Video too large. Max 200 MB." — no wasted upload attempt.
- In `uploadPendingFiles`, when an upload fails, surface the underlying status / message clearly (the storage API already returns "Payload too large" / "mime type not allowed" — just include it in the toast description, which we already do).

### 3. Don't compress videos by accident

Current code only runs `compressImage` for `image/*`, which is correct — no change needed, just confirming videos are sent as-is.

## Out of scope

- No background-job / chunked-upload rewrite. Direct-to-Storage uploads via the existing XHR with progress are fine for ≤200 MB and avoid Edge Function timeouts entirely.
- View-once uploads stay image-only (unchanged).
- Stories already have their own 25 MB / 40-second cap (unchanged).

## Files touched

- `supabase/migrations/<new>.sql` — `update storage.buckets set file_size_limit = ..., allowed_mime_types = array[...] where id = 'message-attachments';`
- `src/components/chat/ChatView.tsx` — add video size guard in the file-select handler.
