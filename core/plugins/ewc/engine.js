"use strict";

/**
 * A small event engine on top of the game's own season.
 *
 * The game already knows how to play a series: a fixture in `state.fixtures` between two clubs becomes a real
 * match day for the user's club (preview, play or watch in Rocket League, simulate game by game) and is simulated
 * for everyone else. This engine only adds what the game keeps to its own RLCS events:
 *
 *   - brackets in the game's slot format ({ id, stage, bestOf, a, b, teamA, teamB, winner, fixtureId }, refs
 *     { seed } / { from, take: "winner"|"loser" }), so the data reads like the game's own events;
 *   - a fixture for every slot whose two clubs are known, dated by the slot's day in the event;
 *   - results read back from those fixtures, group stage -> playoffs, final placings and prize lists.
 *
 * Nothing here touches the game directly: callers pass the career `state` and an `env` with what the game offers
 * (bracket functions of engine/events.js, series lengths). Any event plugin can use it through the
 * "events-engine" service.
 */

// ------------------------------------------------------------------ dates (ISO yyyy-mm-dd, UTC)

const DAY = 86400000;
const iso = (d) => String(d || "").slice(0, 10);
const ms = (d) => {
  const [y, m, dd] = iso(d).split("-").map(Number);
  return Date.UTC(y, (m || 1) - 1, dd || 1);
};
const addDays = (d, n) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
const cmpDate = (a, b) => (iso(a) < iso(b) ? -1 : iso(a) > iso(b) ? 1 : 0);

// ------------------------------------------------------------------ slots

const seed = (n) => ({ seed: n });
const winnerOf = (id) => ({ from: id, take: "winner" });
const loserOf = (id) => ({ from: id, take: "loser" });

/** @param {string} id @param {string} stage @param {any} a @param {any} b @param {any} [extra] */
function slot(id, stage, a, b, extra) {
  return Object.assign({ id, stage, bestOf: 5, a, b }, extra || {});
}

/**
 * Bracket functions in the game's own format. `game` is the game's engine/events.js module: when it has every
 * function needed, the game's versions are used (they are what the game's RLCS events run on).
 */
function bracketLib(game) {
  const own = {
    byId: (slots, id) => slots.find((s) => s.id === id) || null,
    /** team id behind a reference, or null while it is not decided */
    resolve(slots, ref, seeds) {
      if (!ref) return null;
      if (ref.seed != null) return seeds[ref.seed] == null ? null : seeds[ref.seed];
      const from = own.byId(slots, ref.from);
      if (!from || from.winner == null) return null;
      if (ref.take === "winner") return from.winner;
      if (from.teamA == null || from.teamB == null) return null;
      return from.winner === from.teamA ? from.teamB : from.teamA;
    },
    /** fills in the clubs that are known; returns the slots ready to be played that have no fixture yet */
    open(slots, seeds) {
      const out = [];
      for (const s of slots) {
        if (s.winner != null) continue;
        if (s.teamA == null) s.teamA = own.resolve(slots, s.a, seeds);
        if (s.teamB == null) s.teamB = own.resolve(slots, s.b, seeds);
        if (s.teamA != null && s.teamB != null && !s.fixtureId) out.push(s);
      }
      return out;
    },
    record(slots, id, winner) {
      const s = own.byId(slots, id);
      if (!s || (winner !== s.teamA && winner !== s.teamB)) return false;
      s.winner = winner;
      return true;
    },
    /** GSL group of 8 (two openers' brackets, deciders); qualifiers come out of win1, win2, dec1, dec2 */
    gsl8(prefix, bestOf) {
      const id = (x) => `${prefix}-${x}`;
      const g = (x, a, b, extra) => slot(id(x), "group", a, b, Object.assign({ bestOf }, extra || {}));
      return [
        g("open1", seed(0), seed(7)),
        g("open2", seed(1), seed(6)),
        g("open3", seed(2), seed(5)),
        g("open4", seed(3), seed(4)),
        g("win1", winnerOf(id("open1")), winnerOf(id("open2")), { qualifies: "first" }),
        g("win2", winnerOf(id("open3")), winnerOf(id("open4")), { qualifies: "second" }),
        g("elim1", loserOf(id("open1")), loserOf(id("open2")), { eliminates: true }),
        g("elim2", loserOf(id("open3")), loserOf(id("open4")), { eliminates: true }),
        g("dec1", loserOf(id("win1")), winnerOf(id("elim2")), { qualifies: "third", eliminates: true }),
        g("dec2", loserOf(id("win2")), winnerOf(id("elim1")), { qualifies: "fourth", eliminates: true }),
      ];
    },
    /** the group's qualifiers in order (1st..4th), or [] while the group is still being played */
    groupQualifiers(slots, prefix) {
      const ids = ["win1", "win2", "dec1", "dec2"];
      const out = [];
      for (const x of ids) {
        const s = own.byId(slots, `${prefix}-${x}`);
        if (!s || s.winner == null) return [];
        out.push(s.winner);
      }
      return out;
    },
    /** how many matches lead into this slot (0 = first round) */
    depth(slots, id, memo = {}) {
      if (memo[id] != null) return memo[id];
      const s = own.byId(slots, id);
      let d = 0;
      for (const ref of s ? [s.a, s.b] : []) if (ref && ref.from) d = Math.max(d, own.depth(slots, ref.from, memo) + 1);
      memo[id] = d;
      return d;
    },
  };
  const g = game || {};
  const fns = ["slotById", "resolveRef", "openSlots", "recordResult", "buildGsl8", "groupQualifiers", "slotDepth"];
  if (!fns.every((f) => typeof g[f] === "function")) return Object.assign(own, { source: "own" });
  return Object.assign({}, own, {
    source: "game",
    byId: (slots, id) => g.slotById(slots, id),
    resolve: (slots, ref, seeds) => g.resolveRef(slots, ref, seeds),
    open: (slots, seeds) => g.openSlots(slots, seeds),
    record: (slots, id, winner) => g.recordResult(slots, id, winner),
    gsl8: (prefix, bestOf) => g.buildGsl8(prefix, bestOf),
    groupQualifiers: (slots, prefix) => g.groupQualifiers(slots, prefix),
    depth: (slots, id, memo) => g.slotDepth(slots, id, memo || {}),
  });
}

/**
 * Single elimination for n clubs (n a power of two), seeded 1 v n, n/2 v n/2+1 ... so the top seeds meet last.
 * Slot ids: <prefix>-r<round>m<match>, the last one <prefix>-final. `stages` names rounds from the final back.
 * @param {string} prefix @param {number} n @param {{ bestOf?: number, finalBestOf?: number, third?: boolean }} [opts]
 */
