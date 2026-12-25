"use strict";

/** Road to Pro: what the player earns stays (training, won series), and a won series raises his rating. */

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const Growth = require("../core/plugins/road-to-pro/growth");

const user = (lab) => lab.state().players.find((p) => p.id === lab.state().userPlayerId);
/** the game's own grantXp, with a point worth 1000 XP at every rating; everything granted is kept in state.xpLog */
const withXp = (lab) =>
  lab.game.run(`function grantXp(s, xp) {
    var p = s.players.find(function (x) { return x.id === s.userPlayerId; }), was = p.rating;
    (s.xpLog = s.xpLog || []).push(xp);
    p.strengthProgress = (p.strengthProgress || 0) + xp / 1000;
    while (p.strengthProgress >= 1) { p.rating++; p.strengthProgress -= 1; }
    return p.rating - was;
  }`);
const begin = async (opts) => {
  const lab = await Lab.start(opts);
  withXp(lab);
  Lab.team(lab);
  lab.advance(2);
  return lab;
};
/** simulated 6Mans over the next days: [{ won, xp }] */
async function sixMans(lab, days) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const q = await lab.act("sixmans", { type: "queue" });
    if (q.ok) {
      const before = (lab.state().xpLog || []).length;
      const res = await lab.act("sixmans", { type: "play" });
      assert.equal(res.ok, true, JSON.stringify(res));
      out.push({ won: Boolean(res.result.won), xp: Array.from((lab.state().xpLog || []).slice(before)) });
    }
    lab.advance();
  }
  return out;
}

test("Road growth • a series counts by its worth, a week brings two full ones at most", () => {
  assert.equal(Growth.weekOf("2027-01-06"), "2027-01-04", "Wednesday belongs to Monday's week");
  assert.equal(Growth.weekOf("2027-01-10"), "2027-01-04", "and Sunday too");
  assert.ok(Growth.weightOf("cup", "G") < Growth.weightOf("cup", "D") && Growth.weightOf("cup", "D") < Growth.weightOf("cup", "S"));
  assert.equal(Growth.weightOf("six", null), Growth.SIX);
  assert.equal(Growth.weightOf("cup", "?"), Growth.WEIGHT.G, "an unknown tier counts as the smallest");
  // the game's sum: 0.35 for the win, 0.12 for each goal and assist of a game
  assert.equal(Growth.xpFor(1, 0), 350);
  assert.equal(Growth.xpFor(1, 3), 710);
  assert.equal(Growth.xpFor(1, 50), Growth.xpFor(1, 8), "ten goals against a weak side are not worth more and more");
  assert.equal(Growth.perGame([{ goals: 2, assists: 1 }, null, { goals: 1, assists: 0 }]), 2);
  assert.equal(Growth.perGame([]), 0);
  const r = {};
  assert.equal(Growth.take(r, "2027-01-04", 1), 1);
  assert.equal(Growth.take(r, "2027-01-05", 0.8), 0.8);
  assert.ok(Math.abs(Growth.take(r, "2027-01-06", 0.8) - 0.2) < 1e-9, "what is left of the week");
  assert.equal(Growth.take(r, "2027-01-10", 1), 0);
  assert.equal(Growth.take(r, "2027-01-11", 1), 1, "a new week");
});

test("Road growth • a point from training stays without a club, once he is officially rated", async () => {
  const lab = await begin(), r = lab.scene();
  r.wikiUnlocked = true;
  r.officialOvr = 60;
  user(lab).rating = 60;
  lab.advance();
  assert.equal(user(lab).rating, 60, "the official rating is the player's");
  user(lab).rating = 61; // the game's grantXp after a drill
  lab.advance(3);
  assert.equal(user(lab).rating, 61);
  assert.equal(r.officialOvr, 61);
  lab.advance();
  assert.equal(user(lab).roadBadge.ovr, 61);
  lab.stop();
});

test("Road growth • a scout's estimate does not take earned points away", async () => {
  const lab = await begin();
  user(lab).rating = 75;
  const club = lab.state().teams.find((t) => t.name === "Northgate");
  lab.data().offer = { id: 900, clubId: club.id, club: club.name, role: "starter", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr: 72 };
  assert.equal((await lab.act("sign")).ok, true);
  assert.equal(user(lab).rating, 75);
  lab.stop();
});

test("Road growth • a won 6Mans series raises the rating, a lost one costs nothing; the setting turns it off", async () => {
  const lab = await begin();
  const played = await sixMans(lab, 30);
  assert.ok(played.some((x) => x.won) && played.some((x) => !x.won), "both happened");
  assert.ok(played.filter((x) => !x.won).every((x) => !x.xp.length), "a loss: nothing");
  assert.deepEqual(played.find((x) => x.won).xp, [Growth.xpFor(Growth.SIX, 0)], "a simulated win: without goals, as in the game");
  const total = lab.state().xpLog.length;
  await lab.kernel.settings.set("road-to-pro", "winGrowth", false, lab.state());
  await sixMans(lab, 20);
  assert.equal(lab.state().xpLog.length, total);
  lab.stop();
});

test("Road growth • a series played in Rocket League counts the player's goals and assists, a friend's road too", async () => {
  const lab = await begin({ live: true });
  await lab.act("sixmans", { type: "queue" });
  const six = await lab.act("sixmans", { type: "play", how: "rl" });
  assert.equal(six.ok, true, JSON.stringify(six));
  // three games won, 2 goals and an assist in each
  lab.game.run(`applyUserResult(state, state.fixtures.find(function (f) { return f.id === ${six.fixtureId}; }), { homeWins: 3, awayWins: 0,
    games: [1, 2, 3].map(function () { return { homeGoals: 3, awayGoals: 1, you: { goals: 2, assists: 1 } }; }) })`);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(Array.from(lab.state().xpLog || []), [Growth.xpFor(Growth.SIX, 3)]);
  // a cup series on a friend's road, 2:0 with 4 goals and 2 assists in all; the same recap twice counts once
  const recap = { id: "c/0", road: "x", kind: "cup", tier: "D", title: "Cup", live: true, won: true, score: [2, 0], lines: [{ you: true, name: "nova", team: 0, goals: 4, assists: 2 }] };
  lab.road.creditGuest(recap, "friend");
  lab.road.creditGuest(recap, "friend");
  assert.deepEqual(Array.from(lab.state().xpLog).slice(1), [Growth.xpFor(Growth.WEIGHT.D, 3)]);
  lab.stop();
});
