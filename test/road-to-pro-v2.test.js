"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const Standing = require("../core/plugins/road-to-pro/standing");
const World = require("../core/plugins/road-to-pro/world");
const SixMans = require("../core/plugins/road-to-pro/sixmans");
const Discord = require("../core/plugins/road-to-pro/discord");
const registerRoad = require("../core/plugins/road-to-pro/main");

test("Evaluated Rating: realistic peer anchoring vs pros & semi-pros + no 72 cap when proven", () => {
  const peers = [
    { id: 1, rating: 83, mmr: 2200 },
    { id: 2, rating: 82, mmr: 2220 },
    { id: 3, rating: 70, mmr: 2210 },
  ];
  // Unproven 2250 MMR player evaluates realistically near semi-pro (~65–75 OVR), below 82-83 OVR RLCS pros
  const unproven = Standing.evaluateForClub({ since: "2026-10-01", mmr2: 2250, sixRank: "A", gWins: 1, consistency: 1, provenTier: 0 }, "club-1", peers);
  assert.ok(unproven.ovr >= 63 && unproven.ovr <= 77, `Expected realistic unproven OVR 63..77, got ${unproven.ovr}`);
  assert.ok(unproven.ovr < 82, "Unproven ranked player must not overtake established 82-83 OVR RLCS pros");

  // Proven RLCS player (provenTier: 4) is NOT hard-capped at 72
  const proven = Standing.evaluateForClub({ since: "2026-10-01", mmr2: 2250, sixRank: "S", gWins: 4, consistency: 2, provenTier: 4 }, "club-1", peers);
  assert.ok(proven.ovr >= 78, `Proven RLCS player should exceed 78 OVR, got ${proven.ovr}`);
});

test("Scene Standing: layer-gated ceiling, Peak Legacy decay, and Ranked Demon exception", () => {
  const st = Standing.createStanding();
  for (let i = 0; i < 12; i++) Standing.gainStanding(st, { layer: "grassroots", points: 30, currentDate: "2026-10-10" });
  assert.equal(st.level, 3, "Farming Grassroots must cap at level 3 (Grassroots Name)");

  Standing.gainStanding(st, { layer: "d_tier", points: 100, currentDate: "2026-10-15" });
  assert.ok(st.level >= 4, "D-Tier unlocks Bubble Prospect+");

  const elite = { level: 8, peakLegacy: 8, points: 900, form: 62, buzz: 40, lastCompetitiveDate: "2026-10-01", formTag: "" };
  Standing.applyDailyDecay(elite, { currentDate: "2026-11-10", age: 19, rankedRegionRank: 250, hasClub: false });
  assert.equal(elite.peakLegacy, 8);
  assert.equal(elite.formTag, "Rusty / Needs Team");

  const oldElite = { level: 8, peakLegacy: 8, points: 900, form: 55, buzz: 40, lastCompetitiveDate: "2026-10-01", formTag: "" };
  Standing.applyDailyDecay(oldElite, { currentDate: "2026-11-15", age: 25, rankedRegionRank: 300, hasClub: false });
  assert.equal(oldElite.formTag, "Washed?");

  const demon = { level: 8, peakLegacy: 8, points: 900, form: 55, buzz: 40, lastCompetitiveDate: "2026-10-01", formTag: "" };
  Standing.applyDailyDecay(demon, { currentDate: "2026-11-15", age: 19, rankedRegionRank: 12, hasClub: false });
  assert.equal(demon.formTag, "Still Got It / Ranked Demon");
  assert.ok(demon.form >= 80);
});

test("Pacing Lock: Realistic Grind enforces 6/day cap and 1x lock until unlocked to Fast Track", () => {
  const p = Standing.createPacing("realistic");
  assert.equal(p.locked, true);
  assert.equal(Standing.setSpeedMultipliers(p, { sixMansMultiplier: 2 }).ok, false);
  for (let i = 0; i < 6; i++) {
    assert.equal(Standing.canPlayRanked(p, "2026-10-03").ok, true);
    Standing.recordRankedGame(p, "2026-10-03");
  }
  assert.equal(Standing.canPlayRanked(p, "2026-10-03").ok, false);
  assert.equal(Standing.canPlayRanked(p, "2026-10-04").ok, true);

  Standing.unlockRealistic(p);
  assert.equal(p.mode, "fast");
  assert.equal(p.locked, false);
  assert.equal(p.unlockedFromRealistic, true);
  assert.equal(Standing.setSpeedMultipliers(p, { sixMansMultiplier: 3 }).ok, true);
});

test("World & Seasonal Calendar: 600 teams non-numeric names, regional density, RLCS auto-reg", () => {
  const state = {
    teams: [{ id: 1, name: "Karmine Corp", region: "eu", playerIds: [1, 2, 3] }],
    players: [
      { id: 1, name: "Vatira", rating: 90 },
      { id: 2, name: "Atow", rating: 88 },
      { id: 3, name: "Dralii", rating: 89 },
    ],
  };
  const r = { since: "2026-10-01", day: "2026-10-08", region: "EU", age: 15, mmr: 1550, stack: [], series: {} };
  World.tickWorld(r, state, () => {});
  assert.equal(r.world.EU.slots.length, 600);
  assert.equal(r.world.EU.fullSimulated, 600, "Home region runs 100% full simulation");
  assert.ok(r.world.NA.fullSimulated < 600, "Abroad regions use lightweight LOD");
  assert.ok(r.world.EU.names.slice(1, 50).every((n) => !/\s\d+$/.test(n)), "Generated team names have no numeric index suffix");

  const euCal = World.generateCalendar(r, "2026-10-20");
  const ssaCal = World.generateCalendar({ ...r, region: "SSA" }, "2026-10-20");
  assert.ok(euCal.length >= ssaCal.length);
  assert.ok(euCal.some((e) => /Season \d+|S\d+/.test(e.title)), "Recurring series use seasonal naming");
  assert.ok(euCal.every((e) => e.announceDate <= "2026-10-20"), "Announcements never carry a future post date");
  assert.ok(euCal.every((e) => e.logo && e.logo.kind && e.logo.tag), "Every tournament has a logo spec");

  const rlcs = euCal.find((e) => e.tier === "A");
  assert.ok(rlcs);
  assert.match(World.eventStatus(r, rlcs), /Need 3 players/);
  const official = { ...r, officialTeam: true, stack: ["a", "b"], entries: {} };
  assert.equal(World.eventStatus(official, rlcs), "", "the flag alone is no entry");
  official.entries[rlcs.id] = { event: rlcs, auto: true };
  assert.equal(World.eventStatus(official, rlcs), "Automatically Registered");
  delete official.entries[rlcs.id];
  official.autoRefused = { [rlcs.id]: { why: "Kickoff conflict.", date: "2026-10-08" } };
  assert.equal(World.eventStatus(official, rlcs), "Not entered: Kickoff conflict.");
});

