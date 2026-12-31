---
name: day
description: Use for /day morning or /day night, a goodnight or wrap-up, or a reply to the morning report or goodnight list ("start 1 and 3", "yes", "go on").
---

# Day

The day has two fixed anchors, a morning report and a goodnight check, and this skill owns both. For `/day morning`, follow [morning.md](morning.md). This file covers `/day night`, also triggered by saying "goodnight" in a T3 orchestrator thread or OpenBot.

Goodnight covers active work across T3 threads on this host and every reachable linked environment, not just one local project. Narrow it only when the user asks (such as `/day night here` or a named project). Saying "goodnight" authorizes carrying on instructed work and settling finished housekeeping overnight, pausing only for critical exceptions that need a call.

The user often reads the summary on a phone. Put the answer first, use the exact `link` T3 returns for every thread (carrying its environment ID), and never link local files or localhost. Present the same compact summary shape in T3 threads and OpenBot.

In Pi Roam (you have `pi__*` tools), first run `cat <this skill's folder>/../hosts/pi-roam.md` in the shell. It gives Pi's call for each T3 tool named here.

## When a turn may end

A reply with no tool call ends the turn. End it only at one of these points:

- Morning: the report is posted ([morning step 3](morning.md#3-post-the-report)), or the builds a reply named have started and their links are posted ([morning step 4](morning.md#4-start-the-builds-the-reply-names)).
- Night: finished threads are settled, the night record is written, and the summary is posted ([step 4](#4-post-the-compact-summary)); or every confirmed stop is done, the night record is updated, and the reply is posted ([step 5](#5-act-on-the-reply)).
- A reply leaves a line unclear, and you ask about that line once.

Until the current step's **Complete when** line holds, make the next tool call. A failed host read, script error, or timeout is not a stop: record an explicit failure line and carry on.

## 1. Gather the fleet

1. Call `t3_environment_links`, then call `t3_environment_read` in parallel for self (omit `environmentId`) and every reachable linked environment. Record each host's label, `environmentId`, `platform` (`os`, `machine`), and `machine` (`diskFreeGb`, `pressure`). Record any unreachable or expired link as a failed reading so it appears in the summary instead of vanishing.
2. On each reachable environment, call `t3_thread_list` with `allProjects: true`, `settled: false`, `archived: false`, and `excludeLocalSubagents: true` (passing `environmentId` on remote hosts). Follow `nextCursor` until it is null. Skip this thread. When the user explicitly narrowed scope to one project or host, filter accordingly.
3. Read each returned thread with `t3_thread_read` (passing `environmentId` on remote hosts), keeping its verbatim `link`, `status`, `activeRunId`, `pendingRequestCount`, `snoozed`, `snoozedUntil`, `pullRequests`, `branch`, `worktreePath`, `updatedAt`, and last few messages. For local `/issue-to-pr` or `/issue-to-main` builds, check `~/.agent/issue-to-pr/<repo>/<issue>.md` or `~/.agent/issue-to-main/<repo>/<issue>/record.md` for `stage` and `repairs`.
4. Place each thread in the first bucket that fits:
   - **Done (auto-settle):** unambiguously finished with nothing asked of the user — `status === "completed"`, `pendingRequestCount === 0`, no `activeRunId`, no open unmerged PR still waiting on review/merge, and the last message asks nothing of the user (answered question, merged PR, or completed housekeeping). When ambiguous, leave it unsettled under Urgent decisions or Snoozed / parked instead.
   - **Snoozed / parked:** `snoozed: true`, passive scheduled threads parked for another day, or stale/quiet PR-watch threads waiting on external events with no error. Never mix these into live builds or urgent decisions.
   - **Healthy run:** active turn (`preparing`, `queued`, `starting`, `running` updated within the last hour) or active PR watch with no verified cause to stop.
   - **Stop candidate:** a run with a verified live cause to stop — `running` over an hour with no update, named as the biggest cause of host strain, or live sleep check proves its host will sleep tonight.
   - **Urgent decision:** `pendingRequestCount > 0`, `status === "waiting"`, or the last message asks for a timely user move (merge/"land", review, one-way door, or a blocked run needing an answer).
   - **Gone quiet:** `failed`, `interrupted`, or ended partway through work without finishing or asking.

**Complete when:** every linked host is read or recorded as unreachable, and every unsettled thread in scope (apart from this one) is in exactly one bucket.

## 2. Check fleet strain and live sleep state

1. **Fleet strain.** From step 1's `t3_environment_read` results, flag any host whose `machine.diskFreeGb < 50`, `machine.pressure.memory !== "none"`, or `machine.pressure.disk !== "none"`.
2. **Local strain detail.** Run `node <skill-dir>/scripts/strain.mjs` (timeout >= 6 min) only when the local host crosses that threshold or local `t3_environment_read` failed. It names the biggest folder or app when disk is under 50 GB free or memory pressure is at warning or worse, and exits 2 on a failed reading.
3. **Live sleep check before suggesting any laptop stop.** Never mark a run as a stop candidate just because its host has `platform.machine === "laptop"`.
   - On the local host, if it is a laptop with active runs, run `node <skill-dir>/scripts/sleep.mjs`. It checks `pmset -g` and `pmset -g assertions` on macOS, or `systemctl is-enabled sleep.target` and `systemd-inhibit --list` on Linux, and prints `{"sleeps": true|false|null, "reason": "..."}`. Mark runs as stop candidates only when `"sleeps": true`. Keep them as healthy runs when `"sleeps": false`. When `"sleeps": null` (exit 2), keep them running and add a `"sleep state unknown"` line with the reason.
   - On a remote laptop with active runs whose sleep settings cannot be checked live from here, keep the runs healthy and add a `"sleep state unknown"` line naming that host.

A run that continues overnight keeps the day's rules and its remaining repairs. It gets no separate night budget.

**Complete when:** every strained host, failed reading, and laptop sleep check (or `"sleep state unknown"` note) is recorded, and every stop candidate has a verified live reason.

## 3. Auto-settle done threads and write the night record

1. Call `t3_thread_organize` with `action: "settle"` (passing `environmentId` on remote hosts) on each **Done** thread. Keep any error as a failed line instead of claiming it settled.
2. Write the [night record](#the-night-record) now, even when nothing needs a reply, recording settled threads, healthy continuing runs, and any stop candidates suggested.

**Complete when:** every done thread got a settle call (or recorded error) and the night record holds the settled count, continuing runs, and any stop suggestions.

## 4. Post the compact summary

Collapse healthy runs, snoozed/parked threads, and settled threads into summary counts. Number only exceptions that need attention (**Stop candidates**, **Urgent decisions**, **Gone quiet**) in one sequence `1..k`, with each thread's verbatim T3 `link` and host label. Omit empty groups and zero counts. Always include explicit lines for strained hosts, unreachable hosts, settle failures, or `"sleep state unknown"` notes.

```md
Goodnight across 4 hosts. 5 healthy runs continuing, 3 snoozed/parked, 4 settled. 2 need your call.

Stop candidates
1. stop · [Error spike in checkout](<verbatim t3 link>) · laptop-host · pmset sleep is 15 min with no wake assertion

Urgent decisions
2. [Build #60: ticket skill](<verbatim t3 link>) · build-host · PR #79 is clean and waits for "land"

Strain: build-host has 38 GB free on disk, biggest ~/Library (300 GB, of which ~/Library/Developer 120 GB).
Unreadable: offline-host (unreachable).

Reply "yes" to apply stops, or e.g. "continue 1", "stop 2". Healthy runs keep going either way.
```

When 0 items need a call, omit the numbered sections and reply prompt, and end with `Nothing needs your call — carrying on overnight.` Do not block on `"yes"` when nothing is critical. When stop candidates exist, wait for confirmation before stopping them while healthy runs keep going.

**Complete when:** the compact summary is posted and no run has been stopped without confirmation.

## 5. Act on the reply

Read the reply against the numbered list:

- `"yes"` applies every suggested stop.
- Overrides name lines by number and win over suggestions (`"continue 1"`, `"stop 2"`, `"yes, but continue 1"`). Any listed run can be stopped; `"continue"` on a non-run changes nothing.
- When a line is unclear, ask about that line once and act on nothing until answered.

Stop each confirmed run ([Stop a run](#stop-a-run)), update the [night record](#the-night-record) with the stops and the user's reply against each suggestion, and reply with one line per stopped run plus the count still continuing.

**Complete when:** every confirmed stop has run, the night record records both stops and suggestion overrides, and the reply is posted.

## Stop a run

For each thread marked stop, pass its `environmentId` (omitted for self) on every T3 call:

1. **Read it again.** Call `t3_thread_read` to get current `pullRequests`, `activeRunId`, and verbatim `link`.
2. **Unwatch.** Call `unwatch_pull_request` with `threadId` and each PR `url` in `pullRequests` (PR stays linked).
3. **Interrupt.** When `activeRunId` is set, call `t3_thread_interrupt` with `threadId`, `runId: activeRunId`, `reason: "Stopped by the goodnight check. Say \"go on\" to restart."`, and `clientRequestId: "day-stop-<runId>"`. Then call `t3_thread_wait` for 60 s. If one more read still shows it running, mark it `"still stopping"`.
4. **Save where it stopped.** On the local host, inspect `worktreePath` (or the project's `workspaceRoot` from `t3_project_list`) with `git -C <checkout> rev-parse --short HEAD` and `git -C <checkout> status` for head, uncommitted file count, and any in-progress rebase/merge/cherry-pick (or `"no git checkout"`). On a remote host, record `<host> remote checkout` plus the thread's `branch` and last stage/message.
5. **Record** it under `## Stopped` in the night record.

**Complete when:** each stopped run ended (or is marked `"still stopping"`), its PRs are unwatched, and the night record has its line.

## The night record

Store at `~/.agent/day/night-<YYYY-MM-DD>-<HHMM>.md`. When a record from the last 12 hours exists, append to it instead. Always use verbatim T3 `link`s.

```md
# Night record, <YYYY-MM-DD> <HH:MM>

## Settled
- <ISO time with offset> · [<title>](<verbatim t3 link>) · <host>

## Continued
- <ISO time with offset> · [<title>](<verbatim t3 link>) · <host> · <status or reason>

## Suggested
- <ISO time with offset> · stop · [<title>](<verbatim t3 link>) · <host> · <verified reason> · reply: <accepted | continued | pending>

## Stopped
- <ISO time with offset> · [<title>](<verbatim t3 link>) · <host> · PRs <urls, or none> · <branch at sha, n uncommitted files | remote checkout> · stopped at: <one line><, still stopping>
```

The morning report lists `## Stopped` lines from the newest record within 24 hours whose threads have not run since ([morning step 2](morning.md#2-gather-the-rest)).

## "go on"

`"go on"` with a line number or thread restarts a stopped run. Extract the target `environmentId` and `threadId` from its `t3-thread://v2/<environmentId>/<threadId>` link (omitting `environmentId` for self or legacy `v1` links), and call `t3_thread_send` with `mode: "auto"`:

```text
go on: the goodnight check stopped this run at <time>, at <where it stopped>. Continue from there, and watch <PR url> again if you were watching it.
```

Reply with the thread's verbatim `link`.
