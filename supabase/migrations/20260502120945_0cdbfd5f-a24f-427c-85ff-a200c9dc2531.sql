-- RPC: open a view-once message. Returns the file_url once, then wipes it.
CREATE OR REPLACE FUNCTION public.open_view_once_message(_message_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  m record;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT id, conversation_id, sender_id, message_type, file_url,
         view_once_opened, view_once_expires_at
  INTO m
  FROM public.messages
  WHERE id = _message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'message not found';
  END IF;

  IF m.message_type::text <> 'view_once_image' THEN
    RAISE EXCEPTION 'not a view-once message';
  END IF;

  IF NOT public.is_conversation_member(uid, m.conversation_id) THEN
    RAISE EXCEPTION 'not a member of this conversation';
  END IF;

  IF m.sender_id = uid THEN
    RAISE EXCEPTION 'sender cannot open view-once message';
  END IF;

  IF m.view_once_opened THEN
    RAISE EXCEPTION 'already opened';
  END IF;

  IF m.view_once_expires_at IS NOT NULL AND m.view_once_expires_at < now() THEN
    RAISE EXCEPTION 'expired';
  END IF;

  UPDATE public.messages
  SET view_once_opened = true,
      view_once_opened_at = now(),
      file_url = NULL,
      file_name = NULL
  WHERE id = _message_id;

  RETURN jsonb_build_object('file_url', m.file_url);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.open_view_once_message(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.open_view_once_message(uuid) TO authenticated;

-- Update chat bootstrap to include view-once fields in messages
CREATE OR REPLACE FUNCTION public.get_chat_bootstrap(_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  is_member boolean;
  msg_ids uuid[];
  result jsonb;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT public.is_conversation_member(uid, _conversation_id) INTO is_member;
  IF NOT is_member THEN
    RAISE EXCEPTION 'not a member of conversation %', _conversation_id;
  END IF;

  WITH recent AS (
    SELECT m.id FROM public.messages m
    WHERE m.conversation_id = _conversation_id
    ORDER BY m.created_at DESC
    LIMIT 50
  )
  SELECT array_agg(id) INTO msg_ids FROM recent;

  SELECT jsonb_build_object(
    'conversation', (
      SELECT jsonb_build_object(
        'id', c.id, 'type', c.type, 'name', c.name, 'avatar_url', c.avatar_url
      )
      FROM public.conversations c WHERE c.id = _conversation_id
    ),
    'participants', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'user_id', p.user_id,
        'username', p.username,
        'avatar_url', p.avatar_url,
        'is_online', p.is_online,
        'last_seen', p.last_seen,
        'bio', p.bio,
        'status', p.status,
        'unique_id', p.unique_id
      )), '[]'::jsonb)
      FROM public.conversation_participants cp
      JOIN public.profiles p ON p.user_id = cp.user_id
      WHERE cp.conversation_id = _conversation_id
        AND cp.user_id <> uid
    ),
    'messages', (
      SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at ASC), '[]'::jsonb)
      FROM (
        SELECT * FROM public.messages
        WHERE conversation_id = _conversation_id
        ORDER BY created_at DESC
        LIMIT 50
      ) r
    ),
    'has_more', (
      SELECT (COUNT(*) > 50) FROM public.messages WHERE conversation_id = _conversation_id
    ),
    'deleted_for_me', (
      SELECT COALESCE(jsonb_agg(md.message_id), '[]'::jsonb)
      FROM public.message_deletions md
      WHERE md.user_id = uid
        AND md.message_id = ANY(COALESCE(msg_ids, ARRAY[]::uuid[]))
    ),
    'seen_records', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'message_id', s.message_id, 'user_id', s.user_id
      )), '[]'::jsonb)
      FROM public.message_seen_by s
      WHERE s.message_id = ANY(COALESCE(msg_ids, ARRAY[]::uuid[]))
    ),
    'relationship', (
      SELECT ct.relationship::text
      FROM public.contacts ct
      WHERE ct.user_id = uid
        AND ct.contact_id = (
          SELECT cp.user_id FROM public.conversation_participants cp
          WHERE cp.conversation_id = _conversation_id AND cp.user_id <> uid
          LIMIT 1
        )
      LIMIT 1
    )
  ) INTO result;

  RETURN result;
END;
$function$;