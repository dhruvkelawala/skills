#!/usr/bin/env node
// Reports whether commits pushed to a trunk are settled: required CI on the newest one, and Trunkr's
// push review of all of them. Prints one JSON object. ../references/trunkr-push.md explains each status.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const USAGE = `usage: trunkr-push-watch.mjs --repo <owner/name> --sha <sha> [--sha <sha> ...] (--check <name> ... | --no-ci)
         [--branch <name>] [--reject <finding key> ...] [--checkout <dir>] [--trunkr-app <slug>] [--no-trunkr]
         [--wait] [--timeout-seconds N] [--interval-seconds N]

  --sha       every commit this run pushed, oldest first. CI is read on the last one.
  --check     a required check or commit status, as "Name" or "Workflow/Name"
  --no-ci     the repository has no required CI
  --reject    a finding checked against the code and turned down; it stops counting as actionable
  --trunkr-app the bot Trunkr posts as (default trunkr-review)
  --no-trunkr Trunkr is switched off here, so read CI alone
  --wait      poll until the status is no longer pending (default 45 minutes, every 60 seconds)

Exit codes: 0 clean or not-enrolled, 1 pending, 2 anything that needs action, or an error.`;

const SHA = /^[0-9a-f]{40}$/;
const PAGE = 100;
const MAX_PAGES = 5;
const PASSED = new Set(["success", "neutral"]);
const FAILED = new Set(["failure", "timed_out", "startup_failure", "error"]);
const SERIOUS_MEDIUM = new Set(["correctness", "concurrency", "security", "data"]);

// One read of GitHub, turned into a verdict. `github` is { get(path), graphql(query, variables) }.
export async function inspect(options, github, isAncestor) {
  const { repo, shas, checks } = options;
  const head = shas.at(-1);
  for (const sha of shas.slice(0, -1)) {
    if (!(await isAncestor(sha, head))) throw new Error(`${sha} is not an ancestor of ${head}; pass this run's commits oldest first`);
  }
  const runs = latestRuns(await pages(github, `repos/${repo}/actions/runs?head_sha=${head}`, "workflow_runs"));
  const ci = checks.length ? await readCi(options, head, runs, github) : { sha: head, state: "none", checks: [], missing: [] };
  const base = { repo, head, shas, ci };
  // A red commit needs action whatever the review says, so it isn't worth another request.
  if (ci.state === "failed") return { status: "ci-failed", reason: `required CI failed on ${head}`, ...base, trunkr: null };

  const trunkr = options.noTrunkr
    ? { status: "not-enrolled", reason: "read CI alone, as asked", actionable: [], advisory: [] }
    : await readTrunkr(options, head, runs, github, isAncestor);
  const result = (status, reason) => ({ status, reason, ...base, trunkr });
  if (ci.state === "unresolved") return result("pending", "a required check ended without a verdict, so waiting won't change it");
  if (ci.state === "pending") return result("pending", ci.missing.length ? `not reported yet: ${ci.missing.join(", ")}` : "required CI is still running");
  return result(trunkr.status, trunkr.reason);
}

// ---- CI ----

