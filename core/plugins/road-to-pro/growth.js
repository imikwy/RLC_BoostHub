"use strict";

/**
 * What a won series does for the player's own rating on the Road.
 *
 * In a club the game itself lets every won series raise the user's rating (league.js adjustUserStrength:
 * 0.35 + 0.12 for each goal and assist, times how much a point is worth at his rating). A Road match is not one of
 * the club's, so that function stays out of it, and training was the only way up. Here the same sum counts, as XP
 * through the game's grantXp (1000 XP are one step of that sum), with two differences:
 *   - a series counts by what it is worth: a community cup or a 6Mans series far less than an RLCS one;
 *   - a week brings as much as two full series at most, about what a club plays. Cups run every day here.
 * A lost series takes nothing away, as in every player career.
 */

const WEIGHT = { G: 0.15, D: 0.3, C: 0.45, B: 0.6, A: 0.8, S: 1 };
const SIX = 0.15;
const TRIAL = 0.3;
/** full series a week */
const WEEK = 2;
const XP = { won: 350, each: 120, most: 8 };

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** the Monday of a date's week */
function weekOf(date) {
  const d = new Date(String(date).slice(0, 10) + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** what a series is worth: kind "cup" | "six" | "trial", the cup's tier */
const weightOf = (kind, tier) => (kind === "six" ? SIX : kind === "trial" ? TRIAL : WEIGHT[tier] || WEIGHT.G);

/** takes the series out of what is left of the week (r.growth) and returns how much of it counts */
function take(r, date, weight) {
  const week = weekOf(date);
  const g = r.growth && r.growth.week === week ? r.growth : (r.growth = { week, used: 0 });
  const got = Math.max(0, Math.min(weight, WEEK - num(g.used)));
  g.used = Math.round((num(g.used) + got) * 1000) / 1000;
  return got;
}

/** the player's goals and assists per game: the games' own { goals, assists } of him; simulated games have none */
function perGame(games) {
  const own = (games || []).filter(Boolean);
  return own.length ? own.reduce((s, g) => s + num(g.goals) + num(g.assists), 0) / own.length : 0;
}

const xpFor = (weight, each) => Math.round(weight * (XP.won + XP.each * Math.max(0, Math.min(XP.most, num(each)))));

module.exports = { WEIGHT, SIX, TRIAL, WEEK, weekOf, weightOf, take, perGame, xpFor };
