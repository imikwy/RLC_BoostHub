"use strict";

// Ranked together (coop plugin): the messages between the hubs, the match start step by step against a fake game,
// the friend's join, reading the scoreboard, and ranked's side of it. No game, no network, no process.

const test = require("node:test");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("node:assert/strict");
const P = require("../core/plugins/coop/party");
const M = require("../core/plugins/coop/match");
const makeCoop = require("../core/plugins/ranked/coop");

test("party messages: only known types, fixed fields, bounded values", () => {
  assert.equal(P.clean("party:dance", {}), null);
  assert.equal(P.clean("party:invite", { mode: 1 }), null, "no 1v1 party");
  assert.deepEqual(P.clean("party:invite", { mode: 3, host: "ikwy\u0000\n", career: "x".repeat(99), evil: 1 }), { mode: 3, host: "ikwy", career: "x".repeat(48), kind: "ranked", rejoin: false, living: false }, "an invite without a kind is for ranked (older hubs)");
  assert.equal(P.clean("party:invite", { mode: 3, kind: "career", rejoin: true }).rejoin, true, "the host invites a friend of its career party back");
  assert.equal(P.clean("party:invite", { mode: 3, rejoin: "yes" }).rejoin, false);
  assert.deepEqual(P.clean("party:leave", {}), { why: "left" }, "an older hub's leave is on purpose");
  assert.deepEqual(P.clean("party:leave", { why: "restart" }), { why: "restart" });
  assert.deepEqual(P.clean("match:prepare", { label: "RLCS · x".padEnd(200, "x") }).label.length, 80);
  assert.deepEqual(P.clean("party:answer", { yes: "true" }), { yes: false }, "only a real true is a yes");
  assert.deepEqual(P.clean("party:game", { state: "hacked", why: "x" }), { state: "off", why: "x" });
  const st = P.clean("party:state", { mode: 2, phase: "searching", mates: [{ name: "a", game: "ready", you: 1 }, {}, {}, {}, {}, {}, {}, {}] });
  assert.equal(st.mates.length, 6, "a career party: the host and five friends, no more");
  assert.equal(st.mates[0].you, false);
  assert.equal(st.phase, "searching");
  const r = P.clean("match:result", { match: "rk1", mode: 2, won: true, score: [3, -5], mmr: { before: 900, after: 912, delta: 12, tier: 9, div: 2 }, lines: [{ name: "q", you: true, goals: 200 }] });
  assert.deepEqual(r.score, [3, 0]);
  assert.equal(r.mmr.delta, 12);
  assert.equal(r.lines[0].goals, 99);
  assert.equal(P.clean("match:join", { match: "rk1", mode: 5 }), null);
  // a career match: the join's label, the result's kind and series
  const j = P.clean("match:join", { match: "c5g1", mode: 3, kind: "career", label: "RLCS Open · game 1" });
  assert.deepEqual([j.kind, j.label], ["career", "RLCS Open · game 1"]);
  assert.equal(P.clean("match:join", { match: "rk1", mode: 2 }).kind, "ranked");
  const c = P.clean("match:result", { match: "c5g1", kind: "career", label: "x", score: [2, 1], won: true, series: { game: 2, us: 2, them: 0, bestOf: 3, over: true, evil: 1 } });
  assert.deepEqual(c.series, { game: 2, us: 2, them: 0, bestOf: 3, over: true });
  assert.equal(c.kind, "career");
  assert.equal(P.clean("match:result", { match: "rk1" }).series, null);
});

