"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const DIR = path.join(__dirname, "..", "core", "plugins", "historical");
const at = (p) => require(path.join(DIR, p));
const records = at("records");
const { stages, leadsTo } = at("view");
const S = at("stages");
const season = at("season");
const regions = at("regions");
const slim = at("slim");
const starter = at("start");
const pictures = at("pictures");
const arenas = at("arenas");
const cars = at("cars");
const logos = at("logos");
const kickoff = at("kickoff");
const view = at("view");
const rosters = at("rosters");
const squads = at("squads");

test("history: 16 seasons in order, each with clubs to take over", () => {
  const list = starter.seasons();
  assert.equal(list.length, 16);
  assert.deepEqual(list.slice(0, 3).map((s) => s.regions), [["eu", "na"], ["eu", "na"], ["eu", "na", "oce"]]);
  assert.ok(list.every((s, i) => !i || s.start > list[i - 1].start));
  assert.ok(!list[2].rivals && list[3].rivals, "the Rival Series begins in Season 4");
  for (const s of list) {
    const c = starter.clubs(s.key, s.regions[0]);
    assert.ok(c.length >= 8 && c.every((x) => x.players.length >= 3 && x.strength >= 48 && x.strength <= 95), s.label);
  }
});

test("history: the records agree with what happened and with themselves", () => {
  const { eras, players } = records.read();
  const won = Object.fromEntries(eras.flatMap((e) => e.events.filter((x) => x.kind === "worlds" && x.region === "world").map((x) => [e.key, x.won[0]])));
  assert.deepEqual(won, { 1: "iBUYPOWER", 2: "FlipSid3 Tactics", 3: "Northern Gaming", 4: "Gale Force eSports", 5: "Team Dignitas", 6: "Cloud9", 7: "Renault Vitality", 8: "NRG Esports", 2022: "Team BDS", 2023: "Team Vitality", 2024: "Team BDS", 2025: "NRG", 2026: "Team Falcons" });
  const size = (era, key) => Object.entries(eras.find((e) => e.key === era).events.find((x) => x.key === key).slots).reduce((n, [r, s]) => n + (r === "*" ? 0 : s.take), 0);
  assert.deepEqual([size("1", "worlds"), size("8", "worlds"), size("2022", "worlds"), size("2024", "major-1"), size("2026", "boston"), size("2026", "worlds")], [8, 12, 24, 16, 16, 20]);
  for (const era of eras) {
    const by = new Map(era.events.map((e) => [e.key, e]));
    const clubs = new Map(era.clubs.map((c) => [c.key, c]));
    assert.equal(by.size, era.events.length, era.label);
    for (const e of era.events) {
      assert.ok(e.start <= e.end && e.stages.length && e.stages.every((s) => ["rr", "swiss", "gsl", "de", "se", "page", "hybrid"].includes(s.t) && s.bo >= 3), `${era.label} ${e.key}`);
      for (const f of e.field || []) if (f.from) assert.ok(by.get(f.from) && by.get(f.from).end < e.start, `${era.label}: ${e.key} waits for ${f.from}`);
      for (const k of e.teams) assert.ok(clubs.has(k), k);
      if (e.kind !== "lcq") assert.ok(e.won && e.prizes.length, `${era.label} ${e.key}`);
    }
    for (let phase = 0; phase < era.phases; phase++) {
      const at = new Set();
      for (const c of era.clubs) for (const b of c.by) if (b[0] === phase) for (const id of b.slice(1).flat()) assert.ok(!at.has(id) && at.add(id) && players[id] && era.ratings[id], `${era.label}: ${id} once`);
    }
  }
});

test("history: every way a season was played ends with everybody placed once", () => {
  const seen = new Set();
  for (const era of records.read().eras)
    for (const e of era.events) {
      const key = JSON.stringify(e.stages.map(({ days, ...s }) => s));
      if (seen.has(key)) continue;
      seen.add(key);
      for (const n of [5, 8, 10, 12, 13, 16, 20, 24, 32, 40, 64]) {
        if (n <= (e.stages[0].direct || 0) || (e.stages.length === 1 && e.stages[0].t === "page" && n > 6)) continue;
        const ev = { id: 1000, stages: JSON.parse(JSON.stringify(e.stages)), at: 0, slots: [], field: Array.from({ length: n }, (_, i) => i) };
        const over = S.run(ev, { today: "2020-01-01", dateOf: () => "2020-01-01", fixture: () => null, create: () => assert.fail("a fixture"), internal: () => true, simulate: (m) => ((m.teamA * 7 + m.teamB * 13) % 5 < 4 === m.teamA < m.teamB ? { winner: m.teamA, score: [3, 1] } : { winner: m.teamB, score: [1, 3] }) });
        const order = S.finalOrder(ev).flat();
        assert.ok(over && order.length === n && new Set(order).size === n, `${era.label} ${e.key} with ${n}`);
        assert.equal(new Set(ev.slots.map((m) => m.id)).size, ev.slots.length);
        assert.ok(ev.slots.every((m) => m.bye || (m.teamA >= 0 && m.teamB >= 0 && m.teamA !== m.teamB && m.bestOf >= 3)));
      }
    }
  assert.ok(seen.size > 40);
});

