"use strict";

/**
 * A made-up player career for Road to Pro, run by the real Kernel with the real "ranked" and "road-to-pro" plugins.
 * Only the game itself (RL Career Hub's own engine and Rocket League) is a stand-in: fakeGame() below has just the
 * functions the two plugins call. Nobody's save is in here: every name is invented.
 *
 * Used by test/road-to-pro-v4.test.js and by scripts/road-preview.js (the pages in a browser).
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { Kernel } = require("../../core/kernel/kernel");
const { Logger } = require("../../core/kernel/logger");
const { GameAdapter } = require("../../core/game/adapter");
const { addDays } = require("../../core/plugins/road-to-pro/logic");

const PLUGINS = path.join(__dirname, "..", "..", "core", "plugins");

const CLUBS = {
  eu: ["Northgate", "Atlas Union", "Riverside RL", "Kestrel", "Blauwerk", "Harbour Nine", "Old Town Esports", "Meridian", "Copper Lane", "Fjordline", "Lantern", "Quarry Street"],
  na: ["Mesa Verde", "Bay Signal", "Granite Peak", "Ironwood", "Lakeshore"],
  sam: ["Cordilheira", "Rio Claro RL", "Pampa Norte"],
  mena: ["Dune Falcons", "Oasis Nine", "Red Harbour"],
  apac: ["Kitakaze", "Han River", "Coral Bay"],
  oce: ["Southern Cross RL", "Tidewater", "Outback Five"],
  ssa: ["Table Bay", "Savanna RL", "Highveld"],
};

/** the RLCS season of a career, the way the game keeps it (state.events, state.duels) */
function season(state, year) {
  const on = (md) => `${md >= "10" ? year : year + 1}-${md}`;
  let id = 1;
  const ev = (kind, split, index, name, start, days) => ({ id: id++, kind, split, index, name, startDate: on(start), endDate: addDays(on(start), days - 1), stage: "pending", field: [], standings: [] });
  state.events = [
    ev("open", 1, 1, "Open 1", "11-14", 3), ev("open", 1, 2, "Open 2", "01-16", 3), ev("open", 1, 3, "Open 3", "01-30", 3), ev("major", 1, 1, "Boston Major", "02-19", 5),
    ev("open", 2, 4, "Open 4", "03-27", 3), ev("open", 2, 5, "Open 5", "04-10", 3), ev("open", 2, 6, "Open 6", "04-24", 3), ev("major", 2, 2, "Paris Major", "05-20", 5),
    ev("lcq", 3, 1, "Last Chance Qualifier", "08-07", 3), ev("worlds", 3, 1, "World Championship", "09-15", 6),
  ];
  const duel = (mode, kind, regionId, start, days) => ({ mode, kind, regionId, startDate: on(start), endDate: addDays(on(start), days - 1), stage: "pending" });
  state.duels = { season: state.season, events: [...Object.keys(CLUBS).flatMap((reg) => [duel(1, "open", reg, "06-13", 3), duel(2, "open", reg, "07-11", 3)]), duel(1, "finals", null, "09-17", 3), duel(2, "finals", null, "09-18", 4)] };
  state.splitRanking = { 1: {}, 2: {} };
}
/** the game's side of a day: an event that is over has its table, and October starts the next season */
function playSeason(state) {
  if (!state.events) return;
  const POINTS = [15, 10, 7, 7, 5, 5, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1];
  for (const e of state.events) {
    if (e.stage === "done" || e.endDate >= state.currentDate) continue;
    e.stage = "done";
    const turn = (list) => list.map((t, i) => [t, (i * 7 + e.id * 3) % 11 + i / 4]).sort((a, b) => a[1] - b[1]).map((x) => x[0]).slice(0, 16);
    const clubs = state.teams.filter((t) => CLUBS[t.region]?.includes(t.name));
    const place = (i) => (i < 2 ? i + 1 : i < 4 ? 4 : i < 6 ? 6 : i < 8 ? 8 : i < 12 ? 12 : 16);
    if (e.kind === "open")
      for (const reg of Object.keys(CLUBS)) {
        const order = turn(clubs.filter((t) => t.region === reg));
        order.forEach((t, i) => (state.splitRanking[e.split][t.id] = (state.splitRanking[e.split][t.id] || 0) + POINTS[i]));
        if (reg === "eu") e.standings = order.map((t, i) => ({ teamId: t.id, placement: place(i), points: POINTS[i] }));
      }
    else e.standings = turn(clubs).map((t, i) => ({ teamId: t.id, placement: place(i), points: POINTS[i] }));
  }
  const last = state.events.at(-1).endDate;
  if (state.currentDate > last && state.currentDate.slice(5) >= "10-01") {
    state.season++;
    season(state, Number(state.currentDate.slice(0, 4)));
  }
}

