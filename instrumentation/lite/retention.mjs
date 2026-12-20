import { Worker } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { statSync } from 'node:fs';

// Set the file format before Lite creates any tables. Never rewrite an existing live database.
export function initialize(path) {
  if (statSync(path, { throwIfNoEntry: false })?.size) return;
  const db = new DatabaseSync(path);
  try { db.exec('PRAGMA auto_vacuum=INCREMENTAL; PRAGMA user_version=0'); }
  finally { db.close(); }
}

export function prune(path, now = Date.now()) {
  const cutoff = new Date(now - 45 * 86400000).toISOString();
  if (!statSync(path).size) throw new Error('empty Lite database');
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON;
      CREATE INDEX IF NOT EXISTS lite_observation_request ON observations(otlp_request_id);
      CREATE INDEX IF NOT EXISTS lite_score_time ON scores(timestamp);
      CREATE TEMP TABLE expired(id INTEGER PRIMARY KEY, request_id INTEGER);`);
    const counts = { observations: 0, scores: 0, requests: 0 };
    const expire = db.prepare('INSERT INTO expired SELECT rowid, otlp_request_id FROM observations WHERE start_time < ? LIMIT 500');
    const remove = db.prepare('DELETE FROM observations WHERE rowid IN (SELECT id FROM expired)');
    const scores = db.prepare('DELETE FROM scores WHERE rowid IN (SELECT rowid FROM scores WHERE timestamp < ? LIMIT 500)');
    const requests = db.prepare(`DELETE FROM otlp_requests WHERE id IN (
      SELECT id FROM otlp_requests r WHERE NOT EXISTS
        (SELECT 1 FROM observations o WHERE o.otlp_request_id = r.id) LIMIT 16)`);
    // A raw OTLP envelope can contain both old and current spans. Drop the envelope,
    // keeping the surviving observations queryable. Never split or decode request bodies.
    for (;;) {
      db.exec('BEGIN IMMEDIATE');
      expire.run(cutoff);
      const n = remove.run().changes;
      db.exec('UPDATE observations SET otlp_request_id=NULL WHERE otlp_request_id IN (SELECT request_id FROM expired)');
      const s = scores.run(cutoff).changes, r = requests.run().changes;
      db.exec('DELETE FROM expired; COMMIT');
      counts.observations += n;
      counts.scores += s;
      counts.requests += r;
      if (!n && !s && !r) break;
    }
    // Incremental vacuum frees pages in short transactions. A busy reader can
    // postpone truncation until the next maintenance run without losing writes.
    const incremental = db.prepare('PRAGMA auto_vacuum').get().auto_vacuum === 2;
    if (incremental) {
      const free = db.prepare('PRAGMA freelist_count').get().freelist_count;
      for (let i = 0; i < free; i += 512) db.exec('PRAGMA incremental_vacuum(512)');
    }
    const { busy } = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    return { ...counts, cutoff, incremental, checkpointBusy: Boolean(busy) };
  } finally { db.close(); }
}

// Keep the HTTP event loop available between SQLite write transactions.
export function pruneInWorker(path, now = Date.now()) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./maintenance.mjs', import.meta.url), { workerData: { path, now } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code !== 0) reject(new Error('Lite maintenance worker exited with ' + code));
    });
  });
}
