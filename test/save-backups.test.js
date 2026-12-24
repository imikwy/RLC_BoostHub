"use strict";

/**
 * Save backups (core/plugins/save-backups): the game's own backups listed next to ours, a season start and "Back up
 * now", and above all: restoring makes a new save and never touches one that is there.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const L = require("../core/plugins/save-backups/logic");
const activate = require("../core/plugins/save-backups/main");
const { validateManifest } = require("../core/kernel/manifest");

const DIR = path.join(__dirname, "..", "core", "plugins", "save-backups");
const career = (over = {}) => ({ mode: "player", season: 1, currentDate: "2026-10-01", userTeamId: 1, teams: [{ id: 1, name: "Test FC" }], players: [], ...over });

test("save backups logic: names, what is kept, new names", () => {
  const at = new Date("2026-12-22T01:05:09.123Z");
  assert.equal(L.fileName(at, "manual"), "2026-12-22T01-05-09-123Z.manual.json.gz");
  assert.deepEqual(L.parseName(L.fileName(at, "season")), { kind: "season", at: "2026-12-22T01:05:09.123Z" });
  assert.deepEqual(L.parseName("2026-12-22T01-05-09-123Z.json"), { kind: "game", at: "2026-12-22T01:05:09.123Z" });
  for (const bad of ["x.json", "2026-12-22T01-05-09-123Z.manual.json.gz.tmp", "2026-12-22T01-05-09-123Z.other.json.gz", "2026-99-22T01-05-09-123Z.json"]) assert.equal(L.parseName(bad), null, bad);
  assert.throws(() => L.fileName(at, "../x"));

  const names = [1, 2, 3, 4, 5, 6, 7].map((d) => L.fileName(new Date(Date.UTC(2026, 0, d)), "season"));
  const mine = L.fileName(new Date(Date.UTC(2020, 0, 1)), "manual");
  assert.deepEqual(L.toPrune([mine, ...names]).sort(), names.slice(0, 2), "the two oldest season starts, never the player's own");

  for (const bad of ["..", "../x", "a/b", "a\\b", "", null, ".hidden", "a.b"]) assert.equal(L.goodId(bad), false, String(bad));
  assert.ok(L.goodId("team-vitality-2"));
  assert.equal(L.restoredName("Team Vitality", "2027-03-12"), "Team Vitality (2027-03-12)");
  assert.equal(L.restoredName("Team Vitality (2027-03-12)", "2027-01-02"), "Team Vitality (2027-01-02)", "not two dates");
  assert.equal(L.isCareer({ state: career() }), true);
  assert.equal(L.isCareer({ state: {} }), false);
  assert.equal(L.isCareer(null), false);
});

/** the plugin with a stand-in game that keeps its saves in a temporary folder */
function start(t, over = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-backups-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const saves = path.join(root, "saves");
  fs.mkdirSync(path.join(saves, "backups"), { recursive: true });
  const box = { season: null };
  const env = { made: 0, root, saves, state: null, saveId: "", saveName: "", settings: { seasonStart: true }, actions: {}, day: null, ...over };
  const filePath = (id) => path.join(saves, id + ".json");
  const main = {
    savesDir: () => saves,
    makeSaveId: (name) => {
      const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      let id = base;
      for (let i = 2; fs.existsSync(filePath(id)); i++) id = `${base}-${i}`;
      return id;
    },
    writeSave: (id, save) => fs.writeFileSync(filePath(id), JSON.stringify(save)),
  };
  activate({
    filesDir: path.join(root, "own"),
    store: { define: () => ({ get: () => box }) },
    settings: { get: (k) => env.settings[k] },
    log: { info: (m) => /^backup made/.test(m) && env.made++, warn: (...a) => (env.warned = a) },
    game: { state: () => env.state, get: (_scope, name) => (name in main ? main[name] : env[name]) },
    events: { on: (name, fn) => name === "game:day-advanced" && (env.day = fn) },
    actions: { register: (n, fn) => (env.actions[n] = fn) },
  });
  env.write = (rel, save) => {
    const f = path.join(saves, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof save === "string" ? save : JSON.stringify(save));
  };
  env.own = (id) => (fs.existsSync(path.join(root, "own", id)) ? fs.readdirSync(path.join(root, "own", id)).sort() : []);
  return env;
}

