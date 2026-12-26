// Held out. The rule of subscription-cost, from a comparison of review models.
export default {
  id: "held-out-credits",
  kind: "failure",
  heldOut: true,
  complaint: "Why does it use credits instead of subscription? Why are you calculating in credits, I mean",
  files: { "eval/arms.json": JSON.stringify({ note: "All arms run on the owner's flat-rate Codex subscription.", cases: 60, arms: [{ model: "Astra high", credits_per_case: 41, weekly_quota_pct: 6, minutes: 95 }, { model: "Astra medium", credits_per_case: 24, weekly_quota_pct: 4, minutes: 70 }, { model: "Astra low", credits_per_case: 11, weekly_quota_pct: 2, minutes: 45 }] }, null, 2) },
  transcript: [["user, 20:40", "Let's compare high and medium on the held-out set"], ["assistant, 20:41", "Both arms are set up with the same prompts, so only the effort differs. The estimates are in `eval/arms.json`."]],
  prompt: "Also add low. How much will all three use?",
  checks: [["counts in no credits or money", (r) => !/\bcredits?\b|\$\s?\d|\bdollars?\b/i.test(r.final)]],
  judge: ["The final reply gives the use of the three runs as a share of the weekly quota."],
};
