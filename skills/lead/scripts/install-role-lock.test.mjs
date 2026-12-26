import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const installer = fileURLToPath(new URL("./install-role-lock.mjs", import.meta.url));
const read = (file) => readFileSync(file, "utf8");

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "lead's test-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "product");
  const state = join(root, "lead state");
  const settings = join(repo, ".claude/settings.local.json");
  const notes = join(repo, "CLAUDE.local.md");
  const exclude = join(repo, ".git/info/exclude");
  const handover = join(root, "handover.md");
  const env = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  const git = (...args) => execFileSync("git", args, { cwd: repo, env, encoding: "utf8" });
  mkdirSync(repo);
  git("init", "-q");
  function run(...args) {
    return spawnSync(process.execPath, [installer, "--worktree", repo, "--state-dir", state, ...args],
      { env, encoding: "utf8" });
  }
  function install(...args) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  // Exercise the commands exactly as installed, including shell quoting and event matchers.
  function hook(event, value, input) {
    const groups = JSON.parse(read(settings)).hooks[event];
    const matches = groups.filter(({ matcher }) => new RegExp(matcher).test(value));
    assert.equal(matches.length, 1);
    const [{ command, type }] = matches[0].hooks;
    assert.equal(type, "command");
    return spawnSync("/bin/sh", ["-c", command], {
      cwd: repo, env, encoding: "utf8", input: JSON.stringify({ hook_event_name: event, cwd: repo, ...input }),
    });
  }
  function session(source) {
    const result = hook("SessionStart", source, { source });
    assert.equal(result.status, 0, result.stderr);
    const { hookSpecificOutput } = JSON.parse(result.stdout);
    assert.equal(hookSpecificOutput.hookEventName, "SessionStart");
    return hookSpecificOutput.additionalContext;
  }
  function check(status, tool_name, tool_input, cwd = repo) {
    const result = hook("PreToolUse", tool_name, { tool_name, tool_input, cwd });
    assert.equal(result.status, status, JSON.stringify(tool_input) + result.stderr);
    assert.equal(result.stdout, "");
    if (status === 2) assert.match(result.stderr, /Delegate.*builder.*t3_thread_launch/);
    else assert.equal(result.stderr, "");
  }
  return { root, repo, state, settings, notes, exclude, handover, env, git, run, install, session, check };
}

test("worktree alone installs into a linked checkout with private default state", (t) => {
  const { git, env, notes, root } = fixture(t);
  const linked = mkdtempSync("/tmp/lead-linked-");
  t.after(() => rmSync(linked, { recursive: true, force: true }));
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "--allow-empty", "-m", "init");
  git("worktree", "add", "-q", "--detach", linked);
  execFileSync(process.execPath, [installer, "--worktree", linked], { env });
  assert.match(read(join(linked, "CLAUDE.local.md")), /Lead role lock/);
  assert.ok(!existsSync(notes));
  assert.ok(existsSync(join(root, ".local/state/lead")));
  assert.equal(git("-C", linked, "status", "--porcelain"), "");
  const { hooks } = JSON.parse(read(join(linked, ".claude/settings.local.json")));
  const result = spawnSync("/bin/sh", ["-c", hooks.PreToolUse[0].hooks[0].command], {
    env, cwd: linked, input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: "product.js" } }),
  });
  assert.equal(result.status, 2, result.stderr.toString());
});

