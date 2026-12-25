"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const DIR = path.join(__dirname, "..", "core", "plugins", "historical");
const at = (p) => require(path.join(DIR, p));
const records = at("records");
const { stages, leadsTo } = at("view");
const S = at("stages");
const season = at("season");
const regions = at("regions");
const slim = at("slim");
const starter = at("start");
const pictures = at("pictures");
const arenas = at("arenas");
const cars = at("cars");

test("history: 16 seasons in order, each with clubs to take over", () => {
  const list = starter.seasons();
  assert.equal(list.length, 16);
  assert.deepEqual(list.slice(0, 3).map((s) => s.regions), [["eu", "na"], ["eu", "na"], ["eu", "na", "oce"]]);
  assert.ok(list.every((s, i) => !i || s.start > list[i - 1].start));
  assert.ok(!list[2].rivals && list[3].rivals, "the Rival Series begins in Season 4");
  for (const s of list) {
    const c = starter.clubs(s.key, s.regions[0]);
    assert.ok(c.length >= 8 && c.every((x) => x.players.length >= 3 && x.strength >= 48 && x.strength <= 95), s.label);
  }
});

test("history: the records agree with what happened and with themselves", () => {
  const { eras, players } = records.read();
  const won = Object.fromEntries(eras.flatMap((e) => e.events.filter((x) => x.kind === "worlds" && x.region === "world").map((x) => [e.key, x.won[0]])));
  assert.deepEqual(won, { 1: "iBUYPOWER", 2: "FlipSid3 Tactics", 3: "Northern Gaming", 4: "Gale Force eSports", 5: "Team Dignitas", 6: "Cloud9", 7: "Renault Vitality", 8: "NRG Esports", 2022: "Team BDS", 2023: "Team Vitality", 2024: "Team BDS", 2025: "NRG", 2026: "Team Falcons" });
  const size = (era, key) => Object.entries(eras.find((e) => e.key === era).events.find((x) => x.key === key).slots).reduce((n, [r, s]) => n + (r === "*" ? 0 : s.take), 0);
  assert.deepEqual([size("1", "worlds"), size("8", "worlds"), size("2022", "worlds"), size("2024", "major-1"), size("2026", "boston"), size("2026", "worlds")], [8, 12, 24, 16, 16, 20]);
  for (const era of eras) {
    const by = new Map(era.events.map((e) => [e.key, e]));
    const clubs = new Map(era.clubs.map((c) => [c.key, c]));
    assert.equal(by.size, era.events.length, era.label);
    for (const e of era.events) {
      assert.ok(e.start <= e.end && e.stages.length && e.stages.every((s) => ["rr", "swiss", "gsl", "de", "se", "page", "hybrid"].includes(s.t) && s.bo >= 3), `${era.label} ${e.key}`);
      for (const f of e.field || []) if (f.from) assert.ok(by.get(f.from) && by.get(f.from).end < e.start, `${era.label}: ${e.key} waits for ${f.from}`);
      for (const k of e.teams) assert.ok(clubs.has(k), k);
      if (e.kind !== "lcq") assert.ok(e.won && e.prizes.length, `${era.label} ${e.key}`);
    }
    for (let phase = 0; phase < era.phases; phase++) {
      const at = new Set();
      for (const c of era.clubs) for (const b of c.by) if (b[0] === phase) for (const id of b.slice(1).flat()) assert.ok(!at.has(id) && at.add(id) && players[id] && era.ratings[id], `${era.label}: ${id} once`);
    }
  }
});