async function readCi({ repo, checks: required, app }, head, runs, github) {
  const found = await pages(github, `repos/${repo}/commits/${head}/check-runs`, "check_runs");
  const { statuses } = await github.get(`repos/${repo}/commits/${head}/status?per_page=${PAGE}`);
  const bySuite = new Map(runs.all.map((run) => [run.check_suite_id, run]));
  const reported = [];
  for (const check of found) {
    const run = bySuite.get(check.check_suite?.id);
    if ((check.app?.slug === app && check.name === "trunkr") || (run && (!runs.latest.has(run) || isTrunkrRun(run)))) continue;
    reported.push({ name: check.name, workflow: run?.name ?? null, suite: check.check_suite?.id, conclusion: check.status === "completed" ? check.conclusion : null, url: check.html_url ?? null });
  }
  for (const { context, state, target_url } of statuses) {
    reported.push({ name: context, workflow: null, conclusion: state === "pending" ? null : state, url: target_url ?? null });
  }

  const matches = (check, wanted) => check.name === wanted || `${check.workflow}/${check.name}` === wanted;
  const checks = reported.filter((check) => required.some((wanted) => matches(check, wanted)));
  const missing = required.filter((wanted) => !reported.some((check) => matches(check, wanted)));
  const other_failed = reported.filter((check) => !checks.includes(check) && FAILED.has(check.conclusion));
  // GitHub skips or cancels a job when one it needs has failed. A run that still succeeds only had failures it allows.
  const verdict = ({ conclusion, suite }) => {
    if (conclusion === null) return "pending";
    if (PASSED.has(conclusion)) return "green";
    return FAILED.has(conclusion) || (suite && bySuite.get(suite)?.conclusion !== "success" && other_failed.some((other) => other.suite === suite)) ? "failed" : "unresolved";
  };
  const verdicts = [...checks.map(verdict), ...missing.map((wanted) => verdictOfMissing(wanted, runs))];
  const state = ["failed", "pending", "unresolved"].find((one) => verdicts.includes(one)) ?? "green";
  const shown = (list) => list.map(({ suite, ...check }) => check);
  return { sha: head, state, checks: shown(checks), missing, other_failed: shown(other_failed) };
}

// A check may be missing because it hasn't started, or because its workflow ended without ever creating it.
function verdictOfMissing(wanted, runs) {
  const latest = [...runs.latest].filter((run) => !isTrunkrRun(run));
  const own = latest.find((run) => wanted.startsWith(`${run.name}/`));
  if (own) return own.status !== "completed" ? "pending" : FAILED.has(own.conclusion) ? "failed" : "unresolved";
  // GitHub may name a workflow it can't parse by its path, so the broken one could be anyone's: worth a look, not a revert.
  const ended = latest.every((run) => run.status === "completed");
  return ended && latest.some((run) => run.conclusion === "startup_failure") ? "unresolved" : "pending";
}

// A commit can carry several runs of one workflow, such as a push and a manual rerun. The newest one speaks for it.
function latestRuns(all) {
  const byWorkflow = new Map();
  for (const run of all) {
    const known = byWorkflow.get(run.path);
    if (!known || run.run_number > known.run_number) byWorkflow.set(run.path, run);
  }
  return { all, latest: new Set(byWorkflow.values()) };
}

const isTrunkrRun = (run) =>
  basename(run.path) === "trunkr-push.yml" || (run.referenced_workflows ?? []).some(({ path }) => /\/trunkr\/\.github\/workflows\/review-push\.yml/.test(path));

async function pages(github, path, key) {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await github.get(`${path}${path.includes("?") ? "&" : "?"}per_page=${PAGE}&page=${page}`);
    items.push(...body[key]);
    if (items.length >= body.total_count || body[key].length < PAGE) return items;
  }
  throw new Error(`more than ${PAGE * MAX_PAGES} ${key} on one commit`);
}

// ---- Trunkr ----

const TRUNKR_QUERY = `query($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    issues(first: 20, labels: ["trunkr"], states: [OPEN, CLOSED], orderBy: {field: CREATED_AT, direction: DESC}) {
      nodes { url body lastEditedAt author { __typename login } editor { __typename login } }
    }
    object(expression: $branch) { ... on Commit { history(first: 50) { nodes {
      oid checkSuites(first: 5, filterBy: {checkName: "trunkr"}) { nodes {
        checkRuns(first: 20, filterBy: {checkType: ALL, checkName: "trunkr"}) { nodes { externalId title startedAt } }
      } }
    } } } }
  }
}`;

