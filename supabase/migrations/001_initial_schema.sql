-- AITD Attendance Manager — Normalized PostgreSQL Schema & Least-Privilege RLS
-- Idempotent migration for Supabase PostgreSQL (safe to re-run)

-- 1. Academic Settings (Singleton row id = 1)
CREATE TABLE IF NOT EXISTS public.academic_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  academic_year TEXT NOT NULL DEFAULT '2026-27',
  default_admission_year TEXT NOT NULL DEFAULT '26',
  branch_codes JSONB NOT NULL DEFAULT '{"CSE":"CS","ECE":"EC","ME":"ME","EE":"EE","CE":"CE","AI/ML":"AIML","AIML":"AIML","IT":"IT"}'::jsonb,
  attendance_threshold INTEGER NOT NULL DEFAULT 75 CHECK (attendance_threshold BETWEEN 50 AND 95),
  updated_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
);

INSERT INTO public.academic_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 2. Internal Server Secrets (Persistent HMAC signing fallback across Cloud Run instances)
CREATE TABLE IF NOT EXISTS public.app_secrets (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  session_secret TEXT NOT NULL,
  updated_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
);

-- 3. Professors / Faculty
CREATE TABLE IF NOT EXISTS public.professors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  designation TEXT NOT NULL DEFAULT 'Assistant Professor',
  department TEXT NOT NULL DEFAULT 'CSE',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  assigned_classes JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_subjects JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_professors_email_lower
  ON public.professors (LOWER(email)) WHERE email <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_professors_teacher_id_lower
  ON public.professors (LOWER(teacher_id)) WHERE teacher_id <> '';

-- 4. Classes & Sections
CREATE TABLE IF NOT EXISTS public.classes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  section TEXT NOT NULL,
  department TEXT,
  semester TEXT,
  created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_classes_name_section_lower
  ON public.classes (LOWER(name), LOWER(section));

-- 5. Global Students Registry
CREATE TABLE IF NOT EXISTS public.students (
  id TEXT PRIMARY KEY,
  college_id TEXT NOT NULL,
  name TEXT NOT NULL,
  roll_number TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section TEXT NOT NULL,
  admission_year TEXT,
  study_year TEXT,
  email TEXT,
  course TEXT DEFAULT 'B.Tech',
  branch TEXT,
  semester TEXT DEFAULT 'Semester 1',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  archived_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_college_id_lower
  ON public.students (LOWER(college_id));
CREATE UNIQUE INDEX IF NOT EXISTS idx_students_class_sec_roll_lower
  ON public.students (LOWER(class_name), LOWER(section), LOWER(roll_number));
CREATE INDEX IF NOT EXISTS idx_students_status
  ON public.students (status);

-- 6. Authenticated Users (Student, Teacher, HOD credentials)
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'hod')),
  password_hash TEXT NOT NULL,
  profile_ref_id TEXT,
  college_id TEXT,
  admission_year TEXT,
  roll_number TEXT,
  course TEXT,
  branch TEXT,
  semester TEXT,
  class_name TEXT,
  section TEXT,
  teacher_id TEXT,
  employee_id TEXT,
  mobile_number TEXT,
  designation TEXT,
  department TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  assigned_classes JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_subjects JSONB NOT NULL DEFAULT '[]'::jsonb,
  token_valid_after BIGINT,
  created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower
  ON public.users (LOWER(email)) WHERE email <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_id_lower
  ON public.users (LOWER(employee_id)) WHERE employee_id IS NOT NULL AND employee_id <> '';
CREATE INDEX IF NOT EXISTS idx_users_role
  ON public.users (role);
CREATE INDEX IF NOT EXISTS idx_users_profile_ref
  ON public.users (profile_ref_id) WHERE profile_ref_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_college_id_lower
  ON public.users (LOWER(college_id)) WHERE college_id IS NOT NULL;

-- 7. Subjects
CREATE TABLE IF NOT EXISTS public.subjects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section TEXT,
  teacher_id TEXT REFERENCES public.professors(id) ON DELETE SET NULL,
  teacher_name TEXT,
  semester TEXT,
  created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subjects_unique_slot
  ON public.subjects (LOWER(name), LOWER(class_name), LOWER(COALESCE(section, '')));

