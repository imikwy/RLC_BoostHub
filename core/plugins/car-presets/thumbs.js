"use strict";

/**
 * 2D pictures of items, read from Rocket League's own files: every item has a small picture package next to
 * its real one (…_T_SF.upk, a 256 x 256 picture for the garage). We show those pictures in the editor's lists
 * and beside the car, so what the 3D car cannot show is still seen.
 *
 * Which picture belongs to which item: when our BakkesMod plugin has written the game's item list (bm-items.js),
 * every item names its own picture package, exactly. Without it we guess from names: Rocket League's file names
 * are its own code names ("Body_Bone"), not the shop names, so an item gets a picture only when its name clearly
 * matches a file (a wrong picture is worse than none); decals learn the code name of each body from the decals
 * that match.
 *
 * Reading: the package's tables are encrypted with the key the game's own package reader (boards/rlpkg.js)
 * uses, and its data is zlib-compressed. We read the picture packages ourselves (the game's reader only knows
 * the newer package versions); the key is taken from the game at run time, never stored here.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");

const TAG = 0x9e2a83c1;
const SUFFIX = /_T_SF\.upk$/i;

/** the picture packages' name prefixes for each item list */
const PREFIX = {
  antenna: ["antenna"],
  body: ["body"],
  boost: ["boost"],
  topper: ["hat"],
  finish: ["paintfinish"],
  decal: ["skin"],
  wheels: ["wheel"],
  engine: ["engineaudio"],
  trail: ["ss"],
  goal: ["explosion"],
  anthem: ["anthem"],
};

const fold = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** "(Alpha Reward) Gold Rush" -> "Gold Rush"; "FaZe Clan (Away)" -> { base: "FaZe Clan", side: "away" } */
function nameParts(name) {
  let base = String(name || "").replace(/^\s*\([^)]*\)\s*/, "");
  let side = "";
  let tag = "";
  const m = base.match(/\(([^)]*)\)\s*$/);
  if (m) {
    tag = m[1];
    if (/\baway\b/i.test(tag)) side = "away";
    else if (/\bhome\b/i.test(tag)) side = "home";
    base = base.slice(0, m.index).trim();
  }
  return { base, side, tag };
}

/**
 * An index of the picture packages: prefix -> Map(folded rest -> file), and for decals the rest split in
 * (body code, name).
 * @param {string[]} files the file names of TAGame/CookedPCConsole
 */
function indexFiles(files) {
  /** @type {Record<string, Map<string, string>>} */
  const byPrefix = {};
  /** @type {{ file: string, code: string, k: string }[]} */
  const skins = [];
  /** every picture package by its lower-case name, for the exact names of the game's item list */
  const all = new Map();
  for (const f of files || []) {
    if (!SUFFIX.test(f)) continue;
    all.set(f.toLowerCase(), f);
    const stem = f.replace(SUFFIX, "");
    const i = stem.indexOf("_");
    if (i <= 0) continue;
    const pre = stem.slice(0, i).toLowerCase();
    const rest = stem.slice(i + 1);
    if (pre === "skin") {
      const j = rest.indexOf("_");
      if (j > 0) skins.push({ file: f, code: rest.slice(0, j).toLowerCase(), k: fold(rest.slice(j + 1)) });
      continue;
    }
    const map = byPrefix[pre] || (byPrefix[pre] = new Map());
    const k = fold(rest);
    if (k && !map.has(k)) map.set(k, f);
  }
  return { byPrefix, skins, all, codes: null };
}

/**
 * The file of an exact picture package name, when Rocket League has it. BakkesMod names the package without the
 * "_SF" (seek-free) suffix the cooked file carries ("Skin_Backfire_Flames_T" -> Skin_Backfire_Flames_T_SF.upk), so
 * both spellings are tried.
 */
function exactFile(idx, pkg) {
  if (!idx || !idx.all || typeof pkg !== "string" || !pkg) return null;
  const base = pkg.trim().replace(/\.upk$/i, "");
  if (!base) return null;
  for (const name of [base, base + "_SF"]) {
    const f = idx.all.get((name + ".upk").toLowerCase());
    if (f) return f;
  }
  return null;
}

