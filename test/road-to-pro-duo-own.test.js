"use strict";
// Road to Pro together, the friend's side of it (PaLeRider's reports): what they play along counts in their own career, the
// host always knows that their game is ready, and the series are as long as the host chose. Two real hubs over a relay on
// 127.0.0.1 (test/fixtures/road-duo.js); Rocket League is a stand-in.

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Duo = require("./fixtures/road-duo");
const SixMans = require("../core/plugins/road-to-pro/sixmans");
const { until, cupDay, playAsked } = Duo;

describe("road together, the friend", { concurrency: true }, () => {
it("what the friend plays along counts in their own career too: 6Mans points, prize money, standing; short series as chosen", async () => {
  const duo = await Duo.start({ own: true });
  try {
    for (const k of ["cupLength", "sixLength"]) duo.host.settings.set("road-to-pro", k, "1", duo.state());
    const mine = duo.ownScene(), before = { points: mine.six.points, wins: mine.six.wins, cash: mine.cash || 0, standing: mine.standing.points, cups: mine.cupWins || 0 };
    const recap = async (id) => until(async () => { const x = (await duo.mate()).roadRecap; return x && x.id !== id ? x : null; }, "the friend's recap");
    // 6Mans, a single game
    const { lobby } = await duo.act("sixmans", { type: "queue" });
    assert.equal(lobby.bestOf, 1);
    assert.equal((await duo.act("sixmans", { type: "play", how: "rl", id: lobby.id })).ok, true);
    await duo.games([[3, 1]]);
    let x = await recap(null);
    assert.deepEqual([x.won, x.score, x.bestOf], [true, [1, 0], 1]);
    assert.equal(x.own.six.delta, 26);
    assert.equal(mine.six.points, before.points + 26);
    assert.equal(mine.six.wins, before.wins + 1);
    assert.equal(mine.six.history[0].score, "1-0");
    assert.equal(mine.six.playedToday, 0, "the day's limit is for lobbies of this career");
    assert.ok(mine.standing.points > before.standing);
    // the same recap again changes nothing
    assert.deepEqual(duo.friend.services.get("road-to-pro").creditGuest(x, "nova"), { why: "none" });
    assert.equal(mine.six.points, before.points + 26);
    // a cup won together: every round one game, the prize at the end
    const id = await cupDay(duo);
    assert.equal(duo.scene().entries[id].event.bestOf, 1);
    for (let n = 0; n < 9 && duo.scene().entries[id]; n++) {
      assert.equal((await playAsked(duo, id)).ok, true);
      assert.equal(duo.state().fixtures.at(-1).bestOf, 1);
      await duo.games([[2, 0]]);
      x = await recap(x.id);
      if (duo.state().currentDate < duo.scene().entries[id]?.event.end) duo.advance();
    }
    assert.equal(x.champion, true);
    assert.ok(x.money > 0);
    assert.equal(x.own.cash, x.money);
    assert.equal((mine.cash || 0) - before.cash, x.money);
    assert.equal(mine.cupWins, before.cups + 1);
    assert.ok(mine.life.ledger.some((l) => l.amount === x.money && l.reason === x.title));
  } finally {
    await duo.stop();
  }
});

it("another series length counts from the next series on; the RLCS keeps the career's", async () => {
  const duo = await Duo.start();
  try {
    const set = (k, v) => duo.host.settings.set("road-to-pro", k, v, duo.state());
    const id = await cupDay(duo), r = duo.scene(), was = r.entries[id].event.bestOf;
    assert.equal((await playAsked(duo, id)).ok, true);
    await duo.games([[2, 0]]);
    set("cupLength", "1");
    assert.equal(duo.state().fixtures.at(-1).bestOf, was, "the series under way");
    await duo.games(Array.from({ length: Math.ceil(was / 2) - 1 }, () => [2, 0]));
    await until(() => r.entries[id].rounds.length === 1, "the first series");
    assert.equal(r.entries[id].rounds[0].score, `${Math.ceil(was / 2)}-0`);
    assert.equal(r.entries[id].bestOf, 1);
    const events = (await duo.act("view")).scene.events;
    assert.ok(events.filter((e) => !e.kind).every((e) => e.bestOf === 1));
    assert.ok(events.filter((e) => e.kind).every((e) => e.bestOf >= 3));
    // an open lobby takes it, and a simulated one is as short
    set("sixLength", "3");
    assert.equal((await duo.act("sixmans", { type: "queue" })).lobby.bestOf, 3);
    set("sixLength", "1");
    assert.equal(r.six.lobby.bestOf, 1);
    assert.match(SixMans.simulateLobby(r.six, 1, duo.state().currentDate, "x").score, /^(1-0|0-1)$/);
    if (duo.state().currentDate < r.entries[id].event.end) duo.advance();
    assert.equal((await playAsked(duo, id)).ok, true);
    assert.equal(duo.state().fixtures.at(-1).bestOf, 1);
    // called off: the start waits up to three minutes for the friend's game, and this file with it
    await duo.act("cancelLive");
  } finally {
    await duo.stop();
  }
});

it("the friend keeps the two worlds apart: the same series counts on the host's road only", async () => {
  const duo = await Duo.start({ own: true });
  try {
    duo.friend.settings.set("ranked", "friendGames", false);
    duo.host.settings.set("road-to-pro", "sixLength", "1", duo.state());
    const mine = duo.ownScene(), before = JSON.stringify([mine.six.points, mine.six.wins, mine.cash || 0, mine.standing.points]), host = duo.scene().six.wins;
    const { lobby } = await duo.act("sixmans", { type: "queue" });
    assert.equal((await duo.act("sixmans", { type: "play", how: "rl", id: lobby.id })).ok, true);
    await duo.games([[3, 1]]);
    const x = await until(async () => (await duo.mate()).roadRecap, "the friend's recap");
    assert.deepEqual([x.won, x.own], [true, { why: "none" }]);
    assert.equal(JSON.stringify([mine.six.points, mine.six.wins, mine.cash || 0, mine.standing.points]), before);
    assert.equal(duo.scene().six.wins, host + 1, "the host's road has it");
  } finally {
    await duo.stop();
  }
});

it("without a career of their own open the friend is told why nothing counts there", async () => {
  const duo = await Duo.start({ own: "closed" });
  try {
    duo.host.settings.set("road-to-pro", "sixLength", "1", duo.state());
    const { lobby } = await duo.act("sixmans", { type: "queue" });
    await duo.act("sixmans", { type: "play", how: "rl", id: lobby.id });
    await duo.games([[1, 0]]);
    const x = await until(async () => (await duo.mate()).roadRecap, "the recap");
    assert.deepEqual(x.own, { why: "career" });
  } finally {
    await duo.stop();
  }
});

it("out of the party and in again, the friend's Rocket League open all the time: the next cup still starts with them", async () => {
  // the friend's hub said "ready" only when that changed: a host that had forgotten it (their hub started again for an
  // update, or a new party) waited three minutes for a game that stood there open, and played without the friend
  const duo = await Duo.start();
  try {
    const id = await cupDay(duo), pid = duo.zen().id;
    const game = async () => (await duo.hostCoop("view")).mates[0].game;
    await until(async () => (await game()) === "ready", "ready the first time");
    await duo.coop("partyLeave");
    await until(async () => !(await duo.hostCoop("view")).mates[0].inParty, "out of the party");
    assert.equal(await game(), "off", "the host knows nothing of their game any more");
    await Duo.wait(600); // the last word of the old party is through
    assert.equal((await duo.act("duo", { type: "invite", pid })).ok, true);
    await duo.join();
    await until(async () => (await game()) === "ready", "ready again, though nothing changed at the friend's");
    assert.equal((await playAsked(duo, id)).ok, true);
    await until(() => duo.rl.host.coop?.phase === "playing", "the cup together");
    assert.equal(duo.rl.friend.coop?.role, "join");
  } finally {
    await duo.stop();
  }
});
});
