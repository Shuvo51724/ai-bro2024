-- Snapshots table for tracking DB table sizes over time
CREATE TABLE public.db_size_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name text NOT NULL,
  total_bytes bigint NOT NULL DEFAULT 0,
  index_bytes bigint NOT NULL DEFAULT 0,
  row_estimate bigint NOT NULL DEFAULT 0,
  captured_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_db_size_snapshots_captured_at ON public.db_size_snapshots(captured_at DESC);
CREATE INDEX idx_db_size_snapshots_table_time ON public.db_size_snapshots(table_name, captured_at DESC);

ALTER TABLE public.db_size_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view snapshots"
ON public.db_size_snapshots FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role));

-- Live DB health function (admin-only)
CREATE OR REPLACE FUNCTION public.get_db_health()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  result jsonb;
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid, 'admin'::app_role) THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  SELECT jsonb_build_object(
    'database_bytes', (SELECT pg_database_size(current_database())),
    'captured_at', now(),
    'tables', COALESCE((
      SELECT jsonb_agg(t ORDER BY (t->>'total_bytes')::bigint DESC)
      FROM (
        SELECT jsonb_build_object(
          'table_name', c.relname,
          'total_bytes', pg_total_relation_size(c.oid),
          'index_bytes', pg_indexes_size(c.oid),
          'row_estimate', COALESCE(s.n_live_tup, 0)
        ) AS t
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_stat_user_tables s
          ON s.schemaname = n.nspname AND s.relname = c.relname
        WHERE n.nspname = 'public' AND c.relkind = 'r'
      ) sub
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$$;

-- Function to capture a snapshot (called by edge function with service role)
CREATE OR REPLACE FUNCTION public.capture_db_snapshot()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inserted_count integer;
BEGIN
  WITH ins AS (
    INSERT INTO public.db_size_snapshots (table_name, total_bytes, index_bytes, row_estimate)
    SELECT
      c.relname,
      pg_total_relation_size(c.oid),
      pg_indexes_size(c.oid),
      COALESCE(s.n_live_tup, 0)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_stat_user_tables s
      ON s.schemaname = n.nspname AND s.relname = c.relname
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    RETURNING 1
  )
  SELECT COUNT(*) INTO inserted_count FROM ins;

  -- Keep only last 60 days of snapshots
  DELETE FROM public.db_size_snapshots WHERE captured_at < now() - interval '60 days';

  RETURN inserted_count;
END;
$$;