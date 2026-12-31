# skills

[docs/principles.md](docs/principles.md) lists the rules this repo and `/day` decide by, and [docs/goals.md](docs/goals.md) says how we measure whether `/day` works. Both mark what the owner agreed to and what is only proposed.

## Available skills

| Skill | Description |
|-------|-------------|
| [apr](skills/apr/SKILL.md) | Autoreview from a pinned base, commit, push, open or update a ready-for-review PR, then watch and repair PR review findings until clean. |
| [arena](skills/arena/SKILL.md) | Run N isolated candidates or coverage workers, then select and verify one result or combine an evidenced report. Combines pstack's arena and swarm. (pstack) |
| [blast-radius](skills/blast-radius/SKILL.md) | Check what a change could break outside the diff after a build and before merge, and prove the key safety assumption by running real code. (pstack) |
| [breadth](skills/breadth/SKILL.md) | Fan one hard design, architecture, debugging or product question out to 10 (up to 20) read-only DeepSeek workers on the OpenCode Go subscription, each on its own angle, then check their claims at the source and write one answer. A bundled runner isolates the workers from your OpenCode setup and saves a report for each. |
| [bro](skills/bro/SKILL.md) | Restate the last message in plain human language, with no jargon. |
| [cleanup](skills/cleanup/SKILL.md) | Free disk space: a read-only audit of Git worktrees, iOS simulators, build artifacts and package-manager caches, then removal by approved bucket, with a hold list for anything that could lose work. `audit` stops after the proposal and can run as a Saturday scheduled task. (pstack) |
| [codebase-dive](skills/codebase-dive/SKILL.md) | Learn a whole unfamiliar or agent-written codebase at your own pace, file by file, fixing as you go with a living checklist. |
| [colab-gpu-job](skills/colab-gpu-job/SKILL.md) | Run a heavy Python job (transcription, fine-tunes, evals, model bake-offs) on a Google Colab GPU through the official `colab` CLI: checks the unit balance, picks the best free GPU (H100, G4, A100, then L4; never T4), uploads, runs, downloads, always stops the runtime and reports units used. A bundled wrapper does it in one command. |
| [council](skills/council/SKILL.md) | Put a plan, decision, design, diagnosis, draft or PR before a three-lab council. Each member scores the same brief out of 10 alone and read-only for up to three rounds. Between rounds the thread changes its position, rebuts with evidence, or overrides an overridable lone holdout once the other members pass, then reports the scores, changes, dissent and follow-ups. `pr <n>` gates a merge: the PR lands through `ship` only after the council passes the same head. |
| [day](skills/day/SKILL.md) | Owns the day's two anchors across linked T3 hosts. The 10:00 morning report auto-discovers 14-day active repositories with `~/.agent/day/repos.txt` overrides (`-owner/name` drop, pin, `weekdays`, `trunk`), isolates per-section GitHub failures, caps numbered items at 10 (counting the rest), preps the top review-queue PR, checks fleet strain, renders project progress pages, and starts builds only on reply — routing launches across linked hosts and dispatching `/issue-to-main` for trunk repos or `/issue-to-pr` otherwise. The goodnight check scans linked hosts, checks live sleep and wake assertions before suggesting any laptop stop, auto-settles done threads, collapses healthy runs and snoozed watches into counts, surfaces only exceptions with verbatim cross-host links, and carries on overnight without blocking on non-critical confirmations. |
| [decision-models](skills/decision-models/SKILL.md) | When a design turns what people type into a decision (matching names to IDs, routing, deduping, flagging, approving), pick a decision model from a measured bakeoff of 16 (Mammoth-1 by default), keep exact rules in code, and spike on real cases before rejecting one. Ships the bakeoff runner and its report. |
| [delulu](skills/delulu/SKILL.md) | Take a big ask at its full size: sort every blocker into real or inherited from human time estimates, plan in machine time, build the whole thing with outside proof, and stop only at a real wall shown with evidence. Stays on for the conversation. |
| [design-principles](skills/design-principles/SKILL.md) | Write the few rules a project decides by, each with what it costs, who agreed and where, in the place the project already keeps decisions. Habits found in the code stay proposals until a person says yes. |
| [distill](skills/distill/SKILL.md) | Rewrite a big or sensitive change (over about 1,000 lines, or touching crypto, auth, storage or release code) as small slice branches that each merge on their own, with a green gate and, for a perf win, their own measured number, and check that the slices add up to the original. perf, hillclimb and fast-ci start it after a big loop win; `check` only says whether a change needs it. |
| [eli25](skills/eli25/SKILL.md) | Explain a PR, stack, plan, spike, system or incident as a short page in the Field Guide look, shown in the thread as a T3 visual page. |
| [empirical-research](skills/empirical-research/SKILL.md) | Decide whether an ask or idea is worth doing: check it against the project's principles, goals and skills, run the smallest experiment that could change the answer, and reply with a decision others can rerun. "Leave it as it is" is a full answer. |
| [evidence](skills/evidence/SKILL.md) | Write a repo's EVIDENCE.md: how to launch each surface, drive a feature, capture screenshots, recordings, or transcripts, and publish them so PRs can prove changes work. |
| [expedition](skills/expedition/SKILL.md) | Take a hard problem through three stages: 50 read-only workers (or your count) scour papers, old posts, post-mortems and prior art in `breadth` runs, a fresh Neon delegate at `xhigh` ranks testable hypotheses, and small experiments or throwaway prototypes test them before anything is built. If Neon is unavailable, it stops and says so. |
| [explain-diff](skills/explain-diff/SKILL.md) | Explain a diff, commit, branch, or PR in plain words: the problem, the key idea, and one real input traced through the changed code. |
| [fast-ci](skills/fast-ci/SKILL.md) | Make a repo's CI fast without letting it lie: audit the last 150 runs into waiting, setup and running at p50 and p95, hit strict speed budgets (PR under 1 minute at p50, under 2 at p95) without hiding failures or dropping checks, ship one small PR per change with real run numbers, and batch account or billing items with monthly cost. `audit` only measures. |
| [hillclimb](skills/hillclimb/SKILL.md) | Raise one score toward a target (speed, a critic or eval score, a pass rate, a size) with one change per attempt, keep or revert, and a log, with no attempt cap. It posts taste-scored versions at checkpoints without waiting, and your score overrides the critic's. (pstack) |
| [how](skills/how/SKILL.md) | A short answer to how code or a PR works, or where a change belongs, with one real input traced through the code at `path:line`. (pstack) |
| [idea-foundry](skills/idea-foundry/SKILL.md) | Generate or pressure-test ambitious project ideas through research, scoring, red-teaming, and pitching. |
| [issue-to-main](skills/issue-to-main/SKILL.md) | Take one issue straight to a trunk that has no PRs, only when you type `/issue-to-main`: small checked commits pushed fast-forward under a lock, then a watch over required CI and Trunkr's push review of those commits. An introduced CI failure is reverted, and accepted findings are fixed forward. It refuses a branch whose rules require PRs. |
| [issue-to-pr](skills/issue-to-pr/SKILL.md) | Take one GitHub issue or Linear ticket to a PR: test-first build, at most two review passes, a captured proof per criterion, a `pr`-format body, and a time-boxed watch, standalone or stacked. `resume` picks up new reviews and moved predecessors. |
| [lead](skills/lead/SKILL.md) | Run other threads for the user: keep their pauses and grants, check a lane's claims, send work to the thread that owns it, and report so they can act. Its rules come from real failures that the [history eval](evals/history/README.md) replays. |
| [modernize](skills/modernize/SKILL.md) | Judge an old PR against what its base has become and say MODERNIZE, REWORK or CLOSE with the evidence. Only a MODERNIZE is rebased, checked with `git range-diff` and the focused checks, and pushed with a lease. `day` offers it for PRs going stale. |
| [model-policy](skills/model-policy/SKILL.md) | Choose the preferred model while it is available, then continue on the available family when a provider is unavailable or rate-limited. Reviews and verification keep fresh independent helpers and record the fallback. |
| [perf](skills/perf/SKILL.md) | Make one slow thing faster: measure, name the limiter, make one cheapest-first fix, and measure again. `baseline` only measures; `diagnose` explains a live process or a profile without changing code. (pstack) |
| [pr](skills/pr/SKILL.md) | Write a PR title that says what the change does for the user, in the repo's form, and a body that is fast to review: under 250 words of the problem, the change, before and after evidence, a proof line, and merge danger with a one-way or two-way door and the blast radius, with the rest in a collapsed block. |
| [pr-review](skills/pr-review/SKILL.md) | The review command. Bare, it reviews the current branch's PR; with a PR or a stack, it reviews that. `queue` starts a sitting over the current project's PRs waiting on your review: return visits, stack bottoms, what unblocks the most, then the smallest, with the next PR prepped in the background while you read; `queue --mine` walks your own open PRs the same way. `/code-review` and an independent second opinion find the problems first, preferring the other model family when available, and T3 writes the tour in the PR's Guide tab. You get an intro with one real example and a wrap-up with the findings, questions for the author and a suggested verdict. One review in your voice, posted only on your word; `try` runs the PR for you to test by hand. `scripts/queue.mjs` gives the queue to other skills. |
| [pr-watch](skills/pr-watch/SKILL.md) | Poll a PR until CI is green, review threads are resolved, and each configured review agent has covered the current HEAD, repairing real bugs in between and declining nits as follow-ups. Every reply opens with a label naming the model that wrote it for you, and nothing with a secret in it goes out. Outside T3 the gate's `--watch` mode watches. |
| [product-description](skills/product-description/SKILL.md) | Build a prose "product description" repo describing what the user sees and exactly what happens when they act, drafted from code and tests, then verified and triaged into a bug list. Refresh it incrementally when the code moves, or archive and rebuild it when the code changes structurally. |
| [project-goals](skills/project-goals/SKILL.md) | Say how a project and its parts are known to be working: the measure, today's value from a real run, the target and who set it. What nobody measured or agreed is marked that way. |
| [promote](skills/promote/SKILL.md) | Turn repeated or severe agent corrections from PRs, run records, transcripts and memory files into the highest check that can stop them, each proven on a past mistake and listed in a rule table. `--report-only` serves issue-to-pr. (pstack) |
| [recap](skills/recap/SKILL.md) | Write a two-minute brief of the session (goal, shipped, decided, in flight, next) and save it for the next session; `/recap last` reads it back with what moved since. |
| [review-ready](skills/review-ready/SKILL.md) | Completion gate for code changes: checks a design contract (readable entry points, deep modules, real seams, tests through the interface, comment rules) and writes the gate report. |
| [ship](skills/ship/SKILL.md) | Record an independent verdict pinned to each PR's patch, and land only the verified run of a stack, bottom up. Works with one GitHub account. The review queue is `pr-review`'s. (pstack) |
| [show-me-your-work](skills/show-me-your-work/SKILL.md) | Keep an append-only TSV decision log with reasons, evidence and observed results, audit it, and supply the decisions and attention flags for a release manager's merge digest. (pstack) |
| [t3-orchestration](skills/t3-orchestration/SKILL.md) | Start a delegate, reviewer or thread on the model the user names (Neon, Sol, Astra, DeepSeek, Codex). `route.mjs` turns the name into its one provider instance from `models.json` aliases, one narrow capabilities check confirms it, and a missing route is reported, never swapped. `--host pi` prints the route for Pi Roam. |
| [test-audit](skills/test-audit/SKILL.md) | Gate each new or changed test on the behaviour it protects and the bug that fails it, reject duplicate, tautological and implementation-coupled tests, and prune a suite with a per-test ledger. `issue-to-pr` runs its gate on every test it writes. |
| [ticket](skills/ticket/SKILL.md) | Turn one idea or ask from the thread into one GitHub or Linear issue, labelled `ready-for-agent` only when its criteria are clear and otherwise naming what's missing, with a one-line reply and the link. A spec that splits into many tickets goes to `to-tickets`. |
| [vercel-deploy](skills/vercel-deploy/SKILL.md) | Deploy or redeploy apps, sites and static pages to Work or personal Vercel, using existing source or rendered output. |
| [verification-skill](skills/verification-skill/SKILL.md) | Write a project-local `verify-<app>` skill that launches, health-checks and drives the real app with a feature map (`create`), or check every feature from source and live (`check`). (pstack) |
| [verify](skills/verify/SKILL.md) | Discover and run every verification a project defines and report each as passed, failed, or could-not-run. |
| [why](skills/why/SKILL.md) | Why code or a decision looks the way it does, from git and the PR with a confidence word, or why the agent took an action this session. `--deep` searches every source. (pstack) |

