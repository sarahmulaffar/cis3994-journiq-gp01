
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_update_user(
    p_user_id UUID,
    p_is_admin BOOLEAN,
    p_account_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id UUID;
    v_current_is_admin BOOLEAN;
    v_current_status TEXT;
    v_new_is_admin BOOLEAN;
    v_new_status TEXT;
    v_active_admin_count BIGINT;
BEGIN
    -- At least one property must be provided.
    IF p_is_admin IS NULL AND p_account_status IS NULL THEN
        RAISE EXCEPTION 'At least one user property must be provided';
    END IF;

    -- Validate account status.
    IF p_account_status IS NOT NULL
       AND p_account_status NOT IN ('active', 'suspended', 'deactivated') THEN
        RAISE EXCEPTION 'Invalid account status';
    END IF;

    -- Serialize all administrator account changes.
    PERFORM pg_catalog.pg_advisory_xact_lock(8247319201::BIGINT);

    -- Identify and authorize the current administrator.
    v_actor_id := auth.uid();

    IF NOT EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.user_id = v_actor_id
          AND u.is_admin IS TRUE
          AND u.account_status = 'active'
    ) THEN
        RAISE EXCEPTION 'Administrator access is required';
    END IF;

    -- Prevent administrators from changing their own account.
    IF p_user_id = v_actor_id THEN
        RAISE EXCEPTION 'You cannot change your own administrator account';
    END IF;

    -- Lock and retrieve the target user.
    SELECT u.is_admin, u.account_status
    INTO v_current_is_admin, v_current_status
    FROM public.users u
    WHERE u.user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User not found';
    END IF;

    -- Determine the resulting values.
    v_new_is_admin := COALESCE(p_is_admin, v_current_is_admin);
    v_new_status := COALESCE(p_account_status, v_current_status);

    -- Protect the last active administrator.
    IF v_current_is_admin IS TRUE
       AND v_current_status = 'active'
       AND (
           v_new_is_admin IS DISTINCT FROM TRUE
           OR v_new_status IS DISTINCT FROM 'active'
       ) THEN

        SELECT COUNT(*)
        INTO v_active_admin_count
        FROM public.users u
        WHERE u.is_admin IS TRUE
          AND u.account_status = 'active';

        IF v_active_admin_count <= 1 THEN
            RAISE EXCEPTION
                'The last active administrator cannot be demoted, suspended or deactivated';
        END IF;
    END IF;

    -- Apply only the properties supplied by the backend.
    UPDATE public.users
    SET
        is_admin = COALESCE(p_is_admin, is_admin),
        account_status = COALESCE(p_account_status, account_status)
    WHERE user_id = p_user_id;

END;
$$;

-- Restrict direct function execution.
REVOKE ALL ON FUNCTION public.admin_update_user(
    UUID, BOOLEAN, TEXT
) FROM PUBLIC, anon, authenticated;

-- Allow authenticated callers; function checks admin authorization internally.
GRANT EXECUTE ON FUNCTION public.admin_update_user(
    UUID, BOOLEAN, TEXT
) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
