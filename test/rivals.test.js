"use strict";

/**
 * Rivals & challenges: the rules (core/plugins/rivals/logic.js) alone, then the plugin in a kernel with a
 * small stand-in game (a vm league with the engine functions it uses) and a stand-in "y-posts" service that records
 * what would be posted: rivalries from relations, grudge matches, 1v1 challenges both ways, the showmatch and its
 * consequences (and that it never touches fixtures, standings or stats), y-social's older challenges, no y-social at
 * all, a copy of the real player save.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const R = require("../core/plugins/rivals/logic");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "rivals");
const SAVE = path.join(os.homedir(), "Documents", "RL Career Core", "data", "saves", "team-vitality.json");

// ------------------------------------------------------------------ the rules

test("rivals logic: levels with hysteresis, the end of a rivalry", () => {
  assert.equal(R.levelFor(-30, -50, null), null, "one side is not enough");
  assert.equal(R.levelFor(-40, -45, null), "rival");
  assert.equal(R.levelFor(-70, -80, null), "nemesis");
  assert.equal(R.levelFor(-60, -60, "nemesis"), "nemesis", "a nemesis stays one down to -55");
  assert.equal(R.levelFor(-50, -60, "nemesis"), "rival");
  assert.equal(R.levelFor(-25, -10, "rival"), "rival", "it stays until it is over");
  assert.equal(R.healed(-15, -19), true);
  assert.equal(R.healed(-15, -21), false);
});

test("rivals logic: an NPC answers by personality, relation, gap and fame", () => {
  assert.equal(R.acceptChance({ persona: "pro", rel: 0, gap: 0 }), 0.5);
  assert.equal(R.acceptChance({ persona: "cocky", rel: -50, gap: 6 }), 0.95, "capped");
  assert.ok(R.acceptChance({ persona: "humble", rel: 0, gap: -10 }) < 0.2, "nothing to win against a weaker player");
  assert.equal(R.acceptChance({ persona: "cocky", rel: 0, gap: -10 }), 0.75, "a cocky one does not care");
  assert.equal(R.snubChance({ npcFollowers: 15000, userFollowers: 100, rel: 0, persona: "cocky" }), 0, "not a star");
  assert.equal(R.snubChance({ npcFollowers: 90000, userFollowers: 5000, rel: 0, persona: "cocky" }), 0.6);
  assert.equal(R.snubChance({ npcFollowers: 90000, userFollowers: 50000, rel: 0, persona: "cocky" }), 0, "not a nobody");
  assert.equal(R.npcAnswer({ persona: "pro", rel: 0, gap: 0, npcFollowers: 0, userFollowers: 0 }, () => 0.4), "accept");
  assert.equal(R.npcAnswer({ persona: "pro", rel: 0, gap: 0, npcFollowers: 0, userFollowers: 0 }, () => 0.6), "decline");
  assert.equal(R.challengeChance({ why: "meeting", level: null, persona: "cocky", rel: -10 }), 0, "only rivals after a meeting");
  assert.equal(R.challengeChance({ why: "meeting", level: "nemesis", persona: "pro", rel: -80, lost: true }), 0.5);
  assert.equal(R.personaOf(12), R.personaOf(12));
  assert.ok(R.PERSONAS.includes(R.personaOf(77)));
});

test("rivals logic: a showmatch is a best of 5, the effects stay bounded", () => {
  let n = 0;
  const seq = () => [0.3, 0.8, 0.1, 0.5, 0.9, 0.2, 0.6][n++ % 7];
  const r = R.playShowmatch({ home: 3, away: 2.5, share: 0.55 }, seq);
  assert.ok(Math.max(...r.score) === 3 && Math.min(...r.score) <= 2, JSON.stringify(r));
  assert.equal(r.games.length, r.score[0] + r.score[1]);
  for (const g of r.games) assert.notEqual(g[0], g[1], "no draws: overtime decides");
  assert.equal(r.winner, r.score[0] > r.score[1] ? 0 : 1);
  const same = R.playShowmatch({ home: 3, away: 2.5, share: 0.55 }, ((k) => () => [0.3, 0.8, 0.1, 0.5, 0.9, 0.2, 0.6][k++ % 7])(0));
  assert.deepEqual(same, r, "seeded: the same draws give the same match");
  assert.equal(R.showMind(true, null, 1), 3);
  assert.equal(R.showMind(false, "rival", 1), -4.5);
  assert.equal(R.showMind(true, "nemesis", 1.5), 8, "never more than 8");
  assert.equal(R.matchMind("before", "nemesis", 1), -2);
  assert.equal(R.matchMind("won", "rival", 0.5), 1.5);
  assert.deepEqual(R.reaction("respect", true, "rival"), { toUser: 7, toPro: 3, fans: 1, mind: 0 });
  assert.equal(R.reaction("trash", false, null).fans, -2);
  const fb = R.fallbackRates(80, 70);
  assert.ok(fb.home > fb.away && fb.share > 0.5);
});

test("rivals logic: the reasons of a rivalry, the fallback lines", () => {
  const why = R.reasonsOf(
    [{ why: "y: feindlich reply" }, { why: "y: kritisch reply" }, { why: "y: rival_jab by Zed" }, { why: "won together" }],
    { w: 1, l: 2, finalLost: 1 },
    [{ type: "y:feud" }]
  );
  assert.deepEqual(why.map((x) => x.k), ["final", "feud", "replies", "posts"]);
  assert.equal(why[2].n, 2);
  const text = R.line("rival_jab", { target: "@me" }, () => 0);
  assert.match(text, /@me/);
  assert.equal(R.addDays("2026-01-30", 3), "2026-02-02");
  assert.equal(R.daysBetween("2026-01-10", "2026-01-13"), 3);
});

// ------------------------------------------------------------------ in a kernel with a stand-in game

function fakeGame(state, extra = "") {
  const sandbox = vm.createContext({});
  vm.runInContext(
    `
    var state = null;
    var ROLL = 0.99;
    var MANAGER_MAIL = new Set(["board"]);
    function isPlayerCareer(s) { return s.mode === "player"; }
    function pushInbox(s, m) { if (isPlayerCareer(s) && MANAGER_MAIL.has(m.type)) return; s.inbox.push({ id: s.nextId++, ...m }); }
    function pushPost(s, rand, item) { if (!s.social) s.social = { posts: [] }; s.social.posts.unshift({ id: s.nextId++, date: s.currentDate, likes: 0, ...item }); return s.social.posts[0]; }
    function handleFor(n) { return String(n).toLowerCase().replace(/[^a-z0-9]/g, ""); }
    function nameSeed(k) { return k.length; }
    function makeRand(seed) { return function () { return ROLL; }; }
    function matchRating(p) { return p.rating; }
    function bumpFollowers(s, p, reach, rand) { var g = Math.round(reach * 20); p.followers = (p.followers || 0) + g; return g; }
    function simCars(s, ids) { return ids.map(function (id) { return { id: id }; }); }
    var simModel = { rates: function (a, b) { return a[0].id === state.userPlayerId ? { home: 3, away: 2, share: 0.6 } : { home: 2, away: 3, share: 0.4 }; } };
    function poisson(l, r) { return Math.round(l); }
    function lineupFor(s, t) { return t.playerIds.slice(); }
  ` + extra,
    sandbox
  );
  const run = (code, v) => {
    sandbox.__v = v;
    return vm.runInContext(code, sandbox);
  };
  run("state = JSON.parse(__v)", JSON.stringify(state));
  return { sandbox, run, state: () => sandbox.state };
}

/** a stand-in for y-social's "y-posts" service: records the calls, returns a post id */
function yPostsPlugin(base) {
  const dir = path.join(base, "y-posts-stub");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "plugin.json"),
    JSON.stringify({ id: "y-posts-stub", name: "stub", version: "1.0.0", author: "test", core: ">=0.1.0", main: "main.js", provides: ["y-posts"], careers: ["player"] })
  );
  fs.writeFileSync(
    path.join(dir, "main.js"),
    // like y-social's contract: players only; the user only for challenge, accept, decline; other kinds need a text
    `module.exports = function (ctx) { const calls = (globalThis.__yposts = []); let id = 5000;
       const KINDS = ["challenge", "accept", "decline", "expired", "played", "won", "lost", "jab", "rival", "nemesis", "feud"];
       ctx.services.provide("y-posts", { post: (o) => {
         const s = ctx.game.state(); const a = Number(o.author);
         if (!s.players.some((p) => p.id === a)) return null;
         const ok = a === s.userPlayerId ? ["challenge", "accept", "decline"].includes(o.kind) : KINDS.includes(o.kind) || !!(o.vars && o.vars.text);
         if (!ok) return null;
         calls.push(o); return ++id; } }); };`
  );
}

