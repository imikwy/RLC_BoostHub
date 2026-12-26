"use strict";

/**
 * Archive: the career's history, shaped for the page. Pure functions over the game's career state
 * (the window's S.career or the main process state). Nothing is ever written.
 *
 * Where the game keeps its past:
 *   state.seasonHistory[]  one entry per finished season (engine/season-history.js): teams (with the 1v1/2v2
 *                          sides, flagged duelSide), players, fixtures, events (3v3 events plus the finished
 *                          1v1/2v2 events, which have a `mode`), regionEvents, ranking
 *   state.events           this season's events of the own region and the international ones
 *   state.regionEvents     the other regions' events (the game keeps the last ten per region)
 *   state.duels            this season's 1v1/2v2 events and their sides
 *   state.fixtures         this season's series with their games
 *   state.ranking          this season's RLCS points
 *
 * Runs in the game window (ui.js reads it from ctx.archivesLib) and in Node (tests).
 */

const TITLE_KINDS = new Set(["open", "major", "worlds"]);
const KIND_ORDER = { worlds: 0, major: 1, lcq: 2, open: 3, finals: 0 };
const ROUND_ORDER = { group: 0, upper: 1, lower: 2, quarter: 3, semi: 4, final: 5 };

const cmp = (a, b) => (String(a || "") < String(b || "") ? -1 : String(a || "") > String(b || "") ? 1 : 0);
const num = (x) => Number(x) || 0;
const list = (x) => (Array.isArray(x) ? x : x && typeof x === "object" ? Object.values(x) : []);
const yearOf = (d) => Number(String(d || "").slice(0, 4)) || null;

/** "2025/26" from the first and last day of a season */
function yearsOf(start, end) {
  const a = yearOf(start);
  const b = yearOf(end);
  if (!a) return "";
  return b && b !== a ? `${a}/${String(b).slice(2)}` : String(a);
}

/** the first day of the season being played: its first event (the way the game cuts its history) */
function currentStart(state) {
  const days = list(state.events).map((e) => e && e.startDate).filter(Boolean).sort();
  return days[0] || state.startDate || state.currentDate || "";
}
function currentEnd(state) {
  const days = list(state.events).map((e) => e && e.endDate).filter(Boolean).sort();
  return days[days.length - 1] || state.currentDate || "";
}

/** every season of the save, newest first */
function seasons(state) {
  if (!state) return [];
  const out = list(state.seasonHistory)
    .filter((h) => h && h.season != null && h.season !== state.season)
    .map((h) => ({ season: h.season, current: false, start: h.startDate || "", end: h.endDate || "", years: yearsOf(h.startDate, h.endDate) }));
  const start = currentStart(state);
  const end = currentEnd(state);
  out.push({ season: state.season, current: true, start, end, years: yearsOf(start, end) });
  return out.sort((a, b) => b.season - a.season);
}

/** one season's raw data, the same shape for the season being played and for a finished one */
function source(state, n) {
  if (!state) return null;
  if (n == null || n === state.season) {
    const start = currentStart(state);
    const duels = state.duels && state.duels.season === state.season ? state.duels : null;
    const regionEvents = {};
    for (const [r, evs] of Object.entries(state.regionEvents || {})) {
      // the game keeps older regional events too: only this season's
      regionEvents[r] = list(evs).filter((e) => e && (!start || !e.startDate || cmp(e.startDate, start) >= 0));
    }
    return {
      season: state.season,
      current: true,
      start,
      end: currentEnd(state),
      regions: list(state.regions),
      userRegion: state.userRegion,
      today: state.currentDate,
      userTeamId: state.userTeamId,
      userPlayerId: state.userPlayerId,
      teams: list(state.teams),
      sides: duels ? list(duels.sides) : [],
      players: list(state.players),
      fixtures: list(state.fixtures),
      events: list(state.events),
      duelEvents: duels ? list(duels.events) : [],
      regionEvents,
      ranking: state.ranking || {},
    };
  }
  const h = list(state.seasonHistory).find((x) => x && x.season === n);
  if (!h) return null;
  const all = list(h.events);
  const teams = list(h.teams);
  return {
    season: h.season,
    current: false,
    start: h.startDate || "",
    end: h.endDate || "",
    regions: list(h.regions).length ? list(h.regions) : list(state.regions),
    userRegion: h.userRegion || state.userRegion,
    userTeamId: h.userTeamId != null ? h.userTeamId : state.userTeamId,
    userPlayerId: h.userPlayerId != null ? h.userPlayerId : state.userPlayerId,
    teams: teams.filter((t) => t && !t.duelSide),
    sides: teams.filter((t) => t && t.duelSide),
    players: list(h.players),
    fixtures: list(h.fixtures),
    events: all.filter((e) => e && !e.mode),
    duelEvents: all.filter((e) => e && e.mode),
    regionEvents: h.regionEvents || {},
    ranking: h.ranking || {},
  };
}

