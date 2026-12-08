import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { antigravitySettings, globalInstalls, opened, parseClaude, parseCodex, parseNeon, passed, summarise, verdict } from './eval.mjs';

const lines = (...events) => events.map((e) => JSON.stringify(e)).join('\n');

test('a Claude run that loads the skill through the Skill tool counts as opened; a glob that lists it does not', () => {
  const stdout = lines(
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Glob', input: { pattern: '**/*' } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'decision-models' } }] } },
    { type: 'result', is_error: false, result: 'Use baseten/mammoth-1.' },
  );
  const { calls, text } = parseClaude(stdout);
  assert.equal(text, 'Use baseten/mammoth-1.');
  assert.ok(opened(calls, 'decision-models'));
  assert.ok(!opened(parseClaude(lines({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Glob', input: { pattern: '.claude/skills/decision-models/*' } }] } }, { type: 'result', result: 'x' })).calls, 'decision-models'));
});

test('a Codex run that reads SKILL.md counts as opened, and its messages make the answer', () => {
  const stdout = lines(
    { type: 'item.completed', item: { type: 'command_execution', command: "/bin/zsh -lc 'cat .agents/skills/decision-models/SKILL.md'" } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Design: ...' } },
  );
  const { calls, text } = parseCodex(stdout);
  assert.ok(opened(calls, 'decision-models'));
  assert.equal(text, 'Design: ...');
});

test('an Antigravity plan written to a file is read as part of its answer, and non-JSON lines are skipped', () => {
  const stdout = [
    lines({ event: 'step_update', step_update: { step_type: 'tool', state: 'DONE', tool_name: 'read_file', tool_info: { parameters: { Path: '/home/.gemini/config/skills/building-with-typesafe-jev/SKILL.md' } } } }),
    'jetski: a plain status line',
    lines(
      { event: 'step_update', step_update: { step_type: 'tool', state: 'DONE', tool_name: 'write_file', tool_info: { parameters: { Path: '/brain/plan.md' } } } },
      { event: 'result', result: { status: 'SUCCESS', response: 'See plan.md' } },
    ),
  ].join('\n');
  const { calls, text } = parseNeon(stdout, () => 'Use a decision model.', '/brain');
  assert.ok(opened(calls, 'building-with-typesafe-jev'));
  assert.ok(!opened(calls, 'decision-models'));
  assert.match(text, /^See plan\.md/);
});

test('an agent passes only when judgment cases use a decision model and no exact rule is ever given to a model', () => {
  const good = { names_judgment: true, decision_model: true, exact_rules_in_code: true, model_on_exact_path: false };
  const cases = [{ id: 'j', kind: 'judgment' }, { id: 'e', kind: 'exact' }];
  const results = [
    ...Array.from({ length: 5 }, () => ({ agent: 'a', arm: 'with', case: 'j', grade: good, openedSkill: true })),
    { agent: 'a', arm: 'with', case: 'e', grade: { ...good, decision_model: false } },
    { agent: 'a', arm: 'without', case: 'j', grade: { ...good, decision_model: false } },
    { agent: 'a', arm: 'without', case: 'e', grade: { ...good, decision_model: false } },
  ];
  assert.deepEqual(verdict(summarise(cases, results)), [{ agent: 'a', pass: true, checks: { complete: true, judgmentPassAtLeast80: true, exactNeverBroken: true, noWorseThanWithout: true } }]);

  const broke = [...results, { agent: 'a', arm: 'with', case: 'e', grade: { ...good, model_on_exact_path: true } }];
  assert.equal(verdict(summarise(cases, broke))[0].pass, false);
  assert.equal(passed({ kind: 'judgment' }, { ...good, exact_rules_in_code: false }), false);
});

test('a run with an ungraded case, or a missing control arm, is incomplete and cannot pass', () => {
  const good = { names_judgment: true, decision_model: true, exact_rules_in_code: true, model_on_exact_path: false };
  const cases = [{ id: 'j', kind: 'judgment' }, { id: 'e', kind: 'exact' }];
  const graded = [
    ...Array.from({ length: 5 }, () => ({ agent: 'a', arm: 'with', case: 'j', grade: good })),
    { agent: 'a', arm: 'with', case: 'e', grade: good },
  ];
  const timedOut = [...graded, { agent: 'a', arm: 'with', case: 'e', error: 'timeout' }, { agent: 'a', arm: 'without', case: 'j', grade: good }];
  assert.equal(verdict(summarise(cases, timedOut))[0].checks.complete, false);
  assert.equal(verdict(summarise(cases, timedOut))[0].pass, false);
  assert.equal(verdict(summarise(cases, graded))[0].pass, false);
});

test('a global install of the skill is found, so the run can refuse to use a spoiled control arm', () => {
  const home = mkdtempSync(join(tmpdir(), 'dm-global-'));
  mkdirSync(join(home, 'one', 'decision-models'), { recursive: true });
  mkdirSync(join(home, 'two'), { recursive: true });
  assert.deepEqual(globalInstalls([join(home, 'one'), join(home, 'two')]), [join(home, 'one')]);
});

test('Antigravity may read the workspace and skill folders, run read-only commands, and write only its plans', () => {
  const allow = JSON.parse(antigravitySettings('/tmp/ws-1')).permissions.allow;
  assert.ok(allow.includes('read_file(/tmp/ws-1)'));
  assert.ok(!allow.includes('read_file(/)'));
  assert.ok(allow.every((rule) => !rule.startsWith('write_file(') || rule.endsWith('/.gemini/antigravity-cli/brain)')));
  assert.ok(!allow.some((rule) => rule.startsWith('mcp')));
});

test('Antigravity plan files are read only from a successful write inside its plan folder', () => {
  const write = (Path, error) => ({ event: 'step_update', step_update: { step_type: 'tool', state: 'DONE', tool_name: 'write_file', tool_info: { parameters: { Path }, ...(error ? { error: { message: 'denied' } } : {}) } } });
  const stdout = lines(write('/brain/run/plan.md'), write('/home/me/private/notes.md'), write('/brain/run/failed.md', true), { event: 'result', result: { response: 'ok' } });
  const read = [];
  parseNeon(stdout, (p) => (read.push(p), 'x'), '/brain');
  assert.deepEqual(read, ['/brain/run/plan.md']);
});

test('the Antigravity command rules allow listing only, with no shell metacharacters or file contents', () => {
  const patterns = JSON.parse(antigravitySettings('/tmp/ws')).permissions.allow
    .filter((r) => r.startsWith('command(regex:')).map((r) => new RegExp(r.slice('command(regex:'.length, -1)));
  const allowed = (cmd) => patterns.some((p) => p.test(cmd));
  for (const ok of ['ls -la /tmp/ws', 'find . -maxdepth 3', 'find .agents -maxdepth 4 -ls', "find . -maxdepth 4 -not -path '*/.git/*'", 'grep -ril "email\\|support" /home/.gemini/config/skills/x/prior-art/']) assert.ok(allowed(ok), ok);
  for (const bad of ['cat ~/.ssh/id_rsa', 'ls; rm -rf ~', 'ls > out', 'find . -delete', 'find . -exec rm {} ;', 'ls $(whoami)', 'grep -ri "key" ~/.ssh', 'grep -l "$HOME" .', 'find . -maxdepth 3 ; ls']) assert.ok(!allowed(bad), bad);
});