/**
 * The name a picture is kept under in the hub's own cache: the cooked file's name without its ending; for a package
 * Rocket League has under another file name (the newest licensed cars), the package's own name.
 */
function cacheName(idx, pkg) {
  const file = exactFile(idx, pkg);
  if (file) return file.replace(SUFFIX, "") + ".png";
  const base = String(pkg || "").trim().replace(/\.upk$/i, "").replace(/_SF$/i, "").replace(/_T$/i, "");
  return /^[A-Za-z0-9_\-]+$/.test(base) ? base + ".png" : null;
}

/** the folded spellings an item name may have in a file name, most exact first */
function spellings(name) {
  const { base, tag } = nameParts(name);
  const out = [];
  const add = (s) => {
    const k = fold(s);
    if (k.length >= 3 && !out.includes(k)) out.push(k);
  };
  add(base + " " + tag);
  add(base);
  add(String(name || ""));
  add(base.replace(/^the\s+/i, ""));
  return out;
}

/** a decal's folded name with its side, as decal files spell it ("fazeclanaway", "fazeclana") */
function decalKeys(name) {
  const { base, side, tag } = nameParts(name);
  const b = fold(base.replace(/\b(19|20)\d\d\b/g, ""));
  if (b.length < 3) return [];
  const out = [];
  if (side === "away") out.push(b + "away", b + "a");
  else if (side === "home") out.push(b + "home", b);
  else {
    if (tag) out.push(fold(base + tag));
    out.push(b);
  }
  return out;
}

/**
 * Learn each body's code name in decal files ("musclecar" for the Dominus) from the decals whose name is found
 * under exactly one code: the code seen most for a body wins.
 * @param {{ skins: any[] }} idx
 * @param {any[]} decals [id, name, body]
 */
function learnCodes(idx, decals) {
  /** @type {Map<number, Map<string, number>>} */
  const count = new Map();
  const byKey = new Map();
  for (const s of idx.skins) {
    if (!byKey.has(s.k)) byKey.set(s.k, new Set());
    byKey.get(s.k).add(s.code);
  }
  for (const d of decals || []) {
    const body = Number(d[2]) || 0;
    if (!body) continue;
    for (const k of decalKeys(d[1])) {
      const codes = byKey.get(k);
      if (!codes || !codes.size) continue;
      // only a name found under one code says something about the body
      if (codes.size === 1) {
        const code = [...codes][0];
        const c = count.get(body) || new Map();
        c.set(code, (c.get(code) || 0) + 1);
        count.set(body, c);
      }
      break;
    }
  }
  // a body's code: seen at least twice and clearly more than any other; a code taken by one body only
  /** @type {Map<string, { body: number, n: number }>} */
  const best = new Map();
  for (const [body, c] of count) {
    const ranked = [...c.entries()].sort((a, b) => b[1] - a[1]);
    const [code, n] = ranked[0];
    const second = ranked[1] ? ranked[1][1] : 0;
    if (n < 2 || n < second * 2) continue;
    const held = best.get(code);
    if (!held || held.n < n) best.set(code, { body, n });
  }
  /** @type {Map<number, string>} */
  const codes = new Map();
  for (const [code, v] of best) codes.set(v.body, code);
  return codes;
}

/**
 * The picture package of one item, or null.
 * @param {ReturnType<typeof indexFiles>} idx
 * @param {string} list the item list ("decal", "wheels", …)
 * @param {[number, string, number?]} item
 * @param {{ octaneCode?: string }} [opts]
 */