test("history: page playoffs and the hybrid bracket send clubs where they went", () => {
  const play = (stage, n) => {
    const ev = { id: 1, stages: [{ bo: 7, adv: 1, days: [0, 0], ...stage }], at: 0, slots: [], field: Array.from({ length: n }, (_, i) => i + 1) };
    S.run(ev, { today: "2020-01-01", dateOf: () => "2020-01-01", internal: () => true, simulate: (m) => ({ winner: Math.min(m.teamA, m.teamB), score: m.teamA < m.teamB ? [4, 0] : [0, 4] }) });
    return { ev, met: (id) => { const m = ev.slots.find((x) => x.id.endsWith("-" + id)); return [m.teamA, m.teamB].sort((a, b) => a - b); }, order: S.finalOrder(ev) };
  };
  const page = play({ t: "page" }, 6);
  assert.deepEqual([page.met("u1"), page.met("l1"), page.met("l2"), page.met("sfa"), page.met("sfb"), page.met("final")], [[3, 4], [5, 6], [4, 5], [1, 4], [2, 3], [1, 2]]);
  assert.deepEqual(page.order, [[1], [2], [3, 4], [5], [6]]);
  const eight = play({ t: "hybrid" }, 8);
  assert.deepEqual([eight.met("u1m1"), eight.met("l1m1"), eight.met("qfa"), eight.met("final")], [[1, 4], [5, 8], [4, 6], [1, 2]]);
  assert.deepEqual(eight.order, [[1], [2], [3, 4], [5, 6], [7, 8]]);
  assert.deepEqual(play({ t: "hybrid", size: 12 }, 12).order.map((t) => t.length), [1, 1, 2, 2, 2, 4]);
  const de = play({ t: "de", reset: true }, 8);
  assert.deepEqual(de.order.map((t) => t.length), [1, 1, 1, 1, 2, 2]);
  assert.ok(de.ev.slots.find((m) => m.id.endsWith("final2")).bye, "the upper bracket's club won: no second final");
});

test("history: a final in sets needs two of three series", () => {
  const made = new Map();
  let id = 0;
  const ev = { id: 1, stages: [{ t: "se", bo: 7, adv: 1, sets: "final", days: [0, 0] }], at: 0, slots: [], field: [1, 2] };
  const env = { today: "2020-01-01", dateOf: () => "2020-01-01", fixture: (x) => made.get(x), internal: () => false, create: (m) => (made.set(++id, { id, homeId: m.teamA, awayId: m.teamB, played: false }), (m.fixtureId = id), made.get(id)) };
  const win = (home) => Object.assign(made.get(id), { played: true, homeWins: home ? 4 : 2, awayWins: home ? 2 : 4 });
  assert.equal(S.run(ev, env), false);
  win(true);
  assert.equal(S.run(ev, env), false);
  win(false);
  assert.equal(S.run(ev, env), false);
  assert.equal(id, 3);
  win(false);
  assert.equal(S.run(ev, env), true);
  assert.deepEqual([ev.slots[0].winner, ev.slots[0].score, ev.slots[0].seriesIds], [2, [1, 2], [1, 2, 3]]);
});

test("history: clubs sign players before a season, between its splits and after it", () => {
  const at = (n, date) => season.transferWindow({ season: n }, date);
  assert.equal(at(11, "2021-09-20").kind, "pre-season");
  assert.equal(at(11, "2021-10-23").open, false);
  assert.equal(at(11, "2021-12-20").kind, "mid-season");
  assert.equal(at(11, "2022-09-01").kind, "off-season");
  assert.equal(at(4, "2017-10-25").open, false, "not between the league and its finals");
  assert.notEqual(season.windowKey({ season: 11 }, "2021-12-20"), season.windowKey({ season: 11 }, "2022-04-10"));
});

test("history: arenas and cars of the time", () => {
  for (let n = 1; n <= 16; n++) assert.ok(arenas.arenasOf(n).length >= 6, `season ${n}`);
  assert.ok(!arenas.arenasOf(1).some((a) => a.name === "Forbidden Temple") && arenas.arenasOf(1).some((a) => a.name === "Beckwith Park"));
  const make = () => () => 0.4;
  const list = arenas.seriesFor({ season: 5 }, { id: 3, eventId: 9, bestOf: 7 }, make);
  assert.ok(list.length >= 7 && new Set(list.map((a) => a.upk)).size === list.length);
  const next = (club, home, kit, p) => ({ carId: cars.FENNEC, decalId: 5, kit, custom: p.custom });
  const drive = (date) => cars.livery(date, { historyKey: "x", custom: true }, next, [{ name: "A" }, true, "home", null, 0]);
  assert.ok([cars.OCTANE, cars.DOMINUS].includes(drive("2017-01-01").carId));
  assert.deepEqual([drive("2017-01-01").decalId, drive("2020-02-01").carId, drive("2020-02-01").decalId], [0, cars.FENNEC, 0]);
  assert.deepEqual([drive("2021-02-01").decalId, drive("2021-02-01").custom, drive("2025-02-01").custom], [5, true, false]);
});

