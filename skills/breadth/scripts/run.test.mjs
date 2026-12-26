import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const runPath = fileURLToPath(new URL("./run.mjs", import.meta.url));

// An `opencode` for PATH that never calls a model. A word in the worker's angle picks what it does,
// and it logs what it was given. Events have the shapes `opencode run --format json` 2.6.7 prints.
const FAKE = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const args = process.argv.slice(2);
const log = (entry) => fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(entry) + "\\n");
if (args[0] === "--version") { console.log(process.env.FAKE_VERSION || "opencode v2.6.7"); process.exit(0); }
if (args[0] === "models") { if (process.env.FAKE_SLOW_MODELS) { log({ at: "models", pid: process.pid }); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); } console.log(process.env.FAKE_MODELS ?? "opencode/free\\nopencode-go/deepseek-v4.1-flash\\nopencode-go/glm-5.4"); process.exit(0); }
const emit = (type, rest) => fs.writeSync(1, JSON.stringify({ type, sessionID: "ses_1", ...rest }) + "\\n");
const text = (messageID, value) => emit("text", { part: { messageID, text: value } });
const finish = (reason, messageID = "m1") => emit("step_finish", { part: { messageID, reason, tokens: { input: 100, output: 20, reasoning: 30, cache: { read: 5 } } } });
const prompt = fs.readFileSync(0, "utf8");
const angle = prompt.match(/# Your angle\\n\\n\\*\\*(.+)\\*\\*/)[1];
const walk = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).sort();
// Only the settings the tests read: the caller's own keys stay out of the log.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(XDG|OPENCODE)_/.test(name) && !/KEY/.test(name)));
log({ at: "start", time: Date.now(), angle, prompt, args, env, files: walk(process.cwd()), config: JSON.parse(fs.readFileSync(path.join(process.env.XDG_CONFIG_HOME, "opencode", "opencode.json"), "utf8")) });
const rateLimit = (nextRetryAt) => emit("retry", { attempt: 2, nextRetryAt, error: { type: "provider.rate-limit", message: "Rate limit exceeded", status: 429 } });
if (/hangs/.test(angle)) {
  const server = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: "inherit" });
  log({ at: "server", pid: server.pid });
  text("m1", "half a thought");
  setInterval(() => {}, 1000);
} else if (/limited forever/.test(angle)) {
  for (let i = 0; i < 10; i++) rateLimit(Date.now());
  setInterval(() => {}, 1000);
} else if (/limited until tomorrow/.test(angle)) {
  rateLimit(Date.now() + 86400000);
  setInterval(() => {}, 1000);
} else if (/provider error/.test(angle)) {
  emit("error", { error: { type: "provider.auth", message: "rejected Authorization: Bearer abc.def-123 for sk-abcdefghijklmnop" } });
  process.exit(1);
} else if (/crashes/.test(angle)) {
  console.error("segfault");
  process.exit(3);
} else if (/leaks/.test(angle)) {
  for (let i = 0; i < 60; i++) console.error("Bearer " + "tok".repeat(400));
  console.error("x-api-key: hunter2hunter2 ghp_" + "a1B2".repeat(9));
  process.exit(3);
} else if (/says nothing/.test(angle)) {
  text("m1", "Let me look.");
  finish("tool-calls");
  finish("stop", "m2");
} else if (/then lingers/.test(angle)) {
  text("m1", "The whole report");
  finish("stop");
  setInterval(() => {}, 1000);
} else if (/leaves a helper/.test(angle)) {
  const helper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"], { stdio: "inherit", detached: true });
  log({ at: "helper", pid: helper.pid });
  helper.unref();
  text("m1", "done");
  finish("stop");
  process.exit(0);
} else if (/odd error/.test(angle)) {
  emit("error", { error: { message: { code: 7 } } });
  process.exit(1);
} else if (/odd events/.test(angle)) {
  fs.writeSync(1, 'null\\nnot json\\n{"type":"text"}\\n');
  text("m1", "still fine");
  finish("stop");
} else if (/quotes a secret/.test(angle)) {
  text("m1", "First finding.\\n\\nThe config sets Authorization: Bearer " + "tok".repeat(10) + " on line 4.\\n\\n-----BEGIN PRIVATE KEY-----\\nkeykeykey\\n-----END PRIVATE KEY-----\\n\\nLast finding: the token: field is optional.");
  finish("stop");
} else if (/cut off/.test(angle)) {
  text("m1", "The answer is\\nBearer " + "tok".repeat(10));
  finish("length");
} else if (/writes a file/.test(angle)) {
  emit("tool_use", { part: { tool: "write", state: { status: "completed" } } });
  text("m1", "done");
  finish("stop");
} else {
  if (/limited once/.test(angle)) rateLimit(Date.now());
  text("m1", "Let me look.");
  emit("tool_use", { part: { tool: "webfetch", state: { status: "completed" } } });
  finish("tool-calls");
  setTimeout(() => {
    text("m2", "Report on " + angle);
    finish("stop", "m2");
    log({ at: "end", time: Date.now() });
  }, 150);
}
`;

function sandbox(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "breadth-test-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "tmp"));
  writeFileSync(join(dir, "bin", "opencode"), FAKE, { mode: 0o755 });
  const logPath = join(dir, "log.jsonl");
  const out = join(dir, "out");
  const env = { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, TMPDIR: join(dir, "tmp"), FAKE_LOG: logPath };
  return {
    dir,
    out,
    env,
    run: (angles, args = [], extraEnv = {}) => spawnSync(process.execPath, [runPath, "-", "--question", "Which queue?", "--out", out, ...args], { input: JSON.stringify(angles), encoding: "utf8", env: { ...env, ...extraEnv } }),
    // The last piece is empty, or a line still being written.
    log: () => (existsSync(logPath) ? readFileSync(logPath, "utf8").split("\n").slice(0, -1).map((line) => JSON.parse(line)) : []),
    manifest: () => JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")),
  };
}

async function until(what, check) {
  for (let i = 0; i < 400; i++) {
    const found = check();
    if (found) return found;
    await sleep(25);
  }
  assert.fail(`waited 10s for ${what}`);
}

// A killed process stays visible until the system reaps it.
const goes = (pid) => until(`process ${pid} to end`, () => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
});

test("bad input is refused before any worker starts", async (t) => {
  const cases = [
    ["no angles", [], [], /1 to 20 angles/],
    ["21 angles", Array.from({ length: 21 }, (_, i) => `angle ${i}`), [], /1 to 20 angles/],
    ["the same angle twice", ["Prior art", "prior art"], [], /each worker needs its own/],
    ["an angle with no title", [{ brief: "look" }], [], /angle 1 has no title/],
    ["a title that is not one plain line", ["a\0b"], [], /one plain line/],
    ["an unknown effort", ["a"], ["--effort", "low"], /max or high/],
    ["too much concurrency", ["a"], ["--concurrency", "21"], /1 to 20/],
    ["a zero timeout", ["a"], ["--timeout", "0"], /1 to 7200/],
    ["an unknown flag", ["a"], ["--model", "x"], /--model/],
    ["a folder that is not a repository", ["a"], ["--repo", tmpdir()], /not inside a Git checkout/],
  ];
  for (const [name, angles, args, message] of cases) {
    await t.test(name, (t) => {
      const box = sandbox(t);
      const result = box.run(angles, args);
      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, message);
      assert.deepEqual(box.log(), []);
    });
  }
});

test("a machine that cannot run the workers is reported, with no other provider tried", async (t) => {
  const cases = [
    ["OpenCode is missing", { PATH: "/usr/bin:/bin" }, /not installed/],
    ["OpenCode Go is not signed in", { FAKE_MODELS: "opencode/deepseek-v4.1-flash-free" }, /not signed in.*opencode auth login/],
    ["the model is gone", { FAKE_MODELS: "opencode-go/glm-5.4" }, /no longer offers opencode-go\/deepseek-v4\.1-flash/],
    ["OpenCode 1 would ignore the permission rules", { FAKE_VERSION: "1.14.0" }, /needs OpenCode 2\.2\.6/],
    ["OpenCode has a known hole", { FAKE_VERSION: "opencode v2.2.5" }, /needs OpenCode 2\.2\.6/],
  ];
  for (const [name, env, message] of cases) {
    await t.test(name, (t) => {
      const box = sandbox(t);
      const result = box.run(["a"], [], env);
      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, message);
      assert.deepEqual(box.log(), []);
    });
  }
});

test("--check says the machine is ready without starting a worker", (t) => {
  const box = sandbox(t);
  const result = spawnSync(process.execPath, [runPath, "--check"], { encoding: "utf8", env: box.env });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /signed in to OpenCode Go/);
  assert.deepEqual(box.log(), []);
  assert.equal(existsSync(box.out), false);
});

test("each worker gets the read-only config, the model at max, and none of the caller's OpenCode settings", (t) => {
  const box = sandbox(t);
  const result = box.run({ context: "We run Postgres 18.", angles: [{ title: "Prior art", brief: "Look at OSS queues." }, "Failure modes"] }, [], { OPENCODE_CONFIG: "/evil.json", OPENCODE_CONFIG_CONTENT: "{}", XDG_CONFIG_HOME: "/home/zeus", XDG_DATA_HOME: "/data" });
  assert.equal(result.status, 0, result.stderr);
  const worker = box.log().find(({ angle }) => angle === "Prior art");

  assert.equal(worker.args[worker.args.indexOf("-m") + 1], "opencode-go/deepseek-v4.1-flash#max");
  for (const flag of ["--archived", "--standalone"]) assert.ok(worker.args.includes(flag), flag);
  assert.ok(!worker.args.includes("--auto"));

  assert.notEqual(worker.env.XDG_CONFIG_HOME, "/home/zeus");
  assert.equal(worker.env.XDG_DATA_HOME, "/data");
  assert.equal(worker.env.OPENCODE_CONFIG, undefined);
  assert.equal(worker.env.OPENCODE_CONFIG_CONTENT, undefined);
  assert.equal(worker.env.OPENCODE_DISABLE_CLAUDE_CODE, "1");
  assert.equal(worker.env.OPENCODE_DISABLE_PROJECT_CONFIG, "1");

  // OpenCode's rule: the last match wins.
  const agent = worker.config.agents[worker.args[worker.args.indexOf("--agent") + 1]];
  const matches = (pattern, value) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`, "s").test(value);
  const effect = (action, resource) => agent.permissions.findLast((rule) => matches(rule.action, action) && matches(rule.resource, resource)).effect;
  for (const action of ["edit", "shell", "execute", "subagent", "skill", "question", "external_directory", "plan_write"]) assert.equal(effect(action, "x"), "deny", action);
  for (const action of ["read", "glob", "grep", "websearch"]) assert.equal(effect(action, "x"), "allow", action);
  for (const url of ["https://sqlite.org/wal.html", "https://172.64.1.1/", "https://web.archive.org/web/2020/http://10.example/"]) assert.equal(effect("webfetch", url), "allow", url);
  for (const url of ["http://localhost:3000/admin", "https://127.0.0.1/", "http://10.0.0.8/", "http://192.168.1.1/", "http://172.20.0.2/", "http://169.254.169.254/latest", "http://100.101.102.103:8318/", "http://[::1]/"]) assert.equal(effect("webfetch", url), "deny", url);

  assert.match(worker.prompt, /Which queue\?/);
  assert.match(worker.prompt, /We run Postgres 18\./);
  assert.match(worker.prompt, /Look at OSS queues\./);
  assert.match(worker.prompt, /Leave these to them:\n\n- Failure modes/);
  assert.deepEqual(worker.files, []);
});

