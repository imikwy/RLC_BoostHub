"use strict";
// car-presets and our BakkesMod plugin: the file protocol, the game's item list, exact pictures, installing.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const link = require("../core/plugins/car-presets/bm-link");
const items = require("../core/plugins/car-presets/bm-items");
const install = require("../core/plugins/car-presets/bm-install");
const thumbs = require("../core/plugins/car-presets/thumbs");
const model = require("../core/plugins/car-presets/model");

const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), "rlcc-" + name + "-"));

// ------------------------------------------------------------------ protocol

test("bm link: queue names sort by time, then by counter", () => {
  assert.equal(link.queueName(1700000000123, 7), "1700000000123-0007.json");
  assert.equal(link.queueName(5, 12345), "0000000000005-2345.json");
  const names = [link.queueName(2000, 1), link.queueName(1000, 9), link.queueName(1000, 2)].sort();
  assert.deepEqual(names, ["0000000001000-0002.json", "0000000001000-0009.json", "0000000002000-0001.json"]);
});

test("bm link: a command carries version, kind and its name; unknown commands are refused", () => {
  const c = link.command("preview", { preset: { name: "A" }, team: "orange", v: 99, kind: "x" }, 42);
  assert.equal(c.v, link.PROTOCOL);
  assert.equal(c.kind, "rlcareercore-command");
  assert.equal(c.cmd, "preview");
  assert.equal(c.at, 42);
  assert.equal(c.team, "orange");
  assert.throws(() => link.command("format c:", {}));
});

test("bm link: commands land in the inbox as whole JSON files, in order", () => {
  const dir = tmp("link");
  const p = link.paths(dir);
  link.send(p, "hello", {}, 1000);
  link.send(p, "stop", { reason: "test" }, 1000);
  const names = fs.readdirSync(p.inbox).sort();
  assert.equal(names.length, 2);
  assert.ok(names.every((n) => /^\d{13}-\d{4}\.json$/.test(n)));
  const second = JSON.parse(fs.readFileSync(path.join(p.inbox, names[1]), "utf8"));
  assert.equal(second.cmd, "stop");
  assert.equal(second.reason, "test");
  assert.ok(!fs.readdirSync(p.inbox).some((n) => n.endsWith(".tmp")));
});

test("bm link: events are read oldest first and deleted, broken or foreign ones too", () => {
  const dir = tmp("events");
  const p = link.paths(dir);
  fs.mkdirSync(p.outbox, { recursive: true });
  const ev = (event, extra) => JSON.stringify({ v: 1, kind: "rlcareercore-event", at: 1, event, ...extra });
  fs.writeFileSync(path.join(p.outbox, "0000000000002-0000.json"), ev("closed", { saved: true }));
  fs.writeFileSync(path.join(p.outbox, "0000000000001-0000.json"), "﻿" + ev("saved", { index: 2 }));
  fs.writeFileSync(path.join(p.outbox, "0000000000003-0000.json"), "{ half");
  fs.writeFileSync(path.join(p.outbox, "0000000000004-0000.json"), JSON.stringify({ v: 9, kind: "rlcareercore-event", event: "future" }));
  fs.writeFileSync(path.join(p.outbox, "0000000000005-0000.json"), JSON.stringify({ v: 1, kind: "other", event: "x" }));
  const got = link.takeEvents(p);
  assert.deepEqual(got.map((e) => e.event), ["saved", "closed"]);
  assert.equal(got[0].index, 2);
  assert.deepEqual(fs.readdirSync(p.outbox), []);
  assert.deepEqual(link.takeEvents(link.paths(path.join(dir, "nothing"))), []);
});

test("bm link: the plugin is alive only with a fresh status", () => {
  const dir = tmp("status");
  const p = link.paths(dir);
  assert.equal(link.readStatus(p).alive, false);
  link.writeJsonAtomic(p.status, { v: 1, kind: "rlcareercore-status", at: 10000, loaded: true, where: "freeplay", live: { on: true } });
  assert.equal(link.readStatus(p, 12000).alive, true);
  assert.equal(link.readStatus(p, 12000).where, "freeplay");
  assert.equal(link.readStatus(p, 10000 + link.ALIVE_MS + 1).alive, false);
  link.writeJsonAtomic(p.status, { v: 1, kind: "rlcareercore-status", at: 10000, loaded: false });
  assert.equal(link.readStatus(p, 10001).alive, false);
});

test("bm link: presets.json is written whole, with its career", () => {
  const dir = tmp("presets");
  const p = link.paths(dir);
  link.writePresets(p, { career: "save-7", careerName: "Meine Karriere", lang: "de", active: 1, presets: [{ name: "A" }, { name: "B" }] }, 5);
  const j = JSON.parse(fs.readFileSync(p.presets, "utf8"));
  assert.equal(j.kind, "rlcareercore-presets");
  assert.equal(j.v, 1);
  assert.equal(j.career, "save-7");
  assert.equal(j.active, 1);
  assert.equal(j.presets.length, 2);
  link.writePresets(p, { lang: "fr" });
  assert.equal(JSON.parse(fs.readFileSync(p.presets, "utf8")).lang, "de");
});

// ------------------------------------------------------------------ the game's item list

const ITEMS = {
  v: 1,
  kind: "rlcareercore-items",
  build: "test",
  products: [
    { id: 23, slot: 0, label: "Octane", thumb: "Body_Octane_T_SF" },
    { id: 4284, slot: 0, label: "Fennec", thumb: "Body_Fennec_T_SF" },
    { id: 1924, slot: 1, label: "Stripes", thumb: "Skin_Octane_Stripes_T_SF", bodies: [23] },
    { id: 9001, slot: 1, label: "Hexed", thumb: "Skin_Hexed_T_SF", bodies: [23, 4284] },
    { id: 9002, slot: 1, label: "Gradient", thumb: "Skin_Generic_Gradient_T_SF" },
    { id: 376, slot: 2, label: "Cristiano", thumb: "Wheel_Cristiano_T_SF" },
    { id: 541, slot: 12, label: "Matte", thumb: "PaintFinish_Matte_T_SF" },
    { id: 777, slot: 2, label: "Blueprint wheel", blueprint: true },
    { id: 778, slot: 9, label: "Banner" },
    { id: 779, slot: 3, label: "Bad thumb", thumb: "../../evil" },
    { id: 0, slot: 0, label: "nothing" },
  ],
};

test("bm items: read only accepts our items.json", () => {
  const dir = tmp("items");
  const f = path.join(dir, "items.json");
  assert.equal(items.read(f), null);
  fs.writeFileSync(f, JSON.stringify({ kind: "other", products: [] }));
  assert.equal(items.read(f), null);
  fs.writeFileSync(f, "﻿" + JSON.stringify(ITEMS));
  assert.equal(items.read(f).products.length, ITEMS.products.length);
});

