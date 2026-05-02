## Goal

When a viewer reacts (or changes/removes a reaction) on a story, the owner's open Viewers sheet should update the emoji column live — no refresh needed.

## Current behavior

`StoryViewersSheet` fetches `story_views` + `story_reactions` once when opened, then never refreshes. Reactions arriving afterward are invisible until the sheet is closed and reopened.

`story_reactions` is already in the `supabase_realtime` publication, so no DB migration is needed.

## Changes

### `src/components/stories/StoryViewersSheet.tsx`

1. After the initial fetch, subscribe to a Postgres-changes channel scoped to the current `storyId`:
   - Channel name: `story-reactions-${storyId}`
   - Filter: `event: '*'`, `schema: 'public'`, `table: 'story_reactions'`, `filter: story_id=eq.${storyId}`
2. Handle each event by updating the local `viewers` state:
   - **INSERT / UPDATE**: set `emoji` for that `user_id`. If the reactor isn't already in the viewers list (edge case: reacted without a recorded view), append a new row — fetch their profile lazily via a small `profiles` query and the current timestamp.
   - **DELETE**: clear `emoji` for that `user_id` (keep the viewer row).
3. Tear the channel down on unmount, sheet close, or `storyId` change via `supabase.removeChannel(channel)`.
4. Keep the existing one-shot fetch for the initial render.

### Optional polish

- Also subscribe to `story_views` inserts so newly-arriving viewers appear live while the sheet is open. Requires adding `story_views` to the realtime publication via a tiny migration:
  ```sql
  ALTER PUBLICATION supabase_realtime ADD TABLE public.story_views;
  ```
  I'll include this so both viewers and reactions stream in live.

## Files

- Edit `src/components/stories/StoryViewersSheet.tsx`
- New migration adding `story_views` to `supabase_realtime`

## Out of scope

No UI restyle, no changes to `StoryViewer` reaction sending logic (already correct), no notification changes.