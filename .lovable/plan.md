## Goal

Make the Feed feel instant. Today the page shows a single spinner until 5 sequential things finish (lazy chunk → posts query → 4 enrich queries → first image byte arrives). We'll make it render progressively and shrink each stage.

## Why it's slow today

1. `Feed` page is **lazy-loaded** (`React.lazy`) — extra round-trip on first visit.
2. `useFeed` blocks the whole UI with `loading=true` until ALL enrichment finishes (profiles + reactions + comments + media in parallel, then a re-render).
3. `PostCard` renders the **full-size original image** from `post-media` storage with no width hint and no skeleton — the card area stays empty until the image fully decodes.
4. `comment_count` is computed by selecting every comment row and counting in JS.
5. Composer + EditDialog are imported eagerly inside `Feed`, adding to initial JS.

## Changes

### 1. Render posts as soon as they arrive (progressive)
- In `useFeed.ts`, set posts from the bare `posts` table fetch immediately, then enrich in a second pass and patch state. The list shows skeletons → real cards → reactions/comments fill in, instead of one long blank wait.
- Drop the all-or-nothing `loading` flag in favor of `initialLoading` (true only until the first `posts` rows arrive) so the empty state doesn't flash.

### 2. Use Supabase image transforms + responsive loading
- In `PostCard.tsx`, build a sized URL via `supabase.storage.from('post-media').getPublicUrl(path, { transform: { width: 800, quality: 75 } })` for images. This serves a ~800px WebP instead of the full original.
- Add `decoding="async"` and explicit `width`/`height` (or `aspect-[4/5]` wrapper) so the browser reserves space and doesn't block paint.
- Keep `loading="lazy"` for off-screen items; force `loading="eager"` + `fetchPriority="high"` for the first card only.

### 3. Skeleton cards instead of full-page spinner
- `Feed.tsx`: while `initialLoading`, render 2 `PostCardSkeleton`s (avatar circle + caption bar + 4:5 image block + reaction row) using the existing `Skeleton` component. Same layout, no spinner jump.

### 4. Lighter comment-count query
- Replace `from('post_comments').select('post_id').in(...)` (returns every row) with a single grouped count via `select('post_id', { count: 'exact', head: false })` per post id batch — or simpler: keep the current shape but add `.limit(1000)` cap and document it. Volume is tiny today; the win is later. Mark as low priority but include while we're in the file.

### 5. Preload the Feed route chunk
- In `App.tsx`, kick off the `Feed` import in a `useEffect` after Index mounts (or use `<link rel="modulepreload">`) so navigating to `/feed` doesn't pay the chunk-fetch cost.

### 6. Defer composer mount
- In `Feed.tsx`, lazy-import `PostComposer` (it pulls Dialog + image-utils + upload-utils). It's not needed for first paint.

## Out of scope

- Server-side pagination cursor (keep current 20-row limit).
- CDN tuning / cache headers (storage already serves with caching).
- Reworking realtime subscriptions.

## Files to touch

- `src/hooks/useFeed.ts` — split fetch + enrich into two state updates, expose `initialLoading`.
- `src/components/feed/PostCard.tsx` — transformed image URL, dimensions, eager first image.
- `src/components/feed/PostCardSkeleton.tsx` — new.
- `src/pages/Feed.tsx` — render skeletons; lazy `PostComposer`.
- `src/App.tsx` — preload Feed chunk.

## Expected result

- First paint of feed cards in **~300–500ms** after route enter (skeletons), real text content as soon as the `posts` row returns, images progressively swap in at the right size. No more multi-second blank spinner.