/** a career on its first day: the user (1) in a club, 32 clubs of three or four players in seven regions, free agents */
function makeState(opts = {}) {
  const teams = [];
  const players = [];
  let id = 1;
  const stats = () => ({ games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 });
  const add = (p) => {
    players.push({ id, form: 0, age: 20, season: stats(), career: stats(), followers: 4000, nation: "Sweden", ...p });
    const team = teams.find((t) => t.id === p.teamId);
    if (team) team.playerIds.push(id);
    return id++;
  };
  let tid = 10;
  for (const [region, names] of Object.entries(CLUBS))
    for (const name of names) {
      teams.push({ id: tid, name, abbrev: name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase(), region, playerIds: [], lineup: [], budget: 50000, history: [], manager: { id: 900 + tid, name: "Coach" } });
      tid += 10;
    }
  add({ name: opts.name || "nova", teamId: 10, rating: 62, isUser: true, age: 15, followers: 40, wage: 400, contractSeasons: 2 });
  teams.forEach((t, k) => {
    const inRegion = teams.filter((x) => x.region === t.region).indexOf(t);
    const top = Math.max(58, 91 - inRegion * 3 - (t.region === "eu" || t.region === "na" ? 0 : 5));
    for (let i = 0; i < (k % 4 === 1 ? 4 : 3); i++) add({ name: `${t.abbrev.toLowerCase()}_${["ax", "vey", "lum", "rook"][i]}`, teamId: t.id, rating: top - i * 2, contractSeasons: 2 });
    t.lineup = t.playerIds.slice(0, 3);
  });
  for (let k = 0; k < 14; k++) add({ name: ["mirow", "tessel", "okapi", "brisk", "dovetail", "haru", "lintel", "pocket", "saffron", "tundra", "velcro", "wicker", "yarrow", "zephyrus"][k], teamId: -1, rating: 58 + k, freeAgent: true, home: "eu", region: "eu" });
  const state = {
    mode: "player",
    season: 1,
    startDate: opts.date || "2026-10-01",
    currentDate: opts.date || "2026-10-01",
    nextId: 5000,
    userTeamId: 10,
    userPlayerId: 1,
    pendingMatch: null,
    inbox: [],
    news: [],
    social: { posts: [], follows: [], followedBy: [] },
    fixtures: [],
    teams,
    players,
  };
  if (opts.season !== false) season(state, Number(state.startDate.slice(0, 4)) - (state.startDate.slice(5) >= "10" ? 0 : 1));
  return state;
}

/** the few functions of the game the two plugins call */
function fakeGame(state, opts = {}) {
  const sandbox = vm.createContext({});
  vm.runInContext(
    `
    var state = null, ROSTER_MAX = 7, saves = 0, bmRoot = null;
    function bmDir() { return bmRoot; }
    function saveState() { saves++; }
    function isPlayerCareer(s) { return s.mode === "player"; }
    function emptyStats() { return { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 }; }
    function playerById(s, id) { return s.players.find(function (p) { return p.id === id; }) || null; }
    function teamById(s, id) { return s.teams.find(function (t) { return t.id === id; }) || null; }
    function effRating(p) { return Math.max(40, Math.min(99, (p.rating || 0) + (p.form || 0))); }
    function handleFor(n) { return String(n).toLowerCase().replace(/[^a-z0-9]/g, ""); }
    function bumpFollowers(s, p, reach) { var g = Math.round(reach * 10); p.followers = (p.followers || 0) + g; return g; }
    function pushInbox(s, m) { s.inbox.push(Object.assign({ id: s.nextId++ }, m)); }
    function pushNews(s, n) { s.news.push(n); }
    function pushPost(s, rand, item) { s.social.posts.unshift(item); return item; }
    function transferWindow() { return { open: true }; }
    function aiManages(s, t) { return !!t && t.id !== s.userTeamId; }
    function autoLineup(s, t) { return t.playerIds.slice(0, 3); }
    function usedNamesSet(s) { return new Set(s.players.map(function (p) { return p.name; })); }
    function nationPool() { return ["Sweden"]; }
    function wageFor() { return 1000; }
    function makePlayer(rand, used, o) { return { id: o.id, name: o.name, teamId: o.teamId, age: o.age, rating: o.rating, nation: o.nation, form: 0, season: emptyStats(), career: emptyStats(), followers: 100, potential: o.rating }; }
    function startNextSeason(s) { s.season++; }
    function careerClubDecides(s, offer) { offer.status = "blocked"; }
    function startPlayerCareer(s) { s.mode = "player"; }
    function joinFreeAgentClub(s, id) {
      var fa = s.freeAgency; if (!fa) return { ok: false };
      var o = fa.offers.find(function (x) { return x.id === id; });
      var u = playerById(s, s.userPlayerId), from = teamById(s, fa.from), to = teamById(s, o.clubId);
      if (from && u.teamId === from.id) from.playerIds = from.playerIds.filter(function (x) { return x !== u.id; });
      to.playerIds.push(u.id); u.teamId = to.id; u.wage = o.wage; u.contractSeasons = o.seasons;
      s.userTeamId = to.id; s.freeAgency = null; s.careerRole = { clubId: to.id, role: o.role };
      return { ok: true };
    }
    function rlbotAvailable() { return true; }
  `,
    sandbox
  );
  // a stand-in for a match in Rocket League: opened here, its games and its end are written by the test (lab.game.run)
  if (opts.live)
    vm.runInContext(
      `function playMatch(id) { state.pendingMatch = id; return new Promise(function () {}); }
       function withIntlStats(s, fx, lineups, f) { return f(); }
       function applySeriesResult() { throw new Error("a Road match is not a league match"); }
       function adjustUserStrength() { throw new Error("a Road match does not rate the club"); }
       function socialAfterMatch() {} function openUserPostPrompt() {} function nextUserSeries() { return null; }
       function applyUserResult(s, fx, res) { fx.homeWins = res.homeWins; fx.awayWins = res.awayWins; fx.games = res.games; fx.played = true; s.pendingMatch = null; return { ok: true }; }`,
      sandbox
    );
  const run = (code, v) => {
    sandbox.__v = v;
    return vm.runInContext(code, sandbox);
  };
  run("state = JSON.parse(__v)", JSON.stringify(state));
  return { run, state: () => sandbox.state };
}

