"use strict";

/**
 * Archive: the data shaping of core/plugins/archives/lib.js on a copy of the real player save, on a second season
 * derived from it (the first one moved into seasonHistory, the way the game keeps it), with a finished 1v1 event,
 * and on a manager career made from the same data.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const lib = require("../core/plugins/archives/lib");

const SAVE = path.join(os.homedir(), "Documents", "RL Career Core", "data", "saves", "team-vitality.json");

/** a private copy of the player save (never the original), or null when it is not on this machine */
function saveCopy() {
  if (!fs.existsSync(SAVE)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-archives-"));
  const file = path.join(dir, "save.json");
  fs.copyFileSync(SAVE, file);
  return JSON.parse(fs.readFileSync(file, "utf8")).state;
}
const saved = saveCopy();
const needSave = { skip: saved ? false : "player save not found" };
const fresh = () => JSON.parse(JSON.stringify(saved));

const bump = (iso) => (iso ? String(Number(iso.slice(0, 4)) + 1) + iso.slice(4) : iso);
const DUEL = 500000;

/**
 * The save one season later: season 1 archived like the game's season-history capture (teams, players,
 * series without World Cup, events, the region events of the season, ranking), season 2 under way with the
 * same calendar a year on, plus a finished EU 1v1 Open.
 */
function twoSeasons() {
  const s = fresh();
  const old = JSON.parse(JSON.stringify(s));
  const start = s.events.map((e) => e.startDate).sort()[0];
  const regionEvents = {};
  for (const [r, evs] of Object.entries(s.regionEvents || {})) regionEvents[r] = evs.filter((e) => e.startDate >= start);
  s.seasonHistory = [
    {
      version: 1,
      season: old.season,
      userTeamId: old.userTeamId,
      userPlayerId: old.userPlayerId,
      userRegion: old.userRegion,
      startDate: start,
      endDate: old.currentDate,
      regions: old.regions,
      teams: old.teams,
      players: old.players.map((p) => ({ id: p.id, name: p.name, teamId: p.teamId, season: p.season })),
      fixtures: old.fixtures.filter((f) => f.wcId == null),
      events: old.events,
      regionEvents,
      ranking: old.ranking,
    },
  ];
  s.season = old.season + 1;
  s.currentDate = bump(old.currentDate);
  for (const e of s.events) {
    e.startDate = bump(e.startDate);
    e.endDate = bump(e.endDate);
  }
  for (const evs of Object.values(s.regionEvents || {})) for (const e of evs) (e.startDate = bump(e.startDate)), (e.endDate = bump(e.endDate));
  for (const f of s.fixtures) f.date = bump(f.date);

  // a finished EU 1v1 Open: 8 sides, quarterfinals to the final
  const eu = s.players.filter((p) => !p.retired && s.teams.some((t) => t.id === p.teamId && t.region === "eu")).slice(0, 8);
  const sides = eu.map((p, i) => ({ id: DUEL + i, duelSide: true, mode: 1, name: p.name, abbrev: p.name.slice(0, 3).toUpperCase(), playerIds: [p.id], clubId: p.teamId }));
  const slot = (id, stage, a, b, w) => ({ id: "E9000P-" + id, stage, teamA: DUEL + a, teamB: DUEL + b, winner: DUEL + w, winsW: 3, winsL: 1, bestOf: 5 });
  const slots = [slot("qf1", "quarter", 0, 1, 0), slot("qf2", "quarter", 2, 3, 2), slot("qf3", "quarter", 4, 5, 4), slot("qf4", "quarter", 6, 7, 6), slot("sf1", "semi", 0, 2, 0), slot("sf2", "semi", 4, 6, 6), slot("final", "final", 0, 6, 0)];
  const place = [1, 5, 3, 5, 3, 5, 2, 5];
  s.duels = {
    season: s.season,
    sides,
    events: [
      {
        id: 9000,
        mode: 1,
        kind: "open",
        regionId: "eu",
        name: "RLCS 1v1 Open",
        stage: "done",
        startDate: s.events[0].startDate,
        endDate: s.events[0].endDate,
        slots,
        field: sides.map((x) => x.id),
        placings: sides.map((x, i) => ({ place: place[i], teamId: x.id, name: x.name, playerIds: x.playerIds, prize: place[i] === 1 ? 6000 : 1000 })),
        championId: DUEL,
        championName: sides[0].name,
      },
    ],
  };
  return s;
}

test("archives: one season on the real save: events, shared places, series, ranking", needSave, () => {
  const s = fresh();
  const list = lib.seasons(s);
  assert.equal(list.length, 1);
  assert.equal(list[0].season, s.season);
  assert.ok(list[0].current);

  const d = lib.season(s, s.season);
  assert.equal(d.season, s.season);
  assert.equal(d.userTeamId, s.userTeamId);
  assert.ok(d.events.length >= s.events.length, "every event of the user's calendar is there");
  for (const e of s.events) assert.ok(d.events.some((x) => x.key === "g" + e.id), "event " + e.id);
  // regional events of the other regions come from regionEvents
  const other = Object.keys(s.regionEvents || {}).find((r) => r !== s.userRegion && s.regionEvents[r].length);
  if (other) assert.ok(d.events.some((x) => x.region === other && x.key.startsWith("r")));

  // a finished open: the standings share places by the round a team went out in
  const done = d.events.find((e) => e.type === "rlcs" && e.stage === "done" && e.kind === "open" && e.key.startsWith("g"));
  assert.ok(done, "a finished open");
  const st = done.standings;
  assert.equal(st[0].place, 1);
  assert.equal(st[0].teamId, done.champion);
  assert.equal(st[1].label, "2");
  for (const r of st) {
    assert.ok(r.from <= r.to);
    const same = st.filter((x) => x.label === r.label);
    assert.equal(same.length, r.to - r.from + 1, "label " + r.label + " covers its places");
    // a shared place has one prize
    if (r.prize != null) assert.ok(same.every((x) => x.prize === r.prize), "same prize for " + r.label);
  }
  assert.ok(st.some((r) => r.label === "3–4"), "the semifinal losers share third");

  // every played series with a score and a winner
  assert.ok(done.series.length > 0);
  for (const x of done.series) {
    assert.ok(x.winner === x.a || x.winner === x.b);
    assert.ok(Math.max(x.wa, x.wb) > Math.min(x.wa, x.wb));
  }
  assert.equal(done.series[done.series.length - 1].round, "final");

  // the ranking: sorted, ranks by region and world, titles counted
  assert.ok(d.ranking.length > 0);
  for (let i = 1; i < d.ranking.length; i++) assert.ok(d.ranking[i - 1].points >= d.ranking[i].points);
  assert.equal(d.ranking[0].worldRank, 1);
  const champ = d.ranking.find((r) => r.teamId === done.champion);
  assert.ok(champ && champ.titles >= 1);
});

test("archives: filtering by region and the user's team page", needSave, () => {
  const s = fresh();
  const d = lib.season(s, s.season);
  const intl = lib.filterEvents(d, "intl", { duels: true });
  assert.ok(intl.every((e) => e.region == null));
  const mine = lib.filterEvents(d, s.userRegion, { duels: true });
  assert.ok(mine.length > 0 && mine.every((e) => e.region === s.userRegion));
  assert.equal(lib.filterEvents(d, "all", { duels: true }).length, d.events.length);

  const tm = lib.team(s, s.userTeamId);
  assert.equal(tm.teamId, s.userTeamId);
  assert.equal(tm.seasons.length, 1);
  const cur = tm.seasons[0];
  assert.equal(cur.points, s.ranking[s.userTeamId] || 0);
  for (const r of cur.results) assert.ok(r.place == null || r.place >= 1);
  assert.ok(lib.who(d, s.userTeamId).name);
});

test("archives: two seasons: history, team history and the 1v1 event", needSave, () => {
  const s = twoSeasons();
  const list = lib.seasons(s);
  assert.deepEqual(
    list.map((x) => x.season),
    [s.season, s.season - 1],
    "newest first"
  );
  assert.ok(list[0].years && list[1].years && list[0].years !== list[1].years);

  const prev = lib.season(s, s.season - 1);
  const now = lib.season(s, s.season);
  assert.ok(!prev.current && now.current);
  assert.equal(prev.events.filter((e) => e.type === "rlcs" && e.key.startsWith("g")).length, s.seasonHistory[0].events.length);

  // the duel event: champion and places of the sides, the club behind each side
  const duel = now.events.find((e) => e.type === "duel");
  assert.ok(duel, "the 1v1 open");
  assert.equal(duel.mode, 1);
  assert.equal(duel.champion, DUEL);
  assert.deepEqual(
    duel.standings.slice(0, 4).map((r) => r.label),
    ["1", "2", "3–4", "3–4"]
  );
  assert.ok(duel.standings.slice(4).every((r) => r.label === "5–8"));
  assert.equal(duel.series.length, 7);
  const side = now.sides[DUEL];
  assert.ok(side && side.club != null, "a side knows its club");
  assert.equal(lib.filterEvents(now, "all", { duels: false }).filter((e) => e.type === "duel").length, 0);

  // a team page over two seasons
  const champ = prev.events.find((e) => e.type === "rlcs" && e.stage === "done" && e.champion != null).champion;
  const tm = lib.team(s, champ);
  assert.equal(tm.seasons.length, 2);
  assert.ok(tm.titles >= 1);
  assert.ok(tm.seasons.some((x) => x.current) && tm.seasons.some((x) => !x.current));
  // the club of the 1v1 champion lists the duel title
  const club = lib.team(s, side.club);
  assert.equal(club.duelTitles, 1);

  // all-time titles: the archived season counts
  const all = lib.allTitles(s);
  assert.ok(all[champ] >= 1);
});

test("archives: a manager career (no player of the user) shapes the same way", needSave, () => {
  const s = twoSeasons();
  s.mode = "manager";
  delete s.userPlayerId;
  for (const h of s.seasonHistory) delete h.userPlayerId;
  const d = lib.season(s, s.season - 1);
  assert.equal(d.userTeamId, s.userTeamId);
  assert.ok(d.events.length > 0 && d.ranking.length > 0);
  const tm = lib.team(s, s.userTeamId);
  assert.equal(tm.seasons.length, 2);
});

test("archives: shared places without a bracket fall back to equal points and prize", () => {
  const rows = [
    { teamId: 1, placement: 1, points: 30, prize: 100 },
    { teamId: 2, placement: 2, points: 20, prize: 50 },
    { teamId: 3, placement: 3, points: 10, prize: 20 },
    { teamId: 4, placement: 4, points: 10, prize: 20 },
    { teamId: 5, placement: 5 },
    { teamId: 6, placement: 6 },
  ];
  const out = lib.sharePlaces({ slots: [] }, rows);
  assert.deepEqual(
    out.map((r) => r.label),
    ["1", "2", "3–4", "3–4", "5", "6"]
  );
});

test("archives: an empty or brand-new career does not throw", () => {
  const s = { season: 1, currentDate: "2025-10-01", teams: [], players: [], events: [], fixtures: [], ranking: {} };
  assert.equal(lib.seasons(s).length, 1);
  const d = lib.season(s, 1);
  assert.deepEqual(d.events, []);
  assert.deepEqual(d.ranking, []);
  assert.equal(lib.season(s, 7), null);
});

test("archive: the tournaments plugin's events (circuit cups, LANs, the user's own) are in the season", () => {
  const lib = require("../core/plugins/archives/lib");
  const state = {
    season: 1,
    currentDate: "2026-03-29",
    userRegion: "eu",
    userTeamId: 10,
    regions: [{ id: "eu", name: "Europe", short: "EU" }],
    teams: [{ id: 10, name: "GHT", region: "eu" }, { id: 20, name: "TKS", region: "eu" }],
    players: [],
    fixtures: [],
    events: [{ id: 1, kind: "open", name: "Open 1", startDate: "2025-11-15", endDate: "2025-11-17", stage: "done", standings: [] }],
    ranking: {},
  };
  const tours = {
    list: [
      { id: "T1", name: "Solo Showdown 2026", status: "announced", circuit: { tier: "region", short: "Solo Showdown" }, teamSize: 1, size: 16, startDate: "2026-04-04", endDate: "2026-04-05", prize: 20000 },
      { id: "T9", name: "Dropped Cup", status: "cancelled", startDate: "2026-04-10" },
    ],
    archive: [
      { id: "T0", name: "Spring Clash 2026", status: "done", season: 1, circuit: { tier: "region", city: "Berlin" }, lan: true, size: 8, startDate: "2026-03-06", endDate: "2026-03-10", prize: 50000, host: { name: "Spring Clash" }, result: { champion: 20, placings: [{ teamId: 20, place: 1, prize: 25000 }, { teamId: 10, place: 2, prize: 12000 }] } },
      { id: "TK", name: "RLCS Kick-Off Copenhagen", status: "done", season: 1, circuit: { tier: "rlcs-top" }, startDate: "2025-12-05", endDate: "2025-12-07", result: { champion: 10, placings: [{ teamId: 10, place: 1 }] } },
      { id: "TX", name: "Old Cup", status: "done", season: 0, startDate: "2025-06-01" },
    ],
  };
  const d = lib.season(state, 1, tours);
  const byName = Object.fromEntries(d.events.map((e) => [e.name, e]));
  assert.ok(byName["Open 1"], "the game's events stay");
  assert.equal(byName["Solo Showdown 2026"].stage, "pending");
  assert.equal(byName["Solo Showdown 2026"].region, "eu");
  assert.equal(byName["Spring Clash 2026"].champion, 20);
  assert.deepEqual(byName["Spring Clash 2026"].standings.map((s) => [s.teamId, s.from]), [[20, 1], [10, 2]]);
  assert.equal(byName["Spring Clash 2026"].host, "Spring Clash");
  assert.equal(byName["RLCS Kick-Off Copenhagen"].region, null, "the Kick-Off is international");
  assert.ok(!byName["Dropped Cup"] && !byName["Old Cup"], "no cancelled ones, none of another season");
  assert.deepEqual(lib.filterEvents(d, "eu").map((e) => e.name), ["Open 1", "Spring Clash 2026", "Solo Showdown 2026"]);
  assert.equal(lib.season(state, 1).events.length, 1, "without the plugin: the game's events only");
});

test("archives: an event whose groups are drawn has not begun before its first day", () => {
  const ev = { id: 1, kind: "open", name: "Open 1", startDate: "2026-11-14", endDate: "2026-11-16", stage: "group", standings: [], slots: [{ teamA: 1, teamB: 2 }] };
  const at = (currentDate, slots = ev.slots) => lib.season({ season: 1, currentDate, userRegion: "eu", teams: [], players: [], fixtures: [], ranking: {}, events: [{ ...ev, slots }] }, 1).events[0].stage;
  assert.equal(at("2026-10-01"), "pending");
  assert.equal(at("2026-11-14"), "live");
  assert.equal(at("2026-11-13", [{ teamA: 1, teamB: 2, winner: 1 }]), "live", "somebody has played already");
});

test("archives: the last cups of a season are in it when the next one has begun", () => {
  const past = { season: 1, startDate: "2026-11-14", endDate: "2027-10-13", userRegion: "eu", teams: [], players: [], fixtures: [], events: [{ id: 1, kind: "open", name: "Open 1", startDate: "2026-11-14", endDate: "2026-11-16", stage: "done", standings: [] }], ranking: {} };
  const state = { season: 2, currentDate: "2027-10-13", userRegion: "eu", teams: [], players: [], fixtures: [], ranking: {}, events: [{ id: 9, kind: "open", name: "Open 1", startDate: "2027-11-13", endDate: "2027-11-15", stage: "pending", standings: [] }], seasonHistory: [past] };
  const tours = { list: [{ id: "T24", name: "Autumn Arena 2027", startDate: "2027-09-23", status: "done" }, { id: "T25", name: "Mixed Duos 2028", startDate: "2027-10-29", status: "planned" }], archive: [{ id: "T1", name: "Mixed Duos 2027", season: 1, startDate: "2026-10-30", status: "done" }] };
  assert.deepEqual(lib.season(state, 1, tours).events.map((e) => e.name), ["Mixed Duos 2027", "Open 1", "Autumn Arena 2027"]);
  assert.deepEqual(lib.season(state, 2, tours).events.map((e) => e.name), ["Mixed Duos 2028", "Open 1"]);
});