function singleElim(prefix, n, opts = {}) {
  const rounds = Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));
  const size = 2 ** rounds;
  let order = [0, 1];
  while (order.length < size) {
    const next = [];
    for (const s of order) next.push(s, order.length * 2 - 1 - s);
    order = next;
  }
  const stageOf = (r) => ["final", "semi", "quarter", "r16", "r32"][rounds - 1 - r] || "r" + 2 ** (rounds - r);
  const id = (r, m) => (r === rounds - 1 ? `${prefix}-final` : `${prefix}-r${r + 1}m${m + 1}`);
  const slots = [];
  for (let r = 0; r < rounds; r++) {
    const count = size / 2 ** (r + 1);
    for (let m = 0; m < count; m++) {
      const a = r === 0 ? seed(order[m * 2]) : winnerOf(id(r - 1, m * 2));
      const b = r === 0 ? seed(order[m * 2 + 1]) : winnerOf(id(r - 1, m * 2 + 1));
      const last = r === rounds - 1;
      slots.push(
        slot(id(r, m), stageOf(r), a, b, {
          bestOf: last ? opts.finalBestOf || opts.bestOf || 5 : opts.bestOf || 5,
          eliminates: true,
          // place of the loser: 2 in the final, 3 in the semis (or 4 with a third place match), 5, 9, 17 ...
          place: last ? { win: 1, lose: 2 } : { lose: r === rounds - 2 && opts.third ? 3 : count + 1 },
          round: r,
        })
      );
    }
  }
  if (opts.third && rounds >= 2) {
    const semis = slots.filter((s) => s.round === rounds - 2);
    slots.push(slot(`${prefix}-third`, "third", loserOf(semis[0].id), loserOf(semis[1].id), { bestOf: opts.bestOf || 5, eliminates: true, place: { win: 3, lose: 4 }, round: rounds - 1 }));
    for (const s of semis) delete s.place; // decided by the third place match
  }
  return slots;
}

// ------------------------------------------------------------------ events

/**
 * An event in the shape the engine works with (and close to the game's own events):
 *   { id, name, startDate, endDate, stage: "pending"|"groups"|"playoffs"|"done"|"skipped",
 *     field: [teamId], groups: [{ prefix, seeds }], slots: [...], playoffPrefix, playoffSeeds: [teamId] }
 * Every slot also carries `day` (0 = first day of the event).
 */

/** the clubs a list of slots starts from: group seeds or playoff seeds */
function seedsFor(ev, s) {
  const g = (ev.groups || []).find((x) => s.id.indexOf(x.prefix + "-") === 0);
  return g ? g.seeds : ev.playoffSeeds || [];
}

const inPlayoffs = (ev, s) => !!ev.playoffPrefix && s.id.indexOf(ev.playoffPrefix + "-") === 0;
const groupSlots = (ev) => (ev.slots || []).filter((s) => !inPlayoffs(ev, s));
const playoffSlots = (ev) => (ev.slots || []).filter((s) => inPlayoffs(ev, s));

/** the date a slot is played on (never in the past) */
function slotDate(ev, s, today) {
  const span = Math.max(1, daysBetween(ev.startDate, ev.endDate) + 1);
  const d = addDays(ev.startDate, Math.max(0, Math.min(span - 1, s.day || 0)));
  return today && cmpDate(d, today) < 0 ? iso(today) : d;
}

/** a new fixture of the game for a slot (same fields as the game's own event fixtures) */
function makeFixture(state, ev, s, mark) {
  if (!Array.isArray(state.fixtures)) state.fixtures = [];
  if (typeof state.nextId !== "number") state.nextId = state.fixtures.reduce((m, f) => Math.max(m, Number(f && f.id) || 0), 0) + 1;
  const fx = {
    id: state.nextId++,
    slotId: s.id,
    stage: s.stage,
    round: 0,
    homeId: s.teamA,
    awayId: s.teamB,
    date: slotDate(ev, s, state.currentDate),
    played: false,
    overtime: false,
    userPlayed: false,
    bestOf: s.bestOf,
    games: [],
    homeWins: 0,
    awayWins: 0,
    homeGoals: 0,
    awayGoals: 0,
    scorerIds: [],
    assistIds: [],
    mvpId: -1,
  };
  Object.assign(fx, mark || {});
  s.fixtureId = fx.id;
  state.fixtures.push(fx);
  return fx;
}

const fixtureById = (state, id) => (state.fixtures || []).find((f) => f && f.id === id) || null;

/**
 * Bring an event up to date with the fixtures: results in, next matches out, groups -> playoffs.
 * Returns what happened: { results: [slot], created: [fixture], playoffs: bool, finished: bool }.
 * @param {any} state @param {any} ev @param {{ lib: any, mark?: (ev: any, s: any) => any }} env
 */
function step(state, ev, env) {
  const lib = env.lib;
  const out = { results: [], created: [], playoffs: false, finished: false };
  if (ev.stage !== "groups" && ev.stage !== "playoffs") return out;
  // results of played fixtures
  for (const s of ev.slots) {
    if (s.winner != null || !s.fixtureId) continue;
    const fx = fixtureById(state, s.fixtureId);
    if (!fx) {
      s.fixtureId = null; // removed by someone else: it is made again below
      continue;
    }
    if (!fx.played) {
      // the game sets series lengths of open fixtures from its own settings; ours stay as drawn
      if (!(fx.games || []).length && fx.bestOf !== s.bestOf) fx.bestOf = s.bestOf;
      continue;
    }
    const hw = fx.homeWins || 0;
    const aw = fx.awayWins || 0;
    const winner = hw > aw ? fx.homeId : fx.awayId;
    if (lib.record(ev.slots, s.id, winner)) {
      s.score = fx.homeId === s.teamA ? [hw, aw] : [aw, hw];
      s.goals = fx.homeId === s.teamA ? [fx.homeGoals || 0, fx.awayGoals || 0] : [fx.awayGoals || 0, fx.homeGoals || 0];
      out.results.push(s);
    }
  }
  // groups done -> playoff seeds: every group's 1st, then every group's 2nd ... (A1, B1, A2, B2, ...)
  if (ev.stage === "groups") {
    const gs = groupSlots(ev);
    if (gs.length && gs.every((s) => s.winner != null)) {
      const rows = [];
      for (const g of ev.groups) lib.groupQualifiers(ev.slots, g.prefix).forEach((t, i) => (rows[i] || (rows[i] = [])).push(t));
      ev.playoffSeeds = [].concat(...rows.filter(Boolean));
      ev.stage = "playoffs";
      out.playoffs = true;
    }
  }
  // finished when every playoff slot has a winner
  if (ev.stage === "playoffs") {
    const ps = playoffSlots(ev);
    if (ps.length && ps.every((s) => s.winner != null)) {
      out.finished = true;
      return out;
    }
  }
  // the next matches
  const parts = ev.stage === "groups" ? ev.groups.map((g) => ({ slots: ev.slots.filter((s) => s.id.indexOf(g.prefix + "-") === 0), seeds: g.seeds })) : [{ slots: playoffSlots(ev), seeds: ev.playoffSeeds || [] }];
  for (const p of parts) {
    for (const s of lib.open(p.slots, p.seeds)) out.created.push(makeFixture(state, ev, s, env.mark ? env.mark(ev, s) : null));
  }
  return out;
}

/**
 * Group tables from the slots: series won/lost, games won/lost, and where the club stands
 * ("q1".."q4" qualified, "out" eliminated, null still playing).
 */
function groupTable(ev, g, lib) {
  const slots = ev.slots.filter((s) => s.id.indexOf(g.prefix + "-") === 0);
  const rows = new Map(g.seeds.map((t, i) => [t, { teamId: t, seed: i + 1, w: 0, l: 0, gw: 0, gl: 0, status: null }]));
  const leadsOn = new Set();
  for (const s of slots) for (const ref of [s.a, s.b]) if (ref && ref.take === "loser") leadsOn.add(ref.from);
  for (const s of slots) {
    if (s.winner == null) continue;
    const loser = s.winner === s.teamA ? s.teamB : s.teamA;
    const sc = s.score || [0, 0];
    const [ws, ls] = s.winner === s.teamA ? sc : [sc[1], sc[0]];
    const W = rows.get(s.winner);
    const Lr = rows.get(loser);
    if (W) Object.assign(W, { w: W.w + 1, gw: W.gw + ws, gl: W.gl + ls });
    if (Lr) Object.assign(Lr, { l: Lr.l + 1, gw: Lr.gw + ls, gl: Lr.gl + ws });
    if (Lr && !leadsOn.has(s.id)) Lr.status = "out";
  }
  const q = lib.groupQualifiers(ev.slots, g.prefix);
  if (q.length) q.forEach((t, i) => rows.get(t) && (rows.get(t).status = "q" + (i + 1)));
  else {
    // a club already through before the deciders
    for (const x of ["win1", "win2"]) {
      const s = slots.find((y) => y.id === `${g.prefix}-${x}`);
      if (s && s.winner != null && rows.get(s.winner)) rows.get(s.winner).status = x === "win1" ? "q1" : "q2";
    }
  }
  const rank = (r) => (r.status && r.status[0] === "q" ? Number(r.status[1]) : r.status === "out" ? 9 + (r.w ? 0 : 1) : 5);
  return [...rows.values()].sort((a, b) => rank(a) - rank(b) || b.w - a.w || a.l - b.l || b.gw - b.gl - (a.gw - a.gl) || a.seed - b.seed);
}

