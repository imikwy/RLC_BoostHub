"use strict";
// Road to Pro with the real Ranked plugin on a made-up career (test/fixtures/road-lab.js). Stand-ins: the game's own
// engine and Rocket League. What is checked here: one result reads the same everywhere, refusals are told, every day
// is lived once, saves can be closed at any point, old saves come along.

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const { team } = Lab;
const Career = road("career"), World = road("world");

const untilDate = (lab, date) => { let n = 0; while (lab.state().currentDate < date && n++ < 900) lab.advance(); };

test("Road 4 • an official team is entered by itself; a refused entry is told with its reason and clears later", async () => {
  const lab = await Lab.start();
  team(lab);
  lab.advance(2);
  const r = lab.scene();
  r.officialTeam = true;
  untilDate(lab, "2026-10-20");
  const v = await lab.view();
  const regional = v.scene.events.find((e) => e.kind === "open");
  assert.match(regional.title, /^RLCS S1 · Open 1$/);
  assert.equal(regional.start, "2026-11-14", "on the day the clubs play it");
  assert.equal(regional.state.code, "entered");
  assert.equal(regional.state.auto, true);
  assert.equal(regional.status, "Automatically Registered");
  assert.ok(r.entries[regional.id], "the status stands on a real entry");

  // one of the two now has a contract elsewhere and no release: the entry is refused, and says so
  delete r.entries[regional.id];
  const s = lab.state();
  const mate = s.players.find((p) => p.name === "tessel");
  const club = s.teams.find((t) => t.name === "Kestrel");
  mate.teamId = club.id;
  club.playerIds.push(mate.id);
  lab.advance();
  const e = (await lab.view()).scene.events.find((x) => x.id === regional.id);
  assert.equal(e.state.code, "refused");
  assert.match(e.status, /^Not entered: .*permit/i);
  assert.equal(r.life.notes.filter((n) => n.ref === regional.id && /not entered/.test(JSON.stringify(n.text))).length, 1);
  lab.advance();
  assert.equal(r.life.notes.filter((n) => n.ref === regional.id && /not entered/.test(JSON.stringify(n.text))).length, 1, "the same reason is told once");

  r.permits = { [regional.id]: [mate.id] };
  r.permitParents = { [regional.id + "|" + mate.id]: club.id };
  r.permitDates = { [regional.id]: { start: regional.start, end: regional.end } };
  lab.advance();
  const ok = (await lab.view()).scene.events.find((x) => x.id === regional.id);
  assert.equal(ok.state.code, "entered", "with the release the next day enters the team");
  assert.equal(r.autoRefused[regional.id], undefined);
  lab.stop();
});

test("Road 4 • two cups with the same kick-off: the second automatic entry names the conflict", async () => {
  const lab = await Lab.start();
  team(lab);
  untilDate(lab, "2026-10-20");
  const r = lab.scene();
  const cal = World.generateCalendar(r, lab.state().currentDate);
  const reg = cal.find((e) => e.kind === "open");
  r.entries.other = { event: { ...reg, id: "other", title: "Other cup", tier: "D", kind: undefined }, roster: [], rounds: [], stageIdx: 0, status: "scheduled", fixtureId: null };
  r.officialTeam = true;
  lab.advance();
  const e = (await lab.view()).scene.events.find((x) => x.id === reg.id);
  assert.equal(e.state.code, "refused");
  assert.match(e.state.why, /same day as Other cup/);
  lab.stop();
});

