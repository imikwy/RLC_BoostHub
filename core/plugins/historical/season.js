"use strict";

/**
 * The recorded seasons as a career: the calendar of a season, who plays in which event, results, points and titles.
 * The records (records.js) say how a season was played; who wins is up to the career.
 *
 * In the save, state.historical = {
 *   version: 2, activeKey, label, endDate, phase (the split), inactive, moved (squads.js), last (who finished where in
 *   the leagues of the season before), fixtures, joined (regions.js), userBorn, useSeriesPreset, eraBots,
 *   rosters (rosters.js: "free" or "draft", nothing: as it was) }
 * Events have the game's fields and: key, phase, stages, at, field, entries (where the field comes from), noTitle.
 */

const R = require("./records");
const S = require("./stages");
const Q = require("./squads");
const E = require("../ewc/engine");
const { isQualifier, opensWide } = require("./view");

const { addDays, daysBetween } = E.dates;
const later = (a, b) => (a > b ? a : b);
const list = (x) => (Array.isArray(x) ? x : []);
/** how long before its start an event is drawn, at the earliest */
const DRAW = 6;
/** a season opens this many days before its first event */
const PRESEASON = 21;

// ------------------------------------------------------------------ events of a season

const plansOf = (era) => (era.byKey = era.byKey || new Map(era.events.map((e) => [e.key, e])));
const planOf = (state, ev) => {
  const era = R.eraOf(state);
  return era && ev ? plansOf(era).get(ev.key) || null : null;
};

function makeEvent(state, plan, id, index) {
  const world = plan.region === "world";
  const ev = {
    id,
    key: plan.key,
    index,
    season: state.season,
    kind: plan.kind,
    name: plan.name,
    region: plan.region,
    startDate: plan.start,
    endDate: plan.end,
    stage: "pending",
    phase: plan.phase,
    split: plan.phase + 1,
    stages: plan.stages.map((s) => ({ ...s })),
    at: 0,
    field: [],
    groups: [],
    slots: [],
    standings: [],
  };
  if (plan.div) ev.division = plan.div;
  if (plan.kind === "lcq") ev.noTitle = 1;
  if (isQualifier(ev)) ev.qualifier = 1;
  if (world) ev.international = true;
  if (plan.lan) Object.assign(ev, { lan: true, city: plan.city || null });
  if (plan.slots) ev.regionSlots = Object.fromEntries(Object.entries(plan.slots).filter(([r]) => r !== "*").map(([r, s]) => [r, s.take]));
  // where its clubs come from, for the pages ("Top 8 go to ...")
  const refs = [...list(plan.field), ...Object.values(plan.slots || {}).flatMap((s) => [s, s.and])].filter(Boolean);
  const entries = refs.filter((r) => r.from).map((r) => ({ from: r.from, take: r.take, ...(r.skip ? { skip: r.skip } : {}) }));
  if (entries.length) ev.entries = entries;
  const points = [...new Set(refs.flatMap((r) => r.points || []))];
  if (points.length) ev.pointsFrom = points;
  return ev;
}

/** begin the season the career has reached: people, clubs, calendar */
function begin(state, id, game) {
  const h = state.historical;
  const era = R.eraOf(state);
  if (!era) throw new Error(`no records of season ${state.season}`);
  h.phase = 0;
  h.moved = null;
  // (the game begins every season in October; these began when they did)
  const day = h.endDate ? later(addDays(h.endDate, 1), addDays(era.start, -PRESEASON)) : addDays(era.start, -PRESEASON);
  state.currentDate = day;
  if (state.lastProcessedDate) state.lastProcessedDate = day;
  Object.assign(h, { version: 2, activeKey: era.key, label: era.label, endDate: era.end });
  ageUser(state, h);
  Q.apply(state, game, { season: true });
  const first = Math.max(1000, id || 0);
  state.events = era.events.map((plan, i) => makeEvent(state, plan, first + i, i + 1));
  if (state.ranking && Object.keys(state.ranking).length) state.lastRanking = { ...state.ranking };
  state.ranking = {};
  state.splitRanking = {};
  return state.events;
}

