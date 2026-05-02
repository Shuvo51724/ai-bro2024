I found the main reason it still does not show Online: the current presence system stores `is_online` in the profile row, but the user’s own profile is not being updated to online in the captured requests/data. That means other users keep receiving `is_online: false` and old `last_seen` values, so the header correctly stays offline even when the app is open.

Plan:

1. Make presence update reliable at the app level
- Add a small reusable presence heartbeat hook/component that runs whenever a user is authenticated.
- On mount, on tab focus, and on every heartbeat, update the current user profile with:
  - `is_online: true`
  - fresh `last_seen`
- Keep the existing unload/sign-out offline behavior, but prevent it from immediately overriding the online heartbeat during preview reloads or quick tab switches.

2. Avoid duplicate/conflicting online/offline updates
- Move or consolidate the online/offline logic currently inside `AuthContext.tsx` so there is only one source responsible for presence updates.
- Add error logging for failed profile updates so if RLS/session issues happen, the debug panel will show the failure instead of silently staying offline.

3. Make the chat header use the freshest presence state
- Keep `ChatView.tsx` deriving `recipientOnline` from `is_online === true` OR recent `last_seen`.
- Tighten the direct-chat header logic so `Online` text, green dot, and double-check behavior all use exactly the same derived state.
- Ensure periodic refetch continues to update `otherUser`, not just `participants`.

4. Improve conversation list presence consistency
- Update `ConversationList.tsx` to treat recent `last_seen` as online too, matching the chat header.
- Add a lightweight periodic refresh or profile realtime listener for conversation list presence so the online dot updates without needing a new message.

5. Verify with current data flow
- Confirm the current user profile updates to online after login/page load.
- Confirm another open chat sees `Online` when that user is active.
- Confirm after sign-out/close or after the grace period, the header falls back to `Last seen HH:mm` instead of staying Online.

Files to edit after approval:
- `src/contexts/AuthContext.tsx`
- `src/components/chat/ChatView.tsx`
- `src/components/chat/ChatHeader.tsx` if needed for prop cleanup
- `src/components/chat/ConversationList.tsx`
- optionally a new small hook/component such as `src/hooks/usePresenceHeartbeat.ts`