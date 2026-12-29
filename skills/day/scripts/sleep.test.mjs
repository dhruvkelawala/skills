import test from "node:test";
import assert from "node:assert/strict";

import { sleepState } from "./sleep.mjs";

function machine(outputs) {
  return async (command, args) => {
    const key = [command, ...args].join(" ");
    if (!(key in outputs)) throw new Error(`unexpected command: ${key}`);
    if (outputs[key] instanceof Error) throw outputs[key];
    return outputs[key];
  };
}

const pmsetSettings = (sleepLine) => `System-wide power settings:\nCurrently in use:\n lidwake              1\n ${sleepLine}\n displaysleep         10\n`;

const pmsetAssertions = ({ preventSystem = 0, preventIdle = 0, holders = [] } = {}) =>
  [
    "2026-12-29 23:00:00 +0000",
    "Assertion status system-wide:",
    "   BackgroundTask                 0",
    `   PreventSystemSleep             ${preventSystem}`,
    `   PreventUserIdleSystemSleep     ${preventIdle}`,
    "Listed by owning process:",
    ...holders,
  ].join("\n");

test("macOS reports sleeps: false when pmset sleep is 0 or a wake assertion holds system sleep", async () => {
  const disabled = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                0"),
    }),
  });
  assert.deepEqual(disabled, { sleeps: false, reason: "pmset sleep is 0" });

  const asserted = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                10 (sleep prevented by caffeinate)"),
      "pmset -g assertions": pmsetAssertions({
        preventIdle: 1,
        holders: [
          '   pid 412(caffeinate): [0x00000001] 01:12:00 PreventUserIdleSystemSleep named: "caffeinate command-line tool"',
          '   pid 901(OpenBot): [0x00000002] 00:45:00 PreventSystemSleep named: "active overnight session"',
        ],
      }),
    }),
  });
  assert.equal(asserted.sleeps, false);
  assert.match(asserted.reason, /caffeinate/);
  assert.match(asserted.reason, /OpenBot/);
});

test("macOS reports sleeps: true only when pmset sleep is non-zero and no wake assertion prevents system sleep", async () => {
  const res = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                15"),
      "pmset -g assertions": pmsetAssertions({ preventSystem: 0, preventIdle: 0 }),
    }),
  });
  assert.equal(res.sleeps, true);
  assert.match(res.reason, /15 min/);
});

test("Linux reports sleeps: false when sleep.target is masked or a block inhibitor holds sleep or idle", async () => {
  const masked = await sleepState({
    platform: "linux",
    run: machine({
      "systemctl is-enabled sleep.target": Object.assign(new Error("exit 1"), { stdout: "masked\n" }),
    }),
  });
  assert.deepEqual(masked, { sleeps: false, reason: "sleep.target is masked" });

  const inhibited = await sleepState({
    platform: "linux",
    run: machine({
      "systemctl is-enabled sleep.target": "static\n",
      "systemd-inhibit --list --no-legend --no-pager": [
        "ModemManager 0 root 1708 ModemManager sleep ModemManager needs to reset devices delay",
        "overnight-worker 1000 user 4242 node sleep:idle Keep build awake block",
      ].join("\n"),
    }),
  });
  assert.equal(inhibited.sleeps, false);
  assert.match(inhibited.reason, /overnight-worker/);

  const weakBlock = await sleepState({
    platform: "linux",
    run: machine({
      "systemctl is-enabled sleep.target": "static\n",
      "systemd-inhibit --list --no-legend --no-pager":
        "media-player 1000 user 5100 mpv sleep Playing video block-weak\n",
    }),
  });
  assert.equal(weakBlock.sleeps, false);
  assert.match(weakBlock.reason, /media-player/);
});

test("Linux reports sleeps: true when sleep.target is active and only delay inhibitors exist", async () => {
  const res = await sleepState({
    platform: "linux",
    run: machine({
      "systemctl is-enabled sleep.target": "static\n",
      "systemd-inhibit --list --no-legend --no-pager":
        "Unattended Upgrades Shutdown 0 root 1545 unattended-upgr shutdown Stop ongoing upgrades delay\n",
    }),
  });
  assert.equal(res.sleeps, true);
  assert.match(res.reason, /no blocking sleep inhibitor/);
});

test("unreadable commands, unparseable output, or unsupported platforms return sleeps: null instead of assuming sleep", async () => {
  const cases = [
    ["darwin pmset failure", "darwin", machine({ "pmset -g": new Error("ENOENT") })],
    ["darwin missing sleep line", "darwin", machine({ "pmset -g": "unexpected output\n" })],
    [
      "darwin assertions failure",
      "darwin",
      machine({ "pmset -g": pmsetSettings("sleep 10"), "pmset -g assertions": new Error("permission denied") }),
    ],
    [
      "linux non-systemd",
      "linux",
      machine({
        "systemctl is-enabled sleep.target": new Error("ENOENT"),
        "systemd-inhibit --list --no-legend --no-pager": new Error("ENOENT"),
      }),
    ],
    [
      "linux garbage inhibit output",
      "linux",
      machine({
        "systemctl is-enabled sleep.target": "static\n",
        "systemd-inhibit --list --no-legend --no-pager": "not an inhibitor table\n",
      }),
    ],
    [
      "linux unparseable block line with spaces in command",
      "linux",
      machine({
        "systemctl is-enabled sleep.target": "static\n",
        "systemd-inhibit --list --no-legend --no-pager":
          "My App 1000 user 4242 my app sleep Keep awake block\n",
      }),
    ],
    ["unsupported platform", "win32", machine({})],
  ];
  for (const [name, platform, run] of cases) {
    const res = await sleepState({ platform, run });
    assert.equal(res.sleeps, null, `${name}: got ${JSON.stringify(res)}`);
    assert.match(res.reason, /unknown/i, name);
  }
});
