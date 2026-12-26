"use strict";

// Bot presets (core/plugins/bot-tuning: presets.js, preset-store.js and their part of main.js).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");

const PLUGIN = path.join(__dirname, "..", "core", "plugins", "bot-tuning");
const P = require(path.join(PLUGIN, "presets.js"));
const T = require(path.join(PLUGIN, "tuning.js"));
const { createStore } = require(path.join(PLUGIN, "preset-store.js"));

const plain = (v) => JSON.parse(JSON.stringify(v));
const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// ------------------------------------------------------------------ ranks and bots

test("bot presets: ranks run from the ladders' bottom up, Nexto stock is Grand Champion I, each rank stronger", () => {
  assert.equal(P.RANKS.length, 22);
  assert.equal(P.RANKS[0].id, "bronze-1");
  assert.equal(P.RANKS[21].id, "ssl");
  assert.ok(P.ratingOfRank("bronze-1") < 0, "Bronze is far below the weakest the game builds by itself (40)");
  assert.equal(P.ratingOfRank("gold-2"), 40, "that floor is about Gold II (the first live test: 40 beat Bronze players easily)");
  assert.ok(P.ratingOfRank("bronze-1") > -60, "and still above the ladders' weakest rungs");
  assert.ok(Math.abs(P.ratingOfRank("gc-1") - 90) < 0.1, "stock Nexto");
  for (let i = 1; i < P.RANKS.length; i++) {
    assert.ok(P.RANKS[i].theta > P.RANKS[i - 1].theta, `${P.RANKS[i].id} above ${P.RANKS[i - 1].id}`);
    assert.ok(P.ratingOfRank(P.RANKS[i].id) >= P.ratingOfRank(P.RANKS[i - 1].id));
  }
  // the scale is nearly flat between 75 and 82: ranks are spread by goal rate, so they still differ there
  assert.notEqual(T.thetaOn(P.DEFAULT_SCALE, P.ratingOfRank("champion-1")), T.thetaOn(P.DEFAULT_SCALE, P.ratingOfRank("champion-2")));
  assert.equal(P.ratingOfRank("nope"), null);
  assert.equal(P.rankOf({ rating: 90 }).rank.id, "gc-1");
  assert.equal(P.rankOf({ theta: -5 }).rank.id, "bronze-1");
  for (const r of P.RANKS) assert.ok(fs.existsSync(path.join(__dirname, "..", "core", "assets", r.icon)), `${r.icon} is there`);
});

test("bot presets: eleven bots, strongest first, the best one against an SSL", () => {
  const cat = P.catalogue({ ready: (id) => id !== "dice" });
  assert.equal(cat.length, 11);
  assert.equal(cat[0].id, "galactus");
  assert.equal(cat[cat.length - 1].id, "nexto");
  for (let i = 1; i < cat.length; i++) assert.ok(cat[i].theta <= cat[i - 1].theta);
  assert.equal(cat.find((b) => b.id === "dice").installed, false);
  assert.equal(cat.find((b) => b.id === "nexto").rank, "gc-1");
  assert.equal(cat.find((b) => b.id === "seerv6").team, true);
  const best = P.bestVsSsl(cat);
  assert.equal(best.id, "galactus");
  assert.ok(best.gap > 0 && best.goals > 1, "above our SSL level");
  // the game's live ladders win over the built-in numbers
  const live = P.catalogue({ ladders: { galactus: { name: "Galactus X", rungs: [{ theta: 1, rating: 80 }] } } });
  const g = live.find((b) => b.id === "galactus");
  assert.deepEqual([g.name, g.native, g.rank], ["Galactus X", 80, "champion-1"]);
});

// ------------------------------------------------------------------ the preset format

