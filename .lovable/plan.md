## Why it's still slow

Database is healthy and indexed. The bottleneck is in the React code — three concrete issues:

### 1. ChatView loads the entire conversation history every time
`ChatView.tsx` runs `select('...').eq('conversation_id', X).order('created_at', { ascending: true })` with **no limit**. Your only conversation already has ~930 messages. Every time you click a chat, the client downloads all 930 rows, then immediately fires another query loading every `message_seen_by` row for those 930 ids, then `useMessageReactions` fetches every reaction for those messages. That's the multi-second delay before the chat opens.

### 2. ConversationList loads every message in every conversation, on every refresh
```ts
supabase.from('messages').select('id, content, created_at, sender_id, conversation_id').in('conversation_id', convIds)
```
No limit. To compute "last message" it pulls the entire history of all your conversations (again ~930 rows). Worse: it subscribes to a global `messages` INSERT channel, and **every new message anywhere triggers a full refetch** (debounced 400ms but still pulls everything). When you send "hi", the list refetches all 930 rows.

### 3. Sending a message is two sequential round-trips that block the UI
```ts
await supabase.from('messages').insert(...);
await supabase.from('conversations').update({ updated_at: ... }).eq('id', ...);
setNewMessage('');  // input only clears after BOTH finish
```
The input stays full and the send button stays "pending" until both requests complete. The `conversations.update` is unnecessary for ordering (we already sort by last message's `created_at`).

## Fix

### ChatView (`src/components/chat/ChatView.tsx`)
- Load only the **last 50 messages**: `.order('created_at', { ascending: false }).limit(50)` then reverse client-side. Add a "Load older" button at the top that fetches the next 50 using a `created_at < oldestLoaded` cursor.
- Only fetch `message_seen_by` for the loaded message ids (already does, but now it's 50 not 930).
- In `sendMessage`: clear the input **immediately** (optimistic), drop the `conversations.update` call, and don't `await` the insert before clearing — fire-and-forget with error toast on failure. Optimistically append the message to local state with a temp id; the realtime INSERT will reconcile.

### useMessageReactions (`src/hooks/useMessageReactions.ts`)
- Stop fetching every reaction in the conversation. Take a `messageIds: string[]` argument and query `.in('message_id', messageIds)` — the same set the chat actually rendered. Refetch when the visible message set changes.

### ConversationList (`src/components/chat/ConversationList.tsx`)
- Replace the "load all messages" query with a single RPC or a per-conversation last-message lookup using the existing `idx_messages_conv_created` index. Concretely: create a SQL view `conversation_last_message` that returns one row per conversation (the latest message), and select from it with `.in('conversation_id', convIds)`. This drops the payload from ~930 rows to N (number of conversations).
- The realtime listener already debounces; after the view is in place the refetch is cheap. Keep it.

### Database (one small migration)
```sql
CREATE OR REPLACE VIEW public.conversation_last_message AS
SELECT DISTINCT ON (conversation_id)
  conversation_id, id, content, created_at, sender_id, message_type
FROM public.messages
ORDER BY conversation_id, created_at DESC;
```
RLS on the underlying `messages` table already gates this view per user, so no extra policy needed.

Also drop the redundant duplicate index `idx_messages_conversation_id` (same definition as `idx_messages_conv_created`) to save write overhead.

## Expected outcome
- Opening a chat: ~50 message rows + ~50 seen rows + ~1 reaction row. Should feel instant.
- Sending a message: input clears in <50ms, no waiting on a second update query.
- Conversation list refresh on new message: a few rows from a view, not the full history.

## Out of scope
- No UI redesign, no notification changes, no admin/cleanup changes.

After approval I'll write the migration, update the three files, and verify the dev-server log is clean.
