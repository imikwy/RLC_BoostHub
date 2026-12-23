"use strict";

const test = require("node:test");
const assert = require("node:assert");
const C = require("../core/plugins/together/club.js");
const CLOCK = require("../core/plugins/together/clock.js");

test("bonds: grow by living together, slower the closer they are, fade slowly, and help on the pitch", () => {
  const b = C.book();
  assert.equal(C.bond(b, 1, 2), 0);
  C.closer(b, 2, 1, 4);
  assert.equal(C.bond(b, 1, 2), 4);
  const first = C.bond(b, 1, 2);
  for (let i = 0; i < 40; i++) C.closerAll(b, [1, 2, 3], 4);
  const late = C.bond(b, 1, 2);
  C.closer(b, 1, 2, 4);
  assert.ok(C.bond(b, 1, 2) - late < first, "slower later");
  assert.ok(C.bond(b, 1, 2) <= 100);
  assert.ok(C.bondRating(b, 1, [1, 2, 3]) > 1 && C.bondRating(b, 1, [1, 2, 3]) <= 2);
  assert.equal(C.bondRating(b, 1, [1, 8, 9]), 0, "strangers");
  assert.equal(C.bondRating(b, 1, [1]), 0);
  const was = C.bond(b, 1, 3);
  for (let i = 0; i < 30; i++) C.fade(b, () => false);
  assert.ok(C.bond(b, 1, 3) < was && C.bond(b, 1, 3) > was - 6, "a month apart is not the end");
});

test("the squad's training: a call, answers, one goal for all, and everybody gets something out of it", () => {
  const b = C.book();
  const t = C.call({ by: 1, team: 10, date: "2026-04-04", focus: "nonsense", people: [1, 2, 3], squad: [7], now: 0 });
  assert.equal(t.focus, "passing");
  assert.equal(C.answer(t, 2, true), false);
  assert.equal(C.answer(t, 9, true), false, "not asked");
  assert.equal(C.answer(t, 3, false), true, "all have answered");
  C.start(t, 5);
  assert.equal(t.goal, 2 * C.SHARE + Math.round((t.squad.length * C.SHARE) / 3), "the squad does its part");
  assert.equal(C.add(t, 3, 500), false, "not there");
  assert.equal(C.add(t, 1, 500), true, "two shares at most, and that is the goal of two");
  C.add(t, 2, 20);
  const r = C.finish(b, t);
  assert.deepEqual([r.share, r.mvp, t.phase], [1, 1, "done"]);
  assert.ok(r.xp > 20);
  assert.ok(C.bond(b, 1, 2) > 0 && C.bond(b, 1, 7) > 0, "the club's other player was there too");
  assert.equal(C.bond(b, 1, 3), 0);
  assert.equal(b.story[0].kind, "training");
  const alone = C.call({ by: 1, team: 10, date: "2026-04-05", focus: "attack", people: [1], squad: [7, 8], now: 0 });
  C.start(alone, 0);
  C.add(alone, 1, 60);
  assert.ok(C.finish(b, alone).xp > 0, "a career alone has a squad to train with");
});

test("the locker room: marks, votes, a word to a mate, and what stays", () => {
  const b = C.book();
  const line = (id, goals, assists, saves) => ({ id, name: "p" + id, goals, assists, saves, shots: goals + 1, points: 100 });
  const f = { id: 5, homeId: 20, awayId: 10, date: "2026-04-04", games: [{ homeGoals: 1, awayGoals: 3, awayLines: [line(1, 2, 0, 1), line(2, 1, 2, 0), line(7, 0, 0, 0)] }, { homeGoals: 2, awayGoals: 3, awayLines: [line(1, 1, 1, 0), line(2, 2, 0, 1), line(7, 0, 1, 2)] }] };
  const k = C.locker(f, 10, { people: [1, 2, 3], now: 0, name: (id) => "P" + id });
  assert.deepEqual([k.us, k.them, k.won, k.opp, k.asked], [2, 0, true, 20, [1, 2]]);
  assert.ok(k.rows[0].mark >= k.rows[2].mark && k.rows.every((r) => r.mark >= 4 && r.mark <= 10));
  assert.equal(C.vote(k, 1, 1), false, "never oneself");
  assert.equal(C.vote(k, 1, 7), false);
  assert.equal(C.vote(k, 2, 7), true);
  assert.equal(C.cheer(k, 1, 2, "pass"), true);
  assert.equal(C.cheer(k, 1, 2, "gg"), false, "once per mate");
  assert.equal(C.cheer(k, 1, 2, "rude words"), false);
  const r = C.leave(b, k);
  assert.equal(r.potm, 7, "the votes decide");
  assert.ok(C.bond(b, 1, 2) > C.bond(b, 1, 7));
});

