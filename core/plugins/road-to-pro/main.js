"use strict";

/**
 * Road to Pro 2.0 (main process, player careers):
 *  - Clean Free Agent start (purging all SK Gaming / temp-club social leaks on Day 1)
 *  - Evaluated Rating (no initial Pro OVR; top-left HUD locked until club signing or first D-Tier run)
 *  - Dual-axis Scene Standing, Peak Legacy / Current Form decay, Team Prestige & Realistic Grind Lock
 *  - 600-team hybrid regional world + BoostBase seasonal D/C/B-Tier + Grassroots G-Tier + RLCS A/S-Tier
 *  - Playable RL6Mans (Rank E..X, S) & playable Discord Tournament matches (Play in RL OR Simulate)
 *  - Authentic 4-column multi-server Discord hub pulling ALL Diamond I+ players from BoostHub's Ranked world
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const L = require("./logic");
const Circuit=require("./circuit");
const Recruit=require("./recruit");
const Power=require("./power");
const Pro=require("./pro");
const Life=require("./life");
const Board=require("./board");
const Career = require("./career");
const Standing = require("./standing");
const World = require("./world");
const SixMans = require("./sixmans");
const Discord = require("./discord");
const Ranks = require("./ranks");
const Handles = require("./handles");
const Emblems = require("./emblems");
const Dialogue = require("./dialogue");
const ExtendedPool = require("./extended-pool");
const duoModule = require("./duo");
const { makeDuo, gamesOf } = duoModule;
const Growth = require("./growth");

let RankedRating = null;
try {
  RankedRating = require("../ranked/rating");
} catch {
  RankedRating = null;
}

const LIVE_HOOKS = [
  "league:withIntlStats",
  "league:applySeriesResult",
  "league:adjustUserStrength",
  "league:socialAfterMatch",
  "league:openUserPostPrompt",
  "league:nextUserSeries",
  "league:applyUserResult",
];
const TOP = 5000;
const INVITE_DAYS = 7;
const OFFER_DAYS = 8;
const COOL_DAYS = 30;
/** as many skipped days as ranked's own world catches up on */
const MAX_CATCH_UP = 14;
const MAX_HISTORY = 25;

