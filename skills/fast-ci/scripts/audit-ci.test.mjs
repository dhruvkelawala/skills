import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { auditRuns, classifySteps, fetchRuns, formatReport, percentile, summarizeJob } from "./audit-ci.mjs";

const SCRIPT = fileURLToPath(new URL("./audit-ci.mjs", import.meta.url));

const iso = (seconds) => new Date(seconds * 1000).toISOString();

function makeJob({ name, created, started, completed, steps = [], labels = ["ubuntu-latest"], conclusion = "success" }) {
  return {
    name,
    conclusion,
    created_at: iso(created),
    started_at: iso(started),
    completed_at: iso(completed),
    labels,
    steps: steps.map(([stepName, start, end]) => ({
      name: stepName,
      started_at: iso(start),
      completed_at: iso(end),
    })),
  };
}

test("percentile interpolates p50 and p95 accurately across sorted and unsorted samples", () => {
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([42], 0.95), 42);
  assert.equal(percentile([30, 10, 40, 20], 0.5), 25);
  assert.equal(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 0.95), 95.5);
});

test("classifySteps separates leading setup and post overhead from running checks, including combined names", () => {
  const steps = classifySteps([
    { name: "Set up job", started_at: iso(10), completed_at: iso(13) },
    { name: "Checkout", started_at: iso(13), completed_at: iso(16) },
    { name: "Setup Bun", started_at: iso(16), completed_at: iso(18) },
    { name: "Setup test database", started_at: iso(18), completed_at: iso(22) },
    { name: "Run tests", started_at: iso(22), completed_at: iso(60) },
    { name: "Install artifacts report", started_at: iso(60), completed_at: iso(63) },
    { name: "Post Checkout", started_at: iso(63), completed_at: iso(65) },
    { name: "Complete job", started_at: iso(65), completed_at: iso(66) },
  ]);

  assert.deepEqual(
    steps.map((s) => [s.name, s.bucket, s.duration]),
    [
      ["Set up job", "setup", 3],
      ["Checkout", "setup", 3],
      ["Setup Bun", "setup", 2],
      ["Setup test database", "setup", 4],
      ["Run tests", "running", 38],
      ["Install artifacts report", "running", 3],
      ["Post Checkout", "setup", 2],
      ["Complete job", "setup", 1],
    ],
  );

  // A step that installs and runs tests in one command counts as running, not setup.
  const combined = classifySteps([{ name: "Install and test", started_at: iso(0), completed_at: iso(25) }]);
  assert.equal(combined[0].bucket, "running");
});

test("summarizeJob keeps waiting + setup + running equal to total job time", () => {
  const job = makeJob({
    name: "test",
    created: 0,
    started: 12,
    completed: 92,
    steps: [
      ["Set up job", 12, 15],
      ["actions/checkout@v4", 15, 22],
      ["bun install", 22, 35],
      ["bun test", 35, 89],
      ["Post actions/checkout@v4", 89, 91],
      ["Complete job", 91, 92],
    ],
  });

  const s = summarizeJob(job);
  assert.equal(s.waiting, 12);
  assert.equal(s.setup, 26);
  assert.equal(s.running, 54);
  assert.equal(s.total, 92);
  assert.equal(s.waiting + s.setup + s.running, s.total);
});

