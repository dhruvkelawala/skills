#!/usr/bin/env node
import { mkdirSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { initialize, prune, pruneInWorker } from './retention.mjs';

process.umask(0o077);
process.env.TELEMETRY_ENABLED = 'false';
process.env.DO_NOT_TRACK = '1';
delete process.env.LANGFUSE_LITE_ALLOWED_HOSTS;
const [command, directory, port = '3307'] = process.argv.slice(2);
if (!directory || !isAbsolute(directory) || !['serve', 'prune'].includes(command) || !/^\d+$/.test(port)) {
  throw new Error('usage: run.mjs serve|prune /absolute/private/directory [port]');
}
const path = join(directory, 'lite.db');
if (command === 'prune') {
  console.log(JSON.stringify(prune(path)));
} else {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (statSync(directory).mode & 0o077) throw new Error('private directory required');
  initialize(path);
  // The pinned CLI exports main and otherwise runs it on import.
  globalThis.__LANGFUSE_LITE_NO_MAIN__ = true;
  const { main } = await import('langfuse-lite/dist/cli.js');
  let running = false;
  const maintain = async () => {
    if (running) return;
    running = true;
    try { console.log(JSON.stringify(await pruneInWorker(path))); }
    catch (error) { console.error('Lite maintenance failed', error.code ?? error.name); }
    finally { running = false; }
  };
  setTimeout(maintain, 60000).unref();
  setInterval(maintain, 86400000).unref();
  await main(['serve', '--db', path, '--host', '127.0.0.1', '--port', port]);
}
