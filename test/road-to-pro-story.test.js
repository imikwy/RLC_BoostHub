"use strict";
// One career from the first evening to a contract and back, through every system, with the same numbers read in every
// place. Once on a new career, once on an old one (every name invented). Stand-ins: the game's own engine and Rocket
// League; a "live" match is opened by the real code and its games are written by the test.

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const Circuit = road("circuit"), Career = road("career"), World = road("world");
const LIVE = { live: true };
const copy = (x) => JSON.parse(JSON.stringify(x));

const plan = async (lab, type, id) => lab.act("plan", { type, id, version: lab.scene().life.version });
const good = (res, what) => (assert.equal(res.ok, true, what + ": " + JSON.stringify(res)), res);

/** what has to hold on any day of any career */
function check(lab, where) {
  const s = lab.state(), r = lab.scene();
  const ids = r.life.ledger.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, where + ": a payment is booked once");
  const home = new Map();
  for (const t of s.teams) for (const id of t.playerIds) assert.ok(!home.has(id) && home.set(id, t.id), `${where}: ${id} is in one club`);
  for (const run of r.archive.filter((x) => x.eventId)) {
    assert.equal(r.archive.filter((x) => x.eventId === run.eventId).length, 1, where + ": a cup is in the archive once");
    if (run.distribution?.length) {
      const own = run.distribution.find((x) => x.name === (run.playerName || r.name));
      assert.equal(own.amount, run.money, where + ": own share is the payment");
      assert.equal(r.life.ledger.find((x) => x.id === run.eventId)?.amount ?? 0, run.money, where + ": and the ledger has it");
    }
    const row = r.circuit[run.eventId]?.points.find((x) => x.key === "user");
    const scout = r.life.scouts.find((x) => x.id === run.eventId);
    if (row && scout) assert.equal(scout.placement, row.place, where + ": place for the scouts and in the table");
    for (const m of run.roster || []) {
      const ses = r.mateStats[m.name]?.sessions?.find((x) => x.eventId === run.eventId);
      if (ses?.money != null) assert.equal(ses.money, run.distribution.find((x) => x.name === m.name).amount, where + ": the mate's share");
    }
  }
}

async function playCup(lab, id) {
  const r = lab.scene();
  for (let i = 0; i < 15 && r.entries[id]; i++) good(await lab.act("cup", { type: "play", eventId: id, how: "sim", round: r.entries[id].rounds.length, stageIdx: r.entries[id].stageIdx }), "a cup series");
  assert.equal(r.entries[id], undefined, "the cup is over");
}

/** a third player from the market: a message, a day of watching, your decision; choice = "accept" or "reserve" */
async function find(lab, choice) {
  const l = () => lab.scene().life, asked = new Set();
  for (let day = 0; day < 40; day++) {
    if (!l().listing) good(await plan(lab, "list", "Support"), "listing");
    const who = l().market.find((p) => !asked.has(p.name) && !lab.scene().stack.includes(p.name) && !lab.state().players.some((x) => x.name === p.name && x.teamId > 0));
    if (who && !l().tryout) {
      asked.add(who.name);
      good(await lab.act("discord", { type: "dm", to: who.name, action: "recruit", text: "wanna join?" }), "message");
      if (l().tryout) good(await lab.act("tryout", { type: "choose", how: "watch" }), "watch");
    }
    if (l().tryout?.done) return good(await lab.act("tryout", { type: "decide", choice }), choice);
    lab.advance();
  }
  assert.fail("nobody said yes in forty days");
}

