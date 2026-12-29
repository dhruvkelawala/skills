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

const DARWIN_SYSTEM_TYPES = new Set(["PreventSystemSleep"]);
const DARWIN_IDLE_TYPES = new Set(["PreventUserIdleSystemSleep", "NoIdleSleepAssertion"]);
const TRANSIENT_ASSERTION_OWNERS = new Set(["powerd"]);
// Timeouts shorter than 4 hours (e.g. 300s agent turn caffeinate) do not keep a laptop awake overnight.
const OVERNIGHT_TIMEOUT_SECS = 4 * 60 * 60;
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
  const preventSystemCount = Number(preventSystem[1]);
  const preventIdleCount = Number(preventIdle[1]);
  if (preventSystemCount > 0 || preventIdleCount > 0) {
    const { entries, unparsed } = parseDarwinAssertions(assertions);
    const systemEntries = entries.filter((e) => DARWIN_SYSTEM_TYPES.has(e.type));
    const idleEntries = entries.filter((e) => DARWIN_IDLE_TYPES.has(e.type));
    const sleepEntries = [...systemEntries, ...idleEntries];

    const persistentHolders = [];
    const seen = new Set();
    let unknownTimeout = false;
    for (const entry of sleepEntries) {
      if (TRANSIENT_ASSERTION_OWNERS.has(entry.owner)) continue;
      if (entry.hasTimeout && entry.timeoutSecs === null) {
        unknownTimeout = true;
        continue;
      }
      if (entry.hasTimeout && entry.timeoutSecs < OVERNIGHT_TIMEOUT_SECS) continue;
      if (!seen.has(entry.owner)) {
        seen.add(entry.owner);
        persistentHolders.push(entry.owner);
      }
    }
    if (persistentHolders.length) {
      return { sleeps: false, reason: `persistent wake assertion active (${persistentHolders.join(", ")})` };
    }
    if (unparsed || unknownTimeout) {
      return { sleeps: null, reason: "sleep state unknown (unparseable pmset assertion entry)" };
    }
    if (preventSystemCount > 0 && systemEntries.length === 0) {
      return { sleeps: null, reason: "sleep state unknown (PreventSystemSleep active with no parsed entry)" };
    }
    if (preventIdleCount > 0 && idleEntries.length === 0) {
      return { sleeps: null, reason: "sleep state unknown (PreventUserIdleSystemSleep active with no parsed entry)" };
    }
    return { sleeps: true, reason: `pmset sleep is ${minutes} min with only transient wake assertions` };
  }
  return { sleeps: true, reason: `pmset sleep is ${minutes} min with no active wake assertion` };
}

function parseDarwinAssertions(assertions) {
  const listed = assertions.split(/^Listed by owning process:\s*$/m)[1];
  if (listed === undefined) return { entries: [], unparsed: true };
  const entries = [];
  let unparsed = false;
  let current = null;

  for (const line of listed.split("\n")) {
    if (/^\S/.test(line)) break;
    if (!line.trim()) continue;
    if (/^\s+pid\s+\d+\(/.test(line)) {
      const header = line.match(/^\s+pid\s+\d+\((.+)\):\s+\[[^\]]+\]\s+\S+\s+(\w+)\b/);
      if (!header) {
        current = null;
        unparsed = true;
        continue;
      }
      current = { owner: header[1], type: header[2], hasTimeout: false, timeoutSecs: null };
      entries.push(current);
      continue;
    }
    if (!current) continue;
    const timeout = line.match(/\bTimeout will fire in\s+(\d+)\s+secs?\b/i);
    if (timeout) {
      current.hasTimeout = true;
      current.timeoutSecs = Number(timeout[1]);
    } else if (/\bTimeoutActionRelease\b/i.test(line)) {
      current.hasTimeout = true;
    }
  }
  return { entries, unparsed };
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