function fileFor(idx, list, item, opts = {}) {
  if (!idx || !item) return null;
  const name = item[1];
  if (list === "decal") {
    const keys = decalKeys(name);
    if (!keys.length) return null;
    const body = Number(item[2]) || 0;
    const codes = idx.codes || new Map();
    const want = body ? codes.get(body) : null;
    if (body && !want) return null;
    const octane = opts.octaneCode || codes.get(23) || "octane";
    for (const k of keys) {
      const hits = idx.skins.filter((s) => s.k === k);
      if (!hits.length) continue;
      if (want) {
        const h = hits.find((s) => s.code === want);
        if (h) return h.file;
        continue;
      }
      // a decal for every car: its Octane version, else any
      const h = hits.find((s) => s.code === octane) || hits[0];
      return h.file;
    }
    return null;
  }
  const pres = PREFIX[list] || [];
  for (const k of spellings(name)) {
    for (const pre of pres) {
      const map = idx.byPrefix[pre];
      if (map && map.has(k)) return map.get(k);
    }
  }
  if (list === "body" && idx.codes) {
    // a body's code name from its decals ("Body_MuscleCar" for the Dominus)
    const code = idx.codes.get(Number(item[0]));
    const map = idx.byPrefix.body;
    if (code && map && map.has(code)) return map.get(code);
  }
  return null;
}

// ------------------------------------------------------------------ reading a picture package

/** decrypt, unpack: { h, data } with the whole package as the game sees it */
function readPackage(file, key) {
  const b = fs.readFileSync(file);
  if (b.length < 64 || b.readUInt32LE(0) !== TAG) throw new Error("not a package");
  let o = 4;
  const i32 = () => {
    const v = b.readInt32LE(o);
    o += 4;
    return v;
  };
  const fstr = () => {
    const n = i32();
    o += n >= 0 ? n : -n * 2;
  };
  const h = {};
  o += 4; // file and licensee version
  h.headerSize = i32();
  fstr();
  i32(); // package flags
  h.nameCount = i32();
  h.nameOffset = i32();
  h.exportCount = i32();
  h.exportOffset = i32();
  i32(); // import count
  i32(); // import offset
  o += 4 * 5; // depends, import/export guids, thumbnail table
  o += 16; // guid
  const gens = i32();
  o += gens * 12;
  o += 8; // engine and cooker version
  i32(); // compression flags
  const chunks = i32();
  o += Math.max(0, chunks) * 16;
  i32(); // package source
  const extra = i32();
  for (let k = 0; k < extra; k++) fstr();
  const allocs = i32();
  for (let k = 0; k < allocs; k++) {
    o += 20;
    const n = i32();
    o += n * 4;
  }
  const garbage = i32();
  const chunkInfo = i32();
  let size = h.headerSize - garbage - h.nameOffset;
  size = (size + 15) & ~15;
  if (size <= 0 || h.nameOffset + size > b.length) throw new Error("bad header");
  const dec = crypto.createDecipheriv("aes-256-ecb", key, null);
  dec.setAutoPadding(false);
  const plain = Buffer.concat([dec.update(b.subarray(h.nameOffset, h.nameOffset + size)), dec.final()]);
  const list = chunkList(plain, chunkInfo, b.length);
  if (!list) throw new Error("the tables do not decrypt");
  const total = Math.max(h.headerSize, ...list.map((c) => c.uo + c.us));
  if (total > 64 * 1024 * 1024) throw new Error("too big");
  const data = Buffer.alloc(total);
  b.copy(data, 0, 0, h.nameOffset);
  plain.copy(data, h.nameOffset, 0, Math.min(plain.length, h.headerSize - h.nameOffset));
  for (const c of list) {
    let p = c.co;
    if (b.readUInt32LE(p) !== TAG) throw new Error("bad chunk");
    const sumU = b.readInt32LE(p + 12);
    p += 16;
    const blocks = [];
    for (let u = 0; u < sumU; ) {
      const bc = b.readInt32LE(p);
      const bu = b.readInt32LE(p + 4);
      p += 8;
      if (bu <= 0) throw new Error("bad block");
      blocks.push([bc, bu]);
      u += bu;
    }
    let w = c.uo;
    for (const [bc, bu] of blocks) {
      zlib.inflateSync(b.subarray(p, p + bc)).copy(data, w, 0, bu);
      w += bu;
      p += bc;
    }
  }
  return { h, data };
}

