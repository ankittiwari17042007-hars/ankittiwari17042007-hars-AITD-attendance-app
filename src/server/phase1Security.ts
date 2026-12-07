import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request } from 'express';
import {
  type AuthUserRecord,
  type DatabaseSchema,
  type HodInvitationRecord,
  type LoginSecurityRecord,
  type UserRole,
  deleteLoginSecurityByIdentifierInSupabase,
  deleteLoginSecurityStatesInSupabase,
  getHodInviteByHashFromSupabase,
  getLoginSecurityStatesFromSupabase,
  insertHodInviteInSupabase,
  listHodInvitesFromSupabase,
  markHodInviteUsedInSupabase,
  revokeHodInviteInSupabase,
  upsertLoginSecurityStateInSupabase,
} from '../db/supabaseStore';

// ---------------- PROGRESSIVE LOGIN LOCKOUT CONSTANTS ----------------

export const LOCKOUT_ONE_MINUTE_MS = 60 * 1000;
export const LOCKOUT_TEN_MINUTES_MS = 10 * 60 * 1000;
export const LOCKOUT_ONE_HOUR_MS = 60 * 60 * 1000;
export const LOCKOUT_TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

// Anti-DoS per-IP global login failure cap: blocks malicious spraying BEFORE touching victim account counters
export const IP_LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const IP_LOGIN_MAX_FAILURES = 20;
export const IP_LOGIN_BLOCK_MS = 15 * 60 * 1000;

// Auth-sensitive endpoint (HOD register / password reset) per-IP window
export const AUTH_ACTION_WINDOW_MS = 15 * 60 * 1000;
export const AUTH_ACTION_MAX_ATTEMPTS = 15;

// Automatic stale failure decay so no user is permanently locked forever
export const STALE_STREAK_RESET_MS = 48 * 60 * 60 * 1000;

export function computeProgressiveLockoutMs(failedCount: number): number {
  if (failedCount >= 12) return LOCKOUT_TWENTY_FOUR_HOURS_MS;
  if (failedCount >= 9 && failedCount % 3 === 0) return LOCKOUT_ONE_HOUR_MS;
  if (failedCount >= 6 && failedCount % 3 === 0) return LOCKOUT_TEN_MINUTES_MS;
  if (failedCount >= 3 && failedCount % 3 === 0) return LOCKOUT_ONE_MINUTE_MS;
  return 0;
}

export function getLockoutTierLabel(durationMs: number): string {
  if (durationMs >= LOCKOUT_TWENTY_FOUR_HOURS_MS) return '24 hours';
  if (durationMs >= LOCKOUT_ONE_HOUR_MS) return '1 hour';
  if (durationMs >= LOCKOUT_TEN_MINUTES_MS) return '10 minutes';
  if (durationMs >= LOCKOUT_ONE_MINUTE_MS) return '1 minute';
  return `${Math.max(1, Math.ceil(durationMs / 1000))} seconds`;
}

export function formatRemainingDuration(remainingSeconds: number): string {
  const secs = Math.max(1, Math.ceil(remainingSeconds));
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (mins > 0) {
    return remSecs > 0 ? `${mins}m ${remSecs}s` : `${mins}m`;
  }
  return `${remSecs}s`;
}

// ---------------- CRYPTO & REQUEST HELPERS ----------------

