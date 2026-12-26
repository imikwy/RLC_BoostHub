"use strict";

/**
 * Careers in which the line-ups go their own way ("what could have been"): picked when a career starts, in the save as
 * state.historical.rosters.
 *
 *   "free"    everybody begins where he was, then the clubs keep their squads: between seasons players leave, sign and
 *             stop, newcomers look for a club, strong clubs get the first pick
 *   "draft"   the same, but the first line-ups come from a draft (draft() below), your own picks included
 *
 * What stays real: who is around in a season and how strong he is in it, which clubs there are, the calendar. A club
 * that takes over the line-up of one that stops takes over whoever plays there now (Cloud9 and The Muffin Men).
 */

const R = require("./records");
const Q = require("./squads");
const pictures = require("./pictures");

const area = (region) => (/^apac/.test(region || "") ? "apac" : region);
const mean = (list) => (list.length ? list.reduce((n, x) => n + x, 0) / list.length : 0);
const idsOf = (lineup) => [...new Set(lineup.slice(1, 3).flat())];
const isFree = (state) => !!(state.historical && state.historical.rosters);

/** somebody leaves his club this often: always a little, more often when he is far better or worse than the others */
const LEAVE = { base: 0.12, above: 0.25, below: 0.3, gap: 5 };
/** free agents a region shows on the market, the best ones */
const MARKET = 12;

// ------------------------------------------------------------------ the draft

/** the clubs of a region in the order they get their turns: the big ones (and yours) first, then the others */
function tiers(clubs, strength, mine) {
  const list = [...clubs].sort((a, b) => Number(b.key === mine) - Number(a.key === mine) || b.level - a.level || strength(b) - strength(a));
  // (ten clubs for the thirty best: with more, every star has two mates nobody knows)
  return [list.slice(0, 10), list.slice(10, 26), list.slice(26)].filter((t) => t.length);
}

/**
 * The draft of a season: in each region the clubs pick three players in turns, there and back. The same seed and the
 * same picks of yours always give the same draft, so the window can ask for it pick by pick.
 * @param {string} eraKey @param {{ club: string, seed: number, picks?: string[], auto?: boolean, makeRand: (seed: number) => () => number }} q
 *   auto: picks of yours that are missing are made for you (else the draft stops there: turn)
 * @returns {{ squads: Map<string, string[]>, turn: null | { round: number, pick: number, of: number, options: any[], gone: { club: string, name: string, rating: number }[] } }}
 */
