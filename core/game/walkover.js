// @ts-check
"use strict";

/**
 * A match against nobody. The game gives every goal of a simulated match to a player of the team that scored. A team
 * without a player (its club was closed, or it was the free agent's own team and that is gone since he signed) has
 * nobody to give it to: the game breaks there, on the same day again and again, and the career cannot go on.
 * Such a team does not turn up: the other one wins without a game (`walkover` on the match, no goals, nobody's
 * stats). That also gets a career going again that is already stuck on such a day.
 */

/** @param {any} k the kernel @param {(name: string) => any} league a function of the engine, as it is now @param {any} log */
function guardWalkovers(k, league, log) {
  const has = (/** @type {string} */ id) => k.ensureHook(id);
  if (!["teamById", "playerById", "lineupFor"].every((n) => typeof league(n) === "function")) return false;
  if (!has("league:simulateFixture")) return false;

  const canPlay = (/** @type {any} */ state, /** @type {any} */ f, /** @type {any} */ id) => {
    const team = league("teamById")(state, id);
    if (!team) return false;
    const ids = league("lineupFor")(state, team, f);
    return !Array.isArray(ids) || ids.some((x) => !!league("playerById")(state, x));
  };
  /** a side that cannot play: the match is over (true), else nothing happens. Never throws. */
  const settle = (/** @type {any} */ state, /** @type {any} */ f) => {
    try {
      if (!state || !f || f.played || state.pendingMatch === f.id) return false;
      const home = canPlay(state, f, f.homeId);
      const away = canPlay(state, f, f.awayId);
      if (home && away) return false;
      const need = Math.floor((Number(f.bestOf) || 5) / 2) + 1;
      const homeWon = home || !away;
      // what a day that broke off in the middle left on the match is not a result
      Object.assign(f, { games: [], scorerIds: [], assistIds: [], homeGoals: 0, awayGoals: 0, overtime: false, mvpId: -1 });
      Object.assign(f, { homeWins: homeWon ? need : 0, awayWins: homeWon ? 0 : need, played: true, userPlayed: false, walkover: true });
      delete f.simmingGames;
      log.info(`match ${f.id} on ${f.date} (${f.homeId}-${f.awayId}): ${home || away ? "one team has" : "both teams have"} no players, ${homeWon ? f.homeId : f.awayId} wins without a game`);
      return true;
    } catch (e) {
      log.warn("walkover:", e);
      return false;
    }
  };

  // innermost: a plugin that plays a match its own way comes first
  k.hooks.around("league:simulateFixture", "core", (/** @type {Function} */ next, /** @type {any[]} */ ...args) => (settle(args[0], args[1]) ? undefined : next(...args)), { priority: -1e6 });
  // the user's own match against nobody: nothing to play, the day goes on
  if (has("league:processDueFixtures"))
    k.hooks.before("league:processDueFixtures", "core", (/** @type {any} */ state) => {
      if (!state || !Array.isArray(state.fixtures)) return;
      const teams = new Set((state.teams || []).map((/** @type {any} */ t) => t.id));
      for (const f of state.fixtures) {
        if (!f || f.played || f.date > state.currentDate || (teams.has(f.homeId) && teams.has(f.awayId))) continue;
        settle(state, f); // (national and duel teams are not in state.teams: settle asks the game)
      }
    }, { priority: 1e6 });
  return true;
}

module.exports = { guardWalkovers };
