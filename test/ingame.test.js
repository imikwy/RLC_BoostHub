"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const I = require("../core/boot/ingame.js");
const S = require("../core/plugins/ingame/scene.js");
const activate = require("../core/plugins/ingame/main.js");

test("ingame: the menu for everybody with BakkesMod, unless they chose the window or a part of it is off", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-ingame-"));
  const was = process.env.BOOSTHUB_INGAME;
  delete process.env.BOOSTHUB_INGAME;
  try {
    const bm = path.join(dir, "bakkesmod");
    const put = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
    assert.equal(I.wanted(dir, bm), false, "no BakkesMod: it could not be seen, the window leads through the setup");
    fs.mkdirSync(path.join(bm, "plugins"), { recursive: true });
    assert.equal(I.wanted(dir, bm), true, "nothing stored: it is the default");
    put("settings.json", { values: { ingame: { menu: "window" } } });
    assert.equal(I.wanted(dir, bm), false, "the window was chosen");
    put("settings.json", { values: { ingame: { menu: "ingame" } } });
    assert.equal(I.wanted(dir, bm), true);
    // whoever had a code before keeps what they chose
    put("settings.json", { values: { ingame: { tester: true, menu: "window" } } });
    assert.equal(I.wanted(dir, bm), false);
    put("settings.json", { values: { "car-presets": { inGame: false } } });
    assert.equal(I.wanted(dir, bm), false, "BoostHub's part in BakkesMod is off");
    put("settings.json", {});
    for (const id of ["ingame", "car-presets"]) {
      put("plugins.json", { enabled: { [id]: false } });
      assert.equal(I.wanted(dir, bm), false, id + " is switched off");
    }
    put("plugins.json", {});
    assert.equal(I.wanted(dir, bm), true);
    fs.writeFileSync(path.join(dir, "settings.json"), "{ broken");
    assert.equal(I.wanted(dir, bm), false, "a broken file never hides the hub's window");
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
  assert.deepEqual(I.padState({ own: true }), { own: true }, "the page reads the controller itself");
});

test("ingame: the page has the screen's shape, 2560x1440 at most", () => {
  assert.deepEqual(I.pageSize(1920, 1080), [1920, 1080]);
  assert.deepEqual(I.pageSize(3840, 2160), [2560, 1440]);
  assert.deepEqual(I.pageSize(3440, 1440), [2560, 1072]);
  assert.equal(I.pageSize(0, 0), null);
  assert.equal(I.pageSize(NaN, 1080), null);
});

test("ingame: the panel says it in both languages, German with ss", () => {
  assert.match(I.panelPage("de"), /antwortet nicht.*Rocket League öffnen.*Altes Menü/s);
  assert.match(I.panelPage("en"), /does not answer.*Open Rocket League.*Old menu/s);
  assert.ok(!I.panelPage("de").includes("ß"));
});

test("ingame: the panel only while Rocket League does not answer; it goes without ending the hub; one hub at a time", () => {
  let quit = 0;
  const made = [];
  class BrowserWindow {
    constructor() {
      this.on = (n, f) => (this[n] = f);
      this.webContents = { on() {}, setWindowOpenHandler() {} };
      made.push(this);
    }
    loadURL() { return Promise.resolve(); }
    removeAllListeners(n) { this[n] = null; }
    destroy() { this.gone = true; if (this.closed) this.closed(); }
  }
  let first = true;
  const heard = {};
  const app = { quit: () => quit++, requestSingleInstanceLock: () => first, on: (n, f) => (heard[n] = f) };
  const was = process.env.BOOSTHUB_INGAME;
  delete process.env.BOOSTHUB_INGAME;
  try {
    const g = new I.Ingame({ electron: { BrowserWindow, app }, scope: () => null, logger: { warn() {}, info() {} } });
    g.tell(false);
    assert.equal(made.length, 0, "nothing on the desktop");
    g.tell(true);
    g.tell(true);
    assert.equal(made.length, 1);
    g.tell(false);
    assert.deepEqual([made[0].gone, g.panel, quit], [true, null, 0]);
    g.tell(true);
    made[1].closed();
    assert.equal(quit, 1, "the player closes it: the hub ends");
    let opened = 0;
    g.on.open = () => opened++;
    assert.equal(g.alone(), true);
    heard["second-instance"]();
    assert.equal(opened, 1);
    first = false;
    assert.equal(g.alone(), false);
  } finally {
    if (was !== undefined) process.env.BOOSTHUB_INGAME = was;
  }
});

