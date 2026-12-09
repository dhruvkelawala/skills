---
name: fast-ci
description: Use for /fast-ci, "speed up CI", "make CI faster", "audit CI", or when a repo's CI is slow. Audits the last 150 runs into waiting, setup and running at p50 and p95, hits strict speed budgets (PR under 1 minute at p50 and under 2 at p95) without hiding failures or dropping checks, ships one small PR per change with real before-and-after numbers, and batches account, secret or billing items with monthly cost. `/fast-ci audit` only measures.
---

# Fast CI

Make this repository's CI as fast as possible without letting it lie. Target: a PR gets its result in under 1 minute at the median and under 2 minutes at p95.

- `/fast-ci`: audit, then ship small PRs until the budgets are met or only user-owned blockers remain.
- `/fast-ci audit`: run step 1 and report. Change no files.

## Rules that outrank speed

These three rules hold on every change:

1. **Full suite before main.** The full suite runs before anything reaches `main`, in a merge queue. Test selection only narrows PR feedback.
2. **Never hide failures.** No retries, wider timeouts or skipped tests. A check that needs a retry has a bug; find and fix it.
3. **Never check less.** Lint rules and required checks only stay or grow.

## Perf loop

perf, hillclimb and fast-ci carry this same section, because Antigravity reads no global `AGENTS.md`. Keep the three copies identical.

