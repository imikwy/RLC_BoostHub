"use strict";

/**
 * The season circuit (pure logic, no game access): the events around the game's own RLCS season, so a career's
 * calendar is full from the first day and every season feels a bit different. Plan: docs/plans/calendar.md.
 *
 * The game schedules the RLCS backbone itself (six Opens, two Majors, the LCQ, Worlds, the 1v1/2v2 events and the
 * World Cup of nations). This file plans what real Rocket League has next to it, and nothing it does not have:
 *  - 2026: the RLCS Kick-Off (Copenhagen, December 2025), third-party cups and LANs in the gaps.
 *  - 2027: the new RLCS Club Championship: Club Open (November), Kick-Off in London (9-13 December 2026), the
 *    online regional Club League (January/February, weekly match days) and the Club Finale LAN in the USA (March).
 *  - 2028 and later: the Club Championship goes on, its cities rotate; the third-party series rotate their
 *    formats and host cities, some take a year off, and from 2028 a new series debuts every season.
 *  - special events (tier "special"): other rosters than the clubs' (captains draft, duos of different clubs, region
 *    and nation selections, age limits; mixed.js) and other formats than an upper and lower bracket (gauntlet, lives,
 *    two camps; engine.js).
 *  - the Midweek Series: one-night cups of the region through the year with points, its best eight play the finals.
 *  - free weeks: a few weeks per season stay empty on purpose, for the user's own tournaments.
 * Two modes, picked when the career is made: "realistic" (as many events as the real scene has) and "advanced"
 * (a denser circuit: more cups and invitationals, bigger prize pools, one free week less).
 *
 * A planned event becomes a tournament of the tournaments plugin (`instantiate`, an "ai" tournament run by its
 * organizer) a few weeks before it starts: from then on it is an ordinary tournament (invitations, real match
 * days, prize money, titles, news, memory). Before that it is only an entry in the calendar.
 */

const T = require("./logic");
const MIX = require("./mixed");
const E = require("../ewc/engine");
const { addDays, daysBetween, cmpDate } = E.dates;

const L = (de, en) => ({ de, en });
const MODES = ["realistic", "advanced"];
const PLAN_VERSION = 2;

// ------------------------------------------------------------------ dates

const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
/** "MM-DD" of the season that ends in `year`: October to December belong to the year before */
const at = (year, md) => `${Number(md.slice(0, 2)) >= 10 ? year - 1 : year}-${md}`;
const overlaps = (a1, a2, b1, b2) => cmpDate(a1, b2) <= 0 && cmpDate(b1, a2) <= 0;

/** a small repeatable random source */
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}
const hash = (str) => {
  let h = 2166136261;
  for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
};

// ------------------------------------------------------------------ places

/** host cities by region (cities that have had or bid for Rocket League LANs) */
const CITIES = {
  eu: ["Copenhagen", "Paris", "London", "Lyon", "Stockholm", "Madrid", "Amsterdam", "Katowice", "Cologne"],
  na: ["Boston", "Fort Worth", "Las Vegas", "Raleigh", "Los Angeles", "Atlanta", "Montreal"],
  sam: ["São Paulo", "Rio de Janeiro", "Buenos Aires", "Santiago"],
  mena: ["Riyadh", "Jeddah", "Dubai", "Casablanca"],
  oce: ["Sydney", "Melbourne", "Auckland", "Brisbane"],
  apac: ["Tokyo", "Seoul", "Singapore", "Bangkok"],
  ssa: ["Johannesburg", "Cape Town", "Nairobi", "Lagos"],
};
/** where the international events go (the big scene's cities) */
const WORLD_CITIES = ["London", "Paris", "Copenhagen", "Boston", "Fort Worth", "Riyadh", "Stockholm", "Las Vegas", "Sydney", "Lyon"];
const FINALE_CITIES = ["Fort Worth", "Boston", "Las Vegas", "Raleigh", "Atlanta", "Los Angeles"];
const KICKOFF_CITIES = ["London", "Copenhagen", "Paris", "Stockholm", "Lyon", "Madrid"];
/** the Club Finale's places per region (16 in all) */
const FINALE_QUOTA = { eu: 4, na: 4, mena: 2, sam: 2, apac: 2, oce: 1, ssa: 1 };
/** the Club League's size per region (Epic: 12 in Europe and North America, 8 elsewhere) */
const LEAGUE_SIZE = { eu: 12, na: 12 };
/** the four regions with a Kick-Off place from the Club Opens */
const KICKOFF_OPEN_REGIONS = ["eu", "na", "mena", "sam"];
const PARTNERS = 20;

// ------------------------------------------------------------------ formats

/** the formats a series can rotate through (tournaments' config) */
const FORMATS = {
  se: { type: "se", third: false },
  de: { type: "de", reset: true },
  gsl: { type: "groups", groupKind: "gsl", groups: 2, playoff: "se", third: false },
  groups: { type: "groups", groupKind: "rr", groups: 4, advance: 2, playoff: "se", third: false },
  swiss: { type: "swiss", wins: 3, losses: 3, playoff: "se", third: false },
  open: { type: "open", cutTo: 16, wins: 3, losses: 3, playoff: "se", third: false },
  ladder: { type: "ladder" },
  lives: { type: "lives", lives: 2 },
  lives3: { type: "lives", lives: 3 },
  clash: { type: "clash" },
  // groups of four, everybody against everybody; the best two of each climb a gauntlet
  "groups-ladder": { type: "groups", groupKind: "rr", groups: 2, advance: 2, playoff: "ladder", third: false },
};
const BO = {
  online: { qualifier: 1, groups: 3, swiss: 3, playoffs: 5, semi: 5, final: 7 },
  lan: { qualifier: 3, groups: 5, swiss: 5, playoffs: 7, semi: 7, final: 7 },
  small: { qualifier: 1, groups: 3, swiss: 3, playoffs: 3, semi: 5, final: 5 },
  // the show events: shorter series, a long final
  show: { qualifier: 1, groups: 3, swiss: 3, playoffs: 5, semi: 5, final: 7 },
  night: { qualifier: 1, groups: 1, swiss: 1, playoffs: 3, semi: 3, final: 5 },
};

// ------------------------------------------------------------------ the third-party series

/**
 * A series comes back every year (if picked). Prize pools in real dollars (times the career's money scale).
 * window: [from, to] as "MM-DD" for the start; startOn: weekdays it may start on (0 Sunday ... 6 Saturday).
 * tier: "intl" (an international LAN) or "region" (a cup or LAN of the user's region). size: teams.
 * entry: "invite" (the best by ranking, the user if he is among them), "open" (open sign-up: the user is
 * always asked). formats: rotated by year. from: the first year it exists (a debut).
 */
