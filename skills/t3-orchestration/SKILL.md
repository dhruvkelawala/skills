---
name: t3-orchestration
description: Use when a user names a model, lab or harness (Neon, Sol, Astra, Deep Seek, Codex, Antigravity) for a worker, reviewer or thread, or switches models.
---

# T3 orchestration

Each short name the user says maps to one provider instance and one model in the `aliases` of [models.json](../models.json). Route the name, confirm it once, and start the work. Routing is a lookup, not research: three tool calls from the user's words to a running child.

In Pi Roam (you have `pi__*` tools), first run `cat <this skill's folder>/../hosts/pi-roam.md` in the shell. It gives Pi's call for each T3 tool named here. There, run the router as `route.mjs --host pi <name>`. It prints the provider's name, the model and the thinking level, and one script under that page's Helpers heading does steps 2 and 3. Refusals, stages, briefs and the Google rule below hold there too.

`../hosts/t3.md` lists T3's call for each job.

## 1. Route the name

Run the router from this skill's folder with the name as the user said it and any effort, leaving out counts and the task:

```sh
node <this skill's folder>/route.mjs "neon high"
```

It takes a short name, a lab or harness name, or a full model id, which it routes by family. Copy what it prints, unchanged:

- `delegate_task.target` for a delegate, subagent or reviewer.
- `t3_thread_launch.modelSelection` for a new thread.

An effort the user names overrides the alias default. When an alias lists its `efforts`, the router refuses any other. When the routed instance and model are the thread's own and the user asked for no other settings, the host's native subagent tool applies instead.

The alias table is the single source of truth for which instance and model id a name means. It outranks memory files, earlier briefs and run records. Memories still decide which name a kind of work gets, such as "this project builds on Sol". An older model id a memory pins to the same name is history.

**Done when** you hold a target that route.mjs printed. When it prints an error, show it to the user and ask which model they meant.

### A request with several stages

Some requests name a model for each stage: "cast 50 deep seeks across the web, feed the outputs to Neon xhigh to synthesize, then run experiments".

- Route each named stage on its own. A name and its effort cover that stage only, and a stage with no name keeps its skill's job or the thread's model.
- Names joined by a slash ("Neon/Sol") are separate names. Route each, and ask when one is refused or it is unclear whether the user wants one or both.
- Start a stage once the one it reads from has finished, and give it those outputs.
- When a stage's route is refused or unavailable, hold that stage and every stage that needs it, and tell the user. Never run it on another stage's model.
- When the stages are that whole sequence, a literature swarm, a synthesis, then experiments, follow [expedition](../expedition/SKILL.md) with the names the user gave.
- Read-only research workers on the Deep Seek alias are a [breadth](../breadth/SKILL.md) run, which pins the same model, keeps its own default effort unless the user names one, and says how to batch a large count. Its runner refuses `low`, so at that effort start delegates on the routed target instead.

## 2. Confirm once per thread

T3 expects one `orchestrator_capabilities` call per thread before the first `delegate_task`. Call it with `search` set to the router's `verify.search`. Read one fact from the result: whether the provider named in `verify.providerInstanceId` lists that exact id. A longer id, such as a fast version, is another model. Proxies re-export the same model under other providers, some under disguised ids, so other providers in the result are noise. The router's provider is the only candidate.

The `antigravity` provider may list Claude, OpenAI/GPT or other non-Google (third-party) models. Never select one there, even when the proxy exposes it or another thread uses it: Antigravity runs only Google's own models, as [model-policy](../model-policy/SKILL.md) requires.

When this thread already confirmed the same provider and model, skip the call.

**Done when** you know whether the routed provider lists the model.

## 3. Start the work

Send `delegate_task` or `t3_thread_launch` with the printed target and the brief. Before sending, check that a target on `antigravity` carries one of Google's own models; for any other model, go back to step 1 and use the router's target.

When the routed provider does not list the model, or the call fails with `model_unavailable` or `provider_unavailable`, tell the user the provider, the model and the error, and hold that piece of work for their call. The same model on a different provider is a substitution too. model-policy's automatic fallback covers skill jobs; a model the user named waits for the user.

### Goal-first briefs

When the target is the `build-default` job's model at `high`, brief the outcome and let the child plan its own route. Give it:

- **Goal:** the result the user wants, and why.
- **Data sources:** the issue, docs, code paths, records or URLs that hold the facts.
- **Acceptance bar:** the checks and evidence that show the work is done.
- **Hard guardrails:** the required verification, review and merge gates, [model-policy](../model-policy/SKILL.md) with its Antigravity rule, the base branch and PR target, and what is out of scope.

These replace step-by-step file choreography, such as which file to open or edit next. Name a file only as a data source or a scope limit. State every guardrail in full: the freedom covers the route, never a verification, review or merge gate. A skill that sets its own brief or launch message keeps it.

**Done when** the child is running on the routed target, or the user knows exactly which route failed.

## Updating the routes

Edit `aliases` and `instances` in models.json. An alias has a `driver`, a `model`, a default `effort`, optional extra `names` and, where the model takes only some, its `efforts`; an instance gives the provider instance id for a driver and the name of its effort option. `piProviders` gives the provider's name in Pi Roam for each driver. `node --test models.test.mjs hosts.test.mjs` checks that every model runs through its own family's instance or Pi provider.
