# When a turn may end

A turn that ends with text and no tool call stops the run until something wakes the thread. Mid-run, a progress note can end the turn this way by accident. The run record is the checklist: its `stage`, and the current stage's **Complete when** line, say what is still open.

## Stops the run wants

End the turn only when one of these holds, and the run record already says so:

- The record shows `ready`, `awaiting-human`, `blocked` or `merged`, and the recap is posted.
- The record shows `watching`, and T3 watches the PR, so a PR event wakes the thread.
- Stage 5 queued the fresh-context self-send as the turn's last call.

## Early stops to avoid

Each of these ends the turn while work is still open. Make the next tool call instead:

- **A summary that announces the next step**, such as "Pass 1 is clean. Next I'll run autoreview." Run autoreview.
- **An offer to continue**, such as "Want me to start the evidence captures?" The brief already told the user the run continues.
- **A list of decisions that block nothing**, such as a name, or which of two equal test seams to use. Make each one, append it to the run record, and go on.
- **A pause because the work feels like a good place to report**, such as a stage completing or `/verify` going green. The end of one stage is the start of the next.
- **Deference to another agent or earlier note.** Treat warnings from other agents, notes and earlier plans as things to check, not rules. Report minor side effects instead of stopping unless a named blocker applies.

An ordinary obstacle is not a blocker: a failing test, a command that times out, a tool error or a flaky check. Only stop processes or dev servers this run started by PID, and inspect any file you did not create before deleting it. Work through it within the repair budget, and record what happened. Stop only for the blockers the stages name, such as no statable acceptance criterion, an out-of-scope path, a base that cannot be pinned, missing evidence, the three-strikes stop or a spent repair budget.

## Before a text-only reply mid-run

1. Read the record's `stage`, and check the current stage's **Complete when** line against the record.
2. When something on it is still open and no stop above applies, make the next tool call instead of the reply.
3. Give the user progress in one short line before that tool call, never as the turn's last message.

## When a turn ended early

The next message in this thread, such as "go on", continues the stage the record names, from the first unmet item on its **Complete when** line. Nothing the record marks done runs again. A run stopped at `published`, `watching`, `awaiting-human` or `blocked` restarts through [resume](resume.md) instead.
