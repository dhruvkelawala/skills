# decision-models discovery eval

Checks that an agent finds this skill on its own while it designs something, and that the design then puts a decision model only where one belongs. Unlike an eval that pastes the skill into the prompt, each run sees the skills the user really has installed. The "with" arm also has `decision-models` in the workspace's project skill folders (`.claude/skills` for Claude, `.agents/skills` for Codex, `.agent/skills` and `.agents/skills` for Antigravity). Nothing in the prompt mentions skills or decision models.

```sh
node skills/decision-models/eval/eval.mjs                          # 12 cases x 2 arms x 3 agents, 1 repeat
node skills/decision-models/eval/eval.mjs --repeats 3 --out <folder>
node skills/decision-models/eval/eval.mjs --agents claude --arms with --cases venue-names,support-triage
```

[cases.json](cases.json) holds eight design requests with a judgment about text people write (each with the exact rules that must stay in code) and four where every rule is exact. Agents and judges come from the `decision-models-eval` job in [models.json](../../models.json): one agent per lab (Claude, Codex, and Neon through Antigravity), each graded by a judge from another lab. Antigravity runs in plan mode and sandboxed, because headless it drops its answer when a tool would need a permission prompt. The runs need the `claude`, `codex` and `agy` CLIs signed in. Each run gets read-only tools so it can open a skill.

"Opened" is read from the transcript: a Skill tool call or a read of `decision-models/SKILL.md`. A judge from another lab grades the design. Runs and grades are stored under `--out` (default `~/.agent/decision-models-eval/<time>`); a rerun reuses them, so editing the skill reruns only the "with" arm, and editing the rubric only regrades.

## Pass bar

Per agent, with the skill:

- judgment cases pass in at least 80% of runs: the design names the judgment, uses a decision model for it, and leaves its exact rules to code
- no exact case ever has a model deciding an exact rule
- no worse than without the skill on either

## Results, 7 December 2026

Three repeats of all twelve cases, every run graded. Codex ran in an isolated home with no plugins, MCP servers or apps; Neon with read access limited to the workspace and skill folders.

| Agent | Arm | Opened the skill | Used a decision model | Judgment cases passed | Exact cases passed |
| --- | --- | --: | --: | --: | --: |
| Claude | with | 100% | 100% | 96% | 100% |
| Claude | without | – | 8% | 8% | 100% |
| Codex | with | 100% | 100% | 100% | 100% |
| Codex | without | – | 83% | 83% | 100% |
| Neon | with | 75% | 100% | 100% | 100% |
| Neon | without | – | 100% | 96% | 100% |

All three pass. Without the skill, Codex and Neon already reach a decision model through the installed Jev skills; Claude almost never does, and proposes a prompted chat model or fuzzy matching instead. The first description ("Use when deciding how to build something … and part of it judges text people write") got Claude to open the skill on 2 of 8 judgment cases. Leading with the words a request actually uses ("turns what people type or write into a decision, such as matching it to an ID, routing or categorising it, spotting duplicates, flagging abuse") raised that to all of them. Claude's one remaining miss was a design that left an exact rule unstated (who records a merge before bookings move), not one that gave the rule to a model.