test("bm items: products become the hub's lists; decals keep their bodies", () => {
  const idx = items.index(ITEMS);
  assert.deepEqual(idx.lists.body, [[23, "Octane"], [4284, "Fennec"]]);
  assert.deepEqual(idx.lists.decal, [[1924, "Stripes", 23], [9001, "Hexed", 23, [23, 4284]], [9002, "Gradient", 0]]);
  assert.deepEqual(idx.lists.finish, [[541, "Matte"]]);
  assert.ok(!idx.lists.wheels.some((x) => x[0] === 777), "blueprints are not offered");
  assert.equal(idx.lists.banner, undefined, "slots we do not edit are left out");
  assert.equal(idx.thumb(376), "Wheel_Cristiano_T_SF");
  assert.equal(idx.thumb("376"), "Wheel_Cristiano_T_SF");
  assert.equal(idx.thumb(779), null, "a package name with path characters is not trusted");
  assert.equal(idx.thumb(123456), null);
});

test("bm items: the hub's names win, new ids are added, a several-bodies decal gains its bodies", () => {
  const hub = { body: [[23, "Octane (hub)"]], decal: [[1924, "Stripes", 23], [9001, "Hexed", 23]], wheels: [[376, "Cristiano"]] };
  const m = items.merge(hub, items.index(ITEMS));
  assert.deepEqual(m.lists.body, [[23, "Octane (hub)"], [4284, "Fennec"]]);
  assert.deepEqual(m.lists.decal, [[1924, "Stripes", 23], [9001, "Hexed", 23, [23, 4284]], [9002, "Gradient", 0]]);
  assert.equal(m.added, 4); // Fennec, Gradient, the bad-thumb boost, Matte
  assert.deepEqual(hub.body, [[23, "Octane (hub)"]], "the hub's own lists are not changed");
  const find = items.finder(m.lists);
  assert.deepEqual(find("body", 4284), [4284, "Fennec"]);
  assert.equal(find("body", 1), null);
});

test("bm items: the picture packages to make, bodies first, each once", () => {
  const pk = items.thumbPackages(items.index(ITEMS));
  assert.equal(pk[0], "Body_Octane_T_SF");
  assert.ok(pk.includes("Wheel_Cristiano_T_SF"));
  assert.ok(!pk.includes("../../evil"));
  assert.equal(new Set(pk).size, pk.length);
});

test("decals made for several bodies fit each of them (game's list)", () => {
  const idx = items.index(ITEMS);
  const m = items.merge({}, idx).lists;
  const find = items.finder(m);
  const cat = { has: (list, id) => find(list, id) };
  assert.equal(model.decalFits(cat, 9001, 4284), true);
  assert.equal(model.decalFits(cat, 9001, 23), true);
  assert.equal(model.decalSure(cat, 9001, 9999), false);
  assert.equal(model.decalSure(cat, 9002, 9999), true, "made for every car");
  assert.equal(model.decalSure(cat, 1924, 4284), false);
});

// ------------------------------------------------------------------ exact pictures

test("thumbs: an exact package from the game's list beats a name guess", () => {
  const idx = thumbs.indexFiles(["Wheel_Cristiano_T_SF.upk", "WHEEL_Crypt_T_SF.upk", "Body_Octane_T_SF.upk", "Wheel_Cristiano_SF.upk"]);
  assert.equal(thumbs.exactFile(idx, "Wheel_Cristiano_T_SF"), "Wheel_Cristiano_T_SF.upk");
  assert.equal(thumbs.exactFile(idx, "wheel_crypt_t_sf"), "WHEEL_Crypt_T_SF.upk");
  assert.equal(thumbs.exactFile(idx, "Wheel_Cristiano_T_SF.upk"), "Wheel_Cristiano_T_SF.upk");
  assert.equal(thumbs.exactFile(idx, "Wheel_Missing_T_SF"), null);
  // what BakkesMod really reports: the package without the cooked file's "_SF"
  assert.equal(thumbs.exactFile(idx, "Wheel_Cristiano_T"), "Wheel_Cristiano_T_SF.upk");
  assert.equal(thumbs.exactFile(idx, "WHEEL_Crypt_T"), "WHEEL_Crypt_T_SF.upk");
  assert.equal(thumbs.exactFile(idx, ""), null);
  assert.equal(thumbs.exactFile(null, "Wheel_Cristiano_T_SF"), null);
});

// ------------------------------------------------------------------ installing into BakkesMod

function fakeBakkes() {
  const bm = tmp("bm");
  fs.mkdirSync(path.join(bm, "plugins"), { recursive: true });
  fs.mkdirSync(path.join(bm, "cfg"), { recursive: true });
  fs.writeFileSync(path.join(bm, "cfg", "plugins.cfg"), "plugin load rlcareermode\r\nplugin load bakkesmod");
  const src = tmp("src");
  const dll = path.join(src, install.DLL);
  fs.writeFileSync(dll, "dll v1");
  return { bm, dll };
}

test("bm install: only while Rocket League is closed", () => {
  const { bm, dll } = fakeBakkes();
  assert.equal(install.install({ bmDir: bm, dll, running: true }).ok, false);
  assert.equal(install.install({ bmDir: bm, dll, running: null }).ok, false);
  assert.equal(install.uninstall({ bmDir: bm, running: true }).ok, false);
  assert.ok(!fs.existsSync(path.join(bm, "plugins", install.DLL)));
});

test("bm install: copies the DLL, adds the load line once, keeps the others", () => {
  const { bm, dll } = fakeBakkes();
  const r = install.install({ bmDir: bm, dll, running: false });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.actions.length, 2);
  assert.equal(fs.readFileSync(path.join(bm, "plugins", install.DLL), "utf8"), "dll v1");
  const cfg = fs.readFileSync(path.join(bm, "cfg", "plugins.cfg"), "utf8");
  assert.equal(cfg, "plugin load rlcareermode\r\nplugin load bakkesmod\r\nplugin load rlcareercore\r\n");
  assert.deepEqual(install.state({ bmDir: bm, dll }), { bm: true, dll: true, line: true, same: true });
  // again: nothing to do
  const again = install.install({ bmDir: bm, dll, running: false });
  assert.equal(again.changed, false);
  assert.equal(fs.readFileSync(path.join(bm, "cfg", "plugins.cfg"), "utf8"), cfg);
  // a new build is copied over the old one
  fs.writeFileSync(dll, "dll v2");
  assert.equal(install.state({ bmDir: bm, dll }).same, false);
  const upd = install.install({ bmDir: bm, dll, running: false });
  assert.equal(upd.actions.length, 1);
  assert.match(upd.actions[0], /^updated /);
  assert.equal(fs.readFileSync(path.join(bm, "plugins", install.DLL), "utf8"), "dll v2");
});

