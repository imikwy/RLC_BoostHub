"use strict";
// Co-op step 3: a career for every player of the team (core/plugins/coop/career-life.js), the pure rules.

const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../core/plugins/coop/career-life");

test("co-op life: what a friend does, for the calendar", () => {
  assert.equal(L.readyOf({ alive: true, where: "menu" }), "ready");
  assert.equal(L.readyOf({ alive: true, where: "freeplay" }), "training");
  assert.equal(L.readyOf({ alive: true, where: "offline" }), "match");
  assert.equal(L.readyOf({ alive: true, where: "menu" }, { inMatch: true }), "match");
  assert.equal(L.readyOf({ alive: true, where: "menu" }, { away: true }), "away");
  assert.equal(L.readyOf({ alive: true, where: "freeplay" }, { away: true }), "training", "training says more than 'away'");
  assert.equal(L.readyOf(null), "ready", "no game open: the calendar does not wait for it");
  // the menu inside Rocket League stands in free play itself: the host's day waited for a friend "in training"
  assert.equal(L.readyOf({ alive: true, where: "freeplay", ingame: true, showroom: true }), "ready");
  assert.equal(L.readyOf({ alive: true, where: "freeplay", ingame: true, showroom: false }), "training", "driving in it is training");
  // as our plugin names it; its end screen holds nobody up
  assert.equal(L.readyOf({ alive: true, where: "offline-match" }), "match");
  assert.equal(L.readyOf({ alive: true, where: "offline-match", over: true }), "ready");
});

test("co-op life: whom the calendar waits for (online, not ready)", () => {
  const list = L.waiting([
    { name: "Zen", online: true, ready: "training" },
    { name: "Atow", online: false, ready: "away" },
    { name: "Rise", online: true, ready: "ready" },
    { name: "Vat", online: true, ready: "away" },
  ]);
  assert.deepEqual(list, [{ name: "Zen", why: "training" }, { name: "Vat", why: "away" }]);
});

test("co-op life: a picture travels only as a small image data URL", () => {
  assert.equal(L.cleanFace("data:image/jpeg;base64,/9j/4AAQSk=="), "data:image/jpeg;base64,/9j/4AAQSk==");
  assert.equal(L.cleanFace("data:image/svg+xml;base64,PHN2Zz4="), null, "no SVG (scripts)");
  assert.equal(L.cleanFace("javascript:alert(1)"), null);
  assert.equal(L.cleanFace('data:image/png;base64,AAA"onerror="x'), null);
  assert.equal(L.cleanFace("data:image/png;base64," + "A".repeat(L.FACE_MAX)), null, "too big");
});

test("co-op life: training XP onto a friend's player with the game's numbers, never lowering the potential", () => {
  const p = { rating: 70, potential: 78, strengthProgress: 0.5 };
  assert.equal(L.trainPlayer(p, 60, { of: 100, max: 90 }), 1);
  assert.equal(p.rating, 71);
  assert.ok(Math.abs(p.strengthProgress - 0.1) < 1e-9);
  assert.equal(p.potential, 78, "the potential stays where it was");
  const q = { rating: 89, potential: 85, strengthProgress: 0.9 };
  L.trainPlayer(q, 500, { of: 100, max: 90 });
  assert.equal(q.rating, 90, "the career's cap");
  assert.equal(q.strengthProgress, 0);
  assert.equal(q.potential, 90, "raised to the rating");
  assert.equal(L.trainPlayer(q, 0, { of: 100, max: 90 }), 0);
  assert.equal(L.trainPlayer(q, 10, { of: 0, max: 90 }), 0, "no numbers from the game: nothing");
});

test("co-op life: a friend's training day and its limit", () => {
  let r = L.room(null, "2026-04-03", 180);
  assert.equal(r.left, 180);
  r.day.xp = 150;
  assert.equal(L.room(r.day, "2026-04-03", 180).left, 30);
  assert.equal(L.room(r.day, "2026-04-04", 180).left, 180, "a new day starts empty");
});

test("co-op life: the host changes clubs, the friends at the old one come along, a full squad makes room", () => {
  const players = [
    { id: 1, teamId: 20, rating: 80 }, // the host, already at the new club
    { id: 2, teamId: 10, rating: 70 }, // a friend at the old one
    { id: 3, teamId: 10, rating: 71 }, // another
    { id: 4, teamId: 30, rating: 75 }, // a friend who plays elsewhere
    { id: 5, teamId: 10, rating: 60, retired: true },
    { id: 21, teamId: 20, rating: 66 },
    { id: 22, teamId: 20, rating: 58 },
    { id: 23, teamId: 20, rating: 77 },
  ];
  const s = { userPlayerId: 1, players };
  const to = { id: 20, playerIds: [21, 22, 23, 1] };
  assert.deepEqual(L.comeAlong(s, 10, to, [2, 3, 4, 5], 5), [{ pid: 2, out: null }, { pid: 3, out: 22 }], "one place left, then the weakest goes");
  assert.deepEqual(L.comeAlong(s, 10, to, [2, 3], 4), [{ pid: 2, out: 22 }, { pid: 3, out: 21 }]);
  assert.deepEqual(L.comeAlong(s, 10, to, [2, 3], 0), [{ pid: 2, out: null }, { pid: 3, out: null }], "no limit known");
  assert.deepEqual(L.comeAlong(s, 30, to, [2, 3], 5), [], "nobody was at that club");
  assert.deepEqual(L.comeAlong(s, 10, { id: 20, playerIds: [1] }, [2], 1), [{ pid: 2, out: null }], "the host never makes room");
  // one friend brought over by hand: only they move, and another friend at the new club never makes room
  assert.deepEqual(L.comeAlong(s, 10, to, [2, 3, 22], 4, [2]), [{ pid: 2, out: 21 }]);
});
