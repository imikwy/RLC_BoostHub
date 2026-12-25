"use strict";

/**
 * The crests and photos of the time. They belong to the clubs, photographers and players, so BoostHub does not ship
 * them: whoever has the "RLCS Historical Career" ZIP (or its unpacked folder) brings them in with one press. The files
 * go into the game's own art folder under the ids the records use, so everything that shows a crest or a face of a
 * career shows them.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zip = require("./zip");

const NAME = /^[a-f0-9]{20}\.png$/;
const ZIP_NAME = /rlcs.*histor.*\.zip$|histor.*career.*\.zip$/i;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** the ids of every picture the records use */
function idsOf(data) {
  const ids = new Set();
  const add = (x) => x && ids.add(x);
  const art = data.artwork || {};
  const none = new Set([...(art.placeholders || []), art.fallbackTeam && art.fallbackTeam.id]);
  for (const table of [...Object.values(art.teams || {}), ...Object.values(art.players || {})]) for (const r of Object.values(table)) add(r && r.id);
  for (const t of Object.values(art.datedTeams || {})) for (const v of t.versions || []) add(v.id);
  for (const r of Object.values(data.rosters)) {
    for (const t of [...(r.teams || []), ...(r.eventRosters || [])]) {
      add(t.logo);
      for (const p of [...(t.starters || []), ...(t.substitutes || [])]) add(p.photo);
    }
    for (const p of [...(r.freeAgents || []), ...(r.market || [])]) add(p.photo);
  }
  for (const e of data.identityChanges || []) add(e.logo);
  for (const id of none) ids.delete(id);
  return ids;
}

/** which of them are in the art folder */
function present(dir, ids) {
  let list = [];
  try {
    list = fs.readdirSync(dir);
  } catch (e) {
    return [];
  }
  return list.filter((f) => NAME.test(f) && ids.has(f.slice(0, -4))).map((f) => f.slice(0, -4));
}

/** the newest ZIP (or unpacked folder) in Downloads or on the desktop, or null */
function find(places = [path.join(os.homedir(), "Downloads"), path.join(os.homedir(), "Desktop")]) {
  let best = null;
  for (const dir of places) {
    let list = [];
    try {
      list = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      continue;
    }
    for (const ent of list) {
      const file = path.join(dir, ent.name);
      const folder = ent.isDirectory() && /histor/i.test(ent.name) && fs.existsSync(path.join(file, "Artwork"));
      if (!folder && !(ent.isFile() && ZIP_NAME.test(ent.name))) continue;
      const at = fs.statSync(file).mtimeMs;
      if (!best || at > best.at) best = { file, at, folder };
    }
  }
  return best;
}

/**
 * Bring the pictures in. Only PNG files with an id the records know are taken; everything else in there is ignored.
 * @param {string} from the ZIP or the unpacked folder @param {string} dir the game's art folder
 * @returns {Promise<{ added: number, known: number }>}
 */
async function bringIn(from, dir, ids, onStep = () => {}) {
  await fs.promises.mkdir(dir, { recursive: true });
  const have = new Set(present(dir, ids));
  const folder = fs.statSync(from).isDirectory();
  let list;
  if (folder) {
    const at = fs.existsSync(path.join(from, "Artwork")) ? path.join(from, "Artwork") : from;
    list = fs.readdirSync(at).filter((f) => NAME.test(f)).map((f) => ({ id: f.slice(0, -4), file: path.join(at, f) }));
  } else list = zip.entries(from).filter((e) => /(^|\/)Artwork\/[^/]+$/.test(e.name) && NAME.test(e.name.split("/").pop())).map((e) => ({ id: e.name.split("/").pop().slice(0, -4), entry: e }));
  const known = list.filter((x) => ids.has(x.id));
  if (!known.length) throw new Error("no pictures");
  const todo = known.filter((x) => !have.has(x.id));
  const fh = folder ? null : await fs.promises.open(from, "r");
  let added = 0;
  try {
    for (let i = 0; i < todo.length; i++) {
      const x = todo[i];
      const buf = x.file ? await fs.promises.readFile(x.file) : await zip.read(fh, x.entry);
      if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG)) continue;
      const to = path.join(dir, `${x.id}.png`);
      await fs.promises.writeFile(`${to}.tmp`, buf);
      await fs.promises.rename(`${to}.tmp`, to);
      added++;
      if (i % 50 === 0) onStep(i, todo.length);
    }
  } finally {
    if (fh) await fh.close();
  }
  return { added, known: known.length };
}

module.exports = { idsOf, present, find, bringIn };