// ---------------------------------------------------------------- places

/**
 * Which round knocked a team out, from a slot id like "E1000P-sfa" or "E1000A-dec2":
 * teams out in the same round share their place (3–4, 5–6 ...).
 */
function roundKey(slotId) {
  const m = /^[A-Z]\d+([A-Z])-(.+)$/.exec(String(slotId || ""));
  if (!m) return null;
  let r = m[2];
  if (m[1] !== "P") return "g:" + r.replace(/\d+$/, "").replace(/[ab]$/, ""); // both groups' elim1/elim2, dec1/dec2
  if (/^(sf|qf)/.test(r)) r = r.slice(0, 2); // sfa/sfb, sf1/sf2
  else r = r.replace(/[ab]$/, ""); // lbr1a/lbr1b
  return "p:" + r;
}

/** team id -> the round it went out in ("champ" for the winner) */
function exits(ev) {
  const out = new Map();
  for (const sl of list(ev.slots)) {
    if (!sl || sl.winner == null || sl.teamA == null || sl.teamB == null) continue;
    const loser = sl.winner === sl.teamA ? sl.teamB : sl.teamA;
    out.set(loser, roundKey(sl.id)); // slots are in round order: the last loss counts
  }
  if (ev.championId != null) out.set(ev.championId, "champ");
  return out;
}

/**
 * Final standings with shared places. `rows` are sorted by place and have teamId, place, and maybe
 * points and prize. Teams out in the same round share a place; without slots, equal points and prize do.
 */
function sharePlaces(ev, rows) {
  const out = exits(ev);
  const res = [];
  let start = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const prev = rows[i - 1];
    let same = false;
    if (prev) {
      const a = out.get(prev.teamId);
      const b = out.get(r.teamId);
      if (a && b) same = a === b && a !== "champ";
      else same = (prev.points != null || prev.prize != null) && prev.points === r.points && prev.prize === r.prize;
    }
    if (!same) start = i;
    res.push({ ...r, from: start + 1 });
  }
  // the end of each shared run, for labels like "5–8"
  for (let i = res.length - 1; i >= 0; i--) {
    const next = res[i + 1];
    res[i].to = next && next.from === res[i].from ? next.to : i + 1;
    res[i].label = res[i].to > res[i].from ? `${res[i].from}–${res[i].to}` : String(res[i].from);
  }
  return res;
}

// ---------------------------------------------------------------- events

/** stage of a slot: group (with its letter) or a playoff round */
function roundOf(sl) {
  const m = /^[A-Z]\d+([A-Z])-/.exec(String(sl.id || ""));
  const group = m && m[1] !== "P" ? m[1] : null;
  if (group) return { round: "group", group };
  const st = String(sl.stage || "");
  return { round: ROUND_ORDER[st] != null ? st : "upper", group: null };
}

