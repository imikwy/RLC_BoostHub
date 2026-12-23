"use strict";

/**
 * Setup wizard: what the facts mean (core/plugins/setup/checks.js) alone, the port and netstat helpers, the
 * "action" setting type, then the plugin in a kernel with a small stand-in game (a vm "main.js" with machine,
 * bakkesSetup, isProcessRunning, ...) and a stand-in for car-presets' "bm-plugin" service: look, repair, the
 * antivirus case, Rocket League running, finish, "Run setup again". Last the window part with the SDK's fake DOM.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const net = require("net");
const path = require("path");
const vm = require("vm");
const checks = require("../core/plugins/setup/checks");
const probe = require("../core/plugins/setup/probe");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");
const { normalise, SettingsRegistry } = require("../core/kernel/settings");
const { validateManifest } = require("../core/kernel/manifest");
const { JsonFile } = require("../core/kernel/storage");
const { loadWindow, byKey } = require("../sdk/testing");

process.env.RLC_SETUP_VERIFY_MS = "0";
const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "setup");

// ------------------------------------------------------------------ facts → steps

const HUB_OK = { plugin: { ok: true }, autoload: { ok: true, missing: [] }, rconPlugin: { ok: true }, rconEnabled: { ok: true }, allowlist: { ok: true, missing: [] } };
const PLUGINS = [
  { id: "ranked", name: "Ranked", enabled: true, source: "builtin", status: "active" },
  { id: "car-presets", name: "Auto-Presets", enabled: true, source: "builtin", status: "active" },
];
function goodFacts(over = {}) {
  return {
    hub: true,
    rlRunning: false,
    rl: { platform: "steam", dir: "C:\\Steam\\rocketleague", exe: "C:\\Steam\\rocketleague\\RocketLeague.exe", buildId: "123", updatePending: false, manual: false },
    bm: { dir: "C:\\Users\\me\\AppData\\Roaming\\bakkesmod\\bakkesmod", exe: "C:\\Program Files\\BakkesMod\\BakkesMod.exe", version: "1.2", supportedBuilds: ["123"], running: false },
    hubPart: { installed: true, checks: HUB_OK, shipped: true },
    ownPart: { bm: true, dll: true, line: true, same: true, enabled: true, shipped: true, alive: false, last: null, dir: "C:\\bm" },
    carPresets: "active",
    bots: true,
    rcon: { port: 9002, state: "free", owner: null, injected: null },
    quarantine: { hub: false, own: false, rcon: false },
    saves: { root: "C:\\BoostHub", install: { hubDir: "C:\\RLCH", installedAt: "2026-12-01T10:00:00.000Z" }, dir: "C:\\BoostHub\\data\\saves", count: 2 },
    plugins: PLUGINS,
    restartNeeded: false,
    ...over,
  };
}
const byId = (v) => Object.fromEntries(v.steps.map((s) => [s.id, s]));

test("setup checks: a PC with everything is all set; every step explains itself", () => {
  const v = checks.view(goodFacts());
  assert.deepEqual(v.steps.map((s) => s.id), checks.ORDER);
  const s = byId(v);
  for (const id of ["rl", "bakkesmod", "hub-bm", "own-bm", "bots", "plugins", "trouble"]) assert.equal(s[id].state, "ok", id);
  assert.equal(s.saves.state, "info");
  assert.match(s.saves.headline.en, /2 saves/);
  assert.ok(s.saves.lines.some(([, v]) => v === "C:\\RLCH"), "where the saves came from");
  for (const st of v.steps) assert.ok(st.what.de && st.what.en, `${st.id} explains what it is`);
  assert.equal(v.summary.ready, true);
  assert.equal(v.summary.missing.length, 0);
  assert.ok(v.summary.works.length >= 4);
});

test("setup checks: without BakkesMod the player gets the download page, later steps wait, matches only simulated", () => {
  const v = checks.view(goodFacts({ bm: { dir: null, exe: null, supportedBuilds: [] }, hubPart: null, ownPart: null }));
  const s = byId(v);
  assert.equal(s.bakkesmod.state, "you");
  assert.deepEqual(s.bakkesmod.actions.map((a) => a.id), ["open-bm-download", "recheck"]);
  assert.equal(s["hub-bm"].state, "off");
  assert.equal(s["own-bm"].state, "off");
  assert.equal(v.summary.ready, false);
  const m = v.summary.missing.find((x) => x.step === "bakkesmod");
  assert.ok(m, "BakkesMod is listed as missing");
  assert.match(m.means.en, /simulated/);
  assert.ok(!v.summary.missing.some((x) => x.step === "own-bm"), "a step that cannot run yet is not listed twice");
  assert.equal(checks.LINKS.bakkesmod.startsWith("https://bakkesmod.com/"), true);
});

test("setup checks: the hub's part is one click away, blocked while Rocket League runs; rconplugin needs the player", () => {
  const broken = { ...HUB_OK, plugin: { ok: false, stale: true }, autoload: { ok: false, missing: ["rlcareermode"] }, rconEnabled: { ok: false, reason: "off" } };
  let s = byId(checks.view(goodFacts({ hubPart: { installed: true, checks: broken, shipped: true } })))["hub-bm"];
  assert.equal(s.state, "fix");
  assert.equal(s.fix.id, "hub-bm");
  assert.equal(s.fix.blocked, null);
  assert.match(s.items[0].text.en, /out of date/);
  s = byId(checks.view(goodFacts({ rlRunning: true, hubPart: { installed: true, checks: broken, shipped: true } })))["hub-bm"];
  assert.ok(s.fix.blocked && /Close Rocket League/.test(s.fix.blocked.en), "no repair while Rocket League runs");
  s = byId(checks.view(goodFacts({ hubPart: { installed: true, checks: { ...HUB_OK, rconPlugin: { ok: false } }, shipped: true } })))["hub-bm"];
  assert.equal(s.state, "you");
  assert.equal(s.fix, null);
  assert.ok(s.actions.some((a) => a.id === "open-bm-download"));
});

test("setup checks: BoostHub's own plugin: off in the settings, older, missing file, car-presets off", () => {
  const own = goodFacts().ownPart;
  let s = byId(checks.view(goodFacts({ ownPart: { ...own, enabled: false } })))["own-bm"];
  assert.equal(s.state, "fix");
  assert.equal(s.fix.enable, true, "the wizard switches the setting on first");
  s = byId(checks.view(goodFacts({ ownPart: { ...own, same: false } })))["own-bm"];
  assert.equal(s.state, "fix");
  assert.match(s.fix.label.en, /Update/);
  s = byId(checks.view(goodFacts({ ownPart: { ...own, dll: false, alive: true } })))["own-bm"];
  assert.ok(s.fix.blocked, "Rocket League with the plugin running blocks it");
  s = byId(checks.view(goodFacts({ ownPart: { ...own, shipped: false } })))["own-bm"];
  assert.equal(s.state, "you");
  s = byId(checks.view(goodFacts({ ownPart: null, carPresets: "off" })))["own-bm"];
  assert.equal(s.state, "off");
  assert.match(s.headline.en, /Auto-Presets/);
});

test("setup checks: troubleshooting: port held by another program, antivirus, BakkesMod behind Rocket League", () => {
  const v = checks.view(goodFacts({ rcon: { port: 9002, state: "busy", owner: "OtherTool.exe", injected: null }, quarantine: { hub: true, own: false, rcon: false }, bm: { ...goodFacts().bm, supportedBuilds: ["122"] } }));
  const s = byId(v);
  const t = s.trouble;
  assert.equal(t.state, "you");
  const port = t.items.find((x) => /Port 9002/.test(x.label.en));
  assert.equal(port.state, "bad");
  assert.match(port.text.en, /OtherTool\.exe/);
  assert.match(port.text.en, /rcon_port/);
  const av = t.items.find((x) => x.label.en === "Antivirus");
  assert.equal(av.state, "bad");
  assert.match(av.text.en, /bakkesmod\\bakkesmod\\plugins/, "names the folder for the exception");
  assert.equal(t.items.find((x) => /version/.test(x.label.en)).state, "warn");
  assert.ok(s["hub-bm"].notes.some((n) => n.kind === "bad" && /quarantine/.test(n.text.en)));
  // while Rocket League runs: listening is fine, not injected is the problem
  const run = byId(checks.view(goodFacts({ rlRunning: true, rcon: { port: 9002, state: "listening", owner: "RocketLeague.exe", injected: false } }))).trouble;
  assert.equal(run.items.find((x) => /Port/.test(x.label.en)).state, "ok");
  assert.equal(run.items[0].state, "bad");
  assert.match(run.items[0].label.en, /not loaded/);
});

test("setup checks: plugins that are off, bots missing, the game not telling", () => {
  const plugins = [...PLUGINS, { id: "rivals", name: "Rivalen", enabled: false, source: "builtin", status: "disabled" }, { id: "x", name: "Community", enabled: false, source: "user", status: "disabled" }];
  const v = checks.view(goodFacts({ plugins, bots: false, restartNeeded: true }));
  const s = byId(v);
  assert.equal(s.plugins.state, "fix");
  assert.deepEqual(s.plugins.items.map((x) => x.label), ["Rivalen"], "community plugins are the player's choice");
  assert.ok(s.plugins.notes.length, "restart note");
  assert.equal(s.bots.state, "you");
  assert.match(s.bots.notes[0].text.en, /offers to install them there.*install RL Career Hub again/i);
  assert.ok(v.summary.missing.some((m) => m.step === "plugins" && /Rivalen/.test(m.means.en)));
  assert.equal(v.summary.restartNeeded, true);
  const unknown = byId(checks.view({ hub: false, plugins: null }));
  for (const id of ["rl", "bakkesmod", "hub-bm", "bots", "plugins"]) assert.equal(unknown[id].state, "info", id);
});

test("setup checks: every text in both languages, German without the sharp s", () => {
  const sets = [
    goodFacts(),
    goodFacts({ careerPlus: true }),
    goodFacts({ rl: null, bm: { dir: null }, bots: false, plugins: [{ id: "a", name: "A", enabled: false, source: "builtin" }], restartNeeded: true }),
    goodFacts({ rlRunning: true, rcon: { port: 9002, state: "silent", injected: null }, quarantine: { hub: true, own: true, rcon: true }, hubPart: { installed: true, checks: { plugin: { ok: false }, autoload: { ok: false, missing: ["rconplugin"] }, rconPlugin: { ok: false }, rconEnabled: { ok: false }, allowlist: { ok: false, missing: ["a", "b"] } }, shipped: false } }),
    goodFacts({ ownPart: { ...goodFacts().ownPart, enabled: false, last: { ok: false, why: "x" } }, saves: { root: null, install: null, dir: null, count: 0 } }),
  ];
  const walk = (x, where) => {
    if (!x || typeof x !== "object") return;
    if ("de" in x || "en" in x) {
      assert.ok(typeof x.de === "string" && x.de && typeof x.en === "string" && x.en, `${where}: both languages`);
      assert.ok(!/ß/.test(x.de), `${where}: ${x.de}`);
      return;
    }
    for (const [k, v] of Object.entries(x)) walk(v, `${where}.${k}`);
  };
  for (const f of sets) walk(checks.view(f), "view");
  const src = fs.readFileSync(path.join(PLUGIN_DIR, "ui.js"), "utf8") + fs.readFileSync(path.join(PLUGIN_DIR, "main.js"), "utf8") + fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8");
  assert.ok(!/ß/.test(src), "no sharp s in the window and main texts");
});

// ------------------------------------------------------------------ probe helpers

test("setup probe: netstat lines give the listening PID; install root from the data folder", () => {
  const out = [
    "  Proto  Local Address          Foreign Address        State           PID",
    "  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1000",
    "  TCP    127.0.0.1:9002         127.0.0.1:50000        ESTABLISHED     2000",
    "  TCP    127.0.0.1:9002         0.0.0.0:0              ABHÖREN         4242",
  ].join("\r\n");
  assert.equal(probe.listeningPid(out, 9002), 4242, "the state word may be translated");
  assert.equal(probe.listeningPid(out, 9003), 0);
  const env = { resourcesPath: null, exists: (p) => p === path.join("C:\\B", "install.json") };
  assert.equal(probe.installRoot(env, path.join("C:\\B", "data")), "C:\\B");
  assert.equal(probe.installRoot(env, path.join("C:\\X", "data")), null);
});

test("setup: RL Career+'s BakkesMod plugin still loading is told in BoostHub's step, never as a fault", () => {
  const bm = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-cplus-"));
  const env = probe.defaultEnv();
  try {
    fs.mkdirSync(path.join(bm, "plugins"));
    fs.mkdirSync(path.join(bm, "cfg"));
    const cfg = path.join(bm, "cfg", "plugins.cfg");
    const dll = path.join(bm, "plugins", "rlcareerplus.dll");
    assert.equal(probe.careerPlusLoads(env, null), false);
    assert.equal(probe.careerPlusLoads(env, bm), false, "no files at all");
    fs.writeFileSync(cfg, "plugin load rlcareermode\r\nplugin load rlcareerplus\r\nplugin load rlcareercore\r\n");
    assert.equal(probe.careerPlusLoads(env, bm), false, "the line without its DLL loads nothing");
    fs.writeFileSync(dll, "dll");
    assert.equal(probe.careerPlusLoads(env, bm), true);
    fs.writeFileSync(cfg, "plugin load rlcareermode\r\nplugin unload rlcareerplus\r\n");
    assert.equal(probe.careerPlusLoads(env, bm), false, "its DLL alone does not load");
  } finally {
    fs.rmSync(bm, { recursive: true, force: true });
  }
  const s = byId(checks.view(goodFacts({ careerPlus: true })))["own-bm"];
  assert.equal(s.state, "ok");
  assert.match(s.notes[0].text.en, /RL Career\+/);
  assert.equal(byId(checks.view(goodFacts()))["own-bm"].notes.length, 0);
});

test("setup probe: a port another program holds is busy, a free one is free", async () => {
  const env = probe.defaultEnv();
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const held = srv.address().port;
  assert.equal(await env.portState(held), "busy");
  await new Promise((r) => srv.close(r));
  assert.equal(await env.portState(held), "free");
});

// ------------------------------------------------------------------ the "action" setting type

test("settings: a button (type action) calls an action, stores nothing, needs a main file", () => {
  const d = normalise({ key: "rerun", type: "action", label: "Again" });
  assert.equal(d.action, "rerun", "the key is the default action");
  assert.equal(d.default, null);
  assert.equal(normalise({ key: "rerun", type: "action", action: "open" }).action, "open");
  assert.throws(() => normalise({ key: "x", type: "action", action: "../bad" }), /action/);
  assert.throws(() => normalise({ key: "x", type: "action", scope: "save" }), /career scope/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-setup-settings-"));
  const reg = new SettingsRegistry({ file: new JsonFile(path.join(dir, "s.json"), { values: {} }) });
  reg.define("p", [{ key: "go", type: "action", action: "open", button: { de: "Los", en: "Go" } }, { key: "on", type: "boolean", default: true }]);
  assert.throws(() => reg.set("p", "go", true), /no value/);
  assert.deepEqual(reg.all("p"), { on: true }, "a button is not a value");
  const row = reg.describe()[0].settings.find((s) => s.key === "go");
  assert.equal(row.type, "action");
  assert.equal(row.action, "open");
  assert.deepEqual(row.button, { de: "Los", en: "Go" });
  const noMain = validateManifest({ id: "x-plugin", name: "X", version: "1.0.0", renderer: ["ui.js"], settings: [{ key: "go", type: "action" }] });
  assert.ok(noMain.errors.some((e) => /needs a "main"/.test(e)));
  const ok = validateManifest(JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8")));
  assert.deepEqual(ok.errors, []);
});

// ------------------------------------------------------------------ the plugin in a kernel

/** a BakkesMod folder, the hub's bundled DLL, BoostHub's data folder with saves */
function machineOnDisk() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-setup-"));
  const bm = path.join(base, "bakkesmod");
  fs.mkdirSync(path.join(bm, "plugins"), { recursive: true });
  fs.mkdirSync(path.join(bm, "cfg"), { recursive: true });
  fs.writeFileSync(path.join(bm, "plugins", "rconplugin.dll"), "rcon");
  fs.writeFileSync(path.join(bm, "cfg", "config.cfg"), 'rcon_enabled "1"\n');
  const shipped = path.join(base, "game", "rlcareermode.dll");
  fs.mkdirSync(path.dirname(shipped), { recursive: true });
  fs.writeFileSync(shipped, "career plugin v2");
  const root = path.join(base, "boosthub");
  const userData = path.join(root, "data");
  fs.mkdirSync(path.join(userData, "saves"), { recursive: true });
  fs.writeFileSync(path.join(userData, "saves", "a.json"), "{}");
  fs.writeFileSync(path.join(userData, "saves", "b.json"), "{}");
  fs.writeFileSync(path.join(root, "install.json"), JSON.stringify({ hubDir: "C:\\RL Career Hub", installedAt: "2026-12-01T10:00:00.000Z" }));
  return { base, bm, shipped, root, userData };
}

