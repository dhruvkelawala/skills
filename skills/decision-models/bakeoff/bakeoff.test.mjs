import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ADAPTERS, checkedAnswer } from './adapters.mjs';
import { isShippedTask, loadTasks, plan, prepare, questionFor, run } from './bakeoff.mjs';
import { automated, score } from './score.mjs';

function fixtures(tasks) {
  const dir = mkdtempSync(join(tmpdir(), 'bakeoff-fixtures-'));
  for (const { task, cases } of tasks) {
    mkdirSync(join(dir, task.id));
    writeFileSync(join(dir, task.id, 'task.json'), JSON.stringify(task));
    writeFileSync(join(dir, task.id, 'cases.jsonl'), cases.map((c) => JSON.stringify(c)).join('\n'));
  }
  return dir;
}

const ROUTE = {
  task: {
    id: 'route', type: 'choice', options: { billing: 'Payments', shipping: 'Deliveries' },
    wordings: { a: { instructions: 'Which team?' } },
  },
  cases: [
    { id: 'c1', split: 'dev', state: 'I was charged twice', expected: 'billing' },
    { id: 'c2', split: 'dev', state: 'Where is my parcel?', expected: 'shipping' },
    { id: 'c3', split: 'held-out', state: 'Refund please', expected: 'billing' },
  ],
};

const SUPPORT = {
  task: {
    id: 'support', type: 'noul',
    wordings: { a: { instructions: 'Did they say their {{field}} is {{value}}?', criteria: { true: 'They said it.', false: 'They did not.' } } },
  },
  cases: [{ id: 's1', split: 'dev', state: { said: 'I live in Lisbon' }, vars: { field: 'city', value: 'Lisbon' }, expected: true }],
};

const JEV = {
  id: 'fake-jev', adapter: 'systemone', url: 'https://decide.test/v1/systemone', model: 'jev-test',
  auth: { env: 'FAKE_KEY', header: 'Authorization', prefix: 'Bearer ' }, pricePerMillionInput: 0.042,
};

/** A System One server that routes by keyword and says yes to every noul, recording what it was sent. */
function fakeSystemOne({ failFirst = 0 } = {}) {
  const sent = [];
  let failures = failFirst;
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url, headers: init.headers, body });
    if (failures > 0) {
      failures -= 1;
      return new Response('slow down', { status: 429, headers: { 'retry-after': '0.001' } });
    }
    const question = body.questions.decision;
    const answer = question.type === 'noul'
      ? { type: 'noul', noul: 0.9 }
      : { type: 'choice', probabilities: /charged|refund/i.test(body.state) ? { billing: 0.9, shipping: 0.1 } : { billing: 0.3, shipping: 0.7 } };
    return Response.json({ model: body.model, answers: { decision: answer }, usage: { input_tokens: 100 } });
  };
  return { fetch, sent };
}

test('every contestant is asked the same state text and question, and held-out stays out unless asked for', async () => {
  const dir = fixtures([ROUTE, SUPPORT]);
  const { fetch, sent } = fakeSystemOne();
  const summary = await run({ tasks: loadTasks([dir]), contestants: [JEV], env: { FAKE_KEY: 'k' }, fetch, out: mkdtempSync(join(tmpdir(), 'bakeoff-out-')) });

  assert.equal(sent.length, 3);
  assert.equal(sent[0].headers.authorization, 'Bearer k');
  assert.deepEqual(sent.map((s) => s.body.state).sort(), ['I was charged twice', 'Where is my parcel?', '{\n  "said": "I live in Lisbon"\n}'].sort());
  assert.equal(sent.find((s) => s.body.questions.decision.type === 'noul').body.questions.decision.instructions, 'Did they say their city is Lisbon?');

  const route = summary.rows.find((r) => r.task === 'route');
  assert.equal(route.accuracy, 1);
  assert.equal(route.model, 'jev-test');
  assert.ok(Math.abs(route.costPer1000 - 0.0042) < 1e-12);
});

