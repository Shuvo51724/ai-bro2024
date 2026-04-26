# WhatsApp-style media cards, video messages, and richer story playback

## Goal

Make image, video, and story media in chat feel like WhatsApp / Messenger: large responsive cards, correct aspect ratios, fullscreen lightbox with zoom + download, and proper video controls with visible duration.

---

## 1. `src/components/chat/MessageBubble.tsx` — bigger image cards + video message support

**Image cards (uploaded `message_type === 'image'`):**
- Replace the small fixed caps (`max-w-[260px] sm:max-w-[340px] md:max-w-[380px]` + `max-h-[420px] object-contain`) with WhatsApp-style sizing:
  - `w-full max-w-[320px] sm:max-w-[420px] md:max-w-[460px]`
  - `max-h-[60vh]` and `object-cover` so the card fills its width while preserving aspect ratio.
- Render a skeleton (Tailwind `animate-pulse bg-muted/60`) underneath the `<img>` until `onLoad` fires.
- Keep the timestamp/status overlay pill and the floating Download button.

**New: video message attachments (`message_type === 'video'`):**
- Render `<video controls preload="metadata" playsInline>` inside the same card frame as images.
- Same width caps; `max-h-[60vh]`; `bg-black rounded-xl`.
- Show a bottom-right "duration pill" once `onLoadedMetadata` fires (formatted as `m:ss`).
- Floating Download button reusing the `<a download>` pattern.
- Add an `isVideoOnly` branch mirroring `isImageOnly` so video-only messages get the borderless media-card treatment.

**Skeleton/error state for both image + video:**
- Track `errored` state; on error show a `bg-muted` fallback card with "Media unavailable" + "Open original" link.

---

## 2. `src/components/chat/ImageLightbox.tsx` — zoom + smoother UX

- Add **click-to-zoom** with two zoom levels (1x ↔ 2.5x) via state toggle on image click.
- Add an explicit **Close (X) button** in the top-right action bar next to Download / Open in new tab (Radix's default close isn't visible).
- Reset zoom on close.
- Add a `motion.img` fade-in via framer-motion (already a project dep) for a smoother transition.

---

## 3. `src/components/chat/MediaRenderer.tsx` — better inline image preview

- Replace the forced `aspectRatio={4 / 3}` + `object-cover` on inline image URLs with `object-contain` + `max-h-[420px]` so portrait images aren't cropped (matches the new bubble behavior).
- For inline `<video>` previews, add the same duration overlay pill computed on `onLoadedMetadata`.

---

## 4. `src/components/stories/StoryViewer.tsx` — proper video story playback

Current bug: video stories auto-advance after exactly 5s and `controls` fights the auto-progress.

- For `story.media_type === 'video'`:
  - Skip the fixed 5s `setTimeout`. Advance on the video's `onEnded`.
  - Drive the top progress bar from the video's `timeupdate` event (`currentTime / duration` → inline width) instead of the CSS animation.
  - Keep `autoPlay playsInline`, remove default `controls`, add a minimal control row (play/pause toggle + duration pill in the bottom-right corner).
  - Pause auto-advance while the video is paused.
- Image stories keep the current 5s timer logic.

---

## 5. Helpers

- Small `formatDuration(seconds)` helper inside `MessageBubble.tsx` (reused via import in StoryViewer).
- No new global CSS, no new files, no new dependencies.

---

## Files

**Edit:**
- `src/components/chat/MessageBubble.tsx`
- `src/components/chat/MediaRenderer.tsx`
- `src/components/chat/ImageLightbox.tsx`
- `src/components/stories/StoryViewer.tsx`

---

## Out of scope

- True pinch-to-zoom with multi-touch gesture math (using a simple click-toggle 1x/2.5x — dependency-free).
- Server-side video thumbnail generation.