/**
 * Final (or current) places: every slot can say what its loser and winner finish ({ place: { lose, win } }).
 * Clubs that share a place are ordered by games won minus lost in the event, then by seed.
 * @returns {{ teamId: number, place: number }[]}
 */
function placings(ev) {
  const place = new Map();
  const diff = new Map();
  const add = (t, n) => diff.set(t, (diff.get(t) || 0) + n);
  for (const s of ev.slots || []) {
    if (s.winner == null) continue;
    const loser = s.winner === s.teamA ? s.teamB : s.teamA;
    const sc = s.score || [0, 0];
    const [ws, ls] = s.winner === s.teamA ? sc : [sc[1], sc[0]];
    add(s.winner, ws - ls);
    add(loser, ls - ws);
    if (s.place && s.place.lose) place.set(loser, s.place.lose);
    if (s.place && s.place.win) place.set(s.winner, s.place.win);
  }
  const seedOf = (t) => {
    const i = (ev.field || []).indexOf(t);
    return i < 0 ? 999 : i;
  };
  return [...place.entries()]
    .map(([teamId, p]) => ({ teamId, place: p }))
    .sort((a, b) => a.place - b.place || (diff.get(b.teamId) || 0) - (diff.get(a.teamId) || 0) || seedOf(a.teamId) - seedOf(b.teamId));
}

/** Is the club out of the event (lost a slot nobody takes the loser from)? */
function eliminated(ev, teamId) {
  const leadsOn = new Set();
  for (const s of ev.slots || []) for (const ref of [s.a, s.b]) if (ref && ref.take === "loser") leadsOn.add(ref.from);
  return (ev.slots || []).some((s) => s.winner != null && s.winner !== teamId && (s.teamA === teamId || s.teamB === teamId) && !leadsOn.has(s.id));
}

/** Prize for a place from a table { place: money } (a place without its own line gets the line above it). */
function prizeFor(table, place) {
  let best = 0;
  let at = -1;
  for (const k of Object.keys(table)) {
    const p = Number(k);
    if (p <= place && p > at) {
      at = p;
      best = table[k];
    }
  }
  return best;
}

/** Serpentine split of a seeded field into groups (A gets 1, 4, 5, 8 ...; B gets 2, 3, 6, 7 ...). */
function serpentine(field, count, size) {
  const groups = [];
  for (let g = 0; g < count; g++) {
    const seeds = [];
    for (let j = 0; j < size; j++) {
      const k = j * count + (j % 2 === 0 ? g : count - 1 - g);
      if (field[k] != null) seeds.push(field[k]);
    }
    groups.push(seeds);
  }
  return groups;
}

// ------------------------------------------------------------------ more formats (multi-stage events)

/** a place in a bracket that nobody fills (fields that are not a power of two) */
const BYE = -1;
const isTeam = (id) => id != null && id !== BYE && id >= 0;
const nextPow2 = (n) => {
  let p = 1;
  while (p < n) p *= 2;
  return p;
};
const roundsOf = (n) => Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));

/**
 * The first rounds of a single elimination bracket of `size` (a power of two) until `advance` clubs are left:
 * a qualifier that cuts a big field down (an Open's 64 to 16). The winners of the last round go on.
 */
function seCut(prefix, size, advance, opts = {}) {
  const all = singleElim(prefix, size, { bestOf: opts.bestOf || 3 });
  const keep = all.filter((s) => size / 2 ** (s.round + 1) >= Math.max(1, advance));
  for (const s of keep) {
    delete s.place;
    s.stage = "qualifier";
    s.wave = s.round;
  }
  return keep;
}

/**
 * Double elimination for `size` clubs (a power of two, at least 4): an upper bracket like single elimination,
 * a lower bracket for the losers, and a grand final; with `reset` the lower bracket's club must win the grand
 * final twice (the second series is only played when needed).
 * Ids: <prefix>-u<round>m<match>, <prefix>-uf, <prefix>-l<round>m<match>, <prefix>-lf, <prefix>-gf, <prefix>-gf2.
 */
function doubleElim(prefix, size, opts = {}) {
  const n = Math.max(4, nextPow2(size));
  const k = roundsOf(n);
  const bo = opts.bestOf || 5;
  const id = (x) => `${prefix}-${x}`;
  let order = [0, 1];
  while (order.length < n) {
    const next = [];
    for (const s of order) next.push(s, order.length * 2 - 1 - s);
    order = next;
  }
  const slots = [];
  const upper = []; // upper[r] = ids of round r
  for (let r = 0; r < k; r++) {
    const count = n / 2 ** (r + 1);
    upper[r] = [];
    for (let m = 0; m < count; m++) {
      const sid = r === k - 1 ? id("uf") : id(`u${r + 1}m${m + 1}`);
      const a = r === 0 ? seed(order[m * 2]) : winnerOf(upper[r - 1][m * 2]);
      const b = r === 0 ? seed(order[m * 2 + 1]) : winnerOf(upper[r - 1][m * 2 + 1]);
      slots.push(slot(sid, r === k - 1 ? "semi" : "upper", a, b, { bestOf: bo, bracket: "upper", wave: 2 * r }));
      upper[r].push(sid);
    }
  }
  // the lower bracket: losers of round 1 meet, then every upper round's losers drop in
  const lowerRounds = []; // [{ ids, wave }]
  let li = 0;
  const lid = (m, last) => (last ? id("lf") : id(`l${li}m${m + 1}`));
  li++;
  let prev = [];
  for (let m = 0; m < n / 4; m++) {
    const sid = lid(m, false);
    slots.push(slot(sid, "lower", loserOf(upper[0][m * 2]), loserOf(upper[0][m * 2 + 1]), { bestOf: bo, bracket: "lower", eliminates: true, wave: 1 }));
    prev.push(sid);
  }
  lowerRounds.push({ ids: prev.slice() });
  for (let r = 1; r < k; r++) {
    // drop-in: the lower winners against the losers of upper round r (crossed, so first meetings are not repeated)
    li++;
    const drops = upper[r].slice();
    if (r % 2 === 1) drops.reverse();
    const last = r === k - 1;
    const now = [];
    for (let m = 0; m < prev.length; m++) {
      const sid = lid(m, last);
      slots.push(slot(sid, last ? "semi" : "lower", winnerOf(prev[m]), loserOf(drops[m]), { bestOf: bo, bracket: "lower", eliminates: true, wave: 2 * r + 1 }));
      now.push(sid);
    }
    lowerRounds.push({ ids: now.slice() });
    prev = now;
    if (last) break;
    // consolidation: the drop-in winners play each other
    li++;
    const cons = [];
    for (let m = 0; m < prev.length / 2; m++) {
      const sid = lid(m, false);
      slots.push(slot(sid, "lower", winnerOf(prev[m * 2]), winnerOf(prev[m * 2 + 1]), { bestOf: bo, bracket: "lower", eliminates: true, wave: 2 * r + 2 }));
      cons.push(sid);
    }
    lowerRounds.push({ ids: cons.slice() });
    prev = cons;
  }
  // places of the lower bracket: the last round's loser is 3rd, earlier rounds share the places after it
  let place = 3;
  for (let i = lowerRounds.length - 1; i >= 0; i--) {
    for (const sid of lowerRounds[i].ids) slots.find((s) => s.id === sid).place = { lose: place };
    place += lowerRounds[i].ids.length;
  }
  const gfWave = 2 * (k - 1) + 2;
  const gf = slot(id("gf"), "final", winnerOf(id("uf")), winnerOf(id("lf")), { bestOf: opts.finalBestOf || bo, bracket: "final", wave: gfWave });
  slots.push(gf);
  if (opts.reset) {
    // played only when the lower bracket's club wins the first grand final
    slots.push(slot(id("gf2"), "final", winnerOf(id("gf")), loserOf(id("gf")), { bestOf: opts.finalBestOf || bo, bracket: "final", resetOf: id("gf"), place: { win: 1, lose: 2 }, wave: gfWave + 1 }));
  } else gf.place = { win: 1, lose: 2 };
  return slots;
}

