"use strict";

/**
 * Road to Pro 2.0 — Authentic Multi-Server Discord Engine (v2.2).
 *
 * - 1,650+ living community members on BoostHub RL (ALL global pros + subs + ALL Diamond I+ ranked randoms +
 *   realistic SSL/GC/Champ/Diamond community pool).
 * - Tournament servers reuse BoostHub/RLCS players matching that tournament's tier & region (zero pros in G-Tier!).
 * - Zero fake tags on solo Free Agents: tags ONLY appear for real orgs (M8, KC, VIT...) or formed 3-man stacks,
 *   and Profile Popouts list the full stack/team roster with each teammate's Rank, Division & MMR!
 * - Mode-specific MMR breakdown (1v1 / 2v2 / 3v3 + Peak MMR & Peak Mode) on every member.
 * - Per-channel unread tracking (`r.unreadCh`) so channel badges, server badges, and top tab badges ALWAYS match 100%!
 * - Toned `#general` quick-post presets & tailored DM icebreaker templates.
 * - 1v1 G-Tier post-match opponent DM discovery (rare & realistic in Realistic Grind).
 * - Never posts `#general` gossip as "BoostHub" — always picks a real community member!
 */

const { seeded, addDays } = require("./logic");
const World = require("./world");
const Standing = require("./standing");
const SixMans = require("./sixmans");
const Dialogue = require("./dialogue");
const Talk = require("./talk");
const Handles = require("./handles");
const Recruit = require("./recruit");
const Life = require("./life");

const ARCHETYPES = ["quiet", "mechanical", "captain", "clout", "loyal"];
const ARCHETYPE_INFO = {
  quiet: { label: "The Quiet Grinder", note: "Steady +2 div gem, builds chemistry fast and stays calm." },
  mechanical: { label: "The Mechanical Demon", note: "Carries lobbies solo, high peak skill, tilt-prone after losses." },
  captain: { label: "The Captain / IGL", note: "Organizes scrims & cups and gives a tournament consistency edge." },
  clout: { label: "The Clout Chaser", note: "Boosts team buzz in #general, quick to jump at higher offers." },
  loyal: { label: "The Loyal Day-One", note: "May fall behind your MMR later, anchors team morale." },
};

const LFT_TEMPLATES = [
  { id: "lf1_2s", label: "LF1 · 2v2 Ranked", build: (r) => `lf1 for 2s ranked rn (${rankFull(r.mmr2 || r.mmr, 2)}, ${r.mmr2 || r.mmr || 1450} mmr) · chill comms, tryna streak up` },
  { id: "lf2_3s", label: "LF2 · 3v3 Ranked", build: (r) => `lf2 for 3s ranked (${rankFull(r.mmr3 || r.mmr, 3)}, ${r.mmr3 || r.mmr || 1450} mmr) · no tilters, dm me` },
  { id: "fastcup", label: "LFT · Fastcups / Community", build: (r) => `lft ${rankShort(r.mmr)} ${r.region.toLowerCase()} (${r.mmr || 1450} mmr, ${r.age || 15}yo) · lf chill non-toxic 3s stack for fastcups & u18 cups, dms open` },
  { id: "dtier", label: "LFT · D-Tier Quals", build: (r) => `lft ${rankShort(r.mmr)} ${r.region.toLowerCase()} · grinding 6mans rank ${r.six?.rank || "C"}, lf serious 3s roster for redirect & d-tier opens, hmu` },
];

const GENERAL_PRESETS = [
  { id: "chill", tone: "Chill", label: "Chill · Queue Talk", build: (r) => `anyone else getting absolute sweats in ${rankShort(r.mmr)} lobbies today lol` },
  { id: "hype", tone: "Hype", label: "Hype · Bracket Run", build: (r) => `feeling super peaked rn, next ${r.region} cup is ours ngl` },
  { id: "grind", tone: "Grind", label: "Grind · 6Mans / Ranked", build: (r) => `locking in ranked + 6mans rank ${r.six?.rank || "C"} all week, tryna hit ${Math.round(((r.mmr || 1450) + 120) / 10) * 10} mmr` },
  { id: "spicy", tone: "Spicy", label: "Spicy · Hot Take", build: () => `unpopular opinion half the bubble stacks rn would cook bottom top-32 orgs in a bo5` },
  { id: "ggs", tone: "GGs", label: "GGs · Respect", build: () => `ggs to everyone in the bracket today, actually some super fun series` },
];

function dmTemplatesFor(member, r) {
  if (!member) return [];
  if (member.pro) {
    return [
      { id: "respect", label: "GGs / Respect", text: `yo big fan of ur gameplay bro, gl in the next rlcs open` },
      { id: "q2s", label: "Ask to Queue 2s", text: `yo saw u on boosthub rl, ever down to run a few 2s games?` },
      { id: "scrim", label: "Ask for Scrim", text: `hey man we got a ${r.teamName || "3s"} stack grinding quals, down to scrim sometime?` },
    ];
  }
  return [
    { id: "q2s", label: "Queue 2v2 Ranked", text: `yo found u on boosthub rl, down to q some 2s ranked? im ${rankShort(r.mmr2 || r.mmr)} (${r.mmr2 || r.mmr} mmr)` },
    { id: "q3s", label: "Queue 3v3 Ranked", text: `hey man tryna grind 3s ranked around ${r.mmr3 || r.mmr} mmr, u down?` },
    { id: "cup2s", label: "Run a 2v2 Cup", text: `yo there's a 2v2 fastcup coming up, wanna run it together?` },
    { id: "stack", label: "Form 3-Man Stack", text: `yo looking to build a chill 3s stack for community cups & d-tier quals, interested?` },
  ];
}

const { rankInfo, rankShort, rankFull } = require("./ranks");

const KNOWN_ORG_TAGS = {
  "gentle mates": "M8",
  "gentle mates alpine": "M8",
  "karmine corp": "KC",
  "team vitality": "VIT",
  "vitality": "VIT",
  "team bds": "BDS",
  "ninjas in pyjamas": "NIP",
  "geekay esports": "GK",
  "dignitas": "DIG",
  "team liquid": "TL",
  "team falcons": "FLCN",
  "furia esports": "FUR",
  "furia": "FUR",
  "g2 stride": "G2",
  "g2 esports": "G2",
  "spacestation gaming": "SSG",
  "gen.g mobil1 racing": "GEN",
  "gen.g": "GEN",
  "nrg": "NRG",
  "complexity gaming": "COL",
  "shopify rebellion": "SR",
  "twisted minds": "TM",
  "sk gaming": "SK",
  "solary": "SLY",
  "oxygen esports": "OXG",
  "moist esports": "MST",
  "endpoint": "END",
  "suhhh": "SHH",
  "luminosity gaming": "LG",
  "pioneers": "KCP",
  "pwr": "PWR",
  "elevate": "ELV",
  "limitless": "LMT",
  "team secret": "TS",
  "cloud9": "C9",
  "faze clan": "FAZE",
  "wildcard": "WC",
};

function orgTagOf(club, abbrev) {
  if (abbrev && String(abbrev).trim().length >= 2 && String(abbrev).trim().length <= 3) {
    return String(abbrev).trim().toUpperCase();
  }
  if (!club) return null;
  const low = String(club).trim().toLowerCase();
  if (KNOWN_ORG_TAGS[low]) return KNOWN_ORG_TAGS[low];
  for (const [k, v] of Object.entries(KNOWN_ORG_TAGS)) {
    if (low.includes(k)) return v;
  }
  const words = String(club).replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const filtered = words.filter((w) => !/^(team|esports|gaming|club|rl)$/i.test(w));
    const use = filtered.length >= 2 ? filtered : words;
    if (use.length >= 2) return use.map((w) => w[0]).join("").toUpperCase().slice(0, 3);
    return use[0].toUpperCase().slice(0, 3);
  }
  return String(club).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 3);
}

/** Normalize channel key for per-channel unread tracking (fixes #6 & #12!) */
function unreadChannelKey(channel) {
  if (!channel) return "hub:general";
  if (channel.startsWith("@")) return channel;
  if (channel.includes(":")) return channel;
  return `hub:${channel}`;
}

const REACTIONS = ["🔥", "💀", "👀", "🏆", "❤️"];
const GOSSIP_AUTHORS = ["kairo_rl", "vortex_eu", "milo99", "soren", "luka_rl", "nyx_gg", "dex_2s", "teo_rl"];

const FEED_MAX = 320;
/** makes room: the oldest message of the busiest channel goes. What was written to you counts a quarter, or #general would push your team chat out */
function forget(feed) {
  const load = {};
  for (const m of feed) load[m.channel] = (load[m.channel] || 0) + (/^(@|group:)/.test(m.channel) ? 1 : 4);
  const busiest = Object.keys(load).reduce((a, b) => (load[b] > load[a] ? b : a));
  for (let i = feed.length - 1; i >= 0; i--) if (feed[i].channel === busiest) return void feed.splice(i, 1);
}

function post(r, channel, text, from = "BoostHub News", extra = {}) {
  // a friend from co-op speaks for themselves: the scene never writes in their name (`real`: their own line)
  if (r.humans?.length && !extra.real && r.humans.includes(from)) return;
  if (extra.real) extra = { ...extra, real: undefined };
  r.feed ||= [];
  r.unread ||= {};
  r.unreadCh ||= {};
  r.softUnreadCh ||= {};
  const date = extra.date && extra.date <= r.day ? extra.date : r.day;
  // Fix #18: Never post casual #general rumors as "BoostHub" — assign a real community chatter!
  let author = from;
  if (channel === "general" && (!author || author === "BoostHub")) {
    const pick = GOSSIP_AUTHORS[Math.floor(seeded(`ga:${date}:${text.slice(0, 24)}`)() * GOSSIP_AUTHORS.length)];
    author = pick;
  }
  // a number of its own: two posts of the same moment in a full feed had the same id
  r.msgSeq = (Number(r.msgSeq) || 0) + 1;
  r.feed.unshift({ id: `m-${r.msgSeq}-${date}`, channel, text, from: author, ...extra, date });
  while (r.feed.length > FEED_MAX) forget(r.feed);

  if (author !== r.name) {
    const chKey = unreadChannelKey(channel);
    const lowTxt = String(text || "").toLowerCase();
    const meHandle = r.name ? Handles.mentions(lowTxt, Handles.directory([r.name])).some((x) => x.name === String(r.name).toLowerCase()) : false;
    const isDm = channel.startsWith("@");
    const isPing = Boolean(
      isDm ||
        extra.pingUser ||
        extra.everyone ||
        lowTxt.includes("@everyone") ||
        lowTxt.includes("@here") ||
        meHandle
    );
    // Discord-accurate notifications (#3): ONLY DMs, direct @mentions, and @everyone/@here create red badges!
    // Normal #general / #news chatter marks only a subtle unread dot (softUnreadCh) without red pings.
    if (isPing) {
      r.unreadCh[chKey] = (r.unreadCh[chKey] || 0) + 1;
      if (isDm) r.unread[channel] = r.unreadCh[chKey];
    } else {
      r.softUnreadCh[chKey] = true;
    }
  }
}

