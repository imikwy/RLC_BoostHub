"use strict";
// Co-op step 2b: the career's matches together (core/plugins/coop/career-play.js), against a stand-in of the game.

const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../core/plugins/coop/party");
const CP = require("../core/plugins/coop/career-play");

test("co-op career: the friends stand in the line-up, the user first, the size kept, only players of the club", () => {
  // the game's line-up: the user (1) and the club's best (5, 6); the friend (7) sat out
  assert.deepEqual(CP.lineupWith([1, 5, 6], [7], 1, [1, 5, 6, 7, 8]), [1, 7, 5]);
  assert.deepEqual(CP.lineupWith([1, 5, 6], [7, 8], 1, [1, 5, 6, 7, 8]), [1, 7, 8]);
  assert.deepEqual(CP.lineupWith([5, 1, 6], [6], 1, [1, 5, 6]), [1, 6, 5]); // the friend in it already: the user first
  assert.deepEqual(CP.lineupWith([1, 5, 6], [99], 1, [1, 5, 6]), [1, 5, 6]); // not a player of the club: never added
  assert.deepEqual(CP.lineupWith([1, 5], [7, 8, 9], 1, [1, 5, 7, 8, 9]), [1, 7]); // a 2v2: two places
  assert.deepEqual(CP.lineupWith([], [7], 1, [7]), []);
  // the AI that stays beside the two people is the stronger one, wherever the list has it
  const rating = { 5: 61, 6: 84 };
  assert.deepEqual(CP.lineupWith([1, 5, 6], [7], 1, [1, 5, 6, 7, 8], (id) => rating[id]), [1, 7, 6]);
});

test("co-op career: the game's length, the label", () => {
  assert.equal(CP.secondsOf("FiveMinutes"), 300);
  assert.equal(CP.secondsOf("TenMinutes"), 600);
  assert.equal(CP.secondsOf("TwentyMinutes"), 1200);
  assert.equal(CP.secondsOf("Unlimited"), 300);
  assert.equal(CP.secondsOf(240), 240);
  assert.equal(CP.labelOf("RLCS Open 2", "Karmine Corp", 2, 5, false), "RLCS Open 2 · against Karmine Corp · game 2");
  assert.equal(CP.labelOf("", "KC", 1, 1, true), "gegen KC");
});

test("co-op career: the scoreboard as the game's result file (the career's names, the host's side blue, a fresh seq)", () => {
  const ev = {
    won: true,
    score: [3, 2],
    ot: true,
    me: { name: "ikwy (RL)", goals: 2, assists: 1, saves: 0, shots: 4, score: 520 },
    friends: { f1: { name: "zen_rl", goals: 1, assists: 0, saves: 2, shots: 3, score: 380 } },
    bots: [
      { name: "Atow.", team: 1, bot: true, goals: 1, assists: 0, saves: 3, shots: 2, score: 400 },
      { name: "Mate", team: 0, bot: true, goals: 0, assists: 2, saves: 1, shots: 1, score: 300 },
    ],
  };
  const f = CP.resultFile({ matchId: 42, seqFloor: 1700000000, now: 1000 * 1600000000, ev, me: { name: "ikwy" }, friends: [{ id: "f1", name: "Zen" }] });
  assert.equal(f.matchId, "42");
  assert.equal(f.seq, 1700000001); // above the last one the game knows
  assert.deepEqual([f.teamGoals, f.oppGoals, f.overtime], [3, 2, true]);
  assert.deepEqual(f.players[0], { name: "ikwy", team: 0, me: true, bot: false, goals: 2, assists: 1, saves: 0, shots: 4, score: 520 });
  assert.equal(f.players[1].name, "Zen"); // the career's name for the friend, not the one in Rocket League
  assert.equal(f.players[1].me, false);
  assert.deepEqual(f.players.slice(2).map((p) => [p.name, p.team, p.bot]), [["Atow.", 1, true], ["Mate", 0, true]]);
  assert.equal(f.userGoals, 2);
  // a friend without a line (left mid-match): a zero line under their name
  const g = CP.resultFile({ matchId: 1, seqFloor: 0, now: 5000, ev: { ...ev, friends: {} }, me: { name: "ikwy" }, friends: [{ id: "f1", name: "Zen" }] });
  assert.equal(g.players[1].goals, 0);
});

