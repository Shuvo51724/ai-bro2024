
-- Create a security definer function to check conversation membership without triggering RLS
CREATE OR REPLACE FUNCTION public.is_conversation_member(_user_id uuid, _conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_participants
    WHERE user_id = _user_id AND conversation_id = _conversation_id
  )
$$;

-- Drop all existing policies on conversation_participants
DROP POLICY IF EXISTS "Users can create conversation participations" ON public.conversation_participants;
DROP POLICY IF EXISTS "Users can see other participants in their conversations" ON public.conversation_participants;
DROP POLICY IF EXISTS "Users can view their conversation participations" ON public.conversation_participants;

-- Recreate non-recursive policies
CREATE POLICY "Users can view their own participations"
ON public.conversation_participants FOR SELECT TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can view co-participants"
ON public.conversation_participants FOR SELECT TO authenticated
USING (public.is_conversation_member(auth.uid(), conversation_id));

CREATE POLICY "Authenticated users can create participations"
ON public.conversation_participants FOR INSERT TO authenticated
WITH CHECK (true);

-- Fix conversations policies that reference conversation_participants
DROP POLICY IF EXISTS "Users can view their conversations" ON public.conversations;
DROP POLICY IF EXISTS "Users can update their conversations" ON public.conversations;

CREATE POLICY "Users can view their conversations"
ON public.conversations FOR SELECT TO authenticated
USING (public.is_conversation_member(auth.uid(), id));

CREATE POLICY "Users can update their conversations"
ON public.conversations FOR UPDATE TO authenticated
USING (public.is_conversation_member(auth.uid(), id));

-- Fix messages policies
DROP POLICY IF EXISTS "Users can view messages in their conversations" ON public.messages;
DROP POLICY IF EXISTS "Users can send messages to their conversations" ON public.messages;
DROP POLICY IF EXISTS "Users can update their own messages" ON public.messages;

CREATE POLICY "Users can view messages in their conversations"
ON public.messages FOR SELECT TO authenticated
USING (public.is_conversation_member(auth.uid(), conversation_id));

CREATE POLICY "Users can send messages to their conversations"
ON public.messages FOR INSERT TO authenticated
WITH CHECK (auth.uid() = sender_id AND public.is_conversation_member(auth.uid(), conversation_id));

CREATE POLICY "Users can update messages in their conversations"
ON public.messages FOR UPDATE TO authenticated
USING (public.is_conversation_member(auth.uid(), conversation_id));
