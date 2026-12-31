---
name: pr-review
description: Use for /pr-review (a PR, stack, range or queue), to review, walk through or test a PR before approving, for the review queue, or PRs by author.
compatibility: Requires git and gh.
---

# PR review

The reviewers find the problems, and you explain them. On every PR, `/code-review` and an independent second opinion read the change before you write about it. Prefer the other model family for that opinion, with [model-policy](../model-policy/SKILL.md) keeping reviews on the available family during an outage or rate limit. You read everything too, implementation included, and sort what they found. T3 writes the tour as the PR's review guide, which the user reads in the PR panel's Guide tab with each stop's lines in place, and your message in chat is the intro and the wrap-up. The user decides, and nothing reaches GitHub until they say so.

Invoke as `/pr-review [<PR> | <PR in a stack> | <base>..<head> | queue [--mine | --author <login>]]`. "Review PRs by <author>" starts `queue --author <login>` directly.

In Pi Roam (you have `pi__*` tools), first run `cat <this skill's folder>/../hosts/pi-roam.md` in the shell. It gives Pi's call for each T3 tool named here.

For GitHub calls, use GraphQL or REST within the shared [API limits](../pr-watch/references/github-api.md). Keep using the queue script for its ordering and selection rules.

| Argument | What it reviews |
| --- | --- |
| none | The current branch's PR, or the branch changes when there is no PR |
| a PR | That PR |
| a PR in a stack | The whole stack, bottom up |
| `<base>..<head>` | The changes in that range |
| `queue` | A sitting over the current project's queue, from its top |
| `queue --mine` | A sitting over the user's own open PRs in the current project |
| `queue --author <login>` | A sitting over that author's ready PRs, including PRs without a review request |

## The queue

