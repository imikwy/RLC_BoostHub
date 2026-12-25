"use strict";

/**
 * Two hubs on one PC for Road to Pro together: the host has the made-up career of road-lab.js with the real ranked,
 * road-to-pro and co-op plugins, the friend has the real co-op plugin and no career. They talk over a relay on
 * 127.0.0.1. Rocket League is a stand-in (RL below): it hosts, joins and ends a match as our BakkesMod plugin reports
 * it, and the game's own result path (tryApplyResultFile and the next game of a series) is a small copy of the real one.
 *
 * Used by test/road-to-pro-duo.test.js and scripts/road-duo-preview.js.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { Kernel } = require("../../core/kernel/kernel");
const { Logger } = require("../../core/kernel/logger");
const { GameAdapter } = require("../../core/game/adapter");
const Lab = require("./road-lab");
const { fakeRelay } = require("./coop-relay");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what = "", ms = 12000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out: " + what);
    await wait(20);
  }
}

/** our BakkesMod plugin and Rocket League of one PC; `world` holds the lobbies both can see */
class RL {
  constructor(name, world) {
    this.name = name;
    this.world = world;
    this.sent = [];
    this.open = true;
    this.coop = null;
    this.kernel = null;
  }
  status() {
    return { alive: this.open, where: this.coop ? "online" : "menu", over: false, coop: this.coop };
  }
  send(cmd, b) {
    this.sent.push({ cmd, ...b });
    if (cmd !== "coop") return true;
    if (b.action === "host") {
      this.coop = { role: "host", match: b.match, phase: "listening", humans: 1, bots: 0, botsReady: 0, me: this.name };
      this.world.set(b.match, this);
    } else if (b.action === "join") {
      const host = this.world.get(b.match);
      if (host?.coop) host.coop.humans++;
      this.coop = { role: "join", match: b.match, phase: "joined", me: this.name };
    } else if (b.action === "start" && this.coop) this.coop.phase = "playing";
    else if (b.action === "stop") this.coop = null;
    return true;
  }
  /** the match on this PC ends: score [ours, theirs], a line per human by name ({ goals, ... }) */
  finish(score, humans = {}) {
    const c = this.coop, line = (name, team, bot) => ({ name, team, bot, goals: 0, assists: 0, saves: 0, shots: 0, score: 100, ...(humans[name] || {}) });
    const players = [line(this.name, 0, false), ...Object.keys(humans).filter((n) => n !== this.name).map((n) => line(n, 0, false)), ...(this.cars || []).map((x) => line(x.name, x.team, true))];
    this.kernel.events.emit("bm:coop-result", { match: c.match, blue: score[0], orange: score[1], overtime: false, players });
  }
}

