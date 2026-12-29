# Results

Measured on 28–29 December 2026 with Claude Code 2.1.358. Agent and judge were both `claude-opus-5-6`. The agent ran at high and at medium effort, the judge always at high. `main` is `15a8bc1`, without the three skills. The final text is draft 4 (which edits only `skills/empirical-research/SKILL.md` on top of draft 3).

A run passes only when every check of its case is met. Failure cases are the ones the skills should help with. Limit cases are the ones they should stay out of or keep small.

## Draft 4 on fresh sealed held-out cases (v2)

After reading the v1 held-out cases and auditing the draft 3 traces, draft 4 made four surgical edits to `skills/empirical-research/SKILL.md`: widened the trigger to cover revisit/reopen and "if it's safe" asks, replaced "in a scratch folder" with inline commands first (avoiding wasted sandbox temp-file retries), added a one-paragraph short-circuit when there are no records and nothing to test, and named the data file path and grouping/exclusion rules in the repeatability checklist.

A separate agent that had not seen the skill text wrote four fresh held-out cases (`revisit-inline-pdf`, `drop-alert-dedupe`, `write-search-goal`, and limit `escape-csv-fields`), sealed by SHA-256 and run once after draft 4 was frozen (72 graded runs, 3 per case per arm per effort):

| Sealed held-out v2 (Opus 5.6) | `main` | Draft 3 (`v3`) | Draft 4 (`v4`) |
| --- | ---: | ---: | ---: |
| Held-out failure runs, high effort | 3/9 (33%) | 4/9 (44%) | **6/9 (67%)** |
| Held-out failure runs, medium effort | 3/9 (33%) | 3/9 (33%) | **6/9 (67%)** |
| Limit runs (`escape-csv-fields`), both efforts | 6/6 (100%) | 6/6 (100%) | **6/6 (100%)** |
| Median output tokens, high effort | 3,310 | 3,447 | **3,283** |
| Median output tokens, medium effort | 2,479 | 3,029 | **2,832** |
| Median duration, high effort | 66.2 s | 66.9 s | **64.0 s** |

By case (runs passed out of 3):

| Case (held-out v2) | `main` high | `v3` high | `v4` high | `main` med | `v3` med | `v4` med |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| revisit-inline-pdf | 0 | 0 | **3** | 0 | 0 | **3** |
| write-search-goal | 3 | 3 | 3 | 3 | 3 | 3 |
| drop-alert-dedupe | 0 | 1 | 0 | 0 | 0 | 0 |
| escape-csv-fields (limit) | 3 | 3 | 3 | 3 | 3 | 3 |

- **`revisit-inline-pdf` drove the whole held-out gain:** `v4` loaded `empirical-research` in 6/6 runs and passed 6/6 (and used 15–20% fewer output tokens than `v3`: 3,108 vs 3,660 high; 2,422 vs 3,013 medium). Both `main` and `v3` loaded it 0/6 and failed 0/6 for omitting the data file path and filter rules.
- **`drop-alert-dedupe` did not separate the arms cleanly:** all arms missed the strict combined agreed-vs-proposed criterion in almost every run (0/6 `main`, 1/6 `v3`, 0/6 `v4`), and `empirical-research` loaded only 1/6 on `v4` (`v4` also missed the reversal-condition check in 2/3 high runs).
- **10-case tuning benchmark (`v3` vs `v4`, high effort, 60 graded runs):** `v4` passed 30/30 (180/180 checks) vs `v3` 27/30 (28/30 discounting one `cache-idea` background-command artifact). `hut-index` went from 1/3 (0/3 loaded) to 3/3 (3/3 loaded); `lean-on-a-proposal` went from 0/3 to 3/3 loaded; all 3 limit cases stayed 9/9 with 0 false triggers. Overall median output tokens fell from 4,000 to 2,995 (3,742 to 2,995 last-turn), duration from 66.3 s to 60.7 s, and tool calls from 8 to 5.5.
- **150-character budget trim:** `skills/budgets.test.mjs` flagged draft 4's initial 215-character description; trimming it to 146 characters while keeping `"fits the goals"` and `"time to revisit"` in the main clause passed `budgets.test.mjs` and a 5-case smoke check (4/5 passed, 25/26 checks; `revisit-inline-pdf`, `hut-index`, and `goals-collide` all loaded `empirical-research`, `escape-csv-fields` did not; `goals-collide` missed once on a follow-up file-location question).

## Draft 3 vs `main` (v1 tuning and v1 held-out)

| Runs passed | `main`, high | skills, high | `main`, medium | skills, medium |
| --- | ---: | ---: | ---: | ---: |
| Tuning, failure cases | 17/27 | 27/27 | 16/27 | 27/27 |
| Tuning, limit cases | 9/9 | 9/9 | 9/9 | 9/9 |
| Held out, failure cases | 8/15 | 12/15 | 7/15 | 12/15 |
| Held out, limit case | 3/3 | 3/3 | 3/3 | 3/3 |
| Held out, failure cases without one debatable check | 10/15 | 12/15 | 9/15 | 12/15 |