test("ingame: the hub ends with Rocket League, not in a match, and says it when Rocket League never came", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e6 });
  let quit = 0;
  const told = [];
  const status = { alive: false, where: "menu", pid: 5, ingame: true };
  const state = { pendingMatch: null };
  let closed = false;
  const services = { "bm-plugin": { status: () => status, send: () => true }, "rl-window": { closed: () => closed, open() {}, toGame() {} } };
  const ctx = {
    actions: { register() {} }, log: { info() {}, warn: (m, e) => assert.fail(m + e) },
    services: { has: (n) => n in services, get: (n) => services[n] },
    events: { emit() {}, on() {} }, settings: { get: () => "Paname_Dusk_P", set() {}, onChange: () => () => {} },
    game: { state: () => state, get: () => null },
  };
  globalThis.__rlcIngameHost = { on: {}, electron: { app: { quit: () => quit++ } }, tell: (x) => told.at(-1) !== x && told.push(x) };
  const pass = (s) => { for (let i = 0; i < s; i++) t.mock.timers.tick(1000); };
  try {
    const stop = activate(ctx);
    pass(100);
    assert.deepEqual(told, [false], "on its way");
    closed = true;
    pass(2);
    assert.deepEqual([told, quit], [[false, true], 0], "it does not run and nobody opens it: said, the hub stays");
    closed = false;
    status.alive = true;
    pass(3);
    assert.equal(told.at(-1), false);
    status.alive = false;
    closed = true;
    pass(8);
    closed = false;
    pass(3);
    assert.equal(quit, 0, "closed for a moment and opened again");
    closed = true;
    state.pendingMatch = 1;
    pass(30);
    assert.equal(quit, 0, "a match waits for it");
    state.pendingMatch = null;
    pass(2);
    assert.equal(quit, 1);
    stop();
  } finally {
    delete globalThis.__rlcIngameHost;
  }
});

test("ingame: after a drill the menu comes back by itself, once, and never into the player's own free play", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e6 });
  const scenes = [];
  const status = { alive: true, where: "menu", pid: 5, ingame: true, showroom: false };
  let phase = null;
  const services = { "bm-plugin": { status: () => status, send: (c, p) => (p.map && scenes.push(p.map), true) }, "rl-window": { closed: () => false, open() {}, toGame() {} } };
  const ctx = {
    actions: { register() {} }, log: { info() {}, warn: (m, e) => assert.fail(m + e) },
    services: { has: (n) => n in services, get: (n) => services[n] },
    events: { emit() {}, on() {} }, settings: { get: () => "Paname_Dusk_P", set() {}, onChange: () => () => {} },
    game: { state: () => ({ pendingMatch: null }), get: (_s, n) => (n === "drills" ? { status: () => ({ phase }) } : null) },
  };
  globalThis.__rlcIngameHost = { on: {}, electron: { app: { quit() {} } }, tell() {} };
  const pass = (s) => { for (let i = 0; i < s; i++) t.mock.timers.tick(1000); };
  try {
    const stop = activate(ctx);
    pass(3);
    assert.equal(scenes.length, 1, "the menu's arena");
    Object.assign(status, { where: "freeplay", showroom: true });
    pass(60);
    // a drill that is called off before it took the game: our arena still stands
    phase = "preparing";
    pass(3);
    phase = null;
    pass(60);
    assert.equal(scenes.length, 1);
    phase = "running";
    status.showroom = false;
    pass(60);
    assert.equal(scenes.length, 1, "never into a drill");
    phase = null;
    pass(2);
    assert.equal(scenes.length, 2, "the drill is over");
    pass(120);
    assert.equal(scenes.length, 2, "once: whoever drives in free play after that wants to");
    stop();
  } finally {
    delete globalThis.__rlcIngameHost;
  }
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
  assert.equal(n({ where: "offline-match" }), "", "the result of a series stays");
  assert.equal(n({ where: "offline-match", asked: true }), "scene", "until the hub comes back");
  assert.equal(n({ where: "online", asked: true }), "", "never out of an online game");
  assert.equal(n({ where: "freeplay", fresh: true }), "", "ours, or the player's own training");
  assert.equal(n({ where: "freeplay", fresh: true, left: true }), "scene", "a drill of ours ended there");
  assert.equal(n({ where: "online", fresh: true, left: true }), "", "never out of an online game");
  assert.ok(S.sceneOf("NeoTokyo_Standard_P").tint < S.sceneOf("Paname_Dusk_P").tint, "a dark arena gets less evening");
  assert.equal(S.sceneOf("Paname_Dusk_P").map, "Paname_Dusk_P");
});

