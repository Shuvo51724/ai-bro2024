# Add Reply Option to Feed Comments

Enable users to reply to comments on feed posts, creating a threaded conversation under each parent comment.

## Database

Add a migration that extends `post_comments`:
- `parent_id uuid REFERENCES public.post_comments(id) ON DELETE CASCADE` (nullable — null = top-level comment)
- Index on `(post_id, parent_id, created_at)` for fast thread loading
- Keep existing RLS policies (they already cover insert/select/delete by user); replies inherit the same rules

The `notify_post_comment` trigger already notifies the post owner. We'll extend it so when `parent_id` is set, the parent comment's author also gets a notification (skip if replying to self or if already the post owner being notified).

## CommentsSheet UI (`src/components/feed/CommentsSheet.tsx`)

- Fetch all comments for the post (existing query) and group them in-memory: top-level list + a `Map<parentId, Comment[]>` of replies.
- Render top-level comments as today. Beneath each, render its replies indented (left padding + a thin border-l) with smaller avatars.
- Each comment gets a "Reply" button next to the timestamp.
- Tapping Reply sets a `replyingTo` state `{ id, username }`; the composer at the bottom shows a small chip "Replying to @username ✕" above the input. Sending inserts with `parent_id = replyingTo.id` and prefills `@username ` if not already present.
- Clearing the chip cancels reply mode and reverts to top-level comment.
- Realtime INSERT/DELETE handlers updated to also handle replies (they already use post_id filter, so just re-group on state change).
- Long reply threads: collapse replies past the first 2 behind a "View N more replies" toggle per thread.

## Feed count

`comment_count` in `useFeed` counts every row in `post_comments` for a post — replies will naturally count toward the total, which matches typical social-app behavior. No change needed.

## Files

- new: `supabase/migrations/<timestamp>_post_comment_replies.sql`
- edit: `src/components/feed/CommentsSheet.tsx`

No changes to `PostCard.tsx`, `useFeed.ts`, or types beyond what Supabase regenerates.
