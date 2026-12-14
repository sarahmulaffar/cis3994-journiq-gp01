-- =====================================================================
-- Journiq | Module 1: admin user management (suspend / deactivate / reactivate)
-- Run once in Supabase Studio -> SQL Editor. Safe to re-run.
-- Requires public.is_admin_user() from 20261129_diagram_alignment.sql.
-- =====================================================================

-- Only the account status can be changed by an admin through the API.
ALTER TABLE public.users
  ALTER COLUMN account_status SET DEFAULT 'active';

UPDATE public.users SET account_status = 'active' WHERE account_status IS NULL;

DROP POLICY IF EXISTS mod1_admin_users_update ON public.users;
CREATE POLICY mod1_admin_users_update ON public.users
  FOR UPDATE TO authenticated
  USING (public.is_admin_user())
  WITH CHECK (public.is_admin_user());

-- Admins may write audit rows that are not tied to a trip (user suspended, etc.)
DROP POLICY IF EXISTS mod1_admin_audit_insert ON public.audit_logs;
CREATE POLICY mod1_admin_audit_insert ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_user());

-- Admins can read all reports / flags / audit rows for the dashboard counters
DROP POLICY IF EXISTS mod1_admin_audit_select ON public.audit_logs;
CREATE POLICY mod1_admin_audit_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin_user());

NOTIFY pgrst, 'reload schema';
