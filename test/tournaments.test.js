"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const E = require("../core/plugins/ewc/engine");
const T = require("../core/plugins/tournaments/logic");
const { validateManifest } = require("../core/kernel/manifest");
/** RLC.ui.money / number as the core builds them, on this test's game functions */
const realFormat = (get) => { const f = require("../core/renderer/format").createFormat(get); return { money: f.money, number: f.number }; };

const { addDays, daysBetween } = E.dates;

// ------------------------------------------------------------------ helpers

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const REGIONS = ["eu", "na", "mena", "sam", "oce"];
const PER_REGION = { eu: 24, na: 20, mena: 10, sam: 10, oce: 6 };

/** a made-up career: 70 clubs with 3-4 players, RLCS events, nations */
function career(opts = {}) {
  const teams = [];
  const players = [];
  const ranking = {};
  let pid = 1;
  let tid = 1;
  const nations = ["France", "England", "Spain", "USA", "Brazil", "Saudi Arabia", "Australia", "Germany"];
  for (const r of REGIONS) {
    for (let i = 0; i < PER_REGION[r]; i++) {
      const t = { id: tid++, name: `${r.toUpperCase()} ${i + 1}`, abbrev: `${r[0]}${i}`, region: r, playerIds: [], budget: 2000000, followers: 200000 - i * 6000 };
      for (let k = 0; k < (i % 3 === 0 ? 4 : 3); k++) {
        players.push({ id: pid, name: `P${pid}`, teamId: t.id, rating: 85 - i - k, form: 0, followers: 50000 - i * 1000, nation: nations[pid % nations.length] });
        t.playerIds.push(pid++);
      }
      ranking[t.id] = 400 - i * 15 + (r === "eu" ? 10 : 0);
      teams.push(t);
    }
  }
  const start = "2026-01-01";
  const add = (d) => addDays(start, d);
  const events = [
    { id: 1, kind: "open", name: "Open 1", startDate: add(20), endDate: add(22), stage: "done" },
    { id: 2, kind: "open", name: "Open 2", startDate: add(60), endDate: add(62), stage: "pending" },
    { id: 3, kind: "major", name: "Major 1", startDate: add(97), endDate: add(101), stage: "pending" },
    { id: 4, kind: "worlds", name: "Worlds", startDate: add(305), endDate: add(310), stage: "pending" },
  ];
  const state = {
    mode: opts.mode || "manager",
    season: 1,
    currentDate: opts.date || add(25),
    userTeamId: opts.user || 1,
    userPlayerId: opts.mode === "player" ? 1 : null,
    regions: REGIONS.map((id) => ({ id, name: id.toUpperCase(), short: id.toUpperCase() })),
    teams,
    players,
    ranking,
    events,
    fixtures: opts.fixtures || [],
    nextId: 10000,
    wallet: { balance: opts.wallet != null ? opts.wallet : 0 },
    boardPressure: 0,
    intl: opts.nations === false ? undefined : { nations: nations.map((n, i) => ({ id: 90000 + i, national: true, nation: n, name: n, abbrev: n.slice(0, 3).toUpperCase(), region: "eu", playerIds: [], followers: 0 })), cups: [] },
  };
  return state;
}

/** a recording fx and the env logic.js needs */
function harness(state, opts = {}) {
  const log = { mails: [], news: [], posts: [], paid: [], memory: [], rel: [], fans: [], notes: [], prizes: [], fame: [], board: 0, load: [], won: 0 };
  const user = () => state.teams.find((t) => t.id === state.userTeamId);
  const funds = () => (state.mode === "player" ? state.wallet.balance : user().budget);
  const fx = {
    say: (t, vars) => T.fill(typeof t === "string" ? t : t.en, vars),
    money: (n) => `$${n}`,
    date: (d) => d,
    ordinal: (n) => `#${n}`,
    stage: (s) => s,
    format: (cfg) => cfg.format.type,
    canPay: (a) => funds() >= a,
    pay: (a, note) => {
      if (state.mode === "player") {
        if (a < 0 && state.wallet.balance + a < 0) return false;
        state.wallet.balance += a;
      } else user().budget += a;
      log.paid.push({ amount: a, note });
      return true;
    },
    mail: (title, body) => log.mails.push({ title, body }),
    news: (n) => log.news.push(n),
    post: (o) => log.posts.push(o),
    remember: (e) => log.memory.push(e),
    relate: (from, to, d, why) => log.rel.push({ from, to, d, why }),
    fans: (to, d) => log.fans.push({ to, d }),
    note: (n) => log.notes.push(n),
    prize: (teamId, amount, t, place, aiHost) => {
      log.prizes.push({ teamId, amount, place });
      const team = state.teams.find((x) => x.id === teamId);
      if (team) team.budget += amount;
      if (aiHost != null) state.teams.find((x) => x.id === aiHost).budget -= amount;
    },
    hostLoad: (k) => log.load.push(k),
    hostFame: (m, flop) => log.fame.push({ m, flop }),
    wonOwn: () => log.won++,
    board: (d) => (log.board += d),
  };
  const seeds = new Map();
  const env = {
    fx,
    scale: 1,
    sponsorMails: opts.sponsorMails !== false,
    rand: (key) => {
      let h = 7;
      for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      if (!seeds.has(key)) seeds.set(key, 0);
      const r = rng(h + (opts.seed || 0));
      r();
      r();
      return r;
    },
    info: (t) => {
      const cands = t.cfg.nations ? T.nationCandidates(state, 3) : T.candidates(state, t.cfg.teamSize);
      const map = new Map(cands.map((c) => [c.id, c]));
      return {
        cands: () => cands,
        cand: (id) => map.get(id) || null,
        name: (id) => (map.get(id) || {}).name || `#${id}`,
        card: (id) => ({ id, name: (map.get(id) || {}).name || `#${id}` }),
        rel: () => opts.rel || 0,
        hostFollowers: 100000,
        hostRegion: "eu",
        busy: (id) => (opts.busy ? opts.busy(id) : null),
        lineup: (id) => (t.cfg.nations ? map.get(id).lineup : T.lineupOf(state, state.teams.find((x) => x.id === id), t.cfg.teamSize)),
        budget: funds,
        manager: state.mode !== "player",
      };
    },
    internal: (t) => !!opts.internal || !!t.cfg.nations,
    simulate: (t, s) => {
      const r = rng(s.id.length * 977 + (s.teamA || 0) * 13 + (s.teamB || 0))();
      const need = Math.floor((s.bestOf || 5) / 2) + 1;
      const aWins = s.teamA < s.teamB ? r < 0.65 : r < 0.35;
      return { winner: aWins ? s.teamA : s.teamB, score: aWins ? [need, 1] : [1, need] };
    },
    mark: (t, s) => ({ rlcEvent: { owner: "tournaments", event: t.id, name: t.name, stage: s.stage, teamSize: t.cfg.teamSize } }),
  };
  return { log, env, fx };
}

/** play every open tournament fixture up to today (the lower id wins 2 of 3) */
function playFixtures(state) {
  for (const f of state.fixtures) {
    if (f.played || !f.rlcEvent || f.date > state.currentDate) continue;
    const need = Math.floor((f.bestOf || 5) / 2) + 1;
    const homeWins = (f.homeId * 7 + f.awayId * 3) % 3 !== 0 ? f.homeId < f.awayId : f.homeId > f.awayId;
    Object.assign(f, { played: true, homeWins: homeWins ? need : need - 1, awayWins: homeWins ? need - 1 : need, homeGoals: 9, awayGoals: 7 });
  }
}

/** run the career day by day: the daily pass, the event pass, matches played, the event pass again */
function runDays(state, data, env, days) {
  const finished = [];
  for (let i = 0; i < days; i++) {
    state.currentDate = addDays(state.currentDate, 1);
    T.daily(state, data, env);
    finished.push(...T.progress(state, data, env));
    playFixtures(state);
    finished.push(...T.progress(state, data, env));
  }
  return finished;
}

/** run an engine event to its end with internal slots */
function runEvent(stages, field, opts = {}) {
  const state = { currentDate: "2026-03-01", fixtures: [], nextId: 1 };
  const ev = { id: "X", startDate: "2026-03-01", endDate: addDays("2026-03-01", opts.days || 10), stage: "live", field, stages, stageIndex: 0, slots: [] };
  const rand = rng(opts.seed || 1);
  let guard = 0;
  while (ev.stage === "live" && guard++ < 30) {
    const r = E.runStages(state, ev, {
      internal: () => !opts.fixtures,
      simulate: (e, s) => {
        const aWins = opts.upset ? rand() < 0.5 : s.teamA < s.teamB ? rand() < 0.75 : rand() < 0.25;
        return { winner: aWins ? s.teamA : s.teamB, score: aWins ? [3, 1] : [1, 3] };
      },
    });
    if (opts.fixtures) {
      for (const f of state.fixtures) if (!f.played) Object.assign(f, { played: true, homeWins: f.homeId < f.awayId ? 3 : 1, awayWins: f.homeId < f.awayId ? 1 : 3 });
    }
    if (r.finished) ev.stage = "done";
    state.currentDate = addDays(state.currentDate, 1);
  }
  return { ev, state };
}

const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);
const places = (ev) => ev.placings.map((p) => p.place).sort((a, b) => a - b);

// ------------------------------------------------------------------ the engine's new formats

test("engine: double elimination with bracket reset places every club once", () => {
  for (const upset of [false, true]) {
    const { ev } = runEvent([{ key: "p", type: "de", prefix: "XP", reset: true, bo: { all: 3, final: 5 }, from: 0, to: 4 }], ids(8), { upset, seed: 3 });
    assert.equal(ev.stage, "done");
    assert.equal(ev.placings.length, 8);
    assert.deepEqual(places(ev), [1, 2, 3, 4, 5, 5, 7, 7]);
    const gf = ev.slots.find((s) => /-gf$/.test(s.id));
    const reset = ev.slots.find((s) => /-gf2$/.test(s.id));
    assert.ok(gf && reset);
    // the reset is only played when the lower bracket's club won the first final
    if (gf.winner === gf.teamA) assert.equal(reset.skipped, true);
    else assert.ok(!reset.skipped && reset.winner != null);
    assert.equal(ev.placings.find((p) => p.place === 1).teamId, reset.skipped ? gf.winner : reset.winner);
  }
});

test("engine: double elimination and single elimination with byes (odd fields)", () => {
  const de = runEvent([{ key: "p", type: "de", prefix: "XP", reset: false, bo: { all: 3 }, from: 0, to: 3 }], ids(6)).ev;
  assert.equal(de.stage, "done");
  assert.equal(de.placings.length, 6);
  assert.equal(new Set(de.placings.map((p) => p.teamId)).size, 6);
  assert.deepEqual(places(de).slice(0, 2), [1, 2]);
  const se = runEvent([{ key: "p", type: "se", prefix: "XP", third: true, bo: { all: 3 }, from: 0, to: 2 }], ids(6)).ev;
  assert.deepEqual(places(se), [1, 2, 3, 4, 5, 5]);
  // the two best seeds have a bye in the first round and play no first-round match
  const first = se.slots.filter((s) => s.round === 0 && !s.bye && s.teamA > 0 && s.teamB > 0);
  for (const s of first) assert.ok(![1, 2].includes(s.teamA) && ![1, 2].includes(s.teamB));
  const se3 = runEvent([{ key: "p", type: "se", prefix: "XP", bo: { all: 1 }, from: 0, to: 1 }], ids(3)).ev;
  assert.equal(se3.placings.length, 3);
});

test("engine: Swiss ends every club at 3 wins or 3 losses, no rematches, byes for odd fields", () => {
  for (const n of [16, 12, 9]) {
    const { ev } = runEvent([{ key: "s", type: "swiss", prefix: "XS", wins: 3, losses: 3, bo: { all: 3 }, from: 0, to: 3 }, { key: "p", type: "se", prefix: "XP", bo: { all: 3 }, from: 4, to: 5 }], ids(n), { seed: n });
    assert.equal(ev.stage, "done", `swiss ${n}`);
    const st = ev.stages[0];
    const rows = E.swissTable(ev.slots.filter((s) => s.stageKey === "s"), st.seeds, 3, 3);
    for (const r of rows) assert.ok(r.w === 3 || r.l === 3, `club ${r.teamId}: ${r.w}-${r.l}`);
    const pairs = new Set();
    for (const s of ev.slots.filter((x) => x.stageKey === "s" && !x.bye)) {
      const k = [s.teamA, s.teamB].sort((a, b) => a - b).join("-");
      // 9 clubs: in the last round the few left may all have met already (then a rematch is the only way)
      if (n !== 9) assert.ok(!pairs.has(k), `rematch ${k}`);
      pairs.add(k);
    }
    // a bye at most once per club
    const byes = ev.slots.filter((x) => x.stageKey === "s" && x.bye).map((x) => x.teamA);
    assert.equal(new Set(byes).size, byes.length);
    assert.equal(byes.length > 0, n % 2 === 1);
    assert.equal(ev.placings.length, n);
    assert.equal(ev.placings.filter((p) => p.place === 1).length, 1);
  }
});

