"use strict";

/**
 * Road to Pro 2.0 — Evaluated Rating, Dual-Axis Scene Standing, Smart Legacy Decay,
 * Team Prestige, and Fast Track / Realistic Grind Anti-Cheese Lock.
 */

const { seeded, daysBetween } = require("./logic");

const SCENE_LEVELS = Object.freeze([
  { level: 1, id: "unknown", label: "Unknown", layer: "none" },
  { level: 2, id: "local_grinder", label: "Local Grinder", layer: "ranked" },
  { level: 3, id: "grassroots_name", label: "Grassroots Name", layer: "grassroots" },
  { level: 4, id: "bubble_prospect", label: "Bubble Prospect", layer: "d_tier" },
  { level: 5, id: "rlcs_contender", label: "RLCS Contender", layer: "rlcs_open" },
  { level: 6, id: "tier2_threat", label: "Tier-2 Threat", layer: "c_tier" },
  { level: 7, id: "main_event_pro", label: "Main Event Pro", layer: "main_event" },
  { level: 8, id: "global_elite", label: "Global Elite", layer: "global" },
]);

const TEAM_PRESTIGE = Object.freeze([
  { level: 1, id: "pickup_stack", label: "Pickup Stack" },
  { level: 2, id: "regular_mix", label: "Regular Mix" },
  { level: 3, id: "serious_roster", label: "Serious Roster" },
  { level: 4, id: "bubble_squad", label: "Bubble Squad" },
  { level: 5, id: "org_ready", label: "Org-Ready Contender" },
  { level: 6, id: "pro_roster", label: "Pro Roster" },
]);

const REALISTIC_DAILY_RANKED_CAP = 6;

const LAYER_CEILING = {
  ranked: 2,
  sixmans_low: 2,
  grassroots: 3,
  sixmans_mid: 4,
  d_tier: 5,
  rlcs_open: 5,
  c_tier: 6,
  b_tier: 6,
  main_event: 7,
  global: 8,
};

function createPacing(mode = "realistic") {
  const realistic = mode !== "fast";
  return {
    mode: realistic ? "realistic" : "fast",
    locked: realistic,
    dailyRankedCap: REALISTIC_DAILY_RANKED_CAP,
    rankedPlayedToday: 0,
    lastRankedDate: null,

    sixMansMultiplier: 1,
    unlockedFromRealistic: false,
  };
}

function canPlayRanked(pacing, currentDate) {
  if (!pacing || !pacing.locked) return { ok: true, remaining: 999 };
  const played = pacing.lastRankedDate === currentDate ? Number(pacing.rankedPlayedToday) || 0 : 0;
  const remaining = Math.max(0, pacing.dailyRankedCap - played);
  if (remaining <= 0) {
    return { ok: false, remaining: 0, reason: `Realistic Grind daily limit reached (${pacing.dailyRankedCap} ranked games/day).` };
  }
  return { ok: true, remaining };
}

function recordRankedGame(pacing, currentDate) {
  if (!pacing) return;
  if (pacing.lastRankedDate !== currentDate) {
    pacing.lastRankedDate = currentDate;
    pacing.rankedPlayedToday = 0;
  }
  pacing.rankedPlayedToday++;
}

function unlockRealistic(pacing) {
  if (!pacing) return pacing;
  if (pacing.locked) pacing.unlockedFromRealistic = true;
  pacing.mode = "fast";
  pacing.locked = false;
  return pacing;
}

function setSpeedMultipliers(pacing, { mmrMultiplier, sixMansMultiplier } = {}) {
  if (!pacing) return { ok: false, why: "invalid" };
  if(mmrMultiplier!=null && Number(mmrMultiplier)!==1) return {ok:false,why:"rankedControlsMmr"};
  const nextSix = sixMansMultiplier != null ? Number(sixMansMultiplier) : pacing.sixMansMultiplier;
  if (pacing.locked && (nextSix > 1)) {
    return { ok: false, why: "locked", message: "Unlock Realistic Grind in Settings to raise multipliers above 1x." };
  }
  delete pacing.mmrMultiplier;
  if (Number.isFinite(nextSix) && nextSix >= 1 && nextSix <= 3) pacing.sixMansMultiplier = nextSix;
  return { ok: true };
}

function createStanding() {
  return {
    level: 1,
    peakLegacy: 1,
    points: 0,
    form: 65,
    buzz: 0,
    lastCompetitiveDate: null,
    formTag: "",
  };
}

function gainStanding(standing, { layer, points = 0, currentDate }) {
  const ceil = LAYER_CEILING[layer] || 2;
  standing.points = Math.max(0, (standing.points || 0) + points);
  if (currentDate) standing.lastCompetitiveDate = currentDate;
  standing.form = Math.min(100, (standing.form || 60) + Math.min(18, Math.round(points / 3)));
  const thresholds = [0, 0, 20, 65, 140, 240, 380, 560, 780];
  let nextLevel = standing.level;
  for (let lv = Math.max(2, standing.level); lv <= ceil; lv++) {
    if (standing.points >= thresholds[lv]) nextLevel = lv;
  }
  // A lower-tier activity (e.g. Ranked or G-Tier) can only raise up to its ceiling; NEVER demote a higher earned level!
  standing.level = Math.max(standing.level, Math.min(ceil, nextLevel));
  standing.peakLegacy = Math.max(standing.peakLegacy || 1, standing.level);
  return standing;
}