test("RL6Mans: placement, daily limit, monthly reset, same-rank Bo5 draft & promotion", () => {
  const six = SixMans.createSixMansState(1520, "2026-10-03");
  assert.equal(six.rank, "C");
  const pool = Array.from({ length: 16 }, (_, i) => ({ id: "r:" + i, name: "grinder" + i, mmr: 1480 + i * 12, sixRank: "C", pro: false }));
  const lb = SixMans.buildLeaderboard(six, pool, "slipz");
  assert.ok(lb.some((x) => x.isUser));

  const lobby = SixMans.queueLobby(six, pool, { id: 99, name: "slipz", mmr: 1520 }, "2026-10-03");
  assert.equal(lobby.blue.length, 3);
  assert.equal(lobby.orange.length, 3);
  assert.ok(lobby.blue.some((p) => p.isUser));
  assert.ok(lobby.orange.every((p) => p.sixRank === "C"), "Rank C lobby only matches Rank C players");

  six.points = 1135;
  const rec = SixMans.resolveLobby(six, { won: true, myGames: 3, oppGames: 1, multiplier: 1, date: "2026-10-03" });
  assert.equal(rec.promoted, "B");
  assert.equal(six.rank, "B");

  // Daily 3-match cap
  six.playedToday = 3;
  assert.equal(SixMans.dailyLimit(six, "2026-10-03", false).ok, false);
  assert.equal(SixMans.dailyLimit(six, "2026-10-04", false).ok, true);

  // Monthly reset on 1st of next month
  const reset = SixMans.checkMonthlyReset(six, "2026-11-01", pool, "slipz");
  assert.ok(reset && reset.month === "2026-10");
  assert.equal(six.points, 1000);
  assert.equal(six.rank, "B", "Monthly reset preserves earned tier");
});

test("Recognition gating, anonymous Scout 1/2/3 (>=3 games), 2-3 letter tags, G-Tier member filter & Day-1 news purge", () => {
  const actions = {};
  const services = {};
  const state = {
    mode: "player",
    season: 1,
    currentDate: "2026-10-03",
    userPlayerId: 10,
    userTeamId: 1,
    nextId: 500,
    teams: [{ id: 1, name: "SK Gaming", abbrev: "SK", region: "eu", playerIds: [10, 11, 12], lineup: [10, 11, 12], budget: 10000 }],
    players: [
      { id: 10, name: "slipz", age: 15, rating: 70, teamId: 1 },
      { id: 11, name: "sk_mate1", age: 19, rating: 74, teamId: 1 },
      { id: 12, name: "sk_mate2", age: 20, rating: 73, teamId: 1 },
    ],
    social: {
      follows: ["p11", "p12", "t1"],
      followedBy: [{ key: "p11" }, { key: "p12" }, { key: "t1" }],
      posts: [{ id: 1, teamId: 1, authorId: 11, text: "Welcome to SK Gaming!" }],
      archive: [],
    },
    news: [{ id: 1, title: "SK Gaming sign unknown slipz", body: "SK Gaming signed slipz." }],
    inbox: [{ type: "welcome", title: "Welcome to SK Gaming", clubId: 1 }],
    fixtures: [],
    rlcCore: { plugins: {} },
  };

  let storeObj = null;
  const ctx = {
    log: { info() {}, warn() {}, error() {} },
    store: { define: (def) => ({ get: () => (storeObj ||= def.defaults()) }) },
    game: { get: () => null, state: () => state, save() {}, matchRunning: () => false },
    career: { isPlayer: () => true, remember() {}, creators: [], relations: () => [] },
    hooks: { has: () => false, around() {}, after() {} },
    events: { on() {} },
    actions: { register: (k, f) => (actions[k] = f) },
    services: { has: () => false, get: () => null, provide: (k, v) => (services[k] = v) },
    ui: { push() {}, snapshot() {} },
    settings: { get: () => undefined },
  };

  const api = registerRoad(ctx);
  const res = api.startNew(state, true, { pacing: "realistic", mmr2: 1520 });
  assert.equal(res.ok, true);
  // Zero SK Gaming followers, follows, posts, news, or welcome inbox items remain!
  assert.equal(state.social.follows.length, 0);
  assert.equal(state.social.followedBy.length, 0);
  assert.equal(state.social.posts.length, 0);
  assert.equal(state.news.length, 0, "Day-1 SK Gaming signing news must be purged");
  assert.equal(state.inbox.some((m) => m.title && m.title.includes("SK Gaming")), false);
  assert.equal(services["road-to-pro"].isUnknown(state), true, "Day-1 Road to Pro player is unknown to Y/Rivals");
  assert.equal(state.players[0].roadBadge.unlocked, false);

  // Scout evaluations are hidden at 0 games, and labeled Scout 1/2/3 once >= 3 games played!
  const r = storeObj.scene;
  assert.deepEqual(Standing.buildScoutEvaluations(r, [{ id: 1, name: "Gentle Mates" }], []), []);
  r.rankedGamesPlayed = 4;
  const evals = Standing.buildScoutEvaluations(r, [{ id: 1, name: "Gentle Mates" }], []);
  assert.deepEqual(evals.map((x) => x.club), ["Scout 1", "Scout 2", "Scout 3"]);

  // 2-3 letter org tags (M8, KC, VIT)
  assert.equal(Discord.orgTagOf("Gentle Mates", null), "M8");
  assert.equal(Discord.orgTagOf("Karmine Corp", null), "KC");
  assert.equal(Discord.orgTagOf("Team Vitality", "VIT"), "VIT");

  // Recognition gating blocks C-Tier server invite for unknown solo player, allows G-Tier
  assert.equal(Standing.tierAccess(r, "G").allowed, true);
  assert.equal(Standing.tierAccess(r, "D").allowed, false);
  assert.equal(Standing.tierAccess(r, "C").allowed, false);

  // Diamond I+ filter excludes Platinum (780 MMR), keeps Diamond I (860 MMR), and scales to 1,650+ members
  const pool = Discord.buildMemberPool(r, [
    { id: "r:1", name: "plat_kid", mmr: 780, pro: false },
    { id: "r:2", name: "dia_grinder", mmr: 860, pro: false },
    { id: "p:99", playerId: 99, name: "zen", mmr: 2350, pro: true, club: "Team Vitality", clubTag: "VIT" },
  ]);
  assert.equal(pool.some((m) => m.name === "plat_kid"), false);
  assert.equal(pool.some((m) => m.name === "dia_grinder"), true);
  assert.ok(pool.length >= 1600, `Expected >= 1600 members on BoostHub RL, got ${pool.length}`);

  // Solo free agents have NO fake 3-letter tag; stacked players carry a full 3-man teamRoster (#23)
  const soloFree = pool.find((m) => !m.club && !m.stackName);
  assert.ok(soloFree && !soloFree.clubTag && !soloFree.stackTag, "Solo Free Agents must not have fake tags");
  const stacked = pool.find((m) => !m.club && m.stackName && m.stackTag);
  assert.ok(stacked && Array.isArray(stacked.teamRoster) && stacked.teamRoster.length === 3, "Tagged stack players must show full 3-man roster");

  // G-Tier server excludes RLCS pros & includes permanent 1v1 + 2v2 + 3v3 G-Tier cups with rich announcements
  const gMembers = Discord.membersForServer("Friday Night Fastcup", pool, [{ name: "Friday Night Fastcup", tier: "G" }], [], "eu");
  assert.equal(gMembers.some((m) => m.pro), false, "G-Tier tournament server must not contain RLCS pros");
  const cal = World.generateCalendar(r, r.day);
  assert.ok(cal.some((e) => e.tier === "G" && e.mode === 1), "Permanent G-Tier 1v1 cup available");
  assert.ok(cal.some((e) => e.tier === "G" && e.mode === 2), "Permanent G-Tier 2v2 cup available");
  assert.ok(cal.every((e) => e.announcement && e.announcement.h1 && e.announcement.lead), "Rich Discord announcements present");

  // #scrims is locked when solo, #general never posts as "BoostHub", and #lft triggers an incoming DM
  assert.equal(Discord.handleAction(r, { type: "generalPost", channel: "scrims", text: "lf scrim" }, pool, []).ok, false);
  Discord.post(r, "general", "random rumor test", "BoostHub");
  assert.notEqual(r.feed[0].from, "BoostHub", "#general gossip must come from a community member, not BoostHub");
  Discord.handleAction(r, { type: "postLft", templateId: "lf1_2s" }, pool, []);
  assert.ok(Object.keys(r.unreadCh).some((k) => k.startsWith("@") && r.unreadCh[k] > 0));
});