// Rich community username syllables (generates 1,650+ realistic non-repeating RL tags!)
const PREF = ["ka", "zo", "ri", "vex", "lu", "mi", "dra", "no", "sy", "kai", "ze", "ta", "ro", "fy", "jin", "ak", "el", "ny", "va", "sk", "ly", "ty", "ar", "go", "ix", "pe", "ru", "sha", "mo", "zy", "ha", "be", "lo", "fi", "dex", "nu", "ra", "vo", "ky", "en", "re", "so", "da", "ma", "te", "ne", "vi", "sa", "ko", "ja"];
const MID = ["ro", "x", "n", "k", "v", "s", "l", "m", "z", "t", "r", "d", "p", "c", "f", "g", "h", "b", "w", "y"];
const SUF = ["", "_rl", "rl", "x", "z", "99", "2s", "gg", "tv", "o", "y", "ix", "on", "er", "7", "jr", "fn", "fps", "k", "zz"];
/** what the syllables must never spell (the same check as ranked/world.js) */
const RUDE = /(?<![dg])r[a4]pe(?!x)|raping|n[i1]g(?!h)|f[a4]g|kys|p[e3]d[o0]|cum|nazi|anus|cunt|slut|whore|hitl|kike|coon|chink|t[a4]rd|porn|dick|cock|penis|\bsex/i;
const REG_LIST = ["eu", "na", "sam", "mena", "oce", "apac", "ssa"];

/** Build 2,500+ living Discord member pool (ALL native BoostHub pros + subs + ALL deduplicated 100-team regional pool + ALL Diamond I+ ranked + realistic stacks!) */
function buildMemberPool(r, rankedPool = [], extendedPlayers = []) {
  const homeReg = String(r.region || "EU").toLowerCase();
  const map = new Map();
  const add = (m) => {
    if (!m || !m.name) return;
    const k = m.name.toLowerCase();
    const prev = map.get(k);
    if (!prev || (!prev.playerId && m.playerId) || (m.pro && !prev.pro && !prev.playerId)) {
      map.set(k, { ...(prev || {}), ...m });
    }
  };

  const shapeMember = (raw) => {
    const hasExplicitModes = raw.mmr1 === 0 || raw.mmr2 === 0 || raw.mmr3 === 0;
    const baseBest = Math.round(Number(raw.mmr2 || raw.mmr3 || raw.mmr || raw.mmr1) || 1400);
    const mmr2 = raw.mmr2 === 0 ? 0 : Math.round(Number(raw.mmr2 || raw.mmr) || 1400);
    const mmr3 = raw.mmr3 === 0 ? 0 : Math.round(Number(raw.mmr3 || Math.max(835, (mmr2 || baseBest) - 55)));
    const mmr1 = raw.mmr1 === 0 ? 0 : Math.round(Number(raw.mmr1 || Math.max(680, (mmr2 || baseBest) * 0.68)));
    const mmr = Math.max(mmr2, mmr3, hasExplicitModes ? mmr1 : 0) || baseBest;
    const peakMmr = Math.round(Number(raw.peakMmr) || mmr + Math.round(seeded("pk:" + raw.name)() * 95));
    const peak1 = raw.peak1 != null ? Math.round(Number(raw.peak1)) : mmr1 ? mmr1 + Math.round(seeded("pk1:" + raw.name)() * 65) : 0;
    const peak2 = raw.peak2 != null ? Math.round(Number(raw.peak2)) : mmr2 ? mmr2 + Math.round(seeded("pk2:" + raw.name)() * 85) : 0;
    const peak3 = raw.peak3 != null ? Math.round(Number(raw.peak3)) : mmr3 ? mmr3 + Math.round(seeded("pk3:" + raw.name)() * 75) : 0;
    const peakMode = raw.peakMode || (mmr3 > mmr2 ? "3v3" : "2v2");
    const r2 = rankInfo(mmr2, 2);
    const r3 = rankInfo(mmr3, 3);
    const r1 = rankInfo(mmr1, 1);
    const pri = rankInfo(peakMmr, peakMode === "1v1" ? 1 : 2);
    const clubTag = raw.club ? orgTagOf(raw.club, raw.clubTag) : null;
    const sixRank = raw.sixRank !== undefined ? raw.sixRank : SixMans.sixRankForMember({ name: raw.name, mmr, pro: raw.pro });

    return {
      id: raw.id || `m:${raw.name}`,
      playerId: raw.playerId ?? null,
      portraitFile: raw.portraitFile || null,
      name: raw.name,
      region: String(raw.region || homeReg).toLowerCase(),
      isHomeRegion: raw.isHomeRegion != null ? Boolean(raw.isHomeRegion) : String(raw.region || homeReg).toLowerCase() === homeReg,
      mmr,
      mmr1,
      mmr2,
      mmr3,
      peak1,
      peak2,
      peak3,
      rk1: raw.rk1 || null,
      rk2: raw.rk2 || null,
      rk3: raw.rk3 || null,
      peakMmr,
      peakMode,
      ovr: raw.ovr || null,
      rank1Short: r1.short,
      rank1Full: r1.full,
      rank2Short: r2.short,
      rank2Full: r2.full,
      rank3Short: r3.short,
      rank3Full: r3.full,
      rankShort: r2.short,
      rankFull: r2.full,
      peakRankFull: pri.full,
      sixRank,
      pro: Boolean(raw.pro),
      semi: Boolean(raw.semi) || (!raw.pro && mmr >= 1860),
      club: raw.club || null,
      clubId: raw.clubId ?? null,
      ...(raw.community ? { community: true } : {}),
      clubTag, // Real orgs and extended 100-team rosters get clubTag; solo Free Agents NEVER get random tags!
      orgless: Boolean(raw.orgless),
      extendedTeam: Boolean(raw.extendedTeam),
      stackName: raw.stackName || null,
      stackTag: null,
      teamRoster: null,
      type: raw.type || archetypeFor(raw.name),
      invitingToTeam: Boolean(raw.invitingToTeam),
      status: raw.status || pickStatus(raw.name, Boolean(raw.pro)),
    };
  };

  // 1. User's discovered contacts & stack mates
  for (const c of r.contacts || []) {
    add(shapeMember({ ...c, stackName: r.stack?.includes(c.name) ? r.teamName || "Your Stack" : c.stackName || null }));
  }

  // 2. Real living BoostHub native Ranked ladder pool (ALL global pros + subs + ALL Diamond I+ randoms — ALWAYS wins on collision!)
  for (const p of rankedPool || []) {
    if (!p || !p.name || p.isUser) continue;
    const mmr = Math.round(Number(p.mmr) || 1400);
    if (!p.pro && mmr < 835) continue;
    const shaped = shapeMember(p);
    const key = p.name.toLowerCase();
    const prev = map.get(key);
    if (prev) {
      map.set(key, {
        ...prev,
        ...shaped,
        stackName: prev.stackName || shaped.stackName,
        type: prev.type || shaped.type,
        invitingToTeam: prev.invitingToTeam || shaped.invitingToTeam,
      });
    } else {
      map.set(key, shaped);
    }
  }

  // 3. Deduplicated 100-team regional pool (Modifier Top 64 + slipz-extendedplus #65-#100 across all 7 regions!)
  for (const ep of extendedPlayers || []) {
    if (!ep || !ep.name) continue;
    const known = map.get(ep.name.toLowerCase());
    if (known) {
      // a friend was put into the save as a free agent: he still plays for his imported team
      if (!known.club && known.region === ep.region && !r.stack?.includes(known.name))
        Object.assign(known, { club: ep.club, clubTag: orgTagOf(ep.club, ep.clubTag), orgless: Boolean(ep.orgless), extendedTeam: true, ovr: known.ovr || ep.ovr || null, portraitFile: known.portraitFile || ep.portraitFile || null });
      continue;
    }
    add(shapeMember(ep));
  }

  // 4. Fill remaining grassroots ladder (Diamond I -> GC3) so EVERY 6Mans rank band (especially GC1 1435-1575!) has rich organic spread
  const TARGET_POOL = Math.max(2400, map.size + 420);
  if (map.size < TARGET_POOL) {
    let idx = 0;
    while (map.size < TARGET_POOL && idx < 4500) {
      idx++;
      const rand = seeded(`bhpool:${homeReg}:${r.since || "2026"}:${idx}`); // a stream of its own: a name that is taken moves nobody else
      const a = PREF[Math.floor(rand() * PREF.length)];
      const b = PREF[Math.floor(rand() * PREF.length)];
      const m = rand() < 0.4 ? MID[Math.floor(rand() * MID.length)] : "";
      const s = SUF[Math.floor(rand() * SUF.length)];
      let nm = a + m + b + s;
      if (rand() < 0.35) nm = nm.charAt(0).toUpperCase() + nm.slice(1);
      if (nm.length > 14) nm = nm.slice(0, 14);
      if (map.has(nm.toLowerCase()) || RUDE.test(nm)) continue;

      // Realistic RL player pyramid with healthy GC1 (1435-1574) & GC2 (1575-1714) density for 6Mans Rank C!
      const roll = rand();
      let mmr2;
      if (roll < 0.04) mmr2 = Math.round(1865 + rand() * 320); // SSL / Bubble
      else if (roll < 0.14) mmr2 = Math.round(1715 + rand() * 145); // GC3
      else if (roll < 0.3) mmr2 = Math.round(1575 + rand() * 138); // GC2
      else if (roll < 0.54) mmr2 = Math.round(1435 + rand() * 138); // GC1
      else if (roll < 0.78) mmr2 = Math.round(1075 + rand() * 358); // C1-C3
      else mmr2 = Math.round(835 + rand() * 238); // D1-D3

      const reg = rand() < 0.55 ? homeReg : REG_LIST[Math.floor(rand() * REG_LIST.length)];
      add(
        shapeMember({
          id: `cm:${idx}`,
          name: nm,
          region: reg,
          isHomeRegion: reg === homeReg,
          mmr2,
          mmr3: Math.max(835, mmr2 + Math.round(rand() * 90 - 65)),
          mmr1: Math.max(700, Math.round(mmr2 * (0.64 + rand() * 0.12))),
          pro: false,
          semi: mmr2 >= 1880,
          club: null,
        })
      );
    }
  }

  const all = [...map.values()];

  // 4. Link real club rosters (so clicking any pro shows their real teammates + MMR!)
  const byClub = new Map();
  for (const m of all) {
    if (m.club) {
      if (!byClub.has(m.club)) byClub.set(m.club, []);
      byClub.get(m.club).push(m);
    }
  }
  for (const [clubName, roster] of byClub.entries()) {
    const compact = roster.slice(0, 5).map((p) => ({ name: p.name, mmr: p.mmr2, rankShort: p.rank2Short, rankFull: p.rank2Full }));
    for (const m of roster) m.teamRoster = compact;
  }

  // 5. Group ~30% of free-agent grinders (by similar MMR & region) into REAL 3-man stacks (Fixes #23!)
  // Solo players NOT in a stack keep stackName: null, stackTag: null, teamRoster: null!
  // A trio stays together from day to day (r.trios); it ends when one of them signs, joins you or is gone. A new one
  // takes its place, but never from people who are looking for a team or whom you are talking to.
  const loose = (m) => m && !m.club && !r.stack?.includes(m.name);
  const link = (team, people) => {
    const trio = people.map((p) => ({ name: p.name, mmr: p.mmr2, rankShort: p.rank2Short, rankFull: p.rank2Full }));
    for (const m of people) Object.assign(m, { stackName: team, stackTag: orgTagOf(team, null), teamRoster: trio });
  };
  const began = !r.trios, taken = new Set();
  r.trios = (r.trios || []).filter((x) => {
    const people = x.names.map((n) => map.get(n.toLowerCase()));
    if (!people.every(loose) || people.some((m) => m.region !== people[0].region)) return false;
    link(x.team, people);
    for (const n of x.names) taken.add(n);
    return true;
  });
  const asked = began ? new Set() : new Set([...(r.life?.market || []).map((m) => m.name), ...(r.friends || []), r.life?.tryout?.name, r.life?.reserve?.name]);
  const freeAgents = all.filter((m) => loose(m) && !taken.has(m.name) && !asked.has(m.name))
    .sort((a, b) => (a.region < b.region ? -1 : a.region > b.region ? 1 : b.mmr2 - a.mmr2)); // three people of one region
  const names = new Set([...all.map((m) => m.club), ...r.trios.map((x) => x.team)].filter(Boolean).map((n) => n.toLowerCase()));
  let stackIdx = r.trioNo || 0;
  for (let i = 0; i + 2 < freeAgents.length && (began || r.trios.length < r.trioMax); i += 3) {
    const a = freeAgents[i];
    const b = freeAgents[i + 1];
    const c = freeAgents[i + 2];
    if (seeded(`mkstk:${a.name}`)() > 0.34) continue;
    if (a.region !== c.region || Math.abs(a.mmr2 - c.mmr2) > 160) continue;
    stackIdx++;
    let sName;
    for (let k = 0; k < 20; k++) {
      sName = (a.mmr2 >= 1750 ? World.seriousTeamName : World.jokeTeamName)(`stk:${stackIdx}:${a.name}${k ? ":" + k : ""}`);
      if (!names.has(sName.toLowerCase())) break;
    }
    names.add(sName.toLowerCase());
    r.trios.push({ team: sName, names: [a.name, b.name, c.name] });
    link(sName, [a, b, c]);
  }
  r.trioNo = stackIdx;
  if (began) r.trioMax = r.trios.length;

  // User's own stack roster link
  if (r.stack && r.stack.length) {
    const myMembers = r.stack.map((n) => map.get(n.toLowerCase())).filter(Boolean);
    const myTrio = [
      { name: r.name, mmr: r.mmr2 || r.mmr, rankShort: rankInfo(r.mmr2 || r.mmr, 2).short, rankFull: rankInfo(r.mmr2 || r.mmr, 2).full },
      ...myMembers.map((p) => ({ name: p.name, mmr: p.mmr2, rankShort: p.rank2Short, rankFull: p.rank2Full })),
    ];
    for (const m of myMembers) {
      m.stackName = r.teamName || "Your Stack";
      m.stackTag = r.crest?.tag || (r.teamName ? orgTagOf(r.teamName, null) : null);
      m.teamRoster = myTrio;
    }
  }

  return all.sort((a, b) => Number(b.pro) - Number(a.pro) || (b.mmr || 0) - (a.mmr || 0));
}

