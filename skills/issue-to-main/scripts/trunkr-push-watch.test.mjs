import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ancestry, inspect, watch } from "./trunkr-push-watch.mjs";

// The branch is one line of commits, oldest first: c(0) is where Trunkr was enrolled, c(9) is the tip.
const c = (n) => String(n).padStart(40, "a");
const TIP = 9;
const isAncestor = async (a, b) => Number(a.slice(-1)) <= Number(b.slice(-1));
const app = { __typename: "Bot", login: "trunkr-review" };

const marker = (record) => `<!-- trunkr:state ${JSON.stringify({ version: 1, ...record }).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e")} -->`;
const checkpoint = (head, state = {}, more = {}) =>
  ({ kind: "checkpoint", outcome: "complete", base: c(0), head: c(head), enrollment: c(0), policy: c(0), plan: null, state: { findings: [], gaps: [], ...state }, ...more });
const finding = (key, introduced, more = {}) =>
  ({ key, path: "a.js", severity: "high", category: "correctness", tier: "fix", title: `Finding ${key}`, status: "open", introduced, ...more });
const issueOf = (body, more = {}) => ({ url: "https://github.test/issues/1", body, author: app, editor: app, lastEditedAt: "2026-01-01T00:00:00Z", ...more });
const ciRun = (more = {}) => ({ name: "CI", path: ".github/workflows/ci.yml", run_number: 1, check_suite_id: 1, status: "completed", conclusion: "success", ...more });
const ciCheck = (conclusion, more = {}) => ({ name: "Check", status: conclusion ? "completed" : "in_progress", conclusion, check_suite: { id: 1 }, app: { slug: "github-actions" }, ...more });

// Answers the requests the watcher makes. `marks` are the trunkr check runs on each commit.
function github({ runs = [ciRun()], checks = [ciCheck("success")], statuses = [], issue = null, marks = {}, comments = {} } = {}) {
  return {
    async get(path) {
      if (path.includes("/actions/runs?")) return { total_count: runs.length, workflow_runs: runs };
      if (path.includes("/status?")) return { statuses };
      const comment = /\/issues\/comments\/(\d+)$/.exec(path);
      if (comment) {
        if (comments[comment[1]]) return { body: comments[comment[1]] };
        throw Object.assign(new Error("HTTP 404"), { status: 404 });
      }
      const [, sha] = /\/commits\/(\w+)\/check-runs/.exec(path);
      const found = path.includes("check_name=trunkr") ? marks[sha] ?? [] : checks;
      return { total_count: found.length, check_runs: found };
    },
    async graphql() {
      const nodes = Array.from({ length: TIP + 1 }, (_, i) => c(TIP - i)).map((oid) => ({
        oid,
        checkSuites: { nodes: [{ checkRuns: { nodes: (marks[oid] ?? []).map((m) => ({ externalId: m.external_id, title: m.output.title, startedAt: m.started_at })) } }] },
      }));
      return { repository: { issues: { nodes: issue ? [issue] : [] }, object: { history: { nodes } } } };
    },
  };
}
const mark = (external_id, text, more = {}) => ({ external_id, started_at: "2026-01-01T00:00:00Z", app: { slug: "trunkr-review" }, output: { title: "trunkr", text }, ...more });
const checkpointMark = (record, more) => mark(`trunkr:v1:checkpoint:${record.head}:${record.outcome}`, marker(record), more);

const look = (world, options = {}) => inspect({ repo: "o/r", shas: [c(5)], checks: ["Check"], rejected: [], app: "trunkr-review", ...options }, github(world), isAncestor);
const mirrored = (...args) => ({ issue: issueOf(`Findings\n\n${marker(checkpoint(...args))}`) });
const keys = (findings) => findings.map(({ key }) => key);

test("a cursor that coalesced later pushes still clears our commit, and one behind it does not", async () => {
  assert.equal((await look(mirrored(8))).status, "clean");
  const behind = await look(mirrored(4));
  assert.equal(behind.status, "pending");
  assert.equal(behind.trunkr.cursor, c(4));
});

