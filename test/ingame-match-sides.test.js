"use strict";

// The match preview of the menu in Rocket League: who stands on which side (2026-12-25, Super Shad: in Mixed Duos the
// mate from another club stood with the opponents, and the opponent from the own club with the user).
const test = require("node:test");
const assert = require("node:assert");

const UI = require.resolve("../core/plugins/ingame/ui/match.js");

const SHAD = 1, SOSA = 2, THIRD = 3, DANIEL = 11, WAHVEY = 21, REVEAL = 12, REHZZY = 13;
const CLUB = 10, SSG = 20, NRG = 30;
const player = (id, name, teamId) => ({ id, name, teamId, rating: 80, form: 0 });
const world = () => ({
  userTeamId: CLUB,
  userPlayerId: SHAD,
  players: [player(SHAD, "Shad", CLUB), player(SOSA, "sosa", CLUB), player(THIRD, "third", CLUB), player(DANIEL, "Daniel", SSG), player(REVEAL, "reveal", SSG), player(REHZZY, "rehzzy", SSG), player(WAHVEY, "Wahvey", NRG)],
  teams: [
    { id: CLUB, name: "Arancini", playerIds: [SHAD, SOSA, THIRD] },
    { id: SSG, name: "Spacestation", playerIds: [DANIEL, REVEAL, REHZZY] },
    { id: NRG, name: "NRG", playerIds: [WAHVEY] },
    { id: 90001, name: "USA", playerIds: [SHAD, DANIEL, REVEAL] },
    { id: 90002, name: "France", playerIds: [SOSA, WAHVEY, REHZZY] },
  ],
});

/** the preview as it is drawn: the names on the blue and the orange side, and the two clubs over them */
function preview(fx, shown, side = CLUB) {
  const c = Object.assign(world(), { fixtures: [Object.assign({ id: 7 }, fx)] });
  const nameOf = (id) => ({ textContent: c.teams.find((x) => x.id === id).name });
  const none = { querySelector: () => null, querySelectorAll: () => [], classList: { contains: () => false } };
  const parts = { ".pcard[data-pid]": shown.map((id) => ({ ...none, dataset: { pid: String(id) } })), ".mh-name": [nameOf(fx.homeId), nameOf(fx.awayId)] };
  const win = { ...none, querySelectorAll: (s) => parts[s] || [], querySelector: (s) => (parts[s] || [])[0] || null };
  const game = { previewFx: 7, sideOf: () => side };
  const h = (tag, attrs, ...kids) => ({ cls: [].concat((attrs && attrs.class) || []).join(" "), kids: kids.flat(Infinity).filter((x) => x != null) });
  const words = (x) => (x && x.kids ? x.kids.flatMap(words) : [String(x)]);
  const ig = {
    h, L: (de, en) => ({ de, en }), t: (x) => x.en, text: String,
    safe: (fn, d) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } },
    list: (x) => (Array.isArray(x) ? x : Object.values(x || {})),
    career: () => c, team: (_c, id) => c.teams.find((x) => x.id === id) || {},
    rated: (p) => String(p.rating), facts: () => null, keys: () => [], btn2: () => null, sync() {}, screens: new Map(), state: {},
  };
  const before = { document: global.document, setInterval: global.setInterval };
  global.document = { querySelector: (s) => (s.endsWith(".office-window") ? win : null) };
  global.setInterval = () => 0;
  delete require.cache[UI];
  try {
    require(UI)({ ig, icon: () => "", ui: {}, game: { has: (n) => n in game, get: (n) => game[n], snapshot: () => ({}) } });
    const out = [];
    ig.screens.get("win/preview").draw({ classList: { add() {} }, append: (...x) => out.push(...x) });
    const at = (cls) => out.find((x) => x && x.cls === cls);
    const names = (cls) => at(cls).kids.map((card) => words(card).find((w) => c.players.some((p) => p.name === w)));
    const club = (cls) => words(at(cls)).find((w) => c.teams.some((x) => x.name === w));
    return { blue: names("v-side blue"), orange: names("v-side orange"), clubs: [club("m-club blue"), club("m-club orange")] };
  } finally {
    Object.assign(global, before);
  }
}

const mixed = (homeId, awayId, lineups) => ({ homeId, awayId, rlcEvent: { owner: "tournaments", teamSize: 2, mixed: "draft", lineups } });

test("match preview: Mixed Duos, the mate from another club stands with the user", () => {
  const home = preview(mixed(CLUB, NRG, { [CLUB]: [SHAD, DANIEL], [NRG]: [WAHVEY, SOSA] }), [SHAD, DANIEL, WAHVEY, SOSA]);
  assert.deepEqual(home, { blue: ["Shad", "Daniel"], orange: ["Wahvey", "sosa"], clubs: ["Arancini", "NRG"] });
  // away, against the club the mate comes from
  const away = preview(mixed(SSG, CLUB, { [SSG]: [REVEAL, REHZZY], [CLUB]: [SHAD, DANIEL] }), [REVEAL, REHZZY, SHAD, DANIEL]);
  assert.deepEqual(away, { blue: ["Shad", "Daniel"], orange: ["reveal", "rehzzy"], clubs: ["Arancini", "Spacestation"] });
});

test("match preview: a league match stays club against club, also after an empty entry", () => {
  const shown = [SHAD, SOSA, THIRD, DANIEL, REVEAL, REHZZY];
  const want = { blue: ["Shad", "sosa", "third"], orange: ["Daniel", "reveal", "rehzzy"], clubs: ["Arancini", "Spacestation"] };
  assert.deepEqual(preview({ homeId: CLUB, awayId: SSG }, shown), want);
  assert.deepEqual(preview({ homeId: SSG, awayId: CLUB }, shown), want);
  assert.deepEqual(preview({ homeId: CLUB, awayId: SSG, rlcEvent: { lineups: { [CLUB]: [], [SSG]: [] } } }, shown), want);
});

test("match preview: a club's own 2v2 shows only who was entered", () => {
  const r = preview({ homeId: CLUB, awayId: SSG, lineups: { [CLUB]: [SHAD, THIRD], [SSG]: [DANIEL, REVEAL] } }, [SHAD, SOSA, THIRD, DANIEL, REVEAL, REHZZY]);
  assert.deepEqual([r.blue, r.orange], [["Shad", "third"], ["Daniel", "reveal"]]);
});

test("match preview: in a World Cup match the nation is the user's side, whatever the clubs are", () => {
  const r = preview({ homeId: 90002, awayId: 90001, wcId: 1 }, [SOSA, WAHVEY, REHZZY, SHAD, DANIEL, REVEAL], 90001);
  assert.deepEqual(r, { blue: ["Shad", "Daniel", "reveal"], orange: ["sosa", "Wahvey", "rehzzy"], clubs: ["USA", "France"] });
});