/**
 * A career from before the qualifiers were marked: its events and matches get the mark, so that the record book can
 * leave them out. The stats already in the players stay. Once per save.
 */
function markQualifiers(state) {
  const h = state.historical;
  if (h.marked) return false;
  const all = (x) => [...list(x.events), ...Object.values(x.regionEvents || {}).flatMap(list)];
  for (const part of [state, ...list(state.seasonHistory)]) {
    const by = new Map();
    for (const ev of all(part)) {
      if (!ev || !ev.key) continue;
      const first = list(ev.stages)[0];
      if (isQualifier(ev)) ev.qualifier = 1;
      else if (first && first.key && opensWide(ev, ev.open ? ev.open.field : list(first.parts).length === 1 ? list(first.parts[0].seeds).length : 0)) ev.qualifierStage = first.key;
      else continue;
      by.set(ev.id, ev.qualifier ? null : new Set(list(ev.slots).filter((m) => m.k === first.key).map((m) => m.fixtureId)));
    }
    for (const f of [...list(part.fixtures), ...(part === state ? list(h.fixtures) : [])]) if (f && by.has(f.eventId) && (!by.get(f.eventId) || by.get(f.eventId).has(f.id))) f.qualifier = 1;
  }
  h.marked = 1;
  return true;
}

/** a season is half a year in the early RLCS: you get older by the calendar, not by the season */
function ageUser(state, h) {
  const me = list(state.players).find((p) => p.isUser);
  if (!me) return;
  if (!h.userBorn) h.userBorn = addDays(state.currentDate, -Math.round((me.age + 0.4) * 365.25));
  me.age = Math.max(14, Math.floor(daysBetween(h.userBorn, state.currentDate) / 365.25));
}

// ------------------------------------------------------------------ who plays

const area = (r) => (/^apac/.test(r || "") ? "apac" : r);
const clubsIn = (state, region) => state.teams.filter((t) => !t.national && !t.resting && t.playerIds.length >= 3 && (t.region === region || (region === "apac" && area(t.region) === "apac")));
const matches = (pattern, key) => (pattern[0] === "*" ? key.endsWith(pattern.slice(1)) : pattern.endsWith("*") ? key.startsWith(pattern.slice(0, -1)) : key === pattern);

/**
 * Qualifiers: points on top of the strength for a club that played in the league (2) or in the Rival Series, a
 * regional or a main qualifier (1) that season. The records hold only a few series of the many clubs that never came
 * that far, so these look nearly as strong as a league club, and in a field of 64 the big names went out too often.
 */
const EDGE = { 2: 9, 1: 4 };

function helper(state) {
  const players = new Map(state.players.map((p) => [p.id, p]));
  const kept = new Map();
  const strength = (id) => {
    if (kept.has(id)) return kept.get(id);
    const t = state.teams.find((x) => x.id === id);
    const men = t ? (t.lineup.length >= 3 ? t.lineup : t.playerIds).slice(0, 3) : [];
    const s = men.length ? men.reduce((n, p) => n + ((players.get(p) || {}).ratingExact || (players.get(p) || {}).rating || 50), 0) / men.length : 40;
    kept.set(id, s);
    return s;
  };
  const best = (region) => clubsIn(state, region).map((t) => t.id).sort((a, b) => strength(b) - strength(a) || a - b);
  // how good a club is in a qualifier: its strength and how far it came that season for real
  const era = R.eraOf(state);
  const level = new Map(era ? era.clubs.map((c) => [c.key, c.level]) : []);
  const edge = new Map(state.teams.map((t) => [t.id, EDGE[level.get(t.historyKey)] || 0]));
  // (free rosters: what a club did for real says little about who plays there now; the strongest of a region have it)
  if (state.historical.rosters)
    for (const r of new Set(state.teams.map((t) => t.region))) clubsIn(state, r).map((t) => t.id).sort((a, b) => strength(b) - strength(a)).forEach((id, i) => edge.set(id, i < 10 ? EDGE[2] : i < 24 ? EDGE[1] : 0));
  const form = (id) => strength(id) + (edge.get(id) || 0);
  const entrants = (region) => best(region).sort((a, b) => form(b) - form(a));
  return { strength, best, form, entrants };
}

