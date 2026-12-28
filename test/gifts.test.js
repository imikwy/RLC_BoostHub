"use strict";
// Special decals by code, the player's side and the owner's script, against the server on this PC (server/local.mjs):
// a made-up design is packed, given away with a code, redeemed, worn without internet, and is worth nothing elsewhere.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");
const codes = require("../core/plugins/car-presets/gift-codes");
const packages = require("../core/plugins/car-presets/gift-package");
const gifts = require("../core/plugins/car-presets/gifts");
const net = require("../core/plugins/car-presets/gift-net");
const wraps = require("../core/plugins/car-presets/wraps");
const png = require("../core/plugins/car-presets/png");
const access = require("../core/boot/access");
const { tool } = require("../scripts/decal-codes");
const { tempDir } = require("./fixtures/temp");

const quiet = { info() {}, warn() {} };
const ID = "00000000000000aa";
const WEBP = Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBPVP8L", "latin1"), Buffer.alloc(40, 1)]);
const plain = (side, c) => {
  const px = new Uint8Array(side * side * 4);
  for (let i = 0; i < px.length; i++) px[i] = c[i % 4];
  return png.encode(side, side, px);
};
const STILL = plain(wraps.SIDE, [10, 200, 10, 255]);

/** a design nobody drew */
function design(id = ID, name = "Made up") {
  const dir = path.join(tempDir("bh-gift-design-"), id);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "design.json"), JSON.stringify({ v: 1, id, name, body: 23, side: 512, loop: 6, maps: [{ file: "a.raw", side: 512, kind: "r8" }] }));
  fs.writeFileSync(path.join(dir, "shader.txt"), "vec3 design(vec2 uv, float at, float soft) { return fxMap0(uv).rgb; }");
  fs.writeFileSync(path.join(dir, "a.raw"), Buffer.alloc(512 * 512, 7));
  fs.writeFileSync(path.join(dir, "still.png"), STILL);
  fs.writeFileSync(path.join(dir, "share.webp"), WEBP);
  return dir;
}
/** Windows' lock, one per PC */
const windows = () => {
  const key = crypto.randomBytes(32);
  return { ready: () => true, can: () => true, close: (b) => access.seal(key, b, "pc"), open: (b) => access.unseal(key, b, "pc") || assert.fail("another PC") };
};
/** an install: its folder, its lock, and the app as it starts there */
function install({ config, dir = tempDir("bh-gift-pc-"), lock = windows(), ...more }) {
  const asked = [];
  const start = (o = {}) => {
    const special = gifts.create({ dir: () => path.join(dir, "gifts"), config, lock, log: quiet, online: async () => true, fetchFile: net.fetchFile, ask: (u, b) => (asked.push(b), net.ask(u, b)), ...more, ...o });
    const lib = wraps.create({ dir: path.join(dir, "decals"), log: quiet, gifts: special.list });
    return { special, lib };
  };
  return { dir, lock, asked, start };
}

