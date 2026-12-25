"use strict";

// Whose titles go to Rocket League: everybody on the pitch, not only the squads of the two clubs. In drafted events
// (Mixed Duos) a club only carries players of other clubs: they stood on the scoreboard without a title (Super Shad).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { objectTarget } = require("../core/kernel/hooks");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "titles");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** the parts of the game's engine the titles plugin uses, with their contract; a title here is { k, id, text } */
function engineOf() {
  const describe = (t) => (t ? { key: "id:" + t.id, id: t.id, text: t.text || "", display: t.text || t.id, kind: t.k, year: 2026 } : null);
  const T = {
    TIER: { worlds_contender: 8, contender: 2 },
    KINDS: {},
    keyOf: (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, ""),
    describe,
    best: (p) => describe(((p && p.titles) || [])[0]),
    choices: (p) => ((p && p.titles) || []).map(describe),
    chosen: (p) => T.best(p),
    give: () => false,
    seasonYear: () => 2026,
  };
  const playerById = (s, id) => s.players.find((p) => p.id === id) || null;
  const league = {
    playerById,
    teamById: (s, id) => s.teams.find((t) => t.id === id) || null,
    // like the game's: a kickoff match plays its own line-ups, any other the club's first three
    lineupFor: (s, team, fx) => (fx.lineups && fx.lineups[team.id] ? fx.lineups[team.id].slice() : team.playerIds.slice(0, 3)),
    finishDuel: (s) => s,
  };
  const engine = {
    bestTitle: (p) => T.best(p),
    matchTitleLines: (s, ids) => {
      const out = [];
      for (const id of new Set(ids)) {
        const p = playerById(s, id);
        const t = p && T.chosen(p);
        if (t) out.push(`${p.isUser ? "@you" : T.keyOf(p.name)}\t${t.id}\t${t.text}`);
      }
      return out;
    },
  };
  return { T, league, engine };
}

const title = (id, text) => [{ k: "contender", id, text }];

/** Mixed Duos as in the report: Shad and Daniel for the user's club, pulseak and CHEESE. under another club's name */
function career() {
  const squad = (from, n, teamId) => Array.from({ length: n }, (_, i) => ({ id: from + i, name: `P${from + i}`, teamId, titles: title("RLCS_2026_Contender", "RLCS 2026 Contender") }));
  return {
    mode: "player",
    season: 2,
    currentDate: "2027-03-01",
    events: [],
    userTeamId: 1,
    userPlayerId: 10,
    pendingMatch: null,
    teams: [
      { id: 1, name: "Home", playerIds: [10, 11, 12, 13, 14, 15, 16, 17] },
      { id: 2, name: "Levitate Esports Club", playerIds: [20, 21, 22, 23, 24, 25, 26, 27] },
      { id: 3, name: "Elsewhere", playerIds: [30, 31, 32, 33] },
    ],
    players: [
      { id: 10, name: "Shad", teamId: 1, isUser: true, titles: title("RLCS_2026_Contender", "RLCS 2027 Contender") },
      ...squad(11, 7, 1),
      ...squad(20, 8, 2),
      { id: 30, name: "Daniel", teamId: 3, titles: title("RLCS_2026_Challenger", "RLCS 2026 Challenger") },
      { id: 31, name: "pulseak", teamId: 3, titles: title("RLCS_2024_Challenger", "") },
      { id: 32, name: "CHEESE.", teamId: 3, titles: title("RLCS_2026_World_Championship_Contender", "RLCS 2026 World Championship Contender") },
      { id: 33, name: "Nobody", teamId: 3, titles: [] },
    ],
    fixtures: [
      { id: 7, homeId: 1, awayId: 2, played: false, lineups: { 1: [10, 30], 2: [31, 32] } },
      { id: 8, homeId: 1, awayId: 2, played: false },
    ],
  };
}