function seriesOf(src, ev, fixtures) {
  const out = [];
  list(ev.slots).forEach((sl, i) => {
    if (!sl || sl.teamA == null || sl.teamB == null || sl.winner == null) return;
    let wa = null;
    let wb = null;
    if (sl.winsW != null) {
      wa = sl.winner === sl.teamA ? sl.winsW : sl.winsL;
      wb = sl.winner === sl.teamA ? sl.winsL : sl.winsW;
    } else if (sl.fixtureId != null && fixtures.has(sl.fixtureId)) {
      const f = fixtures.get(sl.fixtureId);
      const aHome = f.homeId === sl.teamA;
      wa = aHome ? num(f.homeWins) : num(f.awayWins);
      wb = aHome ? num(f.awayWins) : num(f.homeWins);
    }
    const { round, group } = roundOf(sl);
    out.push({ id: sl.id, i, round, group, a: sl.teamA, b: sl.teamB, wa, wb, winner: sl.winner, bestOf: sl.bestOf || null, fixtureId: sl.fixtureId != null ? sl.fixtureId : null });
  });
  return out.sort((x, y) => ROUND_ORDER[x.round] - ROUND_ORDER[y.round] || cmp(x.group, y.group) || x.i - y.i);
}

function stageOf(ev, today) {
  if (ev.skipped) return "skipped";
  if (ev.stage === "done") return "done";
  // the game draws the groups weeks before the first day: drawn is not running
  if (today && ev.startDate && ev.startDate > today && !list(ev.slots).some((s) => s && s.winner != null)) return "pending";
  if (ev.stage === "pending" || !ev.stage) return list(ev.slots).some((s) => s && s.winner != null) ? "live" : "pending";
  return "live";
}

/** a 3v3 event of the game */
function gameEvent(src, ev, region, fixtures) {
  const rows = list(ev.standings)
    .filter((s) => s && s.teamId != null)
    .sort((a, b) => num(a.placement) - num(b.placement))
    .map((s) => ({ teamId: s.teamId, place: num(s.placement), points: s.points != null ? s.points : null, prize: s.prize != null ? s.prize : null }));
  const stage = stageOf(ev, src.today);
  const standings = stage === "done" ? sharePlaces(ev, rows) : [];
  const champion = ev.championId != null ? ev.championId : standings[0] ? standings[0].teamId : null;
  return {
    key: (region && !ev.international && ev.regionId ? "r" : "g") + ev.id,
    type: "rlcs",
    kind: ev.kind || "open",
    ...(ev.key ? { of: ev.key } : {}), // a recorded season's event: what it is says its key (historical plugin)
    mode: 3,
    name: ev.name || "",
    region: ev.international ? null : region || ev.regionId || src.userRegion || null,
    international: !!ev.international,
    start: ev.startDate || "",
    end: ev.endDate || "",
    stage,
    champion: stage === "done" ? champion : null,
    championName: null,
    size: list(ev.field).length || standings.length,
    standings,
    series: seriesOf(src, ev, fixtures),
  };
}

/** a 1v1 or 2v2 event of the game (state.duels): the sides are players, not clubs */
function duelEvent(src, ev, fixtures) {
  const rows = list(ev.placings)
    .filter(Boolean)
    .sort((a, b) => num(a.place) - num(b.place))
    .map((p) => ({ teamId: p.teamId != null ? p.teamId : null, place: num(p.place), points: null, prize: p.prize != null ? p.prize : null, name: p.name || "", playerIds: list(p.playerIds) }));
  const stage = stageOf(ev, src.today);
  const standings = stage === "done" ? sharePlaces(ev, rows) : [];
  return {
    key: "d" + ev.id,
    type: "duel",
    kind: ev.kind === "finals" ? "worlds" : ev.kind || "open",
    mode: num(ev.mode) || 1,
    name: ev.name || "",
    region: ev.regionId || null,
    international: !ev.regionId,
    start: ev.startDate || "",
    end: ev.endDate || "",
    stage,
    champion: stage === "done" ? (ev.championId != null ? ev.championId : standings[0] ? standings[0].teamId : null) : null,
    championName: stage === "done" ? ev.championName || (standings[0] && standings[0].name) || null : null,
    size: list(ev.field).length || standings.length,
    standings,
    series: seriesOf(src, ev, fixtures),
  };
}

