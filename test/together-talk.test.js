"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../core/plugins/together/talk");

const people = [{ pid: 1, team: 10 }, { pid: 11, team: 10 }, { pid: 12, team: 10 }, { pid: 21, team: 30 }];

test("a message goes to the one it is for, or to everybody at the club; never to oneself or a stranger", () => {
  assert.deepEqual(T.targets(21, 1, people), [21]);
  assert.deepEqual(T.targets("club", 11, people), [1, 12]);
  assert.deepEqual(T.targets(1, 1, people), []);
  assert.deepEqual(T.targets(99, 1, people), []);
  assert.deepEqual(T.targets(21, 99, people), [], "who is not in this career writes to nobody");
});

test("what is typed becomes one clean line of a sane length", () => {
  assert.equal(T.clean("  gg\n\nwp\u202e \u0007 "), "gg wp");
  assert.equal(T.clean("x".repeat(999)).length, T.MAX_TEXT);
  assert.equal([...T.clean("🚗".repeat(500))].length, T.MAX_TEXT, "no half emoji at the end");
  assert.equal(T.clean(null), "");
});

test("a message that comes twice is there once, unread counts and goes by reading", () => {
  const b = T.book();
  const m = (id, by = "them") => ({ id, by, from: 11, text: id, at: Number(id), date: "2026-04-11" });
  assert.equal(T.add(b, "p11", m("1")), true);
  assert.equal(T.add(b, "p11", m("1")), false);
  T.add(b, "p11", m("2", "me"));
  T.add(b, "club:10", m("3"));
  assert.deepEqual(T.list(b).map((x) => [x.key, x.unread]), [["club:10", 1], ["p11", 1]]);
  assert.equal(T.read(b, "p11"), true);
  assert.equal(T.read(b, "p11"), false);
  for (let i = 10; i < 300; i++) T.add(b, "p11", m(String(i)));
  assert.equal(b.chats.p11.m.length, T.KEEP);
});

test("for somebody who is away it waits until their hub has it", () => {
  const b = T.book();
  T.keep(b, 21, { id: "a" });
  T.keep(b, 21, { id: "a" });
  T.keep(b, 21, { id: "b" });
  assert.equal(b.post[21].length, 2);
  T.got(b, 21, "a");
  assert.deepEqual(b.post[21].map((x) => x.id), ["b"]);
  T.got(b, 21, "b");
  assert.deepEqual(b.post, {});
  for (let i = 0; i < 200; i++) T.keep(b, 21, { id: "n" + i });
  assert.equal(b.post[21].length, T.WAIT);
});

test("nobody floods the others", () => {
  const seen = new Map();
  let n = 0;
  for (let i = 0; i < 50; i++) if (T.allowed(seen, 11, 1000 + i)) n++;
  assert.equal(n, 8);
  assert.equal(T.allowed(seen, 11, 20000), true);
  assert.equal(T.allowed(seen, 12, 1000), true);
});
