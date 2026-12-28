
BEGIN;

-- Allow an expense date to be cleared.
ALTER TABLE public.expenses
ALTER COLUMN expense_date DROP NOT NULL;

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
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_existing_payer UUID;
    v_split_total NUMERIC;
    v_split_count INTEGER;
    v_distinct_count INTEGER;
BEGIN
    -- Validate amount.
    IF p_amount IS NULL OR p_amount <= 0
       OR p_amount <> pg_catalog.round(p_amount, 2) THEN
        RAISE EXCEPTION 'Invalid expense amount';
    END IF;

    -- Validate splits.
    IF p_splits IS NULL
       OR pg_catalog.jsonb_typeof(p_splits) <> 'array'
       OR pg_catalog.jsonb_array_length(p_splits) = 0 THEN
        RAISE EXCEPTION 'At least one expense split is required';
    END IF;

    -- Lock the expense and verify its trip.
    SELECT e.payer_id
    INTO v_existing_payer
    FROM public.expenses e
    WHERE e.expense_id = p_expense_id
      AND e.trip_id = p_trip_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Expense not found in this trip';
    END IF;

    -- Caller must be an active trip member.
    IF NOT public.is_trip_member(p_trip_id) THEN
        RAISE EXCEPTION 'Active trip membership required';
    END IF;

    -- Owner/editor or existing active payer may update.
    IF NOT public.is_trip_editor(p_trip_id)
       AND NOT EXISTS (
           SELECT 1
           FROM public.trip_members tm
           WHERE tm.membership_id = v_existing_payer
             AND tm.user_id = (SELECT auth.uid())
             AND tm.left_at IS NULL
       ) THEN
        RAISE EXCEPTION 'You are not allowed to update this expense';
    END IF;

    -- Validate new payer.
    IF NOT public.is_active_trip_membership(p_trip_id, p_payer_id) THEN
        RAISE EXCEPTION 'Payer must be an active trip member';
    END IF;

    -- Validate JSON structure.
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_array_elements(p_splits) AS s(value)
        WHERE pg_catalog.jsonb_typeof(s.value) <> 'object'
           OR NOT (s.value ? 'member_id')
           OR NOT (s.value ? 'share_amount')
           OR pg_catalog.jsonb_typeof(s.value->'member_id') <> 'string'
           OR pg_catalog.jsonb_typeof(s.value->'share_amount') <> 'number'
    ) THEN
        RAISE EXCEPTION 'Invalid expense split structure';
    END IF;

    -- Validate active split members.
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_array_elements(p_splits) AS s(value)
        WHERE NOT public.is_active_trip_membership(
            p_trip_id,
            (s.value->>'member_id')::UUID
        )
    ) THEN
        RAISE EXCEPTION 'Every split member must be active in this trip';
    END IF;

    -- Validate split amounts.
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_array_elements(p_splits) AS s(value)
        WHERE (s.value->>'share_amount')::NUMERIC < 0
           OR (s.value->>'share_amount')::NUMERIC
              <> pg_catalog.round(
                  (s.value->>'share_amount')::NUMERIC, 2
              )
    ) THEN
        RAISE EXCEPTION 'Invalid split amount';
    END IF;

    -- Check for duplicate split members.
    SELECT
        COUNT(*),
        COUNT(DISTINCT s.value->>'member_id')
    INTO v_split_count, v_distinct_count
    FROM pg_catalog.jsonb_array_elements(p_splits) AS s(value);

    IF v_split_count <> v_distinct_count THEN
        RAISE EXCEPTION 'Duplicate split members are not allowed';
    END IF;

    -- Ensure split total equals expense amount.
    SELECT SUM((s.value->>'share_amount')::NUMERIC)
    INTO v_split_total
    FROM pg_catalog.jsonb_array_elements(p_splits) AS s(value);

    IF v_split_total <> p_amount THEN
        RAISE EXCEPTION 'Split amounts must equal the expense amount';
    END IF;

    -- Update the expense.
    UPDATE public.expenses
    SET
        payer_id = p_payer_id,
        amount = p_amount,
        description = p_description,
        category = COALESCE(p_category, 'other'),
        expense_date = p_expense_date
    WHERE expense_id = p_expense_id
      AND trip_id = p_trip_id;

    -- Replace existing splits.
    DELETE FROM public.expense_splits
    WHERE expense_id = p_expense_id;

    INSERT INTO public.expense_splits (
        expense_id,
        member_id,
        share_amount
    )
    SELECT
        p_expense_id,
        (s.value->>'member_id')::UUID,
        (s.value->>'share_amount')::NUMERIC
    FROM pg_catalog.jsonb_array_elements(p_splits) AS s(value);

    RETURN p_expense_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_expense_with_splits(
    UUID, UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.update_expense_with_splits(
    UUID, UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB
) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
