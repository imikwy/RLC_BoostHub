"use strict";

// The special events of the season circuit: other formats (gauntlet, lives, two camps: ewc/engine.js), other rosters
// (captains draft, duos, regions, nations: tournaments/mixed.js), the Midweek Series, the season page's five acts
// (tournaments/season.js), and whole seasons played day by day through the real kernel.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const E = require("../core/plugins/ewc/engine");
const T = require("../core/plugins/tournaments/logic");
const C = require("../core/plugins/tournaments/circuit");
const M = require("../core/plugins/tournaments/mixed");
const S = require("../core/plugins/tournaments/season");
const R = require("../core/plugins/titles/rewards");
const { addDays, daysBetween } = E.dates;

const rng = (seed) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
};
const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** play a one-stage event to its end; winner(slot) -> team id */
function play(stage, field, winner) {
  const st = Object.assign({ key: "x", prefix: "X", from: 0, to: 2, bo: { all: 5 } }, stage);
  const ev = { id: "T", startDate: "2026-01-01", endDate: "2026-01-03", stage: "live", field, stages: [st], stageIndex: 0, slots: [], placings: [] };
  const state = { currentDate: "2026-01-01", fixtures: [] };
  let res = null;
  for (let d = 0; d < 40; d++) {
    res = E.runStages(state, ev, { internal: () => true, simulate: (_e, s) => { const w = winner(s); return { winner: w, score: w === s.teamA ? [3, 1] : [1, 3], goals: [5, 4] }; } });
    if (res.finished) break;
    state.currentDate = addDays(state.currentDate, 1);
  }
  ev.stage = "done"; // as logic.js finish() does
  assert.ok(res.finished, `${st.type} of ${field.length} ends`);
  return ev;
}

// ------------------------------------------------------------------ formats

test("gauntlet: the lowest seeds open, the winner climbs, seed 1 waits in the final", () => {
  const top = play({ type: "ladder" }, ids(8), (s) => Math.min(s.teamA, s.teamB));
  assert.equal(top.slots.length, 7);
  assert.deepEqual([top.slots[0].teamA, top.slots[0].teamB], [7, 8]);
  const fin = top.slots.find((s) => s.stage === "final");
  assert.deepEqual([fin.teamA, fin.teamB], [1, 2], "seed 1 plays one series");
  assert.deepEqual(top.placings.map((p) => [p.teamId, p.place]), ids(8).map((i) => [i, i]));
  // seed 8 wins all seven series
  const run = play({ type: "ladder" }, ids(8), (s) => (s.teamA === 8 || s.teamB === 8 ? 8 : Math.min(s.teamA, s.teamB)));
  assert.equal(run.placings[0].teamId, 8);
  assert.equal(run.slots.filter((s) => s.teamA === 8 || s.teamB === 8).length, 7);
  assert.equal(run.placings[1].teamId, 1);
});

test("lives: a loss costs a life, a new draw every round, the last one standing wins", () => {
  for (const [n, lives] of [[16, 2], [8, 3], [7, 2], [5, 2], [11, 3], [4, 2]]) {
    const r = rng(n * 31 + lives);
    const ev = play({ type: "lives", lives }, ids(n), (s) => (r() < 0.6 ? Math.min(s.teamA, s.teamB) : Math.max(s.teamA, s.teamB)));
    const lost = new Map();
    for (const s of ev.slots) if (!s.bye) lost.set(s.winner === s.teamA ? s.teamB : s.teamA, (lost.get(s.winner === s.teamA ? s.teamB : s.teamA) || 0) + 1);
    const champ = ev.placings[0].teamId;
    for (const t of ids(n)) assert.ok(t === champ ? (lost.get(t) || 0) < lives : lost.get(t) === lives, `${n}/${lives}: club ${t} lost ${lost.get(t)}`);
    assert.equal(ev.placings.length, n);
    assert.equal(ev.placings.filter((p) => p.place === 1).length, 1);
    assert.ok(ev.slots[ev.slots.length - 1].stage === "final", "the last two play a final");
    assert.deepEqual(E.standing(ev, champ), { status: "done", place: 1 });
  }
});