test("Road 4 • the official status and the roster buyout belong to the core that earned them", () => {
  const people = [2, 3, 4, 5].map((id) => ({ id, name: "m" + id, teamId: 1 }));
  const state = { players: people, teams: [{ id: 1, playerIds: [1, 2, 3, 4, 5] }], userTeamId: 1, userPlayerId: 1 };
  const r = { stack: ["m2", "m3"], contacts: [], officialTeam: true, provenTier: 2, provenRoster: [2, 3] };
  assert.equal(Career.checkCore(state, r), false);
  assert.deepEqual(r.officialCore, [2, 3], "a save from before takes today's roster as its core");
  assert.equal(Career.provenCore(state, r), true);
  r.stack = ["m2", "m4"];
  assert.equal(Career.checkCore(state, r), false, "one of the two stayed");
  assert.equal(Career.provenCore(state, r), false, "but nobody signs a trio that never played together");
  r.stack = ["m4"];
  assert.equal(Career.checkCore(state, r), false, "an open place is not a new team");
  r.stack = ["m4", "m5"];
  assert.equal(Career.checkCore(state, r), true);
  assert.equal(r.officialTeam, false);
});

test("Road 4 • sessions carry their own unit: MMR from Ranked, points from 6Mans, a place from a cup", async () => {
  const lab = await Lab.start();
  team(lab);
  lab.advance(25);
  const r = lab.scene();
  const all = Object.values(r.mateStats).flatMap((m) => m.sessions);
  assert.ok(all.length > 0);
  for (const s of all) assert.ok(["MMR", "pts", "cup"].includes(s.unit), JSON.stringify(s));
  const ranked = all.filter((s) => s.unit === "MMR");
  assert.ok(ranked.length > 0, "the mates play Ranked");
  for (const s of ranked) {
    assert.ok(Math.abs(s.after - s.before - s.delta - s.adjust) < 1e-6, "before + games + the day's pull = after");
    assert.equal(s.note, `MMR ${Math.round(s.before)} → ${Math.round(s.after)}`);
  }
  // the last session's end is the number on the card
  for (const name of r.stack) {
    const st = r.mateStats[name], last = st.sessions.find((s) => s.unit === "MMR" && s.date === lab.state().currentDate);
    if (last) assert.equal(Math.round(last.after), Math.round(st["mmr" + last.kind.slice(7, 8)]), name);
  }
  lab.stop();
});

test("Road 4 • one cup result reads the same in archive, wallet, scouting, chat, sessions and standings", async () => {
  const lab = await Lab.start();
  team(lab);
  lab.advance(2);
  const r = lab.scene();
  r.officialTeam = true;
  untilDate(lab, "2026-10-20");
  const reg = Object.values(r.entries).find((en) => en.event.kind === "open").event;
  untilDate(lab, reg.start);
  const cash = r.cash;
  let n = 0, res;
  while (r.entries[reg.id] && n++ < 14) {
    const en = r.entries[reg.id];
    res = await lab.act("cup", { type: "play", eventId: reg.id, how: "sim", round: en.rounds.length, stageIdx: en.stageIdx });
    assert.equal(res.ok, true, JSON.stringify(res));
  }
  const run = r.archive.find((a) => a.eventId === reg.id);
  const points = r.circuit[reg.id].points.find((p) => p.key === "user");
  const scout = r.life.scouts.find((x) => x.id === reg.id);
  assert.equal(run.rounds.length, n);
  assert.equal(scout.games, n);
  assert.equal(scout.wins, run.rounds.filter((x) => x.won).length);
  assert.equal(scout.placement, points.place);
  assert.equal(r.cash - cash, run.money);
  assert.equal(run.distribution.reduce((a, b) => a + b.amount, 0), road("circuit").prizeFor(reg, points.place));
  for (const name of r.stack) {
    const s = r.mateStats[name].sessions.find((x) => x.eventId === reg.id);
    assert.equal(s.unit, "cup");
    assert.equal(s.place, points.place);
    assert.equal(s.delta, undefined, "a cup does not change a rating");
    assert.equal(s.money, run.distribution.find((x) => x.name === name).amount);
  }
  const post = r.feed.find((p) => p.text.includes(reg.title) && /finished|won/.test(p.text));
  assert.ok(post, "the result is in the chat");
  assert.equal(await lab.act("cup", { type: "register", eventId: reg.id }).then((x) => x.ok), false, "not a second time");
  const again = r.cash;
  lab.advance(3);
  assert.equal(r.cash, again, "no second payment on a later day");
  lab.stop();
});

