"use strict";

/**
 * Ranked: the living ranked world, without any game access (tested in test/ranked.test.js).
 *
 * Who is in it:
 *  - every pro of the career (the game's players): an MMR in all three modes, seeded from his rating with noise,
 *    and a ranked-activity trait per mode from a hash of his id (some grind, some hardly queue, none skip a mode).
 *    His 1v1 strength next to his rating comes from real data only (soloFromCareer, a pasted 1v1 leaderboard);
 *  - a generated pool of unknown players ("randoms"): gamer tag, region, birthday, the age of their prime, a
 *    ceiling (their skill at their best), consistency, activity and the modes they play. Most of them are
 *    sampled from the very top of the population curve, so the top of every ladder is full of unknown names
 *    next to the best pros; the rest are spread over Champion to SSL.
 *
 * What is stored (compact, in the career save):
 *   pros: { [playerId]: [mmr, u, peak, prev, games] x 3 modes }          mmr -1 = unranked in that mode
 *   rnd:  [[id, tag, region, born, prime, ceiling, soloOff, cons, act, modes, ...the 15 numbers above]]
 *   u is the uncertainty in hundredths, prev the MMR at the last weekly snapshot (the trend), games this season.
 *
 * Every day: per mode a capped number of games between players close to each other on the ladder. Who wins
 * comes from their true skill today (a pro's rating, form and condition; a random's age curve) plus luck by
 * consistency; the MMR moves zero-sum, so the ladder tracks skill without drifting. Randoms rise to their
 * prime and fall after it; old ones quit and new teenagers appear.
 */

const R = require("./rating");
const RP = require("./real");

const REGIONS = ["eu", "na", "sam", "mena", "oce", "apac", "ssa"];
const REGION_SHARE = { eu: 0.3, na: 0.24, sam: 0.12, mena: 0.1, oce: 0.06, apac: 0.12, ssa: 0.06 };
const SIZES = { small: 500, normal: 1000, large: 2000 };
const GAMES_PER_DAY = { small: 240, normal: 450, large: 850 };
const MODE_W = 5; // numbers per mode in a row
const RND_HEAD = 10; // fixed fields of a random's row
const STORE_VERSION = 1;
const DAY_MS = 86400000;
const HALL_SEASONS = 5;
const HALL_TOP = 100;
/** how many of the best of a ladder the world holds completely (below that the population curve goes on) */
const denseOf = (world) => Math.max(100, Math.min(400, Math.round((SIZES[world && world.size] || SIZES.normal) * 0.3)));

// ------------------------------------------------------------------ randomness

