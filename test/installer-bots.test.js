// @ts-check
"use strict";
// The community bots come along on a first install (gigabytes in 35,000 files). The window said nothing about it and
// testers closed it, thinking it hung (jalon, 2026-12-24): the saves come first, the bots have a progress line, and a
// copy that was cut off goes on where it stopped.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const inst = require("../installer/install.js");
const lib = require("../installer/lib.js");

function world() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bots-"));
  const from = path.join(base, "from");
  const to = path.join(base, "to");
  const put = (rel, text) => (fs.mkdirSync(path.dirname(path.join(from, rel)), { recursive: true }), fs.writeFileSync(path.join(from, rel), text));
  put("saves/a.json", "{}");
  put("rlbot/ready.json", '{"v":1}');
  put("rlbot/ripple-ready.json", '{"v":2}');
  put("rlbot/botpack/one.py", "one");
  put("rlbot/botpack/zz/two.py", "two");
  put("rlbot/player-bots-install-Ab12/junk.bin", "junk");
  put("rlbot/last.log", "log");
  return { from, to, has: (rel) => fs.existsSync(path.join(to, rel)) };
}

test("the saves are copied without the bots, and the bots after them", () => {
  const w = world();
  inst.copyTree(w.from, w.to, (rel) => lib.skipData(rel) || lib.isBots(rel));
  assert.ok(w.has("saves/a.json"));
  assert.ok(!w.has("rlbot"));
  inst.startBots(w.from, w.to);
  assert.ok(w.has("rlbot/" + lib.BOTS_TODO));
  assert.ok(!w.has("rlbot/ready.json"), "not installed before everything is there");
  inst.copyBots(w.to);
  for (const f of ["ready.json", "ripple-ready.json", "botpack/one.py", "botpack/zz/two.py"]) assert.ok(w.has("rlbot/" + f), f);
  assert.ok(!w.has("rlbot/player-bots-install-Ab12"), "what a broken-off install left stays behind");
  assert.ok(!w.has("rlbot/last.log"));
  assert.ok(!w.has("rlbot/" + lib.BOTS_TODO), "done: the note is gone");
});

test("a copy that was cut off goes on: what is there is not copied again", () => {
  const w = world();
  inst.startBots(w.from, w.to);
  fs.mkdirSync(path.join(w.to, "rlbot/botpack"), { recursive: true });
  fs.writeFileSync(path.join(w.to, "rlbot/botpack/one.py"), "ONE"); // same size: taken as it is
  inst.copyBots(w.to);
  assert.equal(fs.readFileSync(path.join(w.to, "rlbot/botpack/one.py"), "utf8"), "ONE");
  assert.equal(fs.readFileSync(path.join(w.to, "rlbot/botpack/zz/two.py"), "utf8"), "two");
});

test("no note, no copy: a repair does not bring the bots again", () => {
  const w = world();
  fs.mkdirSync(w.to, { recursive: true });
  inst.copyBots(w.to);
  assert.ok(!w.has("rlbot"));
});

test("the ready files are the last ones", () => {
  assert.ok(lib.isReady("ready.json") && lib.isReady("ripple-ready.json"));
  assert.ok(!lib.isReady(path.join("botpack", "ready.json")));
});
