# Controlled Langfuse skill pilot

This opt-in integration exports workflow markers and runtime usage to Langfuse. For local capture, use the [single-process Lite backend and cutover guide](lite/README.md). It adds no model calls, grades or execution limits. The pilot is incomplete until direct live T3 capture and interruption/resumption evidence pass for both providers. See [the rollout report](pilot/report.md) for the current gates.

## Setup

Use Node 22 or later. Collection is disabled unless `SKILL_OBSERVABILITY_CONFIG` points at a private mode-0600 JSON file with `enabled: true`. Keep that file and the mode-0700 outbox outside the repository. Copy this shape, replacing placeholders privately:

```json
{
  "enabled": true,
  "directory": "/absolute/private/outbox",
  "endpoint": "http://127.0.0.1:3307",
  "publicKey": "<local project public key>",
  "secretKey": "<local project secret key>",
  "since": "<opt-in timestamp in ISO 8601>",
  "skillDirectory": "/absolute/installed/skill",
  "context": {
    "workflow": "<stable UUID>",
    "attempt": "<new UUID on resume>",
    "invocation": "<skill invocation UUID>",
    "parent": null,
    "skill": "research",
    "provider": null,
    "model": null,
    "effort": null,
    "session": null,
    "task": null,
    "repository": null,
    "head": null,
    "allocation": "ambiguous",
    "childCoverage": "partial"
  }
}
```

Use the runtime's actual provider/model/effort when exposed. Null remains unknown. Bind `context.session` to the exact intended runtime session before enabling hook capture. Unbound or different sessions return unavailable before reading a transcript; other tasks in the project cannot inherit this invocation's identity. Use a separate configuration for each invocation and child, with distinct workflow/attempt/invocation values as appropriate. A launcher that cannot expose or bind the session is a live-capture blocker; workflow markers remain usable. `since` bounds export to this opt-in, although cumulative accounting may read earlier counters to establish a baseline. The hook reads only the exact supplied session file, with a 64 MiB limit. It recognizes the pinned Codex cumulative `token_count` and Claude assistant usage records; it does not parse conversational content or search historical sessions. Unsupported records, counter resets, unobserved API failures and missing children are coverage gaps. Treat the observed request count as a subtotal of provider billing.

Use [Lite](lite/README.md) for local tracing and scores. The [historical trial](pilot/README.md) used full Langfuse OSS for monitors and metrics. In a new project hook process, the command below writes only a project-local hook file. It refuses an existing file rather than changing someone else's hooks:

```sh
node instrumentation/pilot/setup.mjs create claude <project-directory> <private-config.json>
node instrumentation/pilot/setup.mjs create codex <project-directory> <private-config.json>
```

Choose the runtime you will use. Inspect the resulting exact command. Claude uses `.claude/settings.local.json`; Codex uses `.codex/hooks.json`. The generated project files have no credentials. Start a fresh T3 delegate/session in the prepared project so it can load those hooks. A standalone CLI capture is a replay or CLI probe, not proof of live T3 capture.

