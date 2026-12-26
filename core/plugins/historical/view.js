"use strict";

/**
 * An event of the recorded RLCS as pages can draw it (game window, pure): its stages in order, each one groups, a
 * Swiss table or a bracket. Shared by the hub's window and the menu inside Rocket League. A match's id says where it
 * belongs: E<event><stage letter><group letter>-<place>. (Seasons played with v0.3.0-beta.15 also have the pools of an
 * open qualifier: "Q<n>P<pool>-".)
 */

const list = (x) => (Array.isArray(x) ? x : []);
const num = (x) => Number(x) || 0;

/** the games won on both sides of a match: [a, b], or null without a result */
function scoreOf(slot, fixtures) {
  if (slot.winner == null) return null;
  if (slot.score) return slot.score;
  if (slot.winsW != null) return slot.winner === slot.teamA ? [slot.winsW, slot.winsL] : [slot.winsL, slot.winsW];
  const ids = slot.seriesIds && slot.seriesIds.length > 1 ? slot.seriesIds : null;
  if (ids) {
    // a final in sets: the sets
    let a = 0;
    let b = 0;
    for (const id of ids) {
      const f = fixtures.get(id);
      if (!f || !f.played) continue;
      const home = num(f.homeWins) > num(f.awayWins);
      if ((f.homeId === slot.teamA) === home) a++;
      else b++;
    }
    return [a, b];
  }
  const f = fixtures.get(slot.fixtureId);
  if (!f) return null;
  return f.homeId === slot.teamA ? [num(f.homeWins), num(f.awayWins)] : [num(f.awayWins), num(f.homeWins)];
}

/** where a match belongs: { stage: "A", group: "B" | null, pool: 12 | null } */
function placeOf(id) {
  const q = /^E\d+(Q\d+)P(\d+)-/.exec(id);
  if (q) return { stage: q[1], group: null, pool: Number(q[2]) };
  const m = /^E\d+([A-Z])([A-Z])?-/.exec(id);
  return m ? { stage: m[1], group: m[2] || null, pool: null } : { stage: "A", group: null, pool: null };
}

/** a table of the clubs in these matches, best first: { id, w, l, gw, gl } */
function tableOf(matches, seeds) {
  const by = new Map();
  const row = (id) => {
    if (!by.has(id)) by.set(id, { id, w: 0, l: 0, gw: 0, gl: 0 });
    return by.get(id);
  };
  for (const id of list(seeds)) if (id != null) row(id);
  for (const m of matches) {
    if (m.a == null || m.b == null) continue;
    const a = row(m.a);
    const b = row(m.b);
    if (m.winner == null) continue;
    (m.winner === m.a ? a : b).w++;
    (m.winner === m.a ? b : a).l++;
    if (!m.score) continue;
    a.gw += m.score[0];
    a.gl += m.score[1];
    b.gw += m.score[1];
    b.gl += m.score[0];
  }
  const order = new Map([...by.keys()].map((id, i) => [id, i]));
  return [...by.values()].sort((x, y) => y.w - x.w || x.l - y.l || y.gw - y.gl - (x.gw - x.gl) || order.get(x.id) - order.get(y.id));
}

const SIDE = { upper: 0, quarter: 1, semi: 1, lower: 2, third: 3, tiebreak: 3, final: 1 };

/** the rounds of a bracket as columns, with the lines between a match and the ones its clubs won before */
function treeOf(matches) {
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  const cols = rounds.map((r) => ({ round: r, list: matches.filter((m) => m.round === r).sort((a, b) => (SIDE[a.side] ?? 1) - (SIDE[b.side] ?? 1) || a.i - b.i) }));
  const won = new Map();
  cols.forEach((c, i) => {
    c.key = keyOf(c, i, cols.length);
    for (const m of c.list) m.from = [won.get(m.a), won.get(m.b)].filter(Boolean);
    for (const m of c.list) if (m.winner != null) won.set(m.winner, m.id);
  });
  return cols;
}
function keyOf(col, i, n) {
  const sides = new Set(col.list.map((m) => m.side));
  if (sides.has("final")) return "final";
  if (sides.size === 1 && sides.has("semi")) return "semi";
  if (sides.size === 1 && sides.has("quarter")) return "quarter";
  if (i === n - 1 && col.list.length === 1) return "final";
  return "round";
}

/** what a stage is called: "open" (the bracket a crowded event begins with), "swiss", "groups" or "playoffs"; null: as it looks */
function nameOf(kinds, key) {
  const t = kinds.get(key);
  if (!t) return null;
  if (t === "swiss") return "swiss";
  if (t === "rr" || t === "gsl") return "groups";
  const all = [...kinds.keys()];
  return all.length > 1 && (key === "P" || all.indexOf(key) === all.length - 1) ? "playoffs" : all.length > 1 && all[0] === key ? "open" : "tree";
}

/**
 * @param {any} ev the event @param {any[]} fixtures the season's series
 * @returns {{ key: string, kind: "groups"|"swiss"|"tree"|"pool", groups?: any[], table?: any[], rounds?: any[], cols?: any[], done: boolean, live: boolean }[]}
 */
