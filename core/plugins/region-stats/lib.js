"use strict";

/**
 * World stats: every player of every region on one leaderboard. Pure functions over the game's career state
 * (the window's S.career or the main process state). Nothing is ever written.
 *
 * Where the numbers come from:
 *   players[].season / .career     the game's own lines. It keeps them for the user's region and the
 *                                  international events only (it plays those games one by one).
 *   regionEvents (and seasonHistory[].regionEvents)
 *                                  the other regions' events. The game plays them as series results only
 *                                  (who won, 3-1), without goals, saves or a lineup per game.
 *
 * For those series this file estimates a line per player: fixed (the same series always gives the same numbers,
 * seeded by season, event and series), from the real result, the players' ratings and the per-game averages of
 * the games the game did play. Real and estimated numbers are kept apart, so the page can mark estimates and the
 * player can turn them off.
 *
 * Runs in the game window (ui.js reads it from ctx.regionStatsLib), in main.js and in Node (tests).
 */

const STATS = ["games", "wins", "losses", "goals", "assists", "saves", "shots", "mvps"];
const BOARD_STATS = ["goals", "assists", "saves", "shots", "mvps", "games", "wins"];

/** per-game averages of one team in one game, when the save has too few real games to learn them */
const DEFAULT_CALIB = { winG: 4.0, loseG: 1.9, shotsW: 10, shotsL: 8, savesW: 4.3, savesL: 4, assist: 0.6, games: 0 };
/** real games needed before the save's own averages are used */
const CALIB_MIN_GAMES = 30;

const num = (x) => Number(x) || 0;
const list = (x) => (Array.isArray(x) ? x : x && typeof x === "object" ? Object.values(x) : []);
const cmp = (a, b) => (String(a || "") < String(b || "") ? -1 : String(a || "") > String(b || "") ? 1 : 0);
const yearOf = (d) => Number(String(d || "").slice(0, 4)) || null;
const zero = () => ({ games: 0, wins: 0, losses: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0 });

function addInto(a, b) {
  if (!b) return a;
  for (const k of STATS) a[k] += num(b[k]);
  return a;
}
function sum(...xs) {
  const out = zero();
  for (const x of xs) addInto(out, x);
  return out;
}

// ------------------------------------------------------------------ fixed random numbers

/** a 32-bit hash of a text (the seed of one series) */
function hash(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}
/** numbers 0..1 from a seed: the same key gives the same numbers */
function rng(key) {
  let a = hash(String(key));
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function poisson(r, mean) {
  if (!(mean > 0)) return 0;
  const L = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= r();
  } while (p > L && k < 50);
  return k - 1;
}
/** an index picked by weight */
function pickW(r, weights) {
  let total = 0;
  for (const w of weights) total += w;
  let x = r() * total;
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i];
    if (x < 0) return i;
  }
  return weights.length - 1;
}

// ------------------------------------------------------------------ seasons

/** the first day of the season being played: its first event */
function currentStart(state) {
  const days = list(state.events).map((e) => e && e.startDate).filter(Boolean).sort();
  return days[0] || state.startDate || state.currentDate || "";
}

/** "2025/26" from the first and last day of a season */
function yearsOf(start, end) {
  const a = yearOf(start);
  const b = yearOf(end);
  if (!a) return "";
  return b && b !== a ? `${a}/${String(b).slice(2)}` : String(a);
}

/** every season of the save, oldest first, in one shape */
function seasons(state) {
  const out = [];
  for (const h of list(state.seasonHistory)) {
    if (!h || h.season == null || h.season === state.season) continue;
    out.push({
      season: h.season,
      current: false,
      label: yearsOf(h.startDate, h.endDate) || String(h.season),
      userRegion: h.userRegion || state.userRegion,
      teams: list(h.teams).filter((t) => t && !t.duelSide && !t.national),
      players: list(h.players),
      regionEvents: h.regionEvents || {},
      fixtures: list(h.fixtures),
    });
  }
  out.sort((a, b) => a.season - b.season);
  const start = currentStart(state);
  const ends = list(state.events).map((e) => e && e.endDate).filter(Boolean).sort();
  const regionEvents = {};
  for (const [r, evs] of Object.entries(state.regionEvents || {})) regionEvents[r] = list(evs).filter((e) => e && (!start || !e.startDate || cmp(e.startDate, start) >= 0));
  out.push({
    season: state.season,
    current: true,
    label: yearsOf(start, ends[ends.length - 1] || state.currentDate) || String(state.season),
    userRegion: state.userRegion,
    teams: list(state.teams).filter((t) => t && !t.duelSide && !t.national),
    players: list(state.players),
    regionEvents,
    fixtures: list(state.fixtures),
  });
  return out;
}

