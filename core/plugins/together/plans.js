// @ts-check
"use strict";

/**
 * What the people of a club decide and want together (club.js is what they do together):
 *
 *   meeting   before a match everybody says how to play it. Every club has a habit; a plan that answers it helps the
 *             whole team, a wrong one costs a little, and a team that agrees plays it better.
 *   goal      one goal for the next weeks, chosen together, reached together, with something in it for everybody.
 *   duo       what two people have behind them: matches, wins, goals, sessions. Round numbers are a moment.
 *   follow    somebody moves to another club: the friends they leave behind are asked whether they come along.
 *   camp      a training camp everybody chips in for.
 *
 * It all lies in the club's book (club.js book()), so it travels with the world. Pure: time and chance are given in.
 */

const C = require("./club");

const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => Math.max(lo, Math.min(hi, v));
const keyOf = (/** @type {number} */ a, /** @type {number} */ b) => (Number(a) < Number(b) ? `${a}-${b}` : `${b}-${a}`);
const daysBetween = (/** @type {string} */ a, /** @type {string} */ b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/** a number from a text, the same on every PC */
function hash(/** @type {string} */ s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/** the vote of most; a draw goes to what was said first @param {Record<string, any>} votes @param {any[]} order who said something, first to last */
function most(votes, order) {
  /** @type {Map<any, number>} */ const n = new Map();
  for (const pid of order) if (votes[pid] != null) n.set(votes[pid], (n.get(votes[pid]) || 0) + 1);
  let best = null;
  for (const [what, c] of n) if (best == null || c > /** @type {number} */ (n.get(best))) best = what;
  return best;
}

// ------------------------------------------------------------------ the meeting

const PLANS = ["attack", "control", "counter"];
/** what each one is good against: pressure before a slow team settles, patience against one that waits, breaks against one that rushes */
const BEATS = /** @type {Record<string, string>} */ ({ attack: "control", control: "counter", counter: "attack" });
const against = (/** @type {string} */ habit) => PLANS.find((p) => BEATS[p] === habit) || PLANS[0];

/** how a club usually plays; it changes from season to season */
const habitOf = (/** @type {number} */ team, /** @type {number} */ season) => PLANS[hash(`habit:${team}:${season || 1}`) % 3];
/** how it plays this one match: three times out of four its habit */
function playsOf(/** @type {number} */ team, /** @type {number} */ season, /** @type {number} */ match) {
  const habit = habitOf(team, season);
  const x = hash(`plays:${team}:${match}`) % 8;
  return x < 6 ? habit : PLANS[(PLANS.indexOf(habit) + (x === 6 ? 1 : 2)) % 3];
}

/** somebody says how to play a match @returns {any} the meeting, null when it is nothing one can say */
function propose(/** @type {any} */ bk, /** @type {{ id: number, team: number, opp: number, season: number, date: string }} */ f, /** @type {number} */ pid, /** @type {string} */ plan) {
  if (!PLANS.includes(plan)) return null;
  bk.plans = bk.plans || {};
  const key = `${f.id}:${f.team}`;
  const m = (bk.plans[key] = bk.plans[key] || { id: f.id, team: f.team, opp: f.opp, date: f.date, season: f.season, votes: {}, order: [] });
  m.votes[pid] = plan;
  if (!m.order.includes(pid)) m.order.push(pid);
  m.plan = most(m.votes, m.order);
  // only the last matches are of any use
  const keys = Object.keys(bk.plans).sort((a, b) => String(bk.plans[a].date).localeCompare(String(bk.plans[b].date)));
  for (const k of keys.slice(0, Math.max(0, keys.length - 80))) delete bk.plans[k];
  return m;
}
const meetingOf = (/** @type {any} */ bk, /** @type {number} */ id, /** @type {number} */ team) => (bk && bk.plans && bk.plans[`${id}:${team}`]) || null;
/** everybody who said something wants the same */
const united = (/** @type {any} */ m) => !!m && m.order.length > 1 && m.order.every((/** @type {number} */ pid) => m.votes[pid] === m.plan);
/** "good", "even" or "bad" against how the other side plays this match */
function fits(/** @type {any} */ m) {
  if (!m || !m.plan) return "even";
  const them = playsOf(m.opp, m.season, m.id);
  return BEATS[m.plan] === them ? "good" : BEATS[them] === m.plan ? "bad" : "even";
}
/** what it is worth for each player of the team, in rating points */
function planRating(/** @type {any} */ m) {
  if (!m || !m.plan) return 0;
  const f = fits(m);
  return (f === "good" ? 2 : f === "bad" ? -1 : 0.5) + (united(m) ? 0.5 : 0);
}

// ------------------------------------------------------------------ the goal

/** kinds of goals, with how much of them for each step up */
const GOALS = /** @type {Record<string, number[]>} */ ({ wins: [6, 10, 15, 20, 30], row: [3, 4, 5, 6, 8], training: [8, 12, 16, 20, 25] });
/** the three a club can choose from now: they grow with what it has reached already */
function options(/** @type {any} */ bk, /** @type {number} */ team) {
  const step = Math.min(4, Number((bk.reached || {})[team]) || 0);
  return Object.keys(GOALS).map((kind) => ({ kind, n: GOALS[kind][step] }));
}
const goalOf = (/** @type {any} */ bk, /** @type {number} */ team) => ((bk && bk.goals) || {})[team] || null;

/** somebody says which goal; it stands once everybody who is here has said so @param {any} bk @param {number} team @param {number} pid @param {string} kind @param {number[]} here @param {string} date */
function aim(bk, team, pid, kind, here, date) {
  if (!GOALS[kind]) return null;
  bk.goals = bk.goals || {};
  let g = bk.goals[team];
  if (g && g.kind && !g.done) return null; // one after the other
  if (!g || g.done) g = bk.goals[team] = { id: `${date}:${team}:${Number((bk.reached || {})[team]) || 0}`, votes: {}, order: [], options: options(bk, team), at: 0 };
  g.votes[pid] = kind;
  if (!g.order.includes(pid)) g.order.push(pid);
  if (here.every((id) => g.votes[id] != null)) settleGoal(g, date);
  return g;
}
function settleGoal(/** @type {any} */ g, /** @type {string} */ date) {
  g.kind = most(g.votes, g.order);
  g.n = (g.options.find((/** @type {any} */ o) => o.kind === g.kind) || { n: 5 }).n;
  g.since = date;
  g.at = 0;
}
/** something happened that may count: { won } a match of theirs, { trained } a session @returns {any} the goal when it was reached just now */
function count(/** @type {any} */ bk, /** @type {number} */ team, /** @type {{ won?: boolean, trained?: boolean }} */ x, /** @type {string} */ date) {
  const g = goalOf(bk, team);
  if (!g || !g.kind || g.done) return null;
  if (g.kind === "wins" && x.won) g.at++;
  else if (g.kind === "row" && x.won != null) g.at = x.won ? g.at + 1 : 0;
  else if (g.kind === "training" && x.trained) g.at++;
  if (g.at < g.n) return null;
  g.done = date;
  bk.reached = bk.reached || {};
  bk.reached[team] = (Number(bk.reached[team]) || 0) + 1;
  return g;
}
/** what is in it for each of them: some weeks of their wage, and people who talk about them */
const prize = (/** @type {any} */ g, /** @type {number} */ wage) => {
  const step = Math.max(0, GOALS[g.kind].indexOf(g.n));
  return { money: Math.round(Math.max(500, (Number(wage) || 0) * (1 + step * 0.5)) / 50) * 50, fans: 0.03 + step * 0.01 };
};

// ------------------------------------------------------------------ two people

const MILES = { matches: [1, 10, 25, 50, 100, 200, 300, 500], wins: [10, 25, 50, 100, 200] };
const duoOf = (/** @type {any} */ bk, /** @type {number} */ a, /** @type {number} */ b) => {
  const d = ((bk && bk.duo) || {})[keyOf(a, b)];
  return d ? { matches: d[0], wins: d[1], goals: d[2], assists: d[3], trainings: d[4] } : { matches: 0, wins: 0, goals: 0, assists: 0, trainings: 0 };
};
const row = (/** @type {any} */ bk, /** @type {number} */ a, /** @type {number} */ b) => {
  bk.duo = bk.duo || {};
  return (bk.duo[keyOf(a, b)] = bk.duo[keyOf(a, b)] || [0, 0, 0, 0, 0]);
};
const pairs = (/** @type {number[]} */ ids) => ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b]));