/** a stand-in for car-presets' "bm-plugin" service: the commands for our BakkesMod plugin, recorded */
function bmPluginStub(base) {
  const dir = path.join(base, "bm-plugin-stub");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "plugin.json"),
    JSON.stringify({ id: "bm-plugin-stub", name: "stub", version: "1.0.0", author: "test", core: ">=0.1.0", main: "main.js", provides: ["bm-plugin"] })
  );
  fs.writeFileSync(
    path.join(dir, "main.js"),
    `module.exports = function (ctx) { const sent = (globalThis.__bmsent = []);
       ctx.services.provide("bm-plugin", { send: (cmd, payload) => { sent.push([cmd, payload]); return true; } }); };`
  );
}

function boot(game, opts = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-rivals-"));
  const builtin = path.join(base, "builtin");
  fs.mkdirSync(path.join(builtin, "rivals"), { recursive: true });
  for (const f of fs.readdirSync(PLUGIN_DIR)) fs.copyFileSync(path.join(PLUGIN_DIR, f), path.join(builtin, "rivals", f));
  if (opts.yPosts !== false) yPostsPlugin(builtin);
  if (opts.bm) bmPluginStub(builtin);
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.run, league: game.run }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  const p = kernel.plugins.get("rivals");
  assert.equal(p.status, "active", p.problems.join("; "));
  const pushed = [];
  const events = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  kernel.events.on("rivals:challenge", (e) => events.push(["challenge", e]));
  kernel.events.on("rivals:rivalry", (e) => events.push(["rivalry", e]));
  kernel.events.emit("game:career-loaded", { state: game.state(), type: "player" });
  return { kernel, pushed, events, svc: kernel.services.get("rivals"), posts: () => globalThis.__yposts || [] };
}

