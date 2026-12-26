"use strict";

/**
 * RLCS History (main process): a career through the recorded RLCS, from Season 1 (2016) to the 2027 Kick-Off.
 *
 *   records.js   the seasons, clubs and players on record (data/rlcs.json.gz, built by scripts/rlcs-history.js)
 *   season.js    a season as a career: calendar, who plays where, results, points, titles, transfer windows
 *   stages.js    groups, Swiss, brackets: who meets whom and who goes on
 *   squads.js    the line-ups of the time
 *   rosters.js   careers in which the line-ups go their own way: free rosters, a draft
 *   hooks.js     all of it in the game
 *   regions.js   your region and the others, stored the way the game stores them
 *   slim.js      keeps the save small
 *   start.js     makes a new career
 *   pictures.js, arenas.js, cars.js   crests and faces, the arenas and cars of the time
 *   logos.js     the user's own club logos, from a folder
 *   kickoff.js   clubs of past seasons in Kick Off
 */

const records = require("./records");
const season = require("./season");
const pictures = require("./pictures");
const starter = require("./start");
const cars = require("./cars");
const logos = require("./logos");
const kickoff = require("./kickoff");
const { typeOf } = require("./view");
const rosters = require("./rosters");
const path = require("node:path");

module.exports = function activate(ctx) {
  const log = ctx.log;
  const hooks = require("./hooks")(ctx);
  const main = (name) => ctx.game.get("main", name);
  const league = (name) => ctx.game.get("league", name);
  const svc = (id) => (ctx.services.has(id) ? ctx.services.get(id) : null);

  // ------------------------------------------------------------------ the user's own logos

  let electron = null;
  try {
    electron = require("electron");
  } catch (e) {
    /* tests: pictures stay as they are */
  }
  const own = logos.create({
    dir: () => path.join(ctx.filesDir, "logos"),
    eras: () => records.read().eras,
    store: () => {
      const w = main("worlds");
      return typeof w === "function" ? w() : null;
    },
    nativeImage: electron && electron.nativeImage,
    log,
  });
  pictures.setOwn(own);
  ctx.actions.register("openLogos", () => {
    const dir = own.prepare();
    if (electron && electron.shell) electron.shell.openPath(dir);
    return { ok: !!(electron && electron.shell), dir, toast: { de: `Logo-Ordner: ${dir}`, en: `Logo folder: ${dir}` } };
  });

  // ------------------------------------------------------------------ a new career

  /** World plus draws the crests of the clubs the game has none of */
  const drawing = () => {
    const w = svc("world-plus");
    pictures.setDrawing(w && w.crest ? w : null);
    const photos = main("playerPhotos");
    pictures.setFaces(typeof photos === "function" ? photos : null);
    pictures.scan();
  };
  ctx.actions.register("seasons", () => {
    const rating = league("START_RATING") || { min: 40, max: 90, default: 60 };
    const list = (name) => (Array.isArray(league(name)) ? league(name).map((x) => ({ id: x.id, name: x.name, blurb: x.blurb || "" })) : []);
    return { seasons: starter.seasons(), rating: { min: rating.min, max: rating.max, default: rating.default }, lengths: list("SERIES_LENGTHS"), difficulties: list("DIFFICULTIES") };
  });
  ctx.actions.register("seasonNames", () => records.read().eras.map((e) => ({ key: e.key, label: e.label })));
  ctx.actions.register("clubs", (q) => {
    drawing();
    return starter.clubs(String(q && q.era), String(q && q.region));
  });

  /** the draft before a career: whose turn it is after the picks so far; turn null: everybody has his three */
  ctx.actions.register("draft", (q) => {
    const o = clean(q);
    return { turn: rosters.draft(o.era, { club: o.club, seed: o.draftSeed, picks: o.picks, makeRand: league("makeRand") }).turn };
  });

  /** make the career and write it as a new save; the window opens it like any other */
  ctx.actions.register("create", (q) => {
    const makeSaveId = main("makeSaveId");
    const writeSave = main("writeSave");
    if (typeof makeSaveId !== "function" || typeof writeSave !== "function") throw new Error("this version of RL Career Hub cannot make the career");
    drawing();
    const open = ctx.game.state();
    hooks.attach();
    try {
      const engine = {
        generateLeague: (opts, rand) => league("generateLeague")(opts, rand),
        makeRand: league("makeRand"),
        ensureObjectives: league("ensureObjectives"),
        begin: (state) => hooks.start(state),
      };
      const opts = clean(q);
      const { state, club, label } = starter.build(engine, { ...opts, seed: Date.now() % 100000 });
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
    const data = records.read();
    const era = data.eras[state.season - 1];
    const labels = labelsOf(state, data);
    return { era: h.activeKey, label: h.label, end: h.endDate, last: !season.nextAvailable(state), next: (data.eras[state.season] || {}).label || null, first: era ? era.start : null, labels, real: realWinners(labels) };
  });
  // the window gets what pages show, not the clubs that are not playing this season or the series of other regions
  if (ctx.hooks.has("main:snapshot"))
    ctx.hooks.after(
      "main:snapshot",
      (snap) => {
        const c = snap && snap.career;
        if (!hooks.isH(c)) return;
        const { inactive, fixtures, last, moved, ...rest } = c.historical;
        c.historical = rest;
      },
      { anyCareer: true, priority: -500 }
    );

  /** the names of the seasons so far, by their number: { 5: "Season 5", 11: "2021/22" } */
  function labelsOf(state, data) {
    const out = {};
    for (const h of [...(state.seasonHistory || []), { season: state.season }]) if (data.eras[h.season - 1]) out[h.season] = data.eras[h.season - 1].label;
    return out;
  }

  /** who won it for real: { "<season>/<event key>": "Gale Force eSports (ViolentPanda, Kaydop, Turbopolsa)" }, for the seasons of this career */
  let winners = null;
  function realWinners(labels) {
    winners = winners || records.read().eras.flatMap((era) => era.events.filter((e) => e.won).map((e) => [era.season, e.key, `${e.won[0]} (${e.won.slice(1).map((id) => records.person(id, era.season).name).join(", ")})`]));
    return Object.fromEntries(winners.filter(([n]) => labels[n]).map(([n, event, who]) => [`${n}/${event}`, who]));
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

  // ------------------------------------------------------------------ Kick Off with clubs of past seasons

  if (ctx.hooks.has("main:kickoffLeagueFor")) {
    const built = new Map(); // season -> its clubs, as the window got them last
    const part = (key, again) => {
      if (!again && built.has(key)) return built.get(key);
      const photos = main("playerPhotos");
      const all = typeof photos === "function" ? photos() || {} : {};
      const x = kickoff.clubsOf(key, {
        makeCustomPlayer: league("makeCustomPlayer"),
        kitOptionsFor: main("kitOptionsFor"),
        photo: (k) => (all[k] ? { src: "players/" + encodeURI(all[k].file), x: all[k].x, y: all[k].y } : null),
      });
      built.set(key, x);
      return x;
    };
    ctx.hooks.around(
      "main:kickoffLeagueFor",
      (next, q, ...rest) => {
        const base = next(q, ...rest);
        const seasons = base && base.state ? kickoff.wanted(q) : [];
        if (!seasons.length) return base;
        const starting = !!q.lineups;
        if (!starting) drawing();
        const all = kickoff.join(base, seasons.map((key) => part(key, !starting)));
        if (starting) {
          all.state = kickoff.tellApart(all.state, q);
          log.info(`Kick Off: season ${(q.rlcSeasons.home || "today")} against ${(q.rlcSeasons.away || "today")}`);
        }
        return all;
      },
      { anyCareer: true, priority: 100 }
    );
  } else log.warn("game part not found: main:kickoffLeagueFor (no past seasons in Kick Off)");

  // ------------------------------------------------------------------ cars of the time

  const carsOn = () => hooks.isH(ctx.game.state()) && ctx.settings.get("cars") !== false;
  const today = () => ctx.game.state().currentDate;
  /** Kick Off: the day a club of a past season is from */
  const dayOf = (team) => ((ctx.game.state() || {}).kickoff && ctx.settings.get("cars") !== false ? kickoff.dayOf(team) : null);
  const livery = (next, args) => {
    const day = carsOn() ? today() : dayOf(args[0]);
    if (!day) return next(...args);
    const p = args[3];
    return hooks.own("cars", () => cars.livery(day, p && p.historyName ? { ...p, name: p.historyName } : p, next, args), () => next(...args));
  };
  if (["main:liveryFor", "main:kitOptionsFor", "main:switchCarsIfLosing"].every((id) => ctx.hooks.has(id))) {
    const any = { anyCareer: true, priority: 900 };
    ctx.hooks.around("main:liveryFor", (next, ...args) => livery(next, args), any);
    // club kits came with Season X, the Fennec at the end of 2019: nothing to pick or to change to before
    ctx.hooks.around("main:kitOptionsFor", (next, ...args) => (carsOn() && today() < cars.SINCE.decals ? [] : next(...args)), any);
    ctx.hooks.around("main:switchCarsIfLosing", (next, ...args) => (carsOn() && today() < cars.SINCE.fennec ? [] : next(...args)), any);
  } else log.warn("cars of the time: the game has changed, the bots drive today's cars");

  ctx.events.on("game:career-loaded", ({ state }) => {
    if (!hooks.isH(state)) return;
    drawing();
    hooks.own("pictures", () => hooks.dress(state));
  });
  ctx.services.provide("historical-career", {
    /** is this career one through the recorded RLCS */
    is: (state) => hooks.isH(state),
    /** the name of a season ("Season 5", "2021/22"), or null */
    label: (state, n) => (hooks.isH(state) ? (records.read().eras[(n || state.season) - 1] || {}).label || null : null),
    /** what an event is: "league", "rivals", "qualifier" ... (view.js) */
    typeOf,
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
    rosters: ["free", "draft"].includes(q && q.rosters) ? q.rosters : "real",
    draftSeed: num(q && q.draftSeed, 1, 999999, 1),
    picks: (Array.isArray(q && q.picks) ? q.picks : []).slice(0, 3).map((x) => s(x, 60)),
    matchLength: num(q && q.matchLength, 3, 10, undefined),
  };
}
module.exports.clean = clean;
