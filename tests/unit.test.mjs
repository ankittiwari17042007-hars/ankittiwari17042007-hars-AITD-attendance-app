/**
 * AITD Attendance Manager — Standard Unit Test Suite (node:test + node:assert/strict)
 *
 * Tests pure security, RBAC, isolation, Supabase URL normalization, row-mapper,
 * diff engine, CSV formula-injection neutralization, and 75% attendance predictor logic.
 *
 * Strictly isolated: never touches production Supabase or data/database.json.
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'dist', 'test-modules');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Compile pure application TypeScript modules with external node_modules so V8 coverage
// reflects ONLY application code (not bundled third-party libraries).
for (const entry of [
  { in: 'src/server/phase1Security.ts', out: 'phase1Security.cjs' },
  { in: 'src/db/supabaseStore.ts', out: 'supabaseStore.cjs' },
  { in: 'src/utils/exportReports.ts', out: 'exportReports.cjs' },
]) {
  esbuild.buildSync({
    entryPoints: [path.join(ROOT, entry.in)],
    outfile: path.join(OUT_DIR, entry.out),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    sourcemap: false,
  });
}

const sec = require(path.join(OUT_DIR, 'phase1Security.cjs'));
const supa = require(path.join(OUT_DIR, 'supabaseStore.cjs'));
const exp = require(path.join(OUT_DIR, 'exportReports.cjs'));

const tempDirs = [];
function makeTmpDir(prefix = 'aitd_unit_') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
});

// Helper mirroring StudentDashboard / server 75% attendance requirement predictor
function computeAttendanceMetrics(present, total, targetPct = 75) {
  if (total <= 0) {
    return { percentage: 0, status: 'no-data', classesNeededForTarget: 0, safeToSkip: 0 };
  }
  const percentage = Math.round((present / total) * 1000) / 10;
  const ratio = targetPct / 100;
  let classesNeededForTarget = 0;
  if (present / total < ratio) {
    classesNeededForTarget = Math.max(0, Math.ceil((ratio * total - present) / (1 - ratio)));
  }
  let safeToSkip = 0;
  if (present / total >= ratio) {
    safeToSkip = Math.max(0, Math.floor(present / ratio - total));
  }
  const status = percentage >= targetPct ? 'safe' : percentage >= targetPct - 2 ? 'warning' : 'critical';
  return { percentage, status, classesNeededForTarget, safeToSkip };
}

describe('Progressive Login Lockout & Crypto Helpers (phase1Security)', () => {
  it('computes exact progressive lockout durations for failure counts 0..15', () => {
    assert.equal(sec.computeProgressiveLockoutMs(0), 0);
    assert.equal(sec.computeProgressiveLockoutMs(1), 0);
    assert.equal(sec.computeProgressiveLockoutMs(2), 0);
    assert.equal(sec.computeProgressiveLockoutMs(3), sec.LOCKOUT_ONE_MINUTE_MS);
    assert.equal(sec.computeProgressiveLockoutMs(4), 0);
    assert.equal(sec.computeProgressiveLockoutMs(5), 0);
    assert.equal(sec.computeProgressiveLockoutMs(6), sec.LOCKOUT_TEN_MINUTES_MS);
    assert.equal(sec.computeProgressiveLockoutMs(9), sec.LOCKOUT_ONE_HOUR_MS);
    assert.equal(sec.computeProgressiveLockoutMs(12), sec.LOCKOUT_TWENTY_FOUR_HOURS_MS);
    assert.equal(sec.computeProgressiveLockoutMs(15), sec.LOCKOUT_TWENTY_FOUR_HOURS_MS);
  });

  it('formats lockout tier labels and remaining durations human-readably', () => {
    assert.equal(sec.getLockoutTierLabel(sec.LOCKOUT_ONE_MINUTE_MS), '1 minute');
    assert.equal(sec.getLockoutTierLabel(sec.LOCKOUT_TEN_MINUTES_MS), '10 minutes');
    assert.equal(sec.getLockoutTierLabel(sec.LOCKOUT_ONE_HOUR_MS), '1 hour');
    assert.equal(sec.getLockoutTierLabel(sec.LOCKOUT_TWENTY_FOUR_HOURS_MS), '24 hours');
    assert.equal(sec.getLockoutTierLabel(15_000), '15 seconds');

    assert.equal(sec.formatRemainingDuration(0), '1s');
    assert.equal(sec.formatRemainingDuration(45), '45s');
    assert.equal(sec.formatRemainingDuration(60), '1m');
    assert.equal(sec.formatRemainingDuration(125), '2m 5s');
    assert.equal(sec.formatRemainingDuration(3600), '1h');
    assert.equal(sec.formatRemainingDuration(3660), '1h 1m');
  });

  it('verifies secrets in constant time and hashes tokens deterministically', () => {
    assert.equal(sec.verifySecretTimingSafe('secret-123', 'secret-123'), true);
    assert.equal(sec.verifySecretTimingSafe('secret-123', 'secret-124'), false);
    assert.equal(sec.verifySecretTimingSafe('short', 'much-longer-secret'), false);
    assert.equal(sec.verifySecretTimingSafe('', 'expected'), false);
    assert.equal(sec.verifySecretTimingSafe('provided', ''), false);

    const expectedSha = crypto.createHash('sha256').update('tok-abc', 'utf8').digest('hex');
    assert.equal(sec.hashTokenSha256('tok-abc'), expectedSha);
    assert.equal(sec.keyedHash('k1', ' User@AITD.AC.IN '), sec.keyedHash('k1', 'user@aitd.ac.in'));
    assert.notEqual(sec.keyedHash('k1', 'user@aitd.ac.in'), sec.keyedHash('k2', 'user@aitd.ac.in'));
    assert.equal(sec.keyedHash('k1', 'user@aitd.ac.in').length, 40);
  });

  it('extracts client IP safely from X-Forwarded-For, X-Real-IP, IPv6-mapped IPv4, and socket', () => {
    assert.equal(
      sec.extractClientIp({ headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' }, socket: {} }),
      '203.0.113.10'
    );
    assert.equal(
      sec.extractClientIp({ headers: { 'x-real-ip': '::ffff:198.51.100.7' }, socket: {} }),
      '198.51.100.7'
    );
    assert.equal(
      sec.extractClientIp({ headers: {}, ip: '::ffff:127.0.0.1', socket: {} }),
      '127.0.0.1'
    );
    assert.equal(
      sec.extractClientIp({ headers: {}, socket: { remoteAddress: '192.0.2.99' } }),
      '192.0.2.99'
    );
    assert.equal(sec.extractClientIp({ headers: {}, socket: {} }), 'unknown');
  });

  it('enforces progressive login lockout, cross-alias blocking, reset, admin unlock, and HOD invitations', async () => {
    const dir = makeTmpDir();
    const mgr = sec.createLoginSecurityManager({
      useSupabase: false,
      dataDir: dir,
      getHashSecret: () => 'unit-test-hmac-secret',
    });

    const identifier = 'hod@aitd.ac.in';
    const ip = '198.51.100.41';
    const t0 = Date.now();

    assert.equal((await mgr.checkLoginAllowed('hod', identifier, ip, t0)).allowed, true);
    const f1 = await mgr.recordFailedLogin('hod', identifier, ip, t0);
    assert.equal(f1.locked, false);
    assert.equal(f1.remainingAttemptsBeforeNextLock, 2);

    const f2 = await mgr.recordFailedLogin('hod', identifier, ip, t0 + 1000);
    assert.equal(f2.locked, false);
    assert.equal(f2.remainingAttemptsBeforeNextLock, 1);

    const f3 = await mgr.recordFailedLogin('hod', identifier, ip, t0 + 2000);
    assert.equal(f3.locked, true);
    assert.ok(f3.retryAfterSeconds > 0 && f3.retryAfterSeconds <= 60);

    // Same account blocked even from a different IP (accountKey lock)
    const otherIpCheck = await mgr.checkLoginAllowed('hod', identifier, '203.0.113.77', t0 + 3000);
    assert.equal(otherIpCheck.allowed, false);
    assert.ok(otherIpCheck.retryAfterSeconds > 0);

    // Stale 48h failure decay automatically resets old streak after lock expires
    const after49h = t0 + 49 * 60 * 60 * 1000;
    assert.equal((await mgr.checkLoginAllowed('hod', identifier, ip, after49h)).allowed, true);
    const decayed = await mgr.recordFailedLogin('hod', identifier, ip, after49h);
    assert.equal(decayed.failedAttempts, 1);

    // Admin unlock clears active lock
    await mgr.recordFailedLogin('hod', identifier, ip, after49h + 100);
    await mgr.recordFailedLogin('hod', identifier, ip, after49h + 200);
    assert.equal((await mgr.checkLoginAllowed('hod', identifier, ip, after49h + 300)).allowed, false);
    await mgr.unlockAccountByAdmin('hod', identifier);
    assert.equal((await mgr.checkLoginAllowed('hod', identifier, ip, after49h + 400)).allowed, true);

    // Successful login resets partial failure streak
    await mgr.recordFailedLogin('hod', identifier, ip, after49h + 500);
    await mgr.resetLoginFailures('hod', identifier, ip);
    const afterReset = await mgr.recordFailedLogin('hod', identifier, ip, after49h + 600);
    assert.equal(afterReset.failedAttempts, 1);

    // Per-IP auth action rate limit triggers once AUTH_ACTION_MAX_ATTEMPTS exceeded
    const sprayIp = '203.0.113.88';
    for (let i = 0; i < sec.AUTH_ACTION_MAX_ATTEMPTS; i++) {
      const ok = await mgr.checkAndConsumeAuthActionRateLimit('pwd_reset', sprayIp);
      assert.equal(ok.allowed, true);
    }
    const blocked = await mgr.checkAndConsumeAuthActionRateLimit('pwd_reset', sprayIp);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds > 0);

    // HOD Invitation lifecycle: create -> verify -> wrong email rejected -> consume -> replay rejected -> revoke
    const created = await mgr.createHodInvitation({
      invitedEmail: 'invitee@aitd.ac.in',
      department: 'CSE',
      createdByUserId: 'hod-1',
      createdByName: 'Dr. Primary',
      ttlHours: 24,
    });
    assert.equal(created.ok, true);
    assert.ok(created.rawCode && created.rawCode.startsWith('AITD-HOD-'));
    assert.equal((await mgr.verifyHodInvitation(created.rawCode, 'other@aitd.ac.in')).valid, false);
    const verified = await mgr.verifyHodInvitation(created.rawCode, 'invitee@aitd.ac.in');
    assert.equal(verified.valid, true);
    assert.equal(await mgr.consumeHodInvitation(verified.invite.id, 'new-hod-id'), true);
    assert.equal((await mgr.verifyHodInvitation(created.rawCode, 'invitee@aitd.ac.in')).valid, false);

    const created2 = await mgr.createHodInvitation({
      department: 'ECE',
      createdByUserId: 'hod-1',
      createdByName: 'Dr. Primary',
      ttlHours: 12,
    });
    assert.equal(created2.ok, true);
    assert.equal(await mgr.revokeHodInvitation(created2.invite.id), true);
    assert.equal((await mgr.verifyHodInvitation(created2.rawCode, 'anyone@aitd.ac.in')).valid, false);
    const listed = await mgr.listHodInvitations();
    assert.equal(listed.length, 2);
    assert.ok(listed.some((i) => i.status === 'used'));
    assert.ok(listed.some((i) => i.status === 'revoked'));
  });

  it('activates global per-IP anti-DoS cap after IP_LOGIN_MAX_FAILURES across distinct accounts', async () => {
    const dir = makeTmpDir();
    const mgr = sec.createLoginSecurityManager({
      useSupabase: false,
      dataDir: dir,
      getHashSecret: () => 'unit-test-hmac-secret',
    });
    const attackerIp = '198.51.100.250';
    for (let i = 0; i < sec.IP_LOGIN_MAX_FAILURES; i++) {
      await mgr.recordFailedLogin('student', `victim${i}@aitd.ac.in`, attackerIp);
    }
    const res = await mgr.checkLoginAllowed('student', 'fresh-innocent@aitd.ac.in', attackerIp);
    assert.equal(res.allowed, false);
    assert.equal(res.reason, 'ip_rate_limited');
  });
});

describe('Student Privacy, Notification Isolation & Wildcard Validation', () => {
  const cseStudent = { id: 'std-cse-1', collegeId: '26-CS-001', rollNumber: '001', className: 'B.Tech CSE', section: 'A' };
  const eceStudent = { id: 'std-ece-1', collegeId: '26-EC-001', rollNumber: '001', className: 'B.Tech ECE', section: 'A' };

  it('strictly isolates records sharing identical rollNumber across branches', () => {
    // studentId takes precedence and never falls back to rollNumber
    assert.equal(sec.doesRecordMatchStudent({ studentId: 'std-cse-1', rollNumber: '001' }, cseStudent), true);
    assert.equal(sec.doesRecordMatchStudent({ studentId: 'std-cse-1', rollNumber: '001' }, eceStudent), false);

    // collegeId match is case-insensitive
    assert.equal(sec.doesRecordMatchStudent({ collegeId: '26-cs-001' }, cseStudent), true);
    assert.equal(sec.doesRecordMatchStudent({ collegeId: '26-cs-001' }, eceStudent), false);

    // Legacy fallback requires ALL of className + section + rollNumber
    assert.equal(sec.doesRecordMatchStudent({ rollNumber: '001' }, cseStudent), false);
    assert.equal(
      sec.doesRecordMatchStudent({ rollNumber: '001', className: 'B.Tech CSE', section: 'A' }, cseStudent),
      true
    );
    assert.equal(
      sec.doesRecordMatchStudent({ rollNumber: '001', className: 'B.Tech CSE', section: 'A' }, eceStudent),
      false
    );
    assert.equal(
      sec.doesRecordMatchStudent({ rollNumber: '001' }, eceStudent, { className: 'B.Tech ECE', section: 'A' }),
      true
    );
  });

  it('resolves enrolled student profile and AuthUserRecord without cross-branch collisions', () => {
    const db = {
      students: [cseStudent, eceStudent],
      users: [
        { id: 'u-1', role: 'student', profileRefId: 'std-cse-1', collegeId: '26-CS-001', rollNumber: '001', className: 'B.Tech CSE', section: 'A' },
        { id: 'u-2', role: 'student', profileRefId: 'std-ece-1', collegeId: '26-EC-001', rollNumber: '001', className: 'B.Tech ECE', section: 'A' },
        { id: 'u-t', role: 'teacher', email: 't@aitd.ac.in' },
      ],
    };
    assert.equal(sec.findEnrolledStudentForUser(db, db.users[0]).id, 'std-cse-1');
    assert.equal(sec.findEnrolledStudentForUser(db, { role: 'student', collegeId: '26-ec-001' }).id, 'std-ece-1');
    assert.equal(sec.findEnrolledStudentForUser(db, { role: 'student', rollNumber: '001' }), undefined);
    assert.equal(
      sec.findEnrolledStudentForUser(db, { role: 'student', rollNumber: '001', className: 'B.Tech ECE', section: 'A' }).id,
      'std-ece-1'
    );

    assert.equal(sec.findStudentUserRecord(db, { studentId: 'std-ece-1' }).id, 'u-2');
    assert.equal(sec.findStudentUserRecord(db, { collegeId: '26-CS-001' }).id, 'u-1');
    assert.equal(sec.findStudentUserRecord(db, { rollNumber: '001' }), undefined);
    assert.equal(
      sec.findStudentUserRecord(db, { rollNumber: '001', className: 'B.Tech CSE', section: 'A' }).id,
      'u-1'
    );
  });

  it('isolates private user notifications even when legacy recipientRole is also present', () => {
    const userA = { id: 'u-a', role: 'student' };
    const userB = { id: 'u-b', role: 'student' };
    const teacher = { id: 'u-t', role: 'teacher' };

    const privateNotif = { recipientUserId: 'u-a', recipientRole: 'student' };
    assert.equal(sec.isNotificationVisibleToUser(privateNotif, userA), true);
    assert.equal(sec.isNotificationVisibleToUser(privateNotif, userB), false);
    assert.equal(sec.isNotificationVisibleToUser(privateNotif, teacher), false);

    const roleBroadcast = { recipientRole: 'student' };
    assert.equal(sec.isNotificationVisibleToUser(roleBroadcast, userA), true);
    assert.equal(sec.isNotificationVisibleToUser(roleBroadcast, userB), true);
    assert.equal(sec.isNotificationVisibleToUser(roleBroadcast, teacher), false);

    assert.equal(sec.isNotificationVisibleToUser({ recipientRole: 'all' }, teacher), true);
  });

  it('rejects wildcard assignment tokens and deduplicates valid assignments', () => {
    assert.deepEqual(sec.validateTeacherAssignmentList(undefined, 'assignedClasses'), { valid: true, values: [] });
    assert.equal(sec.validateTeacherAssignmentList('not-array', 'assignedClasses').valid, false);
    for (const bad of [['*'], ['**'], ['all'], ['B.Tech CSE::*'], ['all::A'], ['All Classes'], ['x'.repeat(121)]]) {
      assert.equal(sec.validateTeacherAssignmentList(bad, 'assignedClasses').valid, false, `Expected reject for ${JSON.stringify(bad)}`);
    }
    const ok = sec.validateTeacherAssignmentList([' B.Tech CSE::A ', 'B.Tech CSE::A', '', 'B.Tech IT::B'], 'assignedClasses');
    assert.equal(ok.valid, true);
    assert.deepEqual(ok.values, ['B.Tech CSE::A', 'B.Tech IT::B']);
  });
});

describe('Supabase URL Normalization, Row Mappers & Diff Engine (supabaseStore)', () => {
  it('normalizes valid and malformed SUPABASE_URL inputs safely without exposing credentials', () => {
    const clean = supa.normalizeSupabaseProjectUrl('https://abcdefghij.supabase.co');
    assert.equal(clean.valid, true);
    assert.equal(clean.baseUrl, 'https://abcdefghij.supabase.co');
    assert.equal(clean.wasNormalized, false);

    const stripped = supa.normalizeSupabaseProjectUrl('  "https://abcdefghij.supabase.co/rest/v1/users?select=*"  ');
    assert.equal(stripped.valid, true);
    assert.equal(stripped.baseUrl, 'https://abcdefghij.supabase.co');
    assert.equal(stripped.wasNormalized, true);
    assert.equal(stripped.hadDuplicateRestPath, true);
    assert.ok(stripped.warning);

    const badEmpty = supa.normalizeSupabaseProjectUrl('');
    assert.equal(badEmpty.valid, false);

    const badPg = supa.normalizeSupabaseProjectUrl('postgresql://postgres:pw@db.abcdefghij.supabase.co:5432/postgres');
    assert.equal(badPg.valid, false);

    const badCreds = supa.normalizeSupabaseProjectUrl('https://user:pass@abcdefghij.supabase.co');
    assert.equal(badCreds.valid, false);

    const upgradedHttp = supa.normalizeSupabaseProjectUrl('http://remote.supabase.co');
    assert.equal(upgradedHttp.valid, true);
    assert.equal(upgradedHttp.baseUrl, 'https://remote.supabase.co');
    assert.equal(upgradedHttp.wasNormalized, true);

    const badDash = supa.normalizeSupabaseProjectUrl('https://supabase.com/dashboard/project/abcdefghij');
    assert.equal(badDash.valid, false);

    const badWs = supa.normalizeSupabaseProjectUrl('https://abc def.supabase.co');
    assert.equal(badWs.valid, false);
  });

  it('round-trips student, user, professor, class, subject, assignment, attendance, medical, correction, audit, notification, alert, and reset rows', () => {
    const student = {
      id: 'st-1',
      name: 'Aarav Kumar',
      rollNumber: '001',
      collegeId: '26-CS-001',
      className: 'B.Tech CSE',
      section: 'A',
      email: 'aarav@aitd.ac.in',
      status: 'active',
      createdAt: 1700000000000,
    };
    const stBack = supa.mapRowToStudent(supa.mapStudentToRow(student));
    assert.equal(stBack.id, student.id);
    assert.equal(stBack.collegeId, student.collegeId);
    assert.equal(stBack.rollNumber, student.rollNumber);

    const user = {
      id: 'u-1',
      role: 'hod',
      name: 'Dr. HOD',
      email: 'hod@aitd.ac.in',
      employeeId: 'AITD-HOD-001',
      department: 'CSE',
      passwordHash: 'hash',
      passwordSalt: 'salt',
      createdAt: 1700000000000,
    };
    const uBack = supa.mapRowToUser(supa.mapUserToRow(user));
    assert.equal(uBack.id, user.id);
    assert.equal(uBack.role, 'hod');
    assert.equal(uBack.employeeId, 'AITD-HOD-001');

    const prof = {
      id: 'p-1',
      name: 'Prof. Sharma',
      email: 'sharma@aitd.ac.in',
      teacherId: 'T-01',
      designation: 'Professor',
      department: 'CSE',
      assignedClasses: ['B.Tech CSE::A'],
      assignedSubjects: ['Data Structures'],
      createdAt: 1700000000000,
    };
    const pBack = supa.mapRowToProfessor(supa.mapProfessorToRow(prof));
    assert.deepEqual(pBack.assignedClasses, ['B.Tech CSE::A']);
    assert.deepEqual(pBack.assignedSubjects, ['Data Structures']);

    const cls = { id: 'c-1', name: 'B.Tech CSE', section: 'A', department: 'CSE', createdAt: 1700000000000 };
    assert.equal(supa.mapRowToClass(supa.mapClassToRow(cls)).name, 'B.Tech CSE');

    const subj = { id: 'sub-1', name: 'DBMS', code: 'KCS501', className: 'B.Tech CSE', section: 'A', semester: 'Semester 5', createdAt: 1700000000000 };
    assert.equal(supa.mapRowToSubject(supa.mapSubjectToRow(subj)).code, 'KCS501');

    const asgn = { id: 'a-1', teacherId: 'p-1', className: 'B.Tech CSE', section: 'A', subject: 'DBMS', period: 'Period 1', timeSlot: '09:00-10:00', createdAt: 1700000000000 };
    assert.equal(supa.mapRowToAssignment(supa.mapAssignmentToRow(asgn)).subject, 'DBMS');

    const sess = {
      id: 'att-1',
      date: '2026-12-07',
      className: 'B.Tech CSE',
      section: 'A',
      subject: 'DBMS',
      lecture: 'Lecture 1',
      markedBy: 'Prof. Sharma',
      createdAt: 1700000000000,
      records: [{ studentId: 'st-1', rollNumber: '001', studentName: 'Aarav Kumar', status: 'Present' }],
    };
    const sessRow = supa.mapAttendanceSessionToRow(sess);
    const recRows = supa.mapAttendanceRecordsToRows(sess);
    const sessBack = supa.mapRowToAttendanceSession(sessRow, recRows);
    assert.equal(sessBack.records.length, 1);
    assert.equal(sessBack.records[0].status, 'Present');

    const med = { id: 'm-1', studentId: 'st-1', studentName: 'Aarav', rollNumber: '001', className: 'B.Tech CSE', section: 'A', fromDate: '2026-12-01', toDate: '2026-12-02', reason: 'Fever', status: 'Pending', createdAt: 1700000000000 };
    assert.equal(supa.mapRowToMedical(supa.mapMedicalToRow(med)).reason, 'Fever');

    const cor = { id: 'cr-1', sessionId: 'att-1', studentId: 'st-1', rollNumber: '001', studentName: 'Aarav', currentStatus: 'Absent', requestedStatus: 'Present', reason: 'Present in lab', status: 'Pending', createdAt: 1700000000000 };
    assert.equal(supa.mapRowToCorrection(supa.mapCorrectionToRow(cor)).requestedStatus, 'Present');

    const aud = { id: 'al-1', action: 'LOGIN', actorName: 'Dr. HOD', actorRole: 'hod', timestamp: 1700000000000 };
    assert.equal(supa.mapRowToAuditLog(supa.mapAuditLogToRow(aud)).action, 'LOGIN');

    const notif = { id: 'n-1', recipientUserId: 'u-1', title: 'Alert', message: 'Low attendance', read: false, createdAt: 1700000000000 };
    assert.equal(supa.mapRowToNotification(supa.mapNotificationToRow(notif)).title, 'Alert');

    const alert = { id: 'wa-1', studentId: 'st-1', studentName: 'Aarav', percentage: 60, sentBy: 'Prof. Sharma', createdAt: 1700000000000 };
    assert.equal(supa.mapRowToAlert(supa.mapAlertToRow(alert)).percentage, 60);

    const pr = { key: 'hod:u-1', type: 'otp', userId: 'u-1', email: 'hod@aitd.ac.in', role: 'hod', expiresAt: 1700000600000, attempts: 0, createdAt: 1700000000000 };
    assert.equal(supa.mapRowToPasswordReset(supa.mapPasswordResetToRow(pr)).key, 'hod:u-1');
  });

  it('computes accurate collection diffs (inserts, updates, deletes) and default academic settings', () => {
    const prev = [
      { id: '1', name: 'Unchanged' },
      { id: '2', name: 'OldName' },
      { id: '3', name: 'Removed' },
    ];
    const next = [
      { id: '1', name: 'Unchanged' },
      { id: '2', name: 'NewName' },
      { id: '4', name: 'Added' },
    ];
    const diff = supa.computeCollectionDiff(prev, next, (r) => r.id, (r) => r);
    assert.deepEqual(diff.upserts.map((r) => r.id).sort(), ['2', '4']);
    assert.deepEqual(diff.deletedKeys, ['3']);

    const defaults = supa.createDefaultSettings();
    assert.equal(defaults.attendanceThreshold, 75);
    assert.ok(supa.REQUIRED_SUPABASE_TABLES.includes('login_security_state'));
    assert.ok(supa.REQUIRED_SUPABASE_TABLES.includes('hod_invitations'));
    assert.equal(supa.REQUIRED_SUPABASE_TABLES.length, 19);
  });
});

describe('CSV Formula-Injection Neutralization & 75% Attendance Predictor Math', () => {
  it('neutralizes spreadsheet formula prefixes (=, +, -, @, tab, CR) while preserving safe values', () => {
    assert.equal(exp.neutralizeCsvCell('=CMD()'), "'=CMD()");
    assert.equal(exp.neutralizeCsvCell('+12345'), "'+12345");
    assert.equal(exp.neutralizeCsvCell('-1+2'), "'-1+2");
    assert.equal(exp.neutralizeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
    assert.equal(exp.neutralizeCsvCell('\t=HYPERLINK("x")'), "'\t=HYPERLINK(\"x\")");
    assert.equal(exp.neutralizeCsvCell('Aarav Kumar'), 'Aarav Kumar');
    assert.equal(exp.neutralizeCsvCell(75), '75');
    assert.equal(exp.neutralizeCsvCell('26-CS-001'), '26-CS-001');
  });

  it('calculates exact attendance percentage, status bands, classes needed, and safe-to-skip counts', () => {
    assert.deepEqual(computeAttendanceMetrics(0, 0), { percentage: 0, status: 'no-data', classesNeededForTarget: 0, safeToSkip: 0 });
    assert.deepEqual(computeAttendanceMetrics(0, 1), { percentage: 0, status: 'critical', classesNeededForTarget: 3, safeToSkip: 0 });
    assert.deepEqual(computeAttendanceMetrics(1, 2), { percentage: 50, status: 'critical', classesNeededForTarget: 2, safeToSkip: 0 });
    assert.deepEqual(computeAttendanceMetrics(3, 4), { percentage: 75, status: 'safe', classesNeededForTarget: 0, safeToSkip: 0 });
    assert.deepEqual(computeAttendanceMetrics(4, 4), { percentage: 100, status: 'safe', classesNeededForTarget: 0, safeToSkip: 1 });
    assert.equal(computeAttendanceMetrics(74, 100).status, 'warning');
    assert.equal(computeAttendanceMetrics(72, 100).status, 'critical');
  });
});
