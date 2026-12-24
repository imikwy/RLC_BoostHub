"use strict";

/**
 * Records: the record book (core/plugins/records/book.js) on a copy of the real player save, a broken record after
 * a made-up match, the import of the old records-book entries, and the main part in a kernel with a stand-in game
 * (built silently on load, then popup push and inbox mail when a record falls).
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const book = require("../core/plugins/records/book");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");

const SAVE = path.join(os.homedir(), "Documents", "RL Career Core", "data", "saves", "team-vitality.json");
const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "records");

function saveCopy() {
  if (!fs.existsSync(SAVE)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-records-"));
  const file = path.join(dir, "save.json");
  fs.copyFileSync(SAVE, file);
  return JSON.parse(fs.readFileSync(file, "utf8")).state;
}
const saved = saveCopy();
const needSave = { skip: saved ? false : "player save not found" };
/** a copy of the save in which the user holds no goal record yet (a holder's own better one is not news again) */
function fresh() {
  const s = JSON.parse(JSON.stringify(saved));
  for (const f of s.fixtures) for (const g of f.games || []) for (const l of [...(g.homeLines || []), ...(g.awayLines || [])]) if (l.id === s.userPlayerId) l.goals = Math.min(l.goals || 0, 1);
  const own = s.rlcCore && s.rlcCore.plugins; // the book the career has kept so far knows them too
  if (own) delete own.records;
  return s;
}

/** a played 3-1 series of the user's team in which the user's player scores `goals` in game one */
function addMatch(s, goals) {
  const f0 = s.fixtures.find((f) => f.played && f.wcId == null && f.duelId == null && f.games && f.games.length && (f.homeId === s.userTeamId || f.awayId === s.userTeamId));
  const f = JSON.parse(JSON.stringify(f0));
  f.id = 900000;
  f.date = s.currentDate;
  const home = f.homeId === s.userTeamId;
  const lines = home ? f.games[0].homeLines : f.games[0].awayLines;
  let me = lines.find((l) => l.id === s.userPlayerId);
  if (!me) {
    me = lines[0];
    me.id = s.userPlayerId;
  }
  me.goals = goals;
  me.points = 2000;
  s.fixtures.push(f);
  return f;
}

test("records: the book of the real save", needSave, () => {
  const s = fresh();
  const { boards, games } = book.compute(s);
  assert.ok(games > 0);
  assert.deepEqual(Object.keys(boards).sort(), book.CATS.map((c) => c.id).sort());
  for (const c of book.CATS) {
    const b = boards[c.id];
    assert.ok(b.length <= book.TOP, c.id);
    for (let i = 1; i < b.length; i++) assert.ok(b[i - 1].v >= b[i].v, c.id + " sorted");
    assert.equal(new Set(b.map((e) => e.k)).size, b.length, c.id + " unique keys");
  }

  // the best single game equals the best line in the save's 3v3 club series
  const clubs = new Set(s.teams.filter((t) => !t.duelSide && !t.national).map((t) => t.id));
  let best = 0;
  for (const f of s.fixtures) {
    if (!f.played || f.wcId != null || f.duelId != null || !clubs.has(f.homeId) || !clubs.has(f.awayId)) continue;
    for (const g of f.games || []) for (const l of [...(g.homeLines || []), ...(g.awayLines || [])]) best = Math.max(best, l.goals || 0);
  }
  assert.equal(boards["game.goals"][0].v, best);

  // season and career records come from the players' stats
  const topSeason = Math.max(...s.players.map((p) => (p.season && p.season.goals) || 0));
  assert.equal(boards["season.goals"][0].v, topSeason);
  const topCareer = Math.max(...s.players.map((p) => ((p.career && p.career.goals) || 0) + ((p.season && p.season.goals) || 0)));
  assert.equal(boards["career.goals"][0].v, topCareer);

  // titles: every finished open/major/worlds of every region has one champion
  let titles = 0;
  for (const e of s.events) if (e.stage === "done" && ["open", "major", "worlds"].includes(e.kind) && e.championId != null) titles++;
  for (const [r, evs] of Object.entries(s.regionEvents || {})) if (r !== s.userRegion) for (const e of evs) if (e.stage === "done" && ["open", "major", "worlds"].includes(e.kind) && e.championId != null && clubs.has(e.championId)) titles++;
  const counted = boards["team.titles"].reduce((n, e) => n + e.v, 0);
  assert.ok(counted <= titles && counted > 0);
  // points: the ranking leader
  const lead = Math.max(...Object.values(s.ranking));
  assert.equal(boards["team.points"][0].v, lead);
  // a streak counts series won in a row (at least three)
  assert.ok(boards["team.streak"].every((e) => e.v >= 3));
});

