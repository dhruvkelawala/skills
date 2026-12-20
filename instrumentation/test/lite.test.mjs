import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initialize, prune, pruneInWorker } from '../lite/retention.mjs';
import { cutover } from '../lite/cutover.mjs';
import { observations, costPerTree, compactionsPerThread } from '../threads/queries.mjs';
import { defineModels } from '../threads/models.mjs';
import { Outbox } from '../threads/outbox.mjs';
import { emit } from '../delivery.mjs';

async function home(t) {
  const path = await mkdtemp(join(tmpdir(), 'lite-test-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test('45-day cleanup retains current observations in mixed envelopes, respects a reader and converges', async t => {
  const path = join(await home(t), 'lite.db');
  initialize(path);
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE otlp_requests(id INTEGER PRIMARY KEY);
    CREATE TABLE observations(id TEXT PRIMARY KEY, start_time TEXT, otlp_request_id INTEGER REFERENCES otlp_requests(id));
    CREATE TABLE scores(timestamp TEXT);
    INSERT INTO otlp_requests VALUES (1),(2),(3);
    INSERT INTO observations VALUES ('old','2026-11-04T23:59:59.999Z',1),
      ('boundary','2026-11-05T00:00:00.000Z',1), ('new','2026-11-25T00:00:00.000Z',2);
    INSERT INTO scores VALUES ('2026-11-03T00:00:00.000Z'),('2026-12-01T00:00:00.000Z');
    BEGIN; SELECT * FROM observations;`);
  const now = Date.parse('2026-12-20T00:00:00Z');
  const first = prune(path, now);
  assert.deepEqual(first, { cutoff: '2026-11-05T00:00:00.000Z', incremental: true, checkpointBusy: true, observations: 1, scores: 1, requests: 2 });
  assert.equal(db.prepare('SELECT count(*) n FROM observations').get().n, 3);
  db.exec('COMMIT');
  const second = prune(path, now);
  assert.deepEqual(second, { ...first, checkpointBusy: false, observations: 0, scores: 0, requests: 0 });
  assert.deepEqual(db.prepare('SELECT id, otlp_request_id FROM observations ORDER BY id').all().map(Object.values), [['boundary', null], ['new', 2]]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('Lite report reads only thread rows in [from,to), including null costs and lineage', async t => {
  const liteDatabase = join(await home(t), 'lite.db');
  const db = new DatabaseSync(liteDatabase);
  db.exec(`CREATE TABLE observations(id TEXT, scope_name TEXT, start_time TEXT, type TEXT, session_id TEXT, total_cost REAL, metadata TEXT, model TEXT);
    INSERT INTO observations VALUES
    ('a','t3-thread/v1','2026-11-20T00:00:00.000Z','GENERATION','child',NULL,'{"launcher":"root"}','unknown'),
    ('b','t3-thread/v1','2026-11-21T00:00:00.000Z','EVENT','child',NULL,'{"kind":"compaction","trigger":"auto"}',NULL),
    ('c','skill-run/v1','2026-11-22T00:00:00.000Z','GENERATION','pilot',5,'{}','pilot'),
    ('no-meta','t3-thread/v1','2026-11-20T01:00:00.000Z','SPAN','other',NULL,NULL,NULL),
    ('d','t3-thread/v1','2026-11-23T00:00:00.000Z','EVENT','late',NULL,'{}',NULL)`);
  db.close();
  const rows = await observations({ liteDatabase }, { from: '2026-11-20', to: '2026-11-23' });
  assert.equal(rows.length, 3);
  assert.deepEqual(costPerTree(rows), { root: { threads: ['child'], cost: null, unpriced: 1, requests: 1 } });
  assert.equal(compactionsPerThread(rows).child.auto, 1);
  assert.deepEqual((await defineModels({ liteDatabase })).models.map(Object.values), [['unknown', 1, 1]]);
});

test('cutover probes Lite, preserves rejected batches, and retries exhausted thread and pilot queues explicitly', async t => {
  const directory = await home(t);
  const config = join(directory, 'config.json');
  let reject = true;
  const auth = [];
  const server = createServer((req, res) => {
    if (req.method === 'GET') {
      res.writeHead(501);
      return res.end(JSON.stringify({ message: 'langfuse-lite does not implement GET /api/public/models' }));
    }
    auth.push(req.headers.authorization);
    res.end(reject ? '{"partialSuccess":{"rejectedSpans":1}}' : '{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const c = { enabled: true, directory, maxAttempts: 1, endpoint: 'http://127.0.0.1:' + server.address().port, publicKey: 'old', secretKey: 'old' };
  await writeFile(config, JSON.stringify(c), { mode: 0o600 });
  const queue = new Outbox(c);
  await queue.add({ spanId: 'a' });
  await queue.seal();
  await emit(c, { workflow: 'w', attempt: 'a', invocation: 'i', skill: 'research', kind: 'skill.started', eventKey: 'start', time: '2026-11-20T00:00:00Z' });
  for (const kind of ['threads', 'pilot']) {
    reject = true;
    assert.equal((await cutover(kind, config)).pending, 1);
    assert.equal((await cutover(kind, config, '--flush')).exhausted, 1);
    reject = false;
    assert.equal((await cutover(kind, config, '--flush')).delivered, 1);
    assert.equal((await cutover(kind, config, '--flush')).delivered, 0);
  }
  assert.equal(auth.length, 4);
  assert.ok(auth.every(v => v === 'Basic ' + Buffer.from('pk-lf-local:sk-lf-local').toString('base64')));
  await writeFile(config, JSON.stringify({ ...c, endpoint: 'https://example.org' }));
  await assert.rejects(cutover('threads', config, '--flush'), /loopback/);
});

test('pruning across chunk boundaries detaches every mixed envelope, even with unlinked expired spans', async t => {
  const path = join(await home(t), 'lite.db');
  initialize(path);
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE otlp_requests(id INTEGER PRIMARY KEY);
    CREATE TABLE observations(start_time TEXT, otlp_request_id INTEGER REFERENCES otlp_requests(id));
    CREATE TABLE scores(timestamp TEXT);
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i < 601)
      INSERT INTO otlp_requests SELECT i FROM ids;
    INSERT INTO observations SELECT '2026-11-01', NULL FROM otlp_requests;
    INSERT INTO observations SELECT '2026-11-02', id FROM otlp_requests;
    INSERT INTO observations SELECT '2026-12-01', id FROM otlp_requests;`);
  const now = Date.parse('2026-12-20T00:00:00Z');
  const result = await pruneInWorker(path, now);
  assert.equal(result.observations, 1202);
  assert.equal(result.requests, 601);
  assert.equal(db.prepare('SELECT count(*) n FROM observations WHERE otlp_request_id IS NULL').get().n, 601);
  assert.equal(prune(path, now).requests, 0);
});
