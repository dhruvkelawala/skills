# The user's review

The full steps of [stage 8](../SKILL.md#8-the-users-review).

After the recap, the user reviews the PR in this thread, the way `/pr-review` reviews a teammate's PR, with the recap as its intro and the guide as its tour. Their comments become fixes, and no review or comment goes on GitHub, because the PR is their own.

1. Take the user's comments from chat, which works on a phone, from "Ask agent" on a guide excerpt, and from "Add to agent" in the Code tab. Answer a question in chat. Answer "why X?" from the record: every `## Decisions` section, the contract and the findings with their reasons. Quote the line you used, and when the record has none, say so instead of reconstructing a reason. When starting a batch of requested fixes, append the previous handoff outcome to its report and clear the `handoff_review` header for the new handoff. Make each request one fix commit, with its focused tests, and record it with `repairs.mjs add --asked`, the comment as its `--fix`.
2. Once the comments so far are fixed, run `/verify`, and push through `/apr --no-watch --skip-review --body-file <file>`, with the body refreshed for the new head, the fixes listed as not re-reviewed, and the body [checked](pr-body.md#the-check) until it passes. Start the guide for the new head with `write_pull_request_guides` right after the push.
3. Run stages 6 and 7 again. The recap they end with covers only what changed since the last one: its `Built:` line gives each comment's fix.
4. Only the user's "done" marks a draft held for their review ready. When they say it and the record says `draft: yes`, run `gh pr ready <n>`. It has no REST call, so when the GraphQL quota is spent, wait for it to reset. Record `draft: no`, then run stage 6 again, where the approval GitHub requires comes from someone else.

`try` and the other words the user says here work as [the PR's thread](pr-thread.md#words) says.

**Complete when:** each of the user's comments is fixed or answered, and any draft held for user review turned ready only on their "done".
