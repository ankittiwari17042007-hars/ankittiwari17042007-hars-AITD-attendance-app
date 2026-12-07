/**
 * AITD Attendance Manager — Standard Integration & E2E Test Suite (node:test)
 *
 * Explicitly verifies all 14 core functional, security, and persistence scenarios
 * against the compiled production server (`dist/server.cjs`) inside an isolated
 * temporary directory with all SUPABASE_* variables unset (never touches live DB
 * or data/database.json).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const SERVER_BUNDLE = path.join(ROOT, 'dist', 'server.cjs');
const BOOTSTRAP_SECRET = 'AITD-E2E-BOOTSTRAP-SECRET-2026';

let tmpDir = '';
let port = 0;
let baseUrl = '';
let child = null;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const p = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(p));
    });
  });
}

async function stopServer() {
  if (!child) return;
  const proc = child;
  child = null;
  if (proc.exitCode === null) {
    proc.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch { /* ignore */ }
        resolve();
      }, 4000);
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

async function startServer(extraEnv = {}) {
  await stopServer();
  const env = { ...process.env };
  // Strip any real Supabase/SMTP/secret variables for strict isolation
  delete env.SUPABASE_URL;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  delete env.SUPABASE_ANON_KEY;
  delete env.SUPABASE_DB_URL;
  delete env.SMTP_HOST;
  delete env.SMTP_USER;
  delete env.SMTP_PASS;

  env.PORT = String(port);
  env.NODE_ENV = 'test';
  env.DATA_DIR = tmpDir;
  env.HOD_BOOTSTRAP_SECRET = BOOTSTRAP_SECRET;
  Object.assign(env, extraEnv);

  child = spawn(process.execPath, [SERVER_BUNDLE], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => { stderrBuf += chunk.toString(); });

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early with code ${child.exitCode}: ${stderrBuf}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for dist/server.cjs on port ${port}: ${stderrBuf}`);
}

async function api(method, urlPath, { body, cookie, ip, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';
  if (cookie) reqHeaders['Cookie'] = cookie;
  if (ip) reqHeaders['X-Forwarded-For'] = ip;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  const setCookie = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const sessionPair = setCookie
    .map((c) => c.split(';')[0])
    .find((c) => c.includes('aitd_session=') && !c.endsWith('aitd_session='));
  return { status: res.status, headers: res.headers, text, json, setCookie, cookie: sessionPair || '' };
}

// Shared E2E test fixtures
const TODAY = new Date().toISOString().slice(0, 10);
const state = {
  hodCookie: '',
  cseTeacherId: '',
  eceTeacherId: '',
  cseTeacherCookie: '',
  eceTeacherCookie: '',
  cseStudentId: '',
  cseCollegeId: '',
  eceStudentId: '',
  eceCollegeId: '',
  cseStudentCookie: '',
  sessionId: '',
  correctionId: '',
};

describe('AITD Attendance Manager — 14-Point Integration & E2E Suite', () => {
  before(async () => {
    assert.ok(fs.existsSync(SERVER_BUNDLE), 'dist/server.cjs must be built before running E2E tests (run npm run build)');
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aitd_e2e_node_'));
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    await startServer();
  });

  after(async () => {
    await stopServer();
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('01. HOD registration bootstrap gating & HOD login (email + Employee ID, HttpOnly cookie)', async () => {
    const hodPayload = {
      name: 'Dr. Kavita Verma',
      email: 'hod.e2e@aitd.ac.in',
      mobileNumber: '9876500001',
      department: 'Computer Science',
      employeeId: 'AITD-HOD-E2E',
      password: 'HodE2ePassword#2026',
      confirmPassword: 'HodE2ePassword#2026',
    };
    assert.equal((await api('POST', '/api/auth/hod/register', { body: hodPayload, ip: '198.51.100.1' })).status, 403);
    assert.equal(
      (await api('POST', '/api/auth/hod/register', { body: { ...hodPayload, setupSecret: BOOTSTRAP_SECRET }, ip: '198.51.100.1' })).status,
      201
    );
    // Second uninvited HOD registration blocked
    assert.equal(
      (await api('POST', '/api/auth/hod/register', {
        body: { ...hodPayload, email: 'rogue@aitd.ac.in', employeeId: 'AITD-HOD-999', setupSecret: BOOTSTRAP_SECRET },
        ip: '198.51.100.2',
      })).status,
      403
    );

    const loginEmail = await api('POST', '/api/auth/login', {
      body: { role: 'hod', identifier: 'hod.e2e@aitd.ac.in', password: 'HodE2ePassword#2026' },
      ip: '198.51.100.3',
    });
    assert.equal(loginEmail.status, 200);
    assert.ok(loginEmail.setCookie.some((c) => c.toLowerCase().includes('httponly')));
    state.hodCookie = loginEmail.cookie;

    const loginEmp = await api('POST', '/api/auth/login', {
      body: { role: 'hod', identifier: 'AITD-HOD-E2E', password: 'HodE2ePassword#2026' },
      ip: '198.51.100.3',
    });
    assert.equal(loginEmp.status, 200);
  });

  it('02. Unauthorized access to dashboards and protected APIs returns 401/403', async () => {
    for (const ep of ['/api/auth/me', '/api/workspace/bootstrap', '/api/student/dashboard', '/api/students', '/api/attendance', '/api/professors', '/api/hod/analytics', '/api/hod/audit-logs']) {
      assert.equal((await api('GET', ep)).status, 401, `Expected 401 unauthenticated for ${ep}`);
    }
    // Public registration endpoints blocked
    assert.equal((await api('POST', '/api/auth/hod/setup', { body: {} })).status, 410);
    assert.equal((await api('POST', '/api/auth/register/student', { body: {} })).status, 403);
    assert.equal((await api('POST', '/api/auth/register/teacher', { body: {} })).status, 403);
  });

  it('03. HOD provisions classes, teachers, subjects, and Teacher login succeeds', async () => {
    assert.equal((await api('POST', '/api/classes', { cookie: state.hodCookie, body: { name: 'B.Tech CSE', section: 'A', department: 'CSE' } })).status, 200);
    assert.equal((await api('POST', '/api/classes', { cookie: state.hodCookie, body: { name: 'B.Tech ECE', section: 'A', department: 'ECE' } })).status, 200);

    const p1 = await api('POST', '/api/professors', {
      cookie: state.hodCookie,
      body: {
        name: 'Prof. Rajesh Singh',
        email: 'cse.prof@aitd.ac.in',
        password: 'TeacherCse#2026',
        designation: 'Professor',
        department: 'CSE',
        teacherId: 'AITD-T-101',
        assignedClasses: ['B.Tech CSE::A'],
        assignedSubjects: ['Data Structures'],
      },
    });
    assert.ok([200, 201].includes(p1.status));
    state.cseTeacherId = p1.json.professor?.id || p1.json.professors?.find((p) => p.email === 'cse.prof@aitd.ac.in')?.id;

    const p2 = await api('POST', '/api/professors', {
      cookie: state.hodCookie,
      body: {
        name: 'Dr. Neha Gupta',
        email: 'ece.prof@aitd.ac.in',
        password: 'TeacherEce#2026',
        designation: 'Assistant Professor',
        department: 'ECE',
        teacherId: 'AITD-T-102',
        assignedClasses: ['B.Tech ECE::A'],
        assignedSubjects: ['Digital Electronics'],
      },
    });
    assert.ok([200, 201].includes(p2.status));
    state.eceTeacherId = p2.json.professor?.id || p2.json.professors?.find((p) => p.email === 'ece.prof@aitd.ac.in')?.id;

    assert.ok([200, 201].includes((await api('POST', '/api/subjects', { cookie: state.hodCookie, body: { name: 'Data Structures', code: 'KCS301', className: 'B.Tech CSE', section: 'A', teacherId: state.cseTeacherId, semester: 'Semester 1' } })).status));
    assert.ok([200, 201].includes((await api('POST', '/api/subjects', { cookie: state.hodCookie, body: { name: 'Digital Electronics', code: 'KEC301', className: 'B.Tech ECE', section: 'A', teacherId: state.eceTeacherId, semester: 'Semester 1' } })).status));

    const t1Login = await api('POST', '/api/auth/login', {
      body: { role: 'teacher', identifier: 'cse.prof@aitd.ac.in', password: 'TeacherCse#2026' },
      ip: '198.51.100.10',
    });
    assert.equal(t1Login.status, 200);
    state.cseTeacherCookie = t1Login.cookie;

    const t2Login = await api('POST', '/api/auth/login', {
      body: { role: 'teacher', identifier: 'AITD-T-102', password: 'TeacherEce#2026' },
      ip: '198.51.100.11',
    });
    assert.equal(t2Login.status, 200);
    state.eceTeacherCookie = t2Login.cookie;

    // Teacher RBAC blocks HOD-only endpoints
    assert.equal((await api('GET', '/api/professors', { cookie: state.cseTeacherCookie })).status, 403);
    assert.equal((await api('GET', '/api/hod/analytics', { cookie: state.cseTeacherCookie })).status, 403);
    assert.equal((await api('GET', '/api/student/dashboard', { cookie: state.cseTeacherCookie })).status, 403);
  });

  it('04. Invalid login attempts trigger progressive lockout (429 + Retry-After) & HOD unlock', async () => {
    const ip = '198.51.100.77';
    assert.equal((await api('POST', '/api/auth/login', { body: { role: 'teacher', identifier: 'ece.prof@aitd.ac.in', password: 'Wrong1!' }, ip })).status, 401);
    assert.equal((await api('POST', '/api/auth/login', { body: { role: 'teacher', identifier: 'ece.prof@aitd.ac.in', password: 'Wrong2!' }, ip })).status, 401);
    const lockRes = await api('POST', '/api/auth/login', { body: { role: 'teacher', identifier: 'ece.prof@aitd.ac.in', password: 'Wrong3!' }, ip });
    assert.equal(lockRes.status, 429);
    assert.ok(Number(lockRes.headers.get('retry-after')) > 0);

    // Even valid password blocked while locked (including via Employee ID alias)
    assert.equal((await api('POST', '/api/auth/login', { body: { role: 'teacher', identifier: 'AITD-T-102', password: 'TeacherEce#2026' }, ip })).status, 429);

    // HOD unlocks account -> valid login succeeds immediately
    assert.equal((await api('POST', '/api/hod/unlock-login', { cookie: state.hodCookie, body: { role: 'teacher', identifier: 'ece.prof@aitd.ac.in' } })).status, 200);
    const ok = await api('POST', '/api/auth/login', { body: { role: 'teacher', identifier: 'ece.prof@aitd.ac.in', password: 'TeacherEce#2026' }, ip });
    assert.equal(ok.status, 200);
    state.eceTeacherCookie = ok.cookie;
  });

  it('05. Student registration by teachers enforces class scope, validation, and auto College ID', async () => {
    // Cross-class registration rejected
    assert.equal(
      (await api('POST', '/api/students', {
        cookie: state.cseTeacherCookie,
        body: { name: 'Unauthorized Student', rollNumber: '099', className: 'B.Tech ECE', section: 'A', password: 'StudentPass#2026' },
      })).status,
      403
    );

    // Invalid email rejected
    assert.equal(
      (await api('POST', '/api/students', {
        cookie: state.cseTeacherCookie,
        body: { name: 'Bad Mail', rollNumber: '098', className: 'B.Tech CSE', section: 'A', email: 'not-an-email' },
      })).status,
      400
    );

    // Valid enrollments sharing roll number 001 across two branches
    const s1 = await api('POST', '/api/students', {
      cookie: state.cseTeacherCookie,
      body: { name: 'Aarav Mishra', rollNumber: '001', className: 'B.Tech CSE', section: 'A', email: 'aarav.e2e@aitd.ac.in', password: 'StudentPass#2026' },
    });
    assert.equal(s1.status, 200);
    state.cseStudentId = s1.json.student.id;
    state.cseCollegeId = s1.json.student.collegeId;
    assert.equal(state.cseCollegeId, '26-CS-001');

    const s2 = await api('POST', '/api/students', {
      cookie: state.eceTeacherCookie,
      body: { name: 'Priya Yadav', rollNumber: '001', className: 'B.Tech ECE', section: 'A', email: 'priya.e2e@aitd.ac.in', password: 'StudentPass#2026' },
    });
    assert.equal(s2.status, 200);
    state.eceStudentId = s2.json.student.id;
    state.eceCollegeId = s2.json.student.collegeId;
    assert.equal(state.eceCollegeId, '26-EC-001');
  });

  it('06. Student login via auto-generated College ID and email; cross-role access denied', async () => {
    const loginCid = await api('POST', '/api/auth/login', {
      body: { role: 'student', identifier: state.cseCollegeId, password: 'StudentPass#2026' },
      ip: '198.51.100.30',
    });
    assert.equal(loginCid.status, 200);
    state.cseStudentCookie = loginCid.cookie;

    const loginEmail = await api('POST', '/api/auth/login', {
      body: { role: 'student', identifier: 'aarav.e2e@aitd.ac.in', password: 'StudentPass#2026' },
      ip: '198.51.100.31',
    });
    assert.equal(loginEmail.status, 200);

    // Wrong role rejected (403 Forbidden or 401 Unauthorized)
    const wrongRole = await api('POST', '/api/auth/login', {
      body: { role: 'teacher', identifier: 'aarav.e2e@aitd.ac.in', password: 'StudentPass#2026' },
      ip: '198.51.100.32',
    });
    assert.ok([401, 403].includes(wrongRole.status), `Expected 401/403 for wrong role, got ${wrongRole.status}`);

    // Student blocked from teacher/HOD routes
    assert.equal((await api('GET', '/api/students', { cookie: state.cseStudentCookie })).status, 403);
    assert.equal((await api('GET', '/api/attendance', { cookie: state.cseStudentCookie })).status, 403);
    assert.equal((await api('GET', '/api/professors', { cookie: state.cseStudentCookie })).status, 403);
  });

  it('07. Attendance marking enforces class/subject scope & prevents duplicates (409)', async () => {
    // Cross-class & cross-subject blocked
    assert.equal(
      (await api('POST', '/api/attendance', {
        cookie: state.cseTeacherCookie,
        body: { date: TODAY, className: 'B.Tech ECE', section: 'A', subject: 'Digital Electronics', lecture: 'Lecture 1', records: [] },
      })).status,
      403
    );
    assert.equal(
      (await api('POST', '/api/attendance', {
        cookie: state.cseTeacherCookie,
        body: { date: TODAY, className: 'B.Tech CSE', section: 'A', subject: 'Digital Electronics', lecture: 'Lecture 1', records: [] },
      })).status,
      403
    );

    // Mark Lecture 1 Absent (0%)
    const a1 = await api('POST', '/api/attendance', {
      cookie: state.cseTeacherCookie,
      body: {
        date: TODAY,
        className: 'B.Tech CSE',
        section: 'A',
        subject: 'Data Structures',
        lecture: 'Lecture 1',
        records: [{ studentId: state.cseStudentId, rollNumber: '001', studentName: 'Aarav Mishra', status: 'Absent' }],
      },
    });
    assert.ok([200, 201].includes(a1.status));
    state.sessionId = a1.json.session?.id || a1.json.id || '';

    // Duplicate session without overwrite MUST return 409 Conflict
    const dup = await api('POST', '/api/attendance', {
      cookie: state.cseTeacherCookie,
      body: {
        date: TODAY,
        className: 'B.Tech CSE',
        section: 'A',
        subject: 'Data Structures',
        lecture: 'Lecture 1',
        records: [{ studentId: state.cseStudentId, rollNumber: '001', studentName: 'Aarav Mishra', status: 'Present' }],
      },
    });
    assert.equal(dup.status, 409);
  });

  it('08. Attendance percentage calculations (0% -> 50% -> 100%) & attendance update via overwrite', async () => {
    const d0 = await api('GET', '/api/student/dashboard', { cookie: state.cseStudentCookie });
    assert.equal(d0.status, 200);
    assert.equal(d0.json.data.overall.percentage, 0);

    // Lecture 2 Present -> 1/2 = 50%
    const a2 = await api('POST', '/api/attendance', {
      cookie: state.cseTeacherCookie,
      body: {
        date: TODAY,
        className: 'B.Tech CSE',
        section: 'A',
        subject: 'Data Structures',
        lecture: 'Lecture 2',
        records: [{ studentId: state.cseStudentId, rollNumber: '001', studentName: 'Aarav Mishra', status: 'Present' }],
      },
    });
    assert.ok([200, 201].includes(a2.status));

    const d50 = await api('GET', '/api/student/dashboard', { cookie: state.cseStudentCookie });
    assert.equal(d50.status, 200);
    assert.equal(d50.json.data.overall.percentage, 50);

    // Update Lecture 1 via overwrite: true -> 2/2 = 100%
    const upd = await api('POST', '/api/attendance', {
      cookie: state.cseTeacherCookie,
      body: {
        date: TODAY,
        className: 'B.Tech CSE',
        section: 'A',
        subject: 'Data Structures',
        lecture: 'Lecture 1',
        overwrite: true,
        records: [{ studentId: state.cseStudentId, rollNumber: '001', studentName: 'Aarav Mishra', status: 'Present' }],
      },
    });
    assert.ok([200, 201].includes(upd.status));

    const d100 = await api('GET', '/api/student/dashboard', { cookie: state.cseStudentCookie });
    assert.equal(d100.status, 200);
    assert.equal(d100.json.data.overall.percentage, 100);
  });

  it('09. Password reset flow enforces rate limit (429), SHA-256 token hashing at rest, and updates credentials', async () => {
    // Per-IP rate limit on forgot-password/request
    const sprayIp = '203.0.113.91';
    let saw429 = false;
    for (let i = 0; i < 16; i++) {
      const r = await api('POST', '/api/auth/forgot-password/request', {
        ip: sprayIp,
        body: { role: 'student', identifier: `nobody${i}@aitd.ac.in` },
      });
      if (r.status === 429) {
        saw429 = true;
        assert.ok(Number(r.headers.get('retry-after')) > 0);
        break;
      }
    }
    assert.equal(saw429, true);

    // Seed an OTP directly into isolated temp database to test verify + reset end-to-end without SMTP
    const dbPath = path.join(tmpDir, 'database.json');
    const rawDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    const stdUser = rawDb.users.find((u) => u.email === 'aarav.e2e@aitd.ac.in');
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = crypto.scryptSync('654321', salt, 32).toString('hex');
    rawDb.passwordResets.push({
      key: `student:${stdUser.id}`,
      type: 'otp',
      userId: stdUser.id,
      email: stdUser.email,
      role: 'student',
      otpHash,
      otpSalt: salt,
      expiresAt: Date.now() + 600_000,
      attempts: 0,
      createdAt: Date.now(),
    });
    fs.writeFileSync(dbPath, JSON.stringify(rawDb, null, 2));
    await startServer();

    const ver = await api('POST', '/api/auth/forgot-password/verify', {
      ip: '203.0.113.92',
      body: { role: 'student', identifier: 'aarav.e2e@aitd.ac.in', otp: '654321' },
    });
    assert.equal(ver.status, 200);
    const resetToken = ver.json.resetToken;
    assert.ok(resetToken);

    const disk = fs.readFileSync(dbPath, 'utf8');
    assert.equal(disk.includes(resetToken), false, 'Plaintext resetToken must not be stored on disk');
    assert.equal(disk.includes(crypto.createHash('sha256').update(resetToken).digest('hex')), true);

    // Invalid token rejected
    assert.equal(
      (await api('POST', '/api/auth/forgot-password/reset', {
        ip: '203.0.113.92',
        body: { role: 'student', identifier: 'aarav.e2e@aitd.ac.in', resetToken: 'invalid-tok', newPassword: 'NewStudentPass#2026', confirmPassword: 'NewStudentPass#2026' },
      })).status,
      403
    );

    // Valid token updates password
    assert.equal(
      (await api('POST', '/api/auth/forgot-password/reset', {
        ip: '203.0.113.92',
        body: { role: 'student', identifier: 'aarav.e2e@aitd.ac.in', resetToken, newPassword: 'NewStudentPass#2026', confirmPassword: 'NewStudentPass#2026' },
      })).status,
      200
    );

    const newLogin = await api('POST', '/api/auth/login', {
      body: { role: 'student', identifier: state.cseCollegeId, password: 'NewStudentPass#2026' },
      ip: '203.0.113.93',
    });
    assert.equal(newLogin.status, 200);
    state.cseStudentCookie = newLogin.cookie;
  });

  it('10. Data persistence survives full server process restart (SIGTERM + respawn)', async () => {
    await startServer();

    // Re-authenticate HOD and verify students + attendance sessions persisted
    const reHod = await api('POST', '/api/auth/login', {
      body: { role: 'hod', identifier: 'hod.e2e@aitd.ac.in', password: 'HodE2ePassword#2026' },
      ip: '198.51.100.40',
    });
    assert.equal(reHod.status, 200);
    state.hodCookie = reHod.cookie;

    const studentsRes = await api('GET', '/api/students', { cookie: state.hodCookie });
    assert.equal(studentsRes.status, 200);
    const list = studentsRes.json.students || studentsRes.json;
    assert.equal(list.length, 2);

    const attRes = await api('GET', '/api/attendance', { cookie: state.hodCookie });
    assert.equal(attRes.status, 200);
    const sessions = attRes.json.sessions || attRes.json.attendance || attRes.json;
    assert.equal(sessions.length, 2);

    const dashAfter = await api('GET', '/api/student/dashboard', { cookie: state.cseStudentCookie });
    assert.equal(dashAfter.status, 200);
    assert.equal(dashAfter.json.data.overall.percentage, 100);
  });

  it('11. Session expiration (expired HMAC token -> 401) and logout revocation (401)', async () => {
    // Craft an expired token signed with dummy/expired payload
    const expiredPayload = Buffer.from(JSON.stringify({ uid: 'u-1', role: 'hod', exp: Date.now() - 60_000 })).toString('base64url');
    const expiredCookie = `aitd_session=${expiredPayload}.invalidsig`;
    assert.equal((await api('GET', '/api/auth/me', { cookie: expiredCookie })).status, 401);

    // Log out active student session -> subsequent request with SAME cookie MUST return 401
    assert.equal((await api('GET', '/api/auth/me', { cookie: state.cseStudentCookie })).status, 200);
    assert.equal((await api('POST', '/api/auth/logout', { cookie: state.cseStudentCookie })).status, 200);
    assert.equal((await api('GET', '/api/auth/me', { cookie: state.cseStudentCookie })).status, 401);
  });

  it('12. CSRF Origin/Referer protection, magic-byte file validation, and clean error status codes', async () => {
    // Cross-origin state-changing request rejected with 403
    assert.equal(
      (await api('POST', '/api/classes', {
        cookie: state.hodCookie,
        headers: { Origin: 'https://evil.example.com' },
        body: { name: 'Bad', section: 'X', department: 'CSE' },
      })).status,
      403
    );
    assert.equal(
      (await api('POST', '/api/classes', {
        cookie: state.hodCookie,
        headers: { Referer: 'https://evil.example.com/attack' },
        body: { name: 'Bad', section: 'X', department: 'CSE' },
      })).status,
      403
    );

    // Re-login student for medical upload magic-byte test
    const sLogin = await api('POST', '/api/auth/login', {
      body: { role: 'student', identifier: state.cseCollegeId, password: 'NewStudentPass#2026' },
      ip: '198.51.100.50',
    });
    assert.equal(sLogin.status, 200);

    // Forged HTML disguised as application/pdf MUST be rejected (400)
    const fakePdfB64 = Buffer.from('<html><script>alert(1)</script></html>', 'utf8').toString('base64');
    const badUpload = await api('POST', '/api/student/medical-requests', {
      cookie: sLogin.cookie,
      body: {
        fromDate: TODAY,
        toDate: TODAY,
        reason: 'Fever',
        fileName: 'forged.pdf',
        fileData: `data:application/pdf;base64,${fakePdfB64}`,
      },
    });
    assert.equal(badUpload.status, 400);

    // Non-existent API resource / route returns clean 404 JSON
    const missing = await api('GET', '/api/non-existent-endpoint-check', { cookie: state.hodCookie });
    assert.equal(missing.status, 404);
  });

  it('13. Mock PostgREST verifies checkSupabaseConnection (19 tables) and write probe safely', async () => {
    const modPath = path.join(ROOT, 'dist', 'test-modules', 'supabaseStore.cjs');
    if (!fs.existsSync(modPath)) {
      const esbuild = require('esbuild');
      fs.mkdirSync(path.dirname(modPath), { recursive: true });
      esbuild.buildSync({
        entryPoints: [path.join(ROOT, 'src/db/supabaseStore.ts')],
        outfile: modPath,
        bundle: true,
        platform: 'node',
        format: 'cjs',
        packages: 'external',
      });
    }
    const supa = require(modPath);
    const revoked = new Map();
    const mockSrv = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (!u.pathname.startsWith('/rest/v1/')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'not found' }));
        return;
      }
      const segs = u.pathname.slice('/rest/v1'.length).split('/').filter(Boolean);
      if (segs.length !== 1) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'PGRST125', message: 'Invalid path' }));
        return;
      }
      const table = segs[0];
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (table === 'revoked_tokens' && req.method === 'POST') {
          const parsed = JSON.parse(body || '{}');
          const rows = Array.isArray(parsed) ? parsed : [parsed];
          for (const r of rows) revoked.set(r.token_hash, r);
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(rows));
          return;
        }
        if (table === 'revoked_tokens' && req.method === 'GET') {
          const eq = u.searchParams.get('token_hash') || '';
          if (eq.startsWith('eq.')) {
            const hit = revoked.get(eq.slice(3));
            const accept = String(req.headers.accept || '');
            if (accept.includes('application/vnd.pgrst.object+json')) {
              res.writeHead(hit ? 200 : 406, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(hit || { message: 'not found' }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(hit ? [hit] : []));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(Array.from(revoked.values())));
          return;
        }
        if (table === 'revoked_tokens' && req.method === 'DELETE') {
          const eq = u.searchParams.get('token_hash') || '';
          const val = eq.startsWith('eq.') ? eq.slice(3) : '';
          revoked.delete(val);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('[]');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('[]');
      });
    });

    await new Promise((r) => mockSrv.listen(0, '127.0.0.1', r));
    const mockPort = mockSrv.address().port;
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      process.env.SUPABASE_URL = `http://127.0.0.1:${mockPort}`;
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.dummy_sig';
      const health = await supa.checkSupabaseConnection();
      assert.equal(health.connected, true);
      assert.equal(health.schemaReady, true);
      assert.equal(health.tablesChecked, 19);
      assert.deepEqual(health.missingTables || [], []);
      const probe = await supa.runSupabaseWriteProbe();
      assert.equal(probe.success, true);
      assert.equal(probe.cleanedUp, true);
      assert.equal(revoked.size, 0, 'Write probe must clean up its synthetic row');
    } finally {
      if (prevUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      await new Promise((r) => mockSrv.close(r));
    }
  });

  it('14. Attendance correction request workflow (submit -> approve -> audit log recorded)', async () => {
    // Re-login CSE teacher after restart
    const tLogin = await api('POST', '/api/auth/login', {
      body: { role: 'teacher', identifier: 'cse.prof@aitd.ac.in', password: 'TeacherCse#2026' },
      ip: '198.51.100.60',
    });
    assert.equal(tLogin.status, 200);
    state.cseTeacherCookie = tLogin.cookie;

    const sLogin = await api('POST', '/api/auth/login', {
      body: { role: 'student', identifier: state.cseCollegeId, password: 'NewStudentPass#2026' },
      ip: '198.51.100.61',
    });
    assert.equal(sLogin.status, 200);

    // Mark Lecture 3 Absent -> 2/3 = 66.7%
    const a3 = await api('POST', '/api/attendance', {
      cookie: state.cseTeacherCookie,
      body: {
        date: TODAY,
        className: 'B.Tech CSE',
        section: 'A',
        subject: 'Data Structures',
        lecture: 'Lecture 3',
        records: [{ studentId: state.cseStudentId, rollNumber: '001', studentName: 'Aarav Mishra', status: 'Absent' }],
      },
    });
    assert.ok([200, 201].includes(a3.status));
    const lec3Id = a3.json.session?.id || a3.json.id;

    // Student submits attendance correction request
    const cr = await api('POST', '/api/student/corrections', {
      cookie: sLogin.cookie,
      body: {
        sessionId: lec3Id,
        date: TODAY,
        subject: 'Data Structures',
        lecture: 'Lecture 3',
        currentStatus: 'Absent',
        requestedStatus: 'Present',
        reason: 'Attended extra accessibility lab session',
      },
    });
    assert.ok([200, 201].includes(cr.status), `Correction create failed: ${cr.text}`);
    const corrId = cr.json.request?.id || cr.json.correction?.id || cr.json.id;
    assert.ok(corrId);

    // Unassigned ECE teacher CANNOT approve CSE student's correction
    const eceLogin = await api('POST', '/api/auth/login', {
      body: { role: 'teacher', identifier: 'ece.prof@aitd.ac.in', password: 'TeacherEce#2026' },
      ip: '198.51.100.62',
    });
    assert.equal(
      (await api('PUT', `/api/corrections/${corrId}/review`, {
        cookie: eceLogin.cookie,
        body: { status: 'Approved', note: 'Cross-class attempt' },
      })).status,
      403
    );

    // Assigned CSE teacher approves correction -> percentage returns to 100%
    const appr = await api('PUT', `/api/corrections/${corrId}/review`, {
      cookie: state.cseTeacherCookie,
      body: { status: 'Approved', note: 'Verified lab roster' },
    });
    assert.equal(appr.status, 200);

    const dash = await api('GET', '/api/student/dashboard', { cookie: sLogin.cookie });
    assert.equal(dash.status, 200);
    assert.equal(dash.json.data.overall.percentage, 100);

    // HOD audit logs record the activity
    const logs = await api('GET', '/api/hod/audit-logs', { cookie: state.hodCookie });
    assert.equal(logs.status, 200);
    const items = logs.json.logs || logs.json.auditLogs || logs.json;
    assert.ok(Array.isArray(items) && items.length > 0);
  });
});