/** the ranking over some events: [clubId], most points first */
function ranking(state, patterns, region) {
  const points = new Map();
  for (const e of state.events)
    if (e.stage === "done" && patterns.some((p) => matches(p, e.key)))
      for (const r of e.standings) if (r.points) points.set(r.teamId, (points.get(r.teamId) || 0) + r.points);
  const here = new Set(clubsIn(state, region).map((t) => t.id));
  return [...points].filter(([id]) => here.has(id)).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map((x) => x[0]);
}

/** the places of an event of last season: a club, or the club its players went to (the place belongs to the players) */
function lastPlaces(state, key) {
  const was = (state.historical.last || {})[key];
  if (!was) return null;
  const on = new Map(state.players.filter((p) => p.teamId >= 0).map((p) => [p.id, p.teamId]));
  const here = new Set(state.teams.filter((t) => !t.resting).map((t) => t.id));
  return was.map(({ id, men }) => {
    const now = {};
    for (const m of men || []) if (here.has(on.get(m))) now[on.get(m)] = (now[on.get(m)] || 0) + 1;
    const [to] = Object.entries(now).sort((a, b) => b[1] - a[1]);
    // (free rosters: players come and go, the place is the club's as long as there is the club)
    if (id === state.userTeamId || (state.historical.rosters && here.has(id))) return id;
    return to && to[1] > 1 && Number(to[0]) !== state.userTeamId ? Number(to[0]) : here.has(id) ? id : null;
  });
}

/** the clubs that really were in an event, as clubs of this career */
function recordedIn(state, plan) {
  const by = new Map(state.teams.filter((t) => t.historyKey && !t.resting).map((t) => [t.historyKey, t.id]));
  return list(plan.teams).map((k) => by.get(k)).filter((x) => x != null);
}

/** the clubs one entry of a field stands for; null while its events are still being played */
function entry(state, plan, ref, region, H) {
  const cut = (ids) => ids.slice(ref.skip || 0, (ref.skip || 0) + (ref.take == null ? 999 : ref.take));
  if (ref.from) {
    const e = state.events.find((x) => x.key === ref.from);
    return e && e.stage === "done" ? cut(e.standings.map((r) => r.teamId)) : null;
  }
  if (ref.points) return cut(ranking(state, ref.points, region));
  if (ref.last) {
    const ids = lastPlaces(state, ref.last);
    if (ids) return cut(ids).filter((x) => x != null);
    // (the first season of a career: the clubs that had this place for real)
    const era = R.eraOf(state);
    const others = new Set(list(plan.field).filter((f) => f.from).flatMap((f) => recordedIn(state, plansOf(era).get(f.from) || {})));
    const own = recordedIn(state, plan).filter((id) => !others.has(id)).sort((a, b) => H.strength(b) - H.strength(a));
    const before = list(plan.field).filter((f) => f.last && f !== ref);
    const skip = before.slice(0, list(plan.field).filter((f) => f.last).indexOf(ref)).reduce((n, f) => n + f.take, 0);
    return own.slice(skip, skip + ref.take);
  }
  if (ref.invited) {
    const era = R.eraOf(state);
    const others = new Set(list(plan.field).filter((f) => f.from).flatMap((f) => recordedIn(state, plansOf(era).get(f.from) || {})));
    const own = recordedIn(state, plan);
    return [...own.filter((x) => !others.has(x)), ...own.filter((x) => others.has(x))].slice(0, ref.invited);
  }
  return [];
}