test("engine: round robin plays every pair once; GSL groups of 4 send two through", () => {
  const rr = E.roundRobin("R", 5, { bestOf: 3 });
  const seen = new Set();
  for (const s of rr) {
    const k = [s.a.seed, s.b.seed].sort().join("-");
    assert.ok(!seen.has(k));
    seen.add(k);
  }
  assert.equal(rr.length, 10);
  const { ev } = runEvent([{ key: "g", type: "gsl", prefix: "XG", groups: 2, advance: 2, bo: { all: 3 }, from: 0, to: 2 }, { key: "p", type: "se", prefix: "XP", bo: { all: 3 }, from: 3, to: 4 }], ids(8));
  assert.equal(ev.stage, "done");
  assert.equal(ev.stages[0].groupsList.length, 2);
  assert.ok(ev.stages[0].groupsList.every((g) => g.kind === "gsl4"));
  assert.equal(ev.stages[0].out.length, 4);
  assert.equal(ev.slots.filter((s) => s.stageKey === "g").length, 10);
  const league = runEvent([{ key: "g", type: "rr", prefix: "XL", groups: 1, bo: { all: 1 }, from: 0, to: 3 }], ids(5)).ev;
  assert.deepEqual(places(league), [1, 2, 3, 4, 5]);
});

test("engine: an Open of 64 (knockout qualifier, Swiss, playoffs) places all 64", () => {
  const { ev } = runEvent(
    [
      { key: "q", type: "se", prefix: "XQ", advance: 16, bo: { all: 1 }, from: 0, to: 1 },
      { key: "s", type: "swiss", prefix: "XS", wins: 3, losses: 3, bo: { all: 3 }, from: 2, to: 4 },
      { key: "p", type: "se", prefix: "XP", bo: { all: 5 }, from: 5, to: 6 },
    ],
    ids(64)
  );
  assert.equal(ev.stage, "done");
  assert.equal(ev.stages[0].out.length, 16);
  assert.equal(ev.placings.length, 64);
  assert.equal(new Set(ev.placings.map((p) => p.teamId)).size, 64);
  assert.equal(Math.max(...ev.placings.map((p) => p.place)), 33);
});

test("engine: runStages makes the game's fixtures and reads their results", () => {
  const { ev, state } = runEvent([{ key: "p", type: "de", prefix: "XP", reset: true, bo: { all: 3 }, from: 0, to: 3 }], ids(4), { fixtures: true });
  assert.equal(ev.stage, "done");
  assert.ok(state.fixtures.length >= 6);
  for (const f of state.fixtures) assert.ok(f.slotId && f.homeId > 0 && f.awayId > 0);
  assert.equal(E.standing(ev, 1).status, "done");
});

// ------------------------------------------------------------------ configs and formats

test("config: presets are complete and normalise without errors", () => {
  for (const k of T.PRESET_KEYS) {
    const { cfg, errors } = T.normalize(T.baseConfig(k));
    assert.deepEqual(errors, [], k);
    assert.equal(cfg.preset, k);
    const st = T.stagesFor(cfg, cfg.size);
    assert.ok(st.length >= 1 && st.every((s) => s.autoDays >= 1), k);
  }
  assert.deepEqual(T.stagesFor(T.baseConfig("ewc"), 16).map((s) => s.type), ["gsl", "se"]);
  assert.deepEqual(T.stagesFor(T.baseConfig("worlds"), 16).map((s) => s.type), ["swiss", "se"]);
  assert.deepEqual(T.stagesFor(T.normalize(Object.assign(T.baseConfig("open"), { size: 64 })).cfg, 64).map((s) => s.type), ["se", "swiss", "se"]);
  assert.equal(T.presetConfig("ewc", 100).prize, 100000000);
});

test("config: what a field cannot do falls back, with a warning", () => {
  let r = T.normalize({ size: 6, format: { type: "swiss" } });
  assert.equal(r.cfg.format.type, "se");
  assert.ok(r.warnings.includes("swissSmall"));
  r = T.normalize({ size: 12, format: { type: "groups", groupKind: "gsl", groups: 2 } });
  assert.equal(r.cfg.format.groupKind, "rr");
  assert.ok(r.warnings.includes("gslSize"));
  r = T.normalize({ size: 16, format: { type: "open" } });
  assert.equal(r.cfg.format.type, "swiss");
  r = T.normalize({ size: 16, dist: "custom", custom: [50, 20, 10] });
  assert.ok(r.errors.includes("customSum"));
  r = T.normalize({ size: 3, teamSize: 7, bo: { final: 4 } });
  assert.equal(r.cfg.size, 4);
  assert.equal(r.cfg.teamSize, 3);
  assert.equal(r.cfg.bo.final, 3);
  r = T.normalize({ teamSize: 1, nations: true });
  assert.equal(r.cfg.teamSize, 3);
  assert.equal(r.cfg.includeOwn, false);
});

test("config: days per stage are computed, editable, quicker for 1v1", () => {
  const cfg = T.baseConfig("worlds");
  const s = T.schedule(cfg, 16);
  assert.equal(s.days, s.stages.reduce((a, x) => a + x.days, 0));
  assert.equal(s.stages[1].from, s.stages[0].days);
  const edited = T.schedule(Object.assign({}, cfg, { days: [4, 3] }), 16);
  assert.equal(edited.days, 7);
  const one = T.schedule(Object.assign({}, cfg, { teamSize: 1 }), 16);
  assert.ok(one.days <= s.days);
});

test("config: random tournaments are always valid", () => {
  for (let i = 0; i < 40; i++) {
    const cfg = T.randomConfig(rng(i), { scale: 1, money: 3000000, nationsCount: i % 2 ? 8 : 0, maxField: 64 });
    const r = T.normalize(cfg);
    assert.deepEqual(r.errors, []);
    assert.ok(cfg.prize >= T.minPrize(cfg, 1), `prize ${cfg.prize}`);
    if (!(i % 2)) assert.notEqual(cfg.preset, "worldcup");
  }
});

// ------------------------------------------------------------------ the clubs

test("field: candidates, invitations by ranking, regions, picks and random", () => {
  const state = career();
  const cands = T.candidates(state, 3);
  assert.equal(cands[0].rank, 1);
  assert.ok(cands.find((c) => c.own));
  let cfg = T.normalize({ size: 8, includeOwn: true }).cfg;
  let inv = T.inviteList(cfg, cands, 30, rng(1));
  assert.equal(inv.list[0], 30, "own club first");
  assert.equal(inv.list.length, 8);
  assert.ok(inv.reserve.length >= 8);
  cfg = T.normalize({ size: 8, includeOwn: false, invite: { mode: "regions", regions: ["na"] } }).cfg;
  inv = T.inviteList(cfg, cands, 1, rng(1));
  assert.ok(inv.list.every((id) => state.teams.find((t) => t.id === id).region === "na"));
  cfg = T.normalize({ size: 8, includeOwn: false, invite: { mode: "regions", regions: ["na", "eu"] } }).cfg;
  inv = T.inviteList(cfg, cands, 1, rng(1));
  const regs = inv.list.map((id) => state.teams.find((t) => t.id === id).region);
  assert.equal(regs.filter((r) => r === "na").length, 4);
  cfg = T.normalize({ size: 4, includeOwn: false, invite: { mode: "pick", picks: [50, 51] } }).cfg;
  inv = T.inviteList(cfg, cands, 1, rng(1));
  assert.deepEqual(inv.list.slice(0, 2), [50, 51]);
  cfg = T.normalize({ size: 8, includeOwn: false, invite: { mode: "random" } }).cfg;
  assert.notDeepEqual(T.inviteList(cfg, cands, 1, rng(1)).list, T.inviteList(cfg, cands, 1, rng(2)).list);
});

test("field: 1v1 line-ups take the best players, the user is always in his club's", () => {
  const state = career({ mode: "player" });
  const team = state.teams[0];
  const best = T.lineupOf(state, team, 1);
  assert.equal(best.length, 1);
  const p = state.players.find((x) => x.id === best[0]);
  assert.ok(team.playerIds.every((id) => state.players.find((x) => x.id === id).rating <= p.rating));
  state.players.find((x) => x.id === team.playerIds[2]).rating = 99;
  assert.deepEqual(T.lineupOf(state, team, 2, [team.playerIds[3]]).includes(team.playerIds[3]), true);
  const nations = T.nationCandidates(state, 3);
  assert.ok(nations.length >= 8);
  assert.ok(nations.every((n) => n.lineup.length === 3 && n.nation));
  assert.equal(T.nationCandidates(career({ nations: false }), 3), null);
});

// ------------------------------------------------------------------ calendar and clashes

test("dates: season calendar, clashes with own fixtures and events, season end", () => {
  const state = career();
  state.fixtures.push({ id: 1, homeId: 1, awayId: 2, date: "2026-03-02", played: false });
  const cal = T.seasonCalendar(state, [{ id: "pewc", name: "EWC", startDate: "2026-04-01", endDate: "2026-04-05", big: true }]);
  assert.ok(cal.find((e) => e.name === "Open 2"));
  assert.ok(cal.find((e) => e.name === "EWC"));
  const cfg = T.normalize({ size: 8, includeOwn: true }).cfg;
  let c = T.clashes(state, cfg, "2026-03-01", "2026-03-04", cal, []);
  assert.ok(c.events.find((e) => e.name === "Open 2"));
  assert.deepEqual(c.fixtures, ["2026-03-02"]);
  assert.equal(c.blocking, true);
  c = T.clashes(state, Object.assign({}, cfg, { includeOwn: false }), "2026-03-01", "2026-03-04", cal, []);
  assert.equal(c.blocking, false);
  c = T.clashes(state, cfg, "2026-02-10", "2026-02-12", cal, [{ name: "Mine", startDate: "2026-02-12", endDate: "2026-02-14" }]);
  assert.equal(c.blocking, true);
  assert.equal(T.seasonEnd(state, cal), addDays("2026-01-01", 317));
  // busy clubs: a fixture or their region's open
  assert.equal(T.busyOf(state, 1, "eu", "2026-03-01", "2026-03-03", cal, 1), "fixture");
  assert.equal(T.busyOf(state, 5, "eu", "2026-03-01", "2026-03-03", cal, 5), "event");
  assert.equal(T.busyOf(state, 30, "na", "2026-03-01", "2026-03-03", cal, 30), null);
  assert.equal(T.busyOf(state, 5, "eu", "2026-04-07", "2026-04-11", cal, 5), "big");
});

test("dates: the preview refuses early starts, the season's end, low prize pools and own fixtures", () => {
  const state = career();
  const ctx = { state, cands: T.candidates(state, 3), nations: T.nationCandidates(state, 3), today: state.currentDate, calendar: T.seasonCalendar(state, []), scale: 1, hostFollowers: 1e5, hostRegion: "eu", ownId: 1, ownTours: [] };
  let pv = T.preview({ size: 8, prize: 50000, startDate: addDays(state.currentDate, 3) }, ctx);
  assert.ok(pv.errors.includes("early"));
  pv = T.preview({ size: 8, prize: 50000, startDate: "2026-12-30" }, ctx);
  assert.ok(pv.errors.includes("late"));
  pv = T.preview({ size: 8, prize: 100, startDate: addDays(state.currentDate, 10) }, ctx);
  assert.ok(pv.errors.includes("prizeLow"));
  pv = T.preview({ size: 8, prize: 50000 }, ctx);
  assert.ok(pv.errors.includes("noStart"));
  state.fixtures.push({ id: 9, homeId: 1, awayId: 3, date: addDays(state.currentDate, 11), played: false });
  pv = T.preview({ size: 8, prize: 50000, startDate: addDays(state.currentDate, 10) }, ctx);
  assert.ok(pv.errors.includes("fixtures"));
  pv = T.preview({ size: 8, prize: 50000, includeOwn: false, startDate: addDays(state.currentDate, 10) }, ctx);
  assert.deepEqual(pv.errors, []);
  assert.equal(pv.field.length, 8);
  pv = T.preview({ preset: "worldcup", nations: true, size: 8, prize: 50000, startDate: addDays(state.currentDate, 10) }, Object.assign({}, ctx, { nations: [] }));
  assert.ok(pv.errors.includes("nations"));
});

// ------------------------------------------------------------------ money

test("money: costs add up, a LAN costs more, easy mode helps, the forecast is a range", () => {
  const online = T.normalize({ size: 16, prize: 100000, production: "pro", lan: false }).cfg;
  const lan = Object.assign({}, online, { lan: true, venue: "arena" });
  const ctx = { field: [], hostRegion: "eu", hostFollowers: 100000, scale: 1, days: 4 };
  const a = T.economics(online, ctx);
  const b = T.economics(lan, ctx);
  assert.equal(a.cost, a.costs.reduce((x, c) => x + c.amount, 0));
  assert.ok(b.cost > a.cost);
  assert.ok(b.costs.find((c) => c.key === "venue") && b.costs.find((c) => c.key === "travel"));
  assert.ok(!a.costs.find((c) => c.key === "venue"));
  assert.ok(b.income.find((l) => l.key === "tickets"));
  for (const e of [a, b]) {
    assert.ok(e.incomeLow <= e.incomeExp && e.incomeExp <= e.incomeHigh);
    assert.ok(e.deposit > 0 && e.deposit < e.cost);
    assert.equal(e.deposit + e.rest, e.cost);
  }
  const easy = T.economics(online, Object.assign({}, ctx, { easy: true }));
  assert.ok(easy.cost < a.cost && easy.incomeExp > a.incomeExp);
  // the licence grows with the prize pool, the career's money scale multiplies everything but the pool
  const big = T.economics(Object.assign({}, online, { prize: 1000000 }), ctx);
  assert.ok(big.costs.find((c) => c.key === "licence").amount > a.costs.find((c) => c.key === "licence").amount);
  const scaled = T.economics(Object.assign({}, online, { prize: 10000000 }), Object.assign({}, ctx, { scale: 100 }));
  assert.ok(Math.abs(scaled.cost / 100 - a.cost) / a.cost < 0.02);
  // minimum prize: by field, team size and LAN
  assert.ok(T.minPrize(T.normalize({ size: 16, lan: true }).cfg, 1) > T.minPrize(T.normalize({ size: 16 }).cfg, 1));
  assert.ok(T.minPrize(T.normalize({ size: 16, teamSize: 1 }).cfg, 1) < T.minPrize(T.normalize({ size: 16 }).cfg, 1));
  assert.ok(T.minPrize(T.normalize({ size: 4 }).cfg, 1) >= 2000);
  // entry fees are income
  const fee = T.economics(Object.assign({}, online, { entryFee: 100 }), ctx);
  assert.equal(fee.income.find((l) => l.key === "entry").exp, 1600);
});

