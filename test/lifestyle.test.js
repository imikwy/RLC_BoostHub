"use strict";

/**
 * Money & life: the rules (core/plugins/lifestyle/model.js) alone, then the plugin in a kernel with a small stand-in
 * game (a vm league with the engine functions it uses): homes and rooms, the cushion on the shared condition,
 * investments, bets (never on the own club, paid once), luxury, and a copy of the real player save.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const M = require("../core/plugins/lifestyle/model");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");
const { validateManifest } = require("../core/kernel/manifest");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "lifestyle");
const SAVE = path.join(os.homedir(), "Documents", "RL Career Core", "data", "saves", "team-vitality.json");

// ------------------------------------------------------------------ the rules

test("lifestyle manifest: valid, player career only, features and texts in Swiss spelling", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  const { errors, warnings, manifest } = validateManifest(raw);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(manifest.careers, ["player"]);
  assert.ok(manifest.features.length >= 5 && manifest.features.length <= 9);
  const all = fs.readdirSync(PLUGIN_DIR).map((f) => fs.readFileSync(path.join(PLUGIN_DIR, f), "utf8")).join("\n");
  assert.ok(!all.includes("ß"), "no ß anywhere");
});

test("lifestyle model: the home's cushion does nothing when you are fine, a little when you dropped, never above the cap", () => {
  const villa = { id: "villa", rooms: { setup: 4, gym: 4, sleep: 4, studio: 4, lounge: 4 } };
  const pts = M.homePoints(villa);
  assert.equal(pts.mind, 3, "lounge 4 x 0.5 + villa comfort 1");
  assert.equal(pts.fitness, 3);
  assert.equal(pts.fatigue, 3);
  assert.equal(pts.training, 0.04, "the gaming setup: +4 % on training at most");
  assert.ok(pts.mind <= M.CAP.mind && pts.fitness <= M.CAP.fitness && pts.fatigue <= M.CAP.fatigue);
  const flat = M.homePoints({ id: "flat", rooms: { lounge: 2, sleep: 2, setup: 2 } });
  assert.equal(flat.mind, 1, "a small flat: about +1");

  // high mind, fit, fresh: no effect
  let lift = { mind: 0, fitness: 0, fatigue: 0 };
  assert.deepEqual(M.cushion(pts, { mind: 95, fitness: 100, fatigue: 5 }, lift, 7), {});
  assert.deepEqual(M.cushion(pts, { mind: 85, fitness: 90, fatigue: 20 }, lift, 7), {});

  // mind 80 after a dip: a small effect (a fifth of the points)
  lift = { mind: 0, fitness: 0, fatigue: 0 };
  const small = M.cushion(pts, { mind: 80, fitness: 100, fatigue: 0 }, lift, 7);
  assert.ok(small.mind > 0 && small.mind <= 0.6 + 1e-9, `mind 80: ${small.mind}`);

  // far down: the whole cushion, filled over a few days, and it never goes above the points
  lift = { mind: 0, fitness: 0, fatigue: 0 };
  const c = { mind: 40, fitness: 40, fatigue: 90 };
  let total = { mind: 0, fitness: 0, fatigue: 0 };
  for (let i = 0; i < 60; i++) {
    const ch = M.cushion(pts, c, lift, 1);
    for (const k of Object.keys(total)) total[k] += ch[k] || 0;
    assert.ok(lift.mind <= pts.mind + 1e-9 && lift.fitness <= pts.fitness + 1e-9 && lift.fatigue <= pts.fatigue + 1e-9, "the cushion stays under the cap");
  }
  assert.ok(lift.mind > 2.9, "fills up to the points while far down");
  // without anything pulling the value back (no wellbeing), what is still in never exceeds the cap
  const still = { mind: 40, fitness: 40, fatigue: 90 };
  lift = { mind: 0, fitness: 0, fatigue: 0 };
  for (let i = 0; i < 200; i++) {
    const ch = M.cushion(pts, still, lift, 1);
    still.mind += ch.mind || 0;
    still.fitness += ch.fitness || 0;
    still.fatigue += ch.fatigue || 0;
    // the rest of the world pulls back what the cushion lost by fading
    still.mind = 40 + lift.mind;
    still.fitness = 40 + lift.fitness;
    still.fatigue = 90 - lift.fatigue;
  }
  assert.ok(still.mind <= 40 + pts.mind + 1e-9 && still.fatigue >= 90 - pts.fatigue - 1e-9);

  // nothing without a home, and the strength setting scales it
  assert.deepEqual(M.homePoints(null), { mind: 0, fitness: 0, fatigue: 0, training: 0, studio: 0 });
  assert.equal(M.strengthOf("off"), 0);
  assert.equal(M.strengthOf("high"), 1.25);
  // one-time things follow the same rule
  assert.equal(M.gated("mind", 3, 95), 0);
  assert.equal(M.gated("mind", 3, 80), 0.6);
  assert.equal(M.gated("mind", 3, 50), 3);
});

test("lifestyle model: prices, markets, odds", () => {
  assert.equal(M.homePrice("flat", 1, 100), 45000);
  assert.equal(M.homePrice("villa", 10, 110), 7150000);
  assert.equal(M.rentOf("house", 1, 100), 900);
  assert.equal(M.leaveValue({ id: "flat", mode: "own", spent: 1000 }, 1, 100), Math.round(45000 * 0.97) + 400);
  assert.equal(M.leaveValue({ id: "flat", mode: "rent", spent: 1000 }, 1, 100), 400);
  assert.deepEqual(M.homeWeek({ id: "flat", mode: "rent", spent: 0 }, 1, 100, true), { rent: 230, upkeep: 0 });
  assert.deepEqual(M.homeWeek({ id: "flat", mode: "own", spent: 5000 }, 1, 100, true), { rent: 0, upkeep: 55 });
  assert.equal(M.roomCost("studio", 3, 1), 80000);
  assert.equal(M.roomCost("studio", 4, 1), null);

  // the same seed gives the same market
  const seq = (seed) => {
    let s = seed;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  };
  const a = { savings: 100, index: 100, startup: 100, estate: 100, home: 100 };
  const b = { ...a };
  for (let i = 0; i < 52; i++) {
    M.marketWeek(a, seq(i + 1), true);
    M.marketWeek(b, seq(i + 1), true);
  }
  assert.deepEqual(a, b);
  assert.ok(Math.abs(a.savings - 100 * Math.pow(1.0006, 52)) < 0.01, "savings grow steadily");
  assert.ok(a.startup >= M.PRODUCTS.startup.floor);

  assert.equal(M.gameChance(0), 0.5);
  assert.ok(M.gameChance(9) > 0.74 && M.gameChance(9) < 0.77);
  assert.ok(Math.abs(M.seriesChance(0.5, 5) - 0.5) < 1e-9);
  assert.ok(M.seriesChance(0.6, 7) > M.seriesChance(0.6, 3), "longer series favour the better team");
  const o = M.odds(80, 70, 3);
  assert.ok(o.home < 2 && o.away > 2);
  assert.ok(1 / o.home + 1 / o.away > 1.05, "the bookmaker keeps a margin");
  assert.equal(M.betLimit(5600, "25", 1), 1400);
  assert.equal(M.betLimit(0, "25", 1), 500, "at least $500");
  assert.deepEqual(M.stakeOptions(1200, 1400, 1), [100, 250, 500, 1000]);
  let s = 0;
  const moods = [];
  for (let i = 0; i < 5; i++) {
    const m = M.betMood(s, false, -100, 100, 1);
    s = m.streak;
    moods.push(m.mind);
  }
  assert.deepEqual(moods, [0, 0, -1, 0, -1.5], "losing streaks touch the head a little");
  assert.equal(M.betMood(s, true, 6000, 1000, 1).mind, 1.5);
  assert.equal(M.weekOf("2026-01-17"), "2026-01-12");
  assert.equal(M.nextMonth("2026-12-11"), "2027-01-01");
});

// ------------------------------------------------------------------ in a kernel with a stand-in game

function fakeGame(state) {
  const sandbox = vm.createContext({});
  vm.runInContext(
    `
    var state = null;
    function isPlayerCareer(s) { return s.mode === "player"; }
    function realMoney(s) { return s.economy === "real"; }
    function pushInbox(s, m) { s.inbox.push({ id: s.nextId++, ...m }); }
    function pushNews(s, rand, n) { s.news.unshift({ id: s.nextId++, date: s.currentDate, ...n }); }
    function fmtMoney(n) { return "$" + n; }
    function nameSeed(k) { var h = 7; for (var i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) % 2147483647; return h || 1; }
    function makeRand(seed) { var s = seed; return function () { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
    function monthlySalary(s) { var u = s.players.find(function (p) { return p.id === s.userPlayerId; }); return Math.round(u.wage * 52 / 12 / 100) * 100; }
    function autoLineup(s, t) { return t.playerIds.slice(0, 3); }
    function teamStrength(s, ids) { var sum = 0; ids.forEach(function (id) { sum += s.players.find(function (p) { return p.id === id; }).rating; }); return sum / ids.length; }
    function bumpFollowers(s, p, units, rand) { var add = Math.round(units * 20); p.followers += add; return add; }
    function nudgeRating(p, d) { p.gained = (p.gained || 0) + d; }
    function grantXp(s, xp) { s.xp = (s.xp || 0) + xp; }
    function payday(s) { s.wallet.balance += 5600; s.wallet.balance -= 560; return 5600; }
    function buyDrill(s, id) { if (s.wallet.balance < 900) return { ok: false }; s.wallet.balance -= 900; return { ok: true, id: id }; }
    function applyDrillSession(s) { grantXp(s, 100); return { ok: true }; }
  `,
    sandbox
  );
  const run = (code, v) => {
    sandbox.__v = v;
    return vm.runInContext(code, sandbox);
  };
  run("state = JSON.parse(__v)", JSON.stringify(state));
  return { run, state: () => sandbox.state };
}

function boot(game) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-lifestyle-"));
  const builtin = path.join(base, "builtin");
  fs.mkdirSync(path.join(builtin, "lifestyle"), { recursive: true });
  for (const f of fs.readdirSync(PLUGIN_DIR)) fs.copyFileSync(path.join(PLUGIN_DIR, f), path.join(builtin, "lifestyle", f));
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.run, league: game.run }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  const p = kernel.plugins.get("lifestyle");
  assert.equal(p.status, "active", p.problems.join("; "));
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  return { kernel, pushed };
}

/** the user (1) at club 10 with two mates; clubs 20 and 30 with three players each */
function playerCareer(balance = 100000) {
  const p = (id, teamId, rating, extra) => ({ id, name: "P" + id, teamId, rating, morale: 60, followers: 1000, ...extra });
  return {
    mode: "player",
    economy: "real",
    season: 1,
    startDate: "2025-10-01",
    currentDate: "2026-01-14",
    nextId: 100,
    userTeamId: 10,
    userPlayerId: 1,
    wallet: { balance },
    inbox: [],
    news: [],
    events: [{ id: 1001, name: "Winter Open" }],
    teams: [
      { id: 10, name: "Mine", abbrev: "MIN", playerIds: [1, 2, 3] },
      { id: 20, name: "Strong", abbrev: "STR", playerIds: [21, 22, 23] },
      { id: 30, name: "Weak", abbrev: "WEA", playerIds: [31, 32, 33] },
    ],
    players: [
      p(1, 10, 75, { isUser: true, wage: 1300 }),
      p(2, 10, 74),
      p(3, 10, 73),
      p(21, 20, 85),
      p(22, 20, 84),
      p(23, 20, 83),
      p(31, 30, 70),
      p(32, 30, 69),
      p(33, 30, 68),
    ],
    fixtures: [
      { id: 1, eventId: 1001, date: "2026-01-15", played: false, homeId: 20, awayId: 30, bestOf: 3, games: [], homeWins: 0, awayWins: 0 },
      { id: 2, eventId: 1001, date: "2026-01-15", played: false, homeId: 10, awayId: 30, bestOf: 3, games: [], homeWins: 0, awayWins: 0 },
      { id: 3, eventId: 1001, date: "2026-01-16", played: false, homeId: 30, awayId: 20, bestOf: 5, games: [], homeWins: 0, awayWins: 0 },
    ],
  };
}

