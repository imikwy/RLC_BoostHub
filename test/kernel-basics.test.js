"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventBus } = require("../core/kernel/events");
const { HookRegistry, objectTarget } = require("../core/kernel/hooks");
const semver = require("../core/kernel/semver");
const { ServiceRegistry } = require("../core/kernel/services");

const quiet = { error() {}, warn() {}, info() {}, debug() {} };

test("events: listeners run, a failing one does not stop the others", () => {
  const bus = new EventBus({ logger: quiet });
  const seen = [];
  bus.on("x", () => {
    throw new Error("boom");
  });
  bus.on("x", (p) => seen.push(p));
  bus.on("*", (p, name) => seen.push(name));
  bus.emit("x", 1);
  assert.deepEqual(seen, [1, "x"]);
});

test("events: once and offOwner", () => {
  const bus = new EventBus();
  let n = 0;
  bus.once("a", () => n++);
  bus.on("a", () => n++, { owner: "p" });
  bus.emit("a");
  bus.emit("a");
  assert.equal(n, 3);
  bus.offOwner("p");
  bus.emit("a");
  assert.equal(n, 3);
});

test("hooks: one wrapper, handlers by priority, original restored", () => {
  const obj = { add: (a, b) => a + b };
  const original = obj.add;
  const hooks = new HookRegistry({ logger: quiet });
  hooks.define("obj.add", objectTarget(obj, "add"));
  const order = [];
  const offLow = hooks.around("obj.add", "low", (next, a, b) => {
    order.push("low");
    return next(a, b) * 10;
  });
  hooks.around("obj.add", "high", (next, a, b) => {
    order.push("high");
    return next(a + 1, b);
  }, { priority: 5 });
  assert.equal(obj.add(1, 2), 40); // high changes a to 2, low multiplies (2+2)*10
  assert.deepEqual(order, ["high", "low"]);
  assert.notEqual(obj.add, original);
  offLow();
  hooks.removeOwner("high");
  assert.equal(obj.add, original);
});

test("hooks: a crashing handler is skipped", () => {
  const obj = { f: (x) => x * 2 };
  const hooks = new HookRegistry({ logger: quiet });
  hooks.define("f", objectTarget(obj, "f"));
  hooks.around("f", "bad", () => {
    throw new Error("broken plugin");
  });
  hooks.after("f", "good", (r) => r + 1);
  assert.equal(obj.f(5), 11);
});

test("hooks: an error of the game's own function reaches the game, no plugin is blamed", () => {
  const errors = [];
  const obj = {
    f: () => {
      throw new Error("the game's own");
    },
  };
  const hooks = new HookRegistry({ logger: { ...quiet, error: (...m) => errors.push(m) } });
  hooks.define("f", objectTarget(obj, "f"));
  hooks.around("f", "outer", (next) => next());
  hooks.after("f", "inner", (r) => r);
  assert.throws(() => obj.f(), /the game's own/, "not undefined, as if all was well");
  assert.deepEqual(errors, []);
  // a handler that fails on its own is still skipped, and one that handles the error may
  hooks.around("f", "careful", (next) => { try { return next(); } catch (e) { return "handled"; } }, { priority: 10 });
  assert.equal(obj.f(), "handled");
});

test("hooks: after works with promises", async () => {
  const obj = { f: async (x) => x };
  const hooks = new HookRegistry({ logger: quiet });
  hooks.define("f", objectTarget(obj, "f"));
  hooks.after("f", "p", (r) => r + 1);
  assert.equal(await obj.f(1), 2);
});

test("hooks: missing function is refused", () => {
  const hooks = new HookRegistry({ logger: quiet });
  hooks.define("gone", objectTarget({}, "nope"));
  assert.throws(() => hooks.around("gone", "p", (n) => n()), /missing/);
});

test("semver: ranges", () => {
  assert.ok(semver.satisfies("1.2.3", "^1.0.0"));
  assert.ok(!semver.satisfies("2.0.0", "^1.0.0"));
  assert.ok(semver.satisfies("0.2.5", "^0.2.0"));
  assert.ok(!semver.satisfies("0.3.0", "^0.2.0"));
  assert.ok(semver.satisfies("0.2.0-beta.38", ">=0.2.0-beta.36"));
  assert.ok(!semver.satisfies("0.2.0-beta.35", ">=0.2.0-beta.36"));
  assert.ok(semver.satisfies("1.0.0", ">=1.0.0-beta.9"));
  assert.ok(semver.satisfies("1.5.0", ">=1.0.0 <2.0.0"));
  assert.ok(semver.satisfies("3.0.0", "^1.0.0 || ^3.0.0"));
  assert.ok(semver.satisfies("9.9.9", "*"));
});

test("services: one owner per capability", () => {
  const s = new ServiceRegistry();
  s.provide("ratings", "a", { x: 1 });
  assert.throws(() => s.provide("ratings", "b", {}), /already provided/);
  assert.equal(s.get("ratings").x, 1);
  s.removeOwner("a");
  assert.equal(s.get("ratings"), null);
});

test("pages: no scrollbar-width: thin, it switches the dark scroll bars of the theme off (white ones appear)", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const dir = path.join(__dirname, "..", "core", "plugins");
  for (const d of fs.readdirSync(dir)) {
    const f = path.join(dir, d, "ui.js");
    if (fs.existsSync(f)) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /scrollbar-width:\s*thin/, d);
  }
});
