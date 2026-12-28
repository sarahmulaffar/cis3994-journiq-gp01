BEGIN;

CREATE OR REPLACE FUNCTION public.jq_admin_usage()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
DECLARE
  result JSONB;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Administrator access is required.';
  END IF;

  WITH actors AS (
    SELECT actor_user_id AS uid, created_at
    FROM public.audit_logs
    WHERE actor_user_id IS NOT NULL

    UNION ALL

    SELECT sender_id, created_at
    FROM public.trip_messages

    UNION ALL

    SELECT uploaded_by, created_at
    FROM public.trip_documents
    WHERE uploaded_by IS NOT NULL
  ),
  days AS (
    SELECT d::date AS day
    FROM pg_catalog.generate_series(
      CURRENT_DATE - 13,
      CURRENT_DATE,
      INTERVAL '1 day'
    ) AS g(d)
  )
  SELECT pg_catalog.jsonb_build_object(
    'totals',
    pg_catalog.jsonb_build_object(
      'users', (SELECT count(*) FROM public.users),
      'trips', (SELECT count(*) FROM public.trips),
      'tasks', (SELECT count(*) FROM public.tasks),
      'expenses', (SELECT count(*) FROM public.expenses),
      'messages', (SELECT count(*) FROM public.trip_messages),
      'documents', (
        SELECT count(*) FROM public.trip_documents
        WHERE kind = 'document'
      ),
      'media', (
        SELECT count(*) FROM public.trip_documents
        WHERE kind = 'media'
      ),
      'storage_bytes', (
        SELECT COALESCE(sum(file_size), 0)
        FROM public.trip_documents
      ),
      'active_7d', (
        SELECT count(DISTINCT uid)
        FROM actors
        WHERE created_at > pg_catalog.now() - INTERVAL '7 days'
      ),
      'active_30d', (
        SELECT count(DISTINCT uid)
        FROM actors
        WHERE created_at > pg_catalog.now() - INTERVAL '30 days'
      )
    ),
    'daily', (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'day', day,
          'signups', (
            SELECT count(*) FROM public.users
            WHERE created_at::date = day
          ),
          'trips', (
            SELECT count(*) FROM public.trips
            WHERE created_at::date = day
          ),
          'messages', (
            SELECT count(*) FROM public.trip_messages
            WHERE created_at::date = day
          ),
          'active', (
            SELECT count(DISTINCT uid)
            FROM actors
            WHERE created_at::date = day
          )
        )
        ORDER BY day
      )
      FROM days
    ),
    'actions', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'action', action,
            'count', n
          )
          ORDER BY n DESC
        )
        FROM (
          SELECT action, count(*) AS n
          FROM public.audit_logs
          WHERE created_at > pg_catalog.now() - INTERVAL '30 days'
          GROUP BY action
          ORDER BY n DESC
          LIMIT 8
        ) AS a
      ),
      '[]'::jsonb
    )
  )
  INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.jq_admin_usage()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.jq_admin_usage()
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;