test("Road 4 • seven single days and one jump of a week give the same career", async () => {
  const a = await Lab.start(), b = await Lab.start();
  for (const lab of [a, b]) { team(lab); lab.advance(3); }
  a.advance(7);
  b.advance(1, 7);
  const ra = a.scene(), rb = b.scene();
  for (const key of ["day", "processedDay", "cash", "stack", "standing", "archive", "completed", "circuit", "series", "worldWeek"]) assert.deepEqual(rb[key], ra[key], key);
  for (const key of ["energy", "tilt", "rust", "notes"]) assert.deepEqual(rb.life[key], ra.life[key], "life." + key);
  // who meets whom reads the ratings of the day, and Ranked catches a jump up in one go: the evenings are the same, not the lobbies
  const evenings = (r) => [...new Set(r.six.results.map((x) => x.date))].sort();
  assert.deepEqual(evenings(rb), evenings(ra), "every evening of 6Mans was played");
  a.stop();
  b.stop();
});

test("Road 4 • the same day twice changes nothing", async () => {
  const lab = await Lab.start();
  team(lab);
  lab.advance(5);
  const before = JSON.stringify(lab.scene());
  lab.kernel.events.emit("game:day-advanced", { state: lab.state() });
  for (let i = 0; i < 5; i++) await lab.view();
  assert.equal(JSON.stringify(lab.scene()), before);
  lab.stop();
});

test("Road 4 • a save from the first 2.0 beta comes along: money, titles and entries stay, units are put right", () => {
  const r = {
    day: "2026-10-08", since: "2026-10-01", region: "EU", name: "old", mmr: 1500, cash: 180, stack: ["A", "B"], officialTeam: true, provenTier: 1,
    contacts: [{ name: "A", playerId: 5, sixRank: { id: "C" } }], rlcsTags: [{ kind: "contender", title: "RLCS 2026 Contender" }],
    six: { rank: "C", points: 1040, wins: 3, losses: 1, history: [{}, {}, {}, {}], monthsArchive: [] },
    archive: [{ title: "Redirect", mode: 3, tier: "D", date: "2026-10-05", won: true, money: 100, roster: [{ id: 5, name: "A" }, { id: 6, name: "B" }], rounds: [{}, {}] }],
    entries: { a: { event: { id: "a", tier: "A", start: "2026-10-09", end: "2026-10-12", title: "Open" }, rounds: [], stageIdx: 0 } },
    mateStats: { A: { sixRank: { id: "C" }, sessions: [
      { date: "2026-10-07", kind: "RL6Mans Rank [object Object]", wl: "1W-0L", delta: 26 },
      { date: "2026-10-06", kind: "Ranked 2v2", wl: "3W-1L", delta: 21 },
      { date: "2026-10-05", kind: "D-Tier 3v3", wl: "4W-0L", delta: 25, note: "Redirect" },
    ] } },
  };
  Career.migrate(r);
  const [six, ranked, cup] = r.mateStats.A.sessions;
  assert.deepEqual([six.unit, ranked.unit, cup.unit], ["pts", "MMR", "cup"]);
  assert.equal(six.kind.includes("[object"), false);
  assert.equal(cup.delta, undefined);
  assert.equal(Career.sessionSign(cup), 1);
  assert.equal(r.cash, 180);
  assert.equal(r.rlcsTags.length, 1);
  assert.equal(r.entries.a.auto, true);
  assert.deepEqual(r.provenRoster, [5, 6]);
  assert.equal(r.roadRevision, 4);
  Career.season(r, 1);
  assert.equal(r.roadRevision, 5);
  const again = JSON.stringify(r);
  Career.migrate(r);
  assert.equal(JSON.stringify(r), again);
});