/** a match two or more people played side by side @param {any} bk @param {any} k the locker room (club.js) @param {Set<number>} people @returns {{ a: number, b: number, what: string, n: number }[]} round numbers they reached */
function played(bk, k, people) {
  const rows = k.rows.filter((/** @type {any} */ r) => people.has(Number(r.id)));
  const out = [];
  for (const [a, b] of pairs(rows.map((/** @type {any} */ r) => Number(r.id)))) {
    const d = row(bk, a, b);
    const [x, y] = [a, b].map((id) => rows.find((/** @type {any} */ r) => Number(r.id) === id));
    d[0]++;
    if (k.won) d[1]++;
    d[2] += x.g + y.g;
    d[3] += x.a + y.a;
    if (MILES.matches.includes(d[0])) out.push({ a, b, what: "matches", n: d[0] });
    if (k.won && MILES.wins.includes(d[1])) out.push({ a, b, what: "wins", n: d[1] });
  }
  return out;
}
function trained(/** @type {any} */ bk, /** @type {number[]} */ people) {
  for (const [a, b] of pairs(people)) row(bk, a, b)[4]++;
}

// ------------------------------------------------------------------ to another club, together

const FOLLOW_DAYS = 14;
/** somebody has moved: the friends at the old club are asked @param {any} bk @param {number} pid @param {number} from @param {number} to @param {number[]} left @param {string} date */
function moved(bk, pid, from, to, left, date) {
  bk.follow = bk.follow || {};
  delete bk.follow[pid];
  for (const id of left) if (id !== pid) bk.follow[id] = { by: pid, from, to, date };
}
/** the open question for somebody, null when it is none (any more) @param {any} bk @param {number} pid @param {(pid: number) => number} teamOf @param {string} date */
function followOf(bk, pid, teamOf, date) {
  const f = ((bk && bk.follow) || {})[pid];
  if (!f || teamOf(pid) !== f.from || teamOf(f.by) !== f.to || daysBetween(f.date, date) > FOLLOW_DAYS) return null;
  return { ...f, left: FOLLOW_DAYS - daysBetween(f.date, date) };
}
function answered(/** @type {any} */ bk, /** @type {number} */ pid) {
  if (bk.follow) delete bk.follow[pid];
}

