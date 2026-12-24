"use strict";
// car-presets: which Rocket League picture package belongs to an item (names only), and the PNG writer.

const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("zlib");
const T = require("../core/plugins/car-presets/thumbs");

const FILES = [
  "Wheel_8Ball_T_SF.upk",
  "Wheel_8Ball_SF.upk",
  "WHEEL_Crypt_T_SF.upk",
  "Boost_AlienLiquid_T_SF.upk",
  "Hat_AlarmClock_T_SF.upk",
  "Body_MuscleCar_T_SF.upk",
  "Body_Octane_T_SF.upk",
  "Skin_Octane_FaZeClan_Away_T_SF.upk",
  "skin_octane_fazeclan_T_SF.upk",
  "skin_musclecar_fazeclan_T_SF.upk",
  "skin_musclecar_fazeclan_away_T_SF.upk",
  "skin_musclecar_flames_T_SF.upk",
  "skin_musclecar_stripes_T_SF.upk",
  "skin_octane_flames_T_SF.upk",
  "skin_octane_stripes_T_SF.upk",
  "skin_octane_wings_T_SF.upk",
  "skin_grain_shared_T_SF.upk",
  "skin_octane_shared_T_SF.upk",
  "skin_universal_starburst_T_SF.upk",
  "skin_octane_comet_T_SF.upk",
  "skin_musclecar_hotrod_T_SF.upk",
  "skin_musclecar_bolts_T_SF.upk",
];
const DECALS = [
  [1, "FaZe Clan (Away)", 23],
  [2, "FaZe Clan (Home)", 403],
  [3, "Flames", 403],
  [4, "Stripes", 403],
  [5, "Flames", 23],
  [6, "Stripes", 23],
  [7, "Wings", 23],
  [8, "Shared", 0],
  [9, "Starburst", 0],
  [10, "Nowhere", 23],
  // names under one body's code only: these teach the code names
  [12, "Comet", 23],
  [13, "Hot Rod", 403],
  [14, "Bolts", 403],
];

test("thumbs: plain items match their picture by name, prefix and case do not matter", () => {
  const idx = T.indexFiles(FILES);
  assert.equal(T.fileFor(idx, "wheels", [1, "8-Ball"]), "Wheel_8Ball_T_SF.upk");
  assert.equal(T.fileFor(idx, "wheels", [2, "Crypt"]), "WHEEL_Crypt_T_SF.upk");
  assert.equal(T.fileFor(idx, "boost", [3, "Alien Liquid"]), "Boost_AlienLiquid_T_SF.upk");
  assert.equal(T.fileFor(idx, "topper", [4, "Alarm Clock"]), "Hat_AlarmClock_T_SF.upk");
  assert.equal(T.fileFor(idx, "topper", [5, "(Alpha Reward) Alarm Clock"]), "Hat_AlarmClock_T_SF.upk", "a reward label in front is left out");
  assert.equal(T.fileFor(idx, "boost", [6, "Crypt"]), null, "only the list's own kind of file");
  assert.equal(T.fileFor(idx, "antenna", [7, "Something Else"]), null);
});

test("thumbs: decals learn each body's code name and pick that body's picture", () => {
  const idx = T.indexFiles(FILES);
  idx.codes = T.learnCodes(idx, DECALS);
  assert.equal(idx.codes.get(23), "octane");
  assert.equal(idx.codes.get(403), "musclecar");
  assert.equal(T.fileFor(idx, "decal", DECALS[0]), "Skin_Octane_FaZeClan_Away_T_SF.upk");
  assert.equal(T.fileFor(idx, "decal", DECALS[1]), "skin_musclecar_fazeclan_T_SF.upk", "home is the plain one");
  assert.equal(T.fileFor(idx, "decal", DECALS[2]), "skin_musclecar_flames_T_SF.upk");
  assert.equal(T.fileFor(idx, "decal", DECALS[4]), "skin_octane_flames_T_SF.upk");
  assert.equal(T.fileFor(idx, "decal", DECALS[7]), "skin_octane_shared_T_SF.upk", "a decal for every car: the Octane's");
  assert.equal(T.fileFor(idx, "decal", DECALS[8]), "skin_universal_starburst_T_SF.upk");
  assert.equal(T.fileFor(idx, "decal", DECALS[9]), null);
  // a body never learnt gets no picture rather than another body's
  assert.equal(T.fileFor(idx, "decal", [11, "Flames", 999]), null);
  // the body's own picture through its decal code name
  assert.equal(T.fileFor(idx, "body", [403, "Dominus"]), "Body_MuscleCar_T_SF.upk");
  assert.equal(T.fileFor(idx, "body", [23, "Octane"]), "Body_Octane_T_SF.upk");
});

