
-- ============================================================
-- Journiq: Module 1 - Admin User Management
-- Purpose: Configure admin-only account status updates
-- ============================================================

-- Set the default account status for new users
ALTER TABLE public.users
    ALTER COLUMN account_status SET DEFAULT 'active';

-- Fix any existing users with a NULL account status
UPDATE public.users
SET account_status = 'active'
WHERE account_status IS NULL;

-- Restrict authenticated users to updating account_status only
BEGIN;

REVOKE UPDATE ON TABLE public.users
FROM authenticated;

GRANT UPDATE (account_status)
ON TABLE public.users
TO authenticated;

-- Allow only administrators to update account status
DROP POLICY IF EXISTS mod1_admin_users_update
ON public.users;

CREATE POLICY mod1_admin_users_update
ON public.users
FOR UPDATE
TO authenticated
USING (public.is_admin_user())
WITH CHECK (public.is_admin_user());

COMMIT;