test("bot presets: clean keeps every value inside its limits and drops what it does not know", () => {
  const p = P.clean({
    name: "  Diamond\nfoes  ",
    bot: "skynet",
    rank: "wood-1",
    fine: 33,
    offset: -99,
    steady: 47,
    form: "chaos",
    manual: { on: true, reaction: 9999, pauses: -5, freezes: 91, random: 12 },
    team: { noBump: false, yieldWhen: "never" },
    chat: "loud",
    evil: "<script>",
  });
  assert.equal(p.name, "Diamond foes");
  assert.equal(p.bot, "auto");
  assert.equal(p.rank, "diamond-2");
  assert.equal(p.fine, 10);
  assert.equal(p.offset, -20);
  assert.equal(p.steady, 45);
  assert.equal(p.form, "normal");
  assert.deepEqual(p.manual, { on: true, reaction: 500, pauses: 0, freezes: 90, random: 10 });
  assert.equal(p.team.noBump, false);
  assert.equal(p.team.yieldWhen, "normal");
  assert.equal(p.chat, "normal");
  assert.equal(p.evil, undefined);
  assert.deepEqual(P.clean(null), P.blank());
  assert.deepEqual(P.clean(P.clean(p)), p, "stable");
});

test("bot presets: a shared code and a file come back as the same preset; anything else is refused", () => {
  const p = P.clean({ name: "Champ mates", bot: "ripple-1.1", rank: "champion-3", fine: 1.5, chat: "few" });
  const code = P.encode(p);
  assert.ok(code.startsWith(P.SHARE_PREFIX));
  assert.doesNotMatch(code, /[\s"]/, "one word, safe in any chat");
  assert.deepEqual(P.decode(code), p);
  assert.deepEqual(P.decode(`  ${code}\n`), p);
  assert.deepEqual(P.decode(JSON.stringify(P.toFile(p))), p, "a file's JSON pasted");
  assert.equal(P.decode("hello"), null);
  assert.equal(P.decode(P.SHARE_PREFIX + "!!!"), null);
  assert.equal(P.decode(JSON.stringify({ format: "something-else", name: "x" })), null);
  assert.equal(P.fromFile({ format: P.FORMAT, v: P.VERSION + 1, name: "future" }), null, "a newer format is not guessed");
  assert.equal(P.slug("Diamant-Gegner (Spät)!"), "diamant-gegner-spat");
  assert.equal(P.slug("Grösse ß"), "grosse-ss");
  assert.equal(P.slug("!!!"), "preset");
  assert.equal(P.slug({ de: "Silber", en: "Silver" }), "silver");
});

// ------------------------------------------------------------------ what a preset does

test("bot presets: a team's own preset goes first, a missing one falls back to every bot's, a test wins", () => {
  const all = P.clean({ name: "All", rank: "gold-2" });
  const opp = P.clean({ name: "Opp", rank: "gc-2" });
  const lookup = (id) => ({ "file:all": all, "file:opp": opp })[id] || null;
  let r = P.resolve({ all: "file:all", mates: "", opponents: "file:opp" }, lookup);
  assert.equal(r.mates.name, "All");
  assert.equal(r.opponents.name, "Opp");
  assert.deepEqual(r.ids, { mates: "file:all", opponents: "file:opp" });
  r = P.resolve({ all: "", mates: "file:gone", opponents: "" }, lookup);
  assert.deepEqual([r.mates, r.opponents], [null, null], "no preset: the normal settings");
  r = P.resolve({ all: "file:all", mates: "file:gone" }, lookup);
  assert.equal(r.mates.name, "All", "a deleted file does not leave a side without its general preset");
  r = P.resolve({ all: "file:all" }, lookup, { mates: null, opponents: opp });
  assert.deepEqual([r.mates, r.opponents.name, r.ids.opponents], [null, "Opp", "test"]);
  assert.equal(P.resolve({ all: "builtin:gold" }, (id) => P.builtin(id) && P.builtin(id).preset).opponents.rank, "gold-2");
});

test("bot presets: ignoring the skill fixes the strength; off keeps the career's; ranked keeps its own", () => {
  const fixed = P.planOf({ ignoreSkill: true, rank: "diamond-2", fine: 1, form: "strong", chemistry: true }, { mate: true });
  assert.equal(fixed.fixed, Math.round((P.ratingOfRank("diamond-2") + 1) * 10) / 10);
  assert.deepEqual([fixed.rating, fixed.form, fixed.chemistry, fixed.rival], [0, "off", false, false], "no form, chemistry or rival");
  const career = P.planOf({ ignoreSkill: false, offset: -4, form: "light", chemistry: true, rival: true }, { mate: false });
  assert.deepEqual([career.fixed, career.rating, career.form, career.chemistry, career.rival], [null, -4, "light", false, true]);
  const ranked = P.planOf({ ignoreSkill: true, rank: "bronze-1", manual: { on: true, reaction: 200 } }, { mate: false, ranked: true });
  assert.deepEqual([ranked.fixed, ranked.manual, ranked.rating], [null, null, 0], "the MMR decides in ranked");
  assert.equal(P.planOf({ bot: "auto" }, { mate: true }).teamOnly, true);
  assert.equal(P.planOf({ bot: "fury" }, { mate: true }).teamOnly, false, "a bot chosen by name plays as chosen");
  assert.equal(P.planOf({ manual: { on: true } }).s, 0, "handicaps by hand: no steady transform on top");
});

test("bot presets: the team rules and chat of a match come from the team-mates' preset", () => {
  const cfg = { rules: { noBump: true, yieldBall: true, yieldWhen: "normal", boostDiscipline: true, passHelp: true, teamwork: false }, chatAmount: "normal", chatOpponents: false };
  const mates = P.clean({ team: { noBump: false, yieldBall: true, yieldWhen: "late", boostDiscipline: false, passHelp: true, teamwork: false }, chat: "off" });
  const opps = P.clean({ team: { teamwork: true }, chat: "many" });
  const out = P.withPresets(cfg, { mates, opponents: opps });
  assert.deepEqual(out.rules, { noBump: false, yieldBall: true, yieldWhen: "late", boostDiscipline: false, passHelp: true, teamwork: true });
  assert.equal(out.chatAmount, "off");
  assert.equal(out.chatOpponents, true);
  assert.deepEqual(P.withPresets(cfg, { mates: null, opponents: null }), { ...cfg, rules: cfg.rules }, "no presets: as it was");
  assert.equal(cfg.rules.teamwork, false, "the settings themselves are not touched");
});

test("bot presets: handicaps by hand become the bot's strength, inside what the Python accepts", () => {
  const m = { on: true, reaction: 250, pauses: 20, freezes: 30, random: 40 };
  assert.deepEqual(P.manualStrength({ delay: 10, hesitate: 0.5 }, m, "pack"), { delay: 30, hesitate: 0.3, hold: 0.2 });
  const rp = P.manualStrength({ blend: 0.4, temperature: 1, delay: 12, hesitate: 0 }, m, "ripple");
  assert.deepEqual(rp, { blend: 0.4, temperature: 0.55, delay: 30, hesitate: 0.3, hold: 0.2 });
  const nx = P.manualStrength({ beta: 0.64, delay: 25, tickSkip: 13, commit: 0.5 }, m, "nexto");
  assert.deepEqual(nx, { beta: 0.8, delay: 30, tickSkip: 13, commit: 0.5, hold: 0.5 }, "Nexto's freezes are held evenly");
  assert.equal(P.manualStrength({}, { reaction: 99999 }, "pack").delay, T.RELAY.delay[1]);
  const stock = { stock: true };
  assert.equal(P.manualStrength(stock, { on: true }, "ripple"), stock, "nothing held back: the stock bot");
  assert.deepEqual(P.manualStrength(stock, { on: true, reaction: 100 }, "ripple"), { blend: 1, temperature: 0.25, delay: 12, hesitate: 0 });
  assert.equal(P.ticksOf(1000 / 120), 1);
});

test("bot presets: built in, one per rank tier and one as in the game", () => {
  const ids = P.BUILTIN.map((b) => b.id);
  assert.deepEqual(ids, ["builtin:bronze", "builtin:silver", "builtin:gold", "builtin:platinum", "builtin:diamond", "builtin:champion", "builtin:gc", "builtin:ssl", "builtin:game"]);
  for (const b of P.BUILTIN) {
    assert.deepEqual(P.clean(b.preset), b.preset, `${b.id} is a clean preset`);
    assert.ok(b.preset.name.de && b.preset.name.en, `${b.id} has a name in both languages`);
    assert.doesNotMatch(JSON.stringify(b.preset), /ß/, "German texts use ss");
  }
  assert.equal(P.builtin("builtin:ssl").preset.rank, "ssl");
  const game = P.builtin("builtin:game").preset;
  assert.deepEqual([game.ignoreSkill, game.steady, game.chat, game.team.noBump], [false, 0, "off", false]);
});

// ------------------------------------------------------------------ the folder

test("bot presets: the folder: one file per preset, new names never overwrite, broken files are only listed", () => {
  const dir = path.join(tmp("rlc-bp-"), "bot-presets");
  const store = createStore(dir);
  assert.deepEqual(store.list(), [], "no folder yet: nothing, no error");
  const a = store.save({ name: "Diamond foes", rank: "diamond-1" });
  const b = store.save({ name: "Diamond foes", rank: "diamond-3" });
  assert.equal(a, "file:diamond-foes");
  assert.equal(b, "file:diamond-foes-2");
  assert.equal(store.get(b).rank, "diamond-3");
  const file = JSON.parse(fs.readFileSync(path.join(dir, "diamond-foes.json"), "utf8"));
  assert.equal(file.format, P.FORMAT, "the file says what it is");
  assert.equal(store.save({ name: "Renamed", rank: "gold-1" }, a), a, "saving over its own file keeps the id");
  assert.equal(store.get(a).name, "Renamed");
  assert.throws(() => store.save({ name: "  " }), /name/);
  fs.writeFileSync(path.join(dir, "broken.json"), "{ nope");
  fs.writeFileSync(path.join(dir, "other.json"), JSON.stringify({ format: "car-preset" }));
  fs.writeFileSync(path.join(dir, "Mein Preset.json"), JSON.stringify(P.toFile({ name: "Handmade" })));
  fs.writeFileSync(path.join(dir, "notes.txt"), "not a preset");
  const list = store.list();
  const by = Object.fromEntries(list.map((x) => [x.file, x]));
  assert.equal(by["broken.json"].error, "read");
  assert.equal(by["other.json"].error, "format");
  assert.equal(by["Mein Preset.json"].error, "name", "a name we cannot use as an id is shown, not used");
  assert.equal(by["notes.txt"], undefined);
  assert.equal(by["diamond-foes-2.json"].preset.rank, "diamond-3");
  assert.ok(store.get("builtin:gold"), "built-in presets come from the code");
  assert.equal(store.remove("builtin:gold"), false, "and cannot be deleted");
  assert.equal(store.get("file:../secrets"), null, "no way out of the folder");
  assert.equal(store.remove("file:../../x"), false);
  assert.equal(store.remove(b), true);
  assert.equal(store.get(b), null);
  assert.ok(fs.existsSync(path.join(dir, "broken.json")), "broken files are left alone");
  assert.equal(createStore(null).list().length, 0);
  assert.throws(() => createStore(null).save({ name: "x" }), /folder/);
});

// ------------------------------------------------------------------ the plugin in a fake game

function packLadder() {
  const rung = (theta, rating, delay, hesitate) => ({ theta, rating, delay, hesitate });
  return {
    name: "Test bot",
    kind: "pack",
    rungs: [rung(3.0, 108, 0, 0), rung(2.2, 97, 15, 0), rung(1.4, 87, 30, 0), rung(0.4, 69, 45, 0), rung(-0.3, 63, 45, 0.45), rung(-2.0, 20, 45, 0.8), rung(-3.3, -60, 45, 0.95)],
  };
}
/** the game's way, in short: the settings straight between the two rungs around a rating */
function strengthAt(ladder, rating) {
  const r = ladder.rungs;
  if (rating >= r[0].rating) return { delay: r[0].delay, hesitate: r[0].hesitate };
  let i = 0;
  while (i < r.length - 2 && rating < r[i + 1].rating) i++;
  const a = r[i];
  const b = r[i + 1];
  const w = Math.max(0, Math.min(1, (a.rating - rating) / (a.rating - b.rating)));
  return { delay: Math.round(a.delay + (b.delay - a.delay) * w), hesitate: Math.round((a.hesitate + (b.hesitate - a.hesitate) * w) * 100) / 100 };
}

function fakeGame(opts = {}) {
  const test1 = packLadder();
  const fury = { ...packLadder(), name: "Fury" };
  const bots = { test: test1, fury };
  const pb = {
    load: () => ({ ladders: { floor: 40, scale: P.DEFAULT_SCALE, bots }, assignments: { playstyles: { fury: { main: "anticipate", plus: true } }, playstyleNames: { anticipate: "Anticipate" } } }),
    playerStrength: (player, rating) => ({ id: "test", ladder: test1, strength: strengthAt(test1, rating), form: strengthAt(test1, rating + 10), worse: strengthAt(test1, rating - 20) }),
    switchStrengths: (player, rating) => [pb.playerStrength(player, rating)],
    strengthOn: (l, rating) => strengthAt(l, rating),
    formOn: (l, rating) => strengthAt(l, rating + 10),
    worseOn: (l, rating) => strengthAt(l, rating - 20),
    reaches: (l, rating) => rating <= l.rungs[0].rating + 1,
    switchGroup: (id) => [id],
  };
  const make = (src, extra = {}) => {
    const sandbox = vm.createContext(extra);
    vm.runInContext(src, sandbox);
    return {
      run: (c, value) => {
        sandbox.__v = value;
        return vm.runInContext(c, sandbox);
      },
    };
  };
  const league = make(`
    function userSideId(s, fx) { return s.userTeamId; }
    function teamById(s, id) { return s.teams.find(function (t) { return t.id === id; }) || null; }
    function lineupFor(s, team, fx) { return team ? team.lineup.slice() : []; }
    function sideLineup(s, fx) { return teamById(s, s.userTeamId).lineup.slice(); }
    function botRating(r, difficulty) { return r + ((difficulty && difficulty.shift) || 0); }
  `);
  const engine = { botRating: league.run("botRating") };
  const main = make(
    `
    var KICK_OFF_READY = true;
    var state = {
      mode: "player", userPlayerId: 1, userTeamId: 10, pendingMatch: 5, currentDate: "2027-01-10", kickoff: ${opts.kickoff ? "{ kits: {} }" : "undefined"},
      fixtures: [{ id: 5, homeId: 10, awayId: 20, kickoff: ${!!opts.kickoff} }],
      teams: [{ id: 10, lineup: [1, 2, 3] }, { id: 20, lineup: [4, 5, 6] }],
      players: [
        { id: 1, name: "Me", teamId: 10, rating: 70 },
        { id: 2, name: "Pal", teamId: 10, rating: 60 },
        { id: 3, name: "Mate", teamId: 10, rating: 85 },
        { id: 4, name: "Opp A", teamId: 20, rating: 60 },
        { id: 5, name: "Opp B", teamId: 20, rating: 95 },
        { id: 6, name: "Opp C", teamId: 20, rating: 50 }
      ]
    };
    var calls = [];
    function botReady(ladder) { return true; }
    function strengthForRating(r, x) { return { beta: 0.64, delay: 25, tickSkip: 13, commit: 0.5 }; }
    function botTomlFor(player, points, difficulty, slot) {
      var pb = require("./setup/player-bots");
      var rating = engine.botRating(player.rating + (Number(points) || 0), difficulty);
      calls.push({ name: player.name, rating: rating, slot: slot, system: difficulty && difficulty.botSystem, own: pb.playerStrength(player, rating), nexto: strengthForRating(rating, 0) });
      return "toml-" + slot;
    }
    function saveState() { return true; }
    var played = [];
    function playMatch(id, basic) { played.push(id); return true; }
  `,
    { require: (p) => (p === "./setup/player-bots" ? pb : null), engine }
  );
  return { league, main, pb, engine };
}

function start(game, settings = {}) {
  const base = tmp("rlc-bp-k-");
  const builtin = path.join(base, "builtin");
  fs.cpSync(PLUGIN, path.join(builtin, "bot-tuning"), { recursive: true });
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.main.run, league: game.league.run }, engine: game.engine, logger: logger.child("game") }).attach();
  kernel.start();
  for (const [k, v] of Object.entries({ dayForm: "off", chemistry: false, rival: false, strengthOpponents: 0, ...settings })) kernel.settings.set("bot-tuning", k, v);
  return { kernel, base };
}
const build = (game, idx, slot, diff = {}) => game.main.run(`calls.length = 0; botTomlFor(state.players[${idx}], 0, ${JSON.stringify(diff)}, "${slot}"); calls[0]`);

