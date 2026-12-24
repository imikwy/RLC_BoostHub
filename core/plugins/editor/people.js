// @ts-check
"use strict";

/**
 * Editor: what a player is besides his numbers (name, nation, part in the squad, out injured), new players, players
 * taken out of the career, and whole regions made stronger or weaker. In place, the way the game keeps it; the game's
 * own parts come in through `g` (main.js), so test/editor-people can run it without the game.
 */

const M = require("../world-plus/lib/mine");
const C = require("./clubs");

const bad = (/** @type {string} */ error, /** @type {string} */ de, /** @type {string} */ en, /** @type {any} */ vars) => ({ ok: false, error, message: { de, en }, vars: vars || null });
const num = (/** @type {any} */ v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const clamp = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) => Math.max(a, Math.min(b, v));
const playerOf = (/** @type {any} */ state, /** @type {any} */ id) => (state.players || []).find((/** @type {any} */ p) => p && p.id === Number(id)) || null;
const teamOf = (/** @type {any} */ state, /** @type {any} */ id) => (state.teams || []).find((/** @type {any} */ t) => t && t.id === Number(id)) || null;
const NOBODY = () => bad("player", "Diesen Spieler gibt es nicht.", "There is no such player.");
const isManager = (/** @type {any} */ state) => state.mode !== "player";
const top = (/** @type {any} */ state) => (isManager(state) ? 95 : 99);

const addDays = (/** @type {string} */ iso, /** @type {number} */ n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const daysTo = (/** @type {string} */ from, /** @type {string} */ to) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 864e5));

/** the nations players of this career have, by name */
const nations = (/** @type {any} */ state) => [...new Set((state.players || []).map((/** @type {any} */ p) => p && p.nation).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));

/** a name nobody else has: { name } or a problem */
function freeName(/** @type {any} */ state, /** @type {any} */ value, /** @type {any} */ id) {
  const name = M.clean(value, M.LIMIT.name);
  if (!name) return bad("name", "Der Spieler braucht einen Namen.", "The player needs a name.");
  const same = (/** @type {any} */ x) => String(x || "").toLowerCase() === name.toLowerCase();
  if ((state.players || []).some((/** @type {any} */ p) => p && p.id !== id && same(p.name)) || (state.teams || []).some((/** @type {any} */ t) => t && same(t.name))) return bad("name-taken", "«{name}» gibt es in dieser Karriere schon.", "\"{name}\" is already in this career.", { name });
  return { ok: true, name };
}

/** how many days a player is still out (0: fit) */
const outFor = (/** @type {any} */ state, /** @type {any} */ p) => (p.absence && p.absence.until ? daysTo(state.currentDate, p.absence.until) : 0);

/**
 * One thing about a player: { id, what: "name" | "nation" | "role" | "out", value }.
 * role: "starter" (he expects to play) or "sub"; out: days he is injured, 0 = fit again.
 */
function change(/** @type {any} */ state, /** @type {any} */ q, /** @type {any} */ g) {
  const p = playerOf(state, q && q.id);
  if (!p || p.retired) return NOBODY();
  if (q.what === "name") {
    const r = freeName(state, q.value, p.id);
    if (!r.ok) return r;
    p.name = r.name;
  } else if (q.what === "nation") {
    if (!nations(state).includes(q.value)) return bad("nation", "Dieses Land kennt die Karriere nicht.", "This career does not know that country.");
    p.nation = q.value;
  } else if (q.what === "role") {
    if (p.isUser) return bad("own", "Deine Rolle verteilt der Coach.", "Your coach decides your role.");
    if (q.value === "sub") {
      p.squadRole = "sub";
      p.benchedRun = 0;
    } else delete p.squadRole;
  } else if (q.what === "out") {
    const days = clamp(Math.round(num(q.value)), 0, 180);
    if (!days) p.absence = null;
    else p.absence = { reason: "wrist tendonitis", cat: "injury", since: state.currentDate, until: addDays(state.currentDate, days), days };
    const t = p.teamId >= 0 ? teamOf(state, p.teamId) : null;
    // he cannot start while he is out: the next best does (a manager's own line-up only loses him)
    if (days && t && (t.lineup || []).includes(p.id) && g.lineup) t.lineup = g.lineup(state, t);
  } else return bad("field", "Das geht nicht.", "That does not work.");
  return { ok: true, player: p };
}

