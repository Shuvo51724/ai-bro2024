## Goal

On mobile, the message actions (Reply, Unsend, Delete, emoji reactions) currently only appear via a bottom action sheet after long-press, and on small screens the layout feels cramped and not Messenger/WhatsApp-like. Make these actions clean, responsive, and familiar on mobile.

## Changes (frontend only — `src/components/chat/MessageBubble.tsx`)

### 1. Mobile reaction row — Messenger-style
- Replace the equally-spaced emoji row in the bottom sheet with a horizontally scrollable, properly sized emoji bar so 6 emojis never overflow on narrow phones (320px width).
- Use `flex gap-1 overflow-x-auto px-3 no-scrollbar`, each emoji button `h-12 w-12 shrink-0`.
- Add a soft pill background and a subtle "+" button at the end (visual only, opens the same picker — keeps WhatsApp feel).

### 2. Mobile action list — WhatsApp-style
- Convert the stacked text buttons into a clean grouped list with:
  - Larger tap targets (`min-h-14`, `text-base`).
  - Icons in a circular tinted background (matches WhatsApp action sheet).
  - Destructive items (Unsend, Delete) styled with destructive color and visually separated by a divider above them.
- Add a small grab-handle bar at the top of the sheet (the typical iOS/Android bottom-sheet affordance).
- Ensure safe-area padding on the bottom (already present) and constrain `max-h-[80vh]` with internal scrolling so it never gets cut off on short screens.

### 3. Trigger affordance on mobile
- Keep long-press to open the sheet, but also show a tiny ⋯ button on the bubble on mobile (currently `hidden sm:flex` — change to always visible, smaller on mobile) so users discover the actions without needing to know about long-press. Position it inline at the bubble's outer top corner, sized `h-6 w-6`, semi-transparent.

### 4. Layout polish
- Bubble max-width on mobile stays `max-w-[85%]` but ensure the action button doesn't push it off-screen — use absolute positioning so it overlays without affecting bubble width.
- Verify nothing in the action sheet overflows at 320px width (smallest supported).

### Out of scope
- No changes to message data model, RLS, hooks, or desktop behavior.
- No changes to `ReactionPicker` (desktop popover stays as-is).

### Verification
- View at 320, 375, 414 widths in preview; long-press a message; confirm the sheet renders cleanly, all emojis are reachable, and Reply/Unsend/Delete are easy to tap.
