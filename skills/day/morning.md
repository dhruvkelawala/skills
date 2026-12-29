# Morning report

The morning report puts the day's moves in one compact message: the builds to start, the PRs waiting on review, and what happened overnight. It runs as `/day morning`, which the [10:00 scheduled task](#schedule-the-1000-report) sends every day. The user reads it on a phone as often as at a desk.

`<skill-dir>` is the folder holding this file, and `<skills-dir>` is the real directory holding it (`cd -P <skill-dir>/.. && pwd`). For GitHub calls, stay within the shared [API limits](../pr-watch/references/github-api.md) and keep using the queue and morning scripts for selection and ordering.

Always link each thread using the exact `link` T3 returns (carrying its environment ID), link each issue or PR by its GitHub URL, and never link a local file or localhost.

## 1. Start the first review's prep

The report posts with the review queue's first PR already prepped, so its review can start at once. Its reviewers and guide take minutes, so start them first.

1. Run `node <skill-dir>/scripts/morning.mjs --repos`, which auto-discovers active repositories from 14-day GitHub activity and applies `~/.agent/day/repos.txt` overrides, printing `{ tracked, discovered, pinned, dropped, weekendSkipped, trunk }`. Keep `tracked` and `trunk`. When it exits with code 2, keep its error for step 2 and skip filtering the queue by it.
2. Run `node <skills-dir>/pr-review/scripts/queue.mjs` without `--repo`, and keep only entries whose `repo` is in `tracked` (case-insensitive). When the queue is empty, go to step 2.
3. Take the first entry. Its prep record is `$HOME/.agent/pr-review/<repository name>/<number>.md`. When that record already names the entry's `head`, the PR is prepped.
4. Otherwise start its prep exactly as [pr-review's background prep](../pr-review/references/background-prep.md) does: one async `delegate_task` child on the `teammate-prep` job in `<skills-dir>/models.json`. Keep its `taskId`.

**Complete when:** `repos` and the queue are read, and the first PR is prepped or its prep child is running.

## 2. Gather the rest

While the prep runs, gather each source in parallel where possible:

1. **The GitHub lists.** Run `node <skill-dir>/scripts/morning.mjs`. It prints `{ repos, builds, almostReady, active, stale, lateComments, errors }`. Any section that failed to read is `null` with its reason in `errors.<section>`: render that section's explicit error line instead of dropping all sections or showing it as empty. When the script exits with code 2 (auth/config failure or every section failed), render one explicit error line in place of the GitHub sections.
2. **Stopped last night.** Read the newest [night record](SKILL.md#the-night-record) in `~/.agent/day/` written in the last 24 hours on this host (schedule `/day morning` on the same always-on host that runs goodnight so it sees the record). For each line under `## Stopped`, parse `environmentId` and `threadId` from its `t3-thread://v2/<environmentId>/<threadId>` link (omitting `environmentId` for self or legacy `v1` links) and call `t3_thread_read`. A run in `recentRuns` requested after the line's stop time means it already restarted, so omit it.
3. **Fleet strain.** Call `t3_environment_links`, then `t3_environment_read` in parallel for self and every reachable linked environment. Flag any host with `machine.diskFreeGb < 50`, `machine.pressure.memory !== "none"`, or `machine.pressure.disk !== "none"`. Record any unreachable or expired linked environment as an explicit failed-read line. Run `node <skill-dir>/scripts/strain.mjs` (timeout >= 6 min) locally only when the local host crosses that threshold or local `t3_environment_read` failed, so low-disk or memory-pressure lines include the biggest folder or app.
4. **Progress pages.** For each tracked repository with a local checkout in `t3_project_list` (following `nextCursor` until null), read its default branch via `gh api repos/<owner>/<repo> --jq .default_branch`, fetch `origin <branch>`, and try `git -C <workspaceRoot> archive origin/<branch> .agents/skills/progress-report | tar -x -C <folder>`. When that succeeds, follow `<folder>/.agents/skills/progress-report/SKILL.md` with `<workspaceRoot>` as cwd and keep the page, or keep its error for one line in the report.
5. **Short reasons.** Write a few-word reason for each listed item: for builds, what it unblocks or its age; for almost-ready issues, the first gap; for open PRs, their `checks`, `review`, `conflicts` (`null` means `"conflicts unknown"`) and `draft`; for late comments, what the comment asks.

**Complete when:** you hold the GitHub sections (or per-section/total error lines), active stopped lines, fleet strain and unreachable-host lines, and each tracked project's progress page or error.

## 3. Post the report

1. If step 1 started a prep child, wait for it with `task_status`. If it failed, prep the PR yourself with pr-review's steps 1 and 2.
2. Confirm the prep record names the PR's head and read the guide with `read_pull_request_guide`. While `Running`, wait a minute and check again; after about 10 minutes, or when guides are off or `Failed`, note why it has no guide.
3. Show each progress page from step 2 with `html_preview` then `html_render` before the reply.
4. Post the report with **at most 10 numbered lines total**, numbered in one sequence `1..N`, collapsing everything else into counts so every item in scope is either listed or counted. Fill the 10-line budget in priority order:
   1. **Review queue** (up to 2, always including #1 prepped)
   2. **Builds to start** (up to 3)
   3. **Late comments** (up to 2)
   4. **Stopped last night** (up to 2)
   5. **Your open PRs** needing attention — failing checks, changes requested, conflicts, or approved ready to merge (up to 2; collapse healthy pending/passing PRs into a count line)
   6. **Almost ready** (up to 1) and **Going stale** (up to 1) only if slots remain under 10; otherwise show each as one count line.

````md
Morning. 15 ready to build, 2 PRs wait on review, 1 run stopped last night.

### Review queue

1. [app#7: Retry fetches on a 5xx](https://github.com/<owner>/app/pull/7) · teammate · 67 lines · prepped: 1 P1, tour in Guide tab
2. [app#5: Log each retry](https://github.com/<owner>/app/pull/5) · teammate · 12 lines · sits on #7

### Builds to start

3. [app#31: Rate-limit the export endpoint](https://github.com/<owner>/app/issues/31) · unblocks #35
4. [app#32: Add a --dry-run flag to import](https://github.com/<owner>/app/issues/32) · ready 9 days
5. [trunk-app#14: Fix header parser](https://github.com/<owner>/trunk-app/issues/14) · trunk · ready 2 days

And 12 more ready to build.

### Your open PRs

6. [app#21: Stream the export as CSV](https://github.com/<owner>/app/pull/21) · checks failing
7. [app#19: Cache the schema per request](https://github.com/<owner>/app/pull/19) · approved, checks pass

And 4 more open PRs (2 pending CI, 2 passing).

### Late comments

8. [app#81: Retry budget](https://github.com/<owner>/app/pull/81) · merged 3 days ago · reviewer says empty case breaks on main

### Stopped last night

9. [Build #12: cache layer](<verbatim t3 link>) · build-host · stopped at stage 2, building criterion 2 of 3

### Almost ready

10. [app#34: Onboarding loses people on step two](https://github.com/<owner>/app/issues/34) · missing: which screen loses people

Going stale: 3 open PRs quiet over 14 days (oldest: [app#20](https://github.com/<owner>/app/pull/20), quiet 20 days).
Strain: build-host has 38 GB free on disk, biggest ~/Library (300 GB, of which ~/Library/Developer 120 GB).
Unreadable: offline-host (unreachable).

Reply with builds to start ("start 3 and 5"), `/pr-review https://github.com/<owner>/app/pull/7` for line 1, `/modernize https://github.com/<owner>/app/pull/20` for the stale PR, or "go on 9".
````

- Use `###` headings with a blank line under each and a blank line ending each list so mobile renders separate blocks.
- Omit sections with nothing in them (unless that section failed to read, in which case keep its heading and explicit failure line).
- Offer `/pr-review <URL>` for the top review-queue PR, `/modernize <URL>` for the first stale PR, and `"go on <n>"` for stopped runs, mentioning only replies that apply.

Then end the turn. The report starts nothing without the user's reply.

**Complete when:** the first review PR is prepped and its guide checked, progress pages are rendered (or their errors listed), and the compact report (at most 10 numbered lines, rest counted) is posted with no build started.

## 4. Start the builds the reply names

Read the reply against the report's numbers:

- Line numbers or issue numbers from **Builds to start** (such as `"start 3 and 5"`, `"3, 5"`, `"#31"`, or `"all"` for every listed build) start those builds.
- Lines from other sections start nothing (say so). `"go on"` with a stopped line restarts it via ["go on"](SKILL.md#go-on).
- When a line is unclear, ask once about that line and start nothing until answered.

For each build:

1. **Check it hasn't started for this repository across the fleet.** On self and each reachable linked environment, find projects whose `repositoryIdentity.canonicalKey` or `git -C <workspaceRoot> remote get-url origin` matches the issue's exact `<owner>/<repo>` (via `t3_project_list`, paging `nextCursor`). For each matching `projectId`, call `t3_thread_list` with that `projectId` and `titleContains: "Build #<n>:"`. Never match `Build #<n>:` across unrelated projects. If a thread already exists for this repository, return its verbatim `link` and launch nothing. If an environment was unreachable, note that it could not be checked.
2. **Choose PR vs trunk workflow.** Use `/issue-to-main <issue URL>` when the repository is in `repos.trunk` (tagged `trunk` in `repos.txt`), or when its `AGENTS.md`/`CLAUDE.md` specifies trunk-based shipping and [issue-to-main's trunk check](../issue-to-main/references/integration.md#before-the-first-push) confirms direct pushes are allowed. Otherwise use `/issue-to-pr <issue URL>`.
3. **Choose the host.** Reuse step 2's `t3_environment_links` and `t3_environment_read` results (or read them fresh). Eligible hosts are self or reachable direct peers with sufficient access, compatible OS/tools, the required provider and model confirmed via `orchestrator_capabilities`, and no severe disk or memory pressure (prefer healthy over elevated; defer busy hosts). If this machine has a local placement helper or routing policy installed, follow it; otherwise pick the least-loaded eligible host.
4. **Match or prepare the project on that host.** Reuse step 1's `t3_project_list` match on the chosen environment. If the project is missing on a trusted host allowed to hold the repo, clone with `t3_project_clone` (credential-free remote URL into a fresh path) and register with `t3_project_create`, then re-read to verify identity. If no eligible host has or can prepare the project, report why and start nothing for it.
5. **Launch its thread** exactly as [issue-to-pr stage 1, step 3](../issue-to-pr/references/contract.md#step-3-move-the-build-into-its-own-thread) ("To launch a build's thread") specifies, adding `environmentId` (when remote), `projectId`, `title: "Build #<n>: <short title>"`, `message: "/issue-to-pr <issue URL>"` or `"/issue-to-main <issue URL>"`, and the base branch from `gh api repos/<owner>/<repo> --jq .default_branch`. Reconcile ambiguous errors with `t3_thread_list` scoped to that `projectId` before retrying.

Reply with one line per build: its verbatim T3 `link` and host label, or why it could not start.

**Complete when:** each requested build has exactly one thread running `/issue-to-pr` or `/issue-to-main`, or a reply line stating why it has none.

## Schedule the 10:00 report

From one dedicated thread on an always-on host, call `schedule_task` with:

- `prompt`: `/day morning`
- `schedule`: `{"type": "fixed_time", "timeOfDay": "10:00"}` (as an object)
- `title`: `Morning report`

Leave `bindToCurrentThread` at its default so reports and replies stay in that thread. Report the returned `nextRunAt`.

## Choose the repositories

`morning.mjs` auto-discovers non-archived repositories where you had PR or open-issue activity in the last 14 days, then applies overrides from `~/.agent/day/repos.txt`:

- `-owner/name` drops a repository even when it has recent activity.
- `owner/name` pins a repository even when it has no recent activity.
- `weekdays` limits a repository to Monday–Friday (excluded on Saturday and Sunday even when active).
- `trunk` marks a repository as trunk-based so builds launch `/issue-to-main`.
- `#` starts a comment.

```text
-org/noisy-fork
org/work-app weekdays
org/trunk-app trunk
org/side-project
```

After editing `~/.agent/day/repos.txt`, run `node <skill-dir>/scripts/morning.mjs --repos` to validate it. An invalid or conflicting line exits 2 and names the line.
