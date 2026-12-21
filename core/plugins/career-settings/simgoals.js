// @ts-check
"use strict";

/**
 * Fewer goals in simulated games, like the RLCS (players' feedback: "in even matchups you rarely see shutouts, and
 * you regularly see games where both teams score 3+ goals each").
 *
 * The game plays a simulated game with its match model (engine/sim-model.js rates(): goals of each side as a Poisson
 * rate). Its goal total was fitted on the community bots' own matches: about 6.3 goals in five minutes when both sides
 * are even. Bots score more than pros: in the RLCS a team scores about 2.5 goals a game. So the rates are scaled to
 * that: with 2.5 a side, a shutout comes in about one game of six (8 % for each side), and both sides score 3 or
 * more in about one game of five (before: 37 %, and a shutout in one of twelve). Everything that asks the model gets
 * the same rates: whole simulated games, "Sim the rest", the win chances.
 *
 * Who wins (fair()): fewer goals alone mean more luck, so the favourite's share is raised until he wins as often as
 * with the game's own goals. And the game's bot scale is nearly level between 75 and 82: two players far apart in
 * rating can land almost level on it (a 99 kept losing simulated games to 85s). So the better side wins at least as
 * often as the rating gap says: ten to one per POINTS rating points, the same as in ranked's quick simulation.
 */

/** the game's goals in five minutes between even sides (sim-model.json total.base) */
const GAME_EVEN_TOTAL = 6.304;
/** the RLCS: about 2.5 goals a team in a game */
const REAL_EVEN_TOTAL = 5.0;
const FACTOR = REAL_EVEN_TOTAL / GAME_EVEN_TOTAL;

/** the setting's values: "real" (the default) scales, "game" leaves the game's model alone */
const MODES = ["real", "game"];

/**
 * The game's rates, scaled. r: { home, away, share, gap } from simModel.rates.
 * @param {any} r @param {string} mode
 */
function scale(r, mode) {
  if (mode === "game" || !r || typeof r !== "object" || !Number.isFinite(r.home) || !Number.isFinite(r.away)) return r;
  return { ...r, home: r.home * FACTOR, away: r.away * FACTOR };
}

const POINTS = 14.7;
const pmf = (/** @type {number} */ l) => {
  const p = [Math.exp(-l)];
  for (let k = 1; k <= 24; k++) p.push((p[k - 1] * l) / k);
  return p;
};
/** the chance that the side with rate a beats the one with rate b; `share`: its overtime chance */
function winChance(/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ share) {
  const pa = pmf(a);
  const pb = pmf(b);
  let win = 0;
  let below = 0;
  for (let k = 0; k < pa.length; k++) {
    win += pa[k] * (below + pb[k] * share);
    below += pb[k];
  }
  return win;
}
/** the least chance of the better side, `gap` rating points ahead */
const leastChance = (/** @type {number} */ gap) => 1 / (1 + Math.pow(10, -Math.abs(gap) / POINTS));

/**
 * The scaled rates with the favourite as likely as he should be. `before`: the game's rates; `after`: scale()'s;
 * `gap`: the rating points the home side is ahead (null: not known, then only the game's own odds are kept).
 * @param {any} before @param {any} after @param {number|null} gap
 */
function fair(before, after, gap) {
  if (!after || after === before || !Number.isFinite(after.home) || !Number.isFinite(after.away)) return after;
  const total = after.home + after.away;
  if (!(total > 0)) return after;
  const ot = Number.isFinite(before.share) ? before.share : before.home / (before.home + before.away);
  let want = winChance(before.home, before.away, ot);
  if (Number.isFinite(gap) && gap !== 0) want = Number(gap) > 0 ? Math.max(want, leastChance(Number(gap))) : Math.min(want, 1 - leastChance(Number(gap)));
  want = Math.max(0.01, Math.min(0.99, want));
  let lo = 0.01;
  let hi = 0.99;
  for (let i = 0; i < 22; i++) {
    const s = (lo + hi) / 2;
    if (winChance(total * s, total * (1 - s), s) < want) lo = s;
    else hi = s;
  }
  const s = (lo + hi) / 2;
  return { ...after, home: total * s, away: total * (1 - s), share: s };
}

module.exports = { scale, fair, winChance, leastChance, POINTS, FACTOR, MODES, GAME_EVEN_TOTAL, REAL_EVEN_TOTAL };