test("thumbs: a code seen once, or shared evenly, is not trusted", () => {
  const idx = T.indexFiles(["skin_octane_flames_T_SF.upk", "skin_grain_wings_T_SF.upk", "skin_octane_wings_T_SF.upk"]);
  const codes = T.learnCodes(idx, [
    [1, "Flames", 50],
    [2, "Wings", 60],
  ]);
  assert.equal(codes.has(50), false, "one decal is not enough");
  assert.equal(codes.has(60), false, "a name under two codes says nothing");
});

test("thumbs: the PNG writer makes a valid picture", () => {
  const rgba = Buffer.alloc(2 * 2 * 4, 255);
  const png = T.png(2, 2, rgba);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 2);
  assert.equal(png.readUInt32BE(20), 2);
  const idat = png.indexOf("IDAT");
  const len = png.readUInt32BE(idat - 4);
  const raw = zlib.inflateSync(png.subarray(idat + 4, idat + 4 + len));
  assert.equal(raw.length, (2 * 4 + 1) * 2);
});

// ------------------------------------------------------------------ block-compressed pictures

/** one DXT1 block: two colours (5:6:5) and a 2-bit choice for each of its 16 pixels */
function dxt1(c0, c1, choices) {
  const b = Buffer.alloc(8);
  b.writeUInt16LE(c0, 0);
  b.writeUInt16LE(c1, 2);
  b.writeUInt32LE(choices >>> 0, 4);
  return b;
}

test("thumbs: a DXT1 block becomes its two colours and the ones between", () => {
  // red and blue, every pixel the first colour except the second one
  const px = T.unblock(dxt1(0xf800, 0x001f, 0b0100), 4, 4, false);
  assert.deepEqual([...px.subarray(0, 4)], [0, 0, 255, 255]); // B, G, R, A: red
  assert.deepEqual([...px.subarray(4, 8)], [255, 0, 0, 255]); // blue
  assert.equal(px.length, 64);
});

test("thumbs: DXT5 and DXT3 carry their own alpha in front of the colours", () => {
  const colour = dxt1(0xffff, 0x0000, 0);
  // DXT5: alpha 255 and 0, every pixel the second one (index 1)
  const a5 = Buffer.alloc(8);
  a5[0] = 255;
  a5[1] = 0;
  let bits = 0n;
  for (let k = 0; k < 16; k++) bits |= 1n << BigInt(3 * k);
  for (let k = 0; k < 6; k++) a5[2 + k] = Number((bits >> BigInt(8 * k)) & 255n);
  const five = T.unblock(Buffer.concat([a5, colour]), 4, 4, true);
  assert.deepEqual([...five.subarray(0, 4)], [255, 255, 255, 0]);
  // DXT3: sixteen 4-bit alphas; the first pixel 15 (opaque), the second 0
  const a3 = Buffer.alloc(8);
  a3[0] = 0x0f;
  const three = T.unblock(Buffer.concat([a3, colour]), 4, 4, "dxt3");
  assert.equal(three[3], 255);
  assert.equal(three[7], 0);
});

// ------------------------------------------------------------------ pictures Rocket League read itself

/** a raw picture as our plugin writes it: "RLT1", width, height, kind, pixels */
function raw(w, h, kind, pixels) {
  const head = Buffer.alloc(16);
  head.write("RLT1", 0, "latin1");
  head.writeUInt32LE(w, 4);
  head.writeUInt32LE(h, 8);
  head.writeUInt32LE(kind, 12);
  return Buffer.concat([head, pixels]);
}

