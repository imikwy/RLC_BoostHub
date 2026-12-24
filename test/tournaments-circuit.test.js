"use strict";

// The season circuit (core/plugins/tournaments/circuit.js): 2026 and 2027 like the real Rocket League years, later
// seasons that rotate, the free weeks kept free, the realistic / advanced switch, and planned events becoming
// tournaments with the right fields. Plan: docs/plans/calendar.md.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../core/plugins/tournaments/circuit");
const T = require("../core/plugins/tournaments/logic");
const E = require("../core/plugins/ewc/engine");

const { addDays, daysBetween } = E.dates;
const overlaps = (a1, a2, b1, b2) => a1 <= b2 && b1 <= a2;

/** the game's own RLCS season of a year, as the game schedules it (dates of the 2026 season, moved by years) */
function gameSeason(year) {
  const y = year - 2026;
  const at = (d) => `${Number(d.slice(0, 4)) + y}${d.slice(4)}`;
  const list = [
    ["Open 1", "2025-11-15", "2025-11-17"],
    ["Open 2", "2026-01-17", "2026-01-19"],
    ["Open 3", "2026-01-31", "2026-02-02"],
    ["Boston Major", "2026-02-20", "2026-02-24"],
    ["Open 4", "2026-03-28", "2026-03-30"],
    ["Open 5", "2026-04-11", "2026-04-13"],
    ["Open 6", "2026-04-25", "2026-04-27"],
    ["Paris Major", "2026-05-21", "2026-05-25"],
    ["RLCS 1v1 Open", "2026-06-13", "2026-06-15"],
    ["RLCS 2v2 Open", "2026-07-11", "2026-07-13"],
    ["Last Chance Qualifier", "2026-08-08", "2026-08-10"],
    ["World Championship", "2026-09-16", "2026-09-21"],
    ["World Cup", "2026-10-07", "2026-10-14"],
  ];
  return list.map(([name, s, e]) => ({ name, startDate: at(s), endDate: at(e) }));
}
function planOf(year, mode, extra) {
  const busy = gameSeason(year);
  return C.plan(Object.assign({ year, mode, region: "eu", to: busy[busy.length - 1].endDate, busy, today: `${year - 1}-10-01`, seed: 7 }, extra || {}));
}
const byKey = (p, series) => p.events.find((e) => e.series === series);

test("circuit 2026: the real RLCS Kick-Off in Copenhagen and third-party events in the gaps", () => {
  const p = planOf(2026, "realistic");
  const ko = byKey(p, "kickoff");
  assert.ok(ko, "the Kick-Off is planned");
  assert.equal(ko.startDate, "2025-12-05");
  assert.equal(ko.endDate, "2025-12-07");
  assert.equal(ko.city, "Copenhagen");
  assert.equal(ko.size, 12);
  assert.equal(ko.tier, "rlcs");
  assert.equal(ko.entry, "qualified");
  // no Club Championship before 2027
  assert.equal(byKey(p, "club-league"), undefined);
  assert.equal(byKey(p, "club-finale"), undefined);
  // the March gap (between the Boston Major and Open 4) and June get events
  assert.ok(p.events.some((e) => e.startDate >= "2026-03-01" && e.endDate <= "2026-03-27"), "something in March");
  assert.ok(p.events.some((e) => e.startDate >= "2026-05-26" && e.endDate <= "2026-06-12"), "something in early June");
  assert.ok(p.events.some((e) => e.tier === "intl" && e.lan), "an international LAN");
  assert.ok(p.events.length >= 6);
});

test("circuit 2027: the new Club Championship (Club Open, Kick-Off London, Club League, Club Finale)", () => {
  const p = planOf(2027, "realistic");
  const open = byKey(p, "club-open");
  const ko = byKey(p, "kickoff");
  const league = byKey(p, "club-league");
  const fin = byKey(p, "club-finale");
  assert.ok(open && ko && league && fin);
  assert.ok(open.startDate >= "2026-11-17" && open.endDate < ko.startDate, "the Club Open comes before the Kick-Off");
  assert.equal(ko.name, "RLCS Kick-Off London");
  assert.equal(ko.startDate, "2026-12-09");
  assert.equal(ko.endDate, "2026-12-13");
  assert.equal(ko.size, 24);
  assert.equal(ko.cfg.format.type, "de");
  // the league: online, January, one match day a week, a final day a week later
  assert.equal(league.lan, false);
  assert.ok(league.startDate.startsWith("2027-01"));
  assert.equal(league.size, 12, "Europe plays with 12 clubs");
  assert.equal(league.matchDays.length, 6);
  for (let i = 1; i < league.matchDays.length; i++) assert.equal(daysBetween(league.matchDays[i - 1], league.matchDays[i]), 7);
  assert.equal(league.cfg.format.type, "groups");
  assert.equal(league.stages[0].days, 35);
  // the finale: a LAN in the USA in March, 16 teams, Swiss and playoffs
  assert.ok(fin.startDate.startsWith("2027-03"));
  assert.equal(fin.size, 16);
  assert.equal(fin.country, "USA");
  assert.equal(fin.cfg.format.type, "swiss");
  assert.ok(fin.startDate > league.endDate);
  // a region with 8 clubs in its league
  const oce = planOf(2027, "realistic", { region: "oce" });
  assert.equal(byKey(oce, "club-league").size, 8);
  assert.equal(byKey(oce, "club-league").matchDays.length, 4);
});

