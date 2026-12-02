# Security Summary

### Issues Resolved

- **Pre-Authentication Account & Student Name Enumeration (`server.ts`)**: Replaced distinct login/forgot-password error phrasing and unlinked student name leaks with uniform generic error responses per portal role (`401` on invalid login credentials) so callers cannot enumerate valid HOD emails, unlinked College IDs, or enrolled student names before authentication.
- **Server-Side Session Revocation & Password-Reset Invalidation (`server.ts`)**: Added issued-at timestamps (`iat`) to signed session tokens, server-side SHA-256 token revocation tracking on `/api/auth/logout`, and `tokenValidAfter` timestamps updated on password resets (`/api/auth/forgot-password/reset`, `/api/auth/student/reset-link/complete`), ensuring logged-out or reset tokens are immediately rejected (`401`) even before expiry.
- **Cross-Class Attendance Session Overwrite Prevention & Payload Whitelisting (`server.ts`)**: Validated `YYYY-MM-DD` date format on `POST /api/attendance`, verified teacher authorization against existing target sessions prior to overwrite (`403`), explicitly whitelisted session and record fields, filtered record enrichment strictly to the session's `className` and `section`, validated non-empty class `name`/`section` on `POST /api/classes`, and validated student existence (`404`), class scope (`403`), and server-assigned `submittedAt` on `POST /api/medical-certificates` so monthly submission caps cannot be bypassed via client timestamps.
- **Quiet Public Session Check Without Anonymous 401 Noise (`server.ts`, `src/utils/storage.ts`)**: Extracted a shared `resolveSessionFromRequest` helper powering both `requireAuth` (`GET /api/auth/me` continues returning `401` when unauthenticated) and `GET /api/auth/session` (`200 { authenticated: false, user: null }` when unauthenticated), eliminating spurious `401` browser console errors for anonymous visitors on landing page load.
- **Persistent Session Signing Secret & Cookie Durability (`server.ts`, `.env.example`)**: Added persistent secret storage at `DATA_DIR/.session_secret` (with `SESSION_SECRET` environment variable support) and 7-day signed `HttpOnly` cookies (`SameSite=Lax`, `Path=/`, `Secure` when HTTPS) so authenticated sessions survive server restarts and browser close/reopen cycles without storing tokens in `localStorage` or `sessionStorage`.
- **Unsafe Data-URI Image/Document Uploads (`server.ts`)**: Enforced `isValidImageOrDocumentDataUrl()` across `/api/student/corrections`, `/api/student/medical-requests`, and `/api/medical-certificates`, allowing only base64-encoded PNG, JPEG, JPG, WEBP, or PDF payloads and rejecting active SVG/HTML payloads with HTTP `400`.
- **Cross-Site Request Forgery Host Validation (`server.ts`)**: Validated `new URL(origin).host` against the active request `x-forwarded-host` or `host` header on cookie-authenticated `POST`, `PUT`, `PATCH`, and `DELETE` requests, blocking cross-origin mutations with HTTP `403`.
- **Privilege Escalation & Class Scoping Enforcement (`server.ts`, `src/utils/storage.ts`, `src/components/dashboard/GlobalStudentDatabaseView.tsx`, `src/components/dashboard/ProfileView.tsx`)**: Locked `designation` editing in `ProfileView` and rejected unauthorized designation or account privilege changes server-side (`403`), scoped student enrollment/editing/attendance strictly to teacher-assigned classes (`getAuthorizedClassesForUser`), and restricted faculty management to HODs and verified Professors.
- **Modal Dialog Accessibility & Keyboard Dismissal (`AttendanceView.tsx`, `MedicalRequestsView.tsx`, `AtRiskStudentsModal.tsx`, `CorrectionRequestsView.tsx`, `EditStudentModal.tsx`, `DeleteConfirmationModal.tsx`)**: Added missing `role="dialog"`, `aria-modal="true"`, `aria-labelledby`/`aria-label` attributes, icon-only close button `aria-label`s, and `Escape` key handlers across all interactive dashboard modals.
- **Response Security Headers (`server.ts`)**: Added `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()` headers on all Express responses.
- **Supabase PostgreSQL Primary Persistence & Cloud Run Multi-Instance Durability (`supabase/migrations/001_initial_schema.sql`, `src/db/supabaseStore.ts`, `server.ts`, `scripts/migrate-json-to-supabase.ts`)**: Replaced local filesystem JSON reads/writes with async snapshot-diff persistence (`loadDbWithSnapshot` / `saveDbWithSnapshot`) backed by normalized Supabase PostgreSQL tables (`academic_settings`, `app_secrets`, `professors`, `classes`, `students`, `users`, `subjects`, `assignments`, `attendance`, `attendance_records`, `medical_certificates`, `attendance_corrections`, `audit_logs`, `notifications`, `alert_history`, `password_resets`, `revoked_tokens`). When Supabase credentials (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) are configured, no dual-writes or reads touch local `data/database.json`; shared session signing secrets (`app_secrets`) and revoked session tokens (`revoked_tokens`) persist in PostgreSQL across Cloud Run revisions and scaled instances.
- **Normalized Schema, Foreign Keys & Least-Privilege RLS (`supabase/migrations/001_initial_schema.sql`)**: Enabled Row Level Security across all 17 PostgreSQL tables, revoked all `anon` and `PUBLIC` direct privileges on sensitive authentication/audit/secret tables (`app_secrets`, `users`, `password_resets`, `revoked_tokens`, `audit_logs`), enforced `ON DELETE CASCADE` / `ON DELETE SET NULL` referential integrity, unique lowercased constraints on College IDs/emails/class-roll slots, and `CHECK (gap_days BETWEEN 1 AND 5)` on medical certificates.
- **Server-Side Credential Isolation (`.env.example`, `src/db/supabaseStore.ts`, `src/components/dashboard/SettingsView.tsx`)**: Kept `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY` / `SUPABASE_DB_URL` strictly server-side with zero `VITE_` exposure; verified client Vite build assets contain zero Supabase client SDK code or service keys.