/** the user (1) at club 10 with two mates, Zed (9) and Kai (8) at club 20, Sol (7) at club 30 */
function playerCareer() {
  return {
    mode: "player",
    season: 1,
    currentDate: "2026-01-10",
    nextId: 100,
    userTeamId: 10,
    userPlayerId: 1,
    pendingMatch: null,
    inbox: [],
    news: [],
    social: { posts: [] },
    teams: [
      { id: 10, name: "Club", playerIds: [1, 2, 3] },
      { id: 20, name: "Other", playerIds: [9, 8] },
      { id: 30, name: "Third", playerIds: [7] },
    ],
    players: [
      { id: 1, name: "Me", teamId: 10, rating: 80, isUser: true, followers: 5000, season: { games: 4, goals: 6 } },
      { id: 2, name: "Ana", teamId: 10, rating: 78 },
      { id: 3, name: "Bo", teamId: 10, rating: 75 },
      { id: 9, name: "Zed", teamId: 20, rating: 79, followers: 8000 },
      { id: 8, name: "Kai", teamId: 20, rating: 77, followers: 3000 },
      { id: 7, name: "Sol", teamId: 30, rating: 85, followers: 400000 },
    ],
    fixtures: [],
  };
}

/** a played Bo3 of club 10 (home) against `away`, the user's side won or lost */
function series(id, date, won, opts = {}) {
  const away = opts.away || 20;
  const opp = opts.opp || [9, 8];
  const line = (pid) => ({ id: pid, goals: 1, points: 300 });
  const games = [0, 1].map(() => ({ homeLines: [1, 2, 3].map(line), awayLines: opp.map(line) }));
  return { id, date, played: true, stage: opts.stage || "group", homeId: 10, awayId: away, homeWins: won ? 2 : 0, awayWins: won ? 0 : 2, games };
}

const D = (game) => game.state().rlcCore.plugins.rivals.data;
const mind = (game, id = 1) => game.state().rlcCore.world.condition[id].mind;
const day = (game, kernel, date) => {
  game.run(`state.currentDate = "${date}"`);
  kernel.events.emit("game:day-advanced", { state: game.state() });
};

test("rivals: a rivalry starts from the relations, grows to nemesis and ends after a quiet week", () => {
  const game = fakeGame(playerCareer());
  const { kernel, pushed, events, posts, svc } = boot(game);
  kernel.career.relate(1, 9, -45, "y: feindlich reply");
  assert.equal(D(game).rivals[9], undefined, "one side is not a rivalry");
  kernel.career.relate(9, 1, -42, "y: rival_jab by Zed");
  const rec = D(game).rivals[9];
  assert.equal(rec.level, "rival");
  assert.equal(rec.since, "2026-01-10");
  assert.equal(kernel.career.memory({ type: "rival:start" }).length, 1);
  assert.match(game.state().inbox[0].title, /Zed/);
  const media = game.state().social.posts.find((p) => p.handle === "rlinsider");
  assert.ok(media && /@me/.test(media.text) && /@zed/i.test(media.text), "the media post: on the game's feed, y-social posts as players only");
  assert.ok(pushed.some((m) => m.name === "rivals:note" && m.data.kind === "rival"));
  assert.deepEqual(events.filter((e) => e[0] === "rivalry").map((e) => e[1]), [{ pid: 9, level: "rival" }]);
  assert.equal(svc.rivalry(9).level, "rival");
  assert.deepEqual(svc.rivalry(9).why.map((w) => w.k), ["replies", "posts"]);

  kernel.career.relate(1, 9, -30, "y: feindlich reply");
  kernel.career.relate(9, 1, -30, "test");
  assert.equal(D(game).rivals[9].level, "nemesis");
  assert.equal(kernel.career.memory({ type: "rival:nemesis" }).length, 1);
  assert.equal(game.state().social.posts.filter((p) => p.handle === "rlinsider").length, 2);

  // it heals: both above -20, then seven days
  kernel.career.relate(1, 9, 60, "test");
  kernel.career.relate(9, 1, 60, "test");
  assert.equal(D(game).rivals[9].level, "rival", "a nemesis calms down to a rival first");
  assert.equal(D(game).rivals[9].calm, "2026-01-10");
  day(game, kernel, "2026-01-14");
  assert.ok(D(game).rivals[9], "not yet");
  day(game, kernel, "2026-01-17");
  assert.equal(D(game).rivals[9], undefined);
  assert.equal(kernel.career.memory({ type: "rival:end" }).length, 1);
  assert.equal(D(game).ended[0].name, "Zed");
  assert.equal(svc.rivalry(9), null);
  kernel.stop();
});

test("rivals: matches against the rival's team: pressure, a clear lift, a harder hit", () => {
  const game = fakeGame(playerCareer());
  const { kernel } = boot(game);
  kernel.career.relate(1, 9, -50, "test");
  kernel.career.relate(9, 1, -50, "test");
  game.run("state.fixtures.push({ id: 50, date: '2026-01-11', played: false, homeId: 10, awayId: 20 })");
  day(game, kernel, "2026-01-11");
  assert.equal(mind(game), 70 - 1, "match day pressure");
  day(game, kernel, "2026-01-11");
  assert.equal(mind(game), 69, "felt once");
  game.run("Object.assign(state.fixtures[0], JSON.parse(__v))", JSON.stringify(series(50, "2026-01-11", true)));
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  assert.equal(mind(game), 69 + 3, "beat your rival");
  const m = D(game).meet[9];
  assert.deepEqual([m.w, m.l, m.last.score], [1, 0, "2-0"]);
  assert.equal(kernel.career.memory({ type: "rival:meeting" })[0].data.won, true);
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  assert.equal(mind(game), 72, "counted once");
  game.run("state.fixtures.push(JSON.parse(__v))", JSON.stringify(series(51, "2026-01-12", false, { stage: "final" })));
  day(game, kernel, "2026-01-12");
  assert.ok(mind(game) <= 72 - 3, "a loss hits");
  assert.equal(D(game).meet[9].finalLost, 1);
  assert.ok(kernel.services.get("rivals").rivalry(9).why.some((w) => w.k === "final"));
  kernel.stop();
});