function applyDailyDecay(standing, { currentDate, age = 15, rankedRegionRank = null, sixRank = "E", hasClub = false }) {
  const idle = standing.lastCompetitiveDate ? Math.max(0, daysBetween(standing.lastCompetitiveDate, currentDate)) : 0;
  const rankedDemon = (rankedRegionRank != null && rankedRegionRank <= 50) || sixRank === "S";
  standing.buzz = Math.max(0, (standing.buzz || 0) - 1);

  if (rankedDemon) {
    standing.form = Math.max(82, standing.form || 82);
    standing.peakLegacy = Math.max(standing.peakLegacy, 4);
    standing.formTag = !hasClub && idle >= 14 ? "Still Got It / Ranked Demon" : "Ranked Demon";
    return standing;
  }

  if (idle >= 10) {
    const drop = idle >= 30 ? 2 : 1;
    standing.form = Math.max(20, (standing.form || 60) - drop);
  }

  if (!hasClub && standing.peakLegacy >= 5 && idle >= 21 && standing.form < 70) {
    standing.formTag = age >= 24 && idle >= 30 && standing.form < 60 ? "Washed?" : "Rusty / Needs Team";
  } else if (standing.form >= 85) {
    standing.formTag = "In Prime Form";
  } else {
    standing.formTag = "";
  }
  return standing;
}

function evaluateTeamPrestige({ stackSize = 0, gWins = 0, rebranded = false, dTierPlayed = false, regionalRank = 400, hasOrg = false }) {
  if (hasOrg) return TEAM_PRESTIGE[5];
  if (dTierPlayed && regionalRank <= 48) return TEAM_PRESTIGE[4];
  if (dTierPlayed || (rebranded && regionalRank <= 128)) return TEAM_PRESTIGE[3];
  if (rebranded) return TEAM_PRESTIGE[2];
  if (stackSize >= 3 && gWins >= 1) return TEAM_PRESTIGE[1];
  return TEAM_PRESTIGE[0];
}

/**
 * Realistic Evaluated Rating:
 * - Anchored against real pro & semi-pro peers at matching MMR (±100 MMR) so raw ranked MMR alone
 *   never overtakes proven RLCS veterans.
 * - Proven D/C/B/A-Tier results lift the anchor ceiling naturally (no artificial 72 hard cap for proven players).
 * - Selective potential spotting: ~35% of clubs notice hot streaks / debut G-Tier wins / hard carries and
 *   add +2..+4 OVR with a +10..+14 OVR ceiling.
 */
function evaluateForClub(r, clubKey, peers = []) {
  const rand = seeded(`${r.since || "2026"}:eval:${clubKey}`);
  const mmr2 = Number(r.mmr2) || Number(r.mmr) || 1400;
  const mmr1 = Number(r.mmr1) || 0;
  const mmr3 = Number(r.mmr3) || 0;
  const bestTeamMmr = Math.max(mmr2, mmr3 || mmr2);

  // Raw skill signal from MMR (1100 ~ 44 OVR, 1500 GC1 ~ 57 OVR, 1750 GC3 ~ 64 OVR, 2000 SSL ~ 71 OVR, 2250 SSL ~ 78 OVR)
  let raw = 44 + Math.max(0, bestTeamMmr - 1100) * 0.0295;
  if (mmr1 >= 1150) raw += Math.min(2.5, (mmr1 - 1150) / 140);

  // Stability & 6Mans & Grassroots bonuses
  const sixBonus = { E: 0, D: 0.5, C: 1.5, B: 3, A: 4.5, X: 5.2, S: 6 }[r.six?.rank || r.sixRank || "E"] || 0;
  const gBonus = Math.min(3.5, (r.gWins || 0) * 1.1);
  const stability = Math.min(2.5, Number(r.consistency) || 0);
  let estimated = raw + sixBonus + gBonus + stability;

  // Proven tournament record unlocks higher ceiling beyond pure ranked anchoring
  const provenTier = Number(r.provenTier) || 0; // 0=none, 1=D, 2=C, 3=B, 4=A(RLCS), 5=S
  const provenBonus = [0, 3, 6, 9, 13, 17][Math.min(5, provenTier)] || 0;

  // Realistic Peer Anchoring: compare to real pros/semi-pros around the same 2v2 MMR
  const nearPeers = (peers || []).filter((p) => p && Number.isFinite(p.mmr) && Number.isFinite(p.rating) && Math.abs(p.mmr - bestTeamMmr) <= 120);
  let peerAnchor = null;
  if (nearPeers.length) {
    const pros = nearPeers.filter((p) => p.rating >= 78);
    const semis = nearPeers.filter((p) => p.rating >= 62 && p.rating < 78);
    const avgPro = pros.length ? pros.reduce((s, p) => s + p.rating, 0) / pros.length : null;
    const avgSemi = semis.length ? semis.reduce((s, p) => s + p.rating, 0) / semis.length : null;
    // Unproven player sits realistically near semi-pros and clearly below established pros at matching MMR
    const unprovenCap = avgSemi != null ? avgSemi + 4 : avgPro != null ? avgPro - 9 : 76;
    peerAnchor = unprovenCap + provenBonus;
    estimated = Math.min(estimated + provenBonus * 0.45, peerAnchor);
  } else {
    estimated = Math.min(estimated + provenBonus * 0.45, 75 + provenBonus);
  }

  // Per-club scout variance (-3 .. +3)
  const variance = Math.round((rand() * 6 - 3) * 10) / 10;

  // Selective potential spotting: hot ranked streak, debut G-Tier win, or carry performance
  const qualifiesForPotential = (r.rankedStreak || 0) >= 5 || !!r.debutGWin || !!r.carryFlag;
  const spotsPotential = qualifiesForPotential && rand() < 0.38;
  const upsideBoost = spotsPotential ? 2 + Math.floor(rand() * 3) : 0; // +2..+4 OVR

  const ovr = Math.round(Math.max(35, Math.min(96, estimated + variance + upsideBoost)));
  const potentialCeiling = spotsPotential ? Math.min(99, ovr + 10 + Math.floor(rand() * 5)) : null;

  return {
    ovr,
    spotsPotential,
    upsideBoost,
    potentialCeiling,
    peerAnchor: peerAnchor != null ? Math.round(peerAnchor) : null,
  };
}

