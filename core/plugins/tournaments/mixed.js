"use strict";

/**
 * Events with other rosters than the clubs' (pure logic, no game access; tested in test/tournaments-mixed.test.js).
 *
 * The scene's show events do not send clubs: captains draft pros from everywhere (Twitch Rivals), friends from
 * different clubs play a 2v2, regions and nations send their best, talents play under an age limit. The rules:
 *   draft        captains (the best players, one per club) pick their team in a snake draft; nobody drafts a club mate.
 *                `size: 2` makes duos. `ages: { max }` / `{ min }` limits the field, `pots: "generations"` makes every
 *                captain take one rookie and one veteran.
 *   allstar      every region's best three (rating and fans), one per club, and a World team of the best left over
 *   nations      the eight strongest nations with their best three
 *
 * How they are played: a team is carried by the club of one of its players (`carrier`, normally the captain's), so
 * its matches are ordinary fixtures of the game between two clubs; hooks in main.js put the drafted players in the
 * line-ups. The user's team is always carried by the user's own club: that is what makes its matches real match
 * days. The team has a name of its own everywhere we draw it ("Team zen", "zen & Atow", "Europe").
 *
 * t.mixed = { kind, size, teams: [{ carrier, captain, name, players: [id], level }], draft: null | { rounds, order:
 *   [team index], at, pool: [{ id, pot }], picks: [{ team, id, round }], done }, me: null | { id, team, captain } }
 */

const active = (p, today) => !!p && !p.retired && !(p.absence && p.absence.until && today && p.absence.until >= today);
const ratingOf = (p) => (Number(p.rating) || 0) + (Number(p.form) || 0);
const starOf = (p) => ratingOf(p) + Math.log10(10 + Math.max(0, Number(p.followers) || 0)) * 1.4;
const round1 = (n) => Math.round(n * 10) / 10;

/** the players who can be picked: with a club that can play, not out; `region`: only its clubs */
function poolOf(state, ctx, rule) {
  const clubs = new Map((ctx.cands || []).map((c) => [c.id, c]));
  const out = [];
  for (const p of state.players || []) {
    const club = p && clubs.get(p.teamId);
    if (!club || !active(p, state.currentDate)) continue;
    if (rule.scope === "region" && club.region !== ctx.region) continue;
    const age = Number(p.age) || null;
    out.push({ id: p.id, name: p.name, club: club.id, region: club.region, nation: p.nation || null, age, rating: ratingOf(p), star: starOf(p) });
  }
  return out.sort((a, b) => b.rating - a.rating || a.id - b.id);
}

/** the pool under an age limit; the limit moves a year at a time until enough players are left */
function byAge(pool, ages, need) {
  if (!ages) return { pool, limit: null };
  const known = pool.filter((p) => p.age != null);
  let limit = ages.max != null ? ages.max : ages.min;
  for (let i = 0; i < 6; i++) {
    const list = known.filter((p) => (ages.max != null ? p.age <= limit : p.age >= limit));
    if (list.length >= need) return { pool: list, limit };
    limit += ages.max != null ? 1 : -1;
  }
  return { pool: [], limit: null };
}

/** the user's part: his player (player career), or the best player of his club (manager) */
function mineOf(state, pool) {
  if (state.mode === "player" && state.userPlayerId != null) return pool.find((p) => p.id === state.userPlayerId) || null;
  if (state.mode === "player") return null;
  return pool.find((p) => p.club === state.userTeamId) || null;
}

/** a club that can carry a team: one of the players' clubs, else any club not used yet; the user's club only for his team */
function carrierFor(state, ctx, ids, used, mine) {
  if (mine) return state.userTeamId;
  const clubOf = new Map((state.players || []).map((p) => [p.id, p.teamId]));
  const ok = (id) => id != null && id !== state.userTeamId && !used.has(id) && (ctx.cands || []).some((c) => c.id === id);
  for (const pid of ids) if (ok(clubOf.get(pid))) return clubOf.get(pid);
  const any = (ctx.cands || []).find((c) => ok(c.id));
  return any ? any.id : null;
}

const levelOf = (byId, ids) => {
  const ps = ids.map((id) => byId.get(id)).filter(Boolean);
  return ps.length ? round1(ps.reduce((a, p) => a + ratingOf(p), 0) / ps.length) : 0;
};
const playersById = (state) => new Map((state.players || []).map((p) => [p.id, p]));

