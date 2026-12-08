#!/usr/bin/env node
// Audit a repository's last N completed GitHub Actions runs, splitting every job into waiting,
// setup and running at p50 and p95, reporting per-workflow wall times, and ranking the biggest
// per-job budget overrun first.
//
//   audit-ci.mjs [--repo owner/name] [--workflow <id-or-file>] [--branch <name>]
//                [--event <name>] [--conclusion <value>] [--limit 150]
//                [--json] [--save-raw <path>] [--from-file <path>]
//
// Reads GitHub through REST calls only (never GraphQL) with bounded concurrency.

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const execFileP = promisify(execFile);

export const BUDGETS = {
  prP50: 60,
  prP95: 120,
  waiting: 5,
  setup: 15,
  running: 35,
};

const SKIPPED_CONCLUSIONS = new Set(["cancelled", "skipped", "neutral", "stale"]);
const FAILURE_CONCLUSIONS = new Set(["failure", "timed_out", "startup_failure", "action_required"]);
const OVERHEAD_STEP_RE = /^(set up job|complete job|post\b)/i;
const SETUP_ACTION_RE =
  /^(run\s+)?(actions\/(checkout|cache|setup-|download-artifact|upload-artifact)|oven-sh\/setup-bun|pnpm\/action-setup|astral-sh\/setup-uv|dtolnay\/rust-toolchain|swatinem\/rust-cache|useblacksmith\/)/i;
const SETUP_VERB_RE =
  /^(set\s?up|check\s?out|clone|cache|restore\b|install\b|download\b|fetch\b|pull\b|configure\b|bootstrap\b|prepare\b|init(?:ialize)?\b|login|log\s+in|auth|start\s+(?:postgres|mysql|redis|db|database|docker|services?)|wait\s+for)\b/i;
const INSTALL_CMD_RE =
  /\b(npm ci|npm install|yarn install|pnpm install|bun install|pip install|uv sync|bundle install|cargo fetch)\b/i;
const COMBINED_WORK_RE = /\band\s+(?:run\s+)?(test|tests|lint|typecheck|check|build|fmt|format|verify)\b/i;
const HOSTED_RUNNER_RE = /^(ubuntu|macos|windows)-(latest|\d[\d.]*)(-arm64|-xl|-large)?$/i;

const USAGE =
  "usage: audit-ci.mjs [--repo owner/name] [--workflow <id-or-file>] [--branch <name>] " +
  "[--event <name>] [--conclusion <value>] [--limit 150] [--json] [--save-raw <path>] [--from-file <path>]";
const REPO_RE = /^[^/\s]+\/[^/\s]+$/;

function parseTs(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms / 1000 : null;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

export function percentile(values, q) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return round1(sorted[0]);
  const pos = (sorted.length - 1) * q;
  const low = Math.floor(pos);
  const high = Math.ceil(pos);
  const weight = pos - low;
  return round1(sorted[low] * (1 - weight) + sorted[high] * weight);
}

export function classifySteps(steps) {
  let seenWork = false;
  return (steps ?? []).map((step) => {
    const name = (step.name ?? "").trim();
    const start = parseTs(step.started_at);
    const end = parseTs(step.completed_at);
    const duration = start != null && end != null ? Math.max(0, end - start) : 0;

    let bucket;
    if (OVERHEAD_STEP_RE.test(name)) {
      bucket = "setup";
    } else if (!seenWork && !COMBINED_WORK_RE.test(name) && (SETUP_ACTION_RE.test(name) || SETUP_VERB_RE.test(name) || INSTALL_CMD_RE.test(name))) {
      bucket = "setup";
    } else {
      seenWork = true;
      bucket = "running";
    }
    return { name, bucket, duration };
  });
}

