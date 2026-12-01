
-- Align tasks.created_by with the verified live database schema

-- The live database requires created_by to have a value.
ALTER TABLE public.tasks
  ALTER COLUMN created_by SET NOT NULL;

-- Replace the original ON DELETE SET NULL foreign key
-- with the live database's default NO ACTION behaviour.
ALTER TABLE public.tasks
  DROP CONSTRAINT IF EXISTS tasks_created_by_fkey;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_created_by_fkey
  FOREIGN KEY (created_by)
  REFERENCES public.trip_members(membership_id);