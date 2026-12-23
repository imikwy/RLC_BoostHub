"use strict";

// Ranked season titles in the save, small (titles plugin, seasons.js): the short text per player, moving older saves
// over without a title lost or added, and the size of a career with many ranked seasons.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const R = require("../core/plugins/titles/rewards");
const S = require("../core/plugins/titles/seasons");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "titles");
const bytes = (x) => Buffer.byteLength(JSON.stringify(x));
const clone = (x) => JSON.parse(JSON.stringify(x));

/** what beta.73 stored: every title of a season written out, one per code, the newest 200 */
function oldAward(earned, pid, titles, at) {
  for (const t of titles) if (!(earned[pid] || []).some((x) => x.code === t.code)) earned[pid] = R.addTo(earned[pid], t, at);
}
/** the titles a player shows, best first, and the tracker colours, as beta.73 read them */
function shownOld(list) {
  const row = (t) => [t.code, t.text, t.look, t.rank, t.fx || null, t.src.de, t.src.en];
  return { titles: (list || []).filter((t) => !t.color).sort((a, b) => b.rank - a.rank).map(row), colors: [...new Set((list || []).filter((t) => t.color).map((t) => t.color))].sort() };
}
/** the same from the short form (main.js earnedOf) */
function shownNew(data, pid) {
  const list = S.expand(data.seasons[pid]).concat(data.earned[pid] || []);
  const s = shownOld(list);
  const row = (t) => [t.code, t.text, t.look, t.rank, t.fx || null, t.src.de, t.src.en];
  return { titles: list.filter((t) => !t.color).sort((a, b) => b.rank - a.rank || S.older(a, b)).map(row), colors: s.colors };
}
/** a small random generator: the same career every run */
function rng(a) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** a career's ranked seasons: results(season) -> [[pid, level, positions]]; levels drift, new top 100s every season */
function career(pros, seed) {
  const r = rng(seed);
  const level = Array.from({ length: pros }, () => 5 + Math.floor(r() * 3));
  return () => {
    const pos = Array.from({ length: pros }, () => ({}));
    for (const mode of [1, 2, 3]) {
      const taken = new Set();
      for (let place = 1; place <= 100 && place <= pros; place++) {
        let i;
        do i = Math.floor(r() * pros);
        while (taken.has(i));
        taken.add(i);
        pos[i][mode] = place;
      }
    }
    return level.map((l, i) => {
      if (r() < 0.15) level[i] = Math.max(4, Math.min(7, l + (r() < 0.5 ? -1 : 1)));
      return [i + 1, level[i] >= 5 ? level[i] : -1, pos[i]];
    });
  };
}

test("season titles: a season's result is one short text and gives every title back", () => {
  let text = S.add("", 1, 7, { 2: 10 });
  text = S.add(text, 2, 7, {});
  text = S.add(text, 3, 7, { 1: 101, 2: null });
  text = S.add(text, 4, 6, { 1: 87 });
  assert.equal(text, "1-3:7 4:6 1/2#10 4/1#87", "a place past the top 100 gives nothing and is not kept");
  assert.equal(S.format(S.parse(text)), text);
  const want = [];
  for (const t of [...R.seasonTitles(1, 7, { 2: 10 }), ...R.seasonTitles(2, 7, {}), ...R.seasonTitles(3, 7, {}), ...R.seasonTitles(4, 6, { 1: 87 })]) if (!want.some((x) => x.code === t.code)) want.push(t);
  assert.deepEqual(S.expand(text), want);
  assert.equal(S.add(text, 5, 1, {}), text, "Silver: nothing to keep");
  assert.equal(S.add("", 3, -1, { 3: 1 }), "3/3#1", "a place without a rank");
  assert.equal(S.add("", 3, 3, {}), "3:2", "Platinum gives what Gold gives");
  assert.ok(S.has(text, 4) && !S.has(text, 5));
  assert.deepEqual(S.expand(""), []);
  assert.deepEqual(S.expand(undefined), []);
  assert.deepEqual(S.expand("rubbish 1- x/2#3"), []);
});

test("season titles: 13 seasons of 4000 pros stay far below 1 MB, and an old save of them shrinks to the same", () => {
  const next = career(4000, 7);
  const old = { picks: { 1: "earn:rs:1:gc" }, imported: true, custom: [{ n: 1, text: "x", color: 0 }], earned: {} };
  const now = { earned: {}, seasons: {} };
  for (let s = 1; s <= 13; s++) {
    for (const [pid, level, positions] of next()) {
      const titles = R.seasonTitles(s, level, positions);
      if (!titles.length) continue;
      oldAward(old.earned, pid, titles, "2026-04-01");
      now.seasons[pid] = S.add(now.seasons[pid], s, level, positions);
    }
  }
  assert.ok(bytes(old) > 10e6, `written out: ${bytes(old)} bytes`);
  assert.ok(bytes(now) < 300e3, `short: ${bytes(now)} bytes`);
  const moved = S.compactAll(old);
  assert.ok(bytes(moved) < 300e3, `an old save after loading: ${bytes(moved)} bytes`);
  assert.deepEqual(moved.earned, {}, "every season title moved");
  assert.deepEqual(moved.seasons, now.seasons, "the same as a career played with the short form");
  assert.deepEqual([moved.picks, moved.imported, moved.custom], [old.picks, true, old.custom], "the rest is untouched");
  for (const pid of Object.keys(old.earned)) assert.deepEqual(shownNew(moved, pid), shownOld(old.earned[pid]));
});