/** the hub's setup/bakkes, small: the same answers for the same files */
function fakeBakkesSetup() {
  const dllOf = (dir) => path.join(dir, "plugins", "rlcareermode.dll");
  const cfgOf = (dir) => path.join(dir, "cfg", "plugins.cfg");
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "");
  const inspect = (dir, src) => {
    if (!dir) return { installed: false, checks: {} };
    const has = fs.existsSync(dllOf(dir));
    const same = has && read(dllOf(dir)) === read(src);
    const cfg = read(cfgOf(dir));
    const missing = ["rlcareermode", "rconplugin"].filter((n) => !new RegExp(`plugin load ${n}`).test(cfg));
    return {
      installed: true,
      checks: {
        plugin: { ok: same, stale: has && !same },
        autoload: { ok: !missing.length, missing },
        rconPlugin: { ok: fs.existsSync(path.join(dir, "plugins", "rconplugin.dll")) },
        rconEnabled: { ok: /rcon_enabled "1"/.test(read(path.join(dir, "cfg", "config.cfg"))) },
        allowlist: { ok: true, missing: [] },
      },
    };
  };
  return {
    repairs: 0,
    inspect,
    repairDetailed(dir, src) {
      this.repairs++;
      const c = inspect(dir, src).checks;
      const fixed = [];
      if (!c.plugin.ok) {
        fs.copyFileSync(src, dllOf(dir));
        fixed.push("plugin DLL");
      }
      if (!c.autoload.ok) {
        fs.appendFileSync(cfgOf(dir), c.autoload.missing.map((n) => `plugin load ${n}\n`).join(""));
        fixed.push("plugins.cfg autoload");
      }
      const ok = Object.values(inspect(dir, src).checks).every((x) => x.ok);
      return { ok, fixed, errors: [] };
    },
  };
}

