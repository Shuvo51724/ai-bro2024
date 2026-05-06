## Problem

When a user sends a video in chat, it shows up as a generic file attachment (download-only link) instead of an inline player with preview, duration, and download button.

There are two underlying causes:

1. **Wrong message type on upload.** In `src/components/chat/ChatView.tsx` (`uploadPendingFiles`, line ~514), every non-image upload is sent as `message_type: 'file'`:
   ```ts
   const isImage = file.type.startsWith('image/');
   await sendMessage(file.name, isImage ? 'image' : 'file', publicUrl, file.name);
   ```
   `MessageBubble.tsx` only renders the inline `<video>` player when `msg.message_type === 'video'`, so videos never hit that branch and just fall into the file-row UI.

2. **Download attribute is ignored cross-origin.** Even on the existing video player (line ~597 in `MessageBubble.tsx`), the download button is a plain `<a href={file_url} download>`. Because Supabase Storage is a different origin than the app, browsers ignore `download=` and either navigate away or open the video in a new tab — no actual file save. The same issue affects the image download button.

## Fix

### 1. Tag video uploads correctly (`src/components/chat/ChatView.tsx`)

In `uploadPendingFiles`, derive the message type from the MIME prefix:
```ts
const type = file.type.startsWith('image/')
  ? 'image'
  : file.type.startsWith('video/')
    ? 'video'
    : file.type.startsWith('audio/')
      ? 'audio'
      : 'file';
await sendMessage(file.name, type, publicUrl, file.name);
```
This routes videos to the existing inline `<video controls>` card in `MessageBubble.tsx` (already implemented at lines 553–609), giving users preview, scrubber, duration overlay, and the floating download button.

### 2. Add a blob-based downloader for cross-origin media

Create `src/lib/download-utils.ts` exporting `downloadFile(url, filename)` that:
- `fetch`es the URL, reads it as a blob,
- creates an object URL, triggers a synthetic `<a download>` click, then revokes,
- falls back to `window.open(url, '_blank')` on fetch failure (e.g. CORS).

Wire it into the download buttons in `MessageBubble.tsx`:
- Video download button (line ~597): replace the `<a href download>` with a `<button>` whose `onClick` calls `downloadFile(msg.file_url, msg.file_name || 'video.mp4')`. Keep `e.stopPropagation()`.
- Image download button (line ~536-ish, same pattern): same swap so images download instead of opening in a new tab.

Per the project's known stack-overflow note about user-gesture provenance, the `<a>` element is created and clicked synchronously inside the click handler before `await`, so the gesture is preserved.

### 3. No DB / bucket changes needed

The `message_type` enum already includes `video`, and `message-attachments` already allows `video/mp4`, `video/webm`, `video/quicktime`. Existing messages already sent with `message_type='file'` won't retroactively become videos, but new sends will work correctly.

## Files touched

- `src/components/chat/ChatView.tsx` — fix message type detection in `uploadPendingFiles`.
- `src/lib/download-utils.ts` — new helper.
- `src/components/chat/MessageBubble.tsx` — use `downloadFile` for video and image download buttons.

## Out of scope

- Backfilling old `'file'` messages that were actually videos (would need a migration scanning `file_name` extensions; ask if you want this).
- Video thumbnails in the staged-files preview strip (current strip only previews images).
