// Antigravity stores one SQLite trajectory per cascade. Only steps.metadata is needed.
// Field numbers from CortexStepMetadata, ChatToolCall and ModelUsageStats (ACP 1.6.1).
import { readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const models = new Map([
  [1532, ['gemini-4-neon', 'high']], [1533, ['gemini-4-neon', 'medium']],
  [1534, ['gemini-4-neon', 'low']], [1535, ['gemini-4-neon', 'xhigh']],
  [1467, ['gemini-4-neon', 'high']], [1525, ['gemini-4-hydrogen', 'high']],
  [1530, ['gemini-4-hydrogen-tiered-high', 'high']], [1427, ['gemini-4-carbon', 'high']],
  [1018, ['gemini-3-flash']],
]);

export async function conversations(home, since, t3Database) {
  const roots = ['antigravity-acp', 'antigravity', 'antigravity-cli'].map(name => join(home, '.gemini', name));
  const providers = join(t3Database ? dirname(t3Database) : join(home, '.t3', 'userdata'), 'providers', 'antigravity');
  for (const profile of await readdir(providers).catch(() => [])) roots.push(join(providers, profile, 'antigravity-acp'));
  const files = [];
  for (const root of roots) {
    const dir = join(root, 'conversations');
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isFile() || !/^[a-f0-9-]{36}\.db$/i.test(entry.name)) continue;
      const path = join(dir, entry.name);
      const info = await stat(path).catch(() => null);
      if (!info) continue;
      const wal = await stat(path + '-wal').catch(() => null);
      const mtime = Math.max(info.mtimeMs, wal?.mtimeMs ?? 0);
      if (mtime >= since) files.push({ runtime: 'antigravity', native: entry.name.slice(0, -3), path,
        size: info.size + (wal?.size ?? 0), mtime, born: info.birthtimeMs, ino: info.ino, wal: Boolean(wal) });
    }
  }
  return files;
}

// Skip unselected protobuf fields by wire length without decoding their bytes.
function fields(bytes, wanted) {
  const result = {};
  let pos = 0;
  function integer() {
    let n = 0;
    for (let shift = 0; shift < 70 && pos < bytes.length; shift += 7) {
      const byte = bytes[pos++];
      n += (byte & 127) * 2 ** shift;
      if (!(byte & 128)) return n;
    }
    throw new Error('invalid varint');
  }
  while (pos < bytes.length) {
    const tag = integer(), key = tag >>> 3, wire = tag & 7;
    if (wire === 0) {
      const n = integer();
      if (wanted.includes(key) && Number.isSafeInteger(n)) result[key] = n;
    } else if (wire === 2) {
      const length = integer();
      if (wanted.includes(key)) result[key] = bytes.subarray(pos, pos + length);
      pos += length;
    } else if (wire === 1 || wire === 5) pos += wire === 1 ? 8 : 4;
    else throw new Error('invalid wire type');
    if (pos > bytes.length) throw new Error('truncated metadata');
  }
  return result;
}

function time(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length) return;
  const stamp = fields(bytes, [1, 2]);
  const seconds = stamp[1], nanos = stamp[2] ?? 0;
  if (!Number.isSafeInteger(seconds) || !Number.isSafeInteger(nanos) || nanos >= 1e9) return;
  const ms = seconds * 1000 + Math.floor(nanos / 1e6);
  if (ms <= 8.64e15) return new Date(ms).toISOString();
}

const string = bytes => bytes instanceof Uint8Array ? Buffer.from(bytes).toString() : undefined;

// Shared wire projection. Recount sums raw counters independently of the span mapping.
export function* steps(file) {
  // SQLite can create -shm and -wal even on a read-only open of a dormant WAL database.
  const url = pathToFileURL(file.path);
  if (!file.wal) url.search = 'immutable=1';
  const db = new DatabaseSync(url.href, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=3000');
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='steps'").get()) return;
    for (const { metadata } of db.prepare('SELECT metadata FROM steps WHERE metadata IS NOT NULL ORDER BY idx').iterate()) {
      const m = fields(metadata, [1, 4, 8, 9, 12]);
      if (!m[1] || !(m[9] || m[4])) continue;
      const start = time(m[1]), end = time(m[8]), turn = string(m[12]);
      if (!start) continue;
      if (m[9]) {
        const u = fields(m[9], [1, 2, 3, 4, 5, 7, 9, 11]);
        const source = string(u[11]) || string(u[7]);
        if (source) yield { start, end, turn, source, counters: u };
      }
      if (m[4] && end) {
        const tool = fields(m[4], [1, 2]);
        if (tool[1] && tool[2]) yield { start, end, turn, source: string(tool[1]), name: string(tool[2]) };
      }
    }
  } finally { db.close(); }
}

export function* antigravity(file) {
  for (const { counters: u, ...step } of steps(file)) {
    if (!u) { yield { ...step, kind: 'tool' }; continue; }
    const [model, effort] = models.get(u[1]) ?? [];
    yield { ...step, kind: 'generation', model, effort, provider: 'antigravity',
      usage: { input: u[2] ?? 0, output: u[3] ?? 0, cacheWrite: u[4] ?? 0, cacheRead: u[5] ?? 0,
        reasoning: u[9] ?? 0, inputIncludesCache: false, outputIncludesReasoning: true } };
  }
}
