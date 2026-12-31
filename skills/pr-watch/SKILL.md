---
name: pr-watch
description: Use for /pr-watch, watching a PR's checks or reviews, fixing review findings on a PR until clean, or "post" in a thread that watches a PR.
---

# PR watch

Invoke as `/pr-watch [PR number | URL] [--reviewer <login>]... [--codex-action-reviewer <login>] [--request-comment "<text>"] [--ignore-check <name>]... [--max-repairs N] [--run-record <path>]`. With no PR argument, use the current branch's PR from `gh pr view` (REST: `gh api "repos/{owner}/{repo}/pulls?head={owner}:{branch}&state=all"`). The default repair budget is 10.

The loop checks the PR with the gate script, repairs what it reports, republishes, and then asks T3 to wake the thread when the PR changes. The gate only reads GitHub, so every push and comment comes from you.

In Pi Roam (you have `pi__*` tools), first run `cat <this skill's folder>/../hosts/pi-roam.md` in the shell. It gives Pi's call for each T3 tool named here.

For GitHub calls, use GraphQL or REST within the shared [API limits](references/github-api.md). `gh api` fills `{owner}`, `{repo}` and `{branch}` from the current checkout.

## Configure

Resolve reviewers, the request comment and the checks to ignore from the first source that has them:

1. Flags on the invocation.
2. A `pr-watch` section in `AGENTS.md` or `CLAUDE.md`, for example:

   ```md
   ## pr-watch
   - reviewers: <bot login>, <human login>
   - request comment: @codex review
   - ignore checks: visual-recap / Gate, visual-recap / Generate visual recap
   ```

3. Reviewers only: the logins that reviewed recent merged PRs, from `gh pr list --state merged --limit 5` and `gh pr view <n> --json reviews,comments` (REST: `gh api "repos/{owner}/{repo}/pulls?state=closed&per_page=20"` keeping PRs with a `merged_at`, then `gh api repos/{owner}/{repo}/pulls/<n>/reviews` and `gh api repos/{owner}/{repo}/issues/<n>/comments`).
4. Otherwise, start with an empty reviewer list.

Add bots from ready-only review workflows in `.github/workflows/` that match this PR's target branch and changed paths, even with explicit reviewers. Fetch the PR base and head before checking paths. Both the gate and issue-to-pr's draft decision scan for Claude and Codex review jobs that exclude drafts at the job or reviewer step, or listen for `ready_for_review` without `opened`. The latter need an actual draft-to-ready transition during [publication](../issue-to-pr/references/publish.md). Check resolved bots and other review workflows for draft support. Pass each additional confirmed exception as `--ready-only-reviewer <login>` to both commands. Recheck workflow filters on each head. Keep independently configured exceptions on every gate run.

For `openai/codex-action`, identify the account in the step that posts feedback. Pass `--codex-action-reviewer <login>` to both commands. The gate also accepts a sole explicit `--reviewer <login>[bot]` for that account. If the identity is unknown, stop and report it. An action can publish through a different account from the hosted Codex connector. A workflow that posts only a plain comment still lacks evidence tied to the head.

A reviewer is any account that reviews PRs in this repository: a bot such as Codex, CodeRabbit, Copilot or Claude, or a human the user names. The request comment is the exact text that asks a bot to review, such as `@codex review`. Post it for a bot reviewer only, at most once per HEAD, when the gate says that bot has not covered the current HEAD.

## Who hears from you

These go out without asking: replies to threads where `bot` is true and resolving them, the request comment to a bot reviewer, an `edge-case` issue, commits, pushes, the PR body and opening the PR. So does a re-request to a person whose comment a push fixed (step 5 of the watch loop). Nothing else reaches a person in the user's name without the user's word. Draft these and hold them until the user says "post":

- a reply in a thread where `bot` is false, and resolving that thread
- a PR comment that answers a written review