test("a code: random, readable, a mistake is seen before anybody is asked; an account and its word", () => {
  const c = codes.newCode();
  assert.match(c, /^BHD(-[2-9A-HJKMNP-Z]{4}){5}$/);
  assert.notEqual(codes.newCode(), c);
  for (const same of [c, c.toLowerCase(), ` ${c.replace(/-/g, " ")}\n`, c.replace(/-/g, "\u2013")]) assert.deepEqual(codes.readText(same), { kind: "code", text: c });
  assert.equal(codes.hashOf(c.toLowerCase()), codes.hashOf(c));
  let seen = 0;
  for (let i = 4; i < c.length; i++) if (c[i] !== "-") seen += codes.readText(c.slice(0, i) + (c[i] === "K" ? "M" : "K") + c.slice(i + 1)).kind === "typo" ? 1 : 0;
  assert.ok(seen >= 16, `${seen} of 20 wrong letters`);
  assert.equal(codes.readText(c.slice(0, -1)).kind, "typo");
  for (const none of ["", null, "hello", access.create("VIP"), "BH-AAAA-BBBB"]) assert.equal(codes.readText(none).kind, "none");

  assert.equal(codes.inText(`Thank you! Your code: ${c}, have fun`), c);
  assert.equal(codes.inText(codes.wordOf(Buffer.alloc(16, 9)) + "\r\n"), codes.wordOf(Buffer.alloc(16, 9)));
  for (const none of ["my secret password", "BH-VIP-AAAA-BBBB-CCCC-DDDD", "BHD-AAAA", null]) assert.equal(codes.inText(none), "");

  for (const secret of [Buffer.alloc(16), Buffer.alloc(16, 255), crypto.randomBytes(16)]) {
    const word = codes.wordOf(secret);
    assert.match(word, /^BHR(-[2-9A-HJKMNP-Z]{4}){7}$/);
    assert.deepEqual(codes.secretOf(word.toLowerCase()), secret);
    const me = codes.account(secret);
    assert.equal(codes.account(codes.secretOf(word)).pub, me.pub);
    const box = codes.boxFor(me.pub, Buffer.from("for you"));
    assert.equal(me.open(box).toString(), "for you");
    assert.equal(codes.account(crypto.randomBytes(16)).open(box), null);
    assert.equal(me.open(box.slice(0, -4) + "AAAA"), null);
  }
  assert.equal(codes.secretOf(c), null);
});

test("a package: only what we signed, only with its key, every file as it was", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  const other = crypto.generateKeyPairSync("ed25519");
  const key = crypto.randomBytes(32);
  const what = { id: ID, kind: "still", name: "Made up", body: 23, hash: "0".repeat(20) };
  const dir = tempDir("bh-gift-pkg-");
  const file = (b) => {
    const f = path.join(dir, crypto.randomBytes(4).toString("hex"));
    fs.writeFileSync(f, b);
    return f;
  };
  const good = packages.build(what, { "picture.png": Buffer.from("a picture"), "thumb.png": Buffer.from("small") }, key, privateKey);
  const p = packages.open(file(good), key, [pub]);
  assert.deepEqual([p.id, p.name, p.has("thumb.png"), p.has("share.webp"), p.read("picture.png").toString()], [ID, "Made up", true, false, "a picture"]);
  assert.ok(!good.includes("Made up") && !good.includes("picture"), "nothing of it can be read without the key");
  assert.throws(() => p.read("share.webp"));
  assert.throws(() => packages.open(file(good), crypto.randomBytes(32), [pub]), /key/);
  assert.throws(() => packages.open(file(good), key, []), /not signed/);
  assert.throws(() => packages.open(file(packages.build(what, { "picture.png": Buffer.from("x") }, key, other.privateKey)), key, [pub]), /not signed/);
  for (const at of [9, 20, 80]) {
    const bad = Buffer.from(good);
    bad[at] ^= 1;
    assert.throws(() => packages.open(file(bad), key, [pub]), `byte ${at}`);
  }
  const bad = Buffer.from(good);
  bad[good.length - 3] ^= 1;
  const q = packages.open(file(bad), key, [pub]);
  assert.throws(() => q.read("thumb.png"), /damaged/);
  assert.equal(q.read("picture.png").toString(), "a picture");
  assert.throws(() => packages.open(file(good.subarray(0, 40)), key, [pub]));
});

