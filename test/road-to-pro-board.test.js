"use strict";
// What the Road to Pro pages show (board.js), the RLCS tables behind it and the reasons people give. The career is the
// made-up one of test/fixtures/road-lab.js: the game's own engine and Rocket League are stand-ins.

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const Board = road("board"), Circuit = road("circuit"), Life = road("life"), Words = road("words"), World = road("world"), Ranks = road("ranks");
const { addDays } = road("logic");
const RankedWorld = require("../core/plugins/ranked/world");

const walk = (x, fn) => {
  if (!x || typeof x !== "object") return;
  fn(x);
  for (const v of Object.values(x)) walk(v, fn);
};
const copy = (x) => JSON.parse(JSON.stringify(x));

/** every plan button on the page is one the rules accept now, and every text has both languages */
function sound(lab, board, where) {
  const s = lab.state(), r = lab.scene();
  const offered = new Set(Life.desk(r, s, World.generateCalendar(r, s.currentDate)).flatMap((x) => x.buttons.map((b) => b.type + "|" + (b.id ?? ""))));
  walk(board, (x) => {
    if (x.action === "plan" && !x.off) {
      assert.equal(x.payload.version, r.life.version, where);
      assert.ok(offered.has(x.payload.type + "|" + (x.payload.id ?? "")), `${where}: the page offers "${x.payload.type} ${x.payload.id ?? ""}", the rules do not`);
    }
    if ("de" in x || "en" in x) {
      assert.equal(typeof x.de, "string", where + JSON.stringify(x));
      assert.equal(typeof x.en, "string", where + JSON.stringify(x));
      for (const t of [x.de, x.en]) assert.doesNotMatch(t, /undefined|null|NaN|\[object|ß/, where);
    }
  });
}

test("Board • only actions the rules take, texts in two languages, and looking changes nothing: day by day over a split", async () => {
  const lab = await Lab.start();
  const seen = { notes: new Set(), unknown: new Set() };
  const look = async (where) => {
    const before = JSON.stringify(lab.scene());
    const v = await lab.view();
    const b = v.scene.board;
    const mid = JSON.stringify(lab.scene());
    Board.build(lab.scene(), lab.state(), lab.data(), v.scene.events, {});
    assert.equal(JSON.stringify(lab.scene()), mid, where + ": building the page data changed the career");
    assert.ok(before.length > 0);
    assert.ok(b.next.length >= 1, where + ": there is always a next step");
    assert.deepEqual(b.next.map((x) => x.level), b.next.map((x) => x.level).sort((x, y) => y - x), "the most pressing first");
    for (const x of b.next) assert.ok(x.act || x.go, `${where}: ${x.id} leads nowhere`);
    sound(lab, b, where);
    for (const n of lab.scene().life.notes) {
      seen.notes.add(n.text);
      if (!Words.known(n.text)) seen.unknown.add(n.text);
    }
    for (const e of v.scene.events) for (const t of [e.status, e.eligibility, e.access?.reason]) if (t && !Words.known(t)) seen.unknown.add(t);
    return b;
  };
  await look("first day");
  lab.advance(3);
  await look("alone");
  // a trial for the third place, from the listing to the answer
  let b = (await lab.view()).scene.board;
  const press = async (x) => {
    const res = await lab.act(x.action, x.payload);
    assert.ok(res.ok, JSON.stringify([x, res]));
    return look(x.payload.type);
  };
  b = await press(b.market.roles[1]);
  for (let i = 0; i < 8 && !b.market.people.length; i++) { lab.advance(); b = await look("market"); }
  assert.ok(b.market.people.length, "somebody answers a listing within a week");
  for (let i = 0; i < 25 && !b.tryout; i++) {
    // somebody far above you joins without a tryout, so this one asks people around the own rating
    const members = (await lab.view()).scene.members;
    const near = (x) => Math.abs(members.find((m) => m.name === x.name).mmr2 - lab.scene().mmr2) < 90;
    const who = b.market.people.find((x) => !x.blocked && near(x));
    if (who) assert.ok((await lab.act("discord", { type: "dm", to: who.name, action: "recruit", text: "hey" })).ok);
    lab.advance();
    b = await look("asked " + i);
  }
  assert.ok(b.tryout && b.tryout.choices.length === 5, "five ways to choose from");
  b = await press(b.tryout.choices.find((x) => x.payload.how === "sim" && x.payload.what === "ranked"));
  while (b.tryout && !b.tryout.done) b = await press(b.tryout.actions[0]);
  assert.equal(b.tryout.games.length, 3);
  b = await press(b.tryout.actions.find((x) => x.payload.choice === "accept"));
  assert.equal(b.team.size, 2);
  Lab.team(lab);
  lab.advance(2);
  b = await look("team of three");
  assert.equal(b.team.size, 3);
  assert.equal(b.team.mates.length, 2);
  for (const type of ["role", "practice", "rest", "captain", "book"]) {
    const all = [...b.today.actions, ...b.team.mates.flatMap((m) => m.actions)];
    b = await press(all.find((x) => x.payload.type === type && !x.off));
  }
  lab.scene().officialTeam = true;
  for (let d = 0; d < 60; d++) {
    const v = await lab.view();
    for (const en of Object.values(lab.scene().entries)) {
      if (en.event.start > v.date) continue;
      for (let i = 0; lab.scene().entries[en.event.id] && i < 12; i++) {
        const cur = lab.scene().entries[en.event.id];
        const x = await lab.act("cup", { type: "play", eventId: en.event.id, how: "sim", round: cur.rounds.length, stageIdx: cur.stageIdx });
        if (!x.ok) break;
      }
    }
    lab.advance();
    if (d % 3 === 0) b = await look("day " + d);
  }
  assert.ok(seen.notes.size > 8, "the run wrote a chronicle");
  assert.deepEqual([...seen.unknown], [], "every line has its German");
  lab.stop();
});

test("Board • a cup on its last day comes first, and a full match day warns before one more series", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(2);
  const r = lab.scene(), s = lab.state();
  r.officialTeam = true;
  for (let i = 0; i < 60 && !Object.values(r.entries).some((e) => e.event.start <= s.currentDate); i++) lab.advance();
  const en = Object.values(r.entries).find((e) => e.event.start <= s.currentDate);
  let b = (await lab.view()).scene.board;
  assert.equal(b.next[0].id, "play:" + en.event.id);
  assert.equal(b.next[0].go.event, en.event.id);
  r.life.energy = 50;
  b = (await lab.view()).scene.board;
  assert.match(b.today.risk.en, new RegExp(en.event.title.replace(/[^\w ]/g, ".")));
  assert.match(b.today.risk.en, /36 energy|43 energy/);
  r.life.energy = 100;
  assert.equal((await lab.view()).scene.board.today.risk, null, "rested, one series is no problem");
  while (s.currentDate < en.event.end) s.currentDate = r.day = addDays(s.currentDate, 1);
  b = (await lab.view()).scene.board;
  assert.match(b.next[0].text.en, /last day/);
  assert.equal(b.mine[0].lastDay, true);
  lab.stop();
});