/** the game's main.js as a vm scope with what the wizard reads */
function standInGame(disk, port) {
  const bakkesSetup = fakeBakkesSetup();
  const sandbox = {
    machine: null,
    paths: { pluginDll: disk.shipped },
    bakkesSetup,
    refreshes: 0,
    rlRunning: false,
    discover: { bakkesModSupport: () => ({ version: "1.2", supportedBuilds: ["555"] }) },
    app: { getPath: (n) => (n === "userData" ? disk.userData : ""), getVersion: () => "0.2.0-beta.38" },
  };
  vm.createContext(sandbox);
  vm.runInContext(
    `
    function refreshMachine() { refreshes++; machine = { rl: { platform: "epic", dir: "C:\\\\Epic\\\\rocketleague", exe: "x.exe", buildId: "555" }, bmDir: BM, bmExe: "C:\\\\BakkesMod.exe", python: { exe: "py" } }; return machine; }
    function bmDir() { return machine && machine.bmDir; }
    function isProcessRunning(name) { return Promise.resolve(name === "RocketLeague.exe" ? rlRunning : false); }
    function rlbotAvailable() { return true; }
    function readRconConfig() { return { port: PORT, password: "pw" }; }
    function bakkesInGame() { return Promise.resolve(null); }
    function ensureBakkesSetup(reason) { lastReason = reason; return bakkesSetup.repairDetailed(bmDir(), paths.pluginDll, app.getVersion()); }
    var lastReason = null;
    `.replace("BM", JSON.stringify(disk.bm)).replace("PORT", String(port)),
    sandbox
  );
  vm.runInContext("refreshMachine(); refreshes = 0;", sandbox);
  const run = (code, v) => {
    sandbox.__v = v;
    return vm.runInContext(code, sandbox);
  };
  return { sandbox, run, bakkesSetup };
}