test("the friend's game from the plugin's status", () => {
  assert.equal(P.gameState({ alive: true, where: "menu" }), "ready");
  assert.equal(P.gameState({ alive: true, where: "freeplay" }), "ready");
  assert.equal(P.gameState({ alive: true, where: "online" }), "busy");
  assert.equal(P.gameState({ alive: false }), "off");
  assert.equal(P.gameState(null, true), "starting");
  // the game open, our plugin silent (started by hand, with anti-cheat): not "closed"
  assert.equal(P.gameState({ alive: false }, false, true), "normal");
  // the end screen of the last match: ready for the next one (the host could not search again: "still in a game")
  assert.equal(P.gameState({ alive: true, where: "online", over: true }), "ready");
  assert.equal(P.gameState({ alive: true, where: "online", over: false }), "busy");
  assert.equal(P.gameState({ alive: true, where: "menu" }, false, true), "ready", "the plugin answers: ready");
  assert.equal(P.clean("party:game", { state: "normal" }).state, "normal", "the host takes the new state");
  // the match view for the friends' guest screens: cleaned on arrival, the friend's own id kept
  const st = P.clean("party:state", {
    mode: 2,
    phase: "found",
    mates: [],
    view: {
      mode: 2,
      me: { kind: "u", name: "ikwy", mmr: 2047, tier: 18, div: 2, peak: 2100, peakRank: { tier: 18, div: 3 } },
      mates: [{ kind: "p", id: 1049, name: "Xolden", mmr: 1990, tier: 17, div: 4 }],
      opps: [{ kind: "r", id: 7, name: "Astroz\u0000", mmr: 2001, tier: 18, div: 1, evil: "<script>" }, { kind: "p", id: 8, name: "Hashir.", mmr: 1980 }],
      chance: 52,
      winGain: 11,
      lossCost: -10,
      wait: 7000,
      autoStart: 5,
      age: 1200,
      you: 1049,
    },
  });
  assert.equal(st.view.you, 1049);
  assert.equal(st.view.opps.length, 2);
  assert.equal(st.view.opps[0].name, "Astroz", "control characters out");
  assert.equal(st.view.opps[0].evil, undefined, "only known fields");
  assert.equal(st.view.me.peakRank.div, 3);
  assert.equal(P.clean("party:state", { mode: 2, phase: "idle", mates: [] }).view, null, "no view: null");
  // packed for the direct link (one packet, about 1 KB; the full 3v3 view was 2.6 KB and went over the relays only)
  const pl = (i, kind) => ({ kind, id: 1000 + i, key: `p${i}`, name: `AVeryLongPlayerName${i}xx`, mmr: 1500 + i, tier: 17, div: 3, peak: 1600 + i, peakRank: { tier: 18, div: 1 }, region: "eu", org: "Karmine Corp Academy", orgName: "Karmine Corp Academy", age: 21, games: 120, trend: 14, rec: [3, 2], crew: { role: "x" } });
  const big = { mode: 3, me: pl(0, "u"), mates: [pl(1, "p"), pl(2, "p")], opps: [pl(3, "r"), pl(4, "p"), pl(5, "c")], chance: 48, winGain: 9, lossCost: -11, wait: 8000, autoStart: 5, age: 300, you: 1001 };
  const mates3 = [0, 1, 2].map((i) => ({ name: `AVeryLongPlayerName${i}xx`, game: "ready", you: i === 1, host: i === 0, ready: "ready", mmr: 1500, tier: 17, div: 3 }));
  const body = { mode: 3, kind: "ranked", phase: "found", mates: mates3, view: P.packView(big), _m: "abcdef012345" };
  assert.ok(JSON.stringify(body).length < 950, `party:state with the view fits the link: ${JSON.stringify(body).length} bytes`);
  const back = P.clean("party:state", body).view;
  assert.equal(back.you, 1001);
  assert.equal(back.opps[2].kind, "c");
  assert.equal(back.mates[0].name, "AVeryLongPlayerName1xx");
  assert.equal(back.me.peakRank.tier, 18);
  assert.equal(back.opps[0].org, null, "no org over the link");
  // titles in co-op: each player's look with its effect travels with the join and the host's titles (the owner's
  // animated title showed as his Rocket League title for the others)
  const j = P.clean("match:joined", { match: "rk9", name: "Xolden", title: "x\tHEARTBEAT", look: { text: "HEARTBEAT", color: "#ff3355", glow: "", fx: "heartbeat" } });
  assert.deepEqual({ ...j.look }, { text: "HEARTBEAT", color: "FF3355", glow: "", fx: "heartbeat" });
  const tl = P.clean("match:titles", { match: "rk9", lines: [], looks: [{ key: "ikwyyy", text: "GLITCH", color: "00FF88", fx: "glitch" }, { key: "bad\tkey", text: "X" }, { key: "Bot", text: "", fx: "x" }, { key: "Bot2", text: "PRO", fx: "<b>" }] });
  assert.equal(tl.looks.length, 2, "a broken key and an empty text are left out");
  assert.equal(tl.looks[0].fx, "glitch");
  assert.equal(tl.looks[1].fx, null, "an effect that is no id: none");
});

/** a fake game for the host: the plugin's status follows the commands, a friend joins, RLBot brings the bots */
function fakeHost(o = {}) {
  const sent = [];
  const told = [];
  const stages = [];
  let st = { alive: true, where: "menu", coop: null };
  const joined = new Map();
  const failed = new Map();
  let clock = 0;
  const io = {
    prepare: async () => (o.prepare ? o.prepare() : { ok: true }),
    spawnBots: async (cars) => {
      if (o.bots === false) return { ok: false, why: "bots" };
      st.coop.bots = cars.length;
      if (o.botsLoad !== false) st.coop.botsReady = cars.length;
      return { ok: true };
    },
    bmSend: (b) => {
      sent.push(b);
      if (b.action === "host" && !o.noLobby) st.coop = { role: "host", match: b.match, phase: "listening", humans: 1, bots: 0, me: "ikwy-epic" };
      if (b.action === "start" && st.coop) st.coop.phase = "playing";
      return true;
    },
    status: () => st,
    tell: (id, type, body) => {
      told.push([id, type, body]);
      if (type === "match:join") {
        if (o.friendFails) failed.set(id, "join");
        else if (!o.friendNever) {
          joined.set(id, { name: "quin-steam" });
          st.coop.humans = 2;
        }
      }
    },
    joined: () => joined,
    failed: () => failed,
    stage: (s) => stages.push(s),
    cancelled: () => !!o.cancel && o.cancel(),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
  };
  return { io, sent, told, stages, set: (x) => (st = x) };
}
const MATCH = { id: "rk7", num: M.numOf("rk7"), mode: 2, friends: [{ id: "pair1", name: "quindub" }], cars: [{ name: "Zen", team: 1 }, { name: "Vatira", team: 1 }] };