/** the package's chunks from its decrypted tables; null when this is not what the right key gives */
function chunkList(plain, at, fileSize) {
  if (at < 0 || at + 4 > plain.length) return null;
  let q = at;
  const count = plain.readInt32LE(q);
  q += 4;
  if (count < 0 || count > 64 || q + count * 24 > plain.length) return null;
  const list = [];
  for (let k = 0; k < count; k++) {
    const c = { uo: Number(plain.readBigInt64LE(q)), us: plain.readInt32LE(q + 8), co: Number(plain.readBigInt64LE(q + 12)), cs: plain.readInt32LE(q + 20) };
    if (c.uo < 0 || c.us <= 0 || c.co < 0 || c.cs <= 0 || c.co + c.cs > fileSize) return null;
    list.push(c);
    q += 24;
  }
  return list;
}

function namesOf(d, h) {
  let o = h.nameOffset;
  const out = [];
  for (let k = 0; k < h.nameCount; k++) {
    const len = d.readInt32LE(o);
    o += 4;
    out.push(len >= 0 ? d.toString("latin1", o, o + Math.max(0, len - 1)) : d.toString("utf16le", o, o - len * 2 - 2));
    o += (len >= 0 ? len : -len * 2) + 8;
  }
  return out;
}

function exportsOf(d, h, names) {
  let o = h.exportOffset;
  const out = [];
  for (let k = 0; k < h.exportCount; k++) {
    out.push({ name: names[d.readInt32LE(o + 12)] || "", size: d.readInt32LE(o + 32), off: Number(d.readBigInt64LE(o + 36)) });
    o += 48;
    const nets = d.readInt32LE(o);
    o += 4 + nets * 4 + 20;
  }
  return out;
}

/** a 5:6:5 colour as [b, g, r] */
const c565 = (v) => [((v & 31) * 527 + 23) >> 6, (((v >> 5) & 63) * 259 + 33) >> 6, (((v >> 11) & 31) * 527 + 23) >> 6];

/**
 * A block-compressed picture (DXT1 / BC1, DXT5 / BC3) as 32-bit pixels (B, G, R, A): half of Rocket League's item
 * pictures are kept this way. 4 x 4 pixels per block: two colours and a 2-bit choice per pixel; DXT5 has eight
 * more bytes of alpha in front.
 */
function unblock(src, w, h, dxt5) {
  const out = Buffer.alloc(w * h * 4);
  const dxt3 = dxt5 === "dxt3"; // sixteen 4-bit alphas in front instead of DXT5's two and a choice
  const step = dxt5 ? 16 : 8;
  let p = 0;
  for (let by = 0; by < h; by += 4)
    for (let bx = 0; bx < w; bx += 4, p += step) {
      const alpha = new Array(16).fill(255);
      if (dxt3) for (let k = 0; k < 16; k++) alpha[k] = ((src[p + (k >> 1)] >> ((k & 1) * 4)) & 15) * 17;
      else if (dxt5) {
        const a0 = src[p];
        const a1 = src[p + 1];
        const table = [a0, a1];
        for (let k = 1; k < (a0 > a1 ? 7 : 5); k++) table.push(Math.round(a0 > a1 ? ((7 - k) * a0 + k * a1) / 7 : ((5 - k) * a0 + k * a1) / 5));
        if (a0 <= a1) table.push(0, 255);
        let bits = 0n;
        for (let k = 0; k < 6; k++) bits |= BigInt(src[p + 2 + k]) << BigInt(8 * k);
        for (let k = 0; k < 16; k++) alpha[k] = table[Number((bits >> BigInt(3 * k)) & 7n)];
      }
      const q = p + (dxt5 ? 8 : 0);
      const v0 = src.readUInt16LE(q);
      const v1 = src.readUInt16LE(q + 2);
      const a = c565(v0);
      const b = c565(v1);
      const four = dxt5 || v0 > v1;
      const cols = [a, b, four ? a.map((x, i) => Math.round((2 * x + b[i]) / 3)) : a.map((x, i) => (x + b[i]) >> 1), four ? a.map((x, i) => Math.round((x + 2 * b[i]) / 3)) : [0, 0, 0]];
      const choice = src.readUInt32LE(q + 4);
      for (let k = 0; k < 16; k++) {
        const x = bx + (k & 3);
        const y = by + (k >> 2);
        if (x >= w || y >= h) continue;
        const pick = (choice >>> (2 * k)) & 3;
        const o = (y * w + x) * 4;
        out[o] = cols[pick][0];
        out[o + 1] = cols[pick][1];
        out[o + 2] = cols[pick][2];
        out[o + 3] = !four && pick === 3 ? 0 : alpha[k];
      }
    }
  return out;
}

