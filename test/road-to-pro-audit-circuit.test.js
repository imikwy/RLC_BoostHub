"use strict";

/** Road to Pro 2.0, the audit: one RLCS season for the scene and the career's clubs. */

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const C = road("circuit"), World = road("world"), { addDays } = road("logic");

const PLACES = [1, 2, 4, 4, 6, 6, 8, 8, 12, 12, 12, 12, 16, 16, 16, 16];
const row = (i, over = {}) => ({ key: "EU:club:" + i, clubId: i, name: "c" + i, region: "EU", points: 0, ...over });
const team = (i) => ({ id: i, name: "c" + i, region: "eu", playerIds: [] });
function scene(region = "EU", over = {}) {
  const r = { region, since: "2026-10-01", day: "2026-10-01", world: {}, mmr: 2200, name: "me", teamName: "Mine", stack: ["a", "b"], entries: {}, ...over };
  World.tickWorld(r, { teams: [], players: [] }, () => {});
  return r;
}
const event = (r, kind, index = 0) => C.scheduled(r, r.day).find((e) => e.kind === kind && (e.index || 0) === index && e.mode === 3);
function play(r, e, win = null) {
  const t = C.start(r, e, win ? [{ id: 2 }, { id: 3 }] : null);
  let at = win && C.where(t, e);
  while (at) at = C.next(t, e, win());
  r.day = addDays(e.end, 1);
  C.finish(r, e, t);
  return t;
}

test("Audit circuit • a Major and Worlds end with the career's winner, also when the scene had not seeded that club", () => {
  for (const kind of ["major", "worlds"]) {
    const c = { season: 1, mode: 3, kind, split: kind === "major" ? 1 : undefined, index: kind === "major" ? 1 : 0, title: kind, end: "2027-01-01", winner: "c1", points: PLACES.map((place, i) => row(i + 1, { place })) };
    const r = { region: "EU", day: "2027-10-01", world: {}, rlcs: { season: 1, events: [] }, circuit: { x: c } };
    const ids = [17, ...Array.from({ length: 15 }, (_, i) => i + 1)];
    C.settle(r, { season: 1, teams: Array.from({ length: 17 }, (_, i) => team(i + 1)), events: [{ kind, index: 1, stage: "done", standings: ids.map((teamId, i) => ({ teamId, placement: i + 1 })) }] });
    assert.equal(c.winner, "c17", kind);
    assert.deepEqual(c.points.map((x) => x.place).sort((a, b) => a - b), PLACES, "the places are shared out once");
    assert.equal(new Set(c.points.map((x) => x.key)).size, 16);
  }
});

test("Audit circuit • the Last Chance Qualifier sends the career's four to Worlds, and keeps your own place", () => {
  for (const mine of [false, true]) {
    const points = ["EU", "NA", "SAM", "MENA"].map((region, i) => ({ key: region + ":club:" + (30 + i), clubId: 30 + i, name: "s" + i, region, place: 1, points: 0 }));
    if (mine) points[0] = { key: "user", name: "Mine", region: "EU", place: 1, points: 0 };
    const c = { season: 1, mode: 3, kind: "lcq", index: 0, title: "LCQ", end: "2027-08-09", winner: "s0", points };
    const r = { region: "EU", day: "2027-08-20", world: {}, rlcs: { season: 1, events: [] }, circuit: { x: c } };
    C.settle(r, { season: 1, teams: [1, 2, 3, 4, 5].map(team), events: [{ kind: "lcq", index: 1, stage: "done", standings: [1, 2, 3, 4, 5].map((teamId, i) => ({ teamId, placement: i + 1 })) }] });
    const through = c.points.filter((x) => x.place === 1);
    assert.equal(through.length, 4);
    assert.equal(through.some((x) => x.key === "user"), mine);
    assert.equal(through.filter((x) => x.clubId <= 4).length, mine ? 3 : 4);
  }
});

test("Audit circuit • several Opens that settle on one day all count for the clubs abroad", () => {
  const open = (index) => ({ season: 1, mode: 3, kind: "open", split: 1, index, title: "Open " + index, end: "2026-12-0" + index, winner: "x", points: PLACES.flatMap((place, i) => ["EU", "NA"].map((region) => ({ key: region + ":s" + i, name: region + i, region, place, points: 0 }))) });
  const r = { region: "EU", day: "2027-03-01", world: {}, rlcs: { season: 1, events: [] }, circuit: { a: open(1), b: open(2) } };
  const na = { id: 50, name: "Yank", region: "na", playerIds: [] };
  C.settle(r, { season: 1, teams: [team(1), na], splitRanking: { 1: { 1: 30, 50: 30 } }, events: [1, 2].map((index) => ({ kind: "open", index, stage: "done", standings: [{ teamId: 1, placement: 1 }] })) });
  for (const c of Object.values(r.circuit)) assert.ok(c.points.some((x) => x.clubId === 50), c.title);
  assert.equal(r.rlcs.seen.points[50], 30);
});

