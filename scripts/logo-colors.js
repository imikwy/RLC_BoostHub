"use strict";

/**
 * The two club colours of a logo (scripts/liquipedia-pack.js): only the colours are kept, as #rrggbb, never the
 * picture. A small PNG reader (8 bit, not interlaced: what MediaWiki's thumbnails are) and a count of its colours.
 */

const zlib = require("zlib");

/** a PNG as { width, height, data: RGBA }, or null when it is another kind of file */
function readPng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let pos = 8;
  let head = null;
  let palette = null;
  let trns = null;
  const parts = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("latin1", pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") head = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
    else if (type === "PLTE") palette = body;
    else if (type === "tRNS") trns = body;
    else if (type === "IDAT") parts.push(body);
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  if (!head || head.interlace || !parts.length || head.width * head.height > 4e6) return null;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head.color];
  if (!channels || (head.depth !== 8 && !(head.depth < 8 && (head.color === 3 || head.color === 0)))) return null;
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const bits = channels * head.depth;
  const stride = Math.ceil((head.width * bits) / 8);
  const bpp = Math.max(1, bits >> 3);
  if (raw.length < (stride + 1) * head.height) return null;
  const lines = Buffer.alloc(stride * head.height);
  for (let y = 0; y < head.height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? lines[y * stride + x - bpp] : 0;
      const b = y ? lines[(y - 1) * stride + x] : 0;
      const c = y && x >= bpp ? lines[(y - 1) * stride + x - bpp] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      lines[y * stride + x] = (v + add) & 255;
    }
  }
  const data = Buffer.alloc(head.width * head.height * 4);
  const max = (1 << head.depth) - 1;
  for (let y = 0; y < head.height; y++) {
    for (let x = 0; x < head.width; x++) {
      const o = (y * head.width + x) * 4;
      const at = (n) => lines[y * stride + x * channels + n];
      let v = at(0);
      if (head.depth < 8) v = (lines[y * stride + ((x * head.depth) >> 3)] >> (8 - head.depth - ((x * head.depth) & 7))) & max;
      if (head.color === 3) {
        if (!palette || v * 3 + 2 >= palette.length) return null;
        data[o] = palette[v * 3], (data[o + 1] = palette[v * 3 + 1]), (data[o + 2] = palette[v * 3 + 2]), (data[o + 3] = trns && v < trns.length ? trns[v] : 255);
      } else if (head.color === 0 || head.color === 4) {
        const g = head.depth < 8 ? Math.round((v * 255) / max) : v;
        data[o] = data[o + 1] = data[o + 2] = g;
        data[o + 3] = head.color === 4 ? at(1) : 255;
      } else {
        data[o] = at(0), (data[o + 1] = at(1)), (data[o + 2] = at(2)), (data[o + 3] = head.color === 6 ? at(3) : 255);
      }
    }
  }
  return { width: head.width, height: head.height, data };
}

const hex = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const far = (a, b) => Math.sqrt(2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2);
const chroma = (c) => Math.max(...c) - Math.min(...c);
const DARK = "#15171c";
const WHITE = "#f8fafc";

/**
 * [main, second] of a picture, or null. The main colour is the one the logo has most of, a real colour before black,
 * white and grey; the second one is clearly different from it, else dark or white, whichever stands out.
 */
function logoColors(img) {
  if (!img) return null;
  const { width: w, height: h, data } = img;
  // a picture without transparency has a background: the colour of its corners does not count
  const px = (x, y) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
  const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
  const solid = corners.every((c) => c[3] > 200 && far(c, corners[0]) < 30) ? corners[0] : null;
  const bins = new Map();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const c = [data[i], data[i + 1], data[i + 2]];
    if (solid && far(c, solid) < 40) continue;
    const k = (c[0] >> 5 << 6) | (c[1] >> 5 << 3) | (c[2] >> 5);
    const b = bins.get(k) || { n: 0, s: [0, 0, 0] };
    b.n++;
    for (let j = 0; j < 3; j++) b.s[j] += c[j];
    bins.set(k, b);
    total++;
  }
  if (total < 60) return null;
  // neighbouring bins are one colour
  const groups = [];
  for (const b of [...bins.values()].sort((x, y) => y.n - x.n)) {
    const c = b.s.map((v) => v / b.n);
    const g = groups.find((x) => far(x.c, c) < 90);
    if (g) g.n += b.n;
    else groups.push({ c, n: b.n });
  }
  const list = groups.filter((g) => g.n / total >= 0.04);
  if (!list.length) return null;
  const real = list.filter((g) => chroma(g.c) > 60 && g.n / total >= 0.08);
  const main = (real[0] || list[0]).c;
  const second = list.find((g) => far(g.c, main) > 170);
  const lum = 0.299 * main[0] + 0.587 * main[1] + 0.114 * main[2];
  return [hex(main), second ? hex(second.c) : lum > 110 ? DARK : WHITE];
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** { width, height, data: RGBA } as a PNG file */
function writePng(img) {
  const chunk = (type, body) => {
    const b = Buffer.alloc(12 + body.length);
    b.writeUInt32BE(body.length, 0);
    b.write(type, 4, "latin1");
    body.copy(b, 8);
    b.writeUInt32BE(crc(b.subarray(4, 8 + body.length)), 8 + body.length);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(img.width, 0);
  head.writeUInt32BE(img.height, 4);
  head[8] = 8;
  head[9] = 6;
  const stride = img.width * 4;
  const raw = Buffer.alloc((stride + 1) * img.height);
  for (let y = 0; y < img.height; y++) img.data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/**
 * A logo for a dark menu: one that is mostly black on nothing gets its black and greys turned to light ones (black ->
 * white), its colours stay. Any other picture comes back as it is. Only for logos whose licence allows changes.
 */
function forDark(buf) {
  const img = readPng(buf);
  if (!img) return buf;
  const { data } = img;
  let seen = 0;
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    seen++;
    if (Math.max(data[i], data[i + 1], data[i + 2]) < 70) dark++;
  }
  if (!seen || seen === data.length / 4 || dark / seen < 0.45) return buf;
  for (let i = 0; i < data.length; i += 4) {
    const c = [data[i], data[i + 1], data[i + 2]];
    if (chroma(c) >= 48) continue;
    for (let j = 0; j < 3; j++) data[i + j] = 255 - c[j];
  }
  return writePng(img);
}

/** a real colour (not black, white or a grey) */
const isColor = (h) => chroma([1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16))) > 60;

module.exports = { readPng, writePng, logoColors, isColor, forDark };
