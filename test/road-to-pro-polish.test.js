"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Lab = require("./fixtures/road-lab");

const road = (n) => require("../core/plugins/road-to-pro/" + n);
const Handles = road("handles");
const Ranks = road("ranks");
const World = road("world");
const Circuit = road("circuit");
const Board = road("board");
const CarBoard = require("../core/plugins/car-presets/board");
const RankedRating = require("../core/plugins/ranked/rating");

test("1. Est. OVR caps unproven ranked grinders below top pros", async () => {
  // Screenshot case: Vokape (1v1 1614, 2v2 2579, 3v3 2027, 6Mans S, no official OVR)
  const vokape = { name: "Vokape", mmr1: 1614, mmr2: 2579, mmr3: 2027, sixRank: "S" };
  const est = Handles.rating(vokape, 0);
  assert.equal(est.official, false);
  assert.ok(est.ovr <= 82, `expected unproven Est. OVR <= 82, got ${est.ovr}`);
  assert.ok(est.high <= 85, `expected unproven Est. OVR high <= 85, got ${est.high}`);

  // Extreme inflated MMR still stays well below top pros (~92)
  const extreme = Handles.rating({ name: "Grinder", mmr2: 2900, mmr3: 2400, sixRank: "S" }, 8);
  assert.ok(extreme.ovr <= 82, `extreme unproven grinder got ${extreme.ovr}`);

  // Real top pros keep their official OVR
  assert.deepEqual(Handles.rating({ name: "zen", ovr: 92, mmr2: 2650 }), { official: true, ovr: 92 });

  // Across a live career's entire member pool, no unproven community member exceeds Est. OVR 82
  const lab = await Lab.start();
  const members = (await lab.view()).scene.members;
  for (const m of members) {
    if (m.ovr) continue;
    const r = Handles.rating(m, 0);
    if (r) assert.ok(r.ovr <= 82 && r.high <= 85, `${m.name} got Est. OVR ${r.ovr} (${r.low}-${r.high})`);
  }
  lab.stop();
});

test("2. Ranked SSL leaderboard world & region ranks stay 100% synced with Discord members", async () => {
  const lab = await Lab.start();
  lab.advance(5);
  const rk = lab.kernel.services.get("ranked");
  const sc = (await lab.view()).scene;
  const byName = new Map(sc.members.map((m) => [m.name.toLowerCase(), m]));

  for (const mode of [1, 2, 3]) {
    const worldLb = await lab.ranked("leaderboard", { mode, region: "world" });
    const rows = worldLb.rows || worldLb.list || [];
    assert.ok(rows.length >= 5, `ranked ${mode}v${mode} world leaderboard should have rows`);
    for (const row of rows.slice(0, 5)) {
      if (row.isUser) continue;
      const m = byName.get(String(row.name).toLowerCase());
      assert.ok(m, `Top #${row.pos} ${mode}v${mode} player ${row.name} must exist in Discord members`);
      const mmrVal = m["mmr" + mode];
      assert.ok(Math.abs(mmrVal - Math.round(row.mmr)) <= 1, `${row.name} ${mode}v${mode} MMR mismatch: member=${mmrVal} lb=${row.mmr}`);
      if (Ranks.rankInfo(mmrVal, mode).family === "ssl") {
        const rkPos = m["rk" + mode];
        assert.ok(Array.isArray(rkPos) && rkPos.length === 2, `${row.name} SSL ${mode}v${mode} must have [world, region] rank`);
        assert.equal(rkPos[0], row.pos, `${row.name} ${mode}v${mode} world rank mismatch: profile=#${rkPos[0]} lb=#${row.pos}`);
        if (row.region) {
          const regLb = await lab.ranked("leaderboard", { mode, region: row.region });
          const regRows = regLb.rows || regLb.list || [];
          const regMatch = regRows.find((x) => x.name.toLowerCase() === row.name.toLowerCase());
          if (regMatch) {
            assert.equal(rkPos[1], regMatch.pos, `${row.name} ${mode}v${mode} ${row.region} rank mismatch: profile=#${rkPos[1]} lb=#${regMatch.pos}`);
          }
        }
      }
    }
  }
  lab.stop();
});

