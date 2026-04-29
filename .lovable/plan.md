## Problem

Seen activity is broken in chat:

- Recent messages have **no rows** in `message_seen_by` even though both users opened the chat (last seen-record was Apr 28; messages from Apr 29 have none).
- The check-mark on outgoing messages always shows a single grey tick (`Check`), never the blue double tick (`CheckCheck`), so the sender can't tell if their message was seen.
- The recent performance refactor stopped updating `messages.status`, but the bubble still reads `msg.status` to decide which tick to render — so every message looks "sent".
- Seen upserts are sent fire-and-forget (`void supabase...`), so RLS/auth failures (e.g. the recent "Refresh Token Not Found" error) silently swallow them. Nothing tells us why no row was inserted.

## Goal

Seen activity must be visible and reliable:

1. When the recipient has the chat open, the sender's last message gets a **blue double tick** within ~1 second.
2. Seen-by avatars (Messenger style) appear under the last message each participant has read.
3. Works after a session refresh (no silent failure on transient auth issues).

## Changes

### 1. Derive tick color from `seenBy`, not from `messages.status`
In `src/components/chat/MessageBubble.tsx`:

- Replace the `switch (msg.status)` block with logic that uses the `seenBy` prop already passed in:
  - `seenBy.length > 0` → blue `<CheckCheck className="text-primary" />` (seen)
  - else if message is older than ~1s and confirmed delivered → grey `<CheckCheck />` (delivered)
  - else → grey `<Check />` (sent)
- Keep `msg.status === 'sending'` / failed states intact so optimistic sends still show a clock/retry.
- This removes the dependency on the no-longer-updated `status` column.

### 2. Make seen writes observable and resilient
In `src/components/chat/ChatView.tsx`:

- Stop using `void` for seen upserts. Await them and log the error to console (silent for the user, visible during debugging).
- Wrap the bootstrap "mark all incoming as seen" in a small helper `markSeen(messageIds)` and reuse it from:
  - bootstrap (initial 50 messages),
  - the realtime `INSERT messages` handler,
  - a new `visibilitychange` listener (re-mark on tab refocus),
  - a window `focus` listener (re-mark when returning to the app).
- Use `upsert(rows, { onConflict: 'message_id,user_id', ignoreDuplicates: true })` (the unique constraint already exists on the table, so this is safe).
- If a seen write fails because of an expired token, call `supabase.auth.refreshSession()` once and retry; if it still fails, surface a one-time toast so the user knows to re-login instead of staring at an unread chat.

### 3. Filter seen realtime by the visible message IDs
In the same `seenChannel`:

- Build a `Set` of currently visible message IDs from `messages` and ignore inserts for IDs not in the set. Prevents wasted React updates and stops cross-conversation noise.
- Keep the existing `setSeenRecords` dedup check.

### 4. Robust "last seen per user" on the sender side
Already implemented in `getLastSeenMessageIds`, but:

- Memoize keyed on `messages.length`, the latest message id, and `seenRecords.length` so the map only rebuilds when something actually changes.
- Pass the resulting `seenBy` array to `MessageBubble` only for the message that is the latest-seen for at least one user (current behaviour) — confirm no off-by-one when the user reads their own message.

### 5. Keep `cloud_status` healthy and surface auth issues
In `src/contexts/AuthContext.tsx`:

- On `TOKEN_REFRESHED` / `SIGNED_OUT` events, clear in-memory caches so a stale uid never silently fails RLS.
- If `getSession()` throws `refresh_token_not_found`, redirect to `/login` instead of leaving the app in a half-authenticated state where seen writes silently 401.

## Files to change

- `src/components/chat/MessageBubble.tsx` — derive tick from `seenBy`.
- `src/components/chat/ChatView.tsx` — robust `markSeen`, focus/visibility re-mark, filtered seen realtime.
- `src/contexts/AuthContext.tsx` — handle expired refresh token gracefully.

## Out of scope

- No DB schema changes; the `message_seen_by` table and its unique constraint are already correct.
- No visual redesign of the bubble.
- No changes to reactions, replies, stories, or notification preferences.
