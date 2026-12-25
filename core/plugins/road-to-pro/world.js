"use strict";

/**
 * Road to Pro 2.0 — Living 600-Team Regional Ecosystem + BoostBase Seasonal Tournament Calendar.
 *
 * - 600 teams per region: up to 128 real career clubs + ~472 generated grassroots/bubble rosters
 *   with rich joke, half-serious, and serious team names (zero robotic numeric suffixes).
 * - Hybrid LOD simulation: 100% full simulation in the player's home region; other 6 regions run
 *   full sim on Top 128 real + 72 rising stacks and lightweight ticks on lower 400.
 * - Seasonal & stage naming matching Slipz conventions:
 *     "Redirect 3v3 Monthly - Season 1 #1", "Weekly Rocket Rush S1 #1",
 *     "Blizzard Season 1 Stage 1", "Friday Night Fastcup S1 Stage 4".
 * - Realistic regional density (EU/NA 100%, SAM/MENA ~75%, OCE/APAC/SSA ~60%), ~30% format rotation,
 *   diverse filters (C2–GC2, Orgless, U18–U21, Collegiate, Sub-Region), and living series promotions.
 */

const { seeded, addDays, daysBetween } = require("./logic");
const Circuit=require("./circuit");
const CATALOG = require("./catalog");

const REGIONS = ["EU", "NA", "SAM", "MENA", "OCE", "APAC", "SSA"];
const TIERS = ["G", "D", "C", "B", "A", "S"];

const SUB_REGIONS = {
  EU: ["UK", "France", "CIS", "DACH", "Iberia", "Nordics"],
  NA: ["US-East", "US-West", "Canada", "Mexico"],
  SAM: ["Brazil", "Argentina", "Chile"],
  MENA: ["Saudi Arabia", "UAE", "Egypt"],
  OCE: ["Australia", "New Zealand"],
  APAC: ["Japan", "Korea", "SEA"],
  SSA: ["South Africa", "Kenya", "Nigeria"],
};

// Large authentic pools for generated grassroots stacks & serious rebrands (no "boostless 412")
const JOKE_LEFT = [
  "No Boost", "Whiff", "Triple Commit", "Crossbar", "Open Net", "Zero Ping", "Ballchase",
  "Fake Kickoff", "Rule One", "Demo", "Backpost", "Late Queue", "2s Mains", "Ceiling",
  "Musty", "Flip Reset", "Bronze Brain", "Ranked", "Boost Hungry", "Scuffed", "Tilt Proof",
  "Chalked", "Overcommit", "Solo Queue", "No Comms", "Carry Me", "Free Elo", "Sweaty",
];
const JOKE_RIGHT = [
  "Gaming", "Enjoyers", "United", "Club", "Boys", "Merchants", "Crew", "Mafia", "FC",
  "Anonymous", "Syndicate", "Collective", "Society", "Bandits", "Rats", "Squad", "Stack",
  "Lovers", "Cartel", "Demons", "Goblins", "Rejects", "Grinders", "Warriors",
];

const SERIOUS_LEFT = [
  "Hooligan", "Golden", "Vanguard", "Tempest", "Orbit", "Strafe", "Zenith", "Apex",
  "Cobalt", "Valiant", "Sovereign", "Eclipse", "Meridian", "Polaris", "Obsidian", "Riptide",
  "Catalyst", "Helios", "Aether", "Monarch", "Valkyrie", "Titan", "Nova", "Kinetic",
  "Solstice", "Vertex", "Phantom", "Horizon", "Citadel", "Astra", "Prism", "Crimson",
];
const SERIOUS_RIGHT = [
  "Esports", "Gaming", "Collective", "Interactive", "GG", "Club", "Roster", "Prime", "RL",
];

const NAMING_STYLES = ["dashSeasonHash", "shortSeasonHash", "seasonStage", "shortSeasonStage"];

function jokeTeamName(seed) {
  const rand = seeded("joke:" + seed);
  const a = JOKE_LEFT[Math.floor(rand() * JOKE_LEFT.length)];
  const b = JOKE_RIGHT[Math.floor(rand() * JOKE_RIGHT.length)];
  return `${a} ${b}`;
}

function seriousTeamName(seed) {
  const rand = seeded("serious:" + seed);
  const a = SERIOUS_LEFT[Math.floor(rand() * SERIOUS_LEFT.length)];
  const b = SERIOUS_RIGHT[Math.floor(rand() * SERIOUS_RIGHT.length)];
  return `${a} ${b}`;
}

function suggestStackNames(seed, serious = false) {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const n = serious ? seriousTeamName(`${seed}:${i}`) : jokeTeamName(`${seed}:${i}`);
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

function makeCrest(name) {
  const rand = seeded("crest:" + name);
  const hue = Math.floor(rand() * 360);
  const words = String(name || "RL")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const tag =
    words.length >= 2
      ? (words[0][0] + words[1][0] + (words[2]?.[0] || "")).toUpperCase().slice(0, 3)
      : String(name || "RL").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 3) || "RL";
  return { color: `hsl(${hue} 62% 40%)`, accent: `hsl(${(hue + 35) % 360} 75% 60%)`, tag };
}

