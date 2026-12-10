---
name: distill
description: Use for /distill, or when a big or sensitive change (over about 1,000 changed lines, or touching crypto, auth, storage or release code) should become small PRs that each merge on their own. Rewrites it as slice branches, each with a green gate and, for a perf win, its own measured number. perf, hillclimb and fast-ci start it after a loop's big win.
---

# Distill

Rewrite one big change, the **raw branch**, as **slices**: small branches, each one idea, each mergeable on its own as one PR. The raw branch stays as it is, for reference.

- `/distill <PR, branch or commit range>`: distill that change.
- `/distill check <PR, branch or commit range>`: run "When to distill" and report. Change nothing.

## When to distill

Measure the change once against the commit it starts from: `git diff --shortstat <base> <head>` for its size and `git diff --name-only <base> <head>` for its paths. Distill when it changes more than about 1,000 lines, or touches crypto, auth, storage or public-release code such as signing, release workflows or published package contents. A smaller change that touches none of those areas goes straight to normal review. When the user types `/distill`, it distills the change even below these limits.

## Where it runs

It runs on the `distill` job in the models file, `models.json` in the real directory that holds this skill's folder (`cd -P <this skill's folder>/.. && pwd`), through [model-policy](../model-policy/SKILL.md), in a fresh worktree. A thread already on that job with its own worktree runs it there. Any other thread starts it as one `delegate_task` child on the `distill` entry with `isolation: "worktree"`, passes it the inputs below, and reports its result. A model the user names for the run replaces the job.

## Inputs

- **Base and head**: the commit the change starts from and its last commit. For a PR or branch, base is `git merge-base <target branch> <head>`, never the target's tip, which has moved on; for a perf loop, the loop's start commit and last kept commit.
- **Gate**: the checks every slice must pass. The caller names them; otherwise use the repo's own checks as [verify](../verify/SKILL.md) finds them.
- **Measurement**, for a perf win: the measuring command with its before and after numbers. Run a command listed in the hang guard table in [perf](../perf/SKILL.md) under its timeout there.

## Steps

1. **Read the raw branch.** Read the whole diff from base to head and the commit messages. Name a branch at head, `distill/raw-<topic>`, when nothing else points there. **Done when** every changed file has been read and the raw branch has a name.
2. **Plan the slices.** Group the diff by idea: one fix, one refactor, one moved module, one dependency bump. Each slice is small enough to review in one sitting, about 400 changed lines or fewer, and a mechanical change such as a rename or a format pass is its own slice whatever its size. Sensitive code (crypto, auth, storage, release) always gets its own slice, never mixed with other work. Order the slices so each builds on base alone where it can. A slice that needs another branches from it, and the plan says which one. Drop a change only when the measurement shows it adds nothing, and list it. **Done when** every hunk of the diff belongs to exactly one slice or the dropped list.
3. **Build each slice.** Make `distill/<topic>-<n>-<idea>` from base, or from the slice it needs, and bring that slice's hunks over with `git checkout <raw branch> -- <path>` or `git restore -p --source <raw branch>`, editing by hand where one file holds hunks from two slices. Write a commit message that says what the slice does and why, in the repo's commit style. Run the gate. For a perf win, run the measuring command against the slice's parent and the slice, the same number of times as the original measurement. **Done when** every slice branch exists, its gate is green, and for a perf win it has its own before and after numbers.
4. **Check that the slices add up.** Merge every slice into a scratch branch from base, then run `git diff <scratch> <raw branch>`. For a perf win, measure the scratch branch too. Delete the scratch branch. **Done when** the diff is empty or each line of it is on the dropped list, and the combined number matches the raw win within the original measurement's noise.

## Report

One table, a row per slice in merge order:

| Branch | Idea | Lines | Needs | Gate | Before → after |
| --- | --- | --- | --- | --- | --- |

Then the raw branch, the dropped list with the measurement behind each drop, and the combined number next to the raw win. Leave the slice branches local; the caller or the user pushes them and opens the PRs. When the raw change was a PR, say it can close in favour of the slices once they open.