/** GSL group of 4: openers, winners' and elimination match, decider; 1st = winners' match, 2nd = decider */
function gsl4(prefix, bestOf) {
  const id = (x) => `${prefix}-${x}`;
  const g = (x, a, b, extra) => slot(id(x), "group", a, b, Object.assign({ bestOf }, extra || {}));
  return [
    g("open1", seed(0), seed(3), { wave: 0 }),
    g("open2", seed(1), seed(2), { wave: 0 }),
    g("win", winnerOf(id("open1")), winnerOf(id("open2")), { qualifies: "first", wave: 1 }),
    g("elim", loserOf(id("open1")), loserOf(id("open2")), { eliminates: true, wave: 1 }),
    g("dec", loserOf(id("win")), winnerOf(id("elim")), { qualifies: "second", eliminates: true, wave: 2 }),
  ];
}

/** Round robin of n clubs (circle method): every pair once, `wave` = the round (n-1 rounds, n with an odd n). */
function roundRobin(prefix, n, opts = {}) {
  const ids = Array.from({ length: n }, (_, i) => i);
  if (n % 2) ids.push(null);
  const m = ids.length;
  const slots = [];
  let rot = ids.slice();
  for (let r = 0; r < m - 1; r++) {
    let k = 0;
    for (let i = 0; i < m / 2; i++) {
      const a = rot[i];
      const b = rot[m - 1 - i];
      if (a == null || b == null) continue;
      // alternate who is first so nobody is always "home"
      const [x, y] = (r + i) % 2 ? [b, a] : [a, b];
      slots.push(slot(`${prefix}-r${r + 1}m${++k}`, "group", seed(x), seed(y), { bestOf: opts.bestOf || 3, wave: r }));
    }
    rot = [rot[0], rot[m - 1], ...rot.slice(1, m - 1)];
  }
  return slots;
}

/** a round robin group's table: series, games, goals; sorted by series won, game difference, games won, goal difference, seed */
function rrTable(slots, seeds, advance) {
  const rows = new Map(seeds.filter(isTeam).map((t, i) => [t, { teamId: t, seed: i + 1, w: 0, l: 0, gw: 0, gl: 0, goals: 0, against: 0, status: null }]));
  let open = 0;
  for (const s of slots) {
    if (s.winner == null) {
      open++;
      continue;
    }
    if (!isTeam(s.teamA) || !isTeam(s.teamB)) continue;
    const sc = s.score || [0, 0];
    const gl = s.goals || [0, 0];
    const A = rows.get(s.teamA);
    const B = rows.get(s.teamB);
    if (A) Object.assign(A, { w: A.w + (s.winner === s.teamA ? 1 : 0), l: A.l + (s.winner === s.teamA ? 0 : 1), gw: A.gw + sc[0], gl: A.gl + sc[1], goals: A.goals + gl[0], against: A.against + gl[1] });
    if (B) Object.assign(B, { w: B.w + (s.winner === s.teamB ? 1 : 0), l: B.l + (s.winner === s.teamB ? 0 : 1), gw: B.gw + sc[1], gl: B.gl + sc[0], goals: B.goals + gl[1], against: B.against + gl[0] });
  }
  const out = [...rows.values()].sort((a, b) => b.w - a.w || b.gw - b.gl - (a.gw - a.gl) || b.gw - a.gw || b.goals - b.against - (a.goals - a.against) || a.seed - b.seed);
  if (!open) out.forEach((r, i) => (r.status = advance != null && i < advance ? "q" + (i + 1) : advance != null ? "out" : null));
  return out;
}

/**
 * Swiss: every club plays clubs with the same record until it has `wins` wins (through) or `losses` losses (out).
 * Records from the slots of the stage; `seeds` = the clubs in seed order.
 */
function swissTable(slots, seeds, wins, losses) {
  const rows = new Map(seeds.filter(isTeam).map((t, i) => [t, { teamId: t, seed: i + 1, w: 0, l: 0, gw: 0, gl: 0, opp: [], status: null }]));
  for (const s of slots) {
    if (s.winner == null) continue;
    for (const [me, other, idx] of [[s.teamA, s.teamB, 0], [s.teamB, s.teamA, 1]]) {
      const r = rows.get(me);
      if (!r) continue;
      if (s.winner === me) r.w++;
      else r.l++;
      const sc = s.score || [0, 0];
      r.gw += sc[idx];
      r.gl += sc[1 - idx];
      if (isTeam(other)) r.opp.push(other);
      else if (s.winner === me) r.byes = (r.byes || 0) + 1;
    }
  }
  for (const r of rows.values()) r.status = r.w >= wins ? "q" : r.l >= losses ? "out" : null;
  // through first (fewest losses), then the clubs still playing, then the clubs out (most wins); games, seed
  const rank = (r) => (r.status === "q" ? 0 : r.status === "out" ? 2 : 1);
  return [...rows.values()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.l - b.l : b.w - a.w || a.l - b.l) || b.gw - b.gl - (a.gw - a.gl) || b.gw - a.gw || a.seed - b.seed);
}

/**
 * The next Swiss round: clubs with the same record meet (the best seed against the worst it has not met yet);
 * when that cannot work out, a club moves to the nearest record. Nobody meets a club twice while another pairing
 * exists. With an odd number the lowest club without a bye so far gets one (a win).
 * Returns [[teamA, teamB|BYE], ...].
 */
function swissPairs(rows) {
  const active = rows.filter((r) => !r.status).sort((a, b) => b.w - a.w || a.l - b.l || a.seed - b.seed);
  const pairs = [];
  let list = active.slice();
  if (list.length % 2) {
    const free = [...list].reverse().find((r) => !r.byes) || list[list.length - 1];
    list = list.filter((r) => r !== free);
    pairs.push([free.teamId, BYE]);
  }
  const dist = (a, b) => Math.abs(a.w - b.w) + Math.abs(a.l - b.l);
  let budget = 50000;
  const solve = (rest, strict) => {
    if (!rest.length) return [];
    if (--budget < 0) return null;
    const [top, ...others] = rest;
    const order = others
      .map((r, i) => ({ r, i }))
      .filter((x) => !strict || !top.opp.includes(x.r.teamId))
      .sort((x, y) => dist(top, x.r) - dist(top, y.r) || y.i - x.i);
    for (const { r } of order) {
      const sub = solve(others.filter((o) => o !== r), strict);
      if (sub) return [[top.teamId, r.teamId], ...sub];
    }
    return null;
  };
  const best = solve(list, true) || ((budget = 50000), solve(list, false)) || [];
  return pairs.concat(best);
}

