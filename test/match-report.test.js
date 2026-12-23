"use strict";
// match-report: the title of a report (the user's club, or the winners' names for ranked and showmatches).

const test = require("node:test");
const assert = require("node:assert/strict");

function boot(state, services = {}) {
  const handlers = {};
  const pushed = [];
  const store = {};
  const ctx = {
    log: { info() {}, warn() {}, error() {} },
    events: { on: (n, fn) => (handlers[n] = handlers[n] || []).push(fn) },
    data: { get: () => store, save() {} },
    ui: { push: (ch, m) => pushed.push([ch, m]) },
    settings: { get: () => undefined },
    actions: { register() {} },
    services: { has: (n) => n in services, get: (n) => services[n] },
    game: { state: () => state },
  };
  require("../core/plugins/match-report/main.js")(ctx);
  const report = (r) => {
    handlers["bm:match-report"].forEach((fn) => fn(r));
    return store.reports[0];
  };
  return { report };
}

const career = (fixtures, pendingMatch = null) => ({
  userPlayerId: 1,
  pendingMatch,
  players: [{ id: 1, name: "ikwy", teamId: 10 }],
  teams: [{ id: 10, name: "GHT" }],
  fixtures,
});
const oneVsOne = { team: 0, score: [0, 2], players: [{ name: "ikwy", team: 0, you: true }, { name: "Radosin", team: 1 }], heat: { samples: 1 } };

test("match report: a career match is titled with the user's club", () => {
  const { report } = boot(career([{ id: 5, homeId: 10, awayId: 20 }], 5));
  assert.equal(report({ ...oneVsOne }).career.team, "GHT");
});

test("match report: a showmatch names its winner, also when its fixture already left the career", () => {
  const live = boot(career([{ id: 7, rlcShow: { pid: 9 } }], 7));
  assert.equal(live.report({ ...oneVsOne }).career.team, "Radosin wins!", "one player: wins");
  // rivals takes its fixture out as soon as the series counts; the plugin's report comes a moment later
  let recent = { fixtureId: 7 };
  const gone = boot(career([{ id: 5, homeId: 10, awayId: 20 }]), { rivals: { recentLive: () => recent } });
  assert.equal(gone.report({ ...oneVsOne }).career.team, "Radosin wins!");
  recent = null;
  assert.equal(gone.report({ ...oneVsOne }).career.team, "GHT", "no showmatch just now: the club");
});

test("match report: ranked 2v2 winners share the title", () => {
  const { report } = boot(career([{ id: 8, rlcRanked: { id: "r1" } }], 8));
  const r = { team: 0, score: [3, 1], players: [{ name: "ikwy", team: 0, you: true }, { name: "Zen", team: 0 }, { name: "A", team: 1 }, { name: "B", team: 1 }], heat: { samples: 1 } };
  assert.equal(report(r).career.team, "ikwy / Zen win!");
});

test("match report: the user is known by the career's name when Rocket League does not say who it is", () => {
  const { report } = boot(career([{ id: 8, rlcRanked: { id: "r1" } }], 8));
  const r = report({ team: 0, score: [2, 1], players: [{ name: "[GHT] ikwy", team: 0, bot: false, you: false }, { name: "Zen", team: 0, bot: true, you: false }, { name: "A", team: 1, bot: true, you: false }], heat: { samples: 1 } });
  assert.equal(r.players[0].you, true);
  assert.equal(r.career.team, "ikwy / Zen win!");
  // a bot with the same name is not the user
  const b = report({ team: 0, score: [2, 1], players: [{ name: "ikwy", team: 1, bot: true, you: false }], heat: { samples: 1 } });
  assert.equal(b.players[0].you, false);
});
