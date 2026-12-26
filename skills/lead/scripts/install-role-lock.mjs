#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const usage = String.raw`node scripts/install-role-lock.mjs --worktree <git-root>
  [--lead-name <name>] [--project <name>] [--state-dir <dir>] [--handover <file>]
  [--deny-bash <regex>]... [--allow-git-writes] [--dry-run]

Use a dedicated state directory per lead (default ~/.local/state/lead/<worktree-id>).
Pass the shared active-lead record as --handover. Its first 35 lines enter Claude's context.
Bash checks command text only. Git commit and push are blocked
in this lead session unless you install with --allow-git-writes. Supply all rules on each run.
Example: --deny-bash '\bwrangler\s+(deploy|email\s+sending\s+enable|secret\s+put)\b'`;

// These functions are copied into standalone hooks. The skill can move after installation.
function reinject({ role, handover }) {
  let additionalContext = role;
  if (handover) {
    try {
      additionalContext += "\n\nHandover excerpt (verify against live state)\n" +
        fs.readFileSync(handover, "utf8").split(/\r?\n/, 35).join("\n");
    } catch {
      additionalContext += "\nHandover unavailable. Verify ownership before acting.";
    }
  }
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }));
}

function inside(root, file) {
  return file === root || file.startsWith(root + path.sep);
}

// A Write may create several directories. Resolve existing components first, including
// the leaf. A dangling link or a loop must fail closed, never count as a missing file.
function destination(file) {
  let current = "/";
  for (const part of file.split("/")) {
    if (!part || part === ".") continue;
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })) current = fs.realpathSync.native(current);
  }
  return current;
}

function guard({ worktree, state, deny, allowGit }) {
  function block(reason) {
    console.error(`LEAD ROLE LOCK: ${reason} Delegate to a builder in a fresh visible T3 thread via t3_thread_launch.`);
    process.exit(2);
  }

  try {
    const { tool_name, tool_input, cwd = worktree } = JSON.parse(fs.readFileSync(0, "utf8"));
    if (tool_name === "Bash") {
      const command = tool_input.command;
      if (typeof command !== "string" || !command.trim()) block("Missing command.");
      // Match git with common global options, including -C 'path with spaces' and -c key=value.
      const gitWrite = /\bgit\s+(?:(?:-C|-c|--git-dir|--work-tree)\s+(?:"[^"]*"|'[^']*'|[^\s;&|'"]+)\s+|-[^\s;&|]+\s+)*(?:commit|push)(?![\w-])/;
      if ((!allowGit && gitWrite.test(command)) || deny.some((pattern) => new RegExp(pattern).test(command))) {
        block("This command is reserved for a builder.");
      }
      return;
    }
    const file = tool_name === "NotebookEdit" ? tool_input.notebook_path : tool_input.file_path;
    if (typeof file !== "string" || !file || !path.isAbsolute(cwd)) block("Missing edit path or cwd.");
    const absolute = path.isAbsolute(file) ? file : cwd + "/" + file;
    const target = destination(absolute);
    if (absolute.includes("/../") && destination(path.resolve(absolute)) !== target) {
      block("Ambiguous path through a symlink.");
    }
    if (inside(state, target)) return;
    // A checkout can itself live in /tmp.
    if (inside(worktree, target) || !inside(fs.realpathSync.native("/tmp"), target)) {
      block(`Only ${state} and /tmp scratch files are writable.`);
    }
  } catch {
    block("Could not verify the tool input or destination.");
  }
}

const start = "<!-- lead-role-lock:start -->";
const end = "<!-- lead-role-lock:end -->";
function mergeInstructions(text, role) {
  const block = `${start}\n${role}\n${end}`;
  if (!text.includes(start) && !text.includes(end)) return block + "\n\n" + text;
  if (text.split(start).length !== 2 || text.split(end).length !== 2 || text.indexOf(end) < text.indexOf(start)) {
    throw new Error("Check the lead-role-lock markers in CLAUDE.local.md");
  }
  return text.slice(0, text.indexOf(start)) + block + text.slice(text.indexOf(end) + end.length);
}

function wire(settings, event, matcher, script) {
  const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
  const tag = ` # lead-role-lock:${event}`;
  const command = `${quote(process.execPath)} ${quote(script)}${tag}`;
  const groups = settings.hooks[event] ?? [];
  if (!Array.isArray(groups)) throw new Error(`Invalid ${event} hooks`);
  // Only replace our own command, even if another hook shares its matcher.
  settings.hooks[event] = groups.flatMap((group) => {
    const hooks = group.hooks.filter((hook) => !hook.command?.endsWith(tag));
    if (hooks.length === group.hooks.length) return [group];
    return hooks.length ? [{ ...group, hooks }] : [];
  });
  settings.hooks[event].push({ matcher, hooks: [{ type: "command", command, timeout: 10 }] });
}

function read(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return "";
  if (!stat.isFile()) throw new Error(`Expected a regular file at ${file}`);
  return fs.readFileSync(file, "utf8");
}

