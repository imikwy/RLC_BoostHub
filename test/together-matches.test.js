"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../core/plugins/together/matches");
const W = require("../core/plugins/together/world");
const D = require("../core/plugins/together/delta");
const CLOCK = require("../core/plugins/together/clock");
const { Host, Member } = require("../core/plugins/together/session");

const season = () => ({ games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 });
/** four clubs of four; 1 (club 10) is the host's player, 11 and 12 (club 20) and 21 (club 30) are friends */
function career() {
  const teams = [10, 20, 30, 40].map((id) => ({ id, name: "Club " + id, playerIds: [1, 2, 3, 4].map((n) => id - 10 + n) }));
  const players = teams.flatMap((t) => t.playerIds.map((id) => ({ id, name: "p" + id, teamId: t.id, rating: 90 - id, form: 0, morale: 50, season: season() })));
  const fixture = (id, homeId, awayId, date) => ({ id, homeId, awayId, date, played: false, bestOf: 3, games: [], homeWins: 0, awayWins: 0, scorerIds: [], assistIds: [] });
  return { mode: "player", currentDate: "2026-04-11", season: 1, nextId: 100, userPlayerId: 1, userTeamId: 10, teams, players, fixtures: [fixture(1, 10, 40, "2026-04-11"), fixture(2, 20, 30, "2026-04-11"), fixture(3, 20, 40, "2026-04-12")], events: [], news: [] };
}
const folk = (...pids) => new Map([1, 11, 12, 21].map((pid) => [pid, { pid, online: pids.includes(pid) }]));
const line = (ids, goals) => ids.map((id, i) => ({ id, name: "p" + id, goals: i ? 0 : goals, assists: 0, saves: 1, shots: goals + 1 }));
const played = (f) => ({ ...structuredClone(f), played: true, homeWins: 2, awayWins: 0, mvpId: 11, games: [1, 2].map(() => ({ homeGoals: 3, awayGoals: 1, you: { goals: 3 }, homeLines: line([11, 12, 13], 3), awayLines: line([21, 22, 23], 1) })) });

test("a friend's match of today is theirs to play: held, and only as long as they are here", () => {
  const s = career();
  assert.equal(M.held(s, s.fixtures[1], folk(1, 11), 1), true);
  assert.equal(M.held(s, s.fixtures[1], folk(1), 1), false, "nobody of it is here: the world plays it");
  assert.equal(M.held(s, s.fixtures[0], folk(1, 11), 1), false, "the host's own is held by the game");
  assert.equal(M.held(s, s.fixtures[2], folk(1, 11), 1), false, "not today");
  assert.deepEqual(M.openOf(s, folk(1, 11)).map((f) => f.id), [1, 2]);
  // a 1v1 cup: only who is entered
  const cup = { ...s.fixtures[1], rlcEvent: { owner: "tournaments", lineups: { 20: [12], 30: [22] } } };
  assert.equal(M.held(s, cup, folk(1, 11), 1), false);
  assert.equal(M.held(s, cup, folk(1, 12), 1), true);
});

test("everybody agrees on whose Rocket League a match runs in", () => {
  const s = career();
  assert.deepEqual(M.leadOf(s, s.fixtures[1], folk(1, 11, 12, 21), 1), { pid: 11, with: [12, 21] });
  assert.deepEqual(M.leadOf(s, s.fixtures[1], folk(1, 12, 21), 1), { pid: 12, with: [21] });
  s.players.find((p) => p.id === 21).teamId = 10;
  assert.deepEqual(M.leadOf(s, s.fixtures[0], folk(1, 21), 1), { pid: 1, with: [21] }, "the career's host first");
  assert.equal(M.leadOf(s, s.fixtures[2], folk(1), 1), null);
});

test("who is here starts; more people than places take turns", () => {
  const rating = (id) => 100 - id;
  assert.deepEqual(M.lineup([5, 6, 7], { people: [9], recent: [], team: 20, rating }).sort(), [5, 6, 9], "the weakest makes room");
  const last = { homeId: 20, awayId: 30, games: [{ homeLines: line([1, 2, 3], 1), awayLines: [] }] };
  const next = M.lineup([1, 2, 3], { people: [1, 2, 3, 4], recent: [last], team: 20, rating });
  assert.ok(next.includes(4), "who sat out plays");
  assert.equal(next.length, 3);
});

