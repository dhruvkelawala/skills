# Trunkr push mode

Trunkr can review each push to a trunk. It keeps a **cursor**, the newest commit it has reviewed up to, and one issue labelled `trunkr`, titled "trunkr · Open findings", with every finding still open from any commit. One review can cover several pushes, so the cursor often jumps past a commit without a review of its own. Its reviews advise and never fail CI.

## Is it on?

```bash
gh api repos/<owner>/<repo>/actions/workflows --jq '.workflows[] | {name, path, state}'
```

Look for `trunkr-push.yml`, or a workflow that calls Trunkr's `review-push.yml`. Read the workflow for a repository variable that pauses it, such as `TRUNKR_ENABLED`, and check its value with `gh variable list`. Record one of these in the contract:

- **`trunkr: on`**: the workflow is `active` and not paused, and the open-findings issue exists. When the issue's author is another bot than `trunkr-review`, pass its name as `--trunkr-app`.
- **`trunkr: off`**: the workflow is missing, disabled or paused. The issue can outlive it. Pass `--no-trunkr`, and say in the brief and the recap that Trunkr reviewed nothing. Turning it on is the user's choice.

## Watch

```bash
node <skill-dir>/scripts/trunkr-push-watch.mjs --repo <owner/name> \
  --sha <slice-sha> [--sha <fix-or-revert-sha>] \
  --check "CI/Check" --wait
```

- `--sha` takes every commit the slice has pushed, oldest first. CI is read on the last one, and findings are matched against all of them.
- `--check` takes the contract's required checks, as `Name` or `Workflow/Name`. Prefer the second form: it tells apart two workflows that share a job name, and shows when a workflow ended without running the job. The newest run of each workflow counts. `--no-ci` is for a repo with no CI at all.
- Without `--wait` it reads once. With it, it polls every 60 seconds for up to 45 minutes, and backs off when GitHub limits it.

A wait is longer than most foreground commands may run. Start it in the background with a command timeout above `--timeout-seconds`, call `t3_background_wait` when in T3, and end the turn; the finished command wakes the thread. Without background commands, repeat it in the foreground with `--timeout-seconds 540`. When a wait times out, read the result and start another.

It prints one JSON object. Exit 0 is `clean` or `not-enrolled`, 1 is `pending`, and 2 needs action or is an error on stderr.

| Status | Meaning |
| --- | --- |
| `ci-failed` | A required check failed. It returns at once, before Trunkr is read, so `trunkr` is null. |
| `pending` | CI or Trunkr has not finished. `reason` says which. |
| `findings-open` | CI is green, and these commits have `actionable` findings. |
| `baseline-lost` | Trunkr lost its place or its stored findings, so silence proves nothing. |
| `skipped-gap` | Trunkr passed these commits without reviewing them. |
| `not-enrolled` | CI is green, and Trunkr does not review this trunk. |
| `clean` | CI is green, and Trunkr reviewed every commit with nothing actionable left. |

- `ci.state` is `green`, `pending`, `failed`, `none`, or `unresolved` for a check that was cancelled, skipped or never created by a finished workflow. `ci.other_failed` lists red checks nobody required.
- `trunkr.actionable` holds Critical and High findings, and Medium ones about correctness, concurrency, security or data. Notes, the rest, and anything passed to `--reject` are in `advisory`.
- `trunkr.cursor`, `trunkr.run` and `trunkr.last_attempt` say where a slow review is.

A finding belongs to these commits when Trunkr blames one of them for it, or when it could blame no commit and one of them is in the range it reviewed.

## When it stays pending

**CI.** Read the workflow file and its run for the commit.

- **Cancelled:** rerun the job once, and wait again.
- **The workflow failed to start, or failed before creating the job:** treat it as `ci-failed`.
- **The workflow ran without a job of that name:** correct the name from the run's job list, and watch again.
- **Skipped, or no run at all:** a path filter, an `if:` or `[skip ci]` left this commit out. Start the workflow with `gh workflow run <file> --ref <branch>` when it allows that and the commit is still the trunk's newest. Otherwise record why the check does not apply, and watch again with the checks that do, or `--no-ci` when none do.
- **Anything else, or cancelled twice:** stop as `blocked` and name the check.

**Trunkr,** once CI is green. Read `trunkr.run` and `trunkr.last_attempt`.

- **Queued, in progress, or replaced by a later push's run:** wait again.
- **Anything else,** such as a failed or deferred attempt, a run that ended without moving the cursor, unreadable findings, or no run for the commit: check that Trunkr is [still on](#is-it-on), run its workflow once with `gh workflow run <file> --ref <branch>`, and wait again. When that changes nothing, treat the slice as a `skipped-gap`: an independent review stands in, and the recap says so.

## Where the state lives

The watcher reads Trunkr's own records: `<!-- trunkr:state {...} -->` in the open-findings issue and on the `trunkr` check of the cursor commit. It trusts the issue only when Trunkr's bot wrote it and was the last to edit it, and otherwise uses the check. State too large for one record is split across issue comments and verified by its digest. The format is `src/push-record.ts` in the Trunkr repo.
