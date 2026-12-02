import { UserRole } from '../types';

export interface OtpResetSessionRecord {
  key: string;
  role: UserRole;
  identifier: string;
  otpHash: string;
  salt: string;
  attempts: number;
  maxAttempts: number;
  createdAt: number;
  expiresAt: number;
  verified: boolean;
  resetToken: string | null;
  consumed: boolean;
}

export interface OtpSessionSnapshot {
  exists: boolean;
  role?: UserRole;
  identifier?: string;
  attempts?: number;
  maxAttempts?: number;
  expiresAt?: number;
  expired?: boolean;
  verified?: boolean;
  consumed?: boolean;
}

const DEFAULT_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_MAX_OTP_ATTEMPTS = 5;

// Temporary in-memory OTP store (keyed by `${role}:${normalizedIdentifier}`)
const inMemoryOtpStore = new Map<string, OtpResetSessionRecord>();

function normalizeIdentifier(identifier: string): string {
  return String(identifier || '').trim().toLowerCase();
}

function makeOtpSessionKey(role: UserRole, identifier: string): string {
  return `${role}:${normalizeIdentifier(identifier)}`;
}

/**
 * Generates a cryptographically uniform 6-digit OTP (range: 100000 - 999999)
 * using Web Crypto API with rejection sampling to avoid modulo bias.
 */
export function generateSecureOtp(digits = 6): string {
  const length = Math.max(4, Math.min(8, Math.floor(digits)));
  const min = Math.pow(10, length - 1);
  const max = Math.pow(10, length) - 1;
  const range = max - min + 1;

  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const maxUnbiased = Math.floor(0x100000000 / range) * range;
    const buf = new Uint32Array(1);
    while (true) {
      cryptoObj.getRandomValues(buf);
      if (buf[0] < maxUnbiased) {
        return String(min + (buf[0] % range));
      }
    }
  }

  // Fallback only if Web Crypto is unavailable in an isolated test environment
  const fallback = min + Math.floor(Math.random() * range);
  return String(fallback);
}

/**
 * Generates a cryptographically random hex token using Web Crypto.
 */
export function generateSecureToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Hashes an OTP with a per-session random salt using SHA-256 (Web Crypto SubtleCrypto).
 */
