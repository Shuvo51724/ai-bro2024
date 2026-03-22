-- Add reply_to column to messages for reply feature
ALTER TABLE public.messages ADD COLUMN reply_to uuid REFERENCES public.messages(id) ON DELETE SET NULL;

-- Add is_deleted column for unsend feature
ALTER TABLE public.messages ADD COLUMN is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.messages ADD COLUMN deleted_by uuid;

-- Create message_deletions table for "delete for me"
CREATE TABLE public.message_deletions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(message_id, user_id)
);

ALTER TABLE public.message_deletions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own deletions" ON public.message_deletions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Users can delete messages for themselves" ON public.message_deletions
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

-- Create message_seen_by table for granular seen tracking
CREATE TABLE public.message_seen_by (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(message_id, user_id)
);

ALTER TABLE public.message_seen_by ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view seen status" ON public.message_seen_by
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_id
        AND is_conversation_member(auth.uid(), m.conversation_id)
    )
  );

CREATE POLICY "Members can mark messages seen" ON public.message_seen_by
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Enable realtime for message_seen_by
ALTER PUBLICATION supabase_realtime ADD TABLE public.message_seen_by;

-- Allow members to delete (unsend) their own messages
CREATE POLICY "Users can unsend their own messages" ON public.messages
  FOR UPDATE TO authenticated
  USING (auth.uid() = sender_id)
  WITH CHECK (auth.uid() = sender_id);