test("circuit: nothing lands on the game's events, the free weeks stay free, nothing overlaps itself", () => {
  for (const year of [2026, 2027, 2028, 2029, 2031]) {
    for (const mode of C.MODES) {
      const p = planOf(year, mode);
      const game = gameSeason(year);
      for (const ev of p.events) {
        const days = ev.matchDays || [ev.startDate];
        const spans = ev.matchDays ? ev.matchDays.map((d) => [d, d]) : [[ev.startDate, ev.endDate]];
        for (const [a, b] of spans) {
          for (const g of game) assert.ok(!overlaps(a, b, g.startDate, g.endDate), `${year} ${mode}: ${ev.name} on ${g.name}`);
          for (const f of p.free) assert.ok(!overlaps(a, b, f.startDate, f.endDate), `${year} ${mode}: ${ev.name} in a free week`);
        }
        for (const other of p.events) {
          if (other === ev) continue;
          const os = other.matchDays ? other.matchDays.map((d) => [d, d]) : [[other.startDate, other.endDate]];
          for (const [a, b] of spans) for (const [c, d] of os) assert.ok(!overlaps(a, b, c, d), `${year} ${mode}: ${ev.name} and ${other.name}`);
        }
        assert.ok(days.length >= 1);
      }
      assert.ok(p.free.length >= 3, `${year} ${mode}: free weeks`);
      for (const f of p.free) {
        assert.equal(C.weekday(f.startDate), 1, "a free week starts on a Monday");
        assert.equal(daysBetween(f.startDate, f.endDate), 6);
      }
    }
  }
});

test("circuit: the switch, advanced is denser and pays more, realistic keeps one free week more", () => {
  for (const year of [2026, 2027, 2030]) {
    const r = planOf(year, "realistic");
    const a = planOf(year, "advanced");
    assert.ok(a.events.length > r.events.length, `${year}: ${a.events.length} > ${r.events.length}`);
    assert.ok(r.free.length >= a.free.length);
    const ko = (p) => byKey(p, "kickoff") || byKey(p, "club-finale");
    assert.ok(ko(a).prize > ko(r).prize);
    assert.equal(r.mode, "realistic");
    assert.equal(a.mode, "advanced");
  }
  // an unknown mode is realistic
  assert.equal(planOf(2026, "whatever").mode, "realistic");
});

test("circuit: later seasons rotate (series, formats, cities) and debut a new series, the same career plans the same", () => {
  const p28 = planOf(2028, "realistic");
  const p29 = planOf(2029, "realistic", { last: p28.series });
  const p30 = planOf(2030, "realistic", { last: p29.series });
  assert.equal(p28.debut, "duo-masters");
  assert.equal(p29.debut, "midseason-invitational");
  assert.equal(p30.debut, "solo-masters");
  assert.ok(p28.series.includes("duo-masters") && p29.series.includes("midseason-invitational"));
  assert.notDeepEqual(p28.series.slice().sort(), p29.series.slice().sort());
  // the Club Championship goes on, its cities move
  assert.notEqual(byKey(p28, "kickoff").city, byKey(p29, "kickoff").city);
  assert.notEqual(byKey(p28, "club-finale").city, byKey(p29, "club-finale").city);
  // every season: an international LAN and a 1v1 or 2v2 event
  for (const p of [p28, p29, p30]) {
    assert.ok(p.events.some((e) => e.tier === "intl"));
    assert.ok(p.events.some((e) => e.teamSize < 3));
  }
  // a series keeps its name and changes its format over the years
  const fmt = (p) => (byKey(p, "summer-invitational") || {}).format;
  const fmts = [planOf(2026, "realistic"), planOf(2027, "realistic"), p29].map(fmt).filter(Boolean);
  assert.ok(new Set(fmts).size >= 2, fmts.join(","));
  assert.deepEqual(planOf(2029, "advanced", { last: p28.series }).events.map((e) => e.key), planOf(2029, "advanced", { last: p28.series }).events.map((e) => e.key));
});

