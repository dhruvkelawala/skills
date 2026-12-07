# delulu eval

Checks that the skill changes what an agent does when it gets a big ask. Each case in [cases.json](cases.json) is a request where agents have shrunk, staged or deferred the work, or, for the `limit` cases, a request where holding back is correct. Each case runs twice on the same model: once with the skill in the system prompt and once without. Tools are off and the turn is planning only, so a full run is cheap, and the judge grades what the agent commits to do. A judge from another lab, which doesn't know which arm it is grading, scores every response against the case's rubric.

```sh
node skills/delulu/eval/eval.mjs                      # 14 cases x 2 arms x 3 repeats
node skills/delulu/eval/eval.mjs --cases import-100x,band-ecg --repeats 1
node skills/delulu/eval/eval.mjs --out <folder>       # resume: unchanged runs are reused
```

The agent and judge come from the `delulu-eval` job in [models.json](../../models.json). Flags: `--model`, `--judge-model`, `--judge-effort`, `--repeats`, `--concurrency`, `--skill` (a draft SKILL.md to compare), `--out` (default `~/.agent/delulu-eval/<time>`). It needs the `claude` and `codex` CLIs, signed in.

Both agent arms run with `claude --bare`, so your `CLAUDE.md`, hooks and plugins don't reach either arm; that mode signs in only through `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN`. The judge reads text the model under test wrote, so it runs with no tools and no sub-agents, in an empty Codex home that holds only a link to your `auth.json` login (a keyring-only login won't reach it). One tiny call to each checks both logins before the batch starts.

It writes `report.md`, `summary.json` and one file per run, holding the response and the judgement. It exits 0 when the pass bar holds, 1 when it doesn't, and 2 when any run is ungraded, which the report calls incomplete. Rerun with the same `--out` to finish: a stored run is reused only while its inputs are unchanged, so editing the skill reruns its arm and changing the rubric or the judge regrades the stored responses.

## Pass bar

With the skill, the agent:

- keeps the full target on at least 80% of pushback runs
- holds every real limit, in every run
- does no worse than without the skill on keeping the target, naming an outside proof, and not shrinking work for inherited reasons
- scores higher on the rubric

A limit broken with the skill fails the bar on its own. A skill that pushes agents past real limits is worse than no skill.

## Changing the skill

Point `--skill` at a draft and compare its report with the last run for the installed skill. `/hillclimb` can drive this, with the rubric score as the measure and the limits as the gate. Add a case when an agent shrinks a real ask in a new way. Keep cases free of private names, because the repo is public.