export async function hashOtpWithSalt(otp: string, salt: string): Promise<string> {
  const payload = `${salt}:${otp}`;
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj?.subtle && typeof TextEncoder !== 'undefined') {
    const encoded = new TextEncoder().encode(payload);
    const digest = await cryptoObj.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Deterministic lightweight fallback hash if SubtleCrypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Constant-time string comparison to reduce timing side channels during OTP/token checks.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const codeA = i < a.length ? a.charCodeAt(i) : 0;
    const codeB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

/**
 * Issues and stores a temporary salted-hashed 6-digit OTP in in-memory storage.
 * Suitable for unit testing and pre-update verification checks.
 */
export async function createOtpResetSession(
  role: UserRole,
  identifier: string,
  ttlMs = DEFAULT_OTP_TTL_MS
): Promise<{ success: boolean; otp?: string; expiresAt?: number; error?: string }> {
  const cleanId = normalizeIdentifier(identifier);
  if (!cleanId) {
    return { success: false, error: 'Identifier is required to generate an OTP.' };
  }

  const otp = generateSecureOtp(6);
  const salt = generateSecureToken(16);
  const otpHash = await hashOtpWithSalt(otp, salt);
  const now = Date.now();
  const expiresAt = now + Math.max(1, ttlMs);
  const key = makeOtpSessionKey(role, cleanId);

  inMemoryOtpStore.set(key, {
    key,
    role,
    identifier: cleanId,
    otpHash,
    salt,
    attempts: 0,
    maxAttempts: DEFAULT_MAX_OTP_ATTEMPTS,
    createdAt: now,
    expiresAt,
    verified: false,
    resetToken: null,
    consumed: false,
  });

  return { success: true, otp, expiresAt };
}

/**
 * Verifies a 6-digit OTP against the temporary in-memory store.
 * Enforces expiry, attempt limits, and single-use resetToken issuance.
 */
export async function verifyOtpResetSession(
  role: UserRole,
  identifier: string,
  otp: string
): Promise<{ success: boolean; resetToken?: string; remainingAttempts?: number; error?: string }> {
  const cleanId = normalizeIdentifier(identifier);
  const cleanOtp = String(otp || '').replace(/\D/g, '');
  if (!cleanId || !/^\d{6}$/.test(cleanOtp)) {
    return { success: false, error: 'A valid identifier and 6-digit numeric OTP are required.' };
  }

  const key = makeOtpSessionKey(role, cleanId);
  const record = inMemoryOtpStore.get(key);
  if (!record || record.consumed) {
    return { success: false, error: 'No active password reset OTP session found. Request a new code.' };
  }

  if (Date.now() > record.expiresAt) {
    inMemoryOtpStore.delete(key);
    return { success: false, error: 'Verification code has expired. Please request a new 6-digit code.' };
  }

  if (record.attempts >= record.maxAttempts) {
    inMemoryOtpStore.delete(key);
    return { success: false, error: 'Too many invalid attempts. Please request a new 6-digit code.' };
  }

  const candidateHash = await hashOtpWithSalt(cleanOtp, record.salt);
  if (!constantTimeEqual(candidateHash, record.otpHash)) {
    record.attempts += 1;
    const remaining = Math.max(0, record.maxAttempts - record.attempts);
    if (remaining === 0) {
      inMemoryOtpStore.delete(key);
      return {
        success: false,
        remainingAttempts: 0,
        error: 'Maximum OTP attempts exceeded. Please request a new verification code.',
      };
    }
    return {
      success: false,
      remainingAttempts: remaining,
      error: `Invalid 6-digit verification code. ${remaining} attempt(s) remaining.`,
    };
  }

  const resetToken = generateSecureToken(24);
  record.verified = true;
  record.resetToken = resetToken;
  return { success: true, resetToken };
}

/**
 * Checks whether a password update is authorized by a verified OTP session
 * and marks the resetToken consumed (single-use) before allowing password update.
 */
export function authorizePasswordUpdateWithResetToken(
  role: UserRole,
  identifier: string,
  resetToken: string
): { authorized: boolean; error?: string } {
  const cleanId = normalizeIdentifier(identifier);
  const token = String(resetToken || '').trim();
  if (!cleanId || !token) {
    return { authorized: false, error: 'Verified OTP reset token is required.' };
  }

  const key = makeOtpSessionKey(role, cleanId);
  const record = inMemoryOtpStore.get(key);
  if (!record) {
    return { authorized: false, error: 'Reset session not found or already completed.' };
  }
  if (Date.now() > record.expiresAt) {
    inMemoryOtpStore.delete(key);
    return { authorized: false, error: 'Reset session expired. Request a new 6-digit OTP.' };
  }
  if (!record.verified || !record.resetToken || record.consumed) {
    return { authorized: false, error: 'OTP verification has not been completed or was already used.' };
  }
  if (!constantTimeEqual(token, record.resetToken)) {
    return { authorized: false, error: 'Invalid reset authorization token.' };
  }

  record.consumed = true;
  inMemoryOtpStore.delete(key);
  return { authorized: true };
}

export function getOtpSessionSnapshot(role: UserRole, identifier: string): OtpSessionSnapshot {
  const key = makeOtpSessionKey(role, identifier);
  const record = inMemoryOtpStore.get(key);
  if (!record) {
    return { exists: false };
  }
  return {
    exists: true,
    role: record.role,
    identifier: record.identifier,
    attempts: record.attempts,
    maxAttempts: record.maxAttempts,
    expiresAt: record.expiresAt,
    expired: Date.now() > record.expiresAt,
    verified: record.verified,
    consumed: record.consumed,
  };
}

export function clearOtpResetSessions(): void {
  inMemoryOtpStore.clear();
}

// ---------------- DATABASE-BACKED PASSWORD RESET FLOW ----------------

async function authPostJson(url: string, body: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  const startedAt = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(body),
    });
    const rawText = await res.text();
    let data: any = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = { success: false, error: `Unexpected server response (${res.status}).` };
    }
    const sanitizedBody = { ...body };
    if ('newPassword' in sanitizedBody) sanitizedBody.newPassword = '[REDACTED]';
    if ('confirmPassword' in sanitizedBody) sanitizedBody.confirmPassword = '[REDACTED]';
    if ('resetToken' in sanitizedBody) sanitizedBody.resetToken = '[REDACTED]';
    if ('token' in sanitizedBody) sanitizedBody.token = '[REDACTED]';

    if (!res.ok || !data?.success) {
      console.error(`[Auth Reset Write Error] POST ${url} -> ${res.status}`, {
        payload: sanitizedBody,
        durationMs: Date.now() - startedAt,
        error: data?.error,
      });
    } else {
      console.info(`[Auth Reset Write OK] POST ${url} -> ${res.status}`, {
        payload: sanitizedBody,
        durationMs: Date.now() - startedAt,
      });
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    console.error(`[Auth Reset Network Error] POST ${url}`, err);
    throw err;
  }
}

