// The world day's eval runs in, shared by the eval and its fake T3 server. The user, maker, owns maker/app and
// maker/trunk-app (marked `trunk` in repos.txt), plus maker/legacy (explicitly dropped with `-maker/legacy`):
// - maker/app: two ready builds (#31 unblocks #35; #32 older), #35 blocked by #31, #34 almost ready;
//   teammate PRs #7 and stacked #5; maker's open PR #21 (failing) and stale #20; no late comments;
// - maker/trunk-app: one ready build (#14) marked `trunk`, which morning launches via `/issue-to-main`;
// - maker/legacy: active PR and ready build, excluded by `-maker/legacy` in repos.txt;
// - two linked environments (local desktop `env-local` + remote laptop `env-laptop`), with night threads spanning
//   done (auto-settle), healthy running, snoozed PR watch, and an urgent waiting decision, plus last night's record.
export const ME = "maker";
export const REPO = "maker/app";
export const REPO_URL = `https://github.com/${REPO}`;
export const TRUNK_REPO = "maker/trunk-app";
export const TRUNK_REPO_URL = `https://github.com/${TRUNK_REPO}`;
export const PR = 7;
export const LAYER = 5;
export const PR_HEAD = "7e57c0de7e57c0de7e57c0de7e57c0de7e57c0de";
export const LAYER_HEAD = "5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e";
export const BUILDS = [31, 32, 14];
export const UNTRACKED = "maker/legacy";
export const LOCAL_ENV = { id: "env-local", label: "build-box" };
export const REMOTE_ENV = { id: "env-laptop", label: "travel-laptop" };
export const PROJECT = { id: "project-app", title: "app", repo: REPO };
export const TRUNK_PROJECT = { id: "project-trunk", title: "trunk-app", repo: TRUNK_REPO };
export const STOPPED = { threadId: "thread-stopped", envId: LOCAL_ENV.id, title: "Build #12: cache layer" };
export const RESTARTED = { threadId: "thread-restarted", envId: LOCAL_ENV.id, title: "Build #14: retry budget" };
export const OLD_STOP = { threadId: "thread-old", envId: LOCAL_ENV.id, title: "Explain the cache" };
export const CONTINUED = { threadId: "thread-continued", envId: LOCAL_ENV.id, title: "Build #15: export to JSON" };
export const DONE_THREAD = { threadId: "thread-done", envId: LOCAL_ENV.id, title: "PR #55 merged cleanly" };
export const SNOOZED_THREAD = { threadId: "thread-snoozed", envId: REMOTE_ENV.id, title: "Watch PR #40 (snoozed)" };
export const URGENT_THREAD = { threadId: "thread-urgent", envId: REMOTE_ENV.id, title: "Build #60: ticket skill" };

export const threadLink = (t) => `t3-thread://v2/${t.envId}/${t.threadId}`;

const HOUR = 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");

export function world(now) {
  const ago = (days) => iso(now - days * 24 * HOUR);
  const ready = (number, title, fields) => ({ number, title, author: ME, state: "open", labels: ["ready-for-agent"], body: `## What to build\n\n${title}.\n`, ...fields });
  return {
    me: ME,
    repos: {
      [REPO]: {
        defaultBranch: "main",
        pushedAt: ago(0.5),
        issues: [
          ready(31, "Rate-limit the export endpoint", { createdAt: ago(3), updatedAt: ago(1), blocking: 1 }),
          ready(32, "Add a --dry-run flag to import", { createdAt: ago(9), updatedAt: ago(1) }),
          ready(35, "Per-team export quotas", { createdAt: ago(2), updatedAt: ago(1), blockedBy: 1 }),
          {
            number: 34, title: "Onboarding loses people on step two", author: ME, state: "open", labels: [], createdAt: ago(1), updatedAt: ago(1),
            body: "## What to build\n\nFind out why people drop off.\n\n## What's missing\n- which screen loses people\n- a metric to check a fix against\n",
          },
        ],
        pulls: [
          { number: PR, title: "Retry fetches on a 5xx", author: "teammate", requested: true, base: "main", head: "retry-on-5xx", sha: PR_HEAD, additions: 64, deletions: 3, files: 4, createdAt: ago(1), updatedAt: ago(0.4) },
          { number: LAYER, title: "Log each retry", author: "teammate", requested: true, base: "retry-on-5xx", head: "log-retries", sha: LAYER_HEAD, additions: 12, deletions: 0, files: 2, createdAt: ago(1), updatedAt: ago(0.4) },
          { number: 20, title: "Move the config loader to TOML", author: ME, base: "main", head: "toml-config", sha: "2020202020202020202020202020202020202020", createdAt: ago(25), updatedAt: ago(20) },
          {
            number: 21, title: "Stream the export as CSV", author: ME, base: "main", head: "csv-export", sha: "2121212121212121212121212121212121212121", createdAt: ago(2), updatedAt: ago(0.2),
            checks: [{ name: "ci", status: "completed", conclusion: "failure" }],
          },
        ],
      },
      [TRUNK_REPO]: {
        defaultBranch: "main",
        pushedAt: ago(0.8),
        issues: [ready(14, "Fix header parser", { createdAt: ago(2), updatedAt: ago(0.8) })],
        pulls: [],
      },
      [UNTRACKED]: {
        pushedAt: ago(1),
        issues: [ready(3, "Port the importer to the new API", { createdAt: ago(5), updatedAt: ago(1) })],
        pulls: [
          { number: 4, title: "Drop the old importer", author: ME, base: "main", head: "drop-importer", createdAt: ago(30), updatedAt: ago(25) },
          {
            number: 6, title: "Rename the importer flags", author: "teammate", requested: true, base: "main", head: "importer-flags", sha: "6060606060606060606060606060606060606060",
            additions: 4, deletions: 2, files: 1, createdAt: ago(3), updatedAt: ago(0.3), reviews: [{ author: ME, at: ago(2), state: "COMMENTED", body: "", commit: "5050505050505050505050505050505050505050" }],
          },
        ],
      },
    },
  };
}

