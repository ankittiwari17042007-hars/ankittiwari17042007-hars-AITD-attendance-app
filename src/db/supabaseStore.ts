import { createClient, SupabaseClient } from '@supabase/supabase-js';

export type UserRole = 'student' | 'teacher' | 'hod';

export interface AcademicSettings {
  academicYear: string;
  defaultAdmissionYear: string;
  branchCodes: Record<string, string>;
  attendanceThreshold: number;
}

export interface AuthUserRecord {
  id: string;
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string;
  profileRefId?: string;
  collegeId?: string;
  admissionYear?: string;
  rollNumber?: string;
  course?: string;
  branch?: string;
  semester?: string;
  className?: string;
  section?: string;
  teacherId?: string;
  employeeId?: string;
  mobileNumber?: string;
  designation?: string;
  department?: string;
  status?: 'Active' | 'Inactive';
  assignedClasses?: string[];
  assignedSubjects?: string[];
  tokenValidAfter?: number;
  createdAt: number;
}

export interface PasswordResetEntry {
  key: string;
  type?: 'otp' | 'link';
  userId: string;
  email: string;
  role: UserRole;
  otpHash?: string;
  otpSalt?: string;
  linkTokenHash?: string;
  expiresAt: number;
  attempts: number;
  resetToken?: string;
  resetExpiresAt?: number;
  createdAt: number;
}

export interface DatabaseSchema {
  users: AuthUserRecord[];
  students: any[];
  classes: any[];
  subjects: any[];
  professors: any[];
  assignments: any[];
  attendance: any[];
  medicalCertificates: any[];
  attendanceCorrections: any[];
  auditLogs: any[];
  notifications: any[];
  alertHistory: any[];
  passwordResets: PasswordResetEntry[];
  settings: AcademicSettings;
}

export const DEFAULT_BRANCH_CODES: Record<string, string> = {
  CSE: 'CS',
  ECE: 'EC',
  ME: 'ME',
  EE: 'EE',
  CE: 'CE',
  'AI/ML': 'AIML',
  AIML: 'AIML',
  IT: 'IT',
};

export function createDefaultSettings(): AcademicSettings {
  return {
    academicYear: '2026-27',
    defaultAdmissionYear: '26',
    branchCodes: { ...DEFAULT_BRANCH_CODES },
    attendanceThreshold: 75,
  };
}

export interface SupabaseEnvDiagnostics {
  configured: boolean;
  url: string | null;
  hasUrl: boolean;
  hasServiceRoleKey: boolean;
  hasPublishableKeyOnly: boolean;
  hasPublishableKeyInServiceSlot: boolean;
  hasDirectDbUrl: boolean;
  missingEnvVars: string[];
}

function isPublishableOrAnonKey(key: string): boolean {
  if (!key) return false;
  if (key.startsWith('sb_publishable_')) return true;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload && payload.role === 'anon') return true;
    } catch {
      // ignore non-JWT key formats
    }
  }
  return false;
}

export function getSupabaseEnvDiagnostics(): SupabaseEnvDiagnostics {
  const rawUrl = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const url = rawUrl.replace(/\/+$/, '');
  const serviceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ''
  ).trim();
  const publishableKey = String(
    process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
  ).trim();
  const dbUrl = String(process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '').trim();
  const wrongKeyType = isPublishableOrAnonKey(serviceKey);

  const missingEnvVars: string[] = [];
  if (!url) missingEnvVars.push('SUPABASE_URL');
  if (!serviceKey) {
    missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY');
  } else if (wrongKeyType) {
    missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY (currently set to a publishable/anon key; replace with service_role / sb_secret_ key)');
  }

  const isValidHttpUrl = /^https?:\/\/.+/i.test(url);
  if (url && !isValidHttpUrl) {
    missingEnvVars.push('SUPABASE_URL (must be https://...)');
  }

  return {
    configured: Boolean(url && isValidHttpUrl && serviceKey),
    url: url || null,
    hasUrl: Boolean(url && isValidHttpUrl),
    hasServiceRoleKey: Boolean(serviceKey),
    hasPublishableKeyOnly: Boolean(publishableKey && !serviceKey),
    hasPublishableKeyInServiceSlot: wrongKeyType,
    hasDirectDbUrl: Boolean(dbUrl),
    missingEnvVars,
  };
}

let cachedClient: SupabaseClient | null = null;
let cachedClientSignature = '';

export function getSupabaseAdminClient(): SupabaseClient | null {
  const envDiag = getSupabaseEnvDiagnostics();
  if (!envDiag.configured || !envDiag.url) return null;

  const serviceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ''
  ).trim();
  const sig = `${envDiag.url}::${serviceKey.slice(0, 12)}`;
  if (cachedClient && cachedClientSignature === sig) {
    return cachedClient;
  }

  cachedClient = createClient(envDiag.url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    db: {
      schema: 'public',
    },
  });
  cachedClientSignature = sig;
  return cachedClient;
}

// ---------------- ROW MAPPERS (camelCase <-> snake_case) ----------------

export function mapProfessorToRow(p: any) {
  return {
    id: String(p.id),
    name: String(p.name || ''),
    user_id: String(p.userId || p.email || ''),
    email: String(p.email || p.userId || '').toLowerCase(),
    teacher_id: String(p.teacherId || ''),
    designation: String(p.designation || 'Assistant Professor'),
    department: String(p.department || 'CSE'),
    status: p.status === 'Inactive' ? 'Inactive' : 'Active',
    assigned_classes: Array.isArray(p.assignedClasses) ? p.assignedClasses : [],
    assigned_subjects: Array.isArray(p.assignedSubjects) ? p.assignedSubjects : [],
    created_at: Number(p.createdAt) || Date.now(),
  };
}

