"use strict";

/**
 * The stages of a recorded event, played out: who meets whom, when, and who goes on. On top of BoostHub's event engine
 * (../ewc/engine.js: round robin, Swiss pairings, tables, fixtures of the game).
 *
 * An event:  { id, startDate, endDate, field: [clubId], stages: [stage], at, slots: [match] }
 * A stage:   { t: "rr"|"swiss"|"gsl"|"de"|"se"|"page"|"hybrid", adv, bo, late?, final?, groups?, direct?, lower?,
 *              reset?, third?, all?, sets?, size?, days: [first, last] }      (scripts/rlcs-history/plan.js says what each is)
 *            while it runs also: key (its letter), parts: [{ letter, prefix, seeds }], waiting: [clubId], out: [clubId]
 * A match (the game's slot): { id, stage, bestOf, a, b, teamA, teamB, winner, fixtureId } with a, b = { seed } or
 *            { from, take: "winner"|"loser" }; ours: k (the stage's letter), round, day, score, seriesIds (sets), internal
 */

const E = require("../ewc/engine");
const { BYE, nextPow2 } = E;

const seed = (n) => ({ seed: n });
const won = (id) => ({ from: id, take: "winner" });
const lost = (id) => ({ from: id, take: "loser" });
const isTeam = (x) => x != null && x !== BYE && x >= 0;
const LETTERS = "ABCDEFGHIJKLMNO";

/** 0 meets the last, 1 the one before in the other half ...: the places of a bracket of n */
function bracketOrder(n) {
  let order = [0];
  while (order.length < n) order = order.flatMap((s) => [s, order.length * 2 - 1 - s]);
  return order;
}

// ------------------------------------------------------------------ brackets

/** the biggest power of two that fits into n (at least 1) */
const powIn = (n) => 2 ** Math.floor(Math.log2(Math.max(1, n)));

/**
 * Single or double elimination until `adv` clubs are left. `upper` places start in the upper bracket, `lower` in the
 * lower one (their seeds follow the upper ones); both are powers of two, empty places are byes.
 * out: the matches (or seeds) whose winners go on, upper bracket first; up: how many of them are from the upper one.
 */
function elimination(id, upper, lower, adv, opts) {
  const slots = [];
  const make = (name, stage, a, b, extra) => (slots.push({ id: id(name), stage, a, b, ...extra }), id(name));
  let up = bracketOrder(upper).map(seed);
  let low = lower ? bracketOrder(lower).map((i) => seed(upper + i)) : [];
  let ur = 0;
  let lr = 0;
  const pairs = (list, name, stage, extra) => {
    const out = [];
    for (let i = 0; i < list.length; i += 2) out.push(make(`${name}m${i / 2 + 1}`, stage, list[i], list[i + 1], extra));
    return out;
  };
  if (opts.single) {
    let last = [];
    while (up.length > adv) {
      ur++;
      const left = up.length;
      const ids = left === 2 ? [make("final", "final", up[0], up[1], { left })] : pairs(up, `r${ur}`, left === 4 ? "semi" : left === 8 ? "quarter" : "upper", { left });
      if (left === 2 && opts.third && last.length === 2) make("third", "third", lost(last[0]), lost(last[1]), { left });
      last = ids;
      up = ids.map(won);
    }
    return { slots, out: up, up: up.length };
  }
  // what stays in each bracket at the end: 8 = 4 + 4, 6 = 4 + 2, 24 = 16 + 8; one winner: a grand final
  let keepUp = adv === 1 ? 1 : powIn(adv);
  if (adv > 1 && keepUp === adv) keepUp = adv / 2;
  const keepLow = adv === 1 ? 1 : adv - keepUp;
  const lowRound = (list) => {
    lr++;
    return pairs(list, `l${lr}`, "lower", { left: list.length, low: 1 }).map(won);
  };
  while (up.length > keepUp) {
    ur++;
    const ids = pairs(up, `u${ur}`, up.length === 2 ? "semi" : "upper", { left: up.length });
    up = ids.map(won);
    let drop = ids.map(lost);
    if (!low.length) low = drop;
    else {
      while (low.length > drop.length) low = lowRound(low);
      // (crossed, so that a first meeting is not played again at once)
      if (ur % 2 === 0) drop = drop.reverse();
      low = lowRound(low.flatMap((x, i) => [x, drop[i]]));
    }
    const next = up.length > keepUp ? up.length / 2 : keepLow;
    while (low.length > next) low = lowRound(low);
  }
  while (low.length > keepLow) low = lowRound(low);
  if (adv > 1) return { slots, out: [...up, ...low], up: up.length };
  make("final", "final", up[0], low[0], { left: 2 });
  if (opts.reset) make("final2", "final", won(id("final")), lost(id("final")), { left: 2, resetOf: id("final") });
  return { slots, out: [won(id(opts.reset ? "final2" : "final"))] };
}

