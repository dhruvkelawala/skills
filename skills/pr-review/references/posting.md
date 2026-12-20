# Posting a review on someone else's PR

Reached from [your word](../SKILL.md#5-your-word), for the one review drafted in the user's voice.

- Before drafting or posting, drop findings from every source, including saved prep records and ledger items, that rely on a personal/global rule without a checked-in repo or spec basis. This includes AI-attribution trailers. Check the reason, not just the cited path, and filter both the body and inline comments.
- Write like the user: short and direct, with "Nit:", "Non-blocking:" and "Please fix before X is enabled" where they fit.
- In Dhruv's sessions, `approve` means record and post APPROVE, and `request changes` means record and post REQUEST_CHANGES. "And post" is optional; `post` alone sends COMMENT. `draft it` or `don't post` overrides posting intent. Other sessions follow their user's posting convention.
- **A verdict approves the verdict only.** Before posting, check the review body and inline comments for any decision, policy, commitment or question in Dhruv's name that he has not already stated himself in this session or on the PR (for example "strip private and Slack Connect quotes until this is settled"). When there is any, show him that exact text and get his OK or his edit before posting, even after "and post" or a verdict button. Otherwise word it as the reviewer's question to the author, or leave it out.

## Check and post

Check the draft with `node <this skill's folder>/../pr-watch/scripts/held.mjs check --body-file <file>`. When the user has already given a posting verdict (`approve` or `request changes` in Dhruv's sessions, "and post", or a verdict card's posting button), post it now without a further confirmation card. Otherwise show the exact review, inline comments, PR and verdict in the host's usual confirmation card. In OpenBot use `openbot.ask_ui` with Send, Edit and Keep draft buttons. After Send, post that review once through `gh api repos/<owner>/<repo>/pulls/<n>/reviews`, with `commit_id` set to the reviewed head. Edit revises the draft and presents it again; Keep draft, cancellation or a declined confirmation leaves it unposted. A recorded verdict alone does not mean a review was posted. Report the posted review URL only after GitHub confirms it.

## Verdict card

In OpenBot, end each PR with a verdict card (`openbot.ask_ui`) with the buttons Approve and post, Approve, Request changes and post, and Next. Approve and post, and Request changes and post, post that verdict's review straight away with no second confirmation card; Approve records the verdict and posts nothing; Next does what `next` does. Typed words below work the same way.