test("rivals: the user challenges a pro, he accepts, the showmatch is simulated and never touches the season", () => {
  const game = fakeGame(playerCareer());
  const { kernel, svc, posts, events } = boot(game);
  game.run("state.fixtures.push({ id: 60, date: '2026-01-11', played: false, homeId: 20, awayId: 30 })");
  const before = JSON.stringify({ f: game.state().fixtures, s: game.state().players.map((p) => p.season || null) });

  const r = svc.challenge({ from: 1, to: 9, format: "1v1", via: "y" });
  assert.equal(r.ok, true);
  assert.equal(svc.challenge({ from: 1, to: 9, format: "1v1", via: "y" }).error, "open", "one open challenge per pair");
  assert.equal(svc.challenge({ from: 1, to: 9, format: "2v2" }).error, "format");
  const mine = posts().find((p) => p.kind === "challenge" && p.author === 1);
  assert.equal(mine.vars.to, 9);
  assert.equal(mine.vars.id, r.id);
  assert.equal(mine.vars.rivalsKind, "user_challenge");
  assert.equal(svc.open()[0].postId, 5000 + posts().indexOf(mine) + 1);
  assert.equal(kernel.career.memory({ type: "challenge:sent" })[0].data.to, 9);

  game.run("ROLL = 0.01"); // he says yes
  day(game, kernel, "2026-01-11");
  const c = D(game).ch[0];
  assert.equal(c.status, "scheduled");
  assert.equal(c.when, "2026-01-12", "not on the 11th: Zed's club plays that day");
  assert.ok(posts().some((p) => p.kind === "accept" && p.author === 9 && p.replyTo === c.postId && p.vars.id === c.id));

  // too early, then on the day
  return kernel.invoke("rivals", "sim", { id: c.id }).then(async (early) => {
    assert.equal(early.error, "early");
    day(game, kernel, "2026-01-12");
    const fans = kernel.career.score("fans", 1);
    const res = await kernel.invoke("rivals", "sim", { id: c.id });
    assert.equal(res.ok, true);
    assert.equal(res.won, true);
    assert.equal(res.score, "3-0");
    assert.deepEqual(res.games, [[3, 2, false], [3, 2, false], [3, 2, false]]);
    assert.equal(res.model, "game");
    assert.equal(mind(game), 73, "a showmatch win: +3");
    assert.equal(kernel.career.score("fans", 1), fans + 1.5);
    assert.equal(game.state().players[0].followers, 5040);
    assert.equal(kernel.career.memory({ type: "challenge:played" })[0].data.played, "sim");
    assert.deepEqual(kernel.career.memory({ type: "challenge:played" })[0].data.score, [3, 0]);
    const gg = posts().find((p) => p.kind === "played" && p.author === 9);
    assert.deepEqual([gg.vars.winner, gg.vars.score, gg.vars.rivalsKind], [1, [3, 0], "showmatch_lost"]);
    assert.equal(JSON.stringify({ f: game.state().fixtures, s: game.state().players.map((p) => p.season || null) }), before, "fixtures and season stats untouched");
    assert.equal(svc.open().length, 0);
    assert.ok(events.some((e) => e[0] === "challenge" && e[1].status === "played"));

    const rel = kernel.career.score(9, 1);
    const re = await kernel.invoke("rivals", "react", { id: c.id, how: "respect" });
    assert.equal(re.ok, true);
    assert.equal(kernel.career.score(9, 1), rel + 5, "respect after a win");
    const own = game.state().social.posts.find((p) => p.authorId === 1);
    assert.ok(own, "y-social has no words for it: our own line on the game's feed");
    assert.match(own.text, /@zed/i);
    assert.equal((await kernel.invoke("rivals", "react", { id: c.id, how: "trash" })).error, "done");
    assert.equal(svc.challenge({ from: 1, to: 9, format: "1v1" }).error, "cooldown");
    kernel.stop();
  });
});

test("rivals: a pro challenges the user; declining costs a little, ignoring expires; no challenges during a match", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, svc, posts, pushed } = boot(game);
  const r = svc.challenge({ from: 8, to: 1, format: "1v1", via: "y" });
  assert.equal(r.ok, true);
  const p = posts().find((x) => x.kind === "challenge");
  assert.equal(p.author, 8);
  assert.equal(p.mention, true);
  assert.ok(pushed.some((m) => m.name === "rivals:note" && m.data.kind === "challenged" && m.data.cid === r.id));
  assert.equal(svc.answer(r.id, "accept").ok, true);
  assert.equal(svc.answer(r.id, "decline").error, "closed");
  const r2 = svc.challenge({ from: 9, to: 1, format: "1v1", via: "y", postId: 777 });
  assert.equal(r2.ok, true);
  assert.equal(svc.challenge({ from: 9, to: 1, format: "1v1", via: "y", postId: 777 }).id, r2.id, "the same post again: the same challenge");
  const fans = kernel.career.score("fans", 1);
  const res = await kernel.invoke("rivals", "answer", { id: r2.id, how: "decline" });
  assert.equal(res.ok, true);
  assert.equal(kernel.career.score("fans", 1), fans - 1.5);
  assert.equal(mind(game), 69);
  assert.equal(kernel.career.score(9, 1), -2);
  assert.ok(posts().some((x) => x.kind === "decline" && x.author === 1 && x.replyTo === 777));
  assert.equal(kernel.career.memory({ type: "challenge:declined" }).length, 1);

  const r3 = svc.challenge({ from: 7, to: 1, format: "1v1", via: "y" });
  assert.equal(r3.ok, true);
  day(game, kernel, "2026-01-12");
  assert.equal(D(game).ch.find((c) => c.id === r3.id).status, "pending");
  day(game, kernel, "2026-01-13");
  assert.equal(D(game).ch.find((c) => c.id === r3.id).status, "expired");
  assert.equal(kernel.career.memory({ type: "challenge:expired" }).length, 1);

  game.run("state.pendingMatch = 99");
  assert.equal(svc.challenge({ from: 1, to: 7, format: "1v1" }).error, "match");
  game.run("state.pendingMatch = null");
  kernel.stop();
});