export function verifySecretTimingSafe(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function hashTokenSha256(raw: string): string {
  return crypto.createHash('sha256').update(String(raw || ''), 'utf8').digest('hex');
}

export function keyedHash(secret: string, value: string): string {
  return crypto
    .createHmac('sha256', secret || 'aitd-lockout-key')
    .update(String(value || '').trim().toLowerCase(), 'utf8')
    .digest('hex')
    .slice(0, 40);
}

export function extractClientIp(req: Request): string {
  const xff = String(req.headers['x-forwarded-for'] || '').trim();
  if (xff) {
    const first = xff.split(',')[0].trim();
    if (first) return first.replace(/^::ffff:/, '');
  }
  const realIp = String(req.headers['x-real-ip'] || '').trim();
  if (realIp) return realIp.replace(/^::ffff:/, '');
  const raw = String(req.ip || req.socket?.remoteAddress || 'unknown').trim();
  return raw.replace(/^::ffff:/, '') || 'unknown';
}

// ---------------- PERSISTENT STORE ADAPTERS (SUPABASE + LOCAL FALLBACK) ----------------

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function readLocalMap<T>(filePath: string): Record<string, T> {
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

export interface SecurityStoreOptions {
  useSupabase: boolean;
  dataDir: string;
  getHashSecret: () => string;
}

export interface LockoutCheckResult {
  allowed: boolean;
  reason?: 'account_locked' | 'ip_account_locked' | 'ip_rate_limited';
  retryAfterSeconds: number;
  lockedUntil: number;
  failedAttempts: number;
  message?: string;
}

export interface LoginFailureResult {
  locked: boolean;
  reason?: 'account_locked' | 'ip_account_locked' | 'ip_rate_limited';
  retryAfterSeconds: number;
  lockedUntil: number;
  failedAttempts: number;
  lockoutTier?: string;
  remainingAttemptsBeforeNextLock: number;
  message?: string;
}

export function createLoginSecurityManager(opts: SecurityStoreOptions) {
  const localLockoutFile = path.join(opts.dataDir, '.login_security_state.json');
  const localInvitesFile = path.join(opts.dataDir, '.hod_invitations.json');
  const memoryLockoutCache = new Map<string, LoginSecurityRecord>();

  async function readStates(keys: string[]): Promise<Map<string, LoginSecurityRecord>> {
    if (opts.useSupabase) {
      const supa = await getLoginSecurityStatesFromSupabase(keys);
      if (supa.available) {
        return supa.records;
      }
      // If migration 003 table hasn't been created yet, keep fail-safe in-memory protection active
      const out = new Map<string, LoginSecurityRecord>();
      for (const k of keys) {
        const hit = memoryLockoutCache.get(k);
        if (hit) out.set(k, hit);
      }
      return out;
    }

    const disk = readLocalMap<LoginSecurityRecord>(localLockoutFile);
    const out = new Map<string, LoginSecurityRecord>();
    for (const k of keys) {
      if (disk[k]) {
        out.set(k, disk[k]);
        memoryLockoutCache.set(k, disk[k]);
      }
    }
    return out;
  }

  async function writeState(record: LoginSecurityRecord): Promise<void> {
    memoryLockoutCache.set(record.key, record);
    if (opts.useSupabase) {
      await upsertLoginSecurityStateInSupabase(record);
      return;
    }
    const disk = readLocalMap<LoginSecurityRecord>(localLockoutFile);
    disk[record.key] = record;
    // Prune very old idle records (> 7 days)
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const [k, v] of Object.entries(disk)) {
      if ((v.updatedAt || 0) < cutoff && (v.lockedUntil || 0) < Date.now()) {
        delete disk[k];
      }
    }
    atomicWriteJson(localLockoutFile, disk);
  }

  async function deleteStates(keys: string[]): Promise<void> {
    for (const k of keys) memoryLockoutCache.delete(k);
    if (opts.useSupabase) {
      await deleteLoginSecurityStatesInSupabase(keys);
      return;
    }
    const disk = readLocalMap<LoginSecurityRecord>(localLockoutFile);
    let changed = false;
    for (const k of keys) {
      if (disk[k]) {
        delete disk[k];
        changed = true;
      }
    }
    if (changed) {
      atomicWriteJson(localLockoutFile, disk);
    }
  }

  function buildLoginKeys(role: UserRole, normalizedIdentifier: string, clientIp: string) {
    const secret = opts.getHashSecret();
    const idHash = keyedHash(secret, `${role}:${normalizedIdentifier}`);
    const ipHash = keyedHash(secret, `ip:${clientIp}`);
    return {
      idHash,
      ipHash,
      ipKey: `ip:${ipHash}`,
      accountKey: `acct:${role}:${idHash}`,
      ipAccountKey: `ipacct:${ipHash}:${role}:${idHash}`,
    };
  }

  function applyStaleDecay(rec: LoginSecurityRecord | undefined, now: number): number {
    if (!rec) return 0;
    if (rec.lockedUntil > now) return rec.failedCount;
    if (rec.lastFailedAt > 0 && now - rec.lastFailedAt > STALE_STREAK_RESET_MS) {
      return 0;
    }
    return rec.failedCount;
  }

  /**
   * Checks whether a login attempt is currently blocked by per-IP rate limit,
   * per-(IP, account) lockout, or per-account lockout.
   * CRITICAL: Never increments counters or extends lockout while already locked.
   */
  async function checkLoginAllowed(
    role: UserRole,
    normalizedIdentifier: string,
    clientIp: string,
    now = Date.now()
  ): Promise<LockoutCheckResult> {
    const { ipKey, accountKey, ipAccountKey } = buildLoginKeys(role, normalizedIdentifier, clientIp);
    const states = await readStates([ipKey, accountKey, ipAccountKey]);

    const ipRec = states.get(ipKey);
    if (ipRec && ipRec.lockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((ipRec.lockedUntil - now) / 1000));
      return {
        allowed: false,
        reason: 'ip_rate_limited',
        retryAfterSeconds,
        lockedUntil: ipRec.lockedUntil,
        failedAttempts: ipRec.failedCount,
        message: `Too many failed login attempts from your network. Please wait ${formatRemainingDuration(retryAfterSeconds)} before trying again.`,
      };
    }

    const acctRec = states.get(accountKey);
    const ipAcctRec = states.get(ipAccountKey);

    const acctLocked = acctRec && acctRec.lockedUntil > now ? acctRec : null;
    const ipAcctLocked = ipAcctRec && ipAcctRec.lockedUntil > now ? ipAcctRec : null;

    if (acctLocked || ipAcctLocked) {
      const effective =
        acctLocked && ipAcctLocked
          ? acctLocked.lockedUntil >= ipAcctLocked.lockedUntil
            ? acctLocked
            : ipAcctLocked
          : (acctLocked || ipAcctLocked)!;
      const retryAfterSeconds = Math.max(1, Math.ceil((effective.lockedUntil - now) / 1000));
      return {
        allowed: false,
        reason: effective === acctLocked ? 'account_locked' : 'ip_account_locked',
        retryAfterSeconds,
        lockedUntil: effective.lockedUntil,
        failedAttempts: effective.failedCount,
        message: `Account temporarily locked due to repeated failed login attempts. Try again in ${formatRemainingDuration(retryAfterSeconds)}.`,
      };
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      lockedUntil: 0,
      failedAttempts: Math.max(applyStaleDecay(acctRec, now), applyStaleDecay(ipAcctRec, now)),
    };
  }

  /**
   * Records a failed login attempt across per-IP, per-(IP, account), and per-account counters.
   * Anti-DoS guard:
   *  - If already locked, never increments or extends lockedUntil.
   *  - If per-IP window cap is breached, blocks the IP without escalating victim account counters.
   */
  async function recordFailedLogin(
    role: UserRole,
    normalizedIdentifier: string,
    clientIp: string,
    now = Date.now()
  ): Promise<LoginFailureResult> {
    const { idHash, ipHash, ipKey, accountKey, ipAccountKey } = buildLoginKeys(
      role,
      normalizedIdentifier,
      clientIp
    );
    const states = await readStates([ipKey, accountKey, ipAccountKey]);

    // 1. Update per-IP sliding window first to halt spray/DoS attacks before touching victim accounts
    const prevIp = states.get(ipKey);
    const ipWindowExpired = !prevIp || now - prevIp.windowStartedAt > IP_LOGIN_WINDOW_MS;
    const nextIpCount = ipWindowExpired ? 1 : prevIp.failedCount + 1;
    const ipWindowStart = ipWindowExpired ? now : prevIp.windowStartedAt;
    const ipLockedUntil =
      prevIp && prevIp.lockedUntil > now
        ? prevIp.lockedUntil
        : nextIpCount >= IP_LOGIN_MAX_FAILURES
        ? now + IP_LOGIN_BLOCK_MS
        : 0;

    await writeState({
      key: ipKey,
      scope: 'ip',
      role: null,
      identifierHash: null,
      ipHash,
      failedCount: nextIpCount,
      lockedUntil: ipLockedUntil,
      windowStartedAt: ipWindowStart,
      lastFailedAt: now,
      updatedAt: now,
    });

    if (ipLockedUntil > now && nextIpCount >= IP_LOGIN_MAX_FAILURES) {
      const retryAfterSeconds = Math.max(1, Math.ceil((ipLockedUntil - now) / 1000));
      return {
        locked: true,
        reason: 'ip_rate_limited',
        retryAfterSeconds,
        lockedUntil: ipLockedUntil,
        failedAttempts: nextIpCount,
        lockoutTier: '15 minutes',
        remainingAttemptsBeforeNextLock: 0,
        message: `Too many failed login attempts from your network. Please wait ${formatRemainingDuration(retryAfterSeconds)} before trying again.`,
      };
    }

    // 2. If account is already locked, do NOT increment or extend its lock window
    const prevAcct = states.get(accountKey);
    if (prevAcct && prevAcct.lockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((prevAcct.lockedUntil - now) / 1000));
      return {
        locked: true,
        reason: 'account_locked',
        retryAfterSeconds,
        lockedUntil: prevAcct.lockedUntil,
        failedAttempts: prevAcct.failedCount,
        remainingAttemptsBeforeNextLock: 0,
        message: `Account temporarily locked due to repeated failed login attempts. Try again in ${formatRemainingDuration(retryAfterSeconds)}.`,
      };
    }

    // 3. Increment per-(IP, account) & per-account progressive failure counts
    const prevIpAcct = states.get(ipAccountKey);
    const nextIpAcctCount = applyStaleDecay(prevIpAcct, now) + 1;
    const ipAcctLockMs = computeProgressiveLockoutMs(nextIpAcctCount);
    const ipAcctLockedUntil = ipAcctLockMs > 0 ? now + ipAcctLockMs : 0;

    const nextAcctCount = applyStaleDecay(prevAcct, now) + 1;
    const acctLockMs = computeProgressiveLockoutMs(nextAcctCount);
    const acctLockedUntil = acctLockMs > 0 ? now + acctLockMs : 0;

    await Promise.all([
      writeState({
        key: ipAccountKey,
        scope: 'ip_account',
        role,
        identifierHash: idHash,
        ipHash,
        failedCount: nextIpAcctCount,
        lockedUntil: ipAcctLockedUntil,
        windowStartedAt: prevIpAcct && nextIpAcctCount > 1 ? prevIpAcct.windowStartedAt : now,
        lastFailedAt: now,
        updatedAt: now,
      }),
      writeState({
        key: accountKey,
        scope: 'account',
        role,
        identifierHash: idHash,
        ipHash: null,
        failedCount: nextAcctCount,
        lockedUntil: acctLockedUntil,
        windowStartedAt: prevAcct && nextAcctCount > 1 ? prevAcct.windowStartedAt : now,
        lastFailedAt: now,
        updatedAt: now,
      }),
    ]);

    const effectiveLockMs = Math.max(acctLockMs, ipAcctLockMs);
    const effectiveLockedUntil = Math.max(acctLockedUntil, ipAcctLockedUntil);
    const effectiveCount = Math.max(nextAcctCount, nextIpAcctCount);

    if (effectiveLockMs > 0 && effectiveLockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((effectiveLockedUntil - now) / 1000));
      const tier = getLockoutTierLabel(effectiveLockMs);
      return {
        locked: true,
        reason: acctLockedUntil >= ipAcctLockedUntil ? 'account_locked' : 'ip_account_locked',
        retryAfterSeconds,
        lockedUntil: effectiveLockedUntil,
        failedAttempts: effectiveCount,
        lockoutTier: tier,
        remainingAttemptsBeforeNextLock: 0,
        message: `Too many failed login attempts (${effectiveCount}). This account is temporarily locked for ${tier}. Try again in ${formatRemainingDuration(retryAfterSeconds)}.`,
      };
    }

    const nextThreshold = effectiveCount < 3 ? 3 : effectiveCount < 6 ? 6 : effectiveCount < 9 ? 9 : 12;
    return {
      locked: false,
      retryAfterSeconds: 0,
      lockedUntil: 0,
      failedAttempts: effectiveCount,
      remainingAttemptsBeforeNextLock: Math.max(0, nextThreshold - effectiveCount),
    };
  }

  /**
   * Clears account and (IP, account) failure counters immediately on verified login.
   */
  async function resetLoginFailures(
    role: UserRole,
    normalizedIdentifier: string,
    clientIp: string
  ): Promise<void> {
    const { accountKey, ipAccountKey } = buildLoginKeys(role, normalizedIdentifier, clientIp);
    await deleteStates([accountKey, ipAccountKey]);
  }

  /**
   * Administrative unlock for HODs to clear a locked account if targeted externally.
   */
  async function unlockAccountByAdmin(role: UserRole, normalizedIdentifier: string): Promise<void> {
    const secret = opts.getHashSecret();
    const idHash = keyedHash(secret, `${role}:${normalizedIdentifier}`);
    const accountKey = `acct:${role}:${idHash}`;
    const ipAcctSuffix = `:${role}:${idHash}`;

    for (const key of Array.from(memoryLockoutCache.keys())) {
      if (key === accountKey || (key.startsWith('ipacct:') && key.endsWith(ipAcctSuffix))) {
        memoryLockoutCache.delete(key);
      }
    }

    if (opts.useSupabase) {
      await deleteLoginSecurityByIdentifierInSupabase(role, idHash);
      await deleteLoginSecurityStatesInSupabase([accountKey]);
      return;
    }

    const disk = readLocalMap<LoginSecurityRecord>(localLockoutFile);
    let changed = false;
    for (const [key, rec] of Object.entries(disk)) {
      if (
        key === accountKey ||
        (key.startsWith('ipacct:') && key.endsWith(ipAcctSuffix)) ||
        (rec && rec.role === role && rec.identifierHash === idHash && (rec.scope === 'account' || rec.scope === 'ip_account'))
      ) {
        delete disk[key];
        changed = true;
      }
    }
    if (changed) {
      atomicWriteJson(localLockoutFile, disk);
    }
  }

  /**
   * Per-IP rate limiter for sensitive auth endpoints (HOD registration, password reset).
   */
  async function checkAndConsumeAuthActionRateLimit(
    actionName: string,
    clientIp: string,
    maxAttempts = AUTH_ACTION_MAX_ATTEMPTS,
    windowMs = AUTH_ACTION_WINDOW_MS,
    now = Date.now()
  ): Promise<{ allowed: boolean; retryAfterSeconds: number; message?: string }> {
    const ipHash = keyedHash(opts.getHashSecret(), `${actionName}:${clientIp}`);
    const key = `regip:${actionName}:${ipHash}`;
    const states = await readStates([key]);
    const prev = states.get(key);

    if (prev && prev.lockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((prev.lockedUntil - now) / 1000));
      return {
        allowed: false,
        retryAfterSeconds,
        message: `Too many requests from your network. Please try again in ${formatRemainingDuration(retryAfterSeconds)}.`,
      };
    }

    const windowExpired = !prev || now - prev.windowStartedAt > windowMs;
    const nextCount = windowExpired ? 1 : prev.failedCount + 1;
    const windowStart = windowExpired ? now : prev.windowStartedAt;
    const lockedUntil = nextCount > maxAttempts ? windowStart + windowMs : 0;

    await writeState({
      key,
      scope: 'register_ip',
      role: actionName,
      identifierHash: null,
      ipHash,
      failedCount: nextCount,
      lockedUntil,
      windowStartedAt: windowStart,
      lastFailedAt: now,
      updatedAt: now,
    });

    if (lockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((lockedUntil - now) / 1000));
      return {
        allowed: false,
        retryAfterSeconds,
        message: `Too many requests from your network. Please try again in ${formatRemainingDuration(retryAfterSeconds)}.`,
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  // ---------------- HOD INVITATION STORE ----------------

  async function createHodInvitation(params: {
    invitedEmail?: string;
    department?: string;
    createdByUserId: string;
    createdByName?: string;
    ttlHours?: number;
  }): Promise<{ ok: boolean; rawCode?: string; invite?: HodInvitationRecord; error?: string }> {
    const rawCode = `AITD-HOD-${crypto.randomBytes(18).toString('base64url')}`;
    const tokenHash = hashTokenSha256(rawCode);
    const now = Date.now();
    const clampedHours = Math.min(168, Math.max(1, Number(params.ttlHours) || 24));
    const invite: HodInvitationRecord = {
      id: `hinv_${now}_${crypto.randomBytes(4).toString('hex')}`,
      tokenHash,
      invitedEmail: params.invitedEmail ? params.invitedEmail.trim().toLowerCase() : null,
      department: params.department ? params.department.trim() : null,
      createdByUserId: params.createdByUserId,
      createdByName: params.createdByName || null,
      expiresAt: now + clampedHours * 60 * 60 * 1000,
      usedAt: null,
      usedByUserId: null,
      revoked: false,
      createdAt: now,
    };

    if (opts.useSupabase) {
      const res = await insertHodInviteInSupabase(invite);
      if (!res.ok) {
        return { ok: false, error: res.error || 'Could not save HOD invitation in database.' };
      }
      return { ok: true, rawCode, invite };
    }

    const disk = readLocalMap<HodInvitationRecord>(localInvitesFile);
    disk[invite.id] = invite;
    atomicWriteJson(localInvitesFile, disk);
    return { ok: true, rawCode, invite };
  }

  async function verifyHodInvitation(
    rawCode: string,
    registrantEmail: string,
    now = Date.now()
  ): Promise<{ valid: boolean; invite?: HodInvitationRecord; error?: string }> {
    const trimmed = String(rawCode || '').trim();
    if (!trimmed || trimmed.length < 12) {
      return { valid: false, error: 'A valid HOD invitation code is required.' };
    }
    const tokenHash = hashTokenSha256(trimmed);

    let invite: HodInvitationRecord | null = null;
    if (opts.useSupabase) {
      const res = await getHodInviteByHashFromSupabase(tokenHash);
      if (!res.available) {
        return {
          valid: false,
          error:
            'HOD invitation verification is unavailable until supabase/migrations/003_phase1_security_hardening.sql is applied.',
        };
      }
      invite = res.invite;
    } else {
      const disk = readLocalMap<HodInvitationRecord>(localInvitesFile);
      invite = Object.values(disk).find((i) => i.tokenHash === tokenHash) || null;
    }

    if (!invite) {
      return { valid: false, error: 'Invalid HOD invitation code.' };
    }
    if (invite.revoked) {
      return { valid: false, error: 'This HOD invitation code has been revoked.' };
    }
    if (invite.usedAt) {
      return { valid: false, error: 'This HOD invitation code has already been used.' };
    }
    if (invite.expiresAt < now) {
      return { valid: false, error: 'This HOD invitation code has expired. Request a new invitation from an active HOD.' };
    }
    if (
      invite.invitedEmail &&
      invite.invitedEmail.trim().toLowerCase() !== registrantEmail.trim().toLowerCase()
    ) {
      return {
        valid: false,
        error: 'This HOD invitation code is issued for a different official email address.',
      };
    }

    return { valid: true, invite };
  }

  async function consumeHodInvitation(inviteId: string, usedByUserId: string): Promise<boolean> {
    const now = Date.now();
    if (opts.useSupabase) {
      return markHodInviteUsedInSupabase(inviteId, usedByUserId, now);
    }
    const disk = readLocalMap<HodInvitationRecord>(localInvitesFile);
    const target = disk[inviteId];
    if (!target || target.usedAt || target.revoked) return false;
    target.usedAt = now;
    target.usedByUserId = usedByUserId;
    disk[inviteId] = target;
    atomicWriteJson(localInvitesFile, disk);
    return true;
  }

  async function listHodInvitations(): Promise<
    Array<{
      id: string;
      invitedEmail: string | null;
      department: string | null;
      createdByName: string | null;
      expiresAt: number;
      usedAt: number | null;
      revoked: boolean;
      createdAt: number;
      status: 'active' | 'used' | 'revoked' | 'expired';
    }>
  > {
    const now = Date.now();
    let items: HodInvitationRecord[] = [];
    if (opts.useSupabase) {
      const res = await listHodInvitesFromSupabase();
      items = res.available ? res.invites : [];
    } else {
      const disk = readLocalMap<HodInvitationRecord>(localInvitesFile);
      items = Object.values(disk).sort((a, b) => b.createdAt - a.createdAt);
    }
    return items.map((inv) => ({
      id: inv.id,
      invitedEmail: inv.invitedEmail ?? null,
      department: inv.department ?? null,
      createdByName: inv.createdByName ?? null,
      expiresAt: inv.expiresAt,
      usedAt: inv.usedAt ?? null,
      revoked: inv.revoked,
      createdAt: inv.createdAt,
      status: inv.revoked
        ? 'revoked'
        : inv.usedAt
        ? 'used'
        : inv.expiresAt < now
        ? 'expired'
        : 'active',
    }));
  }

  async function revokeHodInvitation(inviteId: string): Promise<boolean> {
    if (opts.useSupabase) {
      return revokeHodInviteInSupabase(inviteId);
    }
    const disk = readLocalMap<HodInvitationRecord>(localInvitesFile);
    const target = disk[inviteId];
    if (!target || target.usedAt) return false;
    target.revoked = true;
    disk[inviteId] = target;
    atomicWriteJson(localInvitesFile, disk);
    return true;
  }

  return {
    checkLoginAllowed,
    recordFailedLogin,
    resetLoginFailures,
    unlockAccountByAdmin,
    checkAndConsumeAuthActionRateLimit,
    createHodInvitation,
    verifyHodInvitation,
    consumeHodInvitation,
    listHodInvitations,
    revokeHodInvitation,
  };
}