export function mapRowToProfessor(row: any) {
  return {
    id: row.id,
    name: row.name,
    userId: row.user_id,
    email: row.email,
    teacherId: row.teacher_id,
    designation: row.designation,
    department: row.department,
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    assignedClasses: Array.isArray(row.assigned_classes) ? row.assigned_classes : [],
    assignedSubjects: Array.isArray(row.assigned_subjects) ? row.assigned_subjects : [],
    createdAt: Number(row.created_at) || Date.now(),
  };
}

export function mapClassToRow(c: any) {
  return {
    id: String(c.id),
    name: String(c.name || ''),
    section: String(c.section || ''),
    department: c.department ?? null,
    semester: c.semester ?? null,
    created_at: Number(c.createdAt) || Date.now(),
  };
}

export function mapRowToClass(row: any) {
  return {
    id: row.id,
    name: row.name,
    section: row.section,
    ...(row.department ? { department: row.department } : {}),
    ...(row.semester ? { semester: row.semester } : {}),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

export function mapStudentToRow(s: any) {
  return {
    id: String(s.id),
    college_id: String(s.collegeId || ''),
    name: String(s.name || ''),
    roll_number: String(s.rollNumber || ''),
    class_name: String(s.className || ''),
    section: String(s.section || ''),
    admission_year: s.admissionYear ?? null,
    study_year: s.year ?? null,
    email: s.email ? String(s.email).toLowerCase() : null,
    course: s.course || 'B.Tech',
    branch: s.branch ?? null,
    semester: s.semester || 'Semester 1',
    status: s.status === 'Inactive' ? 'Inactive' : 'Active',
    archived: Boolean(s.archived),
    archived_at: s.archivedAt ? Number(s.archivedAt) : null,
    created_at: Number(s.createdAt) || Date.now(),
  };
}

export function mapRowToStudent(row: any) {
  return {
    id: row.id,
    collegeId: row.college_id,
    name: row.name,
    rollNumber: row.roll_number,
    className: row.class_name,
    section: row.section,
    ...(row.admission_year ? { admissionYear: row.admission_year } : {}),
    ...(row.study_year ? { year: row.study_year } : {}),
    ...(row.email ? { email: row.email } : {}),
    course: row.course || 'B.Tech',
    ...(row.branch ? { branch: row.branch } : {}),
    semester: row.semester || 'Semester 1',
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    ...(row.archived ? { archived: true } : {}),
    ...(row.archived_at ? { archivedAt: Number(row.archived_at) } : {}),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

export function mapUserToRow(u: AuthUserRecord) {
  return {
    id: String(u.id),
    user_id: String(u.userId || ''),
    email: String(u.email || '').toLowerCase(),
    name: String(u.name || ''),
    role: u.role,
    password_hash: String(u.passwordHash || ''),
    profile_ref_id: u.profileRefId ?? null,
    college_id: u.collegeId ?? null,
    admission_year: u.admissionYear ?? null,
    roll_number: u.rollNumber ?? null,
    course: u.course ?? null,
    branch: u.branch ?? null,
    semester: u.semester ?? null,
    class_name: u.className ?? null,
    section: u.section ?? null,
    teacher_id: u.teacherId ?? null,
    employee_id: u.employeeId ?? null,
    mobile_number: u.mobileNumber ?? null,
    designation: u.designation ?? null,
    department: u.department ?? null,
    status: u.status === 'Inactive' ? 'Inactive' : 'Active',
    assigned_classes: Array.isArray(u.assignedClasses) ? u.assignedClasses : [],
    assigned_subjects: Array.isArray(u.assignedSubjects) ? u.assignedSubjects : [],
    token_valid_after: u.tokenValidAfter ? Number(u.tokenValidAfter) : null,
    created_at: Number(u.createdAt) || Date.now(),
  };
}

export function mapRowToUser(row: any): AuthUserRecord {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    name: row.name,
    role: row.role,
    passwordHash: row.password_hash,
    ...(row.profile_ref_id ? { profileRefId: row.profile_ref_id } : {}),
    ...(row.college_id ? { collegeId: row.college_id } : {}),
    ...(row.admission_year ? { admissionYear: row.admission_year } : {}),
    ...(row.roll_number ? { rollNumber: row.roll_number } : {}),
    ...(row.course ? { course: row.course } : {}),
    ...(row.branch ? { branch: row.branch } : {}),
    ...(row.semester ? { semester: row.semester } : {}),
    ...(row.class_name ? { className: row.class_name } : {}),
    ...(row.section ? { section: row.section } : {}),
    ...(row.teacher_id ? { teacherId: row.teacher_id } : {}),
    ...(row.employee_id ? { employeeId: row.employee_id } : {}),
    ...(row.mobile_number ? { mobileNumber: row.mobile_number } : {}),
    ...(row.designation ? { designation: row.designation } : {}),
    ...(row.department ? { department: row.department } : {}),
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    assignedClasses: Array.isArray(row.assigned_classes) ? row.assigned_classes : [],
    assignedSubjects: Array.isArray(row.assigned_subjects) ? row.assigned_subjects : [],
    ...(row.token_valid_after ? { tokenValidAfter: Number(row.token_valid_after) } : {}),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

export function mapSubjectToRow(s: any) {
  return {
    id: String(s.id),
    name: String(s.name || ''),
    code: String(s.code || ''),
    class_name: String(s.className || ''),
    section: s.section ?? null,
    teacher_id: s.teacherId ?? null,
    teacher_name: s.teacherName ?? null,
    semester: s.semester ?? null,
    created_at: Number(s.createdAt) || Date.now(),
  };
}

export function mapRowToSubject(row: any) {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    className: row.class_name,
    ...(row.section ? { section: row.section } : {}),
    ...(row.teacher_id ? { teacherId: row.teacher_id } : {}),
    ...(row.teacher_name ? { teacherName: row.teacher_name } : {}),
    ...(row.semester ? { semester: row.semester } : {}),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

export function mapAssignmentToRow(a: any) {
  return {
    id: String(a.id),
    teacher_id: String(a.teacherId || ''),
    teacher_name: String(a.teacherName || ''),
    teacher_email: a.teacherEmail ?? null,
    faculty_code: a.facultyCode ?? null,
    class_name: String(a.className || ''),
    section: String(a.section || ''),
    subject: String(a.subject || ''),
    period: String(a.period || 'Period 1'),
    time_slot: String(a.time || ''),
    semester: a.semester ?? null,
    created_at: Number(a.createdAt) || Date.now(),
  };
}

export function mapRowToAssignment(row: any) {
  return {
    id: row.id,
    teacherId: row.teacher_id,
    teacherName: row.teacher_name,
    ...(row.teacher_email ? { teacherEmail: row.teacher_email } : {}),
    ...(row.faculty_code ? { facultyCode: row.faculty_code } : {}),
    className: row.class_name,
    section: row.section,
    subject: row.subject,
    period: row.period,
    time: row.time_slot,
    ...(row.semester ? { semester: row.semester } : {}),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

export function mapAttendanceSessionToRow(sess: any) {
  return {
    id: String(sess.id),
    session_date: String(sess.date || ''),
    class_name: String(sess.className || ''),
    section: String(sess.section || ''),
    subject: String(sess.subject || 'General Lecture'),
    semester: sess.semester ?? null,
    academic_session: sess.academicSession ?? null,
    lecture: String(sess.lecture || 'Period 1'),
    marked_by_user_id: sess.markedByUserId ?? null,
    marked_by_name: sess.markedByName ?? null,
    timestamp: Number(sess.timestamp) || Date.now(),
    updated_at: sess.updatedAt ? Number(sess.updatedAt) : null,
  };
}

export function mapAttendanceRecordsToRows(sess: any) {
  const records = Array.isArray(sess.records) ? sess.records : [];
  const dedup = new Map<string, any>();
  for (const r of records) {
    const roll = String(r.rollNumber || '').trim();
    if (!roll) continue;
    dedup.set(roll.toLowerCase(), {
      session_id: String(sess.id),
      student_id: String(r.studentId || ''),
      college_id: r.collegeId ?? null,
      roll_number: roll,
      student_name: String(r.studentName || ''),
      status: r.status === 'Present' ? 'Present' : 'Absent',
    });
  }
  return Array.from(dedup.values());
}

export function mapRowToAttendanceSession(row: any, records: any[]) {
  return {
    id: row.id,
    date: row.session_date,
    className: row.class_name,
    section: row.section,
    subject: row.subject || 'General Lecture',
    ...(row.semester ? { semester: row.semester } : {}),
    ...(row.academic_session ? { academicSession: row.academic_session } : {}),
    lecture: row.lecture || 'Period 1',
    ...(row.marked_by_user_id ? { markedByUserId: row.marked_by_user_id } : {}),
    ...(row.marked_by_name ? { markedByName: row.marked_by_name } : {}),
    timestamp: Number(row.timestamp) || Date.now(),
    ...(row.updated_at ? { updatedAt: Number(row.updated_at) } : {}),
    records: records.map((r) => ({
      studentId: r.student_id,
      ...(r.college_id ? { collegeId: r.college_id } : {}),
      rollNumber: r.roll_number,
      studentName: r.student_name,
      status: r.status === 'Present' ? 'Present' : 'Absent',
    })),
  };
}

export function mapMedicalToRow(m: any) {
  const cleanGapDays = Math.min(5, Math.max(1, Math.round(Number(m.gapDays) || 1)));
  return {
    id: String(m.id),
    student_id: String(m.studentId || ''),
    college_id: m.collegeId ?? null,
    student_name: String(m.studentName || ''),
    roll_number: String(m.rollNumber || ''),
    class_name: String(m.className || ''),
    section: String(m.section || ''),
    gap_days: cleanGapDays,
    from_date: m.fromDate ?? null,
    to_date: m.toDate ?? null,
    reason: m.reason ?? null,
    remarks: m.remarks ?? null,
    semester: m.semester ?? null,
    academic_session: m.academicSession ?? null,
    status: m.status || 'Approved',
    submitted_by_role: m.submittedByRole ?? null,
    certificate_image: m.certificateImage ?? null,
    file_name: m.fileName ?? null,
    file_size: typeof m.fileSize === 'number' ? m.fileSize : null,
    submitted_at: Number(m.submittedAt) || Date.now(),
    submission_date: m.submissionDate ?? null,
    approved_by: m.approvedBy ?? null,
    reviewed_by_id: m.reviewedById ?? null,
    reviewed_by_name: m.reviewedByName ?? null,
    reviewed_at: m.reviewedAt ? Number(m.reviewedAt) : null,
    review_note: m.reviewNote ?? null,
  };
}

export function mapRowToMedical(row: any) {
  return {
    id: row.id,
    studentId: row.student_id,
    ...(row.college_id ? { collegeId: row.college_id } : {}),
    studentName: row.student_name,
    rollNumber: row.roll_number,
    className: row.class_name,
    section: row.section,
    gapDays: Number(row.gap_days) || 1,
    ...(row.from_date ? { fromDate: row.from_date } : {}),
    ...(row.to_date ? { toDate: row.to_date } : {}),
    ...(row.reason ? { reason: row.reason } : {}),
    ...(row.remarks ? { remarks: row.remarks } : {}),
    ...(row.semester ? { semester: row.semester } : {}),
    ...(row.academic_session ? { academicSession: row.academic_session } : {}),
    status: row.status || 'Approved',
    ...(row.submitted_by_role ? { submittedByRole: row.submitted_by_role } : {}),
    certificateImage: row.certificate_image || '',
    fileName: row.file_name || 'medical-proof.png',
    ...(row.file_size !== null && row.file_size !== undefined ? { fileSize: Number(row.file_size) } : {}),
    submittedAt: Number(row.submitted_at) || Date.now(),
    submissionDate: row.submission_date || '',
    ...(row.approved_by ? { approvedBy: row.approved_by } : {}),
    ...(row.reviewed_by_id ? { reviewedById: row.reviewed_by_id } : {}),
    ...(row.reviewed_by_name ? { reviewedByName: row.reviewed_by_name } : {}),
    ...(row.reviewed_at ? { reviewedAt: Number(row.reviewed_at) } : {}),
    ...(row.review_note ? { reviewNote: row.review_note } : {}),
  };
}

export function mapCorrectionToRow(c: any) {
  return {
    id: String(c.id),
    student_id: String(c.studentId || ''),
    college_id: c.collegeId ?? null,
    student_name: String(c.studentName || ''),
    roll_number: String(c.rollNumber || ''),
    class_name: String(c.className || ''),
    section: String(c.section || ''),
    subject: String(c.subject || ''),
    semester: c.semester ?? null,
    session_date: String(c.date || ''),
    lecture: c.lecture ?? null,
    session_id: c.sessionId ?? null,
    current_status: c.currentStatus === 'Present' ? 'Present' : 'Absent',
    requested_status: c.requestedStatus === 'Absent' ? 'Absent' : 'Present',
    reason: String(c.reason || ''),
    attachment_data: c.attachmentData ?? null,
    attachment_name: c.attachmentName ?? null,
    requested_by_id: c.requestedById ?? null,
    requested_by_name: c.requestedByName ?? null,
    requested_by_role: c.requestedByRole ?? null,
    status: c.status || 'Pending',
    reviewed_by: c.reviewedBy ?? null,
    reviewed_by_name: c.reviewedByName ?? null,
    reviewed_at: c.reviewedAt ? Number(c.reviewedAt) : null,
    review_note: c.reviewNote ?? null,
    created_at: Number(c.createdAt) || Date.now(),
    updated_at: c.updatedAt ? Number(c.updatedAt) : null,
  };
}

export function mapRowToCorrection(row: any) {
  return {
    id: row.id,
    studentId: row.student_id,
    ...(row.college_id ? { collegeId: row.college_id } : {}),
    studentName: row.student_name,
    rollNumber: row.roll_number,
    className: row.class_name,
    section: row.section,
    subject: row.subject,
    ...(row.semester ? { semester: row.semester } : {}),
    date: row.session_date,
    ...(row.lecture ? { lecture: row.lecture } : {}),
    ...(row.session_id ? { sessionId: row.session_id } : {}),
    currentStatus: row.current_status,
    requestedStatus: row.requested_status,
    reason: row.reason,
    ...(row.attachment_data ? { attachmentData: row.attachment_data } : {}),
    ...(row.attachment_name ? { attachmentName: row.attachment_name } : {}),
    ...(row.requested_by_id ? { requestedById: row.requested_by_id } : {}),
    ...(row.requested_by_name ? { requestedByName: row.requested_by_name } : {}),
    ...(row.requested_by_role ? { requestedByRole: row.requested_by_role } : {}),
    status: row.status || 'Pending',
    ...(row.reviewed_by ? { reviewedBy: row.reviewed_by } : {}),
    ...(row.reviewed_by_name ? { reviewedByName: row.reviewed_by_name } : {}),
    ...(row.reviewed_at ? { reviewedAt: Number(row.reviewed_at) } : {}),
    ...(row.review_note ? { reviewNote: row.review_note } : {}),
    createdAt: Number(row.created_at) || Date.now(),
    ...(row.updated_at ? { updatedAt: Number(row.updated_at) } : {}),
  };
}

export function mapAuditLogToRow(a: any) {
  return {
    id: String(a.id),
    actor_id: String(a.actorId || ''),
    actor_name: String(a.actorName || ''),
    actor_role: String(a.actorRole || 'hod'),
    action: String(a.action || ''),
    entity_type: String(a.entityType || 'settings'),
    entity_id: String(a.entityId || ''),
    target_label: String(a.targetLabel || ''),
    previous_value: String(a.previousValue || ''),
    new_value: String(a.newValue || ''),
    timestamp: Number(a.timestamp) || Date.now(),
  };
}

export function mapRowToAuditLog(row: any) {
  return {
    id: row.id,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    targetLabel: row.target_label,
    previousValue: row.previous_value,
    newValue: row.new_value,
    timestamp: Number(row.timestamp) || Date.now(),
  };
}

export function mapNotificationToRow(n: any) {
  return {
    id: String(n.id),
    recipient_user_id: n.recipientUserId ?? null,
    recipient_role: n.recipientRole ?? null,
    title: String(n.title || ''),
    message: String(n.message || ''),
    type: n.type || 'info',
    read: Boolean(n.read),
    created_at: Number(n.createdAt) || Date.now(),
  };
}

export function mapRowToNotification(row: any) {
  return {
    id: row.id,
    ...(row.recipient_user_id ? { recipientUserId: row.recipient_user_id } : {}),
    ...(row.recipient_role ? { recipientRole: row.recipient_role } : {}),
    title: row.title,
    message: row.message,
    type: row.type || 'info',
    read: Boolean(row.read),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

export function mapAlertToRow(al: any) {
  return {
    id: String(al.id),
    student_id: al.studentId ?? null,
    college_id: al.collegeId ?? null,
    student_name: al.studentName ?? null,
    student_email: al.studentEmail ?? null,
    teacher_id: al.teacherId ?? null,
    teacher_name: al.teacherName ?? null,
    teacher_email: al.teacherEmail ?? null,
    percentage: al.percentage !== undefined ? Number(al.percentage) : null,
    subject_summary: al.subjectSummary ?? null,
    message: String(al.message || ''),
    delivery_method: al.deliveryMethod ?? null,
    sent_at: Number(al.sentAt) || Date.now(),
  };
}

export function mapRowToAlert(row: any) {
  return {
    id: row.id,
    studentId: row.student_id || '',
    collegeId: row.college_id || '',
    studentName: row.student_name || '',
    ...(row.student_email ? { studentEmail: row.student_email } : {}),
    teacherId: row.teacher_id || '',
    teacherName: row.teacher_name || '',
    teacherEmail: row.teacher_email || '',
    percentage: Number(row.percentage) || 0,
    subjectSummary: row.subject_summary || '',
    message: row.message,
    deliveryMethod: row.delivery_method || 'system-dispatch',
    sentAt: Number(row.sent_at) || Date.now(),
  };
}

export function mapPasswordResetToRow(pr: PasswordResetEntry) {
  return {
    key: String(pr.key),
    type: pr.type ?? null,
    user_id: String(pr.userId),
    email: pr.email ?? null,
    role: pr.role,
    otp_hash: pr.otpHash ?? null,
    otp_salt: pr.otpSalt ?? null,
    link_token_hash: pr.linkTokenHash ?? null,
    expires_at: Number(pr.expiresAt) || 0,
    attempts: Number(pr.attempts) || 0,
    reset_token: pr.resetToken ?? null,
    reset_expires_at: pr.resetExpiresAt ? Number(pr.resetExpiresAt) : null,
    created_at: Number(pr.createdAt) || Date.now(),
  };
}

export function mapRowToPasswordReset(row: any): PasswordResetEntry {
  return {
    key: row.key,
    ...(row.type ? { type: row.type } : {}),
    userId: row.user_id,
    email: row.email || '',
    role: row.role,
    ...(row.otp_hash ? { otpHash: row.otp_hash } : {}),
    ...(row.otp_salt ? { otpSalt: row.otp_salt } : {}),
    ...(row.link_token_hash ? { linkTokenHash: row.link_token_hash } : {}),
    expiresAt: Number(row.expires_at) || 0,
    attempts: Number(row.attempts) || 0,
    ...(row.reset_token ? { resetToken: row.reset_token } : {}),
    ...(row.reset_expires_at ? { resetExpiresAt: Number(row.reset_expires_at) } : {}),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

// ---------------- PAGINATED FETCH & ENTITY DIFF HELPERS ----------------

export async function fetchAllRows(
  client: SupabaseClient,
  table: string,
  orderBy?: { column: string; ascending: boolean }
): Promise<any[]> {
  const pageSize = 1000;
  let from = 0;
  const allRows: any[] = [];

  while (true) {
    let query = client.from(table).select('*').range(from, from + pageSize - 1);
    if (orderBy) {
      query = query.order(orderBy.column, { ascending: orderBy.ascending });
    }
    const { data, error } = await query;
    if (error) {
      throw new Error(`Supabase select failed on "${table}": ${error.message} (${error.code || 'ERR'})`);
    }
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

function stableJsonStringify(obj: unknown): string {
  return JSON.stringify(obj);
}

export function computeCollectionDiff<T extends Record<string, any>>(
  prevList: T[],
  nextList: T[],
  getKey: (item: T) => string,
  mapToRow: (item: T) => Record<string, any>
): { upserts: Record<string, any>[]; deletedKeys: string[] } {
  const prevRowByKey = new Map<string, string>();
  for (const item of prevList || []) {
    const k = getKey(item);
    prevRowByKey.set(k, stableJsonStringify(mapToRow(item)));
  }

  const nextKeys = new Set<string>();
  const upserts: Record<string, any>[] = [];

  for (const item of nextList || []) {
    const k = getKey(item);
    nextKeys.add(k);
    const row = mapToRow(item);
    const serialized = stableJsonStringify(row);
    if (prevRowByKey.get(k) !== serialized) {
      upserts.push(row);
    }
  }

  const deletedKeys: string[] = [];
  for (const k of prevRowByKey.keys()) {
    if (!nextKeys.has(k)) {
      deletedKeys.push(k);
    }
  }

  return { upserts, deletedKeys };
}

async function batchDeleteByColumn(
  client: SupabaseClient,
  table: string,
  column: string,
  keys: string[]
): Promise<void> {
  if (keys.length === 0) return;
  const chunkSize = 200;
  for (let i = 0; i < keys.length; i += chunkSize) {
    const chunk = keys.slice(i, i + chunkSize);
    const { error } = await client.from(table).delete().in(column, chunk);
    if (error) {
      throw new Error(`Supabase delete failed on "${table}": ${error.message} (${error.code || 'ERR'})`);
    }
  }
}

async function batchUpsertRows(
  client: SupabaseClient,
  table: string,
  rows: Record<string, any>[],
  onConflict: string
): Promise<void> {
  if (rows.length === 0) return;
  const chunkSize = 200;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await client.from(table).upsert(chunk, { onConflict });
    if (error) {
      const missingNewUserCols =
        table === 'users' &&
        (error.code === 'PGRST204' || error.code === '42703') &&
        /(mobile_number|employee_id)/i.test(error.message || '');
      if (missingNewUserCols) {
        const hasHodExtraFields = chunk.some(
          (r) => Boolean(r.mobile_number) || Boolean(r.employee_id)
        );
        if (!hasHodExtraFields) {
          const legacyChunk = chunk.map(({ mobile_number: _m, employee_id: _e, ...rest }) => rest);
          const { error: retryErr } = await client.from(table).upsert(legacyChunk, { onConflict });
          if (!retryErr) continue;
        } else {
          const schemaErr: any = new Error(
            'Supabase schema update required: run supabase/migrations/002_hod_registration_fields.sql in Supabase SQL Editor to add mobile_number and employee_id columns.'
          );
          schemaErr.code = error.code;
          throw schemaErr;
        }
      }
      const wrapped: any = new Error(
        `Supabase upsert failed on "${table}": ${error.message} (${error.code || 'ERR'})`
      );
      wrapped.code = error.code;
      wrapped.details = error.details;
      throw wrapped;
    }
  }
}

// ---------------- PRIMARY RUNTIME OPERATIONS ----------------

export async function loadDatabaseFromSupabase(): Promise<DatabaseSchema> {
  const client = getSupabaseAdminClient();
  if (!client) {
    throw new Error('Supabase admin client is not configured.');
  }

  const now = Date.now();
  const [
    settingsRes,
    profRows,
    classRows,
    studentRows,
    userRows,
    subjectRows,
    assignmentRows,
    attendanceRows,
    attendanceRecordRows,
    medicalRows,
    correctionRows,
    auditRows,
    notifRows,
    alertRows,
    resetRows,
  ] = await Promise.all([
    client.from('academic_settings').select('*').eq('id', 1).maybeSingle(),
    fetchAllRows(client, 'professors', { column: 'created_at', ascending: true }),
    fetchAllRows(client, 'classes', { column: 'created_at', ascending: true }),
    fetchAllRows(client, 'students', { column: 'created_at', ascending: true }),
    fetchAllRows(client, 'users', { column: 'created_at', ascending: true }),
    fetchAllRows(client, 'subjects', { column: 'created_at', ascending: true }),
    fetchAllRows(client, 'assignments', { column: 'created_at', ascending: false }),
    fetchAllRows(client, 'attendance', { column: 'timestamp', ascending: true }),
    fetchAllRows(client, 'attendance_records'),
    fetchAllRows(client, 'medical_certificates', { column: 'submitted_at', ascending: false }),
    fetchAllRows(client, 'attendance_corrections', { column: 'created_at', ascending: false }),
    fetchAllRows(client, 'audit_logs', { column: 'timestamp', ascending: false }),
    fetchAllRows(client, 'notifications', { column: 'created_at', ascending: false }),
    fetchAllRows(client, 'alert_history', { column: 'sent_at', ascending: false }),
    fetchAllRows(client, 'password_resets', { column: 'created_at', ascending: false }),
  ]);

  if (settingsRes.error) {
    throw new Error(`Supabase settings load failed: ${settingsRes.error.message}`);
  }

  const defaultSettings = createDefaultSettings();
  const rawSettings = settingsRes.data;
  const settings: AcademicSettings = rawSettings
    ? {
        academicYear: rawSettings.academic_year || defaultSettings.academicYear,
        defaultAdmissionYear: rawSettings.default_admission_year || defaultSettings.defaultAdmissionYear,
        branchCodes:
          rawSettings.branch_codes && typeof rawSettings.branch_codes === 'object'
            ? { ...DEFAULT_BRANCH_CODES, ...rawSettings.branch_codes }
            : defaultSettings.branchCodes,
        attendanceThreshold: Number(rawSettings.attendance_threshold) || 75,
      }
    : defaultSettings;

  const recordsBySession = new Map<string, any[]>();
  for (const rec of attendanceRecordRows) {
    const arr = recordsBySession.get(rec.session_id) || [];
    arr.push(rec);
    recordsBySession.set(rec.session_id, arr);
  }

  const activeResets = resetRows
    .map(mapRowToPasswordReset)
    .filter(
      (entry) =>
        (entry.expiresAt && entry.expiresAt > now) ||
        (entry.resetExpiresAt && entry.resetExpiresAt > now)
    );

  return {
    users: userRows.map(mapRowToUser),
    students: studentRows.map(mapRowToStudent),
    classes: classRows.map(mapRowToClass),
    subjects: subjectRows.map(mapRowToSubject),
    professors: profRows.map(mapRowToProfessor),
    assignments: assignmentRows.map(mapRowToAssignment),
    attendance: attendanceRows.map((row) =>
      mapRowToAttendanceSession(row, recordsBySession.get(row.id) || [])
    ),
    medicalCertificates: medicalRows.map(mapRowToMedical),
    attendanceCorrections: correctionRows.map(mapRowToCorrection),
    auditLogs: auditRows.map(mapRowToAuditLog),
    notifications: notifRows.map(mapRowToNotification),
    alertHistory: alertRows.map(mapRowToAlert),
    passwordResets: activeResets,
    settings,
  };
}

export async function persistDiffToSupabase(
  nextDb: DatabaseSchema,
  prevDb: DatabaseSchema,
  _context = 'mutation'
): Promise<number> {
  const client = getSupabaseAdminClient();
  if (!client) {
    throw new Error('Supabase admin client is not configured.');
  }

  const settingsChanged =
    stableJsonStringify(nextDb.settings) !== stableJsonStringify(prevDb.settings);

  const profDiff = computeCollectionDiff(
    prevDb.professors,
    nextDb.professors,
    (p) => String(p.id),
    mapProfessorToRow
  );
  const classDiff = computeCollectionDiff(
    prevDb.classes,
    nextDb.classes,
    (c) => String(c.id),
    mapClassToRow
  );
  const studentDiff = computeCollectionDiff(
    prevDb.students,
    nextDb.students,
    (s) => String(s.id),
    mapStudentToRow
  );
  const userDiff = computeCollectionDiff(
    prevDb.users,
    nextDb.users,
    (u) => String(u.id),
    mapUserToRow
  );
  const subjectDiff = computeCollectionDiff(
    prevDb.subjects,
    nextDb.subjects,
    (s) => String(s.id),
    mapSubjectToRow
  );
  const assignmentDiff = computeCollectionDiff(
    prevDb.assignments,
    nextDb.assignments,
    (a) => String(a.id),
    mapAssignmentToRow
  );
  const attendanceMetaDiff = computeCollectionDiff(
    prevDb.attendance,
    nextDb.attendance,
    (s) => String(s.id),
    mapAttendanceSessionToRow
  );
  const medicalDiff = computeCollectionDiff(
    prevDb.medicalCertificates,
    nextDb.medicalCertificates,
    (m) => String(m.id),
    mapMedicalToRow
  );
  const correctionDiff = computeCollectionDiff(
    prevDb.attendanceCorrections,
    nextDb.attendanceCorrections,
    (c) => String(c.id),
    mapCorrectionToRow
  );
  const auditDiff = computeCollectionDiff(
    prevDb.auditLogs,
    nextDb.auditLogs,
    (a) => String(a.id),
    mapAuditLogToRow
  );
  const notifDiff = computeCollectionDiff(
    prevDb.notifications,
    nextDb.notifications,
    (n) => String(n.id),
    mapNotificationToRow
  );
  const alertDiff = computeCollectionDiff(
    prevDb.alertHistory,
    nextDb.alertHistory,
    (al) => String(al.id),
    mapAlertToRow
  );
  const resetDiff = computeCollectionDiff(
    prevDb.passwordResets,
    nextDb.passwordResets,
    (pr) => String(pr.key),
    mapPasswordResetToRow
  );

  // Detect attendance sessions whose records array changed
  const prevRecordsBySession = new Map<string, string>();
  for (const s of prevDb.attendance || []) {
    prevRecordsBySession.set(String(s.id), stableJsonStringify(mapAttendanceRecordsToRows(s)));
  }
  const modifiedRecordSessionIds: string[] = [];
  const attendanceRecordUpserts: Record<string, any>[] = [];
  for (const s of nextDb.attendance || []) {
    const sid = String(s.id);
    const rows = mapAttendanceRecordsToRows(s);
    if (prevRecordsBySession.get(sid) !== stableJsonStringify(rows)) {
      modifiedRecordSessionIds.push(sid);
      attendanceRecordUpserts.push(...rows);
    }
  }

  // 1. Deletions in reverse foreign-key dependency order
  await batchDeleteByColumn(client, 'password_resets', 'key', resetDiff.deletedKeys);
  await batchDeleteByColumn(client, 'alert_history', 'id', alertDiff.deletedKeys);
  await batchDeleteByColumn(client, 'notifications', 'id', notifDiff.deletedKeys);
  await batchDeleteByColumn(client, 'audit_logs', 'id', auditDiff.deletedKeys);
  await batchDeleteByColumn(client, 'attendance_corrections', 'id', correctionDiff.deletedKeys);
  await batchDeleteByColumn(client, 'medical_certificates', 'id', medicalDiff.deletedKeys);
  if (modifiedRecordSessionIds.length > 0) {
    await batchDeleteByColumn(client, 'attendance_records', 'session_id', modifiedRecordSessionIds);
  }
  await batchDeleteByColumn(client, 'attendance', 'id', attendanceMetaDiff.deletedKeys);
  await batchDeleteByColumn(client, 'assignments', 'id', assignmentDiff.deletedKeys);
  await batchDeleteByColumn(client, 'subjects', 'id', subjectDiff.deletedKeys);
  await batchDeleteByColumn(client, 'users', 'id', userDiff.deletedKeys);
  await batchDeleteByColumn(client, 'students', 'id', studentDiff.deletedKeys);
  await batchDeleteByColumn(client, 'classes', 'id', classDiff.deletedKeys);
  await batchDeleteByColumn(client, 'professors', 'id', profDiff.deletedKeys);

  // 2. Upserts in forward foreign-key dependency order
  let mutatedBytes = 0;
  if (settingsChanged) {
    const row = {
      id: 1,
      academic_year: nextDb.settings.academicYear,
      default_admission_year: nextDb.settings.defaultAdmissionYear,
      branch_codes: nextDb.settings.branchCodes,
      attendance_threshold: nextDb.settings.attendanceThreshold,
      updated_at: Date.now(),
    };
    await batchUpsertRows(client, 'academic_settings', [row], 'id');
    mutatedBytes += Buffer.byteLength(JSON.stringify(row), 'utf-8');
  }

  const upsertSteps: Array<[string, Record<string, any>[], string]> = [
    ['professors', profDiff.upserts, 'id'],
    ['classes', classDiff.upserts, 'id'],
    ['students', studentDiff.upserts, 'id'],
    ['users', userDiff.upserts, 'id'],
    ['subjects', subjectDiff.upserts, 'id'],
    ['assignments', assignmentDiff.upserts, 'id'],
    ['attendance', attendanceMetaDiff.upserts, 'id'],
    ['attendance_records', attendanceRecordUpserts, 'session_id,roll_number'],
    ['medical_certificates', medicalDiff.upserts, 'id'],
    ['attendance_corrections', correctionDiff.upserts, 'id'],
    ['audit_logs', auditDiff.upserts, 'id'],
    ['notifications', notifDiff.upserts, 'id'],
    ['alert_history', alertDiff.upserts, 'id'],
    ['password_resets', resetDiff.upserts, 'key'],
  ];

  for (const [table, rows, conflictCol] of upsertSteps) {
    if (rows.length > 0) {
      await batchUpsertRows(client, table, rows, conflictCol);
      mutatedBytes += Buffer.byteLength(JSON.stringify(rows), 'utf-8');
    }
  }

  return mutatedBytes;
}

// ---------------- SESSION SECRET & TOKEN REVOCATION IN SUPABASE ----------------

export async function resolveSupabaseSessionSecret(fallbackSecret: string): Promise<string> {
  const client = getSupabaseAdminClient();
  if (!client) return fallbackSecret;
  try {
    const { data, error } = await client
      .from('app_secrets')
      .select('session_secret')
      .eq('id', 1)
      .maybeSingle();
    if (!error && data?.session_secret && String(data.session_secret).length >= 32) {
      return String(data.session_secret);
    }
    if (!error && !data) {
      await client
        .from('app_secrets')
        .upsert({ id: 1, session_secret: fallbackSecret, updated_at: Date.now() }, { onConflict: 'id' });
    }
  } catch {
    // Table may not exist yet before schema SQL runs; fall back safely
  }
  return fallbackSecret;
}

export async function revokeTokenInSupabase(tokenHash: string, expiresAt: number): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;
  try {
    const now = Date.now();
    await client.from('revoked_tokens').delete().lt('expires_at', now);
    await client
      .from('revoked_tokens')
      .upsert({ token_hash: tokenHash, expires_at: expiresAt }, { onConflict: 'token_hash' });
  } catch (err) {
    console.warn('[SUPABASE_WARN] Could not persist token revocation:', (err as any)?.message || err);
  }
}

export async function isTokenRevokedInSupabase(tokenHash: string): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  try {
    const { data, error } = await client
      .from('revoked_tokens')
      .select('expires_at')
      .eq('token_hash', tokenHash)
      .maybeSingle();
    if (error || !data) return false;
    return Number(data.expires_at) >= Date.now();
  } catch {
    return false;
  }
}

// ---------------- HEALTH & WRITE PROBE ----------------

export async function checkSupabaseConnection(): Promise<{
  connected: boolean;
  schemaReady: boolean;
  latencyMs: number;
  error?: string;
}> {
  const started = Date.now();
  const client = getSupabaseAdminClient();
  if (!client) {
    const diag = getSupabaseEnvDiagnostics();
    return {
      connected: false,
      schemaReady: false,
      latencyMs: Date.now() - started,
      error: `Missing server credentials: ${diag.missingEnvVars.join(', ')}`,
    };
  }
  try {
    const { error } = await client.from('academic_settings').select('id').eq('id', 1).maybeSingle();
    const latencyMs = Date.now() - started;
    if (error) {
      const schemaMissing = error.code === '42P01' || /relation .* does not exist/i.test(error.message);
      const permissionDenied = error.code === '42501' || /permission denied/i.test(error.message);
      const diag = getSupabaseEnvDiagnostics();
      return {
        connected: !schemaMissing,
        schemaReady: false,
        latencyMs,
        error: schemaMissing
          ? 'Supabase connected, but PostgreSQL tables are not initialized. Run supabase/migrations/001_initial_schema.sql in Supabase SQL Editor.'
          : permissionDenied
          ? diag.hasPublishableKeyInServiceSlot
            ? 'Supabase permission denied (42501): SUPABASE_SERVICE_ROLE_KEY is currently set to a Publishable/Anon key. Replace it with your server-only service_role (or sb_secret_...) key.'
            : 'Supabase permission denied (42501): verify SUPABASE_SERVICE_ROLE_KEY is your server-only Service Role / Secret key and run supabase/migrations/001_initial_schema.sql & 002_hod_registration_fields.sql in Supabase SQL Editor.'
          : `${error.message} (${error.code || 'ERR'})`,
      };
    }
    return { connected: true, schemaReady: true, latencyMs };
  } catch (err: any) {
    return {
      connected: false,
      schemaReady: false,
      latencyMs: Date.now() - started,
      error: err?.message || 'Failed to connect to Supabase PostgreSQL.',
    };
  }
}

export async function runSupabaseWriteProbe(): Promise<{
  success: boolean;
  latencyMs: number;
  updatedAt?: number;
  error?: string;
}> {
  const started = Date.now();
  const client = getSupabaseAdminClient();
  if (!client) {
    return { success: false, latencyMs: 0, error: 'Supabase credentials are not configured.' };
  }
  try {
    const probeTs = Date.now();
    const { data: existing, error: readErr } = await client
      .from('academic_settings')
      .select('id, academic_year, default_admission_year, branch_codes, attendance_threshold')
      .eq('id', 1)
      .maybeSingle();
    if (readErr) {
      return { success: false, latencyMs: Date.now() - started, error: readErr.message };
    }

    const defaults = createDefaultSettings();
    const payload = existing
      ? { ...existing, updated_at: probeTs }
      : {
          id: 1,
          academic_year: defaults.academicYear,
          default_admission_year: defaults.defaultAdmissionYear,
          branch_codes: defaults.branchCodes,
          attendance_threshold: defaults.attendanceThreshold,
          updated_at: probeTs,
        };

    const { error: writeErr } = await client
      .from('academic_settings')
      .upsert(payload, { onConflict: 'id' });
    if (writeErr) {
      return { success: false, latencyMs: Date.now() - started, error: writeErr.message };
    }

    const { data: verify, error: verifyErr } = await client
      .from('academic_settings')
      .select('updated_at')
      .eq('id', 1)
      .maybeSingle();
    if (verifyErr || Number(verify?.updated_at) !== probeTs) {
      return {
        success: false,
        latencyMs: Date.now() - started,
        error: verifyErr?.message || 'Probe read-after-write mismatch.',
      };
    }

    return { success: true, latencyMs: Date.now() - started, updatedAt: probeTs };
  } catch (err: any) {
    return {
      success: false,
      latencyMs: Date.now() - started,
      error: err?.message || 'Supabase write probe failed.',
    };
  }
}