test("thumbs: a raw picture from the game is read in every kind the graphics card keeps", () => {
  const bgra = Buffer.alloc(8 * 8 * 4);
  for (let i = 0; i < bgra.length; i += 4) bgra.set([10, 20, 30, 255], i);
  assert.deepEqual([...T.readRaw(raw(8, 8, 0, bgra)).px.subarray(0, 4)], [10, 20, 30, 255]);
  // RGBA comes back as BGRA
  assert.deepEqual([...T.readRaw(raw(8, 8, 2, bgra)).px.subarray(0, 4)], [30, 20, 10, 255]);
  const blocks = Buffer.concat(new Array(4).fill(dxt1(0xf800, 0x001f, 0)));
  const pic = T.readRaw(raw(8, 8, 1, blocks));
  assert.equal(pic.w, 8);
  assert.deepEqual([...pic.px.subarray(0, 4)], [0, 0, 255, 255]);
  // not ours, cut short, or a kind nobody knows: nothing
  assert.equal(T.readRaw(Buffer.from("nothing here at all, not a picture")), null);
  assert.equal(T.readRaw(raw(8, 8, 0, bgra.subarray(0, 100))), null);
  assert.equal(T.readRaw(raw(8, 8, 9, bgra)), null);
});

test("thumbs: a raw picture becomes the same small PNG in every place it is kept, an empty one none", () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-raw-"));
  try {
    const full = Buffer.alloc(256 * 256 * 4);
    for (let i = 0; i < full.length; i += 4) full.set([200, 100, 50, 255], i);
    fs.writeFileSync(path.join(dir, "a.raw"), raw(256, 256, 0, full));
    const outs = [path.join(dir, "game", "Body_New_T.png"), path.join(dir, "hub", "Body_New.png")];
    assert.equal(T.writeRawPicture(path.join(dir, "a.raw"), outs, 128), "made");
    for (const o of outs) {
      const png = fs.readFileSync(o);
      assert.equal(png.toString("latin1", 1, 4), "PNG");
      assert.equal(png.readUInt32BE(16), 128); // scaled like the pictures read from packages
    }
    fs.writeFileSync(path.join(dir, "b.raw"), raw(256, 256, 0, Buffer.alloc(256 * 256 * 4)));
    assert.equal(T.writeRawPicture(path.join(dir, "b.raw"), [path.join(dir, "game", "empty.png")], 128), "none");
    assert.equal(fs.existsSync(path.join(dir, "game", "empty.png")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("thumbs: a picture the game read is found again, also for a package with no file of its name", () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const idx = T.indexFiles(FILES);
  assert.equal(T.cacheName(idx, "Body_Octane_T"), "Body_Octane.png");
  // the newest cars lie under file names nobody can guess: the package's own name
  assert.equal(T.cacheName(idx, "Body_Brandnew_T"), "Body_Brandnew.png");
  assert.equal(T.cacheName(idx, "../evil"), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-cache-"));
  try {
    const cooked = path.join(dir, "cooked");
    const cache = path.join(dir, "cache");
    fs.mkdirSync(cooked);
    fs.mkdirSync(cache);
    for (const f of FILES) fs.writeFileSync(path.join(cooked, f), "");
    const reader = T.create({ cookedDir: cooked, key: Buffer.alloc(32), cacheDir: cache, exact: (list, item) => (item[0] === 9 ? "Body_Brandnew_T" : null) });
    assert.equal(reader.picture("body", [9, "Brand New"]), null);
    // the game read it: the PNG is there now
    fs.writeFileSync(path.join(cache, "Body_Brandnew.png"), T.png(1, 1, Buffer.from([1, 2, 3, 255])));
    reader.reset();
    assert.match(String(reader.picture("body", [9, "Brand New"])), /^data:image\/png;base64,/);
    // the hub's own cache is empty (a new install, another hub made them): the game's folder has the picture still
    const game = path.join(dir, "game");
    fs.mkdirSync(game);
    const pixel = T.png(1, 1, Buffer.from([9, 8, 7, 255]));
    fs.writeFileSync(path.join(game, "Body_Brandnew_T.png"), pixel);
    fs.writeFileSync(path.join(game, "Body_Octane_T.png"), pixel);
    const names = { 9: "Body_Brandnew_T", 23: "Body_Octane_T" };
    const fresh = T.create({ cookedDir: cooked, key: Buffer.alloc(32), cacheDir: path.join(dir, "none"), gameDir: () => game, exact: (list, item) => names[item[0]] || null });
    const url = "data:image/png;base64," + pixel.toString("base64");
    assert.equal(fresh.picture("body", [9, "Brand New"]), url);
    assert.equal(fresh.picture("body", [23, "Octane"]), url, "a package only the game can open");
    assert.equal(fresh.picture("body", [77, "Nobody knows it"]), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
