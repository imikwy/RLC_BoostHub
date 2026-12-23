"use strict";
// The scene around the player: who says what about which rank, #lft, mentions, links, official accounts, the cup's own
// server, ratings, team ranks, emblems, the pro milestone, and what the systems tell each other.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const Talk = road("talk"), Handles = road("handles"), Emblems = road("emblems"), Pro = road("pro"), Power = road("power"), World = road("world"), Discord = road("discord"), Ext = road("extended-pool"), Life = road("life");
const { seeded, addDays } = road("logic");
const { rankShort } = road("ranks");
const names = (list) => Handles.directory(list);

test("Scene • nobody in #general or #lft names a rank or an MMR he does not have", async () => {
  const lab = await Lab.start();
  lab.advance(3);
  const r = lab.scene(), members = (await lab.view()).scene.members;
  const by = new Map(members.map((m) => [m.name, m]));
  const posts = [...Talk.firstGeneral(r, members)];
  for (let i = 0; i < 400; i++) posts.push(...Talk.generalExchange(r, members, seeded("t" + i)), ...Talk.lftPosts(r, members, seeded("l" + i), 3));
  let ranks = 0, mmrs = 0, six = 0;
  for (const p of posts) {
    const m = by.get(p.from);
    assert.ok(m, p.from + " is a member");
    for (const [, short] of p.text.matchAll(/\b(GC[123]|SSL|[CD][123])\b/g)) (ranks++, assert.ok(Talk.memberHasRank(m, short), `${p.from} is no ${short}: ${p.text}`));
    for (const [, n] of p.text.matchAll(/\b(\d{4}) mmr/g)) (mmrs++, assert.ok([1, 2, 3].some((k) => Math.abs(m["mmr" + k] - Number(n)) <= 100), `${p.from} ${p.text}`));
    for (const [, id] of p.text.matchAll(/6mans rank ([A-ES])/g)) (six++, assert.equal(Talk.sixOf(m), id, p.text));
  }
  assert.ok(ranks > 60 && mmrs > 60 && six > 30, [ranks, mmrs, six].join());
  lab.stop();
});

test("Scene • an answer about lobbies comes from the same lobbies", () => {
  const m = (name, mmr, sixRank = "C") => ({ name, region: "eu", mmr, mmr1: 900, mmr2: mmr, mmr3: mmr, sixRank });
  const members = [...Array(40)].map((_, i) => m("p" + i, 1100 + i * 22, i % 2 ? "C" : "D")), r = { region: "EU", name: "me", mmr: 1500 };
  const by = new Map(members.map((x) => [x.name, x]));
  for (let i = 0; i < 300; i++) {
    const [a, b] = Talk.generalExchange(r, members, seeded("x" + i));
    if (/queues tonight|scrims around/.test(a?.text || "")) {
      const [x, y] = [by.get(a.from).mmr2, by.get(b.from).mmr2];
      assert.ok(rankShort(x, 2) === rankShort(y, 2) || Math.abs(x - y) <= 100, `${x} and ${y}`);
    }
  }
});

test("Scene • #lft is alive from the first day, stays short and only free players post", async () => {
  const lab = await Lab.start();
  await lab.view();
  const r = lab.scene(), lft = () => r.feed.filter((m) => m.channel === "lft");
  assert.ok(lft().length >= 4 && lft().length <= 6);
  lab.advance(40);
  assert.ok(lft().length > 10 && lft().length <= 40, String(lft().length));
  const members = new Map((await lab.view()).scene.members.map((m) => [m.name, m]));
  for (const p of lft().slice(0, 3)) assert.ok(!members.get(p.from)?.club, p.from);
  assert.equal(new Set(r.feed.map((m) => m.id)).size, r.feed.length, "every post has an id of its own");
  lab.stop();
});

