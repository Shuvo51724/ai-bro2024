## Goal

Make the inbox (ConversationList) reflect each direct chat's relationship state in a simple, unique, glanceable way — and add a small Lucide "icon texture" per relationship type that decorates the conversation row.

Group chats are unaffected (no relationship concept).

## Visual concept (simple + unique)

Each direct conversation row gets:

1. **Relationship icon badge** — a tiny circular badge pinned to the bottom-right of the avatar (replacing the spot used today only for the green online dot). Online dot moves to top-right so both can coexist cleanly.
   - Friend → `Smile`
   - Best Friend → `Sparkles`
   - Brother → `Shield`
   - Sister → `Flower2`
   - Girlfriend → `Heart` (filled)
   - Boyfriend → `Heart` (filled)
   - Husband → `Crown`
   - Wife → `Crown`
2. **Relationship-tinted avatar ring** — 2px ring around the avatar in the relationship's accent color (one HSL token per relationship). Subtle, no glow on idle.
3. **Hairline accent stripe on hover/active** — a 2px left border on the row in the same accent color so the active conversation feels "themed" without overwhelming the inbox.
4. **Relationship label chip next to the name** — a tiny pill (e.g. "❤ GF", "👑 Wife", "✦ Best") using the same accent color at low opacity. Single token, ~10px, never wraps. Hidden on group chats.

Everything stays inside the existing row layout — no size jumps, no new sections, no extra rows.

```text
[ avatar•ring ]   Username  [GF]                12m
   (♥ badge)      Last message preview...
```

## Accent tokens (added to index.css)

One HSL pair per relationship, used for ring color, badge bg, chip bg/text, and hover stripe:

```css
:root {
  --rel-friend: 217 91% 60%;        /* sky blue */
  --rel-best-friend: 271 91% 65%;   /* violet */
  --rel-brother: 199 89% 48%;       /* cyan */
  --rel-sister: 330 81% 70%;        /* pink */
  --rel-girlfriend: 0 84% 65%;      /* rose */
  --rel-boyfriend: 14 90% 60%;      /* coral */
  --rel-husband: 43 96% 56%;        /* gold */
  --rel-wife: 43 96% 56%;           /* gold */
}
```

Used as `hsl(var(--rel-x) / 0.15)` for backgrounds, `hsl(var(--rel-x))` for rings/icons.

## Data flow (simple, one extra query)

In `ConversationList.tsx`, after `get_conversation_summaries` returns, run a single fetch:

```ts
supabase.from('contacts').select('contact_id, relationship').eq('user_id', user.id)
```

Build a `Map<string, RelationshipType>` from `contact_id → relationship` and attach `relationship` onto each direct `ConversationItem` (default `'friend'` if missing). No RLS changes (existing "Users can view their own contacts" policy already covers it).

Refetch this map alongside conversations on the existing 45s interval and on the realtime channel that already triggers `fetchConversations`. Also subscribe to `postgres_changes` on `contacts` filtered to `user_id=eq.${user.id}` so a relationship change in ChatView updates the inbox row instantly.

## New helper

Extend `src/lib/relationship-themes.ts` with:

```ts
import { Smile, Sparkles, Shield, Flower2, Heart, Crown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export const relationshipIcon: Record<RelationshipType, LucideIcon> = {
  friend: Smile,
  best_friend: Sparkles,
  brother: Shield,
  sister: Flower2,
  girlfriend: Heart,
  boyfriend: Heart,
  husband: Crown,
  wife: Crown,
};

export const relationshipAccentVar: Record<RelationshipType, string> = {
  friend: '--rel-friend',
  best_friend: '--rel-best-friend',
  brother: '--rel-brother',
  sister: '--rel-sister',
  girlfriend: '--rel-girlfriend',
  boyfriend: '--rel-boyfriend',
  husband: '--rel-husband',
  wife: '--rel-wife',
};

export const relationshipShortLabel: Record<RelationshipType, string> = {
  friend: 'Friend', best_friend: 'Best', brother: 'Bro', sister: 'Sis',
  girlfriend: 'GF', boyfriend: 'BF', husband: 'Husband', wife: 'Wife',
};
```

## Row rendering changes (ConversationList.tsx)

For direct conversations only:

- Wrap `<Avatar>` in a `<div>` with inline style `boxShadow: 'inset 0 0 0 2px hsl(var(--rel-x))'` or apply `ring-2` via a small helper `style={{ '--tw-ring-color': 'hsl(var(--rel-x))' }}`.
- Add a 16x16 absolute icon badge bottom-right of avatar:
  ```tsx
  <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-card"
        style={{ background: 'hsl(var(--rel-x))' }}>
    <RelIcon className="h-2.5 w-2.5 text-white" />
  </span>
  ```
- Move the green online dot to `-top-0.5 -right-0.5` so both are visible without overlap.
- Add a chip after the username:
  ```tsx
  <span className="rounded-full px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide"
        style={{ background: 'hsl(var(--rel-x) / 0.18)', color: 'hsl(var(--rel-x))' }}>
    {relationshipShortLabel[rel]}
  </span>
  ```
- Add a 2px left accent stripe to the row when active or on hover:
  ```tsx
  <button style={{ borderLeft: `2px solid ${active ? 'hsl(var(--rel-x))' : 'transparent'}` }} ...>
  ```

All inline `style` colors come from the accent var so themes stay centralized.

## Out of scope

- No backend, RLS, or schema changes.
- Group conversations: unchanged.
- ChatView, ChatHeader, MessageBubble: unchanged.
- No animation/glow effects (keeping it simple per the request).

## Files to edit

- `src/lib/relationship-themes.ts` — add `relationshipIcon`, `relationshipAccentVar`, `relationshipShortLabel`.
- `src/index.css` — add the 8 `--rel-*` tokens under `:root`.
- `src/components/chat/ConversationList.tsx` — fetch contacts, attach `relationship` to direct items, render ring + icon badge + label chip + active stripe; reposition online dot; add realtime subscription on `contacts`.