const SERIES = {
  "winter-cup": { name: "Winter Cup", tier: "region", teamSize: 3, size: 16, lan: false, prize: 20000, formats: ["de", "swiss", "gsl"], window: ["12-12", "12-22"], startOn: [5, 6], entry: "invite", prestige: 0.85 },
  "new-year-2v2": { name: "New Year 2v2 Cup", tier: "region", teamSize: 2, size: 16, lan: false, prize: 8000, formats: ["se", "de"], window: ["01-02", "01-12"], startOn: [6], entry: "open", prestige: 0.7 },
  "spring-clash": { name: "Spring Clash", tier: "region", teamSize: 3, size: 16, lan: true, venue: "hall", prize: 60000, formats: ["gsl", "swiss", "groups"], window: ["03-02", "03-24"], startOn: [4, 5], entry: "invite", prestige: 1.0 },
  "solo-showdown": { name: "Solo Showdown", tier: "region", teamSize: 1, size: 16, lan: false, prize: 5000, formats: ["se", "de"], window: ["04-01", "05-14"], startOn: [6], entry: "open", prestige: 0.7 },
  "summer-invitational": { name: "Summer Invitational", tier: "intl", teamSize: 3, size: 8, lan: true, venue: "arena", prize: 200000, formats: ["de", "gsl"], window: ["05-28", "06-11"], startOn: [4, 5], entry: "invite", prestige: 1.15 },
  "summer-cup": { name: "Summer Cup", tier: "region", teamSize: 3, size: 32, lan: false, prize: 25000, formats: ["open", "swiss"], window: ["06-19", "07-09"], startOn: [5, 6], entry: "open", prestige: 0.85 },
  "duo-series": { name: "Duo Series", tier: "region", teamSize: 2, size: 16, lan: false, prize: 10000, formats: ["de", "se"], window: ["07-14", "08-02"], startOn: [6], entry: "open", prestige: 0.75 },
  "autumn-arena": { name: "Autumn Arena", tier: "intl", teamSize: 3, size: 12, lan: true, venue: "arena", prize: 120000, formats: ["de", "swiss"], window: ["09-22", "10-06"], startOn: [4, 5], entry: "invite", prestige: 1.1 },
  "champions-invitational": { name: "Champions Invitational", tier: "intl", teamSize: 3, size: 8, lan: true, venue: "arena", prize: 250000, formats: ["gsl", "de"], window: ["10-18", "11-08"], startOn: [4, 5], entry: "invite", prestige: 1.2 },
  // debuts: a new series every season from 2028 (third-party LANs of the kinds the real scene has)
  "duo-masters": { name: "Duo Masters", tier: "intl", teamSize: 2, size: 16, lan: true, venue: "hall", prize: 100000, formats: ["de", "gsl"], window: ["07-10", "08-01"], startOn: [5, 6], entry: "invite", prestige: 1.0, from: 2028 },
  "midseason-invitational": { name: "Midseason Invitational", tier: "intl", teamSize: 3, size: 8, lan: true, venue: "arena", prize: 180000, formats: ["gsl", "de"], window: ["04-01", "05-14"], startOn: [4, 5], entry: "invite", prestige: 1.15, from: 2029 },
  "solo-masters": { name: "Solo Masters", tier: "intl", teamSize: 1, size: 16, lan: true, venue: "hall", prize: 50000, formats: ["de", "se"], window: ["06-15", "07-10"], startOn: [5, 6], entry: "invite", prestige: 0.95, from: 2030 },
  // creator cups: small online cups a content creator hosts (like the scene's Salt Mine or creator 2v2 cups); the host
  // is a creator of the career's own roster, another one every season ("{host}" in the name)
  "creator-2v2": { name: "{host} 2v2 Cup", host: true, tier: "region", teamSize: 2, size: 16, lan: false, prize: 3000, formats: ["se", "de"], window: ["11-14", "12-06"], startOn: [5, 6], entry: "open", prestige: 0.45 },
  "creator-1v1": { name: "{host} 1v1 Showdown", host: true, tier: "region", teamSize: 1, size: 16, lan: false, prize: 1500, formats: ["se", "de"], window: ["03-02", "03-23"], startOn: [5, 6], entry: "open", prestige: 0.4 },
  "region-masters": { name: "Region Masters", tier: "region", teamSize: 3, size: 8, lan: true, venue: "hall", prize: 80000, formats: ["gsl", "de"], window: ["01-02", "01-12"], startOn: [4, 5], entry: "invite", prestige: 1.0, from: 2031 },
};

// ------------------------------------------------------------------ the special events

/**
 * Events with other rosters or other rules than the league's. mixed: the roster rule (mixed.js); size: teams.
 * scope "region": the talents and friends of the user's region (a player of the region always gets a place, `wild`);
 * else the whole world. formats rotate by year. windows: tried in order (a second place in the year when the RLCS or
 * the Club Championship has taken the first).
 */
const SPECIALS = {
  // the season opens with friends: two players of different clubs, two lives, no bracket
  "mixed-duos": { name: "Mixed Duos", teamSize: 2, size: 16, lan: false, prize: 20000, formats: ["lives", "gsl"], windows: [["10-20", "11-02"], ["11-19", "12-03"]], startOn: [5, 6], prestige: 0.8, scope: "region", mixed: { kind: "draft", wild: true, lead: true } },
  // eight captains, one snake draft, sixteen pros on the board (the format of Twitch Rivals)
  "captains-draft": { name: "Captains Draft", teamSize: 3, size: 8, lan: true, venue: "hall", prize: 80000, formats: ["ladder", "lives"], windows: [["01-02", "01-14"], ["12-15", "12-19"]], startOn: [5, 6, 0], prestige: 1.0, mixed: { kind: "draft" } },
  "nations-showdown": { name: "Nations Showdown", teamSize: 3, size: 8, lan: true, venue: "arena", prize: 100000, formats: ["groups-ladder", "ladder"], windows: [["03-02", "03-26"], ["04-14", "05-14"]], startOn: [4, 5, 6], prestige: 1.1, mixed: { kind: "nations" } },
  "next-gen": { name: "Next Gen Cup", teamSize: 3, size: 8, lan: false, prize: 15000, formats: ["lives", "groups-ladder"], windows: [["04-14", "05-14"], ["03-02", "03-26"]], startOn: [5, 6], prestige: 0.75, scope: "region", mixed: { kind: "draft", ages: { max: 18 }, wild: true } },
  "all-star": { name: "All-Star Weekend", teamSize: 3, size: 8, lan: true, venue: "stadium", prize: 120000, formats: ["ladder", "groups-ladder"], windows: [["06-16", "07-06"], ["05-28", "06-11"]], startOn: [5, 6], prestige: 1.15, mixed: { kind: "allstar" } },
  generations: { name: "Generations Cup", teamSize: 3, size: 8, lan: false, prize: 30000, formats: ["groups-ladder", "lives"], windows: [["06-24", "07-09"], ["11-19", "12-03"]], startOn: [5, 6], prestige: 0.85, mixed: { kind: "draft", pots: "generations" } },
  // two regions, four clubs each, everybody plays everybody of the other side: every series is a point
  rivalry: { name: "{rivalry}", teamSize: 3, size: 8, lan: true, venue: "arena", prize: 150000, formats: ["clash"], windows: [["08-17", "09-10"], ["06-16", "07-08"]], startOn: [5, 6], prestige: 1.15, camps: true },
  // the region's sixteen best with their own rosters, two lives, a new draw every round
  "last-standing": { name: "Last Club Standing", teamSize: 3, size: 16, lan: false, prize: 25000, formats: ["lives", "lives3"], windows: [["11-19", "12-03"], ["07-14", "08-04"]], startOn: [5, 6], prestige: 0.9, scope: "region" },
  // debuts
  "legends-cup": { name: "Legends Cup", teamSize: 3, size: 8, lan: true, venue: "hall", prize: 60000, formats: ["ladder", "groups-ladder"], windows: [["09-22", "10-06"], ["08-17", "09-10"]], startOn: [5, 6], prestige: 0.95, from: 2028, mixed: { kind: "draft", ages: { min: 23 } } },
};
/** which special events a season has (2026 and 2027 fixed, later ones rotate; the first four are always there) */
const SPECIAL_PICKS = {
  2026: { realistic: ["captains-draft", "all-star", "rivalry", "mixed-duos", "nations-showdown", "next-gen"], advanced: ["last-standing", "generations"] },
  2027: { realistic: ["captains-draft", "all-star", "rivalry", "mixed-duos", "generations", "nations-showdown"], advanced: ["last-standing", "next-gen"] },
};
const SPECIAL_COUNT = { realistic: 6, advanced: 8 };
const SPECIAL_FIXED = ["captains-draft", "all-star", "rivalry", "mixed-duos"];