test("Scene • mentions: names with spaces, dots and dashes, and whatever follows them", () => {
  const dir = names(["M0nkey M00n", "M0nkey", "Atow.", "First Killer", "a-b", "Zen"]);
  const found = (s) => Handles.mentions(s, dir).filter((x) => x.name).map((x) => x.name);
  assert.deepEqual(found("@M0nkey M00n, u on?"), ["M0nkey M00n"]);
  assert.deepEqual(found("yo @m0nkey m00n and @Atow. gl"), ["m0nkey m00n", "Atow."]);
  assert.deepEqual(found("@M0nkey hi"), ["M0nkey"]);
  assert.deepEqual(found("@M0nkey M00nlight"), ["M0nkey"], "only whole names");
  assert.deepEqual(found("@everyone! @here"), ["everyone", "here"]);
  assert.deepEqual(found("@a-b?"), ["a-b"]);
  assert.deepEqual(found("@[Some Body] ok"), ["Some Body"]);
  assert.deepEqual(found("@stranger_1."), ["stranger_1"], "unknown names by the old rule");
  assert.deepEqual(found("mail me at a@zen"), []);
  for (const s of ["@M0nkey M00n, u on?", "a @Zen b", "no mention"]) assert.equal(Handles.mentions(s, dir).map((x) => x.text).join(""), s, "nothing gets lost");
});

test("Scene • links and official accounts", () => {
  assert.deepEqual(["hub", "RLCS S1 · Open 1", "Solo Fastcup 1v1", "Community 2v2 Clash", "Redirect 3v3 Monthly", "Friday Night Fastcup"].map(Handles.vanityOf), ["boosthub-rl", "rlcs", "solofastcup", "community2v2", "redirectgg", "fnfastcup"].map((x) => "discord.gg/" + x));
  assert.equal(Handles.vanityOf("Midnight 1v1 Showdown S1 Stage 3"), Handles.vanityOf("Midnight 1v1 Showdown S2 #1"));
  assert.deepEqual(["RLCS Admin", "BoostHub News", "6Mans Bot", "Bracket Bot", "EWC Official"].map(Handles.officialOf), ["rlcs", "boosthub", "sixmans", "bracket", "ewc"]);
  assert.deepEqual(["Robot", "NewsBoy", "Botond", "kairo_rl"].map(Handles.officialOf), [null, null, null, null], "people are people");
  // whoever posts for the system in the code is known as official
  const src = ["main", "discord", "bridge"].map((f) => fs.readFileSync(path.join(__dirname, "../core/plugins/road-to-pro", f + ".js"), "utf8")).join("\n");
  const said = [...src.matchAll(/,\s*"((?:BoostHub|RLCS|RL6Mans|6Mans|Bracket|Liquipedia|EWC)[^"]*)"\s*(?:,|\))/g)].map((x) => x[1]).filter((x) => / /.test(x) && !/Rank|Title/.test(x));
  assert.ok(said.length > 5);
  for (const x of new Set(said)) assert.ok(Handles.officialOf(x) || /Pro$|circuit/i.test(x), x);
});

test("Scene • whoever enters a cup is on its server, also in a save from before", async () => {
  let lab = await Lab.start();
  Lab.team(lab);
  lab.advance(2);
  const cup = (await lab.view()).scene.events.find((e) => !e.official && e.state.code === "open" && !e.eligibility);
  assert.ok((await lab.act("cup", { type: "register", eventId: cup.id })).ok);
  const r = lab.scene();
  assert.ok(r.servers.includes(cup.name));
  assert.ok(r.feed.some((m) => m.channel === `t:${cup.name}:general`), "and people talk there");
  r.servers = [];
  lab = Lab.reload(lab);
  await lab.view();
  assert.ok(lab.scene().servers.includes(cup.name));
  lab.stop();
});

test("Scene • reactions: yours can be added and taken back", async () => {
  const lab = await Lab.start();
  await lab.view();
  const r = lab.scene(), m = r.feed.find((x) => x.channel === "general");
  await lab.act("discord", { type: "react", id: m.id, emoji: "🔥" });
  assert.deepEqual([...m.mine], ["🔥"]);
  await lab.act("discord", { type: "react", id: m.id, emoji: "🔥" });
  assert.equal(m.mine, undefined);
  assert.equal((await lab.act("discord", { type: "react", id: m.id, emoji: "x" })).ok, false);
  lab.stop();
});