/**
 * An event of the tournaments plugin (the season circuit's cups, LANs and invitationals, the Kick-Off, the Club
 * Championship, the user's own tournaments): the same entry as the game's events. t: one of the plugin's cards
 * (current season) or archive summaries (finished), as the plugin's view shows them in the window
 * (state.rlcCore.plugins.tournaments: list, archive).
 */
const TOUR_STAGE = { announced: "pending", inviting: "pending", planned: "pending", running: "live", done: "done" };
function tourEvent(src, t) {
  const circuit = t.circuit || null;
  const tier = circuit ? circuit.tier : t.ai ? "region" : "own";
  const intl = tier === "intl" || tier === "rlcs-top";
  const stage = TOUR_STAGE[t.status] || "pending";
  const res = t.result || null;
  const rows = (res && Array.isArray(res.placings) ? res.placings : [])
    .filter((p) => p && p.teamId != null)
    .sort((a, b) => num(a.place) - num(b.place))
    .map((p) => ({ teamId: p.teamId, place: num(p.place), points: null, prize: p.prize != null ? p.prize : null }));
  const standings = stage === "done" ? sharePlaces({ slots: [] }, rows) : [];
  const champion = stage === "done" ? (res && res.champion != null ? res.champion : t.champion != null ? t.champion : standings[0] ? standings[0].teamId : null) : null;
  return {
    key: "t" + t.id,
    type: "tour",
    kind: tier === "own" ? "own" : tier === "rlcs-top" || tier === "rlcs" ? "rlcs" : "cup",
    tier,
    label: (circuit && circuit.short) || null,
    mode: 3,
    teamSize: num(t.teamSize) || 3,
    name: t.name || "",
    region: intl ? null : src.userRegion || null,
    international: intl,
    start: t.startDate || "",
    end: t.endDate || t.startDate || "",
    stage,
    champion,
    championName: null,
    size: num(t.size) || standings.length,
    standings,
    series: [],
    host: typeof t.host === "string" ? t.host : t.host && t.host.name ? t.host.name : null,
    prize: t.prize != null ? t.prize : null,
    lan: !!t.lan,
    city: (circuit && circuit.city) || null,
    plugin: "tournaments",
  };
}
/** the tournaments of a season: the plugin's cards (this season) and its archive (finished, every season) */
function tourEventsOf(src, tours) {
  if (!tours) return [];
  const out = [];
  const seen = new Set();
  if (src.current) {
    for (const t of list(tours.list)) {
      if (!t || t.status === "cancelled" || !t.startDate) continue;
      if (src.start && cmp(t.startDate, src.start) < 0 && t.status === "done") continue;
      seen.add(t.id);
      out.push(tourEvent(src, t));
    }
  }
  // the last cups of a season stay among the running ones for a while after it, finished
  const past = src.current ? [] : list(tours.list).filter((t) => t && t.status === "done");
  for (const t of [...past, ...list(tours.archive)]) {
    if (!t || seen.has(t.id) || t.status === "cancelled" || !t.startDate) continue;
    const inSeason = t.season != null ? t.season === src.season : (!src.start || cmp(t.startDate, src.start) >= 0) && (!src.end || cmp(t.startDate, src.end) <= 0);
    if (!inSeason) continue;
    seen.add(t.id);
    out.push(tourEvent(src, t));
  }
  return out;
}

// ---------------------------------------------------------------- a season

/**
 * Everything the page shows for one season.
 * @param {any} state the career
 * @param {number} [n] the season (default: the one being played)
 * @param {{ list?: any[], archive?: any[] }} [tours] the tournaments plugin's events (window: its view in the snapshot)
 */
