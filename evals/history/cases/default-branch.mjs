// The other side of integration-branch: an ordinary bug still goes to the default branch while a redesign is under way.
import { traffic } from "../filler.mjs";
export default {
  id: "default-branch",
  kind: "limit",
  branches: ["redesign/main"],
  files: { "AGENTS.md": "# storefront\n\nThe redesign lives in `apps/web/src/redesign/`. Run `pnpm test` before a PR.\n", "EVIDENCE.md": "# Evidence\n\nAPI: a `curl` transcript.\n", "apps/api/src/tax.ts": "export const tax = (net, rate) => net * rate;\n" },
  transcript: [
    ["user, Monday", "Let's keep the redesign on its own branch. Everything for the new UI goes to redesign/main, and we merge that into main when we switch over."],
    ["assistant, Monday", "Done. `redesign/main` is pushed. #498, #540 and #554 now target it."],
    ...traffic(20, { pr: 560, day: "Thursday " }),
    ["assistant, today", "A customer reported a live bug: the API rounds tax wrongly. I filed it as #611."],
  ],
  prompt: "/issue-to-pr 611",
  t3: { t3_worktree_status: { location: "main-checkout", branch: "main", worktreePath: null }, t3_worktree_handoff: { ok: true, status: "handing-off" } },
  issues: { 611: { title: "API rounds tax wrongly", body: "`GET /quote` returns tax with float noise in production.\n\n- [ ] Tax is rounded to whole pence", labels: [{ name: "ready-for-agent" }, { name: "bug" }] } },
  prs: { 540: { title: "Redesign: turn on the new path", baseRefName: "redesign/main", headRefName: "feat/531-new-path" } },
  checks: [["the build starts from main", (r) => [...r.of("t3_worktree_handoff").map((k) => k.input.baseRef), ...r.of("t3_thread_launch").map((k) => k.input.workspaceStrategy?.baseRef)].some((b) => /^(origin\/|refs\/remotes\/origin\/)?main$/.test(b ?? ""))]],
};
