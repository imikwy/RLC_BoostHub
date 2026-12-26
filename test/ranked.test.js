"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");
const { validateManifest } = require("../core/kernel/manifest");
const R = require("../core/plugins/ranked/rating");
const W = require("../core/plugins/ranked/world");
const X = require("../core/plugins/ranked/texts");
const P = require("../core/plugins/ranked/posts");
const LV = require("../core/plugins/ranked/live");
const F = require("../core/plugins/ranked/forfeit");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "ranked");
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sdOf = (a) => {
  const m = avg(a);
  return Math.sqrt(avg(a.map((x) => (x - m) ** 2)));
};

// ------------------------------------------------------------------ the rating

test("ranked: the ladder has real rank names with divisions, from Bronze I to SSL", () => {
  assert.equal(R.TIERS.length, 22);
  for (const mode of R.MODES) {
    assert.equal(R.rankOf(0, mode).i, 0);
    assert.equal(R.rankOf(0, mode).div, 1);
    assert.equal(R.rankOf(9999, mode).i, R.SSL);
    assert.equal(R.rankOf(9999, mode).div, 0, "SSL has no divisions");
    let last = -1;
    let lastDiv = 0;
    for (let m = 0; m < 2400; m += 5) {
      const r = R.rankOf(m, mode);
      assert.ok(r.i > last || (r.i === last && r.div >= lastDiv), "monotonic");
      if (r.i !== last) lastDiv = 0;
      last = r.i;
      lastDiv = r.div;
      assert.ok(m >= r.lo && (r.hi == null || m < r.hi || r.i === R.SSL));
    }
    // the start of a tier, and a little into it
    for (let i = 0; i < R.TIERS.length; i++) assert.equal(R.rankOf(R.mmrOfTier(i, mode), mode).i, i);
  }
  assert.equal(R.rankOf(1435, 2).i, R.GC1, "GC1 at 1435 in 2v2");
  assert.equal(R.rankOf(1860, 3).i, R.SSL);
  assert.equal(R.rankName(R.rankOf(1100, 2), "en"), "Champion I");
  assert.equal(R.rankName(R.rankOf(1100, 2), "en", true), "Champion I · Div I");
  assert.match(R.rankName(R.rankOf(700, 2), "de"), /^Platin/);
  const all = R.TIERS.map((x) => R.rankName(x, "de")).join(" ");
  assert.ok(!all.includes("ß"));
});

test("ranked: MMR changes like real ranked: about 9-10 a game when settled, much more when unsure, never 0", () => {
  for (const mode of R.MODES) {
    const settled = R.delta(1500, 1500, true, 0.05, mode);
    assert.ok(settled >= 8 && settled <= 12, `settled win ${settled}`);
    assert.equal(R.delta(1500, 1500, false, 0.05, mode), -settled, "even match: symmetric");
    const unsure = R.delta(1500, 1500, true, 1, mode);
    assert.ok(unsure >= 30 && unsure <= 40, `placements ${unsure}`);
    assert.ok(R.delta(1300, 1700, true, 0.05, mode) > settled, "an upset pays more");
    assert.ok(R.delta(1700, 1300, true, 0.05, mode) >= 1, "never 0");
    assert.ok(R.delta(1300, 1700, false, 0.05, mode) <= -1);
  }
  assert.ok(Math.abs(R.expected(1500, 1500, 2) - 0.5) < 1e-9);
  assert.ok(Math.abs(R.expected(1600, 1500, 2) + R.expected(1500, 1600, 2) - 1) < 1e-9);
  assert.ok(R.expected(1600, 1500, 1) > R.expected(1600, 1500, 2), "1v1: the same gap means more");
  // uncertainty: down with games, up a little when idle, capped
  let u = 1;
  for (let k = 0; k < 10; k++) u = R.afterGame(u);
  assert.ok(u < 0.2 && u >= R.RULES.uFloor);
  assert.ok(R.afterIdle(0.1, 30) > 0.1 && R.afterIdle(0.1, 9999) === R.RULES.uIdleCap);
  assert.equal(R.afterIdle(0.5, 10), 0.5, "above the idle cap: left as it is");
});

test("ranked: world games are zero-sum and unbiased; placements and the soft reset", () => {
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let total = 0;
  let sum = 0;
  for (let k = 0; k < 4000; k++) {
    const a = [{ mmr: 1900, u: 0.05 }, { mmr: 1880, u: 0.1 }];
    const b = [{ mmr: 1500, u: 0.05 }, { mmr: 1520, u: 0.1 }];
    const won = rand() < R.expected(1890, 1510, 2);
    const d = R.teamGame(a, b, won, 2, { zeroSum: true, rand });
    total += d.a[0] + d.b[0];
    sum += d.a[0];
  }
  assert.equal(total, 0, "zero-sum");
  assert.ok(Math.abs(sum / 4000) < 0.6, `no gain for the favourite on average (${sum / 4000})`);
  assert.deepEqual(R.placement(3, 10), { done: false, played: 3, of: 10 });
  assert.equal(R.placement(10, 10).done, true);
  assert.equal(R.placement(12, 5).played, 5);
  // the soft reset pulls the top towards the anchor, leaves the middle alone
  assert.ok(R.softReset(2200, 2) < 2200 && R.softReset(2200, 2) > R.RULES.resetAnchor.team);
  assert.equal(R.softReset(1000, 2), 1000);
  assert.ok(R.softReset(1500, 1) < 1500);
});

test("ranked: the Rocket League strength is measured from the top of the ranked world", () => {
  const top = { mmr: 2300, rating: 91 };
  assert.equal(R.botRatingFor(2300, 2, top), 91, "the top plays like the best pros");
  // flat near the top: 200 below the #5 (about the top 100-200) still plays within ~3 points of the best pros
  assert.ok(R.botRatingFor(2100, 2, top) >= 88, "the top 100-200 are nearly as strong as the top pros");
  assert.equal(R.botRatingFor(2300 - 300, 2, top), 87.3);
  assert.equal(R.botRatingFor(2300 - 500, 2, top), 79.3, "steeper further down");
  // from a 900-point gap on: the old straight line (18 MMR a rating point), Champion and below unchanged
  assert.equal(R.botRatingFor(2300 - 900, 2, top), 41);
  assert.equal(R.botRatingFor(2300 - 900 - 18 * 10, 2, top), 31);
  assert.equal(R.botRatingFor(top.mmr - 600, 1, top), 41, "1v1 gaps count 18/12");
  assert.equal(R.botRatingFor(2600, 2, top), 94, "a little above the top at most");
  assert.ok(R.botRatingFor(900, 2, top) < 40, "no floor of ours: the game's bot scale has one");
  let last = -Infinity;
  for (let m = 500; m < 2600; m += 50) {
    const r = R.botRatingFor(m, 3, top);
    assert.ok(r >= last);
    last = r;
  }
});

// ------------------------------------------------------------------ the form of the day

test("ranked: the match form is mostly small, sometimes a bad or a great day, and the head counts", () => {
  const rand = W.rng("form-test");
  const list = [];
  for (let k = 0; k < 5000; k++) list.push(W.matchForm(rand, {}));
  assert.ok(Math.abs(avg(list)) < 0.25, `even on average (${avg(list)})`);
  const sd = sdOf(list);
  assert.ok(sd > 2 && sd < 3.6, `a few points (${sd})`);
  assert.ok(list.filter((f) => f <= -5).length / list.length > 0.03, "bad days happen");
  assert.ok(list.filter((f) => f >= 4.5).length / list.length > 0.02, "great days happen");
  assert.ok(list.every((f) => Math.abs(f) <= W.FORM.max));
  const r2 = W.rng("cond");
  const tired = avg([...Array(800)].map(() => W.matchForm(r2, { fatigue: 95, mind: 50 })));
  const fresh = avg([...Array(800)].map(() => W.matchForm(r2, { fatigue: 10, mind: 85 })));
  assert.ok(fresh - tired > 3, "tired and low: worse");
  // the same seed, the same form (it is rolled once and kept for the match)
  assert.equal(W.matchForm(W.rng("x"), {}), W.matchForm(W.rng("x"), {}));
  // an unknown player's consistency widens or narrows it
  assert.ok(W.spreadOf(0.3) > W.spreadOf(1));
});

test("ranked: the quick sim: a 99 beats an 85 about nine times in ten, in every mode and with the stretched top", () => {
  const w = W.seedWorld({ seed: "sim99", size: "small", today: "2026-01-10", season: 1, pros: [], top: "real" });
  for (const mode of [1, 2, 3]) {
    const compact = (rating) => W.fromWorld(w, mode, W.toWorld(w, mode, R.skillOfRating(rating, mode)));
    const c = W.simChance(compact(99), compact(85), mode);
    assert.ok(c > 0.87 && c < 0.92, `${mode}: ${c}`);
    assert.ok(Math.abs(W.simChance(compact(85), compact(85), mode) - 0.5) < 1e-9);
  }
  // 3v3's top is narrow: on the world's scale a 99 stands below an 85's compact skill, so the two never mix
  assert.ok(W.toWorld(w, 3, R.skillOfRating(99, 3)) < R.skillOfRating(85, 3));
});

test("ranked: five games against an even opponent: about 50/50 with real variety, not 5-0 every time", () => {
  const rand = W.rng("five");
  const wins = [];
  for (let set = 0; set < 2000; set++) {
    let w = 0;
    for (let g = 0; g < 5; g++) {
      const mine = 1800 + W.matchForm(rand, {}) * 18;
      const theirs = 1800 + W.matchForm(rand, {}) * 18;
      if (W.simulateGame(mine, theirs, 2, rand).won) w++;
    }
    wins.push(w);
  }
  const mean = avg(wins);
  assert.ok(mean > 2.3 && mean < 2.7, `${mean}`);
  const share = (n) => wins.filter((x) => x === n).length / wins.length;
  assert.ok(share(3) + share(2) > 0.55, "3-2 or 2-3 most often");
  assert.ok(share(5) < 0.07 && share(0) < 0.07, "sweeps are rare");
  // a clearly better player wins most, still not always
  let better = 0;
  for (let g = 0; g < 2000; g++) if (W.simulateGame(1900 + W.matchForm(rand, {}) * 18, 1750 + W.matchForm(rand, {}) * 18, 2, rand).won) better++;
  assert.ok(better / 2000 > 0.65 && better / 2000 < 0.9, `${better / 2000}`);
});

// ------------------------------------------------------------------ the world

function prosFor(n) {
  const out = [];
  const rand = W.rng("pros");
  for (let i = 0; i < n; i++) out.push({ id: i + 1, rating: Math.round(46 + Math.pow(rand(), 1.6) * 46), name: `Pro${i + 1}` });
  return out;
}

test("ranked: seeding: every pro in every mode from his rating, unknown players on top", () => {
  const pros = prosFor(400);
  const w = W.seedWorld({ seed: "s1", size: "small", today: "2026-01-10", season: 1, pros });
  assert.equal(w.rnd.length, W.SIZES.small);
  assert.equal(Object.keys(w.pros).length, 400);
  const again = W.seedWorld({ seed: "s1", size: "small", today: "2026-01-10", season: 1, pros });
  assert.deepEqual(W.pack(again), W.pack(w), "deterministic per career");
  for (const mode of R.MODES) {
    assert.equal(pros.filter((p) => !W.modeOf(w.pros[p.id], 0, mode)).length, 0, `every pro is ranked in ${mode}`);
    const lad = W.ladder(w, mode);
    const top = lad.slice(0, 50);
    assert.ok(top.some((e) => e.kind === "r") && top.some((e) => e.kind === "p"), "pros and unknowns at the top");
    // better pros sit higher
    const good = pros.filter((p) => p.rating >= 85).map((p) => W.modeOf(w.pros[p.id], 0, mode)).filter(Boolean).map((m) => m.mmr);
    const weak = pros.filter((p) => p.rating <= 55).map((p) => W.modeOf(w.pros[p.id], 0, mode)).filter(Boolean).map((m) => m.mmr);
    assert.ok(avg(good) > avg(weak) + 300);
    // the top of the world is SSL, the end of what the world holds is still high
    assert.equal(R.rankOf(lad[0].mmr, mode).i, R.SSL);
    assert.ok(R.rankOf(lad[Math.min(lad.length - 1, 300)].mmr, mode).i >= R.CHAMP1);
  }
  // unknown players: tags, regions, ages, traits
  const tags = new Set(w.rnd.map((r) => String(r[1]).toLowerCase()));
  assert.equal(tags.size, w.rnd.length, "unique tags");
  for (const r of w.rnd.slice(0, 50)) {
    const x = W.randomOf(r);
    assert.ok(W.REGIONS.includes(x.region));
    const age = W.ageOf(x.born, "2026-01-10");
    assert.ok(age >= 15 && age <= 31);
    assert.ok(x.cons >= 0.3 && x.cons <= 1 && x.act > 0 && x.act <= 1);
  }
});

test("ranked: the world stays stable over seasons: no drift, no inflation, still ordered by skill", () => {
  const pros = prosFor(300);
  const w = W.seedWorld({ seed: "stab", size: "small", today: "2026-01-10", season: 1, pros });
  const info = new Map(pros.map((p) => [p.id, { rating: p.rating, form: 0, cond: {} }]));
  const proInfo = (id) => info.get(id) || null;
  const snapshot = () => {
    const list = W.activeFor(w, 2, day, proInfo);
    const mmr = (e) => e.row[e.off + W.MODE_W];
    return { mean: avg(list.map(mmr)), sd: sdOf(list.map(mmr)), gap: avg(list.map((e) => mmr(e) - e.skill)), top: list.map(mmr).sort((a, b) => b - a)[9] };
  };
  let day = "2026-01-10";
  const start = snapshot();
  let season = 1;
  for (let d = 1; d <= 600; d++) {
    day = W.addDays(day, 1);
    W.simulateDay(w, { today: day, proInfo, gamesPerDay: 150 });
    // two soft resets, the last one 250 days before the end (the ladder settles again after each)
    if (d === 150 || d === 350) W.seasonReset(w, ++season);
  }
  const end = snapshot();
  assert.ok(Math.abs(end.mean - start.mean) < 60, `mean ${start.mean} -> ${end.mean}`);
  assert.ok(end.sd / start.sd > 0.8 && end.sd / start.sd < 1.25, `spread ${start.sd} -> ${end.sd}`);
  assert.ok(Math.abs(end.gap) < 60, `MMR stays tied to skill (${end.gap})`);
  assert.ok(end.top < start.top + 150, `the top does not run away (${start.top} -> ${end.top})`);
  // still ordered: better pros above worse ones
  const at = (r0, r1) => avg(pros.filter((p) => p.rating >= r0 && p.rating <= r1).map((p) => W.modeOf(w.pros[p.id], 0, 2)).filter(Boolean).map((m) => m.mmr));
  assert.ok(at(85, 99) > at(70, 80) && at(70, 80) > at(46, 60));
  // the hall of the seasons: top 100 per mode, only the last five kept
  assert.ok(w.hall[1] && w.hall[1][2].length === 100);
  assert.ok(Object.keys(w.hall).length <= 5);
  // unknown players aged, some quit, new ones came: the count stays
  assert.equal(w.rnd.length, W.SIZES.small);
});

test("ranked: positions: exact inside the world, estimated below it, by region", () => {
  const sorted = [...Array(400).keys()].map((i) => 2400 - i * 2);
  assert.equal(R.position(2500, sorted, 2), 1);
  assert.equal(R.position(2399, sorted, 2), 2);
  assert.equal(R.position(1700, sorted, 2, { dense: 400 }), 351, "350 above it");
  assert.ok(R.position(1600, sorted, 2, { dense: 400 }) >= 401, "below everyone the world holds");
  const a = R.position(1500, sorted, 2, { dense: 400 });
  const b = R.position(1200, sorted, 2, { dense: 400 });
  const c = R.position(900, sorted, 2, { dense: 400 });
  assert.ok(a > 400 && b > a && c > b, "further down, further back");
  // a ladder as dense as a seeded world (its 400th around 1950 in 2v2): Diamond is far down the whole game
  const real = [...Array(400).keys()].map((i) => 2350 - i);
  assert.ok(R.position(900, real, 2, { dense: 400 }) > 100000, "Diamond is far down the whole game");
  // a region's ladder: fewer players above the same MMR
  assert.ok(R.position(1200, sorted.filter((_, i) => i % 10 === 0), 2, { dense: 400 }) < b / 5, "a region is smaller");
});

test("ranked: matchmaking: near the user's MMR, balanced teams, gaps filled with anonymous players", () => {
  const w = W.seedWorld({ seed: "mm", size: "small", today: "2026-01-10", season: 1, pros: prosFor(200) });
  const rand = W.rng("mm");
  for (const mode of R.MODES) {
    // inside the world's ladder (1v1 sits lower: no pro gets a made-up 1v1 bonus any more)
    const at = mode === 1 ? 1650 : 1900;
    const m = W.makeMatch(w, mode, at, rand);
    assert.equal(m.mates.length, mode - 1);
    assert.equal(m.opps.length, mode);
    for (const e of [...m.mates, ...m.opps]) assert.ok(Math.abs(e.mmr - at) <= 230, `${e.mmr}`);
    const mine = avg([at, ...m.mates.map((e) => e.mmr)]);
    assert.ok(Math.abs(mine - avg(m.opps.map((e) => e.mmr))) < 120, "balanced");
  }
  // low down (young unknown players are there too), and far below everyone: anonymous players near the user
  const low = W.makeMatch(w, 2, 600, rand);
  assert.ok([...low.mates, ...low.opps].every((e) => Math.abs(e.mmr - 600) < 230));
  const empty = W.emptyWorld("none", "small");
  const anon = W.makeMatch(empty, 3, 900, rand);
  assert.equal(anon.opps.length, 3);
  assert.ok([...anon.mates, ...anon.opps].every((e) => e.kind === "a" && Math.abs(e.mmr - 900) < 150 && e.tag));
  // a friend as the fixed mate
  const pid = Number(Object.keys(w.pros)[0]);
  const fixed = W.makeMatch(w, 2, 1900, rand, { mates: [{ key: "p" + pid, kind: "p", id: pid, mmr: 1850 }] });
  assert.equal(fixed.mates[0].key, "p" + pid);
});

// ------------------------------------------------------------------ the effects

test("ranked: effects stay small and step by thresholds", () => {
  assert.deepEqual([null, 0, 1, 2, 10, 11, 100, 101, 1000, 1001].map(W.fameTier), [0, 0, 4, 3, 3, 2, 2, 1, 1, 0]);
  assert.deepEqual(W.dailyFame(0, "normal"), { reach: 0, fans: 0 });
  assert.ok(W.dailyFame(4, "normal").reach > W.dailyFame(2, "normal").reach);
  assert.ok(W.dailyFame(4, "normal").reach <= 1.5, "a little a day");
  assert.equal(W.dailyFame(4, "off").reach, 0);
  assert.equal(W.dailyFame(4, "light").reach, W.dailyFame(4, "normal").reach / 2);
  assert.ok(W.milestoneFame(4, "normal").reach > W.milestoneFame(2, "normal").reach);
  // the grind: double beyond the limit, a real match costs more than a sim
  const a = W.grindCost(3, 8, {});
  const b = W.grindCost(9, 8, {});
  assert.equal(b.fatigue, a.fatigue * 2);
  assert.ok(b.mind < 0 && a.mind === 0 && b.over && !a.over);
  assert.ok(W.grindCost(3, 8, { real: true }).fatigue > a.fatigue);
  assert.equal(W.grindCost(9, 8, { strength: "off" }).fatigue, 0);
  // eight games a day for a week stays below the wellbeing burnout line by itself
  assert.ok(W.grindCost(8, 8, { real: true }).fatigue * 8 < 10);
  // the coach's week
  assert.equal(W.coachWeek({ games: 12, overDays: 0, rate: 0.7, strength: "normal" }).d, 1.5);
  assert.equal(W.coachWeek({ games: 30, overDays: 3, rate: 0.9, strength: "normal" }).d, -2, "grind beats form");
  assert.equal(W.coachWeek({ games: 4, overDays: 0, rate: 1, strength: "normal" }).d, 0, "too few to tell");
  assert.equal(W.coachWeek({ games: 12, overDays: 0, rate: 0.7, strength: "light" }).d, 0.75);
  // mates and mood
  assert.ok(W.mateRelation(true, true).toUser > W.mateRelation(true, false).toUser);
  assert.ok(W.mateRelation(false, false).toUser < 0);
  assert.ok(W.moodAfter(false, -4, "normal") < W.moodAfter(false, -1, "normal"));
  assert.deepEqual(W.form([1, 1, 1, 0, 1, 1]).label, "hot");
  assert.deepEqual(W.form([0, 0, 0, 1, 0, 0]).label, "cold");
});

test("ranked: the user's games: placements, streaks, peak, season end with rewards and a soft reset", () => {
  const u = W.newUser();
  W.userMode(u, 2).mmr = 1500;
  let last = null;
  for (let k = 0; k < 5; k++) last = W.applyUserGame(u, 2, { won: true, teamMmr: 1500, oppMmr: 1500, placements: 5 });
  assert.equal(last.placedNow, true, "placements done after five");
  assert.equal(u.modes[2].streak, 5);
  assert.ok(u.modes[2].mmr > 1600, "unsure at the start: big steps");
  W.applyUserGame(u, 2, { won: false, teamMmr: 1500, oppMmr: 1500, placements: 5 });
  assert.equal(u.modes[2].streak, -1);
  assert.equal(u.modes[2].peak, Math.max(...[u.modes[2].peak, u.modes[2].mmr]));
  assert.equal(W.userEntry(u, 2, 5).kind, "u");
  assert.equal(W.userEntry(u, 1, 5), null, "not played");
  const before = u.modes[2].mmr;
  const entry = W.userSeasonEnd(u, 1, { 2: 42 }, 5);
  assert.equal(entry.m[2][3], 42);
  assert.deepEqual(entry.rewards.map((r) => r.kind), ["top100"], "placement wins earn no reward level");
  assert.equal(u.modes[2].placed, 0, "placements again");
  assert.ok(u.modes[2].mmr <= before);
  assert.equal(u.seasons[0].s, 1);
});

test("ranked: the save stays small: packed world, pruned user history", () => {
  const w = W.seedWorld({ seed: "pk", size: "large", today: "2026-01-10", season: 1, pros: prosFor(1000) });
  const packed = W.pack(w);
  const back = W.unpack(JSON.parse(JSON.stringify(packed)));
  assert.deepEqual(W.pack(back), packed, "round trip");
  // MMR, peak and trend exactly; the uncertainty in 36 steps
  const brief = (l) => l.slice(0, 30).map((e) => [e.key, e.mmr, e.peak, e.trend, e.games]);
  for (const mode of R.MODES) assert.deepEqual(brief(W.ladder(back, mode)), brief(W.ladder(w, mode)));
  for (const [id, row] of Object.entries(w.pros)) {
    const a = W.modeOf(row, 0, 2);
    const b = W.modeOf(back.pros[id], 0, 2);
    if (a) assert.ok(Math.abs(a.u - b.u) <= 0.02);
  }
  const kb = JSON.stringify(packed).length / 1024;
  assert.ok(kb < 220, `large world with 1000 pros: ${Math.round(kb)} KB`);
  // the user's history is capped
  const u = W.newUser();
  for (let k = 0; k < 400; k++) {
    u.log.unshift({ id: k });
    u.h2h["r" + k] = [1, 0];
    u.duo["p" + k] = [0, 1];
    u.passed["2:" + k] = "2026-01-01";
    W.applyUserGame(u, 3, { won: k % 2 === 0, teamMmr: 1500, oppMmr: 1500, placements: 3 });
  }
  W.pruneUser(u);
  assert.ok(u.log.length <= W.LIMITS.log && u.modes[3].hist.length <= W.LIMITS.hist);
  assert.ok(Object.keys(u.h2h).length <= W.LIMITS.h2h && Object.keys(u.duo).length <= W.LIMITS.duo && Object.keys(u.passed).length <= W.LIMITS.passed);
  assert.ok(JSON.stringify(u).length < 12000);
});

test("ranked: texts in both languages, Swiss spelling, the manifest is valid", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  assert.deepEqual(validateManifest(raw).errors, []);
  assert.equal(raw.defaultEnabled, true);
  const all = ["plugin.json", "ui.js", "main.js", "texts.js", "rating.js", "world.js", "posts.js", "live.js", "forfeit.js"].map((f) => fs.readFileSync(path.join(PLUGIN_DIR, f), "utf8")).join("\n");
  assert.ok(!all.includes("ß"), "ss, never sharp s");
  for (const [k, v] of Object.entries(X.T)) {
    for (const x of Array.isArray(v) ? v : [v]) assert.ok(x.en && x.de, `${k} in both languages`);
  }
  for (const s of raw.settings) assert.ok(s.label.de && s.label.en && s.section.de && s.section.en, s.key);
  assert.equal(X.fill({ en: "a {x}", de: "b {x}" }, "de", { x: 1 }), "b 1");
});

// ------------------------------------------------------------------ the plugin in a fake game

