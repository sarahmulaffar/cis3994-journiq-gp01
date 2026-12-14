-- =====================================================================
-- Journiq | Fix: "Could not find the function public.create_expense_with_splits"
-- Run once in Supabase Studio -> SQL Editor. Safe to re-run.
-- Also makes sure the helper functions and the expenses.category column exist.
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