test("the calendar: a day ends with everybody, a countdown for the rest, nobody in a match is run over", () => {
  const P = (id, done, o = {}) => ({ id, name: id, online: true, done, doneAt: done ? 100 : 0, ...o });
  const at = (people, now = 100, countdown = 1000) => CLOCK.look(people, { now, countdown });
  assert.equal(at([P("a", true)]).go, true, "alone: at once");
  assert.equal(at([P("a", false)]).go, false);
  assert.equal(at([P("a", true), P("b", true)]).go, true);
  assert.equal(at([P("a", true), P("b", false, { online: false })]).go, true, "who is away is not waited for");
  const two = at([P("a", true), P("b", false)]);
  assert.deepEqual([two.go, two.why, two.until], [false, "countdown", 1100]);
  assert.equal(at([P("a", true), P("b", false)], 1200).go, true);
  assert.equal(at([P("a", true), P("b", false)], 99999, 0).go, false, "wait for everybody");
  const busy = at([P("a", true), P("b", false, { doing: "match", since: 50 })], 99999);
  assert.deepEqual([busy.go, busy.why], [false, "busy"]);
  assert.equal(at([P("a", true), P("b", false, { doing: "match", since: 0 })], CLOCK.BUSY_MAX_MS + 2000).go, true, "a hub that hangs never stops a career");
  assert.equal(at([P("a", true), P("b", false), P("c", false), P("d", false)], 99999).why, "waiting", "one of four does not hurry the others");
  assert.equal(at([]).go, false);
});

test("on the pitch: people together on blue, the squad fills up, more than three people are split", () => {
  assert.deepEqual(C.sides([1, 2], [41, 42, 43, 44]), { mode: 3, blue: [1, 2, 41], orange: [42, 43, 44] });
  assert.deepEqual(C.sides([1, 2], [41]), { mode: 1, blue: [1], orange: [2] });
  const four = C.sides([1, 2, 3, 4], [41, 42]);
  assert.deepEqual([four.mode, four.blue.length, four.orange.length], [3, 3, 3]);
  assert.ok(four.orange.includes(2) && four.blue.includes(1));
  assert.equal(C.sides([1], []), null);
  assert.ok(C.worth({ goals: 2, saves: 1 }, true) > C.worth({ goals: 2, saves: 1 }, false));
});

test("the story keeps the last thirty of every club, a busy one does not push out the others", () => {
  const b = C.book();
  C.tell(b, { date: "2026-04-01", kind: "training", who: [1], team: 20 });
  for (let i = 0; i < 80; i++) C.tell(b, { date: "2026-04-02", kind: "training", who: [2], team: 10, data: { i } });
  assert.equal(b.story.filter((m) => m.team === 10).length, 30);
  assert.equal(b.story.filter((m) => m.team === 20).length, 1);
  assert.equal(b.story[0].data.i, 79, "the newest first");
  assert.equal(C.sum(b, 2).trainings, 80, "the count goes on");
  const old = { bonds: {}, trained: {}, story: [{ kind: "match", who: [5], team: 1, data: { us: 2, them: 0 } }] };
  assert.deepEqual([C.sum(old, 5).matches, C.sum(old, 5).won], [1, 1], "a book from before");
});