test("history: every way a season was played ends with everybody placed once", () => {
  const seen = new Set();
  for (const era of records.read().eras)
    for (const e of era.events) {
      const key = JSON.stringify(e.stages.map(({ days, ...s }) => s));
      if (seen.has(key)) continue;
      seen.add(key);
      for (const n of [5, 8, 10, 12, 13, 16, 20, 24, 32, 40, 64]) {
        if (n <= (e.stages[0].direct || 0) || (e.stages.length === 1 && e.stages[0].t === "page" && n > 6)) continue;
        const ev = { id: 1000, stages: JSON.parse(JSON.stringify(e.stages)), at: 0, slots: [], field: Array.from({ length: n }, (_, i) => i) };
        const over = S.run(ev, { today: "2020-01-01", dateOf: () => "2020-01-01", fixture: () => null, create: () => assert.fail("a fixture"), internal: () => true, simulate: (m) => ((m.teamA * 7 + m.teamB * 13) % 5 < 4 === m.teamA < m.teamB ? { winner: m.teamA, score: [3, 1] } : { winner: m.teamB, score: [1, 3] }) });
        const order = S.finalOrder(ev).flat();
        assert.ok(over && order.length === n && new Set(order).size === n, `${era.label} ${e.key} with ${n}`);
        assert.equal(new Set(ev.slots.map((m) => m.id)).size, ev.slots.length);
        assert.ok(ev.slots.every((m) => m.bye || (m.teamA >= 0 && m.teamB >= 0 && m.teamA !== m.teamB && m.bestOf >= 3)));
      }
    }
  assert.ok(seen.size > 40);
});

test("history: page playoffs and the hybrid bracket send clubs where they went", () => {
  const play = (stage, n) => {
    const ev = { id: 1, stages: [{ bo: 7, adv: 1, days: [0, 0], ...stage }], at: 0, slots: [], field: Array.from({ length: n }, (_, i) => i + 1) };
    S.run(ev, { today: "2020-01-01", dateOf: () => "2020-01-01", internal: () => true, simulate: (m) => ({ winner: Math.min(m.teamA, m.teamB), score: m.teamA < m.teamB ? [4, 0] : [0, 4] }) });
    return { ev, met: (id) => { const m = ev.slots.find((x) => x.id.endsWith("-" + id)); return [m.teamA, m.teamB].sort((a, b) => a - b); }, order: S.finalOrder(ev) };
  };
  const page = play({ t: "page" }, 6);
  assert.deepEqual([page.met("u1"), page.met("l1"), page.met("l2"), page.met("sfa"), page.met("sfb"), page.met("final")], [[3, 4], [5, 6], [4, 5], [1, 4], [2, 3], [1, 2]]);
  assert.deepEqual(page.order, [[1], [2], [3, 4], [5], [6]]);
  const eight = play({ t: "hybrid" }, 8);
  assert.deepEqual([eight.met("u1m1"), eight.met("l1m1"), eight.met("qfa"), eight.met("final")], [[1, 4], [5, 8], [4, 6], [1, 2]]);
  assert.deepEqual(eight.order, [[1], [2], [3, 4], [5, 6], [7, 8]]);
  assert.deepEqual(play({ t: "hybrid", size: 12 }, 12).order.map((t) => t.length), [1, 1, 2, 2, 2, 4]);
  const de = play({ t: "de", reset: true }, 8);
  assert.deepEqual(de.order.map((t) => t.length), [1, 1, 1, 1, 2, 2]);
  assert.ok(de.ev.slots.find((m) => m.id.endsWith("final2")).bye, "the upper bracket's club won: no second final");
});

test("history: a final in sets needs two of three series", () => {
  const made = new Map();
  let id = 0;
  const ev = { id: 1, stages: [{ t: "se", bo: 7, adv: 1, sets: "final", days: [0, 0] }], at: 0, slots: [], field: [1, 2] };
  const env = { today: "2020-01-01", dateOf: () => "2020-01-01", fixture: (x) => made.get(x), internal: () => false, create: (m) => (made.set(++id, { id, homeId: m.teamA, awayId: m.teamB, played: false }), (m.fixtureId = id), made.get(id)) };
  const win = (home) => Object.assign(made.get(id), { played: true, homeWins: home ? 4 : 2, awayWins: home ? 2 : 4 });
  assert.equal(S.run(ev, env), false);
  win(true);
  assert.equal(S.run(ev, env), false);
  win(false);
  assert.equal(S.run(ev, env), false);
  assert.equal(id, 3);
  win(false);
  assert.equal(S.run(ev, env), true);
  assert.deepEqual([ev.slots[0].winner, ev.slots[0].score, ev.slots[0].seriesIds], [2, [1, 2], [1, 2, 3]]);
});

