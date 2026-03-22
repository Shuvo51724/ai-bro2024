
-- Fix permissive INSERT policy on conversation_participants
DROP POLICY "Users can create conversation participations" ON public.conversation_participants;
CREATE POLICY "Users can create conversation participations" ON public.conversation_participants
  FOR INSERT TO authenticated WITH CHECK (
    auth.uid() IN (
      SELECT cp.user_id FROM public.conversation_participants cp WHERE cp.conversation_id = conversation_id
    ) OR NOT EXISTS (
      SELECT 1 FROM public.conversation_participants cp WHERE cp.conversation_id = conversation_id
    )
  );

-- Fix permissive INSERT policy on conversations
DROP POLICY "Authenticated users can create conversations" ON public.conversations;
CREATE POLICY "Authenticated users can create conversations" ON public.conversations
  FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
