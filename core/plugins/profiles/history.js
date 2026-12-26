"use strict";

/**
 * What a career remembers about its people and clubs, and what their profiles make of it. Pure: state and data in,
 * plain objects out.
 *
 * The game keeps every finished season (state.seasonHistory: clubs, players with their numbers, events), but neither a
 * rating of back then nor who moved when and for how much. That is written down here, from the career's start on (or
 * from the day this plugin came into a running one):
 *
 *   since    the first day written down
 *   at       { player id: club id } where everybody was last seen (-1 no club, -2 retired)
 *   ovr      { season: { player id: rating } } as the season began, or the first time somebody was seen in it
 *   moves    [[date, season, player id, from, to, fee]] in their order; fee null = not known
 *   names    { club id: name } of clubs in a move or a finished season, for those that are gone one day
 *   past     { season: what the profiles need of a finished season } (digest()). The game's own archive stays with
 *            whoever played it: a friend who comes into a career has only this
 */

const FREE = -1;
const RETIRED = -2;
const MAX_MOVES = 8000;
const STATS = ["games", "wins", "losses", "goals", "assists", "saves", "shots", "mvps"];
/** events whose places are worth a line without a title: down to which place */
const BIG = { worlds: 16, championship: 16, major: 8, lcq: 4, league: 4, "rlcs-top": 8 };

const list = (x) => (Array.isArray(x) ? x : []);
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

const defaults = () => ({ since: null, at: {}, ovr: {}, moves: [], names: {}, past: {} });
const isCareer = (s) => !!s && typeof s === "object" && Array.isArray(s.teams) && Array.isArray(s.players) && !!s.currentDate;

const clubNow = (p) => (p.retired ? RETIRED : p.teamId != null && p.teamId >= 0 ? p.teamId : FREE);
const teamOf = (state, id) => (id == null || id < 0 ? null : list(state.teams).find((t) => t && t.id === id) || null);

// ------------------------------------------------------------------ writing down

function keep(state, data, id) {
  const t = teamOf(state, id);
  if (t && t.name) data.names[id] = t.name;
}

/** one move; somebody let go and signed on the same day moved once */
function record(state, data, m) {
  let { from } = m;
  const { pid, to } = m;
  if (pid == null || from === to) return null;
  const date = m.date || state.currentDate;
  if (from === FREE) {
    let i = data.moves.length - 1;
    while (i >= 0 && data.moves[i][0] === date && data.moves[i][2] !== pid) i--;
    const last = data.moves[i];
    if (last && last[0] === date && last[2] === pid && last[4] === FREE) {
      data.moves.splice(i, 1);
      from = last[3];
      if (from === to) return null;
    }
  }
  const row = [date, m.season != null ? m.season : state.season, pid, from, to, m.fee == null ? null : Math.max(0, Math.round(num(m.fee)))];
  data.moves.push(row);
  if (data.moves.length > MAX_MOVES) data.moves.splice(0, data.moves.length - MAX_MOVES);
  keep(state, data, from);
  keep(state, data, to);
  return row;
}

/** a transfer the game (or a plugin through it) carried out: from and to are clubs or null */
function transfer(state, data, p, wasAt, to, fee) {
  const now = to ? to.id : clubNow(p);
  data.at[p.id] = now;
  return record(state, data, { pid: p.id, from: wasAt, to: now, fee });
}

/** the signings the news still know, for a career that was running already */
function fromNews(state, data) {
  const seen = list(state.news)
    .filter((n) => n && n.category === "transfer" && n.data && n.data.kind === "signing" && n.playerId != null && n.teamId != null && n.date)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const n of seen) record(state, data, { pid: n.playerId, from: n.fromTeamId != null && n.fromTeamId >= 0 ? n.fromTeamId : FREE, to: n.teamId, fee: n.data.fee != null ? n.data.fee : null, date: n.date, season: seasonAt(state, n.date) });
}

/** once a day: who is somewhere else without a transfer (the editor, a recorded season, retiring), and the ratings */
function sync(state, data) {
  if (!isCareer(state)) return data;
  const first = data.since == null;
  if (first) {
    data.since = state.currentDate;
    fromNews(state, data);
  }
  const season = state.season;
  const opened = !data.ovr[season];
  if (opened) data.ovr[season] = {};
  const ovr = data.ovr[season];
  for (const p of state.players) {
    if (!p || p.id == null) continue;
    const now = clubNow(p);
    const was = data.at[p.id];
    if (was !== undefined && was !== now) record(state, data, { pid: p.id, from: was, to: now });
    data.at[p.id] = now;
    if (now !== RETIRED && ovr[p.id] === undefined && Number.isFinite(p.rating)) ovr[p.id] = Math.round(p.rating);
  }
  if (opened && !first) {
    // people the career has forgotten take no room
    const here = new Set(state.players.map((p) => String(p && p.id)));
    for (const box of [data.at, ...Object.values(data.ovr), ...Object.values(data.past || {}).map((x) => x.p)]) for (const id of Object.keys(box)) if (!here.has(id)) delete box[id];
  }
  return data;
}