const data = (game) => game.state().rlcCore.plugins.lifestyle.data;
const cond = (game, id = 1) => {
  const w = game.state().rlcCore && game.state().rlcCore.world;
  return { fitness: 100, mind: 70, fatigue: 0, ...(w && w.condition[id]) };
};
const advance = (kernel, game, date) => {
  game.run("state.currentDate = __v", date);
  kernel.events.emit("game:day-advanced", { state: game.state() });
};

test("lifestyle: homes are bought, rented and sold through the wallet; rooms have levels; costs come weekly", async () => {
  const game = fakeGame(playerCareer(60000));
  const { kernel } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const s = game.state();
  let v = await kernel.invoke("lifestyle", "view", {});
  assert.deepEqual(v.homes.map((h) => [h.id, h.price, h.canBuy, h.canRent]), [["flat", 45000, true, true], ["house", 180000, false, true], ["villa", 650000, false, true]]);

  let r = await kernel.invoke("lifestyle", "home.take", { id: "house", mode: "own" });
  assert.deepEqual([r.ok, r.error], [false, "money"]);
  assert.equal(s.wallet.balance, 60000, "nothing paid");
  r = await kernel.invoke("lifestyle", "home.take", { id: "flat", mode: "own" });
  assert.equal(r.ok, true);
  assert.equal(s.wallet.balance, 15000);
  assert.equal(kernel.career.memory({ type: "money:house" }).length, 1);

  r = await kernel.invoke("lifestyle", "room.up", { room: "gym" });
  assert.equal(r.error, "room", "a flat has no gym");
  r = await kernel.invoke("lifestyle", "room.up", { room: "lounge" });
  assert.deepEqual([r.ok, r.level, r.cost], [true, 1, 1000]);
  await kernel.invoke("lifestyle", "room.up", { room: "lounge" });
  r = await kernel.invoke("lifestyle", "room.up", { room: "lounge" });
  assert.equal(r.error, "max", "a flat goes to level 2");
  assert.equal(s.wallet.balance, 10000);

  // a week: upkeep of the flat and the rooms
  const before = s.wallet.balance;
  advance(kernel, game, "2026-01-19");
  const w = M.homeWeek(data(game).home, 1, data(game).mkt.home === 100 ? 100 : data(game).mkt.home, true);
  assert.ok(w.upkeep > 0);
  assert.ok(data(game).log.some((e) => e.k === "upkeep"), "the upkeep is in the plugin's book");
  assert.ok(s.wallet.balance < before);

  // move: the flat is sold (fee off) and the rooms go for 40 %
  game.run("state.wallet.balance += 200000");
  const bal = s.wallet.balance;
  const back = M.leaveValue(data(game).home, 1, data(game).mkt.home);
  r = await kernel.invoke("lifestyle", "home.take", { id: "house", mode: "rent" });
  assert.equal(r.ok, true);
  assert.equal(r.back, back);
  assert.equal(s.wallet.balance, bal + back - M.rentOf("house", 1, data(game).mkt.home));
  assert.deepEqual(data(game).home.rooms, {});
  // renting it, then buying the same house: the rooms stay
  await kernel.invoke("lifestyle", "room.up", { room: "studio" });
  game.run("state.wallet.balance += 200000");
  r = await kernel.invoke("lifestyle", "home.take", { id: "house", mode: "own" });
  assert.equal(r.ok, true);
  assert.equal(data(game).home.rooms.studio, 1);
  r = await kernel.invoke("lifestyle", "home.leave", {});
  assert.equal(r.ok, true);
  assert.equal(data(game).home, null);
  kernel.stop();
});