test("records: a new best is reported once, with the old holder", needSave, () => {
  const s = fresh();
  const b = book.empty();
  assert.deepEqual(book.update(b, s, { notify: true }), [], "the first build is silent");
  assert.ok(b.built);
  const before = b.books["game.goals"][0];

  // nothing changed: nothing to report
  assert.deepEqual(book.update(b, s, { notify: true }), []);

  addMatch(s, before.v + 3);
  const broken = book.update(b, s, { notify: true });
  const g = broken.find((x) => x.cat === "game.goals");
  assert.ok(g, "goals in one game broken");
  assert.equal(g.now.v, before.v + 3);
  assert.equal(g.now.pid, s.userPlayerId);
  assert.equal(g.prev.k, before.k);
  assert.equal(b.books["game.goals"][0].v, before.v + 3);
  assert.equal(b.books["game.goals"][1].k, before.k, "the old record is second now");

  const item = book.newsItem(b, g, s, { userTeamId: s.userTeamId, userPlayerId: s.userPlayerId });
  assert.ok(item.mine);
  assert.equal(item.prevV, before.v);
  assert.equal(b.news.length, 1);

  // the same holder improving again is not news a second time
  s.fixtures[s.fixtures.length - 1].games[0][s.fixtures[s.fixtures.length - 1].homeId === s.userTeamId ? "homeLines" : "awayLines"].find((l) => l.id === s.userPlayerId).goals += 1;
  assert.ok(!book.update(b, s, { notify: true }).some((x) => x.cat === "game.goals"));

  // too few games in the book: kept, not reported
  const c = book.empty();
  const s2 = fresh();
  book.update(c, s2, {});
  addMatch(s2, before.v + 5);
  assert.deepEqual(book.update(c, s2, { notify: true, minGames: 1e6 }), []);
  assert.equal(c.books["game.goals"][0].v, before.v + 5);
});

test("records: a finished season stays in the book", needSave, () => {
  const s = fresh();
  const b = book.empty();
  book.update(b, s, {});
  const top = b.books["season.goals"][0];
  // the next season: last season's numbers are history, this season starts at zero
  s.seasonHistory = [{ season: s.season, userRegion: s.userRegion, teams: s.teams, players: s.players.map((p) => ({ id: p.id, name: p.name, teamId: p.teamId, season: p.season })), fixtures: s.fixtures, events: s.events, regionEvents: s.regionEvents, ranking: s.ranking }];
  s.season += 1;
  for (const p of s.players) {
    if (!p.season) continue;
    p.career = p.career || {};
    for (const k of Object.keys(p.season)) p.career[k] = (p.career[k] || 0) + (p.season[k] || 0);
    p.season = { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 };
  }
  s.fixtures = [];
  s.events = [];
  s.regionEvents = {};
  s.ranking = {};
  book.update(b, s, { notify: true });
  assert.equal(b.books["season.goals"][0].k, top.k);
  assert.equal(b.books["season.goals"][0].v, top.v);
  assert.ok(b.books["game.goals"].length > 0, "single games of last season stay");
});

test("records: the old records-book entries are read, never changed", () => {
  const state = {
    hubPlusData: {
      "records-book": {
        v: 2,
        books: {
          g_goals: [{ k: "5:0:3", v: 9, pid: 3, name: "ikwy", tid: 10, tname: "GHT", oid: 6, oname: "NOVO", season: 1, date: "2025-11-15", ev: "Open 1" }],
          m_comeback: [{ k: "7", v: 2, tid: 10, tname: "GHT", oid: 6, oname: "NOVO", season: 1, date: "2025-11-15", x: "0-2|3-2" }],
          t_streak: [{ k: "x", v: 12 }],
          junk: [{ k: "y", v: 1 }],
        },
        foreign: { keep: true },
      },
    },
  };
  const copy = JSON.stringify(state);
  const out = book.importOld(state);
  assert.equal(JSON.stringify(state), copy, "the old data is untouched");
  assert.deepEqual(Object.keys(out).sort(), ["game.goals", "match.comeback"]);
  assert.equal(out["game.goals"][0].v, 9);
  assert.equal(out["game.goals"][0].team, "GHT");
  assert.equal(out["match.comeback"][0].down, "0-2");
  assert.equal(out["match.comeback"][0].score, "3-2");
  assert.equal(book.importOld({}), null);
});

test("records: a manager career and an empty career", needSave, () => {
  const s = fresh();
  s.mode = "manager";
  delete s.userPlayerId;
  const b = book.empty();
  book.update(b, s, {});
  assert.ok(b.books["game.goals"].length > 0);
  const t = book.teamsOf(s, b.books);
  assert.ok(Object.keys(t).length > 0 && Object.values(t).every((x) => x.name));

  const e = book.empty();
  assert.deepEqual(book.update(e, { season: 1, teams: [], players: [], fixtures: [], events: [], ranking: {} }, { notify: true }), []);
  assert.ok(book.CATS.every((c) => Array.isArray(e.books[c.id]) && e.books[c.id].length === 0));
});

