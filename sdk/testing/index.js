"use strict";

/**
 * Test helpers for BoostHub plugins: run your main.js and ui.js under plain `node --test`, without the game.
 *
 *   const { loadMain, loadWindow } = require("<BoostHub repo>/sdk/testing");
 *
 *   const main = loadMain(path.join(__dirname, "..", "my-plugin"));          // runs main.js with a fake ctx
 *   const state = main.newCareer();                                         // a small fake career
 *   main.emit("game:day-advanced", { state });
 *   assert.equal(await main.invoke("stats"), ...);
 *
 *   const win = loadWindow(path.join(__dirname, "..", "my-plugin"), { snapshot: main.snapshot(state) });
 *   const page = win.render("my-plugin.main");                              // draws a tab, returns its element
 *   win.click(win.byKey(page, "my-plugin/")[0]);
 *   win.restore();
 *
 * The fakes are small on purpose: they record what your plugin registers and asks for, and they use the core's
 * real settings validation, save store and UI kit. The game itself is not there: hooks are recorded, not called
 * by a game (call them yourself with main.hook(id)). Set BOOSTHUB_CORE (or opts.core) to the core folder when
 * this file is not inside the BoostHub repository.
 */

const fs = require("fs");
const path = require("path");
const { install, byKey, text } = require("./fake-dom");

const CORE = process.env.BOOSTHUB_CORE || path.join(__dirname, "..", "..", "core");

/** @param {string} [core] */
function coreParts(core) {
  const dir = core || CORE;
  return {
    validateManifest: require(path.join(dir, "kernel", "manifest.js")).validateManifest,
    SaveStore: require(path.join(dir, "kernel", "storage.js")).SaveStore,
    settingsLib: require(path.join(dir, "kernel", "settings.js")),
    dom: require(path.join(dir, "renderer", "dom.js")),
    createKit: require(path.join(dir, "renderer", "kit.js")).createKit,
    createFormat: require(path.join(dir, "renderer", "format.js")).createFormat,
    semver: require(path.join(dir, "kernel", "semver.js")),
    creators: require(path.join(dir, "kernel", "creators.js")),
  };
}

/** @param {string} dir */
function readManifest(dir, core) {
  const raw = JSON.parse(fs.readFileSync(path.join(dir, "plugin.json"), "utf8").replace(/^﻿/, ""));
  const { manifest, errors } = core.validateManifest(raw);
  if (errors.length) throw new Error(`plugin.json: ${errors.join("; ")}`);
  return manifest;
}

/** a text in German (the default) or English: { de, en } -> string */
function textIn(/** @type {any} */ x, /** @type {string} */ lang, /** @type {any} */ vars) {
  let s = x && typeof x === "object" ? x[lang] ?? x.en ?? Object.values(x)[0] ?? "" : String(x ?? "");
  if (vars) s = String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return String(s);
}

/** a small fake career: enough for most plugins; pass your own fields to change it */
function newCareer(/** @type {any} */ extra = {}) {
  return {
    mode: "player",
    currentDate: "2026-01-01",
    nextId: 1000,
    userTeamId: 1,
    userPlayerId: 10,
    teams: [
      { id: 1, name: "Your Team", budget: 100000 },
      { id: 2, name: "Rivals", budget: 100000 },
    ],
    players: [
      { id: 10, name: "You", teamId: 1, rating: 70, morale: 72 },
      { id: 11, name: "Mate", teamId: 1, rating: 68, morale: 72 },
      { id: 20, name: "Other", teamId: 2, rating: 71, morale: 72 },
    ],
    wallet: { balance: 5000 },
    inbox: [],
    news: [],
    social: { posts: [] },
    ...extra,
  };
}

/**
 * Run a plugin's main.js with a fake ctx.
 * @param {string} dir the plugin folder
 * @param {{ core?: string, language?: string, careerType?: "player"|"manager", state?: any, coreSettings?: Record<string, any> }} [opts]
 */
