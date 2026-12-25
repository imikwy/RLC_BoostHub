"use strict";

/** Road to Pro 2.0, the audit: matches in Rocket League and series that were cut off. */

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const World = require("../core/plugins/road-to-pro/world");

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** enters the next cup that fits and moves to its first day */
async function enter(lab, fits) {
  for (let i = 0; i < 80; i++) {
    for (const e of World.generateCalendar(lab.scene(), lab.state().currentDate)) {
      if (e.start < lab.state().currentDate || !fits(e) || World.entryState(lab.scene(), e).code !== "open") continue;
      if (!(await lab.act("cup", { type: "register", eventId: e.id })).ok) continue;
      while (lab.state().currentDate < e.start) lab.advance();
      return e;
    }
    lab.advance();
  }
  throw new Error("no cup found");
}
const play = (lab, id, how) => {
  const en = lab.scene().entries[id];
  return lab.act("cup", { type: "play", eventId: id, how, round: en.rounds.length, stageIdx: en.stageIdx });
};
const fixture = (lab, id) => lab.state().fixtures.find((f) => f.id === id);
const score = (lab, id, home, away) => Object.assign(fixture(lab, id), { homeWins: home, awayWins: away, games: Array.from({ length: home + away }, () => ({ homeGoals: 1, awayGoals: 0 })) });
async function end(lab, id, home, away) {
  lab.game.run(`applyUserResult(state, state.fixtures.find(function (f) { return f.id === ${id}; }), { homeWins: ${home}, awayWins: ${away}, games: [] })`);
  await wait();
}

test("Audit live • Rocket League still closed: the match that is about to load stays, a failed one goes", async () => {
  const lab = await Lab.start({ live: true });
  Lab.team(lab);
  const r = lab.scene();
  // the game says "finished" at once, opens Rocket League and loads the match later
  let how = () => Promise.resolve({ opening: true });
  lab.kernel.hooks.around("main:playMatch", "test", () => how(), { priority: -5000, anyCareer: true });
  await lab.act("sixmans", { type: "queue" });
  const six = await lab.act("sixmans", { type: "play", how: "rl" });
  await wait(20);
  assert.ok(fixture(lab, six.fixtureId), "the 6Mans series is still there");
  assert.equal(r.six.lobby.fixtureId, six.fixtureId);
  // it never came: after a while the way is free again, without a day going by
  fixture(lab, six.fixtureId).rlcAt = Date.now() - 4 * 60 * 1000;
  const again = await lab.act("sixmans", { type: "play", how: "rl" });
  assert.equal(again.ok, true, JSON.stringify(again));
  await lab.act("cancelLive");
  assert.equal(lab.state().fixtures.length, 0);
  const e = await enter(lab, (x) => x.mode === 3 && !x.kind);
  const cup = await play(lab, e.id, "rl");
  await wait(20);
  assert.ok(fixture(lab, cup.fixtureId), "the cup match is still there");
  lab.stop();
});

test("Audit live • the game does not take the match: the cup never says it runs, and the way is free at once", async () => {
  const lab = await Lab.start({ live: true });
  Lab.team(lab);
  const e = await enter(lab, (x) => x.mode === 2 && !x.kind);
  // what the game does when BakkesMod's setup or the bots are missing, or a drill runs: a word, and no match
  lab.game.run('var matchStatus = null');
  lab.kernel.hooks.around("main:playMatch", "test", () => (lab.game.run('matchStatus = { phase: "error", msg: "BakkesMod is missing." }'), Promise.resolve()), { priority: -5000, anyCareer: true });
  const p = await play(lab, e.id, "rl");
  await wait(20);
  assert.equal(fixture(lab, p.fixtureId), undefined);
  assert.equal(lab.scene().entries[e.id].fixtureId, null);
  lab.stop();
});

test("Audit live • a cut-off series whose team is gone ends as a forfeit, it does not lock the career", async () => {
  const lab = await Lab.start({ live: true });
  Lab.team(lab);
  const e = await enter(lab, (x) => x.mode === 3 && !x.kind);
  const p = await play(lab, e.id, "rl");
  score(lab, p.fixtureId, 1, 1);
  await lab.act("cancelLive");
  assert.ok(lab.scene().entries[e.id].resume);
  const s = lab.state(), mate = s.players.find((x) => x.name === "mirow"), club = s.teams.find((t) => t.name === "Meridian");
  for (const t of s.teams) t.playerIds = t.playerIds.filter((id) => id !== mate.id);
  club.playerIds.push(mate.id);
  mate.teamId = club.id;
  while (lab.state().currentDate <= e.end) lab.advance();
  lab.advance();
  assert.equal(lab.scene().entries[e.id], undefined);
  assert.equal(lab.scene().archive.find((a) => a.eventId === e.id).placement, "Forfeit");
  lab.stop();
});

