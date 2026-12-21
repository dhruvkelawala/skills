// Read-only, loopback-only dashboard for a Langfuse Lite database.
// Usage: node instrumentation/lite/dashboard.mjs serve /absolute/path/to/lite.db [port]
// It opens lite.db with readOnly and query_only, builds aggregates in a worker thread, keeps the
// latest snapshot in memory and serves it on 127.0.0.1. It never writes to lite.db.
import { createServer } from 'node:http';
import { Worker } from 'node:worker_threads';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const gzipAsync = promisify(gzip);
const ROOT = new URL('./dashboard/', import.meta.url);
const ASSETS = {
  '/': ['index.html', 'text/html; charset=utf-8', 'no-cache'],
  '/fonts/AtkinsonNext-latin.woff2': ['fonts/AtkinsonNext-latin.woff2', 'font/woff2', 'max-age=86400'],
  '/fonts/AtkinsonMono-latin.woff2': ['fonts/AtkinsonMono-latin.woff2', 'font/woff2', 'max-age=86400']
};
// Only loopback names reach the handlers, which blocks DNS rebinding.
const LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/i;
const LOOPBACK_ORIGIN = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/i;
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin' };
export const DEFAULT_PORT = 3308;

const firstLine = e => String(e?.message ?? e).split('\n')[0].slice(0, 200);

export function createDashboard({ dbPath, refreshMs = 60_000, log = () => {} }) {
  const assets = new Map(Object.entries(ASSETS).map(([path, [file, type, cache]]) => [path, { body: readFileSync(new URL(file, ROOT)), type, cache }]));
  let snap = null, inflight = null, worker = null, timer = null, closed = false;
  let lastError = null, lastStamp = null, refreshedAt = null;

  // File size and mtime of lite.db and its WAL. An unchanged pair means no new telemetry.
  const stamp = () => ['', '-wal'].map(suffix => {
    try { const s = statSync(dbPath + suffix); return `${s.size}:${s.mtimeMs}`; } catch { return '-'; }
  }).join('|');

  const status = () => ({
    ready: !!snap, refreshing: !!inflight, generatedAt: snap?.generatedAt ?? null, maxT: snap?.maxT ?? null,
    durationMs: snap?.ms ?? null, refreshedAt, lastError
  });

  // Concurrent callers share one run. A failed run keeps the previous snapshot.
  function refresh({ force = false } = {}) {
    if (inflight) return inflight;
    if (closed) return Promise.resolve(status());
    const current = stamp();
    if (!force && snap && current === lastStamp) { refreshedAt = new Date().toISOString(); return Promise.resolve(status()); }
    inflight = new Promise(resolve => {
      const w = worker = new Worker(new URL('./dashboard/worker.mjs', import.meta.url), { workerData: { dbPath } });
      let settled = false, received = false;
      const finish = error => {
        if (settled) return; settled = true;
        if (error) { lastError = firstLine(error); log(`snapshot failed: ${lastError}`); }
        worker = null; inflight = null; refreshedAt = new Date().toISOString();
        resolve(status());
      };
      w.once('message', async message => {
        received = true;
        try {
          const body = Buffer.from(message.json);
          snap = { body, gz: await gzipAsync(body), generatedAt: message.generatedAt, maxT: message.maxT, ms: message.ms };
          lastStamp = current; lastError = null;
          log(`snapshot ready in ${message.ms} ms (${Math.round(body.length / 1024)} KB)`);
          finish();
        } catch (e) { finish(e); }
      });
      w.once('error', finish);
      // The worker exits right after posting. The message handler is still compressing then, so it settles the run.
      w.once('exit', code => {
        if (closed) finish(new Error('stopped'));
        else if (code) finish(new Error(`aggregator exited with code ${code}`));
        else if (!received) finish(new Error('aggregator exited without a snapshot'));
      });
    });
    return inflight;
  }

  function handle(req, res) {
    const send = (code, headers = {}, body = '') => {
      res.writeHead(code, { ...BASE_HEADERS, ...headers });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const json = (code, value, headers = {}) => send(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }, JSON.stringify(value));
    const text = (code, message, headers = {}) => send(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers }, message + '\n');

    if (!LOOPBACK_HOST.test(req.headers.host || '')) return text(403, 'Forbidden: use http://127.0.0.1');
    const { pathname } = new URL(req.url || '/', 'http://127.0.0.1');
    if (pathname === '/api/refresh') {
      if (req.method !== 'POST') return text(405, 'Method not allowed', { Allow: 'POST' });
      if (req.headers.origin && !LOOPBACK_ORIGIN.test(req.headers.origin)) return text(403, 'Forbidden: cross-origin refresh');
      req.resume();
      return refresh({ force: true }).then(s => json(200, s));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return text(405, 'Method not allowed', { Allow: 'GET, HEAD' });
    if (pathname === '/api/status') return json(200, status());
    if (pathname === '/api/dashboard') {
      if (!snap) return json(503, status(), { 'Retry-After': '1' });
      const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      const body = gz ? snap.gz : snap.body;
      return send(200, {
        'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding',
        'Content-Length': body.length, ...(gz ? { 'Content-Encoding': 'gzip' } : {})
      }, body);
    }
    const asset = assets.get(pathname);
    if (!asset) return text(404, 'Not found');
    send(200, { 'Content-Type': asset.type, 'Cache-Control': asset.cache, 'Content-Length': asset.body.length, ...(pathname === '/' ? { 'Content-Security-Policy': CSP } : {}) }, asset.body);
  }

  const server = createServer((req, res) => {
    try { handle(req, res); } catch (e) {
      log(`request failed: ${firstLine(e)}`);
      if (!res.headersSent) res.writeHead(500, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal error\n');
    }
  });

  const schedule = () => { if (!closed) timer = setTimeout(() => refresh().finally(schedule), refreshMs); };

  return {
    server, refresh, status,
    listen(port = DEFAULT_PORT) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => {
          server.off('error', reject);
          refresh({ force: true }).finally(schedule);
          resolve(server.address());
        });
      });
    },
    async close() {
      closed = true;
      clearTimeout(timer);
      await worker?.terminate();
      server.closeAllConnections();
      await new Promise(resolve => server.close(() => resolve()));
    }
  };
}

function usage(message) {
  if (message) console.error(message);
  console.error('Usage: node instrumentation/lite/dashboard.mjs serve /absolute/path/to/lite.db [port]');
  process.exit(2);
}

async function main([command, dbPath, rawPort]) {
  if (command !== 'serve') usage();
  if (!dbPath || !isAbsolute(dbPath)) usage('lite.db must be an absolute path.');
  if (!existsSync(dbPath)) usage(`No database at ${dbPath}.`);
  const port = rawPort === undefined ? DEFAULT_PORT : Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) usage('Port must be an integer from 0 to 65535.');
  const dashboard = createDashboard({ dbPath, log: line => console.log(line) });
  const address = await dashboard.listen(port);
  console.log(`langfuse-lite dashboard http://127.0.0.1:${address.port} (read-only)`);
  let stopping = false;
  const stop = () => {
    if (stopping) return; stopping = true;
    const force = setTimeout(() => process.exit(1), 5000); force.unref();
    dashboard.close().then(() => process.exit(0), () => process.exit(1));
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

const invoked = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && invoked()) {
  main(process.argv.slice(2)).catch(e => { console.error(firstLine(e)); process.exit(1); });
}
