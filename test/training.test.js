"use strict";

/**
 * Training (core/plugins/training): the rules alone, then the plugin in a kernel with a small stand-in game and a
 * stand-in for our BakkesMod plugin's link: free play blocks into XP within the day's limit, Heatseeker results,
 * the record book and unlocks for the game's weekly drill, cheaper drills, the week's goals.
 * Nothing here starts Rocket League, RLBot or Python.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const M = require("../core/plugins/training/model");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");
const { validateManifest } = require("../core/kernel/manifest");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "training");
const plain = (v) => JSON.parse(JSON.stringify(v));

// ------------------------------------------------------------------ the rules

test("training manifest: valid, player career only, Swiss spelling everywhere", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  const { errors, warnings, manifest } = validateManifest(raw);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(manifest.careers, ["player"]);
  for (const s of raw.settings) assert.ok(s.label.de && s.label.en && s.section, `${s.key}: labels and a section`);
  const all = ["plugin.json", "main.js", "ui.js", "model.js", path.join("rlbot", "training_match.py"), path.join("rlbot", "heatseeker_bot.py"), "training.css"].map((f) => fs.readFileSync(path.join(PLUGIN_DIR, f), "utf8")).join("\n");
  assert.ok(!all.includes("ß"), "no ß anywhere");
});

test("training model: free play blocks from the plugin's running totals, a restart of the plugin starts the block again", () => {
  const min = 60000;
  let r = M.freeplayStep(null, { touches: 0, activeMs: 0 });
  assert.equal(r.blocks.length, 0);
  r = M.freeplayStep(r.fp, { touches: 20, activeMs: 4 * min });
  assert.equal(r.blocks.length, 0, "4 minutes: not yet");
  r = M.freeplayStep(r.fp, { touches: 40, activeMs: 11 * min });
  assert.equal(r.blocks.length, 2, "11 minutes: two blocks at once");
  assert.equal(r.blocks[0].touches, 40);
  assert.equal(r.blocks[1].touches, 0, "the touches stay in the block they were made in");
  assert.equal(r.blocks[1].ok, false);
  assert.equal(r.fp.base.activeMs, 10 * min, "the minute over carries on");
  r = M.freeplayStep(r.fp, { touches: 3, activeMs: 1000 });
  assert.deepEqual(r.fp.base, { touches: 3, activeMs: 1000 }, "smaller totals: the plugin started again");
  assert.equal(M.blockXp({ touches: 30, ok: true, minutes: 5 }), 30);
  assert.equal(M.blockXp({ touches: 70, ok: true, minutes: 5 }), 36, "busy: +20 %");
  assert.equal(M.blockXp({ touches: 5, ok: false, minutes: 5 }), 0, "standing in a corner gives nothing");
  assert.equal(M.blockXp({ touches: 30, ok: true, minutes: 5 }, 1.5), 45);
});

test("training model: the day's limit, the streak, Heatseeker grades and levels", () => {
  const day = M.dayOf(null, "2026-03-02");
  assert.equal(M.room(day), 180);
  day.xp = 170;
  assert.equal(M.room(day), 10);
  assert.equal(M.room(M.dayOf(day, "2026-03-03")), 180, "a new day, a new limit");
  let s = M.trainedOn(null, "2026-03-02");
  s = M.trainedOn(s, "2026-03-03");
  s = M.trainedOn(s, "2026-03-03");
  assert.equal(s.days, 2);
  assert.equal(M.streak(s, "2026-03-04"), 2, "still alive the next day");
  assert.equal(M.streak(s, "2026-03-06"), 0, "a gap ends it");
  assert.equal(M.trainedOn(s, "2026-03-07").days, 1);
  assert.equal(M.streakBonus(1), 0);
  assert.ok(Math.abs(M.streakBonus(3) - 0.1) < 1e-9);
  assert.equal(M.streakBonus(30), 0.2, "at most +20 %");
  assert.deepEqual([M.heatGrade(5, 1), M.heatGrade(3, 2), M.heatGrade(2, 2), M.heatGrade(1, 3), M.heatGrade(0, 5)], ["A", "B", "C", "D", "F"]);
  assert.equal(M.heatXp("A", "hard"), 135);
  assert.deepEqual(M.HEAT_ORDER.map((l) => M.HEAT_LEVELS[l].bot), ["boosthub", "boosthub", "boosthub"], "BoostHub's own Heatseeker bot");
  const bot = fs.readFileSync(path.join(PLUGIN_DIR, "rlbot", "heatseeker_bot.py"), "utf8");
  for (const l of M.HEAT_ORDER) assert.match(bot, new RegExp(`"${l}": dict\\(`), `the bot knows the level ${l}`);
  assert.equal(M.heatXp("F", "easy"), 20);
  assert.deepEqual(M.heatOpen({}), { easy: true, medium: false, hard: false });
  let rec = M.heatRecord(null, 2, 3, "2026-03-02");
  assert.equal(rec.record.losses, 1);
  assert.equal(rec.pb, false, "the first match is no personal best");
  rec = M.heatRecord(rec.record, 4, 1, "2026-03-03");
  assert.equal(rec.pb, true);
  assert.deepEqual(M.heatOpen({ easy: rec.record }), { easy: true, medium: true, hard: false });
});

test("training model: the record book keeps bests (time lower, score higher), unlocks by points", () => {
  const e = (seconds, grade, map = "rings-13", extra = {}) => M.drillEntry({ kind: "rings", best: { seconds, grade, completed: true, ...extra } }, { map, grade }, "2026-03-02");
  let book = {};
  assert.deepEqual(M.drillVerdict(book, e(20, "B")), { first: true, pb: false, old: null });
  book = M.recordDrill(book, e(20, "B"));
  assert.equal(M.drillVerdict(book, e(19, "A")).pb, true);
  assert.equal(M.drillVerdict(book, e(21, "B")).pb, false);
  book = M.recordDrill(book, e(21, "C"));
  assert.equal(book["rings-13"].best.seconds, 20);
  assert.equal(book["rings-13"].runs, 2);
  assert.equal(book["rings-13"].last[0].seconds, 21);
  const shots = (score) => M.drillEntry({ kind: "shooting", best: { score, total: 10, seconds: 90, grade: "B" } }, { map: "shooting-ground" }, "2026-03-02");
  book = M.recordDrill(book, shots(7));
  assert.equal(M.drillVerdict(book, shots(8)).pb, true, "more goals is better");
  assert.equal(M.drillVerdict(book, shots(6)).pb, false);
  assert.ok(Math.abs(M.drillBonus({ pb: true, first: false }) - 1.2) < 1e-9);
  assert.ok(Math.abs(M.drillBonus({ pb: false, first: true }) - 1.1) < 1e-9);
  const order = ["rings", "saving", "shooting"];
  assert.deepEqual(M.unlockStep(0, "A", order, ["rings"]), { points: 0, open: "saving", next: "saving" });
  assert.deepEqual(M.unlockStep(0, "B", order, ["rings"]), { points: 2, open: null, next: "saving" });
  assert.deepEqual(M.unlockStep(2, "C", order, ["rings"]), { points: 0, open: "saving", next: "saving" });
  assert.deepEqual(M.unlockStep(2, "D", order, ["rings"]), { points: 2, open: null, next: "saving" });
  assert.equal(M.unlockStep(0, "A", order, order).open, null, "nothing left to open");
});

test("training model: three goals a week, the same for the same week", () => {
  const a = M.weekGoals("2026-03-02", 1);
  assert.deepEqual(a, M.weekGoals("2026-03-02", 1));
  assert.deepEqual(a.map((g) => g.id), ["freeplay", "heat", "drill"]);
  assert.equal(M.weekKey("2026-03-05"), "2026-03-02", "Thursday belongs to Monday's week");
  assert.equal(M.weekKey("2026-03-08"), "2026-03-02", "and Sunday too");
  assert.equal(M.goalProgress({ id: "freeplay", target: 30 }, { freeplayMin: 35 }).done, true);
  assert.equal(M.goalProgress({ id: "heat", target: 2 }, { heatWins: 1 }).done, false);
  assert.equal(M.goalProgress({ id: "drill", target: "B" }, { drillGrade: "A" }).done, true);
  assert.equal(M.goalProgress({ id: "drill", target: "A" }, { drillGrade: "B" }).done, false);
});

// ------------------------------------------------------------------ the plugin in a stand-in game

function fakeGame(state, extra = "") {
  const sandbox = vm.createContext({});
  vm.runInContext(
    `
    var state = null;
    var DRILL_ORDER = ["rings", "saving", "shooting", "dribbling", "parkour"];
    var DRILL_NAMES = { rings: "Aerial rings", saving: "Saving", shooting: "Shooting", dribbling: "Dribbling", parkour: "Parkour" };
    var MAPS = [{ id: "rings-13", kind: "rings", name: "Flight School", difficulty: "Easy" }, { id: "saving-long", kind: "saving", name: "Long Range", difficulty: "Easy" }];
    function isPlayerCareer(s) { return s.mode === "player"; }
    function pushInbox(s, m) { s.inbox.push(m); }
    function pushNews(s, rand, n) { s.news.unshift(n); }
    function saveState() { return true; }
    function adjustMorale(p, d) { p.morale = (p.morale || 60) + d; return p.morale; }
    function grantXp(s, xp) { s.xp = (s.xp || 0) + xp; }
    function drillOpen(k) { return true; }
    function drillsOwned(s) { return DRILL_ORDER.filter((k) => k === "rings" || (s.drillsOwned || []).includes(k)); }
    function drillMap(id) { return MAPS.find((m) => m.id === id) || null; }
    function drillMapOf(s, kind) { return MAPS.find((m) => m.kind === kind) || null; }
    function drillPrice(s, kind) { return { rings: 0, saving: 5000, shooting: 15000 }[kind] || 0; }
    var DRILL_PAY = { A: 200, B: 140, C: 90, D: 50, F: 20 };
    function drillXp(g, kind, map) { return DRILL_PAY[g] || 20; }
    function drillWeek(s) { const w = s.drillWeek && s.drillWeek.key === "W" ? s.drillWeek : null; return { key: "W", done: !!(w && w.done), kind: w ? w.kind : null, result: w ? w.result : null }; }
    function applyDrillSession(s, session) {
      if (s.oneDrillAWeek && drillWeek(s).done) return null;
      const g = session.best ? session.best.grade : "F";
      grantXp(s, DRILL_PAY[g]);
      s.form = (s.form || 0) + 1;
      const r = { grade: g, xp: DRILL_PAY[g], map: drillMapOf(s, session.kind).id };
      if (s.oneDrillAWeek) s.drillWeek = { key: "W", done: true, kind: session.kind, result: r };
      return r;
    }
    function simulateDrill(s, kind) { if (drillWeek(s).done) return { ok: false, error: "done" }; s.drillWeek = { key: "W", done: true, kind }; return { ok: true }; }
  `,
    sandbox
  );
  // more of the game for one test (its function declarations replace the ones above)
  if (extra) vm.runInContext(extra, sandbox);
  const run = (code, v) => {
    sandbox.__v = v;
    return vm.runInContext(code, sandbox);
  };
  run("state = JSON.parse(__v)", JSON.stringify(state));
  return { run, state: () => sandbox.state };
}

/** a stand-in for car-presets' "bm-plugin" service: the link folder and the commands sent */
const BM_STUB = `(ctx) => {
  const sent = [];
  let dir = null;
  ctx.services.provide("bm-plugin", { linkDir: () => dir, send: (cmd, payload) => { sent.push({ cmd, payload }); return true; }, _set: (d) => { dir = d; }, _sent: sent });
}`;

