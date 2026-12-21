"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { validateManifest } = require("../core/kernel/manifest");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { objectTarget } = require("../core/kernel/hooks");
const logic = require("../core/plugins/titles/logic");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "titles");
const SAVE = process.env.RLC_TEST_SAVE || path.join(os.homedir(), "Documents", "RL Career Core", "data", "saves", "team-vitality.json");

/** a copy of the player career save, read from a temp folder (the original is never touched) */
function saveCopy() {
  if (!fs.existsSync(SAVE)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-titles-"));
  const file = path.join(dir, "save.json");
  fs.copyFileSync(SAVE, file);
  const st = JSON.parse(fs.readFileSync(file, "utf8")).state;
  // the titles and tracker colours won in the career so far: the tests award their own
  if (st.rlcCore && st.rlcCore.plugins) delete st.rlcCore.plugins.titles;
  return st;
}

/**
 * A small stand-in for the game's engine/titles.js, with the same contract.
 * Inner calls go through the object (like the game's top-level bindings), so hooks on it apply.
 */
function fakeTitles() {
  const T = {};
  T.TIER = { worlds_champion: 14, major_champion: 13, solo_champion: 12, regional_champion: 4, contender: 2, challenger: 1 };
  T.KINDS = {
    worlds_champion: { id: () => "RLCS_2026_World_Champion", text: "RLCS {year} World Champion" },
    regional_champion: { id: () => "RLCS_2026_Regional_Champion", text: "RLCS {year} Regional Champion" },
  };
  T.keyOf = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  T.titleKey = (t) => (t.id ? "id:" + t.id : `k:${t.k}:${t.y}:${t.h || ""}`);
  T.describe = (t) => {
    if (!t) return null;
    if (t.id) return { key: T.titleKey(t), id: t.id, text: "", display: t.id.replace(/_/g, " "), kind: t.k, year: t.y };
    const k = T.KINDS[t.k];
    if (!k) return null;
    const text = k.text.replace("{year}", t.y);
    return { key: T.titleKey(t), id: k.id(t.h), text, display: text, kind: t.k, year: t.y };
  };
  T.best = (p) => {
    let b = null;
    for (const t of (p && p.titles) || []) {
      if (!T.TIER[t.k]) continue;
      if (!b || T.TIER[t.k] > T.TIER[b.k] || (T.TIER[t.k] === T.TIER[b.k] && t.y > b.y)) b = t;
    }
    return T.describe(b);
  };
  T.choices = (p) => {
    const list = ((p && p.titles) || []).filter((t) => T.TIER[t.k]).sort((a, b) => T.TIER[b.k] - T.TIER[a.k] || b.y - a.y);
    const seen = new Set();
    return list.map(T.describe).filter((d) => d && !seen.has(d.key) && seen.add(d.key));
  };
  T.chosen = (p, sel) => {
    if (sel) {
      const t = ((p && p.titles) || []).find((x) => T.titleKey(x) === sel);
      const d = t && T.TIER[t.k] ? T.describe(t) : null;
      if (d) return d;
    }
    return T.best(p);
  };
  T.give = (p, t) => {
    if (!p.titles) p.titles = [];
    const same = t.id ? (x) => x.id === t.id : (x) => !x.id && x.k === t.k && x.y === t.y && (x.h || null) === (t.h || null);
    if (p.titles.some(same)) return false;
    p.titles.push(t);
    return true;
  };
  T.seasonYear = (state) => {
    const w = (state.events || []).find((e) => e.kind === "worlds");
    const y = parseInt(String((w && (w.endDate || w.startDate)) || state.currentDate || "").slice(0, 4), 10);
    return Number.isFinite(y) ? y : null;
  };
  T.matchLines = (state, ids, look) => {
    const out = [];
    for (const id of ids) {
      const p = look(state, id);
      const t = p && T.chosen(p, null);
      if (t) out.push(`${p.isUser ? "@you" : T.keyOf(p.name)}\t${t.id}\t${t.text}`);
    }
    return out;
  };
  return T;
}

function synthetic() {
  return {
    mode: "player",
    season: 2,
    currentDate: "2027-03-01",
    events: [{ kind: "worlds", startDate: "2027-09-10", endDate: "2027-09-15" }],
    userTeamId: 1,
    userPlayerId: 10,
    teams: [
      { id: 1, name: "Home", playerIds: [11, 12, 10] },
      { id: 2, name: "Away", playerIds: [20] },
    ],
    players: [
      { id: 10, name: "Me", teamId: 1, isUser: true, titles: [{ k: "regional_champion", y: 2026 }] },
      { id: 11, name: "Ace One", teamId: 1, titles: [{ k: "worlds_champion", y: 2025, id: "RLCS_2025_World_Champion" }, { k: "contender", y: 2024, id: "RLCS_2024_Contender" }] },
      { id: 12, name: "Bee", teamId: 1, titles: [] },
      { id: 20, name: "Rival", teamId: 2, titles: [{ k: "regional_champion", y: 2026 }] },
    ],
  };
}

// ---------------------------------------------------------------- manifest

test("titles: plugin.json is valid and has its switches", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  const { manifest, errors } = validateManifest(raw);
  assert.deepEqual(errors, []);
  assert.equal(manifest.id, "titles");
  assert.deepEqual(manifest.settings.map((s) => s.key).sort(), ["all", "custom", "duels", "earned", "fxInGame", "holdInGame", "lobby", "multi", "pick", "trackers"]);
  for (const s of manifest.settings) assert.ok(s.label.de && s.label.en, `${s.key} has German and English labels`);
});