test("only findings from our commits count, by blamed commit or by reviewed range", async () => {
  const result = await look(mirrored(8, { findings: [
    finding("old", c(2)),
    finding("later", c(7)),
    finding("ours", c(5)),
    finding("range-over", null, { range: { base: c(4), head: c(6) } }),
    finding("range-before", null, { range: { base: c(1), head: c(4) } }),
    finding("range-after", null, { range: { base: c(5), head: c(8) } }),
  ] }));
  assert.equal(result.status, "findings-open");
  assert.deepEqual(keys(result.trunkr.actionable), ["ours", "range-over"]);
  assert.deepEqual(result.trunkr.advisory, []);
  assert.equal((await look(mirrored(8, { findings: [finding("old", c(2))] }))).status, "clean");
});

test("minor findings, notes and rejected findings are advisory", async () => {
  const findings = [
    finding("low", c(5), { severity: "low" }),
    finding("medium-tests", c(5), { severity: "medium", category: "tests" }),
    finding("note", c(5), { tier: "note" }),
    finding("rejected", c(5)),
  ];
  const settled = await look(mirrored(8, { findings }), { rejected: ["rejected"] });
  assert.equal(settled.status, "clean");
  assert.deepEqual(keys(settled.trunkr.advisory), ["low", "medium-tests", "note", "rejected"]);
  const open = await look(mirrored(8, { findings: [...findings, finding("medium-race", c(5), { severity: "medium", category: "concurrency" })] }), { rejected: ["rejected"] });
  assert.deepEqual(keys(open.trunkr.actionable), ["medium-race"]);
});

test("a fix pushed forward stays pending until Trunkr reviews it, then clears", async () => {
  const options = { shas: [c(5), c(7)] };
  assert.equal((await look(mirrored(6, { findings: [finding("ours", c(5))] }), options)).status, "pending");
  assert.equal((await look(mirrored(7, { findings: [finding("ours", c(5))] }), options)).status, "findings-open");
  assert.equal((await look(mirrored(7), options)).status, "clean");
  await assert.rejects(look(mirrored(7), { shas: [c(7), c(5)] }), /oldest first/);
});

test("required CI decides before the review does", async () => {
  const world = mirrored(8, { findings: [finding("ours", c(5))] });
  const status = async (more, options) => {
    const { status, ci } = await look({ ...world, ...more }, options);
    return `${status} ${ci.state}`;
  };
  assert.equal(await status({ checks: [ciCheck("failure")] }), "ci-failed failed");
  assert.equal(await status({ checks: [ciCheck(null)] }), "pending pending");
  assert.equal(await status({ checks: [] }), "pending pending");
  assert.equal(await status({ checks: [ciCheck("cancelled")] }), "pending unresolved");
  assert.equal(await status({ checks: [], runs: [ciRun({ conclusion: "startup_failure" })] }), "pending unresolved");
  assert.equal(await status({ checks: [], runs: [ciRun({ conclusion: null, status: "queued" }), ciRun({ name: "Release", path: "release.yml", check_suite_id: 3, conclusion: "startup_failure" })] }), "pending pending");
  assert.equal(await status({ checks: [], statuses: [{ context: "Check", state: "failure" }] }), "ci-failed failed");
  assert.equal(await status({ checks: [] }, { checks: [] }), "findings-open none");
});

test("a required check that will never report is told apart from one still to come", async () => {
  const state = async (world) => (await look({ ...mirrored(8), ...world }, { checks: ["CI/Check"] })).ci.state;
  assert.equal(await state({ checks: [], runs: [ciRun({ status: "in_progress", conclusion: null })] }), "pending");
  assert.equal(await state({ checks: [], runs: [ciRun()] }), "unresolved");
  assert.equal(await state({ checks: [], runs: [ciRun({ conclusion: "failure" })] }), "failed");
  assert.equal(await state({ checks: [ciCheck("skipped")] }), "unresolved");
  const release = ciRun({ name: "Release", path: "release.yml", check_suite_id: 3, conclusion: "startup_failure" });
  assert.equal(await state({ checks: [], runs: [release] }), "unresolved");
  const skippedBeside = (name) => [ciCheck("failure", { name }), ciCheck("skipped")];
  assert.equal(await state({ checks: skippedBeside("Build"), runs: [ciRun({ conclusion: "failure" })] }), "failed");
  assert.equal(await state({ checks: skippedBeside("Allowed to fail"), runs: [ciRun()] }), "unresolved");
});