function boot(game) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-training-"));
  const builtin = path.join(base, "builtin");
  const copy = (from, to) => {
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(from, { withFileTypes: true })) {
      if (f.isDirectory()) copy(path.join(from, f.name), path.join(to, f.name));
      else fs.copyFileSync(path.join(from, f.name), path.join(to, f.name));
    }
  };
  copy(PLUGIN_DIR, path.join(builtin, "training"));
  fs.mkdirSync(path.join(builtin, "bm-stub"), { recursive: true });
  fs.writeFileSync(path.join(builtin, "bm-stub", "plugin.json"), JSON.stringify({ id: "bm-stub", name: "bm-stub", version: "1.0.0", main: "main.js", careers: ["player", "manager"], provides: ["bm-plugin"] }));
  fs.writeFileSync(path.join(builtin, "bm-stub", "main.js"), `module.exports = { activate(ctx) { (${BM_STUB})(ctx); } };`);
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.main || game.run, league: game.run }, engine: game.engine || {}, logger: logger.child("game") }).attach();
  kernel.start();
  const p = kernel.plugins.get("training");
  assert.equal(p.status, "active", p.problems.join("; "));
  return { kernel, link: path.join(base, "link") };
}

function playerCareer() {
  const p = (id, teamId, rating, extra) => ({ id, name: "P" + id, teamId, rating, morale: 60, form: 0, ...extra });
  return {
    mode: "player",
    currentDate: "2026-03-02",
    userTeamId: 10,
    userPlayerId: 1,
    wallet: { balance: 1000 },
    inbox: [],
    news: [],
    drillsOwned: [],
    teams: [{ id: 10, name: "Mine", playerIds: [1, 2, 3] }],
    players: [p(1, 10, 75, { name: "ikwy" }), p(2, 10, 74), p(3, 10, 73)],
    fixtures: [],
  };
}
const inv = (kernel, name, payload) => kernel.invoke("training", name, payload).then(plain);