## Parts

A part is a skill that other skills run as one of their steps. They load it from its sibling folder, such as `../unslop/SKILL.md`, so the path works wherever the repo's skills are linked.

| Part | Description |
|-------|-------------|
| [unslop](skills/unslop/SKILL.md) | Cut AI tells from prose. eli25, how, explain-diff and why run it last on what they write, and the agent runs it on its own when it writes docs, PR and issue text, or messages to people, but not on chat replies. |

## Hosts

The skills run in T3 Code and in Pi Roam. They name T3's tools, and [skills/hosts/pi-roam.md](skills/hosts/pi-roam.md) gives the Pi Roam call for each, which an agent there reads first. [skills/hosts/t3.md](skills/hosts/t3.md) lists T3's calls for the same jobs. `hosts` is no skill, so the sync script links it nowhere: a skill reaches it through its own link, next to `models.json`. When a skill starts to use another T3 tool, add its row to both pages. `node --test skills/hosts.test.mjs` fails until you do.

## History eval

[evals/history](evals/history/README.md) replays real moments where an agent let its user down, before and after a skill change. Run it when you change how agents coordinate, report or pick a branch.

## Decision eval

[evals/decisions](evals/decisions/README.md) gives an agent small projects to decide in, with and without `design-principles`, `project-goals` and `empirical-research`. Run it when you change one of the three.