/** car-presets' "bm-plugin" service, small: installs into the BakkesMod folder of the stand-in */
function writeFakeBmPlugin(dir, bm) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify({ id: "fake-bm", name: "Fake BM", version: "1.0.0", main: "main.js", provides: ["bm-plugin"] }));
  fs.writeFileSync(
    path.join(dir, "main.js"),
    `const fs = require("fs"); const path = require("path");
     module.exports = (ctx) => {
       const dll = path.join(${JSON.stringify(bm)}, "plugins", "RLCareerCore.dll");
       const state = () => { const has = fs.existsSync(dll) && fs.statSync(dll).size > 0; return { bm: true, dll: has, line: has, same: has, dir: ${JSON.stringify(bm)}, enabled: true, shipped: true, alive: false, last: null }; };
       ctx.services.provide("bm-plugin", { state, installNow: async () => { fs.writeFileSync(dll, "core plugin"); return state(); } });
     };`
  );
}

async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  await new Promise((r) => srv.close(r));
  return port;
}

async function boot() {
  const disk = machineOnDisk();
  const game = standInGame(disk, await freePort());
  const builtin = path.join(disk.base, "builtin");
  fs.mkdirSync(path.join(builtin, "setup"), { recursive: true });
  for (const f of fs.readdirSync(PLUGIN_DIR)) fs.copyFileSync(path.join(PLUGIN_DIR, f), path.join(builtin, "setup", f));
  writeFakeBmPlugin(path.join(builtin, "fake-bm"), disk.bm);
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(disk.base, "rlc-core"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.run }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  const p = kernel.plugins.get("setup");
  assert.equal(p.status, "active", p.problems.join("; "));
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  return { kernel, disk, game, pushed, invoke: (a, payload) => kernel.invoke("setup", a, payload) };
}

