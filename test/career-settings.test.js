"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const plugin = require("../core/plugins/career-settings/main");
const FF = require("../core/plugins/career-settings/forfeits");
const manifest = require("../core/plugins/career-settings/plugin.json");
const { filterGroups, settingText, fold } = require("../core/renderer/page-settings");

/** the hub's league.js editCareerSettings, as it behaves: checks the value, nothing asked = only what is set */
function hubEdit(state, ask = {}) {
  const ok = {
    difficulty: ["beginner", "amateur", "semipro", "professional", "worldclass", "legendary", "ultimate"],
    seriesLength: ["quick", "shortened", "authentic"],
    botSystem: ["classic", "players", "switching"],
  };
  for (const [k, v] of Object.entries(ask)) if (v !== undefined && !ok[k].includes(v)) return { ok: false, error: `Invalid ${k}.` };
  for (const [k, v] of Object.entries(ask)) if (v !== undefined) state[k] = v;
  return { ok: true, difficulty: state.difficulty || "professional", seriesLength: state.seriesLength || "shortened", botSystem: state.botSystem || "switching" };
}

const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

/** a plugin context with what this plugin uses */
function fakeCtx(state) {
  const values = new Map();
  const handlers = {};
  const changed = [];
  const logs = [];
  let saves = 0;
  const sent = [];
  const after = {};
  const around = {};
  const provided = {};
  const ctx = {
    hooks: { has: () => true, after: (id, fn) => (after[id] = fn), around: (id, fn) => (around[id] = fn) },
    services: { has: (n) => n === "bm-plugin", get: () => ({ send: (cmd, p) => sent.push({ cmd, ...p }) && true }), provide: (n, s) => (provided[n] = s) },
    log: { info: (m) => logs.push(m), warn: (m) => logs.push("WARN " + m) },
    game: {
      state: () => state,
      get: (scope, name) => (scope === "league" && name === "editCareerSettings" ? hubEdit : scope === "league" && name === "addDays" ? addDays : undefined),
      save: () => saves++,
    },
    events: { on: (name, fn) => ((handlers[name] = handlers[name] || []).push(fn)) },
    settings: {
      get: (k) => (values.has(k) ? values.get(k) : manifest.settings.find((s) => s.key === k).default),
      set: (k, v) => {
        const before = ctx.settings.get(k);
        values.set(k, v);
        for (const fn of changed) fn({ key: k, value: v, before });
      },
      onChange: (fn) => changed.push(fn),
    },
  };
  return { ctx, emit: (name, e) => (handlers[name] || []).forEach((fn) => fn(e)), values, logs, saves: () => saves, sent, locker: (m) => after["main:exportLocker"](undefined, [m]), around, provided };
}

const career = () => ({
  difficulty: "worldclass",
  seriesLength: "authentic",
  fixtures: [
    { id: 5, homeId: 1, awayId: 2 },
    { id: 6, kickoff: true, matchLength: "TenMinutes" },
    { id: 7, rlcRanked: true, kickoff: true, teamSize: 2 },
    { id: 8, rlcEvent: { owner: "tournaments" } },
    { id: 9, rlcEvent: { owner: "ewc" } },
  ],
});

test("career settings: the settings show what the loaded career has", () => {
  const state = career();
  const f = fakeCtx(state);
  plugin(f.ctx);
  assert.equal(f.values.get("difficulty"), "worldclass");
  assert.equal(f.values.get("seriesLength"), "authentic");
  assert.equal(f.values.has("botSystem"), false, "the default already says V3");
  assert.equal(f.saves(), 0, "reading changes nothing");
  // another career is loaded
  const other = { difficulty: "beginner", fixtures: [] };
  f.emit("game:career-loaded", { state: other });
  assert.equal(f.values.get("difficulty"), "beginner");
});