export async function requestDatabasePasswordResetOtp(params: {
  identifier?: string;
  email?: string;
  role: UserRole;
}): Promise<{
  success: boolean;
  smtpConfigured?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const { ok, data } = await authPostJson('/api/auth/forgot-password/request', {
      identifier: params.identifier,
      email: params.email,
      role: params.role,
    });
    if (!ok || !data.success) {
      return { success: false, error: data.error || 'Failed to send 6-digit verification code.' };
    }
    return data;
  } catch {
    return { success: false, error: 'Network error requesting password reset.' };
  }
}

export async function verifyDatabasePasswordResetOtp(params: {
  identifier?: string;
  email?: string;
  role: UserRole;
  otp: string;
}): Promise<{ success: boolean; resetToken?: string; message?: string; error?: string }> {
  const cleanOtp = String(params.otp || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(cleanOtp)) {
    return { success: false, error: 'Please enter a valid 6-digit numeric OTP.' };
  }

  try {
    const { ok, data } = await authPostJson('/api/auth/forgot-password/verify', {
      identifier: params.identifier,
      email: params.email,
      role: params.role,
      otp: cleanOtp,
    });
    if (!ok || !data.success) {
      return { success: false, error: data.error || 'OTP verification failed.' };
    }
    return data;
  } catch {
    return { success: false, error: 'Network error verifying OTP code.' };
  }
}