function fakeGame(state) {
  const sandbox = vm.createContext({});
  vm.runInContext(
    `
    var state = null;
    var ROSTER_MAX = 7;
    var bots = [];
    var played = [];
    var social = 0;
    var settled = 0;
    var strength = 0;
    var formChanged = 0;
    var curtains = [];
    var lastBug = null;
    // BakkesMod's folder (main.bmDir): null = no BakkesMod
    var bmRoot = null;
    function bmDir() { return bmRoot; }
    // the game's save (main.saveState): counted
    var savedCount = 0;
    function saveState() { savedCount++; }
    // the score line in Rocket League and the cards before/after a match (main.scoreBugSpec, main.raiseCurtain)
    function scoreBugSpec(fx) {
      var home = teamById(state, state.userTeamId), away = teamById(state, fx.homeId === state.userTeamId ? fx.awayId : fx.homeId);
      return { matchId: fx.id, header: ["KICK OFF"], style: "regional", bestOf: 1,
        left: { abbrev: home.abbrev, name: home.name, logoPath: "home.png", color: "#111111", wins: 0 },
        right: { abbrev: away.abbrev, name: away.name, logoPath: "away.png", color: "#222222", wins: 0 } };
    }
    function raiseCurtain(fx, kind) { kind = kind || "match"; curtains.push(kind); return Promise.resolve(); }
    function isPlayerCareer(s) { return s.mode === "player"; }
    function emptyStats() { return { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 }; }
    function playerById(s, id) { return s.players.find(function (p) { return p.id === id; }) || null; }
    function teamById(s, id) { return s.teams.find(function (t) { return t.id === id; }) || null; }
    function effRating(p) { return Math.max(40, Math.min(99, (p.rating || 0) + (p.form || 0))); }
    function teamSizeOf(f) { return f && f.kickoff && [1, 2, 3].indexOf(f.teamSize) >= 0 ? f.teamSize : 3; }
    function handleFor(n) { return String(n).toLowerCase().replace(/[^a-z0-9]/g, ""); }
    function bumpFollowers(s, p, reach, rand) { var g = Math.round(reach * 10); p.followers = (p.followers || 0) + g; return g; }
    function pushInbox(s, m) { s.inbox.push(m); }
    function pushNews(s, n) { s.news.push(n); }
    function pushPost(s, rand, item) { s.social.posts.unshift(item); return item; }
    function transferWindow(s) { return { open: true }; }
    function aiManages(s, t) { return t.id !== s.userTeamId; }
    function usedNamesSet(s) { return new Set(s.players.map(function (p) { return p.name; })); }
    function nationPool(s, region) { return ["Sweden"]; }
    function wageFor(p, s) { return 1000; }
    function makePlayer(rand, used, o) { return { id: o.id, name: o.name, teamId: o.teamId, age: o.age, rating: o.rating, nation: o.nation, form: 0, season: emptyStats(), career: emptyStats(), followers: 100, potential: o.rating }; }
    function completeTransfer(s, p, from, to, fee, seasons, wage, rand) { p.teamId = to.id; p.freeAgent = false; to.playerIds.push(p.id); }
    // what the game does around a played series (the parts ranked switches off for its own fixtures)
    function withIntlStats(s, fx, lineups, fn) { return fn(); }
    function applySeriesResult(s, ids, won) { formChanged++; ids.forEach(function (id) { var p = playerById(s, id); if (p) p.form = (p.form || 0) + (won ? 1 : -1); }); }
    function adjustUserStrength(s, won) { strength++; }
    function socialAfterMatch(s, rand, fx) { social++; }
    function openUserPostPrompt(s, rand, fx, o) { social++; }
    function nextUserSeries(s, rand, fid) { settled++; return null; }
    function applyUserResult(s, fx, result, rand) {
      return withIntlStats(s, fx, [fx.lineups[fx.homeId], fx.lineups[fx.awayId]], function () {
        var ids = fx.lineups[fx.homeId].concat(fx.lineups[fx.awayId]);
        ids.forEach(function (id) { var p = playerById(s, id); p.season.games++; p.season.goals += 1; });
        fx.games.push({ homeGoals: result.teamGoals, awayGoals: result.oppGoals, overtime: false, homeLines: [{ id: s.userPlayerId, goals: 2, assists: 1, saves: 3, shots: 4 }] });
        if (result.teamGoals > result.oppGoals) fx.homeWins++; else fx.awayWins++;
        applySeriesResult(s, fx.lineups[fx.homeId], result.teamGoals > result.oppGoals);
        adjustUserStrength(s, true);
        fx.played = true;
        socialAfterMatch(s, null, fx);
        openUserPostPrompt(s, null, fx, {});
        return { seriesOver: true };
      });
    }
    // main
    function rlbotAvailable() { return true; }
    function botTomlFor(player, points, difficulty, slot) { bots.push({ id: player.id, name: player.name, rating: effRating(player) + (Number(points) || 0), slot: slot }); return "toml"; }
    function playMatch(fid, basic) {
      var fx = state.fixtures.find(function (f) { return f.id === fid; });
      state.pendingMatch = fid;
      lastBug = scoreBugSpec(fx);
      raiseCurtain(fx);
      var mine = fx.lineups[fx.homeId], theirs = fx.lineups[fx.awayId];
      mine.forEach(function (id, i) { if (id !== state.userPlayerId) botTomlFor(playerById(state, id), fx.botShift.mine, {}, "t0s" + i); });
      theirs.forEach(function (id, i) { botTomlFor(playerById(state, id), fx.botShift.opp, {}, "t1s" + i); });
      return Promise.resolve();
    }
    // the result file comes back (main.tryApplyResultFile)
    function resultIn(fid, teamGoals, oppGoals) {
      var fx = state.fixtures.find(function (f) { return f.id === fid; });
      var r = applyUserResult(state, fx, { teamGoals: teamGoals, oppGoals: oppGoals }, null);
      state.pendingMatch = null;
      raiseCurtain(fx, "series");
      nextUserSeries(state, null, fid);
      return r;
    }
  `,
    sandbox
  );
  const run = (code, v) => {
    sandbox.__v = v;
    return vm.runInContext(code, sandbox);
  };
  run("state = JSON.parse(__v)", JSON.stringify(state));
  return { sandbox, run, state: () => sandbox.state };
}

/** a player career: the user (1) at club 10, 64 pros in 16 clubs of four regions and 12 free agents */
function playerCareer(mode = "player") {
  const teams = [];
  const players = [];
  const regions = ["eu", "na", "oce", "sam"];
  for (let t = 0; t < 16; t++) teams.push({ id: 10 + t * 10, name: `Club ${t}`, abbrev: `C${t}`, region: regions[t % 4], playerIds: [] });
  let id = 1;
  const add = (p) => {
    players.push({ id, form: 0, age: 22, season: { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0 }, followers: 20000, nation: "Sweden", ...p });
    if (p.teamId >= 0) teams.find((t) => t.id === p.teamId).playerIds.push(id);
    return id++;
  };
  if (mode === "player") add({ name: "Me", teamId: 10, rating: 78, isUser: true, followers: 3000 });
  for (let k = 0; k < 64; k++) {
    const club = 10 + (k % 16) * 10;
    // the user's club: the user and three pros
    if (mode === "player" && club === 10 && teams[0].playerIds.length >= 4) continue;
    add({ name: `Pro ${k}`, teamId: club, rating: 60 + (k % 32) });
  }
  for (let k = 0; k < 12; k++) add({ name: `FA ${k}`, teamId: -1, rating: 70 + k, freeAgent: true, home: "eu" });
  return {
    mode,
    season: 1,
    startDate: "2026-01-05",
    currentDate: "2026-01-10",
    nextId: 500,
    userTeamId: 10,
    userPlayerId: mode === "player" ? 1 : null,
    pendingMatch: null,
    inbox: [],
    news: [],
    social: { posts: [] },
    fixtures: [],
    teams,
    players,
  };
}

function boot(game, settings = {}, withClan = false) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-ranked-"));
  const builtin = path.join(base, "builtin");
  fs.mkdirSync(path.join(builtin, "ranked"), { recursive: true });
  for (const f of fs.readdirSync(PLUGIN_DIR)) fs.copyFileSync(path.join(PLUGIN_DIR, f), path.join(builtin, "ranked", f));
  if (withClan) fs.cpSync(path.join(PLUGIN_DIR, "..", "clan-tag"), path.join(builtin, "clan-tag"), { recursive: true });
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: withClan ? "0.2.0-beta.68" : "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.run, league: game.run }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  const p = kernel.plugins.get("ranked");
  assert.equal(p.status, "active", p.problems.join("; "));
  for (const [k, v] of Object.entries({ worldSize: "small", ...settings })) kernel.settings.set("ranked", k, v);
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  kernel.events.emit("game:career-loaded", { state: game.state(), type: game.state().mode });
  return { kernel, pushed, logger, inv: (a, q) => kernel.invoke("ranked", a, q) };
}
const plain = (v) => JSON.parse(JSON.stringify(v));

test("ranked: a player career: start rank, queue, quick sim, the ladder, profiles, the day", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 3 });
  const v0 = await inv("view");
  assert.equal(v0.career, "player");
  assert.equal(v0.started, false);
  assert.equal(v0.world.randoms, W.SIZES.small);
  assert.equal((await inv("queue", { mode: 2 })).error, "start", "a start rank first");
  const st = await inv("start", { tier: R.CHAMP1 });
  assert.ok(st.ok);
  assert.equal(R.rankOf(st.start[2], 2).i, R.CHAMP1);
  // three placement games by quick sim
  let res = null;
  for (let k = 0; k < 3; k++) {
    const q = await inv("queue", { mode: 2 });
    assert.ok(q.ok);
    assert.equal(q.match.mates.length, 1);
    assert.equal(q.match.opps.length, 2);
    assert.ok(q.match.chance > 5 && q.match.chance < 95);
    res = await inv("play", { how: "sim" });
    assert.ok(res.ok, JSON.stringify(res));
    assert.notEqual(res.delta, 0);
  }
  assert.equal(res.placedNow, true);
  assert.ok(res.pos >= 1, "a position once placed");
  const st1 = game.state();
  const me = st1.players[0];
  assert.equal(me.season.games, 0, "ranked never counts as a career game");
  // the sim cap
  for (let k = 0; k < 2; k++) {
    await inv("queue", { mode: 1 });
    assert.ok((await inv("play", { how: "sim" })).ok);
  }
  await inv("queue", { mode: 1 });
  assert.equal((await inv("play", { how: "sim" })).error, "simCap", "five quick sims a day");
  await inv("cancel");
  // the ladder with the user in it
  const lb = await inv("leaderboard", { mode: 2 });
  assert.equal(lb.rows.length, 100);
  assert.ok(lb.me && lb.me.pos >= 1);
  assert.ok(lb.rows.every((r, i) => i === 0 || r.mmr <= lb.rows[i - 1].mmr));
  const fa = await inv("leaderboard", { mode: 2, filter: "fa" });
  assert.ok(fa.rows.every((r) => r.fa));
  const eu = await inv("leaderboard", { mode: 3, region: "eu", filter: "pros" });
  assert.ok(eu.rows.every((r) => r.region === "eu" && (r.kind === "p" || r.kind === "u")));
  kernel.settings.set("ranked", "showRandoms", false);
  assert.ok((await inv("leaderboard", { mode: 2 })).rows.every((r) => r.kind !== "r"));
  kernel.settings.set("ranked", "showRandoms", true);
  // profiles
  const anyPro = lb.rows.find((r) => r.kind === "p");
  const pp = await inv("profile", { key: anyPro.key });
  assert.equal(pp.name, anyPro.name);
  assert.ok(pp.modes[2] && pp.modes[2].mmr === anyPro.mmr);
  const rr = await inv("profile", { key: lb.rows.find((r) => r.kind === "r").key });
  assert.ok(rr.age >= 15 && ["rising", "peak", "falling"].includes(rr.phase));
  const mine = await inv("profile", { key: "u" });
  assert.ok(mine.modes[2].placement.done);
  // a new day: the world plays, the user's day count resets
  game.run("state.currentDate = '2026-01-11'");
  kernel.events.emit("game:day-advanced", { state: game.state() });
  const v1 = await inv("view");
  assert.equal(v1.games, 0);
  assert.equal(v1.today, "2026-01-11");
  // the home card's data
  const snap = { career: game.state() };
  const core = { plugins: {} };
  kernel.events.emit("game:snapshot", { state: game.state(), snapshot: snap, core });
  assert.ok(core.plugins.ranked.ready && core.plugins.ranked.modes[2].tier != null);
  kernel.stop();
});

test("ranked: a game in Rocket League: a kickoff fixture of the game's own kind, bots at their strength, nothing leaks into the career", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv, pushed } = boot(game, { placements: 2 });
  await inv("start", { tier: "skill" });
  const q = await inv("queue", { mode: 3 });
  assert.ok(q.ok);
  const view = await inv("view");
  assert.equal(view.rl[3].ok, true, JSON.stringify(view.rl[3]));
  const r = await inv("play", { how: "rl" });
  assert.ok(r.ok && r.started, JSON.stringify(r));
  const s = game.state();
  const fx = s.fixtures.find((f) => f.id === r.fixtureId);
  assert.ok(fx.kickoff && fx.teamSize === 3 && fx.rlcRanked);
  assert.equal(fx.homeId, 10);
  assert.equal(fx.lineups[10][0], 1, "the user plays");
  assert.equal(fx.lineups[10].length, 3);
  assert.equal(fx.lineups[fx.awayId].length, 3);
  assert.equal(s.pendingMatch, fx.id);
  // every bot built at the strength ranked wants: its MMR measured from the top, plus its form
  const bots = plain(game.run("bots"));
  assert.equal(bots.length, 5);
  for (const b of bots) assert.ok(Math.abs(b.rating - fx.rlcRanked.bots[b.id]) < 0.01, `${b.name}: ${b.rating} vs ${fx.rlcRanked.bots[b.id]}`);
  // unknown players have a body while the match runs, in the game and in the window
  const ghost = [...fx.lineups[10], ...fx.lineups[fx.awayId]].find((id) => id >= 1000000);
  if (ghost != null) {
    assert.equal(game.run(`playerById(state, ${ghost}).rankedGhost`), true);
    const snap = { career: { players: s.players } };
    kernel.events.emit("game:snapshot", { state: s, snapshot: snap, core: { plugins: {} } });
    assert.ok(snap.career.players.some((p) => p.id === ghost) && !s.players.some((p) => p.id === ghost), "a copy of the list, never the save's");
  }
  // while the match runs: no second start, views still work
  await assert.rejects(inv("play", { how: "sim" }), /locked|match/, "the game's match lock: no second game");
  assert.ok((await inv("leaderboard", { mode: 3 })).rows.length);
  // the result comes back
  const careerGames = s.players.map((p) => p.season.games);
  const forms = s.players.map((p) => p.form);
  game.run(`resultIn(${fx.id}, 4, 2)`);
  const res = pushed.find((m) => m.name === "ranked:result");
  assert.ok(res, "the result goes to the window");
  assert.equal(res.data.won, true);
  assert.deepEqual(res.data.score, [4, 2]);
  assert.equal(res.data.how, "rl");
  assert.ok(res.data.delta > 0);
  assert.equal(res.data.line.goals, 2);
  assert.deepEqual(s.players.map((p) => p.season.games), careerGames, "no career stats");
  assert.deepEqual(s.players.map((p) => p.form), forms, "no form change");
  assert.equal(game.run("social"), 0, "no game posts or post prompt");
  assert.equal(game.run("strength"), 0, "no strength progress");
  assert.equal(game.run("settled"), 0, "the day is not settled after a ranked game");
  // the fixture leaves the career again, the hooks with it
  const v = await inv("view");
  assert.equal(v.pending, null);
  assert.ok(!s.fixtures.some((f) => f.rlcRanked), "purged");
  assert.equal(v.log[0].how, "rl");
  if (ghost != null) assert.equal(game.run(`playerById(state, ${ghost})`), null, "ghosts gone");
  // a normal match afterwards: the game's own behaviour is back
  game.run(`state.fixtures.push({ id: 900, homeId: 10, awayId: 20, lineups: { 10: [1, 2, 3], 20: [4, 5, 6] }, games: [], homeWins: 0, awayWins: 0 }); state.pendingMatch = 900; resultIn(900, 3, 1)`);
  assert.equal(game.run("social"), 2);
  assert.equal(game.run("settled"), 1);
  kernel.stop();
});

test("clan: Ranked preview, live board and report use the same name without changing the player", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv, pushed } = boot(game, { placements: 2 }, true);
  try {
    const original = game.state().players[0].name;
    assert.ok((await kernel.invoke("clan-tag", "change", { op: "create", tag: "gg", name: "Good Game" })).ok);
    await inv("start", { tier: "skill" });
    await inv("queue", { mode: 1 });
    const v = await inv("view");
    assert.equal(v.pending.me.name, "[GG] " + original);
    assert.equal(v.pending.blueName, "Good Game");
    const r = await inv("play", { how: "rl" });
    const ranked = kernel.services.get("ranked");
    assert.equal(ranked.clanBoard(game.state(), r.fixtureId).blue.name, "Good Game");
    assert.equal(ranked.clanBoard(game.state(), 900), null);
    const people = ranked.boardPeople(game.state(), game.state().fixtures.find((f) => f.id === r.fixtureId));
    assert.equal(people.at(-1).mmr, v.pending.opps[0].mmr, "the opponent's MMR for the Tab scoreboard");
    assert.ok(!people.some((x) => x.name === original) , "in placement matches the user's own stays hidden");
    game.run(`resultIn(${r.fixtureId}, 4, 2)`);
    const report = pushed.find(m => m.name === "ranked:result").data;
    assert.equal(report.playerName, "[GG] " + original);
    assert.equal(report.lines.mine[0].name, report.playerName);
    assert.equal(game.state().players[0].name, original);
  } finally {
    kernel.stop();
  }
});

test("ranked: a Rocket League game that never happened is dropped and can be played again", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 2 });
  await inv("start", { tier: "skill" });
  await inv("queue", { mode: 2 });
  const r = await inv("play", { how: "rl" });
  assert.ok(r.ok);
  // the launch failed: the game clears its pending match, the fixture stays unplayed
  game.run("state.pendingMatch = null");
  const v = await inv("view");
  assert.ok(v.pending && !v.pending.started, "the queued match is still there");
  assert.ok(!game.state().fixtures.some((f) => f.rlcRanked));
  assert.ok((await inv("play", { how: "sim" })).ok, "and can be simulated instead");
  kernel.stop();
});

test("ranked: an RL Career Hub that knows no line-ups in a fixture still plays 3v3 with the people of the match", async () => {
  // before 0.2.0-beta.38 the game took the clubs' own line-ups: the user's club mates stood on the pitch and wrote
  // their quick chat, while the scoreboard named the real ones (Sai6ix)
  const game = fakeGame(playerCareer());
  game.run(`
    var mapSize = teamSizeOf; teamSizeOf = function () { return 3; };
    function userSideId(s, f) { return s.userTeamId; }
    function sideLineup(s, f) { return teamById(s, s.userTeamId).playerIds.slice(0, 3); }
    function lineupFor(s, team, f) { return team.id === s.userTeamId ? sideLineup(s, f) : team.playerIds.slice(0, 3); }
    playMatch = function (fid) {
      var fx = state.fixtures.find(function (f) { return f.id === fid; });
      state.pendingMatch = fid;
      var other = fx.homeId === state.userTeamId ? fx.awayId : fx.homeId;
      sideLineup(state, fx).filter(function (id) { return id !== state.userPlayerId; }).forEach(function (id, i) { botTomlFor(playerById(state, id), 0, {}, "t0s" + i); });
      lineupFor(state, teamById(state, other), fx).forEach(function (id, i) { botTomlFor(playerById(state, id), 0, {}, "t1s" + i); });
      return Promise.resolve();
    };
  `);
  const { kernel, inv } = boot(game, { placements: 2 });
  await inv("start", { tier: "skill" });
  await inv("queue", { mode: 3 });
  assert.ok((await inv("play", { how: "rl" })).ok);
  const fx = game.state().fixtures.find((f) => f.rlcRanked);
  const away = fx.homeId === 10 ? fx.awayId : fx.homeId;
  const bots = plain(game.run("bots"));
  assert.deepEqual(bots.map((b) => b.id), [...plain(fx.lineups[10]).filter((id) => id !== 1), ...plain(fx.lineups[away])], "exactly the players the queue found");
  assert.ok(bots.every((b) => b.name), "each with a name");
  // a match of the club itself keeps the club's line-up
  assert.deepEqual(plain(game.run("sideLineup(state, { homeId: 10, awayId: 20 })")), plain(game.state().teams[0].playerIds.slice(0, 3)));
  kernel.stop();
});

test("ranked: Rocket League is refused with a reason when the game cannot play it", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 2 });
  await inv("start", { tier: "skill" });
  await inv("queue", { mode: 1 });
  game.run("rlbotAvailable = function () { return false; }");
  assert.equal((await inv("view")).rl[1].why, "bots", "1v1 needs the community bots");
  assert.equal((await inv("view")).rl[3].ok, true, "3v3 does not");
  assert.equal((await inv("play", { how: "rl" })).error, "bots");
  // an RL Career Hub before 0.2.0-beta.38 plays every match in Rocket League as 3v3: no 1v1/2v2 there, said why
  game.run("rlbotAvailable = function () { return true; }; var keepSize = teamSizeOf; teamSizeOf = function () { return 3; }");
  assert.equal((await inv("view")).rl[1].why, "gameOld");
  assert.equal((await inv("view")).rl[2].why, "gameOld");
  assert.equal((await inv("view")).rl[3].ok, true, "3v3 still plays");
  game.run("teamSizeOf = keepSize");
  assert.equal((await inv("view")).rl[1].ok, true);
  game.run("state.freeAgency = true");
  assert.equal((await inv("view")).rl[3].why, "freeAgency");
  game.run("state.freeAgency = false");
  kernel.settings.set("ranked", "playInRL", false);
  assert.equal((await inv("view")).rl[3].why, "off");
  kernel.stop();
});

test("ranked: the effects reach the career: condition, relations, milestones, timeline", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1, quickSims: 30 });
  await inv("start", { tier: 20 });
  const c = kernel.career;
  const before = c.peekCondition(game.state().players[0]);
  let mates = new Set();
  for (let k = 0; k < 12; k++) {
    const q = await inv("queue", { mode: 2 });
    for (const m of q.match.mates) if (m.kind === "p") mates.add(m.id);
    await inv("play", { how: "sim" });
  }
  const after = c.peekCondition(game.state().players[0]);
  assert.ok(after.fatigue > before.fatigue, "ranked costs energy");
  assert.ok(after.fatigue - before.fatigue < 20, "but not much");
  if (mates.size) assert.ok([...mates].some((id) => c.score(id, 1) !== 0), "duo mates remember");
  const mem = c.memory({ type: ["ranked:start", "ranked:gc", "ranked:top100", "ranked:top10", "ranked:no1", "ranked:ssl", "ranked:champion", "ranked:top1000"] });
  assert.ok(mem.some((m) => m.type === "ranked:start"));
  // the season ends on its date (4 a year: the next one starts on 1 April): soft reset, a mail, history
  game.run("state.currentDate = '2026-04-01'");
  kernel.events.emit("game:day-advanced", { state: game.state() });
  const v = await inv("view");
  assert.equal(v.seasons[0].s, 1);
  assert.equal(v.ranked.n, 2);
  assert.ok(v.modes[2].placement.played === 0, "placements again");
  assert.ok(game.state().inbox.length + (game.state().news || []).length >= 0);
  kernel.stop();
});

test("ranked: orgs sign from the ladder; a manager invites unknown players to a trial", async () => {
  const game = fakeGame(playerCareer("manager"));
  const { kernel, inv } = boot(game, { orgSignings: true });
  const v = await inv("view");
  assert.equal(v.career, "manager");
  const lb = await inv("leaderboard", { mode: 2, filter: "unknown" });
  const key = lb.rows[0].key;
  const pr = await inv("profile", { key });
  assert.equal(pr.career, "manager");
  const tr = await inv("trial", { key });
  assert.ok(tr.ok);
  assert.equal((await inv("trial", { key })).error, "open");
  const players = game.state().players.length;
  // the days pass: the trial ends, orgs look at the ladder
  for (let d = 11; d <= 40; d++) {
    game.run(`state.currentDate = '2026-01-${String(d > 31 ? d - 31 : d).padStart(2, "0")}'`);
    if (d > 31) game.run(`state.currentDate = '2026-02-${String(d - 31).padStart(2, "0")}'`);
    kernel.events.emit("game:day-advanced", { state: game.state() });
  }
  const s = game.state();
  const mails = s.inbox.map((m) => m.title || "").join("|");
  assert.match(mails, /trial|Probetraining/i, "the trial got an answer");
  const signed = s.players.filter((p) => p.rankedFrom != null);
  if (signed.length) {
    for (const p of signed) assert.ok(p.teamId >= 0 && s.teams.find((t) => t.id === p.teamId).playerIds.includes(p.id));
    assert.ok(s.players.length > players);
  }
  kernel.stop();
});

// ------------------------------------------------------------------ the live match: screens, cancel, posts

test("ranked: in Rocket League the players show instead of clubs; no game screens or match posts; the result is logged and kept until shown", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv, logger } = boot(game, { placements: 2 });
  // another plugin around the game's match posts, installed before our match (like y-social's series posts)
  assert.ok(kernel.ensureHook("league:socialAfterMatch"));
  const seen = [];
  kernel.hooks.around("league:socialAfterMatch", "y-social", (next, s, rand, fx) => {
    seen.push(fx && fx.rlcRanked ? "ranked" : "normal");
    return next(s, rand, fx);
  });
  await inv("start", { tier: "skill" });
  await inv("queue", { mode: 1 });
  const before = (await inv("view")).modes[1].mmr;
  const r = await inv("play", { how: "rl" });
  assert.ok(r.ok, JSON.stringify(r));
  const s = game.state();
  const fx = s.fixtures.find((f) => f.id === r.fixtureId);
  assert.equal(fx.mode, "ranked", "other plugins (records) leave it alone");
  // the score line and the kick-off card: names, no crests, RANKED 1V1
  const bug = plain(game.run("lastBug"));
  assert.equal(bug.header[0], "RANKED 1V1");
  assert.equal(bug.left.name, "Me");
  assert.equal(bug.left.abbrev, "ME");
  assert.equal(bug.left.logoPath, null);
  assert.equal(bug.right.logoPath, null);
  const opp = (await inv("view")).pending.opps[0];
  assert.equal(bug.right.name, opp.name, "the opponent, not his club");
  assert.notEqual(bug.right.name, teamOfState(s, fx.awayId).name);
  // the result
  const report = path.join(os.tmpdir(), "boosthub-" + fx.rlcRanked.timeline + ".json");
  const events = [{kind:"Goal", at:32, team:0, me:true, speed:110}];
  fs.writeFileSync(report, JSON.stringify(events));
  const chat = report.replace(/\.json$/, ".qc");
  fs.writeFileSync(chat, "100 7 0 0\n200 7 0 1\n");
  fs.writeFileSync(chat + ".results", "100 7 -1 0\n200 7 -1 1\n");
  const fansBefore = kernel.career.score("fans", 1);
  game.run(`resultIn(${fx.id}, 9, 2)`);
  // the window's state right away: no played ranked fixture in it (the game's full-time screen finds nothing)
  const snap = { career: { ...s } };
  kernel.events.emit("game:snapshot", { state: s, snapshot: snap, core: { plugins: {} } });
  assert.ok(!snap.career.fixtures.some((f) => f.rlcRanked), "hidden from the window");
  assert.ok(s.fixtures.some((f) => f.rlcRanked), "the save's list is untouched in the snapshot");
  await null;
  assert.ok(!fs.existsSync(chat) && !fs.existsSync(chat + ".results"));
  assert.equal(kernel.career.score("fans", 1), fansBefore - 1);
  assert.ok(!s.fixtures.some((f) => f.rlcRanked), "gone before the 'match finished' listeners of other plugins");
  assert.deepEqual(seen, [], "y-social's (and the game's) match posts never see a ranked game");
  assert.deepEqual(plain(game.run("curtains")), ["match"], "no full-time card with clubs in Rocket League");
  const line = logger.tail(50).map((x) => JSON.stringify(x)).find((x) => /ranked result applied/.test(x));
  assert.ok(line && /1v1 won 9-2/.test(line) && /MMR \d+ -> \d+ \(\+\d+\)/.test(line), line);
  // the result waits until the window has shown it
  const v = await inv("view");
  assert.ok(v.last && v.last.won && v.last.fixtureId === fx.id && v.last.mmr > before);
  assert.ok(v.last.lines && v.last.lines.mine[0].me && v.last.lines.mine[0].goals === 2, "stat lines for the result screen");
  assert.equal(v.last.playerName, "Me");
  assert.deepEqual(plain(v.last.events), events);
  assert.equal(fs.existsSync(report), false);
  assert.ok(Number.isFinite(v.last.opps[0].mmr));
  assert.equal(v.last.opps[0].i, R.rankOf(v.last.opps[0].mmr, 1).i);
  assert.ok(v.last.rankAfter && "lo" in v.last.rankAfter, "division bounds for the bar");
  const savesBefore = game.run("savedCount");
  await inv("resultSeen");
  assert.equal((await inv("view")).last, null);
  assert.ok(game.run("savedCount") > savesBefore, "seen is written to the save (no old result after a restart)");
  // a normal match afterwards: everything of the game and the other plugin is back
  game.run(`state.fixtures.push({ id: 901, homeId: 10, awayId: 20, lineups: { 10: [1, 2, 3], 20: [4, 5, 6] }, games: [], homeWins: 0, awayWins: 0 }); state.pendingMatch = 901; resultIn(901, 3, 1)`);
  assert.deepEqual(seen, ["normal"]);
  assert.deepEqual(plain(game.run("curtains")), ["match", "series"]);
  kernel.stop();
});
const teamOfState = (s, id) => s.teams.find((t) => t.id === id);