/** first Swiss round: the top half against the bottom half (1 v n/2+1 ...) */
function swissFirst(seeds) {
  const t = seeds.filter(isTeam);
  const half = Math.ceil(t.length / 2);
  const pairs = [];
  for (let i = 0; i < half; i++) pairs.push([t[i], t[i + half] != null ? t[i + half] : BYE]);
  return pairs;
}

// ------------------------------------------------------------------ show formats: gauntlet, lives, clash

/**
 * The gauntlet ("ladder", king of the hill): the two lowest seeds open, the winner meets the next seed up, until
 * somebody stands in front of seed 1 in the final. A good seed is worth something: seed 1 plays one series, seed 8
 * would have to win seven. Ids: <prefix>-l<match>, the last one <prefix>-final.
 */
function ladder(prefix, n, opts = {}) {
  const slots = [];
  const count = Math.max(1, n - 1);
  const id = (i) => (i === count - 1 ? `${prefix}-final` : `${prefix}-l${i + 1}`);
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    const b = i === 0 ? seed(n - 1) : winnerOf(id(i - 1));
    slots.push(slot(id(i), last ? "final" : "ladder", seed(n - 2 - i), b, { bestOf: last ? opts.finalBestOf || opts.bestOf || 5 : opts.bestOf || 5, eliminates: true, place: last ? { win: 1, lose: 2 } : { lose: n - i }, wave: i, round: i }));
  }
  return slots;
}

/**
 * Lives ("last one standing"): no bracket at all. Every club has `lives` lives, a lost series costs one, every round
 * is drawn again among the clubs still alive (same record first, no rematch while another pairing exists), and the
 * last one with a life wins. The table is a Swiss table without a number of wins to reach.
 */
const livesTable = (slots, seeds, lives) => swissTable(slots, seeds, Infinity, lives);
function livesNext(st, slots) {
  const rows = livesTable(slots, st.seeds, st.lives || 2);
  const alive = rows.filter((r) => !r.status);
  if (alive.length < 2) return null;
  if (alive.length === 2) return { pairs: [[alive[0].teamId, alive[1].teamId]], final: true };
  return { pairs: swissPairs(rows), final: false };
}
/** the rounds a field of n needs (clubs with the same record meet; a dry run on the numbers) */
function livesWaves(n, lives) {
  let c = Array.from({ length: lives }, (_, i) => (i ? 0 : n));
  let rounds = 0;
  while (c.reduce((a, b) => a + b, 0) > 1 && rounds < 30) {
    const next = c.map(() => 0);
    let odd = -1; // a club left over at a record meets the next record down
    for (let l = 0; l < lives; l++) {
      let k = c[l];
      if (odd >= 0 && k > 0) {
        next[odd]++; // the better record wins
        if (l + 1 < lives) next[l + 1]++;
        k--;
        odd = -1;
      }
      next[l] += Math.floor(k / 2);
      if (l + 1 < lives) next[l + 1] += Math.floor(k / 2);
      if (k % 2) odd = l;
    }
    if (odd >= 0) next[odd]++; // a bye
    c = next;
    rounds++;
  }
  return Math.max(1, rounds);
}
/** the round a club lost its last life in (null: still alive) */
function livesOut(slots, teamId, lives) {
  let lost = 0;
  for (const s of slots.slice().sort((a, b) => (a.round || 0) - (b.round || 0))) {
    if (s.winner == null || s.winner === teamId || (s.teamA !== teamId && s.teamB !== teamId)) continue;
    if (++lost >= lives) return s.round || 0;
  }
  return null;
}

/**
 * The clash (two camps, like a Ryder Cup): the first half of the seeds against the second half. Everybody plays
 * everybody of the other camp once, a series won is a point for the camp. Level at the end: the best club of each
 * camp plays the decider (`decider`, skipped when it is not needed).
 */
function clash(prefix, n, opts = {}) {
  const k = Math.floor(n / 2);
  const slots = [];
  for (let r = 0; r < k; r++) for (let i = 0; i < k; i++) slots.push(slot(`${prefix}-r${r + 1}m${i + 1}`, "clash", seed(i), seed(k + ((i + r) % k)), { bestOf: opts.bestOf || 5, wave: r, round: r }));
  slots.push(slot(`${prefix}-decider`, "final", { decider: 0 }, { decider: 1 }, { bestOf: opts.finalBestOf || opts.bestOf || 5, wave: k, round: k, decider: true }));
  return slots;
}
/** the clash's table: every club with its camp (0|1), and the camps' points */
function clashTable(slots, seeds) {
  const k = Math.floor(seeds.length / 2);
  const rows = rrTable(slots.filter((s) => !s.decider), seeds, null).map((r) => Object.assign(r, { camp: seeds.indexOf(r.teamId) < k ? 0 : 1 }));
  const points = [0, 0];
  for (const r of rows) points[r.camp] += r.w;
  const dec = slots.find((s) => s.decider && s.winner != null && !s.skipped);
  if (dec) points[seeds.indexOf(dec.winner) < k ? 0 : 1]++;
  return { rows, points, winner: points[0] === points[1] ? null : points[0] > points[1] ? 0 : 1 };
}

/**
 * Multi-stage events. ev.stages = [{ key, type: "se"|"de"|"rr"|"gsl"|"swiss"|"ladder"|"lives"|"clash", prefix, size,
 *   advance, groups, third, reset, wins, losses, lives, bo: { all, semi, final, third }, from, to }], ev.stageIndex,
 *   ev.slots, ev.field.
 * A stage is drawn when the one before is over (the first with ev.field); its qualifiers seed the next.
 * Slots carry `stageKey`, `wave` (round inside the stage) and `day` (day of the event).
 */
function boFor(st, s) {
  const bo = st.bo || {};
  const all = bo.all || 5;
  if (s.stage === "final") return bo.final || all;
  if (s.stage === "semi") return bo.semi || all;
  if (s.stage === "third") return bo.third || bo.semi || all;
  return all;
}

function stageSlots(ev, st) {
  return (ev.slots || []).filter((s) => s.stageKey === st.key);
}

/** how many rounds (waves) a stage has, for its days: from a dry draw of `n` clubs */
function stageWaves(st, n) {
  const t = st.type;
  if (t === "swiss") return Math.max(1, (st.wins || 3) + (st.losses || 3) - 1);
  if (t === "gsl") return 3;
  if (t === "ladder") return Math.max(1, n - 1);
  if (t === "lives") return livesWaves(n, st.lives || 2);
  if (t === "clash") return Math.floor(n / 2) + 1;
  if (t === "rr") {
    const g = Math.max(1, st.groups || 1);
    const size = Math.ceil(n / g);
    return Math.max(1, size % 2 ? size : size - 1);
  }
  const size = nextPow2(Math.max(2, n));
  if (t === "de") return 2 * (roundsOf(size) - 1) + 3 + (st.reset ? 1 : 0);
  if (st.advance) return Math.max(1, roundsOf(size) - roundsOf(st.advance));
  return roundsOf(size);
}

function dayFor(st, wave, waves) {
  const from = st.from || 0;
  const span = Math.max(1, (st.to != null ? st.to : from) - from + 1);
  return from + Math.min(span - 1, Math.floor((wave * span) / Math.max(1, waves)));
}

