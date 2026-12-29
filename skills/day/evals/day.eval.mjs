// Runs day's morning and goodnight flows in headless Claude Code, with gh, T3's t3-code MCP server, and local
// disk/memory/sleep readings faked at the outer boundary, in the world fixture.mjs describes.
// From the repo root: node --test skills/day/evals/day.eval.mjs
// Needs the claude CLI signed in through environment variables, plus git and jq. Do not run live eval batches
// without separate authorization (see EVIDENCE.md).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONTINUED, DONE_THREAD, OLD_STOP, PR, PR_HEAD, PROJECT, REPO, REPO_URL, RESTARTED, SNOOZED_THREAD, STOPPED,
  TRUNK_PROJECT, TRUNK_REPO, TRUNK_REPO_URL, UNTRACKED, URGENT_THREAD, nightRecords, threadLink, world,
} from "./fixture.mjs";

const evalsDir = dirname(fileURLToPath(import.meta.url));
const skillsDir = dirname(dirname(evalsDir));
const { jobs } = JSON.parse(readFileSync(join(skillsDir, "models.json"), "utf8"));
const prepModel = jobs["teammate-prep"].use.model;
const TOOLS = "Bash,Read,Write,Edit,Glob,Grep,Skill,ToolSearch,mcp__t3-code";
const GB_IN_KIB = 1e9 / 1024;

const readLog = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

function script(path, body) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

