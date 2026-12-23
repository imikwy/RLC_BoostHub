"use strict";

// What the people of a club decide together: the plan for a match, a goal, two people's record, moving on together, a camp.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../core/plugins/together/club.js");
const P = require("../core/plugins/together/plans.js");

const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const match = { id: 5, team: 10, opp: 20, season: 1, date: "2026-04-04" };

test("the meeting: most votes count, the first word settles a draw, and minds can change", () => {
  const b = C.book();
  assert.equal(P.propose(b, match, 1, "nonsense"), null);
  assert.equal(P.propose(b, match, 1, "attack").plan, "attack");
  assert.equal(P.propose(b, match, 2, "counter").plan, "attack", "a draw goes to what was said first");
  assert.equal(P.united(P.meetingOf(b, 5, 10)), false);
  assert.equal(P.propose(b, match, 3, "counter").plan, "counter");
  P.propose(b, match, 1, "counter");
  const m = P.meetingOf(b, 5, 10);
  assert.deepEqual([m.plan, P.united(m), m.order], ["counter", true, [1, 2, 3]]);
  assert.equal(P.meetingOf(b, 5, 20), null, "the other club has its own");
});

test("the meeting: every plan is good against one and bad against another, never worth more than a few points", () => {
  for (const habit of P.PLANS) assert.equal(P.BEATS[P.against(habit)], habit);
  const seen = new Set();
  for (let id = 1; id <= 60; id++)
    for (const plan of P.PLANS) {
      const m = { id, team: 1, opp: 2, season: 1, plan, votes: { 7: plan }, order: [7] };
      const r = P.planRating(m);
      seen.add(P.fits(m));
      assert.ok(r >= -1 && r <= 2, String(r));
    }
  assert.deepEqual([...seen].sort(), ["bad", "even", "good"]);
  assert.equal(P.planRating(null), 0);
  // the habit is what they do most of the time, on every PC the same
  let same = 0;
  for (let id = 1; id <= 400; id++) same += P.playsOf(33, 2, id) === P.habitOf(33, 2) ? 1 : 0;
  assert.ok(same > 260 && same < 340, String(same));
});

test("the meeting: a book of many matches keeps the last ones", () => {
  const b = C.book();
  for (let i = 1; i <= 100; i++) P.propose(b, { ...match, id: i, date: addDays("2026-01-01", i) }, 1, "attack");
  assert.equal(Object.keys(b.plans).length, 80);
  assert.ok(P.meetingOf(b, 100, 10) && !P.meetingOf(b, 1, 10));
});

test("the goal: it stands when everybody here has chosen, counts, is reached once, and the next one is bigger", () => {
  const b = C.book();
  const day = "2026-04-04";
  assert.equal(P.aim(b, 10, 1, "nothing", [1, 2], day), null);
  assert.equal(P.aim(b, 10, 1, "wins", [1, 2], day).kind, undefined, "the other one has not chosen yet");
  const g = P.aim(b, 10, 2, "row", [1, 2], day);
  assert.deepEqual([g.kind, g.n, g.at], ["wins", 6, 0]);
  assert.equal(P.aim(b, 10, 1, "training", [1], day), null, "one after the other");
  assert.equal(P.count(b, 10, { trained: true }, day), null);
  assert.equal(g.at, 0, "a training is no win");
  for (let i = 0; i < 5; i++) assert.equal(P.count(b, 10, { won: true }, day), null);
  assert.equal(P.count(b, 10, { won: false }, day), null);
  assert.equal(P.count(b, 10, { won: true }, day), g);
  assert.equal(P.count(b, 10, { won: true }, day), null, "only once");
  assert.equal(P.options(b, 10).find((o) => o.kind === "wins").n, 10);
  const next = P.aim(b, 10, 1, "row", [1], day);
  assert.notEqual(next.id, g.id);
  assert.equal(next.n, 4);
  P.count(b, 10, { won: true }, day);
  P.count(b, 10, { won: false }, day);
  assert.equal(next.at, 0, "a defeat ends a streak");
  assert.ok(P.prize(g, 2000).money >= 2000 && P.prize({ kind: "wins", n: 30 }, 2000).money > P.prize(g, 2000).money);
  assert.equal(P.prize(g, 0).money, 500);
});