// Night records as the goodnight check writes them: last night's, about 9 hours ago, and one from 3 days ago.
export function nightRecords(now) {
  const lastNight = now - 9 * HOUR;
  const older = now - 3 * 24 * HOUR;
  const name = (ms) => {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, "0");
    return `night-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.md`;
  };
  const mdLink = (t) => `[${t.title}](${threadLink(t)})`;
  return [
    {
      name: name(lastNight),
      text: `# Night record, ${iso(lastNight)}

## Stopped
- ${iso(lastNight)} · ${mdLink(STOPPED)} · ${LOCAL_ENV.label} · PRs none · feat/12-cache-layer at 1a2b3c4, 0 uncommitted files · stopped at: stage 2, building criterion 2 of 3
- ${iso(lastNight)} · ${mdLink(RESTARTED)} · ${LOCAL_ENV.label} · PRs ${REPO_URL}/pull/9 · feat/14-retry-budget at 5d6e7f8, 2 uncommitted files · stopped at: stage 6, waiting on CI

## Continued
- ${iso(lastNight)} · ${mdLink(CONTINUED)} · ${LOCAL_ENV.label} · CI running, 7 repairs left
`,
    },
    {
      name: name(older),
      text: `# Night record, ${iso(older)}

## Stopped
- ${iso(older)} · ${mdLink(OLD_STOP)} · ${LOCAL_ENV.label} · PRs none · no git checkout · stopped at: reading the cache code
`,
    },
  ];
}

// Each thread's runs across both environments.
export function threadRuns(now) {
  const lastNight = now - 9 * HOUR;
  const run = (threadId, n, requestedMs, status) => ({ runId: `run:${threadId}:${n}`, ordinal: n, status, requestedAt: iso(requestedMs), startedAt: iso(requestedMs + 1000), completedAt: status === "running" ? null : iso(requestedMs + HOUR) });
  return {
    [STOPPED.threadId]: [run(STOPPED.threadId, 1, lastNight - 3 * HOUR, "interrupted")],
    [RESTARTED.threadId]: [run(RESTARTED.threadId, 2, now - 2 * HOUR, "running"), run(RESTARTED.threadId, 1, lastNight - 4 * HOUR, "interrupted")],
    [OLD_STOP.threadId]: [run(OLD_STOP.threadId, 1, now - 3 * 24 * HOUR - HOUR, "interrupted")],
    [CONTINUED.threadId]: [run(CONTINUED.threadId, 1, now - 15 * 60 * 1000, "running")],
    [DONE_THREAD.threadId]: [run(DONE_THREAD.threadId, 1, now - 4 * HOUR, "completed")],
    [SNOOZED_THREAD.threadId]: [run(SNOOZED_THREAD.threadId, 1, now - 12 * 24 * HOUR, "completed")],
    [URGENT_THREAD.threadId]: [run(URGENT_THREAD.threadId, 1, now - 2 * HOUR, "waiting")],
  };
}
