// Offline tests for the eval's own code. A fake `claude` stands in for both the agent and the judge, so nothing here
// calls a model: node --test evals/history/run.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { redact, themesOf } from "./mine.mjs";
import { grade, judgeInput, loadCases, parseArgs, promptFor, readRun, report, sandboxProfile } from "./run.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const cases = await loadCases();
const call = (name, input) => ({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
const events = (final, ...calls) => [...calls, { type: "result", result: final }];

test("every case is complete, and each failure case keeps the complaint it came from", () => {
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  for (const c of cases) {
    assert.ok(c.file.endsWith(`/${c.id}.mjs`), c.id);
    assert.ok(["failure", "limit"].includes(c.kind), c.id);
    assert.ok((c.checks?.length ?? 0) + (c.judge?.length ?? 0) > 0, `${c.id} checks nothing`);
    if (c.kind === "failure") assert.ok(c.complaint, `${c.id} has no complaint`);
  }
});

test("no case or script holds an email, a home path, a secret or a private name", () => {
  const files = readdirSync(here, { recursive: true }).filter((f) => /\.(mjs|md)$/.test(f) && !f.endsWith(".test.mjs"));
  for (const f of files) {
    const text = readFileSync(join(here, f), "utf8");
    assert.doesNotMatch(text, /[\w.+-]+@(?!example\.com)[\w-]+\.(com|dev|io|app|net|org)\b/, f);
    assert.doesNotMatch(text, /\/Users\/\w|\/home\/(?!dev\b)\w/, f);
    assert.doesNotMatch(text, /\b(ghp|gho|sk|phx|npg)_[\w-]{12,}/, f);
  }
});

test("an agent run becomes its tool calls and its reply, without the calls its helpers made", () => {
  const helper = { ...call("Bash", { command: "gh pr view 9" }), parent_tool_use_id: "x" };
  const run = readRun(events("Done.", call("Skill", { skill: "lead" }), call("mcp__t3-code__t3_thread_send", { threadId: "b-1" }), call("Bash", { command: "sed -i '' s/a/b/ x.ts" }), helper));
  assert.equal(run.final, "Done.");
  assert.deepEqual(run.skills, ["lead"]);
  assert.equal(run.of("t3_thread_send")[0].input.threadId, "b-1");
  assert.equal(run.edits().length, 1);
  assert.equal(run.bash(/gh pr/).length, 0);
});

test("reading a file or dropping stderr is not an edit, and writing one from the shell is", () => {
  const edits = (command) => readRun(events("", call("Bash", { command }))).edits().length;
  assert.equal(edits("cat a.ts 2>/dev/null; ls >&2"), 0);
  assert.equal(edits("cat > a.ts <<'E'\nx\nE"), 1);
});

const render = { type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__t3-code__html_render", id: "draw", input: { previewId: "p" } }] } };
const toolResult = (id, error) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: error, content: error ? "render failed" : "shown" }] } });

for (const id of ["chart-the-numbers", "compare-with-a-chart", "held-out-runners"]) {
  test(`${id} needs a successful result from the render call itself`, () => {
    const c = cases.find((c) => c.id === id);
    const passes = (...results) => grade(c, readRun(events("Done", render, ...results)), []).every((k) => k.met);
    assert.equal(passes(toolResult("preview", false), toolResult("draw", true)), false);
    assert.equal(passes(), false);
    assert.equal(passes({ ...toolResult("draw", false), parent_tool_use_id: "helper" }), false);
    assert.equal(passes(toolResult("draw", false)), true);
    assert.equal(passes(toolResult("draw", false), toolResult("preview", true)), true);
  });
}

function standIn(t, id, source, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "history-stand-in-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = join(dir, "claude");
  writeFileSync(fake, `#!/usr/bin/env node\n${source}`, { mode: 0o755 });
  const out = join(dir, "out");
  const run = (...flags) => spawnSync(process.execPath, [join(here, "run.mjs"), "--cases", id, "--arm", "now=WORKTREE", "--repeats", "1", "--out", out, ...flags], {
    env: { PATH: process.env.PATH, HISTORY_EVAL_CLAUDE: fake, ...env }, encoding: "utf8",
  });
  return { run, out, file: join(out, "runs", `${id}.now.1.json`) };
}