/** a new player: { name, rating, potential, age, nation, teamId (-1: free agent) } */
function create(/** @type {any} */ state, /** @type {any} */ q, /** @type {any} */ g) {
  if (!g.make) return bad("game", "Diese Spielversion kann das nicht.", "This game version cannot do that.");
  const r = freeName(state, q && q.name, null);
  if (!r.ok) return r;
  const to = q.teamId == null || Number(q.teamId) === -1 ? null : teamOf(state, q.teamId);
  if (to ? !C.isOpen(to) : q.teamId != null && Number(q.teamId) !== -1) return bad("team", "Diesen Club gibt es nicht.", "There is no such club.");
  if (to && C.squadOf(state, to).length >= (g.max || C.MAX_SQUAD)) return bad("full", "{team} hat schon {n} Spieler.", "{team} already has {n} players.", { team: to.name, n: g.max || C.MAX_SQUAD });
  const id = (state.players || []).reduce((/** @type {number} */ m, /** @type {any} */ x) => Math.max(m, num(x && x.id)), 0) + 1;
  const rating = clamp(Math.round(num(q.rating) || 70), 40, top(state));
  const age = clamp(Math.round(num(q.age) || 18), 16, 40);
  const region = (to && to.region) || state.userRegion || "eu";
  const p = g.make(state, { id, name: r.name, teamId: -1, age, rating, region });
  Object.assign(p, { name: r.name, teamId: -1, rating, ratingExact: rating, age, potential: clamp(Math.round(num(q.potential)) || num(p.potential), rating, 99), home: region });
  if (nations(state).includes(q.nation)) p.nation = q.nation;
  if (g.wageFor) p.wage = num(g.wageFor(p, state)) || p.wage;
  state.players.push(p);
  if (to) C.transfer(state, { playerId: id, to: to.id }, g);
  return { ok: true, player: p, to };
}

/** a player leaves the career: he stays in old results, plays for nobody and can be brought back */
function remove(/** @type {any} */ state, /** @type {any} */ id, /** @type {any} */ g) {
  const p = playerOf(state, id);
  if (!p || p.retired) return NOBODY();
  if (p.isUser) return bad("own", "Deinen eigenen Spieler kannst du nicht entfernen.", "You cannot remove your own player.");
  if (p.rlcCoop != null) return bad("coop", "Das ist der Spieler eines Freundes.", "This is a friend's player.");
  let signed = [];
  if (p.teamId >= 0) {
    const r = C.transfer(state, { playerId: p.id, to: -1 }, g);
    if (!r.ok) return r;
    signed = r.signed;
  }
  p.retired = true;
  p.rlcRemoved = { on: state.currentDate };
  return { ok: true, player: p, signed };
}
/** ... and back, as a free agent */
function back(/** @type {any} */ state, /** @type {any} */ id) {
  const p = playerOf(state, id);
  if (!p || !p.rlcRemoved) return NOBODY();
  p.retired = false;
  p.teamId = -1;
  delete p.rlcRemoved;
  return { ok: true, player: p };
}
const removed = (/** @type {any} */ state) => (state.players || []).filter((/** @type {any} */ p) => p && p.rlcRemoved).map((/** @type {any} */ p) => ({ id: p.id, name: p.name, rating: num(p.rating), on: p.rlcRemoved.on || null }));

// ------------------------------------------------------------------ regions

const SHIFT = [-30, 30];
/**
 * data.regions: { shift: { [region]: n }, by: { [playerId]: [rating, potential, region] }, seen: the newest player id }.
 * `by` is what the region gave each player, so the way back is exact also where 40 or 99 cut it off and after he has
 * developed since, and still his old region's when he plays in another one by now. by[id] === 0: his rating was set by hand, the region leaves him alone until it is at 0 again.
 */
function regionsOf(/** @type {any} */ data) {
  const r = data.regions || (data.regions = {});
  if (!r.shift) r.shift = {};
  if (!r.by) r.by = {};
  if (r.seen == null) r.seen = -1;
  return r;
}
const maxId = (/** @type {any} */ state) => (state.players || []).reduce((/** @type {number} */ m, /** @type {any} */ p) => Math.max(m, num(p && p.id)), -1);

