import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { Client as PgClient } from 'pg';
import {
  getSupabaseAdminClient,
  getSupabaseEnvDiagnostics,
  DEFAULT_BRANCH_CODES,
  mapProfessorToRow,
  mapClassToRow,
  mapStudentToRow,
  mapUserToRow,
  mapSubjectToRow,
  mapAssignmentToRow,
  mapAttendanceSessionToRow,
  mapAttendanceRecordsToRows,
  mapMedicalToRow,
  mapCorrectionToRow,
  mapAuditLogToRow,
  mapNotificationToRow,
  mapAlertToRow,
  mapPasswordResetToRow,
  fetchAllRows,
} from '../src/db/supabaseStore';

const RAW_DB_PATH = String(process.env.DATABASE_PATH || '').trim();
const RAW_DATA_DIR = String(process.env.DATA_DIR || '').trim();
const DATA_DIR = RAW_DB_PATH
  ? path.dirname(path.resolve(RAW_DB_PATH))
  : RAW_DATA_DIR
    ? path.resolve(RAW_DATA_DIR)
    : path.join(process.cwd(), 'data');
const DB_FILE = RAW_DB_PATH ? path.resolve(RAW_DB_PATH) : path.join(DATA_DIR, 'database.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const SCHEMA_SQL_PATH = path.join(process.cwd(), 'supabase', 'migrations', '001_initial_schema.sql');

async function applySchemaIfDbUrlProvided(): Promise<void> {
  const dbUrl = String(process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    console.log('[MIGRATION] SUPABASE_DB_URL not set; skipping automatic SQL DDL (assuming schema already applied in Supabase SQL Editor).');
    return;
  }
  if (!fs.existsSync(SCHEMA_SQL_PATH)) {
    throw new Error(`Schema file not found at ${SCHEMA_SQL_PATH}`);
  }
  const sql = fs.readFileSync(SCHEMA_SQL_PATH, 'utf-8');
  const pg = new PgClient({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  await pg.connect();
  try {
    await pg.query(sql);
    console.log('[MIGRATION] Applied SQL schema 001_initial_schema.sql via direct PostgreSQL connection.');
  } finally {
    await pg.end();
  }
}

async function insertIdempotent(
  table: string,
  rows: Record<string, any>[],
  onConflict: string
): Promise<number> {
  const client = getSupabaseAdminClient();
  if (!client || rows.length === 0) return 0;

  let attempted = 0;
  const chunkSize = 200;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await client
      .from(table)
      .upsert(chunk, { onConflict, ignoreDuplicates: true });
    if (error) {
      throw new Error(`Failed migrating "${table}": ${error.message} (${error.code || 'ERR'})`);
    }
    attempted += chunk.length;
  }
  return attempted;
}

async function runMigration() {
  console.log('=== AITD Attendance Manager: JSON -> Supabase PostgreSQL Migration ===');

  const envDiag = getSupabaseEnvDiagnostics();
  if (!envDiag.configured) {
    console.error('[MIGRATION_ERROR] Supabase admin credentials are not configured.');
    console.error('Missing environment variables:', envDiag.missingEnvVars.join(', '));
    process.exitCode = 1;
    return;
  }

  await applySchemaIfDbUrlProvided();

  const client = getSupabaseAdminClient();
  if (!client) {
    throw new Error('Could not initialize Supabase admin client.');
  }

  if (!fs.existsSync(DB_FILE)) {
    console.log(`[MIGRATION] No JSON file found at ${DB_FILE}. Nothing to migrate.`);
    return;
  }

  const rawJson = fs.readFileSync(DB_FILE, 'utf-8');
  const parsed = JSON.parse(rawJson);

  // 1. Create timestamped backup before touching Supabase
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const backupFile = path.join(BACKUP_DIR, `database.${Date.now()}.bak.json`);
  fs.copyFileSync(DB_FILE, backupFile);
  console.log(`[MIGRATION] Backup created at ${backupFile}`);

  // 2. Validate & normalize source collections
  const users = Array.isArray(parsed.users) ? parsed.users : [];
  const professors = Array.isArray(parsed.professors) ? parsed.professors : [];
  const classes = Array.isArray(parsed.classes) ? parsed.classes : [];
  const students = Array.isArray(parsed.students) ? parsed.students : [];
  const subjects = Array.isArray(parsed.subjects) ? parsed.subjects : [];
  const assignments = Array.isArray(parsed.assignments) ? parsed.assignments : [];
  const attendance = Array.isArray(parsed.attendance) ? parsed.attendance : [];
  const medicalCertificates = Array.isArray(parsed.medicalCertificates) ? parsed.medicalCertificates : [];
  const attendanceCorrections = Array.isArray(parsed.attendanceCorrections) ? parsed.attendanceCorrections : [];
  const auditLogs = Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [];
  const notifications = Array.isArray(parsed.notifications) ? parsed.notifications : [];
  const alertHistory = Array.isArray(parsed.alertHistory) ? parsed.alertHistory : [];
  const passwordResets = Array.isArray(parsed.passwordResets) ? parsed.passwordResets : [];

  const profIdSet = new Set(professors.map((p: any) => String(p.id)));
  const studentIdSet = new Set(students.map((s: any) => String(s.id)));
  const attendanceIdSet = new Set(attendance.map((a: any) => String(a.id)));

  // Filter relational orphans safely and report if any exist
  const validSubjects = subjects.map((s: any) => ({
    ...s,
    teacherId: s.teacherId && profIdSet.has(String(s.teacherId)) ? s.teacherId : undefined,
  }));
  const validAssignments = assignments.filter((a: any) => profIdSet.has(String(a.teacherId)));
  const validMedical = medicalCertificates.filter((m: any) => studentIdSet.has(String(m.studentId)));
  const validCorrections = attendanceCorrections
    .filter((c: any) => studentIdSet.has(String(c.studentId)))
    .map((c: any) => ({
      ...c,
      sessionId: c.sessionId && attendanceIdSet.has(String(c.sessionId)) ? c.sessionId : undefined,
    }));
  const validAlerts = alertHistory.map((al: any) => ({
    ...al,
    studentId: al.studentId && studentIdSet.has(String(al.studentId)) ? al.studentId : null,
  }));

  const sourceCounts = {
    professors: professors.length,
    classes: classes.length,
    students: students.length,
    users: users.length,
    subjects: validSubjects.length,
    assignments: validAssignments.length,
    attendance: attendance.length,
    medicalCertificates: validMedical.length,
    attendanceCorrections: validCorrections.length,
    auditLogs: auditLogs.length,
    notifications: notifications.length,
    alertHistory: validAlerts.length,
    passwordResets: passwordResets.length,
  };
  console.log('[MIGRATION] Pre-migration validated JSON counts:', sourceCounts);

  // 3. Migrate settings only if row 1 does not already have customized data or preserve existing
  const settings = parsed.settings || {};
  await insertIdempotent(
    'academic_settings',
    [
      {
        id: 1,
        academic_year: settings.academicYear || '2026-27',
        default_admission_year: settings.defaultAdmissionYear || '26',
        branch_codes:
          settings.branchCodes && typeof settings.branchCodes === 'object'
            ? { ...DEFAULT_BRANCH_CODES, ...settings.branchCodes }
            : DEFAULT_BRANCH_CODES,
        attendance_threshold: Number(settings.attendanceThreshold) || 75,
        updated_at: Date.now(),
      },
    ],
    'id'
  );

  // 4. Insert in strict dependency order with ignoreDuplicates: true (never overwrites existing Supabase rows)
  await insertIdempotent('professors', professors.map(mapProfessorToRow), 'id');
  await insertIdempotent('classes', classes.map(mapClassToRow), 'id');
  await insertIdempotent('students', students.map(mapStudentToRow), 'id');
  await insertIdempotent('users', users.map(mapUserToRow), 'id');
  await insertIdempotent('subjects', validSubjects.map(mapSubjectToRow), 'id');
  await insertIdempotent('assignments', validAssignments.map(mapAssignmentToRow), 'id');
  await insertIdempotent('attendance', attendance.map(mapAttendanceSessionToRow), 'id');

  const recordRows = attendance.flatMap((s: any) => mapAttendanceRecordsToRows(s));
  await insertIdempotent('attendance_records', recordRows, 'session_id,roll_number');

  await insertIdempotent('medical_certificates', validMedical.map(mapMedicalToRow), 'id');
  await insertIdempotent('attendance_corrections', validCorrections.map(mapCorrectionToRow), 'id');
  await insertIdempotent('audit_logs', auditLogs.map(mapAuditLogToRow), 'id');
  await insertIdempotent('notifications', notifications.map(mapNotificationToRow), 'id');
  await insertIdempotent('alert_history', validAlerts.map(mapAlertToRow), 'id');
  await insertIdempotent('password_resets', passwordResets.map(mapPasswordResetToRow), 'key');

  // 5. Post-migration verification counts
  const postCounts = {
    professors: (await fetchAllRows(client, 'professors')).length,
    classes: (await fetchAllRows(client, 'classes')).length,
    students: (await fetchAllRows(client, 'students')).length,
    users: (await fetchAllRows(client, 'users')).length,
    subjects: (await fetchAllRows(client, 'subjects')).length,
    assignments: (await fetchAllRows(client, 'assignments')).length,
    attendance: (await fetchAllRows(client, 'attendance')).length,
    attendanceRecords: (await fetchAllRows(client, 'attendance_records')).length,
    medicalCertificates: (await fetchAllRows(client, 'medical_certificates')).length,
    attendanceCorrections: (await fetchAllRows(client, 'attendance_corrections')).length,
    auditLogs: (await fetchAllRows(client, 'audit_logs')).length,
    notifications: (await fetchAllRows(client, 'notifications')).length,
    alertHistory: (await fetchAllRows(client, 'alert_history')).length,
    passwordResets: (await fetchAllRows(client, 'password_resets')).length,
  };

  console.log('[MIGRATION] Post-migration Supabase row counts:', postCounts);
  console.log('[MIGRATION] Completed successfully without overwriting existing Supabase records.');
}

runMigration().catch((err) => {
  console.error('[MIGRATION_FAILED]', err);
  process.exitCode = 1;
});