test("6Mans Rank C organic MMR spread & centering around 1462 MMR (fixes #2 & #3)", () => {
  const six = SixMans.createSixMansState(1462, "2026-10-03");
  assert.equal(six.rank, "C");
  // Build a sorted descending pool from 1714 down to 1435 (like Discord's sorted member list!)
  const pool = [];
  for (let i = 0; i < 120; i++) {
    const mmr = 1714 - Math.round((i / 119) * 279);
    pool.push({ id: `p:${i}`, name: `gc_player_${i}`, mmr, peakMmr: mmr + 70, sixRank: "C", pro: false });
  }
  const lobby = SixMans.queueLobby(six, pool, { id: 1, name: "slipz", mmr: 1462 }, "2026-10-03:0");
  const bots = [...lobby.blue.filter((p) => !p.isUser), ...lobby.orange];
  const avgBotMmr = bots.reduce((s, p) => s + p.mmr, 0) / bots.length;
  const spread = Math.max(...bots.map((p) => p.mmr)) - Math.min(...bots.map((p) => p.mmr));
  assert.ok(avgBotMmr < 1610, `Expected Rank C bots centered near 1462 MMR (not 1705+!), got avg ${avgBotMmr}`);
  assert.ok(spread >= 45, `Expected organic MMR spread >= 45 across lobby bots, got ${spread}`);
});

test("100-team regional pool deduplication, OVR->MMR mapping & orgless lifecycle (#11, #12, #13)", () => {
  const ExtendedPool = require("../core/plugins/road-to-pro/extended-pool");
  const state = {
    teams: [{ id: 1, name: "Ventucorp Esports", region: "eu", playerIds: [1, 2, 3] }],
    players: [
      { id: 1, name: "sml.", rating: 68, teamId: 1 },
      { id: 2, name: "Syke", rating: 68, teamId: 1 },
      { id: 3, name: "visaac.", rating: 67, teamId: 1 },
      { id: 4, name: "Rizex45", rating: 72, teamId: -1 },
    ],
  };
  const dedup = ExtendedPool.buildDeduplicatedPool(state, "eu");
  assert.ok(dedup.teams.length >= 550, `Expected >= 550 deduplicated extended teams, got ${dedup.teams.length}`);
  assert.ok(dedup.players.length >= 1650, `Expected >= 1650 extended players, got ${dedup.players.length}`);
  // BoostHub native team/player ALWAYS wins on collision
  assert.equal(dedup.teams.some((t) => t.name === "Ventucorp Esports"), false, "Duplicate team must be dropped");
  assert.equal(dedup.players.some((p) => p.name === "Rizex45"), false, "Team containing duplicate player must be dropped");
  // OVR -> MMR scaling check
  const highMmr = ExtendedPool.mmrFromOvr(80, "test-high");
  const lowMmr = ExtendedPool.mmrFromOvr(48, "test-low");
  assert.ok(highMmr.mmr2 > lowMmr.mmr2 + 400, "Higher OVR players must receive substantially higher Ranked MMR");
  // Orgless breakthrough -> org pickup offers -> sign org
  const r = { name: "slipz", teamName: "No Boost Gaming", region: "EU", day: "2026-10-20", cash: 0, feed: [], unread: {}, unreadCh: {}, club: null };
  assert.equal(ExtendedPool.recordOrglessBreakthrough(r, 16, "Redirect S1 #1", "2026-10-12"), null);
  const offers = ExtendedPool.recordOrglessBreakthrough(r, 8, "Redirect S1 #2", "2026-10-20");
  assert.ok(Array.isArray(offers) && offers.length >= 2, "Two D-Tier+/Top-32 runs must trigger org pickup offers");
  const acc = Discord.handleAction(r, { type: "acceptOrgOffer", offerId: offers[0].id }, [], []);
  assert.equal(acc.ok, true);
  assert.equal(r.officialTeam, true);
  assert.ok(r.cash >= offers[0].grant);
});