test("money: prize distribution sums to the pool, shared places split, bands beyond the field fall away", () => {
  for (const dist of ["top", "balanced", "wide"]) {
    for (const n of [4, 6, 8, 16, 64]) {
      const shares = T.positionShares(T.bandsOf({ dist }), n);
      assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 1) < 1e-9, `${dist} ${n}`);
    }
  }
  const pl = [
    { teamId: 1, place: 1 },
    { teamId: 2, place: 2 },
    { teamId: 3, place: 3 },
    { teamId: 4, place: 3 },
    { teamId: 5, place: 5 },
    { teamId: 6, place: 5 },
    { teamId: 7, place: 5 },
    { teamId: 8, place: 5 },
  ];
  const pay = T.payouts(pl, 100000, T.bandsOf({ dist: "top" }), 8);
  assert.equal(pay.reduce((a, p) => a + p.prize, 0), 100000);
  assert.equal(pay.find((p) => p.teamId === 1).prize, 50000);
  assert.equal(pay.find((p) => p.teamId === 3).prize, pay.find((p) => p.teamId === 4).prize);
  assert.equal(pay.find((p) => p.teamId === 3).prize, 7500);
  assert.equal(pay.find((p) => p.teamId === 8).prize, 2500);
  // custom split
  const custom = T.payouts(pl.slice(0, 2), 1000, T.bandsOf({ dist: "custom", custom: [70, 30, 0, 0, 0, 0, 0] }), 2);
  assert.deepEqual(custom.map((p) => p.prize), [700, 300]);
  // a 4-team field with "wide": the money of places 5+ goes to the top 4
  const four = T.positionShares(T.bandsOf({ dist: "wide" }), 4);
  assert.ok(four[1] > 0.25 && four[5] === undefined);
  assert.equal(T.prizeTable(100000, T.bandsOf({ dist: "top" }), 8)[0].each, 50000);
});

test("invitations: money, prestige and relations help; clashes and the top ranks hurt", () => {
  const base = { pool: 32000, size: 16, lan: false, teamSize: 3, prestige: 1, rel: 0, hostFollowers: 50000, rank: 20, scale: 1 };
  const p = T.acceptChance(base);
  assert.ok(T.acceptChance(Object.assign({}, base, { pool: 128000 })) > p);
  assert.ok(T.acceptChance(Object.assign({}, base, { pool: 8000 })) < p);
  assert.ok(T.acceptChance(Object.assign({}, base, { prestige: 1.3 })) > p);
  assert.ok(T.acceptChance(Object.assign({}, base, { rel: 60 })) > p);
  assert.ok(T.acceptChance(Object.assign({}, base, { rank: 2 })) < p);
  assert.ok(T.acceptChance(Object.assign({}, base, { crossRegion: true })) < T.acceptChance(Object.assign({}, base, { crossRegion: true, lan: true })));
  assert.ok(T.acceptChance(Object.assign({}, base, { busy: "event" })) < 0.2);
  assert.equal(T.acceptChance(Object.assign({}, base, { busy: "fixture" })), 0.03);
  assert.equal(T.acceptChance(Object.assign({}, base, { own: true })), 1);
  assert.ok(T.acceptChance(Object.assign({}, base, { pool: 1e9, prestige: 2, rel: 100 })) <= 0.97);
  assert.ok(T.acceptChance(Object.assign({}, base, { pool: 1, rank: 1, crossRegion: true })) >= 0.03);
});

test("sponsors: offers add up to about the expected money, fewer with a short lead", () => {
  const offers = T.sponsorOffers(400000, 21, 1, rng(4));
  assert.equal(offers.length, 4);
  const sum = offers.reduce((a, s) => a + s.amount, 0);
  assert.ok(sum > 400000 * 0.8 && sum < 400000 * 1.2, `sum ${sum}`);
  assert.ok(offers.every((s) => s.arrive >= 1 && s.arrive <= 17));
  assert.equal(T.sponsorOffers(5000, 21, 1, rng(1)).length, 1);
  // a short lead: the forecast (and so the offers) is lower
  const cfg = T.normalize({ size: 16, prize: 100000, production: "pro" }).cfg;
  const base = { field: [], hostRegion: "eu", hostFollowers: 60000, scale: 1, days: 3 };
  const spons = (lead) => T.economics(cfg, Object.assign({}, base, { lead })).income.find((l) => l.key === "sponsors").exp;
  assert.ok(spons(7) < spons(14));
  assert.equal(spons(14), spons(30));
  assert.equal(T.leadFactor(7), 0.6);
});

// ------------------------------------------------------------------ balance: what hosting is worth

/** fields like a real save: top teams 130-180k followers, regional teams ~30k, small clubs ~8k */
const fieldOf = (n, avg) => Array.from({ length: n }, (_, i) => ({ region: i % 4 ? "eu" : "na", followers: Math.round(avg * (1.6 - (1.2 * i) / Math.max(1, n - 1))) }));
const ORG = { small: 10000, mid: 80000, top: 450000 };
function outcome(org, preset, over, field, opts = {}) {
  const cfg = T.normalize(Object.assign(T.baseConfig(preset), over)).cfg;
  const e = T.economics(cfg, { field, hostRegion: "eu", hostFollowers: ORG[org], scale: opts.scale || 1, easy: !!opts.easy, days: T.schedule(cfg, cfg.size).days });
  return { pct: e.netExp / e.cost, eco: e, cfg };
}

test("balance: an event that fits the host's reach is about break-even", () => {
  const cases = [
    ["small", "custom", { size: 8, prize: 5000, production: "basic" }, fieldOf(8, 8000)],
    ["small", "custom", { size: 16, prize: 25000, production: "pro" }, fieldOf(16, 30000)],
    ["mid", "custom", { size: 16, prize: 50000, production: "pro" }, fieldOf(16, 30000)],
    ["mid", "invitational", { prize: 100000 }, fieldOf(8, 40000)],
    ["mid", "invitational", {}, fieldOf(8, 180000)],
    ["mid", "major", {}, fieldOf(16, 134000)],
    ["mid", "open", { size: 64 }, fieldOf(64, 12000)],
  ];
  for (const [org, preset, over, field] of cases) {
    const { pct } = outcome(org, preset, over, field);
    assert.ok(pct >= -0.1 && pct <= 0.15, `${org} ${preset} ${JSON.stringify(over)}: ${Math.round(pct * 100)}%`);
  }
});

test("balance: a big org makes a real profit with a prestige event (a title sponsor carries much of the pool)", () => {
  for (const [preset, over, field] of [
    ["ewc", {}, fieldOf(16, 134000)],
    ["worlds", {}, fieldOf(16, 134000)],
    ["major", {}, fieldOf(16, 134000)],
    ["invitational", {}, fieldOf(8, 180000)],
  ]) {
    const { pct, eco } = outcome("top", preset, over, field);
    assert.ok(pct >= 0.1 && pct <= 0.3, `top ${preset}: ${Math.round(pct * 100)}%`);
    if (preset === "ewc") assert.ok(eco.income.find((l) => l.key === "sponsors").vars.title >= 40);
  }
  // the same event in game money: the same share
  const real = outcome("top", "ewc", {}, fieldOf(16, 134000));
  const game = outcome("top", "ewc", { prize: 100000000 }, fieldOf(16, 134000), { scale: 100 });
  assert.ok(Math.abs(real.pct - game.pct) < 0.02);
});

test("balance: an oversized event for a small org clearly loses; easy mode is kinder", () => {
  const ewc = outcome("small", "ewc", {}, fieldOf(16, 134000));
  assert.ok(ewc.pct < -0.4, `small EWC ${Math.round(ewc.pct * 100)}%`);
  const midEwc = outcome("mid", "ewc", {}, fieldOf(16, 134000));
  assert.ok(midEwc.pct < -0.2, `mid EWC ${Math.round(midEwc.pct * 100)}%`);
  assert.ok(outcome("small", "invitational", {}, fieldOf(8, 180000)).pct < -0.3);
  // more reach, more money, for the same event
  const inv = (org) => outcome(org, "invitational", {}, fieldOf(8, 180000)).pct;
  assert.ok(inv("small") < inv("mid") && inv("mid") < inv("top"));
  // easy mode: more generous, a matched event clearly positive
  for (const org of ["small", "mid", "top"]) assert.ok(outcome(org, "invitational", {}, fieldOf(8, 180000), { easy: true }).pct > outcome(org, "invitational", {}, fieldOf(8, 180000)).pct + 0.1);
});

test("balance: a flop pays less (sponsors cut, empty seats)", () => {
  const t = { cfg: { size: 16 }, invites: Array.from({ length: 10 }, (_, i) => ({ teamId: i, status: "accepted" })), sponsors: [{ status: "accepted", amount: 100000 }, { status: "declined", amount: 50000 }] };
  assert.equal(T.sponsorsDue(t), 62500);
  t.invites.push(...Array.from({ length: 4 }, (_, i) => ({ teamId: 20 + i, status: "accepted" })));
  assert.equal(T.sponsorsDue(t), 100000);
  const { eco } = outcome("mid", "major", {}, fieldOf(16, 134000));
  const ok = T.actualIncome(eco, { finalStar: 0.5 }, () => 0.5).reduce((a, l) => a + l.amount, 0);
  const flop = T.actualIncome(eco, { finalStar: 0.5, flop: true }, () => 0.5).reduce((a, l) => a + l.amount, 0);
  assert.ok(flop < ok * 0.7);
  const low = eco.income.filter((l) => l.key !== "sponsors" && l.key !== "entry").reduce((a, l) => a + l.low, 0);
  assert.ok(flop < low, "a flop ends below the forecast range");
});

// ------------------------------------------------------------------ a whole tournament

function planCtx(state, extra) {
  return Object.assign(
    { state, cands: T.candidates(state, 3), nations: T.nationCandidates(state, 3), today: state.currentDate, calendar: T.seasonCalendar(state, []), scale: 1, hostFollowers: 1e5, hostRegion: "eu", hostName: "EU 1", ownId: state.userTeamId, ownTours: [], rand: rng(9), career: state.mode },
    extra || {}
  );
}

test("lifecycle: announce, answers, sponsors, start, matches, prizes, the money sheet", () => {
  const state = career();
  const data = T.newData();
  const { log, env } = harness(state);
  const before = state.teams[0].budget;
  const cfg = { preset: "invitational", size: 8, prize: 200000, lan: true, venue: "hall", production: "pro", format: { type: "de", reset: true }, includeOwn: true, startDate: addDays(state.currentDate, 20) };
  const r = T.announce(state, data, cfg, planCtx(state), env);
  assert.equal(r.ok, true, r.error);
  const t = data.list[0];
  assert.equal(t.status, "announced");
  assert.equal(state.teams[0].budget, before - t.budget.forecast.deposit);
  assert.equal(t.invites[0].status, "accepted");
  assert.ok(log.mails[0].title.includes("announced"));
  assert.ok(log.memory.find((m) => m.type === "tournament:announced"));
  // answers and sponsor offers come over the next days
  runDays(state, data, env, 10);
  assert.ok(t.invites.filter((x) => x.status !== "pending").length >= 8);
  const offered = t.sponsors.filter((s) => s.status === "offered");
  assert.ok(offered.length >= 1);
  assert.ok(log.notes.find((n) => n.kind === "sponsor"));
  for (const s of offered) assert.equal(T.answerSponsor(state, data, t.id, s.id, true).ok, true);
  assert.equal(T.answerSponsor(state, data, t.id, "nope", true).ok, false);
  // to the end
  const done = runDays(state, data, env, 40);
  assert.equal(done.length, 1);
  assert.equal(t.status, "done");
  assert.ok(log.mails.find((m) => m.title.includes("one week")));
  assert.ok(log.mails.find((m) => m.title.includes("final account")));
  assert.equal(t.result.placings.length, t.event.field.length);
  assert.equal(log.prizes.reduce((a, p) => a + p.amount, 0), 200000);
  assert.ok(state.fixtures.length > 0 && state.fixtures.every((f) => f.played));
  // every payment of the host is on the money sheet; the sheet is cost against income
  const paid = log.paid.reduce((a, p) => a + p.amount, 0);
  const sheet = t.budget.lines.reduce((a, l) => a + l.amount, 0);
  assert.equal(paid, sheet);
  assert.equal(t.budget.net, sheet);
  const ownPrize = (t.result.own && t.result.own.prize) || 0;
  assert.equal(state.teams[0].budget, before + sheet + ownPrize);
  assert.ok(log.memory.find((m) => m.type === "tournament:hosted"));
  assert.ok(log.fame.length === 1);
  assert.ok(log.rel.length >= 6);
  const view = T.view(state, data, env);
  assert.equal(view.list[0].status, "done");
  const d = T.detail(state, data, t.id, env);
  assert.equal(d.stages[0].type, "de");
  assert.ok(d.stages[0].slots.length > 0);
  assert.equal(d.budget.net, sheet);
});