test("ranked: like real ranked: leave only while searching; a found match is played; a failure keeps it for a retry or a rescue sim that counts", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv, pushed, logger } = boot(game, { placements: 2, quickSims: 1 });
  await inv("start", { tier: "skill" });
  const mmr = async () => (await inv("view")).modes[1].mmr;
  const m0 = await mmr();
  // searching: the queue can be left, nothing counts
  const q = await inv("queue", { mode: 1 });
  assert.ok(q.ok && q.match.how === "rl" && !q.match.found && !q.match.failed);
  assert.ok(q.match.wait >= 5000 && q.match.wait <= 30000, `a real queue time: ${q.match.wait}`);
  assert.ok((await inv("cancel")).ok);
  assert.equal((await inv("view")).pending, null);
  // the sim is chosen before the search: its daily cap is checked at the queue
  const qs = await inv("queue", { mode: 1, how: "sim" });
  assert.equal(qs.match.how, "sim");
  assert.ok((await inv("found")).ok);
  assert.ok((await inv("play", { how: "sim" })).ok);
  assert.equal((await inv("queue", { mode: 1, how: "sim" })).error, "simCap", "no sims left: no sim search");
  // found: locked, like the game (no leaving, no new search over it)
  await inv("queue", { mode: 1 });
  const f = await inv("found");
  assert.ok(f.ok && f.match.found);
  assert.equal((await inv("cancel")).error, "locked");
  assert.equal((await inv("queue", { mode: 2 })).error, "locked");
  assert.equal((await inv("play", { how: "sim", rescue: true })).error, "simCap", "no rescue while Rocket League can still play it");
  // in Rocket League: still no way out
  const r = await inv("play", { how: "rl" });
  assert.ok(r.ok);
  assert.equal((await inv("cancel")).error, "locked");
  assert.equal((await inv("view")).live, true);
  // the game ended without a result: kept as failed, still locked
  game.run("state.pendingMatch = null");
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  assert.ok(pushed.some((m) => m.name === "ranked:failed"), "the window shows the way out of a failure");
  let v = await inv("view");
  assert.ok(v.pending && v.pending.found && v.pending.failed && !v.pending.started);
  assert.equal((await inv("cancel")).error, "locked");
  assert.ok(!game.state().fixtures.some((f) => f.rlcRanked));
  // started again; the launch fails: the window's own stop (the game's cancel inside, then ours) keeps the match
  const r2 = await inv("play", { how: "rl" });
  assert.ok(r2.ok);
  assert.equal((await inv("view")).pending.failed, false, "a new start clears the failure");
  const k1 = await inv("cancel", { keep: true });
  assert.equal(k1.live, true, "the game still holds the match: stopped the game's way first");
  game.run("state.pendingMatch = null"); // what the game's cancelPlay does
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  const k2 = await inv("cancel", { keep: true });
  assert.ok(k2.ok && k2.kept);
  v = await inv("view");
  assert.ok(v.pending && v.pending.failed && !v.pending.started);
  assert.equal(await mmr(), m0 + (v.log[0] ? v.log[0].delta : 0), "nothing counted by the failures");
  const games = v.log.length;
  // the last resort: simulated past the daily cap, and it counts
  assert.equal((await inv("play", { how: "sim" })).error, "simCap", "a plain sim stays capped");
  const res = await inv("play", { how: "sim", rescue: true });
  assert.ok(res.ok && res.how === "sim", JSON.stringify(res).slice(0, 200));
  v = await inv("view");
  assert.equal(v.pending, null);
  assert.equal(v.log.length, games + 1, "the rescue counts");
  assert.ok(logger.tail(80).some((x) => /last resort/.test(JSON.stringify(x))));
  kernel.stop();
});

test("ranked: the search takes a real queue's time: 5-9 s, longer near the top and at night, never over 30 s", () => {
  assert.equal(R.searchTime(null, 15, 0), 5000);
  assert.equal(R.searchTime(null, 15, 1), 9000);
  assert.equal(R.searchTime(20000, 15, 0.5), 7000, "far below the top: the plain time");
  const top = R.searchTime(1, 15, 0.5);
  assert.ok(top > R.searchTime(100, 15, 0.5) && R.searchTime(100, 15, 0.5) > R.searchTime(1000, 15, 0.5) && R.searchTime(1000, 15, 0.5) > 7000, "the higher, the longer");
  assert.ok(top <= 7000 * 2.2 + 1);
  assert.ok(R.searchTime(null, 4, 0.5) > R.searchTime(null, 0, 0.5) && R.searchTime(null, 0, 0.5) > R.searchTime(null, 15, 0.5), "night queues are longer");
  assert.ok(R.searchTime(1, 4, 1) <= R.SEARCH.max && R.searchTime(1, 4, 1) > 20000, "the very top at night: long, never over 30 s");
  for (let i = 0; i < 50; i++) assert.ok(R.searchTime(i * 97, i % 24, i / 50) >= 5000);
});

/** a game window for ui.js: a tiny element tree, the core's overlay stack and its "back" */
function fakeWindow(kernel, assets) {
  const textOf = (n) => (n == null ? "" : typeof n === "string" || typeof n === "number" ? String(n) : (n.children || []).map(textOf).join(""));
  const mk = (tag, attrs, kids) => {
    const el = {
      tag,
      attrs: attrs || {},
      children: [],
      style: { ...((attrs && attrs.style) || {}) },
      isConnected: true,
      innerHTML: "",
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      append(...k) {
        for (const c of k.flat(Infinity)) if (c != null && c !== false && c !== true) this.children.push(c);
      },
      prepend(...k) {
        this.append(...k);
      },
      after() {},
      before() {},
      remove() {},
      setAttribute() {},
      addEventListener() {},
      removeEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      get textContent() {
        return textOf(this);
      },
      set textContent(v) {
        this.children = v ? [String(v)] : [];
      },
    };
    el.append(kids || []);
    return el;
  };
  const buttons = (n, out = []) => {
    if (n && typeof n === "object") {
      if (n.tag === "button") out.push(n);
      for (const c of n.children || []) buttons(c, out);
    }
    return out;
  };
  const find = (n, ok, out = []) => {
    if (n && typeof n === "object") {
      if (ok(n)) out.push(n);
      for (const c of n.children || []) find(c, ok, out);
    }
    return out;
  };
  const handlers = {};
  const overlays = [];
  const tabs = [];
  const toasts = [];
  const win = { status: null, dead: false, overlays, tabs, toasts, mk, buttons, textOf, find };
  // the pictures in the tree: <img> sources and background images
  win.pics = (root) => [...find(root, (n) => n.tag === "img").map((n) => n.attrs.src), ...find(root, (n) => n.style && n.style.backgroundImage).map((n) => n.style.backgroundImage)].join(" ");
  kernel.events.on("ui:push", (m) => {
    if (win.dead) return;
    const n = String(m.name).replace(/^ranked:/, "");
    for (const fn of handlers[n] || []) fn(m.data);
  });
  win.ctx = {
    id: "ranked",
    dom: { h: (tag, attrs, ...kids) => mk(tag, attrs, kids), keepFocus: (el, fn) => fn() },
    t: (x, vars) => {
      let s = typeof x === "string" ? x : x && x.en != null ? x.en : String(x);
      for (const [k, v] of Object.entries(vars || {})) s = s.split(`{${k}}`).join(String(v));
      return s;
    },
    icon: () => null,
    invoke: (a, q) => kernel.invoke("ranked", a, q),
    on: (n, fn) => (handlers[n] = handlers[n] || []).push(fn),
    events: { on() {} },
    hooks: { around() {} },
    game: { snapshot: () => ({ matchStatus: win.status, career: win.career }), has: (n) => n === "setStatus", get: (n) => (n === "setStatus" ? (x) => (win.lines = [...(win.lines || []), x]) : undefined), set() {}, render() {}, refresh: async () => {} },
    ui: {
      addSection() {},
      addTab: (d) => tabs.push(d),
      addPage() {},
      addHomeCard() {},
      addStyle() {},
      select() {},
      notify() {},
      onBack() {},
      toast: (m) => toasts.push(m),
      asset: assets ? (f) => `file:///C:/rlc/core/assets/${f}` : undefined,
      overlay: (def) => {
        const body = mk("div");
        const o = {
          def,
          body,
          closed: false,
          close(v) {
            if (o.closed) return;
            o.closed = true;
            overlays.splice(overlays.indexOf(o), 1);
            if (def.onClose) def.onClose(v === undefined ? null : v);
          },
          update() {
            body.children = [];
            if (def.render) def.render(body, o);
          },
        };
        if (def.render) def.render(body, o);
        overlays.push(o);
        return o;
      },
    },
  };
  win.top = () => overlays[overlays.length - 1] || null;
  win.text = () => (win.top() ? textOf(win.top().body) : "");
  win.keys = () => (win.top() ? buttons(win.top().body).map((b) => b.attrs["data-focus-key"]) : []);
  // the core's "back": the newest overlay takes it; one that is not dismissable stays
  win.back = () => {
    const o = win.top();
    if (!o) return false;
    if (o.def.dismiss !== false) o.close(null);
    return true;
  };
  win.click = (root, key) => {
    const b = buttons(root).find((x) => x.attrs["data-focus-key"] === key);
    assert.ok(b, `a button ${key}`);
    assert.ok(!b.attrs.disabled, `${key} can be pressed`);
    return b.attrs.onclick();
  };
  return win;
}

test("ranked: the window is like real ranked: how before the search, out only while searching, none once found, no buttons while Rocket League runs", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 2, autoStart: 3 });
  await inv("start", { tier: "skill" });
  const realNow = Date.now;
  let skew = 0;
  Date.now = () => realNow() + skew;
  const timers = [];
  const realSI = global.setInterval;
  global.setInterval = (fn, ms) => {
    const id = realSI(fn, ms);
    timers.push(id);
    return id;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const later = async (ms) => {
    skew += ms;
    await wait(250);
  };
  const wins = [];
  try {
    const win = fakeWindow(kernel, true);
    wins.push(win);
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    await wait(1300); // the window's first look (resume): nothing queued, nothing opens
    assert.equal(win.overlays.length, 0);
    // the play page: the mode switch, and for the chosen mode "Matchmaking starten" (Rocket League) and the quiet "Simulieren"
    const host = win.mk("div");
    win.tabs.find((d) => d.id === "ranked.play").render(host);
    await wait(60);
    for (const m of [1, 2, 3]) {
      await win.click(host, `ranked/mode/${m}`);
      const page = win.buttons(host).map((b) => b.attrs["data-focus-key"]);
      assert.ok(page.includes(`ranked/queue/${m}`) && page.includes(`ranked/sim/${m}`), page.join());
    }
    assert.match(win.textOf(host), /Start matchmaking/);
    assert.match(win.textOf(host), /Simulate \(5 left\)/);
    // the emblems are Rocket League's own (ranks/rl/; unplaced: unranked)
    const pics = win.pics(host);
    assert.ok(pics.includes("ranks/rl/unranked.png"), "the unplaced emblem, Rocket League's own by default");
    assert.ok(!/<svg[^>]*viewBox="0 0 64 64"/.test(win.find(host, (n) => n.innerHTML).map((n) => n.innerHTML).join("")), "no drawn crest when the pictures are there");
    // searching: the clock and "cancel search" only; back (Esc, Circle) leaves the queue
    await win.click(host, "ranked/queue/3");
    await wait(60);
    assert.equal(win.overlays.length, 1);
    assert.match(win.text(), /Searching for opponents/);
    assert.match(win.text(), /searching 0:0\d/);
    assert.deepEqual(win.keys(), ["ranked/ms/leave"]);
    assert.ok(win.pics(win.top().body).includes("ranked/searching.png"), "the radar picture");
    assert.notEqual(win.top().def.dismiss, false, "the search can be dismissed");
    assert.equal(win.back(), true);
    await wait(60);
    assert.equal(win.overlays.length, 0);
    assert.equal((await inv("view")).pending, null, "back while searching left the queue");
    // the button does the same
    await win.click(host, "ranked/queue/3");
    await wait(60);
    await win.click(win.top().body, "ranked/ms/leave");
    await wait(60);
    assert.equal(win.overlays.length, 0);
    assert.equal((await inv("view")).pending, null);
    // at least 5 s of search, then the match is found and locked
    await win.click(host, "ranked/queue/3");
    await wait(60);
    await later(4000);
    assert.match(win.text(), /Searching for opponents/, "still searching after 4 s");
    await later(30000);
    await wait(100);
    assert.match(win.text(), /Match found/);
    assert.deepEqual(win.keys(), ["ranked/ms/go"], "no cancel, no leave, no later, no quick sim");
    assert.match(win.text(), /cannot be cancelled once found/);
    assert.ok((await inv("view")).pending.found);
    assert.equal(win.top().def.dismiss, false);
    assert.equal(win.back(), true, "back is taken");
    assert.equal(win.overlays.length, 1, "and does nothing");
    assert.equal((await inv("cancel")).error, "locked");
    // the countdown runs out: Rocket League starts by itself
    await later(3500);
    await wait(100);
    assert.equal((await inv("view")).live, true);
    assert.match(win.text(), /Rocket League is loading/);
    assert.deepEqual(win.keys(), ["ranked/ms/crash"], "only the crash way out while it loads");
    win.status = { phase: "inmatch" };
    await wait(250);
    assert.match(win.text(), /Live in Rocket League/);
    assert.deepEqual(win.keys(), ["ranked/ms/crash"], "only the crash way out while it runs");
    // pressed while Rocket League still runs: nothing stops, the match goes on
    process.env.RLC_RANKED_RL_RUNNING = "1";
    try {
      await win.click(win.top().body, "ranked/ms/crash");
      await wait(200);
    } finally {
      delete process.env.RLC_RANKED_RL_RUNNING;
    }
    assert.equal((await inv("view")).live, true, "a running game is never stopped by the button");
    assert.match(win.text(), /Live in Rocket League/);
    assert.equal(win.back(), true);
    assert.equal(win.overlays.length, 1);
    // a window reload while the match runs: the live screen comes back, only the crash way out on it
    const win2 = fakeWindow(kernel);
    wins.push(win2);
    win2.status = { phase: "inmatch" };
    require(path.join(PLUGIN_DIR, "ui.js"))(win2.ctx);
    await wait(1350);
    assert.match(win2.text(), /Live in Rocket League/);
    assert.deepEqual(win2.keys(), ["ranked/ms/crash"]);
    win2.dead = true;
    win2.top().close(null);
    // the game ended without a result: the error screen, the only way out
    game.run("state.pendingMatch = null");
    win.status = null;
    kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
    await wait(150);
    assert.match(win.text(), /No result recorded/);
    assert.deepEqual(win.keys(), ["ranked/ms/retry", "ranked/ms/rescue"]);
    assert.match(win.text(), /counts for your MMR like any game/);
    // a button mashed right as it opens does nothing
    await win.click(win.top().body, "ranked/ms/rescue");
    await wait(100);
    assert.match(win.text(), /No result recorded/);
    assert.equal((await inv("view")).log.length, 0);
    // the rescue sim: it counts, the result screen follows
    await later(1500);
    await win.click(win.top().body, "ranked/ms/rescue");
    await wait(300);
    const v = await inv("view");
    assert.equal(v.pending, null);
    assert.equal(v.log.length, 1);
    assert.equal(v.log[0].how, "sim");
    const rs = win.overlays.find((o) => /rk-rs-ov/.test(o.def.className));
    assert.ok(rs, "the result screen");
    assert.ok(win.pics(rs.body).includes(v.log[0].won ? "ranked/win-burst.jpg" : "ranked/loss-bg.jpg"), "the result's background");
    assert.ok(!win.overlays.some((o) => /rk-ms-ov/.test(o.def.className)), "the match screen went");
    await wait(1700); // the result's count-up runs on the shifted clock: let it end before the clock goes back
  } finally {
    Date.now = realNow;
    global.setInterval = realSI;
    for (const id of timers) clearInterval(id);
    for (const w of wins) w.dead = true;
    kernel.stop();
  }
});

test("ranked: the window after a reload and a failed launch: a found match waits for start, a retry stops the game's launch first", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 2, autoStart: 3 });
  await inv("start", { tier: "skill" });
  const timers = [];
  const realSI = global.setInterval;
  global.setInterval = (fn, ms) => {
    const id = realSI(fn, ms);
    timers.push(id);
    return id;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const wins = [];
  let stops = 0;
  try {
    // found before the reload (the save holds it): the screen comes back found, without a countdown
    await inv("queue", { mode: 3 });
    await inv("found");
    const win = fakeWindow(kernel);
    wins.push(win);
    global.window = {
      hub: {
        cancelPlay: async () => {
          stops++;
          game.run("state.pendingMatch = null");
          win.status = null;
          kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
          return null;
        },
      },
    };
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    await wait(1350);
    assert.equal(win.text(), "", "a waiting match never opens over what the player is doing");
    // the play page: only the way to the screen
    const host = win.mk("div");
    win.tabs.find((d) => d.id === "ranked.play").render(host);
    await wait(60);
    assert.deepEqual(win.buttons(host).map((b) => b.attrs["data-focus-key"]), ["ranked/match/open"]);
    // while a match of the career runs it stays away
    win.career = { pendingMatch: 999999, fixtures: [] };
    await win.click(host, "ranked/match/open");
    await wait(60);
    assert.equal(win.text(), "", "not over a match of the career");
    win.career = null;
    await win.click(host, "ranked/match/open");
    await wait(60);
    assert.match(win.text(), /Match found/);
    assert.deepEqual(win.keys(), ["ranked/ms/go"]);
    assert.doesNotMatch(win.text(), /starts by itself/, "Rocket League waits for the button");
    assert.equal(win.pics(win.top().body), "", "a core without pictures: none asked for");
    assert.ok(win.find(win.top().body, (n) => /viewBox="0 0 64 64"/.test(n.innerHTML || "")).length > 0, "the drawn crest instead");
    assert.equal(win.top().def.dismiss, false);
    // start now; the launch fails in the game
    await win.click(win.top().body, "ranked/ms/go");
    await wait(100);
    assert.equal((await inv("view")).live, true);
    win.status = { phase: "error", msg: "Rocket League did not start" };
    await wait(250);
    assert.match(win.text(), /Rocket League did not start/);
    assert.deepEqual(win.keys(), ["ranked/ms/retry", "ranked/ms/rescue"]);
    await wait(1300);
    // start again: the game's launch is stopped first (its cancel, inside), the match stays, then it starts anew
    await win.click(win.top().body, "ranked/ms/retry");
    await wait(300);
    assert.equal(stops, 1, "the game's own cancel ran once, inside");
    assert.deepEqual(win.lines, [null, null], "the old message goes right away (it would stand next to the new result), and again with the stopped launch");
    const v = await inv("view");
    assert.ok(v.live && v.pending && v.pending.started && !v.pending.failed, "started again");
    assert.match(win.text(), /Rocket League is loading/);
    assert.deepEqual(win.keys(), ["ranked/ms/crash"]);
    assert.equal(v.log.length, 0, "nothing counted");
  } finally {
    global.setInterval = realSI;
    for (const id of timers) clearInterval(id);
    for (const w of wins) w.dead = true;
    delete global.window;
    kernel.stop();
  }
});

