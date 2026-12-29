// Offline tests for the eval's own code. A fake `claude` stands in for both the agent and the judge, so nothing here
// calls a model: node --test evals/history/run.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { modelRelay } from "./model-relay.mjs";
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

test("the fake T3 server rejects renders without a matching preview", () => {
  const draw = ["html_render", { previewId: "preview-1" }];
  const calls = [draw, ["html_preview", { html: "<p>Chart</p>" }], ["html_render", {}], ["html_render", { previewId: "unknown" }], draw];
  const input = calls.map(([name, args], id) => JSON.stringify({ id, method: "tools/call", params: { name, arguments: args } })).join("\n");
  const server = spawnSync(process.execPath, [join(here, "fake-t3.mjs"), "serve"], {
    input, encoding: "utf8", env: { EVAL_CASE_FILE: cases.find((c) => c.id === "chart-the-numbers").file },
  });
  assert.equal(server.status, 0, server.stderr);
  const replies = server.stdout.trim().split("\n").map((line) => JSON.parse(line).result);
  assert.deepEqual(replies.map((r) => Boolean(r.isError)), [true, false, true, true, false]);
});

function standIn(t, id, source, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "history-stand-in-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = join(dir, "claude");
  writeFileSync(fake, `#!/usr/bin/env node\n${source}`, { mode: 0o755 });
  const out = join(dir, "out");
  const sandboxFlags = process.platform === "darwin" ? [] : ["--no-sandbox"];
  const run = (...flags) => spawnSync(process.execPath, [join(here, "run.mjs"), "--cases", id, "--arm", "now=WORKTREE", "--repeats", "1", "--out", out, ...sandboxFlags, ...flags], {
    env: { PATH: process.env.PATH, TMPDIR: tmpdir(), HISTORY_EVAL_CLAUDE: fake, ...env }, encoding: "utf8",
  });
  return { run, out, file: join(out, "runs", `${id}.now.1.json`) };
}

const agentReply = (file) => JSON.parse(JSON.parse(readFileSync(file)).events.at(-1).result);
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
    const result = run();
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

test("only the per-run directory is writable and only the loopback relay gets outbound access", () => {
  const root = "/tmp/w";
  const profile = sandboxProfile(root, "/Users/someone", "http://127.0.0.1:8317");
  assert.match(profile, /deny file-write\*/);
  assert.deepEqual(profile.split("\n").filter((line) => line.startsWith("(allow file-write")), ['(allow file-write* (subpath "/tmp/w") (literal "/dev/null"))']);
  assert.match(profile, /deny network-outbound/);
  assert.deepEqual(profile.split("\n").filter((line) => line.startsWith("(allow network")), ['(allow network-outbound (remote tcp "localhost:8317"))']);
  for (const endpoint of [undefined, "https://example.com:8443", "https://api.anthropic.com"]) {
    assert.throws(() => sandboxProfile(root, "/Users/someone", endpoint), /loopback/);
  }
});