/**
 * The pictures in one export as 32-bit pixels (B, G, R, A), the biggest first: a size, the pixels, then width and
 * height. Plain pixels (four bytes each) or blocks (`dxt5`: the package names that format, else DXT1).
 */
function picturesIn(d, e, dxt5) {
  const out = [];
  const end = Math.min(d.length, e.off + e.size);
  for (let p = e.off; p + 24 < end; p++) {
    const n = d.readInt32LE(p + 4);
    if (n < 512 || n !== d.readInt32LE(p + 8)) continue;
    for (const hd of [12, 16, 20]) {
      if (p + hd + n + 8 > end) continue;
      const w = d.readInt32LE(p + hd + n);
      const hh = d.readInt32LE(p + hd + n + 4);
      if (!(w > 0 && hh > 0 && w <= 2048 && hh <= 2048)) continue;
      const px = d.subarray(p + hd, p + hd + n);
      const blocks = Math.ceil(w / 4) * Math.ceil(hh / 4);
      if (w * hh * 4 === n && n >= 1024) out.push({ w, h: hh, px });
      else if (w >= 32 && hh >= 32 && blocks * (dxt5 ? 16 : 8) === n) out.push({ w, h: hh, px: unblock(px, w, hh, dxt5) });
      else continue;
      p += hd + n;
      break;
    }
  }
  return out.sort((a, b) => b.w * b.h - a.w * a.h);
}

/**
 * The item picture of a package: RGBA pixels, scaled down to `size`. The export named …Thumbnail wins (wheels
 * also carry an empty "PaintedThumbnail" and colour masks).
 * @returns {{ w: number, h: number, rgba: Buffer } | null}
 */
function readPicture(file, key, size = 128) {
  const { h, data } = readPackage(file, key);
  const names = namesOf(data, h);
  const exps = exportsOf(data, h, names).filter((e) => e.size > 1024);
  const dxt5 = names.includes("PF_DXT5");
  const rank = (e) => (/mask|background|painted/i.test(e.name) ? 2 : /thumbnail$/i.test(e.name) ? 0 : 1);
  exps.sort((a, b) => rank(a) - rank(b));
  for (const e of exps) {
    for (const pic of picturesIn(data, e, dxt5)) {
      let seen = 0;
      for (let i = 3; i < pic.px.length; i += 4 * 7) if (pic.px[i] > 8) seen++;
      if (seen < 20) continue; // empty
      return scale(pic, size);
    }
  }
  return null;
}

/** box-filter scale of a BGRA picture to RGBA, `size` on its longer side */
function scale(pic, size) {
  const f = Math.max(1, Math.ceil(Math.max(pic.w, pic.h) / size));
  const w = Math.max(1, Math.floor(pic.w / f));
  const hh = Math.max(1, Math.floor(pic.h / f));
  const rgba = Buffer.alloc(w * hh * 4);
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let bl = 0;
      let a = 0;
      for (let yy = 0; yy < f; yy++)
        for (let xx = 0; xx < f; xx++) {
          const i = ((y * f + yy) * pic.w + (x * f + xx)) * 4;
          const al = pic.px[i + 3];
          bl += pic.px[i] * al;
          g += pic.px[i + 1] * al;
          r += pic.px[i + 2] * al;
          a += al;
        }
      const o = (y * w + x) * 4;
      if (a) {
        rgba[o] = Math.round(r / a);
        rgba[o + 1] = Math.round(g / a);
        rgba[o + 2] = Math.round(bl / a);
      }
      rgba[o + 3] = Math.round(a / (f * f));
    }
  return { w, h: hh, rgba };
}