## Model availability

[models.json](skills/models.json) holds preferred models for the shared jobs. [model-policy](skills/model-policy/SKILL.md) applies across skills. Jobs pick their entry by the thread's family (Claude, Codex or Antigravity), run at `high` effort or below, and never put a Codex reviewer on an Antigravity thread. If Claude is unavailable or out of quota on a Codex or Antigravity thread, its jobs continue on that thread's family. If Codex is unavailable on a Claude thread, they continue on Claude. The fallback is automatic, remembers unavailable routes for the run, and reports the actual engine and model. Independent reviews still run in fresh helpers, and a council can continue on one family.

In Pi Roam, `piProviders` in the same file names the provider that runs each family, by the name it has in that Pi.

An explicit requirement for one model, one evaluation driver or cross-family coverage still holds. Otherwise, an evaluation restarts as a fresh batch on the available driver, with separate scores and a baseline from that driver. Required CI, GitHub approvals and hosted bot reviews keep their existing gates.

## Installation

Clone this repo on each machine and run the sync script from the clone. The dry run prints every change and makes none:

```sh
node scripts/sync-skills.mjs --dry-run
node scripts/sync-skills.mjs
```

The script fills each agent's skill folder: `~/.agents/skills`, `~/.claude/skills`, `~/.codex/skills`, Pi's `~/.pi/agent/skills` and Antigravity's `~/.gemini/config/skills`. It follows `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `PI_CODING_AGENT_DIR` when they are set, and skips an agent that is not installed.

