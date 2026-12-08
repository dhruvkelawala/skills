#!/usr/bin/env node
// Runs the same labelled judgments through every decision model, then scores them side by side.
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { ADAPTERS, AnswerError, checkedAnswer } from './adapters.mjs';
import { score } from './score.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PRIVATE_ROOT = join(homedir(), '.agent', 'decision-bakeoff');
const SPLITS = ['dev', 'held-out'];
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504, 529]);

// ---------- fixtures ----------

/**
 * A fixture directory holds one folder per task: `task.json` (the question and its wordings) and
 * `cases.jsonl` (state, expected answer, split). Every model gets the same state text and wording.
 */
export function loadTasks(dirs) {
  const tasks = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
      const folder = join(dir, name);
      if (!existsSync(join(folder, 'task.json'))) continue;
      tasks.push(loadTask(folder));
    }
  }
  const ids = tasks.map((t) => t.id);
  const dupe = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dupe) throw new Error(`task ${dupe} is defined twice`);
  return tasks;
}

function loadTask(folder) {
  const task = JSON.parse(readFileSync(join(folder, 'task.json'), 'utf8'));
  const where = `${folder}/task.json`;
  if (!['noul', 'choice'].includes(task.type)) throw new Error(`${where}: type must be noul or choice`);
  if (!task.wordings || !Object.keys(task.wordings).length) throw new Error(`${where}: needs at least one wording`);
  const lines = readFileSync(join(folder, 'cases.jsonl'), 'utf8').split('\n').filter((l) => l.trim());
  const cases = lines.map((line, i) => {
    const c = JSON.parse(line);
    const at = `${folder}/cases.jsonl:${i + 1}`;
    if (!SPLITS.includes(c.split)) throw new Error(`${at}: split must be dev or held-out`);
    const options = task.type === 'noul' ? ['true', 'false'] : Object.keys(c.options ?? task.options ?? {});
    const expected = String(c.expected);
    if (!options.includes(expected)) throw new Error(`${at}: expected ${expected} is not an option`);
    for (const wording of Object.values(task.wordings)) fill(JSON.stringify(wording), c.vars ?? {}, at);
    return { ...c, expected };
  });
  return { ...task, folder, cases };
}

/** The question one case asks under one wording, with `{{name}}` filled from the case's vars. */
export function questionFor(task, wordingId, c) {
  const filled = JSON.parse(fill(JSON.stringify(task.wordings[wordingId]), c.vars ?? {}, `${task.id}/${c.id}`));
  if (task.type === 'noul') return { type: 'noul', ...filled };
  // A wording may redescribe the options; the case's shortlist still decides which options are asked.
  const options = c.options ?? task.options;
  const criteria = Object.fromEntries(Object.entries(options).map(([key, text]) => [key, filled.criteria?.[key] ?? text]));
  return { type: 'choice', instructions: filled.instructions, criteria };
}

export function stateText(state) {
  return typeof state === 'string' ? state : JSON.stringify(state, null, 2);
}

function fill(template, vars, where) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in vars)) throw new Error(`${where}: no value for {{${name}}}`);
    return JSON.stringify(String(vars[name])).slice(1, -1);
  });
}

// ---------- contestants ----------

/** Fills `{VAR}` in the URL from the environment. A missing key or URL part means the contestant can't run; it is never swapped. */
export function prepare(contestant, env) {
  const missing = [];
  const url = contestant.url.replace(/\{(\w+)\}/g, (_, name) => env[name] || (missing.push(name), ''));
  const key = env[contestant.auth?.env];
  if (contestant.auth && !contestant.auth.optional && !key) missing.push(contestant.auth.env);
  if (contestant.adapter === 'gateway' && !contestant.provider) missing.push('provider (the Gateway provider slug that may serve it)');
  if (missing.length) return { ...contestant, skip: `missing ${missing.join(', ')}` };
  const headers = { 'content-type': 'application/json', ...ADAPTERS[contestant.adapter].headers?.(contestant), ...contestant.headers };
  if (key) headers[contestant.auth.header.toLowerCase()] = `${contestant.auth.prefix ?? ''}${key}`;
  return { ...contestant, url, headers };
}

// ---------- calls ----------

export function plan(tasks, { split = 'dev', limit, wordings, repeats = 1 }) {
  const jobs = [];
  for (const task of tasks) {
    const cases = task.cases.filter((c) => split === 'all' || c.split === split);
    const chosen = limit ? spread(cases, limit) : cases;
    for (const wordingId of wordings?.length ? wordings.filter((w) => task.wordings[w]) : Object.keys(task.wordings)) {
      for (const c of chosen) for (let repeat = 0; repeat < repeats; repeat += 1) jobs.push({ task, wordingId, case: c, repeat });
    }
  }
  return jobs;
}