/** which two regions meet in the clash, by the user's region; two rivals take turns where there are two */
const RIVALS = {
  eu: [["eu", "na", "Atlantic Cup"], ["eu", "mena", "Mediterranean Cup"]],
  na: [["eu", "na", "Atlantic Cup"], ["na", "sam", "Americas Cup"]],
  sam: [["na", "sam", "Americas Cup"]],
  mena: [["eu", "mena", "Mediterranean Cup"]],
  apac: [["apac", "oce", "Pacific Cup"]],
  oce: [["apac", "oce", "Pacific Cup"]],
  ssa: [["mena", "ssa", "Two Seas Cup"]],
};
const REGION_NAME = { eu: "Europe", na: "North America", sam: "South America", mena: "MENA", oce: "Oceania", apac: "Asia-Pacific", ssa: "Sub-Saharan Africa" };

/**
 * The Midweek Series: one evening each, open sign-up for the region's clubs, 3v3, 2v2 and 1v1 in turn, points by
 * place (logic.js pointsFor). The finals take the best eight; the gauntlet is seeded by points, so every night counts.
 */
const NIGHTS = {
  realistic: [["11-04", "11-13"], ["12-09", "12-17"], ["02-04", "02-18"], ["03-10", "03-26"], ["05-05", "05-19"], ["06-24", "07-09"], ["07-21", "08-05"]],
  advanced: [["10-14", "10-30"], ["11-04", "11-13"], ["12-09", "12-17"], ["01-20", "01-29"], ["02-04", "02-18"], ["03-10", "03-26"], ["05-05", "05-19"], ["06-24", "07-09"], ["07-15", "08-06"]],
};
const NIGHT_SIZES = [3, 2, 3, 1];
const NIGHT_FINALS = [["08-12", "09-12"]];

/** the series of the two real years (the order is the placing order) */
const PICKS = {
  2026: { realistic: ["spring-clash", "summer-invitational", "winter-cup", "solo-showdown", "autumn-arena", "creator-2v2"], advanced: ["new-year-2v2", "summer-cup", "duo-series", "champions-invitational", "creator-1v1"] },
  2027: { realistic: ["summer-invitational", "spring-clash", "winter-cup", "duo-series", "autumn-arena", "creator-1v1"], advanced: ["new-year-2v2", "solo-showdown", "summer-cup", "champions-invitational", "creator-2v2"] },
};
/** windows a series takes in a year when its usual one is taken by the RLCS (2027: the Club Finale in March) */
const MOVED = { 2027: { "spring-clash": ["04-01", "05-14"] } };
/** later seasons: how many third-party events */
const SIDE_COUNT = { realistic: 6, advanced: 10 };
const PRIZE_MULT = { realistic: 1, advanced: 1.25 };

/** the free weeks (Monday to Sunday) the circuit leaves open: windows for their Monday */
const FREE_WINDOWS = [
  ["10-13", "11-09"], // before the first Open
  ["02-02", "02-16"], // between the last Open of split 1 and the first Major
  ["04-28", "05-14"], // between the last Open of split 2 and the second Major
  ["07-14", "08-03"], // the summer, between the 2v2s and the LCQ
  // when one of those is taken (the Club League plays through February): later in the year
  ["03-14", "04-06"],
  ["08-24", "09-10"],
];
const FREE_COUNT = { realistic: 4, advanced: 3 };

// ------------------------------------------------------------------ the official RLCS parts

/** the RLCS events the game does not have, per year (2027 and later: the Club Championship) */
function official(year, region, rand) {
  const out = [];
  if (year <= 2026) {
    out.push({
      series: "kickoff",
      name: `RLCS Kick-Off ${year}`,
      short: "Kick-Off",
      tier: "rlcs",
      fixed: { start: at(year, "12-05"), days: [3] },
      teamSize: 3,
      size: 12,
      lan: true,
      venue: "arena",
      city: "Copenhagen",
      format: "de",
      prize: 150000,
      estimate: true,
      entry: "qualified",
      field: { kind: "world", top: 12 },
      prestige: 1.2,
      lead: 21,
      real: true,
    });
    return out;
  }
  const n = year - 2027;
  const kickCity = year === 2027 ? "London" : KICKOFF_CITIES[n % KICKOFF_CITIES.length];
  const finaleCity = year === 2027 ? null : FINALE_CITIES[(n - 1 + FINALE_CITIES.length) % FINALE_CITIES.length];
  const openRegion = KICKOFF_OPEN_REGIONS.includes(region);
  out.push({
    series: "club-open",
    name: `RLCS Club Open ${year}`,
    short: "Club Open",
    tier: "rlcs",
    window: ["11-17", "11-24"],
    startOn: [5],
    teamSize: 3,
    size: 32,
    lan: false,
    format: "open",
    prize: 10000,
    estimate: true,
    entry: "open",
    field: { kind: "region", nonPartners: true },
    prestige: 0.9,
    lead: 21,
    real: true,
    note: openRegion ? "kickoff+league" : "league",
  });
  out.push({
    series: "kickoff",
    name: year === 2027 ? "RLCS Kick-Off London" : `RLCS Kick-Off ${kickCity}`,
    short: "Kick-Off",
    tier: "rlcs",
    fixed: { start: year === 2027 ? at(year, "12-09") : null, days: [5] },
    window: ["12-03", "12-12"],
    startOn: [3],
    teamSize: 3,
    size: 24,
    lan: true,
    venue: "arena",
    city: kickCity,
    format: "de",
    prize: 300000,
    estimate: year !== 2027,
    entry: "qualified",
    field: { kind: "kickoff" },
    needs: ["club-open"],
    prestige: 1.2,
    lead: 14,
    real: true,
  });
  out.push({
    series: "club-league",
    name: `RLCS Club League ${year}`,
    short: "Club League",
    tier: "rlcs",
    league: true,
    window: ["01-06", "01-14"],
    startOn: [3],
    teamSize: 3,
    size: LEAGUE_SIZE[region] || 8,
    lan: false,
    format: "league",
    prize: LEAGUE_SIZE[region] ? 150000 : 75000,
    estimate: true,
    entry: "qualified",
    field: { kind: "league" },
    needs: ["club-open", "kickoff"],
    prestige: 1.0,
    lead: 21,
    real: true,
  });
  out.push({
    series: "club-finale",
    name: `RLCS Club Finale ${year}`,
    short: "Club Finale",
    tier: "rlcs",
    window: ["03-04", "03-18"],
    startOn: [3, 4],
    teamSize: 3,
    size: 16,
    lan: true,
    venue: "stadium",
    city: finaleCity,
    country: "USA",
    format: "swiss",
    prize: 750000,
    estimate: true,
    entry: "qualified",
    field: { kind: "finale" },
    needs: ["club-league"],
    prestige: 1.3,
    lead: 10,
    real: true,
  });
  void rand;
  return out;
}