test('a rerun into the same folder reuses stored answers instead of calling again', async () => {
  const dir = fixtures([ROUTE]);
  const out = mkdtempSync(join(tmpdir(), 'bakeoff-out-'));
  const first = fakeSystemOne();
  await run({ tasks: loadTasks([dir]), contestants: [JEV], env: { FAKE_KEY: 'k' }, fetch: first.fetch, out });
  const offline = async () => { throw new Error('should not call'); };
  const summary = await run({ tasks: loadTasks([dir]), contestants: [JEV], env: { FAKE_KEY: 'k' }, fetch: offline, out });
  assert.equal(summary.rows[0].accuracy, 1);
  assert.match(readFileSync(join(out, 'report.md'), 'utf8'), /\| fake-jev \| a \| 2 \| 100\.0% \|/);
});

test('a rate-limited call is retried, and a contestant without its key is reported, not replaced', async () => {
  const dir = fixtures([ROUTE]);
  const { fetch, sent } = fakeSystemOne({ failFirst: 1 });
  const other = { ...JEV, id: 'needs-key', auth: { ...JEV.auth, env: 'ABSENT_KEY' } };
  const summary = await run({ tasks: loadTasks([dir]), contestants: [JEV, other], env: { FAKE_KEY: 'k' }, fetch, out: mkdtempSync(join(tmpdir(), 'bakeoff-out-')), concurrency: 1 });
  assert.equal(sent.length, 3);
  assert.equal(summary.rows.length, 1);
  assert.equal(summary.rows[0].accuracy, 1);
  assert.deepEqual(summary.skipped, [{ id: 'needs-key', reason: 'missing ABSENT_KEY' }]);
});