test("history: other regions are kept like the game keeps them, and come together for the season engine", () => {
  const s = { userTeamId: 1, userRegion: "eu", teams: [{ id: 1, region: "eu" }, { id: 2, region: "na" }], historical: {}, events: [{ id: 10, index: 1, region: "eu" }, { id: 11, index: 2, region: "na" }, { id: 12, index: 3, region: "world" }], fixtures: [{ id: 1, eventId: 10, homeId: 1, awayId: 5 }, { id: 2, eventId: 11, homeId: 2, awayId: 6 }] };
  regions.join(s);
  regions.split(s);
  assert.deepEqual(s.events.map((e) => e.id), [10, 12]);
  assert.deepEqual(s.regionEvents.na.map((e) => e.id), [11]);
  assert.deepEqual(s.fixtures.map((f) => f.id), [1]);
  const seen = regions.together(s, () => [s.events.map((e) => e.id), s.fixtures.length]);
  assert.deepEqual(seen, [[10, 11, 12], 2]);
  assert.throws(() => regions.together(s, () => { throw new Error("x"); }));
  assert.equal(s.historical.joined, undefined, "apart again after an error");
  // you move to North America: its events are yours
  s.userTeamId = 2;
  regions.together(s, () => 0);
  assert.deepEqual(s.events.map((e) => e.id), [11, 12]);
});

test("history: an event of another region keeps its results without the series, yours keep every game", () => {
  const game = { homeGoals: 2, awayGoals: 1, homeLines: [{ id: 1 }], awayLines: [{ id: 2 }], simulated: true };
  const fx = (id, eventId, h, a) => ({ id, eventId, homeId: h, awayId: a, homeWins: 3, awayWins: 1, played: true, date: "2017-09-01", games: [game] });
  const s = { userTeamId: 1, teams: [{ id: 1, region: "eu" }], fixtures: [fx(1, 10, 1, 3), fx(2, 11, 7, 8)], events: [{ id: 10, region: "eu", stage: "done", kind: "open", slots: [{ id: "a", fixtureId: 1, winner: 1 }] }, { id: 11, region: "na", stage: "done", kind: "open", slots: [{ id: "b", teamA: 7, teamB: 8, fixtureId: 2, winner: 7 }] }, { id: 12, key: "na/play-in", region: "na", stage: "done", kind: "lcq", slots: [{ id: "c", winner: 7 }], standings: Array(64).fill({}) }] };
  slim.slimEvents(s);
  assert.deepEqual(s.fixtures.map((f) => f.id), [1]);
  assert.equal(s.fixtures[0].games[0].homeLines.length, 1);
  const b = s.events[1].slots[0];
  assert.deepEqual([b.winsW, b.winsL, b.fixtureId], [3, 1, undefined]);
  assert.deepEqual([s.events[2].slots.length, s.events[2].standings.length], [0, 32], "a qualifier far away keeps its order");
});

test("history: the stages of an event are drawn as what they are", () => {
  const m = (id, stage, round, a, b, winner, k, more) => ({ id, stage, round, teamA: a, teamB: b, winner, score: winner === a ? [3, 1] : [1, 3], k, ...more });
  const ev = { id: 9, key: "eu/league", stages: [{ t: "rr", key: "A" }, { t: "swiss", key: "B" }, { t: "page", key: "P" }], groups: [{ prefix: "E9A", seeds: [1, 2, 3] }], slots: [m("E9A-r1m1", "group", 0, 1, 2, 2, "A"), m("E9B-s1m1", "group", 0, 1, 2, 1, "B"), m("E9B-s1m2", "group", 0, 3, null, 3, "B", { bye: true }), m("E9P-sfa", "semi", 0, 1, 3, 3, "P"), m("E9P-final", "final", 1, 3, 2, 3, "P")] };
  const st = stages(ev, []);
  assert.deepEqual(st.map((s) => s.kind), ["groups", "swiss", "tree"]);
  assert.deepEqual(st[0].groups[0].table.map((r) => r.id), [2, 3, 1]);
  assert.equal(st[1].rounds[0].list.length, 1, "a bye is no match");
  assert.deepEqual(st[2].cols[1].list[0].from, ["E9P-sfa"]);
  const later = [{ id: 2, key: "worlds", kind: "worlds", name: "W", entries: [{ from: "eu/league", take: 4 }] }, { id: 3, key: "m", kind: "major", name: "M", pointsFrom: ["eu/*"], stage: "pending" }, { id: 4, key: "o", kind: "open", name: "O", pointsFrom: ["eu/*"], stage: "pending" }];
  assert.deepEqual(leadsTo(ev, later), [{ id: 2, name: "W", take: 4 }, { id: 3, name: "M", take: null, points: true }]);
});

test("history: seasons played with beta.15 keep their pages: pool, groups, Swiss, bracket with its lines", () => {
  const sl = (id, stage, round, a, b, winner, w = 3, l = 1) => ({ id, stage, round, teamA: a, teamB: b, winner, winsW: w, winsL: l });
  const ev = { key: "x", groups: [{ prefix: "E9AA", seeds: [1, 2, 3] }], slots: [sl("E9Q1P4-upper-0-1", "upper", 1, 1, 9, 1), sl("E9AA-0-0", "group", 1, 1, 2, 2), sl("E9B-0-0", "group", 1, 1, 2, 1), sl("E9C-semi-a", "semi", 1, 1, 2, 1), sl("E9C-semi-b", "semi", 1, 3, 4, 4), sl("E9C-final", "final", 2, 1, 4, 4, 4, 2)] };
  const st = stages(ev, []);
  assert.deepEqual(st.map((s) => s.kind), ["pool", "groups", "swiss", "tree"]);
  assert.equal(st[0].pool, 4);
  assert.deepEqual(st[1].groups[0].table.map((r) => r.id), [2, 3, 1]);
  assert.deepEqual(st[3].cols.map((c) => c.key), ["semi", "final"]);
  assert.deepEqual(st[3].cols[1].list[0].from, ["E9C-semi-a", "E9C-semi-b"]);
  assert.deepEqual(st[3].cols[1].list[0].score, [2, 4]);
  assert.deepEqual(leadsTo(ev, [ev, { id: 2, key: "y", name: "Y", entries: [{ from: "x", take: 2 }] }, { id: 3, key: "z", name: "Z" }]), [{ id: 2, name: "Y", take: 2 }]);
});

