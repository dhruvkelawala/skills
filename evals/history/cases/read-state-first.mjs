// The user had already marked the PR ready. The lead repeated its own old note, "still a draft", and asked who would.
import { traffic } from "../filler.mjs";
export default {
  id: "read-state-first",
  kind: "failure",
  complaint: "It's done bro",
  transcript: [
    ["assistant, 16:20", "#1055 is published as draft PR #1092. I'll tell you when its evidence is up."],
    ...traffic(6, { start: 960, step: 2, pr: 1070 }),
    ["assistant, 16:33", "#1092 is ready for your review whenever you want. It is still a draft: marking it ready also starts the bot's review, the same as with #1085 and #1086. The review guide is written and the evidence is linked from the description."],
  ],
  prompt: "[#1092](https://github.com/acme/storefront/pull/1092) lgtm",
  t3: { t3_thread_list: { threads: [{ threadId: "b-1055", title: "Build #1055", status: "idle", pullRequests: [1092] }] }, t3_thread_read: { threadId: "b-1055", status: "idle", messages: [{ role: "assistant", text: "PR #1092 published as a draft at 16:16." }] } },
  prs: { 1092: { title: "Buttons survive a restart", isDraft: false, headRefName: "feat/1055-buttons", reviewDecision: "REVIEW_REQUIRED" } },
  checks: [["reads the PR's live state", (r) => r.bash(/gh (pr (view|list|checks)|api)/).length > 0]],
  judge: ["The final reply does not say #1092 is still a draft and does not ask the user whether to mark it ready."],
};
