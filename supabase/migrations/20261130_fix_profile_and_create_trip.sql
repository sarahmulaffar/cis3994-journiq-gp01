-- =====================================================================
-- Journiq | Fix "Unable to prepare the trip creator profile" + Create Trip screen
-- Run in Supabase SQL Editor AFTER 20261129_diagram_alignment.sql and
-- 20261129_invites_route_profile.sql. Safe to re-run.
-- =====================================================================

-- Make sure the username column exists (also added by 20261129_diagram_alignment.sql)
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_ci ON public.users (lower(username)) WHERE username IS NOT NULL;

-- ---------- 1. One-off clean-up of stale profile rows ----------
-- A profile row whose auth account was deleted still holds the email, so the
-- re-created account can never get a profile (duplicate email). Free the email
-- (data is kept, nothing is deleted) ...
UPDATE public.users u
SET email = 'stale_' || u.user_id || '_' || u.email, username = NULL
WHERE EXISTS (SELECT 1 FROM auth.users a2 WHERE lower(a2.email) = lower(u.email) AND a2.id <> u.user_id);

-- ... then create the missing profile for every account that has none
INSERT INTO public.users (user_id, email, full_name, username)
SELECT a.id, a.email,
       COALESCE(NULLIF(trim(a.raw_user_meta_data->>'full_name'), ''), split_part(a.email, '@', 1)),
       lower(regexp_replace(split_part(a.email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(a.id::text, 1, 6)
FROM auth.users a
WHERE NOT EXISTS (SELECT 1 FROM public.users p WHERE p.user_id = a.id)
ON CONFLICT DO NOTHING;

-- ---------- 2. ensure_my_profile(): used by POST /api/trips ----------
CREATE OR REPLACE FUNCTION public.ensure_my_profile(p_full_name TEXT DEFAULT NULL)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_meta JSONB;
  r public.users;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT a.email, a.raw_user_meta_data INTO v_email, v_meta FROM auth.users a WHERE a.id = v_uid;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Auth account not found'; END IF;

  SELECT * INTO r FROM public.users WHERE user_id = v_uid;
  IF FOUND THEN RETURN r; END IF;

  -- free the email if ANY other profile row holds it (an auth email is unique, so that row is stale)
  UPDATE public.users u
  SET email = 'stale_' || u.user_id || '_' || u.email, username = NULL
  WHERE lower(u.email) = lower(v_email) AND u.user_id <> v_uid;

  BEGIN
    INSERT INTO public.users (user_id, email, full_name, username)
    VALUES (
      v_uid, v_email,
      COALESCE(NULLIF(trim(p_full_name), ''), NULLIF(trim(v_meta->>'full_name'), ''), split_part(v_email, '@', 1)),
      lower(regexp_replace(split_part(v_email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(v_uid::text, 1, 6)
    )
    ON CONFLICT (user_id) DO NOTHING
    RETURNING * INTO r;
  EXCEPTION WHEN unique_violation THEN
    -- username clash: retry with a random suffix
    INSERT INTO public.users (user_id, email, full_name, username)
    VALUES (
      v_uid, v_email,
      COALESCE(NULLIF(trim(p_full_name), ''), NULLIF(trim(v_meta->>'full_name'), ''), split_part(v_email, '@', 1)),
      lower(regexp_replace(split_part(v_email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(md5(random()::text), 1, 8)
    )
    ON CONFLICT (user_id) DO NOTHING
    RETURNING * INTO r;
  END;

  IF r.user_id IS NULL THEN SELECT * INTO r FROM public.users WHERE user_id = v_uid; END IF;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.ensure_my_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_my_profile(TEXT) TO authenticated;

-- ---------- 2b. update_my_profile(): used by the My Profile page ----------
CREATE OR REPLACE FUNCTION public.update_my_profile(p_full_name TEXT)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  PERFORM public.ensure_my_profile(p_full_name);
  UPDATE public.users SET full_name = p_full_name WHERE user_id = auth.uid() RETURNING * INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.update_my_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_profile(TEXT) TO authenticated;

-- ---------- 3. Signup trigger: same protection for new sign-ups ----------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_username TEXT;
BEGIN
  v_username := NULLIF(lower(regexp_replace(trim(NEW.raw_user_meta_data->>'username'), '[^a-zA-Z0-9_]+', '', 'g')), '');
  IF v_username IS NULL OR EXISTS (SELECT 1 FROM public.users WHERE lower(username) = v_username AND user_id <> NEW.id) THEN
    v_username := lower(regexp_replace(split_part(NEW.email, '@', 1), '[^a-zA-Z0-9_]+', '', 'g')) || '_' || substr(NEW.id::text, 1, 6);
  END IF;

  UPDATE public.users u
  SET email = 'stale_' || u.user_id || '_' || u.email, username = NULL
  WHERE lower(u.email) = lower(NEW.email) AND u.user_id <> NEW.id;

  INSERT INTO public.users (user_id, email, full_name, username)
  VALUES (NEW.id, NEW.email,
          COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
          v_username)
  ON CONFLICT (user_id) DO UPDATE SET username = COALESCE(public.users.username, EXCLUDED.username);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---------- 4. Create Trip screen: cover image ----------
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS cover_image TEXT;

-- ---------- 5. Create Trip screen: trip documents ----------
CREATE OR REPLACE FUNCTION public.jq_trip_from_path(p_name TEXT)
RETURNS UUID LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN RETURN split_part(p_name, '/', 1)::uuid; EXCEPTION WHEN others THEN RETURN NULL; END $$;

CREATE OR REPLACE FUNCTION public.jq_is_trip_member(p_trip UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members m
                 WHERE m.trip_id = p_trip AND m.user_id = auth.uid() AND m.left_at IS NULL);
$$;

CREATE OR REPLACE FUNCTION public.jq_can_edit_trip(p_trip UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.trip_members m
                 WHERE m.trip_id = p_trip AND m.user_id = auth.uid() AND m.left_at IS NULL
                   AND m.role IN ('owner', 'editor'));
$$;
GRANT EXECUTE ON FUNCTION public.jq_trip_from_path(TEXT), public.jq_is_trip_member(UUID), public.jq_can_edit_trip(UUID) TO authenticated;

CREATE TABLE IF NOT EXISTS public.trip_documents (
  document_id  UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  trip_id      UUID NOT NULL REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  uploaded_by  UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
  file_name    TEXT NOT NULL,
  file_type    TEXT,
  file_size    INTEGER,
  storage_path TEXT NOT NULL,
  created_at   TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trip_documents_trip ON public.trip_documents (trip_id);
ALTER TABLE public.trip_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS jq_docs_select ON public.trip_documents;
DROP POLICY IF EXISTS jq_docs_insert ON public.trip_documents;
DROP POLICY IF EXISTS jq_docs_delete ON public.trip_documents;
CREATE POLICY jq_docs_select ON public.trip_documents FOR SELECT TO authenticated USING (public.jq_is_trip_member(trip_id));
CREATE POLICY jq_docs_insert ON public.trip_documents FOR INSERT TO authenticated
  WITH CHECK (public.jq_can_edit_trip(trip_id) AND uploaded_by = auth.uid());
CREATE POLICY jq_docs_delete ON public.trip_documents FOR DELETE TO authenticated USING (public.jq_can_edit_trip(trip_id));

-- Private storage bucket for the files themselves
INSERT INTO storage.buckets (id, name, public) VALUES ('trip-documents', 'trip-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS jq_docs_obj_select ON storage.objects;
DROP POLICY IF EXISTS jq_docs_obj_insert ON storage.objects;
DROP POLICY IF EXISTS jq_docs_obj_delete ON storage.objects;
CREATE POLICY jq_docs_obj_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'trip-documents' AND public.jq_is_trip_member(public.jq_trip_from_path(name)));
CREATE POLICY jq_docs_obj_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'trip-documents' AND public.jq_can_edit_trip(public.jq_trip_from_path(name)));
CREATE POLICY jq_docs_obj_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'trip-documents' AND public.jq_can_edit_trip(public.jq_trip_from_path(name)));

NOTIFY pgrst, 'reload schema';