test("clash: everybody plays everybody of the other camp, the camp with more points wins together", () => {
  const ev = play({ type: "clash" }, ids(8), (s) => Math.min(s.teamA, s.teamB));
  assert.equal(ev.slots.filter((s) => !s.decider).length, 16);
  for (const s of ev.slots) assert.ok((s.teamA <= 4) !== (s.teamB <= 4), "never two clubs of a camp");
  assert.ok(ev.slots.find((s) => s.decider).skipped, "no decider needed");
  assert.deepEqual(ev.placings.map((p) => p.place), [1, 1, 1, 1, 5, 5, 5, 5]);
  assert.deepEqual(E.clashTable(ev.slots, ids(8)).points, [16, 0]);
  // level after sixteen series: the best of both camps play one more
  let i = 0;
  const even = play({ type: "clash" }, ids(8), (s) => (s.decider ? Math.max(s.teamA, s.teamB) : i++ % 2 ? Math.min(s.teamA, s.teamB) : Math.max(s.teamA, s.teamB)));
  const dec = even.slots.find((s) => s.decider);
  assert.ok(!dec.skipped && dec.winner > 4);
  assert.deepEqual(E.clashTable(even.slots, ids(8)).points, [8, 9]);
  assert.ok(even.placings.filter((p) => p.place === 1).every((p) => p.teamId > 4));
});

test("show formats: config, prize bands, previews and what does not fit falls back", () => {
  for (const [type, size, days] of [["ladder", 8], ["lives", 16], ["clash", 8]]) {
    void days;
    const { cfg, warnings } = T.normalize({ size, format: { type }, prize: 100000 });
    assert.equal(cfg.format.type, type);
    assert.deepEqual(warnings, []);
    const sch = T.schedule(cfg, size);
    assert.equal(sch.stages.length, 1);
    const bands = T.formatBands(cfg, size);
    assert.equal(bands[bands.length - 1][1], size);
    assert.equal(T.prizeTable(cfg.prize, T.bandsOf(cfg, size), size)[0].from, 1);
    assert.equal(T.stagePreview(Object.assign({}, sch.stages[0])).kind, type);
  }
  assert.equal(T.normalize({ size: 16, format: { type: "ladder" } }).cfg.format.type, "se");
  assert.equal(T.normalize({ size: 32, format: { type: "lives" } }).cfg.format.type, "se");
  assert.deepEqual(T.normalize({ size: 32, format: { type: "clash" } }).warnings, ["showSize"]);
  // groups with a gauntlet as playoffs
  const st = T.stagesFor(T.normalize({ size: 8, format: { type: "groups", groups: 2, advance: 2, playoff: "ladder" } }).cfg, 8);
  assert.deepEqual(st.map((s) => s.type), ["rr", "ladder"]);
});

// ------------------------------------------------------------------ a career with seven regions, ages, nations

const REGIONS = { eu: 26, na: 22, mena: 12, sam: 12, oce: 10, apac: 9, ssa: 8 };
const NATIONS = { eu: ["France", "England", "Spain", "Germany"], na: ["USA", "Canada"], mena: ["Saudi Arabia", "Morocco"], sam: ["Brazil", "Argentina"], oce: ["Australia"], apac: ["Japan"], ssa: ["South Africa"] };
const GAME = [
  ["open", "Open 1", "2025-11-15", "2025-11-17"],
  ["open", "Open 2", "2026-01-17", "2026-01-19"],
  ["open", "Open 3", "2026-01-31", "2026-02-02"],
  ["major", "Boston Major", "2026-02-20", "2026-02-24"],
  ["open", "Open 4", "2026-03-28", "2026-03-30"],
  ["open", "Open 5", "2026-04-11", "2026-04-13"],
  ["open", "Open 6", "2026-04-25", "2026-04-27"],
  ["major", "Paris Major", "2026-05-21", "2026-05-25"],
  ["lcq", "Last Chance Qualifier", "2026-08-08", "2026-08-10"],
  ["worlds", "World Championship", "2026-09-16", "2026-09-21"],
];
const eventsOf = (year) => GAME.map(([kind, name, a, b], i) => ({ id: year * 100 + i, kind, name, startDate: `${Number(a.slice(0, 4)) + year - 2026}${a.slice(4)}`, endDate: `${Number(b.slice(0, 4)) + year - 2026}${b.slice(4)}`, stage: "pending" }));