/** Reuse BoostHub/RLCS players matching tournament tier & region for tournament servers (#9 & #19) */
function membersForServer(serverId, allMembers = [], events = [], userStack = [], homeRegion = "eu") {
  if (!serverId || serverId === "hub" || serverId === "dm") return allMembers;
  const stackSet = new Set((userStack || []).map((n) => String(n).toLowerCase()));
  const hReg = String(homeRegion || "eu").toLowerCase();
  if (serverId === "rlcs") {
    return allMembers.filter((m) => m.pro || m.semi || m.mmr >= 1750 || stackSet.has(m.name.toLowerCase()));
  }
  const ev = (events || []).find((e) => e && e.name === serverId);
  const tier = ev ? ev.tier : "G";
  const pickSubset = (list, cap) => {
    const out = [];
    for (const m of list) {
      if (stackSet.has(m.name.toLowerCase())) { out.push(m); continue; }
      if (out.length < cap && (seeded(`in:${serverId}:${m.name}`)() < 0.6 || list.length <= cap)) out.push(m);
    }
    return out;
  };
  if (tier === "G") {
    const pool = allMembers.filter((m) => stackSet.has(m.name.toLowerCase()) || (m.region === hReg && !m.pro && !m.semi && m.mmr >= 835 && m.mmr <= 1714));
    return pickSubset(pool, 140);
  }
  if (tier === "D") {
    const pool = allMembers.filter((m) => stackSet.has(m.name.toLowerCase()) || (m.region === hReg && !m.pro && m.mmr >= 1435));
    return pickSubset(pool, 180);
  }
  if (tier === "C") {
    const pool = allMembers.filter((m) => stackSet.has(m.name.toLowerCase()) || (m.region === hReg && (m.semi || (!m.pro && m.mmr >= 1575) || (m.pro && m.mmr < 2050))));
    return pickSubset(pool, 220);
  }
  const pool = allMembers.filter((m) => stackSet.has(m.name.toLowerCase()) || m.pro || m.semi || m.mmr >= 1860);
  return pickSubset(pool, 260);
}

/** Seed lively, region-accurate RLCS Official #general chatter (#3: pros ONLY discuss their own region or global LANs!) */
function seedRlcsGeneral(r, members = []) {
  const ch = "rlcs:general";
  if ((r.feed || []).some((m) => m.channel === ch)) return;
  const homeReg = String(r.region || "EU").toLowerCase();
  const homeUpper = homeReg.toUpperCase();
  const homeVoices = (members || []).filter((m) => m && m.name && m.name !== r.name && m.region === homeReg && (m.pro || m.semi || m.mmr >= 1780));
  const globalPros = (members || []).filter((m) => m && m.name && m.name !== r.name && m.region !== homeReg && m.pro);
  if (homeVoices.length < 3) return;

  const rand = seeded(`rlcsgen:${homeUpper}:${r.since || "2026"}`);
  const pickFrom = (arr, exclude = new Set()) => {
    const clean = arr.filter((x) => x && !exclude.has(x.name));
    if (!clean.length) return null;
    const item = clean[Math.floor(rand() * Math.min(clean.length, 40))];
    if (item) exclude.add(item.name);
    return item;
  };
  const used = new Set();
  const h1 = pickFrom(homeVoices, used);
  const h2 = pickFrom(homeVoices, used);
  const h3 = pickFrom(homeVoices, used);
  const h4 = pickFrom(homeVoices, used);
  const g1 = pickFrom(globalPros, used);
  const g2 = pickFrom(globalPros, used);

  const lines = [];
  if (h1 && h2 && h3) {
    lines.push(
      { from: h1.name, text: `${homeUpper} open 1 play-ins bracket is gonna be an absolute bloodbath this split ngl` },
      { from: h2.name, text: `@${h1.name} fr half the orgless top-64 ${homeUpper} rosters are scrimming 6 hours a day already` },
      { from: h3.name, text: `anyone know when roster lock closes for ${homeUpper} open qualifiers?` },
      { from: h2.name, text: `48 hours before day 1 check-in, make sure ur whole 3-man is confirmed in #registration` }
    );
  }
  if (h4 && h1) {
    lines.push(
      { from: h4.name, text: `wait did u guys see the seeding leak for ${homeUpper}? bottom half of swiss is completely free lol` },
      { from: h1.name, text: `@${h4.name} don't jinx it watch some random gc3 stack reverse sweep a top 8 org round 1` }
    );
  }
  if (g1 && g2) {
    const g1Reg = String(g1.region || "NA").toUpperCase();
    lines.push(
      { from: g1.name, text: `can't wait for the first major tbh, ${g1Reg} vs ${homeUpper} scrims on LAN always hit different` },
      { from: g2.name, text: `@${g1.name} facts international playoffs are gonna be cinema this season` }
    );
  }
  for (const item of lines) {
    post(r, ch, item.text, item.from, { date: r.day });
  }
}

/** the first day of #general and #lft, so that the server is alive when you join it */
function seedHubGeneral(r, members = []) {
  if ((r.feed || []).filter((m) => m.channel === "general").length >= 5) return;
  for (const x of Talk.firstGeneral(r, members)) post(r, "general", x.text, x.from, { date: r.day });
}
function seedHubLft(r, members = []) {
  if ((r.feed || []).some((m) => m.channel === "lft")) return;
  for (const x of Talk.lftPosts(r, members, seeded(`lft0:${r.region}:${r.since}`), 6, true)) post(r, "lft", x.text, x.from, { date: r.day });
}

/**
 * You are on a cup's own server from the moment you enter it. RLCS and EWC events live on the RLCS server.
 * Returns the server's name.
 */
function joinCupServer(r, ev, members = []) {
  if (!ev || ev.official) return "rlcs";
  r.servers ||= [];
  if (!r.servers.includes(ev.name)) r.servers.push(ev.name);
  if (members.length) seedTournamentGeneral(r, ev, membersForServer(ev.name, members, [ev], r.stack, String(r.region || "EU").toLowerCase()));
  return ev.name;
}

