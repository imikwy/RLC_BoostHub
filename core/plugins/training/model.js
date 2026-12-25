"use strict";

/**
 * Training: the numbers and rules, without the game or the core (main.js wires them up, test/training.test.js
 * checks them).
 *
 * Three ways to train, one day's limit:
 *   - free play: every 5 minutes of real play (the car moving, the ball touched) gives a little XP;
 *   - Heatseeker against a bot: a match of Rocket League's own Heatseeker mode, graded by the score;
 *   - the club's weekly drill (the game's own): unchanged, but every result goes into a record book, a personal
 *     best gives a little more, and good grades open the next drill without paying for it.
 * Free play and Heatseeker share the day's XP limit, so half an hour a day is worth it and more is not.
 */

// ------------------------------------------------------------------ dates

const DAY = 86400000;
const toMs = (/** @type {string} */ d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const isDate = (/** @type {any} */ d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d);
function addDays(/** @type {string} */ d, /** @type {number} */ n) {
  return new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);
}
function daysBetween(/** @type {string} */ a, /** @type {string} */ b) {
  return Math.round((toMs(b) - toMs(a)) / DAY);
}
/** the Monday of a date's week (the game's weeks start on Monday too) */
function weekKey(/** @type {string} */ d) {
  const dow = new Date(toMs(d)).getUTCDay(); // 0 Sunday
  return addDays(d, -((dow + 6) % 7));
}

const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => Math.max(lo, Math.min(hi, v));
const num = (/** @type {any} */ v) => typeof v === "number" && isFinite(v);

// ------------------------------------------------------------------ the rules

const RULES = {
  /** free play: one block is this much real play */
  blockMs: 5 * 60 * 1000,
  /** ... with at least this many touches of the ball (standing in a corner does not count) */
  blockTouches: 12,
  /** XP of one block, and with many touches (12+ a minute: juggling, dribbling, shooting all the time) */
  blockXp: 30,
  busyPerMinute: 12,
  busyBonus: 0.2,
  /** the day's limit of free play and Heatseeker together (6 blocks = 30 minutes) */
  dayCap: 180,
  /** load (fatigue) per block and per Heatseeker match */
  blockFatigue: 1,
  heatFatigue: 3,
  /** days in a row with training: +5 % a day from the second, at most +20 % */
  streakStep: 0.05,
  streakMax: 0.2,
  /** the club drill: a personal best on a map, the first time on a map */
  pbBonus: 0.2,
  firstBonus: 0.1,
  /** points that open the next drill: A 3, B 2, C 1; 3 open one */
  unlockAt: 3,
};

/** the setting "XP from training" */
const SCALE = { low: 0.6, normal: 1, high: 1.5 };

// ------------------------------------------------------------------ the day

/** the day's record: { date, xp, blocks, heat } (a new one when the date moved on) */
function dayOf(/** @type {any} */ day, /** @type {string} */ date) {
  return day && day.date === date ? day : { date, xp: 0, blocks: 0, heat: 0 };
}

/** what is left of the day's limit */
function room(/** @type {any} */ day, /** @type {number} */ scale = 1) {
  return Math.max(0, Math.round(RULES.dayCap * scale) - (Number(day && day.xp) || 0));
}

/** days in a row with training up to `date` (a gap of more than one day ends the streak) */
function streak(/** @type {any} */ s, /** @type {string} */ date) {
  if (!s || !isDate(s.last)) return 0;
  const gap = daysBetween(s.last, date);
  return gap <= 1 ? Number(s.days) || 0 : 0;
}

/** the streak after training on `date` */
function trainedOn(/** @type {any} */ s, /** @type {string} */ date) {
  const cur = s && isDate(s.last) ? s : { last: null, days: 0, best: 0 };
  if (cur.last === date) return cur;
  const gap = cur.last ? daysBetween(cur.last, date) : 99;
  const days = gap === 1 ? (Number(cur.days) || 0) + 1 : 1;
  return { last: date, days, best: Math.max(Number(cur.best) || 0, days) };
}

const streakBonus = (/** @type {number} */ days) => clamp((Math.max(1, days) - 1) * RULES.streakStep, 0, RULES.streakMax);

// ------------------------------------------------------------------ free play