// ------------------------------------------------------------------ the flow, with a stand-in game

function world(o = {}) {
  const s = {
    userPlayerId: 1,
    userTeamId: 10,
    pendingMatch: 500,
    lastResultSeq: 0,
    matchResultAfter: 0,
    players: [
      { id: 1, name: "ikwy", teamId: 10 },
      { id: 5, name: "Mate", teamId: 10 },
      { id: 6, name: "Sub", teamId: 10 },
      { id: 7, name: "Zen", teamId: 10, rlcCoop: "f1" },
      { id: 20, name: "Atow.", teamId: 11 },
      { id: 21, name: "Vatira", teamId: 11 },
      { id: 22, name: "Rise", teamId: 11 },
    ],
    teams: [{ id: 10, name: "Vitality" }, { id: 11, name: "Karmine Corp" }],
  };
  const fx = { id: 500, homeId: 10, awayId: 11, bestOf: 3, games: [], homeWins: 0, awayWins: 0, matchLength: "FiveMinutes", eventId: 1 };
  const engine = {
    userSideId: () => 10,
    teamById: (st, id) => st.teams.find((t) => t.id === id),
    playerById: (st, id) => st.players.find((p) => p.id === id),
    sideLineup: (st) => hooked.sideLineup(st, fx), // through the hook, as the game's would
    lineupFor: () => [20, 21, 22],
    difficultyOf: () => ({ id: "pro" }),
    botSystemOf: () => ({ id: "players" }),
    talkBoostFor: () => 0,
    fixtureById: () => fx,
  };
  const calls = { applied: [], status: [], paused: [], gameStart: 0, nextGame: 0, tells: [], started: [], cancelled: [], you: 0, boards: [], lengths: [], exports: [], rcon: [], elsewhere: [] };
  const hooks = new Map();
  const listeners = new Map();
  const hooked = {
    // the game's own line-up: the user and the club's best two (the friend sat out)
    sideLineup: (st, f) => run("league:sideLineup", () => [1, 5, 6], st, f),
  };
  function run(id, base, ...args) {
    const h = hooks.get(id);
    return h ? h(base, ...args) : base(...args);
  }
  const main = {
    engine,
    botCarFor: (p, team, shift, club, home, diff, seat) => ({ type: "rlbot", team, name: p.name, pid: p.id, seat, botToml: `t${team}s${seat}`, coop: diff.rlcCoop }),
    sendStatus: (phase, msg) => calls.status.push([phase, msg]),
    tryApplyResultFile: () => {
      if (o.applyThrows) throw new Error("the game's own bug");
      const file = run("main:readMatchResult", () => null);
      calls.applied.push(file);
      if (!file || file.teamGoals === file.oppGoals) return false;
      fx.games.push({ home: file.teamGoals, away: file.oppGoals });
      if (file.teamGoals > file.oppGoals) fx.homeWins++;
      else fx.awayWins++;
      if (fx.homeWins >= 2 || fx.awayWins >= 2) {
        fx.played = true;
        s.pendingMatch = null;
      } else Promise.resolve().then(() => run("main:startNextSeriesGame", () => calls.nextGame++, fx));
      return true;
    },
    pauseUnfinishedMatch: (msg) => {
      calls.paused.push(msg);
      s.pendingMatch = null;
    },
    arenaFor: () => ({ upk: "Stadium_P" }),
    exportScoreBug: () => calls.exports.push("scorebug"),
    exportLocker: () => calls.exports.push("locker"),
    rconSend: async (cmds) => calls.rcon.push(cmds),
    playMatchRlbot: (id, f) => run("main:playMatchRlbot", () => calls.gameStart++, id, f),
    I18N: { getLanguage: () => "en" },
  };
  const friend = { id: "f1", entry: { id: "f1" }, pid: 7, name: "Zen", online: true, game: o.game || "ready", canCareer: o.oldHub ? false : true, direct: o.direct };
  const ctx = {
    settings: { get: (k) => (k === "careerTogether" ? o.on !== false : undefined) },
    game: { get: (ns, n) => (ns === "main" ? main[n] : null) },
    // car-presets' service: the scoreboard of each game (its number in the series as the save has it then)
    services: {
      has: (n) => n === "bm-plugin" || n === "career-settings",
      get: (n) => (n === "bm-plugin" ? { sendBoard: (id) => calls.boards.push([id, fx.games.length + 1]) } : { beforeGame: (id) => (calls.lengths.push([id, fx.games.length + 1]), fx.games.length ? 60 : 0) }),
    },
    hooks: { has: () => true, around: (id, fn) => hooks.set(id, fn) },
    events: {
      on: (name, fn) => {
        const list = listeners.get(name) || [];
        list.push(fn);
        listeners.set(name, list);
        return () => listeners.set(name, (listeners.get(name) || []).filter((x) => x !== fn));
      },
      emit: (name, ev) => (listeners.get(name) || []).slice().forEach((fn) => fn(ev)),
    },
  };
  const log = { info() {}, warn() {}, error() {} };
  const play = CP.makeCareerPlay({
    ctx,
    log,
    safe: (what, fn, fb) => {
      try {
        return fn();
      } catch (e) {
        return fb;
      }
    },
    state: () => s,
    isCareer: (st) => !!st && Array.isArray(st.players),
    userOf: (st) => st.players.find((p) => p.id === st.userPlayerId),
    playerOf: (st, id) => st.players.find((p) => p.id === Number(id)) || null,
    partyFriends: () => (o.party === false ? [] : [friend]),
    tell: (id, type, body) => calls.tells.push({ id, type, body }),
    startMatch: async (m) => {
      calls.started.push(m);
      return o.startFails ? { ok: false, why: "joining" } : { ok: true };
    },
    cancelMatch: (id) => (calls.cancelled.push(id), true),
    sendYou: () => calls.you++,
    eventName: () => "RLCS Open 2",
    setPhase: () => {},
    gameStatus: () => o.status || null,
    askMs: o.askMs,
    elsewhere: (names) => calls.elsewhere.push(names),
    far: (names) => calls.elsewhere.push("far " + names.join()),
    linkMs: 30,
    lobbyMs: o.lobbyMs || 60000,
    prepareMs: o.prepareMs || 200,
    pollMs: 10,
    watchMs: 20,
  });
  return { s, fx, main, calls, ctx, friend, play, run };
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(test, ms = 2000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error("timed out");
    await tick(5);
  }
}