/** the region a player belongs to: his club's, a free agent's home */
function regionOf(/** @type {any} */ p, /** @type {Map<number, any>} */ clubs) {
  if (p.teamId >= 0) return (clubs.get(p.teamId) || {}).region || null;
  return p.home || null;
}
const clubsOf = (/** @type {any} */ state) => new Map((state.teams || []).filter(C.isOpen).map((/** @type {any} */ t) => [t.id, t]));

function put(/** @type {any} */ p, /** @type {any} */ by, /** @type {number} */ n, /** @type {number} */ high, /** @type {string} */ region) {
  const [r0, p0] = by[p.id] || [0, 0];
  const exact = typeof p.ratingExact === "number" ? p.ratingExact : num(p.rating);
  const base = exact - r0;
  const now = clamp(base + n, 40, high);
  const pot = num(p.potential) - p0;
  p.ratingExact = now;
  p.rating = Math.round(now);
  p.potential = clamp(Math.round(pot + n), p.rating, 99);
  if (n) by[p.id] = [now - base, p.potential - pot, region];
  else delete by[p.id];
}

/** every player of a region n points stronger or weaker than he is by himself (0: as he is); never the user's own */
function shiftRegion(/** @type {any} */ state, /** @type {any} */ data, /** @type {string} */ region, /** @type {number} */ n) {
  if (!(state.regions || []).some((/** @type {any} */ r) => r && r.id === region)) return bad("region", "Diese Region gibt es nicht.", "There is no such region.");
  const r = regionsOf(data);
  const want = clamp(Math.round(num(n)), SHIFT[0], SHIFT[1]);
  const clubs = clubsOf(state);
  let count = 0;
  for (const p of state.players || []) {
    if (!p || p.isUser || p.retired || p.rlcCoop != null) continue;
    // who was made weaker with his region stays with it when he moves away: back at 0 he is himself again
    if (((r.by[p.id] || [])[2] || regionOf(p, clubs)) !== region) continue;
    if (r.by[p.id] === 0) {
      if (!want) delete r.by[p.id];
      continue;
    }
    put(p, r.by, want, top(state), region);
    count++;
  }
  if (want) r.shift[region] = want;
  else delete r.shift[region];
  r.seen = maxId(state);
  return { ok: true, region, shift: want, count };
}

/** the rating of this player was set by hand: his region does not move him any more */
function byHand(/** @type {any} */ data, /** @type {any} */ p) {
  if (data.regions && data.regions.by && data.regions.by[p.id]) data.regions.by[p.id] = 0;
}

/** new players of a region (talents, free agents the game makes) are as strong as the region is set; returns how many */
function newcomers(/** @type {any} */ state, /** @type {any} */ data) {
  const r = data.regions;
  if (!r || !r.shift || !Object.keys(r.shift).length) return 0;
  const clubs = clubsOf(state);
  let count = 0;
  for (const p of state.players || []) {
    if (!p || p.id <= r.seen || p.isUser || p.retired || p.rlcCoop != null || r.by[p.id] !== undefined) continue;
    const region = regionOf(p, clubs) || "";
    if (!r.shift[region]) continue;
    put(p, r.by, r.shift[region], top(state), region);
    count++;
  }
  r.seen = maxId(state);
  return count;
}

/** each region: clubs, the average of its players and of its three best clubs, and what is set */
function regionList(/** @type {any} */ state, /** @type {any} */ data) {
  const clubs = clubsOf(state);
  const shift = (data.regions && data.regions.shift) || {};
  /** @type {Map<number, number[]>} */
  const by = new Map();
  for (const p of state.players || []) if (p && !p.retired && clubs.has(p.teamId)) by.set(p.teamId, [...(by.get(p.teamId) || []), num(p.rating)]);
  const mean = (/** @type {number[]} */ l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
  return (state.regions || [])
    .filter((/** @type {any} */ r) => r && r.id)
    .map((/** @type {any} */ r) => {
      const own = [...clubs.values()].filter((t) => t.region === r.id);
      const strength = own.map((t) => mean((by.get(t.id) || []).sort((a, b) => b - a).slice(0, 3))).sort((a, b) => b - a);
      return { id: r.id, name: r.name || r.id, short: r.short || String(r.id).toUpperCase(), clubs: own.length, avg: Math.round(mean(own.flatMap((t) => by.get(t.id) || []))), best: Math.round(mean(strength.slice(0, 3))), shift: num(shift[r.id]) };
    });
}

module.exports = { SHIFT, nations, outFor, change, create, remove, back, removed, shiftRegion, byHand, newcomers, regionList };