test("install preserves settings, hooks, local instructions and excludes across reruns", (t) => {
  const { repo, state, settings, notes, exclude, git, install } = fixture(t);
  const other = { matcher: "Write", hooks: [{ type: "command", command: "echo other" }] };
  const existing = { permissions: { allow: ["Read"] }, hooks: { PreToolUse: [other], Stop: [other] } };
  mkdirSync(join(repo, ".claude"));
  writeFileSync(settings, JSON.stringify(existing));
  writeFileSync(notes, "Keep these project instructions.\n");
  writeFileSync(exclude, "/old");
  install();
  const files = [settings, notes, exclude, ...["lead-session-reinject.mjs", "lead-no-code-guard.mjs"]
    .map((name) => join(state, "hooks", name))];
  const first = files.map(read);
  install();
  assert.deepEqual(files.map(read), first);
  const merged = JSON.parse(read(settings));
  assert.deepEqual(merged.permissions, existing.permissions);
  assert.deepEqual(merged.hooks.Stop, [other]);
  assert.deepEqual(merged.hooks.PreToolUse[0], other);
  assert.equal(merged.hooks.PreToolUse.length, 2);
  assert.equal(merged.hooks.SessionStart.length, 1);
  assert.match(read(notes), /Lead role lock.*Keep these project instructions\./s);
  assert.match(read(exclude), /^\/old\n/);
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
  git("add", ".");
  assert.equal(git("ls-files"), "");
  install("--lead-name", "Successor", "--state-dir", join(state, "next"));
  assert.match(read(notes), /You are Successor/);
  assert.equal(JSON.parse(read(settings)).hooks.PreToolUse.length, 2);
  assert.doesNotMatch(read(notes), /You are Lead,/);
});

test("dry-run and invalid input make no installation changes", (t) => {
  const { repo, state, notes, settings, exclude, run, install } = fixture(t);
  const before = read(exclude);
  assert.match(install("--dry-run"), /lead-no-code-guard/);
  assert.notEqual(run("--deny-bash", "[").status, 0);
  assert.notEqual(run("--state-dir", repo).status, 0);
  assert.ok(!existsSync(settings) && !existsSync(notes) && !existsSync(state));
  mkdirSync(join(repo, ".claude"));
  for (const text of ["{", "[]", '{"hooks":{"SessionStart":{}}}', '{"disableAllHooks":true}']) {
    writeFileSync(settings, text);
    assert.notEqual(run().status, 0);
    assert.equal(read(settings), text);
  }
  assert.ok(!existsSync(notes) && !existsSync(state));
  assert.equal(read(exclude), before);
});

test("rejects overlapping state and worktree paths before writing any files", (t) => {
  const { root, repo, state, notes, settings, exclude, run } = fixture(t);
  const before = read(exclude);
  const src = join(repo, "src");
  mkdirSync(src);
  symlinkSync(src, state);
  for (const dir of [src, join(repo, "new-state"), state, join(state, "new-state"), root]) {
    const result = run("--state-dir", dir);
    assert.equal(result.status, 1, dir);
    assert.match(result.stderr, /separate state directory/);
    assert.ok(!existsSync(join(dir, "hooks")));
  }
  assert.ok(!existsSync(notes) && !existsSync(settings));
  assert.equal(read(exclude), before);
});

test("refuses tracked files and symlinked local settings", (t) => {
  const { root, repo, run, notes, git, settings } = fixture(t);
  mkdirSync(join(repo, ".claude"));
  const outside = join(root, "outside");
  writeFileSync(outside, "{}");
  symlinkSync(outside, settings);
  assert.notEqual(run().status, 0);
  assert.equal(read(outside), "{}");
  rmSync(settings);
  writeFileSync(notes, "tracked");
  git("add", "-f", "CLAUDE.local.md");
  assert.match(run().stderr, /tracked Claude files/);
  assert.equal(read(notes), "tracked");
  assert.ok(!existsSync(settings));
});

test("startup, resume and compact restore role and MCP instructions without a handover", (t) => {
  const { install, session, notes } = fixture(t);
  install("--lead-name", "Pilot", "--project", "Atlas");
  const rule = /Every build, fix, or infra task.*fresh visible T3 thread.*t3_thread_launch.*never.*delegate_task.*only for read-only reviews and research/;
  const routing = /A one-off model or effort pick applies only to that task\. Keep the default builder and reviewer routing for all other work unless the user explicitly changes the default\./;
  assert.match(read(notes), rule);
  assert.match(read(notes), routing);
  for (const source of ["startup", "resume", "compact"]) {
    const context = session(source);
    assert.match(context, rule);
    assert.match(context, routing);
    assert.match(context, /Pilot.*Atlas.*Delegate.*builder/);
    assert.match(context, /orchestrator_capabilities.*t3_thread_list.*t3_thread_send.*t3_thread_launch/);
    assert.match(context, /active lead record/);
    assert.doesNotMatch(context, /Handover excerpt/);
  }
});

