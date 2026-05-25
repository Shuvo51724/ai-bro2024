## Problem

After the recent security hardening migration, two regressions appeared:

1. **"Could not load conversations / schema cache" error** — the app is slow and shows a red error toast. This points to queries still referencing columns that were moved off `profiles` (`chat_pin`, `active_session_id`) into the new `user_secrets` table, or RPCs whose signatures changed. PostgREST returns a schema-cache error when a client queries a missing column.

2. **"Media unavailable" on chat images** — the `message-attachments` bucket was switched from public to private, but the message rendering code still builds a plain public URL (`getPublicUrl`) instead of a signed URL. Private bucket + public URL = broken images for every existing and new attachment.

## Fix

### 1. Restore conversation loading
- Grep the codebase for any remaining reads/writes of `profiles.chat_pin` and `profiles.active_session_id` and route them through `user_secrets` (the AuthContext/PinLockDialog/ConversationList were updated last turn, but other call sites — `get_chat_bootstrap` RPC, hooks, admin panels — likely still reference the old columns).
- Re-check `get_chat_bootstrap` and any other SECURITY DEFINER RPC the chat list calls; if its SELECT list still mentions the dropped columns, the function itself errors and the whole conversation list fails. Patch the function via a new migration to drop those columns from its return shape.
- Verify EXECUTE grants on the RPCs the chat list uses — if `authenticated` lost EXECUTE on `get_chat_bootstrap`, every load fails. Re-grant where needed.

### 2. Fix chat image rendering
- In the message bubble / attachment rendering path, replace `supabase.storage.from('message-attachments').getPublicUrl(path)` with `createSignedUrl(path, 3600)` and cache the resulting URL per-message for the session.
- Make sure the path stored on new uploads matches the new RLS naming convention `<owner_id>/<conversation_id>/<filename>` (the storage policy added last turn requires this); back-fill the upload helper if it doesn't.
- For older messages whose paths don't fit the new convention, fall back to opening the original via a signed URL request; if the policy rejects, show the existing "Media unavailable / Retry" card (already implemented).

### 3. Performance pass
- The "too slow" symptom is mostly the failing query retrying. Once the schema-cache error is gone, load time should drop. Additionally:
  - Confirm `ConversationList` still uses the cached `my-conversations` helper added earlier and isn't re-fetching on every render.
  - Confirm `NotificationBell` and `useGlobalMessageNotifications` aren't subscribing twice after the AuthContext change.

## Technical details

Files likely to change:
- `supabase/migrations/<new>.sql` — patch `get_chat_bootstrap` (and any other RPC) to stop selecting `chat_pin` / `active_session_id` from `profiles`; re-`GRANT EXECUTE ... TO authenticated` on chat RPCs.
- `src/components/chat/MessageBubble.tsx` (and/or `src/lib/upload-utils.ts`) — switch attachment URL resolution to `createSignedUrl`, add a small in-memory cache keyed by storage path.
- `src/components/chat/ChatView.tsx` / `ConversationList.tsx` — remove any remaining references to the dropped profile columns if grep finds them.
- No UI redesign; this is purely a regression fix.

## Verification
- Reload `/login` → sign in → conversation list loads with no red toast.
- Open a chat with image attachments → images render (signed URL in network tab).
- Send a new image → renders immediately for sender and recipient.
- Run the Supabase linter; confirm no new warnings introduced.