/** clubs that need no qualifier: they are in an event it leads to (or in one after that) already */
function safeFrom(state, key, H, seen = new Set()) {
  const out = new Set();
  if (seen.has(key)) return out;
  seen.add(key);
  const all = R.eraOf(state).events;
  const here = (all.find((p) => p.key === key) || {}).region;
  for (const plan of all) {
    // a place kept from last season, in whichever league
    if (plan.region === here) for (const f of list(plan.field)) if (f.last) for (const id of entry(state, plan, f, plan.region, H) || []) out.add(id);
    if (!list(plan.field).some((f) => f.from === key)) continue;
    for (const f of plan.field) if (f.from !== key && !f.open && !f.best) for (const id of entry(state, plan, f, plan.region, H) || []) out.add(id);
    for (const id of safeFrom(state, plan.key, H, seen)) out.add(id);
  }
  return out;
}

/** has everything this event waits for been played */
function ready(state, plan) {
  const refs = [...list(plan.field), ...Object.values(plan.slots || {}).flatMap((s) => [s, s.and])].filter(Boolean);
  for (const r of refs) {
    if (r.from && !state.events.some((e) => e.key === r.from && e.stage === "done")) return false;
    if (r.points) for (const e of state.events) if (e.stage !== "done" && e.key !== plan.key && e.endDate < plan.start && r.points.some((p) => matches(p, e.key))) return false;
  }
  return true;
}

/** the field of an event, best seed first */
function fieldOf(state, plan) {
  const H = helper(state);
  const out = [];
  const add = (ids, most = 999) => {
    for (const id of ids) if (out.length < most && id != null && !out.includes(id)) out.push(id);
  };
  if (plan.slots) return worldField(state, plan, H);
  const me = state.teams.find((t) => t.id === state.userTeamId);
  let size = 0;
  for (const f of plan.field) {
    if (f.open) {
      size = Math.max(size, f.open);
      const safe = safeFrom(state, plan.key, H);
      const free = H.entrants(plan.region).filter((id) => !safe.has(id) && !out.includes(id));
      // (whoever wants to may enter an open qualifier: you always do)
      if (me && free.indexOf(me.id) >= f.open - out.length) free.splice(Math.max(0, f.open - out.length - 1), 0, ...free.splice(free.indexOf(me.id), 1));
      add(free, f.open);
      continue;
    }
    const n = f.take || f.best || f.invited;
    size += n;
    const before = out.length;
    if (f.best) add(H.best(plan.region).filter((id) => !out.includes(id)).slice(0, n));
    else add(entry(state, plan, f, plan.region, H) || [], before + n);
    // nobody ranked yet, or a club is gone: the strongest without a place
    if (out.length < before + n && !f.invited) {
      const safe = plan.kind === "lcq" ? safeFrom(state, plan.key, H) : new Set();
      const next = [...recordedIn(state, plan), ...H.best(plan.region)].filter((id) => !out.includes(id) && !safe.has(id));
      add(next, before + n);
    }
  }
  return out.slice(0, size || 999);
}

/** an international event: every region's places, the regions' firsts seeded first */
function worldField(state, plan, H) {
  const rows = [];
  const used = new Set();
  const give = (region, ids, take) => {
    let n = 0;
    for (const id of ids) {
      if (n >= take) break;
      if (id == null || used.has(id)) continue;
      used.add(id);
      rows.push({ id, rank: n++, region });
    }
    return n;
  };
  const slots = Object.entries(plan.slots).sort((a, b) => Number(b[0] === "*") - Number(a[0] === "*"));
  for (const [region, s] of slots) {
    const want = s.take - (s.and ? s.and.take : 0);
    let got = give(region, s.from ? (state.events.find((e) => e.key === s.from) || { standings: [] }).standings.map((r) => r.teamId) : ranking(state, s.points, region), want);
    if (s.and) got += give(region, entry(state, plan, { from: s.and.from, take: 8 }, region, H) || [], s.and.take);
    if (region !== "*" && got < s.take) give(region, H.best(region), s.take - got);
  }
  // the place somebody won on top comes out of the biggest region's
  const size = slots.reduce((n, [r, s]) => n + (r === "*" ? 0 : s.take), 0);
  while (rows.length > size) {
    const many = {};
    for (const r of rows) many[r.region] = (many[r.region] || 0) + 1;
    const [most] = Object.entries(many).sort((a, b) => b[1] - a[1])[0];
    rows.splice(rows.findLastIndex((r) => r.region === most), 1);
  }
  return rows.sort((a, b) => (a.rank < 2 ? a.rank : 2) - (b.rank < 2 ? b.rank : 2) || H.strength(b.id) - H.strength(a.id)).map((r) => r.id);
}