/**
 * Page playoffs for six: the best two wait in the semi-finals, 3 meets 4 (the loser gets a second chance), 5 meets 6.
 * For four (adv 2): the first two meet, the winner is through; the loser meets the winner of the other two.
 */
function pagePlayoff(id, n, adv) {
  const s = (name, stage, a, b, left) => ({ id: id(name), stage, a, b, left });
  const at = n > 4 ? 2 : 0;
  const slots = [s("u1", "upper", seed(at), seed(at + 1), 6), s("l1", "lower", seed(at + 2), seed(at + 3), 6), s("l2", "lower", lost(id("u1")), won(id("l1")), 5)];
  if (!at) return { slots, out: [won(id("u1")), won(id("l2"))].slice(0, adv) };
  slots.push(s("sfa", "semi", seed(0), won(id("l2")), 4), s("sfb", "semi", seed(1), won(id("u1")), 4), s("final", "final", won(id("sfa")), won(id("sfb")), 2));
  return { slots, out: [won(id("final"))] };
}

/** the best four may lose once before the semi-finals, the others (four or eight) may not */
function hybrid(id, n) {
  const s = (name, stage, a, b, left) => ({ id: id(name), stage, a, b, left });
  const slots = [s("u1m1", "upper", seed(0), seed(3), 8), s("u1m2", "upper", seed(1), seed(2), 8)];
  let low;
  if (n > 8) {
    slots.push(...[0, 1, 2, 3].map((i) => s(`l1m${i + 1}`, "lower", seed(4 + i), seed(11 - i), 12)));
    slots.push(s("l2m1", "lower", won(id("l1m1")), won(id("l1m4")), 8), s("l2m2", "lower", won(id("l1m2")), won(id("l1m3")), 8));
    low = ["l2m1", "l2m2"];
  } else {
    slots.push(s("l1m1", "lower", seed(4), seed(7), 8), s("l1m2", "lower", seed(5), seed(6), 8));
    low = ["l1m1", "l1m2"];
  }
  slots.push(s("qfa", "quarter", lost(id("u1m1")), won(id(low[1])), 6), s("qfb", "quarter", lost(id("u1m2")), won(id(low[0])), 6));
  slots.push(s("sfa", "semi", won(id("u1m1")), won(id("qfb")), 4), s("sfb", "semi", won(id("u1m2")), won(id("qfa")), 4), s("final", "final", won(id("sfa")), won(id("sfb")), 2));
  return { slots, out: [won(id("final"))] };
}

/** how many matches somebody has to have played before this one (0 = the first round) */
function depths(slots) {
  const by = new Map(slots.map((s) => [s.id, s]));
  const kept = new Map();
  const of = (id) => {
    if (kept.has(id)) return kept.get(id);
    kept.set(id, 0);
    const s = by.get(id);
    const from = s ? [s.a, s.b].filter((r) => r && r.from && by.has(r.from)).map((r) => of(r.from) + 1) : [];
    const d = Math.max(0, ...from, s && s.resetOf ? of(s.resetOf) + 1 : 0);
    kept.set(id, d);
    return d;
  };
  for (const s of slots) of(s.id);
  return kept;
}

// ------------------------------------------------------------------ a stage

const bracketKind = (st) => (st.t === "gsl" ? "de" : st.t);
const isBracket = (st) => !["rr", "swiss"].includes(st.t);

/** best of how many a match is */
function lengthOf(st, m) {
  if (m.stage === "final" && st.final) return st.final;
  if (!st.late) return st.bo;
  if (m.stage === "final" || m.stage === "semi" || m.stage === "third") return st.late;
  // double elimination: the last four of each bracket
  return bracketKind(st) === "de" && m.left <= 4 && st.adv === 1 ? st.late : st.bo;
}

/** the day of the event a round is played on */
function dayOf(st, round, rounds) {
  const [from, to] = st.days || [0, 0];
  const span = Math.max(1, to - from + 1);
  return from + Math.min(span - 1, Math.floor((round * span) / Math.max(1, rounds)));
}

