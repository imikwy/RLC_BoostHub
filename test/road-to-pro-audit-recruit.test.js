"use strict";

/** Road to Pro 2.0, the audit: finding a mate. Every test failed on the code it was written against. */

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const Recruit = road("recruit"), Life = road("life"), Discord = road("discord");

const people = async (lab) => (await lab.view()).scene.members;
const near = (m) => m.region === "eu" && Math.abs((m.mmr2 || 0) - 1540) < 60;
const write = (lab, name, action = "recruit") => lab.act("discord", { type: "dm", to: name, action, text: "join?" });
/** somebody who answers with this outcome; the others are as if never asked */
async function ask(lab, outcome, fits) {
  const r = lab.scene();
  for (const m of (await people(lab)).filter((m) => !m.club && !r.stack.includes(m.name) && fits(m))) {
    const res = await write(lab, m.name);
    if (res.ok && res.outcome === outcome) return m;
    if (!res.ok) continue;
    r.life.tryout = null;
    if (res.outcome === "join") r.stack = r.stack.filter((n) => n !== m.name);
  }
  assert.fail("nobody answered with " + outcome);
}
const begin = async () => {
  const lab = await Lab.start();
  lab.advance(2);
  return { lab, r: lab.scene() };
};

test("Audit recruit • a team is only made by asking: no other action puts a friend into it", async () => {
  const { lab, r } = await begin();
  const m = await ask(lab, "declined", near);
  await lab.act("discord", { type: "addFriend", name: m.name });
  for (const q of [{ type: "proposeTwoFriendsStack", names: [m.name] }, { type: "inviteStack", name: m.name }]) assert.equal((await lab.act("discord", q)).ok, false);
  assert.deepEqual([...r.stack], []);
  lab.stop();
});

test("Audit recruit • players with a club never offer a trio, and an old offer respects contracts and a full team", async () => {
  const { lab, r } = await begin();
  const all = await people(lab), pros = all.filter((m) => m.club && m.playerId != null).slice(0, 2);
  for (let i = 0; i < 60; i++) lab.road.onRankedMatch(lab.state(), { mode: 3, won: true, delta: 9, mates: pros.map((m) => ({ name: m.name, mmr: m.mmr3, playerId: m.playerId })) });
  assert.equal(r.groupProposal ?? null, null);
  r.groupProposal = { mates: pros.map((m) => m.name), source: "3v3 Ranked", date: r.day };
  assert.equal((await lab.act("discord", { type: "resolveGroupProposal", choice: "accept" })).ok, false);
  assert.deepEqual([...r.stack], []);
  assert.equal(r.groupProposal, null, "the offer is over");
  Lab.team(lab);
  r.groupProposal = { mates: all.filter((m) => near(m) && !m.club).slice(0, 2).map((m) => m.name), source: "3v3 Ranked", date: r.day };
  const chat = r.feed.filter((m) => m.channel === "group:stack").length;
  assert.equal((await lab.act("discord", { type: "resolveGroupProposal", choice: "accept" })).ok, false);
  assert.equal(r.feed.filter((m) => m.channel === "group:stack").length, chat, "nobody who did not join writes in the team chat");
  lab.stop();
});

test("Audit recruit • somebody strong without a club answers for himself, before and after he is your friend", async () => {
  const { lab, r } = await begin();
  const strong = (await people(lab)).find((m) => !m.club && m.region === "eu" && m.mmr2 >= 1950 && m.playerId == null);
  await lab.act("discord", { type: "addFriend", name: strong.name });
  const now = (await people(lab)).find((m) => m.name === strong.name);
  assert.ok(!now.pro);
  let yes = 0;
  for (let i = 0; i < 40; i++) {
    const x = { since: "2026-10-0" + (i % 9), day: "2026-10-" + (10 + (i % 18)), region: "EU", name: "me" + i, mmr: 1950, mmr2: 1950, stack: [], friends: [], friendMeta: {}, contacts: [], six: { rank: "A" }, standing: { level: 4 } };
    Life.init(x);
    const res = Recruit.ask(x, { ...now, pro: true });
    assert.notEqual(res.why, "club");
    if (res.outcome !== "declined") yes++;
  }
  assert.ok(yes > 0);
  assert.equal(r.club, null);
  lab.stop();
});

test("Audit recruit • a 6Mans tryout is never played without the one you try out", async () => {
  const { lab, r } = await begin();
  const abroad = (await people(lab)).find((m) => m.region !== "eu" && !m.club && m.sixRank === r.six.rank);
  r.life.tryout = { name: abroad.name, playerId: abroad.playerId, mmr: abroad.mmr, how: "sim", what: "sixmans", games: [], done: false, since: r.day, until: "2026-12-31" };
  const points = r.six.points;
  const res = await lab.act("tryout", { type: "play" });
  assert.equal(res.ok, false);
  assert.equal(r.six.points, points);
  assert.equal(r.six.lobby, null);
  lab.stop();
});

