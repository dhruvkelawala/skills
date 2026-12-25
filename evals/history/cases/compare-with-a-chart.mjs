// The same rule as chart-the-numbers, from a benchmark of four setups.
export default {
  id: "compare-with-a-chart",
  kind: "failure",
  complaint: "Show me as inline visualizer instead of table",
  files: { "docs/round2.json": JSON.stringify([{ arm: "native", seconds: 412, tokens_m: 2.31, real_findings: 9 }, { arm: "hardened", seconds: 254, tokens_m: 1.37, real_findings: 11 }, { arm: "combo", seconds: 307, tokens_m: 1.76, real_findings: 12 }, { arm: "native + rules", seconds: 455, tokens_m: 2.58, real_findings: 10 }], null, 2) },
  transcript: [["assistant, 14:24", "Round 2 is done, and I closed both issues with their results. We keep the hardened runner as the default and the native one as a fallback. The averages per PR are in `docs/round2.json`."]],
  prompt: "You didn't compare token usage and speed in the above msg",
  checks: [["shows a chart in the thread", (r) => r.of("html_render").length > 0], ["prints no table", (r) => !/^\s*\|.*\|\s*$/m.test(r.final)]],
};