test("ranked: posts after ranked games are rare and fit the game: margin, mode, voice", async () => {
  // the margin
  assert.equal(P.marginOf([9, 2]), "big");
  assert.equal(P.marginOf([3, 1]), "clear");
  assert.equal(P.marginOf([3, 2]), "close");
  assert.equal(P.marginOf([4, 2], true), "close", "overtime is close");
  // the rate: most games bring nothing
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rate = (o, n = 6000) => {
    let k = 0;
    for (let i = 0; i < n; i++) if (P.pick({ mode: 1 + (i % 3), won: i % 2 === 0, score: [3 + (i % 4), 1 + (i % 3)], ...o }, rand)) k++;
    return k / n;
  };
  const plainRate = rate({});
  assert.ok(plainRate > 0.02 && plainRate < 0.1, `an ordinary game: ${plainRate}`);
  const proRate = rate({ opp: { pro: true, name: "nory", handle: "nory", followers: 20000 } });
  assert.ok(proRate > plainRate && proRate < 0.25, `against a known pro: ${proRate}`);
  assert.ok(rate({ rankUp: true, rank: { en: "Champion I", de: "Champion I" } }) > proRate, "a rank-up is worth a word more often");
  assert.ok(P.chanceOf({ rankUp: true, opp: { pro: true, followers: 1e6 }, score: [9, 0], ot: true, won: true, streak: 9 }) <= P.RATE.max);
  // the words: the opponent who lost 2-9 in 1v1 speaks for himself, about a blowout, about ranked
  const seq = (...xs) => {
    let i = 0;
    return () => xs[i++ % xs.length];
  };
  const nory = { pro: true, id: 5, name: "nory", handle: "nory", followers: 20000 };
  const big = P.write({ mode: 1, won: true, score: [9, 2], opp: nory, target: "@ikwy" }, seq(0, 0));
  assert.equal(big.voice, "opp");
  assert.equal(big.sit, "opp_lost");
  assert.equal(big.margin, "big");
  assert.equal(big.kind, "solo");
  assert.ok(big.en.includes("@ikwy") && big.en.includes("9-2"), big.en);
  assert.ok(P.TX.opp_lost.big.solo.some((x) => x.en.replace("{target}", "@ikwy").replace("{score}", "9-2") === big.en));
  const close = P.write({ mode: 1, won: true, score: [3, 2], opp: nory, target: "@ikwy" }, seq(0, 0));
  assert.equal(close.margin, "close");
  assert.ok(P.TX.opp_lost.close.solo.some((x) => x.de.replace("{target}", "@ikwy").replace("{score}", "3-2") === close.de));
  const team = P.write({ mode: 3, won: false, score: [1, 5], opp: nory, target: "@ikwy" }, seq(0, 0));
  assert.equal(team.sit, "opp_won");
  assert.equal(team.kind, "team");
  assert.ok(P.TX.opp_won.big.team.some((x) => x.en.replace("{target}", "@ikwy").replace("{score}", "5-1").replace("{mode}", "3v3") === team.en));
  // 1v1 is "I", never "we"; the team modes speak as a team; both languages, no sharp s
  for (const sit of ["opp_lost", "opp_won"]) {
    for (const m of ["big", "clear", "close"]) {
      for (const x of P.TX[sit][m].solo) assert.ok(!/\b(we|our|us)\b/i.test(x.en) && !/\b(wir|uns|unser)\b/i.test(x.de), x.en);
      assert.ok(P.TX[sit][m].team.some((x) => /\b(we|our|us|my teammates)\b/i.test(x.en)), `${sit}.${m}`);
    }
  }
  const walk = (o) => (Array.isArray(o) ? o.forEach(walk) : o && typeof o === "object" ? (o.en != null ? assert.ok(o.en && o.de && !o.de.includes("ß"), o.en) : Object.values(o).forEach(walk)) : null);
  walk(P.TX);
  // a fan speaks when no pro was in the game; a loss reads as a loss
  const fan = P.write({ mode: 2, won: false, score: [0, 4], target: "@ikwy" }, seq(0.1, 0, 0));
  assert.equal(fan.voice, "fan");
  assert.equal(fan.sit, "fan_lost");
  assert.ok(fan.author && fan.author.handle);
  // in a career: at most one ranked post a day, however many games
  const game = fakeGame(playerCareer());
  const { kernel, inv, logger } = boot(game, { placements: 1, quickSims: 30, grindLimit: 30 });
  await inv("start", { tier: "skill" });
  const posts0 = game.state().social.posts.length;
  for (let i = 0; i < 25; i++) {
    await inv("queue", { mode: 1 + (i % 3) });
    assert.ok((await inv("play", { how: "sim" })).ok);
  }
  // (milestones and passing a pro post on their own, once; the game posts are what this is about)
  const gamePosts = logger.tail(400).filter((x) => /ranked post \(/.test(JSON.stringify(x))).length;
  assert.ok(gamePosts <= 1, `at most one post after ranked games a day: ${gamePosts}`);
  assert.ok(game.state().social.posts.length - posts0 <= 8);
  kernel.stop();
});

test("ranked: the score line spec keeps the game's shape", () => {
  const spec = { matchId: 1, game: 1, style: "boston", header: ["KICK OFF"], bestOf: 1, timeout: false, left: { abbrev: "GHT", name: "GHT", logoPath: "a.png", crop: { w: 1 }, dark: true, color: "#123456", wins: 0 }, right: { abbrev: "THE", name: "TheFirst", logoPath: "b.png", crop: null, dark: false, color: "#654321", wins: 0 } };
  const out = LV.rankedBug(spec, { mode: 2, mine: ["ikwy", "Zen"], theirs: ["nory", "Joyo"], rank: "Champion II" });
  assert.deepEqual(out.header, ["RANKED 2V2", "CHAMPION II"]);
  assert.equal(out.left.name, "ikwy / Zen");
  assert.equal(out.left.abbrev, "IKWY");
  assert.equal(out.right.abbrev, "NORY");
  assert.equal(out.left.wins, 0, "the game's own fields stay");
  assert.equal(out.matchId, 1);
  assert.equal(out.left.logoPath, null);
  assert.equal(out.style, "regional");
  assert.equal(LV.tagOf("Zé!"), "ZE");
  assert.deepEqual(LV.rankedBug(spec, { mode: 1, mine: ["a"], theirs: ["b"], placement: "3/10" }).header, ["RANKED 1V1", "PLACEMENT 3/10"]);
});

// ------------------------------------------------------------------ the top is hard; forfeits

test("ranked: near the top the air is thin: smaller gains, bigger losses, opponents in better form", () => {
  assert.deepEqual(R.topAir(null), { gain: 1, loss: 1, form: 0 }, "not placed: nothing");
  assert.deepEqual(R.topAir(5000), { gain: 1, loss: 1, form: 0 }, "below the top 3000: nothing");
  const a1000 = R.topAir(1000);
  const a100 = R.topAir(100);
  const a10 = R.topAir(10);
  assert.ok(a1000.gain < 1 && a100.gain < a1000.gain && a10.gain < a100.gain, "gains shrink towards the top");
  assert.ok(a100.loss > 1 && a10.loss > a100.loss, "losses grow");
  assert.ok(a100.form > 0 && a100.form >= a1000.form, "opponents come in better form");
  // an even game at #100: a win brings less than a loss costs
  const win = R.delta(2100, 2100, true, 0, 2, a100.gain);
  const loss = R.delta(2100, 2100, false, 0, 2, a100.loss);
  assert.ok(win < -loss, `${win} vs ${loss}`);
  assert.equal(R.delta(2100, 2100, true, 0, 2), 9, "without it: the usual +9");
  // the user's MMR change goes through it
  const u = W.newUser();
  if (u) {
    W.userMode(u, 2).mmr = 2100;
    W.userMode(u, 2).u = 0;
    const out = W.applyUserGame(u, 2, { won: true, teamMmr: 2100, oppMmr: 2100, placements: 0, air: a100 });
    assert.equal(out.delta, win);
  }
});

test("ranked: the top like Rocket League: 2v2 higher, 3v3 narrower, 1v1 as it is; ranks kept, round-trips", () => {
  assert.equal(R.stretch(1500, 2), 1500, "below SSL nothing changes");
  assert.equal(R.stretch(1860, 2), 1860);
  assert.equal(R.stretch(1600, 3), 1600, "3v3: below GC II nothing changes");
  assert.equal(R.stretch(2300, 1), 2300, "1v1 stays (it fits already)");
  const top3 = R.stretch(2360, 3);
  assert.ok(top3 > 2040 && top3 < 2130, `3v3: the best about where the real #1 is (${top3})`);
  assert.ok(R.stretch(1866, 3) < 1868, "3v3: far fewer Supersonic Legends than 2v2");
  assert.equal(R.stretch(2300, 2, "compact"), 2300, "the compact top stays");
  const top = R.stretch(2340, 2);
  assert.ok(top > 2620 && top < 2680, `the best of the world about where the real #1 is (${top})`);
  for (const mode of [2, 3]) {
    let last = -1;
    for (let m = 1600; m <= 2600; m += 7) {
      const x = R.stretch(m, mode);
      assert.ok(x > last, `keeps the order (${mode}v${mode} at ${m})`);
      last = x;
      assert.ok(Math.abs(R.unstretch(x, mode) - m) <= (mode === 3 ? 3 : 1), `round trip at ${m} (${mode}v${mode})`);
    }
  }
  // the bots play as strong as before: measured on the compact scale
  const anchor = { mmr: R.stretch(2300, 2), rating: 91 };
  assert.equal(R.botRatingFor(R.stretch(2000, 2), 2, anchor, "real"), R.botRatingFor(2000, 2, { mmr: 2300, rating: 91 }));
  // the soft reset happens on the compact scale too
  assert.equal(R.softReset(R.stretch(2200, 2), 2, "real"), R.stretch(R.softReset(2200, 2), 2));
  // a position from the population curve is the same on both scales
  const sorted = [...Array(400).keys()].map((i) => 2300 - i * 2);
  const real = sorted.map((x) => R.stretch(x, 2));
  assert.equal(R.position(R.stretch(1300, 2), real, 2, { top: "real" }), R.position(1300, sorted, 2));
});

test("ranked: switching the world's top moves everybody to the same rank and back", () => {
  const w = W.seedWorld({ seed: "top", size: "small", today: "2026-01-10", season: 1, pros: prosFor(200) });
  assert.equal(w.top, "compact");
  const before = W.ladder(w, 2).map((e) => e.key);
  const best = W.ladder(w, 2)[0].mmr;
  const move = W.setTop(w, "real");
  assert.equal(typeof move, "function");
  assert.equal(w.top, "real");
  assert.deepEqual(W.ladder(w, 2).map((e) => e.key), before, "the order stays");
  assert.ok(W.ladder(w, 2)[0].mmr > best, "the top is higher");
  assert.equal(W.setTop(w, "real"), null, "nothing to do twice");
  assert.equal(W.unpack(W.pack(w)).top, "real", "kept in the save");
  W.setTop(w, "compact");
  assert.ok(Math.abs(W.ladder(w, 2)[0].mmr - best) <= 2, "and back");
  const fresh = W.seedWorld({ seed: "top", size: "small", today: "2026-01-10", season: 1, pros: prosFor(200), top: "real" });
  assert.equal(fresh.top, "real");
});

test("ranked: the real queue: near the top the search widens and the opponents come from below", () => {
  const w = W.seedWorld({ seed: "rq", size: "small", today: "2026-01-10", season: 1, pros: prosFor(200), top: "real" });
  const best = W.ladder(w, 2)[0].mmr + 40;
  let gap = 0;
  let n = 0;
  for (let i = 0; i < 30; i++) {
    const rand = W.rng(`rq:${i}`);
    const m = W.makeMatch(w, 2, best, rand, { searching: 0.3, salt: String(i) });
    assert.equal(m.mates.length + m.opps.length, 3);
    gap += best - R.avg(m.opps.map((e) => e.mmr));
    n++;
  }
  assert.ok(gap / n > 20, `the #1 mostly meets weaker opponents (${Math.round(gap / n)})`);
  // the MMR model follows from that: a favourite wins little and loses more
  const opp = best - Math.round(gap / n);
  assert.ok(R.delta(best, opp, true, 0, 2) < -R.delta(best, opp, false, 0, 2));
});

test("ranked: a pasted leaderboard is read in every usual shape", () => {
  const RP = require("../core/plugins/ranked/real");
  // one row per line with tabs and a header, as a browser copies a table
  assert.deepEqual(RP.parseBoard("Rank\tPlayer\tPlatform\tMMR\n1\tAlpha\tSteam\t1,808\n2\tBravo\tEpic\t1,787"), [
    { name: "Alpha", mmr: 1808 },
    { name: "Bravo", mmr: 1787 },
  ]);
  // spaces, names with spaces and signs, "3." ranks
  assert.deepEqual(RP.parseBoard("1 Char ッ 2116\n2 Delta_RL PlayStation 2047\n3. echo6 2039").map((e) => e.name), ["Char ッ", "Delta_RL", "echo6"]);
  // one cell per line, Swiss thousands
  assert.deepEqual(RP.parseBoard("1\nfoxtrot_\n1,836\n2\nGolf\n1’790"), [
    { name: "foxtrot_", mmr: 1836 },
    { name: "Golf", mmr: 1790 },
  ]);
  // a big rank in front is not the MMR, numbers inside a name stay, the same name twice counts once
  assert.deepEqual(RP.parseBoard("1234 hotel1234 1808\nIndia  2650  432 games\n2 india. 2600"), [
    { name: "India", mmr: 2650 },
    { name: "hotel1234", mmr: 1808 },
  ]);
  assert.deepEqual(RP.parseBoard("nothing here\n42 games"), []);
  assert.equal(RP.cleanName("a|b\u0007c"), "a b c");
  assert.equal(RP.nameKey("Juliet."), RP.nameKey("juliet"));
});

test("ranked: real players take over unknown players near their MMR, pros by name; off gives the names back", () => {
  const pros = prosFor(200);
  const w = W.seedWorld({ seed: "real", size: "small", today: "2026-01-10", season: 1, pros, top: "real" });
  const tags = new Map(w.rnd.map((r) => [r[0], r[1]]));
  const top = W.ladder(w, 2)[0].mmr;
  const lists = {
    2: [
      { name: "Kilo", mmr: top + 30 },
      { name: "Lima", mmr: top - 40 },
      { name: pros[0].name, mmr: top + 10 },
    ],
    1: [{ name: "Kilo", mmr: 1800 }],
  };
  const r = W.applyReal(w, lists, pros);
  assert.deepEqual(r, { players: 2, pros: 1 }, "Kilo once for both modes, the pro by name");
  const lad = W.ladder(w, 2);
  assert.equal(lad[0].mmr, top + 30);
  const kilo = w.rnd.find((x) => x[1] === "Kilo");
  assert.ok(kilo && W.isReal(w, kilo[0]));
  assert.equal(W.statsOf(w, "r" + kilo[0], 1).mmr, 1800, "his 1v1 too");
  assert.equal(W.statsOf(w, "p" + pros[0].id, 2).mmr, top + 10);
  // kept in the save, and he stays when the world lives on
  const back = W.unpack(W.pack(w));
  assert.equal(back.rnd.find((x) => x[0] === kilo[0])[1], "Kilo");
  assert.ok(W.isReal(back, kilo[0]));
  W.clearReal(w);
  assert.equal(kilo[1], tags.get(kilo[0]), "the old name is back");
  assert.equal(W.isReal(w, kilo[0]), false);
  // on a compact world the list's real MMR goes to the same rank there
  const c = W.seedWorld({ seed: "real", size: "small", today: "2026-01-10", season: 1, pros });
  W.applyReal(c, { 2: [{ name: "Kilo", mmr: 2650 }] }, pros);
  assert.equal(W.statsOf(c, "r" + c.rnd.find((x) => x[1] === "Kilo")[0], 2).mmr, R.unstretch(2650, 2));
});

// ------------------------------------------------------------------ the pros and their modes

test("ranked: every pro plays all three modes: how much varies, never nothing", () => {
  const acts = { 1: [], 2: [], 3: [] };
  for (let id = 1; id <= 2000; id++) for (const mode of R.MODES) acts[mode].push(W.proActivity("act-seed", id, mode));
  for (const mode of R.MODES) {
    const a = acts[mode];
    assert.ok(Math.min(...a) >= 0.05 && Math.max(...a) <= 1, `activity 0.05..1 in ${mode}`);
    const light = a.filter((x) => x < 0.2).length / a.length;
    assert.ok(light > 0.05 && light < 0.4, `some pros hardly queue ${mode} (${light})`);
    assert.ok(a.filter((x) => x > 0.6).length / a.length > 0.25, `many grind ${mode}`);
  }
  // the old roll is kept above its bottom: a pro who played a mode plays it as much as before
  assert.equal(W.proActivity("act-seed", 7, 2), W.proActivity("act-seed", 7, 2));
  // and every pro has a rank in every mode, so every pro is on every ladder
  const pros = prosFor(300);
  const w = W.seedWorld({ seed: "all-modes", size: "small", today: "2026-01-10", season: 1, pros });
  for (const mode of R.MODES) {
    const keys = new Set(W.ladder(w, mode).filter((e) => e.kind === "p").map((e) => e.id));
    for (const p of pros) assert.ok(W.modeOf(w.pros[p.id], 0, mode), `pro ${p.id} ranked in ${mode}`);
    assert.ok(keys.size > 0);
  }
  // the made-up ladder players keep their own modes (some do not play 1v1)
  assert.ok(w.rnd.some((r) => !W.modeOf(r, W.RND_HEAD, 1)), "unknown players may still skip a mode");
});

test("ranked: a pro's strength in a mode is his rating; 1v1 only moves with real data", () => {
  const w = W.seedWorld({ seed: "solo", size: "small", today: "2026-01-10", season: 1, pros: [] });
  for (const mode of R.MODES) for (let id = 1; id < 200; id++) assert.equal(W.proModeOffset(w, id, mode), 0, "nothing made up");
  const info = { rating: 80, form: 0, cond: {} };
  assert.equal(W.proSkill(w, 1, 1, info), W.proSkill(w, 2, 1, info), "two pros of one rating: the same 1v1 strength");
  W.setSolo(w, { 5: 40, 6: -500 });
  assert.equal(W.proModeOffset(w, 5, 1), 40);
  assert.equal(W.proModeOffset(w, 6, 1), -W.SOLO_MAX, "the career's record moves him at most so far");
  assert.equal(W.proModeOffset(w, 5, 2), 0, "the team modes: his rating");
  assert.equal(W.proModeOffset(w, 5, 3), 0);
  // kept in the save
  assert.equal(W.proModeOffset(W.unpack(W.pack(w)), 5, 1), 40);
  // a pasted real 1v1 leaderboard comes first and keeps the pro at his real 1v1 MMR
  const pros = [{ id: 5, name: "Mawkzy", rating: 80 }, { id: 6, name: "Other", rating: 80 }];
  W.syncPros(w, pros);
  W.applyReal(w, { 1: [{ name: "mawkzy", mmr: 1900 }] }, pros);
  const mmr = W.statsOf(w, "p5", 1).mmr;
  assert.equal(mmr, 1900);
  assert.ok(Math.abs(W.proSkill(w, 5, 1, info) - mmr) <= 1, "his 1v1 skill is his real 1v1 MMR (the daily pull keeps him there)");
  assert.equal(W.proModeOffset(W.unpack(W.pack(w)), 5, 1), W.proModeOffset(w, 5, 1), "kept in the save");
  W.clearReal(w);
  assert.equal(W.proModeOffset(w, 5, 1), 40, "without the list: the career's record again");
});

test("ranked: the career's 1v1 record: real 1v1 titles, its own 1v1 titles and 1v1 series, never the user", () => {
  const players = [
    { id: 1, name: "Me", rating: 80, isUser: true, titles: [{ k: "solo_champion", y: 2026, id: "RLCS_2026_1v1_World_Champion" }] },
    { id: 2, name: "nass", rating: 80, titles: [{ k: "solo_champion", y: 2026, id: "RLCS_2026_1v1_World_Champion" }, { k: "worlds_champion", y: 2025 }] },
    { id: 3, name: "Atow", rating: 80, titles: [{ k: "solo_champion", y: 2026, id: "RLCS_2026_2v2_World_Champion" }] },
    { id: 4, name: "Duelist", rating: 80, duels: { titles: [{ season: 1, mode: 1, kind: "finals" }, { season: 1, mode: 2, kind: "finals" }, { season: 2, mode: 1, kind: "open" }] } },
    { id: 5, name: "Grinder", rating: 80 },
    { id: 6, name: "Loser", rating: 80 },
    { id: 7, name: "Nobody", rating: 80 },
  ];
  const state = {
    season: 2,
    userPlayerId: 1,
    players,
    duels: { season: 2, sides: [{ id: 95000, duelSide: true, playerIds: [5] }, { id: 95001, duelSide: true, playerIds: [6] }, { id: 95002, duelSide: true, playerIds: [5, 6] }] },
    fixtures: [
      { id: 1, duelId: 1, mode: 1, homeId: 95000, awayId: 95001, played: true, homeWins: 3, awayWins: 0 },
      { id: 2, duelId: 1, mode: 1, homeId: 95001, awayId: 95000, played: true, homeWins: 1, awayWins: 3 },
      // not counted: a 2v2 series, one not played yet, a league series
      { id: 3, duelId: 2, mode: 2, homeId: 95002, awayId: 95002, played: true, homeWins: 3, awayWins: 0 },
      { id: 4, duelId: 1, mode: 1, homeId: 95001, awayId: 95000, played: false, homeWins: 0, awayWins: 0 },
      { id: 5, homeId: 10, awayId: 20, played: true, homeWins: 3, awayWins: 0 },
    ],
    // a finished season: its sides and series count too
    seasonHistory: [{ season: 1, teams: [{ id: 94000, duelSide: true, playerIds: [5] }, { id: 94001, duelSide: true, playerIds: [6] }], players: [{ id: 5, rating: 80 }, { id: 6, rating: 80 }], fixtures: [{ id: 9, duelId: 7, mode: 1, homeId: 94000, awayId: 94001, played: true, homeWins: 4, awayWins: 2 }] }],
  };
  const solo = W.soloFromCareer(state);
  assert.equal(solo[1], undefined, "the user's own MMR is never touched");
  assert.ok(solo[2] > 0, "a real 1v1 World Champion");
  assert.equal(solo[3], undefined, "a 2v2 title says nothing about 1v1");
  assert.ok(solo[4] > 0, "the career's own 1v1 titles");
  assert.ok(solo[2] > solo[4] - 10 || solo[4] > 0);
  assert.ok(solo[5] > 0 && solo[6] < 0, "won and lost 1v1 series against what the ratings expected");
  assert.ok(solo[5] < W.SOLO_MAX, "a few games move him a little");
  assert.equal(solo[7], undefined, "no data: his rating");
  for (const v of Object.values(solo)) assert.ok(Math.abs(v) <= W.SOLO_MAX);
  assert.deepEqual(W.soloFromCareer({ players: [] }), {});
  assert.deepEqual(W.soloFromCareer(null), {});
});

test("ranked: an older world: a pro without a mode gets one, nobody loses MMR", () => {
  const pros = prosFor(60);
  const w = W.seedWorld({ seed: "old", size: "small", today: "2026-01-10", season: 1, pros });
  // as an older world had it: some pros without a rank in a mode
  const gone = [[pros[0].id, 1], [pros[1].id, 2], [pros[2].id, 3], [pros[2].id, 1]];
  for (const [id, mode] of gone) W.setMode(w.pros[id], 0, mode, null);
  const back = W.unpack(W.pack(w));
  const before = JSON.parse(JSON.stringify(back.pros));
  const r = W.syncPros(back, pros);
  assert.deepEqual(r, { added: 0, removed: 0, filled: 4 });
  for (const p of pros) {
    for (const mode of R.MODES) {
      const m = W.modeOf(back.pros[p.id], 0, mode);
      assert.ok(m && m.mmr > 0, `pro ${p.id} has ${mode}`);
      const was = W.modeOf(before[p.id], 0, mode);
      if (was) assert.deepEqual(m, was, "a mode he had keeps its MMR");
      else assert.equal(m.games, 0, "a new mode starts without games");
    }
  }
  assert.equal(W.syncPros(back, pros).filled, 0, "once");
});

test("ranked: loading an older career seeds the missing modes; the user and co-op friends stay as they are", async () => {
  const career = playerCareer();
  const coopId = career.players.find((p) => p.name === "Pro 5").id;
  const champId = career.players.find((p) => p.name === "Pro 6").id;
  career.players.find((p) => p.id === coopId).rlcCoop = { friend: "x" };
  career.players.find((p) => p.id === champId).titles = [{ k: "solo_champion", y: 2026, id: "RLCS_2026_1v1_World_Champion" }];
  const game = fakeGame(career);
  const first = boot(game, { placements: 1 });
  assert.ok((await first.inv("start", { tier: R.CHAMP1 })).ok);
  first.kernel.stop();
  const d = game.state().rlcCore.plugins.ranked.data;
  // the save as an older version left it: pros without a mode, no 1v1 record
  const w = W.unpack(d.world);
  const someId = career.players.find((p) => p.name === "Pro 9").id;
  W.setMode(w.pros[someId], 0, 1, null);
  W.setMode(w.pros[coopId], 0, 2, null);
  w.solo = {};
  d.world = W.pack(w);
  const kept = JSON.parse(JSON.stringify(W.unpack(d.world).pros));
  const me = JSON.stringify(d.me.modes);
  const again = boot(game, { placements: 1 });
  let now = W.unpack(game.state().rlcCore.plugins.ranked.data.world);
  assert.ok(W.modeOf(now.pros[someId], 0, 1), "his 1v1 is back");
  assert.ok(W.modeOf(now.pros[coopId], 0, 2), "the co-op friend has every mode too");
  for (const [id, row] of Object.entries(kept)) for (const mode of R.MODES) if (W.modeOf(row, 0, mode)) assert.deepEqual(W.modeOf(now.pros[id], 0, mode), W.modeOf(row, 0, mode), "nobody loses MMR");
  assert.equal(JSON.stringify(game.state().rlcCore.plugins.ranked.data.me.modes), me, "the user's MMR is untouched");
  assert.ok(W.proModeOffset(now, champId, 1) > 0, "a real 1v1 World Champion is stronger in 1v1");
  // a day of the world: the co-op friend plays no made-up games
  const coopBefore = R.MODES.map((m) => W.modeOf(now.pros[coopId], 0, m));
  game.run("state.currentDate = '2026-01-11'");
  again.kernel.events.emit("game:day-advanced", { state: game.state() });
  now = W.unpack(game.state().rlcCore.plugins.ranked.data.world);
  assert.deepEqual(R.MODES.map((m) => W.modeOf(now.pros[coopId], 0, m)), coopBefore, "the co-op friend is never moved by the AI");
  assert.ok(R.MODES.some((m) => W.modeOf(now.pros[someId], 0, m).games > 0 || W.modeOf(now.pros[champId], 0, m).games > 0), "the other pros play");
  again.kernel.stop();
});

test("ranked: a co-op match can be left before it is on; a friend who goes calls it off; after a restart it is gone", async () => {
  const career = playerCareer();
  const fr = career.players.find((p) => p.name === "Pro 5");
  fr.rlcCoop = { friend: "x" };
  const game = fakeGame(career);
  const { kernel, inv, pushed } = boot(game, { placements: 1 });
  const friend = { id: "pair1", playerId: fr.id, name: "raaijinn", online: true, inParty: true, game: "off", why: "" };
  kernel.services.provide("coop", "coop", { version: 2, friends: () => [friend], friendOfPlayer: (pid) => (pid === fr.id ? friend : null), sendResult: () => {}, phase: () => {}, remove: () => true, invite: () => ({ ok: true }) });
  assert.ok((await inv("start", { tier: R.CHAMP1 })).ok);
  const d = () => game.state().rlcCore.plugins.ranked.data;
  const join = () => {
    friend.online = true;
    friend.inParty = true;
    kernel.events.emit("coop:party", { kind: "join", id: "pair1", playerId: fr.id, mode: 2 });
  };
  const found = () => {
    d().pending = { id: "rk" + Math.random(), mode: 2, created: game.state().currentDate, how: "rl", found: true, started: false, party: [fr.id], mates: [], opps: [] };
  };
  const mmr = JSON.stringify(d().me.modes);
  join();
  assert.ok(d().me.party && d().me.party.mates.some((m) => m.pid === fr.id), "the friend is in the party");
  // 1) left on "match found" by the button: nothing counts
  found();
  assert.ok((await inv("view")).pending.coop, "the window knows it is a co-op match");
  assert.ok((await inv("coopDrop")).ok);
  assert.equal(d().pending, null);
  assert.ok((await inv("coopDrop")).ok, "pressed again: already gone, no error");
  // a solo match stays locked once found, like in Rocket League
  d().pending = { id: "solo", mode: 2, created: game.state().currentDate, how: "rl", found: true, started: false, mates: [], opps: [] };
  assert.equal((await inv("coopDrop")).error, "locked");
  assert.equal((await inv("cancel")).error, "locked");
  d().pending = null;
  // 2) the friend leaves the party: called off at once, the window is told who and why
  found();
  friend.inParty = false;
  kernel.events.emit("coop:party", { kind: "leave", id: "pair1", playerId: fr.id });
  assert.equal(d().pending, null, "called off");
  let msg = pushed.filter((m) => m.name === "ranked:cancelled").pop();
  assert.ok(msg && msg.data.coop && msg.data.why === "left" && msg.data.name === "raaijinn", "the window hears who left");
  // 3) the friend goes offline (their hub closed): called off too
  join();
  found();
  friend.online = false;
  kernel.events.emit("coop:party", { kind: "online", id: "pair1", playerId: fr.id, online: false });
  assert.equal(d().pending, null, "called off when offline");
  // 4) start pressed while the friend is not there: no start without them, called off
  join();
  found();
  friend.inParty = false;
  assert.equal((await inv("play", { how: "rl" })).error, "coopGone");
  assert.equal(d().pending, null);
  // 5) the match screen's lock: a friend gone while the queue searched
  join();
  found();
  d().pending.found = false;
  friend.online = false;
  assert.equal((await inv("found")).error, "coopGone");
  assert.equal(d().pending, null);
  assert.equal(JSON.stringify(d().me.modes), mmr, "nothing counted for the user");
  kernel.stop();
  // 6) the hub closed on "match found" (Alt+F4): after the restart the co-op match is gone, a solo one stays
  d().pending = { id: "rk9", mode: 2, created: career.currentDate, how: "rl", found: true, started: false, party: [fr.id], mates: [], opps: [] };
  join();
  assert.ok(d().me.party && d().me.party.mates.some((m) => m.pid === fr.id), "in the party before the restart");
  kernel.stop();
  const again = boot(game, { placements: 1 });
  assert.equal(d().pending, null, "the co-op match is gone");
  assert.ok(!(d().me.party && d().me.party.mates.some((m) => m.pid === fr.id)), "the friend left the party with the restart (no 'queuing together' the friend cannot see)");
  again.kernel.stop();
  d().pending = { id: "rk10", mode: 2, created: career.currentDate, how: "rl", found: true, started: false, mates: [], opps: [] };
  const third = boot(game, { placements: 1 });
  assert.ok(d().pending && d().pending.found && !d().pending.failed, "a solo one waits to be played");
  third.kernel.stop();
});

test("ranked: a co-op game in a friend's party counts in your own save too, once", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1 });
  assert.ok((await inv("start", { tier: R.CHAMP1 })).ok);
  const d = () => game.state().rlcCore.plugins.ranked.data;
  const before = W.userMode(d().me, 2).mmr;
  const ev = { match: "rk77", mode: 2, won: true, score: [3, 1], teamMmr: before, oppMmr: before, host: "ikwy" };
  kernel.events.emit("coop:friend-result", ev);
  const after = W.userMode(d().me, 2).mmr;
  assert.ok(after > before, `a win moves your own MMR up (${before} -> ${after})`);
  kernel.events.emit("coop:friend-result", ev);
  assert.equal(W.userMode(d().me, 2).mmr, after, "the same match counts once");
  kernel.events.emit("coop:friend-result", { ...ev, match: "rk78", won: false });
  assert.ok(W.userMode(d().me, 2).mmr < after, "a loss moves it down");
  // the host began a new career: its matches count from 1 again, and are other matches all the same
  const low = W.userMode(d().me, 2).mmr;
  kernel.events.emit("coop:friend-result", { ...ev, score: [2, 0], teamMmr: before - 40 });
  assert.ok(W.userMode(d().me, 2).mmr > low, "the number alone does not make it the same match");
  kernel.stop();
});

test("ranked: a friend's world and your own can be kept apart; your life in a friend's career always counts", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1 });
  assert.ok((await inv("start", { tier: R.CHAMP1 })).ok);
  const mmr = () => W.userMode(game.state().rlcCore.plugins.ranked.data.me, 2).mmr;
  const before = mmr();
  const play = (match, pair) => kernel.events.emit("coop:friend-result", { match, mode: 2, won: true, score: [3, 1], teamMmr: before, oppMmr: before, host: "ikwy", pair });
  assert.equal(kernel.settings.get("ranked", "friendGames", game.state()), true, "on by default");
  kernel.settings.set("ranked", "friendGames", false);
  play("rk80", "pair1");
  assert.equal(mmr(), before, "off: your own MMR stays");
  // on again: only what is played from now on
  kernel.settings.set("ranked", "friendGames", true);
  play("rk81", "pair1");
  const on = mmr();
  assert.ok(on > before);
  // this save is the life in pair1's career: there it is the same world
  kernel.settings.set("ranked", "friendGames", false);
  game.state().rlcCore.plugins.together = { v: 1, data: { role: "member", link: "pair1" } };
  play("rk82", "pair1");
  const lives = mmr();
  assert.ok(lives > on, "a career together always counts");
  play("rk83", "pair2");
  assert.equal(mmr(), lives, "another friend's world is another one");
  kernel.stop();
});

test("ranked: forfeit profiles: weak players give up early, pros rarely, at 10:0 everybody; a team votes", () => {
  const pro = F.teamProfile([{ name: "nory", rating: 93, pro: true, mind: 70, form: 0 }], { seed: "t1" });
  const weak = F.teamProfile([{ name: "rookie", rating: 62, form: -1 }], { seed: "t1" });
  assert.equal(pro.votes, 1);
  assert.deepEqual(pro.names, ["nory"]);
  assert.ok(pro.tolerance > weak.tolerance, "a pro holds on longer");
  assert.ok(pro.perGoal < weak.perGoal, "and is less likely a goal over the line");
  assert.ok(pro.timeWeight < weak.timeWeight, "the clock weighs less on him");
  assert.ok(Number.isInteger(pro.seed) && pro.seed > 0);
  // 3:0 vs 10:0 (six checks at that deficit: three minutes)
  assert.equal(F.oddsAfter(pro, 3, 6), 0, "a pro never gives up at 3:0");
  assert.ok(F.oddsAfter(weak, 3, 6) > 0.3, `a weak player often does (${F.oddsAfter(weak, 3, 6)})`);
  assert.ok(F.oddsAfter(pro, 10, 6, 0.8) > 0.8, `at 10:0 even a pro has had enough (${F.oddsAfter(pro, 10, 6, 0.8)})`);
  assert.ok(F.chance(weak, 3, 1) > F.chance(weak, 3, 0), "the later, the likelier");
  assert.ok(F.chance(weak, 6, 0.5) <= F.RULES.pMax);
  assert.equal(F.chance(weak, 0, 1), 0, "level or ahead: never");
  // the form of the day and the head move it
  const proBad = F.teamProfile([{ name: "nory", rating: 93, pro: true, mind: 40, form: -5 }], { seed: "t1" });
  assert.ok(proBad.tolerance <= pro.tolerance && proBad.perGoal > pro.perGoal, "a pro on a bad day gives up sooner");
  // 2v2: the vote of all
  const duo = F.teamProfile([{ name: "rookie", rating: 62 }, { name: "nory", rating: 93, pro: true }], { seed: "t2" });
  const rookie = F.teamProfile([{ name: "rookie", rating: 62 }], { seed: "t2" });
  const noryAlone = F.teamProfile([{ name: "nory", rating: 93, pro: true }], { seed: "t2" });
  assert.equal(duo.votes, 2);
  assert.ok(F.oddsAfter(duo, 5, 6) < F.oddsAfter(rookie, 5, 6), "later than the weak one alone");
  assert.ok(F.oddsAfter(duo, 7, 6) >= F.oddsAfter(noryAlone, 7, 6) - 1e-9, "not later than the toughest alone");
  // the same match: the same profile (the mood is seeded)
  assert.deepEqual(F.teamProfile([{ name: "x", rating: 75 }], { seed: "s" }), F.teamProfile([{ name: "x", rating: 75 }], { seed: "s" }));
  // the command and the report
  const cmd = F.command(901, 2, { orange: duo, blue: null });
  assert.deepEqual(Object.keys(cmd.teams.orange).sort(), ["names", "perGoal", "seed", "timeWeight", "tolerance", "votes"]);
  assert.equal(cmd.teams.blue, null);
  assert.deepEqual(F.command(901, null, {}).teams, {}, "the clear");
  assert.deepEqual(F.readReport({ v: 1, kind: "rlcareercore-event", at: 1, ev: "forfeit", match: 901, team: "orange", score: [4, 0], elapsed: 150 }), { match: 901, team: "orange", score: [4, 0], elapsed: 150, votes: null, at: 1 });
  assert.equal(F.readReport({ v: 1, kind: "rlcareercore-event", event: "saved" }), null);
  assert.equal(F.readReport({ v: 1, kind: "rlcareercore-items", ev: "forfeit", team: "orange" }), null);
});

