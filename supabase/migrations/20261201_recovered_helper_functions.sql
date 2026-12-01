
-- Recovered helper functions from the live Journiq database

CREATE OR REPLACE FUNCTION public.expense_trip_id(p_expense_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT e.trip_id
    FROM public.expenses e
    WHERE e.expense_id = p_expense_id;
$function$;


CREATE OR REPLACE FUNCTION public.find_user_by_email(p_email text)
RETURNS TABLE(user_id uuid, full_name text, email text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT u.user_id, u.full_name, u.email
    FROM public.users u
    WHERE (SELECT auth.uid()) IS NOT NULL
      AND lower(u.email) = lower(trim(p_email))
      AND u.account_status = 'active'
    LIMIT 1;
$function$;
