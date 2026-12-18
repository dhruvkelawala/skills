---
name: decision-models
description: Use before you propose or plan any design that turns what people type or write (messages, names, emails, descriptions, comments) into a decision, such as matching it to an ID or record, routing or categorising it, spotting duplicates, flagging abuse, or approving a request. Also use before writing an alias map, keyword list, regex over user text, fuzzy matcher, or an LLM prompt that only returns a label. Gives the measured decision models to use (Mammoth-1 and others), keeps exact rules in code, and shows how to spike.
---

# Decision models

A decision model reads a state (text or JSON) and typed questions (yes/no, pick one, score) and returns a probability for every answer. It writes no prose. Measured on real judgments in December 2026, the best ones answer in about 200 to 250 ms, cost $0.01 to $0.10 per 1,000 calls, and beat both hand-kept maps and general LLM prompts on the fuzzy part of a decision. Your sense that "an AI call" is slow, costly and unreliable comes from chat models; price decision models from the numbers here.

The design rule: **the exact rule stays in code, and a decision model makes the fuzzy judgment inside it.**

## 1. Find the judgments

While the design is still open, list every place it judges text that people write freely: names, messages, descriptions, documents, answers. Signals that one is hiding:

- a map, alias table or config entry per item, keyed by names people type loosely
- a keyword list or regex over user text
- a fuzzy-match library or edit-distance threshold
- an LLM prompt whose only output is a label, a pick from a list, or yes/no
- an issue that prescribes one of these ("add a field to the config for each name")

For each judgment, write one line: the **floor** that stays in code, and the **question** the model answers. Put the lines in the plan or design you show the user, under `Judgments:`.

```
Judgments:
1. Resolve the venue name a person types to a venue id
   floor: exact id or slug match in code; ids not in our table are refused
   question: choice over our venue list, act at ≥ 0.9, otherwise ask the person
```

**Complete when** every judgment has its floor and question, or the plan says `Judgments: none, because …` with the reason.

## 2. Keep the floor in code

Code owns whatever must be exact or must never be loosened: permissions and trust checks, money and limits, parsing fixed formats (dates, codes, IDs), arithmetic, counting, and lookups of known keys. The model answers only the fuzzy part, inside that floor. It may make a decision stricter, never looser. A trust check written as a model question makes real mistakes; the same check in code, with the model resolving which named thing the person means, does not.

## 3. Pick the model

Held-out accuracy from [the bakeoff](bakeoff/report.md) (17 December 2026), on cases no model or wording was tuned on. Routing picks one of all 77 banking topics for a real customer message; grounding asks whether a person's own words support saving a value; document match asks whether a document establishes, contradicts or leaves open an applicant's answer.

| Model (Gateway id) | Routing | Grounding | Document match | Typical latency | Per 1,000 calls |
| --- | --: | --: | --: | --: | --: |
| `baseten/mammoth-1` | 95.5% | 95.8% | 81.6% | 250 ms | $0.03–0.11 |
| `baseten/groundhog-1` | 92.9% | 93.9% | 82.8% | 225 ms | $0.01–0.04 |
| `baseten/bison-1` | 92.2% | 91.0% | 83.3% | 245 ms | $0.03–0.13 |
| `perplexity/pplx-decider-v1.3` | 91.9% | 91.5% | 82.2% | 240 ms | under $0.02 |
| `baseten/joey-1` | 91.6% | 75.0% | 64.9% | 220 ms | under $0.02 |
| `google/gemini-decision-2` | 81.5% | 92.0% | 82.8% | 170 ms | $0.02–0.12 |
| `typesafe-ai/jev-1.16.0` (direct) | 80.5% | 93.4% | 81.0% | 145 ms | $0.01–0.04 until 31 Dec 2026, then $0.02–0.07 |

Pick the first that fits:

