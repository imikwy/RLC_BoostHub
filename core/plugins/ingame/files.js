// @ts-check
"use strict";

/**
 * Files, for the menu inside Rocket League. Windows' own file window opened behind the game, where nobody saw it:
 * "Upload a logo", "Import a world" or a profile picture did nothing at all. So the menu asks by itself: it shows the
 * newest files of the kind that is wanted from the folders where a downloaded file lies, and what is saved goes to
 * Downloads. The window only names a number of the last list, never a path. Nothing leaves the PC.
 */
const fs = require("fs");
const path = require("path");
const { newest, thumbOf, dataUrl } = require("../editor/pictures");

const PICTURE = [".png", ".jpg", ".jpeg", ".webp"];
const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".avif": "image/avif" };
const MAX = 60;

/** [{ extensions: ["png", "jpg"] }] of a dialog -> [".png", ".jpg"]; [] = any file @param {any} filters @returns {string[]} */
const extsOf = (filters) => [...new Set((Array.isArray(filters) ? filters : []).flatMap((f) => (f && Array.isArray(f.extensions) ? f.extensions : [])).map((e) => "." + String(e).toLowerCase().replace(/^\./, "")))].filter((e) => e !== ".*");

/** a name that is free in this folder: "world.rlworld", "world (2).rlworld" @param {string} dir @param {string} name */
function freeName(dir, name) {
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  let file = path.join(dir, name);
  for (let i = 2; fs.existsSync(file) && i < 1000; i++) file = path.join(dir, `${stem} (${i})${ext}`);
  return file;
}

/**
 * @param {{ dialog: any, nativeImage?: any, dirs: () => string[], downloads: () => string, ask: (q: any) => void, saved: (name: string) => void, log: any }} deps
 *   ask: shows the list in the menu; the answer comes back through answer()
 */
function create({ dialog, nativeImage, dirs, downloads, ask, saved, log }) {
  /** @type {{ file: string, name: string, at: number, size: number }[]} */ let last = [];
  /** @type {null | ((v: any) => void)} */ let open = null;
  let round = 0;

  async function list(/** @type {string[]} */ exts) {
    last = await newest(dirs(), MAX, exts.length ? exts : PICTURE);
    const pictures = last.length > 0 && last.every((f) => MIME[/** @type {keyof typeof MIME} */ (path.extname(f.name).toLowerCase())]);
    return { pictures, files: await Promise.all(last.map(async (f, i) => ({ id: i, name: f.name, folder: path.basename(path.dirname(f.file)), at: f.at, size: f.size, thumb: pictures ? await thumbOf(f, nativeImage) : null }))) };
  }
  const pathOf = (/** @type {any} */ id) => (last[Number(id)] ? last[Number(id)].file : null);

  /** the menu's answer: a number of the list, "windows" (Windows' own window after all) or null */
  function answer(/** @type {any} */ v) {
    const o = open;
    open = null;
    if (o) o(v);
    return !!o;
  }

  const real = { open: dialog.showOpenDialog, save: dialog.showSaveDialog };
  const split = (/** @type {any[]} */ a) => (a.length > 1 ? a[1] : a[0]) || {};
  dialog.showOpenDialog = async (/** @type {any[]} */ ...args) => {
    const opts = split(args);
    const exts = extsOf(opts.filters);
    // without its owner (the hub is not on the screen) the window can be reached with Alt+Tab
    const windows = () => real.open.call(dialog, opts);
    if (exts.includes(".exe") || (opts.properties || []).includes("openDirectory")) return windows();
    const got = await list(exts);
    answer(null); // one question at a time
    const pick = await new Promise((resolve) => {
      open = resolve;
      ask({ id: ++round, title: String(opts.title || ""), exts, ...got });
    });
    if (pick === "windows") return windows();
    const file = pick == null ? null : pathOf(pick);
    log.info(file ? `a file was picked in the menu: ${path.basename(file)}` : "no file was picked in the menu");
    return file ? { canceled: false, filePaths: [file] } : { canceled: true, filePaths: [] };
  };
  dialog.showSaveDialog = async (/** @type {any[]} */ ...args) => {
    const name = path.basename(String(split(args).defaultPath || "BoostHub file")).replace(/[<>:"/\\|?*]/g, " ").trim() || "BoostHub file";
    const file = freeName(downloads(), name);
    log.info(`saved to Downloads: ${path.basename(file)}`);
    saved(path.basename(file));
    return { canceled: false, filePath: file };
  };

  return {
    list,
    answer,
    /** one file of the last list as a data URL, for a file field of a page */
    async read(/** @type {any} */ id) {
      const file = pathOf(id);
      if (!file) return { ok: false };
      const mime = MIME[/** @type {keyof typeof MIME} */ (path.extname(file).toLowerCase())] || "application/octet-stream";
      const url = await dataUrl(file, mime).catch(() => null);
      return url ? { ok: true, name: path.basename(file), mime, url } : { ok: false };
    },
    stop() {
      answer(null);
      dialog.showOpenDialog = real.open;
      dialog.showSaveDialog = real.save;
    },
  };
}

module.exports = { create, extsOf, freeName };
