
-- Journiq: Admin usage statistics function
-- Created: 2026-12-27
-- Returns usage totals, daily activity and audit action counts.

CREATE OR REPLACE FUNCTION public.jq_admin_usage()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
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
    WHERE sender_id IS NOT NULL

    UNION ALL

    SELECT uploaded_by, created_at
    FROM public.trip_documents
    WHERE uploaded_by IS NOT NULL
  ),
  days AS (
    SELECT d::date AS day
    FROM generate_series(
      CURRENT_DATE - 13,
      CURRENT_DATE,
      '1 day'
    ) AS d
  )
  SELECT jsonb_build_object(
    'totals', jsonb_build_object(
      'users', (SELECT count(*) FROM public.users),
      'trips', (SELECT count(*) FROM public.trips),
      'tasks', (SELECT count(*) FROM public.tasks),
      'expenses', (SELECT count(*) FROM public.expenses),
      'messages', (SELECT count(*) FROM public.trip_messages),

      'documents', (
        SELECT count(*)
        FROM public.trip_documents
        WHERE file_type IS NULL
           OR (
             file_type NOT LIKE 'image/%'
             AND file_type NOT LIKE 'video/%'
             AND file_type NOT LIKE 'audio/%'
           )
      ),

      'media', (
        SELECT count(*)
        FROM public.trip_documents
        WHERE file_type LIKE 'image/%'
           OR file_type LIKE 'video/%'
           OR file_type LIKE 'audio/%'
      ),

      'storage_bytes', (
        SELECT COALESCE(sum(file_size), 0)
        FROM public.trip_documents
      ),

      'active_7d', (
        SELECT count(DISTINCT uid)
        FROM actors
        WHERE created_at > now() - interval '7 days'
      ),

      'active_30d', (
        SELECT count(DISTINCT uid)
        FROM actors
        WHERE created_at > now() - interval '30 days'
      )
    ),

    'daily', (
      SELECT jsonb_agg(
        jsonb_build_object(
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
        SELECT jsonb_agg(
          jsonb_build_object(
            'action', action,
            'count', n
          )
          ORDER BY n DESC
        )
        FROM (
          SELECT action, count(*) AS n
          FROM public.audit_logs
          WHERE created_at > now() - interval '30 days'
          GROUP BY action
          ORDER BY n DESC
          LIMIT 8
        ) a
      ),
      '[]'::jsonb
    )
  )
  INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.jq_admin_usage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jq_admin_usage() TO authenticated;

NOTIFY pgrst, 'reload schema';
