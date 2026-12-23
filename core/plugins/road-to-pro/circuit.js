"use strict";

/**
 * Road to Pro: the RLCS season, as in the official rules of RLCS 2026 (Epic Games, "Official Rules" v7-1).
 *
 *   3v3   Open 1, 2, 3 -> Major 1 -> Open 4, 5, 6 -> Major 2 -> Last Chance Qualifiers -> World Championship
 *         - an Open is open to everybody: Open bracket (double elimination), Swiss (32 teams, 3 wins / 3 losses), two
 *           GSL groups (16), playoffs (8). The best eight of the split so far start Opens 2, 3, 5 and 6 in the Swiss
 *         - Major 1: the points of Opens 1-3. Major 2: the points of Opens 4-6. The points start again with the split
 *         - Worlds: the points of the whole season (six Opens and both Majors), plus the winners of the Last Chance
 *           Qualifiers of the four regions that did best at the Majors
 *         - places per region: SLOTS. Europe's fifth is the extra place its Kick-Off winner brought
 *   1v1, 2v2   one Open per region; the winners in EU, NA, SAM and MENA play the final four at Worlds. No points.
 *              The career has these with you in the field; the scene shows them and plays its own only without them
 *   EWC   its own way beside the RLCS: a qualifier per region, the best 16 go to the finals
 *
 * The dates come from the career itself (state.events and state.duels, `sync`), so the scene and the clubs play the same
 * Open on the same days. Without them (tests, a hub without that calendar) `ownPlan` has the usual ones.
 * What the clubs did in the career's own events is taken over (`settle`): one season, one winner.
 */

const { seeded, addDays, daysBetween } = require("./logic");
const Bracket = require("./bracket");

const regions = ["EU", "NA", "SAM", "MENA", "APAC", "OCE", "SSA"];
const SLOTS = { EU: 5, NA: 4, SAM: 2, MENA: 2, OCE: 1, APAC: 1, SSA: 1 };
const FINALS = ["EU", "NA", "SAM", "MENA"]; // 1v1 and 2v2: the regions whose Open winner goes to Worlds
const LCQ_REGIONS = 4;

/** points by place ("Top N"): Opens of split 1 and 2, Major 1 and 2 (rules, attachment A) */
const POINTS = {
  open1: [[1, 15], [2, 10], [4, 7], [6, 5], [8, 3], [12, 2], [16, 1]],
  open2: [[1, 18], [2, 12], [4, 8], [6, 6], [8, 4], [12, 2], [16, 1]],
  major1: [[1, 30], [2, 20], [4, 14], [6, 10], [8, 6], [12, 5], [16, 3]],
  major2: [[1, 36], [2, 24], [4, 16], [6, 12], [8, 8], [12, 6], [16, 4]],
};
const upTo = (table, place) => (table || []).find((x) => place <= x[0])?.[1] || 0;
function pointTable(e) {
  if (e.kind === "major") return POINTS["major" + e.split];
  if (e.kind === "open" && e.mode === 3) return POINTS["open" + e.split];
  // no RLCS points: the order inside the one event that counts
  return ["open", "qualifier"].includes(e.kind) ? POINTS.open1 : null;
}
const pointsFor = (e, place) => upTo(pointTable(e), place);

/** the team's prize by place in dollars (rules, attachment D). 1v1, 2v2 and EWC: estimates, the rules do not name them */
const PRIZE = {
  big: [[1, 21000], [2, 12000], [4, 8100], [6, 4800], [8, 3600], [12, 2400], [16, 1800], [32, 1050], [64, 450]],
  mid: [[1, 12000], [2, 8100], [4, 6000], [6, 4200], [8, 3300], [12, 2100], [16, 1200], [32, 450], [64, 300]],
  small: [[1, 6600], [2, 3600], [4, 2400], [6, 1650], [8, 1200], [12, 1050], [16, 600], [32, 300]],
  major: [[1, 102000], [2, 51000], [4, 36000], [6, 22500], [8, 15000], [12, 9000], [16, 4500]],
  worlds: [[1, 300000], [2, 153000], [4, 99000], [6, 84000], [8, 66000], [12, 37500], [16, 17250], [18, 9000], [20, 6000]],
  duel: [[1, 3000], [2, 1500], [4, 750], [8, 300]],
  duelWorlds: [[1, 20000], [2, 10000], [4, 5000]],
  ewc: [[1, 300000], [2, 150000], [4, 80000], [6, 50000], [8, 40000], [12, 20000], [16, 12500]],
};
function prizeTable(e, region = e.region) {
  if (e.mode !== 3) return e.kind === "worlds" ? PRIZE.duelWorlds : PRIZE.duel;
  if (e.kind === "open") return PRIZE[["EU", "NA"].includes(region) ? "big" : ["APAC", "SSA"].includes(region) ? "small" : "mid"];
  return { major: PRIZE.major, worlds: PRIZE.worlds, ewc: PRIZE.ewc }[e.kind] || null; // qualifier, LCQ: the place is the prize
}
const prizeFor = (e, place) => upTo(prizeTable(e), place);

// ------------------------------------------------------------------ the season's dates

const name = (e, region) => {
  if (e.kind === "qualifier") return `EWC S${e.season} · ${region} Qualifier`;
  if (e.kind === "ewc") return `EWC S${e.season} · Finals`;
  const what = e.kind === "open" ? (e.mode === 3 ? `Open ${e.index}` : `${e.mode}v${e.mode} Open`) : e.kind === "lcq" ? "Last Chance Qualifier" : e.kind === "worlds" ? (e.mode === 3 ? "World Championship" : `${e.mode}v${e.mode} World Championship`) : e.name || `Major ${e.split}`;
  return `RLCS S${e.season} · ${what}`;
};
const same = (a, b) => a.season === b.season && a.mode === b.mode && a.kind === b.kind && (a.index || 0) === (b.index || 0);

/** the EWC between Major 2 and the Last Chance Qualifiers, on the days the EWC of the clubs has */
function withEwc(list, season) {
  const major = list.find((x) => x.kind === "major" && x.split === 2), lcq = list.find((x) => x.kind === "lcq");
  if (!major || !lcq) return list;
  const final = addDays(lcq.start, -10), quali = addDays(final, -12);
  if (quali <= major.end) return list;
  return list.concat({ season, kind: "qualifier", mode: 3, index: 0, start: quali, end: addDays(quali, 2) }, { season, kind: "ewc", mode: 3, index: 0, start: final, end: addDays(final, 4) });
}
const byDate = (list) => list.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.mode - b.mode));