function drawStage(ev, st, seeds, lib) {
  st.seeds = seeds.slice();
  st.drawn = true;
  st.status = "live";
  st.out = [];
  let slots = [];
  const bo = st.bo && st.bo.all ? st.bo.all : 5;
  if (st.type === "se" || st.type === "de") {
    const size = st.type === "de" ? Math.max(4, nextPow2(seeds.length)) : nextPow2(Math.max(2, seeds.length));
    st.padded = seeds.concat(Array(size - seeds.length).fill(BYE));
    if (st.type === "de") slots = doubleElim(st.prefix, size, { bestOf: bo, reset: !!st.reset });
    else if (st.advance && st.advance > 1) slots = seCut(st.prefix, size, st.advance, { bestOf: bo });
    else {
      slots = singleElim(st.prefix, size, { bestOf: bo, third: !!st.third && size >= 4 });
      for (const s of slots) s.wave = s.round;
    }
    st.groupsList = [];
  } else if (st.type === "rr" || st.type === "gsl") {
    const count = Math.max(1, Math.min(st.groups || 1, Math.floor(seeds.length / 2)));
    const size = Math.ceil(seeds.length / count);
    const parts = serpentine(seeds, count, size);
    st.groupsList = parts.map((part, i) => {
      const letter = "ABCDEFGHIJKLMNOP"[i] || String(i + 1);
      const prefix = `${st.prefix}${letter}`;
      // GSL needs groups of exactly 4 or 8; any other size plays a round robin
      const kind = st.type === "gsl" && (part.length === 4 || part.length === 8) ? "gsl" + part.length : "rr";
      return { prefix, letter, seeds: part, kind };
    });
    for (const g of st.groupsList) {
      const gs = g.kind === "gsl8" ? lib.gsl8(g.prefix, bo) : g.kind === "gsl4" ? gsl4(g.prefix, bo) : roundRobin(g.prefix, g.seeds.length, { bestOf: bo });
      if (g.kind === "gsl8") for (const s of gs) s.wave = /open/.test(s.id) ? 0 : /dec/.test(s.id) ? 2 : 1;
      slots = slots.concat(gs);
    }
  } else if (st.type === "swiss") {
    st.groupsList = [{ prefix: st.prefix, letter: "", seeds: seeds.slice(), kind: "swiss" }];
    slots = swissSlots(st, swissFirst(seeds), 0);
  } else if (st.type === "ladder") {
    st.groupsList = [];
    slots = ladder(st.prefix, seeds.length, { bestOf: bo });
  } else if (st.type === "lives") {
    st.groupsList = [{ prefix: st.prefix, letter: "", seeds: seeds.slice(), kind: "lives" }];
    slots = swissSlots(st, swissFirst(seeds), 0, "lives");
  } else if (st.type === "clash") {
    st.groupsList = [{ prefix: st.prefix, letter: "", seeds: seeds.slice(), kind: "clash" }];
    slots = clash(st.prefix, seeds.length, { bestOf: bo });
  }
  const waves = stageWaves(st, seeds.length);
  for (const s of slots) {
    s.stageKey = st.key;
    if (s.wave == null) s.wave = lib.depth(slots, s.id);
    s.bestOf = boFor(st, s);
    s.day = dayFor(st, s.wave, waves);
  }
  ev.slots = (ev.slots || []).concat(slots);
  return slots;
}

function swissSlots(st, pairs, round, stage) {
  const idx = (t) => st.seeds.indexOf(t);
  const out = [];
  pairs.forEach(([a, b], i) => {
    const s = slot(`${st.prefix}-s${round + 1}m${i + 1}`, stage || "swiss", seed(idx(a)), b === BYE ? { bye: true } : seed(idx(b)), { wave: round, round });
    if (b === BYE) Object.assign(s, { teamA: a, teamB: BYE, winner: a, bye: true, score: [0, 0] });
    out.push(s);
  });
  return out;
}

/** fill in byes (a club against nobody goes through) and an unneeded bracket reset; true when something changed */
function settle(ev, st, lib) {
  const slots = stageSlots(ev, st);
  const seeds = st.padded || st.seeds || [];
  const groupSeeds = (s) => {
    const g = (st.groupsList || []).find((x) => s.id.indexOf(x.prefix + "-") === 0);
    return g ? g.seeds : seeds;
  };
  let changed = false;
  for (let guard = 0; guard < 200; guard++) {
    let any = false;
    for (const s of slots) {
      if (s.winner != null) continue;
      if (s.decider) {
        // the clash's decider: only when the camps are level after every other series
        if (s.teamA != null || slots.some((x) => x !== s && x.winner == null)) continue;
        const tb = clashTable(slots, seeds);
        const best = (camp) => tb.rows.find((r) => r.camp === camp).teamId;
        Object.assign(s, { teamA: best(0), teamB: best(1) });
        if (tb.winner != null) Object.assign(s, { winner: best(tb.winner), skipped: true });
        any = true;
        continue;
      }
      if (s.resetOf) {
        const first = lib.byId(slots, s.resetOf);
        if (first && first.winner != null && first.winner === first.teamA) {
          Object.assign(s, { teamA: first.teamA, teamB: first.teamB, winner: first.winner, skipped: true });
          any = true;
        }
        continue;
      }
      const sd = groupSeeds(s);
      if (s.teamA == null) s.teamA = lib.resolve(slots, s.a, sd);
      if (s.teamB == null && !(s.b && s.b.bye)) s.teamB = lib.resolve(slots, s.b, sd);
      const a = s.teamA;
      const b = s.teamB;
      if (a == null || b == null) continue;
      if (a === BYE || b === BYE) {
        s.winner = a === BYE ? b : a;
        s.bye = true;
        s.score = [0, 0];
        any = true;
      }
    }
    if (!any) break;
    changed = true;
  }
  return changed;
}

function stageOver(ev, st) {
  const slots = stageSlots(ev, st);
  if (!slots.length) return false;
  if (!slots.every((s) => s.winner != null)) return false;
  if (st.type === "swiss") return swissTable(slots, st.seeds, st.wins || 3, st.losses || 3).every((r) => r.status);
  if (st.type === "lives") return !livesNext(st, slots);
  return true;
}

/** the clubs a stage sends on, in seed order for the next stage */
function qualifiersOf(ev, st, lib) {
  const slots = stageSlots(ev, st);
  if (st.type === "se" && st.advance) {
    const last = Math.max(...slots.map((s) => s.round));
    const pos = (t) => (st.seeds || []).indexOf(t);
    return slots.filter((s) => s.round === last).map((s) => s.winner).filter(isTeam).sort((a, b) => pos(a) - pos(b));
  }
  if (st.type === "swiss") return swissTable(slots, st.seeds, st.wins || 3, st.losses || 3).filter((r) => r.status === "q").map((r) => r.teamId);
  if (st.type === "rr" || st.type === "gsl") {
    const rows = [];
    for (const g of st.groupsList || []) groupRanking(ev, st, g, lib).slice(0, groupAdvance(st, g)).forEach((t, i) => (rows[i] || (rows[i] = [])).push(t));
    return [].concat(...rows.filter(Boolean));
  }
  return [];
}

function groupAdvance(st, g) {
  if (g.kind === "gsl8") return 4;
  if (g.kind === "gsl4") return 2;
  return Math.max(1, Math.min(g.seeds.length - 1, st.advance || 2));
}