test("rivals: a star may snub a nobody; a scheduled showmatch nobody played is simulated the next day", () => {
  const game = fakeGame(playerCareer());
  const { kernel, svc, posts } = boot(game);
  game.run("ROLL = 0.01"); // the 1% that always happens
  const r = svc.challenge({ from: 1, to: 7, format: "1v1" });
  day(game, kernel, "2026-01-11");
  const c = D(game).ch.find((x) => x.id === r.id);
  assert.equal(c.status, "declined");
  assert.equal(c.snub, true, "400k followers vs 5k");
  assert.ok(posts().some((p) => p.kind === "decline" && p.author === 7 && p.vars.rivalsKind === "challenge_snub"));
  assert.equal(kernel.career.score(1, 7), -3);

  const r2 = svc.challenge({ from: 1, to: 8, format: "1v1" });
  day(game, kernel, "2026-01-12");
  const c2 = D(game).ch.find((x) => x.id === r2.id);
  assert.equal(c2.status, "scheduled");
  assert.equal(c2.when, "2026-01-12");
  day(game, kernel, "2026-01-13");
  assert.equal(c2.status, "played");
  assert.equal(c2.result.auto, true);
  kernel.stop();
});

test("rivals: NPCs challenge on their own after a sharp exchange on Y, never on a match day", () => {
  const game = fakeGame(playerCareer());
  const { kernel, posts } = boot(game);
  game.run("ROLL = 0.01");
  kernel.career.remember({ type: "y:reply", text: "x", players: [1, 9], data: { tone: "feindlich", author: 9 } }, "y-social");
  assert.equal(D(game).queue.length, 1);
  game.run("state.fixtures.push({ id: 70, date: '2026-01-11', played: false, homeId: 10, awayId: 30 })");
  day(game, kernel, "2026-01-11");
  assert.equal(D(game).ch.length, 0, "match day: nothing");
  day(game, kernel, "2026-01-12");
  const c = D(game).ch[0];
  assert.equal(c.from, 9);
  assert.equal(c.why, "exchange");
  assert.ok(posts().some((p) => p.kind === "challenge" && p.author === 9));
  kernel.stop();
});

test("rivals: y-social's older challenges: an accepted y:challenge becomes a showmatch, a y:post challenge an open one", () => {
  const state = playerCareer();
  state.rlcCore = { v: 1, plugins: {}, world: { condition: {}, relations: {}, timeline: [{ date: "2026-01-09", type: "y:challenge", players: [9, 1], data: { from: 9, to: 1, format: "1v1", accepted: true, postId: 42 } }] } };
  const game = fakeGame(state);
  const { kernel, svc } = boot(game);
  const open = svc.open();
  assert.equal(open.length, 1);
  assert.equal(open[0].status, "scheduled");
  assert.equal(open[0].postId, 42);
  kernel.career.remember({ type: "y:post", text: "Kai: challenge", players: [8, 1], data: { sit: "challenge", tone: "tease", postId: 43, from: 8 } }, "y-social");
  assert.equal(svc.open().length, 2);
  kernel.career.remember({ type: "y:challenge", text: "x", players: [8, 1], data: { from: 8, to: 1, format: "1v1", accepted: true, postId: 43 } }, "y-social");
  assert.equal(svc.open().find((c) => c.postId === 43).status, "scheduled", "the user's answer on Y counts");
  kernel.stop();
});

test("rivals: without y-social the posts are plain lines on the game's feed; the views for the window", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, svc } = boot(game, { yPosts: false });
  kernel.career.relate(1, 9, -50, "y: feindlich reply");
  kernel.career.relate(9, 1, -50, "test");
  const r = svc.challenge({ from: 9, to: 1, format: "1v1" });
  const feed = game.state().social.posts;
  assert.ok(feed.some((p) => p.authorId === -1 && /@me/.test(p.text)), "the media post about the rivalry");
  const ch = feed.find((p) => p.authorId === 9);
  assert.ok(ch && ch.mention === true && ch.targetId === 1, "an answerable challenge post");
  assert.equal(svc.open()[0].postId, ch.id);
  const v = await kernel.invoke("rivals", "view");
  assert.equal(v.rivals[0].name, "Zed");
  assert.equal(v.rivals[0].him, -50);
  assert.equal(v.open[0].dir, "in");
  assert.equal(v.act, 1);
  const cand = await kernel.invoke("rivals", "candidates");
  assert.equal(cand[0].id, 9);
  assert.equal(cand[0].blocked, "open");
  game.run("state.fixtures.push({ id: 80, date: '2026-01-15', played: false, homeId: 10, awayId: 20 })");
  const pv = await kernel.invoke("rivals", "preview", { fixtureId: 80 });
  assert.equal(pv.rivals[0].level, "rival");
  assert.equal(pv.effect.before, -1);
  const snap = { career: {} };
  const core = { plugins: {} };
  kernel.events.emit("game:snapshot", { state: game.state(), snapshot: snap, core });
  assert.equal(core.plugins.rivals.act, 1);
  assert.equal(r.ok, true);
  kernel.stop();
});