/** "Team zen", "zen & Atow", or the name the team was made with (a region, a nation) */
function nameOf(m, team, byId) {
  if (team.label) return team.label;
  const nm = (id) => (byId.get(id) || { name: "?" }).name;
  if (m.size === 2 && team.players.length === 2) return `${nm(team.players[0])} & ${nm(team.players[1])}`;
  return `Team ${nm(team.captain)}`;
}

// ------------------------------------------------------------------ making the field

/**
 * The rosters of an event. rule: ev.mixed of circuit.js { kind, teams, scope?, ages?, pots?, wild? } with `size` the
 * team size; ctx: { cands (ranked clubs), region, regionName(id), rand, userFree }. Null when the career has too few
 * players for it.
 */
function build(state, rule, size, ctx) {
  const all = poolOf(state, ctx, rule);
  const byId = playersById(state);
  const m = { kind: rule.kind, size, pots: rule.pots || null, limit: null, ages: rule.ages ? (rule.ages.max != null ? "max" : "min") : null, teams: [], draft: null, me: null };
  if (rule.kind === "draft") return buildDraft(state, rule, m, all, ctx, byId);
  // selections: no draft, the best are called up
  const mine = ctx.userFree === false ? null : mineOf(state, all);
  // a manager's other players stay at home, so his club carries one team only
  const pool = all.filter((p) => !(p.club === state.userTeamId && (!mine || p.id !== mine.id) && state.mode !== "player") && !(ctx.userFree === false && p.id === state.userPlayerId));
  const taken = new Set();
  const pick = (list, score, onePerClub) => {
    const out = [];
    const clubs = new Set();
    for (const p of list.slice().sort((a, b) => b[score] - a[score] || a.id - b.id)) {
      if (out.length >= size) break;
      if (taken.has(p.id) || (onePerClub && clubs.has(p.club))) continue;
      out.push(p.id);
      clubs.add(p.club);
    }
    return out.length === size ? out : null;
  };
  const sides = [];
  if (rule.kind === "allstar") {
    const regions = [...new Set((ctx.cands || []).map((c) => c.region))];
    for (const r of regions) {
      const ids = pick(pool.filter((p) => p.region === r), "star", true);
      if (!ids) continue;
      ids.forEach((id) => taken.add(id));
      sides.push({ ids, label: (ctx.regionName && ctx.regionName(r)) || String(r).toUpperCase(), key: r });
    }
    const world = sides.length < rule.teams ? pick(pool, "star", true) : null;
    if (world) sides.push({ ids: world, label: "World", key: "world" });
  } else {
    const nations = [...new Set(pool.map((p) => p.nation).filter(Boolean))];
    for (const n of nations) {
      const ids = pick(pool.filter((p) => p.nation === n), "rating", false);
      if (ids) sides.push({ ids, label: (ctx.nationName && ctx.nationName(n)) || String(n), key: n });
    }
  }
  const ranked = sides.map((s) => Object.assign(s, { level: levelOf(byId, s.ids) })).sort((a, b) => b.level - a.level).slice(0, rule.teams);
  if (ranked.length < 4) return null;
  const used = new Set();
  // the user's side first: its carrier is fixed
  const has = (s) => !!mine && s.ids.includes(mine.id);
  for (const s of ranked.slice().sort((a, b) => Number(has(b)) - Number(has(a)))) {
    s.carrier = carrierFor(state, ctx, s.ids, used, has(s));
    used.add(s.carrier);
  }
  m.teams = ranked.map((s) => ({ carrier: s.carrier, captain: s.ids[0], label: s.label, key: s.key, players: s.ids, level: s.level, name: s.label }));
  if (m.teams.some((x) => x.carrier == null)) return null;
  const at = m.teams.findIndex((x) => mine && x.players.includes(mine.id));
  if (at >= 0) m.me = { id: mine.id, team: at, captain: false };
  return m;
}

