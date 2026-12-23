"use strict";

/** Road to Pro 2.0, the audit: the 600 teams, ranks and ratings, saves from before 2.0, words. */

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const World = road("world"), Career = road("career"), Circuit = road("circuit"), Power = road("power"), Words = road("words"), Pool = road("extended-pool");

const people = async (lab) => (await lab.view()).scene.members;
/** what version 1 of the plugin kept: no scene, only the clubs' side */
const old = (over = {}) => ({ active: true, teamId: null, since: "2026-10-01", invite: null, trial: null, offer: null, cool: {}, history: [], signed: null, seq: 3, ...over });
const box = (state) => state.rlcCore.plugins["road-to-pro"];
const put = (state, d) => (box(state).data ? (box(state).data = d) : (state.rlcCore.plugins["road-to-pro"] = d));

test("Audit pool • a career from before 2.0 lives on: every day runs and an old offer ends", async () => {
  const from = await Lab.start();
  const json = JSON.parse(JSON.stringify(from.state()));
  from.stop();
  const club = json.teams.find((t) => t.name === "Kestrel");
  put(json, old({ teamId: json.userTeamId, offer: { id: 7, clubId: club.id, club: club.name, role: "squad", wage: 500, seasons: 2, date: "2026-10-01", expires: "2026-10-04" } }));
  const lab = Lab.boot(Lab.fakeGame(json), {});
  const v = await lab.view();
  assert.ok(v.scene.mmr2 > 0, "the page knows your rating at once");
  lab.advance(8);
  assert.equal(lab.scene().processedDay, lab.state().currentDate);
  assert.equal(lab.data().offer, null);
  lab.stop();
});

test("Audit pool • a scene that a test build left without its lists is repaired", () => {
  const r = { roadRevision: 5, name: "me", entries: {}, archive: [], six: { wins: 2, losses: 1, history: [{ players: [{ isUser: true, name: "me" }, { name: "Al" }] }] } };
  Career.migrate(r);
  assert.deepEqual(r.completed, {});
  assert.equal(r.six.totalPlayed, 3);
  assert.deepEqual(r.met, { Al: 1 });
  Career.migrate(r);
  assert.deepEqual(r.met, { Al: 1 }, "once is enough");
  Career.expire(r, "2026-10-10");
});

test("Audit pool • a friend from an imported team leaves his team as it is", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  const r = lab.scene(), before = await people(lab);
  const team = r.world.extendedTeams.find((t) => t.region === "eu" && t.players.every((p) => before.some((m) => m.name === p.name && m.club === (t.signedOrg || t.name))));
  const n = r.world.extendedTeams.length;
  await lab.act("discord", { type: "addFriend", name: team.players[0].name });
  lab.advance(1);
  const after = await people(lab);
  assert.equal(lab.scene().world.extendedTeams.length, n);
  for (const p of team.players) assert.equal(after.find((m) => m.name === p.name)?.club, team.signedOrg || team.name, p.name);
  lab.stop();
});

test("Audit pool • stacks of the community are three people of one region under a name of their own", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  const all = await people(lab), teams = new Map();
  for (const m of all) if (m.stackName && !m.club) teams.set(m.stackName, [...(teams.get(m.stackName) || []), m]);
  const clubs = new Set(all.map((m) => m.club).filter(Boolean));
  assert.ok(teams.size > 30, "stacks: " + teams.size);
  for (const [name, list] of teams) {
    assert.equal(list.length, 3, name);
    assert.equal(new Set(list.map((m) => m.region)).size, 1, name);
    assert.equal(clubs.has(name), false, name);
  }
  lab.stop();
});

test("Audit pool • 600 different teams in every region, over a year and a half", () => {
  const clubs = ["Northgate", "Kestrel", "Atlas Union"].map((name, i) => ({ id: i + 1, name, region: "eu", playerIds: [] }));
  const { teams } = Pool.buildDeduplicatedPool({ teams: clubs, players: [] }, "eu");
  const r = { since: "2026-10-01", day: "2026-10-01", region: "EU", world: { extendedTeams: teams }, worldWeek: -1 };
  for (let week = 0; week < 78; week++) {
    r.day = road("logic").addDays("2026-10-01", week * 7);
    World.tickWorld(r, { teams: clubs, players: [] }, () => {});
  }
  for (const reg of World.REGIONS) {
    const names = r.world[reg].names.map((n) => n.toLowerCase());
    assert.equal(names.length, 600);
    assert.equal(new Set(names).size, 600, reg);
    const imported = new Set(teams.map((t) => t.name.toLowerCase()));
    assert.equal(names.filter((n, i) => i >= r.world[reg].clubs.length && imported.has(n)).length, 0, reg + ": a generated team took an imported name");
  }
});

test("Audit pool • everybody plays for one team only in a cup", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(2);
  const r = lab.scene(), all = await people(lab);
  const events = World.generateCalendar(r, lab.state().currentDate).filter((e) => e.mode > 1 && e.tier !== "S").slice(0, 6);
  assert.ok(events.length > 2);
  for (const e of events) {
    const names = Circuit.start(r, e, null, e.region || "EU", all).teams.flatMap((t) => (t.roster || []).map((p) => p.name));
    assert.equal(new Set(names).size, names.length, e.title);
  }
  lab.stop();
});

test("Audit pool • the ranks on the page follow a finished RLCS event at once", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(2);
  const r = lab.scene();
  r.teamName = "Audit Five";
  await lab.view();
  assert.equal(r.mates.length, 2);
  r.circuit = { ...(r.circuit || {}), "x:open": { season: r.rlcs.season, mode: 3, kind: "open", split: 1, index: 1, title: "x", end: r.day, points: [{ name: r.teamName, key: "user", region: r.region, place: 1, points: 15, mmr: 1500, core: [...r.mates] }], winner: r.teamName } };
  const v = await lab.view();
  const own = v.scene.teamRanks.of[Power.keyOf(r.region, r.teamName)];
  assert.equal(own[2], 1, "first in points: " + own);
  assert.deepEqual(v.scene.teamRanks.of, Power.ranks(r, v.scene.members).of);
  lab.stop();
});

test("Audit pool • an exact rating stays exact, and opponents count", () => {
  const r = { name: "me" };
  for (let i = 0; i < 12; i++) Career.meet(r, ["Al", "me"]);
  for (let i = 0; i < 50; i++) Career.meet(r, ["other" + i]);
  assert.equal(r.met.Al, 8);
  assert.equal(r.met.me, undefined);
  assert.equal(road("handles").rating({ mmr2: 1500, mmr: 1500 }, r.met.Al).sure, true);
});

test("Audit pool • German is there for what the pages show, written with ss", () => {
  const fs = require("node:fs"), path = require("node:path"), dir = path.join(__dirname, "../core/plugins/road-to-pro");
  for (const x of ["Top 32 in D-Tier or an RLCS Open", "Top 8 in an RLCS Open", "6Mans Rank C", "Idle", "Playing 2v2 Ranked", "Orgless", "Collegiate", "Form a stack first to use Team Group Chat."]) assert.ok(Words.known(x), x);
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".js"))) assert.equal(/ß/.test(fs.readFileSync(path.join(dir, f), "utf8")), false, f);
});
