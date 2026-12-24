"use strict";

/** The crash test's finds in the career setup and in the windows of the core (block 2, 2026-12-24). */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { install } = require("../sdk/testing/fake-dom");

const read = (...p) => fs.readFileSync(path.join(__dirname, "..", "core", ...p), "utf8");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** calls what an element listens to (the stand-in page has no events that travel) */
const fire = (el, type, e) => {
  for (const fn of [...((el._on && el._on[type]) || (el.listeners && (el.listeners.get ? el.listeners.get(type) : el.listeners[type])) || [])]) (fn.fn || fn)(e);
};

function overlays() {
  const { Overlays } = require("../core/renderer/overlay");
  return new Overlays({ theme: "", focus: { unmark() {}, ensure() {} }, shell: { setContextHints() {} }, t: (x) => (x && x.en) || String(x) });
}

test("windows: a click beside a form never throws away what was typed", async () => {
  const dom = install();
  try {
    const o = overlays();
    let closed = 0;
    const open = () => o.show({ title: "Form", render() {}, onClose: () => closed++ });
    const typed = open();
    fire(typed.body, "input", { target: { tagName: "INPUT", type: "text", value: "Crash Test FC" } });
    fire(typed.el, "mousedown", { target: typed.el });
    assert.equal(closed, 0, "typed text stays");
    typed.close(null);
    const slider = open();
    fire(slider.el, "mousedown", { target: slider.el });
    assert.equal(closed, 1, "the second half of a double click does not close what the first one opened");
    await wait(470);
    fire(slider.body, "input", { target: { tagName: "INPUT", type: "range", value: "80" } });
    fire(slider.el, "mousedown", { target: slider.el });
    assert.equal(closed, 2, "nothing typed: beside it closes, as before");
    await wait(5);
  } finally {
    dom.restore();
  }
});

test("windows: a button whose answer takes a moment counts once, and a refusal keeps the window", async () => {
  const dom = install();
  try {
    const o = overlays();
    let asked = 0;
    let closed = 0;
    let answer = false;
    const w = o.show({ title: "Team", render() {}, onClose: () => closed++, buttons: [{ label: "Create", onClick: async () => (asked++, await wait(20), answer) }] });
    const press = () => fire(w.foot.children[0], "click", {});
    press();
    press();
    await wait(40);
    assert.equal(asked, 1, "a double click asks once");
    assert.equal(closed, 0, "refused: the window and its fields stay");
    answer = true;
    press();
    await wait(40);
    assert.deepEqual([asked, closed], [2, 1]);
  } finally {
    dom.restore();
  }
});

