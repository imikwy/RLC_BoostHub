"use strict";

// Editor: players, teams and the user's money changed inside the game's limits, the way the game keeps them.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { validateManifest } = require("../core/kernel/manifest");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const E = require("../core/plugins/editor/logic");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "editor");

test("editor: the manifest is valid, no sharp s; values stay inside the game's limits", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  assert.deepEqual(validateManifest(raw).errors, []);
  for (const f of fs.readdirSync(PLUGIN_DIR)) assert.ok(!fs.readFileSync(path.join(PLUGIN_DIR, f), "utf8").includes("ß"), f);
  assert.equal(E.valueFor("player", "rating", 120), 99);
  assert.equal(E.valueFor("player", "rating", 120, { manager: true }), 95, "a manager's players top out at 95, like in the game");
  assert.equal(E.valueFor("player", "rating", 12), 40);
  assert.equal(E.valueFor("player", "form", 9), 5);
  assert.equal(E.valueFor("player", "age", 15.6), 16);
  assert.equal(E.valueFor("player", "morale", 55.4), 55);
  assert.equal(E.valueFor("player", "salary", 5), null, "only the fields it knows");
  assert.equal(E.valueFor("player", "rating", "x"), null);
  assert.equal(E.valueFor("team", "budget", -5), 0);
  assert.equal(E.valueFor("wallet", "balance", 250000), 250000);
  // the rating the way the game keeps it
  const npc = { rating: 70, ratingExact: 70.4, potential: 72 };
  E.applyPlayer(npc, "rating", 80);
  assert.deepEqual([npc.rating, npc.ratingExact, npc.potential], [80, 80, 80], "the potential never below the rating");
  assert.deepEqual(E.search([{ name: "Šedou", rating: 73 }, { name: "syracks", rating: 76 }, { name: "Old", rating: 90, retired: true }], "SE").map((p) => p.name), ["Šedou"], "accents and case ignored, retired players left out");
  assert.deepEqual(E.search([{ name: "abc", rating: 60 }, { name: "xab", rating: 90 }, { name: "abz", rating: 70 }], "ab").map((p) => p.name), ["abz", "abc", "xab"], "names that start with it first, the better first");
  E.applyPlayer(npc, "potential", 60);
  assert.equal(npc.potential, 80);
  const me = { isUser: true, rating: 74, strengthProgress: 0.6, potential: 74 };
  E.applyPlayer(me, "rating", 90);
  assert.equal(me.rating, 90);
  assert.equal(me.strengthProgress, 0, "the half-earned point starts over");
});