test("history: BoostHub ships no crest or photo, and nothing asks for a ZIP", () => {
  const files = fs.readdirSync(DIR, { recursive: true }).map(String);
  assert.ok(!files.some((f) => /\.(png|jpe?g|webp|avif|svg|zip)$/i.test(f)));
  assert.deepEqual(files.filter((f) => /\.gz$/.test(f)).map((f) => path.basename(f)), ["rlcs.json.gz"]);
  pictures.setDrawing({ crest: (t) => "custom:" + t.abbrev, portrait: (n) => "face-" + n, wearsCrest: (t) => String(t.logo).startsWith("custom:") });
  const s = { userTeamId: 1, teams: [{ id: 1, name: "Nobody Knows", abbrev: "NK", region: "eu", historyKey: "eu:nk", logo: null, playerIds: [5, 6] }, { id: 2, name: "Edited", abbrev: "ED", region: "eu", historyKey: "eu:ed", logo: "my.png", playerIds: [] }], players: [{ id: 5, teamId: 1, name: "A", historyKey: "a" }, { id: 6, teamId: 1, name: "B", historyKey: "b", nation: "France" }] };
  pictures.setFaces(() => ({ b: { file: "b.png" } }));
  pictures.dress(s);
  pictures.setDrawing(null);
  pictures.setFaces(null);
  assert.deepEqual([s.teams[0].logo, s.teams[1].logo, s.players[0].customPhoto, s.players[1].customPhoto, s.players[1].gamePhoto], ["custom:NK", "my.png", "face-A", undefined, "b"]);
});

test("history: every event of every season is called what it was", () => {
  const seen = {};
  for (const era of records.read().eras) for (const e of era.events) (seen[era.key] = seen[era.key] || {})[e.key.split("/").pop()] = view.typeOf(e);
  assert.deepEqual(seen["1"], { "qualifier-1": "league", "open-1": "qualifier", "open-2": "qualifier", "qualifier-2": "league", worlds: "worlds" });
  assert.deepEqual(seen["5"], { "play-in": "qualifier", "qualifier-1": "qualifier", rivals: "rivals", league: "league", final: "league", promotion: "promotion", worlds: "worlds" });
  assert.deepEqual([seen.X["fall-1"], seen.X["fall-1-q"], seen.X["grid-fall-1"], seen.X["fall-major"], seen.X.championship], ["regional", "qualifier", "grid", "major", "championship"]);
  assert.deepEqual([seen["2023"]["fall-cup"], seen["2023"]["fall-cup-oq"], seen["2025"]["open-1"], seen["2025"].lcq, seen["2027"]["kick-off"]], ["regional", "qualifier", "open", "lcq", "kickoff"]);
  assert.equal(view.typeOf({ kind: "lcq", name: "LCQ" }), "lcq", "an event of a normal career is what the game says");
});

test("history: who comes through a qualifier together stands in the order of the seeds", () => {
  for (const [n, adv, t] of [[64, 14, "de"], [64, 8, "de"], [32, 6, "de"], [16, 4, "se"]]) {
    const ev = { id: 1, stages: [{ t, adv, bo: 5, days: [0, 0] }], at: 0, slots: [], field: Array.from({ length: n }, (_, i) => i + 1) };
    S.run(ev, { today: "2020-01-01", dateOf: () => "2020-01-01", fixture: () => null, internal: () => true, simulate: (m) => ({ winner: Math.min(m.teamA, m.teamB), score: [3, 0] }) });
    assert.deepEqual(S.finalOrder(ev).flat().slice(0, adv), Array.from({ length: adv }, (_, i) => i + 1), `${t} ${n} -> ${adv}`);
  }
});

test("history: matches of qualifiers count for no record, also in a career from before", () => {
  const book = require("../core/plugins/records/book");
  const line = (id, goals) => ({ id, name: "P" + id, goals, assists: 0, saves: 0, points: goals * 100 });
  const fx = (id, eventId, goals) => ({ id, eventId, homeId: 1, awayId: 2, homeWins: 1, awayWins: 0, played: true, date: "2018-03-10", games: [{ homeGoals: goals, awayGoals: 0, homeLines: [line(5, goals)], awayLines: [line(6, 0)] }] });
  const slot = (id, fixtureId, k) => ({ id, k, teamA: 1, teamB: 2, winner: 1, fixtureId });
  const events = [
    { id: 10, key: "eu/play-in", name: "Play-In", kind: "lcq", region: "eu", stage: "done", stages: [{ t: "de", key: "P" }], slots: [slot("a", 1, "P")] },
    { id: 11, key: "eu/league", name: "League", kind: "open", region: "eu", stage: "done", stages: [{ t: "rr", key: "A" }, { t: "se", key: "P" }], slots: [slot("b", 2, "A")] },
    { id: 12, key: "eu/open-1", name: "Open", kind: "open", region: "eu", stage: "done", open: { field: 64 }, stages: [{ t: "de", key: "A" }, { t: "swiss", key: "P" }], slots: [slot("c", 3, "A"), slot("d", 4, "P")] },
  ];
  const s = { season: 1, userRegion: "eu", teams: [{ id: 1, name: "One" }, { id: 2, name: "Two" }], players: [], events, regionEvents: {}, fixtures: [fx(1, 10, 9), fx(2, 11, 2), fx(3, 12, 8), fx(4, 12, 3)], historical: { version: 2 } };
  const data = book.empty();
  book.update(data, s);
  assert.equal(data.books["game.goals"][0].v, 9);
  assert.equal(season.markQualifiers(s), true);
  assert.equal(season.markQualifiers(s), false, "once");
  assert.deepEqual(s.fixtures.map((f) => !!f.qualifier), [true, false, true, false]);
  book.update(data, s);
  assert.deepEqual(data.books["game.goals"].map((e) => e.v), [3, 2], "the old entries went too");
  assert.deepEqual(data.books["match.margin"].map((e) => e.v), [3, 2]);
});