function buildDraft(state, rule, m, all, ctx, byId) {
  const n = rule.teams;
  const need = n * m.size;
  const aged = byAge(all, rule.ages, need + 2);
  m.limit = aged.limit;
  let pool = aged.pool;
  if (pool.length < need) return null;
  const mine = ctx.userFree === false ? null : mineOf(state, pool);
  let inIt = null;
  if (mine) {
    const others = pool.filter((p) => p.id !== mine.id);
    const rank = pool.indexOf(mine);
    const fanRank = others.filter((p) => p.star - p.rating > mine.star - mine.rating).length;
    // good enough, a crowd favourite (the fans' wild card), or a regional event that always has a place for him
    if (rank < need || fanRank < n || rule.wild) inIt = mine;
  }
  if (ctx.userFree === false || !inIt) pool = pool.filter((p) => p.id !== state.userPlayerId);
  if (state.mode !== "player") pool = pool.filter((p) => p.club !== state.userTeamId || (inIt && p.id === inIt.id));
  if (pool.length < need) return null;

  // captains: the best, one per club; the user is one when he is good enough, and always in duos (he picks his partner)
  const captains = [];
  const clubs = new Set();
  const mayLead = (p) => !(rule.pots && isRookie(p)) || pool.length < need * 2;
  const order = inIt && (m.size === 2 || rule.lead) ? [inIt].concat(pool.filter((p) => p.id !== inIt.id)) : pool;
  for (const p of order) {
    if (captains.length >= n) break;
    if (clubs.has(p.club) || !mayLead(p)) continue;
    // the user's club carries the user's team only: a club mate cannot lead a side there
    if (inIt && p.id !== inIt.id && p.club === state.userTeamId) continue;
    if (!inIt && p.club === state.userTeamId) continue;
    captains.push(p);
    clubs.add(p.club);
  }
  if (captains.length < n) return null;
  captains.sort((a, b) => b.rating - a.rating || a.id - b.id);
  const lead = new Set(captains.map((p) => p.id));
  const rest = pool.filter((p) => !lead.has(p.id));
  const rounds = m.size - 1;
  const spare = m.size === 2 ? 6 : 5;
  let list;
  if (rule.pots === "generations") {
    // pot 0: the youngest talents, pot 1: the most experienced; ages known, the better half of each end
    const aged2 = rest.filter((p) => p.age != null);
    const young = aged2.slice().sort((a, b) => a.age - b.age || b.rating - a.rating);
    const cutY = young[Math.min(young.length - 1, Math.floor(young.length / 4))];
    const cutO = young[Math.max(0, Math.floor((young.length * 3) / 4))];
    if (!cutY || !cutO || cutY.age >= cutO.age) return null;
    const pots = [aged2.filter((p) => p.age <= cutY.age), aged2.filter((p) => p.age >= cutO.age)].map((x) => x.sort((a, b) => b.rating - a.rating).slice(0, n + 3));
    if (pots.some((x) => x.length < n)) return null;
    m.limit = [cutY.age, cutO.age];
    list = pots.flatMap((x, i) => x.map((p) => ({ id: p.id, pot: i })));
  } else list = rest.slice(0, n * rounds + spare).map((p) => ({ id: p.id, pot: 0 }));
  if (inIt && !lead.has(inIt.id) && !list.some((x) => x.id === inIt.id)) {
    // his wild card takes the last place of the list
    const pot = rule.pots ? (inIt.age != null && inIt.age <= m.limit[0] ? 0 : 1) : 0;
    for (let i = list.length - 1; i >= 0; i--)
      if (list[i].pot === pot) {
        list[i] = { id: inIt.id, pot };
        break;
      }
  }
  if (list.length < n * rounds) return null;
  m.teams = captains.map((p) => ({ carrier: p.club, captain: p.id, players: [p.id], level: round1(p.rating), name: "" }));
  // snake: the weakest captain picks first, then the order turns
  const up = captains.map((_, i) => n - 1 - i);
  const seq = [];
  for (let r = 0; r < rounds; r++) seq.push(...(r % 2 ? up.slice().reverse() : up));
  m.draft = { rounds, order: seq, at: 0, pool: list, picks: [], done: false };
  if (inIt) m.me = { id: inIt.id, team: m.teams.findIndex((x) => x.captain === inIt.id), captain: lead.has(inIt.id) };
  for (const x of m.teams) x.name = nameOf(m, x, byId);
  return m;
}
const isRookie = (p) => p.age != null && p.age <= 17;

// ------------------------------------------------------------------ the draft

