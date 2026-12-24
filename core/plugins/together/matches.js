// @ts-check
"use strict";

/**
 * Matches in a career together. Everybody plays their own club's matches in their own Rocket League; the result goes
 * into the one world.
 *
 *   held(state, f, people)   a match of today that somebody who is here plays: the host's day does not simulate it
 *   leadOf(state, f, people) whose Rocket League it is played in, and who comes along
 *   lineup(ids, o)           the people who are here start; more than there is room for take turns
 *   resultOf(f)              what travels of a played match
 *   put(state, r, o)         the host puts it into the world, as the game does with its own (finishSimulatedSeries)
 *
 * people: Map of pid -> { pid, online }, the host's own user under `me`.
 */

const { byId, lineOf, seriesOf } = require("./world");

/** matches of nations and duels have other sides than clubs: they stay with the game */
const ours = (/** @type {any} */ f) => !!f && f.duelId == null && f.wcId == null && !f.kickoff;
/** an event of its own (a 1v1 or 2v2 cup ...) says who plays; @returns {Record<string, number[]> | null} by club */
const entered = (/** @type {any} */ f) => (f && f.rlcEvent && f.rlcEvent.owner && f.rlcEvent.lineups) || null;
/** a match of the whole club: whoever of its people is here plays */
const ofClubs = (/** @type {any} */ f) => ours(f) && !(f.rlcEvent && f.rlcEvent.owner);

/** a 1v1 or 2v2 duel of today that is the host's own: the game stops at it, though it is no match of a club */
function ownDuel(/** @type {any} */ s) {
  const mine = new Set(((s.duels && s.duels.sides) || []).filter((/** @type {any} */ x) => x && x.entry).map((/** @type {any} */ x) => Number(x.id)));
  return mine.size > 0 && (s.fixtures || []).some((/** @type {any} */ f) => f && !f.played && f.duelId != null && f.date === s.currentDate && (mine.has(Number(f.homeId)) || mine.has(Number(f.awayId))));
}

/** the people who are here and play in it: of one of the two clubs, or entered for the event @returns {{ pid: number, team: number }[]} */
function sides(/** @type {any} */ state, /** @type {any} */ f, /** @type {Map<number, any>} */ people) {
  const out = [];
  for (const h of people.values()) {
    if (!h.online) continue;
    const team = Number((byId(state.players, h.pid) || {}).teamId);
    if (team !== f.homeId && team !== f.awayId) continue;
    const list = entered(f);
    if (!list || (list[team] || []).map(Number).includes(Number(h.pid))) out.push({ pid: Number(h.pid), team });
  }
  return out;
}

/** @param {any} state @param {any} f @param {Map<number, any>} people @param {number} me the host's own player: their match is held by the game itself */
function held(state, f, people, me) {
  if (!ours(f) || f.played || f.date !== state.currentDate) return false;
  const club = Number((byId(state.players, me) || {}).teamId);
  if (f.homeId === club || f.awayId === club) return false;
  return sides(state, f, people).length > 0;
}

/** the matches of today that are still to be played by somebody (the host's own too) */
const openOf = (/** @type {any} */ state, /** @type {Map<number, any>} */ people) =>
  (state.fixtures || []).filter((/** @type {any} */ f) => ours(f) && !f.played && f.date === state.currentDate && sides(state, f, people).length > 0);

/**
 * Whose Rocket League the match runs in. The host of the career when it is their club's; else the
 * one who is longest in this career (the lowest player id). Everybody works it out the same way.
 */
function leadOf(/** @type {any} */ state, /** @type {any} */ f, /** @type {Map<number, any>} */ people, /** @type {number} */ host) {
  const all = sides(state, f, people);
  if (!all.length) return null;
  const rank = (/** @type {any} */ x) => (x.pid === Number(host) ? 0 : 1);
  all.sort((a, b) => rank(a) - rank(b) || a.pid - b.pid);
  return { pid: all[0].pid, with: all.slice(1).map((x) => x.pid) };
}

/**
 * Who starts: the people who are here first. More people than places: the ones who sat out the club's last match come
 * first, then who played the fewest of its last five.
 * @param {number[]} ids the game's line-up @param {{ people: number[], recent: any[], team: number, rating: (id: number) => number }} o recent: the club's last matches, newest first
 */