test("lifestyle: the home cushions the condition only below the good level, through ctx.career.nudge", async () => {
  const game = fakeGame(playerCareer(2000000));
  const { kernel } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const s = game.state();
  await kernel.invoke("lifestyle", "home.take", { id: "villa", mode: "own" });
  for (const room of ["lounge", "gym", "sleep"]) for (let i = 0; i < 4; i++) await kernel.invoke("lifestyle", "room.up", { room });
  const user = s.players[0];
  kernel.career.nudge(user, { mind: 25, fitness: 0, fatigue: 0 }, "test"); // mind 95, fitness 100, fatigue 0
  advance(kernel, game, "2026-01-15");
  assert.deepEqual(cond(game), { fitness: 100, mind: 95, fatigue: 0 }, "nothing while everything is fine");

  kernel.career.nudge(user, { mind: -15 }, "test"); // mind 80
  advance(kernel, game, "2026-01-16");
  const m80 = cond(game).mind - 80;
  assert.ok(m80 > 0 && m80 <= 0.6 + 1e-9, `mind 80: a small effect (${m80})`);

  kernel.career.nudge(user, { mind: -40, fatigue: 80, fitness: -50 }, "test"); // far down
  const low = cond(game);
  advance(kernel, game, "2026-01-26");
  const after = cond(game);
  assert.ok(after.mind - low.mind <= M.CAP.mind + 1e-9, "the cap holds");
  assert.ok(after.mind > low.mind && after.fitness > low.fitness && after.fatigue < low.fatigue);
  assert.ok(low.fatigue - after.fatigue <= M.CAP.fatigue + 1e-9);
  const lift = data(game).lift;
  assert.ok(lift.mind <= 3 + 1e-9 && lift.fitness <= 3 + 1e-9 && lift.fatigue <= 3 + 1e-9);

  // the rating is never touched; the strength setting switches the cushion off
  assert.deepEqual(kernel.career.explainRating(user), []);
  kernel.settings.set("lifestyle", "strength", "off", s);
  const off = cond(game);
  advance(kernel, game, "2026-01-30");
  assert.deepEqual(cond(game), off, "off: nothing");
  kernel.stop();
});