test("3, 4, 5, 6, 7. 1v1 solo Community Tournament: realistic C2-GC2 bots, nick+rank logo, pre-match lineup, no Gentle Mates, Community label", async () => {
  const lab = await Lab.start({ live: true });
  const r = lab.scene();
  // Set user to C3 in 1v1 (1140 MMR), solo with no stack
  r.mmr1 = 1140;
  r.peak1 = 1190;
  r.stack = [];
  r.teamName = null;

  // Find a 1v1 Community Tournament (G-Tier) and advance to its start date
  let cup1v1 = null;
  for (let i = 0; i < 14; i++) {
    const v = await lab.view();
    cup1v1 = v.scene.events.find((e) => e.tier === "G" && e.mode === 1 && e.state?.code === "open" && !e.eligibility);
    if (cup1v1) break;
    lab.advance(1);
  }
  assert.ok(cup1v1, "must find an open 1v1 Community Tournament");

  const reg = await lab.act("cup", { type: "register", eventId: cup1v1.id });
  assert.equal(reg.ok, true, JSON.stringify(reg));

  // Advance to match day
  while (lab.state().currentDate < cup1v1.start) lab.advance(1);

  const v = await lab.view();
  const mine = v.scene.board.mine.find((x) => x.id === cup1v1.id);
  assert.ok(mine, "entry must appear on board.mine");

  // Item 7: solo player & solo bot show their own nicknames (never Free Agent)
  assert.equal(mine.mySide.name, r.name);
  assert.notEqual(mine.mySide.name, "Free Agent");
  assert.equal(mine.mySide.solo, true);
  assert.equal(mine.oppSide.solo, true);
  assert.ok(mine.oppSide.name && mine.oppSide.name !== "Free Agent");

  // Item 5: pre-match opponent strength (1v1 mode MMR + Peak MMR)
  assert.equal(mine.mySide.players.length, 1);
  assert.equal(mine.oppSide.players.length, 1);
  const oppP = mine.oppSide.players[0];
  assert.equal(oppP.name, mine.oppSide.name);
  assert.ok(oppP.mmr >= 950 && oppP.mmr <= 1350, `1v1 Community opponent MMR should be C2-GC3, got ${oppP.mmr}`);
  assert.ok(oppP.peakMmr >= oppP.mmr, `Peak MMR (${oppP.peakMmr}) should be >= current MMR (${oppP.mmr})`);
  if (cup1v1.filter === "C2–GC2") {
    assert.ok(oppP.mmr >= 1050 && oppP.mmr <= 1289, `C2-GC2 1v1 opp MMR must be within 1050..1289, got ${oppP.mmr}`);
  }

  // Launch live match in Rocket League to verify Items 3, 4, 6, 7 end-to-end!
  const playRes = await lab.act("cup", { type: "play", round: mine.round, stageIdx: mine.stageIdx, eventId: cup1v1.id, how: "rl" });
  assert.equal(playRes.ok, true, JSON.stringify(playRes));
  const fx = lab.state().fixtures.find((f) => f.id === playRes.fixtureId);
  assert.ok(fx && fx.rlcRoadCup, "live fixture must carry rlcRoadCup metadata");
  const rc = fx.rlcRoadCup;

  // Item 6: bot difficulty OVR is C2-GC2 boosted (~45..74), NOT top SSL (~88..92) and NOT Bronze (~30)!
  const botRatings = Object.values(rc.bots);
  assert.equal(botRatings.length, 1);
  assert.ok(botRatings[0] >= 40 && botRatings[0] <= 74, `1v1 Community bot OVR should be competitive C2-GC2 (40..74), got ${botRatings[0]}`);

  // Item 7: solo flags & rank icons set on fixture
  assert.equal(rc.myTeam, r.name);
  assert.equal(rc.mySolo, true);
  assert.equal(rc.oppTeam, oppP.name);
  assert.equal(rc.oppSolo, true);
  assert.match(rc.myRankIcon, /^rl\/[a-z-]+(-[1-3])?$/);
  assert.match(rc.oppRankIcon, /^rl\/[a-z-]+(-[1-3])?$/);

  // Item 3, 4, 7: car-presets/board.js profile & teamNames
  const prof = CarBoard.profile(lab.state(), fx.id, { setting: "auto", lang: "en" });
  assert.equal(prof.blue.name, r.name);
  assert.equal(prof.blue.rankIcon, rc.myRankIcon);
  assert.ok(prof.blue.logo);
  assert.equal(prof.orange.name, oppP.name);
  assert.notEqual(prof.orange.tag, "M8");
  assert.equal(prof.orange.rankIcon, rc.oppRankIcon);
  assert.ok(prof.orange.logo);

  const tn = CarBoard.teamNames(lab.state(), fx.id, { lang: "en" });
  assert.equal(tn.blue, r.name);
  assert.equal(tn.orange, oppP.name);

  // Verify rank PNG files exist on disk for both solo sides
  const path = require("node:path");
  for (const ic of [rc.myRankIcon, rc.oppRankIcon]) {
    const p = path.join(__dirname, "..", "core", "assets", "ranks", ...ic.split("/")) + ".png";
    assert.ok(fs.existsSync(p), `rank PNG must exist: ${p}`);
  }

  lab.stop();
});