test("ingame: every arena of the setting is a plain map name", () => {
  const def = require("../core/plugins/ingame/plugin.json").settings.find((s) => s.key === "arena");
  const maps = def.options.map((o) => o.value).filter((v) => v !== "auto");
  for (const v of maps) assert.match(v, /^\w+_P$/);
  assert.ok(def.options.some((o) => o.value === def.default));
  assert.deepEqual([...maps].sort(), [...S.ARENAS].sort(), "the automatic change knows the same arenas");
  assert.equal(S.arenaAfter("FF_Dusk_P", "UF_Night_P"), "FF_Dusk_P", "a chosen arena stays");
  let at = S.ARENAS[0];
  const seen = new Set();
  for (let i = 0; i < S.ARENAS.length; i++) seen.add((at = S.arenaAfter("auto", at)));
  assert.equal(seen.size, S.ARENAS.length, "every arena comes round");
});

test("ingame: every place of the menu is inside the arena and every page asks for one that exists", () => {
  for (const [id, s] of Object.entries(S.SHOTS)) {
    assert.ok(Math.abs(s.x) < 3600 && Math.abs(s.y) < 4600, id);
    assert.ok(s.fov >= 45 && s.fov <= 95 && s.zoom >= 0.55 && s.zoom <= 1.9 && s.elevation > 0, id);
  }
  assert.equal(S.shotOf({ name: "nowhere" }, ""), null);
  assert.equal(S.shotOf({ name: "toString" }, ""), null);
  assert.equal(S.shotOf({ name: "home", glow: "red" }, "").glow, S.SHOTS.home.glow, "only a real colour");
  assert.equal(S.shotOf({ name: "home", glow: "#112233" }, "").glow, "#112233");
  assert.equal(S.shotOf({ name: "home", mid: 0.9 }, "").carX, 0.4, "the car stays in the picture");
  const dir = path.join(__dirname, "../core/plugins/ingame");
  for (const f of fs.readdirSync(path.join(dir, "ui"))) {
    const src = fs.readFileSync(path.join(dir, "ui", f), "utf8");
    for (const m of src.matchAll(/\b(?:shot|place): "(\w+)"|ig\.shot\("(\w+)"/g)) assert.ok(S.SHOTS[m[1] || m[2]], `${f}: ${m[0]}`);
  }
});

test("ingame: every file of the menu is there, listed and free of syntax errors", () => {
  const dir = path.join(__dirname, "../core/plugins/ingame");
  const json = JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, "plugin.json"), "utf8")));
  for (const d of ["ui", "css"])
    for (const f of fs.readdirSync(path.join(dir, d))) {
      assert.ok(json.includes(`"${d}/${f}"`), `${d}/${f} is not in plugin.json`);
      if (d === "ui") new (require("node:vm").Script)(`(function (module, require) {${fs.readFileSync(path.join(dir, d, f), "utf8")}\n})`, { filename: f });
    }
});

