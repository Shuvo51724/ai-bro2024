
-- Ensure the hot-path index exists (idempotent)
CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON public.messages (conversation_id, created_at DESC);

-- Drop old signature so we can replace with paginated version
DROP FUNCTION IF EXISTS public.get_chat_bootstrap(uuid);

CREATE OR REPLACE FUNCTION public.get_chat_bootstrap(
  _conversation_id uuid,
  _limit int DEFAULT 50,
  _before timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  is_member boolean;
  msg_ids uuid[];
  oldest_ts timestamptz;
  page_limit int := LEAST(GREATEST(COALESCE(_limit, 50), 1), 100);
  result jsonb;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT public.is_conversation_member(uid, _conversation_id) INTO is_member;
  IF NOT is_member THEN
    RAISE EXCEPTION 'not a member of conversation %', _conversation_id;
  END IF;

  -- Pull the page of recent messages (indexed scan, no COUNT)
  WITH recent AS (
    SELECT m.id, m.created_at
    FROM public.messages m
    WHERE m.conversation_id = _conversation_id
      AND (_before IS NULL OR m.created_at < _before)
    ORDER BY m.created_at DESC
    LIMIT page_limit
  )
  SELECT array_agg(id), MIN(created_at) INTO msg_ids, oldest_ts FROM recent;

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
        WHERE id = ANY(COALESCE(msg_ids, ARRAY[]::uuid[]))
      ) r
    ),
    -- Cheap existence check using the same index, replaces COUNT(*)
    'has_more', COALESCE((
      SELECT EXISTS (
        SELECT 1 FROM public.messages
        WHERE conversation_id = _conversation_id
          AND created_at < oldest_ts
        LIMIT 1
      )
    ), false),
    'oldest_loaded_at', oldest_ts,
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

REVOKE EXECUTE ON FUNCTION public.get_chat_bootstrap(uuid, int, timestamptz) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_chat_bootstrap(uuid, int, timestamptz) TO authenticated;