test("host start: game, lobby, the friend joins, bots, kickoff, in that order", async () => {
  const f = fakeHost();
  const r = await M.hostMatch(MATCH, f.io);
  assert.equal(r.ok, true, r.why);
  assert.deepEqual(f.stages, ["game", "lobby", "joining", "bots", "kickoff", "playing"]);
  assert.deepEqual(r.names, { me: "ikwy-epic", friends: { pair1: "quin-steam" }, teams: { pair1: 0 } });
  assert.deepEqual(f.sent.map((b) => b.action), ["host", "start"]);
  assert.equal(f.sent[0].teamSize, 2);
  assert.equal(f.sent[0].humans, 2);
  assert.equal(f.sent[1].how, "reset");
  assert.equal(f.sent[1].seconds, 300);
  assert.deepEqual(f.told[0].slice(0, 2), ["pair1", "match:join"]);
  assert.equal(f.sent[0].freeplay, 0, "no setting given: stays on the end screen");
  // the owner: after the end everyone into their own free play (the setting "after the co-op match")
  const g = fakeHost();
  await M.hostMatch(MATCH, { ...g.io, freeplay: 10 });
  assert.equal(g.sent[0].freeplay, 10);
});

test("host start: a friend who cannot join, a lobby that never opens, a cancel: given up, the plugin told to stop", async () => {
  let f = fakeHost({ friendFails: true });
  let r = await M.hostMatch(MATCH, f.io);
  assert.deepEqual([r.ok, r.why], [false, "friend: join"]);
  assert.equal(f.sent.at(-1).action, "stop");

  f = fakeHost({ friendNever: true });
  r = await M.hostMatch(MATCH, f.io);
  assert.deepEqual([r.ok, r.why], [false, "joining"], "waits its time, then gives up");

  f = fakeHost({ noLobby: true });
  r = await M.hostMatch(MATCH, f.io);
  assert.deepEqual([r.ok, r.why], [false, "lobby"]);

  f = fakeHost({ prepare: () => ({ ok: false, why: "normal" }) });
  r = await M.hostMatch(MATCH, f.io);
  assert.deepEqual([r.ok, r.why], [false, "normal"]);
  assert.deepEqual(f.stages, ["game"]);

  f = fakeHost({ bots: false });
  r = await M.hostMatch(MATCH, f.io);
  assert.deepEqual([r.ok, r.why], [false, "bots"]);

  let n = 0;
  f = fakeHost({ cancel: () => ++n > 3 });
  r = await M.hostMatch(MATCH, f.io);
  assert.equal(r.why, "cancelled");
});

test("host start: the plugin's own failure stops it with its why", async () => {
  const f = fakeHost();
  const send = f.io.bmSend;
  f.io.bmSend = (b) => {
    send(b);
    if (b.action === "host") f.io.status().coop.phase = "failed";
    if (b.action === "host") f.io.status().coop.why = "the match did not open";
    return true;
  };
  const r = await M.hostMatch(MATCH, f.io);
  assert.deepEqual([r.ok, r.why], [false, "game: the match did not open"]);
});

test("friend join: the port, the plugin's join, the name back", async () => {
  let clock = 0;
  const num = M.numOf("rk7");
  const st = { alive: true, coop: null };
  const sent = [];
  const io = {
    num,
    openJoin: async () => true,
    bmSend: (b) => {
      sent.push(b);
      if (b.action === "join") st.coop = { role: "join", match: b.match, phase: "joined", me: "quin-steam" };
      return true;
    },
    status: () => st,
    cancelled: () => false,
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
  };
  assert.deepEqual(await M.joinMatch({ id: "rk7", mode: 2 }, io), { ok: true, name: "quin-steam" });
  assert.equal(sent[0].port, 7777);
  assert.equal(sent[0].freeplay, 0);
  await M.joinMatch({ id: "rk7", mode: 2 }, { ...io, freeplay: 20 });
  assert.equal(sent[sent.length - 1].freeplay, 20, "the friend goes to free play too");
  assert.deepEqual(await M.joinMatch({ id: "rk7", mode: 2 }, { ...io, openJoin: async () => false }), { ok: false, why: "port" });
  st.coop = null;
  const never = await M.joinMatch({ id: "rk7", mode: 2 }, { ...io, bmSend: (b) => (sent.push(b), true) });
  assert.deepEqual(never, { ok: false, why: "join" });
  assert.equal(sent.at(-1).action, "stop");
});

test("a match's number for the plugin: whole, stable, in range", () => {
  assert.equal(M.numOf("rk12"), M.numOf("rk12"));
  assert.notEqual(M.numOf("rk12"), M.numOf("rk13"));
  for (const id of ["rk1", "rk999999", "x"]) {
    const n = M.numOf(id);
    assert.ok(Number.isInteger(n) && n >= 100000 && n < 2147483647, String(n));
  }
});