test("Audit live • a resumed series won after the cup's last day goes on to the next round", async () => {
  const lab = await Lab.start({ live: true });
  Lab.team(lab);
  const e = await enter(lab, (x) => x.mode === 3 && !x.kind && x.stages.length > 1);
  const p = await play(lab, e.id, "rl");
  score(lab, p.fixtureId, 1, 0);
  await lab.act("cancelLive");
  while (lab.state().currentDate <= e.end) lab.advance();
  lab.advance(2);
  const back = await play(lab, e.id, "rl");
  assert.equal(fixture(lab, back.fixtureId).homeWins, 1, "from the exact score");
  await end(lab, back.fixtureId, 2, 0);
  lab.advance();
  assert.ok(lab.scene().entries[e.id], "still in the cup the next morning");
  const res = await play(lab, e.id, "sim");
  assert.equal(res.ok, true, JSON.stringify(res));
  lab.stop();
});

test("Audit live • the MMR cap counts at the entry, not between two rounds", async () => {
  const lab = await Lab.start({ live: true });
  const r = lab.scene();
  r.mmr1 = 1285;
  const e = await enter(lab, (x) => { r.mmr1 = 1285; return x.mode === 1 && /–/.test(x.filter || "") && !World.checkEligibility(r, x) && World.checkEligibility({ ...r, mmr1: 1500 }, x); });
  const p = await play(lab, e.id, "rl");
  await end(lab, p.fixtureId, 2, 0);
  assert.equal(r.entries[e.id].rounds.length, 1);
  r.mmr1 = 1500;
  const res = await play(lab, e.id, "sim");
  assert.equal(res.ok, true, JSON.stringify(res));
  lab.stop();
});

test("Audit live • cancelled between two games: the next one is not started", async () => {
  const g = Lab.fakeGame(Lab.makeState(), { live: true });
  g.run(`var started = []; function rconSend() { return Promise.resolve(); } function sendStatus() {}
    async function startNextSeriesGame(fx) { started.push(fx.id); } function pauseUnfinishedMatch() { state.pendingMatch = null; }`);
  const lab = Lab.boot(g, {});
  lab.road.startNew(lab.state(), { mmr1: 1180, mmr2: 1540, mmr3: 1500, pacing: "realistic" });
  await lab.ranked("start", { tier: 17 });
  await lab.act("sixmans", { type: "queue" });
  const p = await lab.act("sixmans", { type: "play", how: "rl" });
  score(lab, p.fixtureId, 1, 0);
  g.run("var going = startNextSeriesGame(state.fixtures.find(function (f) { return f.id === __v; }))", p.fixtureId);
  await wait(100);
  await lab.act("cancelLive");
  await g.run("going");
  assert.equal(g.run("started.length"), 0);
  assert.equal(lab.scene().six.lobby.resume.homeWins, 1, "the score is kept");
  lab.stop();
});

test("Audit live • after the result: the report of the match still finds it, and names no next rank", async () => {
  const os = require("node:os"), fs = require("node:fs"), path = require("node:path");
  const lab = await Lab.start({ live: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bm-"));
  lab.game.run("bmRoot = __v", tmp);
  await lab.act("sixmans", { type: "queue" });
  const p = await lab.act("sixmans", { type: "play", how: "rl" });
  const rep = lab.road.menuReport(lab.state(), fixture(lab, p.fixtureId));
  assert.equal(rep.hi, rep.lo, "6Mans points are no MMR");
  assert.equal(rep.today, 1);
  await end(lab, p.fixtureId, 3, 1);
  assert.equal(fixture(lab, p.fixtureId), undefined);
  assert.equal(lab.road.recentLive().id, p.fixtureId);
  fs.rmSync(tmp, { recursive: true, force: true });
  lab.stop();
});

test("Audit live • one person has one row in the monthly 6Mans table", () => {
  const SixMans = require("../core/plugins/road-to-pro/sixmans");
  const row = (id) => ({ id, name: "Fyva", points: 1010 });
  const six = { ranks: { "n:fyva": "B" }, table: { B: { "n:fyva": row("n:fyva"), "p:77": row("p:77") } } };
  SixMans.linkPlayer(six, "Fyva", 77);
  assert.deepEqual(Object.keys(six.table.B), ["p:77"]);
  assert.equal(six.ranks["p:77"], "B");
});