function hash(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** a seeded random source (mulberry32) */
function rng(key) {
  let a = hash(key) || 1;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** a value from a hash, 0..1 */
const h01 = (key) => (hash(key) % 1000003) / 1000003;
function gauss(rand) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
/**
 * The form of one player for one match ("Tagesform"), in career rating points, rolled once per match and the
 * same for all of it: mostly a little up or down, now and then a bad day, now and then a day he plays for
 * three. The head and the legs count (mind / fatigue from the shared condition). `spread` widens or narrows it
 * (an unknown player's consistency). Always uses the same number of draws, so a seeded source stays in step.
 */
const FORM = { sd: 2.2, badP: 0.07, bad: -5, goodP: 0.05, good: 4.5, max: 9 };
function matchForm(rand, o = {}) {
  const base = gauss(rand);
  const extra = gauss(rand);
  const x = rand();
  const spread = Number.isFinite(o.spread) ? o.spread : 1;
  let f = base * FORM.sd * spread;
  if (x < FORM.badP) f += FORM.bad + extra * 1.2;
  else if (x > 1 - FORM.goodP) f += FORM.good + extra;
  if (Number.isFinite(o.mind)) f += (o.mind - 70) * 0.05;
  if (Number.isFinite(o.fatigue)) f -= Math.max(0, o.fatigue - 60) * 0.06;
  return Math.round(R.clamp(f, -FORM.max, FORM.max) * 10) / 10;
}
const pick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];

// ------------------------------------------------------------------ dates

const dayNo = (iso) => Math.floor(Date.parse(String(iso || "1970-01-01") + "T12:00:00Z") / DAY_MS);
const isoOf = (n) => new Date(n * DAY_MS + 43200000).toISOString().slice(0, 10);
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const addDays = (iso, n) => isoOf(dayNo(iso) + n);
const daysBetween = (a, b) => dayNo(b) - dayNo(a);

// ------------------------------------------------------------------ gamer tags

const SYL = ["ka", "zo", "ri", "vex", "lu", "mi", "dra", "no", "sy", "kai", "ze", "ta", "ro", "fy", "jin", "ak", "el", "ox", "qu", "ny", "va", "sk", "ly", "ty", "ar", "go", "ix", "pe", "ru", "sha", "mo", "zy", "ha", "be", "lo", "fi", "dex", "nu", "ra", "vo"];
const WORDS = ["Flick", "Ghost", "Nova", "Pixel", "Turbo", "Drift", "Frost", "Echo", "Rapid", "Volt", "Blaze", "Orbit", "Zenith", "Comet", "Rogue", "Aero", "Static", "Vortex", "Spark", "Lunar", "Kinetic", "Rift", "Halo", "Neon", "Storm", "Shadow", "Apex", "Mirage", "Cipher", "Pulse", "Saber", "Fable", "Glide", "Hyper", "Jolt", "Karma", "Lynx", "Mako", "Nimbus", "Onyx"];
const ENDS = ["", "", "", "", "rl", "x", "z", "o", "y", "ix", "on", "er", "_", "TV", "YT", "GG", "ss"];

/** the syllables are thrown together: what they must never spell ("drape", "grape" and "HyperApex" are fine) */
const RUDE = /(?<![dg])r[a4]pe(?!x)|raping|n[i1]g(?!h)|f[a4]g|kys|p[e3]d[o0]|cum|nazi|anus|cunt|slut|whore|hitl|kike|coon|chink|t[a4]rd|porn|dick|cock|penis|\bsex/i;
const rude = (/** @type {any} */ name) => RUDE.test(String(name || ""));

/** worlds from before the check: players with such a name get another one (never a real player of the user's list) */
function cleanTags(world) {
  const bad = world.rnd.filter((/** @type {any} */ row) => rude(row[1]) && !(world.real && world.real[row[0]] != null));
  if (!bad.length) return 0;
  const taken = new Set(world.rnd.map((/** @type {any} */ row) => String(row[1]).toLowerCase()));
  for (const row of bad) row[1] = tagFor(rng(`${world.seed}:name:${row[0]}`), taken);
  return bad.length;
}

/** a new gamer tag (not one of `taken`) */
function tagFor(rand, taken) {
  for (let tries = 0; tries < 40; tries++) {
    const style = rand();
    let t;
    if (style < 0.35) t = pick(rand, SYL) + pick(rand, SYL) + (rand() < 0.5 ? pick(rand, SYL) : "");
    else if (style < 0.6) t = pick(rand, WORDS) + pick(rand, ENDS);
    else if (style < 0.75) t = pick(rand, WORDS) + pick(rand, WORDS);
    else if (style < 0.88) t = pick(rand, SYL) + pick(rand, SYL) + String(Math.floor(rand() * 99) + 1);
    else t = pick(rand, WORDS).toLowerCase() + (rand() < 0.5 ? "." : "") + pick(rand, SYL);
    const c = rand();
    if (c < 0.3) t = t.toLowerCase();
    else if (c < 0.36) t = t.toUpperCase();
    else t = t.charAt(0).toUpperCase() + t.slice(1);
    t = t.slice(0, 14);
    if (t.length >= 3 && !rude(t) && !(taken && taken.has(t.toLowerCase()))) {
      if (taken) taken.add(t.toLowerCase());
      return t;
    }
  }
  const t = "Player" + Math.floor(rand() * 99999);
  if (taken) taken.add(t.toLowerCase());
  return t;
}

// ------------------------------------------------------------------ traits

/**
 * How much a pro plays a mode, 0.05..1 (deterministic per career and player). Every pro plays all three modes,
 * like the real pros: the bottom of the roll (where a pro once had no rank in the mode at all) hardly queues.
 */
function proActivity(seed, pid, mode) {
  const x = h01(`${seed}:act:${pid}:${mode}`);
  const low = mode === 1 ? 0.25 : mode === 3 ? 0.12 : 0.1;
  if (x < low) return Math.round((0.05 + 0.15 * (x / low)) * 100) / 100;
  return Math.round((0.05 + 0.95 * Math.pow((x - low) / (1 - low), 0.8)) * 100) / 100;
}

/**
 * A pro's strength in one mode next to his rating, in skill points. 2v2 and 3v3: none (his rating is what the
 * game knows of him in a team). 1v1: what real data says (nothing made up): a pasted real 1v1 leaderboard
 * first (world.soloList), else the career's own 1v1 record (world.solo, from soloFromCareer), else 0.
 */
const SOLO_MAX = 120; // the most the career's record moves a pro's 1v1 strength
const SOLO_LIST_MAX = 600; // a real 1v1 leaderboard may move him further: it is his real 1v1 MMR
function proModeOffset(world, pid, mode) {
  // an MMR set by hand (the editor) says how strong he is in that mode: it counts before everything else
  const hand = world && world.hand && world.hand[pid];
  if (hand && Number.isFinite(hand[Number(mode) - 1])) return hand[Number(mode) - 1];
  if (Number(mode) !== 1 || !world) return 0;
  const list = world.soloList && world.soloList[pid];
  if (Number.isFinite(list)) return list;
  const own = world.solo && world.solo[pid];
  return Number.isFinite(own) ? own : 0;
}

/**
 * The 1v1 strength the career's real data gives its players: { [playerId]: skill points }. Only what the game
 * keeps counts:
 *  - real 1v1 World Champion titles (the game's real-titles: { k: "solo_champion", id: "RLCS_2026_1v1_World_Champion" });
 *  - the career's own 1v1 titles (player.duels.titles, mode 1: World Championship or regional open);
 *  - the career's 1v1 series (fixtures with a duelId and mode 1, this season and the finished ones): games won
 *    against what the ratings expected, shrunk towards nothing while there are few.
 * A player with none of it is not in the map (his 1v1 strength is his rating).
 */
const SOLO_TITLE = { real: 45, worlds: 30, open: 10 };
const SOLO_SHRINK = 12; // games of "nothing special" every record starts with
function soloFromCareer(state) {
  const out = {};
  if (!state || !Array.isArray(state.players)) return out;
  const players = new Map();
  for (const p of state.players) if (p && p.id != null) players.set(Number(p.id), p);
  const userId = state.userPlayerId == null ? null : Number(state.userPlayerId);
  const pts = new Map();
  const add = (pid, v) => pts.set(pid, (pts.get(pid) || 0) + v);
  // titles
  for (const p of players.values()) {
    if (Number(p.id) === userId || p.isUser) continue;
    let real = 0;
    for (const t of Array.isArray(p.titles) ? p.titles : []) if (t && t.k === "solo_champion" && /_1v1_/i.test(String(t.id || ""))) real++;
    let worlds = 0;
    let open = 0;
    const wins = p.duels && Array.isArray(p.duels.titles) ? p.duels.titles : [];
    for (const w of wins) {
      if (!w || Number(w.mode) !== 1) continue;
      if (w.kind === "finals") worlds++;
      else if (w.kind === "open") open++;
    }
    const v = Math.min(real, 2) * SOLO_TITLE.real + Math.min(worlds, 3) * SOLO_TITLE.worlds + Math.min(open, 4) * SOLO_TITLE.open;
    if (v) add(Number(p.id), v);
  }
  // 1v1 series: the sides of this season and the finished ones, their fixtures
  const seasons = [{ sides: state.duels && Array.isArray(state.duels.sides) ? state.duels.sides : [], fixtures: state.fixtures, players: null }];
  for (const h of Array.isArray(state.seasonHistory) ? state.seasonHistory : []) {
    if (!h || typeof h !== "object") continue;
    seasons.push({ sides: (Array.isArray(h.teams) ? h.teams : []).filter((t) => t && t.duelSide), fixtures: h.fixtures, players: h.players });
  }
  const rec = new Map(); // pid -> { n, over }
  for (const s of seasons) {
    const side = new Map();
    for (const t of s.sides) if (t && t.id != null && Array.isArray(t.playerIds) && t.playerIds.length === 1) side.set(t.id, Number(t.playerIds[0]));
    if (!side.size) continue;
    const then = new Map();
    for (const p of Array.isArray(s.players) ? s.players : []) if (p && p.id != null && Number.isFinite(Number(p.rating))) then.set(Number(p.id), Number(p.rating));
    const ratingOf = (pid) => (then.has(pid) ? then.get(pid) : players.has(pid) && Number.isFinite(Number(players.get(pid).rating)) ? Number(players.get(pid).rating) : null);
    for (const f of Array.isArray(s.fixtures) ? s.fixtures : []) {
      if (!f || f.duelId == null || Number(f.mode) !== 1 || !f.played) continue;
      const a = side.get(f.homeId);
      const b = side.get(f.awayId);
      if (a == null || b == null) continue;
      const ra = ratingOf(a);
      const rb = ratingOf(b);
      if (ra == null || rb == null) continue;
      const wa = Math.max(0, Number(f.homeWins) || 0);
      const wb = Math.max(0, Number(f.awayWins) || 0);
      if (!wa && !wb) continue;
      const e = R.expected(R.skillOfRating(ra, 1), R.skillOfRating(rb, 1), 1);
      for (const [pid, won, lost, exp] of [[a, wa, wb, e], [b, wb, wa, 1 - e]]) {
        const r = rec.get(pid) || { n: 0, over: 0 };
        r.n += won + lost;
        r.over += won - (won + lost) * exp;
        rec.set(pid, r);
      }
    }
  }
  for (const [pid, r] of rec) {
    if (pid === userId) continue;
    const p = R.clamp(0.5 + r.over / (r.n + SOLO_SHRINK), 0.05, 0.95);
    add(pid, 320 * Math.log10(p / (1 - p)));
  }
  for (const [pid, v] of pts) {
    const o = Math.round(R.clamp(v, -SOLO_MAX, SOLO_MAX));
    if (o) out[pid] = o;
  }
  return out;
}

/**
 * A pro's MMR in one mode, set by hand (the editor). The row gets it, and the gap to what his rating says is kept in
 * world.hand ({ [playerId]: [1v1, 2v2, 3v3] }, skill points, null where nothing was set): the days that follow play
 * him at that strength instead of pulling him back to his rating. His rating growing still moves him.
 * pro = { id, rating }. Returns the mode as modeOf gives it, or null (not in the world, no such mode).
 */
function setProMmr(world, pro, mode, mmr) {
  const m = Number(mode);
  const row = world && world.pros && pro ? world.pros[pro.id] : null;
  if (!row || !R.MODES.includes(m) || !Number.isFinite(Number(mmr))) return null;
  const v = Math.round(R.clamp(Number(mmr), R.RULES.minMmr, R.RULES.maxMmr));
  const was = modeOf(row, 0, m);
  setMode(row, 0, m, { mmr: v, u: 0.12, peak: v, prev: v, games: was ? was.games : 0 });
  if (!world.hand || typeof world.hand !== "object") world.hand = {};
  const hand = Array.isArray(world.hand[pro.id]) ? world.hand[pro.id] : [null, null, null];
  hand[m - 1] = Math.round(fromWorld(world, m, v) - R.skillOfRating(Number(pro.rating) || 60, m));
  world.hand[pro.id] = hand;
  return modeOf(row, 0, m);
}

/** the career's 1v1 strengths into the world (soloFromCareer). Returns how many pros' strength changed. */
function setSolo(world, map) {
  const next = {};
  for (const [id, v] of Object.entries(map || {})) {
    const o = Math.round(R.clamp(Number(v), -SOLO_MAX, SOLO_MAX));
    if (Number.isFinite(o) && o) next[id] = o;
  }
  const was = world.solo || {};
  let changed = 0;
  for (const id of new Set([...Object.keys(was), ...Object.keys(next)])) if ((was[id] || 0) !== (next[id] || 0)) changed++;
  world.solo = next;
  return changed;
}

/** the skill of a random at an age (team scale): rising to the prime, falling after it */
function randomSkill(ceiling, age, prime) {
  // a plateau of about three years around the prime
  const before = Math.max(0, prime - 1 - age);
  const after = Math.max(0, age - prime - 2);
  return ceiling - 55 * Math.pow(before, 1.25) - 40 * Math.pow(after, 1.35);
}
const soloOf = (teamSkill) => 1150 + (teamSkill - 1450) * (12 / 18);

/** compact skill/MMR -> this world's MMR, and back (rating.stretch: the top like the real game, 2v2 and 3v3) */
const toWorld = (world, mode, v) => R.stretch(v, mode, world && world.top);
const fromWorld = (world, mode, v) => R.unstretch(v, mode, world && world.top);

/**
 * Switch the world's top ("real": stretched above SSL like the real game, "compact": as it grew before). Every
 * MMR of the team modes is moved to the same rank on the new scale (peak and last week's value too). Returns
 * a function that moves any other MMR of a mode the same way (the user's), or null when nothing changed.
 */
function setTop(world, top) {
  const want = top === "real" ? "real" : "compact";
  if (!world || world.top === want) return null;
  const from = world.top;
  const move = (mode, v) => (v == null || v < 0 ? v : R.stretch(R.unstretch(v, mode, from), mode, want));
  const each = (row, off) => {
    for (const mode of R.MODES) {
      const b = off + base(mode);
      if (row[b] == null || row[b] < 0) continue;
      row[b] = move(mode, row[b]);
      row[b + 2] = Math.max(row[b], move(mode, row[b + 2]));
      row[b + 3] = move(mode, row[b + 3]);
    }
  };
  for (const row of Object.values(world.pros)) each(row, 0);
  for (const row of world.rnd) each(row, RND_HEAD);
  world.top = want;
  return move;
}

// ------------------------------------------------------------------ rows

const base = (mode) => (Number(mode) - 1) * MODE_W;
function modeOf(row, off, mode) {
  const b = off + base(mode);
  const mmr = row[b];
  if (mmr == null || mmr < 0) return null;
  return { mmr, u: row[b + 1] / 100, peak: row[b + 2], prev: row[b + 3], games: row[b + 4] };
}
function setMode(row, off, mode, m) {
  const b = off + base(mode);
  if (!m) {
    row[b] = -1;
    row[b + 1] = 0;
    row[b + 2] = 0;
    row[b + 3] = 0;
    row[b + 4] = 0;
    return;
  }
  const mmr = Math.round(R.clamp(m.mmr, R.RULES.minMmr, R.RULES.maxMmr));
  row[b] = mmr;
  row[b + 1] = Math.round(R.clamp(m.u, 0, 1) * 100);
  row[b + 2] = Math.max(mmr, Math.round(m.peak == null ? mmr : m.peak));
  row[b + 3] = Math.round(m.prev == null ? mmr : m.prev);
  row[b + 4] = Math.max(0, Math.round(m.games || 0));
}

// ------------------------------------------------------------------ packing (what goes into the save)

/**
 * The save keeps the world as short strings (base 36, fixed width): a pro is 30 characters (10 per mode), a
 * random his tag plus 51. In memory the rows are plain number arrays (unpack once, pack after a change).
 */
const enc = (n, w) => {
  const max = Math.pow(36, w) - 1;
  return Math.round(R.clamp(Number(n) || 0, 0, max)).toString(36).padStart(w, "0");
};
const dec = (s) => parseInt(s, 36) || 0;
const OFF2 = 648; // signed values in two characters: -648 .. 647
const UNRANKED = "~~~~~~~~~~";

function packModes(row, off) {
  let s = "";
  for (const mode of R.MODES) {
    const b = off + base(mode);
    const mmr = row[b];
    if (mmr == null || mmr < 0) {
      s += UNRANKED;
      continue;
    }
    s += enc(mmr, 3) + enc(Math.round((R.clamp(row[b + 1], 0, 100) / 100) * 35), 1) + enc(Math.max(0, row[b + 2] - mmr), 2) + enc(R.clamp(row[b + 3] - mmr, -OFF2, OFF2 - 1) + OFF2, 2) + enc(row[b + 4], 2);
  }
  return s;
}
function unpackModes(s, out) {
  for (let k = 0; k < 3; k++) {
    const part = s.slice(k * 10, k * 10 + 10);
    if (part.length < 10 || part[0] === "~") {
      out.push(-1, 0, 0, 0, 0);
      continue;
    }
    const mmr = dec(part.slice(0, 3));
    out.push(mmr, Math.round((dec(part[3]) / 35) * 100), mmr + dec(part.slice(4, 6)), mmr + dec(part.slice(6, 8)) - OFF2, dec(part.slice(8, 10)));
  }
  return out;
}

/** the world as it goes into the save */
function pack(world) {
  const P = {};
  for (const [id, row] of Object.entries(world.pros)) P[id] = packModes(row, 0);
  const Rn = world.rnd.map(
    (r) =>
      `${r[1]}|` +
      enc(r[0] - 1000000, 4) +
      enc(r[2], 1) +
      enc(r[3], 4) +
      enc(Math.round(r[4] - 180), 2) +
      enc(r[5], 3) +
      enc(r[6] + OFF2, 2) +
      enc(r[7], 2) +
      enc(r[8], 2) +
      enc(r[9], 1) +
      packModes(r, RND_HEAD)
  );
  return { v: world.v, seed: world.seed, size: world.size, top: world.top === "real" ? "real" : "compact", real: world.real || {}, realSig: world.realSig || "", solo: world.solo || {}, soloList: world.soloList || {}, day: world.day, season: world.season, next: world.next, week: world.week, P, R: Rn, hall: world.hall || {}, signed: world.signed || [], ...(world.hand && Object.keys(world.hand).length ? { hand: world.hand } : {}) };
}

/** the stored world back into rows */
function unpack(stored) {
  if (!stored || typeof stored !== "object") return null;
  const world = emptyWorld(stored.seed, stored.size);
  Object.assign(world, { v: stored.v || STORE_VERSION, top: stored.top === "real" ? "real" : "compact", real: stored.real && typeof stored.real === "object" ? stored.real : {}, realSig: typeof stored.realSig === "string" ? stored.realSig : "", solo: stored.solo && typeof stored.solo === "object" ? stored.solo : {}, soloList: stored.soloList && typeof stored.soloList === "object" ? stored.soloList : {}, day: stored.day || null, season: stored.season == null ? null : stored.season, next: Number(stored.next) || 1000000, week: stored.week == null ? null : stored.week, hall: stored.hall && typeof stored.hall === "object" ? stored.hall : {}, signed: Array.isArray(stored.signed) ? stored.signed : [], hand: stored.hand && typeof stored.hand === "object" && !Array.isArray(stored.hand) ? stored.hand : {} });
  for (const [id, s] of Object.entries(stored.P || {})) if (typeof s === "string") world.pros[id] = unpackModes(s, []);
  for (const s of stored.R || []) {
    if (typeof s !== "string") continue;
    const bar = s.lastIndexOf("|");
    if (bar < 0) continue;
    const tag = s.slice(0, bar);
    const x = s.slice(bar + 1);
    if (x.length < 51) continue;
    const row = [dec(x.slice(0, 4)) + 1000000, tag, dec(x[4]), dec(x.slice(5, 9)), dec(x.slice(9, 11)) + 180, dec(x.slice(11, 14)), dec(x.slice(14, 16)) - OFF2, dec(x.slice(16, 18)), dec(x.slice(18, 20)), dec(x[20])];
    unpackModes(x.slice(21), row);
    world.rnd.push(row);
  }
  return world;
}

/** the random as an object (traits only) */
function randomOf(row) {
  return { id: row[0], tag: row[1], region: REGIONS[row[2]] || "eu", born: row[3], prime: row[4] / 10, ceiling: row[5], soloOff: row[6], cons: row[7] / 100, act: row[8] / 100, modes: row[9] };
}
const ageOf = (born, today) => (dayNo(today) - born) / 365.25;

// ------------------------------------------------------------------ seeding

function emptyWorld(seed, size) {
  return { v: STORE_VERSION, seed: String(seed), size: SIZES[size] ? size : "normal", top: "compact", real: {}, realSig: "", solo: {}, soloList: {}, day: null, season: null, next: 1000000, week: null, pros: {}, rnd: [], hall: {}, signed: [] };
}

/** one mode of a pro, seeded from his rating and his strength in the mode */
function seedProMode(world, pro, row, mode, rand) {
  const act = proActivity(world.seed, pro.id, mode);
  const skill = pro.skill && Number.isFinite(pro.skill[mode]) ? pro.skill[mode] : R.skillOfRating(pro.rating, mode) + proModeOffset(world, pro.id, mode);
  const mmr = toWorld(world, mode, skill + gauss(rand) * 60 - (1 - act) * 40);
  setMode(row, 0, mode, { mmr, u: 0.15 + (1 - act) * 0.3, peak: mmr + Math.abs(gauss(rand)) * 35, prev: mmr, games: 0 });
}

/** seed one pro (pro = { id, rating, skill?: { 1: x, 2: y, 3: z } }): all three modes */
function seedPro(world, pro) {
  const rand = rng(`${world.seed}:pro:${pro.id}`);
  const row = new Array(MODE_W * 3).fill(0);
  for (const mode of R.MODES) seedProMode(world, pro, row, mode, rand);
  world.pros[pro.id] = row;
  return row;
}

/**
 * A pro of an older world without a rank in a mode (worlds before every pro played all three) gets one, seeded
 * like a new pro's. The modes he has keep their MMR. Returns how many modes were seeded.
 */
function fillProModes(world, pro) {
  const row = world.pros[pro.id];
  if (!row) return 0;
  let filled = 0;
  for (const mode of R.MODES) {
    if (modeOf(row, 0, mode)) continue;
    seedProMode(world, pro, row, mode, rng(`${world.seed}:pro:${pro.id}:fill:${mode}`));
    filled++;
  }
  return filled;
}

/** sample a ceiling from the top of the population curve (team scale) */
function topCeiling(rand, floor) {
  const above = R.popAbove(floor, 2);
  const target = Math.max(0.2, rand() * above);
  let lo = floor;
  let hi = 2700;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (R.popAbove(mid, 2) > target) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}
/** the floor of the "complete top" for a world size: where the curve holds 70 % of its randoms */
function topFloor(count) {
  const want = Math.max(50, count * 0.7);
  let lo = 1000;
  let hi = 2600;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (R.popAbove(mid, 2) > want) lo = mid;
    else hi = mid;
  }
  return Math.round(lo);
}