test("your own team: a taken name keeps the form, two players of one name are caught", () => {
  const src = read("plugins", "career-setup", "ui.js");
  assert.match(src, /return saveTeam\(\{/, "the button waits for the answer");
  assert.match(src, /ctx\.ui\.toast\(m, "error"\);\s+return false;/);
  assert.match(src, /is there twice/);
});

test("a new career: no welcome back, no new titles for effects won long ago, missing fields are shown", () => {
  assert.match(read("plugins", "ingame", "ui", "home.js"), /ig\.firstDay\(\) \? L\("Willkommen,", "Welcome,"\)/);
  assert.match(read("plugins", "titles", "main.js"), /award\(state, state\.userPlayerId, t, true\)\) n\+\+/);
  assert.match(read("plugins", "ingame", "ui", "start.js"), /if \(step\(\) !== "start"\) loading\(save\);\s+else flip\("base"\);/);
});

// ------------------------------------------------------------------ block 3: days, the season's end

test("days: the click that starts them does not stop them again; a stop is done at once", () => {
  const src = read("plugins", "career-ui", "ui.js");
  const body = /advance: (\(\) => \{[^]*?\n {4}\}),/.exec(src.replace(/\r/g, ""))[1];
  const run = (running) => {
    const log = [];
    const f = new Function("readAdvance", "pressAdvance", "setTimeout", "return " + body)(() => ({ running }), () => log.push("press"), (fn, ms) => log.push(["later", ms > 20]));
    f();
    return log;
  };
  // the game takes any click that is not on its own buttons for "stop": the start waits until the click is through
  assert.deepEqual(run(false), [["later", true]]);
  assert.deepEqual(run(true), ["press"]);
});

test("a window over everything (the awards) keeps its keys: back does not turn the pages behind it", () => {
  assert.match(read("plugins", "ingame", "ui", "frame.js"), /\(covers\(\) \|\| modalUp\(\) \? false : handle\(action, source\)\)/);
});

test("the season's review is read as tiles, not as one line of text", () => {
  const src = read("plugins", "ingame", "ui", "windows.js");
  assert.match(src, /const PART = \[HEAD, TITLE, "\.statchips", "\.rv-grid", "\.rv-verdict"/);
  assert.match(src, /k: "tiles", list:/);
});

test("every page shows a rating as the game does: hidden until the player was scouted", () => {
  const own = read("plugins", "ingame", "ui", "own.js").replace(/\r/g, "");
  const body = /ig\.rated = (\(p\) => \{[^]*?\n {2}\});/.exec(own)[1];
  const views = { 1: { ratingKnown: true }, 2: { ratingKnown: false }, 3: { ratingKnown: false, est: { ratingLo: 60, ratingHi: 70 } } };
  const rated = new Function("safe", "ctx", "return " + body)((f, d) => { try { return f(); } catch (e) { return d; } }, { game: { get: () => (id) => views[id] } });
  assert.equal(rated({ id: 1, rating: 85.4 }), "85");
  assert.equal(rated({ id: 2, rating: 68 }), "?");
  assert.equal(rated({ id: 3, rating: 68 }), "60–70");
  assert.equal(rated({ id: 2, rating: 97, isUser: true }), "97");
  assert.equal(rated(null), "?");
  // no page writes one without asking (the draft's list does: one picks by it)
  assert.ok(!/String\(p\.rating\)/.test(read("plugins", "ingame", "ui", "match.js")));
  const comp = read("plugins", "ingame", "ui", "p-comp.js");
  assert.equal((comp.match(/cells: \[(?:(?!ig\.rated)[^\]])*[ ,]p\.rating\b/g) || []).length, 0, "tables of players");
  assert.ok(!/String\((?:Math\.round\()?p\.rating/.test(read("plugins", "ingame", "ui", "p-stats.js")));
});

test("transfers: the advice for asking more follows the game's own rule and the buyer's money", () => {
  const { askChance, askGood } = require("../core/plugins/ingame/ui/p-team.js");
  // a career with realism: 90 % up to 5 more, 60 % up to 15, 30 % up to 30, nothing above
  assert.deepEqual([1.05, 1.15, 1.3, 1.31].map((f) => askChance(100000 * f, 100000, 1e9, true)), ["good", "fair", "slim", "none"]);
  // without: surely up to 30 more, never above 40
  assert.deepEqual([1.3, 1.35, 1.4, 1.41].map((f) => askChance(100000 * f, 100000, 1e9, false)), ["good", "fair", "slim", "none"]);
  assert.equal(askChance(435000, 335000, 393000, false), "none", "nobody pays more than the club has");
  assert.equal(askGood(335000, 393000, true), 351750);
  assert.equal(askGood(335000, 393000, false), 393000);
});

test("what a plugin's action changes in the career goes to disk at once", async () => {
  const { Kernel } = require("../core/kernel/kernel");
  const { Logger } = require("../core/kernel/logger");
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "rlc-saves-"));
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0", dataDir: dir, logger: new Logger({ console: false }), pluginDirs: [] });
  let saves = 0;
  let match = false;
  let state = { mode: "manager" };
  kernel.game = { save: () => (saves++, true), matchRunning: () => match, state: () => state, careerType: () => "manager" };
  kernel.currentState = () => state;
  kernel.registerAction("x", "hire", (p) => p, { saves: true });
  kernel.registerAction("x", "view", () => ({ ok: true }));
  await kernel.invoke("x", "hire", { ok: true });
  assert.equal(saves, 1);
  await kernel.invoke("x", "hire", { ok: false, error: "no money" });
  await kernel.invoke("x", "view");
  assert.equal(saves, 1, "refused and only looked at: nothing to save");
  match = true;
  assert.equal(kernel.saveCareer(), false, "the game saves around a match itself");
  match = false;
  state = null;
  assert.equal(kernel.saveCareer(), false, "no career");
  // staff, academy, own tournaments, channels and titles: none of them may lean on the next day
  const must = { staff: ["hire", "fire", "autoTrain", "styleFocus"], "youth-academy": ["build", "enroll", "sign", "loan", "search"], tournaments: ["announce", "invite", "sponsor"], "creator-hub": ["yt.upload", "tw.live"], titles: ["pick", "customSave"] };
  for (const [id, names] of Object.entries(must)) {
    const src = read("plugins", id, "main.js");
    const parts = src.split("ctx.actions.register(").slice(1);
    for (const n of names) {
      const part = parts.find((p) => p.trimStart().startsWith(`"${n}"`));
      assert.match(part || "", /\{ saves: true \}/, `${id} ${n}`);
    }
  }
});

test("team: an agreed fee leads on to the contract, nobody is bid for twice, a fee is asked about first", () => {
  const team = read("plugins", "ingame", "ui", "p-team.js");
  assert.equal(team.split('agreed(bid) ? talk(page, "buy", bid.id, id)').length - 1, 2, "on the market and in the profile");
  assert.match(team, /key: "pl\/bid"[^\n]*off: agreed\(bid\) \? false : !!talkOf\(id\) \|\|/);
  assert.match(team, /x\.fee && !\(await ask\(/);
  assert.ok(!/key: "st\/hq"[^\n]*club-business/.test(team), "the headquarters are sold in the office, not among the club's shops");
  assert.match(read("plugins", "ingame", "ui", "p-career.js"), /ig\.toHq = /);
  assert.match(read("plugins", "ingame", "ui", "page.js"), /text\(cta\.sub\)/);
});

test("menu: a page that stands in two menus goes back to the one it was opened from", () => {
  const src = read("plugins", "ingame", "ui", "frame.js");
  const body = /const menuOf = \([^)]*\) => (\{[\s\S]*?\n  \});/.exec(src)[1];
  const menuOf = (level, id) => new Function("groups", "state", "id", body)(() => [{ id: "play", tabs: [{ id: "training" }] }, { id: "team", tabs: [{ id: "training" }, { id: "staff" }] }], { level }, id);
  assert.equal(menuOf("team", "training").id, "team");
  assert.equal(menuOf("play", "training").id, "play");
  assert.equal(menuOf("club", "staff").id, "team");
});

test("garage: a new name reaches the preset of now, focused colours keep their colour, finishes have pictures", () => {
  const garage = read("plugins", "ingame", "ui", "p-garage.js");
  assert.match(garage, /const now = presets\(\)\[at\];/, "the garage reads its presets anew while a name is typed");
  assert.match(garage, /list: key }\)\.list, id, true\)/);
  assert.ok(!read("plugins", "ingame", "css", "select.css").includes(".gr-paint"), "the red light would paint over the colour one stands on");
  assert.match(read("plugins", "car-presets", "main.js"), /"state", \(\) => \{[\s\S]{0,140}\}, \{ duringMatch: true \}/);
});

