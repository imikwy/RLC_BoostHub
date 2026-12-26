"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");

const PLUGINS = path.join(__dirname, "..", "core", "plugins");
const H = require("../core/plugins/profiles/history");
const archive = require("../core/plugins/archives/lib");

// ---------------------------------------------------------------- a small career

const stats = (games = 0, goals = 0) => ({ games, wins: games, losses: 0, goals, assists: 1, saves: 2, shots: 9, mvps: 0 });
const person = (id, teamId, over = {}) => ({ id, name: `P${id}`, teamId, rating: 70 + id, age: 20, retired: false, season: stats(5, id), career: stats(), ...over });
const clubs = () => [0, 1, 2].map((id) => ({ id, name: `Club ${id}`, abbrev: `C${id}`, region: "eu", playerIds: [] }));
const event = (id, name, kind, end, places) => ({ id, name, kind, stage: "done", startDate: end, endDate: end, slots: [], standings: places.map((teamId, i) => ({ teamId, placement: i + 1, points: 10 - i, prize: 100 - i })) });

function career(over = {}) {
  return {
    mode: "manager",
    season: 1,
    startDate: "2025-10-01",
    currentDate: "2025-10-01",
    userTeamId: 0,
    userRegion: "eu",
    regions: [{ id: "eu", name: "Europe" }],
    teams: clubs(),
    players: [person(1, 0), person(2, 1), person(3, -1), person(4, 2)],
    fixtures: [],
    events: [],
    regionEvents: {},
    ranking: {},
    seasonHistory: [],
    news: [],
    ...over,
  };
}
const by = (state, id) => state.players.find((p) => p.id === id);
const club = (state, id) => state.teams.find((t) => t.id === id);
/** as the game does it: the player is moved, then we hear of it */
function move(state, data, id, to, fee) {
  const p = by(state, id);
  const was = H.clubNow(p);
  p.teamId = to == null ? -1 : to;
  return H.transfer(state, data, p, was, to == null ? null : club(state, to), fee);
}
/** the season ends: the game's archive, new numbers, everybody a point better */
function nextSeason(state, end, start) {
  state.seasonHistory.push(structuredClone({ season: state.season, startDate: state.startDate, endDate: end, userTeamId: state.userTeamId, regions: state.regions, teams: state.teams, players: state.players.map(({ rating, ...p }) => p), events: state.events, regionEvents: {}, ranking: state.ranking, fixtures: [] }));
  state.season++;
  state.currentDate = start;
  state.events = [];
  for (const p of state.players) Object.assign(p, { season: stats(), rating: p.rating + 1 });
}
const opts = (state) => ({ season: (n) => archive.season(state, n) });

// ---------------------------------------------------------------- the history

test("profiles: every season with its club, the overall it began with, and its numbers", () => {
  const state = career();
  const data = H.defaults();
  H.sync(state, data);
  by(state, 1).rating = 75; // better during the season: the start counts
  state.currentDate = "2026-01-10";
  H.sync(state, data);
  move(state, data, 1, 1, 250000);
  nextSeason(state, "2026-09-20", "2026-10-01");
  H.sync(state, data);

  const p = H.player(state, data, 1, opts(state));
  assert.deepEqual(p.seasons.map((s) => [s.season, s.ovr, s.clubs.map((c) => c.abbrev).join(">"), s.stats.goals, s.now]), [[2, 76, "C1", 0, true], [1, 71, "C0>C1", 1, false]]);
  assert.deepEqual(p.moves.map((m) => [m.date, m.fromName, m.toName, m.fee]), [["2026-01-10", "Club 0", "Club 1", 250000]]);
  assert.equal(p.late, false, "written down from the first day");
});

test("profiles: titles and places belong to the club a player had on that day", () => {
  const state = career();
  const data = H.defaults();
  H.sync(state, data);
  state.events.push(event(1, "Open 1", "open", "2025-11-20", [0, 1, 2]));
  state.currentDate = "2026-01-10";
  move(state, data, 1, 1, 1000);
  state.events.push(event(2, "Paris Major", "major", "2026-05-20", [2, 1, 0]), event(3, "Open 5", "open", "2026-04-01", [0, 2, 1]));
  state.currentDate = "2026-06-01";
  const p = H.player(state, data, 1, opts(state));
  assert.deepEqual(p.honours.map((x) => [x.name, x.club, x.label, x.title]), [["Paris Major", "Club 1", "2", false], ["Open 1", "Club 0", "1", true]], "the Open his old club won later is not his, a third place in an Open is no line");
  assert.deepEqual(p.titles, { all: 1, worlds: 0, major: 0, open: 1, other: 0 });

  const t = H.team(state, data, 0, opts(state));
  assert.equal(t.titles.open, 2);
  assert.deepEqual(t.results.map((x) => x.name), ["Paris Major", "Open 5", "Open 1"]);
  assert.deepEqual(t.moves.map((m) => [m.name, m.in, m.toName, m.fee]), [["P1", false, "Club 1", 1000]]);
});