test("setup plugin: first look, one-click repair of the hub's part and of BoostHub's plugin, finish", async () => {
  const { kernel, disk, game, invoke, pushed } = await boot();
  assert.deepEqual(await invoke("status"), { done: false });

  const plugins = [{ id: "setup", name: "Setup", enabled: true, source: "builtin", status: "active" }];
  let v = await invoke("look", { plugins, refresh: true });
  assert.equal(game.sandbox.refreshes, 1, "Check again lets the game look for Rocket League and BakkesMod again");
  let s = byId(v);
  assert.equal(s.rl.state, "ok");
  assert.match(s.rl.headline.en, /Epic Games/);
  assert.equal(s.bakkesmod.state, "ok");
  assert.equal(s["hub-bm"].state, "fix", "the career plugin and the autoload lines are missing");
  assert.equal(s["own-bm"].state, "fix");
  assert.equal(s.bots.state, "ok");
  assert.equal(s.plugins.state, "ok");
  assert.equal(s.saves.lines.find(([k]) => k.en === "Folder")[1], path.join(disk.userData, "saves"));
  assert.match(s.saves.headline.en, /2 saves/);
  assert.equal(s.trouble.items.find((x) => /^Port/.test(x.label.en)).state, "ok", "nothing holds the port");
  assert.equal(s.trouble.items.find((x) => /version/.test(x.label.en)).state, "ok");

  v = await invoke("fix", { id: "hub-bm", plugins });
  assert.equal(v.result.ok, true);
  assert.equal(game.sandbox.lastReason, "BoostHub setup", "the game's own repair ran");
  assert.equal(byId(v)["hub-bm"].state, "ok");
  assert.ok(fs.existsSync(path.join(disk.bm, "plugins", "rlcareermode.dll")));

  v = await invoke("fix", { id: "own-bm", plugins });
  assert.equal(v.result.ok, true);
  assert.equal(byId(v)["own-bm"].state, "ok");
  assert.equal(v.summary.ready, true);

  // the antivirus takes both DLLs: the wizard says so
  fs.rmSync(path.join(disk.bm, "plugins", "rlcareermode.dll"));
  fs.writeFileSync(path.join(disk.bm, "plugins", "RLCareerCore.dll"), "");
  s = byId(await invoke("look", { plugins }));
  assert.ok(s["hub-bm"].notes.some((n) => /quarantine/.test(n.en || n.text.en)));
  assert.equal(s.trouble.items.find((x) => x.label.en === "Antivirus").state, "bad");
  assert.ok(s["own-bm"].notes.some((n) => /RLCareerCore\.dll/.test(n.text.en)));

  // Rocket League runs: no repair, the reason says why
  game.sandbox.rlRunning = true;
  const repairs = game.bakkesSetup.repairs;
  v = await invoke("fix", { id: "hub-bm", plugins });
  assert.equal(v.result.ok, false);
  assert.match(v.result.why.en, /close it first/);
  assert.equal(game.bakkesSetup.repairs, repairs, "nothing touched");
  assert.ok(byId(v)["hub-bm"].fix.blocked);
  game.sandbox.rlRunning = false;

  // finish: stored across careers; "Run setup again" pushes to the window
  assert.equal(await invoke("finish"), true);
  assert.equal((await invoke("status")).done, true);
  const file = JSON.parse(fs.readFileSync(path.join(disk.base, "rlc-core", "plugins", "setup.json"), "utf8"));
  assert.ok(file.done && file.done.at && file.placed.hub, "done and what was placed are on disk");
  await invoke("open");
  assert.deepEqual(pushed.map((m) => m.name), ["setup:open"]);
  const row = kernel.settings.describe().find((g) => g.owner === "setup").settings.find((x) => x.key === "rerun");
  assert.equal(row.type, "action");
  assert.equal(row.action, "open");
  await assert.rejects(() => invoke("openLink", { which: "somewhere" }), /unknown link/);
  kernel.stop();
});