test("season titles: moving an old save over neither loses nor adds a title, whatever version wrote it", () => {
  const at = "2026-04-01";
  const strip = (t) => ({ ...t, src: { de: t.src.de, en: t.src.en } }); // before the texts had templates
  const gcOnly = R.seasonTitles(2, 6, {}).filter((t) => /:gc$/.test(t.code));
  const earned = {};
  oldAward(earned, 1, R.seasonTitles(1, 7, { 1: 1, 2: 55 }).map(strip), at);
  // the first versions: titles without tracker colours, then a season with them
  oldAward(earned, 2, R.seasonTitles(1, 7, {}).filter((t) => !t.color), at);
  oldAward(earned, 3, [...R.seasonTitles(1, 7, {}).filter((t) => !t.color), ...R.seasonTitles(2, 5, {})], at);
  // before the top 10 existed: place 7 was a "TOP 100"
  const top7 = { ...R.seasonTitles(1, -1, { 2: 50 })[0], src: { de: "Ranked Saison 1, Platz 7 im 2V2", en: "Ranked season 1, #7 in 2V2" } };
  oldAward(earned, 4, [...R.seasonTitles(1, 6, {}), top7, R.seasonTitles(1, -1, { 2: 50 })[1]], at);
  // a single title, events, an effect, a colour from elsewhere, a Diamond user's colours only
  oldAward(earned, 5, [...gcOnly, R.eventTitle("ewc", 3, "EWC"), { code: "fx:fire", text: "ON FIRE", look: "gold", rank: 48, fx: "fire", src: { de: "a", en: "b" } }, { code: "tc:pink", color: "pink", src: { de: "x", en: "x" } }], at);
  oldAward(earned, 6, R.seasonTitles(1, 4, {}), at);
  // so many seasons that the list of 200 dropped the first ones
  for (let s = 1; s <= 60; s++) oldAward(earned, 7, R.seasonTitles(s, 7, { 1: 5, 3: 40 }), at);
  const data = { picks: {}, imported: true, custom: [], earned };
  const before = clone(data);
  const moved = S.compactAll(data);
  assert.deepEqual(data, before, "the old data is not changed while moving");
  for (const pid of Object.keys(earned)) assert.deepEqual(shownNew(moved, pid), shownOld(earned[pid]), `player ${pid}`);
  assert.equal(moved.seasons[1], "1:7 1/1#1 1/2#55");
  assert.equal(moved.seasons[2], "1:7!", "no tracker colours: none appear");
  assert.deepEqual(moved.earned[4].map((t) => t.code), ["rs:1:top100:2", "tc:gold"], "what the short form cannot say stays written out");
  assert.equal(moved.earned[5].length, 4);
  assert.deepEqual(S.compactAll(clone(moved)), moved, "a second time changes nothing");
  assert.deepEqual(S.compactAll({ picks: {} }), { picks: {}, earned: {}, seasons: {} });
});

// ---------------------------------------------------------------- in the hub

function boot(t, state) {
  const league = { playerById: (s, id) => s.players.find((p) => p.id === id) || null, finishDuel: (s) => s };
  const titles = {
    TIER: { worlds_champion: 14 },
    KINDS: {},
    best: () => null,
    choices: () => [],
    chosen: () => null,
    describe: () => null,
    give: () => false,
    seasonYear: () => 2026,
    keyOf: (n) => String(n).toLowerCase(),
  };
  const engine = { matchTitleLines: () => [], bestTitle: () => null };
  const scopes = { titles, league, main: { engine } };
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-titles-s-"));
  fs.cpSync(PLUGIN_DIR, path.join(base, "builtin", "titles"), { recursive: true });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger: new Logger({ console: false }), pluginDirs: [{ path: path.join(base, "builtin"), source: "builtin" }] });
  kernel.game = { state: () => state, careerType: () => "player", save: () => true, scopeGet: (sc, n) => scopes[sc] && scopes[sc][n], scopeSet: (sc, n, v) => (scopes[sc][n] = v), scopes };
  const { objectTarget } = require("../core/kernel/hooks");
  for (const sc of ["titles", "league"]) kernel.addHookResolver(sc, (n) => (typeof scopes[sc][n] === "function" ? objectTarget(scopes[sc], n) : null));
  kernel.addHookResolver("engine", (n) => (typeof engine[n] === "function" ? objectTarget(engine, n) : null));
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  kernel.start();
  t.after(() => {
    kernel.stop();
    fs.rmSync(base, { recursive: true, force: true });
  });
  assert.equal(kernel.plugins.get("titles").status, "active");
  return { kernel, engine, pushed, svc: kernel.services.get("titles") };
}
const smallCareer = () => ({
  mode: "player",
  season: 1,
  currentDate: "2026-07-01",
  userTeamId: 1,
  userPlayerId: 10,
  teams: [{ id: 1, name: "Home", playerIds: [10, 11] }],
  players: [
    { id: 10, name: "Me", teamId: 1, isUser: true, titles: [] },
    { id: 11, name: "Mate", teamId: 1, titles: [] },
    { id: 20, name: "Rival", teamId: 2, titles: [] },
  ],
});

