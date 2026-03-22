
-- Add group metadata columns to conversations
ALTER TABLE public.conversations 
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS avatar_url text;
