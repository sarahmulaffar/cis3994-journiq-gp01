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
