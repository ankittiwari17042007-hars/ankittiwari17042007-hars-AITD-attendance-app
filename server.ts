import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { createServer as createViteServer } from 'vite';
import {
  UserRole,
  AcademicSettings,
  AuthUserRecord,
  PasswordResetEntry,
  DatabaseSchema,
  DEFAULT_BRANCH_CODES,
  createDefaultSettings,
  getSupabaseEnvDiagnostics,
  loadDatabaseFromSupabase,
  persistDiffToSupabase,
  resolveSupabaseSessionSecret,
  revokeTokenInSupabase,
  isTokenRevokedInSupabase,
  checkSupabaseConnection,
  runSupabaseWriteProbe,
} from './src/db/supabaseStore';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '15mb' }));

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Database configuration & diagnostics (Supabase PostgreSQL primary, optional volume/local fallback)
const supabaseEnvDiag = getSupabaseEnvDiagnostics();
const RAW_DB_PATH = String(process.env.DATABASE_PATH || '').trim();
const RAW_DATA_DIR = String(process.env.DATA_DIR || '').trim();
const DATA_DIR = RAW_DB_PATH
  ? path.dirname(path.resolve(RAW_DB_PATH))
  : RAW_DATA_DIR
    ? path.resolve(RAW_DATA_DIR)
    : path.join(process.cwd(), 'data');
const DB_FILE = RAW_DB_PATH
  ? path.resolve(RAW_DB_PATH)
  : path.join(DATA_DIR, 'database.json');
const SESSION_SECRET_FILE = path.join(DATA_DIR, '.session_secret');
type StorageMode = 'supabase-postgresql' | 'persistent-env-path' | 'local-filesystem';
const STORAGE_MODE: StorageMode = supabaseEnvDiag.configured
  ? 'supabase-postgresql'
  : RAW_DB_PATH || RAW_DATA_DIR
    ? 'persistent-env-path'
    : 'local-filesystem';
const IS_SUPABASE_MODE = STORAGE_MODE === 'supabase-postgresql';