test("profiles: a cup of one or two is the club's, not everybody's in it", () => {
  const state = career();
  const data = H.defaults();
  H.sync(state, data);
  const tour = (id, teamSize) => ({ id, name: `Cup ${id}`, season: 1, startDate: "2025-12-01", endDate: "2025-12-02", status: "done", teamSize, ai: true, result: { placings: [{ teamId: 0, place: 1 }, { teamId: 1, place: 2 }] } });
  state.currentDate = "2026-01-01";
  const o = { season: (n) => archive.season(state, n, { list: [], archive: [tour(1, 1), tour(2, 3)] }) };
  assert.deepEqual(H.player(state, data, 1, o).honours.map((x) => x.name), ["Cup 2"]);
  assert.equal(H.team(state, data, 0, o).titles.other, 2);
});

test("profiles: let go and signed on one day is one move; who is moved without a transfer is found the same day", () => {
  const state = career();
  const data = H.defaults();
  H.sync(state, data);
  state.currentDate = "2025-11-01";
  move(state, data, 1, null, 0);
  move(state, data, 3, 2, 0);
  move(state, data, 1, 2, 0);
  assert.deepEqual(data.moves.map((m) => m.slice(2)), [[3, -1, 2, 0], [1, 0, 2, 0]]);
  move(state, data, 1, 0, 0); // and back again
  by(state, 2).teamId = 0; // the editor
  by(state, 4).retired = true;
  state.currentDate = "2025-11-02";
  H.sync(state, data);
  H.sync(state, data);
  assert.deepEqual(data.moves.slice(3).map((m) => m.slice(2)), [[2, 1, 0, null], [4, 2, H.RETIRED, null]], "no fee is known, and once is enough");
});

test("profiles: a career that was running already tells what its seasons and news still know", () => {
  const state = career({ season: 1 });
  nextSeason(state, "2026-09-20", "2026-10-01"); // P1 at club 0
  by(state, 1).teamId = 1;
  nextSeason(state, "2027-09-20", "2027-10-01"); // at club 1
  state.currentDate = "2027-12-24";
  by(state, 1).teamId = 2;
  state.news = [{ category: "transfer", date: "2027-11-05", playerId: 1, teamId: 2, fromTeamId: 1, data: { kind: "signing", fee: 90000 } }];
  const data = H.defaults();
  H.sync(state, data);
  const p = H.player(state, data, 1, opts(state));
  assert.equal(p.late, true);
  assert.deepEqual(p.seasons.map((s) => [s.season, s.ovr, s.clubs.map((c) => c.abbrev).join(">")]), [[3, 73, "C1>C2"], [2, null, "C1"], [1, null, "C0"]], "no overall is made up");
  assert.deepEqual(p.moves.map((m) => [m.date, m.season, m.fromName, m.toName, m.fee]), [["2027-11-05", 3, "Club 1", "Club 2", 90000], [null, 2, "Club 0", "Club 1", null]]);
});

test("profiles: a club that is gone keeps its name, and forgotten people take no room", () => {
  const state = career();
  const data = H.defaults();
  H.sync(state, data);
  state.currentDate = "2025-11-01";
  move(state, data, 1, 2, 500);
  move(state, data, 1, 1, 700);
  state.teams = state.teams.filter((t) => t.id !== 2);
  assert.deepEqual(H.player(state, data, 1, opts(state)).moves.map((m) => m.fromName), ["Club 2", "Club 0"]);
  state.players = state.players.filter((p) => p.id !== 3);
  nextSeason(state, "2026-09-20", "2026-10-01");
  H.sync(state, data);
  assert.equal(data.at[3], undefined);
  assert.equal(data.ovr[1][3], undefined);
  assert.equal(H.player(state, data, 99, opts(state)), null);
});