test("Trunkr can post as the Actions bot, and is never missed when the caller expected another", async () => {
  const actions = { __typename: "Bot", login: "github-actions" };
  const world = { issue: issueOf(marker(checkpoint(8)), { author: actions, editor: actions }) };
  await assert.rejects(look(world), /--trunkr-app github-actions/);
  assert.equal((await look(world, { app: "github-actions" })).status, "clean");
});

test("the newest run of a workflow speaks for the commit, and same-named checks can be told apart", async () => {
  const runs = [ciRun({ run_number: 1, check_suite_id: 1 }), ciRun({ run_number: 2, check_suite_id: 2 }), ciRun({ name: "Release", path: ".github/workflows/release.yml", check_suite_id: 3 })];
  const checks = [ciCheck("failure"), ciCheck("success", { check_suite: { id: 2 } }), ciCheck("failure", { check_suite: { id: 3 } })];
  const world = { ...mirrored(8), runs, checks };
  const qualified = await look(world, { checks: ["CI/Check"] });
  assert.equal(qualified.status, "clean");
  assert.deepEqual(qualified.ci.other_failed.map(({ workflow }) => workflow), ["Release"]);
  assert.equal((await look(world)).status, "ci-failed");
});

test("commits Trunkr never reviewed are reported as a gap", async () => {
  const gap = { base: c(4), head: c(6), policyFiles: [], commits: [c(5), c(6)] };
  assert.equal((await look(mirrored(8, { gaps: [gap] }))).status, "skipped-gap");
  assert.equal((await look(mirrored(8, { gaps: [gap] }), { shas: [c(7)] })).status, "clean");
  assert.equal((await look(mirrored(8, {}, { enrollment: c(6) }))).status, "skipped-gap");
});

test("a lost baseline or lost findings never read as clean", async () => {
  const lost = await look({ issue: issueOf(`> [!CAUTION]\n> trunkr baseline lost at ${c(5)}. Re-enrol to resume reviews.`) });
  assert.equal(lost.status, "baseline-lost");
  const state = { findings_lost: { at: c(6), on: "2026-01-01T00:00:00.000Z" } };
  assert.equal((await look(mirrored(8, state))).status, "baseline-lost");
  assert.equal((await look(mirrored(8, state), { shas: [c(7)] })).status, "clean");
});

test("state split across issue comments is joined, and damaged state is never clean", async () => {
  const json = JSON.stringify({ findings: [finding("ours", c(5), { title: "Uses <b> & \"quotes\"" })], gaps: [] });
  const ref = { generation: 7, ids: [11, 12], count: 2, digest: createHash("sha256").update(json).digest("hex") };
  const part = (number, data) => marker({ kind: "part", head: c(8), generation: 7, number, count: 2, data });
  const issue = issueOf(marker({ ...checkpoint(8), state: ref }));
  const comments = { 11: part(1, json.slice(0, 40)), 12: part(2, json.slice(40)) };
  const joined = await look({ issue, comments });
  assert.equal(joined.status, "findings-open");
  assert.equal(joined.trunkr.actionable[0].title, "Uses <b> & \"quotes\"");
  assert.equal((await look({ issue, comments: { ...comments, 12: part(2, json.slice(41)) } })).status, "pending");
  assert.equal((await look({ issue, comments: { 11: comments[11] } })).status, "pending");
});

test("an issue someone else edited is ignored in favour of Trunkr's own check on the commit", async () => {
  const forged = issueOf(marker(checkpoint(8)), { editor: { __typename: "User", login: "someone" } });
  assert.equal((await look({ issue: forged })).status, "pending");
  const record = checkpoint(8, { findings: [finding("ours", c(5))] });
  const real = await look({ issue: forged, marks: { [c(8)]: [checkpointMark(record)] } });
  assert.equal(real.status, "findings-open");
  assert.equal((await look({ issue: forged, marks: { [c(8)]: [checkpointMark(checkpoint(8), { app: { slug: "github-actions" } })] } })).status, "pending");
});

