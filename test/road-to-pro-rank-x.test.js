"use strict";

/** Rank X in 6Mans (Jalon): between A and S, as on RL6Mans; and the MMR of a 6Mans match for the Tab scoreboard. */

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const SixMans = require("../core/plugins/road-to-pro/sixmans");
const Emblems = require("../core/plugins/road-to-pro/emblems");

test("6Mans • Rank X stands between A and S, without a gap in the MMR", () => {
  assert.deepEqual(SixMans.SIX_RANKS.map((x) => x.id), ["E", "D", "C", "B", "A", "X", "S"]);
  SixMans.SIX_RANKS.slice(1).forEach((x, i) => assert.equal(x.minMmr, SixMans.SIX_RANKS[i].maxMmr + 1));
  assert.deepEqual([2099, 2100, 2249, 2250].map((m) => SixMans.rankForMmr(m).id), ["A", "X", "X", "S"]);
  const pro = (mmr) => SixMans.sixRankForMember({ name: "p", pro: true, mmr });
  assert.deepEqual([1700, 2000, 2150, 2400].map(pro), ["A", "A", "X", "S"], "a pro never stands under A");
  const crest = Emblems.crestSvg("X", 120);
  assert.match(crest, />X<\/text>/);
  assert.notEqual(crest, Emblems.crestSvg("C", 120), "a crest of its own");
});

test("6Mans • up from A to X to S, and down again; pros in the lobby count as an upset in X too", () => {
  const six = SixMans.createSixMansState(2000, "2026-10-03");
  const pool = Array.from({ length: 40 }, (_, i) => ({ name: "n" + i, playerId: i + 1, mmr: 1960 + i * 10, pro: true }));
  const play = (won) => {
    six.playedToday = 0;
    const lobby = SixMans.queueLobby(six, pool, { id: 99, name: "me", mmr: 2050 }, "k" + six.history.length);
    assert.ok([...lobby.blue, ...lobby.orange].every((p) => p.sixRank === six.rank), "only people of the rank");
    return SixMans.resolveLobby(six, { won, date: "2026-10-03" });
  };
  assert.equal(six.rank, "A");
  six.points = 1130;
  assert.equal(play(true).promoted, "X");
  const rec = play(true);
  assert.equal(rec.rank, "X");
  assert.equal(rec.upset, true);
  six.points = 1130;
  assert.equal(play(true).promoted, "S");
  six.points = 860;
  assert.equal(play(false).demoted, "X");
  assert.equal(six.peakRank, "S");
});

test("6Mans • a save from before: who plays at Rank X moves there once, the user keeps the rank", () => {
  const six = SixMans.createSixMansState(2300, "2026-10-03");
  delete six.withX;
  six.rank = "S";
  six.ranks = { "p:1": "S", "p:2": "S", "p:3": "A", "p:4": "B" };
  six.table = { S: { "p:1": { id: "p:1", wins: 1, losses: 0, points: 1026 }, "p:2": { id: "p:2" } } };
  const pool = [{ name: "a", playerId: 1, mmr: 2150 }, { name: "b", playerId: 2, mmr: 2400 }, { name: "c", playerId: 3, mmr: 2200 }, { name: "d", playerId: 4, mmr: 2200 }];
  assert.equal(SixMans.addRankX(six, pool), 2);
  assert.deepEqual(six.ranks, { "p:1": "X", "p:2": "S", "p:3": "X", "p:4": "B" });
  assert.deepEqual(Object.keys(six.table.S), ["p:2"], "their row in the old table went");
  assert.equal(six.rank, "S");
  six.ranks["p:1"] = "S"; // earned since
  assert.equal(SixMans.addRankX(six, pool), 0, "only once");
  assert.equal(six.ranks["p:1"], "S");
});

test("6Mans • everybody's MMR goes to Rocket League's scoreboard, with the club's tag", async () => {
  const lab = await Lab.start({ live: true });
  Lab.team(lab);
  lab.advance(2);
  await lab.act("sixmans", { type: "queue" });
  const lobby = lab.scene().six.lobby;
  lobby.orange[0].clubTag = "VIT";
  const six = await lab.act("sixmans", { type: "play", how: "rl" });
  const fx = lab.state().fixtures.find((f) => f.id === six.fixtureId);
  const list = lab.road.boardPeople(lab.state(), fx);
  assert.equal(list.length, 6);
  const me = lab.state().players.find((p) => p.id === lab.state().userPlayerId);
  assert.equal(list[0].name, me.name);
  assert.ok(list.every((x) => x.mmr > 0 && x.i >= 0));
  assert.equal(list.find((x) => x.name === lobby.orange[0].name).show, "[VIT] " + lobby.orange[0].name);
  assert.deepEqual(lab.road.boardPeople(lab.state(), { id: 1 }), [], "a club's match has none");
  lab.stop();
});
