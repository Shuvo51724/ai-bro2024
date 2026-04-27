-- Make message-attachments bucket public so chat image/video URLs work
UPDATE storage.buckets
SET public = true,
    file_size_limit = 26214400, -- 25 MB
    allowed_mime_types = ARRAY[
      'image/png','image/jpeg','image/jpg','image/webp','image/gif','image/svg+xml',
      'video/mp4','video/webm','video/quicktime',
      'application/pdf','application/zip',
      'text/plain'
    ]
WHERE id = 'message-attachments';

-- Ensure bucket exists if it was somehow missing
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
SELECT 'message-attachments', 'message-attachments', true, 26214400,
       ARRAY['image/png','image/jpeg','image/jpg','image/webp','image/gif','image/svg+xml',
             'video/mp4','video/webm','video/quicktime',
             'application/pdf','application/zip','text/plain']
WHERE NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'message-attachments');

-- Replace existing policies with a clean public-read + per-user-write set
DROP POLICY IF EXISTS "Members can view message attachments" ON storage.objects;
DROP POLICY IF EXISTS "Users can upload message attachments" ON storage.objects;
DROP POLICY IF EXISTS "Users can update their message attachments" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete their message attachments" ON storage.objects;
DROP POLICY IF EXISTS "Public read message attachments" ON storage.objects;

CREATE POLICY "Public read message attachments"
ON storage.objects FOR SELECT
USING (bucket_id = 'message-attachments');

CREATE POLICY "Users can upload message attachments"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'message-attachments'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Users can update their message attachments"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'message-attachments'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Users can delete their message attachments"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'message-attachments'
  AND auth.uid()::text = (storage.foldername(name))[1]
);