test("history: clubs sign players before a season, between its splits and after it", () => {
  const at = (n, date) => season.transferWindow({ season: n }, date);
  assert.equal(at(11, "2021-09-20").kind, "pre-season");
  assert.equal(at(11, "2021-10-23").open, false);
  assert.equal(at(11, "2021-12-20").kind, "mid-season");
  assert.equal(at(11, "2022-09-01").kind, "off-season");
  assert.equal(at(4, "2017-10-25").open, false, "not between the league and its finals");
  assert.notEqual(season.windowKey({ season: 11 }, "2021-12-20"), season.windowKey({ season: 11 }, "2022-04-10"));
});

test("history: arenas and cars of the time", () => {
  for (let n = 1; n <= 16; n++) assert.ok(arenas.arenasOf(n).length >= 6, `season ${n}`);
  assert.ok(!arenas.arenasOf(1).some((a) => a.name === "Forbidden Temple") && arenas.arenasOf(1).some((a) => a.name === "Beckwith Park"));
  const make = () => () => 0.4;
  const list = arenas.seriesFor({ season: 5 }, { id: 3, eventId: 9, bestOf: 7 }, make);
  assert.ok(list.length >= 7 && new Set(list.map((a) => a.upk)).size === list.length);
  const next = (club, home, kit, p) => ({ carId: cars.FENNEC, decalId: 5, kit, custom: p.custom });
  const drive = (date) => cars.livery(date, { historyKey: "x", custom: true }, next, [{ name: "A" }, true, "home", null, 0]);
  assert.ok([cars.OCTANE, cars.DOMINUS].includes(drive("2017-01-01").carId));
  assert.deepEqual([drive("2017-01-01").decalId, drive("2020-02-01").carId, drive("2020-02-01").decalId], [0, cars.FENNEC, 0]);
  assert.deepEqual([drive("2021-02-01").decalId, drive("2021-02-01").custom, drive("2025-02-01").custom], [5, true, false]);
});

test("history: other regions are kept like the game keeps them, and come together for the season engine", () => {
  const s = { userTeamId: 1, userRegion: "eu", teams: [{ id: 1, region: "eu" }, { id: 2, region: "na" }], historical: {}, events: [{ id: 10, index: 1, region: "eu" }, { id: 11, index: 2, region: "na" }, { id: 12, index: 3, region: "world" }], fixtures: [{ id: 1, eventId: 10, homeId: 1, awayId: 5 }, { id: 2, eventId: 11, homeId: 2, awayId: 6 }] };
  regions.join(s);
  regions.split(s);
  assert.deepEqual(s.events.map((e) => e.id), [10, 12]);
  assert.deepEqual(s.regionEvents.na.map((e) => e.id), [11]);
  assert.deepEqual(s.fixtures.map((f) => f.id), [1]);
  const seen = regions.together(s, () => [s.events.map((e) => e.id), s.fixtures.length]);
  assert.deepEqual(seen, [[10, 11, 12], 2]);
  assert.throws(() => regions.together(s, () => { throw new Error("x"); }));
  assert.equal(s.historical.joined, undefined, "apart again after an error");
  // you move to North America: its events are yours
  s.userTeamId = 2;
  regions.together(s, () => 0);
  assert.deepEqual(s.events.map((e) => e.id), [11, 12]);
});

