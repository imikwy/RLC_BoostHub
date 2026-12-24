// @ts-check
"use strict";
// A day the game itself fails on (Plxityyyy, 2026-12-24: "it won't let me advance to the next day"): the game's window
// swallows the error and stays on the date. The reason has to be in core.log, and the game still gets its error.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Kernel } = require("../core/kernel/kernel");
const { GameAdapter } = require("../core/game/adapter");

function boot(advance) {
  const lines = [];
  const say = (level) => (...a) => lines.push(level + " " + a.map((x) => (x instanceof Error ? x.message : String(x))).join(" "));
  const logger = { debug: say("debug"), info: say("info"), warn: say("warn"), error: say("error"), child: () => logger };
  const engine = { advance };
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "rlc-fd-")), logger, pluginDirs: [] });
  new GameAdapter({ kernel, scopes: {}, engine, logger }).attach();
  return { engine, lines };
}

test("a failed day: the reason is in the log, the game still gets its error", () => {
  const state = { currentDate: "2026-11-14" };
  const g = boot((s) => {
    s.currentDate = "2026-11-15";
    throw new Error("no such team");
  });
  assert.throws(() => g.engine.advance(state, Math.random, "day"), /no such team/);
  const line = g.lines.find((l) => /^error advance failed/.test(l));
  assert.ok(line, g.lines.join("\n"));
  assert.match(line, /after 2026-11-14/);
  assert.match(line, /now 2026-11-15/);
  assert.match(line, /no such team/);
});

test("a good day is not logged as a failure", () => {
  const g = boot(() => ({ stopped: "day" }));
  assert.deepEqual(g.engine.advance({ currentDate: "2026-11-14" }, Math.random, "day"), { stopped: "day" });
  assert.ok(!g.lines.some((l) => /advance failed/.test(l)));
});

test("the menu says that the day failed, not 'Stopped on <the same date>'", () => {
  const src = fs.readFileSync(path.join(__dirname, "../core/plugins/career-ui/ui.js"), "utf8");
  assert.match(src, /case "stuck":\s+case "error": return dayFailed\(\);/);
  assert.match(src, /if \(gameState\(\) === old\) \{\s+reason = "error";/);
});
