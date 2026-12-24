"use strict";

/**
 * World stats: the numbers of core/plugins/region-stats/lib.js on a small made-up world and on a copy of the real
 * player save, the main part (snapshot, extras, service) and the page in the fake window.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const lib = require("../core/plugins/region-stats/lib");
const { loadMain, loadWindow, byKey, text } = require("../sdk/testing");

const DIR = path.join(__dirname, "..", "core", "plugins", "region-stats");
const SAVE = path.join(os.homedir(), "Documents", "RL Career Core", "data", "saves", "team-vitality.json");

/** a private copy of the player save (never the original), or null when it is not on this machine */
function saveCopy() {
  if (!fs.existsSync(SAVE)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-region-stats-"));
  const file = path.join(dir, "save.json");
  fs.copyFileSync(SAVE, file);
  return JSON.parse(fs.readFileSync(file, "utf8")).state;
}
const saved = saveCopy();
const needSave = { skip: saved ? false : "player save not found" };

const line = (o) => ({ games: 0, wins: 0, losses: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, ...o });

/**
 * Two regions: "eu" is the user's (real lines), "na" is played as results only. Team 1 (NA) beat team 2 2-1 in a
 * finished open; a free agent from Canada, a retired player whose last club was team 2 (season 1).
 */
function world() {
  const players = [
    { id: 1, name: "Ada", teamId: 0, rating: 85, age: 22, nation: "France", season: line({ games: 6, wins: 2, losses: 0, goals: 9, assists: 3, saves: 4, shots: 15, mvps: 2 }), career: line({ games: 10, wins: 3, losses: 1, goals: 12 }), titles: [{ k: "contender", y: 2024 }, { k: "major_champion", y: 2025 }, { k: "contender", y: 2025 }] },
    { id: 2, name: "Bea", teamId: 0, rating: 80, age: 24, nation: "Spain", isUser: true, season: line({ games: 6, wins: 2, losses: 0, goals: 4, assists: 5, saves: 6, shots: 9 }), career: line() },
    { id: 3, name: "Cleo", teamId: 0, rating: 75, age: 19, nation: "Italy", season: line({ games: 6, wins: 2, losses: 0, goals: 2, assists: 2, saves: 9, shots: 6 }), career: line() },
    { id: 11, name: "Dan", teamId: 1, rating: 88, age: 21, nation: "United States", season: line(), career: line() },
    { id: 12, name: "Eli", teamId: 1, rating: 78, age: 23, nation: "United States", season: line(), career: line() },
    { id: 13, name: "Fay", teamId: 1, rating: 70, age: 25, nation: "Canada", season: line(), career: line() },
    { id: 21, name: "Gus", teamId: 2, rating: 72, age: 27, nation: "Canada", season: line(), career: line() },
    { id: 22, name: "Hal", teamId: 2, rating: 71, age: 28, nation: "Mexico", season: line(), career: line() },
    { id: 23, name: "Ivy", teamId: 2, rating: 69, age: 30, nation: "United States", season: line(), career: line() },
    { id: 31, name: "Jo", teamId: -1, rating: 60, age: 20, nation: "Canada", season: line(), career: line() },
    { id: 41, name: "Kim", teamId: -1, rating: 65, age: 35, nation: "Mexico", retired: true, season: line(), career: line({ games: 40, wins: 10, losses: 4, goals: 30 }) },
  ];
  return {
    season: 2,
    currentDate: "2026-11-20",
    userRegion: "eu",
    userTeamId: 0,
    userPlayerId: 2,
    regions: [
      { id: "eu", name: "Europe", short: "EU" },
      { id: "na", name: "North America", short: "NA" },
    ],
    teams: [
      { id: 0, name: "Alpha", abbrev: "ALP", region: "eu", playerIds: [1, 2, 3], lineup: [1, 2, 3] },
      { id: 1, name: "Bravo", abbrev: "BRV", region: "na", playerIds: [11, 12, 13], lineup: [11, 12, 13] },
      { id: 2, name: "Charlie", abbrev: "CHA", region: "na", playerIds: [21, 22, 23], lineup: [21, 22, 23] },
    ],
    players,
    fixtures: [],
    events: [{ id: 1, kind: "open", name: "Open 1", startDate: "2026-11-01", endDate: "2026-11-03", stage: "done" }],
    regionEvents: {
      na: [
        { id: 70, kind: "open", name: "Open 1", startDate: "2026-11-01", stage: "done", slots: [{ id: "E70-final", teamA: 1, teamB: 2, winner: 1, winsW: 2, winsL: 1 }, { id: "E70-later", teamA: 1, teamB: 2 }] },
        // last season's event: before this season's start, so it does not count for this season
        { id: 60, kind: "open", name: "Old open", startDate: "2025-11-01", stage: "done", slots: [{ id: "E60-final", teamA: 2, teamB: 1, winner: 2, winsW: 2, winsL: 0 }] },
      ],
    },
    seasonHistory: [
      {
        season: 1,
        startDate: "2025-11-01",
        endDate: "2026-06-30",
        userRegion: "eu",
        teams: [
          { id: 0, name: "Alpha", region: "eu", playerIds: [1, 2, 3], lineup: [1, 2, 3] },
          { id: 2, name: "Charlie", region: "na", playerIds: [41, 22, 23], lineup: [41, 22, 23] },
          { id: 1, name: "Bravo", region: "na", playerIds: [11, 12, 13], lineup: [11, 12, 13] },
        ],
        players: [
          { id: 1, rating: 84, season: line({ games: 4, wins: 1, losses: 1, goals: 3 }) },
          { id: 41, rating: 74 },
          { id: 22, rating: 70 },
          { id: 23, rating: 68 },
          { id: 11, rating: 86 },
          { id: 12, rating: 76 },
          { id: 13, rating: 70 },
        ],
        fixtures: [],
        regionEvents: { na: [{ id: 60, kind: "open", name: "Old open", startDate: "2025-11-01", stage: "done", slots: [{ id: "E60-final", teamA: 2, teamB: 1, winner: 2, winsW: 2, winsL: 0 }] }] },
      },
    ],
  };
}

const regionOf = (n) => ({ Canada: "na", "United States": "na", Mexico: "na", France: "eu" }[n] || null);

test("a series played as a result gives every player of both lineups a line, the same every time", () => {
  const d1 = lib.compute(world(), { regionOf });
  const d2 = lib.compute(world(), { regionOf });
  const p = (d, id) => d.players.find((x) => x.id === id);
  for (const id of [11, 12, 13]) {
    assert.equal(p(d1, id).season.games, 3);
    assert.equal(p(d1, id).season.wins, 1);
    assert.equal(p(d1, id).season.losses, 0);
    assert.equal(p(d1, id).estSeason, 3);
  }
  for (const id of [21, 22, 23]) {
    assert.equal(p(d1, id).season.losses, 1);
    assert.equal(p(d1, id).season.wins, 0);
  }
  // the unfinished slot and last season's event add nothing to this season
  assert.deepEqual(p(d1, 11).season, p(d2, 11).season);
  // one MVP per series, for a winner
  const mvps = [11, 12, 13].reduce((s, id) => s + p(d1, id).season.mvps, 0);
  assert.equal(mvps, 1);
  assert.equal([21, 22, 23].reduce((s, id) => s + p(d1, id).season.mvps, 0), 0);
  // goals are scored: the winners at least one per game they won
  assert.ok([11, 12, 13].reduce((s, id) => s + p(d1, id).season.goals, 0) >= 2);
  for (const id of [11, 12, 13, 21, 22, 23]) assert.ok(p(d1, id).season.shots >= p(d1, id).season.goals);
});

test("the user's region keeps its real lines and is never estimated", () => {
  const d = lib.compute(world(), { regionOf });
  const ada = d.players.find((x) => x.id === 1);
  assert.equal(ada.season.goals, 9);
  assert.equal(ada.estSeason, 0);
  // career = the game's career plus this season
  assert.equal(ada.career.goals, 21);
  assert.equal(d.regions.find((r) => r.id === "eu").estimated, false);
  assert.equal(d.regions.find((r) => r.id === "na").estimated, true);
});

test("estimates can be turned off: other regions then count only what the game played", () => {
  const d = lib.compute(world(), { estimate: false, regionOf });
  assert.equal(d.players.find((x) => x.id === 11).season.games, 0);
  assert.equal(d.players.find((x) => x.id === 11).estSeason, 0);
  assert.equal(lib.board(d, { stat: "goals" }).rows.every((r) => r.p.region === "eu"), true);
});

test("career totals add every past season's estimates, with the lineup of that season", () => {
  const d = lib.compute(world(), { regionOf });
  const kim = d.players.find((x) => x.id === 41);
  // Kim played the old final for Charlie (won 2-0) and has since retired
  assert.equal(kim.retired, true);
  assert.equal(kim.region, "na");
  assert.equal(kim.estCareer, 2);
  assert.equal(kim.career.games, 42);
  assert.equal(kim.career.wins, 11);
  assert.equal(kim.season.games, 0);
  const years = kim.years.map((y) => y.season);
  assert.deepEqual(years, [1]);
  // Dan: both seasons, the old one as a loss
  const dan = d.players.find((x) => x.id === 11);
  assert.deepEqual(dan.years.map((y) => [y.season, y.est.games, y.est.losses]), [[1, 2, 1], [2, 3, 0]]);
  assert.equal(dan.career.games, 5);
});

test("regions of people: club, last club, else the nationality from the game's table", () => {
  const d = lib.compute(world(), { regionOf });
  assert.equal(d.players.find((x) => x.id === 31).region, "na");
  assert.equal(d.players.find((x) => x.id === 31).free, true);
  const na = d.regions.find((r) => r.id === "na");
  assert.deepEqual([na.teams, na.active, na.free, na.retired], [2, 6, 1, 1]);
  const noTable = lib.compute(world());
  assert.equal(noTable.players.find((x) => x.id === 31).region, null);
  assert.equal(noTable.unknownRegion, 1);
});

test("boards: totals, per game with a minimum of games, win rate, shared places and the region filter", () => {
  const d = lib.compute(world(), { regionOf });
  const goals = lib.board(d, { stat: "goals" });
  assert.equal(goals.rows[0].p.name, "Ada");
  assert.ok(goals.rows.every((r, i) => i === 0 || r.value <= goals.rows[i - 1].value));
  const eu = lib.board(d, { stat: "goals", region: "eu" });
  assert.deepEqual(eu.rows.map((r) => r.p.id), [1, 2, 3]);
  const pg = lib.board(d, { stat: "goals", view: "pergame" });
  assert.equal(pg.minGames, 3);
  assert.equal(pg.rows.find((r) => r.p.id === 1).value, 9 / 6);
  assert.ok(pg.rows.every((r) => r.games >= 3));
  const wins = lib.board(d, { stat: "wins", view: "pergame", region: "eu" });
  assert.equal(wins.rows[0].value, 1);
  // equal values share a place
  const w = lib.board(d, { stat: "wins", region: "eu" });
  assert.deepEqual(w.rows.map((r) => r.rank), [1, 1, 1]);
  const places = lib.placesOf(d, 1, "season", false);
  assert.equal(places.goals.region, 1);
  assert.equal(places.goals.world, goals.rows.find((r) => r.p.id === 1).rank);
});

test("search ignores case and accents and finds clubs and nations", () => {
  const d = lib.compute(world(), { regionOf });
  const rows = lib.board(d, { stat: "goals" }).rows;
  assert.deepEqual(lib.search(rows, "ADA", d.teams).map((r) => r.p.id), [1]);
  assert.deepEqual(lib.search(rows, "bravo", d.teams).map((r) => r.p.id).sort(), [11, 12, 13]);
  assert.ok(lib.search(rows, "canada", d.teams).every((r) => r.p.nation === "Canada"));
  const accented = [{ p: { name: "Zoé", nation: "" } }];
  assert.equal(lib.search(accented, "zoe", {}).length, 1);
});

test("achievements: titles grouped by kind, the big ones first, the _xN suffix ignored", () => {
  const a = lib.achievements([
    { k: "contender", y: 2024 },
    { k: "contender", y: 2025 },
    { k: "worlds_champion_x2", y: 2025 },
    { k: "something_new", y: 2026 },
  ]);
  assert.deepEqual(a.map((x) => x.k), ["worlds_champion", "contender", "something_new"]);
  assert.deepEqual(a[1].years, [2024, 2025]);
  assert.equal(a[1].n, 2);
});

test("the real save: every region has players with numbers, estimates look like the real games", needSave, () => {
  const state = saved;
  const before = JSON.stringify(state).length;
  const d = lib.compute(state);
  assert.equal(JSON.stringify(state).length, before, "compute must not change the career");
  assert.equal(d.regions.length, 7);
  for (const r of d.regions) assert.ok(r.teams >= 16 && r.active >= 48, `${r.id}: clubs and players`);
  const board = lib.board(d, { stat: "goals" });
  for (const r of d.regions) assert.ok(board.rows.some((x) => x.p.region === r.id), `${r.id} on the board`);
  // the user's region keeps the game's own numbers
  for (const p of d.players.filter((x) => x.region === state.userRegion)) assert.equal(p.estSeason, 0);
  // estimated goals per game stay near the real ones (within 30 %)
  const rate = (rows) => rows.reduce((s, x) => s + x.line.goals, 0) / Math.max(1, rows.reduce((s, x) => s + x.games, 0));
  const real = rate(board.rows.filter((x) => x.p.region === state.userRegion));
  const est = rate(board.rows.filter((x) => x.p.region !== state.userRegion));
  if (real > 0) assert.ok(Math.abs(est - real) / real < 0.3, `real ${real.toFixed(2)} vs estimated ${est.toFixed(2)}`);
  // the same numbers on a second run
  const again = lib.compute(state);
  assert.deepEqual(again.players.map((p) => p.season.goals), d.players.map((p) => p.season.goals));
});

test("main: free agents' regions in the snapshot, extras from awards, records and ranked, the service", async () => {
  const main = loadMain(DIR);
  const state = main.newCareer();
  state.regions = [{ id: "eu", name: "Europe", short: "EU" }];
  state.players.push({ id: 99, name: "Free", teamId: -1, nation: "France", season: line(), career: line() });
  main.ctx.game.get = (scope, name) => (name === "regionOfNation" ? (n) => (n === "France" ? "eu" : null) : undefined);
  state.rlcCore = state.rlcCore || {};
  state.rlcCore.plugins = Object.assign(state.rlcCore.plugins || {}, {
    awards: { v: 1, data: { awards: [{ s: 1, y: 2026, c: "striker", p: 99, n: "Free" }] } },
    records: { v: 1, data: { books: { "season.goals": [{ k: "99:1", v: 40, pid: 99, season: 1 }] } } },
  });
  const snap = main.snapshot(state);
  assert.equal(snap.nationRegion.France, "eu");
  const x = await main.invoke("extras", { id: 99 });
  assert.equal(x.awards.length, 1);
  assert.equal(x.awards[0].c, "striker");
  assert.equal(x.records[0].place, 1);
  assert.equal(x.records[0].v, 40);
  assert.equal(x.ranked, null);
  const svc = main.services.get ? main.services.get("region-stats") : main.services["region-stats"];
  assert.ok(svc && typeof svc.board === "function" && typeof svc.player === "function");
  assert.ok(Array.isArray(svc.board({ stat: "goals" })));
});

test("the page: filters, stat pills, search and a player's profile; back returns to the board", async () => {
  const state = world();
  const win = loadWindow(DIR, { snapshot: { nationRegion: { Canada: "na" } }, language: "en", invoke: async () => ({ awards: [], records: [], ranked: null }) });
  try {
    win.ctx.game.snapshot = () => ({ career: state, photoById: {}, rlcCore: { plugins: {} } });
    assert.ok(win.tabs.has("region-stats.main"));
    let page = win.render("region-stats.main");
    assert.match(text(page), /Goals/);
    assert.match(text(page), /Ada/);
    assert.match(text(page), /North America/);
    assert.match(text(page), /≈/);
    // the saves pill
    win.click(byKey(page, "xr/stat/saves")[0]);
    page = win.render("region-stats.main");
    assert.equal(byKey(page, "xr/stat/saves")[0].classList.contains("active"), true);
    // per game
    win.click(byKey(page, "xr/view/pergame")[0]);
    page = win.render("region-stats.main");
    assert.match(text(page), /Per game counts from 3 games/);
    // a player's profile
    const ada = byKey(page, "xr/p/1").find((el) => el.getAttribute("data-focus-key") === "xr/p/1");
    win.click(ada);
    await new Promise((r) => setImmediate(r));
    assert.equal(win.page, "region-stats.main");
    page = win.render("region-stats.main");
    assert.match(text(page), /Player profile/);
    assert.match(text(page), /Major Champion/);
    assert.match(text(page), /85/);
    assert.equal(win.back(), true);
    page = win.render("region-stats.main");
    assert.equal(byKey(page, "xr/p/1").filter((el) => el.getAttribute("data-focus-key") === "xr/p/1").length, 1);
  } finally {
    win.restore();
  }
});

test("region stats: every kind of title our plugins add has a name (no \"Rlc1v1 Open\")", () => {
  const fs = require("fs");
  const path = require("path");
  const read = (f) => fs.readFileSync(path.join(__dirname, "../core/plugins", f), "utf8");
  const label = /const TITLE_LABEL = \{([\s\S]*?)\n  \};/.exec(read("region-stats/ui.js"))[1];
  const kinds = [...Object.keys(require("../core/plugins/awards/logic").TITLES), ...[...read("titles/logic.js").matchAll(/^  (rlc\w+): \{ tier/gm)].map((m) => m[1])];
  assert.ok(kinds.length >= 12);
  for (const k of kinds) assert.match(label, new RegExp(`^    ${k}: L\\(`, "m"), k);
});
