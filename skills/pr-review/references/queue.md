# The review queue

Selectors and fields for `scripts/queue.mjs`, reached from [the queue](../SKILL.md#the-queue).

- **With `--mine`:** the user's own open PRs instead, every one of them, in the same order and with the same entries. Drafts and archived repositories still stay out.
- **With `--author <login>`:** that author's open, ready PRs instead, regardless of review requests or earlier reviews. It can name the user too. Drafts and archived repositories stay out; use either `--mine` or `--author`.
- **With `--ready-since <ISO timestamp>`:** only PRs with a GitHub `ready_for_review` event at or after that timestamp that are still open and ready. This finds newly ready PRs without a review request. It accepts the same repository and author selectors, excludes the user's PRs by default, and adds `readyAt` to each entry. Use a timestamp with a timezone, such as `2026-11-18T09:00:00Z`. With `--repo`, it reads the current open PRs directly; without it, GitHub search first narrows candidates by update date.

Each entry has `repo`, `number`, `url`, `title`, `author`, `base`, `head`, `size`, `files`, `returnVisit`, `stackBottom` and `unblocks`.

## Closing refresh

Before ending any session, including an initially empty queue, an exhausted queue or `stop`, re-run the queue with its original repository and author selectors. Then run it again with those selectors and `--ready-since <session-start>`. Combine and deduplicate by repository and PR number; leave out heads already reviewed in this session. Offer the remaining PR links, naming any that became ready during the session. Keep the refreshed queue in its normal order. A user who said `stop` gets the offer only; start no new prep or review. If a refresh fails, report that the closing queue could not be checked.