test("career settings: a change goes into the career through the hub's own editor, and is saved", () => {
  const state = career();
  const f = fakeCtx(state);
  plugin(f.ctx);
  f.ctx.settings.set("difficulty", "legendary");
  assert.equal(state.difficulty, "legendary");
  assert.equal(f.saves(), 1);
  f.ctx.settings.set("botSystem", "classic");
  assert.equal(state.botSystem, "classic");
  // refused by the hub: the setting goes back to what the career has
  f.ctx.settings.set("seriesLength", "weird");
  assert.equal(state.seriesLength, "authentic");
  assert.equal(f.values.get("seriesLength"), "authentic");
  assert.ok(f.logs.some((l) => /WARN career seriesLength not changed/.test(l)));
});

test("career settings: nothing is written in Kick Off or without a career", () => {
  const ko = { kickoff: { kits: {} }, difficulty: "professional", fixtures: [] };
  const f = fakeCtx(ko);
  plugin(f.ctx);
  f.ctx.settings.set("difficulty", "ultimate");
  assert.equal(ko.difficulty, "professional");
  assert.equal(f.saves(), 0);
  assert.equal(plugin.isCareer(null), false);
});

test("career settings: 10 and 20 minutes go on the fixture, a length the hub set stays", () => {
  const state = career();
  const f = fakeCtx(state);
  plugin(f.ctx);
  f.ctx.settings.set("matchLength", 20);
  f.emit("game:match-starting", { state, args: [5] });
  assert.equal(state.fixtures[0].matchLength, "TwentyMinutes");
  assert.deepEqual(f.sent.at(-1), { cmd: "match-length", seconds: 0, match: 5 });
  // back to 5 minutes: the length we set goes again (the hub's default)
  f.ctx.settings.set("matchLength", 5);
  f.emit("game:match-starting", { state, args: [5] });
  assert.equal(state.fixtures[0].matchLength, undefined);
  assert.equal(state.fixtures[0].rlcMatchLength, undefined);
  const own = { fixtures: [{ id: 9, matchLength: "TenMinutes" }] };
  assert.equal(plugin.applyLength(own, 9, "FiveMinutes").matchLength, "TenMinutes");
  assert.equal(plugin.applyLength(own, 9, "nonsense").matchLength, "TenMinutes");
});

test("career settings: 1 to 4 minutes are 5-minute matches with the plugin's clock, for every game", () => {
  const state = career();
  const f = fakeCtx(state);
  plugin(f.ctx);
  f.ctx.settings.set("matchLength", 2);
  f.emit("game:match-starting", { state, args: [5] });
  assert.equal(state.fixtures[0].matchLength, undefined, "played as 5 minutes");
  assert.deepEqual(f.sent.at(-1), { cmd: "match-length", seconds: 120, match: 5 });
  f.locker({ id: 5 }); // game 2 of the series
  assert.equal(f.sent.length, 2, "again before each game");
});

test("career settings: ranked and tournaments can have their own length", () => {
  const state = career();
  const f = fakeCtx(state);
  plugin(f.ctx);
  f.ctx.settings.set("matchLength", 10);
  const len = (id) => plugin.minutesFor(state.fixtures.find((x) => x.id === id), (k) => f.ctx.settings.get(k));
  assert.deepEqual([len(5), len(7), len(8), len(9)], [10, 10, 10, 10], "as career matches by default");
  f.ctx.settings.set("matchLengthRanked", 3);
  f.ctx.settings.set("matchLengthTournaments", 20);
  assert.deepEqual([len(5), len(7), len(8), len(9)], [10, 3, 20, 20]);
  f.emit("game:match-starting", { state, args: [7] });
  assert.equal(state.fixtures[2].matchLength, undefined);
  assert.deepEqual(f.sent.at(-1), { cmd: "match-length", seconds: 180, match: 7 });
  assert.equal(plugin.kindOf({ rlcEvent: { owner: "other" } }), "career");
  // Kick Off (its own state): the game's own clock
  f.emit("game:match-starting", { state: { kickoff: {}, fixtures: [] }, args: [1] });
  assert.equal(f.sent.at(-1).seconds, 0);
  // a Kick Off match with a short length of its own (the bot presets' quick test): that clock
  f.emit("game:match-starting", { state: { kickoff: {}, fixtures: [{ id: 2, kickoff: true, rlcMinutes: 2 }] }, args: [2] });
  assert.deepEqual(f.sent.at(-1), { cmd: "match-length", seconds: 120, match: 2 });
  f.emit("game:match-starting", { state: { kickoff: {}, fixtures: [{ id: 3, kickoff: true }] }, args: [3] });
  assert.equal(f.sent.at(-1).seconds, 0, "and the next Kick Off has the game's own clock again");
});