/** a new random. `young`: a teenager on the way up (the ones that replace players who quit) */
function makeRandom(world, today, rand, taken, young) {
  const count = SIZES[world.size] || SIZES.normal;
  const floor = topFloor(count);
  const top = rand() < 0.75;
  const ceiling = top ? topCeiling(rand, floor) : Math.round(1075 + rand() * (floor - 1075));
  let regionPick = rand();
  let region = 0;
  for (let i = 0; i < REGIONS.length; i++) {
    regionPick -= REGION_SHARE[REGIONS[i]];
    if (regionPick <= 0) {
      region = i;
      break;
    }
  }
  const prime = Math.round((20.5 + rand() * 4.5) * 10) / 10;
  const age = young ? 15 + rand() * 3 : 15 + Math.pow(rand(), 1.4) * 15;
  const born = dayNo(today) - Math.round(age * 365.25);
  let modes = 0;
  if (rand() < 0.55) modes |= 1;
  if (rand() < 0.92) modes |= 2;
  if (rand() < 0.7) modes |= 4;
  if (!modes) modes = 2;
  const cons = Math.round((0.3 + rand() * 0.7) * 100);
  const act = Math.round((0.25 + Math.pow(rand(), 0.6) * 0.75) * 100);
  const soloOff = Math.round(gauss(rand) * 55);
  const id = world.next++;
  const row = [id, tagFor(rand, taken), region, born, Math.round(prime * 10), ceiling, soloOff, cons, act, modes];
  const now = randomSkill(ceiling, age, prime);
  for (const mode of R.MODES) {
    const m = mode === 1 ? 1 : mode === 2 ? 2 : 4;
    if (!(modes & m)) {
      row.push(-1, 0, 0, 0, 0);
      continue;
    }
    const skill = mode === 1 ? soloOf(now) + soloOff : now;
    const mmr = Math.round(R.clamp(toWorld(world, mode, skill + gauss(rand) * 50), 0, R.RULES.maxMmr));
    row.push(mmr, Math.round((0.2 + rand() * 0.3) * 100), Math.round(mmr + Math.abs(gauss(rand)) * 30), mmr, 0);
  }
  return row;
}

/**
 * Seed the world for a career. pros: [{ id, rating, name }]; today: the career date.
 * Returns a new world object (the caller keeps it in its store).
 */
function seedWorld({ seed, size, today, season, pros, top, solo }) {
  const world = emptyWorld(seed, size);
  world.top = top === "real" ? "real" : "compact";
  if (solo) setSolo(world, solo);
  world.day = today;
  world.season = season;
  world.week = dayNo(today);
  for (const p of pros || []) seedPro(world, p);
  const taken = new Set((pros || []).map((p) => String(p.name || "").toLowerCase()));
  const rand = rng(`${world.seed}:randoms`);
  const count = SIZES[world.size] || SIZES.normal;
  for (let i = 0; i < count; i++) world.rnd.push(makeRandom(world, today, rand, taken, false));
  return world;
}

/**
 * Add pros the world does not know yet, give a pro without a rank in a mode one (older worlds), drop the ones
 * that are gone (retired, not in the career). Returns { added, removed, filled } (filled: modes seeded).
 */
function syncPros(world, pros) {
  const ids = new Set();
  let added = 0;
  let filled = 0;
  for (const p of pros) {
    ids.add(String(p.id));
    if (!world.pros[p.id]) {
      seedPro(world, p);
      added++;
    } else filled += fillProModes(world, p);
  }
  let removed = 0;
  for (const id of Object.keys(world.pros)) {
    if (!ids.has(id)) {
      delete world.pros[id];
      if (world.hand) delete world.hand[id];
      removed++;
    }
  }
  return { added, removed, filled };
}

// ------------------------------------------------------------------ one day

/**
 * The world's players for one mode with their true skill today.
 * proInfo(pid) -> { rating, form, cond: { fitness, mind, fatigue } } | null (not a pro any more)
 */
function activeFor(world, mode, today, proInfo) {
  const out = [];
  for (const [id, row] of Object.entries(world.pros)) {
    const m = modeOf(row, 0, mode);
    if (!m) continue;
    const pid = Number(id);
    const act = proActivity(world.seed, pid, mode);
    if (!act) continue;
    const info = proInfo ? proInfo(pid) : null;
    if (!info) continue;
    out.push({ kind: "p", id: pid, row, off: 0, act, skill: proSkill(world, pid, mode, info), spread: 1 });
  }
  for (const row of world.rnd) {
    const m = modeOf(row, RND_HEAD, mode);
    if (!m) continue;
    const r = randomOf(row);
    const age = ageOf(r.born, today);
    const team = randomSkill(r.ceiling, age, r.prime);
    const skill = mode === 1 ? soloOf(team) + r.soloOff : toWorld(world, mode, team);
    // past the prime they play less
    const fade = age > r.prime + 2 ? Math.max(0.25, 1 - (age - r.prime - 2) * 0.12) : 1;
    out.push({ kind: "r", id: r.id, row, off: RND_HEAD, act: r.act * fade, skill, spread: spreadOf(r.cons) });
  }
  return out;
}

/** how far an unknown player's match form swings, by his consistency (0.3 .. 1) */
const spreadOf = (cons) => Math.round((0.6 + (1 - R.clamp(cons, 0, 1)) * 1.0) * 100) / 100;

/** a pro's true skill in a mode today: rating, mode strength, form and condition */
function proSkill(world, pid, mode, info) {
  const c = info.cond || {};
  const cond = ((Number(c.mind) || 70) - 70) * 0.6 - Math.max(0, (Number(c.fatigue) || 20) - 60) * 0.8 + ((Number(c.fitness) || 85) - 85) * 0.3;
  return toWorld(world, mode, R.skillOfRating(info.rating, mode) + proModeOffset(world, pid, mode) + (Number(info.form) || 0) * 8 + cond);
}

/**
 * Play one day of the world. opts: { today, proInfo, gamesPerDay?, rand? }.
 * Returns { games, players } (how much happened, for the log).
 */