test("a played match goes into the world once, with what it does to its players", () => {
  const s = career();
  const calls = [];
  const league = new Proxy({}, { get: (_t, k) => (...a) => void calls.push([k, a.length]) });
  const r = M.resultOf(played(s.fixtures[1]));
  assert.ok(!JSON.stringify(r).includes('"you"'), "nobody's own view travels");
  assert.equal(M.put(s, r, { by: 1, league, rand: Math.random }).why, "club", "only somebody who plays in it");
  assert.equal(M.put(s, { ...r, games: r.games.slice(0, 1) }, { by: 11, league, rand: Math.random }).why, "unfinished");
  const x = M.put(s, r, { by: 11, league, rand: Math.random });
  assert.equal(x.ok, true);
  assert.deepEqual([x.fixture.homeWins, x.fixture.awayWins, x.fixture.played], [2, 0, true]);
  const p = s.players.find((q) => q.id === 11);
  assert.deepEqual([p.season.games, p.season.goals, p.season.mvps], [2, 6, 1]);
  assert.deepEqual(calls.filter((c) => c[0] === "applyMatchMorale").length, 2);
  assert.ok(calls.some((c) => c[0] === "settleToday") || calls.some((c) => c[0] === "processDueFixtures"), "the day's bracket goes on");
  assert.equal(M.put(s, r, { by: 11, league, rand: Math.random }).why, "played");
});

test("the day waits for a match of today and for a result on its way, not for ever", () => {
  const me = { id: "h", name: "h", online: true, done: true, doneAt: 0 };
  const look = (o, now) => CLOCK.look([me, { id: "a", name: "a", online: true, done: false, ...o }], { now, countdown: 30000 });
  assert.equal(look({}, 31000).go, true, "the countdown");
  assert.equal(look({ match: true }, 31000).go, false, "a match to play gives more time");
  assert.equal(look({ match: true }, CLOCK.MATCH_MS + 1).go, true);
  assert.equal(look({ done: true, owes: 1000 }, 2000).why, "result");
  assert.equal(look({ done: true, owes: 1000 }, 30000).go, true);
});

test("host and member: the world comes, a match goes back, both have the same world; no world lands in a running match", async () => {
  const hostState = career();
  const league = {};
  let mine = null;
  /** @type {any} */ let member = null;
  const host = new Host({
    state: () => hostState,
    tell: (_id, type, body) => setImmediate(() => member.got(type, JSON.parse(JSON.stringify(body)))),
    parcel: async (_id, kind, data, meta) => (member.parcel(kind, data, meta), true),
    me: () => ({ name: "ikwy" }),
    later: (fn) => setImmediate(fn),
  });
  host.open(5);
  host.add({ id: "p1", name: "ale", pid: 11 });
  const sent = [];
  const make = (state) =>
    new Member({ state, tell: (type, body) => host.got("p1", type, body), parcel: (kind, data, meta) => sent.push([kind, data, meta]), engine: { addDays: (d) => d, advance: () => ({}) }, league, rand: Math.random });
  member = make(() => mine);
  member.hello();
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(member.world, "the whole world for somebody new");
  // their save opens with it
  mine = { mode: "player", inbox: [], rlcCore: { plugins: {} } };
  W.settle(mine, member.world, 11, { mine: false });
  const keep = member.keep();
  member = make(() => mine);
  member.resume(keep);
  member.hello();
  assert.deepEqual([mine.userPlayerId, mine.userTeamId], [11, 20]);
  // their match, played in their game
  const f = mine.fixtures.find((x) => x.id === 2);
  Object.assign(f, played(f));
  member.report(f);
  assert.equal(sent[0][0], "match");
  // something else changes meanwhile: the world comes without the match, mine stays played
  hostState.players[1].form = 3;
  host.changed();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(mine.players[1].form, 3);
  assert.equal(mine.fixtures.find((x) => x.id === 2).played, true, "not to be played twice");
  assert.equal(M.put(hostState, D.unpack(sent[0][1]), { by: 11, league, rand: Math.random }).ok, true);
  // a match of mine runs: the world waits
  mine.pendingMatch = 3;
  host.changed();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(member.late, true);
  mine.pendingMatch = null;
  member.live();
  assert.equal(member.played.size, 0, "the world has it now");
  assert.equal(D.sign(D.index(W.worldOf(mine))), D.sign(D.index(W.worldOf(hostState))), "one world");
});