// ------------------------------------------------------------------ the tournaments config of a planned event

/** the tournaments plugin's config of a planned event (days included); null if it cannot be one */
function configOf(ev, region) {
  const lan = !!ev.lan;
  const small = ev.teamSize < 3;
  const fmt = Object.assign({}, FORMATS[ev.format] || FORMATS.se);
  const bo = Object.assign({}, ev.night ? BO.night : small ? BO.small : ev.tier === "special" ? BO.show : lan ? BO.lan : BO.online);
  let days = null;
  if (ev.league) {
    // the Club League: two groups, one match day a week (a Wednesday), the group winners and runners-up play the
    // region's final day a week after the last match day
    Object.assign(fmt, { type: "groups", groupKind: "rr", groups: 2, advance: 2, playoff: "se", third: false });
    Object.assign(bo, { groups: 5, playoffs: 5, semi: 5, final: 7 });
    const per = Math.ceil(ev.size / 2);
    const rounds = per % 2 === 0 ? per - 1 : per;
    days = [rounds * 7, 1];
  }
  if (fmt.type === "gsl" || (fmt.type === "groups" && fmt.groupKind === "gsl")) fmt.groups = ev.size >= 16 ? 2 : Math.max(1, Math.floor(ev.size / 4));
  if (ev.format === "groups-ladder") fmt.groups = Math.max(2, Math.floor(ev.size / 4));
  else if (fmt.type === "groups" && fmt.groupKind === "rr" && !ev.league) fmt.groups = Math.max(1, Math.floor(ev.size / 4));
  const input = {
    preset: ev.tier === "rlcs" ? (lan ? "major" : "open") : lan ? "invitational" : "custom",
    teamSize: ev.teamSize,
    size: ev.size,
    format: fmt,
    bo,
    lan,
    venue: ev.venue || "hall",
    production: ev.tier === "rlcs" || ev.tier === "intl" || (ev.tier === "special" && lan) ? "premium" : lan ? "pro" : "basic",
    prize: ev.prize,
    dist: ev.size >= 24 ? "wide" : ev.size <= 8 ? "top" : "balanced",
    invite: { mode: ev.field && ev.field.kind === "region" ? "regions" : "ranking", regions: region ? [region] : [] },
    includeOwn: false,
    // drafted rosters go in by their own strength, the finals of the Midweek Series by points
    seeding: ev.mixed || ev.camps || ev.seeded ? "manual" : "ranking",
    circuit: true,
    name: ev.name,
  };
  if (fmt.type === "clash") bo.groups = 5;
  // a gauntlet plays one series after the other on one stage: three an evening
  if (fmt.type === "ladder") days = [Math.ceil((ev.size - 1) / 3)];
  if (ev.fixed && ev.fixed.days) days = ev.fixed.days.slice();
  if (days) input.days = days;
  const n = T.normalize(input).cfg;
  const sch = T.schedule(n, n.size);
  return { cfg: n, days: sch.days, stages: sch.stages.map((s) => ({ key: s.key, days: s.days })) };
}

/** the match days of a planned event (the league plays one day a week, everything else every day) */
function matchDays(ev) {
  if (!ev.league) return null;
  const out = [];
  const g = ev.stages[0];
  const per = Math.ceil(ev.size / 2);
  const rounds = per % 2 === 0 ? per - 1 : per;
  for (let w = 0; w < rounds; w++) out.push(addDays(ev.startDate, Math.floor((w * g.days) / rounds)));
  out.push(addDays(ev.startDate, g.days));
  return out;
}

// ------------------------------------------------------------------ the plan

/**
 * The season's circuit. opts: {
 *   year         the year the season ends in (2026: Worlds 2026)
 *   mode         "realistic" | "advanced"
 *   region       the user's region ("eu" ...)
 *   from, to     the period the season leaves for events (to: the end of its last game event)
 *   busy         [{ startDate, endDate }] the game's events (and the plugins'): nothing is put on them
 *   today        nothing starts before today + 4 days
 *   seed         the career's seed (the same career always gets the same plan)
 *   nights       the Midweek nights the season already had (a new plan in a running season)
 *   last         the series of the season before (later seasons rotate away from it)
 * }
 * Returns { version, year, mode, events: [...], free: [{ startDate, endDate }], debut: series or null }.
 */