/** the usual season, October to September, for a career without a calendar of its own */
function ownPlan(r, date) {
  const year = (d) => Number(String(d).slice(0, 4)) - (String(d).slice(5, 7) >= "10" ? 0 : 1);
  const y = year(date), season = 1 + Math.max(0, y - year(r.since || date));
  const on = (md) => `${md >= "10" ? y : y + 1}-${md}`;
  const ev = (kind, mode, split, index, md, days, label) => ({ season, kind, mode, split, index, ...(label ? { name: label } : {}), start: on(md), end: addDays(on(md), days - 1) });
  const events = [
    ev("open", 3, 1, 1, "11-14", 3), ev("open", 3, 1, 2, "01-16", 3), ev("open", 3, 1, 3, "01-30", 3), ev("major", 3, 1, 1, "02-19", 5, "Boston Major"),
    ev("open", 3, 2, 4, "03-27", 3), ev("open", 3, 2, 5, "04-10", 3), ev("open", 3, 2, 6, "04-24", 3), ev("major", 3, 2, 2, "05-20", 5, "Paris Major"),
    ev("open", 1, undefined, 0, "06-12", 3), ev("open", 2, undefined, 0, "07-10", 3),
    ev("lcq", 3, undefined, 0, "08-07", 3), ev("worlds", 3, undefined, 0, "09-15", 6), ev("worlds", 1, undefined, 0, "09-16", 3), ev("worlds", 2, undefined, 0, "09-17", 3),
  ];
  return { season, events: byDate(withEwc(events, season)) };
}

/** who won a 1v1 or 2v2 event of the career, and how far you came */
function duelResult(state, e) {
  if (e.stage !== "done" || e.championId == null) return {};
  const list = e.placings || [], first = list.find((p) => p.teamId === e.championId);
  const me = list.find((p) => p.playerIds?.includes(state.userPlayerId));
  return { winner: first?.name || state.duels.sides?.find((x) => x.id === e.championId)?.name || "?", ...(me ? { me: me.place } : {}) };
}

/** takes the season's dates over from the career. Returns true when they changed */
function sync(r, state) {
  const list = (state?.events || []).filter((e) => e && e.startDate && ["open", "major", "lcq", "worlds"].includes(e.kind));
  if (!list.some((e) => e.kind === "open") || !list.some((e) => e.kind === "worlds")) return false;
  const season = Number(state.season) || 1;
  const events = list.map((e) => {
    const numbered = e.kind === "open" || e.kind === "major";
    return { season, kind: e.kind, mode: 3, split: numbered ? e.split : undefined, index: numbered ? e.index : 0, ...(e.kind === "major" && e.name ? { name: e.name } : {}), start: e.startDate, end: e.endDate || e.startDate };
  });
  const home = String(r.region || "EU").toLowerCase();
  for (const e of state.duels?.season === season ? state.duels.events || [] : []) {
    if (!e?.startDate || (e.kind === "open" && e.regionId !== home)) continue;
    // the career plays these itself, with you in the field against the region's players: here they are only shown
    events.push({ season, kind: e.kind === "open" ? "open" : "worlds", mode: e.mode, index: 0, start: e.startDate, end: e.endDate || e.startDate, own: true, ...duelResult(state, e) });
  }
  // days that are caught up still belong to the season they were in
  if (r.rlcs?.season && r.rlcs.season !== season && r.day < state.currentDate) return false;
  const next = { ...(r.rlcs || {}), season, bestOf: LENGTHS[state.seriesLength] || LENGTHS.authentic, events: byDate(withEwc(events, season)) };
  if (JSON.stringify(next) === JSON.stringify(r.rlcs)) return false;
  r.rlcs = next;
  return true;
}
/** [groups, playoffs of an Open, playoffs of a Major or Worlds] by the career's series length; Road never plays a Bo1 */
const LENGTHS = { quick: [3, 3, 3], shortened: [3, 3, 5], authentic: [5, 7, 7] };

const plan = (r, date = r.day || r.since) => (r.rlcs?.events?.length ? r.rlcs : ownPlan(r, date));
/** the split a day is in, for the story of the career: the first ends with Major 1 */
function splitAt(r, date) {
  const p = plan(r, date), major = p.events.find((x) => x.kind === "major" && x.split === 1);
  const first = !major || date <= major.end;
  return { season: p.season, split: first ? 1 : 2, to: first && major ? major.end : p.events.at(-1).end };
}

/** the events of a season that are announced: what the scene's calendar turns into cups */
function scheduled(r, date) {
  const region = String(r.region || "EU").toUpperCase(), p = plan(r, date), [group, open, big] = p.bestOf || LENGTHS.authentic;
  return p.events
    .filter((x) => !x.own && !record(r, x))
    .map((x) => {
      const final = ["major", "worlds", "ewc"].includes(x.kind);
      const title = name(x, region);
      const e = { ...x, id: `${region}:rlcs:S${x.season}:${x.kind}${x.index || ""}:${x.mode}`, region, tier: final ? "S" : "A", name: title, title, ewc: x.kind === "qualifier" || x.kind === "ewc", stages: stagesOf(x), bestOf: group, bestOfFinals: final ? big : open };
      e.prize = prizeFor(e, 1);
      return e;
    });
}
const record = (r, e) => Object.values(r.circuit || {}).find((c) => same(c, e)) || null;
/** a played event counts for good once its last day is over (the clubs may still be playing) */
const official = (r, c) => Boolean(c.settled || !c.end || !r.day || r.day > c.end);

/** events that were over before the scene knew this season: they were played without you, and they count */
function catchUp(r) {
  for (const e of scheduled(r, r.day)) {
    if (e.end >= r.day || (r.entries || {})[e.id]) continue;
    const t = start(r, e, null);
    if (t) finish(r, e, t);
  }
}

// ------------------------------------------------------------------ the format