// ------------------------------------------------------------------ a finished season in short

const SHORT = ["games", "goals", "assists", "saves", "mvps"];
/** the club behind a row of an event: its own, or the one whose people played it (1v1, 2v2) */
const sideOf = (d, x) => (d.sides || {})[x.teamId] || null;
const peopleOf = (d, x) => (list(x.playerIds).length ? list(x.playerIds) : list((sideOf(d, x) || {}).playerIds));
function clubsOf(d, ev, x) {
  if (ev.mode === 3) return [x.teamId];
  const side = sideOf(d, x);
  const club = x.club != null ? x.club : side && side.club != null ? side.club : null;
  if (club != null) return [club];
  const people = peopleOf(d, x);
  return Object.values(d.teams || {}).filter((t) => t && list(t.playerIds).some((id) => people.includes(id))).map((t) => t.id);
}
const whoOf = (d, ev, x) => (ev.mode === 3 ? null : x.name || (sideOf(d, x) || {}).name || null);

/** @param {any} h the game's archive of a season @param {any} d the same season as archives/lib.js shapes it */
function digest(h, d) {
  const p = {};
  for (const x of list(h.players)) if (x && x.id != null) p[x.id] = [x.teamId != null ? x.teamId : FREE, ...(num((x.season || {}).games) > 0 ? SHORT.map((k) => num(x.season[k])) : [])];
  const e = [];
  for (const ev of d.events) {
    if (ev.stage !== "done") continue;
    const rows = ev.standings.filter((x) => x.from <= 16).map((x) => (ev.mode === 3 ? [x.teamId, x.from, x.label] : [clubsOf(d, ev, x)[0] ?? null, x.from, x.label, peopleOf(d, x), whoOf(d, ev, x)]));
    if (rows.length) e.push([ev.name, ev.type, ev.kind, ev.tier || null, ev.of || null, ev.mode, ev.teamSize || 3, ev.end || ev.start || "", rows]);
  }
  return { end: h.endDate || "", p, t: Object.fromEntries(d.ranking.map((x) => [x.teamId, [x.worldRank || 0, x.regionRank || 0, x.points || 0]])), e };
}
/** a digest as the reading below wants a season: like the archive's, with only what is asked for */
function unfold(x) {
  return {
    teams: Object.fromEntries(Object.keys(x.t).map((id) => [id, { id: Number(id) }])),
    sides: {},
    ranking: Object.entries(x.t).map(([id, [worldRank, regionRank, points]]) => ({ teamId: Number(id), worldRank, regionRank, points })),
    events: x.e.map(([name, type, kind, tier, of, mode, teamSize, end, rows]) => ({ name, type, kind, tier, ...(of ? { of } : {}), mode, teamSize, end, stage: "done", standings: rows.map(([club, from, label, playerIds, who]) => (mode === 3 ? { teamId: club, from, label } : { teamId: null, club, from, label, playerIds, name: who })) })),
  };
}
/** keep every finished season that is not kept yet @param {(n: number) => any} season shaped (archives/lib.js) */
function keepPast(state, data, season) {
  data.past = data.past || {};
  const here = new Set(state.players.map((p) => p && p.id));
  for (const h of list(state.seasonHistory)) {
    if (!h || h.season == null || h.season === state.season || !Array.isArray(h.players) || data.past[h.season]) continue;
    const d = season(h.season);
    if (!d) continue;
    const x = (data.past[h.season] = digest(h, d));
    for (const id of Object.keys(x.p)) if (!here.has(Number(id))) delete x.p[id];
    for (const t of list(h.teams)) if (t && !t.duelSide && x.t[t.id] && !data.names[t.id]) data.names[t.id] = t.name;
  }
}

// ------------------------------------------------------------------ reading

