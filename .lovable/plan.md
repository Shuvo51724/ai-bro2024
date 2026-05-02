I found the mismatch in the current data and code:

- The story has 2 reactions: `admin` and `Apple`.
- It only has 1 real `story_views` row: `admin`.
- The sheet says `Viewers (2)` because it merges `story_views + story_reactions`, so `Apple` appears due to the reaction.
- The bottom eye count still uses only `story_views`, so it can disagree with the sheet.

Plan to fix it:

1. Make the story owner count use the same logic as the viewers sheet
   - Replace the owner badge count query in `StoryViewer.tsx` so it counts the union of:
     - users in `story_views.viewer_id`
     - users in `story_reactions.user_id`
   - This keeps the eye count and `Viewers (...)` sheet total consistent.

2. Update real-time owner count for both views and reactions
   - Extend the owner real-time subscription in `StoryViewer.tsx` to listen to both `story_views` and `story_reactions` changes.
   - On insert/update/delete, refetch the merged count so the badge updates immediately.

3. Make the viewers sheet more explicit and stable
   - Keep the merged list behavior in `StoryViewersSheet.tsx`.
   - For users who reacted but do not have a view row, show them in the list with their reaction, which matches the screenshot behavior.
   - Ensure list ordering uses the latest known activity time.

4. Add a database safety net for future reactions
   - Add a migration trigger/function so when a non-owner reacts to a story, a `story_views` row is also created if missing.
   - This prevents future cases where someone reacted but never got recorded as a viewer.
   - Backfill current data by inserting missing `story_views` rows from existing `story_reactions`, excluding story owners.

Technical details:

```sql
-- Backfill missing views from existing reactions
insert into public.story_views (story_id, viewer_id, viewed_at)
select sr.story_id, sr.user_id, sr.created_at
from public.story_reactions sr
join public.stories s on s.id = sr.story_id
where s.user_id <> sr.user_id
on conflict (story_id, viewer_id) do nothing;

-- Future safety net: reaction also ensures a view exists
create trigger ... after insert on public.story_reactions
for each row execute function public.ensure_story_view_from_reaction();
```

After this, a story with 2 people in the viewers sheet will also show 2 on the owner’s eye badge, and future reactions will not create count/list mismatches.