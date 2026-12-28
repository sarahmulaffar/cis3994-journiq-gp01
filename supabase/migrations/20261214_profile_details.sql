-- Run once in Supabase > SQL Editor
CREATE TABLE IF NOT EXISTS public.profile_details (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone TEXT,
  location TEXT,
  preferences TEXT[] NOT NULL DEFAULT '{}'
);
ALTER TABLE public.profile_details ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS jq_details_own ON public.profile_details;
CREATE POLICY jq_details_own ON public.profile_details FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profile_details TO authenticated;
NOTIFY pgrst, 'reload schema';