/** a group's clubs in finishing order */
function groupRanking(ev, st, g, lib) {
  const slots = stageSlots(ev, st).filter((s) => s.id.indexOf(g.prefix + "-") === 0);
  if (g.kind === "gsl8") {
    const q = lib.groupQualifiers(slots, g.prefix);
    const rest = rrTable(slots, g.seeds, null).map((r) => r.teamId).filter((t) => !q.includes(t));
    return q.concat(rest);
  }
  if (g.kind === "gsl4") {
    const by = (x) => slots.find((s) => s.id === `${g.prefix}-${x}`) || {};
    const loser = (s) => (s.winner == null ? null : s.winner === s.teamA ? s.teamB : s.teamA);
    const order = [by("win").winner, by("dec").winner, loser(by("dec")), loser(by("elim"))];
    return order.every((x) => x != null) ? order : rrTable(slots, g.seeds, null).map((r) => r.teamId);
  }
  return rrTable(slots, g.seeds, null).map((r) => r.teamId);
}

/** a group table for the window: rr rows, or GSL rows with the qualifiers marked */
function stageTable(ev, st, g, lib) {
  const slots = stageSlots(ev, st).filter((s) => s.id.indexOf(g.prefix + "-") === 0);
  if (g.kind === "swiss") return swissTable(stageSlots(ev, st), st.seeds, st.wins || 3, st.losses || 3);
  if (g.kind === "lives") {
    const lives = st.lives || 2;
    const rows = livesTable(slots, st.seeds, lives).map((r) => Object.assign(r, { left: Math.max(0, lives - r.l), outIn: livesOut(slots, r.teamId, lives) }));
    // alive first (fewest losses), then the clubs that lasted longest
    return rows.sort((a, b) => (b.left > 0) - (a.left > 0) || (a.left > 0 ? b.left - a.left : b.outIn - a.outIn) || b.w - a.w || a.seed - b.seed);
  }
  if (g.kind === "clash") return clashTable(slots, st.seeds).rows;
  const adv = groupAdvance(st, g);
  if (g.kind === "rr") return rrTable(slots, g.seeds, adv);
  const done = slots.length && slots.every((s) => s.winner != null);
  const rows = rrTable(slots, g.seeds, null);
  if (done) {
    const order = groupRanking(ev, st, g, lib);
    rows.sort((a, b) => order.indexOf(a.teamId) - order.indexOf(b.teamId));
    rows.forEach((r, i) => (r.status = i < adv ? "q" + (i + 1) : "out"));
  }
  return rows;
}

/**
 * Bring a multi-stage event up to date. env: { lib?, mark?(ev, s), internal?(ev, s) -> bool,
 * simulate?(ev, s) -> { winner, score, goals } } (internal slots are decided by the caller's model, not by fixtures).
 * Returns { results: [slot], created: [fixture], drawn: [stage key], finished: bool }.
 */
function runStages(state, ev, env = {}) {
  const lib = env.lib || bracketLib(null);
  const out = { results: [], created: [], drawn: [], finished: false };
  if (ev.stage !== "live" || !Array.isArray(ev.stages) || !ev.stages.length) return out;
  if (!Array.isArray(ev.slots)) ev.slots = [];
  const today = state.currentDate;
  for (let guard = 0; guard < 40; guard++) {
    const st = ev.stages[ev.stageIndex || 0];
    if (!st) break;
    if (!st.drawn) {
      const prev = ev.stages[(ev.stageIndex || 0) - 1];
      drawStage(ev, st, prev ? prev.out : ev.field, lib);
      out.drawn.push(st.key);
    }
    const slots = stageSlots(ev, st);
    // results: the game's fixtures, or our own model for internal slots on their day
    for (const s of slots) {
      if (s.winner != null) continue;
      if (s.internal) {
        if (!isTeam(s.teamA) || !isTeam(s.teamB) || cmpDate(slotDate(ev, s, null), today) > 0 || typeof env.simulate !== "function") continue;
        const r = env.simulate(ev, s);
        if (r && (r.winner === s.teamA || r.winner === s.teamB)) {
          s.winner = r.winner;
          s.score = r.score || [0, 0];
          s.goals = r.goals || [0, 0];
          s.games = r.games || null;
          out.results.push(s);
        }
        continue;
      }
      if (!s.fixtureId) continue;
      const fx = fixtureById(state, s.fixtureId);
      if (!fx) {
        s.fixtureId = null; // removed by someone else: made again below
        continue;
      }
      if (!fx.played) {
        if (!(fx.games || []).length && fx.bestOf !== s.bestOf) fx.bestOf = s.bestOf;
        continue;
      }
      const hw = fx.homeWins || 0;
      const aw = fx.awayWins || 0;
      const winner = hw > aw ? fx.homeId : fx.awayId;
      if (winner === s.teamA || winner === s.teamB) {
        s.winner = winner;
        s.score = fx.homeId === s.teamA ? [hw, aw] : [aw, hw];
        s.goals = fx.homeId === s.teamA ? [fx.homeGoals || 0, fx.awayGoals || 0] : [fx.awayGoals || 0, fx.homeGoals || 0];
        out.results.push(s);
      }
    }
    settle(ev, st, lib);
    // lives: the next round is drawn among the clubs still alive
    if (st.type === "lives" && slots.every((s) => s.winner != null)) {
      const nx = livesNext(st, slots);
      if (nx) {
        const round = Math.max(...slots.map((s) => s.round || 0)) + 1;
        const next = swissSlots(st, nx.pairs, round, nx.final ? "final" : "lives");
        const waves = stageWaves(st, st.seeds.length);
        for (const s of next) Object.assign(s, { stageKey: st.key, bestOf: boFor(st, s), day: dayFor(st, round, waves) });
        ev.slots = ev.slots.concat(next);
        continue;
      }
    }
    // Swiss: the next round once this one is over
    if (st.type === "swiss" && slots.every((s) => s.winner != null) && !stageOver(ev, st)) {
      const rows = swissTable(stageSlots(ev, st), st.seeds, st.wins || 3, st.losses || 3);
      const round = Math.max(...stageSlots(ev, st).map((s) => s.round || 0)) + 1;
      const waves = stageWaves(st, st.seeds.length);
      const next = swissSlots(st, swissPairs(rows), round);
      for (const s of next) Object.assign(s, { stageKey: st.key, bestOf: boFor(st, s), day: dayFor(st, round, waves) });
      ev.slots = ev.slots.concat(next);
      continue;
    }
    if (stageOver(ev, st)) {
      st.status = "done";
      const last = (ev.stageIndex || 0) >= ev.stages.length - 1;
      if (last) {
        ev.placings = eventPlacings(ev, lib);
        out.finished = true;
        return out;
      }
      st.out = qualifiersOf(ev, st, lib);
      ev.stageIndex = (ev.stageIndex || 0) + 1;
      continue;
    }
    // the next matches
    const groups = st.groupsList && st.groupsList.length ? st.groupsList : [{ prefix: st.prefix, seeds: st.padded || st.seeds }];
    for (const g of groups) {
      const part = slots.filter((s) => s.id.indexOf(g.prefix + "-") === 0);
      for (const s of lib.open(part, st.padded && !(st.groupsList || []).length ? st.padded : g.seeds)) {
        if (!isTeam(s.teamA) || !isTeam(s.teamB)) continue;
        if (env.internal && env.internal(ev, s)) {
          s.internal = true;
          continue;
        }
        out.created.push(makeFixture(state, ev, s, env.mark ? env.mark(ev, s) : null));
      }
    }
    // internal slots due today are played in the next pass of the same day
    if (slots.some((s) => s.internal && s.winner == null && cmpDate(slotDate(ev, s, null), today) <= 0)) continue;
    break;
  }
  return out;
}

