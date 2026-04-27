## Goal

Add two new chat capabilities:

1. **Voice messages** — record audio in the chat input and send it as an attachment (WhatsApp-style).
2. **1‑to‑1 audio calls** — real‑time WebRTC voice calls between participants of a direct chat, with ringing UI, accept/decline, mute and hang up.

---

## 1. Voice messages (record & send)

### Database
- New migration: extend the `message_type` enum with `'audio'`:
  `ALTER TYPE public.message_type ADD VALUE IF NOT EXISTS 'audio';`
- Extend `storage.buckets.allowed_mime_types` for `message-attachments` to include `audio/webm`, `audio/mpeg`, `audio/mp4`, `audio/ogg`.

### Recording UI
- New component `src/components/chat/VoiceRecorder.tsx`:
  - `navigator.mediaDevices.getUserMedia({ audio: true })` + `MediaRecorder` (`audio/webm;codecs=opus`).
  - While recording: red pulsing dot, live `m:ss` timer, **Cancel (X)** and **Stop & Send (✓)** buttons.
  - 5‑minute hard cap (auto‑sends).
- Edit `src/components/chat/ChatView.tsx`:
  - When the text input is empty, show a **Mic** button next to the attachment button; otherwise show the Send icon (WhatsApp pattern).
  - Add `handleSendVoice(blob, durationMs)`:
    - Uploads via existing `uploadWithProgress` to `message-attachments/<user_id>/voice-<ts>.webm`.
    - Inserts a `messages` row with `message_type: 'audio'`, `file_url`, and `file_name: "voice-<duration>s.webm"` so duration can be read back without decoding.

### Playback UI — `src/components/chat/MessageBubble.tsx`
- New branch for `message_type === 'audio'`: custom audio player (no raw `<audio controls>`):
  - Round Play/Pause button, thin click‑to‑seek progress bar, `m:ss / m:ss` time label.
  - Internal `HTMLAudioElement` ref + `timeupdate`/`loadedmetadata`.
  - Falls back to duration parsed from `file_name` when metadata reports `Infinity` (a known webm‑opus quirk).
  - Reuses the existing skeleton and error/retry treatment.
- Keeps the existing reply/seen/timestamp pill styling.

---

## 2. 1‑to‑1 audio calls (WebRTC)

Signaling uses a **Supabase Realtime broadcast channel** scoped per conversation (`call:<conversationId>`). No new tables — signaling is ephemeral.

### New files
- `src/hooks/useAudioCall.ts` — WebRTC + signaling state machine:
  - States: `idle | calling | ringing | in_call | ended`.
  - Single `RTCPeerConnection` with public STUN (`stun:stun.l.google.com:19302`, `stun:stun1.l.google.com:19302`).
  - Broadcast event types: `call-offer`, `call-answer`, `ice-candidate`, `call-decline`, `call-hangup`.
  - Tracks call duration once connected; exposes `startCall`, `acceptCall`, `declineCall`, `hangup`, `toggleMute`, `isMuted`, `state`, `peerProfile`, `durationSec`.
  - Plays remote audio via a hidden `<audio autoPlay>` element managed by the hook.
- `src/components/chat/CallButton.tsx` — phone icon in `ChatHeader.tsx` (shown only for direct chats with an `otherUser`).
- `src/components/chat/CallOverlay.tsx` — full‑screen modal mounted from `Index.tsx` so it persists across conversation switches:
  - Outgoing (`calling`): avatar + name + "Calling…" + ring tone + Hang up.
  - Incoming (`ringing`): avatar + "Incoming call" + Accept (green) / Decline (red) + looping ringtone.
  - In call (`in_call`): avatar, live `m:ss` duration, Mute toggle, Hang up.
  - ESC = decline / hang up.

### Wiring
- Mount `useAudioCall` once at the top level (`Index.tsx`) so incoming calls work even when the user isn't viewing that conversation.
- The hook subscribes to call channels for all of the user's conversations (loaded from `conversation_participants`) so any peer can ring them.
- `ringing` state also pushes a desktop notification reusing the existing notification permission.

### Permissions / browser
- Mic permission is requested lazily on first record / first call; on denial, show a toast explaining how to re‑enable.
- Calls require HTTPS — Lovable preview/published URLs already qualify.

---

## 3. Files

**Create**
- `supabase/migrations/<timestamp>_audio_messages_and_call_mimes.sql`
- `src/components/chat/VoiceRecorder.tsx`
- `src/components/chat/CallButton.tsx`
- `src/components/chat/CallOverlay.tsx`
- `src/hooks/useAudioCall.ts`
- `public/sounds/ringtone.ogg` (short looping ring, generated like the existing `notify.ogg`)

**Edit**
- `src/components/chat/ChatView.tsx` — mic button, `handleSendVoice`, swap Send↔Mic based on input emptiness.
- `src/components/chat/MessageBubble.tsx` — audio message renderer.
- `src/components/chat/ChatHeader.tsx` — phone call button for direct chats.
- `src/pages/Index.tsx` — mount global `useAudioCall` + `<CallOverlay />`.
- `src/integrations/supabase/types.ts` regenerates automatically.

---

## 4. Verification

- `tsc --noEmit` passes.
- Manual: record → send → bubble shows playable audio; second tab plays it back.
- Manual: User A clicks call → User B sees ringing overlay → accept → two‑way audio → either side can hang up.

Existing message rendering, RLS, and notification preferences are untouched — voice messages reuse the standard insert path so push notifications and mute settings keep working.