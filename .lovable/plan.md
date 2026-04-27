## Root Cause

Your image messages store URLs like:

```
https://egkfflriekeksfvpfcmv.supabase.co/storage/v1/object/public/message-attachments/<user>/<file>.webp
```

I tested this URL directly and the storage API responds:

```
HTTP/2 400 → {"statusCode":"404","error":"Bucket not found","message":"Bucket not found"}
```

That triggers the `<img onError>` fallback in `MessageBubble.tsx`, which is exactly the **"Media unavailable · Open original"** state shown in your screenshot.

The original migration (`20260322131425_*.sql`) created the bucket as **private** (`public: false`) and the upload code uses `getPublicUrl()` — which only resolves through the gateway when the bucket is actually public. Right now the bucket either doesn't exist on this project or is still private, so every uploaded chat image 404s.

## Fix Plan

### 1. Database migration — ensure `message-attachments` exists and is public

Create a new migration that:
- `INSERT … ON CONFLICT (id) DO UPDATE SET public = true` for the `message-attachments` bucket (idempotent — works whether it's missing or just private).
- Sets a sensible `file_size_limit` (e.g. 25 MB) and `allowed_mime_types` (`image/*`, `video/*`, common docs).
- Recreates the existing storage policies so:
  - Anyone can `SELECT` from the bucket (public read — required for `<img src>` to work cross-origin).
  - Authenticated users can `INSERT/UPDATE/DELETE` only inside their own `auth.uid()` folder (matches the current upload path convention `<user_id>/<filename>`).

### 2. Frontend hardening — `src/components/chat/MessageBubble.tsx`

Small UX improvements so a future bucket misconfig is less ugly:
- Drop the `absolute inset-0` overlay trick on the `<img>` — switch to a clean wrapper that reserves space with the skeleton and swaps to the image once `onLoad` fires (no zero-height race).
- When `imgErrored` is true, render a friendlier card with a retry button (re-mounts the `<img>` with a cache-busting `?t=` query) in addition to the existing "Open original" link.
- Same retry treatment for the `video` branch.

### 3. Verify

After the migration runs, I'll re-`curl` the failing storage URL to confirm it now returns `200 OK` with the WebP bytes, and the existing image messages in your conversation will start rendering immediately (no DB backfill needed — the URLs are already correct, only the bucket visibility was wrong).

## Files

**Create**
- `supabase/migrations/<timestamp>_message_attachments_public.sql`

**Edit**
- `src/components/chat/MessageBubble.tsx` (retry UI + cleaner load swap)

No changes needed to `upload-utils.ts`, `ChatView.tsx`, or `ImageLightbox.tsx` — they're already correct; they were just pointing at a private/missing bucket.