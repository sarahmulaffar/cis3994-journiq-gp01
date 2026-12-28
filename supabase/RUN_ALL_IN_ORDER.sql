-- =====================================================================
-- Journiq | ALL migrations in the correct order (safe to re-run)
-- Paste this whole file into Supabase -> SQL Editor -> Run.
-- Requires 20261108_init_schema.sql to have been run already.
-- =====================================================================


-- ########## 20261125_modules_2_3_4.sql ##########
-- =====================================================================
-- Journiq  |  Modules 2 (Trip Mgmt + Maps), 3 (Tasks), 4 (Expenses)
-- Run once in Supabase Studio -> SQL Editor. Safe to re-run.
-- =====================================================================

-- ---------- A. Schema additions ----------
ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS dest_lat  DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS dest_lng  DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS place_id  TEXT;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS created_by  UUID REFERENCES public.trip_members(membership_id) ON DELETE SET NULL;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'other';

ALTER TABLE public.settlements
  ADD COLUMN IF NOT EXISTS settled_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_trip_members_user   ON public.trip_members(user_id);
CREATE INDEX IF NOT EXISTS idx_trip_members_trip   ON public.trip_members(trip_id);
CREATE INDEX IF NOT EXISTS idx_tasks_trip          ON public.tasks(trip_id);
CREATE INDEX IF NOT EXISTS idx_expenses_trip       ON public.expenses(trip_id);
CREATE INDEX IF NOT EXISTS idx_splits_expense      ON public.expense_splits(expense_id);
CREATE INDEX IF NOT EXISTS idx_settlements_trip    ON public.settlements(trip_id);

-- ---------- B. Helper functions (SECURITY DEFINER avoids RLS recursion) ----------
CREATE OR REPLACE FUNCTION public.is_trip_member(p_trip_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members
                 WHERE trip_id = p_trip_id AND user_id = auth.uid() AND left_at IS NULL);
$$;

CREATE OR REPLACE FUNCTION public.is_trip_editor(p_trip_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members
                 WHERE trip_id = p_trip_id AND user_id = auth.uid() AND left_at IS NULL
                   AND role IN ('owner','editor'));
$$;

CREATE OR REPLACE FUNCTION public.is_trip_owner(p_trip_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members
                 WHERE trip_id = p_trip_id AND user_id = auth.uid() AND left_at IS NULL
                   AND role = 'owner');
$$;

CREATE OR REPLACE FUNCTION public.shares_trip_with(p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trip_members me
    JOIN public.trip_members other ON other.trip_id = me.trip_id
    WHERE me.user_id = auth.uid() AND me.left_at IS NULL AND other.user_id = p_user_id);
$$;

CREATE OR REPLACE FUNCTION public.expense_trip_id(p_expense_id UUID)
RETURNS UUID LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT trip_id FROM public.expenses WHERE expense_id = p_expense_id;
$$;