// ------------------------------------------------------------------ day by day

/** a match nobody watches: qualifiers without you. Better players win more of their games: 10 points are 3 of 4. */
function simulator(state, ev, game) {
  const H = helper(state);
  return (m) => {
    const rand = game.makeRand(R.hash(`${state.season}/${ev.id}/${m.id}/${m.teamA}-${m.teamB}/${state.nextId}`));
    const chance = 1 / (1 + 10 ** ((H.form(m.teamB) - H.form(m.teamA)) / 20));
    const need = Math.ceil((m.bestOf || 5) / 2);
    const s = [0, 0];
    while (Math.max(...s) < need) s[rand() < chance ? 0 : 1]++;
    return { winner: s[0] > s[1] ? m.teamA : m.teamB, score: s };
  };
}

/** play an event on: true when it is over */
function play(state, ev, game) {
  const byId = game.fixtures;
  const me = state.userTeamId;
  const preset = state.historical.useSeriesPreset;
  // qualifiers, and the open bracket a big event begins with: only your own matches are played out, and no stats count
  const quiet = (key) => !!ev.qualifier || (ev.qualifierStage != null && ev.qualifierStage === key);
  const over = S.run(ev, {
    today: state.currentDate,
    dateOf: (day) => later(addDays(ev.startDate, day), state.currentDate),
    fixture: (id) => byId().get(id) || null,
    create(m, date) {
      if (preset && !m.sets) m.bestOf = game.ev.bestOfFor(ev.kind, m.stage, state.seriesLength) || m.bestOf;
      const f = E.makeFixture(state, ev, m, { eventId: ev.id, date, round: m.round || 0, ...(quiet(m.k) ? { qualifier: 1 } : {}), ...(m.allGames && !preset ? { historicalGames: m.bestOf } : {}) });
      byId().set(f.id, f);
      return f;
    },
    internal: (m) => m.teamA !== me && m.teamB !== me && quiet(m.k),
    simulate: simulator(state, ev, game),
  });
  const st = ev.stages[ev.at];
  ev.stage = over ? "done" : ev.at === ev.stages.length - 1 && st && S.isBracket(st) ? "playoffs" : "groups";
  ev.groups = ev.stages.flatMap((s) => (S.isBracket(s) ? [] : list(s.parts).map((p) => ({ prefix: p.prefix.slice(0, -1), seeds: p.seeds }))));
  return over;
}

/** an event is over: places, points and titles */
function finish(state, ev) {
  const plan = planOf(state, ev) || {};
  const H = helper(state);
  const order = S.finalOrder(ev).flatMap((t) => (t.length > 1 ? [...t].sort((a, b) => H.strength(b) - H.strength(a)) : t));
  for (const id of ev.field) if (!order.includes(id)) order.push(id);
  const at = (place, i) => (list(plan.prizes).find((p) => place >= p[0] && place <= p[1]) || [])[i] || 0;
  ev.standings = order.map((teamId, i) => ({ teamId, placement: i + 1, points: at(i + 1, 3), prize: at(i + 1, 2) }));
  ev.championId = order.length ? order[0] : null;
  ev.stage = "done";
  for (const r of ev.standings) {
    if (!r.points) continue;
    state.ranking[r.teamId] = (state.ranking[r.teamId] || 0) + r.points;
    const split = (state.splitRanking[ev.split] = state.splitRanking[ev.split] || {});
    split[r.teamId] = (split[r.teamId] || 0) + r.points;
  }
  award(state, ev);
  // (the bracket needs neither the seeds of its groups nor who waited)
  for (const s of ev.stages) {
    delete s.waiting;
    delete s.gone;
    for (const p of list(s.parts)) delete p.slots, delete p.out;
  }
}