// ------------------------------------------------------------------ the camp

/** days away; what it costs in weekly wages of who asks (at least min); what it gives, and two weeks on */
const CAMPS = /** @type {Record<string, { days: number, weeks: number, min: number, rating: number, xp: number, bond: number }>} */ ({
  club: { days: 3, weeks: 1.5, min: 900, rating: 0.6, xp: 40, bond: 3 },
  sea: { days: 5, weeks: 4, min: 3600, rating: 1.2, xp: 90, bond: 6 },
  far: { days: 7, weeks: 9, min: 9000, rating: 2, xp: 160, bond: 10 },
});
const CAMP_AFTER = 14;
const CAMP_REST = 45;
const CAMP_WAIT = 5;
const costOf = (/** @type {string} */ kind, /** @type {number} */ wage) => Math.round(Math.max(CAMPS[kind].min, (Number(wage) || 0) * CAMPS[kind].weeks) / 30) * 30;
const campOf = (/** @type {any} */ bk, /** @type {number} */ team) => ((bk && bk.camps) || {})[team] || null;
/** may this club go to a camp now? "" or why not @param {any} bk @param {number} team @param {string} kind @param {string} date @param {string[]} matches dates of its next matches */
function campBlock(bk, team, kind, date, matches) {
  const c = campOf(bk, team);
  if (!CAMPS[kind]) return "kind";
  if (c && (c.phase === "ask" || c.phase === "on")) return "open";
  if (c && c.phase === "done" && daysBetween(c.until, date) < CAMP_REST) return "rest";
  return matches.some((d) => daysBetween(date, d) >= 0 && daysBetween(date, d) <= CAMPS[kind].days) ? "match" : "";
}
/** somebody plans it and pays the first part; everybody here is asked for the same @param {any} bk @param {{ team: number, kind: string, by: number, wage: number, people: number[], date: string }} o */
function planCamp(bk, o) {
  const cost = costOf(o.kind, o.wage);
  const asked = [...new Set([o.by, ...o.people])];
  bk.camps = bk.camps || {};
  const c = (bk.camps[o.team] = { id: `${o.date}:${o.team}`, team: o.team, kind: o.kind, by: o.by, date: o.date, cost, part: Math.ceil(cost / asked.length), asked, paid: /** @type {Record<string, number>} */ ({}), no: /** @type {number[]} */ ([]), phase: "ask" });
  chip(c, o.by, c.part);
  return c;
}
const paidOf = (/** @type {any} */ c) => Object.values(c.paid).reduce((/** @type {number} */ n, /** @type {any} */ v) => n + Number(v), 0);
/** what is still to be paid */
const openOf = (/** @type {any} */ c) => Math.max(0, c.cost - paidOf(c));
/** somebody gives something; never more than is missing @returns {number} what was taken */
function chip(/** @type {any} */ c, /** @type {number} */ pid, /** @type {number} */ n) {
  if (!c || c.phase !== "ask") return 0;
  const give = Math.min(openOf(c), Math.max(0, Math.round(Number(n) || 0)));
  if (!give) return 0;
  c.paid[pid] = (Number(c.paid[pid]) || 0) + give;
  c.no = c.no.filter((/** @type {number} */ x) => x !== pid);
  return give;
}
/** it is paid: off they go @param {any} c @param {string} date @param {(d: string, n: number) => string} addDays */
function leaveFor(c, date, addDays) {
  if (!c || c.phase !== "ask" || openOf(c) > 0) return false;
  c.phase = "on";
  c.from = date;
  c.until = addDays(date, CAMPS[c.kind].days);
  return true;
}
/** a day passed @returns {"done"|"off"|""} what became of it */
function campDay(/** @type {any} */ c, /** @type {string} */ date) {
  if (!c) return "";
  if (c.phase === "ask" && daysBetween(c.date, date) >= CAMP_WAIT) return (c.phase = "off"), "off";
  if (c.phase === "on" && date >= c.until) return (c.phase = "done"), "done";
  return "";
}
/** what a camp still gives each player of the club, in rating points: all of it for a week, then less */
function campRating(/** @type {any} */ c, /** @type {string} */ date) {
  if (!c || c.phase !== "done") return 0;
  const n = daysBetween(c.until, date);
  if (n < 0 || n > CAMP_AFTER) return 0;
  return Math.round(CAMPS[c.kind].rating * clamp((CAMP_AFTER + 1 - n) / 8, 0, 1) * 10) / 10;
}
/** the squad comes closer on every day of it */
const campBond = (/** @type {any} */ bk, /** @type {any} */ c, /** @type {number[]} */ squad) => C.closerAll(bk, squad, CAMPS[c.kind].bond / CAMPS[c.kind].days);

module.exports = {
  PLANS, BEATS, against, habitOf, playsOf, propose, meetingOf, united, fits, planRating,
  GOALS, options, goalOf, aim, settleGoal, count, prize,
  MILES, duoOf, played, trained,
  FOLLOW_DAYS, moved, followOf, answered,
  CAMPS, CAMP_REST, CAMP_AFTER, costOf, campOf, campBlock, planCamp, paidOf, openOf, chip, leaveFor, campDay, campRating, campBond,
};