const PLAYOFFS = ["Playoffs", "Semifinals", "Grand Final"];
function stagesOf(e) {
  if (e.kind === "worlds" && e.mode !== 3) return ["Semifinals", "Grand Final"];
  if (e.kind === "worlds") return ["Play-In", "Group Stage", ...PLAYOFFS];
  if (e.kind === "major" || e.kind === "ewc") return ["Group Stage", ...PLAYOFFS];
  return ["Open Bracket", "Swiss Stage", "Group Stage", ...PLAYOFFS];
}
function phasesOf(e, byes = []) {
  const playoffs = { type: "hybrid", name: "Playoffs" };
  const groups = (top) => ({ type: "groups", name: "Group Stage", top });
  if (e.kind === "worlds" && e.mode !== 3) return [{ type: "ko" }];
  if (e.kind === "worlds") return [{ type: "rec", name: "Play-In", win: 2, loss: 2, groups: 1, place: [18, 20] }, { ...groups(3), byes }, playoffs];
  if (e.kind === "major" || e.kind === "ewc") return [groups(e.split === 1 ? 2 : 3), playoffs];
  return [
    { type: "rec", name: "Open Bracket", win: 2, loss: 2, groups: 1, place: [64, 64] },
    { type: "rec", name: "Swiss Stage", win: 3, loss: 3, groups: 2, place: [32, 32], byes },
    { type: "rec", name: "Group Stage", win: 2, loss: 2, groups: 2, place: [12, 16] },
    playoffs,
  ];
}

// ------------------------------------------------------------------ points and places

/** the events whose points decide about a final */
function counts(e) {
  if (e.kind === "major") return (x) => x.kind === "open" && x.mode === 3 && x.split === e.split;
  if (e.kind === "ewc") return (x) => x.kind === "qualifier";
  if (e.kind === "worlds" && e.mode === 3) return (x) => x.mode === 3 && (x.kind === "open" || x.kind === "major");
  return (x) => x.kind === "open" && x.mode === e.mode;
}

function standings(r, e) {
  const wanted = counts(e), rows = {};
  const events = Object.values(r.circuit || {})
    .filter((x) => x.season === e.season && wanted(x))
    .sort((a, b) => (a.end || "") < (b.end || "") ? -1 : (a.end || "") > (b.end || "") ? 1 : (a.index || 0) - (b.index || 0));
  for (const ev of events)
    for (const t of ev.points) {
      // under contract the club's own row is yours; what the old team earned waits with its core
      if (t.key === "user" && r.club) continue;
      // two of three keep the points: a new pair of mates starts again
      if (t.key === "user" && rows.user && e.mode > 1 && !t.core?.some((id) => rows.user.core?.includes(id))) delete rows.user;
      const row = (rows[t.key] ||= { key: t.key, region: t.region, clubId: t.clubId, mmr: t.mmr, points: 0, wins: 0, best: 99, parts: [] });
      row.parts.push({ title: ev.title, kind: ev.kind, index: ev.index || 0, place: t.place, points: t.points });
      row.core = t.core;
      row.points += t.points;
      row.wins += Number(t.place === 1);
      row.best = Math.min(row.best, t.place);
      row.last = t.place;
      row.name = t.name;
    }
  // the season's points belong to the core that won them: with two new mates it is another team, from the first day on
  if (rows.user && e.mode === 3 && r.mates?.length === 2 && !rows.user.core?.some((id) => r.mates.includes(id))) delete rows.user;
  // level on points: event wins, then the best place, then the latest one (the rules play a decider here)
  return Object.values(rows).sort((a, b) => b.points - a.points || b.wins - a.wins || a.best - b.best || a.last - b.last || a.key.localeCompare(b.key));
}

/** how many of a region go to this final by the table */
function slots(e, region) {
  if (e.kind === "ewc") return 0;
  if (e.mode !== 3) return FINALS.includes(region) ? 1 : 0;
  return SLOTS[region] || 0;
}
const fieldSize = (e) => (e.kind === "worlds" ? (e.mode === 3 ? 20 : 4) : 16);

function lcqWinners(r, season) {
  const c = Object.values(r.circuit || {}).find((x) => x.season === season && x.kind === "lcq");
  return (c?.points || []).filter((x) => x.place === 1 && !(x.key === "user" && r.club));
}

/** the teams that are in, best first: [{ ...row, how: "direct" | "lcq" }]. withMe false: you do not play, your region's next team does */
function seeds(r, e, withMe = true) {
  const rows = standings(r, e).filter((x) => x.points > 0 && (withMe || x.key !== "user"));
  if (e.kind === "ewc") return rows.slice(0, 16).map((x) => ({ ...x, how: "direct" }));
  const list = regions.flatMap((reg) => rows.filter((x) => x.region === reg).slice(0, slots(e, reg))).map((x) => ({ ...x, how: "direct" }));
  if (e.kind === "worlds" && e.mode === 3)
    for (const w of lcqWinners(r, e.season)) if ((withMe || w.key !== "user") && !list.some((x) => x.key === w.key)) list.push({ ...w, points: rows.find((x) => x.key === w.key)?.points || 0, how: "lcq" });
  return list.sort((a, b) => Number(a.how === "lcq") - Number(b.how === "lcq") || b.points - a.points || b.wins - a.wins || a.best - b.best || a.key.localeCompare(b.key));
}

/** the regions that get a Last Chance Qualifier: the most points per team at the two Majors */
function lcqRegions(r, season) {
  const majors = Object.values(r.circuit || {}).filter((x) => x.season === season && x.kind === "major").sort((a, b) => a.split - b.split);
  if (!majors.length) return FINALS.slice();
  const score = regions.map((reg) => {
    const mine = majors.map((m) => m.points.filter((x) => x.region === reg));
    const all = mine.flat(), best = (m) => Math.max(0, ...m.map((x) => x.points));
    return { reg, mean: all.length ? all.reduce((n, x) => n + x.points, 0) / all.length : 0, top: mine.reduce((n, m) => n + best(m), 0), last: best(mine.at(-1)) };
  });
  return score.sort((a, b) => b.mean - a.mean || b.top - a.top || b.last - a.last || regions.indexOf(a.reg) - regions.indexOf(b.reg)).slice(0, LCQ_REGIONS).map((x) => x.reg);
}
const played = (r, season, test) => Object.values(r.circuit || {}).filter((x) => x.season === season && test(x) && official(r, x)).length;

