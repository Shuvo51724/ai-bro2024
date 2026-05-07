## Goal

Make the per-message action affordances on mobile feel like WhatsApp / Messenger: a quick **swipe-right to reply** gesture plus an always-visible compact **3-dot button** for the rest (Unsend, Delete, Edit, Reactions). Keep desktop behavior unchanged. Frontend-only, perf-conscious.

## Changes — `src/components/chat/MessageBubble.tsx`

### 1. Swipe-right to reply (touch only)
- Use the existing `onPointerDown/Move/Up` handlers; add lightweight horizontal-drag tracking when `pointerType === 'touch'`.
- Track `dragX` in a ref (not state) and apply `transform: translateX(...)` directly to the bubble wrapper via `requestAnimationFrame` to avoid React re-renders during drag (perf).
- Show a faint reply icon that fades/scales in behind the bubble as the user drags past ~24px.
- Threshold: release past **64px** → fire `onReply(msg)` and snap back. Below threshold → snap back with CSS transition.
- Vertical movement >10px cancels the gesture (so scrolling still works).
- Disable swipe when `isEditing` is true or message is deleted.

### 2. Always-visible 3-dot button on mobile
- Currently the action cluster is `hidden sm:flex`. Add a separate compact mobile-only ⋯ button positioned at the bubble's top-outer corner (`absolute -top-1`, `-right-1` for received / `-left-1` for sent), `h-6 w-6`, semi-transparent card bg.
- Tapping it opens the existing bottom action sheet (`actionSheetOpen = true`) — reuses all current options including the emoji row.
- Remove long-press as the *only* discovery path: keep long-press as a bonus, but the visible dot ensures discoverability.

### 3. Performance optimizations
- Drag state via `useRef` + direct DOM `style.transform`; only set React state on gesture start/end to flip the swipe-icon visibility.
- Add `touch-action: pan-y` on the bubble wrapper so vertical scroll stays native and only horizontal is intercepted.
- Skip all swipe handlers entirely on non-touch devices (early return on `pointerType !== 'touch'`).
- No new dependencies (no framer-motion gesture, no react-use-gesture) — keeps bundle size unchanged.

### 4. Tidy
- Keep the existing mobile bottom action sheet exactly as it is now (already responsive).
- Desktop hover cluster (Smile + ⋯ outside the bubble) stays unchanged.

## Out of scope
- No DB changes. No changes to `ReactionPicker`, `ChatView`, or other components.
- No swipe-left action (some apps use it for forward/info — not requested).

## Verification
- On mobile preview (375px): swipe a bubble right → reply composer opens; small drag snaps back; vertical scroll still works.
- Tap the always-visible ⋯ → bottom sheet appears with Reply/Unsend/Delete/Edit + emoji row.
- Desktop unchanged.
