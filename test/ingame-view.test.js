"use strict";

// How the menu's pictures get into Rocket League, and that nothing of ours makes the game wait (2026-12-24: a user had
// 3 pictures a second in the whole menu).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const I = require("../core/boot/ingame.js");
const SRC = path.join(__dirname, "..", "bakkesmod", "src");

const texture = (n, back) => ({ n, release: () => back.push(n), textureInfo: { codedSize: { width: 1920, height: 1088 }, visibleRect: { x: 0, y: 0, width: 1920, height: 1080 }, sharedTextureHandle: Buffer.from([n, 0, 0, 0, 0, 0, 0, 0]) } });
function host(mode, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-view-"));
  if (mode) fs.writeFileSync(path.join(dir, "ingame-view.json"), JSON.stringify({ version: "1", mode }));
  const g = new I.Ingame({ electron: extra.electron || {}, scope: () => null, dataDir: dir, version: "1", logger: { info() {}, warn() {} } });
  const sent = [];
  const rate = [];
  g.win = { isDestroyed: () => false, getContentSize: () => [1920, 1080], webContents: { setFrameRate: (n) => rate.push(n), invalidate: () => rate.push("again"), sendInputEvent() {} } };
  g.view = { write: (b) => sent.push(b) };
  return { g, sent, rate, dir, file: path.join(dir, "ingame-view.json") };
}

test("ingame view: a picture stays on the graphics card, and every texture goes back to the hub", () => {
  const { g, sent } = host("shared");
  assert.equal(g.mode, "shared");
  const back = [];
  for (let n = 1; n <= 5; n++) g.share(texture(n, back));
  // two are with the game, of the others only the newest waits
  assert.equal(sent.length, 2);
  assert.deepEqual(back, [3, 4]);
  assert.equal(sent[0].length, I.HEAD + 8);
  assert.equal(sent[0].readUInt32LE(0), I.TEXTURE);
  assert.deepEqual([12, 16, 20, 24].map((at) => sent[0].readUInt32LE(at)), [1920, 1080, 1920, 1080], "the page, not the bigger texture around it");
  assert.equal(sent[0].readUInt8(I.HEAD), 1, "its handle");
  g.input({ t: "done", n: sent[0].readUInt32LE(28) });
  assert.deepEqual(back, [3, 4, 1]);
  assert.equal(sent[2].readUInt8(I.HEAD), 5, "the newest one goes as soon as there is room");
  g.input({ t: "done", n: 999 });
  assert.equal(back.length, 3);
  // the game is closed: everything it still had comes back, and nothing is held for it
  g.view = null;
  g.takeBack();
  assert.deepEqual([...back].sort(), [1, 2, 3, 4, 5]);
  g.share(texture(6, back));
  assert.equal(back.at(-1), 6);
});

test("ingame view: the page is drawn 60 times a second only while somebody sees it", () => {
  const was = process.env.BOOSTHUB_INGAME;
  delete process.env.BOOSTHUB_INGAME;
  try {
    const { g, rate } = host("copy");
    g.pace();
    g.input({ t: "shown", on: true });
    g.input({ t: "shown", on: false }); // a match, free play, training
    g.input({ t: "shown", on: false });
    g.input({ t: "shown", on: true });
    g.view = null; // Rocket League is closed
    g.pace();
    assert.deepEqual(rate, [I.FPS, "again", I.FPS_HIDDEN, I.FPS, "again", I.FPS_HIDDEN]);
    assert.ok(I.FPS_HIDDEN < 10 && I.FPS === 60);
  } finally {
    if (was !== undefined) process.env.BOOSTHUB_INGAME = was;
  }
});

test("ingame view: a slow PC gets half the pictures when they go through the memory, all of them on the graphics card", () => {
  const was = process.env.BOOSTHUB_INGAME;
  delete process.env.BOOSTHUB_INGAME;
  try {
    const copy = host("copy");
    copy.g.pace();
    copy.g.setSlow(true);
    copy.g.setSlow(true);
    copy.g.setSlow(false);
    assert.deepEqual(copy.rate, [I.FPS, "again", I.FPS_SLOW, "again", I.FPS, "again"]);
    const shared = host("shared");
    shared.g.pace();
    shared.g.setSlow(true);
    assert.deepEqual(shared.rate, [I.FPS, "again"]);
  } finally {
    if (was !== undefined) process.env.BOOSTHUB_INGAME = was;
  }
});