// ------------------------------------------------------------------ the main part, in a kernel with a stand-in game

function kernelWith(state, fakes) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-records-k-"));
  const builtin = path.join(base, "builtin");
  fs.mkdirSync(path.join(builtin, "records"), { recursive: true });
  for (const f of fs.readdirSync(PLUGIN_DIR)) fs.copyFileSync(path.join(PLUGIN_DIR, f), path.join(builtin, "records", f));
  const kernel = new Kernel({
    coreVersion: "0.1.0",
    gameVersion: "0.2.0-beta.38",
    dataDir: path.join(base, "data"),
    logger: new Logger({ console: false }),
    pluginDirs: [{ path: builtin, source: "builtin" }],
  });
  kernel.game = {
    scopes: {},
    state: () => state,
    careerType: (s) => (s && s.mode === "player" ? "player" : "manager"),
    scopeGet: (scope, name) => (fakes[scope] || {})[name],
    scopeSet: () => {},
    save: () => true,
  };
  kernel.start();
  return kernel;
}

test("records: main part: silent build on load, popup and mail when a record falls", needSave, async () => {
  const state = fresh();
  const inbox = [];
  const kernel = kernelWith(state, { league: { pushInbox: (s, m) => inbox.push(m) } });
  const p = kernel.plugins.get("records");
  assert.equal(p.status, "active", p.problems.join("; "));
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  kernel.settings.set("records", "minGames", 0);

  kernel.events.emit("game:career-loaded", { state, type: "player" });
  const store = state.rlcCore.plugins.records.data;
  assert.ok(store.built);
  assert.equal(inbox.length, 0);
  assert.equal(pushed.length, 0);

  const d = await kernel.invoke("records", "book", {});
  assert.ok(d.saved && d.books["game.goals"].length > 0);
  assert.ok(Object.keys(d.teams).length > 0);

  kernel.events.emit("game:snapshot", { snapshot: { lang: "de" }, state });
  addMatch(state, d.books["game.goals"][0].v + 2);
  kernel.events.emit("game:match-finished", { state, ok: true });
  const broken = pushed.filter((m) => m.name === "records:broken");
  assert.equal(broken.length, 1);
  assert.ok(broken[0].data.some((n) => n.cat === "game.goals" && n.mine));
  assert.ok(inbox.length >= 1);
  assert.equal(inbox[0].type, "news");
  assert.match(inbox[0].title, /^Rekord: /);

  // the same state again: nothing new
  kernel.events.emit("game:day-advanced", { state });
  assert.equal(pushed.filter((m) => m.name === "records:broken").length, 1);

  const news = await kernel.invoke("records", "news", {});
  assert.ok(news.length >= 1);
  await kernel.invoke("records", "seen", { ids: news.map((n) => n.id) });
  assert.equal((await kernel.invoke("records", "news", {})).length, 0);
  kernel.stop();
});

test("records: main part: 'off' keeps the book but reports nothing; no pushInbox degrades", needSave, async () => {
  const state = fresh();
  const kernel = kernelWith(state, {});
  assert.equal(kernel.plugins.get("records").status, "active");
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  kernel.settings.set("records", "minGames", 0);
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  const top = state.rlcCore.plugins.records.data.books["game.goals"][0].v;

  addMatch(state, top + 2);
  kernel.events.emit("game:match-finished", { state, ok: true });
  assert.equal(pushed.filter((m) => m.name === "records:broken").length, 1, "popup without an inbox");

  kernel.settings.set("records", "notify", "off", state);
  state.fixtures[state.fixtures.length - 1].id = 900001;
  addMatch(state, top + 9);
  kernel.events.emit("game:match-finished", { state, ok: true });
  assert.equal(pushed.filter((m) => m.name === "records:broken").length, 1);
  assert.equal(state.rlcCore.plugins.records.data.books["game.goals"][0].v, top + 9);
  kernel.stop();
});

test("records: a record from a cup of the tournaments plugin says which cup it was", () => {
  const src = fs.readFileSync(path.join(__dirname, "../core/plugins/records/book.js"), "utf8");
  const line = /ev: (evName\.get[^\n]+?) \};/.exec(src)[1];
  const name = (f) => new Function("evName", "f", "return " + line)(new Map([[1, "Open 1"]]), f);
  assert.equal(name({ eventId: 1 }), "Open 1");
  assert.equal(name({ rlcEvent: { name: "Midweek Series 2027 #1" } }), "Midweek Series 2027 #1");
  assert.equal(name({}), "");
});
