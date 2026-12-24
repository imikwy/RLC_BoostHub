// @ts-check
"use strict";

/**
 * Editor: what can be changed and in which range (the game's own limits), without the game (test/editor.test.js).
 */

/** player fields: [min, max, step]; the rating's top is the game's (99 in a player career, 95 for a manager's players) */
const PLAYER = {
  rating: [40, 99, 1],
  potential: [40, 99, 1],
  age: [16, 40, 1],
  form: [-5, 5, 1],
  morale: [0, 100, 1],
  followers: [0, 50000000, 1],
  wage: [0, 10000000, 1],
  contractSeasons: [1, 6, 1],
  xp: [0, 999, 1],
};
/** what a player has done, this season ("season.goals") and before it ("career.goals") */
const STATS = ["games", "wins", "losses", "goals", "assists", "saves", "shots", "mvps"];
const STAT = /^(season|career)\.(\w+)$/;
const statOf = (/** @type {string} */ field) => {
  const m = STAT.exec(String(field || ""));
  return m && STATS.includes(m[2]) ? { box: m[1], key: m[2] } : null;
};
/** the user's own things in the career: the coach's trust (player), the board's warnings (manager) */
const CAREER = { trust: [0, 100, 1], strikes: [0, 2, 1] };
/** team fields */
const TEAM = {
  budget: [0, 1000000000, 1],
  wageBudget: [0, 100000000, 1],
  followers: [0, 50000000, 1],
};
/** the user's money in a player career */
const WALLET = [-1000000, 1000000000, 1];
/** chemistry with a team-mate: the range of a relation in ctx.career (-100 enemy .. 100 close friend) */
const CHEM = [-100, 100, 1];

const clamp = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) => Math.max(a, Math.min(b, v));

/**
 * The value a field gets: a number inside its range, whole numbers only; null when the field cannot be changed.
 * @param {"player"|"team"|"wallet"|"chem"|"career"} kind @param {string} field @param {any} value @param {{ manager?: boolean }} [o]
 */
function valueFor(kind, field, value, o) {
  // an empty field is no 0 (the rating would drop to the lowest there is)
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const range = kind === "wallet" ? WALLET : kind === "chem" ? (field === "chemistry" ? CHEM : null) : kind === "team" ? TEAM[field] : kind === "career" ? CAREER[field] : statOf(field) ? [0, 99999, 1] : PLAYER[field];
  if (!range) return null;
  let [min, max] = range;
  if (kind === "player" && (field === "rating" || field === "potential") && o && o.manager) max = 95;
  return clamp(Math.round(n), min, max);
}

/**
 * Put a value on a player the way the game keeps it: the rating also as ratingExact (the game's drift works on it),
 * the potential never below the rating.
 * @param {any} p @param {string} field @param {number} v
 */
function applyPlayer(p, field, v) {
  if (field === "rating") {
    p.rating = v;
    if (!p.isUser || typeof p.ratingExact === "number") p.ratingExact = v;
    if (typeof p.potential === "number" && p.potential < v) p.potential = v;
    if (p.isUser) p.strengthProgress = 0;
  } else if (field === "potential") p.potential = Math.max(v, Number(p.rating) || 0);
  else if (field === "xp") p.strengthProgress = v / 1000;
  else if (statOf(field)) {
    const s = /** @type {any} */ (statOf(field));
    if (!p[s.box] || typeof p[s.box] !== "object") p[s.box] = {};
    p[s.box][s.key] = v;
  }
  else p[field] = v;
  return p;
}

/** a line of numbers for the window: every one there, whole */
const statsOf = (/** @type {any} */ box) => Object.fromEntries(STATS.map((k) => [k, Math.round(Number(box && box[k]) || 0)]));

/** a name the way a search compares it: lower case, accents and signs away ("Šedou" -> "sedou") */
const fold = (/** @type {any} */ s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/**
 * Players whose name matches a search: names that start with it first, then the rest, the better rated first.
 * @param {any[]} players @param {string} q @param {number} [max]
 */
function search(players, q, max) {
  const want = fold(q);
  if (!want) return [];
  const hits = [];
  for (const p of players || []) {
    if (!p || p.retired) continue;
    const name = fold(p.name);
    const at = name.indexOf(want);
    if (at < 0) continue;
    hits.push({ p, starts: at === 0 ? 0 : 1 });
  }
  hits.sort((a, b) => a.starts - b.starts || (Number(b.p.rating) || 0) - (Number(a.p.rating) || 0) || String(a.p.name).localeCompare(String(b.p.name)));
  return hits.slice(0, max || 40).map((x) => x.p);
}

// ------------------------------------------------------------------ chemistry with the team-mates

const num = (/** @type {any} */ v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;

/** chemistry from the two directed relations: the formula wellbeing, squad cards, ranked and bot-tuning use */
const chemistry = (/** @type {any} */ userToMate, /** @type {any} */ mateToUser) => r1((num(userToMate) + num(mateToUser)) / 2);

/**
 * The two relations for a new chemistry: both sides move by the same amount, so what each one thinks of the other
 * keeps its gap; only where a side hits -100 or 100 the other one takes the rest. The result's average is the
 * target exactly. Returns [userToMate, mateToUser].
 * @param {any} userToMate @param {any} mateToUser @param {number} target -100..100
 * @returns {[number, number]}
 */
function chemSplit(userToMate, mateToUser, target) {
  const want = clamp(num(target), -100, 100);
  const a = clamp(num(userToMate), -100, 100);
  const b = clamp(num(mateToUser), -100, 100);
  const d = want - (a + b) / 2;
  let na = r1(clamp(a + d, -100, 100));
  const nb = r1(clamp(2 * want - na, -100, 100));
  // the mate's side hit a limit: the user's side takes the rest (the average stays the target)
  if (r1(na + nb) !== r1(2 * want)) na = r1(clamp(2 * want - nb, -100, 100));
  return [na, nb];
}

/**
 * The user's team-mates in a player career: the players of his club (not him, not retired); none without a club
 * or in a manager career (there is no player of his own).
 * @param {any} state
 */
function matesOf(state) {
  if (!state || !Array.isArray(state.players) || state.userPlayerId == null) return [];
  const user = state.players.find((p) => p && p.id === state.userPlayerId);
  if (!user || user.teamId == null || user.teamId < 0) return [];
  return state.players.filter((p) => p && p.id !== user.id && !p.retired && p.teamId === user.teamId);
}

module.exports = { PLAYER, TEAM, CAREER, STATS, WALLET, CHEM, valueFor, applyPlayer, statsOf, search, fold, chemistry, chemSplit, matesOf };
