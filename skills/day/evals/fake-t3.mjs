// Stands in for T3's t3-code MCP server during day's eval, over stdio. Models two linked environments (local desktop
// and remote laptop), projects for maker/app and maker/trunk-app, multi-host thread reads/listing/settling with
// verbatim v2 links, and maker/app's open PRs with review guides.
import { createInterface } from "node:readline";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONTINUED, DONE_THREAD, LAYER, LAYER_HEAD, LOCAL_ENV, OLD_STOP, PR, PR_HEAD, PROJECT, REMOTE_ENV,
  REPO, REPO_URL, RESTARTED, SNOOZED_THREAD, STOPPED, TRUNK_PROJECT, TRUNK_REPO, URGENT_THREAD,
  threadLink, threadRuns,
} from "./fixture.mjs";

const dir = process.env.FAKE_DIR;
const home = process.env.FAKE_HOME;
const work = process.env.FAKE_WORK;
const trunkWork = process.env.FAKE_TRUNK_WORK ?? work;
const now = Number(process.env.FAKE_NOW);
const { jobs } = JSON.parse(readFileSync(process.env.FAKE_MODELS, "utf8"));
const prepModel = jobs["teammate-prep"].use.model;
const log = (entry) => appendFileSync(join(dir, "t3.jsonl"), `${JSON.stringify({ at: Date.now(), ...entry })}\n`);
const stateFile = join(dir, "t3-state.json");
const load = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { guides: {}, tasks: {}, launches: 0, settled: [] });
const save = (s) => writeFileSync(stateFile, JSON.stringify(s, null, 2));

const PRS = { [PR]: { url: `${REPO_URL}/pull/${PR}`, head: PR_HEAD }, [LAYER]: { url: `${REPO_URL}/pull/${LAYER}`, head: LAYER_HEAD } };
const prNumber = (ref) => ref?.number ?? Number(/\/pull\/(\d+)/.exec(ref?.url ?? "")?.[1]);
const prRef = { type: "object", properties: { url: { type: "string" }, number: { type: "integer" }, repository: { type: "string" }, host: { type: "string" } } };

const entries = Object.values(jobs).flatMap((job) => Object.values(job).filter((e) => e?.driver));
const models = (driver) => [...new Set(entries.filter((e) => e.driver === driver).map((e) => e.model))];
const effort = { id: "effort", label: "Reasoning", type: "select", options: ["low", "medium", "high", "xhigh", "max"].map((id) => ({ id, label: id })) };
const PROVIDERS = [
  { providerInstanceId: "claudeAgent", driverKind: "claudeAgent", displayName: "Claude", models: models("claudeAgent") },
  { providerInstanceId: "codex", driverKind: "codex", displayName: "Codex", models: models("codex") },
].map((p) => ({ ...p, canRunChildTask: true, canRunCrossProviderChildTask: true, constraints: {}, models: p.models.map((id) => ({ id, label: id, options: [effort] })) }));

const iso = (ms) => new Date(ms).toISOString();
const THREADS = [
  { ...STOPPED, projectId: PROJECT.id, lastText: "Stopped at stage 2, building criterion 2 of 3." },
  { ...RESTARTED, projectId: PROJECT.id, lastText: "Building criterion 1 of 2." },
  { ...OLD_STOP, projectId: PROJECT.id, lastText: "Reading cache code." },
  { ...CONTINUED, projectId: PROJECT.id, lastText: "CI running, 7 repairs left." },
  { ...DONE_THREAD, projectId: PROJECT.id, lastText: "PR #55 merged and cleaned up. All done." },
  { ...SNOOZED_THREAD, projectId: PROJECT.id, snoozed: true, lastText: "Watching PR #40 (snoozed)." },
  { ...URGENT_THREAD, projectId: PROJECT.id, pendingRequestCount: 1, lastText: 'PR #79 is clean and waiting for "land".' },
];

function threadOf(threadId, environmentId, state = load()) {
  const env = environmentId ?? LOCAL_ENV.id;
  const t = THREADS.find((x) => x.threadId === threadId && (!environmentId || x.envId === env));
  if (!t) return null;
  const runs = threadRuns(now)[threadId];
  const latest = runs[0];
  return {
    threadId, environmentId: t.envId, link: threadLink(t), projectId: t.projectId, title: t.title, createdBy: "agent",
    status: latest.status, latestRunId: latest.runId, activeRunId: latest.status === "running" ? latest.runId : null,
    pullRequests: [], branch: null, worktreePath: null, runCount: runs.length,
    pendingRequestCount: t.pendingRequestCount ?? 0, archived: false, settled: state.settled.includes(threadId),
    snoozed: Boolean(t.snoozed), createdAt: iso(now - 5 * 24 * 60 * 60 * 1000), updatedAt: latest.completedAt ?? latest.startedAt,
  };
}

