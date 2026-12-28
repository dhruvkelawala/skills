# Integration

`scripts/integrate.py` owns the Git transaction for one slice. It needs Python 3 and Git, on macOS or Linux. It proves that a commit passed the checks you gave it and landed. CI, review and the product's behaviour are proved elsewhere.

## Before the first push

```bash
gh api repos/<owner>/<repo>/branches/<branch> --jq '{protected, protection}'
gh api repos/<owner>/<repo>/rules/branches/<branch> --jq '[.[] | {type, parameters}]'
gh api repos/<owner>/<repo>/branches/<branch>/protection   # only when `protected` is true
```

A `pull_request`, `merge_queue` or `required_status_checks` rule, or `required_pull_request_reviews`, means the trunk takes no new commits directly, even when this account could bypass it. GitHub accepts a commit under required status checks only once they have passed on it somewhere else. Take the names of the CI checks to watch from the workflows that run on a push to the trunk.

## Choose the checks

Read the pre-push hook before trusting it: `git rev-parse --git-path hooks/pre-push`, then `lefthook.yml`, `.husky/` or whatever it calls. Git runs the hook during the helper's push, so passing the same command as `--check` runs it again.

| The repo | Flags | Full check runs per publish |
| --- | --- | --- |
| No useful hook | `--check '<argv>'` for each required check | 2: the base, then the slice |
| No useful hook, and the base is known green | `--check ... --skip-baseline` | 1: the slice |
| The hook runs every required check | `--trust-push-hook --skip-baseline` | 1: the hook, on the pushed commit |
| The hook runs some of them | `--trust-push-hook --skip-baseline`, and `--check` for the rest | 1 of each |

- **Baseline.** By default the helper first runs setup and checks in a fresh checkout of the base. That shows the recovery setup works before anything is pushed. Skip it once CI is green on the base and the setup commands are known to work in a fresh checkout.
- **`--trust-push-hook`** makes `--check` optional. It refuses when there is no executable hook, or when a known hook manager would run nothing: `HUSKY=0`, `LEFTHOOK=0`, `LEFTHOOK_EXCLUDE`, or a lefthook hook with no config or no lefthook. It cannot see what the hook runs, so that judgement is yours. A lefthook `command` with a `files` or `glob` filter can skip itself and still pass.
- **`--prepare`** sets up a fresh checkout, such as a dependency install. Recovery runs in one, so pass it there whenever the checks or the hook need setup, even when publishing did not.
- **`--timeout`** bounds each check, and the push together with its hook. The default is 1800 seconds.

Commands are JSON argv arrays, not shell source, and are stored in the receipt, so keep secrets out of them.

## Publish

The worktree is clean and its `HEAD` is one commit on `--base`. Keep the receipt outside the repo.

```bash
python3 <skill-dir>/scripts/integrate.py publish \
  --repo <worktree> --branch main --base <base-sha> \
  --receipt ~/.agent/issue-to-main/<repo>/<issue>/slice-1.json \
  --trust-push-hook --skip-baseline
```

```bash
# Without a hook
  --prepare '["npm","ci"]' --check '["npm","test"]' --check '["npm","run","typecheck"]'
```

A receipt belongs to one clone, destination, slice and set of checks. The same command resumes it, and a rebased or repaired slice takes a new one.

| Exit | Meaning |
| --- | --- |
| 0 | The commit is in the remote's history. |
| 1 | A check, the hook or Git failed. The message names the log. |
| 2 | Refused: the trunk moved, the tree is dirty, another integration holds the lock, or an argument is wrong. |

## Recover

Pass the slice's receipt, the same `--check` and `--trust-push-hook` flags, the setup a fresh checkout needs, and the evidence:

```bash
python3 <skill-dir>/scripts/integrate.py recover \
  --repo <worktree> --branch main --receipt <slice receipt> \
  --trust-push-hook --prepare '["npm","ci"]' \
  --reason '<failed CI URL and the failure>'
```

It reverts the slice in a temporary worktree at the current trunk, checks the revert there and pushes it from there, so the hook sees the revert. Later commits stay. When follow-up fixes sit on top of the slice, recover them newest first, each with its own receipt.

A conflict, a failed check or a moved trunk leaves the trunk alone and records `recovery-blocked`. Read the log, fix the cause and run it again. A revert that already landed is reported, never repeated.

## Tests

```bash
python3 -m unittest discover -s <skill-dir>/scripts -p 'test_*.py'
node --test <skill-dir>/scripts/trunkr-push-watch.test.mjs
```

The integration tests push to throwaway local remotes, and the watcher's use fixtures. Neither touches a live repository.
