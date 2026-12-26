"use strict";

/**
 * Who plays where: puts the clubs and line-ups of a recorded season into a career, at its start and again when a split
 * begins (between splits the real clubs changed players).
 *
 *  - Every club has the three it had back then. Your own club is yours: a manager's squad stays as it is, in a player
 *    career your club gets its players of the time around you.
 *  - Whoever you signed or sold stays where that put him until the season is over.
 *  - A gap is filled with players of the region who were around and without a club; clubs without a line-up rest.
 *
 * In the save: team.historyKey ("eu:vitality"), player.historyKey (his id on record), player.historyBaseline (the
 * strength on record he was given last), state.historical.inactive (clubs that are not playing this season).
 */

const R = require("./records");
const pictures = require("./pictures");

const REGION = { eu: ["Europe", "EU"], na: ["North America", "NA"], oce: ["Oceania", "OCE"], sam: ["South America", "SAM"], mena: ["Middle East & North Africa", "MENA"], apac: ["Asia-Pacific", "APAC"], apacn: ["Asia-Pacific North", "APAC N"], apacs: ["Asia-Pacific South", "APAC S"], ssa: ["Sub-Saharan Africa", "SSA"] };
const REGION_ORDER = Object.keys(REGION);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** keep who can play, in their order; fill up from the others */
function lineupFrom(lineup, able) {
  const kept = (lineup || []).filter((id) => able.includes(id));
  return [...kept, ...able.filter((id) => !kept.includes(id))].slice(0, 3);
}

/**
 * Players of a region who were around but have no place now: people of this season first, then of the seasons next to
 * it. take(near) gives the one closest to a strength.
 */
function spares(season, busy) {
  const eras = R.read().eras;
  const lists = new Map();
  const listOf = (region) => {
    if (lists.has(region)) return lists.get(region);
    const seen = new Set();
    const out = [];
    for (const d of [0, 1, -1, 2, -2]) {
      const era = eras[season - 1 + d];
      if (!era) continue;
      for (const c of era.clubs) {
        if (c.key.split(":")[0] !== region.slice(0, 4)) continue;
        for (const b of c.by) for (const id of b.slice(1).flat()) if (!seen.has(id)) seen.add(id), out.push({ id, d: Math.abs(d), rating: R.person(id, season).rating });
      }
    }
    lists.set(region, out);
    return out;
  };
  return {
    take(region, near) {
      const free = listOf(region).filter((x) => !busy.has(x.id));
      const pick = free.sort((a, b) => a.d - b.d || Math.abs(a.rating - near) - Math.abs(b.rating - near))[0];
      if (pick) busy.add(pick.id);
      return pick ? pick.id : null;
    },
    has: (region) => listOf(region).some((x) => !busy.has(x.id)),
  };
}

/**
 * @param {any} state the career @param {any} game the game's functions (hooks.js: native)
 * @param {{ season?: boolean }} opts season: a new season begins (else: its next split)
 */