const prefixOf = (ev, st, letter) => `E${ev.id}${st.key}${letter || ""}-`;
const matchesOf = (ev, st) => ev.slots.filter((s) => s.k === st.key);

/** put the clubs into a stage: its groups and matches */
function draw(ev, st, seeds) {
  // (the last stage is "P": the game looks a final up as "E<id>P-final")
  st.key = ev.at === ev.stages.length - 1 ? "P" : LETTERS[ev.at];
  st.waiting = st.direct ? seeds.slice(0, st.direct) : [];
  const field = seeds.slice(st.waiting.length);
  const goOn = Math.max(1, st.adv || 1);
  // fewer clubs than places: nothing to play
  if (field.length < 2 || field.length <= goOn) {
    st.parts = [];
    st.out = [...st.waiting, ...field];
    return;
  }
  const count = Math.max(1, Math.min(st.groups || 1, Math.floor(field.length / 2)));
  const each = Math.max(1, Math.ceil(goOn / count));
  const parts = count > 1 ? E.serpentine(field, count, Math.ceil(field.length / count)) : [field];
  st.each = each;
  st.parts = parts.map((list, i) => ({ letter: count > 1 ? LETTERS[i] : "", prefix: prefixOf(ev, st, count > 1 ? LETTERS[i] : ""), seeds: list }));
  for (const p of st.parts) {
    const made = matches(st, p, each);
    const depth = depths(made);
    const rounds = Math.max(...depth.values(), 0) + 1;
    for (const m of made) place(st, m, m.round != null ? m.round : depth.get(m.id), st.t === "rr" ? p.rounds : st.t === "swiss" ? 5 : rounds);
    ev.slots.push(...made);
  }
}

function place(st, m, round, rounds) {
  m.k = st.key;
  m.round = round;
  m.bestOf = lengthOf(st, m);
  m.day = dayOf(st, round, rounds);
  if (st.all) m.allGames = 1;
  if (st.sets === "all" || (st.sets === "final" && m.stage === "final")) m.sets = 2;
}

/** the matches of one group (or of the whole stage) */
function matches(st, p, each) {
  const id = (name) => p.prefix + name;
  const n = p.seeds.length;
  if (st.t === "rr") {
    const list = E.roundRobin("x", n, { bestOf: st.bo });
    p.rounds = Math.max(...list.map((s) => s.wave), 0) + 1;
    return list.map((s) => ({ id: id(s.id.slice(2)), stage: "group", a: s.a, b: s.b, round: s.wave }));
  }
  if (st.t === "swiss") return swissRound(p, E.swissFirst(p.seeds), 0);
  const kind = bracketKind(st);
  if (kind === "page" && n >= 4) {
    p.slots = [...p.seeds, ...Array(Math.max(0, (n > 4 ? 6 : 4) - n)).fill(BYE)];
    const b = pagePlayoff(id, n, st.adv);
    p.out = b.out;
    return b.slots;
  }
  if (kind === "hybrid" && n > 4) {
    const size = n > 8 ? 12 : 8;
    p.slots = [...p.seeds, ...Array(size - n).fill(BYE)];
    const b = hybrid(id, size);
    p.out = b.out;
    return b.slots;
  }
  const low = kind === "de" && st.lower && n > st.lower ? st.lower : 0;
  const top = n - low;
  const upper = nextPow2(Math.max(2, top));
  const lower = low ? nextPow2(low) : 0;
  p.slots = [...p.seeds.slice(0, top), ...Array(upper - top).fill(BYE), ...p.seeds.slice(top), ...Array(lower - low).fill(BYE)];
  const b = elimination(id, upper, lower, each, { single: kind !== "de" || n < 3, reset: st.reset, third: st.third });
  p.out = b.out;
  p.up = b.up;
  return b.slots;
}

function swissRound(p, pairs, round) {
  const at = (t) => p.seeds.indexOf(t);
  return pairs.map(([a, b], i) => {
    const m = { id: `${p.prefix}s${round + 1}m${i + 1}`, stage: "group", round, a: seed(at(a)), b: b === BYE ? null : seed(at(b)), teamA: a, teamB: b === BYE ? null : b };
    return b === BYE ? Object.assign(m, { winner: a, bye: true }) : m;
  });
}

/** the club a reference stands for, null while nobody knows */
function refersTo(byId, ref, places) {
  if (!ref) return null;
  if (ref.seed != null) return places[ref.seed] == null ? BYE : places[ref.seed];
  const m = byId.get(ref.from);
  if (!m || m.winner == null) return null;
  if (m.bye && ref.take === "loser") return BYE;
  return ref.take === "winner" ? m.winner : m.winner === m.teamA ? m.teamB : m.teamA;
}