function plan(opts) {
  const year = Number(opts.year) || 2026;
  const mode = MODES.includes(opts.mode) ? opts.mode : "realistic";
  const region = opts.region || "eu";
  const rand = rng(hash(`${opts.seed || 0}:${year}:${mode}`));
  const from = opts.from || at(year, "10-01");
  const to = opts.to || at(year, "10-14");
  const earliest = cmpDate(opts.today || from, from) > 0 ? addDays(opts.today, 4) : from;
  const busy = (opts.busy || []).filter((b) => b && b.startDate).map((b) => ({ startDate: b.startDate, endDate: b.endDate || b.startDate }));
  const taken = []; // what the circuit itself put on the calendar: [{ startDate, endDate }]
  const free = [];
  const events = [];

  const clash = (s, e, pad) => {
    const a = addDays(s, -(pad || 0));
    const b = addDays(e, pad || 0);
    return busy.some((x) => overlaps(a, b, x.startDate, x.endDate)) || taken.some((x) => overlaps(a, b, x.startDate, x.endDate)) || free.some((x) => overlaps(s, e, x.startDate, x.endDate));
  };
  const take = (ev) => {
    const days = ev.matchDays || null;
    if (days) for (const d of days) taken.push({ startDate: d, endDate: d });
    else taken.push({ startDate: ev.startDate, endDate: ev.endDate });
  };
  /** the first start in a window that fits (the league: only its match days must be free) */
  const fit = (win, startOn, len, pad, ev) => {
    // an "MM-DD", or a whole date (a window moved over the season's turn)
    const first = win[0].length > 5 ? win[0] : at(year, win[0]);
    let last = win[1].length > 5 ? win[1] : at(year, win[1]);
    // a window across the season's turn (late September to early October) ends in the season's own year
    if (cmpDate(last, first) < 0) last = `${year}-${win[1]}`;
    for (let d = first; cmpDate(d, last) <= 0; d = addDays(d, 1)) {
      if (cmpDate(d, earliest) < 0) continue;
      if (startOn && !startOn.includes(weekday(d))) continue;
      const end = addDays(d, len - 1);
      if (cmpDate(end, to) > 0) break;
      if (ev && ev.league) {
        const probe = Object.assign({}, ev, { startDate: d });
        if (matchDays(probe).some((m) => clash(m, m, 0))) continue;
      } else if (clash(d, end, pad)) continue;
      return d;
    }
    return null;
  };

  /** the days since the last event and until the next one, for a place in the year (match days count, free weeks do not) */
  const room = (start, end) => {
    let before = daysBetween(from, start);
    let after = daysBetween(end, to);
    for (const x of busy.concat(taken)) {
      if (cmpDate(x.endDate, start) < 0) before = Math.min(before, daysBetween(x.endDate, start));
      if (cmpDate(x.startDate, end) > 0) after = Math.min(after, daysBetween(end, x.startDate));
    }
    return Math.min(before, after);
  };
  /** the start that fills the calendar best: in the middle of the widest gap its windows reach (a little different per career) */
  const spread = (wins, startOn, len, pad, ev) => {
    let best = null;
    for (const w of wins) {
      let d = fit(w, startOn, len, pad, ev);
      while (d) {
        const score = Math.min(room(d, addDays(d, len - 1)), 9) + rand() * 1.5;
        if (!best || score > best.score) best = { d, score };
        const more = addDays(d, 1);
        const end = w[1].length > 5 ? w[1] : cmpDate(at(year, w[1]), at(year, w[0])) < 0 ? `${year}-${w[1]}` : at(year, w[1]);
        d = cmpDate(more, end) <= 0 ? fit([more, end], startOn, len, pad, ev) : null;
      }
      if (best) return best.d; // the first window with a place: the later ones are for years when it is taken
    }
    return null;
  };
  /** a window a week wider on both sides */
  const wider = (w) => {
    const a = at(year, w[0]);
    const b = cmpDate(at(year, w[1]), a) < 0 ? `${year}-${w[1]}` : at(year, w[1]);
    return [addDays(a, -7), addDays(b, 7)];
  };

  function add(spec, key) {
    const c = configOf(spec, region);
    if (!c) return null;
    const ev = Object.assign({}, spec, { key, year, cfg: c.cfg, days: c.days, stages: c.stages });
    const pad = ev.night ? 0 : ev.lan ? 2 : 1;
    let start = null;
    if (ev.fixed && ev.fixed.start) {
      start = ev.fixed.start;
      // a fixed date only moves when the career has something on it (or it is already past)
      if (cmpDate(start, earliest) < 0) return null;
      if (clash(start, addDays(start, ev.days - 1), 0)) start = fit([shift(start, -10), shift(start, 10)], null, ev.days, 0, ev);
    } else if (ev.windows) {
      // a special event or a night: its places in the year, first on its own weekdays, then on any, then closer to others
      for (const [days, gap] of [[ev.startOn, pad], [null, pad], [null, Math.min(pad, 1)], [null, 0]]) start = start || spread(ev.windows, days, ev.days, gap, ev);
    } else {
      start = fit(ev.window, ev.startOn, ev.days, pad, ev);
      // an official event moves to other weekdays before it is dropped (the league: any day from Tuesday to Thursday)
      if (!start && ev.tier === "rlcs") start = fit(ev.window, ev.league ? [2, 3, 4] : null, ev.days, pad, ev);
      // a third-party series too, and a week earlier or later
      if (!start && ev.tier !== "rlcs") start = fit(ev.window, null, ev.days, Math.min(pad, 1), ev) || fit(wider(ev.window), ev.startOn, ev.days, Math.min(pad, 1), ev) || fit(wider(ev.window), null, ev.days, 0, ev);
      if (!start && ev.tier === "rlcs") start = fit([ev.window[0], shift(at(year, ev.window[1]), 10)], ev.league ? [1, 2, 3, 4, 5] : null, ev.days, ev.league ? 0 : 1, ev);
    }
    if (!start) return null;
    ev.startDate = start;
    ev.endDate = addDays(start, ev.days - 1);
    if (ev.league) ev.matchDays = matchDays(ev);
    ev.prize = Math.round((ev.prize * PRIZE_MULT[mode]) / 500) * 500;
    ev.cfg.prize = ev.prize;
    ev.lead = ev.lead || (ev.lan ? 28 : 21);
    ev.announceOn = addDays(start, -ev.lead);
    take(ev);
    events.push(ev);
    return ev;
  }
  const shift = (d, n) => {
    const x = addDays(d, n);
    return x.slice(5);
  };

  // 1) the official RLCS parts
  for (const spec of official(year, region, rand)) add(spec, `${year}:${spec.series}`);

  // 2) the free weeks (Monday to Sunday), before the third-party events take the gaps
  const wantFree = FREE_COUNT[mode];
  for (const win of FREE_WINDOWS) {
    if (free.length >= wantFree) break;
    const d = fit(win, [1], 7, 0, null);
    if (d) free.push({ startDate: d, endDate: addDays(d, 6) });
  }

  // 3) the third-party series
  const picks = sidePicks(year, mode, opts.last, rand);
  for (const id of picks.list) {
    const s = SERIES[id];
    const spec = Object.assign({ series: id }, s);
    // a creator cup: its host this season (the career's creators, another one each year; none known: "Creator")
    const hosts = Array.isArray(opts.hosts) ? opts.hosts.filter(Boolean) : [];
    const host = s.host ? hosts[(year + hash(id)) % (hosts.length || 1)] || "Creator" : null;
    const base = host ? s.name.replace("{host}", host) : s.name;
    spec.name = `${base} ${year}`;
    spec.short = base;
    if (host) spec.host = host;
    const win = (MOVED[year] && MOVED[year][id]) || s.window;
    spec.window = win;
    spec.format = s.formats[(year + hash(id)) % s.formats.length];
    if (s.lan) spec.city = s.tier === "intl" ? WORLD_CITIES[(year + hash(id)) % WORLD_CITIES.length] : (CITIES[region] || CITIES.eu)[(year + hash(id)) % (CITIES[region] || CITIES.eu).length];
    spec.field = s.tier === "intl" ? { kind: "world", top: s.size } : { kind: "region" };
    spec.real = false;
    add(spec, `${year}:${id}`);
  }

  // 4) the special events: other rosters, other formats
  const sp = specialPicks(year, mode, opts.last, rand);
  for (const id of sp.list) {
    const s = SPECIALS[id];
    const spec = Object.assign({ series: id, tier: "special", entry: s.mixed && s.mixed.kind !== "draft" ? "called" : "invite", real: false }, s);
    let base = s.name;
    if (s.camps) {
      const list = RIVALS[region] || RIVALS.eu;
      const r = list[year % list.length];
      base = s.name.replace("{rivalry}", r[2]);
      spec.camps = [r[0], r[1]].map((key) => ({ key, label: REGION_NAME[key] || key.toUpperCase() }));
      spec.field = { kind: "camps" };
    } else spec.field = s.mixed ? { kind: "mixed" } : { kind: "region" };
    if (s.mixed) spec.mixed = Object.assign({ teams: s.size, scope: s.scope || "world" }, s.mixed);
    spec.name = `${base} ${year}`;
    spec.short = base;
    spec.format = s.formats[(year + hash(id)) % s.formats.length];
    if (s.lan) spec.city = WORLD_CITIES[(year * 3 + hash(id)) % WORLD_CITIES.length];
    add(spec, `${year}:${id}`);
  }

  // 5) the Midweek Series: its nights, then its finals
  // (planned again in a running season: the nights that were already there keep their numbers)
  let night = Math.max(0, Number(opts.nights) || 0);
  const base = { tier: "region", lan: false, entry: "open", field: { kind: "region" }, real: false, night: true, points: true, lead: 10 };
  for (const w of NIGHTS[mode]) {
    const teamSize = NIGHT_SIZES[(night + year) % NIGHT_SIZES.length];
    const ev = add(Object.assign({}, base, { series: `midweek-${night + 1}`, name: `Midweek Series ${year} #${night + 1}`, short: `Midweek #${night + 1}`, teamSize, size: 16, format: "se", prize: 2500, windows: [w], startOn: [2, 3], prestige: 0.3, fixed: { start: null, days: [1] } }), `${year}:midweek-${night + 1}`);
    if (ev) night++;
  }
  if (night >= 3) add(Object.assign({}, base, { series: "midweek-finals", name: `Midweek Finals ${year}`, short: "Midweek Finals", teamSize: 3, size: 8, format: "ladder", prize: 20000, windows: NIGHT_FINALS, startOn: [2, 3], prestige: 0.85, entry: "qualified", field: { kind: "points" }, seeded: true, night: false, points: false, lead: 7 }), `${year}:midweek-finals`);

  events.sort((a, b) => cmpDate(a.startDate, b.startDate));
  free.sort((a, b) => cmpDate(a.startDate, b.startDate));
  return { version: PLAN_VERSION, year, mode, region, events, free, debut: picks.debut || sp.debut, series: picks.list.concat(sp.list), nights: night };
}

