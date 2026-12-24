// @ts-check
"use strict";

/**
 * Save backups (main process).
 *
 * The game writes a copy of a career into saves\backups\<save>\ every 30 minutes and keeps six. It only reads them by
 * itself, when a save cannot be opened any more; nothing in its menu shows them. This plugin lists them, adds its own
 * (one at every season start, and "Back up now") in data\rlc-core\plugins\save-backups\<save>\ and brings any of them
 * back.
 *
 * A backup always comes back as a NEW save, through the game's own makeSaveId and writeSave: no save is ever
 * overwritten, the open career goes on, and the player picks the restored one from the saved games.
 * The game's own backup files are only read.
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { promisify } = require("util");
const L = require("./logic");

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

module.exports = function activate(ctx) {
  const store = ctx.store.define({ version: 1, defaults: () => ({ season: null }) });
  const game = (name) => ctx.game.get("main", name);
  const fn = (name) => {
    const f = game(name);
    if (typeof f !== "function") throw new Error(`game function ${name} not found`);
    return f;
  };
  const savesDir = () => String(fn("savesDir")());
  const gameDir = (id) => path.join(savesDir(), "backups", id);
  const ownDir = (id) => path.join(ctx.filesDir, id);
  const list = (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch (e) {
      return []; // no folder yet
    }
  };
  const checkId = (id) => {
    if (!L.goodId(id)) throw new Error("unknown save");
    return id;
  };

  // ------------------------------------------------------------------ reading

  /** every backup file of a save, newest first: { key, file, kind, at } */
  function files(id) {
    const from = (dir, own) =>
      list(dir)
        .map((name) => ({ key: `${own ? "own" : "game"}/${name}`, file: path.join(dir, name), info: L.parseName(name) }))
        .filter((x) => x.info && (x.info.kind !== "game") === own)
        .map(({ key, file, info }) => ({ key, file, kind: info.kind, at: info.at }));
    return [...from(ownDir(id), true), ...from(gameDir(id), false)].sort((a, b) => b.at.localeCompare(a.at));
  }
  async function readBackup(file) {
    const raw = await fs.promises.readFile(file);
    return JSON.parse((file.endsWith(".gz") ? await gunzip(raw) : raw).toString("utf8"));
  }
  /** a backup's description, read once: these files never change. null: it cannot be read; undefined: it is gone */
  const known = new Map();
  async function describe(file) {
    if (known.has(file)) return known.get(file);
    let d = null;
    try {
      const save = await readBackup(file);
      if (L.isCareer(save)) d = { ...L.describe(save), size: (await fs.promises.stat(file)).size };
    } catch (e) {
      // sorted out (by the game or by us) since the folder was listed: not a broken one
      if (e && e.code === "ENOENT") return undefined;
      ctx.log.warn(`backup not readable: ${path.basename(file)}: ${(e && e.message) || e}`);
    }
    known.set(file, d);
    return d;
  }

  /** the careers that have a save or a backup; the open one first, then by their newest backup */
  async function careers() {
    const saves = new Set(list(savesDir()).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5)));
    const open = ctx.game.state() ? String(game("saveId") || "") : "";
    const ids = new Set([...saves, open, ...list(path.join(savesDir(), "backups")), ...list(ctx.filesDir)].filter(L.goodId));
    const out = [];
    for (const id of ids) {
      const all = files(id);
      if (!all.length && id !== open) continue;
      let d = null;
      for (const f of all) if ((d = await describe(f.file))) break;
      if (!d && id !== open) continue;
      const name = id === open ? String(game("saveName") || (d && d.name) || id) : d.name || id;
      out.push({ id, name, club: d && d.club, mode: d && d.mode, count: all.length, newest: all.length ? all[0].at : null, open: id === open, deleted: !saves.has(id) && id !== open });
    }
    return out.sort((a, b) => Number(b.open) - Number(a.open) || String(b.newest || "").localeCompare(String(a.newest || "")));
  }

  // ------------------------------------------------------------------ writing

  /** back up the open career */
  async function backUp(kind) {
    const state = ctx.game.state();
    const id = String(game("saveId") || "");
    if (!state || !L.goodId(id)) throw new Error("no career open");
    const at = new Date();
    // the text is made before anything waits: the career as it is at this moment
    const text = JSON.stringify({ name: game("saveName") || id, savedAt: at.toISOString(), state, art: game("careerArt") || undefined });
    const dir = ownDir(id);
    const file = path.join(dir, L.fileName(at, kind));
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(file + ".tmp", await gzip(text));
    await fs.promises.rename(file + ".tmp", file);
    if (kind === "season") for (const name of L.toPrune(list(dir))) await fs.promises.rm(path.join(dir, name), { force: true });
    ctx.log.info(`backup made: ${id}, ${kind}, season ${state.season}, ${state.currentDate}`);
    return { ok: true };
  }

  ctx.events.on("game:day-advanced", ({ state }) => {
    // a quick match (Kick Off) is no career the game saves
    if (!state || state.kickoff || state !== ctx.game.state()) return;
    const box = store.get(state);
    const season = Number(state.season) || 1;
    const before = box.season;
    box.season = season;
    if (before == null || season <= before || ctx.settings.get("seasonStart", state) === false) return;
    backUp("season").catch((e) => ctx.log.warn("season backup failed:", e));
  });

  // the game keeps a failed save to itself: the player plays on and loses it all at the next start
  let toldAt = 0;
  ctx.events.on("game:save-failed", ({ code }) => {
    if (Date.now() - toldAt < 60 * 1000) return;
    toldAt = Date.now();
    ctx.ui.push("save-failed", { full: code === "ENOSPC" });
  });

  // ------------------------------------------------------------------ the window

  const one = (id, key) => {
    const f = files(checkId(id)).find((x) => x.key === key);
    if (!f) throw new Error("backup not found");
    return f;
  };

  ctx.actions.register("view", async (q) => {
    const all = await careers();
    const pick = all.find((c) => c.id === (q && q.id)) || all[0] || null;
    const backups = [];
    if (pick)
      for (const f of files(pick.id)) {
        const d = await describe(f.file);
        if (d === undefined) continue;
        backups.push({ key: f.key, kind: f.kind, at: f.at, ...(d || { broken: true }) });
      }
    return { careers: all, picked: pick ? pick.id : null, backups };
  });
  ctx.actions.register("create", () => backUp("manual"));
  ctx.actions.register("restore", async (q) => {
    const f = one(q && q.id, q && q.key);
    const save = await readBackup(f.file);
    if (!L.isCareer(save)) throw new Error("this backup has no career");
    const name = L.restoredName(save.name || q.id, save.state.currentDate);
    const id = fn("makeSaveId")(name);
    fn("writeSave")(id, { name, state: save.state, art: save.art || undefined });
    ctx.log.info(`backup restored: ${q.id} of ${f.at} as the new save ${id}`);
    return { ok: true, id, name };
  });
  ctx.actions.register("remove", async (q) => {
    const f = one(q && q.id, q && q.key);
    if (f.kind === "game") throw new Error("the game's own backups are not removed");
    await fs.promises.unlink(f.file);
    known.delete(f.file);
    ctx.log.info(`backup removed: ${q.id}, ${f.kind} of ${f.at}`);
    return { ok: true };
  });
  return {};
};