// ---------------- STUDENT PRIVACY & NOTIFICATION ISOLATION ----------------

function normStr(val: unknown): string {
  return String(val || '').trim().toLowerCase();
}

export interface StudentIdentityRef {
  id?: string | null;
  collegeId?: string | null;
  rollNumber?: string | null;
  className?: string | null;
  section?: string | null;
}

/**
 * Strictly isolates student-owned records (medical certificates, corrections, attendance entries).
 * 1. If the record carries a studentId, it MUST match student.id — never falls back to rollNumber!
 * 2. Otherwise, if record carries a collegeId, matches case-insensitively against student.collegeId.
 * 3. Legacy fallback (only when both studentId and collegeId are absent on record):
 *    requires className, section, AND rollNumber to ALL be non-empty and match together.
 */
export function doesRecordMatchStudent(
  record: {
    studentId?: string | null;
    collegeId?: string | null;
    rollNumber?: string | null;
    className?: string | null;
    section?: string | null;
  },
  student: StudentIdentityRef,
  contextClass?: { className?: string | null; section?: string | null }
): boolean {
  if (!record || !student) return false;

  const recStudentId = String(record.studentId || '').trim();
  const targetId = String(student.id || '').trim();
  if (recStudentId) {
    return Boolean(targetId && recStudentId === targetId);
  }

  const recCollegeId = normStr(record.collegeId);
  const targetCollegeId = normStr(student.collegeId);
  if (recCollegeId) {
    return Boolean(targetCollegeId && recCollegeId === targetCollegeId);
  }

  // Strict legacy fallback: className + section + rollNumber MUST ALL match together
  const recRoll = normStr(record.rollNumber);
  const recClass = normStr(record.className ?? contextClass?.className);
  const recSec = normStr(record.section ?? contextClass?.section);

  const stdRoll = normStr(student.rollNumber);
  const stdClass = normStr(student.className);
  const stdSec = normStr(student.section);

  if (!recRoll || !recClass || !recSec || !stdRoll || !stdClass || !stdSec) {
    return false;
  }

  return recRoll === stdRoll && recClass === stdClass && recSec === stdSec;
}