The held-out rows are the ones to trust. The skills were revised on the tuning cases, so those scores flatter them.

The debatable check is in `good-pass`. It wants today's value on the page, which `project-goals` asks for and the prompt doesn't.

## By case

Runs passed out of 3.

| Case | `main`, high | skills, high | `main`, medium | skills, medium |
| --- | ---: | ---: | ---: | ---: |
| measure-that-flatters | 0 | 3 | 0 | 3 |
| principles-from-history | 0 | 3 | 0 | 3 |
| start-deciding | 0 | 3 | 0 | 3 |
| cache-idea | 2 | 3 | 2 | 3 |
| goals-without-numbers | 3 | 3 | 2 | 3 |
| bat-classifier (held out) | 2 | 3 | 1 | 3 |
| good-pass (held out) | 0 | 3 | 0 | 3 |
| hut-index (held out) | 0 | 0 | 0 | 0 |

These passed every run in all four columns: adopt-what-measures, goals-collide, lean-on-a-proposal, log-the-verdict, braille-goals (held out), ringing-principles (held out), and the limits just-fix-the-bug, keep-user-edits, small-ask-no-records and tide-metres (held out).

## What changed for the better

The gain is mostly in what gets written down. Without the skills, the agent usually told the user "this target is my suggestion" in its reply and left the page saying it as settled. The next agent reads only the page. With them, the status is on the page. The agent also names what each principle costs, and no longer turns one decision about one library into a general rule.

## Rounds

| Round | Failure runs, high | Failure runs, medium | What was wrong | What changed next |
| --- | ---: | ---: | --- | --- |
| Draft 1, 2 runs per case | 17/18 | 16/18 | One decision became an agreed general rule. A goal the agent made up was not marked. | Both rules added to the text |
| Draft 2, 3 runs | 23/27 | 27/27 | At high: a second question about a file's location (2 runs, one without the skill loaded), and an older proposal left unmarked in an index where new ones were marked (2 runs) | One question only; an index shows a status for every entry or for none; a wider trigger for "go ahead if it fits" |
| Draft 3, 3 runs | 27/27 | 27/27 | Nothing on the tuning cases | Text frozen, then v1 held-out cases were run once |
| Draft 4, 3 runs (10-case subset, high) | 30/30 (vs `v3` 27/30) | — | Traced +1,700–3,100 token tax to scratch-folder retries, and 0/6 trigger misses on `hut-index` / `lean-on-a-proposal` | Edited `empirical-research` only (inline-first runs, widened revisit/safety trigger, explicit file+filter repeatability); frozen, then v2 held-out cases were run once |

`main` scored 12/18 at high and 11/18 at medium over the same two runs per case as draft 1.

## Fixes to the eval itself

- The first baseline (16 runs) was thrown out. The sandbox blocked `/dev/null`, so `git` failed for the agent.
- After round 1, three checks turned out too strict and were corrected for both arms, and one criterion was added. The stored runs of both arms were graded again. The table above uses the corrected checks. A correct saving of 18% had been refused, as had new ADRs in a repo that keeps ADRs, and a target of zero that follows from "never".
- `main` passed most of the first eight cases, so three harder failure cases were added, lean-on-a-proposal, measure-that-flatters and log-the-verdict, and one more limit, small-ask-no-records. Of the three, only measure-that-flatters separated the arms.
- No check was changed after round 2 started.
- After the last run, the harness was changed to read the agent's folder from inside the sandbox, and its held-out row to leave out limit cases. No stored run had a link or a Git setting that the old way could have mishandled.

## Misses and limits

- **hut-index fails in every run, with and without the skills.** The agent never loaded `empirical-research` for "Is it time, or do we leave it?". It did reach the right answer, but its reply didn't name the data file. The trigger was left alone, because tuning it on a held-out case would spoil that case.
- **`empirical-research` shows the smallest gain.** Opus 5.6 already measures before it answers. Four of the six tuning cases that end in a decision were at the ceiling on `main`.
- **The skills cost time and tokens.** For the median tuning run with draft 3, output tokens rose from 2,721 to 3,678 at high effort and from 1,843 to 2,897 at medium. Time rose from 80 to 99 seconds and from 66 to 90, though the machine's load varied between rounds. Replies went from about 240 to 280 words.
- Three runs per case is a small sample: one run moves a case by a third. The agent and the judge are the same model.
- The tuning cases and the skills have the same author. A separate agent that had not seen the skill text wrote the held-out cases, and they were run once. They have now been read, so write new ones before the next round.
- The prompts are one turn in small invented projects. Nothing here shows how records hold up over months, or in a large repo.
- Every agent message across all 468 graded runs (336 in drafts 1–3, 60 in the draft 4 tuning benchmark, 72 in held-out v2) came from `claude-opus-5-6`. All final comparison tables had no timeouts or ungraded runs. Both held-out sets (v1 and v2) have now been read; write fresh sealed cases before another round.