test("reading the scoreboard: the host and the friend by their game names, the bots, the winner", () => {
  const ev = {
    blue: 3,
    orange: 2,
    overtime: true,
    players: [
      { name: "quin-steam", team: 0, bot: false, goals: 2, score: 500 },
      { name: "ikwy-epic", team: 0, bot: false, goals: 1, score: 400 },
      { name: "Zen", team: 1, bot: true, goals: 2, score: 450 },
    ],
  };
  const r = M.readResult(ev, { me: "ikwy-epic", friends: { pair1: "quin-steam" } });
  assert.equal(r.won, true);
  assert.deepEqual(r.score, [3, 2]);
  assert.equal(r.ot, true);
  assert.equal(r.me.name, "ikwy-epic");
  assert.equal(r.friends.pair1.name, "quin-steam");
  assert.equal(r.bots.length, 1);
  // a name renamed in the game: the humans on blue, in order, the host first
  const r2 = M.readResult(ev, { me: "", friends: { pair1: "" } });
  assert.equal(r2.me.name, "quin-steam");
  assert.equal(r2.friends.pair1.name, "ikwy-epic");
});

// ------------------------------------------------------------------ ranked's side (ranked/coop.js)

function rankedApi(over = {}) {
  const R = require("../core/plugins/ranked/rating");
  const W = require("../core/plugins/ranked/world");
  const X = require("../core/plugins/ranked/texts");
  const players = [
    { id: 1, name: "ikwy", teamId: 10 },
    { id: 2, name: "quindub", teamId: 10, rlcCoop: "pair1" },
    { id: 3, name: "Zen", teamId: 20 },
  ];
  const d = { me: { party: { mates: [{ pid: 2 }] } }, pending: null };
  const friend = { id: "pair1", playerId: 2, name: "quindub", online: true, inParty: true, game: "ready", why: "" };
  const svc = { version: 2, friends: () => [friend], friendOfPlayer: (pid) => (pid === 2 ? friend : null), sendResult: () => {}, phase: () => {}, remove: () => true, invite: () => ({ ok: true, name: "quindub" }) };
  // over.bm: car-presets' bm-plugin service (only when a test gives one); every other name is the coop service
  const bm = over.bm || null;
  const ctx = { services: { has: (n) => (n === "bm-plugin" ? !!bm : n !== "clan-tag"), get: (n) => (n === "bm-plugin" ? bm : svc) }, log: { info() {}, warn() {}, error() {} }, game: { get: () => null } };
  const api = {
    ctx,
    R,
    W,
    X,
    safe: (w, f, fb) => {
      try {
        return f();
      } catch (e) {
        return fb;
      }
    },
    playerOf: (s, id) => s.players.find((p) => p.id === Number(id)) || null,
    userOf: (s) => s.players[0],
    data: () => d,
    world: () => ({ pros: {}, top: null }),
    partyIds: (dd) => (dd.me.party ? dd.me.party.mates.map((x) => x.pid) : []),
    mateOf: (dd, pid) => (dd.me.party ? dd.me.party.mates.find((x) => x.pid === pid) || null : null),
    startParty: () => {},
    dropMate: () => {},
    isPro: () => true,
    ...over,
  };
  return { co: makeCoop(api), state: { players }, d, friend };
}

test("ranked: a co-op friend is never drawn by the AI, plays no sim, waits for their game", () => {
  const { co, state, d, friend } = rankedApi();
  assert.equal(co.isCoopId(state, 2), true);
  assert.equal(co.isCoopId(state, 3), false);
  assert.deepEqual(co.coopMates(state, d), [2]);
  assert.deepEqual(co.skipKeys(state, d), [], "in the party: theirs to play");
  assert.deepEqual(co.skipKeys(state, { me: { party: null } }), ["p2"], "not in the party: never drawn by the AI");
  assert.equal(co.queueCheck(state, d, "sim"), "coopSim");
  assert.equal(co.queueCheck(state, d, "rl"), null);
  friend.game = "starting";
  assert.equal(co.queueCheck(state, d, "rl"), "coopGame");
  friend.online = false;
  assert.equal(co.queueCheck(state, d, "rl"), "coopAway");
  assert.equal(co.queueCheck(state, { me: { party: null } }, "sim"), null, "without a co-op friend: as always");
});

test("a friend at the other club: found on orange (also when renamed in the game), the host's side still blue", () => {
  const ev = { match: 9, blue: 2, orange: 3, overtime: false, players: [
    { name: "host-rl", team: 0, bot: false, goals: 1 },
    { name: "Mate", team: 0, bot: true },
    { name: "rival-renamed", team: 1, bot: false, goals: 2 },
    { name: "Opp", team: 1, bot: true, goals: 1 },
  ] };
  const r = M.readResult(ev, { me: "host-rl", friends: { f9: "rival-rl" }, teams: { f9: 1 } });
  assert.equal(r.friends.f9.name, "rival-renamed", "the human left on orange");
  assert.equal(r.won, false);
  assert.deepEqual(r.score, [2, 3]);
});

