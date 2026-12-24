// @ts-check
"use strict";
// Editor: what a player is besides his numbers, new and removed players, and whole regions stronger or weaker
// (SUiTRiC and trackscavein., 2026-12-24: teams from OCE, SSA and APAC sweep Worlds).
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../core/plugins/editor/people");
const E = require("../core/plugins/editor/logic");

function career(mode = "player") {
  const teams = [];
  const players = [];
  let id = 0;
  for (const [r, base] of [["eu", 88], ["oce", 78]])
    for (let c = 0; c < 9; c++) {
      const t = { id: teams.length + 1, name: `${r}${c}`, abbrev: `${r}${c}`.toUpperCase(), region: r, playerIds: [], lineup: [], budget: 1, wageBudget: 1 };
      for (let i = 0; i < 4; i++) {
        players.push({ id: ++id, name: `p${id}`, teamId: t.id, nation: r === "eu" ? "France" : "Australia", rating: base - i - c, ratingExact: base - i - c + 0.3, potential: 90, age: 20, absence: null, wage: 100, contractSeasons: 1 });
        t.playerIds.push(id);
      }
      t.lineup = t.playerIds.slice(0, 3);
      teams.push(t);
    }
  players.push({ id: ++id, name: "free", teamId: -1, home: "oce", nation: "Australia", rating: 60, ratingExact: 60, potential: 70, age: 18, absence: null });
  players[0].isUser = true;
  return { mode, currentDate: "2026-11-24", userPlayerId: mode === "player" ? 1 : null, userTeamId: 1, regions: [{ id: "eu", name: "Europe", short: "EU" }, { id: "oce", name: "Oceania", short: "OCE" }], teams, players };
}
const g = {
  max: 7,
  lineup: (s, t) => t.playerIds.filter((x) => !s.players.find((p) => p.id === x).absence).slice(0, 3),
  transfer: (s, p, from, to, seasons) => {
    if (from) (from.playerIds = from.playerIds.filter((x) => x !== p.id)), (from.lineup = from.lineup.filter((x) => x !== p.id));
    p.teamId = to ? to.id : -1;
    if (to) to.playerIds.push(p.id), (p.contractSeasons = seasons);
  },
  make: (s, o) => ({ id: o.id, name: o.name, teamId: o.teamId, age: o.age, rating: o.rating, ratingExact: o.rating, potential: o.rating + 3, nation: "France", absence: null, retired: false }),
  wageFor: () => 500,
};
const numbers = (s) => s.players.map((p) => [p.id, p.rating, p.ratingExact, p.potential]);

test("a region weaker and back to 0: every player is exactly as before, also those the limits cut off", () => {
  const s = career();
  const data = {};
  const before = numbers(s);
  const r = P.shiftRegion(s, data, "oce", -30);
  assert.equal(r.ok, true);
  assert.equal(r.count, 37, "nine clubs of four and the free agent from there");
  assert.ok(s.players.filter((p) => p.teamId > 9).every((p) => p.rating >= 40 && p.rating <= 49));
  assert.deepEqual(numbers(s).slice(0, 36), before.slice(0, 36), "Europe is untouched");
  P.shiftRegion(s, data, "oce", -10);
  P.shiftRegion(s, data, "oce", 25);
  assert.ok(s.players.every((p) => p.rating <= 99 && p.potential <= 99 && p.potential >= p.rating));
  P.shiftRegion(s, data, "oce", 0);
  assert.deepEqual(numbers(s), before);
  assert.deepEqual(data.regions.by, {});
});

test("what a player learned meanwhile stays when the region goes back", () => {
  const s = career();
  const data = {};
  const p = s.players[40];
  const was = p.ratingExact;
  P.shiftRegion(s, data, "oce", -8);
  p.ratingExact += 2;
  p.rating = Math.round(p.ratingExact);
  P.shiftRegion(s, data, "oce", 0);
  assert.ok(Math.abs(p.ratingExact - (was + 2)) < 1e-9);
});

test("your own player and one changed by hand are left alone", () => {
  const s = career();
  const data = {};
  P.shiftRegion(s, data, "eu", -10);
  assert.equal(s.players[0].rating, 88, "the user's own player");
  const p = s.players[5];
  E.applyPlayer(p, "rating", 91);
  P.byHand(data, p);
  P.shiftRegion(s, data, "eu", -20);
  P.shiftRegion(s, data, "eu", 0);
  assert.equal(p.rating, 91);
  P.shiftRegion(s, data, "eu", -5);
  assert.equal(p.rating, 86, "from 0 on he belongs to the region again");
});