test("profiles: a friend who comes into a career later sees its earlier seasons too", () => {
  const state = career({ ranking: { 0: 30, 1: 20, 2: 10 } });
  const data = H.defaults();
  H.sync(state, data);
  state.events.push(event(1, "Open 1", "open", "2025-11-20", [0, 1, 2]), event(2, "Paris Major", "major", "2026-05-20", [2, 0, 1]));
  state.currentDate = "2026-01-10";
  move(state, data, 1, 1, 90000);
  state.duels = { season: 1, sides: [], events: [] };
  nextSeason(state, "2026-09-20", "2026-10-01");
  H.sync(state, data);
  H.keepPast(state, data, opts(state).season);
  assert.deepEqual(Object.keys(data.past), ["1"]);
  // what goes to the friend: the world without the game's archive
  const theirs = structuredClone({ ...state, seasonHistory: [] });
  const shared = JSON.parse(JSON.stringify(data));
  for (const id of [1, 2, 4]) {
    const host = H.player(state, data, id, opts(state));
    const friend = H.player(theirs, shared, id, opts(theirs));
    for (const p of [host, friend]) for (const s of p.seasons) for (const k of ["wins", "losses", "shots"]) delete s.stats[k]; // (not shown)
    assert.deepEqual(friend, host, "player " + id);
  }
  for (const id of [0, 1, 2]) assert.deepEqual(H.team(theirs, shared, id, opts(theirs)), H.team(state, data, id, opts(state)), "club " + id);
  assert.ok(JSON.stringify(data.past).length < 700, "and it stays small");
});

// ---------------------------------------------------------------- in the hub

function scope(globals) {
  const sandbox = vm.createContext(globals);
  return (code, value) => {
    sandbox.__v = value;
    return vm.runInContext(code, sandbox);
  };
}

test("profiles: the game's own transfers are written down with their fee", async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-pf-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const builtin = path.join(base, "builtin");
  for (const id of ["profiles", "archives"]) fs.cpSync(path.join(PLUGINS, id), path.join(builtin, id), { recursive: true });
  const state = career();
  const main = scope({ state, saveState() {}, snapshot: () => ({ career: state }) });
  const league = scope({
    completeTransfer(s, p, from, to, fee) {
      p.teamId = to ? to.id : -1;
      return fee;
    },
  });
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.3.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main, league }, engine: { advance: () => ({}) }, logger: logger.child("game") }).attach();
  kernel.start();
  t.after(() => kernel.stop());
  assert.equal(kernel.plugins.get("profiles").status, "active", kernel.plugins.get("profiles").problems.join("; "));
  kernel.events.emit("game:career-loaded", { state, type: "manager" });
  state.currentDate = "2025-11-03";
  assert.equal(kernel.game.scopeGet("league", "completeTransfer")(state, by(state, 2), club(state, 1), club(state, 0), 120000), 120000, "the game gets its answer");
  const p = await kernel.invoke("profiles", "player", { id: 2 });
  assert.deepEqual(p.moves.map((m) => [m.date, m.fromName, m.toName, m.fee]), [["2025-11-03", "Club 1", "Club 0", 120000]]);
  const c = await kernel.invoke("profiles", "team", { id: 0 });
  assert.deepEqual(c.moves.map((m) => [m.name, m.in, m.here]), [["P2", true, true]]);
  assert.equal(await kernel.invoke("profiles", "player", { id: "x" }), null);
});

// ---------------------------------------------------------------- the windows

/** run ui.js against a small window; answers(kind, id) is the main part */
async function windows(answer, { known = () => true, user = null } = {}) {
  const hooks = {};
  const snap = { career: { startDate: "2025-10-01", season: 1, currentDate: "2026-01-01", fixtures: [], players: [], userTeamId: 0, userPlayerId: user } };
  const fill = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m)) : s);
  const ctx = {
    t: (x, v) => fill(typeof x === "object" ? x.en : String(x), v),
    invoke: async (kind, q) => answer(kind, q.id),
    game: { has: () => true, get: (n) => (n === "S" ? snap : (id) => ({ ratingKnown: known(id) })) },
    ui: { money: (n) => "$" + n },
    hooks: { around: (id, fn) => (hooks[id] = fn) },
    log: { warn() {} },
  };
  const before = { RLC: global.RLC, document: global.document };
  global.RLC = {};
  const clicks = [];
  global.document = { querySelectorAll: () => [], addEventListener: (type, fn) => clicks.push(fn), removeEventListener() {} };
  require("../core/plugins/profiles/ui.js")(ctx);
  const api = global.RLC.profiles;
  return { api, clicks, open: (hook, x) => hooks[hook](() => '<div class="modal-b"><div class="btnrow">x</div></div>', x), done: async () => (await new Promise((r) => setTimeout(r, 5)), Object.assign(global, before)) };
}
const seasonRow = { season: 1, seasonLabel: null, now: true, ovr: 84, clubs: [{ id: 0, name: "A<b>", abbrev: "A" }], stats: stats(3, 4) };
const none = { all: 0, worlds: 0, major: 0, open: 0, other: 0 };

