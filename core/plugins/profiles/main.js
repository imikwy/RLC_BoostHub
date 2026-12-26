"use strict";

const H = require("./history");
const archive = require("../archives/lib");

/**
 * Profiles (main process): writes down who moves where and for how much, and everybody's rating as a season begins,
 * and answers the window's question for one player or club (history.js does the work).
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({ version: 1, defaults: H.defaults });
  const safe = (what, fn, or) => {
    try {
      return fn();
    } catch (e) {
      ctx.log.warn(`${what}:`, e);
      return or;
    }
  };
  const tick = (state) =>
    H.isCareer(state)
      ? safe(
          "history",
          () => {
            const data = H.sync(state, store.get(state));
            if ((state.seasonHistory || []).some((h) => h && h.season !== state.season && !(data.past || {})[h.season])) H.keepPast(state, data, seasonsOf(state));
            return data;
          },
          null
        )
      : null;

  ctx.events.on("game:career-loaded", ({ state }) => tick(state));
  ctx.events.on("game:day-advanced", ({ state }) => tick(state));

  // every transfer goes through this one function of the game, ours too
  try {
    ctx.hooks.around("league:completeTransfer", (next, ...args) => {
      const [state, p, , to, fee] = args;
      const ok = H.isCareer(state) && p && p.id != null;
      const data = ok ? safe("history", () => (store.get(state).since == null ? H.sync(state, store.get(state)) : store.get(state)), null) : null;
      const was = ok ? H.clubNow(p) : null;
      const out = next(...args);
      if (data) safe("transfer", () => H.transfer(state, data, p, was, to, fee || 0), null);
      return out;
    });
  } catch (e) {
    ctx.log.warn("game part not found: completeTransfer (moves have no fee)");
  }

  // ---- the seasons as the archive shapes them; a finished one never changes

  let shaped = new Map();
  let shapedFor = null;
  function seasonsOf(state) {
    const tour = ctx.services.has("tournaments") ? ctx.services.get("tournaments") : null;
    const done = tour && typeof tour.finished === "function" ? safe("tournaments", () => tour.finished(state), []) || [] : [];
    const tours = { list: [], archive: done.map((t) => ({ ...t, status: "done", circuit: t.tier === "own" || t.tier === "region" ? null : { tier: t.tier, short: t.short }, ai: t.tier === "region", result: { placings: t.placings } })) };
    const played = (state.fixtures || []).reduce((n, f) => n + (f && f.played ? 1 : 0), 0);
    const key = [state.season, state.currentDate, played, (state.seasonHistory || []).length, done.length].join("|");
    if (!shapedFor || shapedFor.state !== state || shapedFor.key !== key) {
      const keep = shapedFor && shapedFor.state === state && shapedFor.tours === done.length && shapedFor.season === state.season ? [...shaped].filter(([n]) => n !== state.season) : [];
      shaped = new Map(keep);
      shapedFor = { state, key, season: state.season, tours: done.length };
    }
    return (n) => {
      if (!shaped.has(n)) shaped.set(n, safe(`season ${n}`, () => archive.season(state, n, tours), null));
      return shaped.get(n);
    };
  }
  function ask(what, id) {
    const state = ctx.game.state();
    const data = tick(state);
    if (!data || id == null || !Number.isFinite(Number(id))) return null;
    const past = ctx.services.has("historical-career") ? ctx.services.get("historical-career") : null;
    const opts = { season: seasonsOf(state), typeOf: past && past.typeOf, label: past && past.label ? (n) => past.label(state, n) : undefined };
    return what === "team" ? H.team(state, data, Number(id), opts) : H.player(state, data, Number(id), opts);
  }

  ctx.actions.register("player", (q) => ask("player", q && q.id));
  ctx.actions.register("team", (q) => ask("team", q && q.id));
};