test("the whole way: packed, five codes, redeemed once, worn without internet, nothing on another PC", async (t) => {
  const { serve } = await import(pathToFileURL(path.join(__dirname, "../server/local.mjs")).href);
  const home = path.join(tempDir("bh-gift-owner-"), "decals");
  const app = path.join(tempDir("bh-gift-app-"), "gifts.json");
  fs.writeFileSync(app, '{"server":"","keys":[]}');
  const said = [];
  const me = tool({ home, app, say: (x) => said.push(x) });
  assert.throws(() => me.pack(design(), null, null, {}), /setup/);
  me.setup();
  me.setup(); // a second time changes nothing
  const admin = /GIFTS_ADMIN:\n([a-f0-9]{64})$/.exec(said.at(-1))[1];
  const s = await serve({ admin, sleep: async () => {}, log: () => {} });
  t.after(() => s.close());
  me.server(s.url);
  const config = JSON.parse(fs.readFileSync(app, "utf8"));
  assert.deepEqual([config.server, config.keys.length], [s.url, 1]);
  const secret = JSON.parse(fs.readFileSync(path.join(home, "owner.json"), "utf8"));
  assert.ok(!fs.readFileSync(app, "utf8").includes(secret.word), "only the public key ships");

  me.pack(design(), null, null, {});
  await assert.rejects(me.make("made up", "5", "testers", {}), /upload it first/);
  await me.upload("Made up");
  const five = await me.make("made up", "5", "testers", {});
  assert.equal(new Set(five).size, 5);

  const A = install({ config });
  let pc = A.start();
  assert.deepEqual([pc.lib.list(), pc.special.state(), A.asked], [[], { on: true, has: 0, missing: 0, away: 0 }, []], "nothing is asked, nothing is made");
  assert.ok(!fs.existsSync(path.join(A.dir, "gifts")));
  // what can be seen here is not asked
  for (const [text, why] of [["", "empty"], ["hello", "none"], [five[0].slice(0, -1), "typo"]]) assert.deepEqual(await pc.special.redeem(text), { ok: false, why });
  assert.equal(A.asked.length, 0);
  assert.equal((await pc.special.redeem(codes.newCode())).why, "wrong");

  const r = await pc.special.redeem(five[0]);
  assert.deepEqual([r.ok, r.kind, r.ids, r.fresh, r.missing], [true, "code", [ID], true, 0]);
  assert.deepEqual(Object.keys(A.asked[1]).sort(), ["account", "code", "do", "v"], "that is all that goes out");
  pc.lib.again();
  const [d] = pc.lib.list();
  assert.deepEqual([d.id, d.name, d.body, d.from, d.anim, pc.lib.made(ID)], [ID, "Made up", 23, "design", true, false]);

  // the app starts again, without internet and without a server
  const offline = { ask: async () => assert.fail("asked"), fetchFile: async () => assert.fail("fetched"), online: async () => false };
  pc = A.start(offline);
  const [e] = pc.lib.list();
  assert.equal(e.hash, d.hash);
  assert.ok(pc.lib.unpacked(d.hash), "the still picture for Rocket League");
  const rld = pc.lib.designed(d.hash);
  assert.equal(fs.readFileSync(rld).toString("latin1", 0, 4), "RLD1");
  assert.deepEqual(png.size(fs.readFileSync(pc.lib.file(ID, "thumb.png"))), { w: 256, h: 256 });
  assert.deepEqual(pc.lib.forFriend(d.hash), WEBP, "a friend gets the small still one");
  // worn, not edited, renamed, deleted
  assert.throws(() => pc.lib.save({ id: ID, name: "Mine", body: 23, picture: STILL }), /gone/);
  assert.deepEqual([pc.lib.rename(ID, "Mine"), pc.lib.remove(ID)], [null, false]);
  // what lies unpacked from before is not trusted by the next start
  fs.writeFileSync(rld, "RLD1 something else");
  assert.ok(fs.readFileSync(A.start(offline).lib.designed(d.hash)).length > 512 * 512);

  // the same code on another install, and again on this one
  const B = install({ config });
  assert.deepEqual(await B.start().special.redeem(five[0]), { ok: false, why: "used" });
  assert.deepEqual(B.start().lib.list(), []);
  const twice = await A.start().special.redeem(five[0]);
  assert.deepEqual([twice.ok, twice.fresh, twice.spare], [true, false, false]);
  const more = await A.start().special.redeem(five[1]);
  assert.deepEqual([more.ok, more.spare], [true, true], "has it already: the code is still good");
  assert.equal((await B.start().special.redeem(five[1])).fresh, true);

  // the folder copied to another PC: nothing opens there, and the word brings it back
  const C = install({ config });
  fs.cpSync(A.dir, C.dir, { recursive: true });
  let there = C.start(offline);
  assert.deepEqual(there.lib.list(), []);
  assert.equal(there.lib.byHash(d.hash), null);
  assert.deepEqual([there.special.state(), there.special.words()], [{ on: true, has: 0, missing: 0, away: 1 }, []]);
  const [word] = A.start().special.words();
  there = C.start();
  assert.deepEqual((await there.special.redeem(word)).ids, [ID]);
  there.lib.again();
  assert.deepEqual([there.lib.list().map((x) => x.id), there.special.words()], [[ID], [word]]);
  // a new PC with nothing on it
  const D = install({ config }).start();
  assert.deepEqual(await D.special.redeem(codes.wordOf(crypto.randomBytes(16))), { ok: false, why: "nothing" });
  assert.deepEqual(D.special.words(), []);
  assert.deepEqual([(await D.special.redeem(word)).kind, D.lib.list().length], ["word", 1]);

  // off, and a new one for somebody who lost everything
  await me.off(five[2]);
  assert.equal((await install({ config }).start().special.redeem(five[2])).why, "off");
  const next = await me.replace(five[0]);
  assert.equal((await install({ config }).start().special.redeem(next)).fresh, true);
  assert.equal((await A.start().special.redeem(five[0])).why, "off");
  assert.equal(A.start(offline).lib.list().length, 1, "what is on a PC stays");
  said.length = 0;
  await me.list("testers");
  assert.equal(said.at(-1), "6 code(s), 2 free");
  assert.equal(said.filter((x) => x.startsWith("off")).length, 2);
  await me.ping();
  assert.equal(said.at(-1), "awake, with 1 decal(s)");
  await assert.rejects(me.off("BHD-1"), /no decal code/);
});