/** who may be picked now: not taken, the round's pot, no club mate of the team (unless nobody else is left) */
function choices(state, m) {
  const d = m.draft;
  if (!d || d.done) return [];
  const byId = playersById(state);
  const teamI = d.order[d.at];
  const round = Math.floor(d.at / m.teams.length);
  const gone = new Set(d.picks.map((x) => x.id));
  const open = d.pool.filter((x) => !gone.has(x.id) && byId.has(x.id) && (!m.pots || x.pot === round));
  const clubs = new Set(m.teams[teamI].players.map((id) => (byId.get(id) || {}).teamId));
  const other = open.filter((x) => !clubs.has(byId.get(x.id).teamId));
  return (other.length ? other : open).map((x) => x.id);
}

function take(state, m, id) {
  const d = m.draft;
  const teamI = d.order[d.at];
  d.picks.push({ team: teamI, id, round: Math.floor(d.at / m.teams.length) });
  m.teams[teamI].players.push(id);
  d.at++;
  if (d.at >= d.order.length) finishDraft(state, m);
}

/** the AI captains pick: the best left, with a taste for a countryman and a little luck. until: stop at the user's turn */
function runDraft(state, m, rand, stopAtUser) {
  const d = m.draft;
  if (!d || d.done) return [];
  const byId = playersById(state);
  const made = [];
  for (let guard = 0; guard < 200 && !d.done; guard++) {
    const teamI = d.order[d.at];
    if (stopAtUser && m.me && m.me.captain && teamI === m.me.team) break;
    const ids = choices(state, m);
    if (!ids.length) {
      // nobody left to pick (players retired meanwhile): the draft ends with what there is
      finishDraft(state, m);
      break;
    }
    const cap = byId.get(m.teams[teamI].captain) || {};
    const score = (id) => ratingOf(byId.get(id)) + (cap.nation && byId.get(id).nation === cap.nation ? 0.8 : 0) + rand() * 2.2;
    let best = ids.map((id) => ({ id, s: score(id) })).sort((a, b) => b.s - a.s)[0].id;
    // whoever is in the draft gets a team: the user goes with the last pick at the latest (of his pot)
    const n = m.teams.length;
    const mine = m.me && !m.me.captain ? d.pool.find((x) => x.id === m.me.id) : null;
    if (mine && !d.picks.some((x) => x.id === mine.id)) {
      const lastAt = m.pots ? (mine.pot + 1) * n - 1 : d.order.length - 1;
      if (d.at === lastAt) best = mine.id;
    }
    take(state, m, best);
    made.push(best);
  }
  return made;
}

/** is it the user's turn now */
const onClock = (m) => !!(m && m.draft && !m.draft.done && m.me && m.me.captain && m.draft.order[m.draft.at] === m.me.team);

/** the user picks; then the others until his next turn. { ok, error? } */
function pick(state, m, id, rand) {
  if (!onClock(m)) return { ok: false, error: "turn" };
  if (!choices(state, m).includes(id)) return { ok: false, error: "player" };
  take(state, m, id);
  runDraft(state, m, rand, true);
  return { ok: true, done: m.draft.done };
}

/** the draft is over: names, levels, the user's team when he was drafted; the seeds go by level (order()) */
function finishDraft(state, m) {
  const byId = playersById(state);
  m.draft.done = true;
  for (const x of m.teams) {
    x.level = levelOf(byId, x.players);
    x.name = nameOf(m, x, byId);
  }
  if (m.me && !m.me.captain) {
    m.me.team = m.teams.findIndex((x) => x.players.includes(m.me.id));
    if (m.me.team < 0) m.me = null; // nobody picked him
  }
}

/** a drafted user's team is carried by the user's club from now on (its rows change with it) */
function settleCarriers(state, m, ctx) {
  const used = new Set();
  m.teams.forEach((x, i) => {
    if (m.me && m.me.team === i) x.carrier = state.userTeamId;
    else if (x.carrier === state.userTeamId) x.carrier = null;
    if (x.carrier != null) used.add(x.carrier);
  });
  for (const x of m.teams) {
    if (x.carrier != null) continue;
    x.carrier = carrierFor(state, ctx, x.players, used, false);
    used.add(x.carrier);
  }
  m.teams = m.teams.filter((x) => x.carrier != null);
  if (m.me) m.me.team = m.teams.findIndex((x) => x.carrier === state.userTeamId);
}

/** the teams as carriers in seed order (the strongest first) */
const order = (m) => m.teams.slice().sort((a, b) => b.level - a.level || a.captain - b.captain).map((x) => x.carrier);

/**
 * The user stays out (declined, or never answered): the best player left takes his place, as captain too, and his
 * team gets another carrier. Works before, during and after the draft.
 */
