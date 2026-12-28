# Results

Measured on 28 December 2026 with Claude Code 2.1.358. Agent and judge were both `claude-opus-5-6`. The agent ran at high and at medium effort, the judge always at high. `main` is `15a8bc1`, without the three skills. The final text is draft 3.

A run passes only when every check of its case is met. Failure cases are the ones the skills should help with. Limit cases are the ones they should stay out of or keep small.

## Final comparison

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
| Draft 3, 3 runs | 27/27 | 27/27 | Nothing on the tuning cases | Text frozen, then the held-out cases were run once |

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
- Every agent message in the 336 graded runs came from `claude-opus-5-6`. The runs of the final tables had no timeouts or ungraded runs.
