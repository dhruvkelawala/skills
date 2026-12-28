import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./required-review.mjs", import.meta.url));

// Runs the script for o/r's branch main with a gh on PATH that answers as GitHub does. `ref` is the
// branch's rules in GraphQL's shape, as GitHub returned them for cli/cli and nodejs/node on
// 2026-10-23, or "spent" once the account's GraphQL quota is. `pulls` is the reviewDecision of each
// of the newest PRs into main, or a failure message for that read. `rulesets` and `protected` are what
// REST shows; `rulesets: "forbidden"` is a plan without rulesets. `broken` fails every call.
function requiredReview(t, github, workflow, ...args) {
  const dir = mkdtempSync(join(tmpdir(), "issue-to-pr-required-review-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  if (workflow) {
    mkdirSync(join(dir, ".github/workflows"), { recursive: true });
    for (const [i, source] of [workflow].flat().entries()) {
      writeFileSync(join(dir, ".github/workflows", i ? "other.yml" : "review.yml"), source);
    }
  }
  mkdirSync(join(dir, "bin"));
  if (github.changed) {
    writeFileSync(join(dir, "bin", "git"), `#!/usr/bin/env node
if (!process.argv.includes("base123...HEAD")) process.exit(1);
process.stdout.write(${JSON.stringify(github.changed.join("\0") + "\0")});
`, { mode: 0o755 });
  }
  writeFileSync(join(dir, "bin", "gh"), `#!/usr/bin/env node
const github = ${JSON.stringify(github)};
const args = process.argv.slice(2);
const answer = (value) => { process.stdout.write(JSON.stringify(value)); process.exit(0); };
const fail = (message) => { process.stderr.write(message + "\\n"); process.exit(1); };
if (github.broken) fail("gh: " + github.broken);
if (args[0] === "api" && args[1] === "graphql") {
  if (github.ref === "spent") fail("gh: API rate limit already exceeded for user ID 1.");
  if (args.some((arg) => arg.includes("pullRequests("))) {
    if (!["o=o", "n=r", "b=main"].every((field) => args.includes(field))) fail("unexpected query: " + args.join(" "));
    if (typeof github.pulls === "string") fail("gh: " + github.pulls);
    answer({ data: { repository: { pullRequests: { nodes: (github.pulls ?? []).map((reviewDecision) => ({ reviewDecision })) } } } });
  }
  if (!["o=o", "n=r", "q=refs/heads/main"].every((field) => args.includes(field))) fail("unexpected query: " + args.join(" "));
  answer({ data: { repository: { ref: github.ref } } });
}
const endpoint = (args[1] ?? "").split("?")[0];
if (endpoint === "repos/o/r/rules/branches/main") {
  if (github.rulesets === "forbidden") fail("gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)");
  answer(github.rulesets ?? []);
}
if (endpoint === "repos/o/r/branches/main") answer({ name: "main", protected: Boolean(github.protected) });
fail("gh: Not Found (HTTP 404)");
`, { mode: 0o755 });
  return spawnSync(process.execPath, [SCRIPT, "o/r", "main", ...args], {
    cwd: dir,
    encoding: "utf8", env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}` },
  });
}

const ref = (refUpdateRule, nodes = []) => ({ refUpdateRule, rules: { nodes } });
const pullRequestRule = (count) => ({ type: "PULL_REQUEST", parameters: { requiredApprovingReviewCount: count } });

test("says how many approvals a branch's protection or rulesets ask for, through GraphQL or, with its quota spent, REST", (t) => {
  for (const [name, github, says] of [
    ["unprotected, no PRs yet", { ref: ref(null), pulls: [] }, "no review required"],
    ["unprotected, its newest PRs with no review decision", { ref: ref(null), pulls: [null, null] }, "no review required"],
    ["classic protection", { ref: ref({ requiredApprovingReviewCount: 1 }, [{ type: "COPILOT_CODE_REVIEW", parameters: {} }]) }, "review required: 1 approval"],
    ["a ruleset", { ref: ref({ requiredApprovingReviewCount: 0 }, [{ type: "DELETION", parameters: null }, pullRequestRule(1)]) }, "review required: 1 approval"],
    ["both, the higher count", { ref: ref({ requiredApprovingReviewCount: 2 }, [pullRequestRule(1)]), pulls: ["APPROVED"] }, "review required: 2 approvals"],
    ["protection with no review rule", { ref: ref({ requiredApprovingReviewCount: 0 }, [{ type: "REQUIRED_LINEAR_HISTORY", parameters: null }]) }, "no review required"],
    ["a rule the caller can bypass, which reads 0 but shows on a newest PR", { ref: ref({ requiredApprovingReviewCount: 0 }), pulls: [null, "REVIEW_REQUIRED", "APPROVED"] }, "review required: 1 approval"],
    ["quota spent, a ruleset", { ref: "spent", rulesets: [{ type: "pull_request", parameters: { required_approving_review_count: 2 } }] }, "review required: 2 approvals"],
    ["quota spent, a protected branch REST can't see into", { ref: "spent", protected: true }, "review required: 1 approval"],
    ["quota spent, unprotected on a plan without rulesets", { ref: "spent", rulesets: "forbidden" }, "no review required"],
  ]) {
    const run = requiredReview(t, github);
    assert.equal(run.status, 0, `${name}: ${run.stderr}`);
    assert.equal(run.stdout.trim(), `${says}\ndraft: ${says.startsWith("no") ? "no" : "yes"}`, name);
  }
});

test("a failed read of the branch rules or of its newest PRs exits 2 rather than reporting no review", (t) => {
  for (const [name, github, says] of [
    ["rules", { broken: "HTTP 401: Bad credentials (https://api.github.com/graphql)" }, /Bad credentials/],
    ["PRs", { ref: ref(null), pulls: "HTTP 502: Bad Gateway (https://api.github.com/graphql)" }, /Bad Gateway/],
    ["PRs, the quota spent between reads", { ref: ref(null), pulls: "API rate limit already exceeded for user ID 1." }, /rate limit/],
  ]) {
    const run = requiredReview(t, github);
    assert.equal(run.status, 2, name);
    assert.equal(run.stdout, "", name);
    assert.match(run.stderr, says, name);
  }
});

test("a required approval yields a draft unless a hosted reviewer skips drafts", (t) => {
  const github = { ref: ref({ requiredApprovingReviewCount: 1 }) };
  const workflow = readFileSync(new URL("../../pr-watch/scripts/fixtures/claude-code-review.yml", import.meta.url), "utf8");
  const ready = requiredReview(t, github, workflow);
  assert.equal(ready.status, 0, ready.stderr);
  assert.match(ready.stdout, /^review required: 1 approval\ndraft: no\n.*claude\[bot\].*\.github\/workflows\/review\.yml/);
  const draft = requiredReview(t, github, workflow.replace("    if:", "    # if:"));
  assert.equal(draft.stdout, "review required: 1 approval\ndraft: yes\n");
  const configured = requiredReview(t, github, null, "--ready-only-reviewer", "custom[bot]");
  assert.match(configured.stdout, /draft: no\n.*custom\[bot\]/);
});

test("only the review job's draft policy affects publication", (t) => {
  const github = { ref: ref({ requiredApprovingReviewCount: 1 }) };
  const workflow = `on: pull_request
jobs:
  ci:
    if: github.event.pull_request.draft == false
    runs-on: ubuntu-latest
    steps:
      - run: make test
  codex-review:
    uses: org/repo/.github/workflows/review.yml@main
`;
  assert.equal(requiredReview(t, github, workflow).stdout, "review required: 1 approval\ndraft: yes\n");
});

test("a workflow without opened needs a draft-to-ready transition even without required approvals", (t) => {
  for (const types of ["[ready_for_review]", "\n      - synchronize\n      - ready_for_review"]) {
    const workflow = `on:
  pull_request:
    types: ${types}
jobs:
  codex-review:
    uses: org/repo/.github/workflows/review.yml@main
`;
    for (const count of [0, 1]) {
      const run = requiredReview(t, { ref: ref({ requiredApprovingReviewCount: count }) }, workflow);
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /draft: yes\nafter-create: gh pr ready <n>\n.*chatgpt-codex-connector\[bot\].*ready_for_review.*review\.yml/);
    }
  }
});

test("a folded job condition can exclude drafts on a later line", (t) => {
  const run = requiredReview(t, { ref: ref({ requiredApprovingReviewCount: 1 }) }, `on: pull_request
jobs:
  review:
    if: >-
      github.event_name == 'pull_request' &&
      !github.event.pull_request.draft
    steps:
      - uses: anthropics/claude-code-action@v1
`);
  assert.match(run.stdout, /draft: no\nreason: claude\[bot\]/);
});

test("a step guard belongs only to the action in that step", (t) => {
  const github = { ref: ref({ requiredApprovingReviewCount: 1 }) };
  const workflow = `on: pull_request
jobs:
  review:
    steps:
      - name: Review
        uses: anthropics/claude-code-action@v1
      - name: Notify about Claude review
        if: github.event.pull_request.draft == false
        run: echo done
`;
  assert.equal(requiredReview(t, github, workflow).stdout, "review required: 1 approval\ndraft: yes\n");
  const guarded = workflow.replace("      - name: Review", "      - if: >\n          success() &&\n          !github.event.pull_request.draft");
  assert.match(requiredReview(t, github, guarded).stdout, /draft: no\nreason: claude\[bot\]/);
});

test("publication stops when no single creation sequence can trigger both reviewers", (t) => {
  const opened = readFileSync(new URL("../../pr-watch/scripts/fixtures/claude-code-review.yml", import.meta.url), "utf8");
  const transition = `on:
  pull_request:
    types: [ready_for_review]
jobs:
  codex-review:
    uses: org/repo/.github/workflows/review.yml@main
`;
  const github = { ref: ref({ requiredApprovingReviewCount: 1 }) };
  const both = requiredReview(t, github, [opened, transition]);
  assert.match(both.stdout, /draft: yes\nafter-create: gh pr ready <n>/);
  const conflict = requiredReview(t, github, [opened.replace("ready_for_review, ", ""), transition]);
  assert.equal(conflict.status, 2);
  assert.equal(conflict.stdout, "");
  assert.match(conflict.stderr, /other\.yml needs ready_for_review.*review\.yml needs opened/);
});

test("workflow filters use the layer's actual base and paths while approval policy uses main", (t) => {
  const workflow = `on:
  pull_request:
    branches: [main, 'feature/**', '!feature/private/**']
    paths:
      - 'src/**'
      - '!src/docs/**'
jobs:
  review:
    if: github.event.pull_request.draft == false
    steps:
      - uses: anthropics/claude-code-action@v1
`;
  for (const [base, changed, draft] of [
    ["release", ["src/a.js"], "yes"],
    ["feature/private/one", ["src/a.js"], "yes"],
    ["feature/one", ["docs/a.md", "src/docs/a.md"], "yes"],
    ["feature/one", ["docs/a.md", "src/a.js"], "no"],
    ["main", ["src/.config/settings.json"], "no"],
  ]) {
    const run = requiredReview(t, { ref: ref({ requiredApprovingReviewCount: 1 }), changed }, workflow,
      "--pr-base", base, "--base-sha", "base123");
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.stdout.includes(`draft: ${draft}\n`), run.stdout);
  }
});

test("a Codex Action uses the configured posting account even in a job named codex-review", (t) => {
  const workflow = `on: pull_request
jobs:
  codex-review:
    if: github.event.pull_request.draft == false
    steps:
      - uses: openai/codex-action@v1
`;
  const github = { ref: ref({ requiredApprovingReviewCount: 1 }) };
  const run = requiredReview(t, github, workflow, "--codex-action-reviewer", "actual[bot]");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /draft: no\nreason: actual\[bot\]/);
  assert.doesNotMatch(run.stdout, /chatgpt-codex-connector/);
  const missing = requiredReview(t, github, workflow);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--codex-action-reviewer/);
});