test("4 & 5. 2v2 non-club stack match: full 2v2 lineup strength & ZERO Gentle Mates M8 leak", async () => {
  const lab = await Lab.start({ live: true });
  Lab.team(lab); // adds 2 teammates and gives a stack name
  const r = lab.scene();
  r.mmr2 = 1520;
  r.mmr = 1520;

  let cup2v2 = null;
  for (let i = 0; i < 14; i++) {
    const v = await lab.view();
    cup2v2 = v.scene.events.find((e) => e.tier === "G" && e.mode === 2 && e.state?.code === "open" && !e.eligibility);
    if (cup2v2) break;
    lab.advance(1);
  }
  assert.ok(cup2v2, "must find an open 2v2 Community Tournament");
  assert.equal((await lab.act("cup", { type: "register", eventId: cup2v2.id })).ok, true);
  while (lab.state().currentDate < cup2v2.start) lab.advance(1);

  // Simulate non-club opponent named "NO COMMS CLUB" (exact screenshot scenario!)
  const en = r.entries[cup2v2.id];
  en.opponent = { ...en.opponent, name: "NO COMMS CLUB", clubId: null, org: false, solo: false };

  const v = await lab.view();
  const mine = v.scene.board.mine.find((x) => x.id === cup2v2.id);
  assert.equal(mine.mySide.players.length, 2);
  assert.equal(mine.oppSide.players.length, 2);
  for (const p of [...mine.mySide.players, ...mine.oppSide.players]) {
    assert.ok(p.name && p.mmr > 0 && p.peakMmr >= p.mmr, `invalid player card: ${JSON.stringify(p)}`);
  }

  const playRes = await lab.act("cup", { type: "play", round: mine.round, stageIdx: mine.stageIdx, eventId: cup2v2.id, how: "rl" });
  assert.equal(playRes.ok, true, JSON.stringify(playRes));
  const fx = lab.state().fixtures.find((f) => f.id === playRes.fixtureId);
  assert.equal(fx.rlcRoadCup.oppTeam, "NO COMMS CLUB");
  assert.equal(fx.rlcRoadCup.oppTag, "NCC");
  assert.equal(fx.rlcRoadCup.realClubId, null);

  const prof = CarBoard.profile(lab.state(), fx.id, { setting: "auto", lang: "en" });
  assert.equal(prof.orange.name, "NO COMMS CLUB");
  assert.equal(prof.orange.tag, "NCC");
  assert.equal(prof.orange.logo, undefined);
  assert.equal(prof.blue.name, r.teamName || r.name);

  lab.stop();
});