test("profiles: the player window shows the history, but no overall you have not scouted", async () => {
  const data = { id: 7, since: "2025-10-01", late: false, seasons: [seasonRow], moves: [{ date: "2025-12-01", season: 1, from: -1, fromName: null, to: 0, toName: "A<b>", fee: 0 }], honours: [], titles: none };
  for (const known of [true, false]) {
    const w = await windows(() => data, { known: () => known });
    try {
      const first = w.open("hub:playerModalHtml", { id: 7 });
      assert.match(first, /data-pf="player7" hidden><\/div><div class="btnrow"/, "its place is kept until the answer is there");
      await w.api.get("player", 7);
      const html = w.open("hub:playerModalHtml", { id: 7 });
      assert.match(html, known ? /<td>84<\/td>/ : /<td>\?<\/td>/);
      if (!known) assert.doesNotMatch(html, /84/);
      assert.match(html, /A&lt;b&gt;/);
      assert.doesNotMatch(html, /A<b>|undefined|NaN|\[object/);
      assert.match(html, /Free agent/);
      assert.match(html, /data-action="club-detail" data-team="0"/);
    } finally {
      await w.done();
    }
  }
  const own = await windows(() => data, { known: () => false, user: 7 });
  try {
    assert.equal(own.api.ovrText(seasonRow, 7), "84", "your own is no secret");
  } finally {
    await own.done();
  }
});

test("profiles: the club window has titles, seasons and who came and went; national teams stay as they are", async () => {
  const data = { id: 0, since: "2025-12-24", late: true, titles: { ...none, all: 1, major: 1 }, seasons: [{ season: 1, seasonLabel: "2021/22", now: true, world: 3, region: 1, points: 40, titles: 1 }], results: [{ season: 1, seasonLabel: "2021/22", name: "Paris Major", place: 1, label: "1", title: true, who: null }], moves: [{ date: "2025-12-30", season: 1, pid: 9, name: "zen", here: true, in: true, from: 1, fromName: "KC", to: 0, toName: "A", fee: 575000 }] };
  const w = await windows(() => data);
  try {
    await w.api.get("team", 0);
    const html = w.open("hub:clubModalHtml", { id: 0 });
    for (const x of ["Paris Major", "2021/22", "#3", "zen", "KC", "$575000", "New arrival", 'data-action="player-detail" data-pid="9"', "24 Dec 2025"]) assert.ok(html.includes(x), x);
    assert.doesNotMatch(html, /undefined|NaN/);
    assert.doesNotMatch(w.open("hub:clubModalHtml", { id: 5, national: true }), /data-pf/);
  } finally {
    await w.done();
  }
});

test("profiles: a long list is short first, and one press shows all of it", async () => {
  const results = Array.from({ length: 30 }, (_, i) => ({ season: 1, seasonLabel: null, name: `Cup no. ${i}`, place: 1, label: "1", title: true, who: null }));
  const data = { id: 0, since: "2025-10-01", late: false, titles: { ...none, all: 30, other: 30 }, seasons: [], results, moves: [] };
  const w = await windows(() => data);
  try {
    await w.api.get("team", 0);
    const html = w.open("hub:clubModalHtml", { id: 0 });
    assert.equal(html.match(/Cup no\. /g).length, 12);
    assert.match(html, /<button[^>]* data-pf-more[^>]*>Show all \(30\)</);
    const place = { dataset: { pf: "team0" }, innerHTML: "" };
    const button = { closest: (q) => (q === "[data-pf-more]" ? button : q === "[data-pf]" ? place : null) };
    w.clicks[0]({ target: button, preventDefault() {}, stopPropagation() {} });
    assert.equal(place.innerHTML.match(/Cup no\. /g).length, 30);
    assert.doesNotMatch(place.innerHTML, /data-pf-more/);
  } finally {
    await w.done();
  }
});

test("profiles: friends in one career share what was written down", () => {
  const { worldOf } = require("../core/plugins/together/world");
  const state = career({ rlcCore: { plugins: { profiles: { v: 1, data: { since: "2025-10-01" } }, ranked: { v: 1, data: {} } } } });
  const world = worldOf(state);
  assert.ok(world.boost.profiles);
  assert.equal(world.boost.ranked, undefined);
});