test("rivals: settings switch it off", () => {
  const game = fakeGame(playerCareer());
  const { kernel, svc } = boot(game);
  kernel.settings.set("rivals", "rivalries", false, game.state());
  kernel.career.relate(1, 9, -50, "test");
  kernel.career.relate(9, 1, -50, "test");
  assert.equal(svc.rivalry(9), null);
  kernel.settings.set("rivals", "npcChallenges", false, game.state());
  game.run("ROLL = 0.01");
  kernel.career.remember({ type: "y:reply", text: "x", players: [1, 9], data: { tone: "feindlich", author: 9 } }, "y-social");
  day(game, kernel, "2026-01-11");
  assert.equal(svc.open().length, 0);
  kernel.stop();
});

test("rivals: a copy of the real player save loads, scans and draws its views", { skip: !fs.existsSync(SAVE) && "no save" }, async () => {
  const save = JSON.parse(fs.readFileSync(SAVE, "utf8"));
  const game = fakeGame(save.state);
  const { kernel, svc } = boot(game);
  const s = game.state();
  const u = s.players.find((p) => p.id === s.userPlayerId);
  const pro = s.players.find((p) => p.teamId !== u.teamId && p.teamId >= 0 && !p.retired);
  kernel.career.relate(u.id, pro.id, -60, "y: feindlich reply");
  kernel.career.relate(pro.id, u.id, -60, "y: rival_jab");
  assert.equal(svc.rivalry(pro.id).level, "rival");
  const v = await kernel.invoke("rivals", "view");
  assert.equal(v.rivals.length, 1);
  assert.ok(v.rivals[0].h2h.w + v.rivals[0].h2h.l >= 0);
  const r = svc.challenge({ from: u.id, to: pro.id, format: "1v1" });
  assert.equal(r.ok, true, r.error);
  day(game, kernel, s.currentDate);
  const cand = await kernel.invoke("rivals", "candidates");
  assert.ok(cand.length > 3);
  kernel.stop();
});

// ------------------------------------------------------------------ a showmatch played in Rocket League

/** what the game does around a match (the parts rivals switches off for its own fixture), and its match start */
const LIVE_GAME = `
  var played = [], formChanged = 0, strength = 0, social = 0, settled = 0;
  function withIntlStats(s, fx, lineups, fn) { return fn(); }
  function applySeriesResult(s, ids, won) { formChanged++; }
  function adjustUserStrength(s, won) { strength++; }
  function socialAfterMatch(s, rand, fx) { social++; }
  function openUserPostPrompt(s, rand, fx, o) { social++; }
  function nextUserSeries(s, rand, fid) { settled++; return "next"; }
  function applyUserResult(s, fx, result, rand) {
    return withIntlStats(s, fx, [fx.lineups[fx.homeId], fx.lineups[fx.awayId]], function () {
      s.players.forEach(function (p) { if (p.season) p.season.goals += 1; });
      fx.games.push({ homeGoals: result.mine, awayGoals: result.theirs, overtime: !!result.ot });
      if (result.mine > result.theirs) fx.homeWins++; else fx.awayWins++;
      var need = Math.floor(fx.bestOf / 2) + 1;
      applySeriesResult(s, fx.lineups[fx.homeId], result.mine > result.theirs);
      adjustUserStrength(s, true);
      if (fx.homeWins >= need || fx.awayWins >= need) fx.played = true;
      socialAfterMatch(s, null, fx);
      openUserPostPrompt(s, null, fx, {});
      return { seriesOver: fx.played };
    });
  }
  function rlbotAvailable() { return true; }
  // the score line in Rocket League and the cards before/after a match (main.scoreBugSpec, main.raiseCurtain):
  // built from the clubs of the fixture, as the game does
  var curtains = [], lastBug = null;
  function scoreBugSpec(fx) {
    var team = function (id) { return state.teams.find(function (t) { return t.id === id; }); };
    return { matchId: fx.id, header: ["KICK OFF"], style: "club", bestOf: fx.bestOf,
      left: { abbrev: "CLB", name: team(fx.homeId).name, logoPath: "home.png", color: "#111111", wins: 0 },
      right: { abbrev: "OTH", name: team(fx.awayId).name, logoPath: "away.png", color: "#222222", wins: 0 } };
  }
  function raiseCurtain(fx, kind) { kind = kind || "match"; curtains.push(kind); return Promise.resolve(); }
  function playMatch(fid, basic) {
    played.push(fid); state.pendingMatch = fid;
    var fx = state.fixtures.find(function (f) { return f.id === fid; });
    lastBug = scoreBugSpec(fx); raiseCurtain(fx);
    return Promise.resolve();
  }
  function gameIn(fid, mine, theirs, ot) {
    var fx = state.fixtures.find(function (f) { return f.id === fid; });
    var r = applyUserResult(state, fx, { mine: mine, theirs: theirs, ot: ot }, null);
    raiseCurtain(fx, "game");
    if (fx.played) { raiseCurtain(fx, "series"); state.pendingMatch = null; nextUserSeries(state, null, fid); }
    return r;
  }
`;

async function scheduledShowmatch(game, kernel, svc) {
  assert.equal(svc.challenge({ from: 1, to: 9, format: "1v1", via: "y" }).ok, true);
  game.run("ROLL = 0.01");
  day(game, kernel, "2026-01-11");
  const c = D(game).ch[0];
  assert.equal(c.status, "scheduled");
  day(game, kernel, c.when);
  return c;
}