test("--effort high reaches the model flag and the manifest", (t) => {
  const box = sandbox(t);
  assert.equal(box.run(["a"], ["--effort", "high"]).status, 0);
  const [{ args }] = box.log();
  assert.equal(args[args.indexOf("-m") + 1], "opencode-go/deepseek-v4.1-flash#high");
  assert.equal(box.manifest().workers[0].effort, "high");
});

test("no more workers run at once than --concurrency allows", (t) => {
  const box = sandbox(t);
  assert.equal(box.run(["a", "b", "c", "d", "e", "f"], ["--concurrency", "2"]).status, 0);
  let running = 0;
  const peaks = box.log().sort((a, b) => a.time - b.time || (a.at === "end" ? -1 : 1)).map(({ at }) => (running += at === "start" ? 1 : -1));
  assert.equal(peaks.length, 12);
  assert.equal(Math.max(...peaks), 2);
});

test("a finished run leaves one report per worker and a manifest, and nothing else", (t) => {
  const box = sandbox(t);
  const result = box.run(["Prior art", "limited once by the provider"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /2\/2 workers reported/);
  assert.deepEqual(readdirSync(box.out).sort(), ["01-prior-art.md", "02-limited-once-by-the-provider.md", "manifest.json"]);
  const { workers, counts, ...run } = box.manifest();
  assert.deepEqual(counts, { ok: 2 });
  assert.equal(run.question, "Which queue?");
  assert.equal(run.opencodeVersion, "2.6.7");
  const { elapsedMs, ...first } = workers[0];
  assert.ok(elapsedMs >= 150);
  assert.deepEqual(first, {
    angle: "Prior art", model: "opencode-go/deepseek-v4.1-flash", effort: "max", status: "ok", exitCode: 0,
    outputPath: join(box.out, "01-prior-art.md"), error: null, sessionID: "ses_1", rateLimits: 0, toolCalls: 1,
    tokens: { input: 200, output: 40, reasoning: 60, cacheRead: 10 },
  });
  assert.equal(workers[1].rateLimits, 1);
  const report = readFileSync(first.outputPath, "utf8");
  assert.match(report, /Report on Prior art/);
  assert.doesNotMatch(report, /Let me look/);
  assert.deepEqual(readdirSync(join(box.dir, "tmp")), []);
});

test("one worker's failure is recorded with its cause while the others still report", (t) => {
  const box = sandbox(t);
  const result = box.run(["fine", "provider error", "crashes", "says nothing", "cut off", "writes a file", "limited forever", "limited until tomorrow", "leaks", "odd events", "odd error", "quotes a secret"]);
  assert.equal(result.status, 1, result.stderr);
  const { workers, counts } = box.manifest();
  assert.deepEqual(counts, { ok: 3, failed: 7, "rate-limited": 2 });
  const errors = Object.fromEntries(workers.map(({ angle, error }) => [angle, error]));
  assert.equal(errors.fine, null);
  assert.match(errors["provider error"], /^rejected Authorization/);
  assert.match(errors.crashes, /segfault/);
  assert.match(errors["says nothing"], /without writing a report/);
  assert.match(errors["cut off"], /cut off \(length\)/);
  assert.match(errors["writes a file"], /ran "write"/);
  assert.match(errors["limited forever"], /429/);
  assert.match(errors["limited until tomorrow"], /429/);
  assert.equal(workers[2].exitCode, 3);
  assert.match(readFileSync(workers[4].outputPath, "utf8"), /did not finish[\s\S]*The answer is/);
  const everything = result.stdout + result.stderr + readdirSync(box.out).map((name) => readFileSync(join(box.out, name), "utf8")).join("");
  assert.doesNotMatch(everything, /abc\.def-123|sk-abcdef|toktok|hunter2|ghp_|keykey/);
  assert.match(readFileSync(workers.at(-1).outputPath, "utf8"), /First finding\.[\s\S]*The config sets Authorization: Bearer <redacted> on line 4\.[\s\S]*Last finding: the token: field is optional\./);
});

test("a worker past --timeout is killed with its server, and what it wrote is kept", async (t) => {
  const box = sandbox(t);
  const result = box.run(["hangs", "writes its report then lingers"], ["--timeout", "2"]);
  assert.equal(result.status, 1, result.stderr);
  const [hung, lingered] = box.manifest().workers;
  assert.equal(hung.status, "timeout");
  assert.match(readFileSync(hung.outputPath, "utf8"), /half a thought/);
  assert.equal(lingered.status, "ok");
  await goes(box.log().find(({ at }) => at === "server").pid);
});

test("a process that outlives its worker does not hold the run up", (t) => {
  const box = sandbox(t);
  const started = Date.now();
  assert.equal(box.run(["leaves a helper"]).status, 0);
  assert.ok(Date.now() - started < 7000);
  process.kill(box.log().find(({ at }) => at === "helper").pid);
});

test("interrupting the run stops its workers and accounts for the ones that never started", async (t) => {
  for (const signal of ["SIGINT", "SIGTERM"]) {
    await t.test(signal, async (t) => {
      const box = sandbox(t);
      const { exited, child } = start(box, ["hangs", "never starts"], ["--concurrency", "1"]);
      const server = await until("the worker's server", () => box.log().find(({ at }) => at === "server"));
      child.kill(signal);
      assert.equal(await exited, 130);
      assert.deepEqual(box.manifest().counts, { aborted: 2 });
      assert.equal(box.log().filter(({ at }) => at === "start").length, 1);
      await goes(server.pid);
    });
  }
});

test("an interrupt before the workers start leaves nothing behind", async (t) => {
  const box = sandbox(t);
  const { exited, child } = start({ ...box, env: { ...box.env, FAKE_SLOW_MODELS: "1" } }, ["a"]);
  const check = await until("the login check", () => box.log().find(({ at }) => at === "models"));
  // Ctrl-C in a terminal reaches both.
  child.kill("SIGINT");
  process.kill(check.pid, "SIGINT");
  assert.equal(await exited, 130);
  assert.deepEqual(readdirSync(join(box.dir, "tmp")), []);
  assert.equal(box.log().some(({ at }) => at === "start"), false);
});

function start(box, angles, args = []) {
  const child = spawn(process.execPath, [runPath, "-", "--question", "q", "--out", box.out, ...args], { env: box.env, stdio: ["pipe", "ignore", "ignore"] });
  child.stdin.end(JSON.stringify(angles));
  return { child, exited: new Promise((done) => child.on("exit", done)) };
}

function repository(t) {
  const box = sandbox(t);
  const repo = join(box.dir, "repo");
  mkdirSync(join(repo, "src"), { recursive: true });
  mkdirSync(join(repo, "moved"));
  const git = (...args) => assert.equal(spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args]).status, 0);
  git("init", "-q");
  writeFileSync(join(box.dir, "outside.txt"), "outside");
  const files = { "src/a.js": "1", ".gitignore": "ignored/\n*.json\n", ".env": "SECRET=1", ".env.example": "SECRET=", "src/prod.env": "SECRET=1", "server.pem": "key", ".envrc": "export SECRET=1", "terraform.tfvars": "secret = 1", "config.js": `key = "sk-${"a1".repeat(20)}"`, "notes.md": `token ghp_${"a1B2".repeat(9)}`, "moved/a.txt": "1" };
  for (const [path, text] of Object.entries(files)) writeFileSync(join(repo, path), text);
  symlinkSync(join(box.dir, "outside.txt"), join(repo, "link.txt"));
  git("add", "-A", "-f");
  git("commit", "-qm", "x");
  // The folder the committed file was in now leads outside the repository.
  renameSync(join(repo, "moved"), join(box.dir, "moved"));
  symlinkSync(join(box.dir, "moved"), join(repo, "moved"));
  writeFileSync(join(repo, "src", "a.js"), "2");
  writeFileSync(join(repo, "src", "new.js"), "3");
  mkdirSync(join(repo, "ignored"));
  writeFileSync(join(repo, "ignored", "big.log"), "x");
  return { ...box, repo };
}