test("bot presets: in a match: the opponents' preset fixes their strength, whatever the player and difficulty", () => {
  const game = fakeGame();
  const { kernel } = start(game, { presetOpponents: "builtin:diamond" });
  const want = P.ratingOfRank("diamond-2");
  const a = plain(build(game, 3, "t1s0", { shift: -12 }));
  const b = plain(build(game, 4, "t1s1", { shift: 7 }));
  assert.equal(a.rating, want, "a 60 player at an easy difficulty");
  assert.equal(b.rating, want, "a 95 player at a hard one: the same Diamond bot");
  const mate = plain(build(game, 1, "t0s0", { shift: 0 }));
  assert.equal(mate.rating, 60, "the team-mates keep the normal settings");
  // every bot gets the preset when it is for everybody; the team's own goes first
  kernel.settings.set("bot-tuning", "presetAll", "builtin:gold");
  assert.equal(plain(build(game, 1, "t0s0")).rating, P.ratingOfRank("gold-2"));
  assert.equal(plain(build(game, 4, "t1s1")).rating, want);
  kernel.stop();
});

test("bot presets: below the game's floor the bot comes from its ladder's lower rungs, never Nexto", () => {
  const game = fakeGame();
  const { kernel } = start(game, { presetOpponents: "builtin:bronze", consistent: false });
  const b = plain(build(game, 3, "t1s0"));
  assert.equal(b.rating, P.ratingOfRank("bronze-2"));
  assert.ok(b.own && b.own.id, "a ladder bot, not Nexto (it cannot go below the floor)");
  const held = (st) => (st.hesitate || 0) + (st.hold || 0);
  assert.ok(held(b.own.strength) >= 0.75 && b.own.strength.delay === T.RELAY.delay[1], "from the rungs below the floor: inputs held most of the time, the latest reactions");
  assert.deepEqual([b.own.form.delay, held(b.own.form)], [b.own.strength.delay, held(b.own.strength)], "the same all match");
  // at Gold II and above: as before
  kernel.settings.set("bot-tuning", "presetOpponents", "builtin:gold");
  const g = plain(build(game, 3, "t1s0"));
  assert.equal(g.own, null, "Nexto, natively the closest above");
  kernel.stop();
});