test("history: an event of another region keeps its results without the series, yours keep every game", () => {
  const game = { homeGoals: 2, awayGoals: 1, homeLines: [{ id: 1 }], awayLines: [{ id: 2 }], simulated: true };
  const fx = (id, eventId, h, a) => ({ id, eventId, homeId: h, awayId: a, homeWins: 3, awayWins: 1, played: true, date: "2017-09-01", games: [game] });
  const s = { userTeamId: 1, teams: [{ id: 1, region: "eu" }], fixtures: [fx(1, 10, 1, 3), fx(2, 11, 7, 8)], events: [{ id: 10, region: "eu", stage: "done", kind: "open", slots: [{ id: "a", fixtureId: 1, winner: 1 }] }, { id: 11, region: "na", stage: "done", kind: "open", slots: [{ id: "b", teamA: 7, teamB: 8, fixtureId: 2, winner: 7 }] }, { id: 12, region: "na", stage: "done", kind: "lcq", slots: [{ id: "c", winner: 7 }], standings: Array(64).fill({}) }] };
  slim.slimEvents(s);
  assert.deepEqual(s.fixtures.map((f) => f.id), [1]);
  assert.equal(s.fixtures[0].games[0].homeLines.length, 1);
  const b = s.events[1].slots[0];
  assert.deepEqual([b.winsW, b.winsL, b.fixtureId], [3, 1, undefined]);
  assert.deepEqual([s.events[2].slots.length, s.events[2].standings.length], [0, 32], "a qualifier far away keeps its order");
});

test("history: the stages of an event are drawn as what they are", () => {
  const m = (id, stage, round, a, b, winner, k, more) => ({ id, stage, round, teamA: a, teamB: b, winner, score: winner === a ? [3, 1] : [1, 3], k, ...more });
  const ev = { id: 9, key: "eu/league", stages: [{ t: "rr", key: "A" }, { t: "swiss", key: "B" }, { t: "page", key: "P" }], groups: [{ prefix: "E9A", seeds: [1, 2, 3] }], slots: [m("E9A-r1m1", "group", 0, 1, 2, 2, "A"), m("E9B-s1m1", "group", 0, 1, 2, 1, "B"), m("E9B-s1m2", "group", 0, 3, null, 3, "B", { bye: true }), m("E9P-sfa", "semi", 0, 1, 3, 3, "P"), m("E9P-final", "final", 1, 3, 2, 3, "P")] };
  const st = stages(ev, []);
  assert.deepEqual(st.map((s) => s.kind), ["groups", "swiss", "tree"]);
  assert.deepEqual(st[0].groups[0].table.map((r) => r.id), [2, 3, 1]);
  assert.equal(st[1].rounds[0].list.length, 1, "a bye is no match");
  assert.deepEqual(st[2].cols[1].list[0].from, ["E9P-sfa"]);
  const later = [{ id: 2, key: "worlds", kind: "worlds", name: "W", entries: [{ from: "eu/league", take: 4 }] }, { id: 3, key: "m", kind: "major", name: "M", pointsFrom: ["eu/*"], stage: "pending" }, { id: 4, key: "o", kind: "open", name: "O", pointsFrom: ["eu/*"], stage: "pending" }];
  assert.deepEqual(leadsTo(ev, later), [{ id: 2, name: "W", take: 4 }, { id: 3, name: "M", take: null, points: true }]);
});

test("history: seasons played with beta.15 keep their pages: pool, groups, Swiss, bracket with its lines", () => {
  const sl = (id, stage, round, a, b, winner, w = 3, l = 1) => ({ id, stage, round, teamA: a, teamB: b, winner, winsW: w, winsL: l });
  const ev = { key: "x", groups: [{ prefix: "E9AA", seeds: [1, 2, 3] }], slots: [sl("E9Q1P4-upper-0-1", "upper", 1, 1, 9, 1), sl("E9AA-0-0", "group", 1, 1, 2, 2), sl("E9B-0-0", "group", 1, 1, 2, 1), sl("E9C-semi-a", "semi", 1, 1, 2, 1), sl("E9C-semi-b", "semi", 1, 3, 4, 4), sl("E9C-final", "final", 2, 1, 4, 4, 4, 2)] };
  const st = stages(ev, []);
  assert.deepEqual(st.map((s) => s.kind), ["pool", "groups", "swiss", "tree"]);
  assert.equal(st[0].pool, 4);
  assert.deepEqual(st[1].groups[0].table.map((r) => r.id), [2, 3, 1]);
  assert.deepEqual(st[3].cols.map((c) => c.key), ["semi", "final"]);
  assert.deepEqual(st[3].cols[1].list[0].from, ["E9C-semi-a", "E9C-semi-b"]);
  assert.deepEqual(st[3].cols[1].list[0].score, [2, 4]);
  assert.deepEqual(leadsTo(ev, [ev, { id: 2, key: "y", name: "Y", entries: [{ from: "x", take: 2 }] }, { id: 3, key: "z", name: "Z" }]), [{ id: 2, name: "Y", take: 2 }]);
});

