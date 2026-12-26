"use strict";

/** Road to Pro 2.0, the audit: becoming a pro, going free again, Discord and Y. */

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const Pro = road("pro"), Discord = road("discord"), SixMans = road("sixmans");

const user = (lab) => lab.state().players.find((p) => p.id === lab.state().userPlayerId);
const club = (lab, name) => lab.state().teams.find((t) => t.name === name);
async function join(lab, name, evalOvr) {
  lab.data().offer = { id: 900, clubId: club(lab, name).id, club: name, role: "starter", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr };
  const res = await lab.act("sign");
  assert.equal(res.ok, true, JSON.stringify(res));
}
async function free(lab) {
  lab.state().freeAgency = { from: lab.state().userTeamId, on: lab.state().currentDate, listed: false, offers: [] };
  assert.equal((await lab.act("goFree")).ok, true);
}
const begin = async (opts) => {
  const lab = await Lab.start(opts);
  lab.advance(2);
  return lab;
};

test("Audit hub • the rating earned at a club is yours when you leave, and with the next contract", async () => {
  const lab = await begin();
  await join(lab, "Northgate", 72);
  assert.equal(user(lab).rating, 72, "somebody nobody has rated gets the scout's estimate");
  user(lab).rating = 84;
  await free(lab);
  lab.advance(2);
  assert.equal(user(lab).rating, 84);
  await join(lab, "Meridian", 73);
  assert.equal(user(lab).rating, 84);
  lab.stop();
});

test("Audit hub • a lost B-Tier final is no win, an RLCS place counts longer than the archive, another region's club counts", () => {
  const power = (key) => ({ of: { [key]: [5, 5, null, null, 80] } });
  const base = (o) => ({ region: "EU", name: "me", club: "Karmine Corp", mmr2: 1900, standing: { level: 7 }, six: { rank: "B" }, archive: [], ...o });
  const goal = (r, id, p = power("EU:karmine corp")) => Pro.goals(r, p, 75).find((g) => g.id === id);
  const result = Pro.goals(base({}), power("EU:karmine corp"), 75)[2].id;
  assert.equal(goal(base({ provenTier: 3, archive: [{ tier: "B", won: false }] }), result).met, false);
  assert.equal(goal(base({ archive: [{ tier: "B", won: true }] }), result).met, true);
  assert.equal(goal(base({ rlcsBest: 16 }), result).met, true);
  assert.equal(goal(base({}), "club", power("NA:karmine corp")).met, true);
});

test("Audit hub • a pro stays in rank A or above, is not in #lft, and is free of both without a club", async () => {
  const lab = await begin();
  await join(lab, "Northgate", 80);
  const r = lab.scene();
  r.proGraduated = { days: 100, seen: true };
  Object.assign(r.six, { rank: "C", lobby: null });
  lab.advance(1);
  assert.equal(r.six.rank, "A");
  for (let n = 0; n < 12; n++) {
    r.six.lobby = { id: "t" + n, rank: "A", blue: [], orange: [], bestOf: 5 };
    SixMans.resolveLobby(r.six, { won: false, myGames: 0, oppGames: 3, date: r.day });
  }
  assert.equal(r.six.rank, "A");
  assert.equal((await lab.act("discord", { type: "postLft", templateId: "dtier" })).ok, false);
  assert.equal((await lab.act("discord", { type: "generalPost", channel: "lft", text: "lft" })).ok, false);
  await free(lab);
  assert.equal(r.six.floor, null);
  assert.equal((await lab.act("discord", { type: "postLft", templateId: "dtier" })).ok, true);
  lab.stop();
});

test("Audit hub • agents and clubs are answered, not befriended; a declined invite is a no", async () => {
  const lab = await begin();
  const r = lab.scene(), n = lab.state().players.length;
  for (const to of ["Agent_Marcus", "kestrel"]) {
    Discord.post(r, "@" + to, "hey", to);
    assert.equal((await lab.act("discord", { type: "dm", to, text: "thanks man" })).ok, true);
    assert.equal((await lab.act("discord", { type: "dm", to, action: "recruit", text: "join me" })).ok, false);
  }
  const m = (await lab.view()).scene.members.find((x) => !x.pro && !x.club && x.region === "eu" && Math.abs(x.mmr - r.mmr) < 80);
  await lab.act("discord", { type: "dm", to: m.name, action: "decline", text: "gonna pass" });
  assert.deepEqual([...r.friends], []);
  assert.equal(lab.state().players.length, n);
  lab.stop();
});

