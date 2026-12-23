"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const CODE = require("../core/plugins/coop/code");
const C = require("../core/plugins/coop/crypto");
const R = require("../core/plugins/coop/relays");
const { Door, Knock, pairSecret } = require("../core/plugins/coop/door");

/** relays as one place in memory: they keep the last state of everybody for a topic */
function relay() {
  const kept = new Map();
  const pools = new Set();
  return {
    kept,
    pool() {
      const p = new EventEmitter();
      p.setMaxListeners(0);
      p.subscribe = (filters) => {
        for (const e of kept.values()) if (filters[0]["#d"].includes(e.tags[0][1])) setImmediate(() => p.emit("event", e));
        return "s";
      };
      p.unsubscribe = () => {};
      p.publish = (e) => {
        kept.set(e.pubkey + e.tags[0][1], e);
        for (const o of pools) if (o !== p) setImmediate(() => o.emit("event", e));
      };
      pools.add(p);
      return p;
    },
  };
}
/** until it is so (a busy PC takes its time) */
const until = async (fn) => {
  for (let i = 0; i < 600 && !fn(); i++) await new Promise((r) => setTimeout(r, 10));
};

test("a career's code says that it is one; the old codes for one friend still work", () => {
  const door = CODE.create(true);
  const one = CODE.create();
  assert.deepEqual([CODE.decode(door.code).door, CODE.decode(one.code).door], [true, undefined]);
  assert.equal(CODE.decode(door.code).secret.toString("hex"), door.secret.toString("hex"));
  assert.equal(CODE.decode(one.code).secret.toString("hex"), one.secret.toString("hex"));
});

test("what two keys have in common is what Node's own ECDH says", () => {
  const a = C.newSecret();
  const b = C.newSecret();
  const e = require("node:crypto").createECDH("secp256k1");
  e.setPrivateKey(a);
  const want = e.computeSecret(Buffer.from("02" + C.hex(C.publicKey(b)), "hex")).toString("hex");
  assert.equal(C.shared(a, C.hex(C.publicKey(b))).toString("hex"), want);
  assert.equal(C.shared(b, C.hex(C.publicKey(a))).toString("hex"), want);
});

test("one code, many friends: each has a secret of their own with the host, also when the host is away", async () => {
  const net = relay();
  const { secret } = CODE.create(true);
  const hostKey = C.newSecret();
  const in_ = [];
  let door = new Door({ pool: net.pool(), secret, key: hostKey }).start();
  door.on("card", (pub, card) => in_.push([card.name, pairSecret(hostKey, pub, secret).toString("hex")]));
  door.leave({ name: "ikwy" });
  const theirs = [];
  const come = (name) => {
    const key = C.newSecret();
    const k = new Knock({ pool: net.pool(), secret, key }).start();
    k.on("card", (pub, card) => theirs.push([name, pairSecret(key, pub, secret).toString("hex"), card.name]));
    k.leave({ name });
    return k;
  };
  const open = [come("ale"), come("slipz")];
  await until(() => in_.length >= 2 && theirs.length >= 2);
  assert.deepEqual(new Map(in_), new Map(theirs.map(([n, s]) => [n, s])), "both sides work out the same");
  assert.equal(new Set(theirs.map((x) => x[1])).size, 2, "nobody has another one's");
  assert.ok(theirs.every((x) => x[2] === "ikwy" && x[1].length === 32));
  // the host is away: the card lies there all the same, and the host sees the knock later
  door.stop();
  open.push(come("kirby"));
  await until(() => theirs.some((x) => x[0] === "kirby"));
  const kirby = theirs.find((x) => x[0] === "kirby");
  assert.ok(kirby, "the relays keep the host's card");
  door = new Door({ pool: net.pool(), secret, key: hostKey });
  const late = [];
  door.on("card", (pub, card) => late.push([card.name, pairSecret(hostKey, pub, secret).toString("hex")]));
  door.start();
  await until(() => late.some((x) => x[0] === "kirby"));
  assert.equal(new Map(late).get("kirby"), kirby[1]);
  // without the code nothing can be read
  const other = new Knock({ pool: net.pool(), secret: CODE.create(true).secret, key: C.newSecret() }).start();
  other.on("card", () => assert.fail("a stranger got in"));
  other.d.topic = CODE.derive(secret).topic;
  for (const e of net.kept.values()) other.handle(e);
  for (const x of [...open, door, other]) x.stop();
});

test("a hundred pairings share a few subscriptions", async () => {
  const p = new R.Pool({ relays: ["ws://127.0.0.1:1"], connect: () => Object.assign(new EventEmitter(), { send() {}, close() {}, ping() {} }) }).start();
  for (let i = 0; i < 100; i++) p.listen("topic" + i, [30078], [20078]);
  await until(() => p.subs.size === 3);
  assert.equal(p.subs.size, 3);
  assert.equal([...p.subs.values()].reduce((n, f) => n + f[0]["#d"].length, 0), 100);
  for (let i = 10; i < 100; i++) p.unlisten("topic" + i);
  await until(() => p.subs.size === 1);
  assert.equal(p.subs.size, 1);
  p.stop();
});