const fakeGame = { makeCustomPlayer: (p, o) => ({ ...p, ...o, custom: true }) };
const leagueOfToday = () => ({ key: "2027||", regions: [{ id: "eu", name: "Europe", clubs: [{ id: 1, name: "Today", squad: [{ id: 5 }, { id: 6 }, { id: 7 }] }] }, { id: "custom", clubs: [{ id: "custom", anyPlayer: true, squad: [] }] }], freeAgents: [], state: { teams: [{ id: 1, name: "Today" }], players: [{ id: 5, name: "GarrettG" }, { id: 6, name: "B" }, { id: 7, name: "C" }] } });

test("Kick Off: clubs of any season join the game's league, which stays as it is", () => {
  assert.deepEqual(kickoff.wanted({}), []);
  assert.deepEqual(kickoff.wanted({ rlcSeasons: { home: "1", away: "nope" } }), ["1"]);
  assert.deepEqual(kickoff.wanted({ rlcSeasons: { home: "6", away: "6" } }), ["6"]);
  const base = leagueOfToday();
  const before = JSON.stringify(base);
  const parts = ["1", "6"].map((k) => kickoff.clubsOf(k, fakeGame));
  const all = kickoff.join(base, parts);
  assert.equal(JSON.stringify(base), before);
  assert.deepEqual(all.regions.map((r) => r.id), ["eu", "custom", "rlch-1-eu", "rlch-1-na", "rlch-6-eu", "rlch-6-na", "rlch-6-oce"]);
  const f3 = all.regions[2].clubs.find((c) => c.name === "FlipSid3 Tactics");
  const c9 = all.regions[5].clubs.find((c) => c.name === "Cloud9");
  assert.deepEqual(f3.squad.slice(0, 3).map((p) => p.name).sort(), ["kuxir97", "Markydooda", "M1k3Rules"].sort());
  assert.deepEqual(c9.squad.slice(0, 3).map((p) => p.name), ["SquishyMuffinz", "Torment", "Gimmick"]);
  assert.equal(c9.regionName, "North America · Season 6");
  assert.deepEqual(kickoff.dayOf(all.state.teams.find((t) => t.id === c9.id)), "2018-09-01");
  assert.equal(kickoff.dayOf(all.state.teams[0]), null);
});

test("Kick Off: every season's ids are unique, whole numbers and always the same; every club can play", () => {
  const ids = new Set();
  for (const era of records.read().eras) {
    const part = kickoff.clubsOf(era.key, fakeGame);
    for (const x of [...part.teams, ...part.players]) assert.ok(Number.isInteger(x.id) && x.id < 2000000 && !ids.has(x.id) && ids.add(x.id), `${era.label} ${x.name}`);
    const players = new Map(part.players.map((p) => [p.id, p]));
    for (const t of part.teams) assert.ok(t.playerIds.length >= 3 && t.playerIds.length <= 10 && t.playerIds.every((id) => players.get(id).teamId === t.id), t.name);
    assert.deepEqual(kickoff.clubsOf(era.key, fakeGame).players.map((p) => p.id + p.name), part.players.map((p) => p.id + p.name));
    assert.ok(part.regions.every((r) => r.clubs.length), era.label);
  }
});