test("several at once: a folder of designs packed, all uploaded once, codes for each", async (t) => {
  const { serve } = await import(pathToFileURL(path.join(__dirname, "../server/local.mjs")).href);
  const home = path.join(tempDir("bh-gift-owner-"), "decals");
  const app = path.join(tempDir("bh-gift-app-"), "gifts.json");
  fs.writeFileSync(app, '{"server":"","keys":[]}');
  const said = [];
  const me = tool({ home, app, say: (x) => said.push(x) });
  me.setup();
  const s = await serve({ admin: /GIFTS_ADMIN:\n([a-f0-9]{64})$/.exec(said.at(-1))[1], sleep: async () => {}, log: () => {} });
  t.after(() => s.close());
  me.server(s.url);
  const decals = () => JSON.parse(fs.readFileSync(path.join(home, "decals.json"), "utf8"));

  const many = tempDir("bh-gift-many-");
  assert.throws(() => me.pack(many, null, null, {}), /no design in this folder/);
  await assert.rejects(me.make("all", "2", "", {}), /no packed decal/);
  const ids = ["00000000000000a1", "00000000000000a2", "00000000000000a3"];
  ids.forEach((id, i) => fs.renameSync(design(id, `Made up ${i}`), path.join(many, id)));
  fs.writeFileSync(path.join(many, "open.json"), "{}"); // what is no design is left alone
  const shader = path.join(many, ids[2], "shader.txt");
  const text = fs.readFileSync(shader);
  fs.writeFileSync(shader, "nothing");
  assert.throws(() => me.pack(many, null, null, {}), /shader\.txt/);
  assert.ok(!fs.existsSync(path.join(home, "decals.json")), "a broken one: none is packed");
  fs.writeFileSync(shader, text);
  me.pack(many, null, null, {});
  assert.deepEqual(decals().map((d) => [d.id, d.up]), ids.map((id) => [id, false]));

  await me.upload("Made up 0");
  await assert.rejects(me.make("all", "2", "", {}), /upload first: Made up 1, Made up 2/);
  said.length = 0;
  await me.upload("all");
  assert.deepEqual(said, ["Made up 1 is on the server", "Made up 2 is on the server"], "what is there already does not go up again");
  await me.upload("all");
  assert.match(said.at(-1), /nothing to upload/);

  const made = await me.make("all", "2", "testers", {});
  assert.equal(new Set(made).size, 6);
  const pc = install({ config: JSON.parse(fs.readFileSync(app, "utf8")) }).start();
  for (const code of [made[0], made[2], made[4]]) assert.equal((await pc.special.redeem(code)).ok, true);
  assert.deepEqual(pc.lib.list().map((d) => d.id).sort(), ids);
});