function simulateDay(world, opts) {
  const today = opts.today;
  const rand = opts.rand || rng(`${world.seed}:day:${today}`);
  const perMode = opts.gamesPerDay || GAMES_PER_DAY[world.size] || GAMES_PER_DAY.normal;
  let games = 0;
  let players = 0;
  const plans=new Map();
  // Road to Pro: what a player wants from the evening. Just outside the top 100 of the doubles he plays doubles until he
  // is in; before a cup or a trial he plays that mode; everybody else plays for his own mode. It ends with the goal
  // reached, after three losses in a row or with the games he had time for.
  const door=opts.sessions?doorTo100(world):null;
  function evening(e,focus,limit) {
    const own=e.kind==="p"?opts.wants?.get(e.id):null;
    if(own) return {goal:own.goal,focus:own.focus,limit,losses:0,played:0,end:null};
    const m=modeOf(e.row,e.off,2);
    if(door && m && m.mmr<door.in && m.mmr>=door.near) return {goal:"top100",focus:2,limit,losses:0,played:0,end:null,target:door.in};
    return {goal:"climb",focus,limit,losses:0,played:0,end:null};
  }
  function plan(e) {
    if(!opts.sessions) return null;
    const k=e.kind+e.id;
    if(!plans.has(k)){
      const sample=rng(world.seed+":"+today+":"+k);
      const focus=sample()<.15?1:sample()<.65?2:3;
      const limit=opts.blocked?.has(e.id) && e.kind==="p"?0:2+Math.floor(sample()*6);
      plans.set(k,evening(e,focus,limit));
    }
    return plans.get(k);
  }
  for (const mode of R.MODES) {
    const list = activeFor(world, mode, today, opts.proInfo);
    if(opts.sessions) for(const e of list) {
      const session=plan(e);
      e.act*=session.focus===mode?2:.4;
    }
    if (list.length < mode * 2) continue;
    list.sort((a, b) => b.row[b.off + base(mode)] - a.row[a.off + base(mode)]);
    const cum = [];
    let total = 0;
    for (const e of list) {
      total += Math.max(0.01, e.act);
      cum.push(total);
    }
    const played = new Set();
    const n = mode === 1 ? Math.round(perMode * 0.8) : mode === 3 ? Math.round(perMode * 0.6) : perMode;
    const W = Math.max(mode * 2 + 2, 10);
    for (let g = 0; g < n; g++) {
      // the one who queues, by activity
      const x = rand() * total;
      let lo = 0;
      let hi = cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < x) lo = mid + 1;
        else hi = mid;
      }
      const i = lo;
      if(opts.sessions && plan(list[i]).limit<=0) continue;
      const from = Math.max(0, i - W);
      const to = Math.min(list.length - 1, i + W);
      const pool = [];
      for (let k = from; k <= to; k++) if (k !== i && (!opts.sessions||plan(list[k]).limit>0)) pool.push(k);
      if (pool.length < mode * 2 - 1) continue;
      for (let k = pool.length - 1; k > 0; k--) {
        const j = Math.floor(rand() * (k + 1));
        [pool[k], pool[j]] = [pool[j], pool[k]];
      }
      const picked = [i, ...pool.slice(0, mode * 2 - 1)].map((k) => list[k]);
      const a = picked.slice(0, mode);
      const b = picked.slice(mode);
      // every player's form for this game (the same draw decides the whole game)
      const eff = (team) => R.avg(team.map((e) => e.skill + matchForm(rand, { spread: e.spread }) * R.perPoint(mode)));
      const aWon = rand() < R.expected(eff(a), eff(b), mode);
      const ma = a.map((e) => modeOf(e.row, e.off, mode));
      const mb = b.map((e) => modeOf(e.row, e.off, mode));
      const d = R.teamGame(ma, mb, aWon, mode, { zeroSum: true, rand });
      const apply = (team, ms, ds) =>
        team.forEach((e, k) => {
          const m = ms[k];
          const mmr = m.mmr + ds[k];
          setMode(e.row, e.off, mode, { mmr, u: R.afterGame(m.u), peak: Math.max(m.peak, mmr), prev: m.prev, games: m.games + 1 });
          if(opts.sessions){
            const session=plan(e);
            session.losses=(team===a)===aWon?0:session.losses+1;
            session.limit--;
            session.played++;
            if(session.goal==="top100" && mode===2 && mmr>=session.target) session.end="goal";
            else if(session.losses>=3) session.end="losses";
            else if(session.limit<=0) session.end="games";
            if(session.end) session.limit=0;
          }
          if(e.kind==="p" && opts.onGame) opts.onGame(e.id,mode,team===a?aWon:!aWon,ds[k],m.mmr);
          played.add(e);
        });
      apply(a, ma, d.a);
      apply(b, mb, d.b);
      games++;
    }
    for (const e of list) {
      if (played.has(e)) continue;
      const m = modeOf(e.row, e.off, mode);
      if (m && m.u < R.RULES.uIdleCap) setMode(e.row, e.off, mode, { ...m, u: R.afterIdle(m.u, 1) });
    }
    anchor(list, mode, played);
    players += played.size;
  }
  if(opts.onEvening) for(const [k,s] of plans) if(k[0]==="p" && s.played) opts.onEvening(Number(k.slice(1)),{goal:s.goal,focus:s.focus,end:s.end||"time",target:s.target});
  // the weekly snapshot for the trend
  const dn = dayNo(today);
  if (world.week == null || dn - world.week >= 7) {
    world.week = dn;
    snapshotTrend(world);
  }
  lifeOfRandoms(world, today, rand);
  world.day = today;
  return { games, players };
}

/** the doubles rating of place 100, and of place 150: who stands between the two has the top 100 in reach */
function doorTo100(world) {
  const all=[];
  for(const row of Object.values(world.pros)) if(row[base(2)]>0) all.push(row[base(2)]);
  for(const row of world.rnd) if(row[RND_HEAD+base(2)]>0) all.push(row[RND_HEAD+base(2)]);
  all.sort((a,b)=>b-a);
  return all.length>150?{in:all[99],near:all[149]}:null;
}

/**
 * Games between neighbours on the ladder only say who is a little better than whom: nothing ties the width of
 * the ladder to anything, and the luck of thousands of games slowly stretches it (the best players drift
 * hundreds of MMR above their real level over the seasons). So everybody who played today is pulled a few
 * percent towards his real skill: the ladder stays tied to how good the players are, luck still moves it.
 */
const PULL = 0.03;
function anchor(list, mode, played) {
  let moved = 0;
  for (const e of list) {
    if (played && !played.has(e)) continue;
    const b = e.off + base(mode);
    const now = e.row[b];
    const next = Math.round(R.clamp(now + (e.skill - now) * PULL, R.RULES.minMmr, R.RULES.maxMmr));
    if (next === now) continue;
    e.row[b] = next;
    if (e.row[b + 2] < next) e.row[b + 2] = next;
    moved++;
  }
  return moved;
}

function snapshotTrend(world) {
  const each = (row, off) => {
    for (const mode of R.MODES) {
      const b = off + base(mode);
      if (row[b] >= 0) row[b + 3] = row[b];
    }
  };
  for (const row of Object.values(world.pros)) each(row, 0);
  for (const row of world.rnd) each(row, RND_HEAD);
}

/** old randoms quit (more likely the further they are past their prime), teenagers come in */
function lifeOfRandoms(world, today, rand) {
  const taken = new Set(world.rnd.map((r) => String(r[1]).toLowerCase()));
  for (let i = 0; i < world.rnd.length; i++) {
    const r = randomOf(world.rnd[i]);
    const age = ageOf(r.born, today);
    const past = age - r.prime;
    const p = past > 3 ? 0.0012 + (past - 3) * 0.0015 : age > 30 ? 0.01 : 0.00015;
    // the real players of the user's list stay
    if (world.real && world.real[r.id] != null) continue;
    if (rand() < p) {
      world.rnd[i] = makeRandom(world, today, rand, taken, true);
    }
  }
}

// ------------------------------------------------------------------ seasons

/**
 * The season calendar, like Rocket League's: a ranked season runs a fixed stretch of the in-game calendar, then the
 * next one starts with a soft reset and new placements. cycle: "off" (one endless season), "career" (with the
 * career's own season), a number 1-12 (seasons per in-game year, on fixed dates: with 4 a year they start on
 * 1 January, 1 April, 1 July and 1 October) or { days: n } (every n in-game days from the season's start).
 * One date is Rocket League's own (slipz; the owner: "only for the season 2026"): the season running in December
 * 2026 ends on 14 December 2026, as Rocket League's Season 24 did, instead of on 1 January 2027; the season that
 * starts then runs to the next usual date. Every other year keeps the usual dates.
 */
const SEASON_DAYS = { min: 7, max: 365 };
const RL_END_2026 = { from: "2027-01-01", to: "2026-12-14" };
function seasonCycle(value, days) {
  if (value === "off" || value === "career") return value;
  if (value === "days") return { days: Math.round(R.clamp(Number(days) || 90, SEASON_DAYS.min, SEASON_DAYS.max)) };
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 1 && n <= 12 ? n : 4;
}
/** the first day of season `k` (0-based) of `year` when a year has `n` seasons */
function seasonStartOf(year, n, k) {
  const y = String(year).padStart(4, "0");
  if (12 % n === 0) return `${y}-${String(1 + (k * 12) / n).padStart(2, "0")}-01`;
  const len = daysBetween(`${y}-01-01`, `${String(year + 1).padStart(4, "0")}-01-01`);
  return addDays(`${y}-01-01`, Math.floor((k * len) / n));
}
/** the day the season that started on `start` ends (the next one starts that day), or null (no end by date) */
function seasonEndAfter(start, cycle) {
  if (!isDate(start) || cycle === "off" || cycle === "career" || cycle == null) return null;
  if (typeof cycle === "object") return addDays(start, Math.max(1, cycle.days));
  // the season that began on 14 December 2026 runs to the first usual date after 1 January 2027
  const from = start >= RL_END_2026.to && start < RL_END_2026.from ? RL_END_2026.from : start;
  const year = Number(from.slice(0, 4));
  for (let y = year; y <= year + 1; y++) for (let k = 0; k < cycle; k++) {
    const d = seasonStartOf(y, cycle, k);
    if (d > from) return d === RL_END_2026.from && start < RL_END_2026.to ? RL_END_2026.to : d;
  }
  return null;
}
/**
 * Season reward levels, like Rocket League's: once placed, every win at a rank counts towards that rank's reward
 * level, 10 wins per level, from Bronze up to Supersonic Legend; a level is never higher than the rank the wins
 * came at. Wins in every mode count together. level: -1 (none yet) to 7 (Supersonic Legend).
 */
const REWARD = { wins: 10, groups: ["bronze", "silver", "gold", "platinum", "diamond", "champion", "gc", "ssl"] };
const rewardGroup = (tier) => Math.min(REWARD.groups.length - 1, Math.floor(Math.max(0, Number(tier) || 0) / 3));
/** the first rank of a reward level (for its emblem) */
const rewardTier = (level) => (level >= REWARD.groups.length - 1 ? R.SSL : Math.max(0, level) * 3);
/** the wins a reward level takes: Rocket League's 10, or what the setting "rewardWins" says (1 to 10) */
const winsNeed = (need) => R.clamp(Math.round(Number(need) || REWARD.wins), 1, REWARD.wins);
function rewardOf(u, need) {
  const r = u && u.reward && typeof u.reward === "object" ? u.reward : null;
  const level = r && Number.isFinite(Number(r.level)) ? R.clamp(Math.round(Number(r.level)), -1, REWARD.groups.length - 1) : -1;
  const wins = r && Number.isFinite(Number(r.wins)) ? R.clamp(Math.round(Number(r.wins)), 0, winsNeed(need) - 1) : 0;
  return { level, wins };
}
/** a placed win at rank `tier`: one step on the reward level (returns the new level when one was reached, else null) */
function rewardWin(u, tier, need) {
  const r = (u.reward = rewardOf(u, need));
  if (rewardGroup(tier) <= r.level) return null;
  r.wins++;
  if (r.wins < winsNeed(need)) return null;
  r.level++;
  r.wins = 0;
  return r.level;
}

/** the soft reset for every world player; `keepHall` (top 100 per mode) is written first */
function seasonReset(world, season, names, opts = {}) {
  writeHall(world, world.season, names);
  const each = (row, off) => {
    for (const mode of R.MODES) {
      const m = modeOf(row, off, mode);
      if (!m) continue;
      const mmr = opts.reset === false ? m.mmr : R.softReset(m.mmr, mode, world.top);
      setMode(row, off, mode, { mmr, u: Math.max(m.u, R.RULES.uSeason), peak: mmr, prev: mmr, games: 0 });
    }
  };
  for (const row of Object.values(world.pros)) each(row, 0);
  for (const row of world.rnd) each(row, RND_HEAD);
  world.season = season;
}

/** the final top 100 of a season per mode: [[key, mmr]]; key "p<id>" / "r<id>" / "u" */
function writeHall(world, season, extra) {
  if (season == null) return;
  const out = {};
  for (const mode of R.MODES) {
    const list = ladder(world, mode, { extra: extra && extra[mode] ? [extra[mode]] : [] }).slice(0, HALL_TOP);
    out[mode] = list.map((e) => [e.key, e.mmr]);
  }
  world.hall[season] = out;
  const keys = Object.keys(world.hall)
    .map(Number)
    .sort((a, b) => b - a);
  for (const k of keys.slice(HALL_SEASONS)) delete world.hall[k];
}