1. **No network call allowed**, or the data must stay on the machine: self-host an open-weights model such as Kev or mammoth-1's weights, then spike it. If the data only has to stay in the EU, Decision Models serves mammoth-1 there as `s1-pro-5` (same answers in the bakeoff, about 195 ms), within 64 options and 8,192 input tokens per question.
2. **Images, audio, video or PDFs** in the state: `google/gemini-decision-2`.
3. **Latency matters more than accuracy**, such as a per-keystroke check: Jev 1.16 direct (`https://api.typesafe.ai/v1/systemone`), about 145 ms. Send `jev-1.16.0`, not `jev-latest`, which still points to 1.14. See `building-with-typesafe-jev`.
4. **High-volume routing among many labels, cost first**: `baseten/joey-1` or `baseten/groundhog-1`. Not for yes/no judgments, where joey drops to 75%.
5. **Anything else**: `baseten/mammoth-1`. Best or within the noise of the best on every task, and its probabilities are well calibrated, so its confidence bands can be trusted.

A Jev-first cascade, where cases Jev 1.16 answers below 0.95 go to Mammoth, matched Mammoth on the two yes/no tasks while sending a quarter of cases on, and on routing still sent 39%. It cuts median latency but saves little money at Jev's standard price, so call Mammoth alone unless median latency matters. When this table is more than 60 days old or a new model is named, rerun the bakeoff ([runner](bakeoff/README.md)) before relying on the ranking.

## 4. Write the question

- One question per concern. Two independent facts are two questions in the same request, not one combined question.
- Put your labelling rule into the option descriptions. In the bakeoff, rewriting one task's options to state the rule (initials and half surnames are "unclear", not "matches") moved every strong model up 7 to 9 points, more than the gap between any two good models.
- Give a choice a way out: a "none of these" option, or a companion yes/no asking whether any option fits.
- Act on bands, not the top answer: act above a high bar, ask a person or check in the middle, reject below. Set the bars on labelled cases and on what a wrong action costs.
- Some hosts cap a choice at 64 options; the Gateway models above took 77 without trouble.

## 5. Spike before rejecting

A decision model is rejected only with evidence:

- a spike on real cases that misses the bar
- no signal in the state for the model to read
- a path that must make no network call, with no self-hosted option
- a floor that must stay exact (step 2)

Guessed latency, guessed cost and "LLMs are unreliable" are not evidence. A failed first attempt is not a verdict: try a second input or question shape before concluding.

The spike takes about ten minutes:

1. Pull 10 to 30 cases shaped like the real data and write the expected answer for each before any call. Use made-up or redacted cases by default. Real records (customer messages, personal details, documents) go to a hosted model only after the user approves sending them to each named provider; prefer a route with zero data retention. The Gateway's no-training filter does not cover requests made with the team's own provider keys, so name those terms when you ask.
2. Write them as a task for the [bakeoff runner](bakeoff/README.md), with two wordings.
3. Run it against two or three models from step 3 and read accuracy, the share decided alone at ≤5% error, p50 and p95 latency, and cost per 1,000.
4. Record the result in the `Judgments:` line. With no key available, write `not spiked`, never `doesn't fit`.

## Calling a model

Through Vercel AI Gateway, one `AI_GATEWAY_API_KEY` reaches every model in the table. For data people wrote, send the no-training filter and pin the provider with `only`. Neither covers the team's own provider keys, and a team routing rule that rewrites the model to a virtual model can override `only`, so before real records go out, check that the team holds no provider keys for them (or that the user accepted those providers' own terms), and check its routing rules or turn on a team provider allowlist that holds to the approved providers.

```ts
import { experimental_decide } from "ai";
import { gateway } from "@ai-sdk/gateway";

const result = await experimental_decide({
  model: gateway.decision("baseten/mammoth-1"),
  state: { message, venues },
  questions: {
    venue: { type: "choice", instructions: "Which venue does the person mean?", criteria: venueDescriptions },
  },
  providerOptions: { gateway: { disallowPromptTraining: true, only: ["baseten"] } },
});
```

The bakeoff's [adapters](bakeoff/adapters.mjs) show the raw HTTP shapes for the Gateway, System One hosts (Jev, Clef, Kev) and their answers.
