---
name: hillclimb
description: Use for /hillclimb, or a request to keep improving one score toward a target, such as speed, a critic or eval score, a pass rate, or a size. Makes one change per attempt, keeps or reverts it, and logs every attempt. `/hillclimb resume` continues from the log. For one slow path use perf.
---

# Hillclimb

Raise one score toward a target in small measured attempts. Each attempt makes one change, scores it, and keeps or reverts it before the next one starts.

## 1. Set up and start

Take the thing to improve, the score, the target, and the gate from the request. A bare `/hillclimb` works on the thing discussed last. Fill any gap with a default:

- Score: what the user named. Otherwise runtime for a slow path, pass rate for a flaky suite, or a critic's 0 to 10 rating for something judged by eye.
- Target: 10% better than the baseline.
- Gate: the checks that must stay green. These are the project's tests, or for an artifact, that it still builds and renders.

Post the thing, score, target, and gate in one line, then start. The user changes them by replying, so the loop runs without waiting for approval.

Fix the scoring method and use it for every attempt:

- A measured score, such as time, size, pass rate, or an eval, comes from one command. For a performance score, load the perf skill, answer its benchmark checklist for this command before you rely on it, and try ideas in its cheapest-first order.
- A taste score comes from a critic: a helper (see Helpers) that did not make the change and scores the artifact against a short written rubric. A score the user gives overrides the critic's, as step 3 explains.

Score the baseline 3 times, or 5 times for timings, and note the median and the range. An attempt counts as better only when it beats the best kept score by more than that range.

Open the log at `.hillclimb/<task>/log.tsv`. Add `.hillclimb/` to the file that `git rev-parse --git-path info/exclude` names, so git ignores it. Write one row per attempt:

```tsv
id	hypothesis	change	before	after	verdict	judge	commit	note
```

**Done when** the one-line setup is posted, the baseline has a median and a range, the gate is green, and the log has a baseline row.

## 2. Loop

For each attempt:

1. Read the log, then pick one idea that names a cause you measured or saw, such as "the chin looks flat because the light comes from straight ahead". Skip ideas the log already rejected unless you have new evidence.
2. Make that one change. Hand it to a helper (see Helpers), and read the diff.
3. Score it with the same method and run the gate.
4. Keep it when it beats the best kept score by more than the range, the gate is green, and the gain is worth any added complexity. Commit only its files. Otherwise revert it in full.
5. Log the row, kept or reverted.

After three rejects in a row, change approach: reread the code or the artifact, try a bolder idea, or combine two near misses into one attempt. When the user steers mid-loop, for example "keep it simple but better looking", log the steer as a note, apply it to every later idea, and keep going.

**Done when** every attempt has a logged verdict and either a commit or a full revert.

## 3. Checkpoints for taste scores

When a critic gives the score, post the best kept version at checkpoints: after the baseline, after every third attempt, when the critic's score first reaches the target, and at the end. Show it as a screenshot, a rendered page, or a link, with the critic's score. Ask nothing and wait for nothing; keep working.

A score the user gives overrides the critic's. Log it with judge `user`. When it differs from the critic's by more than one point, give the critic the user's score and words as a calibration example before the next attempt. Count the target as met on the user's score when they gave one, and otherwise on the critic's.

**Done when** every checkpoint has posted the artifact and every score the user gave is in the log.

## 4. Stop and report

Stop when the target is met or the remaining ideas cost more than they are likely to gain. There is no attempt budget. Run `/verify`, or the project's checks, at the final commit. Keep the commits local until the user asks to publish.

```md
Hillclimb: <score> <baseline> to <final>, target <target>. Stopped: <target met | stalled>.
Attempts: <n> run, <k> kept. Kept: <one line per change, with its commit>.
Log: <path>. Next idea: <the best one left>.
```

For a taste score, show the final artifact with both the critic's and the user's score.

**Done when** the report is posted, you measured the final score at the last commit, and every attempt is in the log.

## Resume

`/hillclimb resume` reads the log, checks that the last kept commit is HEAD, finishes or reverts any half-done attempt, and continues at step 2.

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

## Helpers

Hand work to a native subagent on the thread's model. With no subagent available, do it yourself and say so.

## Attribution

Adapted from pstack by Lauren Tan (MIT), cursor/plugins@e5a8186. Upstream license: [LICENSE](LICENSE).