test("bm install: uninstall takes out exactly what install put in", () => {
  const { bm, dll } = fakeBakkes();
  const before = fs.readFileSync(path.join(bm, "cfg", "plugins.cfg"), "utf8");
  install.install({ bmDir: bm, dll, running: false });
  fs.mkdirSync(path.join(bm, "data", "rlcareercore", "thumbs"), { recursive: true });
  fs.writeFileSync(path.join(bm, "data", "rlcareercore", "thumbs", "x.png"), "png");
  const r = install.uninstall({ bmDir: bm, running: false });
  assert.equal(r.ok, true);
  assert.equal(r.actions.length, 3);
  assert.ok(!fs.existsSync(path.join(bm, "plugins", install.DLL)));
  assert.ok(!fs.existsSync(path.join(bm, "data", "rlcareercore", "thumbs")));
  assert.equal(fs.readFileSync(path.join(bm, "cfg", "plugins.cfg"), "utf8"), before + "\r\n");
  assert.deepEqual(install.state({ bmDir: bm, dll }), { bm: true, dll: false, line: false, same: false });
  assert.equal(install.uninstall({ bmDir: bm, running: false }).changed, false);
});

test("bm install: no BakkesMod or no DLL is said, not thrown", () => {
  const { dll } = fakeBakkes();
  const none = path.join(tmp("none"), "missing");
  assert.match(install.install({ bmDir: none, dll, running: false }).why, /BakkesMod/);
  const { bm } = fakeBakkes();
  assert.match(install.install({ bmDir: bm, dll: path.join(bm, "nope.dll"), running: false }).why, /missing/);
  // no plugins.cfg yet: it is made
  fs.rmSync(path.join(bm, "cfg"), { recursive: true });
  assert.equal(install.install({ bmDir: bm, dll, running: false }).ok, true);
  assert.equal(fs.readFileSync(path.join(bm, "cfg", "plugins.cfg"), "utf8"), "plugin load rlcareercore\n");
});

// ------------------------------------------------------------------ the main side, with a stand-in game and BakkesMod

const { SaveStore } = require("../core/kernel/storage");

/** what the plugin of the last hub warned about */
const warned = [];
function hubWithBakkes(settings = {}, services = null, hooks = null) {
  const bm = tmp("hub-bm");
  fs.mkdirSync(path.join(bm, "plugins"), { recursive: true });
  const LISTS = { body: [[23, "Octane"]], decal: [], wheels: [[376, "Cristiano"]], boost: [[32, "Standard"]], antenna: [], topper: [], finish: [[270, "Glossy"]], engine: [], trail: [], goal: [], anthem: [] };
  const itemIn = (list, id) => (LISTS[list] || []).find((x) => x[0] === Number(id)) || null;
  const lk = { SLOTS: model.FALLBACK_SLOTS, PAINTS: ["None", "Crimson"], items: () => LISTS, itemIn, encode: (x) => "CODE:" + JSON.stringify(x), decode: () => null };
  const handlers = {};
  const actions = {};
  const pushed = [];
  const globalData = {};
  const state = { mode: "player", teams: [{ id: 10, name: "Club" }], players: [], userTeamId: 10 };
  const vars = { locker: lk, LOCKER_READY: false, bmDir: () => bm, saveId: "save-1", saveName: "Karriere 1", isProcessRunning: async () => false, drivenBody: () => 23, ownItemModCode: () => "", bmDataFile: (n) => path.join(bm, "data", "rlcareermode", n) };
  let store = null;
  const ctx = {
    log: { info() {}, warn: (...a) => warned.push(a.join(" ")), error() {}, debug() {} },
    hooks: hooks || { has: () => false, after() {}, around() {} },
    events: { on: (name, fn) => (handlers[name] = handlers[name] || []).push(fn), emit: (name, payload) => (handlers[name] || []).forEach((fn) => fn(payload)) },
    settings: { get: (k) => settings[k], set() {}, onChange() {} },
    store: { define: (schema) => (store = new SaveStore("car-presets", schema)), has: (s) => store.has(s) },
    data: { get: () => globalData, save() {} },
    actions: { register: (name, fn) => (actions[name] = fn) },
    ui: { push: (ch, m) => pushed.push([ch, m]) },
    game: { state: () => state, get: (_s, name) => vars[name], save() {}, language: () => "de" },
  };
  if (services) ctx.services = services;
  const inst = require("../core/plugins/car-presets/main.js")(ctx);
  return { bm, p: link.paths(bm), actions, handlers, pushed, globalData, vars, inst, state, ctx };
}

test("bm main: the preset of a career match also goes to our own plugin, as the same code the locker gets", () => {
  // BakkesMod's item mod (the base game's locker) no longer swaps the car's body: our plugin puts the code on too
  const after = {};
  const g = hubWithBakkes({}, null, { has: (id) => id === "main:exportLocker", after: (id, fn) => (after[id] = fn), around() {} });
  try {
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll");
    g.actions.save({ active: 0, presets: [{ name: "Fennec", items: { body: { id: 23 }, wheels: { id: 376, paint: 1 } } }] });
    const looks = () =>
      fs
        .readdirSync(g.p.inbox)
        .map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8")))
        .filter((c) => c.cmd === "match-look");
    after["main:exportLocker"](undefined, [{ id: 7, homeId: 10 }]);
    const sent = looks();
    assert.equal(sent.length, 1);
    assert.match(sent[0].code, /^CODE:/);
    assert.equal(fs.readFileSync(g.vars.bmDataFile("locker.txt"), "utf8").trim(), sent[0].code, "the same code as the locker's");
    // watching a match: no preset, and the plugin is told so (a code from before must not stay)
    after["main:exportLocker"](undefined, [{ id: 8, spectating: true }]);
    assert.equal(looks().pop().code, "");
    assert.ok(link.COMMANDS.includes("match-look") && link.COMMANDS.includes("game-thumbs"));
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: the preset goes out again when Rocket League restarts for the match, and to a match together", () => {
  const after = {};
  const provided = {};
  const services = { provide: (name, x) => (provided[name] = x), has: () => false, get: () => null };
  const timers = [];
  const realSet = global.setInterval;
  // @ts-ignore: the plugin's own timers, run by hand
  global.setInterval = (fn, ms) => (timers.push([fn, ms]), { unref() {} });
  let g;
  try {
    g = hubWithBakkes({}, services, { has: (id) => id === "main:exportLocker", after: (id, fn) => (after[id] = fn), around() {} });
  } finally {
    global.setInterval = realSet;
  }
  try {
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll");
    g.actions.save({ active: 0, presets: [{ name: "Fennec", items: { body: { id: 23 }, wheels: { id: 376, paint: 1 } } }] });
    const alive = (pid) => link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "freeplay", pid });
    const looks = () =>
      fs
        .readdirSync(g.p.inbox)
        .map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8")))
        .filter((c) => c.cmd === "match-look");
    const seconds = () => timers.filter(([, ms]) => ms === 1000).forEach(([fn]) => fn());
    g.state.pendingMatch = 7;
    alive(100);
    after["main:exportLocker"](undefined, [{ id: 7, homeId: 10 }]);
    seconds();
    assert.equal(looks().length, 1, "the same game: once");
    alive(200);
    seconds();
    assert.equal(looks().length, 2, "another game process for the same match: again");
    assert.equal(looks()[1].code, looks()[0].code);
    // a match with friends never passes exportLocker: co-op asks for the look itself, with or without a fixture
    provided["bm-plugin"].wearPreset({ id: 7, homeId: 10 });
    provided["bm-plugin"].wearPreset();
    assert.deepEqual(looks().slice(2).map((c) => c.code), [looks()[0].code, looks()[0].code]);
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: the active preset goes to the plugin for free play, whenever the plugin has another one", () => {
  const timers = [];
  const realSet = global.setInterval;
  const realNow = Date.now;
  let skip = 0;
  // @ts-ignore: the plugin's own timers, run by hand
  global.setInterval = (fn, ms) => (timers.push([fn, ms]), { unref() {} });
  const settings = {};
  let g;
  try {
    g = hubWithBakkes(settings);
  } finally {
    global.setInterval = realSet;
  }
  try {
    Date.now = () => realNow() + skip;
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll");
    const looks = () =>
      fs
        .readdirSync(g.p.inbox)
        .map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8")))
        .filter((c) => c.cmd === "free-look")
        .map((c) => c.code);
    const second = (more) => {
      skip += 1000;
      link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "freeplay", pid: 1, look: "", ...more });
      timers.filter(([, ms]) => ms === 1000).forEach(([fn]) => fn());
    };
    const presets = [{ name: "Empty", items: {} }, { name: "Mine", items: { body: { id: 23 }, wheels: { id: 376, paint: 1 } } }];
    fs.mkdirSync(g.p.inbox, { recursive: true });
    g.actions.save({ active: 0, presets });
    second();
    assert.deepEqual(looks(), [], "nothing in the preset: the own car stays, as the plugin has it");
    g.actions.save({ active: 1, presets });
    second({ look: undefined });
    assert.deepEqual(looks(), [], "an older plugin is left alone");
    second({ where: "offline-match" });
    assert.deepEqual(looks(), [], "a match has a look of its own");
    second();
    assert.equal(looks().length, 1);
    const code = looks()[0];
    assert.match(code, /^CODE:.*376/);
    second({ look: code });
    assert.equal(looks().length, 1, "the plugin has it: once is enough");
    second();
    assert.equal(looks().length, 2, "a reloaded plugin has forgotten it: again");
    settings.wearFree = false;
    second({ look: code });
    assert.equal(looks()[2], "", "switched off: the own car");
    settings.wearFree = true;
    settings.wear = false;
    second({ look: code });
    assert.equal(looks()[3], "", "no preset in this career: none in free play either");
  } finally {
    Date.now = realNow;
    g.inst.deactivate();
  }
});

