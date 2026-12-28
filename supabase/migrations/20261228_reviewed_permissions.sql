
-- Journiq: Record reviewed database permission changes
-- Applied and verified in Supabase on 2026-12-27.

BEGIN;

-- Remove anonymous TRUNCATE access from existing public tables.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon;

-- Prevent future tables created by postgres from granting
-- TRUNCATE access to anon by default.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
IN SCHEMA public
REVOKE TRUNCATE ON TABLES FROM anon;

-- Restrict execution of selected helper functions.
REVOKE EXECUTE ON FUNCTION public.handle_new_user()
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.jq_admin_usage()
FROM anon;

REVOKE EXECUTE ON FUNCTION public.find_user_by_username(text)
FROM anon;

REVOKE EXECUTE ON FUNCTION public.get_invite_preview(text)
FROM anon;

REVOKE EXECUTE ON FUNCTION public.join_trip_by_invite(text)
FROM anon;

REVOKE EXECUTE ON FUNCTION public.is_admin_user()
FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.jq_can_edit_trip(uuid)
FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.jq_is_trip_member(uuid)
FROM PUBLIC, anon;

-- Restrict anonymous execution of the expense function
-- that accepts a custom expense date.
REVOKE EXECUTE ON FUNCTION public.create_expense_with_splits(
    uuid, uuid, numeric, text, text, timestamptz, jsonb
)
FROM PUBLIC, anon;

COMMIT;