test("6Mans in-game scoreboard uses RL6Mans + Ranked rank emblems instead of club logos (fix #4 & #6)", () => {
  const board = require("../core/plugins/car-presets/board");
  const state = {
    leagueName: "RLCS",
    userTeamId: 1,
    teams: [
      { id: 1, name: "Free Agent", abbrev: "FA" },
      { id: 2, name: "Gentle Mates", abbrev: "M8", logo: "gentle-mates.png" },
    ],
    fixtures: [
      {
        id: 77,
        homeId: 1,
        awayId: 2,
        bestOf: 5,
        games: [],
        homeWins: 1,
        awayWins: 0,
        rlcSixMans: {
          id: "6m-1",
          rank: "C",
          isStacks: false,
          rankInfo: { en: "Grand Champion I", de: "Grand Champion I", icon: "rl/grand-champion-1" },
          oppInfo: { en: "Grand Champion II", de: "Grand Champion II", icon: "rl/grand-champion-2" },
        },
      },
    ],
  };
  const prof = board.profile(state, 77, { setting: "ivory", lang: "en" });
  assert.equal(prof.event, "RL6Mans");
  assert.equal(prof.round, "Rank C");
  assert.equal(prof.blue.name, "Blue Team");
  assert.equal(prof.orange.name, "Orange Team");
  assert.equal(prof.blue.rankIcon, "rl/grand-champion-1");
  assert.equal(prof.orange.rankIcon, "rl/grand-champion-2");
  assert.equal(prof.blue.logo, "rank_rl_grand-champion-1.png");
  assert.equal(prof.orange.logo, "rank_rl_grand-champion-2.png");
  const names = board.teamNames(state, 77, { lang: "en" });
  assert.equal(names.blue, "Blue Team");
  assert.equal(names.orange, "Orange Team");
});

test("the community's pictures: 240 of our own, one per name, the same in the hub and in Rocket League", () => {
  const fs = require("fs");
  const path = require("path");
  const Handles = require("../core/plugins/road-to-pro/handles"), Avatars = require("../scripts/road-avatars");
  const root = path.join(__dirname, "../core/assets"), dir = path.join(root, "road-to-pro");
  assert.equal(Handles.AVATARS, Avatars.TOTAL);
  assert.deepEqual(fs.readdirSync(dir).sort(), Array.from({ length: Avatars.TOTAL }, (_, i) => Avatars.file(i + 1)).sort(), "nothing but the drawn pictures");
  const used = new Set();
  for (let i = 0; i < 4000; i++) {
    const f = Handles.avatarFile("player" + i);
    assert.equal(f, Handles.avatarFile("player" + i));
    used.add(f);
  }
  assert.equal(used.size, Avatars.TOTAL);
  for (const f of used) assert.ok(fs.statSync(path.join(root, f)).size > 500, f);
});

