---
name: grilling-deck
description: Wrapper around the grilling skill that asks each round's single-choice decisions as an interactive card deck via `grill_round`. Use when the user invokes `/grilling-deck` or explicitly asks to grill with the deck.
---

# Grilling Deck

Wrapper around the installed `grilling` skill that delivers single-choice rounds through the `grill_round` interactive card deck instead of plain-text chat lists.

## 1. Load the base skill

Read the installed `grilling` skill first, resolving the first file that exists:
- `~/.agents/skills/grilling/SKILL.md`
- `~/.claude/skills/grilling/SKILL.md`
- `~/.codex/skills/grilling/SKILL.md`

If none exists, stop and tell the user to run `node scripts/sync-skills.mjs` from `~/code/skills`.

Follow everything in `grilling` — the design tree, frontier rounds, sub-agent fact finding, and waiting for confirmation before acting — with the deck delivery rules below overriding its chat-format block for single-choice decisions.

## 2. Deliver rounds as a deck

When `grill_round` is among your tools and you are the top-level agent, send each round's single-choice decisions as a **deck**: call `grill_round` once with the whole frontier, then end your turn. The answers arrive as the user's next message, starting `Grill answers for round`.

- Put your recommended answer as each card's first option (`o[0]`). Write each question (`q`) as one plain sentence with no jargon.
- Put any follow-up that only matters after a specific answer in the same round using `when`, so the deck asks it only on that branch.
- Use `k` honestly for triage:
  - `safe`: only for decisions cheap to change after building (never for a card that other cards depend on via `when`).
  - `look`: adds meaningful work, or you are less sure.
  - `you`: taste, hard-to-undo choices, or anything about access, security, data, or money.
- Decisions that require the user's own words stay in chat, using `grilling`'s text format, once the deck's answers are in.
- In the returned answers, treat a parked card as a question to answer in chat before putting that card into the next round, and note that a card ticked in a YOLO list received less attention than one answered on its own card.

## 3. Fallback

If `grill_round` is not available, you are not the top-level agent, or the tool returns a numbered text list instead of showing the deck, ask the round in `grilling`'s text format instead.
