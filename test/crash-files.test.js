"use strict";

/** Damaged files: a save, a settings file, a write that Windows refuses. Nothing of it may keep the hub from opening. */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { JsonFile, again } = require("../core/kernel/storage");
const { whyBroken } = require("../core/game/saves");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");
const checks = require("../core/plugins/setup/checks");

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-files-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const career = (over = {}) => ({ mode: "player", currentDate: "2026-10-01", userTeamId: 1, teams: [{ id: 1, name: "Test FC" }], players: [{ id: 1, isUser: true, name: "Me" }], fixtures: [], events: [], ...over });

/** the game's save functions, as it has them */
function hub(t) {
  const dir = path.join(folder(t), "saves");
  fs.mkdirSync(dir, { recursive: true });
  const sandbox = vm.createContext({ fs, path, dir, console: { error() {}, warn() {}, log() {} }, held: 0 });
  vm.runInContext(
    `var state = null, saveId = null, saveName = null;
     function savesDir() { return dir; }
     function saveFilePath(id) { return path.join(dir, (id || saveId) + ".json"); }
     function readSaveFile(f, id) { try { const s = JSON.parse(fs.readFileSync(f, "utf8")); if (s) return s.state ? s : { name: id, savedAt: null, state: s }; } catch (e) {} return null; }
     function readSave(id) { const f = saveFilePath(id); return readSaveFile(f, id) || readSaveFile(f + ".bak", id) || readSaveFile(f + ".tmp", id); }
     function saveSummary(id) { const r = readSave(id); if (!r || !r.state) return null; const s = r.state; const t = (s.teams || []).find((x) => x.id === s.userTeamId); const u = (s.players || []).find((x) => x.isUser); return { id, club: t ? t.name : "", manager: u ? u.name : "" }; }
     function listSaves() { const ids = new Set(); for (const f of fs.readdirSync(dir)) { const m = /^(.+)\\.json(\\.bak|\\.tmp)?$/.exec(f); if (m) ids.add(m[1]); } return Array.from(ids).map((id) => saveSummary(id)).filter(Boolean); }
     function loadState(id) { saveId = id || null; if (saveId && fs.existsSync(saveFilePath())) { const r = readSave(saveId); state = r ? r.state : null; } }
     function writeSave(id, s) { if (held > 0) { held--; const e = new Error("EPERM: held"); e.code = "EPERM"; throw e; } fs.writeFileSync(saveFilePath(id), JSON.stringify(s)); }
     function saveState() { try { writeSave(saveId, { name: saveId, state }); } catch (e) { console.error(e); } }
     function snapshot() { return { career: state }; }`,
    sandbox
  );
  const run = (c, v) => ((sandbox.__v = v), vm.runInContext(c, sandbox));
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(dir, "..", "data"), logger, pluginDirs: [] });
  new GameAdapter({ kernel, scopes: { main: run }, engine: {}, logger: logger.child("game") }).attach();
  t.after(() => kernel.stop());
  return { dir, run, kernel, put: (name, v) => fs.writeFileSync(path.join(dir, name), typeof v === "string" ? v : JSON.stringify(v)) };
}

test("damaged saves: one bad save does not keep the others (and the window) away", (t) => {
  const g = hub(t);
  g.put("good.json", { name: "good", state: career() });
  g.put("odd.json", { name: "odd", state: career({ teams: {} }) }); // JSON, but no career: teams.find threw at the start
  g.put("holes.json", { name: "holes", state: career({ players: [null] }) });
  g.put("cut.json", '{"name":"cut","sta');
  assert.deepEqual(g.run("listSaves().map((s) => s.id).join()"), "good");
  assert.deepEqual(g.kernel.game.saves.unreadable().map((x) => x.id).sort(), ["cut", "holes", "odd"], "and somebody can say so");

  // the copy next to it is used, for a file with odd contents too
  g.put("odd.json.bak", { name: "odd", state: career() });
  assert.equal(g.run("listSaves().map((s) => s.id).join()"), "good,odd");
  assert.deepEqual(g.kernel.game.saves.unreadable().map((x) => x.id).sort(), ["cut", "holes"]);
});

test("damaged saves: a save of which only the copy is left can be loaded", (t) => {
  const g = hub(t);
  g.put("half.json.bak", { name: "half", state: career() });
  assert.equal(g.run("listSaves().length"), 1, "it is in the list");
  g.run("loadState('half')");
  assert.equal(g.run("state && state.teams[0].name"), "Test FC");
  assert.ok(fs.existsSync(path.join(g.dir, "half.json")));
});

