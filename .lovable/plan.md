# Optimize realtime + chat reads

## Why this fixes "conversation load fail"

Right now every chat surface re-reads way more than it needs to:

- `profiles` and `conversations` are in the realtime publication **with no filter**, so every presence heartbeat (`is_online`/`last_seen`) of *any* user in the system fires `postgres_changes` to every connected client. Each event runs RLS and a JS handler.
- `ConversationList` re-runs the full `get_conversation_summaries` RPC on **every new message in any of my conversations** + every 45 s. Under load that RPC times out → toast "Could not load conversations".
- `useGlobalMessageNotifications` subscribes to `INSERT` on `messages` with **no filter** — the client receives every message in the DB and only filters in JS.
- `useMessageReactions` subscribes to all `message_reactions` INSERT/DELETE (no filter) and refetches whenever the message id list changes — which happens on every new message because the effect depends on the whole `messages` array.
- Read receipts upsert one row per incoming message and call `auth.getSession()` first every single time.

## What changes

### 1. Database / realtime publication

- **Drop `profiles` and `conversations` from `supabase_realtime`** (full-table broadcast, no per-row filter possible from the client).
- Replace presence with a **Supabase Presence channel** (`presence: { key: user.id }`) — already 1 message per join/leave, scales linearly with online users in *my* conversations only. No DB write per heartbeat.
- Keep `messages`, `message_seen_by`, `message_reactions` published (we need them) but always subscribe with a `filter`.
- Add an index `CREATE INDEX IF NOT EXISTS idx_conv_participants_user ON public.conversation_participants(user_id);` — used by every RLS check.

### 2. New RPC `get_conversation_last_message(_conversation_id uuid)`

Lightweight: returns just the latest message + unread count for one conversation. `ConversationList` calls this on a realtime INSERT instead of refetching everything.

### 3. `ConversationList.tsx`

- Remove the global `messages` INSERT subscription. Use **one channel per conversation id** with `filter: conversation_id=eq.<id>` — and on insert, **patch state in place** using the payload (no RPC call). Only call `get_conversation_last_message` if the payload is missing fields we need (rare).
- Remove the 45 s `setInterval(fetchConversations)`. Replace with: refetch only when the tab regains focus *and* it's been > 5 min since last fetch.
- Remove the global `profiles` UPDATE subscription. Replace with a single Presence channel `online-users` that tracks who's online; `is_online` for the row is derived from presence state.
- Keep the existing `contacts` filter — it's already scoped to `user_id=eq.<me>`.

### 4. `ChatView.tsx`

- Keep the messages INSERT/UPDATE channel (already filtered by `conversation_id`). Good.
- Remove the per-chat `presence-${conversationId}` subscription on `profiles` — read presence from the shared `online-users` channel via a tiny `usePresence(userId)` hook.
- `seen-${conversationId}` channel: add `filter: message_id=in.(...)` is not supported, so instead **batch seen marking**: collect message ids in a 300 ms window and upsert in one call. Cache `supabase.auth.getSession()` result for 30 s instead of calling on every mark.
- In `useMessageReactions`, change the dependency from `[messages]` to `[firstMessageId, lastMessageId, messages.length]` so we only refetch when the visible window actually shifts, not on reactions/edits. Also subscribe with `filter: message_id=in.(...)` by chunking ids into one channel per chunk of 50 — or simpler, drop the global subscription and rely on the per-message INSERT we already get from a `messages` UPDATE when reactions exist.
  - Concrete change: subscribe once per conversation using `filter: message_id=in.(${trackedIds.join(',')})` and resubscribe only when the tracked window changes. The `in` filter *is* supported by `postgres_changes`.

### 5. `useGlobalMessageNotifications.ts`

- Today: one channel, no filter, receives every message in the DB.
- Change: build one channel per conversation id with `filter: conversation_id=eq.<id>` (Supabase realtime supports many filters per channel via `.on(...)` calls — we add one `.on` per conv up to ~20, then chunk). For users with many conversations, fall back to a single `sender_id=neq.<me>` filter is not viable, so we keep the global channel but **debounce sender profile lookups** and short-circuit on muted/active conversation before doing any work (already partially there — move the `convIds.has` check to the top, which it already is — main win is the per-conv filter).

### 6. Seen-receipts batching

New small utility `useSeenBatcher(conversationId)`:
- Collect message ids in a `Set`, flush every 300 ms or on `beforeunload`.
- One `upsert` per flush instead of per message.
- Cache the session check; only re-check on auth state change events.

## Files touched

- **NEW migration**: drop `profiles` + `conversations` from `supabase_realtime`; add `idx_conv_participants_user`; create `get_conversation_last_message` RPC.
- **NEW** `src/lib/online-presence.ts` — shared Supabase Presence channel + `useOnlineUsers()` hook.
- **NEW** `src/hooks/useSeenBatcher.ts`.
- **EDIT** `src/components/chat/ConversationList.tsx` — per-conv filtered subscription, in-place patching, presence hook, drop interval.
- **EDIT** `src/components/chat/ChatView.tsx` — drop profile subscription, use presence hook, use seen batcher.
- **EDIT** `src/hooks/useMessageReactions.ts` — `filter: message_id=in.(...)`, stable deps.
- **EDIT** `src/hooks/useGlobalMessageNotifications.ts` — per-conversation filtered channels.

## What this does NOT change

- Message ordering, RLS, message content, UI.
- Bootstrap RPCs (`get_chat_bootstrap`, `get_conversation_summaries`) — still used for initial load.
- System Health widget, cleanup jobs — untouched.

## Expected impact

- Realtime events received per client drop from "every profile/message in the DB" to "events for my conversations + my online contacts" — typically **10–100x less WS traffic**.
- `get_conversation_summaries` calls drop from ~1 per incoming message + every 45 s to ~1 per session (+ on-focus after 5 min). This is the direct cause of the "conversation load fail" toast and should disappear.
- Seen-receipt writes drop from N per burst to 1.

Approve and I'll build it.