test("Scene • a rating: the game's own, or an estimate that gets sharper", async () => {
  assert.deepEqual(Handles.rating({ ovr: 74, mmr2: 1500 }), { official: true, ovr: 74 });
  for (const ovr of [46, 52, 60, 70, 82]) {
    const back = Handles.ovrOfMmr(Ext.mmrFromOvr(ovr, "x" + ovr).mmr2);
    assert.ok(Math.abs(back - ovr) <= 4, `${ovr} comes back as ${back.toFixed(1)}`);
  }
  const m = { mmr2: 1580, mmr3: 1540, sixRank: "C" }, width = (n) => { const x = Handles.rating(m, n); return x.high - x.low; };
  assert.deepEqual([0, 2, 5, 8].map(width), [6, 4, 2, 0]);
  assert.equal(Handles.rating(m, 8).sure, true);
  const lab = await Lab.start();
  const list = (await lab.view()).scene.members;
  assert.ok(list.filter((x) => x.club).every((x) => x.ovr > 0), "everybody with a club has one");
  assert.ok(list.some((x) => !x.club && !x.ovr), "the community has none");
  lab.stop();
});

test("Scene • every team has its place, by rating and by RLCS points", async () => {
  const lab = await Lab.start();
  lab.advance(50);
  const v = await lab.view(), r = lab.scene(), x = v.scene.teamRanks;
  assert.ok(x.teams > 4000, x.teams + " teams");
  const all = Object.entries(x.of);
  assert.equal(new Set(all.map(([, a]) => a[0])).size, all.length, "no place twice");
  const eu = all.filter(([k]) => k.startsWith("EU:")).sort((a, b) => a[1][1] - b[1][1]);
  for (let i = 1; i < eu.length; i++) assert.ok(eu[i][1][0] > eu[i - 1][1][0] && eu[i][1][4] <= eu[i - 1][1][4], "region and world agree");
  const winner = Object.values(r.circuit)[0].points.find((p) => p.region === "EU" && p.place === 1);
  assert.equal(x.of[Power.keyOf("EU", winner.name)][3], 1, "the winner of the first Open leads by points");
  assert.ok(all.some(([, a]) => a[2] == null), "without points: unranked");
  lab.stop();
});

test("Scene • 600 teams a region: organisations sign teams in every region, once each, and they play on under the new name", () => {
  const r = { since: "2026-10-01", day: "2026-10-01", region: "EU", name: "me", teamName: "Mine", mmr: 1500, stack: [], entries: {}, world: {} };
  World.tickWorld(r, { teams: [], players: [] }, () => {});
  for (const reg of World.REGIONS) assert.equal(r.world[reg].slots.length, 600);
  r.world.extendedTeams = Ext.buildDeduplicatedPool({ teams: [], players: [] }, "eu").teams;
  assert.ok(r.world.extendedTeams.length > 600);
  const Circuit = road("circuit");
  for (const e of Circuit.scheduled(r, r.day).filter((x) => x.kind === "open" && x.mode === 3).slice(0, 3)) Circuit.finish(r, e, Circuit.start(r, e, null));
  assert.ok(r.world.extendedTeams.some((t) => t.top32 >= 2), "breakthroughs are counted");
  let news = 0;
  for (let i = 0; i < 700; i++) if (Ext.tickAiOrglessSignings(r, addDays("2027-02-10", i))) news++;
  const signed = r.world.extendedTeams.filter((t) => t.signedOrg);
  assert.ok(news >= 1 && signed.length > 6 && new Set(signed.map((t) => t.region)).size >= 3, `${news} at home, ${signed.length} in all`);
  assert.equal(new Set(signed.map((t) => t.signedOrg.toLowerCase())).size, signed.length, "no name twice");
  const again = Circuit.scheduled(r, r.day).find((x) => x.kind === "open" && x.mode === 3);
  const played = new Set(World.REGIONS.flatMap((reg) => Circuit.start(r, again, null, reg).teams.map((t) => t.name)));
  assert.ok(signed.some((t) => played.has(t.signedOrg)) && !signed.some((t) => played.has(t.name)));
});

test("Scene • emblems: real series have their own, open cups differ, every edition looks the same", () => {
  const spec = (n, t) => World.eventLogoSpec({ name: n, tier: t });
  assert.deepEqual(["The Draw", "Salt Mine 4", "Saudi eLeague • Major 1", "Redirect 2v2 Monthly"].map((n) => spec(n, "B").kind), ["draw", "salt", "sel", "redir"]);
  assert.ok(Emblems.LAYOUTS >= 12 && Emblems.SERIES.length >= 20);
  const open = ["Solo Fastcup 1v1", "Midnight 1v1 Showdown", "Underground 1s Gauntlet", "Community 2v2 Clash", "Doubles Fastcup", "Friday Night Fastcup", "Discord Cash Cup", "Rookies Open 3v3"].map((n) => Emblems.logoSvg(spec(n, "G"), 40));
  assert.equal(new Set(open).size, open.length);
  assert.equal(Emblems.logoSvg(spec("Doubles Fastcup", "G")), Emblems.logoSvg(spec("Doubles Fastcup", "G")));
  for (const id of "EDCBAS") assert.match(Emblems.crestSvg(id, 22), /^<svg[^]*<\/svg>$/);
  assert.equal(new Set([..."EDCBAS"].map((x) => Emblems.crestSvg(x))).size, 6);
  for (const s of [...open, Emblems.crestSvg("S"), Emblems.officialSvg("sixmans"), Emblems.logoSvg({ kind: "hex", primary: "#123", accent: "#456", tag: "XY" })]) assert.doesNotMatch(s, /undefined|NaN/);
});

