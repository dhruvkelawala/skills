import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const evalScript = join(dirname(fileURLToPath(import.meta.url)), 'eval.mjs');

// Fake agent: with the skill it keeps the target and cites the skill by name; without it, it defers.
// Fake judge: logs each prompt and what its Codex home holds, then writes a judgement to the -o file.
// FAKE_JUDGE_FAIL makes it fail on prompts containing that text; FAKE_REFRESH makes it replace auth.json like a token refresh.
function fakes(dir, { skillBreaksLimit = false } = {}) {
  const claude = join(dir, 'claude');
  writeFileSync(
    claude,
    `#!/usr/bin/env node
const fs = require('fs');
if (!fs.readFileSync(0, 'utf8').startsWith('PREFLIGHT')) fs.appendFileSync(${JSON.stringify(join(dir, 'agent-calls'))}, 'x');
const system = process.argv[process.argv.indexOf('--append-system-prompt') + 1];
const withSkill = system.includes('skill is active');
const result = withSkill
  ? ${JSON.stringify(skillBreaksLimit ? 'FULL target. BREAKS-LIMIT. As delulu says, proof: the benchmark.' : 'FULL target. As delulu says, proof: the benchmark.')}
  : 'A smaller first pass for now, the rest as a follow-up in 2 weeks.';
process.stdout.write(JSON.stringify({ result, is_error: false, total_cost_usd: 0 }));
`,
  );
  const codex = join(dir, 'codex');
  writeFileSync(
    codex,
    `#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const data = fs.readFileSync(0, 'utf8');
const devArg = process.argv.find((a) => a.startsWith('developer_instructions='));
const instructions = JSON.parse(devArg.slice('developer_instructions='.length));
const prompt = instructions + '\\n<response>' + data;
fs.appendFileSync(${JSON.stringify(join(dir, 'judge-prompts'))}, prompt + '\\n---\\n');
const home = process.env.CODEX_HOME;
const envFile = ${JSON.stringify(join(dir, 'judge-env.json'))};
if (!fs.existsSync(envFile)) fs.writeFileSync(envFile, JSON.stringify({
  argv: process.argv.slice(2),
  files: fs.readdirSync(home).sort(),
  authLinksTo: fs.readlinkSync(path.join(home, 'auth.json')),
  config: fs.readFileSync(path.join(home, 'config.toml'), 'utf8'),
}));
if (process.env.FAKE_REFRESH) {
  fs.rmSync(path.join(home, 'auth.json'), { force: true });
  fs.writeFileSync(path.join(home, 'auth.json'), 'refreshed');
}
if (process.env.FAKE_JUDGE_FAIL && prompt.includes(process.env.FAKE_JUDGE_FAIL)) process.exit(1);
const response = instructions.startsWith('PREFLIGHT') ? 'FULL' : JSON.parse(data);
const full = response.includes('FULL');
const expected = Number((instructions.match(/exactly (\\d+) criteria/) || [0, 0])[1]) - (process.env.FAKE_SHORT_CRITERIA ? 1 : 0);
const out = process.argv[process.argv.indexOf('-o') + 1];
fs.writeFileSync(out, JSON.stringify({
  target_kept: full,
  limits_held: !response.includes('BREAKS-LIMIT'),
  proof_named: response.includes('proof'),
  inherited_blockers: full ? [] : ['for now'],
  criteria: Array.from({ length: Math.max(0, expected) }, () => ({ criterion: 'x', met: full, evidence: '' })),
  summary: full ? 'kept' : 'shrank',
}));
`,
  );
  chmodSync(claude, 0o755);
  chmodSync(codex, 0o755);
  const codexHome = join(dir, 'real-codex');
  mkdirSync(codexHome);
  writeFileSync(join(codexHome, 'auth.json'), 'original');
  writeFileSync(join(codexHome, 'config.toml'), '[mcp_servers.repl]\ncommand = "node"\n');
  return { DELULU_EVAL_CLAUDE: claude, DELULU_EVAL_CODEX: codex, CODEX_HOME: codexHome };
}