// ------------------------------------------------------------------ calibration

/** per-game averages of one team, from every 3v3 game the game played with full lines (all seasons) */
function calibrate(all) {
  let n = 0;
  const c = { winG: 0, loseG: 0, shotsW: 0, shotsL: 0, savesW: 0, savesL: 0 };
  let goals = 0;
  let assists = 0;
  for (const s of all) {
    for (const f of s.fixtures) {
      if (!f || f.played !== true || f.duelId != null || f.wcId != null || f.mode != null) continue;
      for (const g of list(f.games)) {
        const hg = num(g.homeGoals);
        const ag = num(g.awayGoals);
        if (hg === ag) continue;
        const home = hg > ag;
        n++;
        c.winG += home ? hg : ag;
        c.loseG += home ? ag : hg;
        c.shotsW += num(home ? g.homeShots : g.awayShots);
        c.shotsL += num(home ? g.awayShots : g.homeShots);
        c.savesW += num(home ? g.homeSaves : g.awaySaves);
        c.savesL += num(home ? g.awaySaves : g.homeSaves);
        for (const l of list(g.homeLines).concat(list(g.awayLines))) {
          goals += num(l && l.goals);
          assists += num(l && l.assists);
        }
      }
    }
  }
  if (n < CALIB_MIN_GAMES) return { ...DEFAULT_CALIB, games: n };
  const out = { games: n, assist: goals ? Math.min(0.9, assists / goals) : DEFAULT_CALIB.assist };
  for (const k of Object.keys(c)) out[k] = Math.round((c[k] / n) * 100) / 100;
  if (!(out.winG > out.loseG)) out.winG = out.loseG + 1.5;
  return out;
}

// ------------------------------------------------------------------ one estimated series

/**
 * Lines for the players of both sides of one series the game played as a result only.
 * @param {() => number} r          fixed random numbers of this series
 * @param {{id:number,rating:number}[]} a  the lineup of the side that won `aWins` games
 * @param {{id:number,rating:number}[]} b
 * @returns {Map<number, object>}   player id -> line (games, wins, losses, goals, assists, saves, shots, mvps)
 */
function simSeries(r, a, b, aWins, bWins, calib) {
  const lines = new Map();
  for (const p of a.concat(b)) lines.set(p.id, zero());
  const weights = (side) => {
    const avg = side.reduce((s, p) => s + num(p.rating), 0) / Math.max(1, side.length);
    return side.map((p) => Math.exp((num(p.rating) - avg) / 9));
  };
  const wa = weights(a);
  const wb = weights(b);
  // saves spread more evenly than goals
  const sa = wa.map((w) => Math.sqrt(w));
  const sb = wb.map((w) => Math.sqrt(w));
  const points = new Map();
  const add = (id, k, v) => {
    lines.get(id)[k] += v;
    points.set(id, (points.get(id) || 0) + v * { goals: 100, assists: 50, saves: 50, shots: 10 }[k]);
  };
  const play = (side, w, sw, goals, shots, saves) => {
    if (!side.length) return;
    for (let i = 0; i < goals; i++) {
      const s = pickW(r, w);
      add(side[s].id, "goals", 1);
      add(side[s].id, "shots", 1);
      if (side.length > 1 && r() < calib.assist) {
        const others = w.map((x, j) => (j === s ? 0 : x));
        add(side[pickW(r, others)].id, "assists", 1);
      }
    }
    for (let i = goals; i < shots; i++) add(side[pickW(r, w)].id, "shots", 1);
    for (let i = 0; i < saves; i++) add(side[pickW(r, sw)].id, "saves", 1);
  };
  const order = [];
  for (let i = 0; i < aWins; i++) order.push("a");
  for (let i = 0; i < bWins; i++) order.push("b");
  for (const won of order) {
    const lose = poisson(r, calib.loseG);
    const win = lose + 1 + poisson(r, Math.max(0, calib.winG - calib.loseG - 1));
    const shotsW = Math.max(win, poisson(r, calib.shotsW));
    const shotsL = Math.max(lose, poisson(r, calib.shotsL));
    const savesW = poisson(r, calib.savesW);
    const savesL = poisson(r, calib.savesL);
    if (won === "a") {
      play(a, wa, sa, win, shotsW, savesW);
      play(b, wb, sb, lose, shotsL, savesL);
    } else {
      play(b, wb, sb, win, shotsW, savesW);
      play(a, wa, sa, lose, shotsL, savesL);
    }
  }
  const games = aWins + bWins;
  const aWon = aWins > bWins;
  for (const p of a) Object.assign(lines.get(p.id), { games, wins: aWon ? 1 : 0, losses: aWon ? 0 : 1 });
  for (const p of b) Object.assign(lines.get(p.id), { games, wins: aWon ? 0 : 1, losses: aWon ? 1 : 0 });
  // the series MVP: the winners' best by points (the rating breaks a tie)
  const winners = aWon ? a : b;
  if (winners.length && games) {
    const best = winners.slice().sort((x, y) => (points.get(y.id) || 0) - (points.get(x.id) || 0) || num(y.rating) - num(x.rating) || x.id - y.id)[0];
    lines.get(best.id).mvps = 1;
  }
  return lines;
}