// ------------------------------------------------------------------ ladders

/**
 * Everyone ranked in a mode, highest first: [{ key, kind: "p"|"r"|"u", id, mmr, peak, trend, u, games, region? }].
 * opts.extra: more entries (the user); opts.minGames: leave out world players with fewer games this season
 * whose MMR is still unsure (they are "in placements").
 *
 * Without free agents (the ranked setting "freeAgents" off) world.only is the set of the pros who are in: the ones with
 * a club. Everybody else stays in the world and plays on unseen, so they are back with their MMR when the setting is on
 * again; of the unknown players only the real ones of the user's list show. opts.all: everyone all the same.
 */
function ladder(world, mode, opts = {}) {
  const out = [];
  const only = opts.all ? null : world.only;
  for (const [id, row] of Object.entries(world.pros)) {
    if (only && !only.has(Number(id))) continue;
    const m = modeOf(row, 0, mode);
    if (!m) continue;
    out.push({ key: "p" + id, kind: "p", id: Number(id), mmr: m.mmr, peak: m.peak, trend: m.mmr - m.prev, u: m.u, games: m.games });
  }
  for (const row of world.rnd) {
    if (only && !isReal(world, row[0])) continue;
    const m = modeOf(row, RND_HEAD, mode);
    if (!m) continue;
    out.push({ key: "r" + row[0], kind: "r", id: row[0], mmr: m.mmr, peak: m.peak, trend: m.mmr - m.prev, u: m.u, games: m.games, region: REGIONS[row[2]] || "eu", tag: row[1] });
  }
  for (const e of opts.extra || []) if (e) out.push(e);
  out.sort((a, b) => b.mmr - a.mmr || (a.kind === "u" ? -1 : b.kind === "u" ? 1 : 0) || String(a.key).localeCompare(String(b.key)));
  return out;
}

/** is this player ("p12" / "r1000004") in ranked? Everybody is, except without free agents (world.only, see ladder) */
function isIn(world, key) {
  if (!world.only) return true;
  const id = Number(String(key).slice(1));
  return String(key)[0] === "p" ? world.only.has(id) : isReal(world, id);
}

/** a random's row by id */
function findRandom(world, id) {
  const n = Number(id);
  return world.rnd.find((r) => r[0] === n) || null;
}

// ------------------------------------------------------------------ real players (real.js reads the pasted list)

const MODE_BIT = { 1: 1, 2: 2, 3: 4 };
/** is this unknown player one of the real players of the user's list? */
const isReal = (world, id) => !!(world && world.real && world.real[Number(id)] != null);

/** the real players go: the unknown players get their own names back (their MMR stays where it is) */
function clearReal(world) {
  for (const [id, tag] of Object.entries(world.real || {})) {
    const row = findRandom(world, id);
    if (row && typeof tag === "string" && tag) row[1] = tag;
  }
  world.real = {};
  world.soloList = {};
}

/**
 * Put the real players of the user's lists into the world. lists: { 1: [{ name, mmr }], 2: [...], 3: [...] }, the
 * real game's MMR; pros: [{ id, name }] of the career. A name the career knows is that pro (he moves to the list's
 * MMR); every other name takes over an unknown player near that MMR (his name, his MMR, and a skill that keeps him
 * there: at his best, playing a lot). Clears what an earlier list did first. Returns { players, pros }.
 */
function applyReal(world, lists, pros) {
  clearReal(world);
  const proBy = new Map();
  const ratingOf = new Map();
  for (const p of pros || []) {
    const k = RP.nameKey(p.name);
    if (k && !proBy.has(k)) proBy.set(k, p.id);
    if (Number.isFinite(Number(p.rating))) ratingOf.set(p.id, Number(p.rating));
  }
  const byName = new Map();
  const fitted = new Set();
  const today = world.day;
  let players = 0;
  let proCount = 0;
  const place = (row, off, mode, mmr) => {
    const m = modeOf(row, off, mode);
    setMode(row, off, mode, m ? { mmr, u: Math.min(m.u, 0.15), peak: Math.max(m.peak, mmr), prev: mmr, games: m.games } : { mmr, u: 0.15, peak: mmr, prev: mmr, games: 0 });
  };
  /** the unknown player whose MMR in this mode is closest (one that plays the mode first) */
  const nearest = (mode, mmr) => {
    let best = null;
    let bestD = Infinity;
    for (const row of world.rnd) {
      if (world.real[row[0]] != null) continue;
      const m = modeOf(row, RND_HEAD, mode);
      const d = m ? Math.abs(m.mmr - mmr) : 1e6 + Math.abs(row[5] - mmr);
      if (d < bestD) {
        bestD = d;
        best = row;
      }
    }
    return best;
  };
  // the team modes first: they set the skill, 1v1 fits its offset to it
  for (const mode of [2, 3, 1]) {
    for (const e of (lists && lists[mode]) || []) {
      const k = RP.nameKey(e.name);
      if (!k || !Number.isFinite(Number(e.mmr))) continue;
      // the list is the real game's MMR: on a compact world the same rank is lower
      const mmr = Math.round(R.clamp(world.top === "real" ? Number(e.mmr) : R.unstretch(Number(e.mmr), mode, "real"), R.RULES.minMmr, R.RULES.maxMmr));
      if (proBy.has(k) && world.pros[proBy.get(k)]) {
        const pid = proBy.get(k);
        place(world.pros[pid], 0, mode, mmr);
        // his real 1v1 MMR is his 1v1 strength: the daily pull keeps him there, not at his rating
        if (mode === 1 && ratingOf.has(pid)) world.soloList[pid] = Math.round(R.clamp(fromWorld(world, 1, mmr) - R.skillOfRating(ratingOf.get(pid), 1), -SOLO_LIST_MAX, SOLO_LIST_MAX));
        proCount++;
        continue;
      }
      let row = byName.get(k);
      if (!row) {
        row = nearest(mode, mmr);
        if (!row) continue;
        world.real[row[0]] = row[1];
        row[1] = RP.cleanName(e.name) || row[1];
        byName.set(k, row);
        players++;
        // at his best (on the plateau around the prime) and playing a lot
        if (today) {
          const age = Math.max(19, ageOf(row[3], today));
          row[3] = dayNo(today) - Math.round(age * 365.25);
          row[4] = Math.round((age + 0.5) * 10);
        }
        row[8] = Math.max(row[8], 85);
      }
      row[9] |= MODE_BIT[mode];
      place(row, RND_HEAD, mode, mmr);
      // a skill that keeps him there (the daily pull goes towards it)
      const skill = fromWorld(world, mode, mmr);
      if (mode !== 1 && !fitted.has(row[0])) {
        row[5] = Math.round(skill);
        fitted.add(row[0]);
      } else if (mode === 1) {
        row[6] = Math.round(R.clamp(skill - soloOf(row[5]), -600, 600));
      }
    }
  }
  return { players, pros: proCount };
}

/** an entity's mode data: key "p12" / "r1000004" */
function statsOf(world, key, mode) {
  const s = String(key);
  if (s[0] === "p") {
    const row = world.pros[s.slice(1)];
    return row ? modeOf(row, 0, mode) : null;
  }
  if (s[0] === "r") {
    const row = findRandom(world, s.slice(1));
    return row ? modeOf(row, RND_HEAD, mode) : null;
  }
  return null;
}

/** a random leaves the pool to become a pro with the id `pid`: his MMR comes with him */
function promoteRandom(world, rid, pid) {
  const i = world.rnd.findIndex((r) => r[0] === Number(rid));
  if (i < 0) return false;
  const row = world.rnd[i];
  world.pros[pid] = row.slice(RND_HEAD, RND_HEAD + MODE_W * 3);
  world.rnd.splice(i, 1);
  world.signed = (world.signed || []).concat([[Number(rid), pid]]).slice(-50);
  return true;
}

// ------------------------------------------------------------------ matchmaking

/**
 * Candidates for a ranked match near an MMR: world players of the mode within `range` (widened until
 * enough are found), as [{ key, kind, id, mmr, skill? }] sorted by distance. `skip`: keys to leave out.
 */
function nearby(world, mode, mmr, need, opts = {}) {
  const all = ladder(world, mode).filter((e) => !(opts.skip && opts.skip.has(e.key)) && (!opts.filter || opts.filter(e)));
  let range = opts.range || 60;
  let found = [];
  while (range <= 400) {
    found = all.filter((e) => Math.abs(e.mmr - mmr) <= range);
    if (found.length >= need * 3) break;
    range += 60;
  }
  return found.sort((a, b) => Math.abs(a.mmr - mmr) - Math.abs(b.mmr - mmr));
}

/**
 * Without free agents (world.only) only players with a club are left, and the weakest of them are far above most users.
 * So nobody more than this above the user comes into his match (unknown players fill up instead), else everybody below
 * the pros would only meet players who are out of reach.
 */
const FEW_UP = 120;
/** and this far below him they still come, before anybody unknown does (as far as the search widens) */
const FEW_DOWN = 450;

/** the leaderboard's top that is all known players: no unknown (generated) player is ever above its last one */
const ANON_TOP = 50;

/** an unknown opponent or mate for a match below the world (generated, not kept) */
function anonymous(seed, mode, mmr, k, region) {
  const rand = rng(`${seed}:anon:${mode}:${mmr}:${k}`);
  return { key: `a${hash(seed + ":" + k) % 100000}`, kind: "a", id: null, tag: tagFor(rand, null), mmr: Math.round(mmr + gauss(rand) * 25), region: region || "eu" };
}

/**
 * Who plays a ranked match: the user's mates and the opponents, from the candidates near the user's MMR.
 * Pros the user knows come up naturally in the high ranks; below the world the gaps are filled with
 * anonymous players. Returns { mates, opps } of entries { key, kind, id, mmr }.
 *
 * opts.searching (0..1, the "real" queue): only this share of the ladder is searching right now, and the search
 * widens until it has enough of them (up to 450 MMR away). Near the top few are searching at all, so the others
 * come mostly from below: the user's team is the favourite, and the MMR change says so (a win gives little, a loss
 * costs more), like in the real game. Without it: the closest players of the whole ladder (the balanced queue).
 *
 * opts.region (the user's region) with opts.regionOf(entry) (a pro's region; an unknown player has his own): like
 * Rocket League's region servers, the players come from the user's region; players of other regions only fill
 * what the region cannot (near the very top few are searching at once). Without opts.region: the whole world.
 */