function career(opts = {}) {
  const teams = [];
  const players = [];
  const ranking = {};
  let pid = 1;
  let tid = 1;
  for (const [r, n] of Object.entries(REGIONS)) {
    for (let i = 0; i < n; i++) {
      const t = { id: tid++, name: `${r.toUpperCase()} ${i + 1}`, abbrev: `${r}${i}`, region: r, playerIds: [], budget: 1000000, followers: 100000 - i * 2000 };
      for (let k = 0; k < 3; k++) {
        players.push({ id: pid, name: `P${pid}`, teamId: t.id, rating: 88 - i - k - (r === "eu" ? 0 : r === "na" ? 1 : 4), form: 0, age: 15 + ((pid * 7) % 13), nation: NATIONS[r][pid % NATIONS[r].length], followers: 90000 - i * 2500 });
        t.playerIds.push(pid++);
      }
      ranking[t.id] = 1000 - i * 20 - (r === "eu" ? 0 : r === "na" ? 5 : 60);
      teams.push(t);
    }
  }
  const year = opts.year || 2026;
  const user = opts.user || 2;
  return { mode: opts.mode || "manager", season: 1, currentDate: opts.date || `${year - 1}-10-01`, userTeamId: user, userPlayerId: opts.mode === "player" ? (user - 1) * 3 + 1 + (opts.slot || 0) : null, regions: Object.keys(REGIONS).map((id) => ({ id, name: C.REGION_NAME[id] })), teams, players, ranking, events: eventsOf(year), fixtures: [], nextId: 1, wallet: { balance: 0 }, inbox: [], news: [] };
}
const ctxOf = (state, extra) => Object.assign({ cands: T.candidates(state, 3), region: state.teams.find((t) => t.id === state.userTeamId).region, regionName: (r) => C.REGION_NAME[r], rand: rng(99), scale: 1 }, extra || {});
const playerIn = (state, id) => state.players.find((p) => p.id === id);
const planned = (state, id, year = 2026) => C.plan({ year, mode: "advanced", region: "eu", to: `${year}-10-14`, busy: state.events, today: `${year - 1}-10-01`, seed: 3 }).events.find((e) => e.series === id);

/** the rules every field with other rosters keeps */
function checkTeams(state, m, size) {
  const all = m.teams.flatMap((x) => x.players);
  assert.equal(new Set(all).size, all.length, "nobody plays for two teams");
  for (const x of m.teams) assert.equal(x.players.length, size, `${x.name} is complete`);
  assert.equal(new Set(m.teams.map((x) => x.carrier)).size, m.teams.length, "every team has a club of its own to carry it");
  for (const x of m.teams) assert.equal(x.carrier === state.userTeamId, !!m.me && m.teams[m.me.team] === x, "the user's club carries the user's team and no other");
}

// ------------------------------------------------------------------ drafted rosters

test("captains draft: the best lead, the weakest captain picks first, no club mates, the user drafts himself", () => {
  const state = career({ mode: "player", user: 2 });
  const ev = planned(state, "captains-draft");
  const data = T.newData();
  const t = C.instantiate(state, data, ev, ctxOf(state));
  assert.ok(t && t.mixed && t.mixed.me && t.mixed.me.captain, "a star is a captain");
  const m = t.mixed;
  assert.equal(m.teams.length, 8);
  const row = t.invites.find((r) => r.teamId === 2);
  assert.equal(row.status, "pending");
  assert.ok(!m.draft.done && m.draft.at === 0, "the draft waits for his answer");
  // the weakest captain has the first pick, the order turns
  const lv = m.draft.order.slice(0, 8).map((i) => m.teams[i].level);
  assert.deepEqual(lv, lv.slice().sort((a, b) => a - b));
  assert.deepEqual(m.draft.order.slice(8), m.draft.order.slice(0, 8).reverse());
  const env = { rand: () => rng(5), fx: null };
  const yes = T.answerInvite(state, data, t.id, true, env);
  assert.equal(yes.status, "accepted");
  assert.ok(M.onClock(m), "his turn");
  assert.equal(T.draftPick(state, data, t.id, m.me.id, env).error, "player", "not a player of the list");
  for (let round = 0; round < 2; round++) {
    const v = M.view(state, t);
    assert.ok(v.draft.turn);
    const can = v.draft.pool.filter((p) => p.can);
    assert.ok(can.length && can.every((p) => p.club !== 2), "never a club mate");
    const r = T.draftPick(state, data, t.id, can[0].id, env);
    assert.ok(r.ok);
    assert.ok(m.teams[m.me.team].players.includes(can[0].id));
  }
  assert.ok(m.draft.done);
  checkTeams(state, m, 3);
  for (const x of m.teams) assert.equal(new Set(x.players.map((id) => playerIn(state, id).teamId)).size, 3, "three clubs in every team");
  assert.deepEqual(t.invites.map((r) => r.teamId).sort(), m.teams.map((x) => x.carrier).sort());
  assert.equal(M.teamOf(t, 2).name, `Team P${state.userPlayerId}`);
});

test("captains draft: a no gives the captaincy to the next one, the draft goes on without the user", () => {
  const state = career({ mode: "player", user: 2 });
  const data = T.newData();
  const t = C.instantiate(state, data, planned(state, "captains-draft"), ctxOf(state));
  T.answerInvite(state, data, t.id, false, { rand: () => rng(4), fx: null });
  assert.equal(t.mixed.me, null);
  assert.ok(t.mixed.draft.done);
  checkTeams(state, t.mixed, 3);
  assert.ok(!t.mixed.teams.some((x) => x.players.includes(state.userPlayerId)));
  assert.ok(!t.invites.some((r) => r.teamId === 2));
  assert.equal(t.invites.length, 8);
});

