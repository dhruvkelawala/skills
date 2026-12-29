---
name: design-principles
description: "Use for /design-principles, or to write, change or settle the lasting rules a project decides by: what it favors, what that costs, who agreed."
---

# Design principles

A principle settles a future argument. It says what the project favors, what it gives up for that, and when it applies. "Save the order before answering, even though checkout gets slower" is one. "Keep it simple" isn't, because no real option loses to it.

## 1. Find what is already decided

Read the project's own records first: decision logs, ADRs, design docs, `AGENTS.md` or `CLAUDE.md`, then the commits, PRs and issues where someone gave a reason. Note where decisions live, in what format, and whether an index lists them.

Give each candidate one status:

- **Agreed**: a person who can decide said so. Name who, when and where.
- **Proposed**: everything else. That covers a habit in the code, a reason you worked out yourself, and a suggestion nobody answered. Say what shows it.

Code shows what happened, not what someone chose, so a pattern stays proposed however consistent it is. A decision about one case is agreed for that case only. The general rule you draw from it is yours, so it is proposed, with the case as its source.

## 2. Write the few that decide something

Keep a principle only if it would have changed a real choice in this project. Each entry has the rule with its cost, its status, and its source. Name the choice it settles when that makes the rule clearer.

Put entries where the project keeps decisions, in its format, and update its index. If the index shows a status, show it for every entry, because an unmarked proposal beside marked ones reads as agreed. With no such place, create `docs/principles.md` and link it from the page agents or people read first.

When you edit an existing page, change only the entries you were asked about. Keep every other line as it is, including unfinished and uncommitted ones. A rule the user states as agreed goes in as agreed, with the names and date they gave.

When two agreed principles can pull against each other, write down which one wins if a record says so. Otherwise list the pair as open.

## 3. Hand back the open choices

A proposal becomes agreed when a person says so, never by being written down. Its status belongs on the page itself, beside the rule, because the next reader won't see your reply. That goes for guidance you add on who may decide what. List the proposals in your reply. Ask about a tradeoff only when the records leave it open and the answer changes what the project does next: at most two questions, each with your recommendation.

**Done when** every entry has a cost, a status and a source someone can open, the project's index knows the page, and the reply names what still needs a yes.

## Deciding by them

Act on an agreed principle without asking, and name it when it settles a choice. Treat a proposed one as a hint. To measure success, use [project-goals](../project-goals/SKILL.md). To test an idea against both, use [empirical-research](../empirical-research/SKILL.md).

Inspired by [Lauren Tan's post](https://x.com/poteto/status/2137630422595231887) on the three skills this one belongs to. The text is original.
