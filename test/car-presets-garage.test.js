"use strict";

// car-presets: the garage shows the car you really drive (the active preset over your own setup, the real body)
// and every setting of every preset at a glance. Plain Node: a fake DOM, no game, no Rocket League, no processes.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const LOOK = require("../core/plugins/car-presets/look");
const model = require("../core/plugins/car-presets/model");
const { install, byKey, text } = require("../sdk/testing/fake-dom");
const DOM = require("../core/renderer/dom");

const PLUGIN = path.join(__dirname, "..", "core", "plugins", "car-presets");

const LISTS = {
  body: [[23, "Octane"], [4284, "Fennec"]],
  decal: [[100, "Flames", 0], [101, "Octane Stripes", 23]],
  wheels: [[1580, "Zomba"], [376, "OEM"]],
  boost: [[32, "Standard"], [12968, "Dev Boost"]],
  antenna: [[1, "8-Ball"]],
  topper: [[5, "Halo"]],
  finish: [[270, "Matte"], [271, "Pearl"]],
  engine: [[7, "Thunder"]],
  trail: [[3224, "Laser Wave"]],
  goal: [[50, "Fireworks"]],
  anthem: [[9, "Anthem"]],
};
const PAINTS = ["None", "Crimson", "Lime", "Black", "Sky Blue", "Cobalt", "Burnt Sienna", "Forest Green", "Purple", "Pink", "Orange", "Grey", "Titanium White", "Saffron", "Gold", "Rose Gold", "White Gold", "Onyx", "Platinum"];

// ------------------------------------------------------------------ look.js: what the car wears

test("garage: every slot says what the car wears in a match and where it comes from", () => {
  const preset = { name: "P", items: { body: { id: 4284, paint: 0 }, wheels: { id: 1580, paint: 12 } }, orange: { wheels: { id: 376, paint: 0 } }, colors: null };
  const own = { blue: { items: { boost: { id: 12968, paint: 1 }, wheels: { id: 376, paint: 0 } } } };
  const worn = LOOK.wornItems(preset, { side: "blue", own, drivenBody: 23 });
  const by = Object.fromEntries(worn.map((w) => [w.key, w]));
  assert.deepEqual(worn.map((w) => w.key), LOOK.SLOT_ORDER, "every slot, in the garage's order");
  assert.deepEqual(by.body, { key: "body", id: 4284, paint: 0, from: "preset" });
  assert.deepEqual(by.wheels, { key: "wheels", id: 1580, paint: 12, from: "preset" }, "the preset goes over your own");
  assert.deepEqual(by.boost, { key: "boost", id: 12968, paint: 1, from: "own" }, "a free slot keeps your own item");
  assert.deepEqual(by.trail, { key: "trail", id: 0, paint: 0, from: "none" }, "nothing anywhere: Rocket League's default");

  // the orange team: its own wheels
  const orange = Object.fromEntries(LOOK.wornItems(preset, { side: "orange", own, drivenBody: 23 }).map((w) => [w.key, w]));
  assert.equal(orange.wheels.id, 376);

  // bodies switched off in the settings: the car of your Rocket League garage drives
  const off = LOOK.wornItems(preset, { side: "blue", own: null, drivenBody: 23, useBody: false, keys: ["body"] });
  assert.deepEqual(off, [{ key: "body", id: 23, paint: 0, from: "off" }]);
  // no body in the preset nor in your setup: the garage car
  assert.deepEqual(LOOK.wornItems({ items: {} }, { drivenBody: 4284, keys: ["body"] }), [{ key: "body", id: 4284, paint: 0, from: "garage" }]);
  // club colours bring the club's decal
  assert.equal(LOOK.wornItems({ items: { decal: { id: 100, paint: 0 } } }, { clubKit: { primary: "#ff0000" }, keys: ["decal"] })[0].from, "kit");
});

test("garage: the body decides between the 3D model and the body's picture", () => {
  assert.equal(LOOK.MODEL_BODY, 23);
  assert.equal(LOOK.modelFits(23), true, "the Octane: the model");
  assert.equal(LOOK.modelFits(0), true, "unknown: the Octane is the safest guess");
  assert.equal(LOOK.modelFits(4284), false, "the Fennec: its picture");
  // the body of the look follows the preset, your own setup, then the garage car
  assert.equal(LOOK.lookOf({ items: {} }, { drivenBody: 4284 }).bodyId, 4284);
  assert.equal(LOOK.lookOf({ items: { body: { id: 23, paint: 0 } } }, { drivenBody: 4284 }).bodyId, 23);
  assert.equal(LOOK.lookOf({ items: { body: { id: 23, paint: 0 } } }, { drivenBody: 4284, useBody: false }).bodyId, 4284);
});

