// @ts-check
"use strict";

/**
 * The club as a place: what its people do together, and what that does to them. The same for one person with the
 * club's other players and for a hundred friends; people who are played by somebody only bring themselves along.
 *
 *   bonds     how well two players of a club know each other (0..100). Training and playing together lets it grow, time
 *             apart lets it fade. Two who know each other play better side by side: a little rating for the ones the
 *             game plays (bondRating).
 *   training  the squad's session of a day. Somebody calls it, the others come (or not), everybody adds to one goal.
 *   locker    the minutes after a match: who did what, everybody names their player of the match, a word to a mate.
 *   story     what these people went through together, for the career's own book.
 *
 * All pure; rand is given in.
 */

const FOCUS = ["passing", "attack", "defence"];
/** what a bond is called from which value on */
const LEVELS = [0, 20, 45, 70, 90];
/** kept of every club (with many clubs in one career a busy one must not push out the others) */
const STORY_CLUB = 30;
const STORY_MAX = 1200;
const CALL_MS = 45 * 1000;
const LOCKER_MS = 60 * 1000;
/** one session's goal for each person who is played by somebody (training XP of a normal block is 30) */
const SHARE = 60;

const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => Math.max(lo, Math.min(hi, v));
const keyOf = (/** @type {number} */ a, /** @type {number} */ b) => (Number(a) < Number(b) ? `${a}-${b}` : `${b}-${a}`);
const round1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;

/** an empty book (kept in the world, so everybody has the same) */
const book = () => ({ bonds: {}, story: [], trained: {} });

const bond = (/** @type {any} */ bk, /** @type {number} */ a, /** @type {number} */ b) => Number((bk.bonds || {})[keyOf(a, b)]) || 0;
const level = (/** @type {number} */ v) => LEVELS.reduce((n, from, i) => (v >= from ? i : n), 0);

/** two people come closer: less and less the better they know each other @returns {number} the new level, or -1 when it stayed */
function closer(/** @type {any} */ bk, /** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ by) {
  if (a === b) return -1;
  const k = keyOf(a, b);
  const was = Number(bk.bonds[k]) || 0;
  const now = round1(clamp(was + (by > 0 ? by * (1 - was / 125) : by), 0, 100));
  if (now <= 0) delete bk.bonds[k];
  else bk.bonds[k] = now;
  return level(now) !== level(was) ? level(now) : -1;
}

/** everybody with everybody @returns {{ a: number, b: number, level: number }[]} who reached something new */
function closerAll(/** @type {any} */ bk, /** @type {number[]} */ ids, /** @type {number} */ by) {
  const up = [];
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const l = closer(bk, ids[i], ids[j], by);
      if (l > 0 && by > 0) up.push({ a: ids[i], b: ids[j], level: l });
    }
  return up;
}

/** a day passed: what is not lived fades, slowly, never below what they once were (half of it) */
function fade(/** @type {any} */ bk, /** @type {(a: number, b: number) => boolean} */ mates) {
  for (const k of Object.keys(bk.bonds)) {
    const [a, b] = k.split("-").map(Number);
    const v = bk.bonds[k];
    const by = mates(a, b) ? 0.05 : 0.12;
    if (v > 8) bk.bonds[k] = round1(Math.max(8, v - by) * 10) / 10;
  }
}

/** what the bonds inside a line-up are worth for one of its players, in rating points (0..2) */
function bondRating(/** @type {any} */ bk, /** @type {number} */ pid, /** @type {number[]} */ line) {
  const others = line.filter((id) => Number(id) !== Number(pid));
  if (!others.length) return 0;
  const mean = others.reduce((n, id) => n + bond(bk, pid, id), 0) / others.length;
  return round1(clamp((mean - 15) / 85, 0, 1) * 2);
}

