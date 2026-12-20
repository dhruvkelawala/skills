#!/usr/bin/env node
// node instrumentation/threads/cli.mjs pass | backfill <from> | recount <from> <to> | report <from> <to> | models | status | flush [--retry-all]
// Reads the private configuration named by T3_THREADS_CONFIG. Prints one JSON result and always exits 0.
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { configuration } from '../cli.mjs';
import { backfill, pass } from './capture.mjs';
import { recount } from './recount.mjs';
import { flush, status } from './outbox.mjs';
import { defineModels } from './models.mjs';
import { compactionsPerThread, costPerThread, costPerTree, observations } from './queries.mjs';

export async function main(args, env = process.env) {
  try {
    // An empty path keeps configuration() from falling back to the pilot's SKILL_OBSERVABILITY_CONFIG.
    const config = await configuration(env.T3_THREADS_CONFIG ?? '');
    if (!config.enabled) return { status: 'disabled' };
    if (args[0] === 'pass') return await pass(config);
    if (args[0] === 'backfill' && Number.isFinite(Date.parse(args[1]))) return await backfill(config, { from: args[1] });
    // Per-session totals name local threads, so they stay on this machine.
    if (args[0] === 'recount' && Number.isFinite(Date.parse(args[1])) && Number.isFinite(Date.parse(args[2]))) return await recount({ home: homedir(), t3Database: config.t3Database, from: args[1], to: args[2] });
    if (args[0] === 'report' && Number.isFinite(Date.parse(args[1])) && Number.isFinite(Date.parse(args[2]))) {
      const rows = await observations(config, { from: args[1], to: args[2] });
      return { threads: costPerThread(rows), trees: costPerTree(rows), compactions: compactionsPerThread(rows) };
    }
    if (args[0] === 'models') return await defineModels(config);
    if (args[0] === 'status') return await status(config);
    if (args[0] === 'flush' && (args.length === 1 || (args.length === 2 && args[1] === '--retry-all'))) {
      return await flush(config, { retryAll: args[1] === '--retry-all' });
    }
    return { status: 'unavailable', reason: 'usage: pass | backfill <from> | recount <from> <to> | report <from> <to> | models | status | flush [--retry-all]' };
  } catch { return { status: 'unavailable' }; }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await main(process.argv.slice(2))));
}
