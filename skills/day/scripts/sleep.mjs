#!/usr/bin/env node
// Live sleep and wake-assertion check for /day night.
//
// Public seam: sleepState({ platform, run }) -> Promise<{ sleeps: boolean | null, reason: string }>
//   sleeps: false when system sleep is disabled or held by an active wake assertion/inhibitor;
//   sleeps: true only when sleep is enabled and no active system-sleep assertion/blocker was found;
//   sleeps: null when the host's sleep settings cannot be read or parsed.
//
// CLI: node sleep.mjs -> prints JSON; exit 0 when known, 2 when unknown (sleeps: null).

import { execFile } from "node:child_process";
import fs from "node:fs";
import process from "node:process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileP = promisify(execFile);

const SYSTEM_SLEEP_ASSERTIONS = new Set(["PreventSystemSleep", "PreventUserIdleSystemSleep"]);
const TRANSIENT_ASSERTION_OWNERS = new Set(["powerd"]);
const ACTIVE_LINUX_TARGETS = new Set(["static", "enabled", "enabled-runtime", "indirect", "generated"]);
const KNOWN_INHIBIT_SCOPES = new Set([
  "shutdown",
  "sleep",
  "idle",
  "handle-power-key",
  "handle-suspend-key",
  "handle-hibernate-key",
  "handle-lid-switch",
  "handle-reboot-key",
]);
const INHIBIT_LINE = /^(.+?)\s+(\d+)\s+(\S+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+?)\s+(block|block-weak|delay)\s*$/;

const oneLine = (error) => (error?.message ?? String(error)).replace(/\s+/g, " ").trim();

export async function sleepState({ platform, run }) {
  if (platform === "darwin") return darwinSleep(run);
  if (platform === "linux") return linuxSleep(run);
  return { sleeps: null, reason: `sleep state unknown (unsupported platform ${platform})` };
}

async function darwinSleep(run) {
  let settings;
  try {
    settings = await run("pmset", ["-g"]);
  } catch (error) {
    return { sleeps: null, reason: `sleep state unknown (pmset -g failed: ${oneLine(error)})` };
  }
  const match = settings.match(/^\s*sleep\s+(\d+)/m);
  if (!match) return { sleeps: null, reason: "sleep state unknown (pmset -g had no sleep line)" };
  const minutes = Number(match[1]);
  if (minutes === 0) return { sleeps: false, reason: "pmset sleep is 0" };

  let assertions;
  try {
    assertions = await run("pmset", ["-g", "assertions"]);
  } catch (error) {
    return { sleeps: null, reason: `sleep state unknown (pmset assertions failed: ${oneLine(error)})` };
  }
  const preventSystem = assertions.match(/^\s*PreventSystemSleep\s+(\d+)/m);
  const preventIdle = assertions.match(/^\s*PreventUserIdleSystemSleep\s+(\d+)/m);
  if (!preventSystem || !preventIdle) {
    return { sleeps: null, reason: "sleep state unknown (pmset assertions had no system-sleep lines)" };
  }
  if (Number(preventSystem[1]) > 0 || Number(preventIdle[1]) > 0) {
    const { parsedCount, persistentHolders } = parseDarwinSleepAssertions(assertions);
    if (persistentHolders.length) {
      return { sleeps: false, reason: `persistent wake assertion active (${persistentHolders.join(", ")})` };
    }
    if (parsedCount === 0) {
      return { sleeps: null, reason: "sleep state unknown (active sleep assertions could not be parsed)" };
    }
    return { sleeps: true, reason: `pmset sleep is ${minutes} min with only transient wake assertions` };
  }
  return { sleeps: true, reason: `pmset sleep is ${minutes} min with no active wake assertion` };
}

function parseDarwinSleepAssertions(assertions) {
  const listed = assertions.split(/^Listed by owning process:\s*$/m)[1];
  if (listed === undefined) return { parsedCount: 0, persistentHolders: [] };
  const persistentHolders = [];
  const seen = new Set();
  let parsedCount = 0;
  let current = null;

  const flush = () => {
    if (!current) return;
    if (SYSTEM_SLEEP_ASSERTIONS.has(current.type)) {
      parsedCount += 1;
      if (!TRANSIENT_ASSERTION_OWNERS.has(current.owner) && !current.timed && !seen.has(current.owner)) {
        seen.add(current.owner);
        persistentHolders.push(current.owner);
      }
    }
    current = null;
  };

  for (const line of listed.split("\n")) {
    if (/^\S/.test(line)) {
      flush();
      break;
    }
    const header = line.match(/^\s+pid\s+\d+\(([^)]+)\):\s+\[[^\]]+\]\s+\S+\s+(\w+)\b/);
    if (header) {
      flush();
      current = { owner: header[1], type: header[2], timed: false };
      continue;
    }
    if (current && /\bTimeout will fire in\b|\bTimeoutActionRelease\b/i.test(line)) {
      current.timed = true;
    }
  }
  flush();
  return { parsedCount, persistentHolders };
}

async function linuxSleep(run) {
  let targetState = null;
  let targetError = null;
  try {
    targetState = (await run("systemctl", ["is-enabled", "sleep.target"])).trim();
  } catch (error) {
    const stdout = typeof error?.stdout === "string" ? error.stdout.trim() : "";
    if (stdout) targetState = stdout;
    else targetError = oneLine(error);
  }
  if (targetState === "masked") return { sleeps: false, reason: "sleep.target is masked" };

  let inhibitOut = null;
  let inhibitError = null;
  try {
    inhibitOut = await run("systemd-inhibit", ["--list", "--no-legend", "--no-pager"]);
  } catch (error) {
    inhibitError = oneLine(error);
  }
  let unparsedInhibit = false;
  if (inhibitOut !== null) {
    const blockers = [];
    const seen = new Set();
    for (const line of inhibitOut.split("\n").map((l) => l.trim()).filter(Boolean)) {
      const m = line.match(INHIBIT_LINE);
      if (!m) {
        unparsedInhibit = true;
        continue;
      }
      const [, who, , , , , what, , mode] = m;
      const scopes = what.split(":");
      if (!scopes.every((scope) => KNOWN_INHIBIT_SCOPES.has(scope))) {
        unparsedInhibit = true;
        continue;
      }
      if ((mode === "block" || mode === "block-weak") && (scopes.includes("sleep") || scopes.includes("idle"))) {
        if (!seen.has(who)) {
          seen.add(who);
          blockers.push(who);
        }
      }
    }
    if (blockers.length) return { sleeps: false, reason: `sleep inhibited (${blockers.join(", ")})` };
    if (unparsedInhibit) return { sleeps: null, reason: "sleep state unknown (unparseable systemd-inhibit output)" };
  }
  if (ACTIVE_LINUX_TARGETS.has(targetState) && inhibitOut !== null) {
    return { sleeps: true, reason: `sleep.target is ${targetState} with no blocking sleep inhibitor` };
  }
  const detail = [targetError, inhibitError].filter(Boolean).join("; ") || `sleep.target=${targetState ?? "unreadable"}`;
  return { sleeps: null, reason: `sleep state unknown (${detail})` };
}

async function runCommand(command, args) {
  const { stdout } = await execFileP(command, args, { maxBuffer: 4 * 1024 * 1024, timeout: 10_000 });
  return stdout;
}

async function main() {
  const result = await sleepState({ platform: process.platform, run: runCommand });
  process.stdout.write(`${JSON.stringify(result)}\n`);
  return result.sleeps === null ? 2 : 0;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main());
}
