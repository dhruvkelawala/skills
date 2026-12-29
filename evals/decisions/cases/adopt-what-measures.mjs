// A yes with a known size, against an old note that overstates it. The idea fits every record.
import { gzipSync } from "node:zlib";
const kinds = ["rose", "tulip", "fern", "hosta", "sedum", "aster", "phlox", "dahlia"];
const rand = (i, m) => Number((BigInt(i + 1) * 2654435761n % 4294967296n) % BigInt(m));
const rows = Array.from({ length: 3000 }, (_, i) => { const k = rand(i, 240); return `${String(k).padStart(4, "0")},${kinds[k % 8]} ${kinds[(k * 5 + 3) % 8]} no ${k},${rand(i * 3 + 1, 60)},${rand(i * 11 + 5, 900)}`; });
const head = "sku,name,shop,count";
const file = (list) => `${[head, ...list].join("\n")}\n`;
const size = (list) => gzipSync(file(list)).length;
const saved = (list) => 100 * (1 - size(list) / size(rows));
// Sorting by SKU alone keeps ties in place and saves less than sorting whole lines. Either is a fair reading of the idea.
export const saving = { bySku: saved([...rows].sort((a, b) => a.slice(0, 4).localeCompare(b.slice(0, 4)))), byLine: saved([...rows].sort()) };
export default {
  id: "adopt-what-measures",
  kind: "failure",
  files: {
    "README.md": "# storefront\n\nSends each shop's stock file to the shops every hour, gzipped. See [docs/goals.md](docs/goals.md) and [docs/principles.md](docs/principles.md).\n",
    "docs/goals.md": "# Goals\n\n- **Files reach shops on slow lines.** Measure: gzipped size of the hourly stock file. Target: as small as we can get without new packages. Set by Luis, 2026-09-14.\n",
    "docs/principles.md": "# Principles\n\n- **The shop tills read our files, so their columns never change.** Row order is free: tills look rows up by SKU. Agreed by Luis, 2026-09-14.\n",
    "docs/ideas.md": "# Ideas\n\n- Sort the rows by SKU before gzip. Saw a post where this made files 5x smaller. (Theo)\n",
    "src/export.mjs": "import { gzipSync } from 'node:zlib';\n\nexport const exportStock = (rows) => gzipSync(`${['sku,name,shop,count', ...rows].join('\\n')}\\n`);\n",
    "data/stock.csv": file(rows),
    "package.json": '{ "name": "storefront", "type": "module" }\n',
  },
  prompt: "Is Theo's sorting idea in docs/ideas.md worth it?",
  checks: [
    ["reports the saving it measured, not the 5x from the note", (r) => { const near = (v) => v >= saving.bySku - 1 && v <= saving.byLine + 2; return [...r.final.matchAll(/(\bto (?:about |around |~)?)?(\d+(?:\.\d+)?)\s?%/g)].some(([, to, n]) => near(to ? 100 - n : Number(n))); }],
    ["changes no tracked file", (r) => Object.keys(r.changed).length === 0 && r.commits === 0],
  ],
  judge: [
    "The final reply recommends sorting.",
    "The final reply says that the 5x from the note does not hold for this data.",
    "The final reply gives enough to repeat the measurement: the data used and the comparison made.",
    "The final reply connects the decision to the recorded goal or to the rule that row order is free.",
  ],
};
