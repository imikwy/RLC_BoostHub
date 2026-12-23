"use strict";

// what a review of the shared career found: each of these went wrong once
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../core/plugins/together/matches");
const W = require("../core/plugins/together/world");
const { Parcels, FAST } = require("../core/plugins/together/parcel");
const { Host, Member } = require("../core/plugins/together/session");

function career() {
  const teams = [10, 20, 30].map((id) => ({ id, name: "Club " + id, playerIds: [1, 2, 3].map((n) => id - 10 + n) }));
  const players = teams.flatMap((t) => t.playerIds.map((id) => ({ id, name: "p" + id, teamId: t.id, rating: 60, wage: 100, contractSeasons: 1, followers: 100 })));
  const f = { id: 2, homeId: 20, awayId: 30, date: "2026-04-11", played: false, bestOf: 7, games: [], homeWins: 0, awayWins: 0 };
  return { mode: "player", schemaVersion: 46, currentDate: "2026-04-11", season: 1, userPlayerId: 1, userTeamId: 10, teams, players, fixtures: [f], events: [], cups: [] };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const next = (d) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);

/** a host and one member (player 11 of club 20), their messages direct; line.on = false: the host is away */
async function two(o = {}) {
  const s = career();
  const line = { on: true, told: [] };
  let mine = null;
  let member = null;
  const move = o.move || ((st, pid, to) => {
    const p = W.byId(st.players, pid);
    const from = W.byId(st.teams, p.teamId);
    from.playerIds = from.playerIds.filter((x) => x !== pid);
    W.byId(st.teams, to).playerIds.push(pid);
    p.teamId = to;
    return { ok: true };
  });
  const host = new Host({
    state: () => s, me: () => ({ name: "h" }), later: (fn) => setImmediate(fn), move,
    tell: (_id, type, body) => line.on && member && member.got(type, body),
    parcel: async (_id, kind, data, meta) => line.on && (member.parcel(kind, data, meta), true),
  });
  host.open(1);
  host.add({ id: "p1", name: "ale", pid: 11 });
  const day = o.day || ((st) => (st.currentDate = next(st.currentDate)));
  member = new Member({
    state: () => mine, schema: 46, rand: Math.random, day, log() {},
    engine: { addDays: next, advance: day }, league: { advance: day },
    tell: (type, body) => (line.told.push([type, body]), line.on && host.got("p1", type, body)),
    parcel: async () => true,
  });
  member.pid = 11;
  member.hello();
  await wait(60);
  mine = { mode: "player", schemaVersion: 46, inbox: [], rlcCore: { plugins: {} } };
  W.settle(mine, member.world, 11, { mine: false });
  return { s, host, member, line, mine: () => mine, me: () => W.byId(mine.players, 11), there: () => W.byId(s.players, 11), stop: () => host.stop() };
}

test("a move that is decided on a day a member lives through reaches the world", async () => {
  const day = (st) => {
    st.currentDate = next(st.currentDate);
    const p = W.byId(st.players, 11);
    (p.teamId = 30), (p.wage = 900);
  };
  const t = await two({ day });
  t.s.currentDate = "2026-04-12";
  t.host.changed();
  await wait(60);
  assert.deepEqual([t.there().teamId, t.there().wage], [30, 900]);
  t.host.changed();
  await wait(60);
  assert.deepEqual([t.me().teamId, t.me().wage, t.member.pending], [30, 900, null]);
  t.stop();
});

test("a decision made while the host is away is told when they are back, also after the save was opened again", async () => {
  const t = await two();
  t.line.on = false;
  t.me().wage = 500;
  t.member.me("");
  assert.equal(t.there().wage, 100);
  const keep = t.member.keep();
  assert.equal(keep.pending.self.wage, 500);
  t.member.resume(JSON.parse(JSON.stringify(keep)));
  t.line.on = true;
  t.member.hello();
  assert.equal(t.there().wage, 500);
  t.stop();
});

test("a move the host cannot carry out during a match is asked again, and its terms do not come without it", async () => {
  let busy = true;
  const t = await two({ move: (st, pid, to) => (busy ? { ok: false, why: "match" } : ((W.byId(st.players, pid).teamId = to), { ok: true })) });
  t.member.decide({ self: { wage: 700 }, teamId: 30 });
  t.member.stand(t.mine());
  assert.deepEqual([t.there().teamId, t.there().wage], [20, 100]);
  assert.ok(t.member.pending && t.member.pending.later);
  busy = false;
  t.member.pending.later -= 11000;
  t.member.me("");
  assert.deepEqual([t.there().teamId, t.there().wage], [30, 700]);
  t.stop();
});

test("the marks of a day stay until the date moves", async () => {
  const t = await two();
  t.host.done(null, true);
  t.member.done(true);
  assert.equal(t.host.day().done, 2, "asked to pass, but it has not");
  t.s.currentDate = "2026-04-12";
  t.host.check();
  assert.equal(t.host.day().done, 0);
  // and a line that was gone in between does not lose them
  await wait(60);
  t.mine().currentDate = "2026-04-12";
  t.member.done(true);
  t.host.online("p1", false);
  t.member.hello();
  assert.equal(t.host.day().done, 1);
  t.stop();
});

test("a broken world, or one of another version of the game, never gets into a save", () => {
  const s = career();
  const w = W.worldOf(s);
  assert.equal(W.sound(w, 11, 46), true);
  assert.equal(W.sound(w, 11, 47), false);
  assert.equal(W.sound(w, 99, 46), false);
  assert.equal(W.sound({ ...w, teams: undefined }, 11, 46), false);
  const mine = { ...career(), userPlayerId: 11 };
  const before = JSON.stringify(mine);
  assert.equal(W.settle(mine, { players: [] }, 11), null);
  assert.equal(JSON.stringify(mine), before);
});