async function readTrunkr({ repo, branch, shas, rejected, app }, head, runs, github, isAncestor) {
  const [owner, name] = repo.split("/");
  const { repository } = await github.graphql(TRUNKR_QUERY, { owner, name, branch: branch ? `refs/heads/${branch}` : "HEAD" });
  if (!repository?.object) throw new Error(`cannot read ${branch ?? "the default branch"} of ${repo}`);
  const isApp = (actor) => actor?.__typename === "Bot" && actor.login === app;
  const issue = repository.issues.nodes.find((item) => isApp(item.author));
  const stranger = repository.issues.nodes.find(({ author, body }) => author?.__typename === "Bot" && !isApp(author) && markerIn(body));
  if (!issue && stranger) throw new Error(`Trunkr posts as ${stranger.author.login} here; pass --trunkr-app ${stranger.author.login}`);
  const issueBody = issue && (issue.lastEditedAt === null || isApp(issue.editor)) ? issue.body : "";
  const marks = repository.object.history.nodes.flatMap(({ oid, checkSuites }) =>
    checkSuites.nodes.flatMap(({ checkRuns }) => checkRuns.nodes)
      .filter(({ externalId }) => externalId?.startsWith("trunkr:v1:"))
      .map((check) => ({ oid, ...check })));

  const mirror = checkpointIn(issueBody);
  const checkpointed = [...new Set(marks.filter(({ externalId }) => externalId.startsWith("trunkr:v1:checkpoint:")).map(({ oid }) => oid))];
  const attempt = marks.filter(({ externalId }) => externalId.startsWith("trunkr:v1:attempt:")).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const run = [...runs.latest].find(isTrunkrRun);
  const report = (status, reason, more = {}) => ({
    status, reason, cursor: mirror?.head ?? checkpointed[0] ?? null, issue: issue?.url ?? null,
    last_attempt: attempt ? { range: attempt.externalId.split(":")[3], result: attempt.title } : null,
    run: run ? { status: run.status, conclusion: run.conclusion, url: run.html_url } : null,
    actionable: [], advisory: [], ...more,
  });

  // The cursor often passes our commit, because one review covers every push since the last. The issue
  // is published after the checkpoint and people can edit it, so the check on the commit is the fallback.
  let checkpoint = mirror && (await isAncestor(head, mirror.head)) ? mirror : null;
  for (const oid of checkpoint ? [] : checkpointed) {
    if (!(await isAncestor(head, oid))) continue;
    checkpoint = await checkpointOn(repo, oid, app, github);
    if (checkpoint) break;
  }
  if (!checkpoint) {
    const lost = !mirror && issueBody.match(/trunkr baseline lost at ([0-9a-f]{40})/);
    if (lost) return report("baseline-lost", `Trunkr lost its baseline at ${lost[1]} and reviews nothing until someone enrols it again`);
    if (issue || marks.length) return report("pending", `Trunkr's cursor has not reached ${head}${run ? "" : ", and no Trunkr run exists for that commit"}`);
    return run && run.status !== "completed" ? report("pending", "Trunkr's first review is running") : report("not-enrolled", "no Trunkr push review on this repository");
  }

  const cursor = checkpoint.head;
  const state = await stateOf(checkpoint, repo, github);
  if (!state) return report("pending", "Trunkr's stored findings are unreadable; its next run repairs them", { cursor });
  const { actionable, advisory } = split(await ours(state.findings, shas, isAncestor), rejected);
  const findings = { cursor, actionable, advisory };
  if (actionable.length) return report("findings-open", `open findings from these commits: ${actionable.length}`, findings);

  for (const sha of shas) {
    if (state.findings_lost && (await isAncestor(sha, state.findings_lost.at))) {
      return report("baseline-lost", `Trunkr lost the findings it had stored up to ${state.findings_lost.at}, which covers ${sha}`, findings);
    }
    if (state.gaps.some((gap) => gap.commits.includes(sha))) return report("skipped-gap", `Trunkr skipped ${sha}`, findings);
    if (await isAncestor(sha, checkpoint.enrollment)) {
      return report("skipped-gap", `Trunkr was enrolled at ${checkpoint.enrollment}, so nothing shows it reviewed ${sha}`, findings);
    }
  }
  return report("clean", "Trunkr reviewed every commit and has no actionable finding from them", findings);
}