function resolveSessionSecret(): string {
  const envSecret = String(process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  if (IS_SUPABASE_MODE) {
    return crypto.randomBytes(32).toString('hex');
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const stored = fs.readFileSync(SESSION_SECRET_FILE, 'utf-8').trim();
      if (stored.length >= 32) return stored;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

let SESSION_SECRET = resolveSessionSecret();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface DbErrorLogEntry {
  timestamp: number;
  operation: string;
  code: string;
  errno?: number;
  message: string;
  path: string;
  uid?: number;
  gid?: number;
  dirMode?: string;
  fileMode?: string;
}

let lastDbWriteError: string | null = null;
let lastDbWriteAt: number | null = null;
let lastDbWriteBytes: number | null = null;
const dbErrorHistory: DbErrorLogEntry[] = [];

function getStatModeOctal(targetPath: string): string | undefined {
  try {
    const st = fs.statSync(targetPath);
    return '0' + (st.mode & 0o777).toString(8);
  } catch {
    return undefined;
  }
}

function recordDbError(operation: string, err: any, targetPath = DB_FILE): DbErrorLogEntry {
  const entry: DbErrorLogEntry = {
    timestamp: Date.now(),
    operation,
    code: String(err?.code || 'UNKNOWN'),
    errno: typeof err?.errno === 'number' ? err.errno : undefined,
    message: String(err?.message || err || 'Unknown database error'),
    path: targetPath,
    uid: typeof process.getuid === 'function' ? process.getuid() : undefined,
    gid: typeof process.getgid === 'function' ? process.getgid() : undefined,
    dirMode: getStatModeOctal(DATA_DIR),
    fileMode: getStatModeOctal(DB_FILE),
  };
  lastDbWriteError = `[${entry.code}] ${entry.message}`;
  dbErrorHistory.unshift(entry);
  if (dbErrorHistory.length > 25) {
    dbErrorHistory.length = 25;
  }
  console.error('[DB_ERROR]', JSON.stringify(entry));
  return entry;
}

function createEmptyDatabaseSchema(): DatabaseSchema {
  return {
    users: [],
    students: [],
    classes: [],
    subjects: [],
    professors: [],
    assignments: [],
    attendance: [],
    medicalCertificates: [],
    attendanceCorrections: [],
    auditLogs: [],
    notifications: [],
    alertHistory: [],
    passwordResets: [],
    settings: createDefaultSettings(),
  };
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  try {
    const keyBuf = Buffer.from(key, 'hex');
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function hashOtp(otp: string, salt: string): string {
  return crypto.scryptSync(otp, salt, 32).toString('hex');
}

function verifyOtpHash(otp: string, salt: string, expectedHex: string): boolean {
  try {
    const derived = crypto.scryptSync(otp, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

interface TokenPayload {
  uid: string;
  role: UserRole;
  email: string;
  iat?: number;
  exp: number;
}

const revokedTokenHashes = new Map<string, number>();

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function revokeSessionTokenAsync(token: string, exp?: number): Promise<void> {
  const now = Date.now();
  for (const [k, expiry] of revokedTokenHashes.entries()) {
    if (expiry < now) revokedTokenHashes.delete(k);
  }
  const tokenHash = hashSessionToken(token);
  const expiry = exp && exp > now ? exp : now + SESSION_TTL_MS;
  revokedTokenHashes.set(tokenHash, expiry);
  if (IS_SUPABASE_MODE) {
    await revokeTokenInSupabase(tokenHash, expiry);
  }
}

function createSessionToken(payload: Omit<TokenPayload, 'exp' | 'iat'>): string {
  const now = Date.now();
  const fullPayload: TokenPayload = {
    ...payload,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): TokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const tokenHash = hashSessionToken(token);
  const revokedExp = revokedTokenHashes.get(tokenHash);
  if (revokedExp !== undefined) {
    if (revokedExp >= Date.now()) return null;
    revokedTokenHashes.delete(tokenHash);
  }
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as TokenPayload;
    if (!parsed || !parsed.uid || !parsed.role || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = decodeURIComponent(part.slice(idx + 1).trim());
      result[key] = val;
    }
  });
  return result;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `aitd_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    'aitd_session=',
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function sanitizeUser(u: AuthUserRecord) {
  return {
    id: u.id,
    userId: u.userId,
    email: u.email,
    name: u.name,
    role: u.role,
    studentId: u.role === 'student' ? u.profileRefId : undefined,
    professorId: u.role === 'teacher' ? u.profileRefId : undefined,
    collegeId: u.collegeId,
    admissionYear: u.admissionYear,
    rollNumber: u.rollNumber,
    course: u.course,
    branch: u.branch,
    semester: u.semester,
    className: u.className,
    section: u.section,
    teacherId: u.teacherId,
    employeeId: u.employeeId,
    mobileNumber: u.mobileNumber,
    designation: u.designation,
    department: u.department,
    status: u.status || 'Active',
    assignedClasses: u.assignedClasses || [],
    assignedSubjects: u.assignedSubjects || [],
  };
}

function sanitizeProfessor(p: any) {
  const { password: _pw, passwordHash: _ph, ...rest } = p || {};
  return {
    ...rest,
    status: rest.status || 'Active',
  };
}

function normalizeAdmissionYear2Digit(rawYear?: string, fallback2Digit = '26'): string {
  const digits = String(rawYear || '').replace(/\D/g, '');
  if (digits.length >= 4) return digits.slice(-2);
  if (digits.length === 2) return digits;
  if (digits.length === 1) return digits.padStart(2, '0');
  const fbDigits = String(fallback2Digit || '26').replace(/\D/g, '');
  return fbDigits.slice(-2).padStart(2, '0');
}

function resolveBranchAndCode(
  rawBranchOrClass: string,
  branchCodes: Record<string, string>
): { branchName: string; branchCode: string } {
  const input = String(rawBranchOrClass || 'CSE').trim();
  const entries = Object.entries(branchCodes || DEFAULT_BRANCH_CODES);

  // 1. Exact case-insensitive key match
  for (const [key, code] of entries) {
    if (key.toLowerCase() === input.toLowerCase()) {
      return { branchName: key, branchCode: String(code).toUpperCase() };
    }
  }
  // 2. Exact code match
  for (const [key, code] of entries) {
    if (String(code).toLowerCase() === input.toLowerCase()) {
      return { branchName: key, branchCode: String(code).toUpperCase() };
    }
  }
  // 3. Substring match (e.g. "B.Tech CSE 3rd Year" -> CSE -> CS)
  const upperInput = input.toUpperCase();
  for (const [key, code] of entries) {
    if (upperInput.includes(key.toUpperCase())) {
      return { branchName: key, branchCode: String(code).toUpperCase() };
    }
  }

  const fallbackCode = upperInput.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'GEN';
  return { branchName: input || 'CSE', branchCode: fallbackCode };
}

function formatRollThreeDigits(rawRoll: string): string {
  const trimmed = String(rawRoll || '').trim();
  if (/^\d+$/.test(trimmed)) {
    const n = parseInt(trimmed, 10);
    return n < 1000 ? String(n).padStart(3, '0') : String(n);
  }
  return trimmed.toUpperCase().replace(/\s+/g, '');
}

function buildCollegeId(
  admissionYear: string | undefined,
  branchOrClass: string,
  rollNumber: string,
  settings: AcademicSettings
): string {
  const yy = normalizeAdmissionYear2Digit(admissionYear, settings.defaultAdmissionYear);
  const { branchCode } = resolveBranchAndCode(branchOrClass, settings.branchCodes);
  const roll = formatRollThreeDigits(rollNumber);
  return `${yy}-${branchCode}-${roll}`;
}

function generateUniqueCollegeIdForMigration(
  existingSet: Set<string>,
  baseId: string
): string {
  if (!existingSet.has(baseId.toLowerCase())) {
    return baseId;
  }
  let suffix = 1;
  while (existingSet.has(`${baseId}-${suffix}`.toLowerCase())) {
    suffix++;
  }
  return `${baseId}-${suffix}`;
}

interface SmtpResolvedConfig {
  configured: boolean;
  connectionUrl?: string;
  service?: string;
  host?: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

const SMTP_SERVICE_PRESETS: Record<string, { host: string; port: number; secure: boolean }> = {
  gmail: { host: 'smtp.gmail.com', port: 587, secure: false },
  outlook: { host: 'smtp-mail.outlook.com', port: 587, secure: false },
  office365: { host: 'smtp.office365.com', port: 587, secure: false },
  zoho: { host: 'smtp.zoho.com', port: 465, secure: true },
  brevo: { host: 'smtp-relay.brevo.com', port: 587, secure: false },
  sendinblue: { host: 'smtp-relay.brevo.com', port: 587, secure: false },
  sendgrid: { host: 'smtp.sendgrid.net', port: 587, secure: false },
  mailgun: { host: 'smtp.mailgun.org', port: 587, secure: false },
  yahoo: { host: 'smtp.mail.yahoo.com', port: 465, secure: true },
  icloud: { host: 'smtp.mail.me.com', port: 587, secure: false },
};

function getSmtpConfig(): SmtpResolvedConfig {
  const connectionUrl = String(process.env.SMTP_URL || '').trim();
  const service = String(process.env.SMTP_SERVICE || '').trim();
  const serviceKey = service.toLowerCase();
  const preset = SMTP_SERVICE_PRESETS[serviceKey];

  let host = String(process.env.SMTP_HOST || '').trim();
  const user = String(process.env.SMTP_USER || '').trim();
  let pass = String(process.env.SMTP_PASS || '').trim();
  const portRaw = Number(process.env.SMTP_PORT || '');
  const secureEnv = String(process.env.SMTP_SECURE || '').trim().toLowerCase();

  if (!host && preset) {
    host = preset.host;
  }

  // Normalize Gmail 16-character App Passwords if pasted with spaces (e.g. "abcd efgh ijkl mnop")
  if (
    pass &&
    (serviceKey === 'gmail' || host.toLowerCase().includes('gmail.com')) &&
    pass.replace(/\s+/g, '').length === 16
  ) {
    pass = pass.replace(/\s+/g, '');
  }

  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : preset ? preset.port : 587;
  const secure =
    secureEnv === 'true'
      ? true
      : secureEnv === 'false'
      ? false
      : port === 465 || Boolean(preset?.secure && !portRaw);
  const from =
    String(process.env.SMTP_FROM || '').trim() ||
    (user ? `"AITD Attendance Manager" <${user}>` : 'noreply@aitd.ac.in');
  const configured = Boolean(connectionUrl || ((host || service) && user && pass));

  return {
    configured,
    connectionUrl: connectionUrl || undefined,
    service: service || undefined,
    host: host || undefined,
    port,
    secure,
    user: user || undefined,
    pass: pass || undefined,
    from,
  };
}

function createSmtpTransporter(cfg: SmtpResolvedConfig) {
  if (cfg.connectionUrl) {
    return nodemailer.createTransport(cfg.connectionUrl);
  }
  return nodemailer.createTransport({
    ...(cfg.service ? { service: cfg.service } : {}),
    ...(cfg.host ? { host: cfg.host } : {}),
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure && cfg.port === 587,
    auth: { user: cfg.user!, pass: cfg.pass! },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: { minVersion: 'TLSv1.2' },
  });
}

function classifySmtpError(err: any, cfg: SmtpResolvedConfig): string {
  const code = String(err?.code || '').toUpperCase();
  const responseCode = Number(err?.responseCode || 0);
  const msg = String(err?.message || 'SMTP dispatch failed');

  if (code === 'EAUTH' || responseCode === 535 || responseCode === 534) {
    return 'Mail server authentication failed. Verify SMTP_USER and SMTP_PASS (Gmail accounts require a 16-character App Password).';
  }
  if (code === 'ECONNECTION' || code === 'ECONNREFUSED' || code === 'ENOTFOUND') {
    return `Could not reach mail server (${cfg.host || cfg.service}:${cfg.port}). Check SMTP_HOST and SMTP_PORT.`;
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKET') {
    return `Mail server connection timed out (${cfg.host || cfg.service}:${cfg.port}). Verify port (${cfg.port}) and SMTP_SECURE (${cfg.secure}).`;
  }
  return `Mail delivery failed: ${msg}`;
}

async function sendEmailIfConfigured(options: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}): Promise<{ sentViaSmtp: boolean; smtpConfigured: boolean; error?: string }> {
  const cfg = getSmtpConfig();

  if (!cfg.configured || !options.to || !options.to.includes('@')) {
    return { sentViaSmtp: false, smtpConfigured: cfg.configured };
  }

  try {
    const transporter = createSmtpTransporter(cfg);
    await transporter.sendMail({
      from: cfg.from,
      to: options.to,
      replyTo: options.replyTo,
      subject: options.subject,
      text: options.text,
      ...(options.html ? { html: options.html } : {}),
    });
    return { sentViaSmtp: true, smtpConfigured: true };
  } catch (err: any) {
    const friendlyError = classifySmtpError(err, cfg);
    console.error('SMTP email dispatch error:', friendlyError, err?.message || err);
    return { sentViaSmtp: false, smtpConfigured: true, error: friendlyError };
  }
}

function escapeResetEmailHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskRecoveryEmail(email: string): string {
  const parts = String(email || '').trim().split('@');
  if (parts.length !== 2) return '***';
  const [local, domain] = parts;
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function resolveAppBaseUrl(req: Request): string {
  const configured = String(process.env.APP_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall back to request origin below
    }
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const proto = forwardedProto === 'https' || req.secure ? 'https' : 'http';
  const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  if (/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
    return `${proto}://${rawHost}`;
  }
  return `http://localhost:${PORT}`;
}

const MAX_IMAGE_DATA_URI_LENGTH = 8 * 1024 * 1024;
function isValidImageOrDocumentDataUrl(value: string): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_DATA_URI_LENGTH) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  if (/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

let cachedDbTemplate: DatabaseSchema | null = null;
let cachedDbMtimeMs = -1;
let cachedDbCtimeMs = -1;
let cachedDbSize = -1;
let cachedDbIno = -1;

function ensureDatabase(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      const initialData: DatabaseSchema = {
        users: [],
        students: [],
        classes: [],
        subjects: [],
        professors: [],
        assignments: [],
        attendance: [],
        medicalCertificates: [],
        attendanceCorrections: [],
        auditLogs: [],
        notifications: [],
        alertHistory: [],
        passwordResets: [],
        settings: createDefaultSettings(),
      };
      fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2), 'utf-8');
    }
  } catch (err: any) {
    recordDbError('ensureDatabase', err, DATA_DIR);
    throw err;
  }
}

function readDb(): DatabaseSchema {
  ensureDatabase();
  try {
    const st = fs.statSync(DB_FILE);
    if (
      cachedDbTemplate &&
      st.mtimeMs === cachedDbMtimeMs &&
      st.ctimeMs === cachedDbCtimeMs &&
      st.size === cachedDbSize &&
      st.ino === cachedDbIno
    ) {
      return structuredClone(cachedDbTemplate);
    }
  } catch {
    // proceed to full disk read
  }

  const raw = fs.readFileSync(DB_FILE, 'utf-8');
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch (err: any) {
    recordDbError('readDb:JSON.parse', err, DB_FILE);
    try {
      const backupPath = `${DB_FILE}.corrupt.${Date.now()}.bak`;
      fs.copyFileSync(DB_FILE, backupPath);
    } catch {
      // ignore backup failure
    }
    parsed = {};
  }

  const defaultSettings = createDefaultSettings();
  const parsedSettings = parsed.settings || {};
  const now = Date.now();
  const rawResets = Array.isArray(parsed.passwordResets) ? parsed.passwordResets : [];
  const activeResets = rawResets.filter(
    (entry: PasswordResetEntry) =>
      entry &&
      ((entry.expiresAt && entry.expiresAt > now) ||
        (entry.resetExpiresAt && entry.resetExpiresAt > now))
  );

  const db: DatabaseSchema = {
    users: Array.isArray(parsed.users) ? parsed.users : [],
    students: Array.isArray(parsed.students) ? parsed.students : [],
    classes: Array.isArray(parsed.classes) ? parsed.classes : [],
    subjects: Array.isArray(parsed.subjects) ? parsed.subjects : [],
    professors: Array.isArray(parsed.professors) ? parsed.professors : [],
    assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
    attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
    medicalCertificates: Array.isArray(parsed.medicalCertificates) ? parsed.medicalCertificates : [],
    attendanceCorrections: Array.isArray(parsed.attendanceCorrections) ? parsed.attendanceCorrections : [],
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    alertHistory: Array.isArray(parsed.alertHistory) ? parsed.alertHistory : [],
    passwordResets: activeResets,
    settings: {
      academicYear: parsedSettings.academicYear || defaultSettings.academicYear,
      defaultAdmissionYear: parsedSettings.defaultAdmissionYear || defaultSettings.defaultAdmissionYear,
      branchCodes:
        parsedSettings.branchCodes && typeof parsedSettings.branchCodes === 'object'
          ? { ...DEFAULT_BRANCH_CODES, ...parsedSettings.branchCodes }
          : defaultSettings.branchCodes,
      attendanceThreshold: Number(parsedSettings.attendanceThreshold) || 75,
    },
  };

  let migrated =
    !parsed.settings ||
    !parsed.assignments ||
    !parsed.alertHistory ||
    !parsed.passwordResets ||
    activeResets.length !== rawResets.length;

    // Migrate any legacy professors that had plaintext password into hashed users
    db.professors = db.professors.map((prof: any) => {
      if (prof && prof.password) {
        const existingUser = db.users.find(
          (u) => u.role === 'teacher' && (u.profileRefId === prof.id || u.userId === prof.userId)
        );
        if (!existingUser) {
          const email = (prof.email || `${prof.userId}@aitd.ac.in`).toLowerCase();
          db.users.push({
            id: 'usr_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
            userId: prof.userId,
            email,
            name: prof.name,
            role: 'teacher',
            passwordHash: hashPassword(String(prof.password)),
            profileRefId: prof.id,
            teacherId: prof.teacherId || prof.userId,
            designation: prof.designation || 'Faculty',
            department: prof.department || 'CSE',
            status: prof.status || 'Active',
            assignedClasses: Array.isArray(prof.assignedClasses) ? prof.assignedClasses : [],
            assignedSubjects: Array.isArray(prof.assignedSubjects) ? prof.assignedSubjects : [],
            createdAt: prof.createdAt || Date.now(),
          });
        }
        const { password: _pw, ...cleanProf } = prof;
        migrated = true;
        return { ...cleanProf, status: cleanProf.status || 'Active' };
      }
      if (prof && !prof.status) {
        migrated = true;
        return { ...prof, status: 'Active' };
      }
      return prof;
    });

    // Migrate students to guarantee permanent unique College ID (YY-BR-ROLL)
    const usedCollegeIds = new Set<string>();
    db.students.forEach((s: any) => {
      if (s && s.collegeId) usedCollegeIds.add(String(s.collegeId).trim().toLowerCase());
    });

    db.students = db.students.map((s: any) => {
      if (!s) return s;
      let changed = false;
      const resolved = resolveBranchAndCode(s.branch || s.className || 'CSE', db.settings.branchCodes);
      const admYear = s.admissionYear || `20${db.settings.defaultAdmissionYear}`;
      let collegeId = s.collegeId ? String(s.collegeId).trim().toUpperCase() : '';
      if (!collegeId) {
        const base = buildCollegeId(admYear, s.branch || s.className || 'CSE', s.rollNumber || '000', db.settings);
        collegeId = generateUniqueCollegeIdForMigration(usedCollegeIds, base);
        usedCollegeIds.add(collegeId.toLowerCase());
        changed = true;
      }
      if (!s.branch) {
        changed = true;
      }
      if (!s.admissionYear) {
        changed = true;
      }
      if (!s.status) {
        changed = true;
      }
      if (changed) migrated = true;
      return {
        ...s,
        collegeId,
        branch: s.branch || resolved.branchName,
        admissionYear: admYear,
        status: s.status || 'Active',
      };
    });

    // NOTE: Do not auto-recreate classes from students on readDb();
    // classes are managed explicitly via /api/classes, /api/students, and /api/hod/assignments.

    // Sync collegeId onto student AuthUserRecords
    const studentById = new Map<string, any>();
    db.students.forEach((s: any) => studentById.set(s.id, s));
    db.users = db.users.map((u) => {
      if (u.role === 'student' && u.profileRefId && studentById.has(u.profileRefId)) {
        const std = studentById.get(u.profileRefId);
        const stdStatus = std.status || 'Active';
        if (u.collegeId !== std.collegeId || u.userId !== std.collegeId || u.status !== stdStatus) {
          migrated = true;
          return {
            ...u,
            collegeId: std.collegeId,
            userId: std.collegeId,
            admissionYear: std.admissionYear,
            branch: std.branch,
            status: stdStatus,
          };
        }
      }
      return u;
    });

    // Enrich attendance entries with collegeId
    db.attendance = db.attendance.map((sess: any) => {
      if (!sess || !Array.isArray(sess.records)) return sess;
      let sessChanged = false;
      const records = sess.records.map((r: any) => {
        if (!r.collegeId && r.studentId && studentById.has(r.studentId)) {
          sessChanged = true;
          return { ...r, collegeId: studentById.get(r.studentId).collegeId };
        }
        return r;
      });
      if (sessChanged) migrated = true;
      return sessChanged ? { ...sess, records } : sess;
    });

    if (migrated) {
      writeDb(db, 'readDb:migration');
    } else {
      try {
        const st = fs.statSync(DB_FILE);
        cachedDbTemplate = structuredClone(db);
        cachedDbMtimeMs = st.mtimeMs;
        cachedDbCtimeMs = st.ctimeMs;
        cachedDbSize = st.size;
        cachedDbIno = st.ino;
      } catch {
        // ignore stat errors
      }
    }

    return db;
}

function writeDb(data: DatabaseSchema, context = 'mutation'): boolean {
  let payload = '';
  try {
    ensureDatabase();
    payload = JSON.stringify(data, null, 2);
  } catch (prepErr: any) {
    recordDbError(`writeDb(${context}):prepare`, prepErr, DB_FILE);
    return false;
  }

  const tempFile = `${DB_FILE}.tmp.${process.pid}.${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    const fd = fs.openSync(tempFile, 'w', 0o664);
    try {
      fs.writeFileSync(fd, payload, 'utf-8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.renameSync(tempFile, DB_FILE);
    } catch (renameErr: any) {
      // Fallback for overlay/bind-mount filesystems where atomic rename across files can fail
      try { fs.unlinkSync(tempFile); } catch { /* ignore */ }
      fs.writeFileSync(DB_FILE, payload, 'utf-8');
      if (renameErr && renameErr.code !== 'EXDEV' && renameErr.code !== 'EBUSY' && renameErr.code !== 'EPERM') {
        console.warn(`[DB_WARN] writeDb(${context}) rename fallback used:`, renameErr.code || renameErr.message);
      }
    }
    lastDbWriteError = null;
    lastDbWriteAt = Date.now();
    lastDbWriteBytes = Buffer.byteLength(payload, 'utf-8');
    try {
      const st = fs.statSync(DB_FILE);
      cachedDbTemplate = structuredClone(data);
      cachedDbMtimeMs = st.mtimeMs;
      cachedDbCtimeMs = st.ctimeMs;
      cachedDbSize = st.size;
      cachedDbIno = st.ino;
    } catch {
      cachedDbTemplate = null;
      cachedDbMtimeMs = -1;
      cachedDbCtimeMs = -1;
      cachedDbSize = -1;
      cachedDbIno = -1;
    }
    return true;
  } catch (err: any) {
    try {
      if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    } catch { /* ignore */ }
    cachedDbTemplate = null;
    cachedDbMtimeMs = -1;
    cachedDbCtimeMs = -1;
    cachedDbSize = -1;
    cachedDbIno = -1;
    recordDbError(`writeDb(${context})`, err, DB_FILE);
    return false;
  }
}

function checkDbWritable(): { writable: boolean; error?: string } {
  if (IS_SUPABASE_MODE) {
    return { writable: true };
  }
  try {
    ensureDatabase();
    fs.accessSync(DATA_DIR, fs.constants.W_OK);
    fs.accessSync(DB_FILE, fs.constants.R_OK | fs.constants.W_OK);
    return { writable: true };
  } catch (err: any) {
    const msg = `[${err?.code || 'ACCESS_ERR'}] ${err?.message || 'Database directory or file is not writable'}`;
    return { writable: false, error: msg };
  }
}

async function loadDbWithSnapshot(): Promise<{ db: DatabaseSchema; snapshot: DatabaseSchema }> {
  if (IS_SUPABASE_MODE) {
    try {
      const db = await loadDatabaseFromSupabase();
      return { db, snapshot: structuredClone(db) };
    } catch (err: any) {
      recordDbError('supabase:loadDatabase', err, 'supabase://public');
      throw err;
    }
  }
  const db = readDb();
  return { db, snapshot: structuredClone(db) };
}

async function saveDbWithSnapshot(
  data: DatabaseSchema,
  context = 'mutation',
  snapshot?: DatabaseSchema
): Promise<boolean> {
  if (IS_SUPABASE_MODE) {
    try {
      const mutatedBytes = await persistDiffToSupabase(
        data,
        snapshot || createEmptyDatabaseSchema(),
        context
      );
      lastDbWriteError = null;
      lastDbWriteAt = Date.now();
      lastDbWriteBytes = mutatedBytes;
      return true;
    } catch (err: any) {
      recordDbError(`supabase:${context}`, err, 'supabase://public');
      return false;
    }
  }
  return writeDb(data, context);
}

function sortStudents(students: any[]): any[] {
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

// Color & Risk Helpers (Mandatory Rule: >=75% Green/SAFE, 73%-<75% Yellow/WARNING, <73% Red/CRITICAL)
function getColorCategory(percentage: number): 'green' | 'yellow' | 'red' {
  if (percentage >= 75) return 'green';
  if (percentage >= 73) return 'yellow';
  return 'red';
}

function getRiskStatus(percentage: number): 'SAFE' | 'WARNING' | 'CRITICAL' {
  if (percentage >= 75) return 'SAFE';
  if (percentage >= 73) return 'WARNING';
  return 'CRITICAL';
}

const STANDARD_SEMESTERS = [
  'Semester 1',
  'Semester 2',
  'Semester 3',
  'Semester 4',
  'Semester 5',
  'Semester 6',
  'Semester 7',
  'Semester 8',
];

function normalizeSemesterLabel(raw?: string, fallback = 'Semester 1'): string {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  const m = s.match(/([1-8])/);
  if (m) {
    return `Semester ${m[1]}`;
  }
  return s;
}

function isApprovedMedicalRecord(m: any): boolean {
  return !m?.status || m.status === 'Approved';
}

// Teacher Assignment Authorization Helpers
function normalizeClassKey(className: string, section?: string): string {
  const cls = (className || '').trim().toLowerCase();
  const sec = (section || '').trim().toLowerCase();
  return sec ? `${cls}::${sec}` : cls;
}

function isTeacherAuthorizedForClass(user: AuthUserRecord, className: string, section?: string): boolean {
  if (user.role === 'hod') return true;
  if (user.role !== 'teacher') return false;
  const assigned = user.assignedClasses || [];
  if (assigned.length === 0) return false;
  const targetExact = normalizeClassKey(className, section);
  const targetClassOnly = normalizeClassKey(className);
  return assigned.some((entry) => {
    const norm = entry.trim().toLowerCase();
    if (norm === '*') return true;
    if (norm === targetExact || norm === targetClassOnly) return true;
    // Also support formats like "CSE - A", "CSE - Sec A", "CSE (Section A)", or "CSE-A"
    const cleaned = norm
      .replace(/\s*[-–|()]\s*/g, '::')
      .replace(/::+/g, '::')
      .replace(/\b(?:sec(?:tion)?\.?\s+)/gi, '')
      .replace(/::\s+/g, '::')
      .replace(/^::|::$/g, '');
    return cleaned === targetExact || cleaned === targetClassOnly;
  });
}

function isTeacherAuthorizedForSubject(user: AuthUserRecord, subjectName?: string, db?: DatabaseSchema): boolean {
  if (user.role === 'hod') return true;
  if (user.role !== 'teacher') return false;
  const normTarget = String(subjectName || '').trim().toLowerCase();
  if (!normTarget) return true;

  const assigned = (user.assignedSubjects || []).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const assignmentSubjects = db
    ? (db.assignments || [])
        .filter(
          (a: any) =>
            a.teacherId === user.profileRefId ||
            (a.teacherEmail && a.teacherEmail.toLowerCase() === user.email.toLowerCase())
        )
        .map((a: any) => String(a.subject || '').trim().toLowerCase())
        .filter(Boolean)
    : [];

  const combined = Array.from(new Set([...assigned, ...assignmentSubjects]));
  if (combined.length === 0) return true; // fallback only when teacher has zero subject restrictions configured
  if (combined.includes('*')) return true;
  return combined.includes(normTarget);
}

function syncStudentLowAttendanceNotifications(
  db: DatabaseSchema,
  targetStudentIds?: string[]
) {
  db.notifications = db.notifications || [];
  const threshold = Number(db.settings?.attendanceThreshold) || 75;
  const idSet = targetStudentIds && targetStudentIds.length > 0 ? new Set(targetStudentIds) : null;

  (db.students || []).forEach((student: any) => {
    if (idSet && !idSet.has(student.id)) return;
    if (student.status === 'Inactive') return;

    const studentUser = (db.users || []).find(
      (u) =>
        u.role === 'student' &&
        (u.profileRefId === student.id ||
          (student.collegeId && u.collegeId && u.collegeId.toLowerCase() === String(student.collegeId).toLowerCase()))
    );
    if (!studentUser) return;

    const currentSemester = normalizeSemesterLabel(student.semester || studentUser.semester || 'Semester 1');
    const subjMap = new Map<string, { total: number; present: number }>();
    let rawPresent = 0;
    let totalClasses = 0;

    (db.attendance || []).forEach((session: any) => {
      const matchClass =
        session.className?.trim().toLowerCase() === student.className?.trim().toLowerCase() &&
        (!session.section || session.section.trim().toLowerCase() === student.section?.trim().toLowerCase());
      if (!matchClass) return;

      const sessSemester = normalizeSemesterLabel(session.semester || currentSemester, currentSemester);
      if (sessSemester !== currentSemester) return;

      const entry = (session.records || []).find(
        (r: any) =>
          r.studentId === student.id ||
          (student.collegeId && r.collegeId === student.collegeId) ||
          r.rollNumber?.trim().toLowerCase() === student.rollNumber?.trim().toLowerCase()
      );
      if (!entry) return;

      totalClasses++;
      if (entry.status === 'Present') rawPresent++;
      const subj = (session.subject || 'General Lecture').trim();
      const cur = subjMap.get(subj) || { total: 0, present: 0 };
      cur.total++;
      if (entry.status === 'Present') cur.present++;
      subjMap.set(subj, cur);
    });

    const medicalGapDays = (db.medicalCertificates || [])
      .filter((m: any) => {
        const matchesStudent =
          m.studentId === student.id ||
          (student.collegeId && m.collegeId === student.collegeId) ||
          (m.rollNumber?.trim().toLowerCase() === student.rollNumber?.trim().toLowerCase() &&
            m.className?.trim().toLowerCase() === student.className?.trim().toLowerCase());
        if (!matchesStudent || !isApprovedMedicalRecord(m)) return false;
        return normalizeSemesterLabel(m.semester || currentSemester, currentSemester) === currentSemester;
      })
      .reduce((sum: number, c: any) => sum + Math.min(5, Math.max(1, Number(c.gapDays) || 0)), 0);

    const present = totalClasses > 0 ? Math.min(totalClasses, rawPresent + medicalGapDays) : 0;
    const percentage = totalClasses > 0 ? Math.round((present / totalClasses) * 1000) / 10 : 0;
    const notifId = `notif_low_${student.id}`;
    const existingIdx = db.notifications.findIndex(
      (n: any) => n.recipientUserId === studentUser.id && n.id === notifId
    );

    if (totalClasses > 0 && percentage < threshold) {
      const classesNeededForThreshold = Math.max(
        1,
        Math.ceil((threshold * totalClasses - 100 * present) / (100 - threshold))
      );
      const lowSubjectsList = Array.from(subjMap.entries())
        .map(([subject, st]) => ({
          subject,
          totalClasses: st.total,
          percentage: st.total > 0 ? Math.round((st.present / st.total) * 1000) / 10 : 0,
        }))
        .filter((s) => s.totalClasses > 0 && s.percentage < threshold);

      const notifTitle =
        percentage < 73
          ? `Critical Attendance Alert (${percentage}%)`
          : `Low Attendance Warning (${percentage}%)`;
      const notifMessage =
        `Your ${currentSemester} attendance is ${percentage}% (below ${threshold}%). Attend ${classesNeededForThreshold} consecutive classes to reach ${threshold}%.` +
        (lowSubjectsList.length > 0
          ? ` Low subjects: ${lowSubjectsList.map((s) => `${s.subject} (${s.percentage}%)`).join(', ')}.`
          : '');

      if (existingIdx === -1) {
        db.notifications.unshift({
          id: notifId,
          recipientUserId: studentUser.id,
          recipientRole: 'student',
          title: notifTitle,
          message: notifMessage,
          type: 'warning',
          read: false,
          createdAt: Date.now(),
        });
      } else if (db.notifications[existingIdx].message !== notifMessage) {
        db.notifications[existingIdx] = {
          ...db.notifications[existingIdx],
          title: notifTitle,
          message: notifMessage,
          read: false,
          createdAt: Date.now(),
        };
      }
    } else if (existingIdx !== -1) {
      db.notifications.splice(existingIdx, 1);
    }
  });
}

function appendAuditLog(
  db: DatabaseSchema,
  actor: AuthUserRecord,
  entry: {
    action: string;
    entityType:
      | 'attendance'
      | 'correction'
      | 'medical'
      | 'student'
      | 'teacher'
      | 'subject'
      | 'class'
      | 'assignment'
      | 'settings'
      | 'alert';
    entityId: string;
    targetLabel: string;
    previousValue: string;
    newValue: string;
  }
) {
  db.auditLogs = db.auditLogs || [];
  db.auditLogs.unshift({
    id: 'aud_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    targetLabel: entry.targetLabel,
    previousValue: entry.previousValue,
    newValue: entry.newValue,
    timestamp: Date.now(),
  });
}

function pushNotification(
  db: DatabaseSchema,
  notif: {
    recipientUserId?: string;
    recipientRole?: UserRole | 'all';
    title: string;
    message: string;
    type: 'warning' | 'correction' | 'info' | 'success';
  }
) {
  db.notifications = db.notifications || [];
  db.notifications.unshift({
    id: 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    recipientUserId: notif.recipientUserId,
    recipientRole: notif.recipientRole,
    title: notif.title,
    message: notif.message,
    type: notif.type,
    read: false,
    createdAt: Date.now(),
  });
  // Keep latest 500 notifications
  if (db.notifications.length > 500) {
    db.notifications = db.notifications.slice(0, 500);
  }
}

// Express Auth Middleware
interface AuthenticatedRequest extends Request {
  authUser?: AuthUserRecord;
  authDb?: DatabaseSchema;
  authDbSnapshot?: DatabaseSchema;
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.aitd_session) {
    return cookies.aitd_session;
  }
  return null;
}

type SessionResolution =
  | { ok: true; user: AuthUserRecord; db: DatabaseSchema; snapshot: DatabaseSchema }
  | { ok: false; status: number; error: string };

async function resolveSessionFromRequest(req: Request): Promise<SessionResolution> {
  const token = extractToken(req);
  if (!token) {
    return { ok: false, status: 401, error: 'Authentication required. Please log in.' };
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    return { ok: false, status: 401, error: 'Session expired or invalid. Please log in again.' };
  }

  if (IS_SUPABASE_MODE && (await isTokenRevokedInSupabase(hashSessionToken(token)))) {
    return { ok: false, status: 401, error: 'Session expired or invalid. Please log in again.' };
  }

  const { db, snapshot } = await loadDbWithSnapshot();
  let user = db.users.find((u) => u.id === payload.uid);

  // Support env-configured HOD if present
  if (!user && payload.role === 'hod' && process.env.HOD_DEFAULT_EMAIL && payload.email === process.env.HOD_DEFAULT_EMAIL.toLowerCase()) {
    user = {
      id: payload.uid,
      userId: 'hod',
      email: process.env.HOD_DEFAULT_EMAIL.toLowerCase(),
      name: process.env.HOD_DEFAULT_NAME || 'Head of Department (HOD)',
      role: 'hod',
      passwordHash: '',
      createdAt: Date.now(),
    };
  }

  if (!user) {
    return { ok: false, status: 401, error: 'User account not found.' };
  }

  if (user.tokenValidAfter && (!payload.iat || payload.iat < user.tokenValidAfter)) {
    return { ok: false, status: 401, error: 'Session invalidated after password update. Please log in again.' };
  }

  // Enforce Active/Inactive account status on every authenticated request
  if (user.role === 'teacher') {
    const prof = db.professors.find((p: any) => p.id === user!.profileRefId);
    if (user.status === 'Inactive' || prof?.status === 'Inactive') {
      return {
        ok: false,
        status: 403,
        error: 'Your teacher account is currently Inactive. Please contact your HOD.',
      };
    }
  } else if (user.role === 'student') {
    const std = db.students.find((s: any) => s.id === user!.profileRefId);
    if (user.status === 'Inactive' || std?.status === 'Inactive') {
      return {
        ok: false,
        status: 403,
        error: 'Your student account is currently Inactive. Please contact your HOD.',
      };
    }
  }

  return { ok: true, user, db, snapshot };
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const usingCookieOnly = !(authHeader && authHeader.startsWith('Bearer '));
    if (usingCookieOnly && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.headers.origin;
      const host = ((req.headers['x-forwarded-host'] as string) || req.headers.host || '').split(',')[0].trim();
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== host) {
            return res.status(403).json({ success: false, error: 'Cross-site request blocked.' });
          }
        } catch {
          return res.status(403).json({ success: false, error: 'Invalid request origin.' });
        }
      }
    }

    const resolved = await resolveSessionFromRequest(req);
    if ('error' in resolved) {
      return res.status(resolved.status).json({ success: false, error: resolved.error });
    }

    req.authUser = resolved.user;
    req.authDb = resolved.db;
    req.authDbSnapshot = resolved.snapshot;
    next();
  } catch (err: any) {
    console.error('Auth middleware database error:', err);
    return res.status(500).json({
      success: false,
      error: 'Database temporarily unavailable. Please verify Supabase connection and schema.',
    });
  }
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      return res.status(403).json({
        success: false,
        error: 'Unauthorized access. You do not have permission to perform this action.',
      });
    }
    next();
  };
}

function isProfessorDesignation(designation?: string): boolean {
  const d = String(designation || '').trim().toLowerCase();
  if (!d) return false;
  if (/\b(?:assistant|asst\.?)\s+professor\b/.test(d)) return false;
  return /\bprofessor\b/.test(d);
}

function getLinkedActiveProfessorRecord(db: DatabaseSchema, user?: AuthUserRecord) {
  if (!user || user.role !== 'teacher') return null;
  if (user.status === 'Inactive') return null;
  const prof = (db.professors || []).find(
    (p: any) =>
      (user.profileRefId && p.id === user.profileRefId) ||
      (p.email && user.email && p.email.toLowerCase() === user.email.toLowerCase())
  );
  if (!prof || prof.status === 'Inactive') return null;
  return prof;
}

function isVerifiedTeacher(db: DatabaseSchema, user?: AuthUserRecord): boolean {
  return Boolean(getLinkedActiveProfessorRecord(db, user));
}

function isHodOrProfessor(db: DatabaseSchema, user?: AuthUserRecord): boolean {
  if (!user) return false;
  if (user.role === 'hod') return true;
  const prof = getLinkedActiveProfessorRecord(db, user);
  if (!prof) return false;
  return isProfessorDesignation(prof.designation || user.designation);
}

function requireVerifiedTeacher(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || !req.authDb || !isVerifiedTeacher(req.authDb, req.authUser)) {
    return res.status(403).json({
      success: false,
      error: 'Unauthorized access. Only verified Teachers can create and manage Student profiles.',
    });
  }
  next();
}

function requireHodOrProfessor(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || !req.authDb || !isHodOrProfessor(req.authDb, req.authUser)) {
    return res.status(403).json({
      success: false,
      error: 'Unauthorized access. Only Professors or HODs can create and manage Teacher accounts.',
    });
  }
  next();
}

function isHodConfigured(db: DatabaseSchema): boolean {
  const hasDbHod = db.users.some((u) => u.role === 'hod');
  const hasEnvHod = Boolean(process.env.HOD_DEFAULT_EMAIL && process.env.HOD_DEFAULT_PASSWORD);
  return hasDbHod || hasEnvHod;
}

// ---------------- PUBLIC API ROUTES ----------------

app.get('/api/health', async (_req: Request, res: Response) => {
  const smtp = getSmtpConfig();
  if (IS_SUPABASE_MODE) {
    const supaHealth = await checkSupabaseConnection();
    const ok = supaHealth.connected && supaHealth.schemaReady;
    return res.status(ok ? 200 : 500).json({
      status: ok ? 'ok' : 'degraded',
      storageMode: STORAGE_MODE,
      supabaseConfigured: true,
      supabaseConnected: supaHealth.connected,
      schemaReady: supaHealth.schemaReady,
      latencyMs: supaHealth.latencyMs,
      dbWritable: ok,
      dbError: supaHealth.error || lastDbWriteError || undefined,
      lastWriteAt: lastDbWriteAt,
      smtpConfigured: smtp.configured,
      timestamp: Date.now(),
    });
  }
  const dbCheck = checkDbWritable();
  res.status(dbCheck.writable ? 200 : 500).json({
    status: dbCheck.writable ? 'ok' : 'degraded',
    storageMode: STORAGE_MODE,
    supabaseConfigured: false,
    missingEnvVars: supabaseEnvDiag.missingEnvVars,
    dbWritable: dbCheck.writable,
    dbError: dbCheck.error || lastDbWriteError || undefined,
    lastWriteAt: lastDbWriteAt,
    smtpConfigured: smtp.configured,
    timestamp: Date.now(),
  });
});

// Non-sensitive class, subject & academic config directory for registration & College ID preview
app.get('/api/public/classes', async (_req: Request, res: Response) => {
  try {
    const { db } = await loadDbWithSnapshot();
    const classes = (db.classes || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      section: c.section,
    }));
    const subjects = (db.subjects || []).map((s: any) => ({
      id: s.id,
      name: s.name,
      code: s.code,
      className: s.className,
      section: s.section,
    }));
    res.json({
      success: true,
      classes,
      subjects,
      settings: db.settings,
    });
  } catch (err) {
    console.error('Error loading public classes:', err);
    res.status(500).json({ success: false, error: 'Could not load class directory.' });
  }
});

app.get('/api/auth/hod/status', async (_req: Request, res: Response) => {
  try {
    const { db } = await loadDbWithSnapshot();
    res.json({ success: true, hodConfigured: isHodConfigured(db) });
  } catch (err) {
    console.error('Error checking HOD status:', err);
    res.status(500).json({ success: false, error: 'Database connection error checking HOD status.' });
  }
});

// First-run HOD account setup (locks permanently once an HOD exists)
app.post('/api/auth/hod/setup', async (req: Request, res: Response) => {
  try {
    const { db, snapshot } = await loadDbWithSnapshot();
    if (isHodConfigured(db)) {
      return res.status(403).json({
        success: false,
        error: 'HOD account is already configured. Please log in with your HOD credentials.',
      });
    }

    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const department = String(req.body?.department || 'Computer Science & Engineering').trim();

    if (!name || !email || !email.includes('@')) {
      return res.status(400).json({ success: false, error: 'Valid name and official college email are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, error: 'Password must be at least 6 characters long.' });
    }
    if (db.users.some((u) => u.email && u.email.toLowerCase() === email)) {
      return res.status(400).json({ success: false, error: 'This email is already registered.' });
    }

    const hodUser: AuthUserRecord = {
      id: 'usr_hod_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      userId: email,
      email,
      name,
      role: 'hod',
      passwordHash: hashPassword(password),
      department,
      designation: 'Head of Department (HOD)',
      createdAt: Date.now(),
    };

    db.users.push(hodUser);
    if (!(await saveDbWithSnapshot(db, 'POST /api/auth/hod/setup', snapshot))) {
      return res.status(500).json({
        success: false,
        error: `Failed to persist HOD account to database. ${lastDbWriteError || 'Please verify database configuration.'}`,
      });
    }

    const token = createSessionToken({ uid: hodUser.id, role: hodUser.role, email: hodUser.email });
    setSessionCookie(req, res, token);

    res.json({ success: true, user: sanitizeUser(hodUser), token });
  } catch (err) {
    console.error('HOD setup error:', err);
    res.status(500).json({ success: false, error: 'Failed to create HOD account.' });
  }
});

function validateMobileNumberInput(raw: unknown): { valid: boolean; value: string } {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned || !/^\+?[0-9\s()-]{10,20}$/.test(cleaned)) {
    return { valid: false, value: '' };
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return { valid: false, value: '' };
  }
  return { valid: true, value: cleaned };
}

function validateEmployeeIdInput(raw: unknown): { valid: boolean; value: string } {
  const cleaned = String(raw || '').trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 40 || !/^[A-Za-z0-9/_-]+$/.test(cleaned)) {
    return { valid: false, value: '' };
  }
  return { valid: true, value: cleaned };
}

// HOD Registration (creates HOD account in database; forces role='hod' strictly server-side)
app.post('/api/auth/hod/register', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const forbiddenPrivilegeFields = [
      'role',
      'designation',
      'status',
      'permissions',
      'isAdmin',
      'profileRefId',
      'assignedClasses',
      'assignedSubjects',
      'tokenValidAfter',
    ];
    if (forbiddenPrivilegeFields.some((field) => body[field] !== undefined)) {
      return res.status(403).json({
        success: false,
        error: 'Client-side role or privilege assignment is not permitted.',
      });
    }

    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const department = String(body.department || '').trim();
    const password = String(body.password || '');
    const confirmPassword = String(body.confirmPassword || '');
    const mobileCheck = validateMobileNumberInput(body.mobileNumber ?? body.phone);
    const empIdCheck = validateEmployeeIdInput(body.employeeId);

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ success: false, error: 'Full Name must be between 2 and 100 characters.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid Official College Email address.' });
    }
    if (!mobileCheck.valid) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid Mobile Number (10 to 15 digits).',
      });
    }
    if (department.length < 2 || department.length > 100) {
      return res.status(400).json({ success: false, error: 'Department is required (2–100 characters).' });
    }
    if (!empIdCheck.valid) {
      return res.status(400).json({
        success: false,
        error: 'Employee ID is required (2–40 characters; letters, numbers, -, _, / only).',
      });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({
        success: false,
        error: 'Password must be between 6 and 128 characters.',
      });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        error: 'Password and Confirm Password do not match.',
      });
    }

    const { db, snapshot } = await loadDbWithSnapshot();

    const envHodEmail = String(process.env.HOD_DEFAULT_EMAIL || '').trim().toLowerCase();
    const duplicateEmail =
      (envHodEmail && envHodEmail === email) ||
      db.users.some(
        (u) =>
          (u.email && u.email.toLowerCase() === email) ||
          (u.userId && u.userId.toLowerCase() === email)
      ) ||
      (db.professors || []).some(
        (p: any) =>
          (p.email && p.email.toLowerCase() === email) ||
          (p.userId && p.userId.toLowerCase() === email)
      );
    if (duplicateEmail) {
      return res.status(409).json({
        success: false,
        error: 'An account with this Official Email is already registered.',
      });
    }

    const empIdLower = empIdCheck.value.toLowerCase();
    const duplicateEmployeeId =
      db.users.some(
        (u) =>
          (u.employeeId && u.employeeId.toLowerCase() === empIdLower) ||
          (u.teacherId && u.teacherId.toLowerCase() === empIdLower)
      ) ||
      (db.professors || []).some((p: any) => p.teacherId && p.teacherId.toLowerCase() === empIdLower);
    if (duplicateEmployeeId) {
      return res.status(409).json({
        success: false,
        error: `Employee ID "${empIdCheck.value}" is already registered to another account.`,
      });
    }

    const now = Date.now();
    const hodUser: AuthUserRecord = {
      id: 'usr_hod_' + now + '_' + Math.random().toString(36).substring(2, 6),
      userId: email,
      email,
      name,
      role: 'hod', // Strictly assigned server-side
      passwordHash: hashPassword(password),
      employeeId: empIdCheck.value,
      mobileNumber: mobileCheck.value,
      department,
      designation: 'Head of Department (HOD)',
      status: 'Active',
      createdAt: now,
    };

    db.users.push(hodUser);
    appendAuditLog(db, hodUser, {
      action: 'HOD Profile Registered',
      entityType: 'teacher',
      entityId: hodUser.id,
      targetLabel: `${hodUser.name} (${hodUser.employeeId})`,
      previousValue: 'Unregistered',
      newValue: `${hodUser.email} · ${hodUser.department}`,
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/auth/hod/register', snapshot))) {
      return res.status(500).json({
        success: false,
        error: `Failed to save HOD profile to database. ${lastDbWriteError || 'Please verify database configuration.'}`,
      });
    }

    return res.status(201).json({
      success: true,
      user: sanitizeUser(hodUser),
      message: 'HOD profile registered successfully. Please sign in with your registered Official Email and Password.',
    });
  } catch (err: any) {
    console.error('HOD registration error:', err);
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    if (code === '42501' || /permission denied/i.test(msg)) {
      return res.status(503).json({
        success: false,
        error:
          'Database permission denied (42501): verify SUPABASE_SERVICE_ROLE_KEY is your server-only Service Role / Secret key (not the Publishable/Anon key) and run supabase/migrations/001_initial_schema.sql & 002_hod_registration_fields.sql.',
      });
    }
    if (code === '42P01' || /relation .* does not exist/i.test(msg)) {
      return res.status(503).json({
        success: false,
        error:
          'Database tables are not initialized. Please run supabase/migrations/001_initial_schema.sql and 002_hod_registration_fields.sql in Supabase SQL Editor.',
      });
    }
    if (code === 'PGRST204' || code === '42703' || /mobile_number|employee_id/i.test(msg)) {
      return res.status(503).json({
        success: false,
        error:
          'Database schema requires supabase/migrations/002_hod_registration_fields.sql (mobile_number and employee_id columns on public.users).',
      });
    }
    res.status(500).json({ success: false, error: 'Failed to register HOD profile.' });
  }
});

// Public Student & Teacher Self-Registration are STRICTLY DISABLED
app.post('/api/auth/register/student', (_req: Request, res: Response) => {
  return res.status(403).json({
    success: false,
    error: 'Public student self-registration is disabled. Only verified Teachers can create and manage Student profiles.',
  });
});

// Teacher Self-Enrollment is STRICTLY DISABLED — Only Professors or HODs can create teacher accounts
app.post('/api/auth/register/teacher', (_req: Request, res: Response) => {
  return res.status(403).json({
    success: false,
    error: 'Teacher self-registration is disabled. Only Professors or HODs can create Teacher accounts.',
  });
});

function findUserByIdentifier(db: DatabaseSchema, role: UserRole | undefined, rawIdentifier: string): AuthUserRecord[] {
  const idLower = rawIdentifier.trim().toLowerCase();
  return db.users.filter((u) => {
    if (role && u.role !== role) return false;
    if (u.role === 'student') {
      return (
        (u.collegeId && u.collegeId.toLowerCase() === idLower) ||
        u.userId.toLowerCase() === idLower ||
        (u.email && u.email.toLowerCase() === idLower && !u.email.endsWith('@student.aitd.local'))
      );
    }
    if (u.role === 'teacher') {
      return (
        (u.email && u.email.toLowerCase() === idLower) ||
        (u.teacherId && u.teacherId.toLowerCase() === idLower) ||
        u.userId.toLowerCase() === idLower
      );
    }
    return (
      (u.email && u.email.toLowerCase() === idLower) ||
      (u.employeeId && u.employeeId.toLowerCase() === idLower) ||
      u.userId.toLowerCase() === idLower
    );
  });
}

// Login for Student (College ID + Password), Teacher (College Email/Faculty ID + Password), and HOD
app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const role = req.body?.role as UserRole;
    const rawIdentifier = String(
      req.body?.collegeId || req.body?.identifier || req.body?.email || req.body?.userId || ''
    ).trim();
    const identifier = rawIdentifier.toLowerCase();
    const password = String(req.body?.password || '');

    if (!['student', 'teacher', 'hod'].includes(role)) {
      return res.status(400).json({ success: false, error: 'Please select a valid role (Student, Teacher, or HOD).' });
    }
    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        error:
          role === 'student'
            ? 'College ID and password are required.'
            : 'College email / ID and password are required.',
      });
    }

    const { db } = await loadDbWithSnapshot();

    // Check env-configured HOD if present
    if (
      role === 'hod' &&
      process.env.HOD_DEFAULT_EMAIL &&
      process.env.HOD_DEFAULT_PASSWORD &&
      identifier === process.env.HOD_DEFAULT_EMAIL.toLowerCase()
    ) {
      const expected = process.env.HOD_DEFAULT_PASSWORD;
      const a = Buffer.from(password);
      const b = Buffer.from(expected);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const envHod: AuthUserRecord = {
          id: 'usr_hod_env',
          userId: identifier,
          email: identifier,
          name: process.env.HOD_DEFAULT_NAME || 'Head of Department (HOD)',
          role: 'hod',
          passwordHash: '',
          designation: 'Head of Department (HOD)',
          department: 'AITD Kanpur',
          createdAt: Date.now(),
        };
        const token = createSessionToken({ uid: envHod.id, role: 'hod', email: envHod.email });
        setSessionCookie(req, res, token);
        return res.json({ success: true, user: sanitizeUser(envHod), token });
      }
      return res.status(401).json({ success: false, error: 'Incorrect password. Please try again.' });
    }

    // Student Login: Prefer College ID match (YY-BR-ROLL)
    let matchedRoleUser: AuthUserRecord | undefined;
    if (role === 'student') {
      matchedRoleUser = db.users.find(
        (u) =>
          u.role === 'student' &&
          ((u.collegeId || '').toLowerCase() === identifier || u.userId.toLowerCase() === identifier)
      );
      if (!matchedRoleUser) {
        // Fallback: allow registered email if unique
        matchedRoleUser = db.users.find(
          (u) =>
            u.role === 'student' &&
            u.email &&
            !u.email.endsWith('@student.aitd.local') &&
            u.email.toLowerCase() === identifier
        );
      }
      if (!matchedRoleUser) {
        return res.status(401).json({
          success: false,
          error: 'Invalid College ID or password. Please verify your credentials or contact a verified Teacher.',
        });
      }
    } else {
      const allMatches = findUserByIdentifier(db, undefined, rawIdentifier);
      matchedRoleUser = allMatches.find((u) => u.role === role);
      if (!matchedRoleUser) {
        const verifiedOtherRole = allMatches.find((u) => verifyPassword(password, u.passwordHash));
        if (verifiedOtherRole) {
          const actualRole = verifiedOtherRole.role.toUpperCase();
          return res.status(403).json({
            success: false,
            error: `This credential belongs to the ${actualRole} portal. Please switch to the ${actualRole} tab.`,
          });
        }
        return res.status(401).json({
          success: false,
          error:
            role === 'teacher'
              ? 'Invalid faculty credentials or password. Contact a Professor or your HOD if your account is not yet configured.'
              : 'Invalid HOD credentials or password.',
        });
      }
    }

    // Reject inactive teachers and inactive students
    if (matchedRoleUser.role === 'teacher') {
      const prof = db.professors.find((p: any) => p.id === matchedRoleUser!.profileRefId);
      if (matchedRoleUser.status === 'Inactive' || prof?.status === 'Inactive') {
        return res.status(403).json({
          success: false,
          error: 'Your teacher account is currently Inactive. Please contact your HOD.',
        });
      }
    } else if (matchedRoleUser.role === 'student') {
      const std = db.students.find((s: any) => s.id === matchedRoleUser!.profileRefId);
      if (matchedRoleUser.status === 'Inactive' || std?.status === 'Inactive') {
        return res.status(403).json({
          success: false,
          error: 'Your student account is currently Inactive. Please contact your HOD.',
        });
      }
    }

    if (!verifyPassword(password, matchedRoleUser.passwordHash)) {
      return res.status(401).json({
        success: false,
        error:
          role === 'student'
            ? 'Invalid College ID or password. Please verify your credentials or contact a verified Teacher.'
            : role === 'teacher'
              ? 'Invalid faculty credentials or password. Contact a Professor or your HOD if your account is not yet configured.'
              : 'Invalid HOD credentials or password.',
      });
    }

    const token = createSessionToken({
      uid: matchedRoleUser.id,
      role: matchedRoleUser.role,
      email: matchedRoleUser.email,
    });
    setSessionCookie(req, res, token);

    res.json({ success: true, user: sanitizeUser(matchedRoleUser), token });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: 'Authentication error. Please try again.' });
  }
});

app.post('/api/auth/logout', async (req: Request, res: Response) => {
  const token = extractToken(req);
  if (token) {
    const parsed = verifySessionToken(token);
    await revokeSessionTokenAsync(token, parsed?.exp);
  }
  clearSessionCookie(req, res);
  res.json({ success: true });
});

app.get('/api/auth/session', async (req: Request, res: Response) => {
  try {
    const resolved = await resolveSessionFromRequest(req);
    if ('error' in resolved) {
      return res.json({ success: true, authenticated: false, user: null });
    }
    const freshToken = createSessionToken({
      uid: resolved.user.id,
      role: resolved.user.role,
      email: resolved.user.email,
    });
    setSessionCookie(req, res, freshToken);
    res.json({ success: true, authenticated: true, user: sanitizeUser(resolved.user), token: freshToken });
  } catch (err) {
    console.error('Session check error:', err);
    return res.json({ success: true, authenticated: false, user: null });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const freshToken = createSessionToken({ uid: user.id, role: user.role, email: user.email });
  setSessionCookie(req, res, freshToken);
  res.json({ success: true, user: sanitizeUser(user), token: freshToken });
});

// ---------------- FORGOT PASSWORD FLOW (Persistent 6-Digit OTP + Verified SMTP Delivery) ----------------

app.post('/api/auth/forgot-password/request', async (req: Request, res: Response) => {
  try {
    const rawIdentifier = String(req.body?.identifier || req.body?.email || '').trim();
    const role = req.body?.role as UserRole;

    if (!rawIdentifier || !['student', 'teacher', 'hod'].includes(role)) {
      return res.status(400).json({
        success: false,
        error:
          role === 'student'
            ? 'Please enter your Student College ID (e.g. 26-CS-024) or registered recovery email.'
            : 'Please enter your registered college email address and select your role.',
      });
    }

    // Handle env-configured default HOD explicitly if present
    if (
      role === 'hod' &&
      process.env.HOD_DEFAULT_EMAIL &&
      rawIdentifier.toLowerCase() === process.env.HOD_DEFAULT_EMAIL.trim().toLowerCase()
    ) {
      return res.status(400).json({
        success: false,
        error:
          'This HOD account is managed via environment secrets (HOD_DEFAULT_PASSWORD). Update HOD_DEFAULT_PASSWORD in your environment configuration to change it.',
      });
    }

    const { db, snapshot } = await loadDbWithSnapshot();
    const matches = findUserByIdentifier(db, role, rawIdentifier);
    const user = matches[0];

    if (!user) {
      if (role === 'student') {
        const unlinkedStudent = db.students.find(
          (s: any) =>
            (s.collegeId && s.collegeId.toLowerCase() === rawIdentifier.toLowerCase()) ||
            (s.email && s.email.toLowerCase() === rawIdentifier.toLowerCase())
        );
        if (unlinkedStudent) {
          return res.status(400).json({
            success: false,
            error: 'This student record does not have login credentials set yet. Please ask a verified Teacher to set your initial password.',
          });
        }
      }
      return res.status(404).json({
        success: false,
        error:
          role === 'student'
            ? `No Student account found for "${rawIdentifier}".`
            : `No registered ${role.toUpperCase()} account found for "${rawIdentifier}".`,
      });
    }

    const recoveryEmail =
      user.email && !user.email.endsWith('@student.aitd.local') ? user.email : '';

    if (!recoveryEmail) {
      return res.status(400).json({
        success: false,
        error: `No registered recovery email is linked to ${user.collegeId || rawIdentifier}. Please contact your administrator to link a valid college email.`,
      });
    }

    const smtpCfg = getSmtpConfig();
    if (!smtpCfg.configured) {
      return res.status(503).json({
        success: false,
        smtpConfigured: false,
        error:
          'Mail server (SMTP) is not configured. Configure SMTP_HOST/SMTP_SERVICE, SMTP_USER, and SMTP_PASS environment variables so the 6-digit verification code can be emailed to your registered inbox.',
      });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(otp, otpSalt);
    const key = `${role}:${user.id}`;
    const now = Date.now();

    const resetEntry: PasswordResetEntry = {
      key,
      type: 'otp',
      userId: user.id,
      email: user.email,
      role,
      otpHash,
      otpSalt,
      expiresAt: now + 10 * 60 * 1000, // 10 minutes
      attempts: 0,
      createdAt: now,
    };

    const emailDispatch = await sendEmailIfConfigured({
      to: recoveryEmail,
      subject: 'AITD Attendance Manager — 6-Digit Password Reset Code',
      text: `Hello ${user.name},\n\nYour 6-digit password reset verification code is: ${otp}\n\nThis code expires in 10 minutes.\n\nIf you did not request this reset, please ignore this email.\n\n— AITD Attendance Manager`,
      html: `<div style="font-family:sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin:0 0 12px;color:#1e293b;">AITD Password Reset Verification</h2>
          <p style="color:#475569;font-size:14px;">Hello <strong>${escapeResetEmailHtml(user.name)}</strong>,</p>
          <p style="color:#475569;font-size:14px;">Use the 6-digit verification code below to reset your password:</p>
          <div style="margin:20px 0;padding:14px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;font-family:monospace;color:#4f46e5;">${otp}</div>
          <p style="color:#64748b;font-size:12px;">This verification code expires in 10 minutes.</p>
        </div>`,
    });

    if (!emailDispatch.sentViaSmtp) {
      return res.status(502).json({
        success: false,
        smtpError: true,
        error:
          emailDispatch.error ||
          'Mail server is configured but failed to send the verification email. Verify SMTP settings in HOD Settings.',
      });
    }

    db.passwordResets = [
      resetEntry,
      ...(db.passwordResets || []).filter((r) => r.key !== key && r.expiresAt > now),
    ];
    if (!(await saveDbWithSnapshot(db, 'POST /api/auth/forgot-password/request', snapshot))) {
      return res.status(500).json({
        success: false,
        error: `Could not persist verification session to database. ${lastDbWriteError || ''}`.trim(),
      });
    }

    return res.json({
      success: true,
      smtpConfigured: true,
      message: `A 6-digit verification code has been emailed to ${maskRecoveryEmail(recoveryEmail)}.`,
    });
  } catch (err) {
    console.error('Forgot password request error:', err);
    res.status(500).json({ success: false, error: 'Failed to initiate password reset.' });
  }
});

app.post('/api/auth/forgot-password/verify', async (req: Request, res: Response) => {
  try {
    const rawIdentifier = String(req.body?.identifier || req.body?.email || '').trim();
    const role = req.body?.role as UserRole;
    const otp = String(req.body?.otp || '').trim();

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid 6-digit numeric verification code.',
      });
    }

    const { db, snapshot } = await loadDbWithSnapshot();
    const user = findUserByIdentifier(db, role, rawIdentifier)[0];
    if (!user) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }

    const key = `${role}:${user.id}`;
    const entryIdx = (db.passwordResets || []).findIndex((r) => r.key === key && r.type !== 'link');
    const entry = entryIdx !== -1 ? db.passwordResets[entryIdx] : undefined;

    if (!entry || !entry.otpHash || !entry.otpSalt) {
      return res.status(400).json({
        success: false,
        error: 'No active password reset request found. Please request a new 6-digit verification code.',
      });
    }

    if (Date.now() > entry.expiresAt) {
      db.passwordResets = db.passwordResets.filter((r) => r.key !== key);
      await saveDbWithSnapshot(db, 'POST /api/auth/forgot-password/verify:expired', snapshot);
      return res.status(400).json({
        success: false,
        error: 'Verification code has expired. Please request a new code.',
      });
    }

    entry.attempts += 1;
    if (entry.attempts > 5) {
      db.passwordResets = db.passwordResets.filter((r) => r.key !== key);
      await saveDbWithSnapshot(db, 'POST /api/auth/forgot-password/verify:lockout', snapshot);
      return res.status(429).json({
        success: false,
        error: 'Too many invalid verification attempts. Please request a new code.',
      });
    }

    if (!verifyOtpHash(otp, entry.otpSalt, entry.otpHash)) {
      await saveDbWithSnapshot(db, 'POST /api/auth/forgot-password/verify:attempt', snapshot);
      return res.status(400).json({
        success: false,
        error: `Invalid 6-digit verification code (${5 - entry.attempts} attempts remaining).`,
      });
    }

    const resetToken = crypto.randomBytes(24).toString('hex');
    entry.resetToken = resetToken;
    entry.resetExpiresAt = Date.now() + 10 * 60 * 1000;
    db.passwordResets[entryIdx] = entry;

    if (!(await saveDbWithSnapshot(db, 'POST /api/auth/forgot-password/verify', snapshot))) {
      return res.status(500).json({
        success: false,
        error: 'Database write failed while storing reset verification token.',
      });
    }

    res.json({
      success: true,
      resetToken,
      message: '6-digit code verified successfully. Please set your new password.',
    });
  } catch (err) {
    console.error('OTP verify error:', err);
    res.status(500).json({ success: false, error: 'Verification failed.' });
  }
});

app.post('/api/auth/forgot-password/reset', async (req: Request, res: Response) => {
  try {
    const rawIdentifier = String(req.body?.identifier || req.body?.email || '').trim();
    const role = req.body?.role as UserRole;
    const resetToken = String(req.body?.resetToken || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ success: false, error: 'Passwords do not match.' });
    }

    const { db, snapshot } = await loadDbWithSnapshot();
    const matchedUser = findUserByIdentifier(db, role, rawIdentifier)[0];
    const userIndex = matchedUser ? db.users.findIndex((u) => u.id === matchedUser.id) : -1;
    if (userIndex === -1) {
      return res.status(404).json({ success: false, error: 'Registered account not found.' });
    }

    const user = db.users[userIndex];
    const key = `${role}:${user.id}`;
    const entry = (db.passwordResets || []).find((r) => r.key === key);

    if (!entry || !entry.resetToken || !entry.resetExpiresAt || Date.now() > entry.resetExpiresAt) {
      return res.status(400).json({ success: false, error: 'Reset session expired. Please verify your code again.' });
    }

    const tokA = Buffer.from(resetToken);
    const tokB = Buffer.from(entry.resetToken);
    if (tokA.length !== tokB.length || !crypto.timingSafeEqual(tokA, tokB)) {
      return res.status(403).json({ success: false, error: 'Invalid reset token.' });
    }

    db.users[userIndex].passwordHash = hashPassword(newPassword);
    db.users[userIndex].tokenValidAfter = Date.now();
    db.passwordResets = (db.passwordResets || []).filter((r) => r.key !== key);
    if (!(await saveDbWithSnapshot(db, 'POST /api/auth/forgot-password/reset', snapshot))) {
      return res.status(500).json({
        success: false,
        error: `Failed to save updated password to database. ${lastDbWriteError || ''}`.trim(),
      });
    }

    res.json({
      success: true,
      message: 'Password updated successfully. You can now log in with your new password.',
    });
  } catch (err) {
    console.error('Password reset error:', err);
    res.status(500).json({ success: false, error: 'Failed to update password.' });
  }
});

// ---------------- STUDENT FORGOT PASSWORD -> REAL EMAIL RESET LINK FLOW ----------------

function findMatchingStudentResetLinkEntry(
  resets: PasswordResetEntry[] | undefined,
  rawToken: string
): PasswordResetEntry | undefined {
  const cleanToken = String(rawToken || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(cleanToken)) return undefined;
  const candidateHash = crypto.createHash('sha256').update(cleanToken).digest('hex');
  const candidateBuf = Buffer.from(candidateHash, 'utf-8');

  return (resets || []).find((entry) => {
    if (entry.type !== 'link' || entry.role !== 'student' || !entry.linkTokenHash) return false;
    const storedBuf = Buffer.from(entry.linkTokenHash, 'utf-8');
    if (storedBuf.length !== candidateBuf.length) return false;
    return crypto.timingSafeEqual(storedBuf, candidateBuf);
  });
}

app.post('/api/auth/student/forgot-password-link', async (req: Request, res: Response) => {
  try {
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const rawCollegeId = String(req.body?.collegeId || '').trim();
    const rawRollNumber = String(req.body?.rollNumber || '').trim();
    const rawName = String(req.body?.name || '').trim();
    const rawIdentifier = String(req.body?.identifier || '').trim();

    if (!rawEmail && !rawCollegeId && !rawRollNumber && !rawIdentifier) {
      return res.status(400).json({
        success: false,
        error: 'Please enter your registered college email or Student details (College ID / Roll Number).',
      });
    }

    const { db, snapshot } = await loadDbWithSnapshot();
    let user: AuthUserRecord | undefined;

    if (rawCollegeId) {
      user = db.users.find(
        (u) =>
          u.role === 'student' &&
          ((u.collegeId && u.collegeId.toLowerCase() === rawCollegeId.toLowerCase()) ||
            u.userId.toLowerCase() === rawCollegeId.toLowerCase())
      );
    } else if (rawIdentifier) {
      user = findUserByIdentifier(db, 'student', rawIdentifier)[0];
    } else if (rawEmail) {
      user = db.users.find(
        (u) =>
          u.role === 'student' &&
          u.email &&
          !u.email.endsWith('@student.aitd.local') &&
          u.email.toLowerCase() === rawEmail
      );
      if (!user) {
        const linkedProfile = db.students.find(
          (s: any) =>
            s.email &&
            !String(s.email).toLowerCase().endsWith('@student.aitd.local') &&
            String(s.email).toLowerCase() === rawEmail
        );
        if (linkedProfile) {
          user = db.users.find(
            (u) =>
              u.role === 'student' &&
              (u.profileRefId === linkedProfile.id ||
                (linkedProfile.collegeId &&
                  u.collegeId?.toLowerCase() === String(linkedProfile.collegeId).toLowerCase()))
          );
        }
      }
    } else if (rawRollNumber) {
      const targetRoll = formatRollThreeDigits(rawRollNumber);
      const rollMatches = db.users.filter((u) => {
        if (u.role !== 'student') return false;
        const uRoll = u.rollNumber ? formatRollThreeDigits(u.rollNumber) : '';
        return uRoll === targetRoll || (u.rollNumber || '').toLowerCase() === rawRollNumber.toLowerCase();
      });
      const narrowed = rawName
        ? rollMatches.filter((u) => u.name.toLowerCase().includes(rawName.toLowerCase()))
        : rollMatches;
      if (narrowed.length > 1) {
        return res.status(400).json({
          success: false,
          error:
            'Multiple students share that roll number across sections/branches. Please enter your College ID (e.g. 26-CS-024) or registered email.',
        });
      }
      user = narrowed[0];
    }

    if (!user) {
      const unlinkedStudent = db.students.find(
        (s: any) =>
          (rawCollegeId && s.collegeId && s.collegeId.toLowerCase() === rawCollegeId.toLowerCase()) ||
          (rawIdentifier && s.collegeId && s.collegeId.toLowerCase() === rawIdentifier.toLowerCase()) ||
          (rawEmail && s.email && s.email.toLowerCase() === rawEmail) ||
          (rawRollNumber && s.rollNumber && formatRollThreeDigits(s.rollNumber) === formatRollThreeDigits(rawRollNumber))
      );
      if (unlinkedStudent) {
        return res.status(400).json({
          success: false,
          error: 'This student record does not have login credentials set yet. Please ask a verified Teacher to set your initial password.',
        });
      }
      return res.status(404).json({
        success: false,
        error: 'No matching student account was found with the entered email or student details.',
      });
    }

    const linkedStudent = db.students.find(
      (s: any) =>
        s.id === user!.profileRefId ||
        (user!.collegeId && s.collegeId && s.collegeId.toLowerCase() === user!.collegeId.toLowerCase())
    );

    if (user.status === 'Inactive' || linkedStudent?.status === 'Inactive') {
      return res.status(403).json({
        success: false,
        error: 'Your student account is currently Inactive. Please contact your HOD.',
      });
    }

    const storedEmailCandidates = [user.email, linkedStudent?.email]
      .map((val) => String(val || '').trim().toLowerCase())
      .filter((val) => val && val.includes('@') && !val.endsWith('@student.aitd.local'));
    const recoveryEmail = storedEmailCandidates[0] || '';

    if (rawEmail && (!recoveryEmail || !storedEmailCandidates.includes(rawEmail))) {
      return res.status(400).json({
        success: false,
        error: recoveryEmail
          ? 'The entered college email does not match the registered email on file for this student.'
          : 'No registered college email is on file for this student profile. Ask a verified Teacher to add your email first.',
      });
    }

    if (
      rawRollNumber &&
      user.rollNumber &&
      formatRollThreeDigits(user.rollNumber) !== formatRollThreeDigits(rawRollNumber)
    ) {
      return res.status(400).json({
        success: false,
        error: 'The entered roll number does not match the student record for this College ID / email.',
      });
    }

    if (rawName && !user.name.toLowerCase().includes(rawName.toLowerCase())) {
      return res.status(400).json({
        success: false,
        error: 'The entered student name does not match the student record on file.',
      });
    }

    if (!recoveryEmail) {
      return res.status(400).json({
        success: false,
        error:
          'No registered college email address is linked to this student account. Please ask a verified Teacher to update your student profile with your college email.',
      });
    }

    const smtpCfg = getSmtpConfig();
    if (!smtpCfg.configured) {
      return res.status(503).json({
        success: false,
        smtpConfigured: false,
        error:
          'Mail server (SMTP) is not configured. Configure SMTP_HOST/SMTP_SERVICE, SMTP_USER, and SMTP_PASS environment variables so the password reset link can be sent to your email inbox.',
      });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const linkTokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const baseUrl = resolveAppBaseUrl(req);
    const resetUrl = `${baseUrl}/?studentResetToken=${encodeURIComponent(rawToken)}`;

    const emailDispatch = await sendEmailIfConfigured({
      to: recoveryEmail,
      subject: 'AITD Attendance Manager — Student Password Reset Link',
      text: `Hello ${user.name},\n\nWe received a password reset request for your AITD Student account (${user.collegeId || user.userId}).\n\nOpen the secure password reset link below within 15 minutes to set a new password:\n${resetUrl}\n\nIf you did not request this reset, you can safely ignore this email.\n\n— AITD Attendance Manager`,
      html: `<div style="font-family:sans-serif;max-width:540px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;">
        <h2 style="margin:0 0 12px;color:#0f172a;">Reset Your Student Password</h2>
        <p style="color:#475569;font-size:14px;line-height:1.5;">Hello <strong>${escapeResetEmailHtml(user.name)}</strong>,</p>
        <p style="color:#475569;font-size:14px;line-height:1.5;">
          We received a request to reset the password for your AITD Student account
          (<strong>${escapeResetEmailHtml(user.collegeId || user.userId)}</strong>).
        </p>
        <div style="margin:24px 0;text-align:center;">
          <a href="${escapeResetEmailHtml(resetUrl)}" style="display:inline-block;padding:12px 24px;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:700;border-radius:10px;font-size:14px;">
            Reset Student Password
          </a>
        </div>
        <p style="color:#64748b;font-size:12px;line-height:1.5;">
          If the button does not work, copy and paste this link into your browser:<br />
          <a href="${escapeResetEmailHtml(resetUrl)}" style="color:#4f46e5;word-break:break-all;">${escapeResetEmailHtml(resetUrl)}</a>
        </p>
        <p style="color:#64748b;font-size:12px;margin-top:16px;">
          This link is single-use and expires in 15 minutes. If you did not request a password reset, please ignore this email.
        </p>
      </div>`,
    });

    if (!emailDispatch.sentViaSmtp) {
      return res.status(502).json({
        success: false,
        smtpError: true,
        error:
          emailDispatch.error ||
          'Mail server is configured but failed to deliver the password reset email. Please verify SMTP credentials in HOD Settings.',
      });
    }

    const now = Date.now();
    const key = `student-link:${user.id}`;
    const linkEntry: PasswordResetEntry = {
      key,
      type: 'link',
      userId: user.id,
      email: recoveryEmail,
      role: 'student',
      linkTokenHash,
      expiresAt: now + 15 * 60 * 1000, // 15 minutes
      attempts: 0,
      createdAt: now,
    };

    db.passwordResets = [
      linkEntry,
      ...(db.passwordResets || []).filter((r) => r.key !== key && r.expiresAt > now),
    ];

    if (!(await saveDbWithSnapshot(db, 'POST /api/auth/student/forgot-password-link', snapshot))) {
      return res.status(500).json({
        success: false,
        error: `Could not persist password reset link session. ${lastDbWriteError || ''}`.trim(),
      });
    }

    return res.json({
      success: true,
      smtpConfigured: true,
      maskedEmail: maskRecoveryEmail(recoveryEmail),
      message: `A password reset link has been sent to your registered email inbox (${maskRecoveryEmail(recoveryEmail)}).`,
    });
  } catch (err) {
    console.error('Student reset link request error:', err);
    res.status(500).json({ success: false, error: 'Failed to send student password reset link.' });
  }
});

app.post('/api/auth/student/reset-link/validate', async (req: Request, res: Response) => {
  try {
    const token = String(req.body?.token || '').trim();
    const { db, snapshot } = await loadDbWithSnapshot();
    const entry = findMatchingStudentResetLinkEntry(db.passwordResets, token);

    if (!entry || Date.now() > entry.expiresAt) {
      if (entry) {
        db.passwordResets = (db.passwordResets || []).filter((r) => r.key !== entry.key);
        await saveDbWithSnapshot(db, 'POST /api/auth/student/reset-link/validate:expired', snapshot);
      }
      return res.status(400).json({
        success: false,
        error: 'This password reset link is invalid or has expired. Please request a new reset link.',
      });
    }

    const user = db.users.find((u) => u.id === entry.userId && u.role === 'student');
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'Student account associated with this reset link was not found.',
      });
    }

    return res.json({
      success: true,
      collegeId: user.collegeId || user.userId,
      studentName: user.name,
    });
  } catch (err) {
    console.error('Student reset link validation error:', err);
    res.status(500).json({ success: false, error: 'Unable to validate reset link.' });
  }
});

app.post('/api/auth/student/reset-link/complete', async (req: Request, res: Response) => {
  try {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ success: false, error: 'New password and confirm password do not match.' });
    }

    const { db, snapshot } = await loadDbWithSnapshot();
    const entry = findMatchingStudentResetLinkEntry(db.passwordResets, token);
    if (!entry || Date.now() > entry.expiresAt) {
      if (entry) {
        db.passwordResets = (db.passwordResets || []).filter((r) => r.key !== entry.key);
        await saveDbWithSnapshot(db, 'POST /api/auth/student/reset-link/complete:expired', snapshot);
      }
      return res.status(400).json({
        success: false,
        error: 'This password reset link is invalid or has expired. Please request a new reset link.',
      });
    }

    const userIndex = db.users.findIndex((u) => u.id === entry.userId && u.role === 'student');
    if (userIndex === -1) {
      return res.status(404).json({ success: false, error: 'Registered student account not found.' });
    }

    db.users[userIndex].passwordHash = hashPassword(newPassword);
    db.users[userIndex].tokenValidAfter = Date.now();
    db.passwordResets = (db.passwordResets || []).filter((r) => r.key !== entry.key);

    if (!(await saveDbWithSnapshot(db, 'POST /api/auth/student/reset-link/complete', snapshot))) {
      return res.status(500).json({
        success: false,
        error: `Failed to save updated password to database. ${lastDbWriteError || ''}`.trim(),
      });
    }

    return res.json({
      success: true,
      collegeId: db.users[userIndex].collegeId || db.users[userIndex].userId,
      message: 'Password updated successfully! You can now sign in with your College ID and new password.',
    });
  } catch (err) {
    console.error('Student reset link completion error:', err);
    res.status(500).json({ success: false, error: 'Failed to reset student password.' });
  }
});

// ---------------- ROLE-SCOPED BOOTSTRAP ----------------

app.get('/api/workspace/bootstrap', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;

  if (user.role === 'student') {
    const ownStudent = db.students.find(
      (s: any) =>
        s.id === user.profileRefId ||
        (user.collegeId && s.collegeId === user.collegeId) ||
        (s.rollNumber === user.rollNumber && s.className === user.className && s.section === user.section)
    );
    const studentList = ownStudent ? [ownStudent] : [];
    const ownAttendance = db.attendance
      .map((session: any) => {
        const ownRecords = (session.records || []).filter(
          (r: any) =>
            (ownStudent && r.studentId === ownStudent.id) ||
            (ownStudent?.collegeId && r.collegeId === ownStudent.collegeId) ||
            (user.rollNumber &&
              r.rollNumber?.trim().toLowerCase() === user.rollNumber.trim().toLowerCase() &&
              session.className?.trim().toLowerCase() === (user.className || '').trim().toLowerCase())
        );
        if (ownRecords.length === 0) return null;
        return { ...session, records: ownRecords };
      })
      .filter(Boolean);

    const ownMedical = db.medicalCertificates.filter(
      (m: any) =>
        (ownStudent && m.studentId === ownStudent.id) ||
        (user.rollNumber && m.rollNumber?.trim().toLowerCase() === user.rollNumber.trim().toLowerCase())
    );

    const ownCorrections = db.attendanceCorrections.filter(
      (c: any) => (ownStudent && c.studentId === ownStudent.id) || c.rollNumber === user.rollNumber
    );

    const ownNotifications = db.notifications.filter(
      (n: any) => n.recipientUserId === user.id || n.recipientRole === 'all'
    );

    return res.json({
      success: true,
      data: {
        students: studentList,
        classes: db.classes.filter(
          (c: any) =>
            c.name.trim().toLowerCase() === (user.className || '').trim().toLowerCase() &&
            c.section.trim().toLowerCase() === (user.section || '').trim().toLowerCase()
        ),
        subjects: db.subjects.filter(
          (s: any) =>
            s.className.trim().toLowerCase() === (user.className || '').trim().toLowerCase() &&
            (!s.section || s.section.trim().toLowerCase() === (user.section || '').trim().toLowerCase())
        ),
        professors: [],
        assignments: [],
        attendance: ownAttendance,
        medicalCertificates: ownMedical,
        attendanceCorrections: ownCorrections,
        auditLogs: [],
        notifications: ownNotifications,
        alertHistory: [],
        settings: db.settings,
      },
    });
  }

  if (user.role === 'teacher') {
    const canManageTeachers = isHodOrProfessor(db, user);
    const verifiedTeacher = isVerifiedTeacher(db, user);
    const allowedClasses = db.classes.filter((c: any) =>
      isTeacherAuthorizedForClass(user, c.name, c.section)
    );
    const globalStudents = verifiedTeacher ? sortStudents(db.students) : [];
    const allowedStudentIds = new Set(
      db.students
        .filter((s: any) => isTeacherAuthorizedForClass(user, s.className, s.section))
        .map((s: any) => s.id)
    );
    const allowedAttendance = db.attendance.filter(
      (a: any) =>
        isTeacherAuthorizedForClass(user, a.className, a.section) &&
        isTeacherAuthorizedForSubject(user, a.subject, db)
    );
    const allowedSubjects = db.subjects.filter(
      (s: any) =>
        isTeacherAuthorizedForClass(user, s.className, s.section) &&
        isTeacherAuthorizedForSubject(user, s.name, db)
    );
    const teacherAssignments = (db.assignments || []).filter(
      (a: any) =>
        a.teacherId === user.profileRefId ||
        (a.teacherEmail && a.teacherEmail.toLowerCase() === user.email.toLowerCase()) ||
        (isTeacherAuthorizedForClass(user, a.className, a.section) &&
          isTeacherAuthorizedForSubject(user, a.subject, db))
    );
    const allowedCerts = db.medicalCertificates.filter(
      (m: any) =>
        allowedStudentIds.has(m.studentId) ||
        isTeacherAuthorizedForClass(user, m.className, m.section)
    );
    const allowedCorrections = db.attendanceCorrections.filter(
      (c: any) =>
        c.requestedById === user.id ||
        (isTeacherAuthorizedForClass(user, c.className, c.section) &&
          isTeacherAuthorizedForSubject(user, c.subject, db))
    );
    const teacherNotifs = db.notifications.filter(
      (n: any) =>
        n.recipientUserId === user.id ||
        n.recipientRole === 'teacher' ||
        n.recipientRole === 'all'
    );
    const teacherAlerts = (db.alertHistory || []).filter(
      (al: any) => al.teacherId === user.id || al.teacherEmail === user.email
    );

    return res.json({
      success: true,
      data: {
        students: globalStudents,
        classes: canManageTeachers ? db.classes : allowedClasses,
        subjects: allowedSubjects,
        professors: canManageTeachers ? (db.professors || []).map(sanitizeProfessor) : [],
        assignments: teacherAssignments,
        attendance: allowedAttendance,
        medicalCertificates: allowedCerts,
        attendanceCorrections: allowedCorrections,
        auditLogs: [],
        notifications: teacherNotifs,
        alertHistory: teacherAlerts,
        settings: db.settings,
      },
    });
  }

  // HOD receives complete institutional view (without password hashes)
  const hodNotifs = db.notifications.filter(
    (n: any) =>
      n.recipientUserId === user.id ||
      n.recipientRole === 'hod' ||
      n.recipientRole === 'all'
  );

  return res.json({
    success: true,
    data: {
      students: sortStudents(db.students),
      classes: db.classes,
      subjects: db.subjects,
      professors: db.professors.map(sanitizeProfessor),
      assignments: db.assignments || [],
      attendance: db.attendance,
      medicalCertificates: db.medicalCertificates,
      attendanceCorrections: db.attendanceCorrections,
      auditLogs: db.auditLogs,
      notifications: hodNotifs,
      alertHistory: db.alertHistory || [],
      settings: db.settings,
    },
  });
});

// ---------------- STUDENT PORTAL ROUTES ----------------

app.get('/api/student/dashboard', requireAuth, requireRole('student'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;

  const student =
    db.students.find((s: any) => s.id === user.profileRefId) ||
    db.students.find(
      (s: any) =>
        s.rollNumber?.trim().toLowerCase() === (user.rollNumber || '').trim().toLowerCase() &&
        s.className?.trim().toLowerCase() === (user.className || '').trim().toLowerCase()
    );

  if (!student) {
    return res.status(404).json({ success: false, error: 'Student enrollment record not found.' });
  }

  const currentSemester = normalizeSemesterLabel(student.semester || user.semester || 'Semester 1');
  const academicSession = db.settings?.academicYear || '2026-27';

  // Collect all attendance entries for this student across all semesters, tagged by semester
  const allEntries: any[] = [];
  db.attendance.forEach((session: any) => {
    const matchClass =
      session.className?.trim().toLowerCase() === student.className?.trim().toLowerCase() &&
      (!session.section || session.section.trim().toLowerCase() === student.section?.trim().toLowerCase());

    if (!matchClass) return;

    const entry = (session.records || []).find(
      (r: any) =>
        r.studentId === student.id ||
        (student.collegeId && r.collegeId === student.collegeId) ||
        r.rollNumber?.trim().toLowerCase() === student.rollNumber?.trim().toLowerCase()
    );

    if (entry) {
      const sessSemester = normalizeSemesterLabel(session.semester || currentSemester, currentSemester);
      allEntries.push({
        sessionId: session.id,
        date: session.date,
        className: session.className,
        section: session.section,
        subject: (session.subject || 'General Lecture').trim(),
        semester: sessSemester,
        academicSession: session.academicSession || academicSession,
        lecture: session.lecture || 'Lecture 1',
        markedByName: session.markedByName,
        status: entry.status,
      });
    }
  });

  allEntries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const medicalCertificates = (db.medicalCertificates || []).filter(
    (m: any) =>
      m.studentId === student.id ||
      (student.collegeId && m.collegeId === student.collegeId) ||
      (m.rollNumber?.trim().toLowerCase() === student.rollNumber?.trim().toLowerCase() &&
        m.className?.trim().toLowerCase() === student.className?.trim().toLowerCase())
  );

  const computeSemesterStats = (semEntries: any[], semCerts: any[]) => {
    const subjMap = new Map<string, { total: number; present: number; absent: number }>();
    let rawPresent = 0;
    let totalClasses = 0;

    semEntries.forEach((item) => {
      totalClasses++;
      if (item.status === 'Present') rawPresent++;
      const curr = subjMap.get(item.subject) || { total: 0, present: 0, absent: 0 };
      curr.total += 1;
      if (item.status === 'Present') curr.present += 1;
      else curr.absent += 1;
      subjMap.set(item.subject, curr);
    });

    const medicalGapDays = semCerts
      .filter(isApprovedMedicalRecord)
      .reduce((sum: number, c: any) => sum + Math.min(5, Math.max(1, Number(c.gapDays) || 0)), 0);

    const present = totalClasses > 0 ? Math.min(totalClasses, rawPresent + medicalGapDays) : 0;
    const absent = Math.max(0, totalClasses - present);
    const percentage = totalClasses > 0 ? Math.round((present / totalClasses) * 1000) / 10 : 0;

    const subjects = Array.from(subjMap.entries()).map(([subject, stats]) => {
      const pct = stats.total > 0 ? Math.round((stats.present / stats.total) * 1000) / 10 : 0;
      return {
        subject,
        totalClasses: stats.total,
        present: stats.present,
        absent: stats.absent,
        percentage: pct,
        colorCategory: getColorCategory(pct),
        riskStatus: getRiskStatus(pct),
      };
    });

    return {
      totalClasses,
      present,
      rawPresent,
      absent,
      medicalGapDays,
      percentage,
      colorCategory: getColorCategory(percentage),
      riskStatus: getRiskStatus(percentage),
      subjects,
      history: semEntries,
    };
  };

  // Current semester isolation: only currentSemester sessions + currentSemester medical approvals
  const currentSemEntries = allEntries.filter((e) => e.semester === currentSemester);
  const currentSemCerts = medicalCertificates.filter(
    (m: any) => normalizeSemesterLabel(m.semester || currentSemester, currentSemester) === currentSemester
  );
  const currentSemStats = computeSemesterStats(currentSemEntries, currentSemCerts);

  // All-semester cumulative academic summary
  const allSemStats = computeSemesterStats(allEntries, medicalCertificates);

  // Build Semester 1..Semester 8 archive array
  const semesterHistory = STANDARD_SEMESTERS.map((semLabel) => {
    const entriesForSem = allEntries.filter((e) => e.semester === semLabel);
    const certsForSem = medicalCertificates.filter(
      (m: any) => normalizeSemesterLabel(m.semester || currentSemester, currentSemester) === semLabel
    );
    const stats = computeSemesterStats(entriesForSem, certsForSem);
    return {
      semester: semLabel,
      ...stats,
    };
  });

  // Exact mathematical Attendance Predictor for 75% target (current semester):
  let classesNeededFor75 = 0;
  let safeSkipCount = 0;
  if (currentSemStats.totalClasses > 0) {
    if (currentSemStats.present / currentSemStats.totalClasses < 0.75) {
      classesNeededFor75 = Math.max(
        1,
        Math.ceil(3 * currentSemStats.totalClasses - 4 * currentSemStats.present)
      );
    } else {
      safeSkipCount = Math.max(
        0,
        Math.floor((4 * currentSemStats.present - 3 * currentSemStats.totalClasses) / 3)
      );
    }
  }

  // Smart Attendance Alerts (73% Critical / 73%–<75% Warning)
  const alerts: any[] = [];
  if (currentSemStats.totalClasses > 0) {
    if (currentSemStats.percentage < 73) {
      alerts.push({
        id: 'alert_overall_critical',
        severity: 'critical',
        title: 'Critical Attendance Alert (<73%)',
        message: `Your ${currentSemester} attendance is ${currentSemStats.percentage}% (below 73%). Attend ${classesNeededFor75} consecutive classes to restore 75%.`,
      });
    } else if (currentSemStats.percentage < 75) {
      alerts.push({
        id: 'alert_overall_warning',
        severity: 'warning',
        title: 'Attendance Warning (73% to <75%)',
        message: `Your ${currentSemester} attendance is ${currentSemStats.percentage}%. You need ${classesNeededFor75} consecutive classes to reach 75%.`,
      });
    } else if (currentSemStats.percentage < 78) {
      alerts.push({
        id: 'alert_overall_near',
        severity: 'info',
        title: 'Approaching 75% Boundary',
        message: `Your ${currentSemester} attendance is ${currentSemStats.percentage}%. Maintain regular attendance to stay in the Safe zone.`,
      });
    }
  }

  currentSemStats.subjects.forEach((subj) => {
    if (subj.percentage < 73) {
      alerts.push({
        id: `alert_subj_crit_${subj.subject}`,
        severity: 'critical',
        title: `Critical: ${subj.subject}`,
        message: `Your ${subj.subject} attendance has fallen to ${subj.percentage}% (below 73%).`,
      });
    } else if (subj.percentage < 75) {
      alerts.push({
        id: `alert_subj_warn_${subj.subject}`,
        severity: 'warning',
        title: `Low Attendance: ${subj.subject}`,
        message: `Your ${subj.subject} attendance is ${subj.percentage}% (73% to <75% warning zone).`,
      });
    }
  });

  const corrections = db.attendanceCorrections.filter(
    (c: any) => c.studentId === student.id || c.rollNumber === student.rollNumber
  );

  const notifications = (db.notifications || []).filter(
    (n: any) => n.recipientUserId === user.id || n.recipientRole === 'all'
  );

  res.json({
    success: true,
    data: {
      student: {
        ...student,
        email: student.email || user.email,
        course: student.course || user.course,
        branch: student.branch || user.branch,
        semester: currentSemester,
        status: student.status || 'Active',
      },
      currentSemester,
      academicSession,
      overall: {
        totalClasses: currentSemStats.totalClasses,
        present: currentSemStats.present,
        rawPresent: currentSemStats.rawPresent,
        absent: currentSemStats.absent,
        medicalGapDays: currentSemStats.medicalGapDays,
        percentage: currentSemStats.percentage,
        colorCategory: currentSemStats.colorCategory,
        riskStatus: currentSemStats.riskStatus,
        classesNeededFor75,
        safeSkipCount,
      },
      overallAcademic: {
        totalClasses: allSemStats.totalClasses,
        present: allSemStats.present,
        rawPresent: allSemStats.rawPresent,
        absent: allSemStats.absent,
        medicalGapDays: allSemStats.medicalGapDays,
        percentage: allSemStats.percentage,
        colorCategory: allSemStats.colorCategory,
        riskStatus: allSemStats.riskStatus,
      },
      subjects: currentSemStats.subjects,
      history: currentSemStats.history,
      semesterHistory,
      alerts,
      corrections,
      medicalCertificates,
      notifications,
    },
  });
});

// Submit Attendance Correction Request (Student only)
app.post('/api/student/corrections', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;

    const student =
      db.students.find((s: any) => s.id === user.profileRefId) ||
      db.students.find((s: any) => s.rollNumber === user.rollNumber && s.className === user.className);

    if (!student) {
      return res.status(404).json({ success: false, error: 'Student profile not found.' });
    }

    const subject = String(req.body?.subject || '').trim();
    const date = String(req.body?.date || '').trim();
    const lecture = String(req.body?.lecture || '').trim();
    const currentStatus = req.body?.currentStatus === 'Present' ? 'Present' : 'Absent';
    const requestedStatus = req.body?.requestedStatus === 'Absent' ? 'Absent' : 'Present';
    const reason = String(req.body?.reason || '').trim();
    const attachmentData = req.body?.attachmentData ? String(req.body.attachmentData) : undefined;
    const attachmentName = req.body?.attachmentName ? String(req.body.attachmentName) : undefined;

    if (!subject || !date || !reason) {
      return res.status(400).json({
        success: false,
        error: 'Subject, date, and detailed reason are required for a correction request.',
      });
    }
    if (attachmentData && !isValidImageOrDocumentDataUrl(attachmentData)) {
      return res.status(400).json({
        success: false,
        error: 'Unsupported attachment format. Upload a PNG, JPEG, WEBP, GIF, PDF, or HTTPS link.',
      });
    }

    const matchedSession = db.attendance.find(
      (s: any) =>
        s.date === date &&
        s.className?.trim().toLowerCase() === student.className?.trim().toLowerCase() &&
        (!s.section || s.section.trim().toLowerCase() === student.section?.trim().toLowerCase()) &&
        (s.subject || 'General Lecture').trim().toLowerCase() === subject.toLowerCase() &&
        (!lecture || s.lecture === lecture)
    );

    const requestRecord = {
      id: 'cor_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      studentId: student.id,
      collegeId: student.collegeId,
      studentName: student.name,
      rollNumber: student.rollNumber,
      className: student.className,
      section: student.section,
      subject,
      semester: normalizeSemesterLabel(matchedSession?.semester || student.semester || 'Semester 1'),
      date,
      lecture: lecture || matchedSession?.lecture || 'Lecture 1',
      sessionId: matchedSession?.id,
      currentStatus,
      requestedStatus,
      reason,
      attachmentData,
      attachmentName,
      requestedById: user.id,
      requestedByName: student.name,
      requestedByRole: 'student' as UserRole,
      status: 'Pending',
      createdAt: Date.now(),
    };

    db.attendanceCorrections.unshift(requestRecord);

    pushNotification(db, {
      recipientRole: 'teacher',
      title: 'New Attendance Correction Request',
      message: `${student.name} (Roll ${student.rollNumber}) requested correction for ${subject} on ${date}.`,
      type: 'correction',
    });
    pushNotification(db, {
      recipientRole: 'hod',
      title: 'Attendance Correction Submitted',
      message: `${student.name} (${student.className}-${student.section}) requested ${currentStatus} → ${requestedStatus} for ${subject} (${date}).`,
      type: 'correction',
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/student/corrections', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Failed to persist correction request.' });
    }
    res.json({ success: true, correction: requestRecord });
  } catch (err) {
    console.error('Correction request error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit correction request.' });
  }
});

// Submit Medical / Leave Request (Student only -> Pending until Teacher/HOD approves)
app.post('/api/student/medical-requests', requireAuth, requireRole('student'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;

    const student =
      db.students.find((s: any) => s.id === user.profileRefId) ||
      db.students.find((s: any) => s.rollNumber === user.rollNumber && s.className === user.className);

    if (!student) {
      return res.status(404).json({ success: false, error: 'Student profile not found.' });
    }

    const gapDaysRaw = Number(req.body?.gapDays);
    const fromDate = String(req.body?.fromDate || '').trim();
    const toDate = String(req.body?.toDate || '').trim();
    const reason = String(req.body?.reason || '').trim();
    const certificateImage = String(req.body?.certificateImage || '');
    const fileName = String(req.body?.fileName || 'medical-proof.png');
    const fileSize = Number(req.body?.fileSize) || undefined;

    if (!reason) {
      return res.status(400).json({ success: false, error: 'Reason for medical/leave request is required.' });
    }
    if (isNaN(gapDaysRaw) || gapDaysRaw < 1 || gapDaysRaw > 5) {
      return res.status(400).json({ success: false, error: 'Requested leave days must be between 1 and 5.' });
    }
    if (!certificateImage) {
      return res.status(400).json({ success: false, error: 'Medical certificate / supporting document image is required.' });
    }
    if (!isValidImageOrDocumentDataUrl(certificateImage)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid medical certificate file format. Please upload a PNG, JPEG, WEBP, GIF image or PDF.',
      });
    }

    // Check 1-per-month limit (counting Pending or Approved submissions this month; Rejected can reapply)
    const now = new Date();
    const existingThisMonth = (db.medicalCertificates || []).find((m: any) => {
      if (m.status === 'Rejected') return false;
      const sameStudent =
        m.studentId === student.id ||
        (m.rollNumber?.trim().toLowerCase() === student.rollNumber?.trim().toLowerCase() &&
          m.className?.trim().toLowerCase() === student.className?.trim().toLowerCase());
      if (!sameStudent) return false;
      const ts = m.submittedAt || 0;
      if (!ts) return false;
      const d = new Date(ts);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    });

    if (existingThisMonth) {
      return res.status(400).json({
        success: false,
        error: 'You have already submitted or used a medical/leave request this calendar month.',
      });
    }

    const cappedGapDays = Math.min(5, Math.floor(gapDaysRaw));
    const currentSemester = normalizeSemesterLabel(student.semester || user.semester || 'Semester 1');
    const record = {
      id: 'med_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      studentId: student.id,
      collegeId: student.collegeId,
      studentName: student.name,
      rollNumber: student.rollNumber,
      className: student.className,
      section: student.section,
      gapDays: cappedGapDays,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      reason,
      remarks: reason,
      semester: currentSemester,
      academicSession: db.settings?.academicYear || '2026-27',
      status: 'Pending' as const,
      submittedByRole: 'student' as UserRole,
      certificateImage,
      fileName,
      fileSize,
      submittedAt: Date.now(),
      submissionDate: now.toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    db.medicalCertificates = db.medicalCertificates || [];
    db.medicalCertificates.unshift(record);

    pushNotification(db, {
      recipientRole: 'teacher',
      title: 'New Medical / Leave Request',
      message: `${student.name} (${student.collegeId || student.rollNumber}) requested ${cappedGapDays} day(s) medical leave.`,
      type: 'info',
    });
    pushNotification(db, {
      recipientRole: 'hod',
      title: 'Student Medical / Leave Request',
      message: `${student.name} (${student.className}-${student.section}) submitted a medical/leave request (${cappedGapDays} days).`,
      type: 'info',
    });

    appendAuditLog(db, user, {
      action: 'Medical/Leave Request Submitted',
      entityType: 'medical',
      entityId: record.id,
      targetLabel: `${student.name} (${student.collegeId || student.rollNumber})`,
      previousValue: 'None',
      newValue: `Pending (${cappedGapDays} days)`,
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/student/medical-requests', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Failed to persist medical/leave request.' });
    }
    res.json({ success: true, record });
  } catch (err) {
    console.error('Student medical request error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit medical/leave request.' });
  }
});

// ---------------- CORRECTION REVIEW & TEACHER REQUESTS (TEACHER / HOD) ----------------

app.get('/api/corrections', requireAuth, requireRole('teacher', 'hod'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  const list =
    user.role === 'hod'
      ? db.attendanceCorrections
      : db.attendanceCorrections.filter(
          (c: any) =>
            c.requestedById === user.id ||
            (isTeacherAuthorizedForClass(user, c.className, c.section) &&
              isTeacherAuthorizedForSubject(user, c.subject, db))
        );
  res.json({ success: true, corrections: list });
});

app.post('/api/corrections', requireAuth, requireRole('teacher', 'hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;

    const studentId = String(req.body?.studentId || '').trim();
    const subject = String(req.body?.subject || '').trim();
    const date = String(req.body?.date || '').trim();
    const lecture = String(req.body?.lecture || '').trim();
    const currentStatus = req.body?.currentStatus === 'Present' ? 'Present' : 'Absent';
    const requestedStatus = req.body?.requestedStatus === 'Absent' ? 'Absent' : 'Present';
    const reason = String(req.body?.reason || '').trim();

    if (!studentId || !subject || !date || !reason) {
      return res.status(400).json({
        success: false,
        error: 'Student, subject, date, and justification reason are required.',
      });
    }

    const student = db.students.find((s: any) => s.id === studentId);
    if (!student) {
      return res.status(404).json({ success: false, error: 'Student not found.' });
    }

    if (
      !isTeacherAuthorizedForClass(user, student.className, student.section) ||
      !isTeacherAuthorizedForSubject(user, subject, db)
    ) {
      return res.status(403).json({
        success: false,
        error: 'You are not authorized to submit correction requests for this class or subject.',
      });
    }

    const matchedSession = db.attendance.find(
      (s: any) =>
        s.date === date &&
        s.className?.trim().toLowerCase() === student.className?.trim().toLowerCase() &&
        (!s.section || s.section.trim().toLowerCase() === student.section?.trim().toLowerCase()) &&
        (s.subject || 'General Lecture').trim().toLowerCase() === subject.toLowerCase() &&
        (!lecture || s.lecture === lecture)
    );

    const requestRecord = {
      id: 'cor_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      studentId: student.id,
      collegeId: student.collegeId,
      studentName: student.name,
      rollNumber: student.rollNumber,
      className: student.className,
      section: student.section,
      subject,
      semester: normalizeSemesterLabel(matchedSession?.semester || student.semester || 'Semester 1'),
      date,
      lecture: lecture || matchedSession?.lecture || 'Lecture 1',
      sessionId: matchedSession?.id,
      currentStatus,
      requestedStatus,
      reason,
      requestedById: user.id,
      requestedByName: user.name,
      requestedByRole: user.role,
      status: 'Pending',
      createdAt: Date.now(),
    };

    db.attendanceCorrections.unshift(requestRecord);

    pushNotification(db, {
      recipientRole: 'hod',
      title: 'Teacher Submitted Correction Request',
      message: `${user.name} requested ${currentStatus} → ${requestedStatus} for ${student.name} (${subject}, ${date}).`,
      type: 'correction',
    });

    appendAuditLog(db, user, {
      action: 'Correction Request Submitted',
      entityType: 'correction',
      entityId: requestRecord.id,
      targetLabel: `${student.name} (${student.collegeId || student.rollNumber}) • ${subject} (${date})`,
      previousValue: currentStatus,
      newValue: `Pending → ${requestedStatus}`,
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/corrections', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while saving correction request.' });
    }
    res.json({ success: true, correction: requestRecord });
  } catch (err) {
    console.error('Teacher correction request error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit correction request.' });
  }
});

app.put('/api/corrections/:id/review', requireAuth, requireRole('teacher', 'hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const decision = req.body?.status as 'Approved' | 'Rejected';
    const reviewNote = String(req.body?.reviewNote || '').trim();

    if (!['Approved', 'Rejected'].includes(decision)) {
      return res.status(400).json({ success: false, error: 'Decision must be Approved or Rejected.' });
    }

    const index = db.attendanceCorrections.findIndex((c: any) => c.id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Correction request not found.' });
    }

    const reqItem = db.attendanceCorrections[index];
    if (
      !isTeacherAuthorizedForClass(user, reqItem.className, reqItem.section) ||
      !isTeacherAuthorizedForSubject(user, reqItem.subject, db)
    ) {
      return res.status(403).json({
        success: false,
        error: 'You are not authorized to review correction requests for this class or subject.',
      });
    }

    // Enforce approval separation: teachers cannot self-approve or approve teacher-submitted requests (HOD review required)
    if (user.role === 'teacher' && (reqItem.requestedById === user.id || reqItem.requestedByRole === 'teacher')) {
      return res.status(403).json({
        success: false,
        error: 'Teacher-submitted attendance correction requests must be reviewed and approved by the HOD.',
      });
    }

    reqItem.status = decision;
    reqItem.reviewedBy = user.id;
    reqItem.reviewedByName = user.name;
    reqItem.reviewedAt = Date.now();
    reqItem.reviewNote = reviewNote;
    reqItem.updatedAt = Date.now();

    if (decision === 'Approved') {
      let updatedAttendance = false;
      db.attendance = db.attendance.map((session: any) => {
        const matchesSession =
          (reqItem.sessionId && session.id === reqItem.sessionId) ||
          (session.date === reqItem.date &&
            session.className?.trim().toLowerCase() === reqItem.className?.trim().toLowerCase() &&
            (!session.section || session.section.trim().toLowerCase() === reqItem.section?.trim().toLowerCase()) &&
            (session.subject || 'General Lecture').trim().toLowerCase() === reqItem.subject.trim().toLowerCase());

        if (!matchesSession) return session;

        const newRecords = (session.records || []).map((r: any) => {
          if (
            r.studentId === reqItem.studentId ||
            r.rollNumber?.trim().toLowerCase() === reqItem.rollNumber?.trim().toLowerCase()
          ) {
            updatedAttendance = true;
            return { ...r, status: reqItem.requestedStatus };
          }
          return r;
        });

        return { ...session, records: newRecords, updatedAt: Date.now() };
      });

      appendAuditLog(db, user, {
        action: 'Correction Approved',
        entityType: 'correction',
        entityId: reqItem.id,
        targetLabel: `${reqItem.studentName} (${reqItem.rollNumber}) • ${reqItem.subject} (${reqItem.date})`,
        previousValue: reqItem.currentStatus,
        newValue: `${reqItem.requestedStatus}${updatedAttendance ? ' (Attendance Updated)' : ''}`,
      });
    } else {
      appendAuditLog(db, user, {
        action: 'Correction Rejected',
        entityType: 'correction',
        entityId: reqItem.id,
        targetLabel: `${reqItem.studentName} (${reqItem.rollNumber}) • ${reqItem.subject} (${reqItem.date})`,
        previousValue: 'Pending',
        newValue: `Rejected${reviewNote ? `: ${reviewNote}` : ''}`,
      });
    }

    const studentUser = db.users.find(
      (u) => u.role === 'student' && (u.profileRefId === reqItem.studentId || u.rollNumber === reqItem.rollNumber)
    );
    if (studentUser) {
      pushNotification(db, {
        recipientUserId: studentUser.id,
        recipientRole: 'student',
        title: `Correction Request ${decision}`,
        message: `Your correction request for ${reqItem.subject} on ${reqItem.date} was ${decision.toLowerCase()} by ${user.name}.${reviewNote ? ` Note: ${reviewNote}` : ''}`,
        type: decision === 'Approved' ? 'success' : 'warning',
      });
    }

    if (decision === 'Approved') {
      syncStudentLowAttendanceNotifications(db, [reqItem.studentId]);
    }

    if (!(await saveDbWithSnapshot(db, 'PUT /api/corrections/:id/review', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Failed to persist correction decision.' });
    }
    res.json({ success: true, correction: reqItem });
  } catch (err) {
    console.error('Review correction error:', err);
    res.status(500).json({ success: false, error: 'Failed to process correction decision.' });
  }
});

// ---------------- GLOBAL STUDENT MANAGEMENT ----------------

app.get('/api/students', requireAuth, requireRole('teacher', 'hod'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  if (user.role === 'teacher' && !isVerifiedTeacher(db, user)) {
    return res.status(403).json({
      success: false,
      error: 'Only verified Teachers or HODs can access the Global Student Database.',
    });
  }
  res.json({ success: true, students: sortStudents(db.students) });
});

app.post('/api/students', requireAuth, requireVerifiedTeacher, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const {
      name,
      rollNumber,
      className,
      section,
      email,
      password,
      course,
      branch,
      semester,
      admissionYear,
      year,
    } = req.body;

    const trimmedName = String(name || '').trim();
    const trimmedRoll = String(rollNumber || '').trim();
    const trimmedClass = String(className || branch || '').trim();
    const trimmedBranch = String(branch || className || '').trim();
    const trimmedSection = String(section || '').trim().toUpperCase();
    const trimmedEmail = email ? String(email).trim().toLowerCase() : '';
    const rawPassword = password !== undefined && password !== null ? String(password) : '';
    const admYear = String(admissionYear || `20${db.settings.defaultAdmissionYear}`).trim();

    if (!trimmedName || !trimmedRoll || !trimmedClass || !trimmedSection) {
      return res.status(400).json({
        success: false,
        error: 'Student name, roll number, class/branch, and section are all required.',
      });
    }

    if (!isTeacherAuthorizedForClass(user, trimmedClass, trimmedSection)) {
      return res.status(403).json({
        success: false,
        error: `You are not authorized to enroll students in ${trimmedClass} - Section ${trimmedSection}.`,
      });
    }

    if (trimmedEmail && !trimmedEmail.includes('@')) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid student email address.',
      });
    }

    if (rawPassword && rawPassword.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Student login password must be at least 6 characters long.',
      });
    }

    if (
      trimmedEmail &&
      db.users.some((u) => u.email && u.email.toLowerCase() === trimmedEmail)
    ) {
      return res.status(400).json({
        success: false,
        error: 'This recovery email address is already linked to another user account.',
      });
    }

    const list = db.students || [];
    const duplicate = list.find(
      (s: any) =>
        s.className.trim().toLowerCase() === trimmedClass.toLowerCase() &&
        s.section.trim().toLowerCase() === trimmedSection.toLowerCase() &&
        String(parseInt(s.rollNumber, 10) || s.rollNumber).toLowerCase() ===
          String(parseInt(trimmedRoll, 10) || trimmedRoll).toLowerCase()
    );

    if (duplicate) {
      return res.status(400).json({
        success: false,
        error: `A student with Roll Number "${trimmedRoll}" already exists in ${trimmedClass} - Section ${trimmedSection} (${duplicate.name}).`,
      });
    }

    const collegeId = buildCollegeId(admYear, trimmedBranch, trimmedRoll, db.settings);
    const collegeIdConflict =
      list.some((s: any) => (s.collegeId || '').toLowerCase() === collegeId.toLowerCase()) ||
      db.users.some((u) => (u.collegeId || '').toLowerCase() === collegeId.toLowerCase());
    if (collegeIdConflict) {
      const existingOwner = list.find((s: any) => (s.collegeId || '').toLowerCase() === collegeId.toLowerCase());
      return res.status(400).json({
        success: false,
        error: `College ID "${collegeId}" is already assigned${existingOwner ? ` to ${existingOwner.name}` : ''}.`,
      });
    }

    const status: 'Active' | 'Inactive' = req.body.status === 'Inactive' ? 'Inactive' : 'Active';
    const studentSemester = semester ? normalizeSemesterLabel(String(semester).trim()) : 'Semester 1';
    const studentCourse = course ? String(course).trim() : 'B.Tech';

    const newStudent = {
      id: req.body.id || ('std_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7)),
      collegeId,
      name: trimmedName,
      rollNumber: trimmedRoll,
      className: trimmedClass,
      section: trimmedSection,
      admissionYear: admYear,
      year: year ? String(year).trim() : undefined,
      email: trimmedEmail || undefined,
      course: studentCourse,
      branch: trimmedBranch,
      semester: studentSemester,
      status,
      createdAt: req.body.createdAt || Date.now(),
    };

    list.push(newStudent);
    db.students = sortStudents(list);

    if (rawPassword) {
      const newStudentUser: AuthUserRecord = {
        id: 'usr_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        userId: collegeId,
        collegeId,
        admissionYear: admYear,
        email: trimmedEmail || `${collegeId.toLowerCase()}@student.aitd.local`,
        name: trimmedName,
        role: 'student',
        passwordHash: hashPassword(rawPassword),
        profileRefId: newStudent.id,
        rollNumber: trimmedRoll,
        course: studentCourse,
        branch: trimmedBranch,
        semester: studentSemester,
        className: trimmedClass,
        section: trimmedSection,
        status,
        createdAt: Date.now(),
      };
      db.users.push(newStudentUser);
    }

    // Only HODs can auto-create missing classes; verified teachers only enroll within assigned classes
    if (user.role === 'hod') {
      const classExists = db.classes.some(
        (c: any) =>
          c.name.trim().toLowerCase() === trimmedClass.toLowerCase() &&
          c.section.trim().toLowerCase() === trimmedSection.toLowerCase()
      );
      if (!classExists) {
        db.classes.push({
          id: 'cls_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
          name: trimmedClass,
          section: trimmedSection,
          department: trimmedBranch,
          createdAt: Date.now(),
        });
      }
    }

    appendAuditLog(db, user, {
      action: 'Student Profile Created by Verified Teacher',
      entityType: 'student',
      entityId: newStudent.id,
      targetLabel: `${newStudent.name} (${newStudent.collegeId})`,
      previousValue: 'None',
      newValue: `${newStudent.className} - Sec ${newStudent.section} · Roll ${newStudent.rollNumber} · ${status}${rawPassword ? ' · Login Provisioned' : ''}`,
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/students', req.authDbSnapshot))) {
      return res.status(500).json({
        success: false,
        error: 'Student could not be saved to database. Please check database permissions.',
        errorDetail: lastDbWriteError || undefined,
      });
    }

    res.json({ success: true, student: newStudent, students: db.students });
  } catch (err: any) {
    console.error('Error inserting student:', err);
    res.status(500).json({
      success: false,
      error: 'Student could not be saved.',
      errorDetail: err?.message || undefined,
    });
  }
});

app.put('/api/students/:id', requireAuth, requireVerifiedTeacher, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const {
      name,
      rollNumber,
      className,
      section,
      branch,
      semester,
      email,
      admissionYear,
      year,
      status,
    } = req.body;

    const list = db.students || [];
    const index = list.findIndex((s: any) => s.id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Student record not found in database.' });
    }

    const oldStudent = list[index];

    if (!isTeacherAuthorizedForClass(user, oldStudent.className, oldStudent.section)) {
      return res.status(403).json({
        success: false,
        error: `You are not authorized to modify students in ${oldStudent.className} - Section ${oldStudent.section}.`,
      });
    }

    const trimmedName = (name !== undefined ? String(name) : String(oldStudent.name || '')).trim();
    const trimmedRoll = (rollNumber !== undefined ? String(rollNumber) : String(oldStudent.rollNumber || '')).trim();
    const trimmedClass = (className !== undefined ? String(className) : String(oldStudent.className || '')).trim();
    const trimmedSection = (section !== undefined ? String(section) : String(oldStudent.section || '')).trim().toUpperCase();
    const trimmedEmail = email !== undefined ? String(email).trim().toLowerCase() : (oldStudent.email || '');

    if (!trimmedName || !trimmedRoll || !trimmedClass || !trimmedSection) {
      return res.status(400).json({
        success: false,
        error: 'Student name, roll number, class, and section are all required.',
      });
    }

    if (!isTeacherAuthorizedForClass(user, trimmedClass, trimmedSection)) {
      return res.status(403).json({
        success: false,
        error: `You are not authorized to move students to ${trimmedClass} - Section ${trimmedSection}.`,
      });
    }

    if (trimmedEmail && !trimmedEmail.includes('@')) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid student email address.',
      });
    }

    if (
      trimmedEmail &&
      db.users.some((u) => u.profileRefId !== id && u.email && u.email.toLowerCase() === trimmedEmail)
    ) {
      return res.status(400).json({
        success: false,
        error: 'This recovery email address is already linked to another user account.',
      });
    }

    const duplicate = list.find(
      (s: any) =>
        s.id !== id &&
        s.className.trim().toLowerCase() === trimmedClass.toLowerCase() &&
        s.section.trim().toLowerCase() === trimmedSection.toLowerCase() &&
        String(parseInt(s.rollNumber, 10) || s.rollNumber).toLowerCase() ===
          String(parseInt(trimmedRoll, 10) || trimmedRoll).toLowerCase()
    );
    if (duplicate) {
      return res.status(400).json({
        success: false,
        error: `A student with Roll Number "${trimmedRoll}" already exists in ${trimmedClass} - Section ${trimmedSection} (${duplicate.name}).`,
      });
    }

    const rawPassword = req.body.password !== undefined && req.body.password !== null ? String(req.body.password) : '';
    if (rawPassword && rawPassword.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Student login password must be at least 6 characters long.',
      });
    }

    const nextBranch = branch !== undefined ? String(branch).trim() || trimmedClass : oldStudent.branch || trimmedClass;
    const nextAdmYear = admissionYear !== undefined ? String(admissionYear).trim() : oldStudent.admissionYear || `20${db.settings.defaultAdmissionYear}`;
    const permanentCollegeId =
      oldStudent.collegeId || buildCollegeId(nextAdmYear, nextBranch, trimmedRoll, db.settings);
    const nextStatus: 'Active' | 'Inactive' =
      status === 'Inactive' ? 'Inactive' : status === 'Active' ? 'Active' : oldStudent.status || 'Active';
    const nextSemester =
      semester !== undefined && String(semester).trim()
        ? normalizeSemesterLabel(String(semester).trim())
        : oldStudent.semester || 'Semester 1';

    const updatedStudent = {
      ...oldStudent,
      collegeId: permanentCollegeId,
      name: trimmedName,
      rollNumber: trimmedRoll,
      className: trimmedClass,
      section: trimmedSection,
      branch: nextBranch,
      semester: nextSemester,
      email: trimmedEmail || undefined,
      admissionYear: nextAdmYear,
      year: year !== undefined ? String(year).trim() : oldStudent.year,
      status: nextStatus,
    };
    list[index] = updatedStudent;
    db.students = sortStudents(list);

    // Only HODs can auto-create missing classes
    if (user.role === 'hod') {
      const classExists = db.classes.some(
        (c: any) =>
          c.name.trim().toLowerCase() === trimmedClass.toLowerCase() &&
          c.section.trim().toLowerCase() === trimmedSection.toLowerCase()
      );
      if (!classExists) {
        db.classes.push({
          id: 'cls_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
          name: trimmedClass,
          section: trimmedSection,
          department: nextBranch,
          createdAt: Date.now(),
        });
      }
    }

    // Sync linked user account if present, or create one if a password was supplied
    let linkedUserUpdated = false;
    db.users = db.users.map((u) => {
      if (u.role === 'student' && u.profileRefId === id) {
        linkedUserUpdated = true;
        return {
          ...u,
          name: trimmedName,
          rollNumber: trimmedRoll,
          className: trimmedClass,
          section: trimmedSection,
          branch: nextBranch,
          semester: updatedStudent.semester,
          email: updatedStudent.email || u.email,
          collegeId: permanentCollegeId,
          userId: permanentCollegeId,
          status: nextStatus,
          ...(rawPassword ? { passwordHash: hashPassword(rawPassword) } : {}),
        };
      }
      return u;
    });
    if (!linkedUserUpdated && rawPassword) {
      db.users.push({
        id: 'usr_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        userId: permanentCollegeId,
        collegeId: permanentCollegeId,
        admissionYear: nextAdmYear,
        email: updatedStudent.email || `${permanentCollegeId.toLowerCase()}@student.aitd.local`,
        name: trimmedName,
        role: 'student',
        passwordHash: hashPassword(rawPassword),
        profileRefId: id,
        rollNumber: trimmedRoll,
        course: updatedStudent.course || 'B.Tech',
        branch: nextBranch,
        semester: updatedStudent.semester,
        className: trimmedClass,
        section: trimmedSection,
        status: nextStatus,
        createdAt: Date.now(),
      });
    }

    if (db.attendance && Array.isArray(db.attendance)) {
      db.attendance = db.attendance.map((session: any) => {
        let changed = false;
        const records = session.records.map((r: any) => {
          const isDirectMatch = r.studentId === id;
          const isLegacyMatch =
            r.rollNumber &&
            r.rollNumber.trim().toLowerCase() === oldStudent.rollNumber.trim().toLowerCase() &&
            session.className.trim().toLowerCase() === oldStudent.className.trim().toLowerCase() &&
            session.section.trim().toLowerCase() === oldStudent.section.trim().toLowerCase();
          if (isDirectMatch || isLegacyMatch) {
            changed = true;
            return {
              ...r,
              studentId: id,
              collegeId: permanentCollegeId,
              rollNumber: trimmedRoll,
              studentName: trimmedName,
            };
          }
          return r;
        });
        return changed ? { ...session, records } : session;
      });
    }

    if (db.medicalCertificates && Array.isArray(db.medicalCertificates)) {
      db.medicalCertificates = db.medicalCertificates.map((cert: any) => {
        const isDirectMatch = cert.studentId === id;
        const isLegacyMatch =
          cert.rollNumber &&
          cert.rollNumber.trim().toLowerCase() === oldStudent.rollNumber.trim().toLowerCase() &&
          cert.className.trim().toLowerCase() === oldStudent.className.trim().toLowerCase();
        if (isDirectMatch || isLegacyMatch) {
          return {
            ...cert,
            studentId: id,
            collegeId: permanentCollegeId,
            studentName: trimmedName,
            rollNumber: trimmedRoll,
            className: trimmedClass,
            section: trimmedSection,
          };
        }
        return cert;
      });
    }

    appendAuditLog(db, user, {
      action: 'Student Profile Updated',
      entityType: 'student',
      entityId: id,
      targetLabel: `${updatedStudent.name} (${permanentCollegeId})`,
      previousValue: `${oldStudent.className}-${oldStudent.section} Roll ${oldStudent.rollNumber}`,
      newValue: `${trimmedClass}-${trimmedSection} Roll ${trimmedRoll}`,
    });

    if (!(await saveDbWithSnapshot(db, 'PUT /api/students/:id', req.authDbSnapshot))) {
      return res.status(500).json({
        success: false,
        error: 'Student could not be saved to database. Please check database permissions.',
        errorDetail: lastDbWriteError || undefined,
      });
    }

    res.json({ success: true, student: updatedStudent, students: db.students });
  } catch (err: any) {
    console.error('Error updating student:', err);
    res.status(500).json({
      success: false,
      error: 'Student could not be saved.',
      errorDetail: err?.message || undefined,
    });
  }
});

app.delete('/api/students/:id', requireAuth, requireVerifiedTeacher, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const target = db.students.find((s: any) => s.id === id);

    if (!target) {
      return res.status(404).json({ success: false, error: 'Student not found in database.' });
    }

    if (!isTeacherAuthorizedForClass(user, target.className, target.section)) {
      return res.status(403).json({
        success: false,
        error: `You are not authorized to delete students in ${target.className} - Section ${target.section}.`,
      });
    }

    const matchesTargetRecord = (rec: any) => {
      if (!rec) return false;
      if (rec.studentId === id) return true;
      if (
        target.collegeId &&
        rec.collegeId &&
        String(rec.collegeId).trim().toLowerCase() === String(target.collegeId).trim().toLowerCase()
      ) {
        return true;
      }
      const sameClassAndSection =
        (!rec.className || rec.className.trim().toLowerCase() === String(target.className || '').trim().toLowerCase()) &&
        (!rec.section || !target.section || rec.section.trim().toLowerCase() === String(target.section).trim().toLowerCase());
      return Boolean(
        sameClassAndSection &&
          rec.rollNumber &&
          String(rec.rollNumber).trim().toLowerCase() === String(target.rollNumber || '').trim().toLowerCase()
      );
    };

    const hasAttendanceHistory = (db.attendance || []).some((session: any) => {
      const sameClass =
        session.className?.trim().toLowerCase() === target.className?.trim().toLowerCase() &&
        (!session.section || session.section.trim().toLowerCase() === target.section?.trim().toLowerCase());
      return (session.records || []).some(
        (r: any) =>
          r.studentId === id ||
          (target.collegeId && r.collegeId && String(r.collegeId).toLowerCase() === String(target.collegeId).toLowerCase()) ||
          (sameClass &&
            r.rollNumber &&
            String(r.rollNumber).trim().toLowerCase() === String(target.rollNumber || '').trim().toLowerCase())
      );
    });
    const hasMedicalHistory = (db.medicalCertificates || []).some((m: any) => matchesTargetRecord(m));
    const hasCorrectionHistory = (db.attendanceCorrections || []).some((c: any) => matchesTargetRecord(c));
    const hasHistory = hasAttendanceHistory || hasMedicalHistory || hasCorrectionHistory;

    let archived = false;
    if (hasHistory) {
      archived = true;
      db.students = db.students.map((s: any) =>
        s.id === id
          ? {
              ...s,
              status: 'Inactive',
              archived: true,
              archivedAt: Date.now(),
            }
          : s
      );
      db.users = db.users.map((u) =>
        u.role === 'student' && u.profileRefId === id ? { ...u, status: 'Inactive' } : u
      );
      appendAuditLog(db, user, {
        action: 'Student Archived (Historical Attendance Preserved)',
        entityType: 'student',
        entityId: id,
        targetLabel: `${target.name} (${target.collegeId || target.rollNumber})`,
        previousValue: `${target.className} - Sec ${target.section} (${target.status || 'Active'})`,
        newValue: 'Inactive / Archived (Attendance History Preserved)',
      });
    } else {
      const removedUserIds = new Set(
        db.users.filter((u) => u.role === 'student' && u.profileRefId === id).map((u) => u.id)
      );
      db.students = db.students.filter((s: any) => s.id !== id);
      db.users = db.users.filter((u) => !(u.role === 'student' && u.profileRefId === id));
      if (removedUserIds.size > 0) {
        db.passwordResets = (db.passwordResets || []).filter((pr: any) => !removedUserIds.has(pr.userId));
      }
      appendAuditLog(db, user, {
        action: 'Student Removed',
        entityType: 'student',
        entityId: id,
        targetLabel: `${target.name} (${target.collegeId || target.rollNumber})`,
        previousValue: `${target.className} - Sec ${target.section}`,
        newValue: 'Deleted',
      });
    }

    if (!(await saveDbWithSnapshot(db, 'DELETE /api/students/:id', req.authDbSnapshot))) {
      return res.status(500).json({
        success: false,
        error: 'Failed to delete student from database.',
        errorDetail: lastDbWriteError || undefined,
      });
    }

    res.json({
      success: true,
      archived,
      message: archived
        ? `Student ${target.name} (${target.collegeId || target.rollNumber}) has been deactivated & archived to preserve historical attendance records.`
        : `Student ${target.name} (${target.collegeId || target.rollNumber}) removed from Global Student Database.`,
      students: sortStudents(db.students),
    });
  } catch (err: any) {
    console.error('Error deleting student:', err);
    res.status(500).json({
      success: false,
      error: 'Failed to delete student.',
      errorDetail: err?.message || undefined,
    });
  }
});

// ---------------- ATTENDANCE MANAGEMENT ----------------

app.get('/api/attendance', requireAuth, requireRole('teacher', 'hod'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  const attendance =
    user.role === 'hod'
      ? db.attendance
      : db.attendance.filter(
          (a: any) =>
            isTeacherAuthorizedForClass(user, a.className, a.section) &&
            isTeacherAuthorizedForSubject(user, a.subject, db)
        );
  res.json({ success: true, attendance });
});

app.post('/api/attendance', requireAuth, requireRole('teacher', 'hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const session = req.body;
    if (!session || !Array.isArray(session.records) || !session.className || !session.date) {
      return res.status(400).json({ success: false, error: 'Invalid attendance session data.' });
    }
    const cleanDate = String(session.date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      return res.status(400).json({ success: false, error: 'Attendance date must be in YYYY-MM-DD format.' });
    }
    const cleanClassName = String(session.className).trim();
    const cleanSection = String(session.section || '').trim().toUpperCase();
    const cleanSubject = String(session.subject || 'General Lecture').trim();
    const cleanLecture = String(session.lecture || 'Period 1').trim();

    if (!isTeacherAuthorizedForClass(user, cleanClassName, cleanSection)) {
      return res.status(403).json({
        success: false,
        error: `You are not authorized to mark attendance for ${cleanClassName} - Section ${cleanSection}.`,
      });
    }

    if (!isTeacherAuthorizedForSubject(user, cleanSubject, db)) {
      return res.status(403).json({
        success: false,
        error: `You are not authorized to mark attendance for subject "${cleanSubject}".`,
      });
    }

    const list = db.attendance || [];
    const normSubj = cleanSubject.toLowerCase();
    const normLecture = cleanLecture.toLowerCase();

    const duplicateSession = list.find(
      (s: any) =>
        s.id !== session.id &&
        s.date === cleanDate &&
        s.className?.trim().toLowerCase() === cleanClassName.toLowerCase() &&
        (s.section || '').trim().toLowerCase() === cleanSection.toLowerCase() &&
        (s.subject || 'General Lecture').trim().toLowerCase() === normSubj &&
        (s.lecture || 'Period 1').trim().toLowerCase() === normLecture
    );

    if (duplicateSession && !session.overwrite) {
      return res.status(409).json({
        success: false,
        duplicateSessionId: duplicateSession.id,
        error: `Attendance already marked for this lecture. (${cleanClassName} · Sec ${cleanSection} · ${cleanSubject} · ${cleanDate} · ${cleanLecture})`,
      });
    }

    const studentById = new Map<string, any>();
    db.students.forEach((s: any) => studentById.set(s.id, s));

    const matchedClass = db.classes.find(
      (c: any) =>
        c.name.trim().toLowerCase() === cleanClassName.toLowerCase() &&
        c.section.trim().toLowerCase() === cleanSection.toLowerCase()
    );
    const matchedSubject = db.subjects.find(
      (sub: any) =>
        sub.name.trim().toLowerCase() === normSubj &&
        sub.className.trim().toLowerCase() === cleanClassName.toLowerCase()
    );

    const enrichedRecords = (session.records || [])
      .map((r: any) => {
        const matched = studentById.get(r?.studentId);
        if (
          matched &&
          (matched.className?.trim().toLowerCase() !== cleanClassName.toLowerCase() ||
            (cleanSection && matched.section?.trim().toLowerCase() !== cleanSection.toLowerCase()))
        ) {
          return null;
        }
        return {
          studentId: String(r?.studentId || '').trim(),
          studentName: String(r?.studentName || matched?.name || '').trim(),
          rollNumber: String(r?.rollNumber || matched?.rollNumber || '').trim(),
          collegeId: r?.collegeId || matched?.collegeId,
          status: r?.status === 'Present' ? 'Present' : 'Absent',
        };
      })
      .filter((r: any) => Boolean(r && r.rollNumber));

    const firstMatchedStudent = enrichedRecords.map((r: any) => studentById.get(r.studentId)).find(Boolean);
    const sessionSemester = normalizeSemesterLabel(
      session.semester || matchedSubject?.semester || matchedClass?.semester || firstMatchedStudent?.semester || 'Semester 1'
    );
    const sessionAcademicYear = String(session.academicSession || db.settings?.academicYear || '2026-27').trim();

    const targetId = duplicateSession && session.overwrite ? duplicateSession.id : session.id;
    const existingIndex = targetId ? list.findIndex((s: any) => s.id === targetId) : -1;

    if (existingIndex !== -1) {
      const targetExisting = list[existingIndex];
      if (
        !isTeacherAuthorizedForClass(user, targetExisting.className, targetExisting.section) ||
        !isTeacherAuthorizedForSubject(user, targetExisting.subject || 'General Lecture', db)
      ) {
        return res.status(403).json({
          success: false,
          error: 'You are not authorized to overwrite an attendance session from another class or subject.',
        });
      }
    }

    const enrichedSession = {
      id: targetId || ('att_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7)),
      className: cleanClassName,
      section: cleanSection,
      subject: cleanSubject,
      lecture: cleanLecture,
      date: cleanDate,
      semester: sessionSemester,
      academicSession: sessionAcademicYear,
      records: enrichedRecords,
      markedByUserId: user.id,
      markedByName: user.name,
      timestamp: existingIndex !== -1 ? list[existingIndex].timestamp : (typeof session.timestamp === 'number' ? session.timestamp : Date.now()),
      updatedAt: existingIndex !== -1 ? Date.now() : undefined,
    };

    if (existingIndex !== -1) {
      const prevSession = list[existingIndex];
      const changedStudents: string[] = [];
      enrichedSession.records.forEach((nr: any) => {
        const oldRec = (prevSession.records || []).find(
          (or: any) => or.studentId === nr.studentId || or.rollNumber === nr.rollNumber
        );
        if (oldRec && oldRec.status !== nr.status) {
          changedStudents.push(`${nr.studentName} (${nr.collegeId || nr.rollNumber}): ${oldRec.status} → ${nr.status}`);
        }
      });

      list[existingIndex] = enrichedSession;
      appendAuditLog(db, user, {
        action: 'Attendance Session Updated',
        entityType: 'attendance',
        entityId: enrichedSession.id,
        targetLabel: `${enrichedSession.className}-${enrichedSession.section} • ${enrichedSession.subject} (${enrichedSession.date} ${enrichedSession.lecture})`,
        previousValue: `${(prevSession.records || []).filter((r: any) => r.status === 'Present').length} Present`,
        newValue:
          changedStudents.length > 0
            ? changedStudents.slice(0, 5).join('; ') + (changedStudents.length > 5 ? ` (+${changedStudents.length - 5} more)` : '')
            : `${enrichedSession.records.filter((r: any) => r.status === 'Present').length} Present`,
      });
    } else {
      list.push(enrichedSession);
      appendAuditLog(db, user, {
        action: 'Attendance Marked',
        entityType: 'attendance',
        entityId: enrichedSession.id,
        targetLabel: `${enrichedSession.className}-${enrichedSession.section} • ${enrichedSession.subject} (${enrichedSession.date} ${enrichedSession.lecture})`,
        previousValue: 'Unmarked',
        newValue: `${enrichedSession.records.filter((r: any) => r.status === 'Present').length}/${enrichedSession.records.length} Present`,
      });
    }

    db.attendance = list;
    syncStudentLowAttendanceNotifications(
      db,
      enrichedRecords.map((r: any) => r.studentId).filter(Boolean)
    );
    if (!(await saveDbWithSnapshot(db, 'POST /api/attendance', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Failed to persist attendance.' });
    }

    const visibleAttendance =
      user.role === 'hod'
        ? db.attendance
        : db.attendance.filter(
            (a: any) =>
              isTeacherAuthorizedForClass(user, a.className, a.section) &&
              isTeacherAuthorizedForSubject(user, a.subject, db)
          );

    res.json({ success: true, session: enrichedSession, attendance: visibleAttendance });
  } catch (err) {
    console.error('Error saving attendance:', err);
    res.status(500).json({ success: false, error: 'Failed to persist attendance.' });
  }
});

// ---------------- CLASSES & SUBJECTS MANAGEMENT ----------------

app.get('/api/classes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  if (user.role === 'hod') {
    return res.json({ success: true, classes: db.classes });
  }
  if (user.role === 'teacher') {
    return res.json({
      success: true,
      classes: db.classes.filter((c: any) => isTeacherAuthorizedForClass(user, c.name, c.section)),
    });
  }
  return res.json({
    success: true,
    classes: db.classes.filter((c: any) => c.name === user.className && c.section === user.section),
  });
});

app.post('/api/classes', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const newClass = req.body;
    const list = db.classes || [];

    const cleanName = String(newClass?.name || '').trim();
    const cleanSection = String(newClass?.section || '').trim().toUpperCase();
    if (!cleanName || !cleanSection) {
      return res.status(400).json({ success: false, error: 'Class name and section are required.' });
    }

    const exists = list.some(
      (c: any) =>
        c.name.trim().toLowerCase() === cleanName.toLowerCase() &&
        c.section.trim().toLowerCase() === cleanSection.toLowerCase()
    );

    if (exists) {
      return res.status(400).json({ success: false, error: 'Class and section already exist.' });
    }

    const created = {
      id: 'cls_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      name: cleanName,
      section: cleanSection,
      department: newClass?.department ? String(newClass.department).trim() : cleanName,
      semester: newClass?.semester ? normalizeSemesterLabel(String(newClass.semester).trim()) : undefined,
      createdAt: Date.now(),
    };
    list.push(created);
    db.classes = list;
    appendAuditLog(db, user, {
      action: 'Class Created',
      entityType: 'class',
      entityId: created.id,
      targetLabel: `${created.name} - Sec ${created.section}`,
      previousValue: 'None',
      newValue: 'Active',
    });
    if (!(await saveDbWithSnapshot(db, 'POST /api/classes', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Failed to persist class record.' });
    }
    res.json({ success: true, classes: db.classes, classItem: created });
  } catch (err) {
    console.error('Error adding class:', err);
    res.status(500).json({ success: false, error: 'Failed to add class.' });
  }
});

app.put('/api/classes/:id', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const target = (db.classes || []).find((c: any) => c.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Class not found.' });
    }
    const name = String(req.body?.name || target.name).trim();
    const section = String(req.body?.section || target.section).trim().toUpperCase();
    const department = req.body?.department !== undefined ? String(req.body.department).trim() : target.department;
    const semester =
      req.body?.semester !== undefined && String(req.body.semester).trim()
        ? normalizeSemesterLabel(String(req.body.semester).trim())
        : target.semester;

    const dup = (db.classes || []).some(
      (c: any) =>
        c.id !== id &&
        c.name.trim().toLowerCase() === name.toLowerCase() &&
        c.section.trim().toLowerCase() === section.toLowerCase()
    );
    if (dup) {
      return res.status(400).json({ success: false, error: 'Another class with this name and section already exists.' });
    }

    const prevLabel = `${target.name} - Sec ${target.section}`;
    target.name = name;
    target.section = section;
    target.department = department;
    target.semester = semester;

    appendAuditLog(db, user, {
      action: 'Class Updated',
      entityType: 'class',
      entityId: id,
      targetLabel: `${name} - Sec ${section}`,
      previousValue: prevLabel,
      newValue: `${name} - Sec ${section}${semester ? ` (${semester})` : ''}`,
    });
    if (!(await saveDbWithSnapshot(db, 'PUT /api/classes/:id', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while updating class.' });
    }
    res.json({ success: true, classes: db.classes, classItem: target });
  } catch (err) {
    console.error('Error updating class:', err);
    res.status(500).json({ success: false, error: 'Failed to update class.' });
  }
});

app.delete('/api/classes/:id', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const target = (db.classes || []).find((c: any) => c.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Class not found in database.' });
    }
    db.classes = (db.classes || []).filter((c: any) => c.id !== id);
    appendAuditLog(db, user, {
      action: 'Class Deleted',
      entityType: 'class',
      entityId: id,
      targetLabel: `${target.name} - Sec ${target.section}`,
      previousValue: 'Active',
      newValue: 'Deleted',
    });
    if (!(await saveDbWithSnapshot(db, 'DELETE /api/classes/:id', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while deleting class.' });
    }
    res.json({ success: true, classes: db.classes });
  } catch (err) {
    console.error('Error deleting class:', err);
    res.status(500).json({ success: false, error: 'Failed to delete class.' });
  }
});

app.get('/api/subjects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  if (user.role === 'hod') {
    return res.json({ success: true, subjects: db.subjects });
  }
  if (user.role === 'teacher') {
    return res.json({
      success: true,
      subjects: db.subjects.filter(
        (s: any) =>
          isTeacherAuthorizedForClass(user, s.className, s.section) &&
          isTeacherAuthorizedForSubject(user, s.name, db)
      ),
    });
  }
  return res.json({
    success: true,
    subjects: db.subjects.filter(
      (s: any) => s.className === user.className && (!s.section || s.section === user.section)
    ),
  });
});

app.post('/api/subjects', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const name = String(req.body?.name || '').trim();
    const code = String(req.body?.code || '').trim().toUpperCase();
    const className = String(req.body?.className || '').trim();
    const section = String(req.body?.section || '').trim().toUpperCase();
    const teacherId = req.body?.teacherId ? String(req.body.teacherId).trim() : undefined;
    const semester = req.body?.semester ? String(req.body.semester).trim() : undefined;

    if (!name || !className) {
      return res.status(400).json({ success: false, error: 'Subject name and class are required.' });
    }

    const exists = db.subjects.some(
      (s: any) =>
        s.name.trim().toLowerCase() === name.toLowerCase() &&
        s.className.trim().toLowerCase() === className.toLowerCase() &&
        (s.section || '').toLowerCase() === section.toLowerCase()
    );
    if (exists) {
      return res.status(400).json({ success: false, error: 'Subject already exists for this class.' });
    }

    const teacher = teacherId ? db.professors.find((p: any) => p.id === teacherId) : null;
    const created = {
      id: 'sub_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      name,
      code: code || name.slice(0, 4).toUpperCase(),
      className,
      section: section || undefined,
      teacherId: teacher?.id,
      teacherName: teacher?.name,
      semester,
      createdAt: Date.now(),
    };
    db.subjects.push(created);

    // Also attach subject to assigned teacher if specified
    if (teacher) {
      teacher.assignedSubjects = Array.from(new Set([...(teacher.assignedSubjects || []), name]));
      const clsKey = section ? `${className}::${section}` : className;
      teacher.assignedClasses = Array.from(new Set([...(teacher.assignedClasses || []), clsKey]));
      db.users = db.users.map((u) =>
        u.role === 'teacher' && u.profileRefId === teacher.id
          ? {
              ...u,
              assignedSubjects: teacher.assignedSubjects,
              assignedClasses: teacher.assignedClasses,
            }
          : u
      );
    }

    appendAuditLog(db, user, {
      action: 'Subject Created',
      entityType: 'subject',
      entityId: created.id,
      targetLabel: `${created.name} (${created.className}${created.section ? ` - ${created.section}` : ''})`,
      previousValue: 'None',
      newValue: created.teacherName ? `Assigned to ${created.teacherName}` : 'Created',
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/subjects', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while saving subject.' });
    }
    res.json({ success: true, subjects: db.subjects, subject: created });
  } catch (err) {
    console.error('Error creating subject:', err);
    res.status(500).json({ success: false, error: 'Failed to add subject.' });
  }
});

app.put('/api/subjects/:id', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const target = (db.subjects || []).find((s: any) => s.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Subject not found.' });
    }

    const name = String(req.body?.name || target.name).trim();
    const code = String(req.body?.code || target.code).trim().toUpperCase();
    const className = String(req.body?.className || target.className).trim();
    const section = req.body?.section !== undefined ? String(req.body.section).trim().toUpperCase() : target.section || '';
    const teacherId = req.body?.teacherId !== undefined ? String(req.body.teacherId).trim() : target.teacherId || '';
    const semester =
      req.body?.semester !== undefined && String(req.body.semester).trim()
        ? normalizeSemesterLabel(String(req.body.semester).trim())
        : target.semester;

    const teacher = teacherId ? db.professors.find((p: any) => p.id === teacherId) : null;
    const prevName = target.name;

    target.name = name;
    target.code = code;
    target.className = className;
    target.section = section || undefined;
    target.teacherId = teacher?.id;
    target.teacherName = teacher?.name;
    target.semester = semester;

    if (teacher) {
      teacher.assignedSubjects = Array.from(new Set([...(teacher.assignedSubjects || []), name]));
      const clsKey = section ? `${className}::${section}` : className;
      teacher.assignedClasses = Array.from(new Set([...(teacher.assignedClasses || []), clsKey]));
      db.users = db.users.map((u) =>
        u.role === 'teacher' && u.profileRefId === teacher.id
          ? {
              ...u,
              assignedSubjects: teacher.assignedSubjects,
              assignedClasses: teacher.assignedClasses,
            }
          : u
      );
    }

    appendAuditLog(db, user, {
      action: 'Subject Updated',
      entityType: 'subject',
      entityId: id,
      targetLabel: `${name} (${code})`,
      previousValue: prevName,
      newValue: `${className}${section ? ` - ${section}` : ''}${teacher ? ` · ${teacher.name}` : ''}`,
    });
    if (!(await saveDbWithSnapshot(db, 'PUT /api/subjects/:id', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while updating subject.' });
    }
    res.json({ success: true, subjects: db.subjects, subject: target });
  } catch (err) {
    console.error('Error updating subject:', err);
    res.status(500).json({ success: false, error: 'Failed to update subject.' });
  }
});

app.delete('/api/subjects/:id', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const target = (db.subjects || []).find((s: any) => s.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Subject not found in database.' });
    }
    db.subjects = db.subjects.filter((s: any) => s.id !== id);
    appendAuditLog(db, user, {
      action: 'Subject Deleted',
      entityType: 'subject',
      entityId: id,
      targetLabel: `${target.name} (${target.code})`,
      previousValue: `${target.className}${target.section ? ` - ${target.section}` : ''}`,
      newValue: 'Deleted',
    });
    if (!(await saveDbWithSnapshot(db, 'DELETE /api/subjects/:id', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while deleting subject.' });
    }
    res.json({ success: true, subjects: db.subjects });
  } catch (err) {
    console.error('Error deleting subject:', err);
    res.status(500).json({ success: false, error: 'Failed to delete subject.' });
  }
});

// ---------------- PROFESSORS / TEACHERS MANAGEMENT (PROFESSOR OR HOD ONLY) ----------------

app.get('/api/professors', requireAuth, requireHodOrProfessor, (req: AuthenticatedRequest, res: Response) => {
  const db = req.authDb!;
  res.json({ success: true, professors: (db.professors || []).map(sanitizeProfessor) });
});

app.post('/api/professors', requireAuth, requireHodOrProfessor, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const db = req.authDb!;
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || req.body?.userId || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const teacherId = String(req.body?.teacherId || '').trim();
    const designation = String(req.body?.designation || 'Assistant Professor').trim();
    const department = String(req.body?.department || 'CSE').trim();
    const status: 'Active' | 'Inactive' = req.body?.status === 'Inactive' ? 'Inactive' : 'Active';
    const assignedClasses: string[] = Array.isArray(req.body?.assignedClasses)
      ? req.body.assignedClasses.map((x: any) => String(x).trim()).filter(Boolean)
      : [];
    const assignedSubjects: string[] = Array.isArray(req.body?.assignedSubjects)
      ? req.body.assignedSubjects.map((x: any) => String(x).trim()).filter(Boolean)
      : [];

    if (!name || !email || !email.includes('@') || !teacherId || !password || password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Teacher name, Faculty ID, official college email, and a password of at least 6 characters are required.',
      });
    }

    if (db.users.some((u) => u.email && u.email.toLowerCase() === email)) {
      return res.status(400).json({ success: false, error: 'A user with this email already exists.' });
    }
    if (
      db.professors.some((p: any) => (p.teacherId || '').toLowerCase() === teacherId.toLowerCase()) ||
      db.users.some((u) => u.role === 'teacher' && (u.teacherId || '').toLowerCase() === teacherId.toLowerCase())
    ) {
      return res.status(400).json({ success: false, error: `Faculty ID "${teacherId}" is already assigned.` });
    }

    const profRecord = {
      id: 'prof_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      name,
      userId: email,
      email,
      teacherId,
      designation,
      department,
      status,
      assignedClasses,
      assignedSubjects,
      createdAt: Date.now(),
    };
    db.professors.push(profRecord);

    db.users.push({
      id: 'usr_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      userId: email,
      email,
      name,
      role: 'teacher',
      passwordHash: hashPassword(password),
      profileRefId: profRecord.id,
      teacherId,
      designation,
      department,
      status,
      assignedClasses,
      assignedSubjects,
      createdAt: Date.now(),
    });

    appendAuditLog(db, actor, {
      action: actor.role === 'hod' ? 'Teacher Registered by HOD' : 'Teacher Registered by Professor',
      entityType: 'teacher',
      entityId: profRecord.id,
      targetLabel: `${name} (${teacherId})`,
      previousValue: 'None',
      newValue: `${designation} · ${status} · ${assignedClasses.length} classes`,
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/professors', req.authDbSnapshot))) {
      return res.status(500).json({
        success: false,
        error: `Teacher registration could not be persisted to the database. ${lastDbWriteError || ''}`.trim(),
      });
    }
    res.json({ success: true, professors: db.professors.map(sanitizeProfessor), professor: sanitizeProfessor(profRecord) });
  } catch (err) {
    console.error('Error saving professor:', err);
    res.status(500).json({ success: false, error: 'Failed to save teacher.' });
  }
});

app.put('/api/professors/:id', requireAuth, requireHodOrProfessor, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const { name, teacherId, designation, department, status, assignedClasses, assignedSubjects } = req.body;

    const target = db.professors.find((p: any) => p.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Teacher not found.' });
    }

    if (teacherId && String(teacherId).trim().toLowerCase() !== (target.teacherId || '').toLowerCase()) {
      const tid = String(teacherId).trim();
      if (db.professors.some((p: any) => p.id !== id && (p.teacherId || '').toLowerCase() === tid.toLowerCase())) {
        return res.status(400).json({ success: false, error: `Faculty ID "${tid}" is already in use.` });
      }
      target.teacherId = tid;
    }
    if (name && String(name).trim()) target.name = String(name).trim();
    if (designation !== undefined) target.designation = String(designation).trim();
    if (department !== undefined) target.department = String(department).trim();
    if (status === 'Active' || status === 'Inactive') target.status = status;
    if (Array.isArray(assignedClasses)) target.assignedClasses = assignedClasses.map((x: any) => String(x).trim()).filter(Boolean);
    if (Array.isArray(assignedSubjects)) target.assignedSubjects = assignedSubjects.map((x: any) => String(x).trim()).filter(Boolean);

    db.users = db.users.map((u) =>
      u.role === 'teacher' && u.profileRefId === id
        ? {
            ...u,
            name: target.name,
            teacherId: target.teacherId,
            designation: target.designation,
            department: target.department,
            status: target.status || 'Active',
            assignedClasses: target.assignedClasses || [],
            assignedSubjects: target.assignedSubjects || [],
          }
        : u
    );

    appendAuditLog(db, actor, {
      action: 'Teacher Updated',
      entityType: 'teacher',
      entityId: id,
      targetLabel: `${target.name} (${target.teacherId || target.email})`,
      previousValue: 'Updated details',
      newValue: `Status: ${target.status || 'Active'} | Classes: ${(target.assignedClasses || []).join(', ') || 'None'}`,
    });

    if (!(await saveDbWithSnapshot(db, 'PUT /api/professors/:id', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Failed to persist teacher update.' });
    }
    res.json({ success: true, professors: db.professors.map(sanitizeProfessor) });
  } catch (err) {
    console.error('Error updating professor:', err);
    res.status(500).json({ success: false, error: 'Failed to update teacher.' });
  }
});

app.delete('/api/professors/:id', requireAuth, requireHodOrProfessor, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    if (actor.profileRefId && actor.profileRefId === id) {
      return res.status(400).json({ success: false, error: 'You cannot delete your own active faculty account.' });
    }
    const target = db.professors.find((p: any) => p.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Teacher not found in database.' });
    }
    const removedUserIds = new Set(
      db.users.filter((u) => u.role === 'teacher' && u.profileRefId === id).map((u) => u.id)
    );
    db.professors = db.professors.filter((p: any) => p.id !== id);
    db.users = db.users.filter((u) => !(u.role === 'teacher' && u.profileRefId === id));
    db.assignments = (db.assignments || []).filter((a: any) => a.teacherId !== id);
    if (removedUserIds.size > 0) {
      db.passwordResets = (db.passwordResets || []).filter((pr: any) => !removedUserIds.has(pr.userId));
    }
    appendAuditLog(db, actor, {
      action: 'Teacher Removed',
      entityType: 'teacher',
      entityId: id,
      targetLabel: target.name,
      previousValue: target.email || target.userId,
      newValue: 'Removed',
    });
    if (!(await saveDbWithSnapshot(db, 'DELETE /api/professors/:id', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while deleting teacher.' });
    }
    res.json({ success: true, professors: db.professors.map(sanitizeProfessor) });
  } catch (err) {
    console.error('Error deleting professor:', err);
    res.status(500).json({ success: false, error: 'Failed to delete teacher.' });
  }
});

// ---------------- HOD SETTINGS (Academic Year & Configurable Branch Codes) ----------------

app.get('/api/hod/settings', requireAuth, requireRole('hod', 'teacher'), (req: AuthenticatedRequest, res: Response) => {
  const db = req.authDb!;
  res.json({ success: true, settings: db.settings });
});

app.put('/api/hod/settings', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const db = req.authDb!;
    const academicYear = String(req.body?.academicYear || db.settings.academicYear).trim();
    const defaultAdmissionYear = normalizeAdmissionYear2Digit(
      req.body?.defaultAdmissionYear || db.settings.defaultAdmissionYear,
      db.settings.defaultAdmissionYear
    );
    const attendanceThreshold = Math.min(95, Math.max(50, Number(req.body?.attendanceThreshold) || 75));
    const incomingCodes = req.body?.branchCodes;
    const cleanBranchCodes: Record<string, string> = {};

    if (incomingCodes && typeof incomingCodes === 'object') {
      Object.entries(incomingCodes).forEach(([k, v]) => {
        const key = String(k || '').trim().toUpperCase();
        const val = String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (key && val) {
          cleanBranchCodes[key] = val;
        }
      });
    }

    if (Object.keys(cleanBranchCodes).length === 0) {
      return res.status(400).json({ success: false, error: 'At least one valid Branch Code mapping is required.' });
    }

    const prevYear = db.settings.academicYear;
    db.settings = {
      academicYear,
      defaultAdmissionYear,
      branchCodes: cleanBranchCodes,
      attendanceThreshold,
    };

    appendAuditLog(db, actor, {
      action: 'Academic Settings Updated',
      entityType: 'settings',
      entityId: 'global_settings',
      targetLabel: `AY ${academicYear} · Admission Prefix ${defaultAdmissionYear}`,
      previousValue: `AY ${prevYear}`,
      newValue: `${Object.keys(cleanBranchCodes).length} Branch Codes · ${attendanceThreshold}% threshold`,
    });

    if (!(await saveDbWithSnapshot(db, 'PUT /api/hod/settings', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Failed to persist academic settings.' });
    }
    res.json({ success: true, settings: db.settings });
  } catch (err) {
    console.error('Error updating settings:', err);
    res.status(500).json({ success: false, error: 'Failed to save settings.' });
  }
});

// ---------------- HOD MAIL SERVER (SMTP) DIAGNOSTICS & TEST ----------------

app.get('/api/hod/mail-status', requireAuth, requireRole('hod'), async (_req: AuthenticatedRequest, res: Response) => {
  const cfg = getSmtpConfig();
  if (!cfg.configured) {
    return res.json({
      success: true,
      configured: false,
      verified: false,
      service: cfg.service || null,
      host: cfg.host || null,
      port: cfg.port,
      secure: cfg.secure,
      from: cfg.from,
      userMasked: null,
      error: 'SMTP environment variables (SMTP_HOST/SMTP_SERVICE, SMTP_USER, SMTP_PASS) are not set.',
    });
  }

  const userMasked = cfg.user
    ? cfg.user.replace(/^([^@]{1,2})[^@]*(@.*)$/, '$1***$2')
    : null;

  try {
    const transporter = createSmtpTransporter(cfg);
    await transporter.verify();
    return res.json({
      success: true,
      configured: true,
      verified: true,
      service: cfg.service || null,
      host: cfg.host || null,
      port: cfg.port,
      secure: cfg.secure,
      from: cfg.from,
      userMasked,
    });
  } catch (err: any) {
    return res.json({
      success: true,
      configured: true,
      verified: false,
      service: cfg.service || null,
      host: cfg.host || null,
      port: cfg.port,
      secure: cfg.secure,
      from: cfg.from,
      userMasked,
      error: classifySmtpError(err, cfg),
    });
  }
});

app.post('/api/hod/mail-test', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  const actor = req.authUser!;
  const to = String(req.body?.to || actor.email || '').trim();
  if (!to || !to.includes('@')) {
    return res.status(400).json({ success: false, error: 'Valid recipient email address is required.' });
  }

  const cfg = getSmtpConfig();
  if (!cfg.configured) {
    return res.status(400).json({
      success: false,
      error: 'SMTP is not configured. Set SMTP_HOST (or SMTP_SERVICE), SMTP_PORT, SMTP_USER, and SMTP_PASS in environment secrets.',
    });
  }

  const result = await sendEmailIfConfigured({
    to,
    subject: 'AITD Attendance Manager — Mail Server Test',
    text: `Hello ${actor.name},\n\nThis is a diagnostic test email confirming your AITD Attendance Manager SMTP configuration (${cfg.host || cfg.service}:${cfg.port}) is working properly.\n\nTimestamp: ${new Date().toISOString()}`,
  });

  if (!result.sentViaSmtp) {
    return res.status(502).json({
      success: false,
      error: result.error || 'Failed to send test email.',
    });
  }

  res.json({
    success: true,
    message: `Test email sent successfully to ${to}.`,
  });
});

// ---------------- HOD DATABASE PERSISTENCE DIAGNOSTICS & PROBE ----------------

app.get('/api/hod/db-diagnostics', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  const db = req.authDb!;
  if (IS_SUPABASE_MODE) {
    const supaHealth = await checkSupabaseConnection();
    const writable = supaHealth.connected && supaHealth.schemaReady;
    return res.json({
      success: true,
      writable,
      storageMode: STORAGE_MODE,
      supabaseConfigured: true,
      supabaseConnected: supaHealth.connected,
      schemaReady: supaHealth.schemaReady,
      latencyMs: supaHealth.latencyMs,
      ephemeralStorageWarning: false,
      error: supaHealth.error || lastDbWriteError || null,
      dataDir: 'supabase://postgresql',
      dbFile: supabaseEnvDiag.url || 'supabase://public',
      dirMode: 'RLS',
      fileMode: 'PGSQL',
      uid: typeof process.getuid === 'function' ? process.getuid() : null,
      gid: typeof process.getgid === 'function' ? process.getgid() : null,
      lastWriteAt: lastDbWriteAt,
      lastWriteBytes: lastDbWriteBytes,
      counts: {
        students: (db.students || []).length,
        users: (db.users || []).length,
        classes: (db.classes || []).length,
        subjects: (db.subjects || []).length,
        professors: (db.professors || []).length,
        attendanceSessions: (db.attendance || []).length,
      },
      recentErrors: dbErrorHistory,
    });
  }
  const dbCheck = checkDbWritable();
  res.json({
    success: true,
    writable: dbCheck.writable,
    storageMode: STORAGE_MODE,
    supabaseConfigured: false,
    missingEnvVars: supabaseEnvDiag.missingEnvVars,
    hasPublishableKeyOnly: supabaseEnvDiag.hasPublishableKeyOnly,
    ephemeralStorageWarning: Boolean(process.env.K_SERVICE && STORAGE_MODE === 'local-filesystem'),
    error: dbCheck.error || lastDbWriteError || null,
    dataDir: DATA_DIR,
    dbFile: DB_FILE,
    dirMode: getStatModeOctal(DATA_DIR) || null,
    fileMode: getStatModeOctal(DB_FILE) || null,
    uid: typeof process.getuid === 'function' ? process.getuid() : null,
    gid: typeof process.getgid === 'function' ? process.getgid() : null,
    lastWriteAt: lastDbWriteAt,
    lastWriteBytes: lastDbWriteBytes,
    counts: {
      students: (db.students || []).length,
      users: (db.users || []).length,
      classes: (db.classes || []).length,
      subjects: (db.subjects || []).length,
      professors: (db.professors || []).length,
      attendanceSessions: (db.attendance || []).length,
    },
    recentErrors: dbErrorHistory,
  });
});

app.post('/api/hod/db-verify', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  if (IS_SUPABASE_MODE) {
    const probe = await runSupabaseWriteProbe();
    if (!probe.success) {
      recordDbError('supabase:POST /api/hod/db-verify', new Error(probe.error || 'Supabase write probe failed.'), 'supabase://public');
      return res.status(500).json({
        success: false,
        error: probe.error || 'Supabase write verification probe failed.',
        recentErrors: dbErrorHistory,
      });
    }
    lastDbWriteError = null;
    lastDbWriteAt = probe.updatedAt || Date.now();
    return res.json({
      success: true,
      message: `Supabase PostgreSQL write-read probe succeeded (${probe.latencyMs}ms round-trip).`,
      lastWriteAt: lastDbWriteAt,
      lastWriteBytes: lastDbWriteBytes,
      latencyMs: probe.latencyMs,
    });
  }
  const db = req.authDb!;
  const ok = await saveDbWithSnapshot(db, 'POST /api/hod/db-verify', req.authDbSnapshot);
  if (!ok) {
    return res.status(500).json({
      success: false,
      error: lastDbWriteError || 'Database write verification probe failed.',
      recentErrors: dbErrorHistory,
    });
  }
  res.json({
    success: true,
    message: `Database write-read probe succeeded (${lastDbWriteBytes || 0} bytes synced to disk).`,
    lastWriteAt: lastDbWriteAt,
    lastWriteBytes: lastDbWriteBytes,
  });
});

// ---------------- TEACHING ASSIGNMENTS & SCHEDULE (HOD Manages, Teachers View) ----------------

app.get('/api/assignments', requireAuth, requireRole('hod', 'teacher'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  const list =
    user.role === 'hod'
      ? db.assignments || []
      : (db.assignments || []).filter(
          (a: any) =>
            a.teacherId === user.profileRefId ||
            (a.teacherEmail && a.teacherEmail.toLowerCase() === user.email.toLowerCase()) ||
            isTeacherAuthorizedForClass(user, a.className, a.section)
        );
  res.json({ success: true, assignments: list });
});

app.post('/api/hod/assignments', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const db = req.authDb!;
    const teacherId = String(req.body?.teacherId || '').trim();
    const className = String(req.body?.className || '').trim();
    const section = String(req.body?.section || '').trim().toUpperCase();
    const subject = String(req.body?.subject || '').trim();
    const period = String(req.body?.period || 'Period 1').trim();
    const time = String(req.body?.time || '09:00 AM - 09:50 AM').trim();
    const semester = String(req.body?.semester || '').trim();

    if (!teacherId || !className || !section || !subject) {
      return res.status(400).json({
        success: false,
        error: 'Teacher, Class, Section, and Subject are required.',
      });
    }

    const teacher = db.professors.find((p: any) => p.id === teacherId);
    if (!teacher) {
      return res.status(404).json({ success: false, error: 'Selected teacher not found.' });
    }

    const duplicate = (db.assignments || []).find(
      (a: any) =>
        a.teacherId === teacherId &&
        a.className.toLowerCase() === className.toLowerCase() &&
        a.section.toLowerCase() === section.toLowerCase() &&
        a.subject.toLowerCase() === subject.toLowerCase() &&
        (a.period || '').toLowerCase() === period.toLowerCase()
    );
    if (duplicate) {
      return res.status(400).json({
        success: false,
        error: 'This lecture schedule assignment already exists.',
      });
    }

    const created = {
      id: 'asg_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      teacherId: teacher.id,
      teacherName: teacher.name,
      teacherEmail: teacher.email || teacher.userId,
      facultyCode: teacher.teacherId,
      className,
      section,
      subject,
      period,
      time,
      semester: semester || undefined,
      createdAt: Date.now(),
    };

    db.assignments = db.assignments || [];
    db.assignments.unshift(created);

    // Automatically synchronize teacher's assignedClasses and assignedSubjects
    const clsKey = `${className}::${section}`;
    teacher.assignedClasses = Array.from(new Set([...(teacher.assignedClasses || []), clsKey]));
    teacher.assignedSubjects = Array.from(new Set([...(teacher.assignedSubjects || []), subject]));

    db.users = db.users.map((u) =>
      u.role === 'teacher' && u.profileRefId === teacher.id
        ? {
            ...u,
            assignedClasses: teacher.assignedClasses,
            assignedSubjects: teacher.assignedSubjects,
          }
        : u
    );

    // Ensure class exists
    const clsExists = db.classes.some(
      (c: any) =>
        c.name.trim().toLowerCase() === className.toLowerCase() &&
        c.section.trim().toLowerCase() === section.toLowerCase()
    );
    if (!clsExists) {
      db.classes.push({
        id: 'cls_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        name: className,
        section,
        department: teacher.department || className,
        createdAt: Date.now(),
      });
    }

    appendAuditLog(db, actor, {
      action: 'Teaching Assignment Created',
      entityType: 'assignment',
      entityId: created.id,
      targetLabel: `${teacher.name} → ${className} Sec ${section} (${subject})`,
      previousValue: 'Unassigned',
      newValue: `${period} · ${time}`,
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/hod/assignments', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while saving teaching assignment.' });
    }
    res.json({
      success: true,
      assignment: created,
      assignments: db.assignments,
      professors: db.professors.map(sanitizeProfessor),
    });
  } catch (err) {
    console.error('Error creating assignment:', err);
    res.status(500).json({ success: false, error: 'Failed to save assignment.' });
  }
});

app.delete('/api/hod/assignments/:id', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const target = (db.assignments || []).find((a: any) => a.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Teaching assignment not found in database.' });
    }
    db.assignments = (db.assignments || []).filter((a: any) => a.id !== id);
    appendAuditLog(db, actor, {
      action: 'Teaching Assignment Removed',
      entityType: 'assignment',
      entityId: id,
      targetLabel: `${target.teacherName} → ${target.className} Sec ${target.section} (${target.subject})`,
      previousValue: `${target.period} · ${target.time}`,
      newValue: 'Removed',
    });
    if (!(await saveDbWithSnapshot(db, 'DELETE /api/hod/assignments/:id', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while removing teaching assignment.' });
    }
    res.json({ success: true, assignments: db.assignments });
  } catch (err) {
    console.error('Error deleting assignment:', err);
    res.status(500).json({ success: false, error: 'Failed to remove assignment.' });
  }
});

// ---------------- STUDENT ATTENDANCE WARNING ALERT EMAIL ----------------

app.post('/api/alerts/send-student-warning', requireAuth, requireRole('teacher', 'hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actor = req.authUser!;
    const db = req.authDb!;
    const studentId = String(req.body?.studentId || '').trim();
    const collegeId = String(req.body?.collegeId || '').trim();
    const customMessage = String(req.body?.customMessage || '').trim();

    const student = db.students.find(
      (s: any) =>
        (studentId && s.id === studentId) ||
        (collegeId && (s.collegeId || '').toLowerCase() === collegeId.toLowerCase())
    );
    if (!student) {
      return res.status(404).json({ success: false, error: 'Student not found in global database.' });
    }

    if (!isTeacherAuthorizedForClass(actor, student.className, student.section)) {
      return res.status(403).json({
        success: false,
        error: 'You are not authorized to send alerts for students outside your assigned classes.',
      });
    }

    // Compute live attendance summary for the student
    let rawPresent = 0;
    let totalClasses = 0;
    const subjMap = new Map<string, { present: number; total: number }>();

    (db.attendance || []).forEach((sess: any) => {
      if (
        sess.className?.trim().toLowerCase() !== student.className?.trim().toLowerCase() ||
        (sess.section && sess.section.trim().toLowerCase() !== student.section?.trim().toLowerCase())
      ) {
        return;
      }
      const rec = (sess.records || []).find(
        (r: any) =>
          r.studentId === student.id ||
          (student.collegeId && r.collegeId === student.collegeId) ||
          r.rollNumber?.trim().toLowerCase() === student.rollNumber?.trim().toLowerCase()
      );
      if (rec) {
        totalClasses++;
        if (rec.status === 'Present') rawPresent++;
        const subj = sess.subject || 'General Lecture';
        const cur = subjMap.get(subj) || { present: 0, total: 0 };
        cur.total++;
        if (rec.status === 'Present') cur.present++;
        subjMap.set(subj, cur);
      }
    });

    const medDays = (db.medicalCertificates || [])
      .filter((m: any) => m.studentId === student.id && isApprovedMedicalRecord(m))
      .reduce((s: number, c: any) => s + Math.min(5, Math.max(1, Number(c.gapDays) || 0)), 0);
    const adjPresent = totalClasses > 0 ? Math.min(totalClasses, rawPresent + medDays) : 0;
    const pct = totalClasses > 0 ? Math.round((adjPresent / totalClasses) * 1000) / 10 : 0;

    const subjectSummary = Array.from(subjMap.entries())
      .map(([subj, st]) => `${subj}: ${st.total > 0 ? Math.round((st.present / st.total) * 1000) / 10 : 0}% (${st.present}/${st.total})`)
      .join(', ');

    const bodyText =
      customMessage ||
      `Dear ${student.name} (College ID: ${student.collegeId}, Roll No: ${student.rollNumber}),\n\n` +
        `This is an official attendance warning from ${actor.name} (${actor.email}) regarding your attendance in ${student.className} - Section ${student.section}.\n` +
        `Current Overall Attendance: ${pct}% (${adjPresent}/${totalClasses} lectures attended).\n` +
        (subjectSummary ? `Subject Breakdown: ${subjectSummary}.\n` : '') +
        `\nPlease ensure regular attendance to maintain the minimum required 75% institutional threshold.\n\nRegards,\n${actor.name}\nAITD — Ambedkar Institute of Technology for Divyangjan`;

    const studentUser = db.users.find(
      (u) => u.role === 'student' && (u.profileRefId === student.id || u.collegeId === student.collegeId)
    );
    const recipientEmail =
      student.email ||
      (studentUser?.email && !studentUser.email.endsWith('@student.aitd.local') ? studentUser.email : '');

    const smtpResult = recipientEmail
      ? await sendEmailIfConfigured({
          to: recipientEmail,
          replyTo: actor.email,
          subject: `Attendance Warning — ${student.name} (${student.collegeId})`,
          text: bodyText,
        })
      : { sentViaSmtp: false };

    const deliveryMethod: 'smtp' | 'system-dispatch' = smtpResult.sentViaSmtp ? 'smtp' : 'system-dispatch';

    const alertRecord = {
      id: 'alt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      studentId: student.id,
      collegeId: student.collegeId,
      studentName: student.name,
      studentEmail: recipientEmail || undefined,
      teacherId: actor.id,
      teacherName: actor.name,
      teacherEmail: actor.email,
      percentage: pct,
      subjectSummary: subjectSummary || 'Overall Attendance',
      message: bodyText,
      deliveryMethod,
      sentAt: Date.now(),
    };

    db.alertHistory = db.alertHistory || [];
    db.alertHistory.unshift(alertRecord);

    if (studentUser) {
      pushNotification(db, {
        recipientUserId: studentUser.id,
        recipientRole: 'student',
        title: `Attendance Warning from ${actor.name}`,
        message: `Your attendance is ${pct}% (${adjPresent}/${totalClasses}). ${customMessage || 'Please improve attendance to stay >=75%.'}`,
        type: 'warning',
      });
    }

    appendAuditLog(db, actor, {
      action: 'Attendance Warning Alert Sent',
      entityType: 'alert',
      entityId: alertRecord.id,
      targetLabel: `${student.name} (${student.collegeId}) · ${pct}%`,
      previousValue: recipientEmail || 'In-App Notification',
      newValue: deliveryMethod === 'smtp' ? `Email Sent to ${recipientEmail}` : 'Dispatched to Student Portal & Log',
    });

    if (!(await saveDbWithSnapshot(db, 'POST /api/alerts/send-student-warning', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while logging attendance alert.' });
    }
    res.json({
      success: true,
      alert: alertRecord,
      deliveryMethod,
      emailSentViaSmtp: smtpResult.sentViaSmtp,
      recipientEmail: recipientEmail || null,
    });
  } catch (err) {
    console.error('Send warning alert error:', err);
    res.status(500).json({ success: false, error: 'Failed to dispatch attendance warning.' });
  }
});

// ---------------- MEDICAL CERTIFICATES MANAGEMENT ----------------

app.get('/api/medical-certificates', requireAuth, requireRole('teacher', 'hod'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  const list =
    user.role === 'hod'
      ? db.medicalCertificates
      : db.medicalCertificates.filter((m: any) => isTeacherAuthorizedForClass(user, m.className, m.section));
  res.json({ success: true, medicalCertificates: list });
});

app.post('/api/medical-certificates', requireAuth, requireRole('teacher', 'hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const cert = req.body;
    if (!cert || !cert.studentId || !cert.className) {
      return res.status(400).json({ success: false, error: 'Invalid medical certificate record.' });
    }
    const gapDaysNum = Number(cert.gapDays);
    if (isNaN(gapDaysNum) || gapDaysNum < 1 || gapDaysNum > 5) {
      return res.status(400).json({ success: false, error: 'Medical increment gap days must be between 1 and 5.' });
    }
    if (cert.certificateImage && !isValidImageOrDocumentDataUrl(String(cert.certificateImage))) {
      return res.status(400).json({
        success: false,
        error: 'Invalid medical certificate image format. Upload a PNG, JPEG, WEBP, GIF, or PDF.',
      });
    }
    if (!isTeacherAuthorizedForClass(user, cert.className, cert.section)) {
      return res.status(403).json({ success: false, error: 'Unauthorized to approve increment for this class.' });
    }

    const now = new Date();
    const usedThisMonth = (db.medicalCertificates || []).some((m: any) => {
      if (m.status === 'Rejected') return false;
      const sameStd =
        m.studentId === cert.studentId ||
        (cert.rollNumber &&
          m.rollNumber?.trim().toLowerCase() === String(cert.rollNumber).trim().toLowerCase() &&
          m.className?.trim().toLowerCase() === String(cert.className).trim().toLowerCase());
      if (!sameStd) return false;
      const d = new Date(m.submittedAt || 0);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    });

    if (usedThisMonth) {
      return res.status(400).json({
        success: false,
        error: 'This student has already used the medical certificate attendance facility this month.',
      });
    }

    const matchedStudent = db.students.find((s: any) => s.id === String(cert.studentId).trim());
    if (!matchedStudent) {
      return res.status(404).json({ success: false, error: 'Selected student record was not found.' });
    }
    if (!isTeacherAuthorizedForClass(user, matchedStudent.className, matchedStudent.section)) {
      return res.status(403).json({ success: false, error: 'Unauthorized to approve increment for this student.' });
    }

    const nowTs = Date.now();
    const cleanGapDays = Math.min(5, Math.max(1, Math.round(gapDaysNum)));
    const enriched = {
      id: 'med_' + nowTs + '_' + Math.random().toString(36).substring(2, 7),
      studentId: matchedStudent.id,
      studentName: matchedStudent.name,
      rollNumber: matchedStudent.rollNumber,
      className: matchedStudent.className,
      section: matchedStudent.section,
      collegeId: matchedStudent.collegeId,
      gapDays: cleanGapDays,
      certificateImage: cert.certificateImage ? String(cert.certificateImage) : undefined,
      fileName: cert.fileName ? String(cert.fileName).trim() : undefined,
      fileSize: typeof cert.fileSize === 'number' ? cert.fileSize : undefined,
      remarks: cert.remarks ? String(cert.remarks).trim() : undefined,
      submittedAt: nowTs,
      submissionDate: new Date(nowTs).toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
      semester: normalizeSemesterLabel(cert.semester || matchedStudent.semester || 'Semester 1'),
      academicSession: String(cert.academicSession || db.settings?.academicYear || '2026-27').trim(),
      status: 'Approved',
      submittedByRole: user.role,
      approvedBy: user.name,
      reviewedById: user.id,
      reviewedByName: user.name,
      reviewedAt: nowTs,
    };
    db.medicalCertificates = db.medicalCertificates || [];
    db.medicalCertificates.unshift(enriched);

    appendAuditLog(db, user, {
      action: 'Medical Increment Applied',
      entityType: 'medical',
      entityId: enriched.id,
      targetLabel: `${enriched.studentName} (${enriched.rollNumber})`,
      previousValue: '0 Med Days',
      newValue: `+${enriched.gapDays} Med Days (Approved)`,
    });

    syncStudentLowAttendanceNotifications(db, [enriched.studentId]);

    if (!(await saveDbWithSnapshot(db, 'POST /api/medical-certificates', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while saving medical certificate.' });
    }
    res.json({ success: true, medicalCertificates: db.medicalCertificates });
  } catch (err) {
    console.error('Error saving medical certificate:', err);
    res.status(500).json({ success: false, error: 'Failed to save medical certificate.' });
  }
});

app.put('/api/medical-certificates/:id/review', requireAuth, requireRole('teacher', 'hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const decision = req.body?.status as 'Approved' | 'Rejected';
    const reviewNote = String(req.body?.reviewNote || '').trim();

    if (!['Approved', 'Rejected'].includes(decision)) {
      return res.status(400).json({ success: false, error: 'Decision must be Approved or Rejected.' });
    }

    const idx = (db.medicalCertificates || []).findIndex((m: any) => m.id === id);
    if (idx === -1) {
      return res.status(404).json({ success: false, error: 'Medical/leave request not found.' });
    }

    const record = db.medicalCertificates[idx];
    if (!isTeacherAuthorizedForClass(user, record.className, record.section)) {
      return res.status(403).json({
        success: false,
        error: 'You are not authorized to review medical requests for this class.',
      });
    }

    const prevStatus = record.status || 'Pending';
    record.status = decision;
    record.reviewedById = user.id;
    record.reviewedByName = user.name;
    record.reviewedAt = Date.now();
    record.reviewNote = reviewNote || undefined;
    if (decision === 'Approved') {
      record.approvedBy = user.name;
    }

    appendAuditLog(db, user, {
      action: `Medical/Leave Request ${decision}`,
      entityType: 'medical',
      entityId: record.id,
      targetLabel: `${record.studentName} (${record.collegeId || record.rollNumber})`,
      previousValue: prevStatus,
      newValue: `${decision} (${record.gapDays} day${record.gapDays === 1 ? '' : 's'})${reviewNote ? `: ${reviewNote}` : ''}`,
    });

    const studentUser = db.users.find(
      (u) => u.role === 'student' && (u.profileRefId === record.studentId || u.rollNumber === record.rollNumber)
    );
    if (studentUser) {
      pushNotification(db, {
        recipientUserId: studentUser.id,
        recipientRole: 'student',
        title: `Medical / Leave Request ${decision}`,
        message: `Your medical/leave request (${record.gapDays} day${record.gapDays === 1 ? '' : 's'}) was ${decision.toLowerCase()} by ${user.name}.${reviewNote ? ` Note: ${reviewNote}` : ''}`,
        type: decision === 'Approved' ? 'success' : 'warning',
      });
    }

    if (decision === 'Approved' || prevStatus === 'Approved') {
      syncStudentLowAttendanceNotifications(db, [record.studentId]);
    }

    if (!(await saveDbWithSnapshot(db, 'PUT /api/medical-certificates/:id/review', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while updating medical review.' });
    }
    res.json({ success: true, record, medicalCertificates: db.medicalCertificates });
  } catch (err) {
    console.error('Review medical request error:', err);
    res.status(500).json({ success: false, error: 'Failed to process medical/leave request.' });
  }
});

app.delete('/api/medical-certificates', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    db.medicalCertificates = [];
    appendAuditLog(db, user, {
      action: 'Increment History Cleared',
      entityType: 'medical',
      entityId: 'all',
      targetLabel: 'All Medical Certificates',
      previousValue: 'Stored Records',
      newValue: 'Cleared',
    });
    if (!(await saveDbWithSnapshot(db, 'DELETE /api/medical-certificates', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while clearing medical certificates.' });
    }
    res.json({ success: true, medicalCertificates: [] });
  } catch (err) {
    console.error('Error clearing medical certificates:', err);
    res.status(500).json({ success: false, error: 'Failed to clear medical certificates.' });
  }
});

app.delete('/api/medical-certificates/:id', requireAuth, requireRole('teacher', 'hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    const { id } = req.params;
    const target = (db.medicalCertificates || []).find((m: any) => m.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Medical certificate record not found in database.' });
    }
    if (!isTeacherAuthorizedForClass(user, target.className, target.section)) {
      return res.status(403).json({ success: false, error: 'Unauthorized to delete this certificate.' });
    }
    db.medicalCertificates = db.medicalCertificates.filter((m: any) => m.id !== id);
    if (target.studentId) {
      syncStudentLowAttendanceNotifications(db, [target.studentId]);
    }
    appendAuditLog(db, user, {
      action: 'Medical Record Removed',
      entityType: 'medical',
      entityId: id,
      targetLabel: `${target.studentName} (${target.rollNumber})`,
      previousValue: `${target.status || 'Approved'} (+${target.gapDays} days)`,
      newValue: 'Deleted',
    });
    if (!(await saveDbWithSnapshot(db, 'DELETE /api/medical-certificates/:id', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while deleting medical certificate.' });
    }
    res.json({ success: true, medicalCertificates: db.medicalCertificates });
  } catch (err) {
    console.error('Error deleting medical certificate:', err);
    res.status(500).json({ success: false, error: 'Failed to delete medical certificate.' });
  }
});

// ---------------- HOD ANALYTICS & AUDIT LOGS ----------------

app.get('/api/hod/audit-logs', requireAuth, requireRole('hod'), (req: AuthenticatedRequest, res: Response) => {
  const db = req.authDb!;
  res.json({ success: true, auditLogs: db.auditLogs || [] });
});

app.get('/api/hod/analytics', requireAuth, requireRole('hod'), (req: AuthenticatedRequest, res: Response) => {
  const db = req.authDb!;
  const students = db.students || [];
  const teachers = db.professors || [];
  const classes = db.classes || [];
  const subjects = db.subjects || [];
  const attendance = db.attendance || [];
  const certs = (db.medicalCertificates || []).filter(isApprovedMedicalRecord);

  // Overall Attendance & Student Risk Breakdown (>=75% Safe, 73%-<75% Warning, <73% Critical)
  let totalStudentSlots = 0;
  let totalPresentSlots = 0;
  let below75Count = 0;
  let warningCount = 0;
  let criticalCount = 0;

  students.forEach((std: any) => {
    let rawP = 0;
    let abs = 0;
    attendance.forEach((sess: any) => {
      const rec = (sess.records || []).find(
        (r: any) => r.studentId === std.id || r.rollNumber === std.rollNumber
      );
      if (rec) {
        if (rec.status === 'Present') rawP++;
        else abs++;
      }
    });
    const total = rawP + abs;
    if (total > 0) {
      const medDays = certs
        .filter((c: any) => c.studentId === std.id || c.rollNumber === std.rollNumber)
        .reduce((s: number, c: any) => s + Math.min(5, Math.max(1, Number(c.gapDays) || 0)), 0);
      const adjP = Math.min(total, rawP + medDays);
      const pct = (adjP / total) * 100;
      totalStudentSlots += total;
      totalPresentSlots += adjP;
      if (pct < 73) {
        criticalCount++;
        below75Count++;
      } else if (pct < 75) {
        warningCount++;
        below75Count++;
      }
    }
  });

  const overallAttendance =
    totalStudentSlots > 0 ? Math.round((totalPresentSlots / totalStudentSlots) * 1000) / 10 : 0;

  res.json({
    success: true,
    analytics: {
      totalStudents: students.length,
      totalTeachers: teachers.length,
      totalClasses: classes.length,
      totalSubjects: subjects.length,
      totalSessions: attendance.length,
      overallAttendance,
      below75Count,
      warningCount,
      criticalCount,
      below73Count: criticalCount,
    },
  });
});

// ---------------- NOTIFICATIONS & OWN PROFILE ----------------

app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  const list = db.notifications.filter(
    (n: any) => n.recipientUserId === user.id || n.recipientRole === user.role || n.recipientRole === 'all'
  );
  res.json({ success: true, notifications: list });
});

app.put('/api/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  const { id } = req.params;
  db.notifications = db.notifications.map((n: any) => {
    if (n.id === id && (n.recipientUserId === user.id || n.recipientRole === user.role || n.recipientRole === 'all')) {
      return { ...n, read: true };
    }
    return n;
  });
  if (!(await saveDbWithSnapshot(db, 'PUT /api/notifications/:id/read', req.authDbSnapshot))) {
    return res.status(500).json({ success: false, error: 'Database write failed while updating notification.' });
  }
  res.json({ success: true });
});

app.put('/api/notifications/read-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  db.notifications = db.notifications.map((n: any) => {
    if (n.recipientUserId === user.id || n.recipientRole === user.role || n.recipientRole === 'all') {
      return { ...n, read: true };
    }
    return n;
  });
  if (!(await saveDbWithSnapshot(db, 'PUT /api/notifications/read-all', req.authDbSnapshot))) {
    return res.status(500).json({ success: false, error: 'Database write failed while updating notifications.' });
  }
  res.json({ success: true });
});

app.put('/api/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  const db = req.authDb!;
  if (user.id === 'usr_hod_env') {
    return res.status(400).json({
      success: false,
      error: 'This HOD account is managed by server environment variables and cannot be modified in the database.',
    });
  }
  const idx = db.users.findIndex((u) => u.id === user.id);
  if (idx === -1) {
    return res.status(404).json({ success: false, error: 'Profile not found.' });
  }

  // Strictly protect HOD-controlled academic fields for students
  if (user.role === 'student') {
    const forbiddenFields = ['name', 'collegeId', 'branch', 'semester', 'className', 'section', 'rollNumber', 'course', 'status'];
    const attemptedChange = forbiddenFields.some((field) => {
      if (req.body?.[field] === undefined) return false;
      const incoming = String(req.body[field]).trim();
      const existing = String((user as any)[field] || '').trim();
      return incoming !== existing;
    });
    if (attemptedChange) {
      return res.status(403).json({
        success: false,
        error: 'Academic profile details (Name, College ID, Branch, Semester, Class, Section, Roll Number) are HOD-controlled and read-only.',
      });
    }

    if (req.body?.email !== undefined) {
      const nextEmail = String(req.body.email).trim().toLowerCase();
      if (nextEmail && !nextEmail.includes('@')) {
        return res.status(400).json({ success: false, error: 'Please enter a valid recovery email address.' });
      }
      if (
        nextEmail &&
        db.users.some((u) => u.id !== user.id && u.email && u.email.toLowerCase() === nextEmail)
      ) {
        return res.status(400).json({ success: false, error: 'This email address is already registered to another account.' });
      }
      if (nextEmail) {
        db.users[idx].email = nextEmail;
        db.students = db.students.map((s: any) =>
          s.id === user.profileRefId ? { ...s, email: nextEmail } : s
        );
      }
    }

    if (!(await saveDbWithSnapshot(db, 'PUT /api/profile:student', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Failed to save profile changes.' });
    }
    return res.json({ success: true, user: sanitizeUser(db.users[idx]) });
  }

  if (user.role !== 'hod') {
    const body = req.body || {};
    const attemptedRoleChange =
      body.role !== undefined && String(body.role).trim().toLowerCase() !== String(user.role).toLowerCase();
    const attemptedDesignationChange =
      body.designation !== undefined &&
      String(body.designation).trim() !== String(user.designation || '').trim();
    const privilegedKeys = ['assignedClasses', 'assignedSubjects', 'teacherId', 'employeeId', 'status', 'profileRefId', 'userId'];
    const attemptedPrivilegeField = privilegedKeys.some((k) => body[k] !== undefined);

    if (attemptedRoleChange || attemptedDesignationChange || attemptedPrivilegeField) {
      return res.status(403).json({
        success: false,
        error: 'Only the HOD can modify faculty designation, role, or privileges.',
      });
    }
  }

  const name = req.body?.name !== undefined ? String(req.body.name).trim() : user.name;
  if (!name) {
    return res.status(400).json({ success: false, error: 'Full name cannot be empty.' });
  }
  db.users[idx].name = name;

  let refreshedToken: string | undefined;

  if (user.role === 'hod') {
    if (req.body?.designation !== undefined) {
      const cleanDesignation = String(req.body.designation).trim();
      if (!cleanDesignation) {
        return res.status(400).json({ success: false, error: 'Designation cannot be empty.' });
      }
      db.users[idx].designation = cleanDesignation;
    }
    if (req.body?.department !== undefined) {
      const cleanDepartment = String(req.body.department).trim();
      if (!cleanDepartment) {
        return res.status(400).json({ success: false, error: 'Department cannot be empty.' });
      }
      db.users[idx].department = cleanDepartment;
    }
    if (req.body?.mobileNumber !== undefined) {
      const mobileCheck = validateMobileNumberInput(req.body.mobileNumber);
      if (!mobileCheck.valid) {
        return res.status(400).json({ success: false, error: 'Please enter a valid Mobile Number (10 to 15 digits).' });
      }
      db.users[idx].mobileNumber = mobileCheck.value;
    }
    if (req.body?.employeeId !== undefined) {
      const empIdCheck = validateEmployeeIdInput(req.body.employeeId);
      if (!empIdCheck.valid) {
        return res.status(400).json({
          success: false,
          error: 'Employee ID must be 2–40 characters (letters, numbers, -, _, / only).',
        });
      }
      const empLower = empIdCheck.value.toLowerCase();
      const dupEmp =
        db.users.some(
          (u) =>
            u.id !== user.id &&
            ((u.employeeId && u.employeeId.toLowerCase() === empLower) ||
              (u.teacherId && u.teacherId.toLowerCase() === empLower))
        ) ||
        (db.professors || []).some((p: any) => p.teacherId && p.teacherId.toLowerCase() === empLower);
      if (dupEmp) {
        return res.status(409).json({
          success: false,
          error: `Employee ID "${empIdCheck.value}" is already registered to another account.`,
        });
      }
      db.users[idx].employeeId = empIdCheck.value;
    }
    if (req.body?.email !== undefined) {
      const nextEmail = String(req.body.email).trim().toLowerCase();
      if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        return res.status(400).json({ success: false, error: 'Please enter a valid college email address.' });
      }
      if (db.users.some((u) => u.id !== user.id && u.email && u.email.toLowerCase() === nextEmail)) {
        return res.status(400).json({ success: false, error: 'This email address is already registered to another account.' });
      }
      db.users[idx].email = nextEmail;
      db.users[idx].userId = nextEmail;
    }
    if (req.body?.newPassword !== undefined && String(req.body.newPassword).length > 0) {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body.newPassword);
      if (!currentPassword || !verifyPassword(currentPassword, db.users[idx].passwordHash)) {
        return res.status(401).json({ success: false, error: 'Current password is incorrect.' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ success: false, error: 'New password must be at least 6 characters long.' });
      }
      db.users[idx].passwordHash = hashPassword(newPassword);
      db.users[idx].tokenValidAfter = Date.now();
    }
    refreshedToken = createSessionToken({
      uid: db.users[idx].id,
      role: db.users[idx].role,
      email: db.users[idx].email,
    });
    setSessionCookie(req, res, refreshedToken);
    appendAuditLog(db, db.users[idx], {
      action: 'HOD Account Updated',
      entityType: 'teacher',
      entityId: db.users[idx].id,
      targetLabel: `${db.users[idx].name} (${db.users[idx].email})`,
      previousValue: `${user.name} (${user.email})`,
      newValue: `${db.users[idx].name} (${db.users[idx].email}) · ${db.users[idx].department || ''}`,
    });
  }

  if (user.role === 'teacher') {
    if (req.body?.department !== undefined) db.users[idx].department = String(req.body.department).trim();
    db.professors = db.professors.map((p: any) =>
      p.id === user.profileRefId
        ? {
            ...p,
            name,
            department: db.users[idx].department,
          }
        : p
    );
  }

  if (!(await saveDbWithSnapshot(db, 'PUT /api/profile', req.authDbSnapshot))) {
    return res.status(500).json({ success: false, error: 'Failed to save profile changes.' });
  }
  res.json({
    success: true,
    user: sanitizeUser(db.users[idx]),
    ...(refreshedToken ? { token: refreshedToken } : {}),
  });
});

app.delete('/api/hod/account', requireAuth, requireRole('hod'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const db = req.authDb!;
    if (user.id === 'usr_hod_env') {
      return res.status(400).json({
        success: false,
        error: 'Environment-configured HOD account cannot be deleted from the database.',
      });
    }
    const idx = db.users.findIndex((u) => u.id === user.id && u.role === 'hod');
    if (idx === -1) {
      return res.status(404).json({ success: false, error: 'HOD account not found in database.' });
    }
    const targetHod = db.users[idx];
    const currentPassword = req.body?.currentPassword !== undefined ? String(req.body.currentPassword) : undefined;
    if (currentPassword !== undefined) {
      if (!verifyPassword(currentPassword, targetHod.passwordHash)) {
        return res.status(401).json({ success: false, error: 'Current password verification failed.' });
      }
    } else if (req.body?.confirm !== true) {
      return res.status(400).json({
        success: false,
        error: 'Explicit confirmation is required to delete the HOD account.',
      });
    }

    db.users = db.users.filter((u) => u.id !== targetHod.id);
    db.passwordResets = (db.passwordResets || []).filter(
      (pr: any) =>
        pr.userId !== targetHod.id &&
        String(pr.email || '').toLowerCase() !== String(targetHod.email || '').toLowerCase()
    );
    appendAuditLog(db, targetHod, {
      action: 'HOD Account Deleted',
      entityType: 'teacher',
      entityId: targetHod.id,
      targetLabel: `${targetHod.name} (${targetHod.email})`,
      previousValue: 'Active HOD Account',
      newValue: 'Deleted',
    });

    if (!(await saveDbWithSnapshot(db, 'DELETE /api/hod/account', req.authDbSnapshot))) {
      return res.status(500).json({ success: false, error: 'Database write failed while deleting HOD account.' });
    }

    const token = extractToken(req);
    if (token) {
      const parsed = verifySessionToken(token);
      await revokeSessionTokenAsync(token, parsed?.exp);
    }
    clearSessionCookie(req, res);

    res.json({
      success: true,
      message: 'HOD account deleted permanently from database.',
    });
  } catch (err: any) {
    console.error('Error deleting HOD account:', err);
    res.status(500).json({ success: false, error: 'Failed to delete HOD account.' });
  }
});

// ---------------- VITE MIDDLEWARE & SERVER START ----------------

async function startServer() {
  if (IS_SUPABASE_MODE) {
    if (!String(process.env.SESSION_SECRET || '').trim()) {
      SESSION_SECRET = await resolveSupabaseSessionSecret(SESSION_SECRET);
    }
    const supaStatus = await checkSupabaseConnection();
    if (!supaStatus.connected || !supaStatus.schemaReady) {
      console.warn('[SUPABASE_STARTUP_CHECK]', supaStatus.error || 'Supabase not ready');
    } else {
      console.log(`Supabase PostgreSQL connected & schema verified (${supaStatus.latencyMs}ms).`);
    }
  } else {
    ensureDatabase();
    readDb(); // Run startup schema & Global Student Database College ID migration
    const dbCheck = checkDbWritable();
    if (!dbCheck.writable) {
      console.error('WARNING: Database path is not writable:', dbCheck.error);
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AITD Attendance Server running on http://0.0.0.0:${PORT}`);
    console.log(
      IS_SUPABASE_MODE
        ? `Database backend: Supabase PostgreSQL (mode: ${STORAGE_MODE}, url: ${supabaseEnvDiag.url})`
        : `Database file: ${DB_FILE} (mode: ${STORAGE_MODE})`
    );
    if (!IS_SUPABASE_MODE && process.env.K_SERVICE && STORAGE_MODE === 'local-filesystem') {
      console.warn(
        '[PERSISTENCE_WARNING] Running on Cloud Run without Supabase PostgreSQL credentials. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for durable Cloud Run persistence.'
      );
    }
  });
}

startServer();