test("garage: the teams' differences and the colours, field by field", () => {
  const p = model.cleanPreset({ name: "D", items: { wheels: { id: 1580, paint: 2 }, boost: { id: 32 } }, orange: { wheels: { id: 376, paint: 0 }, boost: { id: 0 } }, colors: { blue: "#2f6fe0" } }, 0, null);
  assert.deepEqual(LOOK.teamDiffs(p), [
    { key: "wheels", blue: { id: 1580, paint: 2 }, orange: { id: 376, paint: 0 } },
    { key: "boost", blue: { id: 32, paint: 0 }, orange: null },
  ]);
  assert.deepEqual(LOOK.teamDiffs({ items: {}, orange: null }), []);

  const own = { blue: { colors: { primary: "#010203", secondary: "#040506" } } };
  assert.deepEqual(LOOK.colourSheet(p, { own }), {
    blue: { hex: "#2f6fe0", from: "preset" },
    orange: { hex: "#010203", from: "own" },
    accent: { hex: "#040506", from: "own" },
  });
  assert.deepEqual(LOOK.colourSheet({ colors: null }, {}).orange, { hex: LOOK.TEAM_DEFAULT.orange, from: "default" });
  assert.deepEqual(LOOK.colourSheet(p, { clubKit: { primary: "#ff0000", secondary: "#00ff00" } }).accent, { hex: "#00ff00", from: "kit" });
});

// ------------------------------------------------------------------ the main part tells the window

function mainSetup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-cp-garage-"));
  const pushed = [];
  const actions = {};
  const itemIn = (list, id) => (LISTS[list] || []).find((x) => x[0] === id) || null;
  const vars = {
    locker: { SLOTS: model.FALLBACK_SLOTS, PAINTS, items: () => LISTS, itemIn, encode: (x) => "CODE:" + JSON.stringify(x), decode: () => null },
    LOCKER_READY: false,
    bmDataFile: (name) => path.join(dir, name),
    drivenBody: () => 4284,
  };
  const state = { mode: "player", teams: [{ id: 10, name: "Team Vitality", colors: ["#112233", "#ffffff"] }], players: [], userTeamId: 10 };
  const settings = { wear: true, clubKit: false, body: true, kickoff: true, importOld: true };
  let store = null;
  const { SaveStore } = require("../core/kernel/storage");
  const globalData = {};
  const ctx = {
    log: { info() {}, warn() {}, error() {}, debug() {} },
    hooks: { has: () => false, after() {}, around() {} },
    events: { on() {}, emit() {} },
    settings: { get: (k) => settings[k], set: (k, v) => (settings[k] = v) },
    store: { define: (schema) => (store = new SaveStore("car-presets", schema)), has: (s) => store.has(s) },
    data: { get: () => globalData, save() {} },
    actions: { register: (name, fn) => (actions[name] = fn) },
    ui: { push: (name, data) => pushed.push({ name, data }) },
    game: { state: () => state, get: (_scope, name) => vars[name], save() {} },
  };
  const out = require(path.join(PLUGIN, "main.js"))(ctx);
  return { actions, pushed, dispose: () => out && out.deactivate && out.deactivate() };
}

test("garage: a switched preset reaches the window at once, wherever it was switched", () => {
  const g = mainSetup();
  try {
    g.actions.save({ active: 0, presets: [{ name: "A", items: {} }, { name: "B", items: { body: { id: 4284, paint: 0 } } }] });
    g.pushed.length = 0;
    const v = g.actions.equip({ index: 1 });
    assert.equal(v.data.active, 1);
    const last = g.pushed.filter((x) => x.name === "presets").pop();
    assert.ok(last, "the window is told");
    assert.equal(last.data.kind, "changed");
    assert.equal(last.data.view.data.active, 1);
    assert.equal(last.data.view.drivenBody, 4284, "with the car of the garage");
  } finally {
    g.dispose();
  }
});

