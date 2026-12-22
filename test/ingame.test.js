"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const I = require("../core/boot/ingame.js");
const S = require("../core/plugins/ingame/scene.js");
const activate = require("../core/plugins/ingame/main.js");

test("ingame: off by default, on by the setting, off with the plugin", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-ingame-"));
  const was = process.env.BOOSTHUB_INGAME;
  delete process.env.BOOSTHUB_INGAME;
  try {
    const put = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
    assert.equal(I.wanted(dir), false, "nothing stored");
    put("settings.json", { values: { ingame: { on: true } } });
    assert.equal(I.wanted(dir), true);
    put("plugins.json", { enabled: { ingame: false } });
    assert.equal(I.wanted(dir), false, "the plugin is switched off");
    fs.writeFileSync(path.join(dir, "settings.json"), "{ broken");
    put("plugins.json", {});
    assert.equal(I.wanted(dir), false, "a broken file never hides the hub's window");
  } finally {
    if (was !== undefined) process.env.BOOSTHUB_INGAME = was;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("ingame: the head of a picture is what the plugin reads", () => {
  const b = I.frameHead({ x: 3, y: 4, width: 50, height: 60 }, 1920, 1080, 7, 1234.5);
  assert.equal(b.length, I.HEAD);
  assert.deepEqual([0, 4, 8, 12, 16, 20, 24, 28].map((o) => b.readUInt32LE(o)), [I.MAGIC, 3, 4, 50, 60, 1920, 1080, 7]);
  assert.equal(b.readDoubleLE(32), 1234.5);
});

test("ingame: changed parts are joined, keys and controller translated", () => {
  assert.deepEqual(I.union(null, { x: 1, y: 2, width: 3, height: 4 }), { x: 1, y: 2, width: 3, height: 4 });
  assert.deepEqual(I.union({ x: 10, y: 10, width: 10, height: 10 }, { x: 0, y: 15, width: 5, height: 20 }), { x: 0, y: 10, width: 20, height: 25 });
  assert.deepEqual([13, 27, 37, 65, 49, 121, 255].map(I.keyName), ["Enter", "Escape", "Left", "A", "1", "F10", ""]);
  const p = I.padState({ b: 0x1000 | 0x2, lt: 0.5, rt: 0, a: [0.1, 0, 0, 0] });
  assert.equal(p.buttons.length, 16);
  assert.deepEqual([p.buttons[0], p.buttons[1], p.buttons[6], p.buttons[13]], [1, 0, 0.5, 1], "A, B, LT, down");
  assert.equal(I.padState({}), null, "no controller any more");
});

test("ingame: the page has the screen's shape, 2560x1440 at most", () => {
  assert.deepEqual(I.pageSize(1920, 1080), [1920, 1080]);
  assert.deepEqual(I.pageSize(3840, 2160), [2560, 1440]);
  assert.deepEqual(I.pageSize(3440, 1440), [2560, 1072]);
  assert.equal(I.pageSize(0, 0), null);
  assert.equal(I.pageSize(NaN, 1080), null);
});

test("ingame: the panel says it in both languages, German with ss", () => {
  assert.match(I.panelPage("de"), /BoostHub läuft in Rocket League/);
  assert.match(I.panelPage("en"), /Back to the normal window/);
  assert.ok(!I.panelPage("de").includes("ß"));
});

test("ingame: our arena loads only when nothing is played", () => {
  const base = { alive: true, where: "menu", busy: false, asked: false, menuFor: 9000, sentFor: 1e9, fresh: false };
  const n = (o) => S.next({ ...base, ...o });
  assert.equal(n({}), "scene");
  assert.equal(n({ alive: false }), "", "Rocket League is closed");
  assert.equal(n({ menuFor: 500 }), "", "between two maps the game says menu too");
  assert.equal(n({ busy: true }), "wait", "a match is being started");
  assert.equal(n({ fresh: true, sentFor: 5000 }), "", "it is loading");
  assert.equal(n({ sentFor: 5000 }), "scene", "another run of the game");
  assert.equal(n({ where: "offline" }), "", "the result of a series stays");
  assert.equal(n({ where: "offline", asked: true }), "scene", "until the hub comes back");
  assert.equal(n({ where: "online", asked: true }), "", "never out of an online game");
  assert.equal(n({ where: "freeplay", fresh: true }), "", "ours, or the player's own training");
  assert.equal(S.sceneOf("NeoTokyo_Standard_P").tint, 0.15);
  assert.equal(S.sceneOf("Paname_Dusk_P").map, "Paname_Dusk_P");
});

test("ingame: every arena of the setting is a plain map name", () => {
  const def = require("../core/plugins/ingame/plugin.json").settings.find((s) => s.key === "arena");
  for (const o of def.options) assert.match(o.value, /^\w+_P$/);
  assert.ok(def.options.some((o) => o.value === def.default));
});

test("ingame: without the in-game window the plugin does nothing; with it the scene is sent once and taken back", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1e6 });
  const sent = [];
  const status = { alive: true, where: "menu", pid: 5, ingame: false };
  const state = { pendingMatch: null };
  const ctx = {
    actions: { register() {} },
    log: { info() {}, warn: (m, e) => assert.fail(m + e) },
    services: { has: () => true, get: () => ({ status: () => status, send: (c, p) => (sent.push([c, p.on]), true) }) },
    settings: { get: () => "Paname_Dusk_P", set() {}, onChange: () => () => {} },
    game: { state: () => state, get: () => null },
  };
  assert.equal(activate(ctx), undefined);
  globalThis.__rlcIngameHost = { on: {}, electron: {} };
  try {
    const stop = activate(ctx);
    for (let i = 0; i < 6; i++) t.mock.timers.tick(1000);
    status.ingame = true;
    status.where = "freeplay";
    for (let i = 0; i < 20; i++) t.mock.timers.tick(1000);
    assert.deepEqual(sent, [["ingame", true]], "once");
    status.where = "offline";
    state.pendingMatch = 3;
    globalThis.__rlcIngameHost.on.show();
    for (let i = 0; i < 5; i++) t.mock.timers.tick(1000);
    assert.equal(sent.length, 1, "nothing during a match");
    stop();
    assert.deepEqual(sent.at(-1), ["ingame", false]);
  } finally {
    delete globalThis.__rlcIngameHost;
  }
});
