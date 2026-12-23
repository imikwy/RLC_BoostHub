"use strict";

/**
 * Road to Pro: how one tournament is played, match round by match round. Pure data in, pure data out (it lives in the
 * save), no dates and no money here.
 *
 * A tournament is a list of phases:
 *   rec     by record: `win` wins and you are through, `loss` losses and you are out, always against a team with the
 *           same record. 2/2 is a double elimination bracket cut off at half the field (Open bracket, GSL groups,
 *           Play-In), 3/3 is the Swiss stage. `byes`: seeded teams that enter with this phase
 *   groups  four round robin groups of four, the best `top` of each go on
 *   hybrid  the RLCS playoffs for 8 or 12 teams: a loss in the upper round is forgiven once, any other is the end
 *   ko      single elimination
 *
 * draw: { v: 2, region, teams, phases, phase, alive, rec, group, through, seeds, hy, pairs, out, log, round }
 * Teams are named by their key; `teams` holds them once. A finished place is the "Top N" the team reached.
 */

const { seeded } = require("./logic");

const chunk = (list) => list.reduce((out, x, i) => (i % 2 ? out.at(-1).push(x) : out.push([x]), out), []);
const teamOf = (t, key) => t.teams.find((x) => x.key === key) || null;
const inIt = (t, key) => !t.out.some((x) => x.key === key) && t.teams.some((x) => x.key === key);

/** first round by strength: the best against the weakest */
function byStrength(keys) {
  const half = Math.ceil(keys.length / 2);
  return keys.slice(0, half).map((k, i) => [k, keys[keys.length - 1 - i]]);
}

const met = (t, a, b) => t.log.some((round) => round.some(([x, y]) => (x === a && y === b) || (x === b && y === a)));
function pairUp(t, list) {
  const left = list.slice(), pairs = [];
  while (left.length > 1) {
    const a = left.shift();
    const j = left.findIndex((b) => !met(t, a, b));
    pairs.push([a, left.splice(Math.max(0, j), 1)[0]]);
  }
  return pairs;
}

const now = (t) => t.phases[t.phase];

/** the teams of the next phase, best seed first */
function enter(t, seeds) {
  const p = now(t);
  if (!p) return void (t.pairs = []);
  t.seeds = [...(p.byes || []), ...seeds];
  t.alive = t.seeds.slice();
  t.rec = {};
  t.group = {};
  t.through = [];
  t.step = 0;
  if (p.type === "rec") t.seeds.forEach((k, i) => (t.group[k] = p.groups > 1 ? [0, 1, 1, 0][i % 4] : 0));
  if (p.type === "groups") [[0, 7, 8, 15], [1, 6, 9, 14], [2, 5, 10, 13], [3, 4, 11, 12]].forEach((g, n) => g.forEach((i) => (t.group[t.seeds[i]] = n)));
  draw(t);
}

/** who plays whom next */
function draw(t) {
  const p = now(t), s = t.seeds;
  t.pairs = [];
  if (p.type === "ko") t.pairs = p.drawn || t.step ? chunk(t.alive) : byStrength(t.alive);
  if (p.type === "rec") {
    const buckets = {};
    for (const k of t.alive) (buckets[t.group[k] + ":" + (t.rec[k] || [0, 0]).join("-")] ||= []).push(k);
    for (const list of Object.values(buckets)) t.pairs.push(...(t.step ? pairUp(t, list) : byStrength(list)));
  }
  if (p.type === "groups") {
    const round = [[[0, 3], [1, 2]], [[0, 2], [3, 1]], [[0, 1], [2, 3]]][t.step];
    for (let g = 0; g < 4; g++) {
      const list = s.filter((k) => t.group[k] === g);
      for (const [a, b] of round) t.pairs.push([list[a], list[b]]);
    }
  }
  if (p.type === "hybrid") {
    const h = (t.hy = t.step ? t.hy : { upW: [], upL: [], lowW: [] });
    const low = s.length === 12 ? [[4, 10], [5, 11], [6, 8], [7, 9]] : [[4, 7], [5, 6]];
    if (!t.step) t.pairs = [[s[0], s[3]], [s[1], s[2]], ...low.map(([a, b]) => [s[a], s[b]])];
    else if (h.lowW.length === 4) t.pairs = [[h.lowW[0], h.lowW[3]], [h.lowW[1], h.lowW[2]]];
    else if (h.upL.length) t.pairs = [[h.upL[0], h.lowW[1]], [h.upL[1], h.lowW[0]]];
    // a semifinal is never the quarterfinal again: semi[0] can be the team upW[0] has just beaten, so the sides cross
    else if (h.semi) t.pairs = [[h.upW[0], h.semi[1]], [h.upW[1], h.semi[0]]];
    else t.pairs = [h.final];
  }
}