function writeStatus(dir, where, totals, extra = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "status.json"), JSON.stringify({ v: 1, kind: "rlcareercore-status", at: Date.now(), loaded: true, where, editor: { open: false }, showroom: false, freeplay: totals, ...extra }));
}

test("training: free play blocks become XP through the career's training modifiers, up to the day's limit", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, link } = boot(game);
  const bm = kernel.services.get("bm-plugin");
  const tr = kernel.services.get("training");
  // another plugin's training modifier counts for free play too (the coach, condition ...)
  kernel.career.modify("coach", "training", (p, g) => g * 2, "coach");
  const min = 60000;
  tr._freeplayTick();
  assert.equal(game.state().xp || 0, 0, "no plugin running: nothing");
  bm._set(link);
  writeStatus(link, "freeplay", { touches: 0, activeMs: 0 });
  tr._freeplayTick();
  writeStatus(link, "freeplay", { touches: 40, activeMs: 5 * min + 100 });
  tr._freeplayTick();
  assert.equal(game.state().xp, 60, "30 XP, doubled by the coach");
  assert.ok(bm._sent.some((c) => c.cmd === "training-toast" && /\+60 XP/.test(c.payload.title)), "the game shows +60 XP");
  assert.ok(bm._sent.some((c) => c.cmd === "training" && c.payload.on === true), "the line in the game is on");
  let v = await inv(kernel, "view");
  assert.equal(v.day.xp, 30, "the limit counts what was asked, before the modifiers");
  assert.equal(v.day.blocks, 1);
  assert.equal(v.week.freeplayMin, 5);
  // the menu: the time there does not count, the block keeps what it had
  writeStatus(link, "menu", { touches: 40, activeMs: 7 * min });
  tr._freeplayTick();
  v = await inv(kernel, "view");
  assert.equal(v.freeplay.counting, false);
  assert.equal(v.freeplay.why, "where");
  // an hour more: only up to the day's limit (180)
  for (let i = 1; i <= 12; i++) {
    writeStatus(link, "freeplay", { touches: 40 + 30 * i, activeMs: 7 * min + 5 * min * i });
    tr._freeplayTick();
  }
  v = await inv(kernel, "view");
  assert.equal(v.day.xp, 180, "capped at the day's limit");
  assert.ok(game.state().xp <= 2 * (180 + M.GOAL_XP), "the limit, doubled by the coach (and maybe the free play goal)");
  // the next day the limit is new
  game.run("state.currentDate = '2026-03-03'");
  writeStatus(link, "freeplay", { touches: 460, activeMs: 72 * min + 100 });
  tr._freeplayTick();
  v = await inv(kernel, "view");
  assert.ok(v.day.xp > 0 && v.day.xp < 180);
  assert.equal(v.streak.days, 2, "two days in a row");
  kernel.stop();
});

test("training: a Heatseeker result grades, opens the next bot, counts for the week and mails the user", async () => {
  const game = fakeGame(playerCareer());
  const { kernel } = boot(game);
  const tr = kernel.services.get("training");
  let v = await inv(kernel, "view");
  assert.deepEqual(Object.fromEntries(Object.entries(v.heat.levels).map(([k, l]) => [k, l.open])), { easy: true, medium: false, hard: false });
  const r = tr._applyHeat(game.state(), "easy", { completed: true, for: 4, against: 1 });
  assert.equal(r.grade, "A");
  assert.equal(r.opened, "medium");
  assert.equal(r.xp, 90);
  v = await inv(kernel, "view");
  assert.equal(v.heat.levels.medium.open, true);
  assert.equal(v.week.heatWins, 1);
  assert.match(game.state().inbox.at(-1).title, /Heatseeker/);
  const left = tr._applyHeat(game.state(), "medium", { completed: false, for: 0, against: 2 });
  assert.equal(left.left, true);
  v = await inv(kernel, "view");
  assert.equal(v.heat.levels.medium.played, 0, "a match left early does not count");
  const r2 = await inv(kernel, "heat-start", { level: "hard" });
  assert.equal(r2.ok, false, "hard is still locked");
  const r3 = await inv(kernel, "heat-start", { level: "easy" });
  assert.equal(r3.error, "test", "never started in a test run");
  kernel.stop();
});

