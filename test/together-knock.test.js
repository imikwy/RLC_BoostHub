"use strict";
// together/main.js with a small made-up game: somebody who knocks at a career they cannot enter hears it at once
const { test } = require("node:test");
const assert = require("node:assert/strict");

function hub(s, peers) {
  const actions = {}, on = {}, sent = [], slow = [], bad = [], box = {};
  const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const L = { addDays, lineupFor: (st, t) => t.lineup, sideLineup: () => [1, 2, 7], SCHEMA_VERSION: 1 };
  const coop = { peers: () => peers, fast: (id, type, body) => (sent.push([id, type, JSON.parse(JSON.stringify(body))]), true), send: async (id, type, body) => (slow.push([id, type, body]), true), seat: () => true, introduction: () => "", me: () => ({ name: "x" }), startMatch: async () => ({ ok: true }) };
  const ctx = {
    log: { info() {}, warn: (...a) => bad.push(a), error: (...a) => bad.push(a) },
    store: { define: (d) => ({ get: () => (box.v = box.v || d.defaults()), has: () => true }) },
    data: null, services: { has: (n) => n === "coop", get: () => coop, provide() {} }, settings: { get: () => 30 },
    game: { state: () => s, get: (a, b) => (a === "league" ? L[b] : undefined), save() {}, matchRunning: () => false },
    career: { modify() {}, money: () => true, train() {}, news() {}, post() {} },
    hooks: { has: () => true, around() {}, after() {} }, events: { on: (n, f) => (on[n] = on[n] || []).push(f), emit() {} },
    actions: { register: (n, f) => (actions[n] = f) }, ui: { push() {} }, t: (x, v) => String(x.en || x).replace(/\{(\w+)\}/g, (_, k) => (v || {})[k]),
  };
  const off = require("../core/plugins/together/main.js")(ctx);
  return { actions, on, sent, slow, coop, bad, off, say: (id, type, body) => on["coop:message"].forEach((f) => f({ id, type, body })) };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const T = (id, ids) => ({ id, name: "Club" + id, region: "eu", playerIds: ids, lineup: ids.slice(0, 3) });
const career = () => ({ mode: "player", userPlayerId: 1, userTeamId: 10, season: 1, currentDate: "2026-04-04", pendingMatch: null, wallet: { balance: 0 }, players: [1, 2, 7].map((id) => ({ id, name: "P" + id, teamId: 10, wage: 1000 })), teams: [T(10, [1, 2, 7])], fixtures: [], events: [] });

test("a career together: who knocks and cannot come in is told at once, by the host and on their own screen", async () => {
  const before = globalThis.__rlcIngameHost;
  globalThis.__rlcIngameHost = {};
  const made = [];
  try {
    // the host has a career open: one friend lives in it, another one is only a guest of another career of theirs
    const s = career();
    const host = hub(s, [
      { id: "in", mine: true, here: true, together: true, pid: 2, name: "ale", online: true },
      { id: "guest", mine: true, here: false, together: true, pid: 7, name: "champ", online: true },
    ]);
    made.push(host);
    host.on["game:career-loaded"].forEach((f) => f({ state: s }));
    await wait(1200);
    host.say("guest", "w:hello", { v: 1, rev: 0 });
    assert.deepEqual(host.sent.filter((x) => x[0] === "guest").map((x) => [x[1], x[2].why]), [["w:no", "other"]]);
    host.say("in", "w:hello", { v: 1, rev: 0 });
    assert.equal(host.sent.some((x) => x[0] === "in" && x[1] === "w:no"), false, "who lives here is let in");

    // a hub in its main menu: no career of its own is open
    const menu = hub(null, [{ id: "in", mine: true, here: false, together: true, pid: null, name: "ale", online: true }]);
    made.push(menu);
    menu.say("in", "w:hello", { v: 1, rev: 0 });
    assert.deepEqual(menu.sent.map((x) => [x[1], x[2].why]), [["w:no", "closed"]]);

    // the friend's side: the door is only open when the host has OUR career open, and a "no" ends the wait
    const peers = [{ id: "h1", mine: false, name: "ikwy", online: true, open: true, you: true, life: false, together: true }];
    const friend = hub(null, peers);
    made.push(friend);
    assert.equal(friend.actions.view().careers[0].open, false, "another career of theirs is not ours to enter");
    assert.deepEqual(await friend.actions.join({ id: "h1" }), { ok: false, error: "other" });
    peers[0].life = true;
    assert.equal(friend.actions.view().careers[0].open, true);
    const asked = friend.actions.join({ id: "h1" });
    await wait(50);
    assert.equal(friend.sent.some((x) => x[0] === "h1" && x[1] === "w:hello"), true);
    friend.say("h1", "w:no", { why: "closed" });
    assert.deepEqual(await asked, { ok: false, error: "offline" });
    assert.deepEqual([...host.bad, ...menu.bad, ...friend.bad], [], "nothing went wrong on the way");
  } finally {
    for (const x of made) x.off();
    if (before === undefined) delete globalThis.__rlcIngameHost;
    else globalThis.__rlcIngameHost = before;
  }
});

test("a career together: a knock that gets lost is said again, over the relays too; the host answers before the world comes", async () => {
  const before = globalThis.__rlcIngameHost;
  globalThis.__rlcIngameHost = {};
  const made = [];
  try {
    // the link looks up but carries nothing to the other side
    const friend = hub(null, [{ id: "h1", mine: false, name: "ZXQK", online: true, open: true, you: true, life: true, together: true, linked: true }]);
    made.push(friend);
    const asked = friend.actions.join({ id: "h1" });
    const hellos = (list) => list.filter((x) => x[1] === "w:hello").length;
    assert.deepEqual([hellos(friend.sent), hellos(friend.slow)], [1, 0], "the first goes the short way");
    await wait(4300);
    assert.deepEqual([hellos(friend.sent), hellos(friend.slow)], [2, 1], "no answer: again, and over the relays");
    friend.say("h1", "w:here", {});
    await wait(4300);
    assert.deepEqual([hellos(friend.sent), hellos(friend.slow)], [2, 1], "they are there: no more knocking, the world is on its way");
    friend.say("h1", "w:no", { why: "closed" });
    assert.deepEqual(await asked, { ok: false, error: "offline" });

    const s = career();
    const host = hub(s, [{ id: "in", mine: true, here: true, together: true, pid: 2, name: "Alex", online: true }]);
    made.push(host);
    host.on["game:career-loaded"].forEach((f) => f({ state: s }));
    await wait(100);
    host.say("in", "w:hello", { v: 1, rev: 0 });
    assert.deepEqual(host.slow.filter((x) => x[1] === "w:here").map((x) => x[0]), ["in"]);
    host.say("in", "w:hello", { v: 1, rev: 5, sign: "x" });
    assert.equal(host.slow.filter((x) => x[1] === "w:here").length, 1, "somebody who lives here already needs no word");
    assert.deepEqual([...host.bad, ...friend.bad], []);
  } finally {
    for (const x of made) x.off();
    if (before === undefined) delete globalThis.__rlcIngameHost;
    else globalThis.__rlcIngameHost = before;
  }
});