/**
 * Final places of a multi-stage event: the last stage by its slots (or its table), every earlier stage's
 * eliminated clubs behind everyone who went on; clubs that went out the same way share a place.
 */
function eventPlacings(ev, lib) {
  lib = lib || bracketLib(null);
  const out = new Map();
  const stages = ev.stages || [];
  for (let k = stages.length - 1; k >= 0; k--) {
    const st = stages[k];
    if (!st.drawn) continue;
    const slots = stageSlots(ev, st);
    const offset = k === stages.length - 1 ? 0 : (st.out || []).length;
    const gone = (st.seeds || []).filter((t) => isTeam(t) && !(k < stages.length - 1 && (st.out || []).includes(t)));
    let keyOf;
    if (st.type === "lives") {
      // the winner, then by the round the last life went (the same round shares a place)
      const outIn = new Map(gone.map((t) => [t, livesOut(slots, t, st.lives || 2)]));
      const val = (t) => (outIn.get(t) == null ? 999 : outIn.get(t));
      for (const t of gone) if (!out.has(t)) out.set(t, offset + 1 + gone.filter((x) => val(x) > val(t)).length);
      continue;
    }
    if (st.type === "clash") {
      // a camp wins together: its clubs share the first place, the other camp the one after
      const tb = clashTable(slots, st.seeds);
      for (const r of tb.rows) if (!out.has(r.teamId)) out.set(r.teamId, tb.winner == null || r.camp === tb.winner ? 1 : 1 + tb.rows.filter((x) => x.camp === tb.winner).length);
      continue;
    }
    if ((st.type === "ladder" || st.type === "se" || st.type === "de") && !(st.advance && st.advance > 1)) {
      for (const p of placings({ slots, field: st.seeds })) if (isTeam(p.teamId) && !out.has(p.teamId)) out.set(p.teamId, p.place);
      continue;
    }
    if (st.type === "se") {
      const lostIn = new Map();
      for (const s of slots) if (s.winner != null && isTeam(s.teamA) && isTeam(s.teamB)) lostIn.set(s.winner === s.teamA ? s.teamB : s.teamA, s.round);
      keyOf = (t) => (lostIn.has(t) ? lostIn.get(t) : 99);
    } else if (st.type === "swiss") {
      const rows = new Map(swissTable(slots, st.seeds, st.wins || 3, st.losses || 3).map((r) => [r.teamId, r]));
      keyOf = (t) => (rows.get(t) ? rows.get(t).w * 100 - rows.get(t).l : 0);
    } else {
      // groups: the place in the group (GSL: series won), shared across groups
      const pos = new Map();
      const wins = new Map();
      for (const g of st.groupsList || []) {
        groupRanking(ev, st, g, lib).forEach((t, i) => pos.set(t, i));
        for (const r of rrTable(slots.filter((s) => s.id.indexOf(g.prefix + "-") === 0), g.seeds, null)) wins.set(r.teamId, r.w);
      }
      keyOf = (t) => (/^gsl/.test(((st.groupsList || []).find((g) => g.seeds.includes(t)) || {}).kind || "") ? (wins.get(t) || 0) : -(pos.has(t) ? pos.get(t) : 99));
    }
    const keys = new Map(gone.map((t) => [t, keyOf(t)]));
    for (const t of gone) {
      if (out.has(t)) continue;
      const better = gone.filter((x) => keys.get(x) > keys.get(t)).length;
      out.set(t, offset + 1 + better);
    }
  }
  const seedOf = (t) => {
    const i = (ev.field || []).indexOf(t);
    return i < 0 ? 999 : i;
  };
  return [...out.entries()].map(([teamId, place]) => ({ teamId, place })).sort((a, b) => a.place - b.place || seedOf(a.teamId) - seedOf(b.teamId));
}

/** where a club stands in a multi-stage event: "in" | "out" | "done" (with its place) | null (not in it) */
function standing(ev, teamId) {
  if (!(ev.field || []).includes(teamId)) return null;
  if (ev.stage === "done") {
    const p = (ev.placings || []).find((x) => x.teamId === teamId);
    return { status: "done", place: p ? p.place : null };
  }
  for (const st of ev.stages || []) {
    if (!st.drawn) break;
    if (!(st.seeds || []).includes(teamId)) return { status: "out" };
    const slots = stageSlots(ev, st);
    if (st.status === "done") {
      if (!(st.out || []).includes(teamId)) return { status: "out" };
      continue;
    }
    if (st.type === "swiss") {
      const r = swissTable(slots, st.seeds, st.wins || 3, st.losses || 3).find((x) => x.teamId === teamId);
      return { status: r && r.status === "out" ? "out" : "in" };
    }
    if (st.type === "lives") return { status: livesOut(slots, teamId, st.lives || 2) == null ? "in" : "out" };
    if (st.type === "se" || st.type === "de" || st.type === "ladder") return { status: eliminated({ slots }, teamId) ? "out" : "in" };
    return { status: "in" };
  }
  return { status: "in" };
}

/** A service other plugins can use: the functions above plus the bracket functions of the game. */
function createEngine(game) {
  const lib = bracketLib(game);
  const sources = new Map();
  const busy = new Map();
  return {
    lib,
    dates: { addDays, daysBetween, cmpDate },
    singleElim,
    serpentine,
    step: (state, ev, env) => step(state, ev, Object.assign({ lib }, env || {})),
    slotDate,
    groupTable: (ev, g) => groupTable(ev, g, lib),
    placings,
    eliminated,
    prizeFor,
    groupSlots,
    playoffSlots,
    // multi-stage events (always the engine's own bracket functions: they know byes and resets)
    BYE,
    doubleElim,
    roundRobin,
    gsl4,
    seCut,
    swissTable,
    swissPairs,
    rrTable,
    runStages: (state, ev, env) => runStages(state, ev, env),
    eventPlacings: (ev) => eventPlacings(ev),
    stageTable: (ev, st, g) => stageTable(ev, st, g, bracketLib(null)),
    stageWaves,
    standing,
    makeFixture,
    /** calendar entries of every event plugin: fn(state) -> [{ id, name, startDate, endDate, stage, page }] */
    addCalendar(owner, fn) {
      sources.set(owner, fn);
      return () => sources.delete(owner);
    },
    /** plugins say which of their events a club still plays in: fn(state, teamId) -> the event's name or null */
    addClubBusy(owner, fn) {
      busy.set(owner, fn);
      return () => busy.delete(owner);
    },
    clubBusy(state, teamId) {
      for (const fn of busy.values()) {
        const name = fn(state, teamId);
        if (name != null) return name;
      }
      return null;
    },
    calendar(state) {
      const out = [];
      for (const [owner, fn] of sources) {
        try {
          for (const e of fn(state) || []) out.push(Object.assign({ owner }, e));
        } catch (e) {
          /* one plugin's calendar never breaks another's */
        }
      }
      return out.sort((a, b) => cmpDate(a.startDate, b.startDate));
    },
  };
}

module.exports = {
  createEngine,
  bracketLib,
  singleElim,
  serpentine,
  step,
  slotDate,
  groupTable,
  placings,
  eliminated,
  prizeFor,
  groupSlots,
  playoffSlots,
  dates: { addDays, daysBetween, cmpDate },
  BYE,
  nextPow2,
  doubleElim,
  roundRobin,
  gsl4,
  seCut,
  ladder,
  clash,
  clashTable,
  livesTable,
  livesWaves,
  rrTable,
  swissTable,
  swissPairs,
  swissFirst,
  stageWaves,
  drawStage,
  runStages,
  eventPlacings,
  stageTable,
  standing,
  makeFixture,
  fixtureById,
};