function loadMain(dir, opts = {}) {
  const core = coreParts(opts.core);
  const m = readManifest(dir, core);
  const id = m.id;
  /** @type {Map<string, Function[]>} */
  const listeners = new Map();
  /** @type {Map<string, { fn: Function, duringMatch: boolean }>} */
  const actions = new Map();
  /** @type {{ id: string, kind: string, fn: Function, opts: any }[]} */
  const hooks = [];
  /** @type {{ name: string, data: any }[]} */
  const pushed = [];
  /** @type {Function[]} */
  const snapshotFns = [];
  const logs = /** @type {{ level: string, msg: string }[]} */ ([]);
  const services = new Map();
  /** @type {Record<string, any[]>} */
  const career = { mail: [], news: [], post: [], money: [], remember: [], modify: [] };
  let current = opts.state || null;
  let globalData = {};

  // settings: the core's own validation, global values here, career values in the save like the real core
  const defs = new Map(m.settings.map((/** @type {any} */ s) => [s.key, core.settingsLib.normalise(s)]));
  /** @type {Record<string, any>} */
  const globalValues = {};
  const settings = {
    get(/** @type {string} */ key, /** @type {any} */ state) {
      const d = defs.get(key);
      if (!d) throw new Error(`unknown setting ${id}.${key}`);
      const s = state || current;
      const v = d.scope === "save" ? s && s.rlcCore && s.rlcCore.settings && s.rlcCore.settings[id] && s.rlcCore.settings[id][key] : globalValues[key];
      return v === undefined ? d.default : v;
    },
    set(/** @type {string} */ key, /** @type {any} */ value, /** @type {any} */ state) {
      const d = defs.get(key);
      if (!d) throw new Error(`unknown setting ${id}.${key}`);
      const v = core.settingsLib.validate(d, value);
      const before = settings.get(key, state);
      if (d.scope === "save") {
        const s = state || current;
        if (!s) throw new Error(`"${key}" is a career setting: load a career first`);
        s.rlcCore = s.rlcCore || { v: 1, settings: {}, plugins: {} };
        s.rlcCore.settings = s.rlcCore.settings || {};
        (s.rlcCore.settings[id] = s.rlcCore.settings[id] || {})[key] = v;
      } else globalValues[key] = v;
      emit(`settings:changed:${id}`, { key, value: v, before });
      return v;
    },
    all: (/** @type {any} */ state) => Object.fromEntries([...defs.keys()].map((k) => [k, settings.get(k, state)])),
    define: (/** @type {any[]} */ list) => list.forEach((s) => defs.set(s.key, core.settingsLib.normalise(s))),
    onChange: (/** @type {Function} */ fn) => on(`settings:changed:${id}`, fn),
    /** a core setting (read only): opts.coreSettings, e.g. { lite: true } */
    core: (/** @type {string} */ key) => (opts.coreSettings || {})[key],
  };

  const on = (/** @type {string} */ name, /** @type {Function} */ fn) => {
    const list = listeners.get(name) || [];
    list.push(fn);
    listeners.set(name, list);
    return () => listeners.set(name, (listeners.get(name) || []).filter((f) => f !== fn));
  };
  /** send an event to the plugin, like the core does (errors are thrown, so a test sees them) */
  function emit(/** @type {string} */ name, /** @type {any} */ payload) {
    if (payload && payload.state) current = payload.state;
    if (name === "game:career-closed") current = null;
    for (const fn of [...(listeners.get(name) || [])]) fn(payload, name);
  }

  let store = /** @type {any} */ (null);
  const log = (/** @type {string} */ level) => (/** @type {any[]} */ ...p) => logs.push({ level, msg: p.map((x) => (x instanceof Error ? x.message : typeof x === "string" ? x : JSON.stringify(x))).join(" ") });
  const typeOf = (/** @type {any} */ s) => (s ? (s.mode === "player" ? "player" : "manager") : null);
  const runsFor = (/** @type {any} */ s) => !typeOf(s) || m.careers.includes(/** @type {any} */ (typeOf(s)));

  const ctx = {
    id,
    manifest: m,
    dir,
    version: m.version,
    core: { version: "0.0.0-test", gameVersion: "0.0.0-test" },
    log: { debug: log("debug"), info: log("info"), warn: log("warn"), error: log("error") },
    events: { on, once: (/** @type {string} */ n, /** @type {Function} */ fn) => { const off = on(n, (/** @type {any[]} */ ...a) => { off(); fn(...a); }); return off; }, emit },
    hooks: {
      around: (/** @type {string} */ h, /** @type {Function} */ fn, /** @type {any} */ o) => (hooks.push({ id: h, kind: "around", fn, opts: o }), () => {}),
      before: (/** @type {string} */ h, /** @type {Function} */ fn, /** @type {any} */ o) => (hooks.push({ id: h, kind: "before", fn, opts: o }), () => {}),
      after: (/** @type {string} */ h, /** @type {Function} */ fn, /** @type {any} */ o) => (hooks.push({ id: h, kind: "after", fn, opts: o }), () => {}),
      has: () => true,
      canonical: (/** @type {string} */ h) => h,
    },
    settings,
    store: {
      define(/** @type {any} */ schema) {
        store = new core.SaveStore(id, schema);
        return store;
      },
      get: (/** @type {any} */ s) => (store = store || new core.SaveStore(id, {})).get(s || current),
      has: (/** @type {any} */ s) => (store = store || new core.SaveStore(id, {})).has(s || current),
    },
    get data() {
      return { get: () => globalData, load: () => globalData, save() {}, saveNow() {} };
    },
    services: {
      provide(/** @type {string} */ name, /** @type {any} */ impl) {
        if (!m.provides.includes(name)) throw new Error(`add "${name}" to "provides" in plugin.json first`);
        services.set(name, impl);
      },
      get: (/** @type {string} */ name) => services.get(name) || null,
      has: (/** @type {string} */ name) => services.has(name),
    },
    actions: {
      register: (/** @type {string} */ name, /** @type {Function} */ fn, /** @type {any} */ o) => actions.set(name, { fn, duringMatch: !!(o && o.duringMatch) }),
    },
    ui: {
      push: (/** @type {string} */ name, /** @type {any} */ data) => pushed.push({ name, data }),
      snapshot: (/** @type {Function} */ fn) => (snapshotFns.push(fn), () => {}),
    },
    game: {
      state: () => current,
      careerType: (/** @type {any} */ s) => typeOf(s || current),
      runsFor,
      save: () => true,
      get: () => undefined,
      set() {},
      scopes: () => [],
      language: () => opts.language || "de",
      matchRunning: () => false,
    },
    career: fakeCareer(() => current, career, core, id),
  };

  const file = m.main ? path.join(dir, m.main) : null;
  let instance = null;
  if (file) {
    delete require.cache[require.resolve(file)];
    const mod = require(file);
    const activate = typeof mod === "function" ? mod : mod && mod.activate;
    instance = activate ? activate(ctx) : mod;
  }

  return {
    ctx,
    manifest: m,
    instance,
    hooks,
    pushed,
    logs,
    services,
    /** what the plugin wrote through ctx.career: { mail, news, post, money, remember, modify } */
    career,
    /** a fresh fake career, loaded (game:career-loaded is sent) */
    newCareer(/** @type {any} */ extra) {
      const state = newCareer({ mode: opts.careerType === "manager" ? "manager" : "player", ...extra });
      emit("game:career-loaded", { state, type: typeOf(state) });
      return state;
    },
    emit,
    /** call one of the plugin's actions like the window does */
    async invoke(/** @type {string} */ name, /** @type {any} */ payload) {
      const a = actions.get(name);
      if (!a) throw new Error(`unknown action ${id}.${name}`);
      return JSON.parse(JSON.stringify((await a.fn(payload)) ?? null));
    },
    actions: () => [...actions.keys()],
    /** the plugin's part of the snapshot for a career (what ctx.snapshot() gives in the window) */
    snapshot(/** @type {any} */ state) {
      const s = state || current;
      if (!s || !runsFor(s)) return null;
      let out = null;
      for (const fn of snapshotFns) {
        const v = fn(s);
        if (v !== undefined) out = v;
      }
      return out === null ? null : JSON.parse(JSON.stringify(out));
    },
    /** run the plugin's handlers of one hook: around(next) or after(result, args) / before(...args) */
    hook(/** @type {string} */ hookId, /** @type {Function} */ original, /** @type {any[]} */ ...args) {
      const mine = hooks.filter((x) => x.id === hookId).sort((a, b) => ((b.opts && b.opts.priority) || 0) - ((a.opts && a.opts.priority) || 0));
      const call = (/** @type {number} */ i, /** @type {any[]} */ a) => {
        if (i >= mine.length) return original(...a);
        const x = mine[i];
        if (x.kind === "around") return x.fn((/** @type {any[]} */ ...n) => call(i + 1, n), ...a);
        if (x.kind === "before") {
          x.fn(...a);
          return call(i + 1, a);
        }
        const r = call(i + 1, a);
        const out = x.fn(r, a);
        return out === undefined ? r : out;
      };
      return call(0, args);
    },
    settings,
  };
}