function draft(eraKey, q) {
  const era = R.read().eras.find((e) => e.key === eraKey);
  if (!era) throw new Error(`unknown season ${eraKey}`);
  const clubs = era.clubs.filter((c) => c.by[0] && c.by[0][0] === 0);
  const rating = (id) => era.ratings[id];
  const strength = (c) => mean(c.by[0][1].map(rating));
  const picks = [...(q.picks || [])];
  const squads = new Map();
  const your = clubs.find((c) => c.key === q.club);
  // (your region first: the others do not wait for you)
  const regions = [...new Set(clubs.map((c) => c.region))].sort((a, b) => Number(b === (your || {}).region) - Number(a === (your || {}).region));
  for (const region of regions) {
    const here = clubs.filter((c) => c.region === region);
    const rand = q.makeRand(R.hash(`${eraKey}/${region}/${q.seed}`));
    const real = new Map(here.flatMap((c) => idsOf(c.by[0]).map((id) => [id, c])));
    let left = [...real.keys()].sort((a, b) => rating(b) - rating(a) || (a < b ? -1 : 1));
    const gone = [];
    const take = (c, id) => {
      left = left.filter((x) => x !== id);
      if (!squads.has(c.key)) squads.set(c.key, []);
      squads.get(c.key).push(id);
      gone.push({ club: c.name, name: R.person(id, era.season).name, rating: rating(id) });
    };
    // one of the best who are left: not always the very best
    const choose = () => left.slice(0, 8).map((id) => [id, rating(id) + rand() * 6]).sort((a, b) => b[1] - a[1])[0][0];
    for (const tier of tiers(here, strength, q.club)) {
      const order = tier.map((c) => [c, rand()]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
      for (let round = 0; round < 3; round++) {
        const turns = round % 2 ? [...order].reverse() : order;
        for (const [i, c] of turns.entries()) {
          if (c.key !== q.club) {
            take(c, choose());
            continue;
          }
          const mine = picks.shift();
          if (mine == null && !q.auto) {
            const options = left.slice(0, 14).map((id) => ({ ...R.person(id, era.season), club: real.get(id).name }));
            return { squads, turn: { round: round + 1, pick: i + 1, of: turns.length, options, gone: gone.slice(-Math.min(gone.length, 6)) } };
          }
          take(c, mine != null && left.includes(mine) ? mine : choose());
        }
      }
    }
    // whoever is left sits on a bench, one a club, where there was one
    for (const c of here.filter((x) => idsOf(x.by[0]).length > 3)) if (left.length) take(c, left[0]);
  }
  return { squads, turn: null };
}

// ------------------------------------------------------------------ from season to season

/**
 * The clubs and players of a season (or of its next split) in a career with free rosters; squads.js apply comes here.
 * @param {any} state @param {any} game the game's functions (hooks.js: native) @param {{ season?: boolean }} opts
 */
function apply(state, game, opts) {
  const h = state.historical;
  const eras = R.read().eras;
  const era = R.eraOf(state);
  const phase = h.phase || 0;
  const first = !h.rolled; // the career begins: everybody is where start.js put him
  h.rolled = 1;
  const rand = game.makeRand(R.hash(`${state.season}/${phase}/${state.nextId}/rosters`));
  const people = new Map(state.players.filter((p) => p.historyKey).map((p) => [p.historyKey, p]));
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const mine = state.teams.find((t) => t.id === state.userTeamId) || null;
  const playing = state.mode === "player";
  const clubs = new Map([...(h.inactive || []), ...state.teams].filter((t) => t.historyKey).map((t) => [t.historyKey, t]));
  const recorded = new Map(era.clubs.map((c) => [c.key, c]));
  const regionOfId = new Map();
  for (const c of era.clubs) for (const b of c.by) for (const id of idsOf(b)) if (!regionOfId.has(id)) regionOfId.set(id, area(c.region));
  const around = (id) => era.ratings[id] != null;
  const later = (id) => eras.slice(state.season).some((e) => e.ratings[id] != null);
  const rating = (id) => (byId.get(id) || { rating: 0 }).rating;
  const from = new Map(); // player -> the club he left, for the news
  const yours = (t) => t === mine && !playing;

  const leave = (t, id) => {
    const p = byId.get(id);
    t.playerIds = t.playerIds.filter((x) => x !== id);
    if (!p) return;
    from.set(id, t.name);
    p.teamId = -1;
  };
  const sign = (t, key) => {
    const r = R.person(key, state.season);
    let p = people.get(key);
    if (!p) {
      p = game.makeCustomPlayer({ name: r.name, nation: r.nation, rating: r.rating, age: r.age, potential: r.potential }, { id: Q.nextPlayer(state), teamId: t ? t.id : -1 });
      p.historyKey = key;
      state.players.push(p);
      people.set(key, p);
      byId.set(p.id, p);
      Q.setPerson(p, r, state, game, true);
    }
    p.retired = false;
    p.teamId = t ? t.id : -1;
    p.contractSeasons = 1 + (R.hash(key + state.season) % 3);
    if (t && !t.playerIds.includes(p.id)) t.playerIds.push(p.id);
    return p;
  };

  const teams = state.teams.filter((t) => !t.national);
  // The game had an off-season of its own just before (contracts, talents it makes up, free agents for whoever is
  // short of one): stars went to clubs nobody knows. The other clubs get back whom they had, then ours begins.
  if (h.squads) {
    const kept = new Set(mine ? mine.playerIds : []);
    for (const t of teams) {
      if (yours(t) || !h.squads[t.id]) continue;
      const user = t.playerIds.filter((id) => (byId.get(id) || {}).isUser);
      t.playerIds = [...h.squads[t.id].filter((id) => byId.has(id) && !byId.get(id).isUser && !(yours(mine || {}) && kept.has(id))), ...user];
      for (const id of t.playerIds) byId.get(id).teamId = t.id;
    }
    delete h.squads;
  }

  // ---- everybody as strong as he was that season; who never plays again stops, and made-up talents go
  if (opts.season)
    for (const t of teams)
      for (const id of [...t.playerIds]) {
        const p = byId.get(id);
        if (!p) t.playerIds = t.playerIds.filter((x) => x !== id);
        else if (p.isUser) continue;
        else if (p.historyKey && (around(p.historyKey) || later(p.historyKey) || yours(t))) {
          if (!(yours(t) && p.retired)) Q.setPerson(p, R.person(p.historyKey, state.season), state, game, false, yours(t)), (p.retired = false);
        } else if (!yours(t)) {
          leave(t, id);
          p.retired = true;
        }
      }

  // ---- clubs that stop, and who takes their squad over
  const here = new Set(teams);
  const stops = opts.season ? teams.filter((t) => t !== mine && !recorded.has(t.historyKey)) : [];
  const before = eras[state.season - 2];
  const lastLineup = new Map(before ? before.clubs.map((c) => [c.key, new Set(idsOf(c.by[c.by.length - 1]))]) : []);
  let teamId = Math.max(0, ...state.teams.map((t) => t.id), ...(h.inactive || []).map((t) => t.id)) + 1;
  for (const c of era.clubs) {
    const l = R.lineupOf(c, phase);
    const known = clubs.get(c.key);
    if (!l || (known && here.has(known))) continue;
    if (!opts.season && l[0] !== phase) continue;
    const t = known || Q.newClub(c, teamId++, state, game);
    Object.assign(t, { playerIds: [], lineup: [], region: c.region, resting: undefined });
    clubs.set(c.key, t);
    here.add(t);
    const ids = idsOf(l);
    const was = stops.filter((s) => here.has(s)).find((s) => ids.filter((id) => (lastLineup.get(s.historyKey) || new Set()).has(id)).length >= 2);
    if (!was) continue;
    t.playerIds = [...was.playerIds];
    for (const id of t.playerIds) if (byId.get(id)) byId.get(id).teamId = t.id;
    was.playerIds = [];
    here.delete(was);
  }
  for (const t of stops) {
    for (const id of [...t.playerIds]) leave(t, id);
    t.lineup = [];
    here.delete(t);
  }
  for (const t of here) {
    const c = recorded.get(t.historyKey);
    if (!c) continue;
    if (opts.season && t !== mine) t.region = c.region;
    if (opts.season && (!t.historyName || t.name === t.historyName)) t.name = t.historyName = c.name;
  }

  // ---- the market
  const core = (t) => t.playerIds.filter((id) => byId.get(id) && !byId.get(id).retired);
  const others = (t) => core(t).filter((id) => !byId.get(id).isUser);
  const real = (t) => (recorded.get(t.historyKey) || { level: 0 }).level;
  const market = [...here].filter((t) => !yours(t));
  if (opts.season && !first)
    for (const t of market) {
      const avg = mean(core(t).map(rating));
      let gone = 0;
      for (const id of others(t)) {
        const d = rating(id) - avg;
        if (gone < 2 && rand() < LEAVE.base + (d >= LEAVE.gap ? LEAVE.above : 0) + (d <= -LEAVE.gap ? LEAVE.below : 0)) leave(t, id), gone++;
      }
    }
  const taken = new Set([...here].flatMap((t) => t.playerIds.map((id) => (byId.get(id) || {}).historyKey)).filter(Boolean));
  const pools = new Map();
  for (const [key, region] of regionOfId) {
    if (taken.has(key)) continue;
    const p = people.get(key);
    if (p && opts.season && !first) Q.setPerson(p, R.person(key, state.season), state, game, false);
    if (!pools.has(region)) pools.set(region, []);
    pools.get(region).push({ key, rating: p ? p.rating : era.ratings[key] });
  }
  const recordedAt = (t) => new Set(recorded.has(t.historyKey) ? idsOf(R.lineupOf(recorded.get(t.historyKey), phase) || [0, [], []]) : []);
  for (const region of new Set([...here].map((t) => area(t.region)))) {
    const pool = pools.get(region) || [];
    const drop = (x) => pool.splice(pool.indexOf(x), 1);
    // strong clubs, and those that were big then, have the first pick
    const pull = new Map(market.filter((t) => area(t.region) === region).map((t) => [t, (core(t).length ? mean(core(t).map(rating)) : 62) + real(t) * 3 + rand() * 6]));
    const order = [...pull.keys()].sort((a, b) => pull.get(b) - pull.get(a));
    const best = (t) => {
      const home = recordedAt(t);
      return pool.map((x) => [x, x.rating + rand() * 6 + (home.has(x.key) ? 4 : 0)]).sort((a, b) => b[1] - a[1]).map((x) => x[0])[0];
    };
    // a better one for the weakest of a full squad
    if (opts.season && !first)
      for (const t of order.slice(0, 16)) {
        const men = others(t);
        if (core(t).length < 3 || !pool.length) continue;
        const weak = [...men].sort((a, b) => rating(b) - rating(a))[Math.min(men.length, playing && t === mine ? 2 : 3) - 1];
        const x = best(t);
        if (weak == null || !x || x.rating < rating(weak) + 4 || rand() < (x.rating >= rating(weak) + 8 ? 0.15 : 0.5)) continue;
        const old = byId.get(weak);
        leave(t, weak);
        drop(x);
        sign(t, x.key);
        if (old.historyKey && around(old.historyKey)) pool.push({ key: old.historyKey, rating: old.rating });
      }
    for (let again = true; again && pool.length; ) {
      again = false;
      for (const t of order) {
        if (core(t).length >= 3 || !pool.length) continue;
        const x = best(t);
        drop(x);
        sign(t, x.key);
        again = true;
      }
    }
    // nobody left: the clubs that are short share out whom they have, the strong ones first; the last ones sit it out
    const short = order.filter((t) => t !== mine && core(t).length < 3);
    if (short.length > 1) {
      for (const t of short)
        for (const id of others(t)) {
          const p = byId.get(id);
          t.playerIds = t.playerIds.filter((x) => x !== id);
          p.teamId = -1;
          if (p.historyKey) pool.push({ key: p.historyKey, rating: p.rating });
        }
      for (const t of short) while (core(t).length < 3 && pool.length) {
        const x = best(t);
        drop(x);
        sign(t, x.key);
      }
    }
    // your club of a manager career only when it cannot put a team out
    if (mine && yours(mine) && area(mine.region) === region) while (core(mine).length < 3 && pool.length) sign(mine, pool.sort((a, b) => a.rating - b.rating)[Math.floor(pool.length / 2)].key), drop(pool[Math.floor(pool.length / 2)]);
    for (const t of order) if (opts.season && !first && core(t).length === 3 && pool.length && rand() < 0.3) {
      const x = pool.filter((p) => p.rating <= mean(core(t).map(rating))).sort((a, b) => b.rating - a.rating)[0];
      if (x) drop(x), sign(t, x.key);
    }
    for (const x of pool.sort((a, b) => b.rating - a.rating).slice(0, MARKET)) sign(null, x.key);
  }

  // ---- line-ups, regions, and whoever has no club
  for (const t of here) {
    const ids = [...t.playerIds].filter((id) => byId.get(id));
    const strong = [...ids].sort((a, b) => rating(b) - rating(a));
    const me = playing && t === mine ? state.players.find((p) => p.isUser && p.teamId === t.id) : null;
    if (first || yours(t)) t.lineup = Q.lineupFrom(t.lineup, ids);
    else if (me) t.lineup = t.lineup.includes(me.id) || strong.length < 4 ? [me.id, ...strong.filter((id) => id !== me.id).slice(0, 2)] : strong.filter((id) => id !== me.id).slice(0, 3);
    else t.lineup = strong.slice(0, 3);
    t.resting = ids.length < 3 || undefined;
  }
  state.teams = [...here, ...state.teams.filter((t) => t.national)].sort((a, b) => a.id - b.id);
  h.inactive = [...clubs.values()].filter((t) => !here.has(t));
  const at = new Set(state.teams.flatMap((t) => t.playerIds));
  state.players = state.players.filter((p) => {
    if (at.has(p.id) || p.isUser) return true;
    p.teamId = -1;
    const free = p.historyKey && !p.retired && around(p.historyKey);
    if (!free && !p.historyKey && !(p.career && p.career.games) && !(p.season && p.season.games)) return false;
    p.retired = !free;
    return true;
  });
  if (opts.season) {
    const used = new Set(state.teams.map((t) => t.region));
    state.regions = Q.REGION_ORDER.filter((r) => used.has(r)).map((id) => ({ id, name: Q.REGION[id][0], short: Q.REGION[id][1] }));
    if (mine) state.userRegion = mine.region;
  }
  const clubOf = new Map(state.teams.flatMap((t) => t.playerIds.map((id) => [id, t.name])));
  if (opts.season && !first)
    h.moves = [...from]
      .map(([id, club]) => ({ p: byId.get(id), club, to: clubOf.get(id) || null }))
      .filter((x) => x.p && x.to && x.to !== x.club)
      .sort((a, b) => b.p.rating - a.p.rating)
      .slice(0, 10)
      .map((x) => ({ name: x.p.name, rating: x.p.rating, from: x.club, to: x.to }));
  pictures.dress(state, era.key);
}

/** before the game's own off-season: who plays where (apply gives it back to every club but yours) */
function remember(state) {
  if (isFree(state)) state.historical.squads = Object.fromEntries(state.teams.filter((t) => !t.national).map((t) => [t.id, [...t.playerIds]]));
}

module.exports = { apply, draft, isFree, remember };
