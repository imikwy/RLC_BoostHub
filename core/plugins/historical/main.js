"use strict";

/**
 * RLCS History (main process): a career through the recorded RLCS, from Season 1 (2016) to the 2027 Kick-Off.
 *
 *   engine/      the season engine and its records, from "RLCS Historical Career" (see CREDITS.md)
 *   hooks.js     the season engine in the game: calendar, squads, transfer windows, arenas
 *   regions.js   your region and the others, stored the way the game stores them
 *   slim.js      keeps the save small
 *   start.js     makes a new career
 *   art.js       brings the crests and photos of the time in from the player's own ZIP
 */

const path = require("node:path");
const records = require("./engine/data");
const history = require("./engine/history");
const pictures = require("./engine/pictures");
const starter = require("./start");
const art = require("./art");

module.exports = function activate(ctx) {
  const log = ctx.log;
  const hooks = require("./hooks")(ctx);
  const main = (name) => ctx.game.get("main", name);
  const league = (name) => ctx.game.get("league", name);
  const svc = (id) => (ctx.services.has(id) ? ctx.services.get(id) : null);

  // ------------------------------------------------------------------ pictures

  let ids = null;
  let busy = null; // { at, of } while pictures are brought in
  const pictureIds = () => (ids = ids || art.idsOf(records.history()));
  function artDir() {
    const w = main("worlds");
    const store = typeof w === "function" ? w() : null;
    // (it only names a file for an id of its own form)
    const file = store && typeof store.artFile === "function" ? store.artFile("0".repeat(20)) : null;
    return file ? path.dirname(file) : null;
  }
  let looked = false;
  function lookAtPictures(again) {
    if (looked && !again) return;
    looked = true;
    // (World plus draws the crests of the clubs that have none)
    const w = svc("world-plus");
    pictures.setCrests(w && w.crest ? (t) => w.crest(t) : null, w && w.wearsCrest ? (t) => w.wearsCrest(t) : null);
    const dir = artDir();
    pictures.setAvailable(dir ? art.present(dir, pictureIds()) : []);
  }
  const pictureState = () => {
    const found = busy ? null : art.find();
    return { have: pictures.count(), all: pictureIds().size, busy, found: found ? path.basename(found.file) : null };
  };
  async function bringIn(from) {
    if (busy) return { ok: false, error: "busy" };
    const dir = artDir();
    if (!dir) return { ok: false, error: "folder" };
    busy = { at: 0, of: 0 };
    try {
      const r = await art.bringIn(from, dir, pictureIds(), (at, of) => ctx.ui.push("pictures", (busy = { at, of })));
      busy = null;
      lookAtPictures(true);
      const s = ctx.game.state();
      if (hooks.isH(s)) {
        dress(s);
        ctx.game.save();
      }
      log.info(`pictures of the time: ${r.added} added, ${pictures.count()} of ${pictureIds().size} there`);
      return { ok: true, added: r.added, ...pictureState() };
    } catch (e) {
      log.warn("pictures of the time:", e);
      return { ok: false, error: e.message === "no pictures" || /ZIP/.test(e.message) ? "file" : "read" };
    } finally {
      busy = null;
      ctx.ui.push("pictures", null);
    }
  }
  /** the crests and photos that are there now, in a career made before they were */
  function dress(state) {
    hooks.own("pictures", () => hooks.dress(state));
  }
  ctx.actions.register("pictures", () => (lookAtPictures(), pictureState()));
  ctx.actions.register("bringPictures", async (q) => {
    lookAtPictures();
    let from = null;
    if (q && q.pick) {
      const { dialog } = require("electron");
      const r = await dialog.showOpenDialog({ title: ctx.t({ de: "ZIP von RLCS Historical Career", en: "ZIP of RLCS Historical Career" }), properties: ["openFile"], filters: [{ name: "ZIP", extensions: ["zip"] }] });
      if (r.canceled || !r.filePaths.length) return { ok: false, error: "cancelled" };
      from = r.filePaths[0];
    } else {
      const f = art.find();
      if (!f) return { ok: false, error: "none" };
      from = f.file;
    }
    return bringIn(from);
  });

  // ------------------------------------------------------------------ a new career

  ctx.actions.register("seasons", () => {
    lookAtPictures();
    const rating = league("START_RATING") || { min: 40, max: 90, default: 60 };
    const list = (name) => (Array.isArray(league(name)) ? league(name).map((x) => ({ id: x.id, name: x.name, blurb: x.blurb || "" })) : []);
    return { seasons: starter.seasons(records.history()), rating: { min: rating.min, max: rating.max, default: rating.default }, lengths: list("SERIES_LENGTHS"), difficulties: list("DIFFICULTIES"), pictures: pictureState() };
  });
  ctx.actions.register("clubs", (q) => {
    lookAtPictures();
    return starter.clubs(records.history(), String(q && q.era), String(q && q.region));
  });

  /** make the career and write it as a new save; the window opens it like any other */
  ctx.actions.register("create", (q) => {
    const makeSaveId = main("makeSaveId");
    const writeSave = main("writeSave");
    if (typeof makeSaveId !== "function" || typeof writeSave !== "function") throw new Error("this version of RL Career Hub cannot make the career");
    lookAtPictures();
    const open = ctx.game.state();
    hooks.attach();
    try {
      const engine = {
        generateLeague: (opts, rand) => league("generateLeague")(opts, rand),
        makeRand: league("makeRand"),
        teamById: league("teamById"),
        ensureObjectives: league("ensureObjectives"),
        historicalStart: (state, data) => hooks.start(state, data),
      };
      const opts = clean(q);
      const { state, club, label } = starter.build(engine, records.history(), { ...opts, seed: Date.now() % 100000 });
      state.profile = { ...(main("PROFILE_BLANK") || {}) };
      // the RLCS of the time is the calendar; tournaments of your own still work
      for (const [id, o] of [["tournaments", { circuit: "off" }], ["career-settings", { matchLength: opts.matchLength }]]) {
        const s = svc(id);
        if (s && typeof s.configureNew === "function") s.configureNew(state, o);
      }
      const name = String((q && q.saveName) || `${club} · ${label}`).slice(0, 40);
      const id = makeSaveId(name);
      writeSave(id, { name, state });
      log.info(`new career: ${club}, ${label}, ${opts.mode}, save ${id}`);
      return { ok: true, id, name };
    } finally {
      if (!hooks.isH(open)) hooks.detach();
    }
  });

  // ------------------------------------------------------------------ the career in the window

  ctx.ui.snapshot((state) => {
    if (!hooks.isH(state)) return null;
    const h = state.historical;
    const data = records.history();
    const era = data.eras[state.season - 1];
    const labels = labelsOf(state, data);
    return { era: h.activeKey, label: h.label, end: h.endDate, last: !history.nextAvailable(state), next: (data.eras[state.season] || {}).label || null, first: era ? era.start : null, labels, real: realWinners(labels) };
  });
  // the window gets what pages show: not the drawn pools of a running qualifier (up to 3400 teams), nor the clubs that
  // are not playing this season
  if (ctx.hooks.has("main:snapshot"))
    ctx.hooks.after(
      "main:snapshot",
      (snap) => {
        const c = snap && snap.career;
        if (!hooks.isH(c)) return;
        const { inactive, fixtures, priorEvents, ...rest } = c.historical;
        c.historical = rest;
        c.events = (c.events || []).map((e) => (e && (e.archivedDraw || e.archivedExtraDraws) ? { ...e, archivedDraw: undefined, archivedExtraDraws: undefined } : e));
      },
      { anyCareer: true, priority: -500 }
    );

  /** the names of the seasons so far, by their number: { 5: "Season 5", 11: "2021/22" } */
  function labelsOf(state, data) {
    const out = {};
    for (const h of [...(state.seasonHistory || []), { season: state.season }]) if (data.eras[h.season - 1]) out[h.season] = data.eras[h.season - 1].label;
    return out;
  }

  /** who won it for real: { "<season>/<event key>": "Turbopolsa, Kaydop, ..." }, for the seasons of this career */
  let winners = null;
  function realWinners(labels) {
    const data = records.history();
    if (!winners) {
      const names = new Map();
      for (const r of Object.values(data.rosters)) for (const t of [...r.teams, ...(r.eventRosters || [])]) for (const p of [...t.starters, ...(t.substitutes || [])]) names.set(p.key, p.name);
      winners = (data.championArchive || []).map(([era, event, roster]) => [data.eras.findIndex((e) => e.key === era) + 1, event, roster.map((k) => names.get(k) || k).join(", ")]);
    }
    return Object.fromEntries(winners.filter(([season]) => labels[season]).map(([season, event, who]) => [`${season}/${event}`, who]));
  }

  // The game writes a save with a line break and spaces for every value: half of a long career's file, written after
  // every day. A career with up to sixteen seasons of every region is written without them.
  if (ctx.hooks.has("main:writeSave"))
    ctx.hooks.around(
      "main:writeSave",
      (next, id, save, ...rest) => {
        if (!save || !hooks.isH(save.state)) return next(id, save, ...rest);
        const plain = JSON.stringify;
        JSON.stringify = (value, replacer) => plain(value, replacer);
        try {
          return next(id, save, ...rest);
        } finally {
          JSON.stringify = plain;
        }
      },
      { anyCareer: true, priority: -100 }
    );

  // ------------------------------------------------------------------ cars of the time

  const carsOn = () => hooks.isH(ctx.game.state()) && ctx.settings.get("cars") !== false;
  if (["main:liveryFor", "main:kitOptionsFor", "main:switchCarsIfLosing"].every((id) => ctx.hooks.has(id))) {
    const cars = () => require("./engine/cars");
    const any = { anyCareer: true, priority: 900 };
    ctx.hooks.around("main:liveryFor", (next, club, home, kit, player, side, ...rest) => {
      const stock = main("presets");
      if (!carsOn() || !club || !club.name || !stock) return next(club, home, kit, player, side, ...rest);
      return hooks.own("cars", () => cars().dress({ club: club.name, isHome: !!home, kit: kit || null }, player, side, ctx.game.state(), stock, home, kit), () => next(club, home, kit, player, side, ...rest));
    }, any);
    ctx.hooks.around("main:kitOptionsFor", (next, club, ...rest) => (carsOn() ? hooks.own("kits", () => cars().optionsFor(club, ctx.game.state().currentDate), () => next(club, ...rest)) : next(club, ...rest)), any);
    ctx.hooks.around("main:switchCarsIfLosing", (next, ...rest) => (carsOn() ? [] : next(...rest)), any);
  } else log.warn("bot cars of the time: the game has changed, they drive today's cars");

  ctx.events.on("game:career-loaded", ({ state }) => hooks.isH(state) && lookAtPictures());
  ctx.services.provide("historical-career", {
    /** is this career one through the recorded RLCS */
    is: (state) => hooks.isH(state),
    /** the name of a season ("Season 5", "2021/22"), or null */
    label: (state, season) => (hooks.isH(state) ? (records.history().eras[(season || state.season) - 1] || {}).label || null : null),
    hooks,
  });

  return { deactivate: hooks.detach };
};

/** what the start page sent, as it may be */
function clean(q) {
  const s = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== "" && v != null ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);
  return {
    era: s(q && q.era, 8),
    club: s(q && q.club, 80),
    mode: q && q.mode === "player" ? "player" : "manager",
    playerName: s(q && q.playerName, 24),
    managerName: s(q && q.playerName, 24),
    playerNation: s(q && q.playerNation, 40) || null,
    playerRating: num(q && q.playerRating, 40, 99, 60),
    playerAge: num(q && q.playerAge, 15, 30, null),
    seriesLength: s(q && q.seriesLength, 20) || "historical",
    difficulty: s(q && q.difficulty, 20) || "professional",
    eraBots: !!(q && q.eraBots),
    matchLength: num(q && q.matchLength, 3, 10, undefined),
  };
}
module.exports.clean = clean;