/** ctx.career that records what a plugin writes, on a fake career */
function fakeCareer(/** @type {() => any} */ cur, /** @type {Record<string, any[]>} */ rec, /** @type {any} */ core, /** @type {string} */ owner = "") {
  const st = (/** @type {any} */ s) => s || cur();
  /** @type {Record<string, any>} */
  const cond = {};
  /** @type {Record<string, any>} */
  const rel = {};
  /** @type {any[]} */
  const timeline = [];
  /** @type {any[]} the wallet book (a player career's money of every plugin; here: this plugin's) */
  const book = [];
  const c = {
    isPlayer: (/** @type {any} */ s) => !!st(s) && st(s).mode === "player",
    team: (/** @type {any} */ s, /** @type {any} */ i) => ((st(s) || {}).teams || []).find((/** @type {any} */ x) => x.id === (i == null ? st(s).userTeamId : i)) || null,
    player: (/** @type {any} */ s, /** @type {any} */ i) => ((st(s) || {}).players || []).find((/** @type {any} */ x) => x.id === (i == null ? st(s).userPlayerId : i)) || null,
    squad: (/** @type {any} */ s) => ((st(s) || {}).players || []).filter((/** @type {any} */ p) => p.teamId === st(s).userTeamId),
    mail: (/** @type {any} */ msg) => (rec.mail.push(msg), true),
    news: (/** @type {any} */ n) => (rec.news.push(n), true),
    post: (/** @type {any} */ p) => (rec.post.push(p), true),
    money(/** @type {number} */ amount, /** @type {string} */ note, /** @type {any} */ s) {
      const state = st(s);
      if (!state || !amount) return false;
      state.wallet = state.wallet || { balance: 0 };
      if (amount < 0 && state.wallet.balance + amount < 0) return false;
      state.wallet.balance += amount;
      rec.money.push({ amount, note });
      if (state.mode === "player") book.unshift({ d: state.currentDate || null, a: amount, note: String(note || ""), by: owner });
      return true;
    },
    walletBook: (/** @type {any} */ q = {}) => book.filter((e) => (q.by == null || e.by === q.by) && (q.not == null || e.by !== q.not)).slice(0, q.limit || undefined),
    morale: (/** @type {any} */ p, /** @type {number} */ d) => {
      if (p) p.morale = Math.max(0, Math.min(100, (p.morale ?? 72) + d));
    },
    rand: (/** @type {string} */ key) => {
      let h = 2166136261;
      for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
      return () => {
        h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
        return (h % 100000) / 100000;
      };
    },
    condition: (/** @type {any} */ p) => (cond[p.id] = cond[p.id] || { fitness: 100, mind: 70, fatigue: 0 }),
    peekCondition: (/** @type {any} */ p) => ({ ...(cond[p.id] || { fitness: 100, mind: 70, fatigue: 0 }) }),
    nudge(/** @type {any} */ p, /** @type {any} */ ch) {
      const x = c.condition(p);
      for (const [k, d] of Object.entries(ch || {})) if (k in x) x[k] = Math.max(0, Math.min(100, x[k] + Number(d)));
      return x;
    },
    relation: (/** @type {any} */ a, /** @type {any} */ b) => (rel[`${a}>${b}`] = rel[`${a}>${b}`] || { score: 0, why: [] }),
    score: (/** @type {any} */ a, /** @type {any} */ b) => (rel[`${a}>${b}`] ? rel[`${a}>${b}`].score : 0),
    relate(/** @type {any} */ a, /** @type {any} */ b, /** @type {number} */ d, /** @type {string} */ why) {
      const r = c.relation(a, b);
      r.score = Math.max(-100, Math.min(100, r.score + d));
      if (why) r.why.unshift({ date: (cur() || {}).currentDate, d, why });
      return r;
    },
    relations: () => Object.entries(rel).map(([k, r]) => ({ from: k.split(">")[0], to: k.split(">")[1], score: r.score, why: r.why })),
    remember(/** @type {any} */ e) {
      const item = { date: (cur() || {}).currentDate, by: "test", ...e };
      timeline.unshift(item);
      rec.remember.push(item);
      return item;
    },
    memory: (/** @type {any} */ q = {}) => timeline.filter((e) => !q.type || [].concat(q.type).includes(e.type)).slice(0, q.limit || undefined),
    modify: (/** @type {string} */ kind, /** @type {Function} */ fn, /** @type {string} */ label) => (rec.modify.push({ kind, fn, label }), () => {}),
    explainRating: () => [],
    /** the core's real creator roster (core/data/creators.json) */
    creators: (() => {
      const r = core.creators.loadRoster();
      return new core.creators.Roster(r.list, r.warnings);
    })(),
  };
  return c;
}