function withoutUser(state, m, ctx, rand) {
  if (!m.me) return false;
  const byId = playersById(state);
  const taken = new Set(m.teams.flatMap((x) => x.players));
  const me = m.me.id;
  const team = m.teams[m.me.team];
  const clubs = new Set(m.teams.map((x) => (byId.get(x.captain) || {}).teamId));
  const left = (m.draft ? m.draft.pool.map((x) => byId.get(x.id)) : (state.players || []).filter((p) => (ctx.cands || []).some((c) => c.id === p.teamId)))
    .filter((p) => active(p, state.currentDate) && p.id !== me && !taken.has(p.id) && p.teamId !== state.userTeamId)
    .sort((a, b) => ratingOf(b) - ratingOf(a));
  if (m.draft) m.draft.pool = m.draft.pool.filter((x) => x.id !== me);
  if (team) {
    let sub = null;
    if (m.kind === "nations") sub = left.find((p) => p.nation === team.key) || null;
    else if (m.kind === "allstar" && team.key !== "world") sub = left.find((p) => ((ctx.cands || []).find((c) => c.id === p.teamId) || {}).region === team.key) || null;
    else if (team.captain === me) sub = left.find((p) => !clubs.has(p.teamId)) || null;
    sub = sub || left[0] || null;
    team.players = team.players.map((id) => (id === me ? (sub ? sub.id : null) : id)).filter((id) => id != null);
    if (team.captain === me) team.captain = sub ? sub.id : team.players[0];
    if (sub && m.draft) m.draft.pool = m.draft.pool.filter((x) => x.id !== sub.id);
    team.carrier = null;
    team.level = levelOf(byId, team.players);
    team.name = nameOf(m, team, byId);
  }
  m.me = null;
  if (m.draft && !m.draft.done) runDraft(state, m, rand, false);
  m.teams = m.teams.filter((x) => x.players.length);
  settleCarriers(state, m, ctx);
  return true;
}

/** the team a club carries in the event (null: none, or a normal event) */
const teamOf = (t, carrier) => (t && t.mixed && t.mixed.teams.find((x) => x.carrier === carrier)) || null;

/** { carrier: [player ids] } */
const lineups = (m) => Object.fromEntries(m.teams.map((x) => [x.carrier, x.players.slice()]));

/** what the window shows of the rosters and the draft */
function view(state, t) {
  const m = t.mixed;
  if (!m) return null;
  const byId = playersById(state);
  const clubs = new Map((state.teams || []).map((c) => [c.id, c]));
  const card = (id) => {
    const p = byId.get(id) || {};
    const c = clubs.get(p.teamId) || {};
    return { id, name: p.name || "?", club: c.id != null ? c.id : null, clubName: c.name || "", nation: p.nation || null, age: Number(p.age) || null, rating: Math.round(ratingOf(p)), user: id === state.userPlayerId };
  };
  const d = m.draft;
  const clock = d && !d.done ? d.order[d.at] : null;
  const gone = new Set(d ? d.picks.map((x) => x.id) : []);
  const can = new Set(onClock(m) ? choices(state, m) : []);
  return {
    kind: m.kind,
    size: m.size,
    pots: m.pots,
    limit: m.limit,
    ages: m.ages,
    me: m.me,
    teams: m.teams.map((x, i) => ({ carrier: x.carrier, name: x.name, level: x.level, captain: x.captain, mine: !!m.me && m.me.team === i, clock: clock === i, players: x.players.map(card) })),
    draft: d
      ? {
          done: d.done,
          turn: onClock(m),
          round: Math.min(d.rounds, Math.floor(d.at / Math.max(1, m.teams.length)) + 1),
          rounds: d.rounds,
          pick: Math.min(d.order.length, d.at + 1),
          of: d.order.length,
          next: d.done ? [] : d.order.slice(d.at, d.at + 8),
          pool: d.done ? [] : d.pool.filter((x) => !gone.has(x.id)).map((x) => Object.assign(card(x.id), { pot: x.pot, can: can.has(x.id) })).sort((a, b) => a.pot - b.pot || b.rating - a.rating),
          picks: d.picks,
        }
      : null,
  };
}

module.exports = { build, choices, runDraft, onClock, pick, settleCarriers, withoutUser, order, teamOf, lineups, view, nameOf, poolOf };
