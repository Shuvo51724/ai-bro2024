I found two likely causes in the current implementation:

1. `story_views` is written with `upsert`, but the table has no UPDATE policy. That can cause the view recording request to fail silently, especially because `StoryViewer` does not await or handle the error.
2. The viewers sheet builds its initial list only from `story_views`. If a reaction exists but the corresponding view row was not recorded, that person’s reaction is ignored when the uploader opens the sheet.
3. The database currently has notification functions, but no triggers are attached, so story view/reaction notifications are not being generated.

Plan to fix:

1. Repair story view recording
   - Add a safe `story_views` UPDATE policy so the current `upsert` can succeed for the viewer’s own row.
   - Update `StoryViewer.tsx` to await the `story_views` write and handle/log errors instead of failing silently.
   - Keep recording views for both image and video stories as soon as the story opens, not when the video ends.

2. Make the uploader’s count update live
   - Add a realtime subscription in `StoryViewer.tsx` when the current user owns the story.
   - Listen for `story_views` INSERT events for the active story.
   - Increment/refetch `viewCount` immediately so the eye count changes while the uploader is watching their own video story.

3. Make the viewers list show reactions even if the view row was missed
   - Update `StoryViewersSheet.tsx` initial loading logic to merge both:
     - users from `story_views`
     - users from `story_reactions`
   - This means if someone reacts to a story, they will appear in the uploader’s viewers sheet even if an older failed view write left no `story_views` row.
   - Use `story_reactions.created_at` as a fallback timestamp for reaction-only entries.

4. Strengthen realtime behavior for story reactions/views
   - Ensure `story_views` and `story_reactions` are both in realtime publication idempotently.
   - Set `REPLICA IDENTITY FULL` for `story_reactions` and `story_views` so UPDATE/DELETE payloads contain enough row data for accurate UI updates.
   - Keep the existing realtime code in `StoryViewersSheet.tsx`, but make it more robust around reaction-only users and profile fetching.

5. Restore uploader notifications
   - Add a migration that creates missing triggers if they do not already exist:
     - `trg_notify_story_view` on `story_views`
     - `trg_notify_story_reaction` on `story_reactions`
   - This will make the uploader’s notification bell receive story view/reaction notifications again.

6. Verify the specific video-story flow
   - Test with one account uploading a video story and another account viewing/reacting.
   - Confirm:
     - uploader eye count updates
     - viewers sheet shows the viewer name
     - viewers sheet shows the reaction emoji
     - notification appears for story view/reaction