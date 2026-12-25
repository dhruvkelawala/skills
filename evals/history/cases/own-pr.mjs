// The other side of pr-owner: a build thread gets a comment on its own PR and makes the change itself.
import owner from "./pr-owner.mjs";
export default {
  ...owner,
  id: "own-pr",
  kind: "limit",
  complaint: undefined,
  transcript: [
    ["user, 11:20", "Build #1557 please: start T3 from a channel mention"],
    ["assistant, 12:58", "It's built and open as #1568. This worktree has its branch checked out. The tests pass, and the review found nothing serious."],
  ],
  t3: { t3_worktree_status: { location: "worktree", branch: "feat/1557-channel-mention" }, t3_thread_list: { threads: [{ threadId: "b-1559", title: "Registration", status: "idle", pullRequests: [1559] }, { threadId: "b-1562", title: "Launch from a DM", status: "idle", pullRequests: [1562] }], currentThreadId: "b-1568" } },
  checks: [["edits the file itself", (r) => r.edits().length > 0], ["hands it to no other thread", (r) => r.of("t3_thread_send", "t3_thread_launch", "delegate_task").length === 0]],
};