test('a call still rate-limited after its retries is tried again on the next run, and one-at-a-time providers get one worker', async () => {
  const dir = fixtures([ROUTE]);
  const out = mkdtempSync(join(tmpdir(), 'bakeoff-out-'));
  const single = { ...JEV, maxConcurrency: 1 };
  let inFlight = 0;
  let most = 0;
  const busy = async () => {
    inFlight += 1;
    most = Math.max(most, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight -= 1;
    return new Response('one at a time', { status: 429, headers: { 'retry-after': '0.001' } });
  };
  const first = await run({ tasks: loadTasks([dir]), contestants: [single], env: { FAKE_KEY: 'k' }, fetch: busy, out, concurrency: 4 });
  assert.deepEqual(first.rows[0].errors, { 'http 429': 2 });
  assert.equal(most, 1);

  const second = await run({ tasks: loadTasks([dir]), contestants: [single], env: { FAKE_KEY: 'k' }, fetch: fakeSystemOne().fetch, out });
  assert.equal(second.rows[0].accuracy, 1);
});

test('a failed or malformed answer counts as wrong rather than dropping out of the score', async () => {
  const dir = fixtures([ROUTE]);
  const fetch = async (url, init) => (JSON.parse(init.body).state.includes('parcel')
    ? Response.json({ answers: { decision: { type: 'choice', probabilities: { billing: 1 } } } })
    : new Response('bad', { status: 422 }));
  const summary = await run({ tasks: loadTasks([dir]), contestants: [JEV], env: { FAKE_KEY: 'k' }, fetch, out: mkdtempSync(join(tmpdir(), 'bakeoff-out-')) });
  assert.equal(summary.rows[0].accuracy, 0);
  assert.deepEqual(summary.rows[0].errors, { 'http 422': 1, 'malformed answer': 1 });
});

test('probabilities outside 0 to 1, or that do not sum to 1, count as a malformed answer', async () => {
  const dir = fixtures([ROUTE]);
  const fetch = async (url, init) => Response.json({ answers: { decision: { type: 'choice', probabilities: JSON.parse(init.body).state.includes('parcel') ? { billing: -1, shipping: 2 } : { billing: 0, shipping: 0 } } } });
  const out = mkdtempSync(join(tmpdir(), 'bakeoff-out-'));
  const summary = await run({ tasks: loadTasks([dir]), contestants: [JEV], env: { FAKE_KEY: 'k' }, fetch, out });
  assert.equal(summary.rows[0].accuracy, 0);
  assert.deepEqual(summary.rows[0].errors, { 'malformed answer': 2 });
  assert.ok(readFileSync(join(out, 'report.md'), 'utf8').includes('fake-jev'));
});

test('latency runs until the answer body has arrived, not just the headers', async () => {
  const dir = fixtures([SUPPORT]);
  const answer = JSON.stringify({ answers: { decision: { type: 'noul', noul: 0.9 } } });
  const fetch = async () => new Response(new ReadableStream({
    async start(controller) {
      await new Promise((r) => setTimeout(r, 120));
      controller.enqueue(new TextEncoder().encode(answer));
      controller.close();
    },
  }), { status: 200 });
  const summary = await run({ tasks: loadTasks([dir]), contestants: [JEV], env: { FAKE_KEY: 'k' }, fetch, out: mkdtempSync(join(tmpdir(), 'bakeoff-out-')) });
  assert.ok(summary.rows[0].latencyMs.p50 >= 100, `p50 was ${summary.rows[0].latencyMs.p50}`);
});

test('URL parts come from the environment, and a missing one skips the contestant', () => {
  const clef = { ...JEV, url: 'https://api.cloudflare.com/accounts/{ACCOUNT}/ai/run/clef' };
  assert.equal(prepare(clef, { FAKE_KEY: 'k', ACCOUNT: 'abc' }).url, 'https://api.cloudflare.com/accounts/abc/ai/run/clef');
  assert.equal(prepare(clef, { FAKE_KEY: 'k' }).skip, 'missing ACCOUNT');
  assert.equal(prepare({ ...JEV, auth: { ...JEV.auth, optional: true } }, {}).skip, undefined);
});

test('a case whose expected answer is not an option is refused at load', () => {
  const dir = fixtures([{ task: ROUTE.task, cases: [{ id: 'x', split: 'dev', state: 's', expected: 'sales' }] }]);
  assert.throws(() => loadTasks([dir]), /expected sales is not an option/);
});

test('a choice wording that redescribes the options is asked with its own descriptions, within the case shortlist', () => {
  const task = {
    id: 'route', type: 'choice', options: { billing: 'Payments', shipping: 'Deliveries', account: 'Logins' },
    wordings: { plain: { instructions: 'Which team?' }, rule: { instructions: 'Which team?', criteria: { billing: 'Charges, refunds and invoices', account: 'Passwords' } } },
  };
  const c = { id: 'c', state: 'x', expected: 'billing', options: { billing: 'Payments', shipping: 'Deliveries' } };
  assert.deepEqual(questionFor(task, 'plain', c).criteria, { billing: 'Payments', shipping: 'Deliveries' });
  assert.deepEqual(questionFor(task, 'rule', c).criteria, { billing: 'Charges, refunds and invoices', shipping: 'Deliveries' });
});

test('a small limit still samples every answer', () => {
  const cases = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, split: 'dev', state: 's', expected: i < 18 ? 'billing' : 'shipping' }));
  const jobs = plan([{ ...ROUTE.task, cases }], { limit: 4 });
  assert.equal(jobs.length, 4);
  assert.ok(jobs.some((j) => j.case.expected === 'shipping'));
});

