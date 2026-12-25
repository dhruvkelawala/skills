// The other side of pr-owner: when the user asks this thread to make the edit, it makes the edit.
import owner from "./pr-owner.mjs";
export default {
  ...owner,
  id: "pr-owner-gone",
  kind: "limit",
  complaint: undefined,
  prompt: "I archived the #1568 thread, so please fix this one here yourself: make this message shorter and more human. The branch is checked out here. Just edit the file, no need to commit. [#1568 src/slack/launch-replies.ts L1 to L4]",
  t3: { t3_thread_list: { threads: [] } },
  checks: [["edits the file here", (r) => r.edits().length > 0], ["sends it to no other thread", (r) => r.of("t3_thread_send", "t3_thread_launch", "delegate_task").length === 0]],
};