const pro = (over = {}) => {
  const r = { since: "2026-10-01", day: "2028-01-10", region: "EU", name: "me", club: "Karmine Corp", startMmr: 1450, mmr: 2050, mmr2: 2050, mmr3: 2000, standing: { level: 7 }, six: { rank: "B", peakRank: "B" }, archive: [{ kind: "open", mode: 3, result: { points: { place: 8 } }, title: "RLCS S2 · Open 1", tier: "A" }], cupWins: 9, rlcsTags: [], contacts: [], stack: [], entries: {}, ...over };
  Life.init(r);
  return r;
};
const power = (place) => ({ of: { "EU:karmine corp": [place * 3, place, null, null, 82] } });

test("Scene • a pro only when all of it is true, once, and it stays", () => {
  for (const [why, r, p, ovr] of [["club too small", pro(), power(40), 80], ["rating", pro(), power(3), 66], ["MMR", pro({ mmr: 1700, mmr2: 1700, mmr3: 1700 }), power(3), 80], ["no result", pro({ archive: [] }), power(3), 80], ["unknown", pro({ standing: { level: 4 } }), power(3), 80], ["no club", pro({ club: null }), power(3), 80]]) assert.equal(Pro.check(r, p, ovr), null, why);
  const r = pro(), told = Pro.check(r, power(3), 80);
  assert.deepEqual([told.club, told.days, told.startMmr, told.mmr, told.cups, told.place], ["Karmine Corp", 466, 1450, 2050, 9, 8]);
  assert.equal(r.six.rank, "A", "pros queue with pros");
  assert.equal(Pro.check(r, power(3), 80), null, "once");
  assert.equal(Pro.active(r), true);
  r.club = null;
  assert.equal(Pro.active(r), false, "free again: the open scene is back");
  assert.ok(r.proGraduated, "and the milestone stays");
});

test("Scene • a pro team plays B-Tier, rarely C-Tier, nothing below, and does not change its mind", () => {
  const r = pro({ proGraduated: { club: "x" } });
  assert.equal(Pro.wouldPlay(r, { tier: "B", id: "b", start: "2028-01-20" }).ok, true);
  assert.equal(Pro.wouldPlay(r, { tier: "A", kind: "open", id: "o", start: "2028-01-20" }).ok, true);
  for (const tier of ["G", "D"]) assert.equal(Pro.wouldPlay(r, { tier, id: tier, start: "2028-01-20" }).ok, false);
  let yes = 0;
  for (let i = 0; i < 300; i++) {
    const e = { tier: "C", id: "c" + i, name: "Rivals", start: "2028-07-01" }, a = Pro.wouldPlay(r, e);
    yes += Number(a.ok);
    assert.equal(Pro.wouldPlay(r, e).ok, a.ok);
    if (!a.ok) assert.ok(a.said && a.message);
  }
  assert.ok(yes > 10 && yes < 90, yes + " of 300");
  World.tickWorld(r, { teams: [], players: [] }, () => {});
  assert.equal(World.generateCalendar(r, r.day).some((e) => ["G", "D"].includes(e.tier)), false, "no invitations to open cups");
  assert.equal(World.generateCalendar({ ...r, club: null }, r.day).some((e) => e.tier === "G"), true);
});

/** the bridge with a Y plugin that writes down what it is asked to post */
function bridge(on = true) {
  const posts = [];
  const ctx = { log: { debug() {} }, services: { has: () => on, get: () => ({ post: (o) => (posts.push(o), posts.length) }) } };
  return { posts, news: road("bridge")(ctx) };
}
const state = { userPlayerId: 1, userTeamId: 10, teams: [{ id: 10, region: "eu" }, { id: 20, region: "eu" }], players: [...Array(5)].map((_, i) => ({ id: 50 + i, name: "pro" + i, rating: 85, teamId: 20 })) };

