// Only read thread metadata. Lite is single-tenant and also contains skill-run/v1.
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../threads/contract.mjs';

function read(path, query) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=3000; PRAGMA query_only=ON');
    return query(db);
  } finally { db.close(); }
}

export function liteObservations(path, { from, to }) {
  return read(path, db => {
    const rows = [];
    const sql = db.prepare(`
      SELECT id, type, session_id AS sessionId, total_cost AS totalCost,
        json_extract(coalesce(metadata, '{}'), '$.kind', '$.trigger', '$.preTokens', '$.postTokens',
          '$.launcher', '$.lineageParent') AS facts
      FROM observations WHERE scope_name = ? AND start_time >= ? AND start_time < ?
      ORDER BY start_time, id`);
    for (const { facts, ...row } of sql.iterate(SCHEMA, new Date(from).toISOString(), new Date(to).toISOString())) {
      const [kind, trigger, preTokens, postTokens, launcher, lineageParent] = JSON.parse(facts);
      rows.push({ ...row, metadata: { kind, trigger, preTokens, postTokens, launcher, lineageParent } });
    }
    return rows;
  });
}

export function liteModels(path) {
  return read(path, db => ({
    pricing: 'built-in only',
    models: db.prepare(`SELECT model, count(*) AS requests, count(*) - count(total_cost) AS unpriced
      FROM observations WHERE scope_name = ? AND type = 'GENERATION' GROUP BY model ORDER BY model`).all(SCHEMA),
  }));
}