test("damaged saves: what a career needs", () => {
  assert.equal(whyBroken(career()), "");
  assert.equal(whyBroken(career({ fixtures: undefined, events: null, currentDate: undefined })), "", "older saves have less");
  for (const bad of [null, [], 7, {}, career({ teams: "x" }), career({ fixtures: 7 }), career({ events: [null] }), career({ currentDate: 5 })]) assert.ok(whyBroken(bad), JSON.stringify(bad));
});

test("saving: held for a moment is tried again, a real failure is announced", (t) => {
  const g = hub(t);
  const failed = [];
  g.kernel.events.on("game:save-failed", (e) => failed.push(e), { owner: "test" });
  g.run("state = __v; saveId = 'a'; held = 2; saveState()", career());
  assert.ok(fs.existsSync(path.join(g.dir, "a.json")));
  assert.equal(failed.length, 0);
  g.run("held = 99; saveState()");
  assert.equal(failed.length, 1);
  assert.equal(failed[0].code, "EPERM");
  let n = 0;
  assert.throws(() => again(() => { n++; throw Object.assign(new Error("full"), { code: "ENOSPC" }); }));
  assert.equal(n, 1, "a full disk does not get better by trying");
});

test("settings files: damaged ones fall back to the copy, which stays good", (t) => {
  const file = path.join(folder(t), "settings.json");
  const good = { values: { a: 1 } };
  for (const bad of ["", "null", "[]", "7", '{"values":{"a"', "\0\0\0"]) {
    fs.writeFileSync(file, bad);
    fs.writeFileSync(file + ".bak", JSON.stringify(good));
    const f = new JsonFile(file, { values: {} });
    assert.deepEqual(f.load(), good, JSON.stringify(bad));
    f.data.values.a = 2;
    f.save();
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { values: { a: 2 } });
    assert.deepEqual(JSON.parse(fs.readFileSync(file + ".bak", "utf8")), good, "the damaged one did not take the copy's place");
    assert.equal(fs.readFileSync(file + ".damaged", "utf8"), bad, "and can still be looked at");
  }
  // both gone, or JSON with something else where a box belongs: a fresh start, no crash
  fs.writeFileSync(file, "x");
  fs.writeFileSync(file + ".bak", "x");
  assert.deepEqual(new JsonFile(file, { values: {} }).load(), { values: {} });
  fs.writeFileSync(file, '{"values":7,"other":1}');
  assert.deepEqual(new JsonFile(file, { values: {} }).load(), { values: {}, other: 1 });
});

test("setup: damaged saves are named, an intact folder says nothing about them", () => {
  const step = (saves) => checks.view({ saves }).steps.find((s) => s.id === "saves");
  const bad = step({ dir: "C:\\saves", count: 3, broken: [{ id: "my-club", why: "x" }] });
  assert.equal(bad.state, "you");
  assert.ok(JSON.stringify(bad.lines).includes("my-club.json"));
  assert.equal(step({ dir: "C:\\saves", count: 3, broken: [] }).state, "info");
});

test("in the game: a drill that did not start is said, and the hub's own screen for it is left", async () => {
  const { drillFailed } = require("../core/plugins/ingame/ui/p-team.js");
  const run = async (said, answer) => {
    let open = true;
    let asked = null;
    const pressed = [];
    const doc = {
      querySelector: (q) => {
        if (/is-error/.test(q)) return open ? { querySelector: () => ({ textContent: said }) } : null;
        const m = /data-action="([^"]+)"/.exec(q);
        return m ? { click: () => (pressed.push(m[1]), (open = false)) } : null;
      },
    };
    await drillFailed(doc, async (o) => ((asked = o), answer), 1);
    return { asked, pressed };
  };
  const back = await run("The Hub could not close BakkesMod.", false);
  assert.equal(back.asked.text, "The Hub could not close BakkesMod.", "the hub's own words");
  assert.deepEqual(back.pressed, ["drill-loading-back"]);
  assert.deepEqual((await run("x", null)).pressed, ["drill-loading-back"], "closed without an answer");
  const again = await run("_0x30bc9b[...] is not a function", true);
  assert.match(again.asked.text.en, /could not be started/, "no program error on the screen");
  assert.deepEqual(again.pressed, ["drill-loading-retry"]);
});

test("to the match: the note about a running training goes with the training", () => {
  const { noteNow } = require("../core/plugins/career-ui/next-event");
  assert.equal(noteNow("still running", true, { drills: { running: "rings" } }), "still running");
  assert.equal(noteNow("still running", true, { drills: { running: null } }), "");
  assert.equal(noteNow("Stopped on 1 Oct", false, { drills: { running: null } }), "Stopped on 1 Oct");
});
