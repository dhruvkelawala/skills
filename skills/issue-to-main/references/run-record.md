# Run record

The owning thread alone writes `~/.agent/issue-to-main/<repo>/<issue>/record.md`. Receipts and logs sit beside it. Helpers return reports.

The header is the lines before the first blank line, rewritten in place. Only `repairs.mjs` changes `repairs`.

```md
issue: <URL>
repo: <owner/name>
trunk: <remote>/<branch>, direct pushes allowed: <how you know>
lane: light | full
stage: contract | building | watching | recovering | complete | blocked: <reason>
base: <trunk SHA the current slice starts from>
repairs: 0/10
trunkr: on | off: <why>

## Contract

Scope: <paths and behaviours, and what is out>
Checks: <integrate.py flags, setup commands, what the hook runs>
CI: <required check names, as Workflow/Name>
Human gates: <gates the project requires, or none>
Recovery: <what a code revert leaves undone, and who decides>

Acceptance criteria:
1. <outcome>
   surface: <surface>. capture: <capture>

Risks:
1. <risk>
   test: <seam> | drive: <steps> | accepted: <why it can't be proven first>

Slices:
1. <the smallest change that can ship alone>

## Slice 1

- base, commit, receipt: <SHA, SHA, path>
- red: <failing assertion>   green: <passing summary>
- review: <who reviewed what, findings and outcomes>
- CI: <SHA, check, result, link>
- trunkr: <cursor SHA; each finding's key, severity, and fixed in <sha>, rejected: <reason> or advisory>
- recovery: <failure and its link, revert SHA, result, time the trunk was red>
- evidence: <links and the SHA they were captured at>
```

Update `stage` when it changes. Keep failed attempts.

## Brief

    Building #<n> on <trunk>: <issue title>

    What it's about: <one or two sentences on the problem, as a user sees it>

    Plan:
      1. <slice, in order>
      ...

    Checks: <before the push> · CI: <names> · Trunkr: <on | off> · Lane: <light | full>
    Couldn't prove before pushing: <each accepted: risk, or nothing>

## Recap

    <#n is done | blocked: reason>, with <count> commits on <trunk>.

    - Built: <what changed, as a user sees it>
    - Commits: <linked SHAs, reverts included>
    - Caught: <CI failures and findings, before and after pushing, and what happened to each>
    - Not reviewed by Trunkr: <commits and why, or nothing>
    - Evidence: <link to the issue comment>
    - Couldn't check: <accepted risks and anything else, or nothing>
    - Next: <the one thing to do next>

Say when the work is on the trunk but not deployed.

## Resume

Read the record, resolve the destination again and compare it, then fetch. Work out from Git and the receipts what is really on the trunk, and continue at the recorded stage:

- **`contract`, `building`:** keep the work, and move it onto the current trunk when that moved.
- **`watching`:** confirm the commit is on the trunk, and run the watch again.
- **`recovering`:** run the same `recover` command. It finds a revert that already landed. Then watch it.
- **`blocked`:** continue once the blocker is gone. "More" for a budget stop is `repairs.mjs more <record> [--problem <key>]`.
- **`complete`:** report it. New work needs its own invocation.

A receipt at `pushing` or `reverting` means the answer was lost. Run the same command again before anything else.
