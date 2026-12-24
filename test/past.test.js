"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createPast } = require("../core/renderer/past");

const snap = (over = {}) => ({ saveId: "a", career: { season: 3, startDate: "2025-10-01", userPlayerId: 1, teams: [], seasonHistory: [{ season: 1, endDate: "2026-10-01" }, { season: 2, endDate: "2027-10-01" }], ...over } });
const rest = () => new Promise((r) => setImmediate(r));
const record = (n) => ({ ok: true, record: { season: n, teams: [{ id: n }] } });

test("past seasons: the window gets them whole, each is asked for once", async () => {
  const asked = [];
  let told = 0;
  const past = createPast({ fetch: async (n) => (asked.push(n), record(n)), changed: () => told++, log: null });
  const S = snap();
  assert.equal(past.career(S), S.career, "nothing has come yet");
  await rest();
  assert.equal(told, 1);
  const c = past.career(S);
  assert.deepEqual(c.seasonHistory.map((h) => h.teams[0].id), [1, 2]);
  assert.equal(past.career(S), c, "the same object while nothing changes (the pages cache by it)");
  assert.deepEqual(past.career(snap()).seasonHistory.map((h) => h.teams[0].id), [1, 2], "a new snapshot of the same career");
  assert.deepEqual(asked, [1, 2]);
  assert.equal(S.career.seasonHistory[0].teams, undefined, "the game's own state stays as it is");
});

test("past seasons: refused during a match, asked again later; another career starts anew", async () => {
  let locked = true;
  let time = 0;
  const past = createPast({ fetch: async (n) => (locked ? { ok: false, locked: true } : record(n)), changed: () => {}, log: null, now: () => time });
  past.career(snap());
  await rest();
  locked = false;
  past.career(snap());
  await rest();
  assert.equal(past.career(snap()).seasonHistory[0].teams, undefined, "not on every look");
  time = 6000;
  past.career(snap());
  await rest();
  assert.ok(past.career(snap()).seasonHistory[1].teams);
  const other = { ...snap(), saveId: "b" };
  assert.equal(past.career(other), other.career);
});

test("past seasons: a game that still sends them whole, or none at all, is left alone", () => {
  const past = createPast({ fetch: () => assert.fail("not needed"), changed: () => {}, log: null });
  const full = snap({ seasonHistory: [{ season: 1, teams: [] }] });
  assert.equal(past.career(full), full.career);
  const first = snap({ seasonHistory: [] });
  assert.equal(past.career(first), first.career);
  assert.equal(past.career(null), null);
});
