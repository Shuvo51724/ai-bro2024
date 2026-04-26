
# Plan — Modern media + link handling in chat

Goal: make chat media feel like Messenger / WhatsApp — proper image viewing with download, native video playback, smart link previews, and reliable external-link behavior (especially Facebook Reels).

---

## 1. URL + media detection helper — `src/lib/media-utils.ts` (extend)

Add to the existing file:
- `extractUrls(text)` — return all URLs in a message.
- `isDirectVideoUrl(url)` — detect `.mp4`, `.webm`, `.mov`, `.m4v` (with or without query string).
- `isDirectImageUrl(url)` — detect `.jpg/.jpeg/.png/.gif/.webp/.avif`.
- Update `detectEmbed`:
  - **Facebook (incl. Reels: `/reel/`, `/reels/`, `fb.watch`, `/share/r/`)** → return embed with **NO `iframeSrc`** (FB blocks third-party iframes reliably). Render as a rich "Open in Facebook" card. This fixes the "not supported" / blank iframe issue.
  - Keep YouTube + Vimeo as inline iframes.
  - Add `thumbnailUrl` field. For YouTube use `https://i.ytimg.com/vi/<id>/hqdefault.jpg`. For others leave undefined and let the card fall back to an icon.
- `sanitizeUrl(raw)` — only allow `http:` / `https:` / `mailto:` schemes; reject `javascript:` etc. Used everywhere we render an `href`.

## 2. New component — `src/components/chat/MediaRenderer.tsx`

Single entry point used by `MessageBubble` for any text message that contains a URL or that has a `file_url`. Responsibilities:

- **Direct video URL** → `<video src controls preload="metadata" playsInline className="w-full rounded-lg max-h-[420px] bg-black" />` with a poster fallback and an error state that downgrades to a link card.
- **Direct image URL inside text** → render via `LazyImage` and wire up the lightbox (see step 4).
- **Embeddable platform (YouTube/Vimeo)** → keep current `MediaEmbed` iframe behavior.
- **Facebook / Instagram / TikTok / X / generic link** → rich link card:
  - Domain + favicon (`https://www.google.com/s2/favicons?domain=<host>&sz=64`)
  - Title (platform-specific label, e.g. "Facebook Reel", "YouTube video")
  - Optional thumbnail when known (YouTube)
  - Primary "Open" button → `<a target="_blank" rel="noopener noreferrer">` using `sanitizeUrl`
- All cards/links use `target="_blank" rel="noopener noreferrer"` and pass through `sanitizeUrl`.

## 3. Update `src/components/chat/MessageBubble.tsx`

- Replace the inline `findFirstEmbed` block with `<MediaRenderer text={msg.content} />` for text messages (handles URL detection, video, embed, link cards in one place).
- For uploaded image messages (`message_type === 'image'`): wrap `LazyImage` in a button that opens the lightbox; show a small floating download icon button on hover (mobile: always visible) that triggers download.
- For uploaded file messages keep current link, but route through `sanitizeUrl` and `target="_blank" rel="noopener noreferrer"`.
- `renderMentions` linkification: when no mention matches, still autolink raw URLs inside the paragraph (separate from the media card) so the user sees the URL as a clickable link too.

## 4. New component — `src/components/chat/ImageLightbox.tsx`

- Built on existing `Dialog` (Radix) so it shares styling and a11y.
- Props: `src`, `alt`, `open`, `onOpenChange`.
- Full-screen dark backdrop, image centered with `max-h-[90vh] max-w-[95vw] object-contain`.
- Top-right action bar:
  - **Download** — uses `fetch(src) → blob → object URL → <a download>` so cross-origin images still download instead of just opening (handles the CORS-friendly case; falls back to `<a href download target="_blank">` if fetch is blocked).
  - **Open in new tab** — `<a href={src} target="_blank" rel="noopener noreferrer">`.
  - **Close** — closes dialog (also via Esc / backdrop click from Radix).
- Loading spinner while the full-res image loads; error state if it fails.

## 5. Small UX/safety touches

- Add a tiny `useImageDownload(url, filename)` helper inside `ImageLightbox` to avoid duplicating the blob logic.
- In `MediaRenderer`, gracefully degrade: if `<video>` fires `onError` (e.g., 403/CORS), swap to a link card automatically.
- Constrain media inside bubbles: `max-w-full`, `rounded-lg`, `overflow-hidden`, no fixed pixel widths — keeps the mobile fix from the previous turn intact.

---

## Files

**Create**
- `src/components/chat/MediaRenderer.tsx`
- `src/components/chat/ImageLightbox.tsx`

**Edit**
- `src/lib/media-utils.ts` — add `extractUrls`, `isDirectVideoUrl`, `isDirectImageUrl`, `sanitizeUrl`, `thumbnailUrl`; drop FB iframe.
- `src/components/chat/MessageBubble.tsx` — use `MediaRenderer`, add image lightbox + download button, autolink URLs, sanitize file links.
- (Optional) `src/components/chat/MediaEmbed.tsx` — keep for YT/Vimeo only; `MediaRenderer` will call it for those kinds.

## Out of scope (call out)
- True server-side Open Graph link previews (title/description/thumbnail for arbitrary URLs) require an edge function + scraping. Not included here; we use platform-aware cards + favicons instead. Happy to add an `og-preview` edge function as a follow-up if you want full OG metadata.

## Verification
- TypeScript check (`tsc --noEmit`) after the edits.
- Manual: paste a Facebook Reel link, a YouTube link, a direct `.mp4`, and a generic URL into a chat; tap an uploaded image to confirm lightbox + download work on mobile (390px) and desktop.