test("co-op career: a match of the club with a friend of the party: played together, counted by the game, the series goes on together", async () => {
  const w = world();
  // the line-up through the hook: the friend plays, the club's weakest sits out
  assert.deepEqual(w.run("league:sideLineup", () => [1, 5, 6], w.s, w.fx), [1, 7, 5]);
  const p = w.main.playMatchRlbot(500, w.fx);
  await until(() => w.calls.started.length === 1);
  assert.equal(w.calls.gameStart, 0, "not the game's own RLBot match");
  const m = w.calls.started[0];
  assert.equal(m.kind, "career");
  assert.equal(m.mode, 3);
  assert.equal(m.map, "Stadium_P");
  assert.equal(m.seconds, 300);
  assert.deepEqual(m.friends, [{ id: "f1", name: "Zen", team: 0 }]);
  // the bots: the club's other player (5) and the three opponents; neither the user nor the friend
  assert.deepEqual(m.cars.map((c) => [c.name, c.team]), [["Mate", 0], ["Atow.", 1], ["Vatira", 1], ["Rise", 1]]);
  assert.ok(m.cars.every((c) => c.coop === true), "built as a career match together (the AI team-mate's strength)");
  assert.match(m.label, /RLCS Open 2 · against Karmine Corp · game 1/);
  assert.ok(w.calls.tells.some((t) => t.type === "match:prepare" && t.id === "f1"));
  await until(() => w.calls.status.some(([ph]) => ph === "inmatch"));
  // the plugin's scoreboard
  await p; // the start is done once the game is on (as the game's own); the result comes later
  assert.equal(w.calls.applied.length, 0);
  w.ctx.events.emit("coop:result", { match: m.id, won: true, score: [2, 1], ot: false, me: { goals: 1 }, friends: { f1: { goals: 1, saves: 2 } }, bots: [{ name: "Atow.", team: 1, goals: 1 }, { name: "Mate", team: 0 }] });
  await until(() => w.calls.applied.length === 1);
  const file = w.calls.applied[0];
  assert.equal(file.matchId, "500");
  assert.deepEqual(file.players.slice(0, 2).map((x) => [x.name, x.me, x.goals]), [["ikwy", true, 1], ["Zen", false, 1]]);
  // the friend's part: the result with the series, and their new path
  const res = w.calls.tells.find((t) => t.type === "match:result");
  assert.equal(res.body.kind, "career");
  assert.deepEqual(res.body.series, { game: 1, us: 1, them: 0, bestOf: 3, over: false });
  assert.ok(res.body.lines.find((l) => l.name === "Zen").you);
  assert.equal(w.calls.you, 1);
  // the next game of the series: together again, not through the game's own session
  await until(() => w.calls.started.length === 2);
  assert.equal(w.calls.nextGame, 0);
  assert.match(w.calls.started[1].label, /game 2/);
  // every game's scoreboard went out before its start: game 1, then game 2 (it read "game 1" all series long)
  assert.deepEqual(w.calls.boards, [[500, 1], [500, 2]]);
  // the length too, and the kickoff starts with it: game 1 the game's own five minutes, then changed to one
  assert.deepEqual(w.calls.lengths, [[500, 1], [500, 2]]);
  assert.deepEqual(w.calls.started.map((x) => x.seconds), [300, 60]);
  w.ctx.events.emit("coop:result", { match: w.calls.started[1].id, won: true, score: [3, 0], ot: false, me: {}, friends: {}, bots: [] });
  await until(() => w.calls.applied.length === 2);
  await tick(20);
  assert.equal(w.fx.played, true);
  const last = w.calls.tells.filter((t) => t.type === "match:result").pop();
  assert.deepEqual(last.body.series, { game: 2, us: 2, them: 0, bestOf: 3, over: true });
  assert.equal(w.calls.started.length, 2, "the series is over: no third game");
});

