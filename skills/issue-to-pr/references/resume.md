# Resume

`/issue-to-pr <n> resume` continues a run that stopped at `published`, `watching`, `awaiting-human` or `blocked`.

A spec's record with `spec_mode: stack` has no branch of its own. For it, run [start what can start](spec.md#start-what-can-start) once, and skip the rest of this page.

1. Work on the recorded branch, in the worktree that has it checked out (`git worktree list`). When `t3_worktree_status` shows this thread in that worktree, continue here. When another worktree has it, call `t3_thread_launch` with `workspaceStrategy` set to `{"type": "existing_worktree", "worktreePath": "<path>", "branch": "<branch>"}` and `message` set to `/issue-to-pr <n> resume`, give the user its link, and stop. When no worktree has it, record `blocked: branch not selectable` and stop, before any repair. Never switch this thread's checkout to the branch. Then `git status` must be clean and `HEAD` must equal the recorded head or the PR's `headRefOid`.
2. Run the checks in [run record](run-record.md) under "When a record already exists".
   When the message says `fresh context after the stage 5 reset` and the record still says `published`, follow [after a context reset](#after-a-context-reset) in place of step 3. Any other resume takes step 3, even with a `reset:` line in the record.
3. Pick the case:
   - **Predecessor moved.** The run is stacked, and the predecessor's `headRefOid` differs from `base_sha`, or the predecessor merged.
   - **Review came in.** A review, a review thread, or a PR comment from someone other than the PR author is newer than the recorded head. The gate lists unanswered ones in `threads`.
   - With both, handle the predecessor first, then the review, without a second rebase.
   - With neither, run stage 6 once.

The repair budget in the record still applies.

Retain `review_policy`, `autoreview_plan`, the actual extra-opinion outcome and its reviewed basis on resume. Before stage 3 completes, rerun the planner on the live tree, contract and explicit facts; a changed basis requires reassessment. A completed extra opinion is once-only. After stage 3, preserve skips and disclose later repairs through the existing `--skip-review` publication calls. If an enrolled PR is instead handled by standalone `/pr-watch`, record `pilot_exit: standalone pr-watch at <head>, <UTC time>` before handing off, because its repair publication can run autoreview. Record any other departure from the pilot explicitly, preserving historical decisions and outcomes. Standalone APR and pr-watch keep their defaults.

## After a context reset

The stage 5 reset starts this thread again in a fresh context, with a message naming the record. The record's `reset:` line holds the snapshot, and the stage is `published`.

1. Read the record and the PR. Take decisions, findings and their reasons from the record, never from the conversation before the reset, which this context no longer has.
2. Run `node <issue-to-pr>/scripts/reset.mjs after <record>`. On exit 1, the record moved across the reset: record `blocked: reset moved <fields>` with the lines it printed, call `unwatch_pull_request`, and ask the user. Exit 2 means no snapshot, so continue as an ordinary resume. Save its `first request after the reset` line in the stage report. An `over` there is reported for the rollout check in [observability](observability.md#context-reset-rollout), and never stops the run.
3. When observability is enabled, send a `resumed` marker with execution `running` and `reason: context-reset`, under the record's attempt, because the run did not stop, as [observability](observability.md) says.
4. Pick the case as step 3 above does, and run it, keeping the watch stage 5 set. With neither case, run stage 6 once from step 1. The run never goes back through stage 5.

## Predecessor moved

1. Run `git fetch origin`. The new base is the predecessor's head branch, or the branch the predecessor merged into. When it closed without merging, record `blocked: predecessor closed` and stop.
2. Move only this layer's commits: `git rebase --onto <new base ref> <base_sha> <branch>`. Use this in a gh-stack-tracked stack too, so the predecessor branches are never rewritten. Resolve any conflicts.
3. Compare `git rev-parse HEAD^{tree}` with the recorded tree. When they are the same, as after the predecessor squash-merged, the earlier tests and reviews still hold. Otherwise run the focused tests for the touched paths.
4. Push only this branch: `git push --force-with-lease origin <branch>`. When the predecessor merged and GitHub did not retarget the PR, run `gh pr edit <n> --base <the branch it merged into>` (REST: `gh api -X PATCH repos/{owner}/{repo}/pulls/<n> -f base=<the branch it merged into>`).
5. Record the new `base_ref`, `base_sha`, `head` and `tree`. Run the base and file-count checks from [stacks](stacks.md), and refresh the PR body for the new head, [check it](pr-body.md#the-check), and update it with `gh pr edit --body-file` (REST: `gh api -X PATCH repos/{owner}/{repo}/pulls/<n> -F body=@<file>`).

Then run stage 6 once.

## Review came in

Do each step once.

1. Read every new review, thread and `kind: "review"` entry in full. Check each finding against the code and rate it as stage 3 does.
2. When the gate reports the branch as behind its base or in conflict, rebase onto the live base.
3. Fix each accepted finding, one commit each with the focused tests, and record it as the [repair budget](pr-thread.md#repair-budget) says, with `--asked` for a human reviewer's clear request. Or decide to reject it with a reason.
4. Run `/verify` at the new head.
5. Push only this branch: `git push origin <branch>`, with `--force-with-lease` after a rebase.
6. Answer the reviewers. Reply on each thread, and resolve it after its fix is pushed or its rejection is posted. For a `kind: "review"` entry, post one PR comment that answers it point by point. Each answer opens with pr-watch's [label](../../pr-watch/SKILL.md#the-label), and passes `node <issue-to-pr>/../pr-watch/scripts/held.mjs check --body-file <file>` before it posts, where `<issue-to-pr>` is the folder that holds this file's `references` folder.
7. Refresh the PR body for the new head, listing the repairs as not re-reviewed, [check it](pr-body.md#the-check), and update it with `gh pr edit --body-file` (REST: as in the predecessor case, step 5).
8. Re-request review: `gh pr edit <n> --add-reviewer <login>` (REST: `gh api -X POST repos/{owner}/{repo}/pulls/<n>/requested_reviewers -f "reviewers[]=<login>"`) for a human, or the request comment for a bot.

Then run stage 6 once.

**Complete when:** the PR head equals the pushed head, the body shows that head, every new finding has a fix or a reply, the record shows the new head, tree, repairs and stage, and stage 6 has run once.