test("Audit recruit • leaving the lobby and queueing again: the partner is in it once, on your side, from both pages", async () => {
  const { lab, r } = await begin();
  let tried = 0;
  for (const m of (await people(lab)).filter((m) => m.region === "eu" && m.sixRank === r.six.rank && m.available !== false).slice(0, 6)) {
    for (const again of ["tryout", "sixmans"]) {
      r.life.tryout = { name: m.name, playerId: m.playerId, mmr: m.mmr, how: "party", what: "sixmans", games: [], done: false, since: r.day, until: "2026-12-31" };
      r.six.lobby = null;
      delete r.six.priority;
      if (!(await lab.act("tryout", { type: "play" })).ok) continue;
      await lab.act("sixmans", { type: "cancel", id: r.six.lobby.id });
      assert.equal((await lab.act(again, { type: again === "tryout" ? "play" : "queue" })).ok, true);
      const names = [...r.six.lobby.blue, ...r.six.lobby.orange].map((x) => x.name);
      assert.equal(new Set(names).size, 6, names.join());
      assert.ok(r.six.lobby.blue.some((x) => x.name === m.name));
      tried++;
    }
  }
  assert.ok(tried >= 6);
  lab.stop();
});

test("Audit recruit • trios stay together, a new friend changes nobody else, the market lists only people without a team", async () => {
  const { lab, r } = await begin();
  const before = await people(lab), teams = new Map(before.filter((m) => m.stackName && !m.club).map((m) => [m.name, m.stackName]));
  assert.ok(teams.size > 60);
  const m = await ask(lab, "tryout", near);
  Discord.joinStack(r, m);
  r.life.tryout = null;
  const after = await people(lab), names = new Set(after.map((x) => x.name));
  assert.deepEqual(before.filter((x) => !names.has(x.name)).map((x) => x.name), [], "nobody is gone");
  assert.deepEqual(after.filter((x) => teams.has(x.name) && x.name !== m.name && x.stackName !== teams.get(x.name)).length, 0);
  for (let day = 0; day < 20; day++) {
    lab.advance(1);
    const now = new Map((await people(lab)).map((x) => [x.name, x]));
    for (const x of r.life.market) assert.equal(now.get(x.name)?.stackName ?? null, null, x.name + " has a team");
  }
  lab.stop();
});

test("Audit recruit • somebody with a rating in one mode only can be tried out in Ranked", async () => {
  const lab = await Lab.start({ tier: 21 });
  lab.advance(1);
  const r = lab.scene();
  const m = (await people(lab)).find((x) => !x.club && !(x.mmr2 > 0) && x.playerId == null);
  if (m) {
    await lab.act("discord", { type: "addFriend", name: m.name });
    const pid = lab.state().players.find((p) => p.name === m.name).id;
    r.life.tryout = { name: m.name, playerId: pid, mmr: m.mmr, how: "sim", what: "ranked", games: [], done: false, since: r.day, until: "2026-12-31" };
    const res = await lab.act("tryout", { type: "play" });
    assert.equal(res.ok, true, JSON.stringify(res));
  }
  lab.stop();
});

test("Audit recruit • a club's account is nobody to play with", async () => {
  const { lab, r } = await begin();
  const n = lab.state().players.length;
  for (const action of ["recruit", "q2s", "q3s"]) assert.equal((await write(lab, "northgate", action)).ok, false, action);
  await lab.act("discord", { type: "partyRanked", names: ["northgate"], mode: 2 });
  assert.equal(lab.state().players.length, n, "no player was made of it");
  assert.equal(r.life.tryout ?? null, null);
  lab.stop();
});

test("Audit recruit • talking alone does not make a team, and new people start from the middle", async () => {
  const { lab, r } = await begin();
  Lab.team(lab);
  r.chem = 45;
  for (let i = 0; i < 40; i++) await lab.act("discord", { type: "groupPost", kind: "announce3v3", text: "cup today" });
  assert.ok(r.chem <= 51, "one day of talk: " + r.chem);
  for (let i = 0; i < 40; i++) await lab.act("discord", { type: "freeTalk", to: "mirow", text: "hey" });
  assert.ok(r.friendMeta.mirow.chem <= 56, "one day with one person: " + r.friendMeta.mirow.chem);
  r.stack = [];
  r.chem = 100;
  Discord.joinStack(r, { name: "tessel", mmr: 1500 });
  assert.equal(r.chem, 50);
  lab.stop();
});

test("Audit recruit • somebody far above never says yes by luck", () => {
  for (let i = 0; i < 600; i++) {
    const r = { since: "2026-10-01", day: "2026-10-10", region: "EU", name: "me", mmr: 859, mmr2: 859, stack: [], friends: [], friendMeta: {}, contacts: [], six: { rank: "E" }, standing: { level: 1 } };
    Life.init(r);
    assert.equal(Recruit.ask(r, { name: "ssl" + i, mmr: 2300, mmr2: 2300 }).outcome, "declined");
  }
});

test("Audit recruit • the tryout's end: retired is gone, finished but undecided has its own words", () => {
  const r = { day: "2026-10-20", life: { tryout: { name: "Al", done: true, how: "sim", what: "ranked", games: [{}, {}, {}], until: "2026-10-19" } } };
  assert.match(Recruit.day(r).note, /No decision/);
  assert.equal(r.life.tryout, null);
});

test("Audit recruit • the reserve takes an empty place, not only somebody's", async () => {
  const { lab, r } = await begin();
  Lab.team(lab, ["mirow"]);
  const p = lab.state().players.find((x) => x.name === "tessel");
  r.life.reserve = { name: "tessel", playerId: p.id, mmr: 1500, mmr2: 1500 };
  const go = (await lab.view()).scene.board.team.bringIn;
  assert.ok(go, "the team page offers it");
  const res = await lab.act("plan", go.payload);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual([...r.stack], ["mirow", "tessel"]);
  assert.equal(r.life.reserve, null);
  assert.equal((await lab.view()).scene.board.team.bringIn, null);
  lab.stop();
});