test("when something is missing: no internet, a server that sleeps, a line that breaks, a package that is not ours", async (t) => {
  const { serve } = await import(pathToFileURL(path.join(__dirname, "../server/local.mjs")).href);
  const home = path.join(tempDir("bh-gift-owner-"), "decals");
  const app = path.join(tempDir("bh-gift-app-"), "gifts.json");
  fs.writeFileSync(app, '{"server":"","keys":[]}');
  const said = [];
  const me = tool({ home, app, say: (x) => said.push(x) });
  me.setup();
  const s = await serve({ admin: /([a-f0-9]{64})$/.exec(said[0] + said[1])[1], sleep: async () => {}, log: () => {} });
  t.after(() => s.close());
  me.server(s.url);
  const picture = path.join(tempDir("bh-gift-still-"), "a.png");
  fs.writeFileSync(picture, STILL);
  assert.throws(() => me.pack(picture, null, null, {}), /--name/);
  me.pack(picture, null, null, { name: "Still one", body: "23" });
  await me.upload("still one");
  const [one, two] = await me.make("Still one", "2", "", { until: "2999-01-01" });
  await assert.rejects(me.make("Still one", "2", "", { until: "2020-01-01" }), /still to come/);
  const config = JSON.parse(fs.readFileSync(app, "utf8"));

  const none = install({ config: { server: "", keys: [] } }).start();
  assert.deepEqual([none.special.on(), none.special.state().on, (await none.special.redeem(one)).ok, none.lib.list()], [false, false, false, []]);
  for (const server of ["http://example.com/", "ftp://x/", 5]) assert.equal(install({ config: { ...config, server } }).start().special.on(), false);

  const A = install({ config });
  const down = async () => {
    throw new Error("fetch failed");
  };
  assert.equal((await A.start({ ask: down, online: async () => false }).special.redeem(one)).why, "net");
  assert.equal((await A.start({ ask: down }).special.redeem(one)).why, "asleep");
  assert.equal((await A.start({ ask: async () => ({ status: 540, json: { message: "paused" } }) }).special.redeem(one)).why, "asleep");
  assert.equal((await A.start({ ask: async () => ({ status: 500, json: { v: 1, ok: false, why: "trouble" } }) }).special.redeem(one)).why, "asleep");

  // the code goes through, the package does not: it is theirs, and comes when they ask again
  let pc = A.start({ fetchFile: down });
  const r = await pc.special.redeem(one);
  assert.deepEqual([r.ok, r.fresh, r.missing, pc.special.state()], [true, true, 1, { on: true, has: 0, missing: 1, away: 0 }]);
  assert.deepEqual(pc.lib.list(), []);
  pc = A.start();
  assert.deepEqual([(await pc.special.again()).missing, pc.special.state().has], [0, 1]);
  pc.lib.again();
  const [d] = pc.lib.list();
  assert.deepEqual([d.name, d.anim, pc.lib.designed(d.hash), pc.lib.animated(d.hash)], ["Still one", false, null, null]);
  assert.ok(pc.lib.unpacked(d.hash));

  // a server somebody else took over: it knows the key, and still nothing it signs itself is opened
  const stranger = crypto.generateKeyPairSync("ed25519").privateKey;
  const had = JSON.parse(fs.readFileSync(path.join(home, "decals.json"), "utf8"))[0];
  const evil = packages.build({ id: had.id, kind: "still", name: "Bad", body: 23, hash: "1".repeat(20) }, { "picture.png": STILL }, Buffer.from(had.key, "base64"), stranger);
  s.store.files.set("evil", evil);
  await s.store.rpc("gifts_put", { p_id: had.id, p_file: "evil", p_size: evil.length, p_sha256: packages.sha256(evil), p_key: had.key });
  const B = install({ config }).start();
  const bad = await B.special.redeem(two);
  assert.deepEqual([bad.ok, bad.missing, B.lib.list()], [true, 1, []]);
  // and it takes nothing away from somebody who has the right one
  const same = await A.start().special.redeem(one);
  assert.deepEqual([same.ok, same.missing, A.start({ ask: down }).lib.list().length], [true, 0, 1]);
});

