# Fix Message Actions Overlapping Bubbles on Mobile

## Problem

On mobile, every message bubble shows two small floating buttons (😊 reaction picker + ⋯ menu) absolutely positioned **inside the top corner of the bubble**. This causes two issues:

1. **They cover the message content** — short messages like "su..." get hidden behind the buttons (visible in the screenshot).
2. **They rely on `group-hover`** — hover doesn't exist on touch devices, so the buttons are either invisible or stuck visible (depending on focus state), making the UX broken either way.

On desktop (`sm+`) the buttons sit *outside* the bubble (`-left-20` / `-right-20`) which works fine — that should stay.

## Solution

On mobile, **remove the in-bubble overlay entirely** and instead trigger a unified action sheet via **long-press on the bubble** (the long-press timer already exists — it currently only opens the reaction picker).

Behaviour:
- **Tap a bubble** → nothing changes (text selection, links, media still work).
- **Long-press a bubble (~500ms)** → opens a bottom sheet with: a row of quick-reaction emojis on top + a list of actions (Reply, Edit if mine+text, Unsend if mine, Delete for me).
- **Desktop hover** → keeps the existing outside-the-bubble button cluster, unchanged.

This matches the pattern used by Messenger, WhatsApp and iMessage on mobile, and removes any visual overlap with message content.

## Changes — `src/components/chat/MessageBubble.tsx`

1. **Hide the floating button cluster on mobile** — change the wrapper at lines 369-374 to `hidden sm:flex` so it only renders on `sm+`. Keep its current desktop positioning (`sm:-left-20` / `sm:-right-20`) and hover behaviour.

2. **Replace the long-press handler** (lines 172-185) — instead of just opening the reaction picker, set a new `actionSheetOpen` state to `true`.

3. **Add a mobile action Sheet** (using the existing `@/components/ui/sheet` — `side="bottom"`):
   - Header row: 6 quick-reaction emojis (❤️ 😂 😮 😢 👍 🙏) that call `onToggleReaction` and close the sheet.
   - Actions list:
     - Reply (always)
     - Edit (if `canEdit`)
     - Unsend (if `isMine`) — destructive
     - Delete for me — destructive
   - Each action calls the existing handler (`onReply`, `setIsEditing`, `onUnsend`, `onDeleteForMe`) and closes the sheet.

4. **Remove now-unused `pickerOpen` mobile path** — the `ReactionPicker` popover stays for desktop hover only; long-press no longer opens it (the action sheet replaces it).

5. **Keep the existing `onContextMenu` prevent-default** so long-press doesn't trigger the browser's native context menu on Android.

## Files

- `src/components/chat/MessageBubble.tsx` — only file touched.

## Out of scope

- Desktop UX is unchanged.
- Image/video download buttons (also using `sm:group-hover`) are *outside* the bubble corners and don't overlap content; leaving them as-is.
