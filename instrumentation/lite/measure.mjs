// Reproduce read latencies and cardinalities without printing any session identifiers.
import { statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { liteObservations } from './read.mjs';
import { compactionsPerThread, costPerThread, costPerTree } from '../threads/queries.mjs';
import { SCHEMA } from '../threads/contract.mjs';

const [path, from, to] = process.argv.slice(2);
const ms = {};
function time(fn, ...args) {
  const start = performance.now();
  const result = fn(...args);
  ms[fn.name] = Math.round(performance.now() - start);
  return result;
}
const rows = time(liteObservations, path, { from, to });
const threads = time(costPerThread, rows);
const trees = time(costPerTree, rows);
const compactions = time(compactionsPerThread, rows);
const db = new DatabaseSync(path, { readOnly: true });
try {
  const counts = db.prepare(`WITH spans AS (
    SELECT json_extract(tags, '$[1]') AS runtime, trace_id, session_id, type, total_cost FROM observations
    WHERE scope_name = ? AND start_time >= ? AND start_time < ?
  ), grouped AS (SELECT * FROM spans UNION ALL SELECT 'all',trace_id,session_id,type,total_cost FROM spans)
  SELECT runtime, count(*) AS spans, count(DISTINCT trace_id) AS traces, count(DISTINCT session_id) AS sessions,
    sum(type='GENERATION') AS requests, sum(type='GENERATION' AND total_cost IS NULL) AS unpriced
    FROM grouped GROUP BY runtime`).all(SCHEMA, new Date(from).toISOString(), new Date(to).toISOString());
  console.log(JSON.stringify({ counts, ms, groups: [threads, trees, compactions].map(value => Object.keys(value).length),
    bytes: statSync(path).size, walBytes: statSync(path + '-wal', { throwIfNoEntry: false })?.size ?? 0 }));
} finally { db.close(); }
