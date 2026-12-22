import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aggregate } from '../lite/dashboard/aggregate.mjs';

const CLI = fileURLToPath(new URL('../lite/dashboard.mjs', import.meta.url));
const CANARY = 'PRIVATE_DASHBOARD_CANARY_7f3a';
const BASE = Date.parse('2026-12-20T10:00:00.000Z');
const at = minutes => new Date(BASE + minutes * 60e3).toISOString();

async function home(t) {
  const dir = await mkdtemp(join(tmpdir(), 'lite-dashboard-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

// The subset of Lite's observations schema the dashboard touches, plus the content columns it must never read.
function seed(path) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE observations(id TEXT PRIMARY KEY, trace_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
    level TEXT NOT NULL DEFAULT 'DEFAULT', status_message TEXT, start_time TEXT NOT NULL, total_cost REAL,
    usage_details TEXT NOT NULL DEFAULT '{}', model TEXT, input TEXT, output TEXT, metadata TEXT NOT NULL)`);
  const insert = db.prepare('INSERT INTO observations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  let n = 0;
  const add = ({ trace, name = 'obs', type, level = 'DEFAULT', status = null, t, cost = null, usage = {}, model = null, meta }) =>
    insert.run(`o${n++}`, trace, name, type, level, status, t, cost, JSON.stringify(usage), model, CANARY + ' prompt', CANARY + ' reply', JSON.stringify(meta));
  const thread = (session, runtime, project, title, extra = {}) => ({ session, runtime, project, title, branch: 'main', lineageRoot: session, ...extra });
  const alpha = thread('sess-alpha', 'claude', 'alpha', 'Alpha thread');
  const beta = thread('sess-beta', 'codex', 'beta', 'Beta grind');
  const gamma = thread('sess-gamma', 'claude', 'alpha', 'Gamma compacts');
  const child = thread('sess-child', 'claude', 'alpha', 'Alpha subagent', { lineageRoot: 'sess-alpha', lineageParent: 'sess-alpha', lineageRelationship: 'subagent', creationSource: 'mcp' });
  const usage = { input: 100, output: 20, input_cache_read: 900, total: 1020 };

  // Turn A: three priced requests (two below a cent) and two unpriced ones.
  for (const cost of [0.004, 0.004, 1.25]) add({ trace: 'turn-a', type: 'GENERATION', t: at(1), cost, usage, model: 'claude-opus-5-5', meta: { ...alpha, kind: 'generation', model: 'claude-opus-5-5', effort: 'high' } });
  for (let i = 0; i < 2; i++) add({ trace: 'turn-a', type: 'GENERATION', t: at(2), usage, model: 'mystery-model', meta: { ...alpha, kind: 'generation', model: 'mystery-model' } });
  // Turn A also thrashes and polls: five failing tools, two good calls and three sleeps.
  for (let i = 0; i < 5; i++) add({ trace: 'turn-a', name: 'exec_command', type: 'SPAN', level: 'ERROR', status: CANARY + ' tool error', t: at(3), meta: { ...alpha, kind: 'tool', error: CANARY + ' metadata error' } });
  for (let i = 0; i < 2; i++) add({ trace: 'turn-a', name: 'read_file', type: 'SPAN', t: at(3), meta: { ...alpha, kind: 'tool' } });
  for (let i = 0; i < 3; i++) add({ trace: 'turn-a', name: 'clock.sleep', type: 'SPAN', t: at(4), meta: { ...alpha, kind: 'tool' } });
  // A request-kind duplicate and an API error with private text.
  add({ trace: 'turn-a', type: 'GENERATION', t: at(1), cost: 99, usage, model: 'claude-opus-5-5', meta: { ...alpha, kind: 'request' } });
  add({ trace: 'turn-a', name: 'api-error', type: 'EVENT', level: 'ERROR', status: CANARY + ' api status', t: at(5), meta: { ...alpha, kind: 'api-error', error: CANARY + ' api error' } });
  // Turn B grinds: 100 model requests in one run.
  for (let i = 0; i < 100; i++) add({ trace: 'turn-b', type: 'GENERATION', t: at(10), cost: 0.01, usage, model: 'gpt-6.2-sol', meta: { ...beta, kind: 'generation', model: 'gpt-6.2-sol', effort: 'medium' } });
  // Turn C compacts twice.
  for (let i = 0; i < 2; i++) add({ trace: 'turn-c', name: 'compaction', type: 'EVENT', t: at(20), meta: { ...gamma, kind: 'compaction', trigger: 'auto', preTokens: '1000', postTokens: '100' } });
  // A delegated child joins Alpha's lineage tree.
  add({ trace: 'turn-d', type: 'GENERATION', t: at(30), cost: 0.5, usage, model: 'claude-opus-5-5', meta: { ...child, kind: 'generation', model: 'claude-opus-5-5' } });
  db.close();
}

const col = { req: 5, cost: 6, unp: 7 };
const total = (snap, i) => snap.cube.reduce((a, r) => a + r[i], 0);

function call(url, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function serve(t, dbPath) {
  const child = spawn(process.execPath, [CLI, 'serve', dbPath, '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  t.after(async () => { if (child.exitCode === null) { child.kill('SIGTERM'); await exited; } });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  for (let i = 0; i < 100 && !/http:\/\/127\.0\.0\.1:\d+/.test(out); i++) await new Promise(r => setTimeout(r, 50));
  const url = out.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(url, 'dashboard did not announce a loopback URL');
  for (let i = 0; i < 200; i++) {
    if (JSON.parse((await call(url + '/api/status')).body).ready) break;
    await new Promise(r => setTimeout(r, 50));
  }
  return { url, child, exited };
}

test('aggregates keep unpriced requests out of known spend and count friction per SPEC', async t => {
  const path = join(await home(t), 'lite.db');
  seed(path);
  const snap = aggregate(path);
  assert.equal(total(snap, col.req), 106, 'request-kind rows are not counted twice');
  // 0.004 + 0.004 + 1.25 + 100 × 0.01 + 0.5, with sub-cent requests kept
  assert.equal(Math.round(total(snap, col.cost) * 1e4) / 1e4, 275.8);
  assert.equal(total(snap, col.unp), 2);
  const mystery = snap.dims.model.indexOf('mystery-model');
  assert.ok(snap.cube.filter(r => r[3] === mystery).every(r => r[col.cost] === 0 && r[col.unp] === 2));

  const f = snap.friction;
  const sum = i => f.fcube.reduce((a, r) => a + r[i], 0);
  assert.deepEqual([sum(4), sum(5), sum(6)], [10, 5, 3], 'tool calls, errors, sleeps');
  assert.deepEqual(f.tools, ['exec_command']);
  const flags = f.turns.map(x => x[4]).sort((a, b) => a - b);
  assert.deepEqual(flags, [2, 1 | 4, 8], 'grind, thrash+poll, multi-compaction');
  assert.deepEqual(f.th, { thrash: 5, grind: 100, poll: 3, multi: 2, lowCache: 0.8, cacheMin: 1e6 });
  const byTitle = Object.fromEntries(f.threads.map(x => [x.title, x]));
  assert.deepEqual(Object.keys(byTitle).sort(), ['Alpha thread', 'Beta grind', 'Gamma compacts']);
  assert.equal(byTitle['Alpha thread'].te, 5);
  assert.equal(byTitle['Alpha thread'].sl, 3);
  assert.equal(byTitle['Alpha thread'].unp, 2);
  assert.equal(byTitle['Beta grind'].maxG, 100);
  assert.equal(byTitle['Gamma compacts'].comp, 2);

  assert.equal(snap.errTotal, 1);
  assert.equal(snap.recentErrors[0].model, 'claude-opus-5-5');
  assert.equal(snap.recentErrors[0].modelFromThread, true);
  const tree = snap.trees.find(x => x.title === 'Alpha thread');
  assert.equal(tree.threads, 2);
  assert.equal(tree.unp, 2);
  assert.deepEqual(tree.kids.map(k => [k.title, k.rel, k.src]), [['Alpha subagent', 'subagent', 'mcp']]);
  assert.equal(snap.empty, false);
});

test('the server is read-only, loopback-only, never leaks content and stops on SIGTERM', { timeout: 30000 }, async t => {
  const path = join(await home(t), 'lite.db');
  seed(path);
  const digest = async () => createHash('sha256').update(await readFile(path)).digest('hex');
  const before = await digest();
  const { url, child, exited } = await serve(t, path);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);

  const api = await call(url + '/api/dashboard');
  assert.equal(api.status, 200);
  assert.equal(api.headers['cache-control'], 'no-store');
  assert.equal(api.headers['x-content-type-options'], 'nosniff');
  const snap = JSON.parse(api.body);
  assert.equal(total(snap, col.unp), 2);
  const page = await call(url + '/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /connect-src 'self'/);
  assert.doesNotMatch(page.body, /https?:\/\/(?!127\.0\.0\.1|www\.w3\.org)/, 'no external requests from the page');
  const font = await call(url + '/fonts/AtkinsonNext-latin.woff2');
  assert.equal(font.headers['content-type'], 'font/woff2');
  const gz = await call(url + '/api/dashboard', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  for (const body of [api.body, page.body, (await call(url + '/api/status')).body]) assert.ok(!body.includes(CANARY));
  assert.ok(!api.body.includes('PRIVATE'));

  assert.equal((await call(url + '/', { headers: { Host: 'evil.example' } })).status, 403);
  assert.equal((await call(url + '/api/dashboard', { headers: { Host: 'evil.example:' + new URL(url).port } })).status, 403);
  assert.equal((await call(url + '/api/dashboard', { headers: { Host: 'localhost:' + new URL(url).port } })).status, 200);
  assert.equal((await call(url + '/api/refresh', { method: 'POST', headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await call(url + '/api/refresh')).status, 405);
  assert.equal((await call(url + '/../../etc/passwd')).status, 404);

  // Concurrent refreshes share one run and both report the same new snapshot.
  const [a, b] = await Promise.all([call(url + '/api/refresh', { method: 'POST' }), call(url + '/api/refresh', { method: 'POST' })]);
  const [sa, sb] = [JSON.parse(a.body), JSON.parse(b.body)];
  assert.equal(sa.generatedAt, sb.generatedAt);
  assert.notEqual(sa.generatedAt, snap.generatedAt);
  assert.equal(sa.lastError, null);
  assert.equal(JSON.parse((await call(url + '/api/dashboard')).body).generatedAt, sa.generatedAt, 'refresh answers with the snapshot it built');

  child.kill('SIGTERM');
  const [code, signal] = await exited;
  assert.deepEqual([code, signal], [0, null]);
  assert.equal(await digest(), before, 'lite.db bytes are unchanged');
});

test('empty and table-less databases produce a clean, finite snapshot', { timeout: 30000 }, async t => {
  const dir = await home(t);
  const bare = join(dir, 'bare.db');
  new DatabaseSync(bare).close();
  const empty = join(dir, 'empty.db');
  seed(empty);
  const db = new DatabaseSync(empty); db.exec('DELETE FROM observations'); db.close();
  for (const path of [bare, empty]) {
    const snap = aggregate(path, { now: BASE });
    assert.equal(snap.empty, true);
    assert.equal(snap.days.length, 45);
    assert.deepEqual([snap.cube, snap.trees, snap.friction.turns, snap.friction.threads], [[], [], [], []]);
    assert.equal(snap.maxT, new Date(BASE).toISOString());
  }
  const { url } = await serve(t, bare);
  const api = await call(url + '/api/dashboard');
  assert.equal(api.status, 200);
  assert.doesNotMatch(api.body, /NaN|Infinity/);
  assert.equal(JSON.parse(api.body).empty, true);
});