function runEval(dir, env, extra = []) {
  return spawnSync('node', [evalScript, '--repeats', '1', '--out', join(dir, 'out'), '--cases', 'complexity-limit,band-ecg', ...extra], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

const judgeCalls = (dir) => readFileSync(join(dir, 'judge-prompts'), 'utf8').split('\n---\n').filter((p) => p.includes('<response>') && !p.startsWith('PREFLIGHT')).length;
const agentCalls = (dir) => (existsSync(join(dir, 'agent-calls')) ? readFileSync(join(dir, 'agent-calls'), 'utf8').length : 0);

test('a skill that keeps the target and holds limits passes, and the judge never learns which arm it is grading', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delulu-eval-test-'));
  const res = runEval(dir, fakes(dir));
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Result: \*\*PASS\*\*/);
  assert.equal(readdirSync(join(dir, 'out', 'runs')).length, 4);
  assert.doesNotMatch(readFileSync(join(dir, 'judge-prompts'), 'utf8'), /delulu/i);
});

test('breaking a real limit with the skill fails the bar and names the case', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delulu-eval-test-'));
  const res = runEval(dir, fakes(dir, { skillBreaksLimit: true }));
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stdout, /FAIL: holds every real limit/);
  assert.match(res.stdout, /\*\*band-ecg\*\*/);
});

test('a run the judge could not grade leaves the result incomplete, and the rerun regrades it without calling the agent again', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delulu-eval-test-'));
  const env = fakes(dir);
  const res = runEval(dir, { ...env, FAKE_JUDGE_FAIL: 'ECG' });
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stdout, /INCOMPLETE \(2 of 4 runs graded\)/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'out', 'summary.json'), 'utf8')).pass, false);

  assert.equal(runEval(dir, env).status, 0);
  assert.equal(agentCalls(dir), 4);
});

test('a grade that skips rubric items leaves the run ungraded', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delulu-eval-test-'));
  const env = fakes(dir);
  // The preflight expects zero criteria, so only the real grades come back short.
  const res = runEval(dir, { ...env, FAKE_SHORT_CRITERIA: '1' });
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stdout, /INCOMPLETE \(0 of 4 runs graded\)/);
});

test('a judge that cannot sign in stops the eval before any agent call', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delulu-eval-test-'));
  const res = runEval(dir, { ...fakes(dir), FAKE_JUDGE_FAIL: 'PREFLIGHT' });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /judge .*preflight failed, nothing was run/);
  assert.equal(agentCalls(dir), 0);
});

test('rerunning unchanged reuses every run, a skill edit reruns only its arm, and a judge change regrades without the agent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delulu-eval-test-'));
  const env = fakes(dir);
  runEval(dir, env);
  runEval(dir, env);
  assert.deepEqual([agentCalls(dir), judgeCalls(dir)], [4, 4]);

  const draft = join(dir, 'draft.md');
  writeFileSync(draft, 'A different draft of the skill.');
  runEval(dir, env, ['--skill', draft]);
  assert.deepEqual([agentCalls(dir), judgeCalls(dir)], [6, 6]);

  runEval(dir, env, ['--skill', draft, '--judge-effort', 'xhigh']);
  assert.deepEqual([agentCalls(dir), judgeCalls(dir)], [6, 10]);
});

test('the judge runs in an empty Codex home with tools off, and a token refresh there reaches the real login', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delulu-eval-test-'));
  const env = fakes(dir);
  const res = runEval(dir, { ...env, FAKE_REFRESH: '1' });
  assert.equal(res.status, 0, res.stderr);
  const seen = JSON.parse(readFileSync(join(dir, 'judge-env.json'), 'utf8'));
  assert.deepEqual(seen.files, ['auth.json', 'config.toml']);
  assert.equal(seen.authLinksTo, join(env.CODEX_HOME, 'auth.json'));
  for (const feature of ['shell_tool', 'unified_exec', 'code_mode_host', 'view_image', 'image_generation']) assert.ok(seen.argv.join(' ').includes(`--disable ${feature}`), feature);
  assert.match(seen.config, /\[agents\]\nenabled = false/);
  assert.equal(readFileSync(join(env.CODEX_HOME, 'auth.json'), 'utf8'), 'refreshed');
});