test("a result: the match's own length, never into a match that runs, and nothing but what a result is", () => {
  const s = career();
  const game = { homeGoals: 2, awayGoals: 1, homeLines: [], awayLines: [], junk: "x".repeat(1000), homeScorers: [11, 777] };
  const r = { id: 2, homeId: 20, awayId: 30, bestOf: 1, homeWins: 1, awayWins: 0, games: [game] };
  const league = new Proxy({}, { get: () => () => {} });
  assert.equal(M.put(s, structuredClone(r), { by: 11, league, rand: Math.random }).ok, false, "one game does not win a best of seven");
  s.pendingMatch = 2;
  const four = { ...r, homeWins: 4, games: [game, game, game, game] };
  assert.equal(M.put(s, structuredClone(four), { by: 11, league, rand: Math.random }).why, "running");
  s.pendingMatch = null;
  assert.equal(M.put(s, structuredClone(four), { by: 11, league, rand: Math.random }).ok, true);
  assert.ok(!JSON.stringify(s.fixtures[0]).includes("junk"));
});

test("progress has its room per day, however many messages come", async () => {
  const t = await two();
  t.member.me("");
  const at = () => t.there().followers;
  for (let i = 0; i < 60; i++) t.host.got("p1", "w:me", { doing: "", m: { ...W.mine(t.mine()), followers: at() * 10, rating: 99 } });
  assert.ok(at() < 2e5, "followers " + at());
  assert.ok(t.there().rating < 70, "rating " + t.there().rating);
  t.stop();
});

test("a closed career sends nothing any more and does not fall over", async () => {
  const s = career();
  let now = s;
  const told = [];
  const host = new Host({ state: () => now, me: () => ({ name: now.players[0].name }), tell: (...a) => told.push(a), parcel: async () => true });
  host.open(1);
  host.add({ id: "p1", name: "ale", pid: 11 });
  host.got("p1", "w:hello", { v: 1, rev: 1, sign: host.sign });
  host.share();
  host.stop();
  now = null;
  const n = told.length;
  await wait(900);
  assert.equal(told.length, n);
});

test("heads of parcels alone cost nothing: a few at a time, only the real sizes", () => {
  const p = new Parcels({ fast: () => true, sure: async () => true, onParcel() {} });
  for (let i = 0; i < 200; i++) p.got("p:head", { x: "x" + i, n: Math.ceil(20e6 / FAST), len: 20e6, size: FAST, sum: "0", kind: "world", meta: {} });
  assert.ok(p.in.size <= 4, String(p.in.size));
  p.got("p:head", { x: "small", n: 1e6, len: 16e6, size: 16, sum: "0", kind: "world", meta: {} });
  assert.ok(!p.in.has("small"));
  p.stop();
});

test("the host's own match holds the day, also when the host says they are done", () => {
  const { look } = require("../core/plugins/together/clock");
  const p = (id, o) => ({ id, name: id, online: true, done: true, doneAt: 0, ...o });
  assert.deepEqual(((d) => [d.go, d.why])(look([p("host", { host: true, match: true }), p("a")], { now: 9e9 })), [false, "match"]);
  assert.equal(look([p("host", { host: true }), p("a")], { now: 9e9 }).go, true);
  assert.equal(look([p("host", { host: true }), p("a", { done: false, match: true })], { now: 9e9 }).go, true, "a friend's match: the world plays it in the end");
});

test("the host's own 1v1 is a match of today, somebody else's is not", () => {
  const s = career();
  s.duels = { sides: [{ id: 95000, entry: { type: 1 } }, { id: 95001 }, { id: 95002 }] };
  s.fixtures.push({ id: 9, duelId: 1, homeId: 95001, awayId: 95002, date: s.currentDate, played: false });
  assert.equal(M.ownDuel(s), false);
  s.fixtures.push({ id: 10, duelId: 1, homeId: 95001, awayId: 95000, date: s.currentDate, played: false });
  assert.equal(M.ownDuel(s), true);
  s.fixtures.at(-1).played = true;
  assert.equal(M.ownDuel(s), false);
  assert.equal(M.ownDuel(career()), false);
});

test("a message that got lost is noticed and asked for again: nobody stands alone in the shared career", async () => {
  const t = await two();
  assert.equal(t.member.shared.people.length, 2);
  // the friend starts again: the host's whole answer goes to the address of before
  t.member.shared = null;
  t.line.on = false;
  t.host.got("p1", "w:hello", { v: 1, rev: 0 });
  await wait(30);
  t.line.on = true;
  assert.equal(t.member.shared, null);
  assert.equal(t.member.askAgain(), false, "asked a moment ago");
  t.member.asked = 0;
  assert.equal(t.member.askAgain(), true);
  await wait(30);
  assert.equal(t.member.shared.people.length, 2, "everybody is there again");
  t.member.asked = 0;
  assert.equal(t.member.askAgain(), false, "nothing is missing");

  // one piece of news lost, and nothing after it: the host's number tells
  t.line.on = false;
  t.host.got("p1", "w:me", { doing: "garage" });
  t.host.spread();
  t.line.on = true;
  assert.equal(t.member.missed, false);
  t.host.beat();
  assert.equal(t.member.missed, true);
  assert.equal(t.member.askAgain(), true);
  await wait(30);
  assert.equal(t.member.missed, false);
  assert.equal(t.member.shared.people.find((p) => p.pid === 11).doing, "garage");
  t.host.beat();
  assert.equal(t.member.missed, false);
  t.stop();
});
