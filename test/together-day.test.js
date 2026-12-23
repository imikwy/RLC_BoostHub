"use strict";
// together/main.js with a small made-up game: two people at one club, no hub, no game, no network
const { test } = require("node:test");
const assert = require("node:assert/strict");

test("a match day of two people: the plan, the goal, the locker room, and the day that waits for it", async () => {
  const before = globalThis.__rlcIngameHost;
  const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const T = (id, ids) => ({ id, name: "Club" + id, region: "eu", playerIds: ids, lineup: ids.slice(0, 3) });
  const s = { mode: "player", userPlayerId: 1, userTeamId: 10, season: 1, currentDate: "2026-04-04", pendingMatch: null, wallet: { balance: 50000 }, players: [1, 2, 7, 21, 22, 23].map((id) => ({ id, name: "P" + id, teamId: id > 20 ? 20 : 10, wage: 1000, followers: 1000, morale: 70, rating: 70, form: 0 })), teams: [T(10, [1, 2, 7]), T(20, [21, 22, 23]), T(30, [])], fixtures: [{ id: 5, homeId: 10, awayId: 20, date: "2026-04-05", eventId: 1, games: [], played: false }], events: [], rlcCore: { plugins: {} } };
  const actions = {}, on = {}, hooks = {}, pushed = [], money = []; let mod = null; const box = {}; const sent = [];
  const L = { addDays, lineupFor: (st, t) => t.lineup, sideLineup: () => [1, 2, 7], completeTransfer: (st, p, a, b) => { a.playerIds = a.playerIds.filter((x) => x !== p.id); b.playerIds.push(p.id); p.teamId = b.id; } };
  const peers = [{ id: "p1", mine: true, here: true, together: true, pid: 2, name: "ale", online: true, linked: true }];
  const coop = { peers: () => peers, fast: (id, type, body) => (sent.push([type, JSON.parse(JSON.stringify(body))]), true), send: async () => true, seat: () => true, introduction: () => "", me: () => ({ name: "x" }), startMatch: async () => ({ ok: true }) };
  globalThis.__rlcIngameHost = {};
  const bad = [];
  const ctx = {
    log: { info() {}, warn: (...a) => bad.push(a), error: (...a) => bad.push(a) },
    store: { define: (d) => ({ get: () => (box.v = box.v || d.defaults()), has: () => true }) },
    data: null, services: { has: (n) => n === "coop", get: () => coop, provide() {} }, settings: { get: () => 30 },
    game: { state: () => s, get: (a, b) => (a === "league" ? L[b] : undefined), save() {}, matchRunning: () => false },
    career: { modify: (k, fn) => (mod = fn), money: (n, note) => (money.push([n, note]), (s.wallet.balance += n), true), train: (xp) => pushed.push(["xp", xp]), news: (x) => pushed.push(["news", x.headline]), post: (x) => pushed.push(["post", x.text]) },
    hooks: { has: () => true, around: (id, fn) => (hooks[id] = fn), after() {} }, events: { on: (n, f) => (on[n] = on[n] || []).push(f), emit() {} },
    actions: { register: (n, f) => (actions[n] = f) }, ui: { push: (n, x) => pushed.push([n, x]) }, t: (x, v) => String(x.en || x).replace(/\{(\w+)\}/g, (_, k) => (v || {})[k]),
  };
  const off = require("../core/plugins/together/main.js")(ctx);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    on["game:career-loaded"].forEach((f) => f({ state: s }));
    await wait(1300);
    on["coop:message"].forEach((f) => f({ id: "p1", type: "w:hello", body: { v: 1, rev: 0 } }));
    await wait(200);
    const doo = (b) => actions.do(b);
    const ale = (type, body) => on["coop:message"].forEach((f) => f({ id: "p1", type, body }));
    const v = () => actions.view();
    const gone = () => pushed.filter((x) => x[0] === "go").length;

    assert.equal(doo({ what: "plan", id: 5, plan: "attack" }).ok, true);
    ale("c:do", { what: "plan", id: 5, plan: "attack" });
    assert.equal(v().plans.meeting.plan, "attack");
    assert.equal(v().plans.meeting.united, true);

    s.currentDate = "2026-04-05";
    on["game:day-advanced"].forEach((f) => f({ state: s }));
    await wait(1100);
    assert.ok(mod(s.players[0], s) > 0, "the plan helps on the day of the match");
    doo({ what: "goal", kind: "wins" });
    ale("c:do", { what: "goal", kind: "wins" });
    assert.equal(v().plans.goal.kind, "wins");

    // both are done with the day before the match is played: it waits for the match ...
    actions.done({ yes: true });
    ale("d:done", { date: s.currentDate, done: true });
    await wait(900);
    assert.equal(gone(), 0);
    const line = (id, g) => ({ id, name: "P" + id, goals: g, assists: 1, saves: 1, shots: 2, points: 100 });
    Object.assign(s.fixtures[0], { played: true, homeWins: 2, awayWins: 0, games: [1, 2].map(() => ({ homeGoals: 3, awayGoals: 1, homeLines: [line(1, 2), line(2, 1), line(7, 0)], awayLines: [line(21, 1)] })) });
    // ... and for its locker room, else the match would be missing from the story
    await wait(1700);
    assert.equal(v().club.locker.won, true);
    assert.equal(gone(), 0, "the day went on while the locker room was open");
    doo({ what: "vote", pid: 2 });
    ale("c:do", { what: "vote", pid: 1 });
    await wait(1500);
    assert.equal(v().squad.find((p) => p.id === 2).duo.matches, 1);
    assert.equal(v().plans.goal.at, 1);
    assert.ok(gone() >= 1, "nothing is open any more, the day goes on");
    assert.deepEqual(bad, [], "nothing went wrong on the way");
  } finally {
    off();
    if (before === undefined) delete globalThis.__rlcIngameHost;
    else globalThis.__rlcIngameHost = before;
  }
});
