-- Idempotent migration for HOD Profile Registration fields (mobile_number, employee_id)
-- Safe to run on existing Supabase databases where 001_initial_schema.sql was already executed.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS mobile_number TEXT;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS employee_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_id_lower
  ON public.users (LOWER(employee_id))
  WHERE employee_id IS NOT NULL AND employee_id <> '';

-- Ensure backend service_role retains full access to all tables & sequences
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
