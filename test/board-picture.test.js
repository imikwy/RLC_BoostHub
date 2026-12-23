"use strict";

// The user's career picture as a file Rocket League can load (core/plugins/car-presets/board-picture.js).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const { boardPictures, kindOf } = require("../core/plugins/car-presets/board-picture");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const JPG = Buffer.from("/9j/2Q==", "base64");
const WEBP = Buffer.concat([Buffer.from("RIFF\x10\0\0\0WEBPVP8 ", "latin1"), Buffer.alloc(8)]);
const url = (kind, b) => `data:image/${kind};base64,${b.toString("base64")}`;
const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-pic-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
/** a hub window whose page answers with `answer()` */
const windowOf = (answer) => {
  const w = { asked: [], webContents: { executeJavaScript: async (code) => (w.asked.push(code), answer()) } };
  return w;
};

test("board picture: PNG and JPEG go in as what they are, whatever their name says", (t) => {
  const dir = temp(t);
  const p = boardPictures({ win: () => null });
  assert.match(p.file(dir, url("png", PNG)), /^bh-user-[0-9a-f]{16}\.png$/);
  assert.match(p.file(dir, url("png", JPG)), /\.jpg$/, "a JPEG that says PNG");
  const own = path.join(dir, "me.png");
  fs.writeFileSync(own, JPG);
  assert.match(p.file(dir, `${pathToFileURL(own).href}?v=1`), /\.jpg$/, "a file from the picture folder");
  for (const bad of [null, "", 7, "data:text/html;base64,AAAA", url("png", Buffer.from("no picture")), path.join(dir, "gone.png"), dir]) assert.equal(p.file(dir, bad), "", String(bad));
});

test("board picture: a WebP is turned into a PNG by the hub's window, once, and told when it is ready", async (t) => {
  const dir = temp(t);
  const w = windowOf(() => url("png", PNG));
  const p = boardPictures({ win: () => w });
  const ready = await new Promise((res) => {
    assert.equal(p.file(dir, url("webp", WEBP), () => res("first")), "", "not ready yet, and no broken file");
    assert.equal(p.file(dir, url("webp", WEBP)), "");
    assert.deepEqual(fs.readdirSync(dir), []);
  });
  assert.equal(ready, "first");
  const name = p.file(dir, url("webp", WEBP));
  assert.equal(kindOf(fs.readFileSync(path.join(dir, name))), "png");
  assert.equal(w.asked.length, 1, "asked once");
  assert.equal(p.file(dir, url("png", WEBP)), name, "a WebP that says PNG");
});

test("board picture: no window yet is tried again; a picture the window cannot read is left out", async (t) => {
  const dir = temp(t);
  let w = null;
  const p = boardPictures({ win: () => w });
  assert.equal(p.file(dir, url("webp", WEBP)), "");
  await new Promise((r) => setImmediate(r));
  w = windowOf(() => url("png", PNG));
  await new Promise((res) => p.file(dir, url("webp", WEBP), () => res(null)));
  assert.match(p.file(dir, url("webp", WEBP)), /\.png$/);

  const warned = [];
  const broken = windowOf(() => Promise.reject(new Error("cannot be decoded")));
  const q = boardPictures({ win: () => broken, warn: (m) => warned.push(m) });
  q.file(dir, url("webp", WEBP));
  await new Promise((r) => setImmediate(r));
  assert.equal(q.file(dir, url("webp", WEBP)), "");
  await new Promise((r) => setImmediate(r));
  assert.equal(broken.asked.length, 1, "not tried again and again");
  assert.equal(warned.length, 1);
});
