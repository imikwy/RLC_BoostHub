const test = require("node:test");
const assert = require("node:assert/strict");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const C = road("career"),
  S = road("sixmans"),
  W = road("world"),
  L = road("logic"),
  St = road("standing");
const date = "2026-10-01";
const pool = Array.from({ length: 60 }, (_, i) => ({ name: "n" + i, mmr: 1450 + i, sixRank: "C", playerId: i + 1 }));
test("Road 3 • six players share a result and a fresh division starts empty", () => {
  const s = S.createSixMansState(1500, date);
  S.queueLobby(s, pool, { name: "me" }, date);
  S.resolveLobby(s, { won: true, date });
  const rows = S.buildLeaderboard(s, pool, "me");
  assert.equal(rows.length, 6);
  for (const key of ["wins", "losses"])
    assert.equal(
      rows.reduce((n, r) => n + r[key], 0),
      3,
    );
  for (let i = 1; i < 6; i++) {
    S.queueLobby(s, pool, { name: "me" }, date + i);
    S.resolveLobby(s, { won: true, date });
  }
  assert.equal(s.rank, "B");
  assert.equal(s.wins, 0);
  S.checkMonthlyReset(s, "2026-11-01", pool, "me");
  assert.equal(s.rank, "B");
  assert.equal(St.buildScoutEvaluations({ six: s, mmr: 1500 }, []).length, 3);
});
test("Road 3 • roster and reward guards", () => {
  const state = {
    players: [
      { name: "A", teamId: 1, id: 2 },
      { name: "B", teamId: 2, id: 3 },
    ],
    teams: [{ id: 1 }, { id: 2, playerIds: [3] }],
    userTeamId: 1,
  };
  const r = { stack: ["A", "B"], six: S.createSixMansState(), contacts: [], archive: [] };
  C.migrate(r);
  assert.equal(C.buyout(state, r), null);
  assert.equal(C.lineup(state, r, { mode: 3 }), null);
  r.completed.a = date;
  assert(C.closed(r, { id: "a" }));
  const snap = JSON.stringify(r);
  C.migrate(r);
  assert.equal(JSON.stringify(r), snap);
});
test("Road 3 • daily six results deterministic and counted once", () => {
  const s = S.createSixMansState(1500, date);
  S.dailyBotTick(s, pool, date);
  assert(s.results.length);
  const copy = JSON.stringify(s);
  S.dailyBotTick(s, pool, date);
  assert.equal(JSON.stringify(s), copy);
  const next = S.createSixMansState(1500, date);
  S.dailyBotTick(next, pool, date);
  assert.deepEqual(next, s);
});
const Cup = road("circuit");
test("Road 3 • six Opens, two Majors, LCQ, Worlds, solo and duo Opens, EWC: all of it in one season", () => {
  const r = { region: "EU", since: date, world: {}, mmr: 2100, teamName: "Test", stack: ["a", "b"], day: date };
  W.tickWorld(r, { teams: [], players: [] }, () => {});
  const events = [];
  for (let i = 0; i < 364; i++) {
    const day = L.addDays(date, i);
    for (const e of W.generateCalendar(r, day).filter((e) => e.start === day)) {
      assert(W.generateCalendar(r, L.addDays(day, 1)).some((x) => x.id === e.id));
      if (!e.kind) continue;
      events.push(e.kind);
      r.day = day;
      if (e.tier === "S") assert.equal(Cup.qualified(r, e), "", e.name);
      if (e.kind === "lcq") assert.match(Cup.qualified(r, e), /Already qualified/);
      const t = Cup.start(r, e, [{ id: 2 }, { id: 3 }]);
      let n = 0;
      if (e.kind === "lcq") continue; // a team with these points is in already
      while (Cup.next(t, e, true)) assert(++n < 14);
      const result = Cup.finish(r, e, t);
      assert.equal(result.points.place, 1);
      assert.equal(result.champion, "Test");
      assert.equal(Cup.finish(r, e, t), undefined);
    }
  }
  assert.equal(events.filter((x) => x === "open").length, 8, "six 3v3 Opens, one 1v1, one 2v2");
  assert.equal(events.filter((x) => x === "lcq").length, 1);
  assert.equal(events.filter((x) => x === "major").length, 2);
  assert.equal(events.filter((x) => x === "worlds").length, 3);
  assert(Cup.qualified(r, { tier: "S", kind: "major", mode: 3, season: 2, split: 1 }));
});
test("Road 3 • the open bracket forgives one loss, the Swiss stage two", () => {
  const e = { id: "cup", tier: "A", region: "EU", kind: "open", index: 1, split: 1, season: 1, mode: 3, stages: Cup.stagesOf({ kind: "open", mode: 3 }), bestOf: 5, bestOfFinals: 7 };
  const r = { world: {}, name: "Test" };
  const t = Cup.start(r, e, []);
  assert.equal(Cup.where(t, e).label, "Open Bracket");
  assert.equal(Cup.next(t, e, false).stageIdx, 0);
  assert.equal(Cup.next(t, e, true).stageIdx, 0);
  assert.equal(Cup.next(t, e, true).stageIdx, 1);
  assert.equal(Cup.next(t, e, false).stageIdx, 1);
  assert.equal(Cup.next(t, e, false).label, "Swiss Stage");
  assert.equal(Cup.next(t, e, false), null);
  assert.notEqual(Cup.finish(r, e, t).champion, "Test");
});
const Life = road("life");
test("Road 3 • choices consume slots once and a sponsor pays once", () => {
  const r = { day: date, region: "EU", name: "Me", stack: [], contacts: [], entries: {}, cash: 0, archive: [] };
  const state = { players: [], teams: [] };
  Life.init(r);
  const q = { type: "practice", version: 0 };
  assert(Life.decide(r, state, [], q).ok);
  assert(!Life.decide(r, state, [], q).ok);
  const entry = { event: { id: "event", title: "Test", tier: "D", mode: 3 }, rounds: [] };
  r.orgSigned = { level: "entry", bonus: 350, date, id: "a" };
  Life.finish(r, entry, true, 1);
  Life.finish(r, entry, true, 1);
  assert.equal(r.cash, 350);
  assert.equal(r.life.ledger.length, 1);
});
test("Road 3 • borrowed player has a time limited permit, no club transfer", () => {
  const r = { day: date, stack: ["A", "B"], contacts: [], entries: {}, archive: [], region: "EU" };
  const state = {
    players: [
      { id: 2, name: "A", teamId: 1 },
      { id: 3, name: "B", teamId: 2 },
    ],
    teams: [{ id: 1 }, { id: 2, name: "Test" }],
    userTeamId: 1,
    fixtures: [],
  };
  const e = { id: "cup", mode: 3, start: date, end: date };
  assert(Life.decide(r, state, [e], { type: "permit", id: "cup|3", version: 0 }).ok);
  assert.equal(C.lineup(state, r, e).length, 2);
  assert.equal(C.lineup(state, r, { ...e, id: "other" }), null);
  assert.equal(state.players[1].teamId, 2);
});
test("Road 3 • draft preserves identities and cannot redraft", () => {
  const s = S.createSixMansState(1500, date),
    l = S.queueLobby(s, pool, { name: "me" }, date);
  const names = () => [...l.blue, ...l.orange].map((x) => x.name).sort();
  const before = names(),
    pick = l.orange.find((p) => p.name !== l.captain);
  assert(S.draft(l, l.id, pick.name));
  assert.equal(l.blue[1].name, pick.name);
  assert.deepEqual(names(), before);
  assert(!S.draft(l, l.id, pick.name));
});
test("Road 3 • no cross-rank or artificial MMR, repeatable series and mid-series reload", () => {
  const s = S.createSixMansState(1500, date);
  const wrong = pool.map((p) => ({ ...p, sixRank: "D" }));
  const l = S.queueLobby(s, wrong, { name: "me" }, date);
  assert(!l.orange.some((x) => x.name.startsWith("n")));
  l.resume = { homeWins: 2, awayWins: 1 };
  assert.equal(S.checkMonthlyReset(s, "2026-11-01", pool, "me"), null);
  const a = S.simulateLobby(JSON.parse(JSON.stringify(s)), 1, date, date);
  const b = S.simulateLobby(s, 1, date, date);
  assert.deepEqual(a, b);
  assert(+a.score[0] >= 2 && +a.score[2] >= 1);
});
test("Road 3 • recognition, org restrictions, expired entries and no growth on four losses", () => {
  const r = {
    standing: { level: 5 },
    day: date,
    stack: ["A", "B"],
    archive: [],
    entries: {},
    completed: {},
    orgSigned: { name: "Test" },
  };
  assert(W.checkEligibility(r, { id: 1, tier: "G", filter: "Orgless", mode: 3 }));
  assert.equal(W.checkEligibility(r, { id: 2, tier: "C", mode: 3 }), "");
  for (let i = 0; i < 4; i++) W.growSeries(r, { id: i, tier: "G", name: "cup", prize: 50 }, false);
  assert.equal(r.series.cup.tier, "G");
  r.entries.a = { event: { id: "a", end: date }, rounds: [] };
  C.expire(r, L.addDays(date, 1));
  assert(!r.entries.a);
  assert.equal(r.archive.length, 1);
  C.expire(r, L.addDays(date, 1));
  assert.equal(r.archive.length, 1);
});
test("Road 3 • real rank drives scouting and archived games unlock permanently", () => {
  const r = { since: date, mmr: 1450, six: { rank: "E", totalPlayed: 3 } };
  const e = St.evaluateForClub(r, 1, []).ovr;
  r.six.rank = "S";
  assert.equal(St.evaluateForClub(r, 1, []).ovr, e + 6);
  assert.equal(St.buildScoutEvaluations(r, []).length, 3);
  assert(!St.setSpeedMultipliers(St.createPacing("fast"), { mmrMultiplier: 2 }).ok);
});
test("Road 3 • W L W is one win in a row and keeps the original player ID", () => {
  const r = { contacts: [], stack: [], day: date };
  for (const won of [true, false, true])
    road("discord").onMatchDiscover(r, { won, teammateName: "friend", teammateMmr: 1629, playerId: 243 });
  assert.equal(r.contacts[0].mmr, 1629);
  assert.equal(r.contacts[0].winsWith, 1);
  assert.equal(r.contacts[0].playerId, 243);
});
test("Road 3 • stale sponsorship cannot sign or credit a different offer", () => {
  const r = { orgPickupOffers: [{ id: "A", grant: 100 }], cash: 0 };
  assert(!road("discord").handleAction(r, { type: "acceptOrgOffer", offerId: "B" }).ok);
  assert.equal(r.cash, 0);
});
test("Road 3 • points are separate by split, championship and roster", () => {
  const r = { circuit: {} },
    e = { kind: "major", tier: "S", season: 1, split: 1, mode: 3 };
  for (let i = 0; i < 3; i++)
    r.circuit[i] = {
      ...e,
      kind: "open",
      index: i + 1,
      points: [{ key: "user", core: i === 2 ? [3, 4] : [1, 2], points: 24, region: "EU", place: 1 }],
    };
  assert.equal(Cup.standings(r, e)[0].points, 24);
  assert.equal(Cup.standings(r, { ...e, split: 2 }).length, 0);
  assert.equal(Cup.standings(r, { ...e, kind: "worlds" })[0].points, 24, "the same points count for the season");
  assert.equal(Cup.standings(r, { ...e, kind: "worlds", mode: 2 }).length, 0);
});