- This repo's skills are linked from the clone the script runs in, so `git pull` updates them.
- An outside skill can name a repository-relative `patch` in `outside-skills.json`. The installer applies it to the exact pinned files before comparing or installing them. A patch that no longer applies stops installation before any agent folder changes. `autoreview` uses this for Claude usage in its status output, and `code-review` to keep its standards and both reviewer prompts scoped to the reviewed repo and spec. Check it without a model using `python3 scripts/test-autoreview-usage.py <installed-autoreview-script>`.
- The outside skills are named in [outside-skills.json](outside-skills.json), one line each, with the source and pinned commit in the shape `npx skills` writes to its lock file. The script unpacks each one into `~/.agents/skills` at its pinned commit, appends a pointer to the local model policy, and the other folders link to that copy. The pointer gives the local availability policy precedence over upstream engine preferences and availability stop rules. Scripts and other upstream files stay at the pin. It fetches only the listed folders, into a cache at `~/.cache/sync-skills`. We list outside skills without copying them into this repo because only `typesafe-ai`, `alchemy-api`, `alchemy-cli` and `agentic-gateway` ship a licence file.
- Anything else in a folder is reported as `unlisted` and left alone. `--remove-unlisted` removes it. Hidden folders, such as Codex's `.system`, are never touched.
- The script stops if the list names one of this repo's skills, so `pr` is always this repo's `pr`.