// ------------------------------------------------------------------ RLCS tables

/** three played Opens of split 1: [key, region, points per event, core] */
function played(rows, kind = "open", mode = 3) {
  const r = { region: "EU", since: "2026-10-01", circuit: {} };
  const events = Circuit.path(r, 1).filter((x) => x.kind === kind && x.mode === mode && (mode !== 3 || x.split === 1));
  events.forEach((e, i) => {
    r.circuit["e" + i] = {
      season: 1, mode, kind, split: e.split || undefined, index: e.index, title: e.title, winner: "x",
      points: rows.filter((x) => x[2][i] != null).map(([key, region, pts, core]) => ({ key, name: key, region, place: pts[i] === 15 ? 1 : 9, points: pts[i], core: Array.isArray(core?.[0]) ? core[i] : core || [1] })),
    };
  });
  return r;
}
const major = { kind: "major", mode: 3, split: 1, season: 1, tier: "S" };

test("Board • one point decides about the Major, and table, line and entry say the same", () => {
  const others = ["NA", "SAM", "MENA", "APAC", "OCE", "SSA"].flatMap((reg) => [1, 2, 3, 4, 5].map((n) => [reg + n, reg, [18, 18, 18 - n]]));
  const build = (mine) => played([["a", "EU", [15, 10, 10]], ["b", "EU", [10, 7, 7]], ["c", "EU", [7, 7, 7]], ["d", "EU", [7, 7, 5]], ["f", "EU", [5, 5, 5]], ["g", "EU", [5, 5, 3]], ["user", "EU", mine, [7, 8]], ...others]);
  for (const [mine, inside, gap] of [[[7, 5, 5], true, 0], [[7, 5, 2], false, -1]]) {
    // Europe has five places: a, b, c, d and the next one
    const r = build(mine);
    const t = Circuit.table(r, major);
    assert.equal(t.final, true);
    assert.equal(t.rows.filter((x) => x.how === "direct" && x.region === "EU").length, 5);
    assert.equal(t.rows.filter((x) => x.how).length, 16);
    assert.equal(Circuit.qualified(r, major) === "", inside, JSON.stringify(mine));
    assert.equal(Boolean(t.me.how), inside);
    assert.equal(t.gap, gap);
    assert.equal(t.me.parts.reduce((n, x) => n + x.points, 0), t.me.points, "the sum is the sum of its three events");
  }
});

