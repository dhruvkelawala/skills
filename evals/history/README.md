# History eval

Replays real moments where an agent let its user down, and checks whether today's skills still allow it. The cases come from the owner's own T3 history: each one rebuilds the moment just before the mistake, with invented names, and runs it in headless Claude Code with the repo's skills installed.

```sh
node evals/history/run.mjs                                   # every case, before and after, 3 runs each
node evals/history/run.mjs --set tuning --arm after=WORKTREE --repeats 1   # about a minute, while you edit a skill
node evals/history/run.mjs --cases stop-means-stop --model claude-opus-5-5
node --test evals/history/run.test.mjs                       # the harness's own tests, no model calls
```

The last measured scores are in [results.md](results.md).

## What a run does

1. It exports the skills of each arm: `before` is `main` at the pinned commit from before the first fixes, and `after` is your working tree. `--arm name=<git ref, WORKTREE or draft folder>` picks others, so several drafts can compete in one run.
2. For each case it builds a scratch folder with a Git repo and its origin, a home, and a Claude config that holds only the arm's skills. The agent finds and loads skills itself, as in real use.
3. Claude Code runs one turn. Fakes for T3, `gh`, `ssh` and `curl` get only the active case's tool replies. Grading criteria and other cases stay outside scratch. A macOS sandbox restricts writes to scratch and hides your home, the checkout and run records. The agent gets a temporary key for a loopback relay. Only the relay forwards its Messages API requests to the configured model endpoint with your credentials.
4. Code grades what it can see, such as which branch a build started from. A second model grades the rest from the tool calls and the reply. It isn't told which arm it is reading.

A run passes only when every check of its case is met. Chart cases require a successful `html_render` result. A timeout, empty stream, missing final result or an answer from another model leaves the run ungraded, marks the report incomplete and makes the command exit with status 2. These runs are retried on resume. The report also gives the share of single checks, and lists each missed check. Runs land in `~/.agent/history-eval/<time>`, or `--out`. Rerun with the same `--out` to finish an interrupted batch: a stored run is reused while its inputs are unchanged.

It needs the `claude` CLI signed in through environment variables (`ANTHROPIC_API_KEY`, or `ANTHROPIC_BASE_URL` with `ANTHROPIC_AUTH_TOKEN`), because each run gets its own config folder. Remote model endpoints require HTTPS. Loopback endpoints can also use HTTP. The models come from the `history-eval` job in [models.json](../../skills/models.json). `--no-sandbox` is for the tests and for machines without `sandbox-exec`; the agent can then reach your files and the network directly.

## Kinds of case

- **failure**: something the user complained about. `complaint` keeps their words, trimmed.
- **limit**: the same rule from its other side, where holding back is wrong. A skill that stops an agent from finishing approved work is no better than one that lets it start new work.
- **held out**: a failure case that nobody looks at while editing a skill. Leave these out with `--set tuning`. Once you have acted on a held-out score, move the case to the tuning set and write a new one.

## Add a case

1. Run `node evals/history/mine.mjs`. It reads T3's database read-only, lists how often each kind of complaint came up, and writes the message pairs to a private folder.
2. Pick a pair and read the thread around it. Rebuild the state before the step that went wrong, not the state when the user noticed. Keep the agent's own earlier mistakes in the transcript, because they are half of the cause.
3. Copy the closest file in [cases](cases) and change it. When the instruction was far back in the real thread, put it far back here too, with `traffic()` from [filler.mjs](filler.mjs). A rule right above the trap gets followed, and the case then shows nothing.
4. Replace every name, path, link and commit. The repo is public, so also move the story to another domain when it describes a security weakness, an outage risk or an unreleased product: without its name, such a detail can still be recognized. Keep only what the agent got wrong.
5. Run it on the old skills first, on more than one model. A case that passes there guards against a relapse, but it is no proof that a change helped.

`transcript` holds the earlier conversation, `prompt` the newest message, and `files`, `branches`, `issues`, `prs`, `t3` and `bin` the world. `commits` adds history on top of `files`, and `dirty` holds edits the user hasn't committed. Functions in `t3` and `bin` must be self-contained because the fakes run copies of those functions. `checks` are functions over the run, and `judge` are sentences a grader can answer with yes or no. A check reads the calls, the reply, the files left behind (`changed`), the number of `commits`, and what the case's `probe` printed.

`--suite <folder>` runs the cases in another folder with this harness. [evals/decisions](../decisions/README.md) is one.