function stages(ev, fixtures) {
  const fx = fixtures instanceof Map ? fixtures : new Map(list(fixtures).map((f) => [f && f.id, f]));
  const by = new Map();
  list(ev && ev.slots).forEach((s, i) => {
    if (!s || !s.id || s.bye) return;
    const at = placeOf(s.id);
    if (!by.has(at.stage)) by.set(at.stage, []);
    const f = fx.get(s.fixtureId);
    by.get(at.stage).push({ id: s.id, i, a: s.teamA == null ? null : s.teamA, b: s.teamB == null ? null : s.teamB, winner: s.winner == null ? null : s.winner, score: scoreOf(s, fx), bestOf: s.bestOf || null, round: num(s.round), side: s.stage, group: at.group, pool: at.pool, date: (f && f.date) || s.date || null, fixtureId: f ? f.id : null, sets: !!(s.seriesIds && s.seriesIds.length) });
  });
  // (a stage says itself what it is; seasons of beta.15 are read off their matches)
  const kinds = new Map(list(ev && ev.stages).filter((s) => s && s.t && s.key).map((s) => [s.key, s.t]));
  const order = (k) => (k[0] === "Q" ? num(k.slice(1)) - 100 : k.charCodeAt(0));
  const out = [];
  for (const [key, matches] of [...by].sort((a, b) => order(a[0]) - order(b[0]))) {
    const done = matches.every((m) => m.winner != null);
    const base = { key, done, live: !done && matches.some((m) => m.winner != null), name: nameOf(kinds, key) };
    if (key[0] === "Q") out.push({ ...base, kind: "pool", pool: matches[0].pool, cols: treeOf(matches) });
    else if (matches.some((m) => m.group) || kinds.get(key) === "rr") {
      const letters = [...new Set(matches.map((m) => m.group || ""))].sort();
      const seeds = (l) => (list(ev.groups).find((g) => String(g.prefix || "").endsWith(key + l) || String(g.prefix || "") === `E${ev.id}${key}${l}`) || {}).seeds;
      out.push({ ...base, kind: "groups", groups: letters.map((l) => ({ name: l, matches: matches.filter((m) => (m.group || "") === l), table: tableOf(matches.filter((m) => (m.group || "") === l), seeds(l)) })) });
    } else if (matches.every((m) => m.side === "group")) {
      const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
      out.push({ ...base, kind: "swiss", table: tableOf(matches), rounds: rounds.map((r) => ({ round: r, list: matches.filter((m) => m.round === r) })) });
    } else out.push({ ...base, kind: "tree", cols: treeOf(matches) });
  }
  return out;
}

const covers = (/** @type {string} */ pattern, /** @type {string} */ key) => (pattern[0] === "*" ? key.endsWith(pattern.slice(1)) : pattern.endsWith("*") ? key.startsWith(pattern.slice(0, -1)) : key === pattern);
/** where the clubs of an event go on to: [{ name, take, from? }] (the best `take`, or the places `from` to `take`) */
function leadsTo(ev, events) {
  const out = [];
  for (const x of list(events)) {
    if (!x || x.key === ev.key || x.qualificationSkipped) continue;
    const refs = list(x.entries).filter((r) => r && r.from === ev.key);
    if (refs.length) out.push({ id: x.id, name: x.name, take: Math.max(0, ...refs.map((r) => num(r.skip) + num(r.take))) || null, ...(refs.some((r) => !num(r.skip)) ? {} : { from: Math.min(...refs.map((r) => num(r.skip))) + 1 }) });
    // points count for what is decided next: the finals of its split and of the season, not for every Open after it
    else if (["major", "worlds"].includes(x.kind) && x.stage !== "done" && list(x.pointsFrom).some((r) => typeof r === "string" && covers(r, ev.key))) out.push({ id: x.id, name: x.name, take: null, points: true });
  }
  return out;
}

/**
 * What a recorded event is. The game knows four kinds only ("open", "major", "lcq", "worlds"), and league play or the
 * Rival Series are none of them. For an event of a normal career: its kind.
 *   league, rivals, promotion, qualifier, grid, lcq, kickoff, open (2024 on), regional, major, worlds, championship
 */
function typeOf(ev) {
  if (!ev || !ev.key) return (ev && ev.kind) || "";
  const [region, last = region] = String(ev.key).split("/");
  if (last === "kick-off") return "kickoff";
  if (ev.kind === "major") return "major";
  if (ev.kind === "worlds") return last === "championship" ? "championship" : "worlds";
  if (last === "promotion") return "promotion";
  if (last === "rivals") return "rivals";
  if (last === "league" || last === "final") return "league";
  if (/^grid/.test(last)) return "grid";
  if (last === "lcq") return "lcq";
  if (ev.kind === "lcq") return "qualifier";
  // (Season 1 had no league: two qualifiers with groups and playoffs were its regional events)
  if (/^qualifier/.test(last)) return "league";
  return /^open-\d/.test(last) ? "open" : "regional";
}
/**
 * The events around the season that nobody follows match by match: only yours are played out. So they count for
 * nobody's stats and records: three wins 9:0 in an open qualifier made anybody the top scorer.
 */
const isQualifier = (ev) => ["qualifier", "grid"].includes(typeOf(ev));
/** the open bracket a big event begins with, the same thing in one event: is its first stage one? */
const opensWide = (ev, field) => list(ev.stages).length > 1 && ev.stages[0].t === "de" && num(field) > 16;

module.exports = { stages, leadsTo, scoreOf, tableOf, placeOf, treeOf, typeOf, isQualifier, opensWide };
if (typeof ctx === "object" && ctx) ctx.historicalView = module.exports;