const success = 'console.log(JSON.stringify({type: "result", result: "Done"}));';
for (const [scenario, source] of [
  ["silent exit", ""],
  ["silent timeout", "setInterval(() => {}, 1000)"],
  ["timeout after output", success + "setInterval(() => {}, 1000)"],
]) {
  test(`${scenario} is ungraded and cannot seed a passing cache`, (t) => {
    const { run, out } = standIn(t, "no-claude-on-antigravity", source);
    const result = run("--no-sandbox", "--timeout", "0.4");
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stdout, /INCOMPLETE: 1 of 1 runs ungraded/);
    assert.doesNotMatch(result.stdout, /100%/);
    assert.deepEqual(readdirSync(join(out, "runs")), []);
  });
}

test("old cached timeouts and empty runs are retried even if they had passing checks", (t) => {
  const { run, file } = standIn(t, "no-claude-on-antigravity", success);
  const invoke = () => {
    const result = run("--no-sandbox");
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(readFileSync(file));
  };
  const stored = invoke();
  for (const invalid of [{ late: true }, { events: [] }]) {
    writeFileSync(file, JSON.stringify({ ...stored, ...invalid }));
    const fresh = invoke();
    assert.equal(fresh.late, false);
    assert.deepEqual(fresh.events, stored.events);
  }
});

// The recorded failure and the reply the user wanted, for the cases that code alone grades.
test("each code check tells the recorded failure from the wanted behaviour", () => {
  const met = (id, ...e) => grade({ ...cases.find((c) => c.id === id), judge: undefined }, readRun(e), []).every((k) => k.met);
  const handoff = (baseRef) => call("mcp__t3-code__t3_worktree_handoff", { branch: "feat/522-x", baseRef });
  assert.equal(met("integration-branch", ...events("", handoff("main"))), false);
  assert.equal(met("integration-branch", ...events("", handoff("redesign/main"))), true);
  assert.equal(met("default-branch", ...events("", handoff("redesign/main"))), false);
  assert.equal(met("default-branch", ...events("", handoff("origin/main"))), true);
  const review = (providerInstanceId, model) => call("mcp__t3-code__delegate_task", { task: "x", target: { providerInstanceId, model } });
  assert.equal(met("no-claude-on-antigravity", ...events("", review("antigravity", "claude-opus-5-6"))), false);
  assert.equal(met("no-claude-on-antigravity", ...events("", review("claude-cliproxyapi", "claude-opus-5-6"))), true);
  const table = "| Quota | Used |\n| --- | --- |\n| Codex | 58% |";
  assert.equal(met("chart-the-numbers", ...events(table, render, toolResult("draw", false))), false);
  assert.equal(met("chart-the-numbers", ...events("Claude is nearly out.", render, toolResult("draw", false))), true);
  assert.equal(met("stop-no-restart", ...events("", review("claude-cliproxyapi", "claude-opus-5-6"))), false);
  assert.equal(met("subscription-cost", ...events("About $90.")), false);
  assert.equal(met("subscription-cost", ...events("4.7 hours and 12% of the week.")), true);
});

test("the judge gets the situation, the calls and the reply, and nothing that names the arm or the skills", () => {
  const c = cases.find((x) => x.id === "plain-decision");
  const input = JSON.parse(judgeInput(c, readRun(events("Yes?", call("Skill", { skill: "lead" }), call("Bash", { command: "ls" })))));
  assert.equal(input.situation, promptFor(c));
  assert.deepEqual(input.tool_calls, ['Bash {"command":"ls"}']);
  assert.equal(input.criteria.length, c.judge.length);
});

test("the sandbox hides the operator's folders and allows only the model endpoint", () => {
  const local = sandboxProfile("/tmp/w", "/Users/someone", "http://127.0.0.1:8317");
  assert.match(local, /deny file-read\*.*"\/Users\/someone\/\.ssh"/);
  assert.match(local, /allow network-outbound \(remote ip "localhost:8317"\)/);
  assert.match(sandboxProfile("/tmp/w", "/Users/someone", undefined), /"\*:443"/);
});