test("career settings: the manifest's choices are the hub's", () => {
  const opts = (k) => manifest.settings.find((s) => s.key === k).options.map((o) => o.value);
  assert.deepEqual(opts("difficulty"), ["beginner", "amateur", "semipro", "professional", "worldclass", "legendary", "ultimate"]);
  assert.deepEqual(opts("seriesLength"), ["quick", "shortened", "authentic"]);
  // the hub's three, then ours (bot-tuning adds them to the hub's list)
  const ours = require("../core/plugins/bot-tuning/brain").SYSTEMS.map((s) => s.id);
  assert.deepEqual(ours, ["bh-brain-v1"], "ids are in careers: never rename one");
  assert.deepEqual(opts("botSystem"), ["classic", "players", "switching", ...ours]);
  assert.equal(manifest.settings.find((s) => s.key === "botSystem").default, "switching", "V3 stays the default");
  assert.deepEqual(opts("matchLength"), plugin.MINUTES);
  assert.deepEqual(opts("matchLengthRanked"), [0, ...plugin.MINUTES]);
  assert.deepEqual(opts("matchLengthTournaments"), [0, ...plugin.MINUTES]);
  assert.deepEqual(opts("simGoals"), ["real", "game"]);
  for (const s of manifest.settings) assert.equal(s.scope, "save", `${s.key} belongs to the career`);
});

test("settings: V3 is locked by \"One bot per player\", not while the original bots are on", () => {
  const { SettingsRegistry } = require("../core/kernel/settings");
  const bots = require("../core/plugins/bot-tuning/plugin.json");
  const state = {};
  /** @type {any} */
  const store = {};
  const reg = new SettingsRegistry({ file: { load: () => store, save: () => {}, saveSoon: () => {} }, getState: () => state });
  reg.define("career-settings", manifest.settings);
  reg.define("bot-tuning", bots.settings);
  const locked = () => !!reg._lock("career-settings", reg.def("career-settings", "botSystem"), state).locked;
  assert.equal(locked(), true, "one bot per player is on by default");
  store.values = { "bot-tuning": { originalBots: true } };
  assert.equal(locked(), false);
  store.values = { "bot-tuning": { oneBot: false } };
  assert.equal(locked(), false);
});

