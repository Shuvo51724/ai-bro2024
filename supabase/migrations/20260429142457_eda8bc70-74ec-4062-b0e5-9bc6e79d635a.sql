-- Optimized read-only helpers for chat list and chat opening.
-- All access is checked via the existing is_conversation_member() helper.

CREATE OR REPLACE FUNCTION public.get_conversation_summaries()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  result jsonb;
BEGIN
  IF uid IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  WITH my_parts AS (
    SELECT cp.conversation_id, cp.is_hidden, cp.is_locked
    FROM public.conversation_participants cp
    WHERE cp.user_id = uid
  ),
  others AS (
    SELECT cp.conversation_id, cp.user_id
    FROM public.conversation_participants cp
    WHERE cp.conversation_id IN (SELECT conversation_id FROM my_parts)
      AND cp.user_id <> uid
  ),
  last_msg AS (
    SELECT DISTINCT ON (m.conversation_id)
      m.conversation_id, m.id, m.content, m.created_at, m.sender_id, m.message_type
    FROM public.messages m
    WHERE m.conversation_id IN (SELECT conversation_id FROM my_parts)
    ORDER BY m.conversation_id, m.created_at DESC
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'type', c.type,
      'name', c.name,
      'avatar_url', c.avatar_url,
      'is_hidden', mp.is_hidden,
      'is_locked', mp.is_locked,
      'other_users', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'user_id', p.user_id,
          'username', p.username,
          'avatar_url', p.avatar_url,
          'is_online', p.is_online,
          'last_seen', p.last_seen,
          'unique_id', p.unique_id
        )), '[]'::jsonb)
        FROM others o
        JOIN public.profiles p ON p.user_id = o.user_id
        WHERE o.conversation_id = c.id
      ),
      'last_message', (
        SELECT jsonb_build_object(
          'content', lm.content,
          'created_at', lm.created_at,
          'sender_id', lm.sender_id,
          'message_type', lm.message_type
        )
        FROM last_msg lm WHERE lm.conversation_id = c.id
      )
    )
    ORDER BY (
      SELECT lm.created_at FROM last_msg lm WHERE lm.conversation_id = c.id
    ) DESC NULLS LAST
  )
  INTO result
  FROM my_parts mp
  JOIN public.conversations c ON c.id = mp.conversation_id;

  RETURN COALESCE(result, '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_conversation_summaries() TO authenticated;


CREATE OR REPLACE FUNCTION public.get_chat_bootstrap(_conversation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
    SELECT m.id, m.content, m.sender_id, m.created_at, m.message_type,
           m.file_url, m.file_name, m.status, m.reply_to, m.is_deleted
    FROM public.messages m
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
$$;

GRANT EXECUTE ON FUNCTION public.get_chat_bootstrap(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';