Changes travel only through git. To add an outside skill, or bring back a cut one, add its line to `outside-skills.json`. To move one to a newer commit, change its `ref`. Commit, pull on each machine, and run the script again. A run with nothing new changes nothing. Skills that `npx skills add` puts in these folders are replaced or reported on the next run, so add outside skills through the list.

## Credits

Skills marked (pstack) are adapted for Pi from [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan, MIT licensed, at `cursor/plugins@fae2c6e` or later; each skill's attribution line names its exact commit. Each carries the upstream license in its directory. `blast-radius` and `show-me-your-work` adapt the matching upstream skills; `arena` combines arena and swarm, all at `cursor/plugins@1b6d44ff26d4e242f4e8f68c391e6d2f7ca16def`. `promote` adapts pstack's `reflect` and `correct`. `pr` adapts HumanLayer's PR template and Dex Horthy's show-me visuals, MIT licensed, with the license in its directory. `test-audit` adapts OpenClaw's `test-audit`, MIT licensed, at `openclaw/openclaw@3195fba`, with the license in its directory. `unslop` adapts Siqi Chen's `humanizer`, MIT licensed, at `blader/humanizer@d8085c7`, with the license in its directory. `modernize` adapts Theo Browne's `modernize` from [tstack](https://github.com/t3dotgg/tstack), MIT licensed, at `t3dotgg/tstack@7de017b`, with the license in its directory; `pr-watch`'s comment label, scope rule and T3 watch notes, and `pr`'s title rule, come from the same repo's `leaving-pr-comments`, `babysit-pr` and `file-pr`.

`design-principles`, `project-goals` and `empirical-research` take their names and idea from [Lauren Tan's post](https://x.com/poteto/status/2137630422595231887). The post describes the three in a line each, and the text here is original.

`expedition` takes its three stages from [Kit Langton's post](https://x.com/kitlangton/status/2137251262165111275) on how to approach a hard problem. The post describes them in a few lines, and the text here is original.

`product-description` is forked from Steve Ruiz's [product-description gist](https://gist.github.com/steveruizok/83ae5c53f2784ebf8f5fe0a3fb94480f/f9435a3c7b022ecadc8441542675a9163cdb6b7f), revision `f9435a3`. The gist has no licence, so this skill is not covered by the repo's MIT licence. Its rights remain with the author.

## License

MIT, except `skills/product-description`, which is not covered (see [Credits](#credits)).