test("editor: the actions change the career and save it", async () => {
  const state = {
    mode: "player",
    currentDate: "2026-02-10",
    userPlayerId: 1,
    userTeamId: 10,
    wallet: { balance: 1000 },
    teams: [
      { id: 10, name: "GHT", abbrev: "GHT", playerIds: [1, 2], budget: 50000, followers: 100 },
      { id: 20, name: "KC", abbrev: "KC", playerIds: [3], budget: 90000, followers: 200 },
    ],
    players: [
      { id: 1, name: "ikwy", isUser: true, teamId: 10, rating: 74, potential: 74, age: 22, form: 0, morale: 70, followers: 500 },
      { id: 2, name: "Hyderr", teamId: 10, rating: 74, ratingExact: 74.6, potential: 78, age: 22, form: 1, morale: 90, followers: 7000 },
      { id: 3, name: "juicy", teamId: 20, rating: 88, ratingExact: 88, potential: 90, age: 21, form: 0, morale: 80, followers: 200000 },
      { id: 4, name: "FA", teamId: -1, rating: 70, potential: 75, age: 19, form: 0, morale: 60, followers: 50 },
    ],
  };
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-editor-"));
  fs.cpSync(PLUGIN_DIR, path.join(base, "builtin", "editor"), { recursive: true });
  // the limits of names and tags are "My world"'s: a file of World plus the editor reads
  fs.cpSync(path.join(PLUGIN_DIR, "..", "world-plus", "lib"), path.join(base, "builtin", "world-plus", "lib"), { recursive: true });
  const kernel = new Kernel({ coreVersion: "0.2.0-beta.22", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger: new Logger({ console: false }), pluginDirs: [{ path: path.join(base, "builtin"), source: "builtin" }] });
  let saves = 0;
  kernel.game = { state: () => state, careerType: (s) => (s ? (s.mode === "player" ? "player" : "manager") : null), save: () => (saves++, true), scopeGet: () => undefined, scopeSet: () => {}, scopes: {} };
  kernel.start();
  assert.equal(kernel.plugins.get("editor").status, "active", kernel.plugins.get("editor").problems.join("; "));
  const inv = (a, q) => kernel.invoke("editor", a, q);
  const t = await inv("teams");
  assert.deepEqual(t.teams.map((x) => x.name), ["GHT", "KC"]);
  assert.equal(t.own, 10);
  assert.equal(t.free, 1);
  assert.equal(t.wallet, 1000);
  assert.equal(t.user.name, "ikwy");
  const pl = await inv("players", { teamId: 10 });
  assert.deepEqual(pl.players.map((p) => p.name), ["ikwy", "Hyderr"], "the user first");
  assert.equal((await inv("players", { teamId: -1 })).players[0].name, "FA");
  // the search over every team: case and accents ignored, names that start with it first, with the team
  const found = await inv("search", { q: "U" });
  assert.deepEqual(found.players.map((p) => p.name), ["juicy", "Hyderr"].filter((n) => n.toLowerCase().includes("u")));
  assert.equal(found.players[0].team, "KC");
  assert.equal((await inv("search", { q: "fa" })).players[0].team, null, "a free agent has no team");
  assert.deepEqual((await inv("search", { q: "  " })).players, []);
  let r = await inv("set", { kind: "player", id: 3, field: "rating", value: 97 });
  assert.equal(r.player.rating, 97);
  assert.equal(state.players[2].ratingExact, 97);
  assert.equal(state.players[2].potential, 97);
  r = await inv("set", { kind: "player", id: 1, field: "age", value: 18 });
  assert.equal(state.players[0].age, 18);
  r = await inv("set", { kind: "team", id: 20, field: "budget", value: 2500000 });
  assert.equal(state.teams[1].budget, 2500000);
  r = await inv("set", { kind: "wallet", value: 99999 });
  assert.equal(state.wallet.balance, 99999);
  // chemistry with a team-mate: the relations both ways in the shared career, what every plugin reads
  assert.deepEqual(t.mates.map((m) => [m.name, m.chem]), [["Hyderr", 0]], "only the user's team-mates");
  kernel.career.relate(1, 2, 30, "test");
  kernel.career.relate(2, 1, 10, "test");
  r = await inv("set", { kind: "chem", id: 2, field: "chemistry", value: 75 });
  assert.equal(r.ok, true);
  assert.equal(r.mate.chem, 75);
  assert.deepEqual([kernel.career.score(1, 2), kernel.career.score(2, 1)], [85, 65], "both sides moved, the gap kept");
  assert.equal(kernel.career.relation(2, 1).why[0].why, "editor: set by hand");
  assert.equal((await inv("teams")).mates[0].chem, 75, "read back as the editor shows it");
  r = await inv("set", { kind: "chem", id: 2, field: "chemistry", value: -400 });
  assert.equal(r.mate.chem, -100, "clamped to the range");
  assert.equal((await inv("set", { kind: "chem", id: 3, field: "chemistry", value: 50 })).ok, false, "a player of another team is no mate");
  assert.equal((await inv("set", { kind: "chem", id: 1, field: "chemistry", value: 50 })).ok, false, "not with himself");
  assert.equal(saves, 6, "every change saved");

  assert.equal((await inv("set", { kind: "player", id: 99, field: "rating", value: 80 })).ok, false);
  assert.equal((await inv("set", { kind: "player", id: 2, field: "salary", value: 80 })).ok, false);
  // another player's ranked MMR is ranked's: without that plugin there is nothing to show and nothing to set
  assert.equal(pl.players[1].ranked, null);
  assert.equal((await inv("set", { kind: "player", id: 2, field: "mmr2", value: 1255 })).ok, false);
  const asked = [];
  kernel.services.provide("ranked", "test", {
    playerMmrs: (id) => (id === 1 ? null : { 1: { mmr: 900, tier: 12, div: 1 }, 2: { mmr: 1100, tier: 15, div: 2 }, 3: { mmr: 1000, tier: 14, div: 1 } }),
    setPlayerMmr: (id, mode, mmr) => (asked.push([id, mode, mmr]), { mmr, tier: 17, div: 1 }),
  });
  assert.equal((await inv("players", { teamId: 10 })).players[1].ranked[2].mmr, 1100, "his MMR comes with the player");
  assert.equal((await inv("players", { teamId: 10 })).players[0].ranked, null, "your own is the Ranked card's");
  r = await inv("set", { kind: "player", id: 2, field: "mmr2", value: 1255 });
  assert.equal(r.ok, true);
  assert.deepEqual(asked, [[2, 2, 1255]]);
  assert.equal(r.player.id, 2);
  assert.equal(saves, 7, "saved like every change");
  assert.equal((await inv("set", { kind: "player", id: 1, field: "mmr2", value: 1255 })).ok, false, "never the user's this way");
  assert.equal((await inv("set", { kind: "player", id: 2, field: "mmr4", value: 1255 })).ok, false, "no such mode");
  kernel.settings.set("editor", "enabled", false);
  await assert.rejects(() => inv("teams"), /editor:career/);
  kernel.stop();
});