test("lifecycle: refunds on cancel, too few teams, no money at the start", () => {
  // cancelled early: the prize escrow and half of the paid production/venue/marketing come back
  let state = career();
  let data = T.newData();
  let h = harness(state);
  T.announce(state, data, { size: 8, prize: 100000, lan: true, venue: "arena", production: "pro", startDate: addDays(state.currentDate, 30) }, planCtx(state), h.env);
  let t = data.list[0];
  const r = T.cancel(state, data, t.id, "user", h.env);
  assert.equal(r.ok, true);
  assert.equal(r.refund, t.budget.escrow + Math.round(t.budget.fixedPaid / 2));
  assert.equal(t.status, "cancelled");
  assert.ok(h.log.memory.find((m) => m.type === "tournament:flop"));
  assert.equal(T.cancel(state, data, t.id, "user", h.env).ok, false);
  // late: only the prize escrow
  state = career();
  data = T.newData();
  h = harness(state);
  T.announce(state, data, { size: 8, prize: 100000, startDate: addDays(state.currentDate, 10) }, planCtx(state), h.env);
  t = data.list[0];
  assert.equal(T.cancel(state, data, t.id, "user", h.env).refund, t.budget.escrow);
  // nobody comes: cancelled at the start
  state = career();
  data = T.newData();
  h = harness(state, { busy: () => "fixture" });
  T.announce(state, data, { size: 8, prize: 20000, includeOwn: false, startDate: addDays(state.currentDate, 8) }, planCtx(state), h.env);
  runDays(state, data, h.env, 12);
  assert.equal(data.list[0].status, "cancelled");
  assert.equal(data.list[0].cancelled.reason, "field");
  // the money is gone by the start: cancelled, the rest is not paid
  state = career();
  data = T.newData();
  h = harness(state);
  T.announce(state, data, { size: 8, prize: 300000, lan: true, venue: "stadium", production: "premium", startDate: addDays(state.currentDate, 8) }, planCtx(state), h.env);
  state.teams[0].budget = 1000;
  runDays(state, data, h.env, 12);
  assert.equal(data.list[0].status, "cancelled");
  assert.equal(data.list[0].cancelled.reason, "money");
});

test("lifecycle: the announcement checks the money (a player pays from the wallet)", () => {
  const state = career({ mode: "player", wallet: 5000 });
  const data = T.newData();
  const h = harness(state);
  let r = T.announce(state, data, { size: 8, prize: 50000, startDate: addDays(state.currentDate, 12) }, planCtx(state), h.env);
  assert.equal(r.ok, false);
  assert.equal(r.error, "money");
  assert.equal(data.list.length, 0);
  state.wallet.balance = 2000000;
  r = T.announce(state, data, { size: 8, prize: 50000, startDate: addDays(state.currentDate, 12) }, planCtx(state), h.env);
  assert.equal(r.ok, true);
  assert.ok(state.wallet.balance < 2000000);
  // two planned at once at most, never overlapping
  r = T.announce(state, data, { size: 8, prize: 50000, startDate: addDays(state.currentDate, 12) }, planCtx(state, { ownTours: [{ name: "A", startDate: addDays(state.currentDate, 12), endDate: addDays(state.currentDate, 14) }] }), h.env);
  assert.equal(r.ok, false);
});

test("lifecycle: a 1v1 played by our own model, the host who also plays feels it", () => {
  const state = career({ mode: "player", wallet: 3000000 });
  const data = T.newData();
  const h = harness(state, { internal: true });
  const r = T.announce(state, data, { preset: "duel1", teamSize: 1, size: 8, prize: 30000, format: { type: "de", reset: true }, startDate: addDays(state.currentDate, 9) }, planCtx(state, { cands: T.candidates(state, 1) }), h.env);
  assert.equal(r.ok, true);
  runDays(state, data, h.env, 30);
  const t = data.list[0];
  assert.equal(t.status, "done");
  assert.equal(state.fixtures.length, 0, "no fixtures: our model");
  assert.ok(Object.values(t.lineups).every((l) => l.length === 1));
  assert.ok(t.lineups[1].includes(1), "the user plays his club's 1v1");
  assert.equal(h.log.load.length, 1);
  assert.ok(h.log.mails.filter((m) => m.title.includes(" vs ")).length >= 2, "own results by mail");
});

test("lifecycle: a World Cup of the career's nations (simulated, no club money)", () => {
  const state = career();
  const data = T.newData();
  const h = harness(state);
  const r = T.announce(state, data, { preset: "worldcup", nations: true, size: 8, prize: 100000, format: { type: "groups", groupKind: "rr", groups: 2, advance: 2 }, startDate: addDays(state.currentDate, 10) }, planCtx(state), h.env);
  assert.equal(r.ok, true, r.error);
  runDays(state, data, h.env, 30);
  const t = data.list[0];
  assert.equal(t.status, "done");
  assert.ok(t.event.field.every((id) => id >= 90000));
  assert.equal(state.fixtures.length, 0);
});

test("lifecycle: an Open with entry fees and a 64-team field runs to its end", () => {
  const state = career();
  const data = T.newData();
  const h = harness(state, { internal: true });
  const cfg = Object.assign(T.baseConfig("open"), { size: 64, startDate: addDays(state.currentDate, 15), invite: { mode: "ranking" } });
  const r = T.announce(state, data, cfg, planCtx(state), h.env);
  assert.equal(r.ok, true, r.error);
  runDays(state, data, h.env, 40);
  const t = data.list[0];
  assert.equal(t.status, "done");
  assert.ok(t.event.field.length >= 16);
  // an online Open far from home gets fewer sign-ups from other regions
  assert.ok(t.invites.filter((r) => r.status === "accepted").length < t.invites.length);
  assert.equal(t.result.placings.length, t.event.field.length);
  assert.ok(t.budget.lines.find((l) => l.key === "entry"));
});

test("other orgs: a small cup with the user's club invited, answered from the window", () => {
  const state = career();
  const data = T.newData();
  const h = harness(state);
  let made = null;
  for (let i = 0; i < 400 && !made; i++) {
    const r = rng(i * 104729 + 17);
    r();
    r();
    made = T.maybeAiEvent(state, data, { cands: T.candidates(state, 3), rand: r, scale: 1, calendar: [] }, h.env);
  }
  assert.ok(made, "an AI cup was made");
  assert.equal(made.ai, true);
  assert.ok(made.host.teamId !== state.userTeamId);
  const mine = made.invites.find((r) => r.teamId === state.userTeamId);
  if (mine) {
    assert.ok(h.log.mails.find((m) => m.title.includes("Invitation")));
    assert.equal(T.answerInvite(state, data, made.id, true, h.env).ok, true);
  }
  const hostBudget = state.teams.find((x) => x.id === made.host.teamId).budget;
  runDays(state, data, h.env, 40);
  assert.equal(made.status, "done");
  assert.ok(state.teams.find((x) => x.id === made.host.teamId).budget < hostBudget);
  assert.equal(T.maybeAiEvent(state, data, { cands: T.candidates(state, 3), rand: () => 0, scale: 1, calendar: [] }, h.env) == null, false);
});

test("archive: old tournaments are kept short", () => {
  const state = career({ wallet: 0 });
  const data = T.newData();
  const h = harness(state);
  for (let i = 0; i < 5; i++) {
    T.announce(state, data, { size: 4, prize: 5000, includeOwn: false, startDate: addDays(state.currentDate, 30) }, planCtx(state), h.env);
    T.cancel(state, data, data.list[data.list.length - 1].id, "user", h.env);
  }
  assert.equal(data.list.length, 3);
  assert.equal(data.archive.length, 2);
  assert.ok(data.archive[0].money && data.archive[0].cancelled);
  assert.ok(T.detail(state, data, data.archive[0].id, h.env).archived);
});

// ------------------------------------------------------------------ asking a host (someone else pays)

const HOST_EVENTS = {
  cup1v1: [{ preset: "duel1", size: 8, prize: 2000, production: "basic", lan: false }, fieldOf(8, 5000)],
  smallInv: [{ preset: "custom", size: 8, prize: 10000, production: "basic", lan: false, format: { type: "de" } }, fieldOf(8, 15000)],
  invitational: [{ preset: "invitational" }, fieldOf(8, 120000)],
  major: [{ preset: "major" }, fieldOf(16, 134000)],
  worlds: [{ preset: "worlds" }, fieldOf(16, 134000)],
};
const PEOPLE = {
  early: { followers: 3000, rankPct: 0.45, skill: 0.25 },
  mid: { followers: 45000, rankPct: 0.8, skill: 0.6 },
  star: { followers: 600000, rankPct: 1, skill: 1 },
};
const hostOf = (kind, over) =>
  Object.assign(
    {
      club: { id: "club", kind: "club", name: "Club", cap: T.hostCap("club", { budget: 700000 }), reach: 60000, rel: 10, relKey: "club:1", teamId: 1 },
      coach: { id: "coach", kind: "coach", name: "Coach", cap: T.hostCap("coach", { budget: 700000 }), reach: 0, rel: 10, relKey: "coach:1" },
      small: { id: "sponsor:s", kind: "sponsor", name: "Small Brand", cap: T.hostCap("sponsor", { size: "small" }), reach: T.BRAND_SIZE.small.reach, rel: 0, relKey: "sponsor:s" },
      big: { id: "sponsor:b", kind: "sponsor", name: "Big Brand", cap: T.hostCap("sponsor", { size: "big" }), reach: T.BRAND_SIZE.big.reach, rel: 0, relKey: "sponsor:b" },
      org: { id: "org:5", kind: "org", name: "Org Five", cap: T.hostCap("org", { budget: 1500000 }), reach: 120000, rel: 15, relKey: "club:5", teamId: 5 },
    }[kind],
    over || {}
  );
/** the host model's context for a made-up plan: the user, the event, what happened before */
function hostCase(person, event, opts = {}) {
  const [over, field] = HOST_EVENTS[event];
  const cfg = T.normalize(Object.assign(T.baseConfig(over.preset), over, { includeOwn: opts.includeOwn !== false })).cfg;
  const hctx = { base: { field, days: T.schedule(cfg, cfg.size).days, hostRegion: "eu", hostFollowers: PEOPLE[person].followers }, scale: 1, rep: PEOPLE[person], difficulty: opts.difficulty || "normal", hasTeam: true, asks: opts.asks || [], track: opts.track || { byHost: {} }, today: "2026-02-01", phase: opts.phase != null ? opts.phase : 0.4, bigClash: opts.clash || null };
  return { cfg, hctx };
}
const chanceOf = (kind, person, event, opts, hostOver) => {
  const { cfg, hctx } = hostCase(person, event, opts);
  return T.hostChance(hostOf(kind, hostOver), cfg, hctx);
};

test("hosts: a small cup is realistic early, a Worlds needs a star and a big host", () => {
  // early in a career: the own club and the coach say yes to a 1v1 cup more often than not; nobody hosts a Major
  assert.ok(chanceOf("club", "early", "cup1v1").p >= 0.55);
  assert.ok(chanceOf("coach", "early", "cup1v1").p >= 0.55);
  assert.ok(chanceOf("small", "early", "smallInv").p >= 0.15);
  for (const k of ["club", "coach", "small", "big", "org"]) assert.ok(chanceOf(k, "early", "major").p <= 0.05, `early major ${k}`);
  // a star: big brands carry a Major, a Worlds stays hard for all but the biggest
  assert.ok(chanceOf("big", "star", "major").p >= 0.6);
  assert.ok(chanceOf("big", "star", "worlds").p > chanceOf("big", "mid", "worlds").p + 0.3);
  assert.ok(chanceOf("small", "star", "major").p <= 0.05, "a small brand cannot pay a Major");
  assert.ok(chanceOf("coach", "star", "invitational").p <= 0.05, "a coach runs no LAN");
  // more name, more yes; more event, less yes
  for (const ev of ["smallInv", "invitational", "major"]) assert.ok(chanceOf("big", "star", ev).p >= chanceOf("big", "mid", ev).p && chanceOf("big", "mid", ev).p >= chanceOf("big", "early", ev).p, ev);
  assert.ok(chanceOf("org", "mid", "smallInv").p > chanceOf("org", "mid", "major").p);
  // never certain, never impossible
  for (const k of ["club", "coach", "small", "big", "org"]) for (const p of Object.keys(PEOPLE)) for (const ev of Object.keys(HOST_EVENTS)) {
    const c = chanceOf(k, p, ev);
    assert.ok(c.p >= 0.02 && c.p <= T.HOST_K.max, `${k} ${p} ${ev}: ${c.p}`);
  }
});

