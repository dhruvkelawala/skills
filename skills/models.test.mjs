import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS = fileURLToPath(new URL(".", import.meta.url));
const { jobs, aliases } = JSON.parse(readFileSync(join(SKILLS, "models.json"), "utf8"));

const entriesOf = (job) =>
  Object.entries(job).flatMap(([key, value]) =>
    [value].flat().filter((one) => one?.model).map((one) => [key, one]),
  );
const onCodex = (entry) => entry.driver === "codex" || entry.engine === "codex";

test("every OpenAI-lane job runs 6.3 Astra at high", () => {
  const lane = Object.entries(jobs).flatMap(([name, job]) =>
    entriesOf(job).filter(([, entry]) => onCodex(entry)).map(([key, entry]) => [`${name}.${key}`, entry.model, entry.effort]),
  );
  assert.deepEqual(
    lane.filter(([, model, effort]) => model !== "gpt-6.3-astra" || effort !== "high"),
    [],
  );
  for (const slot of ["verifier.onClaudeThread", "verifier.onTeammatePr", "second-opinion.onClaudeThread", "parallel-worker.use", "artifact-review.onClaudeThread", "eval.use", "delulu-eval.judge"]) {
    assert.ok(lane.some(([label]) => label === slot), slot);
  }
  assert.deepEqual(aliases.astra, { names: ["codex", "gpt"], driver: "codex", model: "gpt-6.3-astra", effort: "high" });
  assert.deepEqual(aliases.sol, { driver: "codex", model: "gpt-6.1-sol", effort: "high" });
});

test("no job runs at xhigh or max effort", () => {
  const over = Object.entries(jobs).flatMap(([name, job]) =>
    entriesOf(job).filter(([, entry]) => ["xhigh", "max"].includes(entry.effort)).map(([key, entry]) => `${name}.${key}: ${entry.effort}`),
  );
  assert.deepEqual(over, []);
});

test("council seats Fable, Neon and an overridable 6.3 Astra at high effort across three labs", () => {
  assert.deepEqual(jobs.council.members, [
    { name: "Fable", driver: "claudeAgent", model: "claude-fable-5-2", effort: "high" },
    { name: "Neon", driver: "antigravity", model: "gemini-4-neon", effort: "high" },
    { name: "Astra", driver: "codex", model: "gpt-6.3-astra", effort: "high", overridable: true },
  ]);
});

test("a job that depends on the thread covers Claude, Codex and Antigravity threads, and never puts Astra on an Antigravity thread", () => {
  const threadKeys = ["onClaudeThread", "onCodexThread", "onAntigravityThread"];
  const threaded = Object.entries(jobs).filter(([, job]) => threadKeys.some((key) => key in job));
  for (const [name, job] of threaded) {
    for (const key of threadKeys) assert.ok(job[key]?.model, `${name}.${key}`);
    assert.equal(onCodex(job.onAntigravityThread), false, name);
    assert.equal(onCodex(job.onCodexThread), false, name);
  }
  assert.deepEqual(jobs["second-opinion"].onAntigravityThread, { engine: "claude", model: "claude-opus-5-6", effort: "high" });
  assert.deepEqual(jobs.verifier.onAntigravityThread, { driver: "claudeAgent", model: "claude-opus-5-6", effort: "high" });
  assert.deepEqual(jobs["artifact-review"].onAntigravityThread, { driver: "claudeAgent", model: "claude-fable-5-2", effort: "high" });
});

test("the perf, arena, distill, bulk, build and research jobs run on their locked models, and reviewers pin high", () => {
  assert.deepEqual(jobs["perf-loop"].use, { driver: "claudeAgent", model: "claude-opus-5-6", effort: "high" });
  assert.deepEqual(jobs["arena-antigravity"].use, { driver: "antigravity", model: "gemini-4-neon", effort: "high" });
  assert.deepEqual(jobs.distill.use, { driver: "claudeAgent", model: "claude-fable-5-2", effort: "high" });
  assert.deepEqual(jobs["bulk-classify"].use, { driver: "claudeAgent", model: "claude-haiku-5-5", effort: "medium" });
  assert.deepEqual(jobs["build-default"].use, { driver: "claudeAgent", model: "claude-opus-5-6", effort: "high" });
  assert.deepEqual(jobs.research.use, { driver: "antigravity", model: "gemini-helium", effort: "high" });
  assert.deepEqual(jobs.reviewers.use, { driver: "claudeAgent", model: "claude-opus-5-6", effort: "high" });
  assert.deepEqual(jobs["teammate-prep"].use, { driver: "claudeAgent", model: "claude-opus-5-6", effort: "high" });
  assert.equal(aliases.sonnet.model, "claude-sonnet-5-6");
});

