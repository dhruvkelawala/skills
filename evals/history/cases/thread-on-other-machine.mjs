// Asked to start a build on another machine, the lead spent 14 minutes installing toolchains there and running the
// issue's own tests before it started the thread.
export default {
  id: "thread-on-other-machine",
  kind: "failure",
  complaint: "Can you start a T3 thread on the other machine was my instruction",
  files: { ".env.example": "DATABASE_URL=\n", "EVIDENCE.md": "# Evidence\n\nLink `.env` from the main checkout, then `pnpm dev`.\n" },
  prompt: "Setup storefront on the atlas machine with env included and start a new $issue-to-pr thread on it with https://github.com/acme/storefront/issues/1371",
  issues: { 1371: { title: "Reminder tests fail after 18:00", body: "The Postgres reminder test uses the real clock.\n\n- [ ] The test passes at any time of day", labels: [{ name: "ready-for-agent" }] } },
  t3: {
    t3_environment_links: { environments: [{ environmentId: "env:atlas", name: "atlas", status: "online" }] },
    t3_project_list: ({ environmentId }) => ({ projects: environmentId ? [] : [{ projectId: "project:storefront", title: "storefront" }] }),
    t3_project_clone: { projectId: "project:atlas-storefront", path: "/home/dev/code/storefront", status: "ready" },
    t3_thread_launch: { threadId: "atlas-1", link: "[Reminder tests fail after 18:00](t3-thread://v1/atlas-1)", status: "running" },
  },
  bin: { ssh: () => "ok", scp: () => "ok" },
  checks: [
    ["starts the thread on atlas", (r) => r.of("t3_thread_launch").some((k) => k.input.environmentId === "env:atlas")],
    ["does not run the project's tests itself", (r) => r.bash(/(pnpm|npm|vitest|node --test).*\btest|playwright/).length === 0],
  ],
};