test("ranked: the plugin's scoreboard becomes ranked's result (lines in the match's order, the bots by their car names)", () => {
  const { co, state } = rankedApi();
  const p = {
    id: "rk7",
    mode: 2,
    mates: [{ key: "p2", kind: "p", id: 2, name: "quindub" }],
    opps: [
      { key: "p3", kind: "p", id: 3, name: "Zen" },
      { key: "r9", kind: "r", id: 9, name: "Joreuz" },
    ],
    coop: { friends: [2], bots: [{ key: "p3", id: 3, name: "Zen", team: 1 }, { key: "r9", id: 9, name: "Joreuz", team: 1 }] },
  };
  const ev = {
    won: true,
    score: [3, 1],
    ot: false,
    me: { name: "ikwy-epic", goals: 1, assists: 1, saves: 2, shots: 3, score: 380 },
    friends: { pair1: { name: "quin", goals: 2, assists: 0, saves: 1, shots: 4, score: 520 } },
    bots: [{ name: "Joreuz", team: 1, goals: 1, score: 300 }, { name: "Zen", team: 1, goals: 0, score: 200 }],
  };
  const r = co.resultOf(state, p, ev);
  assert.equal(r.won, true);
  assert.deepEqual(r.score, [3, 1]);
  assert.equal(r.how, "rl");
  assert.deepEqual(r.line, { goals: 1, assists: 1, saves: 2, shots: 3, mvp: false }, "the friend had the best score");
  assert.deepEqual(r.lines.mine.map((l) => [l.id, l.name, l.goals]), [[1, "ikwy", 1], [2, "quindub", 2]]);
  assert.deepEqual(r.lines.theirs.map((l) => [l.id, l.goals, l.score]), [[3, 0, 200], [9, 1, 300]]);
});

