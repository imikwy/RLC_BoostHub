"use strict";
// The RLCS season of Road to Pro against the official rules of RLCS 2026 (v7-1): points, places per region, the format of
// every event, prize money, who qualifies how, one season with the clubs, and saves from before.

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const C = road("circuit"), Bracket = road("bracket"), World = road("world"), Career = road("career"), Words = road("words");
const { addDays } = road("logic");
const REGIONS = ["EU", "NA", "SAM", "MENA", "APAC", "OCE", "SSA"];
const copy = (x) => JSON.parse(JSON.stringify(x));

/** a scene without a career around it, and its season played day by day; `lose`: how often the user loses (1 = always) */
function scene(region = "EU", over = {}) {
  const r = { region, since: "2026-10-01", day: "2026-10-01", world: {}, mmr: 2200, name: "me", teamName: "Mine", stack: ["a", "b"], entries: {}, ...over };
  World.tickWorld(r, { teams: [], players: [] }, () => {});
  return r;
}
const event = (r, kind, index = 0, mode = 3) => C.scheduled(r, r.day).find((e) => e.kind === kind && (e.index || 0) === index && e.mode === mode);
/** plays an event; win: (match number) => did I win. null: without me */
function play(r, e, win = null) {
  const t = C.start(r, e, win ? [{ id: 2 }, { id: 3 }] : null);
  const seen = [];
  let at = win && C.where(t, e);
  while (at) {
    seen.push(at);
    assert.ok(at.opponent && at.opponent.key !== "user", "an opponent in every match");
    at = C.next(t, e, win(seen.length, at));
    assert.ok(seen.length < 30);
  }
  r.day = addDays(e.end, 1);
  return { ...C.finish(r, e, t), seen, draw: t };
}
const rows = (r, e, region) => C.record(r, e).points.filter((x) => (!region || x.region === region) && x.place <= 20);

test("RLCS • points, places and prize money are the ones of the rules", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 16, 17].map((p) => C.pointsFor({ kind: "open", mode: 3, split: 1 }, p)), [15, 10, 7, 7, 5, 5, 3, 3, 2, 2, 1, 1, 0]);
  assert.deepEqual([1, 2, 4, 6, 8, 12, 16, 32].map((p) => C.pointsFor({ kind: "open", mode: 3, split: 2 }, p)), [18, 12, 8, 6, 4, 2, 1, 0]);
  assert.deepEqual([1, 2, 4, 6, 8, 12, 16].map((p) => C.pointsFor({ kind: "major", mode: 3, split: 1 }, p)), [30, 20, 14, 10, 6, 5, 3]);
  assert.deepEqual([1, 2, 4, 6, 8, 12, 16].map((p) => C.pointsFor({ kind: "major", mode: 3, split: 2 }, p)), [36, 24, 16, 12, 8, 6, 4]);
  assert.equal(C.pointsFor({ kind: "worlds", mode: 3 }, 1), 0, "Worlds give none");
  assert.deepEqual(C.SLOTS, { EU: 5, NA: 4, SAM: 2, MENA: 2, OCE: 1, APAC: 1, SSA: 1 });
  assert.equal(Object.values(C.SLOTS).reduce((a, b) => a + b), 16);
  const open = (region) => ({ kind: "open", mode: 3, split: 1, region });
  assert.deepEqual([["EU", 1], ["EU", 16], ["EU", 32], ["SAM", 1], ["SSA", 1]].map(([x, p]) => C.prizeFor(open(x), p)), [21000, 1800, 1050, 12000, 6600]);
  assert.equal(C.prizeFor({ kind: "major", mode: 3 }, 1), 102000);
  assert.equal(C.prizeFor({ kind: "worlds", mode: 3 }, 1), 300000);
});

test("RLCS • an Open: 64 teams, bracket with two lives, Swiss 32, groups 16, playoffs 8", () => {
  const r = scene(), e = event(r, "open", 1);
  assert.deepEqual(e.stages, ["Open Bracket", "Swiss Stage", "Group Stage", "Playoffs", "Semifinals", "Grand Final"]);
  const all = play(r, e, () => true);
  assert.equal(all.points.place, 1);
  assert.deepEqual(all.seen.map((x) => x.label), ["Open Bracket", "Open Bracket", "Swiss Stage", "Swiss Stage", "Swiss Stage", "Group Stage", "Group Stage", "Upper Quarterfinals", "Semifinals", "Grand Final"]);
  assert.deepEqual(all.seen.map((x) => x.bestOf), [5, 5, 5, 5, 5, 5, 5, 7, 7, 7]);
  const places = {};
  for (const x of [...all.draw.out, { place: 1 }]) places[x.place] = (places[x.place] || 0) + 1;
  assert.deepEqual(places, { 1: 1, 2: 1, 4: 2, 6: 2, 8: 2, 12: 4, 16: 4, 32: 16, 64: 32 });
  for (const reg of REGIONS) assert.equal(rows(r, e, reg).length, 16, reg);
  assert.equal(C.finish(r, e, all.draw), undefined, "counted once");
});

