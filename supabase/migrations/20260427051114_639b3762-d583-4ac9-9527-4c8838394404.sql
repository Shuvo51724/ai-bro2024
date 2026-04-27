-- Add 'audio' to the message_type enum
ALTER TYPE public.message_type ADD VALUE IF NOT EXISTS 'audio';

-- Extend allowed mime types on the message-attachments bucket to include audio
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'image/jpeg','image/png','image/webp','image/gif',
  'video/mp4','video/webm','video/quicktime',
  'audio/webm','audio/mpeg','audio/mp4','audio/ogg','audio/wav',
  'application/pdf'
]
WHERE id = 'message-attachments';