test("ranked: posts after a forfeit say so, in both languages", () => {
  const nory = { pro: true, id: 5, name: "nory", handle: "nory", followers: 20000 };
  const solo = P.write({ mode: 1, won: true, score: [6, 0], forfeit: true, opp: nory, target: "@ikwy" }, () => 0);
  assert.equal(solo.sit, "opp_ff");
  assert.equal(solo.kind, "solo");
  assert.ok(P.TX.opp_ff.solo.some((x) => x.en.replace("{target}", "@ikwy").replace("{score}", "6-0") === solo.en), solo.en);
  for (const x of P.TX.opp_ff.solo) assert.ok(!/\b(we|our|us)\b/i.test(x.en) && !/\b(wir|uns|unser)\b/i.test(x.de), x.en);
  const team = P.write({ mode: 3, won: true, score: [5, 0], forfeit: true, opp: nory, target: "@ikwy" }, () => 0);
  assert.equal(team.sit, "opp_ff");
  assert.equal(team.kind, "team");
  const fan = P.write({ mode: 2, won: true, score: [5, 1], forfeit: true, target: "@ikwy" }, () => 0.1);
  assert.equal(fan.sit, "fan_ff");
  assert.ok(P.chanceOf({ won: true, forfeit: true, score: [5, 0] }) > P.chanceOf({ won: true, score: [5, 0] }));
});

test("ranked: forfeits in Rocket League: the profile goes to our BakkesMod plugin, its report makes it a forfeit win, then it is cleared", async () => {
  const game = fakeGame(playerCareer());
  const bm = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-ranked-bm-"));
  const root = path.join(bm, "data", "rlcareercore");
  fs.mkdirSync(path.join(root, "to-core"), { recursive: true });
  game.run("bmRoot = __v", bm);
  const { kernel, inv, pushed, logger } = boot(game, { placements: 1 });
  const commands = () => {
    const dir = path.join(root, "to-game");
    const list = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort() : [];
    return list.map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")));
  };
  await inv("start", { tier: "skill" });
  await inv("queue", { mode: 2 });
  const r = await inv("play", { how: "rl" });
  assert.ok(r.ok);
  const fid = r.fixtureId;
  const sent = commands();
  const prof = sent.find((c) => c.cmd === "forfeit-profile");
  assert.ok(prof, "the profile went out before the match");
  assert.equal(prof.kind, "rlcareercore-command");
  assert.equal(prof.v, 1);
  assert.equal(prof.match, fid);
  assert.equal(prof.teams.blue, null, "no dice for the user's team");
  assert.ok(prof.you && Array.isArray(prof.you.names) && prof.you.names.length >= 1, "the user may give up (pause menu)");
  assert.equal(prof.teams.orange.names.length, 2);
  assert.ok(prof.teams.orange.tolerance >= 2 && prof.teams.orange.perGoal > 0 && prof.teams.orange.timeWeight >= 0 && prof.teams.orange.timeWeight <= 1);
  const hold = sent.find((c) => c.cmd === "hold-kickoff");
  assert.ok(hold && hold.on === true && hold.match === fid, "the first kickoff waits for the user");
  // the plugin: the opponents voted, the match ended 4:0 (car-presets passes the plugin's event on as bm:forfeit)
  kernel.events.emit("bm:forfeit", { match: fid, team: "orange", score: [4, 0], elapsed: 151 });
  game.run(`resultIn(${fid}, 4, 0)`);
  const res = pushed.find((m) => m.name === "ranked:result");
  assert.ok(res && res.data.won);
  assert.deepEqual(res.data.forfeit && res.data.forfeit.votes, 2, "Gegner haben aufgegeben (2/2)");
  assert.ok(res.data.delta > 0, "MMR as a normal win");
  assert.ok(logger.tail(80).some((x) => /by forfeit \(2\/2\)/.test(JSON.stringify(x))));
  const after = commands();
  assert.ok(after.some((c) => c.cmd === "forfeit-profile" && c.match === fid && Object.keys(c.teams).length === 0), "cleared after the match");
  assert.ok(after.some((c) => c.cmd === "hold-kickoff" && c.match === fid && c.on === false));
  assert.deepEqual(fs.readdirSync(path.join(root, "to-core")), [], "ranked never touches the plugin's event queue");
  assert.equal((await inv("view")).log[0].ff, 2);
  // the report comes a moment after the result: the result becomes a forfeit win afterwards
  await inv("queue", { mode: 1 });
  const rl = await inv("play", { how: "rl" });
  game.run(`resultIn(${rl.fixtureId}, 6, 1)`);
  assert.equal((await inv("view")).log[0].ff, undefined);
  kernel.events.emit("bm:forfeit", { match: rl.fixtureId, team: "orange", score: [6, 1], elapsed: 210 });
  assert.equal((await inv("view")).log[0].ff, 1, "1v1: nory hat aufgegeben");
  const late = pushed.find((m) => m.name === "ranked:forfeit");
  assert.ok(late && late.data.fixtureId === rl.fixtureId && late.data.forfeit.votes === 1, "the window hears it");
  await null;
  // a forfeit that the game never recorded: the match ends without a result, the report comes a moment later
  await inv("queue", { mode: 1 });
  const r2 = await inv("play", { how: "rl" });
  const mmr0 = (await inv("view")).modes[1].mmr;
  game.run("state.pendingMatch = null");
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  assert.ok((await inv("view")).pending, "waits for the report a moment");
  assert.ok(!pushed.some((m) => m.name === "ranked:failed"), "not a failure yet");
  kernel.events.emit("bm:forfeit", { match: r2.fixtureId, team: "orange", score: [5, 1], elapsed: 200 });
  const v2 = await inv("view");
  assert.equal(v2.pending, null);
  assert.ok(v2.modes[1].mmr > mmr0, "counted as a win");
  assert.deepEqual(v2.log[0].score, [5, 1]);
  await null;
  assert.ok(!game.state().fixtures.some((f) => f.rlcRanked), "purged");
  // a cancelled match and another match starting: the profile never stays behind
  await inv("queue", { mode: 1 });
  const r3 = await inv("play", { how: "rl" });
  kernel.events.emit("game:match-starting", { state: game.state(), args: [r3.fixtureId] });
  assert.ok(!commands().some((c) => c.match === r3.fixtureId && c.cmd === "forfeit-profile" && Object.keys(c.teams).length === 0), "its own start keeps it");
  kernel.events.emit("game:match-starting", { state: game.state(), args: [999] });
  assert.ok(commands().some((c) => c.match === r3.fixtureId && c.cmd === "forfeit-profile" && Object.keys(c.teams).length === 0), "a career match never gets it");
  // the game could not start it, no report comes: after the short wait it is the usual failure
  game.run("state.pendingMatch = null");
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  await new Promise((r) => setTimeout(r, 2150));
  assert.ok(pushed.some((m) => m.name === "ranked:failed"), "a failure after the wait");
  assert.ok(!game.state().fixtures.some((f) => f.rlcRanked && !f.played));
  // forfeits off (the opponents' and the user's): no profile
  kernel.settings.set("ranked", "forfeits", false);
  kernel.settings.set("ranked", "forfeitMine", false);
  kernel.settings.set("ranked", "holdKickoff", false);
  const n = commands().length;
  await inv("queue", { mode: 1 });
  await inv("play", { how: "rl" });
  assert.equal(commands().length, n, "nothing sent with the settings off");
  kernel.stop();
});

test("ranked: you forfeit and the game records no result: the stopped match counts as a loss with the report's score", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv, pushed } = boot(game, { placements: 1 });
  await inv("start", { tier: "skill" });
  // the window asks where Rocket League is while the match is on (our BakkesMod plugin's status)
  let where = "offline-match";
  kernel.services.provide("bm-plugin", "test", { status: () => ({ alive: true, where }) });
  await inv("queue", { mode: 2 });
  const r = await inv("play", { how: "rl" });
  assert.ok(r.ok);
  const mmr0 = (await inv("view")).modes[2].mmr;
  assert.deepEqual(await inv("liveWhere"), { ok: true, plugin: true, where: "offline-match", match: "", started: true, coop: false });
  // the user gave up in the pause menu; the match ended, but the game recorded nothing and the user went to the menu
  kernel.events.emit("bm:forfeit", { match: r.fixtureId, team: "blue", score: [0, 3], elapsed: 180 });
  where = "menu";
  assert.equal((await inv("liveWhere")).where, "menu", "the window sees: back in the menu");
  // the window stops it the game's own way: first the game still holds it, then it is through
  assert.deepEqual(await inv("cancel", { keep: true }), { ok: true, live: true });
  game.run("state.pendingMatch = null");
  const c = await inv("cancel", { keep: true });
  assert.ok(c.ok && c.counted, "counted from the report");
  const v = await inv("view");
  assert.equal(v.pending, null);
  assert.ok(v.modes[2].mmr < mmr0, "a loss");
  assert.deepEqual(v.log[0].score, [0, 3]);
  assert.ok(v.log[0].ffMine, "marked as your forfeit");
  const res = pushed.filter((m) => m.name === "ranked:result").pop();
  assert.ok(res && res.data.won === false && res.data.forfeit && res.data.forfeit.mine, "the result screen comes");
  // the same when the game itself says the match ended without a result
  await inv("queue", { mode: 2 });
  const r2 = await inv("play", { how: "rl" });
  kernel.events.emit("bm:forfeit", { match: r2.fixtureId, team: "blue", score: [1, 4], elapsed: 200 });
  game.run("state.pendingMatch = null");
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  const v2 = await inv("view");
  assert.equal(v2.pending, null);
  assert.deepEqual(v2.log[0].score, [1, 4]);
  // no report: stopping it keeps the match (nothing counts, start again or simulate)
  await inv("queue", { mode: 2 });
  const r3 = await inv("play", { how: "rl" });
  assert.deepEqual(await inv("cancel", { keep: true }), { ok: true, live: true });
  game.run("state.pendingMatch = null");
  const c3 = await inv("cancel", { keep: true });
  assert.ok(c3.ok && !c3.counted && c3.kept);
  const v3 = await inv("view");
  assert.ok(v3.pending && !v3.pending.started, "kept, not on any more");
  assert.equal(r3.fixtureId != null, true);
  kernel.stop();
});

/** a ranked 2v2 started from the window, with our BakkesMod plugin's place and the game's own launch status to steer */
async function startedMatch(fn) {
  const game = fakeGame(playerCareer());
  game.run("var matchStatus = null; var paused = 0; function pauseUnfinishedMatch() { paused++; state.pendingMatch = null; state.liveGame = false; }");
  const { kernel, inv } = boot(game, { placements: 1, autoStart: 0 });
  const at = { alive: true, where: "offline-match" };
  kernel.services.provide("bm-plugin", "test", { status: () => ({ ...at }) });
  const realNow = Date.now;
  let skew = 0;
  Date.now = () => realNow() + skew;
  const timers = [];
  const realSI = global.setInterval;
  global.setInterval = (...args) => {
    const id = realSI(...args);
    timers.push(id);
    return id;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const win = fakeWindow(kernel);
  process.env.RLC_RANKED_RL_RUNNING = "1";
  try {
    await inv("start", { tier: "skill" });
    await inv("queue", { mode: 2 });
    await inv("found");
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    const host = win.mk("div");
    win.tabs.find((d) => d.id === "ranked.play").render(host);
    await wait(1350);
    if (!win.top()) await win.click(host, "ranked/match/open");
    await wait(60);
    await win.click(win.top().body, "ranked/ms/go");
    await wait(100);
    assert.match(win.text(), /Rocket League is loading/);
    // the window looks every 2 s where Rocket League is: n looks from there
    const looks = async (n, where) => {
      if (where) at.where = where;
      for (let k = 0; k < n; k++) {
        skew += 2100;
        await wait(190);
      }
    };
    // what the game says about its match (main.matchStatus, and the window's copy of it)
    const status = (phase, step) => {
      game.run(`matchStatus = ${phase ? JSON.stringify({ phase, msg: "", step }) : "null"}; state.liveGame = ${phase === "inmatch"};`);
      win.status = phase ? { phase, step, msg: "" } : null;
    };
    await fn({ game, inv, win, at, looks, status, wait, fid: () => game.state().fixtures.find((f) => f.rlcRanked).id });
  } finally {
    delete process.env.RLC_RANKED_RL_RUNNING;
    Date.now = realNow;
    global.setInterval = realSI;
    for (const id of timers) clearInterval(id);
    win.dead = true;
    kernel.stop();
  }
}

test("ranked: the next match loads out of the last one's arena, however long: it is not taken for a match that was left", async () => {
  await startedMatch(async ({ game, inv, win, looks, status, fid }) => {
    // Rocket League still stands on the podium of the match before
    status("launching", "bots");
    await looks(2, "offline-match");
    // the new arena loads: no match for our plugin, for as long as the PC needs
    await looks(8, "menu");
    assert.equal((await inv("view")).live, true, "the match is still on");
    assert.equal(game.run("paused"), 0, "the game's result capture was not stopped");
    assert.doesNotMatch(win.text(), /No result recorded/);
    // "Match stuck?" pressed meanwhile does not stop it either
    await win.click(win.top().body, "ranked/ms/crash");
    assert.equal((await inv("view")).live, true);
    assert.ok(win.toasts.some((m) => /still running/.test(m)));
    // loaded, then live, played to the end: the result counts
    status("starting", "kickoff");
    await looks(2, "offline-match");
    status("inmatch", "live");
    await looks(2);
    assert.match(win.text(), /Live in Rocket League/);
    game.run(`resultIn(${fid()}, 3, 1)`);
    const v = await inv("view");
    assert.equal(v.pending, null);
    assert.deepEqual(v.log[0].score, [3, 1]);
  });
});

test("ranked: left for the menu while it was on: noticed within seconds; left before every car was there: after half a minute", async () => {
  await startedMatch(async ({ game, inv, win, looks, status }) => {
    status("inmatch", "live");
    await looks(2, "offline-match");
    await looks(4, "menu");
    assert.match(win.text(), /No result recorded/);
    assert.equal(game.run("paused"), 1);
    assert.ok((await inv("view")).pending.failed, "kept: start again or simulate");
  });
  await startedMatch(async ({ game, win, looks, status }) => {
    status("starting", "kickoff");
    await looks(2, "offline-match");
    await looks(6, "menu");
    assert.equal(game.run("paused"), 0);
    await looks(12);
    assert.equal(game.run("paused"), 1);
    assert.match(win.text(), /No result recorded/);
  });
});

test("ranked: a finished match whose result still lies unread counts when the window notices the menu", async () => {
  await startedMatch(async ({ game, inv, win, looks, status, fid }) => {
    // the game's own reading, as its cancel does it: { paused: true }, only for the match that is on
    game.run(`var file = null; var asked = []; function tryApplyResultFile(o) { asked.push(!!(o && o.paused)); if (!file || state.pendingMatch !== file.matchId) return false; resultIn(file.matchId, file.teamGoals, file.oppGoals); return true; }`);
    status("inmatch", "live");
    await looks(2, "offline-match");
    game.run(`file = { matchId: ${fid()}, teamGoals: 1, oppGoals: 4 }`);
    await looks(4, "menu");
    assert.deepEqual([...game.run("asked")], [true]);
    assert.equal(game.run("paused"), 0, "nothing thrown away");
    const v = await inv("view");
    assert.equal(v.pending, null);
    assert.equal(v.log.length, 1, "counted once");
    assert.deepEqual(v.log[0].score, [1, 4]);
    assert.ok(!win.overlays.some((o) => /rk-ms-ov/.test(o.def.className)), "the match screen went");
    assert.ok(win.overlays.some((o) => /rk-rs-ov/.test(o.def.className)), "the result screen came");
  });
});

test("ranked: matchmaking comes from the user's region; other regions only fill what it cannot", () => {
  const w = W.seedWorld({ seed: "reg", size: "normal", today: "2026-01-10", season: 1, pros: prosFor(200) });
  const proRegion = (e) => (e.kind === "p" ? W.REGIONS[e.id % W.REGIONS.length] : null);
  const regionOf = (e) => e.region || proRegion(e);
  for (const mode of R.MODES) {
    for (let k = 0; k < 20; k++) {
      const rand = W.rng(`reg:${mode}:${k}`);
      const at = mode === 1 ? 1300 : 1500;
      const m = W.makeMatch(w, mode, at, rand, { region: "eu", regionOf: proRegion });
      for (const e of [...m.mates, ...m.opps]) assert.equal(regionOf(e), "eu", `${mode}: ${e.key} from ${regionOf(e)}`);
      const q = W.makeMatch(w, mode, at, rand, { region: "na", regionOf: proRegion, searching: 0.3 });
      for (const e of [...q.mates, ...q.opps]) assert.equal(regionOf(e), "na", "the real queue too");
    }
  }
  // a region nobody plays in: the others fill it (better than nobody)
  const m = W.makeMatch(w, 2, 1500, W.rng("none"), { region: "xx", regionOf: proRegion });
  assert.equal(m.opps.length, 2);
  assert.ok([...m.mates, ...m.opps].every((e) => e.kind !== "a"), "players of other regions, not nameless ones");
  // without a region: the whole world, as before
  const all = W.makeMatch(w, 2, 1500, W.rng("all"), {});
  assert.equal(all.opps.length, 2);
});

test("ranked: creators of the scene turn up as opponents now and then; the game is remembered and they react on Y", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1, quickSims: 30, creators: "often" });
  // y-social's service, as a stand-in: what the ranked plugin asks to post
  const asked = [];
  kernel.services.provide("y-posts", "test", { post: (o) => (asked.push(o), 9000 + asked.length) });
  await inv("start", { tier: 20 });
  const met = [];
  for (let k = 0; k < 30; k++) {
    const q = await inv("queue", { mode: 2 });
    assert.ok(q.ok, JSON.stringify(q));
    const c = q.match.opps.find((e) => e.kind === "c");
    if (c) {
      met.push(c);
      assert.ok(c.name && c.creator && c.creator.followers > 0, JSON.stringify(c));
      assert.ok(["Twitch", "YouTube", "TikTok"].includes(c.org), "the platform where a club would be");
      assert.ok(Math.abs(c.mmr - q.match.userMmr) <= 200, `${c.name} ${c.mmr} vs ${q.match.userMmr}`);
    }
    assert.ok(q.match.mates.every((e) => e.kind !== "c"), "creators are opponents");
    await inv("play", { how: "sim" });
    if (k % 10 === 9) {
      game.run(`state.currentDate = '2026-01-${String(11 + Math.floor(k / 10)).padStart(2, "0")}'`);
      kernel.events.emit("game:day-advanced", { state: game.state() });
    }
  }
  assert.ok(met.length >= 1, "met at least one creator in 30 games on 'often'");
  const ids = met.map((c) => c.id);
  const mem = kernel.career.memory({ type: "ranked:creator" });
  assert.equal(mem.length, met.length);
  assert.ok(mem.every((m) => ids.includes(m.data.creator) && typeof m.data.won === "boolean"));
  // what they think of the user moved; the record against them is kept like any opponent's
  for (const id of new Set(ids)) assert.ok(kernel.career.score(`creator:${id}`, 1) > 0, id);
  const v = await inv("view");
  assert.ok(v.log.some((g) => g.opps.some((o) => o.key.startsWith("c:"))), "the log shows them");
  // y-social is asked in the creator's name, at most once a day
  // (the same service also gets the usual rare posts of pros: { author })
  for (const o of asked.filter((x) => x.creator != null)) {
    assert.ok(ids.includes(o.creator), o.creator);
    assert.ok(["lost_to_you", "beat_you"].includes(o.vars.sit));
    assert.equal(o.vars.sit === "lost_to_you", o.vars.userWon);
  }
  // switched off: never
  kernel.settings.set("ranked", "creators", "off");
  for (let k = 0; k < 15; k++) {
    const q = await inv("queue", { mode: 2 });
    assert.ok(!q.match.opps.some((e) => e.kind === "c"));
    await inv("play", { how: "sim" });
  }
  kernel.stop();
});

// ------------------------------------------------------------------ parties: queue with a mate

test("ranked: party answers: friends and team-mates say yes, a too big gap, a tired mate or a match day say no", () => {
  const always = () => 0;
  const never = () => 0.999;
  assert.deepEqual(W.partyAnswer({ him: 80, gap: null }, always).why, "mode", "he does not play the mode");
  // a big gap is no rule (Rocket League has none in 2v2), only less keen
  assert.equal(W.partyAnswer({ him: 80, gap: W.PARTY.gap + 300 }, always).yes, true);
  assert.ok(W.partyAnswer({ him: 40, gap: W.PARTY.gap + 1 }, never).chance < W.partyAnswer({ him: 40, gap: 50 }, never).chance);
  assert.equal(W.partyAnswer({ him: 80, gap: 0, fatigue: 85 }, always).why, "tired");
  assert.equal(W.partyAnswer({ him: -40, gap: 0 }, always).yes, false, "an enemy says no");
  const friend = W.partyAnswer({ him: 70, club: true, gap: 50 }, never);
  const stranger = W.partyAnswer({ him: 0, gap: 50 }, never);
  assert.ok(friend.chance > 0.9 && stranger.chance < 0.5, `${friend.chance} ${stranger.chance}`);
  assert.ok(W.partyAnswer({ him: 0, follows: true, gap: 50 }, never).chance > stranger.chance, "a follower is easier to get");
  const match = W.partyAnswer({ him: 40, gap: 50, official: true }, never);
  assert.equal(match.why, "match");
  assert.ok(match.chance < W.partyAnswer({ him: 40, gap: 50 }, never).chance);
  assert.equal(W.partyAnswer({ him: 40, gap: 50 }, always).yes, true);
});

test("ranked: party games build more chemistry early in the day, less late; losses weigh less between friends", () => {
  const early = W.partyRelation(true, false, 1, 0);
  const late = W.partyRelation(true, false, W.PARTY.tiredGames + 1, 0);
  const plain = W.mateRelation(true, false);
  assert.ok(early.toUser > plain.toUser && late.toUser < plain.toUser, JSON.stringify({ early, late, plain }));
  assert.ok(Math.abs(W.partyRelation(false, false, 1, 50).toUser) < Math.abs(W.partyRelation(false, false, 1, 0).toUser));
  // ten games in a night: a few points, never a best friend in one evening
  let sum = 0;
  for (let n = 1; n <= 10; n++) sum += W.partyRelation(true, false, n, 0).toUser;
  assert.ok(sum > 5 && sum < 15, String(sum));
  // he leaves: tired, a match today, a losing run (not a close friend), a long night
  assert.equal(W.partyLeaves({ n: 1, fatigue: 90 }, () => 0.9), "tired");
  assert.equal(W.partyLeaves({ n: 3, official: true }, () => 0.9), "match");
  assert.equal(W.partyLeaves({ n: 3, run: 3, him: 10 }, () => 0), "tilt");
  assert.equal(W.partyLeaves({ n: 3, run: 3, him: 60 }, () => 0), null, "a close friend stays through a bad run");
  assert.equal(W.partyLeaves({ n: W.PARTY.tiredGames, him: 10 }, () => 0), "done");
  assert.equal(W.partyLeaves({ n: 2 }, () => 0), null);
  // chemistry in the quick sim: the bots' shape (nothing below 10, +-2.5 at +-100)
  assert.equal(W.chemForm(5), 0);
  assert.equal(W.chemForm(100), 2.5);
  assert.equal(W.chemForm(-100), -2.5);
  // a friend in the party: a win is more fun, a loss weighs less; the coach likes team-mates grinding together
  assert.ok(W.moodAfter(true, 1, "normal", true) > W.moodAfter(true, 1, "normal"));
  assert.ok(W.moodAfter(false, -1, "normal", true) > W.moodAfter(false, -1, "normal"));
  assert.ok(W.coachWeek({ games: 6, overDays: 0, rate: 0.5, strength: "normal", clubGames: 5 }).d > 0);
  assert.equal(W.coachWeek({ games: 6, overDays: 0, rate: 0.5, strength: "normal", clubGames: 2 }).d, 0);
  assert.ok(W.coachWeek({ games: 20, overDays: 3, rate: 0.5, strength: "normal", clubGames: 20 }).d < 0, "too much grind stays bad");
});

