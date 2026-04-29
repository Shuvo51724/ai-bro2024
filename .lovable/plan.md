# App-wide optimization & bug fixes

Goal: tighten performance, fix the visible bugs in the console, and improve responsiveness — without changing how anything looks or works.

## Bugs to fix

1. **`reactions fetch failed` (UUID error)**
   `useMessageReactions.trackMessageIds` is being called with optimistic message ids like `tmp-…`, which the DB rejects with `invalid input syntax for type uuid`. Filter those out before tracking and before querying.

2. **React ref warning on `LinkCard`**
   `MediaRenderer` sometimes returns `<LinkCard />` as its root element. When framer-motion's `cloneElement` flow forwards a ref through wrappers, it eventually reaches a function component that doesn't accept refs. Wrap `MediaRenderer`'s link-card return path in a plain `<div>` (or convert `LinkCard` to `forwardRef`) to silence the warning. Pick the wrapper-div fix — smaller and safer.

3. **Redundant `.update({ status: 'seen' })` per realtime INSERT**
   Currently every incoming message triggers an `UPDATE messages` and an `upsert` into `message_seen_by` from every recipient simultaneously — heavy on writes and triggers another realtime UPDATE round-trip per message. Batch to a single `upsert` into `message_seen_by` only; drop the per-message `messages.status` update inside the realtime handler (the on-open code path already handles it).

4. **`getLastSeenMessageIds` runs on every render**
   It scans `messages × seenRecords` each render. Memoize with `useMemo` keyed on `[messages, seenRecords, user?.id]`.

5. **`reply lookup is O(n²)`**
   In the message map, `messages.find(m => m.id === msg.reply_to)` runs per row. Build a `Map<id, ChatMessage>` once with `useMemo`.

## Performance optimizations

6. **Memoize `MessageBubble`**
   Wrap `MessageBubble` in `React.memo` so re-renders triggered by typing/seen updates don't re-render every bubble. Pass stable callbacks from `ChatView` via `useCallback`.

7. **Stabilize callbacks in `ChatView`**
   `handleUnsend`, `handleDeleteForMe`, `setReplyTo`, `scrollToMessage`, and the per-row `onToggleReaction` should be stable (`useCallback`) so memoized bubbles don't invalidate.

8. **Drop heavy `framer-motion` AnimatePresence on every bubble**
   AnimatePresence + per-bubble `motion.div` adds layout & animation cost for hundreds of messages and is the source of the `MotionDOMComponent` ref propagation. Keep the entry animation only on the *latest* message, render older ones as plain divs. Easy heuristic: animate only when `msg.id === messages[messages.length - 1].id`.

9. **Throttle `seenRecords` state churn**
   The seen-by realtime appends one record at a time per recipient; large groups can cause many state updates back-to-back. Coalesce via a small `setTimeout(0)` flush queue, or `setSeenRecords(prev => prev.some(...) ? prev : [...prev, rec])` to dedupe.

10. **`ConversationList` realtime debounce already exists** — keep as-is. Add the same dedupe + early-return for the `partsChannel` watcher in `useGlobalMessageNotifications` (sender info cache is good).

11. **`StoriesBar` N+1 grouping**
    `stories.filter(...)` inside the `userIds.map` is O(n²). Build a `Map<userId, Story[]>` in one pass.

## Responsiveness / mobile polish

12. **Prevent iOS zoom on input focus**
    `Input` already uses `text-base sm:text-sm` — keep it. Verify the same on `Login`, `Register`, and `SearchUsersDialog` inputs (apply `text-base` on mobile if missing).

13. **`scrollToBottom` uses `setTimeout(100)` + `scrollIntoView`**
    On slow devices the message bounces. Switch to `requestAnimationFrame` + `behavior: 'auto'` for the optimistic send path; keep smooth for incoming messages.

14. **`ChatView` input area `<input type="file">` is re-mounted on every render** — fine, but make the paperclip button `aria-label="Attach file"` for a11y.

## Out of scope (not touched)

- DB schema, RLS, edge functions
- Auth flow, routing
- Visual design / theme tokens
- The `supabase/integrations` generated files

## Files that will change

- `src/hooks/useMessageReactions.ts` — filter `tmp-` ids
- `src/components/chat/MediaRenderer.tsx` — wrap LinkCard return in div
- `src/components/chat/ChatView.tsx` — memoize maps, stable callbacks, drop redundant status update, scroll tweak, only animate latest bubble
- `src/components/chat/MessageBubble.tsx` — `React.memo`, conditional motion wrapper
- `src/components/stories/StoriesBar.tsx` — single-pass grouping

Approve to apply.