-- Journiq Modules 2-4: diagram-aligned extensions
-- Adds admin moderation/reporting, task audit logs, expense flags, and calendar sync requests.
-- Safe to run once in Supabase SQL Editor.

-- ---------- Admin helper ----------
CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public AS $$
  SELECT COALESCE((SELECT is_admin FROM public.users WHERE user_id = auth.uid()), FALSE);
$$;

-- ---------- Module 2: reports / activity ----------
CREATE TABLE IF NOT EXISTS public.trip_reports (
  report_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trip_id UUID NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','resolved','dismissed')),
  review_note TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  reviewed_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  log_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trip_id UUID REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------- Module 3: calendar sync requests ----------
CREATE TABLE IF NOT EXISTS public.calendar_sync_requests (
  request_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trip_id UUID NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'ics' CHECK (provider IN ('ics','google','outlook')),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','ready','completed','cancelled')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ---------- Module 4: flagged / disputed expenses ----------
CREATE TABLE IF NOT EXISTS public.expense_flags (
  flag_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  expense_id UUID NOT NULL REFERENCES public.expenses(expense_id) ON DELETE CASCADE,
  trip_id UUID NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewed','dismissed')),
  review_note TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  reviewed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_trip_reports_status ON public.trip_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trip_reports_trip ON public.trip_reports(trip_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_trip ON public.audit_logs(trip_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calendar_sync_trip ON public.calendar_sync_requests(trip_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expense_flags_status ON public.expense_flags(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expense_flags_trip ON public.expense_flags(trip_id);

-- ---------- RLS ----------
ALTER TABLE public.trip_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_sync_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS diagram_reports_member_insert ON public.trip_reports;
CREATE POLICY diagram_reports_member_insert ON public.trip_reports
  FOR INSERT TO authenticated
  WITH CHECK (public.is_trip_member(trip_id) AND reporter_id = auth.uid());

DROP POLICY IF EXISTS diagram_reports_member_select ON public.trip_reports;
CREATE POLICY diagram_reports_member_select ON public.trip_reports
  FOR SELECT TO authenticated
  USING (reporter_id = auth.uid() OR public.is_admin_user());

DROP POLICY IF EXISTS diagram_reports_admin_update ON public.trip_reports;
CREATE POLICY diagram_reports_admin_update ON public.trip_reports
  FOR UPDATE TO authenticated
  USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());

DROP POLICY IF EXISTS diagram_audit_member_select ON public.audit_logs;
CREATE POLICY diagram_audit_member_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin_user() OR public.is_trip_member(trip_id));

DROP POLICY IF EXISTS diagram_audit_member_insert ON public.audit_logs;
CREATE POLICY diagram_audit_member_insert ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_user() OR public.is_trip_member(trip_id));

DROP POLICY IF EXISTS diagram_calendar_member_all ON public.calendar_sync_requests;
CREATE POLICY diagram_calendar_member_all ON public.calendar_sync_requests
  FOR ALL TO authenticated
  USING (public.is_admin_user() OR public.is_trip_member(trip_id))
  WITH CHECK (public.is_admin_user() OR (public.is_trip_member(trip_id) AND requested_by = auth.uid()));

DROP POLICY IF EXISTS diagram_flags_member_insert ON public.expense_flags;
CREATE POLICY diagram_flags_member_insert ON public.expense_flags
  FOR INSERT TO authenticated
  WITH CHECK (public.is_trip_member(trip_id) AND reporter_id = auth.uid());

DROP POLICY IF EXISTS diagram_flags_member_select ON public.expense_flags;
CREATE POLICY diagram_flags_member_select ON public.expense_flags
  FOR SELECT TO authenticated
  USING (public.is_admin_user() OR reporter_id = auth.uid() OR public.is_trip_member(trip_id));

DROP POLICY IF EXISTS diagram_flags_admin_update ON public.expense_flags;
CREATE POLICY diagram_flags_admin_update ON public.expense_flags
  FOR UPDATE TO authenticated
  USING (public.is_admin_user()) WITH CHECK (public.is_admin_user());

-- Admins can inspect the application data needed for the Module 2/4 admin use cases.
DROP POLICY IF EXISTS diagram_admin_trips_select ON public.trips;
CREATE POLICY diagram_admin_trips_select ON public.trips FOR SELECT TO authenticated USING (public.is_admin_user());
DROP POLICY IF EXISTS diagram_admin_members_select ON public.trip_members;
CREATE POLICY diagram_admin_members_select ON public.trip_members FOR SELECT TO authenticated USING (public.is_admin_user());
DROP POLICY IF EXISTS diagram_admin_tasks_select ON public.tasks;
CREATE POLICY diagram_admin_tasks_select ON public.tasks FOR SELECT TO authenticated USING (public.is_admin_user());
DROP POLICY IF EXISTS diagram_admin_expenses_select ON public.expenses;
CREATE POLICY diagram_admin_expenses_select ON public.expenses FOR SELECT TO authenticated USING (public.is_admin_user());
DROP POLICY IF EXISTS diagram_admin_splits_select ON public.expense_splits;
CREATE POLICY diagram_admin_splits_select ON public.expense_splits FOR SELECT TO authenticated USING (public.is_admin_user());
DROP POLICY IF EXISTS diagram_admin_users_select ON public.users;
CREATE POLICY diagram_admin_users_select ON public.users FOR SELECT TO authenticated USING (public.is_admin_user() OR user_id = auth.uid() OR public.shares_trip_with(user_id));

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_reports, public.audit_logs, public.calendar_sync_requests, public.expense_flags;
EXCEPTION WHEN OTHERS THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';

-- ---------- Module 2: username-based member invitations ----------
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_ci ON public.users (lower(username)) WHERE username IS NOT NULL;

UPDATE public.users
SET username = lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(user_id::text, 1, 6)
WHERE username IS NULL;

CREATE OR REPLACE FUNCTION public.find_user_by_username(p_username TEXT)
RETURNS TABLE (user_id UUID, full_name TEXT, email TEXT, username TEXT)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT u.user_id, u.full_name, u.email, u.username
  FROM public.users u
  WHERE auth.uid() IS NOT NULL
    AND lower(u.username) = lower(trim(p_username))
    AND u.account_status = 'active'
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.find_user_by_username(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_user_by_username(TEXT) TO authenticated;

-- Keep the signup trigger in sync for newly registered accounts.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_username TEXT;
BEGIN
  v_username := NULLIF(lower(regexp_replace(trim(NEW.raw_user_meta_data->>'username'), '[^a-zA-Z0-9_]+', '', 'g')), '');
  IF v_username IS NULL THEN
    v_username := lower(regexp_replace(split_part(NEW.email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(NEW.id::text, 1, 6);
  END IF;

  INSERT INTO public.users (user_id, email, full_name, username)
  VALUES (NEW.id, NEW.email,
          COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
          v_username)
  ON CONFLICT (user_id) DO UPDATE SET username = COALESCE(public.users.username, EXCLUDED.username);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

NOTIFY pgrst, 'reload schema';
