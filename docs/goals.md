# Goals

How we will know that `/day` works, before and after the redesign in [#232](https://github.com/dhruvkelawala/skills/issues/232). The rules for choosing between options are in [principles.md](principles.md).

An agent wrote these goals on 29 December 2026. Every goal and target is **proposed** unless its line says agreed. "Today" values were read that day from the machine that ran the 10:00 report, unless a line says otherwise.

## What `/day` is for

You start and end the day with one short message each. It tells you what needs you, and nothing you left running is lost or stopped by surprise.

Status: proposed. It restates the two fixed anchors in [#72](https://github.com/dhruvkelawala/skills/issues/72) and [#73](https://github.com/dhruvkelawala/skills/issues/73).

## 1. Both messages get used

This is the main goal. The others can all pass while nobody uses the skill.

- **Measure, morning:** days with a posted report, from the runs of the report's thread (`t3_thread_read`, `runLimit: 50`).
- **Today, morning:** 11 of 67 days, 24 October to 29 December. The daily task ran 12 times and failed once on a provider rate limit. Its last run was 4 November, and the task is now switched off. No record found says why.
- **Measure, night:** nights with a record, from `ls ~/.agent/day/night-*.md` on each machine. A list that got no reply leaves no record, so this undercounts.
- **Today, night:** 3 of 68 nights, 22 October to 28 December.
- **Target:** not set. Suggested: over the first 14 days after release, a report on 12 days and a night record on 7 nights.
- **Must not get worse:** the time to post. The 11 reports took a median of 4.4 minutes and at most 12.

## 2. The morning report leads to a move

- **Measure:** posted reports where a reply in that thread starts a build, a review or a stopped run, divided by posted reports.
- **Today:** 0 of 11. The replies asked for changes to the report itself, or were about the PRs that made them. Work started from other threads isn't counted.
- **Target:** not set. Suggested: half of the reports.

## 3. Each message is short

- **Measure:** numbered lines in the posted message.
- **Today, morning:** 28 lines in the last report, 4 November.
- **Today, night:** not measured, because the list isn't saved. The record of 28 December holds 10 runs that continued and none that stopped.
- **Target:** not set. Suggested: at most 10 numbered lines, with the rest as counts.
- **Must not get worse:** goal 5. Every thread left off the list is in a count.

## 4. The suggestions are right

- **Measure:** suggestions your reply changes, divided by suggestions made.
- **Today:** not measured. The night record keeps what happened, not what was suggested. One change is known, on 28 December, when "Continue 1" kept a run going on a laptop.
- **To measure it:** save the suggestion and the reply for each line in the night record.
- **Target:** not set. Suggested: at most 1 in 10, over the first 10 nights.

## 5. It sees everything it says it covers

- **Measure, threads:** unsettled threads it lists or counts, divided by those that exist in the scope named in its first line. Count them with `t3_thread_list` (`allProjects: true`, `settled: false`, `archived: false`, `excludeLocalSubagents: true`) on each linked machine.
- **Today, threads:** the share isn't measured. There were 32 such threads on 4 linked machines, 27 of them on one. The default goodnight check, started from this repo's project on the machine used for this count, covers 1. `/day night all` there covers 4.
- **Measure, repositories:** repositories where you had a PR updated in the last 14 days, compared with `~/.agent/day/repos.txt`. Search GitHub for `is:pr author:@me updated:>=<date> archived:false`.
- **Today, repositories:** 18 active since 15 December. The list names 7, all active, so 11 are left out. Nothing records which of the 11 you left out on purpose.
- **Target:** not set. Suggested: every thread in the orchestrator's active work across linked machines, a line for each machine that couldn't be read, and no active repository left out without a recorded choice. Repository discovery vs `repos.txt` remains an [open conflict](principles.md#open-conflicts).

## 6. No uninstructed builds, and overnight runs keep moving unless critical

- **Measure:** uninstructed builds started by a morning report, or overnight threads stalled waiting on non-critical confirmations after "goodnight", counted from the T3 calls in an eval run.
- **Today, morning:** 0 uninstructed builds started, as [#96](https://github.com/dhruvkelawala/skills/pull/96) reports for `node --test skills/day/evals/day.eval.mjs` on 23 October. It wasn't run again for this page, because live evals need authorization.
- **Today, night:** not measured. Night mode has no eval.
- **Target:** 0 uninstructed morning builds (agreed in [#73](https://github.com/dhruvkelawala/skills/issues/73)); after "goodnight", continue instructed work and routine settling overnight without blocking on non-critical confirmations (agreed 29 December 2026 on [#232](https://github.com/dhruvkelawala/skills/issues/232)).

## 7. Thread links carry their machine

- **Measure:** thread links that match the `link` T3 returned, divided by thread links in the message or record.
- **Today:** 2 of 10 in the night record of 28 December. The other 8 use the older `v1` form, which names no machine. Whether those 8 open wasn't tested.
- **Target:** not set. Suggested: all of them.

## Script checks on 29 December 2026

| Check | Result |
| --- | --- |
| `node --test skills/day/scripts/*.test.mjs` | 13 of 13 pass |
| `morning.mjs` on the machine that ran the report, 7 tracked repositories | Read in 33 s: 15 builds, 10 almost ready, 23 open PRs, 3 stale, 1 with late comments |
| `morning.mjs` on a second machine, with no `repos.txt` | Failed 3 of 3 runs, GitHub refused the connection. The cause wasn't looked into |
| `strain.mjs` on both machines | No strain line. Both have over 100 GB free |
