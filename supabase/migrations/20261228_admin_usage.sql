-- Admin usage statistics: counts only, never message or file contents.
-- Run once in Supabase > SQL Editor (safe to re-run).
CREATE OR REPLACE FUNCTION public.jq_admin_usage() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public AS $$
DECLARE result JSONB;
BEGIN
  IF NOT public.is_admin_user() THEN RAISE EXCEPTION 'Administrator access is required.'; END IF;
  WITH actors AS (
    SELECT actor_user_id AS uid, created_at FROM audit_logs WHERE actor_user_id IS NOT NULL
    UNION ALL SELECT sender_id, created_at FROM trip_messages
    UNION ALL SELECT uploaded_by, created_at FROM trip_documents WHERE uploaded_by IS NOT NULL
  ), days AS (
    SELECT d::date AS day FROM generate_series(CURRENT_DATE - 13, CURRENT_DATE, '1 day') d
  )
  SELECT jsonb_build_object(
    'totals', jsonb_build_object(
      'users', (SELECT count(*) FROM users),
      'trips', (SELECT count(*) FROM trips),
      'tasks', (SELECT count(*) FROM tasks),
      'expenses', (SELECT count(*) FROM expenses),
      'messages', (SELECT count(*) FROM trip_messages),
      'documents', (SELECT count(*) FROM trip_documents WHERE kind = 'document'),
      'media', (SELECT count(*) FROM trip_documents WHERE kind = 'media'),
      'storage_bytes', (SELECT COALESCE(sum(file_size), 0) FROM trip_documents),
      'active_7d', (SELECT count(DISTINCT uid) FROM actors WHERE created_at > now() - interval '7 days'),
      'active_30d', (SELECT count(DISTINCT uid) FROM actors WHERE created_at > now() - interval '30 days')),
    'daily', (SELECT jsonb_agg(jsonb_build_object('day', day,
      'signups', (SELECT count(*) FROM users WHERE created_at::date = day),
      'trips', (SELECT count(*) FROM trips WHERE created_at::date = day),
      'messages', (SELECT count(*) FROM trip_messages WHERE created_at::date = day),
      'active', (SELECT count(DISTINCT uid) FROM actors WHERE created_at::date = day)) ORDER BY day) FROM days),
    'actions', COALESCE((SELECT jsonb_agg(jsonb_build_object('action', action, 'count', n) ORDER BY n DESC)
      FROM (SELECT action, count(*) AS n FROM audit_logs WHERE created_at > now() - interval '30 days'
            GROUP BY action ORDER BY n DESC LIMIT 8) a), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.jq_admin_usage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jq_admin_usage() TO authenticated;
NOTIFY pgrst, 'reload schema';