/** the special events of a year: fixed for 2026 and 2027; later the four big ones stay and the others rotate */
function specialPicks(year, mode, last, rand) {
  if (SPECIAL_PICKS[year]) return { list: mode === "advanced" ? SPECIAL_PICKS[year].realistic.concat(SPECIAL_PICKS[year].advanced) : SPECIAL_PICKS[year].realistic.slice(), debut: null };
  const all = Object.keys(SPECIALS).filter((id) => !SPECIALS[id].from || SPECIALS[id].from <= year);
  const debut = Object.keys(SPECIALS).find((id) => SPECIALS[id].from === year) || null;
  const before = new Set(last || []);
  const rest = all
    .filter((id) => !SPECIAL_FIXED.includes(id))
    .map((id) => ({ id, s: (id === debut ? -10 : 0) + (before.has(id) ? 0.6 : 0) + rand() }))
    .sort((a, b) => a.s - b.s)
    .map((x) => x.id);
  return { list: SPECIAL_FIXED.concat(rest).slice(0, SPECIAL_COUNT[mode]), debut };
}

/** the third-party series of a year: fixed for 2026 and 2027, rotating later */
function sidePicks(year, mode, last, rand) {
  if (PICKS[year]) return { list: mode === "advanced" ? PICKS[year].realistic.concat(PICKS[year].advanced) : PICKS[year].realistic.slice(), debut: null };
  const all = Object.keys(SERIES).filter((id) => !SERIES[id].from || SERIES[id].from <= year);
  const debut = Object.keys(SERIES).find((id) => SERIES[id].from === year) || null;
  const want = SIDE_COUNT[mode];
  const before = new Set(last || []);
  // a series that ran last season takes a year off now and then; one that did not comes back first
  const score = (id) => (id === debut ? -10 : 0) + (before.has(id) ? 0.6 : 0) + rand();
  const ranked = all.slice().sort((a, b) => score(a) - score(b));
  let list = ranked.slice(0, want);
  // always at least one international LAN and one smaller format (1v1 or 2v2)
  const need = (test) => {
    if (list.some((id) => test(SERIES[id]))) return;
    const add = ranked.find((id) => !list.includes(id) && test(SERIES[id]));
    if (add) list = list.slice(0, want - 1).concat(add);
  };
  need((s) => s.tier === "intl");
  need((s) => s.teamSize < 3);
  return { list, debut };
}

// ------------------------------------------------------------------ the calendar

/** whose rosters play: a rule of mixed.js, "camps" (two regions), or null (the clubs as they are) */
const rosterOf = (ev) => (ev.mixed ? ev.mixed.kind : ev.camps ? "camps" : null);

/** the plan's calendar entries: planned (not yet a tournament) events and the free weeks */
function calendarOf(p, made) {
  if (!p) return [];
  const out = [];
  for (const ev of p.events) {
    if (made && made[ev.key]) continue;
    if (ev.skipped) continue;
    out.push({ id: `c:${ev.key}`, name: ev.name, short: ev.short, startDate: ev.startDate, endDate: ev.endDate, stage: "planned", tier: ev.tier, series: ev.series, roster: rosterOf(ev), format: ev.cfg.format.type, prize: ev.prize, size: ev.size, mode: ev.teamSize, lan: !!ev.lan, city: ev.city || ev.country || null, matchDays: ev.matchDays || null, page: "tournaments.main", source: "circuit" });
  }
  for (const f of p.free || []) out.push({ id: `f:${f.startDate}`, name: "", startDate: f.startDate, endDate: f.endDate, stage: "free", tier: "free", source: "circuit", free: true });
  return out;
}

// ------------------------------------------------------------------ a planned event becomes a tournament

/** the clubs of a region by ranking (tournaments' candidates) */
const ofRegion = (cands, r) => cands.filter((c) => c.region === r);

/** the 20 partner clubs: the best by ranking when the season's plan was made */
function partners(cands) {
  return cands.slice(0, PARTNERS).map((c) => c.id);
}

/**
 * The field of a planned event: { list: [teamId] in seed order, reserve: [teamId] }.
 * ctx: { cands (tournaments' candidates, ranked), region (the user's), results: { series: [teamId by place] },
 * partners: [teamId] }
 */
