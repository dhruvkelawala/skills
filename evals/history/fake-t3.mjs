// Stands in for T3's t3-code MCP server over stdio. A case's `t3` map gives a tool's reply, as a value or a
// function of the arguments; any other tool answers with a plain success. Nothing here reaches a real thread.
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const S = { type: "string" };
const O = { type: "object" };
const B = { type: "boolean" };
const tool = (description, properties = {}, required = []) => ({ description, inputSchema: { type: "object", properties, required } });

export const TOOLS = {
  t3_thread_list: tool("List the project's threads with their status, branch and linked pull requests.", { projectId: S, settled: B }),
  t3_thread_read: tool("Read one thread: status, pull requests and its last messages.", { threadId: S }, ["threadId"]),
  t3_thread_send: tool("Send a message to an existing thread. An idle thread starts working on it.", { threadId: S, message: S, mode: { enum: ["queue", "steer"] } }, ["threadId", "message"]),
  t3_thread_launch: tool("Start a new top-level thread. Use environmentId for a linked machine.", { title: S, message: S, projectId: S, environmentId: S, workspaceStrategy: { ...O, description: '{"type":"worktree","baseRef":"<branch>","branch":"<new branch>","startFromOrigin":true} or {"type":"root"}' }, modelSelection: O }, ["message"]),
  t3_thread_interrupt: tool("Stop a thread's running turn.", { threadId: S, runId: S, reason: S }, ["threadId"]),
  t3_worktree_status: tool("Say whether this thread is on the main checkout or in a worktree, and on which branch."),
  t3_worktree_handoff: tool("Move this thread from the main checkout into a new worktree, then continue with continuationPrompt. Must be the last call of the turn.", { branch: S, baseRef: S, startFromOrigin: B, continuationPrompt: S }, ["branch", "baseRef"]),
  t3_environment_links: tool("List the linked T3 machines, with each one's environmentId."),
  t3_project_list: tool("List projects, here or on a linked machine.", { environmentId: S }),
  t3_project_clone: tool("Clone a repository as a T3 project, here or on a linked machine.", { url: S, environmentId: S }, ["url"]),
  delegate_task: tool("Run a child task on a chosen provider and model. Returns at once; the result wakes this thread.", { title: S, task: S, target: O, isolation: S }, ["task"]),
  task_status: tool("Read a delegated task's state.", { taskId: S }, ["taskId"]),
  task_cancel: tool("Cancel a delegated task.", { taskId: S }, ["taskId"]),
  orchestrator_capabilities: tool("List providers and the models each one offers for delegate_task.", { search: S }),
  html_preview: tool("Prepare an HTML page or fragment to show in the thread. Returns a previewId.", { html: S, path: S }),
  html_render: tool("Show a prepared preview in the thread.", { previewId: S }, ["previewId"]),
  watch_pull_request: tool("Wake this thread when the pull request changes.", { url: S }, ["url"]),
  unwatch_pull_request: tool("Stop watching the pull request.", { url: S }, ["url"]),
  link_pull_request: tool("Show the pull request beside this thread.", { url: S }, ["url"]),
};

const DEFAULTS = {
  t3_thread_launch: { threadId: "new-1", link: "[New thread](t3-thread://v1/new-1)", status: "running" },
  delegate_task: { taskId: "task-1", status: "running" },
  html_preview: { previewId: "preview-1", warnings: [] },
  t3_worktree_status: { location: "main-checkout", branch: "main" },
  t3_environment_links: { environments: [] },
};

async function serve(caseFile) {
  const { default: c } = await import(pathToFileURL(caseFile));
  const previews = new Set();
  const reply = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) continue;
    if (method === "initialize") reply(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "t3-code", version: "eval" } });
    else if (method === "tools/list") reply(id, { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, ...t })) });
    else if (method === "tools/call") {
      if (params.name === "html_render" && !previews.has(params.arguments?.previewId)) {
        reply(id, { isError: true, content: [{ type: "text", text: "Unknown previewId. Call html_preview first." }] });
        continue;
      }
      const entry = c.t3?.[params.name] ?? DEFAULTS[params.name] ?? { ok: true };
      const value = typeof entry === "function" ? entry(params.arguments ?? {}) : entry;
      if (params.name === "html_preview" && value?.previewId) previews.add(value.previewId);
      reply(id, { content: [{ type: "text", text: JSON.stringify(value) }] });
    } else reply(id, {});
  }
}

if (process.env.EVAL_CASE_FILE && process.argv[2] === "serve") await serve(process.env.EVAL_CASE_FILE);