test("menu: Tab does what the page says it does, and opens the friends where it says nothing", () => {
  const src = read("plugins", "ingame", "ui", "frame.js");
  const line = /if \(a === "social"\) a = ([^;]+);/.exec(src)[1];
  const tab = (over) => {
    const o = { source: "keyboard", side: false, drawer: false, window: false, offers: true, ...over };
    return new Function("source", "shell", "state", "offers", "return " + line)(o.source, { sideOpen: o.side }, { drawer: o.drawer, window: o.window }, () => o.offers);
  };
  assert.equal(tab({}), "aux2");
  assert.equal(tab({ offers: false }), "menuR");
  assert.equal(tab({ source: "gamepad" }), "menuR", "a held triangle still opens the friends");
  assert.equal(tab({ side: true }), "menuR", "and it closes them again");
});

test("menu: Back out of a page that a button on another one opened leads to that one", () => {
  const { createTrail } = require("../core/plugins/ingame/ui/frame.js");
  const t = createTrail();
  t.go(null, "ranked.play"); // from the menu
  assert.equal(t.from("ranked.play"), null);
  t.go("ranked.play", "ranked.boards");
  t.go("ranked.boards", "hub.squad");
  assert.equal(t.back("hub.squad"), "ranked.boards");
  assert.equal(t.from("ranked.boards"), "ranked.play");
  assert.equal(t.back("ranked.boards"), "ranked.play");
  assert.equal(t.back("ranked.play"), null, "and from there to the menu");
  t.go("a", "b");
  assert.equal(t.back("c"), null, "another page is on screen by now");
  assert.equal(t.from("b"), null);
  t.go("a", "b");
  t.go(null, "b");
  assert.equal(t.from("b"), null, "opened from a menu: no way back to a page");
  for (let i = 0; i < 40; i++) t.go("p" + i, "p" + (i + 1));
  assert.equal(t.back("p40"), "p39");
});

