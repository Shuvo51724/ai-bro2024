-- Drop redundant duplicate index
DROP INDEX IF EXISTS public.idx_messages_conversation_id;

-- Create a view returning the latest message per conversation.
-- RLS on the underlying messages table gates access per user.
CREATE OR REPLACE VIEW public.conversation_last_message
WITH (security_invoker = true) AS
SELECT DISTINCT ON (conversation_id)
  conversation_id,
  id,
  content,
  created_at,
  sender_id,
  message_type
FROM public.messages
ORDER BY conversation_id, created_at DESC;

GRANT SELECT ON public.conversation_last_message TO authenticated;