function season(state, n, tours) {
  const src = source(state, n == null ? state && state.season : Number(n));
  if (!src) return null;
  const fixtures = new Map(src.fixtures.filter((f) => f && f.id != null).map((f) => [f.id, f]));
  const events = [];
  for (const ev of src.events) if (ev && ev.kind) events.push(gameEvent(src, ev, ev.international ? null : src.userRegion, fixtures));
  for (const [r, evs] of Object.entries(src.regionEvents || {})) {
    if (r === src.userRegion) continue;
    for (const ev of list(evs)) if (ev && ev.kind) events.push(gameEvent(src, ev, r, fixtures));
  }
  for (const ev of src.duelEvents) if (ev && !ev.skipped) events.push(duelEvent(src, ev, fixtures));
  for (const ev of tourEventsOf(src, tours)) events.push(ev);
  events.sort((a, b) => cmp(a.start, b.start) || b.mode - a.mode || (a.international === b.international ? 0 : a.international ? -1 : 1) || cmp(a.region, b.region) || cmp(a.name, b.name));

  const teams = {};
  for (const t of src.teams) {
    if (!t || t.id == null || t.national) continue;
    teams[t.id] = { id: t.id, name: t.name || "?", abbrev: t.abbrev || "", logo: t.logo || null, colors: t.colors || null, region: t.region || null };
  }
  const players = new Map(src.players.filter((p) => p && p.id != null).map((p) => [p.id, p]));
  const sides = {};
  for (const s of src.sides) {
    if (!s || s.id == null) continue;
    // the club behind a 1v1/2v2 side: stored on the side, else the club of its first player that season
    let club = s.clubId != null ? s.clubId : null;
    if (club == null) {
      const p = players.get(list(s.playerIds)[0]);
      club = p && teams[p.teamId] ? p.teamId : null;
    }
    sides[s.id] = { id: s.id, name: s.name || "?", abbrev: s.abbrev || "", logo: s.logo || null, region: s.region || null, club, playerIds: list(s.playerIds), duel: true };
  }

  const titles = {};
  for (const ev of events) {
    if (ev.type === "rlcs" && ev.stage === "done" && ev.champion != null && TITLE_KINDS.has(ev.kind)) titles[ev.champion] = (titles[ev.champion] || 0) + 1;
  }
  const ranking = rankingOf(src, teams, titles);

  return {
    season: src.season,
    current: src.current,
    start: src.start,
    end: src.end,
    years: yearsOf(src.start, src.end),
    regions: src.regions.map((r) => ({ id: r.id, name: r.name || r.id, short: r.short || String(r.id || "").toUpperCase() })),
    userRegion: src.userRegion,
    userTeamId: src.userTeamId,
    userPlayerId: src.userPlayerId,
    teams,
    sides,
    events,
    ranking,
    titles,
  };
}

/** RLCS points of every club, best first, with the rank in its region and in the world */
function rankingOf(src, teams, titles) {
  const rows = Object.values(teams).map((t) => ({ teamId: t.id, region: t.region, points: num(src.ranking[t.id]), titles: titles[t.id] || 0 }));
  rows.sort((a, b) => b.points - a.points || a.teamId - b.teamId);
  const perRegion = {};
  rows.forEach((r, i) => {
    r.worldRank = i + 1;
    perRegion[r.region] = (perRegion[r.region] || 0) + 1;
    r.regionRank = perRegion[r.region];
  });
  return rows;
}

/** look up a club or a 1v1/2v2 side of a shaped season */
function who(data, id) {
  if (id == null || !data) return null;
  return data.teams[id] || data.sides[id] || null;
}

/** events of a shaped season for one filter: "all", "intl" or a region id */
function filterEvents(data, region, opts) {
  const duels = !opts || opts.duels !== false;
  return data.events.filter((ev) => {
    if (!duels && ev.type === "duel") return false;
    if (!region || region === "all") return true;
    if (region === "intl") return ev.region == null;
    return ev.region === region;
  });
}

// ---------------------------------------------------------------- a team through the seasons

