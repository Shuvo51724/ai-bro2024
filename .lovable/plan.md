## Social upgrade — Stories, Posts feed, Notifications

Turns the chat app into a light social network. Three pillars:
1. **Story enhancements** — viewers list + reactions (currently views are recorded but never surfaced; reactions are sent as DMs).
2. **Posts feed** — a Facebook-style feed where users upload photos or short reels with captions, and others can like/react and comment.
3. **In-app notification center** — a bell icon with a realtime drop-down of likes, comments, story views, and existing message mentions.

### Navigation

The app currently has a single `/` chat view. Adding a **bottom tab bar** (mobile) / **left rail** (desktop) with three tabs:
- **Feed** (`/feed`) — new
- **Chat** (`/`) — existing
- **Profile** (`/me`) — light wrapper around existing profile

Bell icon stays in the top-right of every screen.

---

### 1. Story enhancements

**Viewers list (story owner only)**
- In `StoryViewer.tsx`, when the current story is owned by you, show an "Eye + count" pill at the bottom (already exists — we'll make it tappable).
- Tapping opens a bottom sheet listing viewers (avatar, username, viewed-at, and any reaction emoji they left).

**Story reactions**
- New table `story_reactions (id, story_id, user_id, emoji, created_at)` with unique `(story_id, user_id)` so one reaction per viewer per story; tapping the same emoji again removes it.
- A small emoji bar (❤️ 😂 😮 😢 👍) overlays the bottom of every non-owned story in `StoryViewer.tsx`, replacing the current "send DM emoji" behaviour.
- Owner's viewers sheet shows each viewer's reaction inline.

---

### 2. Posts feed (`/feed`)

**Schema (new tables)**
- `posts (id, user_id, caption, media_url, media_type ['image'|'video'], duration_seconds, created_at, updated_at)` — single media item per post, video duration capped at 40s, file size capped at 10MB on the client.
- `post_reactions (id, post_id, user_id, emoji, created_at)` — same shape as message_reactions; unique `(post_id, user_id)`.
- `post_comments (id, post_id, user_id, content, created_at, updated_at)`.
- New public storage bucket `post-media` (10MB limit enforced client-side).

**RLS**
- Posts are visible to all signed-in users (a public feed). Inserts/updates/deletes restricted to the author. Reactions and comments: any signed-in user can read & insert their own; only the comment author (or post author) can delete.
- Reuse the existing `is_admin`-style admin override patterns where appropriate.

**UI**
- `pages/Feed.tsx` — vertical scrollable timeline of posts (most recent first).
- `components/feed/PostCard.tsx` — avatar + username + timestamp, media (image or `<video controls>` for reels), caption, reaction bar (❤️ 😂 😮 😢 👍 with live counts), comment count, "Comment" button.
- `components/feed/PostComposer.tsx` — fixed FAB ("+") opens a dialog: pick file → preview → caption textarea → post. Uses existing `compressImage` for photos. For videos: read duration via `<video>` metadata, reject if `>40s` or `>10MB`.
- `components/feed/CommentsSheet.tsx` — bottom sheet listing comments + input box. Supabase realtime channel keeps reactions/comments live.

**Limits & validation**
- Client-side: image ≤10MB (compressed first), video ≤10MB and ≤40s.
- Caption: max 500 chars (zod validation).

---

### 3. In-app notification center

**Schema**
- `notifications (id, user_id, type ['post_like'|'post_comment'|'story_view'|'story_reaction'|'message_mention'], actor_id, post_id?, comment_id?, story_id?, message_id?, conversation_id?, read boolean default false, created_at)`.
- RLS: each user sees only their own notifications; can mark them read. Inserts done via DB triggers (security definer).

**Triggers (server-side)**
- After `INSERT` on `post_reactions` → notify post owner (skip if actor == owner).
- After `INSERT` on `post_comments` → notify post owner.
- After `INSERT` on `story_views` → notify story owner (deduped: only one notification per viewer per story).
- After `INSERT` on `story_reactions` → notify story owner.

**UI**
- `components/notifications/NotificationBell.tsx` — bell icon + unread badge in top header (shown on every page).
- `components/notifications/NotificationSheet.tsx` — drop-down/sheet listing recent notifications, grouped by day. Clicking a notification navigates to the relevant post / story / chat and marks it read.
- Realtime: subscribe to `INSERT` on `notifications` filtered by `user_id`; combine with existing browser desktop-notification permissions so users are also pinged on the OS level if they've opted in.

---

### Files to be created / edited

**New**
- Migration: tables + RLS + triggers + storage bucket
- `src/pages/Feed.tsx`
- `src/components/feed/PostCard.tsx`
- `src/components/feed/PostComposer.tsx`
- `src/components/feed/CommentsSheet.tsx`
- `src/components/feed/ReactionBar.tsx` (shared with stories)
- `src/components/notifications/NotificationBell.tsx`
- `src/components/notifications/NotificationSheet.tsx`
- `src/components/stories/StoryViewersSheet.tsx`
- `src/components/layout/AppShell.tsx` (top bar with bell + bottom/left tab nav)
- `src/hooks/useFeed.ts` (paginated posts + realtime)
- `src/hooks/useInAppNotifications.ts`

**Edited**
- `src/App.tsx` — register `/feed` route
- `src/pages/Index.tsx` — wrap in AppShell
- `src/components/stories/StoryViewer.tsx` — viewers sheet + reaction bar (replace current DM-send flow)
- `src/components/stories/StoriesBar.tsx` — minor (no functional change expected)
- `src/hooks/useGlobalMessageNotifications.ts` — also write a row into the new `notifications` table for mentions so they appear in the bell

### Notes & limits

- Videos are stored uncompressed (browsers can't easily transcode). The 10MB / 40s caps keep storage and bandwidth reasonable. A future iteration could add thumbnail generation via an edge function.
- This is one large feature — implementation will land in two waves so each is independently functional: **Wave 1** = posts feed + notifications schema/triggers; **Wave 2** = story viewers/reactions + notification bell UI. Both share the new migration so it ships in one go.
- All new tables get RLS from day one; nothing user-generated is publicly readable without auth.
