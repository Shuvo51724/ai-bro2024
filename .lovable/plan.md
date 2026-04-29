## What I found (the real bug, not what we thought)

I queried the database directly to check what is actually happening.

**Direction A — your messages (robin → other user):**
The other user has NEVER marked any of your messages as seen. The `message_seen_by` table has zero rows for `sender_id = robin`. That's why no avatar ever appears under your bubbles.

**Direction B — their messages (other user → robin):**
Every one of their messages has a seen entry from robin within ~1 second. So when *you* receive a message, the seen flow works perfectly.

So the previous fixes to `MessageBubble` (single ✓ / double ✓✓ / hide-when-seen) are actually correct. The reason the screenshot looks broken is that:

1. The recipient's session is never calling `markSeen` for your messages.
2. Both profiles currently have `is_online = false` in the DB (last update hours ago), so even when the recipient is actively typing, the ticks correctly stay at single ✓ because we never flip them back to online quickly enough.

There's also a small data smell: the recipient profile (`7f9da9ef…`) has `username = NULL`, suggesting they signed up but never completed the profile. Anything that gates by username could silently break their seen flow.

## Plan

### 1. Find why the recipient never marks messages as seen
Add a one-shot diagnostic: when the chat opens and `markSeen` is skipped or fails, log it to the in-app debug panel with a clear reason (no user, no ids, RLS denial, JWT expired, etc.). We already have `logDebug`; we just need to also log the *skip* cases (`!user`, `!messageIds.length`, tab hidden) so we can see, on the recipient's device, why it never fires.

Likely causes (in order of probability):
- The recipient never actually opens the conversation in the foreground — `markSeen` only runs when they enter `ChatView` or the tab becomes visible. If they only see the notification and reply from somewhere else, no seen row is written.
- Their auth session is stale and `upsert` is being silently rejected. The current `markSeen` already retries after `refreshSession()`, but only when the error message contains "jwt"/"auth"/"refresh". A 401 with a generic message would slip through. Broaden the auth-retry detection to also cover HTTP status 401 / PostgREST code `PGRST301`.
- `auth.uid()` returns NULL during the upsert (no Authorization header reached PostgREST). Add an explicit `getSession()` check right before the upsert and log the result.

### 2. Make presence reflect reality so ✓✓ actually appears
Today we set `is_online = true` only on mount and once every 5 minutes, and to `false` only on `beforeunload` (which is unreliable on mobile). Result: people look offline even while they're actively chatting, so ticks stay at single ✓.

Replace this with:
- A 30-second heartbeat (`is_online = true`, `last_seen = now()`) while the tab is visible.
- Flip to `is_online = false` on `visibilitychange → hidden` and on `pagehide` (mobile-safe), in addition to `beforeunload`.
- Treat anyone whose `last_seen` is within the last 60 seconds as online on the client, even if `is_online` hasn't been refreshed yet. This is the trick WhatsApp/Messenger use to avoid flicker.

This means: as soon as the recipient opens the app, the next message you send shows ✓✓; if they close the tab, within ~60s your subsequent messages drop back to ✓.

### 3. Make the "seen" avatar appear the moment they read
Two small follow-ups so the avatar shows reliably once data starts flowing:

- The `seen` realtime channel currently filters by `knownMessageIdsRef`, which is populated from the bootstrap (the last 50 messages). When a brand-new message you just sent gets seen, the seen INSERT arrives — make sure the message id from your own optimistic INSERT is added to `knownMessageIdsRef` *before* the seen event can arrive (it's currently added in the message INSERT handler, which is fine for the recipient but races for the sender). Add the real id to the set inside `sendMessage` once the insert returns.
- When `participants` reloads (e.g., the recipient finally fills in their username), re-derive `seenBy` so the avatar can render. Today `seenBy` already depends on `participants`, so just verify the `MessageBubble` `memo` doesn't block the re-render — pass a stable `seenBy` reference via `useMemo` keyed on `seenRecords + participants` so memoized bubbles update.

### 4. Guard against the NULL-username recipient case
The other account has no username. If anything in the seen flow (or any RLS policy) silently depends on a non-null username, fix it by either:
- Backfilling the username from `auth.users.raw_user_meta_data->>'username'` when missing on profile load, or
- At minimum, surfacing a banner asking that user to complete their profile.

We don't yet know this is the cause — but it's worth ruling out while we're in here.

## Technical details

Files to change:
- `src/components/chat/ChatView.tsx`
  - Broaden auth-retry detection in `markSeen` (status 401, PGRST301, empty message).
  - Pre-`upsert` `getSession()` check; log when session is missing.
  - Log all skip paths (`!user`, `!ids.length`, `document.hidden`).
  - Add real message id to `knownMessageIdsRef` immediately after server insert in `sendMessage`.
  - Memoize `seenBy` arrays so `MessageBubble`'s `memo` updates correctly.
- `src/contexts/AuthContext.tsx`
  - Replace 5-minute interval with 30-second visible-tab heartbeat.
  - Add `visibilitychange`, `pagehide` offline handlers; keep `beforeunload`.
- `src/components/chat/ChatView.tsx` (presence)
  - Compute `recipientOnline` as `is_online === true || (last_seen within 60s)`.

No DB migration is required for the bug fix itself. If we choose to backfill missing usernames (step 4), that becomes a separate migration we'll confirm with you first.

## Out of scope

- Changing the seen-receipt UX (still Messenger-style: avatars on the latest seen msg per user, ticks otherwise).
- Push notifications wake-up to mark-as-seen in the background — that requires a service worker and is a much larger piece of work.