test("cancelLive cleans pending Road fixture and startNextSeriesGame hook emits roadMatchGame on Bo5 Game 2", async () => {
  const registerRoad = require("../core/plugins/road-to-pro/main");
  const actions = {};
  const hooks = {};
  const pushed = [];
  let cancelCalled = false;
  let rconCalled = false;

  const state = {
    mode: "player",
    currentDate: "2026-10-03",
    userPlayerId: 10,
    userTeamId: 2,
    nextId: 50,
    teams: [
      { id: 1, name: "Gentle Mates", abbrev: "M8", region: "eu", playerIds: [11, 12, 13], lineup: [11, 12, 13] },
      { id: 2, name: "Free Agent", abbrev: "FA", region: "eu", playerIds: [10], lineup: [10], rlcFreeAgent: true },
    ],
    players: [
      { id: 10, name: "slipz", age: 15, rating: 70, teamId: 2 },
      { id: 11, name: "p1", age: 19, rating: 75, teamId: 1 },
      { id: 12, name: "p2", age: 19, rating: 75, teamId: 1 },
      { id: 13, name: "p3", age: 19, rating: 75, teamId: 1 },
    ],
    fixtures: [],
    pendingMatch: null,
    rlcCore: { plugins: {} },
  };

  let storeObj = null;
  const ctx = {
    log: { info() {}, warn() {}, error() {} },
    store: { define: (def) => ({ get: () => (storeObj ||= def.defaults()) }) },
    game: {
      get: (ns, k) => {
        if (ns === "main" && k === "playMatch") return (fid) => ((state.pendingMatch = fid), { ok: true });
        if (ns === "main" && k === "pauseUnfinishedMatch") return () => (cancelCalled = true);
        if (ns === "main" && k === "rconSend") return async () => (rconCalled = true);
        return null;
      },
      state: () => state,
      save() {},
      matchRunning: () => state.pendingMatch != null,
    },
    career: { isPlayer: () => true, remember() {}, creators: [], relations: () => [] },
    hooks: {
      has: () => true,
      before: (id, fn) => {
        hooks[id] = fn;
        return () => {};
      },
      around: (id, fn) => {
        hooks[id] = fn;
        return () => {};
      },
      after: (id, fn) => {
        hooks[id] = fn;
        return () => {};
      },
    },
    events: { on() {} },
    actions: { register: (k, f) => (actions[k] = f) },
    services: { has: () => false, get: () => null, provide() {} },
    ui: { push: (ev, data) => pushed.push({ ev, data }) },
    settings: { get: () => undefined },
  };

  registerRoad(ctx);
  // Queue & launch 6Mans Bo5
  const q = actions.sixmans({ type: "queue" });
  assert.equal(q.ok, true);
  const launched = actions.sixmans({ type: "play", how: "rl" });
  assert.equal(launched.ok, true);
  const fx = state.fixtures.find((f) => f.id === launched.fixtureId);
  assert.ok(fx && fx.rlcSixMans && fx.rlcSixMans.rankInfo && fx.rlcSixMans.oppInfo, "6Mans fixture attaches Ranked rankInfo & oppInfo");

  // Simulate Bo5 Game 1 finished -> startNextSeriesGame hook runs cleanly for Game 2
  fx.games.push({ homeGoals: 2, awayGoals: 3 });
  fx.awayWins = 1;
  let nextCalled = false;
  assert.equal(typeof hooks["main:startNextSeriesGame"], "function");
  await hooks["main:startNextSeriesGame"](() => (nextCalled = true), fx);
  assert.equal(nextCalled, true, "startNextSeriesGame delegates to host after Bo5 prep");
  assert.ok(pushed.some((p) => p.ev === "roadMatchGame" && p.data.gameNo === 2 && p.data.awayWins === 1), "Pushes Game 2 progress to overlay");

  // Cancel match cleanly aborts & clears pendingMatch + Road fixture
  const cancelled = actions.cancelLive();
  assert.equal(cancelled.ok, true);
  assert.equal(cancelCalled, true);
  assert.equal(state.pendingMatch, null);
  assert.equal(state.fixtures.some((f) => f.id === fx.id), false);
});

test("6Mans ghost bots receive auto-titles in titles/main.js even when exportTitles only passes club playerIds", () => {
  const activateTitles = require("../core/plugins/titles/main");
  const hooks = {};
  const state = {
    mode: "player",
    currentDate: "2026-10-03",
    userPlayerId: 10,
    userTeamId: 2,
    pendingMatch: 77,
    teams: [
      { id: 2, name: "Free Agent", playerIds: [10] },
      { id: 1, name: "Gentle Mates", playerIds: [11, 12, 13] },
    ],
    players: [
      { id: 10, name: "slipz", isUser: true, teamId: 2, rating: 70 },
      { id: 11, name: "ProA", teamId: 1, rating: 85 },
    ],
    fixtures: [
      {
        id: 77,
        homeId: 2,
        awayId: 1,
        played: false,
        rlcSixMans: {
          id: "6m-1",
          rank: "C",
          done: false,
          ghosts: [
            { id: 1850001, name: "ruxre99", rating: 72 },
            { id: 1850002, name: "mags", rating: 74 },
            { id: 1850003, name: "Turboy", rating: 75 },
            { id: 1850004, name: "reltay", rating: 73 },
          ],
          tiers: { 1850001: 18, 1850002: 19, 1850003: 19, 1850004: 18 },
          meta: {
            1850001: { mmr: 1470, peakMmr: 1580 },
            1850002: { mmr: 1590, peakMmr: 1750 },
            1850003: { mmr: 1620, peakMmr: 1920 },
            1850004: { mmr: 1510, peakMmr: 1600 },
          },
        },
      },
    ],
  };

  let storeData = null;
  const ctx = {
    log: { info() {}, warn() {}, error() {} },
    store: {
      define: (def) => ({
        has: () => true,
        get: () => (storeData ||= def.defaults()),
      }),
    },
    settings: { get: () => true, onChange() {} },
    game: {
      get: (ns, k) => {
        if (ns === "titles") {
          const map = {
            TIER: {},
            KINDS: [],
            best: () => null,
            choices: () => [],
            chosen: () => null,
            describe: () => "",
            give: () => {},
            seasonYear: () => 2026,
            keyOf: (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""),
          };
          return map[k];
        }
        if (ns === "league" && k === "playerById") {
          return (s, id) => (s.players || []).find((p) => p.id === id) || null;
        }
        return null;
      },
      state: () => state,
      language: () => "en",
      runsFor: () => true,
    },
    hooks: {
      has: (id) => id === "engine:matchTitleLines",
      after: (id, fn) => (hooks[id] = fn),
      around() {},
    },
    events: { on() {} },
    actions: { register() {} },
    services: { has: () => false, get: () => null, provide() {} },
    ui: { push() {}, snapshot() {} },
  };

  activateTitles(ctx);
  assert.equal(typeof hooks["engine:matchTitleLines"], "function");
  // Simulate host exportTitles(fx) passing ONLY club playerIds [10, 11, 12, 13] — NO ghost IDs!
  const lines = hooks["engine:matchTitleLines"]([], [state, [10, 11, 12, 13]]);
  const ghostTitles = lines.filter((l) => /^(ruxre99|mags|turboy|reltay)\t/.test(l));
  assert.ok(ghostTitles.length >= 2, `Expected 6Mans ghost bots to receive lobby auto-titles, got: ${JSON.stringify(lines)}`);
});