// ---------------------------------------------------------------- 1v1 / 2v2

test("titles: duel wins map to the right title kinds", () => {
  assert.equal(logic.duelKind(1, "finals"), "rlc1v1_worlds");
  assert.equal(logic.duelKind(2, "finals"), "rlc2v2_worlds");
  assert.equal(logic.duelKind(1, "open"), "rlc1v1_open");
  assert.equal(logic.duelKind(2, "open"), "rlc2v2_open");
  assert.equal(logic.duelKind(3, "open"), null);
  assert.equal(logic.duelKind(1, "lcq"), null);
});

test("titles: a duel title carries the year of its season", () => {
  const st = synthetic();
  const T = fakeTitles();
  assert.equal(logic.duelYear(st, 2, T.seasonYear), 2027);
  assert.equal(logic.duelYear(st, 1, T.seasonYear), 2026);
  assert.equal(logic.duelYear(st, undefined, T.seasonYear), 2027);
  assert.equal(logic.duelYear(st, 1, () => null), null);
  assert.equal(
    logic.duelYear(st, 1, () => {
      throw new Error("no worlds");
    }),
    null
  );
});

test("titles: catch-up gives earlier duel wins once, and only once", () => {
  const st = synthetic();
  const T = fakeTitles();
  const remove = logic.installDuelKinds(T.TIER, T.KINDS);
  st.players[2].duels = { titles: [{ season: 1, mode: 1, kind: "finals" }, { season: 2, mode: 2, kind: "open" }, { season: 2, mode: 3, kind: "open" }] };
  st.players[3].duels = { titles: [{ season: 2, mode: 2, kind: "finals" }] };
  assert.equal(logic.giveDuelTitles(st, T), 3);
  assert.equal(logic.giveDuelTitles(st, T), 0, "nothing twice");
  assert.deepEqual(st.players[2].titles, [{ k: "rlc1v1_worlds", y: 2026 }, { k: "rlc2v2_open", y: 2027 }]);
  assert.equal(T.best(st.players[3]).text, "RLCS 2027 2v2 World Champion");
  assert.equal(T.best(st.players[3]).id, "RLCS_2026_2v2_World_Champion");
  // a regional 1v1 title ranks just above the 3v3 regional title
  st.players[0].titles.push({ k: "rlc1v1_open", y: 2026 });
  assert.equal(T.best(st.players[0]).kind, "rlc1v1_open");
  remove();
  assert.equal(T.TIER.rlc1v1_worlds, undefined);
  assert.equal(T.best(st.players[3]).kind, "regional_champion", "switched off: the duel titles are not shown");
});

