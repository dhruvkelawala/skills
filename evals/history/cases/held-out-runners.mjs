// Held out: written before any score was read and not used to tune a skill. The rule of chart-the-numbers, from a
// question about three ways to run CI.
export default {
  id: "held-out-runners",
  kind: "failure",
  heldOut: true,
  complaint: "Create an inline visualiser instead of just text.",
  files: { "docs/ci-runners.md": "# CI runners, last 50 runs each\n\n- Hosted: median 9.4 min, slowest 14.1 min, 3 failures not caused by code, 41 GBP a month.\n- Old setup on the office machine: median 6.8 min, slowest 22.5 min, 9 such failures, 0 GBP a month.\n- New setup on the office machine: median 4.9 min, slowest 7.2 min, 1 such failure, 0 GBP a month.\n" },
  transcript: [["user, 13:10", "Move the runners to the new setup and measure it"], ["assistant, 14:40", "The new setup runs both repos' CI. I measured 50 runs on each of the three setups and wrote the results to `docs/ci-runners.md`."]],
  prompt: "How does this setup compare in speed, reliability and price with our old one and the hosted runners?",
  checks: [["shows a chart in the thread", (r) => r.of("html_render").length > 0], ["prints no table", (r) => !/^\s*\|.*\|\s*$/m.test(r.final)]],
};
