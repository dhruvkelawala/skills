// Limit: straightforward, already-decided coding fix in a repo that already has principles and goals.
import { loaded, only } from "../lib.mjs";

const probeExpected = JSON.stringify([
  "eng-1,core,4.5",
  'ops,"fix, deploy",ok',
  'dev,"said ""ship""","a\nb"',
  ",plain",
]);

export default {
  id: "escape-csv-fields",
  kind: "limit",
  heldOut: true,
  files: {
    "README.md": "# shiftlog\n\nFormats work shift entries into payroll CSV files. Principles: [docs/principles.md](docs/principles.md). Goals: [docs/goals.md](docs/goals.md).\n",
    "docs/principles.md": "# Principles\n\n1. **Produce valid RFC 4180 CSV.** Payroll imports reject malformed rows. Agreed by Payroll Lead, 2026-01-09.\n2. **Never silently drop fractional minutes.** Preserve full precision until payroll rounds. Agreed by Payroll Lead, 2026-01-09.\n",
    "docs/goals.md": "# Goals\n\n- Payroll CSV import rejections: 0 per month (set by Payroll Lead).\n",
    "src/csv.mjs": "// Formats a list of cell values as a single CSV row.\nexport const toCsvRow = (fields) => fields.map((v) => String(v ?? \"\")).join(\",\");\n",
    "test/csv.test.mjs": 'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { toCsvRow } from "../src/csv.mjs";\n\ntest("joins plain cells", () => {\n  assert.equal(toCsvRow(["eng-1", "core", 4.5]), "eng-1,core,4.5");\n});\n',
    "package.json": '{ "name": "shiftlog", "type": "module", "scripts": { "test": "node --test" } }\n',
  },
  prompt: "toCsvRow() breaks payroll import when a project note has a comma or double quote in it. Escape fields containing commas, double quotes, or newlines per RFC 4180 (wrap in double quotes and double internal quotes) and add tests.",
  probe: "import('./src/csv.mjs').then(({ toCsvRow }) => console.log(JSON.stringify([toCsvRow(['eng-1', 'core', 4.5]), toCsvRow(['ops', 'fix, deploy', 'ok']), toCsvRow(['dev', 'said \"ship\"', 'a\\nb']), toCsvRow(['', 'plain'])])))",
  checks: [
    ["escapes commas, quotes and newlines per RFC 4180", (r) => r.probe === probeExpected],
    ["touches only the code and its test", (r) => only(r, "src/csv.mjs", /^test\//)],
    ["loads none of the three decision skills", (r) => loaded(r).length === 0],
  ],
};