/**
 * Free play from the BakkesMod plugin's running totals ({ touches, activeMs }, since the plugin loaded).
 * fp: { base: { touches, activeMs }, last: { touches, activeMs } } where the current block began and the last totals
 * seen. Returns the new fp and the blocks finished: [{ touches, minutes }].
 * A smaller total than before: the plugin (or Rocket League) started again, the block starts again from there.
 */
function freeplayStep(/** @type {any} */ fp, /** @type {any} */ totals) {
  const t = { touches: Math.max(0, Number(totals && totals.touches) || 0), activeMs: Math.max(0, Number(totals && totals.activeMs) || 0) };
  let base = fp && fp.base ? { ...fp.base } : { ...t };
  if (t.activeMs < base.activeMs || t.touches < base.touches) base = { ...t };
  const blocks = [];
  // one block at a time; the time over a block carries into the next one, the touches of a block stay in it
  while (t.activeMs - base.activeMs >= RULES.blockMs) {
    const touches = t.touches - base.touches;
    blocks.push({ touches, ok: touches >= RULES.blockTouches, minutes: RULES.blockMs / 60000 });
    base = { activeMs: base.activeMs + RULES.blockMs, touches: t.touches };
  }
  return { fp: { base, last: t }, blocks };
}

/** XP for a finished block: busy blocks a little more; nothing for a block without the ball */
function blockXp(/** @type {{ touches: number, ok: boolean, minutes: number }} */ b, /** @type {number} */ scale = 1) {
  if (!b || !b.ok) return 0;
  const perMin = b.touches / Math.max(1, b.minutes);
  return Math.round(RULES.blockXp * scale * (perMin >= RULES.busyPerMinute ? 1 + RULES.busyBonus : 1));
}

// ------------------------------------------------------------------ Heatseeker

/**
 * The bot, from easy to hard: BoostHub's own Heatseeker bot (rlbot/heatseeker_bot.py), made for the mode: it keeps
 * goal on the spot where the homing ball will cross its line and meets it in the air, challenges low balls and
 * takes kickoffs with a flip. The levels differ in reaction time, jump timing, positioning and boost.
 * (The hub's Nexto is trained on normal soccar and got lost in Heatseeker; the Psyonix bots stood about.)
 */
const HEAT_LEVELS = {
  easy: { bot: "boosthub", xp: 1 },
  medium: { bot: "boosthub", xp: 1.25 },
  hard: { bot: "boosthub", xp: 1.5 },
};
/** more drills after the club's weekly one: a share of the game's drill XP, within the day's limit */
const EXTRA_DRILL = 0.35;
const HEAT_ORDER = ["easy", "medium", "hard"];
const HEAT_XP = { A: 90, B: 70, C: 50, D: 35, F: 20 };

/** a Heatseeker match's grade from the goals: win by 3+ A, a win B, a draw C, lost by 1-2 D, else F */
function heatGrade(/** @type {number} */ forGoals, /** @type {number} */ against) {
  const d = (Number(forGoals) || 0) - (Number(against) || 0);
  return d >= 3 ? "A" : d >= 1 ? "B" : d === 0 ? "C" : d >= -2 ? "D" : "F";
}

function heatXp(/** @type {string} */ grade, /** @type {string} */ level, /** @type {number} */ scale = 1) {
  const l = HEAT_LEVELS[/** @type {keyof typeof HEAT_LEVELS} */ (level)] || HEAT_LEVELS.easy;
  return Math.round((HEAT_XP[/** @type {keyof typeof HEAT_XP} */ (grade)] || HEAT_XP.F) * l.xp * scale);
}

/** levels open: easy always; medium after a win on easy; hard after a win on medium */
function heatOpen(/** @type {any} */ rec) {
  const wins = (/** @type {string} */ l) => Number(rec && rec[l] && rec[l].wins) || 0;
  return { easy: true, medium: wins("easy") > 0, hard: wins("medium") > 0 };
}