test("Auto-titles respect Current MMR & Peak MMR across Bronze..SSL (fix #8)", () => {
  const fs = require("fs");
  const path = require("path");
  const R = require("../core/plugins/titles/rewards");
  const cat = JSON.parse(fs.readFileSync(path.join(__dirname, "../core/plugins/titles/rl-titles.json"), "utf8"));
  const pools = R.lobbyPools(cat);
  assert.ok(pools.gcRecent.length > 0 && pools.sslOld.length > 0 && pools.gcExtra.length > 0, "Pools include recent/old seasons & extra modes");
  assert.ok(Object.keys(pools.pentathlon).length >= 6, "Pools include Pentathlon titles across ranks");

  // Sample 80 washed SSLs (1500 cur, 1950 peak) and confirm old SSL / GC titles appear
  let gotTitle = 0;
  let gotNone = 0;
  for (let i = 0; i < 80; i++) {
    const t = R.lobbyTitle(`washed_${i}`, 18, pools, "en", { mmr: 1500, peakMmr: 1960 });
    if (t && t.id) gotTitle++;
    else gotNone++;
  }
  assert.ok(gotTitle >= 55 && gotNone >= 1, `Expected rich titles + occasional no-title, got ${gotTitle}/${gotNone}`);
});

test("Isolated RLCS #general respects player regions & Discord ping-only notifications (fix #3 & #4)", () => {
  const r = { name: "slipz", region: "EU", day: "2026-10-03", since: "2026-10-01", feed: [], unread: {}, unreadCh: {}, softUnreadCh: {} };
  const members = [
    { name: "zen", region: "eu", pro: true, semi: false, mmr: 2350 },
    { name: "Vatira", region: "eu", pro: true, semi: false, mmr: 2340 },
    { name: "Atow", region: "eu", pro: true, semi: false, mmr: 2320 },
    { name: "stizzy", region: "eu", pro: true, semi: false, mmr: 2310 },
    { name: "Rw9", region: "mena", pro: true, semi: false, mmr: 2360 },
    { name: "Kiileerrz", region: "mena", pro: true, semi: false, mmr: 2355 },
  ];
  Discord.seedRlcsGeneral(r, members);
  const rlcsMsgs = r.feed.filter((m) => m.channel === "rlcs:general");
  assert.ok(rlcsMsgs.length >= 6, "RLCS #general seeded with lively multi-message conversation");
  assert.equal(r.feed.some((m) => m.channel === "general"), false, "RLCS #general must not pollute BoostHub #general");
  // MENA pro Rw9 must NEVER ask about EU open qualifiers!
  const menaAskedEuQual = rlcsMsgs.some((m) => (m.from === "Rw9" || m.from === "Kiileerrz") && /EU open qualifiers/i.test(m.text));
  assert.equal(menaAskedEuQual, false, "MENA pros must never ask about EU open qualifiers");

  // Discord-accurate notification rule: normal #general / #news chatter produces ZERO red badge (only softUnreadCh),
  // whereas DMs, @player mentions, and @everyone DO increment unreadCh!
  assert.equal(r.unreadCh["rlcs:general"] || 0, 0, "Regular RLCS #general chatter must not trigger red pings");
  assert.equal(r.softUnreadCh["rlcs:general"], true, "Regular chatter sets subtle unread dot");
  Discord.post(r, "general", "hey @slipz nice play", "zen");
  assert.equal(r.unreadCh["hub:general"], 1, "Direct @slipz mention triggers red notification badge");
  Discord.post(r, "news", "@everyone new season drops", "BoostHub News");
  assert.equal(r.unreadCh["hub:news"], 1, "@everyone triggers red notification badge");
});

test("Dialogue library has 20-30 phrases per tone/DM action and 5 Free Talk tones x 22 prompts x 6 non-repeating replies (#4 & #6)", () => {
  const Dialogue = require("../core/plugins/road-to-pro/dialogue");
  const ctx = { name: "slipz", region: "EU", rankShort: "GC1", rank2Short: "GC1", rank3Short: "GC1", mmr2: 1460, mmr3: 1440, sixRank: "C", nextGoalMmr: 1580 };
  const genTones = Dialogue.getGeneralToneList(ctx);
  assert.equal(genTones.length, 5);
  for (const gt of genTones) {
    assert.ok(gt.phrases.length >= 22, `Expected >= 22 phrases for #general tone ${gt.id}, got ${gt.phrases.length}`);
    assert.equal(new Set(gt.phrases).size, gt.phrases.length, `Duplicate phrases in #general tone ${gt.id}`);
  }

  const dmPools = Dialogue.getDmActionPools(ctx);
  for (const k of ["q2s", "q3s", "cup2s", "stack"]) {
    assert.ok(dmPools[k].length >= 20, `Expected >= 20 phrases for DM action ${k}, got ${dmPools[k].length}`);
  }

  const ftCatalog = Dialogue.getAllFreeTalkCatalog();
  assert.equal(ftCatalog.length, 5);
  for (const tone of ftCatalog) {
    assert.ok(tone.items.length >= 22, `Expected >= 22 Free Talk prompts for ${tone.id}, got ${tone.items.length}`);
  }
  // Verify non-repeating 6 replies for a single prompt
  const used = [];
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    const pick = Dialogue.getFreeTalkReply("ck1", used, () => 0.13 * i);
    assert.ok(pick && pick.txt);
    assert.equal(seen.has(pick.txt), false, "Free Talk replies must not repeat until all 6 are exhausted");
    seen.add(pick.txt);
    used.push(pick.key);
  }
  assert.equal(seen.size, 6);
});