test("Road 3 • draft cancellation holds queue priority, stale cancel and substitution after start refused",()=>{
 const s=S.createSixMansState(1500,date),u={name:"me",day:date};
 const ids=l=>[...l.blue,...l.orange].map(p=>p.name).sort();
 const a=S.queueLobby(s,pool,u,date);
 assert(S.leave(s,a.id,date));
 const b=S.queueLobby(s,pool,u,"next");
 assert.deepEqual(ids(a),ids(b));
 assert(!S.leave(s,a.id,date));
 b.resume={homeWins:1,awayWins:0};
 assert(!S.leave(s,b.id,date));
 assert(!S.draft(b,b.id,b.blue[1].name));
});
test("Road 3 • changing pool order leaves bot matches identical",()=>{
 const a=S.createSixMansState(1500,date),b=structuredClone(a);
 S.dailyBotTick(a,pool,date);
 S.dailyBotTick(b,[...pool].reverse(),date);
 assert.deepEqual(a,b);
});
test("Road 3 • every competitor in 7 regions gets the same placement points; no early Major",()=>{
 const e={id:"reg",kind:"open",index:1,season:1,split:1,mode:3,tier:"A",region:"EU",stages:Cup.stagesOf({kind:"open",mode:3})};
 const r={world:{},mmr:1450,name:"me"};
 const t=Cup.start(r,e,[{id:2},{id:3}]);
 while(Cup.next(t,e,false));
 Cup.finish(r,e,t);
 const points=r.circuit.reg.points;
 assert.equal(points.length,7*16+1,"the scorers of seven regions, and you");
 for(const reg of ["EU","NA","SAM","MENA","OCE","APAC","SSA"]) assert.deepEqual(points.filter(x=>x.region===reg&&x.place<=16).map(x=>x.points).sort((a,b)=>b-a),[15,10,7,7,5,5,3,3,2,2,2,2,1,1,1,1]);
 assert.equal(points.find(x=>x.key==="user").points,0);
 assert(Cup.qualified(r,{...e,kind:"major",tier:"S"}));
});
test("Road 3 • practice is private, next-day booking survives reload, trust changes once on missed session",()=>{
 let r={day:date,region:"EU",name:"Me",stack:["Al"],contacts:[],entries:{},archive:[],chem:40};
 const state={players:[{id:5,name:"Al",teamId:1}],teams:[{id:1}],userTeamId:1};
 assert(Life.decide(r,state,[],{type:"practice",version:0}).ok);
 assert.equal(r.life.links.p5.played,0);
 assert(Life.decide(r,state,[],{type:"book",id:"Al",version:1}).ok);
 r=JSON.parse(JSON.stringify(r));r.day=L.addDays(date,1); Life.day(r,state,[],[]);
 const trust=r.life.links.p5.trust;
 assert.equal(r.life.arrangement.name,"Al");
 r.day=L.addDays(date,2); Life.day(r,state,[],[]); Life.day(r,state,[],[]);
 assert.equal(r.life.links.p5.trust,trust-12);
});
test("Road 3 • permit is specific to the parent and cannot overlap a second cup",()=>{
 const r={day:date,stack:["X"],contacts:[],entries:{},archive:[],region:"EU"};
 const state={players:[{id:8,name:"X",teamId:2}],teams:[{id:1},{id:2}],userTeamId:1,fixtures:[]};
 const ev=["a","b"].map(id=>({id,mode:2,start:date,end:date}));
 assert(Life.decide(r,state,ev,{type:"permit",id:"a|8",version:0}).ok);
 assert(!Life.decide(r,state,ev,{type:"permit",id:"b|8",version:1}).ok);
 state.players[0].teamId=3;
 assert.equal(C.lineup(state,r,ev[0]),null);
});