function makeMatch(world, mode, userMmr, rand, opts = {}) {
  const need = mode * 2 - 1;
  const skip = new Set(opts.skip || []);
  const fixedMates = (opts.mates || []).filter(Boolean);
  for (const m of fixedMates) skip.add(m.key);
  // a known duo or trio on the other side (opts.opps): they are the opponents, the rest fills up as usual
  const fixedOpps = (opts.opps || []).filter(Boolean).slice(0, mode);
  for (const m of fixedOpps) skip.add(m.key);
  const share = Number(opts.searching) > 0 && Number(opts.searching) < 1 ? Number(opts.searching) : 0;
  const want = need - fixedMates.length - fixedOpps.length;
  const regionOfEntry = (e) => (e && e.region) || (typeof opts.regionOf === "function" ? opts.regionOf(e) : null) || null;
  const local = (e) => {
    if (!opts.region) return true;
    const r = regionOfEntry(e);
    return !r || r === opts.region;
  };
  const byGap = (a, b) => Math.abs(a.mmr - userMmr) - Math.abs(b.mmr - userMmr);
  const few = !!world.only;
  const reach = (e) => !few || e.mmr - userMmr <= FEW_UP;
  let cands;
  let others = [];
  let limit = 220;
  if (share) {
    // who is searching now: a share of the ladder; the search widens step by step until it has enough
    const all = ladder(world, mode).filter((e) => !skip.has(e.key) && reach(e) && rand() < share);
    const widen = (pool) => {
      let range = opts.range || 60;
      let out = [];
      while (range <= 450) {
        out = pool.filter((e) => Math.abs(e.mmr - userMmr) <= range);
        if (out.length >= want * 2) break;
        range += 60;
      }
      return { out: out.sort(byGap).slice(0, Math.max(want * 2, 6)), range };
    };
    const mine = widen(all.filter(local));
    cands = mine.out;
    limit = Math.max(220, mine.range);
    if (cands.length < want) {
      // the region alone cannot fill it: the searching players of other regions too
      const wide = widen(all.filter((e) => !local(e)));
      others = wide.out;
      limit = Math.max(limit, wide.range);
    }
  } else {
    cands = nearby(world, mode, userMmr, need, { skip, range: opts.range, filter: (e) => reach(e) && local(e) }).slice(0, 24);
    if (opts.region && cands.length < need) others = nearby(world, mode, userMmr, need, { skip, range: opts.range, filter: (e) => reach(e) && !local(e) }).slice(0, 24);
  }
  const shuffle = (list) => {
    for (let k = list.length - 1; k > 0; k--) {
      const j = Math.floor(rand() * (k + 1));
      [list[k], list[j]] = [list[j], list[k]];
    }
    return list;
  };
  // the region's players first, the others only after them
  cands = [...shuffle(cands), ...shuffle(others)];
  const people = [];
  for (const c of cands) {
    if (people.length >= want) break;
    if (Math.abs(c.mmr - userMmr) > limit) continue;
    people.push(c);
  }
  // nobody known near the user. Up in the leaderboard's top (its ANON_TOP best and above) everybody is known: an
  // unknown player there would stand on the leaderboard himself. So up there the closest known players come, however
  // far below (the user's team is the big favourite, the MMR change says so, like the #1 of the real game); only
  // below it unknown players fill up, at his level (in the real queue around the level of the ones that were found).
  const board = ladder(world, mode);
  const ceiling = board.length ? board[Math.min(board.length, ANON_TOP) - 1].mmr : Infinity;
  // Without free agents the ladder is thin: there the ones who are not searching come too, before anybody unknown does.
  const top = userMmr > ceiling;
  if (people.length < want && (top || few)) {
    const inMatch = new Set(people.map((x) => x.key));
    const known = board.filter((e) => !skip.has(e.key) && !inMatch.has(e.key) && (top || (reach(e) && userMmr - e.mmr <= FEW_DOWN))).sort(byGap);
    // the region's players first, as in the search above
    // (below the top a draw among the closest ones: else the same few would come every time)
    const order = (list) => (top ? list : shuffle(list.slice(0, 12)));
    for (const e of [...order(known.filter(local)), ...order(known.filter((e) => !local(e)))]) {
      if (people.length >= want) break;
      people.push(e);
    }
  }
  const fillAt = Math.min(share && people.length ? Math.round(R.avg(people.map((x) => x.mmr))) : userMmr, ceiling);
  let k = 0;
  while (people.length < want) people.push(anonymous(world.seed + ":" + (opts.salt || ""), mode, fillAt, k++, opts.region));
  if (fixedOpps.length) {
    // the known group plays together: the user's mates come from the rest (closest first), the group's side fills up
    const fixed = fixedMates.slice(0, mode - 1);
    const rest = people.slice().sort((a, b) => Math.abs(a.mmr - userMmr) - Math.abs(b.mmr - userMmr));
    const mates = [...fixed, ...rest.splice(0, mode - 1 - fixed.length)];
    const opps = [...fixedOpps, ...rest.splice(0, mode - fixedOpps.length)];
    return { mates, opps };
  }
  // balance: of every way to pick the user's mates, the one with the closest team averages
  const fixed = fixedMates.slice(0, mode - 1);
  const free = mode - 1 - fixed.length;
  let best = null;
  const combos = (start, chosen) => {
    if (chosen.length === free) {
      const mates = [...fixed, ...chosen.map((i) => people[i])];
      const opps = people.filter((_, i) => !chosen.includes(i)).slice(0, mode);
      const gap = Math.abs(R.avg([userMmr, ...mates.map((x) => x.mmr)]) - R.avg(opps.map((x) => x.mmr)));
      if (!best || gap < best.gap) best = { gap, mates, opps };
      return;
    }
    for (let i = start; i < people.length; i++) combos(i + 1, [...chosen, i]);
  };
  combos(0, []);
  return best ? { mates: best.mates, opps: best.opps } : { mates: fixed, opps: people.slice(0, mode) };
}

// ------------------------------------------------------------------ creators in ranked

/** how often a creator turns up in a match when one fits the user's MMR (the ranked "creators" setting) */
const CREATOR_CHANCE = { off: 0, rare: 0.04, normal: 0.08, often: 0.15 };
/** a creator met in ranked does not come again for this many days */
const CREATOR_GAP_DAYS = 5;
/** how far a creator's MMR may be from the user's */
const CREATOR_RANGE = 160;

/**
 * A creator's MMR in a mode this season: somewhere inside their rank of the roster (`tier`, the same ladder as
 * rating.js TIERS), fixed for the creator and season (SSL: up to 150 above its start).
 * mmrOfTier: rating.js mmrOfTier.
 */
function creatorMmr(c, mode, season, mmrOfTier) {
  const h = h01(`creator:${c.id}:${season}:${mode}`);
  const at = mmrOfTier(c.tier, mode);
  if (c.tier >= 21) return Math.round(at + h * 150);
  // inside the rank: from just above its start to just below the next one
  const width = mmrOfTier(c.tier + 1, mode) - at;
  return Math.round(at + (h - 0.25) * width * 0.9);
}

/**
 * Now and then a creator of the scene is in the user's ranked match: one whose level fits the user's MMR takes the
 * place of an opponent (an unknown player first, a pro last). Creators who mainly play Rocket League queue more
 * often than variety streamers; one met in the last days is left out.
 * creators: the roster's entries ({ id, tier, focus, followers, opponent }).
 * o: { mode, userMmr, rand, chance, season, today, seen: { [id]: date }, mmrOfTier, range }
 * Returns the creator's entry { key: "c:<id>", kind: "c", id, mmr } (already in match.opps) or null.
 */
function withCreator(match, creators, o) {
  if (!match || !Array.isArray(match.opps) || !match.opps.length || !Array.isArray(creators) || !creators.length) return null;
  const rand = o.rand;
  const chance = Number(o.chance) || 0;
  if (!(chance > 0) || rand() >= chance) return null;
  const range = o.range || CREATOR_RANGE;
  const seen = o.seen || {};
  const inMatch = new Set([...match.mates, ...match.opps].map((e) => e && e.key));
  const fits = [];
  for (const c of creators) {
    if (!c || c.opponent === false || inMatch.has("c:" + c.id)) continue;
    if (seen[c.id] && o.today && isDate(seen[c.id]) && daysBetween(seen[c.id], o.today) < CREATOR_GAP_DAYS) continue;
    const mmr = creatorMmr(c, o.mode, o.season || 0, o.mmrOfTier);
    const gap = Math.abs(mmr - o.userMmr);
    if (gap > range) continue;
    const w = (1 - gap / (range + 1)) * (c.focus === "variety" ? 0.6 : 1.6) * Math.pow(1 + (Number(c.followers) || 0) / 1000, 0.2);
    fits.push({ c, mmr, w });
  }
  if (!fits.length) return null;
  const total = fits.reduce((a, x) => a + x.w, 0);
  let r = rand() * total;
  let got = fits[fits.length - 1];
  for (const x of fits) {
    r -= x.w;
    if (r < 0) {
      got = x;
      break;
    }
  }
  // the opponent whose place the creator takes: an unknown one first, a pro last, the closest MMR
  const order = { a: 0, r: 1, p: 2 };
  let at = 0;
  match.opps.forEach((e, i) => {
    const a = match.opps[at];
    const ka = order[a.kind] != null ? order[a.kind] : 1;
    const ke = order[e.kind] != null ? order[e.kind] : 1;
    if (ke < ka || (ke === ka && Math.abs(e.mmr - got.mmr) < Math.abs(a.mmr - got.mmr))) at = i;
  });
  const entry = { key: "c:" + got.c.id, kind: "c", id: got.c.id, mmr: got.mmr };
  match.opps[at] = entry;
  return entry;
}

// ------------------------------------------------------------------ the quick simulation of the user's match

function poisson(lambda, rand) {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > L && k < 20);
  return k - 1;
}

/**
 * How much a skill gap means in the quick simulation of the user's games: ten to one per SIM_POINTS career rating
 * points between the sides. Steeper than the ladder's Elo scale (which made a 99 lose one game in four to an 85); at
 * an even match nothing changes, so nobody but the clearly better player climbs higher than before.
 */
const SIM_POINTS = 14.7;
const simChance = (mySkill, oppSkill, mode) => 1 / (1 + Math.pow(10, (oppSkill - mySkill) / (SIM_POINTS * R.perPoint(mode))));

/**
 * One ranked game simulated: the skills of both sides today (compact MMR scale, the match form already in them) and
 * the luck of the game. Returns { won, score: [mine, theirs], ot }.
 */
function simulateGame(mySkill, oppSkill, mode, rand) {
  const p = simChance(mySkill, oppSkill, mode);
  const won = rand() < p;
  const lam = mode === 1 ? 2.1 : mode === 2 ? 2.6 : 3.0;
  const w = Math.min(9, 1 + poisson(lam * 0.8, rand));
  const l = Math.min(w - 1, poisson(lam * 0.65, rand));
  // a one-goal game went to overtime now and then
  const ot = w - l === 1 && rand() < 0.22;
  return { won, score: won ? [w, l] : [l, w], ot };
}

// ------------------------------------------------------------------ effects (what the ladder does to the career)

/** fame tier of a position: 4 = #1, 3 = top 10, 2 = top 100, 1 = top 1000, 0 = nothing */
function fameTier(pos) {
  const p = Number(pos);
  if (!(p >= 1)) return 0;
  if (p === 1) return 4;
  if (p <= 10) return 3;
  if (p <= 100) return 2;
  if (p <= 1000) return 1;
  return 0;
}
const STRENGTH = { off: 0, light: 0.5, normal: 1 };
/**
 * What the best position of the day brings: { reach (for the game's bumpFollowers), fans (relation) }.
 * Small on purpose: the user's own matches and results matter most.
 */
function dailyFame(tier, strength) {
  const k = STRENGTH[strength] == null ? 1 : STRENGTH[strength];
  const t = [0, 0.15, 0.35, 0.7, 1.2][tier] || 0;
  const fans = [0, 0, 0.1, 0.2, 0.35][tier] || 0;
  return { reach: Math.round(t * k * 100) / 100, fans: Math.round(fans * k * 100) / 100 };
}
/** a milestone (first time per season): followers reach and fans */
function milestoneFame(tier, strength) {
  const k = STRENGTH[strength] == null ? 1 : STRENGTH[strength];
  const reach = [0, 2, 5, 10, 18][tier] || 0;
  const fans = [0, 1, 2, 4, 6][tier] || 0;
  return { reach: reach * k, fans: fans * k };
}

/**
 * The load of a ranked game: { fatigue, mind } for the shared condition. Beyond the daily soft limit every
 * game costs double and the head suffers; a real match in Rocket League costs a bit more than a quick sim.
 */