test("auditRuns splits jobs into waiting/setup/running, reports workflows separately, and preserves attempt 1 on reruns", () => {
  const runs = [
    {
      id: 1,
      name: "CI",
      conclusion: "success",
      run_attempt: 1,
      created_at: iso(1000),
      jobs: [
        makeJob({
          name: "test",
          created: 1000,
          started: 1010,
          completed: 1080,
          steps: [
            ["Checkout", 1010, 1020],
            ["bun install", 1020, 1030],
            ["bun test", 1030, 1080],
          ],
        }),
      ],
    },
    // Attempt 1 failed after 300s; rerun passed in 20s. Initial timings must use attempt 1 and report rerun separately.
    {
      id: 2,
      name: "CI",
      conclusion: "success",
      run_attempt: 2,
      created_at: iso(2000),
      initialJobs: [
        makeJob({
          name: "test",
          created: 2000,
          started: 2020,
          completed: 2300,
          conclusion: "failure",
          steps: [
            ["Checkout", 2020, 2035],
            ["bun install", 2035, 2050],
            ["bun test", 2050, 2300],
          ],
        }),
      ],
      jobs: [makeJob({ name: "test", created: 5600, started: 5602, completed: 5620, conclusion: "success" })],
    },
    // Retried run missing attempt 1 data is counted as omitted rather than substituting the fast rerun.
    {
      id: 3,
      name: "CI",
      conclusion: "success",
      run_attempt: 2,
      created_at: iso(6000),
      jobs: [makeJob({ name: "test", created: 7000, started: 7001, completed: 7015, conclusion: "success" })],
    },
    // Startup failure with zero jobs counts as failed.
    {
      id: 4,
      name: "Lint",
      conclusion: "startup_failure",
      run_attempt: 1,
      created_at: iso(8000),
      jobs: [],
    },
    // Cancelled run is excluded from timings and counted in signals.
    {
      id: 5,
      name: "Lint",
      conclusion: "cancelled",
      run_attempt: 1,
      created_at: iso(9000),
      jobs: [makeJob({ name: "lint", created: 9000, started: 9001, completed: 9005, conclusion: "cancelled" })],
    },
  ];

  const report = auditRuns(runs, { repo: "acme/web" });
  assert.equal(report.counts.fetched, 5);
  assert.equal(report.counts.analyzed, 2);
  assert.equal(report.counts.failed, 1);
  assert.equal(report.counts.startupFailures, 1);
  assert.equal(report.counts.cancelled, 1);
  assert.equal(report.counts.retried, 2);
  assert.equal(report.counts.retriedWithoutAttempt1, 1);

  // CI workflow wall times from attempt 1: [80s, 300s] -> p50 190s, p95 289s.
  const ciWf = report.workflows.find((w) => w.name === "CI");
  assert.equal(ciWf.p50, 190);
  assert.equal(ciWf.p95, 289);

  // Reruns reported separately: [20s, 15s] -> p50 17.5s.
  assert.equal(report.reruns.count, 2);
  assert.equal(report.reruns.p50, 17.5);

  // test job: wait [10, 20] -> 15, setup [20, 30] -> 25, run [50, 250] -> 150 -> biggest bucket is running.
  assert.equal(report.biggestBucket.bucket, "running");
  assert.equal(report.biggestBucket.job, "CI / test");
  assert.equal(report.biggestBucket.p50, 150);
  assert.equal(report.biggestBucket.excessP50, 115);
  assert.deepEqual(report.signals.githubHostedLabels, ["ubuntu-latest"]);

  const text = formatReport(report);
  assert.match(text, /CI audit for acme\/web/);
  assert.match(text, /Biggest bucket: running on "CI \/ test"/);
  assert.match(text, /including 1 startup failures/);
  assert.match(text, /Omitted 1 retried runs without attempt 1 job data/);
});

test("fetchRuns paginates runs, fetches attempt 1 jobs for retried runs, and uses REST only", async () => {
  const calls = [];
  const runCmd = async (cmd, args) => {
    calls.push([cmd, ...args]);
    const endpoint = args[1];
    if (endpoint.includes("/actions/workflows/ci.yml/runs") && endpoint.includes("page=1")) {
      return JSON.stringify({
        workflow_runs: Array.from({ length: 100 }, (_, i) => ({
          id: i + 1,
          name: "CI",
          conclusion: "success",
          run_attempt: i === 0 ? 2 : 1,
          created_at: iso(0),
        })),
      });
    }
    if (endpoint.includes("/actions/workflows/ci.yml/runs") && endpoint.includes("page=2")) {
      return JSON.stringify({
        workflow_runs: Array.from({ length: 50 }, (_, i) => ({
          id: i + 101,
          name: "CI",
          conclusion: "success",
          run_attempt: 1,
          created_at: iso(0),
        })),
      });
    }
    if (endpoint.includes("/runs/1/attempts/1/jobs?")) {
      return JSON.stringify({
        total_count: 1,
        jobs: [makeJob({ name: "check", created: 0, started: 2, completed: 300, conclusion: "failure" })],
      });
    }
    if (endpoint.includes("/jobs?")) {
      return JSON.stringify({
        total_count: 1,
        jobs: [makeJob({ name: "check", created: 0, started: 2, completed: 12 })],
      });
    }
    throw new Error(`unexpected call: ${cmd} ${args.join(" ")}`);
  };

  const { repo, runs } = await fetchRuns({ repo: "acme/web", workflow: "ci.yml", limit: 120, concurrency: 4, runCmd });
  assert.equal(repo, "acme/web");
  assert.equal(runs.length, 120);
  assert.equal(runs[0].initialJobs[0].conclusion, "failure");
  assert.ok(calls.every(([, sub]) => sub === "api"));
});

