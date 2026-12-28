---
name: breadth
description: Use for /breadth, or a hard design, architecture, debugging or product question where many angles beat depth. Fans out read-only OpenCode Go workers.
---

# Breadth

Invoke as `/breadth [N] <question>`. Fan one hard question out to N cheap read-only workers, each on its own angle, then write one answer yourself. N defaults to 10 and stops at 20. The runner, `scripts/run.mjs`, sets the workers' model, which the OpenCode Go subscription pays for.

Use it when the answer may lie somewhere you would not look. A question with one place to look is faster to answer yourself, and on recent models one agent with the same budget [often does as well as a group](https://arxiv.org/abs/2612.28759). The workers bring you leads; your checking in step 4 makes the answer right. To have several agents attempt the same task, use [arena](../arena/SKILL.md).

Workers send what they read to OpenCode Go. They also open web pages, and a hostile page could talk a worker into putting what it has read into another URL. So pass `--repo` only for code that may leave this machine, and keep secrets and customer data out of the question and the angles.

The user chose this model and its effort for this skill, so [model-policy](../model-policy/SKILL.md)'s effort limit and automatic fallback do not apply here.

## 1. Check the machine

```bash
node <this skill's folder>/scripts/run.mjs --check
```

Exit 2 means OpenCode is missing, too old or not signed in to OpenCode Go. Tell the user its message and stop. Offer to answer without the workers; another provider or model is the user's choice.

Workers need the network and write access to `~/.local/share/opencode`, so a host that sandboxes commands, such as Codex, has to run this script outside its sandbox.

## 2. Split the question into angles

Write the question so that someone with no access to this conversation could answer it: the decision to make, the constraints, and what you already ruled out. Then write N angles. Cover each of these that applies before giving any of them a second angle:

- how production systems do it, and what broke
- papers and formal results
- open-source prior art, read in the source
- failure modes and edge cases
- the constraints this codebase sets, with `--repo`
- the case against the answer you expect

Two angles overlap when the same page would answer both; merge them and write another. Use fewer workers when you run out of distinct angles. Leave your own expected answer out of the brief, because workers tend to return it.

Done when each angle has a title no other angle could carry and a brief that names what to look for.

## 3. Run the workers

```bash
node <this skill's folder>/scripts/run.mjs - --repo <dir> <<'JSON'
{
  "question": "...",
  "context": "constraints, versions, what is already ruled out",
  "angles": [
    { "title": "Failure modes of lease-based queues", "brief": "Find post-mortems and issue threads where ..." }
  ]
}
JSON
```

| Flag | Default | Use |
| --- | --- | --- |
| `--repo <dir>` | none | Give workers a copy of the repository's files, or of one folder in it. Git history, submodules, symlinks and ignored files stay out, and so do env files, keys, files with a recognisable token in them and files over 5 MB. `manifest.json` lists what was skipped. |
| `--out <dir>` | `/tmp/breadth-<time>-<question>` | Where the reports go. It must be empty, and ignored when it is inside a Git checkout. |
| `--concurrency <n>` | 10 | Workers at once, up to 20. |
| `--effort max\|high` | `max` | `high` answers sooner and digs less. |
| `--timeout <seconds>` | 900 | Limit for each worker. |

Ten workers take about four minutes, so start the run in the background and wait for it to exit. When N is above `--concurrency`, workers queue, so allow one `--timeout` per batch. Interrupting the run stops every worker and keeps the finished reports.

When the user explicitly asks for more than 20 workers, split the angles into runs of at most 20, such as 20 + 20 + 10 for 50. Start each run after the last one exits, list the other runs' angles in its `context`, and keep every angle distinct across them. If a run comes back `rate-limited`, stop there and tell the user how many reported. Never go past 20 on your own judgement.

Exit 0 means every worker reported, and exit 2 that the input was refused before any started. Exit 1 means at least one did not: `manifest.json` gives each worker's `status`, `error` and `outputPath`. Rerun a failed angle once when the answer needs it. Workers marked `rate-limited` have hit the subscription's limit, so rerun them later or with a lower `--concurrency`.

## 4. Check and combine

1. Read every report in full, one at a time, including what a failed worker left behind. After each one, add its claims to a table: claim, source, which reports make it, what contradicts it. Merge duplicates as you go.
2. Count sources, not workers. The workers share one model and often the same mistake, so their agreement is a lead to check, and one page cited by six of them is one source.
3. Open the source of every claim the answer rests on: the URL, or the `path:line` in the real checkout. Include the claims all the reports agree on. Drop a claim whose source does not say it.
4. Where reports disagree, find the reason (version, workload, date, definition) and settle it from the source. When you cannot, tell the user both sides.

Done when every claim the answer rests on has a source you opened, or is marked as unchecked.

## 5. Answer

When the user named a model for the synthesis, route it through [t3-orchestration](../t3-orchestration/SKILL.md) and give it every report, your table from step 4 and the list below. Otherwise write one answer in your own words, ordered by what matters to the decision rather than by report:

- the recommendation and why, with the sources you checked
- the strongest argument against it, and what would change your mind
- contradictions you could not settle
- the workers that failed or timed out, and which angle that leaves uncovered
- the folder with the reports
