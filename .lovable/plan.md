## Add View Once Image

Let users send a photo that the recipient can open **only one time**. After it's viewed (or after 7 days), the image is gone — both the file in storage and the bubble preview.

### User experience

1. In the chat input, the paperclip button becomes a small popover with two choices:
   - **Photo or file** (current behavior)
   - **View once photo** (new — image only)
2. Sender picks an image → it uploads and sends as a special "view once" message.
3. In the chat, the bubble shows a locked placeholder: a circular icon + label *"Photo · View once"* instead of a thumbnail. Sender side shows *"You sent a view once photo"* and stays locked too (no re-viewing).
4. Recipient taps the bubble → fullscreen viewer opens the image once. On close, the bubble flips to *"Opened"* and the image URL is wiped from the database + the file is removed from storage.
5. If never opened within 7 days, a scheduled cleanup wipes the file and marks the bubble as *"Expired"*.

### Technical changes

**Database (migration)**
- Add `'view_once_image'` to the `message_type` enum.
- Add columns to `messages`: `view_once_opened boolean default false`, `view_once_opened_at timestamptz`, `view_once_expires_at timestamptz`.
- Add RLS-safe RPC `open_view_once_message(_message_id uuid)` (security definer) that:
  - Verifies the caller is a conversation member and is **not** the sender.
  - Returns the `file_url` once, then sets `view_once_opened = true`, `view_once_opened_at = now()`, clears `file_url`/`file_name`, and deletes the storage object.
- Update `get_chat_bootstrap` to include the three new fields.

**Frontend**
- `ChatView.tsx`:
  - Replace the bare paperclip button with a small `DropdownMenu` (Paperclip → "Send file/photo", Eye → "View once photo").
  - Add `handleViewOnceUpload` that compresses the image, uploads to `message-attachments`, and inserts a message with `message_type: 'view_once_image'` and `view_once_expires_at = now() + 7 days`.
  - Extend `ChatMessage` select to include the new fields.
- `MessageBubble.tsx`:
  - Add a new render branch for `view_once_image`:
    - If `is_deleted` or `view_once_opened` or expired → show "Opened" / "Expired" pill.
    - Else if **mine** → locked placeholder labeled "View once photo · Sent".
    - Else (recipient, unopened) → tappable locked placeholder. On click, call `open_view_once_message` RPC, then open `ImageLightbox` with the returned URL. After close, mark the local message as opened.
- `ImageLightbox.tsx`: accept an optional `oneTime` flag to disable download/right-click and show a small "View once" badge (no functional bypass — the URL is already wiped server-side after the RPC).

**Cleanup**
- Extend the existing cleanup edge function (already used for story/attachment orphans) to also process `view_once_image` rows where `view_once_expires_at < now()` and `view_once_opened = false`: delete the storage file, clear `file_url`, set `view_once_opened = true` (so the bubble renders as Expired).

### Files to be edited
- New migration (enum + columns + RPC)
- `src/components/chat/ChatView.tsx`
- `src/components/chat/MessageBubble.tsx`
- `src/components/chat/ImageLightbox.tsx`
- Existing cleanup edge function (extend with view-once sweep)

### Notes / limitations
- True "view once" on the web is best-effort — a determined user can screenshot. The protections are: single-use signed access via RPC, immediate URL wipe + storage delete after view, no download button, and right-click disabled in the viewer. This matches WhatsApp/Instagram behavior.
- Only **images** are supported in this first pass (matches the request).
