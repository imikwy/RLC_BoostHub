"use strict";

const N = require("./logic");

/**
 * National teams (main process): real players of nations the game has no roster for (nations.json), as players of
 * every career: free agents with their nation, made with the game's own makePlayer (like any other player, they
 * can be signed, play ranked, go to tournaments). Each nation's team is registered the game's way (league
 * nationTeamFor), so the tournament creator's World Cup can field it; the game's own World Cup picks its field by
 * the players' strength as always. Added once per player: someone who retired stays retired.
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({ version: 1, defaults: () => ({ added: {} }) });
  const on = () => {
    try {
      return ctx.settings.get("enabled") !== false;
    } catch (e) {
      return true;
    }
  };
  const safe = (what, run, fallback) => {
    try {
      return run();
    } catch (e) {
      ctx.log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const league = (name) => {
    try {
      const f = ctx.game.get("league", name);
      return typeof f === "function" ? f : null;
    } catch (e) {
      return null;
    }
  };
  let list = null;
  const data = () => {
    if (list) return list;
    list = N.read(safe("nations.json", () => require("./nations.json"), null));
    for (const w of list.warnings) ctx.log.warn(`nations.json: ${w}`);
    return list;
  };
  const isCareer = (state) => !!state && Array.isArray(state.players) && ctx.game.runsFor(state);

  function ensure(state) {
    if (!on() || !isCareer(state) || state.historical) return 0; // (RLCS History has the people of its own time and no World Cup)
    const make = league("makePlayer");
    if (!make) return 0;
    const d = store.get(state);
    if (!d.added || typeof d.added !== "object") d.added = {};
    const want = N.missing(state.players, data().players).filter((x) => d.added[x.key] == null);
    const usedFn = league("usedNamesSet");
    const used = want.length ? (usedFn ? safe("usedNamesSet", () => usedFn(state), new Set()) : new Set(state.players.map((p) => p && p.name))) : null;
    let n = 0;
    for (const x of want) {
      const rand = ctx.career.rand(`nations:${x.key}`);
      const id = state.players.reduce((max, p) => Math.max(max, Number(p && p.id) || 0), 0) + 1;
      const p = safe("makePlayer", () => make(rand, used, { id, teamId: -1, age: x.age, rating: x.rating, name: x.name, nation: x.nation }), null);
      if (!p || typeof p !== "object") continue;
      p.name = x.name;
      p.nation = x.nation;
      p.home = x.home;
      p.potential = Math.max(Number(p.potential) || x.rating, x.rating);
      p.followers = Math.max(Number(p.followers) || 0, x.followers);
      p.rlcNation = x.key;
      if (used && typeof used.add === "function") used.add(x.name);
      state.players.push(p);
      d.added[x.key] = id;
      n++;
    }
    // the nation's team, the game's way (it makes one only once)
    const team = league("nationTeamFor");
    if (team) for (const nation of data().nations) safe("nationTeamFor", () => team(state, nation), null);
    if (n) ctx.log.info(`nations: ${n} player(s) joined the career as free agents`);
    return n;
  }
  ctx.events.on("game:career-loaded", ({ state }) => safe("nations", () => ensure(state)));
  ctx.events.on("game:day-advanced", ({ state }) => safe("nations", () => ensure(state)));

  return { _internal: { ensure, data } };
};