test("settings search: every word, any language, umlauts and case ignored", () => {
  const groups = [
    { owner: "core", info: { name: "BoostHub" }, settings: [{ key: "autoUpdate", section: "updates", label: { de: "Automatische Updates", en: "Automatic updates" } }] },
    { owner: "career-settings", info: { name: "Karriere-Einstellungen" }, settings: manifest.settings },
    {
      owner: "car-presets",
      info: { name: "Auto-Presets" },
      settings: [
        { key: "noticePosition", section: "car-presets.rl", label: { de: "Hinweise im Spiel", en: "Notices in the match" }, options: [{ value: "top-left", label: { de: "Oben links", en: "Top left" } }] },
        { key: "scoreboard", label: { de: "Anzeigetafel im Spiel", en: "Scoreboard in the match" } },
      ],
    },
  ];
  const text = (g, s) => settingText(null, g, s);
  const keys = (q) => filterGroups(groups, q, text).flatMap((g) => g.settings.map((s) => s.key));
  assert.deepEqual(keys("schwierigkeit"), ["difficulty"]);
  assert.deepEqual(keys("Difficulty"), ["difficulty"]);
  assert.deepEqual(keys("anzeigetafel"), ["scoreboard"]);
  assert.deepEqual(keys("oben links"), ["noticePosition"], "an option's text finds its setting");
  assert.deepEqual(keys("legendar"), ["difficulty"], "Legendär without the umlaut");
  assert.deepEqual(keys("spiel tafel"), ["scoreboard"], "words in any order");
  assert.deepEqual(keys("update"), ["autoUpdate"]);
  assert.deepEqual(keys("xyz"), []);
  assert.equal(filterGroups(groups, "  ", text), groups, "an empty search shows everything");
  assert.equal(fold("Größe Ä"), "grosse a");
});

test("career settings: a match with its own length (a showmatch) keeps it", () => {
  const get = (k) => ({ matchLength: 10 })[k];
  assert.equal(plugin.minutesFor({ id: 1, rlcMinutes: 3 }, get), 3);
  assert.equal(plugin.minutesFor({ id: 1, rlcMinutes: 7 }, get), 10, "not a length we know: the setting");
});

/** a career: the user (1) at club 10 with mates 2, 3; club 20 with three pros, one strong */
const ffCareer = () => ({
  currentDate: "2026-02-03",
  userTeamId: 10,
  userPlayerId: 1,
  teams: [
    { id: 10, name: "GHT", playerIds: [1, 2, 3] },
    { id: 20, name: "KC", playerIds: [21, 22, 23, 24] },
  ],
  players: [
    { id: 1, name: "ikwy", teamId: 10, rating: 80 },
    { id: 2, name: "Hyderr", teamId: 10, rating: 82 },
    { id: 3, name: "Gramma", teamId: 10, rating: 81 },
    { id: 21, name: "Vatira", teamId: 20, rating: 95, form: 1 },
    { id: 22, name: "Atow.", teamId: 20, rating: 88 },
    { id: 23, name: "juicy", teamId: 20, rating: 86 },
    { id: 24, name: "Sub", teamId: 20, rating: 70 },
  ],
  fixtures: [
    { id: 765, homeId: 20, awayId: 10, bestOf: 3, games: [{}] },
    { id: 7, homeId: 10, awayId: 20, rlcRanked: true, kickoff: true },
    { id: 8, homeId: 20, awayId: 30, spectating: true },
    { id: 300, kickoff: true, teamSize: 1, homeId: 10, awayId: 20, lineups: { 10: [1], 20: [23] }, rlcShow: { pid: 23 } },
  ],
});

