#!/usr/bin/env node
// Builds the public routing task from BANKING77's test split (PolyAI, CC BY 4.0): real customer messages, 77 intents.
// Two messages per intent go to dev and two to held-out, picked by a hash of the text so a rerun picks the same ones.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATASET = 'PolyAI/banking77';
const PER_SPLIT = 2;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'banking77');

const rows = [];
let names;
for (let offset = 0; ; offset += 100) {
  const url = `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(DATASET)}&config=default&split=test&offset=${offset}&length=100`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const page = await response.json();
  names ??= page.features.find((f) => f.name === 'label').type.names;
  rows.push(...page.rows.map((r) => r.row));
  if (page.rows.length < 100) break;
}

const key = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const options = Object.fromEntries(names.map((name) => [key(name), key(name).replaceAll('_', ' ')]));
const hash = (text) => createHash('sha256').update(text).digest('hex');

const cases = [];
names.forEach((name, label) => {
  const picked = rows.filter((r) => r.label === label).sort((a, b) => hash(a.text).localeCompare(hash(b.text))).slice(0, PER_SPLIT * 2);
  picked.forEach((r, i) => cases.push({
    id: `${key(name)}-${hash(r.text).slice(0, 8)}`,
    split: i < PER_SPLIT ? 'dev' : 'held-out',
    category: key(name),
    state: r.text,
    expected: key(name),
  }));
});

const task = {
  id: 'banking77-routing',
  type: 'choice',
  source: `${DATASET}, test split (${rows.length} rows), CC BY 4.0, https://huggingface.co/datasets/${DATASET}`,
  description: 'Route a real customer message to one of 77 banking intents.',
  options,
  wordings: {
    a: { instructions: 'Which request is this customer message making?' },
    b: { instructions: 'A bank customer sent the message in the state. Pick the topic that best matches what they want help with.' },
  },
};

function write(folder, taskFile, caseList) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'task.json'), `${JSON.stringify(taskFile, null, 2)}\n`);
  writeFileSync(join(folder, 'cases.jsonl'), `${caseList.map((c) => JSON.stringify(c)).join('\n')}\n`);
  console.log(`Wrote ${caseList.length} cases to ${folder}`);
}

write(out, task, cases);

// The same messages with 64 topics each: the right one and 63 others picked by a hash of the case, identical for every model.
// Some hosted models take at most 64 options per question; this version lets them answer the same question as everyone else.
const SMALL = 64;
const keys = Object.keys(options);
write(join(out, '..', 'banking77-routing-64'), {
  ...task,
  id: 'banking77-routing-64',
  description: `Route a real customer message to one of ${SMALL} banking intents: the right one and ${SMALL - 1} others.`,
  options: undefined,
}, cases.map((c) => {
  const others = keys.filter((k) => k !== c.expected).sort((a, b) => hash(`${c.id}:${a}`).localeCompare(hash(`${c.id}:${b}`))).slice(0, SMALL - 1);
  const kept = new Set([c.expected, ...others]);
  return { ...c, options: Object.fromEntries(keys.filter((k) => kept.has(k)).map((k) => [k, options[k]])) };
}));
