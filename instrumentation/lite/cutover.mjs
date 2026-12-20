// Inspect first. Only --flush retries buffered records, including exhausted ones,
// under the ordinary outbox lock. Never forward the old project's credentials.
import { pathToFileURL } from 'node:url';
import { configuration } from '../cli.mjs';
import * as pilot from '../delivery.mjs';
import * as threads from '../threads/outbox.mjs';

export async function cutover(kind, path, action) {
  const queue = kind === 'threads' ? threads : kind === 'pilot' ? pilot : null;
  if (!queue || !path || (action && action !== '--flush')) throw new Error('usage: cutover.mjs threads|pilot /private/config.json [--flush]');
  const config = await configuration(path);
  if (!config.enabled || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(config.endpoint)) throw new Error('enabled loopback configuration required');
  const target = { ...config, publicKey: 'pk-lf-local', secretKey: 'sk-lf-local', timeoutMs: 60000 };
  const probe = await fetch(new URL('/api/public/models', target.endpoint), { redirect: 'error', signal: AbortSignal.timeout(3000) });
  if (probe.status !== 501 || !(await probe.json()).message?.startsWith('langfuse-lite does not implement')) throw new Error('expected Lite 0.1.2');
  if (!action) return queue.status(target);
  return queue.flush(target, { retryAll: true });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = await cutover(...process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!['available', 'flushed'].includes(result.status) || (result.status === 'flushed' && (result.pending || result.exhausted || result.rejected))) process.exitCode = 1;
}