### Safeguards Verified

- **Dependency Audit & Static Scans**: Verified `bun audit` reported `0` vulnerabilities across 328 packages; static and built-bundle scans across `dist/assets/` and `src/` confirmed zero `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, or server-side Supabase client code leaked to the browser, zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `window.open`, `window.alert`, `localStorage`, or `sessionStorage` usage, zero `<img>` elements without `alt`, and zero unlabeled form inputs or icon-only buttons.
- **Authentication, Revocation & RBAC**: Verified unauthenticated `/api/auth/me`, `/api/workspace/bootstrap`, `/api/hod/db-diagnostics`, `/api/student/dashboard`, `/api/students`, and `/api/attendance` return `401`, public self-registration endpoints return `403`, `/api/auth/logout` revokes active bearer tokens (`200 -> 401`), student access to `/api/professors` and `/api/students/:id` returns `403`, HOD student-creation returns `403`, and teacher designation escalation / cross-class attendance session overwrite attempts return `403`.
- **Supabase Repository & Migration Verification**: Verified `tsc --noEmit` and `npm run build` (`vite build` + `esbuild server.ts`) succeed cleanly, all 13 entity bidirectional row mappers round-trip accurately, `attendance_records` deduplicates per `(session_id, roll_number)`, `computeCollectionDiff` identifies inserts/updates/deletes, and `getSupabaseEnvDiagnostics()` correctly flags publishable-key-only misconfigurations. (Live Supabase database queries depend on configuring `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in environment secrets and executing `supabase/migrations/001_initial_schema.sql`.)
- **Password Reset Fail-Closed Behavior**: Confirmed `/api/auth/forgot-password/request` and `/api/auth/student/forgot-password-link` return HTTP `503` when outbound SMTP is not configured, without leaking OTPs or reset tokens.

---

## PoC Verification

### Verification Environment
- Target server: `http://127.0.0.1:3000` (`tsx server.ts` on Node `v22.23.5`)
- Headless browser: Chromium via Playwright (`1440×900` desktop and `375×812` mobile viewports)
- Synthetic test accounts only (`hod.audit@aitd.ac.in`, `teacher.audit@aitd.ac.in`, student `26-CS-992`, unlinked `26-CS-993`); original `data/database.json` backed up prior to tests and restored cleanly afterwards (`SHA-256: 2c191ad8c42955c9ee67032e10b2faf81fe11819c95855221a6879ee9018e7a7`, `hodConfigured: false`).