test("a hundred people and a long absence: every message still fits one packet of the link", async () => {
  const { fits } = require("../core/plugins/coop/link");
  const s = career();
  const said = [];
  const boxes = [];
  const host = new Host({
    state: () => s,
    tell: (_id, type, body) => said.push([type, body]),
    parcel: async (_id, kind, data, meta) => (boxes.push([kind, data, meta]), true),
    me: () => ({ name: "ikwy" }),
    later: (fn) => setImmediate(fn),
    clubOf: () => ({ training: { id: "2026-04-11:10", date: "2026-04-11", team: 10, by: 1, focus: "defence", phase: "on", asked: [1, 1053, 1054, 1055], in: [1, 1053, 1054, 1055], no: [], squad: [40, 41, 42], until: 1798008903627, got: { 1: 70, 40: 17.1, 41: 18.9, 42: 20.7, 1053: 56, 1054: 80, 1055: 120 }, goal: 200, from: 1798008862429, result: { share: 1, xp: 31, mvp: 3, up: [] }, left: null, sum: 206 }, locker: null, trained: null }),
  });
  host.open(1);
  for (let i = 0; i < 99; i++) host.add({ id: "4fbeadd6b" + String(100 + i), name: "Somebody with a name " + i, pid: 1053 + i });
  host.got("4fbeadd6b100", "w:hello", { v: 1, rev: 1, sign: host.sign });
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(said.length > 10);
  assert.deepEqual(said.filter(([t, b]) => !fits(t, b)).map(([t]) => t), []);
  assert.equal(new Set(said.flatMap(([, b]) => b.people || []).map((p) => p.id)).size, 100, "everybody is in it");
  // forty days later
  host.online("4fbeadd6b100", false);
  for (let i = 0; i < 38; i++) (s.players[2].form = i + 1), host.changed();
  host.got("4fbeadd6b100", "w:hello", { v: 1, rev: 1, sign: "x" });
  await new Promise((r) => setTimeout(r, 120));
  const [kind, data, meta] = boxes.pop();
  assert.equal(kind, "days");
  assert.equal(data.readUInt32LE(0), 38);
  assert.ok(fits("p:head", { x: "0123456789", kind, meta, n: 999, len: 9999999, size: 620, sum: "0123456789abcdef" }));
});

test("crests and photos: a member asks for what is missing, the host sends only what its world uses", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const ART = require("../core/plugins/together/art");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "bh-art-"));
  const other = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "bh-art-"));
  const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(20));
  for (const k of [a, b, c]) fs.writeFileSync(path.join(dir, k + ".png"), "png " + k);
  const s = { teams: [{ logo: "custom:" + a }, { logo: "Vitality.png" }], players: [{ customPhoto: b }, {}] };
  assert.deepEqual(ART.missing(s, dir), []);
  const need = ART.missing(s, other);
  assert.deepEqual(need, [a, b]);
  const art = ART.read(s, dir, [...need, c, "../../secret"]);
  assert.deepEqual(Object.keys(art), [a, b], "a picture nobody uses stays here");
  assert.deepEqual(ART.clean(s, { ...art, [c]: art[a], [b]: "javascript:1" }), { [a]: art[a] });
  for (const d of [dir, other]) fs.rmSync(d, { recursive: true });
});

test("the last match of a friend's club, from their side", () => {
  const s = career();
  Object.assign(s.fixtures[1], played(s.fixtures[1]));
  const last = M.lastOf(s, new Set([20, 30, 40]));
  assert.deepEqual(last.get(20), { id: 2, us: 2, them: 0, opp: "Club 30", date: "2026-04-11" });
  assert.deepEqual([last.get(30).us, last.get(30).them, last.has(40)], [0, 2, false]);
});

test("the duels come along, but nobody else's entry is mine", () => {
  const s = career();
  s.duels = { sides: [{ id: 95000, playerIds: [1], entry: true }, { id: 95001, playerIds: [11] }] };
  const w = W.worldOf(s);
  assert.deepEqual(w.duels.sides, [{ id: 95000, playerIds: [1] }, { id: 95001, playerIds: [11] }]);
  assert.equal(s.duels.sides[0].entry, true, "the host keeps theirs");
  const mine = { inbox: [], rlcCore: { plugins: {} } };
  W.settle(mine, w, 11, { mine: false });
  assert.equal(mine.duels.sides.length, 2);
});

test("who leaves the career for the main menu is not waited for", () => {
  const s = career();
  const host = new Host({ state: () => s, tell() {}, parcel: async () => true, me: () => ({ name: "h" }), later() {} });
  host.open(1);
  host.add({ id: "p1", name: "ale", pid: 11 });
  host.got("p1", "w:hello", { v: 1, rev: 1, sign: host.sign });
  assert.equal(host.day().here, 2);
  host.got("p1", "w:bye", {});
  assert.equal(host.day().here, 1);
});