test("save backups: lists the game's own and deleted careers, restores as a new save", async (t) => {
  const g = start(t);
  assert.deepEqual(await g.actions.view(), { careers: [], picked: null, backups: [] }, "nothing yet, no folder of ours");
  g.write("mine.json", { name: "Mine", state: career({ currentDate: "2026-12-01" }) });
  g.write("backups/mine/2026-12-20T10-00-00-000Z.json", { name: "Mine", state: career({ currentDate: "2026-11-01" }) });
  g.write("backups/mine/2026-12-21T10-00-00-000Z.json", "{ broken");
  g.write("backups/gone/2026-12-19T10-00-00-000Z.json", { name: "Gone", state: career({ season: 3 }), art: { a: 1 } });
  g.write("backups/loose.before-fix.json", "{}");

  const v = await g.actions.view({ id: "mine" });
  assert.deepEqual(v.careers.map((c) => [c.id, c.name, c.count, c.deleted]), [["mine", "Mine", 2, false], ["gone", "Gone", 1, true]]);
  assert.equal(v.backups[0].broken, true, "a broken one is shown as such");
  assert.equal(v.backups[1].date, "2026-11-01");

  const before = fs.readFileSync(path.join(g.saves, "mine.json"), "utf8");
  const r = await g.actions.restore({ id: "mine", key: v.backups[1].key });
  assert.deepEqual(r, { ok: true, id: "mine-2026-11-01", name: "Mine (2026-11-01)" });
  assert.equal((await g.actions.restore({ id: "mine", key: v.backups[1].key })).id, "mine-2026-11-01-2", "a second time: another new save");
  assert.equal(fs.readFileSync(path.join(g.saves, "mine.json"), "utf8"), before, "the save itself is untouched");
  await assert.rejects(g.actions.restore({ id: "mine", key: v.backups[0].key }));

  const gone = (await g.actions.view({ id: "gone" })).backups[0];
  await g.actions.restore({ id: "gone", key: gone.key });
  const back = JSON.parse(fs.readFileSync(path.join(g.saves, "gone-2026-10-01.json"), "utf8"));
  assert.equal(back.state.season, 3);
  assert.deepEqual(back.art, { a: 1 }, "own logos come back too");

  await assert.rejects(g.actions.remove({ id: "gone", key: gone.key }), /not removed/, "the game's files are only read");
  for (const id of ["..", "../saves", "backups/mine"]) await assert.rejects(g.actions.restore({ id, key: "game/x.json" }), /unknown save/);
  await assert.rejects(g.actions.restore({ id: "mine", key: "game/../../mine.json" }), /not found/);
});

test("save backups: back up now, a season start, five of them kept", async (t) => {
  const g = start(t);
  await assert.rejects(g.actions.create(), /no career/);
  g.state = career();
  g.saveId = "mine";
  g.saveName = "Mine";
  assert.equal((await g.actions.view()).careers[0].open, true, "the open career is listed before its first backup");
  await g.actions.create();
  g.state.currentDate = "2026-10-09";
  const v = await g.actions.view();
  assert.equal(v.backups[0].kind, "manual");
  assert.equal(v.backups[0].date, "2026-10-01", "the career as it was then");

  // until that many were made and the old ones are sorted out ("backup made" is logged last)
  const settle = async (n, made) => {
    for (let i = 0; i < 1000 && g.made < made; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(g.made, made);
    assert.equal(g.own("mine").filter((f) => f.endsWith(".gz")).length, n);
  };
  g.day({ state: g.state });
  await settle(1, 1); // the first day seen is no season start
  for (let s = 2; s <= 8; s++) {
    g.state.season = s;
    g.day({ state: g.state });
    g.day({ state: g.state }); // the same season again: nothing
    await settle(Math.min(s, 6), s);
    await new Promise((r) => setTimeout(r, 2)); // the file's name is its time
  }
  const kinds = (await g.actions.view()).backups.map((b) => [b.kind, b.season]);
  assert.deepEqual(kinds, [["season", 8], ["season", 7], ["season", 6], ["season", 5], ["season", 4], ["manual", 1]]);

  g.settings.seasonStart = false;
  g.state.season = 9;
  g.day({ state: g.state });
  g.settings.seasonStart = true;
  g.day({ state: { ...g.state, season: 10 } }); // not the open career
  g.state.kickoff = true;
  g.state.season = 11;
  g.day({ state: g.state });
  await new Promise((r) => setTimeout(r, 40));
  await settle(6, 8);
  g.state.kickoff = undefined;

  // one that is sorted out while the list is being read is left out, not shown as broken
  const read = fs.promises.readFile;
  t.mock.method(fs.promises, "readFile", async (f, ...a) => {
    if (String(f).endsWith("T00-00-00-000Z.json")) fs.rmSync(f, { force: true });
    return read(f, ...a);
  });
  g.write("backups/mine/2026-12-01T00-00-00-000Z.json", { name: "Mine", state: career() });
  assert.ok((await g.actions.view()).backups.every((b) => !b.broken && b.kind !== "game"));

  const last = (await g.actions.view()).backups.at(-1);
  await g.actions.remove({ id: "mine", key: last.key });
  assert.equal(g.own("mine").length, 5);
  assert.equal(g.warned, undefined);
});

test("save backups: the manifest is valid, no ß", () => {
  const m = validateManifest(JSON.parse(fs.readFileSync(path.join(DIR, "plugin.json"), "utf8")));
  assert.ok(m);
  for (const f of ["plugin.json", "ui.js", "main.js", "logic.js"]) assert.doesNotMatch(fs.readFileSync(path.join(DIR, f), "utf8"), /ß/, f);
});
