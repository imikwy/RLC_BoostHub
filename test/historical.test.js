"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");

const DIR = path.join(__dirname, "..", "core", "plugins", "historical");
const at = (p) => require(path.join(DIR, p));
const records = at("engine/data");
const { stages, leadsTo } = at("view");
const regions = at("regions");
const slim = at("slim");
const starter = at("start");
const pictures = at("engine/pictures");
const art = at("art");
const zip = at("zip");

test("history: 16 seasons in order, each with clubs to take over", () => {
  const list = starter.seasons(records.history());
  assert.equal(list.length, 16);
  assert.deepEqual(list.slice(0, 3).map((s) => s.regions), [["eu", "na"], ["eu", "na"], ["eu", "na", "oce"]]);
  assert.ok(list.every((s, i) => !i || s.start > list[i - 1].start));
  assert.ok(!list[2].rivals && list[3].rivals, "the Rival Series begins in Season 4");
  for (const s of list) {
    const c = starter.clubs(records.history(), s.key, s.regions[0]);
    assert.ok(c.length >= 8 && c.every((x) => x.players.length >= 3 && x.strength > 30), s.label);
  }
});

test("history: a qualifier is no title event, a career's copy of the records leaves them alone", () => {
  const { createEvents } = at("engine/tournaments");
  const era = records.history().eras[3];
  const evs = createEvents(era, 1000);
  const kind = (k) => evs.find((e) => e.key === k).kind;
  assert.equal(kind("eu-open-1"), "lcq");
  assert.equal(kind("eu-play-in"), "lcq");
  assert.equal(kind("eu-league"), "open");
  assert.equal(kind("eu-regional"), "open");
  assert.equal(kind("finals"), "worlds");
  evs[0].stages = "changed";
  evs.find((e) => e.entries).entries.length = 0;
  assert.notEqual(era.events[0].stages, "changed");
  assert.ok(era.events.find((e) => e.entries).entries.length > 0);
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
  const s = { userTeamId: 1, teams: [{ id: 1, region: "eu" }], fixtures: [fx(1, 10, 1, 3), fx(2, 11, 7, 8)], events: [{ id: 10, region: "eu", stage: "done", kind: "open", slots: [{ id: "a", fixtureId: 1, winner: 1 }] }, { id: 11, region: "na", stage: "done", kind: "open", slots: [{ id: "b", teamA: 7, teamB: 8, fixtureId: 2, winner: 7 }] }] };
  slim.slimEvents(s, (e) => (e.id === 10 ? { id: "t" } : null));
  assert.deepEqual(s.fixtures.map((f) => f.id), [1]);
  assert.equal(s.fixtures[0].games[0].homeLines.length, 1);
  const b = s.events[1].slots[0];
  assert.deepEqual([b.winsW, b.winsL, b.fixtureId], [3, 1, undefined]);
  assert.equal(s.events[0].noTitle, undefined);
  assert.equal(s.events[1].kind, "lcq", "no trophy: not counted as a title anywhere");
});

test("history: the stages of an event: pool, groups, Swiss, bracket with its lines", () => {
  const sl = (id, stage, round, a, b, winner, w = 3, l = 1) => ({ id, stage, round, teamA: a, teamB: b, winner, winsW: w, winsL: l });
  const ev = { key: "x", groups: [{ prefix: "E9AA", seeds: [1, 2, 3] }], slots: [sl("E9Q1P4-upper-0-1", "upper", 1, 1, 9, 1), sl("E9AA-0-0", "group", 1, 1, 2, 2), sl("E9B-0-0", "group", 1, 1, 2, 1), sl("E9C-semi-a", "semi", 1, 1, 2, 1), sl("E9C-semi-b", "semi", 1, 3, 4, 4), sl("E9C-final", "final", 2, 1, 4, 4, 4, 2)] };
  const st = stages(ev, []);
  assert.deepEqual(st.map((s) => s.kind), ["pool", "groups", "swiss", "tree"]);
  assert.equal(st[0].pool, 4);
  assert.deepEqual(st[1].groups[0].table.map((r) => r.id), [2, 3, 1]);
  assert.deepEqual(st[3].cols.map((c) => c.key), ["semi", "final"]);
  assert.deepEqual(st[3].cols[1].list[0].from, ["E9C-semi-a", "E9C-semi-b"]);
  assert.deepEqual(st[3].cols[1].list[0].score, [2, 4]);
  assert.deepEqual(leadsTo(ev, [ev, { id: 2, key: "y", name: "Y", entries: [{ from: "x", take: 2 }] }, { id: 3, key: "z", name: "Z", pointsFrom: ["x"] }]), [{ id: 2, name: "Y", take: 2 }, { id: 3, name: "Z", take: null, points: true }]);
});