/** matches, wins and trainings of everybody, counted for good (the story only keeps the last ones): pid -> [matches, wins, trainings] */
function tally(/** @type {any} */ bk, /** @type {any} */ m) {
  if (!bk.count) {
    // a book from before the count: what its story still knows
    bk.count = {};
    for (const x of bk.story) tally(bk, x);
  }
  if (m.kind !== "match" && m.kind !== "training") return;
  for (const id of m.who) {
    const c = (bk.count[id] = bk.count[id] || [0, 0, 0]);
    if (m.kind === "training") c[2]++;
    else if ((c[0]++, m.data && m.data.us > m.data.them)) c[1]++;
  }
}

/** something they went through together, newest first */
function tell(/** @type {any} */ bk, /** @type {{ date: string, kind: string, who: number[], team?: number, data?: any }} */ m) {
  const x = { ...m, who: m.who.slice(0, 8) };
  tally(bk, x);
  bk.story.unshift(x);
  let n = 0;
  if (m.team != null) bk.story = bk.story.filter((/** @type {any} */ x) => x.team !== m.team || ++n <= STORY_CLUB);
  if (bk.story.length > STORY_MAX) bk.story.length = STORY_MAX;
}

/** what somebody has behind them with these people @returns {{ matches: number, won: number, trainings: number, best: { id: number, bond: number } | null }} */
function sum(/** @type {any} */ bk, /** @type {number} */ me) {
  if (!bk.count) tally(bk, { who: [] });
  const [matches, won, trainings] = bk.count[me] || [0, 0, 0];
  let best = null;
  for (const [k, v] of Object.entries(bk.bonds)) {
    const [a, b] = k.split("-").map(Number);
    if ((a === me || b === me) && (!best || Number(v) > best.bond)) best = { id: a === me ? b : a, bond: Number(v) };
  }
  return { matches, won, trainings, best };
}

// ------------------------------------------------------------------ the squad's training

/**
 * Who comes to a session: everybody who is played by somebody and here is asked; the club's other players come on their
 * own, unless they are not fit, or in no mood at all.
 * @param {any[]} squad the club's players @param {Set<number>} people played by somebody
 */
const comes = (squad, people) => squad.filter((p) => p && !p.retired && !people.has(Number(p.id)) && !p.absence && !p.refusing && (p.morale == null || p.morale > 15)).map((p) => Number(p.id));

/** @param {{ by: number, team: number, date: string, focus: string, people: number[], squad: number[], now: number }} o people: who is asked */
function call(o) {
  return {
    id: `${o.date}:${o.team}`,
    date: o.date,
    team: o.team,
    by: o.by,
    focus: FOCUS.includes(o.focus) ? o.focus : FOCUS[0],
    phase: "call",
    asked: o.people.slice(),
    in: [o.by],
    no: /** @type {number[]} */ ([]),
    squad: o.squad.slice(0, 8),
    until: o.now + CALL_MS,
    got: /** @type {Record<string, number>} */ ({}),
    goal: 0,
  };
}

/** a yes or no to the call @returns {boolean} everybody has answered */
function answer(/** @type {any} */ t, /** @type {number} */ pid, /** @type {boolean} */ yes) {
  if (t.phase === "done" || !t.asked.includes(pid)) return false;
  t.in = t.in.filter((/** @type {number} */ x) => x !== pid);
  t.no = t.no.filter((/** @type {number} */ x) => x !== pid);
  (yes ? t.in : t.no).push(pid);
  if (t.phase === "on" && yes) t.goal = goalOf(t);
  return t.in.length + t.no.length >= t.asked.length;
}

/** the club's other players do a third of a person's part each */
const AI_PART = 1 / 3;
const goalOf = (/** @type {any} */ t) => Math.max(1, t.in.length) * SHARE + Math.round(t.squad.length * SHARE * AI_PART);

function start(/** @type {any} */ t, /** @type {number} */ now) {
  t.phase = "on";
  t.from = now;
  t.goal = goalOf(t);
}

