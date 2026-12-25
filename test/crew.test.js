"use strict";

// BoostHub crew: the list, who is who in a career, the players it adds, their titles in Rocket League.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { validateManifest } = require("../core/kernel/manifest");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { objectTarget } = require("../core/kernel/hooks");
const C = require("../core/plugins/crew/logic");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "crew");
const DATA = require("../core/plugins/crew/crew.json");

test("crew: the list is read and checked; the manifest is valid; texts without the sharp s", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  assert.deepEqual(validateManifest(raw).errors, []);
  const c = C.read(DATA);
  assert.deepEqual(c.warnings, []);
  assert.ok(c.people.length >= 10);
  assert.ok(c.people.some((x) => x.name === "ikwy" && x.role === "founder"));
  assert.ok(c.people.some((x) => x.name === "quindub" && x.role === "vanguard"));
  assert.ok(["vouvent", "Mr Figg", "Paskii", "patsoniccc", "axalt", "riesxzz", "riptide", "Mercury", "super_shad", "qieson", "jdace", "CN", "mafe", "mintrivis", "Frantickzz", "PaLeRider", "Jalon"].every((n) => c.people.some((x) => x.name === n && x.role === "vanguard")), "the testers");
  for (const k of C.ROLE_KEYS) {
    assert.ok(c.roles[k].tag && c.roles[k].de && c.roles[k].en && /^#[0-9a-f]{6}$/i.test(c.roles[k].color), k);
    assert.ok(C.ICONS[k].startsWith("<svg"), k);
  }
  for (const f of ["plugin.json", "crew.json", "main.js", "ui.js", "logic.js"]) assert.ok(!fs.readFileSync(path.join(PLUGIN_DIR, f), "utf8").includes("ß"), f);
  // a bad entry is skipped with a warning, a person's own tag is kept
  const bad = C.read({ roles: DATA.roles, people: [{ name: "" }, { name: "x", role: "boss" }, { name: "A", role: "vanguard", tag: "Bug Hunter" }, { name: "a", role: "vanguard" }] });
  assert.equal(bad.people.length, 1);
  assert.equal(bad.people[0].tag, "Bug Hunter");
  assert.equal(bad.warnings.length, 3);
  // the tags: "| Developer" for ikwy, the role's for the rest
  assert.equal(C.badge(c.people.find((x) => x.name === "ikwy"), c.roles).tag, "Developer");
  assert.equal(C.badge(c.people.find((x) => x.name === "quindub"), c.roles).tag, "Tester");
  assert.equal(C.badge(c.people.find((x) => x.name === "STA"), c.roles).tag, "RL Career Hub");
  assert.equal(C.badge(c.people.find((x) => x.name === "Milan"), c.roles).tag, "Modder");
});

test("crew: who is who in a career: a marked player, else the same name; nobody twice", () => {
  const c = C.read(DATA);
  const players = [
    { id: 1, name: "ikwy", isUser: true },
    { id: 2, name: "Someone" },
    { id: 3, name: "R1NNIT" },
    { id: 4, name: "renamed", rlcCrew: "quindub" },
    { id: 5, name: "quindub" },
  ];
  const m = C.match(players, c.people);
  assert.equal(m.get(1).name, "ikwy", "the user named ikwy is ikwy");
  assert.equal(m.get(3).name, "r1nnit", "names match without case");
  assert.equal(m.get(4).name, "quindub", "the mark first");
  assert.equal(m.has(5), false, "quindub only once");
  assert.ok(!C.missing(players, c.people).some((x) => ["ikwy", "r1nnit", "quindub"].includes(x.key)));
});

test("crew: PaLeRider is in World plus already: that player is the tester, no second one", () => {
  const c = C.read(DATA), players = [{ id: 7, name: "PaLeRider", teamId: 3 }, { id: 8, name: "jalon", teamId: 4 }];
  const m = C.match(players, c.people);
  assert.deepEqual([m.get(7), m.get(8)].map((x) => C.gameName(x.name, x)), ["PaLeRider | Tester", "Jalon | Tester"]);
  assert.ok(!C.missing(players, c.people).some((x) => ["palerider", "jalon"].includes(x.key)));
});

function boot(state) {
  const look = (s, id) => (s.players || []).find((p) => p && p.id === id) || null;
  const league = {
    playerById: look,
    makePlayer: (rand, used, o) => ({ id: o.id, name: o.name + "?", teamId: o.teamId, age: o.age, rating: o.rating, nation: o.nation, potential: o.rating - 5, followers: 100, form: 0 }),
    usedNamesSet: (s) => new Set(s.players.map((p) => p.name)),
    nationPool: () => ["Germany"],
  };
  const titles = { keyOf: (name) => String(name).toLowerCase() };
  const engine = { matchTitleLines: (s, ids) => ids.map((id) => `${String((look(s, id) || {}).name).toLowerCase()}\tGameTitle\tGAME` ) };
  // the game's bot of a player for Rocket League (main.botCarFor): its name is what Rocket League shows
  const main = { botCarFor: (p, team) => ({ type: "rlbot", team, name: String(p.name), pid: p.id }) };
  const scopes = { league, titles, main };
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-crew-"));
  fs.cpSync(PLUGIN_DIR, path.join(base, "builtin", "crew"), { recursive: true });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger: new Logger({ console: false }), pluginDirs: [{ path: path.join(base, "builtin"), source: "builtin" }] });
  kernel.game = {
    state: () => state,
    careerType: (s) => (s ? (s.mode === "player" ? "player" : "manager") : null),
    save: () => true,
    scopeGet: (sc, n) => scopes[sc] && scopes[sc][n],
    scopeSet: (sc, n, v) => (scopes[sc][n] = v),
    scopes,
  };
  for (const sc of Object.keys(scopes)) kernel.addHookResolver(sc, (n) => (typeof scopes[sc][n] === "function" ? objectTarget(scopes[sc], n) : null));
  kernel.addHookResolver("engine", (n) => (typeof engine[n] === "function" ? objectTarget(engine, n) : null));
  kernel.start();
  return { kernel, engine, main };
}