test("the window: paste, redeem, put it on; every answer has its words; the word stays covered", async (t) => {
  const { install: fake, byKey, text } = require("../sdk/testing/fake-dom");
  const DOM = require("../core/renderer/dom");
  const dom = fake();
  t.after(() => dom.restore());
  const { lineOf, WHY } = require("../core/plugins/car-presets/gifts-ui.js");
  for (const why of ["empty", "none", "typo", "wrong", "used", "off", "ended", "slow", "old", "net", "asleep", "nothing"]) assert.ok(WHY[why].de && WHY[why].en, why);
  assert.deepEqual(lineOf({ ok: false, why: "slow", wait: 61 }).slice(1), [WHY.slow, { n: 2 }]);
  assert.equal(lineOf({ ok: false, why: "something new" })[1], WHY.asleep);

  const D = { id: ID, name: "Made up", body: 23, ours: true };
  const calls = [];
  const wins = [];
  const toasts = [];
  let state = { on: true, has: 0, missing: 0, away: 0 };
  let answer = null;
  const ctx = {
    dom: { h: DOM.h },
    t: (x, v) => String(x && x.en ? x.en : x).replace(/\{(\w+)\}/g, (_, k) => (v || {})[k]),
    invoke: async (what, p) => {
      calls.push([what, p]);
      if (what === "gifts") return state;
      if (what === "giftClip") return p.word ? { ok: true } : { ok: true, text: "bhd-aaaa" };
      if (what === "giftRedeem") return answer;
      if (what === "giftWords") return ["BHR-ABCD"];
      if (what === "giftWordFile") return { ok: true, file: "word.txt" };
    },
    ui: {
      addStyle() {},
      toast: (x) => toasts.push(x),
      overlay(def) {
        const el = dom.document.createElement("div");
        def.render(el);
        const w = { el, close: (v) => def.onClose && def.onClose(v) };
        wins.push(w);
        return w;
      },
    },
    ownDecals: { load: async () => [], pic: () => DOM.h("i") },
  };
  require("../core/plugins/car-presets/gifts-ui.js")(ctx);
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const got = ctx.ownDecals.redeem();
  await tick();
  const [w] = wins;
  const press = async (key) => (byKey(w.el, "gift/" + key)[0].click(), tick());
  await press("paste");
  assert.equal(byKey(w.el, "gift/code")[0].value, "BHD-AAAA");
  answer = { ok: false, why: "used", decals: [], state };
  await press("go");
  assert.deepEqual(calls.at(-1), ["giftRedeem", { text: "BHD-AAAA" }]);
  assert.match(text(w.el), /used already/);
  assert.equal(byKey(w.el, "gift/word").length, 0, "nothing to bring back yet");
  answer = { ok: true, kind: "code", fresh: true, missing: 0, decals: [D], state: { ...state, has: 1 } };
  await press("go");
  assert.match(text(w.el), /Made up is yours now/);
  await press("word");
  const word = wins[1].el;
  assert.ok(!text(word).includes("ABCD"), "covered: somebody may be streaming");
  byKey(word, "gift/show")[0].click();
  assert.match(text(word), /BHR-ABCD/);
  await press("wear");
  assert.equal(await got, D);
});
