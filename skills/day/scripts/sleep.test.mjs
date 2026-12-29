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

test("macOS reports sleeps: false when pmset sleep is 0 or a persistent non-powerd wake assertion holds system sleep", async () => {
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
      "pmset -g": pmsetSettings("sleep                10 (sleep prevented by powerd, caffeinate, OpenBot)"),
      "pmset -g assertions": pmsetAssertions({
        preventSystem: 1,
        preventIdle: 1,
        holders: [
          '   pid 90(powerd): [0x00000000] 00:05:00 PreventUserIdleSystemSleep named: "Display is turned on"',
          '   pid 412(caffeinate): [0x00000001] 01:12:00 PreventUserIdleSystemSleep named: "caffeinate command-line tool"',
          '   pid 901(OpenBot): [0x00000002] 00:45:00 PreventSystemSleep named: "active overnight session"',
        ],
      }),
    }),
  });
  assert.equal(asserted.sleeps, false);
  assert.match(asserted.reason, /caffeinate/);
  assert.match(asserted.reason, /OpenBot/);
  assert.doesNotMatch(asserted.reason, /powerd/);

  const nestedAndAlias = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                10"),
      "pmset -g assertions": pmsetAssertions({
        preventIdle: 1,
        holders: [
          '   pid 90(powerd): [0x00000000] 00:05:00 PreventUserIdleSystemSleep named: "Display is turned on"',
          '   pid 500(My Helper (Renderer)): [0x00000004] 00:10:00 NoIdleSleepAssertion named: "Active session"',
        ],
      }),
    }),
  });
  assert.equal(nestedAndAlias.sleeps, false);
  assert.match(nestedAndAlias.reason, /My Helper \(Renderer\)/);

  const overnightTimeout = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                10"),
      "pmset -g assertions": pmsetAssertions({
        preventIdle: 1,
        holders: [
          '   pid 777(caffeinate): [0x00000005] 00:00:10 PreventUserIdleSystemSleep named: "caffeinate command-line tool"',
          "\tTimeout will fire in 43190 secs Action=TimeoutActionRelease",
        ],
      }),
    }),
  });
  assert.equal(overnightTimeout.sleeps, false);
  assert.match(overnightTimeout.reason, /caffeinate/);

  const persistentBeforeGarbledTimed = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                10"),
      "pmset -g assertions": pmsetAssertions({
        preventIdle: 1,
        holders: [
          '   pid 412(OpenBot): [0x00000001] 01:00:00 PreventUserIdleSystemSleep named: "overnight"',
          "   pid 999(broken-entry) garbled format",
          "\tTimeout will fire in 60 secs Action=TimeoutActionRelease",
        ],
      }),
    }),
  });
  assert.equal(persistentBeforeGarbledTimed.sleeps, false);
  assert.match(persistentBeforeGarbledTimed.reason, /OpenBot/);
});

test("macOS reports sleeps: true when pmset sleep is non-zero with no assertions or only powerd / timed transient assertions", async () => {
  const none = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                15"),
      "pmset -g assertions": pmsetAssertions({ preventSystem: 0, preventIdle: 0 }),
    }),
  });
  assert.equal(none.sleeps, true);
  assert.match(none.reason, /15 min/);

  const powerdOnly = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                10 (sleep prevented by powerd)"),
      "pmset -g assertions": pmsetAssertions({
        preventIdle: 1,
        holders: [
          '   pid 90(powerd): [0x00000000] 00:05:00 PreventUserIdleSystemSleep named: "Display is turned on"',
        ],
      }),
    }),
  });
  assert.equal(powerdOnly.sleeps, true);
  assert.match(powerdOnly.reason, /transient/i);

  const timedCaffeinate = await sleepState({
    platform: "darwin",
    run: machine({
      "pmset -g": pmsetSettings("sleep                10 (sleep prevented by caffeinate)"),
      "pmset -g assertions": pmsetAssertions({
        preventIdle: 1,
        holders: [
          '   pid 777(caffeinate): [0x00000003] 00:00:12 PreventUserIdleSystemSleep named: "caffeinate command-line tool"',
          "\tTimeout will fire in 288 secs Action=TimeoutActionRelease",
        ],
      }),
    }),
  });
  assert.equal(timedCaffeinate.sleeps, true);
  assert.match(timedCaffeinate.reason, /transient/i);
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

test("Linux reports sleeps: null when sleep.target is static and only delay inhibitors exist because idle-suspend policy is not established", async () => {
  const res = await sleepState({
    platform: "linux",
    run: machine({
      "systemctl is-enabled sleep.target": "static\n",
      "systemd-inhibit --list --no-legend --no-pager":
        "Unattended Upgrades Shutdown 0 root 1545 unattended-upgr shutdown Stop ongoing upgrades delay\n",
    }),
  });
  assert.equal(res.sleeps, null);
  assert.match(res.reason, /unknown/i);
  assert.match(res.reason, /idle-suspend policy not established/);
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
      "darwin active assertion counter with no parseable owning entries",
      "darwin",
      machine({ "pmset -g": pmsetSettings("sleep 10"), "pmset -g assertions": pmsetAssertions({ preventIdle: 1, holders: [] }) }),
    ],
    [
      "darwin powerd alongside unparseable pid entry",
      "darwin",
      machine({
        "pmset -g": pmsetSettings("sleep 10"),
        "pmset -g assertions": pmsetAssertions({
          preventIdle: 1,
          holders: [
            '   pid 90(powerd): [0x00000000] 00:05:00 PreventUserIdleSystemSleep named: "Display is turned on"',
            "   pid 999(broken-entry) unparseable",
          ],
        }),
      }),
    ],
    [
      "darwin PreventSystemSleep active with only PreventUserIdleSystemSleep powerd entry",
      "darwin",
      machine({
        "pmset -g": pmsetSettings("sleep 10"),
        "pmset -g assertions": pmsetAssertions({
          preventSystem: 1,
          preventIdle: 1,
          holders: [
            '   pid 90(powerd): [0x00000000] 00:05:00 PreventUserIdleSystemSleep named: "Display is turned on"',
          ],
        }),
      }),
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