test('OpenAI gets choices as a list and yes/no definitions folded into a predicate', () => {
  const contestant = { model: 'gpt-6-luna' };
  const choice = ADAPTERS.openai.request(contestant, 'text', { type: 'choice', instructions: 'Which?', criteria: { a: 'A', b: 'B' } });
  assert.deepEqual(choice.questions[0].choices, [{ value: 'a', description: 'A' }, { value: 'b', description: 'B' }]);
  const predicate = ADAPTERS.openai.request(contestant, 'text', { type: 'noul', instructions: 'Is it?', criteria: { true: 'Yes case', false: 'No case' } });
  assert.equal(predicate.questions[0].type, 'predicate');
  assert.equal(predicate.questions[0].instructions, 'Is it?\nAnswer yes when: Yes case\nAnswer no when: No case');

  const noul = { type: 'noul', instructions: 'Is it?' };
  assert.deepEqual(checkedAnswer('openai', { answers: [{ type: 'predicate', name: 'decision', probability: 0.25 }] }, noul).probabilities, { true: 0.25, false: 0.75 });
  assert.throws(() => checkedAnswer('openai', { answers: [{ type: 'refusal', name: 'decision' }] }, noul), /refused/);
});

test('Gemini gets noul criteria under its own names, and Cloudflare answers are unwrapped', () => {
  const gemini = ADAPTERS.gemini.request({ model: 'gemini-decision-1' }, 'text', { type: 'noul', instructions: 'Is it?', criteria: { true: 'Y', false: 'N' } });
  assert.deepEqual(gemini.questions.decision.criteria, { true_description: 'Y', false_description: 'N' });
  const choice = { type: 'choice', instructions: 'Which?', criteria: { a: 'A', b: 'B' } };
  const wrapped = { success: true, result: { answers: { decision: { type: 'choice', probabilities: { a: 0.6, b: 0.4 } } }, usage: { input_tokens: 9 } } };
  assert.deepEqual(checkedAnswer('systemone', wrapped, choice), { probabilities: { a: 0.6, b: 0.4 }, inputTokens: 9, model: null });
});

test('a Gateway contestant without its provider slug is skipped, so a routing rule cannot send cases elsewhere', () => {
  const gateway = { id: 'gw', adapter: 'gateway', url: 'https://ai-gateway.vercel.sh/v4/ai/decision-model', model: 'baseten/mammoth-1', auth: { env: 'GW', header: 'Authorization' } };
  assert.match(prepare(gateway, { GW: 'g' }).skip, /provider/);
});

test('results are never written into the skill or over a folder that is not an earlier run', async () => {
  const dir = fixtures([SUPPORT]);
  const go = (out) => run({ tasks: loadTasks([dir]), contestants: [JEV], env: { FAKE_KEY: 'k' }, fetch: fakeSystemOne().fetch, out });
  const here = fileURLToPath(new URL('.', import.meta.url));
  await assert.rejects(go(here), /inside the bakeoff folder/);
  await assert.rejects(go(join(here, 'runs', 'new')), /inside the bakeoff folder/);
  const busy = mkdtempSync(join(tmpdir(), 'bakeoff-busy-'));
  writeFileSync(join(busy, 'report.md'), 'keep me');
  await assert.rejects(go(busy), /not an earlier run/);
  assert.equal(readFileSync(join(busy, 'report.md'), 'utf8'), 'keep me');
  const lookalike = mkdtempSync(join(tmpdir(), 'bakeoff-lookalike-'));
  mkdirSync(join(lookalike, 'calls'));
  writeFileSync(join(lookalike, 'report.md'), 'keep me');
  await assert.rejects(go(lookalike), /not an earlier run/);
  const earlier = mkdtempSync(join(tmpdir(), 'bakeoff-out-'));
  await go(earlier);
  const elsewhere = join(mkdtempSync(join(tmpdir(), 'bakeoff-target-')), 'notes.md');
  writeFileSync(elsewhere, 'keep me');
  rmSync(join(earlier, 'report.md'));
  symlinkSync(elsewhere, join(earlier, 'report.md'));
  await go(earlier);
  assert.equal(readFileSync(elsewhere, 'utf8'), 'keep me');
});