test("ranked: a match that still waits stands on the page, the right column never runs out of the picture", () => {
  const page = read("plugins", "ingame", "ui", "ranked.js");
  assert.match(page, /const waits = !live && v\.pending \? v\.pending : null;/);
  assert.match(page, /view\.pending && view\.pending\.id/, "and the page is drawn again when it is gone");
  assert.match(page, /ig\.boardsOf\(m\)/);
  assert.match(read("plugins", "ingame", "ui", "own.js"), /el\.append\(box\);\s+fits\(box\);/);
  assert.match(read("plugins", "ingame", "css", "own.css"), /:is\(\.g-left, \.g-right\)\.g-fit \{/);
});

test("tournaments: finished ones stand newest first", () => {
  const src = read("plugins", "ingame", "ui", "p-comp.js");
  const cmp = /net: a\.money \? a\.money\.net : null \}\)\)\)\.sort\((\(a, b\) => .*?)\);\r?\n/.exec(src)[1];
  const list = [{ n: 1, startDate: "2026-12-09", endDate: "2026-12-13" }, { n: 2, startDate: "2026-12-16" }, { n: 3, startDate: "2026-12-18", endDate: "2026-12-21" }, { n: 4 }];
  assert.deepEqual(list.sort(new Function("return " + cmp)()).map((x) => x.n), [3, 2, 1, 4]);
});

test("messages wait while a series is simulated game by game: they told its end in the middle of it", async () => {
  const dom = install();
  try {
    const o = overlays();
    let series = {};
    dom.document.querySelector = (sel) => (sel === ".ow-seriessim" ? series : null);
    o.notify({ kicker: "Y", title: "lost to polska gurom" });
    assert.equal((o.noteList || []).length, 0);
    assert.equal(o.waiting.length, 1);
    o.notify({ title: "Saved", plain: true });
    assert.equal(o.noteList.length, 1, "a short word about what one just did is never held back");
    o.release();
    assert.equal(o.waiting.length, 1, "still on");
    series = null;
    o.release();
    assert.equal(o.waiting.length, 0);
    assert.equal(o.noteList.length, 2, "and now it comes");
    for (const n of [...o.noteList]) n.close();
    clearInterval(o.releaser);
  } finally {
    if (dom && dom.restore) dom.restore();
  }
});