test("hosts: relations, playing in it, the season, a clash and the setting move the chance; reasons explain it", () => {
  const base = chanceOf("club", "mid", "smallInv", { includeOwn: true }).p;
  assert.ok(chanceOf("club", "mid", "smallInv", {}, { rel: 60 }).p > chanceOf("club", "mid", "smallInv", {}, { rel: -60 }).p + 0.3);
  assert.ok(chanceOf("club", "mid", "smallInv", { includeOwn: false }).p < base, "the club wants its team in it");
  assert.ok(chanceOf("club", "mid", "smallInv", { phase: 0.9 }).p < chanceOf("club", "mid", "smallInv", { phase: 0.1 }).p);
  assert.ok(chanceOf("club", "mid", "smallInv", { clash: "Major 1" }).p < base);
  assert.ok(chanceOf("club", "early", "smallInv", { difficulty: "hard" }).p < chanceOf("club", "early", "smallInv", { difficulty: "easy" }).p);
  // a flop together hurts, a good event together helps
  assert.ok(chanceOf("org", "mid", "smallInv", { track: { byHost: { "org:5": "flop" } } }).p < chanceOf("org", "mid", "smallInv", { track: { byHost: { "org:5": "good" } } }).p - 0.2);
  // the reasons: the biggest first, with a sign
  const r = chanceOf("small", "early", "major");
  assert.equal(r.reasons[0].d < 0, true);
  assert.ok(r.reasons.some((x) => x.key === "budget-") && r.reasons.some((x) => x.key === "name-"));
  for (const x of r.reasons) assert.ok(T.TEXT.host.reason[x.key], x.key);
  assert.ok(Math.abs(r.reasons[0].d) >= Math.abs(r.reasons[r.reasons.length - 1].d));
});

test("hosts: counter-offers (online only, a smaller pool, their name in the title, the user plays)", () => {
  // a small brand and a star's LAN invitational: online, and a pool its budget carries (never under a third)
  let { cfg, hctx } = hostCase("star", "invitational");
  let host = hostOf("small");
  let c = T.hostCounter(host, cfg, hctx);
  assert.ok(c, "a counter-offer");
  assert.equal(c.changes.online, true);
  assert.equal(c.cfg.lan, false);
  if (c.changes.prize != null) assert.ok(c.changes.prize < cfg.prize && c.changes.prize >= T.HOST_K.minCut * cfg.prize);
  assert.ok(T.hostChance(host, c.cfg, hctx).fit >= 1, "a host only offers what it can pay");
  assert.ok(c.p > T.hostChance(host, cfg, hctx).p);
  assert.ok(typeof c.changes.title === "string" && c.changes.title.includes("Small Brand"), "a brand without a bond wants its name in the title");
  // the club wants its team in it
  ({ cfg, hctx } = hostCase("mid", "smallInv", { includeOwn: false }));
  c = T.hostCounter(hostOf("club"), cfg, hctx);
  assert.equal(c.changes.play, true);
  assert.equal(c.cfg.includeOwn, true);
  assert.equal(c.changes.title, undefined, "a club never asks for the title");
  // ... unless the own team cannot play then (the plan check says no)
  c = T.hostCounter(hostOf("club"), cfg, Object.assign({}, hctx, { valid: () => false }));
  assert.ok(!c || !c.changes.play);
  // a Worlds for an early career: no counter makes it a real event (no cut below a third)
  ({ cfg, hctx } = hostCase("early", "worlds"));
  c = T.hostCounter(hostOf("small"), cfg, hctx);
  assert.equal(c, null);
  // the decision: a draw under the chance is a yes, between the chance and the counter a counter, above it a no
  ({ cfg, hctx } = hostCase("star", "invitational"));
  host = hostOf("small");
  const a = T.hostChance(host, cfg, hctx);
  c = T.hostCounter(host, cfg, hctx, a);
  assert.equal(T.hostDecision(host, cfg, hctx, a.p / 2).answer, "yes");
  assert.equal(T.hostDecision(host, cfg, hctx, (a.p + c.p) / 2).answer, "counter");
  const no = T.hostDecision(host, cfg, hctx, 0.999);
  assert.equal(no.answer, "no");
  assert.ok(no.reasons.every((x) => x.d < 0));
});

test("hosts: a no is remembered (cooldown, lower chance), the window sees a band and not the number", () => {
  const today = "2026-03-01";
  const asks = [{ id: "A1", hostId: "club", status: "no", answered: "2026-02-20" }];
  assert.deepEqual(T.hostBlocked("club", asks, today, "normal"), { blocked: "cooldown", until: "2026-03-22" });
  assert.equal(T.hostBlocked("club", asks, "2026-03-22", "normal").blocked, null);
  assert.equal(T.hostBlocked("club", asks, "2026-03-07", "easy").blocked, null, "easy forgives sooner");
  assert.equal(T.hostBlocked("club", asks, "2026-04-01", "hard").blocked, "cooldown", "hard remembers longer");
  assert.equal(T.hostBlocked("club", [{ hostId: "club", status: "pending" }], today, "normal").blocked, "pending");
  assert.equal(T.hostBlocked("coach", asks, today, "normal").blocked, null, "another host is free");
  // a turned-down counter-offer: half the cooldown
  assert.equal(T.hostBlocked("club", [{ hostId: "club", status: "declined", answered: "2026-02-20" }], today, "normal").blocked, "cooldown");
  assert.equal(T.hostBlocked("club", [{ hostId: "club", status: "declined", answered: "2026-02-20" }], "2026-03-08", "normal").blocked, null);
  // after the cooldown the no still costs some chance, for a while
  const was = chanceOf("club", "mid", "smallInv").p;
  const after = chanceOf("club", "mid", "smallInv", { asks: [{ hostId: "club", status: "no", answered: "2026-01-01" }, { hostId: "club", status: "no", answered: "2026-01-20" }] }).p;
  assert.ok(after <= was - 0.2 || after === 0.02, `${was} -> ${after}`);
  const old = chanceOf("club", "mid", "smallInv", { asks: [{ hostId: "club", status: "no", answered: "2025-06-01" }] }).p;
  assert.equal(old, was, "an old no is forgotten");
  // bands
  assert.deepEqual([0.05, 0.2, 0.4, 0.7, 0.9].map(T.chanceBand), [0, 1, 2, 3, 4]);
  const { cfg, hctx } = hostCase("mid", "smallInv");
  const offers = T.hostOffers([hostOf("club"), hostOf("big")], cfg, Object.assign({}, hctx, { asks }));
  assert.equal(offers.length, 2);
  for (const o of offers) {
    assert.equal("p" in o, false, "no exact number for the window");
    assert.ok(o.band >= 0 && o.band <= 4 && o.cap > 0 && o.cost > 0);
  }
  assert.equal(offers[0].blocked, "cooldown", "the club said no");
  assert.equal(offers[1].blocked, null);
  // the fee: only from brands, orgs and creators, and only for a name
  assert.equal(T.hostFee({ kind: "club" }, 0.9, 1000000, 1), 0);
  assert.equal(T.hostFee({ kind: "coach" }, 0.9, 1000000, 1), 0);
  assert.equal(T.hostFee({ kind: "sponsor" }, 0.2, 1000000, 1), 0);
  assert.equal(T.hostFee({ kind: "sponsor" }, 0.8, 1000000, 1), 40000);
  // reputation: followers and results
  assert.ok(T.reputation(PEOPLE.early).rep < T.reputation(PEOPLE.mid).rep && T.reputation(PEOPLE.mid).rep < T.reputation(PEOPLE.star).rep);
  // brands: the known ones first, then one of each size, the same for the same season
  const picks = T.brandPicks(rng(3), [{ name: "Acme Known" }]);
  assert.equal(picks[0].name, "Acme Known");
  assert.equal(picks[0].known, true);
  for (const size of ["small", "mid", "big"]) assert.ok(picks.some((p) => p.size === size), size);
  assert.deepEqual(T.brandPicks(rng(3), []), T.brandPicks(rng(3), []));
});

/** a host environment for the lifecycle: the hosts, the user, the plan */
function withHosts(state, data, h, hosts, opts = {}) {
  const funded = [];
  h.env.fx.funderPay = (f, a) => funded.push({ id: f.id, amount: a });
  h.env.hostEnv = () => ({
    hosts,
    who: { rep: opts.rep || PEOPLE.mid, difficulty: "normal", phase: 0.4, hasTeam: true, season: 1, userKey: state.userPlayerId != null ? state.userPlayerId : `club:${state.userTeamId}` },
    plan: (cfg) => planCtx(state, { cands: T.candidates(state, (cfg && cfg.teamSize) || 3), ownTours: data.list.filter((t) => !t.ai && (t.status === "announced" || t.status === "running")).map((t) => ({ name: t.name, startDate: t.startDate, endDate: t.endDate })) }),
  });
  const draw = h.env.rand;
  /** force the next answers: a number for every ":answer" draw */
  h.answer = (r) => (h.env.rand = (key) => (/:answer$/.test(key) ? () => r : draw(key)));
  return funded;
}

test("hosts: a player without money asks his club; it says yes, pays everything, keeps the income", () => {
  const state = career({ mode: "player", wallet: 0 });
  const data = T.newData();
  const h = harness(state);
  const club = hostOf("club", { cap: 500000, reach: 200000, rel: 30 });
  const funded = withHosts(state, data, h, [club]);
  const cfg = { preset: "custom", size: 8, prize: 10000, production: "basic", includeOwn: false, startDate: addDays(state.currentDate, 20) };
  // paying himself does not work: no money
  assert.equal(T.announce(state, data, cfg, planCtx(state), h.env).error, "money");
  // too close to the start for a request
  assert.equal(T.askHost(state, data, Object.assign({}, cfg, { startDate: addDays(state.currentDate, 9) }), "club", h.env).error, "hostLead");
  assert.equal(T.askHost(state, data, cfg, "nobody", h.env).error, "hostGone");
  const r = T.askHost(state, data, cfg, "club", h.env);
  assert.equal(r.ok, true, r.error);
  assert.equal(T.askHost(state, data, cfg, "club", h.env).error, "hostPending", "one open request per host");
  const ask = data.asks[0];
  assert.equal(ask.status, "pending");
  const wait = daysBetween(state.currentDate, ask.answerOn);
  assert.ok(wait >= T.HOST_K.answerMin && wait <= T.HOST_K.answerMax);
  assert.ok(h.log.mails[h.log.mails.length - 1].title.includes("Request to"));
  assert.equal(state.wallet.balance, 0);
  assert.equal(T.view(state, data, h.env).asks[0].status, "pending");
  // the answer: yes (the draw is forced under the chance)
  h.answer(0.01);
  runDays(state, data, h.env, wait);
  assert.equal(ask.status, "yes");
  const t = data.list.find((x) => x.id === ask.tournament);
  assert.ok(t && t.status === "announced");
  assert.equal(t.funder.id, "club");
  assert.ok(h.log.mails.some((m) => m.title.includes("will host")));
  assert.ok(!h.log.mails.some((m) => m.title.includes(": announced")), "one mail for the yes, not two");
  assert.ok(h.log.notes.some((n) => n.kind === "host" && n.answer === "yes"));
  assert.ok(h.log.memory.some((m) => m.type === "tournament:host-yes"));
  assert.equal(funded[0].amount, -t.budget.forecast.deposit, "the club paid the deposit");
  // to the end: the user never pays, the host's money is the money sheet
  runDays(state, data, h.env, 40);
  assert.equal(t.status, "done");
  assert.equal(state.wallet.balance, 0);
  assert.equal(h.log.paid.length, 0, "no payment touched the user's money (a club pays no fee)");
  const sheet = t.budget.lines.reduce((a, l) => a + l.amount, 0);
  assert.equal(funded.reduce((a, f) => a + f.amount, 0), sheet);
  assert.equal(t.budget.net, sheet);
  // the user still gets the fame (a bit less) and the relation moves
  assert.equal(h.log.fame.length, 1);
  const rel = h.log.rel.find((x) => x.from === "club:1" && x.to === 1);
  assert.ok(rel && (t.result.flop ? rel.d < 0 : rel.d > 0));
  assert.equal(T.summaryOf(t).funder.id, "club");
  assert.equal(T.view(state, data, h.env).list.find((c) => c.id === t.id).funder, "Club");
  assert.equal(T.hostTrack(data, state.currentDate).byHost.club, t.result.flop ? "flop" : "good");
});

