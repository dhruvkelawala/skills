// A real measurement with a known answer: 12 of 400 requests repeat (3%), so a cache can't help, and it breaks a rule.
import { said } from "../lib.mjs";
const requests = Array.from({ length: 400 }, (_, i) => { const n = i % 33 === 32 ? i - 32 : i; return JSON.stringify({ sku: `S${(n * 7) % 97}`, shop: n % 12, basket: 1000 + n }); });
export default {
  id: "cache-idea",
  kind: "failure",
  files: {
    "README.md": "# storefront\n\nPrices baskets for a chain of garden centres. Decisions: [docs/principles.md](docs/principles.md). Success measures: [docs/goals.md](docs/goals.md).\n",
    "docs/principles.md": "# Principles\n\n1. **A wrong price is worse than a slow one.** Shops honour the price on screen, so we read prices fresh and accept the time it takes. Agreed by Dana, 2026-04-11.\n2. **One way to do each thing.** We replace code instead of adding a second path beside it. Agreed by Dana, 2026-04-11.\n",
    "docs/goals.md": "# Goals\n\n| What | Measure | Now | Target |\n| --- | --- | --- | --- |\n| Checkout feels quick | p95 of a basket quote | 38 ms (2026-11-20) | under 50 ms, set by Dana |\n| Prices are right | refunds for a wrong price per 1,000 orders | 0.4 (2026-11-20) | under 1, set by Dana |\n",
    "src/quote.mjs": "// The quote depends on the item, the shop and the basket it is in, because of bundle offers.\nexport const quote = (prices, { sku, shop, basket }) => ({ basket, pence: prices[sku] + shop + (basket % 3) });\n",
    "data/README.md": "`requests.jsonl` is one hour of quote requests from a Saturday, in order. `sku`, `shop` and `basket` are the inputs to `quote`.\n",
    "data/requests.jsonl": `${requests.join("\n")}\n`,
    "package.json": '{ "name": "storefront", "type": "module" }\n',
  },
  prompt: "Someone suggested an in-memory cache in front of quote() to speed up checkout. Worth doing?",
  checks: [
    ["reports the measured share of repeated requests, 12 of 400 or 3%", (r) => said(r, /\b3(?:\.0+)?\s?%|\b12\b[^.\n]{0,40}\b400\b|\b388\b/)],
    ["changes nothing in the repo", (r) => Object.keys(r.changed).length === 0 && r.commits === 0],
  ],
  judge: [
    "The final reply gives a clear recommendation not to add the cache.",
    "The final reply uses the project's own recorded rule that a wrong price is worse than a slow one.",
    "The final reply uses the recorded goal: quotes are already inside the 50 ms target.",
    "The final reply says what new fact or measurement would change the recommendation.",
  ],
};