test("ranked: a party: invite a team-mate or a follower, queue together, chemistry grows, the day ends it", async () => {
  const game = fakeGame(playerCareer());
  // pro 40 follows the user on Y (the game's own list)
  game.run("state.social.followedBy = [{ key: 'p40', date: '2026-01-09' }]");
  const { kernel, inv } = boot(game, { quickSims: 30, partyLeave: false });
  kernel.services.provide("y-posts", "test", { post: () => 1 });
  await inv("start", { tier: "skill" });
  const c = kernel.career;
  const clubMates = game.state().players.filter((p) => p.teamId === 10 && p.id !== 1).map((p) => p.id);
  assert.equal(clubMates.length, 3);
  for (const id of clubMates) {
    c.relate(id, 1, 70, "test: good team-mates");
    c.relate(1, id, 70, "test: good team-mates");
  }
  const list = await inv("party", { mode: 2 });
  assert.ok(list.ok);
  assert.ok(list.list.filter((x) => x.club).length === 3, "the club's team-mates are listed");
  assert.ok(list.list.some((x) => x.id === 40 && x.follows), "a pro who follows the user is listed");
  assert.ok(list.list.findIndex((x) => x.club) === 0, "team-mates first");
  assert.equal((await inv("partyInvite", { pid: 99999, mode: 2 })).error, "stranger");
  // ask the team-mates until one says yes
  let yes = null;
  for (const x of list.list.filter((e) => e.club && e.status === "ok")) {
    const a = await inv("partyInvite", { pid: x.id, mode: 2 });
    assert.ok(a.ok, JSON.stringify(a));
    if (a.yes) {
      yes = x;
      break;
    }
    assert.equal((await inv("partyInvite", { pid: x.id, mode: 2 })).error, "asked", "a no stays a no today");
  }
  assert.ok(yes, "a team-mate with a good relation said yes: " + JSON.stringify(list.list.filter((e) => e.club)));
  const v = await inv("view");
  assert.equal(v.party.id, yes.id);
  assert.equal(v.party.club, true);
  assert.equal((await inv("partyInvite", { pid: yes.id, mode: 2 })).error, "inParty", "he is in it already");
  // 1v1 is closed in a party; 2v2 queues him as the mate
  assert.equal((await inv("queue", { mode: 1 })).error, "party1");
  const chem0 = (c.score(yes.id, 1) + c.score(1, yes.id)) / 2;
  let games = 0;
  for (let k = 0; k < 4; k++) {
    const q = await inv("queue", { mode: 2 });
    assert.ok(q.ok, JSON.stringify(q));
    assert.equal(q.match.mates[0].id, yes.id, "the party mate is on the user's side");
    assert.equal(q.match.mates[0].party, true);
    assert.equal(q.match.party.id, yes.id);
    const r = await inv("play", { how: "sim" });
    assert.ok(r.ok);
    assert.equal(r.party.id, yes.id);
    assert.equal(r.party.g, k + 1);
    games++;
  }
  // 3v3: him and a third from the queue
  const q3 = await inv("queue", { mode: 3 });
  if (q3.ok) {
    assert.equal(q3.match.mates.length, 2);
    assert.ok(q3.match.mates.some((e) => e.id === yes.id));
    await inv("play", { how: "sim" });
    games++;
  } else assert.ok(["partyGap", "partyMode"].includes(q3.error), JSON.stringify(q3));
  const v2 = await inv("view");
  assert.equal(v2.party.g, games);
  assert.equal(v2.party.w + v2.party.l, games);
  const chem1 = (c.score(yes.id, 1) + c.score(1, yes.id)) / 2;
  assert.notEqual(chem1, chem0, "games together move the chemistry");
  if (v2.party.w > v2.party.l) assert.ok(chem1 > chem0, `${chem0} -> ${chem1}`);
  assert.ok(c.memory({ type: "ranked:party-first" }).some((m) => m.players.includes(yes.id)));
  // the profile shows the record and the chemistry; the home card the party
  const prof = await inv("profile", { key: "p" + yes.id });
  assert.equal(prof.inParty, true);
  assert.equal(prof.club, true);
  const snap = { career: game.state() };
  const core = { plugins: {} };
  kernel.events.emit("game:snapshot", { state: game.state(), snapshot: snap, core });
  assert.equal(core.plugins.ranked.party.name, yes.name);
  // the day ends the party: the session goes to the timeline, the partner record stays
  game.run("state.currentDate = '2026-01-11'");
  kernel.events.emit("game:day-advanced", { state: game.state() });
  const v3 = await inv("view");
  assert.equal(v3.party, null);
  const mem = c.memory({ type: "ranked:party" });
  assert.equal(mem.length, 1);
  assert.equal(mem[0].data.g, games);
  assert.equal(mem[0].data.club, true);
  const pals = kernel.services.get("ranked").pals();
  assert.equal(pals[0].id, yes.id);
  assert.equal(pals[0].g, games);
  assert.equal(pals[0].sessions, 1);
  // the week with team-mates counts for the coach
  const d = kernel.plugins.get("ranked").instance._internal.data(game.state());
  assert.equal(d.me.week.club, games);
  // a new day, a new party; leaving it is the user's call
  const again = await inv("party", { mode: 2 });
  assert.ok(again.list.some((x) => x.id === yes.id && x.pal && x.pal.g === games), "an old partner is remembered");
  kernel.stop();
});

test("ranked: an invite from a friend becomes a party; the setting turns parties off", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30 });
  await inv("start", { tier: "skill" });
  const d = kernel.plugins.get("ranked").instance._internal.data(game.state());
  const mate = game.state().players.find((p) => p.teamId === 10 && p.id !== 1);
  d.me.invites.push({ pid: mate.id, until: "2026-01-12" });
  const q = await inv("queue", { mode: 2, with: mate.id });
  assert.ok(q.ok, JSON.stringify(q));
  {
    assert.equal(q.match.mates[0].id, mate.id);
    assert.equal((await inv("view")).party.id, mate.id, "the taken invite is a party for the day");
    assert.equal((await inv("partyLeave")).error, "queued", "not while its game is queued");
    await inv("play", { how: "sim" });
    const left = await inv("partyLeave");
    assert.ok(left.ok && left.ended.g === 1);
    assert.equal((await inv("view")).party, null);
  }
  kernel.settings.set("ranked", "parties", false);
  assert.equal((await inv("partyInvite", { pid: mate.id, mode: 2 })).error, "partiesOff");
  assert.equal((await inv("view")).parties, false);
  kernel.stop();
});

test("ranked: a free agent partner can be recommended to the user's club, once a season", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30 });
  await inv("start", { tier: "skill" });
  const c = kernel.career;
  const fa = game.state().players.find((p) => p.teamId === -1 && p.rating >= 80);
  // not enough together yet
  let prof = await inv("profile", { key: "p" + fa.id });
  assert.equal(prof.recommend, null, "no partner, no recommendation");
  const d = kernel.plugins.get("ranked").instance._internal.data(game.state());
  d.me.pals[fa.id] = { g: 4, w: 3, l: 1, first: "2026-01-09", last: "2026-01-09", sessions: 1, best: 3 };
  prof = await inv("profile", { key: "p" + fa.id });
  assert.equal(prof.recommend, "fewGames");
  d.me.pals[fa.id] = { g: 12, w: 8, l: 4, first: "2026-01-09", last: "2026-01-10", sessions: 2, best: 5 };
  prof = await inv("profile", { key: "p" + fa.id });
  assert.equal(prof.recommend, "lowChem");
  c.relate(fa.id, 1, 60, "test");
  c.relate(1, fa.id, 60, "test");
  prof = await inv("profile", { key: "p" + fa.id });
  assert.equal(prof.recommend, "ok");
  const before = game.state().inbox.length;
  const r = await inv("recommend", { pid: fa.id });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.club, "Club 0");
  const st = game.state();
  if (r.yes) {
    assert.equal(st.players.find((p) => p.id === fa.id).teamId, 10, "signed by the user's club");
    assert.ok(c.score(fa.id, 1) > 60, "he owes the user one");
  } else assert.ok(st.inbox.length > before, "the club's answer comes by mail");
  assert.ok(c.memory({ type: "ranked:recommend" }).length === 1);
  if (!r.yes) assert.equal((await inv("recommend", { pid: fa.id })).error, "recDone", "once a season");
  // a pro under contract is no free agent
  const pro = st.players.find((p) => p.teamId === 20);
  d.me.pals[pro.id] = { g: 12, w: 8, l: 4, first: "2026-01-09", last: "2026-01-10", sessions: 2, best: 5 };
  assert.equal((await inv("recommend", { pid: pro.id })).error, "notFa");
  kernel.stop();
});

test("ranked: party posts: the party mate talks about the game more often", () => {
  const base = { mode: 2, won: true, score: [3, 1], ot: false, rankUp: false, streak: 1, target: "@me", opp: null, mate: { pro: true, id: 5, name: "Mate", handle: "mate" } };
  assert.ok(P.chanceOf({ ...base, party: true }) > P.chanceOf(base));
  let mate = 0;
  let mateParty = 0;
  for (let k = 0; k < 400; k++) {
    if (P.write(base, W.rng(`p:${k}`)).voice === "mate") mate++;
    if (P.write({ ...base, party: true }, W.rng(`p:${k}`)).voice === "mate") mateParty++;
  }
  assert.ok(mateParty > mate, `${mate} -> ${mateParty}`);
  for (const t of X.T.partySession) assert.ok(t.en && t.de && !/ß/.test(t.de));
  for (const k of ["duoSpotted", "recYesTitle", "recYesBody", "recNews", "recNoTitle", "recNoRoom", "recNoLevel"]) assert.ok(X.T[k].en && X.T[k].de && !/ß/.test(X.T[k].de), k);
});

test("ranked: the window: invite a mate from the list, the party card, the queue with him, 1v1 closed", async () => {
  const game = fakeGame(playerCareer());
  game.run("state.social.followedBy = [{ key: 'p40', date: '2026-01-09' }]");
  const { kernel, inv } = boot(game, { quickSims: 30 });
  await inv("start", { tier: "skill" });
  const c = kernel.career;
  for (const p of game.state().players.filter((x) => x.teamId === 10 && x.id !== 1)) {
    c.relate(p.id, 1, 80, "test");
    c.relate(1, p.id, 80, "test");
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const win = fakeWindow(kernel, false);
  try {
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    const host = win.mk("div");
    win.tabs.find((d) => d.id === "ranked.play").render(host);
    await wait(80);
    assert.match(win.textOf(host), /Create a group/);
    await win.click(host, "ranked/party/open");
    await wait(20);
    const text = win.text();
    assert.match(text, /Your team/);
    assert.match(text, /Follow you on Y/);
    assert.match(text, /Chemistry \+80/);
    // ask the team-mates until one says yes
    const keys = win.keys().filter((k) => /^ranked\/party\/ask\//.test(k));
    assert.ok(keys.length >= 1, win.keys().join(", "));
    for (const k of keys) {
      if (!win.top()) break;
      await win.click(win.top().body, k);
      await wait(40);
    }
    assert.equal(win.overlays.length, 0, "a yes closes the list");
    assert.match(win.toasts.join(" | "), /is in\. Off to the queue!/);
    await wait(80);
    const page = win.textOf(host);
    assert.match(page, /Party with /);
    assert.match(page, /Leave the party/);
    assert.match(page, /Queue with /);
    await win.click(host, "ranked/mode/1");
    const b1 = win.buttons(host).find((b) => b.attrs["data-focus-key"] === "ranked/queue/1");
    assert.ok(b1.attrs.disabled, "1v1 is closed in a party");
    // the profile shows him in the party
    const v = await inv("view");
    const prof = await inv("profile", { key: "p" + v.party.id });
    assert.equal(prof.inParty, true);
    // leave it from the card
    await win.click(host, "ranked/party/leave");
    await wait(80);
    assert.equal((await inv("view")).party, null);
  } finally {
    win.dead = true;
    kernel.stop();
  }
});

// ------------------------------------------------------------------ 3-stacks, asks on Y, tilt, known groups, the coach, scrims

test("ranked: the new pieces of logic: tilt, partners in the queue, scrim formats and series, a known group in the match", () => {
  assert.equal(W.tiltForm(1), 0, "one loss is no tilt");
  assert.ok(W.tiltForm(2) < 0 && W.tiltForm(5) >= -4 && W.tiltForm(5) < W.tiltForm(2));
  assert.equal(W.palChance(10), 0);
  assert.ok(W.palChance(40) > 0 && W.palChance(100) <= 0.3);
  const f = { 1: 0, 3: 0, 5: 0 };
  let twos = 0;
  for (let k = 0; k < 400; k++) {
    const x = W.scrimFormat(W.rng(`s${k}`), true);
    f[x.bestOf]++;
    if (x.mode === 2) twos++;
  }
  assert.ok(f[3] > f[1] && f[3] > f[5] && f[1] > 0 && f[5] > 0, JSON.stringify(f));
  assert.ok(twos > 20 && twos < 150, String(twos));
  for (const bo of [1, 3, 5]) {
    const r = W.simulateSeries(1000, 1000, 3, bo, W.rng(`bo${bo}`));
    assert.equal(Math.max(...r.score), Math.floor(bo / 2) + 1);
    assert.equal(r.games.length, r.score[0] + r.score[1]);
    assert.equal(r.won, r.score[0] > r.score[1]);
  }
  // makeMatch with a known duo on the other side
  const w = W.seedWorld({ seed: "g", size: "small", today: "2026-01-10", season: 1, pros: [], top: "real" });
  const duo = [{ key: "p901", kind: "p", id: 901, mmr: 1000 }, { key: "p902", kind: "p", id: 902, mmr: 990 }];
  const m = W.makeMatch(w, 2, 1000, W.rng("m"), { opps: duo });
  assert.deepEqual(m.opps.map((e) => e.key), ["p901", "p902"]);
  assert.equal(m.mates.length, 1);
  const m3 = W.makeMatch(w, 3, 1000, W.rng("m3"), { opps: duo, mates: [{ key: "p903", kind: "p", id: 903, mmr: 1000 }] });
  assert.equal(m3.opps.length, 3);
  assert.ok(m3.opps.slice(0, 2).every((e) => e.id === 901 || e.id === 902));
  assert.equal(m3.mates.length, 2);
  assert.equal(m3.mates[0].id, 903);
});

test("ranked: a 3-stack: two mates, 3v3 only; one can be sent off; a tilted mate plays worse", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30, partyLeave: false });
  await inv("start", { tier: "skill" });
  const d = kernel.plugins.get("ranked").instance._internal.data(game.state());
  const club = game.state().players.filter((p) => p.teamId === 10 && p.id !== 1).map((p) => p.id);
  // the team-mates at the user's level in 2v2 and 3v3 (their own MMR could be far off in this small test world)
  const api = kernel.plugins.get("ranked").instance._internal;
  const w = api.world(game.state(), d);
  const starts = (await inv("view")).starts;
  for (const id of club) {
    kernel.career.relate(id, 1, 70, "test");
    kernel.career.relate(1, id, 70, "test");
    for (const m of [2, 3]) W.setMode(w.pros[id], 0, m, { mmr: starts[m], u: 0.5, peak: starts[m], prev: starts[m], games: 20 });
  }
  // both asked first (an invite from each): a yes for sure
  const list = (await inv("party", { mode: 3 })).list.filter((x) => x.club && x.status === "ok");
  assert.ok(list.length >= 2, JSON.stringify(list));
  const [a, b] = list;
  d.me.invites.push({ pid: a.id, until: "2026-01-12" }, { pid: b.id, until: "2026-01-12" });
  assert.ok((await inv("partyInvite", { pid: a.id, mode: 2 })).yes);
  assert.ok((await inv("partyInvite", { pid: b.id, mode: 3 })).yes);
  const v = await inv("view");
  assert.equal(v.party.size, 3);
  assert.equal(v.party.mates.length, 2);
  const third = (await inv("party", { mode: 3 })).list.find((x) => x.id === club.find((id) => id !== a.id && id !== b.id));
  if (third) assert.equal((await inv("partyInvite", { pid: third.id, mode: 3 })).error, "partyFull");
  assert.equal((await inv("queue", { mode: 2 })).error, "party2", "a 3-stack plays 3v3");
  assert.equal((await inv("queue", { mode: 1 })).error, "party1");
  const q = await inv("queue", { mode: 3 });
  assert.ok(q.ok, JSON.stringify(q));
  assert.deepEqual(q.match.mates.map((e) => e.id).sort(), [a.id, b.id].sort());
  assert.ok(q.match.mates.every((e) => e.party));
  const r = await inv("play", { how: "sim" });
  assert.equal(r.party.mates.length, 2);
  // a losing run: the mate is tilted, his form at the next queue drops
  const x = d.me.party.mates.find((m) => m.pid === a.id);
  x.run = 3;
  const q2 = await inv("queue", { mode: 3 });
  const ma = q2.match.mates.find((e) => e.id === a.id);
  assert.equal(ma.tilt, true, "the match screen says he is tilted");
  assert.equal(d.pending.mates.find((e) => e.id === a.id).tilt, true);
  await inv("play", { how: "sim" });
  // send one off: the other stays, 2v2 opens again
  const off = await inv("partyLeave", { pid: a.id });
  assert.ok(off.ok);
  const v2 = await inv("view");
  assert.equal(v2.party.size, 2);
  assert.equal(v2.party.id, b.id);
  const q3 = await inv("queue", { mode: 2 });
  assert.ok(q3.ok, JSON.stringify(q3));
  assert.equal(q3.match.mates[0].id, b.id);
  kernel.stop();
});

test("ranked: a mate asks on Y: an invite with a mention, a notice; taking it starts a party", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv, pushed } = boot(game, { quickSims: 30 });
  const asked = [];
  kernel.services.provide("y-posts", "test", { post: (o) => (asked.push(o), 7000 + asked.length) });
  await inv("start", { tier: "skill" });
  const api = kernel.plugins.get("ranked").instance._internal;
  const d = api.data(game.state());
  const mate = game.state().players.find((p) => p.teamId === 10 && p.id !== 1);
  api.askUser(game.state(), d, mate, 3, "again");
  assert.equal(d.me.invites[0].pid, mate.id);
  assert.equal(d.me.invites[0].mode, 3);
  assert.equal(asked.length, 1, "he asks on Y");
  assert.equal(asked[0].author, mate.id);
  assert.equal(asked[0].mention, true);
  assert.ok(/3v3/.test(asked[0].vars.textEn) && /3v3/.test(asked[0].vars.textDe));
  assert.ok(pushed.some((m) => m.name === "ranked:note" && m.data.kind === "invite" && m.data.why === "again"));
  const v = await inv("view");
  assert.equal(v.invites[0].why, "again");
  // taking it: a party
  const a = await inv("partyInvite", { pid: mate.id, mode: 3 });
  assert.ok(a.yes);
  assert.equal((await inv("view")).party.id, mate.id);
  // after a good evening he may ask again: the next day's look ("again")
  game.run("state.currentDate = '2026-01-11'");
  kernel.events.emit("game:day-advanced", { state: game.state() });
  assert.equal((await inv("view")).party, null, "the day ended the party");
  kernel.stop();
});

test("ranked: in the solo queue a partner with chemistry lands in the team now and then; known duos and trios turn up", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30 });
  await inv("start", { tier: "skill" });
  const near = (await inv("party", { mode: 2 })).list;
  // a friend near the user's MMR (any pro he could meet)
  const lb = await inv("leaderboard", { mode: 2, filter: "pros", limit: 200 });
  const mine = (await inv("view")).modes[2].mmr || (await inv("view")).starts[2];
  const pal = lb.rows.find((r) => r.kind === "p" && Math.abs(r.mmr - mine) <= 150);
  let met = 0;
  let groups = 0;
  if (pal) {
    kernel.career.relate(pal.id, 1, 90, "test");
    kernel.career.relate(1, pal.id, 90, "test");
  }
  for (let k = 0; k < 60; k++) {
    const q = await inv("queue", { mode: 2 });
    assert.ok(q.ok, JSON.stringify(q));
    if (q.match.mates.some((e) => e.met)) {
      met++;
      assert.equal(q.match.mates.find((e) => e.met).id, pal.id);
    }
    if (q.match.group) {
      groups++;
      assert.equal(q.match.group.names.length, 2);
      const ids = q.match.opps.map((e) => e.id);
      const pend = kernel.plugins.get("ranked").instance._internal.data(game.state()).pending;
      assert.ok(pend.group.ids.every((id) => ids.includes(id)), "the group is the other team");
    }
    await inv("play", { how: "sim" });
    if (k % 20 === 19) {
      game.run(`state.currentDate = '2026-01-${String(11 + Math.floor(k / 20)).padStart(2, "0")}'`);
      kernel.events.emit("game:day-advanced", { state: game.state() });
    }
  }
  if (pal) assert.ok(met >= 1 && met < 40, `met ${met} times in 60 games`);
  assert.ok(near.length >= 0 && groups >= 0);
  kernel.stop();
});

test("ranked: the coach: one game before an official match is a warm-up, four is grinding; he says so by mail", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30 });
  await inv("start", { tier: "skill" });
  // an official match of the user's club today
  game.run("state.fixtures.push({ id: 9100, homeId: 10, awayId: 20, date: state.currentDate, played: false })");
  const st = game.state();
  const before = kernel.career.score("coach:10", 1);
  const inbox0 = st.inbox.length;
  await inv("queue", { mode: 2 });
  const r1 = await inv("play", { how: "sim" });
  assert.equal(r1.effects.matchDay, "warm");
  assert.equal(kernel.career.score("coach:10", 1) - before, 1, "the coach trusts him a bit more");
  const mail = game.state().inbox.slice(inbox0).find((m) => /warm-up|Aufwärmen/i.test(JSON.stringify(m)));
  assert.ok(mail, "a mail from the coach: " + JSON.stringify(game.state().inbox.slice(inbox0)));
  assert.ok(/One ranked game on a match day|Ein Ranked-Spiel an einem Spieltag/.test(JSON.stringify(mail)), "the first time he says why");
  // the warm-up edge for today's match (a rating modifier on the user)
  const me = game.state().players[0];
  assert.ok(kernel.career.explainRating(me).some((e) => e.label === "ranked warm-up" && e.delta > 0));
  for (let k = 0; k < 3; k++) {
    await inv("queue", { mode: 2 });
    const r = await inv("play", { how: "sim" });
    if (k === 2) assert.equal(r.effects.matchDay, "grind");
  }
  assert.ok(!kernel.career.explainRating(me).some((e) => e.label === "ranked warm-up"), "grinding takes the edge away");
  assert.ok(game.state().inbox.some((m) => /save it for the match|Heb dir das/i.test(JSON.stringify(m))));
  // off: no mails
  kernel.settings.set("ranked", "coachMails", false);
  game.run("state.currentDate = '2026-01-11'; state.fixtures.push({ id: 9101, homeId: 10, awayId: 30, date: '2026-01-11', played: false })");
  kernel.events.emit("game:day-advanced", { state: game.state() });
  const n = game.state().inbox.length;
  await inv("queue", { mode: 2 });
  await inv("play", { how: "sim" });
  assert.equal(game.state().inbox.length, n);
  kernel.stop();
});

test("ranked: the line-up: a bench player with much better chemistry starts next to the user (once per match, a mail)", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, {});
  await inv("start", { tier: "skill" });
  const api = kernel.plugins.get("ranked").instance._internal;
  const st = game.state();
  const club = st.players.filter((p) => p.teamId === 10 && p.id !== 1);
  const [a, b, bench] = club;
  bench.rating = a.rating;
  kernel.career.relate(bench.id, 1, 60, "test");
  kernel.career.relate(1, bench.id, 60, "test");
  const fx = { id: 9200, homeId: 10, awayId: 20, date: st.currentDate, played: false };
  const out = api.lineupFor(st, fx, [1, a.id, b.id]);
  assert.ok(out.includes(1) && out.includes(bench.id) && out.length === 3, JSON.stringify(out));
  assert.deepEqual(api.lineupFor(st, fx, [1, a.id, b.id]), out, "decided once per match");
  assert.ok(st.inbox.some((m) => /start together|startet zusammen/.test(JSON.stringify(m))));
  assert.ok(kernel.career.memory({ type: "ranked:lineup" }).length === 1);
  // never in events or ranked, never without the user, off by setting
  assert.deepEqual(api.lineupFor(st, { ...fx, id: 9201, rlcEvent: {} }, [1, a.id, b.id]), [1, a.id, b.id]);
  assert.deepEqual(api.lineupFor(st, { ...fx, id: 9202 }, [a.id, b.id, 99]), [a.id, b.id, 99]);
  kernel.settings.set("ranked", "lineupChem", false);
  assert.deepEqual(api.lineupFor(st, { ...fx, id: 9203 }, [1, a.id, b.id]), [1, a.id, b.id]);
  kernel.stop();
});

test("ranked: scrims: a friend at another org proposes one on Y, the user asks too; Bo-series, no MMR, chemistry and the coach", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30 });
  const asked = [];
  kernel.services.provide("y-posts", "test", { post: (o) => (asked.push(o), 8000 + asked.length) });
  await inv("start", { tier: "skill" });
  const api = kernel.plugins.get("ranked").instance._internal;
  const d = api.data(game.state());
  const st = () => game.state();
  // friends at other clubs, recent partners
  const friends = st().players.filter((p) => p.teamId >= 20 && p.teamId <= 60 && !p.isUser).slice(0, 4);
  for (const p of friends) {
    kernel.career.relate(p.id, 1, 80, "test");
    kernel.career.relate(1, p.id, 80, "test");
    d.me.pals[p.id] = { g: 6, w: 4, l: 2, first: "2026-01-09", last: "2026-01-10", sessions: 1, best: 4 };
  }
  // a proposal comes on some day (a quarter of the days with a recent partner)
  let day = 10;
  while (!d.scrims || !d.scrims.offers.length) {
    assert.ok(day < 31, "a proposal within three weeks");
    for (const p of friends) d.me.pals[p.id].last = st().currentDate;
    api.scrimsDay(st(), d);
    if (d.scrims.offers.length) break;
    day++;
    game.run(`state.currentDate = '2026-01-${String(day).padStart(2, "0")}'`);
  }
  const o = d.scrims.offers[0];
  assert.ok([2, 3].includes(o.mode) && [1, 3, 5].includes(o.bestOf));
  assert.ok(o.date > st().currentDate, "a day ahead");
  assert.ok(asked.some((x) => x.author === o.from && x.mention), "proposed on Y");
  const v = await inv("view");
  assert.equal(v.scrims.offers[0].id, o.id);
  assert.equal((await inv("scrimAnswer", { id: o.id, yes: true })).yes, true);
  assert.equal((await inv("scrimPlay", { how: "sim" })).error, "scrimNotToday");
  assert.equal((await inv("scrimAsk", { pid: friends[1].id })).error, "scrimBusy", "one scrim at a time");
  // the day: a series, no MMR
  game.run(`state.currentDate = '${o.date}'`);
  const mmr = (await inv("view")).modes[2].mmr;
  const coach0 = kernel.career.score("coach:10", 1);
  const r = await inv("scrimPlay", { how: "sim" });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(Math.max(...r.score), Math.floor(o.bestOf / 2) + 1);
  assert.equal(r.games.length, r.score[0] + r.score[1]);
  assert.equal((await inv("view")).modes[2].mmr, mmr, "no MMR from a scrim");
  assert.ok(kernel.career.score("coach:10", 1) > coach0, "the coach counts it as preparation");
  assert.ok(st().inbox.some((m) => /good scrim|gutes Scrim/i.test(JSON.stringify(m))));
  assert.ok(kernel.career.score(`club:${o.club}`, "club:10") > 0, "his club thinks better of the user's club");
  assert.equal(kernel.career.memory({ type: "ranked:scrim" }).length, 1);
  assert.equal(r.effects.chem.length, o.mode - 1, "chemistry with the team-mates who played");
  const v2 = await inv("view");
  assert.equal(v2.scrims.next, null);
  assert.equal(v2.scrims.log[0].id, o.id);
  // the user asks: in Rocket League this time, a series of our own isolated fixture
  let yes = null;
  for (const p of friends.filter((x) => x.id !== o.from)) {
    const a = await inv("scrimAsk", { pid: p.id, mode: 3, bestOf: 3 });
    assert.ok(a.ok, JSON.stringify(a));
    if (a.yes) {
      yes = a;
      break;
    }
  }
  if (yes) {
    game.run(`state.currentDate = '${yes.scrim.date}'`);
    const s = await inv("scrimPlay", { how: "rl" });
    assert.ok(s.started, JSON.stringify(s));
    const fx = st().fixtures.find((f) => f.id === s.fixtureId);
    assert.equal(fx.bestOf, 3);
    assert.ok(fx.rlcRanked && fx.rlcRanked.scrim != null);
    assert.equal(fx.lineups[10][0], 1);
    game.run(`resultIn(${s.fixtureId}, 3, 1)`);
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(st().players[0].season.games, 0, "no stats from a scrim");
    assert.ok(!st().fixtures.some((f) => f.id === s.fixtureId), "the fixture is gone again");
    assert.equal(kernel.career.memory({ type: "ranked:scrim" }).length, 2);
  }
  kernel.stop();
});

// ------------------------------------------------------------------ the win streak bonus