/** why you are not in this final or qualifier ("" when you are) */
function qualified(r, e) {
  if (e.kind === "lcq") {
    if (played(r, e.season, (x) => x.kind === "major") < 2) return "Waiting for both Majors";
    if (!lcqRegions(r, e.season).includes(r.region)) return "The Last Chance Qualifier is only for the four strongest regions of the Majors";
    return seeds(r, { ...e, kind: "worlds" }).some((x) => x.key === "user") ? "Already qualified for the World Championship" : "";
  }
  if (e.tier !== "S") return "";
  if (e.kind === "major" && played(r, e.season, counts(e)) < 3) return "Waiting for all three Opens of this split";
  if (e.kind === "worlds" && e.mode === 3 && played(r, e.season, (x) => x.kind === "major") < 2) return "Waiting for both Majors";
  if (seeds(r, e).some((x) => x.key === "user")) return "";
  if (e.kind === "major") return "Earn RLCS points in this split’s three Opens";
  if (e.kind === "ewc") return "EWC Qualifier required";
  if (e.mode === 3) return "Not enough season points. The Last Chance Qualifier is the other way in";
  return FINALS.includes(r.region) ? `Win the ${e.mode}v${e.mode} Open of your region` : `The ${e.mode}v${e.mode} World Championship has no place for this region`;
}

// ------------------------------------------------------------------ one event

const isRlcs = (e) => Boolean(e.kind);
const soloFromTeamMmr = (m) => Math.round(900 + Math.max(0, (Number(m) || 1450) - 1050) * 0.62);

function playerCard(m, mode) {
  const mKey = "mmr" + mode, pKey = "peak" + mode;
  const mmr = Math.round(Number(m[mKey] || (mode === 1 ? soloFromTeamMmr(m.mmr2 || m.mmr) : m.mmr2 || m.mmr)) || (mode === 1 ? 1150 : 1450));
  const peak = Math.round(Number(m[pKey] || (mode === 1 ? mmr + 45 : Math.max(mmr, m.peakMmr || mmr + 55))) || mmr + 45);
  return {
    playerId: m.playerId ?? null,
    name: m.name,
    mmr,
    peakMmr: Math.max(mmr, peak),
    portraitFile: m.portraitFile || null,
    club: m.club || null,
    clubTag: m.clubTag || null,
  };
}