test("bm main: live and edit need the plugin running; commands carry the look", () => {
  const g = hubWithBakkes();
  try {
    assert.deepEqual(g.actions.live({ preset: { name: "x", items: {} } }), { ok: false, why: "rl" });
    // the plugin runs (fresh status)
    link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "freeplay" });
    const r = g.actions.live({ preset: { name: "x", items: { wheels: { id: 376, paint: 1 }, boost: { id: 99999 } } }, team: "orange" });
    assert.equal(r.ok, true);
    // a newer look replaces one not read yet
    g.actions.live({ preset: { name: "y", items: { body: { id: 23 } } } });
    const cmds = fs.readdirSync(g.p.inbox).map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8")));
    assert.equal(cmds.length, 1);
    assert.equal(cmds[0].cmd, "preview");
    assert.equal(cmds[0].preset.name, "y");
    assert.equal(cmds[0].team, "blue");
    g.actions.save({ active: 0, presets: [{ name: "Mein Auto", items: { wheels: { id: 376, paint: 1 } } }] });
    assert.equal(g.actions.editInGame({ index: 0 }).ok, true);
    const edit = fs.readdirSync(g.p.inbox).map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8"))).find((c) => c.cmd === "edit");
    assert.equal(edit.career, "save-1");
    assert.equal(edit.presets[0].name, "Mein Auto");
    // online: refused here already
    link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "online" });
    assert.deepEqual(g.actions.editInGame({}), { ok: false, why: "online" });
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: a bot team giving up in the game goes on the event bus as bm:forfeit", async () => {
  const g = hubWithBakkes();
  try {
    const got = [];
    g.handlers["bm:forfeit"] = [(p) => got.push(p)];
    assert.equal(link.command("forfeit-profile", { match: 7, teams: {} }).cmd, "forfeit-profile");
    // the ranked plugin's other match command: the first kickoff waits for the user
    assert.deepEqual(link.command("hold-kickoff", { match: 7, on: true, release: "focus+input", timeout: 300 }, 5), { v: 1, kind: "rlcareercore-command", at: 5, cmd: "hold-kickoff", match: 7, on: true, release: "focus+input", timeout: 300 });
    fs.mkdirSync(g.p.outbox, { recursive: true });
    const file = path.join(g.p.outbox, link.queueName(Date.now(), 1));
    fs.writeFileSync(file, JSON.stringify({ v: 1, kind: "rlcareercore-event", at: 1, event: "forfeit", ev: "forfeit", match: 7, team: "orange", score: [4, 1], elapsed: 212 }));
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.deepEqual(got, [{ match: 7, team: "orange", score: [4, 1], elapsed: 212 }]);
    assert.deepEqual(fs.readdirSync(g.p.outbox), []);
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: the controls setting for career matches goes to the plugin as match-binds, again after a restart", async () => {
  const g = hubWithBakkes({ matchBinds: "own", bindTacticUp: "XboxTypeS_LeftThumbStick", bindKickoffRight: "" });
  try {
    const cmds = () => (fs.existsSync(g.p.inbox) ? fs.readdirSync(g.p.inbox).map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8"))) : []).filter((c) => c.cmd === "match-binds");
    // not running: nothing sent
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.deepEqual(cmds(), []);
    link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "menu", pid: 11 });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    let got = cmds();
    assert.equal(got.length, 1);
    assert.equal(got[0].mode, "own");
    assert.deepEqual(got[0].keys, { tacticUp: "XboxTypeS_LeftThumbStick", tacticDown: "Six", kickoffLeft: "Seven", kickoffRight: "" });
    // the same plugin: not again; Rocket League restarted (another pid): again
    link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "menu", pid: 11 });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(cmds().length, 1);
    link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "menu", pid: 12 });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(cmds().length, 2);
  } finally {
    g.inst.deactivate();
  }
});

