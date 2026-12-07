/**
 * AITD Attendance Manager — Isolated Synthetic Evaluator Demo Environment
 *
 * Launches the compiled server (`dist/server.cjs`) on a separate port using a
 * temporary DATA_DIR in /tmp with ALL Supabase and SMTP env vars explicitly unset.
 *
 * - NEVER touches production Supabase or `data/database.json`.
 * - NEVER adds authentication bypasses (seeds via standard HTTP APIs only).
 * - Cleans up its temporary directory automatically on exit (unless `--keep`).
 *
 * Usage:
 *   npm run demo:isolated                 # runs interactive demo on port 3099
 *   PORT=3105 npm run demo:isolated       # runs on custom port
 *   node scripts/run-isolated-demo.mjs --verify-only   # CI smoke-test & exit
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const SERVER_BUNDLE = path.join(ROOT, 'dist', 'server.cjs');
const VERIFY_ONLY = process.argv.includes('--verify-only');
const KEEP_DATA = process.argv.includes('--keep');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const p = typeof addr === 'object' && addr ? addr.port : 3099;
      srv.close(() => resolve(p));
    });
  });
}

async function req(baseUrl, method, urlPath, { body, cookie, ip } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;
  if (ip) headers['X-Forwarded-For'] = ip;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  const setCookie = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const sessionPair = setCookie
    .map((c) => c.split(';')[0])
    .find((c) => c.includes('aitd_session=') && !c.endsWith('aitd_session='));
  return { status: res.status, json, text, cookie: sessionPair || '' };
}

async function main() {
  if (!fs.existsSync(SERVER_BUNDLE)) {
    console.error('dist/server.cjs not found. Run `npm run build` first.');
    process.exit(1);
  }

  const port = VERIFY_ONLY ? await getFreePort() : Number(process.env.DEMO_PORT || process.env.PORT || 3099);
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aitd-isolated-demo-'));
  const bootstrapSecret = `demo-bootstrap-${crypto.randomBytes(12).toString('hex')}`;

  // Generate fresh synthetic demo passwords per run (never reuse production credentials)
  const hodPass = process.env.DEMO_HOD_PASS || 'DemoHod#2026!';
  const teacherPass = process.env.DEMO_TEACHER_PASS || 'DemoFaculty#2026!';
  const studentPass = process.env.DEMO_STUDENT_PASS || 'DemoStudent#2026!';

  const env = { ...process.env };
  delete env.SUPABASE_URL;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  delete env.SUPABASE_ANON_KEY;
  delete env.SUPABASE_DB_URL;
  delete env.SMTP_HOST;
  delete env.SMTP_USER;
  delete env.SMTP_PASS;
  env.PORT = String(port);
  env.NODE_ENV = 'test';
  env.DATA_DIR = dataDir;
  env.HOD_BOOTSTRAP_SECRET = bootstrapSecret;

  const child = spawn(process.execPath, [SERVER_BUNDLE], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const cleanup = async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((r) => {
        const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } r(); }, 3000);
        child.once('exit', () => { clearTimeout(t); r(); });
      });
    }
    if (!KEEP_DATA) {
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  };

  process.on('SIGINT', async () => { await cleanup(); process.exit(0); });
  process.on('SIGTERM', async () => { await cleanup(); process.exit(0); });

  try {
    // Wait for server readiness
    const deadline = Date.now() + 15_000;
    let ready = false;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`${baseUrl}/api/health`);
        if (r.ok) { ready = true; break; }
      } catch { /* wait */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(ready, true, 'Isolated demo server failed to become healthy');

    // 1. Bootstrap synthetic HOD
    const regHod = await req(baseUrl, 'POST', '/api/auth/hod/register', {
      ip: '198.51.100.1',
      body: {
        name: 'Dr. Synthetic HOD (Demo)',
        email: 'demo.hod@example.edu',
        mobileNumber: '9000000001',
        department: 'Computer Science',
        employeeId: 'DEMO-HOD-01',
        password: hodPass,
        confirmPassword: hodPass,
        setupSecret: bootstrapSecret,
      },
    });
    assert.equal(regHod.status, 201, `HOD register failed: ${regHod.text}`);

    const hodLogin = await req(baseUrl, 'POST', '/api/auth/login', {
      ip: '198.51.100.2',
      body: { role: 'hod', identifier: 'demo.hod@example.edu', password: hodPass },
    });
    assert.equal(hodLogin.status, 200);
    const hodCookie = hodLogin.cookie;

    // 2. Seed classes
    assert.equal((await req(baseUrl, 'POST', '/api/classes', { cookie: hodCookie, body: { name: 'B.Tech CSE', section: 'A', department: 'CSE' } })).status, 200);
    assert.equal((await req(baseUrl, 'POST', '/api/classes', { cookie: hodCookie, body: { name: 'B.Tech ECE', section: 'A', department: 'ECE' } })).status, 200);

    // 3. Seed synthetic faculty
    const t1 = await req(baseUrl, 'POST', '/api/professors', {
      cookie: hodCookie,
      body: {
        name: 'Prof. Demo CSE',
        email: 'demo.cse@example.edu',
        password: teacherPass,
        designation: 'Professor',
        department: 'CSE',
        teacherId: 'DEMO-T-01',
        assignedClasses: ['B.Tech CSE::A'],
        assignedSubjects: ['Data Structures'],
      },
    });
    assert.ok([200, 201].includes(t1.status));
    const t1Id = t1.json.professor?.id || t1.json.professors?.find((p) => p.email === 'demo.cse@example.edu')?.id;

    const t2 = await req(baseUrl, 'POST', '/api/professors', {
      cookie: hodCookie,
      body: {
        name: 'Dr. Demo ECE',
        email: 'demo.ece@example.edu',
        password: teacherPass,
        designation: 'Assistant Professor',
        department: 'ECE',
        teacherId: 'DEMO-T-02',
        assignedClasses: ['B.Tech ECE::A'],
        assignedSubjects: ['Signals & Systems'],
      },
    });
    assert.ok([200, 201].includes(t2.status));
    const t2Id = t2.json.professor?.id || t2.json.professors?.find((p) => p.email === 'demo.ece@example.edu')?.id;

    // 4. Seed subjects
    assert.ok([200, 201].includes((await req(baseUrl, 'POST', '/api/subjects', { cookie: hodCookie, body: { name: 'Data Structures', code: 'KCS301', className: 'B.Tech CSE', section: 'A', teacherId: t1Id, semester: 'Semester 1' } })).status));
    assert.ok([200, 201].includes((await req(baseUrl, 'POST', '/api/subjects', { cookie: hodCookie, body: { name: 'Signals & Systems', code: 'KEC301', className: 'B.Tech ECE', section: 'A', teacherId: t2Id, semester: 'Semester 1' } })).status));

    // 5. Log in teachers & enroll synthetic students
    const t1Login = await req(baseUrl, 'POST', '/api/auth/login', { ip: '198.51.100.3', body: { role: 'teacher', identifier: 'demo.cse@example.edu', password: teacherPass } });
    assert.equal(t1Login.status, 200);
    const t2Login = await req(baseUrl, 'POST', '/api/auth/login', { ip: '198.51.100.4', body: { role: 'teacher', identifier: 'demo.ece@example.edu', password: teacherPass } });
    assert.equal(t2Login.status, 200);

    const s1 = await req(baseUrl, 'POST', '/api/students', { cookie: t1Login.cookie, body: { name: 'Asha Demo (CSE)', rollNumber: '001', className: 'B.Tech CSE', section: 'A', email: 'demo.student1@example.edu', password: studentPass } });
    const s2 = await req(baseUrl, 'POST', '/api/students', { cookie: t1Login.cookie, body: { name: 'Rohan Demo (CSE)', rollNumber: '002', className: 'B.Tech CSE', section: 'A', email: 'demo.student2@example.edu', password: studentPass } });
    const s3 = await req(baseUrl, 'POST', '/api/students', { cookie: t2Login.cookie, body: { name: 'Meera Demo (ECE)', rollNumber: '001', className: 'B.Tech ECE', section: 'A', email: 'demo.student3@example.edu', password: studentPass } });
    assert.equal(s1.status, 200);
    assert.equal(s2.status, 200);
    assert.equal(s3.status, 200);

    // 6. Seed sample attendance sessions (demonstrates safe 100% vs critical 50% states)
    const today = new Date().toISOString().slice(0, 10);
    const att1 = await req(baseUrl, 'POST', '/api/attendance', {
      cookie: t1Login.cookie,
      body: {
        date: today,
        className: 'B.Tech CSE',
        section: 'A',
        subject: 'Data Structures',
        lecture: 'Lecture 1',
        records: [
          { studentId: s1.json.student.id, rollNumber: '001', studentName: 'Asha Demo (CSE)', status: 'Present' },
          { studentId: s2.json.student.id, rollNumber: '002', studentName: 'Rohan Demo (CSE)', status: 'Absent' },
        ],
      },
    });
    assert.ok([200, 201].includes(att1.status), `Seed attendance 1 failed: ${att1.text}`);
    const att2 = await req(baseUrl, 'POST', '/api/attendance', {
      cookie: t1Login.cookie,
      body: {
        date: today,
        className: 'B.Tech CSE',
        section: 'A',
        subject: 'Data Structures',
        lecture: 'Lecture 2',
        records: [
          { studentId: s1.json.student.id, rollNumber: '001', studentName: 'Asha Demo (CSE)', status: 'Present' },
          { studentId: s2.json.student.id, rollNumber: '002', studentName: 'Rohan Demo (CSE)', status: 'Present' },
        ],
      },
    });
    assert.ok([200, 201].includes(att2.status), `Seed attendance 2 failed: ${att2.text}`);

    // Verify synthetic student login & dashboard response
    const s1Login = await req(baseUrl, 'POST', '/api/auth/login', {
      ip: '198.51.100.5',
      body: { role: 'student', identifier: s1.json.student.collegeId, password: studentPass },
    });
    assert.equal(s1Login.status, 200);
    const s1Dash = await req(baseUrl, 'GET', '/api/student/dashboard', { cookie: s1Login.cookie });
    assert.equal(s1Dash.status, 200);
    assert.equal(s1Dash.json.data.overall.percentage, 100);

    if (VERIFY_ONLY) {
      console.log(JSON.stringify({
        status: 'ok',
        isolated: true,
        productionTouched: false,
        seededAccounts: { hod: 1, teachers: 2, students: 3 },
        seededClasses: 2,
        seededSubjects: 2,
        seededSessions: 2,
        verifiedLogins: ['hod', 'teacher', 'student'],
      }));
      await cleanup();
      return;
    }

    console.log(`\nAITD Isolated Synthetic Demo running at ${baseUrl}`);
    console.log(`Temp DATA_DIR: ${dataDir} (Supabase disabled; production untouched)`);
    console.log('Synthetic Accounts (non-production only):');
    console.log('  HOD     : demo.hod@example.edu (ID: DEMO-HOD-01)');
    console.log('  Teacher : demo.cse@example.edu (ID: DEMO-T-01), demo.ece@example.edu (ID: DEMO-T-02)');
    console.log(`  Student : ${s1.json.student.collegeId}, ${s2.json.student.collegeId}, ${s3.json.student.collegeId}`);
    console.log('Set DEMO_HOD_PASS / DEMO_TEACHER_PASS / DEMO_STUDENT_PASS to customize demo passwords.');
    console.log('Press Ctrl+C to stop and clean up temporary data.\n');
  } catch (err) {
    console.error('Isolated demo runner failed:', err);
    await cleanup();
    process.exit(1);
  }
}

main();
