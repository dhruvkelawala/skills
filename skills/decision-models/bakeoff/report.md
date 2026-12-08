# Decision model bakeoff, December 2026

Sixteen decision models answered the same labelled judgments, with the same state text and question wording, on 7 December 2026. Labels were written before any call. Development cases were used to fix the wordings and the task list. Held-out cases ran once, at the end, and nothing was tuned on them.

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

Accuracy averaged over both wordings. A failed, refused or unsupported call counts as wrong. Route 77 offers every topic and is the routing result to rank by. Route 64's shortlist always contains the right topic, which makes it easier than real routing; it exists so REAX, capped at 64 options, can be compared, and the mean uses it for that reason.

| Model | Route 77 | Route 64 | Grounding | Doc match | Mean | p50 | Per 1,000 calls |
| --- | --: | --: | --: | --: | --: | --: | --: |
| `baseten/mammoth-1` | 95.5% | 95.5% | 95.8% | 81.6% | **90.9%** | 230 ms | $0.03–0.09 |
| REAX 1.4 (decisionmodels.io preview) | – | 93.8% | 93.9% | 82.8% | 90.2% | 200 ms | free preview |
| `baseten/groundhog-1` | 93.5% | 93.2% | 92.5% | 82.8% | 89.5% | 205 ms | $0.01–0.04 |
| `baseten/bison-1` | 92.2% | 93.5% | 91.5% | 83.3% | 89.4% | 225 ms | $0.03–0.11 |
| `perplexity/pplx-decider-v1.3` | 91.9% | 93.5% | 91.5% | 82.2% | 89.1% | 300 ms | under $0.02 |
| `baseten/elephant-1` | 91.9% | 93.2% | 91.0% | 78.7% | 87.7% | 215 ms | $0.01–0.03 |
| `perplexity/pplx-decider-flash-v1.3` | 89.6% | 90.3% | 92.9% | 78.2% | 87.1% | 200 ms | under $0.01 |
| Clef (Workers AI) | 95.5% | 94.8% | 89.6% | 76.4% | 87.0% | 340 ms | $0.09–0.37 |
| `google/gemini-decision-1` | 78.9% | 80.8% | 94.8% | 80.5% | 85.4% | 250 ms | $0.03–0.09 |
| Clef-flash (Workers AI) | 95.5% | 95.5% | 84.0% | 75.9% | 85.1% | 395 ms | $0.01–0.06 |
| `microsoft/decision-1.1` | 83.1% | 84.1% | 90.6% | 79.3% | 84.7% | 300 ms | $0.01–0.03 |
| Jev 1.14 through the Gateway | 79.2% | 81.2% | 89.6% | 81.6% | 84.1% | 205 ms | $0.02–0.06 |
| Jev 1.14 direct | 79.9% | 80.5% | 89.6% | 80.5% | 83.5% | 140 ms | $0.02–0.06 |
| `parallel/parallel-decisions-fast` | 77.9% | 79.5% | 94.3% | 72.4% | 82.1% | 660 ms | $1.00 |
| `openai/gpt-6-luna-decisions` | 76.6% | 78.2% | 89.6% | 74.7% | 80.9% | 300 ms | $0.03–0.08 |
| `baseten/joey-1` | 91.6% | 92.9% | 75.0% | 64.9% | 77.6% | 215 ms | under $0.01 |

On 77-topic routing REAX answered nothing, because its hosted preview takes at most 64 options; the other models scored within two points of their 64-topic result. Gateway models were called through Vercel AI Gateway with the no-training filter, so their latency includes the Gateway hop (about 65 ms, from Jev direct against Jev through the Gateway). Cost is what each call was billed where the provider reported it, otherwise list price times reported input tokens.

## Which differences are real

Paired on held-out, grouped by case: a case counts for one model when it got more of the case's two wordings right than the other model did. Exact two-sided sign test over the cases that differ.

| Comparison | Routing 77 | Routing 64 | Grounding | Doc match |
| --- | --- | --- | --- | --- |
| Mammoth against Jev | +28 / −1, p < 0.001 | +26 / −0, p < 0.001 | +13 / −1, p = 0.002 | +5 / −3, p = 0.73 |
| bison against Jev | +24 / −2, p < 0.001 | +24 / −2, p < 0.001 | +9 / −5, p = 0.42 | +7 / −2, p = 0.18 |
| Mammoth against bison | +7 / −1, p = 0.07 | +4 / −1, p = 0.38 | +8 / −0, p = 0.008 | +0 / −2, p = 0.50 |
| REAX against Mammoth | – | +0 / −3, p = 0.25 | +2 / −6, p = 0.29 | +2 / −1, p = 1.00 |

Mammoth's lead over Jev on routing and grounding is real. Document match is a tie among the strong models. Development results agreed on every one of these.

## Findings

- **Mammoth-1 is the best all-rounder** and the best calibrated (expected calibration error about 0.02–0.04 against 0.06–0.10 for Jev), so its confidence bands can be acted on.
- **The wording of the options mattered more than the choice among strong models.** The first document-match task described "matches" as allowing abbreviations, and every model then called initials and half surnames matches: 5 of 46 "unclear" development cases were caught. Rewriting the options to state the labelling rule lifted every strong model 7 to 9 points on development, and on held-out they caught 25 to 30 of 36 "unclear" cases.
- **Some models are strong only on some tasks.** joey-1 and Clef-flash route well and judge poorly; `google/gemini-decision-1` judges well and routes poorly.
- **A Jev-first cascade does not pay.** On development, Jev answering alone above 0.95 and Mammoth answering the rest reached 94–96% only by sending 37–38% of cases on, which then pay for both calls.
- **The public leaderboard did not predict these tasks.** REAX 1.4 leads the community Decision Index and tied the top group here; Mammoth sits lower on that index and led here.
- The two synthetic tasks (23 and 30 held-out cases) are too small to rank models and are not in the mean.

## Limits

- One run per call, no repeats; wording-to-wording spread was 0 to 3 points on the large tasks.
- Two of the three large tasks come from one private product, in English.
- Prices and model versions are as of 7 December 2026; the Gateway catalogue and the community index change weekly.

## Spend

About $4.75 across development, the 64-topic run, the reworded document-match run and held-out, plus a few cents of smoke runs.

## Reproduce

```sh
node skills/decision-models/bakeoff/importers/banking77.mjs
node skills/decision-models/bakeoff/bakeoff.mjs --dry-run
node skills/decision-models/bakeoff/bakeoff.mjs --split held-out --tasks banking77-routing-64
```

The private tasks need their importers and data, which live outside this repo. See the [runner README](README.md).