test("full time: big is the series' score, the picked game stands under it", () => {
  const src = read("plugins", "ingame", "ui", "match.js");
  assert.match(src, /const series = list\.length > 1 && wins\.length === 2 \? wins : null;/);
  assert.match(src, /series \? series\[0\] : score\[0\]/);
  assert.match(src, /class: "m-one"/);
});

test("menu: a page that turns to another part while it is drawn is drawn once; both columns scroll", () => {
  const own = read("plugins", "ingame", "ui", "own.js").replace(/\r/g, "");
  assert.match(own, /const round = \(page\.round = \(page\.round \|\| 0\) \+ 1\);/);
  const at = own.indexOf("if (page.round !== round) return;");
  assert.ok(at > 0 && at < own.indexOf('L("Das liess sich nicht laden"'), "before anything of this round is painted");
});

test("menu: page changes made by a plugin have a way back too, and the settings lead back to where one was", () => {
  const src = read("plugins", "ingame", "ui", "frame.js").replace(/\r/g, "");
  const { createTrail } = require("../core/plugins/ingame/ui/frame.js");
  const body = /function walked\(id, menu\) \{([\s\S]*?)\n  \}/.exec(src)[1].replace(/\/\*\*.*?\*\//g, "");
  const tabs = new Map([["road", { section: "career" }], ["cups", { section: "career" }], ["set", { section: "settings" }]]);
  const state = { tabWas: "road", front: "tab/road", walked: "" };
  const trail = createTrail();
  const walked = new Function("shell", "state", "trail", "id", "menu", body).bind(null, { tabs }, state, trail);
  walked("cups");
  assert.equal(trail.from("cups"), "road");
  assert.equal(state.walked, "cups");
  Object.assign(state, { tabWas: "cups", front: "tab/cups" });
  walked("set");
  assert.equal(trail.from("cups"), "road", "the settings leave it alone");
  walked("road", true);
  assert.equal(trail.from("road"), null, "out of the menu");
  assert.match(src, /state\.from = state\.front\.startsWith\("tab\/"\) \? \(tab \? tab\.id : null\)/);
});

test("road to pro: being tired is told once, not after every game", () => {
  const Life = require("../core/plugins/road-to-pro/life.js");
  const r = { day: "2026-10-01", name: "x", stack: [], contacts: [], mateStats: {} };
  for (let i = 0; i < 9; i++) Life.played(r, "6Mans", false, [], "s" + i);
  const said = () => r.life.notes.filter((n) => /^Fatigue or tilt/.test(n.text)).length;
  assert.equal(said(), 1);
  r.life.energy = 100;
  r.life.tilt = 0;
  Life.played(r, "Ranked", true, [], "ok");
  for (let i = 0; i < 9; i++) Life.played(r, "6Mans", false, [], "t" + i);
  assert.equal(said(), 2, "the next tired spell is news again");
});

test("condition: the page does not say nothing moves the rating while the morale does", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "../core/plugins", f), "utf8");
  assert.match(read("ingame/ui/p-career.js"), /ex\.mods\.length \|\| ex\.morale \? t\(L\("Was dein Rating/);
  assert.match(read("wellbeing/ui.js"), /!ex\.mods\.length && !ex\.morale \?/);
});

test("sponsors: a player can accept an offer; the game's window call turned every player away", () => {
  const vm = require("vm");
  const os = require("os");
  const { Kernel } = require("../core/kernel/kernel");
  const { Logger } = require("../core/kernel/logger");
  const { GameAdapter } = require("../core/game/adapter");
  const calls = new Map([["accept-media-offer", () => ({ ok: false, error: "That is the manager's call." })]]);
  const box = vm.createContext({ ipcMain: { removeHandler: (id) => calls.delete(id), handle: (id, fn) => (assert.ok(!calls.has(id)), calls.set(id, fn)) } });
  vm.runInContext("var state = { mode: 'player', wallet: { balance: 100 } }, saved = 0; function snapshot() { return { career: state }; } function saveState() { saved++; }", box);
  const run = (code, v) => ((box.__v = v), vm.runInContext(code, box));
  const engine = { acceptMediaOffer: (s, id) => (id === 7 ? ((s.wallet.balance += 50), { ok: true, fee: 50 }) : { ok: false, error: "gone" }) };
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "rlc-spons-")), logger, pluginDirs: [] });
  new GameAdapter({ kernel, scopes: { main: run }, engine, logger: logger.child("game") }).attach();
  const accept = calls.get("accept-media-offer");
  const r = accept({}, { id: 7 });
  assert.equal(r.ok, true);
  assert.equal(r.career.wallet.balance, 150, "the fee is the player's, and the window gets the new state");
  assert.equal(run("saved"), 1, "a deal goes to disk");
  assert.equal(accept({}, { id: 8 }).error, "gone");
  assert.equal(run("saved"), 1);
});