test("4. Commentator never calls a non-club cup opponent Gentle Mates or solo player Free Agent", async () => {
  const lab = await Lab.start({ live: true, plugins: ["ranked", "road-to-pro", "commentator"] });
  const s = lab.state();
  // Rename first EU club to Gentle Mates (M8) to replicate exact bug scenario
  const firstClub = s.teams.find((t) => t.id !== s.userTeamId && t.region === "eu");
  firstClub.name = "Gentle Mates";
  firstClub.abbrev = "M8";
  const r = lab.scene();
  r.mmr1 = 1140;
  r.stack = [];
  r.teamName = null;

  let cup1v1 = null;
  for (let i = 0; i < 14; i++) {
    const v = await lab.view();
    cup1v1 = v.scene.events.find((e) => e.tier === "G" && e.mode === 1 && e.state?.code === "open" && !e.eligibility);
    if (cup1v1) break;
    lab.advance(1);
  }
  assert.ok(cup1v1);
  assert.equal((await lab.act("cup", { type: "register", eventId: cup1v1.id })).ok, true);
  while (lab.state().currentDate < cup1v1.start) lab.advance(1);
  const en = r.entries[cup1v1.id];
  const oppNick = en.opponent.roster?.[0]?.name || en.opponent.name;
  const mine = (await lab.view()).scene.board.mine.find((x) => x.id === cup1v1.id);
  const playRes = await lab.act("cup", { type: "play", round: mine.round, stageIdx: mine.stageIdx, eventId: cup1v1.id, how: "rl" });
  assert.equal(playRes.ok, true);
  const fx = lab.state().fixtures.find((f) => f.id === playRes.fixtureId);
  assert.equal(fx.awayId, firstClub.id, "engine placeholder awayId is Gentle Mates");

  // Trigger commentator match-starting + kickoff + goal and verify solo 1v1 bot nick is called (NEVER Gentle Mates / Free Agent!)
  lab.kernel.events.emit("game:match-starting", { state: lab.state(), args: [fx.id, false] });
  lab.kernel.events.emit("bm:stream-score", { my: 0, their: 0, start: true });
  lab.kernel.events.emit("bm:stream-score", { my: 0, their: 1 });
  const cSvc = lab.kernel.services.get("commentator");
  const lines = cSvc.lines();
  assert.ok(lines.length >= 2, `commentator should produce live lines, got ${lines.length}`);
  const allText = lines.map((l) => l.text).join(" | ");
  assert.ok(allText.includes(oppNick), `commentator should call solo bot ${oppNick}: "${allText}"`);
  assert.ok(!allText.includes("Gentle Mates"), `commentator leaked Gentle Mates in lines: "${allText}"`);
  assert.ok(!allText.includes("Free Agent"), `commentator leaked Free Agent in lines: "${allText}"`);

  lab.stop();
});