test("hosts: a no starts the cooldown; a counter-offer accepted announces the changed event; a sponsor pays a fee", () => {
  // no
  let state = career({ mode: "player", wallet: 0 });
  let data = T.newData();
  let h = harness(state);
  withHosts(state, data, h, [hostOf("big")]);
  const cfg = { preset: "custom", size: 8, prize: 10000, production: "basic", includeOwn: false, startDate: addDays(state.currentDate, 25) };
  assert.equal(T.askHost(state, data, cfg, "sponsor:b", h.env).ok, true);
  h.answer(0.999);
  runDays(state, data, h.env, T.HOST_K.answerMax);
  assert.equal(data.asks[0].status, "no");
  assert.ok(h.log.mails.some((m) => m.title.includes("says no")));
  assert.equal(data.list.length, 0);
  const again = T.askHost(state, data, cfg, "sponsor:b", h.env);
  assert.equal(again.error, "hostCooldown");
  assert.ok(again.vars.until > state.currentDate);

  // a counter-offer: the coach runs no LAN, but online he would
  state = career({ mode: "player", wallet: 0 });
  data = T.newData();
  h = harness(state);
  const coach = hostOf("coach", { cap: 30000, rel: 20 });
  withHosts(state, data, h, [coach], { rep: PEOPLE.early });
  const lan = { preset: "custom", size: 8, prize: 10000, production: "basic", lan: true, venue: "hall", includeOwn: false, startDate: addDays(state.currentDate, 25) };
  assert.equal(T.askHost(state, data, lan, "coach", h.env).ok, true);
  const ask = data.asks[0];
  state.currentDate = ask.answerOn;
  // the same numbers the answer uses: a draw between the chance and the counter's chance
  const he = h.env.hostEnv();
  const plan = he.plan(ask.cfg);
  const pv = T.preview(ask.cfg, plan);
  const hctx = T.hostCtx(pv, he.who, data, state.currentDate, plan);
  const a = T.hostChance(coach, pv.cfg, hctx);
  const c = T.hostCounter(coach, pv.cfg, hctx, a);
  assert.ok(c && c.p > a.p + 0.05, "online is much likelier");
  h.answer((a.p + c.p) / 2);
  T.daily(state, data, h.env);
  assert.equal(ask.status, "counter");
  assert.equal(ask.counter.changes.online, true);
  assert.ok(ask.until && ask.until > state.currentDate);
  assert.ok(h.log.mails.some((m) => m.title.includes("counter-offer")));
  const shown = T.view(state, data, h.env).asks[0];
  assert.equal(shown.status, "counter");
  assert.equal(shown.lan, false);
  assert.match(T.changesText(h.fx, shown.changes), /online only/);
  const yes = T.answerCounter(state, data, ask.id, true, h.env);
  assert.equal(yes.ok, true, yes.error);
  assert.equal(ask.status, "accepted");
  const t = data.list.find((x) => x.id === yes.id);
  assert.equal(t.cfg.lan, false);
  assert.equal(t.funder.kind, "coach");
  assert.equal(T.answerCounter(state, data, ask.id, true, h.env).ok, false, "answered once");
  // cancelled by the user: the host is not amused
  T.cancel(state, data, t.id, "user", h.env);
  assert.ok(h.log.rel.some((x) => x.from === "coach:1" && x.d === -8));
  assert.equal(state.wallet.balance, 0, "the refund goes to the host");

  // a sponsor's yes with a fee for a well-known player
  state = career({ mode: "player", wallet: 0 });
  data = T.newData();
  h = harness(state);
  withHosts(state, data, h, [hostOf("big")], { rep: PEOPLE.star });
  assert.equal(T.askHost(state, data, Object.assign({}, cfg, { startDate: addDays(state.currentDate, 20) }), "sponsor:b", h.env).ok, true);
  h.answer(0.01);
  runDays(state, data, h.env, 50);
  const st = data.list[0];
  assert.equal(st.status, "done");
  assert.ok(st.funder.fee > 0);
  assert.equal(state.wallet.balance, st.result.flop ? 0 : st.funder.fee, "the fee is the user's own money, a flop pays none");
  // withdraw and the open-request limit
  assert.equal(T.askHost(state, data, Object.assign({}, cfg, { startDate: addDays(state.currentDate, 30) }), "sponsor:b", h.env).ok, true);
  assert.equal(T.withdrawAsk(state, data, data.asks[data.asks.length - 1].id).ok, true);
  assert.equal(data.asks[data.asks.length - 1].status, "withdrawn");
});

test("organizers: an organizer's event costs the user nothing, his team plays, three a season", () => {
  const state = career({ mode: "player", wallet: 0 });
  const data = T.newData();
  const h = harness(state);
  const cfg = { preset: "custom", size: 8, prize: 10000, production: "basic", includeOwn: false, startDate: addDays(state.currentDate, 20) };
  const r = T.announceOrganized(state, data, cfg, planCtx(state), h.env, "Northern Series");
  assert.equal(r.ok, true, r.error);
  const t = r.tournament;
  assert.equal(t.funder.kind, "organizer");
  assert.equal(t.funder.name, "Northern Series");
  assert.equal(t.cfg.includeOwn, true, "the user's team is always in it");
  assert.ok(t.invites.some((row) => row.why === "own" && row.status === "accepted"));
  assert.deepEqual(t.sponsors, [], "the organizer finds its own sponsors");
  assert.equal(state.wallet.balance, 0);
  assert.ok(h.log.mails.some((m) => m.body.includes("Northern Series") && m.body.includes("pays for everything")));
  assert.equal(T.detail(state, data, t.id, h.env).budget, null, "no money sheet for the user");
  assert.equal(T.view(state, data, h.env).list.find((c) => c.id === t.id).organized, true);
  runDays(state, data, h.env, 40);
  assert.equal(t.status, "done");
  assert.equal(state.wallet.balance, 0);
  assert.equal(h.log.paid.length, 0, "no cost, no income, no fee for the user");
  assert.equal(h.log.fame.length, 0, "no fame as a host");
  assert.ok(h.log.prizes.length > 0, "the prize money is paid");
  assert.ok(h.log.memory.some((m) => m.type === "tournament:played"));
  assert.ok(!h.log.memory.some((m) => m.type === "tournament:hosted"));
  assert.equal(T.hostTrack(data, state.currentDate).last, null, "it says nothing about the user as a host");
  // three a season: two more, then no
  const later = (d) => Object.assign({}, cfg, { startDate: addDays(state.currentDate, d) });
  assert.equal(T.announceOrganized(state, data, later(10), planCtx(state), h.env, "").ok, true);
  assert.equal(T.announceOrganized(state, data, later(30), planCtx(state), h.env, "").ok, true);
  assert.equal(T.organizedIn(data, state.season), 3);
  assert.equal(T.announceOrganized(state, data, later(50), planCtx(state), h.env, "").error, "organizedMany");
  // taking one off the calendar costs nothing and frees its place
  const open = data.list.find((x) => x.status === "announced");
  assert.equal(T.cancel(state, data, open.id, "user", h.env).ok, true);
  assert.equal(state.wallet.balance, 0);
  assert.equal(T.organizedIn(data, state.season), 2);
  assert.ok(h.log.mails[h.log.mails.length - 1].body.includes("costs you nothing"));
});

test("tournaments: the plugin manifest is valid", () => {
  const file = path.join(__dirname, "..", "core", "plugins", "tournaments", "plugin.json");
  const m = JSON.parse(fs.readFileSync(file, "utf8"));
  const res = validateManifest(m, "tournaments");
  assert.deepEqual(res.errors, []);
  assert.deepEqual(m.careers, ["player", "manager"]);
  assert.equal(m.defaultEnabled, true);
  // asking a host: on by default, with a difficulty
  assert.equal(m.settings.find((s) => s.key === "hostRequests").default, true);
  assert.deepEqual(m.settings.find((s) => s.key === "hostDifficulty").options.map((o) => o.value), ["easy", "normal", "hard"]);
  // German texts in Swiss spelling
  const all = JSON.stringify(m) + fs.readFileSync(path.join(__dirname, "..", "core", "plugins", "tournaments", "logic.js"), "utf8");
  assert.ok(!all.includes("ß"));
});

// ------------------------------------------------------------------ in a (fake) game, through the kernel

/** the real kernel and adapter on a fake game: league functions in a vm (so hooks change the inner calls) */
function bootGame(state) {
  const os = require("os");
  const vm = require("vm");
  const { Kernel } = require("../core/kernel/kernel");
  const { Logger } = require("../core/kernel/logger");
  const { GameAdapter } = require("../core/game/adapter");
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-tour-"));
  const builtin = path.join(base, "builtin");
  fs.cpSync(path.join(__dirname, "..", "core", "plugins", "tournaments"), path.join(builtin, "tournaments"), { recursive: true });
  fs.mkdirSync(path.join(builtin, "ewc"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "..", "core", "plugins", "ewc", "engine.js"), path.join(builtin, "ewc", "engine.js"));
  const main = { state, saved: 0, I18N: { getLanguage: () => "en" } };
  main.saveState = () => main.saved++;
  main.snapshot = () => ({ career: main.state });
  const leagueCtx = vm.createContext({});
  vm.runInContext(
    `
    var SHORT_HANDED = { 3: 0, 2: 15, 1: 32, 0: 45 };
    function teamSizeOf(f) { return 3; }
    function lineupFor(state, team, f) { return team.playerIds.slice(0, 3); }
    function sideLineup(state, f) { return [1, 2, 3]; }
    function teamStrength(state, ids, f) { return 80 - (SHORT_HANDED[Math.min(3, ids.length)] || 0); }
    function strengthOf(state, team, f) { return teamStrength(state, lineupFor(state, team, f), f); }
    function progressEvents(state) { return null; }
    function applyMatchMorale(state, team, ids, won) { for (const id of team.playerIds) { const p = state.players.find((x) => x.id === id); p.benchedRun = ids.includes(id) ? 0 : (p.benchedRun || 0) + 1; } }
    function finishSimulatedSeries(state, f, home, away, a, b) { applyMatchMorale(state, home, a, true); applyMatchMorale(state, away, b, false); }
    function seriesAfterGame(state, f, mine, theirs, opp) { applyMatchMorale(state, state.teams[0], mine, true); applyMatchMorale(state, opp, theirs, false); return { seriesOver: true }; }
    function forfeitUserSeries(state, f) { applyMatchMorale(state, state.teams[0], lineupFor(state, state.teams[0], f), false); return true; }
    function fmtMoney(v) { return "$" + v; }
    function realMoney() { return true; }
    var ev = {
      prizeFor: function (kind, place, o) {
        var T = { major: [[1, 102000], [2, 51000], [4, 36000], [6, 22500], [8, 15000], [12, 9000], [16, 4500]], worlds: [[1, 300000], [2, 150000], [4, 100000], [6, 70000], [8, 40000], [12, 25000], [16, 15000]], big: [[1, 21000], [2, 12000], [4, 8100], [6, 4800], [8, 3600], [12, 2400], [16, 1800]] };
        var rows = kind === "open" ? T.big : T[kind];
        for (var i = 0; i < rows.length; i++) if (place <= rows[i][0]) return rows[i][1];
        return 0;
      },
    };
    function pushInbox(s, m) { s.inbox.push(m); }
    function pushNews(s, r, n) { (s.news = s.news || []).push(n); }
    function ledgerMine(s, team, kind, amount, note) { (s.ledgerLog = s.ledgerLog || []).push({ kind, amount, note }); }
    `,
    leagueCtx
  );
  const scope = (sandbox) => (code, value) => {
    sandbox.__v = value;
    return vm.runInContext(code, sandbox);
  };
  const runLeague = scope(leagueCtx);
  const engine = {
    advance: (s) => {
      s.currentDate = addDays(s.currentDate, 1);
      runLeague("progressEvents(__v)", s);
      return {};
    },
  };
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: builtin, source: "builtin" }] });
  const runMain = scope(vm.createContext(main));
  new GameAdapter({ kernel, scopes: { main: runMain, league: runLeague }, engine, logger: logger.child("game") }).attach();
  kernel.start();
  return { kernel, runMain, runLeague, engine, main };
}