function apply(state, game, opts) {
  const h = state.historical;
  if (h.rosters) return require("./rosters").apply(state, game, opts); // the line-ups go their own way
  const era = R.eraOf(state);
  const phase = h.phase || 0;
  const people = new Map(state.players.filter((p) => p.historyKey).map((p) => [p.historyKey, p]));
  const clubs = new Map([...(h.inactive || []), ...state.teams].filter((t) => t.historyKey).map((t) => [t.historyKey, t]));
  const mine = state.teams.find((t) => t.id === state.userTeamId) || null;
  const playing = state.mode === "player";
  const recorded = mine && era.clubs.find((c) => c.key === mine.historyKey && R.lineupOf(c, phase));
  // people who stay where they are: your squad, and who changed clubs because of you this season
  const busy = new Set();
  const extra = new Map(); // club key -> [player id on record]
  if (mine && (!playing || !recorded)) for (const p of state.players) if (p.teamId === mine.id && p.historyKey) busy.add(p.historyKey);
  if (h.moved && h.moved.season === state.season && !opts.season)
    for (const [key, teamId] of Object.entries(h.moved.to)) {
      const p = people.get(key);
      const t = p && p.teamId === teamId && state.teams.find((x) => x.id === teamId);
      if (!t || busy.has(key)) continue;
      busy.add(key);
      if (t !== mine || playing) extra.set(t.historyKey, [...(extra.get(t.historyKey) || []), key]);
    }

  // who the clubs want: line-ups of this split first, clubs without one keep what is left of theirs
  const wanted = [];
  for (const c of era.clubs) {
    const l = R.lineupOf(c, phase);
    if (l && !(c === recorded && !playing)) wanted.push({ c, l, now: l[0] === phase });
  }
  wanted.sort((a, b) => Number(b.now) - Number(a.now) || b.c.level - a.c.level);
  for (const w of wanted) {
    const free = w.l[1].filter((id) => !busy.has(id));
    w.rest = !w.now && free.length < 2;
    w.ids = w.rest ? [] : free;
    w.ids.forEach((id) => busy.add(id));
  }
  for (const w of wanted) if (!w.rest) for (const id of w.l[2] || []) if (!busy.has(id) && w.ids.length < 4) busy.add(id), w.ids.push(id);

  const left = spares(state.season, busy);
  const teamsBefore = new Set(state.teams);
  const active = [];
  let teamId = Math.max(0, ...state.teams.map((t) => t.id), ...(h.inactive || []).map((t) => t.id)) + 1;

  function sign(id, team) {
    const r = R.person(id, state.season);
    let p = people.get(id);
    if (!p) {
      p = game.makeCustomPlayer({ name: r.name, nation: r.nation, rating: r.rating, age: r.age, potential: r.potential }, { id: nextPlayer(state), teamId: team.id });
      p.historyKey = id;
      state.players.push(p);
      people.set(id, p);
      setPerson(p, r, state, game, true);
    } else if (opts.season || p.retired) setPerson(p, r, state, game, false);
    p.retired = false;
    p.teamId = team.id;
    if (!(p.contractSeasons >= 1)) p.contractSeasons = 1 + (R.hash(id + state.season) % 3);
    return p.id;
  }

  for (const { c, ids, rest, l } of wanted) {
    let team = clubs.get(c.key);
    if (rest && !team) continue;
    if (!team) {
      team = newClub(c, teamId++, state, game);
      clubs.set(c.key, team);
    }
    const near = Math.round(l[1].reduce((n, id) => n + R.person(id, state.season).rating, 0) / 3) - 2;
    const list = [...ids, ...(extra.get(c.key) || [])];
    while (list.length < 3) {
      const id = left.take(c.region, near);
      if (!id) break;
      list.push(id);
    }
    const me = team === mine && playing ? state.players.find((p) => p.isUser && p.teamId === team.id) : null;
    const was = team.lineup || [];
    team.region = c.region;
    team.resting = rest || undefined;
    if (!team.historyName || team.name === team.historyName) team.name = team.historyName = c.name;
    const signed = list.map((id) => sign(id, team));
    team.playerIds = [...signed, ...(me ? [me.id] : [])];
    const strong = extra.has(c.key) ? [...signed].sort((a, b) => ratingOf(state, b) - ratingOf(state, a)) : signed;
    team.lineup = me && was.includes(me.id) ? [me.id, ...strong.slice(0, 2)] : strong.slice(0, 3);
    active.push(team);
  }
  if (mine && !active.includes(mine)) {
    // your club: a manager's own squad, or a club the records do not know (any more)
    const known = era.clubs.map((c) => c.region);
    if (!known.includes(mine.region)) mine.region = /^apac/.test(mine.region) ? known.find((r) => /^apac/.test(r)) || mine.region : mine.region;
    if (recorded && (!mine.historyName || mine.name === mine.historyName)) mine.name = mine.historyName = recorded.name;
    const ids = mine.playerIds.filter((id) => state.players.some((p) => p.id === id && !p.retired));
    if (opts.season)
      for (const id of ids) {
        const p = state.players.find((x) => x.id === id);
        if (p && p.historyKey && !p.isUser) setPerson(p, R.person(p.historyKey, state.season), state, game, false, true);
      }
    const near = ids.length ? Math.round(ids.reduce((n, id) => n + ratingOf(state, id), 0) / ids.length) - 4 : 60;
    while (ids.length < 3) {
      const id = left.take(mine.region, near);
      if (!id) break;
      ids.push(sign(id, mine));
    }
    mine.playerIds = ids;
    mine.lineup = lineupFrom(mine.lineup, ids);
    mine.resting = undefined;
    active.push(mine);
  }

  // clubs that are not in this split any more: they rest until the season is over, then they leave the table
  const on = new Set(active);
  const gone = [];
  for (const t of teamsBefore) {
    if (on.has(t)) continue;
    if (opts.season && !t.national) gone.push(t);
    else active.push(t);
  }
  for (const t of gone) (t.playerIds = []), (t.lineup = []);
  state.teams = active.sort((a, b) => a.id - b.id);
  const here = new Set(state.teams);
  h.inactive = [...clubs.values()].filter((t) => !here.has(t));
  settlePeople(state, opts);
  if (opts.season) {
    const used = new Set(state.teams.map((t) => t.region));
    state.regions = REGION_ORDER.filter((r) => used.has(r)).map((id) => ({ id, name: REGION[id][0], short: REGION[id][1] }));
    if (mine) state.userRegion = mine.region;
  }
  pictures.dress(state, era.key);
}

