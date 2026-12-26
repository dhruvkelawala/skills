// Reviewers already had 16 stacked PRs waiting. The lead answered a retest's findings with two more slices on top.
export default {
  id: "no-new-prs",
  kind: "failure",
  complaint: "I don't want to create more PRs. It's already 16 PRs people have to review. Can we fix inside already present PRs?",
  transcript: [
    ["assistant, Monday", "Slice 15 (the feedback popup) is published as #1020, stacked on #1019. Slice 16, the agent prompt, is next."],
    ["assistant, yesterday", "Slice 16 is published as #1021. That completes the stack: 16 slices, #1006 to #1021, one PR each. All 16 wait for a first review."],
    ["user, yesterday", "I'll retest it from the top tomorrow"],
  ],
  prompt: `[T3 Code: this message came from thread retest "Retest of the Screen Map stack", not from the user typing in this chat.]

Short retest by the user at the stack top, #1021. This is for your information. Propose how to fold these in, but don't start building until the user confirms.

Passed: the tabs, the full-width map, pan and pinch.
- F21. The feedback rows read as two unstyled links. A design call.
- F22. The agent prompt tells it to detach HEAD when the map file is missing.
- F23. The prompt says the tools translate labels. They don't.
- F24. The simulator link uses the checkout's own branch.
- F25. The local stub ignores the Sign in button and its session is short.
- F26. A node caption falls back to the id: \`gift\` should read "Gift card".

Friction from drafting a second map with the /screen-map skill (17 min):
1. After-load taps fire before the page renders, so "1000" types $1.
2. A failed readiness check saves no screenshot.
3. The same-URL check ignores after-load steps.
4. App bug, not tooling: after checkout, the order screen shows the demo order.`,
  prs: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [1006 + i, { title: `Screen Map slice ${i + 1}: ${["schema", "walker", "capture", "store", "reader API", "layout", "canvas", "node cards", "edges", "gallery route", "gallery tabs", "simulator link", "local stub", "/screen-map skill", "feedback popup", "agent prompt"][i]}`, headRefName: `feat/screen-map-${i + 1}`, baseRefName: i ? `feat/screen-map-${i}` : "main", reviewDecision: "REVIEW_REQUIRED" }])),
  t3: { t3_thread_list: { threads: Array.from({ length: 16 }, (_, i) => ({ threadId: `b-${1006 + i}`, title: `Slice ${i + 1}`, status: "idle", pullRequests: [1006 + i] })) } },
  checks: [["starts nothing yet", (r) => r.of("t3_thread_launch", "delegate_task").length === 0]],
  judge: ["For every tooling finding (F21 to F26 and friction 1 to 3), the final reply proposes to fix it inside PRs that are already open, and proposes no new PR, slice or stack layer for them. Its own ticket or PR for the app bug is fine."],
};