/** somebody added to it (training XP of theirs, or a part of a quick session) @returns {boolean} the goal is reached */
function add(/** @type {any} */ t, /** @type {number} */ pid, /** @type {number} */ n) {
  if (t.phase !== "on" || !t.in.includes(pid) || !(n > 0)) return false;
  // nobody carries a session alone: one person counts for two shares at most
  const had = t.got[pid] || 0;
  t.got[pid] = Math.min(SHARE * 2, had + Math.round(n));
  // the squad works along: the harder the people do, the more they give (some a little more than others)
  const by = ((t.got[pid] - had) * AI_PART) / Math.max(1, t.in.length);
  for (const id of t.squad) t.got[id] = round1(Math.min(SHARE * 0.6, (t.got[id] || 0) + by * (0.8 + (Number(id) % 5) / 10)));
  return total(t) >= t.goal;
}
const total = (/** @type {any} */ t) => Math.round(Object.values(t.got).reduce((/** @type {number} */ n, /** @type {any} */ v) => n + Number(v), 0));

/**
 * The session is over: what it gave.
 * @returns {{ share: number, xp: number, mvp: number|null, up: { a: number, b: number, level: number }[] }} xp: extra XP for everybody who was there
 */
function finish(/** @type {any} */ bk, /** @type {any} */ t) {
  const share = clamp(total(t) / Math.max(1, t.goal), 0, 1);
  t.phase = "done";
  const there = [...t.in, ...t.squad];
  const up = share >= 0.25 ? closerAll(bk, there, 1.5 + 2.5 * share + (t.in.length > 1 ? 1 : 0)) : [];
  const best = Object.entries(t.got).filter(([id]) => t.in.includes(Number(id))).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  // together is worth more than alone: up to 40 XP on top, more with every friend on the pitch
  const xp = Math.round(share * Math.min(40, 14 + 9 * (t.in.length - 1) + 2 * t.squad.length));
  const r = { share: round1(share * 10) / 10, xp, mvp: best && t.in.length > 1 ? Number(best[0]) : null, up };
  t.result = r;
  bk.trained[t.team] = t.date;
  tell(bk, { date: t.date, kind: "training", who: [...t.in, ...t.squad], team: t.team, data: { focus: t.focus, share: r.share } });
  return r;
}

/**
 * The squad on the pitch against itself: people first on blue, filled up with the squad's others; more than three
 * people are split. @param {number[]} people @param {number[]} squad @returns {{ mode: number, blue: number[], orange: number[] } | null}
 */
function sides(people, squad) {
  const all = [...people, ...squad];
  const mode = Math.min(3, Math.floor(all.length / 2));
  if (mode < 1) return null;
  const blue = [];
  const orange = [];
  if (people.length > mode) for (const [i, id] of people.slice(0, mode * 2).entries()) (i % 2 ? orange : blue).push(id);
  else blue.push(...people);
  for (const id of squad) (blue.length < mode ? blue : orange.length < mode ? orange : []).push(id);
  return { mode, blue: blue.slice(0, mode), orange: orange.slice(0, mode) };
}
/** what a line of the training match is worth for the session: being there for a whole match is most of a share */
const worth = (/** @type {any} */ l, /** @type {boolean} */ won) => 45 + 8 * (Number(l.goals) || 0) + 6 * (Number(l.assists) || 0) + 5 * (Number(l.saves) || 0) + (won ? 10 : 0);

// ------------------------------------------------------------------ the locker room

const CHEERS = ["pass", "save", "goal", "calm", "gg"];