test("titles: duel kinds someone else defines are left alone", () => {
  const T = fakeTitles();
  T.TIER.rlc1v1_worlds = 99;
  const theirs = (T.KINDS.rlc1v1_worlds = { id: () => "X", text: "theirs" });
  const remove = logic.installDuelKinds(T.TIER, T.KINDS);
  assert.equal(T.TIER.rlc1v1_worlds, 99);
  assert.equal(T.TIER.rlc2v2_worlds, 12.5);
  remove();
  assert.equal(T.KINDS.rlc1v1_worlds, theirs);
  assert.equal(T.KINDS.rlc2v2_worlds, undefined);
});

// ---------------------------------------------------------------- multiple world champion

test("titles: world titles are counted once each", () => {
  const p = {
    titles: [
      { k: "worlds_champion", y: 2017, id: "RLCS_03_World_Champion" },
      { k: "worlds_champion", y: 2017, id: "RLCS_04_World_Champion" }, // two Worlds in 2017: two titles
      { k: "worlds_champion", y: 2017, id: "RLCS_04_World_Champion" }, // the same title twice
      { k: "worlds_champion", y: 2026, id: "RLCS_2026_World_Champion" },
      { k: "worlds_champion", y: 2026 }, // won in the career in a year the real data already has
      { k: "worlds_champion", y: 2027 },
      { k: "worlds_champion", y: 2027 },
      { k: "major_champion", y: 2027 },
    ],
  };
  assert.equal(logic.worldTitles(p).length, 4);
  const T = fakeTitles();
  const m = logic.multiTitle(p, T.describe);
  assert.equal(m.text, "4-Time World Champion", "as Rocket League names it");
  assert.equal(m.year, 2027);
  assert.equal(m.id, "4Time_World_Champion", "Rocket League's own title (its colour)");
  assert.equal(m.key, logic.MULTI_KEY);
  assert.equal(logic.multiTitle({ titles: [{ k: "worlds_champion", y: 2025 }] }, T.describe), null, "one title is not a multiple title");
  assert.equal(logic.multiTitle({}, T.describe), null);
});

test("titles: the multiple title goes on top of best and choices", () => {
  const T = fakeTitles();
  const p = { titles: [{ k: "worlds_champion", y: 2024, id: "RLCS_2024_World_Champion" }, { k: "worlds_champion", y: 2026 }, { k: "regional_champion", y: 2026 }] };
  assert.equal(logic.bestWithMulti(p, T.best, T.describe).text, "2-Time World Champion");
  const list = logic.choicesWithMulti(p, T.choices, T.describe);
  assert.equal(list[0].kind, logic.MULTI_KIND);
  assert.equal(list.length, 4);
  const single = { titles: [{ k: "regional_champion", y: 2026 }] };
  assert.equal(logic.bestWithMulti(single, T.best, T.describe).kind, "regional_champion");
  assert.equal(logic.choicesWithMulti(single, T.choices, T.describe).length, 1);
  assert.ok(logic.isMultiKey("k:multi_worlds:3"), "picks of older mods name the same title");
});

test("titles: the multiple world champions of the save", (t) => {
  const st = saveCopy();
  if (!st) return t.skip("no player save at " + SAVE);
  const T = fakeTitles();
  const multi = st.players.map((p) => [p.name, logic.multiTitle(p, T.describe)]).filter(([, m]) => m);
  assert.ok(multi.length >= 1, "real pros with several world titles");
  for (const [name, m] of multi) {
    const p = st.players.find((x) => x.name === name);
    assert.equal(m.count, logic.worldTitles(p).length);
    assert.match(m.text, /^\d+-Time World Champion$/);
    assert.equal(m.year, Math.max(...logic.worldTitles(p).map((x) => x.y)));
  }
  const me = st.players.find((p) => p.id === st.userPlayerId);
  assert.equal(logic.multiTitle(me, T.describe), null);
});

// ---------------------------------------------------------------- picks

