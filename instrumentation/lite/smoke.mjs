// After npm ci in this directory, run node --test instrumentation/lite/smoke.mjs.
// Use a temporary database and a kernel-assigned port, never the installed agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { toSpan } from '../threads/contract.mjs';
import { Outbox } from '../threads/outbox.mjs';
import { observations } from '../threads/queries.mjs';
import { cutover } from './cutover.mjs';
import { prune, pruneInWorker } from './retention.mjs';

test('pinned Lite starts on loopback, accepts the buffered OTLP format and survives online pruning', { timeout: 15000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lite-smoke-'));
  const server = spawn(process.execPath, [fileURLToPath(new URL('./run.mjs', import.meta.url)), 'serve', directory, '0'],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  const stopped = once(server, 'exit');
  t.after(async () => {
    server.kill('SIGTERM');
    await stopped;
    await rm(directory, { recursive: true, force: true });
  });
  const banner = await Promise.race([once(server.stdout, 'data').then(([data]) => String(data)), stopped.then(() => '')]);
  const endpoint = banner.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(endpoint, 'Lite did not announce a loopback listener');
  const config = { enabled: true, directory: join(directory, 'queue'), endpoint, publicKey: 'local', secretKey: 'local' };
  const path = join(directory, 'threads.json');
  await writeFile(path, JSON.stringify(config), { mode: 0o600 });
  const q = new Outbox(config);
  const from = '2026-10-01', to = '2026-12-20';
  await cutover('threads', path);
  for (const start of [from, '2026-12-10']) {
    await q.add(toSpan({ kind: 'generation', start, source: start, model: 'gemini-4-neon', usage: { input: 10, output: 2 } },
      { runtime: 'antigravity', session: 'test' }));
  }
  await q.seal();
  assert.equal((await cutover('threads', path, '--flush')).delivered, 2);
  const liteDatabase = join(directory, 'lite.db');
  const rows = await observations({ liteDatabase }, { from, to });
  const api = await observations(config, { from: new Date(from).toISOString(), to: new Date(to).toISOString() });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => r.id).sort(), api.map(r => r.id).sort());
  assert.equal((await pruneInWorker(liteDatabase, Date.parse(to))).observations, 1);
  assert.equal(prune(liteDatabase, Date.parse(to)).observations, 0);
  assert.equal((await observations({ liteDatabase }, { from, to })).length, 1);
});
