BEGIN;

-- 1. Add document/media identification
ALTER TABLE public.trip_documents
ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'document';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'trip_documents_kind_check'
      AND conrelid = 'public.trip_documents'::regclass
  ) THEN
    ALTER TABLE public.trip_documents
    ADD CONSTRAINT trip_documents_kind_check
    CHECK (kind IN ('document', 'media'));
  END IF;
END $$;

-- 2. Create user notification settings
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  notify_expenses BOOLEAN NOT NULL DEFAULT TRUE,
  notify_tasks BOOLEAN NOT NULL DEFAULT TRUE,
  notify_documents BOOLEAN NOT NULL DEFAULT TRUE
);

-- 3. Create in-app notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  notification_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES public.trips(trip_id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user
ON public.notifications (user_id, created_at DESC);

-- 4. Enable Row Level Security
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- 5. User settings policies
DROP POLICY IF EXISTS jq_settings_own ON public.user_settings;

CREATE POLICY jq_settings_own
ON public.user_settings
FOR ALL TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- 6. Notification policies
DROP POLICY IF EXISTS jq_notif_select ON public.notifications;

CREATE POLICY jq_notif_select
ON public.notifications
FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS jq_notif_update ON public.notifications;

CREATE POLICY jq_notif_update
ON public.notifications
FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- 7. Table permissions
REVOKE ALL ON TABLE public.user_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.user_settings TO authenticated;

GRANT SELECT
ON public.notifications TO authenticated;

GRANT UPDATE (read_at)
ON public.notifications TO authenticated;

-- 8. Notification helper function
CREATE OR REPLACE FUNCTION public.jq_notify_trip(
  p_trip UUID,
  p_type TEXT,
  p_msg TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF p_type NOT IN ('expense', 'task', 'document') THEN
    RAISE EXCEPTION 'Invalid notification type.';
  END IF;

  INSERT INTO public.notifications (user_id, trip_id, type, message)
  SELECT
    m.user_id,
    p_trip,
    p_type,
    p_msg
  FROM public.trip_members m
  LEFT JOIN public.user_settings s ON s.user_id = m.user_id
  WHERE m.trip_id = p_trip
    AND m.left_at IS NULL
    AND m.user_id IS DISTINCT FROM auth.uid()
    AND CASE p_type
      WHEN 'expense' THEN COALESCE(s.notify_expenses, TRUE)
      WHEN 'task' THEN COALESCE(s.notify_tasks, TRUE)
      WHEN 'document' THEN COALESCE(s.notify_documents, TRUE)
    END;
END;
$$;

-- 9. Expense notification trigger function
CREATE OR REPLACE FUNCTION public.jq_trg_expense()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM public.jq_notify_trip(
    NEW.trip_id,
    'expense',
    'New expense: ' || COALESCE(NEW.description, 'Expense')
      || ' (LKR ' || NEW.amount || ')'
  );
  RETURN NEW;
END;
$$;

-- 10. Task notification trigger function
CREATE OR REPLACE FUNCTION public.jq_trg_task()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM public.jq_notify_trip(
    NEW.trip_id,
    'task',
    'New task: ' || NEW.title
  );
  RETURN NEW;
END;
$$;

-- 11. Document/media notification trigger function
CREATE OR REPLACE FUNCTION public.jq_trg_document()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM public.jq_notify_trip(
    NEW.trip_id,
    'document',
    CASE
      WHEN NEW.kind = 'media' THEN 'New photo or video: '
      ELSE 'New document: '
    END || NEW.file_name
  );
  RETURN NEW;
END;
$$;

-- 12. Restrict direct function execution
REVOKE ALL ON FUNCTION public.jq_notify_trip(UUID, TEXT, TEXT)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.jq_trg_expense()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.jq_trg_task()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.jq_trg_document()
FROM PUBLIC, anon, authenticated;

-- 13. Create database triggers
DROP TRIGGER IF EXISTS jq_notify_expense ON public.expenses;

CREATE TRIGGER jq_notify_expense
AFTER INSERT ON public.expenses
FOR EACH ROW
EXECUTE FUNCTION public.jq_trg_expense();

DROP TRIGGER IF EXISTS jq_notify_task ON public.tasks;

CREATE TRIGGER jq_notify_task
AFTER INSERT ON public.tasks
FOR EACH ROW
EXECUTE FUNCTION public.jq_trg_task();

DROP TRIGGER IF EXISTS jq_notify_document ON public.trip_documents;

CREATE TRIGGER jq_notify_document
AFTER INSERT ON public.trip_documents
FOR EACH ROW
EXECUTE FUNCTION public.jq_trg_document();

NOTIFY pgrst, 'reload schema';

COMMIT;