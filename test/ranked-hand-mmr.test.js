// @ts-check
"use strict";
// another player's MMR set by hand (the editor): it holds through the days that follow, and it is saved
const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../core/plugins/ranked/world");
const R = require("../core/plugins/ranked/rating");

const pros = () => Array.from({ length: 60 }, (_, i) => ({ id: i + 1, rating: 62 + (i % 30), name: "P" + (i + 1) }));
const fresh = () => W.seedWorld({ seed: "hand", size: "small", today: "2026-10-01", season: 1, pros: pros(), top: "compact", solo: {} });
const info = (list) => (pid) => {
  const p = list.find((x) => x.id === Number(pid));
  return p ? { rating: p.rating, form: 0, cond: { mind: 70, fatigue: 20, fitness: 85 } } : null;
};
function days(world, list, n, from = "2026-10-01") {
  for (let i = 1; i <= n; i++) W.simulateDay(world, { today: W.addDays(from, i), proInfo: info(list) });
}

test("ranked: a player's MMR set by hand is his MMR at once, in that mode only", () => {
  const w = fresh();
  const before = [1, 2, 3].map((m) => W.modeOf(w.pros[7], 0, m).mmr);
  const out = W.setProMmr(w, { id: 7, rating: 68 }, 2, 1240);
  assert.equal(out.mmr, 1240);
  assert.equal(out.peak, 1240, "the peak follows: it is a correction, not a climb");
  assert.equal(W.modeOf(w.pros[7], 0, 1).mmr, before[0]);
  assert.equal(W.modeOf(w.pros[7], 0, 3).mmr, before[2]);
  assert.equal(W.setProMmr(w, { id: 9999, rating: 60 }, 2, 1200), null, "nobody the world does not know");
  assert.equal(W.setProMmr(w, { id: 7, rating: 68 }, 4, 1200), null, "no such mode");
  assert.equal(W.setProMmr(w, { id: 7, rating: 68 }, 2, 99999).mmr, R.RULES.maxMmr, "inside the ladder");
});

test("ranked: the ladder does not pull him back to what his rating says", () => {
  const list = pros();
  const strong = list.find((p) => p.rating >= 90);
  // the same world twice: once left alone, once with a strong pro set far below his rating
  const plain = fresh();
  const hand = fresh();
  const natural = W.modeOf(plain.pros[strong.id], 0, 2).mmr;
  const low = natural - 500;
  W.setProMmr(hand, strong, 2, low);
  days(plain, list, 45);
  days(hand, list, 45);
  const kept = W.modeOf(hand.pros[strong.id], 0, 2).mmr;
  const free = W.modeOf(plain.pros[strong.id], 0, 2).mmr;
  assert.ok(Math.abs(kept - low) < 200, `stays near ${low}: ${kept}`);
  assert.ok(free - kept > 250, `left alone he is far above (${free} against ${kept})`);
  // without the kept gap the same MMR climbs back: this is what the gap is for
  const drift = fresh();
  W.setMode(drift.pros[strong.id], 0, 2, { mmr: low, u: 0.12, peak: low, prev: low, games: 0 });
  days(drift, list, 45);
  assert.ok(W.modeOf(drift.pros[strong.id], 0, 2).mmr - kept > 100, "an MMR alone would not hold");
});

test("ranked: the hand-set strength is saved with the world and gone with the player", () => {
  const w = fresh();
  assert.ok(!("hand" in W.pack(w)), "a world nobody touched is stored as before");
  W.setProMmr(w, { id: 3, rating: 64 }, 1, 900);
  const again = W.unpack(JSON.parse(JSON.stringify(W.pack(w))));
  assert.deepEqual(again.hand, w.hand);
  assert.equal(W.proModeOffset(again, 3, 1), w.hand[3][0]);
  assert.equal(W.proModeOffset(again, 3, 2), 0, "the other modes are his rating's");
  assert.equal(W.modeOf(again.pros[3], 0, 1).mmr, 900);
  W.syncPros(again, pros().filter((p) => p.id !== 3));
  assert.equal(again.hand[3], undefined);
});
