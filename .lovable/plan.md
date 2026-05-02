## Goal

Give direct conversation rows a **subtle themed background + corner micro-icon texture** based on relationship — only for the four "intimate" relationships:

- **Boyfriend / Girlfriend** → romantic (soft pink → red → purple tint, 💖 ✨ corner micro-icons)
- **Husband / Wife** → royal (deep navy → royal purple → dark gold tint, 👑 💍 ✨ corner micro-icons)

All other relationships (friend, best_friend, brother, sister) keep the current clean look — only their existing accent ring + chip + badge.

## Visual rules

- Background: very low-opacity gradient overlay on the row (≤ 15% on dark, ≤ 10% on light). Stays readable, never colored over text.
- Corner micro-icons: 3 tiny Lucide icons (`Heart`, `Sparkles` for romantic; `Crown`, `Gem`, `Sparkles` for royal) absolutely positioned at row corners, sized 10–12px, opacity 0.15–0.25, slow `animate-pulse` (4s+). Decorative — `pointer-events-none aria-hidden`.
- Active row: gradient slightly stronger (+5% opacity) plus the existing left accent stripe.
- Group chats and friend/bestie/bro/sis rows: unchanged.

## Implementation

### 1. `src/index.css`

Add two gradient tokens under `:root` and override under `.dark`:

```css
:root {
  --rel-romantic-bg: linear-gradient(135deg,
    hsl(340 90% 70% / 0.08), hsl(0 84% 65% / 0.06), hsl(280 70% 65% / 0.08));
  --rel-romantic-bg-active: linear-gradient(135deg,
    hsl(340 90% 70% / 0.16), hsl(0 84% 65% / 0.12), hsl(280 70% 65% / 0.16));
  --rel-royal-bg: linear-gradient(135deg,
    hsl(230 50% 25% / 0.10), hsl(270 60% 35% / 0.08), hsl(43 80% 50% / 0.08));
  --rel-royal-bg-active: linear-gradient(135deg,
    hsl(230 50% 25% / 0.20), hsl(270 60% 35% / 0.16), hsl(43 80% 50% / 0.16));
}
```

(Same tokens work for light/dark — values are alpha overlays on the existing card.)

### 2. `src/lib/relationship-themes.ts`

Add a small helper map for the "themed" relationships only:

```ts
import { Heart, Sparkles, Crown, Gem, type LucideIcon } from 'lucide-react';

export type RelationshipDecor = {
  bgVar: string;          // CSS var name without var()
  bgActiveVar: string;
  microIcons: LucideIcon[]; // 2–3 corner icons
};

export const relationshipDecor: Partial<Record<RelationshipType, RelationshipDecor>> = {
  girlfriend: { bgVar: '--rel-romantic-bg', bgActiveVar: '--rel-romantic-bg-active',
    microIcons: [Heart, Sparkles, Heart] },
  boyfriend:  { bgVar: '--rel-romantic-bg', bgActiveVar: '--rel-romantic-bg-active',
    microIcons: [Heart, Sparkles, Heart] },
  husband:    { bgVar: '--rel-royal-bg',    bgActiveVar: '--rel-royal-bg-active',
    microIcons: [Crown, Gem, Sparkles] },
  wife:       { bgVar: '--rel-royal-bg',    bgActiveVar: '--rel-royal-bg-active',
    microIcons: [Crown, Gem, Sparkles] },
};
```

### 3. `src/components/chat/ConversationList.tsx`

Inside the per-row IIFE (around lines 311–406):

- Look up `decor = rel ? relationshipDecor[rel] : undefined`.
- If `decor`, set `style.backgroundImage = 'var(' + (isActive ? decor.bgActiveVar : decor.bgVar) + ')'` on the row button (alongside the existing `borderLeft`).
- Render a `<div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl" aria-hidden>` containing 3 absolutely positioned `<Icon className="absolute h-3 w-3 opacity-20 animate-pulse" style={{ animationDuration: '4s' }} />` placed at e.g. top-2 right-10, bottom-2 right-3, top-1/2 right-20.
- Wrap row content in a `<span className="relative z-10 flex w-full items-center gap-3">` so the micro-icons sit behind text.
- Hover keeps existing `hover:bg-muted/60` — gradient remains visible because muted is also low-alpha.

No changes to `ChatHeader`, `ChatView`, or anything else. Group chats and non-themed relationships render exactly as today.

## Out of scope

- No backend, RLS, schema, or trigger changes.
- No ChatView / message-bubble theming.
- Friend, best_friend, brother, sister rows: unchanged (already have accent ring + chip + badge from previous work).
- No big emojis, no large decoration — strictly micro-textures (≤12px, ≤25% opacity).

## Files to edit

1. `src/index.css` — add 4 gradient CSS variables.
2. `src/lib/relationship-themes.ts` — add `relationshipDecor` map.
3. `src/components/chat/ConversationList.tsx` — apply gradient + 3 corner micro-icons for direct rows whose relationship is in the decor map.