/** the real kernel with the real plugins on this career */
function boot(game, opts = {}) {
  const base = opts.base || fs.mkdtempSync(path.join(os.tmpdir(), "rlc-roadlab-"));
  const builtin = path.join(base, "builtin");
  const ids = opts.plugins || ["ranked", "road-to-pro"];
  fs.rmSync(builtin, { recursive: true, force: true });
  for (const id of ids) fs.cpSync(path.join(PLUGINS, id), path.join(builtin, id), { recursive: true });
  const logger = new Logger({ console: false, ...(opts.log ? { file: opts.log, level: "debug" } : {}) });
  const errors = [];
  const kernel = new Kernel({ coreVersion: "0.2.0", gameVersion: "0.2.0-beta.68", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.run, league: game.run }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  for (const id of ids) {
    const p = kernel.plugins.get(id);
    if (!p || p.status !== "active") throw new Error(`${id}: ${p ? p.problems.join("; ") : "missing"}`);
  }
  kernel.settings.set("ranked", "worldSize", opts.worldSize || "small");
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const road = kernel.services.get("road-to-pro");
  const lab = {
    game,
    kernel,
    road,
    pushed,
    errors,
    base,
    state: () => game.state(),
    /** the plugin's own data in the save */
    data: () => findRoad(game.state()),
    scene: () => findRoad(game.state()).scene,
    act: (action, q) => kernel.invoke("road-to-pro", action, q),
    ranked: (action, q) => kernel.invoke("ranked", action, q),
    view: () => kernel.invoke("road-to-pro", "view"),
    /** the game's day advance; step > 1 jumps several dates at once */
    advance(n = 1, step = 1) {
      for (let i = 0; i < n; i++) {
        const s = game.state();
        s.currentDate = addDays(s.currentDate, step);
        playSeason(s);
        kernel.events.emit("game:day-advanced", { state: s });
      }
    },
    stop() {
      kernel.stop();
      if (!opts.base) fs.rmSync(base, { recursive: true, force: true });
    },
  };
  return lab;
}

function findRoad(state) {
  const box = state.rlcCore && state.rlcCore.plugins && state.rlcCore.plugins["road-to-pro"];
  if (!box) return null;
  return box.scene !== undefined ? box : box.data;
}

/** a new Road career with ranked numbers, ready to play */
async function start(opts = {}) {
  const lab = boot(fakeGame(opts.state || makeState(opts), opts), opts);
  const r = lab.road.startNew(lab.state(), { mmr1: 1180, mmr2: 1540, mmr3: 1500, pacing: "realistic", ...opts.start });
  if (!r.ok) throw new Error("startNew: " + JSON.stringify(r));
  await lab.ranked("start", { tier: opts.tier || 17 });
  return lab;
}

/** saves, closes and loads the career again (a new kernel on the same data, the save as JSON) */
function reload(lab, opts = {}) {
  const json = JSON.parse(JSON.stringify(lab.state()));
  lab.kernel.stop();
  return boot(fakeGame(json, opts), { ...opts, base: lab.base });
}

/** puts two free agents of the save into the user's stack, the way a finished trial does */
function team(lab, names = ["mirow", "tessel"]) {
  const s = lab.state(), r = lab.scene();
  r.stack = [];
  for (const name of names) {
    const p = s.players.find((x) => x.name === name);
    if (!r.contacts.some((c) => c.name === name)) r.contacts.push({ id: "p:" + p.id, playerId: p.id, name, mmr: 1560, mmr1: 1200, mmr2: 1560, mmr3: 1530, peakMmr: 1610, type: "quiet" });
    r.stack.push(name);
  }
}

module.exports = { team, playSeason, makeState, fakeGame, boot, start, reload, PLUGINS };