test("Board • the Major waits for all three Opens, and other events give no points", () => {
  const r = played([["user", "EU", [15, 15, 15], [7, 8]], ["b", "EU", [10, 10, 10]]]);
  delete r.circuit.e2;
  assert.match(Circuit.qualified(r, major), /all three/);
  assert.equal(Circuit.table(r, major).left, 1);
  r.circuit.cup = { season: 1, mode: 3, kind: "qualifier", title: "EWC", points: [{ key: "user", name: "user", region: "EU", place: 1, points: 24, core: [7, 8] }] };
  r.circuit.open = { season: 1, mode: 2, kind: "open", title: "2v2", points: [{ key: "user", name: "user", region: "EU", place: 1, points: 24, core: [7] }] };
  assert.equal(Circuit.table(r, major).me.points, 30, "EWC and the 2v2 Open are their own way");
  assert.equal(Circuit.table(r, { kind: "worlds", mode: 3, season: 1 }).me.points, 30, "Worlds 3v3 counts the season");
  assert.equal(Circuit.table(r, { kind: "worlds", mode: 2, season: 1 }).me.how, "direct", "Worlds 2v2 comes from the 2v2 Open");
});

test("Board • points stay with one mate of the core, step by step, and are gone with two new ones", () => {
  const rows = (cores) => played([["user", "EU", [12, 12, 12], cores]]);
  assert.equal(Circuit.table(rows([[7, 8], [8, 9], [9, 10]]), major).me.points, 36, "one of the two stays each time");
  assert.equal(Circuit.table(rows([[7, 8], [9, 10], [9, 10]]), major).me.points, 24, "a new pair starts again");
});

// ------------------------------------------------------------------ why people play, stop and say yes

test("Board • a ranked evening has a goal and an end with a reason", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(20);
  const all = Object.values(lab.scene().mateStats).flatMap((x) => x.sessions || []).filter((x) => x.unit === "MMR" && x.goal);
  assert.ok(all.length >= 10, "sessions carry their goal: " + all.length);
  const ends = new Set(all.map((x) => x.end));
  for (const x of all) {
    assert.ok(["top100", "climb", "team", "trial"].includes(x.goal), x.goal);
    assert.ok(["goal", "losses", "games", "time"].includes(x.end), x.end);
  }
  assert.ok(ends.size >= 2, [...ends].join());
  const row = Board.session(all[0]);
  assert.ok(row.why.de && row.why.en);
  assert.equal(row.unit, "MMR");
  lab.stop();
});

test("Board • a mate prepares for the cup in its mode on the days before, and only then", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(2);
  const r = lab.scene(), s = lab.state();
  r.officialTeam = true;
  for (let i = 0; i < 25 && !Object.values(r.entries).some((x) => x.event.mode === 3); i++) lab.advance();
  const en = Object.values(r.entries).find((x) => x.event.mode === 3);
  const id = s.players.find((p) => p.name === "mirow").id;
  const far = lab.road.wants({ ...s, currentDate: addDays(en.event.start, -20) });
  assert.notEqual(far.get(id)?.goal, "team");
  const near = lab.road.wants({ ...s, currentDate: addDays(en.event.start, -1) });
  assert.equal(near.get(id)?.goal, "team");
  assert.equal(near.get(id)?.focus, 3);
  lab.stop();
});