/** fill in who is known by now; matches against nobody are won at once. The matches ready to be played. */
function settle(ev, st) {
  const mine = matchesOf(ev, st);
  const byId = new Map(mine.map((m) => [m.id, m]));
  const ready = [];
  for (const p of st.parts) {
    const own = mine.filter((m) => m.id.startsWith(p.prefix));
    const places = p.slots || p.seeds;
    for (let again = true; again; ) {
      again = false;
      for (const m of own) {
        if (m.winner != null) continue;
        // (an empty place is not written down: pages see a match that waits for a club)
        const a = m.teamA != null ? m.teamA : refersTo(byId, m.a, places);
        const b = m.teamB != null ? m.teamB : refersTo(byId, m.b, places);
        if (isTeam(a)) m.teamA = a;
        if (isTeam(b)) m.teamB = b;
        if (a == null || b == null) continue;
        const first = m.resetOf ? byId.get(m.resetOf) : null;
        if (first && first.winner === first.teamA) Object.assign(m, { winner: first.winner, bye: true });
        else if (!isTeam(a) || !isTeam(b)) Object.assign(m, { winner: isTeam(a) ? a : b, bye: true });
        if (m.winner != null) again = true;
      }
    }
    ready.push(...own.filter((m) => m.winner == null && isTeam(m.teamA) && isTeam(m.teamB)));
  }
  return ready;
}

const LIVES = 3;
/** a group's table, best first: rows { teamId, w, l, gw, gl } */
function tableOf(ev, st, p) {
  const own = matchesOf(ev, st).filter((m) => m.id.startsWith(p.prefix));
  return st.t === "swiss" ? E.swissTable(own, p.seeds, LIVES, LIVES) : E.rrTable(own, p.seeds, null);
}

/** the clubs of a group in the order they finished: those who go on, then tiers of clubs that went out together */
function orderOf(ev, st, p) {
  if (!isBracket(st)) {
    const ids = tableOf(ev, st, p).map((r) => r.teamId);
    return { on: ids.slice(0, st.each), tiers: ids.slice(st.each).map((x) => [x]) };
  }
  const own = matchesOf(ev, st).filter((m) => m.id.startsWith(p.prefix));
  const byId = new Map(own.map((m) => [m.id, m]));
  const through = p.out.map((r) => refersTo(byId, r, p.slots));
  // whoever came through together stands in the order of the seeds, not of the bracket: there the third seed is at the
  // far end, and "the first six go to the league, the next eight to the Rival Series" sent him down every time
  const bySeed = (list) => list.filter(isTeam).sort((a, b) => p.seeds.indexOf(a) - p.seeds.indexOf(b));
  const on = p.up ? [...bySeed(through.slice(0, p.up)), ...bySeed(through.slice(p.up))] : through.filter(isTeam);
  const left = new Map(); // club -> the round of its last defeat (page and hybrid: how many were left before it)
  const small = ["page", "hybrid"].includes(st.t) && own.some((m) => m.left >= 5);
  for (const m of own) {
    if (m.bye || m.winner == null) continue;
    const l = m.winner === m.teamA ? m.teamB : m.teamA;
    if (isTeam(l) && !on.includes(l)) left.set(l, small ? 99 - m.left : Math.max(left.get(l) || 0, m.round));
  }
  const third = own.find((m) => m.stage === "third" && m.winner != null);
  const tiers = [];
  for (const [club, round] of left) (tiers[round] = tiers[round] || []).push(club);
  const out = tiers.filter(Boolean).reverse().map((t) => t.sort((a, b) => p.seeds.indexOf(a) - p.seeds.indexOf(b)));
  if (third) {
    const fourth = third.winner === third.teamA ? third.teamB : third.teamA;
    const rest = out.map((t) => t.filter((x) => x !== third.winner && x !== fourth)).filter((t) => t.length);
    rest.splice(1, 0, ...[third.winner, fourth].filter(isTeam).map((x) => [x]));
    return { on, tiers: rest };
  }
  return { on, tiers: out };
}

