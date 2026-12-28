# Trunkr push mode

Trunkr can review each push to a trunk. It keeps a **cursor**, the newest commit it has reviewed up to, and one issue labelled `trunkr`, titled "trunkr · Open findings", with every finding still open from any commit. One review can cover several pushes, so the cursor often jumps past a commit without a review of its own. Its reviews advise and never fail CI.

## Is it on?

```bash
gh api repos/<owner>/<repo>/actions/workflows --jq '.workflows[] | {name, path, state}'
```

Look for `trunkr-push.yml`, or a workflow that calls Trunkr's `review-push.yml`. Record one of these in the contract:

- **`trunkr: on`**: the workflow is `active`, and the open-findings issue exists.
- **`trunkr: off`**: the workflow is missing or disabled. The issue can outlive it. Pass `--no-trunkr`, and say in the brief and the recap that Trunkr reviewed nothing. Turning it on is the user's choice.

## Watch

```bash
node <skill-dir>/scripts/trunkr-push-watch.mjs --repo <owner/name> \
  --sha <slice-sha> [--sha <fix-or-revert-sha>] \
  --check "CI/Check" --wait
```

- `--sha` takes every commit the slice has pushed, oldest first. CI is read on the last one, and findings are matched against all of them.
- `--check` takes the contract's required checks, as `Name` or `Workflow/Name`. Use the second form when two workflows share a job name. The newest run of each workflow counts. `--no-ci` is for a repo with no CI at all.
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

- `ci.state` is `green`, `pending`, `failed`, `none`, or `unresolved` for a check that was cancelled or skipped. `ci.other_failed` lists red checks nobody required.
- `trunkr.actionable` holds Critical and High findings, and Medium ones about correctness, concurrency, security or data. Notes, the rest, and anything passed to `--reject` are in `advisory`.
- `trunkr.cursor`, `trunkr.run` and `trunkr.last_attempt` say where a slow review is.

A finding belongs to these commits when Trunkr blames one of them for it, or when it could blame no commit and one of them is in the range it reviewed.

## Stuck reviews

When CI is green and Trunkr is still `pending` after a full wait, read `trunkr.run` and `trunkr.last_attempt`:

- **Queued, in progress or superseded by a later push:** wait again.
- **`failed:...` or `deferred`:** rerun the Trunkr workflow once with `gh workflow run <file> --ref <branch>`, and wait again.
- **No run for the commit, or it failed again:** check that the workflow is still on. Then handle the slice as a `skipped-gap`: an independent review stands in, and the recap says so.

## Where the state lives

The watcher reads Trunkr's own records: `<!-- trunkr:state {...} -->` in the open-findings issue and on the `trunkr` check of the cursor commit. It trusts the issue only when Trunkr's bot wrote it and was the last to edit it, and otherwise uses the check. State too large for one record is split across issue comments and verified by its digest. The format is `src/push-record.ts` in the Trunkr repo.