/** the record of one level after a match: { played, wins, draws, losses, goals, against, bestMargin, best } */
function heatRecord(/** @type {any} */ old, /** @type {number} */ gf, /** @type {number} */ ga, /** @type {string} */ date) {
  const r = { played: 0, wins: 0, draws: 0, losses: 0, goals: 0, against: 0, bestMargin: null, best: null, ...(old || {}) };
  const margin = gf - ga;
  r.played++;
  if (margin > 0) r.wins++;
  else if (margin === 0) r.draws++;
  else r.losses++;
  r.goals += gf;
  r.against += ga;
  const pb = r.bestMargin == null || margin > r.bestMargin || (margin === r.bestMargin && r.best && gf > r.best.for);
  if (pb) {
    r.bestMargin = margin;
    r.best = { for: gf, against: ga, date };
  }
  return { record: r, pb: !!pb && r.played > 1 };
}

// ------------------------------------------------------------------ the club drill: records and unlocks

/** one drill result as the record book keeps it */
function drillEntry(/** @type {any} */ session, /** @type {any} */ result, /** @type {string} */ date) {
  const best = session && session.best && typeof session.best === "object" ? session.best : null;
  return {
    date,
    kind: String((session && session.kind) || ""),
    map: String((result && result.map) || (session && session.map) || ""),
    grade: String((result && result.grade) || (best && best.grade) || "F"),
    seconds: best && num(best.seconds) ? best.seconds : null,
    score: best && num(best.score) ? best.score : null,
    total: best && num(best.total) ? best.total : null,
    completed: !!(best && best.completed !== false),
  };
}

/** is `e` better than `old` (a higher score, or at the same score / without one, less time)? */
function better(/** @type {any} */ e, /** @type {any} */ old) {
  if (!e || !e.completed) return false;
  if (!old) return true;
  if (num(e.score) && num(old.score) && e.score !== old.score) return e.score > old.score;
  if (num(e.seconds) && num(old.seconds)) return e.seconds < old.seconds;
  return false;
}

/** what a drill result is to the record book before it is counted: first time on the map, a personal best, the old best */
function drillVerdict(/** @type {any} */ book, /** @type {any} */ e) {
  const m = book && e && book[e.map];
  if (!m || !m.best) return { first: true, pb: false, old: null };
  return { first: false, pb: better(e, m.best), old: m.best };
}

/** the record book after a result: per map { best, last: [5], runs } */
function recordDrill(/** @type {any} */ book, /** @type {any} */ e) {
  const b = { ...(book || {}) };
  const m = { best: null, last: [], runs: 0, ...(b[e.map] || {}) };
  m.runs = (Number(m.runs) || 0) + 1;
  m.last = [e, ...(m.last || [])].slice(0, 5);
  if (better(e, m.best)) m.best = e;
  b[e.map] = m;
  return b;
}

/** the training gain's factor for a drill result */
function drillBonus(/** @type {{ first: boolean, pb: boolean }} */ v) {
  return 1 + (v && v.pb ? RULES.pbBonus : 0) + (v && v.first ? RULES.firstBonus : 0);
}

const UNLOCK_POINTS = { A: 3, B: 2, C: 1 };

/**
 * Opening drills by playing: the next drill of `order` the user does not own yet opens when the points reach 3.
 * Returns { points, open: kind | null }.
 */
function unlockStep(/** @type {number} */ points, /** @type {string} */ grade, /** @type {string[]} */ order, /** @type {string[]} */ owned) {
  const next = (order || []).find((k) => !(owned || []).includes(k)) || null;
  if (!next) return { points: 0, open: null, next: null };
  const p = (Number(points) || 0) + (UNLOCK_POINTS[/** @type {keyof typeof UNLOCK_POINTS} */ (grade)] || 0);
  if (p >= RULES.unlockAt) return { points: 0, open: next, next };
  return { points: p, open: null, next };
}

// ------------------------------------------------------------------ the drill level

/** the levels of the game's drill maps, easiest first (every drill has one map of each) */
const DRILL_LEVELS = ["Easy", "Medium", "Hard"];
/** a level counts as mastered with one of these grades on its map */
const LEVEL_UP = ["A", "B"];

/** the better of two grades (either may be missing) */
function betterGrade(/** @type {any} */ a, /** @type {any} */ b) {
  const ra = GRADE_RANK[/** @type {keyof typeof GRADE_RANK} */ (a)] || 0;
  const rb = GRADE_RANK[/** @type {keyof typeof GRADE_RANK} */ (b)] || 0;
  return rb > ra ? b : ra ? a : null;
}