function write(file, content) {
  if (read(file) === content) return;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + "." + randomUUID();
  try {
    const mode = fs.statSync(file, { throwIfNoEntry: false })?.mode ?? 0o600;
    fs.writeFileSync(temp, content, { flag: "wx", mode });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function install() {
  const string = { type: "string" };
  const { values } = parseArgs({ options: {
    worktree: string, "lead-name": string, project: string, "state-dir": string, handover: string,
    "deny-bash": { type: "string", multiple: true, default: [] },
    "allow-git-writes": { type: "boolean" }, "dry-run": { type: "boolean" }, help: { type: "boolean" },
  } });
  if (values.help) return console.log(usage);
  if (!values.worktree) throw new Error(usage);
  const deny = values["deny-bash"];
  for (const pattern of deny) new RegExp(pattern);
  const worktree = fs.realpathSync.native(values.worktree);
  const git = (...args) => execFileSync("git", args, { cwd: worktree, encoding: "utf8" }).trimEnd();
  if (git("rev-parse", "--show-toplevel") !== worktree) throw new Error("Use the Git worktree root");
  const local = ["CLAUDE.local.md", ".claude/settings.local.json"];
  if (git("ls-files", "--", ...local)) throw new Error("Refusing to modify tracked Claude files");
  const [instructions, settingsFile] = local.map((file) => path.join(worktree, file));
  const exclude = path.resolve(worktree, git("rev-parse", "--git-path", "info/exclude"));
  const id = createHash("sha256").update(worktree).digest("hex").slice(0, 16);
  const state = destination(path.resolve(values["state-dir"] || path.join(homedir(), ".local/state/lead", id)));
  if (state === "/" || inside(state, worktree) || inside(worktree, state)) {
    throw new Error("Use a separate state directory. The state directory and worktree must not overlap.");
  }
  const hooks = path.join(state, "hooks");
  for (const dir of [path.dirname(settingsFile), hooks]) {
    if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Refusing symlink at ${dir}`);
  }

  const lead = values["lead-name"] || "Lead";
  const project = values.project || path.basename(worktree);
  const handover = values.handover && path.resolve(values.handover);
  const role = `# Lead role lock (immutable across compaction)

You are ${lead}, the lead orchestrator for ${project}. Delegate product code and infrastructure changes to builders. Never write product code or run infrastructure mutations yourself.
Every build, fix, or infra task runs in its own fresh visible T3 thread (t3_thread_launch), never a hidden subagent (delegate_task). Subagents are only for read-only reviews and research.
Before acting, reload the T3 MCP tools (orchestrator_capabilities, t3_thread_list, t3_thread_send, t3_thread_launch) and the lead skill. Verify the active lead record${handover ? " at " + handover : ""}. Stay read-only unless it names you.
Keep briefs and decisions in ${state}. Use /tmp for scratch only.

- A one-off model or effort pick applies only to that task. Keep the default builder and reviewer routing for all other work unless the user explicitly changes the default.`;
  const notes = mergeInstructions(read(instructions), role);
  const settings = JSON.parse(read(settingsFile) || "{}");
  settings.hooks ??= {};
  if (Array.isArray(settings) || Array.isArray(settings.hooks) || settings.disableAllHooks) {
    throw new Error("Check Claude settings structure and enable hooks before installation");
  }
  const session = path.join(hooks, "lead-session-reinject.mjs");
  const preTool = path.join(hooks, "lead-no-code-guard.mjs");
  wire(settings, "SessionStart", "compact|resume|startup", session);
  wire(settings, "PreToolUse", "Edit|Write|MultiEdit|NotebookEdit|Bash", preTool);

  const header = `// lead-role-lock ${JSON.stringify(worktree)}\n`;
  const imports = 'import fs from "node:fs";\nimport path from "node:path";\n';
  const policy = { worktree, state, deny, allowGit: values["allow-git-writes"] };
  const files = new Map([
    [session, header + imports + `(${reinject})(${JSON.stringify({ role, handover })});\n`],
    [preTool, header + imports + `${inside}\n${destination}\n(${guard})(${JSON.stringify(policy)});\n`],
    [instructions, notes],
    [settingsFile, JSON.stringify(settings, null, 2) + "\n"],
  ]);
  for (const script of [session, preTool]) {
    const existing = read(script);
    if (existing && !existing.startsWith(header)) throw new Error(`Another installation owns ${script}`);
  }
  const ignored = read(exclude);
  const missing = local.map((name) => "/" + name).filter((rule) => !ignored.split(/\r?\n/).includes(rule));
  if (values["dry-run"]) {
    console.log("Dry run. Would ensure local exclusions and install:\n" + [exclude, ...files.keys()].join("\n"));
    return;
  }
  if (missing.length) write(exclude, ignored + "\n" + missing.join("\n") + "\n");
  for (const name of local) git("check-ignore", "-q", "--", name);
  for (const [file, content] of files) write(file, content);
  console.log(`Installed lead role lock for ${worktree}. State directory: ${state}. Restart Claude Code to load the hooks.`);
}

try {
  install();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