test("Board • the answer to a trial has the reason that decided it", () => {
  const people = { slot: ["Morning", "Climb in duels", ["W", "W"]], goal: ["Evening", "Top 100 in doubles", ["W", "L", "L"]], won: ["Evening", "Climb in duels", ["W", "L", "L"]], role: ["Evening", "Climb in duels", ["L", "L", "L"]], lost: ["Evening", "Climb in duels", ["L"]] };
  for (const [why, [slot, goal, results]] of Object.entries(people)) {
    const r = { day: "2026-11-01", since: "2026-10-01", stack: [], contacts: [], entries: {}, archive: [], mmr: 1500, standing: { buzz: 0 }, club: null };
    const l = Life.init(r);
    l.listing = { role: "Support", slot: "Evening", until: "2026-11-05" };
    l.review = { person: { name: "tab", role: "Support", slot, goal, mmr: 1500 }, results: results.slice(), until: "2026-11-05" };
    const x = Life.decide(r, { players: [], teams: [], fixtures: [] }, [], { type: "ask", version: l.version });
    assert.ok(x.ok, JSON.stringify(x));
    assert.equal(l.review.why, why);
    assert.equal(l.review.answer, ["won", "role"].includes(why) ? "Interested" : "Declined");
  }
});

// ------------------------------------------------------------------ moments, releases, club and back

test("Board • moments stand on results in the save, stay after the split, and repeat nothing", () => {
  const cup = (n, date, more) => ({ eventId: "c" + n, title: "Cup " + n, tier: "D", mode: 3, date, won: false, money: 0, rounds: [], ...more });
  const r = { since: "2026-10-01", day: "2026-12-01", name: "nova", stack: [], contacts: [], entries: {}, six: {}, rlcsTags: [], archive: [] };
  const d = { history: [] };
  Life.init(r);
  const range = ["2026-10-01", "2027-02-24"]; // split 1 ends with Major 1
  assert.deepEqual(Board.moments(r, d, ...range), [], "no result, no story");
  r.archive = [cup(1, "2026-10-20", { won: true, money: 300 }), cup(2, "2026-11-02"), cup(3, "2026-11-10", { result: { points: { place: 4 } }, tier: "A" }), cup(4, "2026-11-12", { won: true, tier: "G" }), cup(5, "2026-11-20", { rounds: [{ won: true, org: true, opponent: "Kestrel", score: "4-1" }] })];
  const m = Board.moments(r, d, ...range);
  assert.equal(m.length, 3);
  assert.ok(m.every((x) => r.archive.some((a) => a.eventId === x.ref.run)), "each one opens its cup");
  assert.ok(!m.some((x) => x.ref.run === "c2"), "a lost cup without a story is none");
  Board.closeSplit(r, d, "2026-12-01");
  Board.closeSplit(r, d, range[1]);
  r.archive = [];
  assert.equal(r.life.chapters.length, 1);
  assert.deepEqual(r.life.chapters[0].items, m, "kept although the archive has forgotten the cups");
  Board.closeSplit(r, d, addDays(range[1], 4));
  assert.equal(r.life.chapters.length, 1);
});

test("Board • a release counts for one cup and one club, and entries close with the first match", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(2);
  const r = lab.scene(), s = lab.state();
  const mate = s.players.find((p) => p.name === "tessel"), club = s.teams.find((t) => t.name === "Kestrel"), other = s.teams.find((t) => t.name === "Lantern");
  mate.teamId = club.id;
  club.playerIds.push(mate.id);
  let b = (await lab.view()).scene.board;
  const threes = new Set(World.generateCalendar(r, s.currentDate).filter((x) => x.mode === 3).map((x) => x.id));
  const release = b.team.mates.find((m) => m.name === "tessel").releases.find((x) => x.ask && threes.has(x.id));
  assert.ok((await lab.act("plan", release.ask.payload)).ok);
  const cal = World.generateCalendar(r, s.currentDate);
  const e = cal.find((x) => x.id === release.id);
  assert.ok(road("career").lineup(s, r, e), "released for this one");
  assert.equal(road("career").lineup(s, r, cal.find((x) => x.mode === e.mode && x.id !== e.id)), null, "not for the next");
  mate.teamId = other.id;
  assert.equal(road("career").lineup(s, r, e), null, "the new club has not released anybody");
  mate.teamId = club.id;
  r.day = addDays(e.start, 1);
  assert.match(World.checkEligibility(r, e), /^Entries closed on /);
  lab.stop();
});