/**
 * Server invite / Recognition access gate by tournament tier:
 * - G-Tier, RLCS (A-Tier), and EWC (S-Tier) announcement servers are always open to view/join.
 * - D-Tier requires a formed stack or team.
 * - C-Tier requires D-Tier recognition (Bubble Prospect or D-Tier participation).
 * - B-Tier requires C-Tier recognition (RLCS Contender / Tier-2 Threat or C-Tier participation).
 */
function tierAccess(r, tier) {
  const t = String(tier || "G").toUpperCase();
  if (!r || t === "G" || t === "A" || t === "S") return { allowed: true, reason: "" };
  const hasClub = Boolean(r.club);
  if (hasClub) return { allowed: true, reason: "" };
  const stackReady = Boolean((r.stack && r.stack.length >= 2) || r.officialTeam);
  const lv = Number(r.standing?.level) || 1;
  const best = Number(r.bestTierIdx) || 0;
  if (t === "D") {
    if (stackReady || best >= 1) return { allowed: true, reason: "" };
    return { allowed: false, reason: "Locked — Form a 3-man stack or join a team before D-Tier organizers open server invites." };
  }
  if (t === "C") {
    if (lv >= 4 || best >= 1) return { allowed: true, reason: "" };
    return { allowed: false, reason: "Low Recognition — C-Tier organizers only invite proven D-Tier rosters (Bubble Prospect+)." };
  }
  if (t === "B") {
    if (lv >= 5 || best >= 2) return { allowed: true, reason: "" };
    return { allowed: false, reason: "Low Recognition — B-Tier organizers require C-Tier / RLCS Contender standing to join." };
  }
  return { allowed: true, reason: "" };
}

/** Generate 3 independent anonymous scout estimates ONLY once the player has match film (>= 3 games played) */
function buildScoutEvaluations(r, _clubList, peers = []) {
  if (!r) return [];
  const totalGames =
    (Number(r.rankedGamesPlayed) || 0) +
    (r.six?.totalPlayed ?? ((r.six?.wins||0)+(r.six?.losses||0))) +
    (r.cupGames ?? (r.archive||[]).reduce((n,x)=>n+(x.rounds?.length||0),0));
  if (totalGames < 3 && !r.club && !r.wikiUnlocked) return [];
  if (!r.mmr2 && !r.mmr3 && !r.mmr) return [];

  const targets = [
    { id: "scout-1", name: "Scout 1" },
    { id: "scout-2", name: "Scout 2" },
    { id: "scout-3", name: "Scout 3" },
  ];
  return targets.map((t) => {
    const ev = evaluateForClub(r, t.id, peers);
    const index=targets.indexOf(t);
    const focus=["Ranked pace","6Mans consistency","Tournament readiness"][index];
    const sample=[r.rankedGamesPlayed||0,r.six?.totalPlayed||0,r.cupGames||0][index];
    const next=["Play ranked placements","Complete a 6Mans series","Submit a verified 3v3 series"][index];
    const confidence=sample>=12?"High":sample>=4?"Medium":"Low";
    return {club:t.name,...ev,focus,next,confidence};
  });
}

module.exports = {
  SCENE_LEVELS,
  TEAM_PRESTIGE,
  REALISTIC_DAILY_RANKED_CAP,
  createPacing,
  canPlayRanked,
  recordRankedGame,
  unlockRealistic,
  setSpeedMultipliers,
  createStanding,
  gainStanding,
  applyDailyDecay,
  evaluateTeamPrestige,
  evaluateForClub,
  tierAccess,
  buildScoutEvaluations,
};