test("setup plugin: a game without the setup functions: nothing fails, steps say they could not check", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-setup-bare-"));
  const builtin = path.join(base, "builtin");
  fs.mkdirSync(path.join(builtin, "setup"), { recursive: true });
  for (const f of fs.readdirSync(PLUGIN_DIR)) fs.copyFileSync(path.join(PLUGIN_DIR, f), path.join(builtin, "setup", f));
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  kernel.start();
  const v = await kernel.invoke("setup", "look", {});
  const s = byId(v);
  for (const id of ["rl", "bakkesmod", "hub-bm", "bots", "plugins"]) assert.equal(s[id].state, "info", id);
  const r = await kernel.invoke("setup", "fix", { id: "hub-bm" });
  assert.equal(r.result.ok, false);
  kernel.stop();
});

// ------------------------------------------------------------------ the window part

test("setup window: opens on the first start, walks the steps with keys, fixes, ends with Start", async () => {
  const facts = goodFacts({ plugins: null, ownPart: { ...goodFacts().ownPart, dll: false, line: false, same: false } });
  const calls = [];
  const win = loadWindow(PLUGIN_DIR, {
    language: "en",
    invoke: async (action, payload) => {
      calls.push(action);
      if (action === "status") return { done: false };
      if (action === "look") return checks.view(facts);
      if (action === "fix") {
        facts.ownPart = { ...facts.ownPart, dll: true, line: true, same: true };
        return { result: { ok: true }, ...checks.view(facts) };
      }
      if (action === "finish") return true;
      return null;
    },
  });
  try {
    const api = globalThis.__rlcSetup;
    assert.ok(api && typeof api.open === "function");
    api.open();
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.equal(win.overlays.length, 1);
    const body = win.overlays[0].body;
    assert.match(win.text(body), /A quick setup/);
    const next = () => win.click(byKey(body, "setup/next")[0]);
    next();
    assert.match(win.text(body), /Step 1 of 9/);
    assert.match(win.text(body), /Rocket League/);
    for (let i = 0; i < 3; i++) next();
    assert.match(win.text(body), /Step 4 of 9/);
    assert.match(win.text(body), /BoostHub in BakkesMod/);
    const fixBtn = byKey(body, "setup/fix/own-bm")[0];
    assert.ok(fixBtn, "a one-click fix");
    win.click(fixBtn);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.ok(calls.includes("fix"));
    assert.match(win.text(body), /Done\./);
    assert.equal(byKey(body, "setup/fix/own-bm").length, 0, "nothing left to fix");
    for (let i = 0; i < 6; i++) next();
    assert.match(win.text(body), /Everything is ready/);
    win.click(byKey(body, "setup/start")[0]);
    await new Promise((r) => setImmediate(r));
    assert.ok(calls.includes("finish"));
    assert.equal(api.isOpen(), false);
    assert.equal(win.overlays[0].closed, true);
  } finally {
    delete globalThis.__rlcSetup;
    win.restore();
  }
});