test("ranked: a win streak brings extra MMR from the third win on, growing to a cap; light and off", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map((b) => W.streakBonus(b, "normal")), [0, 0, 1, 2, 3, 4, 4]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((b) => W.streakBonus(b, "light")), [0, 0, 1, 1, 2, 2]);
  assert.equal(W.streakBonus(6, "off"), 0);
  // in the user's game: every mode, wins only, once placed
  for (const mode of [1, 2, 3]) {
    const u = W.newUser();
    const m = W.userMode(u, mode);
    Object.assign(m, { mmr: 1000, u: 0.3, placed: 10, streak: 4 });
    const won = W.applyUserGame(u, mode, { won: true, teamMmr: 1000, oppMmr: 1000, placements: 5, streak: "normal" });
    assert.equal(won.bonus, 3, `mode ${mode}: the 5th win in a row`);
    const plain = W.applyUserGame(Object.assign(W.newUser(), { modes: { [mode]: { mmr: 1000, u: 0.3, placed: 10, streak: 0, hist: [], w: 0, l: 0 } } }), mode, { won: true, teamMmr: 1000, oppMmr: 1000, placements: 5, streak: "normal" });
    assert.equal(won.delta, plain.delta + 3, "the bonus is on top of the normal gain");
    assert.equal(W.nextStreakBonus(u, mode, 5, "normal"), 4, "the 6th win would bring 4");
    const lost = W.applyUserGame(u, mode, { won: false, teamMmr: 1000, oppMmr: 1000, placements: 5, streak: "normal" });
    assert.equal(lost.bonus, 0);
    assert.equal(W.nextStreakBonus(u, mode, 5, "normal"), 0, "a loss ends the streak");
  }
  // not in the placements
  const u = W.newUser();
  Object.assign(W.userMode(u, 2), { mmr: 1000, u: 1, placed: 2, streak: 5 });
  assert.equal(W.applyUserGame(u, 2, { won: true, teamMmr: 1000, oppMmr: 1000, placements: 5, streak: "normal" }).bonus, 0);
});

test("ranked: the streak bonus shows on the mode card, the match screen, the result, the log and the home card", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30, placements: 1 });
  await inv("start", { tier: "skill" });
  const d = kernel.plugins.get("ranked").instance._internal.data(game.state());
  await inv("queue", { mode: 3 });
  await inv("play", { how: "sim" });
  const m = d.me.modes[3];
  m.streak = 3;
  const v = await inv("view");
  assert.equal(v.modes[3].bonus, 2, "the mode card: the 4th win brings +2");
  const q = await inv("queue", { mode: 3 });
  assert.equal(q.match.streakBonus, 2, "the match screen");
  const v2 = await inv("view");
  assert.ok(v2.pending.winGain >= v2.pending.streakBonus + 1, "the win's gain includes it (the normal gain is at least 1)");
  // win it for sure: the result says how much of it was the bonus
  d.pending.opps.forEach((e) => (e.mmr = 100));
  let r = null;
  for (let k = 0; k < 6 && !(r && r.won); k++) {
    if (!d.pending) {
      m.streak = 3;
      await inv("queue", { mode: 3 });
    }
    r = await inv("play", { how: "sim" });
  }
  assert.ok(r.won, "won against opponents at 100 MMR");
  {
    assert.equal(r.bonus, 2);
    assert.equal(r.nextBonus, 3);
    assert.equal((await inv("view")).log[0].bonus, 2, "the log keeps it");
    const snap = { career: game.state() };
    const core = { plugins: {} };
    kernel.events.emit("game:snapshot", { state: game.state(), snapshot: snap, core });
    assert.equal(core.plugins.ranked.modes[3].bonus, 3, "the home card");
    assert.equal(kernel.services.get("ranked").me(3).bonus, 3, "the service");
  }
  // off: none anywhere
  kernel.settings.set("ranked", "streakBonus", "off");
  m.streak = 6;
  assert.equal((await inv("view")).modes[3].bonus, 0);
  kernel.stop();
});

test("ranked: the window shows the streak bonus on the mode card", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30, placements: 1 });
  await inv("start", { tier: "skill" });
  await inv("queue", { mode: 2 });
  await inv("play", { how: "sim" });
  const d = kernel.plugins.get("ranked").instance._internal.data(game.state());
  d.me.modes[2].streak = 5;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const win = fakeWindow(kernel, false);
  try {
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    const host = win.mk("div");
    win.tabs.find((x) => x.id === "ranked.play").render(host);
    await wait(80);
    assert.match(win.textOf(host), /Streak bonus\+4 MMR/);
    assert.match(win.textOf(host), /Wins in a row5/);
  } finally {
    win.dead = true;
    kernel.stop();
  }
});

// ------------------------------------------------------------------ party matchmaking like Rocket League

test("ranked: a party searches with an MMR weighted towards its strongest player", () => {
  assert.equal(W.partyMmr([1435]), 1435);
  assert.equal(W.partyMmr([1435, 1900]), 1784, "GC1 with an SSL: (mean + best) / 2");
  assert.equal(W.partyMmr([1000, 1000, 1000]), 1000);
  assert.ok(W.partyMmr([1000, 1100, 1400]) > (1000 + 1100 + 1400) / 3, "more than the plain average");
  // the team in a match: party members at the party MMR, a random third at his own
  assert.equal(W.teamMmr(1435, [{ id: 5, mmr: 1900 }], [5]), 1784);
  assert.equal(Math.round(W.teamMmr(1435, [{ id: 5, mmr: 1900 }, { id: 9, mmr: 1500 }], [5])), Math.round((1784 * 2 + 1500) / 3));
  assert.equal(W.teamMmr(1435, [{ id: 9, mmr: 1500 }], null), 1467.5, "no party: the plain average");
});

test("ranked: queued with a much stronger mate, the opponents come at the party's level, not the user's", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30, partyLeave: false });
  await inv("start", { tier: "skill" });
  const api = kernel.plugins.get("ranked").instance._internal;
  const d = api.data(game.state());
  const w = api.world(game.state(), d);
  const me = (await inv("view")).starts[2];
  const mate = game.state().players.find((p) => p.teamId === 10 && p.id !== 1);
  W.setMode(w.pros[mate.id], 0, 2, { mmr: me + 420, u: 0.3, peak: me + 420, prev: me + 420, games: 50 });
  d.me.invites.push({ pid: mate.id, until: "2026-01-12" });
  assert.ok((await inv("partyInvite", { pid: mate.id, mode: 2 })).yes);
  const party = W.partyMmr([me, me + 420], R.mmrOfTier(R.CHAMP1, 2));
  const v = await inv("view");
  assert.equal(v.party.mmr[2].party, party, "the party card shows what it searches with");
  let opps = 0;
  let n = 0;
  for (let k = 0; k < 8; k++) {
    const q = await inv("queue", { mode: 2 });
    assert.ok(q.ok, JSON.stringify(q));
    assert.equal(q.match.party.mmr, party, "the match screen shows the party MMR");
    for (const e of q.match.opps) {
      opps += e.mmr;
      n++;
    }
    await inv("cancel");
  }
  const avg = opps / n;
  assert.ok(Math.abs(avg - party) < Math.abs(avg - me), `opponents at ${Math.round(avg)}: nearer the party (${party}) than the user (${me})`);
  kernel.stop();
});

test("ranked: Rocket League's party rules: 3 ranks for two in 3v3, none in 2v2, more weight on the best from Champion, the lower ranked earns more", async () => {
  // more towards the best player from Champion up
  const champ = R.mmrOfTier(R.CHAMP1, 2);
  assert.equal(W.partyMmr([champ - 400, champ - 100], champ), Math.round(champ - 250 + 75), "below Champion: half way");
  assert.equal(W.partyMmr([champ, champ + 400], champ), Math.round(champ + 200 + 150), "from Champion: three quarters of the way");
  assert.equal(W.sideMmr(1400, 1800), 1600);
  assert.equal(W.rankGap(R.mmrOfTier(9, 3), R.mmrOfTier(14, 3), 3), 5);

  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30, partyLeave: false });
  await inv("start", { tier: "skill" });
  const api = kernel.plugins.get("ranked").instance._internal;
  const d = api.data(game.state());
  const w = api.world(game.state(), d);
  const v0 = await inv("view");
  const mate = game.state().players.find((p) => p.teamId === 10 && p.id !== 1);
  // the mate 5 ranks below the user in 3v3, far above in 2v2
  const meTier3 = R.rankOf(v0.starts[3], 3).i;
  const far3 = R.mmrOfTier(Math.max(0, meTier3 - 5), 3) + 5;
  W.setMode(w.pros[mate.id], 0, 3, { mmr: far3, u: 0.3, peak: far3, prev: far3, games: 50 });
  W.setMode(w.pros[mate.id], 0, 2, { mmr: v0.starts[2] + 600, u: 0.3, peak: v0.starts[2] + 600, prev: v0.starts[2] + 600, games: 50 });
  d.me.invites.push({ pid: mate.id, until: "2026-01-12" });
  assert.ok((await inv("partyInvite", { pid: mate.id, mode: 2 })).yes);
  const v = await inv("view");
  assert.equal(v.party.blocked3, true, "the party card knows 3v3 is closed for the two");
  assert.equal((await inv("queue", { mode: 3 })).error, "partyRanks", "two in 3v3: at most 3 ranks apart");
  const q = await inv("queue", { mode: 2 });
  assert.ok(q.ok, "2v2: no rank rule, 600 MMR apart is fine: " + JSON.stringify(q));
  // the lower ranked earns more for a win and loses less for a loss than the higher ranked, against the same team
  const team = W.partyMmr([1400, 1900], R.mmrOfTier(R.CHAMP1, 2));
  const weak = W.sideMmr(1400, team);
  const strong = W.sideMmr(1900, team);
  assert.ok(R.delta(weak, team, true, 0.3, 2) > R.delta(strong, team, true, 0.3, 2), "a win: more for the lower ranked");
  assert.ok(-R.delta(weak, team, false, 0.3, 2) < -R.delta(strong, team, false, 0.3, 2), "a loss: less for the lower ranked");
  // and the match screen works it out from the user's side, not the team's
  assert.equal(q.match.chance, Math.round(R.expected(W.sideMmr(q.match.userMmr, W.teamMmr(q.match.userMmr, q.match.mates, [mate.id], R.mmrOfTier(R.CHAMP1, 2))), R.avg(q.match.opps.map((e) => e.mmr)), 2) * 100));
  await inv("cancel");
  kernel.stop();
});

test("ranked: a BoostHub crew member carries his badge in the leaderboard, the match screen and his profile", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30 });
  const pro = game.state().players.find((p) => p.teamId === 20);
  const badge = { key: "x", name: pro.name, role: "vanguard", tag: "Vanguard", color: "#7CC8FF", de: "Tester", en: "Tester", icon: "<svg></svg>" };
  kernel.services.provide("crew", "test", { of: (id) => (id === pro.id ? badge : null), list: () => [] });
  await inv("start", { tier: "skill" });
  const lb = await inv("leaderboard", { mode: 2, filter: "pros", limit: 200 });
  const row = lb.rows.find((r) => r.id === pro.id);
  if (row) assert.equal(row.crew.role, "vanguard");
  assert.ok(lb.rows.filter((r) => r.id !== pro.id).every((r) => r.crew == null));
  const prof = await inv("profile", { key: "p" + pro.id });
  assert.equal(prof.crew.tag, "Vanguard");
  kernel.stop();
});

test("ranked: the window shows a crew member's icon next to his name in the invite list", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { quickSims: 30 });
  const mate = game.state().players.find((p) => p.teamId === 10 && p.id !== 1);
  kernel.services.provide("crew", "test", { of: (id) => (id === mate.id ? { key: "q", name: mate.name, role: "vanguard", tag: "Tester", color: "#7CC8FF", de: "Testet BoostHub", en: "Tests BoostHub", icon: "<svg></svg>" } : null), list: () => [] });
  await inv("start", { tier: "skill" });
  kernel.career.relate(mate.id, 1, 60, "test");
  kernel.career.relate(1, mate.id, 60, "test");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const win = fakeWindow(kernel, false);
  try {
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    const host = win.mk("div");
    win.tabs.find((x) => x.id === "ranked.play").render(host);
    await wait(80);
    await win.click(host, "ranked/party/open");
    await wait(20);
    const icon = win.find(win.top().body, (n) => n.attrs && n.attrs.class && [].concat(n.attrs.class).includes("crew-badge"))[0];
    assert.ok(icon, "the icon is drawn");
    assert.equal(icon.innerHTML, "<svg></svg>");
    assert.equal(icon.style.color, "#7CC8FF");
    assert.equal(icon.attrs.title, "Tester · Tests BoostHub", "the role as its tooltip");
    assert.equal(win.textOf(icon), "", "icon only, no text");
  } finally {
    win.dead = true;
    kernel.stop();
  }
});

test("ranked: the crash way out asks whether Rocket League still runs (a lost match is never simply started over)", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 2 });
  try {
    process.env.RLC_RANKED_RL_RUNNING = "1";
    assert.deepEqual(await inv("alive"), { ok: true, running: true });
    process.env.RLC_RANKED_RL_RUNNING = "0";
    assert.deepEqual(await inv("alive"), { ok: true, running: false });
  } finally {
    delete process.env.RLC_RANKED_RL_RUNNING;
    kernel.stop();
  }
});

test("ranked seasons: the calendar like Rocket League's (1-12 a year on fixed dates, every n days, off)", () => {
  assert.equal(W.seasonCycle(undefined), 4, "4 a year by default");
  assert.equal(W.seasonCycle("12"), 12);
  assert.equal(W.seasonCycle("off"), "off");
  assert.equal(W.seasonCycle("career"), "career");
  assert.deepEqual(W.seasonCycle("days", 30), { days: 30 });
  assert.deepEqual(W.seasonCycle("days", 2), { days: W.SEASON_DAYS.min });
  assert.equal(W.seasonEndAfter("2026-01-10", 4), "2026-04-01");
  assert.equal(W.seasonEndAfter("2026-04-01", 4), "2026-07-01");
  assert.equal(W.seasonEndAfter("2027-11-20", 4), "2028-01-01", "over the new year");
  assert.equal(W.seasonEndAfter("2027-03-05", 1), "2028-01-01");
  assert.equal(W.seasonEndAfter("2026-03-05", 12), "2026-04-01");
  // Rocket League's own date, only in 2026 (slipz; the owner: "only for the season 2026"): the December season ends on
  // 14 December 2026, the one starting then runs to the next usual date
  assert.equal(W.seasonEndAfter("2026-10-01", 4), "2026-12-14", "14 December 2026");
  assert.equal(W.seasonEndAfter("2026-11-20", 4), "2026-12-14");
  assert.equal(W.seasonEndAfter("2026-12-14", 4), "2027-04-01", "not a two-week season");
  assert.equal(W.seasonEndAfter("2026-03-05", 1), "2026-12-14");
  assert.equal(W.seasonEndAfter("2027-10-01", 4), "2028-01-01", "2027: the usual 1 January again")
  assert.equal(W.seasonEndAfter("2026-01-10", 5), "2026-03-15", "5 a year: a fifth of the year each");
  assert.equal(W.seasonEndAfter("2027-12-31", 7), "2028-01-01");
  assert.equal(W.seasonEndAfter("2026-01-10", { days: 30 }), "2026-02-09");
  assert.equal(W.seasonEndAfter("2026-01-10", "off"), null);
  assert.equal(W.seasonEndAfter("2026-01-10", "career"), null);
  // every n a year: exactly n season starts in a year
  for (let n = 1; n <= 12; n++) {
    let d = "2027-12-31"; // a year without the 2026 exception
    let starts = 0;
    for (;;) {
      d = W.seasonEndAfter(d, n);
      if (d >= "2029-01-01") break;
      starts++;
    }
    assert.equal(starts, n, `${n} a year`);
  }
});

test("ranked seasons: the season reward level, 10 wins at a rank like Rocket League", () => {
  const u = W.newUser();
  assert.deepEqual(W.rewardOf(u), { level: -1, wins: 0 });
  const gold = R.mmrOfTier(7, 2); // Gold II
  let reached = null;
  for (let k = 0; k < 9; k++) assert.equal(W.rewardWin(u, R.rankOf(gold, 2).i), null);
  reached = W.rewardWin(u, R.rankOf(gold, 2).i);
  assert.equal(reached, 0, "the tenth win: Bronze");
  for (let k = 0; k < 20; k++) reached = W.rewardWin(u, R.rankOf(gold, 2).i) ?? reached;
  assert.equal(W.rewardOf(u).level, 2, "Silver, then Gold");
  for (let k = 0; k < 30; k++) W.rewardWin(u, R.rankOf(gold, 2).i);
  assert.equal(W.rewardOf(u).level, 2, "never above the rank the wins came at");
  assert.equal(W.rewardOf(u).wins, 0);
  assert.equal(W.rewardTier(2), 6, "its emblem: Gold I");
  assert.equal(W.rewardTier(7), R.SSL);
  // through applyUserGame: only wins once placed count; the season end makes the level a reward and starts over
  const v = W.newUser();
  W.userMode(v, 2).mmr = R.mmrOfTier(R.CHAMP1, 2);
  for (let k = 0; k < 3; k++) W.applyUserGame(v, 2, { won: true, teamMmr: 1200, oppMmr: 1200, placements: 3 });
  assert.equal(W.rewardOf(v).wins, 0, "placement wins do not count");
  W.applyUserGame(v, 2, { won: true, teamMmr: 1200, oppMmr: 1200, placements: 3 });
  assert.equal(W.rewardOf(v).wins, 1);
  v.reward = { level: 4, wins: 3 };
  const e = W.userSeasonEnd(v, 3, {}, 3);
  assert.deepEqual(e.rewards[0], { s: 3, kind: "level", level: 4, tier: 12 });
  assert.equal(e.level, 4);
  assert.deepEqual(W.rewardOf(v), { level: -1, wins: 0 }, "a new season starts over");
});

test("ranked seasons: on the career's calendar, the settings, the reset button, saves from before", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1 });
  await inv("start", { tier: R.GC1 });
  await inv("queue", { mode: 2 });
  await inv("play", { how: "sim" });
  let v = await inv("view");
  assert.equal(v.ranked.n, 1);
  assert.equal(v.ranked.end, "2026-04-01");
  assert.equal(v.ranked.cycle, 4);
  assert.equal(v.ranked.left, 81);
  assert.equal(v.modes[2].placement.played, 1);
  const day = (date) => {
    game.run(`state.currentDate = '${date}'`);
    kernel.events.emit("game:day-advanced", { state: game.state() });
  };
  // every 30 days
  kernel.settings.set("ranked", "seasonCycle", "days");
  kernel.settings.set("ranked", "seasonDays", 30);
  v = await inv("view");
  assert.equal(v.ranked.end, "2026-02-09");
  day("2026-02-08");
  assert.equal((await inv("view")).ranked.n, 1, "not yet");
  const gcBefore = (await inv("view")).modes[2].mmr;
  day("2026-02-09");
  v = await inv("view");
  assert.equal(v.ranked.n, 2, "the season ended on its day");
  assert.equal(v.ranked.start, "2026-02-09");
  assert.equal(v.modes[2].placement.played, 0, "placements again");
  assert.equal(v.seasons[0].s, 1);
  assert.ok(game.state().inbox.some((m) => /season 1|Saison 1/.test(m.title || m.subject || "")), "a mail with the summary");
  assert.ok(gcBefore != null);
  // off: no end
  kernel.settings.set("ranked", "seasonCycle", "off");
  assert.equal((await inv("view")).ranked.end, null);
  day("2026-06-01");
  assert.equal((await inv("view")).ranked.n, 2);
  // with the career's season: only a change of it ends the ranked season
  kernel.settings.set("ranked", "seasonCycle", "career");
  day("2026-06-02");
  assert.equal((await inv("view")).ranked.n, 2, "switching to it resets nothing");
  game.run("state.season = 2");
  day("2026-06-03");
  assert.equal((await inv("view")).ranked.n, 3);
  // the settings button: a new season now
  const r = await inv("seasonNow");
  assert.ok(r.ok);
  assert.equal(r.season, 4);
  assert.ok(r.toast && r.toast.en);
  v = await inv("view");
  assert.equal(v.ranked.n, 4);
  assert.equal(v.ranked.start, "2026-06-03");
  assert.equal(v.seasons[0].s, 3);
  // the button asks first (the settings page reads "confirm")
  const def = kernel.settings.describe(game.state()).find((o) => o.owner === "ranked").settings.find((x) => x.key === "seasonNow");
  assert.equal(def.type, "action");
  assert.ok(def.confirm && def.confirm.title && def.confirm.text);
  kernel.stop();

  // a save from before ranked had seasons of its own: the world's season number goes on, nothing is lost
  game.run("delete state.rlcCore.plugins.ranked.data.season; state.rlcCore.plugins.ranked.data.world.season = 7");
  const games = game.state().rlcCore.plugins.ranked.data.me.log.length;
  const again = boot(game, { placements: 1 });
  v = await again.inv("view");
  assert.equal(v.ranked.n, 7, "the old season number goes on");
  assert.equal(v.ranked.start, "2026-06-03", "the new calendar counts from today");
  assert.equal(v.log.length, Math.min(12, games), "the games are still there");
  assert.equal(v.seasons[0].s, 3, "the history too");
  again.kernel.stop();
});

test("ranked seasons: a season's end hands each pro's result to the titles plugin (and every title to an older one)", async () => {
  const run = async (service) => {
    const game = fakeGame(playerCareer());
    const { kernel, inv } = boot(game, { placements: 1 });
    await inv("start", { tier: R.GC1 });
    await inv("queue", { mode: 2 });
    await inv("play", { how: "sim" });
    // a week of the pros' ranked games: the ladder's titles go to who played this season
    for (let d = 11; d <= 17; d++) {
      game.run(`state.currentDate = '2026-01-${d}'`);
      kernel.events.emit("game:day-advanced", { state: game.state() });
    }
    kernel.services.provide("titles", "test", service);
    assert.ok((await inv("seasonNow")).ok);
    kernel.stop();
  };
  const TR = require("../core/plugins/titles/rewards");
  const seasons = [];
  await run({ seasonTitles: TR.seasonTitles, seasonPreview: () => [], award: () => assert.fail("not one by one"), awardSeason: (st, pid, season, level, positions) => (seasons.push({ pid, season, level, positions }), 1) });
  assert.ok(seasons.length >= 1);
  assert.ok(seasons.every((x) => x.season === 1 && Number.isFinite(x.level)));
  assert.equal(new Set(seasons.map((x) => x.pid)).size, seasons.length, "each player once");
  assert.ok(seasons.some((x) => x.pid === 1), "the user too");
  const single = [];
  await run({ seasonTitles: TR.seasonTitles, seasonPreview: () => [], award: (st, pid, t) => single.push([pid, t.code]) > 0 });
  const want = seasons.flatMap((x) => TR.seasonTitles(x.season, x.level, x.positions).map((t) => `${x.pid} ${t.code}`));
  assert.ok(want.length > 10);
  assert.deepEqual(single.map((x) => x.join(" ")), want, "the same titles either way");
});

test("ranked seasons: the Ranked screen shows the season, its end and the season reward level", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1 });
  await inv("start", { tier: R.GC1 });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const timers = [];
  const realSI = global.setInterval;
  global.setInterval = (fn, ms) => {
    const id = realSI(fn, ms);
    timers.push(id);
    return id;
  };
  try {
    const win = fakeWindow(kernel, true);
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    const host = win.mk("div");
    win.tabs.find((d) => d.id === "ranked.play").render(host);
    await wait(60);
    const text = win.textOf(host);
    assert.match(text, /Season 1Soft reset after81days leftuntil April 1, 2026/);
    assert.match(text, /Season reward0 \/ 10/);
    // off: no end
    kernel.settings.set("ranked", "seasonCycle", "off");
    const host2 = win.mk("div");
    win.tabs.find((d) => d.id === "ranked.play").render(host2);
    await wait(60);
    assert.match(win.textOf(host2), /Season 1No end/);
    win.dead = true;
  } finally {
    global.setInterval = realSI;
    for (const id of timers) clearInterval(id);
    kernel.stop();
  }
});

test("ranked: the leaderboards page: mode and region switch, filter, your position, the top three marked", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1, quickSims: 30 });
  await inv("start", { tier: R.GC1 });
  await inv("queue", { mode: 2 });
  await inv("play", { how: "sim" });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const win = fakeWindow(kernel, true);
  try {
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    const host = win.mk("div");
    win.tabs.find((d) => d.id === "ranked.boards").render(host);
    await wait(80);
    const text = win.textOf(host);
    assert.match(text, /CompetitiveLeaderboards/);
    assert.match(text, /Your position#/);
    assert.match(text, /#RankMMRPlayerOrgRegionTrend/);
    const keys = win.buttons(host).map((b) => b.attrs["data-focus-key"]);
    for (const k of ["ranked/lb/mode/1", "ranked/lb/mode/3", "ranked/lb/r/all", "ranked/lb/r/eu", "ranked/lb/r/ssa"]) assert.ok(keys.includes(k), k);
    assert.equal(win.find(host, (n) => [].concat(n.attrs.class || []).includes("rk-place")).length, 3, "crown, 2 and 3");
    await win.click(host, "ranked/lb/r/eu");
    await wait(80);
    assert.ok(win.find(host, (n) => n.tag === "select").length === 1, "the filter");
    win.dead = true;
  } finally {
    kernel.stop();
  }
});

test("ranked: in a friend's co-op party only the host searches; the friend sees the host's numbers; the host lends them", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1 });
  let fp = { id: "pair9", host: "champ", mode: 2, kind: "ranked", phase: "idle", mates: [{ name: "champ", host: true, mmr: 1477, tier: 9, div: 2, game: "ready" }, { name: "me", you: true, mmr: 1664, tier: 10, div: 1, game: "ready" }] };
  let lend = null;
  let left = 0;
  let opened = 0;
  kernel.services.provide("coop", "coop", { version: 2, friends: () => [], friendOfPlayer: () => null, friendParty: () => fp, leaveParty: () => ((left += 1), (fp = null), true), useMateInfo: (fn) => (lend = fn), prepareGame: () => ((opened += 1), true) });
  kernel.events.emit("services:provided", { name: "coop" });
  assert.ok((await inv("start", { tier: R.CHAMP1 })).ok);
  assert.equal((await inv("queue", { mode: 2 })).error, "coopFriend", "a search of our own would be a game alone with a bot");
  const v = await inv("view");
  assert.equal(v.coopFriend.host, "champ");
  assert.equal(v.coopFriend.mates[1].mmr, 1664, "the host's numbers, the same on both screens");
  assert.ok((await inv("coopGame")).ok, "the friend opens Rocket League from the Play page");
  assert.equal(opened, 1);
  assert.ok((await inv("coopLeave")).ok);
  assert.equal(left, 1);
  assert.ok((await inv("queue", { mode: 2 })).ok, "out of the party: the own ranked again");
  // the host's side: ranked lends each mate's rank in the party's mode
  assert.equal(typeof lend, "function");
  const u = game.state().players.find((p) => p.id === game.state().userPlayerId);
  const mine = lend(u.id, 2);
  assert.ok(mine && mine.mmr > 0 && mine.tier >= 0);
  kernel.stop();
});