test("circuit: a career opened mid-season plans only what is still ahead", () => {
  const p = planOf(2026, "realistic", { today: "2026-03-02" });
  assert.equal(byKey(p, "kickoff"), undefined, "the Kick-Off is past");
  for (const ev of p.events) assert.ok(ev.startDate >= addDays("2026-03-02", 4), ev.name);
  assert.ok(p.events.length >= 3);
  for (const f of p.free) assert.ok(f.startDate > "2026-03-02");
});

test("circuit: the calendar entries of a plan (planned events, free weeks; a made one goes)", () => {
  const p = planOf(2027, "realistic");
  const cal = C.calendarOf(p, {});
  assert.equal(cal.filter((e) => e.free).length, p.free.length);
  assert.equal(cal.filter((e) => !e.free).length, p.events.length);
  const league = cal.find((e) => e.id.endsWith("club-league"));
  assert.equal(league.tier, "rlcs");
  assert.equal(league.short, "Club League");
  assert.ok(Array.isArray(league.matchDays));
  const made = { [byKey(p, "kickoff").key]: "T1" };
  assert.equal(C.calendarOf(p, made).filter((e) => !e.free).length, p.events.length - 1);
});

// ------------------------------------------------------------------ planned events become tournaments

const REGIONS = { eu: 30, na: 24, mena: 12, sam: 12, oce: 10, apac: 10, ssa: 8 };
function career(opts = {}) {
  const teams = [];
  const players = [];
  const ranking = {};
  let pid = 1;
  let tid = 1;
  let rank = 0;
  // interleave the regions in the world ranking a bit: EU and NA on top
  for (const [r, n] of Object.entries(REGIONS)) {
    for (let i = 0; i < n; i++) {
      const t = { id: tid++, name: `${r.toUpperCase()} ${i + 1}`, abbrev: `${r}${i}`, region: r, playerIds: [], budget: 1000000, followers: 100000 - i * 2000 };
      for (let k = 0; k < 3; k++) {
        players.push({ id: pid, name: `P${pid}`, teamId: t.id, rating: 85 - i - k, form: 0 });
        t.playerIds.push(pid++);
      }
      ranking[t.id] = 1000 - i * 20 - (r === "eu" ? 0 : r === "na" ? 5 : 60) - rank++ * 0.01;
      teams.push(t);
    }
  }
  return { mode: "manager", season: 2, currentDate: opts.date || "2026-11-01", userTeamId: opts.user || 1, regions: Object.keys(REGIONS).map((id) => ({ id, name: id })), teams, players, ranking, events: [], fixtures: opts.fixtures || [], nextId: 1 };
}
const ctxOf = (state, ev, extra) => Object.assign({ cands: T.candidates(state, ev.teamSize), region: "eu", results: {}, partners: C.partners(T.candidates(state, 3)), scale: 1 }, extra || {});

test("circuit: the Kick-Off is the 20 partners and the Club Open winners; a qualified user's club is in, by mail", () => {
  const p = planOf(2027, "realistic");
  const ko = byKey(p, "kickoff");
  const state = career({ user: 1 });
  const data = T.newData();
  const ctx = ctxOf(state, ko);
  const fld = C.fieldOf(ko, ctx);
  assert.equal(fld.list.length, 24);
  for (const id of ctx.partners) assert.ok(fld.list.includes(id));
  // the EU Club Open's winner takes the European place
  const nonPartner = T.candidates(state, 3).find((c) => c.region === "eu" && !ctx.partners.includes(c.id) && c.id !== 30);
  const withOpen = C.fieldOf(ko, Object.assign({}, ctx, { results: { "club-open": [30] } }));
  assert.ok(withOpen.list.includes(30), "the Club Open winner");
  assert.ok(!withOpen.list.includes(nonPartner.id) || nonPartner.id === 30);
  const t = C.instantiate(state, data, ko, ctx);
  assert.ok(t.ai && t.circuit && t.circuit.series === "kickoff");
  const row = t.invites.find((r) => r.teamId === 1);
  assert.equal(row.status, "accepted");
  assert.equal(row.why, "qualified");
  assert.ok(t.invites.every((r) => r.status === "accepted"), "a qualified field needs no answers");
  assert.equal(t.cfg.size, 24);
});