test("CLI flushes large piped JSON reports completely, round-trips --save-raw, and validates flags", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audit-ci-"));
  const fixture = path.join(tmp, "runs.json");
  // Build enough unique matrix jobs so the JSON report exceeds the POSIX 64 KiB pipe buffer.
  const manyJobs = Array.from({ length: 400 }, (_, i) =>
    makeJob({
      name: `test-matrix-shard-${String(i).padStart(3, "0")}-with-descriptive-label`,
      created: 0,
      started: 3,
      completed: 20 + (i % 10),
      labels: ["blacksmith-4vcpu-ubuntu-2404"],
    }),
  );
  fs.writeFileSync(
    fixture,
    JSON.stringify({
      repo: "acme/web",
      runs: [{ id: 1, name: "CI", conclusion: "success", run_attempt: 1, created_at: iso(0), jobs: manyJobs }],
    }),
  );

  try {
    const saved = path.join(tmp, "saved.json");
    const out = execFileSync(process.execPath, [SCRIPT, "--from-file", fixture, "--save-raw", saved, "--json"], {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
    assert.ok(out.length > 65536, `expected > 64 KiB piped output, got ${out.length}`);
    const parsed = JSON.parse(out);
    assert.equal(parsed.repo, "acme/web");
    assert.equal(parsed.jobs.length, 400);
    assert.equal(parsed.workflows[0].p50, 29);
    assert.deepEqual(parsed.signals.githubHostedLabels, []);

    const replay = JSON.parse(
      execFileSync(process.execPath, [SCRIPT, "--from-file", saved, "--json"], {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      }),
    );
    assert.deepEqual(replay, parsed);

    // Offline re-slicing applies --event, --branch and --workflow before --limit.
    const multiFixture = path.join(tmp, "multi.json");
    fs.writeFileSync(
      multiFixture,
      JSON.stringify({
        repo: "acme/web",
        runs: [
          {
            id: 1,
            name: "Nightly",
            workflow_id: 10,
            path: ".github/workflows/nightly.yml",
            event: "schedule",
            head_branch: "main",
            conclusion: "success",
            run_attempt: 1,
            created_at: iso(0),
            jobs: [makeJob({ name: "full", created: 0, started: 1, completed: 1000 })],
          },
          {
            id: 2,
            name: "CI",
            workflow_id: 20,
            path: ".github/workflows/ci.yml@main",
            event: "pull_request",
            head_branch: "feat/fast",
            conclusion: "success",
            run_attempt: 1,
            created_at: iso(0),
            jobs: [makeJob({ name: "test", created: 0, started: 1, completed: 10 })],
          },
        ],
      }),
    );
    const sliced = JSON.parse(
      execFileSync(
        process.execPath,
        [SCRIPT, "--from-file", multiFixture, "--event", "pull_request", "--branch", "feat/fast", "--workflow", "ci.yml", "--limit", "1", "--json"],
        { encoding: "utf8" },
      ),
    );
    assert.equal(sliced.counts.fetched, 1);
    assert.equal(sliced.workflows[0].name, "CI");
    assert.equal(sliced.workflows[0].p50, 10);

    assert.throws(
      () => execFileSync(process.execPath, [SCRIPT, "--limit", "0"], { stdio: "pipe" }),
      (err) => err.status === 2,
    );
    assert.throws(
      () => execFileSync(process.execPath, [SCRIPT, "--repo", "not-a-repo"], { stdio: "pipe" }),
      (err) => err.status === 2,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