test("texts: a plural in brackets follows its number, in the window and in the game's part", () => {
  const { fill } = require("../core/kernel/fill");
  const { createI18n } = require("../core/renderer/i18n");
  assert.equal(fill("Again in {n} day(s)", { n: 1 }), "Again in 1 day");
  assert.equal(fill("Again in {n} day(s)", { n: 3 }), "Again in 3 days");
  assert.equal(fill("Wieder in {n} Tag(en)", { n: 0 }), "Wieder in 0 Tagen");
  assert.equal(fill("{n} partida(s) simulada(s)", { n: 1 }), "1 partida simulada");
  assert.equal(fill("{club} offer {n} season(s){buy}.", { club: "A(b)", n: 2, buy: " (Full Buyout!)" }), "A(b) offer 2 seasons (Full Buyout!).", "names keep their brackets");
  assert.equal(fill("{a} (rest) {b}", { a: 5 }), "5 (rest) {b}");
  const i18n = createI18n("en");
  assert.equal(i18n.t({ de: "{n} Woche(n)", en: "{n} week(s)" }, { n: 1 }), "1 week");
});

test("loading a career: the plugins know it before its first picture is taken", () => {
  const vm = require("vm");
  const os = require("os");
  const { Kernel } = require("../core/kernel/kernel");
  const { Logger } = require("../core/kernel/logger");
  const { GameAdapter } = require("../core/game/adapter");
  const box = vm.createContext({});
  vm.runInContext("var state = null, name = 'old'; function snapshot() { return { name }; }", box);
  const run = (code, v) => ((box.__v = v), vm.runInContext(code, box));
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "rlc-first-")), logger, pluginDirs: [] });
  new GameAdapter({ kernel, scopes: { main: run }, engine: {}, logger: logger.child("game") }).attach();
  let loaded = 0;
  kernel.events.on("game:career-loaded", () => (loaded++, run("name = 'new'")));
  run("state = { mode: 'player' }");
  assert.equal(run("snapshot()").name, "new");
  run("snapshot()");
  assert.equal(loaded, 1, "told once");
});