function hub(t, state) {
  const { T, league, engine } = engineOf();
  const scopes = { titles: T, league, main: { engine } };
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-titles-p-"));
  fs.cpSync(PLUGIN_DIR, path.join(base, "builtin", "titles"), { recursive: true });
  const kernel = new Kernel({
    coreVersion: "0.1.0",
    gameVersion: "0.2.0-beta.38",
    dataDir: path.join(base, "data"),
    logger: new Logger({ console: false }),
    pluginDirs: [{ path: path.join(base, "builtin"), source: "builtin" }],
  });
  kernel.game = {
    state: () => state,
    careerType: () => "player",
    save: () => true,
    scopeGet: (sc, n) => scopes[sc] && scopes[sc][n],
    scopeSet: (sc, n, v) => (scopes[sc][n] = v),
    scopes,
  };
  for (const sc of Object.keys(scopes)) kernel.addHookResolver(sc, (n) => (typeof scopes[sc][n] === "function" ? objectTarget(scopes[sc], n) : null));
  kernel.addHookResolver("engine", (n) => (typeof engine[n] === "function" ? objectTarget(engine, n) : null));
  kernel.start();
  t.after(() => kernel.stop());
  assert.equal(kernel.plugins.get("titles").status, "active");
  const sent = [];
  kernel.services.provide("bm-plugin", "test", { send: (cmd, payload) => sent.push({ cmd, payload }) });
  /** as the game starts a match (main.js playMatch): the titles are written first, then the match is the pending one */
  const start = (id) => {
    kernel.events.emit("game:match-starting", { state, args: [id, false] });
    const fx = state.fixtures.find((f) => f.id === id);
    const squads = [fx.homeId, fx.awayId].flatMap((x) => league.teamById(state, x).playerIds);
    const lines = engine.matchTitleLines({ ...state, locker: null }, [...squads, state.userPlayerId]);
    state.pendingMatch = id;
    return lines;
  };
  return { kernel, engine, sent, start };
}

test("titles: a drafted 2v2: the players on the pitch wear theirs, whatever club carries them", async (t) => {
  const state = career();
  const { sent, start } = hub(t, state);
  const lines = start(7);
  assert.ok(lines.includes("daniel\tRLCS_2026_Challenger\tRLCS 2026 Challenger"));
  assert.ok(lines.includes("pulseak\tRLCS_2024_Challenger\t"));
  assert.ok(lines.includes("cheese\tRLCS_2026_World_Championship_Contender\tRLCS 2026 World Championship Contender"));
  assert.equal(new Set(lines.map((l) => l.split("\t")[0])).size, lines.length, "nobody twice");
  assert.ok(lines.includes("p20\tRLCS_2026_Contender\tRLCS 2026 Contender"), "the squads keep their lines");

  await wait(400);
  const fx = sent.filter((x) => x.cmd === "title-fx").pop().payload;
  const keys = fx.list.map((x) => x.key);
  assert.ok(lines.length > 16 && fx.list.length === 16, "more titles than our plugin takes");
  assert.equal(keys[0], "@you");
  assert.deepEqual(keys.slice(1, 4).sort(), ["cheese", "daniel", "pulseak"], "the pitch goes first: nobody of it is cut off");
  assert.equal(fx.match, 7, "for this match: sent again when Rocket League restarts for it");
});

test("titles: a normal match, no match and our own questions get what they got before", (t) => {
  const state = career();
  const { kernel, engine, start } = hub(t, state);
  const ask = [...state.teams[0].playerIds, ...state.teams[1].playerIds, 10];
  const before = engine.matchTitleLines({ ...state, locker: null }, ask);
  assert.ok(!before.some((l) => /^(daniel|pulseak|cheese)\t/.test(l)), "no match: only who was asked for");
  assert.deepEqual(start(8).slice().sort(), before.slice().sort(), "a club match: the same lines");
  // co-op and the Title page name their players themselves
  state.pendingMatch = 7;
  const own = kernel.services.get("titles").linesFor([30]);
  assert.deepEqual(own.map((l) => l.split("\t")[0]).sort(), ["@you", "daniel"]);
  // a match that is over says nothing about the next one
  state.pendingMatch = null;
  state.fixtures[0].played = true;
  kernel.events.emit("game:match-starting", { state, args: [7] });
  assert.deepEqual(engine.matchTitleLines({ ...state, locker: null }, ask), before);
});

test("titles: a line-up the game cannot tell does not cost the others their titles", (t) => {
  const state = career();
  const { start, kernel } = hub(t, state);
  kernel.game.scopes.league.lineupFor = () => {
    throw new Error("no line-up");
  };
  const lines = start(7); // the fixture's own list then
  assert.ok(lines.some((l) => l.startsWith("cheese\t")) && lines.some((l) => l.startsWith("@you\t")));
  state.pendingMatch = null;
  state.fixtures[1].lineups = null;
  assert.ok(start(8).some((l) => l.startsWith("p20\t")));
});