/** Takes a deterministic, label-balanced sample so a small smoke run still sees every answer. */
function spread(cases, limit) {
  const byLabel = new Map();
  for (const c of [...cases].sort((a, b) => hash(a.id).localeCompare(hash(b.id)))) {
    byLabel.set(c.expected, [...(byLabel.get(c.expected) ?? []), c]);
  }
  const out = [];
  for (let i = 0; out.length < Math.min(limit, cases.length); i += 1) {
    for (const group of byLabel.values()) if (group[i] && out.length < limit) out.push(group[i]);
  }
  return out;
}

async function call(contestant, job, { fetch, cacheDir, timeoutMs, log }) {
  const question = questionFor(job.task, job.wordingId, job.case);
  const body = ADAPTERS[contestant.adapter].request(contestant, stateText(job.case.state), question);
  const key = hash(JSON.stringify([contestant.id, contestant.url, contestant.model, body, job.repeat]));
  const file = join(cacheDir, contestant.id, `${key}.json`);
  const base = { id: job.case.id, task: job.task.id, wording: job.wordingId, repeat: job.repeat, expected: job.case.expected, category: job.case.category };

  let stored = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (!stored) {
    stored = await send(contestant, body, { fetch, timeoutMs });
    // A rate limit, outage or timeout is the provider's state, not its answer: leave it unstored so a rerun tries again.
    if (stored.status && !RETRYABLE.has(stored.status)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(stored), { mode: 0o600 });
    }
    log?.(`${contestant.id} ${job.task.id}/${job.wordingId} ${job.case.id}: ${stored.status ?? stored.networkError} ${stored.latencyMs ?? ''}ms`);
  }

  if (stored.status !== 200) return { ...base, error: stored.networkError ? 'network' : `http ${stored.status}` };
  try {
    const answer = checkedAnswer(contestant.adapter, stored.body, question);
    // A Gateway routing rule can swap in another model; its answer must not be scored as this contestant's.
    const others = answer.servedModels?.filter((m) => m !== contestant.model) ?? [];
    if (contestant.adapter === 'gateway' && (others.length || !answer.servedModels.length)) return { ...base, error: `served by ${others.join(' and ') || 'an unreported model'}` };
    return { ...base, ...answer, latencyMs: stored.latencyMs, attempts: stored.attempts };
  } catch (error) {
    if (error instanceof AnswerError) return { ...base, error: error.message.startsWith('answer is missing') ? 'malformed answer' : error.message };
    throw error;
  }
}

async function send(contestant, body, { fetch, timeoutMs }) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const started = performance.now();
    try {
      const response = await fetch(contestant.url, {
        method: 'POST',
        headers: contestant.headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        // A redirect would resend the cases, and maybe the key, to another host, so it stops the call as an error.
        redirect: 'manual',
      });
      const text = await response.text();
      const latencyMs = Math.round(performance.now() - started);
      last = { status: response.status, latencyMs, attempts: attempt, body: parseJson(text), at: new Date().toISOString() };
      if (!RETRYABLE.has(response.status)) return last;
      await wait(retryDelay(response.headers.get('retry-after'), attempt));
    } catch (error) {
      last = { networkError: error.name === 'TimeoutError' ? 'timeout' : String(error.message ?? error), attempts: attempt, at: new Date().toISOString() };
      await wait(retryDelay(null, attempt));
    }
  }
  return last;
}

function retryDelay(retryAfter, attempt) {
  const seconds = Number(retryAfter);
  return Math.min(20_000, Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000 * 2 ** (attempt - 1));
}

// ---------- run ----------