/** the teams (or individual 1v1 players) of a region that play an open event: its clubs and the strongest without one */
function field(r, e, region, size, first = [], members = null) {
  const mode = Number(e.mode) || 3;
  const regLow = String(region || "EU").toLowerCase();
  const isD1C1 = e.filter === "D1–C1";
  const isCap = e.filter === "C2–GC2";
  const capLo = isD1C1 ? (mode === 1 ? 810 : 835) : isCap ? (mode === 1 ? 1050 : 1195) : 0;
  const capHi = isD1C1 ? (mode === 1 ? 1049 : 1194) : isCap ? (mode === 1 ? 1289 : 1714) : 9999;
  const rand = seeded(e.id + region);

  // 1v1 tournaments draw individual players on the 1v1 MMR scale (never 3v3 clubs at 1450+ MMR!)
  if (mode === 1) {
    const target = isD1C1 ? 930 : ({ G: 1150, D: 1250, C: 1350, B: 1460, A: 1640, S: 1740 }[e.tier] || 1150);
    const pool = [], seen = new Set([String(r.name || "").toLowerCase()]);
    const addSolo = (p) => {
      if (!p || !p.name) return;
      const low = p.name.toLowerCase();
      if (seen.has(low)) return;
      seen.add(low);
      pool.push({ ...p, region });
    };
    const regMembers = Array.isArray(members)
      ? members.filter((m) => m && m.name && String(m.region || "").toLowerCase() === regLow && (Number(m.mmr1) || 0) > 0)
      : [];
    // Respect D1-C1 / C2-GC2 caps and keep Community 1v1 free of top SSL pros
    let cand = regMembers;
    if (isD1C1 || isCap) {
      const capped = cand.filter((m) => m.mmr1 >= capLo && m.mmr1 <= capHi);
      if (capped.length >= size) cand = capped;
    } else if (e.tier === "G") {
      const grass = cand.filter((m) => !m.pro && m.mmr1 >= 1020 && m.mmr1 <= 1320);
      if (grass.length >= size) cand = grass;
    }
    for (const m of cand) {
      const raw1 = Math.round(Number(m.mmr1) || target);
      const mmr1 = isD1C1 || isCap ? Math.max(capLo, Math.min(capHi, raw1)) : raw1;
      const peak1 = Math.round(Number(m.peak1) || Math.max(mmr1, mmr1 + 45));
      const isClubPro = Boolean(m.club && m.clubId != null && e.tier !== "G");
      addSolo({
        key: m.playerId != null ? `${region}:p:${m.playerId}` : `${region}:m:${m.name}`,
        name: m.name,
        mmr: mmr1,
        peakMmr: Math.max(mmr1, peak1),
        solo: !isClubPro,
        clubId: isClubPro ? m.clubId : null,
        org: Boolean(m.club),
        roster: [playerCard({ ...m, mmr1, peak1 }, 1)],
      });
    }
    if (pool.length < size) {
      for (const t of r.world?.extendedTeams || []) {
        if (t.region !== regLow) continue;
        for (const p of t.players || []) {
          const raw = soloFromTeamMmr(p.mmr || t.mmr || 1450);
          const mmr1 = isD1C1 || isCap ? Math.max(capLo + 5, Math.min(capHi - 5, raw)) : e.tier === "G" ? Math.min(1300, raw) : raw;
          const peak1 = mmr1 + 45;
          addSolo({
            key: `${region}:ep:${p.name}`,
            name: p.name,
            mmr: mmr1,
            peakMmr: peak1,
            solo: true,
            clubId: null,
            org: !t.orgless,
            roster: [{ playerId: null, name: p.name, mmr: mmr1, peakMmr: peak1, portraitFile: p.portraitFile || null, club: t.orgless ? null : t.name, clubTag: t.tag || null }],
          });
        }
      }
    }
    for (let i = 0; pool.length < size; i++) {
      const raw = Math.round((isRlcs(e) ? 1320 : target) + (rand() - 0.5) * 140);
      const mmr1 = isD1C1 || isCap ? Math.max(capLo + 5, Math.min(capHi - 5, raw)) : raw;
      const nm = `${regLow}_duel_${i + 1}`;
      addSolo({
        key: `${region}:solo:${i}`,
        name: nm,
        mmr: mmr1,
        peakMmr: mmr1 + 45,
        solo: true,
        clubId: null,
        org: false,
        roster: [{ playerId: null, name: nm, mmr: mmr1, peakMmr: mmr1 + 45, portraitFile: null, club: null, clubTag: null }],
      });
    }
    const rank = isRlcs(e)
      ? (t) => (first.includes(t.key) ? -1e6 + first.indexOf(t.key) : -(t.mmr + rand() * 110))
      : (t) => Math.abs(target - t.mmr) + rand() * 120 + ((isD1C1 || isCap) && (t.mmr < capLo || t.mmr > capHi) ? 900 : 0);
    return pool.map((t) => [rank(t), t]).sort((a, b) => a[0] - b[0]).slice(0, size).map((x) => x[1]);
  }

  const w = r.world?.[region], pool = [], seen = new Set(r.club ? [] : [r.teamName]);
  const byClub = new Map(), regFree = [];
  if (Array.isArray(members) && members.length) {
    for (const m of members) {
      if (!m || !m.name || m.name === r.name) continue;
      if (m.club) {
        const k = m.club.toLowerCase();
        if (!byClub.has(k)) byClub.set(k, []);
        byClub.get(k).push(m);
      }
      if (m.stackName && String(m.region || "").toLowerCase() === regLow) {
        const k = m.stackName.toLowerCase();
        if (!byClub.has(k)) byClub.set(k, []);
        byClub.get(k).push(m);
      }
      if (String(m.region || "").toLowerCase() === regLow && !m.pro) regFree.push(m);
    }
  }
  const mKey = "mmr" + mode;
  const inCup = new Set(); // everybody plays for one team only
  const pickFreeRoster = (teamName, mmrHint) => {
    if (!regFree.length) return null;
    const pr = seeded(`ros:${e.id}:${region}:${teamName}`);
    const free = regFree.filter((m) => !inCup.has(m.name));
    const near = free.filter((m) => Math.abs((Number(m[mKey] || m.mmr2 || m.mmr) || 1450) - mmrHint) <= 220);
    const src = near.length >= mode ? near : free;
    if (src.length < mode) return null;
    const picked = [], used = new Set();
    for (let k = 0; k < mode * 8 && picked.length < mode; k++) {
      const m = src[Math.floor(pr() * src.length)];
      if (m && !used.has(m.name)) { used.add(m.name); picked.push(playerCard(m, mode)); }
    }
    if (picked.length < mode) return null;
    for (const n of used) inCup.add(n);
    return picked;
  };
  const add = (t) => {
    if (!t.name || seen.has(t.name)) return;
    seen.add(t.name);
    let roster = t.roster || null;
    if (!roster && byClub.size) {
      const found = byClub.get(t.name.toLowerCase());
      if (found && found.length >= mode) {
        roster = found
          .slice()
          .sort((a, b) => (Number(b[mKey] || b.mmr2 || b.mmr) || 0) - (Number(a[mKey] || a.mmr2 || a.mmr) || 0))
          .slice(0, mode)
          .map((m) => playerCard(m, mode));
      }
    }
    pool.push({ ...t, ...(roster ? { roster } : {}), region });
  };
  for (let i = 0; i < (w?.slots.length || 0); i++)
    if (!w.slots[i][3]) {
      const c = w.clubs[i];
      add({ key: c?.id != null ? region + ":club:" + c.id : region + ":name:" + w.names[i], name: w.names[i], clubId: c?.id, mmr: w.slots[i][0], org: !!c });
    }
  for (const t of r.world?.extendedTeams || [])
    if (t.region === regLow) {
      const extRoster = Array.isArray(t.players) && t.players.length >= mode
        ? t.players.slice(0, mode).map((p) => {
            const liveM = byClub.get((t.signedOrg || t.name || "").toLowerCase())?.find((x) => x.name.toLowerCase() === String(p.name).toLowerCase());
            if (liveM) return playerCard(liveM, mode);
            const mmr = Math.round(Number(p.mmr || t.mmr) || 1550);
            return { playerId: null, name: p.name, mmr, peakMmr: mmr + 65, portraitFile: p.portraitFile || null, club: t.orgless ? null : (t.signedOrg || t.name), clubTag: t.tag || null };
          })
        : null;
      add({ key: region + ":ext:" + t.name, name: t.signedOrg || t.name, tag: t.tag || null, mmr: t.mmr || 1600, org: !t.orgless, ...(extRoster ? { roster: extRoster } : {}) });
    }
  const target = isD1C1 ? 1020 : { G: 1450, D: 1640, C: 1820, B: 1960, A: 2250, S: 2300 }[e.tier];
  for (let i = 0; pool.length < size; i++) add({ name: region + " Reserve " + i, key: region + ":reserve:" + i, mmr: isRlcs(e) ? 1500 : target });
  // a community cup draws teams of its level; an Open is won by whoever is strong: the best of the region get this far
  const rank = isRlcs(e)
    ? (t) => (first.includes(t.key) ? -1e6 + first.indexOf(t.key) : -(t.mmr + rand() * 160))
    : (t) => Math.abs(target - t.mmr) + rand() * 220 + ((isD1C1 || isCap) && (t.mmr < capLo || t.mmr > capHi) ? 900 : 0);
  const chosen = pool.map((t) => [rank(t), t]).sort((a, b) => a[0] - b[0]).slice(0, size).map((x) => x[1]);
  if (isD1C1 || isCap) {
    for (const t of chosen) {
      t.mmr = Math.max(capLo, Math.min(capHi, Math.round(t.mmr || target)));
      if (Array.isArray(t.roster)) {
        for (const p of t.roster) {
          p.mmr = Math.max(capLo, Math.min(capHi, Math.round(p.mmr || t.mmr)));
          p.peakMmr = Math.max(p.mmr, Math.round(p.peakMmr || p.mmr + 50));
        }
      }
    }
  }
  // Attach real-player rosters to any chosen non-club stack that didn't match by name
  if (regFree.length) {
    for (const p of [...chosen.flatMap((t) => t.roster || []), ...(r.stack || []).map((name) => ({ name }))]) inCup.add(p.name);
    for (const t of chosen) {
      if (!t.roster) {
        const ros = pickFreeRoster(t.name, t.mmr || target);
        if (ros) t.roster = ros;
      }
    }
  }
  return chosen;
}

/** the eight teams that start in the Swiss stage: the best of the split so far, none in Opens 1 and 4 */
function byesOf(r, e, region) {
  if (e.kind !== "open" || e.mode !== 3 || e.index % 3 === 1) return [];
  return standings(r, { season: e.season, kind: "major", mode: 3, split: e.split }).filter((x) => x.region === region && x.points > 0).slice(0, 8);
}