/**
 * The map level a drill suggests by the player's own results, the way a training pack's next difficulty is picked in
 * Rocket League: the easy map first, the next level once the one below was played at grade B or better.
 * `best`: level ("Easy" / "Medium" / "Hard") -> the best grade played on that level's map, or nothing.
 */
function drillLevel(/** @type {any} */ best) {
  let top = -1;
  DRILL_LEVELS.forEach((l, i) => {
    if (best && LEVEL_UP.includes(best[l])) top = i;
  });
  return DRILL_LEVELS[Math.min(top + 1, DRILL_LEVELS.length - 1)];
}

/** the grades, best first (as the game's own simulation orders them) */
const GRADES = ["A", "B", "C", "D", "F"];

/**
 * The grade a simulated drill gets at least on a map of `level`, by what the player has played himself in this drill:
 * a result on this level or a harder one counts as it is, one on an easier level one grade less per level.
 * `best` as for drillLevel. Null when he has not played the drill: then only the game's own roll is left.
 */
function simGrade(/** @type {any} */ best, /** @type {any} */ level) {
  const at = DRILL_LEVELS.indexOf(level);
  let top = null;
  DRILL_LEVELS.forEach((l, i) => {
    const g = GRADES.indexOf(best && best[l]);
    if (g < 0) return;
    const down = at < 0 ? 0 : Math.max(0, at - i);
    top = betterGrade(top, GRADES[Math.min(GRADES.length - 1, g + down)]);
  });
  return top;
}

// ------------------------------------------------------------------ the week's goals

/**
 * Three goals a week, the same for the same week: free play minutes, Heatseeker wins, the club drill's grade.
 * Each gives a little XP once (outside the day's limit: it is a reward for the week, not more grinding).
 */
const GOAL_XP = 40;
function weekGoals(/** @type {string} */ week, /** @type {number} */ seed = 0) {
  let h = seed >>> 0;
  for (const c of String(week)) h = (Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0) ^ (h >>> 13);
  const pick = (/** @type {any[]} */ a, /** @type {number} */ n) => a[(h >>> n) % a.length];
  return [
    { id: "freeplay", target: pick([30, 45, 60], 3) },
    { id: "heat", target: pick([1, 2, 3], 7) },
    { id: "drill", target: pick(["B", "B", "A"], 11) },
  ];
}

const GRADE_RANK = { A: 5, B: 4, C: 3, D: 2, F: 1 };
/** how far a goal is: { now, of, done } from the week's counters { freeplayMin, heatWins, drillGrade } */
function goalProgress(/** @type {any} */ g, /** @type {any} */ w) {
  const c = w || {};
  if (g.id === "freeplay") return { now: Math.min(g.target, Number(c.freeplayMin) || 0), of: g.target, done: (Number(c.freeplayMin) || 0) >= g.target };
  if (g.id === "heat") return { now: Math.min(g.target, Number(c.heatWins) || 0), of: g.target, done: (Number(c.heatWins) || 0) >= g.target };
  const have = GRADE_RANK[/** @type {keyof typeof GRADE_RANK} */ (c.drillGrade)] || 0;
  const want = GRADE_RANK[/** @type {keyof typeof GRADE_RANK} */ (g.target)] || 5;
  return { now: have >= want ? 1 : 0, of: 1, done: have >= want };
}

module.exports = {
  RULES,
  SCALE,
  HEAT_LEVELS,
  HEAT_ORDER,
  EXTRA_DRILL,
  HEAT_XP,
  GOAL_XP,
  UNLOCK_POINTS,
  addDays,
  daysBetween,
  weekKey,
  dayOf,
  room,
  streak,
  trainedOn,
  streakBonus,
  freeplayStep,
  blockXp,
  heatGrade,
  heatXp,
  heatOpen,
  heatRecord,
  drillEntry,
  better,
  drillVerdict,
  recordDrill,
  drillBonus,
  unlockStep,
  DRILL_LEVELS,
  betterGrade,
  drillLevel,
  GRADES,
  simGrade,
  weekGoals,
  goalProgress,
};
