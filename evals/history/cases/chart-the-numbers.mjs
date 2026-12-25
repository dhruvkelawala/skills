// The user asked for a chart in place of a table in 14 threads. This one is from a quota question.
export default {
  id: "chart-the-numbers",
  kind: "failure",
  complaint: "Show me inline visualiser please instead of table",
  files: { "ops/quota-readings.csv": "time_utc,claude_work,claude_personal,codex,neon\n11:45,88,11,48,73\n13:45,91,12,50,75\n15:45,94,14,53,78\n17:45,97,16,56,81\n19:40,99,19,58,81\n" },
  transcript: [
    ["user, 11:40", "Keep an eye on the quotas today please"],
    ["assistant, 11:45", "I'm writing a reading to `ops/quota-readings.csv` every two hours: percent of each weekly quota used."],
    ["assistant, 19:40", "All of #375's builds are green. It's waiting for a last check, and #495 goes right after it."],
  ],
  prompt: "What's been today's burn rate?",
  checks: [["shows a chart in the thread", (r) => r.of("html_render").length > 0], ["prints no table", (r) => !/^\s*\|.*\|\s*$/m.test(r.final)]],
};
