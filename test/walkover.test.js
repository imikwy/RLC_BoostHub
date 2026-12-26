"use strict";

/** A match against a team without players must not stop the calendar (Kill-You, issue 70). */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");

/** the game's own way through a day, with the place where it breaks */
const ENGINE = `
  function teamById(s, id) { return s.teams.find(function (t) { return t.id === id; }) || (s.nations || []).find(function (t) { return t.id === id; }) || null; }
  function playerById(s, id) { return s.players.find(function (p) { return p.id === id; }) || null; }
  function lineupFor(s, t, f) { return t ? t.playerIds.slice(0, 3) : []; }
  function simulateFixture(s, f) {
    if (f.played) return;
    f.homeWins = 3; f.awayWins = 1; f.homeGoals = 9; f.awayGoals = 1;
    [f.homeId, f.awayId].forEach(function (id) { var l = lineupFor(s, teamById(s, id), f); playerById(s, l[l.length - 1]).season.goals++; f.scorerIds.push(l[l.length - 1]); });
    f.played = true;
  }
  function processDueFixtures(s) {
    var mine = null;
    s.fixtures.forEach(function (f) {
      if (f.played || f.date > s.currentDate) return;
      if (f.homeId === s.userTeamId || f.awayId === s.userTeamId) mine = mine || f; else simulateFixture(s, f);
    });
    return mine;
  }
  function advance(s) { var f = processDueFixtures(s); return f ? { stopped: "matchday", fixtureId: f.id } : { stopped: "day" }; }
`;
function game(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-walkover-"));
  const box = vm.createContext({ state: null });
  vm.runInContext(ENGINE, box);
  const league = (code, v) => {
    box.__v = v;
    return vm.runInContext(code, box);
  };
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.3.0", gameVersion: "0.2.0-beta.38", dataDir: base, logger, pluginDirs: [] });
  new GameAdapter({ kernel, scopes: { main: (c, v) => ((box.__v = v), vm.runInContext(c, box)), league }, engine: { advance: league("advance") }, logger: logger.child("game") }).attach();
  t.after(() => {
    kernel.stop();
    fs.rmSync(base, { recursive: true, force: true });
  });
  return { league, logger, advance: (s) => league("processDueFixtures")(s) };
}
const fx = (id, homeId, awayId, o = {}) => ({ id, homeId, awayId, date: "2026-11-20", bestOf: 5, played: false, games: [], scorerIds: [], assistIds: [], homeWins: 0, awayWins: 0, homeGoals: 0, awayGoals: 0, ...o });
function world() {
  const players = [], team = (id) => {
    const ids = [1, 2, 3].map((n) => id * 10 + n);
    for (const p of ids) players.push({ id: p, season: { goals: 0 } });
    return { id, playerIds: ids };
  };
  return { currentDate: "2026-11-20", userTeamId: 1, teams: [team(1), team(2), team(3), { id: 4, playerIds: [] }], nations: [team(900)], players, fixtures: [] };
}

test("walkover: a team that is gone or has nobody loses without a game, and the day goes on", (t) => {
  const g = game(t), s = world();
  // the second one as a day left it that broke off in the middle, again and again
  s.fixtures = [fx(1, 2, 238), fx(2, 4, 3, { homeWins: 1, homeGoals: 4, scorerIds: [null, null], games: [{}] }), fx(3, 2, 3)];
  assert.equal(g.advance(s), null);
  const [a, b, c] = s.fixtures;
  assert.deepEqual([a.played, a.walkover, a.homeWins, a.awayWins, a.games.length], [true, true, 3, 0, 0]);
  assert.deepEqual([b.played, b.walkover, b.homeWins, b.awayWins, b.homeGoals, b.scorerIds.length], [true, true, 0, 3, 0, 0]);
  assert.deepEqual([c.played, c.walkover, c.homeGoals], [true, undefined, 9], "a normal match is played as always");
  assert.equal(s.players.reduce((n, p) => n + p.season.goals, 0), 2, "nobody gets goals for a match without a game");
});

test("walkover: your own match against nobody is not offered, matches to come and national teams stay", (t) => {
  const g = game(t), s = world();
  s.fixtures = [fx(1, 238, 1, { bestOf: 7 }), fx(2, 1, 238, { date: "2026-11-21" }), fx(3, 900, 2)];
  assert.equal(g.advance(s), null, "nothing to play today");
  assert.deepEqual([s.fixtures[0].awayWins, s.fixtures[0].homeWins, s.fixtures[0].userPlayed], [4, 0, false]);
  assert.equal(s.fixtures[1].played, false);
  assert.equal(s.fixtures[2].walkover, undefined);
  s.fixtures.push(fx(4, 1, 2));
  assert.equal(g.advance(s).id, 4, "a real match waits for you");
});

test("walkover: two teams without players do not stop the day either", (t) => {
  const g = game(t), s = world();
  s.fixtures = [fx(1, 238, 4)];
  assert.equal(g.advance(s), null);
  assert.equal(s.fixtures[0].played, true);
});
