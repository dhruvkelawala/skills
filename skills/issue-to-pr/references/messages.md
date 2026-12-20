# Messages

The brief, the recap, the sign-off and the checks they pass, reached from [messages](../SKILL.md#messages). Every message here goes through `scripts/messages.mjs` before it posts.

## Brief

Once the contract is pinned, post the brief in the thread and keep going. Don't wait for a reply.

    Building #<n>: <issue title>

    What it's about: <one or two sentences on the problem, as a user sees it>
    Plan:
      1. <criterion, in build order, test first>
      ...
    Stacked on: <PR | none> · Lane: <light | full>

    <sign-off>

List each acceptance criterion first, in build order, then each risk, worded as the contract words it. With `Risks: none`, the plan has only criteria. The lane is the one the contract expects. Stage 2 sets the real lane, and the recap says when it changed. Put a blank line before `Plan:` and before `Stacked on:`, so the thread keeps them on lines of their own. A spec's brief plans its tickets instead, as [spec](spec.md#brief) shows.

## Recap

When the run stops, post the recap: the result first, then one line each for what was built, review, the verifier, evidence, what couldn't be checked and what's next. Links open in T3, never local paths or localhost. End with a sign-off.

    <result, with the PR link>. The tour is in the Guide tab.

    - Built: <what changed, as a user sees it>
    - Review: <the passes that ran and what they found; extra opinion completed, skipped with reason, or incomplete, and later repairs not re-reviewed>
    - Verifier: <its verdict and the rule B reason it ran, or skipped and why>
    - Evidence: <criterion captures or exemptions, and each drive: risk's capture>
    - Couldn't check: <each accepted: risk and its reason, other checks automation could not run, or nothing>
    - Next: <the one thing to do next>

    <sign-off>

Once the PR exists, the recap is the intro to the user's review of it in stage 8. Its first line links the PR and points at the PR panel's Guide tab, where T3's review guide holds the tour. Stage 7 writes the guide for the head before the recap posts. When the PR has no guide, the first line says why instead.

List every `accepted:` risk on `Couldn't check:`, with why it could not be proven before merge. The message check refuses a recap that omits one.

When the PR adds a part, changes a flow across parts, or is a stack, follow the recap with an `/eli25` page. When a change the user can see has no recording among its evidence, the `Next:` line suggests `try`, with two to four things to try and the expected result of each.

A spec's recap also gives every ticket a line with its state and PR, as [spec](spec.md#recap) shows. The run stops when it records `ready`, `awaiting-human`, `blocked` or `merged`. A turn that ends at `watching` posts no recap, because T3 wakes the thread again. After its recap, a ticket of a spec wakes the spec thread, as [spec](spec.md#a-tickets-build) says.

## Sign-off

One line, under 12 words, starting with an emoji: a playful nod to this issue or this moment in the run. Never instructions ("reply to redirect"). Never reuse one of the last 10 sign-offs in this repo's run records.

## Shape check

Before you post the brief or a recap, save it to the run record, with the text on stdin:

```bash
node <this skill's folder>/scripts/messages.mjs brief <record path> < <brief file>
node <this skill's folder>/scripts/messages.mjs recap <record path> < <recap file>
```

The script checks the brief's fields, the length of "What it's about", the contract's risk list and that the plan lists criteria before risks, or a spec's tickets. It checks the recap's lines, that its `Verifier:` line gives a verdict or `skipped` and why, that a spec's recap lists every ticket, and, once the record names a PR, that the first line links it and the record's `guide:` line is for the head. It checks the sign-off rules and repeats. When it lists problems, it saved nothing, so fix the text and run it again. Post the text it saved, word for word.

## Taste check

Whenever the brief, recap or sign-off text changes, the user judges the new text on five past runs: a bug, a feature, a stacked layer, a light-lane fix and a spec-mode run. Copy those run records into a scratch directory. In a build copy whose contract predates the `Acceptance criteria:` and `Risks:` lists that [run record](run-record.md) describes, reconstruct them from the work item and touched code, or the script refuses every brief. In a copy that names a PR, add the `guide:` line its run would have recorded, or the script refuses every recap. Write the brief and recap each run would get under the new text, and save them into the copies with the script. Then render the page:

```bash
node <this skill's folder>/scripts/messages.mjs page <the five copies> > <scratch>/taste.html
```

Check it with `html_preview` at phone width, show it with `html_render`, and ask the user to mark each run good or bad.
