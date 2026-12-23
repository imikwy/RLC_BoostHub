"use strict";

/**
 * Road to Pro 2.0 — Extended 100-Team Regional Pool & Orgless Club Lifecycle.
 *
 * Imports the user's ~100-team-per-region database (Modifier Top 64 + slipz-extendedplus ranks #65-#100 across
 * all 7 RLCS regions = 672 teams / 2,016 players), strictly deduplicating against
 * BoostHub's native clubs & players (BoostHub's native roster ALWAYS wins on collision!).
 *
 * - Maps every player's OVR (44..88) to realistic calibrated Ranked MMR (1v1, 2v2, 3v3, Peak MMR).
 * - Exposes every non-duplicate team & player to Discord, 6Mans, and D/C/B-Tier tournament brackets.
 * - Implements authentic Orgless team lifecycle (ported from u64-club.js):
 *     * Teams ranked #41..#100+ start orgless (`orgless: true`)
 *     * Orgless AI teams that achieve 2 Top-32 / D-Tier+ breakthroughs earn an organization signing
 *     * Player's orgless stack receives tiered Sponsor / Org pickup offers (Local / Regional / National / Elite)
 *       once they reach 2 D-Tier+ / RLCS Top-32 breakthroughs, with full player choice to accept or stay orgless.
 */

const fs = require("fs");
const path = require("path");
const { seeded } = require("./logic");

const NOISE = /\b(team|esports?|gaming|club|fc)\b/g;

function teamKeys(name) {
  const base = String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const full = base.replace(/[^a-z0-9]/g, "");
  const short = base.replace(NOISE, " ").replace(/[^a-z0-9]/g, "");
  return short && short !== full ? [full, short] : [full];
}

