
-- ============================================================
-- Journiq: Expense function update
-- Purpose: Support expense dates when creating expenses
-- ============================================================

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
SET search_path TO ''
AS $function$
DECLARE
    v_expense_id UUID;
    v_split_total NUMERIC(10,2);
    v_split_count INTEGER;
    v_distinct_count INTEGER;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0
       OR p_amount <> round(p_amount, 2) THEN
        RAISE EXCEPTION 'Expense amount must be positive with at most two decimal places';
    END IF;

    IF p_splits IS NULL
       OR jsonb_typeof(p_splits) <> 'array'
       OR jsonb_array_length(p_splits) = 0 THEN
        RAISE EXCEPTION 'At least one expense split is required';
    END IF;

    IF NOT public.is_trip_member(p_trip_id) THEN
        RAISE EXCEPTION 'You are not an active member of this trip';
    END IF;

    IF NOT public.is_active_trip_membership(p_trip_id, p_payer_id) THEN
        RAISE EXCEPTION 'Payer must be an active member of this trip';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_splits) AS s(value)
        WHERE NOT (s.value ? 'member_id')
           OR NOT (s.value ? 'share_amount')
           OR jsonb_typeof(s.value->'member_id') <> 'string'
           OR jsonb_typeof(s.value->'share_amount') <> 'number'
    ) THEN
        RAISE EXCEPTION 'Each split must contain a valid member_id and share_amount';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_splits) AS s(value)
        WHERE NOT public.is_active_trip_membership(
            p_trip_id,
            (s.value->>'member_id')::UUID
        )
    ) THEN
        RAISE EXCEPTION 'Every split member must be active in this trip';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_splits) AS s(value)
        WHERE (s.value->>'share_amount')::NUMERIC <= 0
           OR (s.value->>'share_amount')::NUMERIC
                <> round((s.value->>'share_amount')::NUMERIC, 2)
    ) THEN
        RAISE EXCEPTION 'Split amounts must be positive with at most two decimal places';
    END IF;

    SELECT
        COUNT(*),
        COUNT(DISTINCT s.value->>'member_id')
    INTO v_split_count, v_distinct_count
    FROM jsonb_array_elements(p_splits) AS s(value);

    IF v_split_count <> v_distinct_count THEN
        RAISE EXCEPTION 'Duplicate split members are not allowed';
    END IF;

    SELECT SUM((s.value->>'share_amount')::NUMERIC)
    INTO v_split_total
    FROM jsonb_array_elements(p_splits) AS s(value);

    IF v_split_total <> p_amount THEN
        RAISE EXCEPTION 'Split amounts must equal the expense amount';
    END IF;

    INSERT INTO public.expenses (
        trip_id,
        payer_id,
        amount,
        description,
        category,
        expense_date
    )
    VALUES (
        p_trip_id,
        p_payer_id,
        p_amount,
        p_description,
        COALESCE(p_category, 'other'),
        COALESCE(p_expense_date, NOW())
    )
    RETURNING expense_id INTO v_expense_id;

    INSERT INTO public.expense_splits (
        expense_id,
        member_id,
        share_amount
    )
    SELECT
        v_expense_id,
        (s.value->>'member_id')::UUID,
        (s.value->>'share_amount')::NUMERIC
    FROM jsonb_array_elements(p_splits) AS s(value);

    RETURN v_expense_id;
END;
$function$;

GRANT EXECUTE ON FUNCTION
public.create_expense_with_splits(
    UUID, UUID, NUMERIC, TEXT, TEXT, TIMESTAMPTZ, JSONB
)
TO authenticated;

NOTIFY pgrst, 'reload schema';