test("lifestyle: the gaming setup adds a tiny share to the user's drill XP; the studio grows followers", async () => {
  const game = fakeGame(playerCareer(300000));
  const { kernel } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const s = game.state();
  await kernel.invoke("lifestyle", "home.take", { id: "house", mode: "own" });
  for (let i = 0; i < 3; i++) await kernel.invoke("lifestyle", "room.up", { room: "setup" });
  await kernel.invoke("lifestyle", "room.up", { room: "studio" });
  game.run("applyDrillSession(state)");
  assert.equal(game.run("state.xp"), 103, "+3 % with a setup at level 3");
  const f = s.players[0].followers;
  advance(kernel, game, "2026-01-19");
  assert.equal(s.players[0].followers, f + Math.round(0.6 * 20), "the game's own follower growth, once a week");
  kernel.stop();
});

test("lifestyle: investments move week by week, the same way for the same career; flats pay rent", async () => {
  const run = async () => {
    const game = fakeGame(playerCareer(200000));
    const { kernel } = boot(game);
    kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
    let r = await kernel.invoke("lifestyle", "invest.buy", { key: "index", amount: 10000 });
    assert.equal(r.ok, true);
    r = await kernel.invoke("lifestyle", "invest.buy", { key: "startup", amount: 500 });
    assert.equal(r.error, "min");
    r = await kernel.invoke("lifestyle", "invest.buy", { key: "estate" });
    assert.equal(r.ok, true);
    assert.equal(r.amount, Math.round(60000 * 1.03));
    for (let i = 1; i <= 10; i++) advance(kernel, game, M.addDays("2026-01-14", i * 7));
    const d = data(game);
    assert.equal(d.hist.index.length, 11);
    assert.ok(d.log.filter((e) => e.k === "estate").length === 10, "ten weeks of rent");
    const v = await kernel.invoke("lifestyle", "view", {});
    const idx = v.products.find((p) => p.key === "index");
    assert.equal(idx.held.value, Math.round(d.pos.index.units * d.mkt.index));
    assert.equal(v.worth.total, v.worth.cash + v.worth.home + v.worth.invest + v.worth.lux);
    r = await kernel.invoke("lifestyle", "invest.sell", { key: "index", share: 1 });
    assert.equal(r.ok, true);
    assert.equal(data(game).pos.index, undefined);
    r = await kernel.invoke("lifestyle", "invest.sell", { key: "estate" });
    assert.equal(r.ok, true);
    const out = { mkt: { ...d.mkt }, balance: game.state().wallet.balance };
    kernel.stop();
    return out;
  };
  const a = await run();
  const b = await run();
  assert.deepEqual(a, b, "reproducible");
});

