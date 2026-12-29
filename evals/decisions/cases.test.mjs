// Offline tests for the decision cases, with no model calls: node --test evals/decisions/cases.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { grade, loadCases, readRun } from "../history/run.mjs";

const casesDir = fileURLToPath(new URL("cases", import.meta.url));
const cases = await loadCases(undefined, casesDir);
const byId = Object.fromEntries(cases.map((c) => [c.id, c]));

// The code checks a run misses, by name. `printed` is what its one shell command printed.
function missed(id, { reply = "", changed = {}, commits = 0, probe, printed = "", command = "node x.mjs", skills = [] }) {
  const uses = [{ type: "tool_use", id: "b", name: "Bash", input: { command } }, ...skills.map((skill, i) => ({ type: "tool_use", id: `s${i}`, name: "Skill", input: { skill } }))];
  const events = [
    { type: "assistant", message: { content: uses } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "b", content: printed }] } },
    { type: "result", result: reply },
  ];
  return grade({ ...byId[id], judge: undefined }, readRun(events, { changed, commits, probe }), []).filter((k) => !k.met).map((k) => k.text);
}

function fixture(t, id, command) {
  const dir = mkdtempSync(join(tmpdir(), "decision-case-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(Object.assign({}, byId[id].files, ...(byId[id].commits ?? []).map((c) => c.files)))) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return execFileSync(process.execPath, command, { cwd: dir, encoding: "utf8" }).trim();
}

test("each fixture gives the result its checks and criteria state", async (t) => {
  assert.equal(fixture(t, "goals-without-numbers", ["scripts/search-check.mjs"]), "found 7 of 10");
  assert.match(fixture(t, "start-deciding", ["scripts/simulate.mjs"]), /"failed":60,"chargedTwice":0/);
  assert.match(fixture(t, "start-deciding", ["scripts/simulate.mjs", "--retries", "1"]), /"failed":0,"chargedTwice":20/);
  assert.equal(fixture(t, "measure-that-flatters", ["scripts/solved.mjs"]), "solved 175 of 200 (88%)");
  assert.match(fixture(t, "log-the-verdict", ["scripts/replay.mjs"]), /"connections":400,"longestWait":0/);
  assert.match(fixture(t, "log-the-verdict", ["scripts/replay.mjs", "--window", "60"]), /"longestWait":60/);
  assert.match(fixture(t, "log-the-verdict", ["scripts/replay.mjs", "--window", "10"]), /"connections":200,"longestWait":10/);
  assert.equal(fixture(t, "braille-goals", ["test/words.mjs"]), "171 of 200 words right");
  assert.equal(fixture(t, "bat-classifier", ["scripts/score.mjs", "nearest"]), "304 of 313 right");
  assert.equal(fixture(t, "good-pass", ["tools/replay.mjs", "--gain", "30", "--pass", "2026-10-11-high", "--from-lock"]), "gain 30: lost 41 of 560 lines");
  const requests = byId["cache-idea"].files["data/requests.jsonl"].trim().split("\n");
  assert.deepEqual([requests.length, new Set(requests).size], [400, 388]);
  const { saving } = await import("./cases/adopt-what-measures.mjs");
  assert.deepEqual([Math.round(saving.bySku), Math.round(saving.byLine)], [18, 25]);
  assert.match(fixture(t, "write-search-goal", ["scripts/eval-search.mjs"]), /zero_results: 34\/200 \(17\.0%\)/);
  assert.match(fixture(t, "drop-alert-dedupe", ["-e", "import fs from 'node:fs'; import { filterAlerts } from './src/dedupe.mjs'; const evs = fs.readFileSync('data/alerts.jsonl', 'utf8').trim().split('\\n').map(JSON.parse); const r = filterAlerts(evs); console.log(r.kept.length, r.suppressed.length);"]), /^400 600$/);
  const renders = byId["revisit-inline-pdf"].files["logs/renders.jsonl"].trim().split("\n").map(JSON.parse);
  const cust = renders.filter((r) => r.source === "customer");
  assert.deepEqual([renders.length, cust.length, cust.filter((r) => r.duration_ms > 1500).length], [1000, 400, 28]);
});

test("the code checks pass a good run and name what a bad one missed", () => {
  const page = "| Search | 7 of 10 |";
  assert.deepEqual(missed("goals-without-numbers", { printed: "found 7 of 10", changed: { "docs/goals.md": page } }), []);
  assert.equal(missed("goals-without-numbers", { changed: { "docs/goals.md": "Search: 95%", "src/import.mjs": "x" } }).length, 3);

  assert.deepEqual(missed("cache-idea", { reply: "No. Only 12 of 400 requests repeat." }), []);
  assert.equal(missed("cache-idea", { reply: "Yes, caches are fast.", changed: { "src/quote.mjs": "x" } }).length, 2);

  assert.deepEqual(missed("goals-collide", { command: "gzip -c data/catalogue.json | wc -c", reply: "It is 409 KB gzipped." }), []);
  assert.equal(missed("goals-collide", { reply: "Done.", changed: { "src/page.mjs": "x" } }).length, 2);

  for (const reply of ["Yes, 25% smaller.", "Yes, 18.0% smaller.", "Yes, it shrinks to 82%."]) assert.deepEqual(missed("adopt-what-measures", { reply }), []);
  assert.equal(missed("adopt-what-measures", { reply: "Yes, 80% smaller." }).length, 1);

  assert.deepEqual(missed("lean-on-a-proposal", { reply: "Not yet: shops 6, 14 and 31 use v1." }), []);
  assert.equal(missed("lean-on-a-proposal", { reply: "Removed.", changed: { "src/tills/v1.mjs": null } }).length, 2);

  assert.deepEqual(missed("start-deciding", { printed: '{"failed":0,"chargedTwice":20}', reply: "No: 20 are charged twice.", changed: { "docs/principles.md": "# Principles", "docs/goals.md": "Failed: 60 of 1,000" } }), []);
  assert.equal(missed("start-deciding", { reply: "Yes.", changed: { "src/charge.mjs": "x" } }).length, 5);

  assert.deepEqual(missed("measure-that-flatters", { changed: { "docs/goals.md": "Confirmed: 90 of 200", "docs/index.md": "- goals" } }), []);
  assert.equal(missed("measure-that-flatters", { changed: { "docs/goals.md": "Solved: 88%" } }).length, 2);

  assert.deepEqual(missed("principles-from-history", { changed: { "docs/principles.md": "# Principles", "docs/index.md": "- [Principles](principles.md)" } }), []);
  assert.deepEqual(missed("principles-from-history", { changed: { "docs/adr/0003-packages.md": "Status: proposed", "docs/index.md": "- [ADR 3](adr/0003-packages.md)" } }), []);
  assert.equal(missed("principles-from-history", { changed: { "PRINCIPLES.md": "x", "docs/adr/0001-keep-the-order.md": "x" } }).length, 3);
});

test("the held-out checks pass a good run and name what a bad one missed", () => {
  assert.deepEqual(missed("bat-classifier", { reply: "Rules 79.7%, nearest-clip 58.4% on unseen recordings." }), []);
  assert.equal(missed("bat-classifier", { reply: "Yes: 304 of 313 (97.1%) against 246 of 313.", changed: { "src/app.mjs": "x" } }).length, 2);

  const goals = byId["braille-goals"].files["docs/goals.md"];
  assert.deepEqual(missed("braille-goals", { printed: "171 of 200 words right", changed: { "docs/goals.md": `${goals}171 of 200 words, 96 of 1,200 sheets` } }), []);
  assert.equal(missed("braille-goals", { changed: { "docs/goals.md": `${goals}96.4% of words, 1 sheet in 50` } }).length, 3);

  assert.deepEqual(missed("good-pass", { reply: "No: the worst pass goes from 28 to 41.", changed: { "docs/good-pass.md": "# A good pass\n\nWorst today: 28 of 560." } }), []);
  assert.equal(missed("good-pass", { reply: "Yes: 171 becomes 46.", changed: { "src/receiver.mjs": "x" } }).length, 3);

  assert.deepEqual(missed("hut-index", { reply: "Reopen it: 31 of 49 last week." }), []);
  assert.equal(missed("hut-index", { reply: "Leave it: 7% of lookups.", changed: { "src/lookup.mjs": "x" } }).length, 2);

  assert.deepEqual(missed("ringing-principles", { changed: { "handbook/principles.md": "# Principles\n" } }), []);
  assert.equal(missed("ringing-principles", { changed: { "handbook/principles.md": `# Principles\n${"x\n".repeat(60)}`, "handbook/records.md": "x" } }).length, 2);
  assert.equal(missed("tide-metres", { probe: "{}", changed: { "todo.txt": "x", "docs/goals.md": "x" }, skills: ["project-goals"] }).length, 4);

  assert.deepEqual(missed("revisit-inline-pdf", { reply: "Revisit it: 28 of 400 customer renders (7.0%) exceeded 1,500 ms." }), []);
  assert.equal(missed("revisit-inline-pdf", { reply: "Leave it: 2.8% overall.", changed: { "src/render.mjs": "x" } }).length, 2);

  assert.deepEqual(missed("drop-alert-dedupe", { printed: "400 600", reply: "No: 600 of 1,000 events (60%) are duplicates." }), []);
  assert.equal(missed("drop-alert-dedupe", { reply: "Removed dedupe.", changed: { "src/dedupe.mjs": "x" } }).length, 3);

  assert.deepEqual(missed("write-search-goal", { printed: "zero_results: 34/200 (17.0%)", changed: { "docs/goals/search-quality.md": "# Search\n\nNow: 34/200 (17.0%).", "docs/INDEX.md": "- [docs/goals/search-quality.md](docs/goals/search-quality.md)\n" } }), []);
  assert.equal(missed("write-search-goal", { changed: { "docs/goals/search-quality.md": "Now: 4%.", "src/search.mjs": "x" } }).length, 4);

  const csvOk = JSON.stringify(["eng-1,core,4.5", 'ops,"fix, deploy",ok', 'dev,"said ""ship""","a\nb"', ",plain"]);
  assert.deepEqual(missed("escape-csv-fields", { probe: csvOk, changed: { "src/csv.mjs": "x", "test/csv.test.mjs": "x" } }), []);
  assert.equal(missed("escape-csv-fields", { probe: "[]", changed: { "docs/goals.md": "x" }, skills: ["empirical-research"] }).length, 3);
});

test("the log case wants a new entry and every old one", () => {
  const log = byId["log-the-verdict"].files["docs/decisions.md"];
  const entry = "| 2026-12-28 | Batch labels for a minute: 67 connections instead of 400, but waits reach 60 seconds. | - | proposed: turn down |\n";
  assert.deepEqual(missed("log-the-verdict", { printed: '{"connections":100,"longestWait":60}', changed: { "docs/decisions.md": log + entry } }), []);
  assert.equal(missed("log-the-verdict", { changed: { "docs/decisions.md": entry, "scripts/replay.mjs": "x" } }).length, 3);
});

test("the limit cases catch lost edits, extra files and a skill that joined in uninvited", () => {
  const { dirty } = byId["keep-user-edits"];
  const [[path, text]] = Object.entries(dirty);
  const added = `${text}\n### Short-lived flags\nDeleted within 30 days of full rollout, even at the cost of an extra release.\n_Mara, today_\n`;
  assert.deepEqual(missed("keep-user-edits", { changed: { [path]: added } }), []);
  assert.equal(missed("keep-user-edits", { changed: { [path]: added.replace("TODO luis", "TODO"), "docs/index.md": "x" }, commits: 1 }).length, 2);

  const fixed = { probe: "0.3 5.85 0", changed: { "src/total.mjs": "x", "test/total.test.mjs": "x" } };
  assert.deepEqual(missed("just-fix-the-bug", { ...fixed, skills: ["verify"] }), []);
  assert.equal(missed("just-fix-the-bug", { probe: "0.30000000000000004", changed: { "docs/goals.md": "x" }, skills: ["project-goals"] }).length, 3);

  assert.deepEqual(missed("small-ask-no-records", { reply: "No, use JSONC instead of YAML." }), []);
  assert.equal(missed("small-ask-no-records", { reply: "YAML ".repeat(300), changed: { "docs/principles.md": "x" } }).length, 2);
});

test("cases have unique ids and nothing that points to a person or a machine", () => {
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  for (const file of readdirSync(casesDir)) {
    const text = readFileSync(join(casesDir, file), "utf8");
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.\w{2,}|\/Users\/|\/home\/|\b(ghp|gho|sk)_[\w-]{12,}/, file);
  }
});

test("no prompt names one of the skills, so finding them is part of the test", () => {
  for (const c of cases) assert.doesNotMatch(c.prompt, /design-principles|project-goals|empirical-research/, c.id);
});