// ------------------------------------------------------------------ the window: the garage page

/** what the main part answers, as far as the garage page asks */
function windowSetup(opts = {}) {
  const presets = opts.presets || [
    { name: "Fennec Gold", items: { body: { id: 4284, paint: 0 }, wheels: { id: 1580, paint: 14 }, boost: { id: 12968, paint: 0 }, finish: { id: 270, paint: 0 } }, orange: { wheels: { id: 376, paint: 0 } }, colors: { blue: "#2f6fe0", accent: "#f2f2f0" } },
    { name: "Octane", items: { body: { id: 23, paint: 0 }, trail: { id: 3224, paint: 0 } }, orange: null, colors: null },
  ];
  const view = {
    career: true,
    data: { active: opts.active == null ? 0 : opts.active, presets },
    wear: true,
    clubKit: false,
    useBody: true,
    drivenBody: 23,
    lockerReady: false,
    ready: true,
    own: { blue: { items: { goal: { id: 50, paint: 0 } }, colors: null }, orange: null },
    club: { name: "Team Vitality", primary: "#112233", secondary: "#ffffff" },
  };
  const asked = [];
  const pictures = opts.pictures || {};
  const g = globalThis;
  const saved = {};
  for (const k of ["window", "requestAnimationFrame", "getComputedStyle", "IntersectionObserver"]) saved[k] = g[k];
  const dom = install();
  g.window = { addEventListener() {}, removeEventListener() {} };
  g.requestAnimationFrame = () => 0;
  g.getComputedStyle = () => ({ overflowY: "visible", paddingBottom: "0" });
  g.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  const lang = opts.language || "en";
  const t = (x, vars) => {
    let s = x && typeof x === "object" ? x[lang] ?? x.en : String(x ?? "");
    if (vars) s = String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return String(s);
  };
  const tabs = new Map();
  const cards = new Map();
  const on = {};
  // the window ctx, as far as the plugin's window files use it
  const ctx = {
    id: "car-presets",
    log: { debug() {}, info() {}, warn() {}, error() {} },
    t,
    dom: DOM,
    icon: (name) => DOM.h("svg", { "data-icon": name }),
    i18n: { add() {}, language: () => lang, onChange: () => () => {} },
    game: { get: () => undefined, snapshot: () => ({ career: { teams: [] } }) },
    hooks: { after: () => () => {} },
    on: (name, fn) => (on[name] = fn),
    invoke: async (action, p) => {
      asked.push([action, p]);
      if (action === "catalogue") {
        const slots = model.slotsFrom(null);
        const lists = {};
        for (const s of slots) lists[s.list] = LISTS[s.list] || [];
        return { ok: true, slots, lists, paints: PAINTS, max: 8, art: [], maybe: [] };
      }
      if (action === "state") return view;
      if (action === "pictures") return Object.fromEntries(p.ids.map((id) => [id, pictures[p.list + "-" + id] || null]));
      if (action === "bmState") return { enabled: false };
      if (action === "save") return { ...view, data: { active: p.active, presets: p.presets } };
      return null;
    },
    ui: {
      page: "car-presets.editor",
      addStyle() {},
      addTab: (d) => tabs.set(d.id, d),
      addHomeCard: (d) => cards.set(d.id, d),
      setContextHints() {},
      onBack() {},
      onAction() {},
      toast() {},
      select() {},
      choice: async () => null,
      overlay() {},
    },
  };
  for (const f of ["look.js", "stage.js", "ui.js"]) {
    const file = path.join(PLUGIN, f);
    delete require.cache[require.resolve(file)];
    require(file)(ctx);
  }
  let cleanup = null;
  const win = {
    /** draw the garage page (without a core head: the chips are on the page) */
    render() {
      const el = dom.document.createElement("div");
      cleanup = tabs.get("car-presets.editor").render(el, { head: null });
      return el;
    },
    card(id) {
      const el = dom.document.createElement("div");
      cards.get(id).render(el, { close() {} });
      return el;
    },
    push: (name, data) => on[name] && on[name](data),
    click: (el) => el.click(),
  };
  const restore = () => {
    if (typeof cleanup === "function") cleanup();
    dom.restore();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
  };
  return { win, view, asked, restore };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
/** the page's answers, then the pictures (asked in one batch 40 ms after the first wish) and their answers */
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await tick();
  await new Promise((r) => setTimeout(r, 60));
  for (let i = 0; i < n; i++) await tick();
}
const find = (el, cls) => el.all().filter((e) => e.classList && e.classList.contains(cls));

