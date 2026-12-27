# Watch

The full steps of [stage 6](../SKILL.md#6-watch).

This thread watches its own PR, and T3 wakes it when the PR changes.

1. Load and follow `/pr-watch <PR URL> --max-repairs <budget left> --run-record <record path>` in this thread. Rate each finding as stage 3 does. Hand each repair to `/apr --no-watch --skip-review --body-file <file>`, because autoreview runs once per run, with the body refreshed for the new head, the repair listed as not re-reviewed, and the body [checked](pr-body.md#the-check) until it passes. While the record says `draft: yes`, the gate's `PR is a draft` and `PR merge state is DRAFT` wait on the user's review, so they are not a hand-back. Repair the other reasons as pr-watch says.
2. Record each pr-watch fix before publishing with `repairs.mjs add --problem <stable check or finding key>`, as the [repair budget](pr-thread.md#repair-budget) says, its `--fix` naming the source thread or check and the head it was reviewed at, and post the line it prints. For review or bot findings, pass `--priority P0|P1|P2|P3` for the highest-priority finding the commit fixes. P2/P3 fixes may ride along with a P0/P1 fix in that commit; otherwise put them in follow-ups, and let pr-watch reply to and resolve the bot thread. A human reviewer's clear request is `--asked`, at any priority. Failed checks, a red `/verify`, a verifier FAIL and conflict rebases need no `--priority`.
3. For a layer, run `gh pr view <predecessor> --json state,headRefOid` (REST: `.state`, `.merged` and `.head.sha` from `gh api repos/{owner}/{repo}/pulls/<predecessor>`). When the predecessor moved or merged, follow the predecessor case in [resume](resume.md).
4. Record the stage from where pr-watch leaves the PR:
   - **Clean.** When the gate exits `0` at the current head, record `ready`.
   - **The user's review.** When only the expected draft state or a required human approval on a PR made ready for a bot remains, run the same gate with `--for-verification` on the exact pushed head. Keep the same reviewer, request-comment, ignored-check and held-file arguments. Let the gate recheck workflow filters for each pushed head. Handle findings and pending results as pr-watch does. If a bot cannot review an existing draft, ask the user before changing its status. Only on verification `ready` record `awaiting-human: review of the draft` or, for a ready PR, `awaiting-human: review in this thread`. Required approvals still gate the merge.
   - **Waiting on someone else**, such as a running check or a reviewer who has not covered the head. pr-watch has called `watch_pull_request`, so record `watching` with the open reasons and end the turn. When T3 wakes this thread, start this stage again at step 1.
   - **Waiting on the user's word**, such as replies held until "post". Record `awaiting-human` with what is held.
   - **Three strikes.** When the same key fails again after using its allowed attempts, follow the [repair-budget stop](pr-thread.md#repair-budget): record `blocked: three strikes: <key>`, unwatch, and post the attempts and failure evidence. A refused fourth commit stays unpushed; "more" grants 3 more for that key only.
   - **Budget spent.** Stop as the [repair budget](pr-thread.md#repair-budget) says.
   - **Any other hand-back**, such as a closed PR, a draft the record doesn't expect, a head mismatch, or a reason that needs the user's decision. Record `blocked` with the reason and ask the user.

**Complete when:** the record shows `ready`, `watching`, `awaiting-human` or `blocked` with its reasons, and T3 watches the PR only while the record shows `watching`, or `published` between the stage 5 reset and the fresh context's first stage 6 pass.
