CREATE INDEX IF NOT EXISTS idx_messages_reply_to
  ON public.messages (reply_to) WHERE reply_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_message_deletions_user_message
  ON public.message_deletions (user_id, message_id);

CREATE INDEX IF NOT EXISTS idx_contacts_contact_id
  ON public.contacts (contact_id);