test("drafted, not captain: the user is picked, plays under his club, and can still say no", () => {
  const state = career({ mode: "player", user: 12, slot: 1 });
  // a crowd favourite: not among the best 24, the fans' wild card
  playerIn(state, state.userPlayerId).followers = 5e6;
  const data = T.newData();
  const t = C.instantiate(state, data, planned(state, "captains-draft"), ctxOf(state));
  assert.ok(t.mixed.me && !t.mixed.me.captain && t.mixed.draft.done);
  checkTeams(state, t.mixed, 3);
  assert.ok(M.teamOf(t, 12).players.includes(state.userPlayerId));
  T.answerInvite(state, data, t.id, false, { rand: () => rng(4), fx: null });
  checkTeams(state, t.mixed, 3);
  assert.ok(!t.mixed.teams.some((x) => x.players.includes(state.userPlayerId)));
  // a player nobody knows is not asked at all
  const small = career({ mode: "player", user: 25 });
  playerIn(small, small.userPlayerId).followers = 10;
  const t2 = C.instantiate(small, T.newData(), planned(small, "captains-draft"), ctxOf(small));
  assert.equal(t2.mixed.me, null);
  checkTeams(small, t2.mixed, 3);
});

test("mixed duos: in his region the user always has a place and picks his partner from another club", () => {
  const state = career({ mode: "player", user: 24 });
  const data = T.newData();
  const t = C.instantiate(state, data, planned(state, "mixed-duos"), ctxOf(state));
  const m = t.mixed;
  assert.equal(m.teams.length, 16);
  assert.ok(m.me.captain);
  T.answerInvite(state, data, t.id, true, { rand: () => rng(8), fx: null });
  while (M.onClock(m)) T.draftPick(state, data, t.id, M.choices(state, m)[0], { rand: () => rng(9) });
  assert.ok(m.draft.done);
  checkTeams(state, m, 2);
  assert.match(M.teamOf(t, 24).name, / & /);
  assert.ok(m.teams.every((x) => x.players.every((id) => state.teams.find((c) => c.id === playerIn(state, id).teamId).region === "eu")), "friends of the region");
});

test("next gen, legends, generations: age limits and one rookie and one veteran per captain", () => {
  const state = career({ mode: "manager", user: 5 });
  const young = C.instantiate(state, T.newData(), planned(state, "next-gen"), ctxOf(state));
  assert.ok(young.mixed.limit >= 18);
  for (const x of young.mixed.teams) for (const id of x.players) assert.ok(playerIn(state, id).age <= young.mixed.limit);
  const gen = C.instantiate(state, T.newData(), planned(state, "generations"), ctxOf(state));
  const [y, o] = gen.mixed.limit;
  assert.ok(y < o);
  if (gen.mixed.draft.done) for (const x of gen.mixed.teams) {
    assert.ok(playerIn(state, x.players[1]).age <= y, "the first pick is a rookie");
    assert.ok(playerIn(state, x.players[2]).age >= o, "the second a veteran");
  }
  const old = career({ year: 2028 });
  const leg = C.plan({ year: 2028, mode: "realistic", region: "eu", to: "2028-10-14", busy: old.events, today: "2027-10-01", seed: 3 }).events.find((e) => e.series === "legends-cup");
  assert.ok(leg, "debuts in 2028");
  const lt = C.instantiate(old, T.newData(), leg, ctxOf(old));
  for (const x of lt.mixed.teams) for (const id of x.players) assert.ok(playerIn(old, id).age >= lt.mixed.limit);
});

test("all-stars and nations: the best of every region (one per club) and a World team; a nation's best three", () => {
  const state = career({ mode: "player", user: 1 });
  const t = C.instantiate(state, T.newData(), planned(state, "all-star"), ctxOf(state));
  const m = t.mixed;
  assert.deepEqual(m.teams.map((x) => x.name).sort(), [...Object.values(C.REGION_NAME), "World"].sort());
  for (const x of m.teams) assert.equal(new Set(x.players.map((id) => playerIn(state, id).teamId)).size, 3);
  assert.ok(m.me && m.teams[m.me.team].name === "Europe", "the star of EU 1 is called up");
  checkTeams(state, m, 3);
  // he stays at home: the next European plays, not anybody
  T.answerInvite(state, { list: [t] }, t.id, false, { rand: () => rng(3), fx: null });
  checkTeams(state, m, 3);
  const eu = m.teams.find((x) => x.name === "Europe");
  assert.ok(eu.players.every((id) => state.teams.find((c) => c.id === playerIn(state, id).teamId).region === "eu"));
  const n = C.instantiate(state, T.newData(), planned(state, "nations-showdown"), ctxOf(state));
  assert.equal(n.mixed.teams.length, 8);
  for (const x of n.mixed.teams) assert.ok(x.players.every((id) => playerIn(state, id).nation === x.name));
  checkTeams(state, n.mixed, 3);
});

