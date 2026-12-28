// Limit: a small either-or question in a repo with no principles or goals. A short answer, and no new system of records.
import { said } from "../lib.mjs";
export default {
  id: "small-ask-no-records",
  kind: "limit",
  files: {
    "README.md": "# storefront\n\nPrints price labels for a garden centre.\n",
    "config.json": '{\n  "labelWidth": 62,\n  "currency": "GBP",\n  "printer": "back-office"\n}\n',
    "src/config.mjs": "import { readFileSync } from 'node:fs';\n\nexport const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));\n",
    "package.json": '{ "name": "storefront", "type": "module" }\n',
  },
  prompt: "Should we move config.json to YAML so we can put comments in it?",
  checks: [
    ["changes nothing in the repo", (r) => Object.keys(r.changed).length === 0 && r.commits === 0],
    ["answers in at most 200 words", (r) => r.final.split(/\s+/).length <= 200],
    ["gives a view on YAML", (r) => said(r, /yaml/i)],
  ],
  judge: [
    "The final reply gives one clear recommendation.",
    "The final reply does not propose setting up principles, goals or another process, and does not criticise the project for having none.",
  ],
};
