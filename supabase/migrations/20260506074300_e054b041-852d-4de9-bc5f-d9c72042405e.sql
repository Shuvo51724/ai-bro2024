REVOKE EXECUTE ON FUNCTION public.get_db_health() FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.capture_db_snapshot() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_db_health() TO authenticated;