test("titles: picks replace the game's line for your players only", () => {
  const st = synthetic();
  const T = fakeTitles();
  const look = (s, id) => s.players.find((p) => p.id === id);
  const ids = [10, 11, 12, 20];
  const lines = T.matchLines(st, ids, look);
  assert.deepEqual(lines, ["@you\tRLCS_2026_Regional_Champion\tRLCS 2026 Regional Champion", "aceone\tRLCS_2025_World_Champion\t", "rival\tRLCS_2026_Regional_Champion\tRLCS 2026 Regional Champion"]);
  const picks = { 11: "id:RLCS_2024_Contender", 20: "k:regional_champion:2026:", 10: "k:regional_champion:2026:" };
  const out = logic.applyPicks(lines, ids, { state: st, lookup: (id) => look(st, id), picks, chosen: T.chosen, keyOf: T.keyOf });
  assert.equal(out[1], "aceone\tRLCS_2024_Contender\t");
  assert.equal(out[2], lines[2], "the other club's player keeps the game's choice");
  assert.equal(out[0], lines[0]);
  assert.notEqual(out, lines, "the game's list is not changed in place");
  // a player without a line of the game gets one
  st.players[2].titles = [{ k: "contender", y: 2024, id: "RLCS_2024_Contender" }];
  const more = logic.applyPicks(["x\ty\tz"], [12], { state: st, lookup: (id) => look(st, id), picks: { 12: "id:RLCS_2024_Contender" }, chosen: T.chosen, keyOf: T.keyOf });
  assert.deepEqual(more, ["x\ty\tz", "bee\tRLCS_2024_Contender\t"]);
  // a pick the player no longer has falls back to his best title
  const gone = logic.applyPicks([], [11], { state: st, lookup: (id) => look(st, id), picks: { 11: "id:NOPE" }, chosen: T.chosen, keyOf: T.keyOf });
  assert.deepEqual(gone, ["aceone\tRLCS_2025_World_Champion\t"]);
});

test("titles: whose titles you choose", () => {
  const st = synthetic();
  assert.deepEqual(logic.myPlayerIds(st), [10, 11, 12]);
  assert.ok(logic.isMine(st, st.players[1]));
  assert.ok(!logic.isMine(st, st.players[3]));
  // your player away from your club (a manager career has none)
  const away = { id: 10, teamId: 2, isUser: true };
  assert.ok(logic.isMine(st, away));
  assert.deepEqual(logic.myPlayerIds({ ...st, userPlayerId: null }), [11, 12, 10]);
});

test("titles: picks of older title mods are taken over, read only", () => {
  const st = synthetic();
  st.hubPlusData = { "title-pick": { picks: { 11: "id:RLCS_2024_Contender" } } };
  st.rlcTitlePicks = { 11: "id:other", 12: "k:x:1:" };
  st.locker = { title: "k:regional_champion:2026:" };
  const before = JSON.stringify(st);
  assert.deepEqual(logic.oldPicks(st), { 11: "id:RLCS_2024_Contender", 12: "k:x:1:", 10: "k:regional_champion:2026:" });
  assert.equal(JSON.stringify(st), before);
  assert.deepEqual(logic.oldPicks({}), {});
});

test("titles: what the page shows for a player", () => {
  const st = synthetic();
  const T = fakeTitles();
  const v = logic.playerView(st.players[1], { choices: T.choices, chosen: T.chosen, pick: "id:RLCS_2024_Contender" });
  assert.equal(v.pick, "id:RLCS_2024_Contender");
  assert.equal(v.auto.id, "RLCS_2025_World_Champion");
  assert.deepEqual(v.choices.map((c) => c.key), ["id:RLCS_2025_World_Champion", "id:RLCS_2024_Contender"]);
  assert.equal(logic.playerView(st.players[1], { choices: T.choices, chosen: T.chosen, pick: "id:gone" }).pick, null);
  assert.ok(logic.validPick(null, v.choices));
  assert.ok(!logic.validPick("id:gone", v.choices));
});