test("lifestyle: bets on other clubs, paid out once; the own club is refused; limits and pause", async () => {
  const game = fakeGame(playerCareer(20000));
  const { kernel, pushed } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const s = game.state();
  let v = await kernel.invoke("lifestyle", "view", {});
  assert.equal(v.bets.limit, 1400, "25 % of a $5'600 month");
  const fx = v.bets.fixtures.find((f) => f.id === 1);
  assert.ok(fx.odds.home < fx.odds.away, "the stronger club is the favourite");
  const own = v.bets.fixtures.find((f) => f.id === 2);
  assert.equal(own.own, true);
  assert.equal(own.odds, null, "no odds on the own club");

  let r = await kernel.invoke("lifestyle", "bet", { fixture: 2, pick: "home", stake: 100 });
  assert.deepEqual([r.ok, r.error], [false, "own-team"]);
  r = await kernel.invoke("lifestyle", "bet", { fixture: 1, pick: "away", stake: 2500 });
  assert.equal(r.error, "limit");
  r = await kernel.invoke("lifestyle", "bet", { fixture: 1, pick: "away", stake: 1000 });
  assert.equal(r.ok, true);
  assert.equal(s.wallet.balance, 19000);
  r = await kernel.invoke("lifestyle", "bet", { fixture: 1, pick: "home", stake: 100 });
  assert.equal(r.error, "twice");
  r = await kernel.invoke("lifestyle", "bet", { fixture: 3, pick: "home", stake: 500 });
  assert.equal(r.error, "limit", "1000 of 1400 used");
  r = await kernel.invoke("lifestyle", "bet", { fixture: 3, pick: "home", stake: 250 });
  assert.equal(r.ok, true);

  // the underdog wins: paid once, however often the day is looked at
  const odds = data(game).bets.find((b) => b.fx === 1).odds;
  game.run("var f = state.fixtures[0]; f.played = true; f.homeWins = 1; f.awayWins = 2; f.games = [{}, {}, {}];");
  kernel.events.emit("game:match-finished", { state: s, ok: true });
  kernel.events.emit("game:match-finished", { state: s, ok: true });
  advance(kernel, game, "2026-01-15");
  assert.equal(s.wallet.balance, 18750 + Math.round(1000 * odds));
  assert.equal(data(game).bets.find((b) => b.fx === 1).status, "won");
  assert.equal(data(game).log.filter((e) => e.k === "bet-win").length, 1);
  if (1000 * odds - 1000 >= 5000) assert.ok(pushed.some((m) => m.name === "lifestyle:alert" && m.data.kind === "bigwin"));

  // a pause blocks new bets
  r = await kernel.invoke("lifestyle", "bet.pause", { days: 7 });
  assert.equal(r.until, "2026-01-22");
  game.run("state.fixtures.push({ id: 4, date: '2026-01-17', played: false, homeId: 20, awayId: 30, bestOf: 3, games: [] })");
  r = await kernel.invoke("lifestyle", "bet", { fixture: 4, pick: "home", stake: 100 });
  assert.equal(r.error, "paused");
  // switched off: no new bets
  kernel.settings.set("lifestyle", "betting", false, s);
  r = await kernel.invoke("lifestyle", "bet", { fixture: 4, pick: "home", stake: 100 });
  assert.equal(r.error, "off");
  kernel.stop();
});

