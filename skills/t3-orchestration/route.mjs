#!/usr/bin/env node
// Prints the delegate_task target and t3_thread_launch modelSelection for a
// short name ("neon"), a lab or harness ("gemini", "codex") or a model id,
// using the aliases and instances in ../models.json. A model id that an alias
// names takes that alias's default effort.
//
//   node route.mjs neon            -> Antigravity, default effort
//   node route.mjs "sol max"       -> effort override
//   node route.mjs gpt-6.1-terra   -> any model id, routed by its family
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MODELS = fileURLToPath(new URL("../models.json", import.meta.url));

export function route(query, effort, config = JSON.parse(readFileSync(MODELS, "utf8"))) {
  const key = query.trim().toLowerCase();
  const { aliases, instances } = config;
  const alias = Object.keys(aliases).find(
    (name) => name === key || aliases[name].names?.includes(key) || aliases[name].model === key,
  );
  const entry = alias ? aliases[alias] : { model: key, driver: familyDriver(key) };
  if (!entry.driver) {
    const known = Object.entries(aliases).flatMap(([name, a]) => [name, ...(a.names ?? [])]);
    throw new Error(`No route for "${query}". Known names: ${known.join(", ")}; or pass a gemini-, gpt- or claude- model id.`);
  }
  const instance = instances[entry.driver];
  if (!instance) throw new Error(`models.json has no instance for driver "${entry.driver}".`);
  const level = (effort ?? entry.effort)?.toLowerCase();
  const options = level && instance.effortOption ? [{ id: instance.effortOption, value: level }] : [];
  return {
    alias: alias ?? null,
    delegate_task: { target: { providerInstanceId: instance.id, model: entry.model, options } },
    t3_thread_launch: { modelSelection: { instanceId: instance.id, model: entry.model, options } },
    verify: { search: entry.model, providerInstanceId: instance.id },
  };
}

// A model family runs only through its own driver: proxies re-export every
// model under other providers, and those routes are the ones to avoid.
const FAMILY = [
  [/^gemini-/, "antigravity"],
  [/^gpt-/, "codex"],
  [/^claude-/, "claudeAgent"],
];

export function familyDriver(model) {
  return FAMILY.find(([prefix]) => prefix.test(model))?.[1];
}

// Installed skills are symlinks, so compare real paths.
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // "neon high" may arrive as one argument or two.
  const [query, effort] = process.argv.slice(2).join(" ").trim().split(/\s+/);
  if (!query) {
    console.error("usage: node route.mjs <name|model-id> [effort]");
    process.exit(2);
  }
  try {
    console.log(JSON.stringify(route(query, effort), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