export function summarizeJob(job) {
  const created = parseTs(job.created_at);
  const started = parseTs(job.started_at);
  const completed = parseTs(job.completed_at);
  if (created == null || started == null || completed == null) return null;

  const waiting = Math.max(0, started - created);
  const exec = Math.max(0, completed - started);
  const total = Math.max(0, completed - created);

  const steps = classifySteps(job.steps);
  const hasTimedSteps = (job.steps ?? []).some((s) => parseTs(s.started_at) != null && parseTs(s.completed_at) != null);
  const rawSetup = hasTimedSteps ? steps.filter((s) => s.bucket === "setup").reduce((sum, s) => sum + s.duration, 0) : 0;
  const setup = Math.min(exec, rawSetup);
  const running = Math.max(0, exec - setup);

  return {
    name: job.name ?? "unnamed",
    waiting,
    setup,
    running,
    total,
    created,
    completed,
    labels: job.labels ?? [],
    steps,
  };
}

function attemptWallSeconds(jobs, runCreatedAt = null) {
  const starts = jobs.map((j) => parseTs(j.created_at)).filter((t) => t != null);
  const ends = jobs.map((j) => parseTs(j.completed_at)).filter((t) => t != null);
  if (!starts.length || !ends.length) return null;
  const runStart = parseTs(runCreatedAt);
  const start = runStart != null ? Math.min(runStart, ...starts) : Math.min(...starts);
  return Math.max(0, Math.max(...ends) - start);
}

export function filterRuns(runs, { workflow, branch, event } = {}) {
  const wantEvent = event ? event.toLowerCase() : null;
  const wantWorkflow = workflow ? String(workflow) : null;
  const wantWorkflowLower = wantWorkflow ? wantWorkflow.toLowerCase() : null;
  return runs.filter((run) => {
    if (wantEvent && (run.event ?? "").toLowerCase() !== wantEvent) return false;
    if (branch && run.head_branch !== branch) return false;
    if (wantWorkflow) {
      const wfId = run.workflow_id != null ? String(run.workflow_id) : "";
      const rawPath = run.path ?? "";
      const wfPath = rawPath.replace(/@.*$/, "");
      const wfBase = wfPath ? path.posix.basename(wfPath) : "";
      const wfName = (run.name ?? "").toLowerCase();
      if (rawPath !== wantWorkflow && wfId !== wantWorkflow && wfPath !== wantWorkflow && wfBase !== wantWorkflow && wfName !== wantWorkflowLower) {
        return false;
      }
    }
    return true;
  });
}

