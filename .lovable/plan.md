## Goal

Apply subtle, relationship-themed **background textures** inside the chat message area (ChatView only) — not the inbox, not message bubbles, not functionality.

- **Boyfriend / Girlfriend** → soft romantic gradient (pink → red → purple) + faint floating heart / kiss / sparkle SVG watermarks.
- **Husband / Wife** → deep royal gradient (navy → royal purple → soft gold) + faint crown / ring / sparkle SVG watermarks.
- All other relationships and group chats: unchanged.

## Visual rules

- Gradient overlay sits behind messages with very low opacity (≤ 15%). Text stays fully readable.
- Decorative icon layer: 5–7 inline SVGs (Lucide-equivalent paths) absolutely positioned across the scroll area, sized 28–48px, opacity 0.05–0.10, slow `animate-pulse` (6–8s, staggered delays). `pointer-events-none aria-hidden`.
- No layout shift, no perf cost — pure CSS + a single fixed decoration `<div>`.

## Implementation

### 1. `src/index.css`

Add two new chat-area gradient tokens (light + dark already covered by alpha):

```css
:root {
  --chat-romantic-bg: radial-gradient(ellipse at top,
    hsl(340 90% 70% / 0.10), transparent 60%),
    linear-gradient(180deg, hsl(0 84% 65% / 0.05), hsl(280 70% 65% / 0.08));
  --chat-royal-bg: radial-gradient(ellipse at top,
    hsl(270 60% 40% / 0.14), transparent 60%),
    linear-gradient(180deg, hsl(230 60% 25% / 0.10), hsl(43 80% 50% / 0.08));
}
```

### 2. `src/lib/relationship-themes.ts`

Add a `chatBackgroundDecor` map (separate from inbox `relationshipDecor`) with:
- `bgVar`: chat-area gradient CSS var
- `microIcons`: array of LucideIcon (Heart, Sparkles for romantic; Crown, Gem, Sparkles for royal)

### 3. `src/components/chat/ChatView.tsx` (around lines 862–947)

- Look up `chatDecor = relationship ? chatBackgroundDecor[relationship] : undefined`.
- Wrap the message ScrollArea region in a `relative` container.
- When `chatDecor` exists and `!isGroup`:
  - Apply `style.backgroundImage = 'var(' + chatDecor.bgVar + ')'` on the outer chat container (alongside the existing `--chat-bg` color).
  - Render a sibling decoration layer:
    ```tsx
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* 5-7 absolutely positioned <Icon> at varied top/left %, size 28-48px,
          opacity 0.06-0.10, animate-pulse with staggered animationDuration 6-9s
          and animationDelay 0-3s, color = relationship accent var */}
    </div>
    ```
  - ScrollArea + smart replies + composer remain on top via existing stacking (decoration is behind because it's rendered first inside the flex column → use `z-0` on decoration and ensure ScrollArea wrapper gets `relative z-10`).

### Layout sketch

```text
<div flex flex-col relative bg=chat-bg backgroundImage=chatDecor.bgVar>
  <ChatHeader />
  <div absolute inset-0 z-0 pointer-events-none>  ← icon watermarks
    <Heart .../> <Sparkles .../> <Heart .../> ...
  </div>
  <ScrollArea relative z-10> messages </ScrollArea>
  <smart replies relative z-10 />
  <composer relative z-10 />
</div>
```

## Out of scope

- Inbox / ConversationList — already themed in previous step, untouched.
- Message bubble colors — keep current `theme-*` bubble tokens.
- Group chats — no decoration.
- Friend, best_friend, brother, sister chats — no background change.
- No backend, RLS, or schema work.

## Files to edit

1. `src/index.css` — add `--chat-romantic-bg`, `--chat-royal-bg`.
2. `src/lib/relationship-themes.ts` — add `chatBackgroundDecor` map.
3. `src/components/chat/ChatView.tsx` — apply gradient + decoration layer for romantic/royal direct chats.