test("Full Season End-to-End: 365 days of Road-to-Pro (1v1, 2v2, 3v3, 6Mans, RLCS, Ranked sync)", async () => {
  const lab = await Lab.start({ live: true });
  const r = lab.scene();
  const rk = lab.kernel.services.get("ranked");

  let cupsPlayed = 0;
  let cupsByMode = { 1: 0, 2: 0, 3: 0 };
  let sixPlayed = 0;
  let checkedSyncDays = 0;
  let teamFormed = false;

  for (let dayIdx = 0; dayIdx < 365; dayIdx++) {
    const today = lab.state().currentDate;
    const entriesArr = Object.values(r.entries || {}).filter((en) => en && en.status !== "done");
    const hasDue = entriesArr.some((en) => en.event && en.event.start <= today && en.event.end >= today);
    const shouldCheck = dayIdx % 30 === 0 || dayIdx === 364;
    const shouldRegister = !entriesArr.length && (dayIdx === 0 || dayIdx % 4 === 0);

    // After first solo 1v1 cup is done (or day 25), form a full 3-man stack and climb MMR
    if (!teamFormed && (cupsByMode[1] >= 1 || dayIdx >= 25)) {
      Lab.team(lab);
      teamFormed = true;
      r.mmr = 1650;
      r.mmr2 = 1650;
      r.mmr3 = 1620;
    }

    if (shouldCheck || shouldRegister || hasDue) {
      const v = await lab.view();
      const sc = v.scene;
      const b = sc.board;

      // Periodic invariants check every 30 days
      if (shouldCheck) {
        checkedSyncDays++;
        // 1) No unproven community player exceeds Est. OVR 82
        for (const m of sc.members) {
          if (m.ovr) continue;
          const est = Handles.rating(m, 0);
          if (est) assert.ok(est.ovr <= 82, `Day ${dayIdx}: ${m.name} Est. OVR=${est.ovr}`);
        }
        // 2) Ranked #1 2v2 matches Discord members #1 2v2
        const lb2 = await lab.ranked("leaderboard", { mode: 2, region: "world" });
        const top2 = (lb2.rows || lb2.list || []).find((x) => !x.isUser);
        if (top2) {
          const mem = sc.members.find((m) => m.name.toLowerCase() === top2.name.toLowerCase());
          assert.ok(mem, `Day ${dayIdx}: Ranked #1 2v2 ${top2.name} missing from members`);
          if (Ranks.rankInfo(mem.mmr2, 2).family === "ssl") {
            assert.equal(mem.rk2?.[0], top2.pos, `Day ${dayIdx}: ${top2.name} rk2[0]=${mem.rk2?.[0]} vs lb=${top2.pos}`);
          }
        }
      }

      // Play a 1v1 solo cup early while solo (before forming a stack)
      if (!teamFormed && cupsByMode[1] === 0 && !b.mine.length) {
        r.mmr1 = 1145;
        const e1 = sc.events.find((e) => e.tier === "G" && e.mode === 1 && e.state?.code === "open" && !e.eligibility);
        if (e1) {
          const reg = await lab.act("cup", { type: "register", eventId: e1.id });
          if (reg.ok) {
            const m = (await lab.view()).scene.board.mine.find((x) => x.id === e1.id);
            assert.equal(m.mySide.solo, true);
            assert.equal(m.mySide.name, r.name);
          }
        }
      }

      // Register for open 2v2, 3v3, D-Tier, C-Tier, or RLCS events when idle
      if (teamFormed && !b.mine.length) {
        const wantMode = cupsByMode[2] === 0 ? 2 : 3;
        const cand =
          sc.events.find((e) => e.kind === "open" && e.mode === 3 && e.state?.code === "open" && !e.eligibility) ||
          sc.events.find((e) => e.mode === wantMode && e.state?.code === "open" && !e.eligibility) ||
          sc.events.find((e) => e.state?.code === "open" && !e.eligibility);
        if (cand) {
          await lab.act("cup", { type: "register", eventId: cand.id });
        }
      }

      // Play all due cup rounds today
      if (hasDue || b.mine.some((x) => x.due && x.ready && !x.live)) {
        let guard = 0;
        while (guard++ < 12) {
          const cur = (await lab.view()).scene.board.mine.find((x) => x.due && x.ready && !x.live);
          if (!cur) break;
          assert.ok(cur.mySide && cur.mySide.players.length === cur.mode, `Day ${dayIdx}: invalid mySide for ${cur.title}`);
          assert.ok(cur.oppSide && cur.oppSide.players.length === cur.mode, `Day ${dayIdx}: invalid oppSide for ${cur.title}`);
          for (const p of cur.oppSide.players) {
            assert.ok(Number.isFinite(p.mmr) && p.mmr > 0, `Day ${dayIdx}: bad opp MMR for ${p.name}`);
            assert.ok(Number.isFinite(p.peakMmr) && p.peakMmr >= p.mmr, `Day ${dayIdx}: bad opp Peak MMR for ${p.name}`);
          }
          const res = await lab.act("cup", { type: "play", round: cur.round, stageIdx: cur.stageIdx, eventId: cur.id, how: "sim" });
          assert.equal(res.ok, true, `Day ${dayIdx}: cup play failed: ${JSON.stringify(res)}`);
          if (res.finished) {
            cupsPlayed++;
            cupsByMode[cur.mode] = (cupsByMode[cur.mode] || 0) + 1;
          }
        }
      }
    }

    // Periodically play a 6Mans lobby to exercise the 6Mans flow
    if (dayIdx % 45 === 10 && !r.six?.lobby) {
      const q = await lab.act("sixmans", { type: "queue" });
      if (q.ok && r.six?.lobby) {
        const sim = await lab.act("sixmans", { type: "play", how: "sim" });
        if (sim.ok) sixPlayed++;
      }
    }

    // Rest if energy gets low
    if (r.life?.energy < 45 && (r.life?.slots?.length || 0) < 3) {
      await lab.act("plan", { type: "rest", version: r.life.version });
    }

    lab.advance(1);
  }

  assert.ok(cupsPlayed >= 4, `expected >= 4 cups finished across season, got ${cupsPlayed}`);
  assert.ok(cupsByMode[1] >= 1, `expected >= 1 solo 1v1 cup played, got ${cupsByMode[1]}`);
  assert.ok(cupsByMode[2] >= 1, `expected >= 1 2v2 cup played, got ${cupsByMode[2]}`);
  assert.ok(cupsByMode[3] >= 1, `expected >= 1 3v3 cup played, got ${cupsByMode[3]}`);
  assert.ok(sixPlayed >= 1, `expected >= 1 6Mans series played, got ${sixPlayed}`);
  assert.ok(checkedSyncDays >= 12, `expected 12+ monthly sync checks, got ${checkedSyncDays}`);
  assert.ok(Object.keys(r.circuit || {}).length >= 6, `expected full RLCS circuit records, got ${Object.keys(r.circuit || {}).length}`);
  lab.stop();
});