export async function run({
  tasks, contestants, env = process.env, fetch = globalThis.fetch, out, split = 'dev', limit, wordings, repeats = 1,
  concurrency = 4, timeoutMs = 60_000, dryRun = false, log,
}) {
  const jobs = plan(tasks, { split, limit, wordings, repeats });
  const prepared = contestants.map((c) => prepare(c, env));
  const ready = prepared.filter((c) => !c.skip);
  const skipped = prepared.filter((c) => c.skip).map((c) => ({ id: c.id, reason: c.skip }));

  if (dryRun) return { dryRun: true, calls: jobs.length, ready: ready.map((c) => c.id), skipped, estimate: estimate(jobs, prepared) };

  const cacheDir = join(out, 'calls');
  checkRunFolder(out);
  mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
  chmodSync(out, 0o700);
  writeFileSync(join(out, RUN_MARKER), '', { mode: 0o600 });

  const results = Object.fromEntries(await Promise.all(ready.map(async (contestant) => {
    const queue = [...jobs];
    const done = [];
    await Promise.all(Array.from({ length: Math.min(concurrency, contestant.maxConcurrency ?? concurrency) }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) done.push(await call(contestant, job, { fetch, cacheDir, timeoutMs, log }));
    }));
    return [contestant.id, done];
  })));

  const summary = summarise(tasks, ready, results, { split, repeats, skipped });
  replaceFile(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
  const perCase = Object.entries(results).flatMap(([contestant, rows]) => rows.map((r) => JSON.stringify({ contestant, ...r })));
  replaceFile(join(out, 'results.jsonl'), `${perCase.join('\n')}\n`);
  replaceFile(join(out, 'report.md'), report(summary));
  return summary;
}

const RUN_MARKER = '.bakeoff-run';
// The public tasks this skill ships, pinned by folder and content. Any other task, including an edited
// or copied one, needs --contestants. Regenerating the fixtures means updating these hashes.
export const SHIPPED_TASKS = {
  'banking77-routing': { folder: 'banking77', task: 'c729933192c4efad03d6769187882063ab0e4a7dcd97e6a1e0f67e5424a3842c', cases: 'de2d4fcf7d3b16887248f5557208e3dd791ef8eba6386a1db0983310b03e3ffa' },
  'banking77-routing-64': { folder: 'banking77-routing-64', task: '2e1d3acfbb563964cb689e18910e462d6b47832d302023dac118a7415d0048c3', cases: 'f351c957a630e23ef69cb8dc9b1c988b45f18847250bf3e4e99c89f6da037e7d' },
};

export function isShippedTask(task) {
  const pin = SHIPPED_TASKS[task.id];
  if (!pin || realpathSync(task.folder) !== realpathSync(join(here, 'fixtures', pin.folder))) return false;
  const sha = (f) => createHash('sha256').update(readFileSync(join(task.folder, f))).digest('hex');
  return sha('task.json') === pin.task && sha('cases.jsonl') === pin.cases;
}

function isInside(path, root) {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Writes beside the target and renames over it, so a link at the target is replaced rather than followed. */
function replaceFile(path, text) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, text, { mode: 0o600, flag: 'wx' });
  renameSync(temp, path);
}

/** Results go to a new folder or an earlier run's, never into this skill or over other files. */
function checkRunFolder(out) {
  let real = resolve(out);
  const rest = [];
  while (!existsSync(real)) { rest.unshift(basename(real)); real = dirname(real); }
  if (isInside(join(realpathSync(real), ...rest), realpathSync(here))) throw new Error(`--out ${out} is inside the bakeoff folder; pick a folder outside the skill`);
  if (existsSync(out) && readdirSync(out).length && !lstatSync(join(out, RUN_MARKER), { throwIfNoEntry: false })?.isFile()) throw new Error(`--out ${out} already holds files and is not an earlier run; pick a new folder`);
}

function estimate(jobs, contestants) {
  const tokens = jobs.reduce((sum, job) => sum + Math.ceil((stateText(job.case.state).length + JSON.stringify(questionFor(job.task, job.wordingId, job.case)).length) / 4), 0);
  return Object.fromEntries(contestants.map((c) => [c.id, {
    calls: jobs.length,
    approxInputTokens: tokens,
    approxCostUsd: c.pricePerMillionInput == null ? null : (tokens * c.pricePerMillionInput) / 1e6,
  }]));
}

export function summarise(tasks, contestants, results, meta) {
  const rows = [];
  for (const task of tasks) {
    for (const wordingId of Object.keys(task.wordings)) {
      for (const contestant of contestants) {
        const mine = (results[contestant.id] ?? []).filter((r) => r.task === task.id && r.wording === wordingId);
        if (mine.length) rows.push({ task: task.id, wording: wordingId, contestant: contestant.id, model: mine.find((r) => r.model)?.model ?? null, ...score(mine, contestant) });
      }
    }
  }
  const notes = contestants.filter((c) => c.note).map((c) => ({ id: c.id, note: c.note }));
  return { at: new Date().toISOString(), ...meta, tasks: tasks.map((t) => ({ id: t.id, source: t.source, type: t.type })), notes, rows };
}