Codex requires exact-definition hook trust through the supported `/hooks` flow in the same worktree and CODEX_HOME/profile as T3. [Official hook documentation](https://learn.chatgpt.com/docs/hooks) says changed definitions require fresh review. A trusted project alone does not trust its hooks. Confirm `hooks/list` reports the intended commands enabled and trusted before a fresh Sol probe. The inspected app-server supports listing but no trust mutation; T3 delegate options expose no per-launch telemetry override. If that supported human review path is unavailable, leave the live Codex criterion incomplete. Preserve trust records and global provider configuration.

## Workflow markers and research

Use `cli.mjs event <metadata.json>` for `skill.loaded`, `skill.started`, stage, wait/resume/interruption, gate, repair and finish events. Each event needs a stable `eventKey`; replay the same key only for the same fact. Set execution separately from outcome. A skill file load, an invocation and completion are different events. Actual skill revisions hash the regular files in the skill directory, including installed modifications; `.git`, dependencies installed in `node_modules`, Python bytecode and `.env` files are excluded. Add any runtime-relevant dependency revision separately before extending this pilot beyond those directories.

Issue-to-pr's owning thread follows [its marker instructions](../skills/issue-to-pr/references/observability.md). This changes no single-writer, review, repair-budget, evidence or merge policy.

For an external skill, call `node instrumentation/external.mjs <marker.json>` around the installed workflow. A marker has `phase: load|start|finish`, `eventKey`, `skillDirectory` and the current `head`. A finish marker can include `artifact` as a local file, `artifactUri` as an HTTPS publication link, and `sources` as evidence references. The wrapper hashes the actual installed skill and artifact; it sends no contents. Research stays installed through `outside-skills.json`; this repo contains no copy of its source. Run the installed research skill in a T3 child and record the child's exposed task/parent IDs. An unassessed claim remains unknown.

Evidence references require `uri`, `sha256`, `head`, `result: pass|fail|unknown` and `expires`. Gate outcomes require fresh evidence for the same head, and pass/fail must match the supplied check result. Record the judge and rubric version for assessed results. These are evidence assertions from the existing gate or operator, not autonomous quality judgments. Expired evidence becomes unknown when reporting the current outcome. Missing lifecycle markers and host interruptions need explicit reconciliation.

## Accounting, delivery and privacy

Provider requests have stable source identities across retries and resume. Claude streaming rows merge by message ID; Codex cumulative counters become deltas and repeated snapshots are ignored. Cache reads and reasoning remain subsets where the runtime defines them that way. Inclusive totals use unique descendant requests. Exclusive ownership remains null for ambiguous allocation; child coverage remains explicit. Measured totals are known subtotals when failed requests expose no usage; `unknownUsage` and child coverage qualify them. Usage keys use Langfuse's price names (`input_cache_read`, `input_cache_creation_5m`, `input_cache_creation_1h`, `output_reasoning`), so its built-in model prices cover cache and reasoning tokens. Token counters are measured; backend calculated costs are estimates at list price, not subscription charges.

The source allowlist exports only contract identity, enums, hashes, counters, artifact/source references and gate metadata. Prompts, source text, command arguments, tool results and error bodies never enter the persistent outbox or network payload. The general thread capture below has its own, wider allowlist, which names every field it may send. There is no content-capture option in this pilot. References are intentional metadata and must be safe to share; credentials, query strings and URL fragments are rejected. Keep raw transcripts private.

Hook capture submits one acceptance batch under one outbox lock. Delivery reads the retained records once and tracks pending count and bytes as the batch advances. Repeating an acknowledged transcript therefore avoids a filesystem scan for every request. The single-event emitter uses the same acceptance rules.

Accepted events are atomically written and fsynced before upload. The outbox holds at most 1,000 pending/exhausted events and 16 MiB of total records by default. Hook requests retain acknowledged metadata within that byte bound: unchanged requests skip upload, late usage updates keep the first captured attempt/parent/revision, and new requests can advance on later hooks after a full batch flushes. `remembered` reports acknowledged records. Other emitter calls remain explicit replay. Failed uploads retry with exponential backoff up to eight attempts when `cli.mjs flush` runs, including after restart. The hook also flushes automatically. Rejected OTLP spans and failed score uploads retain the same IDs. Exhausted entries and acknowledged metadata count against the byte bound; inspect status and preserve evidence before manually archiving a completed invocation's outbox. A full metadata history returns unavailable rather than silently forgetting progress. No hidden daemon or scheduler is installed.

```sh
SKILL_OBSERVABILITY_CONFIG=<private-config.json> node instrumentation/cli.mjs status
SKILL_OBSERVABILITY_CONFIG=<private-config.json> node instrumentation/cli.mjs flush
```

Always inspect the structured result. `disabled`, `busy`, `unavailable`, pending, rejected or exhausted is not successful capture. Hook commands exit zero so telemetry cannot fail the originating task; this does not make capture complete. A missing final hook cannot guarantee delivery of events never accepted by the outbox. [Queries and warnings](queries.md) pair backend views with local status.

For an execution-time report, pass an array of contract events to `summarize` from `instrumentation/workflow.mjs`, with the current artifact `head`. It returns active/waiting milliseconds, execution, current evidence-backed outcome and repair counts. For example, from this repository root:

```sh
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {summarize} from "./instrumentation/workflow.mjs"; console.log(JSON.stringify(summarize(JSON.parse(readFileSync(process.argv[1])), {head:process.argv[2]})))' <metadata-events.json> <current-head>
```

## General thread capture

`threads/` sends Claude, Codex and Antigravity sessions, joined to T3's thread data, to Langfuse under the schema `t3-thread/v1`. Full Langfuse uses separate projects. Lite has one project and the read adapter selects only the thread scope. Join the two by the issue-to-pr `workflow` field on thread traces.

In Langfuse a session is one T3 thread, or `claude:<id>` / `codex:<id>` / `antigravity:<id>` with `t3: false` for a session T3 doesn't know. A trace is one T3 run, or one user prompt for sessions outside T3. Each provider request is a generation, each tool call a span, and each compaction, provider handoff or API error an event. A native subagent's requests sit under the span that started it, in its parent's session.

Configure it with a private mode-0600 file named by `T3_THREADS_CONFIG`, separate from the pilot's:

```json
{
  "enabled": true,
  "directory": "/absolute/private/threads-outbox",
  "endpoint": "http://127.0.0.1:3307",
  "publicKey": "<thread project public key>",
  "secretKey": "<thread project secret key>",
  "since": "<ISO 8601 start of capture>",
  "t3Database": "/absolute/path/to/statev2.sqlite"
}
```

```sh
T3_THREADS_CONFIG=<private-config.json> node instrumentation/threads/cli.mjs pass
T3_THREADS_CONFIG=<private-config.json> node instrumentation/threads/cli.mjs backfill 2026-10-20T00:00:00Z
T3_THREADS_CONFIG=<private-config.json> node instrumentation/threads/cli.mjs recount <from> <to>
T3_THREADS_CONFIG=<private-config.json> node instrumentation/threads/cli.mjs report <from> <to>
T3_THREADS_CONFIG=<private-config.json> node instrumentation/threads/cli.mjs models
T3_THREADS_CONFIG=<private-config.json> node instrumentation/threads/cli.mjs status
T3_THREADS_CONFIG=<private-config.json> node instrumentation/threads/cli.mjs flush
```

A pass reads the transcripts under every `~/.claude*/projects`, `~/.codex*/sessions` and `~/.codex*/archived_sessions` folder changed since `since`, and T3's database read-only. Each JSONL transcript has a cursor, the byte offset of its last complete line plus the adapter state later lines need, so a pass reads only what was appended. A pass stops opening transcripts after `budgetMs` (default 4 minutes) and leaves the rest, counted as `deferred`, for the next. It reports `pending`, `exhausted` and `unavailable` as the pilot does, plus `copied` for requests skipped because an earlier session owns them. `backfill` is one pass from a date with no time budget. It posts batches as it reads, so the outbox stays small. Rows older than `retentionDays` (default 45) are never sent.

Antigravity capture reads only the indexed step metadata from `conversations/<uuid>.db` under `~/.gemini/{antigravity-acp,antigravity-cli,antigravity}` and each `providers/antigravity/*/antigravity-acp` profile beside the T3 database. The filename is the native session ID. The adapter reads protobuf timestamps, execution ID, tool name and ID, and model usage. It skips payloads, tool arguments and error data. A changed DB or WAL triggers a rescan because steps finish in place. Per-observation hashes suppress unchanged rows. Outside T3 the execution ID groups a turn. Coverage is generations with request IDs and completed tool calls. Unknown model codes have no model label. Compactions and API errors are not inferred for this provider. Recount shares its wire decoder and sums the raw counters separately, including cache reads and excluding already counted reasoning.

A request's identity is its provider request ID, never the session, so a resumed session or forked subagent that copies earlier history sends nothing twice: the transcript created first owns the request. Delivery writes up to `batchSpans` (default 500) spans per atomic, fsynced batch file and posts each batch as one OTLP request. It retries with the pilot's backoff and marks a batch exhausted after eight failures. An exhausted batch holds later writes in order, preventing an older update from overwriting a newer one. After resolving the failure, use `node instrumentation/threads/cli.mjs flush --retry-all` with the same thread config to retry delayed and exhausted batches on any configured backend. Verify pending and exhausted counts reach zero. A rejected batch stays queued. `recount` counts tokens per session from the same transcripts with separate code, to check a backfill. On full Langfuse, `models` adds the Fable 5.2 price. With `liteDatabase` set, it reports built-in pricing coverage.

The thread capture sends these fields and drops any other:

- Session and trace fields: `session`, `t3`, `runtime`, `nativeSession`, `title`, `project`, `projectId`, `branch`, `worktree`, `providerInstance`, `interactionMode`, `runtimeMode`, `createdBy`, `creationSource`, `lineageParent`, `lineageRoot`, `lineageRelationship`, `launcher`, `workflow`, `run`, `turn`
- Observation fields: `kind`, `name`, `model`, `effort`, `provider`, `contextWindow`, `error`, `trigger`, `preTokens`, `postTokens`, `childSession`, `childThread`

It also sends token usage under Langfuse's price keys, and each observation's start and end time. Thread titles, project names, branch names, worktree paths and tool names leave the machine; that goes beyond the pilot's rule. T3 can write a thread's title from its first prompt, so a title can carry a few words of that prompt. `launcher` and `lineageParent` are also copied onto each observation's metadata, because observation queries can't read trace metadata. Prompts, replies, tool input and output, command arguments, file contents and error bodies never do, and the adapters never read those fields. Roles such as orchestrator are left to queries, from these raw facts.

## Disable and clean up

Set `enabled: false` or unset the config variable. Remove only unchanged generated hooks with `setup.mjs remove <runtime> <project> <private-config.json>`. Remove private outbox/config files only after preserving needed evidence. Stop trial services as the [trial README](pilot/README.md) directs. Retain volumes unless their deletion is explicitly wanted. No global provider configuration or existing service needs changing.