**Where it runs.** The loop runs on the `perf-loop` job in the models file, `models.json` in the real directory that holds this skill's folder (`cd -P <this skill's folder>/.. && pwd`), through [model-policy](../model-policy/SKILL.md). A thread launched for this work starts on that job. When this thread runs on another model and the user named none for this run, start the loop, meaning this skill's measuring and changing steps and the distill check below, as one `delegate_task` child on the `perf-loop` entry and report its result. Changes an Antigravity model wrote count as Antigravity work when they are reviewed or verified later, as [model-policy](../model-policy/SKILL.md) says, so the loop's report and the body of any PR it opens name the `perf-loop` job and the model that ran it. A model the user names for the run replaces the job.

**Hang guard.** Run each command below with a hard timeout: `perl -e 'alarm shift; exec @ARGV' <seconds> <command>`, which works on stock macOS, or the shell tool's own timeout when its limit reaches that long.

| Command | Timeout (seconds) |
| --- | --- |
| `xctrace` | 900 |
| `instruments` | 900 |
| Simulator boot: `simctl boot`, `simctl bootstatus` | 300 |
| Device profilers: `devicectl`, `simpleperf`, `perfetto` | 900 |

A timed-out command is a failed command. Record its error, stop what it left running, such as a recording or a simulator this loop booted, and carry on with the next step or idea. When another command hangs a loop, add its row here, in all three skills.

**No caps or check-ins.** No iteration cap, no max-iteration stop rule, and no check-in or question to the user during the loop. It ends only on this skill's own finish condition. The hang guard is the only guardrail.

**Distill a big win.** Note the commit the loop starts from before its first change. When the loop ends with kept changes, check their combined diff once: `git diff --shortstat <loop start> <last kept commit>` for its size and `git diff --name-only <loop start> <last kept commit>` for its paths. A change that ships as its own PR is checked on that PR's diff instead, once, before the PR opens. When the diff changes more than about 1,000 lines, or touches crypto, auth, storage or public-release code such as signing, release workflows or published package contents, start the `distill` job at once, without asking. The thread that ran the loop runs this check and starts it; a parent that delegated the loop passes the result on and starts none. It is one fresh `delegate_task` child with `isolation: "worktree"`, given the loop's start commit, the win's commits, the measuring command with its before and after numbers, and the gate. It rewrites the win as small branches, each mergeable on its own as one PR, each with its own measured number and a green gate. The distilled branches replace the raw win in the report, and the raw commits stay on their own branch for reference. A smaller win that touches none of those areas goes straight to normal review.

## 1. Audit

Pull the last 150 completed runs and split every job into `waiting`, `setup` and `running`, at p50 and p95. Use the bundled script:

```bash
node <this skill's folder>/scripts/audit-ci.mjs [--workflow <file-or-id>] [--event pull_request] [--limit 150]
```

The script reports per-workflow wall times (from attempt 1 on retried runs, with reruns shown separately) and splits every job into `waiting`, `setup` and `running` at p50 and p95, ranking the biggest per-job budget overrun first. When multiple required checks gate a PR, verify the end-to-end PR target (under 1 minute at p50, under 2 minutes at p95) against the last required check on real PRs rather than a single workflow alone. Pass `--json` to print the structured report and `--save-raw <path>` to save the fetched runs for offline re-slicing with `--from-file`. Also record the current monthly CI runner spend from workflow minutes and runner pricing (or note when billing data requires an account admin).

Rank the buckets by how far each exceeds its budget and fix the biggest bucket first.

**Complete when:** every job has measured p50 and p95 values for `waiting`, `setup` and `running`, baseline PR p50/p95 and cost are recorded, and the biggest bucket is named. `/fast-ci audit` stops here and reports.

## 2. Hit the budgets

Work down the biggest bucket first. Every budget below is a hard target:

- **Waiting, under 5 seconds.** Move every job off GitHub's hosted runners to Blacksmith and keep machines warm. Cancel a branch's in-progress run when a new commit lands (`concurrency` with `cancel-in-progress: true` on PR branches, keeping `main` and merge-queue runs uncanceled).
- **Setup, under 15 seconds.** Bake the toolchain into the runner image. Push PR cache hits above 95% by seeding caches from `main`, and cache `node_modules` itself. Keep private dependencies out of caches that fork PRs can read; on public repos or repos with private packages, seed shared caches only with public dependencies and keep private packages in storage untrusted PR jobs cannot read. Use a blobless clone (`filter: blob:none`).
- **Slowest job, under 35 seconds.** No required job waits on another; remove `needs:` chains between required checks.
- **Shape.** Run lint, typecheck, build and tests in parallel. Fold the small checks into one job that lists every failure instead of stopping at the first.
- **Lint, under 1 second.** `bun lint`, reading the existing `.oxlintrc.json`. Turn on every rule you can.
- **Format, under 1 second.** `bun fmt`.
- **Typecheck, under 5 seconds.** `bun check` on TypeScript 7.
- **Tests, under 30 seconds per shard.** `bun test`. Test files keep their `vitest` imports. Isolate modules, not processes, reset state after every file, and run in random order to flush out leaks.
- **Install and scripts.** `bun`. Delete npm, yarn, pnpm, Prettier, ESLint, oxlint, Vitest and Jest. If a tool only exists in a canary, pin that exact canary.
- **Shards.** Buy cores before shards, match workers to cores, and give each shard its own throwaway database. Split any test file over 20 seconds. Balance shards from file times that `main` records on every full run, and prove the shards together ran every file.
- **Selection.** On PRs, run only the tests the diff can reach, and list the inputs that rerun everything (such as config, lockfiles, schema, shared fixtures and workflow files). Then hide a real change from selection on purpose on a test commit and confirm CI goes red before removing that test commit.
- **Fewer tests, on evidence.** For two weeks, log every test failure you fix as a caught regression or a change detector. Delete the files that only detect change and ban their patterns in `AGENTS.md`. Never delete tests for authorization, privacy, migrations or concurrency.
- **Local, under 9 seconds.** `hk` hooks. Pre-commit formats and lints staged files; pre-push runs the same check as CI. Enforce this with a hook, not a line in `AGENTS.md`, because agents skip steps.
- **Keep it fast.** Fail any job that exceeds its budget (measure elapsed seconds in the job, because GitHub's `timeout-minutes` rounds to whole minutes).

## 3. Tool switch gate

The tools above are defaults for JavaScript and TypeScript repositories; keeping an old tool requires a measured reason. Repositories in other languages keep their native toolchain for the same reason while keeping every runner, setup, shape, sharding, selection, hook and budget rule.

Before each switch:

1. Run the old tool and the new tool side by side on the current tree.
2. List every error, rule, warning or test the new tool misses.
3. Close each gap, or record the measured reason the old tool stays. Never drop coverage silently.

**Complete when:** every switch has a recorded side-by-side comparison and zero unaddressed coverage regressions.

## 4. Ship one small PR per change

1. Do everything you can without the user first: workflow edits, blobless clones, concurrency cancellation, job flattening, `bun` / TypeScript 7 / `hk` migrations, sharding, selection, budget checks and test-failure logging setup.
2. Ship **one small PR per change**. Each PR includes real before-and-after numbers from actual CI runs, plus the side-by-side diff for any tool switch and the red-CI proof for test selection.
3. Collect anything that needs an account, a secret, org permissions or a bigger bill (such as Blacksmith runners, larger core counts, warm pools or merge-queue org settings) into **one single list** with expected monthly cost instead of stopping to ask one item at a time.

**Complete when:** every self-service change has its own PR with real run timings, and any external requirement is consolidated into one costed list.

## 5. Report

End with total CI time and cost, before and after, followed by shipped PRs and the single blocker list:

```md
Total CI time: PR p50 <before> -> <after> (target < 60s), PR p95 <before> -> <after> (target < 120s).
Buckets (worst job p50): waiting <before> -> <after>, setup <before> -> <after>, running <before> -> <after>.
Monthly CI cost: <before> -> <after> (or estimate and assumptions).

PRs shipped:
- <PR URL>: <one-line change>, <before> -> <after> from real runs.

Kept old tools (if any):
- <tool>: <measured reason>.

Needs your action (account, secret or billing):
- <item>: <what is needed>, expected impact <seconds saved>, expected cost <$/month>.
```