/** one game together, won by the host; the series goes on (or is over) */
async function playOne(w, n) {
  await until(() => w.calls.started.length === n && w.calls.status.filter(([ph]) => ph === "inmatch").length === n);
  w.ctx.events.emit("coop:result", { match: w.calls.started[n - 1].id, won: true, score: [2, 1], ot: false, me: {}, friends: {}, bots: [] });
  await until(() => w.calls.applied.length === n);
}

test("co-op career: the friend is gone between two games: the next one is started afresh, never the game's own 'next game' (it has no match to go on in)", async () => {
  const o = {};
  const w = world(o);
  await w.main.playMatchRlbot(500, w.fx);
  o.party = false; // their hub closes while the first game runs
  await playOne(w, 1);
  await until(() => w.calls.gameStart === 1);
  await tick(20);
  assert.equal(w.calls.nextGame, 0, "not the game's own next game: it would take an older match's bots or start nothing");
  assert.equal(w.calls.started.length, 1);
  assert.deepEqual(w.calls.exports, ["scorebug", "locker"], "this game's scoreboard and names, as the game writes them for each game of a series");
  assert.equal(w.calls.paused.length, 0, "the series goes on");
  // from here on the match is the game's: its own next game again
  await w.run("main:startNextSeriesGame", () => w.calls.nextGame++, w.fx);
  assert.equal(w.calls.nextGame, 1);
});

test("co-op career: matches together switched off, or the match called off, between two games", async () => {
  const o = {};
  const w = world(o);
  await w.main.playMatchRlbot(500, w.fx);
  o.on = false;
  await playOne(w, 1);
  await until(() => w.calls.gameStart === 1);
  assert.equal(w.calls.nextGame, 0);
  const b = world();
  await b.main.playMatchRlbot(500, b.fx);
  b.s.pendingMatch = null;
  await b.run("main:startNextSeriesGame", () => b.calls.nextGame++, b.fx);
  assert.deepEqual([b.calls.nextGame, b.calls.gameStart, b.calls.started.length], [0, 0, 1], "called off: nothing starts");
});

