## Problem

The chat header keeps showing "Last seen 16:18" even when the recipient is actively online. Two real causes:

1. **Header status uses raw `otherUser.is_online`/`last_seen` only.** `ChatHeader.tsx` reads `otherUser?.is_online` directly for both the green avatar dot and the "Online / Last seen" text. The unified `otherUserDisplay` (which flips `is_online` to true when `last_seen` < 90s) is passed in, but the header text falls back to `last_seen` formatting whenever the boolean is false — and if the realtime UPDATE for `profiles` is missed, the row stays stale forever.

2. **`postgres_changes` on `profiles` is unreliable for presence.** The subscription in `ChatView.tsx` re-subscribes every time `participants` changes (it's in the deps), and updates only land if the recipient's heartbeat actually writes a new row while the viewer is subscribed. There's no periodic refetch, so a missed event = stuck status.

3. **Heartbeat flips offline too aggressively.** `AuthContext.tsx` calls `setOffline()` on every `visibilitychange` to hidden — switching tabs for a second marks the user offline until they come back and the next 30s tick fires.

## Fix

### `src/components/chat/ChatHeader.tsx`
- Accept a single derived `statusText` prop ("Online", "typing…", "Last seen HH:mm", "Offline") and an `isOnline` boolean from the parent, instead of recomputing from `otherUser.is_online` / `last_seen`. This guarantees header dot + text match the same logic used for ticks.
- Render the green avatar dot from `isOnline` (not `otherUser.is_online`).

### `src/components/chat/ChatView.tsx`
- Compute `recipientIsOnline` once (reusing the existing 90s-recent rule against `nowTick`) and derive `headerStatusText` from it + typing + `last_seen`. Pass both into `ChatHeader`.
- Add a lightweight presence refetch: every 30s (piggy-back on the existing `nowTick` interval) re-select `is_online, last_seen` for the other participant(s) and merge into `participants` / `otherUser`. This makes the UI self-healing when a realtime UPDATE is missed.
- Drop `participants` from the realtime subscription deps — subscribe once per `conversationId` and read `otherIds` from a ref so we don't tear down/re-subscribe on every participant state change (which is what makes events get dropped).

### `src/contexts/AuthContext.tsx`
- Don't immediately mark offline on `visibilitychange → hidden`. Instead, start a 60s timer; cancel it if the tab becomes visible again. Only `pagehide` / `beforeunload` flip offline immediately. This stops brief tab switches from making the user appear offline to peers.
- Keep the 30s visible-tab heartbeat as-is.

## Result

- Recipient heartbeats every 30s while their tab is visible; brief tab switches no longer flip them offline.
- Viewer's header re-derives status from the same 90s-recent rule used for ticks, refetches every 30s as a safety net, and renders "Online" / "Last seen HH:mm" consistently with the green dot and the message ✓✓.

**Files touched:** `src/components/chat/ChatHeader.tsx`, `src/components/chat/ChatView.tsx`, `src/contexts/AuthContext.tsx`.