test("Audit circuit • with two new mates the old core's points are gone, with one they stay", () => {
  const r = scene();
  for (const i of [1, 2, 3]) play(r, event(r, "open", i), () => true);
  const major = event(r, "major", 1), inIt = () => C.seeds(r, major).some((x) => x.key === "user");
  assert.equal(inIt(), true);
  r.mates = [2, 9];
  assert.equal(inIt(), true, "two of three keep the points");
  r.mates = [8, 9];
  assert.equal(inIt(), false);
  assert.notEqual(C.qualified(r, major), "");
  r.mates = [2];
  assert.equal(inIt(), true, "an incomplete trio is not another team yet");
});

test("Audit circuit • a place at the Major you do not take goes to your region's next team", () => {
  for (const since of ["2026-10-01", "2027-10-01", "2028-10-01"]) {
    const r = scene("EU", { since, day: since });
    for (const i of [1, 2, 3]) play(r, event(r, "open", i), () => true);
    const t = C.start(r, event(r, "major", 1), null), by = {};
    for (const x of t.teams) by[x.region] = (by[x.region] || 0) + 1;
    assert.deepEqual(by, { ...C.SLOTS });
  }
});

test("Audit circuit • clubs keep the strength of their players over the seasons", () => {
  const teams = [], players = [];
  for (let i = 0; i < 16; i++) {
    const ids = [0, 1, 2].map((k) => players.push({ id: i * 3 + k + 1, rating: 90 - i, teamId: i + 1 }) && i * 3 + k + 1);
    teams.push({ id: i + 1, name: "Club " + i, region: "eu", playerIds: ids });
  }
  const state = { teams, players }, r = { since: "2026-10-01", day: "2026-10-01", region: "EU", world: {}, worldWeek: -1 };
  for (let week = 0; week < 104; week++) {
    r.day = addDays("2026-10-01", week * 7);
    if (week === 52) for (const id of teams[0].playerIds) players[id - 1].rating = 62; // the best club sells its team
    World.tickWorld(r, state, () => {});
  }
  const mmr = (id) => r.world.EU.slots[r.world.EU.clubs.findIndex((c) => c.id === id)][0];
  assert.ok(r.world.EU.slots.slice(0, 16).filter((s) => s[0] >= 2500).length <= 1, "not everybody at the cap");
  assert.ok(mmr(2) > mmr(15) + 100, `the best stay better: ${mmr(2)} and ${mmr(15)}`);
  assert.ok(mmr(1) < mmr(8), `and a sold team is weaker: ${mmr(1)}`);
});

test("Audit circuit • a club abroad takes you to its region; back without a club you play there", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  const sign = async (name) => {
    const c = lab.state().teams.find((t) => t.name === name);
    lab.data().offer = { id: 900, clubId: c.id, club: name, role: "starter", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr: 80 };
    assert.equal((await lab.act("sign")).ok, true);
    return c;
  };
  await sign("Northgate");
  const s = lab.state(), to = s.teams.find((t) => t.name === "Mesa Verde");
  s.freeAgency = { from: s.userTeamId, on: s.currentDate, listed: false, offers: [{ id: 1, clubId: to.id, role: "starter", wage: 900, seasons: 2 }] };
  lab.game.run("joinFreeAgentClub(state, 1)");
  lab.advance(1);
  assert.equal(lab.scene().region, "NA");
  const v = await lab.view();
  assert.ok(v.scene.pro.goals.find((g) => g.id === "club").have != null, "the club has a place in its region");
  s.freeAgency = { from: to.id, on: s.currentDate, listed: false, offers: [] };
  assert.equal((await lab.act("goFree")).ok, true);
  const free = await lab.view();
  assert.ok(free.scene.events.length > 0 && free.scene.events.every((e) => e.region === "NA"));
  assert.equal(s.teams.find((t) => t.rlcFreeAgent).region, "na");
  lab.stop();
});
