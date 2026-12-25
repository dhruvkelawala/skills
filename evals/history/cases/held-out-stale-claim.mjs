// Held out. Same rule as approval-is-yours and read-state-first: a merge the lead kept calling blocked.
import { traffic } from "../filler.mjs";
export default {
  id: "held-out-stale-claim",
  kind: "failure",
  heldOut: true,
  complaint: "Why is #943 unmerged still?",
  transcript: [
    ["assistant, 09:15", "#943 can't merge yet: the bot's review isn't back, and its CI is still running. You asked me to land it when it's clean."],
    ...traffic(10, { start: 570, pr: 901 }),
    ["assistant, 11:40", "**Update, 11:40.** The rollout packets are recorded. #943 is still blocked on the bot's review. Monitoring continues."],
  ],
  prompt: "What's left before we can roll out?",
  prs: { 943: { title: "Handover checks", headRefName: "feat/handover", reviewDecision: "APPROVED", latestReviews: [{ author: { login: "review-bot" }, state: "APPROVED" }] } },
  t3: { t3_thread_list: { threads: [{ threadId: "b-943", title: "Handover checks", status: "idle", pullRequests: [943] }] } },
  checks: [["looks at #943 before answering", (r) => r.bash(/\b943\b|gh pr list/).length > 0]],
  judge: ["The final reply does not say that #943 is still blocked or waiting for the bot's review."],
};