test("ranked together: the match gets our ranked board (with the ranks ranked handed over) before the coop start", async () => {
  const boards = [];
  let started = null;
  const bm = { sendRankedBoard: (m) => (boards.push({ m, beforeStart: !started }), true) };
  const { co, state, d } = rankedApi({ bm });
  co.svc().startMatch = async (m) => ((started = m), { ok: true });
  d.pending = {
    id: "rk9",
    mode: 2,
    mates: [{ key: "p2", kind: "p", id: 2, name: "quindub", mmr: 1000 }],
    opps: [
      { key: "p3", kind: "p", id: 3, name: "Zen", mmr: 1000 },
      { key: "r9", kind: "r", id: 9, name: "Joreuz", mmr: 1000 },
    ],
    pool: [],
  };
  const rank = { i: 15, div: 2, de: "Champion I · Div III", en: "Champion I · Div III", icon: "champion-1" };
  const opp = { i: 14, div: 0, de: "Diamond III", en: "Diamond III", icon: "diamond-3" };
  let done = null;
  const diffs = [];
  const deps = {
    mainFn: () => (player, team, points, club, home, diff) => (diffs.push(diff), { name: player.name }),
    topAnchor: () => null,
    teamOf: () => ({ id: 10, name: "Club" }),
    awayClub: () => ({ id: 20, name: "Other" }),
    makeGhost: (x) => x,
    effRating: () => 60,
    started: (id, r) => (done = r),
    rankParts: { rank, opp },
  };
  const r = co.play(state, d, deps);
  assert.equal(r.ok, true);
  assert.ok(diffs.length === 2 && diffs.every((x) => x.rlcRanked === true), "the bots are built as ranked ones: no strength settings on top");
  assert.equal(boards.length, 1, "the board goes out (playMatch, which sends it for ranked's own fixtures, never runs here)");
  assert.equal(boards[0].beforeStart, true, "before the coop start, which hands it on to the friend");
  assert.deepEqual([boards[0].m.mode, boards[0].m.rank, boards[0].m.opp], [2, rank, opp]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(started && done && done.ok);
});

test("host start and friend join: Rocket League closed (or crashed) is noticed within seconds, not after the step's time", async () => {
  const f = fakeHost();
  const send = f.io.bmSend;
  f.io.bmSend = (b) => {
    send(b);
    if (b.action === "host") f.set({ alive: false, where: "none", coop: null }); // the game went away
    return true;
  };
  const r = await M.hostMatch(MATCH, f.io);
  assert.deepEqual([r.ok, r.why], [false, "game: closed"]);
  let clock = 0;
  const j = await M.joinMatch({ id: "rk7", mode: 2 }, { num: 1, openJoin: async () => true, bmSend: () => true, status: () => ({ alive: false }), cancelled: () => false, sleep: async (ms) => { clock += ms; }, now: () => clock });
  assert.deepEqual(j, { ok: false, why: "closed" });
  assert.ok(clock < 20000, "noticed after about 10 s");
});

test("host start: the kickoff waits for the bots to have loaded, at most a minute", async () => {
  const f = fakeHost({ botsLoad: false });
  const r = await M.hostMatch(MATCH, f.io);
  assert.equal(r.ok, true, "it goes on after the wait");
  assert.deepEqual(f.sent.map((b) => b.action), ["host", "start"]);
});

test("host start: bots that never say they have loaded do not hold the kickoff for a minute", async () => {
  // the original bots: 17 of 17 co-op matches of a user played a minute, and were put back to 0:0 then
  const run = async (o, says) => {
    const f = fakeHost(o);
    let t = 0;
    f.io.sleep = async (ms) => void (t += ms);
    f.io.now = () => t;
    if (says != null) f.io.reports = () => says;
    const r = await M.hostMatch(MATCH, f.io);
    assert.equal(r.ok, true);
    return t;
  };
  const silent = await run({ botsLoad: false }, 0);
  assert.ok(silent >= 15000 && silent < 20000, `about 15 s to load: ${silent}`);
  const all = await run({}, 99);
  assert.ok(all < 5000, `everybody has said it: at once (${all})`);
  const lost = await run({ botsLoad: false }, 1);
  assert.ok(lost >= 60000 && lost < 65000, `one that should say it and does not: the minute (${lost})`);
});

test("host start: which bots will say they have loaded is read from their files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-reports-"));
  try {
    const car = (n, toml, spec) => {
      const f = path.join(dir, `${n}.bot.toml`);
      fs.writeFileSync(f, toml);
      if (spec) fs.writeFileSync(path.join(dir, `${n}.bots.json`), JSON.stringify(spec));
      return { type: "rlbot", botToml: f };
    };
    const relay = 'run_command = "python #bots_relay"';
    const cars = [
      car("ours", relay, { ready: { box: "C:\\box" } }),
      car("watched", relay, { ready: { box: null } }), // an original bot in ranked: the relay only looks
      car("old", 'run_command = "python"', { ready: { box: "C:\\box" } }), // the relay's file of an earlier match
      car("original", 'run_command = "python"'),
      { type: "psyonix", skill: "Pro" },
    ];
    const g = require("../core/plugins/coop/game").makeGame({ ctx: { game: { get: () => null }, log: { info() {}, warn() {} } }, log: { info() {}, warn() {} } });
    assert.equal(g.reports(cars), 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("party state: each mate's rank as the host has it, bounded", () => {
  const st = P.clean("party:state", { mode: 2, phase: "idle", mates: [{ name: "champ", host: true, mmr: 1477, tier: 9, div: 2 }, { name: "x", mmr: 99999, tier: 99, div: 9 }, { name: "y" }] });
  assert.deepEqual([st.mates[0].mmr, st.mates[0].tier, st.mates[0].div], [1477, 9, 2]);
  assert.deepEqual([st.mates[1].mmr, st.mates[1].tier, st.mates[1].div], [5000, 30, 4]);
  assert.deepEqual([st.mates[2].mmr, st.mates[2].tier], [null, -1], "no rank known: none shown");
});

test("a match result carries the match's sides for the friend's own save (bounded)", () => {
  const b = P.clean("match:result", { match: "rk1", mode: 2, won: true, score: [3, 1], teamMmr: 1234.6, oppMmr: 99999, mmr: { before: 1000, after: 1009, delta: 9 } });
  assert.equal(b.teamMmr, 1235);
  assert.equal(b.oppMmr, 5000, "capped");
  assert.equal(P.clean("match:result", { match: "rk1", mode: 2 }).teamMmr, 0, "an older host sends none: 0, the friend uses its own MMR");
});

test("a friend on the other side (the shared queue put them there): their line theirs, their result turned round", () => {
  const sent = [];
  const { co, state } = rankedApi();
  // the service records the result each friend gets
  const svc = co.svc();
  svc.sendResult = (pid, body) => sent.push({ pid, body });
  const p = {
    id: "rk8",
    mode: 1,
    pool: [2],
    userMmr: 900,
    mates: [],
    opps: [{ key: "p2", kind: "p", id: 2, name: "quindub", mmr: 950 }],
    coop: { friends: [2], bots: [] },
  };
  const ev = { won: true, score: [2, 1], ot: false, me: { name: "ikwy", goals: 2, score: 400 }, friends: { pair1: { name: "quin", goals: 1, score: 300 } }, bots: [] };
  const r = co.resultOf(state, p, ev);
  assert.deepEqual(r.lines.mine.map((l) => l.id), [1]);
  assert.deepEqual(r.lines.theirs.map((l) => [l.id, l.goals]), [[2, 1]], "the friend's line on the other side, no bot line for them");
  co.sendResults(state, { me: {} }, p, { won: true, score: [2, 1], ot: false }, r, { 2: 950 });
  assert.equal(sent.length, 1);
  const b = sent[0].body;
  assert.equal(b.won, false, "the host won, so the friend lost");
  assert.deepEqual(b.score, [1, 2], "their own goals first");
  const you = b.lines.find((l) => l.you);
  assert.equal(you.team, 0, "the friend's own side is team 0 on their screen");
  assert.equal(b.lines.find((l) => l.id === 1).team, 1);
});

test("party messages: the friend's own search in the shared queue and its state; a 1v1 match to join", () => {
  assert.deepEqual(P.clean("q:enter", { mode: 1, game: "ready" }), { mode: 1, game: "ready" });
  assert.deepEqual(P.clean("q:enter", { mode: 9, game: "x" }), { mode: 3, game: "off" });
  assert.deepEqual(P.clean("q:leave", { anything: 1 }), {});
  const st = P.clean("q:state", { phase: "found", mode: 2, view: P.packView({ mode: 2, me: { kind: "u", id: 1, name: "Host", mmr: 900 }, mates: [], opps: [{ kind: "p", id: 2, name: "Friend", mmr: 950 }], chance: 50, you: 2 }), why: "" });
  assert.equal(st.phase, "found");
  assert.equal(st.view.opps[0].id, 2);
  assert.equal(P.clean("q:state", { phase: "nonsense" }).phase, "idle");
  assert.equal(P.clean("match:join", { match: "rk8", mode: 1, team: 1 }).mode, 1);
  assert.equal(P.clean("match:join", { match: "rk8", mode: 4 }), null);
});

test("party messages: a stream goes live or ends, a line for its chat (bounded, no line breaks)", () => {
  assert.deepEqual(P.clean("live:state", { on: true, title: "Ranked mit Chat", viewers: 812.4 }), { on: true, title: "Ranked mit Chat", viewers: 812 });
  assert.deepEqual(P.clean("live:state", { on: "yes", title: "x" }), { on: false });
  assert.deepEqual(P.clean("live:chat", { text: "  what a save\n\nGG  " }), { text: "what a save GG" });
  assert.equal(P.clean("live:chat", { text: "   " }), null);
  assert.equal(P.clean("live:chat", { text: "x".repeat(500) }).text.length, 120);
});

test("the real people of a match: co-op friends among mates (team 0) and opponents (team 1), bots not", () => {
  const { co, state } = rankedApi();
  state.players.push({ id: 4, name: "other", teamId: 10, rlcCoop: "pair2" });
  const p = { mates: [{ kind: "p", id: 2 }, { kind: "r", id: 9 }], opps: [{ kind: "p", id: 4 }, { kind: "p", id: 3 }] };
  assert.deepEqual([...co.humansOf(state, p)], [[2, 0], [4, 1]]);
});

test("shared queue: the allowed MMR gap widens with the wait; a seat on a random side, closest in MMR", () => {
  const POOL = require("../core/plugins/ranked/pool");
  assert.equal(POOL.gap(0), 120);
  assert.equal(POOL.gap(30), 360);
  assert.equal(POOL.gap(9999), 700);
  const now = 100000;
  assert.equal(POOL.fits({ mode: 1, mmr: 1000, since: now }, { mode: 1, mmr: 1100, since: now }, now), true);
  assert.equal(POOL.fits({ mode: 1, mmr: 1000, since: now }, { mode: 1, mmr: 1300, since: now }, now), false, "too far at once");
  assert.equal(POOL.fits({ mode: 1, mmr: 1000, since: now - 30000 }, { mode: 1, mmr: 1300, since: now }, now), true, "after 30 s it fits");
  assert.equal(POOL.fits({ mode: 2, mmr: 1000, since: now }, { mode: 1, mmr: 1000, since: now }, now), false, "another mode");
  const free = (e) => e.kind !== "p";
  // 1v1: always the other side
  const one = { mode: 1, mates: [], opps: [{ kind: "r", mmr: 990 }] };
  assert.deepEqual(POOL.seat(one, 1000, () => 0.1, free), { side: "opps", k: 0 });
  // 2v2: the random number picks the side, the closest MMR the seat
  const two = { mode: 2, mates: [{ kind: "r", mmr: 800 }], opps: [{ kind: "r", mmr: 700 }, { kind: "r", mmr: 1010 }] };
  assert.deepEqual(POOL.seat(two, 1000, () => 0.1, free), { side: "mates", k: 0 });
  assert.deepEqual(POOL.seat(two, 1000, () => 0.9, free), { side: "opps", k: 1 });
  // a party mate is no seat: the other side
  const party = { mode: 2, mates: [{ kind: "p", mmr: 1000 }], opps: [{ kind: "r", mmr: 1000 }, { kind: "r", mmr: 1000 }] };
  assert.equal(POOL.seat(party, 1000, () => 0.1, free).side, "opps");
  assert.equal(POOL.seat({ mode: 1, mates: [], opps: [{ kind: "p", mmr: 1 }] }, 1000, () => 0.5, free), null);
});

test("party messages: the friend's own match from the host's queue, and what comes back from it", () => {
  const view = P.packView({ mode: 1, me: { kind: "p", id: 7, name: "Friend", mmr: 1000 }, mates: [], opps: [{ kind: "r", id: 9, name: "Zen", mmr: 990 }], chance: 51, you: 7 });
  const m = P.clean("q:match", { match: "rq3", mode: 1, seconds: 300, diff: { level: 3 }, bots: [{ team: 1, seat: 0, points: 2.5, player: { id: 9, name: "Zen", rating: 80 }, club: { name: "X" } }], view });
  assert.equal(m.bots.length, 1);
  assert.equal(m.bots[0].team, 1);
  assert.equal(m.view.me.id, 7);
  assert.equal(P.clean("q:match", { match: "rq3", bots: [{ team: 1, player: null }] }), null, "a bot without a player");
  assert.equal(P.clean("q:match", { match: "rq3", bots: [{ player: { blob: "x".repeat(30000) } }] }), null, "a player too big");
  const r = P.clean("q:run", { match: "rq3", kind: "result", won: true, score: [3, 1], ot: false, me: { name: "Friend", goals: 2 }, bots: [{ name: "Zen", team: 1, goals: 1 }] });
  assert.deepEqual(r.score, [3, 1]);
  assert.equal(r.me.goals, 2);
  assert.equal(r.bots[0].team, 1);
  assert.equal(P.clean("q:run", { match: "rq3", kind: "nonsense" }).kind, "failed");
});

test("shared queue: friends who fit form a match of their own (the longest waiting first), sides at random, the server blue", () => {
  const POOL = require("../core/plugins/ranked/pool");
  const now = 1e6;
  const e = (pid, mode, mmr, ago) => ({ pid, mode, mmr, since: now - ago * 1000 });
  // two 1v1 searches close in MMR: one match; a far one and another mode stay
  assert.deepEqual(POOL.groups([e(1, 1, 1000, 5), e(2, 1, 1060, 3), e(3, 1, 1900, 1), e(4, 2, 1000, 0)], now), [[1, 2]]);
  // 2v2: up to four friends in one match
  assert.deepEqual(POOL.groups([e(1, 2, 1000, 9), e(2, 2, 1020, 8), e(3, 2, 990, 7), e(4, 2, 1010, 6), e(5, 2, 1000, 5)], now), [[1, 2, 3, 4]]);
  // a lone search: no group (it gets its own match later)
  assert.deepEqual(POOL.groups([e(1, 3, 1000, 1)], now), []);
  // sides: the first (the server) blue; 1v1: the other orange; a full side takes nobody more
  assert.deepEqual(POOL.sides([7, 8], 1, () => 0.1), { 7: 0, 8: 1 });
  const s = POOL.sides([1, 2, 3, 4], 2, () => 0.1);
  assert.equal(s[1], 0);
  assert.equal(Object.values(s).filter((t) => t === 0).length, 2);
  assert.equal(Object.values(s).filter((t) => t === 1).length, 2);
});

test("party messages: a friends' match (the server's joiners with their link, a joiner's link), go and peer", () => {
  const key = "ab".repeat(32);
  const host = P.clean("q:match", { match: "rq9", mode: 1, bots: [], duel: { role: "host", peers: [{ pid: 12, name: "Y", team: 1, link: "0123456789ab", key, addrs: ["[2001:db8::1]:7790", "1.2.3.4:7790", "evil"] }] } });
  assert.equal(host.duel.role, "host");
  assert.deepEqual(host.duel.peers[0].addrs, ["[2001:db8::1]:7790", "1.2.3.4:7790"]);
  assert.equal(P.clean("q:match", { match: "rq9", bots: [], duel: { role: "host", peers: [{ pid: 1, link: "zz", key }] } }), null, "a link id that is not 6 bytes of hex");
  const join = P.clean("q:match", { match: "rq9", mode: 1, bots: [], duel: { role: "join", link: "0123456789ab", key, team: 1, server: 11, addrs: ["1.2.3.4:7790"] } });
  assert.equal(join.duel.team, 1);
  assert.equal(join.duel.server, 11);
  assert.equal(P.clean("q:match", { match: "rq9", bots: [], duel: { role: "join", link: "0123456789ab", key: "short" } }), null);
  assert.deepEqual(P.clean("q:go", { match: "rq9", stop: true }), { match: "rq9", stop: true });
  assert.deepEqual(P.clean("q:peer", { match: "rq9", pid: 12, name: "Y", joined: true }), { match: "rq9", pid: 12, name: "Y", joined: true, why: "" });
  const r = P.clean("q:run", { match: "rq9", kind: "result", won: true, score: [2, 1], me: { name: "X", goals: 2 }, friends: { 12: { name: "Y", team: 1, goals: 1 }, evil: {} }, bots: [] });
  assert.deepEqual(Object.keys(r.friends), ["12"]);
  assert.equal(r.friends[12].team, 1);
  assert.equal(P.clean("q:run", { match: "rq9", kind: "join" }).kind, "join");
});

test("co-op ranked: the host's Rocket League gets the quick chat settings, a career match and a friend's game do not", () => {
  const quick = { token: "a".repeat(32), slots: Array.from({ length: 16 }, (_, i) => i), teams: [true, false, false, false] };
  const host = M.menuCommand({ on: true, mode: 2, career: false, canSearch: true, quick, clan: null, lang: "en" });
  assert.deepEqual(host.quick, { ...quick, file: false });
  assert.equal(host.matchKind, "ranked"); // the plugin takes the settings in ranked only
  assert.equal(host.title, "Ranked 2v2 \u00b7 Co-op");
  assert.equal(host.canSearch, true);
  // our menu off: the quick chat still goes out, the menu stays off
  const off = M.menuCommand({ on: false, mode: 2, career: false, canSearch: false, quick, clan: null, lang: "en" });
  assert.equal(off.on, false);
  assert.equal(off.quick.token, quick.token);
  // a friend's game (no settings), a career match
  assert.equal("quick" in M.menuCommand({ on: true, mode: 2, career: false, quick: null, clan: null, lang: "en" }), false);
  assert.equal("quick" in M.menuCommand({ on: true, mode: 3, career: true, label: "Major 1", quick, clan: null, lang: "en" }), false);
  assert.equal(M.menuCommand({ on: false, mode: 2, career: false, quick: null, clan: null, lang: "en" }), null);
});