test("history: BoostHub ships no crest or photo, and nothing asks for a ZIP", () => {
  const files = fs.readdirSync(DIR, { recursive: true }).map(String);
  assert.ok(!files.some((f) => /\.(png|jpe?g|webp|avif|svg|zip)$/i.test(f)));
  assert.deepEqual(files.filter((f) => /\.gz$/.test(f)).map((f) => path.basename(f)), ["rlcs.json.gz"]);
  pictures.setDrawing({ crest: (t) => "custom:" + t.abbrev, portrait: (n) => "face-" + n, wearsCrest: (t) => String(t.logo).startsWith("custom:") });
  const s = { userTeamId: 1, teams: [{ id: 1, name: "Nobody Knows", abbrev: "NK", region: "eu", historyKey: "eu:nk", logo: null, playerIds: [5, 6] }, { id: 2, name: "Edited", abbrev: "ED", region: "eu", historyKey: "eu:ed", logo: "my.png", playerIds: [] }], players: [{ id: 5, teamId: 1, name: "A", historyKey: "a" }, { id: 6, teamId: 1, name: "B", historyKey: "b", nation: "France" }] };
  pictures.setFaces(() => ({ b: { file: "b.png" } }));
  pictures.dress(s);
  pictures.setDrawing(null);
  pictures.setFaces(null);
  assert.deepEqual([s.teams[0].logo, s.teams[1].logo, s.players[0].customPhoto, s.players[1].customPhoto, s.players[1].gamePhoto], ["custom:NK", "my.png", "face-A", undefined, "b"]);
});

test("history: what the start page sends is checked", () => {
  const { clean } = at("main");
  const c = clean({ era: "4", club: "eu:x", mode: "hacker", playerName: "  Me ".padEnd(60, "x"), playerRating: 500, playerAge: 3, matchLength: 99 });
  assert.equal(c.mode, "manager");
  assert.equal(c.playerName.length, 24);
  assert.equal(c.playerRating, 99);
  assert.equal(c.playerAge, 15);
  assert.equal(c.matchLength, 10);
  assert.equal(clean({}).seriesLength, "historical");
});

// ------------------------------------------------------------------ with the installed game's engine