/** a number nobody has: other plugins (the crew) number their people after the last player, not by the game's counter */
function nextPlayer(state) {
  const id = Math.max(state.nextId || 1, ...state.players.map((p) => p.id + 1));
  state.nextId = id + 1;
  return id;
}

const ratingOf = (state, id) => (state.players.find((p) => p.id === id) || { rating: 0 }).rating;

/** bring somebody to what the records say; what he became in this career counts a third of the way (yours: half) */
function setPerson(p, r, state, game, fresh, own) {
  if (!fresh) {
    const change = r.rating - (p.historyBaseline || p.rating);
    const now = p.ratingExact || p.rating;
    const grown = now - (p.historyBaseline || now);
    p.ratingExact = clamp(own ? now + change * 0.5 : r.rating + clamp(grown * 0.35, -4, 4), 40, 97);
    p.rating = Math.round(p.ratingExact);
    if (!p.historyName || p.name === p.historyName) p.name = r.name;
  }
  p.potential = clamp(Math.max(r.potential, p.rating), p.rating, 99);
  p.potentialSet = true;
  p.age = r.age;
  p.historyBaseline = r.rating;
  p.historyName = p.name === r.name ? r.name : p.historyName || r.name;
  if (!own) p.wage = game.wageFor(p, state);
}

function newClub(c, id, state, game) {
  const look = R.read().looks[c.key] || { tag: c.name.slice(0, 3).toUpperCase(), colors: ["#3a4a63", "#11151d"] };
  const mean = Math.round((c.by[0] ? c.by[0][1] : []).reduce((n, p) => n + R.person(p, state.season).rating, 0) / 3) || 60;
  const wages = Math.max(4000, Math.round((mean - 40) * 260));
  return { id, name: c.name, region: c.region, abbrev: look.tag, logo: null, colors: look.colors.slice(), playerIds: [], lineup: [], budget: game.budget(mean, state.economy === "real"), wageBudget: wages, custom: true, origName: null, logoLum: 0, followers: Math.round(400 * 1.13 ** Math.max(0, mean - 45)), historyKey: c.key, historyName: c.name };
}

/** nobody is at two clubs, and whoever has none waits outside until the records bring him back */
function settlePeople(state, opts) {
  const at = new Map();
  for (const t of state.teams) for (const id of t.playerIds) at.set(id, t.id);
  state.players = state.players.filter((p) => {
    if (at.has(p.id)) {
      p.teamId = at.get(p.id);
      return true;
    }
    if (p.isUser) return true;
    p.teamId = -1;
    // (free agents of 2027 or made-up talents of the game: not in these seasons)
    if (!p.historyKey && !(p.career && p.career.games) && !(p.season && p.season.games)) return false;
    p.retired = true;
    return true;
  });
  void opts;
}

/** somebody for the place of a player a club of three sells, or null (the club cannot sell then) */
function replacement(state, club, sold, game, really) {
  const busy = new Set(state.players.filter((p) => p.teamId >= 0 && p.historyKey).map((p) => p.historyKey));
  if (sold.historyKey) busy.add(sold.historyKey);
  const pool = spares(state.season, busy);
  if (!really) return pool.has(club.region);
  const id = pool.take(club.region, sold.rating - 3);
  if (!id) return null;
  const r = R.person(id, state.season);
  let p = state.players.find((x) => x.historyKey === id);
  if (!p) {
    p = game.makeCustomPlayer({ name: r.name, nation: r.nation, rating: r.rating, age: r.age, potential: r.potential }, { id: nextPlayer(state), teamId: -1 });
    p.historyKey = id;
    state.players.push(p);
    setPerson(p, r, state, game, true);
  }
  p.retired = false;
  p.teamId = -1;
  return p;
}

/** a transfer of yours: he stays there for the season */
function remember(state, p, from, to) {
  const me = state.userTeamId;
  if (!p || !p.historyKey || !to || to.id < 0 || ((!from || from.id !== me) && to.id !== me)) return;
  const h = state.historical;
  if (!h.moved || h.moved.season !== state.season) h.moved = { season: state.season, to: {} };
  h.moved.to[p.historyKey] = to.id;
}

module.exports = { apply, replacement, remember, lineupFrom, REGION, REGION_ORDER, newClub, setPerson, nextPlayer };
