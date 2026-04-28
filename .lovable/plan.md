## Fixes & new feature — plan

### 1. Voice message error: "mime type audio/webm;codecs=opus is not supported"

Root cause: Supabase Storage validates the exact MIME the client sends against `allowed_mime_types`. The bucket allows `audio/webm`, but `MediaRecorder` outputs `audio/webm;codecs=opus`, which Storage treats as a different string and rejects. Our `uploadWithProgress` forwards `file.type` verbatim.

Fix: strip codec parameters from the Content-Type before uploading.

- `src/lib/upload-utils.ts`: when setting the `Content-Type` header, use `file.type.split(';')[0].trim()` so `audio/webm;codecs=opus` becomes `audio/webm`. Safe for all other file kinds.
- `src/components/chat/VoiceRecorder.tsx`: when constructing the final `Blob`, also pass `type: 'audio/webm'` (without codec) so downstream consumers see a clean MIME.

No DB/storage migration needed — the bucket already permits `audio/webm`.

### 2. Incoming call not received by the peer

Root cause in `src/hooks/useAudioCall.ts`:
- The "incoming listener" effect subscribes to `call:<conversationId>` with `{ broadcast: { self: false } }`.
- The caller in `startCall` sends the offer on a **newly created** channel `call:${conversationId}` (different instance). Supabase gives each client a unique connection, so `self:false` doesn't block other users — but the receiver's subscription uses `config.broadcast.self:false` which only filters its own echoes; cross-user broadcasts should arrive. However the real bug: the caller calls `broadcastCh.subscribe(...)` and the send runs inside the status callback, but that `broadcastCh` is **different** from the listener's channel and both sides must share a topic. Topics match, but the listener side was created **per conversation on mount** — if the user signed in after the callee's `useAudioCall` mounted, or the callee hasn't opened that conversation recently, the subscription is fine. The concrete failure is that `startCall` sends before the broadcast channel is actually `SUBSCRIBED` reliably (race), and also uses `{ broadcast: { self: false } }` globally which excludes the caller from hearing their own signaling (not the problem) but the **receiver never acks the channel because it filters payloads by `p.to !== user.id`** — and the outer `ch.on(...)` in the hook's top-level effect is attached to a **second** channel with the same topic; Supabase allows this but events are dispatched per-channel instance, which works.

The real failure modes we can fix:
1. Race: offer is sent on `broadcastCh` before the receiver's channel has joined. Add a short presence/subscription wait and re-broadcast once after 400ms if no answer received within 2s.
2. The hook uses two different channel instances per conversation (one "listener", one ad-hoc "sender") with `broadcast.self:false` — acceptable, but if the caller navigates/unmounts, the sender channel is closed. Keep a single long-lived channel per conversation for both send/receive.
3. The `endLocal` function is referenced inside `ensureChannel` **before it's defined** (temporal dead zone via closure). This isn't the crash source, but it means the listener callbacks capture a stale closure. Reorder with `useCallback` and `useRef` to always call the latest `endLocal`.

Rewrite of signaling in `useAudioCall.ts`:
- One channel per conversation, created lazily, cached in a `Map<conversationId, Channel>`.
- Both incoming listeners and outgoing sends use the same cached channel.
- Use `channel.subscribe((status) => ...)` and only send after `SUBSCRIBED`.
- Keep refs (`endLocalRef`, `userIdRef`) so handlers always see latest state.
- Add a retry: if `state === 'calling'` and no `call-answer` after 2s, resend offer once.
- On receiving `call-offer`, set `peer` and state `ringing`; plays a ringtone (reuse existing `/notify.ogg` on loop, or silent if file missing).

### 3. Story feature fixes

Issues and fixes (no DB schema changes needed — tables and RLS already support this):

a) **Owner can't view own story**: In `StoriesBar.tsx`, the "Your Story" button always opens the create dialog. Change behavior: if the user already has active stories (`myStory` exists), clicking opens the viewer with their own group; a small "+" badge/long-press opens the create dialog. Use a small dropdown: click → view; "+" button → create.

b) **No delete option**: Add a trash icon in `StoryViewer.tsx` visible only when `story.user_id === user.id`. On click, confirm then `supabase.from('stories').delete().eq('id', story.id)`, advance to next or close, and trigger a refetch via a new `onDeleted` callback passed from `StoriesBar`.