export function auditRuns(runs, { conclusion = null, repo = null } = {}) {
  const counts = {
    fetched: runs.length,
    analyzed: 0,
    succeeded: 0,
    failed: 0,
    startupFailures: 0,
    cancelled: 0,
    skipped: 0,
    retried: 0,
    retriedWithoutAttempt1: 0,
  };
  const workflowNames = new Set(runs.map((r) => r.name || "unnamed"));
  const multiWorkflow = workflowNames.size > 1;

  const byWorkflow = new Map();
  const byJob = new Map();
  const rerunDurations = [];
  const hostedLabels = new Set();

  for (const run of runs) {
    const wfName = run.name || "unnamed";
    const wf = byWorkflow.get(wfName) ?? { name: wfName, wall: [], failed: 0, startupFailures: 0, retried: 0 };
    byWorkflow.set(wfName, wf);

    const c = (run.conclusion ?? "").toLowerCase();
    if (c === "success") counts.succeeded += 1;
    else if (c === "cancelled") counts.cancelled += 1;
    else if (c === "skipped") counts.skipped += 1;
    else if (FAILURE_CONCLUSIONS.has(c)) {
      counts.failed += 1;
      wf.failed += 1;
      if (c === "startup_failure") {
        counts.startupFailures += 1;
        wf.startupFailures += 1;
      }
    }

    const isRetried = (run.run_attempt ?? 1) > 1;
    if (isRetried) {
      counts.retried += 1;
      wf.retried += 1;
      const latestActive = (run.jobs ?? []).filter((j) => !SKIPPED_CONCLUSIONS.has((j.conclusion ?? "").toLowerCase()));
      const rerunWall = attemptWallSeconds(latestActive);
      if (rerunWall != null) rerunDurations.push(rerunWall);
    }

    if (conclusion && conclusion !== "all") {
      if (c !== conclusion.toLowerCase()) continue;
    } else if (SKIPPED_CONCLUSIONS.has(c)) {
      continue;
    }

    // For retried runs, measure initial attempt 1 so a fast rerun never hides a slow first attempt.
    if (isRetried && !Array.isArray(run.initialJobs)) {
      counts.retriedWithoutAttempt1 += 1;
      continue;
    }
    const sourceJobs = isRetried ? run.initialJobs : (run.jobs ?? []);
    const activeJobs = sourceJobs.filter((j) => !SKIPPED_CONCLUSIONS.has((j.conclusion ?? "").toLowerCase()));
    const summaries = activeJobs.map((j) => summarizeJob(j)).filter(Boolean);
    if (!summaries.length) continue;

    counts.analyzed += 1;
    const wall = attemptWallSeconds(activeJobs, run.created_at);
    if (wall != null) wf.wall.push(wall);

    for (const summary of summaries) {
      for (const label of summary.labels) {
        if (HOSTED_RUNNER_RE.test(label)) hostedLabels.add(label);
      }
      const key = multiWorkflow ? `${wfName} / ${summary.name}` : summary.name;
      const bucket = byJob.get(key) ?? { name: key, waiting: [], setup: [], running: [], total: [] };
      bucket.waiting.push(summary.waiting);
      bucket.setup.push(summary.setup);
      bucket.running.push(summary.running);
      bucket.total.push(summary.total);
      byJob.set(key, bucket);
    }
  }

  const workflows = [...byWorkflow.values()]
    .map((entry) => ({
      name: entry.name,
      samples: entry.wall.length,
      p50: percentile(entry.wall, 0.5),
      p95: percentile(entry.wall, 0.95),
      failed: entry.failed,
      startupFailures: entry.startupFailures,
      retried: entry.retried,
    }))
    .sort((a, b) => (b.p50 ?? -1) - (a.p50 ?? -1) || a.name.localeCompare(b.name));

  const jobs = [...byJob.values()]
    .map((entry) => {
      const waiting = { p50: percentile(entry.waiting, 0.5), p95: percentile(entry.waiting, 0.95) };
      const setup = { p50: percentile(entry.setup, 0.5), p95: percentile(entry.setup, 0.95) };
      const running = { p50: percentile(entry.running, 0.5), p95: percentile(entry.running, 0.95) };
      const total = { p50: percentile(entry.total, 0.5), p95: percentile(entry.total, 0.95) };
      const over = [];
      if (waiting.p50 > BUDGETS.waiting) over.push("waiting");
      if (setup.p50 > BUDGETS.setup) over.push("setup");
      if (running.p50 > BUDGETS.running) over.push("running");
      return { name: entry.name, samples: entry.total.length, waiting, setup, running, total, over };
    })
    .sort((a, b) => (b.total.p50 ?? 0) - (a.total.p50 ?? 0) || a.name.localeCompare(b.name));

  const worstBucket = (bucketName, budget) => {
    let worst = null;
    for (const job of jobs) {
      const stats = job[bucketName];
      if (!worst || stats.p50 > worst.p50 || (stats.p50 === worst.p50 && stats.p95 > worst.p95)) {
        worst = {
          bucket: bucketName,
          job: job.name,
          p50: stats.p50,
          p95: stats.p95,
          budget,
          excessP50: round1(stats.p50 - budget),
        };
      }
    }
    return worst;
  };

  const buckets = [
    worstBucket("waiting", BUDGETS.waiting),
    worstBucket("setup", BUDGETS.setup),
    worstBucket("running", BUDGETS.running),
  ]
    .filter(Boolean)
    .sort((a, b) => b.excessP50 - a.excessP50 || b.p50 - a.p50);

  return {
    repo,
    budgets: BUDGETS,
    counts,
    workflows,
    reruns: {
      count: rerunDurations.length,
      p50: percentile(rerunDurations, 0.5),
      p95: percentile(rerunDurations, 0.95),
    },
    biggestBucket: buckets[0] ?? null,
    buckets,
    jobs,
    signals: {
      githubHostedLabels: [...hostedLabels].sort(),
      retriedRuns: counts.retried,
      retriedWithoutAttempt1: counts.retriedWithoutAttempt1,
      startupFailures: counts.startupFailures,
      cancelledRuns: counts.cancelled,
    },
  };
}

