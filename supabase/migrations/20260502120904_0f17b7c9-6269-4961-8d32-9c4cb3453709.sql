-- Add view_once_image to message_type enum
ALTER TYPE public.message_type ADD VALUE IF NOT EXISTS 'view_once_image';

-- Add view-once tracking columns to messages
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS view_once_opened boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS view_once_opened_at timestamptz,
  ADD COLUMN IF NOT EXISTS view_once_expires_at timestamptz;