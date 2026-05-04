## Problem

Both your custom domain `https://es.fatehtex.com/` AND the Lovable preview show a white screen with this runtime error in the browser console:

```
ReferenceError: Cannot access '_' before initialization
  at assets/charts-BDhQkYNB.js
```

This is a **JavaScript bundle bug**, not a hosting/Hostinger/DNS issue. The site is reaching the browser fine — it just crashes on load before React can render.

## Root Cause

In `vite.config.ts` the `build.rollupOptions.output.manualChunks` rule splits libraries into custom chunks:

```ts
if (id.includes("recharts") || id.includes("d3-")) return "charts";
```

This is a known Vite + recharts problem. Recharts and its many `d3-*` sub-packages have **circular dependencies between each other**. When Rollup forces them all into a single `charts` chunk *separate* from the rest of `node_modules`, the initialization order becomes wrong and a module tries to read a variable (`_`) before its declaration runs → "Cannot access '_' before initialization" → white screen.

The same risk exists with the over-aggressive React vendor splitting (the rule splits `react-router` into one chunk and `react`/`react-dom`/`scheduler` into another, which can also produce TDZ issues).

This only shows up in **production builds** (which is why it broke on Hostinger and the published preview), and the editor preview was just hiding it behind the auth gate we discussed last turn.

## Fix

Simplify `vite.config.ts` `manualChunks` so it does NOT pull `recharts` / `d3-*` out into their own chunk, and stop fragmenting React across multiple chunks. Vite/Rollup's automatic chunking already handles these correctly.

Concretely, replace the `manualChunks` function with a much smaller, safe version that only splits libraries that are known to be safe to isolate:

```ts
manualChunks(id) {
  if (!id.includes("node_modules")) return;
  if (id.includes("@supabase")) return "supabase";
  if (id.includes("emoji-mart") || id.includes("@emoji-mart")) return "emoji";
  if (id.includes("framer-motion")) return "motion";
  if (id.includes("embla-carousel")) return "embla";
  // Let Vite handle react, react-dom, react-router, recharts, d3, radix, lucide, date-fns automatically.
}
```

This keeps the useful caching wins (Supabase, emoji-mart, framer-motion, embla are large and self-contained) while letting Rollup keep recharts+d3 and React+react-router co-located so initialization order is correct.

## Steps

1. Edit `vite.config.ts` — replace the `manualChunks` function with the safe version above.
2. That's the only code change needed.
3. After it's applied, the preview will rebuild automatically and stop showing a white screen.
4. For your Hostinger deployment at `es.fatehtex.com`: re-run your build (`npm run build`) and re-upload the new `dist/` folder. The white screen will be gone.

## Notes

- No environment variable / `.env` issue here — the bundled `VITE_SUPABASE_URL` and key are baked into the build correctly (the error happens *before* Supabase is even touched).
- No DNS / Hostinger config issue — the file is being served fine, it just crashes on parse.
- No database / RLS / auth changes needed.
- Your `src/main.tsx` redirect logic for `id-preview--*.lovable.app` is fine and will keep working.