/** the parts of the game a match together goes through */
const GAME = `
  var MATCH_SAFE = new Set(), handed = null, paused = [], ownStarts = 0;
  function userSideId(s, fx) { return fx.homeId === s.userTeamId ? fx.homeId : fx.awayId === s.userTeamId ? fx.awayId : null; }
  function sideLineup(s, fx) { return (fx.lineups || {})[s.userTeamId] || []; }
  function lineupFor(s, t, fx) { return (fx.lineups || {})[t.id] || t.playerIds.slice(0, 3); }
  function fixtureById(s, id) { return s.fixtures.find(function (f) { return f.id === id; }) || null; }
  var engine = {
    userSideId: function (a, b) { return userSideId(a, b); }, sideLineup: function (a, b) { return sideLineup(a, b); }, lineupFor: function (a, b, c) { return lineupFor(a, b, c); },
    teamById: function (a, b) { return teamById(a, b); }, playerById: function (a, b) { return playerById(a, b); }, fixtureById: function (a, b) { return fixtureById(a, b); },
    difficultyOf: function () { return { id: "pro" }; }, botSystemOf: function () { return { id: "players" }; }, effRating: function (p) { return effRating(p); }
  };
  function arenaFor() { return { upk: "Stadium_P" }; }
  function botTomlFor(p, points) { return p.name + ":" + Math.round(points); }
  function botCarFor(p, team, points) { return { team: team, name: p.name, pid: p.id, toml: botTomlFor(p, points) }; }
  function sendStatus() {}
  function playMatchRlbot() { ownStarts++; return new Promise(function () {}); }
  function playMatch(id) { state.pendingMatch = id; return playMatchRlbot(id, fixtureById(state, id)); }
  function readMatchResult() { return handed; }
  function pauseUnfinishedMatch(msg) { paused.push(msg); state.pendingMatch = null; }
  function startNextSeriesGame(fx) { ownStarts++; }
  function withIntlStats(s, fx, lineups, f) { return f(); }
  function applySeriesResult() {} function adjustUserStrength() {} function socialAfterMatch() {} function openUserPostPrompt() {} function nextUserSeries() { return null; }
  function applyUserResult(s, fx, res) {
    fx.games.push({ homeGoals: res.teamGoals, awayGoals: res.oppGoals });
    if (res.teamGoals > res.oppGoals) fx.homeWins++; else fx.awayWins++;
    var need = Math.ceil((fx.bestOf || 1) / 2);
    if (fx.homeWins >= need || fx.awayWins >= need) { fx.played = true; s.pendingMatch = null; }
    return { ok: true };
  }
  function tryApplyResultFile() {
    var file = readMatchResult(); if (!file) return false;
    var fx = fixtureById(state, Number(file.matchId)); if (!fx) return false;
    applyUserResult(state, fx, file);
    if (!fx.played) Promise.resolve().then(function () { return startNextSeriesGame(fx); });
    return true;
  }
`;

const BM = (key) => `"use strict";
module.exports = (ctx) => {
  const rl = globalThis.__roadDuo.get(${JSON.stringify(key)});
  ctx.services.provide("bm-plugin", { status: () => rl.status(), send: (cmd, body) => rl.send(cmd, body), gameMenuOn: () => true, sendBoard: (id) => rl.sent.push({ cmd: "board", id }) });
};`;
/** the co-op plugin's game.js with this PC's stand-in: ready at once, the bots are there when asked for */
const GAME_JS = (key) => `"use strict";
const rl = globalThis.__roadDuo.get(${JSON.stringify(key)});
module.exports = { makeGame: () => ({
  prepare: async () => (rl.open = true, { ok: true }),
  spawnBots: async (cars) => { rl.cars = cars; if (rl.coop) rl.coop.bots = rl.coop.botsReady = cars.length; return { ok: true }; },
  reports: (cars) => cars.length, // our bots, they all say when they have loaded
  pluginStatus: () => rl.status(), running: async () => rl.open,
}) };`;

