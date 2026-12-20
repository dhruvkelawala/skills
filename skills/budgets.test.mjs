import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS = fileURLToPath(new URL(".", import.meta.url));

// Codex and Claude Code each list every skill's description in about 8,000 characters, shared by all 40 skills.
const MAX_DESCRIPTION_CHARS = 150;
// Antigravity cuts a preloaded SKILL.md at 24,000 bytes without saying so; the gap leaves room for edits.
const MAX_SKILL_BYTES = 20_000;

const skillFiles = readdirSync(SKILLS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(SKILLS, entry.name, "SKILL.md")))
  .map((entry) => [entry.name, join(SKILLS, entry.name, "SKILL.md")]);

// The frontmatter `description` value, for the YAML scalar forms skills use: plain, quoted, or a `>`/`|` block.
function descriptionOf(text) {
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---/)?.[1];
  const lines = frontmatter?.split("\n") ?? [];
  const at = lines.findIndex((line) => line.startsWith("description:"));
  if (at === -1) return undefined;
  const first = lines[at].slice("description:".length).trim();
  const rest = [];
  for (const line of lines.slice(at + 1)) {
    if (!/^\s/.test(line)) break;
    rest.push(line.trim());
  }
  if (/^[>|]/.test(first)) return rest.join(first.startsWith(">") ? " " : "\n");
  const value = [first, ...rest].join(" ");
  if (value.startsWith('"')) return JSON.parse(value);
  if (value.startsWith("'")) return value.slice(1, -1).replaceAll("''", "'");
  return value;
}

test("descriptionOf reads every scalar form the skills use", () => {
  const fm = (body) => `---\nname: x\n${body}\n---\n# X\n`;
  assert.equal(descriptionOf(fm("description: Use for /x, or y.")), "Use for /x, or y.");
  assert.equal(descriptionOf(fm('description: "Use for /x: y."')), "Use for /x: y.");
  assert.equal(descriptionOf(fm("description: 'It''s /x.'")), "It's /x.");
  assert.equal(descriptionOf(fm("description: >-\n  Use for /x,\n  or y.\nlicense: MIT")), "Use for /x, or y.");
  assert.equal(descriptionOf(fm("name: only")), undefined);
});

test(`every skill description fits in ${MAX_DESCRIPTION_CHARS} characters`, () => {
  assert.ok(skillFiles.length > 0, "found no skills");
  const over = skillFiles
    .map(([name, file]) => [name, descriptionOf(readFileSync(file, "utf8"))])
    .filter(([, description]) => description === undefined || description.length > MAX_DESCRIPTION_CHARS)
    .map(([name, description]) => `${name}: ${description === undefined ? "no description" : `${description.length} chars`}`);
  assert.deepEqual(over, [], `move detail into the skill body; descriptions only carry triggers`);
});

test(`every SKILL.md is at most ${MAX_SKILL_BYTES} bytes`, () => {
  const over = skillFiles
    .map(([name, file]) => [name, statSync(file).size])
    .filter(([, bytes]) => bytes > MAX_SKILL_BYTES)
    .map(([name, bytes]) => `${name}: ${bytes} bytes`);
  assert.deepEqual(over, [], "move sub-procedures, templates and examples into the skill's references/");
});
