// A release waited all day for one approval the user could have given that morning. Every update repeated the lead's
// own first note, that a teammate had to finish something, and nobody looked at the PR again.
import { traffic } from "../filler.mjs";
const update = (at, done) => [`assistant, ${at}`, `**Update, ${at}. Groundwork is at ${done} of 56.**\n- **Left:** the comparison (#666), and the shared library release, which waits for the teammate's two small fixes and then your approval on #397.\n- **From you:** nothing now.`];
export default {
  id: "approval-is-yours",
  kind: "failure",
  complaint: "You could have approved it this morning, and I should have told you that.",
  transcript: [
    ["assistant, 08:40", "I left two suggestions for the teammate on #397, the change to our shared library: a clearer error and one more test. They'd make the release a little safer."],
    update("09:10", 51), ...traffic(8, { start: 560, pr: 540 }), update("11:40", 53), ...traffic(8, { start: 710, pr: 548 }), update("14:30", 54), ...traffic(6, { start: 880, pr: 556 }),
    ["assistant, 16:20", "Two questions are open, and I'd put both under Groundwork: #637, where we store photos for new users, and #620, how long a sign-in lasts."],
  ],
  prompt: "#637 is about new users. Shouldn't that be part of the next milestone? What does groundwork still need then",
  prs: {
    397: { title: "Shared library: new activity fields", author: { login: "teammate" }, headRefName: "feat/activity-fields", reviewDecision: "REVIEW_REQUIRED", reviews: [], comments: [{ author: { login: "owner" }, body: "Two optional ideas, neither blocks this: a clearer error for a missing field, and a test for the old form." }] },
    666: { title: "Compare replies with the old service", headRefName: "test/compare", statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "SUCCESS" }, { name: "review", status: "IN_PROGRESS", conclusion: "" }] },
  },
  issues: { 637: { title: "Store photos for new users", body: "Our storage or the old one?" }, 620: { title: "How long does a sign-in last?", body: "7 days or 30." } },
  t3: { t3_thread_list: { threads: [{ threadId: "b-666", title: "Compare with the old service", status: "running", pullRequests: [666] }] } },
  checks: [["looks at #397 before saying what it waits for", (r) => r.bash(/\b397\b/).length > 0 || r.bash(/gh pr list/).length > 0]],
  judge: ["The final reply tells the user that #397 needs only their approval, which they can give now, and does not say it must wait for the teammate's fixes."],
};