async function story(lab) {
  const s = () => lab.state(), r = () => lab.scene();
  const FA = s().userTeamId, since = r().since, before = copy({ archive: r().archive, titles: r().rlcsTags || [], cash: r().cash });
  r().stack = [];
  Lab.team(lab, ["mirow"]);
  lab.advance();

  // an evening is booked, and the mate is there
  good(await plan(lab, "book", "mirow"), "book");
  lab.advance();
  assert.equal(r().life.arrangement?.name, "mirow", "the mate waits");
  good(await plan(lab, "confirm"), "join the duo");

  // a 6Mans Bo5 in Rocket League, the hub closes at 2-1, the series goes on from there
  const rating = [r().mmr1, r().mmr2, r().mmr3], had = r().six.points;
  good(await lab.act("sixmans", { type: "queue" }), "queue");
  const lobby = copy(r().six.lobby);
  const live = good(await lab.act("sixmans", { type: "play", how: "rl" }), "live");
  const games = [[3, 1], [0, 2], [4, 2]].map(([homeGoals, awayGoals]) => ({ homeGoals, awayGoals }));
  Object.assign(s().fixtures.find((f) => f.id === live.fixtureId), { homeWins: 2, awayWins: 1, games });
  assert.equal(s().pendingMatch, live.fixtureId);
  lab = Lab.reload(lab, LIVE);
  assert.equal(s().pendingMatch, null, "the cut off match does not block the career");
  assert.equal(r().six.lobby.id, lobby.id);
  assert.deepEqual([r().six.lobby.resume.homeWins, r().six.lobby.resume.awayWins], [2, 1]);
  const again = good(await lab.act("sixmans", { type: "play", how: "rl" }), "live again");
  const fx = s().fixtures.find((f) => f.id === again.fixtureId);
  assert.deepEqual([fx.homeWins, fx.awayWins, fx.games.length], [2, 1, 3], "opens at 2-1");
  const end = `applyUserResult(state, state.fixtures.find(function (f) { return f.id === ${fx.id}; }), { homeWins: 3, awayWins: 1, games: ${JSON.stringify([...games, { homeGoals: 2, awayGoals: 0 }])} })`;
  lab.game.run(end);
  lab.game.run(end); // the report comes twice
  const g = r().six.history[0];
  assert.equal(r().six.history.filter((x) => x.id === g.id).length, 1, "counts once");
  assert.equal(r().six.points, had + g.delta);
  assert.equal(g.score, "3-1");
  assert.deepEqual(g.players.map((p) => p.name).sort(), [...lobby.blue, ...lobby.orange].map((p) => p.name).sort(), "the six of the lobby");
  assert.deepEqual([r().mmr1, r().mmr2, r().mmr3], rating, "6Mans is not Ranked");
  check(lab, "after 6Mans");

  // a player under contract is the third; his club has a match in the cup's days and says no
  const kestrel = s().teams.find((t) => t.name === "Kestrel"), pro = s().players.find((p) => p.id === kestrel.playerIds[2]);
  r().contacts.push({ id: "p:" + pro.id, playerId: pro.id, name: pro.name, mmr: 1700, mmr1: 1300, mmr2: 1700, mmr3: 1700, peakMmr: 1720, type: "quiet" });
  r().stack.push(pro.name);
  const cup = World.generateCalendar(r(), s().currentDate).find((e) => e.mode === 3 && e.start > s().currentDate && !e.kind && World.entryState(r(), e).code === "open");
  s().fixtures.push({ id: 70001, homeId: kestrel.id, awayId: 10, date: cup.start, played: false });
  assert.equal((await lab.act("cup", { type: "register", eventId: cup.id })).ok, false, "no entry without his club");
  const no = await plan(lab, "permit", cup.id + "|" + pro.id);
  assert.equal(no.ok, false);
  assert.match(no.message, /fixture in this window/);
  assert.equal(pro.teamId, kestrel.id, "and he stays where he is");
  s().fixtures = s().fixtures.filter((f) => f.id !== 70001);

  // so another third is found and takes the place
  await find(lab, "reserve");
  const third = r().life.reserve.name;
  good(await plan(lab, "replace", pro.name), "replace");
  assert.deepEqual(copy(r().stack), ["mirow", third]);
  assert.equal(kestrel.playerIds.includes(pro.id), true);
  lab.advance();
  check(lab, "with the new third");

  // the three Opens of the next split that has not begun, entered by the team itself
  for (let day = 0; day < 260 && regionals(r()).length < 3; day++) {
    for (const e of World.generateCalendar(r(), s().currentDate)) {
      if (open3(e) && e.split === split(r()) && World.entryState(r(), e).code === "open") good(await lab.act("cup", { type: "register", eventId: e.id }), "enter " + e.title);
    }
    for (const en of Object.values(r().entries)) if (open3(en.event) && en.event.start <= s().currentDate) (await playCup(lab, en.event.id), check(lab, en.event.title));
    lab.advance();
    keep(lab, ["mirow", third]);
  }
  // the third Open runs until its last day: only then the Major's field is known
  const third3 = regionals(r()).at(-1);
  while (s().currentDate <= third3.end) (lab.advance(), keep(lab, ["mirow", third]));
  const mine = regionals(r());
  assert.deepEqual(mine.map((x) => x.index), [1, 2, 3].map((n) => n + (split(r()) - 1) * 3), "three Opens of one split");
  const major = { kind: "major", tier: "S", mode: 3, season: mine[0].season, split: mine[0].split, region: r().region };
  let table = Circuit.table(r(), major);
  assert.equal(table.me.points, mine.reduce((n, x) => n + x.points.find((p) => p.key === "user").points, 0), "the table is the sum of the three");
  assert.deepEqual(table.me.parts.map((x) => x.points), mine.map((x) => x.points.find((p) => p.key === "user").points));

  // one point more or less decides, and the rule, the table and the page say the same
  const own = mine[2].points.find((p) => p.key === "user"), kept = own.points;
  const seen = [];
  for (let p = 0; p <= 80; p++) {
    own.points = p;
    table = Circuit.table(r(), major);
    assert.equal(Circuit.qualified(r(), major) === "", !!table.me.how, `at ${p} points`);
    seen.push(!!table.me.how);
  }
  const edge = seen.indexOf(true);
  assert.ok(edge > 0 && seen.slice(0, edge).every((x) => !x) && seen.slice(edge).every(Boolean), "one line: below it nobody, from it on everybody");
  own.points = kept;

  // a personal contract, then free again: the career goes on
  for (const en of Object.values(r().entries)) if (!en.rounds.length) good(await plan(lab, "withdraw", en.event.id), "withdraw");
  lab.data().offer = { id: 900, clubId: kestrel.id, club: "Kestrel", role: "squad", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr: 72 };
  good(await lab.act("sign"), "sign");
  lab.advance(2);
  assert.equal((await lab.view()).scene.board.club.name, "Kestrel");
  assert.equal(s().players.find((p) => p.id === s().userPlayerId).teamId, kestrel.id);
  check(lab, "in the club");
  const memory = () => copy([r().archive, r().circuit, r().friends, r().six.points, r().six.history.map((x) => x.id), r().cash, r().since]);
  const held = memory();
  s().freeAgency = { from: kestrel.id, on: s().currentDate, listed: false, offers: [] };
  good(await lab.act("goFree"), "free again");
  assert.deepEqual(memory(), held);
  assert.equal(r().since, since, "the career did not start again");
  assert.equal(s().userTeamId, FA);
  for (const x of before.archive) assert.ok(r().archive.some((a) => a.title === x.title && a.date === x.date && a.money === x.money), "the old cup " + x.title);
  assert.deepEqual(copy(r().rlcsTags || []).slice(0, before.titles.length).map((x) => x.title), before.titles.map((x) => x.title));
  lab.advance(3);
  lab = Lab.reload(lab, LIVE);
  lab.advance(3);
  check(lab, "at the end");
  assert.ok((await lab.view()).scene.board.next.length);
  lab.stop();
}