test("lifestyle: losing bets in a row touch the head; a vanished series is refunded", async () => {
  const game = fakeGame(playerCareer(100000));
  const { kernel } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const s = game.state();
  game.run("state.players[0].wage = 100000");
  for (let i = 0; i < 3; i++) {
    game.run(`state.fixtures.push({ id: ${10 + i}, date: '2026-01-15', played: false, homeId: 20, awayId: 30, bestOf: 3, games: [] })`);
    const r = await kernel.invoke("lifestyle", "bet", { fixture: 10 + i, pick: "away", stake: 100 });
    assert.equal(r.ok, true, r.error);
  }
  game.run("state.fixtures.filter(function (f) { return f.id >= 10; }).forEach(function (f) { f.played = true; f.homeWins = 2; f.awayWins = 0; })");
  const before = cond(game).mind;
  advance(kernel, game, "2026-01-15");
  assert.equal(cond(game).mind, before - 1, "three losses in a row: head -1");
  assert.equal(data(game).streak, -3);

  const r = await kernel.invoke("lifestyle", "bet", { fixture: 3, pick: "home", stake: 100 });
  assert.equal(r.ok, true);
  const bal = s.wallet.balance;
  game.run("state.fixtures = state.fixtures.filter(function (f) { return f.id !== 3; })");
  advance(kernel, game, "2026-01-17");
  assert.equal(s.wallet.balance, bal, "not yet: it may still come");
  advance(kernel, game, "2026-01-20");
  assert.equal(s.wallet.balance, bal + 100, "refunded");
  assert.equal(data(game).bets.find((b) => b.fx === 3).status, "void");
  kernel.stop();
});