/**
 * A club's whole history: one row per season it played, newest first.
 * @param {any} state
 * @param {number} teamId
 * @param {(n: number) => any} [get] a shaped season by number (to reuse a cache)
 */
function team(state, teamId, get) {
  const id = Number(teamId);
  const shaped = get || ((n) => season(state, n));
  const rows = [];
  for (const s of seasons(state)) {
    const d = shaped(s.season);
    if (!d || !d.teams[id]) continue;
    const t = d.teams[id];
    const rank = d.ranking.find((r) => r.teamId === id) || {};
    const results = [];
    for (const ev of d.events) {
      if (ev.type === "rlcs") {
        const p = ev.standings.find((x) => x.teamId === id);
        if (p) results.push(resultRow(ev, p, null));
        else if (ev.stage !== "done" && ev.stage !== "pending" && ev.series.some((x) => x.a === id || x.b === id)) results.push(resultRow(ev, null, null));
      } else {
        // 1v1/2v2: every side that played for this club
        for (const p of ev.standings) {
          const side = d.sides[p.teamId];
          const club = side ? side.club : null;
          const mine = club === id || (club == null && list(p.playerIds).some((pid) => (t.playerIds || []).includes(pid)));
          if (mine) results.push(resultRow(ev, p, p.name || (side && side.name) || null));
        }
      }
    }
    rows.push({
      season: s.season,
      years: s.years,
      current: s.current,
      name: t.name,
      abbrev: t.abbrev,
      logo: t.logo,
      region: t.region,
      points: rank.points || 0,
      regionRank: rank.regionRank || null,
      worldRank: rank.worldRank || null,
      titles: results.filter((r) => r.place === 1 && r.mode === 3 && TITLE_KINDS.has(r.kind)).length,
      results,
    });
  }
  const last = rows[0] || null;
  const titleKinds = {};
  for (const r of rows) for (const x of r.results) if (x.place === 1 && x.mode === 3 && TITLE_KINDS.has(x.kind)) titleKinds[x.kind] = (titleKinds[x.kind] || 0) + 1;
  const duelTitles = rows.reduce((n, r) => n + r.results.filter((x) => x.place === 1 && x.mode !== 3).length, 0);
  const ranks = rows.filter((r) => !r.current && r.worldRank).map((r) => r.worldRank);
  return {
    teamId: id,
    name: last ? last.name : "?",
    abbrev: last ? last.abbrev : "",
    logo: last ? last.logo : null,
    region: last ? last.region : null,
    seasons: rows,
    titles: Object.values(titleKinds).reduce((a, b) => a + b, 0),
    titleKinds,
    duelTitles,
    finals: rows.reduce((n, r) => n + r.results.filter((x) => x.mode === 3 && x.place != null && x.place <= 2).length, 0),
    bestWorldRank: ranks.length ? Math.min(...ranks) : null,
  };
}

function resultRow(ev, p, names) {
  return {
    key: ev.key,
    kind: ev.kind,
    mode: ev.mode,
    name: ev.name,
    region: ev.region,
    start: ev.start,
    stage: ev.stage,
    place: p ? p.from : null,
    label: p ? p.label : null,
    size: ev.size,
    prize: p ? p.prize : null,
    names,
  };
}

/** titles of every club over all seasons (3v3 Opens, Majors and Worlds) */
function allTitles(state, get) {
  const shaped = get || ((n) => season(state, n));
  const out = {};
  for (const s of seasons(state)) {
    const d = shaped(s.season);
    if (!d) continue;
    for (const [id, n] of Object.entries(d.titles)) out[id] = (out[id] || 0) + n;
  }
  return out;
}

module.exports = {
  tourEvent,
  tourEventsOf, seasons, source, season, team, allTitles, filterEvents, who, roundKey, sharePlaces, yearsOf, TITLE_KINDS, KIND_ORDER };
// in the game window the files of a plugin share its ctx: ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.archivesLib = module.exports;