test("co-op career: a long wait between two games: our game leaves the finished lobby before Rocket League loads a match of its own", async () => {
  const over = { alive: true, where: "offline-match", over: true };
  const o = { status: over, lobbyMs: 30, prepareMs: 400 };
  const w = world(o);
  await w.main.playMatchRlbot(500, w.fx);
  w.friend.game = "off"; // the friend's Rocket League closed: the next start waits for it
  await playOne(w, 1);
  await until(() => w.calls.rcon.length === 1);
  assert.deepEqual(w.calls.rcon[0], ["rcon_refresh_allowed", 'unreal_command "disconnect"']);
  w.friend.game = "ready";
  await until(() => w.calls.started.length === 2);
  // already in free play: left alone. The last game of a series: its end screen stays as the player set it
  o.status = { alive: true, where: "freeplay" };
  await playOne(w, 2);
  o.status = over;
  await tick(80);
  assert.equal(w.fx.played, true);
  assert.equal(w.calls.rcon.length, 1);
  const f = world({ status: { alive: true, where: "freeplay" }, lobbyMs: 30, prepareMs: 150 });
  await f.main.playMatchRlbot(500, f.fx);
  f.friend.game = "off";
  await playOne(f, 1);
  await tick(80);
  assert.equal(f.calls.rcon.length, 0);
});

test("co-op career: a friend of the party at a third club: the host hears that the match goes without them, once", async () => {
  const w = world();
  w.s.players.find((p) => p.id === 7).teamId = 12;
  await w.main.playMatchRlbot(500, w.fx);
  await w.main.playMatchRlbot(500, w.fx);
  assert.equal(w.calls.gameStart, 2);
  assert.deepEqual(w.calls.elsewhere, [["Zen"]]);
  // at the host's club or the opponent's: they play, nothing to say
  for (const club of [10, 11]) {
    const x = world();
    x.s.players.find((p) => p.id === 7).teamId = club;
    await x.main.playMatchRlbot(500, x.fx);
    assert.deepEqual(x.calls.elsewhere, []);
  }
});

test("co-op career: ranked matches, scrims and Kick Off are not the career's: no friend put in, the game's own start", async () => {
  for (const extra of [{ rlcRanked: { id: "rk3" } }, { rlcRanked: { scrim: 2 } }, { kickoff: true }, { spectating: true }]) {
    const w = world();
    Object.assign(w.fx, extra);
    assert.deepEqual(w.run("league:sideLineup", () => [1, 5, 6], w.s, w.fx), [1, 5, 6], JSON.stringify(extra));
    await w.main.playMatchRlbot(500, w.fx);
    assert.equal(w.calls.gameStart, 1, JSON.stringify(extra));
    assert.equal(w.calls.started.length, 0);
  }
});

test("co-op career: no friend of the party in the club, or switched off: the game's own match", async () => {
  const a = world({ party: false });
  await a.main.playMatchRlbot(500, a.fx);
  assert.equal(a.calls.gameStart, 1);
  assert.deepEqual(a.run("league:sideLineup", () => [1, 5, 6], a.s, a.fx), [1, 5, 6]);
  const b = world({ on: false });
  await b.main.playMatchRlbot(500, b.fx);
  assert.equal(b.calls.gameStart, 1);
  assert.equal(b.calls.started.length, 0);
});

test("co-op career: a friend whose Rocket League is not ready in time: the game starts as usual, their player a bot", async () => {
  const w = world({ game: "off", prepareMs: 60 });
  await w.main.playMatchRlbot(500, w.fx);
  assert.equal(w.calls.started.length, 0);
  assert.equal(w.calls.gameStart, 1, "the game's own start, once (no loop through our hook)");
  assert.ok(w.calls.status.some(([, msg]) => /waiting for Zen/.test(msg)));
  assert.ok(w.calls.tells.some((t) => t.type === "match:over" && t.body.why === "not ready"));
});