function grindCost(gamesToday, limit, opts = {}) {
  const k = STRENGTH[opts.strength] == null ? 1 : STRENGTH[opts.strength];
  const over = gamesToday > Math.max(1, Number(limit) || 8);
  const base = opts.real ? 0.9 : 0.6;
  return { fatigue: Math.round(base * (over ? 2 : 1) * k * 10) / 10, mind: over ? -Math.round(0.6 * k * 10) / 10 : 0, over };
}
/** the mood after a game: a win lifts a little, a loss streak weighs; with a friend in the party a win is more fun and a loss weighs less */
function moodAfter(won, streak, strength, friend) {
  const k = STRENGTH[strength] == null ? 1 : STRENGTH[strength];
  if (won) return Math.round(((streak >= 3 ? 0.6 : 0.3) + (friend ? 0.2 : 0)) * k * 10) / 10;
  return Math.round((streak <= -3 ? -0.8 : -0.3) * (friend ? 0.6 : 1) * k * 10) / 10;
}
/** ranked form from the last results (1 = win): { n, rate, label } */
function form(results) {
  const list = (results || []).slice(0, 10);
  if (!list.length) return { n: 0, rate: null, label: "none" };
  const rate = list.filter((r) => r === 1).length / list.length;
  const label = list.length < 5 ? "few" : rate >= 0.65 ? "hot" : rate >= 0.5 ? "good" : rate >= 0.35 ? "mixed" : "cold";
  return { n: list.length, rate: Math.round(rate * 100) / 100, label };
}
/** what the coach makes of a week of ranked: relation delta and why */
function coachWeek({ games, overDays, rate, strength, clubGames }) {
  const k = STRENGTH[strength] == null ? 1 : STRENGTH[strength];
  if (overDays >= 3) return { d: -2 * k, why: "ranked: too much grind" };
  // ranked with team-mates of the club (a party): the coach likes the chemistry it builds
  const team = (Number(clubGames) || 0) >= 5 ? 0.5 * k : 0;
  if (games >= 10 && rate >= 0.6) return { d: 1.5 * k + team, why: team ? "ranked: good form, grinding with team-mates" : "ranked: good form" };
  if (games >= 10 && rate < 0.35) return { d: -0.5 * k + team, why: team ? "ranked: poor form, but with team-mates" : "ranked: poor form" };
  return team ? { d: team, why: "ranked: grinding with team-mates" } : { d: 0, why: "" };
}
/** a duo or trio game with a pro: what he thinks of the user afterwards */
function mateRelation(won, closeGame) {
  if (won) return { toUser: closeGame ? 1.8 : 1.4, toMate: 1 };
  return { toUser: -0.6, toMate: -0.2 };
}

// ------------------------------------------------------------------ parties: queue together

/**
 * A party in ranked: the user invites a club mate, a pro who follows him on Y or a ranked friend, and they queue
 * 2v2 or 3v3 together until one of them stops (the day ends, he is tired, a losing run). Games together build the
 * relation both ways a little more than with a random mate (that relation is the chemistry every system reads:
 * squad cards, wellbeing, the bots), the first games of a day the most: grinding all night is no shortcut.
 */
const PARTY = {
  gap: 450, // above this many MMR apart a mate is much less keen (no rule: Rocket League has none in 2v2 or a 3-stack)
  ranks3: 3, // Rocket League's one rule: two players queueing 3v3 (a third from the queue) at most 3 ranks apart
  asksPerDay: 4, // invites the user can send in a day
  fullGames: 4, // games together a day at the full step
  tiredGames: 8, // after this many games together a day the step is small and he may call it a night
  leaveLosses: 3, // a run of losses together: a mate who is not a close friend may leave
  pals: 40, // partners kept in the user's record
  maxMates: 2, // a 3-stack at most: two mates (then 3v3 only)
};

/**
 * Does he say yes to a party? o: { him (his view of the user), club (same club), follows (follows the user on Y),
 * fatigue, mind (his condition), gap (MMR apart in the mode; null: he does not play it), official (he has an
 * official match today) }. -> { yes, why, chance }. why: "yes" | "mode" | "gap" | "tired" | "match" | "rel" | "busy"
 */
function partyAnswer(o, rand) {
  const r = typeof rand === "function" ? rand : Math.random;
  const x = o || {};
  const him = Number(x.him) || 0;
  const fatigue = Number.isFinite(Number(x.fatigue)) ? Number(x.fatigue) : 20;
  const mind = Number.isFinite(Number(x.mind)) ? Number(x.mind) : 70;
  if (x.gap == null || !Number.isFinite(Number(x.gap))) return { yes: false, why: "mode", chance: 0 };
  const gap = Math.abs(Number(x.gap));
  if (fatigue >= 80) return { yes: false, why: "tired", chance: 0 };
  if (him <= -30) return { yes: false, why: "rel", chance: 0.03 };
  let c = 0.35 + (R.clamp(him, -30, 100) / 100) * 0.6;
  if (x.club) c += 0.2;
  if (x.follows) c += 0.1;
  if (mind < 40) c -= 0.15;
  if (fatigue >= 60) c -= 0.2;
  if (x.official) c -= 0.25;
  // far apart: no rule stops it (as in Rocket League), but a mate is less keen to play far from his level
  if (gap > 250) c -= 0.15;
  if (gap > PARTY.gap) c -= 0.15;
  const chance = Math.round(R.clamp(c, 0.05, 0.95) * 100) / 100;
  if (r() < chance) return { yes: true, why: "yes", chance };
  const why = x.official ? "match" : fatigue >= 60 ? "tired" : gap > 250 ? "gap" : him < 10 ? "rel" : "busy";
  return { yes: false, why, chance };
}

/** 1v1 duels against the same pro before one of you wants to settle it in a showmatch, and between two such wishes */
const REMATCH_AFTER = 3;
/**
 * The chance that a pro asks for a showmatch after a ranked 1v1 against the user. h: the user's [wins, losses]
 * against the pro, this game counted; won: the user won it; rel: what the pro thinks of the user.
 * Who lost and is behind wants it most, a level score calls for a decider, who is ahead rarely bothers.
 */
function rematchChance(h, won, rel) {
  const [w, l] = h;
  if (w + l < REMATCH_AFTER) return 0;
  if (won && rel <= -20) return 1; // bad blood: always
  if (w === l) return 0.35;
  if (won) return w > l ? 0.35 : 0.05;
  return l > w && rel <= -20 ? 0.12 : 0.03; // rubbing it in
}

/**
 * A game with the party mate: the relation steps of mateRelation, a little more for the first games of a day,
 * less once the night gets long; a loss weighs less between friends (chem >= 30). n: games together today.
 */
function partyRelation(won, closeGame, n, chem) {
  const base = mateRelation(won, closeGame);
  const k = won ? (n <= PARTY.fullGames ? 1.25 : n <= PARTY.tiredGames ? 0.6 : 0.25) : (Number(chem) || 0) >= 30 ? 0.6 : 1;
  return { toUser: Math.round(base.toUser * k * 10) / 10, toMate: Math.round(base.toMate * k * 10) / 10 };
}

/**
 * After a game: does the mate leave the party? o: { n (games together today), run (losses in a row together),
 * him, fatigue, official }. -> null (he stays) | "tired" | "done" | "tilt" | "match"
 */
function partyLeaves(o, rand) {
  const r = typeof rand === "function" ? rand : Math.random;
  const x = o || {};
  const n = Number(x.n) || 0;
  const him = Number(x.him) || 0;
  if ((Number(x.fatigue) || 0) >= 85) return "tired";
  if (x.official && n >= 3) return "match";
  if ((Number(x.run) || 0) >= PARTY.leaveLosses && him < 50 && r() < 0.4 + 0.1 * ((Number(x.run) || 0) - PARTY.leaveLosses)) return "tilt";
  if (n >= PARTY.tiredGames + (him >= 50 ? 4 : 0) && r() < 0.5) return "done";
  return null;
}

/**
 * The MMR a party searches with, as in Rocket League: weighted towards its strongest player (the mean and the best
 * of the party, half each). A GC1 with an SSL is not searched as a GC1: they meet teams near the SSL's level.
 */
function partyMmr(list, champ) {
  const xs = (list || []).map(Number).filter(Number.isFinite);
  if (!xs.length) return null;
  if (xs.length === 1) return xs[0];
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const best = Math.max(...xs);
  // from Champion up (champ: the MMR of Champion I in the mode) more towards the best, as Rocket League does
  const k = Number.isFinite(Number(champ)) && best >= Number(champ) ? 0.75 : 0.5;
  return Math.round(mean + (best - mean) * k);
}
/**
 * The MMR a party member's own change is worked out from: halfway between his own and his team's, so the lower
 * ranked player earns more for a win and loses less for a loss, the higher ranked one the other way round (Rocket
 * League's rule for parties). Outside a party a player's side is just his team.
 */
const sideMmr = (own, team) => (Number(own) + Number(team)) / 2;
/** how many ranks apart two MMRs are in a mode */
const rankGap = (a, b, mode) => Math.abs(R.rankOf(a, mode).i - R.rankOf(b, mode).i);
/**
 * A team's MMR in a match: the party's members count at the party MMR, random mates at their own.
 * userMmr: the user's; mates: [{ id, mmr }]; party: the ids of the user's party mates (or null).
 */
function teamMmr(userMmr, mates, party, champ) {
  const ids = new Set(Array.isArray(party) ? party : []);
  const inParty = (mates || []).filter((e) => e && ids.has(e.id));
  const rest = (mates || []).filter((e) => e && !ids.has(e.id));
  const eff = partyMmr([userMmr, ...inParty.map((e) => e.mmr)], champ);
  return R.avg([...Array(1 + inParty.length).fill(eff), ...rest.map((e) => e.mmr)]);
}

/** a party mate on a losing run is tilted: form points off his next game (nothing after one loss) */
function tiltForm(run) {
  const r = Number(run) || 0;
  return r < 2 ? 0 : -Math.round(Math.min(4, 1.5 * (r - 1)) * 10) / 10;
}

/**
 * Solo queue: the chance that a partner the user gets on with lands in his team. People who play together are
 * online at the same hours and near the same MMR, so they meet in the queue more often than strangers.
 */
function palChance(chem) {
  const c = Number(chem) || 0;
  return c < 20 ? 0 : Math.round(Math.min(0.3, 0.04 + c / 400) * 100) / 100;
}

/** a scrim as the friend proposes it: 3v3 mostly (a "2s scrim" now and then), Bo1, Bo3 (most) or Bo5 */
function scrimFormat(rand, can2) {
  const r = typeof rand === "function" ? rand : Math.random;
  const x = r();
  const bestOf = x < 0.25 ? 1 : x < 0.8 ? 3 : 5;
  const mode = can2 && r() < 0.2 ? 2 : 3;
  return { mode, bestOf };
}

/** a series in the quick sim: games until one side has the majority of bestOf. -> { won, games: [[a, b, ot]], score: [w, l] } */
function simulateSeries(mySkill, oppSkill, mode, bestOf, rand) {
  const need = Math.floor((Number(bestOf) || 1) / 2) + 1;
  const games = [];
  let w = 0;
  let l = 0;
  while (w < need && l < need) {
    const g = simulateGame(mySkill, oppSkill, mode, rand);
    games.push([g.score[0], g.score[1], !!g.ot]);
    if (g.won) w++;
    else l++;
  }
  return { won: w > l, games, score: [w, l] };
}

/**
 * Chemistry in the quick sim: form points for a mate, the same shape as the bots get it in Rocket League
 * (bot-tuning: nothing below 10, +-2.5 points at +-100).
 */
