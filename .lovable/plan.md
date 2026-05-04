## Problem

The webapp won't open in preview. The Vite dev server is reporting a hard CSS error:

```
[vite:css] @import must precede all other statements (besides @charset or empty @layer)
src/index.css:5
```

In `src/index.css`, the Google Fonts `@import` is placed **after** the `@tailwind` directives. Per CSS spec, `@import` must come before any other rules, so Vite/PostCSS rejects the stylesheet and the app fails to render.

## Fix (single, surgical change)

Move the Google Fonts `@import` to the very top of `src/index.css`, before the `@tailwind` directives. Even better, also preconnect to `fonts.gstatic.com` in `index.html` so the font swap stays fast (already preconnecting Supabase there).

### Change 1 — `src/index.css` (reorder first 5 lines)

```css
@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&family=Inter:wght@300;400;500;600;700&display=swap');

@tailwind base;
@tailwind components;
@tailwind utilities;
```

Nothing else in `index.css` changes.

### Change 2 — `index.html` (small perf win, optional but recommended)

Add next to the existing Supabase preconnect:

```html
<link rel="preconnect" href="https://fonts.googleapis.com" crossorigin>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
```

## Why this is safe

- Pure ordering fix — no rules removed, no selectors changed, no tokens touched.
- Tailwind layers, design tokens, telemetry, admin dashboard, chat, feed, edge functions — all untouched.
- Resolves the build-blocking error so the preview can mount the React tree again.

## Verification after applying

1. Dev server log no longer shows the `@import must precede…` error.
2. Preview at `/` renders the ChatVibe shell (login redirect or chat list).
3. Fonts (Poppins / Inter) still load correctly.