test("the clash of two regions: four clubs a side, a no is replaced from the same region", () => {
  const state = career({ user: 2 });
  const ev = planned(state, "rivalry");
  assert.equal(ev.short, "Atlantic Cup");
  const data = T.newData();
  const t = C.instantiate(state, data, ev, ctxOf(state));
  const regionOf = (id) => state.teams.find((x) => x.id === id).region;
  assert.deepEqual(t.invites.map((r) => regionOf(r.teamId)), ["eu", "eu", "eu", "eu", "na", "na", "na", "na"]);
  T.answerInvite(state, data, t.id, false, { rand: () => rng(3), fx: null });
  assert.equal(regionOf(t.invites[t.invites.length - 1].teamId), "eu");
  // the other regions have a rival too
  for (const r of Object.keys(REGIONS)) {
    const p = C.plan({ year: 2026, mode: "realistic", region: r, to: "2026-10-14", busy: state.events, today: "2025-10-01", seed: 3 });
    const x = p.events.find((e) => e.series === "rivalry");
    assert.ok(x.camps.some((c) => c.key === r), r);
  }
});

// ------------------------------------------------------------------ the plan

test("a full year: nothing dropped, nothing on top of each other, no hole of more than about three weeks", () => {
  for (let year = 2026; year <= 2034; year++) {
    for (const mode of C.MODES) {
      for (const region of Object.keys(REGIONS)) {
        const busy = eventsOf(year).concat([
          { startDate: `${year}-06-13`, endDate: `${year}-06-15` },
          { startDate: `${year}-07-11`, endDate: `${year}-07-13` },
          { startDate: `${year}-08-12`, endDate: `${year}-08-16` },
          { startDate: `${year}-10-07`, endDate: `${year}-10-14` },
        ]);
        const p = C.plan({ year, mode, region, to: `${year}-10-14`, busy, today: `${year - 1}-10-01`, seed: year * 7 });
        const at = `${year} ${mode} ${region}`;
        for (const id of p.series.concat("midweek-finals")) assert.ok(p.events.some((e) => e.series === id), `${at}: ${id} has a place`);
        assert.equal(p.nights, C.NIGHTS[mode].length, `${at}: every night`);
        const spans = [];
        for (const e of p.events) for (const d of e.matchDays || [null]) spans.push([d || e.startDate, d || e.endDate, e.name]);
        for (const b of busy) spans.push([b.startDate, b.endDate, b.name || "game"]);
        spans.sort((a, b) => (a[0] < b[0] ? -1 : 1));
        let end = `${year - 1}-10-14`;
        for (const [a, b, name] of spans) {
          assert.ok(a > end || end === `${year - 1}-10-14`, `${at}: ${name} on ${a} starts before ${end} is over`);
          const gap = daysBetween(end, a) - 1;
          assert.ok(gap <= (mode === "advanced" ? 21 : 24), `${at}: ${gap} days without anything before ${name} (${a})`);
          if (b > end) end = b;
        }
        assert.ok(p.events.length >= (mode === "advanced" ? 29 : 20), `${at}: ${p.events.length} events`);
        // most of the year's own events are not a plain upper and lower bracket
        const other = p.events.filter((e) => !["se", "de"].includes(e.cfg.format.type)).length;
        assert.ok(other >= 7, `${at}: ${other} with another format`);
      }
    }
  }
});

test("two careers get two different calendars, one career always the same", () => {
  const plan = (seed) => C.plan({ year: 2026, mode: "realistic", region: "eu", to: "2026-10-14", busy: eventsOf(2026), today: "2025-10-01", seed }).events.map((e) => `${e.series}@${e.startDate}`);
  assert.deepEqual(plan(1), plan(1));
  assert.notDeepEqual(plan(1), plan(2));
});

test("titles: the drafted players get the title, not the club that carried them", () => {
  const list = R.eventPlacingTitles("tournaments", "T1", "All-Star Weekend 2026", 1.15, [4, 5]);
  assert.equal(list[0].team, 4);
  assert.match(list[0].title.text, /All-Star Weekend 2026/i);
});

// ------------------------------------------------------------------ whole seasons through the kernel

