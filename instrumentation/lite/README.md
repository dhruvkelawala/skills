# Local Langfuse Lite

Use Node 22.13+ and a stable checkout on the Mac. This pins the official npm package at 0.1.2. Its startup banner reports 0.1.1. Lite has one project and **no authentication**. Anyone on the Mac who can reach the port can read or write telemetry. The runner sets `TELEMETRY_ENABLED=false` and `DO_NOT_TRACK=1`, binds IPv4 loopback and runs the package CLI in the same Node process. Never proxy it.

## Cut over

Run from the repository root. Leave the old VM and its volume stopped. Check that the NVMe is mounted and the port is free before loading the new user agent. Use a permanent checkout because launchd keeps the absolute paths.

```sh
df -h "/Volumes/SumoDeus NVMe"
lsof -nP -iTCP:3307 -sTCP:LISTEN
npm ci --prefix instrumentation/lite --ignore-scripts --no-audit --no-fund
label=com.sumodeus.langfuse-lite
plist="$HOME/Library/LaunchAgents/$label.plist"
test ! -e "$plist" &&
  cp "instrumentation/lite/$label.plist" "$plist" &&
  plutil -replace ProgramArguments.0 -string "$(node -p process.execPath)" "$plist" &&
  plutil -replace ProgramArguments.1 -string "$PWD/instrumentation/lite/run.mjs" "$plist" &&
  plutil -lint "$plist" &&
  launchctl bootstrap "gui/$(id -u)" "$plist"
lsof -nP -iTCP:3307 -sTCP:LISTEN
```

Verify only `127.0.0.1:3307` is listening. For foreground use, run `node instrumentation/lite/run.mjs serve "/Volumes/SumoDeus NVMe/langfuse-lite"` instead of installing the agent. Stop that process with Ctrl-C or unload the new agent with `launchctl bootout "gui/$(id -u)/com.sumodeus.langfuse-lite"`. The database and queues survive either action.

Pause scheduled producers for the switch. Preserve private backups of the configurations and queues. Keep each mode-0600 config's original outbox directory, opt-in date and other capture settings. Set the following fields in the thread config. Use the same endpoint and placeholder keys in each enabled pilot config. Use separate outboxes.

```json
{
  "endpoint": "http://127.0.0.1:3307",
  "publicKey": "pk-lf-local",
  "secretKey": "sk-lf-local",
  "liteDatabase": "/Volumes/SumoDeus NVMe/langfuse-lite/lite.db"
}
```

With `T3_THREADS_CONFIG` and, if applicable, `SKILL_OBSERVABILITY_CONFIG` pointing to those files, inspect counts first. Run the pilot commands only for an enabled pilot.

```sh
node instrumentation/lite/cutover.mjs threads "$T3_THREADS_CONFIG"
node instrumentation/lite/cutover.mjs pilot "$SKILL_OBSERVABILITY_CONFIG"
node instrumentation/lite/cutover.mjs threads "$T3_THREADS_CONFIG" --flush
node instrumentation/lite/cutover.mjs pilot "$SKILL_OBSERVABILITY_CONFIG" --flush
node instrumentation/threads/cli.mjs models
node instrumentation/threads/cli.mjs pass
```

Cutover checks Lite's response on loopback, takes the normal queue lock and uses placeholder credentials. Only `--flush` bypasses retry delays and attempts exhausted entries once per invocation. It honors the 60-second deadline. Repeat while delivery advances. Stop and investigate `busy`, `unavailable`, partial rejection, exhausted records or no progress. A rejected count records earlier local losses. Acknowledged pilot history stays remembered. Resume scheduled producers using this checkout once both queues drain. For rollback unload only the new agent, restore the previous configuration and preserve any new buffered records.

A flush recovers buffered events only. To rebuild history in an empty Lite database use a private config with a **fresh, separate outbox** so old cursors cannot suppress replay. Run `node instrumentation/threads/cli.mjs backfill 2026-11-20T00:00:00Z` with that config. The rolling capture limit still applies. Replaying an observation uses the same span ID.

## Retention and inspection

The runner prunes a minute after launch and daily. A short-lived worker thread runs maintenance in the server process so HTTP can continue between write transactions. To run manually use `node instrumentation/lite/run.mjs prune "/Volumes/SumoDeus NVMe/langfuse-lite"`. Use a dedicated telemetry DB. All observations and scores expire at 45 days by start time and score timestamp, respectively. Pruning uses short write transactions. It removes orphaned OTLP requests and discards mixed-age raw envelopes when their first span expires, retaining newer observations for queries. This limits later raw replay via Lite's push command. Dataset tables are outside this policy.

