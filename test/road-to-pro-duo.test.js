"use strict";
// Road to Pro together: two real hubs over a relay on 127.0.0.1 (test/fixtures/road-duo.js), the host with the career,
// the friend with the co-op plugin only. Rocket League is a stand-in; everything between the two hubs is the real thing.

const test = require("node:test");
const { describe, it } = test;
const assert = require("node:assert/strict");
const Duo = require("./fixtures/road-duo");
const D = require("../core/plugins/road-to-pro/duo");
const Discord = require("../core/plugins/road-to-pro/discord");
const SixMans = require("../core/plugins/road-to-pro/sixmans");
const ROAD = require("../core/plugins/coop/road");
const { until } = Duo;

/** the career up to the morning of a 2v2 cup the two are entered in; the id of the cup */
async function cupDay(duo, mode = 2) {
  const v = await duo.act("view");
  const e = v.scene.events.find((x) => x.mode === mode && x.state.code === "open" && !x.eligibility && x.start > v.date);
  assert.ok(e, "a cup to enter");
  assert.equal((await duo.act("cup", { type: "register", eventId: e.id })).ok, true);
  while (duo.state().currentDate < e.start) duo.advance();
  return e.id;
}
const playAsked = (duo, id) => {
  const en = duo.scene().entries[id];
  return duo.act("cup", { type: "play", how: "rl", eventId: id, round: en.rounds.length, stageIdx: en.stageIdx });
};

