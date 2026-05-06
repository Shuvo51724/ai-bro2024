update storage.buckets
set
  file_size_limit = 209715200,
  allowed_mime_types = array[
    'image/jpeg','image/png','image/webp','image/gif',
    'video/mp4','video/webm','video/quicktime','video/3gpp','video/3gpp2',
    'video/x-matroska','video/x-msvideo','video/avi','video/mpeg','video/ogg','video/x-m4v',
    'audio/webm','audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/x-m4a','audio/aac',
    'application/pdf'
  ]
where id = 'message-attachments';