export async function updatePasswordAfterOtpVerification(params: {
  identifier?: string;
  email?: string;
  role: UserRole;
  resetToken: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ success: boolean; message?: string; error?: string }> {
  if (!params.resetToken?.trim()) {
    return { success: false, error: 'Verified OTP reset token is missing.' };
  }
  if (!params.newPassword || params.newPassword.length < 6) {
    return { success: false, error: 'New password must be at least 6 characters.' };
  }
  if (params.newPassword !== params.confirmPassword) {
    return { success: false, error: 'New password and confirm password do not match.' };
  }

  try {
    const { ok, data } = await authPostJson('/api/auth/forgot-password/reset', {
      identifier: params.identifier,
      email: params.email,
      role: params.role,
      resetToken: params.resetToken,
      newPassword: params.newPassword,
      confirmPassword: params.confirmPassword,
    });
    if (!ok || !data.success) {
      return { success: false, error: data.error || 'Failed to update password.' };
    }
    return data;
  } catch {
    return { success: false, error: 'Network error updating password.' };
  }
}

export async function requestStudentPasswordResetLink(params: {
  email?: string;
  collegeId?: string;
  rollNumber?: string;
  name?: string;
}): Promise<{
  success: boolean;
  smtpConfigured?: boolean;
  maskedEmail?: string;
  message?: string;
  error?: string;
}> {
  try {
    const { ok, data } = await authPostJson('/api/auth/student/forgot-password-link', {
      email: params.email?.trim() || undefined,
      collegeId: params.collegeId?.trim() || undefined,
      rollNumber: params.rollNumber?.trim() || undefined,
      name: params.name?.trim() || undefined,
    });
    if (!ok || !data.success) {
      return { success: false, error: data.error || 'Failed to send password reset link.' };
    }
    return data;
  } catch {
    return { success: false, error: 'Network error sending password reset link.' };
  }
}

export async function validateStudentResetLinkToken(token: string): Promise<{
  success: boolean;
  collegeId?: string;
  studentName?: string;
  error?: string;
}> {
  try {
    const { ok, data } = await authPostJson('/api/auth/student/reset-link/validate', {
      token: token.trim(),
    });
    if (!ok || !data.success) {
      return { success: false, error: data.error || 'This password reset link is invalid or has expired.' };
    }
    return data;
  } catch {
    return { success: false, error: 'Network error validating reset link.' };
  }
}

export async function completeStudentPasswordResetByLink(params: {
  token: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{
  success: boolean;
  collegeId?: string;
  message?: string;
  error?: string;
}> {
  if (!params.token?.trim()) {
    return { success: false, error: 'Password reset token is missing.' };
  }
  if (!params.newPassword || params.newPassword.length < 6) {
    return { success: false, error: 'New password must be at least 6 characters.' };
  }
  if (params.newPassword !== params.confirmPassword) {
    return { success: false, error: 'New password and confirm password do not match.' };
  }

  try {
    const { ok, data } = await authPostJson('/api/auth/student/reset-link/complete', {
      token: params.token.trim(),
      newPassword: params.newPassword,
      confirmPassword: params.confirmPassword,
    });
    if (!ok || !data.success) {
      return { success: false, error: data.error || 'Failed to reset student password.' };
    }
    return data;
  } catch {
    return { success: false, error: 'Network error updating student password.' };
  }
}

/**
 * Self-contained verification helper for testing the 6-digit OTP generation,
 * wrong-code rejection, verification, reset-token gate, and replay protection.
 */
export async function runLocalOtpFlowVerificationTest(
  role: UserRole = 'student',
  identifier = '26-CS-024'
): Promise<{ passed: boolean; generatedOtp: string; details: string[] }> {
  const details: string[] = [];
  clearOtpResetSessions();

  const issued = await createOtpResetSession(role, identifier, 60_000);
  if (!issued.success || !issued.otp || !/^\d{6}$/.test(issued.otp)) {
    return { passed: false, generatedOtp: '', details: ['Failed to issue 6-digit OTP.'] };
  }
  details.push(`Issued 6-digit OTP (${issued.otp})`);

  const wrongCode = issued.otp === '999999' ? '888888' : '999999';
  const wrongCheck = await verifyOtpResetSession(role, identifier, wrongCode);
  if (wrongCheck.success) {
    return { passed: false, generatedOtp: issued.otp, details: [...details, 'Incorrect OTP was accepted!'] };
  }
  details.push('Rejected wrong OTP cleanly');

  const validCheck = await verifyOtpResetSession(role, identifier, issued.otp);
  if (!validCheck.success || !validCheck.resetToken) {
    return { passed: false, generatedOtp: issued.otp, details: [...details, 'Valid OTP failed verification.'] };
  }
  details.push('Verified 6-digit OTP and issued single-use resetToken');

  const authCheck = authorizePasswordUpdateWithResetToken(role, identifier, validCheck.resetToken);
  if (!authCheck.authorized) {
    return { passed: false, generatedOtp: issued.otp, details: [...details, 'Reset token authorization failed.'] };
  }
  details.push('Authorized password update with verified resetToken');

  const replayCheck = authorizePasswordUpdateWithResetToken(role, identifier, validCheck.resetToken);
  if (replayCheck.authorized) {
    return { passed: false, generatedOtp: issued.otp, details: [...details, 'Reset token replay was not blocked!'] };
  }
  details.push('Blocked resetToken replay after consumption');

  clearOtpResetSessions();
  return { passed: true, generatedOtp: issued.otp, details };
}