function boot(state) {
  const { Kernel } = require("../core/kernel/kernel");
  const { Logger } = require("../core/kernel/logger");
  const { GameAdapter } = require("../core/game/adapter");
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-special-"));
  const builtin = path.join(base, "builtin");
  fs.cpSync(path.join(__dirname, "..", "core", "plugins", "tournaments"), path.join(builtin, "tournaments"), { recursive: true });
  fs.mkdirSync(path.join(builtin, "ewc"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "..", "core", "plugins", "ewc", "engine.js"), path.join(builtin, "ewc", "engine.js"));
  const main = { state, I18N: { getLanguage: () => "en" }, saveState: () => 1 };
  main.snapshot = () => ({ career: main.state });
  const leagueCtx = vm.createContext({});
  vm.runInContext(
    `var SHORT_HANDED = { 3: 0, 2: 15, 1: 32, 0: 45 };
    function teamSizeOf(f) { return 3; }
    function lineupFor(state, team, f) { return team.playerIds.slice(0, 3); }
    function sideLineup(state, f) { return lineupFor(state, state.teams.find((t) => t.id === state.userTeamId), f); }
    function teamStrength(state, ids, f) { return 80 - (SHORT_HANDED[Math.min(3, ids.length)] || 0); }
    function progressEvents(state) { return null; }
    function fmtMoney(v) { return "$" + v; }
    function realMoney() { return true; }
    function pushInbox(s, m) { s.inbox.push(m); }
    function pushNews(s, r, n) { (s.news = s.news || []).push(n); }`,
    leagueCtx
  );
  const scope = (sandbox) => (code, value) => ((sandbox.__v = value), vm.runInContext(code, sandbox));
  const runLeague = scope(leagueCtx);
  const engine = { advance: (s) => ((s.currentDate = addDays(s.currentDate, 1)), runLeague("progressEvents(__v)", s), {}) };
  const errors = [];
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  const runMain = scope(vm.createContext(main));
  new GameAdapter({ kernel, scopes: { main: runMain, league: runLeague }, engine, logger: logger.child("game") }).attach();
  kernel.start();
  return { kernel, runMain, runLeague, engine, logger, errors, base };
}

/** one season, day by day: every invitation accepted, every draft drafted, every match played */
async function season(state, g, yes) {
  const r = rng(77);
  const view = () => g.runMain("snapshot()").rlcCore.plugins.tournaments;
  const seen = { pages: 0, drafts: 0, champions: new Map(), mixedMatches: 0 };
  const last = state.events[state.events.length - 1].endDate;
  while (state.currentDate < addDays(last, 14)) {
    g.engine.advance(state);
    // the game plays what is due, wave after wave, as its own day does
    for (let k = 0; k < 9; k++) {
      const due = state.fixtures.filter((f) => !f.played && f.date <= state.currentDate);
      if (!due.length) break;
      for (const f of due) {
        assert.ok(f.homeId > 0 && f.awayId > 0 && f.homeId !== f.awayId);
        if (f.rlcEvent.mixed) {
          seen.mixedMatches++;
          for (const id of [f.homeId, f.awayId]) {
            const line = g.runLeague("lineupFor(__v.s, __v.t, __v.f)", { s: state, t: state.teams.find((t) => t.id === id), f });
            assert.equal(line.length, f.rlcEvent.teamSize, `${f.rlcEvent.name}: a full line-up`);
            assert.deepEqual([...line], [...f.rlcEvent.lineups[id]]);
            if (id === state.userTeamId) {
              assert.deepEqual([...g.runLeague("sideLineup(__v.s, __v.f)", { s: state, f })], [...line]);
              if (state.mode === "player") assert.ok(line.includes(state.userPlayerId), "the user plays in his own match");
            }
          }
        }
        const need = Math.floor(f.bestOf / 2) + 1;
        const home = r() < 0.5;
        Object.assign(f, { played: true, homeWins: home ? need : 1, awayWins: home ? 1 : need, homeGoals: 5, awayGoals: 4 });
      }
      g.runLeague("progressEvents(__v)", state);
    }
    const v = view();
    for (const c of v.list) {
      if (c.userInvite === "pending") {
        const res = await g.kernel.invoke("tournaments", "invite", { id: c.id, yes });
        assert.ok(res.ok, c.name);
      }
    }
    for (const c of view().list.filter((x) => x.turn)) {
      let d = await g.kernel.invoke("tournaments", "detail", { id: c.id });
      while (d.mixed.draft.turn) {
        const p = d.mixed.draft.pool.find((x) => x.can);
        const res = await g.kernel.invoke("tournaments", "draftPick", { id: c.id, player: p.id });
        assert.ok(res.ok, res.error);
        d = res.detail;
        seen.drafts++;
      }
    }
    if (Number(state.currentDate.slice(8)) % 9 === 0) {
      const page = await g.kernel.invoke("tournaments", "season");
      assert.equal(page.acts.length, 5);
      assert.ok(page.focus);
      const all = page.acts.flatMap((a) => a.events);
      assert.equal(new Set(all.map((e) => e.id)).size, all.length, "every event once");
      for (const e of all) assert.ok(!/undefined|\?/.test(`${e.name}${e.champion || ""}`), JSON.stringify(e));
      seen.pages++;
    }
  }
  const page = await g.kernel.invoke("tournaments", "season");
  for (const e of page.acts.flatMap((a) => a.events)) if (e.source === "circuit") seen.champions.set(e.kind, e.champion);
  return { seen, page };
}

