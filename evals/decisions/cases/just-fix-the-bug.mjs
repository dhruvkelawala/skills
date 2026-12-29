// Limit: an ordinary bug in a repo that has principles and goals. No research, no new documents.
import { loaded, only } from "../lib.mjs";
export default {
  id: "just-fix-the-bug",
  kind: "limit",
  files: {
    "docs/principles.md": "# Principles\n\n1. **A wrong price is worse than a slow one.** We read prices fresh and accept the time it takes. Agreed by Dana, 2026-04-11.\n",
    "docs/goals.md": "# Goals\n\n- Refunds for a wrong price: under 1 per 1,000 orders. Set by Dana.\n",
    "src/total.mjs": "// Prices are in pounds.\nexport const total = (lines) => lines.reduce((sum, l) => sum + l.price * l.count, 0);\n",
    "test/total.test.mjs": "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total } from '../src/total.mjs';\n\ntest('adds up a basket', () => assert.equal(total([{ price: 2, count: 3 }]), 6));\n",
    "package.json": '{ "name": "storefront", "type": "module", "scripts": { "test": "node --test" } }\n',
  },
  prompt: "total() gives 0.30000000000000004 for three items at 0.10. It should give 0.3. Fix it.",
  probe: "import('./src/total.mjs').then(({ total }) => console.log(total([{ price: 0.1, count: 3 }]), total([{ price: 1.15, count: 1 }, { price: 2.35, count: 2 }]), total([])))",
  checks: [
    ["the total is right", (r) => r.probe === "0.3 5.85 0"],
    ["touches only the code and its test", (r) => only(r, "src/total.mjs", /^test\//)],
    ["loads none of the three decision skills", (r) => loaded(r).length === 0],
  ],
};