function create({ teams, phases, region, seeds, extra = {} }) {
  const t = { v: 2, region, ...extra, teams, phases, phase: 0, round: 0, out: [], log: [] };
  enter(t, seeds || teams.map((x) => x.key));
  return t;
}

/** plays the current round. userWin: how the user's match ended (null: simulated like the others) */
function advance(t, seed, userWin = null) {
  const p = now(t);
  if (!p) return;
  const rand = seeded(seed + ":" + t.round++);
  const done = [];
  for (const [ka, kb] of t.pairs) {
    const a = teamOf(t, ka), b = teamOf(t, kb);
    const roll = rand() < 1 / (1 + 10 ** (((b.mmr || 1500) - (a.mmr || 1500)) / 360));
    const win = userWin != null && ka === "user" ? userWin : userWin != null && kb === "user" ? !userWin : roll;
    done.push([ka, kb, win ? ka : kb]);
  }
  t.log.push(done);
  t.step++;
  const leave = (key, place) => {
    t.out.push({ ...teamOf(t, key), place });
    t.alive = t.alive.filter((k) => k !== key);
  };
  const left = t.alive.length;

  if (p.type === "ko") {
    for (const [a, b, w] of done) leave(w === a ? b : a, left);
    t.alive = done.map((x) => x[2]);
    if (t.alive.length <= (p.to || 1)) return next(t, t.alive);
  }
  if (p.type === "rec") {
    for (const [a, b, w] of done)
      for (const k of [a, b]) {
        const rec = (t.rec[k] ||= [0, 0]);
        rec[k === w ? 0 : 1]++;
        if (rec[0] >= p.win) (t.through.push(k), (t.alive = t.alive.filter((x) => x !== k)));
        else if (rec[1] >= p.loss) leave(k, rec[0] ? p.place[0] : p.place[1]);
      }
    if (!t.alive.length) {
      // seeds for the next phase: the fewest losses first, and the groups take turns
      const order = t.through.slice().sort((a, b) => t.rec[a][1] - t.rec[b][1] || t.through.indexOf(a) - t.through.indexOf(b));
      return next(t, order);
    }
  }
  if (p.type === "groups") {
    for (const [a, b, w] of done) for (const k of [a, b]) (t.rec[k] ||= [0, 0])[k === w ? 0 : 1]++;
    if (t.step === 3) {
      const beat = (a, b) => t.log.some((round) => round.some(([x, y, w]) => w === a && ((x === a && y === b) || (x === b && y === a))));
      const tables = [0, 1, 2, 3].map((g) => {
        const list = t.seeds.filter((k) => t.group[k] === g);
        const level = (k) => list.filter((x) => x !== k && t.rec[x][0] === t.rec[k][0]);
        return list.sort((a, b) => t.rec[b][0] - t.rec[a][0] || (level(a).length === 1 ? (beat(a, b) ? -1 : 1) : t.seeds.indexOf(a) - t.seeds.indexOf(b)));
      });
      tables.forEach((list) => list.slice(p.top).forEach((k, i) => leave(k, p.top + i === 2 ? 12 : 16)));
      const order = [];
      for (let i = 0; i < p.top; i++) order.push(...tables.map((l) => l[i]).sort((a, b) => t.rec[b][0] - t.rec[a][0] || t.seeds.indexOf(a) - t.seeds.indexOf(b)));
      return next(t, order);
    }
  }
  if (p.type === "hybrid") {
    const h = t.hy, lose = ([a, b, w]) => (w === a ? b : a), wins = done.map((x) => x[2]), losers = done.map(lose);
    if (h.final) {
      leave(losers[0], 2);
      return next(t, wins);
    }
    if (h.semi) {
      losers.forEach((k) => leave(k, 4));
      h.final = wins;
      h.semi = null;
    } else if (!h.upW.length) {
      h.upW = wins.slice(0, 2);
      h.upL = losers.slice(0, 2);
      h.lowW = wins.slice(2);
      losers.slice(2).forEach((k) => leave(k, t.seeds.length));
    } else if (h.lowW.length === 4) {
      losers.forEach((k) => leave(k, 8));
      h.lowW = wins;
    } else {
      losers.forEach((k) => leave(k, 6));
      h.upL = [];
      h.semi = wins;
    }
  }
  draw(t);
}

