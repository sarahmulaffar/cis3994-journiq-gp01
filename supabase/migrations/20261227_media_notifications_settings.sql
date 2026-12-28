-- Run once in Supabase > SQL Editor (safe to re-run). Modules 7, 8 and 9.
ALTER TABLE public.trip_documents ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'document';

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  notify_expenses BOOLEAN NOT NULL DEFAULT TRUE,
  notify_tasks BOOLEAN NOT NULL DEFAULT TRUE,
  notify_documents BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS public.notifications (
  notification_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications (user_id, created_at DESC);
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS jq_settings_own ON public.user_settings;
DROP POLICY IF EXISTS jq_notif_select ON public.notifications;
DROP POLICY IF EXISTS jq_notif_update ON public.notifications;
CREATE POLICY jq_settings_own ON public.user_settings FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY jq_notif_select ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY jq_notif_update ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Tells every other trip member, unless they switched that type off in Settings
CREATE OR REPLACE FUNCTION public.jq_notify_trip(p_trip UUID, p_type TEXT, p_msg TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications (user_id, trip_id, type, message)
  SELECT m.user_id, p_trip, p_type, p_msg
  FROM public.trip_members m LEFT JOIN public.user_settings s ON s.user_id = m.user_id
  WHERE m.trip_id = p_trip AND m.left_at IS NULL AND m.user_id IS DISTINCT FROM auth.uid()
    AND CASE p_type WHEN 'expense' THEN COALESCE(s.notify_expenses, TRUE)
                    WHEN 'task' THEN COALESCE(s.notify_tasks, TRUE)
                    ELSE COALESCE(s.notify_documents, TRUE) END;
$$;
CREATE OR REPLACE FUNCTION public.jq_trg_expense() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.jq_notify_trip(NEW.trip_id, 'expense', 'New expense: ' || COALESCE(NEW.description, 'Expense') || ' (LKR ' || NEW.amount || ')'); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.jq_trg_task() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.jq_notify_trip(NEW.trip_id, 'task', 'New task: ' || NEW.title); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.jq_trg_document() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.jq_notify_trip(NEW.trip_id, 'document',
  CASE WHEN NEW.kind = 'media' THEN 'New photo or video: ' ELSE 'New document: ' END || NEW.file_name); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS jq_notify_expense ON public.expenses;
DROP TRIGGER IF EXISTS jq_notify_task ON public.tasks;
DROP TRIGGER IF EXISTS jq_notify_document ON public.trip_documents;
CREATE TRIGGER jq_notify_expense AFTER INSERT ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.jq_trg_expense();
CREATE TRIGGER jq_notify_task AFTER INSERT ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.jq_trg_task();
CREATE TRIGGER jq_notify_document AFTER INSERT ON public.trip_documents FOR EACH ROW EXECUTE FUNCTION public.jq_trg_document();
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_settings TO authenticated;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
NOTIFY pgrst, 'reload schema';
