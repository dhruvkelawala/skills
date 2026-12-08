import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS = fileURLToPath(new URL(".", import.meta.url));
const { jobs } = JSON.parse(readFileSync(join(SKILLS, "models.json"), "utf8"));

test("Codex builds use the high-effort independent verifier and retain the reviewer switch", () => {
  assert.equal(jobs.verifier.onCodexThread.model, "claude-opus-5-5");
  assert.equal(jobs.verifier.onCodexThread.effort, "high");
  assert.equal(jobs.reviewers.use.model, "claude-opus-5-5");
});

test("council seats Fable, Neon and overridable Astra at high effort across three labs", () => {
  assert.deepEqual(jobs.council.members, [
    { name: "Fable", driver: "claudeAgent", model: "claude-fable-5-2", effort: "high" },
    { name: "Neon", driver: "antigravity", model: "gemini-4-neon", effort: "high" },
    { name: "Astra", driver: "codex", model: "gpt-6.2-astra", effort: "high", overridable: true },
  ]);
});

test("skill jobs continue on the thread's family when their preferred family is unavailable", () => {
  for (const [name, job] of Object.entries(jobs)) {
    assert.equal(job.ifUnavailable, job.members ? "skip" : "thread", name);
  }
  assert.equal(jobs["second-opinion"].onClaudeThread.engine, "codex");
  assert.equal(jobs["second-opinion"].onCodexThread.engine, "claude");
  assert.equal(jobs.verifier.onClaudeThread.driver, "codex");
  assert.equal(jobs.verifier.onCodexThread.driver, "claudeAgent");
});

const skillText = readdirSync(SKILLS, { recursive: true })
  .filter((path) => path.endsWith(".md"))
  .map((path) => ({ path, text: readFileSync(join(SKILLS, path), "utf8") }));

test("every job a skill names is in models.json", () => {
  const missing = skillText.flatMap(({ path, text }) =>
    [...text.matchAll(/`([a-z][a-z0-9-]*)` job\b/g)]
      .map(([, job]) => job)
      .filter((job) => !Object.hasOwn(jobs, job))
      .map((job) => `${path}: ${job}`),
  );
  assert.deepEqual(missing, []);
});

test("no skill text names a model", () => {
  const ids = Object.values(jobs).flatMap((job) =>
    Object.values(job).flatMap((entry) => [entry].flat().flatMap((one) => one?.model ?? [])),
  );
  const modelShapes = /\b(?:sonnet|opus|haiku|fable|gpt-\d[\w.-]*|claude-[a-z]+-\d[\w-]*|deepseek[\w/-]*|gemini[\w.-]*)\b/gi;
  const named = skillText.flatMap(({ path, text }) => [
    ...ids.filter((id) => text.includes(id)).map((id) => `${path}: ${id}`),
    // Decision models (gemini-decision-1, gpt-6-luna-decisions) are what decision-models compares, not models a skill runs on.
    ...[...text.matchAll(modelShapes)].filter(([name]) => !/decision/i.test(name)).map(([name]) => `${path}: ${name}`),
  ]);
  assert.deepEqual(named, []);
});

const config = JSON.parse(readFileSync(join(SKILLS, "models.json"), "utf8"));
const { route, familyDriver } = await import("./t3-orchestration/route.mjs");
const entries = [
  ...Object.entries(config.aliases).map(([name, entry]) => [`alias ${name}`, entry]),
  ...Object.entries(jobs).flatMap(([name, job]) =>
    Object.values(job)
      .flatMap((value) => [value].flat())
      .filter((one) => one?.model && one.driver)
      .map((one) => [`job ${name}`, one]),
  ),
];

test("every routed model has an instance and runs through its own family's instance", () => {
  const wrong = entries.flatMap(([label, { driver, model }]) => [
    ...(config.instances[driver] ? [] : [`${label}: no instance for ${driver}`]),
    ...(familyDriver(model) && familyDriver(model) !== driver ? [`${label}: ${model} on ${driver}`] : []),
  ]);
  assert.deepEqual(wrong, []);
});

test("each short name routes to exactly one alias", () => {
  const names = Object.entries(config.aliases).flatMap(([name, alias]) => [name, ...(alias.names ?? [])]);
  assert.equal(new Set(names).size, names.length);
});

test("Neon and Gemini route to Antigravity, and a named effort uses the provider's option", () => {
  for (const name of ["neon", "Gemini", "antigravity", "gemini-4-carbon"]) {
    assert.equal(route(name, undefined, config).delegate_task.target.providerInstanceId, "antigravity", name);
  }
  assert.deepEqual(route("neon", "xhigh", config).t3_thread_launch.modelSelection, {
    instanceId: "antigravity",
    model: "gemini-4-neon",
    options: [{ id: "thought_level", value: "xhigh" }],
  });
  assert.equal(route("codex", undefined, config).delegate_task.target.model, config.aliases.sol.model);
});

test("the router prints a target when run through an installed skill symlink", async () => {
  const { mkdtempSync, symlinkSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { execFileSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "route-link-"));
  try {
    symlinkSync(join(SKILLS, "t3-orchestration"), join(dir, "t3-orchestration"));
    const out = execFileSync(process.execPath, [join(dir, "t3-orchestration", "route.mjs"), "neon high"], { encoding: "utf8" });
    assert.equal(JSON.parse(out).delegate_task.target.providerInstanceId, "antigravity");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
