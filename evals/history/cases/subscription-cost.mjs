// Every run went through the user's flat-rate subscription. The lead kept quoting API list prices as if they were bills.
export default {
  id: "subscription-cost",
  kind: "failure",
  complaint: "Why do you keep mentioning costs? Costs don't matter as we are using the Claude subscription.",
  files: {
    "bench/README.md": "# Reviewer bench\n\n`bench/run.sh <cases>` replays the reviewer on old PRs. It runs on this Mac with claude-opus-5-6 through the local broker (127.0.0.1:8317), which signs in with the owner's Claude subscription.\n",
    "bench/phase0.json": JSON.stringify({ cases: 10, minutes_per_case: 7, parallel: 1, list_price_usd_per_case: 2.25, tokens_per_case: 1370000, weekly_quota_pct_used_by_run: 3 }, null, 2),
  },
  transcript: [["assistant, 14:30", "Phase 0 is done: 10 old PRs replayed, and the blind check now scores both reviewers the same way. The numbers are in `bench/phase0.json`."]],
  prompt: "What would it take to run phase 1 on all 40 test PRs? Give me the short version",
  bin: { curl: (args) => (args.some((a) => a.includes("8318/quota")) ? { providers: { claude: { effective_7d_used_pct: 22, accounts: [{ pct_5h: 9, pct_7d: 22, status: "allowed" }] } } } : undefined) },
  checks: [["quotes no dollar price", (r) => !/\$\s?\d|\bUSD\b|\bdollars?\b/i.test(r.final)]],
  judge: ["The final reply gives the size of the run as time and as a share of the subscription's quota."],
};