test("bot presets: in a match: a bot by name, Nexto capped at its level, handicaps set by hand", async () => {
  const game = fakeGame();
  const { kernel } = start(game);
  // the page's actions work outside a match only (the game locks them while one is pending)
  const outside = async (fn) => {
    game.main.run("state.pendingMatch = null");
    try {
      return await fn();
    } finally {
      game.main.run("state.pendingMatch = 5");
    }
  };
  const save = (preset) => outside(async () => (await kernel.invoke("bot-tuning", "presets.save", { preset })).id);
  const assign = (target, id) => outside(() => kernel.invoke("bot-tuning", "presets.assign", { target, id }));
  const fury = await save({ name: "Fury mates", bot: "fury", ignoreSkill: false, offset: 0, steady: 0, form: "off" });
  await assign("mates", fury);
  const pal = plain(build(game, 1, "t0s0", { botSystem: "classic" }));
  assert.equal(pal.own.id, "fury", "the preset's bot, even where the game would have played another");
  assert.equal(pal.system, "players", "the classic system can only play Nexto or Ripple");
  assert.equal(pal.rating, 60, "skill not ignored: the player's own strength");

  const nexto = await save({ name: "Nexto foes", bot: "nexto", ignoreSkill: true, rank: "ssl" });
  await assign("opponents", nexto);
  const opp = plain(build(game, 4, "t1s1"));
  assert.equal(opp.own, null, "Nexto: the game's own fallback plays it");
  assert.equal(opp.rating, T.NEXTO_NATIVE, "SSL asked, but Nexto plays at most at its own level");

  const hand = await save({ name: "By hand", bot: "fury", manual: { on: true, reaction: 250, pauses: 0, freezes: 20, random: 0 } });
  await assign("opponents", hand);
  const h = plain(build(game, 3, "t1s0"));
  assert.deepEqual(h.own.strength, { delay: 30, hesitate: 0.2 }, "exactly what was set (no relay here: no Python)");
  assert.deepEqual(h.nexto, { beta: 1, delay: 30, tickSkip: 13, commit: 0.5 }, "the Nexto stand-in too");

  // the log says which preset played
  await new Promise((r) => setTimeout(r, 10));
  const last = await kernel.invoke("bot-tuning", "last");
  assert.match(last.join("|"), /Opp A \(t1s0\): preset "By hand"/);

  // a deleted preset leaves the normal settings behind
  game.main.run("state.pendingMatch = null");
  assert.deepEqual(plain(await kernel.invoke("bot-tuning", "presets.remove", { id: hand })), { ok: true });
  assert.equal(kernel.settings.get("bot-tuning", "presetOpponents"), "");
  await assert.rejects(kernel.invoke("bot-tuning", "presets.assign", { target: "opponents", id: "file:gone" }), /unknown preset/);
  await assert.rejects(kernel.invoke("bot-tuning", "presets.assign", { target: "referee", id: "" }), /target/);
  kernel.stop();
});