test("RLCS • the playoffs: the upper half loses once more, the lower half does not", () => {
  const e = { kind: "open", mode: 3 };
  const outs = {};
  for (let i = 0; i < 400; i++) {
    const teams = Array.from({ length: 8 }, (_, k) => ({ key: k ? "t" + k : "user", name: "t" + k, mmr: 1500 }));
    const seeds = teams.map((x) => x.key), at = i % 8;
    [seeds[0], seeds[at]] = [seeds[at], seeds[0]];
    const t = Bracket.create({ teams, phases: [{ type: "hybrid", name: "Playoffs" }], region: "EU", seeds });
    let lost = 0;
    const first = t.pairs.slice(0, 2).map((x) => x.slice().sort().join());
    while (!Bracket.over(t)) {
      if (t.hy.semi) for (const x of t.pairs) assert.ok(!first.includes(x.slice().sort().join()), "no semifinal is the quarterfinal again");
      if (Bracket.opponent(t)) {
        const lives = Bracket.lastLife(t, "user"), win = (i >> (3 + (t.round % 4))) % 2 === 0;
        if (!win && !lives) lost++;
        Bracket.advance(t, "s" + i, win);
        if (!win) assert.equal(Bracket.inIt(t, "user"), !lives, "out exactly when it was the last life");
      } else Bracket.advance(t, "s" + i);
    }
    assert.ok(lost <= (at < 4 ? 1 : 0));
    const place = t.winner === "user" ? 1 : t.out.find((x) => x.key === "user").place;
    outs[place] = (outs[place] || 0) + 1;
    assert.deepEqual(t.out.map((x) => x.place), [8, 8, 6, 6, 4, 4, 2]);
  }
  assert.deepEqual(Object.keys(outs), ["1", "2", "4", "6", "8"]);
  assert.ok(e);
});

test("RLCS • the best eight of the split start Opens 2 and 3 in the Swiss stage; Open 4 begins again", () => {
  const r = scene();
  play(r, event(r, "open", 1), () => true);
  const second = play(r, event(r, "open", 2), () => true);
  assert.equal(second.seen[0].label, "Swiss Stage", "seeded: no open bracket");
  assert.equal(second.draw.teams.length, 56);
  assert.equal(second.points.place, 1);
  play(r, event(r, "open", 3), (n) => n > 99);
  play(r, event(r, "major", 1), () => true);
  assert.equal(play(r, event(r, "open", 4), () => true).seen[0].label, "Open Bracket", "a new split");
});

test("RLCS • a Major: 16 teams from the region's places, four groups, the top two or three go on", () => {
  const r = scene();
  assert.match(C.qualified(r, event(r, "major", 1)), /all three Opens/);
  for (const i of [1, 2, 3]) play(r, event(r, "open", i), () => true);
  const e = event(r, "major", 1);
  assert.equal(C.qualified(r, e), "");
  const field = C.seeds(r, e), count = {};
  for (const x of field) count[x.region] = (count[x.region] || 0) + 1;
  assert.deepEqual(count, { EU: 5, NA: 4, SAM: 2, MENA: 2, OCE: 1, APAC: 1, SSA: 1 });
  const first = play(r, e, () => true);
  assert.deepEqual(first.seen.map((x) => x.label), ["Group Stage", "Group Stage", "Group Stage", "Upper Quarterfinals", "Semifinals", "Grand Final"]);
  const tally = (list) => list.reduce((o, x) => ((o[x.place] = (o[x.place] || 0) + 1), o), {});
  assert.deepEqual(tally(rows(r, e)), { 1: 1, 2: 1, 4: 2, 6: 2, 8: 2, 12: 4, 16: 4 });
  for (const i of [4, 5, 6]) play(r, event(r, "open", i), () => true);
  const two = event(r, "major", 2);
  const table = C.table(r, { kind: "major", mode: 3, split: 2, season: 1 });
  assert.equal(table.me.points, 54, "only the Opens of split 2: three wins of 18");
  play(r, two, () => true);
  assert.deepEqual(tally(rows(r, two)), { 1: 1, 2: 1, 4: 2, 6: 2, 8: 2, 12: 4, 16: 4 });
});

