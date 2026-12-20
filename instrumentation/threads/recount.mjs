// An independent recount of each session's tokens straight from the transcripts, to check what the capture sent.
// Antigravity shares the protobuf projection. JSONL parsing and all token arithmetic are independent.
import { conversations, steps } from './antigravity.mjs';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { basename, dirname, join } from 'node:path';

export async function recount({ home, t3Database, from, to }) {
  const start = Date.parse(from), end = Date.parse(to);
  const threads = new Map();
  if (t3Database) {
    const db = new DatabaseSync(t3Database, { readOnly: true });
    try {
      for (const row of db.prepare("SELECT thread_id, json_extract(payload_json, '$.nativeThreadRef.nativeId') AS native FROM orchestration_v2_projection_provider_threads").all()) if (row.thread_id && row.native) threads.set(row.native, row.thread_id);
    } finally { db.close(); }
  }

  const files = await conversations(home, start, t3Database);
  for (const top of await readdir(home)) {
    const runtime = top.startsWith('.claude') ? 'claude' : top.startsWith('.codex') ? 'codex' : null;
    if (!runtime) continue;
    for (const folder of runtime === 'claude' ? ['projects'] : ['sessions', 'archived_sessions']) {
      const root = join(home, top, folder);
      for (const name of await readdir(root, { recursive: true }).catch(() => [])) {
        if (!name.endsWith('.jsonl')) continue;
        const info = await stat(join(root, name)).catch(() => null);
        if (info?.isFile() && info.mtimeMs >= start) files.push({ runtime, path: join(root, name), born: info.birthtimeMs });
      }
    }
  }
  files.sort((a, b) => a.born - b.born || a.path.localeCompare(b.path));

  const owner = new Map();   // request -> [transcript that first holds it, its session]
  const usage = new Map();   // request -> tokens
  for (const file of files) {
    if (file.runtime === 'antigravity') {
      const session = threads.get(file.native) ?? 'antigravity:' + file.native;
      // Commit only complete reads. A busy or vanished DB must not claim partial ownership.
      const requests = new Map();
      try {
        for (const { counters, source, start: at } of steps(file)) {
          if (!counters || Date.parse(at) < start) continue;
          const tokens = [2, 3, 4, 5].reduce((n, field) => n + (counters[field] ?? 0), 0);
          requests.set(source, { at, tokens });
        }
      } catch { continue; }
      for (const [source, { at, tokens }] of requests) {
        const key = 'antigravity|' + source;
        if (Date.parse(at) >= end || owner.has(key)) continue;
        owner.set(key, [file.path, session]);
        usage.set(key, tokens);
      }
      continue;
    }
    let native = basename(file.path, '.jsonl');
    if (file.runtime === 'claude' && basename(dirname(file.path)) === 'subagents') native = basename(dirname(dirname(file.path)));
    const requests = new Map();
    let named = false;
    // A transcript that vanished or became unreadable since the scan is left out, as the capture leaves it unread.
    try {
      for await (const line of lines(file.path)) {
        let row;
        try { row = JSON.parse(line); } catch { continue; }
        // A Codex transcript names its own session in its first session_meta; a fork copies its parent's later on.
        if (file.runtime === 'codex' && row.type === 'session_meta' && !named) {
          named = true;
          native = row.payload?.source?.subagent && row.payload.parent_thread_id ? row.payload.parent_thread_id : row.payload?.id ?? native.slice(-36);
        }
        const time = Date.parse(row.timestamp);
        if (!(time >= start && time < end)) continue;
        if (file.runtime === 'claude' && row.type === 'assistant' && row.message?.id && row.message.usage) {
          const u = row.message.usage;
          const seen = requests.get(row.message.id) ?? [0, 0, 0, 0];
          requests.set(row.message.id, [u.input_tokens, u.output_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens].map((n, i) => Math.max(seen[i], Number.isSafeInteger(n) ? n : 0)));
        }
        if (file.runtime === 'codex' && row.type === 'token_usage_record' && row.payload?.response_id) {
          const u = row.payload.usage ?? {};
          requests.set(row.payload.response_id, [u.input_tokens, u.output_tokens].map((n) => Number.isSafeInteger(n) ? n : 0));
        }
      }
    } catch { continue; }
    if (file.runtime === 'codex' && !native) continue;
    const session = threads.get(native) ?? `${file.runtime}:${native}`;
    for (const [id, counts] of requests) {
      const key = `${file.runtime}|${id}`;
      if (owner.has(key) && owner.get(key)[0] !== file.path) continue;
      owner.set(key, [file.path, session]);
      usage.set(key, counts.reduce((sum, n) => sum + n, 0));
    }
  }

  const totals = {};
  for (const [key, [, session]] of owner) {
    totals[session] ??= { requests: 0, tokens: 0 };
    totals[session].requests++;
    totals[session].tokens += usage.get(key);
  }
  return totals;
}

// JSONL lines split on newlines only. node:readline also splits on U+2028 and U+2029, which may sit inside a JSON string.
async function* lines(path) {
  let pending = '';
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) {
    const parts = (pending + chunk).split('\n');
    pending = parts.pop();
    yield* parts;
  }
  if (pending) yield pending;
}