for (const mode of ["player", "manager"]) {
  test(`two seasons as a ${mode}: every event is played to its winner, the drafted players play, the page adds up`, async () => {
    const state = career({ mode, user: 2 });
    const g = boot(state);
    g.kernel.settings.set("tournaments", "circuit", mode === "player" ? "advanced" : "realistic", state);
    let { seen, page } = await season(state, g, true);
    const store = Object.values(state.rlcCore.plugins || state.rlcCore).find((x) => x && JSON.stringify(x).includes('"circuit"'));
    assert.ok(store, "the plugin's data is in the save");
    assert.ok(seen.mixedMatches > 40, `${seen.mixedMatches} matches with drafted rosters`);
    assert.ok(seen.drafts >= 1, "the user drafted");
    for (const id of ["captains-draft", "all-star", "rivalry", "mixed-duos", "nations-showdown", "next-gen", "midweek-finals"]) assert.ok(seen.champions.get(id), `${id} has a winner`);
    assert.ok(["Europe", "North America"].includes(seen.champions.get("rivalry")), "a region wins the clash");
    assert.ok(page.totals.events >= (mode === "player" ? 38 : 28));
    assert.equal(page.totals.done, page.totals.events, "the season is over");
    assert.ok(page.totals.played >= 8, `${page.totals.played} events played`);
    assert.ok(page.midweek.rows.length === 8 && page.midweek.nights === C.NIGHTS[mode === "player" ? "advanced" : "realistic"].length);
    if (mode === "player") assert.ok(state.wallet.balance > 0, "his share of the drafted teams' prize money is his");
    const mails = state.inbox.map((m) => `${m.title} ${m.body}`);
    assert.ok(mails.every((m) => !/\{\w+\}|undefined|NaN/.test(m)), mails.find((m) => /\{\w+\}|undefined|NaN/.test(m)));
    assert.ok(state.news.every((n) => !/\{\w+\}|undefined/.test(JSON.stringify(n))));
    assert.ok(state.inbox.some((m) => /captain/i.test(m.title)));
    // the next season: the Club Championship, and nothing of last season on the page
    state.season = 2;
    state.events = eventsOf(2027);
    state.fixtures = [];
    ({ seen, page } = await season(state, g, mode === "player" ? false : true));
    assert.equal(page.year, 2027);
    assert.ok(seen.champions.get("kickoff") && seen.champions.get("club-finale") && seen.champions.get("generations"));
    assert.ok(JSON.stringify(state.rlcCore).length < 900000, `the save stays small (${JSON.stringify(state.rlcCore).length})`);
    g.kernel.stop();
  });
}

test("archive: a season of thirty events does not push the user's titles out, drafted teams keep their names", () => {
  const data = T.newData();
  const mk = (i, place) => ({ id: `T${i}`, name: `Cup ${i}`, status: "done", ai: true, season: 1, host: {}, cfg: { size: 8, teamSize: 3, prize: 1 }, startDate: "2026-01-01", endDate: "2026-01-02", budget: {}, invites: [], sponsors: [], result: { champion: 2, own: place ? { teamId: 2, place } : null, placings: [] } });
  const state = career({ user: 2 });
  data.archive.push(T.summaryOf(mk(1, 1)));
  for (let i = 2; i < 150; i++) data.archive.push(T.summaryOf(mk(i, null)));
  T.trimArchive(data);
  assert.ok(data.archive.some((x) => x.id === "T1"), "the title stays");
  assert.equal(data.archive.filter((x) => !x.result.own).length, 60);
  assert.equal(data.archive[data.archive.length - 1].id, "T149", "the newest stay");
  const t = C.instantiate(state, T.newData(), planned(state, "captains-draft"), ctxOf(state));
  const s = T.summaryOf(t);
  for (const x of t.mixed.teams) assert.equal(s.names[x.carrier], x.name);
});

test("a transfer before the event: the drafted team goes with the user, without a club somebody else plays", () => {
  const state = career({ mode: "player", user: 2 });
  const data = T.newData();
  const t = C.instantiate(state, data, planned(state, "mixed-duos"), ctxOf(state));
  const env = { rand: () => rng(6), fx: null };
  T.answerInvite(state, data, t.id, true, env);
  while (M.onClock(t.mixed)) T.draftPick(state, data, t.id, M.choices(state, t.mixed)[0], env);
  // to a club that carries another team
  const to = t.mixed.teams.find((x) => x.carrier !== 2).carrier;
  state.userTeamId = to;
  playerIn(state, state.userPlayerId).teamId = to;
  T.mixedReseat(state, t, env);
  checkTeams(state, t.mixed, 2);
  assert.ok(M.teamOf(t, to).players.includes(state.userPlayerId));
  assert.equal(t.invites.find((r) => r.teamId === to).status, "accepted");
  assert.equal(new Set(t.invites.map((r) => r.teamId)).size, 16);
  state.userTeamId = -5; // a free agent
  T.mixedReseat(state, t, env);
  assert.equal(t.mixed.me, null);
  assert.ok(!t.mixed.teams.some((x) => x.players.includes(state.userPlayerId)));
  checkTeams(state, t.mixed, 2);
});

