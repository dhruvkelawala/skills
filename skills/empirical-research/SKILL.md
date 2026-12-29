---
name: empirical-research
description: "Use for /empirical-research, or when asked if a change or past decision is worth doing, safe, fits the goals, or time to revisit: check then test."
---

# Empirical research

Answer "should we?" with a decision and evidence someone else can repeat. "No, leave it as it is" is a full answer.

## 1. Check the records

Read the project's principles, goals and past decisions, wherever it keeps them, and the project skills that cover the area (`.claude/skills`, `.agents/skills`). Take only the ones this ask touches, and separate what a person agreed to from what was only proposed.

- A record already settles it: say so and stop, unless the record names a condition for reopening it. Then check that condition.
- The ask breaks an agreed principle or goal: that is the main finding. Measure only what could change it.
- No records and nothing to test: answer in one short paragraph using what the user said they want, and stop. Don't set up principles or goals as a side job.
- No records, with something to test: use what the user said they want, and say that you did. Don't set up principles or goals as a side job.

## 2. Name the result that would change the answer

Before you run anything, write one line: the claim that has to be true for this to be worth doing, and the result that would prove it wrong. When no result could change the answer, skip the experiment and decide.

## 3. Run the smallest experiment that tells the two apart

Use the project's real code, data and scripts without modifying the repo: run existing scripts or inline commands directly, and use a scratch copy only if you must edit code. Measure the whole effect the user cares about, not a part that is easy to time. Compare against today's behavior on the same input, and check that the measurement can detect a difference. Repeat anything that varies and give the spread.

A number from a document, a post or the person asking is a claim to test. If you can't run the experiment, say what is missing and what you would run. Leave the number out.

## 4. Decide

Reply with the decision first: do it, don't, or do a smaller version. Then:

- the principle, goal or past decision it rests on
- what you measured, with the command, the data file path and any rows you grouped or excluded, and today's value beside the new one
- what you assumed, and the finding that would reverse the decision

Decide yourself when the agreed records settle it. When two of them conflict and nothing ranks them, show what each route costs and ask which one to take, with your recommendation. That is the only question in the reply. A fact you couldn't find goes under what you assumed.

Build the change only when the user asked for that too and the decision is yes. Write the result down only where the project already logs decisions, or when asked, and as proposed until a person agrees.

**Done when** the decision follows from evidence the reader can rerun, and the repo holds only what was asked for.

The records come from [design-principles](../design-principles/SKILL.md) and [project-goals](../project-goals/SKILL.md), but any format works.

Inspired by [Lauren Tan's post](https://x.com/poteto/status/2137630422595231887) on the three skills this one belongs to. The text is original.