-- Invite lookup (users can only see people they already share a trip with via RLS)
CREATE OR REPLACE FUNCTION public.find_user_by_email(p_email TEXT)
RETURNS TABLE (user_id UUID, full_name TEXT, email TEXT)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT u.user_id, u.full_name, u.email
  FROM public.users u
  WHERE auth.uid() IS NOT NULL
    AND lower(u.email) = lower(trim(p_email))
    AND u.account_status = 'active'
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.find_user_by_email(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_user_by_email(TEXT) TO authenticated;

-- ---------- C. Atomic expense + splits ----------
CREATE OR REPLACE FUNCTION public.create_expense_with_splits(
  p_trip_id UUID, p_payer_id UUID, p_amount NUMERIC, p_description TEXT,
  p_category TEXT, p_expense_date TIMESTAMPTZ, p_splits JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_id UUID; v_sum NUMERIC;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'You are not a member of this trip';
  END IF;
  SELECT COALESCE(SUM((s->>'share_amount')::NUMERIC), 0) INTO v_sum
    FROM jsonb_array_elements(p_splits) s;
  IF v_sum <> p_amount THEN
    RAISE EXCEPTION 'Split total (%) does not equal expense amount (%)', v_sum, p_amount;
  END IF;
  INSERT INTO public.expenses (trip_id, payer_id, amount, description, category, expense_date)
  VALUES (p_trip_id, p_payer_id, p_amount, p_description, p_category, COALESCE(p_expense_date, NOW()))
  RETURNING expense_id INTO v_id;
  INSERT INTO public.expense_splits (expense_id, member_id, share_amount)
  SELECT v_id, (s->>'member_id')::UUID, (s->>'share_amount')::NUMERIC
    FROM jsonb_array_elements(p_splits) s;
  RETURN v_id;
END $$;

-- ---------- D. Row Level Security ----------
-- NOTE: Section D1 (users/trips/trip_members) may overlap with policies your DBA
-- already created. Policies are OR-ed, so duplicates are harmless. If your own
-- policies on these tables work, you can delete D1 and keep D2.

-- D1. users / trips / trip_members
ALTER TABLE public.users        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS m234_users_select_self   ON public.users;
DROP POLICY IF EXISTS m234_users_select_shared ON public.users;
CREATE POLICY m234_users_select_self   ON public.users FOR SELECT USING (user_id = auth.uid());
CREATE POLICY m234_users_select_shared ON public.users FOR SELECT USING (public.shares_trip_with(user_id));
-- The backend creates a missing profile row on trip creation (upsert), so allow users to
-- insert ONLY their own non-admin profile.
DROP POLICY IF EXISTS m234_users_insert_self ON public.users;
CREATE POLICY m234_users_insert_self ON public.users FOR INSERT
  WITH CHECK (user_id = auth.uid() AND COALESCE(is_admin, FALSE) = FALSE
              AND COALESCE(account_status, 'active') = 'active');

DROP POLICY IF EXISTS m234_trips_select ON public.trips;
DROP POLICY IF EXISTS m234_trips_insert ON public.trips;
DROP POLICY IF EXISTS m234_trips_update ON public.trips;
DROP POLICY IF EXISTS m234_trips_delete ON public.trips;
CREATE POLICY m234_trips_select ON public.trips FOR SELECT USING (created_by = auth.uid() OR public.is_trip_member(trip_id));
CREATE POLICY m234_trips_insert ON public.trips FOR INSERT WITH CHECK (created_by = auth.uid());
CREATE POLICY m234_trips_update ON public.trips FOR UPDATE USING (public.is_trip_editor(trip_id));
CREATE POLICY m234_trips_delete ON public.trips FOR DELETE USING (public.is_trip_owner(trip_id) OR created_by = auth.uid());

DROP POLICY IF EXISTS m234_tm_select ON public.trip_members;
DROP POLICY IF EXISTS m234_tm_insert ON public.trip_members;
DROP POLICY IF EXISTS m234_tm_update ON public.trip_members;
CREATE POLICY m234_tm_select ON public.trip_members FOR SELECT
  USING (user_id = auth.uid() OR public.is_trip_member(trip_id));
CREATE POLICY m234_tm_insert ON public.trip_members FOR INSERT WITH CHECK (
  public.is_trip_editor(trip_id)
  OR (user_id = auth.uid() AND role = 'owner'
      AND EXISTS (SELECT 1 FROM public.trips t WHERE t.trip_id = trip_members.trip_id AND t.created_by = auth.uid())));
CREATE POLICY m234_tm_update ON public.trip_members FOR UPDATE USING (public.is_trip_editor(trip_id));

-- D2. tasks / expenses / expense_splits / settlements (members of the trip only)
ALTER TABLE public.tasks          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settlements    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS m234_tasks_all ON public.tasks;
CREATE POLICY m234_tasks_all ON public.tasks FOR ALL
  USING (public.is_trip_member(trip_id)) WITH CHECK (public.is_trip_member(trip_id));

DROP POLICY IF EXISTS m234_expenses_all ON public.expenses;
CREATE POLICY m234_expenses_all ON public.expenses FOR ALL
  USING (public.is_trip_member(trip_id)) WITH CHECK (public.is_trip_member(trip_id));

DROP POLICY IF EXISTS m234_splits_all ON public.expense_splits;
CREATE POLICY m234_splits_all ON public.expense_splits FOR ALL
  USING (public.is_trip_member(public.expense_trip_id(expense_id)))
  WITH CHECK (public.is_trip_member(public.expense_trip_id(expense_id)));

DROP POLICY IF EXISTS m234_settlements_all ON public.settlements;
CREATE POLICY m234_settlements_all ON public.settlements FOR ALL
  USING (public.is_trip_member(trip_id)) WITH CHECK (public.is_trip_member(trip_id));

-- ---------- E. Realtime (used by later modules) ----------
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks, public.expenses, public.settlements;
EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- Make the API pick up the new columns straight away
NOTIFY pgrst, 'reload schema';


-- ########## 20261126_auto_create_user_profile.sql ##########
-- Creates a public.users profile row automatically whenever someone signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.users (user_id, email, full_name)
  VALUES (NEW.id, NEW.email,
          COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)))
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Back-fill anyone who signed up before this trigger existed
INSERT INTO public.users (user_id, email, full_name)
SELECT u.id, u.email, COALESCE(NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1))
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.users p WHERE p.user_id = u.id);