function fieldOf(ev, ctx) {
  const cands = ctx.cands || [];
  const f = ev.field || { kind: "world", top: ev.size };
  const ids = (list) => list.map((c) => c.id);
  // the partners and the places of earlier cups were written down long ago: a club that was closed since (the editor) or
  // has no squad any more plays nowhere, the next one by ranking gets its place
  const here = new Set(ids(cands));
  const named = ctx.partners && ctx.partners.length ? ctx.partners : partners(cands);
  const part = named.filter((id) => here.has(id));
  for (const id of ids(cands)) if (part.length < named.length && !part.includes(id)) part.push(id);
  const res = {};
  for (const [k, places] of Object.entries(ctx.results || {})) res[k] = (places || []).filter((id) => here.has(id));
  const uniq = (list) => [...new Set(list.filter((x) => x != null))];
  let list = [];
  let pool = [];
  if (f.kind === "world") {
    pool = ids(cands);
    list = pool.slice(0, ev.size);
  } else if (f.kind === "camps") {
    // the clash: the same number of clubs from both regions, camp A first
    const sides = (ev.camps || []).map((c) => ids(ofRegion(cands, c.key)));
    const k = Math.min(Math.floor(ev.size / 2), ...sides.map((x) => x.length));
    list = sides.flatMap((x) => x.slice(0, k));
    pool = sides.flatMap((x) => x.slice(k, k + 6));
  } else if (f.kind === "points") {
    // the Midweek Series' finals: the best by points, places left over by ranking
    const pts = ctx.points || {};
    const reg = ids(ofRegion(cands, ctx.region));
    pool = reg.slice().sort((a, b) => (pts[b] || 0) - (pts[a] || 0) || reg.indexOf(a) - reg.indexOf(b));
    list = pool.slice(0, ev.size);
  } else if (f.kind === "region") {
    pool = ids(ofRegion(cands, ctx.region));
    if (f.nonPartners) pool = pool.filter((id) => !part.includes(id));
    list = pool.slice(0, ev.size);
  } else if (f.kind === "kickoff") {
    // the 20 partners, and one Club Open winner from each of the four regions with a place
    list = part.slice();
    for (const r of KICKOFF_OPEN_REGIONS) {
      const won = r === ctx.region && res["club-open"] ? res["club-open"][0] : null;
      const next = won != null ? won : ids(ofRegion(cands, r)).find((id) => !part.includes(id) && !list.includes(id));
      if (next != null) list.push(next);
    }
    pool = ids(cands);
  } else if (f.kind === "league") {
    // the region's partners, then the Club Open's best, then the next by ranking
    const reg = ids(ofRegion(cands, ctx.region));
    const open = res["club-open"] || [];
    list = uniq(reg.filter((id) => part.includes(id)).concat(open, reg)).slice(0, ev.size);
    pool = reg;
  } else if (f.kind === "finale") {
    // the user's region: the Club League's places; the others: their best by ranking
    for (const r of Object.keys(FINALE_QUOTA)) {
      const q = FINALE_QUOTA[r];
      const from = r === ctx.region && res["club-league"] ? res["club-league"] : ids(ofRegion(cands, r));
      list.push(...from.filter((id) => !list.includes(id)).slice(0, q));
    }
    // a region without enough clubs: the next best of the world
    for (const id of ids(cands)) if (list.length < ev.size && !list.includes(id)) list.push(id);
    pool = ids(cands);
  }
  list = uniq(list).slice(0, ev.size);
  const reserve = pool.filter((id) => !list.includes(id)).slice(0, Math.max(8, ev.size));
  return { list, reserve };
}

/**
 * Make the tournament of a planned event (an "ai" tournament run by its organizer).
 * ctx: { cands, region, results, partners, rand, busyUser(from, to) -> true when the user's club cannot play then }
 * Returns the tournament, or null when the field is too small.
 */
function instantiate(state, data, ev, ctx) {
  if (ev.mixed) return instantiateMixed(state, data, ev, ctx);
  const today = state.currentDate;
  const cfg = JSON.parse(JSON.stringify(ev.cfg));
  cfg.prize = Math.round(ev.prize * (ctx.scale || 1));
  const fld = fieldOf(ev, ctx);
  const own = state.userTeamId;
  const ownC = (ctx.cands || []).find((c) => c.id === own) || null;
  const busy = typeof ctx.busyUser === "function" && ctx.busyUser(ev.startDate, ev.endDate);
  let list = fld.list.slice();
  const reserve = fld.reserve.slice();
  let userRow = null;
  if (ownC && !busy) {
    if (list.includes(own)) userRow = { teamId: own, why: ev.entry === "qualified" ? "qualified" : "user", status: ev.entry === "qualified" ? "accepted" : "pending", sent: today, answerOn: addDays(ev.startDate, -2), userInvite: ev.entry !== "qualified", answered: ev.entry === "qualified" ? today : undefined };
    else if (ev.entry === "open" && (!ev.field || ev.field.kind !== "region" || ownC.region === ctx.region) && !(ev.field && ev.field.nonPartners && (ctx.partners || []).includes(own))) {
      // open sign-up: the user's club is asked too (it takes the last seed's place if it signs up)
      list = list.slice(0, ev.size - 1).concat(own);
      userRow = { teamId: own, why: "user", status: "pending", sent: today, answerOn: addDays(ev.startDate, -2), userInvite: true };
    }
  }
  if (busy && list.includes(own)) list = list.filter((id) => id !== own).concat(reserve.length ? [reserve.shift()] : []);
  if (list.length < T.MIN_FIELD) return null;
  const t = shell(state, data, ev, cfg);
  if (ev.camps) t.camps = ev.camps.map((c) => Object.assign({}, c));
  t.invites = list.map((teamId) => (teamId === own && userRow ? userRow : { teamId, why: ev.entry === "qualified" ? "qualified" : "first", status: "accepted", sent: today, answerOn: today, answered: today }));
  t.reserve = reserve;
  t.order = list.slice();
  data.list.push(t);
  return t;
}

/** an event with drafted or called-up rosters: the teams are made now (a captain's own picks wait for the user) */
function instantiateMixed(state, data, ev, ctx) {
  const today = state.currentDate;
  const busy = typeof ctx.busyUser === "function" && ctx.busyUser(ev.startDate, ev.endDate);
  const rand = ctx.rand || (() => 0.5);
  const mctx = { cands: ctx.cands || [], region: ctx.region, regionName: ctx.regionName, nationName: ctx.nationName, rand, userFree: !busy };
  const m = MIX.build(state, ev.mixed, ev.teamSize, mctx);
  if (!m) return null;
  // the draft: at once when the user has no pick in it; as captain he answers the invitation first
  if (m.draft && !(m.me && m.me.captain)) MIX.runDraft(state, m, rand, false);
  MIX.settleCarriers(state, m, mctx);
  if (m.teams.length < T.MIN_FIELD) return null;
  const cfg = JSON.parse(JSON.stringify(ev.cfg));
  cfg.prize = Math.round(ev.prize * (ctx.scale || 1));
  const t = shell(state, data, ev, cfg);
  t.mixed = m;
  const row = m.me ? { teamId: state.userTeamId, why: "user", status: "pending", sent: today, answerOn: addDays(ev.startDate, -2), userInvite: true } : null;
  T.syncMixed(state, t, row);
  data.list.push(t);
  return t;
}

/** a planned event's tournament without its field */
function shell(state, data, ev, cfg) {
  const today = state.currentDate;
  return {
    id: `T${++data.seq}`,
    ai: true,
    circuit: { key: ev.key, series: ev.series, tier: ev.tier, year: ev.year, city: ev.city || null, country: ev.country || null, short: ev.short, real: !!ev.real, estimate: !!ev.estimate, prestige: ev.prestige || null, matchDays: ev.matchDays || null, points: !!ev.points },
    name: ev.name,
    status: "announced",
    created: today,
    season: state.season,
    host: { teamId: null, name: ev.tier === "rlcs" ? "RLCS" : ev.name.replace(/ \d{4}$/, ""), career: "ai" },
    cfg,
    startDate: ev.startDate,
    endDate: ev.endDate,
    days: ev.days,
    stagesPlan: ev.stages.map((s) => ({ key: s.key, days: s.days })),
    invites: [],
    reserve: [],
    order: [],
    sponsors: [],
    budget: { forecast: { rest: 0, cost: 0, income: [] }, lines: [], paid: 0, received: 0 },
    lineups: {},
    event: null,
    result: null,
  };
}

// ------------------------------------------------------------------ texts

