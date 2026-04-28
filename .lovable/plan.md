## Finish remaining work: reactions UI + relationship persistence guard

Voice/calls/stories are done — not touched.

### 1. Message Reactions UI (table/RLS/realtime already exist)

**New `src/hooks/useMessageReactions.ts`**
- Input: `conversationId`.
- Initial fetch: select `id, message_id, user_id, emoji` from `message_reactions` joined to `messages` filtered by `conversation_id` (one query using `messages!inner(conversation_id)` filter) — efficient single round-trip for the whole conversation.
- Keep raw rows in a ref + state; derive `reactionsByMessage: Record<string, { emoji; count; reactedByMe; userIds[] }[]>` via `useMemo` (grouped by messageId+emoji, sorted by count desc).
- Realtime: subscribe to a single channel `reactions-<conversationId>` listening to `postgres_changes` on `message_reactions` for INSERT and DELETE. Since postgres_changes cannot filter by a join, we filter client-side: keep a ref of known message IDs for the conversation (populated on fetch and from the outside via an exposed `trackMessageIds(ids)` — ChatView passes current message ids whenever `messages` changes). Drop events whose `message_id` is unknown.
- `toggle(messageId, emoji)`:
  - Check if my row exists for (messageId, emoji).
  - **Optimistic**: immediately mutate local state (add synthetic row with a temp id, or remove real one).
  - Fire DB call (`delete().match({ message_id, user_id, emoji })` or `insert({ message_id, user_id, emoji })`).
  - On error: revert local state + toast.
  - On success: if inserted, replace synthetic id with returned row id (reconciled by realtime INSERT anyway — dedupe by `(message_id, user_id, emoji)`).
- Dedup guard: when realtime INSERT arrives for a reaction I already applied optimistically, merge by unique key `(message_id, user_id, emoji)` rather than appending.

**New `src/components/chat/ReactionPicker.tsx`**
- Small popover pill with 6 emojis: ❤️ 😂 👍 😮 😢 🔥.
- Props: `onPick(emoji)`, `open`, `onOpenChange`, plus children trigger.
- Uses shadcn `Popover`. Trigger reused by MessageBubble.

**New `src/components/chat/MessageReactions.tsx`**
- Props: `items: {emoji, count, reactedByMe}[]`, `onToggle(emoji)`.
- Renders row of small chips: `{emoji} {count}`. Highlighted ring/bg when `reactedByMe`. Click → `onToggle(emoji)`. Hidden when `items` empty.

**Edit `src/components/chat/MessageBubble.tsx`**
- New props: `reactions?: {emoji; count; reactedByMe; userIds[]}[]`, `onToggleReaction?: (emoji: string) => void`.
- Add a small "Add reaction" smiley button next to the existing `⋯` context menu button (same hover/focus visibility) that opens `ReactionPicker`.
- Mobile long-press (500ms `pointerdown`→`pointerup` window with movement cancel) on the bubble also opens the picker.
- Render `<MessageReactions>` just below the bubble content (inside the outer bubble wrapper, aligned to bubble side). Skipped when `msg.is_deleted`.

**Edit `src/components/chat/ChatView.tsx`**
- Call `const { reactionsByMessage, toggle, trackMessageIds } = useMessageReactions(conversationId)`.
- `useEffect` that calls `trackMessageIds(messages.map(m=>m.id))` when `messages` changes.
- Pass `reactions={reactionsByMessage[msg.id] || []}` and `onToggleReaction={(e) => toggle(msg.id, e)}` to each `MessageBubble`.

No new messages/DMs are sent for reactions. Purely `message_reactions` rows.

### 2. Relationship persistence guard (ChatView.tsx)

- Change `useState<RelationshipType>('friend')` → `useState<RelationshipType | null>(null)`.
- On conversation mount (1-to-1 only), read `localStorage.getItem('rel:' + user.id + ':' + otherUserId)`; if the value is a valid enum member, `setRelationship(value)` immediately as a hint.
- Existing contacts `maybeSingle` read: only call `setRelationship(contactRes.data.relationship)` after the DB resolves. If `data` is null, leave hint value (or `null` if no hint).
- `updateRelationship(newRel)`:
  - Do NOT optimistically set state from the chosen value alone.
  - Perform `upsert`, then re-select the row (`contacts` select after upsert), and only then `setRelationship(confirmed)` and `localStorage.setItem('rel:…', confirmed)`.
  - On failure, toast and leave prior state.
- Realtime subscription on `contacts` for this pair: channel `contacts-<user.id>-<otherUserId>` listening to postgres_changes INSERT/UPDATE on `public.contacts` filtered by `user_id=eq.<user.id>` (my row — the `sync_relationship` trigger mirrors to my side when the peer updates). On event where `contact_id === otherUserId`, update state + localStorage.
- Theme guard: `const themeClass = isGroup ? '' : (relationship ? relationshipThemeClass[relationship] : '')` so neutral theme renders while `null`. Likewise `quickEmojis`/`smartReplies` fall back to a neutral default when `relationship` is null.
- Header/children that require a relationship value receive `relationship ?? 'friend'` only for rendering labels where a value is required, but theming stays neutral until resolved.

### Files

**Create**
- `src/hooks/useMessageReactions.ts`
- `src/components/chat/ReactionPicker.tsx`
- `src/components/chat/MessageReactions.tsx`

**Edit**
- `src/components/chat/MessageBubble.tsx`
- `src/components/chat/ChatView.tsx`

### Verification
- React ❤️ on a message: chip appears instantly (optimistic), remains after realtime INSERT echo (deduped). Other tab sees it within ~1s. Tap chip again → removed both tabs.
- Set relationship to Brother → reload → still Brother, no Friend flash. Peer's tab updates live to Brother via realtime on `contacts`.