/** the finished seasons, oldest first: the game's archive, for the others what was kept (a friend who came in later) */
function past(state, data) {
  const out = list(state.seasonHistory).filter((h) => h && h.season != null && h.season !== state.season && Array.isArray(h.players));
  const have = new Set(out.map((h) => h.season));
  for (const [n, x] of Object.entries((data && data.past) || {})) {
    if (have.has(Number(n)) || Number(n) >= state.season) continue;
    out.push({ season: Number(n), endDate: x.end, short: x, teams: [], players: Object.entries(x.p).map(([id, [teamId, ...v]]) => ({ id: Number(id), teamId, season: Object.fromEntries(SHORT.map((k, i) => [k, v[i] || 0])) })) });
  }
  return out.sort((a, b) => a.season - b.season);
}
function seasonAt(state, date, data) {
  for (const h of past(state, data)) if (h.endDate && date <= h.endDate) return h.season;
  return state.season;
}
const clubName = (state, data, id, season) => {
  if (id == null || id < 0) return null;
  const t = teamOf(state, id);
  if (t) return t.name;
  const h = past(state, data).filter((x) => season == null || x.season === season).map((x) => list(x.teams).find((y) => y && y.id === id)).find(Boolean);
  return data.names[id] || (h && h.name) || null;
};
const abbrev = (state, id) => (teamOf(state, id) || {}).abbrev || null;

/** everybody's way through the clubs, oldest first; what was before the first day written down comes from the seasons */
function movesOf(state, data, id) {
  const known = data.moves.filter((m) => m[2] === id).map(([date, season, , from, to, fee]) => ({ date, season, from, to, fee }));
  const later = known.find((m) => m.date >= data.since);
  // where they were at the end of each season before, and on the first day
  const points = past(state, data)
    .filter((h) => h.endDate && data.since && h.endDate < data.since)
    .map((h) => ({ season: h.season, end: h.endDate, p: list(h.players).find((x) => x && x.id === id) }))
    .filter((x) => x.p)
    .map((x) => ({ season: x.season, end: x.end, at: x.p.teamId != null && x.p.teamId >= 0 ? x.p.teamId : FREE }));
  const then = later ? later.from : data.at[id];
  if (points.length && then !== undefined) points.push({ season: data.since ? seasonAt(state, data.since, data) : state.season, end: data.since, at: then });
  const out = [...known];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a.at === b.at || known.some((m) => m.date > a.end && m.date <= b.end)) continue;
    out.push({ date: null, after: a.end, season: b.season, from: a.at, to: b.at, fee: null });
  }
  const key = (m) => m.date || m.after || "";
  return out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** the club on a day @param {any[]} moves movesOf() @param {number} end the club at the end of that season */
function clubOn(moves, date, end) {
  let at = null;
  for (const m of moves) {
    const day = m.date || m.after;
    if (m.date ? day <= date : day < date) at = m.to;
    else return at == null ? m.from : at;
  }
  return at == null ? end : at;
}

const line = (s) => Object.fromEntries(STATS.map((k) => [k, num((s || {})[k])]));
const typeOf = (ev, opts) => (ev.type === "tour" ? ev.tier : ev.of && opts.typeOf ? opts.typeOf({ key: ev.of, kind: ev.kind }) : ev.kind);
/** what a place is worth: a title, a line, or nothing */
function worth(ev, place, opts) {
  if (!place || ev.stage !== "done") return null;
  const type = typeOf(ev, opts);
  // (nobody follows a recorded season's qualifiers; winning one is a place in the event, no title)
  if (type === "qualifier" || type === "grid" || (type === "lcq" && ev.type !== "tour")) return place <= (BIG[type] || 0) ? { type, title: false } : null;
  if (place === 1) return { type, title: true };
  if (ev.mode !== 3) return place <= 4 && type !== "open" ? { type, title: false } : null;
  return place <= (BIG[type] || 0) ? { type, title: false } : null;
}
/** the name of a recorded season ("2021/22"), or null */
const named = (n, opts) => (opts.label ? opts.label(n) || null : null);
const entry = (season, ev, p, w, opts) => ({ season, seasonLabel: named(season, opts), name: ev.name, date: ev.end || ev.start || null, type: w.type, kind: ev.kind, mode: ev.mode, place: p.from, label: w.title ? "1" : p.label || String(p.from), title: w.title });
/** titles by what they are: worlds, major, open, other */
function count(rows) {
  const out = { all: 0, worlds: 0, major: 0, open: 0, other: 0 };
  for (const r of rows) {
    if (!r.title) continue;
    out.all++;
    const k = r.mode !== 3 ? "other" : r.type === "worlds" || r.type === "championship" ? "worlds" : r.type === "major" ? "major" : r.type === "open" || r.type === "regional" ? "open" : "other";
    out[k]++;
  }
  return out;
}
const newest = (a, b) => b.season - a.season || (String(a.date) < String(b.date) ? 1 : String(a.date) > String(b.date) ? -1 : 0);

/**
 * A player's profile.
 * @param {any} state @param {any} data
 * @param {number} id
 * @param {{ season: (n: number) => any, typeOf?: (ev: any) => string, label?: (n: number) => string | null }} opts
 *   season: a season as the archive shapes it (archives/lib.js)
 */