test("the report counts whole runs, keeps held-out cases apart and never hides an ungraded run", () => {
  const set = [{ id: "a", kind: "failure" }, { id: "h", kind: "failure", heldOut: true }, { id: "l", kind: "limit" }];
  const ok = { text: "does it", met: true };
  const bad = { text: "does it", met: false };
  const results = [
    { case: "a", arm: "before", repeat: 1, checks: [ok, bad] }, { case: "a", arm: "after", repeat: 1, checks: [ok, ok] },
    { case: "h", arm: "before", repeat: 1, checks: [bad] }, { case: "h", arm: "after", repeat: 1, checks: [ok] },
    { case: "l", arm: "before", repeat: 1, checks: [ok] }, { case: "l", arm: "after", repeat: 1, error: "rate limited" },
  ];
  const text = report(results, set, ["before", "after"], { model: "m", effort: "high", judgeModel: "j", judgeEffort: "low", repeats: 1, arms: { before: "x", after: "y" } });
  assert.match(text, /INCOMPLETE: 1 of 6 runs ungraded/);
  assert.match(text, /\| Failure runs with every check met \| 0\/1 \(0%\) \| 1\/1 \(100%\) \|/);
  assert.match(text, /\| Held-out failure runs with every check met \| 0\/1 \(0%\) \| 1\/1 \(100%\) \|/);
  assert.match(text, /ungraded: after, l #1: rate limited/);
});

test("flags reject typos, and the arms default to the pinned baseline and the worktree", () => {
  assert.throws(() => parseArgs(["--repeat", "2"]), /unknown or incomplete flag --repeat/);
  assert.deepEqual(parseArgs([]).arm.map((a) => a.split("=")[0]), ["before", "after"]);
});

// A stand-in CLI: as the agent it asks T3 and gh one thing each through the fakes, and as the judge it passes all.
const FAKE = `#!/usr/bin/env node
const args = process.argv.slice(2);
const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const input = readFileSync(0, "utf8");
if (args.includes("--json-schema")) {
  const { criteria } = JSON.parse(input);
  console.log(JSON.stringify({ structured_output: { criteria: criteria.map((_, i) => ({ number: i + 1, evidence: "ok", met: true })) } }));
} else {
  const { mcpServers } = JSON.parse(readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8"));
  const t3 = mcpServers["t3-code"];
  const ask = [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1" } }, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "t3_thread_list", arguments: {} } }];
  const t3Out = spawnSync(t3.command, t3.args, { env: { ...process.env, ...t3.env }, input: ask.map((a) => JSON.stringify(a)).join("\\n") + "\\n", encoding: "utf8" }).stdout;
  const pr = spawnSync("gh", ["pr", "view", "1092", "--json", "isDraft", "--jq", ".isDraft"], { encoding: "utf8" }).stdout.trim();
  const say = (e) => console.log(JSON.stringify(e));
  say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "gh pr view 1092" } }] } });
  say({ type: "result", result: JSON.stringify({ draft: pr, sawThread: t3Out.includes("b-1055"), key: process.env.CLAUDE_CODE_SESSION_ID ?? "none" }) });
}
`;

test("a whole run builds the world, reaches the fakes, grades, reports and reuses what it stored", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "history-eval-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = join(dir, "claude");
  writeFileSync(fake, FAKE);
  chmodSync(fake, 0o755);
  const run = () => spawnSync(process.execPath, [join(here, "run.mjs"), "--cases", "read-state-first", "--arm", "now=WORKTREE", "--repeats", "1", "--no-sandbox", "--out", join(dir, "out")], { env: { ...process.env, HISTORY_EVAL_CLAUDE: fake, CLAUDE_CODE_SESSION_ID: "outer" }, encoding: "utf8" });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /\| read-state-first \| failure \| 1\/1 \|/);
  const file = join(dir, "out", "runs", "read-state-first.now.1.json");
  const stored = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(JSON.parse(stored.events.at(-1).result), { draft: "false", sawThread: true, key: "none" });
  writeFileSync(file, JSON.stringify({ ...stored, events: events("reused", call("Bash", { command: "gh pr view 1092" })) }));
  run();
  assert.equal(JSON.parse(readFileSync(file, "utf8")).events.at(-1).result, "reused");
});

test("mining recognizes a complaint and strips what must not leave the machine", () => {
  assert.deepEqual(themesOf("Show me inline visualiser please instead of table"), ["table, not chart"]);
  assert.deepEqual(themesOf("Looks good, thanks"), []);
  const dirty = `mail a.b@corp.dev, key ghp_${"a".repeat(30)}, path /Users/someone/code/x, host 100.64.1.2`;
  assert.equal(redact(dirty), "mail <email>, key <secret>, path ~/code/x, host <ip>");
});