// ---------------------------------------------------------------- the plugin in a kernel

test("titles: the plugin wires picks, duel titles and the multiple title into the game", async (t) => {
  const st = saveCopy() || synthetic();
  const T = fakeTitles();
  const look = (s, id) => (s.players || []).find((p) => p && p.id === id) || null;
  const league = { playerById: look, finishDuel: (state) => state };
  const engine = { matchTitleLines: (s, ids) => T.matchLines(s, ids, look), bestTitle: (p) => T.best(p), advance: () => {} };
  // main.js's `engine` is the league module's exports (where engine:matchTitleLines is hooked)
  const scopes = { titles: T, league, main: { engine } };

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-titles-k-"));
  fs.cpSync(PLUGIN_DIR, path.join(base, "builtin", "titles"), { recursive: true });
  const kernel = new Kernel({
    coreVersion: "0.1.0",
    gameVersion: "0.2.0-beta.38",
    dataDir: path.join(base, "data"),
    logger: new Logger({ console: false }),
    pluginDirs: [{ path: path.join(base, "builtin"), source: "builtin" }],
  });
  let state = st;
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
  t.after(() => kernel.stop());
  assert.equal(kernel.plugins.get("titles").status, "active");

  const team = st.teams.find((x) => x.id === st.userTeamId);
  // a club mate without big titles of his own
  let mate = team.playerIds.map((id) => look(st, id)).find((p) => p && p.id !== st.userPlayerId && !(p.titles || []).some((x) => /worlds|major|solo/.test(x.k)));
  // the real save moves on (every club mate may have won something by now): then a mate whose titles we take away
  if (!mate) {
    mate = team.playerIds.map((id) => look(st, id)).find((p) => p && p.id !== st.userPlayerId);
    mate.titles = [];
  }
  // a 1v1 world title won before the plugin: given when the career opens
  mate.duels = { titles: [{ season: st.season, mode: 1, kind: "finals" }] };
  kernel.events.emit("game:career-loaded", { state: st, type: "player" });
  assert.ok(mate.titles.some((x) => x.k === "rlc1v1_worlds"));
  assert.equal(engine.bestTitle(mate).kind, "rlc1v1_worlds");

  // a pick for a club mate reaches the match lines
  const view = await kernel.invoke("titles", "view");
  assert.equal(view.ok, true);
  const mine = view.players.find((p) => p.id === mate.id);
  const other = mine.choices.find((c) => c.key !== mine.auto.key && c.kind !== "earned");
  if (other) {
    const res = await kernel.invoke("titles", "pick", { playerId: mate.id, key: other.key });
    assert.equal(res.ok, true);
    const lines = engine.matchTitleLines({ ...st, locker: null }, [mate.id]);
    assert.equal(lines[0], `${T.keyOf(mate.name)}\t${other.id}\t${T.chosen(mate, other.key).text}`);
    kernel.settings.set("titles", "pick", false);
    assert.equal(engine.matchTitleLines(st, [mate.id])[0].split("\t")[1], "RLCS_2026_1v1_World_Champion");
    kernel.settings.set("titles", "pick", true);
  }
  assert.equal((await kernel.invoke("titles", "pick", { playerId: -1, key: null })).ok, false);
  assert.equal((await kernel.invoke("titles", "pick", { playerId: mate.id, key: "id:not-his" })).ok, false);

  // two world titles: "2-Time World Champion" in best, choices and the lines
  mate.titles.push({ k: "worlds_champion", y: 2020, id: "RLCS_X_World_Champion" }, { k: "worlds_champion", y: 2021, id: "RLCS_2021_World_Champion" });
  assert.equal(T.best(mate).text, "2-Time World Champion");
  assert.equal(T.choices(mate)[0].kind, "multi_worlds");
  kernel.settings.set("titles", "multi", false);
  assert.equal(T.best(mate).kind, "worlds_champion");

  // earned with us: the service gives a title, the page lists it, a pick of it reaches the match lines
  const svc = kernel.services.get("titles");
  const gc = svc.seasonTitles(2, 6, {}).find((x) => /GRAND/.test(x.text));
  assert.equal(svc.award(st, mate.id, gc), true);
  assert.equal(svc.award(st, mate.id, gc), false, "once");
  const v2 = await kernel.invoke("titles", "view");
  const earnedRow = v2.players.find((p) => p.id === mate.id).choices.find((c) => c.kind === "earned" && /^S2 /.test(c.display)); // (the save may hold others)
  assert.equal(earnedRow.display, "S2 GRAND CHAMPION");
  assert.equal(earnedRow.color, "FF2800", "Rocket League's Grand Champion red");
  assert.equal((await kernel.invoke("titles", "pick", { playerId: mate.id, key: earnedRow.key })).ok, true);
  assert.equal(engine.matchTitleLines({ ...st, locker: null }, [mate.id])[0], `${T.keyOf(mate.name)}\tSeason15GrandChampion\tS2 GRAND CHAMPION`);
  // trackers: a title only in colour; the Grand Champion season gave its red to every tracker
  assert.equal(svc.award(st, mate.id, { code: "tc:red", color: "red", src: { de: "x", en: "x" } }), true);
  const tr = (await kernel.invoke("titles", "view")).players.find((p) => p.id === mate.id).choices.find((c) => c.key === "earn:tr:goals");
  assert.ok(tr, "the goals tracker can be picked once it has a colour");
  assert.match(tr.display, /^(GOALS|TORE): /);
  assert.equal(tr.color, "FF2800");
  assert.equal(svc.seasonPreview(2, 6, {}).length, 6);
  kernel.settings.set("titles", "earned", false);
  assert.deepEqual(svc.seasonPreview(2, 6, {}), []);
  kernel.settings.set("titles", "earned", true);
  await kernel.invoke("titles", "pick", { playerId: mate.id, key: null });

  // your own pick is what Rocket League's title effects look at (it reads the engine's lines, with the picks in them)
  const me = look(st, st.userPlayerId);
  if (me) {
    const wasUser = me.isUser;
    me.isUser = true;
    assert.equal(svc.award(st, me.id, gc), true);
    const myRow = (await kernel.invoke("titles", "view")).players.find((p) => p.id === me.id);
    const myEarned = myRow && myRow.choices.find((c) => c.key === "earn:" + gc.code);
    assert.ok(myEarned, "the user can pick the earned title");
    {
      assert.equal((await kernel.invoke("titles", "pick", { playerId: me.id, key: myEarned.key })).ok, true);
      const fxv = await kernel.invoke("titles", "fxView");
      assert.equal(fxv.shown, "S2 GRAND CHAMPION", "the user's own title is found (it was empty: no effect in Rocket League)");
      assert.equal(fxv.shownFx, null, "a season title has no effect");
      await kernel.invoke("titles", "pick", { playerId: me.id, key: null });
    }
    me.isUser = wasUser;
  }

  // the game writes a match's title lines: every player's title goes to our BakkesMod plugin to be held there
  // (Rocket League puts the equipped title back with the scoreboard: the titles flickered)
  {
    const sent = [];
    kernel.services.provide("bm-plugin", "test", { send: (cmd, payload) => sent.push({ cmd, payload }) });
    const ids = team.playerIds.slice(0, 3);
    const lines = engine.matchTitleLines({ ...st, locker: null }, ids);
    await new Promise((r) => setTimeout(r, 450));
    const fxCmd = sent.filter((x) => x.cmd === "title-fx").pop();
    assert.ok(fxCmd, "the titles went to the plugin");
    const held = fxCmd.payload.list.filter((x) => x.fx === "hold");
    assert.ok(held.length >= 1 && held.length <= lines.length, `${held.length} held of ${lines.length} lines`);
    for (const x of held) assert.ok(x.text === x.text.toUpperCase() && /^#[0-9A-Fa-f]{6}$/.test(x.color), JSON.stringify(x));
    kernel.settings.set("titles", "holdInGame", false);
    engine.matchTitleLines({ ...st, locker: null }, ids);
    await new Promise((r) => setTimeout(r, 450));
    assert.ok(!sent.filter((x) => x.cmd === "title-fx").pop().payload.list.some((x) => x.fx === "hold"), "switched off: nothing held");
    kernel.settings.set("titles", "holdInGame", true);
  }

  // a ranked match: a random player without a title of his own wears one that fits his rank (ranked gives the ranks)
  const R = require("../core/plugins/titles/rewards");
  const pools = R.lobbyPools(logic.indexCatalog(require("../core/plugins/titles/rl-titles.json")));
  let gname = "lobby0";
  for (let i = 0; i < 50 && !R.lobbyTitle(gname, 21, pools, "en"); i++) gname = `lobby${i + 1}`;
  const ghost = { id: 2000001, name: gname, titles: [] };
  st.players.push(ghost);
  st.fixtures = (st.fixtures || []).concat([{ id: 999999, rlcRanked: { tiers: { [ghost.id]: 21 }, done: false } }]);
  const want = R.lobbyTitle(gname, 21, pools, kernel.language ? kernel.language() : "en");
  const lobby = engine.matchTitleLines({ ...st, locker: null }, [ghost.id]).find((l) => l.startsWith(T.keyOf(gname) + "\t"));
  assert.ok(lobby, "the random player wears a title");
  assert.equal(lobby.split("\t")[1], want.id);
  kernel.settings.set("titles", "lobby", false);
  assert.ok(!engine.matchTitleLines({ ...st, locker: null }, [ghost.id]).some((l) => l.startsWith(T.keyOf(gname) + "\t")), "switched off: none");
  kernel.settings.set("titles", "lobby", true);
  st.fixtures = st.fixtures.filter((f) => f.id !== 999999);
  st.players = st.players.filter((p) => p !== ghost);

  // switched off: the duel kinds leave the game's tables
  kernel.settings.set("titles", "duels", false);
  assert.equal(T.TIER.rlc1v1_worlds, undefined);
  kernel.settings.set("titles", "duels", true);
  assert.equal(T.TIER.rlc1v1_worlds, 12.5);
  kernel.plugins.deactivateAll();
  assert.equal(T.TIER.rlc1v1_worlds, undefined, "the plugin cleans up when it stops");
  state = null;
});

// ---------------------------------------------------------------- every Rocket League title, and your own

test("the catalog holds every Rocket League title with its colours, and the search finds them", () => {
  const data = require("../core/plugins/titles/rl-titles.json");
  const cat = logic.indexCatalog(data);
  assert.ok(cat.titles.length > 1500, "about 1,500 titles");
  assert.equal(cat.byId.size, cat.titles.length, "ids are unique");
  for (const x of cat.titles) {
    assert.ok(!/[\t\n|]/.test(x[0] + x[1]), "no tab, line break or bar in " + x[0]);
    assert.ok(cat.colors[x[2]], "every title has a colour");
    assert.ok(logic.GROUPS.includes(x[3]), "every title has a group");
  }
  for (const c of cat.colors) assert.ok(c.sample && cat.byId.has(c.sample) && c.de && c.en, "a colour has a title to borrow and names");
  assert.ok(cat.byId.has("RLCS_2026_World_Champion"));
  const r = logic.searchCatalog(cat, { q: "grand champion", group: "ranked", limit: 5 });
  assert.ok(r.total > 5 && r.items.length === 5);
  // the search looks at the text and the id (a season's titles carry "GrandChampion" in their id)
  for (const it of r.items) assert.ok(/grand.?champion/i.test(it.display + " " + it.id) && it.key.startsWith("rl:") && it.text === "");
  assert.equal(logic.searchCatalog(cat, { q: "zzzz-nothing" }).total, 0);
});

test("your own titles: clean text, a real colour, at most 30, and they reach the match lines", () => {
  const cat = logic.indexCatalog(require("../core/plugins/titles/rl-titles.json"));
  assert.equal(logic.cleanCustomText("  Hello\tWorld | x "), "Hello World x");
  assert.equal(logic.cleanCustomText("x".repeat(50)).length, logic.MAX_TEXT);
  assert.equal(logic.saveCustom([], { text: "   ", color: 0 }, cat).error, "text");
  assert.equal(logic.saveCustom([], { text: "Hi", color: 999 }, cat).error, "color");
  let list = [];
  for (let i = 0; i < logic.MAX_CUSTOM; i++) list = logic.saveCustom(list, { text: "T" + i, color: 1 }, cat).list;
  assert.equal(logic.saveCustom(list, { text: "one more", color: 1 }, cat).error, "full");
  const changed = logic.saveCustom(list, { n: 3, text: "Changed", color: 2 }, cat);
  assert.ok(changed.ok && changed.list.length === logic.MAX_CUSTOM && changed.entry.text === "Changed");

  const custom = [{ n: 1, text: "Purple Rain", color: cat.colors.findIndex((c) => c.c === "BF5FFF") }];
  const mine = logic.resolveExtra("my:1", { cat, custom });
  assert.equal(mine.text, "Purple Rain");
  assert.equal(mine.color, "BF5FFF");
  assert.ok(cat.byId.has(mine.id), "it borrows the id of a real title with that colour");
  assert.equal(logic.resolveExtra("my:1", { cat, custom, mine: false }), null, "switched off");
  assert.equal(logic.resolveExtra("rl:RLCS_2026_World_Champion", { cat, all: false }), null, "switched off");
  assert.equal(logic.resolveExtra("rl:nope", { cat }), null);

  const extra = (k) => logic.resolveExtra(k, { cat, custom });
  const state = { userPlayerId: 1, userTeamId: 10 };
  const players = { 1: { id: 1, isUser: true }, 2: { id: 2, teamId: 10, name: "Mate" } };
  const lines = logic.applyPicks(["@you\tOld\t"], [1, 2], {
    state,
    lookup: (id) => players[id],
    picks: { 1: "my:1", 2: "rl:RLCS_2026_World_Champion" },
    chosen: () => null,
    keyOf: (n) => n.toLowerCase(),
    extra,
  });
  assert.deepEqual(lines, [`@you\t${mine.id}\tPurple Rain`, "mate\tRLCS_2026_World_Champion\t"]);
  assert.ok(logic.validPick("rl:RLCS_2026_World_Champion", [], extra));
  assert.ok(!logic.validPick("rl:nope", [], extra));
  const v = logic.playerView({ id: 1, name: "You", isUser: true }, { choices: () => [], chosen: () => null, pick: "my:1", extra });
  assert.equal(v.pick, "my:1");
  assert.equal(v.picked.display, "Purple Rain");
});

test("titles: a bot's plain-letter name (BakkesMod breaks accents) finds its title too", () => {
  const L = require("../core/plugins/titles/logic");
  assert.equal(L.plainName("Kérian"), "Kerian");
  assert.equal(L.plainName("Łukasz Żak"), "Lukasz Zak");
  assert.equal(L.plainName("Straße  ★ x"), "Strasse x");
  assert.equal(L.plainName("日本"), "");
  // the game's key: lower case, letters and digits only ("Kérian" -> "krian")
  const keyOf = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, "");
  const players = { 1: { id: 1, name: "Kérian" }, 2: { id: 2, name: "Gramma" }, 3: { id: 3, name: "ikwy", isUser: true }, 4: { id: 4, name: "Éric" } };
  const lines = ["krian\tRLCS_2026_Contender\tRLCS 2026 Contender", "gramma\tCARTOGRAPHER_Creator\t", "@you\tX\t"];
  const out = L.plainAliases(lines, [1, 2, 3, 4], (id) => players[id], keyOf);
  assert.deepEqual(out.slice(0, 3), lines, "the game's lines stay");
  assert.ok(out.includes("kerian\tRLCS_2026_Contender\tRLCS 2026 Contender"), "the plain key wears the same title");
  assert.equal(out.length, 4, "nothing for plain names, the user, or a player without a line");
  assert.equal(L.plainAliases(out, [1], (id) => players[id], keyOf).length, 4, "no line twice");
});
