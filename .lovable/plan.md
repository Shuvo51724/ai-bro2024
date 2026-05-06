## Goal
Allow users to select and send multiple images (and files) at once from the chat input. Currently only one file per pick is supported.

## Current behavior
- `src/components/chat/ChatView.tsx` has `<input ref={fileInputRef} type="file" />` — no `multiple` attribute.
- `handleFileUpload` reads `e.target.files?.[0]` and uploads/sends a single message.
- Upload progress UI (`uploadProgress`) tracks one file only.

## Changes

### 1. ChatView.tsx — file input
- Add `multiple` to the regular attach input:  
  `<input ref={fileInputRef} type="file" multiple onChange={handleFileUpload} className="hidden" />`
- Keep the view-once input single-file (view-once is one-shot by design).

### 2. ChatView.tsx — handleFileUpload
- Iterate over `Array.from(e.target.files)` (cap at 10 per batch to stay within reason).
- For each file:
  - Compress if image (existing `compressImage`).
  - Upload to `message-attachments` with a unique path.
  - Call `sendMessage(name, isImage ? 'image' : 'file', publicUrl, name)`.
- Run uploads sequentially (simple, preserves order, avoids realtime/storage spikes); show progress as `Uploading 2/5 — filename (37%)`.
- On any single-file failure, toast that file's error and continue with the rest.
- Clear input value at the end.

### 3. Progress UI
- Extend `uploadProgress` state to `{ name: string; percent: number; index?: number; total?: number } | null`.
- Update the existing progress strip to render `index/total` when `total > 1`.

### 4. MessageBubble grouping (optional, small)
- No schema change. Each image is still its own message (keeps reactions, replies, unsend per image working).
- If consecutive image messages from the same sender within ~5s look too spaced, we can later add a visual grouping pass — out of scope for this change.

## Out of scope
- Single-message image albums (would require schema change to store multiple `file_url`s per message).
- Drag-and-drop multi-upload (can be added after if you want).
- Multi-file view-once.

## Files to edit
- `src/components/chat/ChatView.tsx` (input attribute, `handleFileUpload`, progress rendering).

No DB migrations, no edge function changes.
