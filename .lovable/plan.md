## Index audit

Queried `pg_indexes` for all chat-related public tables. The critical index for `get_chat_bootstrap` pagination is already in place.

### Already present (no action needed)
- `messages (conversation_id, created_at DESC)` — `idx_messages_conv_created` ✅ (powers paginated `get_chat_bootstrap`, `get_conversation_summaries` last-message lookup, and `has_more` EXISTS check)
- `messages (sender_id)` — `idx_messages_sender_id`
- `conversation_participants (user_id)` — `idx_conv_participants_user`
- `conversation_participants (conversation_id, user_id)` — unique index (covers `is_conversation_member`)
- `message_seen_by (message_id)` and unique `(message_id, user_id)`
- `message_reactions (message_id)` and unique `(message_id, user_id, emoji)`
- `message_deletions (message_id)` and unique `(message_id, user_id)`
- `notifications (user_id, read, created_at DESC)` — `idx_notifications_user_read`
- `page_visits`, `user_sessions`, `story_views` — adequate

### Missing / recommended additions

1. `messages (reply_to)` — partial index where `reply_to IS NOT NULL`. Threaded reply lookups currently sequential scan.
2. `message_deletions (user_id, message_id)` — speeds up the `deleted_for_me` join in `get_chat_bootstrap` (current index is `(message_id)` only, so per-user filtering scans).
3. `contacts (contact_id)` — `sync_relationship` trigger and reverse-relationship lookups in `get_chat_bootstrap` filter on `contact_id`; only `(user_id, contact_id)` unique exists, which can't serve `contact_id`-leading predicates.
4. `notifications (user_id, type, story_id, actor_id)` partial — supports the dedupe `EXISTS` in `notify_story_view`. Optional; only worth it if notifications table grows large.

### Migration plan

One new migration creating items 1–3 with `CREATE INDEX IF NOT EXISTS` (skip #4 unless you want it):

```sql
CREATE INDEX IF NOT EXISTS idx_messages_reply_to
  ON public.messages (reply_to) WHERE reply_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_message_deletions_user_message
  ON public.message_deletions (user_id, message_id);

CREATE INDEX IF NOT EXISTS idx_contacts_contact_id
  ON public.contacts (contact_id);
```

No schema, RLS, or function changes. No client code changes. Safe, additive, and idempotent.

### Verification
- Re-run `pg_indexes` query to confirm presence.
- `EXPLAIN` the `get_chat_bootstrap` body to confirm Index Scan on `idx_messages_conv_created` (already in use).