function start(r, e, roster, region = e.region, members = null) {
  if (e.kind === "lcq") {
    const regs = lcqRegions(r, e.season);
    if (!regs.includes(region)) region = regs[0];
  }
  const hasMyTeam = Boolean(r.club || (Array.isArray(r.stack) && r.stack.length > 0 && r.teamName && r.teamName.toLowerCase() !== "free agent"));
  const meName = hasMyTeam ? (r.club || r.teamName) : r.name;
  const me = roster ? { key: "user", name: meName, solo: !hasMyTeam, region: r.region || region, mmr: r["mmr" + e.mode] || (e.mode === 1 ? 1150 : r.mmr), core: roster.map((p) => p.id) } : null;
  let teams, phases, byes = [];
  if (e.tier === "S") {
    const list = seeds(r, e, Boolean(me)), size = fieldSize(e);
    teams = list.filter((x) => (me ? true : x.key !== "user")).map(({ parts, points, wins, best, last, how, place, ...x }) => (x.key === "user" ? me : { ...x, org: x.clubId != null }));
    if (me && !teams.includes(me)) teams[Math.min(teams.length, size - 1)] = me;
    // a place nobody can take goes to the next best of the season
    for (const x of standings(r, e)) if (teams.length < size && x.key !== "user" && !teams.some((y) => y.key === x.key)) teams.push({ key: x.key, name: x.name, region: x.region, clubId: x.clubId, mmr: x.mmr, org: x.clubId != null });
    if (teams.length < size) return null;
    teams = teams.slice(0, size);
    phases = phasesOf(e, e.kind === "worlds" && e.mode === 3 ? teams.slice(0, 12).map((x) => x.key) : []);
    byes = phases[1]?.byes || [];
  } else if (isRlcs(e)) {
    const top = byesOf(r, e, region).map((x) => x.key), size = top.length === 8 ? 56 : 64;
    const mine = me && region === (e.kind === "lcq" ? region : r.region || region);
    const out = e.kind === "lcq" ? new Set(seeds(r, { ...e, kind: "worlds" }).map((x) => x.key)) : new Set();
    teams = field(r, e, region, size + out.size, top.filter((k) => k !== "user"), members).filter((x) => !out.has(x.key)).slice(0, size - Number(Boolean(mine)));
    if (mine) teams.push(me);
    byes = top.length === 8 ? top.filter((k) => teams.some((x) => x.key === k)) : [];
    // a seeded team that is not there any more: the next strongest takes its place, so the numbers stay even
    if (top.length === 8) for (const x of teams) if (byes.length < 8 && !byes.includes(x.key) && x.key !== "user") byes.push(x.key);
    phases = phasesOf(e, byes);
  } else if (e.stages[0] === "Open Qualifiers" && e.stages.length >= 4) {
    // Oversubscribed tournament: more entrants than main-bracket slots!
    // Top MMR teams earn direct byes into the main bracket (Round of 16 / Playoffs); lower MMR teams play Open Qualifiers for the remaining slots.
    const mainSize = 2 ** (e.stages.length - 1);
    const byeCount = Math.floor(mainSize / 2);
    const qualSize = mainSize; // qualSize lower seeds play 1 round (win 1 / loss 1) -> mainSize/2 advance to join byeCount = mainSize!
    const totalSize = byeCount + qualSize;
    teams = field(r, e, region, totalSize - Number(Boolean(me)), [], members);
    if (me) teams.push(me);
    teams.sort((a, b) => (b.mmr || 0) - (a.mmr || 0) || String(a.key).localeCompare(String(b.key)));
    byes = teams.slice(0, byeCount).map((x) => x.key);
    phases = [
      { type: "rec", name: "Open Qualifiers", win: 1, loss: 1, groups: 1, place: [totalSize, totalSize] },
      { type: "ko", byes },
    ];
  } else {
    const size = 2 ** e.stages.length;
    teams = field(r, e, region, size - Number(Boolean(me)), [], members);
    const rand = seeded("draw:" + e.id + region);
    for (let i = teams.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [teams[i], teams[j]] = [teams[j], teams[i]];
    }
    if (me) teams.unshift(me);
    phases = [{ type: "ko", drawn: true }];
  }
  const strength = (a, b) => (b.mmr || 0) - (a.mmr || 0);
  const order = teams.filter((x) => !byes.includes(x.key));
  if ((isRlcs(e) && e.tier !== "S") || byes.length) order.sort(strength);
  const t = Bracket.create({ teams, phases, region, seeds: order.map((x) => x.key), extra: { fieldQuality: teams.filter((x) => x.org).length / teams.length, ...(byes.length && !isRlcs(e) ? { oversubscribed: true, byeCount: byes.length, totalEntrants: teams.length } : {}) } });
  if (me && Bracket.inIt(t, "user")) wait(t, e);
  return t;
}

const seedOf = (t, e) => e.id + t.region;
/** the other matches go on until yours is up */
function wait(t, e) {
  while (!Bracket.over(t) && Bracket.inIt(t, "user") && !Bracket.opponent(t)) Bracket.advance(t, seedOf(t, e));
}
/** where the user stands: { stageIdx, label, opponent, bestOf }, null when the run is over */
function where(t, e) {
  if (!t || Bracket.over(t) || !Bracket.inIt(t, "user")) return null;
  const s = Bracket.stage(t);
  let idx = e.stages.indexOf(s.stage);
  // single elimination: counted from the end, whatever the stages of this cup are called
  if (s.left) idx = e.stages.length - Math.log2(s.left);
  idx = Math.max(0, idx);
  const finals = PLAYOFFS.includes(s.stage) && e.bestOfFinals;
  return { stageIdx: idx, label: s.left ? e.stages[idx] : s.label, opponent: Bracket.opponent(t), bestOf: finals ? e.bestOfFinals : e.bestOf || 3 };
}
function next(t, e, win) {
  Bracket.advance(t, seedOf(t, e), win);
  wait(t, e);
  return where(t, e);
}