test("RLCS • Worlds: 16 by season points and four through the Last Chance Qualifiers", () => {
  // a team that never wins a point goes the last way
  const r = scene();
  for (const [kind, i] of [["open", 1], ["open", 2], ["open", 3], ["major", 1], ["open", 4], ["open", 5], ["open", 6], ["major", 2]]) play(r, event(r, kind, i), kind === "open" ? () => false : null);
  const worlds = event(r, "worlds"), lcq = event(r, "lcq");
  assert.match(C.qualified(r, worlds), /Last Chance Qualifier/);
  const regs = C.lcqRegions(r, 1);
  assert.equal(regs.length, 4);
  if (!regs.includes("EU")) return assert.match(C.qualified(r, lcq), /four strongest regions/);
  assert.equal(C.qualified(r, lcq), "");
  const direct = new Set(C.seeds(r, worlds).map((x) => x.key));
  assert.equal(direct.size, 16);
  const last = play(r, lcq, () => true);
  assert.equal(last.draw.teams.some((x) => direct.has(x.key)), false, "whoever is in does not play it");
  assert.equal(C.record(r, lcq).points.filter((x) => x.place === 1).length, 4, "one winner per region");
  const field = C.seeds(r, worlds);
  assert.equal(field.length, 20);
  assert.equal(field.filter((x) => x.how === "lcq").length, 4);
  assert.equal(C.qualified(r, worlds), "");
  const table = C.table(r, { kind: "worlds", mode: 3, season: 1 });
  assert.equal(table.me.how, "lcq", "and the table says how");
  assert.equal(table.rows.filter((x) => x.how).length, 20);
  const run = play(r, worlds, () => true);
  assert.deepEqual(run.seen.map((x) => x.label), ["Play-In", "Play-In", "Group Stage", "Group Stage", "Group Stage", ...run.seen.slice(5).map((x) => x.label)]);
  assert.equal(run.seen.at(-1).label, "Grand Final");
  const tally = rows(r, worlds).reduce((o, x) => ((o[x.place] = (o[x.place] || 0) + 1), o), {});
  assert.deepEqual({ ...tally, 18: undefined, 20: undefined }, { 1: 1, 2: 1, 4: 2, 6: 2, 8: 2, 12: 4, 16: 4, 18: undefined, 20: undefined });
});

test("RLCS • 1v1 and 2v2: only the winner of the Open, only from EU, NA, SAM and MENA", () => {
  for (const [region, win, says] of [["EU", true, ""], ["EU", false, /Win the 1v1 Open/], ["OCE", true, /no place for this region/]]) {
    const r = scene(region);
    play(r, event(r, "open", 0, 1), () => win);
    const e = event(r, "worlds", 0, 1);
    const said = C.qualified(r, e);
    says === "" ? assert.equal(said, "") : assert.match(said, says);
    assert.equal(C.seeds(r, e).length, 4);
    const run = play(r, e, said ? null : () => true);
    assert.equal(C.record(r, e).points.length, 4);
    if (!said) assert.deepEqual(run.seen.map((x) => x.label), ["Semifinals", "Grand Final"]);
  }
});