// Parse unique series from BoostBase catalog
const SERIES_BY_TIER = { D: [], C: [], B: [] };
(function loadCatalog() {
  const seen = new Set();
  for (const [raw, region, tier, modeStr, url] of CATALOG) {
    if (!SERIES_BY_TIER[tier]) continue;
    const baseName = String(raw || "")
      .replace(/\s*(?:#|• Week |• Phase |• Qualifier #)\d+.*$/i, "")
      .replace(/\s*•\s*Season\s*\d+.*$/i, "")
      .trim();
    const mode = Number(String(modeStr || "3v3")[0]) || 3;
    const key = `${baseName}|${region}|${tier}|${mode}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const style =
      /Weekly Rocket/i.test(baseName)
        ? "shortSeasonHash"
        : /Blizzard/i.test(baseName)
          ? "seasonStage"
          : /Redirect/i.test(baseName)
            ? "dashSeasonHash"
            : NAMING_STYLES[seen.size % NAMING_STYLES.length];
    SERIES_BY_TIER[tier].push({ name: baseName, region: region.toUpperCase(), tier, mode, url, style });
  }
})();

function formatSeriesTitle(name, season, edition, style) {
  if (style === "shortSeasonHash") return `${name} S${season} #${edition}`;
  if (style === "seasonStage") return `${name} Season ${season} Stage ${edition}`;
  if (style === "shortSeasonStage") return `${name} S${season} Stage ${edition}`;
  return `${name} - Season ${season} #${edition}`;
}

/** a cup's sign: by the series, so every edition has the same one (emblems.js draws it) */
const eventLogoSpec = (ev) => require("./emblems").specOf(String(ev?.name || ev?.title || "Cup"), String(ev?.tier || "G").toUpperCase());

/** Rich, varied Discord-style announcement metadata per tournament organizer & tier (#16) */
function buildAnnouncementMeta(ev) {
  const rand = seeded("ann:" + ev.id);
  const prizeStr = `$${Number(ev.prize || 0).toLocaleString("en-US")}`;
  const modeStr = `${ev.mode}v${ev.mode}`;
  if (ev.tier === "A" || (ev.official && !ev.ewc)) {
    return {
      variant: "official",
      accent: "#3b82f6",
      badge: "OFFICIAL RLCS CIRCUIT",
      h1: `🏆 ${ev.title}`,
      h2: `${ev.tier === "S" ? "All regions" : ev.region} · ${modeStr} Championship Series`,
      lead: ev.tier==="S" || ev.kind === "lcq" ? "Qualified teams only · check the points tables in Cups." : "Open registration · confirm your roster before kickoff.",
      bullets: [
        `**Format:** ${modeStr} · Best of ${ev.bestOf} · ${ev.stages.join(" → ")}`,
        ev.prize ? `**First place:** **${prizeStr}**${ev.mode === 3 && ev.kind !== "worlds" ? " + RLCS points" : ""}` : "**At stake:** a place at the World Championship",
        `**Check-In:** Opens 45 minutes before start in #brackets`,
      ],
      footer: `*Head to the official RLCS Discord server to verify roster eligibility.*`,
    };
  }
  if (ev.ewc) {
    return {
      variant: "ewc",
      accent: "#f2cf83",
      badge: "ESPORTS WORLD CUP",
      h1: `👑 ${ev.title}`,
      h2: `Global Road to Riyadh · ${ev.region} Bracket`,
      lead: `**${ev.title}** kicks off soon! The best teams fight for ${ev.prize ? `**${prizeStr}**` : "a place in the finals"}.`,
      bullets: [
        `**Format:** ${modeStr} · Bo${ev.bestOf} (${ev.stages.join(" → ")})`,
        `**Broadcast:** Featured matches streamed live on Twitch & YouTube`,
      ],
      footer: `*Check #registration inside the server for full rulebook.*`,
    };
  }
  if (ev.tier === "G") {
    const styles = [
      {
        variant: "fastcup",
        accent: "#2dd4bf",
        badge: "OPEN CIRCUIT",
        h1: `⚡ ${ev.title} IS LIVE FOR SIGNUPS!`,
        h2: `${modeStr} · ${prizeStr} Prize · ${ev.filter || "Open Entry"}`,
        lead: ev.mode === 1
          ? `Think your 1s mechanics are different? **No team needed** — lock in solo for **${ev.title}** and prove it in a clean Bo${ev.bestOf} bracket!`
          : ev.mode === 2
            ? `Grab your duo and jump into **${ev.title}**! Fast check-in, zero ego, pure **${modeStr}** action for **${prizeStr}**.`
            : `Bring your 3-man stack for **${ev.title}**! Open to everybody, cash on the line, and scouts lurk these brackets every weekend 👀`,
        bullets: [
          `**Mode:** ${modeStr} · Bo${ev.bestOf} (${ev.stages.join(" → ")})`,
          `**Eligibility:** *${ev.filter || "Open to all ranks"}*`,
          `**Payout:** Instant Discord payout (**${prizeStr}**)`,
        ],
        footer: `*Join the server below & drop your roster in #registration!*`,
      },
      {
        variant: "community",
        accent: "#60a5fa",
        badge: "COMMUNITY SERIES",
        h1: `🔥 Signups Open — ${ev.title}`,
        h2: `${ev.region} ${modeStr} Bracket · Bo${ev.bestOf}`,
        lead: `Another week, another stacked **${ev.name}** bracket! Whether you're chasing your first prize money or warming up for D-Tier, **${prizeStr}** is up for grabs.`,
        bullets: [
          `**Bracket:** ${ev.stages.join(" → ")}`,
          `**Entry Rule:** ${ev.filter || "Open Entry"} · **${modeStr}**`,
        ],
        footer: `*Admins online in #general if you need a seed check.*`,
      },
    ];
    return styles[Math.floor(rand() * styles.length)];
  }
  // D-Tier, C-Tier, B-Tier Liquipedia bulletins
  const tierColors = { D: "#60a5fa", C: "#c084fc", B: "#fb923c" };
  return {
    variant: "esports",
    accent: tierColors[ev.tier] || "#60a5fa",
    badge: `LIQUIPEDIA ${ev.tier}-TIER`,
    h1: `🎯 ${ev.title}`,
    h2: `${ev.region} ${ev.tier}-Tier Event · ${prizeStr} Prize Pool`,
    lead: `Official **${ev.tier}-Tier** Liquipedia-tracked event! Performing deep here unlocks official **Evaluated Ratings**, Liquipedia pages, and direct scout attention.`,
    bullets: [
      `**Format:** ${modeStr} · Best of ${ev.bestOf} · ${ev.stages.join(" → ")}`,
      `**Filter:** **${ev.filter || "Open"}** · Region: **${ev.region}**`,
      `**Prize Pool:** **${prizeStr}**`,
    ],
    footer: `*Server invites require ${ev.tier === "D" ? "a formed stack/team" : ev.tier === "C" ? "D-Tier Recognition" : "C-Tier Recognition"}.*`,
  };
}

/** how long the series of a cup outside the RLCS are: what the player chose (r.lengths, main.js), else Bo3 in the
 *  Community Tournaments and Bo5 above. The RLCS and the EWC have the career's series length (circuit.js) */
const lengthOf = (r, tier) => r.lengths?.cup || (tier === "G" ? 3 : 5);
/** a new choice reaches the cups you are entered in: from the next series on, the one under way ends as it began */
function applyLengths(r) {
  for (const en of Object.values(r.entries || {})) {
    const e = en.event;
    if (!e || e.kind || en.status === "done") continue;
    const bo = lengthOf(r, e.tier);
    if (en.fixtureId != null || en.resume?.homeWins || en.resume?.awayWins) en.bestOf ||= e.bestOf;
    else en.bestOf = bo;
    e.bestOf = bo;
  }
}

function generateCalendar(r, date) {
  const region = String(r.region || "EU").toUpperCase();
  const curWeek = Math.max(0, Math.floor(daysBetween(r.since, date) / 7));
  const events = [];
  const seenIds = new Set();

  const subRegions = SUB_REGIONS[region] || [region];
  const gFilters = ["Open", "D1–C1", "C2–GC2", "Orgless", "U18", "U19", "U20", "U21", "Collegiate", ...subRegions];

  const g1v1Pool = [
    { name: "Solo Fastcup 1v1", style: "shortSeasonHash", mode: 1, prize: 40, multiStage: false },
    { name: "Midnight 1v1 Showdown", style: "shortSeasonStage", mode: 1, prize: 60, multiStage: false },
    { name: "Underground 1s Gauntlet", style: "dashSeasonHash", mode: 1, prize: 75, multiStage: false },
    { name: "Sunday 1s Blitz", style: "shortSeasonHash", mode: 1, prize: 50, multiStage: false },
    { name: "Freeplay Heroes 1v1", style: "shortSeasonStage", mode: 1, prize: 45, multiStage: false },
  ];
  const g2v2Pool = [
    { name: "Community 2v2 Clash", style: "dashSeasonHash", mode: 2, prize: 80, multiStage: false },
    { name: "Doubles Fastcup", style: "shortSeasonHash", mode: 2, prize: 100, multiStage: false },
    { name: "Weekend 2v2 Open", style: "shortSeasonStage", mode: 2, prize: 120, multiStage: false },
    { name: "Late Night 2s Cup", style: "shortSeasonHash", mode: 2, prize: 70, multiStage: false },
    { name: "Open Bracket Rumble 2v2", style: "dashSeasonHash", mode: 2, prize: 90, multiStage: false },
  ];
  const g3v3Pool = [
    { name: "Friday Night Fastcup", style: "shortSeasonStage", mode: 3, prize: 60, multiStage: false },
    { name: "Discord Cash Cup", style: "shortSeasonHash", mode: 3, prize: 90, multiStage: false },
    { name: "Challengermode Open", style: "seasonStage", mode: 3, prize: 150, multiStage: true },
    { name: "Youth & Collegiate Cup", style: "shortSeasonStage", mode: 3, prize: 120, multiStage: true },
    { name: "Rookies Open 3v3", style: "shortSeasonHash", mode: 3, prize: 50, multiStage: false },
    { name: "Weekend Grind 3v3", style: "shortSeasonStage", mode: 3, prize: 80, multiStage: false },
    { name: "Amateur Arena Cup", style: "seasonStage", mode: 3, prize: 110, multiStage: true },
    { name: "BoostHub Open Weekly", style: "shortSeasonHash", mode: 3, prize: 100, multiStage: false },
  ];

  const pickCatalog = (tier, idx) => {
    const all = SERIES_BY_TIER[tier] || [];
    const regional = all.filter((s) => s.region === region || s.region === "INT");
    const list = regional.length ? regional : all;
    return list[idx % list.length];
  };

  // Look ahead 4 weeks so announcements trickle in gradually 3–28 days BEFORE start!
  for (let wk = Math.max(0,curWeek-1); wk <= curWeek + 4; wk++) {
    const w = wk % 52;
    const season = 1 + Math.floor(wk / 52);
    const weekStart = addDays(r.since, wk * 7);
    const density = ["EU", "NA"].includes(region) ? 4 : ["SAM", "MENA"].includes(region) ? 3 : 2 + (w % 3 === 0 ? 1 : 0);

    const pushEvent = (base, dayOffset, edition, announceLeadDays = 7) => {
      const start = addDays(weekStart, dayOffset);
      const rawAnnounce = addDays(start, -announceLeadDays);
      const announceDate = rawAnnounce < r.since ? r.since : rawAnnounce;
      if (announceDate > date) return;

      const live = r.series?.[base.name];
      if (live?.inactive) return;
      const tier = live?.tier || base.tier;
      const tierIdx=TIERS.indexOf(tier);
      const prize = live?.prize ?? base.prize ?? [75, 450, 2000, 10000, 50000, 250000][tierIdx];
      const multi = base.multiStage ?? (tierIdx >= 1 || (tierIdx === 0 && edition % 2 === 0));
      const mainBracket = ["Round of 16", "Quarterfinals", "Semifinals", "Grand Final"];
      const stages = multi ? ["Open Qualifiers", ...mainBracket] : mainBracket;
      const end = addDays(start, stages.length >= 5 ? 3 : stages.length >= 4 ? 2 : 1);
      if (end < date) return;
      const id = `${region}:${wk}:${dayOffset}:${base.name}:${base.mode}`;
      if (r.completed?.[id] || seenIds.has(id)) return;
      seenIds.add(id);

      const ev = {
        id,
        season,
        name: base.name,
        title: formatSeriesTitle(base.name, season, edition, base.style),
        tier,
        category: tier,
        mode: base.mode || 3,
        region,
        prize,
        filter: base.filter || "Open",
        announceDate,
        start,
        end,
        stages,
        bestOf: lengthOf(r, tier),
        official: false,
        ewc: false,
        url: base.url || null,
      };
      ev.logo = eventLogoSpec(ev);
      ev.announcement = buildAnnouncementMeta(ev);
      events.push(ev);
    };

    // Constant Community Tournament ecosystem: weekly 1v1, 2v2, AND 3v3 cups (including dedicated D1-C1 capped cups!)
    const g1 = g1v1Pool[w % g1v1Pool.length];
    pushEvent({ ...g1, tier: "G", filter: w % 3 === 0 ? "Open" : gFilters[w % gFilters.length] }, 2, 1 + Math.floor(w / g1v1Pool.length), 9);
    pushEvent({ name: "Diamond–Champ 1v1 Cup", style: "shortSeasonHash", mode: 1, prize: 35, multiStage: w % 2 === 1, tier: "G", filter: "D1–C1" }, 3, 1 + wk, 9);

    const g2 = g2v2Pool[w % g2v2Pool.length];
    pushEvent({ ...g2, tier: "G", filter: w % 2 === 0 ? "Open" : gFilters[(w + 2) % gFilters.length] }, 4, 1 + Math.floor(w / g2v2Pool.length), 11);
    pushEvent({ name: "Diamond–Champ 2v2 Open", style: "shortSeasonHash", mode: 2, prize: 65, multiStage: w % 2 === 0, tier: "G", filter: "D1–C1" }, 5, 1 + wk, 11);

    const g3 = g3v3Pool[w % g3v3Pool.length];
    const g3Filter = g3.name.includes("Youth") ? (w % 2 ? "U18" : "Collegiate") : gFilters[(w + 4) % gFilters.length];
    pushEvent({ ...g3, tier: "G", filter: g3Filter }, 6, 1 + Math.floor(w / g3v3Pool.length), 12);
    pushEvent({ name: "Diamond–Champ 3v3 Cup", style: "shortSeasonStage", mode: 3, prize: 90, multiStage: w % 2 === 1, tier: "G", filter: "D1–C1" }, 1, 1 + wk, 12);

    // Real Liquipedia D-Tier (announced 10–14 days ahead, staggered every 2 weeks)
    const rot = w % 4;
    if (w % 2 === 0) {
      const dSeries = pickCatalog("D", Math.floor(w / 2));
      if (dSeries) {
        const rotateD = /Redirect/i.test(dSeries.name) && rot < 3;
        const dMode = rotateD ? rot + 1 : dSeries.mode;
        const dName = rotateD ? dSeries.name.replace(/\dv\d/, `${dMode}v${dMode}`) : dSeries.name;
        pushEvent({ ...dSeries, name: dName, mode: dMode, filter: w % 4 === 0 ? "Orgless" : "Open" }, 5, 1 + Math.floor(w / 2), 12);
      }
    }

    // Real Liquipedia C-Tier (announced 14 days ahead)
    if (density >= 3 && w % 2 === 1) {
      const cSeries = pickCatalog("C", Math.floor(w / 2));
      if (cSeries) pushEvent(cSeries, 5, 1 + Math.floor(w / 4), 16);
    }

    // Real Liquipedia B-Tier (announced 21 days ahead)
    if ((density >= 4 || (density === 3 && w % 2 === 0)) && w % 3 === 1) {
      const bSeries = pickCatalog("B", Math.floor(w / 3));
      if (bSeries) pushEvent(bSeries, 6, 1 + Math.floor(w / 6), 21);
    }
  }

  // the RLCS and EWC season, on its own dates: announced four weeks ahead
  for (const cup of Circuit.scheduled(r, date)) {
    const announced = addDays(cup.start, -28);
    if (announced > date || cup.end < date || seenIds.has(cup.id)) continue;
    seenIds.add(cup.id);
    const ev = { ...cup, category: cup.ewc ? "EWC" : "RLCS", filter: "Open", announceDate: announced < r.since ? r.since : announced, official: true, url: null };
    ev.logo = eventLogoSpec(ev);
    ev.announcement = buildAnnouncementMeta(ev);
    events.push(ev);
  }

  for(const en of Object.values(r.entries||{})) {
    if(en.event && (en.event.end>=date || en.resume || en.fixtureId!=null) && !seenIds.has(en.event.id)) events.push(en.event);
  }
  events.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  // a signed pro does not get the invitations of the open circuit any more; what he is entered in stays
  if (r.proGraduated && r.club) return events.filter((e) => !["G", "D"].includes(e.tier) || r.entries?.[e.id]);
  return events;
}

function checkEligibility(r, e) {
  if (!e) return "Unavailable";
  if(require("./career").closed(r,e)) return "Completed";
  // a club plays the RLCS and the EWC in the career's own season, with you in its line-up
  if (r.club && e.kind && e.mode === 3) return "Your club plays this event in its own season";
  // the draw is made on the first day: whoever is not entered by then watches
  if (r.day && r.day > e.start && !r.entries?.[e.id]) return "Entries closed on " + e.start;
  const hasTeam = Boolean(r.club);
  const stackFull = hasTeam || (r.stack && r.stack.length + 1 >= (e.mode || 3));
  if (e.mode > 1 && !stackFull) return `Need ${e.mode} players in stack (${(r.stack?.length || 0) + 1}/${e.mode})`;
  if (e.tier === "C" && !(r.standing?.level>=4) && !hasTeam && (r.bestTierIdx || 0) < 1) return "Play a D-Tier event first";
  if (e.tier === "B" && !(r.standing?.level>=5) && !hasTeam && (r.bestTierIdx || 0) < 2) return "Play a C-Tier event first";
  if (e.kind) return Circuit.qualified(r, e);

  const f = e.filter || "Open";
  if (f === "Orgless" && (hasTeam || r.orgSigned)) return "Orgless stacks only";
  if (f === "D1–C1") {
    const mode = Number(e.mode) || 3;
    const m = mode === 1 ? (r.mmr1 || 0) : mode === 2 ? (r.mmr2 || r.mmr || 0) : (r.mmr3 || r.mmr || 0);
    const [lo, hi] = mode === 1 ? [810, 1049] : [835, 1194];
    if (m < lo || m > hi) return "D1–C1 MMR cap only";
  }
  if (f === "C2–GC2") {
    const mode = Number(e.mode) || 3;
    const m = mode === 1 ? (r.mmr1 || 0) : mode === 2 ? (r.mmr2 || r.mmr || 0) : (r.mmr3 || r.mmr || 0);
    const [lo, hi] = mode === 1 ? [1050, 1289] : [1195, 1714];
    if (m < lo || m > hi) return "C2–GC2 MMR cap only";
  }
  if (/^U\d+$/.test(f) && (r.age || 15) >= Number(f.slice(1))) return `${f} age limit`;
  if (f === "Collegiate" && !r.student) return "Collegiate players only";
  const subs = SUB_REGIONS[r.region] || [];
  if (subs.includes(f) && r.subRegion && r.subRegion !== f) return `${f} sub-region only`;
  return "";
}

/** events an official team is entered for without asking: the RLCS/EWC Opens, and the finals it has qualified for */
function autoEvent(r, e) {
  if (r.club && e.kind && e.mode === 3) return false;
  return e.tier === "S" || (e.tier === "A" && Boolean(r.club || r.officialTeam));
}

/**
 * Where the user stands with an event, from what is really there (never from a flag alone):
 *   done     played, or withdrawn
 *   entered  an entry exists; auto: the team was entered by itself; blocked: why it cannot play right now
 *   refused  the automatic entry was tried and did not go through; why
 *   blocked  not eligible; why
 *   open     can be entered
 */
/** the cup you are entered in that starts on the same day: the player can only be at one of them */
function sameStart(r, e) {
  const x = Object.values(r.entries || {}).find((en) => en.event.start === e.start && en.event.id !== e.id);
  return x ? `Starts on the same day as ${x.event.title}. Withdraw there first.` : "";
}
function entryState(r, e) {
  if (require("./career").closed(r, e)) return { code: "done", why: "" };
  const err = checkEligibility(r, e);
  const entry = r.entries?.[e.id];
  if (entry) return { code: "entered", auto: Boolean(entry.auto), why: err };
  if (err) return { code: "blocked", why: err };
  const refused = autoEvent(r, e) ? r.autoRefused?.[e.id] : null;
  if (refused) return { code: "refused", why: refused.why, date: refused.date };
  const taken = sameStart(r, e);
  if (taken) return { code: "blocked", why: taken };
  return { code: "open", why: "" };
}

/** the same as one line (Discord's #registration and the scoreboard texts read it) */
function eventStatus(r, e) {
  const s = entryState(r, e);
  if (s.code === "done") return "Completed";
  if (s.code === "entered") return s.why || (s.auto ? "Automatically Registered" : "Registered");
  if (s.code === "refused") return "Not entered: " + s.why;
  return s.why;
}

// ------------------------------------------------------------------ 600-Team Hybrid Living World

/** the names a region's generated teams must not take: its clubs and every imported team */
let imported = null;
function takenNames(clubs, names = []) {
  imported ||= Object.values(require("./extended-pool").loadDb().regions || {}).flatMap((l) => l.map((t) => t.n.toLowerCase()));
  return new Set([...imported, ...clubs.map((c) => c.name.toLowerCase()), ...names.map((n) => n.toLowerCase())]);
}
/** a name nobody in `used` has; walks through all pairs from a seeded start, so it always ends */
function freeName(used, left, right, seed) {
  const size = left.length * right.length, start = Math.floor(seeded(seed)() * size);
  for (let k = 0; k < size; k++) {
    const at = (start + k * 101) % size, n = `${left[at % left.length]} ${right[Math.floor(at / left.length)]}`;
    if (!used.has(n.toLowerCase())) return used.add(n.toLowerCase()), n;
  }
  return `${left[start % left.length]} ${right[0]}`;
}

/** what a club is worth today: the third best of its players, as in seedRegion */
function clubBars(teams, players) {
  const byId = new Map((players || []).map((p) => [p.id, p.rating]));
  return new Map((teams || []).filter(Boolean).map((t) => {
    const best = (t.playerIds || []).map((id) => byId.get(id)).filter(Number.isFinite).sort((a, b) => b - a);
    return [t.id, best[2] || best[0] || 65];
  }));
}

function seedRegion(teams, players, region) {
  const byId = new Map((players || []).map((p) => [p.id, p]));
  const realClubs = (teams || [])
    .filter((t) => t && !t.rlcFreeAgent && !t.national && !t.duelSide && String(t.region || "").toUpperCase() === region)
    .map((t) => {
      const ratings = (t.playerIds || [])
        .map((id) => byId.get(id)?.rating)
        .filter(Number.isFinite)
        .sort((a, b) => b - a);
      return { id: t.id, name: t.name, bar: ratings[2] || ratings[0] || 65 };
    })
    .sort((a, b) => b.bar - a.bar)
    .slice(0, 128);

  const rand = seeded(`world600:${region}`);
  const used = takenNames(realClubs);
  // Each slot: [mmr, lossStreak, matured(0/1), cooldownWeeks, chemistry]
  const slots = [];
  const names = [];
  for (let i = 0; i < 600; i++) {
    if (realClubs[i]) {
      slots.push([Math.round(realClubs[i].bar * 25.5), 0, 1, 0, 65]);
      names.push(realClubs[i].name);
    } else {
      const n = freeName(used, JOKE_LEFT, JOKE_RIGHT, `joke:${region}:${i}`);
      const mmr = Math.round(1150 + rand() * 540);
      slots.push([mmr, 0, 0, 0, Math.floor(rand() * 35)]);
      names.push(n);
    }
  }
  return { clubs: realClubs, slots, names, season: 0, breakouts: 0, quota: 4, fullSimulated: 0 };
}

function tickWorld(r, state, announce) {
  const week = Math.max(0, Math.floor(daysBetween(r.since, r.day) / 7));
  if (r.worldWeek === week) return;
  r.worldWeek = week;
  const season = 1 + Math.floor(week / 52);
  r.world ||= {};
  const bars = clubBars(state.teams, state.players);

  for (const region of REGIONS) {
    const isHome = region === String(r.region || "EU").toUpperCase();
    const w = (r.world[region] ||= seedRegion(state.teams, state.players, region));
    const rand = seeded(`tick:${region}:${r.since}:${week}`);
    if (w.season !== season) {
      w.season = season;
      w.breakouts = 0;
      w.quota = 3 + Math.floor(rand() * 4); // 3..6 Cinderellas per season
    }

    const candidates = [];
    let fullCount = 0;
    const used = takenNames(w.clubs, w.names.concat((r.world.extendedTeams || []).map((t) => t.signedOrg).filter(Boolean)));

    for (let i = 0; i < w.slots.length; i++) {
      const slot = w.slots[i];
      const isReal = i < w.clubs.length;
      // Hybrid LOD: 100% full sim in home region; abroad Top 128 real + 72 rising full sim, lower 400 lightweight
      if (!isHome && i >= 200 && !slot[2]) {
        slot[0] = Math.max(1000, Math.min(2400, slot[0] + Math.floor(rand() * 19) - 9));
        if (slot[0] >= 1680) candidates.push(i);
        continue;
      }
      fullCount++;
      if (slot[3] > 0) {
        slot[3]--;
        continue;
      }
      const winProb = Math.min(0.82, Math.max(0.2, 0.44 + (slot[0] - 1450) / 2200 + slot[4] / 600));
      const won = rand() < winProb;
      // a club swings around what its players are worth today; without that pull every club ends at the cap
      const pull = isReal && bars.get(w.clubs[i].id) ? (bars.get(w.clubs[i].id) * 25.5 - slot[0]) * 0.12 : 0;
      slot[0] = Math.round(Math.max(950, Math.min(2550, slot[0] + (isReal ? (won ? 12 : -12) : won ? 14 : -10) + pull)));
      slot[4] = Math.max(0, Math.min(100, slot[4] + (won ? 3 : -2)));
      slot[1] = won ? 0 : slot[1] + 1;

      if (isReal) continue;
      // Natural disband after 3–4 consecutive round-1 exits
      if (slot[1] >= (slot[2] ? 4 : 3)) {
        if (isHome && slot[2] && rand() < 0.35) {
          announce("lft", `${w.names[i]} just disbanded after rough quals, ex-players lf2 rn`);
        }
        w.names[i] = freeName(used, JOKE_LEFT, JOKE_RIGHT, `joke:${region}:new:${week}:${i}`);
        slot[0] = 1280 + Math.floor(rand() * 220);
        slot[1] = 0;
        slot[2] = 0;
        slot[3] = 2;
        slot[4] = 10;
      } else if (!slot[2] && won && slot[0] >= 1580) {
        candidates.push(i);
      }
    }
    w.fullSimulated = fullCount;

    // Controlled Cinderella promotion & maturation (rebrand from joke stack -> serious roster)
    const targetBreakouts = Math.ceil((w.quota * ((week % 52) + 1)) / 52);
    candidates.sort((a, b) => w.slots[b][0] - w.slots[a][0]);
    while (candidates.length && w.breakouts < targetBreakouts) {
      const idx = candidates.shift();
      const oldName = w.names[idx];
      const newName = freeName(used, SERIOUS_LEFT, SERIOUS_RIGHT, `serious:${region}:${season}:${idx}`);
      w.names[idx] = newName;
      w.slots[idx][2] = 1;
      w.slots[idx][0] += Math.round(140 + rand() * 90);
      w.breakouts++;
      if (isHome) {
        announce("general", `wait ${newName} is literally former meme stack "${oldName}"?? they picked up a cracked third and made d-tier`);
      }
    }

    // Cinderella Top-16 RLCS News Feature
  }
}

function growSeries(r, e, won) {
  if (!e || !"GDC".includes(e.tier)) return null;
  r.series ||= {};
  const s = (r.series[e.name] ||= { tier: e.tier, prize: e.prize, momentum: 0, lastWeek: 0 });
  s.lastWeek = r.worldWeek || 0;
  if(s.lastId===e.id) return null;
  s.lastId=e.id;
  s.momentum += won ? 2 : 0;
  if (s.momentum >= 4 && s.tier !== "C") {
    s.tier = s.tier === "G" ? "D" : "C";
    s.prize = s.tier === "D" ? Math.max(400, s.prize * 4) : Math.max(2000, s.prize * 3);
    s.momentum = 0;
    return `${e.name} has expanded to ${s.tier}-Tier with a $${s.prize.toLocaleString("en")} prize pool!`;
  }
  return null;
}

function pickOpponent(r, e, roundIdx = 0) {
  const rand = seeded(`${r.since}:${e.id}:${roundIdx}:${r.day}`);
  const tierIdx = Math.max(0, TIERS.indexOf(e.tier));
  const isSolo = Number(e.mode) === 1;
  const isD1C1 = e.filter === "D1–C1";
  const isCap = e.filter === "C2–GC2" || isD1C1;
  const darkHorse = tierIdx < 3 && !isCap && rand() < 0.1; // 10% Dark Horse outlier stack
  // Realistic RLCS Open Qualifier scaling (600 teams -> Top 128 -> Top 16 Swiss -> Main Event Playoffs)
  let targetMmr;
  if (isSolo) {
    if (e.tier === "A") {
      targetMmr = [1420, 1520, 1620, 1700][Math.min(3, roundIdx)] || 1680;
    } else if (e.tier === "S") {
      targetMmr = [1660, 1720, 1760, 1800][Math.min(3, roundIdx)] || 1760;
    } else {
      targetMmr = [1120, 1240, 1340, 1460, 1620, 1720][tierIdx] + roundIdx * 24 + (darkHorse ? 85 : 0);
    }
    if (isD1C1) targetMmr = Math.max(825, Math.min(1040, 910 + roundIdx * 30));
    else if (isCap) targetMmr = Math.max(1065, Math.min(1275, targetMmr));
  } else {
    if (e.tier === "A") {
      targetMmr = [1760, 1980, 2150, 2280][Math.min(3, roundIdx)] || 2280;
    } else if (e.tier === "S") {
      targetMmr = [2240, 2300, 2350, 2400][Math.min(3, roundIdx)] || 2360;
    } else {
      targetMmr = [1420, 1660, 1860, 2020, 2180, 2340][tierIdx] + roundIdx * 45 + (darkHorse ? 260 : 0);
    }
    if (isD1C1) targetMmr = Math.max(855, Math.min(1185, 975 + roundIdx * 45));
    else if (isCap) targetMmr = Math.max(1215, Math.min(1700, targetMmr));
  }
  const regLow = String(r.region || "EU").toLowerCase();

  // 1v1 solo opponent: pick an individual player with 1v1 MMR, never a 3v3 team
  if (isSolo) {
    const extPlayers = (r.world?.extendedTeams || [])
      .filter((t) => t && t.region === regLow)
      .flatMap((t) => (Array.isArray(t.players) ? t.players : []))
      .filter((p) => p && p.name && p.name !== r.name);
    const soloMmr = (m) => Math.round(900 + Math.max(0, (Number(m) || 1450) - 1050) * 0.62);
    const chosen = extPlayers.length ? extPlayers[Math.floor(rand() * extPlayers.length)] : null;
    const rawMmr = chosen ? Math.round((targetMmr * 2 + soloMmr(chosen.mmr)) / 3) : targetMmr;
    const mmr = isCap ? Math.max(1055, Math.min(1285, rawMmr)) : rawMmr;
    const pName = chosen ? chosen.name : `${String(r.region || "EU").toLowerCase()}_1s_${10 + Math.floor(rand() * 89)}`;
    const peakMmr = mmr + 40 + Math.floor(rand() * 35);
    return {
      name: pName,
      mmr,
      peakMmr,
      solo: true,
      darkHorse,
      org: false,
      orgless: true,
      clubId: null,
      roster: [{ name: pName, mmr, peakMmr, portraitFile: chosen?.portraitFile || null }],
    };
  }

  // Prefer real deduplicated 100-team regional rosters (Modifier Top 64 + slipz-extendedplus #65-#100) for D/C/B-Tier & high G-Tier!
  const extTeams = (r.world?.extendedTeams || []).filter((t) => t && t.region === regLow && t.name !== r.club && t.name !== r.teamName);
  if (extTeams.length && (tierIdx >= 1 || rand() < 0.45)) {
    const near = extTeams.filter((t) => Math.abs((t.mmr || 1650) - targetMmr) <= 210 && (!isCap || ((t.mmr || 1650) >= 1195 && (t.mmr || 1650) <= 1714)));
    const src = near.length ? near : extTeams;
    const t = src[Math.floor(rand() * src.length)];
    if (t) {
      const mmr = isCap ? Math.max(1205, Math.min(1710, Math.round((targetMmr + (t.mmr || targetMmr)) / 2))) : Math.round((targetMmr + (t.mmr || targetMmr)) / 2);
      return {
        name: t.name,
        tag: t.tag,
        mmr,
        darkHorse,
        org: !t.orgless,
        orgless: Boolean(t.orgless),
        clubId: null,
        roster: Array.isArray(t.players) ? t.players : null,
      };
    }
  }

  const w = r.world?.[String(r.region || "EU").toUpperCase()];
  if (!w) {
    return { name: darkHorse ? seriousTeamName(e.id) : jokeTeamName(e.id), mmr: targetMmr, darkHorse, org: tierIdx >= 3, clubId: null };
  }
  const pool = [];
  for (let i = 0; i < w.slots.length; i++) {
    if (w.slots[i][3] > 0) continue;
    if (w.clubs[i]?.name === r.club) continue;
    if (isCap && (w.slots[i][0] < 1195 || w.slots[i][0] > 1714)) continue;
    if (Math.abs(w.slots[i][0] - targetMmr) <= 180) pool.push(i);
  }
  const idx = pool.length ? pool[Math.floor(rand() * pool.length)] : Math.floor(rand() * Math.min(128, w.slots.length));
  const club = w.clubs[idx] || null;
  const rawMmr = Math.round((targetMmr * 2 + (w.slots[idx]?.[0] || targetMmr)) / 3);
  return {
    name: w.names[idx] || (club ? club.name : jokeTeamName(e.id)),
    mmr: isCap ? Math.max(1205, Math.min(1710, rawMmr)) : rawMmr,
    darkHorse,
    org: Boolean(club),
    orgless: !club,
    clubId: club ? club.id : null,
  };
}

module.exports = {
  REGIONS,
  TIERS,
  SUB_REGIONS,
  jokeTeamName,
  seriousTeamName,
  suggestStackNames,
  makeCrest,
  eventLogoSpec,
  formatSeriesTitle,
  generateCalendar,
  applyLengths,
  checkEligibility,
  eventStatus,
  entryState,
  sameStart,
  autoEvent,
  seedRegion,
  tickWorld,
  growSeries,
  pickOpponent,
};
