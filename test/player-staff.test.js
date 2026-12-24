"use strict";

/**
 * Personal staff (core/plugins/player-staff): the rules alone, then the plugin in a kernel with a small stand-in game:
 * hiring through the wallet, paydays, the effects through the shared career (training, morale, rating, condition,
 * absences), talks, team-mates, the clash with the club coach, the analyst's report, leaving.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const M = require("../core/plugins/player-staff/model");
const X = require("../core/plugins/player-staff/texts");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");
const { validateManifest } = require("../core/kernel/manifest");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "player-staff");
const plain = (v) => JSON.parse(JSON.stringify(v));

// ------------------------------------------------------------------ the rules

test("player staff manifest: valid, player career only, Swiss spelling everywhere", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  const { errors, warnings, manifest } = validateManifest(raw);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(manifest.careers, ["player"]);
  for (const s of raw.settings) assert.ok(s.label.de && s.label.en && s.section, `${s.key}: labels and a section`);
  const all = fs.readdirSync(PLUGIN_DIR).map((f) => fs.readFileSync(path.join(PLUGIN_DIR, f), "utf8")).join("\n");
  assert.ok(!all.includes("ß"), "no ß anywhere");
});

test("player staff model: wages follow the user's wage, the market is the same for the same day, never a name twice", () => {
  assert.deepEqual(M.TIERS.map((t) => M.wageFor(t, 1700)), [150, 300, 550].map((x, i) => Math.max(M.WAGE.min[i], x)));
  assert.ok(M.wageFor(3, 1700) > M.wageFor(2, 1700) && M.wageFor(2, 1700) > M.wageFor(1, 1700));
  assert.ok(M.wageFor(2, 1700, "high") > M.wageFor(2, 1700) && M.wageFor(2, 1700, "low") < M.wageFor(2, 1700));
  assert.equal(M.wageFor(1, 0), M.WAGE.min[0], "a minimum without a wage");
  const a = M.market("physio", "2026-02-25:1", 1700);
  assert.deepEqual(a, M.market("physio", "2026-02-25:1", 1700), "seeded");
  assert.deepEqual(a.map((c) => c.tier), [1, 2, 3]);
  assert.equal(new Set(a.map((c) => c.id)).size, 3);
  const taken = a.map((c) => c.name);
  const b = M.market("physio", "2026-02-25:1", 1700, "normal", taken);
  assert.ok(b.every((c) => !taken.includes(c.name)), "names already in the staff are not offered again");
  for (const c of a) assert.ok(M.MANNERS.includes(c.manner) && c.wage % 50 === 0);
});

test("player staff model: effects grow with the tier, the setting and his opinion of the user, and stay small", () => {
  const p = (tier) => ({ role: "coach", tier });
  assert.ok(M.effect(p(3), "training") > M.effect(p(2), "training") && M.effect(p(2), "training") > M.effect(p(1), "training"));
  assert.equal(M.effect(p(2), "training", { opinion: 0 }), 0.12);
  assert.ok(M.effect(p(2), "training", { opinion: 100 }) > M.effect(p(2), "training", { opinion: -100 }));
  assert.ok(M.effect(p(2), "training", { focused: true }) > M.effect(p(2), "training"));
  assert.equal(M.effect(p(2), "training", { strength: "low" }), 0.06);
  assert.equal(M.effect(null, "training"), 0);
  assert.equal(M.effect(p(2), "nope"), 0);
  assert.ok(M.effect({ role: "coach", tier: 3 }, "training", { strength: "high", opinion: 100, focused: true }) < 0.5, "even at the top a small extra");
  assert.deepEqual([M.moodFactor(-100), M.moodFactor(0), M.moodFactor(100)], [0.85, 1, 1.15]);
});

test("player staff model: paydays, talks with cooldowns, advice and every line in both languages", () => {
  assert.deepEqual(M.payday(true, 1), { opinion: 1, unpaid: 0, quits: false });
  assert.deepEqual(M.payday(false, 0), { opinion: -15, unpaid: 1, quits: false });
  assert.equal(M.payday(false, 1).quits, true, "two in a row");
  assert.deepEqual(M.talkReady(null, "praise", "2026-03-01"), { ok: true, left: 0 });
  assert.deepEqual(M.talkReady("2026-03-01", "praise", "2026-03-05"), { ok: false, left: 6 });
  assert.equal(M.talkReady("2026-03-01", "praise", "2026-03-11").ok, true);
  assert.equal(M.pushFocuses(20), true);
  assert.equal(M.pushFocuses(-5), false);
  assert.equal(M.quits(-50), true);
  assert.equal(M.quits(-10), false);
  // every key the model can produce has a text
  const keys = new Set();
  for (const role of M.ROLES) {
    for (const c of [{ fatigue: 80 }, { fitness: 40 }, { mind: 30 }, {}, { fatigue: 70 }]) for (const next of [null, 1, 5]) for (const form of [-2, 0, 3]) keys.add(M.adviceFor(role, c, next, form).key);
    for (const won of [true, false]) for (const m of [1, 4]) keys.add(M.afterSeries(role, won, won ? m : -m).key);
  }
  for (const k of ["physio.mate", "mental.mate", "coach.session", "praise", "push.focus", "push.hurt", "raise", "work", "hired", "fired", "quit.unpaid", "quit.mood", "unpaid", "clash.ask", "clash.club", "clash.own"]) keys.add(k);
  for (const k of keys) {
    assert.ok(X.LINES[k], `text for ${k}`);
    assert.ok(X.LINES[k].de && X.LINES[k].en, `${k} in both languages`);
  }
  assert.equal(X.line("work", "de", { mate: "Zen" }), "Ich arbeite die nächsten Tage auch mit Zen.");
});

test("player staff model: on their own they help the team-mate who needs it; clashes more likely with a cold club coach", () => {
  const rand = M.rng("x");
  const mates = [{ id: 2, name: "A", fatigue: 30, mind: 70 }, { id: 3, name: "B", fatigue: 75, mind: 40 }];
  assert.equal(M.weeklyInitiative("physio", mates, rand).mate.id, 3);
  assert.equal(M.weeklyInitiative("mental", mates, rand).mate.id, 3);
  assert.equal(M.weeklyInitiative("physio", [{ id: 2, fatigue: 10 }], rand), null, "nobody tired: nothing");
  assert.equal(M.weeklyInitiative("analyst", mates, rand), null);
  assert.ok(M.clashChance(-80, "demanding") > M.clashChance(50, "calm"));
  assert.ok(M.clashChance(-100, "demanding") <= 0.25);
  assert.deepEqual(M.workWith("physio", 2).nudge, { fatigue: -10, fitness: 5 });
});

// ------------------------------------------------------------------ the plugin in a stand-in game

function fakeGame(state) {
  const sandbox = vm.createContext({});
  vm.runInContext(
    `
    var state = null;
    function isPlayerCareer(s) { return s.mode === "player"; }
    function pushInbox(s, m) { s.inbox.push(m); }
    function pushNews(s, rand, n) { s.news.unshift(n); }
    function saveState() { return true; }
    function matchRating(p) { return p.rating; }
    function adjustMorale(p, d) { p.morale = (p.morale || 60) + d; return p.morale; }
    function grantXp(s, xp) { s.xp = (s.xp || 0) + xp; }
    function applyDrillSession(s) { grantXp(s, 100); return { ok: true }; }
    function startAbsence(s, rand, p, reason, days) { p.absence = { days: days }; return days; }
    function lineupFor(s, t) { return t.playerIds.slice(0, 3); }
  `,
    sandbox
  );
  const run = (code, v) => {
    sandbox.__v = v;
    return vm.runInContext(code, sandbox);
  };
  run("state = JSON.parse(__v)", JSON.stringify(state));
  return { run, state: () => sandbox.state };
}

function boot(game, extra = []) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-pstaff-"));
  const builtin = path.join(base, "builtin");
  for (const id of ["player-staff", ...extra]) {
    const dir = path.join(__dirname, "..", "core", "plugins", id);
    fs.mkdirSync(path.join(builtin, id), { recursive: true });
    for (const f of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, f)).isFile()) fs.copyFileSync(path.join(dir, f), path.join(builtin, id, f));
  }
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.2.0-beta.99", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: game.run, league: game.run }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  const p = kernel.plugins.get("player-staff");
  assert.equal(p.status, "active", p.problems.join("; "));
  return kernel;
}

function playerCareer(balance = 20000) {
  const p = (id, teamId, rating, extra) => ({ id, name: "P" + id, teamId, rating, morale: 60, form: 0, season: { goals: 3 }, ...extra });
  return {
    mode: "player",
    currentDate: "2026-02-25",
    userTeamId: 10,
    userPlayerId: 1,
    wallet: { balance },
    inbox: [],
    news: [],
    teams: [
      { id: 10, name: "Mine", playerIds: [1, 2, 3] },
      { id: 20, name: "Them", playerIds: [21, 22, 23] },
    ],
    players: [p(1, 10, 75, { name: "ikwy", isUser: true, wage: 1700 }), p(2, 10, 74, { name: "Zen" }), p(3, 10, 73, { name: "Vatira" }), p(21, 20, 80), p(22, 20, 79), p(23, 20, 78)],
    fixtures: [{ id: 7, date: "2026-02-27", played: false, homeId: 10, awayId: 20, bestOf: 5, homeWins: 0, awayWins: 0 }],
  };
}
const advance = (kernel, game, date) => {
  game.run("state.currentDate = __v", date);
  kernel.events.emit("game:day-advanced", { state: game.state() });
};
const inv = (kernel, name, payload) => kernel.invoke("player-staff", name, payload).then(plain);

test("player staff: hire from the market, paid every 7 days, effects through the shared career", async () => {
  const game = fakeGame(playerCareer());
  const kernel = boot(game);
  advance(kernel, game, "2026-02-25");
  let v = await inv(kernel, "view");
  assert.equal(v.market.coach.length, 3);
  assert.ok(v.market.coach.every((c) => c.effects.training > 0), "a candidate shows what they bring");
  assert.deepEqual(v.staff, { coach: null, mental: null, physio: null, analyst: null, social: null });

  // hire one of each (tier II)
  const before = game.state().wallet.balance;
  let fees = 0;
  for (const role of M.ROLES) {
    const c = v.market[role][1];
    const r = await inv(kernel, "hire", { role, id: c.id });
    assert.equal(r.ok, true);
    fees += c.wage;
  }
  assert.equal(game.state().wallet.balance, before - fees, "one week's wage each to sign");
  v = await inv(kernel, "view");
  assert.ok(M.ROLES.every((r) => v.staff[r] && v.staff[r].opinion === 10), "they start liking the user a little");
  assert.ok(v.feed.length >= 4 && v.feed[0].text.length > 10);
  assert.equal(v.weekly, fees);

  // coach: more XP from a drill
  game.run("state.xp = 0; applyDrillSession(state)");
  assert.ok(game.state().xp > 100, `drill XP ${game.state().xp}`);
  // mental coach: a morale loss is softened, a gain is not
  game.run("adjustMorale(state.players[0], -10)");
  assert.ok(game.state().players[0].morale > 50 && game.state().players[0].morale < 60);
  game.run("state.players[1].morale = 60; adjustMorale(state.players[1], -10)");
  assert.equal(game.state().players[1].morale, 50, "only the user's");
  // physio: shorter injuries, only for the user
  game.run(`startAbsence(state, null, state.players[0], { cat: "injury" }, 10)`);
  assert.ok(game.state().players[0].absence.days < 10);
  game.run(`startAbsence(state, null, state.players[1], { cat: "injury" }, 10)`);
  assert.equal(game.state().players[1].absence.days, 10);
  // analyst: sharper on match days only
  assert.equal(game.run("matchRating(state.players[0])"), 75, "no match today");
  game.run("state.currentDate = '2026-02-27'");
  assert.equal(game.run("matchRating(state.players[0])"), 76, "match day: +1");
  game.run("state.currentDate = '2026-02-25'");

  // a day: physio and mental coach work on body and head; the analyst writes before the series
  const c0 = kernel.career.peekCondition(game.state().players[0]);
  kernel.career.nudge(game.state().players[0], { fatigue: 40, mind: -20 }, "test");
  const c1 = kernel.career.peekCondition(game.state().players[0]);
  advance(kernel, game, "2026-02-26");
  const c2 = kernel.career.peekCondition(game.state().players[0]);
  assert.ok(c2.fatigue < c1.fatigue && c2.mind > c1.mind, `${JSON.stringify(c0)} ${JSON.stringify(c1)} ${JSON.stringify(c2)}`);
  const mail = game.state().inbox.find((m) => /Them/.test(m.title));
  assert.ok(mail && /P21/.test(mail.body) && /best of 5/.test(mail.body), "the analyst's report the day before");
  advance(kernel, game, "2026-02-27");
  assert.equal(game.state().inbox.filter((m) => /Them/.test(m.title)).length, 1, "once per series");

  // payday after 7 days
  const w0 = game.state().wallet.balance;
  advance(kernel, game, "2026-03-04");
  assert.equal(game.state().wallet.balance, w0 - fees, "the weekly wages");

  // the wellbeing plugin asks the service
  const svc = kernel.services.get("player-staff");
  assert.equal(svc.covers("physio", game.state()), true);
  assert.equal(svc.covers("psych", game.state()), true);
  assert.equal(svc.covers("holiday", game.state()), false);
  assert.equal(svc.member("analyst", game.state()).tier, 2);
  kernel.stop();
});

test("player staff: talks, a team-mate, the club coach, a series, unpaid wages and letting go", async () => {
  const game = fakeGame(playerCareer(5000));
  const kernel = boot(game);
  advance(kernel, game, "2026-02-25");
  let v = await inv(kernel, "view");
  for (const role of ["coach", "physio"]) await inv(kernel, "hire", { role, id: v.market[role][0].id });
  v = await inv(kernel, "view");
  const coach = v.staff.coach;
  const key = `staff:${coach.id}`;

  // praise: he likes it, then a cooldown
  let r = await inv(kernel, "talk", { role: "coach", talk: "praise" });
  assert.equal(r.ok, true);
  assert.equal(kernel.career.score(key, 1), 14);
  r = await inv(kernel, "talk", { role: "coach", talk: "praise" });
  assert.deepEqual([r.ok, r.error], [false, "cooldown"]);
  // a hard word: he likes the user enough, so he focuses
  r = await inv(kernel, "talk", { role: "coach", talk: "push" });
  assert.match(r.text, /step it up/);
  assert.equal((await inv(kernel, "view")).staff.coach.focused, true);
  // advice answers from what he sees
  r = await inv(kernel, "talk", { role: "physio", talk: "advice" });
  assert.ok(r.ok && r.text.length > 10);

  // the physio works with a tired team-mate: costs a week's wage, the team-mate remembers it
  kernel.career.nudge(game.state().players[1], { fatigue: 50 }, "test");
  const wallet = game.state().wallet.balance;
  const fat = kernel.career.peekCondition(game.state().players[1]).fatigue;
  r = await inv(kernel, "talk", { role: "physio", talk: "work", mate: 2 });
  assert.equal(r.ok, true);
  assert.equal(game.state().wallet.balance, wallet - v.staff.physio.wage);
  assert.ok(kernel.career.peekCondition(game.state().players[1]).fatigue < fat);
  assert.ok(kernel.career.score(2, 1) > 0, "Zen thinks better of the user");
  r = await inv(kernel, "talk", { role: "physio", talk: "work", mate: 21 });
  assert.equal(r.ok, false, "only the user's own team-mates");

  // the club coach and the personal coach: the user decides, both remember
  game.state().rlcCore.plugins["player-staff"].data.pending.push({ id: 99, staffId: coach.id, date: "2026-02-25" });
  const own = kernel.career.score(key, 1);
  r = await inv(kernel, "decide", { id: 99, side: "own" });
  assert.equal(r.ok, true);
  assert.equal(kernel.career.score(key, 1), own + M.CLASH.own.own);
  assert.equal(kernel.career.score("coach:10", 1), M.CLASH.own.club);
  assert.ok(kernel.career.memory({ type: "player-staff.clash" }).length === 1);

  // a lost series: they say something (some of them), the mental coach would lift the head
  game.run("state.fixtures[0].played = true; state.fixtures[0].date = state.currentDate; state.fixtures[0].awayWins = 3; state.fixtures[0].homeGoals = 2; state.fixtures[0].awayGoals = 9");
  const feedBefore = (await inv(kernel, "view")).feed.length;
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  kernel.events.emit("game:match-finished", { state: game.state(), ok: true });
  const after = (await inv(kernel, "view")).feed;
  assert.ok(after.length >= feedBefore && after.length <= feedBefore + 2, "once per series");

  // no money: the first payday is missed (a warning), the second one and he is gone
  game.run("state.wallet.balance = 0");
  advance(kernel, game, "2026-03-04");
  v = await inv(kernel, "view");
  assert.equal(v.staff.coach.unpaid, 1);
  advance(kernel, game, "2026-03-11");
  v = await inv(kernel, "view");
  assert.equal(v.staff.coach, null, "unpaid twice: he left");
  assert.ok(game.state().inbox.some((m) => /left/.test(m.title)));
  assert.ok(kernel.career.memory({ type: "player-staff.quit" }).length >= 1);

  // let go with money in the wallet: one more week's wage
  game.run("state.wallet.balance = 10000");
  v = await inv(kernel, "view");
  if (v.staff.physio) {
    r = await inv(kernel, "fire", { role: "physio" });
    assert.equal(r.ok, true);
    assert.equal((await inv(kernel, "view")).staff.physio, null);
  }
  kernel.stop();
});

test("player staff: switched off, nothing runs and nothing is paid", async () => {
  const game = fakeGame(playerCareer());
  const kernel = boot(game);
  advance(kernel, game, "2026-02-25");
  const v = await inv(kernel, "view");
  await inv(kernel, "hire", { role: "coach", id: v.market.coach[0].id });
  kernel.settings.set("player-staff", "enabled", false);
  const w = game.state().wallet.balance;
  advance(kernel, game, "2026-03-04");
  assert.equal(game.state().wallet.balance, w, "no wages while off");
  game.run("state.xp = 0; applyDrillSession(state)");
  assert.equal(game.state().xp, 100, "no effect while off");
  await assert.rejects(kernel.invoke("player-staff", "view"), /player-only/);
  kernel.stop();
});

test("player staff: someone let go stays on the list, hireable again after 7 days, at a worse opinion", async () => {
  const game = fakeGame(playerCareer());
  const kernel = boot(game);
  advance(kernel, game, "2026-02-25");
  game.run("state.wallet.balance = 100000");
  let v = await inv(kernel, "view");
  const c = v.market.physio[2];
  assert.equal((await inv(kernel, "hire", { role: "physio", id: c.id })).ok, true);
  assert.equal((await inv(kernel, "fire", { role: "physio" })).ok, true);

  v = await inv(kernel, "view");
  const back = v.market.physio[0];
  assert.equal(back.id, c.id, "the one let go is first on the list");
  assert.equal(back.former, true);
  assert.equal(back.ready, false);
  assert.equal(back.back, "2026-03-04");
  assert.equal(v.market.physio.length, 3, "next to the two candidates left this month");
  let r = await inv(kernel, "hire", { role: "physio", id: c.id });
  assert.equal(r.ok, false);
  assert.equal(r.error, "cooldown");
  assert.equal(r.left, 7);

  advance(kernel, game, "2026-03-04");
  v = await inv(kernel, "view");
  assert.equal(v.market.physio[0].ready, true);
  r = await inv(kernel, "hire", { role: "physio", id: c.id });
  assert.equal(r.ok, true);
  v = await inv(kernel, "view");
  assert.equal(v.staff.physio.name, c.name);
  assert.equal(v.staff.physio.tier, c.tier);
  assert.ok(v.staff.physio.opinion < 10, `remembers being let go (${v.staff.physio.opinion})`);
  assert.ok(!v.market.physio.some((x) => x.former), "off the former list once back");
  kernel.stop();
});

test("player staff: who quits comes back on the list after 21 days; the new month never repeats their name", async () => {
  const game = fakeGame(playerCareer());
  const kernel = boot(game);
  advance(kernel, game, "2026-02-25");
  let v = await inv(kernel, "view");
  const c = v.market.coach[0];
  await inv(kernel, "hire", { role: "coach", id: c.id });
  game.run("state.wallet.balance = 0");
  advance(kernel, game, "2026-03-04");
  advance(kernel, game, "2026-03-11");
  v = await inv(kernel, "view");
  assert.equal(v.staff.coach, null, "left unpaid");
  const back = v.market.coach.find((x) => x.former);
  assert.ok(back && back.name === c.name);
  assert.equal(back.why, "unpaid");
  assert.equal(back.back, "2026-04-01");
  advance(kernel, game, "2026-03-26"); // a new month of candidates
  v = await inv(kernel, "view");
  assert.equal(v.market.coach.filter((x) => x.name === c.name).length, 1, "once, as former staff");
  kernel.stop();
});

test("player staff: a save from before 0.2.0 gets who was let go back from the career memory, blocked until their day", async () => {
  const game = fakeGame(playerCareer());
  const kernel = boot(game);
  advance(kernel, game, "2026-02-25");
  game.run("state.wallet.balance = 100000");
  let v = await inv(kernel, "view");
  const c = v.market.coach[1];
  await inv(kernel, "hire", { role: "coach", id: c.id });
  await inv(kernel, "fire", { role: "coach" });
  // as an old save: no list of former staff
  game.run("const b = state.rlcCore.plugins['player-staff'].data; delete b.former; delete b.formerRestored;");
  v = await inv(kernel, "view");
  const back = v.market.coach.find((x) => x.former);
  assert.ok(back, "rebuilt from the memory");
  assert.equal(back.name, c.name);
  assert.equal(back.tier, c.tier);
  assert.equal(back.wage, c.wage);
  assert.equal(back.ready, false);
  assert.equal(back.back, "2026-03-04");
  assert.equal((await inv(kernel, "hire", { role: "coach", id: back.id })).error, "cooldown");
  advance(kernel, game, "2026-03-04");
  assert.equal((await inv(kernel, "hire", { role: "coach", id: back.id })).ok, true);
  v = await inv(kernel, "view");
  assert.equal(v.staff.coach.name, c.name);
  assert.ok(!v.market.coach.some((x) => x.former), "not on the list twice");
  kernel.stop();
});

test("player staff in the social panel: a chat like everyone else's, the talks as messages both ways", async () => {
  const game = fakeGame(playerCareer());
  const kernel = boot(game, ["social"]);
  assert.equal(kernel.plugins.get("social").status, "active", kernel.plugins.get("social").problems.join("; "));
  advance(kernel, game, "2026-02-25");
  game.run("state.wallet.balance = 100000");
  let v = await inv(kernel, "view");
  await inv(kernel, "hire", { role: "mental", id: v.market.mental[0].id });
  const so = (name, q) => kernel.invoke("social", name, q).then(plain);

  // the panel's list: the snapshot names them with their last line
  const core = { plugins: {} };
  kernel.events.emit("game:snapshot", { state: game.state(), core });
  const people = core.plugins["player-staff"].people;
  assert.equal(people.length, 1);
  assert.equal(people[0].role, "mental");
  assert.ok(people[0].last && people[0].unread === 1, "the hello is unread");

  let c = await so("staffChat", { role: "mental" });
  assert.equal(c.ok, true);
  assert.equal(c.person.name, v.market.mental[0].name);
  assert.equal(c.messages.length, 1);
  assert.equal(c.messages[0].by, "them");
  assert.ok(c.messages[0].day, "a day label");
  assert.deepEqual(c.presets.filter((p) => p.key !== "work").map((p) => p.key), ["advice", "praise", "push", "raise"]);
  assert.ok(c.presets.some((p) => p.key === "work" && p.mate != null), "work with a team-mate, one preset per mate");

  const r = await so("staffSay", { role: "mental", key: "praise" });
  assert.equal(r.ok, true);
  c = r.chat;
  assert.deepEqual(c.messages.map((m) => m.by), ["them", "me", "them"], "the user's line, then the answer");
  assert.match(c.messages[1].text, /Danke|Thank/);
  assert.equal(c.presets.find((p) => p.key === "praise").disabled, true, "praise again only after 10 days");
  assert.equal((await so("staffSay", { role: "mental", key: "praise" })).error, "cooldown");

  await so("staffRead", { role: "mental" });
  kernel.events.emit("game:snapshot", { state: game.state(), core });
  assert.equal(core.plugins["player-staff"].people[0].unread, 0);
  assert.equal((await so("staffChat", { role: "coach" })).ok, false, "nobody in that role");
  kernel.stop();
});

test("player staff: the social media manager is one of the staff; the Social Hub reads him, a hire from there moves in once", async () => {
  const game = fakeGame(playerCareer(100000));
  const kernel = boot(game, ["career-ui", "creator-hub"]);
  assert.equal(kernel.plugins.get("creator-hub").status, "active", kernel.plugins.get("creator-hub").problems.join("; "));
  advance(kernel, game, "2026-02-25");
  const hub = (name, q) => kernel.invoke("creator-hub", name, q).then(plain);
  const svc = kernel.services.get("player-staff");

  // a save from before: the Social Hub had its own manager; he joins the staff, wage and all
  let h = await hub("view", {});
  assert.equal(h.pr.who, null);
  assert.equal(h.pr.staff, true, "hired in the staff");
  assert.equal(svc.adopt({ role: "social", name: "Finn Kovac", tier: 3, since: "2026-01-04" }, game.state()), true);
  assert.equal(svc.adopt({ role: "social", name: "Someone Else", tier: 1 }, game.state()), false, "the role is taken");
  let v = await inv(kernel, "view");
  assert.equal(v.staff.social.name, "Finn Kovac");
  assert.equal(v.staff.social.since, "2026-01-04");
  assert.equal(v.staff.social.wage, M.wageFor(3, 1700), "the staff's wage, not the old monthly fee");
  assert.ok(v.staff.social.effects.reach > 0.15, "tier III reach");
  h = await hub("view", {});
  assert.equal(h.pr.who.name, "Finn Kovac", "the Social Hub reads the staff");
  assert.equal(h.pr.who.reach, svc.effect("social", "reach", game.state()), "his mood and the strength setting count");

  // paid with the others every 7 days
  const w0 = game.state().wallet.balance;
  advance(kernel, game, "2026-03-04");
  assert.equal(game.state().wallet.balance, w0 - v.staff.social.wage);

  // a chat like the others, but he doesn't work with team-mates
  const c = svc.chat("social", game.state());
  assert.equal(c.ok, true);
  assert.match(c.person.roleName, /Social media manager|Social-Media-Manager/);
  assert.ok(!c.presets.some((p) => p.key === "work"), "no work with a team-mate");
  assert.equal((await inv(kernel, "talk", { role: "social", talk: "work", mate: 2 })).error, "role");
  assert.equal((await inv(kernel, "talk", { role: "social", talk: "advice" })).ok, true);

  // let go in the staff: the Social Hub has nobody, he is on the list again
  const fire = await inv(kernel, "fire", { role: "social" });
  assert.equal(fire.ok, true);
  h = await hub("view", {});
  assert.equal(h.pr.who, null);
  v = await inv(kernel, "view");
  assert.ok(v.market.social.some((x) => x.former && x.name === "Finn Kovac"));
  // hire from the market: posts start
  const cand = v.market.social.find((x) => !x.former);
  assert.equal((await inv(kernel, "hire", { role: "social", id: cand.id })).ok, true);
  h = await hub("view", {});
  assert.equal(h.pr.who.name, cand.name);
  assert.ok(kernel.career.memory({ type: "player-staff.hired" }).some((e) => e.data && e.data.role === "social"), "in the career memory");
  kernel.stop();
});

test("player staff: your own staff (World plus → My world) are offered first", () => {
  const M = require("../core/plugins/player-staff/model");
  const list = M.market("mental", "2026-03-01:1", 2000, "normal", ["Old Name"], ["Mira K", "Old Name", "Zoe"]);
  assert.equal(list[0].name, "Mira K");
  assert.equal(list[1].name, "Zoe");
  assert.ok(!list.some((x) => x.name === "Old Name"), "a name already in your staff is never offered");
  assert.equal(new Set(list.map((x) => x.name)).size, list.length);
});