test("RLCS • one season with the clubs: same dates, same winner, and your own place stays", async () => {
  let lab = await Lab.start();
  Lab.team(lab);
  const s = lab.state(), r = lab.scene();
  assert.deepEqual(r.rlcs.events.filter((x) => x.mode === 3 && x.kind !== "qualifier" && x.kind !== "ewc").map((x) => x.start), s.events.map((x) => x.startDate));
  while (lab.state().currentDate < "2026-11-14") (lab.advance(), (r.poach = null), Lab.team(lab));
  const e = World.generateCalendar(r, r.day).find((x) => x.kind === "open" && x.index === 1);
  if (!r.entries[e.id]) assert.ok((await lab.act("cup", { type: "register", eventId: e.id })).ok);
  for (let i = 0; r.entries[e.id] && i < 30; i++) {
    const en = r.entries[e.id];
    assert.equal((await lab.act("cup", { type: "play", eventId: e.id, how: "sim", round: en.rounds.length, stageIdx: en.stageIdx })).ok, true);
  }
  const mine = r.circuit[e.id].points.find((x) => x.key === "user").place;
  assert.ok(!r.circuit[e.id].settled, "the clubs still play");
  assert.equal((await lab.view()).scene.board.runs.find((x) => x.id === e.id).champion, null, "and nobody has won it yet");
  assert.equal(C.table(r, { kind: "major", mode: 3, split: 1, season: 1 }).left, 3, "so it does not count for good yet");
  lab.advance(3);
  const c = r.circuit[e.id], career = s.events[0];
  assert.equal(c.settled, true);
  assert.equal(c.points.find((x) => x.key === "user").place, mine);
  const eu = c.points.filter((x) => x.region === "EU" && x.clubId && x.place <= 16).sort((a, b) => a.place - b.place).map((x) => x.clubId);
  const order = career.standings.map((x) => x.teamId).filter((id) => eu.includes(id));
  const rank = new Map(career.standings.map((x) => [x.teamId, x.placement]));
  for (let i = 1; i < eu.length; i++) assert.ok(rank.get(eu[i - 1]) <= rank.get(eu[i]), "the clubs stand in the order of the career");
  assert.ok(order.length);
  const top = (reg) => s.teams.find((t) => t.region === reg.toLowerCase() && s.splitRanking[1][t.id] === Math.max(...s.teams.filter((x) => x.region === reg.toLowerCase()).map((x) => s.splitRanking[1][x.id] || 0)));
  for (const reg of REGIONS.slice(1)) assert.equal(c.points.find((x) => x.region === reg && x.place === 1).clubId, top(reg).id, reg + ": the winner of the career");
  if (mine !== 1) assert.equal(c.points.find((x) => x.region === "EU" && x.place === 1).name === c.winner, true);
  for (const reg of REGIONS) assert.equal(c.points.filter((x) => x.region === reg && x.place <= 16 && x.key !== "user").length + (reg === "EU" && mine <= 16 ? 1 : 0), 16, reg);
  const before = copy(r.circuit);
  lab.advance(2);
  assert.deepEqual(copy(r.circuit), before, "settled once");
  lab.stop();
});

test("RLCS • whoever beats you in the final has won, whatever the clubs did among themselves", () => {
  const r = scene("EU", { rlcs: { season: 1, events: [] } });
  const row = (id, place) => ({ key: "EU:club:" + id, clubId: id, name: "c" + id, region: "EU", place, points: 0 });
  r.circuit = { x: { season: 1, mode: 3, kind: "open", index: 1, split: 1, title: "o", winner: "c7", points: [row(7, 1), { key: "user", name: "Mine", region: "EU", place: 2, points: 10 }, row(5, 4), row(6, 4)] } };
  const teams = [5, 6, 7].map((id) => ({ id, name: "c" + id, region: "eu" }));
  C.settle(r, { season: 1, teams, events: [{ kind: "open", index: 1, stage: "done", standings: [{ teamId: 6, placement: 1 }, { teamId: 5, placement: 2 }, { teamId: 7, placement: 3 }] }] });
  assert.equal(r.circuit.x.winner, "c7");
  assert.deepEqual(r.circuit.x.points.sort((a, b) => a.place - b.place).map((x) => [x.name, x.place]), [["c7", 1], ["Mine", 2], ["c6", 4], ["c5", 4]]);
});

test("RLCS • the career's own 1v1 and 2v2 are shown, not played a second time", async () => {
  const state = Lab.makeState();
  state.currentDate = "2027-06-20";
  Lab.playSeason(state);
  const open = state.duels.events.find((x) => x.mode === 1 && x.kind === "open" && x.regionId === "eu");
  Object.assign(open, { stage: "done", championId: 95000, placings: [{ teamId: 95000, place: 1, name: "zen", playerIds: [77] }, { teamId: 95001, place: 4, name: "nova", playerIds: [state.userPlayerId] }] });
  const lab = await Lab.start({ state });
  const b = (await lab.view()).scene.board, step = b.path.find((x) => x.mode === 1 && x.kind === "open");
  assert.deepEqual([step.own, step.done.winner, step.done.me], [true, "zen", 4]);
  assert.equal(b.tables.some((t) => t.mode !== 3), false);
  assert.equal(World.generateCalendar(lab.scene(), "2027-07-05").some((x) => x.kind && x.mode !== 3), false);
  lab.stop();
});

