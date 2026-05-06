-- 1. Drop noisy tables from realtime publication (presence will move to Supabase Presence channel)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='profiles') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime DROP TABLE public.profiles';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='conversations') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime DROP TABLE public.conversations';
  END IF;
END $$;

-- 2. Index for RLS hot-path (is_conversation_member, get_conversation_summaries)
CREATE INDEX IF NOT EXISTS idx_conv_participants_user
  ON public.conversation_participants(user_id);

-- 3. Lightweight RPC: just the latest message for a single conversation
CREATE OR REPLACE FUNCTION public.get_conversation_last_message(_conversation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF NOT public.is_conversation_member(uid, _conversation_id) THEN
    RAISE EXCEPTION 'not a member';
  END IF;

  RETURN (
    SELECT jsonb_build_object(
      'content', m.content,
      'created_at', m.created_at,
      'sender_id', m.sender_id,
      'message_type', m.message_type
    )
    FROM public.messages m
    WHERE m.conversation_id = _conversation_id
    ORDER BY m.created_at DESC
    LIMIT 1
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_conversation_last_message(uuid) TO authenticated;