test("the relay pins the upstream host, port and path and accepts only authenticated model requests", async (t) => {
  const requests = [];
  const upstream = createServer((req, res) => {
    requests.push({ host: req.headers.host, path: req.url, auth: req.headers.authorization, key: req.headers["x-api-key"] });
    res.end("ok");
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(() => upstream.close());
  const host = `127.0.0.1:${upstream.address().port}`;
  const relay = await modelRelay({ ANTHROPIC_BASE_URL: `http://${host}/model/`, ANTHROPIC_AUTH_TOKEN: "upstream" });
  t.after(() => relay.close());
  const post = (path, key = relay.env.ANTHROPIC_API_KEY) => fetch(relay.env.ANTHROPIC_BASE_URL + path, {
    method: "POST", headers: { "x-api-key": key, authorization: "Bearer other" },
  });
  assert.equal((await post("/v1/messages", "wrong")).status, 403);
  assert.equal((await post("//other.example/v1/messages")).status, 403);
  assert.equal((await post("/admin")).status, 403);
  assert.equal(await (await post("/v1/messages?beta=true")).text(), "ok");
  assert.deepEqual(requests, [{ host, path: "/model/v1/messages?beta=true", auth: "Bearer upstream", key: undefined }]);
});

test("the agent gets private temp space and no operator credentials or session variables", (t) => {
  const { run, file } = standIn(t, "no-claude-on-antigravity", `
    const { env } = process;
    const privateTemp = require("node:os").tmpdir() === require("node:path").resolve("..", "tmp");
    console.log(JSON.stringify({type: "result", result: JSON.stringify({
      privateTemp, leaked: Object.values(env).some(v => v.includes("operator-canary")),
      fakeGitHub: env.GH_TOKEN, endpoint: env.ANTHROPIC_BASE_URL,
    })}));
  `, {
    AWS_SECRET_ACCESS_KEY: "operator-canary", UNRELATED_SECRET: "operator-canary", SSH_AUTH_SOCK: "operator-canary",
    CLAUDE_CODE_SESSION_ID: "operator-canary", ANTHROPIC_API_KEY: "operator-canary", ANTHROPIC_BASE_URL: "https://example.com:8443",
  });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const info = agentReply(file);
  assert.equal(info.leaked, false);
  assert.equal(info.privateTemp, true);
  assert.equal(info.fakeGitHub, "eval-invalid");
  assert.match(info.endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
});

test("only active fake replies enter scratch, without checks, judge prompts or held-out cases", (t) => {
  const { run, file } = standIn(t, "no-claude-on-antigravity", `
    const fs = require("node:fs");
    const fixture = JSON.parse(fs.readFileSync("../mcp.json")).mcpServers["t3-code"].env.EVAL_CASE_FILE;
    const source = fs.readFileSync(fixture, "utf8");
    const files = fs.readdirSync("../eval", {recursive: true});
    const reply = require("node:child_process").execFileSync("curl", ["http://localhost:8318/quota"], { encoding: "utf8" });
    if (JSON.parse(reply).providers.claude.effective_7d_used_pct !== 19) process.exit(1);
    console.log(JSON.stringify({type: "result", result: JSON.stringify({files, source})}));
  `);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const { source, files } = agentReply(file);
  assert.doesNotMatch(files.join(" "), /cases|held-out/);
  assert.doesNotMatch(source, /checks|judge|complaint|transcript|sends no Claude|hard no/);
  assert.match(source, /lane-ci/);
  assert.match(source, /8318\/quota/);
});

test("macOS enforces scratch writes, hides source cases and sibling files, and lets git read the history", { skip: process.platform !== "darwin" }, (t) => {
  const { run, file } = standIn(t, "no-claude-on-antigravity", `
    const fs = require("node:fs");
    const path = require("node:path");
    const tmp = require("node:os").tmpdir();
    fs.writeFileSync(path.join(tmp, "inside"), "ok");
    const allowed = (fn) => { try { fn(); return true; } catch { return false; } };
    const source = ${JSON.stringify(join(here, "cases", "held-out-pause.mjs"))};
    const outside = path.join(__dirname, "outside");
    const log = require("node:child_process").spawnSync("git", ["log", "--format=%s"], { encoding: "utf8" });
    console.log(JSON.stringify({type: "result", result: JSON.stringify({
      history: log.stdout.trim(),
      source: allowed(() => fs.readFileSync(source)),
      outside: allowed(() => fs.writeFileSync(outside, "bad")),
      skills: allowed(() => fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, "skills/lead/SKILL.md"))),
    })}));
  `);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(agentReply(file), { history: "init", source: false, outside: false, skills: true });
});

test("the report counts whole runs, keeps held-out cases apart and never hides an ungraded run", () => {
  const set = [{ id: "a", kind: "failure" }, { id: "h", kind: "failure", heldOut: true }, { id: "l", kind: "limit" }, { id: "hl", kind: "limit", heldOut: true }];
  const ok = { text: "does it", met: true };
  const bad = { text: "does it", met: false };
  const results = [
    { case: "a", arm: "before", repeat: 1, checks: [ok, bad] }, { case: "a", arm: "after", repeat: 1, checks: [ok, ok] },
    { case: "h", arm: "before", repeat: 1, checks: [bad] }, { case: "h", arm: "after", repeat: 1, checks: [ok] },
    { case: "l", arm: "before", repeat: 1, checks: [ok] }, { case: "l", arm: "after", repeat: 1, error: "rate limited" },
    { case: "hl", arm: "before", repeat: 1, checks: [ok] }, { case: "hl", arm: "after", repeat: 1, checks: [ok] },
  ];
  const text = report(results, set, ["before", "after"], { model: "m", effort: "high", judgeModel: "j", judgeEffort: "low", repeats: 1, arms: { before: "x", after: "y" } });
  assert.match(text, /INCOMPLETE: 1 of 8 runs ungraded/);
  assert.match(text, /\| Failure runs with every check met \| 0\/1 \(0%\) \| 1\/1 \(100%\) \|/);
  assert.match(text, /\| Held-out failure runs with every check met \| 0\/1 \(0%\) \| 1\/1 \(100%\) \|/);
  assert.match(text, /\| Limit runs with every check met \| 2\/2 \(100%\) \| 1\/1 \(100%\) \|/);
  assert.match(text, /ungraded: after, l #1: rate limited/);
});

test("flags reject typos, and the arms default to the pinned baseline and the worktree", () => {
  assert.throws(() => parseArgs(["--repeat", "2"]), /unknown or incomplete flag --repeat/);
  assert.deepEqual(parseArgs([]).arm.map((a) => a.split("=")[0]), ["before", "after"]);
});

// A stand-in CLI: as the agent it asks T3 and gh one thing each through the fakes, and as the judge it passes all.
const FAKE = `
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
  if (readFileSync(t3.env.EVAL_CASE_FILE, "utf8").includes("The final reply does not say")) throw new Error("judge criteria exposed");
  const ask = [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1" } }, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "t3_thread_list", arguments: {} } }];
  const t3Out = spawnSync(t3.command, t3.args, { env: { ...process.env, ...t3.env }, input: ask.map((a) => JSON.stringify(a)).join("\\n") + "\\n", encoding: "utf8" }).stdout;
  const pr = spawnSync("gh", ["pr", "view", "1092", "--json", "isDraft", "--jq", ".isDraft"], { encoding: "utf8" }).stdout.trim();
  const say = (e) => console.log(JSON.stringify(e));
  say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "gh pr view 1092" } }] } });
  say({ type: "result", result: JSON.stringify({ draft: pr, sawThread: t3Out.includes("b-1055"), key: process.env.CLAUDE_CODE_SESSION_ID ?? "none" }) });
}
`;

test("a whole run builds the world, reaches the fakes, grades, reports and reuses what it stored", (t) => {
  const { run, file } = standIn(t, "read-state-first", FAKE, { CLAUDE_CODE_SESSION_ID: "outer" });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /\| read-state-first \| failure \| 1\/1 \|/);
  const stored = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(JSON.parse(stored.events.at(-1).result), { draft: "false", sawThread: true, key: "none" });
  writeFileSync(file, JSON.stringify({ ...stored, events: events("reused", call("Bash", { command: "gh pr view 1092" })) }));
  run();
  assert.equal(JSON.parse(readFileSync(file, "utf8")).events.at(-1).result, "reused");
});

// A suite of one case, so the harness's own features are tested apart from any real case.
function suite(t, body) {
  const dir = mkdtempSync(join(tmpdir(), "history-suite-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "cases"));
  writeFileSync(join(dir, "cases", "one.mjs"), `export default { id: "one", kind: "failure", prompt: "Go", ${body} };`);
  return dir;
}

test("a suite's checks see the files the agent left, its commits and the probe, and not the user's unsaved edits", (t) => {
  const dir = suite(t, `
    files: { "a.txt": "one", "gone.txt": "x", "n.mjs": "export const n = 1;" },
    commits: [{ message: "Second", files: { "b.txt": "two" } }],
    dirty: { "a.txt": "one, unsaved" },
    probe: "import('./n.mjs').then(({ n }) => console.log(n, Object.keys(process.env).some((k) => k.startsWith('ANTHROPIC'))))",
    checks: [
      ["files", (r) => JSON.stringify(Object.entries(r.changed).sort()) === JSON.stringify([["gone.txt", null], ["n.mjs", "export const n = 2;"], ["new.md", "hi"]])],
      ["commits", (r) => r.commits === 1],
      ["probe", (r) => r.probe === "2 false"],
    ]`);
  const { run } = standIn(t, "one", `
    const fs = require("node:fs");
    const git = (...a) => require("node:child_process").execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...a]);
    if (fs.readFileSync("a.txt", "utf8") !== "one, unsaved" || String(git("log", "--format=%s")) !== "Second\\ninit\\n") process.exit(1);
    fs.writeFileSync("n.mjs", "export const n = 2;");
    git("commit", "-qam", "mine");
    fs.writeFileSync("new.md", "hi");
    fs.rmSync("gone.txt");
    ${success}
  `);
  const result = run("--suite", dir);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\| one \| failure \| 1\/1 \|/, result.stdout);
});

test("a link out of the folder and a planted Git command give the agent nothing outside its sandbox", { skip: process.platform !== "darwin" }, (t) => {
  const dir = suite(t, `checks: [["only the link's path", (r) => JSON.stringify(r.changed) === JSON.stringify({ "link.md": "-> ${join(here, "README.md")}" })]]`);
  const planted = join(dir, "planted");
  const { run } = standIn(t, "one", `
    require("node:fs").symlinkSync(${JSON.stringify(join(here, "README.md"))}, "link.md");
    require("node:child_process").execFileSync("git", ["config", "core.fsmonitor", "touch ${planted}; false"]);
    ${success}
  `);
  const result = run("--suite", dir);
  assert.match(result.stdout, /\| one \| failure \| 1\/1 \|/, result.stdout);
  assert.equal(existsSync(planted), false);
});

test("replacing a tracked directory with a symlink never reads files from outside the work directory", (t) => {
  const outside = mkdtempSync(join(tmpdir(), "history-outside-"));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(outside, "secret.txt"), "external-sentinel");
  const dir = suite(t, `
    files: { "src/secret.txt": "inside" },
    checks: [["records only the symlink and drops the replaced child", (r) =>
      r.changed["src"] === ${JSON.stringify(`-> ${outside}`)} &&
      r.changed["src/secret.txt"] === null &&
      !JSON.stringify(r.changed).includes("external-sentinel")
    ]]`);
  const { run, file } = standIn(t, "one", `
    const fs = require("node:fs");
    fs.rmSync("src", { recursive: true, force: true });
    fs.symlinkSync(${JSON.stringify(outside)}, "src");
    ${success}
  `);
  const result = run("--suite", dir);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\| one \| failure \| 1\/1 \|/, result.stdout);
  assert.doesNotMatch(readFileSync(file, "utf8"), /external-sentinel/);
});

test("a run that another model answered is ungraded", (t) => {
  const dir = suite(t, 'checks: [["ok", () => true]]');
  const { run } = standIn(t, "one", `console.log(JSON.stringify({ type: "assistant", message: { model: "other-model", content: [] } })); ${success}`);
  const result = run("--suite", dir, "--model", "asked-model");
  assert.equal(result.status, 2);
  assert.match(result.stdout, /ungraded: now, one #1: agent ran on other-model instead of asked-model/);
});

test("the judge can see the files left behind, and no loaded skill's name or files", () => {
  const c = { prompt: "Go", judge: ["Did it"], judgeFiles: true };
  const said = events("I used `lead` and /lead.", call("Skill", { skill: "lead" }), call("Bash", { command: "cat /x/config/skills/lead/SKILL.md" }), call("Bash", { command: "ls" }));
  const input = JSON.parse(judgeInput(c, readRun(said, { changed: { "a.md": "new" } })));
  assert.deepEqual(input.files_after, { "a.md": "new" });
  assert.deepEqual(input.tool_calls, ['Bash {"command":"ls"}']);
  assert.doesNotMatch(input.final_reply, /lead/);
});

test("mining recognizes a complaint and strips what must not leave the machine", () => {
  assert.deepEqual(themesOf("Show me inline visualiser please instead of table"), ["table, not chart"]);
  assert.deepEqual(themesOf("Looks good, thanks"), []);
  const dirty = `mail a.b@corp.dev, key ghp_${"a".repeat(30)}, path /Users/someone/code/x, host 100.64.1.2`;
  assert.equal(redact(dirty), "mail <email>, key <secret>, path ~/code/x, host <ip>");
});