/** what winning an event is called, null when it is no title */
function titleOf(ev) {
  if (!ev || ev.noTitle || ev.kind === "lcq") return null;
  if (ev.division === "rlrs" || ev.division === "rlcs") return `${ev.name} Champion`;
  if (/^(RLCS|Season X|Club)/.test(ev.name)) return `${ev.name.replace(/World Championship$/, "World").replace(/Championship /, "")} Champion`;
  const era = R.read().eras[(ev.season || 1) - 1];
  return `RLCS ${era ? era.label : ""} ${ev.name} Champion`;
}
const TITLE = { worlds: "worlds_champion", major: "major_champion", open: "regional_champion" };
function award(state, ev) {
  const label = titleOf(ev);
  if (!label || ev.championId == null) return;
  const y = Number(ev.endDate.slice(0, 4));
  const give = (teamId, t) => {
    const club = state.teams.find((x) => x.id === teamId);
    for (const id of club ? club.playerIds : []) {
      const p = state.players.find((x) => x.id === id);
      if (!p || p.retired) continue;
      p.titles = p.titles || [];
      if (!p.titles.some((x) => x.id === t.id)) p.titles.push({ ...t });
    }
  };
  give(ev.championId, { id: `historical:${ev.season}:${ev.key}`, k: TITLE[ev.kind], y, label });
  if (ev.kind === "worlds") for (const r of ev.standings.slice(1)) give(r.teamId, { id: `historical:${ev.season}:${ev.key}:in`, k: "worlds_contender", y, label: label.replace(/ Champion$/, " Contender") });
}

/** everything that is due today; the regions are together (regions.js). The events that ended. */
function progress(state, game) {
  const h = state.historical;
  const over = [];
  for (let again = true, guard = 0; again && guard < 50; guard++) {
    again = false;
    for (const ev of state.events) {
      if (ev.stage === "done" || (ev.phase || 0) > (h.phase || 0)) continue;
      if (ev.stage === "pending") {
        const plan = planOf(state, ev);
        if (!plan || state.currentDate < addDays(ev.startDate, -DRAW) || !ready(state, plan)) continue;
        ev.field = fieldOf(state, plan);
        // (the first stage drawn has the letter A: stages.js)
        if (!ev.qualifier && opensWide(ev, ev.field.length)) ev.qualifierStage = "A";
      }
      if (!play(state, ev, game)) continue;
      finish(state, ev);
      over.push(ev);
      again = true;
    }
    // the split is over: the clubs change players for the next one
    const era = R.eraOf(state);
    if (era && (h.phase || 0) < era.phases - 1 && state.events.every((e) => e.stage === "done" || (e.phase || 0) > (h.phase || 0))) {
      h.phase = (h.phase || 0) + 1;
      Q.apply(state, game, {});
      again = true;
    }
  }
  return over;
}

// ------------------------------------------------------------------ between seasons

const nextAvailable = (state) => !!R.eraOf(state, 1);

/** remember who finished where in the leagues: next season's places come from it */
function keepPlaces(state) {
  const men = new Map(state.teams.map((t) => [t.id, t.playerIds.slice(0, 4)]));
  const last = {};
  for (const e of state.events) if (e.stage === "done" && /\/(league|rivals|promotion|final)$/.test(e.key)) last[e.key] = e.standings.slice(0, 10).map((r) => ({ id: r.teamId, men: men.get(r.teamId) || [] }));
  state.historical.last = last;
}

// ------------------------------------------------------------------ transfer windows

