"use strict";

const { createEngine } = require("./engine");
const EWC = require("./ewc");

/**
 * Esports World Cup (main process).
 *
 * Built on the game's own season: the EWC's matches are ordinary fixtures of the game (so they are real match
 * days: preview, play or watch in Rocket League, simulate game by game), run from the game's daily event pass
 * (league progressEvents). Mails, news, prize money and followers go through the game's own functions.
 * The small bracket engine is offered to other event plugins as the "events-engine" service.
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({ version: 1, defaults: EWC.newData });
  const L = (name) => ctx.game.get("league", name);
  const fn = (name) => (typeof L(name) === "function" ? L(name) : null);

  // the game's events module (engine/events.js as league.js holds it): brackets and series lengths
  const gameEv = (() => {
    const ev = L("ev");
    if (ev && typeof ev === "object") return ev;
    // the events file on its own (when league.js names it differently)
    const out = {};
    for (const n of ["slotById", "resolveRef", "openSlots", "recordResult", "buildGsl8", "groupQualifiers", "slotDepth", "bestOfFor", "PRIZE", "PRIZE_REAL"]) {
      const v = ctx.game.get("events", n);
      if (v !== undefined) out[n] = v;
    }
    return Object.keys(out).length ? out : null;
  })();
  const engine = createEngine(gameEv);
  ctx.log.info(`bracket functions: ${engine.lib.source === "game" ? "the game's" : "built in (the game's were not found)"}`);
  ctx.services.provide("events-engine", engine);

  const isManager = (state) => !!state && ctx.game.careerType(state) === "manager";
  const on = (state) => isManager(state) && !state.historical && ctx.settings.get("enabled", state) !== false;

  // ------------------------------------------------------------------ texts in the game's language

  const lang = () => {
    try {
      const i18n = ctx.game.get("main", "I18N");
      return (i18n && i18n.getLanguage && i18n.getLanguage()) || "en";
    } catch (e) {
      return "en";
    }
  };
  const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));
  function say(text, vars) {
    if (typeof text === "string") return fill(text, vars);
    // ctx.t: every language of the game (the game's I18N, the same the kernel follows)
    if (typeof ctx.t === "function") return ctx.t(text, vars, lang());
    if (lang() === "de") return fill(text.de, vars);
    const tl = fn("tl");
    if (tl) {
      try {
        return tl(text.en, vars || {});
      } catch (e) {
        /* plain English below */
      }
    }
    return fill(text.en, vars);
  }

  // ------------------------------------------------------------------ what the EWC does to the career

  function effects(state) {
    const call = (name, ...args) => {
      const f = fn(name);
      if (!f) {
        ctx.log.warn(`game function missing: ${name}`);
        return undefined;
      }
      try {
        return f(state, ...args);
      } catch (e) {
        ctx.log.error(`${name} failed:`, e);
        return undefined;
      }
    };
    const team = (id) => (state.teams || []).find((t) => t && t.id === id) || null;
    const seedOf = (s) => {
      const nameSeed = fn("nameSeed");
      const makeRand = fn("makeRand");
      return nameSeed && makeRand ? makeRand(nameSeed(s)) : Math.random;
    };
    return {
      say,
      mail: (title, body) => call("pushInbox", { type: "board", title, body }),
      news: (n) => call("pushNews", seedOf(`ewc:${state.currentDate}:${n.teamId}`), { category: "result", teamId: n.teamId, headline: n.headline, body: n.body }),
      pay(teamId, amount, eventName) {
        const t = team(teamId);
        if (!t || !amount) return;
        t.budget = (Number(t.budget) || 0) + amount;
        if (t.id === state.userTeamId) call("ledgerMine", t, "prize", amount, eventName);
      },
      fame(teamId, share) {
        const t = team(teamId);
        if (!t) return;
        const squeeze = fn("squeezeFollowers") || ((n) => n);
        const f = Math.max(0, Number(t.followers) || 0);
        t.followers = f + Math.round((2500 + f * 0.06) * share);
        for (const id of t.playerIds || []) {
          const p = (state.players || []).find((x) => x && x.id === id);
          if (!p || p.retired) continue;
          const pf = Math.max(0, Number(p.followers) || 0);
          p.followers = squeeze(pf + Math.round((1200 + pf * 0.04) * share));
        }
      },
      board(delta) {
        state.boardPressure = Math.max(0, (Number(state.boardPressure) || 0) + delta);
      },
      money(n) {
        const f = fn("fmtMoney");
        try {
          return f ? f(n) : `$${Math.round(n).toLocaleString("en-US")}`;
        } catch (e) {
          return `$${n}`;
        }
      },
      date(d) {
        const f = fn("pressDate");
        try {
          return f ? f(d) : d;
        } catch (e) {
          return d;
        }
      },
      ordinal(n) {
        if (lang() === "de") return `${n}.`;
        const f = fn("ordinal");
        try {
          if (f) return f(n);
        } catch (e) {
          /* below */
        }
        const s = ["th", "st", "nd", "rd"];
        const v = n % 100;
        return n + (s[(v - 20) % 10] || s[v] || s[0]);
      },
    };
  }

  /** prize money in the career's money: real dollars, or the game's bigger "game money" scale */
  function moneyScale(state) {
    const real = fn("realMoney");
    if (real && real(state)) return 1;
    try {
      const big = gameEv && gameEv.PRIZE && gameEv.PRIZE.worlds && gameEv.PRIZE.worlds[0].money;
      const small = gameEv && gameEv.PRIZE_REAL && gameEv.PRIZE_REAL.worlds && gameEv.PRIZE_REAL.worlds[0].money;
      if (big > 0 && small > 0) return big / small;
    } catch (e) {
      /* default below */
    }
    return 100;
  }

  function env(state) {
    return {
      lib: engine.lib,
      fx: effects(state),
      bestOf: ctx.settings.get("series", state),
      bestOfFor: gameEv && typeof gameEv.bestOfFor === "function" ? (kind, stage, len) => gameEv.bestOfFor(kind, stage, len) : null,
      lcq: ctx.settings.get("lcq", state) !== false,
      prizes: ctx.settings.get("prizes", state) !== false,
      fame: ctx.settings.get("fame", state) !== false,
      board: ctx.settings.get("board", state) !== false,
      moneyScale: moneyScale(state),
    };
  }

  let busy = false;
  function run(state) {
    if (busy || !on(state) || !state.currentDate || !Array.isArray(state.teams)) return;
    busy = true;
    try {
      const done = EWC.progress(state, store.get(state), env(state));
      for (const ev of done) {
        ctx.log.info(`${ev.name} ${ev.season}: won by club ${ev.championId}`);
        // its winners earn "<event> Champion" (titles plugin; the game gives no title for it)
        try {
          const ts = ctx.services.has("titles") ? ctx.services.get("titles") : null;
          const t = ts && ev.championId != null ? ts.eventTitle("ewc", `${ev.season}`, `${ev.name} ${ev.season}`) : null;
          if (t) ts.awardTeam(state, ev.championId, t);
        } catch (e) {
          ctx.log.warn("EWC title: " + e.message);
        }
      }
    } catch (e) {
      ctx.log.error("EWC day failed:", e);
    } finally {
      busy = false;
    }
  }

  // ------------------------------------------------------------------ hooks into the game

  // the game's daily event pass (also run again and again while a day settles): our draws, results, fixtures
  if (ctx.hooks.has("league:progressEvents")) {
    ctx.hooks.after("league:progressEvents", (_result, args) => run(args[0]));
  } else ctx.log.error("game function progressEvents not found: the EWC cannot run");

  // the board's targets: the EWC title as a bonus target in its "continental" list
  if (ctx.hooks.has("engine:boardDetail")) {
    ctx.hooks.after("engine:boardDetail", (d, args) => {
      const state = args[0];
      if (!d || !d.continental || !Array.isArray(d.continental.events) || !on(state) || ctx.settings.get("board", state) === false) return d;
      try {
        const row = EWC.boardRow(state, store.get(state), say({ de: "Esports World Cup (Bonusziel)", en: "Esports World Cup (bonus target)" }));
        if (row) d.continental.events.push(row);
      } catch (e) {
        ctx.log.warn("board row:", e);
      }
      return d;
    });
  }

  // replays and arenas: the competition's name and a big stage for the EWC
  const fixtureMark = (f) => (f && f.rlcEvent && typeof f.rlcEvent === "object" ? f.rlcEvent : null);
  if (ctx.hooks.has("main:replayCompetition")) {
    ctx.hooks.after("main:replayCompetition", (name, args) => {
      const m = fixtureMark(args[0]);
      return m && m.name ? m.name : name;
    });
  }
  if (ctx.hooks.has("main:arenaPoolFor")) {
    ctx.hooks.after("main:arenaPoolFor", (pool, args) => {
      const m = fixtureMark(args[0]);
      return m && m.arena ? m.arena : pool;
    });
  }

  // the window: the EWC view and the calendar entries of every event plugin
  engine.addCalendar("ewc", (state) => (on(state) ? EWC.calendar(state, store.get(state)) : []));
  engine.addClubBusy("ewc", (state, teamId) => (on(state) ? EWC.clubBusy(store.get(state), teamId) : null));
  ctx.events.on("game:snapshot", ({ state, core }) => {
    if (!core || !core.plugins || !isManager(state)) return;
    try {
      const v = on(state) ? EWC.view(state, store.get(state), env(state)) : { off: true };
      v.calendar = engine.calendar(state);
      core.plugins[ctx.id] = v;
    } catch (e) {
      ctx.log.warn("EWC view:", e);
    }
  });
  ctx.actions.register("view", () => {
    const state = ctx.game.state();
    return on(state) ? EWC.view(state, store.get(state), env(state)) : null;
  });

  // switched off in a running career: its open EWC matches go too (played ones stay in the history)
  ctx.settings.onChange(({ key, value }) => {
    if (key !== "enabled" || value !== false) return;
    const state = ctx.game.state();
    if (!isManager(state) || !Array.isArray(state.fixtures)) return;
    const before = state.fixtures.length;
    state.fixtures = state.fixtures.filter((f) => !(f && !f.played && fixtureMark(f) && fixtureMark(f).owner === "ewc" && state.pendingMatch !== f.id));
    if (state.fixtures.length !== before) ctx.log.info(`EWC off: ${before - state.fixtures.length} open match(es) removed`);
  });
};
