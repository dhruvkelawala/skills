# Pi Roam

You are in Pi Roam when your code mode tool lists `pi__*` namespaces. The skills name T3 Code's tools, which don't exist here. This page gives Pi's call for each. Everything else a skill says still holds: its order, limits, gates and what waits for the user.

Make the calls inside a code mode script, as `tools.<name>(...)`. Before the first use of a call, read its signature with `api("<name>")`. When `api` doesn't find a name, this Pi lacks that plugin or you are a subagent, and [what a subagent can't do](#what-a-subagent-cant-do) applies. Say which one, and never replace a missing call with a polling loop.

A **thread** is a session, and its `threadId` is the session's workspace id. Yours is in the `<where>` part of your prompt. A **child** or **delegate** is a subagent. An **environment** is a machine of this Pi, so one list of sessions covers every machine and no call takes an `environmentId`.

## The calls

| Job | In T3 | In Pi Roam |
| --- | --- | --- |
| Start a helper | `delegate_task` | `pi__subagents__tools__spawn({ name, task, model, location })`, as [helpers](#helpers) shows |
| Check a model | `orchestrator_capabilities` | `pi__providers__model_provider__models({ query })`, part of the same script |
| Read a helper's answer | `task_status` | It arrives as a message, so end the turn. `pi__subagents__tools__answer({ name })` reads the latest one once. |
| Stop a helper | `task_cancel` | `pi__subagents__tools__stop({ name })` |
| This thread | `t3_thread_configuration` | `pi__sessions__session__config({})` |
| List threads | `t3_thread_list` | `pi__things__workspace__workspaces({ kind: "pi__sessions__session" })` and `pi__agent_to_agent__messages__list({})`, as [threads](#threads) says |
| Read a thread | `t3_thread_read` | `pi__agent_to_agent__messages__answer({ session, entries })` |
| Start a thread | `t3_thread_launch` | `pi__sessions__session__make`, then `pi__agent_to_agent__messages__send`, as [threads](#threads) shows |
| Message a thread | `t3_thread_send` | `pi__agent_to_agent__messages__send({ session, message })`. It waits for the run to end, as mode `queue` does. `steer: true` goes into the run. |
| Interrupt a thread | `t3_thread_interrupt`, `t3_thread_wait` | `pi__agent_to_agent__messages__stop({ session })`. It is over when the session's row in `workspaces` no longer says `working`. |
| Settle a thread | `t3_thread_organize` | `pi__things__workspace__archive({ workspace })`. `restore` brings it back. |
| Link a thread | the returned `link` | `[<name>](/at/w/<workspace id>)`, also in records, where the id is read back from it |
| Fresh context | `freshContext: true` | None. Follow the skill's path for skipping it, as [skill notes](#skill-notes) says. |
| Machines | `t3_environment_links`, `t3_environment_read` | `pi__things__workspace__things({ kind: "pi__environments__machine" })`, then [a short read on each](#machines) |
| Projects | `t3_project_list`, `t3_project_clone`, `t3_project_create` | `workspaces({ kind: "pi__coding__project" })`. Clone with git on the machine, then `pi__coding__project__make({ workspace, name, folder, machine })`. |
| Own worktree | `t3_worktree_status`, `t3_worktree_handoff` | git, as [worktrees](#worktrees) says |
| Watch a PR | `watch_pull_request`, `unwatch_pull_request` | `jalco__roam_git__tools__watch({ number })` and `unwatch({ number })`, from a checkout of the PR's repository. End the turn after `watch`: a change wakes you. |
| Link a PR | `link_pull_request` | Nothing to call. Pi finds the PR of the branch the session has checked out. |
| Review guide | `write_pull_request_guides`, `read_pull_request_guide` | `sumo__guide__tools__write({ pulls: [{ repo: "owner/name", number }] })` and `sumo__guide__tools__read({ repo, number })`, as [skill notes](#skill-notes) says. The user reads it in the Guide tab of the PR, on the Pull requests page or in the pane beside the chat. |
| Schedule | `schedule_task` | `dbachelder__automation__tools__schedule({ name, prompt, cron, zone })`, with the user's time zone. 10:00 every day is `0 10 * * *`, and Saturday noon is `0 12 * * 6`. |
| Wait for a command | `t3_background_wait` | `dbachelder__automation__tools__wait` with a gate, as [waiting](#waiting) shows |
| Show a page | `html_preview`, `html_render` | `pi__html_widgets__widget__make`, then `pi__things__workspace__open`, as [pages](#pages) shows |
| Show a running app | `preview_open`, `device_open` | Web: `pi__ports__forwards__open({ port, name })`, and give its `url`. Simulator: open it on the Mac that runs it, and say which Mac. |

## Helpers

Ask the router for Pi's route, with a name the user said or with the job entry's `model` and `effort`:

```sh
node <the folder above hosts>/t3-orchestration/route.mjs --host pi "<name or model id> <effort>"
```

It prints `{ providerName, model, thinking }`. Provider ids differ per Pi, so look the id up by that name, and match the model id exactly:

```js
const want = { providerName: "…", model: "…", thinking: "high" }; // the router's output
const providers = await tools.pi__providers__model_provider__models({ query: want.model });
const found = providers.find((p) => p.name === want.providerName && p.models.some((m) => m.model === want.model));
if (!found) return { unavailable: want };
return await tools.pi__subagents__tools__spawn({
  name: "Council: retry plan r1 Neon",
  task: "<role, brief and everything it needs>",
  model: { provider: found.provider, model: want.model, thinking: want.thinking },
});
```

- **Same model elsewhere.** Other providers list the same models. The router's provider is the only candidate, and the Google plan's provider runs only Google's own models. `unavailable`, or a `note` that says it never ran, is an unavailable model: model-policy's fallback applies to a job, and a model the user named waits for the user.
- **Fields.** `title` goes in `name`, which must be unique in the session, so put the round or attempt in it where T3 takes a `clientRequestId`. `role` goes in the first line of `task`. The helper sees only `task`.
- **Waiting.** Without `wait`, start every helper in one script and end the turn. Each answer wakes you. Use `once: true` in a `Promise.all` only for short jobs whose answers the same script needs.
- **Worktree isolation.** Helpers share your folder, and move with you when you change it. For `isolation: "worktree"`, run `git worktree add` first and pass `location: { folder }`. On another machine, add `machine`.
- **The thread's family** comes from the model id in `pi__sessions__session__config({})`: a GPT model is a Codex thread, a Google model an Antigravity thread, anything else a Claude thread.
- **`delegate_task` is unavailable** only when you are a subagent. As the main agent, `spawn` stands in for it, so skip a skill's local-reviewer fallback. An `engine` entry still runs through the autoreview script in the shell.

### What a subagent can't do

A subagent can't spawn, message other sessions, schedule or wait on a gate. When a child's own work needs helpers, such as preparing a PR's review with its reviewers or a loop that ends in distill, start it as a session instead. Or spawn those helpers yourself, next to the child, and pass their reports on. If you are the subagent, do what you can alone, and return what is missing to the main agent as a gap.

## Threads

```js
const { session } = await tools.pi__sessions__session__make({
  workspace: project,            // the project's row in workspaces
  name: "Build #12: cache layer",
  model: { provider, model, thinking }, // looked up as for a helper
});
await tools.pi__agent_to_agent__messages__send({ session, message: "/issue-to-pr 12" });
```

- Leave `location` out for the project's own folder. For an existing worktree, pass `location: { kind: "folder", location: { machine, folder } }`.
- An agent there finds a skill by its description. `/issue-to-main` has no description to find, so send its file too: "Read `<skills>/issue-to-main/SKILL.md` and follow it: /issue-to-main 12".
- A made session does nothing until the message arrives. Send it in the same script, and keep `session` as the thread id.
- **Finding sessions.** `workspaces` lists the places where your agents have a role, with `attention` (`working`, `needs-you`, `failed` or `none`) and `touchedAt`. `messages__list` lists the sessions you can message, a page at a time through `next`. Use both, and drop your own. Neither lists archived sessions. When a project or session you need is missing, or a call is refused, ask once with `pi__things__workspace__ask_elevation({ workspace, why })` and end the turn. Never report a list you couldn't read in full as complete.
- **Reading.** `answer` gives final answers only. For anything else, ask that session's agent with `send`. `pi__sessions__session__config({ session })` gives its machine and folder, where git shows its branch and `gh pr view` its PR.
- **Being woken by another thread.** A Private session takes only one reply to each message it sent. A spec's thread, whose tickets report twice, must be shared. Check `shared` in its config before the first launch, and ask the user when it is `false`.
- **A coordinator** is a place where one conversation starts and follows threads for the user. In one, `api("badlogic__coordinator__coordinator")` has `start`, `tell` and `look`, and those replace `make` and `send`.

## Worktrees

Check with `git rev-parse --show-toplevel --abbrev-ref HEAD` and `git worktree list`. A project can give each new session its own worktree, on a branch named `pi/<id>`. `sumo__worktrees__tools__info({})` says whether it did.

- **On `pi/<id>` with no commits of its own:** this is the build's worktree. Fetch, then `git switch -c <branch> <remote>/<base branch>`.
- **On the main checkout:** `git worktree add -b <branch> <repository>.worktrees/<branch, slashes as dashes> <remote>/<base branch>`, then `pi__sessions__session__configure({ location: { folder } })`. It holds from your next tool call, in this same turn, so carry on without a continuation prompt.
- **On another branch's worktree:** start a new session, as the skill says.
- **To continue an existing branch or PR:** `sumo__worktrees__tools__checkout({ ref })`, with a branch name or `#123`. It moves this session. Without that plugin, use `git worktree add` and `configure`.

## Waiting

`wait` runs a script from `~/.agents/gates` every few minutes and wakes you when it passes. Read `dbachelder__automation__tools__gates({})` first. A gate passes on exit 0, waits on 1, and counts anything else as broken. The skills' watch scripts use 0 for clean, 1 for pending and 2 for "needs action", so run them through this gate, `settled`, and add it to the library when it is missing:

```sh
#!/usr/bin/env bash
# Passes once a check has an answer, good or bad.
# Usage: settled <command> [args...]
# Example: settled node /path/to/trunkr-push-watch.mjs --repo owner/name --sha abc123
# Exit 0: the command exited 0 or 2. 1: it exited 1, not yet. 3: anything else.
"$@"; case $? in 0 | 2) exit 0 ;; 1) exit 1 ;; *) exit 3 ;; esac
```

Pass the command without its own `--wait` or `--watch`, with full paths, and set `until`. When you are woken, run the command once more and act on what it prints.

## Machines

One script reads them all by moving your own location and moving it back. Helpers without a `location` of their own move with you, so while any of yours is running, give the script to one `once` helper instead.

```js
const home = (await tools.pi__sessions__session__config({})).location;
const machines = await tools.pi__things__workspace__things({ kind: "pi__environments__machine" });
const command = `uname -s; uptime; df -Pk "$HOME" | tail -1; sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null || grep -E "MemTotal|MemAvailable" /proc/meminfo`;
const rows = [];
try {
  for (const { thing, name } of machines) {
    try {
      await tools.pi__sessions__session__configure({ location: { machine: thing, folder: "/" } });
      rows.push({ name, said: (await tools.bash({ command, timeout: 20 })).output });
    } catch (error) { rows.push({ name, failed: String(error) }); }
  }
} finally {
  await tools.pi__sessions__session__configure({ location: home });
}
return rows;
```

`df` gives free disk in its fourth column, in KB. On macOS a pressure level of 1 is fine, 2 is a warning and 4 is critical. On Linux, under 10% of memory available is a warning and under 5% is critical. A `failed` row is an unreachable machine. A remote laptop's sleep settings can be read the same way.

## Pages

1. Render a visual-explainer page with `--t3`, which leaves out the reply bar. Fix what the renderer's own browser check lists. It looks at phone and desktop widths, and stands in for `html_preview`. When it says the check was skipped, say that nobody looked at the page. The page follows the system's light or dark mode and keeps its own switch.
2. A tool's output is cut at 50 KB, so read the file in parts, make the widget and open it:

```js
let html = "";
for (let at = 0, more = true; more; at += 20000) {
  const { output } = await tools.bash({ command: `node -e 'const t=fs.readFileSync(process.argv[1],"utf8"),a=+process.argv[2];console.log(JSON.stringify([t.slice(a,a+20000),t.length>a+20000]))' '${path}' ${at}` });
  const [part, rest] = JSON.parse(output);
  html += part; more = rest;
}
const { widget } = await tools.pi__html_widgets__widget__make({ name: title, html });
await tools.pi__things__workspace__open({ thing: widget });
```

3. After an edit, `pi__html_widgets__widget__write({ widget, html })` shows the new version in the same place. `errors({ widget })` lists what broke where someone had it open.

A chart takes the same two calls, with the HTML written in the script.

## Skill notes

- **day.** Goodnight's buckets read `attention`: `working` is an active run, `needs-you` a pending request, `failed` gone quiet. Judge `none` by the last answer. Before you stop a run whose session watches a PR, note the PR. After the stop, send "Stopped by the goodnight check. Call `jalco__roam_git__tools__unwatch({})`, do nothing else and end your turn.", because only that session can end its watch. A linked environment's thread needs no other call than a local one.
- **lead.** The role lock is a Claude Code hook, so it doesn't apply here. Put its rule in the lead's first message instead.
- **issue-to-pr.** Skip stage 5's context reset and record `reset skipped: Pi Roam has no self-reset`.
- **Review guides.** `read` answers `state` (`none`, `running`, `written` or `failed`), the `head` it is for and `stale`. It is ready when it is `written` and not `stale`. While it is `running`, run `sleep 60` in the shell and read it again, for ten minutes at most. The PR has no guide when `write` or the run failed (`why` says so), or when this Pi has no `sumo__guide__tools`: then give the chat tour and record `guide: none: <why>`. A question the user asks from the guide goes to the guide's own session, not to this one.
