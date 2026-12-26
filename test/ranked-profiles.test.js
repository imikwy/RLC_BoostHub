"use strict";

// Ranked profile pictures and player banners (core/plugins/ranked/profiles.js): what they replace comes back.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const makeProfiles = require("../core/plugins/ranked/profiles");

const ASSETS = path.join(__dirname, "..", "core", "assets");

function boot(t, o = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-profiles-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "photos"), keep = path.join(root, "keep");
  fs.mkdirSync(dir);
  const make = () =>
    makeProfiles({
      photos: () => dir, keep: () => keep, assets: ASSETS, log: { warn() {} },
      image: (file) => (fs.existsSync(file) ? Buffer.from("picture " + path.basename(file)) : null),
      banners: async (specs) => specs.map((s) => Buffer.from(`banner ${s.name} ${s.look ? s.look.style : "standard"}`)),
      ...o,
    });
  return { dir, make, has: (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : null), put: (f, x) => fs.writeFileSync(path.join(dir, f), x) };
}

test("ranked profiles: a picture and a banner for everybody, the faces come back for the next match", async (t) => {
  const b = boot(t);
  b.put("zen.png", "face of Zen");
  b.put("_banner_zen.png", "blue banner");
  b.put("vatira.png", "face of Vatira");
  const p = b.make();
  assert.equal(await p.wear([{ name: "Zen" }, { name: "[GG] grinder_7" }, { name: "Vatira", own: true }]), 2);
  assert.match(b.has("zen.png"), /^picture av-\d+\.jpg$/);
  assert.match(b.has("_banner_zen.png"), /^banner Zen /);
  assert.match(b.has("gggrinder7.png"), /^picture /, "by the name in the game, the clan tag with it");
  assert.equal(b.has("vatira.png"), "face of Vatira", "a picture the user chose stays");
  assert.match(b.has("_banner_vatira.png"), /^banner /);
  assert.ok(p.restore());
  assert.equal(b.has("zen.png"), "face of Zen");
  assert.equal(b.has("_banner_zen.png"), "blue banner");
  assert.deepEqual(fs.readdirSync(b.dir).sort(), ["_banner_zen.png", "vatira.png", "zen.png"], "nothing of ours stays");
  assert.equal(p.restore(), false, "once");
});

test("ranked profiles: from ranked match to ranked match, and after a hub that ended in one", async (t) => {
  const b = boot(t);
  b.put("zen.png", "face of Zen");
  const p = b.make();
  await p.wear([{ name: "Zen" }]);
  const zen = b.has("zen.png");
  await p.wear([{ name: "Zen" }, { name: "nass" }]);
  assert.equal(b.has("zen.png"), zen, "the same picture in every match");
  // the hub is gone without a word: the next one puts the face back
  assert.ok(b.make().restore());
  assert.deepEqual(fs.readdirSync(b.dir), ["zen.png"]);
  assert.equal(b.has("zen.png"), "face of Zen");
});

test("ranked profiles: banners that are done late do not land in the next match", async (t) => {
  let done = () => {};
  const b = boot(t, { banners: () => new Promise((r) => (done = () => r([Buffer.from("late")]))) });
  const p = b.make();
  const first = p.wear([{ name: "Zen" }]);
  p.restore(); // a match of the club starts
  done();
  await first;
  assert.deepEqual(fs.readdirSync(b.dir), []);
});

test("ranked profiles: never the same picture twice in a match", async (t) => {
  const b = boot(t);
  const same = ["JiiYee", "Blaze.no"]; // one picture by their names alone
  await b.make().wear([...same, "Zen", "nass"].map((name) => ({ name })));
  assert.equal(new Set(["jiiyee", "blazeno", "zen", "nass"].map((k) => b.has(k + ".png"))).size, 4);
});

test("ranked profiles: no folder, nobody, no drawing: nothing happens", async (t) => {
  const b = boot(t, { banners: async () => [], image: () => null });
  assert.equal(await b.make().wear([{ name: "Zen" }, { name: "★" }, null]), 0);
  assert.equal(await makeProfiles({ photos: () => null, keep: () => b.dir, assets: ASSETS, log: { warn() {} } }).wear([{ name: "Zen" }]), 0);
  assert.deepEqual(fs.readdirSync(b.dir), []);
});

test("ranked profiles: a banner by the name alone, every style in use, some keep the standard one", () => {
  const { bannerOf, STYLES } = makeProfiles;
  assert.deepEqual(bannerOf("Zen"), bannerOf("zen"));
  const all = Array.from({ length: 2000 }, (_, i) => bannerOf("player" + i));
  const plain = all.filter((x) => !x).length;
  assert.ok(plain > 140 && plain < 260, String(plain));
  assert.equal(new Set(all.filter(Boolean).map((x) => x.style)).size, STYLES.length);
});