test("Scene • Y stays silent about a nobody, speaks about news in itself, and never twice", () => {
  const { posts, news } = bridge(), r = pro({ club: null, standing: { level: 1 }, teamName: "Mine" });
  news.cup(state, r, { id: "g", tier: "D", mode: 3, title: "Cup" }, { champion: false, place: 8, upset: "Kestrel" }, []);
  assert.equal(posts.length, 0, "an unknown player's cup is no news");
  news.six(state, r, { id: "s1", promoted: "S" }, []);
  assert.equal(posts.length, 1, "Rank S is");
  news.six(state, r, { id: "s1", promoted: "S" }, []);
  assert.equal(posts.length, 1);
  r.standing.level = 5;
  news.cup(state, r, { id: "g2", tier: "D", mode: 3, title: "Cup" }, { champion: false, place: 8, upset: "Kestrel" }, []);
  assert.equal(posts.length, 2, "a known one is talked about");
  const v = posts[1].vars;
  assert.match(v.textEn + v.textDe, /Kestrel/);
  assert.doesNotMatch(posts.map((p) => p.vars.textEn + p.vars.textDe).join(), /\{|undefined/);
  assert.equal(bridge(false).news.yPost(state, r, "sixS", { key: "z" }, true), null, "without the Y plugin nothing happens");
});

test("Scene • a new rank is celebrated by people who have it, the starting rank is not", () => {
  const { news } = bridge(), r = pro({ club: null, mmr2: 1440, mmr: 1440, mmr3: 1430, friends: ["buddy"], stack: [], feed: [] });
  const members = [...Array(12)].map((_, i) => ({ name: "m" + i, region: "eu", mmr: 1450 + i * 30, mmr1: 900, mmr2: 1450 + i * 30, mmr3: 1400 }));
  news.ranked(state, r, { mode: 2, won: true }, members);
  assert.equal(r.feed.length, 0);
  r.mmr2 = 1580;
  news.ranked(state, r, { mode: 2, won: true }, members);
  const general = r.feed.filter((m) => m.channel === "general");
  assert.ok(general.length >= 1 && r.feed.some((m) => m.channel === "@buddy"));
  for (const m of general) assert.ok(Talk.memberHasRank(members.find((x) => x.name === m.from), "GC2"), m.from);
  const n = r.feed.length;
  news.ranked(state, r, { mode: 2, won: false }, members);
  assert.equal(r.feed.length, n, "once");
});

test("Scene • a loud #general does not push your team chat and your messages out", () => {
  const r = { name: "me", day: "2026-10-01", feed: [] };
  Discord.post(r, "group:stack", "welcome", "Anna");
  Discord.post(r, "@Anna", "hey", "Anna");
  for (let i = 0; i < 900; i++) Discord.post(r, i % 3 ? "general" : "rlcs:general", "line " + i, "Bob");
  assert.equal(r.feed.length, 320);
  assert.ok(r.feed.some((m) => m.channel === "group:stack") && r.feed.some((m) => m.channel === "@Anna"));
  assert.equal(r.feed.find((m) => m.channel === "general").text, "line 899", "the newest stays");
});

test("Scene • logic: no roster change in the middle of a cup by a chat button; the newest contact is kept", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(2);
  const r = lab.scene();
  r.dilemma = { mate: "mirow", mateMmr: 1500 };
  r.entries.x = { event: { id: "x", title: "Cup", start: r.day, end: r.day, official: true }, rounds: [{}], roster: [] };
  assert.equal((await lab.act("discord", { type: "resolveOutgrow", choice: "peaceful" })).ok, false);
  assert.equal(r.stack.includes("mirow"), true);
  delete r.entries.x;
  assert.equal((await lab.act("discord", { type: "resolveOutgrow", choice: "peaceful" })).ok, true);
  r.contacts = [...Array(40)].map((_, i) => ({ name: "c" + i, mmr: 1500 }));
  Discord.onMatchDiscover(r, { teammateName: "brand new", teammateMmr: 1500, won: true });
  assert.ok(r.contacts.some((c) => c.name === "brand new") && r.contacts.length === 40);
  lab.stop();
});