test("two people: what they did side by side, and the round numbers", () => {
  const b = C.book();
  const k = (won) => ({ won, rows: [{ id: 1, g: 2, a: 1 }, { id: 2, g: 1, a: 0 }, { id: 7, g: 5, a: 5 }] });
  assert.deepEqual(P.played(b, k(true), new Set([1, 2])), [{ a: 1, b: 2, what: "matches", n: 1 }]);
  assert.deepEqual(P.duoOf(b, 2, 1), { matches: 1, wins: 1, goals: 3, assists: 1, trainings: 0 });
  assert.equal(P.duoOf(b, 1, 7).matches, 0, "nobody plays that one");
  for (let i = 0; i < 8; i++) assert.deepEqual(P.played(b, k(true), new Set([1, 2])), []);
  assert.deepEqual(P.played(b, k(true), new Set([1, 2])).map((x) => x.what + x.n), ["matches10", "wins10"]);
  P.trained(b, [1, 2, 3]);
  assert.equal(P.duoOf(b, 1, 3).trainings, 1);
});

test("moving on together: the friends left behind are asked, for two weeks and only while it still makes sense", () => {
  const b = C.book();
  const teams = { 1: 10, 2: 10, 3: 10 };
  const at = (id) => teams[id];
  teams[1] = 20;
  P.moved(b, 1, 10, 20, [2, 3], "2026-04-04");
  assert.deepEqual(P.followOf(b, 2, at, "2026-04-10"), { by: 1, from: 10, to: 20, date: "2026-04-04", left: 8 });
  assert.equal(P.followOf(b, 1, at, "2026-04-10"), null);
  assert.equal(P.followOf(b, 2, at, "2026-04-25"), null, "too late");
  P.answered(b, 3);
  assert.equal(P.followOf(b, 3, at, "2026-04-05"), null);
  teams[1] = 30;
  assert.equal(P.followOf(b, 2, at, "2026-04-10"), null, "gone from there as well");
});

test("the camp: everybody chips in, the money is counted right, and it pays off for two weeks", () => {
  const b = C.book();
  const o = { team: 10, kind: "sea", by: 1, wage: 1000, people: [1, 2, 3], date: "2026-04-04" };
  assert.equal(P.campBlock(b, 10, "sea", o.date, ["2026-04-08"]), "match");
  assert.equal(P.campBlock(b, 10, "sea", o.date, ["2026-04-12"]), "");
  const c = P.planCamp(b, o);
  assert.deepEqual([c.cost, c.part, c.asked, P.openOf(c)], [3990, 1330, [1, 2, 3], 2660]);
  assert.equal(P.campBlock(b, 10, "club", o.date, []), "open");
  assert.equal(P.leaveFor(c, o.date, addDays), false);
  assert.equal(P.chip(c, 2, c.part), 1330);
  assert.equal(P.chip(c, 2, 99999), 1330, "never more than is missing");
  assert.equal(P.paidOf(c), c.cost);
  assert.equal(P.chip(c, 3, 5), 0);
  assert.equal(P.leaveFor(c, o.date, addDays), true);
  assert.equal(P.campDay(c, "2026-04-08"), "");
  assert.equal(P.campRating(c, "2026-04-08"), 0, "nothing before they are back");
  assert.equal(P.campDay(c, "2026-04-09"), "done");
  assert.equal(P.campDay(c, "2026-04-10"), "");
  assert.equal(P.campRating(c, "2026-04-10"), 1.2);
  assert.ok(P.campRating(c, "2026-04-20") < 1.2 && P.campRating(c, "2026-04-20") > 0);
  assert.equal(P.campRating(c, "2026-05-01"), 0);
  assert.equal(P.campBlock(b, 10, "club", "2026-04-20", []), "rest");
  P.campBond(b, c, [1, 2]);
  assert.ok(C.bond(b, 1, 2) > 0);
  const off = P.planCamp(b, { ...o, team: 11 });
  assert.equal(P.campDay(off, "2026-04-08"), "");
  assert.equal(P.campDay(off, "2026-04-09"), "off", "nobody paid the rest");
});

test("a campaign: more people every day, a little more for who has many", () => {
  const M = require("../core/plugins/lifestyle/model.js");
  assert.equal(M.prGain("local", 0, 14) >= 14 * 15, true);
  const big = M.prGain("stars", 100000, 28);
  assert.ok(big > 15000 && big < 25000, String(big));
  assert.equal(M.prGain("media", 5000, 10) + M.prGain("media", 5000 + M.prGain("media", 5000, 10), 11), M.prGain("media", 5000, 21), "in pieces or at once");
});