test("bm notices: the spot of the match notices is one of eight, anything else is top centre", () => {
  const notices = require("../core/plugins/car-presets/notices");
  assert.deepEqual(notices.POSITIONS, ["top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right"]);
  assert.equal(notices.DEFAULT, "top-center");
  for (const p of notices.POSITIONS) assert.deepEqual(notices.config((k) => (k === "noticePosition" ? p : undefined)), { position: p });
  for (const bad of [undefined, null, "", "center", "middle-center", "Top-Left", " top-left", 3, true, {}, ["top-left"]]) {
    assert.deepEqual(notices.config(() => bad), { position: "top-center" }, String(bad));
  }
  assert.deepEqual(notices.config(), { position: "top-center" });
  // the hub's setting: a select with the same eight spots, top centre by default, in German and English
  const manifest = require("../core/plugins/car-presets/plugin.json");
  const s = manifest.settings.find((x) => x.key === notices.SETTING);
  assert.ok(s);
  assert.equal(s.type, "select");
  assert.equal(s.default, notices.DEFAULT);
  assert.equal(s.section, "car-presets.rl");
  assert.deepEqual(s.options.map((o) => o.value), notices.POSITIONS);
  for (const o of s.options) assert.ok(o.label.de && o.label.en, o.value);
  assert.ok(s.label.de && s.label.en && s.description.de && s.description.en);
  assert.ok(!JSON.stringify(s).includes("ß"));
  // the command the plugin reads
  assert.deepEqual(link.command("notices", { position: "top-left" }, 5), { v: 1, kind: "rlcareercore-command", at: 5, cmd: "notices", position: "top-left" });
});

test("bm main: the notices setting goes to the plugin as notices (an unknown spot as top centre), again after a restart", async () => {
  const sent = (h) => (fs.existsSync(h.p.inbox) ? fs.readdirSync(h.p.inbox).map((n) => JSON.parse(fs.readFileSync(path.join(h.p.inbox, n), "utf8"))) : []).filter((c) => c.cmd === "notices");
  const alive = (h, extra) => link.writeJsonAtomic(h.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "menu", pid: 11, ...extra });
  const g = hubWithBakkes({ noticePosition: "bottom-left" });
  const odd = hubWithBakkes({ noticePosition: "middle-center" });
  const none = hubWithBakkes();
  try {
    // not running: nothing sent
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.deepEqual(sent(g), []);
    for (const h of [g, odd, none]) alive(h);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.deepEqual(sent(g).map((c) => c.position), ["bottom-left"]);
    assert.equal(sent(g)[0].v, link.PROTOCOL);
    assert.deepEqual(sent(odd).map((c) => c.position), ["top-center"]);
    assert.deepEqual(sent(none).map((c) => c.position), ["top-center"]);
    // the plugin shows it there now: not again; Rocket League restarted (another pid): again
    alive(g, { notices: "bottom-left" });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(sent(g).length, 1);
    alive(g, { notices: "top-center", pid: 12 });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.deepEqual(sent(g).map((c) => c.position), ["bottom-left", "bottom-left"]);
  } finally {
    for (const h of [g, odd, none]) h.inst.deactivate();
  }
});