test("rivals: a showmatch played in Rocket League: a 1v1 series against the pro, counted like a simulated one, the season untouched", async () => {
  const game = fakeGame(playerCareer(), LIVE_GAME);
  const { kernel, pushed } = boot(game);
  const svc = kernel.services.get("rivals");
  const c = await scheduledShowmatch(game, kernel, svc);
  const view = await kernel.invoke("rivals", "view");
  assert.equal(view.open.find((x) => x.id === c.id).canPlay, true);

  assert.deepEqual(view.liveFormat, { bestOf: 3, minutes: 5 }, "best of 3, 5 minutes until the user picks");
  const r = await kernel.invoke("rivals", "playRL", { id: c.id, bestOf: 5, minutes: 3 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const fx = game.state().fixtures.find((f) => f.id === r.fixtureId);
  assert.ok(fx && fx.rlcShow && fx.kickoff, "our own exhibition fixture");
  assert.equal(fx.teamSize, 1);
  assert.equal(fx.bestOf, 5, "the format the user picked");
  assert.equal(fx.rlcMinutes, 3);
  assert.deepEqual(D(game).liveLast, { bestOf: 5, minutes: 3 }, "offered again next time");
  assert.deepEqual([fx.homeId, fx.awayId], [10, 20]);
  assert.deepEqual(fx.lineups, { 10: [1], 20: [9] });
  assert.deepEqual(JSON.parse(game.run("JSON.stringify(played)")), [r.fixtureId]);
  await assert.rejects(kernel.invoke("rivals", "playRL", { id: c.id }), /locked/, "not during the match");
  assert.equal((await kernel.invoke("rivals", "view")).open.find((x) => x.id === c.id).live, true);

  const goalsBefore = game.state().players[0].season.goals;
  game.run(`gameIn(${r.fixtureId}, 2, 1); gameIn(${r.fixtureId}, 0, 3); gameIn(${r.fixtureId}, 4, 3, true); gameIn(${r.fixtureId}, 1, 0)`);
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  await new Promise((res) => setImmediate(res));

  const done = D(game).ch[0];
  assert.equal(done.status, "played");
  assert.equal(done.result.played, "rl");
  assert.deepEqual(done.result.score, [3, 1]);
  assert.deepEqual(done.result.games, [[2, 1, false], [0, 3, false], [4, 3, true], [1, 0, false]]);
  assert.equal(done.result.winner, 1);
  assert.equal(mind(game), 73, "a showmatch win: +3, as a simulated one");
  assert.equal(game.state().players[0].season.goals, goalsBefore, "season stats untouched");
  assert.deepEqual(JSON.parse(game.run("JSON.stringify([formChanged, strength, social, settled])")), [0, 0, 0, 0], "no form, strength, posts or rest of the day from it");
  assert.equal(kernel.career.memory({ type: "challenge:played" })[0].data.played, "rl");
  const res = pushed.find((m) => m.name === "rivals:result");
  assert.ok(res && res.data.won === true && res.data.score === "3-1", JSON.stringify(pushed.map((m) => m.name)));
  assert.equal(game.state().fixtures.some((f) => f.rlcShow), false, "the fixture left the career");
  assert.equal(game.state().pendingMatch, null);
  kernel.stop();
});

test("rivals: a showmatch in Rocket League looks like ranked there: the players' names, no club cards, the first kickoff waits", async () => {
  const game = fakeGame(playerCareer(), LIVE_GAME);
  const { kernel } = boot(game, { bm: true });
  const svc = kernel.services.get("rivals");
  const c = await scheduledShowmatch(game, kernel, svc);
  const r = await kernel.invoke("rivals", "playRL", { id: c.id, bestOf: 3, minutes: 5 });
  assert.equal(r.ok, true, JSON.stringify(r));

  const bug = JSON.parse(game.run("JSON.stringify(lastBug)"));
  assert.equal(bug.header[0], "SHOWMATCH 1V1", "not the game's KICK OFF");
  assert.deepEqual([bug.left.name, bug.right.name], ["Me", "Zed"], "the two players, not their clubs");
  assert.deepEqual([bug.left.abbrev, bug.right.abbrev], ["ME", "ZED"]);
  assert.equal(bug.left.logoPath, null, "no crests");
  assert.equal(bug.right.logoPath, null);
  assert.equal(bug.bestOf, 3, "the rest of the game's spec stays");
  const hold = globalThis.__bmsent.find(([cmd]) => cmd === "hold-kickoff");
  assert.deepEqual(hold && hold[1], { match: r.fixtureId, on: true, release: "focus+input", timeout: 300 }, "the first kickoff waits for the user");

  game.run(`gameIn(${r.fixtureId}, 2, 1); gameIn(${r.fixtureId}, 3, 0)`);
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(JSON.parse(game.run("JSON.stringify(curtains)")), ["match"], "the kick-off card, but no club cards after a game or the series");
  assert.deepEqual(globalThis.__bmsent.filter(([cmd]) => cmd === "hold-kickoff").map(([, p]) => p.on), [true, false], "the hold is lifted after the showmatch");
  assert.equal(D(game).ch[0].status, "played");
  assert.deepEqual(svc.recentLive(), { fixtureId: r.fixtureId }, "the match report, which comes after the fixture left, can tell it was a showmatch");

  // an official match afterwards is the game's own again
  const fx = { id: 500, homeId: 10, awayId: 20, bestOf: 3 };
  assert.equal(JSON.parse(game.run(`JSON.stringify(scoreBugSpec(${JSON.stringify(fx)}))`)).header[0], "KICK OFF");
  kernel.stop();
});

test("rivals logic: the showmatch score line keeps the game's spec and marks a rivalry", () => {
  const spec = { header: ["KICK OFF"], style: "club", bestOf: 5, left: { abbrev: "A", name: "Club A", logoPath: "a.png", wins: 1 }, right: { abbrev: "B", name: "Club B", logoPath: "b.png", wins: 2 } };
  const b = R.showBug(spec, { you: "Zoë", pro: "Glowz", level: "nemesis" });
  assert.deepEqual(b.header, ["SHOWMATCH 1V1", "NEMESIS"]);
  assert.deepEqual([b.left.abbrev, b.left.name, b.left.wins, b.right.name, b.right.wins], ["ZOE", "Zoë", 1, "Glowz", 2]);
  assert.deepEqual(R.showBug(spec, { you: "a", pro: "b", level: "rival" }).header, ["SHOWMATCH 1V1", "RIVALS"]);
  assert.equal(R.showBug(null, {}), null);
  assert.equal(R.showBug(spec, null), spec);
});

test("rivals: a showmatch in Rocket League that did not happen stays scheduled; switched off it can only be simulated", async () => {
  const game = fakeGame(playerCareer(), LIVE_GAME);
  const { kernel } = boot(game);
  const svc = kernel.services.get("rivals");
  const c = await scheduledShowmatch(game, kernel, svc);
  const r = await kernel.invoke("rivals", "playRL", { id: c.id, bestOf: 2, minutes: 99 });
  assert.equal(r.ok, true);
  const fx = game.state().fixtures.find((f) => f.id === r.fixtureId);
  assert.deepEqual([fx.bestOf, fx.rlcMinutes], [3, 5], "no such format: the defaults");
  // Rocket League still closed: the game's start reports "finished" at once and opens the game first; the fixture
  // must still be there when the game loads the match
  game.run("state.pendingMatch = null");
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  assert.equal(game.state().fixtures.some((f) => f.rlcShow), true, "a fresh fixture stays while Rocket League opens");
  kernel.events.emit("game:match-finished", { state: game.state(), ok: false }); // cancelled in the hub
  assert.equal(game.state().fixtures.some((f) => f.rlcShow), false);
  assert.equal(D(game).ch[0].status, "scheduled");
  assert.equal(D(game).ch[0].live, null);

  kernel.settings.set("rivals", "playInRL", false, game.state());
  assert.equal((await kernel.invoke("rivals", "playRL", { id: c.id })).error, "off");
  assert.equal((await kernel.invoke("rivals", "view")).open.find((x) => x.id === c.id).canPlay, false);
  assert.equal((await kernel.invoke("rivals", "sim", { id: c.id })).ok, true);
  kernel.stop();
});

test("rivals: a showmatch series that was decided but not counted (the hub stopped, or it was made shorter) counts when the career loads", async () => {
  const game = fakeGame(playerCareer(), LIVE_GAME);
  const { kernel } = boot(game);
  const svc = kernel.services.get("rivals");
  const c = await scheduledShowmatch(game, kernel, svc);
  const r = await kernel.invoke("rivals", "playRL", { id: c.id, bestOf: 5, minutes: 5 });
  game.run(`gameIn(${r.fixtureId}, 14, 2)`); // one game of five, then the hub stopped
  game.run(`state.pendingMatch = null; state.fixtures.find(function (f) { return f.id === ${r.fixtureId}; }).bestOf = 1;`);
  kernel.events.emit("game:career-loaded", { state: game.state() });
  await new Promise((res) => setImmediate(res));
  const done = D(game).ch[0];
  assert.equal(done.status, "played");
  assert.deepEqual(done.result.score, [1, 0]);
  assert.deepEqual(done.result.games, [[14, 2, false]]);
  assert.equal(done.result.winner, 1);
  assert.equal(game.state().fixtures.some((f) => f.rlcShow), false);
  kernel.stop();
});

test("rivals: a challenge after ranked duels says how they stand, and the setting switches it off", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, svc, posts } = boot(game);
  kernel.settings.set("rivals", "npcChallenges", false, game.state());
  assert.deepEqual(svc.challenge({ from: 9, to: 1, why: "ranked", duels: [2, 1] }), { ok: false, error: "off" });
  assert.ok(svc.challenge({ from: 8, to: 1, why: "y" }).ok, "one on Y was made in front of everyone: it stands");
  kernel.settings.set("rivals", "npcChallenges", true, game.state());
  assert.ok(svc.challenge({ from: 9, to: 1, why: "ranked", duels: [2, 1] }).ok);
  assert.deepEqual(D(game).notes.at(-1).duels || D(game).notes[0].duels, [2, 1]);
  const v = await kernel.invoke("rivals", "view");
  assert.deepEqual(v.open.map((c) => [c.other.id, c.duels]).sort((a, b) => b[0] - a[0]), [[9, [2, 1]], [8, null]].map((x) => JSON.parse(JSON.stringify(x))));
  assert.ok(posts().some((p) => p.kind === "challenge" && p.author === 9));
  kernel.stop();
});

test("rivals window: one press, one list; English dates as everywhere else (19 Aug)", () => {
  const fs = require("fs");
  const path = require("path");
  const src = fs.readFileSync(path.join(__dirname, "../core/plugins/rivals/ui.js"), "utf8");
  assert.match(src, /if \(challenging\) return;\s*challenging = true;/);
  assert.match(src, /return `\$\{Number\(d\)\} \$\{\["Jan"/);
});
