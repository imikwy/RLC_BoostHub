"use strict";

/**
 * Rank names from a rating, the same in the main process, in Node and in the game window (ui.js reads ctx.roadRanks):
 * the page data then carries only the rating of 3,000 players instead of eight names each.
 */

const MMR_TIERS = [
  "Bronze I", "Bronze II", "Bronze III",
  "Silver I", "Silver II", "Silver III",
  "Gold I", "Gold II", "Gold III",
  "Platinum I", "Platinum II", "Platinum III",
  "Diamond I", "Diamond II", "Diamond III",
  "Champion I", "Champion II", "Champion III",
  "Grand Champion I", "Grand Champion II", "Grand Champion III",
  "Supersonic Legend",
];
const MMR_SHORT = [
  "B1", "B2", "B3", "S1", "S2", "S3", "G1", "G2", "G3",
  "P1", "P2", "P3", "D1", "D2", "D3", "C1", "C2", "C3",
  "GC1", "GC2", "GC3", "SSL",
];
const TEAM_BOUNDS = [0, 160, 225, 290, 350, 410, 470, 530, 590, 655, 715, 775, 835, 915, 995, 1075, 1195, 1315, 1435, 1575, 1715, 1860];
const SOLO_BOUNDS = [0, 150, 210, 270, 330, 390, 450, 510, 570, 630, 690, 750, 810, 870, 930, 990, 1050, 1110, 1170, 1230, 1290, 1350];
const ROMAN_DIV = ["", "I", "II", "III", "IV"];

function rankInfo(mmr, mode = 2) {
  const v = Number(mmr);
  if (!Number.isFinite(v) || v <= 0) return { tier: -1, div: 0, short: "Unranked", full: "Unranked", family: "none" };
  const bounds = mode === 1 ? SOLO_BOUNDS : TEAM_BOUNDS;
  let idx = 0;
  for (let i = bounds.length - 1; i >= 0; i--) {
    if (v >= bounds[i]) { idx = i; break; }
  }
  const fam = idx >= 21 ? "ssl" : idx >= 18 ? "gc" : idx >= 15 ? "champ" : idx >= 12 ? "diamond" : "low";
  if (idx === bounds.length - 1) {
    return { tier: idx, div: 1, short: "SSL", full: "Supersonic Legend", family: fam };
  }
  const step = (bounds[idx + 1] - bounds[idx]) / 4;
  const div = Math.max(1, Math.min(4, Math.floor((v - bounds[idx]) / step) + 1));
  return {
    tier: idx,
    div,
    short: `${MMR_SHORT[idx]} Div ${ROMAN_DIV[div]}`,
    full: `${MMR_TIERS[idx]} · Div ${ROMAN_DIV[div]}`,
    family: fam,
  };
}

function rankShort(mmr, mode = 2) {
  const v = Number(mmr) || 0;
  const bounds = mode === 1 ? SOLO_BOUNDS : TEAM_BOUNDS;
  for (let i = bounds.length - 1; i >= 0; i--) {
    if (v >= bounds[i]) return MMR_SHORT[i];
  }
  return "Unplaced";
}

function rankFull(mmr, mode = 2) {
  return rankInfo(mmr, mode).full;
}

const ICONS = [
  "bronze-1", "bronze-2", "bronze-3", "silver-1", "silver-2", "silver-3", "gold-1", "gold-2", "gold-3", "platinum-1", "platinum-2", "platinum-3",
  "diamond-1", "diamond-2", "diamond-3", "champion-1", "champion-2", "champion-3", "grand-champion-1", "grand-champion-2", "grand-champion-3", "supersonic-legend",
];
/** the rank picture under core/assets */
const rankIcon = (mmr, mode = 2) => "ranks/rl/" + ICONS[Math.max(0, rankInfo(mmr, mode).tier)] + ".png";

/** what a page needs of a player: everything else follows from the ratings (see grow) */
function slim(m) {
  const out = {};
  for (const k of ["id", "playerId", "community", "portraitFile", "name", "region", "mmr1", "mmr2", "mmr3", "peak1", "peak2", "peak3", "rk1", "rk2", "rk3", "peakMmr", "peakMode", "sixRank", "ovr", "pro", "semi", "club", "clubTag", "orgless", "stackName", "stackTag", "type", "status"])
    if (m[k] != null && m[k] !== false) out[k] = m[k];
  if (m.mmr !== m.mmr2) out.mmr = m.mmr;
  return out;
}

/** the players of a page as they were before slim(): rank names and team mates back, worked out once per load */
function grow(list, me) {
  const teams = new Map();
  for (const m of list) {
    m.mmr ??= m.mmr2;
    m.rank1Short = rankInfo(m.mmr1, 1).short;
    m.rank2Short = m.rankShort = rankInfo(m.mmr2, 2).short;
    m.rank3Short = rankInfo(m.mmr3, 3).short;
    const key = m.club ? "c:" + m.club : m.stackName ? "s:" + m.stackName : null;
    if (!key) continue;
    if (!teams.has(key)) teams.set(key, key === "s:" + me?.stackName ? [{ name: me.name, mmr: me.mmr, rankShort: rankInfo(me.mmr, 2).short }] : []);
    const row = teams.get(key);
    if (row.length < 5) row.push({ name: m.name, mmr: m.mmr2, rankShort: m.rank2Short });
    m.teamRoster = row;
  }
  return list;
}

module.exports = { rankInfo, rankShort, rankFull, rankIcon, slim, grow };
if (typeof ctx === "object" && ctx) ctx.roadRanks = module.exports;