test("co-op career: a friend whose game comes during the wait plays along; the host reads whom he waits for, and why", async () => {
  const w = world({ game: "failed", prepareMs: 5000, askMs: 20 });
  w.friend.gameWhy = "normal";
  const start = w.main.playMatchRlbot(500, w.fx);
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(w.play.waiting(), { fixture: 500, names: ["Zen"] });
  assert.ok(w.calls.status.some(([phase, msg]) => phase === "launching" && /waiting for Zen\. Zen has Rocket League open without BoostHub/.test(msg)), JSON.stringify(w.calls.status));
  const asked = w.calls.tells.filter((t) => t.type === "match:prepare");
  assert.ok(asked.length > 1 && !asked[0].body.again && asked[1].body.again === true, "asked again, without a second notice");
  w.friend.game = "ready";
  await start;
  assert.equal(w.calls.gameStart, 0, "not the game's own start without them");
  assert.deepEqual(w.calls.started[0].friends.map((f) => f.id), ["f1"]);
  assert.equal(w.play.waiting(), null);
  assert.equal(P.clean("match:prepare", { label: "x", again: true }).again, true);
  assert.equal("again" in P.clean("match:prepare", { label: "x", again: "yes" }), false);
});

test("co-op career: the host does not have to wait: without the friend at once", async () => {
  const w = world({ game: "off", prepareMs: 60000 });
  const start = w.main.playMatchRlbot(500, w.fx);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(w.play.goOn(), true);
  await start;
  assert.equal(w.calls.gameStart, 1);
  assert.equal(w.play.waiting(), null);
  assert.equal(w.play.goOn(), false, "nobody is waited for any more");
});

test("co-op: a game that did not open counts as there once our plugin answers in it", () => {
  assert.equal(P.stillFailed("failed", { alive: false }), true);
  assert.equal(P.stillFailed("failed", null), true);
  assert.equal(P.stillFailed("failed", { alive: true, where: "freeplay" }), false);
  assert.equal(P.stillFailed("off", null), false);
  const main = require("fs").readFileSync(require("path").join(__dirname, "../core/plugins/coop/main.js"), "utf8");
  assert.match(main, /if \(P\.stillFailed\(friend\.game\.state, st\)\) return;/);
});

test("co-op career: no direct connection to a friend: a short wait, then the match goes on with a bot for them", async () => {
  const w = world({ direct: false, prepareMs: 60000 });
  await w.main.playMatchRlbot(500, w.fx);
  assert.equal(w.calls.started.length, 0);
  assert.equal(w.calls.gameStart, 1);
  assert.deepEqual(w.calls.elsewhere, ["far Zen"], "the host reads why");
  assert.ok(w.calls.tells.some((t) => t.type === "match:over" && t.body.why === "no link"), "and so does the friend");
});

test("co-op career: the co-op start fails: the game's own 'interrupted' (nothing recorded)", async () => {
  const w = world({ startFails: true });
  await w.main.playMatchRlbot(500, w.fx);
  assert.equal(w.calls.applied.length, 0);
  assert.equal(w.calls.paused.length, 1);
  assert.match(w.calls.paused[0], /did not get into the lobby\. Start again/, "words, not a code");
  assert.equal(w.s.pendingMatch, null);
});

test("co-op career: the match ends without a result, or the user calls it off", async () => {
  const w = world();
  const p = w.main.playMatchRlbot(500, w.fx);
  await until(() => w.calls.started.length === 1);
  await p;
  w.ctx.events.emit("coop:failed", { match: w.calls.started[0].id, why: "game: closed" });
  await until(() => w.calls.paused.length === 1);
  assert.match(w.calls.paused[0], /without a result \(game: closed\)/);

  const c = world();
  const q = c.main.playMatchRlbot(500, c.fx);
  await until(() => c.calls.started.length === 1);
  await q;
  c.s.pendingMatch = null; // the game's own cancel
  await until(() => c.calls.cancelled.length === 1);
  await tick(30);
  assert.deepEqual(c.calls.cancelled, [c.calls.started[0].id]);
  assert.equal(c.calls.applied.length, 0);
  assert.equal(c.calls.paused.length, 0, "the user's own cancel: no second message");
});