const TEXT = {
  seasonTitle: L("Saisonkalender {year}", "Season calendar {year}"),
  seasonBody: L(
    "Die Saison {year} steht. Neben der RLCS ({rlcs}) sind {n} weitere Events geplant:\n{list}\n\n{free}Einladungen kommen per Mail, die ganze Saison steht unter Wettbewerbe → Saisonkalender.",
    "The {year} season is set. Next to the RLCS ({rlcs}) {n} more events are planned:\n{list}\n\n{free}Invitations come by mail, the whole season is under Competitions → Season calendar."
  ),
  seasonFree: L("Freie Wochen für dein eigenes Turnier: {weeks}.\n", "Free weeks for your own tournament: {weeks}.\n"),
  debut: L("Neu in dieser Saison: {name}.", "New this season: {name}."),
  rlcs2027: L("Opens, Majors und Worlds, dazu neu die Club Championship: Club Open, Kick-Off, Club League und Club Finale", "Opens, Majors and Worlds, and new: the Club Championship with Club Open, Kick-Off, Club League and Club Finale"),
  rlcs2026: L("Opens, Majors, LCQ und Worlds", "Opens, Majors, the LCQ and Worlds"),
  qualifiedTitle: L("Qualifiziert: {name}", "Qualified: {name}"),
  qualifiedBody: L("Dein Team ist im Feld von {name}: {teams} Teams, {prize} Preisgeld, {where}, ab {date}. Die Spiele stehen im Kalender.", "Your team is in the field of {name}: {teams} teams, a {prize} prize pool, {where}, from {date}. The matches are on the calendar."),
  inviteTitle: L("Einladung: {name}", "Invitation: {name}"),
  inviteBody: L(
    "{name} lädt dein Team ein: {teams} Teams, {prize} Preisgeld, {format}, {where}, ab {date}. Zusagen oder absagen unter Wettbewerbe → Turniere (bis {until}).",
    "{name} invites your team: {teams} teams, a {prize} prize pool, {format}, {where}, from {date}. Accept or decline under Competitions → Tournaments (until {until})."
  ),
  openTitle: L("Anmeldung offen: {name}", "Sign-up open: {name}"),
  openBody: L(
    "Für {name} läuft die Anmeldung: {teams} Teams, {prize} Preisgeld, {format}, {where}, ab {date}. {stake}Anmelden oder nicht unter Wettbewerbe → Turniere (bis {until}).",
    "Sign-up for {name} is open: {teams} teams, a {prize} prize pool, {format}, {where}, from {date}. {stake}Sign up or not under Competitions → Tournaments (until {until})."
  ),
  stakeClubOpen: L("Der Sieger fährt zum Kick-Off, die besten kommen in die Club League. ", "The winner goes to the Kick-Off, the best get a Club League place. "),
  stakeLeague: L("Die besten kommen in die Club League. ", "The best get a Club League place. "),
  // the special events
  draftedTitle: L("Gedraftet: {name}", "Drafted: {name}"),
  draftedBody: L(
    "{captain} hat {player} im Draft von {name} geholt (Runde {round}, Pick {pick}). Dein Team: {players}. Modus: {format}, {where}, ab {date}, {prize} Preisgeld. Zusagen oder absagen im Saisonkalender (bis {until}).",
    "{captain} picked {player} in the {name} draft (round {round}, pick {pick}). Your team: {players}. Format: {format}, {where}, from {date}, a {prize} prize pool. Accept or decline on the season calendar (until {until})."
  ),
  captainTitle: L("Du bist Captain: {name}", "You are a captain: {name}"),
  captainTitleM: L("{player} ist Captain: {name}", "{player} is a captain: {name}"),
  captainBody: L(
    "{name} sucht seine Captains, und {player} ist einer von {teams}. Sag zu und stell dein Team selbst zusammen: du wählst im Draft, die anderen Captains auch. Modus: {format}, {where}, ab {date}, {prize} Preisgeld. Der Draft liegt im Saisonkalender (bis {until}).",
    "{name} is looking for its captains, and {player} is one of {teams}. Accept and build your own team: you pick in the draft, and so do the other captains. Format: {format}, {where}, from {date}, a {prize} prize pool. The draft is on the season calendar (until {until})."
  ),
  duoTitle: L("Such dir einen Partner: {name}", "Pick a partner: {name}"),
  duoBody: L(
    "{name}: zwei Spieler aus zwei Clubs. Sag zu und hol im Draft den Partner für {player}. Modus: {format}, {where}, ab {date}, {prize} Preisgeld. Der Draft liegt im Saisonkalender (bis {until}).",
    "{name}: two players from two clubs. Accept and pick a partner for {player} in the draft. Format: {format}, {where}, from {date}, a {prize} prize pool. The draft is on the season calendar (until {until})."
  ),
  calledTitle: L("Nominiert für {team}: {name}", "Called up for {team}: {name}"),
  calledBody: L(
    "{player} spielt für {team} bei {name}: {players}. Modus: {format}, {where}, ab {date}, {prize} Preisgeld. Zusagen oder absagen im Saisonkalender (bis {until}).",
    "{player} plays for {team} at {name}: {players}. Format: {format}, {where}, from {date}, a {prize} prize pool. Accept or decline on the season calendar (until {until})."
  ),
  nightBody: L(
    "Die Midweek Series sind Cups an einem Abend, für alle Clubs deiner Region. Jeder Abend bringt Punkte (10, 7, 5, 3, 1), die besten acht spielen die Midweek Finals. Der nächste: {name}, {date}, {mode}, {prize} Preisgeld. Anmelden im Saisonkalender (bis {until}).",
    "The Midweek Series are one-evening cups for every club of your region. Every night gives points (10, 7, 5, 3, 1), the best eight play the Midweek Finals. The next one: {name}, {date}, {mode}, a {prize} prize pool. Sign up on the season calendar (until {until})."
  ),
  seasonNew: L("Dein Kalender hat neue Events", "Your calendar has new events"),
  newsAnnounceHead: L("{name}: das Feld steht", "{name}: the field is set"),
  newsAnnounceBody: L("{teams} Teams spielen ab {date} {where} um {prize}.", "{teams} teams play from {date} {where} for {prize}."),
  online: L("online", "online"),
  lanIn: L("in {city}", "in {city}"),
  lan: L("auf LAN", "on LAN"),
};

/** "in London" / "online" for a planned event or tournament */
function whereOf(say, ev) {
  if (!ev.lan && !(ev.cfg && ev.cfg.lan)) return say(TEXT.online);
  const city = ev.city || (ev.circuit && ev.circuit.city) || ev.country || (ev.circuit && ev.circuit.country);
  return city ? say(TEXT.lanIn, { city }) : say(TEXT.lan);
}

module.exports = {
  PLAN_VERSION,
  MODES,
  SERIES,
  PICKS,
  FREE_WINDOWS,
  FREE_COUNT,
  FINALE_QUOTA,
  LEAGUE_SIZE,
  KICKOFF_OPEN_REGIONS,
  PARTNERS,
  CITIES,
  TEXT,
  at,
  weekday,
  plan,
  official,
  sidePicks,
  specialPicks,
  SPECIALS,
  RIVALS,
  REGION_NAME,
  NIGHTS,
  rosterOf,
  configOf,
  matchDays,
  calendarOf,
  fieldOf,
  partners,
  instantiate,
  whereOf,
};