test("ingame view: what works on this PC is found out once, a no only counts for this version", () => {
  const { file } = host("");
  assert.equal(I.viewMode(file, "1"), "unknown");
  fs.writeFileSync(file, JSON.stringify({ version: "1", mode: "copy" }));
  assert.equal(I.viewMode(file, "1"), "copy");
  assert.equal(I.viewMode(file, "2"), "unknown", "a newer BoostHub tries again");
  fs.writeFileSync(file, JSON.stringify({ version: "1", mode: "shared" }));
  assert.equal(I.viewMode(file, "2"), "shared", "no slow first start after every update");
  for (const bad of ["{", "null", "[]", '{"mode":"x"}']) {
    fs.writeFileSync(file, bad);
    assert.equal(I.viewMode(file, "1"), "unknown", bad);
  }
});

test("ingame view: tried with one small picture first, and used from the next start on", () => {
  const made = [];
  class BrowserWindow {
    constructor(o) {
      this.o = o;
      this.gone = false;
      this.on = {};
      this.webContents = { on: (n, f) => (this.on[n] = f) };
      made.push(this);
    }
    isDestroyed() { return this.gone; }
    destroy() { this.gone = true; }
    loadURL() { return Promise.resolve(); }
  }
  for (const [ok, mode] of [[true, "shared"], [false, "copy"]]) {
    made.length = 0;
    const { g, sent, file } = host("", { electron: { BrowserWindow } });
    g.input({ t: "shown", on: true });
    g.input({ t: "shown", on: true });
    assert.equal(made.length, 1, "one try at a time");
    assert.deepEqual(made[0].o.webPreferences.offscreen, { useSharedTexture: true });
    const back = [];
    made[0].on.paint({ texture: texture(7, back) });
    made[0].on.paint({ texture: texture(8, back) });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].readUInt32LE(0), I.PROBE);
    g.input({ t: "share", ok, why: "open 80070057" });
    assert.deepEqual(back.sort(), [7, 8]);
    assert.ok(made[0].gone);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).mode, mode);
    assert.equal(g.mode, "copy", "this start goes on as it began");
    g.input({ t: "shown", on: true });
    assert.equal(made.length, 1);
  }
});

test("ingame view: shared pictures that stop working lead back to the old way, once", () => {
  const { g, file } = host("shared");
  let again = 0;
  g.on.again = () => again++;
  g.input({ t: "share", ok: true });
  assert.equal(again, 0);
  g.input({ t: "share", ok: false, why: "open 80070057\"}" });
  g.input({ t: "share", ok: false, why: "open 80070057" });
  assert.equal(again, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { version: "1", mode: "copy", why: "open 80070057" });
  assert.match(fs.readFileSync(path.join(__dirname, "..", "core", "plugins", "ingame", "main.js"), "utf8"), /host\.on\.again = \(\) => \{[\s\S]{0,300}?app\.relaunch\(\);\s*app\.quit\(\);/s);
});

test("plugin: nothing in the game's own threads asks Windows for a controller", () => {
  // a place without a controller can take 80 ms to answer: four of them in every picture were 3 pictures a second
  for (const f of fs.readdirSync(SRC)) {
    const text = fs.readFileSync(path.join(SRC, f), "utf8").replace(/\/\/.*$/gm, "");
    if (f !== "pads.cpp") assert.doesNotMatch(text, /XInput(Get|Set)State\s*\(/, f);
  }
  const pads = fs.readFileSync(path.join(SRC, "pads.cpp"), "utf8");
  // Rocket League closes without unloading its plugins: a thread object that is destroyed then ends it with an error
  assert.match(pads, /State& g = \*new State;/);
  assert.doesNotMatch(pads, /^std::thread/m);
  const plugin = fs.readFileSync(path.join(SRC, "plugin.cpp"), "utf8");
  assert.match(plugin, /box_\.stop\(\);\s*pads::stop\(\);/, "both threads end before the plugin is taken out");
  assert.match(plugin, /box_\.start\(\);/, "files are read and written beside the game");
});
