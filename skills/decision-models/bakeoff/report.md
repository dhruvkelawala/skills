# Decision model bakeoff, December 2026

Twenty-one decision models answered the same labelled judgments, with the same state text and question wording, on 17 December 2026. Labels were written before any call. Development cases were used to fix the wordings and the task list in the first run, on 7 December. Nothing was tuned on held-out cases, and the 17 December run used the same tasks, wordings and cases. Four models that appeared after that run were measured on 25 December; see [New models, 25 December](#new-models-25-december).

## Tasks

| Task | Question | Held-out cases | Source |
| --- | --- | --: | --- |
| Routing, 64 topics | Which of 64 banking topics is this customer message about? | 154 | BANKING77 test split, real messages, CC BY 4.0 |
| Routing, 77 topics | The same messages with all 77 topics | 154 | as above |
| Grounding | Do a visa applicant's own words support saving this value? | 106 | private project, invented applicants |
| Document match | Does a document establish, contradict or leave open the applicant's answer? | 87 | private project, invented applicants |
| Thread addressing | Is a Slack thread reply meant for the assistant? | 23 | private project, synthetic rows |
| Watch condition | Does a pull request snapshot show a watched condition is met? | 30 | private project, synthetic rows |

Each task was asked in two wordings. One grounding wording is the private project's production wording, which was written for Jev. The 64-topic routing task gives each message the right topic and 63 others picked by a hash of the case, the same for every model, so hosts capped at 64 options can answer.

## Held-out results

Accuracy averaged over both wordings. A failed, refused or unsupported call counts as wrong. Route 77 offers every topic and is the routing result to rank by. Route 64's shortlist always contains the right topic, which makes it easier than real routing; it exists so hosts capped at 64 options can be compared, and the mean uses it for that reason.

| Model | Route 77 | Route 64 | Grounding | Doc match | Mean | p50 | Per 1,000 calls |
| --- | --: | --: | --: | --: | --: | --: | --: |
| `s1-pro-5` (mammoth-1, Decision Models EU) | – | 95.8% | 96.2% | 81.6% | **91.2%** | 195 ms | $0.03–0.10 |
| `baseten/mammoth-1` | 95.5% | 95.5% | 95.8% | 81.6% | **90.9%** | 250 ms | $0.03–0.11 |
| `baseten/groundhog-1` | 92.9% | 93.8% | 93.9% | 82.8% | **90.2%** | 225 ms | $0.01–0.04 |
| REAX 1.5 (Decision Models EU) | – | 93.8% | 94.3% | 82.2% | **90.1%** | 220 ms | $0.01–0.03 |
| `baseten/bison-1` | 92.2% | 93.5% | 91.0% | 83.3% | **89.3%** | 245 ms | $0.03–0.13 |
| `perplexity/pplx-decider-v1.3` | 91.9% | 93.5% | 91.5% | 82.2% | **89.1%** | 240 ms | under $0.02 |
| `baseten/elephant-1` | 91.9% | 93.2% | 91.5% | 78.7% | **87.8%** | 225 ms | $0.01–0.04 |
| Clef-flash (Workers AI) | 95.5% | 95.5% | 87.7% | 79.9% | **87.7%** | 275 ms | $0.01–0.07 |
| Clef (Workers AI) | 95.8% | 95.5% | 90.6% | 77.0% | **87.7%** | 310 ms | $0.07–0.44 |
| `perplexity/pplx-decider-flash-v1.3` | 89.6% | 90.3% | 92.9% | 78.2% | **87.1%** | 190 ms | under $0.01 |
| `google/gemini-decision-2` | 81.5% | 81.5% | 92.0% | 82.8% | **85.4%** | 170 ms | $0.02–0.12 |
| `google/gemini-decision-1` | 78.9% | 80.8% | 94.8% | 80.5% | **85.4%** | 245 ms | $0.03–0.11 |
| Jev 1.16 through the Gateway | 81.2% | 81.8% | 92.5% | 81.0% | **85.1%** | 210 ms | $0.02–0.07 |
| Jev 1.16 direct | 80.5% | 80.8% | 93.4% | 81.0% | **85.1%** | 145 ms | $0.02–0.07 |
| `microsoft/decision-1.1` | 83.8% | 83.4% | 91.0% | 78.7% | **84.4%** | 300 ms | $0.01–0.04 |
| Jev 1.14 through the Gateway | 79.5% | 80.8% | 90.6% | 81.6% | **84.3%** | 205 ms | $0.02–0.07 |
| Jev 1.14 direct | 78.9% | 81.5% | 89.2% | 81.0% | **83.9%** | 140 ms | $0.02–0.07 |
| `parallel/parallel-decisions-fast` | 77.9% | 79.2% | 93.9% | 75.9% | **83.0%** | 625 ms | $1.00 |
| `openai/gpt-6-luna-decisions` | 76.6% | 78.2% | 89.6% | 74.7% | **80.9%** | 250 ms | $0.03–0.10 |
| `baseten/joey-1` | 91.6% | 92.9% | 75.0% | 64.9% | **77.6%** | 220 ms | under $0.02 |
| `s1-fast-2` (Blink v0.3, Decision Models EU) | – | – | 87.3% | 76.4% | – | 180 ms | under $0.02 |

REAX 1.5 and `s1-pro-5` take at most 64 options per question and `s1-fast-2` at most 16 (26 by 25 December), so they answered no 77-topic routing and, for `s1-fast-2`, no routing at all. Gateway models were called through Vercel AI Gateway with the no-training filter and an `only` filter pinning each model's provider, so their latency includes the Gateway hop (about 65 ms, from Jev direct against Jev through the Gateway). Decision Models' models ran on its EU tier. Cost is what each call was billed where the provider reported it, otherwise list price times reported input tokens. Jev 1.16 is shown at TypeSafe's standard price, $0.042 per million input tokens from 1 January 2027; the December runs were billed at the launch price, half that.

REAX 1.4, which tied the top group on 7 December (93.8% on 64-topic routing, 93.9% grounding, 82.8% document match), was switched off on 16 December. REAX 1.5 replaces it and needs the account to accept Decision Models' Terms 1.7.0.

## Which differences are real

Paired on held-out, grouped by case: a case counts for one model when it got more of the case's two wordings right than the other model did. Exact two-sided sign test over the cases that differ.

| Comparison | Routing 77 | Routing 64 | Grounding | Doc match |
| --- | --- | --- | --- | --- |
| Mammoth against Jev 1.16 | +26 / −1, p < 0.001 | +24 / −0, p < 0.001 | +7 / −3, p = 0.34 | +2 / −1, p = 1.00 |
| bison against Jev 1.16 | +22 / −2, p < 0.001 | +23 / −2, p < 0.001 | +4 / −6, p = 0.75 | +3 / −0, p = 0.25 |
| Mammoth against bison | +7 / −1, p = 0.07 | +4 / −1, p = 0.38 | +9 / −0, p = 0.004 | +0 / −2, p = 0.50 |
| Mammoth against groundhog | +8 / −1, p = 0.04 | +3 / −0, p = 0.25 | +6 / −2, p = 0.29 | +5 / −6, p = 1.00 |
| Jev 1.16 against Jev 1.14 | +9 / −6, p = 0.61 | +4 / −5, p = 1.00 | +9 / −2, p = 0.07 | +4 / −3, p = 1.00 |
| `gemini-decision-2` against `gemini-decision-1` | +10 / −3, p = 0.09 | +6 / −5, p = 1.00 | +1 / −6, p = 0.13 | +9 / −4, p = 0.27 |
| REAX 1.5 against Mammoth | unsupported | +0 / −3, p = 0.25 | +2 / −6, p = 0.29 | +2 / −1, p = 1.00 |
| `s1-pro-5` against Mammoth | unsupported | +1 / −0, p = 1.00 | +1 / −0, p = 1.00 | +0 / −0, p = 1.00 |

Mammoth's routing lead over Jev is real, and so is its grounding lead over bison. Document match is a tie among the strong models. Development results agreed on every one of these, and on development Mammoth's grounding lead over Jev 1.16 was also significant (+26 / −3, p < 0.001).

## New models, 25 December

The weekly watch found four new models with a no-training route through an approved provider: Cloudflare's Clef 2 and Clef-omni on Workers AI, and Decision Models' `s1-fast-tee` and `s1-vision-2` on its EU tier. Each answered the held-out cases of every task once, with the same tasks, wordings and scoring as above, alongside same-day runs of `baseten/mammoth-1` and Jev 1.16 direct as controls.

| Model | Route 77 | Route 64 | Grounding | Doc match | Mean | p50 | Per 1,000 calls |
| --- | --: | --: | --: | --: | --: | --: | --: |
| Clef 2 (Workers AI) | 96.4% | 96.4% | 85.8% | 79.9% | **87.4%** | 290 ms | $0.07–0.44 |
| Clef-omni (Workers AI) | 95.5% | 94.8% | 86.3% | 76.4% | **85.9%** | 275 ms | $0.04–0.28 |
| `s1-fast-tee` (Decision Models EU, attested hardware) | – | – | 87.3% | 76.4% | – | 160 ms | $0.01–0.03 |
| `s1-vision-2` (Decision Models EU) | – | – | 87.3% | 76.4% | – | 180 ms | $0.01–0.02 |
| `baseten/mammoth-1`, control | 95.5% | 95.5% | 95.8% | 81.6% | **90.9%** | 285 ms | $0.03–0.11 |
| Jev 1.16 direct, control | 80.8% | 81.8% | 93.4% | 81.6% | **85.6%** | 190 ms | $0.02–0.07 |

Both Decision Models variants take at most 26 options per question, so they answered no routing. Latency from this machine was 33 ms slower for Mammoth and 49 ms slower for Jev than on 17 December, so compare the new models' latency with these controls, not with the main table.

| Comparison | Routing 77 | Routing 64 | Grounding | Doc match |
| --- | --- | --- | --- | --- |
| Clef 2 against Mammoth | +5 / −2, p = 0.45 | +4 / −2, p = 0.69 | +4 / −18, p = 0.004 | +5 / −6, p = 1.00 |
| Clef-omni against Mammoth | +3 / −3, p = 1.00 | +1 / −2, p = 1.00 | +2 / −20, p < 0.001 | +4 / −12, p = 0.08 |
| `s1-fast-tee` against Mammoth | unsupported | unsupported | +1 / −15, p < 0.001 | +7 / −13, p = 0.26 |
| `s1-vision-2` against Mammoth | unsupported | unsupported | +1 / −15, p < 0.001 | +7 / −13, p = 0.26 |
| Clef 2 against Clef (17 December) | +3 / −2, p = 1.00 | +5 / −2, p = 0.45 | +4 / −10, p = 0.18 | +12 / −8, p = 0.50 |

- **No pick changes.** Clef 2 has the highest routing score measured so far, but it is not significantly ahead of Mammoth there, it is significantly behind on grounding, and it costs about four times as much per routing call. It is not significantly different from Clef on any task.
- **Clef-omni routes as well as Mammoth and judges worse.** Its routing probabilities are poorly calibrated (ECE about 0.22, against about 0.03 for Mammoth), so its confidence bands should not be acted on.
- **`s1-fast-tee` and `s1-vision-2` are `s1-fast-2`.** Both gave the same answer as `s1-fast-2` on 17 December on every held-out case. `s1-vision-2` serves the same weights at the same revision, and every `s1-fast-tee` answer reports `model_version` `s1-fast-2`; the answers themselves carry no attestation, so the TEE guarantee rests on Decision Models' description. Running on attested hardware cost no accuracy and no latency, at $0.051 per million input tokens against $0.034.
- **The controls held.** Mammoth gave the same answer as on 17 December on every held-out case, and Jev 1.16 changed on at most four cases per task.

## Findings

- **Mammoth-1 is the best all-rounder.** It leads or is within the noise of the leader on every large task, and its calibration (expected calibration error about 0.08 across tasks, against about 0.10 for Jev) means its confidence bands can be acted on.
- **Mammoth-1 is also served in the EU.** Decision Models' pinned `s1-pro-5` runs the same weights in FP8 and gave the same answers on all but two cases, about 55 ms faster than the Gateway from this machine. It caps a question at 64 options and 8,192 input tokens, and a request at 3 questions.
- **`gemini-decision-2` is no better than `gemini-decision-1` overall.** Routing rose about 2.6 points and grounding fell 2.8, neither significant, and the mean is unchanged at 85.4%. It is about 75 ms faster, takes audio and video as well as images and PDFs, and is among the best calibrated here (ECE about 0.07).
- **REAX 1.5 scores the same as REAX 1.4.** Its mean, 90.1%, ties groundhog-1 and is within the noise of Mammoth on held-out, though Mammoth's grounding lead was significant on development (+18 / −6, p = 0.02). It costs about a third of Mammoth per call and is well calibrated (ECE about 0.07), but takes at most 64 options and 3 questions per call.
- **Jev 1.16 is slightly better than 1.14, not significantly.** The mean rose about 1.2 points, most of it on grounding (+9 / −2, p = 0.07).
- **The wording of the options mattered more than the choice among strong models.** The first document-match task described "matches" as allowing abbreviations, and every model then called initials and half surnames matches: 5 of 46 "unclear" development cases were caught. Rewriting the options to state the labelling rule lifted every strong model 7 to 9 points on development, and on held-out they caught 25 to 30 of 36 "unclear" cases.
- **Some models are strong only on some tasks.** joey-1 and Clef-flash route well and judge poorly; the `gemini-decision-*` models judge well and route poorly.
- **A Jev-first cascade pays only in latency.** With Jev 1.16 answering alone at 0.95 or above and Mammoth taking the rest, the cascade matched Mammoth on grounding and document match while sending 24% of cases on, and on routing sent 39%. At Jev's standard price that saves under a fifth of Mammoth's cost on grounding and nothing on document match.
- **Answers are repeatable.** The twelve Gateway models answered the held-out cases three times between 7 and 17 December; each mean moved by 0.7 points or less, and no ranking changed.
- **The public leaderboards did not predict these tasks.** REAX 1.4 led the community Decision Index and tied the top group here; Mammoth sits lower on that index and led here.
- The two synthetic tasks (23 and 30 held-out cases) are too small to rank models and are not in the mean.

## Not run

- Eleven Gateway decision models have no route that disallows prompt training, so they were left out: `nace-ai/drex-max-v2` and `drex-max-v1.2`, `subquadratic/subq-snap-1.3`, `liquid/d1.3-ultra`, `d1.2-ultra` and `d1.2`, `heygen/heygen-decision-1` and its turbo, `modaic/mo`, `convaiinnovations/laya` and `scaledown/scaledown-classify-1`.
- Torchcast Decision 4B on Decision Models takes at most 16 options and 4,096 input tokens; it was not added.
- LangChain's `langchain/raven-1`, a model for judging whole agent trajectories that reached the Gateway by 25 December, has no route that disallows prompt training, so it was left out.
- `nace-ai/drex-max-v2.5`, on the Gateway by 1 January 2027, has no route that disallows prompt training either, so it was left out.

## Limits

- One run per call, no repeats; wording-to-wording spread was 0 to 3 points on the large tasks.
- Two of the three large tasks come from one private product, in English.
- Prices and model versions are as of 17 December 2026, 25 December for the four new models, and 1 January 2027 for Jev 1.16's price; the Gateway catalogue and the community indexes change weekly.

## Spend

About $4.75 for the 7 December runs. On 17 December, about $1.83 for the Jev 1.16 runs and about $4.90 for this full run: $2.19 held-out and $2.69 development, including REAX 1.5.
On 25 December, about $0.60 for the four new models and the two controls, held-out only. On 1 January 2027, nothing: the week's changes needed no run.

## Reproduce

```sh
node skills/decision-models/bakeoff/importers/banking77.mjs
node skills/decision-models/bakeoff/bakeoff.mjs --dry-run
node skills/decision-models/bakeoff/bakeoff.mjs --split held-out --tasks banking77-routing-64
```

The private tasks need their importers and data, which live outside this repo. See the [runner README](README.md).