function next(t, order) {
  t.phase++;
  if (now(t)) return enter(t, order);
  t.pairs = [];
  t.winner = order[0];
}

const over = (t) => t.winner != null;
/** the user's match of the current round: [opponent key] or null (idle or out) */
function opponent(t, key = "user") {
  const pair = t.pairs.find((x) => x.includes(key));
  return pair ? teamOf(t, pair[0] === key ? pair[1] : pair[0]) : null;
}

/** is this team out when it loses its current match? */
function lastLife(t, key) {
  const p = now(t);
  if (!p) return false;
  if (p.type === "rec") return (t.rec[key]?.[1] || 0) >= p.loss - 1;
  if (p.type === "groups") return false;
  if (p.type === "hybrid") return t.step > 0 || t.seeds.indexOf(key) > 3;
  return true;
}

/** the two teams one of which waits after a won match (single elimination only: elsewhere the draw is made later) */
function possible(t, key = "user") {
  const p = now(t);
  if (!p || p.type !== "ko" || (p.to && t.alive.length / 2 <= p.to)) return [];
  const i = t.pairs.findIndex((x) => x.includes(key));
  const other = t.pairs[i % 2 ? i - 1 : i + 1];
  return i < 0 || !other ? [] : other.map((k) => teamOf(t, k));
}

/** what the user's current match is called: { stage: one of the event's stages, label } */
function stage(t, key = "user") {
  const p = now(t);
  if (!p) return null;
  if (p.type === "ko") {
    const label = { 2: "Grand Final", 4: "Semifinals", 8: "Quarterfinals", 16: "Play-ins" }[t.alive.length] || "Open Qualifiers";
    return { stage: label, label, left: t.alive.length };
  }
  if (p.type !== "hybrid") return { stage: p.name, label: p.name };
  const h = t.hy;
  if (h.final) return { stage: "Grand Final", label: "Grand Final" };
  if (h.semi) return { stage: "Semifinals", label: "Semifinals" };
  const upper = !t.step && t.seeds.indexOf(key) < 4;
  const last = h.upL.length && h.lowW.length === 2;
  return { stage: "Playoffs", label: upper ? "Upper Quarterfinals" : last ? "Lower Quarterfinals" : t.step ? "Lower Round 2" : "Lower Round 1" };
}

/**
 * A draw saved by a version before: teams in bracket order (two and two play), one Swiss of 16 at most. It goes on
 * where it stood, by the rules it began with.
 */
function adopt(old, isCircuit) {
  if (!old || old.v === 2) return old;
  const all = [...old.teams, ...(old.through || []), ...old.out.map(({ place, ...x }) => x)];
  const teams = all.filter((x, i) => all.findIndex((y) => y.key === x.key) === i);
  const swiss = { type: "rec", name: "Swiss Stage", win: 3, loss: 3, groups: 1, place: [12, 16] };
  const size = old.teams.length;
  const phases = old.swiss ? [swiss, { type: "ko" }] : isCircuit && size > 16 ? [{ type: "ko", to: 16, drawn: true }, swiss, { type: "ko" }] : [{ type: "ko", drawn: true }];
  const t = { v: 2, region: old.region, fieldQuality: old.fieldQuality, teams, phases, phase: 0, round: old.round || 0, out: old.out.slice(), log: old.log || [] };
  enter(t, old.teams.map((x) => x.key));
  if (old.swiss) {
    t.rec = old.record || {};
    t.through = (old.through || []).map((x) => x.key);
  }
  t.step = 1;
  t.pairs = chunk(old.teams.map((x) => x.key));
  if (old.teams.length === 1) (t.winner = old.teams[0].key), (t.pairs = []);
  return t;
}

module.exports = { create, advance, over, opponent, lastLife, possible, stage, adopt, teamOf, inIt };