/**
 * A picture Rocket League read itself (our BakkesMod plugin, pictures_game.cpp, for the packages nobody else can
 * open): "RLT1", width, height, kind (0 BGRA, 1 DXT1, 2 RGBA, 3 DXT3, 5 DXT5), then the pixels as the graphics
 * card had them.
 * @returns {{ w: number, h: number, px: Buffer } | null}  32-bit pixels (B, G, R, A)
 */
function readRaw(buf) {
  if (!buf || buf.length < 16 + 16 || buf.toString("latin1", 0, 4) !== "RLT1") return null;
  const w = buf.readUInt32LE(4);
  const h = buf.readUInt32LE(8);
  const kind = buf.readUInt32LE(12);
  if (!(w >= 4 && h >= 4 && w <= 2048 && h <= 2048)) return null;
  const data = buf.subarray(16);
  const blocks = Math.ceil(w / 4) * Math.ceil(h / 4);
  if (kind === 0 || kind === 2) {
    if (data.length < w * h * 4) return null;
    const px = Buffer.from(data.subarray(0, w * h * 4));
    if (kind === 2) for (let i = 0; i < px.length; i += 4) [px[i], px[i + 2]] = [px[i + 2], px[i]];
    return { w, h, px };
  }
  if (kind === 1 || kind === 3 || kind === 5) {
    if (data.length < blocks * (kind === 1 ? 8 : 16)) return null;
    return { w, h, px: unblock(data, w, h, kind === 5 ? true : kind === 3 ? "dxt3" : false) };
  }
  return null;
}

/**
 * A raw picture from the game as PNG files (the folder the in-game editor reads, the hub's own cache): scaled like
 * the pictures read from packages. Returns "made" or "none" (nothing to see in it).
 */
function writeRawPicture(rawFile, outFiles, size = 128) {
  const pic = readRaw(fs.readFileSync(rawFile));
  if (!pic) return "none";
  let seen = 0;
  for (let i = 3; i < pic.px.length; i += 4 * 7) if (pic.px[i] > 8) seen++;
  if (seen < 20) return "none";
  const small = scale(pic, size);
  const data = png(small.w, small.h, small.rgba);
  for (const out of outFiles) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const tmp = out + ".tmp";
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, out);
  }
  return "made";
}