-- ########## 20261129_invites_route_profile.sql ##########
-- =====================================================================
-- Journiq  |  Invite links (JRQ-10), route stops (JRQ-11), profile update (JRQ-8)
-- Run in Supabase SQL Editor AFTER 20261125 and 20261126. Safe to re-run.
-- =====================================================================

-- ---------- 0. Allow users to create their OWN (non-admin) profile row ----------
-- (the trip-creation API upserts the profile; without this policy RLS blocks it)
DROP POLICY IF EXISTS m234_users_insert_self ON public.users;
CREATE POLICY m234_users_insert_self ON public.users FOR INSERT
  WITH CHECK (user_id = auth.uid() AND COALESCE(is_admin, FALSE) = FALSE
              AND COALESCE(account_status, 'active') = 'active');

-- ---------- A. Invite links ----------
CREATE TABLE IF NOT EXISTS public.trip_invites (
  invite_id  UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trip_id    UUID NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  token      TEXT NOT NULL UNIQUE,
  role       TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('editor','viewer')),
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  max_uses   INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses       INTEGER NOT NULL DEFAULT 0,
  revoked    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trip_invites_trip ON public.trip_invites(trip_id);

ALTER TABLE public.trip_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS m29_invites_manage ON public.trip_invites;
CREATE POLICY m29_invites_manage ON public.trip_invites FOR ALL
  USING (public.is_trip_editor(trip_id)) WITH CHECK (public.is_trip_editor(trip_id));

-- Preview an invite (works for people who are not members yet)
CREATE OR REPLACE FUNCTION public.get_invite_preview(p_token TEXT)
RETURNS TABLE (trip_id UUID, title TEXT, destination TEXT, role TEXT,
               expires_at TIMESTAMPTZ, already_member BOOLEAN)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT t.trip_id, t.title, t.destination, i.role, i.expires_at,
         EXISTS (SELECT 1 FROM public.trip_members m
                 WHERE m.trip_id = t.trip_id AND m.user_id = auth.uid() AND m.left_at IS NULL)
  FROM public.trip_invites i
  JOIN public.trips t ON t.trip_id = i.trip_id
  WHERE auth.uid() IS NOT NULL
    AND i.token = p_token
    AND NOT i.revoked
    AND i.expires_at > NOW()
    AND (i.max_uses IS NULL OR i.uses < i.max_uses)
  LIMIT 1;
$$;