test("Kick Off: somebody who meets himself gets the season behind his name", () => {
  const nrg = (k) => { const p = kickoff.clubsOf(k, fakeGame); const t = p.teams.find((x) => x.historyKey === "na:nrg"); return { p, ids: t.playerIds }; };
  const a = nrg("5");
  const b = nrg("8");
  const all = kickoff.join(leagueOfToday(), [a.p, b.p]);
  const named = (q) => { const s = kickoff.tellApart(all.state, q); return ["home", "away"].map((x) => q.lineups[x].map((id) => s.players.find((p) => p.id === id).name)); };
  const [home, away] = named({ teamSize: 3, lineups: { home: a.ids.slice(0, 3), away: b.ids.slice(0, 3) } });
  assert.ok(home.includes("GarrettG (S5)") && away.includes("GarrettG (S8)") && home.includes("Fireburner"));
  assert.equal(new Set([...home, ...away].map((x) => x.toLowerCase())).size, 6);
  const [today, past] = named({ teamSize: 3, lineups: { home: [5, 6, 7], away: a.ids.slice(0, 3) } });
  assert.ok(today.includes("GarrettG") && past.includes("GarrettG (S5)"), "whoever plays today keeps his name");
  assert.equal(all.state.players.filter((p) => /\(S/.test(p.name)).length, 0, "the league keeps the real names");
  assert.equal(kickoff.tellApart(all.state, { teamSize: 3, lineups: { home: [5, 6, 7], away: b.ids.slice(1, 4) } }).players.length, all.state.players.length);
});

test("history: your own logos, for every season or for one", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bh-logos-"));
  t.after(() => (pictures.setOwn(null), fs.rmSync(dir, { recursive: true, force: true })));
  const put = (f, text) => (fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), fs.writeFileSync(path.join(dir, f), text));
  const kept = {};
  const own = logos.create({ dir: () => dir, eras: () => records.read().eras, store: () => ({ materialize: (x) => Object.assign(kept, x) }) });
  own.scan();
  assert.equal(own.of("NRG Esports", "5"), null, "no files yet");
  put("nrg-esports.png", "every");
  put("Season 5/NRG Esports.PNG", "five");
  put("2021-22/Team BDS.png", "bds");
  put("notes.txt", "x");
  put("Holidays/Cloud9.png", "not a season");
  own.scan();
  const [five, six] = [own.of("NRG Esports", "5"), own.of("NRG Esports", "6")];
  assert.ok(/^custom:[0-9a-f]{20}$/.test(five) && /^custom:/.test(six) && five !== six);
  assert.equal(own.of("NRG Esports", "5"), five);
  assert.ok(own.of("Team BDS", "2022") && !own.of("Team BDS", "2023") && !own.of("Cloud9", "6"));
  assert.equal(Object.keys(kept).length, 3);
  // in a career: from season to season, and back to the drawn one when the file is gone; the editor's logo stays
  pictures.setOwn(own);
  pictures.setDrawing({ crest: (x) => "custom:" + x.abbrev, wearsCrest: (x) => x.logo === "custom:" + x.abbrev });
  const s = { userTeamId: 1, players: [], teams: [{ id: 1, name: "NRG Esports", abbrev: "NN", region: "na", historyKey: "na:nrg", logo: null, playerIds: [] }, { id: 2, name: "Team BDS", abbrev: "BB", region: "eu", historyKey: "eu:bds", logo: "custom:edited", playerIds: [] }] };
  pictures.dress(s, "5");
  assert.deepEqual(s.teams.map((x) => x.logo), [five, "custom:edited"]);
  pictures.dress(s, "6");
  assert.equal(s.teams[0].logo, six);
  fs.rmSync(path.join(dir, "nrg-esports.png"));
  pictures.dress(s, "6");
  assert.ok(s.teams[0].logo === "custom:NN" || !/^custom:[0-9a-f]{20}$/.test(s.teams[0].logo));
  pictures.setDrawing(null);
  own.prepare();
  assert.ok(fs.existsSync(path.join(dir, "2021-22")) && /== Season 6 ==[\s\S]*Cloud9/.test(fs.readFileSync(path.join(dir, "Club names.txt"), "utf8")));
});

test("history: a player's country is one, not the code of a flag", () => {
  const { players } = records.read();
  assert.deepEqual(["uken", "uksc", "chile", "united arab emirates", "usca", "South Korea", "Finland <!--", null].map(records.nationOf), ["England", "Scotland", "Chile", "United Arab Emirates", null, "South Korea", "Finland", null]);
  assert.equal(records.person("markydooda", 1).nation, "Scotland");
  for (const p of Object.values(players)) assert.ok(records.nationOf(p.c) === null || /^\p{Lu}/u.test(records.nationOf(p.c)), p.c);
});

// ------------------------------------------------------------------ rosters that go their own way

const makeRand = (seed) => {
  let x = seed >>> 0 || 1;
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
};

test("history: the draft asks for your three picks, and is the same every time", () => {
  const q = { club: "na:cloud9", seed: 7, makeRand };
  const picks = [];
  for (let round = 1; round <= 3; round++) {
    const { turn } = rosters.draft("6", { ...q, picks });
    assert.equal(turn.round, round);
    assert.ok(turn.options.length === 14 && turn.pick >= 1 && turn.pick <= turn.of && turn.options.every((p) => p.name && p.rating && p.club));
    assert.deepEqual(rosters.draft("6", { ...q, picks }).turn, turn);
    picks.push(turn.options[1].key);
  }
  const { squads: made, turn } = rosters.draft("6", { ...q, picks });
  assert.equal(turn, null);
  assert.deepEqual(made.get("na:cloud9").slice(0, 3), picks);
  const all = [...made.values()].flat();
  assert.equal(new Set(all).size, all.length, "nobody twice");
  assert.ok([...made.values()].every((ids) => ids.length >= 3 && ids.length <= 4));
  assert.equal(made.size, records.read().eras[5].clubs.filter((c) => c.by[0][0] === 0).length);
  const lazy = rosters.draft("6", { ...q, picks: ["nobody"], auto: true });
  assert.ok(lazy.turn === null && lazy.squads.get("na:cloud9").length >= 3, "missing picks are made for you");
});

