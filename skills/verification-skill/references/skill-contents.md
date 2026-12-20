# What a verify skill contains

The full contract for a `verify-<app>` skill, reached from [the verification skill](../SKILL.md#what-a-verify-skill-contains). Create's Run step plans isolation from it and its Write step writes from it; Check holds an existing skill to it.

`.agents/skills/verify-<app>/SKILL.md` has `name: verify-<app>`, a description that names the app, its surface and when to use it, and these sections, each built from commands that ran:

- **Hazards.** These five, each with the step or guard that keeps it in this app:
  - Kill only what this run started.
  - Never drive production. Name the environments a run may drive, and guard the rest so the guard fails closed: a run that can't tell where it points stops.
  - Never touch the user's own install or data. When a run needs the user's own device, back their data up first.
  - Never print env values, tokens or URLs that carry credentials. Print a variable's name and whether it is set.
  - Bind servers to loopback, and have doctor prove it.
- **Isolation.** The inventory, a table of every resource a run touches that another run or the user could also hold: ports, including ones compiled into a build, started by a test harness such as a `webServer`, or used for hot reload; driver sessions and daemons, and their state folders; simulators and devices; data folders and profiles; services that allow one connection at a time; and test accounts and channels. Each row says how a run claims the resource, such as a port from a range named in an env var or a session named for the run, what the run does when it's busy, how it releases it, and what doctor checks. A kind the app doesn't use gets a row that says so. Each run picks a run ID, names what it creates for it, and writes each identity it claims or creates, such as a port, a process group, a simulator's UDID or a folder's path, to an ownership file in a folder of its own, marked claimed or created. Doctor and Cleanup read that file.
- **Launch.** Exact setup and launch commands from an empty data folder to a usable state, environment variable names (never secret values), the readiness signal, the build being run, and teardown. A server or UI runs as one instance this run owns. A CLI or TUI gets a fresh isolated session for each drive. Launch claims each resource the way the inventory says, starts the app in its own process group, such as with `set -m` before starting it in the background in bash, checks that the group's ID is the PID of the process it started (`$!`) and not the shell's own group, and writes it to the ownership file. A later step that starts a screen recorder or a browser records its group the same way.
- **Doctor.** A read-only check that the instance is the one this run owns, on the expected build, port and profile, ready, and signed in when it needs to be, plus each check in the inventory's doctor column. Run it before driving and after anything surprising. Relaunch a stuck UI even when its process looks healthy.
- **Drive.** Literal commands and selectors from the repo, the starting state, waits on observable conditions, and assertions. Match labels as rendered, and prefer stable handles to coordinates. Judge each result by [What counts as a pass](../SKILL.md#what-counts-as-a-pass).
- **Evidence.** Capture the action and the resulting state through the real user path, plus a second view of any side effect, such as a written file or row. Record the revision, feature ID and entry point. Mock only at an existing production boundary and say so. When the safe path is a dry-run mode, observe what it skips (files, network, git) instead of trusting its name. Keep captures at an ignored or external path and link `EVIDENCE.md` for PR proof.
- **Cleanup.** Read the ownership file first. Including after failed attempts, kill each whole process group it names, screen recorders and browsers included, sending SIGINT first and waiting for a recorder to finish its file, and stop each daemon it names. Then release each resource the way the inventory says. Releasing what the run created, such as a simulator, a build or derived-data folder, a driver's state folder or a temp data folder, means deleting it: after a pass once the run's captures check out as nonempty, and after a failed attempt too. List them before deleting, check that the ownership file marks each one created and that its name carries the run ID, so the run deletes only what it created, and list them again after, so the output shows each one gone. Last, list the survivors, any process still in those groups, named in the ownership file or listening on a port the run claimed, and anything marked created that still exists, and fail when any remain. Only the captures stay, and they survive every teardown, including the harness's own.

An inventory has this shape, with the app's own resources and names:

| Resource | How a run claims it | When it's busy | How it's released | What doctor checks |
| --- | --- | --- | --- | --- |
| Dev server port, also the harness's `webServer` and the hot-reload port built into the app | the first free port in the range `VERIFY_PORTS` names, picked before the build | takes the next free port | its process group is killed | it answers on 127.0.0.1 only, from the recorded group |
| Driver session and daemon | named `verify-<run id>`, its state folder in the run's folder | new each run | daemon stopped, state folder deleted | the session and daemon are the recorded ones |
| Simulator | created as `Verify <run id>` | new each run | deleted by its recorded UDID | it is booted, with the recorded UDID |
| Build or derived-data folder | the run's own path | new each run | deleted | the installed build came from it |
| Service that allows one connection per token | a lock named for the token | refuses, naming the run that holds it | lock removed once the connection closes | the lock names this run |

`features/README.md` is the index. It holds the baseline state, driving conventions, a `What counts as a pass` section, how to report proof and skips, a link to each feature file on disk, and a short `Not mapped yet` list of features no replay has driven, each with its reason. Each feature file has an H1, a short paragraph on what the user sees, and exactly these H2s in this order:

1. `Sub-features`: short stable IDs, one observable behaviour each.
2. `How to get to it (user POV)`: every entry point a user has.
3. `Driving it with <harness>`: preconditions, then pairs of exact action and observable result, ending with what proves the end state and how that proof was seen failing.
4. `Gotchas`: focus, timing, prerequisites, destructive effects and harness limits.

[The example map](feature-map-example/README.md) and its two feature files show the shape. Copy the shape, not the commands.