test("training: the club drill goes into the record book, a personal best gives more, good grades open drills", async () => {
  const game = fakeGame(playerCareer());
  const { kernel } = boot(game);
  const play = (grade, seconds) => game.run("applyDrillSession(state, __v)", { kind: "rings", best: { grade, seconds, completed: true } });
  play("B", 20);
  assert.equal(game.state().xp, Math.round(140 * 1.1), "first time on the map: +10 %");
  let v = await inv(kernel, "view");
  assert.equal(v.maps.length, 1);
  assert.equal(v.maps[0].best.seconds, 20);
  assert.equal(v.unlock.points, 2);
  assert.equal(v.last.first, true);
  const before = game.state().xp;
  play("C", 18);
  assert.equal(game.state().xp - before, Math.round(90 * 1.2), "a personal best: +20 %");
  v = await inv(kernel, "view");
  assert.equal(v.maps[0].best.seconds, 18);
  assert.equal(v.last.pb, true);
  assert.equal(v.last.oldSeconds, 20);
  assert.ok(game.state().drillsOwned.includes("saving"), "B + C = 3 points: Saving is open, without buying it");
  assert.match(game.state().inbox.at(-1).title, /Saving/);
  const b2 = game.state().xp;
  play("D", 25);
  assert.equal(game.state().xp - b2, 50, "no best, no extra");
  assert.equal(game.run("drillPrice(state, 'shooting')"), 4000, "buying costs a quarter (rounded to 500)");
  assert.equal(game.run("drillPrice(state, 'rings')"), 0);
  await kernel.settings.set("training", "prices", "game");
  assert.equal(game.run("drillPrice(state, 'shooting')"), 15000);
  kernel.stop();
});

test("training: the week's goals pay once, a new week brings new ones", async () => {
  const game = fakeGame(playerCareer());
  const { kernel } = boot(game);
  const tr = kernel.services.get("training");
  let v = await inv(kernel, "view");
  const heatGoal = v.goals.find((g) => g.id === "heat");
  for (let i = 0; i < heatGoal.target; i++) tr._applyHeat(game.state(), "easy", { completed: true, for: 3, against: 2 });
  v = await inv(kernel, "view");
  assert.equal(v.goals.find((g) => g.id === "heat").claimed, true);
  tr._applyHeat(game.state(), "easy", { completed: true, for: 3, against: 2 });
  v = await inv(kernel, "view");
  assert.equal(v.log.filter((e) => e.kind === "goal" && e.goal === "heat").length, 1, "the goal pays once");
  game.run("state.currentDate = '2026-03-09'");
  v = await inv(kernel, "view");
  assert.equal(v.week.key, "2026-03-09");
  assert.equal(v.goals.every((g) => !g.claimed), true);
  kernel.stop();
});

// ------------------------------------------------------------------ the game's training screen (ui.js)

/** the window part with a stand-in ctx: the hook on the game's drillCardsHtml, our clicks, a snapshot */
function windowPart(snapshot, more = {}) {
  const hooks = {};
  const listeners = [];
  const rendered = [];
  const ctx = {
    t: (x, vars) => {
      const s = typeof x === "string" ? x : x.en;
      return s.replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? vars[k] : m));
    },
    snapshot: () => snapshot,
    log: { error: (...a) => { throw new Error(a.join(" ")); }, warn() {} },
    game: { has: (n) => ["drillCardsHtml", "startTrainingDrill"].includes(n), get: () => null, render: () => rendered.push(1), refresh: () => Promise.resolve() },
    hooks: { after: (id, fn) => (hooks[id] = fn), around: (id, fn) => (hooks[id] = fn) },
    ui: { toast() {}, notify() {} },
    invoke: () => Promise.resolve({ ok: true }),
    on() {},
    ...more,
  };
  const doc = { addEventListener: (type, fn) => listeners.push(fn), getElementById: () => null, querySelector: () => null };
  const g = globalThis;
  const old = g.document;
  g.document = doc;
  try {
    require("../core/plugins/training/ui.js")(ctx);
  } finally {
    g.document = old;
  }
  delete require.cache[require.resolve("../core/plugins/training/ui.js")];
  const click = (attrs) => {
    const el = {
      getAttribute: (k) => attrs[k] ?? null,
      hasAttribute: (k) => k in attrs,
      closest: (sel) => {
        const m = sel.match(/\[data-action(\^?)="([^"]+)"\]/);
        if (!m) return null;
        const a = attrs["data-action"] || "";
        return (m[1] ? a.startsWith(m[2]) : a === m[2]) ? el : null;
      },
    };
    for (const fn of listeners) fn({ target: el, preventDefault() {}, stopPropagation() {} });
  };
  return { hook: hooks["hub:drillCardsHtml"], start: hooks["hub:startTrainingDrill"], click, rendered };
}

/** the game's drillCardsHtml, shaped as RL Career Hub 0.2.0 writes it (two drills, one locked) */
const GAME_HTML =
  '<div class="ftr"><div class="ftr-top"></div><div class="ftr-main"><div class="ftr-cards">' +
  '<div class="ftc picked" data-action="drill-pick" data-drill="rings" role="button" tabindex="0"><div class="ftc-head"><span class="ftc-pos">RNG</span><div class="ftc-photo"></div></div><div class="ftc-rate"><span>74</span><span>75</span></div><div class="ftc-name">Aerial rings</div><div class="ftc-banner"><span>Flight School</span><i></i></div><div class="ftc-rows"><div class="ftg-row"></div></div></div>' +
  '<div class="ftc locked" data-action="drill-pick" data-drill="saving" role="button" tabindex="0"><div class="ftc-head"><span class="ftc-pos">SAV</span><div class="ftc-photo lock"></div></div><div class="ftc-rate"></div><div class="ftc-name">Saving</div><button class="ftc-banner buy" data-action="drill-buy" data-drill="saving"><span>Buy</span><i></i></button><div class="ftc-rows"></div></div>' +
  '</div><div class="ftr-actions"><button class="ftr-btn" data-action="drill-begin" data-drill="rings">Begin training</button><button class="ftr-btn hot" data-action="drill-sim" data-drill="rings">Simulate drill</button></div>' +
  '<div class="oxb train"><span class="oxb-num">74</span><div class="oxb-track"><i style="width:30%"></i></div><span class="oxb-num">75</span></div><div class="oxb-cap train">300 / 1,000 XP to 75</div></div>' +
  '<div class="ftr-foot"><button class="ftr-back" data-action="big-close">&larr;</button></div></div>';