/** a ZIP with deflated and stored entries */
function makeZip(files) {
  const parts = [];
  const dir = [];
  let pos = 0;
  for (const [name, data, stored] of files) {
    const packed = stored ? data : zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(stored ? 0 : 8, 8);
    h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(stored ? 0 : 8, 10);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(pos, 42);
    parts.push(h, n, packed);
    dir.push(c, n);
    pos += 30 + n.length + packed.length;
  }
  const d = Buffer.concat(dir);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(d.length, 12);
  e.writeUInt32LE(pos, 16);
  return Buffer.concat([...parts, d, e]);
}

test("history: pictures come from the player's ZIP, only known ids and only PNG files", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bh-hist-"));
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
  const id = (c) => c.repeat(20);
  const file = path.join(dir, "RLCS Historical Career - Community Beta 28.zip");
  fs.writeFileSync(file, makeZip([[`X/Artwork/${id("a")}.png`, png], [`X/Artwork/${id("b")}.png`, png, true], [`X/Artwork/${id("c")}.png`, png], [`X/Artwork/${id("d")}.png`, Buffer.from("<html>")], ["X/setup.cjs", Buffer.from("no")], [`X/Artwork/../../${id("a")}.png`, png]]));
  assert.equal(zip.entries(file).length, 6);
  const found = art.find([dir]);
  assert.equal(found.file, file);
  const out = path.join(dir, "art");
  const r = await art.bringIn(file, out, new Set([id("a"), id("b"), id("d")]));
  assert.deepEqual(fs.readdirSync(out).sort(), [`${id("a")}.png`, `${id("b")}.png`]);
  assert.equal(r.added, 2);
  assert.equal((await art.bringIn(file, out, new Set([id("a"), id("b"), id("d")]))).added, 0, "nothing twice");
  fs.writeFileSync(path.join(dir, "bad.zip"), "nothing");
  await assert.rejects(() => art.bringIn(path.join(dir, "bad.zip"), out, new Set([id("a")])), /ZIP/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("history: BoostHub ships no crest or photo, a picture that is not there is not shown", () => {
  const files = fs.readdirSync(DIR, { recursive: true }).map(String);
  assert.ok(!files.some((f) => /\.(png|jpe?g|webp|avif)$/i.test(f)));
  pictures.setAvailable([]);
  assert.equal(pictures.photo("a".repeat(20)), null);
  pictures.setAvailable(["a".repeat(20)]);
  assert.equal(pictures.photo("custom:" + "a".repeat(20)), "a".repeat(20));
  pictures.setAvailable([]);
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
  const club = starter.clubs(records.history(), "4", "eu")[0].key;
  const eng = { generateLeague: (...a) => league("generateLeague")(...a), makeRand: league("makeRand"), teamById: league("teamById"), ensureObjectives: league("ensureObjectives"), historicalStart: (s, d) => hooks.start(s, d) };
  state = starter.build(eng, records.history(), { era: "4", club, mode: "manager" }).state;
  kernel.game._checkCareer();
  const rand = league("makeRand")(7);
  engine.migrateState(state, rand, null);
  assert.equal(state.currentDate, "2017-07-24");
  assert.ok(state.regionEvents.na.length && state.events.every((e) => e.region === "eu" || e.region === "world"));
  let played = 0;
  for (let i = 0; i < 400 && state.season === 4; i++) {
    const r = engine.advance(state, rand, "day");
    if (r.stopped === "matchday") {
      const f = state.fixtures.find((x) => x.id === r.fixtureId);
      for (let g = 0; !f.played && g < 9; g++) league("simulateFixture")(state, f, rand);
      played++;
    } else if (r.stopped === "season-end") {
      const worlds = state.events.find((e) => e.key === "finals");
      assert.ok(worlds.championId != null && worlds.standings[0].prize > 0);
      const winner = state.players.find((p) => state.teams.find((x) => x.id === worlds.championId).playerIds.includes(p.id));
      assert.ok(winner.titles.some((x) => x.label === "RLCS Season 4 World Champion"));
      assert.equal(scopes.titles("describe")(winner.titles.find((x) => x.label === "RLCS Season 4 World Champion")).text, "RLCS Season 4 World Champion");
      engine.startNextSeason(state, rand);
    }
  }
  assert.equal(state.season, 5);
  assert.equal(state.currentDate, "2018-01-23");
  assert.ok(played >= 7, "the club played its league");
  assert.equal(state.seasonHistory[0].label, "Season 4");
  assert.ok(state.seasonHistory[0].regionEvents.oce.length);
  assert.ok(JSON.stringify(state).length < 6e6, "the save stays small");
  const said = logger.ring.filter((r) => r.level === "error" && !/^game part not found/.test(r.msg)).map((r) => r.msg);
  assert.deepEqual(said, []);
  // a normal career afterwards: none of the hooks are left
  state = null;
  kernel.game._checkCareer();
  assert.equal(hooks.attached(), false);
});