// ------------------------------------------------------------------ PNG

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function png(w, hh, rgba) {
  const chunk = (type, body) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), body]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, c]);
  };
  const ih = Buffer.alloc(13);
  ih.writeUInt32BE(w, 0);
  ih.writeUInt32BE(hh, 4);
  ih[8] = 8;
  ih[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * hh);
  for (let y = 0; y < hh; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/**
 * The reader with its caches: pictures are made once and kept as PNG files (cacheDir), and what has no
 * picture is remembered for the session.
 * @param {{ cookedDir: string, key: Buffer, cacheDir?: string|null, gameDir?: () => string|null, decals?: any[], log?: any,
 *           exact?: (list: string, item: any[]) => string|null }} opts
 *   exact: the item's own picture package from the game's item list (bm-items.js), tried before any guess
 *   gameDir: the folder of the pictures the editor in Rocket League shows (bm-link.js thumbs): every picture the game
 *     read itself lies there, also when this hub's own cache is new or was made before (a new install, an update)
 */
function create(opts) {
  let idx = null;
  const none = new Set();
  const mem = new Map();
  const index = () => {
    if (idx) return idx;
    idx = indexFiles(fs.readdirSync(opts.cookedDir));
    idx.codes = learnCodes(idx, opts.decals || []);
    return idx;
  };
  /** the picture as the editor in Rocket League has it, or null */
  function fromGame(named, file) {
    const dir = opts.gameDir ? opts.gameDir() : null;
    if (!dir) return null;
    const names = [named && String(named).trim().replace(/\.upk$/i, ""), file && file.replace(/_SF\.upk$/i, "")];
    for (const n of names) {
      if (!n || !/^[A-Za-z0-9_\-]+$/.test(n)) continue;
      try {
        return fs.readFileSync(path.join(dir, n + ".png"));
      } catch (e) {
        /* not there */
      }
    }
    return null;
  }
  /** a data: URL of the item's picture, or null */
  function picture(list, item) {
    if (!item) return null;
    const id = `${list}-${item[0]}`;
    if (mem.has(id)) return mem.get(id);
    if (none.has(id)) return null;
    const named = opts.exact ? opts.exact(list, item) : null;
    const file = (named && exactFile(index(), named)) || fileFor(index(), list, item);
    // without a file of its own the picture may still be there: Rocket League read it itself (writeRawPicture)
    const kept = file ? file.replace(SUFFIX, "") + ".png" : named ? cacheName(index(), named) : null;
    const cached = opts.cacheDir && kept ? path.join(opts.cacheDir, kept) : null;
    let buf = null;
    try {
      if (cached && fs.existsSync(cached)) buf = fs.readFileSync(cached);
    } catch (e) {
      buf = null;
    }
    if (!buf) buf = fromGame(named, file);
    if (!buf && !file) {
      none.add(id);
      return null;
    }
    if (!buf) {
      let pic = null;
      try {
        pic = readPicture(path.join(opts.cookedDir, file), opts.key, 128);
      } catch (e) {
        if (opts.log) opts.log.info(`no picture for ${list} "${item[1]}" (${file}): ${(e && e.message) || e}`);
      }
      if (!pic) {
        none.add(id);
        return null;
      }
      buf = png(pic.w, pic.h, pic.rgba);
      if (cached)
        try {
          fs.mkdirSync(opts.cacheDir, { recursive: true });
          fs.writeFileSync(cached, buf);
        } catch (e) {
          /* the cache is a nicety */
        }
    }
    const url = "data:image/png;base64," + buf.toString("base64");
    if (mem.size > 600) mem.delete(mem.keys().next().value);
    mem.set(id, url);
    return url;
  }
  /** whether an item has a picture file at all (no reading) */
  const has = (list, item) => !!((opts.exact && exactFile(index(), opts.exact(list, item))) || fileFor(index(), list, item));
  /** forget what had no picture (the game's item list arrived: exact names now) */
  const reset = () => {
    none.clear();
    mem.clear();
  };
  return { picture, has, index, reset };
}

/**
 * One picture package as a PNG file for the in-game editor (thumbs-worker.js): read, scale, write next to the
 * target and rename. Returns "made", "kept" (the PNG is newer than the package) or "none" (no picture in it).
 */
function writePictureFile(cookedDir, key, pkg, outFile, size = 128) {
  // the package as BakkesMod names it, or the cooked file with its "_SF" suffix (see exactFile)
  const base = String(pkg).replace(/\.upk$/i, "");
  const src = [base, base + "_SF"].map((n) => path.join(cookedDir, n + ".upk")).find((f) => fs.existsSync(f));
  if (!src) return "none";
  const srcTime = fs.statSync(src).mtimeMs;
  try {
    if (fs.statSync(outFile).mtimeMs >= srcTime) return "kept";
  } catch (e) {
    /* not made yet */
  }
  const pic = readPicture(src, key, size);
  if (!pic) return "none";
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = outFile + ".tmp";
  fs.writeFileSync(tmp, png(pic.w, pic.h, pic.rgba));
  fs.renameSync(tmp, outFile);
  return "made";
}

module.exports = { create, unblock, indexFiles, exactFile, learnCodes, fileFor, spellings, decalKeys, nameParts, readPicture, readRaw, writeRawPicture, cacheName, png, writePictureFile, PREFIX, SUFFIX };