const SNAP = {
  xp: 60,
  cap: 180,
  blocks: 2,
  streak: 3,
  streakBonus: 0.1,
  freeplay: { counting: true, why: null, activeMs: 192000, touches: 24, blockMs: 300000, blockTouches: 12, on: true },
  goals: [
    { id: "freeplay", target: 45, now: 10, of: 45, done: false, claimed: false },
    { id: "heat", target: 2, now: 0, of: 2, done: false, claimed: false },
    { id: "drill", target: "B", now: 1, of: 1, done: true, claimed: true },
  ],
  goalXp: 40,
  blockXp: 30,
  heat: { easy: { played: 2, wins: 1, draws: 0, losses: 1, open: true, maxXp: 90 }, medium: { played: 0, wins: 0, draws: 0, losses: 0, open: true, maxXp: 113 }, hard: { played: 0, wins: 0, draws: 0, losses: 0, open: false, maxXp: 135 } },
  launching: null,
  records: { "rings-13": { best: { seconds: 18.4, grade: "A", kind: "rings" }, runs: 3, kind: "rings" } },
  unlock: { next: "saving", points: 2, of: 3 },
  last: null,
  totals: {},
  today: "2026-03-04",
  coach: null,
  club: { done: true, grade: "A", kind: "rings" },
  recent: [
    { date: "2026-03-04", kind: "drill", drill: "rings", map: "rings-13", grade: "A", seconds: 18.4, xp: 70, pb: true },
    { date: "2026-03-03", kind: "heat", level: "easy", for: 4, against: 1, grade: "A", xp: 90 },
  ],
};
const TRAINING = {
  week: { index: 3, daysLeft: 5, done: false },
  drills: [
    { kind: "rings", name: "Aerial rings", map: "rings-13", owned: true, growth: { xp: { gain: 220 } } },
    { kind: "saving", name: "Saving", map: "saving-long", owned: false, next: true, affordable: true, price: 4000 },
  ],
  maps: [
    { id: "rings-13", kind: "rings", name: "Flight School", difficulty: "Easy", image: "drill-maps/rings-13.jpg" },
    { id: "saving-long", kind: "saving", name: "Long Range", difficulty: "Easy", image: "drill-maps/saving-long.jpg" },
  ],
};

