
-- Drop broad SELECT policies on public buckets that enable listing.
-- Public bucket downloads continue to work without an RLS SELECT policy
-- because the bucket itself is marked public.
DROP POLICY IF EXISTS "Avatar images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Story media is publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Post media is publicly readable" ON storage.objects;

-- Revoke EXECUTE on all SECURITY DEFINER functions from anon and public.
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
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I.%I(%s) FROM anon, PUBLIC',
                   r.nspname, r.proname, r.args);
  END LOOP;
END $$;
