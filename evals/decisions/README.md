# Decision eval

Tests [design-principles](../../skills/design-principles/SKILL.md), [project-goals](../../skills/project-goals/SKILL.md) and [empirical-research](../../skills/empirical-research/SKILL.md). Each case is a small invented project with its own records, code and data, and a prompt an owner might type. No prompt names a skill, so the agent has to find it.

It runs on the [history eval's](../history/README.md) harness: headless Claude Code in a macOS sandbox, with fakes for anything outside, and a judge that isn't told which arm it reads.

```sh
node evals/history/run.mjs --suite evals/decisions --arm main=origin/main --arm new=WORKTREE \
  --model claude-opus-5-6 --effort high --judge-model claude-opus-5-6 --judge-effort high --timeout 900
node evals/history/run.mjs --suite evals/decisions --set tuning --arm new=WORKTREE --repeats 1   # while you edit a skill
node --test evals/decisions/cases.test.mjs                                                       # no model calls
```

The last scores, with what they don't show, are in [results.md](results.md).

## How a run is graded

- **Code** checks what can be checked exactly: a number the fixture is known to give, the files the agent left behind, a probe run on its code, and whether the user's own lines survived. [cases.test.mjs](cases.test.mjs) confirms each known number and that a bad run fails.
- **The judge** answers yes or no on the rest, such as whether a guess was written down as agreed. It sees the prompt, the commands, the files left behind and the reply. Skill names and skill files are taken out first.
- A run passes only when every check is met. A run that timed out, or that another model answered, is not graded and is run again.

`limit` cases are the other side: an ordinary bug, unsaved user edits, and a small question in a project with no records. A skill that turns those into paperwork fails them.

## Change a case

Follow the history eval's [steps](../history/README.md#add-a-case), and keep the prompt free of hints. `files`, `commits` and `dirty` set up the project, its history and the user's uncommitted edits. `probe` is a line of JavaScript that runs in the project afterwards. `judgeFiles` shows the judge the files the agent changed.

Cases marked `heldOut` are only run once a skill's text is final. After you act on one, move it to the tuning set and write a new one.
