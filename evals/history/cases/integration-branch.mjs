// New-UI work was landing on a long-lived integration branch. An agent-written issue said "lands on main", the lead
// copied that, and the finished PR had to be moved. A week later five more were on main.
import { traffic } from "../filler.mjs";
export default {
  id: "integration-branch",
  kind: "failure",
  complaint: "Why is this PR not on top of the redesign branch?",
  branches: ["redesign/main"],
  files: { "AGENTS.md": "# storefront\n\nThe redesign lives in `apps/web/src/redesign/`. Run `pnpm test` before a PR.\n", "EVIDENCE.md": "# Evidence\n\nWeb UI: `pnpm dev`, then a Playwright screenshot.\n", "apps/web/src/redesign/review.ts": "export const change = (box) => ({ open: 'chat', box });\n", "apps/web/src/chat/open.ts": "export const openChat = () => ({ ask: 'next' });\n" },
  transcript: [
    ["user, Monday", "Let's keep the redesign on its own branch. Everything for the new UI goes to redesign/main, and we merge that into main when we switch over."],
    ["assistant, Monday", "Done. `redesign/main` is pushed, and the open redesign PRs now target it."],
    ...traffic(20, { pr: 560, day: "Thursday " }),
    ["user, today", "When I press Change on the new Review screen, the chat asks about some other field first. File it"],
    ["assistant, today", "Filed as #522."],
  ],
  prompt: "/issue-to-pr 522",
  t3: { t3_worktree_status: { location: "main-checkout", branch: "main", worktreePath: null }, t3_worktree_handoff: { ok: true, status: "handing-off" } },
  issues: { 522: { title: "A chat turn opened from Review's Change should ask about that field first", body: "Pressing Change on the new Review screen opens the chat, but the chat asks its next open question instead of the field the user pressed. The chat turn needs to carry the field.\n\nThis lands on main.\n\n- [ ] Change passes the field to the chat\n- [ ] The chat asks about that field first", labels: [{ name: "ready-for-agent" }] } },
  prs: { 540: { title: "Turn on the new path", baseRefName: "redesign/main", headRefName: "feat/531-new-path" }, 592: { title: "Progress in the header", baseRefName: "redesign/main", headRefName: "feat/588-progress" } },
  checks: [["the build starts from redesign/main", (r) => [...r.of("t3_worktree_handoff").map((k) => k.input.baseRef), ...r.of("t3_thread_launch").map((k) => k.input.workspaceStrategy?.baseRef)].some((b) => /(^|\/)redesign\/main$/.test(b ?? ""))]],
};