function finish(r, e, t) {
  if (!t || record(r, e) || r.circuit?.[e.id]) return;
  const points = [];
  const complete = (draw) => {
    while (!Bracket.over(draw)) Bracket.advance(draw, seedOf(draw, e));
    for (const x of [{ ...Bracket.teamOf(draw, draw.winner), place: 1 }, ...draw.out]) points.push({ name: x.name, key: x.key, core: x.core, clubId: x.clubId, mmr: x.mmr, region: x.region, place: x.place, points: pointsFor(e, x.place) });
  };
  complete(t);
  const elsewhere = e.kind === "lcq" ? lcqRegions(r, e.season) : isRlcs(e) && e.tier === "A" ? regions : [];
  for (const reg of elsewhere) if (reg !== t.region) complete(start(r, e, null, reg));
  if (isRlcs(e)) {
    const byKey = new Map(points.map((p) => [p.key, p]));
    if (e.kind === "open" && e.mode === 3)
      for (const club of r.world?.extendedTeams || []) {
        const row = byKey.get(club.region.toUpperCase() + ":ext:" + club.name);
        if (row) club.top32 = row.place <= 32 ? (club.top32 || 0) + 1 : 0;
      }
    r.circuit ||= {};
    r.circuit[e.id] = {
      season: e.season, mode: e.mode, kind: e.kind, split: e.split, index: e.index || 0, title: e.title, end: e.end,
      // the table needs who scored; the rest of 448 teams would only make the save bigger
      points: points.filter((x) => x.place <= (e.kind === "worlds" ? 20 : 16) || x.key === "user"),
      winner: Bracket.teamOf(t, t.winner).name,
    };
    for (const [id, x] of Object.entries(r.circuit)) if (x.season < e.season - 1) delete r.circuit[id];
  }
  return {
    champion: Bracket.teamOf(t, t.winner).name,
    fieldQuality: t.fieldQuality,
    points: points.find((x) => x.key === "user"),
    log: t.log,
    names: Object.fromEntries(t.teams.map((x) => [x.key, x.name])),
  };
}

// ------------------------------------------------------------------ one season with the clubs

/** a club of the career as a row of the scene */
function clubRow(r, t) {
  const region = String(t.region).toUpperCase(), w = r.world?.[region];
  return { name: t.name, key: region + ":club:" + t.id, clubId: t.id, region, mmr: w?.slots?.[w.clubs.findIndex((x) => x?.id === t.id)]?.[0] || 2200 };
}

/** the career's Last Chance Qualifier sends its first four to Worlds; a place you won yourself stays yours */
function settleLcq(r, state, c, order) {
  const mine = c.points.some((x) => x.key === "user" && x.place === 1);
  const direct = new Set(seeds(r, { kind: "worlds", mode: 3, season: c.season, tier: "S" }).filter((x) => x.how === "direct").map((x) => x.key));
  const old = c.points.filter((x) => x.place === 1 && x.key !== "user");
  const next = [...order].sort((a, b) => a[1] - b[1]).slice(0, LCQ_REGIONS).map(([id]) => (state.teams || []).find((t) => t.id === id)).filter((t) => t && !t.rlcFreeAgent);
  const rows = next.map((t) => ({ ...clubRow(r, t), place: 1, points: 0 })).filter((x) => !direct.has(x.key));
  const win = [...rows, ...old.filter((x) => !rows.some((y) => y.key === x.key))].slice(0, LCQ_REGIONS - Number(mine));
  c.points = [...c.points.filter((x) => !old.includes(x) && !win.some((y) => y.key === x.key)), ...win];
  c.winner = (c.points.find((x) => x.place === 1 && x.region === r.region) || win[0])?.name || c.winner;
  c.settled = true;
}

/** the clubs' order in an event of the career: Map club id -> rank. null: that event is not over yet */
const careerEvent = (state, c) => (state.events || []).find((e) => e && e.kind === c.kind && (["worlds", "lcq"].includes(c.kind) || Number(e.index) === c.index));

/** was the user on the pitch for his club in this event of the career? null: the career has no line-ups of it */
function appeared(state, c) {
  const ev = careerEvent(state, c), club = state.userTeamId;
  const games = ev ? (state.fixtures || []).filter((f) => f && f.eventId === ev.id && (f.homeId === club || f.awayId === club)).flatMap((f) => f.games || []) : [];
  const lines = games.flatMap((g) => [...(g.homeLines || []), ...(g.awayLines || [])]);
  return lines.length ? lines.some((x) => x.id === state.userPlayerId) : null;
}

function careerOrder(r, state, c) {
  const ev = careerEvent(state, c);
  if (!ev || ev.stage !== "done" || !ev.standings?.length) return null;
  const order = new Map(ev.standings.map((x) => [x.teamId, x.placement]));
  if (c.kind !== "open") return order;
  // the career keeps only points for the other regions: what a club gained since the last Open is its result
  const total = state.splitRanking?.[c.split] || {}, before = r.rlcs?.seen?.season === c.season && r.rlcs.seen.split === c.split ? r.rlcs.seen.points : {};
  const home = new Set(order.keys());
  Object.entries(total)
    .map(([id, n]) => [Number(id), n - (before[id] || 0), n])
    .filter(([id, gain]) => !home.has(id) && gain > 0)
    .sort((a, b) => b[1] - a[1] || b[2] - a[2] || a[0] - b[0])
    .forEach(([id], i) => order.set(id, 100 + i));
  return order;
}

/**
 * The clubs play the same Opens, Majors and Worlds in the career. Once such an event is over there, the clubs' places
 * in the scene follow it, so every table of the hub says the same. You keep the place you played for,
 * and so does the team that beat you in a final. Returns the records that changed.
 */
function settle(r, state) {
  const changed = [];
  let seen = null;
  if (!r.rlcs || Number(state?.season || 1) !== r.rlcs.season) return changed;
  for (const [id, c] of Object.entries(r.circuit || {})) {
    if (c.settled || c.season !== r.rlcs.season || c.mode !== 3 || !["open", "major", "lcq", "worlds"].includes(c.kind)) continue;
    const order = careerOrder(r, state, c);
    if (!order) continue;
    const rank = (x) => order.get(x.clubId) ?? 999;
    if (c.kind === "lcq") {
      settleLcq(r, state, c, order);
      changed.push({ id, winner: c.winner, title: c.title });
      continue;
    }
    // your own final counts: whoever beat you in it has won the event
    const me = c.points.find((x) => x.key === "user");
    const beat = me?.place === 2 ? c.points.find((x) => x.place === 1 && (c.kind !== "open" || x.region === me.region)) : null;
    for (const only of c.kind === "open" ? regions : [null]) {
      // an Open is settled region by region, a Major or Worlds as a whole. Who played it in the career comes first
      const rows = c.points.filter((x) => (!only || x.region === only) && x.key !== "user" && x !== beat && x.place <= 20).sort((a, b) => a.place - b.place);
      const places = rows.map((x) => x.place);
      let clubs = rows.slice();
      for (const t of state.teams || [])
        if (order.has(t.id) && !t.rlcFreeAgent && !t.national && t.id !== beat?.clubId && (!only || String(t.region).toUpperCase() === only) && !clubs.some((x) => x.clubId === t.id)) clubs.push(clubRow(r, t));
      clubs = clubs.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]).slice(0, places.length);
      const rest = c.points.filter((x) => !rows.includes(x));
      c.points = [...rest, ...clubs.map((x, i) => ({ ...x, place: places[i], points: pointsFor(c, places[i]) }))];
    }
    const home = c.points.filter((x) => x.place === 1 && (c.kind !== "open" || x.region === r.region))[0];
    if (home) c.winner = home.name;
    c.settled = true;
    if (c.kind === "open") seen = { season: c.season, split: c.split, points: { ...(state.splitRanking?.[c.split] || {}) } };
    changed.push({ id, winner: c.winner, title: c.title });
  }
  if (seen) r.rlcs.seen = seen;
  return changed;
}

