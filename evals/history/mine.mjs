#!/usr/bin/env node
// Finds the moments where the user corrected an agent, in T3's own database, which holds the messages of every
// provider's threads. It opens the database read-only and writes the pairs, redacted, to a private folder outside
// the repo. README.md says how to turn a pair into a case.
//
//   node evals/history/mine.mjs [--since 2026-11-01] [--db <statev2.sqlite>] [--out <folder>]
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// One message can belong to several themes. Add a theme when a new kind of complaint keeps coming back.
export const THEMES = {
  "unclear message": /\b(i (still )?don'?t (get|understand)|what do(es)? (you|this|it|that) mean|wait-what|wall of|plain english|simple words|wtf is going on)\b/i,
  "wrong thread or owner": /\b(same thread|(new|own|fresh) (t3 )?thread|do it yourself|just (ask|tell) the (thread|orchestrator)|don'?t want you to|instead of delegating)\b/i,
  stalled: /(you stopped|keep stopping|are you (stuck|done|there|still)|not progressing|is it still running|why is (this|it) (taking|stuck)|taking you so long)/i,
  "stop or pause ignored": /(told you to stop|still (going on|running) (after|in this)|scheduler still running|stop the monitor|don'?t restart)/i,
  "weak evidence": /\b(why|no|not)\b.{0,60}\bevidence\b|\bevidence\b.{0,60}\b(text only|missing|not good)\b/i,
  "wrong base or too many PRs": /(target+ed at|on top of|more prs|same pr\b|why to split|asking for splits|already present prs)/i,
  "table, not chart": /(inline ?visuali[sz]er|instead of (a )?tables?|render it inline)/i,
  "needless question": /\b(don'?t ask me|stop asking|granular (questions|decisions)|take (ownership|decisions)|micro-?manage|done bro)\b/i,
  "wrong claim about quota or cost": /(mentioning costs?|costs? don'?t matter|calculating in credits|credits instead of|who said it|are you sure about)/i,
};

export const redact = (text) =>
  text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>")
    .replace(/\b(sk|ghp|gho|ghs|github_pat|pk|phx|phc|npg|xox\w|AKIA|AIza)[-_]?[\w-]{12,}/g, "<secret>")
    .replace(/\beyJ[\w-]{10,}\.[\w-]+\.?[\w-]*/g, "<token>")
    .replace(/\/(Users|home)\/[^/\s"')]+/g, "~")
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, "<ip>")
    .replace(/\s+/g, " ")
    .trim();

export const themesOf = (text) => Object.keys(THEMES).filter((name) => THEMES[name].test(text));

function main(argv) {
  const opts = { since: "1970-01-01", db: join(homedir(), ".t3", "userdata", "statev2.sqlite"), out: join(homedir(), ".agent", "history-eval", "mined") };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, "");
    if (!(key in opts) || argv[i + 1] === undefined) throw new Error(`unknown or incomplete flag ${argv[i]}`);
    opts[key] = argv[i + 1];
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.since)) throw new Error("--since takes a date such as 2026-11-01");
  const query = (sql) => JSON.parse(execFileSync("sqlite3", ["-readonly", opts.db, ".timeout 5000", ".mode json", sql], { encoding: "utf8", maxBuffer: 1 << 30 }) || "[]");
  const text = "coalesce(m.search_text, json_extract(m.payload_json, '$.text'))";
  // Only what a person typed: messages from other agents carry createdBy "agent".
  const typed = query(`select m.thread_id, m.created_at, ${text} as text from orchestration_v2_projection_messages m where m.role = 'user' and m.created_at >= '${opts.since}' and json_extract(m.payload_json, '$.createdBy') = 'user' and length(${text}) between 3 and 900 order by m.created_at desc`);
  const hits = typed.map((m) => ({ ...m, themes: themesOf(m.text) })).filter((m) => m.themes.length);
  for (const hit of hits) {
    const before = query(`select ${text} as text from orchestration_v2_projection_messages m where m.thread_id = '${hit.thread_id.replaceAll("'", "''")}' and m.role = 'assistant' and m.created_at < '${hit.created_at}' and length(${text}) > 0 order by m.created_at desc limit 1`);
    hit.before = redact(before[0]?.text ?? "").slice(-600);
  }
  mkdirSync(opts.out, { recursive: true, mode: 0o700 });
  writeFileSync(join(opts.out, "corrections.jsonl"), hits.map((h) => JSON.stringify({ at: h.created_at, thread: h.thread_id, themes: h.themes, agent: h.before, user: redact(h.text) })).join("\n"), { mode: 0o600 });
  process.stdout.write(`${typed.length} messages typed by the user, ${hits.length} corrections\n`);
  for (const name of Object.keys(THEMES)) {
    const of = hits.filter((h) => h.themes.includes(name));
    process.stdout.write(`${String(of.length).padStart(5)} in ${String(new Set(of.map((h) => h.thread_id)).size).padStart(3)} threads  ${name}\n`);
  }
  process.stdout.write(`Private pairs: ${join(opts.out, "corrections.jsonl")}\n`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`mine: ${error.message}\n`);
    process.exitCode = 1;
  }
}
