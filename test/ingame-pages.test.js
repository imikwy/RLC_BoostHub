"use strict";

// What the menu inside Rocket League leans on: settings that show only when they apply, apps that keep their own look,
// names nobody should meet in the queue, the pictures for a club's logo, and that every page's part exists.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { SettingsRegistry } = require("../core/kernel/settings");
const { JsonFile } = require("../core/kernel/storage");
const { EventBus } = require("../core/kernel/events");
const { APP, KEEP } = require("../core/renderer/ingame-skin.js");
const W = require("../core/plugins/ranked/world.js");
const PICS = require("../core/plugins/editor/pictures.js");

const UI = path.join(__dirname, "../core/plugins/ingame/ui");
const read = (f) => fs.readFileSync(path.join(UI, f), "utf8");

test("settings: showIf lists a setting only while the other one has that value", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-showif-"));
  try {
    const reg = new SettingsRegistry({ file: new JsonFile(path.join(dir, "settings.json"), { values: {} }), events: new EventBus() });
    reg.define("p", [
      { key: "tester", type: "boolean", default: false, label: "T" },
      { key: "code", type: "text", default: "", label: "C", showIf: { key: "tester", is: false } },
      { key: "menu", type: "boolean", default: true, label: "M", showIf: { key: "tester" } },
      { key: "lost", type: "boolean", default: true, label: "L", showIf: { key: "nothing" } },
    ]);
    const defs = reg.defs.get("p");
    const shown = () => [...defs.values()].filter((d) => reg._shown("p", defs, d, null)).map((d) => d.key);
    assert.deepEqual(shown(), ["tester", "code", "lost"], "an unknown key hides nothing");
    reg.set("p", "tester", true);
    assert.deepEqual(shown(), ["tester", "menu", "lost"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("ingame: Y and Discord keep their own colours, their match screens and the rest do not", () => {
  for (const c of [".xs-post", ".xm-list", ".ys-head", ".rtp-discord", ".rtp-msg"]) assert.ok(APP.test(c), c + " is the app's own");
  for (const c of [".rtp-ms-top", ".rtp-ov", ".rtp-6m-card", ".rk-head", ".xsmall", ".lf-home"]) assert.ok(!APP.test(c), c + " belongs to the menu");
  assert.ok(KEEP.test(".rk-medal"));
});

test("ranked: no generated name spells something rude, and old worlds are cleaned once", () => {
  for (const bad of ["Rape", "RAPEZY", "rape_rl", "kaRape", "N1gxo"]) assert.ok(W.rude(bad), bad);
  for (const fine of ["Drape", "grape", "HyperApex", "Rapid", "Night", "zen", ""]) assert.ok(!W.rude(fine), fine);
  const world = { seed: "s", real: { 2: 1 }, rnd: [[1, "Rapezy"], [2, "raping"], [3, "Volt"]] };
  assert.equal(W.cleanTags(world), 1, "the one of the user's own list of real players stays");
  assert.ok(!W.rude(world.rnd[0][1]) && world.rnd[0][1].length >= 3);
  assert.deepEqual([world.rnd[1][1], world.rnd[2][1]], ["raping", "Volt"]);
  assert.equal(W.cleanTags(world), 0);
});

test("editor: the newest pictures of the folders, only pictures, and nothing by path", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-pics-"));
  try {
    const put = (n, age, body = "x") => {
      fs.writeFileSync(path.join(dir, n), body);
      const at = new Date(Date.now() - age * 1000);
      fs.utimesSync(path.join(dir, n), at, at);
    };
    put("old.png", 500);
    put("new.JPG", 5, "hello");
    put("notes.txt", 1);
    put("empty.png", 1, "");
    fs.mkdirSync(path.join(dir, "folder.png"));
    const p = PICS.create({ dirs: () => [dir, dir, path.join(dir, "nope"), ""] });
    const r = await p.list();
    assert.deepEqual(r.pictures.map((x) => x.name), ["new.JPG", "old.png"]);
    assert.equal(r.pictures[0].thumb, "data:image/jpeg;base64," + Buffer.from("hello").toString("base64"), "small ones are their own preview");
    assert.equal((await p.read(0)).url, r.pictures[0].thumb);
    for (const id of [9, -1, "../notes.txt", null, undefined, { toString: () => "x" }]) assert.equal((await p.read(id === null ? NaN : id)).ok, false);
    assert.ok(!("file" in r.pictures[0]), "the window gets no path");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("ingame: the pages over everything are there and their openers are wired", () => {
  const all = fs.readdirSync(UI).filter((f) => f.endsWith(".js"));
  const src = all.map(read).join("\n");
  for (const id of ["over.mine", "over.packs", "over.party", "over.ranked-log", "over.rewards", "over.scrims", "over.ranked-host"]) {
    assert.ok(src.includes(`ig.own("${id}"`), id);
    assert.match(src.slice(src.indexOf(`ig.own("${id}"`)).slice(0, 160), /over: true/, id + " opens over the page");
  }
  // what one part of the menu asks another for is really there
  for (const fn of ["rankedLoad", "rankedLog", "rankedRewards", "rankedGuest", "rankedHost", "scrimsPage", "partyPage", "showOver", "leaveOver", "aim"]) {
    assert.match(src, new RegExp(`ig\\.${fn} = `), fn);
    assert.ok(src.split(`ig.${fn}(`).length > 1, fn + " is used");
  }
});

test("ingame: the hub's windows hand over to the menu's own pages", () => {
  const plug = (f) => fs.readFileSync(path.join(__dirname, "../core/plugins", f), "utf8");
  assert.match(plug("save-backups/ui.js"), /RLC\.ingame\.backups\(\)/);
  assert.match(plug("world-plus/ui.js"), /RLC\.ingame\.worldPacks\(\)/);
  assert.match(plug("world-plus/ui.js"), /RLC\.ingame\.myWorld\(\)/);
  // without that menu the hub's own windows still open
  for (const f of ["save-backups/ui.js", "world-plus/ui.js"]) assert.match(plug(f), /if \(RLC\.ingame && RLC\.ingame\./);
});

test("ingame: the season calendar is a part of the Saison page, with the tournaments plugin's own words", () => {
  const frame = read("frame.js");
  // never a page of its own in this menu: not listed, and whatever opens it lands on the season's events
  assert.match(frame, /const INSTEAD = \{ "tournaments\.season": \["hub\.season", "events"\], "historical\.season": \["hub\.season", "events"\] \};/);
  assert.match(frame, /if \(INSTEAD\[[^\]]+\]\) continue;/);
  assert.match(frame, /const to = INSTEAD\[[^\]]+\];\s+if \(to\) \[id, part\] = to;/);
  assert.match(frame, /if \(moved\) return openPage\(moved\[0\], moved\[1\]\);/);
  const comp = read("p-comp.js");
  assert.match(comp, /parts: \(\) => \[[^\n]*\{ id: "events", title: L\("Events", "Events"\) \}/);
  // what the page asks the tournaments plugin for is handed over, and the hub's own page is still there
  const ui = fs.readFileSync(path.join(__dirname, "../core/plugins/tournaments/ui.js"), "utf8");
  const bridge = ui.slice(ui.indexOf("RLC.tournaments = {"));
  for (const k of ["view,", "call:", "take:", "tab:", "season:"]) assert.ok(bridge.includes(k), k);
  const asked = new Set([...comp.matchAll(/\b(?:sx|SX\(\))\.(\w+)/g)].map((m) => m[1]));
  assert.ok(asked.size >= 4);
  for (const k of asked) assert.match(bridge, new RegExp(`\\b${k}: seasonUi\\.${k}\\b`), k);
  assert.match(ui, /id: SEASON_PAGE,/);
  const L = (de, en) => ({ de, en });
  const s = require("../core/plugins/tournaments/season-ui").createSeason({ ctx: {}, h() {}, t: (x) => x.de, L, icon() {}, btn() {}, money: String, place: String, shortDate: String });
  assert.deepEqual(Object.keys(s.text.ACT), require("../core/plugins/tournaments/season").ACTS, "a head for every act");
  for (const k of ["TIER", "ROSTER", "DUOS", "FORMAT", "ABOUT", "HOW", "POT"]) assert.ok(s.text[k], k);
  assert.equal(s.rosterText({ roster: "draft", size: 2 }), "Gemischte Duos");
  assert.equal(s.rosterText({ roster: "allstar", size: 3 }), "Regionsauswahl");
  assert.equal(s.formatText({ format: "groups+ladder" }), "Gruppen + Gauntlet");
  assert.equal(s.where({ lan: true, city: "London" }), "LAN London");
  assert.ok(s.aboutText({ kind: "midweek-3" }).includes("10, 7, 5, 3, 1"));
  // texts of this menu never use the sharp s
  const mine = comp.slice(comp.indexOf("the whole season (the tournaments plugin's calendar)"), comp.indexOf("the page itself"));
  assert.ok(mine.length > 2000 && !mine.includes("ß"));
});

test("ingame: the plugin's own words for where the game is are the ones the menu asks for", () => {
  const cpp = fs.readFileSync(path.join(__dirname, "../bakkesmod/src/plugin.cpp"), "utf8");
  const words = [...cpp.matchAll(/case Where::\w+: return "([\w-]+)";/g)].map((m) => m[1]);
  assert.ok(words.includes("offline-match"));
  const scene = fs.readFileSync(path.join(__dirname, "../core/plugins/ingame/scene.js"), "utf8");
  for (const [, w] of scene.matchAll(/s\.where === "([\w-]+)"/g)) assert.ok(words.includes(w), `"${w}" is never said by the plugin`);
});

test("ingame: every text field can be written with a controller", () => {
  const src = read("pad.js");
  // each language's letters are all there, and nothing twice on one page
  const pages = [...src.matchAll(/\["1234567890", "([^"]+)", "([^"]+)", "([^"]+)"\]/g)].map((m) => m.slice(1).join(""));
  assert.equal(pages.length, 2);
  for (const p of pages) {
    for (const c of "abcdefghijklmnopqrstuvwxyz.-_") assert.ok(p.includes(c), c);
    assert.equal(new Set(p).size, p.length);
  }
  for (const c of "äöü") assert.ok(pages[0].includes(c));
});

test("ingame: sliders take whole steps inside their ends, colours survive hue, saturation and brightness", () => {
  const was = { RLC: globalThis.RLC, window: globalThis.window, document: globalThis.document };
  const quiet = { addEventListener() {}, append() {} };
  try {
    globalThis.window = quiet;
    globalThis.document = quiet;
    globalThis.RLC = { shell: { root: quiet, overlays: { root: quiet }, picker: {} } };
    const ig = { h() {}, L: (de, en) => ({ de, en }), t: (x) => x };
    require("../core/plugins/ingame/ui/fields.js")({ ig, input: {}, focus: {} });
    const el = { min: "810", max: "1650", step: "5" };
    assert.deepEqual([-3, 0, 0.5, 0.503, 1, 9].map((x) => ig.valueAt(x, el)), ["810", "810", "1230", "1235", "1650", "1650"]);
    assert.equal(ig.valueAt(0.33, { min: "0", max: "1", step: "0.1" }), "0.3");
    for (const hex of ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#ffff00"]) assert.equal(ig.toHex(ig.toHsv(hex)), hex);
    for (const hex of ig.PAINT) {
      const back = ig.toHex(ig.toHsv(hex));
      for (const i of [1, 3, 5]) assert.ok(Math.abs(parseInt(hex.slice(i, i + 2), 16) - parseInt(back.slice(i, i + 2), 16)) <= 4, hex + " " + back);
    }
  } finally {
    Object.assign(globalThis, was);
  }
});

test("ingame: the keyboard on the screen only when it is switched on", () => {
  const def = require("../core/plugins/ingame/plugin.json").settings.find((s) => s.key === "screenKeys");
  assert.equal(def.default, false);
  assert.match(read("pad.js"), /settings\.get\("screenKeys"\) !== true\) return/);
});

test("ingame: another topic of the settings starts without the search of the one before", () => {
  const h = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids });
  let def, shown;
  const ig = {
    h,
    L: (de, en) => ({ de, en }),
    t: (x) => (x && x.en) || String(x),
    text: (x) => x,
    own: (_, d) => (def = d),
    listDetail: (o) => ((shown = o), { list: null, detail: null }),
    scroll: () => null,
  };
  const RLC = { events: { on() {} }, state: {}, shell: { tabs: new Map() }, settings: {} };
  // the menu's files find the hub in the window
  const file = { exports: /** @type {any} */ (null) };
  new Function("module", "RLC", read("p-settings.js"))(file, RLC);
  file.exports({ ig, icon: () => null, ui: {}, focus: {} });

  const v = [{ owner: "menu-music", info: {}, settings: [{ key: "volume", type: "number", label: "Volume", value: 5, available: true }] }];
  const page = { part: "rl", sub: null, draw() {} };
  const see = (part) => {
    page.part = part;
    const sig = def.sig(v, part);
    return { sig: JSON.stringify(sig), field: def.view(v, part, page).tools };
  };
  see("rl").field.attrs.oninput({ target: { value: "volume" } });
  assert.equal(see("rl").field.attrs.value, "volume", "drawn again on the same topic: the search stays");
  assert.equal(shown.id, "set/find");
  assert.deepEqual(shown.items.filter((x) => x.kind === "set").map((x) => x.id), ["menu-music/volume"]);
  const next = see("hub");
  assert.equal(next.field.attrs.value, "");
  assert.equal(shown.id, "set/hub", "the topic itself, not the results");
  assert.equal(see("hub").sig, next.sig, "nothing left to draw a second time");
  assert.equal(see("rl").field.attrs.value, "", "and it does not come back");
});
