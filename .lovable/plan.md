## Goal

Show the current relationship type (Friend, Best Friend, Brother, Sister, Girlfriend, Boyfriend, Husband, Wife) as a visible label/badge in the direct-chat header, so users can see the active "mode" at a glance instead of having to open the Settings popover.

## Where it goes

In `src/components/chat/ChatHeader.tsx`, inside the direct-chat (`!isGroup`) branch, render a small pill/badge next to the username (or just under it, alongside the online/last-seen subtitle).

```text
[avatar]  username                    [bell] [profile] [call] [⚙]
          • Online  · ❤️ Girlfriend
```

## Design

- Small rounded pill, indigo-tinted (`bg-primary/15 text-primary`), 10–11px text, matching the ChatVibe theme.
- Content: relationship emoji (first from `relationshipEmojis[relationship]`) + `relationshipLabels[relationship]` (e.g. "❤️ Girlfriend").
- Clicking the pill opens the same relationship Settings popover that the gear icon already controls (reuse `onShowRelSettings(true)`), so it doubles as a quick switcher.
- Hidden for group chats (no relationship concept there).
- Truncates gracefully on narrow mobile widths; on very small screens show emoji + short label only.

## Implementation details

1. `ChatHeader.tsx`
   - Import `relationshipLabels` and `relationshipEmojis` (already imports `relationshipLabels`).
   - In the direct-chat block, add a clickable badge between the username row and the status subtitle, e.g.:
     ```tsx
     <button
       onClick={() => onShowRelSettings(true)}
       className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/25 transition-colors"
     >
       <span>{relationshipEmojis[relationship][0]}</span>
       <span className="truncate max-w-[90px]">{relationshipLabels[relationship]}</span>
     </button>
     ```
   - Place it inline with the status text (so the subtitle row reads: `Online · [Girlfriend pill]`) or on its own line above it — pick inline for compactness.
   - Skip rendering when `isGroup` is true.

2. No backend, RLS, hook, or API changes. Purely presentational.

## Out of scope

- No changes to how relationship is stored, synced, or themed.
- No change to the existing gear-icon Settings popover; the new badge simply opens the same popover.
- No group-chat label.

## Files to edit

- `src/components/chat/ChatHeader.tsx`
