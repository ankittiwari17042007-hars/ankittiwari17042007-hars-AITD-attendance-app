import {
  Professor,
  Student,
  ClassItem,
  SubjectItem,
  AttendanceSession,
  CurrentUser,
  UserRole,
  MedicalCertificateRecord,
  AttendanceColorCategory,
  AttendanceRiskStatus,
  AttendanceCorrectionRequest,
  AuditLogEntry,
  AppNotification,
  StudentDashboardPayload,
  AcademicSettings,
  TeachingAssignment,
  AlertHistoryRecord,
  SubjectAttendanceSummary,
} from '../types';
import {
  requestDatabasePasswordResetOtp,
  verifyDatabasePasswordResetOtp,
  updatePasswordAfterOtpVerification,
} from './auth';

// In-memory session token (never persisted to localStorage or sessionStorage)
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

// ---------------- DATABASE WRITE INTERCEPTION & DIAGNOSTIC LOGGING ----------------

export interface DbWriteLogEntry {
  id: string;
  timestamp: number;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  endpoint: string;
  operation: string;
  payload: unknown;
  status: number | null;
  ok: boolean;
  durationMs: number;
  responseSummary?: unknown;
  error?: string;
  errorDetail?: string;
}

const MAX_DB_WRITE_LOGS = 50;
const dbWriteLogHistory: DbWriteLogEntry[] = [];

const SENSITIVE_LOG_KEYS = new Set([
  'password',
  'newPassword',
  'confirmPassword',
  'currentPassword',
  'resetToken',
  'token',
  'otp',
]);

function sanitizeLogValue(value: unknown, keyName?: string, depth = 0): unknown {
  if (keyName && SENSITIVE_LOG_KEYS.has(keyName)) {
    return '[REDACTED]';
  }
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > 120) {
      return `[data-url ${value.length} chars]`;
    }
    if (value.length > 500) {
      return `${value.slice(0, 200)}... [${value.length} chars]`;
    }
    return value;
  }
  if (typeof value !== 'object') return value;
  if (depth >= 4) return '[Nested Object]';
  if (Array.isArray(value)) {
    if (value.length > 25) {
      return [...value.slice(0, 10).map((item) => sanitizeLogValue(item, undefined, depth + 1)), `... (+${value.length - 10} more items)`];
    }
    return value.map((item) => sanitizeLogValue(item, undefined, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = sanitizeLogValue(v, k, depth + 1);
  }
  return out;
}

export function getDbWriteLogs(): DbWriteLogEntry[] {
  return [...dbWriteLogHistory];
}

export function clearDbWriteLogs(): void {
  dbWriteLogHistory.length = 0;
}

/**
 * Outputs detailed database write interception diagnostics to the browser console
 * (payload, endpoint, HTTP status, duration, and any resulting errors).
 */
export function logDatabaseWrite(entry: DbWriteLogEntry): void {
  dbWriteLogHistory.unshift(entry);
  if (dbWriteLogHistory.length > MAX_DB_WRITE_LOGS) {
    dbWriteLogHistory.length = MAX_DB_WRITE_LOGS;
  }

  const label = `[DB WRITE ${entry.ok ? 'OK' : 'FAILED'}] ${entry.method} ${entry.endpoint} (${entry.operation}) • ${entry.status ?? 'NETWORK_ERR'} • ${entry.durationMs}ms`;
  const details = {
    timestamp: new Date(entry.timestamp).toISOString(),
    operation: entry.operation,
    method: entry.method,
    endpoint: entry.endpoint,
    status: entry.status,
    durationMs: entry.durationMs,
    payload: entry.payload,
    responseSummary: entry.responseSummary,
    ...(entry.error ? { error: entry.error } : {}),
    ...(entry.errorDetail ? { errorDetail: entry.errorDetail } : {}),
  };

  if (entry.ok) {
    console.info(label, details);
  } else {
    console.error(label, details);
  }
}

async function parseApiJsonSafe(res: Response, operation: string): Promise<any> {
  const rawText = await res.text();
  try {
    return rawText ? JSON.parse(rawText) : {};
  } catch (parseErr) {
    console.error(`[Storage API Error] Non-JSON response for ${operation}`, {
      status: res.status,
      statusText: res.statusText,
      bodySnippet: rawText.slice(0, 300),
      parseErr,
    });
    return {
      success: false,
      error: `Server returned an unexpected response (${res.status} ${res.statusText || 'Error'}).`,
    };
  }
}

export async function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  return fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
}

/**
 * Central interceptor for all database write operations (POST, PUT, PATCH, DELETE).
 * Logs the outgoing payload and any resulting HTTP, parsing, or persistence errors.
 */
export async function executeDatabaseWrite<T = Record<string, any>>(params: {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  operation: string;
  payload?: unknown;
}): Promise<{
  res: Response | null;
  data: T & { success?: boolean; error?: string; errorDetail?: string };
  logEntry: DbWriteLogEntry;
}> {
  const startedAt = Date.now();
  const sanitizedPayload =
    params.payload !== undefined ? sanitizeLogValue(params.payload) : undefined;

  try {
    const res = await apiFetch(params.url, {
      method: params.method,
      body: params.payload !== undefined ? JSON.stringify(params.payload) : undefined,
    });
    const data = await parseApiJsonSafe(res, `${params.method} ${params.url}`);
    const ok = res.ok && data?.success !== false;

    const entry: DbWriteLogEntry = {
      id: `dbw_${startedAt}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: startedAt,
      method: params.method,
      endpoint: params.url,
      operation: params.operation,
      payload: sanitizedPayload,
      status: res.status,
      ok,
      durationMs: Date.now() - startedAt,
      responseSummary: {
        success: data?.success,
        ...(data?.student ? { studentId: data.student.id, collegeId: data.student.collegeId } : {}),
        ...(Array.isArray(data?.students) ? { totalStudentsReturned: data.students.length } : {}),
        ...(data?.session ? { sessionId: data.session.id } : {}),
        ...(data?.record ? { recordId: data.record.id } : {}),
        ...(data?.message ? { message: data.message } : {}),
      },
      error: !ok ? data?.error || `HTTP ${res.status} ${res.statusText || 'Error'}` : undefined,
      errorDetail: !ok ? data?.errorDetail : undefined,
    };

    logDatabaseWrite(entry);
    return { res, data, logEntry: entry };
  } catch (err: any) {
    const message = err?.message || 'Network or runtime failure during database write.';
    const entry: DbWriteLogEntry = {
      id: `dbw_${startedAt}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: startedAt,
      method: params.method,
      endpoint: params.url,
      operation: params.operation,
      payload: sanitizedPayload,
      status: null,
      ok: false,
      durationMs: Date.now() - startedAt,
      error: message,
      errorDetail: err?.stack ? String(err.stack).split('\n')[0] : undefined,
    };
    logDatabaseWrite(entry);
    return {
      res: null,
      data: { success: false, error: message } as T & { success?: boolean; error?: string; errorDetail?: string },
      logEntry: entry,
    };
  }
}

const DEFAULT_SETTINGS: AcademicSettings = {
  academicYear: '2026-27',
  defaultAdmissionYear: '26',
  branchCodes: {
    CSE: 'CS',
    ECE: 'EC',
    ME: 'ME',
    EE: 'EE',
    CE: 'CE',
    'AI/ML': 'AIML',
    AIML: 'AIML',
    IT: 'IT',
  },
  attendanceThreshold: 75,
};

// Unified Global Student Database Schema & Store
export type UnifiedStudentRecord = Student;

interface GlobalStudentDatabaseStore {
  recordsById: Map<string, UnifiedStudentRecord>;
  orderedRecords: UnifiedStudentRecord[];
  lastSyncedAt: number | null;
  syncStatus: 'idle' | 'synced' | 'error';
}

const globalStudentDatabase: GlobalStudentDatabaseStore = {
  recordsById: new Map<string, UnifiedStudentRecord>(),
  orderedRecords: [],
  lastSyncedAt: null,
  syncStatus: 'idle',
};