Each reply and comment, held or not, opens with [the label](#the-label).

Keep the held items for a PR in `HELD=~/.agent/pr-watch/<owner>/<repo>/<pr>.held.json`, and hold each one with the script beside the gate. The ids come from the gate's `threads`:

```bash
node "$SKILL_DIR/scripts/held.mjs" hold --file "$HELD" --thread <id> --reply-to <replyTo> \
  --seen <lastCommentId> --to <person> --body-file <draft>
node "$SKILL_DIR/scripts/held.mjs" hold --file "$HELD" --review <id> --to <person> --body-file <draft>
```

`--to` names the person you answer, who in a thread a bot opened is the person who spoke in it. Holding again for the same thread or review replaces the earlier draft. Show the user each draft when you hold it. With `--held-file "$HELD"`, the gate stops counting a thread or written review as a repair once its reply is held, and waits at pending with `<n> item(s) to people held until "post"`. A newer comment in a held thread brings the thread back, so read it and hold a new draft.

## The label

Every comment, reply and review an agent posts on GitHub in the user's name, from this skill or any other, opens with this label, then a blank line and the text, so its reader knows a model wrote it for the user:

```md
> [!NOTE]
> 🤖 **<model> responding on behalf of <login>**
```

`<model>` is the public name of the model writing it, as the harness reports it, or the harness's name when it reports none. `<login>` is the user's GitHub login, from `gh api user --jq .login`. Three go out bare: the request comment, because a bot reads it as a command; a review's inline comments, which GitHub shows under the labelled review; and ship's verdict comment, whose first line names the verifier.

Check text before it goes out without being held: `node <pr-watch>/scripts/held.mjs check --body-file <file>`, where `<pr-watch>` is this skill's folder. It exits 2 when the label is missing or misshapen, or when the text holds a token, a key or a password; put the secret's variable, such as `$API_TOKEN`, in its place. `held.mjs hold` runs the same check on every draft.

## When the user says "post"

Send everything held for this PR:

```bash
node "$SKILL_DIR/scripts/held.mjs" post --file "$HELD" --repo "$OWNER/$REPO" --pr "$PR_NUMBER" --record "$RECORD"
```

It sends the items in the order they were held: each reply and then the resolve of its thread, and each comment. It removes an item from the held file once GitHub accepts it, and appends one line per send, with its link, to the run record. On a failure it stops with exit `2`, names the item, and keeps it and the rest held. A second run never sends anything twice.

- When someone has commented in a thread since its reply was drafted, `post` sends nothing to that thread and stops, and the gate lists the thread again.
- Reading a thread and resolving it need the GraphQL quota, so after `API rate limit exceeded` run `post` again once the quota resets.

Then go back to step 1 of the watch loop.

`$RECORD` is the `--run-record` the caller passed, such as `/issue-to-pr`'s record, and otherwise `~/.agent/pr-watch/<owner>/<repo>/<pr>.md`.

## What the gate counts

- **Verification readiness.** `--for-verification` permits `DRAFT` and `BLOCKED` with `REVIEW_REQUIRED`, so verification can precede human approval. It keeps the head pin, conflicts, an explicit behind-base state, checks, configured reviewers, findings, held replies and incomplete-data checks. It also reads required check names so an unreported required check holds verification. GitHub can hide behind-base information under `DRAFT` or `BLOCKED`; this mode cannot prove branch freshness from that state alone. Use it before launching a verifier, including when a draft hides pending reviewer reasons in the normal gate. It does not change merge readiness. [Ship's verification preparation](../ship/references/verification.md) owns launch, reuse and restart policy.
- **Configured reviewers.** Both modes read a Codex summary's `codex-review-state:v1` marker before considering comment dates. Its review entries for the current HEAD must be completed with `has_unresolved_findings: false`; a running or stale summary holds the gate, unresolved findings block it, and an unreadable result holds it. A completed summary counts even when its comment predates the HEAD. A ready-only bot needs a review tied to the exact HEAD or a completed Codex marker for it. A plain comment or reaction cannot establish that. For other reviewers, comments without the marker keep the date check: they must be newer than both the HEAD commit and the newest request comment.
- **Checks.** When the base branch has required checks, only those block or hold the gate. Other checks appear in `notes` and never block. With no required checks, every check counts, so pass `--ignore-check <name>` for each optional check that should not hold the PR, such as a slow visual recap. A HEAD with no checks yet waits for them while the repository shows any sign of CI: an active workflow, a check the base branch requires, or results on the base branch's head or the last merged PR's head. With none of those, the repository has no CI, and the gate notes that there are no checks to wait on. Check suites are no sign, because apps register empty ones on every commit.
- **Merge state.** GitHub's UNSTABLE merge state does not block on its own. Conflicts, a closed PR, and a HEAD mismatch still block. Drafts block the default merge gate.
- **Threads.** `threads` lists unresolved review threads with path, line, author, body and `bot`. `bot` is true when a bot opened the thread and no person has spoken in it since. Replies from the PR author keep it a bot's thread. An outdated thread drops out, unless it is a person's and the PR author has not answered it yet.
- **GraphQL quota.** When the gate's GraphQL query fails with a rate-limit error, it reads the PR, its checks, reviews, comments and reactions through REST, and holds at pending with `review threads unknown: GraphQL quota`, because REST cannot tell whether a thread is resolved. Each run tries GraphQL first, so the reason clears once the quota resets (`gh api rate_limit --jq .resources.graphql.reset`).
- **Written reviews.** A COMMENTED review with a body, from a human account other than the PR author, appears in `threads` with `kind: "review"` and blocks. It counts as answered once the PR author posts a later PR comment or a later review with a non-empty body, or the same reviewer posts a newer review. The empty review that GitHub creates for a reply inside a thread does not answer it.

## Scope

Review loops grow a PR one cheap-looking fix at a time. A finding from a bot or review agent earns a fix when it is a real bug in the case the PR is for. Count the rest as nits, whatever severity the reviewer gave them: another path, a test or guard the change doesn't need, extra compatibility, a small performance cost. Decline each nit in its thread with the reason, and list it under follow-ups in the report. Make each fix the smallest that clears its finding, and prefer one that deletes or narrows code. Before you hand a repair on, read its `git diff --shortstat` and cut what the finding doesn't need.

## Watch loop

1. Pin the HEAD. `git rev-parse HEAD` must equal the PR's `headRefOid`. If they differ, push or stop, so that you only watch a HEAD you verified.
2. Run the gate once from the PR checkout root with `SKILL_DIR` pointing to this skill:

   ```bash
   node "$SKILL_DIR/scripts/pr-gate.mjs" --repo "$OWNER/$REPO" --pr "$PR_NUMBER" \
     --expected-head "$HEAD_SHA" [--reviewer <login>]... [--ready-only-reviewer <login>]... [--codex-action-reviewer <login>] [--request-comment "<text>"] \
     [--ignore-check "<name>"]... --held-file "$HELD" --json
   ```

   Exit `0` is ready, `1` is pending, and `2` is blocked. The JSON is `{ state, reasons, threads, notes }`.
3. On pending with "has not reviewed the current HEAD":
   - **A bot reviewer that takes a request comment.** Post the request once with `gh pr comment` (REST: `gh api -X POST repos/{owner}/{repo}/issues/<n>/comments -f body="<text>"`) and note the HEAD it was for.
   - **A workflow that needs a transition.** Check the publication record for `ready_for_review`. If the event never fired or a later push lacks a `synchronize` trigger, use a supported request comment or report the missing trigger to the user. Never toggle an existing PR or wait for an event that cannot fire.
   - **A person.** The PR waits on them. Step 5 re-requests their review after a push that fixes one of their comments.
4. On blocked, handle each reason:
   - **Failed check.** Read the log with `gh run view --log-failed` and fix the cause locally.
   - **Unresolved thread with `bot: true`.** Read the whole thread with `gh api graphql` or `gh pr view --comments` (REST: `gh api repos/{owner}/{repo}/pulls/<n>/comments`, where a reply's `in_reply_to_id` names the thread's first comment), and rate the finding after checking it against the code, the PR's [scope](#scope) and its trigger line under [review findings](references/review-findings.md), which also handles an edge case. Fix accepted P0/P1 findings. For a P2 or P3 finding, add it and its thread link to the PR body's follow-ups list, reply with the [label](#the-label) and "Deferred to the PR's follow-ups list because this is a P2/P3 finding", naming its actual priority, then resolve the thread after posting the reply so the gate can proceed. A P2/P3 fix may ride along in the same commit as a P0/P1 fix; reply with the pushed commit and resolve it then. For an incorrect finding, reply with the reason and resolve it. Resolving has no REST call, so while the quota is spent, reply now and resolve after it resets.
   - **Unresolved thread with `bot: false`.** Read the whole thread the same way and check it against the code. Fix a clear request, and hold its reply in step 5, once the fix commit exists. Answer a question in a held reply. For a request you would decline, hold a reply that gives your reason, and change no code. `post` resolves the thread after the reply, so when you need the person's answer before you can act, ask the user instead of holding a question.
   - **Written review** (`kind: "review"`). Read it and fix each clear point. Hold one PR comment that answers it point by point, in step 5 when a point needed a fix.
   - **Changes requested by a person.** Fix the points in their threads as above. Answer the points in the review's own text in one held comment, where `--review` takes the review's `node_id` from `gh api repos/{owner}/{repo}/pulls/<n>/reviews`. Leave their review in place: the gate shows CHANGES_REQUESTED until they review again. Once every point is fixed or answered in a draft, CHANGES_REQUESTED is no longer a repair: the PR waits on the user while anything is held, and then on the person.
   - **Merge conflict or wrong base.** Rebase onto the live base, rerun the project's tests, and push with `--force-with-lease`.
   - **Draft, closed, or mismatched HEAD.** Stop and report, because these are not repairs.
5. A repair that changes code counts one against the budget. When recording a review or bot repair with `repairs.mjs add`, use `--priority P0|P1|P2|P3` for the highest-priority finding that commit fixes. Record a user or human reviewer's clear request with `--asked`, at any priority. P2/P3-only findings otherwise stay in follow-ups; failed checks, a red `/verify`, a verifier FAIL and conflict rebases need no priority. Hand the repaired tree to `/apr --no-watch`, which runs the focused tests, autoreview, commit and push once, with no nested watch. Then hold each reply and comment to a person that names the fix commit. Re-request each person whose comment the push fixed, once per push, with `gh pr edit <n> --add-reviewer <login>` (REST: `gh api -X POST repos/{owner}/{repo}/pulls/<n>/requested_reviewers -f "reviewers[]=<login>"`). GitHub takes re-requests only for collaborators, so when it refuses one, note it for the report. Return to step 1 with the new HEAD.
6. Once nothing is left to repair, decide who the PR waits on:
   - **Someone else**, such as a running check, a reviewer that has not covered the HEAD, or a person who has your posted reply or re-request. Call `watch_pull_request` for the PR and end the turn. T3 wakes the thread when a check fails, the required checks pass, someone else comments or reviews, or the branch starts to conflict, and you start again at step 1. It wakes only for comments made after the call, so handle the existing ones first. A wake is news, so run the gate before acting on it.
   - **The user**, when the gate exits `0`, anything is held for "post", the budget is spent, or a reason needs the user's decision. Call `unwatch_pull_request`, which returns the thread to the user's inbox, and report.

   Outside T3 and Pi Roam, where there is no `watch_pull_request`, run the step 2 command with `--watch` added in place of the call: as a background command that wakes you when it exits, or in the foreground where the harness has none. It polls every 30 seconds and exits once the PR is ready, blocked, or still pending after 30 minutes, and you start again at step 1 with what it printed.

   When T3 says it stopped watching because it could not read the PR, the account's GraphQL quota is usually spent. Read `gh api rate_limit --jq .resources.graphql`, and when `remaining` is near 0, wait until its `reset` time with one background command before you watch again. A pass that ends by watching again posts no message.

   A subagent cannot watch, because its parent thread owns the PR. It runs one pass and returns the PR URL, the HEAD, the gate result and the held file to the parent.

**Complete when:** the gate exits `0` for the exact current HEAD and the PR is unwatched, or the PR waits on someone else and T3 or the gate's `--watch` run watches it, or it waits on the user, is unwatched, and the report lists what is held and every reason still open.

## Report

- Who the PR waits on, and whether T3 watches it
- Held for "post": each item with its draft, or what the last "post" sent
- Re-requested without asking: each person with the fix commit, and any re-request GitHub refused
- PR URL and final HEAD SHA
- Gate result, the reviewers it required, the checks ignored, and any checks left in `notes`
- Repairs made: the count, and one line per finding with its source thread or check link, the HEAD it was reviewed at, and the repair commit, so that `/promote` can use them
- Findings rejected, with the reply posted or held
- Follow-ups: each nit declined under [scope](#scope), and each edge case filed or ignored, with its thread link
- Reasons still open

## Credits

The label, the scope rule and the notes on T3's watch adapt Theo Browne's `leaving-pr-comments` and `babysit-pr` from [tstack](https://github.com/t3dotgg/tstack) (MIT), at `t3dotgg/tstack@7de017b`.
