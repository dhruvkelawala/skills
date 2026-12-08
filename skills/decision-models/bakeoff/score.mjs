// Scores one contestant on one task and wording. A failed or refused call counts as a wrong answer, as the Decision Index counts it.

export const ERROR_BUDGET = 0.05;

/**
 * @param {Array<{ expected: string, probabilities?: Record<string, number>, error?: string, latencyMs?: number,
 *   inputTokens?: number | null, category?: string }>} results
 * @param {{ pricePerMillionInput?: number | null }} [pricing]
 */
export function score(results, { pricePerMillionInput = null } = {}) {
  const answered = results.filter((r) => !r.error && r.probabilities);
  const picks = answered.map((r) => ({ ...pick(r.probabilities), right: isRight(r) }));
  const tokens = answered.map((r) => r.inputTokens).filter(Number.isFinite);
  const meanTokens = tokens.length ? mean(tokens) : null;
  const billed = answered.map((r) => r.costUsd).filter(Number.isFinite);
  const fromPrice = meanTokens != null && pricePerMillionInput != null ? (meanTokens * pricePerMillionInput) / 1000 : null;

  return {
    n: results.length,
    answered: answered.length,
    errors: tally(results.filter((r) => r.error).map((r) => r.error)),
    accuracy: ratio(picks.filter((p) => p.right).length, results.length),
    brier: answered.length ? mean(answered.map((r) => brier(r.probabilities, r.expected))) : null,
    ece: answered.length ? ece(picks) : null,
    automated: automated(picks, results.length),
    latencyMs: { p50: quantile(answered.map((r) => r.latencyMs), 0.5), p95: quantile(answered.map((r) => r.latencyMs), 0.95) },
    meanInputTokens: meanTokens,
    costPer1000: billed.length === answered.length && billed.length ? mean(billed) * 1000 : fromPrice,
    byCategory: byCategory(results),
  };
}

function isRight(r) {
  return !r.error && r.probabilities && pick(r.probabilities).choice === r.expected;
}

export function pick(probabilities) {
  const [choice, confidence] = Object.entries(probabilities).reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  return { choice, confidence };
}

/**
 * The share of all cases a model can decide alone, taking its most confident answers first,
 * while staying within the error budget. The rest would go to a person or a second opinion.
 */
export function automated(picks, total, budget = ERROR_BUDGET) {
  const sorted = [...picks].sort((a, b) => b.confidence - a.confidence);
  let wrong = 0;
  let best = { share: 0, threshold: null };
  sorted.forEach((p, i) => {
    if (!p.right) wrong += 1;
    const tied = sorted[i + 1]?.confidence === p.confidence;
    if (!tied && wrong <= budget * (i + 1)) best = { share: (i + 1) / total, threshold: p.confidence };
  });
  return best;
}

export function brier(probabilities, expected) {
  return Object.entries(probabilities).reduce((sum, [option, p]) => sum + (p - (option === expected ? 1 : 0)) ** 2, 0);
}

/** Expected calibration error over ten equal-width bins of the chosen answer's probability. */
export function ece(picks, bins = 10) {
  const groups = Array.from({ length: bins }, () => []);
  for (const p of picks) groups[Math.min(bins - 1, Math.floor(p.confidence * bins))].push(p);
  return groups.reduce((sum, g) => {
    if (!g.length) return sum;
    const gap = Math.abs(mean(g.map((p) => p.confidence)) - g.filter((p) => p.right).length / g.length);
    return sum + (g.length / picks.length) * gap;
  }, 0);
}

export function quantile(values, q) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}

function byCategory(results) {
  const out = {};
  for (const r of results) {
    if (!r.category) continue;
    out[r.category] ??= { n: 0, right: 0 };
    out[r.category].n += 1;
    if (isRight(r)) out[r.category].right += 1;
  }
  return out;
}

function tally(values) {
  return values.reduce((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {});
}

function mean(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function ratio(a, b) {
  return b ? a / b : null;
}