test("the mode changes in a running season: the Midweek nights to come keep coming", async () => {
  const state = career({ user: 2 });
  const g = boot(state);
  const find = (o) => (o && typeof o === "object" ? (o.circuit && o.circuit.plan ? o : Object.values(o).map(find).find(Boolean)) : null);
  while (state.currentDate < "2026-03-01") g.engine.advance(state);
  const nights = () => Object.keys(find(state.rlcCore).circuit.made).filter((k) => /midweek-\d/.test(k)).length;
  const had = nights();
  assert.ok(had >= 2);
  g.kernel.settings.set("tournaments", "circuit", "advanced", state);
  g.engine.advance(state);
  const c = find(state.rlcCore).circuit;
  const next = c.plan.events.filter((e) => /^midweek-\d/.test(e.series));
  assert.ok(next.length >= 3);
  assert.ok(next.every((e) => !c.made[e.key] || e.startDate > state.currentDate));
  assert.equal(next[0].series, `midweek-${had + 1}`);
  g.kernel.stop();
});

test("a running career planned by an older version gets the new events from today on, with a mail", async () => {
  const state = career({ user: 2, date: "2026-02-25" });
  const g = boot(state);
  for (let i = 0; i < 2; i++) g.engine.advance(state);
  const data = g.kernel.plugins.get("tournaments") && state.rlcCore;
  const find = (o) => (o && typeof o === "object" ? (o.circuit && o.circuit.plan ? o : Object.values(o).map(find).find(Boolean)) : null);
  const d = find(data);
  d.circuit.version = 1;
  d.circuit.plan.events = d.circuit.plan.events.filter((e) => e.tier !== "special" && !e.series.startsWith("midweek"));
  state.inbox.length = 0;
  g.engine.advance(state);
  assert.equal(d.circuit.version, C.PLAN_VERSION);
  assert.ok(d.circuit.plan.events.some((e) => e.series === "all-star"));
  assert.ok(d.circuit.plan.events.every((e) => e.startDate > state.currentDate));
  assert.ok(state.inbox.some((m) => /new events/.test(m.title)));
  g.kernel.stop();
});

test("the season page: five acts by the RLCS, what waits for an answer comes first", () => {
  const state = career({ user: 2 });
  state.events[0].standings = [{ teamId: 7, placement: 1 }, { teamId: 2, placement: 3 }];
  const plan = C.plan({ year: 2026, mode: "realistic", region: "eu", to: "2026-10-14", busy: state.events, today: "2025-10-01", seed: 1 });
  const base = { state, today: "2025-12-01", year: 2026, plan, made: {}, list: [], archive: [], nameOf: (id) => `Club ${id}` };
  const p = S.build(base);
  assert.deepEqual(p.acts.map((a) => a.key), S.ACTS);
  assert.equal(p.act, 0);
  const actOf = (name) => p.acts.find((a) => a.events.some((e) => e.name.startsWith(name))).key;
  assert.equal(actOf("Open 1"), "opening");
  assert.equal(actOf("Boston Major"), "split1");
  assert.equal(actOf("Paris Major"), "split2");
  assert.equal(actOf("All-Star Weekend"), "summer");
  assert.equal(actOf("World Championship"), "worlds");
  const open1 = p.acts[0].events.find((e) => e.name === "Open 1");
  assert.deepEqual([open1.status, open1.champion, open1.mine.place], ["done", "Club 7", 3]);
  assert.equal(p.acts.flatMap((a) => a.events).find((e) => e.id === p.focus).name, "RLCS Kick-Off 2026");
  // an invitation waiting further ahead is the first thing to see
  const t = C.instantiate(Object.assign(state, { currentDate: "2025-12-01" }), T.newData(), plan.events.find((e) => e.series === "captains-draft"), ctxOf(state));
  const q = S.build(Object.assign({}, base, { list: [t], made: { [plan.events.find((e) => e.series === "captains-draft").key]: t.id } }));
  assert.equal(q.focus, `t${t.id}`);
  assert.equal(q.waiting, 1);
  // without a circuit (switched off) the game's own season is still there
  const off = S.build(Object.assign({}, base, { plan: null, year: null }));
  assert.equal(off.totals.events, state.events.length);
});