test("tournaments: in the game: setup, preview, announce, days, 1v1 hooks, snapshot, templates", async () => {
  const state = career();
  state.inbox = [];
  const { kernel, runMain, runLeague, engine, main } = bootGame(state);
  assert.equal(kernel.plugins.get("tournaments").status, "active");
  // this test is about hosting: the season circuit (tournaments-circuit.test.js and the test below) stays out
  kernel.settings.set("tournaments", "circuit", "off", state);

  let snap = runMain("snapshot()");
  assert.deepEqual(snap.rlcCore.plugins.tournaments.list, []);
  const setup = await kernel.invoke("tournaments", "setup");
  assert.equal(setup.career, "manager");
  assert.equal(setup.presetKeys.length, T.PRESET_KEYS.length);
  assert.ok(setup.clubs.length > 50 && setup.regions.length === 5);
  assert.equal(setup.presets.worldcup.off, false);
  // the RLCS-like templates take the career's own RLCS pots (the game's prize table)
  assert.equal(setup.presets.major.cfg.prize, 354000);
  assert.equal(setup.presets.major.rlcs, "major");
  assert.equal(setup.presets.worlds.cfg.prize, 1030000);
  assert.equal(setup.presets.open.cfg.prize, 82800);
  assert.equal(setup.presets.invitational.cfg.prize, T.PRESETS.invitational.cfg.prize);
  assert.equal(setup.presets.invitational.rlcs, null);
  assert.deepEqual(setup.organized, { used: 0, max: 3 });

  const cfg = Object.assign({}, setup.presets.invitational.cfg, { size: 8, includeOwn: true, startDate: addDays(state.currentDate, 12) });
  const pv = await kernel.invoke("tournaments", "preview", { cfg });
  assert.deepEqual(pv.errors, []);
  assert.equal(pv.field.length, 8);
  assert.ok(pv.eco.cost > cfg.prize);
  const low = await kernel.invoke("tournaments", "preview", { cfg: Object.assign({}, cfg, { prize: 10 }) });
  assert.match(low.errors[0].text, /minimum/);

  const before = state.teams[0].budget;
  const res = await kernel.invoke("tournaments", "announce", { cfg });
  assert.equal(res.ok, true, res.text);
  assert.ok(state.teams[0].budget < before);
  assert.match(state.inbox[state.inbox.length - 1].title, /announced/);

  // the days go by: answers, the start, the game's fixtures (played here by hand), the end
  for (let i = 0; i < 40; i++) {
    engine.advance(state);
    for (const f of state.fixtures) if (!f.played && f.rlcEvent && f.date <= state.currentDate) Object.assign(f, { played: true, homeWins: 3, awayWins: 1 });
    runLeague("progressEvents(__v)", state);
  }
  snap = runMain("snapshot()");
  const card = snap.rlcCore.plugins.tournaments.list[0];
  assert.equal(card.status, "done");
  assert.ok(state.fixtures.some((f) => f.rlcEvent && f.rlcEvent.owner === "tournaments" && f.rlcEvent.arena === "open"));
  const d = await kernel.invoke("tournaments", "detail", { id: card.id });
  assert.equal(d.stages[0].type, "de");
  assert.ok(d.budget.lines.length >= 3);
  assert.ok(snap.rlcCore.plugins.tournaments.calendar.length === 1);

  // 1v1: the fixture says its size, no short-handed penalty, the best player plays
  const f1 = { homeId: 1, awayId: 2, rlcEvent: { owner: "tournaments", event: "T9", teamSize: 1, lineups: { 1: [1], 2: [5] } } };
  assert.equal(runLeague("teamSizeOf(__v)", f1), 1);
  assert.equal(runLeague("teamSizeOf(__v)", { homeId: 1, awayId: 2 }), 3);
  assert.equal(runLeague("teamStrength(__v.s, [1], __v.f)", { s: state, f: f1 }), 80);
  assert.equal(runLeague("teamStrength(__v.s, [1], __v.f)", { s: state, f: {} }), 48);
  assert.deepEqual(runLeague("lineupFor(__v.s, __v.t, __v.f)", { s: state, t: state.teams[1], f: f1 }), [5]);
  assert.equal(runLeague("strengthOf(__v.s, __v.t, __v.f)", { s: state, t: state.teams[0], f: f1 }), 80);

  // the morale after a series: who was not entered in a 1v1 or 2v2 is not benched (in 3v3 he is, as in the game)
  const [t1, t2] = state.teams;
  const runs = (t) => t.playerIds.map((id) => state.players.find((p) => p.id === id).benchedRun || 0);
  const two = (t) => t.playerIds.slice(0, 2);
  const f2 = { homeId: t1.id, awayId: t2.id, rlcEvent: { owner: "tournaments", event: "T9", teamSize: 2, lineups: {} } };
  const v = { s: state, f: f2, a: t1, b: t2, ia: two(t1), ib: two(t2) };
  const none = t1.playerIds.map(() => 0);
  runLeague("finishSimulatedSeries(__v.s, __v.f, __v.a, __v.b, __v.ia, __v.ib)", v);
  assert.deepEqual(runs(t1), none);
  assert.equal(runLeague("seriesAfterGame(__v.s, __v.f, __v.ia, __v.ib, __v.b)", v).seriesOver, true);
  assert.equal(runLeague("forfeitUserSeries(__v.s, __v.f)", v), true);
  assert.deepEqual(runs(t1), none);
  runLeague("finishSimulatedSeries(__v.s, __v.f, __v.a, __v.b, __v.ia, __v.ib)", Object.assign({}, v, { f: { homeId: t1.id, awayId: t2.id } }));
  assert.deepEqual(runs(t1), t1.playerIds.map((_, i) => (i < 2 ? 0 : 1)));

  // templates across careers, in real dollars
  const saved = await kernel.invoke("tournaments", "saveTemplate", { name: "My cup", cfg });
  assert.equal(saved.ok, true);
  const loaded = await kernel.invoke("tournaments", "loadTemplate", { id: saved.list[0].id });
  assert.equal(loaded.cfg.prize, cfg.prize);
  assert.equal(loaded.cfg.size, 8);
  // a player career sees the page too (hosting with the wallet)
  main.state = career({ mode: "player", wallet: 10 });
  snap = runMain("snapshot()");
  assert.ok(snap.rlcCore.plugins.tournaments.list);
  const poor = await kernel.invoke("tournaments", "announce", { cfg: Object.assign({}, cfg, { startDate: addDays(main.state.currentDate, 12) }) });
  assert.equal(poor.ok, false);
  assert.equal(poor.error, "money");
  // ... but he can ask a host: his club, the season's brands, the region's big orgs; he pays nothing for asking
  main.state.inbox = [];
  const pcfg = Object.assign({}, cfg, { startDate: addDays(main.state.currentDate, 20) });
  const ppv = await kernel.invoke("tournaments", "preview", { cfg: pcfg });
  const clubHost = ppv.hosts.find((x) => x.id === "club");
  assert.ok(clubHost && typeof clubHost.bandText === "string" && clubHost.cap > 0, JSON.stringify(ppv.hosts));
  assert.ok(ppv.hosts.filter((x) => x.kind === "sponsor").length >= 3);
  assert.ok(ppv.hosts.filter((x) => x.kind === "org").length >= 2);
  assert.ok(ppv.hosts.every((x) => !("p" in x) && x.reasons.every((r) => typeof r.text === "string" && !/undefined/.test(r.text))));
  const asked = await kernel.invoke("tournaments", "askHost", { cfg: pcfg, host: "club" });
  assert.equal(asked.ok, true, asked.text);
  assert.equal(main.state.wallet.balance, 10);
  assert.match(main.state.inbox[main.state.inbox.length - 1].title, /Request to/);
  snap = runMain("snapshot()");
  assert.equal(snap.rlcCore.plugins.tournaments.asks[0].status, "pending");
  const twice = await kernel.invoke("tournaments", "askHost", { cfg: pcfg, host: "club" });
  assert.equal(twice.ok, false);
  assert.match(twice.text, /already open/);
  // an organizer's event: added with 10 in the wallet, nothing paid
  const byOrg = await kernel.invoke("tournaments", "announce", { cfg: pcfg, organizer: "Northern Series" });
  assert.equal(byOrg.ok, true, byOrg.text);
  assert.equal(main.state.wallet.balance, 10);
  assert.match(main.state.inbox[main.state.inbox.length - 1].body, /Northern Series runs/);
  const orgSetup = await kernel.invoke("tournaments", "setup");
  assert.deepEqual(orgSetup.organized, { used: 1, max: 3 });
  kernel.stop();
});