// every story has two hubs, a relay and a career of its own and mostly waits for messages: side by side
describe("road together", { concurrency: true }, () => {
it("the friend picked in the setup is in the team from day one, on the user's rank, a person and not a bot", async () => {
  const duo = await Duo.start();
  try {
    const r = duo.scene(), p = duo.zen();
    assert.deepEqual(r.stack, ["zen"]);
    assert.equal(r.cup2v2Partner, "zen");
    assert.equal(p.teamId, duo.state().userTeamId);
    assert.ok(!p.rlcDiscordFriend, "no player of the community");
    const st = r.mateStats.zen;
    assert.deepEqual([st.mmr1, st.mmr2, st.mmr3], [1180, 1540, 1500], "both start on the same level");
    // the friend's hub shows the road: the team with both, the cups the two can play
    const road = await until(() => duo.road(), "the friend sees the road");
    assert.equal(road.host, "nova");
    assert.deepEqual(road.team.people.map((x) => [x.name, x.human, x.you, x.host]), [["nova", true, false, true], ["zen", true, true, false]]);
    assert.ok(road.cups.length && road.cups.every((c) => c.mode === 2), "2v2 cups are open to two people");
    // a week goes by: nobody simulated games for them, asked them away or wrote in their name
    duo.advance(8);
    assert.deepEqual(r.stack, ["zen"]);
    assert.equal(r.poach, null);
    assert.equal(r.dilemma, null);
    assert.ok(!r.feed.some((m) => m.from === "zen"), "the scene never speaks for a person");
    assert.ok(!(r.six.results || []).some((g) => g.players.some((x) => x.name === "zen")), "no 6Mans without them");
    assert.ok(!r.life.market.some((m) => m.name === "zen"));
  } finally {
    await duo.stop();
  }
});

it("the friend suggests a cup, the user says yes, both play it in Rocket League; the series, its numbers and the recap reach both hubs", async () => {
  const duo = await Duo.start();
  try {
    const road = await until(() => duo.road(), "road");
    const pair = (await duo.mate()).id, cup = road.cups[0];
    // "let's play that one": a suggestion on the user's side, answered with one click
    assert.equal((await duo.coop("roadVote", { pair, key: "cup:" + cup.id, yes: true })).ok, true);
    assert.equal((await duo.coop("roadAsk", { pair, what: "enter", id: cup.id })).ok, true);
    const ask = await until(async () => (await duo.act("view")).scene.duo.asks[0], "the suggestion");
    assert.deepEqual([ask.what, ask.name, ask.title], ["enter", "zen", cup.title]);
    assert.equal(duo.scene().duo.votes["cup:" + cup.id][duo.zen().id], 1);
    assert.equal((await duo.act("duo", { type: "answer", key: ask.key, yes: true })).ok, true);
    assert.ok(duo.scene().entries[cup.id]);
    await until(() => duo.pushes(duo.friend, "road").some((m) => m.kind === "answer" && m.yes && m.what === "enter"), "the friend hears the yes");
    await until(async () => (await duo.road()).next?.id === cup.id, "the cup is the friend's next match");
    while (duo.state().currentDate < cup.start) duo.advance();
    await until(async () => (await duo.road()).next.due, "due today");

    // the friend is ready: "let's play"
    await duo.coop("roadAsk", { pair, what: "cup", id: cup.id });
    const play = await until(async () => (await duo.act("view")).scene.duo.asks.find((x) => x.what === "cup"), "the second suggestion");
    const started = await duo.act("duo", { type: "answer", key: play.key, yes: true });
    assert.equal(started.ok, true, JSON.stringify(started));
    const bestOf = duo.state().fixtures.at(-1).bestOf, need = Math.ceil(bestOf / 2);
    await duo.games(Array.from({ length: need }, () => [3, 1]));
    // two people and two bots stood on the pitch
    assert.equal(duo.rl.host.cars.length, 2);
    assert.ok(duo.rl.host.cars.every((c) => c.team === 1), "both bots are opponents: the friend's car had the friend in it");
    assert.equal(duo.host.services.get("coop").running(), null);
    const r = duo.scene();
    await until(() => r.duo.recaps[0]?.live, "the recap");
    assert.equal(r.duo.series, 1);
    assert.equal(r.duo.wins, 1);
    assert.equal(r.entries[cup.id].rounds.length, 1);
    assert.equal(r.entries[cup.id].rounds[0].score, `${need}-0`);
    const zen = r.duo.people[duo.zen().id];
    assert.deepEqual([r.duo.me.goals, zen.stats.goals, zen.stats.assists], [need, need, need]);
    assert.equal(r.duo.recaps[0].best, "zen", "350 to 300 points a game");
    assert.ok(r.duo.moments.some((m) => m.kind === "win"));
    // the friend's hub: the recap with them marked, and the road goes on with the next opponent
    const mate = await until(async () => { const m = await duo.mate(); return m.roadRecap ? m : null; }, "the friend's recap");
    assert.equal(mate.roadRecap.won, true);
    assert.equal(mate.roadRecap.lines.find((l) => l.you).name, "zen");
    assert.equal(mate.roadRecap.lines.find((l) => l.host).name, "nova");
    await until(async () => (await duo.road()).duo.wins === 1, "the friend's record");
    assert.equal((await duo.road()).next.stage, r.entries[cup.id].label || r.entries[cup.id].event.stages[r.entries[cup.id].stageIdx]);
    assert.equal(duo.state().fixtures.length, 0, "no fixture stays behind");
  } finally {
    await duo.stop();
  }
});

it("a comeback from 0-2 is a moment, also in 6Mans, where the friend always stands on the user's side", async () => {
  const duo = await Duo.start();
  try {
    const r = duo.scene();
    duo.rl.host.cars = [];
    r.six.ranks["p:" + duo.zen().id] = "E"; // another rank of their own: the lobby is the user's
    const { lobby } = await duo.act("sixmans", { type: "queue" });
    assert.ok(lobby.blue.some((p) => p.name === "zen"));
    assert.ok(!lobby.orange.some((p) => p.name === "zen"));
    assert.notEqual(lobby.captain, "zen");
    assert.equal(lobby.drafted, true, "two who came together are not split up");
    assert.equal(new Set([...lobby.blue, ...lobby.orange].map((p) => p.name)).size, 6);
    assert.equal((await duo.act("sixmans", { type: "play", how: "rl", id: lobby.id })).ok, true);
    await duo.games([[0, 2], [1, 2], [3, 1], [2, 1], [4, 3]]);
    await until(() => r.duo.recaps[0]?.live, "the recap");
    assert.deepEqual(r.duo.recaps[0].score, [3, 2]);
    assert.ok(r.duo.moments.some((m) => m.kind === "reverse"));
    assert.equal(r.six.wins, 1);
    assert.equal(duo.rl.host.cars.length, 4);
    // the friend saw every game of it
    assert.equal(duo.pushes(duo.friend, "result").length, 5);
  } finally {
    await duo.stop();
  }
});

it("a start that fails or is called off frees the cup at once, with the score so far", async () => {
  const duo = await Duo.start();
  try {
    const id = await cupDay(duo), r = duo.scene();
    // Rocket League of the host goes away in the middle of the series
    r.entries[id].bestOf = 5;
    assert.equal((await playAsked(duo, id)).ok, true);
    await duo.games([[2, 0]]);
    await until(() => duo.host.services.get("coop").running()?.stage === "playing", "game 2");
    duo.host.services.get("coop").cancelMatch(duo.host.services.get("coop").running().id);
    duo.host.events.emit("coop:failed", { match: duo.host.services.get("coop").careerMatch().id, why: "game: closed" });
    await until(() => duo.state().pendingMatch == null && !duo.state().fixtures.length, "nothing left behind");
    assert.equal(r.entries[id].fixtureId, null);
    assert.deepEqual([r.entries[id].resume.homeWins, r.entries[id].resume.awayWins], [1, 0]);
    // again at once, from 1-0 on
    assert.equal((await playAsked(duo, id)).ok, true);
    assert.equal(duo.state().fixtures.at(-1).homeWins, 1);
    await duo.games([[1, 0], [1, 0]]);
    await until(() => r.entries[id]?.rounds.length === 1, "counted");
    assert.equal(r.entries[id].rounds[0].score, "3-0");
  } finally {
    await duo.stop();
  }
});

it("the friend is away: the user plays with their car driven by the AI, the game's own way; it still counts for the team", async () => {
  const duo = await Duo.start();
  try {
    const id = await cupDay(duo);
    await duo.coop("partyLeave");
    await until(async () => !(await duo.hostCoop("view")).mates[0].inParty, "out of the party");
    const v = await duo.act("view");
    assert.equal(v.scene.duo.mates[0].inParty, false);
    assert.equal((await playAsked(duo, id)).ok, true);
    assert.equal(duo.game.run("ownStarts"), 1, "the game's own start");
    await duo.act("cancelLive");
    const res = await duo.act("cup", { type: "play", how: "sim", eventId: id, round: 0, stageIdx: 0 });
    assert.equal(res.ok, true);
    assert.equal(duo.scene().duo.series, 1);
    assert.equal(duo.scene().duo.recaps[0].live, false);
  } finally {
    await duo.stop();
  }
});

it("the team's chat is typed by people and reaches the other hub; nobody answers for a person", async () => {
  const duo = await Duo.start();
  try {
    await until(() => duo.road(), "road");
    const pair = (await duo.mate()).id, r = duo.scene();
    assert.equal((await duo.act("duo", { type: "say", text: "  gg   let's go " })).ok, true);
    const got = await until(async () => (await duo.mate()).roadChat?.find((x) => x.text === "gg let's go"), "the friend reads it");
    assert.deepEqual([got.from, got.me], ["nova", false]);
    assert.equal((await duo.coop("roadChat", { pair, text: "on my way" })).ok, true);
    await until(() => r.duo.chat.some((x) => x.text === "on my way" && x.from === "zen"), "the user reads it");
    assert.equal(r.duo.unread, 1);
    assert.ok(r.feed.some((m) => m.channel === "group:stack" && m.from === "zen" && m.text === "on my way"), "and it stands in the team chat");
    // Discord's own ways to write to them end in the same chat, with no made-up answer
    const before = r.feed.length;
    await duo.act("discord", { type: "dm", to: "zen", text: "2s later?" });
    await duo.act("discord", { type: "groupPost", kind: "chat", text: "check in on time" });
    await until(async () => (await duo.mate()).roadChat.some((x) => x.text === "check in on time"), "both lines");
    assert.ok(r.feed.slice(0, r.feed.length - before).every((m) => m.from === "nova"));
    // each line once, also after the whole road came again
    await duo.coop("roadOpen", { pair });
    await duo.wait(300);
    const all = (await duo.mate()).roadChat.map((x) => x.text);
    assert.equal(new Set(all).size, all.length);
  } finally {
    await duo.stop();
  }
});

it("a trial is played side by side, and the contract is for both; on free agency again they walk on together", async () => {
  const duo = await Duo.start();
  try {
    const s = duo.state(), d = duo.data(), zen = duo.zen();
    const club = s.teams.find((t) => t.name === "Kestrel");
    d.trial = { id: 7, clubId: club.id, club: club.name, bar: 60, step: 0, wins: 0, evalOvr: 70, kind: "Stand-in & Tryout", expires: "2099-01-01" };
    duo.scene();
    const res = await duo.act("play", { how: "rl" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const fx = s.fixtures.at(-1);
    assert.equal(fx.lineups[fx.homeId][1], zen.id, "the friend beside the user, one of the club's with them");
    await duo.games([[2, 1]]);
    await until(() => d.trial.step === 1, "the trial went on");
    await until(async () => (await duo.road()).deal?.kind === "trial" && (await duo.road()).deal.wins === 1, "the friend sees the trial");
    // the offer: both sign, and the club makes room
    d.trial = null;
    while (club.playerIds.length < 6) {
      const p = s.players.find((x) => x.teamId === -1 && !club.playerIds.includes(x.id));
      p.teamId = club.id;
      club.playerIds.push(p.id);
    }
    d.offer = { id: 8, clubId: club.id, club: club.name, role: "starter", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr: 72, buyout: false, roster: null }; // as every offer has them
    const signed = await duo.act("sign");
    assert.equal(signed.ok, true, JSON.stringify(signed));
    assert.equal(zen.teamId, club.id);
    assert.ok(club.playerIds.includes(zen.id) && club.playerIds.includes(s.userPlayerId));
    assert.equal(club.playerIds.length, 7);
    assert.equal(new Set(club.playerIds).size, 7);
    assert.ok(!s.teams.some((t) => t.rlcFreeAgent));
    assert.ok(duo.scene().duo.moments.some((m) => m.kind === "sign" && m.x === "Kestrel"));
    const road = await until(async () => { const x = await duo.road(); return x.team.club ? x : null; }, "the friend's club");
    assert.equal(road.team.name, "Kestrel");
    assert.equal(road.team.inTeam, true);
    duo.advance(2);
    assert.equal(zen.teamId, club.id);
    // the contract ends: back on the road, both
    s.freeAgency = { from: club.id, offers: [] };
    assert.equal((await duo.act("goFree")).ok, true);
    assert.equal(zen.teamId, s.userTeamId);
    assert.deepEqual(duo.scene().stack, ["zen"]);
    assert.ok(!club.playerIds.includes(zen.id));
  } finally {
    await duo.stop();
  }
});

it("a friend who joins later takes a place, or one of the bots' when the team is full; taken out, they stay out", async () => {
  const duo = await Duo.start({ late: true });
  try {
    const r = duo.scene(), s = duo.state();
    await until(async () => (await duo.hostCoop("view")).mates.some((m) => m.online && m.name === "zen"), "online");
    // the team is full already
    for (const name of ["mirow", "tessel"]) {
      const p = s.players.find((x) => x.name === name);
      r.contacts.push({ id: "p:" + p.id, playerId: p.id, name, mmr: 1560, mmr1: 1200, mmr2: 1560, mmr3: 1530, type: "quiet" });
      r.stack.push(name);
    }
    const id = (await duo.hostCoop("view")).mates[0].id;
    await duo.hostCoop("partyInvite", { id });
    await duo.join();
    const zen = duo.zen();
    assert.ok(zen);
    let v = (await duo.act("view")).scene.duo;
    assert.deepEqual([v.mates[0].inTeam, v.names], [false, ["mirow", "tessel"]]);
    assert.equal((await duo.act("duo", { type: "bring", pid: zen.id })).ok, false, "someone has to make room");
    assert.equal((await duo.act("duo", { type: "bring", pid: zen.id, out: "tessel" })).ok, true);
    assert.deepEqual(r.stack, ["mirow", "zen"]);
    assert.equal(zen.teamId, s.userTeamId);
    assert.equal(s.players.find((x) => x.name === "tessel").teamId, -1);
    // out again by the user's own choice: they do not come back by themselves
    assert.equal((await duo.act("discord", { type: "removeStack", name: "zen" })).ok, true);
    duo.advance(2);
    assert.deepEqual(r.stack, ["mirow"]);
    v = (await duo.act("view")).scene.duo;
    assert.equal(v.mates[0].inTeam, false);
    assert.equal((await duo.act("duo", { type: "bring", pid: zen.id })).ok, true);
    assert.deepEqual(r.stack, ["mirow", "zen"]);
  } finally {
    await duo.stop();
  }
});

it("another career of the host's is another road: the friend's view, its chat and old suggestions do not mix", async () => {
  const duo = await Duo.start();
  try {
    await until(() => duo.road(), "road");
    const pair = (await duo.mate()).id;
    await duo.act("duo", { type: "say", text: "first career" });
    await until(async () => (await duo.mate()).roadChat?.length === 1, "the line");
    await duo.coop("roadAsk", { pair, what: "six" });
    await until(async () => (await duo.act("view")).scene.duo.asks.length, "asked");
    // the same career comes in again (loaded once more): the suggestion was for then
    duo.host.events.emit("game:career-loaded", { state: duo.state(), type: "player" });
    assert.equal((await duo.act("view")).scene.duo.asks.length, 0);
    // a new road with the same friend
    duo.scene().duo.key = "other";
    duo.scene().duo.chat = [];
    duo.advance();
    await until(async () => (await duo.road()).key === "other", "the new road");
    assert.equal((await duo.mate()).roadChat.length, 0);
    // a career the friend does not walk: no road to show
    duo.data().scene = null;
    duo.host.events.emit("game:career-loaded", { state: duo.state(), type: "player" });
    await until(async () => (await duo.mate()).road === null, "no road");
  } finally {
    await duo.stop();
  }
});

it("one player, one place: from another club, out of a buyout, paired anew, or called like a bot in the team", async () => {
  const duo = await Duo.start();
  try {
    const s = duo.state(), r = duo.scene(), zen = duo.zen();
    const onLists = (id) => [...s.teams].filter((t) => t.playerIds.includes(id)).map((t) => t.id);
    // at another club of the career, then brought back
    const club = s.teams.find((t) => t.name === "Kestrel");
    await duo.act("discord", { type: "removeStack", name: "zen" });
    zen.teamId = club.id;
    club.playerIds.push(zen.id);
    assert.equal((await duo.act("duo", { type: "bring", pid: zen.id })).ok, true);
    assert.deepEqual(onLists(zen.id), [s.userTeamId]);
    // the pairing ended and began again: the old player is a bot now, the new one takes the place and what they did
    r.duo.people[zen.id].wins = 5;
    const again = { ...zen, id: 9001 };
    zen.rlcCoop = undefined;
    s.players.push(again);
    duo.advance();
    assert.deepEqual(r.stack, ["zen"]);
    assert.deepEqual(onLists(9001), [s.userTeamId]);
    assert.deepEqual(onLists(zen.id), []);
    assert.equal(zen.teamId, -1);
    assert.equal(r.duo.people[9001].wins, 5);
    // two bots in the team are bought by a club: the friend beside them is on no team that is gone
    r.stack = [];
    r.duo.people[9001].out = true;
    for (const name of ["mirow", "tessel"]) {
      const p = s.players.find((x) => x.name === name);
      r.contacts.push({ id: "p:" + p.id, playerId: p.id, name, mmr: 1560, type: "quiet" });
      r.stack.push(name);
    }
    duo.advance();
    const ids = ["mirow", "tessel"].map((n) => s.players.find((x) => x.name === n).id);
    duo.data().offer = { id: 9, clubId: club.id, club: club.name, role: "starter", wage: 900, seasons: 1, expires: "2099-01-01", evalOvr: 72, buyout: true, roster: ids };
    for (const k of Object.keys(r.entries)) delete r.entries[k];
    const res = await duo.act("sign");
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(again.teamId, -1);
    assert.ok(s.players.every((p) => p.teamId === -1 || s.teams.some((t) => t.id === p.teamId)));
  } finally {
    await duo.stop();
  }
});

it("a club's offer to the whole team: signed by both after the friend left the party, came back into the team and the club filled up", async () => {
  const duo = await Duo.start();
  try {
    const s = duo.state(), r = duo.scene(), zen = duo.zen(), d = duo.data();
    const club = s.teams.find((t) => t.name === "Kestrel"), bot = s.players.find((x) => x.name === "mirow");
    const fill = (n) => {
      while (club.playerIds.length < n) {
        const p = s.players.find((x) => x.teamId === -1 && x !== bot && !club.playerIds.includes(x.id));
        p.teamId = club.id;
        club.playerIds.push(p.id);
      }
    };
    r.contacts.push({ id: "p:" + bot.id, playerId: bot.id, name: bot.name, mmr: 1560, type: "quiet" });
    r.stack = ["zen", bot.name];
    d.offer = { id: 9, clubId: club.id, club: club.name, role: "starter", wage: 900, seasons: 1, expires: "2099-01-01", evalOvr: 72, buyout: true, roster: [zen.id, bot.id] };
    for (const k of Object.keys(r.entries)) delete r.entries[k];
    await duo.coop("partyLeave");
    await until(async () => !(await duo.hostCoop("view")).mates[0].inParty, "out of the party");
    r.stack = [bot.name, "zen"]; // out of the team and in again: now the last one
    fill(7);
    const were = [...club.playerIds];
    // the game says no: everybody is where they were
    duo.game.run("var realJoin = joinFreeAgentClub; joinFreeAgentClub = function () { return { ok: false }; }");
    assert.equal((await duo.act("sign")).ok, false);
    assert.deepEqual([...club.playerIds], were);
    assert.ok(were.every((id) => s.players.find((p) => p.id === id).teamId === club.id));
    duo.game.run("joinFreeAgentClub = realJoin");
    const res = await duo.act("sign");
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(club.playerIds.length, 7, "never more than seven");
    for (const id of [s.userPlayerId, zen.id, bot.id]) assert.ok(club.playerIds.includes(id));
    assert.ok(s.players.every((p) => p.teamId === -1 || s.teams.some((t) => t.id === p.teamId && t.playerIds.includes(p.id))));
    assert.ok(!s.teams.some((t) => t.rlcFreeAgent));
  } finally {
    await duo.stop();
  }
});

it("a contract for the whole team is only for the people it was offered to", async () => {
  const duo = await Duo.start();
  try {
    const s = duo.state(), r = duo.scene(), zen = duo.zen();
    const club = s.teams.find((t) => t.name === "Kestrel"), [a, b] = ["mirow", "tessel"].map((n) => s.players.find((x) => x.name === n));
    for (const p of [a, b]) r.contacts.push({ id: "p:" + p.id, playerId: p.id, name: p.name, mmr: 1560, type: "quiet" });
    r.stack = ["zen", b.name];
    for (const k of Object.keys(r.entries)) delete r.entries[k];
    duo.data().offer = { id: 9, clubId: club.id, club: club.name, role: "starter", wage: 900, seasons: 1, expires: "2099-01-01", evalOvr: 72, buyout: true, roster: [zen.id, a.id] };
    assert.equal((await duo.act("sign")).why, "roster");
    assert.ok(!club.playerIds.includes(s.userPlayerId));
  } finally {
    await duo.stop();
  }
});

it("called off and played again at once: the second start gets through", async () => {
  const duo = await Duo.start();
  try {
    const id = await cupDay(duo), r = duo.scene();
    assert.equal((await playAsked(duo, id)).ok, true);
    await until(() => duo.host.services.get("coop").running()?.stage === "playing", "on");
    await duo.act("cancelLive");
    assert.equal((await playAsked(duo, id)).ok, true);
    await until(() => duo.host.services.get("coop").running()?.stage === "playing", "on again");
    const need = Math.ceil(duo.state().fixtures.at(-1).bestOf / 2);
    await duo.games(Array.from({ length: need }, () => [1, 0]));
    await until(() => r.entries[id].rounds.length === 1, "counted");
  } finally {
    await duo.stop();
  }
});

it("a friend who is away is nobody's opponent; an old look at the road does not replace a newer one; nothing is sent into a closed career", async () => {
  const duo = await Duo.start();
  try {
    const now = await until(() => duo.road(), "road"), r = duo.scene();
    const pair = (await duo.mate()).id;
    const host = duo.host.services.get("coop"), pid = duo.zen().id;
    host.roadTell(pid, "road:view", { ...now, at: now.at - 60000, date: "2026-09-01" });
    host.roadTell(pid, "road:chat", { id: "after", text: "after", from: "nova", host: true });
    await until(async () => (await duo.mate()).roadChat.some((x) => x.id === "after"), "the message behind it");
    assert.notEqual((await duo.road()).date, "2026-09-01");
    await duo.coop("partyLeave");
    await until(async () => !(await duo.hostCoop("view")).mates[0].inParty, "out of the party");
    for (let i = 0; i < 25; i++) {
      r.six.playedToday = 0;
      r.six.seq = i;
      const { lobby } = await duo.act("sixmans", { type: "queue" });
      assert.ok(![...lobby.blue, ...lobby.orange].some((p) => p.name === "zen"));
      await duo.act("sixmans", { type: "cancel", id: lobby.id });
    }
    // the career is closed: the friend is told so instead of writing into nothing
    duo.game.run("state = null");
    duo.host.events.emit("game:career-closed", {});
    await until(async () => !(await duo.mate()).careerOpen, "closed");
    assert.equal((await duo.coop("roadChat", { pair, text: "are you there?" })).ok, false);
    assert.ok(!(await duo.mate()).roadChat.some((x) => x.text === "are you there?"));
  } finally {
    await duo.stop();
  }
});
});

// ------------------------------------------------------------------ the rules

test("road together: what the two did is counted once, moments come once, a duel has a winner only when somebody was better", () => {
  const r = { day: "2026-10-05" };
  D.ensure(r).people[7] = { name: "zen", series: 0, wins: 0 };
  for (let i = 0; i < 10; i++) D.series(r, [7], { kind: "six", id: "s" + i, fixtureId: i, won: true, score: [3, 0], opp: "X", games: [] });
  assert.equal(r.duo.wins, 10);
  assert.deepEqual(r.duo.moments.map((m) => m.id), ["streak:10", "wins:10", "streak:5", "streak:3", "win"]);
  D.series(r, [7], { kind: "six", id: "s10", won: false, score: [1, 3] });
  assert.equal(r.duo.streak, -1);
  assert.equal(r.duo.top, 10);
  assert.ok(D.reversed([false, false, true, true, true], true));
  assert.ok(!D.reversed([false, true, false, true, true], true));
  assert.deepEqual(D.gamesOf([{ homeGoals: 1, awayGoals: 2 }, { home: 3, away: 0 }, {}]), [false, true]);
  const line = (name, o) => ({ name, team: 0, goals: 1, score: 100, ...o });
  D.game(r, { fixtureId: 9, over: false, lines: [line("nova", { me: true }), line("zen", { pid: 7 })] });
  const x = D.game(r, { fixtureId: 9, over: true, lines: [line("nova", { me: true }), line("zen", { pid: 7 })] });
  assert.equal(x.best, "", "level on points: nobody's point");
  assert.deepEqual([r.duo.me.games, r.duo.people[7].stats.goals], [2, 2]);
  assert.deepEqual(r.duo.tally, {});
});

test("road together: the scene's posts never carry a person's name, their own lines do", () => {
  const r = { day: "2026-10-05", name: "nova", humans: ["zen"] };
  Discord.post(r, "group:stack", "made up", "zen");
  assert.equal(r.feed, undefined);
  Discord.post(r, "group:stack", "typed", "zen", { real: true });
  Discord.post(r, "group:stack", "bot line", "mirow");
  assert.deepEqual(r.feed.map((m) => m.from), ["mirow", "zen"]);
});

test("road together: two friends queue 6Mans on the user's side, every slot a different person", () => {
  const six = SixMans.createSixMansState(1500, "2026-10-05");
  const pool = Array.from({ length: 40 }, (_, i) => ({ id: "r:" + i, name: "p" + i, mmr: 1440 + i * 6 }));
  const along = [{ id: "p:7", playerId: 7, name: "zen", mmr: 900 }, { id: "p:8", playerId: 8, name: "ikwy", mmr: 2300 }];
  const lobby = SixMans.queueLobby(six, [...pool, ...along], { day: "2026-10-05", name: "nova", mmr: 1500, along }, "k");
  assert.deepEqual(lobby.blue.map((p) => p.name).sort(), ["ikwy", "nova", "zen"]);
  assert.equal(new Set([...lobby.blue, ...lobby.orange].map((p) => p.name)).size, 6);
});

test("road together: what comes from the other hub is read with fixed fields and bounds only", () => {
  assert.equal(ROAD.clean("road:view", null), null);
  assert.equal(ROAD.clean("road:ask", { what: "rm -rf" }), null);
  assert.equal(ROAD.clean("road:chat", { id: "a", text: "  " }), null);
  assert.equal(ROAD.clean("road:chat", { id: "a", text: "x".repeat(999) }).text.length, ROAD.CHAT_MAX);
  assert.equal(ROAD.clean("road:other", {}), null);
  for (const key of ["__proto__", "constructor", "x"]) assert.equal(ROAD.clean("road:vote", { key, yes: true }), null);
  assert.equal(ROAD.clean("road:ask", { what: "cup", id: "constructor" }), null);
  const v = ROAD.clean("road:view", { team: { people: Array(50).fill({ name: "x" }) }, next: { mode: 9, score: "no", tier: "Z" }, cups: [{}, { id: "a", mode: 2 }], moments: [{ kind: "hack" }, { kind: "win" }], chat: [{ text: "x" }], evil: 1 });
  assert.equal(v.team.people.length, 7);
  assert.deepEqual([v.next.mode, v.next.score, v.next.tier], [3, [0, 0], "G"]);
  assert.deepEqual([v.cups.length, v.moments.length, v.chat.length, v.evil], [1, 1, 0, undefined]);
  // the same line twice stays one line, in order
  const m = ROAD.mergeChat([{ id: "a", at: 2, text: "2", me: true }], [{ id: "b", at: 1, text: "1" }, { id: "a", at: 2, text: "2" }]);
  assert.deepEqual(m.map((x) => x.id), ["b", "a"]);
});

test("road together: a road too big for one packet of the direct link goes in parts and comes back whole, in any order", () => {
  const body = { _m: "abc123", team: { name: "Übung " + "x".repeat(4000) } };
  const parts = ROAD.split("road:view", body);
  assert.ok(parts.length > 5 && parts.every((p) => JSON.stringify(p).length < 700));
  assert.deepEqual(ROAD.split("road:chat", { _m: "a", text: "short" }), [], "small ones go as they are");
  const j = ROAD.makeJoiner();
  const got = [...parts].reverse().map((p) => j.add("f1", p)).filter(Boolean);
  assert.deepEqual(got, [{ type: "road:view", body }]);
  assert.equal(j.size(), 0);
  // a lost part, somebody else's parts and junk: nothing comes out, nothing piles up
  for (let i = 0; i < 30; i++) assert.equal(j.add("f1", { ...parts[0], m: "lost" + i }), null);
  assert.ok(j.size() <= 8);
  for (const bad of [null, {}, { m: "a", i: 5, n: 2, d: "" }, { m: "a", i: 0, n: 999, d: "" }, { m: "a", i: 0, n: 2, d: "x".repeat(2000) }]) assert.equal(j.add("f1", bad), null);
});

test("road together: the friend hears what is new on the road once: match day, an invitation, an offer, the contract, in or out of the team", () => {
  const v = (o) => ({ key: "a", team: { name: "TPG", inTeam: true, club: false }, next: null, deal: null, ...o });
  const cup = { id: "c", title: "Cup", due: false, with: true };
  assert.deepEqual(ROAD.news(null, v()), [], "the first look at a road is no news");
  assert.deepEqual(ROAD.news(v(), { ...v(), key: "b" }), []);
  assert.deepEqual(ROAD.news(v({ next: cup }), v({ next: { ...cup, due: true } })), [{ kind: "due", x: "Cup" }]);
  assert.deepEqual(ROAD.news(v({ next: { ...cup, due: true } }), v({ next: { ...cup, due: true } })), []);
  assert.deepEqual(ROAD.news(v(), v({ next: { ...cup, due: true, with: false } })), [], "a cup the user plays alone");
  assert.deepEqual(ROAD.news(v({ deal: { kind: "invite", id: "1", club: "K" } }), v({ deal: { kind: "offer", id: "1", club: "K" } })), [{ kind: "offer", x: "K" }]);
  assert.deepEqual(ROAD.news(v(), v({ team: { name: "K", club: true, inTeam: true } })), [{ kind: "signed", x: "K" }]);
  assert.deepEqual(ROAD.news(v(), v({ team: { name: "TPG", inTeam: false } })), [{ kind: "out", x: "TPG" }]);
});

test("road together: a series that was cut off and went on in another fixture has one recap with all its games", () => {
  const r = { day: "2026-10-05" }, line = (goals, pid) => ({ name: pid ? "zen" : "nova", team: 0, goals, score: goals * 100, me: !pid, pid: pid || null });
  D.ensure(r).people[7] = { name: "zen", series: 0, wins: 0 };
  D.game(r, { fixtureId: 1, key: "cup|Semifinals", over: false, lines: [line(0), line(2, 7)] });
  D.series(r, [7], { kind: "cup", id: "cup/0", fixtureId: 2, won: true, score: [2, 0], games: [] });
  const x = D.game(r, { fixtureId: 2, key: "cup|Semifinals", over: true, lines: [line(1), line(0, 7)] });
  assert.deepEqual(x.lines.map((l) => [l.name, l.goals]), [["zen", 2], ["nova", 1]]);
  assert.equal(x.best, "zen");
});