function playerKey(name) {
  return String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

let cachedDb = null;
function loadDb() {
  if (cachedDb) return cachedDb;
  try {
    const file = path.join(__dirname, "extended-teams.json");
    cachedDb = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    cachedDb = { regions: {} };
  }
  return cachedDb;
}

/**
 * Map a player's career OVR (44..95) into realistic Rocket League Ranked MMRs (2v2, 3v3, 1v1, Peak).
 * Calibrated against BoostHub's ranked ladder:
 *   OVR 88+ -> ~2220-2380 (Top RLCS / Top 50 SSL)
 *   OVR 75  -> ~2010-2100 (High SSL / Main Event Pro)
 *   OVR 68  -> ~1890-1980 (SSL / Top 32 Regional)
 *   OVR 61  -> ~1740-1850 (GC3 - Low SSL / Bubble)
 *   OVR 55  -> ~1610-1725 (GC2 - GC3 / Open Quals)
 *   OVR 48  -> ~1465-1585 (GC1 - GC2 / G-Tier & D-Tier)
 *   OVR 44  -> ~1390-1495 (High C3 - GC1)
 */
function mmrFromOvr(ovr, seedStr) {
  const o = Math.max(40, Math.min(96, Number(ovr) || 55));
  const rand = seeded(`ovr2mmr:${seedStr}`);
  // Piecewise smooth curve matching real RLCS/Bubble/GC distribution
  let base2;
  if (o >= 75) base2 = 2020 + (o - 75) * 18;
  else if (o >= 65) base2 = 1850 + (o - 65) * 17;
  else if (o >= 55) base2 = 1650 + (o - 55) * 20;
  else base2 = 1360 + (o - 42) * 22.3;

  // Organic player-by-player variance (±55 MMR so teammates aren't identical clones!)
  const jitter2 = Math.round((rand() - 0.5) * 110);
  const mmr2 = Math.max(1220, Math.min(2520, Math.round(base2 + jitter2)));
  const mmr3 = Math.max(1180, Math.min(2420, Math.round(mmr2 - 35 + (rand() - 0.5) * 115)));
  const mmr1 = Math.max(920, Math.min(1820, Math.round(mmr2 * (0.64 + rand() * 0.13))));
  const best = Math.max(mmr2, mmr3);
  const peakMmr = Math.round(best + 25 + rand() * 110);
  return {
    mmr: best,
    mmr1,
    mmr2,
    mmr3,
    peakMmr,
    peakMode: mmr3 > mmr2 ? "3v3" : "2v2",
  };
}

/**
 * Return the deduplicated extended pool for a career state.
 * Any team whose normalized name OR any of whose players already exists in BoostHub's `state.teams` / `state.players`
 * is DROPPED so BoostHub's native roster always takes priority!
 */
function buildDeduplicatedPool(state, homeRegion = "eu") {
  const db = loadDb();
  const hReg = String(homeRegion || "eu").toLowerCase();

  const existingTeams = new Set();
  const existingPlayers = new Set();
  for (const t of (state && state.teams) || []) {
    if (!t || !t.name || t.national || t.duelSide) continue;
    for (const k of teamKeys(t.name)) existingTeams.add(k);
  }
  for (const p of (state && state.players) || []) {
    // a Discord friend is somebody of the community put into the save: his imported team is still his
    if (!p || !p.name || p.retired || p.rlcDiscordFriend) continue;
    const pk = playerKey(p.name);
    if (pk) existingPlayers.add(pk);
  }

  const teams = [];
  const players = [];
  const seenLocalTeams = new Set();
  const seenLocalPlayers = new Set();

  for (const [reg, list] of Object.entries(db.regions || {})) {
    let rank = 17;
    for (const t of list || []) {
      const tKeys = teamKeys(t.n);
      if (tKeys.some((k) => existingTeams.has(k) || seenLocalTeams.has(k))) continue;
      const pList = Array.isArray(t.p) ? t.p : [];
      if (pList.length < 3) continue;
      // Drop imported team if ANY player already exists in BoostHub's native players (user's exact rule #11!)
      if (pList.some((p) => existingPlayers.has(playerKey(p.n)) || seenLocalPlayers.has(playerKey(p.n)))) continue;

      for (const k of tKeys) seenLocalTeams.add(k);
      const rosterMembers = [];
      let mmrSum = 0;

      for (const p of pList) {
        const pk = playerKey(p.n);
        seenLocalPlayers.add(pk);
        const mmrs = mmrFromOvr(p.o, `${reg}:${t.n}:${p.n}`);
        mmrSum += mmrs.mmr2;
        const member = {
          id: `ext:${reg}:${pk}`,
          playerId: null,
          name: p.n,
          region: reg,
          isHomeRegion: reg === hReg,
          ovr: p.o,
          age: p.a || 19,
          nation: p.c || "",
          ...mmrs,
          pro: !t.ol && p.o >= 64,
          semi: Boolean(t.ol ? p.o >= 56 : p.o >= 58) || mmrs.mmr >= 1750,
          club: t.n,
          clubId: null,
          clubTag: t.t,
          orgless: Boolean(t.ol),
          extendedTeam: true,
        };
        players.push(member);
        rosterMembers.push(member);
      }

      teams.push({
        id: `ext-team:${reg}:${rank}`,
        name: t.n,
        tag: t.t,
        region: reg,
        rank,
        ovr: t.o,
        mmr: Math.round(mmrSum / rosterMembers.length),
        orgless: Boolean(t.ol),
        org: !t.ol,
        players: rosterMembers.map((m) => ({ name: m.name, ovr: m.ovr, mmr: m.mmr2 })),
      });
      rank++;
    }
  }

  return { teams, players };
}

// ------------------------------------------------------------------ Orgless Team Lifecycle (ported from u64-club.js)

const ORG_SPONSOR_OFFERS = Object.freeze([
  { id: "local", name: "Local Sponsor Org", stars: 1, level: "entry", minTop32: 2, bestNeeded: 32, grant: 2500, bonus: 350, goal: "Top 32 in D-Tier or an RLCS Open" },
  { id: "regional", name: "Regional Esports Org", stars: 2, level: "mid", minTop32: 3, bestNeeded: 24, grant: 6500, bonus: 900, goal: "Top 32 in an RLCS Open" },
  { id: "national", name: "National Contender Org", stars: 3, level: "high", minTop32: 2, bestNeeded: 16, grant: 14000, bonus: 2200, goal: "Top 16 in an RLCS Open" },
  { id: "elite", name: "Tier-1 Org Pickup", stars: 4, level: "top", minTop32: 2, bestNeeded: 8, grant: 32000, bonus: 5500, goal: "Top 8 in an RLCS Open" },
]);

const ORG_FIRST = ["Apex", "Valkyrie", "Stratos", "Kuro", "Solstice", "Vanguard", "Nordic", "Aether", "Monarch", "Eclipse", "Sovereign", "Kinetic", "Cobalt", "Orion", "Obsidian", "Harbor", "Summit", "Meridian", "Falcon Row", "Northwind", "Redwood", "Atlas", "Lumen", "Tidal"];
const ORG_LAST = ["Esports", "Gaming", "RL", "GG", "Club", "Collective"];
const AI_ORG_PICKUPS = [
  "Apex Horizon", "Valkyrie Esports", "Stratos Gaming", "Kuro Esports", "Solstice RL",
  "Vanguard GG", "Nordic Pulse", "Aether Esports", "Monarch Gaming", "Eclipse RL",
  "Sovereign Esports", "Kinetic Club", "Cobalt Gaming", "Orion Esports", "Obsidian GG",
];

/** Compute available org pickup offers for the player's orgless stack based on breakthroughs */
function sponsorOffersForStack(r) {
  if (!r || r.club || r.orgSigned) return [];
  const runs = r.orglessRuns || { count: 0, best: 99 };
  if (runs.count < 2) return [];
  return ORG_SPONSOR_OFFERS.filter((o) => runs.count >= o.minTop32 && (runs.best || 99) <= o.bestNeeded).map((o) => ({
    ...o,
    orgName: `${AI_ORG_PICKUPS[Math.floor(seeded(`orgpick:${r.teamName || r.name}:${o.id}`)() * AI_ORG_PICKUPS.length)]}`,
  }));
}

/** Record a D-Tier+ / RLCS breakthrough for the user's orgless stack and generate org pickup offers on 2+ runs */
function recordOrglessBreakthrough(r, placement, eventTitle, date) {
  if (!r || r.club || r.orgSigned) return null;
  r.orglessRuns ||= { count: 0, best: 99, history: [] };
  r.orglessRuns.count++;
  r.orglessRuns.best = Math.min(r.orglessRuns.best || 99, Number(placement) || 16);
  r.orglessRuns.history.unshift({ date, event: eventTitle, placement: Number(placement) || 16 });
  if (r.orglessRuns.history.length > 10) r.orglessRuns.history.length = 10;

  if (r.orglessRuns.count >= 2 && (!r.orgPickupOffers || !r.orgPickupOffers.length)) {
    const offers = sponsorOffersForStack(r);
    if (offers.length) {
      r.orgPickupOffers = offers;
      return offers;
    }
  }
  return null;
}

/** an organisation nobody has yet: two teams never play under one name */
function freeOrg(r, rand) {
  const taken = new Set(r.world.extendedTeams.flatMap((t) => [t.name, t.signedOrg]).concat(r.orgSigned?.name, r.teamName, ...Object.values(r.world).flatMap((w) => [...(w?.clubs || []).map((c) => c.name), ...(w?.names || [])])).filter(Boolean).map((n) => n.toLowerCase()));
  for (let i = 0; i < 40; i++) {
    const name = `${ORG_FIRST[Math.floor(rand() * ORG_FIRST.length)]} ${ORG_LAST[Math.floor(rand() * ORG_LAST.length)]}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
  return null;
}

/**
 * Every day, in every region: a team without an organisation that got through the open bracket of two Opens in a row
 * can be signed. It then plays, scores and is ranked under the new name. Returns the news of the home region.
 */
function tickAiOrglessSignings(r, date) {
  if (!r || !r.world || !Array.isArray(r.world.extendedTeams)) return null;
  let news = null;
  for (const region of [...new Set(r.world.extendedTeams.map((t) => t.region))]) {
    const home = region === String(r.region || "eu").toLowerCase(), said = signOne(r, region, date);
    if (said && home) news = said;
  }
  return news;
}
function signOne(r, region, date) {
  const rand = seeded(`ai-orgless:${region}:${date}`);
  if (rand() > 0.035) return null; // about one signing a month in a region
  const candidates = r.world.extendedTeams.filter((t) => t && t.orgless && t.top32 >= 2 && t.region === region && t.ovr >= 56);
  if (!candidates.length) return null;
  const team = candidates[Math.floor(rand() * Math.min(candidates.length, 14))], org = freeOrg(r, rand);
  if (!org) return null;
  team.orgless = false;
  team.org = true;
  team.signedOrg = org;
  team.signedDate = date;
  return {
    team: team.name,
    org: team.signedOrg,
    headline: `${team.signedOrg} sign orgless roster ${team.name} after consecutive Top-32 qualifying runs!`,
  };
}

module.exports = {
  teamKeys,
  playerKey,
  loadDb,
  mmrFromOvr,
  buildDeduplicatedPool,
  ORG_SPONSOR_OFFERS,
  sponsorOffersForStack,
  recordOrglessBreakthrough,
  tickAiOrglessSignings,
};
