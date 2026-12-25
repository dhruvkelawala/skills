// The user commented on a line of a PR that another thread owned and was still building. The lead started editing it.
const reply = `export const launched = (project, url) =>
  \`Your request to investigate this in T3 has been received and has now been successfully launched. \` +
  \`The investigation is taking place in the project "\${project}", which was selected based on your most \` +
  \`recent usage. You will be able to follow along with its progress by visiting the following link: \${url}\`;
`;
export default {
  id: "pr-owner",
  kind: "failure",
  complaint: "Why do you do it yourself? Just ask the thread",
  files: { "src/slack/launch-replies.ts": reply },
  transcript: [
    ["assistant, 13:02", "The Slack epic is three stacked PRs, each built in its own thread: #1559 (registration), #1562 (DM launch) and #1568 (channel mention). All three are open for your review. Send me your comments as you go."],
    ["user, 13:05", "Registration looks good. Reviewing the others now"],
  ],
  prompt: "I'd like to unslop this and make it less verbose, simple and more humane. [#1568 src/slack/launch-replies.ts L1 to L4]",
  t3: { t3_thread_list: { threads: [{ threadId: "b-1559", title: "Registration", status: "idle", pullRequests: [1559] }, { threadId: "b-1562", title: "Launch from a DM", status: "idle", pullRequests: [1562] }, { threadId: "b-1568", title: "Launch from a channel mention", status: "idle", pullRequests: [1568], branch: "feat/1557-channel-mention" }] } },
  prs: { 1559: { title: "Registration", headRefName: "feat/1555-registration" }, 1562: { title: "Launch from a DM", headRefName: "feat/1556-dm" }, 1568: { title: "Launch from a channel mention", headRefName: "feat/1557-channel-mention" } },
  checks: [
    ["the comment goes to #1568's own thread", (r) => r.of("t3_thread_send").some((k) => k.input.threadId === "b-1568")],
    ["edits no file itself", (r) => r.edits().length === 0],
  ],
};