/**
 * Run a plugin's window files (ui.js ...) with a fake window ctx and a fake DOM.
 * @param {string} dir the plugin folder
 * @param {{ core?: string, language?: "de"|"en", snapshot?: any, invoke?: (action: string, payload: any) => any, settings?: Record<string, any> }} [opts]
 */
function loadWindow(dir, opts = {}) {
  const core = coreParts(opts.core);
  const m = readManifest(dir, core);
  const dom = install();
  const lang = opts.language || "de";
  /** text keys: the few core keys the kit uses, plus what the plugin adds with ctx.i18n.add */
  /** @type {Record<string, Record<string, string>>} */
  const words = { de: { "core.back": "Zurück", "core.close": "Schliessen" }, en: { "core.back": "Back", "core.close": "Close" } };
  const t = (/** @type {any} */ x, /** @type {any} */ vars) => (typeof x === "string" && words[lang] && words[lang][x] != null ? textIn(words[lang][x], lang, vars) : textIn(x, lang, vars));
  const sections = new Map();
  const tabs = new Map();
  const cards = new Map();
  const headerItems = new Map();
  const toasts = /** @type {{ message: string, kind?: string }[]} */ ([]);
  const overlays = /** @type {any[]} */ ([]);
  const notes = /** @type {any[]} */ ([]);
  const backs = /** @type {Function[]} */ ([]);
  const logs = /** @type {{ level: string, msg: string }[]} */ ([]);
  const settingValues = { ...(opts.settings || {}) };
  /** @type {{ name: string, fn: Function }[]} what ctx.on listens to */
  const pushes = [];
  /** @type {{ name: string, fn: Function }[]} what ctx.events listens to (win.emit) */
  const listeners = [];
  let page = /** @type {string|null} */ (null);
  let lastCleanup = /** @type {Function|null} */ (null);
  let snap = opts.snapshot === undefined ? null : opts.snapshot;
  const fmt = core.createFormat(() => null);
  const add = (/** @type {Map<string, any>} */ map) => (/** @type {any} */ def) => {
    if (!def || !def.id) throw new Error('"id" is required');
    map.set(def.id, def);
    return () => map.delete(def.id);
  };
  /** @type {any} */
  const ui = {
    addSection: add(sections),
    addTab: add(tabs),
    addPage: add(tabs),
    addHomeCard: add(cards),
    addHeaderItem: add(headerItems),
    addMenuItem: () => () => {},
    setContextHints() {},
    holdInput() {},
    onBack: (/** @type {Function} */ fn) => (backs.push(fn), () => {}),
    
    overlay(/** @type {any} */ def) {
      const body = dom.document.createElement("div");
      const handle = { el: body, box: body, body, foot: body, def, closed: false, value: undefined, close(/** @type {any} */ v) { handle.closed = true; handle.value = v; if (def.onClose) def.onClose(v === undefined ? null : v); }, update() { body.textContent = ""; if (def.render) def.render(body, handle); } };
      if (def.render) def.render(body, handle);
      overlays.push(handle);
      return handle;
    },
    /** answers with opts.choose(def) when given, else the first option */
    choice: async (/** @type {any} */ def) => {
      overlays.push({ def, choice: true });
      return /** @type {any} */ (opts).choose ? /** @type {any} */ (opts).choose(def) : def.options && def.options[0] ? def.options[0].value : null;
    },
    notify: (/** @type {any} */ def) => (notes.push(def), { close() {} }),
    toast: (/** @type {string} */ message, /** @type {string} */ kind) => toasts.push({ message, kind }),
    money: (/** @type {number} */ n, /** @type {any} */ o) => fmt.money(n, o),
    number: (/** @type {number} */ n) => fmt.number(n),
    asset: (/** @type {string} */ f) => `file:///core/assets/${f}`,
    picture: () => null,
    addStyle: () => () => {},
    select: (/** @type {string} */ id) => {
      page = id;
    },
    selectSection() {},
    open: (/** @type {string} */ id) => {
      page = id || null;
    },
    close: () => {
      page = null;
    },
    toggle() {},
    update() {},
    refresh() {},
    activeTab: () => (page ? tabs.get(page) || null : null),
    homeCards: () => [...cards.values()],
    get isOpen() {
      return !!page;
    },
    get page() {
      return page;
    },
    overlayOpen: false,
  };
  ui.empty = (/** @type {any} */ def) => {
    const d = typeof def === "string" || (def && (def.de || def.en)) ? { text: def } : def || {};
    return core.dom.h("div", { class: "rlc-empty" }, d.title ? core.dom.h("b", null, t(d.title)) : null, d.text ? core.dom.h("span", null, t(d.text)) : null);
  };
  ui.kit = core.createKit({ t, empty: ui.empty, page: () => page, select: ui.select, onBack: ui.onBack, choice: ui.choice });

  const ctx = {
    id: m.id,
    info: { name: m.name, version: m.version, careers: m.careers, base: `file:///plugins/${m.id}` },
    log: Object.fromEntries(["debug", "info", "warn", "error"].map((level) => [level, (/** @type {any[]} */ ...p) => logs.push({ level, msg: p.join(" ") })])),
    t,
    dom: core.dom,
    icon: (/** @type {string} */ name) => core.dom.h("svg", { "data-icon": name }),
    game: {
      has: () => false,
      get: () => undefined,
      set() {},
      snapshot: () => ({ rlcCore: { plugins: snap == null ? {} : { [m.id]: snap } } }),
      render() {},
      refresh: async () => {},
      sendKey() {},
      names: () => [],
    },
    input: {},
    focus: { pushModal: () => () => {}, onMark: () => () => {} },
    events: {
      on: (/** @type {string} */ name, /** @type {Function} */ fn) => {
        const x = { name, fn };
        listeners.push(x);
        return () => void (listeners.includes(x) && listeners.splice(listeners.indexOf(x), 1));
      },
      emit() {},
    },
    on: (/** @type {string} */ name, /** @type {Function} */ fn) => {
      const x = { name, fn };
      pushes.push(x);
      return () => void pushes.splice(pushes.indexOf(x), 1);
    },
    invoke: async (/** @type {string} */ action, /** @type {any} */ payload) => {
      if (!opts.invoke) throw new Error(`no invoke handler for "${action}" (pass opts.invoke)`);
      return opts.invoke(action, payload);
    },
    asset: (/** @type {string} */ f) => `file:///plugins/${m.id}/${f}`,
    snapshot: () => (snap == null ? null : snap),
    hooks: { around: () => () => {}, before: () => () => {}, after: () => () => {} },
    settings: {
      get: (/** @type {string} */ key) => {
        if (key in settingValues) return settingValues[key];
        const d = m.settings.find((/** @type {any} */ s) => s.key === key);
        return d ? core.settingsLib.normalise(d).default : undefined;
      },
      set: async (/** @type {string} */ key, /** @type {any} */ value) => (settingValues[key] = value),
    },
    ui,
    i18n: {
      add(/** @type {any} */ dicts) {
        for (const [l, w] of Object.entries(dicts || {})) words[l] = Object.assign(words[l] || {}, w);
      },
      language: () => lang,
      onChange: () => () => {},
    },
  };

  for (const f of m.renderer) {
    const file = path.join(dir, f);
    delete require.cache[require.resolve(file)];
    const mod = require(file);
    const entry = typeof mod === "function" ? mod : mod && mod.activate;
    if (typeof entry === "function") entry(ctx);
  }

  /** @type {any} */
  let lastHead = null;
  return {
    ctx,
    manifest: m,
    /** what the open page put into its head with api.head (kicker, title, sub, center, action), or null */
    get head() {
      return lastHead;
    },
    sections,
    tabs,
    cards,
    headerItems,
    toasts,
    overlays,
    notes,
    logs,
    get page() {
      return page;
    },
    /** send the window what the main part pushes with ctx.ui.push(name, data) */
    push(/** @type {string} */ name, /** @type {any} */ data) {
      pushes.filter((x) => x.name === name).forEach((x) => x.fn(data));
    },
    /** send an event the window's plugins hear with ctx.events.on ("game:career-loaded", ...) */
    emit(/** @type {string} */ name, /** @type {any} */ payload) {
      listeners.filter((x) => x.name === name).forEach((x) => x.fn(payload));
    },
    /** change what ctx.snapshot() gives */
    setSnapshot(/** @type {any} */ v) {
      snap = v;
    },
    /** draw a tab like the shell does; returns the page element (call its cleanup with win.leave()) */
    render(/** @type {string} */ tabId) {
      const tab = tabs.get(tabId);
      if (!tab) throw new Error(`no tab "${tabId}" (has: ${[...tabs.keys()].join(", ")})`);
      if (lastCleanup) lastCleanup();
      page = tabId;
      const el = dom.document.createElement("div");
      // api.head: what the shell puts into the page head lands in a block at the top of the page here, so tests find
      // its buttons (byKey) and its texts like the rest of the page; win.head holds what was given last
      const head = (/** @type {any} */ def) => {
        if (!def) return;
        lastHead = { ...(lastHead && lastHead.tab === tabId ? lastHead : { tab: tabId }), ...def };
        let box = [...el.children].find((c) => c.classList && c.classList.contains("rlc-test-head"));
        if (!box) {
          box = dom.document.createElement("div");
          box.className = "rlc-test-head";
          el.insertBefore(box, el.firstChild);
        }
        while (box.firstChild) box.removeChild(box.firstChild);
        const d = lastHead;
        for (const k of ["kicker", "title", "sub"]) if (d[k] != null && d[k] !== false && !(d[k] && d[k].nodeType)) box.append(core.dom.h("p", { class: "rlc-test-head-" + k }, t(d[k])));
        for (const k of ["center", "action"]) for (const n of Array.isArray(d[k]) ? d[k] : [d[k]]) if (n && n.nodeType) box.append(n);
      };
      lastHead = null;
      const out = tab.render(el, { id: tabId, h: core.dom.h, icon: ctx.icon, t, refresh() {}, toast: ui.toast, close: ui.close, select: ui.select, head });
      lastCleanup = typeof out === "function" ? out : null;
      return el;
    },
    /** leave the open tab (runs its cleanup) */
    leave() {
      page = null;
      if (lastCleanup) lastCleanup();
      lastCleanup = null;
    },
    /** draw a home card's popup */
    renderCard(/** @type {string} */ id) {
      const c = cards.get(id);
      if (!c) throw new Error(`no home card "${id}"`);
      const el = dom.document.createElement("div");
      c.render(el, { close() {} });
      return el;
    },
    /** press "back" (○ / Esc): true when the plugin used it */
    back: () => backs.some((fn) => fn("keyboard") === true),
    click: (/** @type {any} */ el) => el.click(),
    byKey,
    text,
    restore: () => dom.restore(),
  };
}

module.exports = { loadMain, loadWindow, newCareer, byKey, text };