test("a failed review shows its last attempt while the cursor waits", async () => {
  const attempt = mark(`trunkr:v1:attempt:${c(4)}..${c(5)}:99:first-chunk`, "", { output: { title: "trunkr · failed:infra" } });
  const { status, trunkr } = await look({ ...mirrored(4), marks: { [c(4)]: [attempt] } });
  assert.equal(status, "pending");
  assert.deepEqual(trunkr.last_attempt, { range: `${c(4)}..${c(5)}`, result: "trunkr · failed:infra" });
});

test("a repository without Trunkr needs only CI, and a first review in progress is not mistaken for one", async () => {
  assert.equal((await look()).status, "not-enrolled");
  assert.equal((await look(mirrored(4), { noTrunkr: true })).status, "not-enrolled");
  assert.equal((await look({ checks: [ciCheck(null)] })).status, "pending");
  const review = ciRun({ name: "Review", path: ".github/workflows/review.yml", check_suite_id: 9, status: "in_progress", conclusion: null, referenced_workflows: [{ path: "o/trunkr/.github/workflows/review-push.yml@abc" }] });
  assert.equal((await look({ runs: [ciRun(), review] })).status, "pending");
});

test("waiting polls to a verdict, stops on an unresolved check, and is bounded", async () => {
  const pending = { status: "pending", ci: { state: "pending" } };
  const wait = async (answers) => {
    let time = 0, reads = 0;
    const read = async () => {
      const answer = answers[Math.min(reads++, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer;
    };
    const result = await watch(read, { timeoutMs: 600_000, intervalMs: 60_000, now: () => time, sleep: async (ms) => { time += ms; } });
    return { ...result, reads, time };
  };
  const limited = Object.assign(new Error("rate limit"), { retryable: true });
  assert.deepEqual(await wait([pending, { status: "clean", ci: {} }]), { status: "clean", ci: {}, reads: 2, time: 60_000 });
  assert.equal((await wait([limited, { status: "clean", ci: {} }])).time, 120_000);
  assert.equal((await wait([{ status: "pending", ci: { state: "unresolved" } }])).reads, 1);
  const bounded = await wait([pending]);
  assert.equal(bounded.timed_out, true);
  assert.ok(bounded.time <= 600_000);
  await assert.rejects(wait([limited]), /rate limit/);
  await assert.rejects(wait([new Error("HTTP 404")]), /404/);
});

test("ancestry comes from the clone, and from GitHub when the clone is shallow", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "trunkr-push-watch-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (dir, ...args) => execFileSync("git", ["-C", dir, "-c", "user.name=F", "-c", "user.email=f@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { encoding: "utf8" }).trim();
  const full = join(root, "full"), shallow = join(root, "shallow");
  execFileSync("git", ["init", "-q", full]);
  const [first, second] = ["one", "two"].map((name) => {
    git(full, "commit", "-q", "--allow-empty", "-m", name);
    return git(full, "rev-parse", "HEAD");
  });
  execFileSync("git", ["clone", "-q", "--depth=1", `file://${full}`, shallow]);
  const asked = [];
  const api = { get: async (path) => { asked.push(path); return { status: "ahead" }; } };
  const local = ancestry("o/r", full, api);
  assert.deepEqual([await local(first, second), await local(second, first), asked.length], [true, false, 0]);
  assert.equal(await ancestry("o/r", shallow, api)(first, second), true);
  assert.deepEqual(asked, [`repos/o/r/compare/${first}...${second}?per_page=1`]);
});

test("the command refuses to guess which checks are required", () => {
  const script = fileURLToPath(new URL("./trunkr-push-watch.mjs", import.meta.url));
  const { status, stderr } = spawnSync(process.execPath, [script, "--repo", "o/r", "--sha", c(5)], { encoding: "utf8" });
  assert.equal(status, 2);
  assert.match(stderr, /--check.*--no-ci/);
});
