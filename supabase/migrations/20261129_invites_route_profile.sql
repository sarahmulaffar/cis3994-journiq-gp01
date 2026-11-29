-- =====================================================================
-- Journiq  |  Invite links (JRQ-10), route stops (JRQ-11), profile update (JRQ-8)
-- Run in Supabase SQL Editor AFTER 20261125 and 20261126. Safe to re-run.
-- =====================================================================

-- ---------- 0. Allow users to create their OWN (non-admin) profile row ----------
-- (the trip-creation API upserts the profile; without this policy RLS blocks it)
DROP POLICY IF EXISTS m234_users_insert_self ON public.users;
CREATE POLICY m234_users_insert_self ON public.users FOR INSERT
  WITH CHECK (user_id = auth.uid() AND COALESCE(is_admin, FALSE) = FALSE
              AND COALESCE(account_status, 'active') = 'active');

-- ---------- A. Invite links ----------
CREATE TABLE IF NOT EXISTS public.trip_invites (
  invite_id  UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trip_id    UUID NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  token      TEXT NOT NULL UNIQUE,
  role       TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('editor','viewer')),
  created_by UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  max_uses   INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses       INTEGER NOT NULL DEFAULT 0,
  revoked    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trip_invites_trip ON public.trip_invites(trip_id);

ALTER TABLE public.trip_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS m29_invites_manage ON public.trip_invites;
CREATE POLICY m29_invites_manage ON public.trip_invites FOR ALL
  USING (public.is_trip_editor(trip_id)) WITH CHECK (public.is_trip_editor(trip_id));

-- Preview an invite (works for people who are not members yet)
CREATE OR REPLACE FUNCTION public.get_invite_preview(p_token TEXT)
RETURNS TABLE (trip_id UUID, title TEXT, destination TEXT, role TEXT,
               expires_at TIMESTAMPTZ, already_member BOOLEAN)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT t.trip_id, t.title, t.destination, i.role, i.expires_at,
         EXISTS (SELECT 1 FROM public.trip_members m
                 WHERE m.trip_id = t.trip_id AND m.user_id = auth.uid() AND m.left_at IS NULL)
  FROM public.trip_invites i
  JOIN public.trips t ON t.trip_id = i.trip_id
  WHERE auth.uid() IS NOT NULL
    AND i.token = p_token
    AND NOT i.revoked
    AND i.expires_at > NOW()
    AND (i.max_uses IS NULL OR i.uses < i.max_uses)
  LIMIT 1;
$$;

-- Join a trip through an invite link
CREATE OR REPLACE FUNCTION public.join_trip_by_invite(p_token TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  inv public.trip_invites;
  existing public.trip_members;
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO inv FROM public.trip_invites WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invite link is invalid or has expired';
  END IF;

  SELECT * INTO existing FROM public.trip_members WHERE trip_id = inv.trip_id AND user_id = v_uid;
  IF FOUND AND existing.left_at IS NULL THEN
    RETURN inv.trip_id;                       -- already a member: just open the trip, do not use up the link
  END IF;

  IF inv.revoked OR inv.expires_at <= NOW()
     OR (inv.max_uses IS NOT NULL AND inv.uses >= inv.max_uses) THEN
    RAISE EXCEPTION 'This invite link is invalid or has expired';
  END IF;

  IF FOUND THEN
    UPDATE public.trip_members
       SET left_at = NULL, role = inv.role, joined_at = NOW()
     WHERE membership_id = existing.membership_id;
  ELSE
    INSERT INTO public.trip_members (trip_id, user_id, role) VALUES (inv.trip_id, v_uid, inv.role);
  END IF;

  UPDATE public.trip_invites SET uses = uses + 1 WHERE invite_id = inv.invite_id;
  RETURN inv.trip_id;
END $$;

REVOKE ALL ON FUNCTION public.get_invite_preview(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.join_trip_by_invite(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_trip_by_invite(TEXT) TO authenticated;

-- ---------- B. Route stops (pins on the trip map) ----------
ALTER TABLE public.itinerary_events
  ADD COLUMN IF NOT EXISTS lat        DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS lng        DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS place_id   TEXT,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_itinerary_trip ON public.itinerary_events(trip_id);

ALTER TABLE public.itinerary_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS m29_itinerary_all ON public.itinerary_events;
CREATE POLICY m29_itinerary_all ON public.itinerary_events FOR ALL
  USING (public.is_trip_member(trip_id)) WITH CHECK (public.is_trip_member(trip_id));

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.itinerary_events;
EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- ---------- C. Profile update (only the name can be changed) ----------
CREATE OR REPLACE FUNCTION public.update_my_profile(p_full_name TEXT)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  UPDATE public.users SET full_name = p_full_name WHERE user_id = auth.uid() RETURNING * INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.update_my_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_profile(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