test("Board • signing and coming back: entries, team and offers follow the contract", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(3);
  const r = lab.scene(), s = lab.state(), d = lab.data();
  const kestrel = s.teams.find((t) => t.name === "Kestrel");
  d.offer = { id: 900, clubId: kestrel.id, club: "Kestrel", role: "squad", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr: 72 };
  let b = (await lab.view()).scene.board;
  assert.deepEqual(b.offers.map((x) => x.id).filter((x) => ["club", "stay"].includes(x)), ["club", "stay"], "the offer stands next to staying free");
  assert.ok(b.next.some((x) => x.id === "offer"));
  assert.ok((await lab.act("sign")).ok);
  lab.advance(2);
  let v = await lab.view();
  b = v.scene.board;
  assert.equal(b.club.name, "Kestrel");
  assert.equal(b.market, null, "no team search with a contract");
  assert.equal(b.offers.length, 0);
  assert.ok(b.club.why.en && b.club.mates.length >= 3);
  sound(lab, b, "club");
  const me = s.players.find((p) => p.id === s.userPlayerId);
  assert.ok(v.scene.events.filter((e) => e.filter === "Orgless" || e.orgless).every((e) => e.state.code !== "open"));
  // the contract ends: a free agent again, with the save's career untouched
  assert.equal((await lab.act("goFree")).ok, false, "nobody walks out of a running contract");
  lab.advance(4);
  const kept = JSON.stringify([r.archive, r.circuit || {}, r.contacts, r.friends, r.six.points, r.mmr2, r.since]);
  s.freeAgency = { from: kestrel.id, on: s.currentDate, listed: false, offers: [] }; // what the game writes when a contract is up
  assert.ok((await lab.act("goFree")).ok);
  assert.equal(JSON.stringify([r.archive, r.circuit || {}, r.contacts, r.friends, r.six.points, r.mmr2, r.since]), kept, "the career goes on, it does not start again");
  assert.equal(lab.scene(), r);
  assert.ok(!kestrel.playerIds.includes(me.id) && s.freeAgency === null && lab.road.onRoad(s));
  lab.advance(2);
  v = await lab.view();
  assert.ok(v.scene, "the page is still there");
  assert.equal(v.scene.board.club, null, "no club page without a club");
  assert.ok(v.scene.board.market, "the team search is back");
  sound(lab, v.scene.board, "free again");
  assert.equal(r.life.notes.filter((n) => n.text === "Back on the free agent market").length, 1);
  Lab.team(lab, ["okapi", "brisk"]);
  lab.advance(2);
  b = (await lab.view()).scene.board;
  assert.equal(b.team.size, 3, "a new team can form at once");
  lab.stop();
});

test("Board • page data stays small, and the window gets the same rank names and team mates back", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.scene().teamName = "Night Shift";
  lab.advance(2);
  const v = copy(await lab.view());
  assert.ok(JSON.stringify(v).length < 1_300_000, "size " + JSON.stringify(v).length);
  for (const k of ["world", "life", "circuit"]) assert.equal(v.scene[k], undefined);
  const list = Ranks.grow(v.scene.members, { name: "nova", mmr: 1540, stackName: "Night Shift" });
  const mate = list.find((m) => m.name === "mirow");
  assert.equal(mate.rank2Short, Ranks.rankInfo(mate.mmr2, 2).short);
  assert.deepEqual(mate.teamRoster.map((x) => x.name).sort(), ["mirow", "nova", "tessel"]);
  const pro = list.find((m) => m.pro && m.club);
  assert.ok(pro.teamRoster.some((x) => x.name === pro.name) || pro.teamRoster.length === 5);
  assert.ok(RankedWorld, "ranked loads next to it");
  lab.stop();
});

test("Board • a cup that starts on the day of another one is not offered", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(2);
  const r = lab.scene();
  const v = await lab.view();
  const [a, b] = v.scene.events.filter((e) => e.state.code === "open" && !e.eligibility && !e.kind && e.mode !== 2);
  b.start = a.start;
  r.entries[a.id] = { event: a, roster: [], rounds: [], stageIdx: 0 };
  const s = World.entryState(r, b);
  assert.equal(s.code, "blocked");
  assert.ok(s.why.includes(a.title), s.why);
  assert.ok(Words.known(s.why), "with German words");
  delete r.entries[a.id];
  assert.equal(World.entryState(r, b).code, "open");
  lab.stop();
});