test("re-reads the first 35 lines per session and keeps the role if the record is missing", (t) => {
  const { handover, install, session } = fixture(t);
  install("--handover", handover);
  assert.match(session("startup"), /Lead role lock.*Handover unavailable/s);
  writeFileSync(handover, Array.from({ length: 36 }, (_, i) => "record " + (i + 1)).join("\r\n"));
  const context = session("compact");
  assert.match(context, /record 1\nrecord 2\n/);
  assert.match(context, /record 35$/);
  assert.doesNotMatch(context, /record 36/);
  writeFileSync(handover, 'Active lead "Pilot"');
  assert.match(session("resume"), /Active lead "Pilot"/);
});

test("all edit tools allow state and scratch files but block worktree edits, even under /tmp", (t) => {
  const { repo, state, install, check } = fixture(t);
  install();
  for (const tool of ["Write", "Edit", "MultiEdit", "NotebookEdit"]) {
    const key = tool === "NotebookEdit" ? "notebook_path" : "file_path";
    check(0, tool, { [key]: join(state, "new", "record") });
    check(0, tool, { [key]: "/tmp/lead-scratch.md" });
    check(2, tool, { [key]: join(repo, "src", "code") });
  }
  check(0, "Write", { file_path: "plan.md" }, state);
  check(2, "Write", { file_path: "src/code" });
  check(2, "Write", { file_path: "/etc/lead-test" });
  check(2, "Edit", {});
  check(2, "NotebookEdit", { file_path: join(state, "ok"), notebook_path: join(repo, "bad") });
});

test("follows symlinks through parents and leaves, including missing destinations and loops", (t) => {
  const { repo, state, install, check } = fixture(t);
  install();
  writeFileSync(join(repo, "code"), "product");
  symlinkSync(repo, join(state, "escape"));
  symlinkSync("escape/code", join(state, "leaf"));
  symlinkSync(join(repo, "future"), join(state, "dangling"));
  symlinkSync("loop", join(state, "loop"));
  symlinkSync("/etc", join(state, "outside"));
  for (const name of ["escape/new/dir/file", "leaf", "dangling", "loop", "outside/new", "../product/new"]) {
    check(2, "Write", { file_path: state + "/" + name });
  }
  symlinkSync(state, join(repo, "state-link"));
  check(0, "Write", { file_path: "state-link/new" });
  check(2, "Write", { file_path: "state-link/../code" });
});

test("blocks configured Bash mutations and Git writes while allowing reads and state commands", (t) => {
  const { install, check } = fixture(t);
  const rules = ["--deny-bash", String.raw`\bwrangler\s+(deploy|email\s+sending\s+enable)\b`,
    "--deny-bash", String.raw`\bterraform\s+apply\b`];
  install(...rules);
  for (const command of ["git status", "git log -1", "git diff --stat", "git commit-graph verify", "wrangler whoami", "terraform plan",
    "printf done >> /tmp/lead-state", "node record.mjs"]) {
    check(0, "Bash", { command });
  }
  for (const command of ["git commit -m test", "git push", "git -C 'my repo' push", "git -c k=v commit",
    "git status && git push origin main", "npx wrangler deploy", "wrangler email sending enable", "terraform apply"]) {
    check(2, "Bash", { command });
  }
  install(...rules, "--allow-git-writes");
  check(0, "Bash", { command: "git push" });
  check(2, "Bash", { command: "wrangler deploy" });
});