/**
 * When clubs may sign players: before the season, after it, and between its splits (in the seasons of one league:
 * whenever nothing is played for two weeks, but not between a league and its finals).
 */
function windows(state) {
  const era = R.eraOf(state);
  if (!era) return [];
  if (era.windows) return era.windows;
  const gaps = [];
  if (era.phases > 1)
    for (let p = 0; p < era.phases - 1; p++) {
      const end = era.events.filter((e) => e.phase <= p).map((e) => e.end).sort().pop();
      const start = era.events.filter((e) => e.phase > p).map((e) => e.start).sort()[0];
      gaps.push([end, start]);
    }
  else {
    const line = [...era.events].sort((a, b) => (a.start < b.start ? -1 : 1));
    let end = line[0].end;
    for (const e of line) {
      if (e.start > addDays(end, 14) && e.kind !== "worlds") gaps.push([end, e.start]);
      end = later(end, e.end);
    }
  }
  const mid = gaps.map(([a, b], i) => ({ kind: gaps.length > 1 ? `mid-season-${i + 1}` : "mid-season", from: addDays(a, 1), to: addDays(b, -1) })).filter((w) => w.from <= w.to);
  return (era.windows = [{ kind: "pre-season", from: addDays(era.start, -90), to: addDays(era.start, -1) }, ...mid, { kind: "off-season", from: addDays(era.end, 1), to: addDays(era.end, 150) }]);
}
function transferWindow(state, date) {
  const all = windows(state);
  if (!all.length) return { open: false, kind: "closed", nextOpens: null };
  if (date < all[0].from) return { open: true, kind: "pre-season", closesOn: all[0].to };
  const now = all.find((w) => date >= w.from && date <= w.to);
  const off = all[all.length - 1];
  if (now || date > off.to) {
    const w = now || off;
    return { open: true, kind: w.kind.replace(/-\d$/, ""), closesOn: w === off ? null : w.to };
  }
  return { open: false, kind: "closed", nextOpens: (all.find((w) => w.from > date) || { from: null }).from };
}
const windowKey = (state, date) => {
  const w = windows(state).find((x) => date >= x.from && date <= x.to);
  return w ? `${state.season}:${w.kind}` : transferWindow(state, date).open ? `${state.season}:pre-season` : null;
};

// ------------------------------------------------------------------ careers of v0.3.0-beta.15

/**
 * The first version of RLCS History kept other names and numbers. Its finished seasons stay as they are; the season
 * that was running starts again with the new records. True when something was changed.
 */
function upgrade(state, game) {
  const h = state.historical;
  if (h.version >= 2) return false;
  const plain = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/^(team|the) /, "").replace(/\b(e-?sports?|gaming|club)\b/g, "").replace(/[^a-z0-9]/g, "");
  const known = new Set(R.read().eras.flatMap((e) => e.clubs.map((c) => c.key)));
  for (const t of [...state.teams, ...list(h.inactive)]) {
    const key = `${area(t.region)}:${plain(t.name)}`;
    if (t.historyKey) t.historyKey = known.has(key) ? key : t.historyKey;
  }
  const players = R.read().players;
  for (const p of state.players) {
    if (!p.historyKey) continue;
    const key = String(p.name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    p.historyKey = players[p.historyKey] ? p.historyKey : players[key] ? key : p.historyKey;
    if (!players[p.historyKey]) delete p.historyKey;
  }
  for (const k of ["userTransfers", "priorEvents", "botsV3Applied", "fixtures", "joined", "timelineEndNoticed"]) delete h[k];
  state.regionEvents = {};
  state.fixtures = [];
  state.pendingMatch = null;
  delete h.endDate;
  h.marked = 1;
  begin(state, list(state.events).reduce((n, e) => Math.max(n, e.id || 0), 1000) + 1, game);
  return true;
}

module.exports = { PRESEASON, begin, progress, nextAvailable, keepPlaces, titleOf, transferWindow, windows, windowKey, upgrade, markQualifiers, planOf, fieldOf, ranking };
