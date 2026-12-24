"use strict";

const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const D = require("../core/plugins/together/delta.js");
const { Parcels } = require("../core/plugins/together/parcel.js");

/** two hubs with a line that loses, doubles and mixes up packets */
function pair({ loss = 0, link = true } = {}) {
  const got = [];
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const side = (other) => ({
    fast: (type, body) => {
      if (!link) return false;
      const copy = JSON.parse(JSON.stringify(body));
      assert.ok(JSON.stringify(body).length < 1000, "fits one packet: " + type);
      for (let k = rnd() < 0.05 ? 2 : 1; k > 0; k--) if (rnd() >= loss) setTimeout(() => other().got(type, copy), rnd() * 8);
      return true;
    },
    sure: async (type, body) => (await new Promise((r) => setTimeout(r, 1)), other().got(type, JSON.parse(JSON.stringify(body))), true),
    onParcel: (kind, data, meta) => got.push({ kind, data, meta }),
  });
  let a, b;
  a = new Parcels(side(() => b));
  b = new Parcels(side(() => a));
  return { a, b, got, stop: () => (a.stop(), b.stop()) };
}

test("parcels: a big one arrives whole over a line that loses every fifth packet, once", async () => {
  const p = pair({ loss: 0.2 });
  const data = crypto.randomBytes(60000);
  assert.equal(await p.a.send("world", data, { rev: 4 }), true);
  assert.equal(p.got.length, 1);
  assert.ok(p.got[0].data.equals(data));
  assert.deepEqual([p.got[0].kind, p.got[0].meta], ["world", { rev: 4 }]);
  p.stop();
});

test("parcels: without a link over the relays; an empty one; nonsense is refused", async () => {
  const p = pair({ link: false });
  const data = crypto.randomBytes(70000);
  assert.equal(await p.a.send("world", data), true);
  assert.ok(p.got[0].data.equals(data));
  assert.equal(await p.a.send("empty", Buffer.alloc(0)), true);
  assert.equal(p.got[1].data.length, 0);
  p.b.got("p:head", { x: "a", kind: "w", n: 5, len: 1e12, size: 600, sum: "" });
  p.b.got("p:part", { x: "a", i: 0, d: "AAAA" });
  p.b.got("p:head", null);
  p.b.got("p:part", { x: 7 });
  assert.equal(p.b.in.has("a"), false);
  assert.equal(p.got.length, 2);
  p.stop();
});

test("delta: only what changed travels, and both sides have the same world", () => {
  const world = { currentDate: "2026-01-01", players: [{ id: 1, r: 5 }, { id: 2, r: 6 }, { id: 3, r: 7 }], fixtures: [{ id: 9 }], ranking: { 1: 4 }, teams: [], old: 1 };
  const theirs = structuredClone(world);
  const ix = D.index(world);
  assert.equal(D.diff(ix, world).delta, null, "nothing new, nothing sent");
  world.currentDate = "2026-01-02";
  world.players[1].r = 60;
  world.players.splice(2, 1);
  world.players.push({ id: 4, r: 1 });
  world.fixtures = [];
  delete world.old;
  const { delta, index } = D.diff(ix, world);
  assert.deepEqual(delta.up.players.map((x) => x.id), [2, 4]);
  assert.deepEqual([delta.del.players, delta.del.fixtures, delta.gone, Object.keys(delta.set)], [[3], [9], ["old"], ["currentDate"]]);
  D.apply(theirs, D.unpack(D.pack(delta)));
  assert.deepEqual(theirs, world);
  assert.equal(D.sign(D.index(theirs)), D.sign(index));
  assert.equal(D.unpack(Buffer.from("nonsense")), null);
});
