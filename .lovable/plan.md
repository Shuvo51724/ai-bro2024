## Goal

Make the app feel noticeably faster (initial load, route switches, feed/chat first paint) without changing any feature, behavior, or visual design.

## Changes

### 1. Smaller, smarter JS bundle (Vite)
- Add `build.rollupOptions.output.manualChunks` in `vite.config.ts` to split heavy libs into their own cached chunks:
  - `react-vendor` (react, react-dom, react-router-dom)
  - `supabase` (@supabase/supabase-js)
  - `charts` (recharts) — already only used by Admin
  - `emoji` (emoji-mart, @emoji-mart/*)
  - `motion` (framer-motion)
  - `radix` (all @radix-ui/*)
- Enable `build.target: 'es2020'` and `cssCodeSplit: true` (default, confirm).
- Result: shared vendor chunks cache between routes; Admin-only `charts`/`emoji` no longer ship on first load.

### 2. Lazy-load heavy components currently eager
Currently `Index.tsx` (home/chat) eagerly imports many large pieces. Convert these to `React.lazy` + `Suspense` (no UI/behavior change, just deferred fetching):
- `StoriesBar`, `CreateGroupDialog`, `SearchUsersDialog`, `UserProfileSheet`, `PinLockDialog` in `ConversationList.tsx` (open on demand only).
- `CallOverlay` and `AudioCallProvider`'s heavy bits in `Index.tsx`.
- `EmojiPicker` / `emoji-mart` wherever imported (defer to first open).
- `StoryViewer`, `CreateStoryDialog`, `StoryViewersSheet` in `StoriesBar`.
- `CommentsSheet`, `EditPostDialog` in `PostCard` (open on demand).
- `MentionAutocomplete`, `VoiceRecorder`, `ImageLightbox`, `ReactionPicker` in chat components (open on demand).

### 3. Preload critical chunks
- Add `<link rel="preconnect">` and `<link rel="dns-prefetch">` for the Supabase URL in `index.html` so the first auth call is faster.
- Add `<link rel="modulepreload">` (via Vite's automatic preload) — already on by default; confirm not disabled.

### 4. Image performance
- `PostCard` already uses Supabase image transform + `width=800&quality=75`. Add `srcSet` (400w/800w/1200w) + proper `sizes` for retina/large screens — fewer wasted bytes on small viewports.
- Avatars: load through the same `render/image` endpoint at width=96 to shrink avatar payloads.
- Stories thumbnails: width=200.

### 5. Feed query optimization
`useFeed.enrich` already batches in parallel. Two small wins:
- Replace the per-row `comment_count` aggregation by selecting `post_comments(post_id, count)` via PostgREST or by switching to a single grouped count query — avoids loading every comment row just to count them. Falls back to current path if the grouped query errors.
- Cap initial enrichment to the first 10 visible posts; enrich the rest as the user scrolls (IntersectionObserver). Keeps "fast paint" intact, reduces initial network.

### 6. Route-level prefetch
- Already lazy-loads `Feed`, `Admin`, `Register`, etc. Add a similar background warm for `Login` after auth state resolves to `unauthenticated` so the login route is instant.
- Add `prefetch on hover` for the Admin link and the Feed nav tab (`onMouseEnter` triggers `import(...)`).

### 7. Reduce re-renders
- Memoize `ConversationList` row item with `React.memo` and a stable comparator (id + lastMessage + relationship + isHidden + isLocked + isOnline). Presence ticks currently re-render the whole list every minute.
- Memoize `PostCard` with `React.memo`.

### 8. Service worker (lightweight runtime cache)
Optional, but big win for repeat visits: register a tiny service worker that caches built JS/CSS chunks (`/assets/*`) with a stale-while-revalidate strategy. No offline UI, no precache manifest — just speeds up reloads. Skip if user prefers not to add SW.

### 9. Drop unused work on first paint
- `FeedPreloader` currently warms `Feed` after 1.5s on every route. Only warm it when the user is authenticated and on `/`.
- `DebugPanel` mounts on every route — gate it to dev mode only (`import.meta.env.DEV`) so it's tree-shaken from production.

## What is NOT changed

- No feature removed, no UI redesign, no auth/RLS/database changes.
- All realtime channels, telemetry, consent banner, admin dashboard, stories, calls, notifications keep working exactly as today.
- No breaking API changes; all changes are internal.

## Files to edit

- `vite.config.ts` — manualChunks, build target.
- `index.html` — preconnect to Supabase.
- `src/App.tsx` — gate `DebugPanel` to dev, scope `FeedPreloader`.
- `src/pages/Index.tsx` — lazy-load `CallOverlay`, story/group dialogs.
- `src/components/chat/ConversationList.tsx` — lazy dialogs, `React.memo` rows, prefetch on hover.
- `src/components/feed/PostCard.tsx` — lazy `CommentsSheet`/`EditPostDialog`, `React.memo`, `srcSet`.
- `src/hooks/useFeed.ts` — grouped comment counts, progressive enrichment.
- `src/components/stories/StoriesBar.tsx` — lazy viewer/create dialogs, smaller thumbs.
- `src/components/layout/AppShell.tsx` — hover-prefetch nav targets.
- (Optional) `public/sw.js` + small registration in `main.tsx`.

## Expected impact

- Initial JS shipped to `/` and `/feed`: ~30–50% smaller (emoji-mart, recharts, framer-motion, most Radix dialogs deferred).
- First Contentful Paint on slow networks: noticeably faster due to preconnect + smaller critical bundle.
- Repeat visits: near-instant if SW is enabled.
- Feed scrolling: smoother (memoized cards, fewer re-renders from presence ticks).