test("crew: they join a career as free agents once, carry their role in their name in Rocket League (no title), and an icon in the hub", () => {
  const state = { mode: "player", season: 1, currentDate: "2026-01-10", userPlayerId: 1, userTeamId: 10, teams: [{ id: 10, name: "GHT", playerIds: [1] }], players: [{ id: 1, name: "ikwy", isUser: true, teamId: 10, rating: 74 }] };
  const { kernel, engine, main } = boot(state);
  assert.equal(kernel.plugins.get("crew").status, "active", kernel.plugins.get("crew").problems.join("; "));
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  const c = C.read(DATA);
  assert.equal(state.players.length, c.people.length, "everyone but the user (he is ikwy already)");
  assert.equal(state.players.filter((p) => p.name === "ikwy").length, 1, "no second ikwy");
  const sta = state.players.find((p) => p.rlcCrew === "sta");
  assert.equal(sta.name, "STA", "the crew's own name");
  assert.equal(sta.teamId, -1, "a free agent");
  assert.equal(sta.rating, 90);
  assert.ok(sta.potential >= 90 && sta.followers >= 160000);
  assert.ok(state.players.find((p) => p.rlcCrew === "ikwy") == null, "the user is not marked, only matched");
  // a second load adds nobody
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  kernel.events.emit("game:day-advanced", { state });
  assert.equal(state.players.length, c.people.length);
  // no title of ours in Rocket League (anyone can pick a title): the role goes into the bot's name, white
  const quin = state.players.find((p) => p.rlcCrew === "quindub");
  assert.deepEqual(engine.matchTitleLines(state, [1, sta.id, quin.id]), ["ikwy\tGameTitle\tGAME", "sta\tGameTitle\tGAME", "quindub\tGameTitle\tGAME"]);
  assert.equal(main.botCarFor(quin, 1).name, "quindub | Tester");
  assert.equal(main.botCarFor(sta, 1).name, "STA | RL Career Hub");
  assert.equal(main.botCarFor(sta, 1).pid, sta.id, "the game still knows him by id");
  const other = { id: 999, name: "Someone" };
  assert.equal(main.botCarFor(other, 0).name, "Someone", "everyone else as before");
  assert.equal(C.gameName("STA | RL Career Hub", C.read(DATA).people.find((x) => x.key === "sta")), "STA | RL Career Hub", "never twice");
  // the service and the window's data
  const svc = kernel.services.get("crew");
  assert.equal(svc.of(sta.id).role, "architect");
  assert.equal(svc.of(sta.id).tag, "RL Career Hub");
  assert.ok(svc.of(sta.id).icon.startsWith("<svg"), "the hub shows his role's icon");
  assert.equal(svc.gameName(quin.id, "quindub"), "quindub | Tester");
  kernel.settings.set("crew", "ingame", false);
  assert.equal(main.botCarFor(quin, 1).name, "quindub", "off: the plain name in Rocket League");
  kernel.settings.set("crew", "ingame", true);
  assert.equal(svc.of(1).role, "founder", "the user named ikwy shows as the founder");
  assert.equal(svc.list().length, c.people.length);
  // off: no tags
  kernel.settings.set("crew", "enabled", false);
  assert.equal(svc.of(sta.id), null);
  kernel.stop();
});

test("crew: a renamed member: the player he already is takes the new name, nobody is added twice", () => {
  const state = { mode: "player", season: 1, currentDate: "2026-01-10", userPlayerId: 1, userTeamId: 10, teams: [{ id: 10, name: "GHT", playerIds: [1] }], players: [{ id: 1, name: "ikwy", isUser: true, teamId: 10, rating: 74 }] };
  const c = C.read(DATA);
  // an older career: the tester was added under his former name
  const old = c.people.find((x) => x.name === "patsoniccc");
  assert.ok(old && old.was.includes("rxge7"), "the former name is known");
  state.players.push({ id: 50, name: "rxge 7", rlcCrew: "rxge7", teamId: -1, rating: 83 });
  const { kernel } = boot(state);
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  const him = state.players.filter((p) => p.name === "patsoniccc" || p.name === "rxge 7");
  assert.equal(him.length, 1, "one player, renamed");
  assert.equal(him[0].id, 50);
  assert.equal(him[0].name, "patsoniccc");
  assert.equal(him[0].rlcCrew, "patsoniccc");
  assert.equal(kernel.services.get("crew").of(50).tag, "Tester");
  kernel.stop();
});