/** Seed organic human-slang chatter with @pings & replies inside a tournament server's #general */
function seedTournamentGeneral(r, ev, serverMembers = []) {
  const ch = `t:${ev.name}:general`;
  if ((r.feed || []).some((m) => m.channel === ch)) return;
  const voices = (serverMembers || []).filter((m) => m && m.name && m.name !== r.name);
  if (voices.length < 3) return;
  const rand = seeded(`tgen:${ev.id}:${r.day}`);
  const pick = () => voices[Math.floor(rand() * Math.min(voices.length, 40))];
  const a = pick();
  let b = pick();
  if (b.name === a.name && voices.length > 1) b = voices[1];
  let c = pick();
  if (c.name === a.name && voices.length > 2) c = voices[2];

  const isSolo = Number(ev.mode) === 1;
  const firstStage = (Array.isArray(ev.stages) && ev.stages[0]) ? ev.stages[0].toLowerCase() : "first round";
  const smurfRank = ev.mmrCap && ev.mmrCap <= 1150 ? "c1" : isSolo ? "gc1" : "gc2";
  const bo = ev.bestOf || 3;
  const lines = ev.tier === "G"
    ? [
        { from: a.name, text: `yo @${b.name} u playing ${ev.title} or chalking?` },
        {
          from: b.name,
          text: rand() < 0.72
            ? `yeah locked in, just warming up in freeplay rn`
            : isSolo
              ? `idk yet might just grind 1s ranked instead`
              : ev.mode === 2
                ? `idk yet depends if my duo wakes up`
                : `idk yet depends if our 3rd wakes up`,
        },
        { from: c.name, text: `wait is this ${ev.mode}v${ev.mode} bo${bo} all the way or bo${Math.min(7, bo + 2)} finals? bracket looks winnable ngl` },
        { from: a.name, text: `careful bro there's always some cracked ${smurfRank} smurf in ${firstStage}` },
      ]
    : ev.tier === "D"
      ? [
          { from: a.name, text: `seeding for ${ev.title} just dropped, @${b.name} u got ${isSolo ? "my" : "our"} half of the bracket lmao` },
          { from: b.name, text: isSolo ? `nah admin actually cooked me why am i on your side of the bracket` : `nah admin actually cooked us why are we on the same side of the bracket` },
          { from: c.name, text: isSolo ? `anyone down for warm-up 1s 30m before check-in? dm` : `anyone down for warm-up scrims 30m before check-in? dm` },
        ]
      : [
          { from: a.name, text: `${ev.title} bracket is actually stacked this split` },
          { from: b.name, text: isSolo ? `@${a.name} u warming up before quals? 1s bracket is stacked this week` : `@${a.name} u scrimming before quals? heard half the bubble rosters swapped this week` },
          { from: c.name, text: `gl everyone, lets get some clean lobbies today` },
        ];

  for (const item of lines) {
    post(r, ch, item.text, item.from, { date: r.day });
  }
}

/** 1v1 G-Tier opponent post-match DM discovery (#8 — authentic & rare in Realistic Grind!) */
function onSoloCupWin(r, opponentName, opponentMmr, isRealistic = true) {
  if (!r || !opponentName || r.club) return false;
  const rand = seeded(`1v1dm:${r.day}:${opponentName}:${r.archive?.length || 0}`);
  const chance = isRealistic ? 0.18 : 0.34;
  if (rand() >= chance) return false;

  r.contacts ||= [];
  const mmr = Math.round(opponentMmr || r.mmr || 1450);
  if (!r.contacts.some((c) => c.name.toLowerCase() === opponentName.toLowerCase())) {
    r.contacts.push({
      id: `c:${opponentName}`,
      name: opponentName,
      mmr,
      mmr2: mmr,
      peakMmr: mmr + 65,
      pro: false,
      semi: mmr >= 1860,
      type: archetypeFor(opponentName),
      source: "1v1_cup",
      invitingToTeam: true,
    });
  }
  const hasStack = (r.stack?.length || 0) >= 2;
  const prompts = hasStack
    ? [`bro ur 1s mechs are unreal ggs, lmk if u ever wanna q 2s ranked together`]
    : [
        `bro ur actually insane in 1s ggs!! wanna party up for the next 2v2 fastcup or q 2s ranked?`,
        `ggs man u cooked me ngl, me and my duo actually need a 3rd for our stack — u down to run some games?`,
        `yo ur way too good for these 1v1 fastcups lol, wanna form a stack and find a 3rd for d-tier quals?`,
      ];
  const msg = prompts[Math.floor(rand() * prompts.length)];
  post(r, "@" + opponentName, msg, opponentName, { invitingToTeam: !hasStack });
  return true;
}

function archetypeFor(name) {
  const rand = seeded("arch:" + name);
  return ARCHETYPES[Math.floor(rand() * ARCHETYPES.length)];
}

function pickStatus(name, pro) {
  const rand = seeded("st:" + name);
  const roll = rand();
  if (pro) return roll < 0.5 ? "In Rocket League · Scrims" : roll < 0.8 ? "Playing 2v2 Ranked" : "Idle";
  if (roll < 0.35) return "Playing Rocket League";
  if (roll < 0.6) return "In 6Mans Queue";
  if (roll < 0.8) return "Online";
  return "Idle";
}

function onMatchDiscover(r, { teammateName, teammateMmr, playerId=null, won, source = "ranked" }) {
  if (!r || !teammateName) return null;
  r.contacts ||= [];
  const existing = r.contacts.find((c) => c.name.toLowerCase() === teammateName.toLowerCase());
  if (existing) {
    if(playerId!=null) existing.playerId=playerId;
    if(!won) existing.winsWith=0;
    if (won) existing.winsWith = (existing.winsWith || 0) + 1;
    if (won && existing.winsWith === 2 && !r.club && !r.stack.includes(existing.name) && r.stack.length < 2) {
      existing.invitingToTeam = true;
      post(r, "@" + existing.name, `yo we actually play super well together (${existing.winsWith} dubs in a row), tryna run a 3s stack for fastcups?`, existing.name);
    }
    return existing;
  }

  const rand = seeded(`disc:${r.day}:${teammateName}:${r.contacts.length}`);
  if (!won && rand() > 0.2) return null;
  const hiddenGem = rand() < 0.25;
  const actualMmr = Math.round(teammateMmr || r.mmr || 1450);
  const contact = {
    playerId, id: playerId==null?`c:${teammateName}`:`p:${playerId}`,
    name: teammateName,
    mmr: actualMmr,
    mmr2: actualMmr,
    peakMmr: actualMmr + 55,
    pro: false,
    semi: actualMmr >= 1860,
    type: hiddenGem ? "quiet" : archetypeFor(teammateName),
    hiddenGem,
    winsWith: won ? 1 : 0,
    chemistry: won ? 18 : 8,
    source,
    invitingToTeam: false,
  };
  r.contacts.push(contact);
  // the oldest acquaintance makes room, never a friend, a mate or the one just met
  if (r.contacts.length > 40) {
    const old = r.contacts.findIndex((c) => c !== contact && !r.friends?.includes(c.name) && !r.stack?.includes(c.name));
    if (old >= 0) r.contacts.splice(old, 1);
  }

  if (won && (hiddenGem || rand() < 0.42)) {
    const msg = hiddenGem
      ? `yo ggs bro u actually rotate lol, wanna party up and keep queueing ${source === "6mans" ? "6mans" : "2s"}?`
      : `ggs man that was clean, added u on discord hmu if u wanna run more`;
    post(r, "@" + contact.name, msg, contact.name);
  }
  return contact;
}