test("Audit hub • @nova99 does not ping nova; names with spaces and punctuation do", () => {
  const ping = (name, text) => {
    const r = { name, day: "2026-10-05", feed: [], unread: {}, unreadCh: {}, stack: [], friends: [] };
    Discord.post(r, "general", text, "someone");
    return Boolean(r.unreadCh["hub:general"]);
  };
  assert.equal(ping("nova", "@nova99 gg wp"), false);
  for (const text of ["@nova gg", "gg @Nova!", "@nova's shot"]) assert.equal(ping("nova", text), true, text);
  assert.equal(ping("Dr. Who", "gg @Dr. Who?"), true);
  assert.equal(ping("x.y-z", "(@x.y-z)"), true);
});

test("Audit hub • a mate asks for a team once, and never somebody with a club", async () => {
  const lab = await begin();
  const id = lab.state().players.find((p) => p.name === "okapi").id, r = lab.scene();
  const win = () => lab.road.onRankedMatch(lab.state(), { mode: 2, won: true, delta: 9, mates: [{ name: "okapi", mmr: 1500, playerId: id }] });
  const asks = () => r.feed.filter((m) => m.channel === "@okapi" && /3s stack for fastcups/.test(m.text)).length;
  for (let i = 0; i < 6; i++) win();
  assert.equal(asks(), 1);
  await join(lab, "Northgate", 72);
  r.contacts.find((c) => c.name === "okapi").winsWith = 0;
  for (let i = 0; i < 6; i++) win();
  assert.equal(asks(), 1);
  lab.stop();
});

test("Audit hub • who celebrates a rank has it in that mode", async () => {
  const lab = await begin();
  const { rankShort } = road("ranks"), all = (await lab.view()).scene.members, r = lab.scene();
  const news = road("bridge")({ services: { has: () => false }, log: { debug() {} } });
  let said = 0;
  for (let i = 0; i < 12; i++)
    for (const [now, mmr] of [["GC1", 1195], ["GC2", 1245], ["GC3", 1295]]) {
      const x = { ...r, name: "me" + i, day: "2026-11-" + (10 + i), feed: [], unread: {}, unreadCh: {}, rankSeen: { 1: -1 }, mmr1: mmr + i };
      if (rankShort(x.mmr1, 1) !== now) continue;
      news.ranked(lab.state(), x, { mode: 1, won: true }, all);
      for (const m of x.feed.filter((m) => /in 1s, gg\. took me ages|another one in \w+ lobbies/.test(m.text))) {
        said++;
        assert.equal(rankShort(all.find((y) => y.name === m.from).mmr1, 1), now, m.from + ": " + m.text);
      }
    }
  assert.ok(said > 5, "posts seen: " + said);
  lab.stop();
});

test("Audit hub • Y never welcomes anybody to the free agents' placeholder team", async () => {
  const g = Lab.fakeGame(Lab.makeState());
  g.run(`pushPost = function (s, rand, item) { item.id = s.nextId++; item.date = s.currentDate; s.social.posts.unshift(item); return item; }`);
  const lab = Lab.boot(g, { plugins: ["ranked", "road-to-pro", "y-social"] });
  lab.advance(3);
  lab.road.startNew(lab.state(), { mmr1: 1180, mmr2: 1540, mmr3: 1500 });
  await lab.ranked("start", { tier: 17 });
  lab.advance(10);
  lab.scene().standing.level = 5;
  lab.advance(3);
  await join(lab, "Northgate", 80);
  lab.advance(3);
  await free(lab);
  lab.advance(4);
  const posts = lab.state().social.posts.map((p) => [p.text, p.textEn, p.textDe].filter(Boolean).join(" "));
  assert.ok(posts.length > 0);
  assert.equal(posts.filter((t) => /(joins|welcome to|willkommen bei|zu) free agent/i.test(t)).length, 0);
  lab.stop();
});

test("Audit hub • somebody of the community keeps his picture when he becomes your friend", async () => {
  const lab = await begin();
  const m = (await lab.view()).scene.members.find((x) => !x.club && x.playerId == null && x.region === "eu");
  await lab.act("discord", { type: "addFriend", name: m.name });
  const all = (await lab.view()).scene.members, now = all.find((x) => x.name === m.name);
  assert.ok(now.playerId != null);
  assert.equal(now.community, true);
  assert.equal(all.find((x) => x.club && x.playerId != null).community, undefined);
  lab.stop();
});

test("Audit hub • whoever signs is out of the cups the free agent's own team had said yes to", async () => {
  const lab = await begin(), gone = [];
  lab.kernel.services.provide("tournaments", "test", { clubGone: (state, id) => gone.push(id) });
  const fa = lab.state().userTeamId;
  await join(lab, "Northgate", 72);
  assert.deepEqual(gone, [fa]);
  assert.equal(lab.state().teams.some((t) => t.id === fa), false);
  lab.stop();
});
