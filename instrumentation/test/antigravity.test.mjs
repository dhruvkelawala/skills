import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fixture, sessionTotals } from './threads-fixture.mjs';
import { pass } from '../threads/capture.mjs';
import { recount } from '../threads/recount.mjs';
import { traceId } from '../threads/contract.mjs';

const integer = n => n < 128 ? [n] : [128 | (n & 127), ...integer(Math.floor(n / 128))];
function proto(fields) {
  return Buffer.concat(Object.entries(fields).map(([key, value]) => {
    if (typeof value === 'number') return Buffer.from([...integer(key * 8), ...integer(value)]);
    const bytes = Buffer.from(value);
    return Buffer.concat([Buffer.from([...integer(key * 8 + 2), ...integer(bytes.length)]), bytes]);
  }));
}

test('Antigravity reads only step metadata, joins Nightly, follows WAL commits and recounts uncached input plus cache', async t => {
  const f = await fixture();
  t.after(() => f.close());
  const nativeId = 'abcdefff-1234-4321-8123-123456789012';
  const from = '2026-11-22T11:00:00Z', to = '2026-11-22T12:00:00Z';
  f.thread({ id: 'neon', nativeId, runs: [[from, null]] });
  const dir = join(f.home, 'providers/antigravity/profile/antigravity-acp/conversations');
  await mkdir(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, nativeId + '.db'));
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE steps(idx INTEGER PRIMARY KEY, metadata BLOB)');
  const secret = 'NEVER_SEND_PAYLOAD';
  const stamp = proto({ 1: Date.parse(from) / 1000, 2: 100000000 });
  const insert = db.prepare('INSERT INTO steps(metadata) VALUES (?)');
  const generation = id => proto({ 1: stamp, 8: stamp, 12: 'turn', 9: proto({
    1: 1532, 2: 20, 3: 13, 5: 100, 9: 5, 11: id, 8: secret,
  }), 30: secret });
  insert.run(generation('response-1'));
  insert.run(proto({ 1: stamp, 8: stamp, 4: proto({ 1: 'call', 2: 'search', 3: secret, 5: secret }) }));
  const capture = () => pass(f.config(), { home: f.home });
  try {
    assert.equal((await capture()).events, 2);
    assert.equal((await capture()).events, 0);
    insert.run(generation('response-2'));
    assert.equal((await capture()).events, 1);
  } finally { db.close(); }
  assert.equal((await capture()).events, 0);
  const [first, tool] = f.spans;
  assert.equal(tool.name, 'search');
  assert.equal(first.traceId, traceId('neon', 'run:neon:0'));
  assert.equal(first.attributes['langfuse.observation.model.name'], 'gemini-4-neon');
  assert.equal(first.attributes['langfuse.observation.metadata.effort'], 'high');
  assert.deepEqual(JSON.parse(first.attributes['langfuse.observation.usage_details']), {
    input: 20, output: 8, input_cache_read: 100, output_reasoning: 5,
  });
  assert.deepEqual(sessionTotals(f.spans), { neon: { requests: 2, tokens: 266 } });
  assert.deepEqual(await recount({ home: f.home, t3Database: f.database, from, to }), sessionTotals(f.spans));
  assert.equal((await readdir(dir)).length, 1);
  assert.ok(!f.bodies.join('').includes(secret));
  assert.ok(!(await readFile(join(f.home, 'outbox/state.json'), 'utf8')).includes(secret));
});
