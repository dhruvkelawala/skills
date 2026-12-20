// Short-lived worker thread. Only the database path and aggregate counts cross the boundary.
import { parentPort, workerData } from 'node:worker_threads';
import { prune } from './retention.mjs';

parentPort.postMessage(prune(workerData.path, workerData.now));