const GAME = path.join(process.env.LOCALAPPDATA || "", "Programs", "RL Career Hub", "resources", "app.asar");
test("history: a season is played to its end and the next one begins (the game's own engine)", { skip: !fs.existsSync(GAME) && "RL Career Hub is not installed" }, (t) => {
  const asar = require("../installer/asar");
  const { APPENDS, SCOPED } = require("../installer/patch");
  const archive = asar.readArchive(GAME);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bh-hist-game-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // the engine's own files and the data they read
  const walk = (node, p = "") => Object.entries(node.files || {}).flatMap(([k, v]) => (v.files ? walk(v, `${p}${k}/`) : [`${p}${k}`]));
  for (const f of walk(archive.header || archive.tree || archive).filter((x) => /^(engine\/|setup\/[^/]+\.js$|data\/[^/]+\.json$|renderer\/(i18n\.js|lang\/))/.test(x))) {
    const buf = asar.readFile(archive, f);
    if (!buf) continue;
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), Object.values(SCOPED).includes(f) ? buf.toString("utf8") + APPENDS[f] : buf);
  }
  const engine = require(path.join(dir, "engine", "league.js"));
  const scopes = { ...globalThis.__rlcCoreScopes };
  let state = null;
  scopes.main = (code) => (code.startsWith("typeof state") ? state : undefined);
  const { Logger } = require("../core/kernel/logger");
  const { Kernel } = require("../core/kernel/kernel");
  const { GameAdapter } = require("../core/game/adapter");
  const logger = new Logger({ console: false });
  const data = path.join(dir, "data-hub");
  fs.mkdirSync(data);
  const root = path.join(__dirname, "..", "core", "plugins");
  fs.writeFileSync(path.join(data, "plugins.json"), JSON.stringify({ enabled: Object.fromEntries(fs.readdirSync(root).map((p) => [p, p === "historical"])) }));
  const kernel = new Kernel({ coreVersion: "0.3.0", gameVersion: "0.2.0-beta.38", dataDir: data, logger, pluginDirs: [{ path: root, source: "builtin" }] });
  new GameAdapter({ kernel, scopes, engine, logger: logger.child("game") }).attach();
  kernel.start();
  t.after(() => kernel.stop());
  const hooks = kernel.services.get("historical-career").hooks;
  hooks.attach();
  const league = (n) => scopes.league(n);
  const club = starter.clubs("4", "eu")[0].key;
  const eng = { generateLeague: (...a) => league("generateLeague")(...a), makeRand: league("makeRand"), ensureObjectives: league("ensureObjectives"), begin: (s) => hooks.start(s) };
  state = starter.build(eng, { era: "4", club, mode: "manager" }).state;
  kernel.game._checkCareer();
  const rand = league("makeRand")(7);
  engine.migrateState(state, rand, null);
  assert.equal(state.currentDate, "2017-08-12");
  assert.ok(state.regionEvents.na.length && state.events.every((e) => e.region === "eu" || e.region === "world"));
  let played = 0;
  for (let i = 0; i < 400 && state.season === 4; i++) {
    const r = engine.advance(state, rand, "day");
    if (r.stopped === "matchday") {
      const f = state.fixtures.find((x) => x.id === r.fixtureId);
      for (let g = 0; !f.played && g < 9; g++) league("simulateFixture")(state, f, rand);
      played++;
    } else if (r.stopped === "season-end") {
      const worlds = state.events.find((e) => e.key === "worlds");
      assert.ok(worlds.championId != null && worlds.standings[0].prize > 0);
      const winner = state.players.find((p) => state.teams.find((x) => x.id === worlds.championId).playerIds.includes(p.id));
      assert.ok(winner.titles.some((x) => x.label === "RLCS Season 4 World Champion"));
      assert.equal(scopes.titles("describe")(winner.titles.find((x) => x.label === "RLCS Season 4 World Champion")).text, "RLCS Season 4 World Champion");
      engine.startNextSeason(state, rand);
    }
  }
  assert.equal(state.season, 5);
  assert.equal(state.currentDate, "2018-02-17");
  assert.ok(played >= 7, "the club played its league");
  assert.equal(state.seasonHistory[0].label, "Season 4");
  assert.ok(state.seasonHistory[0].regionEvents.oce.length);
  assert.ok(JSON.stringify(state).length < 3e6, "the save stays small");
  const league4 = state.seasonHistory[0].events.find((e) => e.key === "eu/league");
  assert.deepEqual(state.historical.last["eu/league"].slice(0, 6).map((x) => x.id), league4.standings.slice(0, 6).map((x) => x.teamId), "the places for next season");
  // a career of v0.3.0-beta.15 (other names inside) goes on with its season from the start
  state.historical = { version: 1, inactive: [], userTransfers: [3] };
  state.currentDate = "2018-04-01";
  engine.migrateState(state, rand, null);
  assert.deepEqual([state.historical.version, state.historical.label, state.currentDate, state.events[0].stage], [2, "Season 5", "2018-02-17", "pending"]);
  const said = logger.ring.filter((r) => r.level === "error" && !/^game part not found/.test(r.msg)).map((r) => r.msg);
  assert.deepEqual(said, []);
  // a normal career afterwards: none of the hooks are left
  state = null;
  kernel.game._checkCareer();
  assert.equal(hooks.attached(), false);
});
