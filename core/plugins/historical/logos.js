"use strict";

/**
 * The user's own club logos: PNG or JPEG files in the plugin's folder (data\rlc-core\plugins\historical\logos), named
 * after the club. BoostHub ships none of them.
 *
 *   logos\NRG Esports.png             this club in every season
 *   logos\Season 5\NRG Esports.png    this club in Season 5 (comes before the one above)
 *
 * Only letters and digits of a name count ("FlipSid3 Tactics.png" = "flipsid3tactics.png"). A picture is made small
 * and kept where the game keeps the logos of its own world editor, so every screen and the scoreboard show it.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const KIND = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };
const MAX_BYTES = 20 * 1024 * 1024;
const SIDE = 256;
/** the most a picture may have for the game (characters of a data URL, the limit of its world editor) */
const MAX_URL = 716800;

const fold = (s) =>
  String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** a folder name Windows allows ("2021/22" -> "2021-22") */
const folderName = (label) => String(label).replace(/[\\/:*?"<>|]/g, "-");

/**
 * @param {{ dir: () => string, eras: () => { key: string, label: string, clubs: { name: string }[] }[], store: () => any, nativeImage?: any, log?: any }} deps
 *   store: the game's picture store (worlds()); nativeImage: Electron's, makes a picture small and a JPEG a PNG
 */
function create(deps) {
  /** season key ("" = every season) -> Map(folded club name -> file) */
  let found = new Map();
  /** "file|time|size" -> logo ("custom:<key>") or null when it is no picture */
  const made = new Map();

  /** read the folder again: cheap, done when a page or a career needs the logos */
  function scan() {
    found = new Map();
    const root = deps.dir();
    const read = (dir, key) => {
      let list = [];
      try {
        list = fs.readdirSync(dir, { withFileTypes: true });
      } catch (e) {
        return []; // (no folder yet)
      }
      const at = found.get(key) || new Map();
      for (const f of list) {
        const ext = path.extname(f.name).toLowerCase();
        const name = fold(path.basename(f.name, path.extname(f.name)));
        if (f.isFile() && KIND[ext] && name && !at.has(name)) at.set(name, path.join(dir, f.name));
      }
      if (at.size) found.set(key, at);
      return list.filter((f) => f.isDirectory());
    };
    const dirs = read(root, "");
    if (!dirs.length) return;
    const eras = new Map(deps.eras().flatMap((e) => [[fold(e.key), e.key], [fold(e.label), e.key]]));
    for (const d of dirs) if (eras.has(fold(d.name))) read(path.join(root, d.name), eras.get(fold(d.name)));
  }

  function dataUrl(file) {
    const raw = fs.readFileSync(file);
    const img = deps.nativeImage ? deps.nativeImage.createFromBuffer(raw) : null;
    if (!img) return path.extname(file).toLowerCase() === ".png" ? `data:image/png;base64,${raw.toString("base64")}` : null;
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const small = Math.max(width, height) > SIDE ? img.resize({ ...(width >= height ? { width: SIDE } : { height: SIDE }), quality: "best" }) : img;
    return small.toDataURL();
  }

  function keep(file) {
    let id = file;
    try {
      const s = fs.statSync(file);
      id = `${file}|${s.mtimeMs}|${s.size}`;
      if (made.has(id)) return made.get(id);
      const url = s.size <= MAX_BYTES ? dataUrl(file) : null;
      const store = deps.store();
      if (!store || typeof store.materialize !== "function") return null; // (asked again: the game may not be ready yet)
      if (!url || url.length > MAX_URL) throw new Error("not a picture that works (PNG or JPEG)");
      const key = crypto.createHash("sha1").update(url).digest("hex").slice(0, 20);
      store.materialize({ [key]: url });
      made.set(id, "custom:" + key);
    } catch (e) {
      made.set(id, null);
      if (deps.log) deps.log.warn(`logo ${path.basename(file)}: ${e.message}`);
    }
    return made.get(id);
  }

  /** the user's logo for a club in a season ("custom:<key>"), or null */
  function of(name, era) {
    const n = fold(name);
    if (!n) return null;
    for (const key of [era, ""]) {
      const file = key != null && found.has(key) ? found.get(key).get(n) : null;
      const logo = file ? keep(file) : null;
      if (logo) return logo;
    }
    return null;
  }

  /** the folder with one folder per season and a list of every club's name, made when it is opened */
  function prepare() {
    const root = deps.dir();
    const eras = deps.eras();
    for (const e of eras) fs.mkdirSync(path.join(root, folderName(e.label)), { recursive: true });
    const names = (e) => [...new Set(e.clubs.map((c) => c.name))].sort((a, b) => a.localeCompare(b));
    const text = [
      "Your own club logos for RLCS History and for past seasons in Kick Off",
      "",
      "PNG or JPEG, square works best, 256 x 256 is enough. Name the file after the club:",
      "",
      "  NRG Esports.png                in this folder: the logo in every season",
      "  Season 5\\NRG Esports.png       in a season's folder: the logo in that season only",
      "",
      "Capitals, spaces and signs do not matter. A new or changed file shows the next time you open",
      "Kick Off or load the career. Delete a file and the club gets its old logo back.",
      "Share your logos by sending this folder. BoostHub comes with none of them.",
      "",
      ...eras.flatMap((e) => ["", `== ${e.label} ==`, ...names(e)]),
      "",
    ];
    fs.writeFileSync(path.join(root, "Club names.txt"), "\uFEFF" + text.join("\r\n"));
    return root;
  }

  return { scan, of, prepare };
}

module.exports = { create, fold, folderName };
