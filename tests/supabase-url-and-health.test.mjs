/**
 * Supabase URL Normalization (PGRST125 fix), Schema Check, Temp-Record Write Probe,
 * and Non-Silent Ephemeral Local Fallback Test Suite.
 *
 * Does NOT touch real Supabase records or data/database.json.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const { createClient } = require('@supabase/supabase-js');

const ROOT = process.cwd();
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aitd_supa_test_'));
const BUNDLE_PATH = path.join(TMP_DIR, 'supabaseStore.cjs');

esbuild.buildSync({
  entryPoints: [path.join(ROOT, 'src/db/supabaseStore.ts')],
  outfile: BUNDLE_PATH,
  bundle: true,
  platform: 'node',
  format: 'cjs',
});

const supa = require(BUNDLE_PATH);

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS [SUPABASE] ${name} (${Date.now() - t0}ms)`);
  } catch (err) {
    results.push({ name, ok: false, err: err?.message || String(err) });
    console.error(`FAIL [SUPABASE] ${name} (${Date.now() - t0}ms) -> ${err?.message || err}`);
  }
}

const FAKE_SERVICE_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.dummy_test_signature';

function startMockPostgrest({ missingTables = new Set(), missingUsersCols = false } = {}) {
  const observedPaths = [];
  const revokedTokens = new Map();

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    observedPaths.push(`${req.method} ${reqUrl.pathname}`);

    // Mimic Kong + PostgREST PGRST125 when /rest/v1 is duplicated or path has >1 table segment
    if (!reqUrl.pathname.startsWith('/rest/v1/')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'no Route matched with those values' }));
      return;
    }

    const postgrestPath = reqUrl.pathname.slice('/rest/v1'.length);
    const segments = postgrestPath.split('/').filter(Boolean);
    if (segments.length !== 1) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          code: 'PGRST125',
          details: null,
          hint: null,
          message: 'Invalid path specified in request URL',
        })
      );
      return;
    }

    const table = segments[0];
    if (missingTables.has(table)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          code: 'PGRST205',
          details: null,
          hint: null,
          message: `Could not find the table 'public.${table}' in the schema cache`,
        })
      );
      return;
    }

    const selectParam = reqUrl.searchParams.get('select') || '';
    if (table === 'users' && missingUsersCols && /mobile_number|employee_id/.test(selectParam)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          code: 'PGRST204',
          details: null,
          hint: null,
          message: "Could not find the 'mobile_number' column of 'users' in the schema cache",
        })
      );
      return;
    }

    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Range': '*/0' });
      res.end();
      return;
    }

    if (table === 'revoked_tokens' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}');
        const rows = Array.isArray(parsed) ? parsed : [parsed];
        for (const row of rows) {
          revokedTokens.set(row.token_hash, row);
        }
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(rows));
      });
      return;
    }

    if (table === 'revoked_tokens' && req.method === 'GET') {
      const eqFilter = reqUrl.searchParams.get('token_hash') || '';
      const key = eqFilter.startsWith('eq.') ? eqFilter.slice(3) : '';
      const found = revokedTokens.get(key);
      const accept = String(req.headers.accept || '');
      if (accept.includes('vnd.pgrst.object+json')) {
        if (!found) {
          res.writeHead(406, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 'PGRST116', message: '0 rows' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(found));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(found ? [found] : []));
      return;
    }

    if (table === 'revoked_tokens' && req.method === 'DELETE') {
      const eqFilter = reqUrl.searchParams.get('token_hash') || '';
      const key = eqFilter.startsWith('eq.') ? eqFilter.slice(3) : '';
      revokedTokens.delete(key);
      res.writeHead(204);
      res.end();
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([]));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        observedPaths,
        revokedTokens,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

try {
  await test('normalizeSupabaseProjectUrl strips /rest/v1, trailing paths, quotes, query, and paste prefixes', () => {
    const cases = [
      ['https://abcdefgh.supabase.co', 'https://abcdefgh.supabase.co', false, false],
      ['https://abcdefgh.supabase.co/', 'https://abcdefgh.supabase.co', false, false],
      ['https://abcdefgh.supabase.co/rest/v1', 'https://abcdefgh.supabase.co', true, true],
      ['https://abcdefgh.supabase.co/rest/v1/', 'https://abcdefgh.supabase.co', true, true],
      ['https://abcdefgh.supabase.co//rest/v1/academic_settings', 'https://abcdefgh.supabase.co', true, true],
      ['https://abcdefgh.supabase.co/auth/v1/token', 'https://abcdefgh.supabase.co', true, false],
      ['  "https://abcdefgh.supabase.co/rest/v1?apikey=abc#frag"  ', 'https://abcdefgh.supabase.co', true, true],
      ['\uFEFFSUPABASE_URL=https://abcdefgh.supabase.co/rest/v1', 'https://abcdefgh.supabase.co', true, true],
      ['http://abcdefgh.supabase.co/rest/v1', 'https://abcdefgh.supabase.co', true, true],
    ];
    for (const [input, expected, wasNormalized, hadDupRest] of cases) {
      const res = supa.normalizeSupabaseProjectUrl(input);
      assert.equal(res.valid, true, `Expected valid for ${input}: ${res.error}`);
      assert.equal(res.baseUrl, expected, `Wrong baseUrl for ${input}`);
      assert.equal(res.wasNormalized, wasNormalized, `Wrong wasNormalized for ${input}`);
      assert.equal(res.hadDuplicateRestPath, hadDupRest, `Wrong hadDuplicateRestPath for ${input}`);

      // Verify @supabase/supabase-js produces a SINGLE /rest/v1 (never /rest/v1/rest/v1)
      const client = createClient(res.baseUrl, FAKE_SERVICE_JWT, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      assert.equal(client.rest.url, `${expected}/rest/v1`);
    }
  });

  await test('normalizeSupabaseProjectUrl rejects Postgres URIs, dashboard URLs, credentials, missing protocol, and internal whitespace', () => {
    const invalid = [
      '',
      'abcdefgh.supabase.co',
      'postgresql://postgres:secret@db.abcdefgh.supabase.co:5432/postgres',
      'https://supabase.com/dashboard/project/abcdefgh',
      'https://user:pass@abcdefgh.supabase.co',
      'https://abc def.supabase.co',
      'http://custom.example.com',
    ];
    for (const input of invalid) {
      const res = supa.normalizeSupabaseProjectUrl(input);
      assert.equal(res.valid, false, `Expected invalid for ${input}`);
      assert.equal(res.baseUrl, null);
      // Must never echo embedded passwords in error text
      assert.equal(String(res.error || '').includes('secret'), false);
      assert.equal(String(res.error || '').includes('pass'), false);
    }
  });

  await test('Mock PostgREST: SUPABASE_URL with /rest/v1 normalizes cleanly, avoids PGRST125, verifies all 19 tables + temp write/read/delete probe', async () => {
    const mock = await startMockPostgrest();
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      process.env.SUPABASE_URL = `http://127.0.0.1:${mock.port}/rest/v1/`;
      process.env.SUPABASE_SERVICE_ROLE_KEY = FAKE_SERVICE_JWT;

      const status = await supa.checkSupabaseConnection();
      assert.equal(status.connected, true, status.error);
      assert.equal(status.schemaReady, true, status.error);
      assert.equal(status.tablesChecked, 19);
      assert.deepEqual(status.missingTables, []);
      assert.deepEqual(status.missingMigrations, []);
      assert.ok(status.urlWarning && status.urlWarning.includes('/rest/v1'));
      assert.equal(
        mock.observedPaths.some((p) => p.includes('/rest/v1/rest/v1')),
        false,
        'Must never emit duplicated /rest/v1/rest/v1'
      );

      // Warm call still runs 1 live connectivity ping (academic_settings) without repeating all 18 table scans
      const beforeWarm = mock.observedPaths.length;
      const warm = await supa.checkSupabaseConnection();
      assert.equal(warm.connected, true);
      assert.equal(warm.schemaReady, true);
      assert.deepEqual(warm.missingTables, []);
      assert.deepEqual(warm.missingMigrations, []);
      assert.equal(mock.observedPaths.length - beforeWarm, 1, 'Warm health ping should perform exactly 1 live query');

      // forceFullCheck bypasses schema cache and verifies all tables again
      const beforeFresh = mock.observedPaths.length;
      const fresh = await supa.checkSupabaseConnection({ forceFullCheck: true });
      assert.equal(fresh.schemaReady, true);
      assert.ok(mock.observedPaths.length - beforeFresh >= 19);

      // Run isolated write -> read -> delete probe on revoked_tokens
      const probe = await supa.runSupabaseWriteProbe();
      assert.equal(probe.success, true, probe.error);
      assert.equal(probe.cleanedUp, true);
      assert.equal(mock.revokedTokens.size, 0, 'Temporary probe row must be deleted after verification');
    } finally {
      if (prevUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      await mock.close();
    }
  });

  await test('Mock PostgREST: detects missing migration 002 columns and missing migration 003 tables accurately', async () => {
    const mock = await startMockPostgrest({
      missingTables: new Set(['login_security_state', 'hod_invitations']),
      missingUsersCols: true,
    });
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      process.env.SUPABASE_URL = `http://127.0.0.1:${mock.port}`;
      process.env.SUPABASE_SERVICE_ROLE_KEY = FAKE_SERVICE_JWT;

      const status = await supa.checkSupabaseConnection();
      assert.equal(status.connected, true);
      assert.equal(status.schemaReady, false);
      assert.deepEqual(status.missingTables, ['login_security_state', 'hod_invitations']);
      assert.deepEqual(status.missingMigrations, [
        '002_hod_registration_fields.sql',
        '003_phase1_security_hardening.sql',
      ]);
    } finally {
      if (prevUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      await mock.close();
    }
  });

  await test('Ephemeral local-filesystem fallback never silently reports healthy persistent storage in production', async () => {
    const port = 34519;
    const cwdDir = path.join(TMP_DIR, 'cwd_fallback');
    fs.mkdirSync(path.join(cwdDir, 'data'), { recursive: true });
    // Copy dist/index.html placeholder so static middleware does not fail
    fs.mkdirSync(path.join(cwdDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(cwdDir, 'dist', 'index.html'), '<!doctype html><html></html>');

    const child = spawn(process.execPath, [path.join(ROOT, 'dist/server.cjs')], {
      cwd: cwdDir,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'production',
        PORT: String(port),
      },
      stdio: 'ignore',
    });

    try {
      let res = null;
      for (let i = 0; i < 40; i++) {
        try {
          res = await fetch(`http://127.0.0.1:${port}/api/health`);
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      assert.ok(res, 'Fallback test server did not start');
      const body = await res.json();
      assert.equal(res.status, 503, `Expected 503 in production ephemeral fallback, got ${res.status}`);
      assert.equal(body.status, 'degraded');
      assert.equal(body.storageMode, 'local-filesystem');
      assert.equal(body.persistentStorage, false);
      assert.equal(body.ephemeralStorage, true);
      assert.equal(body.supabaseConfigured, false);
      assert.equal(body.supabaseConnected, false);
      assert.equal(body.schemaReady, false);
      assert.ok(String(body.persistenceWarning || '').includes('NOT guaranteed to persist'));
    } finally {
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 150));
    }
  });
} finally {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok).length;
console.log(`\nSUPABASE_FIX_TEST_SUMMARY: ${passed} passed, ${failed} failed, ${results.length} total`);
if (failed > 0) process.exit(1);