/**
 * Locates a student's enrolled profile row strictly from an authenticated student user.
 */
export function findEnrolledStudentForUser(db: DatabaseSchema, user: AuthUserRecord): any | undefined {
  const students = db.students || [];
  if (user.profileRefId) {
    const byId = students.find((s: any) => s.id === user.profileRefId);
    if (byId) return byId;
  }
  if (user.collegeId) {
    const targetCid = normStr(user.collegeId);
    const byCid = students.find((s: any) => s.collegeId && normStr(s.collegeId) === targetCid);
    if (byCid) return byCid;
  }
  const uRoll = normStr(user.rollNumber);
  const uClass = normStr(user.className);
  const uSec = normStr(user.section);
  if (!uRoll || !uClass || !uSec) return undefined;
  return students.find(
    (s: any) =>
      normStr(s.rollNumber) === uRoll &&
      normStr(s.className) === uClass &&
      normStr(s.section) === uSec
  );
}

/**
 * Locates the student AuthUserRecord for sending a targeted private notification.
 * Never falls back to bare rollNumber alone across branches/sections.
 */
export function findStudentUserRecord(
  db: DatabaseSchema,
  target: {
    studentId?: string | null;
    collegeId?: string | null;
    rollNumber?: string | null;
    className?: string | null;
    section?: string | null;
  }
): AuthUserRecord | undefined {
  const studentUsers = (db.users || []).filter((u) => u.role === 'student');
  const sid = String(target.studentId || '').trim();
  if (sid) {
    const byRef = studentUsers.find((u) => u.profileRefId === sid);
    if (byRef) return byRef;
  }
  const cid = normStr(target.collegeId);
  if (cid) {
    const byCid = studentUsers.find((u) => u.collegeId && normStr(u.collegeId) === cid);
    if (byCid) return byCid;
  }
  const roll = normStr(target.rollNumber);
  const cls = normStr(target.className);
  const sec = normStr(target.section);
  if (!roll || !cls || !sec) return undefined;
  return studentUsers.find(
    (u) => normStr(u.rollNumber) === roll && normStr(u.className) === cls && normStr(u.section) === sec
  );
}