-- 8. Teaching Assignments
CREATE TABLE IF NOT EXISTS public.assignments (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES public.professors(id) ON DELETE CASCADE,
  teacher_name TEXT NOT NULL,
  teacher_email TEXT,
  faculty_code TEXT,
  class_name TEXT NOT NULL,
  section TEXT NOT NULL,
  subject TEXT NOT NULL,
  period TEXT NOT NULL,
  time_slot TEXT NOT NULL,
  semester TEXT,
  created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_assignments_unique_slot
  ON public.assignments (teacher_id, LOWER(class_name), LOWER(section), LOWER(subject), LOWER(period));

-- 9. Attendance Sessions & Normalized Attendance Records
CREATE TABLE IF NOT EXISTS public.attendance (
  id TEXT PRIMARY KEY,
  session_date TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT 'General Lecture',
  semester TEXT,
  academic_session TEXT,
  lecture TEXT NOT NULL DEFAULT 'Period 1',
  marked_by_user_id TEXT,
  marked_by_name TEXT,
  timestamp BIGINT NOT NULL,
  updated_at BIGINT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_unique_slot
  ON public.attendance (
    session_date,
    LOWER(class_name),
    LOWER(COALESCE(section, '')),
    LOWER(COALESCE(subject, 'General Lecture')),
    LOWER(COALESCE(lecture, 'Period 1'))
  );
CREATE INDEX IF NOT EXISTS idx_attendance_class_date
  ON public.attendance (LOWER(class_name), LOWER(section), session_date DESC);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  session_id TEXT NOT NULL REFERENCES public.attendance(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL DEFAULT '',
  college_id TEXT,
  roll_number TEXT NOT NULL,
  student_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Present', 'Absent')),
  PRIMARY KEY (session_id, roll_number)
);

CREATE INDEX IF NOT EXISTS idx_attendance_records_student_id
  ON public.attendance_records (student_id) WHERE student_id <> '';
CREATE INDEX IF NOT EXISTS idx_attendance_records_college_id_lower
  ON public.attendance_records (LOWER(college_id)) WHERE college_id IS NOT NULL;

-- 10. Medical Certificates & Increments (1..5 days, enforced at DB constraint level too)
CREATE TABLE IF NOT EXISTS public.medical_certificates (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  college_id TEXT,
  student_name TEXT NOT NULL,
  roll_number TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section TEXT NOT NULL,
  gap_days INTEGER NOT NULL CHECK (gap_days BETWEEN 1 AND 5),
  from_date TEXT,
  to_date TEXT,
  reason TEXT,
  remarks TEXT,
  semester TEXT,
  academic_session TEXT,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  submitted_by_role TEXT,
  certificate_image TEXT,
  file_name TEXT,
  file_size BIGINT,
  submitted_at BIGINT NOT NULL,
  submission_date TEXT,
  approved_by TEXT,
  reviewed_by_id TEXT,
  reviewed_by_name TEXT,
  reviewed_at BIGINT,
  review_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_medical_student_submitted
  ON public.medical_certificates (student_id, submitted_at DESC);

-- 11. Attendance Correction Requests
CREATE TABLE IF NOT EXISTS public.attendance_corrections (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  college_id TEXT,
  student_name TEXT NOT NULL,
  roll_number TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section TEXT NOT NULL,
  subject TEXT NOT NULL,
  semester TEXT,
  session_date TEXT NOT NULL,
  lecture TEXT,
  session_id TEXT REFERENCES public.attendance(id) ON DELETE SET NULL,
  current_status TEXT NOT NULL CHECK (current_status IN ('Present', 'Absent')),
  requested_status TEXT NOT NULL CHECK (requested_status IN ('Present', 'Absent')),
  reason TEXT NOT NULL,
  attachment_data TEXT,
  attachment_name TEXT,
  requested_by_id TEXT,
  requested_by_name TEXT,
  requested_by_role TEXT,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  reviewed_by TEXT,
  reviewed_by_name TEXT,
  reviewed_at BIGINT,
  review_note TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT
);

CREATE INDEX IF NOT EXISTS idx_corrections_student_created
  ON public.attendance_corrections (student_id, created_at DESC);

-- 12. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  target_label TEXT NOT NULL,
  previous_value TEXT NOT NULL,
  new_value TEXT NOT NULL,
  timestamp BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp
  ON public.audit_logs (timestamp DESC);

-- 13. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  recipient_user_id TEXT,
  recipient_role TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('warning', 'correction', 'info', 'success')),
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient
  ON public.notifications (recipient_user_id, recipient_role, created_at DESC);

-- 14. Alert History
CREATE TABLE IF NOT EXISTS public.alert_history (
  id TEXT PRIMARY KEY,
  student_id TEXT REFERENCES public.students(id) ON DELETE SET NULL,
  college_id TEXT,
  student_name TEXT,
  student_email TEXT,
  teacher_id TEXT,
  teacher_name TEXT,
  teacher_email TEXT,
  percentage NUMERIC(5,2),
  subject_summary TEXT,
  message TEXT NOT NULL,
  delivery_method TEXT,
  sent_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alert_history_sent_at
  ON public.alert_history (sent_at DESC);

-- 15. Password Resets
CREATE TABLE IF NOT EXISTS public.password_resets (
  key TEXT PRIMARY KEY,
  type TEXT,
  user_id TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL,
  otp_hash TEXT,
  otp_salt TEXT,
  link_token_hash TEXT,
  expires_at BIGINT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  reset_token TEXT,
  reset_expires_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_resets_expires
  ON public.password_resets (expires_at);

-- 16. Revoked Session Tokens (Multi-instance Cloud Run Logout Invalidation)
CREATE TABLE IF NOT EXISTS public.revoked_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires
  ON public.revoked_tokens (expires_at);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) — LEAST-PRIVILEGE ENFORCEMENT
-- Note: Express backend connects using SUPABASE_SERVICE_ROLE_KEY (server-only).
-- All direct anon access is denied; authenticated direct JWT access is scoped.
-- ============================================================================

ALTER TABLE public.academic_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.professors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.revoked_tokens ENABLE ROW LEVEL SECURITY;

-- Lock down internal secret/auth tables from anon and authenticated roles completely
REVOKE ALL ON public.app_secrets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.password_resets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.revoked_tokens FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.users FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.audit_logs FROM PUBLIC, anon, authenticated;

-- Revoke anon writes & reads on all application tables so Publishable Key cannot read/mutate directly
REVOKE ALL ON public.academic_settings FROM anon;
REVOKE ALL ON public.professors FROM anon;
REVOKE ALL ON public.classes FROM anon;
REVOKE ALL ON public.students FROM anon;
REVOKE ALL ON public.subjects FROM anon;
REVOKE ALL ON public.assignments FROM anon;
REVOKE ALL ON public.attendance FROM anon;
REVOKE ALL ON public.attendance_records FROM anon;
REVOKE ALL ON public.medical_certificates FROM anon;
REVOKE ALL ON public.attendance_corrections FROM anon;
REVOKE ALL ON public.notifications FROM anon;
REVOKE ALL ON public.alert_history FROM anon;

-- Explicit least-privilege authenticated policies (for defense-in-depth if JWT auth is ever used)
DROP POLICY IF EXISTS authenticated_read_settings ON public.academic_settings;
CREATE POLICY authenticated_read_settings ON public.academic_settings
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS authenticated_read_classes ON public.classes;
CREATE POLICY authenticated_read_classes ON public.classes
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS authenticated_read_subjects ON public.subjects;
CREATE POLICY authenticated_read_subjects ON public.subjects
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS student_read_own_profile ON public.students;
CREATE POLICY student_read_own_profile ON public.students
  FOR SELECT TO authenticated
  USING (
    id = (auth.jwt() ->> 'profile_ref_id')
    OR (auth.jwt() ->> 'app_role') IN ('teacher', 'hod')
  );

DROP POLICY IF EXISTS student_read_own_attendance_records ON public.attendance_records;
CREATE POLICY student_read_own_attendance_records ON public.attendance_records
  FOR SELECT TO authenticated
  USING (
    student_id = (auth.jwt() ->> 'profile_ref_id')
    OR (auth.jwt() ->> 'app_role') IN ('teacher', 'hod')
  );

DROP POLICY IF EXISTS student_read_own_medical ON public.medical_certificates;
CREATE POLICY student_read_own_medical ON public.medical_certificates
  FOR SELECT TO authenticated
  USING (
    student_id = (auth.jwt() ->> 'profile_ref_id')
    OR (auth.jwt() ->> 'app_role') IN ('teacher', 'hod')
  );

DROP POLICY IF EXISTS student_read_own_corrections ON public.attendance_corrections;
CREATE POLICY student_read_own_corrections ON public.attendance_corrections
  FOR SELECT TO authenticated
  USING (
    student_id = (auth.jwt() ->> 'profile_ref_id')
    OR (auth.jwt() ->> 'app_role') IN ('teacher', 'hod')
  );

DROP POLICY IF EXISTS user_read_own_notifications ON public.notifications;
CREATE POLICY user_read_own_notifications ON public.notifications
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = auth.uid()::text
    OR recipient_role = 'all'
    OR recipient_role = (auth.jwt() ->> 'app_role')
  );

-- Ensure backend service_role always retains full privileges on all tables & sequences
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