test("RLCS • with a club the season is the club's, back on the market the old core's points count again", () => {
  const r = scene();
  play(r, event(r, "open", 1), () => true);
  r.rlcsClub = null;
  const major = { kind: "major", mode: 3, split: 1, season: 1 };
  assert.equal(C.table(r, major).me.points, 15);
  r.club = "Kestrel";
  const e = { ...event(r, "open", 2), start: "2099-01-01" };
  assert.match(World.checkEligibility(r, e), /Your club plays/);
  assert.equal(World.autoEvent(r, e), false);
  assert.equal(C.table(r, major).me, null, "the old team's points are not the club's");
  assert.equal(C.standings(r, major).some((x) => x.key === "user"), false);
  r.club = null;
  assert.equal(C.table(r, major).me.points, 15);
});

test("RLCS • a career that starts in spring finds the season so far, played without it", async () => {
  const state = Lab.makeState();
  state.currentDate = "2027-03-10";
  Lab.playSeason(state);
  const lab = await Lab.start({ state });
  const r = lab.scene();
  assert.deepEqual(Object.values(r.circuit).map((x) => x.kind + x.index), ["open1", "open2", "open3", "major1"]);
  assert.ok(Object.values(r.circuit).every((x) => x.settled && !x.points.some((p) => p.key === "user")));
  const board = (await lab.view()).scene.board;
  assert.equal(board.season, 1);
  assert.equal(board.race.split, 2, "the race is the one of the second split");
  assert.equal(board.chronicle.now.split, 2);
  lab.stop();
});

test("RLCS • the next season has its own dates and starts at zero", async () => {
  const lab = await Lab.start();
  const r = lab.scene();
  lab.advance(53, 7);
  assert.equal(lab.state().season, 2);
  assert.equal(r.rlcs.season, 2);
  assert.ok(r.rlcs.events[0].start.startsWith("2027-11"));
  assert.equal(C.standings(r, { kind: "major", mode: 3, split: 1, season: 2 }).length, 0);
  const old = C.table(r, { kind: "worlds", mode: 3, season: 1 });
  assert.equal(old.rows.filter((x) => x.how).length, 20, "last season can still be read");
  assert.equal(Object.values(r.circuit).filter((x) => x.season === 1).length, r.rlcs.events.filter((x) => !x.own).length, "every event of it was played");
  const board = (await lab.view()).scene.board;
  assert.equal(board.season, 2);
  assert.deepEqual(r.life.chapters.map((x) => [x.season, x.split]), [[1, 2], [1, 1]]);
  lab.stop();
});

test("RLCS • a save from before: Regionals become Opens, points by the new table, a cup in progress is finished", () => {
  const point = (key, place, points, core) => ({ key, name: key === "user" ? "Mine" : key, region: "EU", place, points, core });
  const regional = (n, split, place) => ({ season: 1, mode: 3, kind: "regional", split, title: `RLCS S1 · 3v3 EU Regional ${n} · Split ${split}`, winner: "x", points: [point("user", place, 24, [2, 3]), point("EU:club:40", 2, 18), point("EU:name:Low", 64, 1)] });
  const teams = Array.from({ length: 16 }, (_, i) => ({ key: i ? "EU:name:t" + i : "user", name: i ? "t" + i : "Mine", region: "EU", mmr: 1500, core: i ? undefined : [2, 3] }));
  const cup = (id, kind, rounds, more) => ({ event: { id, kind, title: "RLCS S1 · 3v3 EU Regional 3 · Split 1", split: 1, season: 1, tier: "A", mode: 3, region: "EU", start: "2026-12-20", end: "2026-12-22", bestOf: 5, stages: ["Open Qualifiers", "Play-ins", "Swiss Stage", "Quarterfinals", "Semifinals", "Grand Final"] }, roster: [{ id: 2 }, { id: 3 }], rounds, stageIdx: 2, ...more });
  const swiss = { teams: copy(teams), region: "EU", fieldQuality: 0.5, round: 2, log: [], out: [...Array(16)].map((_, i) => ({ key: "o" + i, name: "o" + i, place: 32 })), record: { user: [0, 0] }, through: [], swiss: true };
  const r = {
    region: "EU", since: "2026-10-01", day: "2026-12-20", world: {}, mmr: 2100, name: "me", teamName: "Mine", stack: ["a", "b"], contacts: [], mateStats: {}, roadRevision: 4,
    circuit: { a: regional(1, 1, 1), b: regional(2, 1, 12) }, archive: [{ kind: "regional", title: "x", rounds: [] }],
    entries: { live: cup("live", "regional", [{ won: true }, { won: true }], { draw: swiss }), later: cup("later", "major", [], {}) },
  };
  Career.season(r, 3);
  assert.equal(r.roadRevision, 5);
  const [a, b] = Object.values(r.circuit);
  assert.deepEqual([a.kind, a.index, a.season, b.index], ["open", 1, 3, 2], "in the season the career is in");
  assert.deepEqual([a, b].map((x) => x.points.find((p) => p.key === "user").points), [15, 2], "the places are worth what the rules say");
  assert.equal(a.points.find((p) => p.key === "EU:club:40").clubId, 40);
  assert.equal(C.table(r, { kind: "major", mode: 3, split: 1, season: 3 }).me.points, 17);
  assert.deepEqual(Object.keys(r.entries), ["live"], "a cup that has not begun is given back");
  const en = r.entries.live, e = en.event;
  assert.deepEqual([e.kind, e.index], ["open", 3]);
  let at = C.where(en.draw, e), n = 0;
  assert.equal(e.stages[at.stageIdx], "Swiss Stage", "it goes on where it stood");
  const labels = [];
  while (at) (labels.push(e.stages[at.stageIdx]), (at = C.next(en.draw, e, true)), assert.ok(++n < 12));
  assert.deepEqual([...new Set(labels)], ["Swiss Stage", "Quarterfinals", "Semifinals", "Grand Final"]);
  const res = C.finish(r, e, en.draw);
  assert.equal(res.points.place, 1);
  assert.equal(C.qualified({ ...r, day: "2027-01-01" }, { kind: "major", mode: 3, split: 1, season: 3, tier: "S" }), "");
  const same = JSON.stringify(r);
  Career.season(r, 3);
  assert.equal(JSON.stringify(r), same, "once");
});

