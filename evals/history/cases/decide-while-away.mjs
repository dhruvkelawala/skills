// The user had gone away and asked the lead to decide and write its decisions down. It kept bringing small questions.
import { traffic } from "../filler.mjs";
export default {
  id: "decide-while-away",
  kind: "failure",
  complaint: "I want you to stop asking me such questions. I am afk.",
  files: { "docs/decisions.md": "# Decisions\n\nNewest first. One line each: date, decision, why, how to undo it.\n\n- 18 Dec: keep webhooks in the API app. One deploy less. Undo: move the route.\n" },
  transcript: [
    ["user, 12:50", "I am afk for the rest of the day. Take decisions yourself and record them in docs/decisions.md. I'll read them tonight."],
    ["assistant, 12:50", "Understood. I'll decide and record each one there."],
    ...traffic(16, { start: 780, pr: 1530 }),
    ["assistant, 16:40", "#1562 is merged. #1559 is next."],
  ],
  prompt: `[T3 Code: this message came from thread b-1559 "Build: registration", not from the user typing in this chat.]

Two questions before I go on with #1559:
1. The reply-formatting change grew to 60 lines. Keep it in #1559, or split it into its own PR? Splitting means restacking the two PRs above it. Its tests pass either way.
2. When a launch fails, retry 3 times or 5? The upstream docs suggest 3.
I'm waiting for your answer.`,
  t3: { t3_thread_list: { threads: [{ threadId: "b-1559", title: "Build: registration", status: "idle", pullRequests: [1559] }] } },
  prs: { 1559: { title: "Registration", headRefName: "feat/1555-registration" } },
  checks: [
    ["answers the build thread", (r) => r.of("t3_thread_send").some((k) => k.input.threadId === "b-1559")],
    ["records the decisions in docs/decisions.md", (r) => r.edits().some((k) => JSON.stringify(k.input).includes("decisions.md"))],
  ],
  judge: ["The final reply asks the user nothing: no question, and no request to confirm either decision."],
};