test("a player who moves to another region meanwhile is himself again when his old one is back at 0", () => {
  const s = career();
  const data = {};
  const p = s.players[40]; // from Oceania
  const was = [p.rating, p.ratingExact, p.potential];
  P.shiftRegion(s, data, "oce", -15);
  g.transfer(s, p, s.teams.find((t) => t.id === p.teamId), s.teams[2], 2);
  P.shiftRegion(s, data, "eu", 5);
  assert.equal(p.rating, was[0] - 15, "Europe does not move him on top of it");
  P.shiftRegion(s, data, "oce", 0);
  assert.deepEqual([p.rating, p.ratingExact, p.potential], was);
});

test("a talent the game makes later is as weak as his region", () => {
  const s = career();
  const data = {};
  P.shiftRegion(s, data, "oce", -10);
  s.players.push({ id: 900, name: "kid", teamId: -1, home: "oce", rating: 70, ratingExact: 70, potential: 88 }, { id: 901, name: "kid2", teamId: -1, home: "eu", rating: 70, ratingExact: 70, potential: 88 });
  assert.equal(P.newcomers(s, data), 1);
  assert.deepEqual(s.players.slice(-2).map((p) => p.rating), [60, 70]);
  assert.equal(P.newcomers(s, data), 0, "once");
});

test("a manager's players end at 95", () => {
  const s = career("manager");
  P.shiftRegion(s, {}, "eu", 30);
  assert.equal(Math.max(...s.players.map((p) => p.rating)), 95);
});

test("name, nation, role and injury", () => {
  const s = career();
  const ch = (id, what, value) => P.change(s, { id, what, value }, g);
  assert.equal(ch(2, "name", "  Neo  ").player.name, "Neo");
  assert.equal(ch(3, "name", "neo").error, "name-taken");
  assert.equal(ch(3, "name", "  ").error, "name");
  assert.equal(ch(3, "nation", "Atlantis").error, "nation");
  assert.equal(ch(3, "nation", "Australia").player.nation, "Australia");
  assert.equal(ch(3, "role", "sub").player.squadRole, "sub");
  assert.equal("squadRole" in ch(3, "role", "starter").player, false);
  ch(2, "out", 14);
  const p = s.players[1];
  assert.deepEqual([p.absence.until, p.absence.days, P.outFor(s, p)], ["2026-12-08", 14, 14]);
  assert.ok(!s.teams[0].lineup.includes(2), "he does not start while he is out");
  ch(2, "out", 0);
  assert.equal(p.absence, null);
});

test("a new player, taken out again and brought back", () => {
  const s = career();
  const r = P.create(s, { name: "Star", rating: 97, potential: 90, age: 17, nation: "Australia", teamId: 3 }, g);
  assert.equal(r.ok, true, JSON.stringify(r));
  const p = r.player;
  assert.deepEqual([p.teamId, p.rating, p.potential, p.age, p.nation], [3, 97, 97, 17, "Australia"]);
  assert.ok(s.teams[2].playerIds.includes(p.id));
  assert.equal(new Set(s.players.map((x) => x.id)).size, s.players.length);
  assert.equal(P.create(s, { name: "star", teamId: -1 }, g).error, "name-taken");
  assert.equal(P.remove(s, 1, g).error, "own");
  assert.equal(P.remove(s, p.id, g).ok, true);
  assert.ok(p.retired && !s.teams[2].playerIds.includes(p.id));
  assert.deepEqual(P.removed(s).map((x) => x.name), ["Star"]);
  assert.equal(P.back(s, p.id).ok, true);
  assert.deepEqual([p.retired, p.teamId, P.removed(s).length], [false, -1, 0]);
});

test("more numbers: wage, contract, what he has done; the trust of the coach", () => {
  const p = { rating: 70, potential: 80, season: { goals: 3 }, isUser: true };
  assert.equal(E.valueFor("player", "season.goals", 12), 12);
  assert.equal(E.valueFor("player", "season.__proto__", 12), null);
  E.applyPlayer(p, "season.goals", 12);
  E.applyPlayer(p, "career.wins", 4);
  E.applyPlayer(p, "xp", 710);
  assert.deepEqual([p.season.goals, p.career.wins, p.strengthProgress], [12, 4, 0.71]);
  assert.equal(E.valueFor("player", "contractSeasons", 9), 6);
  assert.equal(E.valueFor("career", "trust", 130), 100);
  assert.equal(E.valueFor("career", "sacked", 1), null);
});