function player(state, data, id, opts) {
  const p = list(state.players).find((x) => x && x.id === id);
  if (!p) return null;
  const moves = movesOf(state, data, id);
  const rows = [];
  const honours = [];
  const seasons = [...past(state, data).map((h) => ({ n: h.season, short: h.short, p: list(h.players).find((x) => x && x.id === id) })), { n: state.season, p, now: true }];
  for (const s of seasons) {
    if (!s.p) continue;
    const end = s.p.teamId != null && s.p.teamId >= 0 ? s.p.teamId : FREE;
    const clubs = [];
    for (const m of moves) if (m.season === s.n && m.date) clubs.push(m.from, m.to);
    if (!clubs.length || end >= 0) clubs.push(end);
    const ids = [...new Set(clubs)].filter((x, _, all) => x >= 0 || all.every((y) => y < 0)).slice(0, 4);
    const ovr = (data.ovr[s.n] || {})[id];
    const stats = line(s.p.season);
    if (!stats.games && ovr === undefined && (s.now ? s.p.retired : ids[0] < 0)) continue;
    rows.push({ season: s.n, seasonLabel: named(s.n, opts), now: !!s.now, ovr: ovr === undefined ? null : ovr, clubs: ids.map((x) => ({ id: x, name: clubName(state, data, x, s.n), abbrev: abbrev(state, x) })), stats });
    const d = s.short ? unfold(s.short) : opts.season(s.n);
    for (const ev of d ? d.events : []) {
      // (who of the club played its 1v1 or 2v2 cup is not kept: it is the club's, not everybody's)
      if (ev.type === "tour" && ev.teamSize !== 3) continue;
      const at = clubOn(moves, ev.end || ev.start || "", end);
      const mine = ev.mode === 3 ? at >= 0 && ev.standings.find((x) => x.teamId === at) : ev.standings.find((x) => peopleOf(d, x).includes(id));
      const w = mine && worth(ev, mine.from, opts);
      if (w) honours.push({ ...entry(s.n, ev, mine, w, opts), clubId: ev.mode === 3 ? at : null, club: ev.mode === 3 ? clubName(state, data, at, s.n) : null });
    }
  }
  return {
    id,
    since: data.since,
    late: !!(data.since && state.startDate && data.since > state.startDate),
    seasons: rows.reverse(),
    moves: moves.filter((m) => m.to !== RETIRED || m.from !== FREE).map((m) => side(state, data, m)).reverse(),
    honours: honours.sort(newest),
    titles: count(honours),
  };
}
const side = (state, data, m) => ({ date: m.date, season: m.season, from: m.from, fromName: clubName(state, data, m.from), to: m.to, toName: clubName(state, data, m.to), fee: m.fee });

/**
 * A club's profile.
 * @param {any} state @param {any} data @param {number} id
 * @param {{ season: (n: number) => any, typeOf?: (ev: any) => string, label?: (n: number) => string | null }} opts
 */
function team(state, data, id, opts) {
  const names = new Map();
  const seasons = [...past(state, data), { season: state.season, players: state.players, now: true }];
  for (const h of seasons) for (const p of list(h.players)) if (p && p.name) names.set(p.id, p.name);
  const results = [];
  const rows = [];
  for (const h of seasons) {
    const d = h.short ? unfold(h.short) : opts.season(h.season);
    if (!d || !d.teams[id]) continue;
    const mine = [];
    for (const ev of d.events)
      for (const x of ev.standings) {
        const w = x.from && clubsOf(d, ev, x).includes(id) ? worth(ev, x.from, opts) : null;
        if (w) mine.push({ ...entry(h.season, ev, x, w, opts), who: whoOf(d, ev, x) });
      }
    results.push(...mine);
    const rank = d.ranking.find((x) => x.teamId === id) || {};
    rows.push({ season: h.season, seasonLabel: named(h.season, opts), now: !!h.now, world: rank.worldRank || null, region: rank.regionRank || null, points: rank.points || 0, titles: count(mine).all });
  }
  const here = new Set(list(state.players).map((p) => p && p.id));
  const moves = data.moves
    .filter((m) => m[3] === id || m[4] === id)
    .map(([date, season, pid, from, to, fee]) => ({ ...side(state, data, { date, season, from, to, fee }), pid, name: names.get(pid) || null, here: here.has(pid), in: to === id }))
    .filter((m) => m.name)
    .reverse();
  return { id, since: data.since, late: !!(data.since && state.startDate && data.since > state.startDate), titles: count(results), seasons: rows.reverse(), results: results.sort(newest), moves };
}

module.exports = { defaults, isCareer, clubNow, sync, keepPast, transfer, record, movesOf, clubOn, player, team, FREE, RETIRED, MAX_MOVES };