c) **No reactions**: Add a quick-reaction bar at the bottom of `StoryViewer` (hidden for own stories) with a set of emojis (❤️ 😂 🔥 👍 😮 😢). Tapping sends a DM-style text message to the story owner in their direct conversation (create one if missing, reusing the existing conversation lookup pattern), content formatted like `Reacted <emoji> to your story`. This reuses the existing messages pipeline so notifications, realtime, and muting all keep working. No new table.

### 4. Chat mode (relationship) persistence

Current flow: `ChatView` loads relationship from `contacts` where `user_id = me AND contact_id = other`. Update path uses `upsert` with `onConflict: 'user_id,contact_id'` and a DB trigger mirrors the row to the other user. This is correct — but the UI "resets" because:
- `updateRelationship` sets local state optimistically, but if the upsert row has a slightly different casing or the `maybeSingle` query returns null on reload (e.g. because the select doesn't match the just-inserted relationship enum exactly), the initial `useState('friend')` wins.

Fix:
- Ensure `relationship` is only set from a **resolved** DB read; keep `useState<RelationshipType | null>(null)` and render a neutral theme until loaded, so we never flash "friend".
- Re-select immediately after `updateRelationship` succeeds to confirm persistence (round-trip read), and subscribe to `contacts` realtime for this pair so reciprocal updates appear live.
- Also persist the last used relationship per peer in `localStorage` keyed by `${userId}:${contactId}` as a fallback hint while the query is in flight — prevents the "flash to friend → then Brother" artifact that looks like a reset.

### 5. New feature: Message reactions

**Database (new migration)**
- `public.message_reactions` table: `id uuid pk`, `message_id uuid not null`, `user_id uuid not null`, `emoji text not null`, `created_at timestamptz default now()`. Unique `(message_id, user_id, emoji)`.
- RLS:
  - SELECT: members of the message's conversation (`EXISTS messages m WHERE m.id = message_id AND is_conversation_member(auth.uid(), m.conversation_id)`).
  - INSERT: same conversation-member check + `auth.uid() = user_id`.
  - DELETE: `auth.uid() = user_id`.
- `ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions;`

**Frontend**
- `MessageBubble.tsx`: on hover (desktop) / long-press (mobile), show a quick-reaction picker (❤️ 😂 👍 😮 😢 🔥). Tapping toggles the reaction (insert if absent, delete if present for that user+emoji).
- Below the bubble, render aggregated reactions: `[❤️ 3] [😂 1]`. Tapping a chip toggles your own reaction for that emoji. Tooltip shows who reacted (lazy-loaded usernames).
- New hook `useMessageReactions(conversationId)`: fetches reactions for all currently loaded message ids, subscribes to realtime inserts/deletes, exposes `reactionsByMessage: Map<string, {emoji, count, reactedByMe, userIds[]}[]>` and `toggle(messageId, emoji)`.
- Wire into `ChatView.tsx` by calling the hook and passing reaction data + toggle handler to each `MessageBubble`.

### Files

**Create**
- `supabase/migrations/<ts>_message_reactions.sql` — table, RLS, realtime publication.
- `src/hooks/useMessageReactions.ts`
- `src/components/chat/ReactionPicker.tsx` — emoji popover
- `src/components/chat/MessageReactions.tsx` — inline aggregated chips

**Edit**
- `src/lib/upload-utils.ts` — strip codec from Content-Type
- `src/components/chat/VoiceRecorder.tsx` — emit clean `audio/webm` blob
- `src/hooks/useAudioCall.ts` — single shared channel per conversation, subscribe-then-send, offer retry, ref-based handlers
- `src/components/stories/StoriesBar.tsx` — click own avatar to view; "+" badge to create; `onDeleted` wiring
- `src/components/stories/StoryViewer.tsx` — delete button for owner, reactions bar for viewers
- `src/components/chat/ChatView.tsx` — integrate `useMessageReactions`, loading guard for relationship, localStorage fallback, pass reactions to bubbles
- `src/components/chat/MessageBubble.tsx` — hover/long-press picker, reactions chips under bubble

### Verification

- Voice: record → send → bubble appears and plays; no MIME error.
- Call: User A rings User B in another browser → overlay shows on B → accept → two-way audio → hang up works from either side.
- Stories: post → own avatar opens viewer → delete removes it from both bars. Viewer can react; reaction lands as a DM to the owner.
- Relationship: set to "Brother", reload chat, stays "Brother"; other user sees "Brother" too.
- Reactions: toggle ❤️ on a message → appears immediately, count updates in the other tab via realtime; tap again to remove.
