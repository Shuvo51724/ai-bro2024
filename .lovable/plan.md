## What I found

The bottom-right icon in your screenshot is the in-app debug panel launcher that was added earlier. It is not part of the chat UI, so I will hide/remove it from normal use.

For the tick/seen issue, the current code has three problems:

1. The header and ticks do not use the same online logic. `ChatView` treats recent `last_seen` as online, but `ChatHeader` only checks `is_online`, so the top can still show “last seen” while the other user is actually active.
2. The online calculation depends on `Date.now()` inside a memo, but it only recalculates when participant data changes. If `last_seen` becomes stale or recent, the UI may not refresh at the right time.
3. Seen avatars only appear when a `message_seen_by` row exists. The database shows many of the other user’s replies prove they saw your earlier messages, but some of your messages still have no explicit seen row from them. I’ll add a safe UI fallback so if the other user sends a later message in the same chat, your previous message can be treated as seen and show their avatar.

## Plan

### 1. Hide the bottom-right debug launcher safely
- Update the debug panel so it does not show the floating bug button in normal chat use.
- Keep the debug event system intact so auth/RLS/seen logs do not break.
- If needed, keep debug accessible only through an explicit developer trigger, not as a visible button on the chat screen.

### 2. Make online/double-tick status consistent
- Create one shared “is participant active” check:
  - online if `is_online === true`, or
  - online if `last_seen` is within a recent window, such as 60–90 seconds.
- Use that same result for:
  - the chat header “Online” label and green dot,
  - the message double tick.
- Add a lightweight timer so recent `last_seen` status refreshes on screen without needing a new database event.

Expected behavior:

```text
Recipient offline -> single grey tick
Recipient active/online -> double grey tick
Recipient seen/read -> no tick; avatar appears
```

### 3. Make seen avatars appear more reliably
- Keep using real `message_seen_by` records when they exist.
- Add an inferred seen fallback for direct chats:
  - if the other user sends a message after one of your messages, the latest of your prior messages can show their avatar as seen.
  - this does not fake database data; it only fixes the UI when the other person’s reply proves they already read the message.
- Keep the Messenger-style rule: show the avatar only under the latest message they have seen, not under every message.

### 4. Strengthen realtime updates
- Ensure new sent message IDs are tracked immediately so incoming seen events are not ignored.
- Keep the existing mark-seen retry/auth logging.
- Add/update debug logs only internally; they will not display as a bottom-right UI widget unless explicitly enabled.

## Files to update

- `src/components/chat/ChatView.tsx`
  - shared active/online calculation
  - timer-based refresh
  - seen-avatar fallback based on later replies
- `src/components/chat/ChatHeader.tsx`
  - use the same active/online result as message ticks
- `src/components/debug/DebugPanel.tsx` and/or `src/App.tsx`
  - hide/remove the visible bottom-right debug launcher without breaking debug logging

## No database change expected

This should be a frontend-only fix. I do not plan to change the database unless implementation reveals a policy issue that must be corrected.