test("Discord Free Talk, Remove Friend emotional reaction, 2-teammate Stack Proposal & Stack Group Chat (#5, #6, #8, #9)", () => {
  const r = {
    name: "slipz",
    region: "EU",
    day: "2026-10-05",
    since: "2026-10-01",
    mmr: 1460,
    mmr2: 1460,
    mmr3: 1440,
    six: { rank: "C" },
    friends: ["kairo_rl", "milo99"],
    friendMeta: { kairo_rl: { since: "2026-10-01", chem: 62, talks: 0 }, milo99: { since: "2026-10-01", chem: 58, talks: 0 } },
    contacts: [
      { id: "b:1", name: "kairo_rl", mmr: 1470, mmr2: 1470, mmr3: 1450, sixRank: "C", pro: false, type: "grinder" },
      { id: "b:2", name: "milo99", mmr: 1455, mmr2: 1455, mmr3: 1445, sixRank: "C", pro: false, type: "clout" },
    ],
    stack: [],
    feed: [],
    unread: {},
    unreadCh: {},
    softUnreadCh: {},
    usedReplies: [],
    groupProposal: { mates: ["kairo_rl", "milo99"], source: "6Mans Rank C", date: "2026-10-05" },
  };
  const members = r.contacts;

  // 1. Free Talk boosts chemistry & returns non-empty reply
  const ft = Discord.handleAction(r, { type: "freeTalk", to: "kairo_rl", promptId: "ck1", text: "hey bro, how u doing lately?" }, members, []);
  assert.equal(ft.ok, true);
  assert.ok(ft.reply && ft.reply.length > 5);
  assert.ok(r.friendMeta.kairo_rl.chem > 62);

  // 2. Accepting 2-teammate Stack Proposal forms 3-man stack + creates group:stack chat!
  const acc = Discord.handleAction(r, { type: "resolveGroupProposal", choice: "accept" }, members, []);
  assert.equal(acc.ok, true);
  assert.deepEqual(r.stack, ["kairo_rl", "milo99"]);
  assert.equal(r.groupProposal, null);
  assert.ok(r.feed.some((m) => m.channel === "group:stack"), "Accepting proposal must initialize Stack Group Chat");

  // 3. Group chat pings: @kairo_rl 2v2 returns partyRequest mode 2; @everyone 3v3 returns partyRequest mode 3
  const g2 = Discord.handleAction(r, { type: "groupPost", kind: "q2s", target: "kairo_rl", text: "@kairo_rl down for 2s?" }, members, []);
  assert.equal(g2.ok, true);
  assert.deepEqual(g2.partyRequest, { names: ["kairo_rl"], mode: 2 });

  const g3 = Discord.handleAction(r, { type: "groupPost", kind: "q3s", text: "@everyone 3v3 ranked?" }, members, []);
  assert.equal(g3.ok, true);
  assert.deepEqual(g3.partyRequest, { names: ["kairo_rl", "milo99"], mode: 3 });

  // 4. Removing friend drops from friends & stack and posts an emotional reaction in their DM!
  const rm = Discord.handleAction(r, { type: "removeFriend", name: "milo99" }, members, []);
  assert.equal(rm.ok, true);
  assert.equal(r.friends.includes("milo99"), false);
  assert.equal(r.stack.includes("milo99"), false);
  assert.ok(["confused", "chill", "salty"].includes(rm.mood));
  assert.ok(r.feed.some((m) => m.channel === "@milo99" && m.from === "milo99" && m.text === rm.reaction));
});

test("game:snapshot strips unplayed 6Mans fixtures from career.fixtures so Home Next Match never shows Free Agent vs Gentle Mates (#3)", () => {
  const registerRoad = require("../core/plugins/road-to-pro/main");
  const events = {};
  const state = {
    mode: "player",
    currentDate: "2026-10-05",
    userPlayerId: 10,
    userTeamId: 2,
    teams: [
      { id: 1, name: "Gentle Mates", abbrev: "M8", region: "eu", playerIds: [11, 12, 13] },
      { id: 2, name: "Free Agent", abbrev: "FA", region: "eu", playerIds: [10], rlcFreeAgent: true },
    ],
    players: [{ id: 10, name: "slipz", teamId: 2, rating: 55 }],
    fixtures: [
      { id: 901, homeId: 2, awayId: 1, played: false, rlcSixMans: { id: "6m-live", rank: "C" } },
      { id: 902, homeId: 1, awayId: 1, played: false, stage: "swiss" },
    ],
  };
  let storeObj = null;
  const ctx = {
    log: { info() {}, warn() {}, error() {} },
    store: { define: (def) => ({ get: () => (storeObj ||= { ...def.defaults(), active: true, teamId: 2 }) }) },
    game: { get: () => null, state: () => state, commit() {}, save() {}, matchRunning: () => false },
    career: { isPlayer: () => true, remember() {}, addRelation() {}, relations: () => [] },
    i18n: { lang: () => "en", t: (x) => x.en || "" },
    hooks: { has: () => false, filter() {}, around() {}, after() {} },
    events: { on(n, fn) { events[n] = fn; } },
    actions: { register() {} },
    services: { has: () => false, get: () => null, provide() {} },
    ui: { push() {}, snapshot() {} },
    settings: { get: () => undefined },
  };
  registerRoad(ctx);
  const snapshot = { career: { fixtures: [...state.fixtures], players: [...state.players] } };
  events["game:snapshot"]({ state, snapshot });
  assert.equal(snapshot.career.fixtures.some((f) => f.id === 901), false, "Unplayed 6Mans fixture must be stripped from Home Next Match");
  assert.equal(snapshot.career.fixtures.some((f) => f.id === 902), true, "Normal RLCS fixtures remain intact");
});