/** the three who play for a team: its lineup, else its first three players */
function lineupOf(team, byId) {
  const ids = Array.isArray(team.lineup) && team.lineup.length ? team.lineup : list(team.playerIds).slice(0, 3);
  return ids.map((id) => byId.get(id)).filter(Boolean).map((p) => ({ id: p.id, rating: num(p.rating) }));
}

/** estimated lines of one season: player id -> totals of every result-only series of the other regions */
function estimateSeason(s, calib) {
  const out = new Map();
  const teams = new Map(s.teams.map((t) => [t.id, t]));
  const players = new Map(s.players.filter(Boolean).map((p) => [p.id, p]));
  for (const [region, evs] of Object.entries(s.regionEvents || {})) {
    if (region === s.userRegion) continue;
    for (const e of list(evs)) {
      if (!e || !e.kind || e.mode || e.international) continue;
      for (const sl of list(e.slots)) {
        if (!sl || sl.winner == null || sl.teamA == null || sl.teamB == null) continue;
        const ta = teams.get(sl.teamA);
        const tb = teams.get(sl.teamB);
        if (!ta || !tb) continue;
        const w = num(sl.winsW);
        const l = num(sl.winsL);
        if (!w && !l) continue;
        const aWon = sl.winner === sl.teamA;
        const a = lineupOf(ta, players);
        const b = lineupOf(tb, players);
        if (!a.length && !b.length) continue;
        const r = rng(`${s.season}:${e.id}:${sl.id}`);
        const lines = simSeries(r, a, b, aWon ? w : l, aWon ? l : w, calib);
        for (const [id, line] of lines) out.set(id, addInto(out.get(id) || zero(), line));
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ regions of people

/** where a player belongs: the club's region, else the last club's, else home or nationality */
function regionResolver(state, all, opts) {
  const lastTeam = new Map();
  // newest season first: the first club found is the last one
  for (const s of all.slice().reverse()) {
    for (const t of s.teams) for (const id of list(t.playerIds)) if (!lastTeam.has(id) && t.region) lastTeam.set(id, { id: t.id, region: t.region });
  }
  const regionOf = opts && typeof opts.regionOf === "function" ? opts.regionOf : null;
  const known = new Set(list(state.regions).map((r) => r && r.id));
  return (p, team) => {
    if (team && team.region) return team.region;
    const last = lastTeam.get(p.id);
    if (last) return last.region;
    if (p.home && known.has(p.home)) return p.home;
    if (regionOf && p.nation) {
      const r = regionOf(p.nation);
      if (r && known.has(r)) return r;
    }
    return null;
  };
}

// ------------------------------------------------------------------ the whole world

/**
 * Every player with their numbers.
 * @param {object} state  the career
 * @param {{ estimate?: boolean, regionOf?: (nation: string) => string|null }} [opts]
 */
function compute(state, opts) {
  const o = opts || {};
  // (a career through the recorded RLCS plays every region game by game: nothing to estimate)
  const estimate = o.estimate !== false && !state.historical;
  const all = seasons(state);
  const calib = calibrate(all);
  const cur = all[all.length - 1];
  const est = new Map(); // season -> Map(pid -> line)
  if (estimate) for (const s of all) est.set(s.season, estimateSeason(s, calib));
  const teams = new Map(list(state.teams).filter((t) => t && !t.duelSide && !t.national).map((t) => [t.id, t]));
  const regionOfPlayer = regionResolver(state, all, o);
  const hist = all.filter((s) => !s.current).map((s) => ({ s, byId: new Map(s.players.filter(Boolean).map((p) => [p.id, p])) }));

  const players = [];
  for (const p of list(state.players)) {
    if (!p || p.id == null) continue;
    const team = teams.get(p.teamId) || null;
    const years = [];
    for (const { s, byId } of hist) {
      const hp = byId.get(p.id);
      const e = est.get(s.season) && est.get(s.season).get(p.id);
      if (!hp && !e) continue;
      const real = sum(hp && hp.season);
      if (!real.games && !e) continue;
      years.push({ season: s.season, label: s.label, real, est: e ? sum(e) : zero() });
    }
    const curEst = est.get(cur.season) && est.get(cur.season).get(p.id);
    const realSeason = sum(p.season);
    if (realSeason.games || curEst) years.push({ season: cur.season, label: cur.label, current: true, real: realSeason, est: curEst ? sum(curEst) : zero() });
    const estCareer = zero();
    for (const y of years) addInto(estCareer, y.est);
    const realCareer = sum(p.career, p.season);
    players.push({
      id: p.id,
      name: String(p.name || "?"),
      nation: p.nation || "",
      age: p.age != null ? num(p.age) : null,
      rating: p.rating != null ? Math.round(num(p.rating)) : null,
      retired: !!p.retired,
      free: !p.retired && !team,
      isUser: !!p.isUser || p.id === state.userPlayerId,
      teamId: team ? team.id : null,
      region: regionOfPlayer(p, team),
      titles: list(p.titles).filter((t) => t && t.k),
      season: sum(realSeason, curEst),
      career: sum(realCareer, estCareer),
      estSeason: curEst ? num(curEst.games) : 0,
      estCareer: estCareer.games,
      years,
    });
  }
  const regions = list(state.regions)
    .filter((r) => r && r.id)
    .map((r) => {
      const ps = players.filter((p) => p.region === r.id);
      return {
        id: r.id,
        name: r.name || r.id.toUpperCase(),
        short: r.short || r.id.toUpperCase(),
        teams: [...teams.values()].filter((t) => t.region === r.id).length,
        active: ps.filter((p) => !p.retired && !p.free).length,
        free: ps.filter((p) => p.free).length,
        retired: ps.filter((p) => p.retired).length,
        estimated: estimate && r.id !== state.userRegion,
      };
    });
  const teamInfo = {};
  for (const t of teams.values()) teamInfo[t.id] = { id: t.id, name: t.name || "?", abbrev: t.abbrev || "", logo: t.logo || null, region: t.region || null };
  return {
    season: state.season,
    seasonLabel: cur.label,
    userRegion: state.userRegion,
    userPlayerId: state.userPlayerId,
    userTeamId: state.userTeamId,
    estimate,
    calib,
    regions,
    teams: teamInfo,
    players,
    unknownRegion: players.filter((p) => !p.region).length,
  };
}

// ------------------------------------------------------------------ boards

/** the least games a player needs to be ranked per game: a third of the most anyone played, at least 3 */
function minGamesOf(rows) {
  let most = 0;
  for (const r of rows) if (r.games > most) most = r.games;
  return Math.max(3, Math.ceil(most / 3));
}

/** a player's value for a board; per game: the stat per game, wins as the share of series won */
function valueOf(line, stat, perGame) {
  if (!perGame || stat === "games") return num(line[stat]);
  if (stat === "wins") {
    const n = num(line.wins) + num(line.losses);
    return n ? num(line.wins) / n : 0;
  }
  return line.games ? num(line[stat]) / line.games : 0;
}

/**
 * One leaderboard.
 * @param {ReturnType<typeof compute>} data
 * @param {{ region?: string, period?: "season"|"career", view?: "total"|"pergame", stat?: string, query?: string }} q
 * @returns {{ rows: object[], minGames: number, total: number }} rows: { rank, p, line, value, games, est }
 */
function board(data, q) {
  const period = q && q.period === "career" ? "career" : "season";
  const perGame = !!q && q.view === "pergame";
  const stat = q && BOARD_STATS.includes(q.stat) ? q.stat : "goals";
  const region = q && q.region && q.region !== "all" ? q.region : null;
  let rows = [];
  for (const p of data.players) {
    if (region && p.region !== region) continue;
    const line = p[period];
    if (!line.games) continue;
    rows.push({ p, line, games: line.games, value: valueOf(line, stat, perGame), est: period === "season" ? p.estSeason : p.estCareer });
  }
  const minGames = perGame && stat !== "games" ? minGamesOf(rows) : 0;
  if (minGames) rows = rows.filter((r) => r.games >= minGames);
  rows.sort((a, b) => b.value - a.value || a.games - b.games || cmp(a.p.name.toLowerCase(), b.p.name.toLowerCase()) || a.p.id - b.p.id);
  // shared places for equal values
  let last = null;
  rows.forEach((r, i) => {
    r.rank = last && last.value === r.value ? last.rank : i + 1;
    last = r;
  });
  return { rows, minGames, total: rows.length, stat, period, perGame };
}

/** rows whose player name, club or nationality contains the query (case and accents ignored) */
function search(rows, query, teams) {
  const fold = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase();
  const q = fold(query).trim();
  if (!q) return rows;
  return rows.filter((r) => fold(r.p.name).includes(q) || (r.p.teamId != null && teams && teams[r.p.teamId] && fold(teams[r.p.teamId].name).includes(q)) || fold(r.p.nation) === q);
}

/** a player's places on the boards of a period: { world, region } per stat (null when not ranked) */
function placesOf(data, pid, period, perGame) {
  const p = data.players.find((x) => x.id === pid);
  const out = {};
  for (const stat of BOARD_STATS) {
    const w = board(data, { period, view: perGame ? "pergame" : "total", stat });
    const r = p && p.region ? board(data, { period, view: perGame ? "pergame" : "total", stat, region: p.region }) : null;
    const wr = w.rows.find((x) => x.p.id === pid);
    const rr = r && r.rows.find((x) => x.p.id === pid);
    out[stat] = { world: wr ? wr.rank : null, region: rr ? rr.rank : null };
  }
  return out;
}

// ------------------------------------------------------------------ achievements

/** the game's title kinds, most important first; unknown kinds go last */
const TITLE_ORDER = [
  "worlds_champion",
  "awards_superwheel",
  "rlc2v2_worlds",
  "rlc1v1_worlds",
  "major_champion",
  "awards_wheel",
  "season_champion",
  "regional_champion",
  "solo_champion",
  "rlc2v2_open",
  "rlc1v1_open",
  "worlds_finalist",
  "major_finalist",
  "season_finalist",
  "regional_finalist",
  "worlds_elite",
  "major_elite",
  "season_elite",
  "worlds_contender",
  "major_contender",
  "wildcard_contender",
  "contender",
  "challenger",
];

/** a player's titles grouped by kind: [{ k, n, years: [2024, 2026] }], most important first */
function achievements(titles) {
  const by = new Map();
  for (const t of list(titles)) {
    if (!t || !t.k) continue;
    const k = String(t.k).replace(/_x\d+$/, "");
    const g = by.get(k) || { k, n: 0, years: [] };
    g.n++;
    const y = num(t.y);
    if (y && !g.years.includes(y)) g.years.push(y);
    by.set(k, g);
  }
  const rank = (k) => {
    const i = TITLE_ORDER.indexOf(k);
    return i < 0 ? TITLE_ORDER.length : i;
  };
  return [...by.values()].map((g) => ({ ...g, years: g.years.sort((a, b) => a - b) })).sort((a, b) => rank(a.k) - rank(b.k) || b.n - a.n || cmp(a.k, b.k));
}

module.exports = {
  STATS,
  BOARD_STATS,
  DEFAULT_CALIB,
  TITLE_ORDER,
  rng,
  hash,
  seasons,
  calibrate,
  simSeries,
  estimateSeason,
  compute,
  board,
  search,
  placesOf,
  valueOf,
  minGamesOf,
  achievements,
  yearsOf,
};
// in the game window the files of a plugin share its ctx: ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.regionStatsLib = module.exports;