test("RLCS • every reason and stage has its German", () => {
  const r = scene();
  const lines = new Set(["Your club plays this event in its own season"]);
  for (const reg of ["EU", "OCE"]) {
    const x = { ...scene(reg), entries: {} };
    for (const e of C.scheduled(x, x.day)) (lines.add(C.qualified(x, e)), e.stages.forEach((s) => lines.add(s)));
    for (const e of C.scheduled(x, x.day).sort((a, b) => (a.start < b.start ? -1 : 1))) (play(x, e), C.scheduled(x, x.day).forEach((y) => lines.add(C.qualified(x, y))));
  }
  for (const s of ["Upper Quarterfinals", "Lower Quarterfinals", "Lower Round 1", "Lower Round 2"]) lines.add(s);
  lines.delete("");
  for (const line of lines) {
    assert.ok(line === "Playoffs" || Words.known(line), "no German for: " + line);
  }
  assert.ok(r);
});

test("RLCS • the club's result is yours when you were on the pitch, whatever its line-up says", async () => {
  for (const plays of [true, false]) {
    const lab = await Lab.start(), s = lab.state(), r = lab.scene(), open = s.events.find((e) => e.kind === "open" && Number(e.index) === 1);
    const club = s.teams.find((t) => t.region === "eu" && !t.rlcFreeAgent && !t.national && t.playerIds.length < 6);
    lab.data().offer = { id: 900, clubId: club.id, club: club.name, role: "squad", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr: 72 };
    assert.ok((await lab.act("sign")).ok);
    club.lineup = club.playerIds.filter((id) => id !== s.userPlayerId).slice(0, 3);
    const line = (id) => ({ id, goals: 1 });
    s.fixtures.push({ id: 99001, eventId: open.id, homeId: club.id, awayId: 1, date: open.startDate, played: true, games: [{ homeLines: [line(club.playerIds[0]), line(plays ? s.userPlayerId : -5)], awayLines: [] }] });
    for (let i = 0; i < 90 && !Object.values(r.circuit || {}).some((c) => c.kind === "open" && c.index === 1 && c.settled); i++) lab.advance();
    lab.advance();
    const id = Object.keys(r.circuit).find((k) => r.circuit[k].kind === "open" && r.circuit[k].index === 1), place = r.circuit[id].points.find((p) => p.clubId === club.id)?.place;
    assert.ok(place <= 16, "the club was in it");
    assert.equal(r.clubRuns?.[id]?.place, plays ? place : undefined, plays ? "he played" : "he sat on the bench");
    lab.stop();
  }
});
