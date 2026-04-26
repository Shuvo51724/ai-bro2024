# Fix mobile message clipping & overflow in chat

## Goal
Eliminate text clipping, hidden content, and horizontal scrolling in chat on small screens (320–480px), while keeping the desktop layout unchanged.

## What I found
- `index.html` already has the correct viewport meta — no change needed.
- `MessageBubble.tsx`:
  - Bubble uses fixed `max-w-[75%]` (not responsive); no `min-w-0` on the flex parent.
  - Text uses `break-words overflow-wrap-anywhere` — `overflow-wrap-anywhere` is **not** a real Tailwind class, so long unbroken strings don't wrap.
  - Reply preview lines use `truncate`, which clips reply content on mobile.
  - Hover action menu is positioned `-left-20 / -right-20`, which is clipped on mobile and can cause horizontal overflow.
- `ChatView.tsx`:
  - Root has no `overflow-x-hidden` / `min-w-0`, so a wide child can introduce horizontal scroll.
  - ScrollArea uses `p-4` everywhere — leaves less room for bubbles on small screens.
- `Index.tsx` right pane already has `min-w-0` ✅.

## Plan

### 1. `src/components/chat/MessageBubble.tsx`
- Outer flex row: add `min-w-0 w-full` so children can shrink.
- Bubble container: change `max-w-[75%]` → `max-w-[85%] sm:max-w-[70%] min-w-0 w-fit`.
- Text `<p>`: replace with `break-words whitespace-normal [overflow-wrap:anywhere] [word-break:break-word] text-[15px] sm:text-sm leading-relaxed`.
- Apply same wrapping to: deleted-message bubble text, reply-preview lines (replace `truncate` with `[overflow-wrap:anywhere] line-clamp-2`), and file-link `<a>` (`break-all`).
- Reposition hover `⋯` action menu so it never causes overflow: inside the bubble corner on mobile (`top-1 right-1` for mine, `top-1 left-1` for theirs), revert to current outside position from `sm:` breakpoint up.

### 2. `src/components/chat/ChatView.tsx`
- Root chat wrapper: add `min-w-0 overflow-x-hidden`.
- ScrollArea padding: `p-4` → `px-2 sm:px-4 py-3 sm:py-4`.
- Messages list `<div className="space-y-3">`: add `min-w-0 w-full`.
- Smart-replies row, reply-preview row, input row: add `min-w-0` to text-bearing flex children to prevent overflow from long names/content.

### 3. `src/pages/Index.tsx`
- No change required (`min-w-0` already present on the chat pane).

### 4. Verification
- `bunx tsc --noEmit` to confirm no TS regressions.
- Visually confirm at 360×800:
  - No horizontal scroll on the chat screen.
  - Long unbroken strings (`aaaaa…`, URLs) wrap inside bubbles.
  - Sent and received bubbles never exceed 85% of the chat width.
  - Reply previews show up to 2 wrapped lines instead of being clipped.
  - The `⋯` action menu is reachable on tap without clipping.

## Files to edit
- `src/components/chat/MessageBubble.tsx`
- `src/components/chat/ChatView.tsx`

No DB, no auth, no new dependencies.