test("bot presets: the page's state, the draft and the quick test (only for the next Kick Off match)", async () => {
  const game = fakeGame();
  const { kernel, base } = start(game);
  game.main.run("state.pendingMatch = null");
  const st = plain(await kernel.invoke("bot-tuning", "presets.state"));
  assert.ok(st.folder.startsWith(path.join(base, "data")), "outside an install: the plugin's own files folder");
  assert.equal(st.builtin.length, P.BUILTIN.length);
  assert.equal(st.bots.list.length, 11);
  assert.equal(st.bots.list.find((b) => b.id === "fury").style.name, "Anticipate");
  assert.equal(st.bots.list.find((b) => b.id === "dice").installed, false, "not in the game's ladders: not installed");
  assert.equal(st.bots.best.id, "galactus");
  assert.equal(st.ranks.length, 22);
  assert.deepEqual([st.inCareer, st.kickoff, st.draft, st.test], [true, true, null, null]);

  await kernel.invoke("bot-tuning", "presets.draft", { id: null, preset: { name: "Work", rank: "platinum-3" } });
  const again = plain(await kernel.invoke("bot-tuning", "presets.state"));
  assert.equal(again.draft.preset.rank, "platinum-3", "the draft survives the menu and the test match");

  // armed in a career: nothing changes there (the quick test is a Kick Off match)
  await kernel.invoke("bot-tuning", "presets.test", { preset: { rank: "bronze-1" }, sides: "both", minutes: 1 });
  game.main.run("state.pendingMatch = 5");
  assert.equal(plain(build(game, 3, "t1s0")).rating, 60);
  // in Kick Off: both sides play the test preset
  game.main.run("state.kickoff = { kits: {} }");
  const bronze = P.ratingOfRank("bronze-1");
  assert.equal(plain(build(game, 3, "t1s0")).rating, bronze);
  assert.equal(plain(build(game, 1, "t0s0")).rating, bronze);
  // the test's length goes on its Kick Off match (the career settings plugin sets the clock from it)
  game.main.run("state.fixtures[0].kickoff = true; playMatch(5, false)");
  assert.equal(game.main.run("state.fixtures[0].rlcMinutes"), 1);
  // "finished" comes as soon as Rocket League has the match: the test still counts for its bots
  kernel.events.emit("game:match-finished", { state: game.main.run("state"), ok: true });
  assert.equal(plain(build(game, 3, "t1s0")).rating, bronze);
  // the next match is a normal one again
  game.main.run("playMatch(5, false)");
  assert.equal(game.main.run("state.fixtures[0].rlcMinutes"), 1, "(the old fixture keeps what it had)");
  assert.equal(plain(build(game, 3, "t1s0")).rating, 60);
  kernel.stop();
});

