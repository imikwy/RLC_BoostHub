"use strict";

const simGoals = require("./simgoals");

/**
 * Career settings: the career's difficulty, series length, bot system and match length, in the settings page.
 *
 * The hub asks for the first three when a career starts and keeps them in the save (state.difficulty,
 * state.seriesLength, state.botSystem); it has no screen to change them later. Its own league code has the
 * function that does it properly (league.js editCareerSettings: checks the value, and for the series length
 * gives the series that have not started yet their new length), so we call that instead of writing the save.
 *
 * The settings are career settings (scope "save"). The career is the truth: when one is loaded, the settings
 * take its values; a change in the settings goes into the career at once and is saved.
 *
 * The match length is ours, one for career matches and, if wanted, its own for ranked and for the plugins'
 * tournaments. The hub plays 5 minutes unless a fixture says otherwise (Kick Off sets its own), and Rocket
 * League's bot matches know only 5, 10 and 20 minutes: 10 and 20 go on the fixture before the match; 1 to 4
 * minutes are played as 5-minute matches whose clock our BakkesMod plugin sets at the start of each game (the
 * "match-length" command, through car-presets' "bm-plugin" service). Kick Off matches keep their own.
 */

const FF = require("./forfeits");

const HUB_KEYS = ["difficulty", "seriesLength", "botSystem"];
/** minutes -> the hub's (RLBot's) match length; shorter ones are 5 minutes plus our plugin's clock */
const GAME_LENGTHS = { 5: "FiveMinutes", 10: "TenMinutes", 20: "TwentyMinutes" };
const LENGTHS = Object.values(GAME_LENGTHS);
const MINUTES = [1, 2, 3, 4, 5, 10, 20];
const DEFAULT_LENGTH = "FiveMinutes";

/** which kind of match a fixture is: "ranked", "tournaments" (hosted, EWC) or "career" */
function kindOf(fx) {
  if (fx && (fx.rlcRanked || fx.rlcSixMans)) return "ranked";
  if (fx && fx.rlcRoadCup) return "tournaments";
  const owner = fx && fx.rlcEvent && typeof fx.rlcEvent === "object" ? fx.rlcEvent.owner : null;
  return owner === "tournaments" || owner === "ewc" ? "tournaments" : "career";
}

/** the minutes for a fixture from the settings (`get(key)`): its kind's own, else the career's, else 5 */
function minutesFor(fx, get) {
  const pick = (v) => (MINUTES.includes(Number(v)) ? Number(v) : 0);
  // a match whose length was chosen for it (a showmatch) keeps it
  if (fx && pick(fx.rlcMinutes)) return pick(fx.rlcMinutes);
  const own = { ranked: "matchLengthRanked", tournaments: "matchLengthTournaments" }[kindOf(fx)];
  return (own && pick(get(own))) || pick(get("matchLength")) || 5;
}

/** a career of the hub (not the Kick Off state, which has its own choices) */
function isCareer(state) {
  return !!state && typeof state === "object" && !state.kickoff && Array.isArray(state.fixtures);
}

/** the fixture a match is played for, with the chosen game length (null when there is nothing to change).
 *  `length`: "FiveMinutes", "TenMinutes" or "TwentyMinutes" */
function applyLength(state, fixtureId, length) {
  if (!isCareer(state)) return null;
  const id = Number(fixtureId);
  const fx = Number.isFinite(id) ? state.fixtures.find((f) => f && f.id === id) : null;
  if (!fx) return null;
  const want = LENGTHS.includes(length) ? length : DEFAULT_LENGTH;
  if (want === DEFAULT_LENGTH) {
    // only a length we set goes again; anything else the hub put there stays
    if (fx.rlcMatchLength) {
      delete fx.matchLength;
      delete fx.rlcMatchLength;
    }
  } else {
    fx.matchLength = want;
    fx.rlcMatchLength = true;
  }
  return fx;
}

