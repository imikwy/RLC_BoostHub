"use strict";

/** Co-op with a PC whose clock is wrong (AlexTweakZz: the friend was "online right now" and never answered). */

const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeRelay } = require("./fixtures/coop-relay");
const { Pool } = require("../core/plugins/coop/relays");
const { Channel } = require("../core/plugins/coop/channel");
const { Link } = require("../core/plugins/coop/link");
const C = require("../core/plugins/coop/crypto");
const CODE = require("../core/plugins/coop/code");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 4000) => {
  for (const t = Date.now(); Date.now() - t < ms; await wait(20)) if (f()) return true;
  return false;
};
const MIN = 60 * 1000;

/** two hubs on one relay, the friend's clock wrong by so many minutes */
async function two(minutes, named = true) {
  const relay = await fakeRelay(named ? { date: () => Date.now() } : {});
  const secret = CODE.create().secret;
  const said = [];
  const side = (role, now) => {
    const pool = new Pool({ relays: [relay.url], now, log: { info: (m) => said.push(m), warn() {}, debug() {} } }).start();
    const ch = new Channel({ pool, secret, key: C.newSecret(), role, resendMs: 100 }).start();
    const got = [];
    ch.on("message", (t) => got.push(t));
    ch.setState({ online: true }); // before the relay has said the time, as the hub does it
    return { pool, ch, got };
  };
  const host = side("host", Date.now);
  const friend = side("friend", () => Date.now() + minutes * MIN);
  const stop = async () => {
    for (const x of [host, friend]) x.ch.stop(false), x.pool.stop();
    await relay.close();
  };
  return { host, friend, said, stop };
}

test("co-op: a clock that is minutes or hours off: both are online and hear each other", async () => {
  for (const minutes of [-3, 3, -90, 90]) {
    const t = await two(minutes);
    try {
      assert.ok(await until(() => t.host.ch.online && t.friend.ch.online && t.host.ch.peer && t.friend.ch.peer), `${minutes} min: both online`);
      assert.equal(await t.friend.ch.send("w:hello", {}), true, `${minutes} min: the host hears the friend`);
      assert.equal(await t.host.ch.send("w:here", {}), true, `${minutes} min: the friend hears the host`);
      assert.deepEqual([t.host.got, t.friend.got], [["w:hello"], ["w:here"]]);
      assert.ok(Math.abs(t.friend.pool.now() - Date.now()) < 3000);
      assert.equal(t.said.filter((m) => /clock is \d+ s (behind|ahead)/.test(m)).length, 1, "said once in the log, only on that PC");
    } finally {
      await t.stop();
    }
  }
});

test("co-op: a right clock stays as it is, also with a relay that names no time or a wrong one", () => {
  const p = new Pool({ relays: ["ws://a", "ws://b", "ws://c"] });
  p.told("ws://a", 0);
  assert.equal(p.skew, 0);
  p.told("ws://a", Date.now() - 1500);
  p.told("ws://b", Date.now() + 600);
  p.told("ws://c", Date.now() + 40 * MIN);
  assert.equal(p.skew, 0, "the one that is far off does not count");
});

test("co-op: the direct link comes up between two PCs whose clocks differ", async () => {
  const key = Buffer.alloc(32, 7), id = "0123456789ab";
  const a = new Link({ port: 0 });
  const b = new Link({ port: 0, now: () => Date.now() - 5 * MIN });
  await a.start();
  await b.start();
  try {
    b.setClock(5 * MIN);
    const got = [];
    b.on("message", (_id, type) => got.push(type));
    a.connect(id, key, "host", [`127.0.0.1:${b.port}`]);
    b.connect(id, key, "friend", [`127.0.0.1:${a.port}`]);
    assert.ok(await until(() => a.linked(id) && b.linked(id)));
    assert.equal(a.sendMsg(id, "w:here", {}), true);
    assert.ok(await until(() => got.length === 1));
  } finally {
    a.stop();
    b.stop();
  }
});

test("co-op: the clock is set right while the hub runs: the time stays right", async () => {
  const relay = await fakeRelay({ date: () => Date.now() });
  let wrong = -3 * MIN;
  const p = new Pool({ relays: [relay.url], now: () => Date.now() + wrong, retryMs: 50 }).start();
  try {
    assert.ok(await until(() => Math.abs(p.skew - 3 * MIN) < 3000));
    assert.equal(p.watchClock(), false, "nothing happened");
    wrong = 0; // "Sync now" in Windows
    assert.equal(p.watchClock(), true);
    assert.ok(await until(() => p.skew === 0 && p.connected === 1), "asked again");
    assert.ok(Math.abs(p.now() - Date.now()) < 1000);
  } finally {
    p.stop();
    await relay.close();
  }
});
