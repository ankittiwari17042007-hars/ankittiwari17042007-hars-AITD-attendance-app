-- ============================================================================
-- AITD Attendance Manager — Migration 003: Phase 1 (P0) Security Hardening
-- Backward-compatible, idempotent migration.
-- NEVER drops, resets, or truncates any existing tables or records.
-- Safe to run after 001_initial_schema.sql and 002_hod_registration_fields.sql.
-- ============================================================================

-- 1. Persistent Multi-Instance Login Security & Progressive Lockout State
-- Tracks per-account, per-IP, per-(IP, account), and registration/recovery rate limits.
-- Stores only keyed cryptographic hashes of identifiers and client IPs (no raw PII).
CREATE TABLE IF NOT EXISTS public.login_security_state (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('account', 'ip', 'ip_account', 'register_ip')),
  role TEXT,
  identifier_hash TEXT,
  ip_hash TEXT,
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until BIGINT NOT NULL DEFAULT 0 CHECK (locked_until >= 0),
  window_started_at BIGINT NOT NULL DEFAULT 0 CHECK (window_started_at >= 0),
  last_failed_at BIGINT NOT NULL DEFAULT 0 CHECK (last_failed_at >= 0),
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_login_security_locked_until
  ON public.login_security_state (locked_until);

CREATE INDEX IF NOT EXISTS idx_login_security_scope_updated
  ON public.login_security_state (scope, updated_at);

-- 2. One-Time Hashed HOD Registration Invitations
-- Issued only by an authenticated active HOD after initial bootstrap.
-- Only SHA-256 hash of the invite token is persisted; raw codes are never stored.
CREATE TABLE IF NOT EXISTS public.hod_invitations (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  invited_email TEXT,
  department TEXT,
  created_by_user_id TEXT NOT NULL,
  created_by_name TEXT,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  used_by_user_id TEXT,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hod_invitations_expires
  ON public.hod_invitations (expires_at);

CREATE INDEX IF NOT EXISTS idx_hod_invitations_email_lower
  ON public.hod_invitations (LOWER(invited_email))
  WHERE invited_email IS NOT NULL AND invited_email <> '';

-- 3. Composite Isolation Indexes for Legacy Fallback Queries (student privacy)
CREATE INDEX IF NOT EXISTS idx_medical_certs_class_sec_roll_lower
  ON public.medical_certificates (
    LOWER(class_name),
    LOWER(COALESCE(section, '')),
    LOWER(roll_number)
  );

CREATE INDEX IF NOT EXISTS idx_corrections_class_sec_roll_lower
  ON public.attendance_corrections (
    LOWER(class_name),
    LOWER(COALESCE(section, '')),
    LOWER(roll_number)
  );

CREATE INDEX IF NOT EXISTS idx_notifications_user_only
  ON public.notifications (recipient_user_id, created_at DESC)
  WHERE recipient_user_id IS NOT NULL AND recipient_user_id <> '';

-- 4. Lock Down New Internal Security Tables (Strict Service-Role Only)
ALTER TABLE public.login_security_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hod_invitations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.login_security_state FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.hod_invitations FROM PUBLIC, anon, authenticated;

-- 5. Harden Existing Row Level Security (RLS) Policies for Student Privacy
-- Existing notification rows are preserved intact; direct notifications with a
-- non-empty recipient_user_id are NEVER exposed to other users via recipient_role.

DROP POLICY IF EXISTS user_read_own_notifications ON public.notifications;
CREATE POLICY user_read_own_notifications ON public.notifications
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = auth.uid()::text
    OR (
      (recipient_user_id IS NULL OR recipient_user_id = '')
      AND (
        recipient_role = 'all'
        OR recipient_role = (auth.jwt() ->> 'app_role')
      )
    )
  );

DROP POLICY IF EXISTS student_read_own_medical ON public.medical_certificates;
CREATE POLICY student_read_own_medical ON public.medical_certificates
  FOR SELECT TO authenticated
  USING (
    (
      student_id IS NOT NULL
      AND student_id <> ''
      AND student_id = (auth.jwt() ->> 'profile_ref_id')
    )
    OR (auth.jwt() ->> 'app_role') = 'hod'
  );

DROP POLICY IF EXISTS student_read_own_corrections ON public.attendance_corrections;
CREATE POLICY student_read_own_corrections ON public.attendance_corrections
  FOR SELECT TO authenticated
  USING (
    (
      student_id IS NOT NULL
      AND student_id <> ''
      AND student_id = (auth.jwt() ->> 'profile_ref_id')
    )
    OR (auth.jwt() ->> 'app_role') = 'hod'
  );

DROP POLICY IF EXISTS student_read_own_attendance_records ON public.attendance_records;
CREATE POLICY student_read_own_attendance_records ON public.attendance_records
  FOR SELECT TO authenticated
  USING (
    (
      student_id IS NOT NULL
      AND student_id <> ''
      AND student_id = (auth.jwt() ->> 'profile_ref_id')
    )
    OR (auth.jwt() ->> 'app_role') = 'hod'
  );

DROP POLICY IF EXISTS student_read_own_profile ON public.students;
CREATE POLICY student_read_own_profile ON public.students
  FOR SELECT TO authenticated
  USING (
    id = (auth.jwt() ->> 'profile_ref_id')
    OR (auth.jwt() ->> 'app_role') = 'hod'
  );

-- 6. Preserve Full Server-Side Service Role Access (Express backend only)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