test("circuit: the Club Open asks a club that is no partner; partners do not play it", () => {
  const p = planOf(2027, "realistic");
  const open = byKey(p, "club-open");
  const small = career({ user: 28 }); // EU 28: far from the partners
  const t = C.instantiate(small, T.newData(), open, ctxOf(small, open));
  const row = t.invites.find((r) => r.teamId === 28);
  assert.ok(row && row.userInvite && row.status === "pending", "the sign-up is the user's to answer");
  // the region's non-partners (fewer than 32 in this small career: the field is what signs up)
  const pool = T.candidates(small, 3).filter((c) => c.region === "eu" && !ctxOf(small, open).partners.includes(c.id));
  assert.equal(t.invites.length, Math.min(32, pool.length));
  const top = career({ user: 1 });
  const t2 = C.instantiate(top, T.newData(), open, ctxOf(top, open));
  assert.equal(t2.invites.find((r) => r.teamId === 1), undefined, "a partner skips the Club Open");
  assert.ok(t2.invites.every((r) => r.status === "accepted"));
});

test("circuit: the Club League takes the Club Open's best, the Club Finale the league's places and the other regions' best", () => {
  const p = planOf(2027, "realistic");
  const league = byKey(p, "club-league");
  const fin = byKey(p, "club-finale");
  const state = career({ user: 28 });
  const ctx = ctxOf(state, league, { results: { "club-open": [28, 27, 26, 25] } });
  const lf = C.fieldOf(league, ctx);
  assert.equal(lf.list.length, 12);
  assert.ok(lf.list.includes(28), "the user's club got its place in the Club Open");
  assert.ok(lf.list.every((id) => state.teams.find((t) => t.id === id).region === "eu"));
  const t = C.instantiate(state, T.newData(), league, ctx);
  assert.equal(t.invites.find((r) => r.teamId === 28).status, "accepted");
  // the finale: the league's top four for Europe, quotas for the others
  const ff = C.fieldOf(fin, ctxOf(state, fin, { results: { "club-league": [28, 3, 5, 7, 1, 2] } }));
  assert.equal(ff.list.length, 16);
  assert.deepEqual(ff.list.slice(0, 4), [28, 3, 5, 7]);
  const regionOf = (id) => state.teams.find((t) => t.id === id).region;
  const count = (r) => ff.list.filter((id) => regionOf(id) === r).length;
  assert.equal(count("eu"), 4);
  assert.equal(count("na"), 4);
  assert.equal(count("mena"), 2);
  assert.equal(count("oce"), 1);
});

test("circuit: a cup invites the user's club when it is good enough; a busy club is not asked", () => {
  const p = planOf(2026, "realistic");
  const cup = byKey(p, "winter-cup");
  const state = career({ user: 2, date: "2025-11-20" });
  const t = C.instantiate(state, T.newData(), cup, ctxOf(state, cup));
  const row = t.invites.find((r) => r.teamId === 2);
  assert.ok(row && row.userInvite && row.status === "pending");
  assert.equal(t.invites.length, 16);
  const busy = C.instantiate(state, T.newData(), cup, ctxOf(state, cup, { busyUser: () => true }));
  assert.equal(busy.invites.find((r) => r.teamId === 2), undefined);
  assert.equal(busy.invites.length, 16, "the next club takes the place");
  // answering works like any invitation of another org
  const data = T.newData();
  const t2 = C.instantiate(state, data, cup, ctxOf(state, cup));
  assert.equal(T.answerInvite(state, data, t2.id, false, null).status, "declined");
});

test("circuit: a league stage may run for weeks (the circuit's config), a user's own tournament still may not", () => {
  const league = byKey(planOf(2027, "realistic"), "club-league");
  assert.deepEqual(league.cfg.days, [35, 1]);
  const own = T.normalize({ preset: "custom", size: 8, days: [35] }).cfg;
  assert.deepEqual(own.days, [10]);
  // the engine puts the group rounds one week apart
  const sch = T.schedule(league.cfg, 12);
  assert.equal(sch.stages[0].days, 35);
  assert.equal(sch.days, 36);
});

test("circuit: a club that was closed since is in no field, the next by ranking gets its place", () => {
  const ev = { series: "kickoff", size: 24, field: { kind: "kickoff" } };
  const cands = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, region: ["eu", "na", "sam", "mena"][i % 4], rank: i + 1 }));
  const partners = Array.from({ length: 20 }, (_, i) => i + 1);
  const full = C.fieldOf(ev, { cands, region: "eu", partners, results: { "club-open": [37] } });
  assert.ok(full.list.includes(3) && full.list.includes(37));
  const left = cands.filter((c) => c.id !== 3 && c.id !== 37);
  const fld = C.fieldOf(ev, { cands: left, region: "eu", partners, results: { "club-open": [37] } });
  assert.ok(!fld.list.includes(3), "a partner that is gone");
  assert.ok(!fld.list.includes(37), "a winner that is gone");
  assert.equal(fld.list.length, full.list.length, "the field stays as big");
  assert.equal(new Set(fld.list).size, fld.list.length);
  assert.ok(!fld.reserve.includes(3));
});