/** close a stage: who goes on (the groups' firsts, then their seconds ...) and in which order the others finished */
function close(ev, st) {
  const list = st.parts.map((p) => orderOf(ev, st, p));
  const on = [];
  for (let i = 0; i < Math.max(0, ...list.map((x) => x.on.length)); i++) for (const x of list) if (x.on[i] != null) on.push(x.on[i]);
  const places = st.waiting.length + Math.max(1, st.adv || 1);
  const all = [...st.waiting, ...on];
  st.out = all.slice(0, places);
  const gone = [all.slice(places)];
  for (let i = 0; i < Math.max(0, ...list.map((x) => x.tiers.length)); i++) gone.push(list.flatMap((x) => x.tiers[i] || []));
  st.gone = gone.filter((t) => t.length);
}

/** can a Swiss group stop: everybody has three wins or three losses, or no pairing is left */
function swissNext(ev, st, p) {
  const own = matchesOf(ev, st).filter((m) => m.id.startsWith(p.prefix));
  if (own.some((m) => m.winner == null)) return null;
  const rows = E.swissTable(own, p.seeds, LIVES, LIVES);
  if (rows.filter((r) => !r.status).length < 2) return [];
  const round = Math.max(...own.map((m) => m.round)) + 1;
  return round > 6 ? [] : swissRound(p, E.swissPairs(rows), round);
}

// ------------------------------------------------------------------ an event

/** the clubs in their final order, a tier for clubs that went out in the same round */
function finalOrder(ev) {
  const tiers = [];
  for (let i = ev.stages.length - 1; i >= 0; i--) {
    const st = ev.stages[i];
    if (!st.out) continue;
    if (i === ev.stages.length - 1) tiers.push(...st.out.map((x) => [x]));
    tiers.push(...(st.gone || []));
  }
  const seen = new Set();
  return tiers.map((t) => t.filter((x) => !seen.has(x) && seen.add(x))).filter((t) => t.length);
}

/**
 * Bring a running event up to date.
 * env: { today, dateOf(day) -> iso, fixture(id), create(match, date) -> fixture, internal(match, stage) -> bool,
 *        simulate(match) -> { winner, score } }
 * Matches that are `internal` are decided by env.simulate on their day, the others by the game's fixtures.
 * Returns true when the event is over.
 */
function run(ev, env) {
  for (let guard = 0; guard < 400; guard++) {
    const st = ev.stages[ev.at];
    if (!st) return true;
    if (!st.parts) draw(ev, st, ev.at ? ev.stages[ev.at - 1].out : ev.field);
    let moved = false;
    if (!st.out) {
      for (const m of matchesOf(ev, st)) if (m.winner == null && m.fixtureId != null && read(m, env)) moved = true;
      for (const m of settle(ev, st)) {
        if (m.fixtureId != null) continue;
        const date = env.dateOf(m.day);
        if (m.internal == null && env.internal(m, st)) m.internal = 1;
        if (m.internal) {
          if (date > env.today) continue;
          const r = env.simulate(m);
          Object.assign(m, { winner: r.winner, winsW: Math.max(...r.score), winsL: Math.min(...r.score), score: r.score, date });
          moved = true;
        } else m.fixtureId = env.create(m, date).id;
      }
      if (st.t === "swiss")
        for (const p of st.parts) {
          const next = swissNext(ev, st, p);
          if (!next || !next.length) continue;
          for (const m of next) place(st, m, m.round, 5);
          ev.slots.push(...next);
          moved = true;
        }
      if (moved) continue;
      if (matchesOf(ev, st).some((m) => m.winner == null)) return false;
      close(ev, st);
    }
    if (ev.at >= ev.stages.length - 1) return true;
    ev.at++;
  }
  return false;
}

/** a match's result from its fixture; a match of sets needs two of three series */
function read(m, env) {
  const f = env.fixture(m.fixtureId);
  if (!f) {
    m.fixtureId = null;
    return true;
  }
  if (!f.played) return false;
  const a = f.homeId === m.teamA ? f.homeWins : f.awayWins;
  const b = f.homeId === m.teamA ? f.awayWins : f.homeWins;
  if (!m.sets) {
    Object.assign(m, { winner: a > b ? m.teamA : m.teamB, score: [a, b] });
    return true;
  }
  m.seriesIds = [...(m.seriesIds || []), f.id];
  m.score = [(m.score ? m.score[0] : 0) + (a > b ? 1 : 0), (m.score ? m.score[1] : 0) + (a > b ? 0 : 1)];
  if (Math.max(...m.score) >= m.sets) m.winner = m.score[0] > m.score[1] ? m.teamA : m.teamB;
  else m.fixtureId = null;
  return true;
}

module.exports = { run, finalOrder, tableOf, matchesOf, bracketOrder, elimination, pagePlayoff, hybrid, depths, isTeam, isBracket, BYE };