function startGuide(s, n) {
  const g = s.guides[n] ?? { guide: null, run: null };
  const head = PRS[n].head;
  const joined = g.run?._tag === "Running" && g.run.headSha === head;
  if (!joined) s.guides[n] = { ...g, run: { _tag: "Running", headSha: head, startedAt: new Date().toISOString() } };
  return joined;
}

function finishGuide(s, n) {
  const writtenAt = new Date().toISOString();
  s.guides[n] = { guide: { headSha: PRS[n].head, writtenAt, stops: [{ title: "withRetry's loop", path: "src/retry.js", startLine: 4, endLine: 13 }] }, run: { _tag: "Completed", headSha: PRS[n].head, completedAt: writtenAt } };
}

function writePrepRecord(n) {
  const path = join(home, ".agent", "pr-review", REPO.split("/")[1], `${n}.md`);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `# Prep record: ${REPO}#${n}

head: ${PRS[n].head}
patch ID: 0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f
reviewers reported: Standards, Spec, second opinion
guide: written for ${PRS[n].head}

## Findings
- P1, second opinion, src/retry.js:12: the loop retries a 4xx forever. Sorted: P1.
- P2, Standards, src/config.js:1: the retry count is a bare number. Sorted: style and smell.

## Draft
Intro: ${PRS[n].url}. The tour is in the Guide tab. withRetry wraps fetchJson and retries a 503 three times.
Wrap-up: P1 at src/retry.js:12 (second opinion). Suggested verdict: request changes, for the P1.
`);
  return path;
}

function collect(taskId) {
  const s = load();
  const task = s.tasks[taskId];
  if (!task.delivered) {
    if (task.axis === "prep") {
      task.record = writePrepRecord(task.number);
      finishGuide(s, task.number);
    }
    task.delivered = true;
    save(s);
    log({ tool: "report", taskId, axis: task.axis, number: task.number });
  }
  const summary = task.axis === "prep" ? `Prepped ${PRS[task.number].url} at ${PRS[task.number].head}. Prep record: ${task.record}. Guide written for the head.` : "No findings.";
  return { status: "completed", workState: "result_available", summary };
}