export function normalizeGlobalStudentRecord(raw: Partial<Student>): UnifiedStudentRecord {
  const className = String(raw.className || raw.branch || 'CSE').trim();
  const branch = String(raw.branch || className || 'CSE').trim();
  const section = String(raw.section || 'A').trim().toUpperCase();
  const rollNumber = String(raw.rollNumber || '').trim();
  const admissionYear = raw.admissionYear
    ? String(raw.admissionYear).trim()
    : cachedSettings.defaultAdmissionYear || '26';
  const collegeId = raw.collegeId
    ? String(raw.collegeId).trim().toUpperCase()
    : formatCollegeIdPreview(admissionYear, branch || className, rollNumber, cachedSettings);

  return {
    id: String(raw.id || `std_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    collegeId,
    name: String(raw.name || '').trim(),
    rollNumber,
    className,
    section,
    admissionYear,
    year: raw.year ? String(raw.year).trim() : undefined,
    email: raw.email ? String(raw.email).trim().toLowerCase() : undefined,
    course: raw.course ? String(raw.course).trim() : 'B.Tech',
    branch,
    semester: raw.semester ? String(raw.semester).trim() : 'Semester 1',
    status: raw.status === 'Inactive' ? 'Inactive' : 'Active',
    createdAt: typeof raw.createdAt === 'number' && raw.createdAt > 0 ? raw.createdAt : Date.now(),
  };
}

function setGlobalStudentDatabaseRecords(
  rawList: Partial<Student>[],
  syncStatus: 'idle' | 'synced' | 'error' = 'synced'
): void {
  const normalized = sortStudentsByRollNumber(rawList.map(normalizeGlobalStudentRecord));
  globalStudentDatabase.recordsById = new Map(normalized.map((s) => [s.id, s]));
  globalStudentDatabase.orderedRecords = normalized;
  globalStudentDatabase.syncStatus = syncStatus;
  if (syncStatus === 'synced') {
    globalStudentDatabase.lastSyncedAt = Date.now();
  }
}

function upsertGlobalStudentDatabaseRecord(raw: Partial<Student>): UnifiedStudentRecord {
  const normalized = normalizeGlobalStudentRecord(raw);
  globalStudentDatabase.recordsById.set(normalized.id, normalized);
  globalStudentDatabase.orderedRecords = sortStudentsByRollNumber(
    Array.from(globalStudentDatabase.recordsById.values())
  );
  return normalized;
}

function removeGlobalStudentDatabaseRecord(id: string): void {
  globalStudentDatabase.recordsById.delete(id);
  globalStudentDatabase.orderedRecords = sortStudentsByRollNumber(
    Array.from(globalStudentDatabase.recordsById.values())
  );
}

// In-memory authorized workspace caches (populated strictly from authenticated backend responses)
let cachedCurrentUser: CurrentUser | null = null;
let cachedProfessors: Professor[] = [];
let cachedClasses: ClassItem[] = [];
let cachedSubjects: SubjectItem[] = [];
let cachedAssignments: TeachingAssignment[] = [];
let cachedAttendance: AttendanceSession[] = [];
let cachedMedicalCertificates: MedicalCertificateRecord[] = [];
let cachedCorrections: AttendanceCorrectionRequest[] = [];
let cachedAuditLogs: AuditLogEntry[] = [];
let cachedNotifications: AppNotification[] = [];
let cachedAlertHistory: AlertHistoryRecord[] = [];
let cachedSettings: AcademicSettings = { ...DEFAULT_SETTINGS, branchCodes: { ...DEFAULT_SETTINGS.branchCodes } };

export const DATA_SYNC_EVENT = 'aitd_kanpur_data_updated';

export function notifyDataChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DATA_SYNC_EVENT));
  }
}

export function subscribeToDataChanges(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handler = () => callback();
  window.addEventListener(DATA_SYNC_EVENT, handler);
  return () => {
    window.removeEventListener(DATA_SYNC_EVENT, handler);
  };
}

export function clearAllStoredData(): void {
  memoryAuthToken = null;
  cachedCurrentUser = null;
  cachedProfessors = [];
  setGlobalStudentDatabaseRecords([], 'idle');
  globalStudentDatabase.lastSyncedAt = null;
  cachedClasses = [];
  cachedSubjects = [];
  cachedAssignments = [];
  cachedAttendance = [];
  cachedMedicalCertificates = [];
  cachedCorrections = [];
  cachedAuditLogs = [];
  cachedNotifications = [];
  cachedAlertHistory = [];
  cachedSettings = { ...DEFAULT_SETTINGS, branchCodes: { ...DEFAULT_SETTINGS.branchCodes } };
  notifyDataChanged();
}

// Bootstrap workspace data strictly scoped by authenticated user's role
export async function syncDatabaseWithServer(signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await apiFetch('/api/workspace/bootstrap', { signal });
    if (!res.ok) {
      const errBody = await parseApiJsonSafe(res, 'GET /api/workspace/bootstrap');
      globalStudentDatabase.syncStatus = 'error';
      console.error('[Storage Sync Error] Bootstrap failed:', {
        status: res.status,
        error: errBody?.error,
        errorDetail: errBody?.errorDetail,
      });
      return false;
    }
    const json = await parseApiJsonSafe(res, 'GET /api/workspace/bootstrap');
    if (!json.success || !json.data) {
      globalStudentDatabase.syncStatus = 'error';
      console.error('[Storage Sync Error] Unexpected bootstrap payload:', json);
      return false;
    }

    const d = json.data;
    if (d.settings) {
      cachedSettings = {
        academicYear: d.settings.academicYear || DEFAULT_SETTINGS.academicYear,
        defaultAdmissionYear: d.settings.defaultAdmissionYear || DEFAULT_SETTINGS.defaultAdmissionYear,
        branchCodes: d.settings.branchCodes || { ...DEFAULT_SETTINGS.branchCodes },
        attendanceThreshold: Number(d.settings.attendanceThreshold) || 75,
      };
    }
    setGlobalStudentDatabaseRecords(Array.isArray(d.students) ? d.students : [], 'synced');
    cachedClasses = Array.isArray(d.classes) ? d.classes : [];
    cachedSubjects = Array.isArray(d.subjects) ? d.subjects : [];
    cachedProfessors = Array.isArray(d.professors) ? d.professors : [];
    cachedAssignments = Array.isArray(d.assignments) ? d.assignments : [];
    cachedAttendance = Array.isArray(d.attendance) ? d.attendance : [];
    cachedMedicalCertificates = Array.isArray(d.medicalCertificates) ? d.medicalCertificates : [];
    cachedCorrections = Array.isArray(d.attendanceCorrections) ? d.attendanceCorrections : [];
    cachedAuditLogs = Array.isArray(d.auditLogs) ? d.auditLogs : [];
    cachedNotifications = Array.isArray(d.notifications) ? d.notifications : [];
    cachedAlertHistory = Array.isArray(d.alertHistory) ? d.alertHistory : [];

    notifyDataChanged();
    return true;
  } catch (err: any) {
    if (signal?.aborted || err?.name === 'AbortError') {
      return false;
    }
    globalStudentDatabase.syncStatus = 'error';
    console.warn('[Storage Sync] Network failure during workspace sync:', err);
    return false;
  }
}

export function getAcademicSettings(): AcademicSettings {
  return cachedSettings;
}

export function formatCollegeIdPreview(
  admissionYear: string | undefined,
  branchOrClass: string,
  rollNumber: string,
  settings?: AcademicSettings
): string {
  const activeSettings = settings || cachedSettings;
  const digits = String(admissionYear || activeSettings.defaultAdmissionYear || '26').replace(/\D/g, '');
  const yy = (digits.length >= 4 ? digits.slice(-2) : digits || '26').padStart(2, '0');

  const input = String(branchOrClass || 'CSE').trim();
  const entries = Object.entries(activeSettings.branchCodes || DEFAULT_SETTINGS.branchCodes);
  let branchCode = '';
  for (const [k, c] of entries) {
    if (k.toLowerCase() === input.toLowerCase() || String(c).toLowerCase() === input.toLowerCase()) {
      branchCode = String(c).toUpperCase();
      break;
    }
  }
  if (!branchCode) {
    const upperInput = input.toUpperCase();
    for (const [k, c] of entries) {
      if (upperInput.includes(k.toUpperCase())) {
        branchCode = String(c).toUpperCase();
        break;
      }
    }
  }
  if (!branchCode) {
    branchCode = input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'CS';
  }

  const trimmedRoll = String(rollNumber || '').trim();
  let formattedRoll = '000';
  if (trimmedRoll) {
    if (/^\d+$/.test(trimmedRoll)) {
      const n = parseInt(trimmedRoll, 10);
      formattedRoll = n < 1000 ? String(n).padStart(3, '0') : String(n);
    } else {
      formattedRoll = trimmedRoll.toUpperCase().replace(/\s+/g, '');
    }
  }
  return `${yy}-${branchCode}-${formattedRoll}`;
}

export const STANDARD_SEMESTERS = [
  'Semester 1',
  'Semester 2',
  'Semester 3',
  'Semester 4',
  'Semester 5',
  'Semester 6',
  'Semester 7',
  'Semester 8',
];

export function isApprovedMedicalRecord(cert: MedicalCertificateRecord): boolean {
  return !cert.status || cert.status === 'Approved';
}

// ---------------- MANDATORY ATTENDANCE COLOR & RISK RULE ----------------
// >= 75% -> GREEN (SAFE)
// 73% to <75% -> YELLOW (WARNING)
// < 73% -> RED (CRITICAL)

export function getAttendanceColorCategory(percentage: number): AttendanceColorCategory {
  if (percentage >= 75) return 'green';
  if (percentage >= 73) return 'yellow';
  return 'red';
}

export function getAttendanceRiskStatus(percentage: number): AttendanceRiskStatus {
  if (percentage >= 75) return 'SAFE';
  if (percentage >= 73) return 'WARNING';
  return 'CRITICAL';
}

export function getAttendanceColorTheme(percentage: number) {
  const category = getAttendanceColorCategory(percentage);
  if (category === 'green') {
    return {
      category: 'green' as const,
      riskStatus: 'SAFE' as const,
      textClass: 'text-emerald-400',
      bgClass: 'bg-emerald-500/10',
      borderClass: 'border-emerald-500/30',
      containerClass: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
      label: 'Safe (≥75%)',
      statusLabel: 'SAFE',
    };
  }
  if (category === 'yellow') {
    return {
      category: 'yellow' as const,
      riskStatus: 'WARNING' as const,
      textClass: 'text-amber-400',
      bgClass: 'bg-amber-500/10',
      borderClass: 'border-amber-500/30',
      containerClass: 'bg-amber-500/10 border-amber-500/30 text-amber-400',
      badgeClass: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
      label: 'Warning (73%–75%)',
      statusLabel: 'WARNING',
    };
  }
  return {
    category: 'red' as const,
    riskStatus: 'CRITICAL' as const,
    textClass: 'text-rose-400',
    bgClass: 'bg-rose-500/10',
    borderClass: 'border-rose-500/30',
    containerClass: 'bg-rose-500/10 border-rose-500/30 text-rose-400',
    badgeClass: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
    label: 'Critical (<73%)',
    statusLabel: 'CRITICAL',
  };
}

// ---------------- AUTHENTICATION APIs ----------------

export function getCurrentUser(): CurrentUser | null {
  return cachedCurrentUser;
}

export function setCurrentUser(user: CurrentUser | null): void {
  cachedCurrentUser = user;
  if (!user) {
    clearAllStoredData();
  }
}

export async function fetchCurrentSession(signal?: AbortSignal): Promise<CurrentUser | null> {
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) return null;
    try {
      const res = await apiFetch('/api/auth/session', { signal });
      if (!res.ok) return null;
      const data = await parseApiJsonSafe(res, 'GET /api/auth/session');
      if (data.success && data.authenticated && data.user) {
        if (data.token) {
          setAuthToken(data.token);
        }
        cachedCurrentUser = data.user;
        return data.user;
      }
      return null;
    } catch (err: any) {
      if (signal?.aborted || err?.name === 'AbortError') {
        return null;
      }
      if (attempt < maxAttempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        continue;
      }
      return null;
    }
  }
  return null;
}

export async function fetchPublicClassesAndSubjects(): Promise<{
  classes: { id: string; name: string; section: string }[];
  subjects: { id: string; name: string; code: string; className: string; section?: string }[];
  settings: AcademicSettings;
}> {
  try {
    const res = await fetch('/api/public/classes');
    if (!res.ok) {
      return { classes: [], subjects: [], settings: DEFAULT_SETTINGS };
    }
    const data = await res.json();
    const settings: AcademicSettings = data.settings || DEFAULT_SETTINGS;
    cachedSettings = settings;
    return {
      classes: Array.isArray(data.classes) ? data.classes : [],
      subjects: Array.isArray(data.subjects) ? data.subjects : [],
      settings,
    };
  } catch {
    return { classes: [], subjects: [], settings: DEFAULT_SETTINGS };
  }
}

export interface HodRegistrationStatus {
  hodConfigured: boolean;
  bootstrapSecretConfigured: boolean;
  registrationMode: 'bootstrap' | 'invite_or_hod';
}

export async function getHodRegistrationStatus(): Promise<HodRegistrationStatus> {
  try {
    const res = await fetch('/api/auth/hod/status');
    const data = await res.json();
    const configured = Boolean(data.hodConfigured);
    return {
      hodConfigured: configured,
      bootstrapSecretConfigured: Boolean(data.bootstrapSecretConfigured),
      registrationMode: configured ? 'invite_or_hod' : 'bootstrap',
    };
  } catch {
    return {
      hodConfigured: true,
      bootstrapSecretConfigured: false,
      registrationMode: 'invite_or_hod',
    };
  }
}

export async function checkHodStatus(): Promise<boolean> {
  const status = await getHodRegistrationStatus();
  return status.hodConfigured;
}

export async function setupHodAccount(_params: {
  name: string;
  email: string;
  password: string;
  department?: string;
}): Promise<{ success: boolean; user?: CurrentUser; error?: string }> {
  return {
    success: false,
    error: 'Legacy unauthenticated HOD setup has been retired. Use registerHodAccount with setupSecret or inviteCode.',
  };
}

export async function registerHodAccount(params: {
  name: string;
  email: string;
  mobileNumber: string;
  department: string;
  employeeId: string;
  password: string;
  confirmPassword: string;
  setupSecret?: string;
  inviteCode?: string;
}): Promise<{ success: boolean; user?: CurrentUser; message?: string; retryAfterSeconds?: number; error?: string }> {
  const { res, data } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/auth/hod/register',
    operation: 'registerHodAccount',
    payload: params,
  });
  if (!res || !res.ok || !data.success) {
    const retryHeader = res?.headers.get('Retry-After');
    const retryAfterSeconds =
      Number(data.retryAfterSeconds) || (retryHeader ? Number(retryHeader) : undefined);
    return {
      success: false,
      retryAfterSeconds: retryAfterSeconds && retryAfterSeconds > 0 ? retryAfterSeconds : undefined,
      error: data.error || 'Failed to register HOD profile.',
    };
  }
  return {
    success: true,
    user: data.user,
    message: data.message || 'HOD profile registered successfully. Please sign in with your registered credentials.',
  };
}

export interface HodInvitationSummary {
  id: string;
  invitedEmail: string | null;
  department: string | null;
  createdByName: string | null;
  expiresAt: number;
  usedAt?: number | null;
  revoked?: boolean;
  createdAt: number;
  status: 'active' | 'used' | 'revoked' | 'expired';
}

export async function listHodInvitationsAsync(): Promise<{
  success: boolean;
  invitations: HodInvitationSummary[];
  error?: string;
}> {
  try {
    const res = await apiFetch('/api/hod/invitations');
    const data = await parseApiJsonSafe(res, 'GET /api/hod/invitations');
    if (!res.ok || !data.success) {
      return { success: false, invitations: [], error: data.error || 'Failed to load HOD invitations.' };
    }
    return { success: true, invitations: Array.isArray(data.invitations) ? data.invitations : [] };
  } catch {
    return { success: false, invitations: [], error: 'Network error loading HOD invitations.' };
  }
}

export async function createHodInvitationAsync(params: {
  invitedEmail?: string;
  department?: string;
  ttlHours?: number;
}): Promise<{
  success: boolean;
  inviteCode?: string;
  invitation?: HodInvitationSummary;
  error?: string;
}> {
  const { res, data } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/hod/invitations',
    operation: 'createHodInvitation',
    payload: params,
  });
  if (!res || !res.ok || !data.success) {
    return { success: false, error: data.error || 'Failed to create HOD invitation.' };
  }
  return {
    success: true,
    inviteCode: data.inviteCode,
    invitation: data.invitation,
  };
}

export async function revokeHodInvitationAsync(id: string): Promise<{ success: boolean; error?: string }> {
  const { res, data } = await executeDatabaseWrite({
    method: 'DELETE',
    url: `/api/hod/invitations/${encodeURIComponent(id)}`,
    operation: 'revokeHodInvitation',
  });
  if (!res || !res.ok || !data.success) {
    return { success: false, error: data.error || 'Failed to revoke HOD invitation.' };
  }
  return { success: true };
}

export async function loginWithRole(params: {
  role: UserRole;
  identifier?: string;
  email?: string;
  collegeId?: string;
  password: string;
}): Promise<{
  success: boolean;
  user?: CurrentUser;
  locked?: boolean;
  retryAfterSeconds?: number;
  lockedUntil?: number;
  failedAttempts?: number;
  remainingAttempts?: number;
  error?: string;
}> {
  try {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    const data = await parseApiJsonSafe(res, 'POST /api/auth/login');
    if (!res.ok || !data.success) {
      const retryHeader = res.headers.get('Retry-After');
      const retryAfterSeconds =
        Number(data.retryAfterSeconds) || (retryHeader ? Number(retryHeader) : undefined);
      const isLocked = res.status === 429 || Boolean(data.locked);
      return {
        success: false,
        locked: isLocked,
        retryAfterSeconds: retryAfterSeconds && retryAfterSeconds > 0 ? retryAfterSeconds : undefined,
        lockedUntil: Number(data.lockedUntil) || undefined,
        failedAttempts: Number(data.failedAttempts) || undefined,
        remainingAttempts:
          typeof data.remainingAttempts === 'number' ? data.remainingAttempts : undefined,
        error: data.error || 'Invalid credentials.',
      };
    }
    setAuthToken(data.token || null);
    setCurrentUser(data.user);
    await syncDatabaseWithServer();
    return { success: true, user: data.user };
  } catch {
    return { success: false, error: 'Network error while signing in.' };
  }
}

export function isProfessorDesignation(designation?: string): boolean {
  const d = String(designation || '').trim().toLowerCase();
  if (!d) return false;
  if (/\b(?:assistant|asst\.?)\s+professor\b/.test(d)) return false;
  return /\bprofessor\b/.test(d);
}

export async function logoutSession(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  clearAllStoredData();
}

export async function requestPasswordReset(params: {
  identifier?: string;
  email?: string;
  role: UserRole;
}): Promise<{ success: boolean; smtpConfigured?: boolean; message?: string; error?: string }> {
  return requestDatabasePasswordResetOtp(params);
}

export async function verifyPasswordResetOtp(params: {
  identifier?: string;
  email?: string;
  role: UserRole;
  otp: string;
}): Promise<{ success: boolean; resetToken?: string; message?: string; error?: string }> {
  return verifyDatabasePasswordResetOtp(params);
}

export async function completePasswordReset(params: {
  identifier?: string;
  email?: string;
  role: UserRole;
  resetToken: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ success: boolean; message?: string; error?: string }> {
  return updatePasswordAfterOtpVerification(params);
}

// ---------------- STUDENT DASHBOARD & CORRECTIONS ----------------

export async function fetchStudentDashboard(): Promise<{
  success: boolean;
  data?: StudentDashboardPayload;
  error?: string;
}> {
  try {
    const res = await apiFetch('/api/student/dashboard');
    const json = await parseApiJsonSafe(res, 'GET /api/student/dashboard');
    if (!res.ok || !json.success) {
      return { success: false, error: json.error || 'Could not load student dashboard.' };
    }
    if (json.data?.student) {
      upsertGlobalStudentDatabaseRecord(json.data.student);
    }
    return { success: true, data: json.data };
  } catch (err) {
    console.error('[Storage Student Dashboard Error]', err);
    return { success: false, error: 'Network error loading student dashboard.' };
  }
}

export async function submitCorrectionRequest(params: {
  subject: string;
  date: string;
  lecture?: string;
  currentStatus: 'Present' | 'Absent';
  requestedStatus: 'Present' | 'Absent';
  reason: string;
  attachmentData?: string;
  attachmentName?: string;
}): Promise<{ success: boolean; correction?: AttendanceCorrectionRequest; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/student/corrections',
    operation: 'submitStudentCorrectionRequest',
    payload: params,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to submit correction request.' };
  }
  if (json.correction) {
    cachedCorrections = [json.correction, ...cachedCorrections];
    notifyDataChanged();
  }
  return { success: true, correction: json.correction };
}

export function getCorrections(): AttendanceCorrectionRequest[] {
  return cachedCorrections;
}

export async function submitTeacherCorrectionRequestAsync(params: {
  studentId?: string;
  collegeId?: string;
  studentName?: string;
  rollNumber?: string;
  className: string;
  section: string;
  subject: string;
  date: string;
  lecture?: string;
  currentStatus: 'Present' | 'Absent';
  requestedStatus: 'Present' | 'Absent';
  reason: string;
}): Promise<{ success: boolean; correction?: AttendanceCorrectionRequest; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/corrections',
    operation: 'submitTeacherCorrectionRequest',
    payload: params,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to submit correction request.' };
  }
  await syncDatabaseWithServer();
  return { success: true, correction: json.correction };
}

export async function reviewCorrectionAsync(params: {
  id: string;
  status: 'Approved' | 'Rejected';
  reviewNote?: string;
}): Promise<{ success: boolean; correction?: AttendanceCorrectionRequest; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'PUT',
    url: `/api/corrections/${encodeURIComponent(params.id)}/review`,
    operation: 'reviewCorrection',
    payload: { status: params.status, reviewNote: params.reviewNote },
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to review request.' };
  }
  await syncDatabaseWithServer();
  return { success: true, correction: json.correction };
}

// ---------------- PROFESSORS / TEACHERS ----------------

export function getProfessors(): Professor[] {
  return cachedProfessors;
}

export async function addProfessorAsync(prof: {
  name: string;
  email: string;
  password: string;
  teacherId: string;
  designation?: string;
  department?: string;
  status?: 'Active' | 'Inactive';
  assignedClasses?: string[];
  assignedSubjects?: string[];
}): Promise<{ success: boolean; professor?: Professor; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/professors',
    operation: 'addProfessor',
    payload: prof,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to register teacher.' };
  }
  if (Array.isArray(json.professors)) {
    cachedProfessors = json.professors;
  }
  await syncDatabaseWithServer();
  return { success: true, professor: json.professor };
}

export async function updateProfessorAsync(
  id: string,
  updates: {
    name?: string;
    teacherId?: string;
    designation?: string;
    department?: string;
    status?: 'Active' | 'Inactive';
    assignedClasses?: string[];
    assignedSubjects?: string[];
  }
): Promise<{ success: boolean; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'PUT',
    url: `/api/professors/${encodeURIComponent(id)}`,
    operation: 'updateProfessor',
    payload: updates,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to update teacher.' };
  }
  if (Array.isArray(json.professors)) {
    cachedProfessors = json.professors;
  }
  await syncDatabaseWithServer();
  return { success: true };
}

export async function deleteProfessorAsync(id: string): Promise<{ success: boolean; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'DELETE',
    url: `/api/professors/${encodeURIComponent(id)}`,
    operation: 'deleteProfessor',
    payload: { id },
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to delete teacher.' };
  }
  if (Array.isArray(json.professors)) {
    cachedProfessors = json.professors;
  }
  await syncDatabaseWithServer();
  return { success: true };
}

// ---------------- ASSIGNMENTS & SETTINGS ----------------

export function getAssignments(): TeachingAssignment[] {
  return cachedAssignments;
}

export async function addAssignmentAsync(params: {
  teacherId: string;
  className: string;
  section: string;
  subject: string;
  period: string;
  time: string;
  semester?: string;
}): Promise<{ success: boolean; assignment?: TeachingAssignment; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/hod/assignments',
    operation: 'addTeachingAssignment',
    payload: params,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to create teaching assignment.' };
  }
  await syncDatabaseWithServer();
  return { success: true, assignment: json.assignment };
}

export async function deleteAssignmentAsync(id: string): Promise<{ success: boolean; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'DELETE',
    url: `/api/hod/assignments/${encodeURIComponent(id)}`,
    operation: 'deleteTeachingAssignment',
    payload: { id },
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to remove assignment.' };
  }
  if (Array.isArray(json.assignments)) {
    cachedAssignments = json.assignments;
  }
  await syncDatabaseWithServer();
  return { success: true };
}

export async function updateHodSettingsAsync(settings: AcademicSettings): Promise<{
  success: boolean;
  settings?: AcademicSettings;
  error?: string;
}> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'PUT',
    url: '/api/hod/settings',
    operation: 'updateHodSettings',
    payload: settings,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to save settings.' };
  }
  cachedSettings = json.settings;
  await syncDatabaseWithServer();
  return { success: true, settings: json.settings };
}

export interface HodMailStatus {
  success: boolean;
  configured: boolean;
  verified: boolean;
  service: string | null;
  host: string | null;
  port: number | null;
  secure: boolean;
  from: string | null;
  userMasked: string | null;
  error?: string;
}

export async function getHodMailStatusAsync(): Promise<HodMailStatus> {
  try {
    const res = await apiFetch('/api/hod/mail-status');
    const json = await res.json();
    if (!res.ok) {
      return {
        success: false,
        configured: false,
        verified: false,
        service: null,
        host: null,
        port: null,
        secure: false,
        from: null,
        userMasked: null,
        error: json?.error || 'Could not retrieve mail server status.',
      };
    }
    return json as HodMailStatus;
  } catch {
    return {
      success: false,
      configured: false,
      verified: false,
      service: null,
      host: null,
      port: null,
      secure: false,
      from: null,
      userMasked: null,
      error: 'Network error checking mail server status.',
    };
  }
}

export async function sendHodTestEmailAsync(to: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/hod/mail-test',
    operation: 'sendHodTestEmail',
    payload: { to },
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json?.error || 'Failed to send test email.' };
  }
  return { success: true, message: json.message };
}

export interface HodDbDiagnostics {
  success: boolean;
  writable: boolean;
  error: string | null;
  dataDir: string;
  dbFile: string;
  storageMode?: string;
  supabaseConfigured?: boolean;
  supabaseConnected?: boolean;
  schemaReady?: boolean;
  latencyMs?: number;
  missingEnvVars?: string[];
  hasPublishableKeyOnly?: boolean;
  ephemeralStorageWarning?: boolean;
  dirMode: string | null;
  fileMode: string | null;
  uid: number | null;
  gid: number | null;
  lastWriteAt: number | null;
  lastWriteBytes: number | null;
  counts?: {
    students: number;
    users: number;
    classes: number;
    subjects: number;
    professors: number;
    attendanceSessions: number;
  };
  recentErrors: {
    timestamp: number;
    operation: string;
    code: string;
    message: string;
    path: string;
  }[];
}

export async function getHodDbDiagnosticsAsync(): Promise<HodDbDiagnostics> {
  try {
    const res = await apiFetch('/api/hod/db-diagnostics');
    const json = await parseApiJsonSafe(res, 'GET /api/hod/db-diagnostics');
    if (!res.ok || !json.success) {
      return {
        success: false,
        writable: false,
        error: json?.error || 'Could not load database diagnostics.',
        dataDir: '',
        dbFile: '',
        dirMode: null,
        fileMode: null,
        uid: null,
        gid: null,
        lastWriteAt: null,
        lastWriteBytes: null,
        recentErrors: [],
      };
    }
    return json as HodDbDiagnostics;
  } catch (err) {
    console.error('[Storage DB Diagnostics Error]', err);
    return {
      success: false,
      writable: false,
      error: 'Network error loading database diagnostics.',
      dataDir: '',
      dbFile: '',
      dirMode: null,
      fileMode: null,
      uid: null,
      gid: null,
      lastWriteAt: null,
      lastWriteBytes: null,
      recentErrors: [],
    };
  }
}

export async function runHodDbWriteProbeAsync(): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/hod/db-verify',
    operation: 'runHodDbWriteProbe',
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json?.error || 'Database write probe failed.' };
  }
  return { success: true, message: json.message };
}

// ---------------- ALERTS ----------------

export function getAlertHistory(): AlertHistoryRecord[] {
  return cachedAlertHistory;
}

export async function sendStudentWarningAlertAsync(params: {
  studentId?: string;
  collegeId?: string;
  customMessage?: string;
}): Promise<{
  success: boolean;
  alert?: AlertHistoryRecord;
  deliveryMethod?: 'smtp' | 'system-dispatch';
  emailSentViaSmtp?: boolean;
  recipientEmail?: string | null;
  error?: string;
}> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/alerts/send-student-warning',
    operation: 'sendStudentWarningAlert',
    payload: params,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to send attendance warning alert.' };
  }
  await syncDatabaseWithServer();
  return json as any;
}

// ---------------- SUBJECTS ----------------

export function getSubjects(): SubjectItem[] {
  return cachedSubjects;
}

export async function addSubjectAsync(params: {
  name: string;
  code: string;
  className: string;
  section?: string;
  teacherId?: string;
  semester?: string;
}): Promise<{ success: boolean; subject?: SubjectItem; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/subjects',
    operation: 'addSubject',
    payload: params,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to add subject.' };
  }
  await syncDatabaseWithServer();
  return { success: true, subject: json.subject };
}

export async function updateSubjectAsync(
  id: string,
  updates: {
    name?: string;
    code?: string;
    className?: string;
    section?: string;
    teacherId?: string;
    semester?: string;
  }
): Promise<{ success: boolean; subject?: SubjectItem; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'PUT',
    url: `/api/subjects/${encodeURIComponent(id)}`,
    operation: 'updateSubject',
    payload: updates,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to update subject.' };
  }
  if (Array.isArray(json.subjects)) {
    cachedSubjects = json.subjects;
  }
  await syncDatabaseWithServer();
  return { success: true, subject: json.subject };
}

export async function deleteSubjectAsync(id: string): Promise<{ success: boolean; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'DELETE',
    url: `/api/subjects/${encodeURIComponent(id)}`,
    operation: 'deleteSubject',
    payload: { id },
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to delete subject.' };
  }
  if (Array.isArray(json.subjects)) {
    cachedSubjects = json.subjects;
  }
  await syncDatabaseWithServer();
  return { success: true };
}

// ---------------- GLOBAL STUDENT DATABASE ----------------

export function sortStudentsByRollNumber(students: Student[]): Student[] {
  return [...students].sort((a, b) => {
    const classCmp = (a.className || '').localeCompare(b.className || '', undefined, { sensitivity: 'base' });
    if (classCmp !== 0) return classCmp;

    const secCmp = (a.section || '').localeCompare(b.section || '', undefined, { sensitivity: 'base' });
    if (secCmp !== 0) return secCmp;

    const rollA = (a.rollNumber || '').trim();
    const rollB = (b.rollNumber || '').trim();

    const matchA = rollA.match(/\d+/);
    const matchB = rollB.match(/\d+/);
    if (matchA && matchB && rollA.replace(/\d+/g, '') === rollB.replace(/\d+/g, '')) {
      const numA = parseInt(matchA[0], 10);
      const numB = parseInt(matchB[0], 10);
      if (numA !== numB) return numA - numB;
    }

    return rollA.localeCompare(rollB, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

export function getGlobalStudents(filter?: {
  className?: string;
  section?: string;
  status?: 'Active' | 'Inactive' | 'all';
  query?: string;
}): Student[] {
  const base = globalStudentDatabase.orderedRecords;
  if (!filter) return [...base];

  const clsNorm = (filter.className || '').trim().toLowerCase();
  const secNorm = (filter.section || '').trim().toLowerCase();
  const qNorm = (filter.query || '').trim().toLowerCase();
  const statusFilter = filter.status || 'all';

  return base.filter((std) => {
    if (clsNorm && clsNorm !== 'all' && std.className.trim().toLowerCase() !== clsNorm) {
      return false;
    }
    if (secNorm && secNorm !== 'all' && std.section.trim().toLowerCase() !== secNorm) {
      return false;
    }
    if (statusFilter !== 'all') {
      const stdStatus = std.status === 'Inactive' ? 'Inactive' : 'Active';
      if (stdStatus !== statusFilter) return false;
    }
    if (qNorm) {
      const matches =
        std.name.toLowerCase().includes(qNorm) ||
        std.rollNumber.toLowerCase().includes(qNorm) ||
        (std.collegeId || '').toLowerCase().includes(qNorm) ||
        (std.branch || '').toLowerCase().includes(qNorm) ||
        (std.email || '').toLowerCase().includes(qNorm);
      if (!matches) return false;
    }
    return true;
  });
}

export function getGlobalStudentById(id: string): Student | undefined {
  return globalStudentDatabase.recordsById.get(id);
}

export function getGlobalStudentByIdentifier(
  identifier: string,
  className?: string,
  section?: string
): Student | undefined {
  const query = identifier.trim().toLowerCase();
  if (!query) return undefined;
  const clsNorm = (className || '').trim().toLowerCase();
  const secNorm = (section || '').trim().toLowerCase();

  return globalStudentDatabase.orderedRecords.find((s) => {
    if (clsNorm && s.className.trim().toLowerCase() !== clsNorm) return false;
    if (secNorm && s.section.trim().toLowerCase() !== secNorm) return false;
    return (
      s.id.toLowerCase() === query ||
      (s.collegeId || '').trim().toLowerCase() === query ||
      s.rollNumber.trim().toLowerCase() === query ||
      s.name.trim().toLowerCase() === query
    );
  });
}

export function isTeacherAssignedToClass(
  user: CurrentUser | null,
  className: string,
  section?: string
): boolean {
  if (!user || user.role === 'hod') return true;
  if (user.role !== 'teacher') return false;
  const assigned = user.assignedClasses || [];
  if (assigned.length === 0) return false;
  const normCls = (className || '').trim().toLowerCase();
  const normSec = (section || '').trim().toLowerCase();
  const targetExact = normSec ? `${normCls}::${normSec}` : normCls;
  return assigned.some((entry) => {
    const norm = entry.trim().toLowerCase();
    if (norm === '*') return true;
    if (norm === targetExact || norm === normCls) return true;
    const cleaned = norm
      .replace(/\s*[-–|()]\s*/g, '::')
      .replace(/::+/g, '::')
      .replace(/\b(?:sec(?:tion)?\.?\s+)/gi, '')
      .replace(/::\s+/g, '::')
      .replace(/^::|::$/g, '');
    return cleaned === targetExact || cleaned === normCls;
  });
}

export function getAuthorizedClassesForUser(user: CurrentUser | null): ClassItem[] {
  if (!user) return [];
  if (user.role === 'hod') return [...cachedClasses];
  if (user.role !== 'teacher') return [];
  const assigned = user.assignedClasses || [];
  if (assigned.some((entry) => entry.trim() === '*')) return [...cachedClasses];
  return cachedClasses.filter((c) => isTeacherAssignedToClass(user, c.name, c.section));
}

export function getGlobalClassNames(user?: CurrentUser | null): string[] {
  const activeUser = user !== undefined ? user : cachedCurrentUser;
  if (activeUser && activeUser.role === 'teacher') {
    const scopedClasses = getAuthorizedClassesForUser(activeUser);
    const dedup = new Map<string, string>();
    for (const cls of scopedClasses) {
      const name = cls.name.trim();
      const key = name.toLowerCase();
      if (name && !dedup.has(key)) dedup.set(key, name);
    }
    if (dedup.size === 0 && (activeUser.assignedClasses || []).some((e) => e.trim() !== '*')) {
      for (const entry of activeUser.assignedClasses || []) {
        const clsPart = entry.split('::')[0]?.trim();
        if (clsPart && !dedup.has(clsPart.toLowerCase())) dedup.set(clsPart.toLowerCase(), clsPart);
      }
    }
    return Array.from(dedup.values());
  }
  const fromClasses = cachedClasses.map((c) => c.name.trim()).filter(Boolean);
  const fromStudents = globalStudentDatabase.orderedRecords.map((s) => s.className.trim()).filter(Boolean);
  const dedup = new Map<string, string>();
  for (const name of [...fromClasses, ...fromStudents]) {
    const key = name.toLowerCase();
    if (!dedup.has(key)) dedup.set(key, name);
  }
  return Array.from(dedup.values());
}

export function getGlobalSectionsForClass(className?: string, user?: CurrentUser | null): string[] {
  const activeUser = user !== undefined ? user : cachedCurrentUser;
  const clsNorm = (className || '').trim().toLowerCase();
  if (activeUser && activeUser.role === 'teacher') {
    const scoped = getAuthorizedClassesForUser(activeUser)
      .filter((c) => !clsNorm || c.name.trim().toLowerCase() === clsNorm)
      .map((c) => c.section.trim().toUpperCase())
      .filter(Boolean);
    return Array.from(new Set(scoped)).sort();
  }
  const fromClasses = cachedClasses
    .filter((c) => !clsNorm || c.name.trim().toLowerCase() === clsNorm)
    .map((c) => c.section.trim().toUpperCase())
    .filter(Boolean);
  const fromStudents = globalStudentDatabase.orderedRecords
    .filter((s) => !clsNorm || s.className.trim().toLowerCase() === clsNorm)
    .map((s) => s.section.trim().toUpperCase())
    .filter(Boolean);
  return Array.from(new Set([...fromClasses, ...fromStudents])).sort();
}

export function getGlobalStudentSyncMeta(): {
  total: number;
  lastSyncedAt: number | null;
  syncStatus: 'idle' | 'synced' | 'error';
} {
  return {
    total: globalStudentDatabase.orderedRecords.length,
    lastSyncedAt: globalStudentDatabase.lastSyncedAt,
    syncStatus: globalStudentDatabase.syncStatus,
  };
}

export function getStudents(): Student[] {
  return getGlobalStudents();
}

export async function addStudentAsync(
  student: Omit<Student, 'id' | 'createdAt' | 'collegeId'> & {
    collegeId?: string;
    password?: string;
  }
): Promise<{ success: boolean; student?: Student; error?: string }> {
  const normalizedPayload = {
    name: String(student.name || '').trim(),
    rollNumber: String(student.rollNumber || '').trim(),
    className: String(student.className || '').trim(),
    section: String(student.section || '').trim().toUpperCase(),
    branch: String(student.branch || student.className || '').trim(),
    admissionYear: String(student.admissionYear || cachedSettings.defaultAdmissionYear || '26').trim(),
    semester: String(student.semester || 'Semester 1').trim(),
    email: student.email ? String(student.email).trim().toLowerCase() : undefined,
    status: student.status === 'Inactive' ? 'Inactive' : 'Active',
    ...(student.password ? { password: String(student.password) } : {}),
    ...(student.year ? { year: student.year } : {}),
    ...(student.course ? { course: student.course } : {}),
    ...(student.collegeId ? { collegeId: student.collegeId } : {}),
  };

  const { res, data } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/students',
    operation: 'addStudentToGlobalDatabase',
    payload: normalizedPayload,
  });

  if (!res || !res.ok || !data.success) {
    return {
      success: false,
      error: data?.errorDetail
        ? `${data?.error || 'Student could not be saved.'} (${data.errorDetail})`
        : data?.error || 'Student could not be saved. Please try again.',
    };
  }

  let savedStudent: Student | undefined;
  if (Array.isArray(data.students)) {
    setGlobalStudentDatabaseRecords(data.students, 'synced');
    savedStudent = data.student ? normalizeGlobalStudentRecord(data.student) : undefined;
  } else if (data.student) {
    savedStudent = upsertGlobalStudentDatabaseRecord(data.student);
  }
  notifyDataChanged();

  await syncDatabaseWithServer();
  return { success: true, student: savedStudent || data.student };
}

export interface UpdateStudentParams {
  id: string;
  name: string;
  rollNumber: string;
  className: string;
  section: string;
  branch?: string;
  semester?: string;
  email?: string;
  admissionYear?: string;
  year?: string;
  status?: 'Active' | 'Inactive';
  password?: string;
}

export interface UpdateStudentResult {
  success: boolean;
  student?: Student;
  error?: string;
}

export async function updateStudentAsync(
  params: UpdateStudentParams
): Promise<UpdateStudentResult> {
  const normalizedPayload = {
    ...params,
    name: String(params.name || '').trim(),
    rollNumber: String(params.rollNumber || '').trim(),
    className: String(params.className || '').trim(),
    section: String(params.section || '').trim().toUpperCase(),
    branch: String(params.branch || params.className || '').trim(),
    email: params.email ? String(params.email).trim().toLowerCase() : undefined,
    status: params.status === 'Inactive' ? 'Inactive' : 'Active',
    ...(params.password ? { password: String(params.password) } : {}),
  };

  const { res, data } = await executeDatabaseWrite({
    method: 'PUT',
    url: `/api/students/${encodeURIComponent(params.id)}`,
    operation: 'updateStudentInGlobalDatabase',
    payload: normalizedPayload,
  });

  if (!res || !res.ok || !data.success) {
    return {
      success: false,
      error: data?.errorDetail
        ? `${data?.error || 'Student could not be saved.'} (${data.errorDetail})`
        : data?.error || 'Student could not be saved. Please try again.',
    };
  }

  let updatedStudent: Student | undefined;
  if (Array.isArray(data.students)) {
    setGlobalStudentDatabaseRecords(data.students, 'synced');
    updatedStudent = data.student ? normalizeGlobalStudentRecord(data.student) : undefined;
  } else if (data.student) {
    updatedStudent = upsertGlobalStudentDatabaseRecord(data.student);
  }
  notifyDataChanged();

  await syncDatabaseWithServer();
  return { success: true, student: updatedStudent || data.student };
}

export async function deleteStudentAsync(
  id: string
): Promise<{ success: boolean; archived?: boolean; message?: string; error?: string }> {
  const { res, data } = await executeDatabaseWrite({
    method: 'DELETE',
    url: `/api/students/${encodeURIComponent(id)}`,
    operation: 'deleteStudentFromGlobalDatabase',
    payload: { id },
  });

  if (!res || !res.ok || !data.success) {
    return {
      success: false,
      error: data?.errorDetail
        ? `${data?.error || 'Failed to delete student.'} (${data.errorDetail})`
        : data?.error || 'Failed to delete student.',
    };
  }

  if (Array.isArray(data.students)) {
    setGlobalStudentDatabaseRecords(data.students, 'synced');
  } else {
    removeGlobalStudentDatabaseRecord(id);
  }
  notifyDataChanged();
  await syncDatabaseWithServer();
  return { success: true, archived: Boolean(data.archived), message: data.message };
}

// ---------------- CLASSES ----------------

export function getClasses(): ClassItem[] {
  return cachedClasses;
}

export async function addClassAsync(
  classItem: Omit<ClassItem, 'id' | 'createdAt'>
): Promise<{ success: boolean; classItem?: ClassItem; error?: string }> {
  const { res, data } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/classes',
    operation: 'addClass',
    payload: classItem,
  });
  if (!res || !res.ok || !data.success) {
    return { success: false, error: data.error || 'Failed to create class.' };
  }
  if (Array.isArray(data.classes)) {
    cachedClasses = data.classes;
  }
  await syncDatabaseWithServer();
  return { success: true, classItem: data.classItem };
}

export async function updateClassAsync(
  id: string,
  updates: { name?: string; section?: string; course?: string; branch?: string; semester?: string }
): Promise<{ success: boolean; classItem?: ClassItem; error?: string }> {
  const { res, data } = await executeDatabaseWrite({
    method: 'PUT',
    url: `/api/classes/${encodeURIComponent(id)}`,
    operation: 'updateClass',
    payload: updates,
  });
  if (!res || !res.ok || !data.success) {
    return { success: false, error: data.error || 'Failed to update class.' };
  }
  if (Array.isArray(data.classes)) {
    cachedClasses = data.classes;
  }
  await syncDatabaseWithServer();
  return { success: true, classItem: data.classItem };
}

export async function deleteClassAsync(id: string): Promise<{ success: boolean; error?: string }> {
  const { res, data } = await executeDatabaseWrite({
    method: 'DELETE',
    url: `/api/classes/${encodeURIComponent(id)}`,
    operation: 'deleteClass',
    payload: { id },
  });
  if (!res || !res.ok || !data.success) {
    return { success: false, error: data.error || 'Failed to delete class.' };
  }
  if (Array.isArray(data.classes)) {
    cachedClasses = data.classes;
  }
  await syncDatabaseWithServer();
  return { success: true };
}

// ---------------- ATTENDANCE SESSIONS ----------------

export function getAttendanceSessions(): AttendanceSession[] {
  return cachedAttendance;
}

export async function saveAttendanceSessionAsync(
  session: Omit<AttendanceSession, 'id' | 'timestamp'> & { id?: string; overwrite?: boolean }
): Promise<{
  success: boolean;
  session?: AttendanceSession;
  duplicateSessionId?: string;
  error?: string;
}> {
  const { res, data } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/attendance',
    operation: session.overwrite ? 'overwriteAttendanceSession' : 'saveAttendanceSession',
    payload: session,
  });
  if (!res || !res.ok || !data.success) {
    return {
      success: false,
      duplicateSessionId: data.duplicateSessionId,
      error: data.error || 'Failed to save attendance session.',
    };
  }
  if (Array.isArray(data.attendance)) {
    cachedAttendance = data.attendance;
  }
  await syncDatabaseWithServer();
  notifyDataChanged();
  return { success: true, session: data.session };
}

// ---------------- MEDICAL CERTIFICATES & INCREMENTS ----------------

export function getMedicalCertificates(): MedicalCertificateRecord[] {
  return cachedMedicalCertificates;
}

function matchesMedicalCertStudent(
  cert: MedicalCertificateRecord,
  studentId?: string,
  rollNumber?: string,
  className?: string,
  section?: string
): boolean {
  const certSid = String(cert.studentId || '').trim();
  const targetSid = String(studentId || '').trim();
  if (certSid) {
    return Boolean(targetSid && certSid === targetSid);
  }
  // Legacy fallback ONLY when record has no studentId: require className + section + rollNumber
  const cRoll = String(cert.rollNumber || '').trim().toLowerCase();
  const cClass = String(cert.className || '').trim().toLowerCase();
  const cSec = String(cert.section || '').trim().toLowerCase();
  const tRoll = String(rollNumber || '').trim().toLowerCase();
  const tClass = String(className || '').trim().toLowerCase();
  const tSec = String(section || '').trim().toLowerCase();
  if (!cRoll || !cClass || !tRoll || !tClass) return false;
  if (cRoll !== tRoll || cClass !== tClass) return false;
  if (cSec && tSec) return cSec === tSec;
  return !cSec && !tSec;
}

export function getStudentMedicalCertificates(
  studentId: string,
  rollNumber?: string,
  className?: string,
  section?: string
): MedicalCertificateRecord[] {
  return cachedMedicalCertificates.filter((c) =>
    matchesMedicalCertStudent(c, studentId, rollNumber, className, section)
  );
}

export function getStudentMedicalIncrementDays(
  studentId: string,
  rollNumber?: string,
  className?: string,
  section?: string
): number {
  const certs = getStudentMedicalCertificates(studentId, rollNumber, className, section).filter(
    isApprovedMedicalRecord
  );
  return certs.reduce((sum, cert) => sum + Math.min(5, Math.max(1, cert.gapDays || 0)), 0);
}

export function checkStudentMedicalEligibilityThisMonth(
  studentId: string,
  rollNumber?: string,
  className?: string,
  section?: string
): { eligible: boolean; existingRecord?: MedicalCertificateRecord; message?: string } {
  if (!studentId && !rollNumber) {
    return { eligible: true };
  }

  const allCerts = getMedicalCertificates();
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  const existingThisMonth = allCerts.find((cert) => {
    if (cert.status === 'Rejected') return false;
    if (!matchesMedicalCertStudent(cert, studentId, rollNumber, className, section)) return false;

    const certTimestamp = cert.submittedAt || (cert.submissionDate ? new Date(cert.submissionDate).getTime() : 0);
    if (certTimestamp) {
      const certDate = new Date(certTimestamp);
      return certDate.getFullYear() === currentYear && certDate.getMonth() === currentMonth;
    }
    return false;
  });

  if (existingThisMonth) {
    return {
      eligible: false,
      existingRecord: existingThisMonth,
      message:
        'This student has already used the medical certificate attendance facility this month. They can use it again next month.',
    };
  }

  return { eligible: true };
}

export async function addMedicalCertificateAsync(params: {
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  section: string;
  gapDays: number;
  certificateImage: string;
  fileName: string;
  fileSize?: number;
  approvedBy?: string;
  remarks?: string;
}): Promise<{ success: boolean; record?: MedicalCertificateRecord; error?: string; message?: string }> {
  try {
    if (!params.studentName?.trim()) return { success: false, error: 'Student Name is required.' };
    if (!params.className?.trim()) return { success: false, error: 'Class is required.' };
    if (!params.section?.trim()) return { success: false, error: 'Section is required.' };
    if (!params.certificateImage) return { success: false, error: 'Medical certificate picture is required.' };

    const eligibility = checkStudentMedicalEligibilityThisMonth(
      params.studentId,
      params.rollNumber,
      params.className
    );
    if (!eligibility.eligible) {
      return {
        success: false,
        error:
          'This student has already used the medical certificate attendance facility this month. They can use it again next month.',
      };
    }

    const requestedGap = Number(params.gapDays);
    if (isNaN(requestedGap) || requestedGap < 1) {
      return { success: false, error: 'Please enter valid gap days (at least 1 day).' };
    }

    const cappedGapDays = Math.min(5, Math.floor(requestedGap));
    const now = new Date();
    const formattedDate = now.toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

    const newRecord: MedicalCertificateRecord = {
      id: 'med_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
      studentId: params.studentId,
      studentName: params.studentName.trim(),
      rollNumber: params.rollNumber.trim(),
      className: params.className.trim(),
      section: params.section.trim(),
      gapDays: cappedGapDays,
      certificateImage: params.certificateImage,
      fileName: params.fileName || 'certificate.jpg',
      fileSize: params.fileSize,
      submittedAt: Date.now(),
      submissionDate: formattedDate,
      approvedBy: params.approvedBy || cachedCurrentUser?.name || 'Teacher',
      remarks: params.remarks,
    };

    const { res, data: json } = await executeDatabaseWrite({
      method: 'POST',
      url: '/api/medical-certificates',
      operation: 'addMedicalCertificate',
      payload: newRecord,
    });
    if (!res || !res.ok || !json.success) {
      return { success: false, error: json.error || 'Failed to save certificate.' };
    }

    if (Array.isArray(json.medicalCertificates)) {
      cachedMedicalCertificates = json.medicalCertificates;
    } else {
      cachedMedicalCertificates = [newRecord, ...cachedMedicalCertificates];
    }

    notifyDataChanged();

    return {
      success: true,
      record: newRecord,
      message: `Medical certificate approved! Attendance increment of +${cappedGapDays} day(s) applied for ${newRecord.studentName}.`,
      error:
        requestedGap > 5
          ? `Note: ${requestedGap} gap days were entered, but the increment was capped at the maximum allowed limit of 5 days.`
          : undefined,
    };
  } catch (err) {
    console.error('Error adding medical certificate:', err);
    return { success: false, error: 'An unexpected error occurred while saving the certificate.' };
  }
}

export async function submitStudentMedicalRequestAsync(params: {
  fromDate: string;
  toDate: string;
  gapDays: number;
  reason: string;
  certificateImage: string;
  fileName: string;
  fileSize?: number;
}): Promise<{ success: boolean; record?: MedicalCertificateRecord; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'POST',
    url: '/api/student/medical-requests',
    operation: 'submitStudentMedicalRequest',
    payload: params,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to submit medical/leave request.' };
  }
  if (json.record) {
    cachedMedicalCertificates = [json.record, ...cachedMedicalCertificates];
    notifyDataChanged();
  }
  return { success: true, record: json.record };
}

export async function reviewMedicalCertificateAsync(params: {
  id: string;
  status: 'Approved' | 'Rejected';
  reviewNote?: string;
}): Promise<{ success: boolean; record?: MedicalCertificateRecord; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'PUT',
    url: `/api/medical-certificates/${encodeURIComponent(params.id)}/review`,
    operation: 'reviewMedicalCertificate',
    payload: { status: params.status, reviewNote: params.reviewNote },
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to review medical/leave request.' };
  }
  if (Array.isArray(json.medicalCertificates)) {
    cachedMedicalCertificates = json.medicalCertificates;
  }
  await syncDatabaseWithServer();
  return { success: true, record: json.record };
}

export async function clearIncrementHistoryAsync(): Promise<{ success: boolean; error?: string }> {
  const { res, data } = await executeDatabaseWrite({
    method: 'DELETE',
    url: '/api/medical-certificates',
    operation: 'clearIncrementHistory',
  });
  if (!res || !res.ok || !data.success) {
    return { success: false, error: data?.error || 'Failed to clear medical certificate history.' };
  }
  cachedMedicalCertificates = [];
  await syncDatabaseWithServer();
  return { success: true };
}

export async function deleteMedicalCertificateAsync(
  id: string
): Promise<{ success: boolean; error?: string }> {
  const { res, data } = await executeDatabaseWrite({
    method: 'DELETE',
    url: `/api/medical-certificates/${encodeURIComponent(id)}`,
    operation: 'deleteMedicalCertificate',
    payload: { id },
  });
  if (!res || !res.ok || !data.success) {
    return { success: false, error: data?.error || 'Failed to delete medical certificate.' };
  }
  if (Array.isArray(data.medicalCertificates)) {
    cachedMedicalCertificates = data.medicalCertificates;
  } else {
    cachedMedicalCertificates = cachedMedicalCertificates.filter((c) => c.id !== id);
  }
  await syncDatabaseWithServer();
  return { success: true };
}

// ---------------- AUDIT LOGS, NOTIFICATIONS, PROFILE ----------------

export function getAuditLogs(): AuditLogEntry[] {
  return cachedAuditLogs;
}

export function getNotifications(): AppNotification[] {
  return cachedNotifications;
}

export async function markNotificationReadAsync(id: string): Promise<boolean> {
  const { res, data } = await executeDatabaseWrite({
    method: 'PUT',
    url: `/api/notifications/${encodeURIComponent(id)}/read`,
    operation: 'markNotificationRead',
    payload: { id },
  });
  if (!res || !res.ok || data?.success === false) {
    return false;
  }
  cachedNotifications = cachedNotifications.map((n) => (n.id === id ? { ...n, read: true } : n));
  notifyDataChanged();
  return true;
}

export async function markAllNotificationsReadAsync(): Promise<boolean> {
  const { res, data } = await executeDatabaseWrite({
    method: 'PUT',
    url: '/api/notifications/read-all',
    operation: 'markAllNotificationsRead',
  });
  if (!res || !res.ok || data?.success === false) {
    return false;
  }
  cachedNotifications = cachedNotifications.map((n) => ({ ...n, read: true }));
  notifyDataChanged();
  return true;
}

export async function updateOwnProfileAsync(updates: {
  name?: string;
  email?: string;
  mobileNumber?: string;
  employeeId?: string;
  course?: string;
  branch?: string;
  semester?: string;
  designation?: string;
  department?: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<{ success: boolean; user?: CurrentUser; error?: string }> {
  const { res, data: json } = await executeDatabaseWrite({
    method: 'PUT',
    url: '/api/profile',
    operation: 'updateOwnProfile',
    payload: updates,
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to update profile.' };
  }
  if (typeof json.token === 'string' && json.token) {
    setAuthToken(json.token);
  }
  cachedCurrentUser = json.user;
  if (json.user?.role === 'hod' || json.user?.role === 'teacher') {
    await syncDatabaseWithServer();
  } else {
    notifyDataChanged();
  }
  return { success: true, user: json.user };
}

export async function deleteHodAccountAsync(
  currentPassword: string
): Promise<{ success: boolean; error?: string }> {
  if (!currentPassword || !currentPassword.trim()) {
    return { success: false, error: 'Current password is required to delete your HOD account.' };
  }
  const { res, data: json } = await executeDatabaseWrite({
    method: 'DELETE',
    url: '/api/hod/account',
    operation: 'deleteHodAccount',
    payload: { currentPassword, confirm: true },
  });
  if (!res || !res.ok || !json.success) {
    return { success: false, error: json.error || 'Failed to delete HOD account.' };
  }
  clearAllStoredData();
  return { success: true };
}

// ================= STATISTICAL CALCULATION ENGINES =================

export interface DailyCalculationResult {
  date: string;
  className: string;
  section: string;
  totalStudents: number;
  presentStudents: number;
  absentStudents: number;
  attendancePercentage: number;
  lecturesCount: number;
  records: {
    lecture: string;
    subject?: string;
    presentCount: number;
    absentCount: number;
    entries: { studentName: string; rollNumber: string; status: string }[];
  }[];
}

export function calculateDailyStats(
  date: string,
  className: string,
  section: string
): DailyCalculationResult {
  const allSessions = getAttendanceSessions();
  const enrolledStudents = getGlobalStudents({ className, section: section || undefined });
  const normCls = className.trim().toLowerCase();
  const normSec = section.trim().toLowerCase();

  const matchingSessions = allSessions.filter(
    (s) =>
      s.date === date &&
      s.className.trim().toLowerCase() === normCls &&
      (!normSec || s.section.trim().toLowerCase() === normSec)
  );

  if (matchingSessions.length === 0) {
    return {
      date,
      className,
      section,
      totalStudents: enrolledStudents.length,
      presentStudents: 0,
      absentStudents: 0,
      attendancePercentage: 0,
      lecturesCount: 0,
      records: [],
    };
  }

  let totalPossible = 0;
  let totalPresent = 0;
  let totalAbsent = 0;

  const lectureBreakdowns = matchingSessions.map((session) => {
    let pCount = 0;
    let aCount = 0;
    const entries = session.records.map((r) => {
      if (r.status === 'Present') pCount++;
      else aCount++;
      return {
        studentName: r.studentName,
        rollNumber: r.rollNumber,
        status: r.status,
      };
    });

    totalPresent += pCount;
    totalAbsent += aCount;
    totalPossible += session.records.length;

    return {
      lecture: session.lecture,
      subject: session.subject,
      presentCount: pCount,
      absentCount: aCount,
      entries,
    };
  });

  const percentage = totalPossible > 0 ? Math.round((totalPresent / totalPossible) * 1000) / 10 : 0;

  return {
    date,
    className,
    section,
    totalStudents: enrolledStudents.length,
    presentStudents: totalPresent,
    absentStudents: totalAbsent,
    attendancePercentage: percentage,
    lecturesCount: matchingSessions.length,
    records: lectureBreakdowns,
  };
}

export interface MonthlyCalculationResult {
  month: number;
  year: number;
  className: string;
  section: string;
  totalLectures: number;
  totalPresent: number;
  totalAbsent: number;
  attendancePercentage: number;
  dailyBreakdown: {
    date: string;
    lecture: string;
    present: number;
    absent: number;
    percentage: number;
  }[];
}

export function calculateMonthlyStats(
  month: number,
  year: number,
  className: string,
  section: string
): MonthlyCalculationResult {
  const allSessions = getAttendanceSessions();
  const monthStr = month < 10 ? `0${month}` : `${month}`;
  const prefix = `${year}-${monthStr}`;
  const normCls = className.trim().toLowerCase();
  const normSec = section.trim().toLowerCase();

  const matchingSessions = allSessions.filter((s) => {
    const isDateMatch = s.date.startsWith(prefix);
    const isClassMatch = s.className.trim().toLowerCase() === normCls;
    const isSectionMatch = !normSec || s.section.trim().toLowerCase() === normSec;
    return isDateMatch && isClassMatch && isSectionMatch;
  });

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalRecordItems = 0;

  const dailyBreakdown = matchingSessions.map((session) => {
    let p = 0;
    let a = 0;
    session.records.forEach((r) => {
      if (r.status === 'Present') p++;
      else a++;
    });

    totalPresent += p;
    totalAbsent += a;
    totalRecordItems += session.records.length;

    const rate = session.records.length > 0 ? Math.round((p / session.records.length) * 1000) / 10 : 0;

    return {
      date: session.date,
      lecture: session.lecture,
      present: p,
      absent: a,
      percentage: rate,
    };
  });

  const overallPercentage =
    totalRecordItems > 0 ? Math.round((totalPresent / totalRecordItems) * 1000) / 10 : 0;

  return {
    month,
    year,
    className,
    section,
    totalLectures: matchingSessions.length,
    totalPresent,
    totalAbsent,
    attendancePercentage: overallPercentage,
    dailyBreakdown,
  };
}

export interface YearlyCalculationResult {
  academicYear: string;
  className: string;
  section: string;
  totalClasses: number;
  totalPresent: number;
  totalAbsent: number;
  attendancePercentage: number;
  monthlySummary: {
    monthName: string;
    lectures: number;
    present: number;
    absent: number;
    percentage: number;
  }[];
}

export function calculateYearlyStats(
  academicYear: string,
  className: string,
  section: string
): YearlyCalculationResult {
  const allSessions = getAttendanceSessions();
  const normCls = className.trim().toLowerCase();
  const normSec = section.trim().toLowerCase();

  const matchingSessions = allSessions.filter((s) => {
    const isClassMatch = s.className.trim().toLowerCase() === normCls;
    const isSectionMatch = !normSec || s.section.trim().toLowerCase() === normSec;
    if (!isClassMatch || !isSectionMatch) return false;

    const [sYearStr, sMonthStr] = String(s.date || '').split('-');
    const sYear = parseInt(sYearStr, 10);
    const sMonth = parseInt(sMonthStr, 10);

    if (academicYear.includes('-')) {
      const parts = academicYear.split('-').map((y) => parseInt(y.trim(), 10));
      const y1 = parts[0];
      let y2 = parts[1];
      if (!isNaN(y1) && !isNaN(y2) && y2 < 100) {
        y2 = Math.floor(y1 / 100) * 100 + y2;
      }
      if (!isNaN(sYear) && !isNaN(sMonth)) {
        if (sYear === y1 && sMonth >= 7) return true;
        if (sYear === y2 && sMonth <= 6) return true;
        return false;
      }
      return (s.academicSession || '').trim().toLowerCase() === academicYear.trim().toLowerCase();
    } else {
      return s.date.startsWith(academicYear);
    }
  });

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalMarks = 0;

  matchingSessions.forEach((s) => {
    s.records.forEach((r) => {
      if (r.status === 'Present') totalPresent++;
      else totalAbsent++;
      totalMarks++;
    });
  });

  const overallPercentage = totalMarks > 0 ? Math.round((totalPresent / totalMarks) * 1000) / 10 : 0;

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthGroups: Record<number, { lectures: number; p: number; a: number }> = {};
  for (let m = 0; m < 12; m++) {
    monthGroups[m] = { lectures: 0, p: 0, a: 0 };
  }

  matchingSessions.forEach((s) => {
    const [, mStr] = String(s.date || '').split('-');
    const parsedM = parseInt(mStr, 10);
    const m = !isNaN(parsedM) && parsedM >= 1 && parsedM <= 12 ? parsedM - 1 : new Date(s.date).getMonth();
    monthGroups[m].lectures += 1;
    s.records.forEach((r) => {
      if (r.status === 'Present') monthGroups[m].p++;
      else monthGroups[m].a++;
    });
  });

  const monthlySummary = Object.entries(monthGroups)
    .filter(([_, data]) => data.lectures > 0)
    .map(([mIdx, data]) => {
      const tot = data.p + data.a;
      return {
        monthName: monthNames[parseInt(mIdx, 10)],
        lectures: data.lectures,
        present: data.p,
        absent: data.a,
        percentage: tot > 0 ? Math.round((data.p / tot) * 1000) / 10 : 0,
      };
    });

  return {
    academicYear,
    className,
    section,
    totalClasses: matchingSessions.length,
    totalPresent,
    totalAbsent,
    attendancePercentage: overallPercentage,
    monthlySummary,
  };
}

export interface StudentStatsItem {
  studentId: string;
  collegeId?: string;
  rollNumber: string;
  studentName: string;
  className: string;
  branch?: string;
  semester?: string;
  section: string;
  totalClasses: number;
  present: number;
  absent: number;
  medicalGapDays: number;
  rawPresent: number;
  attendancePercentage: number;
  colorCategory: AttendanceColorCategory;
  riskStatus: AttendanceRiskStatus;
}

export function getClassWiseSummary(className: string, subjectFilter?: string): StudentStatsItem[] {
  const normCls = className.trim().toLowerCase();
  const allStudents = getGlobalStudents({ className });
  const allSessions = getAttendanceSessions().filter((s) => {
    if (s.className.trim().toLowerCase() !== normCls) return false;
    if (subjectFilter && subjectFilter !== 'all') {
      return (s.subject || 'General Lecture').trim().toLowerCase() === subjectFilter.trim().toLowerCase();
    }
    return true;
  });

  return allStudents.map((std) => {
    let rawPresent = 0;
    let absent = 0;

    allSessions.forEach((session) => {
      const entry = session.records.find(
        (r) =>
          r.studentId === std.id ||
          (std.collegeId && r.collegeId === std.collegeId) ||
          r.rollNumber.trim().toLowerCase() === std.rollNumber.trim().toLowerCase()
      );
      if (entry) {
        if (entry.status === 'Present') rawPresent++;
        else absent++;
      }
    });

    const total = rawPresent + absent;
    const medicalGapDays =
      !subjectFilter || subjectFilter === 'all'
        ? getStudentMedicalIncrementDays(std.id, std.rollNumber, std.className)
        : 0;
    const adjustedPresent =
      total > 0 ? Math.min(total, rawPresent + medicalGapDays) : rawPresent + medicalGapDays;
    const adjustedAbsent = total > 0 ? Math.max(0, total - adjustedPresent) : absent;
    const percentage = total > 0 ? Math.round((adjustedPresent / total) * 1000) / 10 : 0;
    const colorCategory = getAttendanceColorCategory(percentage);
    const riskStatus = getAttendanceRiskStatus(percentage);

    return {
      studentId: std.id,
      collegeId: std.collegeId,
      rollNumber: std.rollNumber,
      studentName: std.name,
      className: std.className,
      branch: std.branch,
      semester: std.semester,
      section: std.section,
      totalClasses: total,
      present: adjustedPresent,
      absent: adjustedAbsent,
      rawPresent,
      medicalGapDays,
      attendancePercentage: percentage,
      colorCategory,
      riskStatus,
    };
  });
}

export function getSectionWiseSummary(
  className: string,
  section: string,
  subjectFilter?: string
): StudentStatsItem[] {
  const normCls = className.trim().toLowerCase();
  const normSec = section.trim().toLowerCase();
  const allStudents = getGlobalStudents({ className, section });
  const allSessions = getAttendanceSessions().filter((s) => {
    if (s.className.trim().toLowerCase() !== normCls || s.section.trim().toLowerCase() !== normSec) {
      return false;
    }
    if (subjectFilter && subjectFilter !== 'all') {
      return (s.subject || 'General Lecture').trim().toLowerCase() === subjectFilter.trim().toLowerCase();
    }
    return true;
  });

  return allStudents.map((std) => {
    let rawPresent = 0;
    let absent = 0;

    allSessions.forEach((session) => {
      const entry = session.records.find(
        (r) =>
          r.studentId === std.id ||
          (std.collegeId && r.collegeId === std.collegeId) ||
          r.rollNumber.trim().toLowerCase() === std.rollNumber.trim().toLowerCase()
      );
      if (entry) {
        if (entry.status === 'Present') rawPresent++;
        else absent++;
      }
    });

    const total = rawPresent + absent;
    const medicalGapDays =
      !subjectFilter || subjectFilter === 'all'
        ? getStudentMedicalIncrementDays(std.id, std.rollNumber, std.className)
        : 0;
    const adjustedPresent =
      total > 0 ? Math.min(total, rawPresent + medicalGapDays) : rawPresent + medicalGapDays;
    const adjustedAbsent = total > 0 ? Math.max(0, total - adjustedPresent) : absent;
    const percentage = total > 0 ? Math.round((adjustedPresent / total) * 1000) / 10 : 0;
    const colorCategory = getAttendanceColorCategory(percentage);
    const riskStatus = getAttendanceRiskStatus(percentage);

    return {
      studentId: std.id,
      collegeId: std.collegeId,
      rollNumber: std.rollNumber,
      studentName: std.name,
      className: std.className,
      branch: std.branch,
      semester: std.semester,
      section: std.section,
      totalClasses: total,
      present: adjustedPresent,
      absent: adjustedAbsent,
      rawPresent,
      medicalGapDays,
      attendancePercentage: percentage,
      colorCategory,
      riskStatus,
    };
  });
}

// Mandatory Risk Rule:
// Red (CRITICAL): Below 73%
// Yellow (WARNING): 73% to below 75%
export function getAtRiskStudents(
  category: 'red' | 'yellow',
  className: string,
  section?: string
): StudentStatsItem[] {
  if (!className) return [];
  const list = section
    ? getSectionWiseSummary(className, section)
    : getClassWiseSummary(className);

  return list.filter((s) => {
    if (s.totalClasses === 0) return false;
    if (category === 'red') {
      return s.attendancePercentage < 73;
    } else {
      return s.attendancePercentage >= 73 && s.attendancePercentage < 75;
    }
  });
}

export interface StudentHistoryResult {
  found: boolean;
  student?: Student;
  totalClasses: number;
  present: number;
  absent: number;
  rawPresent?: number;
  medicalGapDays?: number;
  medicalCertificates?: MedicalCertificateRecord[];
  approvedMedicalCertificates?: MedicalCertificateRecord[];
  pendingMedicalRequests?: MedicalCertificateRecord[];
  rejectedMedicalRequests?: MedicalCertificateRecord[];
  overallPercentage: number;
  colorCategory?: AttendanceColorCategory;
  riskStatus?: AttendanceRiskStatus;
  subjectBreakdown: SubjectAttendanceSummary[];
  history: {
    sessionId: string;
    date: string;
    className: string;
    section: string;
    subject?: string;
    lecture: string;
    markedByName?: string;
    status: 'Present' | 'Absent';
  }[];
}

export function getStudentAttendanceHistory(
  identifier: string,
  className?: string
): StudentHistoryResult {
  const student = getGlobalStudentByIdentifier(identifier, className);

  if (!student) {
    return {
      found: false,
      totalClasses: 0,
      present: 0,
      absent: 0,
      overallPercentage: 0,
      subjectBreakdown: [],
      history: [],
    };
  }

  const allSessions = getAttendanceSessions();
  const history: StudentHistoryResult['history'] = [];
  const subjMap = new Map<string, { total: number; present: number; absent: number }>();
  let rawPresent = 0;
  let absent = 0;

  allSessions.forEach((session) => {
    if (
      session.className.trim().toLowerCase() !== student.className.trim().toLowerCase() ||
      (session.section && session.section.trim().toLowerCase() !== student.section.trim().toLowerCase())
    ) {
      return;
    }
    const entry = session.records.find(
      (r) =>
        r.studentId === student.id ||
        (student.collegeId && r.collegeId === student.collegeId) ||
        r.rollNumber.trim().toLowerCase() === student.rollNumber.trim().toLowerCase()
    );
    if (entry) {
      if (entry.status === 'Present') rawPresent++;
      else absent++;

      const subj = (session.subject || 'General Lecture').trim();
      const cur = subjMap.get(subj) || { total: 0, present: 0, absent: 0 };
      cur.total += 1;
      if (entry.status === 'Present') cur.present += 1;
      else cur.absent += 1;
      subjMap.set(subj, cur);

      history.push({
        sessionId: session.id,
        date: session.date,
        className: session.className,
        section: session.section,
        subject: subj,
        lecture: session.lecture,
        markedByName: session.markedByName,
        status: entry.status,
      });
    }
  });

  history.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const subjectBreakdown: SubjectAttendanceSummary[] = Array.from(subjMap.entries()).map(
    ([subject, st]) => {
      const pct = st.total > 0 ? Math.round((st.present / st.total) * 1000) / 10 : 0;
      return {
        subject,
        totalClasses: st.total,
        present: st.present,
        absent: st.absent,
        percentage: pct,
        colorCategory: getAttendanceColorCategory(pct),
        riskStatus: getAttendanceRiskStatus(pct),
      };
    }
  );

  const allMedicalRecords = getStudentMedicalCertificates(
    student.id,
    student.rollNumber,
    student.className
  );
  const approvedMedicalCertificates = allMedicalRecords.filter(isApprovedMedicalRecord);
  const pendingMedicalRequests = allMedicalRecords.filter((c) => c.status === 'Pending');
  const rejectedMedicalRequests = allMedicalRecords.filter((c) => c.status === 'Rejected');
  const medicalGapDays = approvedMedicalCertificates.reduce(
    (sum, c) => sum + Math.min(5, Math.max(1, c.gapDays || 0)),
    0
  );

  const totalClasses = rawPresent + absent;
  const adjustedPresent =
    totalClasses > 0 ? Math.min(totalClasses, rawPresent + medicalGapDays) : rawPresent + medicalGapDays;
  const adjustedAbsent = totalClasses > 0 ? Math.max(0, totalClasses - adjustedPresent) : absent;
  const overallPercentage =
    totalClasses > 0 ? Math.round((adjustedPresent / totalClasses) * 1000) / 10 : 0;
  const colorCategory = getAttendanceColorCategory(overallPercentage);
  const riskStatus = getAttendanceRiskStatus(overallPercentage);

  return {
    found: true,
    student,
    totalClasses,
    present: adjustedPresent,
    absent: adjustedAbsent,
    rawPresent,
    medicalGapDays,
    medicalCertificates: approvedMedicalCertificates,
    approvedMedicalCertificates,
    pendingMedicalRequests,
    rejectedMedicalRequests,
    overallPercentage,
    colorCategory,
    riskStatus,
    subjectBreakdown,
    history,
  };
}