module.exports = function activate(ctx) {
  const log = ctx.log;
  let syncing = false;

  /** the hub's own editor (league.js), or null in a hub version without it */
  const editor = () => {
    const fn = ctx.game.get("league", "editCareerSettings");
    if (typeof fn === "function") return fn;
    const engine = ctx.game.get("main", "engine");
    return engine && typeof engine.editCareerSettings === "function" ? engine.editCareerSettings.bind(engine) : null;
  };

  /** the settings take the career's values */
  function sync(state) {
    if (!isCareer(state)) return;
    const edit = editor();
    if (!edit) return;
    const now = edit(state, {}); // nothing asked: it only says what the career has
    if (!now || !now.ok) return;
    syncing = true;
    try {
      for (const key of HUB_KEYS) {
        if (now[key] != null && ctx.settings.get(key, state) !== now[key]) ctx.settings.set(key, now[key], state);
      }
    } catch (e) {
      log.warn("career settings not read:", e.message || e);
    } finally {
      syncing = false;
    }
  }

  ctx.events.on("game:career-loaded", (e) => sync(e && e.state));
  sync(ctx.game.state());

  ctx.settings.onChange((e) => {
    if (syncing || !e || !HUB_KEYS.includes(e.key)) return;
    const state = ctx.game.state();
    if (!isCareer(state)) return;
    const edit = editor();
    if (!edit) {
      log.warn(`${e.key}: this hub version cannot change it`);
      return;
    }
    const r = edit(state, { [e.key]: e.value });
    if (r && r.ok) {
      ctx.game.save();
      log.info(`career ${e.key}: ${e.before} -> ${r[e.key]}`);
    } else {
      log.warn(`career ${e.key} not changed: ${(r && r.error) || "refused"}`);
      sync(state); // the setting shows what the career really has
    }
  });

  let saidNoPlugin = false;
  /** the clock for our BakkesMod plugin: seconds for 1 to 4 minutes, 0 = the game's own */
  function sendClock(seconds, fixtureId) {
    const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
    const ok = !!(bm && typeof bm.send === "function" && bm.send("match-length", { seconds, match: fixtureId }));
    if (!ok && seconds > 0 && !saidNoPlugin) {
      saidNoPlugin = true;
      log.warn("matches under 5 minutes need our BakkesMod plugin (Car presets: editor in Rocket League): played as 5 minutes");
    }
  }
  let lastClock = null;
  /** before a match and before each game of a series: the fixture's length, and the clock for the plugin */
  function lengthFor(state, fixtureId) {
    if (!isCareer(state)) {
      // Kick Off and the rest: the game's own clock, unless the match was given a short length of its own (the bot
      // presets' quick test sets fx.rlcMinutes on its Kick Off match)
      const id = Number(fixtureId);
      const fx = state && Array.isArray(state.fixtures) ? state.fixtures.find((f) => f && f.id === id) : null;
      const own = fx ? Number(fx.rlcMinutes) : 0;
      const seconds = MINUTES.includes(own) && own < 5 ? own * 60 : 0;
      if (seconds !== lastClock || seconds > 0) sendClock(seconds, Number.isFinite(id) ? id : fixtureId);
      lastClock = seconds;
      if (seconds > 0) log.info(`match length for Kick Off fixture ${id}: ${own} min`);
      return;
    }
    const id = Number(fixtureId);
    const fxNow = state.fixtures.find((f) => f && f.id === id);
    const minutes = minutesFor(fxNow, (k) => ctx.settings.get(k, state));
    const fx = applyLength(state, fixtureId, GAME_LENGTHS[minutes] || DEFAULT_LENGTH);
    const seconds = minutes < 5 ? minutes * 60 : 0;
    if (seconds !== lastClock || seconds > 0) sendClock(seconds, id);
    lastClock = seconds;
    if (fx && (minutes !== 5)) log.info(`match length for fixture ${fx.id} (${kindOf(fx)}): ${minutes} min`);
    return seconds;
  }

  // ---------------------------------------------------------------- forfeits (forfeits.js)

  const ffSetting = (key, state) => {
    try {
      return ctx.settings.get(key, state) !== false;
    } catch (e) {
      return true;
    }
  };
  let ffOpen = null; // the fixture whose profile went out and is not cleared yet
  /** before each game: the opponents' nerve and the user's pause-menu forfeit to our BakkesMod plugin */
  function forfeitFor(state, fixtureId) {
    if (!state || !Array.isArray(state.fixtures)) return;
    const id = Number(fixtureId);
    const fx = state.fixtures.find((f) => f && f.id === id);
    if (!fx || fx.rlcRanked) return; // ranked sends its own
    const lineupFor = ctx.game.get("league", "lineupFor");
    const matchRating = ctx.game.get("league", "matchRating");
    const r = FF.profileFor(state, fx, {
      bots: ffSetting("forfeitBots", state),
      mine: ffSetting("forfeitMine", state),
      lineupFor: typeof lineupFor === "function" ? lineupFor : null,
      rating: typeof matchRating === "function" ? (p) => matchRating(p) : null,
      mind: (p) => {
        const c = ctx.career && typeof ctx.career.peekCondition === "function" ? ctx.career.peekCondition(p) : null;
        return c ? c.mind : null;
      },
    });
    if (!r) return;
    const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
    if (!bm || typeof bm.send !== "function" || !bm.send("forfeit-profile", r.cmd)) return;
    ffOpen = fx.id;
    const o = r.orange;
    log.info(`forfeits for fixture ${fx.id}, game ${(fx.games || []).length + 1}: ${o ? `${o.names.join("/")} from ${o.tolerance} goals down` : "the bots never give up"}${r.cmd.you ? ", you may give up (pause menu)" : ""}`);
  }
  ctx.events.on("game:match-finished", () => {
    if (ffOpen == null) return;
    const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
    if (bm && typeof bm.send === "function") bm.send("forfeit-profile", { match: ffOpen, mode: null, teams: {} });
    ffOpen = null;
  });

  ctx.events.on("game:match-starting", (e) => {
    try {
      lengthFor(e && e.state, e && Array.isArray(e.args) ? e.args[0] : undefined);
    } catch (err) {
      log.warn("match length:", err);
    }
    if (!ctx.hooks.has("main:exportLocker")) {
      try {
        forfeitFor(e && e.state, e && Array.isArray(e.args) ? e.args[0] : undefined);
      } catch (err) {
        log.warn("forfeits:", err);
      }
    }
  });
  // every game of a series goes through the locker (the match start only for the first)
  if (ctx.hooks.has("main:exportLocker")) {
    ctx.hooks.after("main:exportLocker", (_out, args) => {
      const m = args && args[0];
      if (!m || m.id == null) return;
      try {
        lengthFor(ctx.game.state(), m.id);
      } catch (err) {
        log.warn("match length:", err);
      }
      try {
        forfeitFor(ctx.game.state(), m.id);
      } catch (err) {
        log.warn("forfeits:", err);
      }
    });
  }

  // ---- fewer goals in simulated games (simgoals.js) ----
  const undo = [];
  const simModel = ctx.game.get("league", "simModel");
  if (simModel && typeof simModel.rates === "function" && !simModel.rates.__boosthubGoals) {
    const original = simModel.rates;
    const mode = () => {
      try {
        return ctx.settings.get("simGoals", ctx.game.state()) === "game" ? "game" : "real";
      } catch (e) {
        return "real";
      }
    };
    // the career ratings behind the cars the model gets (simCars: a line-up's cars on the bot scale)
    /** @type {WeakMap<any, { avg: number, n: number }>} */
    const ratingOf = new WeakMap();
    if (ctx.hooks.has("league:simCars")) {
      ctx.hooks.after("league:simCars", (/** @type {any} */ cars, /** @type {any[]} */ args) => {
        try {
          const [state, ids] = args;
          if (!Array.isArray(cars) || !Array.isArray(ids) || !state) return cars;
          const rs = ids.map((x) => Number((x && typeof x === "object" ? x : (state.players || []).find((/** @type {any} */ p) => p && p.id === x) || {}).rating)).filter((r) => r > 0);
          if (rs.length && rs.length === ids.length) ratingOf.set(cars, { avg: rs.reduce((a, b) => a + b, 0) / rs.length, n: rs.length });
        } catch (e) {
          // the game's own odds then
        }
        return cars;
      });
    } else log.warn("simulated games: the line-ups' ratings are not known, the favourite is only the game's");
    /** the rating points the first side is ahead, or null (not known, or a side is short) */
    const gapOf = (/** @type {any} */ a, /** @type {any} */ b) => {
      const x = a && typeof a === "object" ? ratingOf.get(a) : null;
      const y = b && typeof b === "object" ? ratingOf.get(b) : null;
      return x && y && x.n === y.n ? x.avg - y.avg : null;
    };
    let said = false;
    const wrapped = function (/** @type {any[]} */ ...args) {
      const m = mode();
      if (!said) {
        said = true;
        log.info(m === "game" ? "simulated games: the game's own goals" : `simulated games: goals like the RLCS (the game's rates x${simGoals.FACTOR.toFixed(2)})`);
      }
      const r = original.apply(this, args);
      return simGoals.fair(r, simGoals.scale(r, m), gapOf(args[0], args[1]));
    };
    wrapped.__boosthubGoals = true;
    simModel.rates = wrapped;
    undo.push(() => {
      if (simModel.rates === wrapped) simModel.rates = original;
    });
  } else if (!simModel) {
    log.warn("the game's match model was not found: simulated games keep their goals");
  }

  // ---- the first season: rosters stay as they are until the first split is over (SUITRIC's idea, like a roster
  // lock). The game opens its transfer window before the season's first event too; in a career's first season that
  // one stays shut and the window opens after the first split's Major, as in every later season.
  if (ctx.hooks.has("league:transferWindow")) {
    const midOf = new Map(); // career's season key -> the first day of the mid-season window (or null)
    const firstSeason = (state) => !!state && Number(state.season) === 1 && ctx.settings.get("firstSplitLock", state) === true;
    ctx.hooks.around("league:transferWindow", (next, state, date, ...rest) => {
      const w = next(state, date, ...rest);
      if (!w || !w.open || w.kind !== "pre-season" || !firstSeason(state)) return w;
      const key = `${state.startDate || ""}|${state.season}|${(state.events || []).length}`;
      if (!midOf.has(key)) {
        if (midOf.size > 8) midOf.clear();
        let opens = null;
        let d = date || state.currentDate;
        const add = ctx.game.get("league", "addDays");
        for (let i = 0; i < 400 && typeof add === "function" && d; i++) {
          d = add(d, 1);
          const x = next(state, d, ...rest);
          if (x && x.open && x.kind === "mid-season") {
            opens = d;
            break;
          }
        }
        midOf.set(key, opens);
      }
      const opens = midOf.get(key);
      return opens ? { open: false, kind: "closed", nextOpens: opens, rlcFirstSplit: true } : w;
    });
  } else log.warn("the game's transfer window was not found: the first season keeps its pre-season window");

  // ---- the career setup (career-setup plugin): a new career's own settings, and its start money once
  ctx.services.provide("career-settings", {
    /** before a game together (co-op): it goes around the locker, which tells the length for every game else. Returns
     *  the seconds of a match under 5 minutes (0: the game's own length): co-op sets the clock itself at its kickoff */
    beforeGame: (fixtureId) => lengthFor(ctx.game.state(), fixtureId),
    configureNew: (state, o) => {
      if (!state || !o) return false;
      if (typeof o.firstSplitLock === "boolean") ctx.settings.set("firstSplitLock", o.firstSplitLock, state);
      if (MINUTES.includes(Number(o.matchLength))) ctx.settings.set("matchLength", Number(o.matchLength), state);
      const money = Math.max(0, Math.min(1000000, Math.round(Number(o.startMoney) || 0)));
      if (money > 0) {
        const text = { de: "Startkapital (Karriere-Einrichtung)", en: "Start money (career setup)" };
        const de = String((ctx.game.language && ctx.game.language()) || "en").startsWith("de");
        const why = typeof ctx.t === "function" ? ctx.t(text) : de ? text.de : text.en;
        ctx.career.money(money, why, state, "career-settings");
        log.info(`career setup: ${money} start money`);
      }
      return true;
    },
  });

  return {
    deactivate() {
      for (const fn of undo.splice(0)) {
        try {
          fn();
        } catch (e) {
          /* best effort */
        }
      }
    },
  };
};

module.exports.isCareer = isCareer;
module.exports.applyLength = applyLength;
module.exports.LENGTHS = LENGTHS;
module.exports.MINUTES = MINUTES;
module.exports.kindOf = kindOf;
module.exports.minutesFor = minutesFor;