test("training screen: the Training Center in the game's own page, only from real data", () => {
  const w = windowPart(SNAP);
  assert.equal(typeof w.hook, "function", "hooked into the game's drillCardsHtml");
  const html = w.hook(GAME_HTML, [TRAINING]);
  assert.match(html, /<div class="ftr-top">/, "the game's top bar stays");
  assert.match(html, /data-action="big-close"/, "and its back button");
  assert.ok(!/class="ftr-cards/.test(html), "the game's row of cards gives way to the page");
  assert.match(html, /Player Career/);
  assert.match(html, /Training Center/);
  assert.match(html, /<b class="rtr-h">Training week 4<\/b><div class="rtr-sub">Club drill done · grade A/);
  assert.match(html, /New week in 5 days/);
  assert.match(html, /Recommendation · Club coach/, "no coach of your own: the club coach");
  assert.match(html, /data-area="mechanics"/);
  assert.match(html, /data-area="shooting"/);
  assert.match(html, /data-area="defense"/);
  assert.ok(!/data-area="teamplay"/.test(html), "no kickoff strats in the game: no teamplay area");
  assert.match(html, /<img src="drill-maps\/rings-13\.jpg"/, "the game's own drill pictures");
  assert.match(html, /Difficulty: <b>Easy<\/b>/);
  assert.match(html, /Weekly Objective/);
  assert.match(html, /<b>1 \/ 3<\/b>/, "one weekly goal done");
  assert.match(html, /Personal Records/);
  assert.match(html, /<span class="rtr-val">18\.4 s<\/span>/);
  assert.match(html, /Recent Results/);
  assert.match(html, /rtr-grade gA">A</);
  assert.match(html, /Heatseeker · Easy/);
  assert.equal((html.match(/<div\b/g) || []).length, (html.match(/<\/div>/g) || []).length, "every div closed");
  const coached = windowPart({ ...SNAP, coach: { name: "Lena Brandt", tier: 2 } }).hook(GAME_HTML, [TRAINING]);
  assert.match(coached, /Your coach · Lena Brandt/);
  assert.match(coached, /class="rtr-avatar">LB</);
});

test("training: Rocket League is made ready before a drill starts, and the drill starts whatever came of that", async () => {
  const did = [];
  const ok = windowPart(SNAP, { invoke: async (a) => (did.push(a), { ok: true }) });
  assert.equal(await ok.start(async (kind) => (did.push(kind), "on"), "rings"), "on");
  assert.deepEqual(did, ["drill-ready", "rings"]);
  const bad = windowPart(SNAP, { invoke: async () => { throw new Error("no"); } });
  assert.equal(await bad.start(async () => "on", "rings"), "on");
});

test("training screen: an area opens with the game's own buttons and ours", () => {
  const w = windowPart(SNAP);
  w.click({ "data-action": "rtr-area", "data-area": "mechanics" });
  assert.equal(w.rendered.length, 1, "the game draws its screen again");
  let html = w.hook(GAME_HTML, [TRAINING]);
  assert.match(html, /data-action="drill-begin" data-drill="rings"/, "start: the game's own button");
  assert.match(html, /data-action="drill-sim" data-drill="rings" data-map="rings-13" disabled/, "simulating is once a week");
  assert.match(html, /data-action="rtr-fp-start" disabled title="You are in free play"/);
  assert.match(html, /Counting: 3:12 \/ 5:00 · 24 touches/);
  w.click({ "data-action": "rtr-area", "data-area": "defense" });
  html = w.hook(GAME_HTML, [TRAINING]);
  assert.match(html, /Earn it free: 2 of 3 points/);
  assert.match(html, /data-action="drill-buy" data-drill="saving"/);
  w.click({ "data-action": "rtr-area", "data-area": "shooting" });
  html = w.hook(GAME_HTML, [TRAINING]);
  assert.match(html, /data-action="rtr-heat-start" data-level="medium"/, "the hardest open level");
  assert.match(html, /data-action="rtr-heat-level" data-level="hard" disabled/);
  w.click({ "data-action": "rtr-heat-level", "data-level": "easy" });
  html = w.hook(GAME_HTML, [TRAINING]);
  assert.match(html, /data-action="rtr-heat-start" data-level="easy"/);
  assert.equal((html.match(/<div\b/g) || []).length, (html.match(/<\/div>/g) || []).length, "every div closed");
  w.click({ "data-action": "rtr-area", "data-area": "" });
  html = w.hook(GAME_HTML, [TRAINING]);
  assert.match(html, /Training Center/);
  assert.match(html, /data-area="mechanics"/, "back on the overview");
  assert.equal(w.hook("<div>something else</div>", []), "<div>something else</div>", "other HTML untouched");
});

test("training: drills any day; the first of the week is the club's, more are your own training within the day's limit", async () => {
  const game = fakeGame({ ...playerCareer(), oneDrillAWeek: true });
  const { kernel } = boot(game);
  const play = (grade) => game.run("applyDrillSession(state, __v)", { kind: "rings", best: { grade, seconds: 20, completed: true } });
  assert.equal(game.run("drillWeek(state).done"), false);
  const club = play("A");
  assert.equal(club.xp, 200, "the club drill: the game's own result");
  assert.equal(game.state().form, 1, "the game's form for the club drill");
  assert.equal(game.run("drillWeek(state).done"), false, "the screen and the drill start see an open week");
  assert.equal(game.run("drillWeek(state).clubDone"), true);
  const xp = game.state().xp;
  const own = play("A");
  assert.ok(own && own.own, "a second drill: your own training");
  assert.equal(game.state().form, 1, "no second form or trust from the game");
  assert.equal(game.state().xp - xp, Math.round(200 * M.EXTRA_DRILL), "a share of the drill's XP");
  for (let i = 0; i < 8; i++) play("A");
  const v = await inv(kernel, "view");
  assert.equal(v.day.xp, 180, "within the day's limit");
  assert.deepEqual(plain(game.run("simulateDrill(state, 'rings')")), { ok: false, error: "done" }, "simulating stays once a week");
  await kernel.settings.set("training", "anytime", false);
  assert.equal(game.run("drillWeek(state).done"), true, "setting off: one drill a week, as in the game");
  kernel.stop();
});

test("training model: a drill's level by results, the easy map first, up after a B or better", () => {
  assert.equal(M.drillLevel({}), "Easy", "nothing played yet: the easy map");
  assert.equal(M.drillLevel(null), "Easy");
  assert.equal(M.drillLevel({ Easy: "C" }), "Easy", "a C is not enough to move up");
  assert.equal(M.drillLevel({ Easy: "B" }), "Medium");
  assert.equal(M.drillLevel({ Easy: "A", Medium: "D" }), "Medium");
  assert.equal(M.drillLevel({ Easy: "A", Medium: "A" }), "Hard");
  assert.equal(M.drillLevel({ Hard: "B" }), "Hard", "mastered higher up: stays there");
  assert.equal(M.drillLevel({ Medium: "B" }), "Hard", "a level mastered counts even if the one below was skipped");
  assert.equal(M.betterGrade("C", "A"), "A");
  assert.equal(M.betterGrade("B", "D"), "B");
  assert.equal(M.betterGrade(null, "F"), "F");
  assert.equal(M.betterGrade(undefined, undefined), null);
});

// the game's own level logic, as league.js has it: the career rating picks one level for every drill
const LEVELS_GAME = `
  MAPS = [
    { id: "rings-13", kind: "rings", name: "Flight School", difficulty: "Easy" },
    { id: "rings-14", kind: "rings", name: "Cloud Corners", difficulty: "Medium" },
    { id: "rings-09", kind: "rings", name: "Spiral", difficulty: "Hard" },
    { id: "saving-long", kind: "saving", name: "Long Range", difficulty: "Easy" },
    { id: "saving-mixed", kind: "saving", name: "Full Repertoire", difficulty: "Medium" },
    { id: "saving-close", kind: "saving", name: "Close Range", difficulty: "Hard" }
  ];
  function mapsFor(kind) { return MAPS.filter((m) => m.kind === kind); }
  function suggestedLevel(s) {
    const p = s.players.find((x) => x.id === s.userPlayerId);
    const r = p ? p.rating : 70;
    return r >= 85 ? "Hard" : r >= 75 ? "Medium" : "Easy";
  }
  function drillMapOf(s, kind) {
    const picked = drillMap(s.drillMaps && s.drillMaps[kind]);
    if (picked && picked.kind === kind) return picked;
    const list = mapsFor(kind);
    return list.find((m) => m.difficulty === suggestedLevel(s)) || list[0] || null;
  }
  function drillTrainingView(s) {
    const owned = drillsOwned(s);
    const level = suggestedLevel(s);
    const map = {};
    for (const k of DRILL_ORDER) map[k] = (drillMapOf(s, k) || {}).id || null;
    return {
      level,
      drills: DRILL_ORDER.map((k) => ({ kind: k, owned: owned.includes(k), map: map[k] })),
      maps: MAPS.map((m) => Object.assign({}, m, { available: owned.includes(m.kind), suggested: owned.includes(m.kind) && m.difficulty === level, chosen: map[m.kind] === m.id })),
    };
  }
`;

test("training: drills suggest their map by the player's results, not by his career rating", async () => {
  const career = playerCareer();
  career.players[0].rating = 88; // a top-club player: the game gives him "Hard" on every drill
  career.drillsOwned = ["saving"];
  const game = fakeGame(career, LEVELS_GAME);
  const { kernel } = boot(game);
  const mapOf = (kind) => game.run(`drillMapOf(state, ${JSON.stringify(kind)}).id`);
  assert.equal(mapOf("rings"), "rings-13", "nothing played yet: the easy map, whatever the rating");
  assert.equal(mapOf("saving"), "saving-long");
  let view = plain(game.run("drillTrainingView(state)"));
  assert.equal(view.level, "Easy");
  assert.deepEqual(view.maps.filter((m) => m.suggested).map((m) => m.id), ["rings-13", "saving-long"]);
  // a B on the easy rings map: rings move up, saving stays where it is
  game.run("applyDrillSession(state, __v)", { kind: "rings", map: "rings-13", best: { grade: "B", seconds: 20, completed: true } });
  assert.equal(mapOf("rings"), "rings-14", "the easy map at B: the medium one next");
  assert.equal(mapOf("saving"), "saving-long", "each drill by its own results");
  view = plain(game.run("drillTrainingView(state)"));
  assert.deepEqual(view.maps.filter((m) => m.suggested).map((m) => m.id), ["rings-14", "saving-long"], "\"Suggested for you\" per drill");
  assert.deepEqual(view.drills.slice(0, 2).map((d) => d.map), ["rings-14", "saving-long"]);
  // the game's own drill log counts too (drills played before BoostHub)
  game.run(`state.drillLog = [{ kind: "saving", map: "saving-long", grade: "A" }, { kind: "saving", map: "saving-mixed", grade: "A" }]`);
  assert.equal(mapOf("saving"), "saving-close");
  // a map the player picked himself stays
  game.run(`state.drillMaps = { rings: "rings-09" }`);
  assert.equal(mapOf("rings"), "rings-09");
  game.run(`state.drillMaps = {}`);
  // the setting back to the game's way: by the career rating
  await kernel.settings.set("training", "level", "rating");
  assert.equal(mapOf("rings"), "rings-09", "by rating: 88 is hard");
  view = plain(game.run("drillTrainingView(state)"));
  assert.equal(view.level, "Hard");
  assert.ok(view.maps.filter((m) => m.suggested).every((m) => m.difficulty === "Hard"));
  // the training plugin off: the game's own again
  await kernel.settings.set("training", "level", "results");
  await kernel.settings.set("training", "enabled", false);
  assert.equal(mapOf("rings"), "rings-09");
  kernel.stop();
});

test("training model: a simulated drill's grade from what the player played himself", () => {
  assert.equal(M.simGrade({}, "Easy"), null, "never played: the game's own roll");
  assert.equal(M.simGrade(null, "Easy"), null);
  assert.equal(M.simGrade({ Easy: "A" }, "Easy"), "A", "the best grade itself, not one below it");
  assert.equal(M.simGrade({ Easy: "A" }, "Medium"), "B", "a level harder: one grade less");
  assert.equal(M.simGrade({ Easy: "A" }, "Hard"), "C");
  assert.equal(M.simGrade({ Easy: "D" }, "Hard"), "F", "never below the last grade");
  assert.equal(M.simGrade({ Hard: "B" }, "Easy"), "B", "played on a harder map: counts as it is");
  assert.equal(M.simGrade({ Easy: "A", Medium: "D" }, "Medium"), "B", "the better of the two");
  assert.equal(M.simGrade({ Easy: "B" }, undefined), "B", "a map without a level");
});

/** the checks of a simulated drill, the same in the stand-in game and in the hub's own engine */
async function simulatedDrills({ kernel, run, reset, easy, medium }) {
  const sim = (map) => plain(run("simulateDrill(state, 'rings', __v)", map));
  const week = () => run("state.drillWeek = null");
  const play = (map, grade) => run("applyDrillSession(state, __v)", { kind: "rings", map, best: { grade, seconds: 20, completed: true } });
  const mapOf = () => run("drillMapOf(state, 'rings').id");
  reset();
  assert.equal(sim(medium).result.grade, "F", "never played, a low rating, a medium map: the game's own F");
  // an A on the easy map moves the player up; simulating on the suggested map then gave the F again
  reset();
  play(easy, "A");
  assert.equal(mapOf(), medium);
  week();
  const r = sim(mapOf());
  assert.equal(r.ok, true);
  assert.equal(r.result.grade, "B");
  assert.equal(r.result.playedBest, "B");
  const mails = plain(run("state.inbox")).map((m) => m.body).join("\n");
  assert.match(mails, /Your best runs in this drill are good for grade B on this map\./);
  assert.doesNotMatch(mails, /one grade down/, "the game's sentence is gone");
  assert.equal(mapOf(), medium, "a simulated B does not open the hard map");
  week();
  assert.equal(sim(easy).result.grade, "A", "the easy map: the A itself");
  assert.doesNotMatch(plain(run("state.inbox")).map((m) => m.body).join("\n"), /A\+/, "no made-up grade in a mail");
  // an A in the player's own training, after the club's drill, counts as well (the game's log does not have it)
  reset();
  play(easy, "F");
  play(easy, "A");
  week();
  assert.equal(sim(easy).result.grade, "A");
  // the game's way
  reset();
  await kernel.settings.set("training", "simulate", "game");
  play(easy, "A");
  week();
  assert.equal(sim(medium).result.grade, "F");
  week();
  assert.equal(sim(easy).result.grade, "B", "one below the best run on this map");
  kernel.stop();
}

const SIM_GAME = LEVELS_GAME + `
  var SIM_GRADES = ["A", "B", "C", "D", "F"];
  function tl(s, v) { return s.replace(/\\{(\\w+)\\}/g, (m, k) => v[k]); }
  function bestPlayedGrade(s, map) {
    return (s.drillLog || []).filter((e) => e.map === map && !e.simulated).map((e) => e.grade).sort()[0] || null;
  }
  function applyDrillSession(s, session) {
    const grade = session.best.grade;
    s.drillWeek = { key: "W", done: true };
    s.drillLog = (s.drillLog || []).concat({ kind: session.kind, map: session.map, grade });
    return { grade, xp: DRILL_PAY[grade], map: session.map };
  }
  function simulateDrill(s, kind, map) {
    if (drillWeek(s).done) return { ok: false, error: "done" };
    const rolled = "F";
    const played = bestPlayedGrade(s, map);
    const floor = played ? SIM_GRADES[Math.min(SIM_GRADES.length - 1, SIM_GRADES.indexOf(played) + 1)] : null;
    const grade = floor && SIM_GRADES.indexOf(floor) < SIM_GRADES.indexOf(rolled) ? floor : rolled;
    const result = { grade, map, xp: DRILL_PAY[grade] / 2, simulated: true, playedBest: grade === floor && grade !== rolled ? played : null };
    s.drillWeek = { key: "W", done: true, result };
    s.drillLog = (s.drillLog || []).concat({ kind, map, grade, simulated: true });
    pushInbox(s, { type: "training", body: (result.playedBest ? tl("Graded on your best run on this map ({grade}), one grade down.", { grade: played }) + " " : "") + "Simulated." });
    return { ok: true, result };
  }
`;

test("training: a simulated drill gets the player's own best result, also on the next map", async () => {
  const game = fakeGame(playerCareer(), SIM_GAME);
  const { kernel } = boot(game);
  const fresh = JSON.stringify(playerCareer());
  await simulatedDrills({ kernel, run: game.run, reset: () => game.run("state = JSON.parse(__v)", fresh), easy: "rings-13", medium: "rings-14" });
});

const HUB_ASAR = path.join(process.env.LOCALAPPDATA || "", "Programs", "RL Career Hub", "resources", "app.asar");
test("training: a simulated drill in the hub's own engine", { skip: !fs.existsSync(HUB_ASAR) && "RL Career Hub is not installed" }, async (t) => {
  const asar = require("../installer/asar");
  const { APPENDS, SCOPED } = require("../installer/patch");
  const archive = asar.readArchive(HUB_ASAR);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-training-hub-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const walk = (node, p = "") => Object.entries(node.files || {}).flatMap(([k, v]) => (v.files ? walk(v, `${p}${k}/`) : [`${p}${k}`]));
  for (const f of walk(archive.header || archive.tree || archive).filter((x) => /^(engine\/|setup\/[^/]+\.js$|data\/[^/]+\.json$|renderer\/(i18n\.js|lang\/))/.test(x))) {
    const buf = asar.readFile(archive, f);
    if (!buf) continue;
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), Object.values(SCOPED).includes(f) ? buf.toString("utf8") + APPENDS[f] : buf);
  }
  const engine = require(path.join(dir, "engine", "league.js"));
  const scope = globalThis.__rlcCoreScopes.league;
  const maps = scope("mapsFor")("rings");
  const id = (level) => maps.find((m) => m.difficulty === level).id;
  let state = null;
  const reset = () => {
    state = playerCareer();
    Object.assign(state, { startDate: "2026-01-05", season: 1, trust: 50, nextId: 1, drillLog: [], fixtures: [], events: [] });
    state.players[0].rating = 50; // a Road to Pro start: the game's roll on the medium map is an F
    state.players[0].isUser = true;
  };
  reset();
  // the game's functions by name, called with the state of this test
  const run = (code, v) => {
    const call = /^(\w+)\(state(?:, '(\w+)')?(, __v)?\)(\.id)?$/.exec(code);
    if (call) {
      const out = scope(call[1])(state, ...(call[2] ? [call[2]] : []), ...(call[3] ? [v] : []));
      return call[4] ? out.id : out;
    }
    if (code === "state.drillWeek = null") return (state.drillWeek = null);
    if (code === "state.inbox") return state.inbox;
    throw new Error(code);
  };
  const { kernel } = boot({ run: scope, main: (code) => (code.startsWith("typeof state") ? state : undefined), engine });
  await simulatedDrills({ kernel, run, reset, easy: id("Easy"), medium: id("Medium") });
});

