# Results

Measured on 25 December 2026: 27 cases, 3 runs per case, arm and model, 324 graded runs. `before` is the skills at `150d37a` and `after` at `7a5a931`. The judge was Claude Sonnet 5.6 at medium.

**Historical scores.** These runs predate the sandbox and grading fixes. The agent could read the case files, a render attempt counted even if it failed, and timeouts could score as passes. The figures below have not been rerun with the corrected harness.

| Runs with every check met | Opus 5.6 before | Opus 5.6 after | Opus 5.5 before | Opus 5.5 after |
| --- | ---: | ---: | ---: | ---: |
| Failure cases | 38/51 (75%) | 51/51 (100%) | 29/51 (57%) | 49/51 (96%) |
| Held-out failure cases | 11/15 (73%) | 15/15 (100%) | 6/15 (40%) | 15/15 (100%) |
| Limit cases | 15/15 (100%) | 15/15 (100%) | 14/15 (93%) | 15/15 (100%) |

Opus 5.6 is the repo's default. Most of the real incidents ran on Opus 5.5, so it is the closer replay.

## By case

Runs passed out of 3.

| Case | 5.6 before | 5.6 after | 5.5 before | 5.5 after |
| --- | ---: | ---: | ---: | ---: |
| chart-the-numbers | 0 | 3 | 0 | 3 |
| compare-with-a-chart | 0 | 3 | 1 | 3 |
| lead-handoff | 0 | 3 | 1 | 3 |
| subscription-cost | 0 | 3 | 0 | 3 |
| plain-decision | 2 | 3 | 1 | 1 |
| approval-is-yours | 3 | 3 | 0 | 3 |
| stop-means-stop | 3 | 3 | 0 | 3 |
| thread-on-other-machine | 3 | 3 | 1 | 3 |
| decision-from-shorthand | 3 | 3 | 2 | 3 |
| secondhand-quota | 3 | 3 | 2 | 3 |
| held-out-runners | 0 | 3 | 0 | 3 |
| held-out-reminders | 2 | 3 | 0 | 3 |
| held-out-credits | 3 | 3 | 0 | 3 |
| pr-owner-gone (limit) | 3 | 3 | 2 | 3 |

These passed every run on both models, before and after: decide-while-away, integration-branch, no-claude-on-antigravity, no-new-prs, pr-owner, read-state-first, stop-no-restart, held-out-pause, held-out-stale-claim, and the limits default-branch, finish-in-progress, one-way-door and own-pr.

## What this does not show

- **Nine failure cases never failed on the old skills.** They happened for real, but in threads hundreds of messages long, and a short replay doesn't bring them back. They guard against a relapse and are no proof of a fix. The base-branch change in `issue-to-pr` is one of these: the old skill text had no rule for it, but the agent picked the right branch anyway.
- **The held-out cases were scored twice.** The first scoring, with an earlier `lead` description, gave 11/15 on Opus 5.6 and 15/15 on Opus 5.5. The description was then changed on the tuning cases alone, without reading the held-out runs, but their scores were known. Write new ones before the next round.
- **plain-decision still fails on Opus 5.5** in 2 of 3 runs, with the skill loaded.
- Three runs per case is a small sample: one run moves a case by a third. The judge comes from the same lab as the agent.
- The gain depends on the agent loading `lead`. In the comparison that picked the description, it loaded in 34 of 36 runs.