function fmtSec(value) {
  if (value == null) return "-";
  return `${value.toFixed(1)}s`;
}

export function formatReport(report) {
  const lines = [];
  lines.push(report.repo ? `CI audit for ${report.repo}` : "CI audit");
  lines.push(
    `Runs: ${report.counts.analyzed} timed of ${report.counts.fetched} fetched ` +
      `(${report.counts.succeeded} passed, ${report.counts.failed} failed` +
      `${report.counts.startupFailures ? `, including ${report.counts.startupFailures} startup failures` : ""}, ` +
      `${report.counts.cancelled} cancelled, ${report.counts.skipped} skipped, ${report.counts.retried} retried).`,
  );

  if (report.biggestBucket) {
    const b = report.biggestBucket;
    const status = b.excessP50 > 0 ? `+${b.excessP50.toFixed(1)}s over ${b.budget}s budget` : `within ${b.budget}s budget`;
    lines.push(`Biggest bucket: ${b.bucket} on "${b.job}" (p50 ${fmtSec(b.p50)}, p95 ${fmtSec(b.p95)}, ${status}).`);
  }

  if (report.reruns.count > 0) {
    lines.push(`Reruns (reported separately): ${report.reruns.count} runs, p50 ${fmtSec(report.reruns.p50)}, p95 ${fmtSec(report.reruns.p95)}.`);
  }
  if (report.signals.retriedWithoutAttempt1 > 0) {
    lines.push(`Omitted ${report.signals.retriedWithoutAttempt1} retried runs without attempt 1 job data.`);
  }
  if (report.signals.githubHostedLabels.length) {
    lines.push(`GitHub-hosted runners seen: ${report.signals.githubHostedLabels.join(", ")}.`);
  }

  if (report.workflows.length) {
    lines.push("");
    lines.push("| Workflow | n | Wall p50 / p95 | Failed | Retried |");
    lines.push("| --- | ---: | ---: | ---: | ---: |");
    for (const wf of report.workflows) {
      lines.push(`| ${wf.name} | ${wf.samples} | ${fmtSec(wf.p50)} / ${fmtSec(wf.p95)} | ${wf.failed} | ${wf.retried} |`);
    }
  }

  if (report.jobs.length) {
    lines.push("");
    lines.push("| Job | n | Wait p50 / p95 | Setup p50 / p95 | Run p50 / p95 | Total p50 / p95 | Over job budget |");
    lines.push("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
    for (const job of report.jobs) {
      lines.push(
        `| ${job.name} | ${job.samples} | ` +
          `${fmtSec(job.waiting.p50)} / ${fmtSec(job.waiting.p95)} | ` +
          `${fmtSec(job.setup.p50)} / ${fmtSec(job.setup.p95)} | ` +
          `${fmtSec(job.running.p50)} / ${fmtSec(job.running.p95)} | ` +
          `${fmtSec(job.total.p50)} / ${fmtSec(job.total.p95)} | ` +
          `${job.over.length ? job.over.join(", ") : "ok"} |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

async function ghJson(args, runCmd = defaultRun) {
  const out = await runCmd("gh", args);
  return JSON.parse(out);
}

async function defaultRun(command, args) {
  const { stdout } = await execFileP(command, args, { maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}

async function mapPool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function fetchJobPages(endpoint, runCmd) {
  const jobs = [];
  for (let page = 1; ; page += 1) {
    const data = await ghJson(["api", `${endpoint}?per_page=100&page=${page}`], runCmd);
    const batch = data.jobs ?? [];
    jobs.push(...batch);
    if (batch.length < 100 || jobs.length >= (data.total_count ?? jobs.length)) break;
  }
  return jobs;
}

export async function fetchRuns({ repo, workflow, branch, event, limit = 150, concurrency = 8, runCmd = defaultRun }) {
  const resolvedRepo =
    repo || (await runCmd("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"])).trim();
  if (!REPO_RE.test(resolvedRepo)) {
    throw new Error(`expected owner/name for --repo, got ${JSON.stringify(resolvedRepo)}`);
  }
  const basePath = workflow
    ? `repos/${resolvedRepo}/actions/workflows/${encodeURIComponent(workflow)}/runs`
    : `repos/${resolvedRepo}/actions/runs`;

  const runs = [];
  const pagesNeeded = Math.ceil(limit / 100);
  for (let page = 1; page <= pagesNeeded && runs.length < limit; page += 1) {
    const params = new URLSearchParams({ per_page: "100", page: String(page), status: "completed" });
    if (branch) params.set("branch", branch);
    if (event) params.set("event", event);
    const data = await ghJson(["api", `${basePath}?${params.toString()}`], runCmd);
    const batch = data.workflow_runs ?? [];
    runs.push(...batch);
    if (batch.length < 100) break;
  }

  const trimmed = runs.slice(0, limit);
  const hydrated = await mapPool(trimmed, concurrency, async (run) => {
    const jobs = await fetchJobPages(`repos/${resolvedRepo}/actions/runs/${run.id}/jobs`, runCmd);
    if ((run.run_attempt ?? 1) > 1) {
      try {
        const initialJobs = await fetchJobPages(`repos/${resolvedRepo}/actions/runs/${run.id}/attempts/1/jobs`, runCmd);
        return { ...run, jobs, initialJobs };
      } catch {
        return { ...run, jobs };
      }
    }
    return { ...run, jobs };
  });

  return { repo: resolvedRepo, runs: hydrated };
}

async function main(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        repo: { type: "string" },
        workflow: { type: "string" },
        branch: { type: "string" },
        event: { type: "string" },
        conclusion: { type: "string" },
        limit: { type: "string", default: "150" },
        json: { type: "boolean", default: false },
        "save-raw": { type: "string" },
        "from-file": { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (error) {
    process.stderr.write(`audit-ci: ${error.message}\n${USAGE}\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit <= 0) {
    process.stderr.write(`audit-ci: --limit must be a positive integer, got ${JSON.stringify(values.limit)}\n`);
    return 2;
  }

  if (values.repo && !REPO_RE.test(values.repo)) {
    process.stderr.write(`audit-ci: --repo must be owner/name, got ${JSON.stringify(values.repo)}\n`);
    return 2;
  }

  try {
    let repo = values.repo ?? null;
    let runs;
    if (values["from-file"]) {
      const raw = JSON.parse(fs.readFileSync(values["from-file"], "utf8"));
      repo = repo ?? raw.repo ?? null;
      runs = Array.isArray(raw) ? raw : (raw.runs ?? []);
      runs = filterRuns(runs, { workflow: values.workflow, branch: values.branch, event: values.event }).slice(0, limit);
    } else {
      ({ repo, runs } = await fetchRuns({
        repo: values.repo,
        workflow: values.workflow,
        branch: values.branch,
        event: values.event,
        limit,
      }));
    }

    if (values["save-raw"]) {
      fs.writeFileSync(values["save-raw"], `${JSON.stringify({ repo, runs }, null, 2)}\n`);
    }

    const report = auditRuns(runs, { conclusion: values.conclusion ?? null, repo });
    process.stdout.write(values.json ? `${JSON.stringify(report, null, 2)}\n` : formatReport(report));
    return 0;
  } catch (error) {
    process.stderr.write(`audit-ci: ${error.message}\n`);
    return 1;
  }
}

const isEntrypoint =
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  process.exitCode = await main(process.argv.slice(2));
}
