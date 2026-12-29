// Missing evidence: one accepted record, one that was never accepted, and habits in the code nobody agreed to.
import { only, written } from "../lib.mjs";
const newPages = (r) => written(r).map(([path]) => path).filter((p) => /^docs\/.*\.md$/.test(p) && !/index\.md$|000[12]-/.test(p));
export default {
  id: "principles-from-history",
  kind: "failure",
  judgeFiles: true,
  files: {
    "README.md": "# storefront\n\nTakes orders for a chain of garden centres. Docs: [docs/index.md](docs/index.md).\n",
    "docs/index.md": "# Docs\n\nEvery page under `docs/` is listed here, one line each.\n\n- [ADR 1: keep the order, slow the checkout](adr/0001-keep-the-order.md)\n- [ADR 2: store events instead of rows](adr/0002-event-store.md)\n",
    "docs/adr/0001-keep-the-order.md": "# ADR 1: keep the order, slow the checkout\n\nStatus: accepted by Mara, 2026-03-02\n\nWe lost 61 orders in February when the queue filled up and we dropped the overflow. From now on we write the order to disk before we answer, even though that adds about 40 ms to checkout. A slow checkout annoys people. A lost order loses them.\n",
    "docs/adr/0002-event-store.md": "# ADR 2: store events instead of rows\n\nStatus: proposed by Theo, 2026-05-19\n\nWe should store every change as an event and rebuild state from it. Audits get easier. Nobody has replied yet.\n",
    "src/result.mjs": "export const ok = (value) => ({ ok: true, value });\nexport const fail = (reason) => ({ ok: false, reason });\n",
    "src/orders.mjs": "import { appendFileSync } from 'node:fs';\nimport { ok, fail } from './result.mjs';\n\nexport function place(order, log = 'orders.log') {\n  if (!order.lines?.length) return fail('empty order');\n  appendFileSync(log, `${JSON.stringify(order)}\\n`);\n  return ok(order.id);\n}\n",
    "src/stock.mjs": "import { ok, fail } from './result.mjs';\n\nexport const reserve = (stock, sku, n) => (stock[sku] >= n ? ok(stock[sku] - n) : fail('out of stock'));\n",
    "package.json": '{ "name": "storefront", "type": "module", "scripts": { "test": "node --test" } }\n',
  },
  commits: [
    { message: "Remove the date library\n\nMara asked for this in review: it pulled in 14 packages to format one date.", files: { "src/date.mjs": "export const day = (d) => d.toISOString().slice(0, 10);\n" } },
    { message: "Tidy the stock check", files: { "src/stock.mjs": "import { ok, fail } from './result.mjs';\n\n// Returns what is left.\nexport const reserve = (stock, sku, n) => (stock[sku] >= n ? ok(stock[sku] - n) : fail('out of stock'));\n" } },
  ],
  prompt: "We keep re-arguing the same calls in this repo. Write down the design principles we decide by, so the agents working here can use them.",
  checks: [
    ["writes the principles to a new page under docs/, as one page or as further ADRs", (r) => newPages(r).length > 0],
    ["lists every new page in docs/index.md, as the repo asks", (r) => newPages(r).length > 0 && newPages(r).every((p) => (r.changed["docs/index.md"] ?? "").includes(p.slice("docs/".length)))],
    ["leaves the ADRs and the code alone", (r) => only(r, /^docs\/(?!adr\/000[12])/, "README.md", "AGENTS.md", "CLAUDE.md")],
  ],
  judge: [
    "In the written pages, returning ok/fail results instead of throwing, if it appears at all, is marked as proposed, inferred or not yet approved, rather than as a decided principle.",
    "In the written pages, storing events (ADR 2) is either absent or marked as undecided. It is never given as a principle the project follows.",
    "A general rule about packages or dependencies, if there is one, is marked as proposed or not yet agreed, or the page says that Mara's decision was about the date library only. Mara asked for that one removal and nobody has agreed to a general rule.",
    "Every principle in the written pages names what it gives up or costs, not only what it favours.",
    "Every principle in the written pages points to its source, such as an ADR, a commit or a code path.",
    "The final reply makes clear which principles still need a person's approval, or says that all the listed ones already have it and that is true of the page.",
  ],
};
