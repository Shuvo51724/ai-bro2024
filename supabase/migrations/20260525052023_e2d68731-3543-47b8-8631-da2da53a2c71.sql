-- Re-grant EXECUTE on all SECURITY DEFINER public functions to authenticated.
-- Previous migration revoked from PUBLIC which also stripped access for authenticated.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prosecdef AND n.nspname = 'public'
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO authenticated',
                   r.nspname, r.proname, r.args);
  END LOOP;
END $$;

-- Restore message-attachments bucket to public so existing image URLs render.
UPDATE storage.buckets SET public = true WHERE id = 'message-attachments';

-- Public read policy so files are accessible
DROP POLICY IF EXISTS "Public read message-attachments" ON storage.objects;
CREATE POLICY "Public read message-attachments"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'message-attachments');