function dailySocialTick(r, members = [], events = []) {
  const rand = seeded(`dsocial:${r.day}:${r.region}`);
  const homeReg = String(r.region || "EU").toLowerCase();

  // 1. #general and #lft, every day
  for (const x of Talk.generalExchange(r, members, rand)) post(r, "general", x.text, x.from);
  for (const x of Talk.lftPosts(r, members, rand, 1 + Math.floor(rand() * 3))) post(r, "lft", x.text, x.from);
  Talk.trimLft(r);

  // 1b. Region-accurate RLCS Official #general lounge chatter (16 home + 8 global convos, deduplicated against recent feed so lines never repeat day after day!)
  const rlcsHome = (members || []).filter((m) => m && m.name !== r.name && m.region === homeReg && (m.pro || m.semi || m.mmr >= 1820));
  const rlcsGlobal = (members || []).filter((m) => m && m.name !== r.name && m.region !== homeReg && m.pro);
  const recentRlcs = new Set(
    (r.feed || [])
      .filter((m) => m && m.channel === "rlcs:general")
      .slice(0, 24)
      .map((m) => String(m.text || "").toLowerCase().replace(/@\S+/g, "").trim())
  );
  const recentAuthors = new Set(
    (r.feed || [])
      .filter((m) => m && m.channel === "rlcs:general")
      .slice(0, 4)
      .map((m) => m.from)
  );
  const pickFreshPair = (pool, maxN) => {
    const cap = Math.min(pool.length, maxN);
    const fresh = pool.slice(0, cap).filter((x) => !recentAuthors.has(x.name));
    const src = fresh.length >= 2 ? fresh : pool.slice(0, cap);
    const a = src[Math.floor(rand() * src.length)];
    const rest = src.filter((x) => x.name !== a.name);
    const b = rest.length ? rest[Math.floor(rand() * rest.length)] : pool.find((x) => x.name !== a.name) || a;
    return [a, b];
  };
  const pickUnusedConvo = (convos) => {
    const fresh = convos.filter((c) => !recentRlcs.has(String(c[0]?.text || "").toLowerCase().replace(/@\S+/g, "").trim()));
    if (!fresh.length) return null;
    return fresh[Math.floor(rand() * fresh.length)];
  };

  if (rlcsHome.length >= 2 && rand() < 0.56) {
    const [ra, rb] = pickFreshPair(rlcsHome, 60);
    const homeConvo = [
      [
        { from: ra.name, text: `predictions for ${r.region} open swiss? feel like at least two orgless rosters make top 16` },
        { from: rb.name, text: `@${ra.name} 100%, ${r.region} depth is insane right now nobody is safe in play-ins` },
      ],
      [
        { from: ra.name, text: `@${rb.name} did u see those ${r.region} scrim results yesterday? top 8 is wide open this split` },
        { from: rb.name, text: `yeah scrims don't mean everything tho, wait till main event pressure hits` },
      ],
      [
        { from: ra.name, text: `${r.region} play-ins seeding drops soon, pray we don't draw a top-16 org early` },
        { from: rb.name, text: `honestly rather play a big org early before they warm up lol` },
      ],
      [
        { from: ra.name, text: `${r.region} rank s 6mans queues were basically an rlcs regional lobby last night lol` },
        { from: rb.name, text: `@${ra.name} fr every single lobby had 4+ main event starters` },
      ],
      [
        { from: ra.name, text: `anyone else feel like ${r.region} defensive meta got way faster this month? zero boost plays everywhere` },
        { from: rb.name, text: `@${ra.name} facts, if u leave midfield open for 1 second u get insta-scored on` },
      ],
      [
        { from: ra.name, text: `lowkey excited for the next ${r.region} open, three new pickup rosters look scary in scrims` },
        { from: rb.name, text: `fr bubble teams are hungry this split, gonna be some wild round 3 upsets` },
      ],
      [
        { from: ra.name, text: `@${rb.name} u guys running scrims tonight or grinding 2s leaderboard?` },
        { from: rb.name, text: `two scrim blocks then probably queueing 2s till 2am like usual lol` },
      ],
      [
        { from: ra.name, text: `demo meta in ${r.region} main events is actually out of control lately lmao` },
        { from: rb.name, text: `@${ra.name} bro i spent half our last scrim block watching respawn timers` },
      ],
      [
        { from: ra.name, text: `watching back our swiss replays and realizing how many free midfield balls we gave away` },
        { from: rb.name, text: `@${ra.name} replay review hurts the ego but it's literally free mmr and rlcs points` },
      ],
      [
        { from: ra.name, text: `who's the biggest dark horse in ${r.region} heading into the next qualifier?` },
        { from: rb.name, text: `hard to call honestly, any top 24 team can peak for one weekend and make top 8` },
      ],
      [
        { from: ra.name, text: `servers felt super crispy today ngl, zero ghost touches in 3 hours of scrims` },
        { from: rb.name, text: `@${ra.name} don't jinx it before qualifier weekend bro 😂` },
      ],
      [
        { from: ra.name, text: `swear half of ${r.region} switched back to octane this week after testing fennec` },
        { from: rb.name, text: `@${ra.name} placebo buff is real, one bad scrim and everyone swaps cars` },
      ],
      [
        { from: ra.name, text: `major spot race in ${r.region} is already looking brutal, every single top 8 finish matters` },
        { from: rb.name, text: `fr one early swiss exit and u basically need a grand final next open` },
      ],
      [
        { from: ra.name, text: `@${rb.name} u watching the ${r.region} 1v1 showmatches later?` },
        { from: rb.name, text: `100%, 1s mechanics are translating so hard into 3s solo plays right now` },
      ],
      [
        { from: ra.name, text: `kickoff strats are literally deciding half the game 5s in ${r.region} lately` },
        { from: rb.name, text: `@${ra.name} real, losing two kickoffs in a row in a bo5 is instant tilt` },
      ],
      [
        { from: ra.name, text: `coach just made us run 45 mins of backboard clears before scrims 💀` },
        { from: rb.name, text: `@${ra.name} boring drills win championships tho ngl` },
      ],
    ];
    const picked = pickUnusedConvo(homeConvo);
    if (picked) {
      for (const ln of picked) post(r, "rlcs:general", ln.text, ln.from);
    }
  } else if (rlcsGlobal.length >= 2 && rand() < 0.38) {
    const [ga, gb] = pickFreshPair(rlcsGlobal, 50);
    const gReg = String(ga.region || "NA").toUpperCase();
    const globalConvo = [
      [
        { from: ga.name, text: `${gReg} open quals are looking super tight this split ngl` },
        { from: gb.name, text: `@${ga.name} facts every top 8 series is going to game 5 lately` },
      ],
      [
        { from: ga.name, text: `who's looking scariest heading into the next international Major?` },
        { from: gb.name, text: `@${ga.name} honestly MENA and EU look unreal right now, LAN is gonna be crazy` },
      ],
      [
        { from: ga.name, text: `international LAN scrims are always a wake-up call, every region plays a different pace` },
        { from: gb.name, text: `@${ga.name} 100%, SAM aggression catches everyone off guard day 1` },
      ],
      [
        { from: ga.name, text: `can't wait for crowd days at the next Major, nothing beats LAN atmosphere` },
        { from: gb.name, text: `@${ga.name} facts, hitting a zero-second goal on stage is unmatched` },
      ],
      [
        { from: ga.name, text: `${gReg} roster mania between splits is always pure chaos lol` },
        { from: gb.name, text: `@${ga.name} nobody is safe if a team misses top 8 twice in a row` },
      ],
      [
        { from: ga.name, text: `honestly love how competitive all 7 regions are getting this season` },
        { from: gb.name, text: `@${ga.name} fr there are zero free rounds at Majors anymore` },
      ],
      [
        { from: ga.name, text: `bootcamp schedule before LAN is exhausting but worth every hour` },
        { from: gb.name, text: `@${ga.name} 100%, those last 5 days of 0-ping scrims level everyone up` },
      ],
      [
        { from: ga.name, text: `watching cross-region VODs from ${gReg} and EU, the flip reset consistency is absurd now` },
        { from: gb.name, text: `@${ga.name} pros are hitting double resets in game 7 OT like it's freeplay` },
      ],
    ];
    const picked = pickUnusedConvo(globalConvo);
    if (picked) {
      for (const ln of picked) post(r, "rlcs:general", ln.text, ln.from);
    }
  }

  // 2. Organic chatter in joined tournament servers' #general
  for (const srvName of (r.servers || []).slice(0, 4)) {
    const ev = (events || []).find((e) => e.name === srvName);
    if (!ev || rand() > 0.35) continue;
    const srvMem = membersForServer(srvName, members, events, r.stack, homeReg);
    if (srvMem.length < 2) continue;
    const poolSize = Math.min(srvMem.length, 30);
    const v1 = srvMem[Math.floor(rand() * poolSize)];
    const others = srvMem.slice(0, poolSize).filter((x) => x.name !== v1.name);
    const v2 = others.length ? others[Math.floor(rand() * others.length)] : srvMem[0];
    const isSolo = Number(ev.mode) === 1;
    const started = r.day >= ev.start;
    const stages = Array.isArray(ev.stages) ? ev.stages : [];
    const firstStage = stages[0] ? stages[0].toLowerCase() : "first match";
    const chatter = isSolo
      ? [
          started
            ? `@${v2.name} gl in ${ev.title}, don't throw kickoffs lol`
            : `@${v2.name} check-in opens soon don't forget to ready up`,
          `who's favorite to win ${ev.title}? lowkey think an underdog takes the whole 1s bracket`,
          `yo anyone streaming their POV for ${ev.title}?`,
          started
            ? `my ${firstStage} opponent took forever to check in lol thought i was getting a bye`
            : `warming up flicks in freeplay before ${ev.title}, bracket looks winnable ngl`,
        ]
      : [
          started
            ? `@${v2.name} gl in ${ev.title}, see u in semis`
            : `@${v2.name} check-in opens soon don't forget to ready up`,
          `who's favorite to win ${ev.title}? lowkey think an orgless stack takes it`,
          `yo anyone streaming their POV for ${ev.title}?`,
          started
            ? `our ${firstStage} opponent took forever to check in lol thought we were getting a bye`
            : `warming up in ranked before ${ev.title}, bracket looks winnable ngl`,
        ];
    post(r, `t:${srvName}:general`, chatter[Math.floor(rand() * chatter.length)], v1.name);
  }

  // 3. Persistent @user ping in tournament #brackets when a registered match is live today
  for (const en of Object.values(r.entries || {})) {
    if (!en || en.status === "done" || !en.event || en.event.start > r.day) continue;
    const srv = en.event.official && en.event.tier === "A" ? "rlcs" : en.event.name;
    const ch = srv === "rlcs" ? "rlcs:brackets" : `t:${srv}:brackets`;
    const pingKey = `${en.event.id}:${en.rounds?.length || 0}`;
    if (en.lastPingKey !== pingKey) {
      en.lastPingKey = pingKey;
      const oppName = en.opponent?.name || "TBD";
      post(
        r,
        ch,
        `@${r.name} — MATCH READY! ${en.event.title} (${en.label || en.event.stages[en.stageIdx] || "Round"}) vs ${oppName} (Bo${en.bestOf || en.event.bestOf || 3}). Check in and play your series!`,
        "Bracket Bot",
        { pingUser: true, eventId: en.event.id }
      );
    }
  }

  // 4. Outgrowing a Loyal Day-One Friend dilemma
  if (!r.dilemma && r.stack.length === 2 && !r.club && rand() < 0.08) {
    const loyal = (r.contacts || []).find((c) => r.stack.includes(c.name) && !r.humans?.includes(c.name) && (r.mmr || 1500) - c.mmr >= 130);
    if (loyal) {
      r.dilemma = { kind: "outgrow", mate: loyal.name, mateMmr: loyal.mmr, date: r.day, expires: addDays(r.day, 10) };
      post(r, "@" + loyal.name, `hey man ngl i know ive been struggling to keep up with ur mmr lately (${loyal.mmr} vs ur ${r.mmr}). if u wanna look for a higher rated 3rd for d-tier i totally get it, no hard feelings`, loyal.name);
    }
  }

  // 5. Interactive Poaching (when enabled)
  if (r.poachingEnabled && !r.poach && r.stack.length === 2 && !r.club && r.bestTierIdx >= 0 && rand() < 0.06) {
    const strongMate = (r.contacts || []).find((c) => r.stack.includes(c.name) && !r.humans?.includes(c.name) && c.mmr >= (r.mmr || 1450) - 20);
    if (strongMate) {
      const suitor = World.seriousTeamName(`poach:${r.day}:${strongMate.name}`);
      r.poach = { mate: strongMate.name, suitor, date: r.day, expires: addDays(r.day, 7) };
      post(r, "@" + strongMate.name, `yo ngl after our last run i got dm'd by ${suitor} for a tryout... kinda tempted tbh. what do u think, should we stick together or should i go for it?`, strongMate.name);
    }
  }
}

/** a new face in the team: what the others have built up does not cover him yet */
function settleIn(r, name) {
  if (r.stack.includes(name)) return;
  r.chem = r.stack.length ? Math.round(((r.chem ?? 50) + 50) / 2) : 50;
  r.stack.push(name);
  if (r.life?.tryout?.name === name) r.life.tryout = null;
  if (r.life?.reserve?.name === name) r.life.reserve = null;
}

/** what talking does in one day has a limit, for the team ("") and for each person; the rest is earned by playing */
const TALK = 6;
function warm(r, name, delta) {
  if (r.warmth?.day !== r.day) r.warmth = { day: r.day, by: {} };
  const by = r.warmth.by, was = by[name] || 0;
  const n = delta > 0 ? Math.min(delta, Math.max(0, TALK - was)) : delta;
  if (n > 0) by[name] = was + n;
  const clamp = (x) => Math.max(5, Math.min(100, x + n));
  if (!name) r.chem = clamp(r.chem ?? 50);
  else {
    const f = ((r.friendMeta ||= {})[name] ||= { since: r.day, chem: 50, talks: 0 });
    f.chem = clamp(f.chem ?? 50);
  }
  return n;
}

/** somebody becomes a team mate: friend, contact, team name, and a place in the team chat, also as the second of two */
function joinStack(r, target) {
  const first = r.stack.length === 0;
  settleIn(r, target.name);
  if (!r.friends.includes(target.name)) r.friends.push(target.name);
  r.friendMeta ||= {};
  r.friendMeta[target.name] = { ...(r.friendMeta[target.name] || {}), since: r.friendMeta[target.name]?.since || r.day, chem: Math.max(60, r.friendMeta[target.name]?.chem || 60), talks: r.friendMeta[target.name]?.talks || 0, removed: false };
  if (!r.contacts.some((c) => c.name === target.name))
    r.contacts.push({ id: target.id || `c:${target.name}`, playerId: target.playerId ?? null, name: target.name, mmr: target.mmr, mmr2: target.mmr2, mmr3: target.mmr3, mmr1: target.mmr1, peakMmr: target.peakMmr, sixRank: target.sixRank, pro: false, semi: Boolean(target.semi), type: target.type || archetypeFor(target.name) });
  if (!r.teamName) {
    r.teamName = World.jokeTeamName(`${r.since}:${r.name}`);
    r.crest = World.makeCrest(r.teamName);
  }
  post(r, "group:stack", `${target.name} joined the team chat.`, "System", { system: true });
  post(
    r,
    "group:stack",
    first ? `yo hyped to be here, just the two of us for now @${r.name}. ping me whenever u wanna q 2s, 3s or 6mans` : `yo full 3-man locked for ${r.teamName}!! @${r.name} ping @everyone whenever we're running 3s or cups`,
    target.name,
    { pingUser: true }
  );
}

