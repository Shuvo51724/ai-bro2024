# Plan: Admin Can Permanently Remove Users

Add a destructive "Delete User" action next to the existing Ban button on the admin user detail dialog. Deleting a user wipes the auth account + all their data across the app.

## What the user gets

In **Admin → Users → [click user]**, the detail dialog will show two buttons:
- **Ban / Unban** (existing)
- **Delete User** (new, destructive red, with confirmation)

Confirmation dialog requires typing the username to confirm — prevents accidental deletes. Self-delete is blocked (admin can't delete their own account from the panel).

## What gets deleted

When an admin removes a user, the following is purged:
- `auth.users` row (the actual account — they can no longer log in)
- `profiles` row
- `user_roles` rows
- `messages` they sent (rows + any attached files in `message-attachments` storage)
- `stories` they posted (rows + files in `stories` storage)
- `story_views` they recorded
- `message_reactions`, `message_seen_by`, `message_deletions` they created
- `contacts` rows where they appear (either side)
- `conversation_participants` rows (removes them from group chats; direct chats become empty shells)
- `notification_preferences` row
- avatar file in `avatars` storage

## How it works (technical)

**New edge function: `supabase/functions/admin-delete-user/index.ts`**
- `verify_jwt = false`, validates JWT in code via `SUPABASE_JWKS`
- Checks caller has `admin` role via `has_role` RPC
- Refuses if `target_user_id === caller_user_id`
- Body: `{ target_user_id: string, confirm_username: string }` (Zod-validated)
- Loads target profile, verifies `confirm_username` matches
- Uses `SUPABASE_SERVICE_ROLE_KEY` client to:
  1. List + remove storage files: target user's avatar, all their stories media, all message attachments where `messages.sender_id = target`
  2. Delete DB rows in dependency order: `message_seen_by`, `message_reactions`, `message_deletions`, `story_views`, `stories`, `messages` (their own), `contacts` (both sides), `conversation_participants`, `notification_preferences`, `user_roles`, `profiles`
  3. Call `supabase.auth.admin.deleteUser(target_user_id)` last
- Returns `{ deleted: true, counts: {...} }`

**Frontend changes — `src/pages/Admin.tsx`**
- Add `Trash2` icon import + `showDeleteConfirm` state + `deleteConfirmText` state
- Add red **Delete User** button in the user detail dialog (hidden if `selectedUser.user_id === user.id`)
- New confirmation `Dialog` requiring the admin to type the exact username, then calls `supabase.functions.invoke('admin-delete-user', { body: { target_user_id, confirm_username } })`
- On success: toast "User deleted", close both dialogs, `fetchData()`

## Files

**Create**
- `supabase/functions/admin-delete-user/index.ts`

**Edit**
- `src/pages/Admin.tsx` — add Delete button + confirmation dialog + handler

No DB schema changes. No new secrets needed (uses existing `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, `SUPABASE_JWKS`).

Approve and I'll build it.