test("lifestyle: luxury pays once, trips need free days, donations reach the fans", async () => {
  const game = fakeGame(playerCareer(500000));
  const { kernel } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const s = game.state();
  const user = s.players[0];
  kernel.career.nudge(user, { mind: -20 }, "test"); // mind 50
  let r = await kernel.invoke("lifestyle", "lux.buy", { kind: "car", id: "coupe" });
  assert.equal(r.ok, true);
  assert.equal(cond(game).mind, 52, "a first car: +2 while down");
  assert.equal(kernel.career.relation("fans", 1).score, 2);
  r = await kernel.invoke("lifestyle", "lux.buy", { kind: "car", id: "compact" });
  assert.equal(r.back, Math.round(85000 * 0.6), "the old car is sold");
  r = await kernel.invoke("lifestyle", "lux.buy", { kind: "car", id: "coupe" });
  assert.equal(cond(game).mind, 53, "the compact gave +1; buying the coupe again gives nothing");

  r = await kernel.invoke("lifestyle", "trip", { id: "beach" });
  assert.equal(r.error, "match", "the club plays in the next days");
  r = await kernel.invoke("lifestyle", "trip", { id: "mountains" });
  assert.equal(r.error, "match");
  game.run("state.fixtures = state.fixtures.filter(function (f) { return f.homeId !== 10 && f.awayId !== 10; })");
  const c = cond(game);
  r = await kernel.invoke("lifestyle", "trip", { id: "beach" });
  assert.equal(r.ok, true);
  assert.equal(cond(game).fatigue, Math.max(0, c.fatigue - 10));
  r = await kernel.invoke("lifestyle", "trip", { id: "beach" });
  assert.equal(r.error, "cooldown");

  r = await kernel.invoke("lifestyle", "donate", { index: 2 });
  assert.equal(r.effect, true);
  assert.ok(s.news.some((n) => /25000/.test(n.headline)), "a big donation is in the news");
  r = await kernel.invoke("lifestyle", "donate", { index: 0 });
  assert.equal(r.effect, false, "effects once in 30 days");
  assert.equal(kernel.career.relation("fans", 1).score, 2 + 1 + 4, "coupe, compact, the first donation");
  assert.equal(kernel.career.memory({ type: "money:charity" }).length, 2);
  kernel.stop();
});

test("lifestyle: unpaid home costs warn, after four weeks the home is gone", async () => {
  const game = fakeGame(playerCareer(500));
  const { kernel, pushed } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const s = game.state();
  let r = await kernel.invoke("lifestyle", "home.take", { id: "flat", mode: "rent" });
  assert.equal(r.error, "money", "renting needs four weeks of rent");
  game.run("state.wallet.balance = 920");
  r = await kernel.invoke("lifestyle", "home.take", { id: "flat", mode: "rent" });
  assert.equal(r.ok, true);
  game.run("state.wallet.balance = 0");
  advance(kernel, game, "2026-01-19");
  assert.equal(data(game).home.missed, 1);
  assert.equal(s.inbox.length, 1);
  for (const d of ["2026-01-26", "2026-02-02", "2026-02-09"]) advance(kernel, game, d);
  assert.equal(data(game).home, null);
  assert.equal(kernel.career.memory({ type: "money:house-lost" }).length, 1);
  assert.ok(pushed.some((m) => m.data && m.data.kind === "homeLost"));
  kernel.stop();
});

test("lifestyle: a manager career is left alone", async () => {
  const state = playerCareer();
  state.mode = "manager";
  state.userPlayerId = null;
  const game = fakeGame(state);
  const { kernel } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "manager" });
  advance(kernel, game, "2026-01-30");
  assert.equal((game.state().rlcCore || { plugins: {} }).plugins.lifestyle, undefined);
  await assert.rejects(() => kernel.invoke("lifestyle", "view", {}));
  kernel.stop();
});