test("co-op career: a result of another match is not ours", async () => {
  const w = world();
  const p = w.main.playMatchRlbot(500, w.fx);
  await until(() => w.calls.started.length === 1);
  w.ctx.events.emit("coop:result", { match: "rk12", won: true, score: [1, 0], me: {}, friends: {}, bots: [] });
  await tick(30);
  assert.equal(w.calls.applied.length, 0);
  await p;
  w.ctx.events.emit("coop:result", { match: w.calls.started[0].id, won: false, score: [0, 1], me: {}, friends: {}, bots: [] });
  await until(() => w.calls.applied.length === 1);
});

test("co-op career: a friend at the opposing club plays against the host (orange), counted on their club's side, their result from their side", async () => {
  const w = world();
  // the friend's player moved to the opponent's club
  w.s.players.find((p) => p.id === 7).teamId = 11;
  const opp = (st, team, f) => w.run("league:lineupFor", () => [20, 21, 22], st, team, f);
  // the game asks the opposing line-up through the hook: the friend plays for them
  assert.deepEqual(opp(w.s, w.s.teams[1], w.fx), [7, 20, 21]);
  w.main.engine.lineupFor = (st, team, f) => opp(st, team, f);
  const p = w.main.playMatchRlbot(500, w.fx);
  await until(() => w.calls.started.length === 1);
  const m = w.calls.started[0];
  assert.deepEqual(m.friends, [{ id: "f1", name: "Zen", team: 1 }]);
  // our club's three (the user is human, 5 and 6 bots), theirs without the friend
  assert.deepEqual(m.cars.map((c) => [c.name, c.team]), [["Mate", 0], ["Sub", 0], ["Atow.", 1], ["Vatira", 1]]);
  await p;
  w.ctx.events.emit("coop:result", { match: m.id, won: false, score: [1, 2], ot: false, me: { goals: 1 }, friends: { f1: { goals: 2 } }, bots: [] });
  await until(() => w.calls.applied.length === 1);
  const file = w.calls.applied[0];
  assert.deepEqual([file.teamGoals, file.oppGoals], [1, 2]);
  assert.deepEqual(file.players.find((x) => x.name === "Zen").team, 1, "the friend's line on the opposing side");
  const res = w.calls.tells.find((t) => t.type === "match:result").body;
  assert.equal(res.won, true, "the friend won");
  assert.deepEqual(res.score, [2, 1], "their club's score first");
  assert.deepEqual(res.series, { game: 1, us: 1, them: 0, bestOf: 3, over: false });
  assert.equal(res.lines.find((l) => l.name === "Zen").team, 0, "their side as 'us'");
});

test("co-op career: a friend on an older hub (no career matches together): the game's own match, their player a bot", async () => {
  const w = world({ oldHub: true });
  assert.deepEqual(w.run("league:sideLineup", () => [1, 5, 6], w.s, w.fx), [1, 5, 6]);
  await w.main.playMatchRlbot(500, w.fx);
  assert.equal(w.calls.gameStart, 1);
  assert.equal(w.calls.tells.length, 0, "nothing sent to the old hub");
});

test("co-op career: called off while waiting for the friends: they hear it", async () => {
  const w = world({ game: "off", prepareMs: 5000 });
  const p = w.main.playMatchRlbot(500, w.fx);
  await until(() => w.calls.tells.some((t) => t.type === "match:prepare"));
  w.s.pendingMatch = null;
  await p;
  assert.ok(w.calls.tells.some((t) => t.type === "match:over" && t.body.why === "cancelled"));
  assert.equal(w.calls.started.length, 0);
});

test("co-op career: the game fails while taking the result: the game's own 'interrupted', not a hanging match", async () => {
  const w = world({ applyThrows: true });
  const p = w.main.playMatchRlbot(500, w.fx);
  await until(() => w.calls.started.length === 1);
  await p;
  w.ctx.events.emit("coop:result", { match: w.calls.started[0].id, won: true, score: [1, 0], me: {}, friends: {}, bots: [] });
  await until(() => w.calls.paused.length === 1);
  assert.match(w.calls.paused[0], /did not take/);
});