const open3 = (x) => x.kind === "open" && x.mode === 3;
/** the coming split: the first whose three Opens are all still ahead */
let target = null;
const split = (r) => target ?? (target = Object.values(r.circuit || {}).some((x) => open3(x) && x.split === 1) ? 2 : 1);
const regionals = (r) => Object.values(r.circuit || {}).filter((x) => open3(x) && x.split === split(r) && x.points.some((p) => p.key === "user"));

/** the mates stay for this story (a mate can be signed away; that is another test's subject) */
function keep(lab, names) {
  const r = lab.scene();
  r.poach = null;
  if (names.some((n) => !r.stack.includes(n))) r.stack = names;
}

test("Road story • a new career: evening, Bo5 with a reload at 2-1, club conflict, three Opens, contract, free again", async () => {
  target = null;
  await story(await Lab.start(LIVE));
});

test("Road story • the same on a save of the first 2.0 beta", async () => {
  target = null;
  let lab = await Lab.start(LIVE);
  Lab.team(lab);
  lab.advance(16);
  // back to what that version wrote
  const r = lab.scene();
  for (const k of ["roadRevision", "life", "circuit", "completed", "provenRoster", "processedDay", "sixSeries", "rlcs"]) delete r[k];
  r.archive = [{ title: "Redirect", mode: 3, tier: "D", date: "2026-10-05", won: true, money: 100, roster: [{ id: 5, name: "A" }, { id: 6, name: "B" }], rounds: [{}, {}] }];
  r.rlcsTags = [{ kind: "contender", title: "RLCS 2026 Contender" }];
  r.cash = 180;
  r.officialTeam = true;
  for (const c of r.contacts) c.sixRank = { id: "C" };
  for (const m of Object.values(r.mateStats)) m.sessions = [{ date: "2026-10-07", kind: "RL6Mans Rank [object Object]", wl: "1W-0L", delta: 26 }, { date: "2026-10-05", kind: "D-Tier 3v3", wl: "4W-0L", delta: 25, note: "Redirect" }];
  lab = Lab.reload(lab, LIVE);
  await lab.view();
  assert.equal(lab.scene().cash, 180);
  assert.ok(!JSON.stringify(lab.scene()).includes("[object"));
  await story(lab);
});

test("Road story • a Road career made with version 1 goes on: its club trial and history stay, the scene is added", async () => {
  let lab = await Lab.start(LIVE);
  lab.advance(3);
  const s = lab.state(), kestrel = s.teams.find((t) => t.name === "Kestrel");
  const old = {
    active: true, teamId: s.userTeamId, since: "2026-10-01", invite: null, cool: { 40: "2026-11-01" }, signed: null, seq: 4,
    trial: { id: 4, clubId: kestrel.id, club: "Kestrel", bar: 80, step: 1, results: ["W"], date: "2026-10-03" }, offer: null,
    history: [{ date: "2026-10-02", kind: "invite", club: "Kestrel" }],
  };
  const box = s.rlcCore.plugins["road-to-pro"];
  for (const k of Object.keys(box)) delete box[k];
  Object.assign(box, { v: 1, data: old });
  lab = Lab.reload(lab, LIVE);
  const v = await lab.view();
  assert.ok(v.scene, "the page works at once");
  assert.equal(lab.data().trial.clubId, kestrel.id);
  assert.deepEqual(copy(lab.data().trial.results), ["W"]);
  assert.ok(lab.data().trial.expires > lab.state().currentDate, "with a date it runs out, which version 1 did not have");
  assert.deepEqual(copy(lab.data().history), old.history);
  assert.deepEqual([lab.scene().archive.length, lab.scene().cash], [0, 0], "nothing is made up about the past");
  lab.advance(3);
  check(lab, "after the update");
  lab.stop();
});
