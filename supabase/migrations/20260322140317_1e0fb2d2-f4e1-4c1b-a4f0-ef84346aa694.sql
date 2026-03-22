
-- Add banned status to profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_banned boolean DEFAULT false;

-- Add chat PIN to profiles (for locking hidden chats)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS chat_pin text DEFAULT null;

-- Add hidden/locked to conversation_participants
ALTER TABLE public.conversation_participants ADD COLUMN IF NOT EXISTS is_hidden boolean DEFAULT false;
ALTER TABLE public.conversation_participants ADD COLUMN IF NOT EXISTS is_locked boolean DEFAULT false;

-- Allow users to update their own participation (for hide/lock)
CREATE POLICY "Users can update their own participations"
ON public.conversation_participants
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Function to sync relationship both ways
CREATE OR REPLACE FUNCTION public.sync_relationship()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Mirror the relationship to the other side
  INSERT INTO public.contacts (user_id, contact_id, relationship)
  VALUES (NEW.contact_id, NEW.user_id, NEW.relationship)
  ON CONFLICT (user_id, contact_id)
  DO UPDATE SET relationship = NEW.relationship, updated_at = now();
  RETURN NEW;
END;
$$;

-- Trigger for two-way sync
DROP TRIGGER IF EXISTS sync_relationship_trigger ON public.contacts;
CREATE TRIGGER sync_relationship_trigger
AFTER INSERT OR UPDATE ON public.contacts
FOR EACH ROW
EXECUTE FUNCTION public.sync_relationship();

-- Admin policies: admins can update any profile (for banning, etc.)
CREATE POLICY "Admins can update any profile"
ON public.profiles
FOR UPDATE
TO authenticated
USING (has_role(auth.uid(), 'admin'))
WITH CHECK (has_role(auth.uid(), 'admin'));

-- Admins can view all messages for moderation
CREATE POLICY "Admins can view all messages"
ON public.messages
FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'admin'));