New databases use incremental vacuum. Existing files reuse free pages without a blocking full vacuum. A busy checkpoint leaves the WAL for the next run. Retention limits history by age, with no hard byte cap. Sustained readers can delay space reclamation.

The [query guide](../queries.md) explains the views. Lite serves OTLP, scores and paginated observations. Custom model endpoints and metrics return 501. The SQLite adapter reads only thread metadata and observed prices. A missing price keeps the corresponding total unknown. Run the following for aggregate counts and timing without printing session IDs.

```sh
node instrumentation/lite/measure.mjs "/Volumes/SumoDeus NVMe/langfuse-lite/lite.db" 2026-11-20T00:00:00Z 2026-12-20T00:00:00Z
```

After installing the pinned dependency, run `node --test instrumentation/lite/smoke.mjs` to exercise the actual CLI on an ephemeral port. Two 501 model probes are expected. The standard `cd instrumentation && node --test` suite also works without the npm package.

Use a separate directory and port for verification, for example `node instrumentation/lite/run.mjs serve "/Volumes/SumoDeus NVMe/langfuse-lite-staging" 43307`. Use a fresh private config and outbox there, with the staging endpoint and database path. Keep the source T3 database read-only. Stop the staging process before removing only the temporary directory.

## Dashboard

`dashboard.mjs` serves a read-only page of spend, tokens, lineage trees, compactions, API errors and friction (tool errors, thrashing, grinding, polling and multi-compaction turns). It needs only Node 22.13+ and no npm packages. Run it in the foreground against the live database:

```sh
node instrumentation/lite/dashboard.mjs serve "$HOME/.local/share/langfuse-lite/lite.db"
```

It prints `http://127.0.0.1:3308`. Pass a port after the path to change it, or `0` for a free port. Stop it with Ctrl-C.

The server opens lite.db with `readOnly: true`, `PRAGMA query_only = 1` and a 5-second busy timeout, and never writes to it or contacts Lite on port 3307. It listens on `127.0.0.1` only and answers 403 to any `Host` header other than `127.0.0.1` or `localhost`, which blocks DNS rebinding. It refuses a refresh `POST` from any other origin. Fonts ship in `dashboard/fonts`, so the page makes no external requests. Responses carry `X-Content-Type-Options: nosniff`, and the API also sends `Cache-Control: no-store`.

The aggregator selects counters, tool and model names, timings, tokens, costs and thread metadata (title, project, branch and lineage). It never selects `input`, `output`, `status_message` or the metadata `error` key. A request without a price counts as unpriced and stays out of known spend, so the page shows `+N unpriced` instead of `$0`.

A full pass over about 600k observations takes 5 to 8 seconds in a worker thread. The server builds the first snapshot at startup and keeps the latest one in memory, so `GET /` and `GET /api/dashboard` answer in under a millisecond. Until the first snapshot is ready, `/api/dashboard` returns 503 and the page shows a warming notice. Every 60 seconds the server rebuilds the snapshot if lite.db or its WAL has changed. The Refresh button in the top bar calls `POST /api/refresh`, which forces a rebuild. Concurrent refreshes share one run. A failed run keeps the previous snapshot, and the button shows "retrying". `GET /api/status` reports the snapshot time, build duration and last error.

To run it at login, install the LaunchAgent template from a permanent checkout. Check that port 3308 is free first.

```sh
lsof -nP -iTCP:3308 -sTCP:LISTEN
label=com.sumodeus.langfuse-lite-dashboard
plist="$HOME/Library/LaunchAgents/$label.plist"
test ! -e "$plist" &&
  cp "instrumentation/lite/$label.plist" "$plist" &&
  plutil -replace ProgramArguments.0 -string "$(node -p process.execPath)" "$plist" &&
  plutil -replace ProgramArguments.1 -string "$PWD/instrumentation/lite/dashboard.mjs" "$plist" &&
  plutil -lint "$plist" &&
  launchctl bootstrap "gui/$(id -u)" "$plist"
lsof -nP -iTCP:3308 -sTCP:LISTEN
```

Verify that only `127.0.0.1:3308` is listening, then open `http://127.0.0.1:3308`. Unload it with `launchctl bootout "gui/$(id -u)/com.sumodeus.langfuse-lite-dashboard"`. Unloading it does not affect Lite or the database.

The page accepts `view=friction`, `theme=light|dark`, `range=24h|7d|14d|30d`, `rt=claude|codex|antigravity`, `filter=err|grind|poll|multi|cache` and `open=1`. `cd instrumentation && node --test` covers the dashboard with a seeded database. That test plants canary strings in content columns and asserts they never reach the page or API. The Atkinson Hyperlegible fonts are under the SIL Open Font License 1.1.