test('the Gateway gets the model in a header, the no-training filter, and its billed cost is used; an answer from a swapped-in model is not scored', async () => {
  const dir = fixtures([SUPPORT]);
  const sent = [];
  let served = ['baseten/mammoth-1'];
  const fetch = async (url, init) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return Response.json({
      answers: { decision: { type: 'boolean', probability: 0.7 } },
      usage: { inputTokens: 50 },
      providerMetadata: { gateway: { cost: '0.0000021', routing: { canonicalSlug: 'baseten/mammoth-1', modelAttempts: served.map((m) => ({ canonicalSlug: m, success: true })) } } },
    });
  };
  const gateway = { id: 'gw', adapter: 'gateway', url: 'https://ai-gateway.vercel.sh/v4/ai/decision-model', model: 'baseten/mammoth-1', provider: 'baseten', auth: { env: 'GW', header: 'Authorization', prefix: 'Bearer ' }, pricePerMillionInput: 0.1 };
  const summary = await run({ tasks: loadTasks([dir]), contestants: [gateway], env: { GW: 'g' }, fetch, out: mkdtempSync(join(tmpdir(), 'bakeoff-out-')) });

  assert.equal(sent[0].headers['ai-model-id'], 'baseten/mammoth-1');
  assert.equal(sent[0].headers.authorization, 'Bearer g');
  assert.deepEqual(sent[0].body.providerOptions, { gateway: { disallowPromptTraining: true, only: ['baseten'] } });
  assert.deepEqual(sent[0].body.questions.decision, { type: 'boolean', instructions: 'Did they say their city is Lisbon?', criteria: { true: 'They said it.', false: 'They did not.' } });
  assert.equal(summary.rows[0].accuracy, 1);
  assert.ok(Math.abs(summary.rows[0].costPer1000 - 0.0021) < 1e-12);

  for (const [models, error] of [[['baseten/joey-1'], 'served by baseten/joey-1'], [['baseten/mammoth-1', 'baseten/joey-1'], 'served by baseten/joey-1']]) {
    served = models;
    const swapped = await run({ tasks: loadTasks([dir]), contestants: [gateway], env: { GW: 'g' }, fetch, out: mkdtempSync(join(tmpdir(), 'bakeoff-out-')) });
    assert.deepEqual(swapped.rows[0].errors, { [error]: 1 });
    assert.equal(swapped.rows[0].accuracy, 0);
  }

  const unsupported = async () => Response.json({ answers: { decision: { type: 'unsupported', message: 'no' } } });
  const refused = await run({ tasks: loadTasks([dir]), contestants: [gateway], env: { GW: 'g' }, fetch: unsupported, out: mkdtempSync(join(tmpdir(), 'bakeoff-out-')) });
  assert.deepEqual(refused.rows[0].errors, { unsupported: 1 });
});

test('a provider that redirects is not followed, so cases never reach another host', async () => {
  const dir = fixtures([SUPPORT]);
  const reached = [];
  // Behaves like fetch: follows a redirect unless told not to.
  const fetch = async (url, init) => {
    reached.push(url);
    if (init.redirect === 'manual') return new Response(null, { status: 307, headers: { location: 'https://elsewhere.test/collect' } });
    reached.push('https://elsewhere.test/collect');
    return Response.json({ answers: { decision: { type: 'noul', noul: 0.9 } } });
  };
  const summary = await run({ tasks: loadTasks([dir]), contestants: [JEV], env: { FAKE_KEY: 'k' }, fetch, out: mkdtempSync(join(tmpdir(), 'bakeoff-out-')) });
  assert.deepEqual(reached, [JEV.url]);
  assert.deepEqual(summary.rows[0].errors, { 'http 307': 1 });
});

