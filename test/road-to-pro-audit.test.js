"use strict";

/** Road to Pro 2.0, the audit of the pull request: one test per defect that was found and fixed. */

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");

/** registers for the first open cup that fits, moves to its day and returns its id */
async function enterCup(lab, fits) {
  for (let i = 0; i < 40; i++) {
    const e = (await lab.view()).scene.events.find((x) => fits(x) && x.state?.code === "open" && !x.eligibility);
    if (e && (await lab.act("cup", { type: "register", eventId: e.id })).ok) {
      while (lab.state().currentDate < e.start) lab.advance(1);
      return e.id;
    }
    lab.advance(1);
  }
  throw new Error("no cup found");
}
const mine = async (lab, id) => (await lab.view()).scene.board.mine.find((x) => x.id === id);
async function simRound(lab, id) {
  const m = await mine(lab, id);
  return lab.act("cup", { type: "play", round: m.round, stageIdx: m.stageIdx, eventId: id, how: "sim" });
}
async function playOut(lab, id) {
  for (let i = 0; i < 20; i++) {
    const res = await simRound(lab, id);
    assert.equal(res.ok, true, JSON.stringify(res));
    if (res.finished) return res;
  }
  throw new Error("the cup never ended");
}
const results = (r, id) => r.feed.find((m) => /:announcements$/.test(m.channel) && m.eventId === id && /Final Results|run over for/.test(m.text))?.text || "";

test("a won cup ends with its results post and congratulations, it does not throw", async () => {
  const lab = await Lab.start();
  const r = lab.scene();
  const id = await enterCup(lab, (e) => e.tier === "G" && e.mode === 1);
  r.mmr1 = 9000;
  const res = await playOut(lab, id);
  assert.equal(res.won, true);
  assert.equal(r.entries[id], undefined, "the entry is closed");
  assert.equal(r.archive[0].eventId, id);
  assert.match(results(r, id), new RegExp("1st — @" + r.name));
  assert.ok(r.feed.some((m) => m.congrats), "somebody congratulates");
  lab.stop();
});

test("out in the first round: the results post names the draw's real winner, not the team that beat you", async () => {
  let other = 0;
  const lab = await Lab.start();
  const r = lab.scene(), played = new Set();
  for (let k = 0; k < 5; k++) {
    const id = await enterCup(lab, (e) => e.tier === "G" && e.mode === 1 && !played.has(e.id));
    played.add(id);
    r.entries[id].opponent = { ...r.entries[id].opponent, mmr: 9000 }; // only for your match, not in the draw
    await playOut(lab, id);
    const a = r.archive[0], text = results(r, id);
    assert.ok(text.includes("1st — " + a.result.champion), text);
    if (a.rounds.at(-1).opponent !== a.result.champion) other++;
  }
  lab.stop();
  assert.ok(other > 0, "at least one champion is not the user's last opponent");
});

test("the start MMR of the career setup reaches Ranked, although the new career is not open yet", () => {
  const Lab2 = require("./fixtures/road-lab");
  const game = Lab2.fakeGame(Lab2.makeState());
  const lab = Lab2.boot(game, {});
  const made = Lab2.makeState({ name: "fresh" }); // the game is still making this one: ctx.game.state() is another
  assert.equal(lab.road.armNew(made, { mmr1: 1170, mmr2: 1450, mmr3: 1435, pacing: "realistic" }).ok, true);
  const me = made.rlcCore.plugins.ranked.data?.me || made.rlcCore.plugins.ranked.me;
  assert.ok(me.start, "no second question for a start rank");
  assert.deepEqual([1, 2, 3].map((m) => (me.modes ? me.modes[m] : me[m]).mmr), [1170, 1450, 1435]);
  lab.stop();
});