function plugins(dir, key, ids) {
  for (const id of ids) fs.cpSync(path.join(Lab.PLUGINS, id), path.join(dir, id), { recursive: true });
  fs.mkdirSync(path.join(dir, "training"), { recursive: true });
  fs.copyFileSync(path.join(Lab.PLUGINS, "training", "model.js"), path.join(dir, "training", "model.js"));
  fs.writeFileSync(path.join(dir, "coop", "game.js"), GAME_JS(key));
  // the game's own packets have no game here: the tunnel's ports stay closed (the hubs' messages are the real thing)
  fs.renameSync(path.join(dir, "coop", "link.js"), path.join(dir, "coop", "link-real.js"));
  fs.writeFileSync(path.join(dir, "coop", "link.js"), `const r = require("./link-real");\nmodule.exports = { ...r, Link: class extends r.Link { async openJoin() { return true; } openHost() {} } };\n`);
  fs.mkdirSync(path.join(dir, "bm-fake"), { recursive: true });
  fs.writeFileSync(path.join(dir, "bm-fake", "main.js"), BM(key));
  fs.writeFileSync(path.join(dir, "bm-fake", "plugin.json"), JSON.stringify({ id: "bm-fake", name: "Rocket League stand-in", version: "1.0.0", main: "main.js", provides: ["bm-plugin"], defaultEnabled: true }));
}
function net(kernel, relay) {
  for (const [k, v] of Object.entries({ relays: relay.url, stun: false, upnp: false, localhost: true, port: 0 })) kernel.settings.set("coop", k, v);
}
function boot(game, key, ids, base, log) {
  const builtin = path.join(base, "builtin");
  fs.rmSync(builtin, { recursive: true, force: true });
  plugins(builtin, key, ids);
  const logger = new Logger({ console: false, ...(log ? { file: path.join(base, "core.log"), level: "debug" } : {}) });
  const kernel = new Kernel({ coreVersion: "0.3.0", gameVersion: "0.2.0-beta.68", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.run, league: game.run }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  for (const id of [...ids, "bm-fake"]) {
    const p = kernel.plugins.get(id);
    if (!p || p.status !== "active") throw new Error(`${id}: ${p ? p.problems.join("; ") : "missing"}`);
  }
  kernel.pushed = [];
  kernel.events.on("ui:push", (m) => kernel.pushed.push(m));
  return kernel;
}

/**
 * Both hubs up, paired, and (unless opts.pair is false) the friend in the host's career party and team.
 * Returns { host, friend, rl: { host, friend }, scene, act, coop, view, road, play, stop, ... }.
 */
async function start(opts = {}) {
  globalThis.__roadDuo ||= new Map();
  const tag = Math.random().toString(36).slice(2), world = new Map();
  const rl = { host: new RL("nova_rl", world), friend: new RL("zen_rl", world) };
  globalThis.__roadDuo.set(tag + "h", rl.host).set(tag + "f", rl.friend);
  const root = opts.base || fs.mkdtempSync(path.join(os.tmpdir(), "rlc-roadduo-"));
  const relay = await fakeRelay();
  const game = Lab.fakeGame(opts.state || Lab.makeState(opts));
  game.run(GAME);
  // opts.own: the friend has a Road career of their own open while they play along ("closed": the plugins, no career)
  const own = opts.own && opts.own !== "closed" ? Lab.makeState({}) : null;
  if (own) own.players.find((p) => p.id === own.userPlayerId).name = opts.friendName || "zen";
  const friendGame = Lab.fakeGame(own);
  if (own) friendGame.run(GAME);
  const host = (rl.host.kernel = boot(game, tag + "h", ["ranked", "road-to-pro", "coop", ...(opts.plugins || [])], path.join(root, "host"), opts.log));
  const friend = (rl.friend.kernel = boot(friendGame, tag + "f", opts.own ? ["ranked", "road-to-pro", "coop"] : ["coop"], path.join(root, "friend"), opts.log));
  host.settings.set("ranked", "worldSize", "small");
  if (own) friend.settings.set("ranked", "worldSize", "small");
  net(host, relay);
  net(friend, relay);
  const plain = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));
  const inv = (k, id) => (action, q) => k.invoke(id, action, q).then(plain);
  const duo = {
    host, friend, rl, relay, game, root,
    act: inv(host, "road-to-pro"), hostCoop: inv(host, "coop"), coop: inv(friend, "coop"), ranked: inv(host, "ranked"),
    state: () => game.state(),
    data: () => game.state().rlcCore.plugins["road-to-pro"].data || game.state().rlcCore.plugins["road-to-pro"],
    scene: () => duo.data().scene,
    /** the friend's own career (opts.own) */
    ownScene: () => {
      const box = friendGame.state().rlcCore.plugins["road-to-pro"];
      return (box.data || box).scene;
    },
    zen: () => game.state().players.find((p) => p.rlcCoop),
    /** the road as the friend's hub has it now */
    road: async () => (await duo.coop("view")).mates[0]?.road || null,
    mate: async () => (await duo.coop("view")).mates[0],
    pushes: (k, name) => k.pushed.filter((m) => String(m.name).split(":").pop() === name).map((m) => m.data),
    advance(n = 1) {
      const { addDays } = require("../../core/plugins/road-to-pro/logic");
      for (let i = 0; i < n; i++) {
        const s = game.state();
        s.currentDate = addDays(s.currentDate, 1);
        Lab.playSeason(s);
        host.events.emit("game:day-advanced", { state: s });
      }
    },
    /** the running series: every score is one game ([ours, theirs]); lines by the players' names in Rocket League */
    async games(scores, lines = {}) {
      for (const [i, score] of scores.entries()) {
        await until(() => rl.host.coop?.phase === "playing" && host.services.get("coop").running()?.stage === "playing", "game " + (i + 1) + " on");
        rl.host.cars ||= [];
        rl.host.finish(score, { nova_rl: { goals: 1, score: 300 }, zen_rl: { goals: 1, assists: 1, score: 350 }, ...lines });
        await wait(30);
      }
    },
    async stop() {
      host.stop();
      friend.stop();
      await wait(350);
      await relay.close();
      globalThis.__roadDuo.delete(tag + "h");
      globalThis.__roadDuo.delete(tag + "f");
      if (!opts.base) fs.rmSync(root, { recursive: true, force: true });
    },
    until, wait,
  };
  try {
    if (own) {
      const mine = friend.services.get("road-to-pro").startNew(friendGame.state(), { mmr1: 1180, mmr2: 1540, mmr3: 1500 });
      if (!mine.ok) throw new Error("startNew (friend): " + JSON.stringify(mine));
      friend.events.emit("game:career-loaded", { state: friendGame.state(), type: "player" });
      await friend.invoke("ranked", "start", { tier: 17 });
    }
    await duo.coop("setName", { name: opts.friendName || "zen" });
    const road = host.services.get("road-to-pro");
    // the setup's start step: a code, the friend enters it before the career begins; then the career with the friend
    const code = (await duo.hostCoop("setupCode")).code;
    await duo.coop("redeem", { code });
    if (opts.late !== true) {
      await until(async () => (await duo.hostCoop("setupFriends")).list.some((f) => f.online), "the friend is seen in the setup");
      const list = (await duo.hostCoop("setupFriends")).list;
      await duo.hostCoop("planCareer", { ids: list.map((f) => f.id) });
    }
    const made = road.startNew(game.state(), { mmr1: 1180, mmr2: 1540, mmr3: 1500, ...opts.start });
    if (!made.ok) throw new Error("startNew: " + JSON.stringify(made));
    host.events.emit("game:career-loaded", { state: game.state(), type: "player" });
    await duo.ranked("start", { tier: 17 });
    if (opts.late !== true && opts.party !== false) await duo.join();
    return duo;
  } catch (e) {
    await duo.stop();
    throw e;
  }
}
/** the friend takes the invite into the career party */
async function join(duo) {
  await until(async () => (await duo.coop("view")).invites.length, "the invite");
  const id = (await duo.coop("view")).invites[0].id;
  await duo.coop("answer", { id, yes: true });
  await until(async () => (await duo.hostCoop("view")).mates[0].inParty, "in the party");
  await until(async () => (await duo.hostCoop("view")).mates[0].game === "ready" || (duo.friend.services.get("coop"), true), "ready");
}
const startDuo = async (opts) => {
  const p = start({ ...opts, party: false });
  const duo = await p;
  duo.join = () => join(duo);
  if (!opts || (opts.party !== false && !opts.late)) await duo.join();
  return duo;
};

/** the career up to the morning of a 2v2 cup the two are entered in; the id of the cup */
async function cupDay(duo, mode = 2) {
  const v = await duo.act("view");
  const e = v.scene.events.find((x) => x.mode === mode && x.state.code === "open" && !x.eligibility && x.start > v.date);
  if (!e) throw new Error("no cup to enter");
  const reg = await duo.act("cup", { type: "register", eventId: e.id });
  if (!reg.ok) throw new Error("register: " + JSON.stringify(reg));
  while (duo.state().currentDate < e.start) duo.advance();
  return e.id;
}
const playAsked = (duo, id) => {
  const en = duo.scene().entries[id];
  return duo.act("cup", { type: "play", how: "rl", eventId: id, round: en.rounds.length, stageIdx: en.stageIdx });
};


module.exports = { start: startDuo, until, wait, cupDay, playAsked };