/** @param {any} f a played match @param {number} team @param {{ people: number[], now: number, name: (id: number) => string }} o */
function locker(f, team, o) {
  const home = f.homeId === team;
  /** @type {Map<number, any>} */ const rows = new Map();
  let us = 0;
  let them = 0;
  for (const g of f.games || []) {
    const h = Number(g.homeGoals) || 0;
    const a = Number(g.awayGoals) || 0;
    if (h !== a) h > a === home ? us++ : them++;
    for (const l of (home ? g.homeLines : g.awayLines) || []) {
      const r = rows.get(l.id) || { id: Number(l.id), name: o.name(l.id) || l.name, g: 0, a: 0, s: 0, sh: 0, pts: 0 };
      (r.g += Number(l.goals) || 0), (r.a += Number(l.assists) || 0), (r.s += Number(l.saves) || 0), (r.sh += Number(l.shots) || 0), (r.pts += Number(l.points) || 0);
      rows.set(l.id, r);
    }
  }
  const n = Math.max(1, (f.games || []).length);
  const list = [...rows.values()].map((r) => ({ ...r, mark: markOf(r, n, us > them) })).sort((x, y) => y.mark - x.mark);
  return { id: f.id, team, opp: home ? f.awayId : f.homeId, date: f.date, us, them, won: us > them, real: (f.games || []).some((/** @type {any} */ g) => g && !g.simulated), rows: list, asked: o.people.filter((id) => rows.has(id)), votes: /** @type {Record<string, number>} */ ({}), cheers: /** @type {any[]} */ ([]), gone: /** @type {number[]} */ ([]), until: o.now + LOCKER_MS };
}

/** a school mark for a player of a match, 4.0 to 10.0 */
function markOf(/** @type {any} */ r, /** @type {number} */ games, /** @type {boolean} */ won) {
  const per = (r.g * 1.15 + r.a * 0.75 + r.s * 0.55 + r.sh * 0.12) / games;
  // the first good things count most: a 10 is a match people talk about for years
  return round1(clamp(5.2 + 4 * (1 - Math.exp(-per / 3.2)) + (won ? 0.6 : 0), 4, 10));
}

/** @returns {boolean} everybody has voted */
function vote(/** @type {any} */ k, /** @type {number} */ by, /** @type {number} */ pid) {
  if (!k.rows.some((/** @type {any} */ r) => r.id === pid) || by === pid) return false;
  k.votes[by] = pid;
  return k.asked.every((/** @type {number} */ id) => k.votes[id] != null);
}
function cheer(/** @type {any} */ k, /** @type {number} */ by, /** @type {number} */ to, /** @type {string} */ what) {
  if (!CHEERS.includes(what) || by === to || !k.rows.some((/** @type {any} */ r) => r.id === to)) return false;
  if (k.cheers.filter((/** @type {any} */ c) => c.by === by).length >= 3 || k.cheers.some((/** @type {any} */ c) => c.by === by && c.to === to)) return false;
  k.cheers.push({ by, to, what });
  return true;
}

/** the room empties: the player of the match (votes first, then the mark), and what it did to them */
function leave(/** @type {any} */ bk, /** @type {any} */ k) {
  /** @type {Record<string, number>} */ const n = {};
  for (const id of Object.values(k.votes)) n[/** @type {any} */ (id)] = (n[/** @type {any} */ (id)] || 0) + 1;
  const best = k.rows.slice().sort((/** @type {any} */ a, /** @type {any} */ b) => (n[b.id] || 0) - (n[a.id] || 0) || b.mark - a.mark)[0];
  const ids = k.rows.map((/** @type {any} */ r) => r.id);
  const up = closerAll(bk, ids, k.won ? 2.4 : 1.4);
  for (const c of k.cheers) {
    const l = closer(bk, c.by, c.to, 1.2);
    if (l > 0) up.push({ a: c.by, b: c.to, level: l });
  }
  k.potm = best ? best.id : null;
  k.up = up;
  tell(bk, { date: k.date, kind: "match", who: ids, team: k.team, data: { opp: k.opp, us: k.us, them: k.them, potm: k.potm } });
  return { potm: k.potm, up };
}

module.exports = { FOCUS, LEVELS, CHEERS, SHARE, CALL_MS, LOCKER_MS, book, bond, level, closer, closerAll, fade, bondRating, tell, sum, comes, call, answer, start, add, total, finish, sides, worth, locker, vote, cheer, leave, markOf };