test("--repo gives workers a copy without secrets, symlinks or ignored files", (t) => {
  const box = repository(t);
  const result = box.run(["a"], ["--repo", box.repo]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(box.log()[0].files, [".env.example", ".gitignore", "src", "src/a.js", "src/new.js"]);
  assert.match(box.log()[0].prompt, /left out of your copy[\s\S]*- notes\.md/);
  const { skipped, ...copied } = box.manifest().repo;
  assert.deepEqual(copied, { path: box.repo, files: 4 });
  for (const path of [".env", ".envrc", "config.js", "link.txt", "moved/a.txt", "notes.md", "server.pem", "src/prod.env", "terraform.tfvars"]) assert.ok(skipped.includes(path), path);
});

test("--repo refuses a folder with nothing to read, so no worker claims to have read it", (t) => {
  const box = repository(t);
  const result = box.run(["a"], ["--repo", join(box.repo, "ignored")]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /no files a worker may read/);
});

test("--out never writes where a commit could pick the reports up, or over earlier reports", (t) => {
  const box = repository(t);
  const refused = box.run(["a"], ["--out", join(box.repo, "reports")]);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /inside a Git checkout/);
  assert.equal(existsSync(join(box.repo, "reports")), false);
  assert.equal(box.run(["a"], ["--out", join(box.repo, "ignored", "reports")]).status, 0);
  const again = box.run(["a"], ["--out", join(box.repo, "ignored", "reports")]);
  assert.equal(again.status, 2);
  assert.match(again.stderr, /already has something in it/);
});