test("ingame: in the hub's own window the plugin answers too, and the way to the menu shows", () => {
  // Super Shad, 2026-12-24: back in the window, no way to the menu in Rocket League again. "state" threw there
  // ("Cannot access 'visible' before initialization"), so the window never showed the way.
  const actions = {};
  const set = {};
  const ctx = {
    actions: { register: (name, fn) => (actions[name] = fn) },
    log: { info() {}, warn: (m, e) => assert.fail(m + e) },
    services: { has: () => true, get: () => ({ state: () => ({ enabled: true, dir: "x" }) }) },
    events: { emit() {}, on() {} },
    settings: { get: (k) => set[k], set: (k, v) => (set[k] = v), onChange: () => () => {} },
    ui: { push() {} },
    game: { state: () => ({}), get: () => null },
  };
  assert.equal(globalThis.__rlcIngameHost, undefined);
  const stop = activate(ctx);
  assert.deepEqual(actions.state(), { active: false, visible: false, needs: "" });
  stop();
  // the page's side: the button in the main menu, for everybody
  const src = fs.readFileSync(path.join(__dirname, "..", "core", "plugins", "ingame", "ui", "switch.js"), "utf8");
  assert.match(src, /hub:langButtonHtml[\s\S]{0,60}data-rlc-ingame-switch/, "the main menu's button");
  assert.match(src, /RLC\.ingameMenu = \{ title/, "the access card's button");
});

test("ingame: without the in-game window the plugin does nothing; with it the scene is sent once and taken back", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1e6 });
  const sent = [];
  const told = [];
  const heard = {};
  const status = { alive: true, where: "menu", pid: 5, ingame: false };
  const state = { pendingMatch: null };
  const ctx = {
    actions: { register() {} },
    log: { info() {}, warn: (m, e) => assert.fail(m + e) },
    services: { has: () => true, get: () => ({ status: () => status, send: (c, p) => (sent.push([c, "match" in p ? { match: p.match } : p.on]), true) }) },
    events: { emit: (name) => told.push(name), on: (name, fn) => (heard[name] = fn) },
    settings: { get: () => "Paname_Dusk_P", set() {}, onChange: () => () => {} },
    game: { state: () => state, get: () => null },
  };
  activate(ctx)();
  globalThis.__rlcIngameHost = { on: {}, electron: {} };
  try {
    const stop = activate(ctx);
    for (let i = 0; i < 6; i++) t.mock.timers.tick(1000);
    status.ingame = true;
    status.where = "freeplay";
    for (let i = 0; i < 20; i++) t.mock.timers.tick(1000);
    assert.deepEqual(sent, [["ingame", true]], "once");
    status.where = "offline-match";
    state.pendingMatch = 3;
    globalThis.__rlcIngameHost.on.show();
    for (let i = 0; i < 60; i++) t.mock.timers.tick(1000);
    assert.deepEqual(sent.slice(1), [["ingame", { match: true }]], "a match: its screen stays until the game stands, no arena");
    state.pendingMatch = null;
    globalThis.__rlcIngameHost.on.show();
    for (let i = 0; i < 6; i++) t.mock.timers.tick(1000);
    assert.deepEqual(sent.slice(2), [["ingame", { match: false }]], "the winners have their moment first");
    for (let i = 0; i < 6; i++) t.mock.timers.tick(1000);
    assert.deepEqual(sent.slice(2), [["ingame", { match: false }], ["ingame", true]], "it is over: the menu comes back out of the match's arena");
    // a training match with friends: the career has no match on, the game does not ask for the hub
    status.where = "offline-match";
    const before = sent.length;
    for (let i = 0; i < 90; i++) t.mock.timers.tick(1000);
    assert.equal(sent.length, before, "no word from anybody: it stays");
    heard["coop:result"]();
    for (let i = 0; i < 12; i++) t.mock.timers.tick(1000);
    assert.deepEqual(sent.slice(before), [["ingame", true]], "the menu is back after the podium");
    stop();
    assert.deepEqual(sent.at(-1), ["ingame", false]);
  } finally {
    delete globalThis.__rlcIngameHost;
  }
});

