
SELECT cron.schedule(
  'cleanup-storage-daily',
  '0 3 * * *',
  $job$
  DO $inner$
  DECLARE s record;
  BEGIN
    SELECT enabled, frequency INTO s FROM public.cleanup_settings WHERE id = 1;
    IF s.enabled AND s.frequency = 'daily' THEN
      PERFORM net.http_post(
        url := 'https://egkfflriekeksfvpfcmv.supabase.co/functions/v1/cleanup-storage',
        headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVna2ZmbHJpZWtla3NmdnBmY212Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQxNzU4NzcsImV4cCI6MjA4OTc1MTg3N30.o_e4GJgLC337NZwiM_A_kI5CFjidYHmkQ9kSPd4PWiY"}'::jsonb,
        body := '{"trigger":"scheduled"}'::jsonb
      );
    END IF;
  END $inner$;
  $job$
);

SELECT cron.schedule(
  'cleanup-storage-weekly',
  '0 3 * * 0',
  $job$
  DO $inner$
  DECLARE s record;
  BEGIN
    SELECT enabled, frequency INTO s FROM public.cleanup_settings WHERE id = 1;
    IF s.enabled AND s.frequency = 'weekly' THEN
      PERFORM net.http_post(
        url := 'https://egkfflriekeksfvpfcmv.supabase.co/functions/v1/cleanup-storage',
        headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVna2ZmbHJpZWtla3NmdnBmY212Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQxNzU4NzcsImV4cCI6MjA4OTc1MTg3N30.o_e4GJgLC337NZwiM_A_kI5CFjidYHmkQ9kSPd4PWiY"}'::jsonb,
        body := '{"trigger":"scheduled"}'::jsonb
      );
    END IF;
  END $inner$;
  $job$
);