/** a career in short: every club of a season with its line-up, no engine */
function shortCareer(season, mode, rostersOf) {
  const era = records.read().eras[season - 1];
  const s = { season, mode: "manager", nextId: 1, players: [], teams: [], userTeamId: 1, historical: { version: 2, phase: 0, inactive: [], rosters: rostersOf } };
  era.clubs.filter((c) => c.by[0][0] === 0).forEach((c, i) => {
    const t = { id: i + 1, name: c.name, historyName: c.name, historyKey: c.key, region: c.region, abbrev: "X", logo: "x.png", colors: ["#111111", "#222222"], playerIds: [], lineup: [] };
    for (const id of c.by[0].slice(1).flat().slice(0, 4)) {
      const r = records.person(id, season);
      s.players.push({ id: s.nextId, name: r.name, historyKey: id, historyBaseline: r.rating, rating: r.rating, teamId: t.id });
      t.playerIds.push(s.nextId++);
    }
    t.lineup = t.playerIds.slice(0, 3);
    s.teams.push(t);
  });
  if (mode === "player") {
    s.mode = "player";
    s.players.push({ id: s.nextId, name: "Me", isUser: true, rating: 60, teamId: 1 });
    s.teams[0].playerIds.push(s.nextId);
    s.userPlayerId = s.nextId++;
  }
  return s;
}
const market = { makeCustomPlayer: (p, o) => ({ ...p, ...o, custom: true }), wageFor: () => 1000, budget: () => 1000, makeRand };
function whole(s, note) {
  const at = new Map();
  const by = new Map(s.players.map((p) => [p.id, p]));
  for (const t of s.teams) {
    for (const id of t.playerIds) {
      const p = by.get(id);
      assert.ok(p && !at.has(id) && p.teamId === t.id && !p.retired, `${note}: ${t.name} ${id} ${p && p.name}`);
      at.set(id, t);
    }
    if (!t.resting) assert.ok(t.lineup.length === 3 && new Set(t.lineup).size === 3 && t.lineup.every((id) => t.playerIds.includes(id)), `${note}: ${t.name} puts a team out`);
  }
  assert.ok(s.players.every((p) => p.teamId < 0 || at.has(p.id)), note);
  assert.equal(new Set(s.players.map((p) => p.id)).size, s.players.length, note);
}

for (const mode of ["manager", "player"])
  test(`history: free rosters stay whole from season to season (${mode})`, () => {
    const s = shortCareer(4, mode, "free");
    squads.apply(s, market, { season: true });
    whole(s, "start");
    const start = new Map(s.teams.map((t) => [t.historyKey, t.playerIds.map((id) => s.players.find((p) => p.id === id).historyKey)]));
    assert.deepEqual(start.get("eu:galeforce").slice(0, 3).sort(), ["kaydop", "turbopolsa", "violentpanda"], "the first season is the real one");
    let own = 0;
    for (let n = 5; n <= 12; n++) {
      rosters.remember(s);
      Object.assign(s, { season: n });
      s.historical.phase = 0;
      squads.apply(s, market, { season: true });
      whole(s, `season ${n}`);
      const era = records.read().eras[n - 1];
      const keys = new Set(era.clubs.map((c) => c.key));
      assert.ok(s.teams.every((t) => t.id === s.userTeamId || keys.has(t.historyKey)), "only clubs of the season");
      for (const p of s.players) if (p.teamId >= 0 && p.historyKey && era.ratings[p.historyKey] != null && s.teams.find((t) => t.id === p.teamId).id !== s.userTeamId) assert.ok(Math.abs(p.rating - era.ratings[p.historyKey]) <= 4, `${p.name} is as strong as he was`);
      const real = new Map(era.clubs.filter((c) => c.by[0][0] === 0).map((c) => [c.key, new Set(c.by[0].slice(1).flat())]));
      own += s.teams.filter((t) => real.has(t.historyKey) && t.lineup.some((id) => !real.get(t.historyKey).has(s.players.find((p) => p.id === id).historyKey))).length;
      if (mode === "player") assert.ok(s.teams.find((t) => t.id === s.userTeamId).playerIds.includes(s.userPlayerId), "you stay where you are");
      for (let phase = 1; phase < era.phases; phase++) {
        s.historical.phase = phase;
        squads.apply(s, market, {});
        whole(s, `season ${n}, split ${phase + 1}`);
      }
    }
    assert.ok(own > 200, `line-ups nobody ever saw: ${own}`);
    assert.ok(Array.isArray(s.historical.moves) && s.historical.moves.length && s.historical.moves.every((m) => m.from !== m.to));
  });

test("history: whoever takes over a line-up of a club that stops takes over who plays there now", () => {
  const s = shortCareer(5, "manager", "free");
  s.userTeamId = s.teams.find((t) => t.historyKey === "na:nrg").id;
  squads.apply(s, market, { season: true });
  const gfe = s.teams.find((t) => t.historyKey === "eu:galeforce");
  const name = (id) => s.players.find((p) => p.id === id).historyKey;
  const calm = { ...market, makeRand: () => () => 0.99 }; // (nobody wants to leave)
  Object.assign(s, { season: 6 });
  const was = gfe.playerIds.map(name).filter((k) => records.read().eras.slice(5).some((e) => e.ratings[k] != null));
  squads.apply(s, calm, { season: true });
  const dig = s.teams.find((t) => t.historyKey === "eu:dignitas");
  assert.ok(!s.teams.includes(gfe) && was.every((k) => dig.playerIds.map(name).includes(k)));
});

test("history: what the start page sends is checked", () => {
  const { clean } = at("main");
  const c = clean({ era: "4", club: "eu:x", mode: "hacker", playerName: "  Me ".padEnd(60, "x"), playerRating: 500, playerAge: 3, matchLength: 99 });
  assert.equal(c.mode, "manager");
  assert.equal(c.playerName.length, 24);
  assert.equal(c.playerRating, 99);
  assert.equal(c.playerAge, 15);
  assert.equal(c.matchLength, 10);
  assert.equal(clean({}).seriesLength, "historical");
  assert.deepEqual([clean({}).rosters, clean({ rosters: "draft" }).rosters, clean({ rosters: "x" }).rosters, clean({ picks: ["a", "b", "c", "d"] }).picks.length], ["real", "draft", "real", 3]);
});

