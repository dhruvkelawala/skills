# Decision model bakeoff

Runs the same labelled judgments through every decision model in [contestants.json](contestants.json) and scores them side by side. Every model gets the same state text and the same question wording. Only the wire format differs, and [adapters.mjs](adapters.mjs) owns that.

```sh
node skills/decision-models/bakeoff/bakeoff.mjs --dry-run                 # calls, tokens and cost; no network
node skills/decision-models/bakeoff/bakeoff.mjs --limit 4                 # smoke run: 4 cases per task, every answer sampled
node skills/decision-models/bakeoff/bakeoff.mjs                           # every dev case, every contestant with a key
node skills/decision-models/bakeoff/bakeoff.mjs --out <folder>            # resume: stored answers are reused
node skills/decision-models/bakeoff/bakeoff.mjs --split held-out          # only once, at the end
```

Flags: `--tasks`, `--contestants`, `--wordings` (comma lists), `--limit`, `--repeats`, `--concurrency` (per contestant, default 4), `--fixtures` (comma list of folders), `--out` (default `~/.agent/decision-bakeoff/runs/<time>`).

## Keys

Most contestants (`gw-*`) go through Vercel AI Gateway's decision endpoint, so one `AI_GATEWAY_API_KEY` covers Jev, Baseten's models, Google's `gemini-decision-*` models, OpenAI's decisions model, Perplexity Decider, Microsoft and Parallel. Every Gateway request carries the no-training filter and an `only` filter naming the contestant's `provider`, and an answer from any model other than the one asked for is not scored; only models with a no-training route are listed. `--out` must be a new folder or an earlier run's, outside this skill. The Gateway reports what each call was billed, and the report uses that over the list price. `jev-1.14` and `jev-1.16` also run direct to TypeSafe (`TYPESAFE_API_KEY`), to measure the Gateway hop. Clef runs on Workers AI (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`). Decision Models' REAX and `s1-*` models run on its EU tier (`DECISIONMODELS_API_KEY`); REAX 1.5 also needs the account to accept their Terms 1.7.0.

A contestant without its key, or without a URL part such as `KEV_BASE_URL`, is listed under "Could not run". It is never replaced by another model. Self-hosted contestants (`kev-27b`, `karpo-decision-31b`) run when their base URL is set.

## Fixtures

A fixture folder holds one folder per task, each with:

- `task.json`: `id`, `type` (`noul` or `choice`), `options` for a choice, `source`, and two or more `wordings`. A wording is `{ instructions, criteria? }`, and `{{name}}` fills from a case's `vars`.
- `cases.jsonl`: one case per line, `{ id, split: "dev" | "held-out", state, expected, category?, vars?, options? }`. A noul's `expected` is `true` or `false`.

By default the runner reads the public tasks in [fixtures/](fixtures/), and only the two it ships (listed below, pinned by content hash in `bakeoff.mjs`) run without naming models. Tasks built from private projects live outside this repo, for example in `~/.agent/decision-bakeoff/fixtures`, written by importers kept beside them. Pass their folder with `--fixtures`, and the runner then also requires `--contestants`, so every model that receives private cases is named. The Gateway's no-training filter covers only `gw-*` contestants, and Vercel does not apply it to requests that use provider keys added to your Gateway team (BYOK); those, and direct endpoints, follow the provider's own terms. A team routing rule that rewrites a model to a virtual model can also override the request's `only` filter. Before sending private cases, check two things: the team holds no provider keys for the providers you name, or the user has accepted those providers' own terms for this data; and the team has no routing rules for those models, or a team provider allowlist holds them to approved providers ([Vercel](https://vercel.com/docs/ai-gateway/security-and-compliance/disallow-prompt-training)).

| Task | Kind | Cases | Source |
| --- | --- | --- | --- |
| `banking77-routing` | choice of 77 intents | 154 dev, 154 held-out | [importers/banking77.mjs](importers/banking77.mjs), BANKING77 test split, CC BY 4.0 |
| `banking77-routing-64` | the same messages, 64 intents each: the right one and 63 picked by a hash of the case | 154 dev, 154 held-out | same importer; for hosts capped at 64 options |

Results from the December 2026 run are in [report.md](report.md).

## What the report shows

Per task, wording and contestant:

- **Accuracy.** A failed, refused or malformed answer counts as wrong, and so does a Gateway answer from a model other than the one asked for (`served by …`).
- **Decided alone at ≤5% error.** The share of all cases the model can act on by itself, taking its most confident answers first and stopping before mistakes pass 5%. The rest would go to a person or a second opinion.
- **ECE and Brier.** Calibration: whether 0.9 means right nine times in ten.
- **p50 and p95 latency** from this machine, for successful calls.
- **Cost per 1,000 calls**, from the input tokens each provider reported and the price in `contestants.json`.

`summary.json` also holds accuracy by case category.

## Rules for a fair run

- Labels are written before any call. Held-out is run once, at the end, after the wordings and contestants are fixed.
- Prices and endpoints in `contestants.json` carry the date they were checked and a source link. Re-check them before a run that will set the skill's table.
- OpenAI's predicate takes no yes/no criteria, so they join its instructions. The report notes it.