test("ingame: BoostHub's title lies over Rocket League while it opens, and never longer than it should", async (t) => {
  const run = async ({ running, status, after }) => {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e6 });
    const did = [];
    const services = { "bm-plugin": { state: () => ({ dir: "x" }), status: () => status, send: () => true }, "rl-window": { running: async () => running.now, closed: () => false, open() {}, toGame: () => did.push("front") } };
    const ctx = {
      actions: { register() {} }, log: { info() {}, warn: (m, e) => assert.fail(m + e) },
      services: { has: (n) => n in services, get: (n) => services[n] }, events: { emit() {}, on() {} },
      settings: { get: () => "Paname_Dusk_P", set() {}, onChange: () => () => {} }, game: { state: () => null, get: () => null },
    };
    globalThis.__rlcIngameHost = { on: {}, electron: { app: { quit() {} } }, tell() {}, showCover: () => did.push("cover"), dropCover: () => did.push("away"), watched: () => true };
    const stop = activate(ctx);
    const pass = async (s) => { for (let i = 0; i < s; i++) { t.mock.timers.tick(1000); await new Promise((r) => setImmediate(r)); } };
    await pass(1);
    await after(pass, did);
    stop();
    delete globalThis.__rlcIngameHost;
  };
  await run({ running: { now: true }, status: { alive: false }, after: async (pass, did) => assert.deepEqual(did, [], "it is open already") });
  const running = { now: false };
  const status = { alive: false, where: "menu", pid: 3 };
  await run({ running, status, after: async (pass, did) => {
    assert.deepEqual(did, ["cover"]);
    running.now = true;
    await pass(40);
    Object.assign(status, { alive: true });
    await pass(3);
    assert.deepEqual(did, ["cover"], "Rocket League's own menu stays under it");
    status.where = "freeplay";
    await pass(3);
    assert.deepEqual(did, ["cover", "away", "front"]);
  } });
  await run({ running: { now: false }, status: { alive: false }, after: async (pass, did) => { await pass(28); assert.deepEqual(did, ["cover", "away"], "Epic may ask something"); } });
  await run({ running: { now: false }, status: { alive: false }, after: async (pass, did) => assert.deepEqual(did, ["cover"]) });
});

test("ingame: Quit game closes Rocket League first and then the hub, also when Rocket League does not close", async () => {
  const done = [];
  const actions = {};
  let fails = false;
  const rl = { open() {}, close: async () => { done.push("rocket league"); if (fails) throw new Error("no"); } };
  const ctx = {
    actions: { register: (n, f) => (actions[n] = f) }, log: { info() {}, warn() {} },
    services: { has: (n) => n === "rl-window", get: () => rl },
    events: { emit() {}, on() {} }, settings: { get: () => "auto", set() {}, onChange: () => () => {} }, game: { state: () => null, get: () => null },
  };
  globalThis.__rlcIngameHost = { on: {}, electron: { app: { quit: () => done.push("hub") } } };
  try {
    const stop = activate(ctx);
    await actions.quit();
    fails = true;
    await actions.quit();
    stop();
    assert.deepEqual(done, ["rocket league", "hub", "rocket league", "hub"]);
  } finally {
    delete globalThis.__rlcIngameHost;
  }
  const K = require("../core/plugins/keep-rl-open/main.js");
  const before = K.closeCount || 0;
  await K.quitRocketLeague();
  assert.equal(K.closeCount, before + 1, "a test never closes the game someone plays");
});