test("D1 start clamp, D1-C1 capped tournaments, oversubscribed quals/byes, longer brackets, authentic titles & new cup HUD", async () => {
  // Item 5: Starting MMR below Diamond I is clamped to Diamond I (810 in 1v1, 835 in 2v2/3v3)
  const lab = await Lab.start({ live: true, tier: 12, start: { mmr1: 600, mmr2: 700, mmr3: 700 } });
  const r = lab.scene();
  assert.ok(r.mmr1 >= 810, `1v1 start MMR should clamp to >= 810 (D1), got ${r.mmr1}`);
  assert.ok(r.mmr2 >= 835, `2v2 start MMR should clamp to >= 835 (D1), got ${r.mmr2}`);
  assert.ok(r.mmr3 >= 835, `3v3 start MMR should clamp to >= 835 (D1), got ${r.mmr3}`);

  // Item 4 & 6: D1 player has eligible D1-C1 Community Tournaments with >= 4 stages (not 3!)
  r.mmr1 = 830; // Diamond I in 1v1
  const v = await lab.view();
  const d1Cup = v.scene.events.find((e) => e.tier === "G" && e.mode === 1 && e.filter === "D1–C1" && e.state?.code === "open" && !e.eligibility && e.start >= lab.state().currentDate);
  assert.ok(d1Cup, "Diamond I player must have an open D1-C1 1v1 Community Tournament");
  assert.ok(d1Cup.stages.length >= 4, `Community cup should have >= 4 stages, got ${d1Cup.stages.length}: ${d1Cup.stages.join(", ")}`);

  // Cap enforcement: GC1 player (1200 in 1v1) is blocked from D1-C1
  assert.match(World.checkEligibility({ ...r, mmr1: 1200 }, d1Cup), /D1–C1 MMR cap/);

  // Register as D1 player -> verify opponents are D1-C1 (810..1049)
  assert.equal((await lab.act("cup", { type: "register", eventId: d1Cup.id })).ok, true);
  const en = r.entries[d1Cup.id];
  assert.ok(en.opponent.mmr >= 810 && en.opponent.mmr <= 1049, `D1-C1 1v1 opponent MMR out of range: ${en.opponent.mmr}`);

  // Item 6: Oversubscribed cup with Open Qualifiers gives top MMR seeds byes and puts lower MMR seeds in Open Qualifiers
  const overEv = {
    id: "EU:test:over:1",
    name: "Oversubscribed Cup",
    title: "Oversubscribed Cup #1",
    tier: "G",
    mode: 1,
    region: "EU",
    filter: "Open",
    stages: ["Open Qualifiers", "Round of 16", "Quarterfinals", "Semifinals", "Grand Final"],
    bestOf: 3,
  };
  const lowDraw = Circuit.start({ ...r, mmr1: 820 }, overEv, [], "EU", v.scene.members);
  assert.equal(lowDraw.oversubscribed, true);
  assert.equal(lowDraw.totalEntrants, 24);
  assert.equal(lowDraw.byeCount, 8);
  assert.equal(Circuit.where(lowDraw, overEv).label, "Open Qualifiers", "low-MMR seed plays Open Qualifiers");

  const highDraw = Circuit.start({ ...r, mmr1: 1600 }, overEv, [], "EU", v.scene.members);
  assert.equal(Circuit.where(highDraw, overEv).label, "Round of 16", "top-MMR seed gets direct bye to Round of 16");

  // Item 7: No fake "S15 CHAMPION" titles ever generated; C2-C3 gets real Champ tourneys / legacy GC
  const TitlesRewards = require("../core/plugins/titles/rewards");
  const cat = JSON.parse(fs.readFileSync(require("node:path").join(__dirname, "..", "core", "plugins", "titles", "rl-titles.json"), "utf8"));
  const pools = TitlesRewards.lobbyPools(cat);
  let sawChampTour = 0, sawOldGc = 0;
  for (let i = 0; i < 300; i++) {
    const t = TitlesRewards.lobbyTitle(`c3_player_${i}`, 17, pools, "en", { mmr: 1380, peakMmr: 1410 });
    if (!t) continue;
    assert.ok(!/^S\d+ CHAMPION$/i.test(t.text || ""), `fake Champion season title generated: ${t.text}`);
    if (/^(AutoTour|Pentathlon)_\d+_Champion_/.test(t.id)) sawChampTour++;
    if (/Grand.?Champion/i.test(t.id)) sawOldGc++;
  }
  assert.ok(sawChampTour > 20, `C3 should wear real Champion tourney titles, got ${sawChampTour}`);
  assert.ok(sawOldGc > 10, `C3 should occasionally wear legacy GC titles, got ${sawOldGc}`);

  // Item 10: Road Cup generates Nexus post-match menuReport (people with rank codes & logos!)
  while (lab.state().currentDate < d1Cup.start) lab.advance(1);
  const mine = (await lab.view()).scene.board.mine.find((x) => x.id === d1Cup.id);
  const playRes = await lab.act("cup", { type: "play", round: mine.round, stageIdx: mine.stageIdx, eventId: d1Cup.id, how: "rl" });
  assert.equal(playRes.ok, true);
  const fx = lab.state().fixtures.find((f) => f.id === playRes.fixtureId);
  assert.ok(Array.isArray(fx.rlcRoadCup.blue) && fx.rlcRoadCup.blue.length === 1);
  assert.ok(Array.isArray(fx.rlcRoadCup.orange) && fx.rlcRoadCup.orange.length === 1);
  const os = require("node:os");
  const tmpBm = fs.mkdtempSync(require("node:path").join(os.tmpdir(), "rlc-bm-"));
  lab.game.run("bmRoot = __v", tmpBm);
  const rep = lab.kernel.services.get("road-to-pro").menuReport(lab.state(), fx);
  assert.ok(rep && Array.isArray(rep.people) && rep.people.length === 2, `cup menuReport must have 2 people for Nexus HUD: ${JSON.stringify(rep)}`);
  assert.ok(rep.people.every((p) => p.name && p.mmr > 0 && p.code && p.logo));
  fs.rmSync(tmpBm, { recursive: true, force: true });

  lab.stop();
});