-- Join a trip through an invite link
CREATE OR REPLACE FUNCTION public.join_trip_by_invite(p_token TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  inv public.trip_invites;
  existing public.trip_members;
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO inv FROM public.trip_invites WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invite link is invalid or has expired';
  END IF;

  SELECT * INTO existing FROM public.trip_members WHERE trip_id = inv.trip_id AND user_id = v_uid;
  IF FOUND AND existing.left_at IS NULL THEN
    RETURN inv.trip_id;                       -- already a member: just open the trip, do not use up the link
  END IF;

  IF inv.revoked OR inv.expires_at <= NOW()
     OR (inv.max_uses IS NOT NULL AND inv.uses >= inv.max_uses) THEN
    RAISE EXCEPTION 'This invite link is invalid or has expired';
  END IF;

  IF FOUND THEN
    UPDATE public.trip_members
       SET left_at = NULL, role = inv.role, joined_at = NOW()
     WHERE membership_id = existing.membership_id;
  ELSE
    INSERT INTO public.trip_members (trip_id, user_id, role) VALUES (inv.trip_id, v_uid, inv.role);
  END IF;

  UPDATE public.trip_invites SET uses = uses + 1 WHERE invite_id = inv.invite_id;
  RETURN inv.trip_id;
END $$;

REVOKE ALL ON FUNCTION public.get_invite_preview(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.join_trip_by_invite(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_trip_by_invite(TEXT) TO authenticated;

-- ---------- B. Route stops (pins on the trip map) ----------
ALTER TABLE public.itinerary_events
  ADD COLUMN IF NOT EXISTS lat        DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS lng        DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS place_id   TEXT,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_itinerary_trip ON public.itinerary_events(trip_id);

ALTER TABLE public.itinerary_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS m29_itinerary_all ON public.itinerary_events;
CREATE POLICY m29_itinerary_all ON public.itinerary_events FOR ALL
  USING (public.is_trip_member(trip_id)) WITH CHECK (public.is_trip_member(trip_id));

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.itinerary_events;
EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- ---------- C. Profile update (only the name can be changed) ----------
CREATE OR REPLACE FUNCTION public.update_my_profile(p_full_name TEXT)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  UPDATE public.users SET full_name = p_full_name WHERE user_id = auth.uid() RETURNING * INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.update_my_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_profile(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';


-- ########## 20261129_diagram_alignment.sql ##########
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


-- ########## 20261130_fix_profile_and_create_trip.sql ##########
-- =====================================================================
-- Journiq | Fix "Unable to prepare the trip creator profile" + Create Trip screen
-- Run in Supabase SQL Editor AFTER 20261129_diagram_alignment.sql and
-- 20261129_invites_route_profile.sql. Safe to re-run.
-- =====================================================================

-- Make sure the username column exists (also added by 20261129_diagram_alignment.sql)
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_ci ON public.users (lower(username)) WHERE username IS NOT NULL;

-- ---------- 1. One-off clean-up of stale profile rows ----------
-- A profile row whose auth account was deleted still holds the email, so the
-- re-created account can never get a profile (duplicate email). Free the email
-- (data is kept, nothing is deleted) ...
UPDATE public.users u
SET email = 'stale_' || u.user_id || '_' || u.email, username = NULL
WHERE EXISTS (SELECT 1 FROM auth.users a2 WHERE lower(a2.email) = lower(u.email) AND a2.id <> u.user_id);

-- ... then create the missing profile for every account that has none
INSERT INTO public.users (user_id, email, full_name, username)
SELECT a.id, a.email,
       COALESCE(NULLIF(trim(a.raw_user_meta_data->>'full_name'), ''), split_part(a.email, '@', 1)),
       lower(regexp_replace(split_part(a.email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(a.id::text, 1, 6)
FROM auth.users a
WHERE NOT EXISTS (SELECT 1 FROM public.users p WHERE p.user_id = a.id)
ON CONFLICT DO NOTHING;

-- ---------- 2. ensure_my_profile(): used by POST /api/trips ----------
CREATE OR REPLACE FUNCTION public.ensure_my_profile(p_full_name TEXT DEFAULT NULL)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_meta JSONB;
  r public.users;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT a.email, a.raw_user_meta_data INTO v_email, v_meta FROM auth.users a WHERE a.id = v_uid;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Auth account not found'; END IF;

  SELECT * INTO r FROM public.users WHERE user_id = v_uid;
  IF FOUND THEN RETURN r; END IF;

  -- free the email if ANY other profile row holds it (an auth email is unique, so that row is stale)
  UPDATE public.users u
  SET email = 'stale_' || u.user_id || '_' || u.email, username = NULL
  WHERE lower(u.email) = lower(v_email) AND u.user_id <> v_uid;

  BEGIN
    INSERT INTO public.users (user_id, email, full_name, username)
    VALUES (
      v_uid, v_email,
      COALESCE(NULLIF(trim(p_full_name), ''), NULLIF(trim(v_meta->>'full_name'), ''), split_part(v_email, '@', 1)),
      lower(regexp_replace(split_part(v_email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(v_uid::text, 1, 6)
    )
    ON CONFLICT (user_id) DO NOTHING
    RETURNING * INTO r;
  EXCEPTION WHEN unique_violation THEN
    -- username clash: retry with a random suffix
    INSERT INTO public.users (user_id, email, full_name, username)
    VALUES (
      v_uid, v_email,
      COALESCE(NULLIF(trim(p_full_name), ''), NULLIF(trim(v_meta->>'full_name'), ''), split_part(v_email, '@', 1)),
      lower(regexp_replace(split_part(v_email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(md5(random()::text), 1, 8)
    )
    ON CONFLICT (user_id) DO NOTHING
    RETURNING * INTO r;
  END;

  IF r.user_id IS NULL THEN SELECT * INTO r FROM public.users WHERE user_id = v_uid; END IF;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.ensure_my_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_my_profile(TEXT) TO authenticated;

-- ---------- 2b. update_my_profile(): used by the My Profile page ----------
CREATE OR REPLACE FUNCTION public.update_my_profile(p_full_name TEXT)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  PERFORM public.ensure_my_profile(p_full_name);
  UPDATE public.users SET full_name = p_full_name WHERE user_id = auth.uid() RETURNING * INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.update_my_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_profile(TEXT) TO authenticated;

-- ---------- 3. Signup trigger: same protection for new sign-ups ----------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_username TEXT;
BEGIN
  v_username := NULLIF(lower(regexp_replace(trim(NEW.raw_user_meta_data->>'username'), '[^a-zA-Z0-9_]+', '', 'g')), '');
  IF v_username IS NULL OR EXISTS (SELECT 1 FROM public.users WHERE lower(username) = v_username AND user_id <> NEW.id) THEN
    v_username := lower(regexp_replace(split_part(NEW.email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(NEW.id::text, 1, 6);
  END IF;

  UPDATE public.users u
  SET email = 'stale_' || u.user_id || '_' || u.email, username = NULL
  WHERE lower(u.email) = lower(NEW.email) AND u.user_id <> NEW.id;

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

-- ---------- 4. Create Trip screen: cover image ----------
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS cover_image TEXT;

-- ---------- 5. Create Trip screen: trip documents ----------
CREATE OR REPLACE FUNCTION public.jq_trip_from_path(p_name TEXT)
RETURNS UUID LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN RETURN split_part(p_name, '/', 1)::uuid; EXCEPTION WHEN others THEN RETURN NULL; END $$;

CREATE OR REPLACE FUNCTION public.jq_is_trip_member(p_trip UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members m
                 WHERE m.trip_id = p_trip AND m.user_id = auth.uid() AND m.left_at IS NULL);
$$;

CREATE OR REPLACE FUNCTION public.jq_can_edit_trip(p_trip UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members m
                 WHERE m.trip_id = p_trip AND m.user_id = auth.uid() AND m.left_at IS NULL
                   AND m.role IN ('owner', 'editor'));
$$;
GRANT EXECUTE ON FUNCTION public.jq_trip_from_path(TEXT), public.jq_is_trip_member(UUID), public.jq_can_edit_trip(UUID) TO authenticated;

CREATE TABLE IF NOT EXISTS public.trip_documents (
  document_id  UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trip_id      UUID NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  uploaded_by  UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  file_name    TEXT NOT NULL,
  file_type    TEXT,
  file_size    INTEGER,
  storage_path TEXT NOT NULL,
  created_at   TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trip_documents_trip ON public.trip_documents (trip_id);
ALTER TABLE public.trip_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS jq_docs_select ON public.trip_documents;
DROP POLICY IF EXISTS jq_docs_insert ON public.trip_documents;
DROP POLICY IF EXISTS jq_docs_delete ON public.trip_documents;
CREATE POLICY jq_docs_select ON public.trip_documents FOR SELECT TO authenticated USING (public.jq_is_trip_member(trip_id));
CREATE POLICY jq_docs_insert ON public.trip_documents FOR INSERT TO authenticated
  WITH CHECK (public.jq_can_edit_trip(trip_id) AND uploaded_by = auth.uid());
CREATE POLICY jq_docs_delete ON public.trip_documents FOR DELETE TO authenticated USING (public.jq_can_edit_trip(trip_id));

-- Private storage bucket for the files themselves
INSERT INTO storage.buckets (id, name, public) VALUES ('trip-documents', 'trip-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS jq_docs_obj_select ON storage.objects;
DROP POLICY IF EXISTS jq_docs_obj_insert ON storage.objects;
DROP POLICY IF EXISTS jq_docs_obj_delete ON storage.objects;
CREATE POLICY jq_docs_obj_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'trip-documents' AND public.jq_is_trip_member(public.jq_trip_from_path(name)));
CREATE POLICY jq_docs_obj_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'trip-documents' AND public.jq_can_edit_trip(public.jq_trip_from_path(name)));
CREATE POLICY jq_docs_obj_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'trip-documents' AND public.jq_can_edit_trip(public.jq_trip_from_path(name)));





-- =====================================================================
-- 20261201_expense_function_fix.sql
-- =====================================================================
-- =====================================================================

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'other';

CREATE OR REPLACE FUNCTION public.is_trip_member(p_trip_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members
                 WHERE trip_id = p_trip_id AND user_id = auth.uid() AND left_at IS NULL);
$$;

-- Remove any old copy with a different signature, then create the current one
DROP FUNCTION IF EXISTS public.create_expense_with_splits(UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB);

CREATE OR REPLACE FUNCTION public.create_expense_with_splits(
  p_trip_id UUID, p_payer_id UUID, p_amount NUMERIC, p_description TEXT,
  p_category TEXT, p_expense_date TIMESTAMPTZ, p_splits JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_id UUID; v_sum NUMERIC;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'You are not a member of this trip';
  END IF;
  SELECT COALESCE(SUM((s->>'share_amount')::NUMERIC), 0) INTO v_sum
    FROM jsonb_array_elements(p_splits) s;
  IF v_sum <> p_amount THEN
    RAISE EXCEPTION 'Split total (%) does not equal expense amount (%)', v_sum, p_amount;
  END IF;
  INSERT INTO public.expenses (trip_id, payer_id, amount, description, category, expense_date)
  VALUES (p_trip_id, p_payer_id, p_amount, p_description, p_category, COALESCE(p_expense_date, NOW()))
  RETURNING expense_id INTO v_id;
  INSERT INTO public.expense_splits (expense_id, member_id, share_amount)
  SELECT v_id, (s->>'member_id')::UUID, (s->>'share_amount')::NUMERIC
    FROM jsonb_array_elements(p_splits) s;
  RETURN v_id;
END $$;

GRANT EXECUTE ON FUNCTION public.create_expense_with_splits(UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB) TO authenticated;

-- Make the API pick the function up straight away
NOTIFY pgrst, 'reload schema';


-- =====================================================================
-- 20261201_admin_user_management.sql
-- =====================================================================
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

-- Run this whole file once in Supabase > SQL Editor (safe to re-run).
-- Group chat
CREATE TABLE IF NOT EXISTS public.trip_messages (
  message_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trip_id UUID NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.trip_messages ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.jq_is_trip_member(p_trip UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members m
    WHERE m.trip_id = p_trip AND m.user_id = auth.uid() AND m.left_at IS NULL);
$$;
DROP POLICY IF EXISTS jq_msg_select ON public.trip_messages;
DROP POLICY IF EXISTS jq_msg_insert ON public.trip_messages;
CREATE POLICY jq_msg_select ON public.trip_messages FOR SELECT TO authenticated
  USING (public.jq_is_trip_member(trip_id));
CREATE POLICY jq_msg_insert ON public.trip_messages FOR INSERT TO authenticated
  WITH CHECK (public.jq_is_trip_member(trip_id) AND sender_id = auth.uid());
-- Admins may read chat of reported trips only
DO $$ BEGIN
  IF to_regclass('public.trip_reports') IS NOT NULL AND to_regprocedure('public.is_admin_user()') IS NOT NULL THEN
    DROP POLICY IF EXISTS jq_msg_admin ON public.trip_messages;
    CREATE POLICY jq_msg_admin ON public.trip_messages FOR SELECT TO authenticated
      USING (public.is_admin_user() AND EXISTS
        (SELECT 1 FROM public.trip_reports r WHERE r.trip_id = trip_messages.trip_id));
  END IF;
END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_messages;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Profile picture and favourite memories (private to each user)
CREATE TABLE IF NOT EXISTS public.profile_photos (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  photo TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS public.memories (
  memory_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT,
  photo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.profile_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS jq_photo_own ON public.profile_photos;
DROP POLICY IF EXISTS jq_memory_own ON public.memories;
CREATE POLICY jq_photo_own ON public.profile_photos FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY jq_memory_own ON public.memories FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_messages, public.profile_photos, public.memories TO authenticated;
NOTIFY pgrst, 'reload schema';

-- ########## 20261214_expense_crud_admin_users.sql ##########
-- Atomic expense updates and authenticated admin user management.

CREATE OR REPLACE FUNCTION public.create_expense_with_splits(
  p_trip_id UUID,
  p_payer_id UUID,
  p_amount NUMERIC,
  p_description TEXT,
  p_category TEXT,
  p_expense_date TIMESTAMPTZ,
  p_splits JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_split_total NUMERIC;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'You are not an active member of this trip';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'Amount must be positive and have at most two decimal places';
  END IF;

  IF p_description IS NULL OR length(trim(p_description)) = 0 OR length(trim(p_description)) > 200 THEN
    RAISE EXCEPTION 'Expense description must contain 1 to 200 characters';
  END IF;

  IF p_category IS NULL OR p_category NOT IN ('food', 'transport', 'accommodation', 'activities', 'shopping', 'other') THEN
    RAISE EXCEPTION 'Invalid expense category';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.trip_members
      WHERE membership_id = p_payer_id
        AND trip_id = p_trip_id
        AND left_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Payer must be an active member of this trip';
  END IF;

  IF jsonb_typeof(p_splits) <> 'array' OR jsonb_array_length(p_splits) = 0 THEN
    RAISE EXCEPTION 'At least one member must share the expense';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(p_splits) AS split
      WHERE NOT EXISTS (
        SELECT 1
          FROM public.trip_members
          WHERE membership_id = (split->>'member_id')::UUID
            AND trip_id = p_trip_id
            AND left_at IS NULL
      )
  ) THEN
    RAISE EXCEPTION 'Everyone sharing the expense must be an active member of this trip';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(p_splits) AS split
      WHERE (split->>'share_amount')::NUMERIC < 0
         OR (split->>'share_amount')::NUMERIC <> round((split->>'share_amount')::NUMERIC, 2)
  ) THEN
    RAISE EXCEPTION 'Split amounts must be non-negative with at most two decimal places';
  END IF;

  SELECT COALESCE(SUM((split->>'share_amount')::NUMERIC), 0)
    INTO v_split_total
    FROM jsonb_array_elements(p_splits) AS split;

  IF v_split_total <> p_amount THEN
    RAISE EXCEPTION 'Split total (%) does not equal expense amount (%)', v_split_total, p_amount;
  END IF;

  INSERT INTO public.expenses (trip_id, payer_id, amount, description, category, expense_date)
    VALUES (p_trip_id, p_payer_id, p_amount, trim(p_description), p_category, COALESCE(p_expense_date, NOW()))
    RETURNING expense_id INTO v_id;

  INSERT INTO public.expense_splits (expense_id, member_id, share_amount)
    SELECT v_id, (split->>'member_id')::UUID, (split->>'share_amount')::NUMERIC
      FROM jsonb_array_elements(p_splits) AS split;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_expense_with_splits(
  UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_expense_with_splits(
  UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB
) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_expense_with_splits(
  p_expense_id UUID,
  p_trip_id UUID,
  p_payer_id UUID,
  p_amount NUMERIC,
  p_description TEXT,
  p_category TEXT,
  p_expense_date TIMESTAMPTZ,
  p_splits JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_membership_id UUID;
  v_role TEXT;
  v_existing_payer_id UUID;
  v_split_total NUMERIC;
BEGIN
  SELECT membership_id, role
    INTO v_membership_id, v_role
    FROM public.trip_members
    WHERE trip_id = p_trip_id
      AND user_id = auth.uid()
      AND left_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You are not an active member of this trip';
  END IF;

  SELECT payer_id
    INTO v_existing_payer_id
    FROM public.expenses
    WHERE expense_id = p_expense_id
      AND trip_id = p_trip_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'Amount must be positive and have at most two decimal places';
  END IF;

  IF p_description IS NULL OR length(trim(p_description)) = 0 OR length(trim(p_description)) > 200 THEN
    RAISE EXCEPTION 'Expense description must contain 1 to 200 characters';
  END IF;

  IF p_category IS NULL OR p_category NOT IN ('food', 'transport', 'accommodation', 'activities', 'shopping', 'other') THEN
    RAISE EXCEPTION 'Invalid expense category';
  END IF;

  IF v_role NOT IN ('owner', 'editor') AND v_existing_payer_id IS DISTINCT FROM v_membership_id THEN
    RAISE EXCEPTION 'Only owners, editors or the person who paid can update this expense';
  END IF;

  IF p_payer_id IS DISTINCT FROM v_existing_payer_id AND NOT EXISTS (
    SELECT 1
      FROM public.trip_members
      WHERE membership_id = p_payer_id
        AND trip_id = p_trip_id
        AND left_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Payer must be an active member of this trip';
  END IF;

  IF p_amount <= 0 OR jsonb_typeof(p_splits) <> 'array' OR jsonb_array_length(p_splits) = 0 THEN
    RAISE EXCEPTION 'A positive amount and at least one split are required';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(p_splits) AS split
      WHERE NOT EXISTS (
        SELECT 1
          FROM public.trip_members
          WHERE membership_id = (split->>'member_id')::UUID
            AND trip_id = p_trip_id
            AND left_at IS NULL
      ) AND NOT EXISTS (
        SELECT 1
          FROM public.expense_splits
          WHERE expense_id = p_expense_id
            AND member_id = (split->>'member_id')::UUID
      )
  ) THEN
    RAISE EXCEPTION 'Everyone sharing the expense must be an active member of this trip';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(p_splits) AS split
      WHERE (split->>'share_amount')::NUMERIC < 0
         OR (split->>'share_amount')::NUMERIC <> round((split->>'share_amount')::NUMERIC, 2)
  ) THEN
    RAISE EXCEPTION 'Split amounts must be non-negative with at most two decimal places';
  END IF;

  SELECT COALESCE(SUM((split->>'share_amount')::NUMERIC), 0)
    INTO v_split_total
    FROM jsonb_array_elements(p_splits) AS split;

  IF v_split_total <> p_amount THEN
    RAISE EXCEPTION 'Split total (%) does not equal expense amount (%)', v_split_total, p_amount;
  END IF;

  UPDATE public.expenses
    SET payer_id = p_payer_id,
        amount = p_amount,
        description = p_description,
        category = p_category,
        expense_date = p_expense_date
    WHERE expense_id = p_expense_id
      AND trip_id = p_trip_id;

  DELETE FROM public.expense_splits WHERE expense_id = p_expense_id;
  INSERT INTO public.expense_splits (expense_id, member_id, share_amount)
    SELECT p_expense_id, (split->>'member_id')::UUID, (split->>'share_amount')::NUMERIC
      FROM jsonb_array_elements(p_splits) AS split;

  RETURN p_expense_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_expense_with_splits(
  UUID, UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_expense_with_splits(
  UUID, UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB
) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_user(
  p_user_id UUID,
  p_is_admin BOOLEAN,
  p_account_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.users%ROWTYPE;
  v_target public.users%ROWTYPE;
  v_is_admin BOOLEAN;
  v_account_status TEXT;
  v_active_admin_count INTEGER;
BEGIN
  SELECT *
    INTO v_actor
    FROM public.users
    WHERE user_id = auth.uid();

  IF NOT FOUND OR NOT COALESCE(v_actor.is_admin, FALSE) OR COALESCE(v_actor.account_status, '') <> 'active' THEN
    RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
  END IF;

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot change your own administrator account';
  END IF;

  IF p_is_admin IS NULL AND p_account_status IS NULL THEN
    RAISE EXCEPTION 'At least one user property must be provided';
  END IF;

  IF p_account_status IS NOT NULL AND p_account_status NOT IN ('active', 'suspended', 'deactivated') THEN
    RAISE EXCEPTION 'Invalid account status';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('admin_update_user'));

  SELECT *
    INTO v_target
    FROM public.users
    WHERE user_id = p_user_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  v_is_admin := COALESCE(p_is_admin, v_target.is_admin, FALSE);
  v_account_status := COALESCE(p_account_status, v_target.account_status, 'active');

  IF COALESCE(v_target.is_admin, FALSE)
      AND COALESCE(v_target.account_status, 'active') = 'active'
      AND (NOT v_is_admin OR v_account_status <> 'active') THEN
    SELECT COUNT(*)
      INTO v_active_admin_count
      FROM public.users
      WHERE is_admin = TRUE
        AND COALESCE(account_status, 'active') = 'active';

    IF v_active_admin_count <= 1 THEN
      RAISE EXCEPTION 'The last active administrator cannot be demoted, suspended or deactivated';
    END IF;
  END IF;

  UPDATE public.users
    SET is_admin = v_is_admin,
        account_status = v_account_status
    WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_user(UUID, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_user(UUID, BOOLEAN, TEXT) TO authenticated;


-- Run once in Supabase > SQL Editor (safe to re-run). Modules 7, 8 and 9.
ALTER TABLE public.trip_documents ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'document';

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  notify_expenses BOOLEAN NOT NULL DEFAULT TRUE,
  notify_tasks BOOLEAN NOT NULL DEFAULT TRUE,
  notify_documents BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS public.notifications (
  notification_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications (user_id, created_at DESC);
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS jq_settings_own ON public.user_settings;
DROP POLICY IF EXISTS jq_notif_select ON public.notifications;
DROP POLICY IF EXISTS jq_notif_update ON public.notifications;
CREATE POLICY jq_settings_own ON public.user_settings FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY jq_notif_select ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY jq_notif_update ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Tells every other trip member, unless they switched that type off in Settings
CREATE OR REPLACE FUNCTION public.jq_notify_trip(p_trip UUID, p_type TEXT, p_msg TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications (user_id, trip_id, type, message)
  SELECT m.user_id, p_trip, p_type, p_msg
  FROM public.trip_members m LEFT JOIN public.user_settings s ON s.user_id = m.user_id
  WHERE m.trip_id = p_trip AND m.left_at IS NULL AND m.user_id IS DISTINCT FROM auth.uid()
    AND CASE p_type WHEN 'expense' THEN COALESCE(s.notify_expenses, TRUE)
                    WHEN 'task' THEN COALESCE(s.notify_tasks, TRUE)
                    ELSE COALESCE(s.notify_documents, TRUE) END;
$$;
CREATE OR REPLACE FUNCTION public.jq_trg_expense() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.jq_notify_trip(NEW.trip_id, 'expense', 'New expense: ' || COALESCE(NEW.description, 'Expense') || ' (LKR ' || NEW.amount || ')'); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.jq_trg_task() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.jq_notify_trip(NEW.trip_id, 'task', 'New task: ' || NEW.title); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.jq_trg_document() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.jq_notify_trip(NEW.trip_id, 'document',
  CASE WHEN NEW.kind = 'media' THEN 'New photo or video: ' ELSE 'New document: ' END || NEW.file_name); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS jq_notify_expense ON public.expenses;
DROP TRIGGER IF EXISTS jq_notify_task ON public.tasks;
DROP TRIGGER IF EXISTS jq_notify_document ON public.trip_documents;
CREATE TRIGGER jq_notify_expense AFTER INSERT ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.jq_trg_expense();
CREATE TRIGGER jq_notify_task AFTER INSERT ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.jq_trg_task();
CREATE TRIGGER jq_notify_document AFTER INSERT ON public.trip_documents FOR EACH ROW EXECUTE FUNCTION public.jq_trg_document();
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_settings TO authenticated;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
NOTIFY pgrst, 'reload schema';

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
