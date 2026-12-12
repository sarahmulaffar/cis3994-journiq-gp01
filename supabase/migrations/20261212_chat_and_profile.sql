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
