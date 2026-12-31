# Prep details

Reached from [prep](../SKILL.md#2-prep).

## Local reviewers

When `delegate_task` is unavailable, the session is outside a T3 thread and Pi Roam, or delegation fails with a thread/credential error such as `thread_credential_required`, start fresh local `Agent` subagents for Standards and Spec in parallel in the foreground, using the `reviewers` job's model. Resolve the local `Agent.model` alias from that entry. This is the default route in that case; start it without asking the user. Give each the same `/code-review` brief, pinned base and head, review checkout, spec, and repo-scope rule. Include the full smell baseline in the Standards brief. Keep completed reports if only one axis needs replacement, and stop any still-running attempt before replacing it. The second opinion remains required. If local subagents cannot run, record the missing reports and leave prep incomplete.

## Presentation

When a PR changes what people see, including Slack messages, cards, buttons or app UI, open and inspect the PR's evidence screenshots for the changed states. Judge the presentation yourself: hierarchy, wording, spacing, density and action clarity. Standards, Spec and the second opinion cover code and requirements; their reports do not establish that the result looks good. Record the images opened, which changed states they cover, any known capture revision and your visual findings in the prep record. Identify missing, unreadable or stale evidence and request current screenshots or suggest `try`; keep approval conditional until the changed presentation has been inspected.

In the intro, item 4: for user-facing changes, give your presentation judgment from the opened screenshots in one or two sentences, naming the evidence and the concrete strengths or problems. Put it here in the intro, before any suggested verdict. When presentation evidence is missing, unreadable or stale, say what remains unassessed and suggest current screenshots or `try`.