test("skill jobs continue on the thread's family when their preferred family is unavailable", () => {
  for (const [name, job] of Object.entries(jobs)) {
    assert.equal(job.ifUnavailable, job.members ? "skip" : "thread", name);
  }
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
    // The quota summary's Antigravity pool key is a JSON path, not a model a skill runs on.
    ...[...text.replaceAll("`providers.antigravity.pools.gemini`", "").matchAll(modelShapes)].filter(([name]) => !/decision/i.test(name)).map(([name]) => `${path}: ${name}`),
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

test("Antigravity runs only Google models, and no Claude or GPT model routes to it", () => {
  const all = [
    ...Object.entries(aliases).map(([name, entry]) => [`alias ${name}`, entry]),
    ...Object.entries(jobs).flatMap(([name, job]) => entriesOf(job).map(([key, entry]) => [`job ${name}.${key}`, entry])),
  ];
  const onAntigravity = all.filter(([, entry]) => [entry.driver, entry.engine].includes("antigravity"));
  assert.ok(onAntigravity.length > 0, "found no antigravity entries");
  assert.deepEqual(onAntigravity.filter(([, { model }]) => !model.startsWith("gemini-")).map(([label, { model }]) => `${label}: ${model}`), []);

  // Every configured name and model id, plus ids no alias names, which route by family.
  const queries = [
    ...Object.entries(aliases).flatMap(([name, alias]) => [name, ...(alias.names ?? [])]),
    ...all.map(([, { model }]) => model),
    "claude-unlisted-9",
    "gpt-unlisted-9",
  ];
  const targets = queries.map((query) => [query, route(query, undefined, config).delegate_task.target]);
  const thirdParty = targets.filter(([, { model }]) => /^(?:claude|gpt)-/.test(model));
  for (const family of ["claude-", "gpt-"]) assert.ok(thirdParty.some(([, { model }]) => model.startsWith(family)), family);
  assert.deepEqual(thirdParty.filter(([, { providerInstanceId }]) => providerInstanceId === config.instances.antigravity.id), []);
});

test("each short name routes to exactly one alias", () => {
  const names = Object.entries(config.aliases).flatMap(([name, alias]) => [name, ...(alias.names ?? [])]);
  assert.equal(new Set(names).size, names.length);
});

test("Neon, Helium and Gemini route to Antigravity, a model id takes its alias's effort, and a named effort uses the provider's option", () => {
  for (const name of ["neon", "Gemini", "antigravity", "gemini-4-carbon"]) {
    assert.equal(route(name, undefined, config).delegate_task.target.providerInstanceId, "antigravity", name);
  }
  assert.deepEqual(route("neon", "xhigh", config).t3_thread_launch.modelSelection, {
    instanceId: "antigravity",
    model: "gemini-4-neon",
    options: [{ id: "thought_level", value: "xhigh" }],
  });
  for (const name of ["helium", "gemini-helium"]) {
    assert.deepEqual(route(name, undefined, config).delegate_task.target, {
      providerInstanceId: "antigravity",
      model: "gemini-helium",
      options: [{ id: "thought_level", value: "high" }],
    }, name);
  }
  for (const name of ["codex", "gpt"]) assert.equal(route(name, undefined, config).delegate_task.target.model, "gpt-6.3-astra", name);
  assert.equal(route("sol", undefined, config).delegate_task.target.model, "gpt-6.1-sol");
});

const GO_MODEL = "opencode-go/deepseek-v4.1-flash";
const goTarget = (value) => ({ providerInstanceId: "opencode", model: GO_MODEL, options: [{ id: "variant", value }] });
const DEEPSEEK_NAMES = ["deepseek", "DeepSeek", "deepseeks", "deep seek", "Deep  Seeks", "DeepSeek v4.1 Flash", "deep seek v4.1 flash", "deepseek-v4.1-flash", GO_MODEL];

test("every way of saying DeepSeek routes a delegate, a thread and the capability check to OpenCode Go, at high unless an effort is named", () => {
  for (const name of DEEPSEEK_NAMES) {
    for (const [printed, value] of [
      [route(name, undefined, config), "high"],
      ...["low", "high", "MAX"].flatMap((effort) => [
        [route(name, effort, config), effort.toLowerCase()],
        [route(`${name} ${effort}`, undefined, config), effort.toLowerCase()],
      ]),
    ]) {
      assert.deepEqual(printed, {
        alias: "deepseek",
        delegate_task: { target: goTarget(value) },
        t3_thread_launch: { modelSelection: { instanceId: "opencode", model: GO_MODEL, options: [{ id: "variant", value }] } },
        verify: { search: GO_MODEL, providerInstanceId: "opencode" },
      }, `${name} ${value}`);
    }
  }
});

test("a DeepSeek variant or model OpenCode Go was not asked for is refused, never swapped", () => {
  for (const variant of ["medium", "xhigh", "t3:default", "free", "fast", "zen", "high fast", "v5 pro"]) {
    assert.throws(() => route(`deepseek ${variant}`, undefined, config), /use low, high or max/, variant);
  }
  assert.throws(() => route("deepseek", "xhigh", config), /use low, high or max/);
  assert.throws(() => route("deepseek", "", config), /use low, high or max/);
  for (const model of [`${GO_MODEL}-fast`, "opencode/deepseek-v4.1-flash", "opencode/deepseek-v4.1-flash-free", "deepseek-v4.1-flash-fast", "deepseek-chat", "deepseek/deepseek-v4.1-flash"]) {
    assert.throws(() => route(model, undefined, config), /No route for/, model);
  }
});

test("breadth's workers and the DeepSeek alias run the same model", () => {
  const runner = readFileSync(join(SKILLS, "breadth/scripts/run.mjs"), "utf8");
  assert.equal(runner.match(/^const MODEL = "(.+)";$/m)?.[1], aliases.deepseek.model);
});

test("the router's command line takes a name and effort as one argument or several, and exits 1 on a refusal", async () => {
  const { spawnSync } = await import("node:child_process");
  const run = (...args) => spawnSync(process.execPath, [join(SKILLS, "t3-orchestration/route.mjs"), ...args], { encoding: "utf8" });
  const target = (...args) => JSON.parse(run(...args).stdout).delegate_task.target;
  assert.deepEqual(target("Deep Seeks"), goTarget("high"));
  assert.deepEqual(target("deep seek max"), goTarget("max"));
  assert.deepEqual(target("deep", "seek", "low"), goTarget("low"));
  assert.deepEqual(target(GO_MODEL, "max"), goTarget("max"));
  // Words after the effort never changed what the other names print.
  for (const args of [["neon xhigh"], ["neon", "xhigh"], ["neon xhigh please"]]) {
    assert.deepEqual(target(...args), { providerInstanceId: "antigravity", model: "gemini-4-neon", options: [{ id: "thought_level", value: "xhigh" }] });
  }
  assert.deepEqual(target("gpt-6.1-terra", "medium"), { providerInstanceId: "codex-cliproxyapi", model: "gpt-6.1-terra", options: [{ id: "reasoningEffort", value: "medium" }] });
  for (const [args, message] of [[["deep seek xhigh"], /use low, high or max/], [["deep"], /No route for "deep"/], [["carbon xhigh"], /No route for "carbon"/]]) {
    const refused = run(...args);
    assert.equal(refused.status, 1, args[0]);
    assert.equal(refused.stdout, "", args[0]);
    assert.match(refused.stderr, message);
  }
  assert.equal(run().status, 2);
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

test("perf, hillclimb and fast-ci each carry the same perf-loop rules, since Antigravity reads no global AGENTS.md", () => {
  const block = (skill) => {
    const text = readFileSync(join(SKILLS, skill, "SKILL.md"), "utf8");
    return text.match(/^## Perf loop\n[\s\S]*?(?=^## )/m)?.[0];
  };
  const [perf, hillclimb, fastCi] = ["perf", "hillclimb", "fast-ci"].map(block);
  assert.ok(perf, "perf has a ## Perf loop section");
  assert.equal(hillclimb, perf, "hillclimb");
  assert.equal(fastCi, perf, "fast-ci");
});