function chemForm(chem) {
  const x = R.clamp((Number(chem) || 0) / 100, -1, 1);
  const c = (Math.sign(x) * Math.max(0, Math.abs(x) - 0.1)) / 0.9;
  return Math.round(c * 2.5 * 10) / 10;
}

// ------------------------------------------------------------------ the user's data

function newUser() {
  return {
    start: null, // the start ranks per mode once chosen: { 1: mmr, 2: mmr, 3: mmr }
    modes: {}, // mode -> { mmr, u, peak, w, l, placed, streak, sw, sl, hist: [1|0], seasonPeak }
    log: [], // the latest matches: { id, d, mode, won, score, delta, mmr, mates, opps, how }
    today: { date: null, games: 0, sims: 0, real: 0 },
    week: { start: null, games: 0, wins: 0, overDays: 0, club: 0 }, // club: games with a club mate in the party
    h2h: {}, // key -> [wins, losses]
    duo: {}, // key -> [wins, losses] (2s and 3s mates)
    flags: {}, // milestones reached: "top100:2" -> date, "tier:gc" -> date ...
    seasons: [], // [{ s, m: { mode: [mmr, peak, tier, pos] }, rewards: [..] }]
    rewards: [], // badges: { s, kind, mode, label } (kind "level": the season reward level, tier = its first rank)
    reward: { level: -1, wins: 0 }, // this season's reward level (-1: none yet) and the wins towards the next
    invites: [], // friends asking for 2s: { pid, until }
    passed: {}, // pros the user climbed past (per mode and season): "2:pid" -> date
    party: null, // the party of today: { pid, since, g, w, l, run, chem0, club, why } (one mate, 2v2 and 3v3)
    pals: {}, // party partners: pid -> { g, w, l, first, last, sessions, best (most wins in a session) }
    asked: { date: null, n: 0, who: [] }, // the user's invites of a day (who said no stays out for the day)
    recs: {}, // free agents the user recommended to his club: pid -> season
    seq: 0,
  };
}

function userMode(u, mode) {
  const m = (u.modes[mode] = u.modes[mode] || { mmr: null, u: 1, peak: null, w: 0, l: 0, placed: 0, streak: 0, hist: [], seasonPeak: null });
  if (!Array.isArray(m.hist)) m.hist = [];
  return m;
}

/** caps for everything that grows */
const LIMITS = { log: 25, hist: 30, h2h: 80, duo: 50, seasons: 12, rewards: 40, passed: 120, invites: 3 };
function pruneUser(u) {
  if (u.log.length > LIMITS.log) u.log.length = LIMITS.log;
  for (const m of Object.values(u.modes)) if (m && Array.isArray(m.hist) && m.hist.length > LIMITS.hist) m.hist.length = LIMITS.hist;
  const trimMap = (obj, max) => {
    const keys = Object.keys(obj);
    if (keys.length <= max) return obj;
    const keep = keys.sort((a, b) => obj[b][0] + obj[b][1] - (obj[a][0] + obj[a][1])).slice(0, max);
    const out = {};
    for (const k of keep) out[k] = obj[k];
    return out;
  };
  u.h2h = trimMap(u.h2h, LIMITS.h2h);
  u.duo = trimMap(u.duo, LIMITS.duo);
  if (u.seasons.length > LIMITS.seasons) u.seasons.length = LIMITS.seasons;
  if (u.rewards.length > LIMITS.rewards) u.rewards.length = LIMITS.rewards;
  const passed = Object.keys(u.passed);
  if (passed.length > LIMITS.passed) for (const k of passed.slice(0, passed.length - LIMITS.passed)) delete u.passed[k];
  if (u.invites.length > LIMITS.invites) u.invites.length = LIMITS.invites;
  const pals = Object.keys(u.pals || {});
  if (pals.length > PARTY.pals) {
    const keep = new Set(pals.sort((a, b) => (u.pals[b].g || 0) - (u.pals[a].g || 0)).slice(0, PARTY.pals));
    for (const k of pals) if (!keep.has(k)) delete u.pals[k];
  }
  return u;
}

/**
 * The win streak bonus (every mode, once placed): from the third win in a row a little extra MMR, growing with the
 * streak up to a cap. "normal": +1 on the 3rd win, +2 on the 4th, +3 on the 5th, +4 from the 6th on; "light": +1 on
 * the 3rd and 4th, +2 from the 5th on; "off": none. winsBefore: the wins in a row before this game.
 */
const STREAK_BONUS = { off: 0, light: 2, normal: 4 };
function streakBonus(winsBefore, level) {
  const cap = STREAK_BONUS[level] == null ? STREAK_BONUS.normal : STREAK_BONUS[level];
  const n = Math.max(0, Number(winsBefore) || 0) + 1;
  if (!cap || n < 3) return 0;
  return Math.min(cap, level === "light" ? Math.floor((n - 1) / 2) : n - 2);
}
/** the bonus the next win of a mode brings (0 before the placements are done or without a streak) */
function nextStreakBonus(u, mode, placements, level) {
  const m = u && u.modes && u.modes[mode];
  if (!m || !R.placement(m.placed, placements).done) return 0;
  return streakBonus(m.streak > 0 ? m.streak : 0, level);
}

/**
 * Apply one of the user's games to his data: MMR change (his own K), the win streak bonus, streaks, placements, peak.
 * Returns { delta, bonus, before, after, placedNow (placements just finished), rankBefore, rankAfter }.
 */
function applyUserGame(u, mode, { won, teamMmr, oppMmr, placements, air, streak, rewardWins }) {
  const m = userMode(u, mode);
  const before = m.mmr;
  // near the top (rating.topAir): smaller gains, bigger losses
  const mul = air ? (won ? air.gain : air.loss) : 1;
  const d = R.delta(teamMmr, oppMmr, won, m.u, mode, mul);
  // a win on a streak: the bonus on top (only once placed)
  const bonus = won && R.placement(m.placed, placements).done ? streakBonus(m.streak > 0 ? m.streak : 0, streak) : 0;
  m.mmr = Math.round(R.clamp(before + d + bonus, R.RULES.minMmr, R.RULES.maxMmr));
  m.u = R.afterGame(m.u);
  if (won) m.w++;
  else m.l++;
  m.streak = won ? Math.max(1, (m.streak > 0 ? m.streak : 0) + 1) : Math.min(-1, (m.streak < 0 ? m.streak : 0) - 1);
  m.hist.unshift(won ? 1 : 0);
  const wasPlaced = R.placement(m.placed, placements).done;
  m.placed = (m.placed || 0) + 1;
  const placedNow = !wasPlaced && R.placement(m.placed, placements).done;
  if (R.placement(m.placed, placements).done) {
    m.peak = Math.max(m.peak == null ? m.mmr : m.peak, m.mmr);
    m.seasonPeak = Math.max(m.seasonPeak == null ? m.mmr : m.seasonPeak, m.mmr);
  }
  // a win once placed counts for the season reward level at the rank it came at (placement wins do not: unranked)
  const rewardLevel = won && wasPlaced ? rewardWin(u, R.rankOf(before, mode).i, rewardWins) : null;
  pruneUser(u);
  return { delta: m.mmr - before, bonus, rewardLevel, before, after: m.mmr, placedNow, rankBefore: R.rankOf(before, mode), rankAfter: R.rankOf(m.mmr, mode) };
}

/** the user's entry for a ladder (only once placed) */
function userEntry(u, mode, placements) {
  const m = u.modes[mode];
  if (!m || m.mmr == null || !R.placement(m.placed, placements).done) return null;
  return { key: "u", kind: "u", id: null, mmr: m.mmr, peak: m.peak, trend: 0, u: m.u, games: m.w + m.l };
}

/**
 * The season end for the user: history entry, rewards, soft reset with new placements. Like Rocket League the
 * season reward is the reward level reached (one for all modes); the final ranks go into the history, a final
 * place in the top 100 of a mode is a reward of its own.
 */
function userSeasonEnd(u, season, positions, placements, top, reset = true) {
  const entry = { s: season, m: {}, rewards: [] };
  const lvl = rewardOf(u);
  if (lvl.level >= 0) entry.rewards.push({ s: season, kind: "level", level: lvl.level, tier: rewardTier(lvl.level) });
  for (const mode of R.MODES) {
    const m = u.modes[mode];
    if (!m || m.mmr == null) continue;
    const placed = R.placement(m.placed, placements).done;
    const r = R.rankOf(m.mmr, mode);
    const pos = positions && positions[mode] ? positions[mode] : null;
    entry.m[mode] = [m.mmr, m.seasonPeak == null ? m.mmr : m.seasonPeak, placed ? r.i : -1, placed ? pos : null, m.w, m.l];
    if (placed && pos && pos <= 100) entry.rewards.push({ s: season, kind: pos === 1 ? "no1" : pos <= 10 ? "top10" : "top100", mode, pos });
    if (reset !== false) m.mmr = R.softReset(m.mmr, mode, top);
    m.u = Math.max(m.u, R.RULES.uSeason);
    m.placed = 0;
    m.w = 0;
    m.l = 0;
    m.streak = 0;
    m.seasonPeak = null;
  }
  entry.level = lvl.level;
  u.reward = { level: -1, wins: 0 };
  u.seasons.unshift(entry);
  u.rewards.unshift(...entry.rewards);
  u.passed = {};
  pruneUser(u);
  return entry;
}

module.exports = {
  REGIONS,
  REGION_SHARE,
  SIZES,
  GAMES_PER_DAY,
  STORE_VERSION,
  MODE_W,
  RND_HEAD,
  denseOf,
  hash,
  rng,
  h01,
  gauss,
  FORM,
  matchForm,
  spreadOf,
  dayNo,
  isoOf,
  isDate,
  addDays,
  daysBetween,
  tagFor,
  rude,
  cleanTags,
  proActivity,
  proModeOffset,
  setProMmr,
  soloFromCareer,
  setSolo,
  fillProModes,
  SOLO_MAX,
  randomSkill,
  soloOf,
  modeOf,
  setMode,
  randomOf,
  ageOf,
  emptyWorld,
  pack,
  unpack,
  anchor,
  seedPro,
  seedWorld,
  syncPros,
  topFloor,
  topCeiling,
  makeRandom,
  activeFor,
  proSkill,
  simulateDay,
  snapshotTrend,
  seasonReset,
  seasonCycle,
  seasonEndAfter,
  SEASON_DAYS,
  REWARD,
  rewardGroup,
  rewardTier,
  rewardOf,
  rewardWin,
  writeHall,
  ladder,
  isIn,
  findRandom,
  isReal,
  applyReal,
  clearReal,
  statsOf,
  promoteRandom,
  nearby,
  anonymous,
  makeMatch,
  setTop,
  toWorld,
  fromWorld,
  CREATOR_CHANCE,
  CREATOR_GAP_DAYS,
  creatorMmr,
  withCreator,
  simulateGame,
  simChance,
  fameTier,
  dailyFame,
  milestoneFame,
  grindCost,
  moodAfter,
  form,
  coachWeek,
  mateRelation,
  PARTY,
  partyAnswer,
  REMATCH_AFTER,
  rematchChance,
  partyRelation,
  partyLeaves,
  chemForm,
  partyMmr,
  teamMmr,
  sideMmr,
  rankGap,
  tiltForm,
  palChance,
  scrimFormat,
  simulateSeries,
  newUser,
  userMode,
  pruneUser,
  applyUserGame,
  STREAK_BONUS,
  streakBonus,
  nextStreakBonus,
  userEntry,
  userSeasonEnd,
  LIMITS,
};