test("ingame: a PlayStation controller works in the menu, and only while the menu is in front", () => {
  const button = (down) => ({ value: down ? 1 : 0, pressed: !!down, touched: !!down });
  const ds = { id: "DualSense Edge (Vendor: 054c)", index: 1, mapping: "standard", timestamp: 1, axes: [0.9, 0], buttons: [button(1), button(0)] };
  const headset = { id: "headset", index: 2, mapping: "", timestamp: 1, axes: [], buttons: [button(1)] };
  const window = /** @type {any} */ ({ dispatchEvent() {} });
  const navigator = { getGamepads: () => [null, ds, headset, null] };
  const document = { documentElement: { classList: { add() {} } } };
  new Function("window", "navigator", "document", "Event", "performance", I.PAGE)(window, navigator, document, class {}, { now: () => 5 });
  const pads = () => navigator.getGamepads().filter(Boolean);
  const down = () => pads().some((p) => p.buttons.some((b) => b.pressed) || p.axes.some((a) => a));
  assert.equal(pads().length, 1, "the headset is no controller");
  assert.equal(down(), false, "a match or another program is in front");
  window.__rlcIngame.pad(I.padState({ own: true }));
  assert.equal(down(), false, "still held from before");
  ds.buttons[0] = button(0);
  pads();
  ds.buttons[0] = button(1);
  assert.equal(down(), true);
  assert.equal(pads()[0].id, ds.id, "the key hints show its buttons");
  window.__rlcIngame.pad(I.padState({ own: true }));
  assert.equal(down(), true, "said again, nothing changes");
  window.__rlcIngame.pad(I.padState({ b: 0x1000, lt: 0, rt: 0, a: [0, 0, 0, 0] }));
  assert.match(pads()[0].id, /^Xbox/, "one controller at a time");
  window.__rlcIngame.pad(null);
  assert.equal(down(), false);
});

test("ingame: Rocket League is open with an older plugin or without BakkesMod: it starts once more, asked first when a match could be on", async (t) => {
  const run = async ({ state, status, forUs = true, pending = null, after }) => {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e6 });
    const did = [];
    const rl = { gone: false };
    const pushed = [];
    const services = {
      "bm-plugin": { state: () => ({ dir: "x", enabled: true, ...state }), status: () => status, send: () => true },
      "rl-window": { running: async () => !rl.gone, closed: () => rl.gone, forUs: async () => forUs, restart: async () => did.push("restart"), open: () => did.push("open"), toGame() {} },
    };
    const ctx = {
      actions: { register() {} }, log: { info() {}, warn: (m, e) => assert.fail(m + e) }, ui: { push: (n, x) => pushed.push([n, x.on]) },
      services: { has: (n) => n in services, get: (n) => services[n] }, events: { emit() {}, on() {} },
      settings: { get: () => "Paname_Dusk_P", set() {}, onChange: () => () => {} }, game: { state: () => ({ pendingMatch: pending }), get: () => null },
    };
    const seen = { on: false };
    globalThis.__rlcIngameHost = { on: {}, electron: { app: { quit: () => did.push("quit") } }, tell() {}, askRestart: () => did.push("ask"), showCover: () => did.push("cover"), dropCover() {}, watched: () => seen.on };
    const stop = activate(ctx);
    const pass = async (s) => { for (let i = 0; i < s; i++) { t.mock.timers.tick(1000); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); } };
    await pass(1);
    await after({ did, pass, rl, seen, pushed, status, on: globalThis.__rlcIngameHost.on });
    stop();
    delete globalThis.__rlcIngameHost;
  };
  const old = { same: false };
  await run({ state: old, status: { alive: true, where: "menu" }, after: async ({ did }) => assert.deepEqual(did, ["cover", "restart"], "in its menu nothing is lost") });
  await run({ state: old, status: { alive: true, where: "freeplay" }, after: async ({ did }) => assert.deepEqual(did, ["cover", "restart"]) });
  for (const s of [{ alive: true, where: "online" }, { alive: false }, { alive: true, where: "offline-match" }])
    await run({ state: old, status: s, after: async ({ did, on }) => {
      assert.deepEqual(did, ["ask"], "somebody may be playing: " + JSON.stringify(s));
      on.restart();
      assert.deepEqual(did, ["ask", "cover", "restart"]);
    } });
  await run({ state: old, status: { alive: true, where: "menu" }, pending: 7, after: async ({ did }) => assert.deepEqual(did, ["ask"], "a match of the career waits in it") });
  // the player closes it while asked: the hub stays and opens it again
  await run({ state: old, status: { alive: false }, after: async ({ did, pass, rl }) => {
    rl.gone = true;
    await pass(5);
    assert.deepEqual(did.filter((x) => x !== "open"), ["ask", "cover", "restart"]);
  } });
  await run({ state: { same: true }, status: { alive: false }, forUs: false, after: async ({ did }) => assert.deepEqual(did, ["ask"], "started without the hub: BakkesMod is not in it") });
  await run({ state: { same: true }, status: { alive: false }, after: async ({ did, pass }) => { await pass(1); assert.deepEqual(did, [], "it is still loading"); } });
  // the music waits until the menu can be seen, and stays over a short gap (another arena)
  await run({ state: { same: true }, status: { alive: true, where: "freeplay" }, after: async ({ pass, seen, pushed, did }) => {
    assert.deepEqual([did, pushed], [[], []]);
    seen.on = true;
    await pass(1);
    seen.on = false;
    await pass(3);
    assert.deepEqual(pushed, [["visible", true]]);
    await pass(5);
    assert.deepEqual(pushed, [["visible", true], ["visible", false]]);
  } });
});