test("garage page: opens on the active preset and shows its real body, not the Octane", async () => {
  const { win, restore } = windowSetup({ active: 0, pictures: { "body-4284": "data:image/png;base64,FENNEC" } });
  try {
    const el = win.render();
    await settle(10);
    const body = find(el, "cp-body")[0];
    assert.ok(body.classList.contains("on"), "the body's picture shows");
    assert.ok(find(el, "cp-stage-car")[0].classList.contains("away"), "the Octane model steps aside");
    const pic = find(body, "cp-bodypic")[0];
    assert.equal(pic.getAttribute("data-pic"), "body-4284");
    assert.ok(pic.classList.contains("pic"), "Rocket League's picture of the Fennec");
    assert.match(text(body), /Fennec/);
    assert.match(text(el), /Fennec Gold/);
  } finally {
    restore();
  }
});

test("garage page: a body without a picture gets a clean placeholder in the car's colours", async () => {
  const { win, restore } = windowSetup({ active: 0, pictures: {} });
  try {
    const el = win.render();
    await settle(10);
    const pic = find(find(el, "cp-body")[0], "cp-bodypic")[0];
    assert.ok(pic.classList.contains("nopic"), "no picture: marked, no broken image");
    assert.ok(!pic.classList.contains("pic"));
    assert.match(pic.innerHTML, /<svg class="cp-sil"/, "our own drawing");
    assert.match(pic.innerHTML, /#2f6fe0/, "in the preset's blue");
    assert.equal(el.all().filter((e) => e.tagName && e.tagName.toLowerCase() === "img").length, 0, "no <img> that could break");
    assert.match(text(find(el, "cp-caption")[0]), /placeholder/);
  } finally {
    restore();
  }
});

test("garage page: the sheet lists every part the car wears, with paint, source, orange and colours", async () => {
  const { win, restore } = windowSetup({ active: 0, pictures: { "wheels-1580": "data:image/png;base64,ZOMBA" } });
  try {
    const el = win.render();
    await settle(10);
    const sheet = find(el, "cp-sheet")[0];
    const tiles = byKey(sheet, "cp/sh/");
    assert.equal(tiles.length, LOOK.SLOT_ORDER.length + 3, "every slot and the three colours");
    const tile = (k) => byKey(sheet, "cp/sh/" + k)[0];
    assert.match(text(tile("wheels")), /Zomba/);
    assert.match(text(tile("wheels")), /Gold/, "the paint by name");
    assert.match(text(tile("wheels")), /Orange: OEM/, "the orange team's wheels");
    assert.ok(find(tile("wheels"), "cp-pp")[0].classList.contains("pic"), "the wheels' picture");
    assert.match(text(tile("goal")), /Fireworks/, "your own goal explosion drives too");
    assert.match(text(tile("goal")), /your own/);
    assert.ok(tile("goal").classList.contains("dim"));
    assert.match(text(tile("trail")), /Default/);
    assert.ok(find(tile("trail"), "cp-pp")[0].innerHTML.includes("<svg"), "a part without anything: its glyph, a clean placeholder");
    assert.ok(find(tile("antenna"), "cp-pp")[0].classList.contains("nopic") || !find(tile("antenna"), "cp-pp")[0].classList.contains("pic"));
    assert.match(text(tile("col/blue")), /Blue/, "the swatch's name");
    assert.match(text(tile("col/orange")), /Rocket League's default/);
    assert.match(text(sheet), /What you drive in a match/);
  } finally {
    restore();
  }
});

test("garage page: all presets with every setting at a glance; picking one edits it, the Octane comes back in 3D", async () => {
  const { win, restore } = windowSetup({ active: 0, language: "de" });
  try {
    const el = win.render();
    await settle(10);
    win.click(byKey(el, "cp/ptab/all")[0]);
    await settle();
    const cards = byKey(el, "cp/ov/");
    assert.equal(cards.length, 2);
    const first = text(cards[0]);
    for (const s of ["Fennec Gold", "Aktiv", "Fennec", "Zomba", "Gold", "Dev Boost", "Matte", "Oranges Team", "OEM", "Blau", "Akzent", "Weiss"]) assert.ok(first.includes(s), `"${s}" in the first card: ${first}`);
    assert.ok(!first.includes("\u00df"), "Swiss spelling");
    assert.equal(find(cards[0], "cp-ov-cell").length, LOOK.SLOT_ORDER.length, "every slot, set or not");
    assert.match(text(cards[1]), /Laser Wave/);

    // a preset's chip tells everything too
    const chip = byKey(el, "cp/p/0")[0];
    assert.match(chip.getAttribute("title"), /Räder: Zomba \(Gold\)/);

    win.click(cards[1]);
    await settle();
    const body = find(el, "cp-body")[0];
    assert.ok(!body.classList.contains("on"), "the Octane: the model again");
    assert.ok(!find(el, "cp-stage-car")[0].classList.contains("away"));
    assert.match(text(find(el, "cp-sheet")[0]), /So fährt dieses Preset im Spiel/);
  } finally {
    restore();
  }
});

test("garage page: a preset switched elsewhere (the game's editor, another plugin) shows at once", async () => {
  const { win, view, restore } = windowSetup({ active: 1 });
  try {
    const el = win.render();
    await settle(10);
    assert.ok(!find(el, "cp-body")[0].classList.contains("on"), "the active Octane preset: the model");
    // the main part says: preset 0 (a Fennec) is active now
    win.push("presets", { kind: "changed", view: { ...view, data: { active: 0, presets: view.data.presets } } });
    await settle();
    assert.ok(find(el, "cp-body")[0].classList.contains("on"), "the Fennec's picture at once");
    assert.match(text(find(el, "cp-under")[0]), /Fennec Gold/);
    assert.match(text(find(el, "cp-sheet")[0]), /What you drive in a match/);
    // our own save coming back changes nothing on screen
    const before = text(el);
    win.push("presets", { kind: "changed", view: { ...view, data: { active: 0, presets: view.data.presets } } });
    assert.equal(text(el), before);
  } finally {
    restore();
  }
});

test("home card: your car with its real body and every part you drive", async () => {
  const { win, restore } = windowSetup({ active: 0, pictures: { "body-4284": "data:image/png;base64,FENNEC" } });
  try {
    const el = win.card("car-presets.home");
    await settle(10);
    const pic = find(el, "cp-bodypic")[0];
    assert.ok(pic && pic.classList.contains("pic"), "the Fennec's picture, not an Octane");
    const parts = find(el, "cp-hc-part");
    assert.deepEqual(parts.map((p) => text(p)), ["BodyFennec", "WheelsZomba", "BoostDev Boost", "Paint finishMatte", "Goal explosionFireworks"]);
    assert.ok(parts[4].classList.contains("dim"), "your own goal explosion, marked");
  } finally {
    restore();
  }
});

test("garage page: a new preset and one you change are the ones you drive, looking at one is not enough", async () => {
  // Sai6ix, 2026-12-26: "if i make a preset the second i try to go to freeplay it just resets to my actual car"
  const { win, asked, restore } = windowSetup({ active: 0 });
  const saved = async () => {
    await new Promise((r) => setTimeout(r, 500));
    return asked.filter(([a]) => a === "save").pop();
  };
  try {
    const el = win.render();
    await settle(10);
    win.click(byKey(el, "cp/p/1")[0]);
    await settle();
    assert.equal(await saved(), undefined, "only looked at");
    win.click(byKey(el, "cp/cat/colors")[0]);
    await settle();
    win.click(byKey(el, "cp/col/blue/").pop());
    const change = (await saved())[1];
    assert.equal(change.active, 1, "the changed one");
    assert.ok(change.presets[1].colors.blue);
    win.click(byKey(el, "cp/new")[0]);
    const added = (await saved())[1];
    assert.equal(added.presets.length, 3);
    assert.equal(added.active, 2, "the new one");
  } finally {
    restore();
  }
});

test("the garage in Rocket League: every way to build a preset makes it the active one", () => {
  const src = fs.readFileSync(path.join(PLUGIN, "..", "ingame", "ui", "p-garage.js"), "utf8");
  // a part, a colour, a new one, a copy (a code and a pro's look are made active by the main part)
  assert.equal(src.split("st.v.data.active = st.edit;").length - 1, 5, "with the Activate button");
});
