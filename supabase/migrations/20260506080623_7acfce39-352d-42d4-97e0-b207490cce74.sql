
ALTER TABLE public.cleanup_runs
  ADD COLUMN IF NOT EXISTS page_visits_deleted integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS user_sessions_deleted integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS notifications_deleted integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cleanup_runs_deleted integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS orphan_story_views_deleted integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.cleanup_old_rows()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_page_visits int := 0;
  v_user_sessions int := 0;
  v_notifications int := 0;
  v_cleanup_runs int := 0;
  v_story_views int := 0;
  uid uuid := auth.uid();
BEGIN
  -- Allow either an admin caller OR service role (no auth.uid())
  IF uid IS NOT NULL AND NOT public.has_role(uid, 'admin'::app_role) THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  WITH d AS (
    DELETE FROM public.page_visits WHERE visited_at < now() - interval '30 days' RETURNING 1
  ) SELECT count(*) INTO v_page_visits FROM d;

  WITH d AS (
    DELETE FROM public.user_sessions WHERE last_active < now() - interval '90 days' RETURNING 1
  ) SELECT count(*) INTO v_user_sessions FROM d;

  WITH d AS (
    DELETE FROM public.notifications
    WHERE read = true AND created_at < now() - interval '30 days'
    RETURNING 1
  ) SELECT count(*) INTO v_notifications FROM d;

  WITH ranked AS (
    SELECT id, row_number() OVER (ORDER BY started_at DESC) AS rn FROM public.cleanup_runs
  ),
  d AS (
    DELETE FROM public.cleanup_runs WHERE id IN (SELECT id FROM ranked WHERE rn > 100) RETURNING 1
  ) SELECT count(*) INTO v_cleanup_runs FROM d;

  WITH d AS (
    DELETE FROM public.story_views sv
    WHERE NOT EXISTS (SELECT 1 FROM public.stories s WHERE s.id = sv.story_id)
    RETURNING 1
  ) SELECT count(*) INTO v_story_views FROM d;

  RETURN jsonb_build_object(
    'page_visits', v_page_visits,
    'user_sessions', v_user_sessions,
    'notifications', v_notifications,
    'cleanup_runs', v_cleanup_runs,
    'orphan_story_views', v_story_views
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_old_rows() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_old_rows() TO authenticated, service_role;