test("training: drill pace follows the match strength (rank -> pace -> the game's formula)", () => {
  const P = require("../core/plugins/training/pace");
  // the game's formula with the rating handed to it gives the pace of the rank
  for (const plays of [60, 70, 80]) {
    for (const d of ["semipro", "professional", "worldclass"]) {
      const r = P.drillRating(plays, d);
      assert.ok(Math.abs(P.factorOf(r, d) - P.paceOf(plays)) < 0.01, `${plays} ${d}`);
    }
  }
  // weaker in matches, slower in drills
  assert.ok(P.paceOf(60) > P.paceOf(70) && P.paceOf(70) > P.paceOf(90));
  // never faster than the game's own floor for that difficulty (rating 90+)
  assert.equal(P.factorOf(P.drillRating(120, "professional"), "professional"), 1.5);
  // unknown: nothing changes
  assert.equal(P.drillRating(null, "professional"), null);
  assert.equal(P.stepsOf("nope"), P.stepsOf("professional"));
  assert.equal(P.PACE.length, require("../core/plugins/bot-tuning/presets").RANKS.length);
});

test("training: a drill and Heatseeker ask for the garage's preset (they pass no match start that puts it on)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "core", "plugins", "training", "main.js"), "utf8");
  const ready = src.slice(src.indexOf('register("drill-ready"'), src.indexOf('register("heat-start"'));
  assert.match(ready, /link\.ready\(\)[\s\S]*wearPreset\(\);/, "after a plugin that may have been put in anew");
  assert.match(src, /if \(mode === "heatseeker"\) wearPreset\(\);/);
});
