## Goal

Two new feed capabilities:
1. **Edit posts** — let the post owner change the caption (and add/remove/reorder media) after posting.
2. **Multi-image carousel posts** — let users attach multiple images (Facebook/Instagram-style gallery) in a single post, swipeable in the feed.

---

## Database changes

Posts currently store a single `media_url` + `media_type`. To support multiple media items per post we add a child table:

```sql
create table public.post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  media_url text not null,
  media_type text not null check (media_type in ('image','video')),
  duration_seconds int,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.post_media(post_id, position);
alter table public.post_media enable row level security;
```

RLS:
- SELECT: any authenticated user (matches `posts` policy).
- INSERT/UPDATE/DELETE: only when `auth.uid() = (select user_id from posts where id = post_id)`.

Backfill: copy existing `posts.media_url/media_type/duration_seconds` into `post_media` with `position=0`. The legacy columns on `posts` stay (nullable) for backward compatibility but new code reads from `post_media`. Add `posts.edited_at timestamptz` so we can show an "edited" label.

Realtime: add `post_media` to `supabase_realtime` publication.

---

## Backend behavior

- **Create**: insert `posts` row, then insert one `post_media` row per uploaded file with sequential `position`. For backward compat also fill the first media into `posts.media_url/media_type`.
- **Edit**: update `posts.caption` + `edited_at`; for media changes, diff existing `post_media` rows vs new list — delete removed rows (which cascades; also delete the storage object), insert added rows, update `position` for reorder.
- **Delete post**: unchanged (cascade handles `post_media`).

Carousel rule: max **10 items** per post, mixed images + short video allowed (videos still ≤40s, ≤10MB). Images compressed client-side via existing `compressImage`.

---

## Frontend changes

### `PostComposer.tsx` (rewrite the file picker section)
- Switch single `file` state to `items: { file, previewUrl, mediaType, duration }[]`.
- Photo button uses `multiple` attribute; Reel button stays single-select.
- Show selected items as a horizontal thumbnail strip with remove (X) and drag-to-reorder.
- "Add more" button appends to the list (cap at 10).
- Submit uploads each file in sequence with one combined progress bar (averaged), then inserts post + `post_media` rows.

### `PostCard.tsx`
- If post has >1 media item, render the existing `Carousel` component (`@/components/ui/carousel`) with dots indicator + arrow buttons; otherwise keep the current single `<img>`/`<video>`.
- Add a "⋯" menu for the owner with **Edit** and **Delete** (replacing the standalone trash button).
- Show a small "edited" tag next to the timestamp if `edited_at` is set.

### `EditPostDialog.tsx` (new)
- Reuses the composer's media picker UI.
- Pre-populates caption + existing media list.
- On save, calls update + media diff described above.

### `useFeed.ts`
- Extend `FeedPost` with `media: { url, type, duration }[]` and `edited_at`.
- Fetch `post_media` in the `enrich` step (`in('post_id', ids)`, ordered by `position`).
- Add realtime listener for `post_media` (UPDATE/INSERT/DELETE) and `posts` UPDATE so edits appear live.

---

## Files touched

- New migration: `post_media` table + RLS + backfill + realtime + `posts.edited_at`.
- `src/components/feed/PostComposer.tsx` — multi-file picker, thumbnail strip, sequential upload.
- `src/components/feed/PostCard.tsx` — carousel render + owner menu + "edited" badge.
- `src/components/feed/EditPostDialog.tsx` — new.
- `src/hooks/useFeed.ts` — fetch media array + edited_at, realtime for `post_media`.

No changes to storage buckets (reuses `post-media`).

---

## Out of scope

- Image cropping/filters (just add/remove/reorder + caption edit).
- Editing video trim.
- Mixed reordering across separate posts.