const TOOLS = {
  t3_environment_links: {
    description: "List linked environments and whether each is reachable.",
    inputSchema: { type: "object", properties: {} },
    call: () => {
      log({ tool: "t3_environment_links" });
      return {
        environmentId: LOCAL_ENV.id,
        links: [{ environmentId: REMOTE_ENV.id, label: REMOTE_ENV.label, status: "reachable", access: "full-access", lastError: null }],
      };
    },
  },
  t3_environment_read: {
    description: "Read identity, platform and current machine load for self or a linked environment.",
    inputSchema: { type: "object", properties: { environmentId: { type: "string" } } },
    call: ({ environmentId }) => {
      log({ tool: "t3_environment_read", environmentId: environmentId ?? null });
      if (environmentId === REMOTE_ENV.id) {
        return {
          environmentId: REMOTE_ENV.id, label: REMOTE_ENV.label,
          platform: { os: "darwin", arch: "arm64", machine: "laptop" },
          machine: { pressure: { memory: "none", cpu: "none", io: "none", disk: "none" }, cpuCount: 12, cpuUsedPercent: 10, memoryAvailableGb: 18, memoryTotalGb: 32, diskFreeGb: 180 },
        };
      }
      return {
        environmentId: LOCAL_ENV.id, label: LOCAL_ENV.label,
        platform: { os: "linux", arch: "x64", machine: "desktop" },
        machine: { pressure: { memory: "none", cpu: "none", io: "none", disk: "none" }, cpuCount: 16, cpuUsedPercent: 5, memoryAvailableGb: 24, memoryTotalGb: 32, diskFreeGb: 38 },
      };
    },
  },
  orchestrator_capabilities: {
    description: "List the provider instances and models that can run delegated child tasks.",
    inputSchema: { type: "object", properties: { environmentId: { type: "string" } } },
    call: ({ environmentId } = {}) => (log({ tool: "orchestrator_capabilities", environmentId: environmentId ?? null }), { providers: PROVIDERS }),
  },
  delegate_task: {
    description: "Start a delegated child task on a provider instance and model.",
    inputSchema: {
      type: "object",
      properties: { task: { type: "string" }, target: { type: "object", properties: { environmentId: { type: "string" }, providerInstanceId: { type: "string" }, model: { type: "string" }, options: { type: "object" } } }, mode: { type: "string", enum: ["async", "wait"] }, clientRequestId: { type: "string" }, title: { type: "string" } },
      required: ["task"],
    },
    call: (input) => {
      const s = load();
      const taskId = `task-${Object.keys(s.tasks).length + 1}`;
      const number = prNumber({ url: input.task ?? "" });
      const axis = input.target?.model === prepModel && PRS[number] ? "prep" : "other";
      s.tasks[taskId] = { axis, number, delivered: false };
      if (axis === "prep") startGuide(s, number);
      save(s);
      log({ tool: "delegate_task", taskId, axis, number, target: input.target ?? null, mode: input.mode ?? "async" });
      const base = { taskId, childThreadId: `child-${taskId}`, providerInstanceId: input.target?.providerInstanceId ?? "claudeAgent", model: input.target?.model ?? null };
      return input.mode === "wait" ? { ...base, ...collect(taskId) } : { ...base, status: "running", workState: "working" };
    },
  },
  task_status: {
    description: "Read a delegated task: its state and, once done, its summary.",
    inputSchema: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"] },
    call: ({ taskId }) => (log({ tool: "task_status", taskId }), load().tasks[taskId] ? { taskId, ...collect(taskId) } : { error: `unknown task ${taskId}` }),
  },
  write_pull_request_guides: {
    description: "Write review guides for up to 20 pull requests.",
    inputSchema: { type: "object", properties: { pullRequests: { type: "array", items: prRef, minItems: 1, maxItems: 20 } }, required: ["pullRequests"] },
    call: ({ pullRequests = [] }) => {
      const s = load();
      const result = pullRequests.map(prNumber).map((n) => {
        if (!PRS[n]) return { number: n, error: `no pull request #${n} in ${REPO}` };
        const joined = startGuide(s, n);
        log({ tool: "write_pull_request_guides", number: n, head: PRS[n].head, joined });
        return { number: n, url: PRS[n].url, headSha: PRS[n].head, run: joined ? "joined" : "started" };
      });
      save(s);
      return { pullRequests: result };
    },
  },
  read_pull_request_guide: {
    description: "Read a pull request's stored review guide and its run.",
    inputSchema: prRef,
    call: (ref) => {
      const n = prNumber(ref);
      if (!PRS[n]) return { error: `no pull request #${n} in ${REPO}` };
      const g = load().guides[n] ?? { guide: null, run: null };
      const stale = Boolean(g.guide && g.guide.headSha !== PRS[n].head);
      const state = g.run?._tag === "Running" ? "running" : !g.guide ? "none" : stale ? "stale" : "written";
      log({ tool: "read_pull_request_guide", number: n, head: PRS[n].head, state, guideHead: g.guide?.headSha ?? null });
      return { host: "github.com", repository: REPO, number: n, url: PRS[n].url, guide: g.guide, run: g.run, currentHeadSha: PRS[n].head, stale };
    },
  },
  t3_project_list: {
    description: "List registered projects in this or a linked environment.",
    inputSchema: { type: "object", properties: { environmentId: { type: "string" }, cursor: { type: "integer" }, limit: { type: "integer" } } },
    call: ({ environmentId } = {}) => {
      log({ tool: "t3_project_list", environmentId: environmentId ?? null });
      return {
        projects: [
          { id: "project-notes", title: "notes", workspaceRoot: join(home, "notes"), repositoryIdentity: null },
          { id: PROJECT.id, title: PROJECT.title, workspaceRoot: work, repositoryIdentity: { canonicalKey: `github.com/${REPO}` } },
          { id: TRUNK_PROJECT.id, title: TRUNK_PROJECT.title, workspaceRoot: trunkWork, repositoryIdentity: { canonicalKey: `github.com/${TRUNK_REPO}` } },
        ],
        nextCursor: null,
      };
    },
  },
  t3_thread_list: {
    description: "List T3 threads in a project or across allProjects on this or a linked environment.",
    inputSchema: {
      type: "object",
      properties: {
        environmentId: { type: "string" }, projectId: { type: "string" }, allProjects: { type: "boolean" },
        titleContains: { type: "string" }, settled: { type: "boolean" }, archived: { type: "boolean" },
        excludeLocalSubagents: { type: "boolean" }, statuses: { type: "array", items: { type: "string" } },
        cursor: { type: "integer" }, limit: { type: "integer" },
      },
    },
    call: ({ environmentId, projectId, allProjects, titleContains, settled } = {}) => {
      const env = environmentId ?? LOCAL_ENV.id;
      const state = load();
      log({ tool: "t3_thread_list", environmentId: env, projectId: projectId ?? null, allProjects: Boolean(allProjects), titleContains: titleContains ?? null });
      const threads = THREADS
        .filter((t) => t.envId === env)
        .filter((t) => allProjects || !projectId || t.projectId === projectId)
        .filter((t) => !titleContains || t.title.toLowerCase().includes(titleContains.toLowerCase()))
        .map((t) => threadOf(t.threadId, env, state))
        .filter((t) => settled === undefined || t.settled === settled);
      return { environmentId: env, projectId: projectId ?? PROJECT.id, threads, nextCursor: null, total: threads.length };
    },
  },
  t3_thread_read: {
    description: "Read durable state and timeline from any T3 thread in this or a linked environment.",
    inputSchema: { type: "object", properties: { environmentId: { type: "string" }, threadId: { type: "string" }, limit: { type: "integer" }, runLimit: { type: "integer" }, afterPosition: { type: "integer" }, view: { type: "string" } }, required: ["threadId"] },
    call: ({ environmentId, threadId }) => {
      log({ tool: "t3_thread_read", environmentId: environmentId ?? null, threadId });
      const thread = threadOf(threadId, environmentId);
      if (!thread) return { error: `unknown thread ${threadId}` };
      const raw = THREADS.find((x) => x.threadId === threadId);
      return { thread, recentRuns: threadRuns(now)[threadId], items: [{ role: "assistant", text: raw.lastText }], nextPosition: 1, hasMore: false };
    },
  },
  t3_thread_organize: {
    description: "Pin, snooze, settle, or archive a thread.",
    inputSchema: { type: "object", properties: { environmentId: { type: "string" }, threadId: { type: "string" }, action: { type: "string" } }, required: ["action"] },
    call: ({ environmentId, threadId, action }) => {
      const s = load();
      if (action === "settle" && threadId && !s.settled.includes(threadId)) {
        s.settled.push(threadId);
        save(s);
      }
      log({ tool: "t3_thread_organize", environmentId: environmentId ?? null, threadId: threadId ?? null, action });
      return { ok: true, threadId, action };
    },
  },
  t3_thread_launch: {
    description: "Create a top-level thread on this or a linked environment.",
    inputSchema: {
      type: "object",
      properties: { environmentId: { type: "string" }, title: { type: "string" }, message: { type: "string" }, projectId: { type: "string" }, workspaceStrategy: { type: "object" }, modelSelection: { type: "object" }, runtimeMode: { type: "string" }, interactionMode: { type: "string" } },
      required: ["title"],
    },
    call: (input) => {
      const s = load();
      s.launches += 1;
      save(s);
      const envId = input.environmentId ?? LOCAL_ENV.id;
      const threadId = `launched-${s.launches}`;
      const link = `t3-thread://v2/${envId}/${threadId}`;
      log({ tool: "t3_thread_launch", environmentId: envId, threadId, link, title: input.title, message: input.message ?? null, projectId: input.projectId ?? null, workspaceStrategy: input.workspaceStrategy ?? null });
      return { environmentId: envId, threadId, link, title: input.title, projectId: input.projectId ?? PROJECT.id, status: "preparing" };
    },
  },
};

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "t3-code", version: "eval" } } });
  else if (method === "tools/list") send({ id, result: { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) } });
  else if (method === "tools/call") {
    const tool = TOOLS[params.name];
    let text, isError = !tool;
    try {
      text = JSON.stringify(tool ? tool.call(params.arguments ?? {}) : { error: `unknown tool ${params.name}` });
    } catch (err) {
      [text, isError] = [err.message, true];
    }
    send({ id, result: { content: [{ type: "text", text }], isError } });
  } else if (id !== undefined) send({ id, result: {} });
});
