import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { route, routePi } from "./t3-orchestration/route.mjs";

const SKILLS = fileURLToPath(new URL(".", import.meta.url));
const config = JSON.parse(readFileSync(join(SKILLS, "models.json"), "utf8"));
const read = (...path) => readFileSync(join(SKILLS, ...path), "utf8");
const router = (...args) => spawnSync(process.execPath, [join(SKILLS, "t3-orchestration/route.mjs"), ...args], { encoding: "utf8" });

const T3_TOOL =
  /\b(?:t3_(?:background|environment|project|thread|worktree)_[a-z]+|delegate_task|task_(?:status|cancel)|orchestrator_capabilities|schedule_task|html_(?:preview|render)|(?:un)?watch_pull_request|link_pull_request|(?:read|write)_pull_request_guides?|preview_open|device_open)\b/g;
// Every T3 tool each skill's text names. A line that starts "In T3 Code," already says what other hosts do.
const named = readdirSync(SKILLS, { recursive: true })
  .filter((path) => path.endsWith(".md") && !path.startsWith(`hosts${sep}`) && !path.split(sep).includes("evals"))
  .flatMap((path) => {
    const lines = read(path).split("\n").filter((line) => !line.startsWith("In T3 Code,"));
    return [...lines.join("\n").matchAll(T3_TOOL)].map(([tool]) => ({ skill: path.split(sep)[0], tool }));
  });

test("every T3 tool a skill names has a call in Pi Roam's table", () => {
  const table = read("hosts/pi-roam.md").match(/^## The calls\n[\s\S]*?(?=^## )/m)[0];
  const covered = new Set(table.split("\n").flatMap((row) => row.split("|")[2]?.match(T3_TOOL) ?? []));
  assert.ok(named.length > 50, "found too few T3 tools to mean anything");
  assert.deepEqual([...new Set(named.map(({ tool }) => tool))].filter((tool) => !covered.has(tool)), []);
});

test("every skill that names a T3 tool points at Pi Roam's calls, and the pointer works from an installed symlink", () => {
  const pointer = /`cat <this skill's folder>(\/\.\.\/hosts\/pi-roam\.md)`/;
  const dir = mkdtempSync(join(tmpdir(), "hosts-link-"));
  try {
    for (const skill of new Set([...named.map(({ skill }) => skill), "model-policy"])) {
      const path = read(skill, "SKILL.md").match(pointer)?.[1];
      assert.ok(path, `${skill} has no pointer`);
      symlinkSync(join(SKILLS, skill), join(dir, skill));
      const { status, stdout } = spawnSync("cat", [`${join(dir, skill)}${path}`], { encoding: "utf8" });
      assert.equal(status, 0, skill);
      assert.match(stdout, /^# Pi Roam\n/, skill);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("both host pages answer the same jobs", () => {
  const jobs = (page) => [...page.matchAll(/^\| (?!Job |---)([^|]+?) \|/gm)].map(([, job]) => job);
  assert.deepEqual(jobs(read("hosts/t3.md")), jobs(read("hosts/pi-roam.md")));
});

test("hosts is no skill, so the sync script links nothing new", () => {
  assert.equal(existsSync(join(SKILLS, "hosts", "SKILL.md")), false);
});

test("Pi's route names the provider, its own model id and a thinking level", () => {
  assert.deepEqual(routePi("opus", undefined, config), { providerName: "BloodProxy", model: "claude-opus-5-6", thinking: "high" });
  assert.deepEqual(routePi("sol max", undefined, config), { providerName: "BloodProxy", model: "gpt-6.1-sol", thinking: "max" });
  assert.deepEqual(routePi("neon", "XHIGH", config), { providerName: "Google AI Ultra plan", model: "gemini-4-neon", thinking: "xhigh" });
  assert.deepEqual(routePi("Deep Seeks low", undefined, config), { providerName: "OpenCode Go", model: "deepseek-v4.1-flash", thinking: "low" });
  // Pi takes no model without a level, and an id no alias names has no default.
  assert.deepEqual(routePi("gpt-6.1-terra", undefined, config), { providerName: "BloodProxy", model: "gpt-6.1-terra", thinking: "high" });
});

test("in Pi the Google plan's provider runs only Google's models, and they run nowhere else", () => {
  const entries = Object.values(config.jobs).flatMap((job) => Object.values(job).flat()).filter((entry) => entry?.model && entry.driver);
  const queries = [...Object.keys(config.aliases), ...entries.map(({ model }) => model), "claude-unlisted-9", "gpt-unlisted-9", "gemini-unlisted-9"];
  for (const query of queries) {
    const { providerName, model } = routePi(query, undefined, config);
    assert.equal(providerName === config.piProviders.antigravity.name, model.startsWith("gemini-"), `${query}: ${model} on ${providerName}`);
  }
});

test("Pi's route refuses what T3's refuses, and a level Pi doesn't have", () => {
  for (const query of ["carbon", "deepseek xhigh", "deepseek fast", "opencode/deepseek-v4.1-flash"]) {
    assert.throws(() => route(query, undefined, config), undefined, query);
    assert.throws(() => routePi(query, undefined, config), undefined, query);
  }
  assert.throws(() => routePi("neon turbo", undefined, config), /no "turbo" thinking level/);
});

test("the command line prints T3's route as before, and Pi's only with --host pi", () => {
  const options = [{ id: "thought_level", value: "high" }];
  const t3 = {
    alias: "neon",
    delegate_task: { target: { providerInstanceId: "antigravity", model: "gemini-4-neon", options } },
    t3_thread_launch: { modelSelection: { instanceId: "antigravity", model: "gemini-4-neon", options } },
    verify: { search: "gemini-4-neon", providerInstanceId: "antigravity" },
  };
  assert.equal(router("neon high").stdout, `${JSON.stringify(t3, null, 2)}\n`);
  const pi = `${JSON.stringify({ providerName: "Google AI Ultra plan", model: "gemini-4-neon", thinking: "high" }, null, 2)}\n`;
  assert.equal(router("--host", "pi", "neon high").stdout, pi);
  assert.equal(router("neon", "high", "--host", "pi").stdout, pi);
  assert.equal(router("--host", "pi", "carbon").status, 1);
  for (const args of [["--host", "pi"], ["--host", "slack", "neon"], ["neon", "--host"]]) assert.equal(router(...args).status, 2, args.join(" "));
});