module.exports = function activate(ctx) {
  const log = ctx.log;
  const store = ctx.store.define({
    version: 2,
    defaults: () => ({
      active: false,
      teamId: null,
      since: null,
      invite: null,
      trial: null,
      offer: null,
      cool: {},
      history: [],
      signed: null,
      seq: 0,
      scene: null,
    }),
  });

  const data = (state) => {
    const d = store.get(state);
    if (!d.cool || typeof d.cool !== "object" || Array.isArray(d.cool)) d.cool = {};
    if (!Array.isArray(d.history)) d.history = [];
    if (!Number.isFinite(d.seq)) d.seq = 0;
    Career.migrate(d.scene);
    return d;
  };
  const fn = (scope, name) => {
    try {
      const f = ctx.game.get(scope, name);
      return typeof f === "function" ? f : null;
    } catch {
      return null;
    }
  };
  const league = (name) => fn("league", name);
  const safe = (what, run, fallback) => {
    try {
      return run();
    } catch (e) {
      log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const setting = (key, state) => {
    try {
      return ctx.settings.get(key, state);
    } catch {
      return undefined;
    }
  };
  const t = (o, vars) =>
    typeof ctx.t === "function"
      ? ctx.t(o, vars)
      : String((o && (o.en || o.de)) || "").replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));

  const player = (state, id) => (state && Array.isArray(state.players) ? state.players.find((p) => p && p.id === id) : null) || null;
  const team = (state, id) => (state && Array.isArray(state.teams) ? state.teams.find((x) => x && x.id === id) : null) || null;
  const user = (state) => (state ? player(state, state.userPlayerId) : null);
  const isPlayerCareer = (state) => !!state && Array.isArray(state.teams) && state.userPlayerId != null && ctx.career.isPlayer(state);
  const faTeam = (state) => (state && Array.isArray(state.teams) ? state.teams.find((x) => x && x.rlcFreeAgent) : null) || null;
  const onRoad = (state) => {
    if (!isPlayerCareer(state)) return false;
    const fa = faTeam(state);
    const u = user(state);
    return !!fa && !!u && u.teamId === fa.id && state.userTeamId === fa.id;
  };
  const ratingOf = (p) => {
    const eff = league("effRating");
    return Number(eff ? safe("effRating", () => eff(p), p.rating) : p.rating) || 0;
  };
  const rankedSvc = () => (ctx.services.has("ranked") ? ctx.services.get("ranked") : null);

  // a friend on the same road (co-op): in the team, in the matches, with a word in what comes next (duo.js)
  const duo = makeDuo({
    ctx, log, safe, faTeam, userOf: user, ranked: rankedSvc,
    dataOf: (state) => (isPlayerCareer(state) ? data(state) : null),
    cardOf: (state, r, en) => entryCardInfo(state, r, en),
    setUp: (state, r) => {
      syncStackToFaTeam(state, r, []);
      loseCore(state, r);
      syncBadge(state, r);
    },
  });
  /** an action of the window; the friends of the road see what it changed */
  const action = (name, run, opts) =>
    ctx.actions.register(
      name,
      (q) => {
        const out = run(q);
        Promise.resolve(out).then(() => duo.changed(), () => {});
        return out;
      },
      opts
    );

  function inbox(state, title, body, extra) {
    const push = league("pushInbox");
    if (push) safe("pushInbox", () => push(state, { type: "news", title, body, ...(extra || {}) }));
  }
  function remember(state, d, kind, extra) {
    d.history.unshift({ kind, date: state.currentDate, ...extra });
    if (d.history.length > MAX_HISTORY) d.history.length = MAX_HISTORY;
  }

  // ------------------------------------------------------------------ Scene State Init & Sync

  function createScene(state, region, opts = {}) {
    const reg = String(region || "eu").toUpperCase();
    const subs = World.SUB_REGIONS[reg] || [reg];
    const clampStart = (val, min) => (Number.isFinite(Number(val)) && Number(val) > 0 ? Math.max(min, Math.round(Number(val))) : 0);
    const m1 = clampStart(opts.mmr1, 810);
    const m2 = clampStart(opts.mmr2, 835);
    const m3 = clampStart(opts.mmr3, 835);
    const startMmr = m2 || m3 || 1450;
    const u = user(state);
    const r = {
      since: state.currentDate,
      day: state.currentDate,
      region: reg,
      subRegion: opts.subRegion && subs.includes(opts.subRegion) ? opts.subRegion : subs[0],
      name: (u && u.name) || "Player",
      age: Number(u && u.age) || Number(opts.age) || 15,
      student: false,
      mmr: startMmr,
      startMmr,
      mmr1: m1,
      mmr2: m2,
      mmr3: m3,
      peakMmr: startMmr,
      rankedGamesPlayed: 0,
      rankedStreak: 0,
      consistency: 1,
      debutGWin: false,
      carryFlag: false,
      gWins: 0,
      bestTierIdx: -1,
      provenTier: 0,
      cash: 0,
      club: null,
      officialTeam: false,
      teamName: null,
      rebranded: false,
      pendingRebrand: false,
      crest: null,
      stack: [],
      chem: 45,
      wikiUnlocked: false,
      wikiDate: null,
      officialOvr: null,
      titleUnlocked: null,
      entries: {}, // eventId -> { event, stageIdx, opponent, rounds: [], status: "scheduled"|"active"|"done" }
      archive: [],
      series: {},
      world: {},
      worldWeek: -1,
      feed: [],
      unread: {},
      unreadCh: { "hub:g-tier-cups": 1, "rlcs:announcements": 1 },
      servers: [],
      friends: [],
      contacts: [],
      dilemma: null,
      poach: null,
      poachingEnabled: true,
      pacing: Standing.createPacing(opts.pacingMode || opts.pacing || "realistic"),
      standing: Standing.createStanding(),
      six: SixMans.createSixMansState(startMmr, state.currentDate),
      creatorOffer: null,
      creatorRecording: false,
      creatorGamesLeft: 0,
      creatorVideoDone: false,
      lastDTierPlayoffs: null,
    };
    return r;
  }

  function syncRankedSnapshot(state, r) {
    if (!r) return;
    const u = user(state);
    if (u) {
      r.name = u.name || r.name;
      r.age = Number(u.age) || r.age;
    }
    const rk = rankedSvc();
    const list = rk && typeof rk.standing === "function" ? safe("ranked standing", () => rk.standing(), null) : null;
    let hasRealMmr = false;
    if (Array.isArray(list)) {
      const m1 = list.find((x) => x && x.mode === 1);
      const m2 = list.find((x) => x && x.mode === 2);
      const m3 = list.find((x) => x && x.mode === 3);
      if (m1 && Number.isFinite(m1.mmr) && m1.mmr > 0) {
        r.mmr1 = Math.round(m1.mmr);
        if (Number.isFinite(m1.peak) && m1.peak > 0) r.peak1 = Math.max(r.peak1 || 0, Math.round(m1.peak), r.mmr1);
        hasRealMmr = true;
      }
      if (m2 && Number.isFinite(m2.mmr) && m2.mmr > 0) {
        r.mmr2 = Math.round(m2.mmr);
        if (Number.isFinite(m2.peak) && m2.peak > 0) r.peak2 = Math.max(r.peak2 || 0, Math.round(m2.peak), r.mmr2);
        hasRealMmr = true;
      }
      if (m3 && Number.isFinite(m3.mmr) && m3.mmr > 0) {
        r.mmr3 = Math.round(m3.mmr);
        if (Number.isFinite(m3.peak) && m3.peak > 0) r.peak3 = Math.max(r.peak3 || 0, Math.round(m3.peak), r.mmr3);
        hasRealMmr = true;
      }
      const bestTeam = Math.max(r.mmr2 || 0, r.mmr3 || 0);
      if (bestTeam > 0) {
        r.mmr = bestTeam;
        r.peakMmr = Math.max(r.peakMmr || 0, bestTeam);
      }
      // Count ONLY real played matches (w + l) — NEVER synthetic setUserMmr placement.played on Day 1!
      const gamesSum = [m1, m2, m3].reduce((s, m) => s + (m ? (Number(m.w) || 0) + (Number(m.l) || 0) : 0), 0);
      if (gamesSum > (r.rankedGamesPlayed || 0)) r.rankedGamesPlayed = gamesSum;
      // RL6Mans Rank Check: climbing Ranked MMR promotes up to Rank A automatically (Rank X and S must be earned in the lobbies)
      if (r.six && !r.six.calibrated && !r.six.lobby && (r.rankedGamesPlayed || 0) >= 3 && bestTeam >= 1715) {
        r.six.calibrated=true;
        const order = SixMans.SIX_RANKS.map((x) => x.id);
        const targetRank = bestTeam >= 1950 ? "A" : "B";
        if (order.indexOf(targetRank) > order.indexOf(r.six.rank || "C")) {
          r.six.rank = targetRank;
          if (order.indexOf(targetRank) > order.indexOf(r.six.peakRank || "C")) r.six.peakRank = targetRank;
          Discord.post(r, "general", `${r.name} passed the RL6Mans Rank Check and promoted to Rank ${targetRank}!`, "6Mans Bot");
        }
      }
      const bestPos = [m2, m3, m1]
        .map((m) => (m && m.regionPos && Number.isFinite(m.regionPos.rank) ? m.regionPos.rank : Number.isFinite(m && m.regionPos) ? m.regionPos : null))
        .filter((x) => x != null)
        .sort((a, b) => a - b)[0];
      r.rankedRegionRank = bestPos ?? null;
    }
    r._hasRealMmr = hasRealMmr;
    syncBadge(state, r);
  }

  /** points earned since the last rating (training, won series) stay: the official rating follows the player up */
  function keepEarned(r, u) {
    const now = Math.round(Number(u && u.rating) || 0);
    if (!r.club && r.wikiUnlocked && r.officialOvr && now > r.officialOvr) r.officialOvr = now;
  }

  /**
   * A won series raises the player's own rating, as the club's do in the game (growth.js). games: his { goals, assists }
   * of each game, none for a simulated series. Returns the rating points it brought.
   */
  function seriesGrowth(state, r, { kind, tier = null, won, title, games = [] }) {
    const u = user(state), grant = league("grantXp");
    if (!r || !u || !won || typeof grant !== "function" || setting("winGrowth", state) === false) return 0;
    const weight = Growth.take(r, state.currentDate, Growth.weightOf(kind, tier));
    if (!(weight > 0)) return 0;
    const before = Number(u.rating) || 0;
    safe("series growth", () => grant(state, Growth.xpFor(weight, Growth.perGame(games))), 0);
    const up = (Number(u.rating) || 0) - before;
    if (up > 0) Life.note(r, `Overall ${before} → ${u.rating} · ${title}`);
    keepEarned(r, u);
    return up;
  }

  function syncBadge(state, r) {
    const u = user(state);
    if (!u || !r) return;
    keepEarned(r, u);
    if (r.club) {
      u.roadBadge = { unlocked: true, ovr: Math.round(ratingOf(u)), club: r.club, crest: null };
    } else if (r.wikiUnlocked && r.officialOvr) {
      u.roadBadge = { unlocked: true, ovr: r.officialOvr, club: r.teamName || "Free Agent", crest: r.crest || null };
      // Keep engine rating synced with evaluated OVR once unlocked
      u.rating = r.officialOvr;
      if (u.ratingExact != null) u.ratingExact = r.officialOvr;
    } else {
      u.roadBadge = { unlocked: false, ovr: null, club: r.teamName || "Free Agent", crest: r.crest || null };
    }
    u.roadMatchDay = matchDayOf(state);
    u.roadNextEvent = u.roadMatchDay ? null : nextEventOf(state);
    // Keep Free Agent team name synced with user's custom stack name for Team tab & fixtures
    const fa = faTeam(state);
    if (fa && !r.club) {
      fa.name = r.teamName || "Free Agent";
      fa.abbrev = r.crest?.tag || (r.teamName ? r.teamName.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 3) : "FA");
    }
  }

  function getPeers(state) {
    const rk = rankedSvc();
    if (rk && typeof rk.peers === "function") {
      const list = safe("ranked peers", () => rk.peers(state), []);
      if (Array.isArray(list) && list.length) return list;
    }
    return (state.players || [])
      .filter((p) => p && p.id !== state.userPlayerId && p.teamId >= 0 && p.rating >= 60)
      .map((p) => ({ id: p.id, rating: ratingOf(p), mmr: Math.round(ratingOf(p) * 26) }));
  }

  function getDiscordPool(state, region) {
    const rk = rankedSvc();
    const regLow = String(region || "eu").toLowerCase();
    const pool = [];
    if (rk && typeof rk.discordPool === "function") {
      const list = safe("ranked discordPool", () => rk.discordPool(state, regLow), []);
      if (Array.isArray(list)) pool.push(...list);
    }
    // Always ensure ALL global career pros & subs are present with real playerId + clubTag (for player-photos!)
    const byId = new Set(pool.map((x) => x.playerId).filter((x) => x != null));
    for (const p of state.players || []) {
      if (!p || p.id === state.userPlayerId || p.retired || byId.has(p.id)) continue;
      const tm = team(state, p.teamId);
      if (!tm || tm.rlcFreeAgent || tm.national || tm.duelSide) continue;
      const pReg = String(tm.region || "eu").toLowerCase();
      const rVal = ratingOf(p);
      const mmr2 = Math.round(1100 + Math.max(0, rVal - 45) * 32);
      pool.push({
        id: `p:${p.id}`,
        playerId: p.id,
        name: p.name,
        region: pReg,
        isHomeRegion: pReg === regLow,
        mmr: mmr2,
        mmr2,
        mmr3: Math.max(835, mmr2 - 55),
        mmr1: Math.max(700, Math.round(mmr2 * 0.68)),
        peakMmr: mmr2 + 50,
        peakMode: "2v2",
        pro: rVal >= 72,
        semi: rVal >= 60 && rVal < 72,
        club: tm.name,
        clubId: tm.id,
        clubTag: tm.abbrev || null,
      });
    }
    return pool;
  }

  // ------------------------------------------------------------------ Day-1 SK Gaming / Temp Club Cleanup

  /**
   * Purge all traces of the temporary weakest club (e.g., SK Gaming in EU) that startPlayerCareer
   * briefly placed the user into before Road to Pro moved them to Free Agent.
   */
  function cleanStartClubLeak(state, from, u) {
    if (!state || !from || !u) return;
    const fromPlayerIds = new Set((from.playerIds || []).map(Number));
    const fromKeys = new Set([`t${from.id}`, `c${from.id}`, ...[...fromPlayerIds].map((id) => `p${id}`)]);

    if (state.social && typeof state.social === "object") {
      if (Array.isArray(state.social.follows)) {
        state.social.follows = state.social.follows.filter((k) => !fromKeys.has(String(k)));
      }
      if (Array.isArray(state.social.followedBy)) {
        state.social.followedBy = state.social.followedBy.filter((entry) => {
          const k = String(entry && typeof entry === "object" ? entry.key : entry);
          return !fromKeys.has(k);
        });
      }
      const isLeakPost = (p) =>
        p &&
        (p.teamId === from.id ||
          p.targetId === u.id ||
          p.mention === true ||
          fromPlayerIds.has(Number(p.authorId)) ||
          fromKeys.has(String(p.authorKey || "")) ||
          (typeof p.text === "string" && (p.text.includes(from.name) || (u.name && p.text.includes(u.name)))));
      if (Array.isArray(state.social.posts)) state.social.posts = state.social.posts.filter((p) => !isLeakPost(p));
      if (Array.isArray(state.social.archive)) state.social.archive = state.social.archive.filter((p) => !isLeakPost(p));
    }

    // Purge Day-1 news articles like "SK Gaming signed unknown slipz"
    const isLeakNews = (n) => {
      if (!n) return false;
      const blob = [n.title, n.headline, n.body, n.text, n.sub].filter((x) => typeof x === "string").join(" ");
      return n.teamId === from.id || (from.name && blob.includes(from.name)) || (u.name && blob.includes(u.name));
    };
    if (Array.isArray(state.news)) state.news = state.news.filter((n) => !isLeakNews(n));
    if (Array.isArray(state.headlines)) state.headlines = state.headlines.filter((n) => !isLeakNews(n));
    if (Array.isArray(state.careerLog)) state.careerLog = state.careerLog.filter((n) => !isLeakNews(n));

    if (Array.isArray(state.inbox)) {
      state.inbox = state.inbox.filter(
        (m) =>
          !(
            m &&
            (m.type === "welcome" ||
              m.clubId === from.id ||
              (typeof m.title === "string" && m.title.includes(from.name)) ||
              (typeof m.body === "string" && m.body.includes(from.name)))
          )
      );
    }

    // Clear auto-generated career relations with SK Gaming's players
    if (ctx.career && typeof ctx.career.relations === "function") {
      try {
        const rels = [
          ...(ctx.career.relations({ from: u.id }) || []),
          ...(ctx.career.relations({ to: u.id }) || []),
        ];
        for (const r of rels) {
          if (fromPlayerIds.has(Number(r.from)) || fromPlayerIds.has(Number(r.to))) {
            if (typeof ctx.career.setRelation === "function") {
              ctx.career.setRelation(r.from, r.to, 0);
            } else if (typeof ctx.career.addRelation === "function" && r.score) {
              ctx.career.addRelation(r.from, r.to, -r.score);
            }
          }
        }
      } catch {
        /* ignore if career relations helper differs in tests */
      }
    }
  }

  // ------------------------------------------------------------------ Start Road to Pro

  let pendingSetupOpts = null;

  /** the user's own "club" while without one: a team of the save that no manager, market or table touches */
  function freeTeam(state, u, from) {
    const id = Math.max(...state.teams.map((x) => Number(x.id) || 0)) + 1;
    const fa = {
      ...from,
      id,
      name: "Free Agent",
      abbrev: "FA",
      logo: null,
      colors: ["#efbd59", "#121722"],
      playerIds: [u.id],
      lineup: [u.id],
      budget: 0,
      wageBudget: 0,
      followers: 0,
      manager: from.manager && typeof from.manager === "object" ? { ...JSON.parse(JSON.stringify(from.manager)), id: -1, name: "-", pressure: 0 } : null,
      rlcFreeAgent: true,
    };
    for (const k of Object.keys(fa)) if (Array.isArray(fa[k]) && !["playerIds", "lineup", "colors"].includes(k)) fa[k] = [];
    state.teams.push(fa);
    for (const club of state.teams)
      if (club !== fa && !club.national && !club.duelSide && club.playerIds?.includes(u.id)) {
        club.playerIds = club.playerIds.filter((x) => x !== u.id);
        if (Array.isArray(club.lineup)) club.lineup = club.lineup.filter((x) => x !== u.id);
      }
    u.teamId = id;
    u.contractSeasons = 9;
    u.wage = 0;
    state.userTeamId = id;
    state.careerRole = { clubId: id, role: "starter", season: state.season };
    return fa;
  }

  /**
   * The contract is over and the player stays without a club. The career goes on: friends, points, archive, 6Mans and
   * the scene's memory stay as they are. Only what the club owned (its entries, its status) ends with it.
   */
  function goFree(state) {
    if (!isPlayerCareer(state) || faTeam(state)) return ERR("career");
    const d = data(state), r = d.scene, u = user(state);
    if (!r || !u) return ERR("road");
    if (!state.freeAgency) return ERR("contract", "Your contract is still running.");
    const from = team(state, state.freeAgency.from) || team(state, u.teamId) || state.teams.find((x) => !x.national && !x.duelSide);
    const along = duo.people(state).filter((p) => p.teamId === from.id);
    const fa = freeTeam(state, u, from);
    for (const p of along) duo.detach(state, p);
    state.freeAgency = null;
    for (const en of Object.values(r.entries)) Life.note(r, "Withdrawn on transfer · " + en.event.title, en.event.id);
    r.entries = {};
    // the rating he leaves the club with, not the one he came with (syncBadge writes officialOvr into the save)
    r.officialOvr = Math.round(Number(u.rating) || r.officialOvr);
    r.club = null;
    r.officialTeam = false;
    r.officialCore = null;
    r.stack = [];
    r.teamName = null;
    r.autoRefused = {};
    r.life.appearances = r.life.rotation = r.life.coach = null;
    r.life.openToMove = false;
    Life.note(r, "Back on the free agent market");
    r.life.version++;
    Object.assign(d, { active: true, teamId: fa.id, invite: null, trial: null, offer: null });
    d.cool[from.id] = L.addDays(state.currentDate, COOL_DAYS);
    remember(state, d, "start", { from: from.name });
    Pro.floor(r);
    duo.sync(state, r);
    syncBadge(state, r);
    safe("save", () => ctx.game.save());
    return { ok: true, teamId: fa.id };
  }
  function startNew(state, fresh, opts = null) {
    if (!isPlayerCareer(state) || faTeam(state)) return { ok: false, why: "career" };
    const u = user(state);
    const from = u ? team(state, u.teamId) : null;
    if (!u || !from) return { ok: false, why: "career" };

    const cfg = opts || pendingSetupOpts || {};
    pendingSetupOpts = null;

    const along = duo.people(state).filter((p) => p.teamId === from.id);
    const fa0 = freeTeam(state, u, from), { id } = fa0;
    for (const p of along) duo.detach(state, p);
    if (fresh && Number.isInteger(Number(cfg.age)) && Number(cfg.age) >= 13 && Number(cfg.age) <= 15) {
      u.age = Number(cfg.age);
    }
    if (fresh) {
      u.rating = 50;
      if (u.ratingExact != null) u.ratingExact = 50;
    }

    // Fix Bug #2: Completely purge SK Gaming / temporary club followers, follows, posts, inbox & relations
    cleanStartClubLeak(state, from, u);

    // Apply starting MMRs chosen in Career Setup directly to BoostHub's Ranked plugin (min Diamond I per mode)
    const rk = rankedSvc();
    if (fresh && rk && typeof rk.setUserMmr === "function") {
      if (Number.isFinite(Number(cfg.mmr1)) && Number(cfg.mmr1) > 0) safe("setMmr1", () => rk.setUserMmr(1, Math.max(810, Number(cfg.mmr1)), state));
      if (Number.isFinite(Number(cfg.mmr2)) && Number(cfg.mmr2) > 0) safe("setMmr2", () => rk.setUserMmr(2, Math.max(835, Number(cfg.mmr2)), state));
      if (Number.isFinite(Number(cfg.mmr3)) && Number(cfg.mmr3) > 0) safe("setMmr3", () => rk.setUserMmr(3, Math.max(835, Number(cfg.mmr3)), state));
    }

    const d = data(state);
    const scene = createScene(state, from.region || "eu", cfg);
    World.tickWorld(scene, state, (ch, text) => Discord.post(scene, ch, text, "BoostHub"));
    syncRankedSnapshot(state, scene);
    Career.migrate(scene);
    Career.season(scene, Number(state.season) || 1);
    rlcsDay(state, scene);
    d.scene = scene;
    Life.init(scene);
    duo.sync(state, scene);
    Object.assign(d, { active: true, teamId: id, since: state.currentDate, invite: null, trial: null, offer: null, cool: {}, signed: null });

    if (fresh) remember(state, d, "start-new", {});
    else remember(state, d, "start", { from: from.name });

    inbox(
      state,
      t({ de: "Road to Pro: du bist Free Agent", en: "Road to Pro: you are a free agent" }),
      t({
        de: "Kein Verein, kein Pro-OVR: nur dein MMR, Ranked, 6Mans und Discord. Bau dir einen Stack, hol dir Turniersiege und verdiene dir deine Bewertung.",
        en: "No club, no Pro OVR: just your MMR, Ranked, 6Mans, and Discord. Build a stack, enter grassroots cups, and earn your evaluation.",
      })
    );
    log.info(`road to pro 2.0: ${u.name} starts clean as a free agent (purged ${from.name}, team ${id})`);
    return { ok: true, teamId: id };
  }

  const ARM_MS = 10 * 60 * 1000;
  let armed = 0;
  function armNew(state, opts = null) {
    pendingSetupOpts = opts && typeof opts === "object" ? { ...opts } : null;
    if (isPlayerCareer(state) && state.userTeamId != null && user(state)) return startNew(state, true, pendingSetupOpts);
    armed = Date.now();
    log.info("road to pro: armed for new player career");
    return { ok: true, armed: true };
  }

  for (const id of ["engine:startPlayerCareer", "league:startPlayerCareer"]) {
    if (!ctx.hooks.has(id)) continue;
    ctx.hooks.after(
      id,
      (r, args) => {
        const state = args && args[0];
        if (armed && Date.now() - armed < ARM_MS && state && typeof state === "object") {
          armed = 0;
          safe("startNew", () => startNew(state, true, pendingSetupOpts));
        }
        return r;
      },
      { anyCareer: true }
    );
  }

  // ------------------------------------------------------------------ Keep Free Agent Team Isolated

  if (ctx.hooks.has("league:aiManages")) {
    ctx.hooks.around("league:aiManages", (next, state, tm, ...rest) => (tm && tm.rlcFreeAgent ? false : next(state, tm, ...rest)), { anyCareer: true, priority: TOP });
  }
  // the clubs' events are drawn without the free agent's team: its Opens, Majors and Worlds are the ones of the scene
  if (ctx.hooks.has("league:eventField")) {
    ctx.hooks.around(
      "league:eventField",
      (next, state, ...rest) => {
        const field = next(state, ...rest);
        const fa = safe("free agent team", () => state?.teams?.find((x) => x.rlcFreeAgent), null);
        if (!fa || !Array.isArray(field) || !field.includes(fa.id)) return field;
        const points = (x) => Number(state.ranking?.[x.id]) || 0;
        const level = (x) => (x.playerIds || []).map((id) => Number(state.players.find((p) => p.id === id)?.rating) || 0).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
        const next1 = state.teams.filter((x) => x.region === fa.region && !x.national && !x.duelSide && !field.includes(x.id)).sort((a, b) => points(b) - points(a) || level(b) - level(a))[0];
        return next1 ? field.map((id) => (id === fa.id ? next1.id : id)) : field.filter((id) => id !== fa.id);
      },
      { anyCareer: true, priority: TOP }
    );
  }
  if (ctx.hooks.has("league:startNextSeason")) {
    ctx.hooks.after(
      "league:startNextSeason",
      (r, args) => {
        const state = args && args[0];
        if (onRoad(state)) {
          const u = user(state);
          u.contractSeasons = 9;
          u.wage = 0;
          for (const p of duo.people(state)) if (p.teamId === state.userTeamId) p.contractSeasons = 9;
        }
        return r;
      },
      { anyCareer: true }
    );
  }
  if (ctx.hooks.has("league:careerClubDecides")) {
    ctx.hooks.around(
      "league:careerClubDecides",
      (next, state, offer, ...rest) => {
        if (!onRoad(state) || !offer) return next(state, offer, ...rest);
        const r = sign(state, { clubId: offer.clubId, role: offer.role, wage: offer.wage, seasons: offer.seasons, id: offer.id }, "bid");
        if (r.ok) offer.status = "done";
        else offer.status = "expired";
        return undefined;
      },
      { anyCareer: true, priority: TOP }
    );
  }

  // ------------------------------------------------------------------ Events Engine Calendar Integration (Competitions + Advance)

  let calendarOff = null;
  function hookEventsEngine() {
    if (calendarOff) return;
    const svc = ctx.services.has("events-engine") ? ctx.services.get("events-engine") : null;
    if (svc && typeof svc.addCalendar === "function") {
      calendarOff = svc.addCalendar("road-to-pro", (state) => {
        const d = state && isPlayerCareer(state) ? data(state) : null;
        const r = d && d.scene;
        if (!r || !r.entries) return [];
        return Object.values(r.entries)
          .filter((en) => en && en.status !== "done" && en.event)
          .map((en) => ({
            id: en.event.id,
            owner: "road-to-pro",
            name: en.event.title,
            startDate: en.event.start,
            endDate: en.event.end || en.event.start,
            tier: en.event.tier,
          }));
      });
    }
  }
  hookEventsEngine();
  ctx.events.on("services:provided", ({ name }) => {
    if (name === "events-engine") hookEventsEngine();
  });

  /** Returns the active registered tournament match due today (for Home / Advance match-day) */
  function entryCardInfo(state, r, en) {
    if (!en || !en.event) return null;
    const e = en.event;
    const size = Number(e.mode) || 3;
    const hasMyTeam = Boolean(r.club || (Array.isArray(r.stack) && r.stack.length > 0 && r.teamName && r.teamName.toLowerCase() !== "free agent"));
    const mySolo = size === 1 ? !r.club : !hasMyTeam;
    const myName = hasMyTeam && size > 1 ? (r.club || r.teamName) : (r.club || (mySolo ? r.name : r.teamName) || r.name);
    const userModeMmr = Math.round(Number(size === 1 ? (r.mmr1 || 1150) : size === 2 ? (r.mmr2 || r.mmr || 1450) : (r.mmr3 || r.mmr || 1450)));
    const opp = en.opponent || null;
    const oppRoster = Array.isArray(opp?.roster) ? opp.roster : [];
    const oppSolo = Boolean(opp?.solo || (size === 1 && opp?.clubId == null && !opp?.org && !opp?.stackName));
    const oppName = opp ? (oppSolo && oppRoster[0]?.name ? oppRoster[0].name : opp.name) : "TBD";
    const oppMmr = opp ? Math.round(Number(opp.mmr) || (size === 1 ? 1150 : 1450)) : null;
    const logoSpec = e.logo || Emblems.specOf(e.name, e.tier || "G");
    const isRlcs = logoSpec?.kind === "rlcs" || Boolean(e.official && !e.ewc);
    return {
      eventId: e.id,
      title: e.title,
      tier: e.tier,
      tierLabel: e.tier === "G" ? "Community" : `${e.tier}-Tier`,
      mode: size,
      modeLabel: `${size}v${size}`,
      stage: en.label || (Array.isArray(e.stages) && e.stages[en.stageIdx]) || "Final",
      start: e.start,
      today: e.start <= state.currentDate,
      official: Boolean(e.official || e.kind),
      logoKind: isRlcs ? "rlcs" : (logoSpec?.kind || null),
      logoSvg: Emblems.logoSvg(isRlcs ? { kind: "rlcs" } : logoSpec, 28),
      myName,
      mySolo,
      myRankAsset: Ranks.rankIcon(userModeMmr, size),
      opponent: opp,
      oppName,
      oppSolo,
      oppRankAsset: oppMmr != null ? Ranks.rankIcon(oppMmr, size) : null,
      bestOf: en.bestOf || e.bestOf || 3,
      serverName: e.official ? "rlcs" : e.name,
    };
  }

  function matchDayOf(state) {
    if (!isPlayerCareer(state)) return null;
    const r = data(state).scene;
    if (!r || !r.entries) return null;
    for (const en of Object.values(r.entries)) {
      if (!en || en.status === "done" || !en.event) continue;
      if (en.event.start <= state.currentDate && (!en.event.end || en.event.end >= state.currentDate || en.resume)) {
        return entryCardInfo(state, r, en);
      }
    }
    return null;
  }

  function nextEventOf(state) {
    if (!isPlayerCareer(state)) return null;
    const r = data(state).scene;
    if (!r || !r.entries) return null;
    const upcoming = Object.values(r.entries)
      .filter((en) => en && en.status !== "done" && en.event && en.event.start > state.currentDate)
      .sort((a, b) => String(a.event.start).localeCompare(String(b.event.start)));
    return upcoming.length ? entryCardInfo(state, r, upcoming[0]) : null;
  }

  // ------------------------------------------------------------------ Signing & Full Roster Buyout

  function sign(state, o, via) {
    const join = league("joinFreeAgentClub");
    const fa = faTeam(state);
    const club = team(state, o.clubId);
    if (!join || !fa || !club) return { ok: false, why: "game" };

    const d = data(state);
    const r = d.scene;
    if(r && Object.values(r.entries).some(x=>x.fixtureId!=null||x.resume||x.rounds?.length)) return {ok:false,why:"active",message:"Finish your active cup before signing."};
    // null, never "false": every offer without a buyout failed here once a friend was in the team
    const roster=o.buyout ? Career.buyout(state,r) : null;
    // the same two people, in whatever order: somebody who left and came back stands last in the team now
    const same=roster && o.roster?.length===roster.length && roster.every(id=>o.roster.includes(id));
    if(o.buyout && !same)
      return {ok:false,why:"roster",message:"Roster changed or a release is missing. Request a personal deal."};
    // the friends of the team sign with the user; a club that filled up since lets its weakest reserve go for them
    const together=r?duo.mates(state,r):[], along=together.filter(p=>!roster?.includes(p.id));
    const cuts=roomFor(state,club,1+(roster?.length||0)+along.length);
    if(!cuts || club.rlcFreeAgent || club.national || club.duelSide) return ERR("club");
    const previousAgency=state.freeAgency;
    const before={userTeamId:state.userTeamId,careerRole:state.careerRole,user:{...user(state)},from:[...fa.playerIds],
      to:[...club.playerIds],fromLine:fa.lineup?.slice(),toLine:club.lineup?.slice()};
    // first the places, then the signing: the club is never over its seven
    for (const x of cuts) {
      x.teamId = -1;
      club.playerIds = club.playerIds.filter((id) => id !== x.id);
      if (Array.isArray(club.lineup)) club.lineup = club.lineup.filter((id) => id !== x.id);
    }
    const offerId = Number(o.id) || 1;
    state.freeAgency = {
      from: fa.id,
      on: state.currentDate,
      listed: false,
      offers: [
        {
          id: offerId,
          clubId: club.id,
          role: o.role === "starter" ? "starter" : "squad",
          wage: Math.max(0, Math.round(Number(o.wage) || 0)),
          seasons: Math.max(1, Math.min(4, Number(o.seasons) || 1)),
        },
      ],
    };
    const res = safe("joinFreeAgentClub", () => join(state, offerId), null);
    if (!res || res.ok === false) {
      state.freeAgency = previousAgency;
      state.userTeamId=before.userTeamId;
      state.careerRole=before.careerRole;
      Object.assign(user(state),before.user);
      fa.playerIds=before.from;
      club.playerIds=before.to;
      fa.lineup=before.fromLine;
      club.lineup=before.toLine;
      for (const x of cuts) x.teamId = club.id;
      return { ok: false, why: "game" };
    }

    // Full Roster Buyout: bring your 2 stack teammates along with you into the org!
    if (roster) {
      for (const id of roster) {
        const mate=player(state,id);
        mate.teamId=club.id;
        mate.contractSeasons=Math.max(1,Number(o.seasons)||1);
        delete mate.rlcDiscordFriend;
        if(!club.playerIds.includes(id)) club.playerIds.push(id);
      }
      Discord.post(r, "news", `Full Roster Buyout: ${club.name} have signed the entire ${r.teamName || "grassroots"} roster!`, "BoostHub News");
    }
    // whoever else stands on the free agent's side is free again: that side is gone in a moment
    for (const p of state.players || []) if (p && !p.isUser && p.teamId === fa.id && !along.includes(p)) p.teamId = -1;

    for (const mate of along) {
      mate.teamId = club.id;
      mate.contractSeasons = Math.max(1, Number(o.seasons) || 1);
      mate.wage = Math.max(0, Math.round(Number(o.wage) || 0));
      if (!club.playerIds.includes(mate.id)) club.playerIds.push(mate.id);
    }
    if (r && together.length) {
      duoModule.moment(r, "sign:" + club.id + ":" + state.currentDate, "sign", { x: club.name });
      Discord.post(r, "news", `${club.name} sign ${[r.name, ...together.map((p) => p.name)].join(" & ")} together.`, "BoostHub News");
    }

    state.teams = state.teams.filter((x) => x !== fa);
    // the cups it had said yes to: another club goes in its place
    const cups = ctx.services.has("tournaments") ? ctx.services.get("tournaments") : null;
    if (cups && typeof cups.clubGone === "function") safe("cups", () => cups.clubGone(state, fa.id));
    const u = user(state);
    if (r) {
      r.club = club.name;
      r.groupProposal=r.dilemma=r.poach=null;
      for(const en of Object.values(r.entries)) Life.note(r,"Withdrawn on transfer · "+en.event.title,en.event.id);
      r.entries={};
      Life.note(r,"Signed with "+club.name+" · "+o.role);
      r.life.rumor=null;
      r.life.charter=null;
      r.life.transfer=null;
      r.life.booking=null;
      r.life.arrangement=null;
      r.life.promise=null;
      r.life.review=r.life.tryout=null;
      r.life.sponsor=null;
      r.life.rotation=o.role==="starter"?"Starter":"Reserve";
      r.orgSigned=null; r.orgPickupOffers=[];
      r.formerStack=r.stack.filter((n)=>!duo.isHuman(state,n));
      r.stack=[];
      r.cup2v2Partner=null;
      r.officialTeam = true;
      const before = r.wikiUnlocked ? r.officialOvr || 0 : 0; // rated before this contract
      r.wikiUnlocked = true;
      r.wikiDate ||= state.currentDate;
      // a scout's estimate rates somebody nobody has rated; it does not take a rating away, nor what he has earned
      const estimate = Math.max(before, o.evalOvr || 0);
      const rated = estimate && Math.max(estimate, Math.round(Number(u?.rating) || 0));
      r.officialOvr = rated || (u ? Math.round(ratingOf(u)) : 65);
      if (u && rated) {
        u.rating = rated;
        if (u.ratingExact != null) u.ratingExact = rated;
      }
      Standing.gainStanding(r.standing, { layer: "c_tier", points: 90, currentDate: state.currentDate });
      syncBadge(state, r);
    }

    Object.assign(d, {
      active: false,
      invite: null,
      trial: null,
      offer: null,
      signed: { clubId: club.id, club: club.name, date: state.currentDate, via, role: o.role, buyout: Boolean(o.buyout) },
    });
    remember(state, d, "signed", { club: club.name, role: o.role, via });
    if (r) news.yPost(state, r, "signed", { club: club.name, key: `${club.id}:${state.currentDate}` }, true);
    ctx.career.remember({
      type: "road:signed",
      text: `${(u || {}).name} signs with ${club.name} after Road to Pro`,
      players: [state.userPlayerId],
      teams: [club.id],
      data: { via, role: o.role, buyout: Boolean(o.buyout) },
    });
    ctx.ui.push("signed", { club: club.name, role: o.role, with: together.map((p) => p.name) });
    return { ok: true, club: club.name };
  }
  /** who has to go so that `n` new players fit into a club's seven places: [] = nobody, null = no way */
  function roomFor(state, club, n) {
    const over = club.playerIds.length + n - 7;
    if (over <= 0) return [];
    const out = club.playerIds.map((id) => player(state, id)).filter((p) => p && !p.rlcCoop && !p.isUser).sort((a, b) => ratingOf(a) - ratingOf(b)).slice(0, over);
    return out.length === over && club.playerIds.length - over >= 1 ? out : null;
  }

  // ------------------------------------------------------------------ Scouting, Clubs & Daily Tick

  function read(state) {
    const u = user(state);
    const rk = rankedSvc();
    const list = rk && typeof rk.standing === "function" ? safe("ranked standing", () => rk.standing(), null) : null;
    return L.scoutLevel(list, u ? ratingOf(u) : 55);
  }

  function clubs(state) {
    const fa = faTeam(state);
    const auto = league("autoLineup");
    // friends sign together: a club without room for all of them does not call
    const scene = fa && isPlayerCareer(state) ? data(state).scene : null;
    const most = 7 - (scene ? duo.mates(state, scene).length : 0);
    return (state.teams || [])
      .filter((x) => x && !x.rlcFreeAgent && !x.national && !x.duelSide && Array.isArray(x.playerIds) && x.playerIds.length > 0 && x.playerIds.length < most && (!fa || x.region === fa.region))
      .map((x) => {
        const ids = auto ? safe("autoLineup", () => auto(state, x), x.playerIds) : x.playerIds;
        const ratings = (ids || x.playerIds).map((id) => player(state, id)).filter(Boolean).map(ratingOf);
        return { team: x, bar: L.clubBar(ratings) };
      })
      .filter((c) => c.bar > 0);
  }

  const extPoolCache = new WeakMap();
  function getExtendedPool(state, region) {
    if (!state) return { teams: [], players: [] };
    const reg = String(region || "eu").toLowerCase();
    const sig = JSON.stringify([reg,state.teams.map(t=>[t.name,t.region,t.playerIds]),state.players.map(x=>[x.name,x.teamId,x.retired])]);
    const cached = extPoolCache.get(state);
    if (cached && cached.sig === sig) return cached.data;
    const dataPool = ExtendedPool.buildDeduplicatedPool(state, reg);
    extPoolCache.set(state, { sig, data: dataPool });
    return dataPool;
  }

  function buildAllMembers(state, r) {
    const rankedPool = getDiscordPool(state, r.region);
    const ext = getExtendedPool(state, r.region);
    if(r.world && ext.teams.length && r.world.extendedTeams!==ext.teams) {
      const old=new Map((r.world.extendedTeams||[]).map(x=>[x.name,x]));
      for(const team of ext.teams){
        const prev=old.get(team.name);
        if(prev?.signedOrg) Object.assign(team,{orgless:false,org:true,signedOrg:prev.signedOrg,signedDate:prev.signedDate});
        if(prev?.top32) team.top32=prev.top32;
      }
      r.world.extendedTeams=ext.teams;
    }
    const signed=new Map((r.world?.extendedTeams||[]).filter(t=>t.signedOrg).map(t=>[t.name,t.signedOrg]));
    const pool=Discord.buildMemberPool(r,rankedPool,ext.players.map(p=>signed.has(p.club)?{...p,orgless:false,club:signed.get(p.club)}:p));
    const known=new Map(state.players.filter(p=>!p.rlcDiscordFriend).map(p=>[p.id,p]));
    const rk = rankedSvc();
    const lbPos = rk && typeof rk.leaderboardPositions === "function" ? safe("ranked lbPos", () => rk.leaderboardPositions(state), null) : null;
    for(const m of pool) {
      m.sixRank=SixMans.memberRank(r.six,m);
      // the career's own players have a rating of the game; people of the community only an estimate (handles.js)
      const real=m.playerId!=null?known.get(m.playerId):null;
      if(real) m.ovr=Math.round(ratingOf(real));
      if(r.life?.day===state.currentDate && r.life?.busy?.includes(m.playerId)) m.available=false;
      if (lbPos && typeof lbPos.posFor === "function") {
        for (const mode of [1, 2, 3]) {
          const mv = Number(m["mmr" + mode]);
          if (!m["rk" + mode] && mv > 0 && Ranks.rankInfo(mv, mode).family === "ssl") {
            const pos = lbPos.posFor(mode, mv, m.region || r.region);
            if (pos) m["rk" + mode] = pos;
          }
        }
      }
    }
    return pool;
  }

  // the ranking of 4,000 teams changes with the day, a result or a roster, not with every look at a page
  let powerOf = { sig: null, data: null };
  function teamRanks(r, members) {
    const sig = [r.since, r.name, r.day, r.stack.join(), r.club, r.teamName, r.rlcs?.sig, members.length, r.region, r.officialOvr, Object.keys(r.circuit || {}).length].join("|");
    if (powerOf.sig !== sig) powerOf = { sig, data: Power.ranks(r, members) };
    return powerOf.data;
  }

  function ensureScene(state) {
    if (!isPlayerCareer(state)) return null;
    const d = data(state);
    if (!d.scene && onRoad(state)) {
      const fa = faTeam(state);
      d.scene = createScene(state, (fa && fa.region) || "eu");
      Career.migrate(d.scene);
      syncRankedSnapshot(state, d.scene);
      World.tickWorld(d.scene, state, (ch, text) => Discord.post(d.scene, ch, text, "BoostHub"));
    }
    if (d.scene) {
      Career.season(d.scene, Number(state.season) || 1);
      syncLengths(state, d.scene);
      duo.sync(state, d.scene);
      if (!d.scene.rlcs && d.scene.world?.EU) rlcsDay(state, d.scene);
      const ext = getExtendedPool(state, d.scene.region);
      if (d.scene.world && ext.teams.length && (!Array.isArray(d.scene.world.extendedTeams) || !d.scene.world.extendedTeams.length)) {
        d.scene.world.extendedTeams = ext.teams;
      }
      if (!(d.scene.feed || []).some((m) => m.channel === "rlcs:general")) {
        Discord.seedRlcsGeneral(d.scene, buildAllMembers(state, d.scene));
      }
      if ((d.scene.feed || []).filter((m) => m.channel === "general").length < 5) {
        Discord.seedHubGeneral(d.scene, buildAllMembers(state, d.scene));
      }
      if (!(d.scene.feed || []).some((m) => m.channel === "lft")) Discord.seedHubLft(d.scene, buildAllMembers(state, d.scene));
      // somebody is looking for a team from the first day on, not from the first night
      if (!d.scene.club && !Life.init(d.scene).market?.length && d.scene.life.marketDay !== state.currentDate) Life.fillMarket(d.scene, buildAllMembers(state, d.scene), state.currentDate);
      // whoever is entered in a cup is on its server, also in a save from before that rule
      for (const en of Object.values(d.scene.entries || {}))
        if (en.event && !en.event.official && !d.scene.servers?.includes(en.event.name)) Discord.joinCupServer(d.scene, en.event, buildAllMembers(state, d.scene));
    }
    return d.scene;
  }

  /** how long the series are that this player chose (settings): the cups outside the RLCS, and 6Mans */
  function syncLengths(state, r) {
    const cup = Number(setting("cupLength", state)) || 0, six = Number(setting("sixLength", state)) || 5;
    if (r.lengths?.cup === cup && r.six?.bestOf === six) return false;
    r.lengths = { cup };
    World.applyLengths(r);
    if (r.six) {
      r.six.bestOf = six;
      // a lobby that has not started yet plays the new length; one under way ends as it began
      if (r.six.lobby && r.six.lobby.fixtureId == null && !r.six.lobby.resume) r.six.lobby.bestOf = six;
    }
    return true;
  }
  if (typeof ctx.settings.onChange === "function") ctx.settings.onChange((e) => {
    if (!e || !["cupLength", "sixLength"].includes(e.key)) return;
    safe("series length", () => {
      const state = ctx.game.state(), r = isPlayerCareer(state) ? data(state).scene : null;
      if (!r || !syncLengths(state, r)) return;
      duo.changed();
      ctx.ui.push("duo", {});
      if (!ctx.game.matchRunning()) ctx.game.save();
    });
  });

  /** Keep BoostHub's Squad tab (faTeam) 100% synced with My Stack (r.stack + r.teamName + real bot ratings/form!) */
  function syncStackToFaTeam(state, r, members) {
    const fa = faTeam(state);
    const u = user(state);
    if (!fa || !u || !r || r.club) return;
    fa.name = r.teamName || "Free Agent";
    fa.abbrev = r.crest?.tag || (r.teamName ? r.teamName.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() : "FA") || "FA";
    const stackNames = Array.isArray(r.stack) ? r.stack.slice(0, 2) : [];
    const stackLow = new Set(stackNames.map((n) => String(n || "").toLowerCase()));
    const byName = new Map((members || []).map((m) => [String(m.name || "").toLowerCase(), m]));
    const make = league("makePlayer");
    const used = new Set((state.players || []).map((p) => p && p.name));
    const mateIds = [];

    // Unassign any former stack players no longer in r.stack
    for (const p of state.players || []) {
      if (p && !p.isUser && !p.rlcCoop && p.id !== u.id && p.teamId === fa.id && !stackLow.has(String(p.name || "").toLowerCase())) {
        p.teamId = -1;
      }
    }

    for (const nm of stackNames) {
      const m = byName.get(nm.toLowerCase()) || (r.contacts || []).find((c) => c.name === nm) || { name: nm, mmr: r.mmr2 || r.mmr || 1450 };
      const ms = (r.mateStats && r.mateStats[nm]) || ensureMateStat(r, nm, m, state.currentDate);
      const estRating = Math.max(48, Math.min(92, Math.round(calibratedBotRating(ms.mmr2 || m.mmr2 || m.mmr || 1450, 3, state, false))));
      let p=Career.findPlayer(state,r,nm);
      if(!p && state.players.some(x=>x.name?.toLowerCase()===nm.toLowerCase())) continue;
      if (!p) {
        const nextPid = (state.players || []).reduce((mx, x) => Math.max(mx, Number(x && x.id) || 0), 0) + 1;
        p = make
          ? safe("makePlayer", () => make(L.seeded(`stack:${nm}:${nextPid}`), used, { id: nextPid, teamId: fa.id, age: Number(m.age) || 17, rating: estRating, name: nm }), null)
          : null;
        if (!p || typeof p !== "object") {
          p = {
            id: nextPid,
            name: nm,
            age: Number(m.age) || 17,
            rating: estRating,
            ratingExact: estRating,
            potential: Math.min(95, estRating + 9),
            teamId: fa.id,
            retired: false,
            form: Math.round(ms.form || 0),
            morale: Math.max(45, Math.min(96, Math.round((r.friendMeta?.[nm]?.chem || r.chem || 60) + 15))),
            moraleStage: "happy",
            followers: 150,
            titles: [],
            season: { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 },
            career: { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 },
          };
        }
        p.home = String(m.region || r.region || "eu").toLowerCase();
        p.rlcDiscordFriend = true;
        state.players.push(p);
      } else if (p.teamId === -1) {
        p.teamId = fa.id;
        if (!p.rlcCoop) p.rlcDiscordFriend = true;
      }
      if (p.teamId === fa.id) {
        // a friend's own training stays: their rating follows the MMR up, never down. On the first day it is the MMR's
        const own = p.rlcCoop && p.roadRated ? Math.max(Number(p.rating) || 0, estRating) : estRating;
        if (p.rlcCoop) p.roadRated = true;
        p.rating = own;
        if (p.ratingExact != null) p.ratingExact = own;
        p.form = Math.max(-5, Math.min(5, Math.round((ms.form || 0) / 2)));
        p.morale = Math.max(40, Math.min(98, Math.round((r.friendMeta?.[nm]?.chem || r.chem || 60) + 15)));
        const contact=r.contacts.find(c=>c.name===nm); if(contact) contact.playerId=p.id;
        SixMans.linkPlayer(r.six,nm,p.id);
        rankedSvc()?.bindStack?.(state,p,ms);
        mateIds.push(p.id);
      }
    }

    fa.playerIds = [u.id, ...mateIds];
    fa.lineup = [u.id, ...mateIds];
  }

  function ensureMateStat(r, name, member, today) {
    r.mateStats ||= {};
    if (r.mateStats[name]) return r.mateStats[name];
    const base2 = Math.round(Number(member?.mmr2 || member?.mmr || r.mmr2 || r.mmr) || 1450);
    const base3 = Math.round(Number(member?.mmr3 || base2 - 35) || 1415);
    const base1 = Math.round(Number(member?.mmr1 || Math.round(base2 * 0.78)) || 1120);
    const peak = Math.max(base2, Math.round(Number(member?.peakMmr) || base2 + 60));
    const sessions=[];
    const stat = {
      mmr1: base1,
      mmr2: base2,
      mmr3: base3,
      peakMmr: peak,
      sixRank: member?.sixRank || SixMans.rankForMmr(base2).id,
      form: 0,
      trend: "steady",
      commitment: "testing",
      sessions,
    };
    stat.trend = stat.form >= 3 ? "peaking" : stat.form <= -3 ? "cold" : "steady";
    r.mateStats[name] = stat;
    return stat;
  }

  /** Daily Ranked/6Mans form & MMR simulation for stack teammates (visible in My Stack Player Cards!) */
  function tickStackMates(state, r, members) {
    if (!r || !Array.isArray(r.stack) || !r.stack.length) return;
    const byName = new Map((members || []).map((m) => [String(m.name || "").toLowerCase(), m]));
    const today = state.currentDate;
    for (const nm of r.stack) {
      const m = byName.get(nm.toLowerCase()) || (r.contacts || []).find((c) => c.name === nm);
      const st = ensureMateStat(r, nm, m, today);
      const c=r.contacts.find(x=>x.name===nm);
      const pid=m?.playerId??c?.playerId;
      const games=pid!=null?rankedSvc()?.roadSessions?.(state,pid)||[]:[];
      if(m && pid!=null) {
        for(const key of ["mmr1","mmr2","mmr3"]) if(m[key]>0) st[key]=m[key];
        st.peakMmr=Math.max(st.peakMmr||0,m.peakMmr||0,st.mmr2,st.mmr3);
        st.sixRank=m.sixRank?.id || m.sixRank || null;
      }
      st.sessions=[...games,...(st.sessions||[]).filter(x=>x.date!==today||!x.kind.startsWith("Ranked "))].slice(0,8);
      st.form=Math.max(-10,Math.min(10,st.sessions.reduce((n,x)=>n+Career.sessionSign(x),0)));
      st.trend=st.form>=3?"peaking":st.form<=-3?"cold":"steady";
      st.lastTick=today;
      if (c) {
        c.mmr = st.mmr2;
        c.mmr2 = st.mmr2;
        c.mmr3 = st.mmr3;
        c.mmr1 = st.mmr1;
        c.peakMmr = st.peakMmr;
        c.sixRank = st.sixRank;
      }
    }
  }

  function daily(state) {
    if (!isPlayerCareer(state)) return;
    const d = data(state);
    const r = ensureScene(state);
    const today = state.currentDate;
    if(r?.processedDay>=today) return;
    if(d.trial?.expires && d.trial.expires<today && !d.trial.fixtureId) {
      d.cool[d.trial.clubId]=L.addDays(today,COOL_DAYS);
      remember(state,d,"trial-lapsed",{club:d.trial.club});
      d.trial=null;
    }
    if (r) {
      rankedSvc()?.advanceRoad?.(state);
      // Every date is lived once and in order, also when the game jumps several at once: seven single days and one
      // jump of a week give the same career. After a very long gap the last MAX_CATCH_UP days are lived.
      const last = r.processedDay || r.day || today;
      const gap = L.daysBetween(last, today);
      let from = gap > 1 ? L.addDays(last, 1) : today;
      if (gap > MAX_CATCH_UP) from = L.addDays(today, 1 - MAX_CATCH_UP);
      closeDraws(r, last, L.addDays(from, -1));
      for (let day = from; day <= today; day = L.addDays(day, 1)) {
        if (day > last) closeDraws(r, L.addDays(day, -1), day);
        sceneDay(state, r, day);
        r.processedDay = day;
      }
      ctx.ui.push("sceneDay", { date: today });
      duo.changed();
    }

    if (!onRoad(state)) return;
    clubsDay(state, d, r, today);
  }

  /** the cups that ended from `from` up to (not including) `to` get their result, with or without the user */
  function closeDraws(r, from, to) {
    const ended = [];
    for (let day = from; L.isDate(day) && day < to; day = L.addDays(day, 1)) {
      for (const e of World.generateCalendar(r, day)) if (e.end === day) ended.push(e);
    }
    for (const e of ended) {
      const en = r.entries[e.id];
      if (en?.fixtureId || en?.resume || Circuit.record(r, e)) continue;
      if (e.kind) {
        const draw = en?.draw || Circuit.start(r, e, null);
        if (draw) {
          while (Circuit.where(draw, e)) Circuit.next(draw, e, false);
          Circuit.finish(r, e, draw);
        }
      } else if (!en) {
        const draw = Circuit.start(r, e, null);
        if (draw && draw.teams.filter((x) => x.org).length >= draw.teams.length / 2) World.growSeries(r, e, true);
      }
    }
  }

  /**
   * The RLCS season of the scene is the career's own: its dates, and once an event is over there, the clubs' places.
   * Entries that wait for their first match get a new draw when a result changed who is seeded where.
   */
  function rlcsDay(state, r) {
    r.mates = Career.stackIds(state, r);
    // the scene is where you play: a club abroad takes you to its region, with its cups and its qualification
    const home = String(state.teams.find((t) => t.id === state.userTeamId)?.region || "").toUpperCase();
    if (home !== r.region && World.REGIONS.includes(home)) {
      Object.assign(r, { region: home, subRegion: (World.SUB_REGIONS[home] || [home])[0] });
      for (const [id, en] of Object.entries(r.entries)) if (!en.rounds.length && en.fixtureId == null && !en.resume) {
        Life.note(r, "Withdrawn on transfer · " + en.event.title, id);
        delete r.entries[id];
      }
    }
    const done = Circuit.settle(r, state);
    Circuit.sync(r, state);
    Circuit.catchUp(r);
    done.push(...Circuit.settle(r, state));
    for (const x of done) for (const a of r.archive) if (a.eventId === x.id && a.result && !a.won) a.result.official = x.winner;
    // with a contract the club's result is yours when you played in it: the scene saw you there. The club's line-up does
    // not say so: the game puts you on the pitch without writing you into it
    const club = r.club ? state.teams.find((t) => t.id === state.userTeamId) : null;
    if (club)
      for (const [id, c] of Object.entries(r.circuit || {})) {
        if (!c.settled || c.season !== r.rlcs?.season || r.clubRuns?.[id]) continue;
        const x = { id, title: c.title }, fresh = done.some((y) => y.id === id), row = c.points.find((p) => p.clubId === club.id);
        if (!row || row.place > 16 || !(Circuit.appeared(state, c) ?? (fresh && club.lineup?.includes(state.userPlayerId)))) continue;
        (r.clubRuns ||= {})[x.id] = { place: row.place, title: x.title, date: r.day };
        Standing.gainStanding(r.standing, { layer: r.circuit[x.id].kind === "open" ? "main_event" : "global", points: row.place === 1 ? 55 : row.place <= 8 ? 30 : 12, currentDate: r.day });
        r.provenTier = Math.max(r.provenTier || 0, 4);
        if (fresh) news.cup(state, r, { id: x.id, kind: r.circuit[x.id].kind, mode: 3, tier: "A", title: x.title }, { champion: row.place === 1, place: row.place }, buildAllMembers(state, r));
      }
    r.rlcs ||= {};
    const sig = Object.values(r.circuit || {}).map((c) => [c.season, c.kind, c.index, c.mode, c.settled ? 1 : 0].join("")).join();
    if (sig === r.rlcs.sig) return;
    r.rlcs.sig = sig;
    const rlcsMembers = Object.values(r.entries).some((en) => en.event?.kind && !en.rounds.length && en.fixtureId == null && !en.resume)
      ? withoutFriends(r, buildAllMembers(state, r))
      : null;
    for (const en of Object.values(r.entries)) {
      if (!en.event?.kind || en.rounds.length || en.fixtureId != null || en.resume) continue;
      const draw = Circuit.start(r, en.event, en.roster, en.event.region, rlcsMembers);
      if (draw) Object.assign(en, { draw, ...Circuit.where(draw, en.event) });
    }
  }

  /** is the road done? The page then shows it once (pro.js) */
  function proCheck(state, r, members = null) {
    if (!r.club || r.proGraduated) return;
    const u = user(state), told = Pro.check(r, teamRanks(r, members || buildAllMembers(state, r)), u ? ratingOf(u) : 0);
    if (!told) return;
    log.info(`road-to-pro: the road is done after ${told.days} days, at ${told.club}`);
    Life.note(r, `Road to Pro complete · ${told.club}`);
    Discord.post(r, "news", `${r.name} is officially a pro: from open cups to ${told.club} in ${told.days} days.`, "BoostHub News");
    news.yPost(state, r, "pro", { key: "pro" }, true);
    const mate = told.mates[0];
    if (mate) Discord.post(r, "@" + mate, `bro remember when we were playing fastcups for 60 bucks?? so proud of u man`, mate);
    ctx.ui.push("proDone", { club: told.club });
  }

  /** the tryout's day: what he played while you watched, or that nothing came of it */
  function tryoutDay(state, r, today) {
    const t = r.life?.tryout;
    if (!t) return;
    const p = t.playerId != null ? player(state, t.playerId) : null;
    const said = Recruit.day(r, {
      sessions: t.playerId != null ? (rankedSvc()?.roadSessions?.(state, t.playerId) || []).filter((x) => x.date === today) : [],
      series: (r.six.results || []).filter((g) => g.date === today && g.players.some((x) => x.name === t.name)),
      gone: Boolean(p && (p.retired || p.teamId !== -1) && p.teamId !== state.userTeamId),
    });
    if (said) {
      Discord.post(r, "@" + said.from, said.text, said.from);
      Life.note(r, said.note);
    } else if (r.life.tryout?.report?.day === today) Life.note(r, `Watched ${t.name} for a day`);
  }

  /** one day of the scene: standing, world, ranked friends, plans, 6Mans, Discord, automatic entries */
  function sceneDay(state, r, today) {
      Career.expire(r,today,state);
      r.day = today;
      syncRankedSnapshot(state, r);
      Standing.applyDailyDecay(r.standing, {
        currentDate: today,
        age: r.age,
        rankedRegionRank: r.rankedRegionRank,
        sixRank: r.six?.rank || "E",
        hasClub: Boolean(r.club),
      });
      World.tickWorld(r, state, (ch, text) => Discord.post(r, ch, text, "BoostHub"));
      rlcsDay(state, r);
      const aiOrgNews = ExtendedPool.tickAiOrglessSignings(r, today);
      if (aiOrgNews) Discord.post(r, "news", aiOrgNews.headline, "BoostHub News");
      const members = buildAllMembers(state, r);
      const local=members.filter(m=>m.region===r.region.toLowerCase());
      tickStackMates(state, r, members);
      syncStackToFaTeam(state, r, members);
      const events = World.generateCalendar(r, today);
      if(r.runCore && Life.unit(r.stack.map(name=>Career.findPlayer(state,r,name)||{name}))!==r.runCore) {
        r.orglessRuns=null;r.orgPickupOffers=[];r.runCore=null;
      }

      const stackBefore=r.stack.join("|");
      Life.day(r,state,members,events);
      Board.closeSplit(r,data(state),today);
      if(stackBefore!==r.stack.join("|")) syncStackToFaTeam(state,r,members);
      duo.sync(state,r);
      loseCore(state,r);
      // somebody of the community who became a player of the save keeps his rank and his row
      for (const m of local) if (m.playerId != null && r.six.ranks?.["n:" + m.name.toLowerCase()]) SixMans.linkPlayer(r.six, m.name, m.playerId);
      const resetInfo = SixMans.checkMonthlyReset(r.six, today, members, r.name);
      if (resetInfo) {
        Discord.post(
          r,
          "general",
          `RL6Mans Monthly Reset (${resetInfo.month}) complete! You finished #${resetInfo.pos || "?"} in Rank ${resetInfo.rank} (${resetInfo.points} pts).${resetInfo.top3 ? " Top-3 monthly finish boosted your Scene Standing!" : ""}`,
          "6Mans Bot"
        );
        if (resetInfo.top3) {
          Standing.gainStanding(r.standing, { layer: ["A", "X", "S"].includes(resetInfo.rank) ? "d_tier" : "sixmans_mid", points: 35, currentDate: today });
        }
      }
      // nobody plays 6Mans for a person while they are away
      const sixUpsetNews = SixMans.dailyBotTick(r.six, local.filter((m) => !r.humans?.includes(m.name)), today);
      tryoutDay(state, r, today);
      for(const match of r.six.todaySeries||[]) if(match.date===today) for(const p of match.players) {
        if(p.isUser || !r.stack.includes(p.name)) continue;
        const stat=r.mateStats[p.name];
        if(!stat || stat.sessions.some(x=>x.id===match.id)) continue;
        stat.sessions.unshift({id:match.id,date:today,kind:"RL6Mans Rank "+match.rank,wl:p.win?"1W-0L":"0W-1L",delta:p.win?26:-22,unit:"pts",note:match.score+" (blue–orange)"});
        stat.sessions.splice(8);
      }
      for(const n of r.stack){
        const c=r.contacts.find(x=>x.name===n);
        if(c && r.mateStats[n]) c.sixRank=r.mateStats[n].sixRank=SixMans.memberRank(r.six,c);
      }
      delete r.six.todaySeries;
      if (sixUpsetNews) Discord.post(r, "news", sixUpsetNews, "RL6Mans News");
      for (const m of members) m.sixRank = SixMans.memberRank(r.six, m); // yesterday's series moved some of them
      news.echo(state, r, members);
      proCheck(state, r, members);
      Pro.floor(r);

      Discord.dailySocialTick(r, members, events);

      // Auto-register D-Tier+ teams in A-Tier RLCS Open, and RLCS Playoff qualifiers in S-Tier Majors!
      for (const e of events) {
        if (!World.autoEvent(r, e) || r.entries[e.id] || (e.kind && Circuit.qualified(r, e))) continue;
        autoEnter(state, r, e, today);
      }
      syncBadge(state, r);
  }

  /** the clubs' side of the day: what ran out, and who calls */
  function clubsDay(state, d, r, today) {
    if (d.invite && L.daysBetween(d.invite.expires, today) > 0) {
      remember(state, d, "invite-lapsed", { club: d.invite.club });
      d.cool[d.invite.clubId] = L.addDays(today, COOL_DAYS);
      d.invite = null;
    }
    if (d.offer && L.daysBetween(d.offer.expires, today) > 0) {
      remember(state, d, "offer-lapsed", { club: d.offer.club });
      d.cool[d.offer.clubId] = L.addDays(today, COOL_DAYS);
      d.offer = null;
    }
    if (d.invite || d.trial || d.offer) return;

    const me = read(state);
    if (!me.best) return;
    const pace = setting("pace", state) || (r && r.pacing.mode === "fast" ? "fast" : "normal");
    // a streamer with a real following gets noticed a little earlier (creator-hub: streams and videos, last 30 days)
    const visibility = visibilityOf(state);
    const rand = L.seeded(`road:${state.userPlayerId}:${today}`);
    const peers = getPeers(state);
    const list = clubs(state).filter((c) => !(d.cool[c.team.id] && L.daysBetween(today, d.cool[c.team.id]) > 0));
    list.sort((a, b) => b.bar - a.bar);

    for (const c of list) {
      const ev = r && r._hasRealMmr ? Standing.evaluateForClub(r, c.team.id, peers) : { ovr: me.level, spotsPotential: false, potentialCeiling: null };
      const effectiveLevel = r && r._hasRealMmr ? ev.ovr : me.level;
      // Realistic scouting gate: 45-50 OVR won't get invited by 85-bar Vitality; 80+ OVR gets heavily scouted
      const sample=r?.life?.scouts.find(x=>x.id===r.life.lead?.id);
      const vacancy=c.team.playerIds.length<=3?"Starter":c.bar>=75?"Pressure":"Development";
      const review=(sample?.wins>0 && sample.mode===3 ? 1.4 : 1)*(vacancy===r?.life?.role?1.15:1);
      const p = L.noticeChance(effectiveLevel, c.bar, { pace, roster: c.team.playerIds.length, visibility })*review;
      if (p <= 0 || rand() >= p) continue;

      const roster=Career.buyout(state,r);
      const buyout = Boolean(roster && c.team.playerIds.length<=4 && Career.provenCore(state,r) && effectiveLevel >= c.bar - 1);
      const kind = buyout ? "Full Roster Buyout" : r && r.age <= 18 && effectiveLevel < c.bar ? "Academy Tryout" : "Stand-in & Tryout";
      d.seq++;
      d.invite = {
        id: d.seq,
        clubId: c.team.id,
        club: c.team.name,
        bar: c.bar,
        level: effectiveLevel,
        evalOvr: ev.ovr,
        spotsPotential: ev.spotsPotential,
        potentialCeiling: ev.potentialCeiling,
        buyout, roster,vacancy,
        kind,
        step: 0,
        wins: 0,
        stage: "Stand-in Cup",
        date: today,
        expires: L.addDays(today, INVITE_DAYS),
        ...(r && duo.mates(state, r).length ? { along: duo.mates(state, r).map((p) => p.name) } : {}),
      };
      const stream = visibility >= STREAM_SEEN;
      if (stream) d.invite.stream = true;
      if(r) Life.init(r).rumor={text:c.team.name+" interested in "+r.name,until:d.invite.expires};
      remember(state, d, "invite", stream ? { club: c.team.name, stream: true } : { club: c.team.name });
      if (r) {
        Discord.post(
          r,
          "@" + c.team.name.replace(/\s+/g, "_").toLowerCase(),
          buyout
            ? `yo we've been watching ${r.teamName || "your stack"} tear up brackets. we want to trial all 3 of u for a full roster signing under ${c.team.name}. lmk before ${d.invite.expires}`
            : `yo our scouts rated u around ${ev.ovr} ovr${ev.spotsPotential ? " with huge upside" : ""}. down to sub for us in a cup & run tryout scrims?`,
          `${c.team.name} Scout`
        );
      }
      inbox(
        state,
        t({ de: "{club} lädt dich zum Probetraining ein", en: "{club} invite you to a trial" }, { club: c.team.name }),
        t(
          {
            de: "{club} hat dich gescoutet ({kind}, geschätzt {ovr} OVR). Antwort bis {date}.",
            en: "{club} scouted you ({kind}, evaluated {ovr} OVR). Answer by {date}.",
          },
          { club: c.team.name, kind: t({ de: { "Full Roster Buyout": "Vertrag für das ganze Team", "Academy Tryout": "Probetraining der Akademie" }[kind] || "Aushilfe und Probetraining", en: kind }), ovr: ev.ovr, date: d.invite.expires }
        ) + (stream ? " " + t({ de: "Deine Streams haben sie auch gesehen.", en: "They have watched your streams too." }) : "")
      );
      ctx.ui.push("invite", { club: c.team.name });
      return;
    }
  }

  /** creator-hub's read of the user's streams and videos (0..1), 0 without it */
  function visibilityOf(state) {
    const ch = ctx.services.has("creator-hub") ? ctx.services.get("creator-hub") : null;
    const v = ch && typeof ch.visibility === "function" ? safe("visibility", () => ch.visibility(state), 0) : 0;
    return Number.isFinite(Number(v)) ? Math.max(0, Math.min(1, Number(v))) : 0;
  }
  /** the visibility from which the scouts say they saw the streams */
  const STREAM_SEEN = 0.35;

  // ------------------------------------------------------------------ Tournaments (Register, Play in RL, Simulate)

  /** an official team's own entry. A refusal is kept with its reason, and told once per reason, never hidden */
  function autoEnter(state, r, e, date = state.currentDate) {
    const res = registerForEvent(r, e, state, date);
    r.autoRefused ||= {};
    if (res.ok) {
      delete r.autoRefused[e.id];
      if (res.entry) res.entry.auto = true;
      return res;
    }
    if (res.why === "closed") return res;
    const why = res.message || "The entry was refused.";
    if (r.autoRefused[e.id]?.why !== why) Life.note(r, e.title + " · not entered · " + why, e.id);
    r.autoRefused[e.id] = { why, code: res.why, date, end: e.end };
    return res;
  }

  function loseCore(state, r) {
    r.mates = Career.stackIds(state, r);
    if (Career.checkCore(state, r)) Life.note(r, "New roster: the official team status went with the old one. A deep D-Tier run earns it again.");
  }

  /** the people a field is drawn from: never a friend from co-op, who is no opponent the scene could send */
  const withoutFriends = (r, members) => (r.humans?.length ? members.filter((m) => !r.humans.includes(m.name)) : members);
  function registerForEvent(r, e, state=ctx.game.state(), date=state.currentDate) {
    if (!r || !e) return { ok: false, why: "invalid" };
    Career.migrate(r);
    if(Career.closed(r,e) || date>e.end) return ERR("closed");
    const roster=Career.lineup(state,r,e);
    if(!roster) return ERR("roster","Roster incomplete or under contract. Request a stand-in permit.");
    const err = World.checkEligibility(r, e);
    if (err) return { ok: false, why: "eligibility", message: err };
    if (r.entries[e.id]) return { ok: true, already: true };
    if(e.tier==="S"){
      const core=Circuit.seeds(r,e).find(x=>x.key==="user")?.core||[];
      if(e.mode>1 && !roster.some(x=>core.includes(x.id))) return ERR("core","Retain a qualifying teammate.");
    }
    const taken = World.sameStart(r, e);
    if (taken) return ERR("conflict", taken);
    const agree = Pro.wouldPlay(r, e);
    if (!agree.ok) {
      const mate = roster[0]?.name;
      if (mate && !(r.proAsked ||= []).includes(e.id)) {
        r.proAsked.push(e.id);
        r.proAsked.splice(0, Math.max(0, r.proAsked.length - 30));
        Discord.post(r, "@" + mate, agree.said, mate);
        safe("save", () => ctx.game.save());
      }
      return ERR("team", agree.message);
    }
    const members = buildAllMembers(state, r);
    const draw=Circuit.start(r,e,roster,e.region,withoutFriends(r,members));
    if(!draw) return ERR("field");
    r.entries[e.id] = {
      event: e, roster, draw, strict:!!r.life?.charter?.strict,
      ...Circuit.where(draw, e),
      rounds: [],
      status: "scheduled",
      fixtureId: null,
    };
    if (r.autoRefused) delete r.autoRefused[e.id];
    if (!e.official) Discord.joinCupServer(r, e, r.servers?.includes(e.name) ? [] : members);
    return { ok: true, entry: r.entries[e.id] };
  }

  function resolveCupRound(state, r, eventId, { won, myGoals = 3, oppGoals = 1 }) {
    const en = r.entries[eventId];
    if (!en || en.status === "done") return { ok: false, why: "invalid" };
    const e = en.event;
    if(!en.resume && (state.currentDate<e.start || state.currentDate>e.end)) return ERR("date");
    const stageName = en.label || e.stages[en.stageIdx] || "Final";
    const opp = en.opponent || World.pickOpponent(r, e, en.stageIdx);

    Life.played(r,e.kind?"RLCS":"Cup",won,en.roster||[],eventId);
    seriesGrowth(state, r, { kind: "cup", tier: e.tier, won, title: e.title, games: liveYou });
    const rival=(r.life.rivals["team:"+opp.name] ||= {w:0,l:0});
    rival[won?"w":"l"]++;
    rival.last=r.day;
    rival.score=myGoals+"–"+oppGoals;
    (rival.meetings ||= []).unshift({id:eventId+"/"+en.rounds.length,title:e.title,date:r.day,score:rival.score,stage:stageName});
    rival.meetings.splice(8);
    if(r.life.appearances && r.club) r.life.appearances.count++;
    r.cupGames=(r.cupGames||0)+1;
    r.cupDay={day:state.currentDate,n:(r.cupDay?.day===state.currentDate?r.cupDay.n:0)+1};
    en.resume=null;
    const roundMode = Number(e.mode) || 3;
    const rawOppRoster = Array.isArray(opp.roster) && opp.roster.length
      ? opp.roster.slice(0, roundMode)
      : [{ name: opp.name, mmr: opp.mmr }];
    const oppMmrSnap = Math.round(Number(opp.mmr) || (roundMode === 1 ? 1150 : 1450));
    const oppPlayersSnap = rawOppRoster.map((p) => {
      const pMmr = Math.round(Number(p.mmr) || oppMmrSnap);
      return {
        name: p.name || opp.name,
        mmr: pMmr,
        rankLabel: Ranks.rankShort(pMmr, roundMode),
        rankIcon: Ranks.rankIcon(pMmr, roundMode),
      };
    });
    Career.meet(r, [...(en.roster || []), ...oppPlayersSnap].map((p) => p.name));
    duo.onSeries(state, r, en.roster, { kind: "cup", id: eventId + "/" + en.rounds.length, fixtureId: en.fixtureId, title: e.title, tier: e.tier, stage: stageName, opp: opp.name, org: Boolean(opp.org), won: Boolean(won), score: [myGoals, oppGoals], games: liveGames });
    en.rounds.push({
      stage: stageName, roundId:eventId+"/"+en.rounds.length,
      mode: roundMode,
      opponent: opp.name,
      mmr: oppMmrSnap,
      oppRankLabel: Ranks.rankShort(oppMmrSnap, roundMode),
      oppRankIcon: Ranks.rankIcon(oppMmrSnap, roundMode),
      oppPlayers: oppPlayersSnap,
      darkHorse: Boolean(opp.darkHorse),
      org: Boolean(opp.org),
      won: Boolean(won),
      score: `${myGoals}-${oppGoals}`,
    });
    en.fixtureId = null;

    // Giant-Killer Upset Milestone when eliminating a real org!
    if (won && opp.org && !r.club && (!en.draw || Circuit.lastLife(en.draw, opp.key))) {
      en.upset = opp.name;
      r.standing.buzz = Math.min(100, (r.standing.buzz || 0) + 30);
      const winnerLabel = e.mode === 1 ? r.name : (r.teamName || r.name);
      Discord.post(r, "news", `GIANT-KILLER UPSET: ${winnerLabel} just eliminated ${opp.name} (${myGoals}-${oppGoals}) in ${e.title}!`, "BoostHub News");
      Discord.post(
        r,
        "general",
        e.mode === 1
          ? `aint no way ${opp.name} just got sent home by ${r.name} in ${e.title} lmaooo`
          : `aint no way ${opp.name} just got sent home by ${r.teamName || "an orgless stack"} lmaooo roster changes incoming?`,
        "vortex_eu"
      );
    }

    // 1v1 G-Tier Opponent Post-Match DM Discovery (#8 — rare & realistic in Realistic Grind!)
    if (won && e.tier === "G" && e.mode === 1 && opp && opp.name) {
      Discord.onSoloCupWin(r, opp.name, opp.mmr, r.pacing?.mode !== "fast");
    }

    const isFinal = en.stageIdx >= e.stages.length - 1;
    const next=en.draw?Circuit.next(en.draw,e,won):won&&!isFinal?
      {stageIdx:en.stageIdx+1,opponent:World.pickOpponent(r,e,en.stageIdx+1)}:null;
    // RLCS titles of an Open: out of the open bracket (top 32) and out of the Swiss stage (top 16)
    if (next && next.stageIdx > en.stageIdx && e.kind === "open" && e.mode === 3) {
      r.rlcsTags ||= [];
      const yr = String(state.currentDate || "2027").slice(0, 4);
      if (en.stageIdx === 0 && !r.rlcsTags.some((t) => t.kind === "contender" && t.season===e.season)) {
        const tag = `RLCS ${yr} Contender`;
        r.rlcsTags.push({ kind: "contender", season:e.season, title: tag, date: state.currentDate, event: e.title });
        r.titleUnlocked ||= state.currentDate;
        Standing.gainStanding(r.standing, { layer: "rlcs_open", points: 45, currentDate: state.currentDate });
        Discord.post(r, "news", `BREAKTHROUGH: ${r.teamName || r.name} won their way through the open bracket (Top 32) of ${e.title}, earning the "${tag}" RLCS title!`, "RLCS Official");
        for (const mate of new Set([...(r.stack || []), ...(r.friends || []).slice(0, 2)])) {
          Discord.post(r, "@" + mate, `YOOO WE CLEARED TOP 32!! FIRST RLCS CONTENDER TAG LETS GOOO 🔥`, mate);
        }
        Discord.post(r, "@Agent_Marcus", `saw u just cleared top-32 in ${e.title} and earned ur ${tag} tag. keep pushing into swiss and real orgs will start calling.`, "Agent Marcus");
      } else if (en.stageIdx === 1 && !r.rlcsTags.some((t) => t.kind === "challenger" && t.season===e.season)) {
        const tag = `RLCS ${yr} Challenger`;
        r.rlcsTags.push({ kind: "challenger", season:e.season, title: tag, date: state.currentDate, event: e.title });
        Standing.gainStanding(r.standing, { layer: "main_event", points: 60, currentDate: state.currentDate });
        Discord.post(r, "news", `TOP 16: ${r.teamName || r.name} came through the Swiss stage of ${e.title} and earned "${tag}"!`, "RLCS Official");
      }
    }
    if(next){
      // (a cup without a draw: the length for the next series, which the player may have changed during this one)
      Object.assign(en,{bestOf:e.bestOf},next,{status:"active"});
      // a series that was cut off is finished after the cup's last day: so is the rest of the run
      if (state.currentDate > e.end) en.resume = { homeWins: 0, awayWins: 0, games: [] };
      syncBadge(state,r);
      return {ok:true,won,finished:false,nextStage:en.label||e.stages[en.stageIdx],opponent:en.opponent};
    }
    const result=Circuit.finish(r,e,en.draw);
    en.status = "done";
    const tierIdx = World.TIERS.indexOf(e.tier);
    const champion = Boolean(won && isFinal);
    const place = result?.points?.place || (champion ? 1 : 2 ** (e.stages.length - en.stageIdx));
    // the archive keeps 50 cups; the best RLCS place counts for longer (pro.js)
    if (e.kind && e.kind !== "qualifier" && e.mode === 3 && result?.points) r.rlcsBest = Math.min(r.rlcsBest || 99, place);
    // a deep run: the playoffs of an RLCS event, the semifinals of any other cup
    const deepRun = champion || (e.kind ? place <= 8 : en.stageIdx >= Math.max(1, e.stages.length - 2));
    const prize=e.kind?Circuit.prizeFor(e,place):champion?e.prize:deepRun?e.prize*0.2:0;
    const prizeShare=Math.round(prize*(en.strict && e.mode===3?0.4:1/e.mode));
    Life.finish(r,en,champion,place);

    // Living series promotion
    const promoMsg = World.growSeries(r, e, champion || (result?.fieldQuality||0)>=0.5);
    if (promoMsg) Discord.post(r, "news", promoMsg, "BoostHub News");

    // G-Tier win grows bot stack MMR
    if (e.tier === "G" && champion) {
      r.gWins = (r.gWins || 0) + 1;
      if (!r.archive.length) r.debutGWin = true;

    }

    // First $25 milestone — only a real teammate (or real friend in 1v1) DMs you, never a made-up stranger!
    if (r.cash < 25 && r.cash + prizeShare >= 25) {
      const mate = e.mode === 1 ? (r.stack[0] || r.friends?.[0] || null) : (r.stack[0] || null);
      if (mate) {
        const msg = e.mode === 1
          ? `yo u actually just made $${prizeShare} playing 1s lmao first prize money lets goooo`
          : `yo we actually just made $${prizeShare} playing rocket league lmao first prize money lets goooo`;
        Discord.post(r, "@" + mate, msg, mate);
      }
    }
    if(prizeShare) Life.credit(r,eventId,prizeShare,e.title);
    if (champion) r.cupWins = (r.cupWins || 0) + 1;
    duo.onCup(state, r, en.roster, { id: eventId, title: e.title, champion, place, deep: Boolean(deepRun), money: prizeShare });
    news.cup(state, r, e, { champion, place, upset: en.upset || null }, buildAllMembers(state, r));

    // Update standing & tier records (an Open counts as rlcs_open, Lv. 5; its playoffs as main_event, Lv. 7)
    const layer =
      e.tier === "A"
        ? deepRun || champion
          ? "main_event"
          : "rlcs_open"
        : { G: "grassroots", D: "d_tier", C: "c_tier", B: "b_tier", S: "global" }[e.tier] || "grassroots";
    Standing.gainStanding(r.standing, { layer, points: champion ? 55 : deepRun ? 30 : 12, currentDate: state.currentDate });
    r.bestTierIdx = Math.max(r.bestTierIdx, tierIdx);
    if (deepRun && e.mode===3 && tierIdx >= 1) {
      r.provenTier = Math.max(r.provenTier || 0, tierIdx);
      r.provenRoster = (en.roster || []).map((x) => x.id);
      if (!r.club) { r.officialTeam = true; r.officialCore = r.provenRoster.slice(); }
    }
    if (e.tier === "D" && deepRun) r.lastDTierPlayoffs = state.currentDate;
    r.chem = Math.max(0, Math.min(100, (r.chem || 50) + (champion ? 10 : won ? 5 : -4)));

    // First D-Tier+ appearance unlocks Liquipedia + HUD Badge; every subsequent D/C/B/A/S finish dynamically updates Official OVR!
    if (tierIdx >= 1 && e.mode===3 && deepRun) {
      const evalRes = Standing.evaluateForClub(r, "teammate-eval", getPeers(state));
      if (!r.wikiUnlocked) {
        r.wikiUnlocked = true;
        r.wikiDate = state.currentDate;
        const u = user(state);
        // the first official rating: never below what he has reached by training and winning
        r.officialOvr = Math.max(evalRes.ovr, u && !r.club ? Math.round(Number(u.rating) || 0) : 0);
        if (u && !r.club) {
          u.rating = r.officialOvr;
          if (u.ratingExact != null) u.ratingExact = r.officialOvr;
        }
        syncBadge(state, r);
        const mate = r.stack[0] || r.friends?.[0] || null;
        if (mate) {
          Discord.post(r, "@" + mate, `bro ur actually unreal in that ${e.title} bracket, i swear ur easily semi-pro level already (${r.officialOvr} ovr). check liquipedia u literally got a page now`, mate);
        }
        Discord.post(r, "news", `Liquipedia created an official player page for ${r.name} following ${e.title}.`, "Liquipedia Bot");
        if (!r.rebranded && !r.club && r.stack.length === 2) r.pendingRebrand = true;
      } else {
        keepEarned(r, user(state));
        const nextOvr = Math.max(r.officialOvr || 50, Math.round(((r.officialOvr || evalRes.ovr) + evalRes.ovr) / 2));
        // the evaluation goes up to 96; a rating above that was earned and stays
        r.officialOvr = Math.max(r.officialOvr || 0, Math.min(96, Math.max(evalRes.ovr - 2, nextOvr)));
        const u = user(state);
        if (u && !r.club) {
          u.rating = r.officialOvr;
          if (u.ratingExact != null) u.ratingExact = r.officialOvr;
        }
      }
    }
    // Award Major Contender / Major Champion tags on S-Tier RLCS Major!
    if (e.tier === "S") {
      r.rlcsTags ||= [];
      const yr = String(state.currentDate || "2027").slice(0, 4);
      const kind=e.id+(champion?":champ":":played");
      if (!r.rlcsTags.some(t=>t.kind===kind)) {
        const title=e.title+(champion?" Champion":" Contender");
        r.rlcsTags.push({ kind, title, date: state.currentDate, event: e.title });
        Discord.post(r, "news", `${champion ? "CHAMPIONS" : "TOURNAMENT RUN"}: ${r.teamName || r.name} finished ${champion ? "1st" : stageName} at ${e.title} and earned "${title}"!`, "RLCS Official");
      }
    }

    // Orgless team breakthrough tracking (ported from u64-club.js: 2 D-Tier+ / RLCS Top-32 runs earn org pickup offers!)
    // an Open or a Major is a breakthrough from the top 16 on
    const breakthrough = deepRun || (e.kind && place <= 16);
    if(tierIdx>=1 && e.mode===3 && !breakthrough) r.orglessRuns=null;
    if (tierIdx >= 1 && e.mode===3 && breakthrough && !r.club && !r.orgSigned) {
      const core=Life.unit(en.roster||[]);
      if(r.runCore!==core) {r.orglessRuns=null;r.orgPickupOffers=[];r.runCore=core;}
      const newOffers = ExtendedPool.recordOrglessBreakthrough(r, place, e.title, state.currentDate);
      if (newOffers && newOffers.length) {
        Discord.post(
          r,
          "news",
          `Org Watch: ${r.teamName || r.name}'s orgless roster has drawn ${newOffers.length} organization pickup offer(s) after consecutive breakthroughs!`,
          "BoostHub News"
        );
      }
    }

    // First RLCS Title milestone -> Friends congrats + Agent's first DM!
    if (champion && e.kind === "open" && !r.titleUnlocked) {
      r.titleUnlocked = state.currentDate;
      for (const mate of new Set([...(r.stack || []), ...(r.friends || []).slice(0, 3)])) {
        Discord.post(r, "@" + mate, `BRO U ACTUALLY WON AN RLCS OPEN WTF GGS`, mate);
      }
      Discord.post(r, "@Agent_Marcus", `congrats on the rlcs contender title. when ur ready to negotiate a real org contract lmk`, "Agent Marcus");
    }

    (r.completed ||= {})[eventId]=state.currentDate;
    r.archive.unshift({
      eventId, roster:en.roster, result, playerName:r.name, teamName:r.club||(Array.isArray(r.stack)&&r.stack.length&&r.teamName&&r.teamName.toLowerCase()!=="free agent"?r.teamName:null), prize:e.prize, stages:e.stages.slice(), split:e.split,season:e.season, kind:e.kind, shares:en.strict && e.mode===3?"40/30/30":"equal",
      distribution:[{id:state.userPlayerId,name:r.name,amount:prizeShare},...(en.roster||[]).map((x,i,arr)=>{
        const rest=Math.round(prize)-prizeShare;
        return {id:x.id,name:x.name,amount:Math.floor(rest/arr.length)+Number(i<rest%arr.length)};
      })],
      date: state.currentDate,
      title: e.title,
      tier: e.tier,
      mode: e.mode,
      won: champion,
      placement: champion ? "1st" : stageName,
      money: prizeShare,
      rounds: en.rounds,
    });
    if (r.archive.length > 50) r.archive.length = 50;

    const winnerLabel = e.mode === 1 ? r.name : (r.club || r.teamName || r.name);
    const allMem = buildAllMembers(state, r);
    const srvName = e.official && !e.ewc ? "rlcs" : e.name;
    const annCh = srvName === "rlcs" ? "rlcs:announcements" : `t:${srvName}:announcements`;
    const genCh = srvName === "rlcs" ? "rlcs:general" : `t:${srvName}:general`;
    const orgAuthor = e.ewc ? "EWC Official" : e.official ? "RLCS Admin" : "Bracket Bot";

    // Organizer Final Results Announcement in the tournament server's #announcements (podium, tiered prizes, line-by-line bracket run, @ping!)
    const meLabel = `@${r.name}${e.mode > 1 && winnerLabel !== r.name ? ` (${winnerLabel})` : ""}`;
    // The podium is the draw's own. An RLCS event in 3v3 is decided by the career (Circuit.settle): only a final
    // you played in is final here, everybody else's result comes with the career's
    const out = en.draw?.out || [];
    const decided = champion || place === 2 || !(e.mode === 3 && ["open", "major", "lcq", "worlds"].includes(e.kind));
    const nameAt = (key, x) => (key === "user" ? meLabel : x?.name);
    const podium = (n) => out.filter((x) => x.place === n).map((x) => nameAt(x.key, x)).filter(Boolean);
    const pay = (n) => Math.round((e.kind ? Circuit.prizeFor(e, n) : n === 1 ? e.prize : e.prize * 0.2) || 0);
    const money = (n, each) => (pay(n) ? ` ($${pay(n)}${each ? " each" : ""})` : "");
    const firstPrize = pay(1);
    const lastRound = en.rounds[en.rounds.length - 1] || null;
    const firstPlaceName = champion ? meLabel : (result?.champion || lastRound?.opponent || "Champion");

    const standingsLines = decided
      ? [
          `🥇 1st — ${firstPlaceName}${money(1)}`,
          podium(2).length ? `🥈 2nd — ${podium(2)[0]}${money(2)}` : null,
          podium(4).length ? `🥉 3rd–4th — ${podium(4).join(" / ")}${money(4, true)}` : null,
        ].filter(Boolean)
      : [`${meLabel}: Top ${place}${money(place)}`];

    const bracketLines = (en.rounds || []).map(
      (rd) => `• ${rd.stage}: ${winnerLabel} ${rd.score} ${rd.opponent} (${rd.won ? "W" : "L"})`
    );

    const annParts = [
      decided ? `🏆 **${e.title} — Final Results**` : `**${e.title} — run over for ${winnerLabel}**`,
      champion
        ? `Congrats to ${firstPlaceName} on winning **${e.title}**! 🎉`
        : decided
          ? `**${e.title}** has concluded! Congrats to ${firstPlaceName} on taking the title and to all top finishers!`
          : `The event goes on without ${meLabel}. The champion is announced when it is over.`,
      "",
      decided ? "**Final Standings & Prizes:**" : "**Result:**",
      ...standingsLines,
    ];
    if (bracketLines.length) {
      annParts.push("", champion ? "**Champion's Bracket Run:**" : `**${winnerLabel}'s Bracket Run:**`, ...bracketLines);
    }
    annParts.push("", "GGs everyone — see you in the next bracket!");

    Discord.post(r, annCh, annParts.join("\n"), orgAuthor, { pingUser: champion || deepRun, eventId: e.id });

    // Tier-scaled tournament server #general & BoostHub #general celebration & @pings!
    const isWorlds = e.kind === "worlds";
    const isMajorOrEwc = e.kind === "major" || Boolean(e.ewc);
    const isRegional = e.kind === "open" || e.kind === "lcq" || (e.tier === "A" && !isMajorOrEwc && !isWorlds);
    const scaleKey = isWorlds ? "worlds" : isMajorOrEwc ? "major" : isRegional ? "regional" : (e.tier || "G");
    const homeReg = String(r.region || "EU").toLowerCase();
    const modeTag = e.mode === 1 ? "1s" : `${e.mode}v${e.mode}`;

    if (champion || deepRun) {
      const srvPool = Discord.membersForServer(e.name, allMem, World.generateCalendar(r, state.currentDate), r.stack, homeReg)
        .filter((m) => m && m.name && m.name !== r.name);
      const proPool = allMem.filter((m) => m && m.name && m.name !== r.name && (m.pro || m.semi || (m.mmr || 0) >= 1800));
      const regPeers = allMem.filter((m) => m && m.name && m.name !== r.name && m.region === homeReg);
      const rand = L.seeded(`cup-gg:${e.id}:${state.currentDate}`);
      const finalistName = champion && lastRound?.opponent && lastRound.opponent !== r.name ? lastRound.opponent : null;
      const pickFrom = (pool, exclude, maxN = 45) => {
        const avail = pool.slice(0, Math.min(pool.length, maxN)).filter((m) => !exclude.has(m.name));
        if (!avail.length) return null;
        const chosen = avail[Math.floor(rand() * avail.length)].name;
        exclude.add(chosen);
        return chosen;
      };

      // How many players congratulate in tournament #general vs BoostHub #general (scales smoothly from Community -> Worlds explosion!)
      const srvCount = champion
        ? ({ G: 2, D: 3, C: 4, B: 5, regional: 7, major: 9, worlds: 13 }[scaleKey] || 2)
        : ({ G: 1, D: 1, C: 2, B: 2, regional: 3, major: 4, worlds: 5 }[scaleKey] || 1);
      const hubCount = champion
        ? ({ G: 1, D: 2, C: 2, B: 3, regional: 4, major: 5, worlds: 7 }[scaleKey] || 1)
        : (["regional", "major", "worlds"].includes(scaleKey) ? 2 : 0);

      const srvLinesByScale = {
        worlds: [
          `WORLD CHAMPION @${r.name} 🏆🏆🏆 ACTUALLY UNBELIEVABLE`,
          `NO WAY @${r.name} JUST WON WORLDS!! HISTORY MADE RIGHT IN FRONT OF US`,
          `GOAT STATUS UNLOCKED @${r.name}!! BEST WORLDS RUN IN ROCKET LEAGUE HISTORY`,
          `TEARS IN MY EYES BRO @${r.name} REALLY LIFTED THE WORLD CHAMPIONSHIP TROPHY 🏆`,
          `@${r.name} JUST CONQUERED THE ENTIRE WORLD ON STAGE!! PURE CINEMA 🔥🔥🔥`,
          `EVERY PRO IN THE WORLD JUST WATCHED @${r.name} TAKE OVER LAN, HUGE CONGRATS`,
          `WE JUST WITNESSED GREATNESS @${r.name}!! UNREAL GRAND FINAL`,
          `CONGRATS @${r.name}!! WORLD CHAMP TITLE LOCKED FOREVER 🏆`,
          `@${r.name} WAS LITERALLY UNPLAYABLE ALL PLAYOFFS, DESERVED WORLD CHAMPION`,
          `STAND UP AND APPLAUD @${r.name}!! GREATEST SERIES I'VE EVER WATCHED`,
          `MASSIVE CONGRATS @${r.name}!! FROM THE GRIND TO WORLD CHAMPION!!`,
          `@${r.name} ON TOP OF THE WORLD!! ENJOY EVERY SECOND OF THAT TROPHY`,
          `LEGENDARY RUN BY @${r.name}!! WORLD CHAMPIONS BABY 🏆🔥`,
        ],
        major: [
          `MAJOR CHAMPION @${r.name}!! 🏆 WHAT A LAN RUN!!`,
          `NO WAY @${r.name} ACTUALLY JUST TOOK ${e.title} ON STAGE!! 🔥`,
          `CONGRATS @${r.name}!! COMPLETELY TOOK OVER THE PLAYOFFS`,
          `@${r.name} IS BUILT FOR LAN!! HUGE CONGRATS ON THE TROPHY 🏆`,
          `WHAT A FINAL!! HUGE RESPECT @${r.name}, DESERVED CHAMPION`,
          `UNREAL PERFORMANCE BY @${r.name} ALL WEEKEND, MAJOR WINNER!!`,
          `@${r.name} JUST SHOCKED THE WHOLE WORLD AT ${e.title}!! LETS GOOO`,
          `PURE ICE IN THE VEINS FROM @${r.name} ON CHAMPIONSHIP SUNDAY`,
          `MASSIVE CONGRATS @${r.name}!! INTERNATIONAL TROPHY SECURED 🏆🔥`,
        ],
        regional: [
          `@${r.name} JUST WON AN RLCS REGIONAL??? CONGRATS BRO!! 🏆🔥`,
          `NO WAY @${r.name} ACTUALLY TOOK ${e.title}!! INSANE RUN`,
          `REGIONAL CHAMPION @${r.name}!! COMPLETELY LOCKED IN ALL PLAYOFFS`,
          `HUGE CONGRATS @${r.name}!! THAT GRAND FINAL WAS PURE CINEMA`,
          `@${r.name} JUST RAN THROUGH THE ENTIRE ${r.region} BRACKET!! GGS`,
          `DESERVED WIN @${r.name}!! REAL CONTENDER FOR THE MAJOR NOW`,
          `MASSIVE W @${r.name}!! RLCS TROPHY SECURED 🏆`,
        ],
        B: [
          `HUGE CONGRATS @${r.name}!! taking ${e.title} is massive`,
          `@${r.name} just ran through a stacked B-Tier bracket ngl, ggs!`,
          `deserved win @${r.name} 🔥 pro scouts definitely watching after that run`,
          `cleanest final i've watched all week @${r.name}, congrats!`,
          `wp @${r.name}!! big trophy right there`,
        ],
        C: [
          `congrats @${r.name}!! huge win in ${e.title} 🔥`,
          `@${r.name} looked unstoppable in playoffs ngl, ggs`,
          `wp @${r.name}, deserved C-Tier dub!`,
          `clean bracket run @${r.name} 👏`,
        ],
        D: [
          `congrats @${r.name}!! big win in ${e.title}`,
          `@${r.name} was cooking all bracket ngl, ggs 🔥`,
          `wp @${r.name}, deserved win!`,
        ],
        G: [
          `congrats @${r.name}!! ran the whole ${modeTag} bracket`,
          `wp @${r.name} deserved win 🔥`,
        ],
      };

      const usedSrv = new Set([r.name]);
      if (finalistName) {
        usedSrv.add(finalistName);
        Discord.post(
          r,
          genCh,
          isWorlds || isMajorOrEwc
            ? `ggs @${r.name}, gave everything we had in that final — huge congrats on the trophy, well deserved`
            : `ggs @${r.name}, clean series in the final ngl`,
          finalistName,
          { pingUser: true, congrats: true }
        );
      }

      const poolForSrv = isWorlds || isMajorOrEwc ? (proPool.length >= srvCount ? proPool : srvPool) : (isRegional && proPool.length >= srvCount ? proPool : srvPool);
      const lines = champion ? (srvLinesByScale[scaleKey] || srvLinesByScale.G) : [
        `wp @${r.name}, solid ${stageName.toLowerCase()} run in ${e.title}`,
        `ggs @${r.name}, so close to taking the whole thing`,
        `respect @${r.name}, crazy deep run in ${e.title} 🔥`,
        `@${r.name} almost pulled it off, huge showing today`,
        `unlucky in the end @${r.name}, still a massive result!`,
      ];
      const targetSrvCount = finalistName ? Math.max(1, srvCount - 1) : srvCount;
      for (let i = 0; i < targetSrvCount && i < lines.length; i++) {
        const who = pickFrom(poolForSrv, usedSrv, 80);
        if (!who) break;
        Discord.post(r, genCh, lines[i], who, { pingUser: i < 2 || isWorlds || isMajorOrEwc || isRegional, congrats: true });
      }

      // BoostHub main server #general reactions (scales smoothly from 1 chill ping for Community to a full explosion for Regional/Major/Worlds!)
      const hubLinesByScale = {
        worlds: [
          `EVERYONE GET IN HERE @${r.name} JUST WON THE WORLD CHAMPIONSHIP 🏆🏆🏆`,
          `NO WAY SOMEONE FROM THIS SERVER JUST BECAME WORLD CHAMPION!! CONGRATS @${r.name}!!`,
          `@${r.name} ACTUALLY COMPLETED ROCKET LEAGUE!! UNREAL RUN 🔥🔥🔥`,
          `BRO WE WATCHED @${r.name} GRIND FROM NOTHING TO WORLD CHAMP!! HUGE CONGRATS`,
          `HISTORY!! @${r.name} LIFTING THE WORLDS TROPHY IS PURE CINEMA 🏆`,
          `CONGRATS @${r.name}!! GREATEST STORYLINE IN RLCS HISTORY`,
          `@${r.name} WORLD CHAMP!! SERVER IS GOING CRAZY RN 🎉🎉`,
        ],
        major: [
          `YOOO @${r.name} JUST WON ${e.title}!! MAJOR CHAMPION!! 🏆🔥`,
          `NO WAY @${r.name} TOOK AN INTERNATIONAL LAN!! MASSIVE CONGRATS!!`,
          `@${r.name} ACTUALLY LIFTED THE TROPHY ON STAGE, UNREAL!!`,
          `HUGE CONGRATS @${r.name}!! BEST RUN OF THE SEASON BY FAR`,
          `@${r.name} IS HIM!! MAJOR CHAMP BABY 🏆`,
        ],
        regional: [
          `YOOO @${r.name} JUST WON ${e.title}!! RLCS REGIONAL CHAMP!! 🏆`,
          `CONGRATS @${r.name}!! insane playoff run in ${r.region}`,
          `@${r.name} really went all the way in an RLCS Open 🔥 ggs!`,
          `massive W @${r.name}, deserved regional title!`,
        ],
        B: [
          `yo @${r.name} just won ${e.title}!! huge congrats 🔥`,
          `congrats @${r.name}, big B-Tier trophy right there`,
          `@${r.name} looking pro-ready after that ${e.title} win ngl`,
        ],
        C: [
          `yo @${r.name} just took ${e.title}!! congrats bro`,
          `clean win by @${r.name} in ${e.title} 🔥`,
        ],
        D: [
          `congrats @${r.name} on winning ${e.title}!!`,
          `yo @${r.name} just took ${e.title} clean ngl, ggs`,
        ],
        G: [
          `yo @${r.name} just took ${e.title} clean ngl, ggs`,
        ],
      };

      // the two of you are one name in the scene
      const pair = duo.among(state, en.roster).map((id) => player(state, id)?.name).filter(Boolean);
      if (pair.length) {
        const both = [`@${r.name}`, ...pair.map((n) => `@${n}`)].join(" & "), who = pickFrom(srvPool, new Set([...usedSrv, ...pair]), 80);
        const say = champion
          ? [`${both} is an actual problem in ${modeTag}, that chemistry is not normal`, `how long have ${both} been playing together?? they rotate like one guy`, `${both} winning ${e.title} together, love to see it`]
          : [`${both} are so close to a title, that duo is going places`, `did not have ${both} on my bracket but here we are, wp`];
        if (who) Discord.post(r, genCh, say[Math.floor(rand() * say.length)], who, { pingUser: true, congrats: true });
      }

      const usedHub = new Set([r.name, ...pair]);
      const hubLines = champion
        ? (hubLinesByScale[scaleKey] || hubLinesByScale.G)
        : [`huge ${stageName.toLowerCase()} finish by @${r.name} at ${e.title}, wp!`, `so close @${r.name}, massive run at ${e.title} 🔥`];
      const hubPool = regPeers.length >= hubCount ? regPeers : allMem.filter((m) => m && m.name && m.name !== r.name);
      for (let i = 0; i < hubCount && i < hubLines.length; i++) {
        const who = pickFrom(hubPool, usedHub, 60);
        if (!who) break;
        Discord.post(r, "general", hubLines[i], who, { pingUser: i === 0 || isWorlds || isMajorOrEwc, congrats: true });
      }

      // On Worlds / Major win, real friends & stack mates also blow up your DMs!
      if (champion && (isWorlds || isMajorOrEwc)) {
        const closePeople = [...new Set([...(r.stack || []), ...(r.friends || [])])].filter((nm) => nm && nm !== r.name).slice(0, isWorlds ? 5 : 3);
        for (const nm of closePeople) {
          Discord.post(
            r,
            "@" + nm,
            isWorlds
              ? `BROOOOO U ACTUALLY JUST WON THE WORLD CHAMPIONSHIP!! 🏆🔥 STILL CAN'T BELIEVE IT, SO PROUD OF U MAN`
              : `YOOO CONGRATS ON WINNING ${e.title}!! 🏆 MASSIVE LAN DUB BRO, SO HYPED FOR U`,
            nm,
            { pingUser: true, congrats: true }
          );
        }
      }
    }

    // BoostHub official #news for D-Tier+
    if (tierIdx >= 1) {
      Discord.post(
        r,
        "news",
        champion ? `${winnerLabel} won ${e.title}${firstPrize ? ` ($${firstPrize} prize pool)` : ""}!` : `${winnerLabel} finished ${stageName} at ${e.title}.`,
        "BoostHub News"
      );
    }
    // Append this completed tournament into each stack mate's Recent Sessions log
    if (e.mode >= 2 && Array.isArray(r.stack) && r.stack.length) {
      const cupMates=(en.roster||[]).map(x=>x.name);
      for (const nm of cupMates) {
        const st = ensureMateStat(r, nm, null, state.currentDate);
        st.sessions = [
          {
            date: state.currentDate,
            kind: `${e.tier === "G" ? "Community" : `${e.tier}-Tier`} ${e.mode}v${e.mode}`,
            wl: `${en.rounds.filter((x) => x.won).length}W-${en.rounds.filter((x) => !x.won).length}L`,
            unit: "cup",
            good: champion || deepRun,
            place: result?.points?.place || null,
            stage: champion ? null : stageName,
            money: (en.strict && e.mode === 3) ? Math.round(prize * 0.3) : Math.round(prize / e.mode),
            eventId,
            note: e.title,
          },
          ...(st.sessions || []),
        ].slice(0, 8);
      }
    }
    delete r.entries[eventId];
    proCheck(state, r);
    syncBadge(state, r);
    return { ok: true, won: champion, finished: true, prizeShare, placement: champion ? "1st" : stageName };
  }

  function simulateCupRound(state, r, eventId) {
    const en = r.entries[eventId];
    if (!en || en.status === "done") return { ok: false, why: "invalid" };
    if(!Career.ready(state,r,en)) return ERR("roster","Check match date and registered players.");
    const rand = L.seeded(`cup-sim:${eventId}:${en.rounds.length}`);
    const mode = Number(en.event.mode) || 3;
    const userMmr = mode === 1 ? (r.mmr1 || r.mmr || 1400) : mode === 2 ? (r.mmr2 || r.mmr || 1500) : (r.mmr3 || r.mmr || 1500);
    let teamMmr = userMmr;
    if (mode>1) {
      const mateMmrs=en.roster.map(x=>x.mmr);
      const avgMate = mateMmrs.reduce((s, x) => s + x, 0) / mateMmrs.length;
      teamMmr = mode === 2 ? userMmr * 0.55 + avgMate * 0.45 : userMmr * 0.5 + avgMate * 0.5;
    }
    const myMmr = teamMmr + Life.performance(r,en.roster,en.opponent.name) + ((r.chem || 50) - 50) * 1.6;
    const oppMmr = en.opponent?.mmr || 1550;
    const pWin = 1 / (1 + Math.pow(10, (oppMmr - myMmr) / 360));
    const bo = en.bestOf || en.event.bestOf || 3;
    const need = Math.ceil(bo / 2);
    let mw=en.resume?.homeWins||0;
    let ow=en.resume?.awayWins||0;
    while (mw < need && ow < need) {
      if (rand() < pWin) mw++;
      else ow++;
    }
    return resolveCupRound(state, r, eventId, { won: mw > ow, myGoals: mw, oppGoals: ow });
  }

  // ------------------------------------------------------------------ Live Rocket League Launch Engine (Trials, Cups, 6Mans)

  let liveOff = null;
  let inRoadLive = 0;
  const syntheticPlayers = new Map(); // temporary bot player objects during live RL matches
  const isRoadFx = (fx) => !!(fx && (fx.rlcTrial || fx.rlcRoadCup || fx.rlcSixMans));
  const roadFixtures = (state) => (state && Array.isArray(state.fixtures) ? state.fixtures.filter(isRoadFx) : []);
  const effRating = (p) => {
    const f = league("effectiveRating");
    if (f) return safe("effectiveRating", () => f(p), Number(p?.rating) || 65);
    return Number(p?.rating) || 65;
  };

  /** Anchor bot difficulty identically to Ranked: top #5 of the career defines the ceiling for R.botRatingFor */
  function topAnchor(state, mode = 3) {
    const rk = rankedSvc();
    if (rk && typeof rk.topAnchor === "function") {
      const a = safe("ranked topAnchor", () => rk.topAnchor(state, mode), null);
      if (a && Number.isFinite(a.mmr) && Number.isFinite(a.rating)) return a;
    }
    const best = (state?.players || [])
      .filter((p) => p && !p.retired && !p.isUser && p.teamId >= 0)
      .map((p) => effRating(p))
      .sort((a, b) => b - a)
      .slice(0, 5);
    const rating = best.length ? Math.round((best.reduce((a, b) => a + b, 0) / best.length) * 10) / 10 : 90;
    const mmr = mode === 1 ? 1740 : mode === 2 ? 2320 : 2120;
    return { mmr, rating, top: "compact" };
  }

  /** Calibrated bot rating for a given MMR using ranked/rating.js's exact curve (with sub-SSL cup boost so bots stay competitive!) */
  function calibratedBotRating(mmr, mode, state, cupBoost = true) {
    const m = Number(mmr) || (mode === 1 ? 1150 : 1500);
    // Below SSL, tournament bots play noticeably sluggishly on the compressed ladder -> +175 MMR at <=C2, tapering smoothly (and monotonically) to 0 at SSL!
    let boost = 0;
    if (cupBoost) {
      if (Number(mode) === 1 && m < 1500) {
        boost = Math.round(175 * Math.max(0, Math.min(1, (1500 - m) / 450)));
      } else if (Number(mode) !== 1 && m < 1860) {
        boost = Math.round(175 * Math.max(0, Math.min(1, (1860 - m) / 545)));
      }
    }
    const effMmr = m + boost;
    if (RankedRating && typeof RankedRating.botRatingFor === "function") {
      const top = topAnchor(state, mode);
      return RankedRating.botRatingFor(effMmr, mode, top, top.top || "compact");
    }
    return Math.max(48, Math.min(96, Math.round(54 + Math.max(0, effMmr - 1000) * 0.036)));
  }

  function rankTierForMmr(mmr, mode = 3) {
    if (RankedRating && typeof RankedRating.rankOf === "function") {
      return RankedRating.rankOf(Number(mmr) || 1500, mode).i;
    }
    return Math.max(0, Math.min(21, Discord.rankInfo(mmr, mode).tier));
  }

  function makeGhostBody(g) {
    const empty = () => ({ games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 });
    const es = league("emptyStats");
    const mkStats = () => (es ? safe("emptyStats", () => es(), empty()) : empty());
    return {
      id: g.id,
      name: g.name,
      teamId: g.teamId ?? -1,
      rating: g.rating,
      ratingExact: g.rating,
      age: g.age || 19,
      form: 0,
      isUser: false,
      nation: g.nation || "GB",
      retired: false,
      absence: null,
      morale: 72,
      moraleStage: "happy",
      wantsOut: false,
      refusing: false,
      benchedRun: 0,
      peakAge: 23,
      contractSeasons: 0,
      season: mkStats(),
      career: mkStats(),
      potential: g.rating,
      followers: 300,
      wage: 0,
      freeAgent: true,
      rankedGhost: true,
    };
  }

  function ghostOf(state, id) {
    if (syntheticPlayers.has(id)) return syntheticPlayers.get(id);
    for (const fx of roadFixtures(state)) {
      const list = fx.rlcSixMans?.ghosts || fx.rlcRoadCup?.ghosts || [];
      const g = list.find((x) => x.id === id);
      if (!g) continue;
      const body = makeGhostBody(g);
      syntheticPlayers.set(id, body);
      return body;
    }
    return null;
  }

  function makeTempBot(state, info, mode, teamId, ghostsArr, botsMap, tiersMap, metaMap) {
    const name = String(typeof info === "string" ? info : info?.name || "Bot").slice(0, 20);
    const mmr = Math.round(Number(typeof info === "object" ? info?.mmr : 1500) || 1500);
    const peakMmr = Math.round(Number(typeof info === "object" ? info?.peakMmr : mmr + 65) || mmr + 65);
    const want = calibratedBotRating(mmr, mode, state);
    const pid = typeof info === "object" ? info?.playerId ?? null : null;
    const same = (p) => p && !p.retired && !p.isUser && p.name.toLowerCase() === name.toLowerCase();
    const existing = (state.players || []).find((p) => pid != null && p?.id === pid && same(p)) || (state.players || []).find(same);
    const id = existing ? existing.id : 1850000 + (Math.abs(L.seeded(`rbot:${name}:${teamId}`)() * 800000) | 0) + ghostsArr.length;

    botsMap[id] = Math.round(want * 10) / 10;
    tiersMap[id] = rankTierForMmr(mmr, mode);
    metaMap[id] = { mmr, peakMmr };

    if (!existing) {
      const g = {
        id,
        name,
        rating: Math.max(40, Math.min(99, Math.round(want))),
        teamId: -1,
        age: 19,
        portraitFile: typeof info === "object" ? info?.portraitFile || null : null,
      };
      ghostsArr.push(g);
      syntheticPlayers.set(id, makeGhostBody(g));
    }
    return id;
  }

  // ---- Export Bot Scoreboard Avatars to BakkesMod photos/<key>.png (#7!) ----
  const exportedPhotoKeys = new Set();
  function exportMatchBotAvatars(state, fixtureId) {
    const bmDataFile = fn("main", "bmDataFile");
    if (!bmDataFile || !state) return;
    const dir = safe("bmDataFile", () => bmDataFile("photos"), null);
    if (!dir || typeof dir !== "string") return;

    const fx = (state.fixtures || []).find((f) => f && f.id === Number(fixtureId));
    if (!fx || !(fx.rlcSixMans || fx.rlcRoadCup || fx.rlcRanked)) return;

    const assetsRoot = path.join(__dirname, "..", "..", "assets");
    const ids = new Set([].concat(...Object.values(fx.lineups || {})));
    let electron = null;
    try {
      electron = require("electron");
    } catch {
      electron = null;
    }
    const nativeImage = electron && electron.nativeImage;
    const byId = league("playerById");
    let dirReady = false;

    for (const id of ids) {
      if (id === state.userPlayerId) continue;
      const p = (byId ? safe("playerById", () => byId(state, id), null) : null) || ghostOf(state, id) || player(state, id);
      if (!p || !p.name || p.isUser) continue;
      const key = String(p.name).toLowerCase().replace(/[^a-z0-9]/g, "");
      const dst = path.join(dir, `${key}.png`);
      // (looked at each time: ranked takes its profile pictures away again after a match)
      if (!key || (exportedPhotoKeys.has(key) && fs.existsSync(dst))) continue;
      try {
        if (fs.existsSync(dst)) {
          exportedPhotoKeys.add(key);
          continue;
        }
        const srcPath = path.join(assetsRoot, ...Handles.avatarFile(p.name).split("/")); // the picture the hub shows
        if (!fs.existsSync(srcPath)) continue;

        let pngBytes = null;
        if (nativeImage && typeof nativeImage.createFromPath === "function") {
          const ni = nativeImage.createFromPath(srcPath);
          if (ni && !ni.isEmpty()) pngBytes = ni.resize({ width: 128, height: 128 }).toPNG();
        }
        if (!pngBytes) continue;
        if (!dirReady) {
          fs.mkdirSync(dir, { recursive: true });
          dirReady = true;
        }
        fs.writeFileSync(dst, pngBytes);
        exportedPhotoKeys.add(key);
      } catch (e) {
        log.warn(`bot scoreboard avatar ${key}: ${e && e.message}`);
      }
    }
  }

  ctx.events.on("game:match-starting", (e) => {
    const st = (e && e.state) || ctx.game.state();
    const fid = e && Array.isArray(e.args) ? e.args[0] : st?.pendingMatch;
    if (st && fid != null) safe("exportMatchBotAvatars", () => exportMatchBotAvatars(st, fid));
  });

  function installLive() {
    if (liveOff) return true;
    if (!LIVE_HOOKS.every((id) => ctx.hooks.has(id))) return false;
    const any = { anyCareer: true };
    const top = { anyCareer: true, priority: TOP };
    const offs = [];

    if (ctx.hooks.has("league:playerById")) {
      offs.push(
        ctx.hooks.around(
          "league:playerById",
          (next, s, id, ...rest) => {
            const res = next(s, id, ...rest);
            if (res || !(Number(id) >= 1800000)) return res;
            return ghostOf(s, Number(id)) || res;
          },
          any
        )
      );
    }
    offs.push(
      ctx.hooks.around(
        "league:withIntlStats",
        (next, s, fx, lineups, f, ...rest) => {
          if (!isRoadFx(fx)) return next(s, fx, lineups, f, ...rest);
          const swapped = [];
          const seen = new Set();
          const byId = league("playerById");
          for (const id of [].concat(...(lineups || []))) {
            if (seen.has(id)) continue;
            seen.add(id);
            const p = (byId ? byId(s, id) : player(s, id)) || ghostOf(s, id);
            if (!p) continue;
            swapped.push([p, p.season]);
            p.season = { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 };
          }
          inRoadLive++;
          try {
            return f();
          } finally {
            inRoadLive--;
            for (const [p, season] of swapped) p.season = season;
          }
        },
        any
      )
    );
    offs.push(ctx.hooks.around("league:applySeriesResult", (next, ...a) => (inRoadLive > 0 ? undefined : next(...a)), top));
    offs.push(ctx.hooks.around("league:adjustUserStrength", (next, ...a) => (inRoadLive > 0 ? undefined : next(...a)), top));
    offs.push(ctx.hooks.around("league:socialAfterMatch", (next, s, r, fx, ...rest) => (isRoadFx(fx) ? undefined : next(s, r, fx, ...rest)), top));
    offs.push(ctx.hooks.around("league:openUserPostPrompt", (next, s, r, fx, ...rest) => (isRoadFx(fx) ? undefined : next(s, r, fx, ...rest)), top));
    offs.push(
      ctx.hooks.around(
        "league:nextUserSeries",
        (next, s, r, fid, ...rest) => {
          const fx = (s && Array.isArray(s.fixtures) ? s.fixtures : []).find((f) => f && f.id === fid);
          return isRoadFx(fx) ? null : next(s, r, fid, ...rest);
        },
        top
      )
    );
    if (ctx.hooks.has("main:raiseCurtain")) {
      offs.push(
        ctx.hooks.around(
          "main:raiseCurtain",
          (next, fx, kind, ...rest) => {
            if (!isRoadFx(fx)) return next(fx, kind, ...rest);
            // Multi-game Bo3/Bo5 series (6Mans & Road Cups): allow the between-game curtain so RL transitions
            // smoothly between games just like RLCS, while still suppressing the final club series curtain.
            if (kind === "game" && (Number(fx.bestOf) || 1) > 1) return next(fx, kind, ...rest);
            if (kind === "game" || kind === "series") return Promise.resolve();
            return next(fx, kind, ...rest);
          },
          top
        )
      );
    }
    // Bo5 / Bo3 Series Handoff (Fix #2): when Game N ends in a 6Mans / Road Cup series, wait ~3s for Rocket League's
    // post-match whistle/podium transition, cleanly disconnect to Main Menu via RCON (same proven pattern as keep-rl-open)
    // so RLBot opens Game N+1 from a clean Main Menu instead of dumping the user into an empty private match!
    let lastRoadGameEndAt = 0;
    ctx.events.on("bm:match-report", () => {
      const s = ctx.game.state();
      const fx = s && s.pendingMatch != null ? (s.fixtures || []).find((f) => f && f.id === s.pendingMatch) : null;
      if (isRoadFx(fx)) lastRoadGameEndAt = Date.now();
    });
    if (ctx.hooks.has("main:startNextSeriesGame")) {
      offs.push(
        ctx.hooks.around(
          "main:startNextSeriesGame",
          async (next, fx, ...rest) => {
            if (!isRoadFx(fx)) return next(fx, ...rest);
            const s = ctx.game.state();
            const gameNo = (Array.isArray(fx.games) ? fx.games.length : 0) + 1;
            const bestOf = Number(fx.bestOf) || 5;
            ctx.ui.push("roadMatchGame", {
              fixtureId: fx.id,
              kind: fx.rlcSixMans ? "sixmans" : fx.rlcRoadCup ? "cup" : "trial",
              gameNo,
              bestOf,
              homeWins: Number(fx.homeWins) || 0,
              awayWins: Number(fx.awayWins) || 0,
            });
            safe("exportMatchBotAvatars", () => exportMatchBotAvatars(s, fx.id));
            const status = fn("main", "sendStatus");
            try {
              if (status) status("starting", `Preparing Game ${gameNo} of ${bestOf} (${fx.homeWins || 0}-${fx.awayWins || 0})...`, "arena");
            } catch {
              /* optional status */
            }
            const isTest = !!(process.env.NODE_ENV === "test" || process.env.RLC_TEST);
            if (!isTest) {
              const sinceEnd = Date.now() - lastRoadGameEndAt;
              if (lastRoadGameEndAt && sinceEnd >= 0 && sinceEnd < 3200) {
                await new Promise((r) => setTimeout(r, 3200 - sinceEnd));
              }
              const rcon = fn("main", "rconSend");
              if (typeof rcon === "function") {
                let left = false;
                try {
                  await rcon(["rcon_refresh_allowed", 'unreal_command "disconnect"'], 3000);
                  left = true;
                } catch {
                  left = false;
                }
                if (left) {
                  log.info(`road-to-pro: returned Rocket League to main menu before game ${gameNo} of ${bestOf}`);
                  await new Promise((r) => setTimeout(r, 2800));
                }
              }
            }
            // cancelled while we waited: there is nothing to start any more
            const now = ctx.game.state();
            if (!now || now.pendingMatch !== fx.id || !roadFixtures(now).includes(fx)) return undefined;
            return next(fx, ...rest);
          },
          any
        )
      );
    }
    // Calibrate EVERY Road-to-Pro bot (6Mans & Cups) to its exact MMR strength via main:botTomlFor (Fixes #14!)
    if (ctx.hooks.has("main:botTomlFor")) {
      offs.push(
        ctx.hooks.around(
          "main:botTomlFor",
          (next, pObj, points, ...rest) => {
            const s = ctx.game.state();
            const fx = s && s.pendingMatch != null ? (s.fixtures || []).find((f) => f && f.id === s.pendingMatch) : null;
            const botsMap = fx && (fx.rlcSixMans?.bots || fx.rlcRoadCup?.bots);
            const want = botsMap && pObj ? botsMap[pObj.id] : null;
            if (!Number.isFinite(want)) return next(pObj, points, ...rest);
            return next(pObj, (Number(points) || 0) + (want - effRating(pObj)), ...rest);
          },
          any
        )
      );
    }
    if (ctx.hooks.has("main:scoreBugSpec")) {
      offs.push(
        ctx.hooks.after(
          "main:scoreBugSpec",
          (spec, args) => {
            const fx = args && args[0];
            if (!isRoadFx(fx) || !spec || typeof spec !== "object") return spec;
            if (fx.rlcTrial) {
              return { ...spec, header: ["TRIAL"], left: { ...(spec.left || {}), name: fx.rlcTrial.club } };
            }
            if (fx.rlcRoadCup) {
              const rc = fx.rlcRoadCup;
              const rankPng = (icon) => {
                if (!icon) return null;
                const p = path.join(__dirname, "..", "..", "assets", "ranks", ...String(icon).split("/")) + ".png";
                return fs.existsSync(p) ? p : null;
              };
              const leftSide = rc.myClubId != null && !rc.mySolo
                ? { ...(spec.left || {}), name: rc.myTeam }
                : { ...(spec.left || {}), name: rc.myTeam, abbrev: rc.myTag || tagOfName(rc.myTeam), logoPath: rc.mySolo ? rankPng(rc.myRankIcon) : null, crop: null, dark: false, color: "#2f74d8" };
              const rightSide = rc.realClubId != null && !rc.oppSolo
                ? { ...(spec.right || {}), name: rc.oppTeam }
                : { ...(spec.right || {}), name: rc.oppTeam, abbrev: rc.oppTag || tagOfName(rc.oppTeam), logoPath: rc.oppSolo ? rankPng(rc.oppRankIcon) : null, crop: null, dark: false, color: "#e07b2c" };
              return {
                ...spec,
                style: "regional",
                header: [rc.tier === "G" ? "COMMUNITY" : `${rc.tier}-TIER`, String(rc.stage || "").toUpperCase()],
                left: leftSide,
                right: rightSide,
              };
            }
            if (fx.rlcSixMans) {
              const sm = fx.rlcSixMans;
              return {
                ...spec,
                style: "regional",
                header: ["RL6MANS", `RANK ${sm.rank}`],
                left: { ...(spec.left || {}), name: sm.isStacks && sm.blueName ? sm.blueName : "BLUE TEAM", abbrev: sm.isStacks && sm.blueName ? tagOfName(sm.blueName) : "BLU", logoPath: null, crop: null, dark: false, color: "#2f74d8" },
                right: { ...(spec.right || {}), name: sm.isStacks && sm.orangeName ? sm.orangeName : "ORANGE TEAM", abbrev: sm.isStacks && sm.orangeName ? tagOfName(sm.orangeName) : "ORG", logoPath: null, crop: null, dark: false, color: "#e07b2c" },
              };
            }
            return spec;
          },
          any
        )
      );
    }
    offs.push(
      ctx.hooks.after(
        "league:applyUserResult",
        (r, args) => {
          const s = args[0];
          const fx = args[1];
          if (isRoadFx(fx)) {
            if (fx.played && !fx.rlcDone) {
              fx.rlcDone = true;
              safe("finishLiveRoad", () => finishLiveMatch(s, fx));
            } else if (!fx.played) {
              ctx.ui.push("roadMatchGame", {
                fixtureId: fx.id,
                kind: fx.rlcSixMans ? "sixmans" : fx.rlcRoadCup ? "cup" : "trial",
                gameNo: (Array.isArray(fx.games) ? fx.games.length : 0) + 1,
                bestOf: Number(fx.bestOf) || 5,
                homeWins: Number(fx.homeWins) || 0,
                awayWins: Number(fx.awayWins) || 0,
              });
            }
          }
          return r;
        },
        any
      )
    );
    liveOff = offs;
    return true;
  }

  /** matches this hub started since it was opened: an open one in the save that is not here was cut off by a closed hub */
  const launched = new Set();

  /**
   * With Rocket League still closed, the game's match start reports "finished" at once and opens the game, then loads
   * the match (seen 2026-12-20): a fixture that was just started and is not played yet stays for a while.
   */
  const STARTING_MS = 3 * 60 * 1000;
  /** the files the relay and the game shared for this match */
  function dropMatchFiles(fx) {
    const token = (fx.rlcSixMans || fx.rlcRoadCup)?.timeline;
    if (!/^[0-9a-f]{32}$/.test(token || "")) return;
    for (const end of [".json", ".qc", ".qc.results"]) fs.rm(path.join(os.tmpdir(), "boosthub-" + token + end), { force: true }, () => {});
  }
  /** before a new start: whatever was left open by a start that never came */
  const freshen = (state) => (roadFixtures(state).length && !ctx.game.matchRunning() ? purgeRoadFixtures(state) : 0);

  function purgeRoadFixtures(state, force = false) {
    if (!state) return 0;
    const list = roadFixtures(state);
    if (!list.length) syntheticPlayers.clear();
    let n = 0;
    for (const fx of list) {
      if (!force && (state.pendingMatch === fx.id || (!fx.played && Date.now() - (fx.rlcAt || 0) < STARTING_MS))) continue;
      if(!fx.played && (fx.homeWins||fx.awayWins)) {
        const sc=data(state).scene;
        const entry=fx.rlcSixMans?sc?.six?.lobby:sc?.entries?.[fx.rlcRoadCup?.eventId];
        if(entry?.fixtureId===fx.id) entry.resume={homeWins:fx.homeWins,awayWins:fx.awayWins,games:fx.games||[]};
      }
      if (state.pendingMatch === fx.id) {
        state.pendingMatch = null;
        if ("liveGame" in state) state.liveGame = false;
      }
      state.fixtures = (state.fixtures || []).filter((x) => x !== fx);
      dropMatchFiles(fx);
      n++;
    }
    const r = isPlayerCareer(state) ? data(state).scene : null;
    if (r) {
      const trial=data(state).trial;
      if(trial?.fixtureId!=null && !roadFixtures(state).some(f=>f.id===trial.fixtureId)) trial.fixtureId=null;
      if (r.six?.lobby?.fixtureId != null && !roadFixtures(state).some((f) => f.id === r.six.lobby.fixtureId)) {
        r.six.lobby.fixtureId = null;
      }
      for (const en of Object.values(r.entries || {})) {
        if (en && en.fixtureId != null && !roadFixtures(state).some((f) => f.id === en.fixtureId)) {
          en.fixtureId = null;
        }
      }
    }
    if (!roadFixtures(state).length) syntheticPlayers.clear();
    return n;
  }

  /** Force-abort any live or stuck Road to Pro fixture so the launcher can NEVER remain stuck on 0% loading (#1!) */
  function cancelLiveRoad(state) {
    if (!state) return { ok: true };
    const openRoad = roadFixtures(state);
    const hasPendingRoad = state.pendingMatch != null && openRoad.some((f) => f.id === state.pendingMatch);
    if (hasPendingRoad || ctx.game.matchRunning()) {
      for (const name of ["pauseUnfinishedMatch", "cancelMatch", "abortMatch", "clearLiveWait"]) {
        const f = fn("main", name);
        if (f) {
          safe(name, () => f());
          if (name === "pauseUnfinishedMatch" || name === "cancelMatch") break;
        }
      }
      if (hasPendingRoad) {
        state.pendingMatch = null;
        if ("liveGame" in state) state.liveGame = false;
      }
    }
    const removed = purgeRoadFixtures(state, true);
    if (removed || hasPendingRoad) {
      safe("save", () => !ctx.game.matchRunning() && ctx.game.save());
    }
    ctx.ui.push("roadMatchCancelled", { removed });
    return { ok: true, removed };
  }

  // ---- Lifecycle Recovery & Snapshot Isolation (matches ranked/main.js!) ----
  ctx.events.on("game:career-loaded", ({ state }) =>
    safe("road career-loaded", () => {
      syntheticPlayers.clear();
      if (!state || !isPlayerCareer(state)) return;
      // Sync all existing Discord friends into Ranked Party & My Stack into Squad (faTeam) on career load!
      const d = data(state);
      const r = d?.scene;
      // a trial of version 1 had no last day; the career may not have a scene yet
      if (d?.trial && !d.trial.expires) d.trial.expires = L.addDays(state.currentDate, 10);
      if (r) {
        for(const fx of roadFixtures(state)) if(fx.played && !fx.rlcDone) {
          finishLiveMatch(state,fx);
          fx.rlcDone=true;
        }
        const members = buildAllMembers(state, r);
        if (Array.isArray(r.friends) && r.friends.length) {
          for (const fnm of r.friends) syncFriendToRanked(state, r, fnm, members);
        }
        if (Array.isArray(r.stack) && r.stack.length) {
          syncStackToFaTeam(state, r, members);
        }
        syncBadge(state, r);
      }
      // Rescue stuck saves: a Road match that is open in the save but was not started since this hub opened was cut off.
      // Its score by games stays with the lobby or cup, and the series goes on from there.
      if (state.pendingMatch != null && !launched.has(state.pendingMatch) && roadFixtures(state).some((f) => f.id === state.pendingMatch)) {
        state.pendingMatch = null;
        if ("liveGame" in state) state.liveGame = false;
      }
      if (!ctx.game.matchRunning()) {
        const cleaned = purgeRoadFixtures(state, true);
        if (cleaned) {
          log.info(`road-to-pro: rescued ${cleaned} stale match fixture(s) on career load`);
          const t = setTimeout(() => safe("save", () => ctx.game.state() === state && !ctx.game.matchRunning() && ctx.game.save()), 1200);
          if (t && typeof t.unref === "function") t.unref();
        }
      }
    })
  );

  ctx.events.on("game:career-closed", () => {
    syntheticPlayers.clear();
  });

  ctx.events.on("game:match-finished", ({ state, ok }) =>
    safe("road match-finished", () => {
      if (!state || !isPlayerCareer(state) || state.pendingMatch != null) return;
      const open = roadFixtures(state).filter((f) => !f.played);
      if (open.length && purgeRoadFixtures(state, ok === false)) {
        ctx.ui.push("roadMatchFailed", { ok: ok !== false });
      }
    })
  );

  // a series together that never got going: its fixture goes at once, so the next try is not blocked for minutes
  ctx.events.on("coop:road-ended", ({ fixtureId, said }) =>
    safe("road series together ended", () => {
      const state = ctx.game.state();
      const fx = roadFixtures(state).find((f) => f.id === fixtureId);
      if (!fx || fx.played || state.pendingMatch === fx.id || !purgeRoadFixtures(state, true)) return;
      ctx.ui.push("roadMatchFailed", { ok: false, together: true, why: said || "" });
      duo.changed();
      safe("save", () => ctx.game.save());
    })
  );

  if (ctx.hooks.has("engine:advance")) {
    ctx.hooks.before("engine:advance", (state) => safe("road purge before advance", () => (isPlayerCareer(state) && roadFixtures(state).length ? purgeRoadFixtures(state, false) : 0)));
  }

  // Never write temporary Road-to-Pro custom fixtures (with dummy awayId) to disk so the Load screen NEVER shows "Next match: Gentle Mates"!
  if (ctx.hooks.has("main:writeSave")) {
    ctx.hooks.around(
      "main:writeSave",
      (next, id, payload, ...rest) => {
        try {
          const st = payload && payload.state;
          if (st && isPlayerCareer(st) && Array.isArray(st.fixtures) && st.fixtures.some(isRoadFx)) {
            const roadIds = new Set();
            const sc = data(st).scene;
            const cleanFixtures = st.fixtures.filter((f) => {
              if (!isRoadFx(f)) return true;
              roadIds.add(f.id);
              if (!f.played && (f.homeWins || f.awayWins) && sc) {
                const entry = f.rlcSixMans ? sc.six?.lobby : sc.entries?.[f.rlcRoadCup?.eventId];
                if (entry && entry.fixtureId === f.id) {
                  entry.resume = { homeWins: f.homeWins, awayWins: f.awayWins, games: f.games || [] };
                }
              }
              return false;
            });
            const cleanState = {
              ...st,
              fixtures: cleanFixtures,
              pendingMatch: roadIds.has(st.pendingMatch) ? null : st.pendingMatch,
            };
            return next(id, { ...payload, state: cleanState }, ...rest);
          }
        } catch (e) {
          log.warn(`road writeSave sanitize: ${e.message}`);
        }
        return next(id, payload, ...rest);
      },
      { priority: 500, anyCareer: true }
    );
  }

  ctx.events.on("game:snapshot", ({ state, snapshot }) =>
    safe("road snapshot", () => {
      if (!state || !isPlayerCareer(state) || !snapshot || !snapshot.career) return;
      const list = roadFixtures(state);
      if (list.length) {
        const extra = [];
        for (const fx of list) {
          const gs = fx.rlcSixMans?.ghosts || fx.rlcRoadCup?.ghosts || [];
          for (const g of gs) extra.push(ghostOf(state, g.id) || makeGhostBody(g));
        }
        if (extra.length && Array.isArray(snapshot.career.players)) {
          snapshot.career.players = snapshot.career.players.concat(extra);
        }
      }
      // ALWAYS strip Road to Pro custom fixtures from snapshot.career.fixtures (even if game:career-loaded just purged state.fixtures!)
      // so Home "Next match" NEVER shows "RLCS · Free Agent vs Gentle Mates" on reload or mid-series!
      if (Array.isArray(snapshot.career.fixtures)) {
        const removedIds = new Set();
        snapshot.career.fixtures = snapshot.career.fixtures.filter((f) => {
          if (isRoadFx(f)) {
            removedIds.add(f.id);
            return false;
          }
          return true;
        });
        if (removedIds.size && removedIds.has(snapshot.career.pendingMatch)) {
          snapshot.career.pendingMatch = null;
        }
      }
    })
  );

  function liveStatus(state) {
    if (setting("trialInRL", state) === false) return { ok: false, why: "off" };
    if (!fn("main", "playMatch") || !LIVE_HOOKS.every((id) => ctx.hooks.has(id))) return { ok: false, why: "game" };
    if (state.pendingMatch != null || ctx.game.matchRunning()) return { ok: false, why: "match" };
    const rb = fn("main", "rlbotAvailable");
    if (rb && !safe("rlbotAvailable", () => !!rb(), true)) return { ok: false, why: "bots" };
    return { ok: true };
  }

  function launchCustomFixture(state, { homeId, awayId, homeLineup, awayLineup, teamSize = 3, bestOf = 3, stage = "road", botShift = { mine: 0, opp: 0 }, meta }) {
    if(roadFixtures(state).some(x=>!x.played)) return ERR("match");
    const st = liveStatus(state);
    if (!st.ok) return { ok: false, why: st.why };
    if (!installLive()) return { ok: false, why: "game" };
    const fid = state.nextId++;
    const fx = {
      id: fid,
      kickoff: true,
      teamSize,
      lineups: { [homeId]: homeLineup, [awayId]: awayLineup },
      homeId,
      awayId,
      date: state.currentDate,
      played: false,
      overtime: false,
      userPlayed: false,
      bestOf,
      games: [],
      homeWins: 0,
      awayWins: 0,
      homeGoals: 0,
      awayGoals: 0,
      scorerIds: [],
      assistIds: [],
      stage,
      mode: "ranked",
      round: 0,
      botShift,
      rlcAt: Date.now(),
      ...meta,
    };
    const sc=data(state).scene;
    const resume=fx.rlcSixMans?sc?.six?.lobby?.resume:sc?.entries?.[fx.rlcRoadCup?.eventId]?.resume;
    if(resume) Object.assign(fx,resume);
    state.fixtures.push(fx);
    launched.add(fid);
    ctx.ui.push("roadMatchGame", {
      fixtureId: fid,
      kind: fx.rlcSixMans ? "sixmans" : fx.rlcRoadCup ? "cup" : "trial",
      gameNo: (Array.isArray(fx.games) ? fx.games.length : 0) + 1,
      bestOf: Number(fx.bestOf) || 3,
      homeWins: Number(fx.homeWins) || 0,
      awayWins: Number(fx.awayWins) || 0,
    });
    safe("exportMatchBotAvatars", () => exportMatchBotAvatars(state, fid));
    const playMatch = fn("main", "playMatch");
    try {
      const res = playMatch(fid, false);
      if (res && typeof res.then === "function") {
        // the game says no without an error (a drill runs, BakkesMod's setup or the bots are missing): then it never
        // took the match, and the cup said "running in Rocket League" for minutes
        let taken = state.pendingMatch === fid;
        res.then(
          () => (taken = taken || state.pendingMatch === fid || fx.played || fx.games.length > 0) || refused(state, fx),
          (e) => (log.warn("playMatch:", e && e.message), state.pendingMatch === fid || refused(state, fx))
        );
      } else if (res && res.ok === false) {
        state.fixtures = state.fixtures.filter((x) => x.id !== fid);
        return { ok: false, why: "game" };
      }
    } catch (e) {
      log.error("playMatch failed:", e);
      state.fixtures = state.fixtures.filter((x) => x.id !== fid);
      return { ok: false, why: "game" };
    }
    return { ok: true, launched: true, fixtureId: fid };
  }

  /** the game did not take the match: its fixture goes at once, and its own words go to the page */
  function refused(state, fx) {
    safe("road start refused", () => {
      // only when the game says so: with Rocket League still closed its start is "finished" at once and loads later
      const status = safe("status", () => ctx.game.get("main", "matchStatus"), null) || {};
      if (status.phase !== "error" && status.phase !== "needs-bots") return;
      if (ctx.game.state() !== state || !roadFixtures(state).includes(fx) || !purgeRoadFixtures(state, true)) return;
      const why = String(status.msg || "");
      log.warn(`road to pro: the game did not take the match${why ? `: ${why}` : ""}`);
      ctx.ui.push("roadMatchFailed", { ok: false, refused: true, why });
      safe("save", () => ctx.game.save());
    });
  }

  function playLiveTrial(state, d) {
    const tr = d.trial;
    const fa = faTeam(state);
    const club = team(state, tr.clubId);
    const auto = league("autoLineup");
    if (!fa || !club) return { ok: false, why: "club" };
    const squad=[...new Set([...(auto?safe("autoLineup",()=>auto(state,club),[])||[]:[]),...club.playerIds])].filter(id=>id!==state.userPlayerId);
    // a friend of the team who is here plays the trial beside you, with one of the club's
    const friends=d.scene?duo.mates(state,d.scene).filter(p=>duo.here(p.id)).map(p=>p.id):[];
    const mates=[...friends,...(tr.step===1?squad.slice(-2):squad.slice(0,2))].slice(0,2);
    const sparring = clubs(state)
      .filter((c) => c.team.id !== club.id)
      .sort((a, b) => Math.abs(a.bar - tr.bar) - Math.abs(b.bar - tr.bar))[0];
    if (!sparring || mates.length < 2) return { ok: false, why: "club" };
    const opp = (auto ? safe("autoLineup", () => auto(state, sparring.team), sparring.team.playerIds) : sparring.team.playerIds).slice(0, 3);
    const res = launchCustomFixture(state, {
      homeId: fa.id,
      awayId: sparring.team.id,
      homeLineup: [state.userPlayerId, ...mates],
      awayLineup: opp,
      teamSize: 3,
      bestOf: 1,
      stage: "trial",
      meta: { rlcTrial: { id: tr.id, clubId: tr.clubId, club: tr.club } },
    });
    if (res.ok) tr.fixtureId = res.fixtureId;
    return res;
  }

  function tagOfName(name) {
    const s = String(name || "").trim();
    if (!s) return "RL";
    const words = s.split(/[\s._-]+/).filter(Boolean);
    if (words.length >= 2) {
      const ini = words.map((w) => w.replace(/[^A-Za-z0-9]/g, "")[0] || "").join("").toUpperCase();
      if (ini.length >= 2) return ini.slice(0, 4);
    }
    const clean = s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    return (clean || "RL").slice(0, 3);
  }

  function resolveOppRoster(state, r, en, members = []) {
    const e = en.event;
    const size = Number(e?.mode) || 3;
    const opp = en.opponent || {};
    const mKey = "mmr" + size, pKey = "peak" + size;
    const byName = new Map(members.map((m) => [String(m.name || "").toLowerCase(), m]));
    const byId = new Map(members.filter((m) => m.playerId != null).map((m) => [m.playerId, m]));
    const enrich = (p) => {
      const m = (p.playerId != null ? byId.get(p.playerId) : null) || byName.get(String(p.name || "").toLowerCase()) || null;
      const mmr = Math.round(Number(p.mmr || m?.[mKey] || opp.mmr) || (size === 1 ? 1150 : 1450));
      const peakMmr = Math.max(mmr, Math.round(Number(p.peakMmr || m?.[pKey] || m?.peakMmr || mmr + 55)));
      return {
        playerId: p.playerId ?? m?.playerId ?? null,
        name: p.name || m?.name || "Player",
        mmr,
        peakMmr,
        portraitFile: p.portraitFile || m?.portraitFile || null,
      };
    };
    if (Array.isArray(opp.roster) && opp.roster.length >= size) {
      return opp.roster.slice(0, size).map(enrich);
    }
    if (opp.clubId != null) {
      const oppClub = team(state, opp.clubId);
      if (oppClub) {
        const ids = [...new Set([...(oppClub.lineup || []), ...(oppClub.playerIds || [])])];
        const list = ids.map((id) => player(state, id)).filter(Boolean).slice(0, size).map((p) => {
          const m = byId.get(p.id);
          const fallbackMmr = size === 1 ? Math.round(900 + Math.max(0, ratingOf(p) - 45) * 19) : Math.round(1100 + Math.max(0, ratingOf(p) - 45) * 32);
          const mmr = Math.round(Number(m?.[mKey]) || fallbackMmr);
          const peakMmr = Math.max(mmr, Math.round(Number(m?.[pKey] || m?.peakMmr || mmr + 65)));
          return { playerId: p.id, name: p.name, mmr, peakMmr, portraitFile: m?.portraitFile || null };
        });
        if (list.length >= size) return list;
      }
    }
    if (size === 1) {
      const m = byName.get(String(opp.name || "").toLowerCase());
      const mmr = Math.round(Number(opp.mmr || m?.mmr1) || 1150);
      const peakMmr = Math.max(mmr, Math.round(Number(opp.peakMmr || m?.peak1 || mmr + 45)));
      return [{ playerId: m?.playerId ?? null, name: opp.name || "Opponent", mmr, peakMmr, portraitFile: m?.portraitFile || null }];
    }
    const regLow = String(opp.region || r.region || "EU").toLowerCase();
    const regPool = withoutFriends(r, members).filter((m) => m && m.name && m.name !== r.name && String(m.region || "").toLowerCase() === regLow && !m.pro);
    if (regPool.length >= size) {
      const rand = L.seeded(`oppros:${e?.id}:${opp.name}`);
      const hint = Number(opp.mmr) || 1450;
      const near = regPool.filter((m) => Math.abs((Number(m[mKey] || m.mmr2 || m.mmr) || 1450) - hint) <= 220);
      const src = near.length >= size ? near : regPool;
      const out = [], used = new Set();
      for (let i = 0; i < size * 4 && out.length < size; i++) {
        const m = src[Math.floor(rand() * src.length)];
        if (m && !used.has(m.name)) {
          used.add(m.name);
          const mmr = Math.round(Number(m[mKey] || m.mmr2 || m.mmr) || hint);
          const peakMmr = Math.max(mmr, Math.round(Number(m[pKey] || m.peakMmr || mmr + 55)));
          out.push({ playerId: m.playerId ?? null, name: m.name, mmr, peakMmr, portraitFile: m.portraitFile || null });
        }
      }
      if (out.length >= size) return out;
    }
    const baseMmr = Math.round(Number(opp.mmr) || 1450);
    return Array.from({ length: size }, (_, i) => ({
      playerId: null,
      name: `${String(opp.name || "Opp").split(" ")[0]}_${i + 1}`,
      mmr: baseMmr,
      peakMmr: baseMmr + 65,
      portraitFile: null,
    }));
  }

  function playLiveCup(state, r, eventId) {
    const en = r.entries[eventId];
    if (!en || en.status === "done") return { ok: false, why: "invalid" };
    const e = en.event;
    if(!Career.ready(state,r,en)) return ERR("roster");
    const myTeamId = state.userTeamId;
    const realClubId = en.opponent?.clubId != null ? en.opponent.clubId : null;
    const oppClub = realClubId != null ? team(state, realClubId) : clubs(state).find(x=>x.team.id!==myTeamId)?.team;
    if (!oppClub || oppClub.id===myTeamId) return { ok: false, why: "club" };

    const size = Number(e.mode) || 3;
    const userModeMmr = Math.round(Number(size === 1 ? (r.mmr1 || 1150) : size === 2 ? (r.mmr2 || r.mmr || 1450) : (r.mmr3 || r.mmr || 1450)));
    const members = buildAllMembers(state, r);
    const byName = new Map(members.map((m) => [String(m.name || "").toLowerCase(), m]));
    const oppRoster = resolveOppRoster(state, r, en, members);
    const ghosts = [];
    const bots = {};
    const tiers = {};
    const meta = {};
    const homeLineup = [state.userPlayerId];
    const homeSidePlayers = [{ name: r.name, isUser: true, mmr: userModeMmr }];
    for (let i = 0; i < size - 1; i++) {
      const rp = en.roster[i];
      const lm = rp ? byName.get(String(rp.name || "").toLowerCase()) : null;
      const modeMmr = Math.round(Number(lm?.["mmr" + size] || rp?.mmr || r["mmr" + size] || r.mmr || 1450));
      const modePeak = Math.max(modeMmr, Math.round(Number(lm?.["peak" + size] || lm?.peakMmr || modeMmr + 65)));
      homeSidePlayers.push({ name: rp?.name || "Mate", isUser: false, mmr: modeMmr });
      homeLineup.push(makeTempBot(state, { ...rp, playerId: rp?.id ?? null, mmr: modeMmr, peakMmr: modePeak, portraitFile: lm?.portraitFile || null }, size, myTeamId, ghosts, bots, tiers, meta));
    }
    const awayLineup = [];
    const awaySidePlayers = [];
    for (let i = 0; i < size; i++) {
      const rp = oppRoster[i];
      const pName = rp?.name || `${en.opponent.name.split(" ")[0]}_${i + 1}`;
      const pMmr = Math.round(Number(rp?.mmr || en.opponent.mmr || (size === 1 ? 1150 : 1450)));
      awaySidePlayers.push({ name: pName, isUser: false, mmr: pMmr });
      awayLineup.push(
        makeTempBot(
          state,
          { name: pName, mmr: pMmr, peakMmr: rp?.peakMmr || pMmr + 65, portraitFile: rp?.portraitFile || null },
          size,
          oppClub.id,
          ghosts,
          bots,
          tiers,
          meta
        )
      );
    }

    const hasMyTeam = Boolean(r.club || (Array.isArray(r.stack) && r.stack.length > 0 && r.teamName && r.teamName.toLowerCase() !== "free agent"));
    const mySolo = !hasMyTeam;
    const myTeam = hasMyTeam ? (r.club || r.teamName) : r.name;
    const myTag = mySolo
      ? tagOfName(r.name)
      : (r.club ? team(state, myTeamId)?.abbrev : r.crest?.tag) || tagOfName(myTeam);
    const oppSolo = Boolean(en.opponent?.solo || (size === 1 && realClubId == null && !en.opponent?.org && !en.opponent?.stackName));
    const oppTeam = oppSolo && oppRoster[0]?.name ? oppRoster[0].name : en.opponent.name;
    const oppTag = realClubId != null
      ? (team(state, realClubId)?.abbrev || tagOfName(oppTeam))
      : (en.opponent?.tag || tagOfName(oppTeam));
    const oppModeMmr = oppRoster.length
      ? Math.round(oppRoster.reduce((s, p) => s + (Number(p.mmr) || en.opponent.mmr || 1450), 0) / oppRoster.length)
      : Math.round(Number(en.opponent.mmr) || (size === 1 ? 1150 : 1450));
    const myRankIcon = rankPartForMmr(userModeMmr, size).icon;
    const oppRankIcon = rankPartForMmr(oppModeMmr, size).icon;

    const res = launchCustomFixture(state, {
      homeId: myTeamId,
      awayId: oppClub.id,
      homeLineup,
      awayLineup,
      teamSize: size,
      bestOf: en.bestOf || e.bestOf || 3,
      stage: "cup",
      meta: {
        rlcRoadCup: {
          eventId: e.id,
          eventTitle: e.title,
          tier: e.tier,
          official: Boolean(e.official || e.kind),
          ewc: Boolean(e.ewc),
          mode: size,
          stage: en.label || e.stages[en.stageIdx] || "Final",
          myTeam,
          myTag,
          mySolo,
          myClubId: r.club ? myTeamId : null,
          myRankIcon,
          myMmr: userModeMmr,
          oppTeam,
          oppTag,
          oppSolo,
          realClubId,
          oppRankIcon,
          oppMmr: oppModeMmr,
          blue: homeSidePlayers,
          orange: awaySidePlayers,
          timeline: crypto.randomBytes(16).toString("hex"),
          ghosts,
          bots,
          tiers,
          meta,
          done: false,
        },
      },
    });
    if (res.ok) en.fixtureId = res.fixtureId;
    return res;
  }

  function rankPartForMmr(mmr, mode = 3) {
    const ri = RankedRating && typeof RankedRating.rankOf === "function" ? RankedRating.rankOf(mmr, mode) : null;
    if (!ri) return { en: "Grand Champion I", de: "Grand Champion I", icon: "rl/grand-champion-1" };
    const fam = { gc: "grand-champion", ssl: "supersonic-legend" }[ri.t] || ri.t || "unranked";
    const icon = ri.n ? `rl/${fam}-${ri.n}` : `rl/${fam}`;
    const label = ri.label || `${fam.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}${ri.n ? " " + ["", "I", "II", "III"][ri.n] : ""}`;
    return { en: label, de: label, icon };
  }

  function playLiveSixMans(state, r) {
    if (!r.six || !r.six.lobby) return { ok: false, why: "invalid" };
    const lobby = r.six.lobby;
    const myTeamId = state.userTeamId;
    const awayClub = clubs(state).find(x=>x.team.id!==myTeamId)?.team || state.teams.find((x) => x && x.id !== myTeamId);
    if (!awayClub) return { ok: false, why: "club" };

    const ghosts = [];
    const bots = {};
    const tiers = {};
    const meta = {};
    const homeLineup = lobby.blue.map((p) => (p.isUser ? state.userPlayerId : makeTempBot(state, p, 3, myTeamId, ghosts, bots, tiers, meta)));
    const awayLineup = lobby.orange.map((p) => makeTempBot(state, p, 3, awayClub.id, ghosts, bots, tiers, meta));
    const avgOf = (arr) => (arr && arr.length ? Math.round(arr.reduce((s, p) => s + (Number(p.mmr) || 1500), 0) / arr.length) : 1500);
    const blueAvg = avgOf(lobby.blue);
    const orangeAvg = avgOf(lobby.orange);

    const res = launchCustomFixture(state, {
      homeId: myTeamId,
      awayId: awayClub.id,
      homeLineup,
      awayLineup,
      teamSize: 3,
      bestOf: lobby.bestOf || 5,
      stage: "sixmans",
      meta: {
        rlcSixMans: {
          id: lobby.id,
          rank: lobby.rank,
          rankInfo: rankPartForMmr(blueAvg, 3),
          oppInfo: rankPartForMmr(orangeAvg, 3),
          isStacks: Boolean(lobby.isStacks),
          blueName: lobby.blueName || null,
          orangeName: lobby.orangeName || null,
          blue: lobby.blue,
          orange: lobby.orange,
          timeline: crypto.randomBytes(16).toString("hex"),
          ghosts,
          bots,
          tiers,
          meta,
          done: false,
        },
      },
    });
    if (res.ok) lobby.fixtureId = res.fixtureId;
    return res;
  }

  /** everybody in a 6Mans or cup match for Rocket League's own scoreboard (car-presets board.boardNames), a club's tag
   *  before the name where one is known */
  function boardPeople(state, fx) {
    const x = fx && (fx.rlcSixMans || fx.rlcRoadCup);
    if (!x) return [];
    const mode = fx.rlcSixMans ? 3 : Number(x.mode || fx.teamSize) || 3;
    return [...(x.blue || []), ...(x.orange || [])].filter((p) => p && p.name && p.mmr).map((p) => {
      const name = String((p.isUser && user(state)?.name) || p.name);
      const rank = RankedRating && typeof RankedRating.rankOf === "function" ? RankedRating.rankOf(p.mmr, mode) : null;
      return { name, show: p.clubTag ? `[${p.clubTag}] ${name}` : name, mmr: p.mmr, i: rank ? rank.i : -1 };
    });
  }

  /** Build Ranked-compatible menuReport payload so BoostHub's in-game Full-Time shows modern Nexus 6Mans UI (Fixes #10!) */
  function buildSixMansMenuReport(state, fx) {
    if (/** @type {any} */ (globalThis).__rlcIngameHost) return null; // the menu inside Rocket League shows it itself
    if (!fx || (!fx.rlcSixMans && !fx.rlcRoadCup)) return null;
    const sm = fx.rlcSixMans || null;
    const rc = fx.rlcRoadCup || null;
    const mode = sm ? 3 : Number(rc.mode || fx.teamSize) || 3;
    const bmDirFn = fn("main", "bmDir");
    const bmDir = bmDirFn ? safe("bmDir", () => bmDirFn(), null) : null;
    if (!bmDir) return null;
    const dir = path.join(bmDir, "data", "rlcareercore", "board");
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      return null;
    }
    const assets = path.join(__dirname, "..", "..", "assets");
    const exportAsset = (src, file) => {
      const dst = path.join(dir, file);
      if (!fs.existsSync(dst) && fs.existsSync(src)) fs.copyFileSync(src, dst);
    };
    for (const font of ["space-grotesk", "manrope", "unbounded", "ibm-plex-mono"]) {
      exportAsset(path.join(assets, "ranked", "postmatch", font + ".ttf"), "bh-" + font + ".ttf");
    }
    exportAsset(path.join(assets, "ranked", "postmatch", "arena.jpg"), "bh-arena.jpg");
    exportAsset(path.join(assets, "ranked", "postmatch", "nexus.png"), "bh-nexus-v2.png");

    // Export user avatar for in-game Nexus post-match card (identical to ranked/main.js!)
    let avatar = "";
    try {
      const portraitSvc = ctx.services.has("career-portrait") ? ctx.services.get("career-portrait") : null;
      const uObj = user(state);
      const image = state.profile?.avatar || (portraitSvc && uObj ? portraitSvc.forPlayer(uObj.name) : null);
      if (typeof image === "string" && /^data:image\/(png|jpeg|webp);base64,/i.test(image) && image.length < 6000000) {
        const bytes = Buffer.from(image.slice(image.indexOf(",") + 1), "base64");
        avatar = "bh-user-" + crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16) + (image.startsWith("data:image/jpeg") ? ".jpg" : ".png");
        const fpath = path.join(dir, avatar);
        if (!fs.existsSync(fpath)) fs.writeFileSync(fpath, bytes);
      }
    } catch {
      avatar = "";
    }

    const rankLogoFor = (mmr) => {
      const ri = RankedRating && typeof RankedRating.rankOf === "function" ? RankedRating.rankOf(mmr, mode) : null;
      if (!ri) return { code: sm ? `6M ${sm.rank}` : "CUP", logo: "" };
      const fam = { gc: "grand-champion", ssl: "supersonic-legend" }[ri.t] || ri.t || "unranked";
      const iconRel = ri.n ? `rl/${fam}-${ri.n}` : `rl/${fam}`;
      const logo = "bh-" + iconRel.replace("/", "-") + ".png";
      exportAsset(path.join(assets, "ranks", ...iconRel.split("/")) + ".png", logo);
      const code = ri.i === 21 ? "SSL" : ["B", "S", "G", "P", "D", "C", "GC"][Math.floor(ri.i / 3)] + ((ri.i % 3) + 1) + " DIV" + ri.div;
      return { code, logo };
    };

    const row = (p, teamIdx) => {
      const { code, logo } = rankLogoFor(p.mmr || (mode === 1 ? 1150 : 1500));
      return {
        team: teamIdx,
        me: Boolean(p.isUser),
        name: p.name,
        mmr: Math.round(p.mmr || (mode === 1 ? 1150 : 1500)),
        code,
        logo,
      };
    };
    const blueList = sm ? sm.blue || [] : rc.blue || [{ name: rc.myTeam || "You", isUser: true, mmr: rc.myMmr || 1150 }];
    const orangeList = sm ? sm.orange || [] : rc.orange || [{ name: rc.oppTeam || "Opponent", isUser: false, mmr: rc.oppMmr || 1150 }];
    const blueRows = blueList.map((p) => row(p, 0));
    const orangeRows = orangeList.map((p) => row(p, 1));
    const people = [...blueRows.filter((x) => x.me), ...blueRows.filter((x) => !x.me), ...orangeRows];
    if (!people.length) return null;
    const r = data(state)?.scene;
    if (rc) {
      const tierTxt = rc.tier === "G" ? "Community Tournament" : `${rc.tier}-Tier`;
      return {
        id: String(rc.eventId || fx.id),
        today: (r?.cupDay?.day === state.currentDate ? r.cupDay.n : 0) + 1,
        people,
        avatar,
        moments: [],
        ot: Boolean(fx.overtime),
        delta: 0,
        rank: `${rc.eventTitle || tierTxt} · ${rc.stage || "Match"}`.slice(0, 60),
        lo: 0,
        hi: 0,
      };
    }
    return {
      id: String(sm.id || fx.id),
      today: (r?.six?.lastPlayDate === state.currentDate ? r.six.playedToday || 0 : 0) + 1,
      people,
      avatar,
      moments: [],
      ot: Boolean(fx.overtime),
      delta: 0,
      rank: `RL6Mans · Rank ${sm.rank}`,
      lo: 0,
      hi: 0,
    };
  }

  let lastLive = null;
  let lastRoadFx = null;
  /** the games of the series that is being counted right now, as won or lost (a comeback is told in duo.js) */
  let liveGames = [];
  let liveYou = []; // the user's own { goals, assists } in each game of the series that just ended
  function finishLiveMatch(state, fx) {
    // CRITICAL FIX (#10): NEVER remove `fx` or clear `syntheticPlayers` synchronously inside `league:applyUserResult`!
    // Defer fixture cleanup to a microtask after tryApplyResultFile finishes reading the result object!
    lastRoadFx = { at: Date.now(), fx };
    if (fx.rlcSixMans) fx.rlcSixMans.done = true;
    if (fx.rlcRoadCup) fx.rlcRoadCup.done = true;

    const d = data(state);
    const r = d.scene;
    const won = (Number(fx.homeWins) || 0) > (Number(fx.awayWins) || 0);
    liveGames = gamesOf(fx.games);
    liveYou = (Array.isArray(fx.games) ? fx.games : []).map((g) => g && g.you);

    if (fx.rlcTrial && d.trial && d.trial.id === fx.rlcTrial.id && d.trial.fixtureId===fx.id) {
      if (r) duo.onSeries(state, r, (fx.lineups?.[fx.homeId] || []).map((id) => ({ id })), { kind: "trial", id: "trial:" + fx.id, fixtureId: fx.id, title: fx.rlcTrial.club, won, score: [Number(fx.homeWins) || 0, Number(fx.awayWins) || 0], games: [] });
      if (r) seriesGrowth(state, r, { kind: "trial", won, title: fx.rlcTrial.club, games: liveYou });
      const res = trialResult(state, d, { won, diff: (fx.homeGoals || 0) - (fx.awayGoals || 0) });
      lastLive = { at: Date.now(), r: res };
      ctx.ui.push("trial", res);
    } else if (fx.rlcRoadCup && r?.entries?.[fx.rlcRoadCup.eventId]?.fixtureId===fx.id) {
      const res = resolveCupRound(state, r, fx.rlcRoadCup.eventId, { won, myGoals: fx.homeWins, oppGoals: fx.awayWins });
      lastLive = { at: Date.now(), r: res };
      ctx.ui.push("roadMatchDone", { kind: "cup", eventId: fx.rlcRoadCup.eventId, fixtureId: fx.id, res });
    } else if (fx.rlcSixMans && r?.six?.lobby?.id===fx.rlcSixMans.id && r?.six?.lobby?.fixtureId===fx.id) {
      const rec = SixMans.resolveLobby(r.six, {
        won,
        myGames: Number(fx.homeWins) || (won ? 3 : 0),
        oppGames: Number(fx.awayWins) || (won ? 0 : 3),
        multiplier: r.pacing.sixMansMultiplier,
        date: state.currentDate,
      });
      afterSixMansResult(state, r, rec, fx.id);
      lastLive = { at: Date.now(), r: { ok: true, sixMans: rec } };
      ctx.ui.push("roadMatchDone", { kind: "sixmans", fixtureId: fx.id, sixMans: rec });
    }

    liveGames = [];
    liveYou = [];
    const later = typeof queueMicrotask === "function" ? queueMicrotask : (f) => Promise.resolve().then(f);
    later(() =>
      safe("purgeRoadFixtures", () => {
        const st = ctx.game.state();
        if (st === state && st.pendingMatch !== fx.id) {
          purgeRoadFixtures(st);
          if (!ctx.game.matchRunning()) safe("save", () => ctx.game.save());
        }
      })
    );
  }

  /** what the games of a tryout did to his rating, and a word when it is time to decide */
  function tryoutNews(state, r) {
    const t = r.life?.tryout;
    if (!t) return;
    if (t.done) Life.note(r, `Tryout with ${t.name} finished`);
  }

  function afterSixMansResult(state, r, rec, fixtureId = null) {
    if (!rec) return;
    seriesGrowth(state, r, { kind: "six", won: rec.won, title: "6Mans", games: liveYou });
    syncBadge(state, r);
    duo.onSeries(state, r, rec.players.filter((p) => p.side === "blue" && !p.isUser), { kind: "six", id: rec.id, fixtureId, title: "6Mans", stage: `Rank ${rec.rank}`, bestOf: rec.bestOf, won: rec.won, score: String(rec.score).split("-").map(Number), games: liveGames });
    Career.meet(r, rec.players.filter((p) => !p.isUser).map((p) => p.name));
    const partner = rec.players.find((x) => x.side === "blue" && x.name === r.life?.tryout?.name);
    if (Recruit.played(r, "sixmans", partner ? [partner.name] : [], { won: rec.won, note: rec.score, mine: rec.delta, his: partner?.win ? 26 : -22 })) tryoutNews(state, r);
    const layer = ["S", "X", "A"].includes(rec.rank) ? "d_tier" : ["B", "C"].includes(rec.rank) ? "sixmans_mid" : "sixmans_low";
    Standing.gainStanding(r.standing, { layer, points: rec.won ? 16 : 4, currentDate: state.currentDate });
    Life.played(r,"6Mans",rec.won,rec.players.filter(x=>x.side==="blue"&&!x.isUser).map(p=>({...p,id:p.playerId})),rec.id);
    for(const p of rec.players) if(!p.isUser && r.stack.includes(p.name)) {
      const ms=ensureMateStat(r,p.name,p,state.currentDate);
      ms.sixRank=SixMans.memberRank(r.six,p);
      ms.sessions.unshift({id:rec.id,date:state.currentDate,kind:"RL6Mans Rank "+rec.rank,
        wl:p.win?"1W-0L":"0W-1L",delta:p.win?26:-22,unit:"pts",note:rec.score+" (blue–orange)"});
      ms.sessions.splice(8);
    }
    if(rec.date.slice(0,7)!==r.six.monthKey) {
      const summary=SixMans.checkMonthlyReset(r.six,rec.date,[],r.name);
      if(summary?.top3) Standing.gainStanding(r.standing,{layer:"sixmans_mid",points:35,currentDate:rec.date});
      if(summary) Discord.post(r,"general","Monthly reset · "+summary.month+" · #"+summary.pos,"6Mans Bot");
    }
    if (rec.promoted) Discord.post(r, "general", `${r.name} just promoted to 6Mans Rank ${rec.promoted}!`, "6Mans Bot");
    news.six(state, r, rec, buildAllMembers(state, r));
    if (rec.upset) {
      r.standing.buzz = Math.min(100, (r.standing.buzz || 0) + 25);
      Standing.gainStanding(r.standing, { layer: "c_tier", points: 35, currentDate: state.currentDate });
      Discord.post(
        r,
        "news",
        `RL6Mans Rank ${rec.rank} Upset: ${r.name} & stack just took a ${rec.score} Bo${rec.bestOf || 5} off ${(rec.beatPros || []).join(" & ")}! Scouts are paying attention.`,
        "RL6Mans News"
      );
    }
    // 2-Teammate Stack Proposal (#9): evaluate FIRST so the bot NEVER sends two back-to-back DMs for one match!
    let proposedStack = false;
    const signed = new Set(rec.players.filter((p) => p.club).map((p) => p.name)), mates = (rec.mates || []).filter((n) => !signed.has(n));
    if (rec.won && !r.club && (!r.stack || r.stack.length === 0) && !r.groupProposal && mates.length >= 2) {
      const rand = L.seeded(`gprop:6m:${state.currentDate}:${r.six.wins}`);
      if (rand() < 0.45) {
        const [m1, m2] = mates;
        r.groupProposal = { mates: [m1, m2], source: `RL6Mans Rank ${rec.rank}`, date: state.currentDate };
        Discord.post(
          r,
          "@" + m1,
          `yo @${r.name} ggs!! me & ${m2} actually vibed crazy with u in that 6mans bo${rec.bestOf || 5} — wanna form a 3s stack together and make a group chat?`,
          m1,
          { pingUser: true }
        );
        proposedStack = true;
      }
    }
    for(const mate of rec.players||[]) if(mate.side==="blue" && !mate.isUser)
      Discord.onMatchDiscover(r,{teammateName:mate.name,teammateMmr:mate.mmr,playerId:mate.playerId,won:rec.won,source:"6mans"});
  }

  // ------------------------------------------------------------------ Trial Resolution (4-Step Ladder)

  function trialResult(state, d, played, singleStep = false) {
    const tr = d.trial;
    if(tr.expires && tr.expires<state.currentDate) return ERR("expired");
    if(tr.kind && !played && !singleStep) {
      let result;
      do { result=trialResult(state,d,null,true); } while(result.stage && d.trial);
      return result;
    }
    const rand = L.seeded(`road-trial:${tr.id}:${tr.step || 0}:${state.currentDate}`);
    const me = read(state);
    const level = tr.evalOvr || me.level;
    const testLevel=level+(tr.vacancy===d.scene?.life?.role?1:0)-(d.scene?.life?.rust||0)*0.4;
    const p = L.trialChance(testLevel, tr.bar+(tr.step===2?2:0), played);
    const objectives=["Win with the first team","Win a rotation scrim","Win against pressure","Win with the projected roster"];
    tr.results ||= [];

    if (tr.kind && (played || singleStep)) {
      const wonStep = played ? played.won : rand() < p;
      tr.results.push({goal:objectives[tr.step||0],met:wonStep,date:state.currentDate});
      if(d.scene) Life.played(d.scene,"Trial",wonStep);
      if(d.scene) Life.note(d.scene, tr.club+" · "+objectives[tr.step||0]+(wonStep?" ✓":" ×"));
      tr.wins = (tr.wins || 0) + (wonStep ? 1 : 0);
      tr.step = (tr.step || 0) + 1;
      tr.fixtureId = null;
      if (tr.step < 4) {
        tr.stage = ["Stand-in Cup", "Tryout Scrim 1/2", "Tryout Scrim 2/2", "Trial Roster"][tr.step];
        return { ok: true, stage: tr.stage, wonStep };
      }
    }

    const passed = tr.kind && (played || singleStep) ? tr.wins >= 2 : rand() < p;
    d.trial = null;
    if (!passed) {
      d.cool[tr.clubId] = L.addDays(state.currentDate, COOL_DAYS);
      remember(state, d, "trial-failed", { club: tr.club, played: !!played });
      inbox(
        state,
        t({ de: "{club}: diesmal nicht", en: "{club}: not this time" }, { club: tr.club }),
        t({ de: "{club} hat sich nach dem Probetraining gegen dich entschieden.", en: "{club} decided against you after the trial. Keep grinding: other clubs are still watching." }, { club: tr.club })
      );
      return { ok: true, passed: false, club: tr.club, chance: Math.round(p * 100) };
    }

    const o = L.offerFor(level, tr.bar, rand);
    if(tr.wins===2 && !tr.buyout) o.role="squad";
    d.offer = {
      id: tr.id,
      clubId: tr.clubId,
      club: tr.club,
      evalOvr: tr.evalOvr,
      buyout: Boolean(tr.buyout), roster:tr.roster,
      ...o,
      date: state.currentDate,
      expires: L.addDays(state.currentDate, OFFER_DAYS),
    };
    remember(state, d, "trial-passed", { club: tr.club, played: !!played });
    inbox(
      state,
      t({ de: "{club} wollen dich verpflichten", en: "{club} want to sign you" }, { club: tr.club }),
      t(
        {
          de: "{club} bieten dir einen Vertrag: {wage} pro Woche für {n} Saison(en). Gilt bis {date}.",
          en: "{club} offer you a contract: {wage}/week for {n} season(s){buy}. Open until {date}.",
        },
        { club: tr.club, wage: `$${o.wage}`, n: o.seasons, date: d.offer.expires, buy: d.offer.buyout ? " (Full Roster Buyout!)" : "" }
      ) + (tr.stream ? " " + t({ de: "Wir haben deinen Stream gesehen: die Fans sind schon da.", en: "We saw your stream: the fans are already there." }) : "")
    );
    ctx.ui.push("offer", { club: tr.club, role: o.role });
    return { ok: true, passed: true, club: tr.club, offer: d.offer, chance: Math.round(p * 100) };
  }

  // ------------------------------------------------------------------ Ranked Match Callback (Streaks, Hidden Gems, Creator Co-Sign)

  const news = require("./bridge")(ctx);

  /**
   * A series you played on a friend's road, in their career: what it brings you in your own, which is open here. Before,
   * whoever joined played for nothing (PaLeRider). The career it was played in stays the truth of it (its bracket, its
   * team, its contracts); here count your 6Mans points, your share of the prize money and what the scene has seen of
   * you, which is what clubs look at before they invite you. A won one raises your rating as one of your own does. Each
   * series once.
   * x: the recap (coop/road.js); returns { six: { delta, rank, promoted } } or { cash } or { why: "career" | "none" }
   */
  function creditGuest(x, host) {
    const state = ctx.game.state();
    if (!isPlayerCareer(state)) return { why: "career" };
    // the career of a friend we live in (together): the series counts in it already
    const tg = ctx.services.has("together") ? ctx.services.get("together") : null;
    if (tg && typeof tg.role === "function" && tg.role() === "member") return { why: "none" };
    // two worlds kept apart (Ranked's setting "Games with friends count here too"): nothing of it comes over
    const rk = rankedSvc();
    if (rk && typeof rk.friendGames === "function" && !rk.friendGames(state)) return { why: "none" };
    const r = ensureScene(state);
    if (!r || !x?.id || !x.live || !["six", "cup"].includes(x.kind) || !(x.lines || []).some((l) => l.you)) return { why: "none" };
    const id = `with:${x.road || host || ""}:${x.id}`;
    r.guest = Array.isArray(r.guest) ? r.guest : [];
    if (r.guest.includes(id)) return { why: "none" };
    r.guest.unshift(id);
    r.guest.splice(80);
    const you = x.lines.find((l) => l.you), played = Math.max(1, (Number(x.score?.[0]) || 0) + (Number(x.score?.[1]) || 0));
    seriesGrowth(state, r, { kind: x.kind, tier: x.tier, won: x.won, title: x.title || "6Mans", games: [{ goals: (Number(you.goals) || 0) / played, assists: (Number(you.assists) || 0) / played }] });
    const out = {}, gain = (layer, points) => Standing.gainStanding(r.standing, { layer, points, currentDate: state.currentDate });
    if (x.kind === "six") {
      const names = (team) => x.lines.filter((l) => l.team === team && !l.you).map((l) => l.name);
      const rec = SixMans.guestSeries(r.six, { id, won: x.won, myGames: x.score[0], oppGames: x.score[1], bestOf: x.bestOf || 5, multiplier: r.pacing.sixMansMultiplier, date: state.currentDate, mates: names(0), opps: names(1) });
      gain(["S", "X", "A"].includes(rec.rank) ? "d_tier" : ["B", "C"].includes(rec.rank) ? "sixmans_mid" : "sixmans_low", x.won ? 16 : 4);
      if (rec.promoted) Discord.post(r, "general", `${r.name} just promoted to 6Mans Rank ${rec.promoted}!`, "6Mans Bot");
      out.six = { delta: rec.delta, rank: r.six.rank, promoted: rec.promoted || null };
    } else {
      r.cupGames = (r.cupGames || 0) + 1;
      if (x.money > 0) {
        Life.credit(r, id, x.money, x.title);
        out.cash = x.money;
      }
      // the last series of the run: how far it went, as a cup of your own (resolveCupRound)
      if (x.place || x.champion) {
        const tier = World.TIERS.indexOf(x.tier), deep = x.champion || x.deep;
        const layer = x.tier === "A" ? (deep ? "main_event" : "rlcs_open") : { G: "grassroots", D: "d_tier", C: "c_tier", B: "b_tier", S: "global" }[x.tier] || "grassroots";
        gain(layer, x.champion ? 55 : deep ? 30 : 12);
        if (x.champion) r.cupWins = (r.cupWins || 0) + 1;
        if (x.champion && x.tier === "G") r.gWins = (r.gWins || 0) + 1;
        r.bestTierIdx = Math.max(r.bestTierIdx ?? -1, tier);
      }
    }
    log.info(`road to pro: a series with ${host || "a friend"} counts in this career too: ${JSON.stringify(out)}`);
    ctx.ui.push("duo", {});
    if (!ctx.game.matchRunning()) safe("save", () => ctx.game.save());
    return out;
  }

  function onRankedMatch(state, info = {}) {
    if (!isPlayerCareer(state)) return;
    const r = ensureScene(state);
    if (!r) return;
    tickStackMates(state,r,buildAllMembers(state,r));
    Life.played(r,"Ranked",info.won,(info.mates||[]).map(p=>({...p,id:p.playerId})));
    Career.meet(r, (info.mates || []).map((p) => p.name));
    duo.onRanked(state, r, info.mates, info.won);
    Standing.recordRankedGame(r.pacing, state.currentDate);
    if (Recruit.played(r, "ranked", (info.mates || []).map((p) => p.name), { won: info.won, mine: info.delta })) {
      // only what your games together did to his rating, not his own evenings
      const x = r.life.tryout, own = Number(info.mates.find((p) => p.name === x.name)?.delta) || 0;
      x.hisRaw = (x.hisRaw || 0) + own;
      x.hisMmr = Math.round(x.hisRaw);
      tryoutNews(state, r);
    }
    r.rankedGamesPlayed = (Number(r.rankedGamesPlayed) || 0) + 1;
    syncRankedSnapshot(state, r);

    if (info.won) {
      r.rankedStreak = Math.max(1, (r.rankedStreak || 0) + 1);
      if (info.carry) r.carryFlag = true;
      Standing.gainStanding(r.standing, { layer: "ranked", points: 5, currentDate: state.currentDate });
    } else {
      r.rankedStreak = 0;
    }

    news.ranked(state, r, info, buildAllMembers(state, r));

    // Hidden-gem teammate discovery + 2-teammate Stack Proposal from real Ranked 3v3 matches (never duplicate both in one match!)
    if (Array.isArray(info.mates) && info.mates.length) {
      let proposedStack = false;
      if (info.won && info.mates.length >= 2 && !r.club && (!r.stack || r.stack.length === 0) && !r.groupProposal) {
        const free = new Set(buildAllMembers(state, r).filter((m) => !m.club).map((m) => m.name));
        const names = info.mates.map((x) => x && x.name).filter((n) => free.has(n)).slice(0, 2);
        if (names.length === 2 && L.seeded(`gprop:rk:${state.currentDate}:${r.rankedGamesPlayed}`)() < 0.35) {
          r.groupProposal = { mates: names, source: "3v3 Ranked", date: state.currentDate };
          Discord.post(
            r,
            "@" + names[0],
            `yo @${r.name} clean 3s game!! me & ${names[1]} played super well with u — u down for the 3 of us to form a stack & start a group chat?`,
            names[0],
            { pingUser: true }
          );
          proposedStack = true;
        }
      }
      for(const m of info.mates) if(m?.name) Discord.onMatchDiscover(r, { teammateName:m.name, teammateMmr:m.mmr, won:info.won, source:"ranked", playerId:m.playerId });
    }

    // Content Creator Co-Sign chain (driven by core/data/creators.json via ctx.career.creators!)
    if (r.creatorRecording && r.creatorOffer) {
      r.creatorGamesLeft = Math.max(0, (r.creatorGamesLeft || 3) - 1);
      if (r.creatorGamesLeft === 0) {
        r.creatorRecording = false;
        r.creatorVideoDone = true;
        r.standing.buzz = Math.min(100, (r.standing.buzz || 0) + 35);
        Standing.gainStanding(r.standing, { layer: "d_tier", points: 45, currentDate: state.currentDate });
        Discord.post(r, "general", `yo ${r.creatorOffer.name} just dropped a video on @${r.name} ("i found an unknown demon in ranked") — scouts are all over this kid rn`, r.creatorOffer.name);
        Discord.post(r, "@" + r.creatorOffer.name, `vid is live bro!! u went nuclear in those 3 games, tagged u in #general`, r.creatorOffer.name);
      }
    } else if (!r.creatorOffer && !r.creatorVideoDone && info.won && (info.carry || r.rankedStreak >= 3)) {
      const creators = (ctx.career && Array.isArray(ctx.career.creators) ? ctx.career.creators : []).filter(
        (c) => c && c.focus === "rl" && String(c.region || "").toUpperCase() === r.region
      );
      if (creators.length && L.seeded(`creator:${state.currentDate}:${r.rankedStreak}`)() < 0.14) {
        const cr = creators[Math.floor(L.seeded(`crpick:${state.currentDate}`)() * creators.length)];
        r.creatorOffer = { id: cr.id, name: cr.name, handle: cr.handle, followers: cr.followers };
        r.creatorGamesLeft = 3;
        Discord.post(
          r,
          "@" + cr.name,
          `bro 1100 points is insane ggs. wanna queue up some more games for a video? just three would be fine to not bother you much`,
          cr.name
        );
      }
    }
  }

  // ------------------------------------------------------------------ Daily Hook

  ctx.events.on("game:day-advanced", () => {
    const state = ctx.game.state();
    safe("road daily", () => daily(state));
  });

  // ------------------------------------------------------------------ View Snapshot for UI

  const me2 = (state) => { const u = user(state); return u ? ratingOf(u) : 0; };
  function view(state) {
    if (!isPlayerCareer(state)) return { on: false };
    const d = data(state);
    const road = onRoad(state);
    const r = ensureScene(state);
    const me = road ? read(state) : null;
    const st = liveStatus(state);

    let sceneView = null;
    if (r) {
      r.servers ||= r.joinedServers || [];
      const events = World.generateCalendar(r, state.currentDate).filter(e=>!Career.closed(r,e)).map((e) => ({
        ...e,
        status: World.eventStatus(r, e),
        state: World.entryState(r, e),
        auto: World.autoEvent(r, e),
        eligibility: World.checkEligibility(r, e) || (!r.entries[e.id] && !Career.lineup(state,r,e) ? "Check roster permits in My Stack" : ""),
        access: Standing.tierAccess(r, e.tier),
        entry: r.entries[e.id] || null,
      }));
      const members = buildAllMembers(state, r);
      const peers = getPeers(state);
      const clubList = clubs(state).map((c) => ({ id: c.team.id, name: c.team.name, bar: Math.round(c.bar) }));
      const scoutEvals = Standing.buildScoutEvaluations(r, clubList, peers);
      const prestige = Standing.evaluateTeamPrestige({
        stackSize: r.club ? 3 : r.stack.length + 1,
        gWins: r.gWins,
        rebranded: r.rebranded,
        dTierPlayed: r.wikiUnlocked,
        regionalRank: r.rankedRegionRank || 400,
        hasOrg: Boolean(r.club),
      });
      const standingInfo = Standing.SCENE_LEVELS[(r.standing.level || 1) - 1] || Standing.SCENE_LEVELS[0];
      const peakInfo = Standing.SCENE_LEVELS[(r.standing.peakLegacy || 1) - 1] || Standing.SCENE_LEVELS[0];
      const homeWorld = r.world?.[r.region];

      // Build lightweight tier-filtered member ID lists per server (avoids duplicating 1,650 objects over IPC!)
      const homeReg = String(r.region || "EU").toLowerCase();
      const serverMemberIds = {
        rlcs: Discord.membersForServer("rlcs", members, events, r.stack, homeReg).map((m) => m.id),
      };
      for (const sName of r.servers) {
        serverMemberIds[sName] = Discord.membersForServer(sName, members, events, r.stack, homeReg).map((m) => m.id);
      }

      // Compute persistent bracket pings for any due registered match
      const bracketPings = {};
      for (const en of Object.values(r.entries || {})) {
        if (!en || en.status === "done" || !en.event || en.event.start > state.currentDate) continue;
        const srvKey = en.event.official && en.event.tier === "A" ? "rlcs" : en.event.name;
        bracketPings[srvKey] = {
          count: (bracketPings[srvKey]?.count || 0) + 1,
          eventId: en.event.id,
          title: en.event.title,
          stage: en.label || en.event.stages[en.stageIdx] || "Round",
        };
      }

      const sixLeaderboards = {};
      for (const sr of SixMans.SIX_RANKS) {
        sixLeaderboards[sr.id] = SixMans.buildLeaderboard(r.six, members, r.name, sr.id);
      }

      const dlgCtx = {
        name: r.name,
        region: r.region,
        teamName: r.teamName || null,
        rankShort: Discord.rankShort(r.mmr2 || r.mmr, 2),
        rank2Short: Discord.rankShort(r.mmr2 || r.mmr, 2),
        rank3Short: Discord.rankShort(r.mmr3 || r.mmr, 3),
        mmr2: Math.round(r.mmr2 || r.mmr || 1450),
        mmr3: Math.round(r.mmr3 || r.mmr || 1435),
        sixRank: r.six?.rank || "C",
        nextGoalMmr: Math.round(((r.mmr2 || r.mmr || 1450) + 120) / 10) * 10,
      };
      const rk = rankedSvc();
      let rankedPartyNames = [];
      let rankedRanks = null;
      try {
        const rv = rk && typeof rk.view === "function" ? rk.view(state) : null;
        if (rv?.party?.mates) rankedPartyNames = rv.party.mates.map((x) => x.name).filter(Boolean);
        const lbPos = rk && typeof rk.leaderboardPositions === "function" ? rk.leaderboardPositions(state) : null;
        if (lbPos?.user) rankedRanks = lbPos.user;
      } catch {
        rankedPartyNames = [];
      }

      const activeSixFx = roadFixtures(state).find((f) => f.rlcSixMans && !f.played) || null;
      // the page reads the world, the rules' own records and the season through the board: they stay here
      const { world, life, circuit, series, permits, trios, ...page } = r;
      const { table, results, ranks, ...six } = r.six || {};
      sceneView = {
        ...page,
        six: r.six ? six : null,
        board: Board.build(r, state, d, events, st, members),
        duo: safe("duo view", () => duo.view(state, r), null),
        rankedRanks,
        teamRanks: teamRanks(r, members),
        pro: { done: r.proGraduated || null, active: Pro.active(r), goals: r.club && !r.proGraduated ? Pro.goals(r, teamRanks(r, members), me2(state)) : null },
        lifeVersion:r.life.version,
        friendMeta: r.friendMeta || {},
        mateStats: r.mateStats || {},
        cup2v2Partner: r.cup2v2Partner || null,
        rlcsTags: r.rlcsTags || [],
        groupProposal: r.groupProposal || null,
        rankedPartyNames,
        dialogueCatalog: {
          generalTones: Dialogue.getGeneralToneList(dlgCtx),
          dmPools: Dialogue.getDmActionPools(dlgCtx),
          freeTalkTones: Dialogue.getAllFreeTalkCatalog(),
          replyTones: Dialogue.getReplyTones(),
          congratsReplyTones: Dialogue.getCongratsReplyTones(),
          recruit: Recruit.drafts(r),
          groupPresets: {
            q2s: Dialogue.GROUP_CHAT_PRESETS.q2s.map((fn) => fn("{mate}")),
            q3s: Dialogue.GROUP_CHAT_PRESETS.q3s.map((fn) => fn()),
            sixmans: Dialogue.GROUP_CHAT_PRESETS.sixmans.map((fn) => fn(r.six?.rank || "C")),
            banter: Dialogue.GROUP_CHAT_PRESETS.banter.map((fn) => fn()),
            banterRich: Dialogue.GROUP_CHAT_PRESETS.banterRich || [],
          },
        },
        liveSixMans: activeSixFx
          ? {
              fixtureId: activeSixFx.id,
              rank: activeSixFx.rlcSixMans.rank,
              homeWins: Number(activeSixFx.homeWins) || 0,
              awayWins: Number(activeSixFx.awayWins) || 0,
              gameNo: (activeSixFx.games?.length || 0) + 1,
              bestOf: Number(activeSixFx.bestOf) || 5,
              blue: activeSixFx.rlcSixMans.blue || r.six?.lobby?.blue || [],
              orange: activeSixFx.rlcSixMans.orange || r.six?.lobby?.orange || [],
            }
          : null,
        unreadCh: r.unreadCh || {},
        softUnreadCh: r.softUnreadCh || {},
        rankInfo: Discord.rankInfo(r.mmr2 || r.mmr, 2),
        rank1Info: Discord.rankInfo(r.mmr1, 1),
        rank2Info: Discord.rankInfo(r.mmr2 || r.mmr, 2),
        rank3Info: Discord.rankInfo(r.mmr3 || r.mmr, 3),
        peakRankInfo: Discord.rankInfo(r.peakMmr || r.mmr, 2),
        standingInfo,
        peakInfo,
        prestige,
        events,
        activeEntries: Object.values(r.entries || {}).filter((en) => en && en.status !== "done"),
        matchDay: matchDayOf(state),
        members: members.map(Ranks.slim),
        serverMemberIds,
        bracketPings,
        memberCount: members.length,
        scoutEvals,
        waiting:members.filter(m=>m.region===r.region.toLowerCase() && SixMans.memberRank(r.six,m)===r.six.rank && m.available!==false && !r.life?.busy?.includes(m.playerId)).length,
        sixLeaderboard: sixLeaderboards[r.six.rank] || [],
        sixLeaderboards,
        sixRanks: SixMans.SIX_RANKS,
        sixDaily: SixMans.dailyLimit(r.six, state.currentDate, r.pacing?.mode === "fast"),
        sixMonth: SixMans.daysLeftInMonth(state.currentDate),
        canPlayLive: st.ok,
        liveWhy: st.why || null,
        lftTemplates: Discord.LFT_TEMPLATES.map((x) => ({ id: x.id, label: x.label, text: x.build(r) })),
        generalPresets: Discord.GENERAL_PRESETS.map((x) => ({ id: x.id, tone: x.tone, label: x.label, text: x.build(r) })),
        stackSuggestions: World.suggestStackNames(`${r.since}:${r.stack.length}`, Boolean(r.pendingRebrand)),
        subRegions: World.SUB_REGIONS[r.region] || [r.region],
        worldSummary: homeWorld ? { fullSimulated: homeWorld.fullSimulated, realClubs: homeWorld.clubs.length, extendedTeams: (r.world?.extendedTeams || []).length, breakouts: homeWorld.breakouts, quota: homeWorld.quota } : null,
        rankedCap: Standing.canPlayRanked(r.pacing, state.currentDate),
        roadFixtureIds: roadFixtures(state).map((f) => f.id),
      };
    }

    return {
      on: true,
      road,
      since: d.since,
      signed: d.signed,
      level: me ? me.level : null,
      rank: me ? me.rank : null,
      ladder: me ? me.ladder : 0,
      best: me && me.best ? { mode: me.best.mode, tier: me.best.tier, div: me.best.div } : null,
      placed: !!(me && me.best),
      watching: road
        ? clubs(state)
            .filter((c) => !(d.cool[c.team.id] && L.daysBetween(state.currentDate, d.cool[c.team.id]) > 0))
            .map((c) => ({ id: c.team.id, name: c.team.name, bar: Math.round(c.bar), close: me.level >= c.bar - 7 }))
            .sort((a, b) => a.bar - b.bar)
            .slice(0, 12)
        : [],
      invite: d.invite,
      trial: d.trial ? { ...d.trial, canPlay: st.ok, why: st.why || null } : null,
      offer: d.offer,
      history: d.history.slice(0, 12),
      date: state.currentDate,
      scene: sceneView,
    };
  }

  // ------------------------------------------------------------------ Actions

  const ERR = (why, message) => ({ ok: false, why, ...(message ? { message } : {}) });

  ctx.actions.register("view", () => view(ctx.game.state()), { duringMatch: true });
  action("cancelLive", () => cancelLiveRoad(ctx.game.state()), { duringMatch: true });
  action("accept", () => {
    const state = ctx.game.state();
    if (!onRoad(state)) return ERR("road");
    const d = data(state);
    if (!d.invite || d.invite.expires<state.currentDate) return ERR("invite");
    d.trial = { ...d.invite, expires:L.addDays(state.currentDate,10) };
    d.invite = null;
    remember(state, d, "invite-accepted", { club: d.trial.club });
    safe("save", () => ctx.game.save());
    return { ok: true };
  });
  action("decline", () => {
    const state = ctx.game.state();
    if (!onRoad(state)) return ERR("road");
    const d = data(state);
    const x = d.invite || d.trial;
    if (!x) return ERR("invite");
    d.cool[x.clubId] = L.addDays(state.currentDate, COOL_DAYS);
    remember(state, d, "invite-declined", { club: x.club });
    d.invite = null;
    d.trial = null;
    safe("save", () => ctx.game.save());
    return { ok: true };
  });
  action("play", (q) => {
    const state = ctx.game.state();
    if (!onRoad(state)) return ERR("road");
    if (ctx.game.matchRunning()) return ERR("match");
    freshen(state);
    const d = data(state);
    if (!d.trial) return ERR("trial");
    if(d.trial.fixtureId!=null || d.trial.expires<state.currentDate) return ERR("unavailable");
    if (q && q.how === "rl") return playLiveTrial(state, d);
    const res = trialResult(state, d, null, Boolean(q && q.step));
    safe("save", () => ctx.game.save());
    return res;
  });
  action("sign", () => {
    const state = ctx.game.state();
    if (!onRoad(state)) return ERR("road");
    if (ctx.game.matchRunning()) return ERR("match");
    const d = data(state);
    if (!d.offer || d.offer.expires<state.currentDate) return ERR("offer");
    const res = sign(state, d.offer, "trial");
    if (res.ok) safe("save", () => ctx.game.save());
    return res;
  });
  action("goFree", () => (ctx.game.matchRunning() ? ERR("match") : goFree(ctx.game.state())));
  action("personal",()=>{
    const state=ctx.game.state(),d=data(state);
    if(!onRoad(state)||!d.offer?.buyout || d.offer.expires<state.currentDate) return ERR("offer");
    d.offer.buyout=false;
    delete d.offer.roster;
    d.offer.role="squad";
    Life.note(d.scene,d.offer.club+" · revised to a personal reserve offer");
    ctx.game.save();
    return {ok:true};
  });
  action("refuse", () => {
    const state = ctx.game.state();
    if (!onRoad(state)) return ERR("road");
    const d = data(state);
    if (!d.offer) return ERR("offer");
    d.cool[d.offer.clubId] = L.addDays(state.currentDate, COOL_DAYS);
    remember(state, d, "offer-refused", { club: d.offer.club });
    d.offer = null;
    safe("save", () => ctx.game.save());
    return { ok: true };
  });
  ctx.actions.register("lastLive", () => (lastLive && Date.now() - lastLive.at < 60000 ? lastLive.r : null));

  const sixLobby = (state, r, members, partner = null) =>
    SixMans.queueLobby(
      r.six,
      // a friend who is not here is in nobody's lobby
      members.filter((m) => m.region === r.region.toLowerCase() && !r.life?.busy?.includes(m.playerId) && !r.humans?.includes(m.name)),
      { day: state.currentDate, id: state.userPlayerId, playerId: state.userPlayerId, name: r.name, mmr: r.mmr, peakMmr: r.peakMmr, club: r.club || r.teamName, partner,
        // friends who are here queue with you, whatever their rank: the lobby is the user's
        along: duo.mates(state, r).filter((p) => duo.here(p.id)).slice(0, partner ? 1 : 2).map((p) => {
          const st = r.mateStats?.[p.name] || {};
          return { id: "p:" + p.id, playerId: p.id, name: p.name, mmr: Math.round(st.mmr3 || r.mmr3 || r.mmr), peakMmr: Math.round(st.peakMmr || st.mmr3 || r.mmr) };
        }) },
      `${state.currentDate}:${r.six.wins + r.six.losses}:${r.six.playedToday}`
    );

  function syncFriendToRanked(state, r, name, members) {
    const rk = rankedSvc();
    if (!rk || typeof rk.syncDiscordFriend !== "function" || !name) return null;
    const m =
      (members || []).find((x) => x && x.name.toLowerCase() === String(name).toLowerCase()) ||
      (r.contacts || []).find((x) => x && x.name.toLowerCase() === String(name).toLowerCase()) ||
      { name, mmr2: r.mmr2 || r.mmr || 1450, mmr3: r.mmr3 || r.mmr || 1435, mmr1: r.mmr1 || 1150, region: r.region };
    return safe("syncDiscordFriend", () => rk.syncDiscordFriend(state, m), null);
  }

  function joinFriendsInRanked(state, r, names, mode, members) {
    const rk = rankedSvc();
    if (!rk || typeof rk.joinDiscordParty !== "function") return { ok: false, why: "ranked" };
    // a real friend is asked in their own hub; the others join at once
    const all = (Array.isArray(names) ? names : [names]).filter(Boolean);
    const friends = duo.people(state).filter((p) => all.some((n) => String(n).toLowerCase() === p.name.toLowerCase()));
    if (friends.length) {
      // nobody of them is there: the party stays as it is
      if (!friends.some((p) => duo.live(p.id)?.online)) return { ok: false, why: "offline" };
      const bots = all.filter((n) => !friends.some((p) => p.name.toLowerCase() === String(n).toLowerCase()));
      const party = bots.length ? joinFriendsInRanked(state, r, bots, 3, members) : null;
      if (party && !party.ok) return party;
      const asked = friends.filter((p) => duo.svc()?.invite(p.id, bots.length || friends.length > 1 ? 3 : mode)?.ok);
      if (!asked.length) return { ok: false, why: "offline" };
      return { ok: true, joined: [...asked.map((p) => p.name), ...(party?.joined || [])], mode: bots.length || friends.length > 1 ? 3 : mode, asked: true };
    }
    const known = (nm) => [...(members || []), ...(r.contacts || []), ...[...r.friends, ...r.stack].map((name) => ({ name }))].some((x) => x?.name?.toLowerCase() === String(nm).toLowerCase());
    const list = (Array.isArray(names) ? names : [names]).filter((nm) => nm && known(nm)).map((nm) => {
      return (
        (members || []).find((x) => x && x.name.toLowerCase() === String(nm).toLowerCase()) ||
        (r.contacts || []).find((x) => x && x.name.toLowerCase() === String(nm).toLowerCase()) ||
        { name: nm, mmr2: r.mmr2 || r.mmr || 1450, mmr3: r.mmr3 || r.mmr || 1435, mmr1: r.mmr1 || 1150, region: r.region }
      );
    });
    return safe("joinDiscordParty", () => rk.joinDiscordParty(state, list, mode), { ok: false, why: "error" });
  }

  // Road to Pro 2.0 Scene, Discord, Tournament & 6Mans Actions
  action("discord", (q) => {
    const state = ctx.game.state();
    const r = ensureScene(state);
    if (!r) return ERR("road");
    const events = World.generateCalendar(r, state.currentDate);
    const members = buildAllMembers(state, r);
    const changesTeam=["resolveGroupProposal","removeStack","resolvePoach"].includes(q?.type) ||
      (q?.type==="removeFriend" && r.stack.includes(q.name)) || (q?.type==="resolveOutgrow" && q.choice==="peaceful");
    if(r.club && changesTeam) return ERR("club","A club contract is active.");
    if(changesTeam && Object.values(r.entries).some(en=>en.resume || en.fixtureId!=null || en.rounds.length)) return ERR("locked","Finish the current cup before changing the roster.");
    // what is written to a friend goes to the friend, not to the scene's own answers
    const toFriend = q && ["dm", "freeTalk"].includes(q.type) && duo.isHuman(state, q.to);
    if (toFriend && !["q2s", "q3s"].includes(q.action)) return duo.say(state, r, q.text);
    if (toFriend || (q?.type === "askPlans" && duo.isHuman(state, q.name))) q = { type: "partyRanked", names: [q.to || q.name], mode: q.action === "q3s" ? 3 : 2 };
    if (q && q.type === "groupPost" && duo.mates(state, r).length) {
      const both = ["q2s", "q3s"].includes(q.kind);
      if (!both && r.stack.every((n) => duo.isHuman(state, n))) return duo.say(state, r, q.text);
      duo.tellChat(state, r, q.text);
    }
    if (q?.type === "replyMsg" && q.channel === "group:stack" && duo.mates(state, r).length) duo.tellChat(state, r, q.text);
    if (q && q.type === "partyRanked") {
      const partyRes = joinFriendsInRanked(state, r, q.names || [q.name], Number(q.mode) === 3 ? 3 : 2, members);
      if (partyRes?.why === "offline") return ERR("offline", "Your friend is not online right now.");
      if (partyRes && partyRes.ok && partyRes.asked) {
        safe("save", () => ctx.game.save());
        return { ok: true, joined: partyRes.joined, mode: partyRes.mode, message: `${partyRes.joined.join(" & ")}: invited to your ${partyRes.mode}v${partyRes.mode} Ranked Party.` };
      }
      if (partyRes && partyRes.ok) {
        const who = (partyRes.joined || []).join(" & ");
        const ch = (q.names && q.names.length > 1) || q.channel === "group:stack" ? "group:stack" : "@" + (partyRes.joined[0] || q.name);
        if (q.postNote !== false && ch) {
          Discord.post(r, ch, `joined ur ${partyRes.mode}v${partyRes.mode} ranked party! open Ranked to queue`, partyRes.joined[0] || q.name);
        }
        safe("save", () => ctx.game.save());
        return { ok: true, joined: partyRes.joined, mode: partyRes.mode, message: `${who} joined your ${partyRes.mode}v${partyRes.mode} Ranked Party!` };
      }
      return ERR(partyRes?.why || "party", "Could not form Ranked party right now (finish any active queue first).");
    }
    if (Pro.active(r) && (q?.type === "postLft" || q?.channel === "lft")) return ERR("club", "A club contract is active.");
    const previousName=r.teamName,previousCrest=r.crest;
    if(q?.type==="acceptOrgOffer" && (r.club||r.orgSigned || (r.runCore && Life.unit(r.stack.map(name=>Career.findPlayer(state,r,name)||{name}))!==r.runCore))) return ERR("roster","Roster has changed since this offer.");
    if (["removeStack", "removeFriend"].includes(q?.type)) duo.takenOut(state, r, q.name);
    const res = Discord.handleAction(r, q || {}, members, events);
    if(res.ok && q.type==="acceptOrgOffer") {
      Object.assign(r.orgSigned,{previousName,previousCrest,until:L.addDays(r.day,126),
        core:Life.unit(r.stack.map(name=>Career.findPlayer(state,r,name)||{name}))});
      Life.init(r).ledger.unshift({id:"grant:"+r.orgSigned.id+":"+r.day,date:r.day,amount:r.orgSigned.grant,reason:r.orgSigned.name+" · signing grant"});
      r.life.sponsor=null;
      Life.note(r,"Signed with "+r.orgSigned.name+" · grant $"+r.orgSigned.grant);
    }
    if (res.ok) {
      if(r.club) r.stack=[];
      if (res.friendAdded) syncFriendToRanked(state, r, res.friendAdded, members);
      // a tryout is played with a real player of the save: his games change his own rating
      if (res.outcome === "tryout") {
        const made = syncFriendToRanked(state, r, r.life.tryout.name, members);
        if (made?.pid != null) {
          r.life.tryout.playerId = made.pid;
          SixMans.linkPlayer(r.six, r.life.tryout.name, made.pid);
        }
      }
      if (res.outcome) r.life.version++;
      if (Array.isArray(res.friendsAdded)) for (const fnm of res.friendsAdded) syncFriendToRanked(state, r, fnm, members);
      if (res.removed) {
        const rk = rankedSvc();
        if (rk && typeof rk.removeDiscordFriend === "function") safe("removeDiscordFriend", () => rk.removeDiscordFriend(state, res.removed));
      }
      if (res.partyRequest) {
        const pr = joinFriendsInRanked(state, r, res.partyRequest.names, res.partyRequest.mode, members);
        if (pr && pr.ok) res.partyJoined = pr.joined;
      }
      syncStackToFaTeam(state, r, members);
      loseCore(state, r);
      syncBadge(state, r);
      safe("save", () => ctx.game.save());
    }
    return res;
  });

  /** the milestone was shown */
  action("proSeen", () => {
    const r = ensureScene(ctx.game.state());
    if (!r?.proGraduated) return ERR("stale");
    r.proGraduated.seen = true;
    safe("save", () => ctx.game.save());
    return { ok: true };
  });

  // ---- a friend on the same road (duo.js)
  action("duo", (q) => {
    const state = ctx.game.state(), r = ensureScene(state);
    if (!r) return ERR("road");
    const save = () => safe("save", () => ctx.game.matchRunning() || ctx.game.save());
    if (q.type === "say") {
      const res = duo.say(state, r, q.text);
      if (res.ok) save();
      return res;
    }
    if (q.type === "read") {
      if (r.duo) r.duo.unread = 0;
      return { ok: true };
    }
    if (q.type === "invite") {
      const res = safe("career invite", () => duo.svc()?.careerInvite(Number(q.pid)), null);
      if (res?.ok || res?.error === "inParty") return { ok: true };
      return ERR("invite", { offline: "Your friend is not online right now.", partyFull: "The party is full.", theirParty: "You are in your friend's party right now. Leave it first." }[res?.error] || "The invite did not go out.");
    }
    if (q.type === "bring") {
      if (ctx.game.matchRunning()) return ERR("match");
      const res = duo.bring(state, r, q.pid, q.out);
      if (res.ok) save();
      return res;
    }
    if (q.type === "answer") {
      const x = duo.takeAsk(q.key);
      if (!x) return ERR("stale", "That suggestion is over.");
      if (!q.yes) return duo.answer(x, false), { ok: true };
      const done = doAsked(state, r, x);
      duo.answer(x, Boolean(done?.ok));
      return done;
    }
    return ERR("invalid");
  }, { duringMatch: true });
  /** what a friend suggested, done the way the user's own button does it. { ok, open? }: the page to go to */
  function doAsked(state, r, x) {
    if (ctx.game.matchRunning()) return ERR("match");
    freshen(state);
    if (x.what === "enter") {
      const e = World.generateCalendar(r, state.currentDate).find((y) => y.id === x.id);
      const res = registerForEvent(r, e);
      if (res.ok) (syncBadge(state, r), safe("save", () => ctx.game.save()));
      return res.ok ? { ok: true, open: "cups", event: x.id } : res;
    }
    if (x.what === "cup") {
      const en = r.entries[x.id];
      if (!en) return ERR("stale", "That suggestion is over.");
      const res = playLiveCup(state, r, x.id);
      return res.ok ? { ...res, open: "cups", event: x.id } : res;
    }
    if (x.what === "six") {
      if (r.six.lobby?.fixtureId != null) return ERR("match");
      if (!r.six.lobby) {
        const lim = SixMans.dailyLimit(r.six, state.currentDate, r.pacing?.mode === "fast");
        if (!lim.ok) return ERR("limit", `Daily 6Mans limit reached (${lim.cap} series/day). Advance to the next day to queue again.`);
        sixLobby(state, r, buildAllMembers(state, r));
        safe("save", () => ctx.game.save());
      }
      return { ok: true, open: "sixmans" };
    }
    if (x.what === "ranked") {
      const res = joinFriendsInRanked(state, r, [x.name], x.mode === 3 ? 3 : 2, []);
      return res.ok ? { ok: true, open: "ranked" } : ERR("party", "Could not form Ranked party right now (finish any active queue first).");
    }
    return { ok: true, open: "day" };
  }

  // a tryout (recruit.js): choose the way, play or simulate the next game, decide
  action("tryout", (q) => {
    const state = ctx.game.state(), r = ensureScene(state), t = r?.life?.tryout;
    if (!r) return ERR("road");
    if (!t) return ERR("stale", "This tryout is over.");
    if (ctx.game.matchRunning()) return ERR("match");
    const members = buildAllMembers(state, r), done = (res) => (r.life.version++, safe("save", () => ctx.game.save()), res);
    if (q.type === "choose") {
      if (q.what === "sixmans") {
        const m = members.find((x) => x.name === t.name);
        if (!m || SixMans.memberRank(r.six, m) !== r.six.rank) return ERR("rank", "You two play in different 6Mans ranks.");
      }
      const res = Recruit.choose(r, q.how, q.what);
      if (!res.ok) return res;
      if (t.playerId != null) t.startMmr = rankedSvc()?.ratingOf?.(state, t.playerId, 2) ?? null;
      return done(res);
    }
    if (q.type === "play") {
      freshen(state);
      if (t.done || !["party", "sim"].includes(t.how)) return ERR("stale", "This tryout is over.");
      if (t.what === "ranked") {
        const joined = joinFriendsInRanked(state, r, [t.name], 2, members);
        if (!joined?.ok) return ERR("party", "Could not form Ranked party right now (finish any active queue first).");
        if (t.how === "party") return done({ ok: true, open: "ranked" });
        const res = rankedSvc()?.simParty?.(state, 2);
        if (res?.error === "start") return { ...ERR("start", "Choose your starting rank in Ranked first."), open: "ranked" };
        if (res?.error === "simCap") return ERR("limit", "No more simulated Ranked games today.");
        if (!res || res.ok === false) return ERR("busy", "Ranked is busy. Finish the open search or match there first.");
        return done({ ok: true, won: Boolean(res.won ?? res.entry?.won) });
      }
      if (r.six.lobby?.fixtureId != null) return ERR("match");
      if (r.six.lobby && r.six.lobby.partner !== t.name) return ERR("lobby", "Finish or leave your current 6Mans lobby first.");
      if (!r.six.lobby) {
        const lim = SixMans.dailyLimit(r.six, state.currentDate, r.pacing?.mode === "fast");
        if (!lim.ok) return ERR("limit", `Daily 6Mans limit reached (${lim.cap} series/day). Advance to the next day to queue again.`);
        if (sixLobby(state, r, members, t.name).partner !== t.name) {
          r.six.lobby = null;
          return ERR("rank", "You two cannot queue 6Mans together right now.");
        }
      }
      if (t.how === "party") return done({ ok: true, open: "sixmans" });
      r.six.lobby.form = Life.performance(r, r.six.lobby.blue.filter((p) => !p.isUser).map((p) => ({ ...p, id: p.playerId })), null);
      const rec = SixMans.simulateLobby(r.six, r.pacing.sixMansMultiplier, state.currentDate, `${state.currentDate}:${r.six.wins}`);
      afterSixMansResult(state, r, rec);
      return done({ ok: true, won: rec.won });
    }
    if (q.type === "decide") {
      if (q.choice === "accept" && Object.values(r.entries).some((en) => en.resume || en.fixtureId != null || en.rounds.length)) return ERR("locked", "Finish the current cup before changing the roster.");
      const res = Recruit.decide(r, q.choice);
      if (!res.ok) return res;
      for (const x of res.posts) Discord.post(r, "@" + res.person.name, x.text, x.me ? r.name : res.person.name);
      const who = members.find((m) => m.name === res.person.name) || res.person;
      if (res.outcome === "join") {
        Discord.joinStack(r, { ...who, mmr: who.mmr || res.person.mmr });
        r.life.listing = null;
        syncFriendToRanked(state, r, who.name, members);
        Life.note(r, who.name + " joined your stack");
      } else if (res.outcome === "reserve") {
        if (!r.contacts.some((c) => c.name === who.name)) r.contacts.push({ id: who.id, playerId: who.playerId ?? null, name: who.name, mmr: who.mmr, mmr2: who.mmr2, mmr3: who.mmr3, mmr1: who.mmr1, type: who.type || "quiet", pro: false });
        r.life.reserve = { name: who.name, playerId: res.person.playerId, mmr: who.mmr2 || res.person.mmr, mmr1: who.mmr1, mmr2: who.mmr2, mmr3: who.mmr3, role: res.person.role, slot: res.person.slot };
        Life.note(r, "Reserve: " + who.name);
      } else Life.note(r, "Passed on " + who.name + " after the tryout");
      syncStackToFaTeam(state, r, members);
      loseCore(state, r);
      syncBadge(state, r);
      return done({ ok: true, outcome: res.outcome, until: res.until || null });
    }
    return ERR("invalid");
  });

  action("plan",q=>{
    const state=ctx.game.state(),r=ensureScene(state);
    if(!r || ctx.game.matchRunning()) return ERR("unavailable");
    if(["replace","invite"].includes(q.type) && Object.values(r.entries).some(en=>en.resume || en.fixtureId!=null || en.rounds.length))
      return ERR("locked","Finish the current series before changing the roster.");
    if(q.type==="confirm" && r.life?.arrangement && q.version===r.life.version) {
      if(r.life.slots.length>=3) return ERR("slot","No planning slots left.");
      const joined=joinFriendsInRanked(state,r,[r.life.arrangement.name],2,buildAllMembers(state,r));
      if(!joined?.ok) return ERR("party","Teammate unavailable. Finish any pending game first.");
    }
    const result=Life.decide(r,state,World.generateCalendar(r,state.currentDate),q);
    if(result.ok) {
      syncStackToFaTeam(state,r,buildAllMembers(state,r));
      loseCore(state,r);
      if(["challenge","confirmNews","correctNews"].includes(q.type)) Discord.post(r,"news",result.text,r.name);
      syncBadge(state,r);
      ctx.game.save();
    }
    return result;
  });

  action("cup", (q) => {
    const state = ctx.game.state();
    const r = ensureScene(state);
    if (!r) return ERR("road");
    freshen(state);
    const events = World.generateCalendar(r, state.currentDate);
    if (q.type === "register") {
      const e = events.find((x) => x.id === q.eventId);
      const res = registerForEvent(r, e);
      if (res.ok) {
        syncBadge(state, r);
        safe("save", () => ctx.game.save());
      }
      return res;
    }
    if (q.type === "play") {
      if(q.round!==r.entries[q.eventId]?.rounds.length || q.stageIdx!==r.entries[q.eventId]?.stageIdx) return ERR("stale");
      const en=r.entries[q.eventId];
      if(!en) return ERR("eligibility","Roster or eligibility changed.");
      if(!en.resume && !en.rounds.length && World.checkEligibility(r,en.event)) return ERR("eligibility","Roster or eligibility changed.");
      if (q.how === "rl") return playLiveCup(state, r, q.eventId);
      const res = simulateCupRound(state, r, q.eventId);
      if (res.ok) safe("save", () => ctx.game.save());
      return res;
    }
    return ERR("invalid");
  });

  action("sixmans", (q) => {
    const state = ctx.game.state();
    const r = ensureScene(state);
    if (!r) return ERR("road");
    freshen(state);
    const members = buildAllMembers(state, r);
    if(r.six.lobby?.fixtureId!=null) return ERR("match");
    if(q.type==="draft") {
      if(!SixMans.draft(r.six.lobby,q.id,q.name)) return ERR("stale","Draft already closed");
      ctx.game.save();
      return {ok:true,lobby:r.six.lobby};
    }
    if (q.type === "queue") {
      if(r.six.lobby) return {ok:true,lobby:r.six.lobby};
      const lim = SixMans.dailyLimit(r.six, state.currentDate, r.pacing?.mode === "fast");
      if (!lim.ok) return ERR("limit", `Daily 6Mans limit reached (${lim.cap} series/day). Advance to the next day to queue again.`);
      const x = r.life?.tryout;
      const lobby = sixLobby(state, r, members, x && !x.done && x.how === "party" && x.what === "sixmans" ? x.name : null);
      safe("save", () => ctx.game.save());
      return { ok: true, lobby };
    }
    if (q.type === "cancel") {
      if(!SixMans.leave(r.six,q.id,state.currentDate)) return ERR("stale","The lobby changed or has already started.");
      safe("save", () => ctx.game.save());
      return { ok: true };
    }
    if (q.type === "play") {
      if (!r.six.lobby) return ERR("invalid");
      if(q.id && q.id!==r.six.lobby.id) return ERR("stale");
      if (q.how === "rl") return playLiveSixMans(state, r);
      r.six.lobby.form=Life.performance(r,r.six.lobby.blue.filter(p=>!p.isUser).map(p=>({...p,id:p.playerId})),null);
      const rec = SixMans.simulateLobby(r.six, r.pacing.sixMansMultiplier, state.currentDate, `${state.currentDate}:${r.six.wins}`);
      afterSixMansResult(state, r, rec);
      safe("save", () => ctx.game.save());
      return { ok: true, result: rec };
    }
    return ERR("invalid");
  });

  action("settings", (q) => {
    const state = ctx.game.state();
    const r = ensureScene(state);
    if (!r) return ERR("road");
    if (q.type === "unlock") {
      Standing.unlockRealistic(r.pacing);
    } else if (q.type === "multipliers") {
      const res = Standing.setSpeedMultipliers(r.pacing, q);
      if (!res.ok) return res;
    } else if (q.type === "poaching") {
      r.poachingEnabled = !r.poachingEnabled;
    } else if (q.type === "student") {
      r.student = !r.student;
    } else if (q.type === "subRegion") {
      const subs = World.SUB_REGIONS[r.region] || [r.region];
      if (!subs.includes(q.value)) return ERR("invalid");
      r.subRegion = q.value;
    } else {
      return ERR("invalid");
    }
    safe("save", () => ctx.game.save());
    return { ok: true };
  });

  ctx.services.provide("road-to-pro", {
    /** what the people around you play for tonight (Ranked's day asks): Map of player id -> { goal, focus } */
    wants: state=>{
      const out=new Map(),r=isPlayerCareer(state)?data(state).scene:null;
      if(!r) return out;
      const until=L.addDays(state.currentDate,3);
      for(const en of Object.values(r.entries)) if(en.event.mode>1 && en.event.start>state.currentDate && en.event.start<=until)
        for(const p of en.roster||[]) out.set(p.id,{goal:"team",focus:en.event.mode});
      const t=r.life?.review;
      if(t && !t.answer && t.person.playerId!=null) out.set(t.person.playerId,{goal:"trial",focus:3});
      const x=r.life?.tryout;
      if(x && !x.done && x.playerId!=null) out.set(x.playerId,{goal:"trial",focus:2});
      return out;
    },
    reserved: state=>{
      const r=isPlayerCareer(state)?data(state).scene:null;
      if(!r) return null;
      return Object.values(r.entries).filter(x=>x.event.start<=state.currentDate && x.event.end>=state.currentDate)
        .flatMap(x=>(x.roster||[]).map(p=>p.id));
    },
    armNew: (state, opts) => safe("armNew", () => armNew(state, opts), { ok: false }),
    startNew: (state, opts) => safe("startNew", () => startNew(state, false, opts), { ok: false }),
    /** is this player a friend who walks this career's road? (the coop plugin routes their chat here) */
    withFriend: (pid) => safe("withFriend", () => { const s = ctx.game.state(); return isPlayerCareer(s) && Boolean(data(s).scene) && duo.people(s).some((p) => p.id === Number(pid)); }, false),
    /** a series played on a friend's road, for the career open here (coop: road:recap) */
    creditGuest: (recap, host) => safe("creditGuest", () => creditGuest(recap, host), { why: "none" }),
    onRoad: (state) => safe("onRoad", () => onRoad(state || ctx.game.state()), false),
    /** what happened on the road, newest first ([{ kind, date, club? }]: invite, trial-passed, trial-failed, signed …) */
    history: (state) => safe("history", () => (isPlayerCareer(state || ctx.game.state()) ? data(state || ctx.game.state()).history.map((x) => ({ ...x })) : []), []),
    isUnknown: (state) =>
      safe(
        "isUnknown",
        () => {
          const s = state || ctx.game.state();
          if (!onRoad(s)) return false;
          const r = data(s).scene;
          if (!r) return true;
          return !r.club && !r.wikiUnlocked && !r.proGraduated && (r.standing?.level || 1) < 4;
        },
        false
      ),
    pacingRules: (state) =>
      safe(
        "pacingRules",
        () => {
          const s = state || ctx.game.state();
          const r = s && isPlayerCareer(s) ? data(s).scene : null;
          if (!r) return null;
          return { ...r.pacing, ...Standing.canPlayRanked(r.pacing, s.currentDate) };
        },
        null
      ),
    onRankedMatch: (state, info) => safe("onRankedMatch", () => onRankedMatch(state || ctx.game.state(), info), undefined),
    matchDay: (state) => safe("matchDay", () => matchDayOf(state || ctx.game.state()), null),
    /** the match that was counted a moment ago: its fixture is gone when Rocket League's report arrives */
    recentLive: () => (lastRoadFx && Date.now() - lastRoadFx.at < 60000 ? lastRoadFx.fx : null),
    boardPeople: (state, fx) => safe("scoreboard people", () => boardPeople(state || ctx.game.state(), fx), []),
    menuReport: (state, fx) => safe("menuReport", () => buildSixMansMenuReport(state || ctx.game.state(), fx), null),
  });

  return { startNew, onRoad, daily, sign, cleanStartClubLeak, registerForEvent, simulateCupRound, resolveCupRound, syncStackToFaTeam, tickStackMates, duo };
};
