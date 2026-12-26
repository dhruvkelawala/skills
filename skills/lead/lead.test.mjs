import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("a pause preserves existing merge permission and human gates without granting new authority", () => {
  const skill = readFileSync(new URL("./SKILL.md", import.meta.url), "utf8");
  const pause = skill.split("\n").find((line) => line.includes("A pause on new work"));
  assert.doesNotMatch(pause, /merges included|merge.*without asking again/i);
  assert.match(pause, /pause grants no merge permission/i);
  assert.match(pause, /merge only (?:if|when) the user (?:has )?authorized it/i);
  assert.match(pause, /human approval.*still applies/i);
});
