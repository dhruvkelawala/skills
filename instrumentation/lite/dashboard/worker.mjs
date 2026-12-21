// Builds one dashboard snapshot off the server's event loop. node:sqlite is synchronous and a full
// pass over lite.db takes seconds, so the HTTP thread never runs it.
import { parentPort, workerData } from 'node:worker_threads';
import { aggregate } from './aggregate.mjs';

const started = performance.now();
const snapshot = aggregate(workerData.dbPath);
parentPort.postMessage({ json: JSON.stringify(snapshot), generatedAt: snapshot.generatedAt, maxT: snapshot.maxT, ms: Math.round(performance.now() - started) });