// Trunkr names the commit that introduced a finding, or the reviewed range when it couldn't blame one.
async function ours(findings, shas, isAncestor) {
  const matched = [];
  for (const finding of findings) {
    let hit = shas.includes(finding.introduced);
    for (const sha of finding.introduced === null && finding.range ? shas : []) {
      hit ||= (await isAncestor(sha, finding.range.head)) && !(await isAncestor(sha, finding.range.base));
    }
    if (hit) matched.push(finding);
  }
  return matched;
}

function split(findings, rejected) {
  const actionable = [], advisory = [];
  for (const { key, severity, category, tier = "fix", title, path, start_line, end_line, input, operation, consequence, suggestion, introduced, range } of findings) {
    const serious = tier !== "note" && (severity === "critical" || severity === "high" || (severity === "medium" && SERIOUS_MEDIUM.has(category)));
    const finding = { key, severity, category, tier, title, path, start_line, end_line, input, operation, consequence, suggestion, introduced, range };
    if (rejected.includes(key)) advisory.push({ ...finding, rejected: true });
    else (serious ? actionable : advisory).push(finding);
  }
  return { actionable, advisory };
}

// ---- Trunkr's stored records, as its src/push-record.ts writes them ----

function markerIn(text) {
  const json = /<!-- trunkr:state (\{[^>]*\}) -->/.exec(text ?? "")?.[1];
  if (!json) return null;
  try {
    const record = JSON.parse(json);
    return record?.version === 1 ? record : null;
  } catch {
    return null;
  }
}

function checkpointIn(text) {
  const record = markerIn(text);
  return record?.kind === "checkpoint" && SHA.test(record.head) && SHA.test(record.enrollment) && record.state ? record : null;
}

// GraphQL hides the app behind a check when the app is private. REST names it.
async function checkpointOn(repo, sha, app, github) {
  const { check_runs } = await github.get(`repos/${repo}/commits/${sha}/check-runs?check_name=trunkr&filter=all&per_page=${PAGE}`);
  const newestFirst = check_runs.filter((check) => check.app?.slug === app).sort((a, b) => b.started_at.localeCompare(a.started_at));
  for (const { external_id, output } of newestFirst) {
    const record = checkpointIn(output?.text);
    if (record?.head === sha && external_id === `trunkr:v1:checkpoint:${sha}:${record.outcome}`) return record;
  }
  return null;
}

// State too big for one record is cut into issue comments. The checkpoint's digest proves they are whole and unedited.
async function stateOf({ head, state }, repo, github) {
  if (!Array.isArray(state.ids)) return validState(state);
  const data = [];
  for (const [index, id] of state.ids.entries()) {
    const comment = await github.get(`repos/${repo}/issues/comments/${id}`).catch((error) => {
      if (error.status === 404) return null;
      throw error;
    });
    const part = markerIn(comment?.body);
    if (part?.kind !== "part" || part.head !== head || part.generation !== state.generation || part.number !== index + 1) return null;
    data.push(part.data);
  }
  const json = data.join("");
  return createHash("sha256").update(json).digest("hex") === state.digest ? validState(JSON.parse(json)) : null;
}

const validState = (state) => (Array.isArray(state.findings) && Array.isArray(state.gaps) ? state : null);

// ---- Waiting ----

export async function watch(read, { timeoutMs, intervalMs, now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  const deadline = now() + timeoutMs;
  let failures = 0;
  for (;;) {
    let result, failure;
    try {
      result = await read();
      failures = 0;
    } catch (error) {
      if (!error.retryable || ++failures > 3) throw error;
      failure = error;
    }
    if (result && (result.status !== "pending" || result.ci.state === "unresolved")) return result;
    const delay = intervalMs * 2 ** failures;
    if (now() + delay > deadline) {
      if (failure) throw failure;
      return { ...result, timed_out: true };
    }
    await sleep(delay);
  }
}

// ---- gh and git ----

const exec = promisify(execFile);

async function gh(args) {
  try {
    return JSON.parse((await exec("gh", ["api", ...args], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 })).stdout);
  } catch (error) {
    const message = (error.stderr || error.message).trim();
    const status = Number(/HTTP (\d{3})/.exec(message)?.[1]) || null;
    const retryable = /rate limit/i.test(message) || status === 429 || status >= 500 || error.killed === true || /timeout|connection|EOF/i.test(message);
    throw Object.assign(new Error(`gh api: ${message}`), { status, retryable });
  }
}

