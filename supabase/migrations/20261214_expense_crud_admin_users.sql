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

NOTIFY pgrst, 'reload schema';