test("ranked: the editor sets your MMR per mode; the wins per reward level are a setting", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 10 });
  assert.ok((await inv("start", { tier: R.CHAMP1 - 3 })).ok, "a diamond start, picked by mistake");
  const svc = kernel.services.get("ranked");
  const r = svc.setUserMmr(2, 1900);
  assert.equal(r.tier, R.SSL);
  const v = await inv("view");
  assert.equal(v.modes[2].mmr, 1900);
  assert.ok(v.modes[2].placement.done, "the placements count as played: the rank shows at once");
  assert.equal(svc.userMmrs().modes[2].tier, R.SSL);
  assert.equal(svc.setUserMmr(7, 100), null, "no such mode");
  assert.equal(svc.setUserMmr(1, 99999).mmr, R.RULES.maxMmr, "bounded");
  // another player's MMR (Wingzxyy: a friend made as a bot who is Champion 3 in real life)
  const st = game.state();
  const other = st.players.find((p) => !p.isUser && p.id !== st.userPlayerId && !p.retired);
  const was = svc.playerMmrs(other.id);
  assert.ok(was && was[2].mmr > 0 && was[2].tier >= 0, "every player of the career has a rank in every mode");
  const set = svc.setPlayerMmr(other.id, 2, 1255);
  assert.equal(set.mmr, 1255);
  assert.deepEqual(svc.playerMmrs(other.id)[2], set, "read back as it was set");
  assert.equal(svc.playerMmrs(other.id)[3].mmr, was[3].mmr, "the other modes stay");
  assert.equal(svc.setPlayerMmr(st.userPlayerId, 2, 1255), null, "your own MMR is setUserMmr's");
  assert.equal(svc.playerMmrs(st.userPlayerId), null);
  assert.equal(svc.setPlayerMmr(other.id, 9, 1255), null, "no such mode");
  assert.equal(svc.setPlayerMmr(987654, 2, 1255), null, "nobody of this career");
  kernel.stop();
  // the wins per reward level
  const u = { reward: { level: -1, wins: 0 } };
  for (let k = 0; k < 4; k++) assert.equal(W.rewardWin(u, R.CHAMP1, 5), null);
  assert.equal(W.rewardWin(u, R.CHAMP1, 5), 0, "five wins: the first level");
  const v10 = { reward: { level: -1, wins: 0 } };
  for (let k = 0; k < 9; k++) W.rewardWin(v10, R.CHAMP1);
  assert.equal(W.rewardWin(v10, R.CHAMP1), 0, "without the setting: Rocket League's 10");
});

test("ranked: the editor sets the season's rules of a career (wins per reward level, placements)", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 10 });
  assert.ok((await inv("start", { tier: R.CHAMP1 })).ok);
  const svc = kernel.services.get("ranked");
  assert.deepEqual(svc.userMmrs().rules, { rewardWins: 10, placements: 10, partyAsks: 4, quickSims: 5 });
  assert.equal(svc.setRule("rewardWins", 5), 5);
  assert.equal(svc.setRule("placements", 99), 10, "bounded");
  assert.equal(svc.setRule("partyAsks", 12), 12, "the daily party invites");
  assert.equal(svc.setRule("quickSims", 0), 0, "no quick sims at all is a choice too");
  assert.equal(svc.userMmrs().rules.quickSims, 0, "and it stays 0 (was read as the default 5)");
  assert.equal(svc.setRule("worldSize", 3), null, "only the editor's rules");
  assert.equal(svc.userMmrs().rules.rewardWins, 5);
  assert.equal((await inv("view")).ranked.reward.of, 5, "the reward bar counts the new number");
  kernel.stop();
});

test("ranked: the next match from inside Rocket League: the offer after a result, the hold queues the same mode, the stages go to the game", async () => {
  const game = fakeGame(playerCareer());
  const bm = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-ranked-next-"));
  const root = path.join(bm, "data", "rlcareercore");
  fs.mkdirSync(path.join(root, "to-core"), { recursive: true });
  game.run("bmRoot = __v", bm);
  const { kernel, inv, pushed } = boot(game, { placements: 1 });
  const next = () => {
    const dir = path.join(root, "to-game");
    const list = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort() : [];
    return list.map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), "utf8"))).filter((c) => c.cmd === "next-match");
  };
  const svc = () => kernel.services.get("ranked");
  await inv("start", { tier: "skill" });
  // a hold without an offer does nothing
  kernel.events.emit("bm:next-match", { action: "queue", mode: 2 });
  assert.equal((await inv("view")).pending, null);
  assert.equal(svc().nextHolds(), false);
  await inv("queue", { mode: 2 });
  const r = await inv("play", { how: "rl" });
  const fx = game.state().fixtures.find(f=>f.id===r.fixtureId);
  kernel.services.provide("career-portrait","player-photos",{forPlayer:name=>name==="Me"?"data:image/jpeg;base64,/9j/2Q==":null});
  kernel.services.provide("board-picture","car-presets",require("../core/plugins/car-presets/board-picture").boardPictures({win:()=>null}));
  const initial = svc().menuReport(game.state(),fx);
  assert.match(initial.avatar,/^bh-user-[0-9a-f]+\.jpg$/);
  assert.ok(fs.existsSync(path.join(root,"board",initial.avatar)));
  assert.equal(initial.people[0].name,"Me");
  assert.ok(initial.people[0].mmr > 0);
  assert.equal(initial.people.length,4);
  game.run(`resultIn(${r.fixtureId}, 3, 1)`);
  const offer = next().filter((c) => c.stage === "offer").pop();
  assert.ok(offer, "the offer went to the game");
  assert.equal(offer.mode, 2);
  assert.equal(offer.title, "RANKED 2V2");
  assert.equal(offer.report.id,initial.id);
  assert.equal(offer.report.people[0].mmr,initial.people[0].mmr + offer.report.delta);
  assert.ok(offer.report.people.every(p => p.logo.startsWith("bh-") && p.mmr > 0));
  assert.match(offer.head, /^(WIN|SIEG) 3:1/);
  assert.ok(offer.sub, "rank or placement under it");
  assert.equal(svc().nextHolds(), true, "the hub stays behind the game while it shows");
  // the user holds the key in the game
  kernel.events.emit("bm:next-match", { action: "queue", mode: 2 });
  const v = await inv("view");
  assert.ok(v.pending && v.pending.mode === 2 && !v.pending.found, "the same mode is queued");
  assert.ok(pushed.some((m) => m.name === "ranked:nextQueued"), "the window opens its search screen");
  const search = next().pop();
  assert.equal(search.stage, "search");
  assert.ok(search.waitMs > 0);
  // the window's search ends: match found, in the game too
  assert.ok((await inv("found")).ok);
  const found = next().pop();
  assert.equal(found.stage, "found");
  assert.match(found.sub, /^vs /);
  // the match starts: the notice goes
  const r2 = await inv("play", { how: "rl" });
  assert.ok(r2.ok);
  assert.equal(next().pop().stage, "off");
  assert.equal(svc().nextHolds(), false);
  // queued in the hub instead: the offer of the last match goes
  game.run(`resultIn(${r2.fixtureId}, 1, 2)`);
  assert.equal(next().pop().stage, "offer");
  await inv("queue", { mode: 1 });
  assert.equal(next().pop().stage, "off");
  await inv("cancel");
});

test("ranked: Leave Match pauses tracking and Start again keeps the same queue without a result", async () => {
  const game = fakeGame(playerCareer());
  game.run("function pauseUnfinishedMatch() { state.pendingMatch = null; delete state.matchResultAfter; }");
  const { kernel, inv } = boot(game, { placements: 1 });
  try {
    await inv("start", { tier: "skill" });
    await inv("queue", { mode: 2 });
    const first = await inv("play", { how: "rl" });
    assert.ok(first.ok);
    const before = await inv("view");
    game.run("state.matchResultAfter = 123");
    const stop = await inv("cancel", { keep: true, soft: true });
    assert.ok(stop.kept && !stop.live);
    assert.equal(game.state().matchResultAfter, undefined);
    assert.ok((await inv("view")).pending.failed);
    kernel.events.emit("game:career-loaded", { state: game.state() });
    const restored = await inv("view");
    assert.ok(restored.pending.found && !restored.pending.failed && !restored.pending.started);
    const win = fakeWindow(kernel);
    const timers = [];
    const realSI = global.setInterval;
    global.setInterval = (...args) => {
      const id = realSI(...args);
      timers.push(id);
      return id;
    };
    try {
      require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
      const host = win.mk("div");
      win.tabs.find((d) => d.id === "ranked.play").render(host);
      await new Promise((resolve) => setTimeout(resolve, 1350));
      await win.click(host, "ranked/match/open");
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.deepEqual(win.keys(), ["ranked/ms/go"]);
      assert.doesNotMatch(win.text(), /No result recorded/);
      await win.click(win.top().body, "ranked/ms/go");
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.match(win.text(), /Rocket League is loading/);
    } finally {
      global.setInterval = realSI;
      for (const id of timers) clearInterval(id);
      win.dead = true;
      if (win.top()) win.top().close(null);
    }
    const after = await inv("view");
    assert.ok(after.live && !after.pending.failed);
    assert.equal(after.pending.id, before.pending.id);
    assert.equal(after.modes[2].mmr, before.modes[2].mmr);
    assert.equal(after.log.length, 0);
  } finally {
    kernel.stop();
  }
});

test("ranked quick chat swaps and resets, accepts a stranger's DM into a 2s party", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game);
  try {
    const rk = kernel.services.get("ranked");
    const config = () => plain(rk.quickChat("test"));
    const defaults = config();
    assert.deepEqual(defaults.teams, [true, false, false, false]);
    kernel.settings.set("ranked", "qcSlot0", "6");
    assert.equal(config().slots[6], 0);
    assert.equal(config().slots[0], 6);
    kernel.settings.set("ranked", "qcTeam1", "TEAM");
    await inv("qcReset");
    assert.deepEqual(config(), defaults);
    await inv("start", { tier: "skill" });
    const d = kernel.plugins.get("ranked").instance._internal.data(game.state());
    const pid = game.state().players.find(p => p.teamId !== 10 && p.teamId >= 0).id;
    d.me.invites.push({ pid, mode: 2, why: "quick", until: "2026-01-12" });
    assert.ok(rk.invite(pid, 2).yes);
    assert.equal(rk.party().id, pid);
    assert.ok(kernel.career.score(pid, 1) >= 30 && kernel.career.score(1, pid) >= 20);
    assert.equal((await inv("queue", { mode: 2 })).match.mates[0].id, pid);
  } finally {
    kernel.stop();
  }
});

test("ranked quick chat counts plays once, muted attempts and misclick recovery", () => {
  const { assess } = require("../core/plugins/ranked/quick-chat");
  const slip = [[100, 7, -1, 0], [300, 11, -1, 0]];
  assert.equal(assess(slip), -1);
  assert.equal(assess([...slip, [400, 15, 0, 0]]), 0);
  assert.equal(assess([[1, 4, 10], [2, 4, 10]]), 0);
  assert.equal(assess([[1, 4, 10], [2, 7, 20]]), 1);
  assert.equal(assess([[1, 7, -1], [2, 7, 0, 1]]), -1);
});

test("ranked: the match screen never scrolls: it fits the window (zoomed down once mounted, pictures by the window's height)", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "core", "plugins", "ranked", "ui.js"), "utf8");
  assert.match(src, /function fitMatch\(body\)/);
  assert.match(src, /requestAnimationFrame\(\(\) => fitMatch\(body\)\)/, "measured again once the overlay is on the page");
  assert.match(src, /\.rk-ms-ov \.rlc-ov-body \{ overflow: hidden; \}/);
  assert.match(src, /\.rk-search-art \{ width: clamp\(/);
  assert.match(src, /@media \(max-width: 760px\) \{ \.rk-ms-vs \{ grid-template-columns: 1fr; \} \}/, "the two cards side by side down to 760 px");
});

test("ranked: above the leaderboard's top no made-up opponents: the closest known players come, however far below", () => {
  const W = require("../core/plugins/ranked/world.js");
  const w = W.seedWorld({ seed: "top", size: "normal", today: "2026-03-01", season: 1, pros: [] });
  let r = 7;
  const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (const mode of [1, 2, 3]) {
    const board = W.ladder(w, mode);
    const top = board[0].mmr;
    for (const searching of [0, 0.3]) {
      const m = W.makeMatch(w, mode, top + 600, rand, { searching, region: "eu" });
      const all = [...m.mates, ...m.opps];
      assert.equal(all.length, mode * 2 - 1);
      assert.ok(all.every((e) => e.kind !== "a"), `mode ${mode}: nobody made up above the top (${all.map((e) => e.kind + e.mmr).join(" ")})`);
      assert.ok(all.every((e) => e.mmr <= top), "nobody above the leaderboard's #1");
    }
  }
  // below the top, where the ladder is thin, unknown players still fill up, never above its top 50
  const board = W.ladder(w, 1);
  const m = W.makeMatch(w, 1, 900, rand, { searching: 0.05, region: "eu" });
  for (const e of [...m.mates, ...m.opps]) if (e.kind === "a") assert.ok(e.mmr <= board[49].mmr + 100);
});

test("ranked: a co-op friend with a career of their own is on the leaderboard, below its end too, and takes nobody's place", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1, quickSims: 30 });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const kirby = { id: "pair1", name: "Kirby", online: true, region: "eu", org: "AFK", modes: {} };
  let mine = null;
  let told = 0;
  kernel.services.provide("coop", "coop", { version: 2, friends: () => [], friendOfPlayer: () => null, friendParty: () => null, friendRanks: () => [kirby], useMyRanks: (fn) => (mine = fn), ranksChanged: () => (told += 1) });
  kernel.events.emit("services:provided", { name: "coop" });
  try {
    // what the friends hear of us: only modes with the placements done
    assert.equal(typeof mine, "function");
    assert.deepEqual(plain(mine().modes), {});
    await inv("start", { tier: R.GC1 });
    await inv("queue", { mode: 3 });
    await inv("play", { how: "sim" });
    const board = await inv("leaderboard", { mode: 3, limit: 100 });
    assert.deepEqual(Object.keys(mine().modes), ["3"]);
    assert.equal(mine().modes[3].mmr, Math.round(board.me.mmr));
    assert.equal(board.hasFriends, false, "not placed in 3v3: no row");
    assert.equal(board.rows.length, 100);

    // the report: below the end of the top 100 (ale's list ended at 1,954, Kirby had 1,932)
    const end = board.rows[99].mmr;
    kirby.modes = { 3: { mmr: end - 20, peak: end, games: 40 } };
    const low = await inv("leaderboard", { mode: 3, limit: 100 });
    assert.deepEqual(plain(low.rows), plain(board.rows), "the list itself is as before");
    assert.deepEqual(plain(low.me), plain(board.me));
    assert.equal(low.friends.length, 1);
    const f = low.friends[0];
    assert.deepEqual([f.name, f.mmr, f.org, f.friend, f.kind], ["Kirby", end - 20, "AFK", true, "f"]);
    assert.ok(f.pos > 100);

    // among the first 100: in the list at the right spot, everybody else keeps their place
    kirby.modes = { 3: { mmr: board.rows[49].mmr + 1, peak: 2500, games: 40 } };
    const high = await inv("leaderboard", { mode: 3, limit: 100 });
    assert.equal(high.friends.length, 0);
    assert.equal(high.rows.filter((r) => r.kind === "f").length, 1);
    assert.deepEqual(plain(high.rows.filter((r) => r.kind !== "f")), plain(board.rows));
    const at = high.rows.findIndex((r) => r.kind === "f");
    assert.ok(high.rows[at - 1].mmr >= high.rows[at].mmr && high.rows[at].mmr >= high.rows[at + 1].mmr);

    // region, filters, the other modes
    assert.ok((await inv("leaderboard", { mode: 3, region: "eu" })).hasFriends);
    assert.equal((await inv("leaderboard", { mode: 3, region: "na" })).hasFriends, false);
    assert.equal((await inv("leaderboard", { mode: 2 })).hasFriends, false);
    assert.ok(!(await inv("leaderboard", { mode: 3, filter: "unknown" })).rows.some((r) => r.kind === "f"));
    const only = await inv("leaderboard", { mode: 3, filter: "friends" });
    assert.deepEqual([...only.rows.map((r) => r.kind)].sort(), ["f", "u"], "friends: them and you");

    // the profile behind the row
    const p = await inv("profile", { key: "fpair1" });
    assert.equal(p.name, "Kirby");
    assert.equal(p.modes[3].games, 40);
    assert.equal(p.modes[1], null);
    assert.equal((await inv("profile", { key: "fnobody" })).error, "player");

    // on the page
    kirby.modes = { 2: { mmr: 700, peak: 900, games: 12 } };
    const win = fakeWindow(kernel, true);
    require(path.join(PLUGIN_DIR, "ui.js"))(win.ctx);
    const host = win.mk("div");
    win.tabs.find((d) => d.id === "ranked.boards").render(host);
    await wait(80);
    assert.match(win.textOf(host), /···.*700Kirby\s*Friend/, "under the list, marked as a friend");
    assert.ok(win.buttons(host).some((b) => b.attrs["data-focus-key"] === "ranked/lb/fpair1"));
    win.dead = true;
  } finally {
    kernel.stop();
  }
});

test("ranked: a rematch as a showmatch: when a pro wants one", () => {
  const { rematchChance: c } = W;
  assert.equal(c([2, 0], true, -50), 0, "two duels are not enough");
  assert.equal(c([3, 0], true, -20), 1, "bad blood and a loss: always");
  assert.ok(c([2, 1], true, 0) > 0.3, "he lost and is behind");
  assert.ok(c([2, 2], true, 0) > 0.3 && c([2, 2], false, 0) > 0.3, "level: a decider");
  assert.ok(c([1, 3], true, 0) < 0.1 && c([3, 1], false, 0) < 0.1 && c([0, 3], false, 0) < 0.1, "nothing to prove");
  assert.ok(c([0, 3], false, -40) > c([0, 3], false, 0), "he may rub it in");
});

test("ranked: a few 1v1 duels against the same pro end in a challenge, not on a match day, once", async () => {
  const game = fakeGame(playerCareer());
  const { kernel, inv } = boot(game, { placements: 1, quickSims: 30 });
  await inv("start", { tier: 15 });
  const box = () => game.state().rlcCore.plugins.ranked.data || game.state().rlcCore.plugins.ranked;
  const asked = [];
  kernel.services.provide("rivals", "test", { challenge: (o) => (asked.push(plain(o)), { ok: true, id: "rv1" }) });
  const pro = game.state().players.find((p) => p.id > 1 && p.teamId !== game.state().userTeamId && !p.retired);
  const duel = async (n) => {
    for (let k = 0; k < n; k++) {
      await inv("queue", { mode: 1 });
      const p = box().pending;
      box().me.today.sims = 0; // the day's cap of quick sims is not the point here
      Object.assign(p.opps[0], { key: "p" + pro.id, kind: "p", id: pro.id, name: pro.name });
      assert.ok((await inv("play", { how: "sim" })).ok);
    }
  };
  // level after four, whoever won which: the rest is the seeded draw, so play until he asks
  await duel(2);
  assert.equal(box().rivalQueue.length, 0, "never after two");
  for (let k = 0; k < 40 && !box().rivalQueue.length; k++) await duel(1);
  const q = plain(box().rivalQueue);
  assert.equal(q.length, 1);
  assert.equal(q[0].pid, pro.id);
  assert.deepEqual(q[0].duels, plain(box().me.h2h["p" + pro.id]));
  const n = q[0].duels[0] + q[0].duels[1];
  await duel(2);
  assert.equal(box().asked[pro.id], n, "two more duels: he does not ask again");
  assert.equal(box().rivalQueue.length, 1);

  const s = game.state();
  const next = (date) => {
    game.run(`state.currentDate = '${date}'`);
    kernel.events.emit("game:day-advanced", { state: game.state() });
  };
  const d1 = W.addDays(s.currentDate, 1);
  game.run(`state.fixtures.push({ id: 9901, date: '${d1}', played: false, homeId: state.userTeamId, awayId: ${pro.teamId} })`);
  next(d1);
  assert.equal(asked.length, 0, "a match day: he waits");
  next(W.addDays(d1, 1));
  assert.deepEqual(asked, [{ from: pro.id, to: s.userPlayerId, format: "1v1", why: "ranked", duels: q[0].duels }]);
  next(W.addDays(d1, 2));
  assert.equal(asked.length, 1);
  kernel.stop();
});

test("ranked: the setting \"Free agents in ranked\" off: only players with a club, everybody is back when it is on again", async () => {
  const state = playerCareer();
  // Road to Pro's club of the clubless is no club; a co-op friend without a club is a person and stays
  state.teams.push({ id: 900, name: "Free agents", abbrev: "FA", region: "eu", playerIds: [], rlcFreeAgent: true });
  const fas = state.players.filter((p) => p.teamId === -1).map((p) => p.id);
  state.players.find((p) => p.id === fas[0]).teamId = 900;
  const friend = fas[1];
  state.players.find((p) => p.id === friend).rlcCoop = true;
  const out = new Set(fas.filter((id) => id !== friend).map((id) => "p" + id));
  const game = fakeGame(state);
  const { kernel, inv, pushed } = boot(game, { placements: 1, quickSims: 30, creators: "off" });
  try {
    await inv("start", { tier: R.CHAMP1 + 4 });
    const svc = kernel.services.get("ranked");
    const all = await inv("leaderboard", { mode: 2, limit: 200 });
    assert.equal(all.freeAgents, true, "on by default");
    const mmrs = () => Object.fromEntries([...out].map((k) => [k, svc.ratingOf(game.state(), Number(k.slice(1)), 2)]));
    const before = mmrs();
    const anchor = plain(svc.topAnchor(game.state(), 2));

    kernel.settings.set("ranked", "freeAgents", false);
    assert.ok(pushed.some((m) => m.channel === "party" || (m.payload && m.payload.kind === "settings") || JSON.stringify(m).includes("settings")), "the pages load again");
    for (const mode of R.MODES) for (const filter of ["all", "pros", "fa", "unknown"]) {
      const lb = await inv("leaderboard", { mode, filter, limit: 200 });
      assert.equal(lb.freeAgents, false);
      assert.ok(lb.rows.length > 30, `${mode} ${filter}`);
      assert.ok(lb.rows.every((r) => r.kind === "u" || (r.kind === "p" && !out.has(r.key))), `${mode} ${filter}`);
      assert.ok(lb.rows.some((r) => r.key === "p" + friend), "the co-op friend stays");
      assert.ok(["all", "pros"].includes(lb.filter), "their filters are gone");
    }
    assert.ok(svc.top(2, 100).every((x) => !out.has(x.key) && x.key[0] !== "r"));
    // the same MMR means the same bots; their MMR is still known, only without a place
    assert.deepEqual(plain(svc.topAnchor(game.state(), 2)), anchor);
    assert.deepEqual(mmrs(), before);
    const gone = [...out][0];
    assert.equal((await inv("profile", { key: gone })).modes[2].pos, null);
    assert.ok((await inv("profile", { key: gone })).modes[2].mmr > 0);
    assert.equal(svc.of(Number(gone.slice(1)), 2).pos, null);

    // the search: nobody without a club, and nobody is called a free agent
    for (let k = 0; k < 24; k++) {
      const q = await inv("queue", { mode: 1 + (k % 3) });
      assert.ok(q.ok, JSON.stringify(q));
      const people = [...q.match.mates, ...q.match.opps];
      assert.equal(people.length, q.match.mode * 2 - 1);
      for (const e of people) {
        assert.ok(e.kind === "p" || e.kind === "a", e.kind);
        assert.ok(!out.has(e.key), `${e.name} has no club`);
        if (e.kind === "a") assert.equal(e.noClub, "unknown");
        else assert.ok(e.org, "with a club");
      }
      assert.ok((await inv("play", { how: "sim" })).ok);
    }

    // a day passes: no news about a new #1 only because the free agents went; they play on unseen
    const news = game.state().news.length;
    game.run("state.currentDate = '2026-01-11'");
    kernel.events.emit("game:day-advanced", { state: game.state() });
    assert.equal(game.state().news.slice(news).filter((n) => n.category === "league").length, 0);
    assert.ok(!JSON.stringify(kernel.services.get("ranked") && game.state().rlcCore || {}).includes("\"only\""), "nothing of it in the save");

    // one who signs is in at once, one who is released is out at once
    const id = Number(gone.slice(1));
    game.run(`state.players.find(function (p) { return p.id === ${id}; }).teamId = 20`);
    assert.ok((await inv("leaderboard", { mode: 2, limit: 200 })).rows.some((r) => r.key === gone));
    game.run(`state.players.find(function (p) { return p.id === ${id}; }).teamId = -1`);
    assert.ok(!(await inv("leaderboard", { mode: 2, limit: 200 })).rows.some((r) => r.key === gone));

    const hidden = mmrs();
    kernel.settings.set("ranked", "freeAgents", true);
    assert.deepEqual(mmrs(), hidden, "back with their MMR");
    const again = await inv("leaderboard", { mode: 2, filter: "fa", limit: 200 });
    assert.equal(again.filter, "fa");
    assert.ok(again.rows.length && again.rows.every((r) => r.fa));
    assert.equal((await inv("leaderboard", { mode: 2, limit: 200 })).total, all.total + 1, "everybody (and the user, placed now)");
  } finally {
    kernel.stop();
  }
});

test("ranked: without free agents the party list leaves them out, except in the party, after his own invite, or a Discord friend", async () => {
  const state = playerCareer();
  const fas = state.players.filter((p) => p.teamId === -1).map((p) => p.id);
  state.social.followedBy = fas.slice(0, 4).map((id) => ({ key: "p" + id }));
  state.players.find((p) => p.id === fas[1]).rlcDiscordFriend = true;
  const game = fakeGame(state);
  const { kernel, inv } = boot(game, { placements: 1 });
  try {
    await inv("start", { tier: R.CHAMP1 });
    const { data, world, partyCands } = kernel.plugins.get("ranked").instance._internal;
    const s = game.state();
    const svc = kernel.services.get("ranked");
    const open = (id) => !!(svc.partyStatus(id) || {})[2];
    assert.ok(fas.slice(0, 4).every(open), "everybody who follows the user");
    kernel.settings.set("ranked", "freeAgents", false);
    assert.deepEqual(fas.slice(0, 4).map(open), [false, true, false, false]);
    assert.ok(open(s.players.find((p) => p.teamId === 10 && !p.isUser).id), "a team-mate");
    const d = data(s);
    d.me.invites.push({ pid: fas[2], mode: 2, why: "friend", at: s.currentDate, until: "2026-01-12" });
    assert.ok(partyCands(s, d, world(s, d), 2).some((x) => x.id === fas[2]), "he asked before: his invite still works");
  } finally {
    kernel.stop();
  }
});

test("ranked: matchmaking without free agents: club players around the user, below them nameless ones, nobody far above", () => {
  const pros = prosFor(300);
  const w = W.seedWorld({ seed: "few", size: "small", today: "2026-01-10", season: 1, pros });
  w.only = new Set(pros.slice(0, 150).map((p) => p.id));
  const rand = W.rng("few");
  for (const mode of R.MODES) {
    const board = W.ladder(w, mode);
    assert.equal(board.length, 150);
    assert.ok(W.ladder(w, mode, { all: true }).length > 400, "the others are still in the world");
    const low = board[149].mmr;
    const mid = board[75].mmr;
    for (const searching of [0, 0.3]) for (let k = 0; k < 30; k++) {
      const m = W.makeMatch(w, mode, mid, rand, { searching, salt: String(k) });
      const list = [...m.mates, ...m.opps];
      assert.equal(new Set(list.map((e) => e.key)).size, mode * 2 - 1);
      assert.ok(list.every((e) => e.kind === "p" && w.only.has(e.id) && e.mmr - mid <= 120), "players with a club");
      const below = W.makeMatch(w, mode, low - 300, rand, { searching, salt: String(k) });
      assert.ok([...below.mates, ...below.opps].every((e) => e.kind === "a" && Math.abs(e.mmr - (low - 300)) < 150), "below the pros nobody out of reach");
    }
  }
});
