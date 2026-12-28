---
name: project-goals
description: "Use for /project-goals, or to say how a project or one of its parts is known to be working: the measure, today's value, the target, who set it."
---

# Project goals

A goal is something a person can check later and get a yes or no: a result someone cares about, how it is measured, where it stands today, and the target.

## 1. Start from why the project exists

Read what the owners wrote: kickoff notes, README, decision records, existing goals, issues. Write the project's goal as the result its users get, not as work done. Then add a goal for a part only when that part can fail while the rest looks fine, and say which project result it protects.

## 2. Measure what can be measured now

Look for a check, script, log or dataset the project already has, and run it. Record the value with its date, the command and the data it used. A number found in a document is a claim until a run confirms it. When they differ, record the run and point out the difference.

Give each goal these facts:

| Fact | When it is missing |
| --- | --- |
| Measure: what is counted, on what data, by which command | Say what would have to be recorded, in one line |
| Today | "Not measured". Never estimate it |
| Target, and who set it | "Not set", or your suggestion marked as proposed |
| What must not get worse, when chasing this could hurt something else | Leave it out |

A goal or a target is agreed only when a person who can decide set it. Mark a goal you worked out yourself as proposed, not only its target, and do it on the page, because the next reader won't see your reply.

## 3. Write it where the project keeps such things

Use the existing page, format and index. With none, create `docs/goals.md` and link it from the page people read first. Change only the goals you were asked about, and keep other people's lines, uncommitted ones included. Measuring needs no product change: when a measure would need new code, describe it and leave the code alone unless asked.

When two agreed goals conflict and no record ranks them, list the pair as open.

**Done when** each goal has all its facts or says which one is missing, every number traces to a run or a named source, and the reply asks for the targets that still need a person, in at most two questions with your suggestions.

To write the rules for choosing between goals, use [design-principles](../design-principles/SKILL.md). To test an idea against the goals, use [empirical-research](../empirical-research/SKILL.md).

Inspired by [Lauren Tan's post](https://x.com/poteto/status/2137630422595231887) on the three skills this one belongs to. The text is original.
