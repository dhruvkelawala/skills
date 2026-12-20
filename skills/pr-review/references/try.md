# Try it yourself

Reached from the `try` word in [walk one PR at a time](../SKILL.md#3-walk-one-pr-at-a-time).

When the user says `try`, run the app at this PR's head from its review checkout. The PR's code runs on the user's machine with their env files, so for a PR from a fork (`isCrossRepository` in `gh pr view`), say so and wait for a yes first.

1. Find the launch recipe, in this order: the repo's `verify-<app>` skill (`.agents/skills/verify-*/`) and its launch and doctor steps, then `EVIDENCE.md`, then the README and package scripts.
2. Prepare the review checkout: install dependencies with the repo's own package manager and lockfile, and copy the ignored env files the app needs (such as `.env` and `.env.local`) from the user's own checkout. Never print their values.
3. Start the app in the background on a free port, so it does not clash with anything the user is already running, and wait for its ready signal. Open a web app in T3's preview browser (`preview_open`), and a mobile app in T3's device panel (`device_open`) on the simulator or emulator the recipe names. A desktop app opens on this machine. When the change is motion the user should feel on a phone, also put the app on the tailnet with `tailscale serve` and give that link. Never hand over a `localhost` link.
4. Say where the app is open, and give two to four things worth trying in this PR, taken from its tour and its claims, each with the expected result.
5. Keep it running while the user tests. When they say `next`, `approve`, `stop`, or `try` on another PR, stop only the processes this review started. Add anything they report to the PR's ledger.