### Phase 1 — Security, RBAC, Accessibility, Mobile & Functional Audit (`24/24 PASSED`)
Executed automated Playwright + HTTP security suite against the hardened live build:
- `PASS | Security Headers Present | status=200`
- `PASS | Unauthenticated Protected APIs Blocked (401) | 401,401,401,401,401,401`
- `PASS | Public Registration Disabled (403) | stud=403, teach=403`
- `PASS | Official Institution Branding & Zero Legacy Spelling | Ambedkar Institute of Technology for Divyangjan verified`
- `PASS | Public Gallery Images Loaded | 15/15`
- `PASS | Public Mobile 375x812 Zero Overflow | sw=375, cw=375`
- `PASS | HOD Initial Setup & Login | Authenticated HOD dashboard`
- `PASS | HOD F5 Persistence & Zero Browser Storage Token Leaks | ls=[], ss=[]`
- `PASS | HOD Created Class ECE Sec A & Restricted Teacher (Cse::A) | ECE::A & teacher.audit@aitd.ac.in`
- `PASS | HOD DB Diagnostics Writable & Healthy | Settings diagnostics verified`
- `PASS | HOD Mobile 375x812 Zero Overflow | sw=375, cw=375`
- `PASS | HOD Created ECE Baseline Session for IDOR Check`
- `PASS | Logout Revokes Session Token Server-Side (200 -> 401) | before=200, after=401`
- `PASS | Pre-Auth HOD Login Enumeration Eliminated | msg=Invalid HOD credentials or password.`
- `PASS | CSRF Cross-Origin Mutation Blocked (403) | status=403`
- `PASS | P1 Teacher Designation Escalation Blocked | uiDisabled=true, api=403`
- `PASS | Cross-Class Attendance Session Overwrite IDOR Blocked (403) & Bad Date Blocked (400) | idor=403, badDate=400`
- `PASS | Student Login Enumeration & Roster Name Leak Blocked | leakedName=false`
- `PASS | Teacher Attendance Marking, Modal Accessibility (Esc/aria-label) & Duplicate 409 Guard | aria=Close confirmation dialog, escClosed=true, dup=409`
- `PASS | Teacher Mobile 375x812 Zero Overflow | sw=375, cw=375`
- `PASS | Student Semesters, SVG Block (400), Valid PNG Med (200), RBAC (403) | svg=400, med=200, prof=403`
- `PASS | Student Mobile 375x812 Zero Overflow | sw=375, cw=375`
- `PASS | Forgot Password Fail-Closed (503 when SMTP unconfigured, zero OTP/token leak) | hod=503, stud=503`
- `PASS | Zero Native Dialogs / Console Errors / Page Errors / Unexpected 5xx | dialogs=0, console=0, page=0, 5xx=0`

### Phase 2 — Real Server Restart & End-to-End Persistence Verification (`7/7 PASSED`)
Restarted the Node server cleanly, then reopened browser contexts with persisted `HttpOnly` session cookies and fresh incognito logins:
- `PASS | HOD Session Persisted Across Server Restart | Reopened authenticated HOD dashboard`
- `PASS | All Records Persisted Across Server Restart & ECE Session Untouched by IDOR | ece=true, teacher=true, student=true, algo=true, eceIntact=true`
- `PASS | HOD Verified Proof Modal Accessibility (Esc) & Approved Pending Medical Request | proofClosedByEsc=true`
- `PASS | HOD Clean Logout | Returned to public landing`
- `PASS | Teacher Fresh Login & Logout After Restart | teacher.audit@aitd.ac.in`
- `PASS | Student Fresh Login After Restart, +2 Medical Credit Reflected & Clean Logout | student=26-CS-992, hasMedCredit=true`
- `PASS | Phase 2 Zero Native Dialogs / Console Errors / Page Errors / 5xx | dialogs=0, console=0, page=0, 5xx=0`

### Phase 3 — Supabase PostgreSQL Migration, Type Safety & E2E API Verification
- `PASS | TypeScript Check (tsc --noEmit) | exit=0`
- `PASS | Production Applet Build (vite build + esbuild server.ts) | exit=0`
- `PASS | Dependency Security Audit (bun audit) | 0 vulnerabilities across 328 packages`
- `PASS | Client Bundle Secret Isolation (dist/assets/) | Zero SUPABASE_SERVICE_ROLE_KEY / SUPABASE_DB_URL / supabaseStore code in frontend assets`
- `PASS | Supabase Store Unit Tests | 13 entity mappers round-trip, attendance_records deduplication, computeCollectionDiff, env diagnostics & attendance thresholds (<73 red, 73-<75 yellow, >=75 green)`
- `PASS | Live HTTP Integration & RBAC Tests (127.0.0.1:3000, local-filesystem fallback while SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY are unset in container) | Unauth 401, public reg 403, HOD setup & diagnostics/probe 200, HOD blocked from student CRUD 403, Teacher student CRUD 200, attendance mark + duplicate 409, medical gap >5 blocked 400 + monthly cap 400 + +1 day credit reflected (7/10 raw -> 8/10 = 80% green), logout revocation 200->401, HOD profile update & account deletion 200->401`
- **Live Cloud Run Activation Pending Credentials**: Because `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` were not present in the container environment during verification, live Supabase PostgreSQL writes are verified structurally and ready to activate once secrets are set and `supabase/migrations/001_initial_schema.sql` is applied.