test("lifestyle: the real player save (copy)", { skip: fs.existsSync(SAVE) ? false : "player save not found" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-lifestyle-save-"));
  fs.copyFileSync(SAVE, path.join(dir, "save.json"));
  const state = JSON.parse(fs.readFileSync(path.join(dir, "save.json"), "utf8")).state;
  delete state.rlcCore;
  const game = fakeGame(state);
  const { kernel } = boot(game);
  const s = game.state();
  kernel.events.emit("game:career-loaded", { state: s, type: "player" });
  const start = s.wallet.balance;
  let v = await kernel.invoke("lifestyle", "view", {});
  assert.equal(v.scale, s.economy === "real" ? 1 : 10);
  assert.equal(v.worth.cash, start);
  // the real save moves on: between two events there is nothing to bet on, then this part is left out
  const soon = new Date(Date.parse(s.currentDate + "T00:00:00Z") + 14 * 86400000).toISOString().slice(0, 10);
  const between = !(s.fixtures || []).some((f) => f && !f.played && f.date >= s.currentDate && f.date <= soon);
  if (!between) assert.ok(v.bets.fixtures.length > 0, "open series to bet on");
  assert.ok(v.bets.fixtures.filter((f) => f.own).every((f) => f.odds === null));
  const other = v.bets.fixtures.find((f) => !f.own);
  if (other && v.bets.stakes.length) {
    const r = await kernel.invoke("lifestyle", "bet", { fixture: other.id, pick: "home", stake: v.bets.stakes[0] });
    assert.equal(r.ok, true, r.error);
  }
  for (let i = 1; i <= 8; i++) advance(kernel, game, M.addDays(state.currentDate, i * 7));
  v = await kernel.invoke("lifestyle", "view", {});
  assert.equal(v.net.length >= 8, true);
  assert.ok(JSON.stringify(data(game)).length < 12000, "the store stays small");
  kernel.stop();
});

test("lifestyle: the Overview's transactions are the whole wallet, other plugins' money included", async () => {
  const game = fakeGame(playerCareer(60000));
  const { kernel } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  const staff = kernel.career.forPlugin("player-staff", () => true);
  game.run("state.currentDate = '2026-01-13'");
  staff.money(-300, "Staff: Finn Kovac");
  game.run("state.currentDate = '2026-01-14'");
  await kernel.invoke("lifestyle", "home.take", { id: "flat", mode: "own" });
  kernel.career.forPlugin("creator-hub", () => true).money(250, "YouTube");
  const v = await kernel.invoke("lifestyle", "view", {});
  const own = v.log.filter((e) => e.k !== "ext");
  const ext = v.log.filter((e) => e.k === "ext");
  assert.equal(own.length, 1, "the home, once (not again from the core's book)");
  assert.deepEqual(ext.map((e) => [e.a, e.x.t, e.x.by]), [[250, "YouTube", "creator-hub"], [-300, "Staff: Finn Kovac", "player-staff"]]);
  assert.equal(v.log[v.log.length - 1].x.t, "Staff: Finn Kovac", "older days last");
  kernel.stop();
});

test("lifestyle: what the game itself pays or takes stands in the transactions too (wage, drills)", async () => {
  const game = fakeGame(playerCareer(1000));
  const { kernel } = boot(game);
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  assert.equal(game.run("payday(state)"), 5600, "the game's own answer stays");
  assert.deepEqual({ ...game.run("buyDrill(state, 'rings')") }, { ok: true, id: "rings" });
  game.run("state.wallet.balance = 100");
  assert.equal(game.run("buyDrill(state, 'saving')").ok, false);
  const v = await kernel.invoke("lifestyle", "view", {});
  assert.deepEqual(v.log.map((e) => [e.k, e.a]), [["drill", -900], ["salary", 5040]], "net of the agent's share; nothing for a purchase that failed");
  game.run("state.mode = 'manager'");
  game.run("payday(state)");
  assert.equal(data(game).log.length, 2, "a manager career is left alone");
  kernel.stop();
});