test("setup checks: the updates step switches BoostHub's automatic updates right there", () => {
  const on = byId(checks.view(goodFacts({ updates: { auto: true, betas: true, dev: false } })));
  assert.equal(on.updates.state, "ok");
  assert.deepEqual(on.updates.toggles.map((t) => [t.key, t.value]), [["autoUpdate", true], ["updateBetas", true]]);
  const off = byId(checks.view(goodFacts({ updates: { auto: false, betas: false, dev: false } })));
  assert.equal(off.updates.state, "info");
  assert.match(off.updates.headline.de, /aus/);
  assert.deepEqual(off.updates.toggles.map((t) => t.value), [false, false]);
  const dev = byId(checks.view(goodFacts({ updates: { auto: true, dev: true } })));
  assert.equal(dev.updates.toggles.length, 0);
  assert.match(dev.updates.headline.en, /git/);
  // not told (older window): explained, nothing to switch, never "needs you"
  const unknown = byId(checks.view(goodFacts()));
  assert.equal(unknown.updates.state, "info");
  assert.equal(checks.view(goodFacts({ updates: { auto: false } })).summary.ready, true, "off is a choice, not a problem");
});

test("setup checks: BakkesMod not in the game, by how Rocket League was started (anti-cheat or not)", async () => {
  const notIn = (rlNoEac) => byId(checks.view(goodFacts({ rlRunning: true, rlNoEac, rcon: { port: 9002, state: "silent", owner: null, injected: false } }))).trouble;
  // started normally: anti-cheat, BakkesMod cannot get in; its vc_redist message is no missing package
  const eac = notIn(false).items[0];
  assert.equal(eac.state, "bad");
  assert.match(eac.text.en, /with anti-cheat/);
  assert.match(eac.text.en, /start the match from the hub/);
  assert.match(eac.text.de, /mit Anti-Cheat/);
  assert.doesNotMatch(eac.text.de, /ß/);
  // without anti-cheat and still not in: then the package may really be missing
  const free = notIn(true).items[0];
  assert.match(free.text.en, /without anti-cheat, still/);
  assert.match(free.text.en, /Visual C\+\+ Redistributable/);
  // not known: the usual steps and the anti-cheat hint
  const unk = notIn(null).items[0];
  assert.match(unk.text.en, /Close Rocket League/);
  assert.match(unk.text.en, /anti-cheat/);
  // the popup players send, always explained
  const t = byId(checks.view(goodFacts())).trouble;
  assert.ok(t.notes.some((n) => /injection was unsuccessful/.test(n.text.en) && /-noeac/.test(n.text.en)));
  assert.ok(t.notes.every((n) => !/ß/.test(n.text.de)));
  assert.equal(t.state, "ok", "a note alone asks nothing of the player");

  // the probe: -noeac on the game's command line
  assert.equal(await probe.noEac({ rlCommandLine: async () => '"C:\\RL\\RocketLeague.exe" -noeac -EpicPortal' }), true);
  assert.equal(await probe.noEac({ rlCommandLine: async () => '"C:\\RL\\RocketLeague.exe" -EpicPortal -epicusername=x' }), false);
  assert.equal(await probe.noEac({ rlCommandLine: async () => null }), null);
  assert.equal(await probe.noEac({}), null);
  assert.equal(await probe.defaultEnv().rlCommandLine(), null, "never asks the PC under node --test");
});

