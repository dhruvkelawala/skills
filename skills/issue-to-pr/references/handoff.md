# Hand off

The full steps of [stage 7](../SKILL.md#7-hand-off): the delta review, the verifier, landing, the handoff block and the guide.

Run this stage once stage 6 records anything but `watching`.

1. Run `gh pr view <n> --json state` (REST: `.merged` from `gh api repos/{owner}/{repo}/pulls/<n>`). When it reports MERGED, clean up as [on merge](pr-thread.md#on-merge) says.
2. **One look at later product changes.** At `ready` or `awaiting-human`, compare `last_reviewed_tree` with `HEAD^{tree}` before this handoff. For an older record, recover the actual reviewed basis from its review reports. Inspect the delta and record a skip when the trees match or it changes only tests, docs or config. At `blocked`, retain the blocker and its budget limits.

   First reuse a completed `handoff_review` for this handoff, including after a return from stage 6, so its later repairs do not start another review.

   When product code changed, run one `/code-review` over `git diff <last_reviewed_tree> HEAD^{tree}`, with a single fresh reviewer covering both standards and spec, including the risk list. Use the existing `reviewers` job, helper attribution and model-policy routing. Review all the later changes together, at most once per handoff. Record the reviewed head/tree and findings as `handoff_review`, and advance the reviewed basis only to that reviewed head/tree. Apply stage 3's finding priorities, repair budget and three-strikes rule. An incomplete review blocks the handoff.

   Re-drive every criterion or risk whose code the delta touched, including any resulting repair, at the final head. Use stage 4's proof and capture rules, updating the evidence and PR body. Keep a `test:` risk's red line and rerun its test for green; for an `accepted:` risk, record why proof remains unavailable and keep it on `Couldn't check:`. Missing required proof stops the run as `blocked: evidence`. Run `/verify` after repairs, publish through `/apr --no-watch --skip-review`, and return to stage 6 when the head changed. Keep this handoff's completed review across that return; repairs after it stay disclosed as not re-reviewed. A later user-review handoff gets its own allowance. This step adds no stage-3 pass or extra opinion.
3. **Verifier, under rule B.** At `ready` or `awaiting-human`, decide whether rule B covers the PR, including an existing verdict, as [ship's rules](../../ship/SKILL.md#rules) define it. When it does, follow `/ship verify <n>` and its [verification preparation](../../ship/references/verification.md): check exact-pushed-head readiness and reuse a current passing verdict before launching a new child. Record reused, deferred or newly run, its reason and the proof. A new child still runs the gates, live behaviour and blast-radius lanes. On FAIL or an accepted repair that invalidates a running verifier, follow the preparation's cancellation and batching rules and record repairs with `--problem <stable verifier criterion or finding key>`. Apply the [three-strikes stop](pr-thread.md#repair-budget) before another patch or push when the problem fails again after using its allowed attempts; record the block, unwatch, and show the attempts and failure evidence. Otherwise push and return to stage 6 before stage 7. If verification is unnecessary, record why it was skipped. Append the verdict and rule B reason for the recap's `Verifier:` line.
4. At `ready`, when `land.mjs check <record>` exits 0 for a "land" the record holds, as ["land"](pr-thread.md#land) says, land the PR through the ship skill:
   1. For a stacked layer, land only when its base is the branch the stack lands on, which means every PR below it has merged. Otherwise record `ready: waiting on #<predecessor>` and stop; `/ship land <bottom PR>` lands the stack in order.
   2. When the PR body's `**Door:**` line says one-way, stop at `ready` and ask the user to confirm the merge. It is a human gate.
   3. Load and follow `/ship land <n>`. On the caller's own PR, the held "land" is the explicit request to land, so it stands in for an approval. ship merges pinned to the checked head, after the verdict from step 3 when rule B covers the PR, and confirms the merge.
   4. Once it merged, record the merge commit and clean up as [on merge](pr-thread.md#on-merge) says. Otherwise record `ready` with the blocker ship reports.

   Without the ship skill installed, run the gate once more without `--watch`, merge with `gh pr merge <n> --squash --match-head-commit <head>` (REST: `gh api -X PUT repos/{owner}/{repo}/pulls/<n>/merge -f merge_method=squash -f sha=<head>`), and confirm that `gh pr view <n> --json state` reports MERGED (REST: `.merged` is true).
5. Write the handoff block into the record:

   ```md
   handoff
   - read first: #<n> <title>, because <reason>
   - review order: #<a>, #<b>, #<c>, bottom up (stacks only)
   - automation could not check: <exempt criteria, checks that could not run, judgement calls such as visual quality>
   - human gates left: <approvals and from whom, a one-way door, the merge>
   ```

6. If any finding recurred, in a later pass, the watch or another PR, load and follow `/promote --report-only <run record path> <PR URL>`, and put its proposals in the report.
7. Once the run has a PR, check its guide. Read it with `read_pull_request_guide`, and call `write_pull_request_guides` unless it is written for the current head or running for it. A push since stage 5 makes it `stale`. While its run is `Running`, wait a minute and read it again. Record `guide: written for <head>` once it is. The PR has no guide when guides are off (the write fails), its run is `Failed`, or it is still running after about ten minutes: record `guide: none: <reason>`.
8. Write the report into the record, and post the [recap](messages.md#recap). Its `Next:` line names the user's next move, such as reviewing the PR in this thread, and saying "done" on a draft.