// ------------------------------------------------------------------ with the installed game's engine

const GAME = path.join(process.env.LOCALAPPDATA || "", "Programs", "RL Career Hub", "resources", "app.asar");
test("history: a season is played to its end and the next one begins (the game's own engine)", { skip: !fs.existsSync(GAME) && "RL Career Hub is not installed" }, (t) => {
  const asar = require("../installer/asar");
  const { APPENDS, SCOPED } = require("../installer/patch");
  const archive = asar.readArchive(GAME);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bh-hist-game-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // the engine's own files and the data they read
  const walk = (node, p = "") => Object.entries(node.files || {}).flatMap(([k, v]) => (v.files ? walk(v, `${p}${k}/`) : [`${p}${k}`]));
  for (const f of walk(archive.header || archive.tree || archive).filter((x) => /^(engine\/|setup\/[^/]+\.js$|data\/[^/]+\.json$|renderer\/(i18n\.js|lang\/))/.test(x))) {
    const buf = asar.readFile(archive, f);
    if (!buf) continue;
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), Object.values(SCOPED).includes(f) ? buf.toString("utf8") + APPENDS[f] : buf);
  }
  const engine = require(path.join(dir, "engine", "league.js"));
  const scopes = { ...globalThis.__rlcCoreScopes };
  let state = null;
  scopes.main = (code) => (code.startsWith("typeof state") ? state : undefined);
  const { Logger } = require("../core/kernel/logger");
  const { Kernel } = require("../core/kernel/kernel");
  const { GameAdapter } = require("../core/game/adapter");
  const logger = new Logger({ console: false });
  const data = path.join(dir, "data-hub");
  fs.mkdirSync(data);
  const root = path.join(__dirname, "..", "core", "plugins");
  fs.writeFileSync(path.join(data, "plugins.json"), JSON.stringify({ enabled: Object.fromEntries(fs.readdirSync(root).map((p) => [p, p === "historical"])) }));
  const kernel = new Kernel({ coreVersion: "0.3.0", gameVersion: "0.2.0-beta.38", dataDir: data, logger, pluginDirs: [{ path: root, source: "builtin" }] });
  new GameAdapter({ kernel, scopes, engine, logger: logger.child("game") }).attach();
  kernel.start();
  t.after(() => kernel.stop());
  const hooks = kernel.services.get("historical-career").hooks;
  hooks.attach();
  const league = (n) => scopes.league(n);
  const club = starter.clubs("4", "eu")[0].key;
  const eng = { generateLeague: (...a) => league("generateLeague")(...a), makeRand: league("makeRand"), ensureObjectives: league("ensureObjectives"), begin: (s) => hooks.start(s) };
  state = starter.build(eng, { era: "4", club, mode: "manager" }).state;
  kernel.game._checkCareer();
  const rand = league("makeRand")(7);
  engine.migrateState(state, rand, null);
  assert.equal(state.currentDate, "2017-08-12");
  assert.ok(state.regionEvents.na.length && state.events.every((e) => e.region === "eu" || e.region === "world"));
  let played = 0;
  for (let i = 0; i < 400 && state.season === 4; i++) {
    const r = engine.advance(state, rand, "day");
    if (r.stopped === "matchday") {
      const f = state.fixtures.find((x) => x.id === r.fixtureId);
      for (let g = 0; !f.played && g < 9; g++) league("simulateFixture")(state, f, rand);
      played++;
    } else if (r.stopped === "season-end") {
      const worlds = state.events.find((e) => e.key === "worlds");
      assert.ok(worlds.championId != null && worlds.standings[0].prize > 0);
      const winner = state.players.find((p) => state.teams.find((x) => x.id === worlds.championId).playerIds.includes(p.id));
      assert.ok(winner.titles.some((x) => x.label === "RLCS Season 4 World Champion"));
      assert.equal(scopes.titles("describe")(winner.titles.find((x) => x.label === "RLCS Season 4 World Champion")).text, "RLCS Season 4 World Champion");
      engine.startNextSeason(state, rand);
    }
  }
  assert.equal(state.season, 5);
  assert.equal(state.currentDate, "2018-02-17");
  assert.ok(played >= 7, "the club played its league");
  assert.equal(state.seasonHistory[0].label, "Season 4");
  assert.ok(state.seasonHistory[0].regionEvents.oce.length);
  assert.ok(JSON.stringify(state).length < 3e6, "the save stays small");
  const league4 = state.seasonHistory[0].events.find((e) => e.key === "eu/league");
  assert.deepEqual(state.historical.last["eu/league"].slice(0, 6).map((x) => x.id), league4.standings.slice(0, 6).map((x) => x.teamId), "the places for next season");
  // a career of v0.3.0-beta.15 (other names inside) goes on with its season from the start
  state.historical = { version: 1, inactive: [], userTransfers: [3] };
  state.currentDate = "2018-04-01";
  engine.migrateState(state, rand, null);
  assert.deepEqual([state.historical.version, state.historical.label, state.currentDate, state.events[0].stage], [2, "Season 5", "2018-02-17", "pending"]);
  const said = logger.ring.filter((r) => r.level === "error" && !/^game part not found/.test(r.msg)).map((r) => r.msg);
  assert.deepEqual(said, []);
  // a normal career afterwards: none of the hooks are left
  state = null;
  kernel.game._checkCareer();
  assert.equal(hooks.attached(), false);
});