test("setup: BakkesMod's supported builds per platform (Epic's own list, a hotfix suffix aside)", () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const { supportedFor } = require("../core/plugins/setup/probe");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bm-"));
  fs.writeFileSync(path.join(dir, "updaterinfo.txt"), JSON.stringify({ gameinfo: { egsbuildids: "++Prime+Update61-CL-537086,++Prime+Update61-CL-537469-pchotfix1", buildids: "27220806,27406836" } }));
  const epic = supportedFor(dir, "epic", ["27406836"]);
  assert.ok(epic.includes("++Prime+Update61-CL-537469"), "a hotfix build counts for its CL");
  assert.ok(!epic.includes("++Prime+Update61-CL-537503"), "a newer Rocket League is not supported yet");
  assert.ok(!epic.includes("27406836"), "Steam's numbers are not Epic's");
  assert.deepEqual(supportedFor(dir, "steam", []), ["27220806", "27406836"]);
  assert.deepEqual(supportedFor(null, "steam", ["1"]), ["1"], "no BakkesMod info: the game's list");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("setup: the desktop at every start: the plain game's icon starts BoostHub, the setting turns it back; never without an install", async () => {
  const { desktop } = require("../core/plugins/setup/main.js");
  const values = { desktopHub: undefined };
  let changed = null;
  const logs = [];
  const ctx = {
    settings: { get: (k) => values[k], onChange: (fn) => (changed = fn) },
    log: { info: (m) => logs.push(m), warn: (m) => logs.push("warn " + m) },
  };
  assert.equal(desktop(ctx, null), null, "no install (a test, a developer checkout): nothing runs");
  assert.equal(desktop(ctx, { root: null, hubDir: null, run: () => assert.fail("must not run") }), null);
  const calls = [];
  const io = {
    root: "C:\\BH",
    hubDir: "C:\\Hub",
    run: async (script, env) => {
      calls.push([script, env]);
      return env.BH_MODE === "on" ? "CHANGED=boosthub:RL Career Hub.lnk\r\nCHANGED=icon:RLC BoostHub.lnk\r\nOK=1\r\n" : "CHANGED=plain:RL Career Hub.lnk\r\nOK=1\r\n";
    },
  };
  const apply = desktop(ctx, io);
  assert.deepEqual(await apply("start"), ["boosthub:RL Career Hub.lnk", "icon:RLC BoostHub.lnk"]);
  assert.equal(calls[0][0], path.join("C:\\BH", "installer", "desktop.ps1"), "the installer's own script, updated with BoostHub");
  assert.deepEqual(calls[0][1], { BH_ROOT: "C:\\BH", BH_HUBDIR: "C:\\Hub", BH_MODE: "on" }, "on by default");
  values.desktopHub = false;
  changed({ key: "other" });
  changed({ key: "desktopHub", value: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 2, "only its own setting runs it again");
  assert.equal(calls[1][1].BH_MODE, "off");
  assert.ok(logs.some((l) => l.includes("plain:RL Career Hub.lnk")));
  // a failing PowerShell is a log line, never an error at the start
  const bad = desktop(ctx, { ...io, run: async () => { throw new Error("no powershell"); } });
  assert.deepEqual(await bad("start"), []);
  assert.ok(logs.some((l) => l.startsWith("warn") && l.includes("no powershell")));
});
