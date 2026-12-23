"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../core/plugins/career-settings/simgoals");

const pmf = (l, n = 30) => {
  const p = [Math.exp(-l)];
  for (let k = 1; k <= n; k++) p.push((p[k - 1] * l) / k);
  return p;
};
const atLeast = (l, k) => 1 - pmf(l).slice(0, k).reduce((a, b) => a + b, 0);

test("sim goals: even games like the RLCS (about 2.5 a team), who wins unchanged", () => {
  const even = { home: G.GAME_EVEN_TOTAL / 2, away: G.GAME_EVEN_TOTAL / 2, share: 0.5, gap: 0 };
  const r = G.scale(even, "real");
  assert.ok(Math.abs(r.home - 2.5) < 1e-9 && Math.abs(r.away - 2.5) < 1e-9);
  assert.equal(r.share, 0.5, "the share of goals stays: who wins is as likely as before");
  // the players' complaint, before and after
  const both3Before = atLeast(even.home, 3) ** 2;
  const both3After = atLeast(r.home, 3) ** 2;
  const shutoutBefore = 1 - (1 - Math.exp(-even.home)) ** 2;
  const shutoutAfter = 1 - (1 - Math.exp(-r.home)) ** 2;
  assert.ok(both3Before > 0.35 && both3After < 0.22, `both teams 3+: ${both3Before.toFixed(2)} -> ${both3After.toFixed(2)}`);
  assert.ok(shutoutBefore < 0.09 && shutoutAfter > 0.15, `a shutout: ${shutoutBefore.toFixed(2)} -> ${shutoutAfter.toFixed(2)}`);
  // a clear favourite still wins clearly: the same factor on both sides
  const lop = G.scale({ home: 5, away: 1, share: 5 / 6, gap: 2 }, "real");
  assert.ok(Math.abs(lop.home / lop.away - 5) < 1e-9);
});

test("sim goals: 'game' and anything odd leave the model alone", () => {
  const r = { home: 3, away: 3, share: 0.5 };
  assert.equal(G.scale(r, "game"), r);
  assert.equal(G.scale(null, "real"), null);
  const bad = { home: NaN, away: 1 };
  assert.equal(G.scale(bad, "real"), bad);
  assert.deepEqual(G.MODES, ["real", "game"]);
});

test("sim goals: the favourite wins as often as with the game's own goals, and at least what the ratings say", () => {
  const win = (r) => G.winChance(r.home, r.away, r.share);
  const before = { home: 3.9, away: 2.4, share: 0.62, gap: 0.3 };
  const scaled = G.scale(before, "real");
  assert.ok(win(scaled) < win(before) - 0.005, "fewer goals alone: more luck");
  const kept = G.fair(before, scaled, null);
  assert.ok(Math.abs(win(kept) - win(before)) < 0.005);
  assert.ok(Math.abs(kept.home + kept.away - (scaled.home + scaled.away)) < 1e-9, "the goals stay as few");
  // a 99 against an 85 who are nearly level on the game's bot scale
  const level = { home: 3.2, away: 3.1, share: 0.51, gap: 0.01 };
  const up = G.fair(level, G.scale(level, "real"), 14);
  assert.ok(win(up) > 0.88 && win(up) < 0.92, String(win(up)));
  const down = G.fair(level, G.scale(level, "real"), -14);
  assert.ok(win(down) > 0.08 && win(down) < 0.12, String(win(down)));
  // a favourite the game sees clearer than the ratings stays the game's
  const clear = { home: 5, away: 1.3, share: 0.8, gap: 1 };
  assert.ok(Math.abs(win(G.fair(clear, G.scale(clear, "real"), 2)) - win(clear)) < 0.005);
  // even stays even, the game's own mode stays untouched
  const even = { home: 3.152, away: 3.152, share: 0.5 };
  assert.ok(Math.abs(win(G.fair(even, G.scale(even, "real"), 0)) - 0.5) < 0.005);
  assert.equal(G.fair(even, G.scale(even, "game"), 14), even);
});