const liveGithub = {
  get: (path) => gh([path]),
  graphql: async (query, variables) =>
    (await gh(["graphql", "-f", `query=${query}`, ...Object.entries(variables).flatMap(([key, value]) => ["-f", `${key}=${value}`])])).data,
};

// Answers from the local clone when it holds both commits and its full history, and from GitHub otherwise.
export function ancestry(repo, checkout, github) {
  const known = new Map();
  const git = (...args) => exec("git", ["-C", checkout, ...args], { timeout: 30_000 });
  let complete;
  async function ask(ancestor, descendant) {
    complete ??= git("rev-parse", "--is-shallow-repository").then(({ stdout }) => stdout.trim() === "false", () => false);
    if (await complete) {
      const local = await git("merge-base", "--is-ancestor", ancestor, descendant).then(() => true, (error) => (error.code === 1 ? false : null));
      if (local !== null) return local;
    }
    const { status } = await github.get(`repos/${repo}/compare/${ancestor}...${descendant}?per_page=1`);
    return status === "ahead" || status === "identical";
  }
  return async (ancestor, descendant) => {
    if (ancestor === descendant) return true;
    const key = `${ancestor} ${descendant}`;
    if (!known.has(key)) known.set(key, await ask(ancestor, descendant));
    return known.get(key);
  };
}

function parse(argv) {
  const text = { type: "string" }, list = { type: "string", multiple: true, default: [] }, flag = { type: "boolean", default: false };
  const { values } = parseArgs({ args: argv, options: {
    repo: text, sha: list, check: list, "no-ci": flag, "no-trunkr": flag, branch: text, reject: list, checkout: { ...text, default: "." },
    "trunkr-app": { ...text, default: "trunkr-review" }, wait: flag, "timeout-seconds": { ...text, default: "2700" }, "interval-seconds": { ...text, default: "60" }, help: flag,
  } });
  if (values.help) return null;
  const need = (ok, message) => { if (!ok) throw new Error(message); };
  need(/^[\w.-]+\/[\w.-]+$/.test(values.repo ?? ""), "--repo needs owner/name");
  need(values.sha.length && values.sha.every((sha) => SHA.test(sha)), "--sha needs a full 40-character commit SHA");
  need(values["no-ci"] !== values.check.length > 0, "give the required checks with --check, or --no-ci when there are none");
  const [timeout, interval] = [Number(values["timeout-seconds"]), Number(values["interval-seconds"])];
  need(timeout > 0 && timeout <= 7200, "--timeout-seconds must be between 1 and 7200");
  need(interval >= 30, "--interval-seconds must be at least 30");
  return {
    repo: values.repo, shas: [...new Set(values.sha)], checks: values.check, noTrunkr: values["no-trunkr"], branch: values.branch, rejected: values.reject,
    app: values["trunkr-app"], checkout: values.checkout, wait: values.wait, timeoutMs: timeout * 1000, intervalMs: interval * 1000,
  };
}

async function main(argv) {
  let options;
  try {
    options = parse(argv);
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (!options) {
    console.log(USAGE);
    return 0;
  }
  try {
    const isAncestor = ancestry(options.repo, options.checkout, liveGithub);
    const read = () => inspect(options, liveGithub, isAncestor);
    const result = options.wait ? await watch(read, options) : await read();
    console.log(JSON.stringify(result, null, 2));
    return { clean: 0, "not-enrolled": 0, pending: 1 }[result.status] ?? 2;
  } catch (error) {
    console.error(`trunkr-push-watch: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