test("titles: an old save gets small when it is opened; the picks, the page and the match lines stay the same", async (t) => {
  const state = smallCareer();
  const earned = {};
  for (let s = 1; s <= 3; s++) {
    oldAward(earned, 10, R.seasonTitles(s, 6, { 2: 40 }), "2026-04-01");
    oldAward(earned, 11, R.seasonTitles(s, 7, {}), "2026-04-01");
    oldAward(earned, 20, R.seasonTitles(s, 7, { 1: 1 }), "2026-04-01");
  }
  oldAward(earned, 10, [R.eventTitle("tournaments", 4, "Cup")], "2026-04-02");
  state.rlcCore = { v: 1, settings: {}, plugins: { titles: { v: 1, data: { picks: { 10: "earn:rs:2:gc" }, imported: true, custom: [], earned } } } };
  const want = shownOld(earned[10]);
  const { kernel, engine } = boot(t, state);
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  const slot = state.rlcCore.plugins.titles;
  assert.equal(slot.v, 2);
  assert.deepEqual(slot.data.seasons, { 10: "1-3:6 1/2#40 2/2#40 3/2#40", 11: "1-3:7", 20: "1-3:7 1/1#1 2/1#1 3/1#1" });
  assert.deepEqual(Object.keys(slot.data.earned), ["10"]);
  assert.deepEqual(slot.data.earned[10].map((x) => x.code), ["ev:tournaments:4"]);
  const view = await kernel.invoke("titles", "view");
  const me = view.players.find((p) => p.id === 10);
  assert.deepEqual(me.choices.filter((c) => c.kind === "earned" && !c.key.startsWith("earn:tr:")).map((c) => [c.key.slice(5), c.display]), want.titles.map((x) => [x[0], x[1]]));
  assert.ok(me.choices.some((c) => c.key === "earn:tr:goals"), "the season's colours still colour the trackers");
  const lines = engine.matchTitleLines(state, [10, 11, 20]);
  assert.ok(lines.includes("@you\tSeason15GrandChampion\tS2 GRAND CHAMPION"), "the pick");
  assert.ok(lines.includes("rival\tAutoTour_01_SuperSonicLegend_2\tS1 #1 1V1"), "a pro's best title, the oldest of equals as before");
  const saved = JSON.stringify(slot);
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  assert.equal(JSON.stringify(slot), saved, "opened again: nothing changes");
});

test("titles: a season's end through the service: stored small, new ones counted, a notice each for the user", (t) => {
  const state = smallCareer();
  const { svc, pushed, kernel } = boot(t, state);
  assert.equal(svc.awardSeason(state, 11, 1, 7, { 1: 3 }), 9, "3 titles, 5 colours, a top 10 (its colour is there already)");
  assert.equal(svc.awardSeason(state, 11, 1, 7, { 1: 3 }), 0, "once");
  assert.equal(svc.awardSeason(state, 11, 2, 7, {}), 3, "the colours are there already");
  assert.equal(svc.awardSeason(state, 11, 3, -1, {}), 0);
  const d = state.rlcCore.plugins.titles.data;
  assert.equal(d.seasons[11], "1-2:7 1/1#3");
  assert.equal(d.earned[11], undefined);
  assert.equal(svc.award(state, 11, R.seasonTitles(2, 7, {})[2]), false, "award knows the titles of the short form");
  // the same season again with more: what is new is kept too
  assert.equal(svc.awardSeason(state, 11, 2, 7, { 2: 1 }), 2);
  assert.deepEqual(d.earned[11].map((x) => x.code), ["rs:2:top1:2", "tc:pink"]);
  // the user: a notice for every new title and colour, in the order they were always given
  pushed.length = 0;
  svc.awardSeason(state, 10, 1, 5, {});
  assert.deepEqual(pushed.map((m) => m.data.text || m.data.color), ["lime", "ice", "S1 CHAMPION", "purple"]);
  kernel.settings.set("titles", "earned", false);
  assert.equal(svc.awardSeason(state, 11, 4, 7, {}), 0, "switched off: nothing");
});
