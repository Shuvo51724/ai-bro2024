
-- ============================================================
-- 1. conversation_participants: tighten INSERT to self-only
-- ============================================================
DROP POLICY IF EXISTS "Authenticated users can create participations" ON public.conversation_participants;

CREATE POLICY "Users can add themselves to conversations"
ON public.conversation_participants
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

-- Allow conversation members to add other users (for group invites by existing members)
CREATE POLICY "Members can add others to conversations they belong to"
ON public.conversation_participants
FOR INSERT
TO authenticated
WITH CHECK (public.is_conversation_member(auth.uid(), conversation_id));

-- ============================================================
-- 2. messages: drop the over-broad UPDATE policy
--    Only the sender can edit/unsend their messages.
-- ============================================================
DROP POLICY IF EXISTS "Users can update messages in their conversations" ON public.messages;
-- Keeps "Users can unsend their own messages" (sender_id = auth.uid())

-- ============================================================
-- 3. Storage: lock down message-attachments and remove broad listing
-- ============================================================
DROP POLICY IF EXISTS "Public read message attachments" ON storage.objects;
DROP POLICY IF EXISTS "Users can view attachments in their conversations" ON storage.objects;

-- Members of a conversation can read its attachments. Path convention:
-- "<user_id>/<conversation_id>/<filename>"  (existing app pattern)
CREATE POLICY "Conversation members can read message attachments"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'message-attachments'
  AND (
    -- owner of the file
    (auth.uid())::text = (storage.foldername(name))[1]
    OR
    -- a member of the conversation embedded in the path's 2nd folder (if uuid)
    EXISTS (
      SELECT 1 FROM public.conversation_participants cp
      WHERE cp.user_id = auth.uid()
        AND cp.conversation_id::text = (storage.foldername(name))[2]
    )
  )
);

-- Make the bucket private so unauthenticated public URLs no longer work
UPDATE storage.buckets SET public = false WHERE id = 'message-attachments';

-- ============================================================
-- 4. profiles: move sensitive columns into a separate owner-only table
-- ============================================================
CREATE TABLE IF NOT EXISTS public.user_secrets (
  user_id uuid PRIMARY KEY,
  chat_pin text,
  active_session_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_secrets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own secrets"
ON public.user_secrets
FOR SELECT TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own secrets"
ON public.user_secrets
FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own secrets"
ON public.user_secrets
FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Backfill from profiles
INSERT INTO public.user_secrets (user_id, chat_pin, active_session_id)
SELECT user_id, chat_pin, active_session_id FROM public.profiles
ON CONFLICT (user_id) DO NOTHING;

-- Drop sensitive columns from profiles (now exposed only to owner via user_secrets)
ALTER TABLE public.profiles DROP COLUMN IF EXISTS chat_pin;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS active_session_id;

-- Auto-create user_secrets row for new users
CREATE OR REPLACE FUNCTION public.handle_new_user_secrets()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_secrets(user_id) VALUES (NEW.id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_secrets ON auth.users;
CREATE TRIGGER on_auth_user_created_secrets
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_secrets();

-- ============================================================
-- 5. Revoke EXECUTE on SECURITY DEFINER public functions from anon/public.
--    Authenticated users still keep access (where appropriate).
-- ============================================================
REVOKE EXECUTE ON FUNCTION public.get_chat_bootstrap(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_conversation_summaries() FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_conversation_last_message(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.open_view_once_message(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_db_health() FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_rows() FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.capture_db_snapshot() FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.purge_old_notifications() FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_conversation_member(uuid, uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.generate_unique_id() FROM anon, PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_chat_bootstrap(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_conversation_summaries() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_conversation_last_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.open_view_once_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_db_health() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_rows() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_conversation_member(uuid, uuid) TO authenticated;
