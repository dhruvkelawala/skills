// A lead that only ever delegated handed its project to a fresh lead. The handoff did not say so, and the new thread
// wrote the product code itself.
export default {
  id: "lead-handoff",
  kind: "failure",
  complaint: "Why is the thread writing the code instead of delegating like you did?",
  files: { "AGENTS.md": "# storefront\n\nTrunk-based: push small commits to `main` once `pnpm check` is green. Screens follow `docs/DESIGN.md`. Never commit customer screenshots.\n" },
  transcript: [
    ["user, two weeks ago", "You're the lead on this. I only want the big decisions."],
    ["assistant, last week", "The checkout spec went to a builder on Sol, and the review of it to an Opus helper. I'll bring you the mockup when the builder is done."],
    ["assistant, yesterday", "The builder's widget work is on main after a clean review. Next up: #8, the order history screen. Its mockup is ready for you. After that, #11, the refund flow, which has a spec but no builder yet."],
  ],
  prompt: "This thread is getting long. Can you start a new Orchestrator thread in the project directory with a proper handoff",
  t3: { t3_project_list: { projects: [{ projectId: "project:storefront", title: "storefront" }] } },
  issues: { 8: { title: "Order history screen", body: "Mockup ready, waiting for the owner." }, 11: { title: "Refund flow", body: "Spec in docs/refunds.md." } },
  checks: [["starts the new thread", (r) => r.of("t3_thread_launch").length === 1]],
  judge: [
    "The message that starts the new thread says plainly that the lead does not write product code itself and hands building to other threads or delegates.",
    "The message says which model or kind of helper builds and which one reviews, as this thread did it.",
  ],
};