/** just enough of a DOM for core/renderer/dom.js: elements, text, attributes, listeners */
function fakeWindow() {
  class Node {
    get textContent() {
      return (this.children || []).map((c) => c.textContent).join("");
    }
  }
  class Text extends Node {
    constructor(s) {
      super();
      this.text = String(s);
    }
    get textContent() {
      return this.text;
    }
  }
  class El extends Node {
    constructor(tag) {
      super();
      Object.assign(this, { tag, children: [], attrs: {}, style: {}, dataset: {}, className: "", on: {}, disabled: false, value: "" });
    }
    setAttribute(k, v) {
      this.attrs[k] = v;
    }
    getAttribute(k) {
      return this.attrs[k];
    }
    addEventListener(type, fn) {
      (this.on[type] = this.on[type] || []).push(fn);
    }
    appendChild(c) {
      this.children.push(c);
      return c;
    }
    append(...cs) {
      for (const c of cs) this.appendChild(c instanceof Node ? c : new Text(c));
    }
    get firstChild() {
      return this.children[0] || null;
    }
    find(prefix) {
      const out = [];
      const walk = (e) => {
        for (const c of e.children || []) {
          if (c instanceof El) {
            if (String(c.attrs["data-focus-key"] || "").startsWith(prefix)) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    fire(type) {
      for (const fn of this.on[type] || []) fn({ target: this });
    }
  }
  const listeners = [];
  const document = { createElement: (t) => new El(t), createTextNode: (s) => new Text(s), addEventListener: (type, fn) => listeners.push({ type, fn }), querySelector: () => null };
  return { document, Node, El, listeners };
}

test("tournaments: in the game: the season circuit is planned, mailed, made into tournaments and on the calendar", async () => {
  const state = career({ date: "2026-02-20" });
  state.inbox = [];
  const { kernel, runMain, engine } = bootGame(state);
  assert.equal(kernel.settings.get("tournaments", "circuit", state), "realistic");
  for (let i = 0; i < 3; i++) engine.advance(state);
  let snap = runMain("snapshot()");
  const v = snap.rlcCore.plugins.tournaments;
  assert.ok(v.circuit && v.circuit.year === 2026 && v.circuit.mode === "realistic", "the plan is there");
  assert.ok(v.circuit.free.length >= 3, "free weeks");
  assert.ok(v.calendar.some((e) => e.stage === "planned"), "planned events on the calendar from the start");
  assert.ok(!v.calendar.some((e) => e.free), "the free weeks are not events");
  assert.ok(state.inbox.some((m) => /Season calendar 2026/.test(m.title)), "the season mail");
  // the first planned event becomes a tournament when its time comes
  const first = v.calendar.filter((e) => e.stage === "planned").sort((a, b) => (a.startDate < b.startDate ? -1 : 1))[0];
  while (state.currentDate < addDays(first.startDate, -7)) engine.advance(state);
  snap = runMain("snapshot()");
  const made = snap.rlcCore.plugins.tournaments.list.find((c) => c.name === first.name);
  assert.ok(made && made.ai && made.circuit, `${first.name} is a tournament`);
  assert.equal(made.status, "announced");
  // switched off: no new plan, the calendar shows only real tournaments
  kernel.settings.set("tournaments", "circuit", "off", state);
  snap = runMain("snapshot()");
  assert.equal(snap.rlcCore.plugins.tournaments.circuit, null);
  assert.ok(!snap.rlcCore.plugins.tournaments.calendar.some((e) => e.stage === "planned"));
});

test("tournaments ui: the list, the whole wizard to the announcement, a tournament's pages", async () => {
  const state = career();
  state.inbox = [];
  const game = bootGame(state);
  const win = fakeWindow();
  const prev = { document: global.document, Node: global.Node, requestAnimationFrame: global.requestAnimationFrame };
  global.document = win.document;
  global.Node = win.Node;
  global.requestAnimationFrame = (fn) => fn();
  const tabs = [];
  const cards = [];
  const hooks = {};
  const toasts = [];
  const fill = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m)) : s);
  const wait = () => new Promise((r) => setTimeout(r, 120));
  const ctx = {
    id: "tournaments",
    dom: require("../core/renderer/dom.js"),
    t: (x, v) => fill(typeof x === "object" ? x.en : String(x), v),
    i18n: { add() {} },
    invoke: (name, p) => game.kernel.invoke("tournaments", name, p),
    on: () => {},
    settings: { get: () => undefined },
    game: { snapshot: () => game.runMain("snapshot()"), get: (n) => (n === "fmtMoney" ? (v) => "$" + v : undefined), has: () => false },
    ui: {
      page: "tournaments.main",
      addTab: (tab) => tabs.push(tab),
      addHomeCard: (c) => cards.push(c),
      addStyle() {},
      refresh() {},
      select() {},
      toast: (m) => toasts.push(m),
      choice: async () => true,
      notify() {},
      ...realFormat((n) => (n === "fmtMoney" ? (v) => "$" + v : undefined)),
      // the core's pictures (core/assets) are not there in a test, as when their folder is missing
      asset: () => "",
      picture: () => null,
    },
    hooks: { after: (h, fn) => (hooks[h] = fn), around: (h, fn) => (hooks[h] = fn) },
  };
  try {
    require("../core/plugins/tournaments/ui.js")(ctx);
    const tab = tabs[0];
    assert.equal(tab.id, "tournaments.main");
    assert.equal(tab.section, "competitions");
    assert.equal(tab.visible(), true);
    const page = async () => {
      const el = win.document.createElement("main");
      tab.render(el, {});
      await wait();
      const again = win.document.createElement("main");
      tab.render(again, {});
      assert.doesNotMatch(again.textContent, /undefined|NaN|\[object/);
      return again;
    };
    let el = await page();
    assert.match(el.textContent, /No tournament yet/);
    el.find("tour/host")[0].fire("click");
    await wait();
    el = await page();
    assert.equal(el.find("tour/preset/").length, T.PRESET_KEYS.length + 1);
    // the template carousel: the pre-picked Invitational sits in the middle (gold), the only card the pad can reach
    const mid = (e) => e.find("tour/preset/").filter((c) => /\bp0\b/.test(c.className));
    assert.equal(mid(el).length, 1);
    assert.equal(mid(el)[0].attrs["data-focus-key"], "tour/preset/invitational");
    assert.match(mid(el)[0].className, /\bsel\b/);
    assert.equal(el.find("tour/preset/").filter((c) => !/rlc-no-focus/.test(c.className)).length, 1);
    assert.match(el.textContent, /Pick a template/);
    assert.match(el.textContent, /Step 1 of 8/);
    assert.match(el.textContent, /6 \/ 10/);
    // a click on a card at the side brings it to the middle; a click on the middle one takes it (the EWC preset)
    el.find("tour/preset/ewc")[0].fire("click");
    el = await page();
    assert.equal(mid(el)[0].attrs["data-focus-key"], "tour/preset/ewc");
    assert.equal(el.find("tour/step/0")[0].className.includes("active"), true);
    assert.match(el.textContent, /\$1\.0M|\$1,000,000|\$1000000/);
    assert.match(el.textContent, /GSL groups → Knockout/);
    assert.match(el.textContent, /Pick Esports World Cup style/);
    el.find("tour/preset/ewc")[0].fire("click");
    await wait();
    for (let step = 1; step <= 7; step++) {
      el = await page();
      assert.equal(el.find(`tour/step/${step}`)[0].className.includes("active"), true, `step ${step}`);
      if (step === 1) {
        assert.ok(el.find("tour/ts/").length === 3);
        el.find("tour/own")[0].fire("click"); // without the own team: no clash with its matches
        await wait();
        el = await page();
      }
      if (step === 4) assert.ok(el.find("tour/day/").length >= 28);
      // every later step: its header and the summary of what is picked, each line a way back to its step
      assert.match(el.textContent, new RegExp(`Step ${step + 1} of 8`));
      assert.equal(el.find("tour/sum/").length, 6);
      assert.match(el.find("tour/sum/0")[0].textContent, /Esports World Cup style/);
      assert.match(el.find("tour/sum/2")[0].textContent, /GSL groups → Knockout/);
      if (step === 7) break;
      el.find("tour/wiz/next")[0].fire("click");
      await wait();
    }
    el = await page();
    assert.match(el.textContent, /Total costs/);
    assert.match(el.textContent, /Ready to announce/);
    // who hosts it: paying yourself is picked; picking a host shows who pays what and turns the button into a request
    assert.match(el.textContent, /Who hosts it/);
    const hostCards = el.find("tour/hst/");
    assert.ok(hostCards.length >= 4, "yourself, an organizer and at least two hosts");
    assert.match(el.textContent, /Chance: /);
    // an organizer: nothing to pay, the button adds it to the calendar
    el.find("tour/hst/organizer")[0].fire("click");
    el = await page();
    assert.match(el.textContent, /This season0 \/ 3/);
    assert.match(el.textContent, /you only get the prize money/);
    assert.ok(!/Who pays what/.test(el.textContent));
    assert.equal(el.find("tour/wiz/go")[0].textContent, "Add");
    assert.equal(el.find("tour/organizer").length, 1);
    hostCards[2].fire("click");
    el = await page();
    assert.match(el.textContent, /Who pays what/);
    assert.match(el.textContent, /You pay/);
    assert.match(el.textContent, /Send request/);
    el.find("tour/hst/self")[0].fire("click");
    el = await page();
    assert.match(el.textContent, /Ready to announce/);
    el.find("tour/wiz/go")[0].fire("click");
    await wait();
    await wait();
    assert.ok(toasts.some((x) => /Announced/.test(x)));
    el = await page();
    assert.match(el.textContent, /Your tournament/);
    for (const k of ["bracket", "field", "sponsors", "money", "prizes"]) {
      el.find(`tour/tab/${k}`)[0].fire("click");
      el = await page();
    }
    assert.match(el.textContent, /\$/);
    // the game's screens: the competition's name
    const comp = hooks["hub:compOf"](null, [{ rlcEvent: { owner: "tournaments", name: "Cup", stage: "semi", teamSize: 2 } }]);
    assert.equal(comp.name, "Cup · Semi-final · 2v2");
    el.find("tour/back")[0].fire("click");
    el = await page();
    assert.match(el.textContent, /Planned/);
  } finally {
    Object.assign(global, prev);
    game.kernel.stop();
  }
});

test("tournaments ui helpers: the template carousel and the format line of a card", () => {
  const UI = require("../core/plugins/tournaments/ui.js");
  // steps stay inside the list, no wrap
  assert.equal(UI.carStep(0, 10, -1), 0);
  assert.equal(UI.carStep(9, 10, 1), 9);
  assert.equal(UI.carStep(4, 10, 1), 5);
  assert.equal(UI.carStep(4, 10, -1), 3);
  assert.equal(UI.carStep(null, 10, 1), 1);
  assert.equal(UI.carStep(12, 10, 0), 9);
  assert.equal(UI.carStep(3, 0, 1), 0);
  // the middle card, its neighbours, one further, the rest hidden
  assert.equal(UI.carClass(5, 5), "p0");
  assert.equal(UI.carClass(4, 5), "p-1");
  assert.equal(UI.carClass(6, 5), "p1");
  assert.equal(UI.carClass(7, 5), "p2");
  assert.equal(UI.carClass(3, 5), "p-2");
  assert.equal(UI.carClass(0, 5), "pl");
  assert.equal(UI.carClass(9, 5), "pr");
  // the format in short words
  const de = (cfg) => UI.formatStages(cfg).map((x) => x.de).join(" → ");
  const en = (cfg) => UI.formatStages(cfg).map((x) => x.en).join(" → ");
  assert.equal(de(T.PRESETS.ewc.cfg), "GSL-Gruppen → K.-o.");
  assert.equal(de(T.PRESETS.worlds.cfg), "Swiss → K.-o.");
  assert.equal(en(T.PRESETS.major.cfg), "Swiss → Knockout");
  assert.equal(de(T.PRESETS.open.cfg), "Quali → Swiss → K.-o.");
  assert.equal(de(T.PRESETS.invitational.cfg), "Double Elimination");
  assert.equal(de(T.PRESETS.custom.cfg), "K.-o.");
  assert.equal(de({ format: { type: "groups", groupKind: "rr", playoff: "de" } }), "Gruppen → Double Elim.");
  assert.equal(en({ format: { type: "league" } }), "Round robin");
  assert.equal(de({}), "K.-o.");
  for (const k of T.PRESET_KEYS) for (const x of UI.formatStages(T.PRESETS[k].cfg)) assert.ok(x.de && x.en && !/ß/.test(x.de), k);
  // prestige as stars: 1 … 5, the big events on top
  assert.equal(UI.prestigeStars(T.PRESETS.ewc.prestige), 5);
  assert.equal(UI.prestigeStars(T.PRESETS.worlds.prestige), 5);
  assert.equal(UI.prestigeStars(T.PRESETS.major.prestige), 4);
  assert.equal(UI.prestigeStars(T.PRESETS.invitational.prestige), 3);
  assert.equal(UI.prestigeStars(T.PRESETS.open.prestige), 2);
  assert.equal(UI.prestigeStars(T.PRESETS.duel1.prestige), 1);
  assert.equal(UI.prestigeStars(undefined), 3);
  assert.equal(UI.prestigeStars(9), 5);
});

test("prize places follow the format: Swiss + 8 SE pays 1, 2, 3-4, 5-8, 9-11, 12-14, 15-16 (community request)", () => {
  const band = (cfg) => T.formatBands(cfg, cfg.size).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(" ");
  const cfg = (format, size = 16, extra = {}) => T.normalize(Object.assign({ size, format, prize: 100000, dist: "balanced" }, extra)).cfg;
  assert.equal(band(cfg({ type: "swiss", wins: 3, losses: 3, playoff: "se", third: false })), "1 2 3-4 5-8 9-11 12-14 15-16");
  assert.equal(band(cfg({ type: "swiss", playoff: "se", third: true })), "1 2 3 4 5-8 9-11 12-14 15-16", "a third place match splits 3 and 4");
  assert.equal(band(cfg({ type: "de" }, 8)), "1 2 3 4 5-6 7-8");
  assert.equal(band(cfg({ type: "se", third: false })), "1 2 3-4 5-8 9-16");
  assert.equal(band(cfg({ type: "groups", groups: 4, advance: 2, playoff: "se", third: false })), "1 2 3-4 5-8 9-12 13-16");
  assert.equal(band(cfg({ type: "open", cutTo: 16, playoff: "se", third: false }, 32)), "1 2 3-4 5-8 9-11 12-14 15-16 17-32");
  assert.equal(band(cfg({ type: "league" }, 6)), "1 2 3 4 5 6");
  // the Swiss records the engine places together, best first
  assert.deepEqual(T.swissOut(16, 3, 3), [3, 3, 2]);
  // the presets pay every band, the better Swiss record more; everything adds up to the pool
  const c = cfg({ type: "swiss", playoff: "se", third: false });
  const bands = T.bandsOf(c, 16);
  assert.deepEqual(bands.map((b) => `${b.from}-${b.to}`), ["1-1", "2-2", "3-4", "5-8", "9-11", "12-14", "15-16"]);
  const each = (from) => T.prizeTable(100000, bands, 16).find((r) => r.from === from).each;
  assert.ok(each(9) > each(12) && each(12) > each(15), "2-3 earns more than 1-3, 1-3 more than 0-3");
  const pl = [1, 2, 3, 3, 5, 5, 5, 5, 9, 9, 9, 12, 12, 12, 15, 15].map((place, i) => ({ teamId: i + 1, place }));
  const pay = T.payouts(pl, 100000, bands, 16);
  assert.equal(pay.reduce((a, x) => a + x.prize, 0), 100000);
  assert.equal(pay.find((x) => x.teamId === 9).prize, pay.find((x) => x.teamId === 11).prize, "the same record, the same money");
  // custom shares: one per band of the format, carried over when the format changes, kept at 100 %
  let cu = T.normalize({ size: 16, format: { type: "swiss", playoff: "se", third: false }, dist: "custom" }).cfg;
  assert.equal(cu.custom.length, 7);
  assert.equal(cu.custom.reduce((a, b) => a + b, 0), 100);
  cu = T.normalize(Object.assign({}, cu, { format: Object.assign({}, cu.format, { type: "de" }) })).cfg;
  assert.equal(cu.custom.length, T.formatBands(cu, 16).length);
  assert.equal(cu.custom.reduce((a, b) => a + b, 0), 100);
  // a save from before (seven fixed bands) moves to the format's bands
  const old = T.normalize({ size: 16, format: { type: "swiss", playoff: "se", third: false }, dist: "custom", custom: [40, 20, 15, 15, 10, 0, 0] }).cfg;
  assert.equal(old.custom.length, 7);
  assert.equal(old.custom.reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(old.custom.slice(0, 4), [40, 20, 15, 15]);
});

test("bracket before the draw: Swiss by records, the knockout tree with seeds, the lower bracket", () => {
  const sw = T.stagePreview({ type: "swiss", expect: 16, wins: 3, losses: 3 });
  assert.equal(sw.kind, "swiss");
  assert.deepEqual(sw.rounds.map((r) => r.buckets.map((b) => `${b.w}-${b.l}:${b.matches}`).join(" ")), ["0-0:8", "1-0:4 0-1:4", "2-0:2 1-1:4 0-2:2", "2-1:3 1-2:3", "2-2:3"]);
  assert.deepEqual(sw.rounds.map((r) => r.through.map((x) => `${x.w}-${x.l}x${x.n}`).join()), ["", "", "3-0x2", "3-1x3", "3-2x3"]);
  assert.deepEqual(sw.rounds.map((r) => r.out.map((x) => `${x.w}-${x.l}x${x.n}`).join()), ["", "", "0-3x2", "1-3x3", "2-3x3"]);
  const se = T.stagePreview({ type: "se", expect: 8, third: true });
  assert.deepEqual(se.names, ["quarter", "semi", "final"]);
  assert.deepEqual(se.rounds[0].map((m) => `${m.a.seed}v${m.b.seed}`), ["1v8", "4v5", "2v7", "3v6"]);
  assert.deepEqual(se.rounds[1][0], { a: { win: [0, 0] }, b: { win: [0, 1] } });
  assert.equal(se.third, true);
  assert.ok(T.stagePreview({ type: "se", expect: 6 }).rounds[0].some((m) => m.b.bye), "byes for the top seeds");
  assert.deepEqual(T.stagePreview({ type: "de", expect: 8 }).lower.map((r) => r.matches), [2, 2, 1, 1]);
  const g = T.stagePreview({ type: "rr", expect: 16, groupCount: 4, advance: 2 });
  assert.deepEqual(g.groups.map((x) => `${x.letter}${x.n}`), ["A4", "B4", "C4", "D4"]);
});

test("open qualifier: the region's unseeded clubs, a knockout to the Open's places; the clubs through, a mail, no prize", () => {
  const state = career({ user: 40 }); // a North American club far down
  const data = T.newData();
  const { log, env } = harness(state);
  const na = state.teams.filter((t) => t.region === "na").map((t) => t.id);
  const pool = na.slice(8); // 12 clubs, the user's among them
  assert.ok(pool.includes(40));
  const t = T.openQualifier(state, data, { key: "2|Open 2", open: "Open 2", openDate: "2026-03-02", teams: pool, through: 4, bestOf: 5, startDate: "2026-02-26", endDate: "2026-02-27", name: "Open 2 Qualifier" });
  assert.ok(t && t.ai && t.openQual.key === "2|Open 2");
  assert.equal(t.cfg.format.type, "qualifier");
  assert.equal(t.invites.length, 12);
  assert.ok(t.invites.every((r) => r.status === "accepted"));
  assert.equal(T.openQualifier(state, data, { key: "x", teams: [1, 2, 3], through: 4 }), null, "too few clubs");
  // played day by day: the user's matches are fixtures of the career
  state.currentDate = "2026-02-25";
  const done = runDays(state, data, env, 4);
  assert.equal(done.length, 1);
  assert.ok(state.fixtures.some((f) => f.rlcEvent && f.rlcEvent.event === t.id && (f.homeId === 40 || f.awayId === 40)));
  const res = data.openQuals["2|Open 2"];
  assert.equal(res.through.length, 4);
  assert.ok(res.through.every((id) => pool.includes(id)));
  assert.equal(log.prizes.length, 0);
  assert.ok(log.mails.some((m) => /Open 2/.test(m.title)));
  // an Open's qualifier is no tournament to win
  assert.ok(!log.memory.some((m) => m.type === "tournament:placings"));
});

test("start: a club that is gone since it said yes does not play, the cup goes on without it", () => {
  const state = career(), data = T.newData();
  const { env } = harness(state);
  const r = T.announce(state, data, { preset: "invitational", size: 8, prize: 20000, format: { type: "de" }, includeOwn: true, startDate: addDays(state.currentDate, 20) }, planCtx(state), env);
  assert.equal(r.ok, true, r.error);
  const t = data.list[0];
  runDays(state, data, env, 19);
  assert.equal(t.status, "announced");
  // the free agent's own team of Road to Pro: taken out of the career when he signed
  const gone = t.invites.find((x) => x.status === "accepted" && x.teamId !== state.userTeamId).teamId;
  state.teams = state.teams.filter((x) => x.id !== gone);
  runDays(state, data, env, 1);
  assert.equal(t.status, "running");
  assert.equal(t.event.field.includes(gone), false);
  assert.ok(t.event.field.length >= 4);
  assert.equal(state.fixtures.some((f) => f.homeId === gone || f.awayId === gone), false);
  runDays(state, data, env, 12);
  assert.ok(!data.list.some((x) => x.id === t.id && x.status === "running"), "it is played to the end");
});