The queue is every open PR waiting on the user's review. `node <this skill's folder>/scripts/queue.mjs --repo <owner>/<repo>` prints one repository's queue as a JSON list in the order to walk it, and without `--repo` it covers every repository. Another skill that needs the queue runs the same command.

- **In the queue:** PRs that ask for the user's review, and PRs the user reviewed before that have moved since. Drafts, the user's own PRs and archived repositories stay out.
- **The order:** return visits first, then stack bottoms (PRs that don't sit on another open PR), then the PR that unblocks the most (the open PRs stacked on it), then the smallest.

The `--mine`, `--author` and `--ready-since` selectors, and each entry's fields, are in [the queue reference](references/queue.md).

A **sitting** walks the selected queue in one thread, with no time cap. At the start of every review session, record its UTC start timestamp and the repository and author selectors. Keep the PRs and heads reviewed during the session for the closing refresh in Report.

1. Read the queue with `--repo` set to the current checkout's repository, from `gh api repos/{owner}/{repo} --jq .full_name`, and with the requested `--mine` or `--author` selector. When it is empty, run Report's closing refresh before saying the session is done.
2. Walk it from the top, one PR at a time, until the user says `stop` or the queue runs out.
3. The user doesn't see the script's output, so the first PR's review opens with the queue: one table in the queue's order, with a row per PR giving the PR (repository and number), title, author, size, and whether it is a return visit or sits on another PR.

## 1. Pin each PR

For each PR, read `gh pr view <n> --json number,url,title,author,body,baseRefName,baseRefOid,headRefOid,additions,deletions,changedFiles,commits`. Then fetch the base and `refs/pull/<n>/head`, and pin both commits:

```bash
git fetch origin <baseRefName> refs/pull/<n>/head
git update-ref refs/pr-review/<n>-base <baseRefOid>
git update-ref refs/pr-review/<n>-head <headRefOid>
```

Review the range `refs/pr-review/<n>-base...refs/pr-review/<n>-head`. For a plain range, resolve both ends to commit IDs the same way.

Then give each PR a read-only review checkout of its head, for the reviewers and `try` to run from, at `$HOME/.agent/pr-review/<repo>/<n>`, as [review checkout](references/pin.md) says, cloning a PR's repository first when it is not the current checkout's. Read the head side there and the base side with `git show`. Make no edits or commits there, and leave the user's own checkout on its branch.

If `refs/pr-review/<n>-seen` exists and differs from the head, the user has seen an earlier version. Use step 4 for that PR.

**Complete when** every PR in scope has a pinned range and a review checkout at its head, and its file list matches `gh pr view <n> --json files`.

## 2. Prep

Prep comes before the PR's review (step 3), on every PR. A prep record (item 7) is complete only when it contains completed Standards, Spec and second-opinion reports for the current head. If complete, start no reviewer, check its guide as item 6 does, and complete item 3's presentation check if it is missing for this head, then go to step 3. Otherwise run prep below, retaining completed reports for this head and starting the missing reviews.

1. **Start the guide.** It takes a few minutes, so start it first, with `write_pull_request_guides` unless it is already written for the PR's head, as [starting the guide](references/guide.md#start) says. Without guide tools or a T3 thread credential, the PR has no guide and gets the chat tour.
2. Start both reviewers at once, from the PR's review checkout. Each runs on its job in the models file, `models.json` in the real directory that holds this skill's folder (`cd -P <this skill's folder>/.. && pwd`):
   Compare the PR author's login with `gh api user --jq .login`. On someone else's PR, include this scope in every reviewer brief, including `/code-review`'s Standards and Spec children: "Standards = only this repo's checked-in instructions and docs plus the spec; ignore personal/global files such as `~/.claude/CLAUDE.md`, `~/.agents`, and memory, even if already in context." Set `$REVIEW_SCOPE` to that text for the second opinion, or to an empty string on the user's own PR.

   - **`/code-review`.** Load and follow `/code-review refs/pr-review/<n>-base`, with the PR body and the issue it closes as the spec. Run its Standards and Spec reviewers as `delegate_task` children on the `reviewers` job when T3 delegation is available. Otherwise use the local route below.
   - **The second opinion,** on the `second-opinion` job, preferably from the other model family than this thread's. Resolve `$AUTOREVIEW`, the engine and `$ENGINE_FLAGS` as [apr](../apr/SKILL.md) step 1 does, then run `"$AUTOREVIEW" --mode branch --base <base SHA> --engine <engine> $ENGINE_FLAGS --prompt "$REVIEW_SCOPE"` from the review checkout.

   **Local reviewers.** When `delegate_task` is unavailable, the session is outside a T3 thread and Pi Roam, or delegation fails with a thread/credential error, start fresh local `Agent` subagents for Standards and Spec without asking, as [local reviewers](references/prep.md#local-reviewers) says. The second opinion remains required.

   When a job's model can't run, apply model-policy and its `ifUnavailable` on the available family, retaining fresh reviewer contexts. Record the fallback and coverage limit. If neither family can complete a required review, report that gap without claiming prep complete.
3. While they run, read the whole diff, the PR body, the issue it closes, the CI state, the approvals and the `**Door:**` line. Lockfiles, generated files, snapshots and pure renames (`R100` in `git diff -M --name-status`) carry no design. Compare what the body claims with what it proves: a claimed behaviour backed only by tests is "tests only". For an agent-written PR, note the commits made after the PR opened and the files they touched.

   **Presentation.** When a PR changes what people see, open and judge its evidence screenshots for the changed states yourself, as [presentation](references/prep.md#presentation) says. The reviewers' reports do not establish that the result looks good, so approval stays conditional until you have inspected it.

4. Once Standards, Spec and the second opinion have all reported, check each finding against the code at the head, then sort it: a correctness bug, a design finding, a question for the author, or a style or smell note. Keep the priority the reviewer gave. For a confirmed P2 correctness bug, check the production path and any feature flag's current state to establish whether it goes live at merge. Record the evidence in the prep record. When the code shows a finding is wrong, keep it for the wrap-up with your reason.
5. When the PR needs the verifier (step 3), start it now.
6. Check the guide as [checking the guide](references/guide.md#check) says. When the PR has no guide, step 3 writes the tour in chat.
7. Write the prep record, `$HOME/.agent/pr-review/<repo>/<n>.md`: the head, the patch ID from `git diff refs/pr-review/<n>-base...refs/pr-review/<n>-head | git patch-id --stable`, which reviewers reported with their actual models and any fallback reason, and each finding with its reviewer, priority, `file:line` and how you sorted it. For local reviewers, record `local Agent`, each axis's model, and why T3 delegation was unavailable. A return visit reads it.

For a stack, start with one table, from the bottom: order, PR, title, author, size, risk, state (CI, approvals, verdict) and minutes. Risk is high when a design change touches authority, data, money or a production switch. For a stack of more than about five PRs, offer `/eli25` for an overview page before the walk.

**Complete when** Standards, Spec and the second opinion have all reported on the PR's head, you have read every changed file, every finding is sorted and in the prep record, and the guide is written for the head or the PR has no guide. For user-facing changes, record the presentation assessment or its evidence gap too. Until then, report the pending prep without a suggested verdict. A single-pass review by this thread never substitutes for either axis.

## 3. Walk one PR at a time

Send each PR's review as one message: the intro, then the wrap-up. In a sitting, the first one opens with the queue table. The tour is the guide, so chat lists no stops and no file links. When the PR has no guide (step 2), the chat tour goes between the intro and the wrap-up.

**The next PR's prep runs while the user reads.** In a sitting or a stack, when the walk reaches a PR, start the next PR's prep in the background, unless its prep record is complete for its head as step 2 defines. Follow [background prep](references/background-prep.md): one async `delegate_task` child per next PR, which sends nothing, posts nothing and leaves the `seen` ref alone.

**Intro.**

1. The PR link, `https://github.com/<owner>/<repo>/pull/<n>`, first. In T3 it opens the PR panel beside the thread. Then say that the tour is in that panel's Guide tab or, when the PR has no guide, why the tour is in chat.
2. What the PR is and why, in a short paragraph of plain English, with one real example that uses real names and values.
3. One extra line only when something changes how you review: red CI, a claim backed by tests only, a one-way door or no `**Door:**` line, or review churn on an agent-written PR.
   When local reviewers ran, include one line naming their route, actual model and the T3 failure reason.
4. For user-facing changes, your presentation judgment, before any suggested verdict, as [presentation](references/prep.md#presentation) says.

When the change can't be followed from the intro and the diff, such as a new subsystem, a flow across several parts or a PR over about 2,000 changed lines, follow the message with an `/eli25` page.

**The guide.** The user reads the tour there, marks files viewed, and sends you an excerpt with "Ask agent". Leave viewed marks to the user.

**Chat tour, when there is no guide.** Follow [chat tour](references/chat-tour.md): the whole route in reading order, design changes first, one numbered stop per place to look, and every flagged file a stop.

**Wrap-up.**

1. **Findings.** The reviewers' P0 and P1 findings, confirmed P2 correctness bugs that go live at merge, and their design findings, such as a wrong owner, a missing seam, more parts than the job needs, or a promise the code does not keep. Give each its priority, its reviewer, and its file and line. A finding you think is wrong stays here with your reason.
2. **Questions.** Ask the author about facts neither the reviewers nor the code could settle. For an ADR, contract or product decision only Dhruv can make, ask Dhruv and give the suggested verdict for each possible answer in this same message, with its reason. Write one conditional verdict per line beside the question, once prep's reviewer completion gate passes. Keep the decision open until Dhruv answers.
3. **Verifier.** Its result, when it ran.
4. **Suggested verdict.** Only after the prep completion gate in step 2 passes, one line with the reason, or refer to the conditional verdict lines beside an unresolved Dhruv-only question. Choose one of:
   - approve
   - approve with "please fix before <flag> is enabled", for features shipped behind a switch
   - request changes, for a P0 or P1, a change to production authority, or a confirmed P2 correctness bug that goes live at merge because no feature flag guards it or its flag is already enabled. State that go-live reason in the verdict line, for example "request changes: P2 loses the saved selection on refresh; this path has no feature flag and ships at merge."

   A P2 style note or missing test alone does not qualify. For a P2 behind a flag confirmed off, use "please fix before <flag> is enabled". When its state is unknown, name that uncertainty and ask the author rather than assume the bug is live.
5. One line that counts the style and smell notes, such as "4 style and smell notes; say `what else` to see them".

**Verdict options.** Before offering alternatives, separate "Fixable in this PR" from "Needs a separate issue" and name what belongs in each. Give each option on its own line, with its action, scope, verdict and reason. Keep conditional verdicts beside their decision question. Filing a separate issue does not clear a merge-blocking finding.

Keep the intro and the wrap-up under about 300 words together, not counting the queue table.

**Verifier.** Run the `verifier` job only for a PR that touches authority, data, money or a production switch where its proof doesn't cover that, or when the user says `verify`. Prepare, run and report it as [verifier](references/verifier.md) says. Its verdict goes into the wrap-up and the posted review, never a comment of its own.

Write a code reference as plain text, the file and line in backticks such as `src/runtime/reminders/store.ts:88`, never as a link. A local path doesn't open on a phone, and a GitHub link leaves T3.

**One PR at a time.** In a session with several PRs, review them one by one: never put the reviews of several PRs into one message or a batch table unless the user asks for one. In OpenBot, end each PR with the [verdict card](references/posting.md#verdict-card); its buttons work like the typed words below.

Show progress with each PR ("3 of 6"), then wait for the user's word:

| Word | What you do |
| --- | --- |
| `next` | Record progress, run `git update-ref refs/pr-review/<n>-seen <head>`, and start the next PR from its background prep. |
| `approve` or `request changes`, with or without "and post" | Record the verdict and post it as step 5 describes, with no second confirmation card. After posting, do the same as `next`. |
| `post` | Follow step 5 to confirm and post a COMMENT review, then do the same as `next`. |
| `draft it` or `don't post` | Keep the review unposted, even when the message also names a verdict. Show the draft and wait. |
| `what else` | List the style and smell notes that were only counted |
| `verify` | Run the verifier on this PR and add its result to the wrap-up |
| `how` | Explain one part in full with `/how`, or the whole change with `/explain-diff` |
| any comment | Add it to the ledger for this PR |
| `try` | Run the PR so the user can test it by hand, as below |
| `stop` | Finish with the report |

**Try it yourself.** When the user says `try`, run the app at this PR's head from its review checkout, as [try](references/try.md) says. For a PR from a fork, say so and wait for a yes first, because its code runs on the user's machine with their env files.

**Complete for a PR when** the user has given their word and the `seen` ref points at the head they reviewed.

## 4. Return visits

When a PR's head has moved since `refs/pr-review/<n>-seen`, move its review checkout to the new head as in step 1, and read its prep record. Then start and check its guide as prep's items 1 and 6 do. A pure rebase needs a new guide too. Carry forward a presentation assessment only when its screenshots still cover the changed UI; otherwise repeat prep's item 3 check, including after a pure rebase.

Then follow [return visits](references/return-visits.md): open with the status of the user's earlier comments, skip both reviewers only for a pure rebase whose patch ID matches a completed prep record, rerun both on a real change and show only what is new, and update the prep record to the new head.

**Complete when** every earlier finding is marked fixed or still open, and every change since the `seen` ref is named in the review or the rebase line.

## 5. Your word

Keep one ledger per PR. Collect from:

- The user's comments in chat.
- What they send you with "Ask agent" on a guide excerpt, or "Add to agent" in the Code tab. T3's "Add to review" and "Finish review" stay unused, because the review posts as below.
- Existing GitHub threads, so nothing is said twice.

What happens next depends on whose PR it is:

- **The user's own PR** (the PR author equals `gh api user --jq .login`). Each item becomes a fix for the agent that owns the branch, or for you when they ask. Nothing is posted.
- **Someone else's PR.** Draft one review in the user's voice: a short body that opens with pr-watch's [label](../pr-watch/SKILL.md#the-label), the verifier's result when it ran, and inline comments anchored on added lines.
  Follow [posting](references/posting.md) before drafting or posting: it drops findings that rest only on personal or global rules, sets the user's voice and their posting words, and holds the [held-text check](references/posting.md#check-and-post) and confirmation rules.
  - **A verdict approves the verdict only.** Text that makes a decision, policy, commitment or question in Dhruv's name that he has not stated himself needs his OK on that exact text before posting, even after "and post" or a verdict button.
  - Report the posted review URL only after GitHub confirms it.

**Complete when** every ledger item is fixed, posted, or dropped by this scope check or the user.

## Report

Before ending any session, including an initially empty queue, an exhausted queue or `stop`, run the [closing refresh](references/queue.md#closing-refresh) and offer the PRs still waiting. After `stop`, offer only; start no new prep or review.

First remove the review checkouts of PRs that were approved, merged or closed: `git worktree remove "$HOME/.agent/pr-review/<repo>/<n>"`. Keep the checkout of a PR still waiting on changes, for the return visit.

- For each PR: the decision, the posted review URL or "not posted", and the findings still open.
- For a stack or a sitting: how many PRs are done, and what is left.