function lineup(ids, o) {
  if (!o.people.length || !ids.length) return ids;
  const played = o.recent.slice(0, 5).map((f) => new Set(lineOf(f, o.team)));
  const n = (/** @type {number} */ id) => played.filter((s) => s.has(id)).length;
  const last = (/** @type {number} */ id) => (played[0] && played[0].has(id) ? 1 : 0);
  const mine = o.people.slice().sort((a, b) => last(a) - last(b) || n(a) - n(b) || o.rating(b) - o.rating(a) || a - b);
  const first = o.people.length > ids.length ? mine : o.people;
  const rest = ids.filter((id) => !o.people.includes(id)).sort((a, b) => o.rating(b) - o.rating(a));
  // who the game put up keeps their place in the order, a person takes the weakest one's
  const team = new Set([...first.slice(0, ids.length), ...rest].slice(0, ids.length));
  const out = ids.filter((id) => team.delete(id));
  return [...out, ...team];
}

/** the last match of each of these clubs @param {any} state @param {Set<number>} teams @returns {Map<number, { id: number, us: number, them: number, opp: string, date: string }>} */
function lastOf(state, teams) {
  const out = new Map();
  const all = state.fixtures || [];
  for (let i = all.length - 1; i >= 0; i--) {
    const f = all[i];
    if (!f || !f.played || !ofClubs(f)) continue;
    for (const team of [f.homeId, f.awayId]) {
      if (!teams.has(team)) continue;
      const old = out.get(team);
      if (old && (old.date > f.date || (old.date === f.date && old.id > f.id))) continue;
      const { us, them } = seriesOf(f, team);
      out.set(team, { id: f.id, us, them, opp: String((byId(state.teams, team === f.homeId ? f.awayId : f.homeId) || {}).name || ""), date: f.date });
    }
  }
  return out;
}

const KEEP = ["bestOf", "overtime", "games", "homeWins", "awayWins", "homeGoals", "awayGoals", "scorerIds", "assistIds", "mvpId", "matchLength", "arena"];

/** a played match as it travels: without what is only one person's ("you", what the scoreboard file said) */
function resultOf(/** @type {any} */ f) {
  /** @type {any} */ const r = { id: f.id, homeId: f.homeId, awayId: f.awayId, date: f.date };
  for (const k of KEEP) if (f[k] !== undefined) r[k] = f[k];
  r.games = (f.games || []).map((/** @type {any} */ g) => (({ you, reported, ...x }) => x)(g));
  return r;
}