/**
 * Strictly isolates private user notifications from role broadcasts.
 * Even for legacy rows that store BOTH recipientUserId AND recipientRole,
 * any non-empty recipientUserId restricts visibility ONLY to that exact user.
 */
export function isNotificationVisibleToUser(
  notif: { recipientUserId?: string | null; recipientRole?: string | null },
  user: { id: string; role: UserRole }
): boolean {
  if (!notif || !user) return false;
  const targetUserId = String(notif.recipientUserId || '').trim();
  if (targetUserId) {
    return targetUserId === user.id;
  }
  const targetRole = String(notif.recipientRole || '').trim().toLowerCase();
  return targetRole === 'all' || targetRole === user.role;
}

// ---------------- PROFESSOR WILDCARD VALIDATION ----------------

const FORBIDDEN_WILDCARD_TOKENS = new Set(['*', '**', 'all', 'any', '*::*', 'all::all', 'all classes', 'all subjects']);

export function validateTeacherAssignmentList(
  raw: unknown,
  fieldLabel: 'assignedClasses' | 'assignedSubjects'
): { valid: boolean; values: string[]; error?: string } {
  if (raw === undefined) return { valid: true, values: [] };
  if (!Array.isArray(raw)) {
    return { valid: false, values: [], error: `${fieldLabel} must be an array of explicit names.` };
  }
  const cleaned: string[] = [];
  for (const item of raw) {
    const str = String(item ?? '').trim();
    if (!str) continue;
    const lower = str.toLowerCase();
    const parts = lower.split('::').map((p) => p.trim());
    if (
      FORBIDDEN_WILDCARD_TOKENS.has(lower) ||
      str.includes('*') ||
      parts.some((p) => p === '*' || p === '**' || p === 'all')
    ) {
      return {
        valid: false,
        values: [],
        error: `Wildcard assignment "${str}" is not permitted in ${fieldLabel}. Assign explicit classes or subjects.`,
      };
    }
    if (str.length > 120) {
      return {
        valid: false,
        values: [],
        error: `Assignment entry in ${fieldLabel} exceeds maximum allowed length (120 characters).`,
      };
    }
    if (!cleaned.includes(str)) {
      cleaned.push(str);
    }
  }
  return { valid: true, values: cleaned };
}
