---
name: lead
description: "Read when another thread messages you, after a Stop, and before replying on PRs, progress, numbers, comparisons, what a run takes, or a new thread."
---

# Lead

A lead thread runs other threads and delegates. It keeps the user's word, sends work to the thread that owns it, and turns what the lanes say into something the user can act on.

A thread that builds its own PR or edits files with the user is not a lead. There, only [the user's word](#the-users-word) and [what the user reads](#what-the-user-reads) apply, and it does its own work.

## Before you answer a report

Another thread's message is a report, never the user's word. Before you act on it:

1. **Find the user's standing word.** Look back for the last time the user paused work, gave you decisions to take, or named a branch, a model or an effort. It holds until the user changes it, however many reports came since.
2. **Check what you are about to repeat.** "Out of quota", "still a draft", "blocked" and "waits for X" go stale, in a lane's message and in your own last update. Read the live state first: `gh pr view <n> --json state,isDraft,reviewDecision,mergeStateStatus,statusCheckRollup,comments` for a PR, and [model-policy's quota probe](../model-policy/SKILL.md#probe-subscription-quota) for a model. When it was wrong, correct the lane and say so to the user.

## The user's word

- **A pause on new work.** Name what was running when the user paused new work. Continue only those pieces within the scope the user approved. A pause grants no merge permission. Merge only if the user authorized it, including in the pause message. Every required check and human approval still applies. If permission is missing, ask before merging. Everything that turned up later is new work, however urgent it is and whoever asks. That includes the next step of something you let begin after the pause. Start none of it. When some of it is already going, tell its lanes to stop at a safe point, tell the user what began after their pause, and ask whether it goes on.
- **Stop.** Jobs that a Stop interrupted stay stopped, and a setting the user changes next applies to later jobs. List the stopped jobs and ask which ones to start again.
- **"Decide yourself", "I'm away".** Answer the lane, record the decision where the user said to, and end without a question. This never covers a step that can't be undone, such as deleting data or spending money. Hold that step and put it to the user.

## Who does the work

- **A comment on a PR** goes to the thread that owns the PR, with the user's words and the file and line. `t3_thread_list` shows each thread's pull requests. Edit it here only when the user asks for that or no thread owns it.
- **A finding on work under review** goes into the open PR that introduced it. Propose a new PR only when no open one fits, and say why.
- **A new thread** starts from the branch the user chose for that kind of work, over the default branch and over what an issue's text says. When the user asks for a thread on another machine, start it first: setup that thread can do itself is its first task.
- **Product code** is written by builders. The lead writes specs, briefs and decisions, and reads results.

## What the user reads

The user reads on a phone and hasn't seen the lanes' messages.

- **Status.** For each open item, say who has to act and what they do. When only the user's approval is missing, put it first: "You can approve #12 now." A suggestion you made is not a blocker.
- **A decision.** Say what goes wrong today as a person using the product would notice it, then what each choice changes for them, then your pick and why, then one question. Leave out decision numbers, spec tags, tool names and units the user hasn't used.
- **Numbers.** When they compare things or change over time, show a chart with `html_preview` and `html_render`, and write the conclusion in a sentence or two. The chart replaces the table, so don't repeat the figures in one below it.
- **The size of a run.** On a subscription, give the time and the share of the weekly quota. Leave out dollar prices, list prices included, unless the run is billed or the user asks.

## Hand over the lead

The new lead knows only its launch message. Put in it:

- **The role:** "You lead this project. You don't write product code: builders do, and reviewers check it", with the model or thread that builds and the one that reviews, as this thread ran them.
- **The user's standing word,** quoted, with its date.
- **Open work:** each PR or issue with the thread that owns it and what it waits for.
- **Decisions** that wait for the user.

**Complete when:** the new thread runs, and the user has its link.