test("ingame: a mouse move says which buttons are down, so a drag stays a drag", () => {
  const sent = [];
  const g = new I.Ingame({ electron: {}, scope: () => null, logger: { warn() {}, info() {} } });
  g.win = { isDestroyed: () => false, getContentSize: () => [1920, 1080], webContents: { sendInputEvent: (e) => sent.push(e) } };
  g.input({ t: "button", b: 0, down: true, n: 1, x: 0.5, y: 0.5 });
  g.input({ t: "move", x: 0.6, y: 0.5 });
  g.input({ t: "button", b: 0, down: false, n: 1, x: 0.6, y: 0.5 });
  g.input({ t: "move", x: 0.7, y: 0.5 });
  assert.deepEqual(sent.map((e) => e.type), ["mouseDown", "mouseMove", "mouseUp", "mouseMove"]);
  assert.deepEqual([sent[1].modifiers, sent[3].modifiers], [["leftButtonDown"], []]);
});

test("ingame: the main menu, without a career: the settings are a page of this menu, languages have clean names", () => {
  const ui = path.join(__dirname, "..", "core", "plugins", "ingame", "ui");
  const frame = fs.readFileSync(path.join(ui, "frame.js"), "utf8");
  // F10 in the main menu showed an empty page: pages of this menu were only drawn inside a career
  assert.match(frame, /const tab = c \|\| \(open && open\.section === "settings"\) \? open : null;/);
  // "PLPolski", "English✓": the flag's letters and the tick stood in the name
  const start = fs.readFileSync(path.join(ui, "start.js"), "utf8");
  const langName = new Function("return " + /const langName = (.+);/.exec(start)[1].replace(/\/\*\*.*?\*\//g, ""))();
  const item = (name, on) => ({ textContent: "PL" + name + "✓", querySelector: () => ({ textContent: name }), getAttribute: () => (on ? "true" : "false") });
  assert.equal(langName(item("Polski", false)), "Polski");
  assert.equal(langName(item("English", true)), "English  ✓");
});
