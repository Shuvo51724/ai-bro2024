# ChatVibe rebrand + UI refresh

A pure presentational pass: rename the app to **ChatVibe**, swap the favicon, and apply your new indigo dark palette as design tokens. No backend, hooks, queries, RLS, routes, or component APIs change — only colors, spacing, radii, typography, and a few visual polish details.

## 1. Branding

**`index.html`**
- `<title>` → `ChatVibe`
- `<meta name="description">` → `ChatVibe — modern messaging & social feed.`
- `og:title` / `twitter:title` → `ChatVibe`
- `og:description` / `twitter:description` → updated tagline
- Add `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`

**`public/favicon.svg`** (new) — minimal indigo chat-bolt mark on a rounded square (`#6366f1` → `#4f46e5` gradient, white glyph). Keep existing `favicon.ico` as fallback.

**Search & replace `Lovable App` / `ChatVibe` strings** in user-visible places only (`src/pages/Index.tsx` already says ChatVibe — leave; check `Login.tsx`, `Register.tsx`, headings).

## 2. Design tokens (`src/index.css`)

Rewire the existing CSS variables to your palette so every component updates automatically. **Token names stay the same** — only HSL values change. Default theme becomes the new dark theme; the `.dark` block mirrors it (light mode kept but tuned to match the same indigo system).

Dark (default + `.dark`):

```text
--background      222 47% 11%   /* #0f172a */
--card / popover  217 33% 17%   /* #1e293b */
--secondary/muted 217 33% 17%
--bg-hover -> via --accent: 215 25% 27%  /* #334155 */
--border / input  215 25% 27%
--foreground      210 40% 96%   /* #f1f5f9 */
--muted-foreground 215 20% 65%  /* #94a3b8 */
--primary         239 84% 67%   /* #6366f1 */
--primary-hover via :hover -> 239 84% 60% /* #4f46e5 */
--ring            239 84% 67%
--destructive     0 84% 60%     /* #ef4444 */
--accent          239 50% 22%   /* indigo tint for hover/selected */
--accent-foreground 239 84% 80%

--chat-bg              222 47% 11%
--chat-bubble-sent     239 84% 67%   /* indigo */
--chat-bubble-sent-fg  0 0% 100%
--chat-bubble-received 217 33% 17%
--chat-bubble-received-fg 210 40% 96%

--online   142 71% 45%   /* #22c55e */
--offline  215 16% 47%   /* #64748b */
--typing   38 92% 50%    /* #f59e0b */

--radius   0.875rem      /* 14px — modern rounded */
```

Relationship theme overrides (`.theme-friend`, `.theme-girlfriend`, etc.) keep their accent hues but harmonize with the new indigo base (saturation/lightness adjusted so they read on `#0f172a`).

Default `<html>` gets the `dark` class on mount (already in `ThemeContext`) — verify no regression. Light tokens are kept but lightly retuned (slate-50 surfaces, indigo primary) so toggling still works.

## 3. Typography

Swap the Google Fonts import to **Inter + Poppins** (Poppins for headings, Inter for body). Update `tailwind.config.ts`:

```ts
fontFamily: {
  sans: ["Inter", "ui-sans-serif", "system-ui"],
  display: ["Poppins", "Inter", "sans-serif"],
}
```

Body class stays `font-sans`; existing `font-display` usages get Poppins automatically.

## 4. Component polish (CSS-only, no API changes)

Targeted className tweaks for a more "modern minimal" feel — all changes are visual:

- **Buttons** (`src/components/ui/button.tsx`) — bump default `rounded-md` → `rounded-xl`, add `transition-transform hover:scale-[1.02] active:scale-[0.98]` to default & primary variants.
- **Inputs** (`src/components/ui/input.tsx`) — `rounded-xl`, `bg-secondary/40 border-border/60 focus-visible:ring-2 focus-visible:ring-primary/60` for the soft-glass look.
- **Cards / dialogs / sheets / dropdowns** — already consume `--card`, `--popover`, `--border` tokens, so they update automatically. No code edits needed.
- **`AppShell.tsx`** — left rail: active tab gets `bg-primary/20 text-primary` (already similar); add `backdrop-blur-md` to top bell wrapper. Mobile bottom tabs get a subtle top border-glow.
- **`ConversationList.tsx`** — selected row uses `bg-primary/15 text-foreground`; online dot already uses `bg-online`. No structural change.
- **`MessageBubble.tsx`** — bubbles already use `bg-chat-bubble-sent/received` tokens, so they pick up indigo automatically. Bump `rounded-2xl` → already in place. Add `animate-fade-in` to the wrapper for new messages (existing `animate` flag — only swap class).
- **`StoriesBar.tsx`** — unviewed avatar ring becomes a conic gradient `bg-[conic-gradient(from_180deg,#6366f1,#22c55e,#6366f1)]` (only ring style, no logic).
- **`PostCard.tsx`** — keep current structure; tweak header padding, `rounded-2xl` already set, action row gets a `border-t border-border/60` separator. Lightbox & carousel inherit tokens.
- **`Feed.tsx`** header — bigger Poppins title ("ChatVibe Feed"), subtle muted subtitle.
- **Loading spinners** across pages — replace plain `border-primary border-t-transparent` with a small "ChatVibe" wordmark + spinner combo.

## 5. Animations

Add to `tailwind.config.ts` keyframes/animation (additive, won't break anything):

```ts
"fade-in": { "0%": { opacity: "0", transform: "translateY(4px)" },
             "100%": { opacity: "1", transform: "translateY(0)" } },
"slide-in-right": { "0%": { transform: "translateX(100%)" },
                    "100%": { transform: "translateX(0)" } },
```

with matching `animation: { "fade-in": "fade-in .25s ease-out", ... }`. Used by message bubbles and mobile sidebar drawer only.

## 6. What I will NOT touch

- `useFeed`, `useAudioCall`, all hooks, all Supabase queries, RLS, edge functions
- Component prop signatures, routing, auth flow
- `src/integrations/supabase/*`
- Existing chat bubble logic, reactions, stories grouping, post composer flow, image transforms

## Files edited / created

Edited:
- `index.html` — title, meta, favicon link
- `src/index.css` — color tokens + radius
- `tailwind.config.ts` — fontFamily + extra keyframes
- `src/components/ui/button.tsx` — radius + hover scale
- `src/components/ui/input.tsx` — glass style
- `src/components/layout/AppShell.tsx` — small className polish
- `src/components/chat/ConversationList.tsx` — selected row styling
- `src/components/chat/MessageBubble.tsx` — `animate-fade-in` class
- `src/components/stories/StoriesBar.tsx` — gradient ring class
- `src/components/feed/PostCard.tsx` — separator + spacing
- `src/pages/Feed.tsx` — header title
- `src/pages/Index.tsx`, `Login.tsx`, `Register.tsx` — wordmark text only

Created:
- `public/favicon.svg` — indigo chat-bolt mark

After approval I'll also save a memory note recording the new ChatVibe palette as the project's core design system.