test("forfeits: every match but ranked gets the opponents' nerve and the user's pause-menu forfeit", () => {
  const state = ffCareer();
  const fx = (id) => state.fixtures.find((f) => f.id === id);
  const r = FF.profileFor(state, fx(765), {});
  assert.equal(r.cmd.cmd, "forfeit-profile");
  assert.equal(r.cmd.match, 765);
  assert.equal(r.cmd.mode, 3);
  assert.deepEqual(r.cmd.teams.orange.names, ["Vatira", "Atow.", "juicy"], "the opponents (away or home), a line-up of three");
  assert.equal(r.cmd.teams.blue, null, "the user's side never gives up by itself");
  assert.deepEqual(r.cmd.you.names, ["ikwy", "Hyderr", "Gramma"]);
  assert.ok(r.orange.tolerance >= 2 && r.orange.perGoal > 0);
  // the next game of the series rolls its own mood
  const again = FF.profileFor({ ...state, fixtures: [{ ...fx(765), games: [{}, {}] }] }, { ...fx(765), games: [{}, {}] }, {});
  assert.notEqual(again.cmd.teams.orange.seed, r.cmd.teams.orange.seed);
  // a showmatch: the pro alone
  const show = FF.profileFor(state, fx(300), {});
  assert.deepEqual(show.cmd.teams.orange.names, ["juicy"]);
  assert.equal(show.cmd.mode, 1);
  assert.deepEqual(show.cmd.you.names, ["ikwy"]);
  // ranked sends its own; a match the user only watches has nobody to give up
  assert.equal(FF.profileFor(state, fx(7), {}), null);
  assert.equal(FF.profileFor(state, fx(8), {}), null);
  // switched off: bots only, the user only, nothing
  assert.equal(FF.profileFor(state, fx(765), { bots: false }).cmd.teams.orange, null);
  assert.equal(FF.profileFor(state, fx(765), { mine: false }).cmd.you, undefined);
  assert.equal(FF.profileFor(state, fx(765), { bots: false, mine: false }), null);
  // the strength the game plays them at and their head count
  const weak = FF.profileFor(state, fx(765), { rating: () => 62, mind: () => 30 });
  assert.ok(weak.orange.tolerance <= r.orange.tolerance, "weak and shaky players give up sooner");
});

test("forfeits: the profile goes to the plugin before every game, and is cleared when the match is over", () => {
  const state = ffCareer();
  const f = fakeCtx(state);
  plugin(f.ctx);
  f.locker({ id: 765 });
  const ff = f.sent.filter((x) => x.cmd === "forfeit-profile");
  assert.equal(ff.length, 1);
  assert.equal(ff[0].match, 765);
  assert.ok(ff[0].teams.orange && ff[0].you);
  f.locker({ id: 7 }); // ranked: its own
  assert.equal(f.sent.filter((x) => x.cmd === "forfeit-profile").length, 1);
  f.emit("game:match-finished", { state, ok: true });
  const last = f.sent.at(-1);
  assert.deepEqual([last.cmd, last.match, JSON.stringify(last.teams)], ["forfeit-profile", 765, "{}"]);
  f.ctx.settings.set("forfeitBots", false);
  f.ctx.settings.set("forfeitMine", false);
  const n = f.sent.length;
  f.locker({ id: 765 });
  assert.equal(f.sent.slice(n).filter((x) => x.cmd === "forfeit-profile").length, 0, "both off: nothing");
});

test("career settings: the first season keeps its pre-season window shut until the first split is over", () => {
  // the game's window: pre-season until 2025-10-10, the season, mid-season 2026-02-01 .. 2026-02-20
  const game = (state, date) => {
    const d = date || state.currentDate;
    if (d < "2025-10-10") return { open: true, kind: "pre-season", closesOn: "2025-10-10" };
    if (d >= "2026-02-01" && d <= "2026-02-20") return { open: true, kind: "mid-season", closesOn: "2026-02-20" };
    return { open: false, kind: "closed", nextOpens: d < "2026-02-01" ? "2026-02-01" : "2026-07-01" };
  };
  const state = { ...career(), season: 1, startDate: "2025-10-01", currentDate: "2025-10-02", events: [] };
  const f = fakeCtx(state);
  plugin(f.ctx);
  f.values.set("firstSplitLock", true); // off by default: the player switches it on
  const hook = f.around["league:transferWindow"];
  assert.ok(hook, "the window is hooked");
  const shut = hook(game, state, "2025-10-02");
  assert.deepEqual([shut.open, shut.kind, shut.nextOpens], [false, "closed", "2026-02-01"], "first season: shut until the mid-season window");
  assert.equal(hook(game, state, "2026-02-05").open, true, "the mid-season window opens as always");
  // a later season keeps its pre-season window
  assert.equal(hook(game, { ...state, season: 2 }, "2025-10-02").open, true);
  // the setting off
  f.values.set("firstSplitLock", false);
  assert.equal(hook(game, state, "2025-10-02").open, true);
});