const int = (/** @type {any} */ v, /** @type {number} */ max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

/**
 * @param {any} state the host's career @param {any} r from resultOf
 * @param {{ by: number, league: any, rand: any, log?: (m: string, e?: any) => void }} o by: the player whose hub says so
 * @returns {{ ok: boolean, why?: string, fixture?: any }}
 */
function put(state, r, o) {
  const f = r && byId(state.fixtures, r.id);
  if (!f || !ours(f) || f.homeId !== r.homeId || f.awayId !== r.awayId) return { ok: false, why: "unknown" };
  if (f.played) return { ok: false, why: "played" };
  if (f.date > state.currentDate) return { ok: false, why: "date" };
  if (state.pendingMatch != null && Number(state.pendingMatch) === Number(f.id)) return { ok: false, why: "running" };
  const by = byId(state.players, o.by);
  if (!by || !sides(state, f, new Map([[by.id, { pid: by.id, online: true }]])).length) return { ok: false, why: "club" };
  const squads = new Set([...((byId(state.teams, f.homeId) || {}).playerIds || []), ...((byId(state.teams, f.awayId) || {}).playerIds || [])].map(Number));
  const who = (/** @type {any} */ v) => (Array.isArray(v) ? v.slice(0, 99).map(Number).map((x) => (squads.has(x) ? x : -1)) : []);
  const best = int(f.bestOf || r.bestOf || 5, 9) || 5;
  const games = (Array.isArray(r.games) ? r.games : []).slice(0, best).filter((/** @type {any} */ g) => g && int(g.homeGoals, 99) !== int(g.awayGoals, 99));
  const home = games.filter((/** @type {any} */ g) => int(g.homeGoals, 99) > int(g.awayGoals, 99)).length;
  const away = games.length - home;
  if (Math.max(home, away) !== Math.floor(best / 2) + 1 || home === away) return { ok: false, why: "unfinished" };

  // every line belongs to a player of its club, with numbers a game can have
  const clean = (/** @type {any[]} */ lines, /** @type {number} */ team) => {
    const ids = new Set((byId(state.teams, team) || {}).playerIds || []);
    return (Array.isArray(lines) ? lines : []).filter((l) => l && ids.has(Number(l.id))).slice(0, 4).map((l) => ({ id: Number(l.id), name: String((byId(state.players, l.id) || {}).name || ""), points: int(l.points, 9999), ...(l.demos != null ? { demos: int(l.demos, 99) } : {}), goals: int(l.goals, 60), assists: int(l.assists, 60), saves: int(l.saves, 60), shots: int(l.shots, 99) }));
  };
  f.bestOf = best;
  const some = (/** @type {any} */ g) => Object.fromEntries(["homeShots", "awayShots", "homeSaves", "awaySaves"].map((k) => [k, int(g[k], 199)]));
  f.games = games.map((/** @type {any} */ g) => ({ ...some(g), ...(g.simulated ? { simulated: true } : {}), ...(g.measured ? { measured: true } : {}), homeScorers: who(g.homeScorers), awayScorers: who(g.awayScorers), homeGoals: int(g.homeGoals, 99), awayGoals: int(g.awayGoals, 99), overtime: !!g.overtime, homeLines: clean(g.homeLines, f.homeId), awayLines: clean(g.awayLines, f.awayId) }));
  f.homeWins = home;
  f.awayWins = away;
  f.homeGoals = f.games.reduce((/** @type {number} */ n, /** @type {any} */ g) => n + g.homeGoals, 0);
  f.awayGoals = f.games.reduce((/** @type {number} */ n, /** @type {any} */ g) => n + g.awayGoals, 0);
  f.overtime = f.games.some((/** @type {any} */ g) => g.overtime);
  const known = new Set([...((byId(state.teams, f.homeId) || {}).playerIds || []), ...((byId(state.teams, f.awayId) || {}).playerIds || [])]);
  const ids = (/** @type {any} */ v) => (Array.isArray(v) ? v.map(Number).map((x) => (known.has(x) ? x : -1)).slice(0, 200) : []);
  f.scorerIds = ids(r.scorerIds);
  f.assistIds = ids(r.assistIds);

  const run = (/** @type {string} */ name, /** @type {any[]} */ ...a) => {
    const fn = o.league[name];
    if (typeof fn !== "function") return undefined;
    try {
      return fn(state, ...a);
    } catch (e) {
      if (o.log) o.log(`a friend's match: ${name}`, e);
      return undefined;
    }
  };
  // the season's numbers of everybody in it
  for (const g of f.games)
    for (const l of [...g.homeLines, ...g.awayLines]) {
      const p = byId(state.players, l.id);
      if (!p || !p.season) continue;
      p.season.games = (p.season.games || 0) + 1;
      for (const k of ["goals", "assists", "saves", "shots"]) p.season[k] = (p.season[k] || 0) + l[k];
    }
  const lines = { home: lineOf(f, f.homeId), away: lineOf(f, f.awayId) };
  const won = home > away;
  run("applySeriesResult", lines.home, won);
  run("applySeriesResult", lines.away, !won);
  f.mvpId = known.has(Number(r.mvpId)) ? Number(r.mvpId) : -1;
  const mvp = byId(state.players, f.mvpId);
  if (mvp && mvp.season) mvp.season.mvps = (mvp.season.mvps || 0) + 1;
  f.played = true;
  delete f.simmingGames;
  run("applyMatchMorale", byId(state.teams, f.homeId), lines.home, won, o.rand);
  run("applyMatchMorale", byId(state.teams, f.awayId), lines.away, !won, o.rand);
  run("closeSeriesTalks", f, o.rand);
  run("newsResult", o.rand, f);
  run("socialAfterMatch", o.rand, f);
  // the next round of the same day, when this was the match it waited for
  if (!run("processDueFixtures", o.rand)) run("settleToday", o.rand);
  return { ok: true, fixture: f };
}

module.exports = { lastOf, ownDuel, ours, ofClubs, sides, held, openOf, leadOf, lineup, resultOf, put, seriesOf };
