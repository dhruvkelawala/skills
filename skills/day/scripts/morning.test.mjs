import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const morningPath = fileURLToPath(new URL("./morning.mjs", import.meta.url));
const fakeGhPath = fileURLToPath(new URL("../evals/fake-gh.mjs", import.meta.url));

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * DAY).toISOString().replace(/\.\d+Z$/, "Z");
const hoursAfter = (iso, hours) => new Date(Date.parse(iso) + hours * 60 * 60 * 1000).toISOString().replace(/\.\d+Z$/, "Z");

// Runs the morning script against a GitHub world served by the fake gh on PATH, with HOME holding the
// issue-to-pr run records this machine has and the report's repos.txt. With `at`, the script's clock reads that
// moment, in UTC.
function run(t, world, { runRecords = [], mainRunRecords = [], repos, at, args = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "day-morning-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "world.json"), JSON.stringify(world));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "gh"), `#!/bin/sh\nexec "${process.execPath}" "${fakeGhPath}" "$@"\n`);
  chmodSync(join(dir, "bin", "gh"), 0o755);
  for (const record of runRecords) {
    mkdirSync(join(dir, "home", ".agent", "issue-to-pr", record.split("/")[0]), { recursive: true });
    writeFileSync(join(dir, "home", ".agent", "issue-to-pr", `${record}.md`), "stage: implemented\n");
  }
  for (const record of mainRunRecords) {
    mkdirSync(join(dir, "home", ".agent", "issue-to-main", record), { recursive: true });
    writeFileSync(join(dir, "home", ".agent", "issue-to-main", record, "record.md"), "stage: watching\n");
  }
  if (repos !== undefined) {
    mkdirSync(join(dir, "home", ".agent", "day"), { recursive: true });
    writeFileSync(join(dir, "home", ".agent", "day", "repos.txt"), repos);
  }
  const clock = [];
  if (at) {
    writeFileSync(join(dir, "clock.mjs"), `const Real = Date;
globalThis.Date = class extends Real {
  constructor(...a) { super(...(a.length ? a : [${Date.parse(at)}])); }
  static now() { return ${Date.parse(at)}; }
};
`);
    clock.push("--import", join(dir, "clock.mjs"));
  }
  const env = { ...process.env, HOME: join(dir, "home"), PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_GH_WORLD: join(dir, "world.json"), TZ: "UTC" };
  return spawnSync(process.execPath, [...clock, morningPath, ...args], { encoding: "utf8", env });
}

function morning(t, world, options) {
  const result = run(t, world, options);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

const issue = (number, fields) => ({ number, title: `issue ${number}`, author: "maker", state: "open", labels: [], body: "", createdAt: daysAgo(30), ...fields });
const ready = (number, fields) => issue(number, { labels: ["ready-for-agent"], ...fields });
const pull = (number, fields) => ({ number, title: `pr ${number}`, author: "maker", state: "open", createdAt: daysAgo(30), updatedAt: daysAgo(1), ...fields });

test("builds to start are ready, unblocked, unstarted issues in your repos or involving you, ranked by what they unblock, the repo pushed to last, then oldest", (t) => {
  const [d2, d5, d10, d30] = [daysAgo(2), daysAgo(5), daysAgo(10), daysAgo(30)];
  const { builds } = morning(t, {
    me: "maker",
    repos: {
      "maker/app": {
        pushedAt: daysAgo(3),
        issues: [
          ready(1, { createdAt: d10 }),
          ready(2, { createdAt: d2, blocking: 2 }),
          ready(3, { blockedBy: 1 }),
          ready(4),
          ready(5),
          ready(15),
          ready(6, { state: "closed" }),
          issue(7),
          ready(8, { author: "outsider", createdAt: d30 }),
        ],
        pulls: [pull(50, { body: "Adds the thing. Closes #4." }), pull(51, { body: "Fixes #12, which looks like #1 but isn't." })],
      },
      "team/svc": {
        pushedAt: daysAgo(1),
        issues: [ready(40, { author: "teammate", involves: ["maker"], createdAt: d5 }), ready(41, { author: "teammate" })],
      },
      "maker/old": { archived: true, issues: [ready(9)] },
    },
  }, { runRecords: ["app/5"], mainRunRecords: ["app/15"] });
  assert.deepEqual(builds, [
    { repo: "maker/app", number: 2, url: "https://github.com/maker/app/issues/2", title: "issue 2", blocking: 2, createdAt: d2 },
    { repo: "team/svc", number: 40, url: "https://github.com/team/svc/issues/40", title: "issue 40", blocking: 0, createdAt: d5 },
    { repo: "maker/app", number: 8, url: "https://github.com/maker/app/issues/8", title: "issue 8", blocking: 0, createdAt: d30 },
    { repo: "maker/app", number: 1, url: "https://github.com/maker/app/issues/1", title: "issue 1", blocking: 0, createdAt: d10 },
  ]);
});

test("almost ready lists open unlabelled issues with ticket's What's missing section, and its gaps", (t) => {
  const missing = "## What to build\n\nOnboarding drop-off.\n\n## What's missing\n- which screen loses people\r\n- no metric to check a fix against\n\n## In scope\n\nsrc/onboarding/\n";
  const { almostReady } = morning(t, {
    me: "maker",
    repos: {
      "maker/app": {
        issues: [
          issue(10, { body: missing, updatedAt: daysAgo(2) }),
          issue(11, { body: "A test is missing for the empty case.", updatedAt: daysAgo(2) }),
          ready(12, { body: missing, updatedAt: daysAgo(2) }),
          issue(13, { body: missing, state: "closed", updatedAt: daysAgo(2) }),
        ],
      },
      "maker/old": { archived: true, issues: [issue(14, { body: missing, updatedAt: daysAgo(2) })] },
    },
  });
  assert.deepEqual(almostReady, [
    { repo: "maker/app", number: 10, url: "https://github.com/maker/app/issues/10", title: "issue 10", missing: ["which screen loses people", "no metric to check a fix against"] },
  ]);
});

test("going stale lists your open PRs with no update for 14 days, the one that went quiet last first", (t) => {
  const [d15, d20] = [daysAgo(15), daysAgo(20.5)];
  const { stale } = morning(t, {
    me: "maker",
    repos: {
      "maker/app": {
        pulls: [
          pull(20, { updatedAt: d15, draft: true }),
          pull(21, { updatedAt: d20 }),
          pull(22, { updatedAt: daysAgo(13) }),
          pull(23, { updatedAt: daysAgo(30), author: "teammate" }),
          pull(24, { updatedAt: daysAgo(30), state: "merged", mergedAt: daysAgo(30) }),
        ],
      },
      "maker/old": { archived: true, pulls: [pull(25, { updatedAt: daysAgo(40) })] },
    },
  });
  assert.deepEqual(stale, [
    { repo: "maker/app", number: 20, url: "https://github.com/maker/app/pull/20", title: "pr 20", draft: true, updatedAt: d15, quietDays: 15 },
    { repo: "maker/app", number: 21, url: "https://github.com/maker/app/pull/21", title: "pr 21", draft: false, updatedAt: d20, quietDays: 20 },
  ]);
});

test("your open PRs are the ones updated in the last 14 days, updated last first, with their newest checks, review and conflicts, unknown while GitHub works them out", (t) => {
  const [h2, d1, d3, d5, d7, d9, d11] = [daysAgo(2 / 24), daysAgo(1), daysAgo(3), daysAgo(5), daysAgo(7), daysAgo(9), daysAgo(11)];
  const ci = (conclusion) => ({ name: `ci-${conclusion}`, status: "completed", conclusion });
  const { active } = morning(t, {
    me: "maker",
    repos: {
      "maker/app": {
        pulls: [
          pull(60, {
            updatedAt: d1, conflicts: true,
            checks: [ci("success"), { name: "lint", status: "in_progress" }, ci("failure")],
            reviews: [
              { author: "alice", at: d3, state: "CHANGES_REQUESTED", body: "Split this." },
              { author: "dave", at: d3, state: "APPROVED", body: "" },
              { author: "alice", at: d1, state: "COMMENTED", body: "Thanks." },
            ],
          }),
          pull(61, {
            updatedAt: h2,
            checks: [ci("success"), { name: "e2e", status: "queued" }],
            reviews: [{ author: "bob", at: d3, state: "CHANGES_REQUESTED", body: "" }, { author: "bob", at: d1, state: "APPROVED", body: "" }],
          }),
          pull(62, { updatedAt: d3, draft: true, reviewers: ["carol"] }),
          pull(63, {
            updatedAt: d5,
            checks: [{ name: "review", status: "completed", conclusion: "cancelled" }, ci("success"), ci("skipped"), ci("neutral"), { name: "review", status: "completed", conclusion: "success" }],
            statuses: [{ context: "deploy", state: "success" }],
          }),
          pull(64, { updatedAt: d9, checks: [ci("success")], statuses: [{ context: "deploy", state: "error" }] }),
          pull(67, { updatedAt: d7, conflicts: true, computing: true }),
          pull(68, { updatedAt: d11, conflicts: null }),
          pull(65, { updatedAt: daysAgo(15) }),
          pull(66, { updatedAt: d1, author: "teammate" }),
        ],
      },
    },
  });
  const line = (number, updatedAt, standing, draft = false) => ({ repo: "maker/app", number, url: `https://github.com/maker/app/pull/${number}`, title: `pr ${number}`, draft, updatedAt, ...standing });
  assert.deepEqual(active, [
    line(61, h2, { checks: "pending", review: "approved", conflicts: false }),
    line(60, d1, { checks: "failing", review: "changes requested", conflicts: true }),
    line(62, d3, { checks: "none", review: "requested", conflicts: false }, true),
    line(63, d5, { checks: "passing", review: "none", conflicts: false }),
    line(67, d7, { checks: "none", review: "none", conflicts: true }),
    line(64, d9, { checks: "failing", review: "none", conflicts: false }),
    line(68, d11, { checks: "none", review: "none", conflicts: null }),
  ]);
});

test("auto-discovery tracks 14-day active repos and applies repos.txt drops, pins, and trunk tags across every list and --repos", (t) => {
  const missing = "## What's missing\n- which screen loses people\n";
  const merged = daysAgo(2);
  const activeRepo = (name) => ({
    pushedAt: daysAgo(1),
    issues: [ready(1, { updatedAt: daysAgo(2) }), issue(2, { body: missing, updatedAt: daysAgo(2) })],
    pulls: [
      pull(3, { updatedAt: daysAgo(1) }),
      pull(4, { updatedAt: daysAgo(20) }),
      pull(5, { state: "merged", mergedAt: merged, updatedAt: hoursAfter(merged, 1), comments: [{ author: "alice", at: hoursAfter(merged, 1), body: `${name} breaks.` }] }),
    ],
  });
  const dormantRepo = () => ({
    pushedAt: daysAgo(30),
    issues: [ready(1, { createdAt: daysAgo(30), updatedAt: daysAgo(30) })],
    pulls: [pull(4, { createdAt: daysAgo(30), updatedAt: daysAgo(25) })],
  });
  const world = {
    me: "maker",
    repos: {
      "maker/app": activeRepo("app"),
      "maker/dropped": activeRepo("dropped"),
      "maker/dormant": dormantRepo(),
      "maker/pinned-trunk": dormantRepo(),
      "team/review-only": {
        pushedAt: daysAgo(1),
        pulls: [pull(9, { author: "teammate", requested: true, createdAt: daysAgo(20), updatedAt: daysAgo(20) })],
      },
    },
  };
  const reposTxt = "# overrides\n-Maker/Dropped\nmaker/pinned-trunk trunk   # direct pushes\n";
  const report = morning(t, world, { repos: reposTxt });
  assert.deepEqual(report.repos, {
    tracked: ["maker/app", "maker/pinned-trunk", "team/review-only"],
    discovered: ["maker/app", "maker/dropped", "team/review-only"],
    pinned: ["maker/pinned-trunk"],
    dropped: ["Maker/Dropped"],
    weekendSkipped: [],
    trunk: ["maker/pinned-trunk"],
  });
  assert.deepEqual(morning(t, world, { repos: reposTxt, args: ["--repos"] }), report.repos);
  assert.deepEqual(report.builds.map((i) => i.repo).sort(), ["maker/app", "maker/pinned-trunk"]);
  assert.deepEqual(report.almostReady.map((i) => i.repo), ["maker/app"]);
  assert.deepEqual(report.active.map((i) => i.repo), ["maker/app"]);
  assert.deepEqual(report.stale.map((i) => i.repo).sort(), ["maker/app", "maker/pinned-trunk"]);
  assert.deepEqual(report.lateComments.map((i) => i.repo), ["maker/app"]);
});

// The report filters pr-review's queue by --repos, so an active weekdays repo must be excluded on Sat/Sun everywhere.
test("a repository marked weekdays counts Monday to Friday and is excluded on Saturday and Sunday even when active", (t) => {
  const world = {
    me: "maker",
    repos: {
      "maker/work": { pushedAt: daysAgo(1), issues: [ready(1, { updatedAt: daysAgo(1) })], pulls: [pull(10, { updatedAt: daysAgo(1) })] },
      "maker/side": { pushedAt: daysAgo(1), issues: [ready(2, { updatedAt: daysAgo(1) })], pulls: [pull(11, { updatedAt: daysAgo(1) })] },
    },
  };
  const repos = "maker/work weekdays trunk\nmaker/side\n";
  for (const [at, kept, skipped, trunk] of [
    ["2026-10-30T23:30:00Z", ["maker/side", "maker/work"], [], ["maker/work"]],
    ["2026-10-31T10:00:00Z", ["maker/side"], ["maker/work"], []],
    ["2026-11-01T23:30:00Z", ["maker/side"], ["maker/work"], []],
    ["2026-11-02T00:30:00Z", ["maker/side", "maker/work"], [], ["maker/work"]],
  ]) {
    const out = morning(t, world, { repos, at });
    assert.deepEqual(out.builds.map((b) => b.repo).sort(), kept, `builds at ${at}`);
    const meta = morning(t, world, { repos, at, args: ["--repos"] });
    assert.deepEqual([...meta.tracked].sort(), kept, `--repos tracked at ${at}`);
    assert.deepEqual(meta.weekendSkipped, skipped, `--repos weekendSkipped at ${at}`);
    assert.deepEqual(meta.trunk, trunk, `--repos trunk at ${at}`);
  }
  const noFile = morning(t, world, { args: ["--repos"] });
  assert.deepEqual([...noFile.tracked].sort(), ["maker/side", "maker/work"], "--repos discovers active repos with no repos.txt");
});

test("malformed or conflicting repos.txt lines exit 2 and name the offending line", (t) => {
  for (const [name, bad, expected] of [
    ["unknown flag", "maker/app weekday\n", "maker/app weekday"],
    ["flag on drop line", "-maker/app weekdays\n", "-maker/app weekdays"],
    ["duplicate flag", "maker/app trunk trunk\n", "maker/app trunk trunk"],
    ["conflicting drop and pin", "maker/app\n-Maker/App\n", "-Maker/App"],
    ["invalid slug", "just-a-name\n", "just-a-name"],
  ]) {
    const result = run(t, { me: "maker", repos: {} }, { repos: bad });
    assert.equal(result.status, 2, `${name}: ${result.stdout}`);
    assert.equal(result.stdout, "", name);
    assert.match(result.stderr, /^morning: .*repos\.txt:/m, name);
    assert.ok(result.stderr.includes(`"${expected}"`), `${name}: stderr did not name "${expected}": ${result.stderr}`);
  }
});

test("late comments are what people and review bots wrote on your PRs after they merged in the last 7 days, newest first", (t) => {
  const merged30 = daysAgo(3);
  const merged31 = daysAgo(2);
  const { lateComments } = morning(t, {
    me: "maker",
    repos: {
      "maker/app": {
        pulls: [
          pull(30, {
            state: "merged", mergedAt: merged30, updatedAt: hoursAfter(merged30, 5),
            comments: [
              { author: "alice", at: hoursAfter(merged30, -1), body: "Looks good." },
              { author: "alice", at: hoursAfter(merged30, 4), body: "This breaks   the empty\ncase on main." },
              { author: "maker", at: hoursAfter(merged30, 5), body: "On it." },
              { author: "deploy-bot[bot]", at: hoursAfter(merged30, 4.5), body: "Deployed to staging." },
            ],
          }),
          pull(31, {
            state: "merged", mergedAt: merged31, updatedAt: hoursAfter(merged31, 2),
            reviewComments: [{ author: "review-bot[bot]", at: hoursAfter(merged31, 1), body: "P1: the retry never stops." }],
            reviews: [
              { author: "carol", at: hoursAfter(merged31, 2), state: "COMMENTED", body: "Please add a test." },
              { author: "carol", at: hoursAfter(merged31, 2), state: "COMMENTED", body: "" },
            ],
          }),
          pull(32, { state: "merged", mergedAt: daysAgo(10), updatedAt: daysAgo(1), comments: [{ author: "alice", at: daysAgo(1), body: "Old one." }] }),
          pull(33, { state: "merged", mergedAt: daysAgo(1), updatedAt: hoursAfter(daysAgo(1), 0.001) }),
          pull(34, { author: "teammate", state: "merged", mergedAt: daysAgo(1), updatedAt: daysAgo(0.5), comments: [{ author: "alice", at: daysAgo(0.5), body: "Not yours." }] }),
        ],
      },
    },
  });
  assert.deepEqual(lateComments, [
    {
      repo: "maker/app", number: 31, url: "https://github.com/maker/app/pull/31", title: "pr 31", mergedAt: merged31,
      comments: [
        { author: "review-bot[bot]", at: hoursAfter(merged31, 1), url: "https://github.com/maker/app/pull/31#comment-1", body: "P1: the retry never stops." },
        { author: "carol", at: hoursAfter(merged31, 2), url: "https://github.com/maker/app/pull/31#review-1", body: "Please add a test." },
      ],
    },
    {
      repo: "maker/app", number: 30, url: "https://github.com/maker/app/pull/30", title: "pr 30", mergedAt: merged30,
      comments: [{ author: "alice", at: hoursAfter(merged30, 4), url: "https://github.com/maker/app/pull/30#comment-2", body: "This breaks the empty case on main." }],
    },
  ]);
});

// One failed section must report null plus errors.<section> instead of hiding readable sections or looking empty.
test("a failed section reports null with errors.<section> while keeping readable sections", (t) => {
  const missing = "## What's missing\n- which screen loses people\n";
  const result = run(t, {
    me: "maker",
    repos: {
      "maker/app": {
        pushedAt: daysAgo(1),
        issues: [issue(10, { body: missing, updatedAt: daysAgo(1) })],
        pulls: [pull(20, { updatedAt: daysAgo(1) })],
      },
      "maker/gone": {
        gone: true,
        issues: [ready(1, { updatedAt: daysAgo(1) })],
      },
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.equal(out.builds, null);
  assert.match(out.errors.builds, /HTTP 404/);
  assert.deepEqual(out.almostReady.map((i) => i.number), [10]);
  assert.deepEqual(out.active.map((p) => p.number), [20]);
  assert.deepEqual(out.stale, []);
  assert.deepEqual(out.lateComments, []);
  assert.equal(out.errors.almostReady, undefined);
});

test("when every section fails or GitHub cannot be read, morning.mjs exits 2 with a single-line error and prints no lists", (t) => {
  for (const [name, scriptBody, pattern] of [
    ["auth failure", "echo 'gh: connection refused' >&2\nexit 1", /connection refused/],
    [
      "all sections fail after discovery",
      'case "$*" in\n' +
        '  "api user --jq .login") echo "maker"; exit 0;;\n' +
        '  *"updated%3A%3E%3D"*|*"review-requested%3A"*) echo \'[{"items":[]}]\'; exit 0;;\n' +
        '  *) printf "gh: secondary rate limit\\nretry later\\n" >&2; exit 1;;\n' +
        "esac",
      /secondary rate limit/,
    ],
  ]) {
    const dir = mkdtempSync(join(tmpdir(), "day-morning-fail-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "bin"));
    writeFileSync(join(dir, "bin", "gh"), `#!/bin/sh\n${scriptBody}\n`);
    chmodSync(join(dir, "bin", "gh"), 0o755);
    const env = { ...process.env, HOME: join(dir, "home"), PATH: `${join(dir, "bin")}:${process.env.PATH}` };
    const result = spawnSync(process.execPath, [morningPath], { encoding: "utf8", env });
    assert.equal(result.status, 2, `${name}: ${result.stdout}`);
    assert.equal(result.stdout, "", name);
    assert.match(result.stderr, pattern, name);
    assert.equal(result.stderr.trim().split("\n").length, 1, `${name}: stderr was multi-line: ${result.stderr}`);
  }
});