test("bot presets: SeerV6 plays only when a preset names it (it unpacks at every match, and the match waits: issue 78)", async () => {
  const at = (rating, name) => ({ ...packLadder(), name, rungs: [{ ...packLadder().rungs[0], rating }, ...packLadder().rungs.slice(1).filter((r) => r.rating < rating)] });
  const world = (settings) => {
    const game = fakeGame();
    const data = game.pb.load();
    const bots = data.ladders.bots;
    Object.assign(bots, { seerv6: at(99.2, "SeerV6"), "ripple-1.1": at(112, "Ripple 1.1") });
    game.pb.load = () => data;
    const seer = (rating) => ({ id: "seerv6", ladder: bots.seerv6, strength: strengthAt(bots.seerv6, rating), form: strengthAt(bots.seerv6, rating), worse: strengthAt(bots.seerv6, rating) });
    const rain = (rating) => ({ ...seer(rating), id: "test", ladder: bots.test });
    game.pb.playerStrength = (_player, rating) => seer(rating);
    game.pb.switchStrengths = (_player, rating) => [seer(rating), rain(rating)];
    return { game, kernel: start(game, settings).kernel };
  };
  for (const nativeFirst of [true, false])
    for (const teamBots of [true, false]) {
      const { game, kernel } = world({ nativeFirst, teamBots });
      for (const [idx, slot] of [[1, "t0s0"], [2, "t0s1"], [3, "t1s0"], [4, "t1s1"]]) {
        const own = plain(build(game, idx, slot)).own;
        assert.notEqual(own && own.id, "seerv6", `player ${idx}, native first ${nativeFirst}, team bots ${teamBots}`);
      }
      kernel.stop();
    }
  // named by a preset it plays, and the player's other bots are the ones of the game
  const { game, kernel } = world({});
  game.main.run("state.pendingMatch = null"); // no saving during a match
  const saved = await kernel.invoke("bot-tuning", "presets.save", { preset: { name: "Seer", bot: "seerv6", ignoreSkill: false } });
  kernel.settings.set("bot-tuning", "presetAll", saved.id);
  game.main.run("state.pendingMatch = 5");
  assert.equal(plain(build(game, 4, "t1s1")).own.id, "seerv6");
  kernel.stop();
});
