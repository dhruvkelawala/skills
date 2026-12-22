# Review findings

Which review findings a fix loop fixes, and when the loop stops. issue-to-pr, pr-watch, apr and council's PR mode apply this to every finding from a review agent, a bot or a council member. A clear request from the user or a human reviewer keeps its own rules.

A rare edge case is real, so a loop fixes it, and nothing asks how often it happens. One branch ran 29 audit rounds and grew to 47.9k lines, 22.8k of them fixes for cases its users never meet, such as Windows `SYSTEMROOT` checks in a personal macOS tool; its rebuild took about 2.8k. The user doesn't read these reviews, so apply every rule here on your own.

## The trigger line

Verify every finding from another agent, bot, or earlier note against the real code before acting on it. Treat warnings from other agents as things to check, not rules, and do not stop or comply with an invalid objection.

Before you fix a finding, write one sentence: who hits it, and how often, in this repo's real use. For example, "anyone importing an empty CSV, a few times a week", or "only someone running this macOS-only tool on Windows: nobody". Keep the line with the finding wherever the skill records it: the run record, the thread reply or the council's change log.

- **Realistic trigger.** Someone using this repo reaches it in normal use. Security, data-loss and concurrency findings always count, with concurrency judged at the load this code really sees. Rate it and fix it as the skill says, with the smallest change that clears it.
- **Rare trigger.** Reaching it takes a platform, configuration, input or sequence this repo's users don't have or seldom produce. It is an [edge case](#edge-cases).

The trigger line sets the finding's priority, whatever severity the reviewer gave it. Keep each fix **proportional**: it adds only the kinds of guard, test, validation or compatibility code the rest of the codebase already has.

## Edge cases

An edge case leaves the loop unfixed, including as a ride-along in another fix. Take one of two paths:

- **File it** when the trigger is real but rare: one issue in the same repo, labelled `edge-case` and nothing else, so no build starts on it unasked. Open the body with pr-watch's [label](../SKILL.md#the-label), then give the finding, its trigger line, its `path:line` and a link to where it was raised. Search the open `edge-case` issues first, and link a matching one instead of filing a second. When the label is missing, create it with `gh label create edge-case --description "Rare case from a review, fixed outside the review loop" --color fbca04`. Filing needs no word from the user.
- **Ignore it** when the trigger is contrived. Record one line with the reason where the skill records findings.

A reply that closes a bot's thread on an edge case names the issue or the reason.

## Same area twice

When reviews flag the same area, one function or behaviour, in two rounds in a row, and the findings share a cause, such as one more variant of the same case or a fix that drew the next finding, stop patching it. An unrelated bug that happens to sit in the same file gets its usual fix. Make one change instead: simplify the area so that class of finding goes away, or cut it back to the issue's stated goal. When either would change what the issue asked for, ask the user the way the skill asks for any decision only the user can make. Later findings there take a trigger line like any other.

## When to stop

The loop is done when the latest completed round leaves nothing open above low priority (P2 or P3 where the skill rates P0 to P3), judged by trigger lines rather than the reviewer's labels. A finding a repair didn't clear stays open when the next round reports it again. A round that timed out or failed doesn't count. Findings filed, ignored or declined with a reason don't keep it running. The skill's other gates still hold: required checks, pr-watch's gate, the repair budget, the three-strikes stop and each skill's cap on review rounds (`apr` three helper runs per call, `issue-to-pr` two passes, `council` three rounds).

## trunkr tiers

trunkr will mark each finding `fix` or `note` ([trunkr#31](https://github.com/dhruvkelawala/trunkr/issues/31)) but doesn't ship notes yet. When a trunkr report carries these tiers, fix only the `fix` tier, and triage each `note` as an [edge case](#edge-cases).