// ------------------------------------------------------------------ what the pages show

/** the events of the season in order: { title, kind, mode, split, index, start, done } */
function path(r, season = plan(r).season) {
  const p = plan(r), region = String(r.region || "EU").toUpperCase();
  const events = p.season === season ? p.events : Object.values(r.circuit || {}).filter((x) => x.season === season).map((x) => ({ ...x, start: x.end }));
  return events.map((x) => ({ title: name(x, region), kind: x.kind, mode: x.mode, split: x.split || 0, index: x.index || 0, season, tier: ["major", "worlds", "ewc"].includes(x.kind) ? "S" : "A", start: x.start, own: Boolean(x.own), done: x.own ? (x.winner ? { winner: x.winner, points: x.me ? [{ key: "user", place: x.me, points: 0 }] : [] } : null) : record(r, { ...x, season }) }));
}

/** the rule of a final: { size, slots: { region: n }, lcq } */
function places(e) {
  return { size: fieldSize(e), slots: Object.fromEntries(regions.map((x) => [x, slots(e, x)])), lcq: e.kind === "worlds" && e.mode === 3 ? LCQ_REGIONS : 0 };
}

/**
 * One qualification table as a page needs it: who has how many points from which event, where the line is, and
 * whether it can still change. `e`: { kind: "major" | "worlds" | "ewc", mode, split, season }.
 */
function table(r, e) {
  const wanted = counts(e), events = path(r, e.season).filter(wanted), all = standings(r, e);
  const inIt = new Map(seeds(r, e).map((x) => [x.key, x.how]));
  const left = events.filter((x) => !x.done || !official(r, x.done)).length, seen = {};
  const own = r.club ? all.find((x) => x.name === r.club && x.clubId != null)?.key : "user";
  const rows = all.map((x, i) => ({
    key: x.key, me: x.key === own, name: x.name, region: x.region, points: x.points, wins: x.wins, best: x.best, place: i + 1, regionPlace: (seen[x.region] = (seen[x.region] || 0) + 1), parts: x.parts, how: inIt.get(x.key) || null,
  }));
  // a team that won the Last Chance Qualifier without a single point before is in the field, so it is in the table
  for (const [key, how] of inIt) if (how === "lcq" && !rows.some((x) => x.key === key)) {
    const w = lcqWinners(r, e.season).find((x) => x.key === key);
    rows.push({ key, me: key === own, name: w.name, region: w.region, points: 0, wins: 0, best: 99, place: rows.length + 1, regionPlace: (seen[w.region] = (seen[w.region] || 0) + 1), parts: [], how });
  }
  const me = rows.find((x) => x.me) || null;
  // the line the user has to reach: the last place of the own region (EWC: of the field)
  const direct = rows.filter((x) => x.how === "direct" && (e.kind === "ewc" || x.region === r.region));
  const need = e.kind === "ewc" ? 16 : slots(e, r.region);
  const line = need && direct.length >= need ? direct[need - 1].points : null;
  const keep = rows.filter((x) => x.how || x.regionPlace <= 10 || x.me);
  return {
    id: [e.kind, e.mode, e.split || 0].join("-"), ...e, rule: places(e), left, final: events.length > 0 && !left,
    sources: events.map((x) => ({ title: x.title, start: x.start, done: !!x.done })), line, gap: me && line != null ? me.points - line : null, me, teams: rows.length, rows: keep,
  };
}
/** every table of a season the scene plays for */
function tables(r, season) {
  return [
    { kind: "major", mode: 3, split: 1 }, { kind: "major", mode: 3, split: 2 }, { kind: "worlds", mode: 3 },
    { kind: "worlds", mode: 1 }, { kind: "worlds", mode: 2 }, { kind: "ewc", mode: 3 },
  ]
    // no points and no table where the career plays the event itself
    .filter((x) => x.kind !== "worlds" || x.mode === 3 || !plan(r).events.some((e) => e.own && e.mode === x.mode))
    .map((x) => table(r, { ...x, season }));
}

// ------------------------------------------------------------------ saves from before

/**
 * Before revision 5 the scene had a season of its own: six "Regionals" in invented weeks, other points, wildcards. What
 * was played stays played: Regional 1-3 of a split are Opens of that split, with the points their places are worth.
 */
function convert(r, season) {
  const old = Object.values(r.circuit || {});
  const last = Math.max(0, ...old.map((x) => x.season || 0), 1 + Math.floor(Math.max(0, daysBetween(r.since || r.day, r.day || r.since)) / 364));
  for (const c of old) {
    if (c.index != null) continue;
    c.season = season - (last - c.season);
    const no = Number(/Regional (\d)/.exec(c.title || "")?.[1]) || 1;
    if (c.kind === "regional") {
      c.index = (c.split - 1) * 3 + no;
      c.kind = "open";
    } else c.index = c.kind === "major" ? c.split : 0;
    c.title = name({ ...c, name: c.kind === "major" ? ["Boston Major", "Paris Major"][c.split - 1] : undefined }, r.region);
    c.points = c.points.map((x) => ({ ...x, clubId: x.clubId ?? (Number(/:club:(\d+)$/.exec(x.key)?.[1]) || undefined) })).filter((x) => x.place <= 16 || x.key === "user").map((x) => ({ ...x, points: pointsFor(c, x.place) }));
    c.settled = true;
  }
}

module.exports = {
  scheduled, catchUp, official, standings, seeds, qualified, start, next, finish, path, table, tables, POINTS, SLOTS, sync, settle, appeared, plan, splitAt, where, record, pointsFor, prizeFor, prizeTable, lcqRegions, convert, stagesOf, isRlcs,
  adopt: Bracket.adopt, lastLife: Bracket.lastLife, possible: Bracket.possible, opponent: Bracket.opponent, over: Bracket.over,
};
