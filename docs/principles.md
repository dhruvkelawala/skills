# Principles

The rules this repo and `/day` decide by. How we measure the result is in [goals.md](goals.md).

- **Agreed** means the repo owner said so, in the source given. Act on it without asking.
- **Proposed** means nobody has said yes. It comes from a habit in the code, or from an open issue. Treat it as a hint.

An agent wrote the cost lines on 29 December 2026. The owner agreed to the rules, not to that wording.

## The whole repo

### Agents finish what you started, and five things wait for your word

The five are starting a build or adding `--merge`, landing, speaking to a person as you, going past the repair budget, and one-way doors.

- Cost: finished work sits idle until you reply, including all night.
- It settles: a `ready-for-agent` label never starts a build.
- Status: agreed, 22 October 2026, [#49](https://github.com/dhruvkelawala/skills/issues/49).

### What an agent sends must work on a phone

The answer comes first, and links open in T3 or on the web.

- Cost: detail is cut or moved behind a link, and local files can't be linked.
- It settles: the morning report became headed lists when it read as one block of text ([#138](https://github.com/dhruvkelawala/skills/pull/138)).
- Status: agreed, 22 October 2026, [#49](https://github.com/dhruvkelawala/skills/issues/49).

### A skill never assumes which machine it runs on

- Cost: every run looks up hosts and paths that a fixed value would give at once.
- It settles: `/day` looks up the linked machines instead of naming them in its text.
- Status: agreed, 22 October 2026, [#49](https://github.com/dhruvkelawala/skills/issues/49).

### Skill text names a job, and one file maps jobs to models

- Cost: a reader opens [models.json](../skills/models.json) to learn what runs.
- Status: agreed, 22 October 2026, [#49](https://github.com/dhruvkelawala/skills/issues/49).

### Skill text carries no personal names or paths, because the repo is public

- Cost: some evidence is withheld or cut to counts, as in [#78](https://github.com/dhruvkelawala/skills/pull/78) and [#132](https://github.com/dhruvkelawala/skills/pull/132).
- Status: agreed for skill text, 22 October 2026, [#49](https://github.com/dhruvkelawala/skills/issues/49). Applying it to docs and evidence too is proposed.

### Point at another skill's steps instead of copying them

- Cost: the reader opens a second file, and moving a section breaks the pointer.
- It settles: `/day` launches builds by pointing at `issue-to-pr`.
- Status: proposed. Source: commit `016ce3a`, which replaced two copied blocks in `day`.

### Fit the strictest agent's size limits

A description has at most 150 characters and a `SKILL.md` at most 20,000 bytes.

- Cost: detail moves to reference files that an agent may not open.
- Status: proposed as a principle. The limits themselves are already enforced by [budgets.test.mjs](../skills/budgets.test.mjs), from [#209](https://github.com/dhruvkelawala/skills/pull/209).

### A change to what an agent is told ships with a run of that agent, before and after

- Cost: each run spends model quota, and [EVIDENCE.md](../EVIDENCE.md) asks for authorization before a live batch.
- It settles: the goodnight redesign needs an eval. Night mode has none, and [#143](https://github.com/dhruvkelawala/skills/pull/143) changed it with no live run.
- Status: proposed. Source: the eval sections of the [README](../README.md), and EVIDENCE.md's before-and-after rule for skills.

## `/day`

### Goodnight authorizes carrying on instructed work overnight, pausing only for exceptionally critical issues

Saying "goodnight" in an orchestrator thread (or OpenBot) is signing off: keep shipping, follow the instructions already given, settle finished housekeeping, and carry work on overnight without waiting on a reply, unless something is exceptionally critical. Morning reports still start no new uninstructed builds without your word.

- Cost: a mistake or wrong turn continues overnight instead of sitting idle until morning.
- It settles: goodnight does not block already-instructed work or routine thread settling on another confirmation reply.
- Status: agreed, 29 December 2026, owner decision on #232 (supersedes the October #72/#73 "change nothing until you reply" rule for goodnight; morning report stays unchanged per #73).

### A run that continues overnight keeps the day's rules and its remaining repairs

- Cost: a run can use its last repair at 02:00 and wait until morning.
- Status: agreed, October 2026, [#72](https://github.com/dhruvkelawala/skills/issues/72).

### Goodnight covers the orchestrator's active work across threads and linked machines

Whether invoked in a T3 orchestrator thread or via OpenBot, plain "goodnight" manages the work being orchestrated across T3 threads on any linked machine, not just one local project.

- Cost: a slower multi-host check instead of a single local-project scan.
- It settles: plain "goodnight" checks linked machines by default rather than scoping to the current project.
- Status: agreed, 29 December 2026, owner decision on #232 (supersedes the 29 October 2026 single-project default from [#143](https://github.com/dhruvkelawala/skills/pull/143)).

### The morning report tracks only the repositories you name

- Cost: a new repository is missing until someone adds it.
- It settles: a dropped project had added 15 builds and 6 stale PRs to the report.
- Status: agreed, 27 October 2026, [#132](https://github.com/dhruvkelawala/skills/pull/132), which the owner asked for and merged. Questioned by #232, see [Open conflicts](#open-conflicts).

### Machine strain is mentioned only under 50 GB free or at memory warning

- Cost: a disk that is filling up goes unmentioned until it crosses the line.
- Status: agreed, October 2026, [#72](https://github.com/dhruvkelawala/skills/issues/72) and [#73](https://github.com/dhruvkelawala/skills/issues/73). They cover one machine. Which machines to check is open in #232.

### List what needs you, and count what is healthy

- Cost: a run wrongly judged healthy is hidden inside a number.
- It settles: a snoozed PR watch is counted, not listed beside live builds.
- Status: proposed. Source: problem 3 of [#232](https://github.com/dhruvkelawala/skills/issues/232).

### Check the live fact before suggesting a stop, and say "unknown" when you can't

- Cost: more calls and a slower list.
- It settles: "it runs on a laptop" is no reason to stop a run until the laptop's sleep settings have been read.
- Status: proposed. Source: problem 2 of [#232](https://github.com/dhruvkelawala/skills/issues/232). On 28 December the owner kept such a run going.

### Report a failed reading as failed, never as an empty section

- Cost: today one failed GitHub read removes all five GitHub sections, even when the others could be read.
- Status: proposed. Source: exit code 2 in [morning.mjs](../skills/day/scripts/morning.mjs) and [strain.mjs](../skills/day/scripts/strain.mjs), and commit `fdc6fb6`.

## Open conflicts

[#232](https://github.com/dhruvkelawala/skills/issues/232) is open and asks for a design pass. Two October conflicts (multi-host goodnight scope and carrying on overnight without waiting on a reply) were settled on 29 December 2026 above; this one remains open:

| Agreed rule | What #232 asks for |
| --- | --- |
| The report tracks the repositories you name | Find active repositories without a hand-kept list |
