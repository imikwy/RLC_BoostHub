"use strict";

/** What is written down when the app disappears or its window goes empty (mafe, issue 71). */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const { EventEmitter } = require("events");
const C = require("../core/boot/crash-log");

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-crash-"));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const ended = () => cp.spawnSync(process.execPath, ["-e", ""]).pid; // the number of a process that is over

test("crash log: a session that did not close is told at the next start, a closed or a running one is not", (t) => {
  const file = path.join(tmp(t), "sub", "session.json");
  const me = { pid: process.pid, since: "2026-12-26T04:00:00Z", version: "0.3.0-beta.24" };
  assert.equal(C.openSession(file, me), null, "the first start");
  C.closeSession(file, process.pid);
  assert.equal(fs.existsSync(file), false);
  fs.writeFileSync(file, JSON.stringify({ pid: ended(), since: "x", version: "0.3.0-beta.23" }));
  assert.equal(C.openSession(file, me).version, "0.3.0-beta.23");
  assert.equal(C.openSession(file, { ...me, pid: 1e9 }), null, "a hub that still runs is no crash");
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).pid, process.pid, "and keeps its mark");
  fs.writeFileSync(file, "{broken");
  assert.equal(C.openSession(file, me), null);
});

test("crash log: a hub window that ends by itself says why and loads again, but not for ever", async (t) => {
  const app = new EventEmitter(), lines = [];
  const say = (l) => (...a) => lines.push(l + " " + a.join(" "));
  const before = process.listeners("exit");
  C.watchCrashes({ app, dataDir: tmp(t), version: "1", logger: { info: say("info"), warn: say("warn"), error: say("error") } });
  for (const f of process.listeners("exit")) if (!before.includes(f)) process.removeListener("exit", f);
  let loads = 0;
  const wc = (url) => ({ isDestroyed: () => false, getURL: () => url, reload: () => loads++ });
  const main = wc("file:///C:/Users/somebody/app.asar/renderer/index.html");
  app.emit("render-process-gone", {}, main, { reason: "clean-exit", exitCode: 0 });
  app.emit("render-process-gone", {}, wc("file:///C:/x/renderer/drill-overlay.html"), { reason: "crashed", exitCode: 5 });
  for (let i = 0; i < 4; i++) app.emit("render-process-gone", {}, main, { reason: "oom", exitCode: -536870904 });
  app.emit("child-process-gone", {}, { type: "GPU", reason: "crashed", exitCode: 34 });
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(loads, C.RELOADS);
  assert.ok(lines.some((x) => /ended by itself: oom \(-536870904\), page index\.html/.test(x)), lines.join("\n"));
  assert.ok(lines.some((x) => /GPU, crashed \(34\)/.test(x)));
  assert.ok(!lines.some((x) => /somebody/.test(x)), "no folder names in the log");
});

test("crash log: after a while the window may load again", () => {
  const times = [];
  assert.deepEqual([1, 2, 3].map((n) => C.mayReload(times, n)), [true, true, false]);
  assert.equal(C.mayReload(times, C.WITHIN_MS + 10), true);
});