export function report(summary) {
  const pct = (v) => (v == null ? '–' : `${(v * 100).toFixed(1)}%`);
  const num = (v, d = 3) => (v == null ? '–' : v.toFixed(d));
  const lines = [`# Decision model bakeoff`, '', `Run ${summary.at}, split \`${summary.split}\`, ${summary.repeats} repeat(s).`, ''];
  for (const task of summary.tasks) {
    lines.push(`## ${task.id}`, '', task.source ? `Source: ${task.source}` : '', '');
    lines.push('| Contestant | Wording | n | Accuracy | Decided alone at ≤5% error | ECE | Brier | p50 ms | p95 ms | $ per 1,000 | Errors |');
    lines.push('| --- | --- | --: | --: | --: | --: | --: | --: | --: | --: | --- |');
    const rows = summary.rows.filter((r) => r.task === task.id).sort((a, b) => (b.accuracy ?? 0) - (a.accuracy ?? 0));
    for (const r of rows) {
      const errors = Object.entries(r.errors).map(([k, v]) => `${k} ×${v}`).join(', ') || '–';
      lines.push(`| ${r.contestant} | ${r.wording} | ${r.n} | ${pct(r.accuracy)} | ${pct(r.automated.share)} | ${num(r.ece)} | ${num(r.brier)} | ${r.latencyMs.p50 ?? '–'} | ${r.latencyMs.p95 ?? '–'} | ${r.costPer1000 == null ? '–' : `$${r.costPer1000.toFixed(4)}`} | ${errors} |`);
    }
    lines.push('');
  }
  if (summary.notes?.length) {
    lines.push('## Contestant notes', '', ...summary.notes.map((n) => `- ${n.id}: ${n.note}`), '');
  }
  if (summary.skipped?.length) {
    lines.push('## Could not run', '', ...summary.skipped.map((s) => `- ${s.id}: ${s.reason}`), '');
  }
  return lines.join('\n');
}

// ---------- helpers ----------

function hash(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return { unparsed: text.slice(0, 2000) };
  }
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------- CLI ----------

async function main() {
  const { values } = parseArgs({
    options: {
      fixtures: { type: 'string' },
      tasks: { type: 'string' },
      contestants: { type: 'string' },
      wordings: { type: 'string' },
      split: { type: 'string', default: 'dev' },
      limit: { type: 'string' },
      repeats: { type: 'string', default: '1' },
      concurrency: { type: 'string', default: '4' },
      out: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) {
    console.log(readFileSync(join(here, 'README.md'), 'utf8'));
    return;
  }
  if (!['dev', 'held-out', 'all'].includes(values.split)) throw new Error('--split must be dev, held-out or all');

  const list = (v) => v?.split(',').map((s) => s.trim()).filter(Boolean);
  // Only the bundled public fixtures load by default. Private ones are named with --fixtures, and then every model they go to is named too.
  const fixtureDirs = list(values.fixtures)?.map((d) => resolve(d)) ?? [join(here, 'fixtures')];
  const tasks = loadTasks(fixtureDirs).filter((t) => !list(values.tasks) || list(values.tasks).includes(t.id));
  const outside = tasks.filter((t) => !isShippedTask(t)).map((t) => t.id);
  if (outside.length && !list(values.contestants) && !values['dry-run']) {
    throw new Error(`${outside.join(', ')} are not shipped public fixtures; name the models they may go to with --contestants`);
  }
  const all = JSON.parse(readFileSync(join(here, 'contestants.json'), 'utf8')).contestants;
  const wanted = list(values.contestants);
  const unknown = wanted?.filter((id) => !all.some((c) => c.id === id)) ?? [];
  if (unknown.length) throw new Error(`unknown contestants: ${unknown.join(', ')}`);
  const contestants = wanted ? all.filter((c) => wanted.includes(c.id)) : all;
  const out = resolve(values.out ?? join(PRIVATE_ROOT, 'runs', new Date().toISOString().replace(/[:.]/g, '-')));

  const result = await run({
    tasks, contestants, out, split: values.split, wordings: list(values.wordings),
    limit: values.limit ? Number(values.limit) : undefined, repeats: Number(values.repeats), concurrency: Number(values.concurrency),
    dryRun: values['dry-run'], log: (line) => process.stderr.write(`${line}\n`),
  });

  if (result.dryRun) {
    console.log(JSON.stringify({ tasks: tasks.map((t) => `${t.id} (${t.cases.length} cases)`), ...result }, null, 2));
    return;
  }
  console.log(report(result));
  console.log(`\nWrote ${join(out, 'report.md')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
