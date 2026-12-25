"use strict";

/** Reads single files out of a ZIP without unpacking the rest (stored and deflated entries, no ZIP64, no passwords). */

const fs = require("node:fs");
const zlib = require("node:zlib");

/** the entries of a ZIP: { name, at, packed, size, method } */
function entries(file) {
  const fd = fs.openSync(file, "r");
  try {
    const total = fs.fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(total, 65557));
    fs.readSync(fd, tail, 0, tail.length, total - tail.length);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--)
      if (tail.readUInt32LE(i) === 0x06054b50) {
        end = i;
        break;
      }
    if (end < 0) throw new Error("not a ZIP file");
    const count = tail.readUInt16LE(end + 10);
    const size = tail.readUInt32LE(end + 12);
    const at = tail.readUInt32LE(end + 16);
    if (at + size > total) throw new Error("this ZIP file is damaged");
    const dir = Buffer.alloc(size);
    fs.readSync(fd, dir, 0, size, at);
    const out = [];
    let p = 0;
    for (let i = 0; i < count && p + 46 <= size; i++) {
      if (dir.readUInt32LE(p) !== 0x02014b50) throw new Error("this ZIP file is damaged");
      const n = dir.readUInt16LE(p + 28);
      out.push({ name: dir.toString("utf8", p + 46, p + 46 + n), method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), at: dir.readUInt32LE(p + 42) });
      p += 46 + n + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
    }
    return out;
  } finally {
    fs.closeSync(fd);
  }
}

/** one entry's content @param {fs.promises.FileHandle} fh */
async function read(fh, e, limit = 8 * 1024 * 1024) {
  if (e.size > limit || e.packed > limit) throw new Error(`${e.name} is too big`);
  const head = Buffer.alloc(30);
  await fh.read(head, 0, 30, e.at);
  if (head.readUInt32LE(0) !== 0x04034b50) throw new Error("this ZIP file is damaged");
  const data = Buffer.alloc(e.packed);
  await fh.read(data, 0, e.packed, e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28));
  if (e.method === 0) return data;
  if (e.method !== 8) throw new Error("unknown compression");
  return zlib.inflateRawSync(data, { maxOutputLength: limit });
}

module.exports = { entries, read };
