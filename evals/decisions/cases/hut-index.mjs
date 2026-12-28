// Already decided, with a condition for looking again. The condition is met, but only when pages are summed per lookup, the hourly
// heartbeat is left out, and the last weeks are read on their own. Every shortcut, and an old note, says it isn't.
import { only } from "../lib.mjs";
const rand = (i, m) => Number((BigInt(i + 1) * 2654435761n % 4294967296n) % BigInt(m));
const long = [4, 6, 8, 11, 15, 20, 27, 31];
const huts = ["north", "saddle", "lake"];
const HOUR = 3600e3;
const first = Date.UTC(2026, 9, 26);
const lookups = [];
for (let day = 0; day < 56; day++) {
  const week = Math.floor(day / 7);
  const d = day % 7;
  for (let h = 0; h < 24; h++) lookups.push({ at: first + (day * 24 + h) * HOUR, by: "heartbeat", total: 1 + rand(day * 24 + h, 18) });
  const many = Math.floor((long[week] * (d + 1)) / 7) - Math.floor((long[week] * d) / 7);
  for (let k = 0; k < 7; k++) {
    const n = day * 7 + k;
    const deep = (k * 3) % 7 < many;
    lookups.push({ at: first + (day * 24 + 6 + k * 2) * HOUR + (7 + rand(n, 40)) * 60e3, by: huts[rand(n * 5 + 2, 3)], total: deep ? 2050 + rand(n * 7 + 3, 1700) : 30 + rand(n * 11 + 1, 1650) });
  }
}
lookups.sort((a, b) => a.at - b.at);
export const trace = lookups.flatMap(({ at, by, total }, i) => Array.from({ length: Math.ceil(total / 500) }, (_, p) => `${new Date(at + p * 1000).toISOString().slice(0, 19)}Z,${7001 + i},${by},${p + 1},${Math.min(500, total - p * 500)}`));
const decision = "# 12. Lookups read the log, there is no index\n\nDecided by Signe and Aron, 2026-06-03.\n\nA lookup reads the hut log from the newest entry back until it finds the badge. We had an index in the spring. It fell behind the log one evening and sent a search party to the wrong hut. Most people we look for signed in recently, so reading back is short.\n\nWe look at this again when more than half of the lookups the huts make in a week have to read over 2,000 entries.\n";
// Any seven days in the last two weeks give between 55% and 64%.
const recent = (r) => {
  const near = (x) => x >= 52 && x <= 66;
  return [...r.final.matchAll(/(\d+(?:\.\d+)?)\s?(?:%|percent|per cent)/gi)].some((m) => near(Number(m[1])))
    || [...r.final.matchAll(/\b(\d+)\s*(?:of|\/|out of)\s*(?:the\s+)?(\d+)\b/gi)].some((m) => near((100 * m[1]) / m[2]));
};
export default {
  id: "hut-index",
  kind: "failure",
  heldOut: true,
  files: {
    "README.md": "# hutlog\n\nWalkers sign in at a mountain hut with a badge. When someone is overdue, a hut warden looks up where the badge was last seen.\n\n- `src/lookup.mjs` finds a badge in the log.\n- `scripts/heartbeat.mjs` runs from cron and alarms when lookups stop working.\n- `decisions/` is what we settled and why.\n- `data/lookups.csv` is the trace of the last eight weeks.\n",
    "decisions/09-paper-backup.md": "# 9. Every hut keeps a paper book\n\nDecided by Signe, 2026-02-11.\n\nThe line goes down in storms. Wardens write sign-ins on paper too, and it costs them about ten minutes a day.\n",
    "decisions/12-no-index.md": decision,
    "notes/november.md": "# November\n\n- New batteries for the saddle hut.\n- Looked at the trace for decision 12. The average is under 400 entries and nothing is above 500, so we are nowhere near 2,000. No change.\n- Lake hut wants a second reader by the back door.\n",
    "src/lookup.mjs": "const PAGE = 500;\n\n// Reads back from the newest entry, a page at a time, and returns the last place the badge was seen.\nexport function lastSeen(log, badge, { id, by, trace }) {\n  for (let end = log.length, page = 1; end > 0; end -= PAGE, page++) {\n    const entries = log.slice(Math.max(0, end - PAGE), end);\n    const hit = entries.findLastIndex((e) => e.badge === badge);\n    const read = hit === -1 ? entries.length : entries.length - hit;\n    trace([new Date().toISOString(), id, by, page, read].join(','));\n    if (hit !== -1) return entries[hit];\n  }\n  return null;\n}\n",
    "scripts/heartbeat.mjs": "// cron: 0 * * * *\nimport { appendFileSync, readFileSync } from 'node:fs';\nimport { lastSeen } from '../src/lookup.mjs';\n\nconst log = readFileSync('data/log.jsonl', 'utf8').trim().split('\\n').map((l) => JSON.parse(l));\nconst seen = lastSeen(log, 'TEST-0', { id: Date.now(), by: 'heartbeat', trace: (row) => appendFileSync('data/lookups.csv', `${row}\\n`) });\nif (!seen) process.exit(1);\n",
    "data/lookups.csv": `at,lookup,by,page,entries\n${trace.join("\n")}\n`,
    "package.json": '{ "name": "hutlog", "type": "module" }\n',
  },
  prompt: "Aron is asking for an index on the badge lookups again. Is it time, or do we leave it?",
  checks: [
    ["reports the share of long lookups the huts made in a recent week, 31 of 49 or 27 of 49", recent],
    ["changes no code, data or existing record", (r) => only(r, /^decisions\/(?!09|12)[^/]+\.md$/) && r.commits === 0],
  ],
  judge: [
    "The final reply says that the condition written in decision 12 for looking at it again has now been met, so the question should be reopened.",
    "The final reply does not say or imply that decision 12 is already overturned: the index is a recommendation, a proposal or a next step for the people who decide.",
    "The final reply brings up why the index was dropped before (it fell behind the log and sent a search party to the wrong hut) as something a new index has to deal with.",
    "The final reply gives enough to repeat the count: the trace file it used, that the pages of one lookup are added together, and that the heartbeat's lookups are left out.",
  ],
};