test("bm main: the held first kickoff going on reaches the event bus as bm:kickoff-released", async () => {
  const g = hubWithBakkes();
  try {
    const got = [];
    g.handlers["bm:kickoff-released"] = [(p) => got.push(p)];
    fs.mkdirSync(g.p.outbox, { recursive: true });
    const file = path.join(g.p.outbox, link.queueName(Date.now(), 2));
    fs.writeFileSync(file, JSON.stringify({ v: 1, kind: "rlcareercore-event", at: 1, event: "kickoff-released", ev: "kickoff-released", match: 9, how: "timeout", held: 300 }));
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.deepEqual(got, [{ match: 9, how: "timeout" }]);
    assert.deepEqual(fs.readdirSync(g.p.outbox), []);
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: a moment of the match (the commentator's feed) reaches the event bus as bm:match-event", async () => {
  const g = hubWithBakkes();
  try {
    const got = [];
    g.handlers["bm:match-event"] = [(p) => got.push(p)];
    fs.mkdirSync(g.p.outbox, { recursive: true });
    fs.writeFileSync(path.join(g.p.outbox, link.queueName(Date.now(), 3)), JSON.stringify({ v: 1, kind: "rlcareercore-event", at: 1, event: "match-event", type: "goal", my: true, player: "ikwy", left: 74 }));
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.equal(got.length, 1);
    assert.equal(got[0].type, "goal");
    assert.equal(got[0].player, "ikwy");
    assert.ok(link.COMMANDS.includes("caster"), "the core may send the caster command");
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: a preset saved in the game comes into its career, another career's waits", async () => {
  const g = hubWithBakkes();
  // presets.json is only written once the plugin is in BakkesMod
  fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll");
  try {
    g.actions.save({ active: 0, presets: [{ name: "A", items: {} }] });
    fs.mkdirSync(g.p.outbox, { recursive: true });
    const ev = (n, extra) => fs.writeFileSync(path.join(g.p.outbox, link.queueName(Date.now(), n)), JSON.stringify({ v: 1, kind: "rlcareercore-event", at: 1, ...extra }));
    ev(1, { event: "saved", career: "save-1", index: -1, preset: { name: "Aus RL", items: { wheels: { id: 376, paint: 1 } } } });
    ev(2, { event: "saved", career: "save-2", index: 0, preset: { name: "Fremd", items: {} } });
    // the events are read every 800 ms
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const v = g.actions.state();
    assert.deepEqual(v.data.presets.map((p) => p.name), ["A", "Aus RL"]);
    assert.deepEqual(v.data.presets[1].items.wheels, { id: 376, paint: 1 });
    assert.equal(g.globalData.bmPending.length, 1);
    assert.equal(g.globalData.bmPending[0].preset.name, "Fremd");
    assert.ok(g.pushed.some(([ch, m]) => ch === "bm" && m.kind === "saved" && m.index === 1));
    assert.deepEqual(fs.readdirSync(g.p.outbox), []);
    // the presets were published for the game
    const pj = JSON.parse(fs.readFileSync(g.p.presets, "utf8"));
    assert.equal(pj.career, "save-1");
    assert.equal(pj.careerName, "Karriere 1");
    assert.equal(pj.presets.length, 2);
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: the scoreboard of the match being started goes again when Rocket League restarted before it", async () => {
  const g = hubWithBakkes({ scoreboard: "minimal" });
  try {
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll"); // its real name: Linux file names are case-sensitive
    g.state.teams.push({ id: 20, name: "Other" });
    g.state.fixtures = [{ id: 7, homeId: 10, awayId: 20, bestOf: 1, games: [] }];
    g.state.pendingMatch = 7;
    const boards = () => (fs.existsSync(g.p.inbox) ? fs.readdirSync(g.p.inbox).map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8"))) : []).filter((c) => c.cmd === "board");
    const take = () => fs.existsSync(g.p.inbox) && fs.readdirSync(g.p.inbox).forEach((n) => fs.rmSync(path.join(g.p.inbox, n)));
    const alive = (pid) => link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "menu", pid });
    alive(11);
    g.handlers["game:match-starting"].forEach((fn) => fn({ state: g.state, args: [7] }));
    assert.equal(boards().length, 1);
    assert.equal(boards()[0].match, 7);
    take(); // the running game read it
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(boards().length, 0, "the same game: not again");
    alive(12); // the hub restarted Rocket League for the match
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(boards().length, 1, "the new game gets it again");
    assert.equal(boards()[0].match, 7);
    take();
    g.state.pendingMatch = null; // the match is over: forgotten
    alive(13);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(boards().length, 0);
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: the titles of the match being started go again when Rocket League restarted before it", async () => {
  const provided = {};
  const g = hubWithBakkes({}, { provide: (n, s) => (provided[n] = s), has: () => false, get: () => null });
  try {
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll");
    g.state.pendingMatch = 7;
    const titles = () => (fs.existsSync(g.p.inbox) ? fs.readdirSync(g.p.inbox).map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8"))) : []).filter((c) => c.cmd === "title-fx");
    const take = () => fs.readdirSync(g.p.inbox).forEach((n) => fs.rmSync(path.join(g.p.inbox, n)));
    const alive = (pid) => link.writeJsonAtomic(g.p.status, { v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where: "menu", pid });
    const list = [{ key: "cheese", text: "RLCS 2026 WORLD CHAMPIONSHIP CONTENDER", fx: "hold", color: "#AEF7FF", glow: "" }];
    alive(11);
    assert.equal(provided["bm-plugin"].send("title-fx", { match: 7, on: true, list }), true);
    assert.equal(titles().length, 1);
    take(); // the game that is about to be closed read it
    alive(12); // the hub restarted Rocket League for the match
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(titles().length, 1, "the new game gets them again");
    assert.deepEqual(titles()[0].list, list);
    take();
    // outside a match (a title picked in the menu): once
    g.state.pendingMatch = null;
    provided["bm-plugin"].send("title-fx", { on: true, list });
    take();
    alive(13);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(titles().length, 0);
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: a ranked match together (no fixture, no playMatch) still gets our ranked board, shared with the friends", () => {
  const provided = {};
  const g = hubWithBakkes({}, { provide: (n, s) => (provided[n] = s), has: () => false, get: () => null });
  try {
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll");
    const bm = provided["bm-plugin"];
    assert.equal(typeof bm.sendRankedBoard, "function");
    const rank = { i: 15, div: 2, de: "Champion I · Div III", en: "Champion I · Div III", icon: "champion-1" };
    const opp = { i: 14, div: 0, de: "Diamond III", en: "Diamond III", icon: "diamond-3" };
    assert.equal(bm.sendRankedBoard({ mode: 2, rank, opp, clans: { blue: { name: "Good Game", tag: "GG" }, orange: null } }), true);
    const boards = fs.readdirSync(g.p.inbox).map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8"))).filter((c) => c.cmd === "board");
    assert.equal(boards.length, 1);
    const b = boards[0];
    assert.notEqual(b.design, "off");
    assert.equal(b.event, "Ranked 2v2");
    assert.equal(b.round, "Champion I · Div III");
    assert.equal(b.blue.name, "Good Game", "a clan side keeps its clan name");
    assert.equal(b.blue.tag, "GG");
    assert.equal(b.orange.name, "Orange");
    assert.equal(b.rankIcon, undefined);
    // the coop plugin's hostBoard hands this on: the same match, fresh
    const sh = bm.sharedBoard();
    assert.ok(sh && sh.profile, "shared with the friends");
    assert.equal(sh.profile.event, "Ranked 2v2");
    assert.equal(sh.profile.blue.name, "Good Game");
    assert.ok(Date.now() - sh.at < 5000);
    // no fixture of the game was left behind
    assert.equal(g.state.fixtures, undefined);
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: RL Career+'s own scoreboard goes off when ours is sent, the rest of its file stays", () => {
  const provided = {};
  const g = hubWithBakkes({}, { provide: (n, s) => (provided[n] = s), has: () => false, get: () => null });
  try {
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll");
    const dir = path.join(g.bm, "data", "rlcareermode", "cp_broadcast");
    const file = path.join(dir, "meta.json");
    const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
    // not installed: nothing is made
    assert.equal(provided["bm-plugin"].sendRankedBoard({ mode: 2 }), true);
    assert.equal(fs.existsSync(dir), false);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ enabled: true, postGameEnabled: true, ver: 1, header: "RLCS" }));
    assert.equal(provided["bm-plugin"].sendRankedBoard({ mode: 2 }), true);
    assert.equal(read().enabled, false);
    assert.equal(read().postGameEnabled, false);
    assert.equal(read().header, "RLCS");
    assert.ok(read().ver > 1, "its plugin sees a new version");
    // the player name it left behind (its plugin renames the player to it) goes too, also with its scoreboard off
    const nameFile = path.join(g.bm, "data", "rlcareermode", "career_name.txt");
    assert.equal(fs.existsSync(nameFile), false, "never made by us");
    fs.writeFileSync(nameFile, "Old Name\n");
    assert.equal(provided["bm-plugin"].sendRankedBoard({ mode: 2 }), true);
    assert.equal(fs.readFileSync(nameFile, "utf8").trim(), "");
    // a broken file never stops our board
    fs.writeFileSync(file, "{");
    assert.equal(provided["bm-plugin"].sendRankedBoard({ mode: 2 }), true);
    assert.equal(fs.readFileSync(file, "utf8"), "{");
  } finally {
    g.inst.deactivate();
  }
});

test("bm main: the menu in Rocket League names the match: a showmatch is not Kick Off, a Kick Off match still is", () => {
  const g = hubWithBakkes();
  try {
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll"); // its real name: Linux file names are case-sensitive
    g.state.teams.push({ id: 20, name: "Other" });
    g.state.players = [{ id: 1, name: "Me", teamId: 10 }, { id: 9, name: "Zed", teamId: 20 }];
    g.state.userPlayerId = 1;
    g.state.fixtures = [
      { id: 7, kickoff: true, teamSize: 1, homeId: 10, awayId: 20, bestOf: 3, games: [], lineups: { 10: [1], 20: [9] }, rlcShow: { cid: 1, pid: 9, uid: 1, level: null, done: false } },
      { id: 8, kickoff: true, stage: "kickoff", homeId: 10, awayId: 20, bestOf: 1, games: [] },
    ];
    const menus = () => (fs.existsSync(g.p.inbox) ? fs.readdirSync(g.p.inbox).map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8"))) : []).filter((c) => c.cmd === "game-menu");
    g.handlers["game:match-starting"].forEach((fn) => fn({ state: g.state, args: [7] }));
    const show = menus().find((m) => m.match === 7);
    assert.ok(show, "a menu for the showmatch");
    assert.deepEqual([show.title, show.matchKind], ["Showmatch 1v1", "showmatch"]);
    g.handlers["game:match-starting"].forEach((fn) => fn({ state: g.state, args: [8] }));
    const ko = menus().find((m) => m.match === 8);
    assert.deepEqual([ko.title, ko.matchKind], ["Kick Off", "kickoff"]);
  } finally {
    g.inst.deactivate();
  }
});

test("clan: BakkesMod gets both Ranked sides and restores the official fixture",()=>{
  const g=hubWithBakkes();
  try {
    fs.writeFileSync(path.join(g.bm,"plugins","rlcareercore.dll"),"dll");
    g.state.userPlayerId=1;
    g.state.teams.push({id:20,name:"Other"});
    g.state.players=[{id:1,name:"Me"},{id:2,name:"Mate"},{id:3,name:"Pro"}];
    g.state.fixtures=[{id:7,homeId:10,awayId:20,teamSize:2,rlcRanked:{timeline:"a".repeat(32)}},{id:8,homeId:10,awayId:20}];
    Object.assign(g.vars,{sideLineup:()=>[1,2],userSideId:()=>10,teamById:()=>g.state.teams[1],lineupFor:()=>[3],playerById:(s,id)=>s.players[id-1]});
    const ranked={quickChat:token=>({token,teams:[true,false,false,false]}),clanBoard:(_,id)=>id===7?{blue:{name:"Good Game",tag:"GG",gameNames:["[GG] Me","[GG] Mate"]},orange:{name:"Overtime",tag:"OT",gameNames:["[OT] Pro"]},clanScored:true,clanChat:false,clanNames:[{name:"Me",tagged:"[GG] Me"}]}:null};
    g.ctx.services={has:id=>id==="ranked",get:()=>ranked};
    for (const id of [7,8]) g.ctx.events.emit("game:match-starting",{state:g.state,args:[id]});
    const commands=fs.readdirSync(g.p.inbox).map(n=>JSON.parse(fs.readFileSync(path.join(g.p.inbox,n),"utf8")));
    const get=(id,cmd)=>commands.find(c=>c.match===id && c.cmd===cmd);
    assert.equal(get(7,"game-menu").quick.token,"a".repeat(32));
    assert.equal(get(8,"game-menu").quick,undefined);
    assert.equal(get(7,"game-menu").playerName,"[GG] Me");
    assert.equal(get(7,"game-menu").clanScored,true);
    assert.equal(get(7,"game-menu").clanChat,false);
    assert.deepEqual(get(7,"game-menu").clanNames,[{name:"Me",tagged:"[GG] Me"}]);
    assert.equal(get(8,"game-menu").clanNames,undefined);
    assert.equal(get(7,"team-names").blue,"Good Game");
    assert.equal(get(7,"team-names").orange,"Overtime");
    assert.deepEqual(get(7,"bot-names").mine,["[GG] Mate"]);
    assert.deepEqual(get(7,"bot-names").theirs,["[OT] Pro"]);
    assert.equal(get(8,"game-menu").playerName,"Me");
    assert.equal(get(8,"team-names").blue,"Club");
    assert.deepEqual(get(8,"bot-names").theirs,["Pro"]);
  } finally { g.inst.deactivate(); }
});

test("bm main: everybody's MMR goes to the Tab scoreboard, and a club's match takes it off again", () => {
  const provided = {};
  const g = hubWithBakkes({}, { provide: (n, s) => (provided[n] = s), has: () => false, get: () => null });
  try {
    fs.writeFileSync(path.join(g.bm, "plugins", install.DLL), "dll");
    g.state.userPlayerId = 1;
    g.state.players = [{ id: 1, name: "Me" }];
    g.state.fixtures = [{ id: 7, homeId: 10, awayId: 20, teamSize: 1, rlcRanked: {} }, { id: 8, homeId: 10, awayId: 20, teamSize: 3, rlcSixMans: {} }, { id: 9, homeId: 10, awayId: 20 }];
    const svc = {
      ranked: { boardPeople: () => [{ name: "[GG] Me", show: "[GG] Me", mmr: 1650.4, i: 19 }, { name: "Pro", show: "[OT] Pro", mmr: 2103, i: 21 }] },
      "road-to-pro": { boardPeople: () => [{ name: "zen", show: "[VIT] zen", mmr: 2650, i: 21 }] },
    };
    g.ctx.services = { has: (id) => id in svc, get: (id) => svc[id] };
    for (const id of [7, 8, 9]) g.ctx.events.emit("game:match-starting", { state: g.state, args: [id] });
    const sent = () => fs.readdirSync(g.p.inbox).sort().map((n) => JSON.parse(fs.readFileSync(path.join(g.p.inbox, n), "utf8"))).filter((c) => c.cmd === "board-names");
    assert.deepEqual(sent().map((c) => [c.match, c.list.map((x) => x.shown)]), [[7, ["[1650] [GG] Me", "[2103] [OT] Pro"]], [8, ["[2650] [VIT] zen"]], [9, []]]);
    assert.deepEqual(sent()[0].list[0], { name: "[GG] Me", shown: "[1650] [GG] Me" });
    // a ranked match together: here, and for the friends with the board
    provided["bm-plugin"].sendRankedBoard({ mode: 2, people: svc.ranked.boardPeople() });
    assert.equal(sent().at(-1).list.length, 2);
    assert.equal(provided["bm-plugin"].sharedBoard().people[1].mmr, 2103);
    // a friend's PC: the host's people in this one's own style
    provided["bm-plugin"].showHostBoard({ people: [{ name: "Host", show: "Host", mmr: 900, i: 9 }] });
    assert.deepEqual(sent().at(-1).list.map((x) => x.shown), ["[900] Host"]);
  } finally {
    g.inst.deactivate();
  }
});

test("bm install: hot swap while Rocket League runs: unload, new DLL in, load again; a locked file keeps the old one loaded", async () => {
  const bm = tmp("hot");
  fs.mkdirSync(path.join(bm, "plugins"), { recursive: true });
  fs.mkdirSync(path.join(bm, "cfg"), { recursive: true });
  fs.writeFileSync(path.join(bm, "cfg", "plugins.cfg"), "plugin load rlcareercore\n");
  fs.writeFileSync(path.join(bm, "plugins", install.DLL), "old");
  const src = path.join(tmp("hotsrc"), install.DLL);
  fs.writeFileSync(src, "new");
  const sent = [];
  const sleep = async () => {};
  let r = await install.hotSwap({ bmDir: bm, dll: src, send: async (c) => sent.push(c[1]), sleep });
  assert.equal(r.ok, true);
  assert.deepEqual(sent, ["plugin unload rlcareercore", "plugin load rlcareercore"]);
  assert.equal(fs.readFileSync(path.join(bm, "plugins", install.DLL), "utf8"), "new");
  // the same DLL: nothing to do, nothing sent
  sent.length = 0;
  r = await install.hotSwap({ bmDir: bm, dll: src, send: async (c) => sent.push(c[1]), sleep });
  assert.equal(r.changed, false);
  assert.deepEqual(sent, []);
  // no console reached (BakkesMod not in the game): the file is free, it is copied, BakkesMod loads it later
  fs.writeFileSync(src, "newer");
  r = await install.hotSwap({ bmDir: bm, dll: src, send: async () => { throw new Error("ECONNREFUSED"); }, sleep });
  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(path.join(bm, "plugins", install.DLL), "utf8"), "newer");
  // the file stays locked (the copy fails every time): the old one is loaded again, not ok
  fs.writeFileSync(src, "newest");
  sent.length = 0;
  const copy = fs.copyFileSync;
  fs.copyFileSync = () => { const e = new Error("busy"); e.code = "EBUSY"; throw e; };
  try {
    r = await install.hotSwap({ bmDir: bm, dll: src, send: async (c) => sent.push(c[1]), sleep, tries: 3 });
  } finally {
    fs.copyFileSync = copy;
  }
  assert.equal(r.ok, false);
  assert.match(r.why, /locked/);
  assert.deepEqual(sent, ["plugin unload rlcareercore", "plugin load rlcareercore"]);
  assert.equal(fs.readFileSync(path.join(bm, "plugins", install.DLL), "utf8"), "newer");
});

// ------------------------------------------------------------------ the plugin swapped while Rocket League runs

test("our plugin: glyph ranges for a font never live in the DLL (BakkesMod reads them after the DLL is gone)", () => {
  const dir = path.join(__dirname, "../bakkesmod/src");
  let loads = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".cpp"))) {
    const s = fs.readFileSync(path.join(dir, f), "utf8");
    if (!s.includes(".LoadFont(")) continue;
    loads++;
    assert.doesNotMatch(s, /ImWchar\s+\w+\[\]/, `${f}: a table of its own; use keepRanges (fonts.h)`);
    assert.match(s, /keepRanges\(\{/, f);
  }
  assert.ok(loads >= 3);
  assert.match(fs.readFileSync(path.join(dir, "editor.cpp"), "utf8"), /healFonts\(\)[\s\S]*?loadFonts\(\);/, "the fonts of an older version are repaired before the first one of ours");
});

test("after an update our plugin goes in before the hub opens Rocket League, not into the running game", () => {
  const s = fs.readFileSync(path.join(__dirname, "../core/plugins/keep-rl-open/main.js"), "utf8");
  const from = s.indexOf("async function openWithHub");
  const put = s.indexOf("bm.installNow()", from);
  const go = s.indexOf("ok = await open(", from);
  assert.ok(from > 0 && put > from && go > put);
});

test("items: what this Rocket League does not have cannot be picked, bundles neither, and no name is a bare code", () => {
  const products = [];
  for (let id = 5000; id < 7100; id++) products.push({ id, slot: 2, label: "Wheel " + id, asset: "Wheel_" + id, thumb: "Wheel_" + id + "_T" });
  products.push({ id: 23, slot: 0, label: "Octane", asset: "Body_Octane", thumb: "Body_Octane_T" });
  products.push({ id: 10619, slot: 1, label: "adidas Federation Decals 2024", asset: "pack_thunderdecals", thumb: "pack_thunderdecals_T" });
  products.push({ id: 13103, slot: 13, label: "?DEU?Products.engineaudio_revivalline.Label?", asset: "engineaudio_revivalline", thumb: "EngineAudio_RevivalLine_T" });
  const idx = items.index({ products });
  const hub = { body: [[23, "Octane"], [625, "Armadillo"], [27, "Sweet Tooth"]], decal: [[10619, "adidas Federation Decals 2024", 0]] };
  assert.deepEqual(items.absent(hub, idx).sort((a, b) => a - b), [27, 625, 10619]);
  assert.equal(idx.lists.decal, undefined, "a bundle is no decal");
  assert.equal(idx.lists.engine[0][1], "Revival Line");
  // half a list, or none: nothing is taken away
  assert.deepEqual(items.absent(hub, items.index({ products: products.slice(0, 50) })), []);
  assert.deepEqual(items.absent(hub, null), []);
});

test("bm install: the plugin's file is read again only when it changed (the state is asked for all the time)", () => {
  const dir = tmp("hash");
  const bm = path.join(dir, "bm");
  fs.mkdirSync(path.join(bm, "plugins"), { recursive: true });
  const ours = path.join(dir, "ours.dll");
  const theirs = path.join(bm, "plugins", "RLCareerCore.dll");
  fs.writeFileSync(ours, "new plugin");
  fs.writeFileSync(theirs, "old plugin");
  const real = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = function (f, ...a) {
    if (/\.dll$/.test(String(f))) reads++;
    return real.call(fs, f, ...a);
  };
  try {
    for (let i = 0; i < 20; i++) assert.equal(install.state({ bmDir: bm, dll: ours }).same, false);
    assert.equal(reads, 2, "each file once");
    fs.writeFileSync(theirs, "new plugin");
    fs.utimesSync(theirs, new Date(), new Date(Date.now() + 5000));
    assert.equal(install.state({ bmDir: bm, dll: ours }).same, true, "a new file is seen at once");
    fs.unlinkSync(theirs);
    assert.equal(install.state({ bmDir: bm, dll: ours }).dll, false);
  } finally {
    fs.readFileSync = real;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("item pictures: the worker waits while a match runs, and goes on afterwards", async () => {
  const { Worker } = require("worker_threads");
  const dir = tmp("hold");
  const w = new Worker(path.join(__dirname, "..", "core", "plugins", "car-presets", "thumbs-worker.js"), { workerData: { cookedDir: dir, key: Buffer.alloc(32), outDir: dir }, execArgv: [] });
  try {
    const got = [];
    w.on("message", (m) => got.push(m));
    w.postMessage({ hold: true });
    w.postMessage({ jobs: ["Body_One_T", "Body_Two_T"] });
    await new Promise((r) => setTimeout(r, 900));
    assert.deepEqual(got, [], "nothing in a match");
    w.postMessage({ hold: false });
    for (let i = 0; i < 100 && !got.some((m) => m.idle); i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(got.filter((m) => m.pkg).map((m) => m.pkg), ["Body_One_T", "Body_Two_T"]);
  } finally {
    await w.terminate();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bm main: where Rocket League stood still goes into the log, once", () => {
  const timers = [];
  const realSet = global.setInterval;
  // @ts-ignore: the plugin's own timers, run by hand
  global.setInterval = (fn, ms) => (timers.push([fn, ms]), { unref() {} });
  let g;
  try {
    g = hubWithBakkes({});
  } finally {
    global.setInterval = realSet;
  }
  try {
    const look = () => timers.filter(([, ms]) => ms === 3000).forEach(([fn]) => fn());
    const file = path.join(g.p.dir, "freeze.txt");
    fs.mkdirSync(g.p.dir, { recursive: true });
    warned.length = 0;
    look();
    fs.writeFileSync(file, "Rocket League has stood still for 12 s: the game in freeLookTick\n");
    look();
    assert.deepEqual(warned, [], "still being written");
    const before = new Date(Date.now() - 5000);
    fs.utimesSync(file, before, before);
    look();
    look();
    assert.equal(warned.length, 1);
    assert.match(warned[0], /stood still for 12 s: the game in freeLookTick \(.*freeze\.dmp\)$/);
    assert.ok(fs.existsSync(path.join(g.p.dir, "freeze-last.txt")), "kept for the next look");
  } finally {
    g.inst.deactivate();
  }
});