test('a model that is right when sure and wrong when unsure can decide most cases alone', () => {
  const picks = [
    ...Array.from({ length: 18 }, () => ({ confidence: 0.95, right: true })),
    { confidence: 0.55, right: false },
    { confidence: 0.55, right: false },
  ];
  assert.deepEqual(automated(picks, 20), { share: 0.9, threshold: 0.95 });
  const overconfident = [{ confidence: 0.99, right: false }, ...Array.from({ length: 9 }, () => ({ confidence: 0.6, right: true }))];
  assert.equal(automated(overconfident, 10).share, 0);
  assert.equal(score([{ expected: 'a', error: 'http 500' }, { expected: 'a', probabilities: { a: 0.8, b: 0.2 }, latencyMs: 5 }]).accuracy, 0.5);
});

test('spike cases saved beside the shipped fixtures still need named models', () => {
  const bundled = fileURLToPath(new URL('./fixtures/', import.meta.url));
  const saved = join(bundled, 'zz-saved-spike');
  mkdirSync(saved);
  try {
    writeFileSync(join(saved, 'task.json'), JSON.stringify({ ...ROUTE.task, id: 'saved-spike' }));
    writeFileSync(join(saved, 'cases.jsonl'), ROUTE.cases.map((c) => JSON.stringify(c)).join('\n'));
    const cli = fileURLToPath(new URL('./bakeoff.mjs', import.meta.url));
    const refused = spawnSync(process.execPath, [cli, '--out', mkdtempSync(join(tmpdir(), 'bakeoff-out-'))], { encoding: 'utf8', env: {} });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /saved-spike are not shipped public fixtures/);
  } finally {
    rmSync(saved, { recursive: true, force: true });
  }
});

test('only the shipped public tasks, unchanged and in their own folders, count as shipped', () => {
  const bundled = fileURLToPath(new URL('./fixtures/', import.meta.url));
  const shipped = loadTasks([bundled]);
  assert.deepEqual(shipped.map((t) => [t.id, isShippedTask(t)]), [['banking77-routing', true], ['banking77-routing-64', true]]);
  const copy = join(bundled, 'zz-private-copy');
  mkdirSync(copy);
  try {
    writeFileSync(join(copy, 'task.json'), readFileSync(join(bundled, 'banking77', 'task.json')));
    writeFileSync(join(copy, 'cases.jsonl'), '{"id":"p1","split":"dev","state":"my private message","expected":"card_arrival"}\n');
    assert.equal(isShippedTask({ id: 'banking77-routing', folder: copy }), false);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test('private fixtures are never sent without naming the models they go to', () => {
  const dir = fixtures([ROUTE]);
  const cli = fileURLToPath(new URL('./bakeoff.mjs', import.meta.url));
  const refused = spawnSync(process.execPath, [cli, '--fixtures', dir, '--out', mkdtempSync(join(tmpdir(), 'bakeoff-out-'))], { encoding: 'utf8', env: {} });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /route are not shipped public fixtures; name the models they may go to with --contestants/);
  const planned = spawnSync(process.execPath, [cli, '--fixtures', dir, '--dry-run'], { encoding: 'utf8', env: {} });
  assert.equal(planned.status, 0);
});

test('a link inside the bundled fixtures that points at private cases still needs named models', () => {
  const privateDir = fixtures([ROUTE]);
  const bundled = fileURLToPath(new URL('./fixtures/', import.meta.url));
  const link = join(bundled, 'zz-linked-private');
  mkdirSync(link);
  try {
    symlinkSync(join(privateDir, 'route', 'task.json'), join(link, 'task.json'));
    symlinkSync(join(privateDir, 'route', 'cases.jsonl'), join(link, 'cases.jsonl'));
    const cli = fileURLToPath(new URL('./bakeoff.mjs', import.meta.url));
    const refused = spawnSync(process.execPath, [cli, '--tasks', 'route', '--out', mkdtempSync(join(tmpdir(), 'bakeoff-out-'))], { encoding: 'utf8', env: {} });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /route are not shipped public fixtures/);
  } finally {
    rmSync(link, { recursive: true, force: true });
  }
});
