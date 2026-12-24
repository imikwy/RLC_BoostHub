"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const W = require("../core/plugins/world-plus/lib/worlds");
const FILES = require("../core/plugins/ingame/files");

const real = () => ({
  regions: [
    { id: "eu", teams: [{ name: "Old", players: [{ name: "Ann" }] }, { name: "Pack Club", abbrev: "PCK", players: [{ name: "Bo", custom: true, rating: 71.6, age: 19, nation: "France", photo: "custom:abc" }] }] },
    { id: "na", teams: [{ name: "Far", players: [{ name: "Cy" }] }] },
  ],
  customFreeAgents: [{ name: "Dee", rating: 60, age: 20, custom: true, photo: "custom:dee" }, { name: "Eve", rating: 55, custom: true }],
});

test("the packs' free agents are in the market once, with their own entry", () => {
  const m = W.marketOf({ built: "x", players: [{ handle: "eve" }] }, real());
  assert.deepEqual(m.players.map((p) => p.handle), ["eve", "Dee"]);
  assert.equal(m.players[1].plus.name, "Dee");
  assert.equal(m.built, "x");
});

test("a club of a pack shows its tag, and its players their face, age and rating", () => {
  const list = W.dress([{ teams: [{ name: "Pack Club", abbrev: null, players: [{ name: "Bo", rating: 50, age: 30, nation: null, face: null }] }, { name: "Old", players: [{ name: "Ann", rating: 88, face: "players/ann.png" }] }] }], real());
  assert.equal(list[0].teams[0].abbrev, "PCK");
  assert.deepEqual(list[0].teams[0].players[0], { name: "Bo", rating: 72, age: 19, nation: "France", face: "rlcart://art/abc.png", x: 50, y: 34 });
  assert.deepEqual(list[0].teams[1].players[0], { name: "Ann", rating: 88, face: "players/ann.png" });
});

test("an older world follows clubs that were replaced and players who moved", () => {
  const r = real();
  const old = { teams: { Gone: { name: "Mine" } }, rosters: { Gone: ["r:Gone|Ann", "c:c1", "r:Far|Cy"], Far: ["f:Bo", "r:Far|Nobody"] } };
  const w = W.follow(old, r, W.marketOf({ players: [] }, r), [{ from: "Gone", to: "Old" }]);
  assert.deepEqual(w.teams, { Old: { name: "Mine" } });
  assert.deepEqual(w.rosters, { Old: ["r:Old|Ann", "c:c1", "r:Far|Cy"], Far: ["r:Pack Club|Bo", "r:Far|Nobody"] });
  assert.ok(old.teams.Gone, "the world handed in stays as it is");
});

test("after a world is applied the packs' free agents stay, and one who was signed is his own entry", () => {
  const r = real();
  const out = { regions: [{ teams: [{ name: "Old", players: [{ name: "Dee", marketSource: { handle: "Dee", plus: r.customFreeAgents[0] } }, { name: "Kay", marketSource: { handle: "Kay" } }] }] }], customFreeAgents: [{ name: "Mine" }] };
  W.finish(out, r);
  assert.equal(out.regions[0].teams[0].players[0].rating, 60);
  assert.ok(out.regions[0].teams[0].players[1].marketSource, "one of the game's market stays the game's");
  assert.deepEqual(out.customFreeAgents.map((p) => p.name), ["Mine", "Eve"]);
});

// ------------------------------------------------------------------ files, picked in the menu

const files = async (/** @type {any} */ over) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-files-"));
  for (const n of ["a.rlworld", "b.json", "c.png", "d.txt"]) fs.writeFileSync(path.join(dir, n), n);
  const asked = [];
  const saved = [];
  let windows = 0;
  const dialog = { showOpenDialog: async () => (windows++, { canceled: true, filePaths: [] }), showSaveDialog: async () => ({ canceled: true }) };
  const real = { ...dialog };
  const f = FILES.create({ dialog, dirs: () => [dir], downloads: () => dir, ask: (q) => asked.push(q), saved: (n) => saved.push(n), log: { info() {} }, ...over });
  return { dir, dialog, real, f, asked, saved, windows: () => windows, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
};
const until = async (/** @type {() => any} */ ok) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok());
};

test("a file window of the game asks in the menu, with the kinds of file it wants", async () => {
  const x = await files();
  const wait = x.dialog.showOpenDialog({}, { title: "Import a world", filters: [{ extensions: ["rlworld", "json"] }] });
  await until(() => x.asked.length);
  const q = x.asked[0];
  assert.equal(q.title, "Import a world");
  assert.equal(q.pictures, false);
  assert.deepEqual(q.files.map((n) => n.name).sort(), ["a.rlworld", "b.json"]);
  assert.ok(!JSON.stringify(q).includes(JSON.stringify(x.dir).slice(1, -1)), "no path goes to the window");
  x.f.answer(q.files.find((n) => n.name === "a.rlworld").id);
  assert.deepEqual(await wait, { canceled: false, filePaths: [path.join(x.dir, "a.rlworld")] });
  x.done();
});

test("closing the list cancels, a number that is not in it too, and Windows' own window is still there", async () => {
  const x = await files();
  for (const [answer, windows] of [[null, 0], [99, 0], ["windows", 1]]) {
    const n = x.asked.length;
    const wait = x.dialog.showOpenDialog({ filters: [{ extensions: ["png"] }] });
    await until(() => x.asked.length > n);
    x.f.answer(answer);
    assert.equal((await wait).canceled, true);
    assert.equal(x.windows(), windows);
  }
  // a program or a folder is looked for with Windows
  await x.dialog.showOpenDialog({ filters: [{ extensions: ["exe"] }] });
  assert.equal(x.windows(), 2);
  x.done();
});

test("what is saved goes to Downloads and never over another file", async () => {
  const x = await files();
  const r = await x.dialog.showSaveDialog({}, { defaultPath: "C:/some/where/a.rlworld" });
  assert.equal(r.filePath, path.join(x.dir, "a (2).rlworld"));
  assert.deepEqual(x.saved, ["a (2).rlworld"]);
  x.f.stop();
  assert.equal(x.dialog.showSaveDialog, x.real.showSaveDialog);
  assert.equal(x.dialog.showOpenDialog, x.real.showOpenDialog);
  x.done();
});