test("editor: chemistry with a team-mate stays inside -100..100 and keeps each side's view", () => {
  assert.equal(E.valueFor("chem", "chemistry", 150), 100);
  assert.equal(E.valueFor("chem", "chemistry", -180), -100);
  assert.equal(E.valueFor("chem", "chemistry", 33.6), 34);
  assert.equal(E.valueFor("chem", "chemistry", "x"), null);
  assert.equal(E.valueFor("chem", "rating", 50), null, "only the chemistry");
  assert.equal(E.chemistry(30, 10), 20);
  // both sides move by the same amount: the gap between what each one thinks stays
  assert.deepEqual(E.chemSplit(30, 10, 50), [60, 40]);
  assert.deepEqual(E.chemSplit(0, 0, -40), [-40, -40]);
  // a side at its limit: the other takes the rest, the average is still the target
  for (const [a, b, want] of [[100, 0, 100], [100, -100, -100], [-100, 100, 100], [90, -20, 80], [10.1, 0, 50], [-35.3, 60, -99], [undefined, null, 25]]) {
    const [na, nb] = E.chemSplit(a, b, want);
    assert.ok(na >= -100 && na <= 100 && nb >= -100 && nb <= 100, `${a}/${b} -> ${want}`);
    assert.equal(E.chemistry(na, nb), want, `${a}/${b} -> ${want}: ${na}/${nb}`);
  }
  // the user's team-mates: his club, not him, not retired; none without a club or a player of his own
  const players = [
    { id: 1, isUser: true, teamId: 10 },
    { id: 2, teamId: 10 },
    { id: 3, teamId: 10, retired: true },
    { id: 4, teamId: 20 },
    { id: 5, teamId: -1 },
  ];
  assert.deepEqual(E.matesOf({ userPlayerId: 1, players }).map((p) => p.id), [2]);
  assert.deepEqual(E.matesOf({ userPlayerId: 1, players: [{ id: 1, teamId: -1 }, { id: 5, teamId: -1 }] }), [], "a free agent has no mates");
  assert.deepEqual(E.matesOf({ players }), [], "a manager career has no player of the user's own");
});

test("editor: an empty field changes nothing", () => {
  const { valueFor } = require("../core/plugins/editor/logic");
  for (const v of ["", "  ", null, undefined]) assert.equal(valueFor("player", "rating", v), null);
  assert.equal(valueFor("player", "morale", 0), 0);
  assert.equal(valueFor("player", "rating", "88"), 88);
});
