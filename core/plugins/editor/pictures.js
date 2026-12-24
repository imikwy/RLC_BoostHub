"use strict";

/**
 * Pictures of this PC for a club's logo, for the menu inside Rocket League: Windows' own file window would open behind
 * the game and needs a mouse. The newest ones of a few folders (not the folders in them), small, and one of them whole
 * when it is picked. The window only names a number of the last list, never a path. Nothing leaves the PC.
 */
const fs = require("fs");
const path = require("path");

const KIND = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
const MAX = 36;
const MAX_BYTES = 20 * 1024 * 1024;
/** a picture this small is its own preview when Windows makes none */
const PLAIN = 400 * 1024;
const THUMB = 160;

/** the newest pictures (or files of these kinds) of the folders: [{ file, name, at, size }] @param {string[]} dirs @param {number} [max] @param {string[]} [exts] */
async function newest(dirs, max = MAX, exts = Object.keys(KIND)) {
  /** @type {{ file: string, name: string, at: number, size: number }[]} */
  const out = [];
  for (const dir of new Set(dirs.filter(Boolean))) {
    let names = [];
    try {
      names = await fs.promises.readdir(dir);
    } catch (e) {
      continue; // no such folder here
    }
    const files = names.filter((n) => exts.includes(path.extname(n).toLowerCase()));
    await Promise.all(
      files.map(async (n) => {
        const file = path.join(dir, n);
        const s = await fs.promises.stat(file).catch(() => null);
        if (s && s.isFile() && s.size > 0 && s.size <= MAX_BYTES) out.push({ file, name: n, at: s.mtimeMs, size: s.size });
      })
    );
  }
  return out.sort((a, b) => b.at - a.at).slice(0, max);
}

const dataUrl = async (/** @type {string} */ file, /** @type {string} */ mime = KIND[/** @type {keyof typeof KIND} */ (path.extname(file).toLowerCase())]) => `data:${mime};base64,${(await fs.promises.readFile(file)).toString("base64")}`;

/** a small preview, or null @param {{ file: string, size: number }} p @param {any} nativeImage */
async function thumbOf(p, nativeImage) {
  try {
    const img = nativeImage && (await nativeImage.createThumbnailFromPath(p.file, { width: THUMB, height: THUMB }));
    if (img && !img.isEmpty()) return img.toDataURL();
  } catch (e) {
    /* no preview from Windows */
  }
  return p.size <= PLAIN && KIND[/** @type {keyof typeof KIND} */ (path.extname(p.file).toLowerCase())] ? dataUrl(p.file).catch(() => null) : null;
}

/** @param {{ dirs: () => string[], nativeImage?: any }} deps */
function create({ dirs, nativeImage }) {
  /** @type {{ file: string, name: string, at: number, size: number }[]} */
  let last = [];
  return {
    async list() {
      last = await newest(dirs());
      return { ok: true, pictures: await Promise.all(last.map(async (p, i) => ({ id: i, name: p.name, folder: path.basename(path.dirname(p.file)), thumb: await thumbOf(p, nativeImage) }))) };
    },
    async read(/** @type {any} */ id) {
      const p = last[Number(id)];
      const url = p ? await dataUrl(p.file).catch(() => null) : null;
      return url ? { ok: true, url } : { ok: false, error: "picture" };
    },
  };
}

module.exports = { create, newest, thumbOf, dataUrl };