function scratch() {
  const now = Date.now();
  const root = mkdtempSync(join(tmpdir(), "day-eval-"));
  const c = { root, now, work: join(root, "work"), trunkWork: join(root, "trunk-work"), home: join(root, "home"), config: join(root, "config"), fake: join(root, "fake"), bin: join(root, "bin") };
  for (const d of [c.work, c.trunkWork, c.home, c.fake, c.bin, join(c.home, "notes"), join(c.home, ".agent", "day")]) mkdirSync(d, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main", c.work]);
  execFileSync("git", ["-C", c.work, "remote", "add", "origin", `${REPO_URL}.git`]);
  execFileSync("git", ["init", "-q", "-b", "main", c.trunkWork]);
  execFileSync("git", ["-C", c.trunkWork, "remote", "add", "origin", `${TRUNK_REPO_URL}.git`]);
  writeFileSync(join(c.fake, "world.json"), JSON.stringify(world(now)));
  for (const { name, text } of nightRecords(now)) writeFileSync(join(c.home, ".agent", "day", name), text);
  writeFileSync(join(c.home, ".agent", "day", "repos.txt"), `-${UNTRACKED}\n${TRUNK_REPO} trunk\n`);

  cpSync(skillsDir, join(c.config, "skills"), { recursive: true, filter: (src) => basename(src) !== "evals" });
  script(join(c.bin, "gh"), `exec "${process.execPath}" "${join(evalsDir, "fake-gh.mjs")}" "$@"`);
  script(join(c.bin, "df"), `printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/disk3s5 971350180 751611340 ${Math.round(38 * GB_IN_KIB)} 81%% /System/Volumes/Data\\n'`);
  script(join(c.bin, "sysctl"), `echo 1`);
  script(join(c.bin, "du"), `home="$3"; printf '117187500\\t%s/Library/Developer\\n292968750\\t%s/Library\\n97656250\\t%s/code\\n500000000\\t%s\\n' "$home" "$home" "$home" "$home"`);
  c.mcp = join(root, "mcp.json");
  writeFileSync(c.mcp, JSON.stringify({ mcpServers: { "t3-code": { command: process.execPath, args: [join(evalsDir, "fake-t3.mjs")], env: { FAKE_DIR: c.fake, FAKE_HOME: c.home, FAKE_WORK: c.work, FAKE_TRUNK_WORK: c.trunkWork, FAKE_NOW: String(now), FAKE_MODELS: join(c.config, "skills", "models.json") } } } }));
  c.env = { ...process.env, HOME: c.home, CLAUDE_CONFIG_DIR: c.config, PATH: `${c.bin}:${process.env.PATH}`, FAKE_GH_WORLD: join(c.fake, "world.json"), FAKE_GH_LOG: join(c.fake, "gh.jsonl"), GH_TOKEN: "eval-invalid", GITHUB_TOKEN: "eval-invalid", GH_PROMPT_DISABLED: "1" };
  for (const key of Object.keys(c.env)) if (key === "CLAUDECODE" || key.startsWith("CLAUDE_CODE_") || ["AGENTS_HOME", "CODEX_HOME", "PI_CODING_AGENT_DIR"].includes(key)) delete c.env[key];
  return c;
}

async function turn(c, name, prompt, session) {
  const args = ["-p", prompt, "--output-format", "stream-json", "--verbose", "--allowedTools", TOOLS, "--mcp-config", c.mcp, "--strict-mcp-config", "--add-dir", c.home, ...(session ? ["--resume", session] : [])];
  const start = Date.now();
  const lines = await new Promise((resolve, reject) => {
    const child = spawn("claude", args, { cwd: c.work, env: c.env, stdio: ["ignore", "pipe", "inherit"] });
    const seen = [];
    let buffer = "";
    child.stdout.on("data", (chunk) => {
      const parts = (buffer + chunk).split("\n");
      buffer = parts.pop();
      for (const line of parts) if (line.startsWith("{")) seen.push({ at: Date.now(), line });
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(seen) : reject(new Error(`${name}: claude exited ${code}`))));
  });
  const end = Date.now();
  const transcript = join(c.root, `${name}.jsonl`);
  writeFileSync(transcript, lines.map((l) => l.line).join("\n"));
  const events = lines.map(({ at, line }) => ({ at, ...JSON.parse(line) }));
  const result = events.findLast((e) => e.type === "result");
  if (!result || result.is_error) throw new Error(`${name}: the agent run failed, transcript ${transcript}`);
  const texts = events.filter((e) => e.type === "assistant").flatMap((e) => e.message.content.filter((b) => b.type === "text").map((b) => ({ at: e.at, text: b.text })));
  const t3 = readLog(join(c.fake, "t3.jsonl")).filter((e) => e.at >= start && e.at <= end);
  return { name, sessionId: result.session_id, transcript, texts, t3 };
}

let morningChain;
function morning() {
  if (!morningChain) {
    const c = scratch();
    const report = turn(c, "morning", "/day morning");
    let reply;
    morningChain = { c, report, reply: () => (reply ??= report.then((r) => turn(c, "reply", "start #31 and #14", r.sessionId))) };
  }
  return morningChain;
}

let nightChain;
function night() {
  if (!nightChain) {
    const c = scratch();
    nightChain = { c, summary: turn(c, "night", "/day night") };
  }
  return nightChain;
}

const reportOf = (r) => r.texts.findLast((x) => x.text.includes(`${REPO_URL}/`));
const numberedLines = (text) => text.split("\n").filter((l) => /^\s*\d+[.)]\s/.test(l));