test("Ranked plugin syncDiscordFriend / joinDiscordParty / removeDiscordFriend bridges Discord friends into Ranked Party (#5)", () => {
  const activateRanked = require("../core/plugins/ranked/main");
  const provided = {};
  const rels = new Map();
  const relKey = (a, b) => `${a}->${b}`;
  let storeVal = null;
  const state = {
    mode: "player",
    season: 1,
    currentDate: "2026-10-05",
    userPlayerId: 1,
    userTeamId: 2,
    teams: [{ id: 2, name: "Free Agent", region: "eu", playerIds: [1] }],
    players: [{ id: 1, name: "slipz", teamId: 2, rating: 60, age: 15, region: "eu" }],
  };
  const ctx = {
    log: { info() {}, warn: (m) => console.warn(m), error: (m) => console.error(m) },
    store: { define: (def) => ({ get: () => (storeVal ||= def.defaults()), set: (_s, v) => { storeVal = v; } }) },
    game: { get: () => null, state: () => state, runsFor: () => true, language: () => "en", commit() {}, save() {}, matchRunning: () => false },
    career: {
      isPlayer: () => true,
      modify() {},
      remember() {},
      peekCondition: () => ({ fatigue: 0 }),
      score: (a, b) => rels.get(relKey(a, b)) || 0,
      relate: (a, b, d) => { rels.set(relKey(a, b), (rels.get(relKey(a, b)) || 0) + (Number(d) || 0)); },
      relations: ({ to } = {}) => {
        const out = [];
        for (const [k, sc] of rels.entries()) {
          const [from, t] = k.split("->");
          if (to == null || String(t) === String(to)) out.push({ from, to: t, score: sc });
        }
        return out;
      },
    },
    i18n: { lang: () => "en", t: (x) => x.en || "" },
    hooks: { has: () => false, before() {}, filter() {}, around() {}, after() {} },
    events: { on() {} },
    actions: { register() {} },
    services: {
      has: () => false,
      get: () => null,
      provide: (n, api) => { provided[n] = api; },
    },
    ui: { push() {}, snapshot() {} },
    settings: { get: () => undefined, onChange() {} },
  };
  const inst = activateRanked(ctx);
  const rk = provided.ranked;
  assert.ok(rk && typeof rk.syncDiscordFriend === "function" && typeof rk.joinDiscordParty === "function");

  const synced = rk.syncDiscordFriend(state, { name: "kairo_rl", mmr2: 1470, mmr3: 1450, mmr1: 1210, region: "eu" });
  assert.equal(synced.ok, true);
  assert.ok(state.players.some((p) => p.name === "kairo_rl"), "Discord friend synced into state.players");
  assert.ok((rels.get(relKey(synced.pid, 1)) || 0) >= 45, "Mutual relation boosted so friend appears in Ranked Party invite list");

  // Confirm Discord friend actually appears in Ranked -> Party -> "Who do you invite?"!
  const d = inst._internal.data(state);
  const w = inst._internal.world(state, d);
  const cands = inst._internal.partyCands(state, d, w, 2);
  assert.ok(cands.some((c) => c.name === "kairo_rl" && c.status === "ok"), "Discord friend must appear as invitable candidate in Ranked 2v2 Party!");

  const joined = rk.joinDiscordParty(state, [{ name: "kairo_rl", mmr2: 1470, mmr3: 1450, mmr1: 1210, region: "eu" }], 2);
  assert.equal(joined.ok, true);
  assert.equal(joined.mode, 2);
  assert.deepEqual(joined.joined, ["kairo_rl"]);

  const removed = rk.removeDiscordFriend(state, "kairo_rl");
  assert.equal(removed.ok, true);
  assert.ok((rels.get(relKey(synced.pid, 1)) || 0) < 0, "Removing friend drops relation below zero");
});

test("Hover replyMsg (5 tones x 6), 2v2 Choose Him, Risky Take banter, askPlans & Standing non-demotion (#4, #5, #7, #8)", () => {
  const Dialogue = require("../core/plugins/road-to-pro/dialogue");
  const repTones = Dialogue.getReplyTones();
  assert.equal(repTones.length, 5);
  for (const rt of repTones) assert.ok(rt.phrases.length >= 5, `Reply tone ${rt.id} needs >= 5 phrases`);

  // Standing.gainStanding must NEVER demote a Lv.7 Main Event Pro back to Lv.2 after playing Ranked!
  const st = Standing.createStanding();
  Standing.gainStanding(st, { layer: "main_event", points: 620, currentDate: "2027-02-01" });
  assert.equal(st.level, 7);
  Standing.gainStanding(st, { layer: "ranked", points: 5, currentDate: "2027-02-02" });
  assert.equal(st.level, 7, "Lower-tier Ranked game must NEVER demote earned Scene Standing level");

  const r = {
    name: "slipz",
    teamName: "Carry Me Mafia",
    region: "EU",
    day: "2026-10-10",
    since: "2026-10-01",
    mmr: 1480,
    mmr2: 1480,
    mmr3: 1460,
    chem: 60,
    stack: ["reltay", "AnthoooRL"],
    friends: ["reltay", "AnthoooRL"],
    friendMeta: { reltay: { chem: 72 }, AnthoooRL: { chem: 64 } },
    contacts: [
      { id: "b:1", name: "reltay", mmr: 1490, mmr2: 1490, mmr3: 1470 },
      { id: "b:2", name: "AnthoooRL", mmr: 1520, mmr2: 1520, mmr3: 1500 },
    ],
    feed: [],
    unread: {},
    unreadCh: {},
    softUnreadCh: {},
  };

  // Hover Reply posts quoted replyTo metadata + gets contextual follow-up
  const rep = Discord.handleAction(r, { type: "replyMsg", channel: "general", replyTo: { from: "reltay", text: "ranked is crazy tonight" }, tone: "hype", text: "massive W man" }, r.contacts, []);
  assert.equal(rep.ok, true);
  assert.ok(r.feed.some((m) => m.replyTo && m.replyTo.from === "reltay"));

  // Group Chat: Ask 2v2 Cup Partner -> both respond with choose2v2Candidate -> Choose Him locks partner
  const ask2 = Discord.handleAction(r, { type: "groupPost", kind: "ask2v2cup", text: "who wants to run 2v2 cup with me?" }, r.contacts, []);
  assert.equal(ask2.ok, true);
  const cands = r.feed.filter((m) => m.choose2v2Candidate);
  assert.equal(cands.length, 2, "Both stack teammates should respond with Choose Him buttons");
  const pick = Discord.handleAction(r, { type: "choose2v2Partner", name: "AnthoooRL" }, r.contacts, []);
  assert.equal(pick.ok, true);
  assert.equal(r.cup2v2Partner, "AnthoooRL");

  // Group Chat: [RISKY TAKE] banter flags message risky and returns chemDelta
  const bRisky = Discord.handleAction(r, { type: "groupPost", kind: "banter", risky: true, text: "hot take: 1v1 mains never pass" }, r.contacts, []);
  assert.equal(bRisky.ok, true);
  assert.ok(Number.isFinite(bRisky.chemDelta));
  assert.ok(r.feed.some((m) => m.risky === true));

  // My Stack: askPlans returns commitment & logs reply
  const plans = Discord.handleAction(r, { type: "askPlans", name: "reltay" }, r.contacts, []);
  assert.equal(plans.ok, true);
  assert.equal(plans.commitment, "locked");
  assert.ok(r.mateStats.reltay.lastPlansReply.length > 10);
});