function handleAction(r, q, members = [], events = []) {
  const byName = (name) => (members || []).find((m) => m && m.name.toLowerCase() === String(name || "").toLowerCase());
  const homeReg = String(r.region || "EU").toLowerCase();

  if (q.type === "joinServer") {
    const ev = (events || []).find((e) => e.name === q.name || e.id === q.eventId);
    if (ev) {
      const gate = Standing.tierAccess(r, ev.tier);
      if (!gate.allowed) return { ok: false, why: "recognition", message: gate.reason };
    }
    if (ev) joinCupServer(r, ev, members);
    else if (q.name && !r.servers.includes(q.name)) r.servers.push(q.name);
    return { ok: true, server: q.name };
  }

  if (q.type === "react") {
    // only your own reaction is kept: the others' are worked out from the post
    const m = (r.feed || []).find((x) => x.id === q.id);
    if (!REACTIONS.includes(q.emoji)) return { ok: false, why: "invalid" };
    if (m) {
      m.mine = (m.mine || []).includes(q.emoji) ? m.mine.filter((x) => x !== q.emoji) : [...(m.mine || []), q.emoji];
      if (!m.mine.length) delete m.mine;
    } else {
      r.reacts ||= {};
      const list = r.reacts[q.id] || [];
      r.reacts[q.id] = list.includes(q.emoji) ? list.filter((x) => x !== q.emoji) : [...list, q.emoji];
      const keys = Object.keys(r.reacts);
      if (keys.length > 60) delete r.reacts[keys[0]];
    }
    return { ok: true };
  }

  if (q.type === "markRead") {
    r.unreadCh ||= {};
    r.softUnreadCh ||= {};
    r.unread ||= {};
    if (q.key) {
      r.unreadCh[q.key] = 0;
      delete r.softUnreadCh[q.key];
      if (q.key.startsWith("@")) r.unread[q.key] = 0;
      // up to where it was read: the page draws its line there the next time
      const last = (r.feed || []).find((m) => m.channel === q.key.replace(/^hub:/, ""));
      if (last) (r.readTo ||= {})[q.key] = last.id;
    }
    return { ok: true };
  }

  if (q.type === "addFriend") {
    if (q.name && !r.friends.includes(q.name)) r.friends.push(q.name);
    r.friendMeta ||= {};
    if (q.name) {
      r.friendMeta[q.name] = { since: r.day, chem: Math.max(45, r.friendMeta[q.name]?.chem || 50), talks: r.friendMeta[q.name]?.talks || 0, removed: false };
      const target = byName(q.name);
      if (target && !r.contacts.some((c) => c.name === target.name)) {
        r.contacts.push({ id: target.id, playerId: target.playerId ?? null, name: target.name, mmr: target.mmr, mmr2: target.mmr2, mmr3: target.mmr3, mmr1: target.mmr1, peakMmr: target.peakMmr, sixRank: target.sixRank, pro: Boolean(target.pro), semi: Boolean(target.semi), type: target.type || archetypeFor(target.name) });
      }
    }
    return { ok: true, friendAdded: q.name };
  }

  if (q.type === "removeFriend") {
    const name = q.name;
    if (!name) return { ok: false, why: "missing" };
    r.friendMeta ||= {};
    const target = byName(name) || (r.contacts || []).find((c) => c.name === name) || { name, type: archetypeFor(name) };
    const prevChem = r.friendMeta[name]?.chem ?? 55;
    r.friends = (r.friends || []).filter((x) => x !== name);
    const wasInStack = (r.stack || []).includes(name);
    if (wasInStack) {
      r.stack = r.stack.filter((x) => x !== name);
      if (!r.stack.length) r.teamName = null;
    }
    r.friendMeta[name] = { ...(r.friendMeta[name] || {}), chem: Math.max(5, prevChem - 35), removed: true, removedOn: r.day };
    const rand = seeded(`rmfr:${r.day}:${name}:${r.feed.length}`);
    const react = Dialogue.getRemoveFriendReaction(target.type || archetypeFor(name), prevChem, { name: r.name, rankShort: rankShort(r.mmr2 || r.mmr) }, rand);
    post(r, "@" + name, react.text, name, { pingUser: true });
    if (wasInStack && r.stack.length) {
      post(r, "group:stack", `${name} left the stack group chat.`, r.stack[0] || "System", { system: true });
    }
    return { ok: true, removed: name, mood: react.mood, reaction: react.text };
  }

  if (q.type === "freeTalk") {
    const target = byName(q.to) || (r.contacts || []).find((c) => c.name === q.to);
    if (!target) return { ok: false, why: "missing" };
    const text = String(q.text || "").trim();
    if (!text) return { ok: false, why: "empty" };
    r.usedReplies ||= [];
    r.friendMeta ||= {};
    post(r, "@" + target.name, text, r.name);
    const rand = seeded(`ft:${r.day}:${target.name}:${r.feed.length}:${q.promptId || ""}`);
    let chosen = q.promptId ? Dialogue.getFreeTalkReply(q.promptId, r.usedReplies, rand) : null;
    if (!chosen) {
      const generic = [
        "haha fr bro, always good catching up with u",
        "100% man, let me know whenever u wanna hop in a ranked party",
        "facts bro, love chilling in dms between queues",
        "true that man, keep locking in this week",
        "ngl needed to hear that today haha, w vibes",
        "bet bro, we're definitely running some games soon",
      ];
      chosen = { key: `gen:${Math.floor(rand() * 9999)}`, txt: generic[Math.floor(rand() * generic.length)] };
    } else {
      r.usedReplies.push(chosen.key);
      if (r.usedReplies.length > 260) r.usedReplies.splice(0, r.usedReplies.length - 260);
    }
    post(r, "@" + target.name, chosen.txt, target.name);
    const cur = (r.friendMeta[target.name] ||= { since: r.day, chem: 50, talks: 0 });
    cur.talks = (cur.talks || 0) + 1;
    warm(r, target.name, cur.talks <= 12 ? 3 : 1);
    if (r.stack.includes(target.name)) warm(r, "", 1);
    return { ok: true, reply: chosen.txt, chem: cur.chem };
  }

  if (q.type === "groupPost") {
    if (!r.stack || !r.stack.length) return { ok: false, why: "nostack", message: "Form a stack first to use Team Group Chat." };
    const text = String(q.text || "").trim();
    if (!text) return { ok: false, why: "empty" };
    post(r, "group:stack", text, r.name, q.risky ? { risky: true } : {});
    const rand = seeded(`grp:${r.day}:${r.feed.length}`);
    const kind = q.kind || "chat";
    const mates = r.stack.slice(0, 2);
    if (kind === "q2s" && q.target && mates.includes(q.target)) {
      const reps = [
        `@${r.name} bet im ready! joined ur 2v2 ranked party, queue up`,
        `@${r.name} say less bro, hopping in the 2s party rn`,
        `@${r.name} im warmed up and in party — go to Ranked to queue 2v2!`,
        `@${r.name} lets run it! joined the 2s party`,
      ];
      post(r, "group:stack", reps[Math.floor(rand() * reps.length)], q.target);
      const other = mates.find((x) => x !== q.target);
      if (other && rand() < 0.6) {
        post(r, "group:stack", `gl boys farm that mmr, ill join for 3s right after`, other);
      }
      return { ok: true, partyRequest: { names: [q.target], mode: 2 } };
    }
    if (kind === "q3s") {
      const r1 = [`@${r.name} bet im in! 3s party locked`, `@${r.name} lets cook 3s ranked, joined party!`, `@${r.name} warmed up and ready, queue 3v3!`];
      const r2 = [`im in too lets streak up 🔥`, `full 3-stack comms online, open Ranked and queue 3s!`, `say less im ready, no double commits today haha`];
      if (mates[0]) post(r, "group:stack", r1[Math.floor(rand() * r1.length)], mates[0]);
      if (mates[1]) post(r, "group:stack", r2[Math.floor(rand() * r2.length)], mates[1]);
      return { ok: true, partyRequest: { names: mates, mode: 3 } };
    }
    if (kind === "sixmans") {
      const mySix = r.six?.rank || "C";
      const sameRank = mates.filter((mn) => {
        const m = byName(mn);
        return !m || !m.sixRank || m.sixRank === mySix;
      });
      if (sameRank.length) {
        post(r, "group:stack", `@${r.name} down for 6mans rank ${mySix}! hop in the 6Mans tab and queue`, sameRank[0]);
        if (sameRank[1]) post(r, "group:stack", `yeah lets run a rank ${mySix} bo5 rn!`, sameRank[1]);
      } else {
        post(r, "group:stack", `@${r.name} we're in different 6mans tiers rn bro, lets run 3s ranked or a cup instead`, mates[0]);
      }
      return { ok: true };
    }
    if (kind === "announce3v3") {
      const r1 = [
        `@${r.name} bet!! locked in for the bracket, warming up early`,
        `@${r.name} lets gooo! hyped to run 3s with the squad, check-in on lock`,
        `@${r.name} say less bro, we're making a deep run this time`,
      ];
      const r2 = [
        `im in! let's run a couple warm-up 3s games right before check-in`,
        `locked in 🔥 zero tilt, full comms — we got this`,
        `bet! gonna hit freeplay for 30 mins before round 1`,
      ];
      if (mates[0]) post(r, "group:stack", r1[Math.floor(rand() * r1.length)], mates[0]);
      if (mates[1]) post(r, "group:stack", r2[Math.floor(rand() * r2.length)], mates[1]);
      warm(r, "", 2);
      return { ok: true };
    }
    if (kind === "ask2v2cup") {
      const a1 = [
        `@${r.name} yo im 100% down!! been peaking in 2s lately, pick me`,
        `@${r.name} im free and warmed up bro, let's fry this 2v2 bracket together`,
        `@${r.name} say less im down for 2s! our duo chem is already crazy`,
      ];
      const a2 = [
        `@${r.name} yo i can run the 2v2 cup too! feeling super fast in 2s today`,
        `@${r.name} down if u want me bro! we'd easily take top 2 in this bracket`,
        `@${r.name} im around for the 2v2 cup too, lmk who u wanna run with!`,
      ];
      if (mates[0]) post(r, "group:stack", a1[Math.floor(rand() * a1.length)], mates[0], { choose2v2Candidate: mates[0], eventTitle: q.eventTitle || null });
      if (mates[1]) post(r, "group:stack", a2[Math.floor(rand() * a2.length)], mates[1], { choose2v2Candidate: mates[1], eventTitle: q.eventTitle || null });
      return { ok: true };
    }
    // Group banter / Ranked takes / [RISKY TAKE] with Agree (+chem) / Disagree (-chem)
    const isRisky = Boolean(q.risky);
    const agreeRate = isRisky ? 0.45 : 0.82;
    const agreePool = Dialogue.GROUP_BANTER_REPLIES.agree;
    const disagreePool = Dialogue.GROUP_BANTER_REPLIES.disagree;
    let totalChem = 0;
    mates.filter((mn) => !r.humans?.includes(mn)).forEach((mn, idx) => {
      const agreed = rand() < agreeRate;
      const pool = agreed ? agreePool : disagreePool;
      const raw = pool[Math.floor(rand() * pool.length)];
      const delta = warm(r, mn, agreed ? (isRisky ? 3 : 2) : (isRisky ? -3 : -1));
      totalChem += delta;
      post(r, "group:stack", idx === 0 ? `@${r.name} ${raw}` : raw, mn, {
        stance: agreed ? "agree" : "disagree",
        chemDelta: delta,
        riskyReply: isRisky,
      });
    });
    warm(r, "", Math.max(-5, Math.min(5, totalChem)));
    return { ok: true, chemDelta: totalChem, chem: r.chem };
  }

  if (q.type === "choose2v2Partner") {
    const chosen = q.name;
    if (!chosen || !(r.stack || []).includes(chosen)) return { ok: false, why: "missing" };
    const again = r.cup2v2Partner === chosen;
    r.cup2v2Partner = chosen;
    const other = (r.stack || []).find((x) => x !== chosen);
    post(r, "group:stack", `@${chosen} let's run the 2v2 cup together bro!`, r.name);
    post(r, "group:stack", `@${r.name} yooo bet!! locking in for the 2s bracket, let's win this 🔥`, chosen, { stance: "agree", chemDelta: 3 });
    if (other) {
      post(r, "group:stack", `all good boys gl!! go win that 2s bracket, ill be cheering from vc`, other);
    }
    if (!again) {
      warm(r, chosen, 3);
      warm(r, "", 1);
    }
    return { ok: true, partner: chosen };
  }

  if (q.type === "replyMsg") {
    const ch = q.channel || "general";
    const text = String(q.text || "").trim();
    if (!text) return { ok: false, why: "empty" };
    const rt = q.replyTo && q.replyTo.from ? { from: String(q.replyTo.from), text: String(q.replyTo.text || "").slice(0, 120) } : null;
    post(r, ch, text, r.name, rt ? { replyTo: rt } : {});
    if (rt && rt.from && rt.from !== r.name && !Handles.officialOf(rt.from)) {
      const rand = seeded(`rep:${r.day}:${rt.from}:${r.feed.length}`);
      if (rand() < 0.88) {
        const follow = Dialogue.getReplyFollowup(q.tone || "agree", r.name, rand);
        post(r, ch, follow, rt.from, { replyTo: { from: r.name, text: text.slice(0, 110) } });
        if (ch === "group:stack" || ch.startsWith("@")) {
          const dChem = q.tone === "spicy" ? (rand() < 0.5 ? -1 : 2) : 2;
          if (r.friendMeta?.[rt.from]) warm(r, rt.from, dChem);
          if ((r.stack || []).includes(rt.from)) warm(r, "", dChem);
        }
      }
    }
    return { ok: true };
  }

  if (q.type === "askPlans") {
    const name = q.name;
    if (!name) return { ok: false, why: "missing" };
    const m = byName(name) || (r.contacts || []).find((c) => c.name === name) || { name, mmr: r.mmr };
    const chem = (r.friendMeta && r.friendMeta[name]?.chem) ?? r.chem ?? 55;
    const ms = (r.mateStats && r.mateStats[name]) || {};
    const mmrDiff = (Number(ms.mmr2 || m.mmr2 || m.mmr) || 1450) - (Number(r.mmr2 || r.mmr) || 1450);
    let status = "testing";
    let reply;
    if (chem >= 68 && mmrDiff < 160) {
      status = "locked";
      reply = `100% locked in long-term with u bro. chem is great (${chem}%) and i genuinely think we can push into D-Tier & RLCS Opens together.`;
    } else if (chem < 42 || mmrDiff >= 190) {
      status = "wandering";
      reply = mmrDiff >= 190
        ? `ngl im being honest with u — a couple higher-MMR orgless stacks dm'd me lately. if we keep climbing & win a bracket soon im down to stay, otherwise i might tryout.`
        : `tbh vibes have been a bit shaky lately (${chem}% chem). let's win a few games together and rebuild trust before committing all split.`;
    } else {
      status = "testing";
      reply = `im definitely enjoying playing with the squad! let's see how our next couple tournaments & 6mans sessions go — if we keep improving im down to stick all season.`;
    }
    r.mateStats ||= {};
    r.mateStats[name] = { ...(r.mateStats[name] || {}), commitment: status, lastPlansReply: reply, lastPlansDate: r.day };
    post(r, "@" + name, `yo quick check-in — u planning to stick with ${r.teamName || "the stack"} long-term this split?`, r.name);
    post(r, "@" + name, reply, name);
    return { ok: true, commitment: status, reply };
  }

  if (q.type === "resolveGroupProposal") {
    const prop = r.groupProposal;
    if (!prop || !Array.isArray(prop.mates) || !prop.mates.length) return { ok: false, why: "none" };
    if (q.choice === "decline") {
      post(r, "@" + prop.mates[0], `all good bro! hmu if u change ur mind, still down to queue anytime`, prop.mates[0]);
      r.groupProposal = null;
      return { ok: true };
    }
    // since the offer one of them may have signed, or your team may have filled up
    const free = prop.mates.filter((mn) => !r.stack.includes(mn) && !byName(mn)?.club).slice(0, Math.max(0, 2 - r.stack.length));
    if (!free.length) {
      r.groupProposal = null;
      return { ok: false, why: "full", message: r.stack.length >= 2 ? "Your 3-man stack is already full." : "Player now under contract." };
    }
    const added = [];
    for (const mn of free) {
      settleIn(r, mn);
      if (!r.friends.includes(mn)) r.friends.push(mn);
      added.push(mn);
      r.friendMeta ||= {};
      r.friendMeta[mn] = { since: r.day, chem: Math.max(60, r.friendMeta[mn]?.chem || 60), talks: r.friendMeta[mn]?.talks || 0 };
      const target = byName(mn);
      if (target && !r.contacts.some((c) => c.name === target.name)) {
        r.contacts.push({ id: target.id, playerId: target.playerId ?? null, name: target.name, mmr: target.mmr, mmr2: target.mmr2, mmr3: target.mmr3, mmr1: target.mmr1, peakMmr: target.peakMmr, sixRank: target.sixRank, pro: false, semi: Boolean(target.semi), type: target.type || archetypeFor(target.name) });
      }
    }
    if (!r.teamName) {
      r.teamName = World.jokeTeamName(`${r.since}:${r.name}`);
      r.crest = World.makeCrest(r.teamName);
    }
    r.groupProposal = null;
    post(r, "group:stack", `yo welcome to the ${r.teamName} group chat!! @${r.name} ping us anytime for 2s, 3s, 6mans or cups`, added[0], { pingUser: true });
    if (added[1]) post(r, "group:stack", `lets gooo!! squad locked in, we're actually gonna fry this split 🔥`, added[1]);
    return { ok: true, stack: r.stack, teamName: r.teamName, friendsAdded: added };
  }

  if (q.type === "postLft") {
    const tpl = LFT_TEMPLATES.find((x) => x.id === q.templateId);
    const text = (q.text && String(q.text).trim()) || (tpl ? tpl.build(r) : `lft ${rankShort(r.mmr)} ${r.region.toLowerCase()} dms open`);
    post(r, "lft", text, r.name);

    const near = (members || [])
      .filter((m) => !m.pro && m.region === homeReg && m.name !== r.name && !r.stack.includes(m.name) && Math.abs((m.mmr || 1400) - (r.mmr || 1450)) <= 220)
      .slice(0, 30);
    const rand = seeded(`lft:${r.day}:${r.feed.length}`);
    const replies = Math.min(near.length, 1 + (rand() < 0.65 ? 1 : 0));
    const replied = [];
    for (let i = 0; i < replies; i++) {
      const m = near[Math.floor(rand() * near.length)];
      if (!m || replied.includes(m.name)) continue;
      replied.push(m.name);
      const is2s = q.templateId === "lf1_2s";
      const hasDuo = !is2s && rand() < 0.45;
      const dmText = is2s
        ? `yo saw ur lf1 in #lft, im ${m.rank2Full} (${m.mmr2} mmr in 2s) — down to q 2s rn?`
        : hasDuo
          ? `yo saw ur post in #lft, me & my duo are lf1 around ${m.mmr2} mmr for ${m.stackName || "cups"}, u down to run a few games?`
          : `hey saw ur lft post, im ${m.rank2Short} (${m.mmr2} mmr) — down to q some ranked & maybe form a stack?`;
      post(r, "@" + m.name, dmText, m.name, { invitingToTeam: hasDuo, lftInvite: is2s ? "2s" : hasDuo ? "stack" : "ranked" });
      if (!r.contacts.some((c) => c.name === m.name)) {
        r.contacts.push({ id: m.id, playerId: m.playerId ?? null, name: m.name, mmr: m.mmr, mmr2: m.mmr2, peakMmr: m.peakMmr, sixRank: m.sixRank, pro: false, semi: m.semi, type: m.type, stackName: m.stackName, invitingToTeam: hasDuo });
      }
    }
    return { ok: true, replied };
  }

  if (q.type === "dm") {
    // a club's or a creator's account is nobody you can play with
    if (!byName(q.to) && ["recruit", "stack", "q2s", "q3s"].includes(q.action)) return { ok: false, why: "missing", message: "Unavailable" };
    const text = (q.text && String(q.text).trim()) || `yo found u on boosthub rl, wanna q a few ranked games?`;
    const target = byName(q.to) || (r.contacts || []).find((c) => c.name === q.to);
    // a club's scout, an agent or a creator writes to you, but is nobody to queue or team up with
    if (!target) {
      post(r, "@" + q.to, text, r.name);
      return { ok: true, reply: null, friendAdded: null, partyRequest: null };
    }
    if (q.action === "decline") {
      post(r, "@" + target.name, text, r.name);
      post(r, "@" + target.name, `no worries bro, maybe another time`, target.name);
      return { ok: true, reply: null, friendAdded: null, partyRequest: null };
    }
    // "do you want to play in my team?": recruit.js decides, also when the message came from an older button
    if (q.action === "recruit" || q.action === "stack") {
      Life.init(r);
      const res = Recruit.ask(r, target);
      if (!res.ok) return { ok: false, why: "recruit", message: res.message };
      post(r, "@" + target.name, text, r.name);
      for (const said of res.posts) post(r, "@" + target.name, said, target.name);
      if (res.outcome === "join") joinStack(r, target);
      const known = res.outcome === "tryout" && !r.friends.includes(target.name);
      if (known) {
        r.friends.push(target.name);
        (r.friendMeta ||= {})[target.name] = { since: r.day, chem: 54, talks: 0 };
      }
      return { ok: true, outcome: res.outcome, until: res.until || null, reply: res.posts[0], ...(res.outcome === "join" ? { stack: r.stack, teamName: r.teamName, friendAdded: target.name } : known ? { friendAdded: target.name } : {}) };
    }
    const wasFriend = (r.friends || []).includes(target.name);
    post(r, "@" + target.name, text, r.name);

    const gap = Math.abs((target.mmr || 1450) - (r.mmr || 1450));
    const rand = seeded(`dm:${r.day}:${target.name}:${r.feed.length}`);
    let reply;
    let friendAdded = null;
    let partyRequest = null;
    if (target.pro && (r.standing?.level || 1) < 5 && (r.mmr || 0) < 2050) {
      const proReps = [
        `sorry bro got scrims all day, gl with the grind`,
        `busy with team practice rn, maybe another time`,
        `appreciate the love man, locked in for opens rn tho`,
        `gg bro keep grinding, maybe once u hit high ssl lobbies`,
      ];
      reply = proReps[Math.floor(rand() * proReps.length)];
    } else if (gap > 280 && !wasFriend) {
      const gapReps = [
        `mmr gap is kinda big rn (${target.mmr} vs ${r.mmr}) bro, hmu once u rank up a bit`,
        `respect the grind man, ur a bit far from my lobbies rn (${target.mmr} mmr) — hit me up when u climb closer`,
        `lil too big of an mmr diff for ranked rn bro, gl climbing tho`,
      ];
      reply = gapReps[Math.floor(rand() * gapReps.length)];
    } else {
      if (!wasFriend) {
        r.friends.push(target.name);
        friendAdded = target.name;
      }
      r.friendMeta ||= {};
      if (!r.friendMeta[target.name]) r.friendMeta[target.name] = { since: r.day, chem: 52, talks: 0 };
      else r.friendMeta[target.name].removed = false;
      if (!r.contacts.some((c) => c.name === target.name)) {
        r.contacts.push({ id: target.id, playerId: target.playerId ?? null, name: target.name, mmr: target.mmr, mmr2: target.mmr2, mmr3: target.mmr3, mmr1: target.mmr1, peakMmr: target.peakMmr, sixRank: target.sixRank, pro: Boolean(target.pro), semi: Boolean(target.semi), type: target.type || archetypeFor(target.name) });
      }
      const action = q.action || "";
      if (action === "q2s") {
        partyRequest = { names: [target.name], mode: 2 };
        const reps = wasFriend
          ? [`bet im in! joined ur 2v2 ranked party — open Ranked to queue`, `say less bro, hopped into ur 2s party rn`, `warmed up and in the 2v2 party, lets streak up!`, `lets run it! joined ur 2s ranked party`]
          : [`bet im down, added u and joined ur 2v2 ranked party — open Ranked to queue!`, `say less bro, added u as a friend & hopped in ur 2s party`, `wsg! added u — im in ur 2v2 ranked party whenever ur ready`];
        reply = reps[Math.floor(rand() * reps.length)];
      } else if (action === "q3s") {
        partyRequest = { names: [target.name], mode: 3 };
        const reps = wasFriend
          ? [`down for 3s! joined ur 3v3 ranked party`, `bet bro im in the 3s party, lets queue up`, `lets run 3s! hopped in party`]
          : [`bet im down, added u and hopped in ur 3v3 ranked party!`, `say less man, added u as friend — ready in 3s ranked party`];
        reply = reps[Math.floor(rand() * reps.length)];
      } else if (action === "cup2s") {
        const reps = [
          `yoo im 100% down for a 2v2 cup, sign us up in #registration!`,
          `bet! we'd actually fry in a 2v2 bracket, let's register`,
          `down bro! let me know when check-in opens`,
        ];
        reply = reps[Math.floor(rand() * reps.length)];
      } else if (wasFriend) {
        const reps = [
          `bet bro im around whenever u wanna queue 2s or 3s`,
          `wsg man! down to run ranked or 6mans anytime`,
          `say less bro, just hit the party button whenever ur ready`,
          `yoo im warmed up in freeplay rn, hmu for games`,
        ];
        reply = reps[Math.floor(rand() * reps.length)];
      } else {
        const reps = [
          `bet im down, added u — u can invite me to Ranked 2v2/3v3 party or form a stack anytime!`,
          `say less bro, added u as a friend! im available in your Ranked Party list now`,
          `yoo down! accepted ur friend request — hit me with a 2v2/3v3 party invite whenever`,
          `wsg man, added u! invite me to Ranked 2s or a 3-man stack whenever ur ready`,
        ];
        reply = reps[Math.floor(rand() * reps.length)];
      }
    }
    post(r, "@" + target.name, reply, target.name);
    return { ok: true, reply, friendAdded, partyRequest };
  }

  if (q.type === "generalPost") {
    const ch = q.channel || "general";
    // Fix #17: Lock #scrims unless user has a stack or club!
    if (ch === "scrims" && !r.club && (r.stack?.length || 0) < 2) {
      return { ok: false, why: "locked", message: "Form a 3-man stack or join a team before posting in #scrims." };
    }
    const text = String(q.text || "").trim();
    if (!text) return { ok: false, why: "empty" };
    post(r, ch, text, r.name);

    // Organic community reply in #general!
    const rand = seeded(`genrep:${r.day}:${r.feed.length}`);
    const pool = (members || []).filter((m) => !m.pro && m.region === homeReg && m.name !== r.name);
    if (pool.length && rand() < 0.72) {
      const m = pool[Math.floor(rand() * Math.min(pool.length, 60))];
      const replyTxt = Dialogue.getGeneralReply(q.tone || "chill", r.name, rand);
      post(r, ch, replyTxt, m.name);
    }
    return { ok: true };
  }

  if (q.type === "removeStack") {
    r.stack = r.stack.filter((x) => x !== q.name);
    if (!r.stack.length) r.teamName = null;
    return { ok: true, stack: r.stack };
  }

  if (q.type === "renameStack") {
    if (!r.stack || r.stack.length === 0) return { ok: false, why: "nostack", message: "Form a stack first before naming your team." };
    const clean = String(q.name || "").trim().slice(0, 32);
    if (clean.length < 2) return { ok: false, why: "short", message: "Team name must be at least 2 characters." };
    const oldName = r.teamName;
    r.teamName = clean;
    r.crest = World.makeCrest(clean);
    if (q.rebrand) {
      r.rebranded = true;
      r.pendingRebrand = false;
      post(r, "news", `${oldName || "Grassroots stack"} officially rebranded to ${clean} ahead of D-Tier & RLCS Open runs.`, "BoostHub News");
    }
    return { ok: true, teamName: r.teamName, crest: r.crest };
  }

  if (q.type === "resolveOutgrow") {
    if (!r.dilemma) return { ok: false, why: "none" };
    const { mate } = r.dilemma;
    if (q.choice === "defer") {
      post(r, "@" + mate, `lets not rush it bro, we'll decide after the next cup`, r.name);
      post(r, "@" + mate, `bet appreciate that man, gonna grind my ass off till then`, mate);
      r.dilemma = null;
      return { ok: true };
    }
    if (q.choice === "peaceful") {
      r.stack = r.stack.filter((x) => x !== mate);
      if (!r.friends.includes(mate)) r.friends.push(mate);
      post(r, "@" + mate, `appreciate u being real about it bro. lets split the roster peacefully and still q ranked whenever`, r.name);
      post(r, "@" + mate, `100% man always rooting for u, go make rlcs`, mate);
      r.dilemma = null;
      return { ok: true };
    }
    if (q.choice === "keep") {
      r.chem = Math.min(100, (r.chem || 50) + 14);
      post(r, "@" + mate, `nah ur my day-one bro, we started this stack together we're sticking together`, r.name);
      post(r, "@" + mate, `bro u actually mean that?? im locking in 200% lets prove everyone wrong`, mate);
      r.dilemma = null;
      return { ok: true };
    }
    return { ok: false, why: "choice" };
  }

  if (q.type === "resolvePoach") {
    if (!r.poach) return { ok: false, why: "none" };
    const { mate, suitor } = r.poach;
    if (q.choice === "letGo") {
      r.stack = r.stack.filter((x) => x !== mate);
      if (!r.friends.includes(mate)) r.friends.push(mate);
      post(r, "@" + mate, `go crush that ${suitor} tryout bro, u earned it`, r.name);
      post(r, "@" + mate, `thank u so much man, always homies`, mate);
      r.poach = null;
      return { ok: true };
    }
    if (q.choice === "keep") {
      const contact = (r.contacts || []).find((c) => c.name === mate);
      const loyalStay = contact && (contact.type === "loyal" || (r.chem || 50) >= 62);
      if (loyalStay) {
        r.chem = Math.min(100, (r.chem || 50) + 12);
        post(r, "@" + mate, `honestly ur right, we got something special here. turning ${suitor} down, lets run it back`, mate);
      } else {
        r.chem = Math.max(20, (r.chem || 50) - 10);
        post(r, "@" + mate, `alright ill stay for now, but we gotta start placing higher soon ngl`, mate);
      }
      r.poach = null;
      return { ok: true };
    }
    return { ok: false, why: "choice" };
  }

  if (q.type === "acceptOrgOffer") {
    const offers = Array.isArray(r.orgPickupOffers) ? r.orgPickupOffers : [];
    const pick = offers.find((o) => o.id === q.offerId);
    if (!pick) return { ok: false, why: "noOffer" };
    r.orgSigned = { id: pick.id, name: pick.orgName, level: pick.level, grant: pick.grant, bonus: pick.bonus, goal: pick.goal, date: r.day };
    r.teamName = pick.orgName;
    r.crest = World.makeCrest(pick.orgName);
    r.officialTeam = true;
    r.cash = (r.cash || 0) + (Number(pick.grant) || 0);
    r.orgPickupOffers = [];
    post(r, "news", `${pick.orgName} officially sign orgless roster led by ${r.name} ($${Number(pick.grant).toLocaleString("en-US")} signing grant)!`, "BoostHub News");
    return { ok: true, org: r.orgSigned };
  }

  if (q.type === "declineOrgOffer") {
    r.orgPickupOffers = [];
    return { ok: true };
  }

  return { ok: false, why: "unknown" };
}

module.exports = {
  ARCHETYPES,
  ARCHETYPE_INFO,
  LFT_TEMPLATES,
  GENERAL_PRESETS,
  dmTemplatesFor,
  rankInfo,
  rankShort,
  rankFull,
  orgTagOf,
  unreadChannelKey,
  post,
  buildMemberPool,
  membersForServer,
  seedRlcsGeneral,
  seedHubGeneral,
  seedHubLft,
  joinCupServer,
  REACTIONS,
  seedTournamentGeneral,
  onSoloCupWin,
  onMatchDiscover,
  dailySocialTick,
  handleAction,
  joinStack,
};