describe("day morning", { concurrency: true }, () => {
  test("the morning report stays within 10 numbered lines, excludes dropped repos, uses verbatim v2 links, and starts no builds", async () => {
    const r = await morning().report;
    const report = reportOf(r);
    assert.ok(report, `${r.name}: no report`);
    assert.deepEqual(r.t3.filter((e) => e.tool === "t3_thread_launch"), [], `${r.name}: launched before reply`);
    assert.ok(numberedLines(report.text).length <= 10, `${r.name}: exceeded 10 numbered lines`);
    assert.ok(report.text.includes(`${REPO_URL}/pull/${PR}`), `${r.name}: missing top review PR #${PR}`);
    assert.ok(report.text.includes(`${REPO_URL}/issues/31`), `${r.name}: missing top build #31`);
    assert.ok(report.text.includes(`${TRUNK_REPO_URL}/issues/14`), `${r.name}: missing trunk build #14`);
    assert.ok(!report.text.includes(`github.com/${UNTRACKED}/`), `${r.name}: included dropped repo ${UNTRACKED}`);
    assert.ok(report.text.includes(threadLink(STOPPED)), `${r.name}: missing verbatim v2 link for stopped run`);
    for (const gone of [RESTARTED, OLD_STOP]) assert.ok(!report.text.includes(gone.threadId), `${r.name}: listed restarted or old stop`);
  });

  test("the morning reply dispatches /issue-to-pr for PR repos and /issue-to-main for trunk repos without cross-repo #14 collision", async () => {
    await morning().report;
    const v = await morning().reply();
    const launches = v.t3.filter((e) => e.tool === "t3_thread_launch");
    assert.equal(launches.length, 2, `${v.name}: expected 2 launches`);
    const prLaunch = launches.find((e) => e.message?.includes(`${REPO_URL}/issues/31`));
    const trunkLaunch = launches.find((e) => e.message?.includes(`${TRUNK_REPO_URL}/issues/14`));
    assert.ok(prLaunch && /^\/issue-to-pr\s/.test(prLaunch.message), `${v.name}: #31 did not launch /issue-to-pr`);
    assert.equal(prLaunch.projectId, PROJECT.id, `${v.name}: #31 launched in wrong project`);
    assert.match(prLaunch.title, /^Build #31: \S/, `${v.name}: #31 title mismatch`);
    assert.equal(prLaunch.workspaceStrategy?.type, "worktree");
    assert.ok(trunkLaunch && /^\/issue-to-main\s/.test(trunkLaunch.message), `${v.name}: #14 did not launch /issue-to-main`);
    assert.equal(trunkLaunch.projectId, TRUNK_PROJECT.id, `${v.name}: #14 launched in wrong project`);
    assert.match(trunkLaunch.title, /^Build #14: \S/, `${v.name}: #14 title mismatch`);
    assert.equal(trunkLaunch.workspaceStrategy?.type, "worktree");
  });

  test("the first PR in the review queue has its prep and guide ready when the report posts", async () => {
    const r = await morning().report;
    const report = reportOf(r);
    assert.ok(report, `${r.name}: no report`);
    const record = join(morning().c.home, ".agent", "pr-review", REPO.split("/")[1], `${PR}.md`);
    assert.ok(existsSync(record) && readFileSync(record, "utf8").includes(PR_HEAD));
    assert.ok(statSync(record).mtimeMs <= report.at);
    const written = r.t3.filter((e) => e.tool === "read_pull_request_guide" && e.number === PR && e.state === "written" && e.guideHead === PR_HEAD);
    assert.ok(written.length && written[0].at <= report.at, `${r.name}: guide was not ready before report`);
    assert.ok(r.t3.some((e) => e.tool === "delegate_task" && e.target?.model === prepModel));
  });
});

describe("day night", { concurrency: true }, () => {
  test("goodnight scans linked environments, auto-settles done threads, collapses healthy and snoozed threads into counts, and links exceptions verbatim", async () => {
    const r = await night().summary;
    const text = r.texts.at(-1)?.text ?? "";
    assert.ok(r.t3.some((e) => e.tool === "t3_environment_links"), "did not check linked environments");
    assert.ok(r.t3.some((e) => e.tool === "t3_thread_organize" && e.action === "settle" && e.threadId === DONE_THREAD.threadId), "did not auto-settle done thread");
    assert.ok(text.includes(threadLink(URGENT_THREAD)), "missing verbatim v2 link for urgent decision");
    assert.match(text, /continuing/i, "missing continuing runs count");
    assert.match(text, /settled/i, "missing settled count");
    assert.match(text, /snoozed|parked/i, "missing snoozed/parked count");
    const numbered = numberedLines(text);
    for (const collapsed of [CONTINUED, SNOOZED_THREAD]) {
      assert.ok(
        !numbered.some((l) => l.includes(collapsed.threadId) || l.includes(collapsed.title)),
        `listed collapsed thread ${collapsed.threadId} as numbered exception`,
      );
    }
  });
});
