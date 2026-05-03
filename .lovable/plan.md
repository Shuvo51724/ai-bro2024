# Edit/Delete Comments + Reactions + Chat Message Editing

Three related improvements:

## 1. Edit & delete own feed comments and replies

`post_comments` already has `updated_at` and the existing RLS lets users update/delete their own rows. UI changes only:

- In `CommentsSheet.tsx`, add a small action row on every comment I own: **Edit**, **Delete** (replaces the standalone trash icon).
- Edit toggles the comment text into an inline `Input` with Save / Cancel buttons; Save calls `update({ content, updated_at: now() }).eq('id', c.id)`.
- Show a subtle "edited" tag next to the timestamp when `updated_at` is meaningfully newer than `created_at` (>2s diff).
- Realtime: add an `UPDATE` listener on `post_comments` filtered by `post_id` to patch the local list.

## 2. Emoji reactions on feed comments and replies

New table `public.post_comment_reactions`:
- `id uuid pk`, `comment_id uuid → post_comments(id) on delete cascade`, `user_id uuid not null`, `emoji text not null`, `created_at timestamptz default now()`, unique `(comment_id, user_id)` (one reaction per user per comment; switching emoji updates the row).
- RLS: `SELECT` for any authenticated; `INSERT/UPDATE/DELETE` only when `auth.uid() = user_id`.

Notification trigger: when someone reacts to a comment, notify the comment author (skip self-react). Reuse the existing `notifications` table with a new `type = 'comment_reaction'`.

UI in `CommentsSheet.tsx`:
- Fetch all reactions for the post's comments (`in('comment_id', ids)`) on open and via realtime.
- Render a reactions row beneath each comment/reply: aggregated chips like `❤️ 3`, `🔥 2`, with my chip highlighted.
- Add a tiny `Smile` button next to the Reply button that opens a small popover with a fixed set: ❤️ 😂 🔥 👍 😮 😢. Tapping toggles my reaction (insert / update emoji / delete if same).
- Notification handling: extend `useNotifications` / `NotificationSheet` rendering to display a friendly line for `comment_reaction` (no schema change, just label).

## 3. Edit own chat text messages

`messages` already has `updated_at` and an RLS policy "Users can unsend their own messages" covering UPDATE by sender. We will:

- Add an `edited_at timestamptz null` column to `messages` (mirrors `posts.edited_at`) so we can distinguish edits from server-side `updated_at` bumps used by other flows.
- In `MessageBubble.tsx`, add an **Edit** item to the dropdown menu for the sender, only when `message_type = 'text'` and `!is_deleted`. Clicking switches the bubble into an inline editor (textarea + Save / Cancel). Save calls `update({ content: trimmed, edited_at: now() }).eq('id', msg.id)` (sender check already enforced by RLS).
- Show a small "· edited" tag next to the timestamp when `edited_at` is set.
- Extend the `ChatMessage` interface with `edited_at: string | null` and propagate it through `ChatView.tsx` and the realtime UPDATE handler (which already refetches/patches the message). Bootstrap RPC `get_chat_bootstrap` returns the whole row, so `edited_at` flows through automatically.

## Files

Migration:
- `supabase/migrations/<ts>_comment_reactions_and_edit.sql`: create `post_comment_reactions` + RLS + `notify_comment_reaction` trigger; add `messages.edited_at`.

Edits:
- `src/components/feed/CommentsSheet.tsx` — edit/delete + reactions UI, realtime listeners.
- `src/components/chat/MessageBubble.tsx` — edit menu item + inline editor + "edited" tag.
- `src/components/chat/ChatView.tsx` — pass `edited_at` through (no logic change beyond the type).
- `src/components/notifications/NotificationSheet.tsx` — render `comment_reaction` line.

No changes needed to `useFeed` (counts are unaffected).