test("friends: Q and E turn the panel's tabs, as it says beside them; the controller's button closes it", () => {
  const src = read("plugins", "ingame", "ui", "frame.js");
  const cond = /if \((\(action === "nextTab"[^\n]+)\) \{/.exec(src)[1];
  const closes = (action, keyboard, a = action) => new Function("action", "keyboard", "a", "return " + cond)(action, keyboard, a);
  assert.equal(closes("next", true), false);
  assert.equal(closes("prev", true), false);
  assert.equal(closes("nextTab", false), true);
  assert.equal(closes("options", false), true);
});

test("friends: the news say the date in the window's language", () => {
  const src = read("plugins", "social", "ui.js");
  const body = /const shortDate = \(d\) => (\{[\s\S]*?\n  \});/.exec(src)[1];
  const at = (l) => new Function("ctx", "d", body)({ i18n: { language: () => l } }, "2026-11-25");
  assert.equal(at("de"), "25.11.");
  assert.equal(at("en"), "25 Nov");
  assert.match(at("pl"), /25/);
});

test("make a video: no field shares its key with a kind of video, a locked one is not uploaded as the one before", () => {
  const src = read("plugins", "ingame", "ui", "p-life.js");
  const videos = read("plugins", "creator-hub", "videos.js") + read("plugins", "creator-hub", "main.js");
  const fields = [...src.matchAll(/key: "up\/([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(fields.length >= 5);
  for (const f of fields) assert.ok(!new RegExp(`id: "${f}"`).test(videos), `"up/${f}" is a video too`);
  assert.match(src, /if \(form\.need\) return ctx\.ui\.toast\(form\.need/);
});

test("Y: a site without a post to pick starts on its menu, not on the X", () => {
  const src = read("plugins", "ingame", "ui", "pad.js");
  const nav = src.indexOf('preferStart("#office-root .xs-nav")');
  const post = src.indexOf("preferStart('[data-focus-key^=\"ypost/\"]')");
  assert.ok(nav > 0 && post > nav, "newer rules come first: a post before the menu");
});

test("load career: it starts on a career, not on its Edit button", () => {
  const src = read("plugins", "ingame", "ui", "start.js");
  const rule = /first: (all\.some[^,]+),/.exec(src)[1];
  const first = (all, at) => all.filter((s, i) => new Function("all", "at", "s", "i", "return " + rule)(all, at, s, i)).map((s) => s.id);
  const all = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(first(all, ""), ["a"]);
  assert.deepEqual(first(all, "b"), ["b"]);
  assert.deepEqual(first(all, "deleted"), ["a"]);
});

test("settings: what was just set is what the window reads, a refused value changes nothing", async () => {
  const { createSettings } = require("../core/renderer/window-settings");
  const main = { a: 1 };
  const invoke = async (_t, action, p) => {
    if (action === "settings.describe") return [{ owner: "x", settings: [{ key: "a", value: main.a }] }];
    if (typeof p.value !== "number") throw new Error("expected a number");
    return (main.a = p.value);
  };
  const s = createSettings({ invoke, first: [{ owner: "x", settings: [{ key: "a", value: 1 }] }] });
  await s.set("x", "a", 2);
  assert.equal(s.get("x", "a"), 2);
  await assert.rejects(s.set("x", "a", "no"));
  assert.equal(s.get("x", "a"), 2);
  assert.equal(s.get("x", "nope"), undefined);
  await s.describe();
  assert.equal(s.get("x", "a"), 2);
});

test("a message's button: Space runs it where the menu says Space, not in the window where it says V", () => {
  const { Shell } = require("../core/renderer/shell");
  let ran = 0;
  const shell = (ingame) => ({ ingame, contextHints: new Map([["rlc.note", [{ action: "aux", key: "V", run: () => ran++ }]]]) });
  const run = (o, space) => Shell.prototype.runContextHint.call(o, "aux", space);
  assert.equal(run(shell(true), true), true);
  assert.equal(run(shell(false), true), false);
  assert.equal(run(shell(false), false), true, "the controller's button");
  assert.equal(ran, 2);
  const page = { ingame: false, contextHints: new Map([["page", [{ action: "aux", run: () => ran++ }]]]) };
  assert.equal(run(page, true), true, "what a page offers with Space");
});

test("windows: Enter that sends a field and closes the window does not press the button behind it", () => {
  const dom = install();
  try {
    const o = overlays();
    const w = o.show({ title: "Enter a code", render() {} });
    const press = (key) => {
      const e = { key, held: 0, preventDefault: () => e.held++, stopPropagation() {} };
      fire(w.el, "keydown", e);
      return e.held;
    };
    assert.equal(press("Enter"), 0, "open: the press is the window's own");
    w.close();
    assert.equal(press("a"), 0);
    assert.equal(press("Enter"), 1, "it was closed by this very press");
  } finally {
    dom.restore();
  }
});
