"use strict";

/** Replays of career matches (Will): the hub's two commands on BakkesMod's list, which the hub's own setup forgets. */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { allow } = require("../core/plugins/setup/replay-commands");
const setup = require("../core/plugins/setup/main");

const LIST = ["ws_inventory", "rcon_refresh_allowed", "rlcareer_arm", "rlcareer_locker", "unreal_command"];
function bakkes(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-replays-"));
  fs.mkdirSync(path.join(dir, "data"));
  const file = path.join(dir, "data", "rcon_commands.cfg");
  if (text != null) fs.writeFileSync(file, text);
  return { dir, file, lines: () => fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean) };
}
const BOTH = ["rlcareer_save_replays", "rlcareer_replay_name"];

test("replays: the two commands go on the list once, what stands there stays", () => {
  for (const text of [LIST.join("\n") + "\n", LIST.join("\n"), LIST.join("\r\n") + "\r\n"]) {
    const b = bakkes(text);
    assert.deepEqual(allow(b.dir), BOTH);
    assert.deepEqual(b.lines(), [...LIST, ...BOTH]);
    assert.deepEqual(allow(b.dir), [], "a second time changes nothing");
    assert.deepEqual(b.lines(), [...LIST, ...BOTH]);
  }
});

test("replays: only the missing one is added; no list, or not the hub's yet: hands off", () => {
  const half = bakkes([...LIST, BOTH[0]].join("\n"));
  assert.deepEqual(allow(half.dir), [BOTH[1]]);
  const other = bakkes("ws_inventory\n");
  assert.deepEqual(allow(other.dir), []);
  assert.deepEqual(other.lines(), ["ws_inventory"]);
  const none = bakkes(null);
  assert.deepEqual(allow(none.dir), []);
  assert.ok(!fs.existsSync(none.file));
  assert.deepEqual(allow(null), []);
});

test("replays: BakkesMod found only after the start: the next match adds them", () => {
  assert.equal(typeof setup.start, "function");
  const b = bakkes(LIST.join("\n") + "\n");
  const on = {};
  let machine = null;
  const ctx = {
    version: "0", data: { load: () => ({}), save() {}, saveNow() {} }, services: { get: () => null }, ui: { push() {} },
    log: { info() {}, warn: (...a) => assert.fail(a.join(" ")) }, actions: { register() {} }, events: { on: (n, f) => (on[n] = f) },
    game: { get: (_m, name) => (name === "machine" ? machine : undefined) },
  };
  setup.start(ctx, { verifyMs: () => 0, size: () => 0, exists: () => false });
  assert.deepEqual(b.lines(), LIST);
  machine = { bmDir: b.dir };
  on["game:match-starting"]({ state: {}, args: [1] });
  assert.deepEqual(b.lines(), [...LIST, ...BOTH]);
});
