/**
 * AITD Attendance Manager — Comprehensive Automated Audit & Regression Suite
 *
 * Runs completely isolated against the compiled `dist/server.cjs` using a
 * temporary DATA_DIR in /tmp (never modifies production Supabase or data/database.json).
 *
 * Usage:
 *   npm run build && node tests/master-audit.test.mjs
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';

const TMP_DIR = `/tmp/aitd_master_audit_${process.pid}`;
const UNIT_DIR = path.join(TMP_DIR, 'unit');
const NO_SECRET_DIR = path.join(TMP_DIR, 'no_secret');
const E2E_DIR = path.join(TMP_DIR, 'e2e');
const P1_BUNDLE = path.join(TMP_DIR, 'phase1Security.cjs');
const CSV_BUNDLE = path.join(TMP_DIR, 'exportReports.cjs');
const PORT = 3098;
const BASE = `http://127.0.0.1:${PORT}`;
const BOOTSTRAP_SECRET = 'aitd-master-audit-bootstrap-secret-2026';

// Valid 1x1 transparent PNG
const VALID_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
// Valid minimal PDF header (%PDF-1.4\n%%EOF)
const VALID_PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF').toString('base64')}`;
// Disguised HTML/script masquerading as PNG
const FAKE_PNG_HTML = `data:image/png;base64,${Buffer.from('<html><body>not-a-png</body></html>').toString('base64')}`;

const results = [];
let perfMetrics = {};

async function test(category, name, fn) {
  const start = Date.now();
  try {
    await fn();
    const ms = Date.now() - start;
    results.push({ category, name, ok: true, ms });
    console.log(`PASS [${category}] ${name} (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - start;
    results.push({ category, name, ok: false, ms, err: String(err?.message || err) });
    console.error(`FAIL [${category}] ${name} (${ms}ms) -> ${err?.message || err}`);
  }
}

let activeChild = null;
async function stopServer() {
  if (!activeChild) return;
  const child = activeChild;
  activeChild = null;
  if (child.exitCode === null) {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {}
        resolve();
      }, 3000);
      child.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

async function startServer(dataDir, extraEnv = {}) {
  await stopServer();
  fs.mkdirSync(dataDir, { recursive: true });
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (
      k.startsWith('SUPABASE_') ||
      k.startsWith('VITE_SUPABASE_') ||
      k === 'HOD_BOOTSTRAP_SECRET' ||
      k.startsWith('HOD_DEFAULT_') ||
      k.startsWith('SMTP_')
    ) {
      delete env[k];
    }
  }
  Object.assign(env, {
    NODE_ENV: 'production',
    PORT: String(PORT),
    DATA_DIR: dataDir,
    SESSION_SECRET: 'aitd-master-audit-session-secret-2026-deterministic',
    ...extraEnv,
  });

  let logs = '';
  const child = spawn(process.execPath, ['dist/server.cjs'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => {
    logs += d.toString();
  });
  child.stderr.on('data', (d) => {
    logs += d.toString();
  });
  activeChild = child;

  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early (${child.exitCode}): ${logs.slice(-500)}`);
    }
    try {
      const r = await fetch(`${BASE}/api/auth/hod/status`);
      if (r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Server failed to become ready. Logs: ${logs.slice(-500)}`);
}

async function req(method, urlPath, { body, cookie, ip, headers: extraHeaders } = {}) {
  const headers = { ...(extraHeaders || {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;
  if (ip) headers['X-Forwarded-For'] = ip;
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie
    ? res.headers.getSetCookie()
    : res.headers.get('set-cookie')
    ? [res.headers.get('set-cookie')]
    : [];
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return {
    status: res.status,
    headers: res.headers,
    cookie: (setCookie[0] || '').split(';')[0],
    setCookie,
    json,
    text,
  };
}

try {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(UNIT_DIR, { recursive: true });

  execSync(
    `npx esbuild src/server/phase1Security.ts --bundle --platform=node --format=cjs --outfile=${P1_BUNDLE}`,
    { stdio: 'pipe' }
  );
  execSync(
    `npx esbuild src/utils/exportReports.ts --bundle --platform=node --format=cjs --external:jspdf --external:jspdf-autotable --outfile=${CSV_BUNDLE}`,
    { stdio: 'pipe' }
  );

  const reqCjs = createRequire(import.meta.url);
  const p1 = reqCjs(P1_BUNDLE);
  const exp = reqCjs(CSV_BUNDLE);

  // ==================== 1. UNIT TESTS ====================
  await test('UNIT', 'Progressive lockout thresholds (3->1m, 6->10m, 9->1h, 12+->24h)', async () => {
    assert.equal(p1.computeProgressiveLockoutMs(1), 0);
    assert.equal(p1.computeProgressiveLockoutMs(2), 0);
    assert.equal(p1.computeProgressiveLockoutMs(3), 60_000);
    assert.equal(p1.computeProgressiveLockoutMs(6), 600_000);
    assert.equal(p1.computeProgressiveLockoutMs(9), 3_600_000);
    assert.equal(p1.computeProgressiveLockoutMs(12), 86_400_000);
    assert.equal(p1.computeProgressiveLockoutMs(20), 86_400_000);
  });

  await test('UNIT', 'Time-window lockout escalation, non-extension while locked, and 48h stale decay', async () => {
    const mgr = p1.createLoginSecurityManager({
      useSupabase: false,
      dataDir: UNIT_DIR,
      getHashSecret: () => 'unit-key-2026',
    });
    let t = Date.now();
    const ip = '198.51.100.1';
    const id = 'faculty@aitd.ac.in';

    assert.equal((await mgr.recordFailedLogin('teacher', id, ip, t)).locked, false);
    assert.equal((await mgr.recordFailedLogin('teacher', id, ip, t + 1000)).locked, false);
    const f3 = await mgr.recordFailedLogin('teacher', id, ip, t + 2000);
    assert.equal(f3.locked, true);
    assert.equal(f3.retryAfterSeconds, 60);

    const during = await mgr.recordFailedLogin('teacher', id, ip, t + 15_000);
    assert.equal(during.lockedUntil, f3.lockedUntil);
    assert.equal(during.failedAttempts, 3);

    t = f3.lockedUntil + 1000;
    await mgr.recordFailedLogin('teacher', id, ip, t);
    await mgr.recordFailedLogin('teacher', id, ip, t + 1000);
    const f6 = await mgr.recordFailedLogin('teacher', id, ip, t + 2000);
    assert.equal(f6.retryAfterSeconds, 600);

    t = f6.lockedUntil + 10 * 60_000;
    await mgr.recordFailedLogin('teacher', id, ip, t);
    await mgr.recordFailedLogin('teacher', id, ip, t + 1000);
    const f9 = await mgr.recordFailedLogin('teacher', id, ip, t + 2000);
    assert.equal(f9.retryAfterSeconds, 3600);

    t = f9.lockedUntil + 1000;
    await mgr.recordFailedLogin('teacher', id, ip, t);
    await mgr.recordFailedLogin('teacher', id, ip, t + 1000);
    const f12 = await mgr.recordFailedLogin('teacher', id, ip, t + 2000);
    assert.equal(f12.retryAfterSeconds, 86400);

    const afterDecay = f12.lockedUntil + 49 * 60 * 60 * 1000;
    const chk = await mgr.checkLoginAllowed('teacher', id, ip, afterDecay);
    assert.equal(chk.allowed, true);
    assert.equal(chk.failedAttempts, 0);
  });

  await test('UNIT', 'Anti-DoS per-IP cap (20 fails/15m) halts spray without locking victim account', async () => {
    const mgr = p1.createLoginSecurityManager({
      useSupabase: false,
      dataDir: path.join(UNIT_DIR, 'spray'),
      getHashSecret: () => 'unit-key-2026',
    });
    const t = Date.now();
    for (let i = 0; i < 19; i++) {
      await mgr.recordFailedLogin('student', `decoy${i}@aitd.ac.in`, '203.0.113.99', t + i * 100);
    }
    const res = await mgr.recordFailedLogin('student', 'innocent@aitd.ac.in', '203.0.113.99', t + 5000);
    assert.equal(res.locked, true);
    assert.equal(res.reason, 'ip_rate_limited');
    const victimChk = await mgr.checkLoginAllowed('student', 'innocent@aitd.ac.in', '203.0.113.10', t + 5100);
    assert.equal(victimChk.allowed, true);
    assert.equal(victimChk.failedAttempts, 0);
  });

  await test('UNIT', 'doesRecordMatchStudent enforces strict studentId and legacy 3-tuple fallback', async () => {
    const cse = { id: 's1', collegeId: '26-CS-001', rollNumber: '001', className: 'B.Tech CSE', section: 'A' };
    const ece = { id: 's2', collegeId: '26-EC-001', rollNumber: '001', className: 'B.Tech ECE', section: 'A' };
    assert.equal(p1.doesRecordMatchStudent({ studentId: 's1', rollNumber: '001' }, cse), true);
    assert.equal(p1.doesRecordMatchStudent({ studentId: 's1', rollNumber: '001' }, ece), false);
    assert.equal(p1.doesRecordMatchStudent({ rollNumber: '001', className: 'B.Tech CSE' }, cse), false);
    assert.equal(p1.doesRecordMatchStudent({ rollNumber: '001', className: 'B.Tech CSE', section: 'A' }, cse), true);
    assert.equal(p1.doesRecordMatchStudent({ rollNumber: '001', className: 'B.Tech CSE', section: 'A' }, ece), false);
  });

  await test('UNIT', 'isNotificationVisibleToUser seals legacy dual-field targeted rows', async () => {
    assert.equal(p1.isNotificationVisibleToUser({ recipientUserId: 'u1', recipientRole: 'student' }, { id: 'u1', role: 'student' }), true);
    assert.equal(p1.isNotificationVisibleToUser({ recipientUserId: 'u1', recipientRole: 'student' }, { id: 'u2', role: 'student' }), false);
    assert.equal(p1.isNotificationVisibleToUser({ recipientRole: 'student' }, { id: 'u2', role: 'student' }), true);
  });

  await test('UNIT', 'validateTeacherAssignmentList blocks all wildcard tokens', async () => {
    for (const bad of [['*'], ['**'], ['all'], ['ANY'], ['*::*'], ['B.Tech CSE::*'], ['B.Tech CSE::all']]) {
      assert.equal(p1.validateTeacherAssignmentList(bad, 'assignedClasses').valid, false);
    }
    assert.equal(p1.validateTeacherAssignmentList(['B.Tech CSE::A'], 'assignedClasses').valid, true);
  });

  await test('UNIT', 'neutralizeCsvCell prefixes formula injection payloads safely', async () => {
    assert.equal(exp.neutralizeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
    assert.equal(exp.neutralizeCsvCell('+1+1'), "'+1+1");
    assert.equal(exp.neutralizeCsvCell('-10'), "'-10");
    assert.equal(exp.neutralizeCsvCell('@HYPERLINK'), "'@HYPERLINK");
    assert.equal(exp.neutralizeCsvCell('\tcmd'), "'\tcmd");
    assert.equal(exp.neutralizeCsvCell('Aarav Sharma'), 'Aarav Sharma');
    assert.equal(exp.neutralizeCsvCell(87.5), '87.5');
  });

  // ==================== 2. BOOTSTRAP FAIL-CLOSED ====================
  await test('SECURITY', 'Initial HOD bootstrap fails closed (503) when HOD_BOOTSTRAP_SECRET is unset', async () => {
    await startServer(NO_SECRET_DIR);
    const st = await req('GET', '/api/auth/hod/status');
    assert.equal(st.status, 200);
    assert.equal(st.json.bootstrapSecretConfigured, false);
    const r = await req('POST', '/api/auth/hod/register', {
      body: {
        name: 'Dr. Bootstrap Test',
        email: 'hod@aitd.ac.in',
        mobileNumber: '9876543210',
        department: 'CSE',
        employeeId: 'HOD-01',
        password: 'HodPassword#2026',
        confirmPassword: 'HodPassword#2026',
      },
    });
    assert.equal(r.status, 503);
  });

  // ==================== 3. MAIN E2E SERVER ====================
  await startServer(E2E_DIR, { HOD_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET });

  await test('SECURITY', 'Security headers present including conditional HSTS and no X-Frame-Options', async () => {
    const r = await req('GET', '/api/health', { headers: { 'X-Forwarded-Proto': 'https' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(r.headers.get('x-permitted-cross-domain-policies'), 'none');
    assert.ok(String(r.headers.get('strict-transport-security') || '').includes('max-age=31536000'));
    assert.equal(r.headers.get('x-frame-options'), null, 'Iframe preview requires omitting X-Frame-Options');
  });

  await test('SECURITY', 'Public registration endpoints disabled (legacy setup 410, student/teacher 403)', async () => {
    assert.equal((await req('POST', '/api/auth/hod/setup', { body: {} })).status, 410);
    assert.equal((await req('POST', '/api/auth/register/student', { body: {} })).status, 403);
    assert.equal((await req('POST', '/api/auth/register/teacher', { body: {} })).status, 403);
  });

  await test('SECURITY', 'HOD registration secret gating, role-injection block, and post-bootstrap lock', async () => {
    const base = {
      name: 'Dr. Primary HOD',
      email: 'hod1@aitd.ac.in',
      mobileNumber: '9876543210',
      department: 'Computer Science',
      employeeId: 'AITD-HOD-001',
      password: 'HodPassword#2026',
      confirmPassword: 'HodPassword#2026',
    };
    assert.equal((await req('POST', '/api/auth/hod/register', { body: base, ip: '198.51.100.2' })).status, 403);
    assert.equal((await req('POST', '/api/auth/hod/register', { body: { ...base, setupSecret: 'bad' }, ip: '198.51.100.2' })).status, 403);
    assert.equal((await req('POST', '/api/auth/hod/register', { body: { ...base, setupSecret: BOOTSTRAP_SECRET, role: 'hod' }, ip: '198.51.100.2' })).status, 403);
    assert.equal((await req('POST', '/api/auth/hod/register', { body: { ...base, setupSecret: BOOTSTRAP_SECRET }, ip: '198.51.100.2' })).status, 201);
    assert.equal(
      (await req('POST', '/api/auth/hod/register', {
        body: { ...base, email: 'rogue@aitd.ac.in', employeeId: 'AITD-HOD-999', setupSecret: BOOTSTRAP_SECRET },
        ip: '198.51.100.3',
      })).status,
      403
    );
  });

  let hod1Cookie = '';
  await test('HOD', 'HOD login works via official email & Employee ID; session cookie is HttpOnly', async () => {
    const r1 = await req('POST', '/api/auth/login', {
      body: { role: 'hod', identifier: 'hod1@aitd.ac.in', password: 'HodPassword#2026' },
      ip: '198.51.100.5',
    });
    assert.equal(r1.status, 200);
    assert.ok(r1.setCookie.some((c) => c.toLowerCase().includes('httponly')));
    hod1Cookie = r1.cookie;

    const r2 = await req('POST', '/api/auth/login', {
      body: { role: 'hod', identifier: 'AITD-HOD-001', password: 'HodPassword#2026' },
      ip: '198.51.100.5',
    });
    assert.equal(r2.status, 200);
  });

  await test('SECURITY', 'CSRF protection blocks cross-site Origin and cross-site Referer on cookie mutations', async () => {
    const rOrig = await req('POST', '/api/classes', {
      cookie: hod1Cookie,
      headers: { Origin: 'https://evil.example.com' },
      body: { name: 'Evil Class', section: 'X' },
    });
    assert.equal(rOrig.status, 403);

    const rRef = await req('POST', '/api/classes', {
      cookie: hod1Cookie,
      headers: { Referer: 'https://evil.example.com/attack.html' },
      body: { name: 'Evil Class', section: 'X' },
    });
    assert.equal(rRef.status, 403);
  });

  await test('HOD', 'One-time hashed HOD invitation lifecycle (create, email-lock, consume, replay block, revoke)', async () => {
    const inv = await req('POST', '/api/hod/invitations', {
      cookie: hod1Cookie,
      body: { invitedEmail: 'hod2@aitd.ac.in', department: 'Electronics', ttlHours: 24 },
    });
    assert.equal(inv.status, 201);
    const code = inv.json.inviteCode;
    assert.ok(code && code.startsWith('AITD-HOD-'));

    // Ensure raw code is NEVER written to disk (only SHA-256 hash)
    const invFile = fs.readFileSync(path.join(E2E_DIR, '.hod_invitations.json'), 'utf8');
    assert.equal(invFile.includes(code), false, 'Raw invitation code must not be stored');
    assert.equal(invFile.includes(crypto.createHash('sha256').update(code).digest('hex')), true);

    assert.equal(
      (await req('POST', '/api/auth/hod/register', {
        ip: '198.51.100.6',
        body: {
          name: 'Wrong Email',
          email: 'wrong@aitd.ac.in',
          mobileNumber: '9876500001',
          department: 'ECE',
          employeeId: 'AITD-HOD-002',
          password: 'Hod2Password#2026',
          confirmPassword: 'Hod2Password#2026',
          inviteCode: code,
        },
      })).status,
      403
    );

    assert.equal(
      (await req('POST', '/api/auth/hod/register', {
        ip: '198.51.100.6',
        body: {
          name: 'Dr. Secondary HOD',
          email: 'hod2@aitd.ac.in',
          mobileNumber: '9876500002',
          department: 'ECE',
          employeeId: 'AITD-HOD-002',
          password: 'Hod2Password#2026',
          confirmPassword: 'Hod2Password#2026',
          inviteCode: code,
        },
      })).status,
      201
    );

    // Replay rejected
    assert.equal(
      (await req('POST', '/api/auth/hod/register', {
        ip: '198.51.100.6',
        body: {
          name: 'Replay HOD',
          email: 'hod2@aitd.ac.in',
          mobileNumber: '9876500003',
          department: 'ECE',
          employeeId: 'AITD-HOD-003',
          password: 'Hod3Password#2026',
          confirmPassword: 'Hod3Password#2026',
          inviteCode: code,
        },
      })).status,
      403
    );

    // Revocation
    const inv2 = await req('POST', '/api/hod/invitations', { cookie: hod1Cookie, body: { ttlHours: 12 } });
    assert.equal(inv2.status, 201);
    assert.equal((await req('DELETE', `/api/hod/invitations/${inv2.json.invitation.id}`, { cookie: hod1Cookie })).status, 200);
    assert.equal(
      (await req('POST', '/api/auth/hod/register', {
        ip: '198.51.100.7',
        body: {
          name: 'Revoked HOD',
          email: 'hod4@aitd.ac.in',
          mobileNumber: '9876500004',
          department: 'Civil',
          employeeId: 'AITD-HOD-004',
          password: 'Hod4Password#2026',
          confirmPassword: 'Hod4Password#2026',
          inviteCode: inv2.json.inviteCode,
        },
      })).status,
      403
    );
  });

  await test('SECURITY', 'HTTP progressive lockout, alias lock, restart persistence, and HOD unlock-login', async () => {
    const ip = '198.51.100.77';
    assert.equal((await req('POST', '/api/auth/login', { body: { role: 'hod', identifier: 'hod2@aitd.ac.in', password: 'bad1' }, ip })).status, 401);
    assert.equal((await req('POST', '/api/auth/login', { body: { role: 'hod', identifier: 'hod2@aitd.ac.in', password: 'bad2' }, ip })).status, 401);
    const r3 = await req('POST', '/api/auth/login', { body: { role: 'hod', identifier: 'hod2@aitd.ac.in', password: 'bad3' }, ip });
    assert.equal(r3.status, 429);
    assert.ok(Number(r3.headers.get('retry-after')) >= 55);
    const lockUntil = r3.json.lockedUntil;

    const r4 = await req('POST', '/api/auth/login', { body: { role: 'hod', identifier: 'hod2@aitd.ac.in', password: 'bad4' }, ip });
    assert.equal(r4.status, 429);
    assert.equal(r4.json.lockedUntil, lockUntil);

    // Alias lock (Employee ID)
    assert.equal((await req('POST', '/api/auth/login', { body: { role: 'hod', identifier: 'AITD-HOD-002', password: 'Hod2Password#2026' }, ip })).status, 429);

    // Persist across restart
    await startServer(E2E_DIR, { HOD_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET });
    assert.equal((await req('POST', '/api/auth/login', { body: { role: 'hod', identifier: 'hod2@aitd.ac.in', password: 'Hod2Password#2026' }, ip })).status, 429);

    // HOD unlock restores login immediately
    assert.equal((await req('POST', '/api/hod/unlock-login', { cookie: hod1Cookie, body: { role: 'hod', identifier: 'hod2@aitd.ac.in' } })).status, 200);
    assert.equal((await req('POST', '/api/auth/login', { body: { role: 'hod', identifier: 'hod2@aitd.ac.in', password: 'Hod2Password#2026' }, ip })).status, 200);
  });

  await test('SECURITY', 'Password recovery endpoints enforce per-IP rate limiting (429 + Retry-After)', async () => {
    const sprayIp = '203.0.113.55';
    let hit429 = false;
    for (let i = 0; i < 12; i++) {
      const r = await req('POST', '/api/auth/forgot-password/request', {
        ip: sprayIp,
        body: { role: 'student', identifier: `unknown${i}@aitd.ac.in` },
      });
      if (r.status === 429) {
        assert.ok(Number(r.headers.get('retry-after')) > 0);
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'Expected 429 rate limit on forgot-password/request');

    // Verify OTP reset token is hashed at rest (seed OTP record in temp DB and verify via API)
    const dbPath = path.join(E2E_DIR, 'database.json');
    const rawDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    const hod2 = rawDb.users.find((u) => u.email === 'hod2@aitd.ac.in');
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = crypto.scryptSync('123456', otpSalt, 32).toString('hex');
    rawDb.passwordResets.push({
      key: `hod:${hod2.id}`,
      type: 'otp',
      userId: hod2.id,
      email: hod2.email,
      role: 'hod',
      otpHash,
      otpSalt,
      expiresAt: Date.now() + 600_000,
      attempts: 0,
      createdAt: Date.now(),
    });
    fs.writeFileSync(dbPath, JSON.stringify(rawDb, null, 2));
    await startServer(E2E_DIR, { HOD_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET });

    const ver = await req('POST', '/api/auth/forgot-password/verify', {
      ip: '203.0.113.56',
      body: { role: 'hod', identifier: 'hod2@aitd.ac.in', otp: '123456' },
    });
    assert.equal(ver.status, 200);
    const rawResetToken = ver.json.resetToken;
    assert.ok(rawResetToken);

    const diskAfter = fs.readFileSync(dbPath, 'utf8');
    assert.equal(diskAfter.includes(rawResetToken), false, 'Plaintext resetToken must NOT be persisted in DB');
    assert.equal(diskAfter.includes(crypto.createHash('sha256').update(rawResetToken).digest('hex')), true);

    // Invalid token rejected; valid token resets password
    assert.equal(
      (await req('POST', '/api/auth/forgot-password/reset', {
        ip: '203.0.113.56',
        body: { role: 'hod', identifier: 'hod2@aitd.ac.in', resetToken: 'wrong-token', newPassword: 'Hod2NewPass#2026', confirmPassword: 'Hod2NewPass#2026' },
      })).status,
      403
    );
    assert.equal(
      (await req('POST', '/api/auth/forgot-password/reset', {
        ip: '203.0.113.56',
        body: { role: 'hod', identifier: 'hod2@aitd.ac.in', resetToken: rawResetToken, newPassword: 'Hod2Password#2026', confirmPassword: 'Hod2Password#2026' },
      })).status,
      200
    );
  });

  // ==================== 4. HOD / TEACHER / PROFESSOR / STUDENT WORKFLOWS ====================
  let cseProfId = '';
  let eceTeacherId = '';
  let cseProfCookie = '';
  let eceTeacherCookie = '';
  let cseStudentId = '';
  let cseCollegeId = '';
  let eceStudentId = '';
  let eceStudentTempId = '';
  let cseStudentCookie = '';
  let eceStudentCookie = '';

  await test('HOD', 'Class, subject, settings, teacher CRUD, wildcard & strict email validation', async () => {
    assert.equal((await req('POST', '/api/classes', { cookie: hod1Cookie, body: { name: 'B.Tech CSE', section: 'A', department: 'CSE' } })).status, 200);
    assert.equal((await req('POST', '/api/classes', { cookie: hod1Cookie, body: { name: 'B.Tech ECE', section: 'A', department: 'ECE' } })).status, 200);

    // Settings update
    const sRes = await req('PUT', '/api/hod/settings', {
      cookie: hod1Cookie,
      body: {
        academicYear: '2026-27',
        defaultAdmissionYear: '26',
        attendanceThreshold: 75,
        branchCodes: { 'B.TECH CSE': 'CS', 'B.TECH ECE': 'EC', 'CSE': 'CS', 'ECE': 'EC' },
      },
    });
    assert.equal(sRes.status, 200, `settings failed: ${sRes.text}`);

    // Invalid email rejected by stricter regex
    assert.equal(
      (await req('POST', '/api/professors', {
        cookie: hod1Cookie,
        body: { name: 'Bad Email', email: 'bad@invalid', password: 'Password#2026', teacherId: 'T-BAD', assignedClasses: ['B.Tech CSE::A'] },
      })).status,
      400
    );

    // Wildcards rejected
    assert.equal(
      (await req('POST', '/api/professors', {
        cookie: hod1Cookie,
        body: { name: 'Wild', email: 'wild@aitd.ac.in', password: 'Password#2026', teacherId: 'T-W1', assignedClasses: ['*'] },
      })).status,
      400
    );

    const p1Res = await req('POST', '/api/professors', {
      cookie: hod1Cookie,
      body: {
        name: 'Prof. CSE Lead',
        email: 'prof.cse@aitd.ac.in',
        password: 'ProfPassword#2026',
        designation: 'Professor',
        department: 'CSE',
        teacherId: 'AITD-T-CSE1',
        assignedClasses: ['B.Tech CSE::A'],
        assignedSubjects: ['Data Structures'],
      },
    });
    assert.ok([200, 201].includes(p1Res.status));
    cseProfId = p1Res.json.professor?.id || p1Res.json.professors?.find((p) => p.email === 'prof.cse@aitd.ac.in')?.id;

    const p2Res = await req('POST', '/api/professors', {
      cookie: hod1Cookie,
      body: {
        name: 'Dr. ECE Faculty',
        email: 'fac.ece@aitd.ac.in',
        password: 'EcePassword#2026',
        designation: 'Assistant Professor',
        department: 'ECE',
        teacherId: 'AITD-T-ECE1',
        assignedClasses: ['B.Tech ECE::A'],
        assignedSubjects: ['Signals'],
      },
    });
    assert.ok([200, 201].includes(p2Res.status));
    eceTeacherId = p2Res.json.professor?.id || p2Res.json.professors?.find((p) => p.email === 'fac.ece@aitd.ac.in')?.id;

    // Cross-role duplicate employeeId rejected
    assert.ok(
      [400, 409].includes(
        (await req('POST', '/api/professors', {
          cookie: hod1Cookie,
          body: { name: 'Dup', email: 'dup@aitd.ac.in', password: 'Password#2026', teacherId: 'AITD-HOD-001', assignedClasses: ['B.Tech CSE::A'] },
        })).status
      )
    );

    // Create subjects & teaching assignment
    assert.ok([200, 201].includes((await req('POST', '/api/subjects', { cookie: hod1Cookie, body: { name: 'Data Structures', code: 'KCS301', className: 'B.Tech CSE', section: 'A', teacherId: cseProfId, semester: 'Semester 1' } })).status));
    assert.ok([200, 201].includes((await req('POST', '/api/subjects', { cookie: hod1Cookie, body: { name: 'Signals', code: 'KEC301', className: 'B.Tech ECE', section: 'A', teacherId: eceTeacherId, semester: 'Semester 1' } })).status));
    assert.equal((await req('POST', '/api/hod/assignments', { cookie: hod1Cookie, body: { teacherId: cseProfId, className: '*', section: 'A', subject: 'Data Structures', period: 'Period 1', timeSlot: '09:00-10:00' } })).status, 400);
    assert.ok([200, 201].includes((await req('POST', '/api/hod/assignments', { cookie: hod1Cookie, body: { teacherId: cseProfId, className: 'B.Tech CSE', section: 'A', subject: 'Data Structures', period: 'Period 1', timeSlot: '09:00-10:00' } })).status));
  });

  await test('TEACHER', 'Professor blocked from /api/professors* (403) and cross-class student/attendance mutations', async () => {
    const lp = await req('POST', '/api/auth/login', { body: { role: 'teacher', identifier: 'prof.cse@aitd.ac.in', password: 'ProfPassword#2026' }, ip: '198.51.100.20' });
    assert.equal(lp.status, 200);
    cseProfCookie = lp.cookie;

    const le = await req('POST', '/api/auth/login', { body: { role: 'teacher', identifier: 'fac.ece@aitd.ac.in', password: 'EcePassword#2026' }, ip: '198.51.100.21' });
    assert.equal(le.status, 200);
    eceTeacherCookie = le.cookie;

    // Professor RBAC strict enforcement
    assert.equal((await req('GET', '/api/professors', { cookie: cseProfCookie })).status, 403);
    assert.equal((await req('POST', '/api/professors', { cookie: cseProfCookie, body: { name: 'X' } })).status, 403);
    assert.equal((await req('PUT', `/api/professors/${cseProfId}`, { cookie: cseProfCookie, body: { assignedClasses: ['B.Tech ECE::A'] } })).status, 403);
    assert.equal((await req('DELETE', `/api/professors/${eceTeacherId}`, { cookie: cseProfCookie })).status, 403);

    // Teacher cannot update own designation or privileges
    assert.equal((await req('PUT', '/api/profile', { cookie: eceTeacherCookie, body: { designation: 'Professor' } })).status, 403);
    assert.equal((await req('PUT', '/api/profile', { cookie: eceTeacherCookie, body: { assignedClasses: ['B.Tech CSE::A'] } })).status, 403);

    // Cross-class student enrollment rejected
    assert.equal(
      (await req('POST', '/api/students', {
        cookie: cseProfCookie,
        body: { name: 'Rogue', rollNumber: '999', className: 'B.Tech ECE', section: 'A', password: 'StudentPassword#2026' },
      })).status,
      403
    );

    // Invalid student email rejected
    assert.equal(
      (await req('POST', '/api/students', {
        cookie: cseProfCookie,
        body: { name: 'BadMail', rollNumber: '099', className: 'B.Tech CSE', section: 'A', email: 'bad@host' },
      })).status,
      400
    );

    // Valid enrollments with IDENTICAL rollNumber '001' across CSE and ECE
    const s1 = await req('POST', '/api/students', {
      cookie: cseProfCookie,
      body: { name: 'Aarav CSE', rollNumber: '001', className: 'B.Tech CSE', section: 'A', email: 'aarav.cse@aitd.ac.in', password: 'StudentPassword#2026' },
    });
    assert.equal(s1.status, 200);
    cseStudentId = s1.json.student.id;
    cseCollegeId = s1.json.student.collegeId;
    assert.equal(cseCollegeId, '26-CS-001');

    const s2 = await req('POST', '/api/students', {
      cookie: eceTeacherCookie,
      body: { name: 'Diya ECE', rollNumber: '001', className: 'B.Tech ECE', section: 'A', email: 'diya.ece@aitd.ac.in', password: 'StudentPassword#2026' },
    });
    assert.equal(s2.status, 200);
    eceStudentId = s2.json.student.id;

    // Temporary student with NO history (for hard-delete vs archive verification)
    const s3 = await req('POST', '/api/students', {
      cookie: eceTeacherCookie,
      body: { name: 'Temp ECE', rollNumber: '002', className: 'B.Tech ECE', section: 'A', email: 'temp.ece@aitd.ac.in', password: 'StudentPassword#2026' },
    });
    assert.equal(s3.status, 200);
    eceStudentTempId = s3.json.student.id;

    // Cross-class edit & delete blocked
    assert.equal((await req('PUT', `/api/students/${eceStudentId}`, { cookie: cseProfCookie, body: { name: 'Hijacked' } })).status, 403);
    assert.equal((await req('DELETE', `/api/students/${eceStudentId}`, { cookie: cseProfCookie })).status, 403);
  });

  const today = new Date().toISOString().slice(0, 10);
  await test('TEACHER', 'Attendance marking, duplicate 409, overwrite, cross-class/subject 403, calculation accuracy', async () => {
    // Cross-class attendance rejected
    assert.equal(
      (await req('POST', '/api/attendance', {
        cookie: cseProfCookie,
        body: { date: today, className: 'B.Tech ECE', section: 'A', subject: 'Signals', lecture: 'Lecture 1', records: [] },
      })).status,
      403
    );

    // Cross-subject attendance rejected
    assert.equal(
      (await req('POST', '/api/attendance', {
        cookie: cseProfCookie,
        body: { date: today, className: 'B.Tech CSE', section: 'A', subject: 'Signals', lecture: 'Lecture 1', records: [] },
      })).status,
      403
    );

    // Mark CSE-A roll 001 Absent (0%), ECE-A roll 001 Present (100%)
    const a1 = await req('POST', '/api/attendance', {
      cookie: cseProfCookie,
      body: {
        date: today,
        className: 'B.Tech CSE',
        section: 'A',
        subject: 'Data Structures',
        lecture: 'Lecture 1',
        records: [{ studentId: cseStudentId, rollNumber: '001', studentName: 'Aarav CSE', status: 'Absent' }],
      },
    });
    assert.ok([200, 201].includes(a1.status));

    // Duplicate session without overwrite -> 409
    assert.equal(
      (await req('POST', '/api/attendance', {
        cookie: cseProfCookie,
        body: {
          date: today,
          className: 'B.Tech CSE',
          section: 'A',
          subject: 'Data Structures',
          lecture: 'Lecture 1',
          records: [{ studentId: cseStudentId, rollNumber: '001', studentName: 'Aarav CSE', status: 'Present' }],
        },
      })).status,
      409
    );

    // Mark ECE-A roll 001 Present
    assert.ok(
      [200, 201].includes(
        (await req('POST', '/api/attendance', {
          cookie: eceTeacherCookie,
          body: {
            date: today,
            className: 'B.Tech ECE',
            section: 'A',
            subject: 'Signals',
            lecture: 'Lecture 1',
            records: [{ studentId: eceStudentId, rollNumber: '001', studentName: 'Diya ECE', status: 'Present' }],
          },
        })).status
      )
    );

    // Add a 2nd CSE lecture (Present) -> Aarav has 1/2 = 50% (critical <60%)
    assert.ok(
      [200, 201].includes(
        (await req('POST', '/api/attendance', {
          cookie: cseProfCookie,
          body: {
            date: today,
            className: 'B.Tech CSE',
            section: 'A',
            subject: 'Data Structures',
            lecture: 'Lecture 2',
            records: [{ studentId: cseStudentId, rollNumber: '001', studentName: 'Aarav CSE', status: 'Present' }],
          },
        })).status
      )
    );

    // HOD analytics must show criticalCount === 1 (only Aarav CSE, NOT Diya ECE)
    const an = await req('GET', '/api/hod/analytics', { cookie: hod1Cookie });
    assert.equal(an.status, 200);
    const crit = an.json.criticalCount ?? an.json.analytics?.criticalCount ?? an.json.summary?.criticalCount;
    assert.equal(crit, 1);
  });

  let cseCertId = '';
  let ecePendingCertId = '';
  let cseCorrectionId = '';
  let teacherCorrectionId = '';

  await test('STUDENT', 'Login via College ID, dashboard accuracy, profile protection, magic-byte upload check', async () => {
    // Student login using AUTO-GENERATED College ID (26-CS-001)
    const ls1 = await req('POST', '/api/auth/login', {
      body: { role: 'student', identifier: cseCollegeId, password: 'StudentPassword#2026' },
      ip: '198.51.100.30',
    });
    assert.equal(ls1.status, 200, `College ID login failed: ${ls1.text}`);
    cseStudentCookie = ls1.cookie;

    const ls2 = await req('POST', '/api/auth/login', {
      body: { role: 'student', identifier: '26-EC-001', password: 'StudentPassword#2026' },
      ip: '198.51.100.31',
    });
    assert.equal(ls2.status, 200);
    eceStudentCookie = ls2.cookie;

    // Student cannot tamper with academic fields (name, rollNumber, className, collegeId)
    assert.equal((await req('PUT', '/api/profile', { cookie: cseStudentCookie, body: { name: 'Tampered Name' } })).status, 403);
    assert.equal((await req('PUT', '/api/profile', { cookie: cseStudentCookie, body: { rollNumber: '999' } })).status, 403);
    // Invalid email rejected
    assert.equal((await req('PUT', '/api/profile', { cookie: cseStudentCookie, body: { email: 'invalid@no-tld' } })).status, 400);
    // Valid recovery email update allowed
    assert.equal((await req('PUT', '/api/profile', { cookie: cseStudentCookie, body: { email: 'aarav.updated@aitd.ac.in' } })).status, 200);

    // Disguised HTML inside data:image/png;base64 rejected (400) by magic-byte check!
    const badUpload = await req('POST', '/api/student/medical-requests', {
      cookie: cseStudentCookie,
      body: { fromDate: today, toDate: today, gapDays: 1, reason: 'Spoofed', fileName: 'spoof.png', certificateImage: FAKE_PNG_HTML },
    });
    assert.equal(badUpload.status, 400, `Expected 400 for fake PNG magic bytes, got ${badUpload.status}`);

    // Private/loopback https URL rejected (400)
    const badUrl = await req('POST', '/api/student/medical-requests', {
      cookie: cseStudentCookie,
      body: { fromDate: today, toDate: today, gapDays: 1, reason: 'Loopback', fileName: 'x.png', certificateImage: 'https://127.0.0.1/secret.png' },
    });
    assert.equal(badUrl.status, 400);

    // Valid PNG accepted for CSE student
    assert.ok(
      [200, 201].includes(
        (await req('POST', '/api/student/medical-requests', {
          cookie: cseStudentCookie,
          body: { fromDate: today, toDate: today, gapDays: 1, reason: 'PRIVATE_CSE_MEDICAL_SECRET', fileName: 'cse_proof.png', certificateImage: VALID_PNG },
        })).status
      )
    );

    // Valid PDF accepted for ECE student
    assert.ok(
      [200, 201].includes(
        (await req('POST', '/api/student/medical-requests', {
          cookie: eceStudentCookie,
          body: { fromDate: today, toDate: today, gapDays: 1, reason: 'ECE_OWN_PDF', fileName: 'ece_proof.pdf', certificateImage: VALID_PDF },
        })).status
      )
    );

    const hCerts = (await req('GET', '/api/medical-certificates', { cookie: hod1Cookie })).json.medicalCertificates;
    cseCertId = hCerts.find((c) => c.fileName === 'cse_proof.png').id;
    ecePendingCertId = hCerts.find((c) => c.fileName === 'ece_proof.pdf').id;

    // Submit student correction request
    const cCse = await req('POST', '/api/student/corrections', {
      cookie: cseStudentCookie,
      body: { date: today, subject: 'Data Structures', lecture: 'Lecture 1', currentStatus: 'Absent', requestedStatus: 'Present', reason: 'PRIVATE_CSE_CORRECTION_SECRET' },
    });
    assert.ok([200, 201].includes(cCse.status));
    cseCorrectionId = cCse.json.correction?.id || cCse.json.request?.id;

    // Teacher sends attendance warning alert -> notification must NOT set recipientRole
    const warn = await req('POST', '/api/alerts/send-student-warning', {
      cookie: cseProfCookie,
      body: { studentId: cseStudentId, customMessage: 'PRIVATE_WARNING_NOTE' },
    });
    assert.equal(warn.status, 200);
    // Cross-class warning blocked
    assert.equal((await req('POST', '/api/alerts/send-student-warning', { cookie: cseProfCookie, body: { studentId: eceStudentId } })).status, 403);

    // Verify ECE student sees ZERO CSE medical certs, corrections, or private warnings
    const eceDash = await req('GET', '/api/student/dashboard', { cookie: eceStudentCookie });
    assert.equal(eceDash.status, 200);
    assert.equal(eceDash.text.includes('PRIVATE_CSE_MEDICAL_SECRET'), false);
    assert.equal(eceDash.text.includes('PRIVATE_CSE_CORRECTION_SECRET'), false);
    assert.equal(eceDash.text.includes('PRIVATE_WARNING_NOTE'), false);

    const eceNotifs = await req('GET', '/api/notifications', { cookie: eceStudentCookie });
    assert.equal(eceNotifs.text.includes('PRIVATE_WARNING_NOTE'), false);

    const cseNotifs = await req('GET', '/api/notifications', { cookie: cseStudentCookie });
    assert.equal(cseNotifs.text.includes('PRIVATE_WARNING_NOTE'), true);
    const privNotif = (cseNotifs.json.notifications || []).find((n) => String(n.message).includes('PRIVATE_WARNING_NOTE'));
    assert.ok(privNotif && privNotif.recipientUserId && !privNotif.recipientRole, 'Targeted notification must omit recipientRole');
    // ECE student attempting to mark CSE notification read -> 404
    assert.equal((await req('PUT', `/api/notifications/${privNotif.id}/read`, { cookie: eceStudentCookie })).status, 404);
  });

  await test('SECURITY', 'Teacher medical cert response filtering & correction self-approval separation', async () => {
    // ECE teacher cannot see CSE medical cert in bootstrap or GET
    assert.equal((await req('GET', '/api/workspace/bootstrap', { cookie: eceTeacherCookie })).text.includes('cse_proof.png'), false);
    const gEce = await req('GET', '/api/medical-certificates', { cookie: eceTeacherCookie });
    assert.equal(gEce.json.medicalCertificates.length, 1);
    assert.equal(gEce.json.medicalCertificates[0].id, ecePendingCertId);

    // Cross-class review & delete blocked (403)
    assert.equal((await req('PUT', `/api/medical-certificates/${cseCertId}/review`, { cookie: eceTeacherCookie, body: { status: 'Approved' } })).status, 403);
    assert.equal((await req('DELETE', `/api/medical-certificates/${cseCertId}`, { cookie: eceTeacherCookie })).status, 403);

    // Own-class review & delete return filtered list (no CSE certs)
    const revOwn = await req('PUT', `/api/medical-certificates/${ecePendingCertId}/review`, { cookie: eceTeacherCookie, body: { status: 'Rejected', reviewNote: 'Unclear' } });
    assert.equal(revOwn.status, 200);
    assert.equal(revOwn.text.includes('cse_proof.png'), false);

    // Teacher-submitted correction cannot be self-approved by teacher (403), MUST be approved by HOD
    const tc = await req('POST', '/api/corrections', {
      cookie: cseProfCookie,
      body: { studentId: cseStudentId, subject: 'Data Structures', date: today, lecture: 'Lecture 1', currentStatus: 'Absent', requestedStatus: 'Present', reason: 'Lab duty' },
    });
    assert.equal(tc.status, 200);
    teacherCorrectionId = tc.json.correction.id;
    assert.equal((await req('PUT', `/api/corrections/${teacherCorrectionId}/review`, { cookie: cseProfCookie, body: { status: 'Approved' } })).status, 403);
    assert.equal((await req('PUT', `/api/corrections/${teacherCorrectionId}/review`, { cookie: hod1Cookie, body: { status: 'Approved', reviewNote: 'Verified' } })).status, 200);

    // Student dashboard now reflects updated 2/2 = 100% attendance!
    const cseDashAfter = await req('GET', '/api/student/dashboard', { cookie: cseStudentCookie });
    assert.equal(cseDashAfter.status, 200);
    const pct = cseDashAfter.json.data?.overall?.percentage;
    assert.equal(pct, 100, `Expected 100% after HOD correction approval, got ${pct}`);
  });

  await test('TEACHER', 'Student deletion archives student with attendance history & hard-deletes student without history', async () => {
    // Hard-delete temp student with zero history
    const delTemp = await req('DELETE', `/api/students/${eceStudentTempId}`, { cookie: eceTeacherCookie });
    assert.equal(delTemp.status, 200);
    assert.equal(delTemp.json.archived, false);

    // Archive ECE roll 001 (has attendance history) without losing history
    const delHist = await req('DELETE', `/api/students/${eceStudentId}`, { cookie: eceTeacherCookie });
    assert.equal(delHist.status, 200);
    assert.equal(delHist.json.archived, true);

    // Inactive archived student is immediately blocked from authenticated endpoints (403)
    assert.equal((await req('GET', '/api/student/dashboard', { cookie: eceStudentCookie })).status, 403);
  });

  await test('HOD', 'Audit logs recorded, HOD deletion requires currentPassword & blocks deleting last active HOD', async () => {
    const logs = await req('GET', '/api/hod/audit-logs', { cookie: hod1Cookie });
    assert.equal(logs.status, 200);
    const arr = logs.json.auditLogs || logs.json.logs || [];
    assert.ok(arr.length >= 5, `Expected audit log trail, got ${arr.length}`);

    const lh2 = await req('POST', '/api/auth/login', {
      body: { role: 'hod', identifier: 'hod2@aitd.ac.in', password: 'Hod2Password#2026' },
      ip: '198.51.100.40',
    });
    assert.equal(lh2.status, 200);
    const hod2Cookie = lh2.cookie;

    assert.equal((await req('DELETE', '/api/hod/account', { cookie: hod2Cookie, body: { confirm: true } })).status, 400);
    assert.equal((await req('DELETE', '/api/hod/account', { cookie: hod2Cookie, body: { currentPassword: 'WrongPassword!' } })).status, 401);
    assert.equal((await req('DELETE', '/api/hod/account', { cookie: hod2Cookie, body: { currentPassword: 'Hod2Password#2026' } })).status, 200);
    // Last active HOD protected (409)
    assert.equal((await req('DELETE', '/api/hod/account', { cookie: hod1Cookie, body: { currentPassword: 'HodPassword#2026' } })).status, 409);
  });

  await test('PERSISTENCE', 'Data survives full server process restart cleanly', async () => {
    await startServer(E2E_DIR, { HOD_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET });
    const boot = await req('GET', '/api/workspace/bootstrap', { cookie: hod1Cookie });
    assert.equal(boot.status, 200);
    assert.ok(boot.json.data.students.some((s) => s.collegeId === '26-CS-001'));
    assert.ok(boot.json.data.attendance.length >= 3);
    assert.ok(boot.json.data.medicalCertificates.some((m) => m.id === cseCertId));
    assert.ok(boot.json.data.attendanceCorrections.some((c) => c.id === cseCorrectionId));
  });

  await test('PERFORMANCE', '25 concurrent authenticated requests succeed with low latency', async () => {
    const t0 = Date.now();
    const timings = [];
    const batch = Array.from({ length: 25 }, (_, i) =>
      (async () => {
        const s = Date.now();
        const r =
          i % 3 === 0
            ? await req('GET', '/api/hod/analytics', { cookie: hod1Cookie })
            : i % 3 === 1
            ? await req('GET', '/api/student/dashboard', { cookie: cseStudentCookie })
            : await req('GET', '/api/workspace/bootstrap', { cookie: cseProfCookie });
        timings.push(Date.now() - s);
        assert.equal(r.status, 200, `Concurrent req #${i} failed with ${r.status}`);
      })()
    );
    await Promise.all(batch);
    const totalMs = Date.now() - t0;
    timings.sort((a, b) => a - b);
    const meanMs = Math.round(timings.reduce((a, b) => a + b, 0) / timings.length);
    const p95Ms = timings[Math.min(timings.length - 1, Math.floor(timings.length * 0.95))];
    perfMetrics = { requests: 25, totalMs, meanMs, p95Ms, maxMs: timings[timings.length - 1] };
    console.log(`  PERF: 25 concurrent reqs -> total=${totalMs}ms mean=${meanMs}ms p95=${p95Ms}ms max=${perfMetrics.maxMs}ms`);
    assert.ok(p95Ms < 2000, `p95 latency too high: ${p95Ms}ms`);
  });

  await test('SECURITY', 'Session logout immediately revokes token across protected routes', async () => {
    const out = await req('POST', '/api/auth/logout', { cookie: cseStudentCookie });
    assert.equal(out.status, 200);
    assert.equal((await req('GET', '/api/student/dashboard', { cookie: cseStudentCookie })).status, 401);
  });
} finally {
  await stopServer();
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok).length;
console.log(`\nMASTER_AUDIT_SUMMARY: ${passed} passed, ${failed} failed, ${results.length} total`);
if (perfMetrics.requests) {
  console.log(`MASTER_AUDIT_PERF: ${JSON.stringify(perfMetrics)}`);
}
if (failed > 0) process.exit(1);
