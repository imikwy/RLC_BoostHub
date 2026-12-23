"use strict";

/**
 * Titles you earn (pure, no game access): ranked season rewards, trackers that count your career, wins of events
 * the game gives no title for. main.js stores them per career and puts them into Rocket League.
 *
 * An earned title: { code, text, look, src: { de, en, tpl?, vars? }, at, rank }
 *   code   unique per player ("rs:3:gc", "ev:tournaments:12"); its pick key is "earn:<code>"
 *   text   the words over the car (Rocket League shows them in the colour of `look`)
 *   look   a Rocket League title id whose colour and glow the title borrows (rl-titles.json)
 *   rank   how high it stands: the best one is shown when nothing is picked
 *   src    where it comes from, for the window: German and English, and the same as a text with placeholders
 *          (tpl, vars) so main.js can put it into the game's other languages (ctx.t looks them up by the English)
 * A tracker colour won in a ranked season is stored as { code: "tc:<look>", color: <look> }: it colours every
 * tracker title. Tracker titles themselves are not stored: their number is read again before every match.
 * The titles and colours of a ranked season are not stored one by one either: seasons.js keeps the season's result.
 */

/** the looks (Rocket League title ids of each colour), from plain to the brightest glow */
const LOOK = {
  white: "XP_Veteran", // white, plain
  tracker: "S24_WINS_TRACKER", // the colour of Rocket League's own stat trackers
  lime: "AutoTour_01_Bronze_2", // lime green
  purple: "Squishy_Community", // purple
  ice: "RLCS_01_Contender", // ice blue, glowing
  gold: "CRL_Season_1_Champion", // gold, glowing
  red: "Season15GrandChampion", // red, glowing (Rocket League's own Grand Champion season title)
  ssl: "S15_SuperSonic_Legend", // white, glowing (Rocket League's Supersonic Legend season title)
  pink: "AutoTour_01_SuperSonicLegend_2", // pink, glowing
};

const MODE = { 1: "1V1", 2: "2V2", 3: "3V3" };

/** how bright a look is: a tracker shows the brightest colour it has unlocked */
const BRIGHT = ["tracker", "lime", "purple", "ice", "gold", "red", "ssl", "pink"];
const brighter = (a, b) => (BRIGHT.indexOf(b) > BRIGHT.indexOf(a) ? b : a);

/**
 * Ranked season rewards, by the season reward level reached (ranked world.js REWARD.groups index: 0 bronze,
 * 1 silver, 2 gold, 3 platinum, 4 diamond, 5 champion, 6 gc, 7 ssl) and the final place in a mode. A reward is a
 * season title, a colour for every tracker title, or both. Grand Champion and Supersonic Legend are Rocket League's
 * own season titles (in their colours); the rest is ours.
 */
const LEVELS = [
  { id: "gold", level: 2, color: "lime" },
  { id: "diamond", level: 4, color: "ice" },
  { id: "champion", level: 5, color: "purple", text: "S{s} CHAMPION", rank: 30 },
  { id: "gc", level: 6, color: "red", text: "S{s} GRAND CHAMPION", rank: 40 },
  { id: "ssl", level: 7, color: "ssl", text: "S{s} SUPERSONIC LEGEND", rank: 50 },
];
// the best place only (a #1 is no top 10 as well); from the widest to the narrowest
const TOP = [
  { id: "top100", max: 100, color: "gold", text: "S{s} TOP 100 {mode}", rank: 55 },
  { id: "top10", max: 10, color: "ssl", text: "S{s} TOP 10 {mode}", rank: 58 },
  { id: "top1", max: 1, color: "pink", text: "S{s} #1 {mode}", rank: 60 },
];
// what each reward says it needs, for the reward card
const NEED = {
  gold: { de: "10 Siege als Gold", en: "10 wins as Gold" },
  diamond: { de: "10 Siege als Diamant", en: "10 wins as Diamond" },
  champion: { de: "10 Siege als Champion", en: "10 wins as Champion" },
  gc: { de: "10 Siege als Grand Champion", en: "10 wins as Grand Champion" },
  ssl: { de: "10 Siege als Supersonic Legend", en: "10 wins as Supersonic Legend" },
  top100: { de: "Top 100 der Welt am Saisonende", en: "Top 100 of the world at the season's end" },
  top10: { de: "Top 10 der Welt am Saisonende", en: "Top 10 of the world at the season's end" },
  top1: { de: "#1 der Welt am Saisonende", en: "#1 of the world at the season's end" },
};
const colorCode = (look) => `tc:${look}`;
const fillIn = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : m));
/** a title's source: { de, en } filled in, with the text it came from (tpl) and its vars */
const srcOf = (tpl, vars) => ({ de: fillIn(tpl.de, vars), en: fillIn(tpl.en, vars), tpl, vars });
const colorSrc = (s) => srcOf({ de: "Farbe für Zähler-Titel, Ranked Saison {s}", en: "Colour for tracker titles, ranked season {s}" }, { s });

/**
 * What a season end gives: titles ({ code, text, look, rank, src }) and tracker colours ({ code: "tc:<look>",
 * color: <look>, src }). level: the reward level reached (-1 none), positions: { [mode]: final place | null }.
 */
function seasonTitles(season, level, positions) {
  const out = [];
  const s = Number(season);
  if (!Number.isFinite(s) || s < 1) return out;
  const src = srcOf({ de: "Ranked Saison {s}", en: "Ranked season {s}" }, { s });
  for (const r of LEVELS) {
    if (Number(level) < r.level) continue;
    if (r.text) out.push({ code: `rs:${s}:${r.id}`, text: r.text.replace("{s}", s), look: r.color, rank: r.rank, src });
    out.push({ code: colorCode(r.color), color: r.color, src: colorSrc(s) });
  }
  for (const [mode, pos] of Object.entries(positions || {})) {
    const p = Number(pos);
    if (!MODE[mode] || !Number.isFinite(p) || p < 1) continue;
    // the best place only: a #1 is no top 100 as well
    const r = TOP.slice().reverse().find((x) => p <= x.max);
    if (!r) continue;
    out.push({ code: `rs:${s}:${r.id}:${mode}`, text: r.text.replace("{s}", s).replace("{mode}", MODE[mode]), look: r.color, rank: r.rank, src: srcOf({ de: "Ranked Saison {s}, Platz {p} im {mode}", en: "Ranked season {s}, #{p} in {mode}" }, { s, p, mode: MODE[mode] }) });
    if (!out.some((x) => x.code === colorCode(r.color))) out.push({ code: colorCode(r.color), color: r.color, src: colorSrc(s) });
  }
  return out;
}

/**
 * The season's rewards for the reward card: one row per reward, with what it gives and whether it is reached
 * (by the reward level and the places as they stand). [{ id, level, title, color, need, got }]
 */
function seasonRewards(season, level, positions) {
  const s = Number(season) || 1;
  const best = Object.values(positions || {}).map(Number).filter((p) => Number.isFinite(p) && p >= 1);
  const top = best.length ? Math.min(...best) : null;
  const rows = LEVELS.map((r) => ({ id: r.id, level: r.level, title: r.text ? r.text.replace("{s}", s) : null, color: r.color, need: NEED[r.id], got: Number(level) >= r.level }));
  for (const r of TOP) rows.push({ id: r.id, level: null, title: r.text.replace("{s}", s).replace("{mode}", "2V2"), color: r.color, need: NEED[r.id], got: top != null && top <= r.max });
  return rows;
}

/** kept for older callers: the titles of the season, reached or not */
function seasonPreview(season, level, positions) {
  return seasonRewards(season, level, positions)
    .filter((r) => r.title)
    .map((r) => ({ id: r.id, text: r.title, look: r.color, need: r.need, got: r.got }));
}

/**
 * Trackers, as Rocket League has them ("MVPs: 1,234"): a title that shows a count of the player's own and keeps
 * counting. A tracker becomes a title with a colour, its reward: its own milestones (each tracker's steps) or a
 * ranked season reward (a colour for every tracker). It shows the brightest it has; without one it is no title. The count: the career's matches (player.career) and, for the user, ranked matches.
 * The words follow the hub's language, as Rocket League's own trackers follow the game's.
 */
const MILESTONE_LOOKS = ["lime", "ice", "gold", "pink"];
const TRACKERS = [
  { id: "goals", de: "TORE", en: "GOALS", steps: [100, 500, 1000, 2500], of: (s) => s.goals },
  { id: "assists", de: "VORLAGEN", en: "ASSISTS", steps: [50, 250, 500, 1000], of: (s) => s.assists },
  { id: "saves", de: "PARADEN", en: "SAVES", steps: [100, 500, 1000, 2500], of: (s) => s.saves },
  { id: "shots", de: "SCHÜSSE AUFS TOR", en: "SHOTS ON TARGET", steps: [250, 1000, 2500, 5000], of: (s) => s.shots },
  { id: "mvps", de: "MVPS", en: "MVPS", steps: [25, 100, 250, 500], of: (s) => s.mvps },
  { id: "wins", de: "SIEGE", en: "WINS", steps: [50, 250, 500, 1000], of: (s) => s.wins },
  { id: "matches", de: "SPIELE", en: "MATCHES", steps: [100, 500, 1000, 2500], of: (s) => s.games },
  { id: "ranked", de: "RANKED-SIEGE", en: "RANKED WINS", steps: [25, 100, 250, 500], of: (s) => s.rankedWins },
];

const num = (n, lang) => Math.floor(Number(n) || 0).toLocaleString(lang === "de" ? "de-CH" : "en-US");

/** a tracker's own milestone colour for a count (null below the first step) */
function milestoneLook(t, v) {
  let look = null;
  t.steps.forEach((step, i) => {
    if (v >= step) look = MILESTONE_LOOKS[i];
  });
  return look;
}

/**
 * every tracker title of a player: [{ code, text, look, rank, live, src, next }]. colors: the tracker colours the
 * player has from ranked seasons (["ice", "red", ...]).
 */
function trackerTitles(stats, lang, colors) {
  const s = stats || {};
  const de = lang === "de";
  const won = (colors || []).reduce((a, c) => (BRIGHT.includes(c) ? brighter(a, c) : a), "tracker");
  // only trackers in colour: a colour is the reward that makes a tracker a title (a milestone or a ranked season)
  return trackerAll(s, de, won).filter((x) => x.look !== "tracker");
}
/** one tracker's words with the player's number, colour or not (the reward card's sample: "TORE: 72") */
function trackerSample(stats, lang) {
  return trackerAll(stats || {}, lang === "de", "tracker")[0].text;
}
function trackerAll(s, de, won) {
  return TRACKERS.map((t) => {
    const v = Number(t.of(s)) || 0;
    const mine = milestoneLook(t, v);
    const look = mine ? brighter(won, mine) : won;
    const next = t.steps.find((x) => v < x) || null;
    return {
      code: `tr:${t.id}`,
      text: `${de ? t.de : t.en}: ${num(v, de ? "de" : "en")}`,
      look,
      rank: 1,
      live: true,
      next,
      src: look === "tracker" ? { de: "Zähler: zählt bei jedem Match mit", en: "Tracker: counts with every match" } : { de: "Zähler in Farbe: zählt bei jedem Match mit", en: "Tracker in colour: counts with every match" },
    };
  });
}

/** a win of an event the game gives no title for: "<NAME> CHAMPION" (gold, glowing) */
function eventTitle(source, id, name) {
  const n = String(name || "")
    .replace(/[\u0000-\u001f\u007f\t|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!n) return null;
  const text = `${n} Champion`.slice(0, 40);
  return { code: `ev:${source}:${id}`, text, look: "gold", rank: 45, src: srcOf({ de: "Sieg: {name}", en: "Won: {name}" }, { name: n }) };
}

/**
 * Placings of an event the game gives no title for (a hosted or an organizer's tournament): the champion's title
 * as before ("<NAME> Champion", code ev:<source>:<id>), and for bigger events a title for the runner-up and the
 * semi-finalists too. prestige: the event's weight (tournaments' presets: an Open 0.85, a Major 1.3, Worlds 1.3);
 * the colour follows it: the bigger the event, the brighter the title.
 * places: [championTeam, runnerUp, third, fourth] -> [{ place, title }]
 */
function eventPlacingTitles(source, id, name, prestige, places) {
  const n = String(name || "")
    .replace(/[\u0000-\u001f\u007f\t|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!n) return [];
  const p = Number(prestige) || 1;
  const big = p >= 1.25;
  const mid = p >= 1;
  const out = [];
  const list = Array.isArray(places) ? places : [];
  const champ = eventTitle(source, id, name);
  if (list[0] != null && champ) out.push({ place: 1, team: list[0], title: { ...champ, look: big ? "gold" : mid ? "gold" : "ice" } });
  if (list[1] != null && mid) out.push({ place: 2, team: list[1], title: { code: `ev:${source}:${id}:2`, text: `${n} Finalist`.slice(0, 40), look: big ? "ice" : "purple", rank: big ? 35 : 25, src: srcOf({ de: "Finale: {name}", en: "Final: {name}" }, { name: n }) } });
  if (big) {
    for (const k of [2, 3]) {
      if (list[k] == null) continue;
      out.push({ place: k + 1, team: list[k], title: { code: `ev:${source}:${id}:${k + 1}`, text: `${n} Semifinalist`.slice(0, 40), look: "purple", rank: 20, src: srcOf({ de: "Halbfinale: {name}", en: "Semi-final: {name}" }, { name: n }) } });
    }
  }
  return out;
}

// ------------------------------------------------------------------ the titles of the other players in ranked
//
// In a ranked lobby every player wears something, and the higher the lobby the more colour: a Grand Champion
// lobby is full of red season titles, glowing tournament wins and coloured trackers. The players of a ranked match
// that have no title of their own (the random players, and pros without one) get one here: real Rocket League
// titles of the catalog (their season titles, tournament wins, esports, community) and our coloured trackers, picked
// by their rank and always the same for the same name.

const TOUR_RANKS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Champion", "GrandChampion", "SuperSonicLegend"];
/** a ranked tier index (ranked rating.js TIERS: 0 Bronze I … 21 Supersonic Legend) as its rank group 0-7 */
const groupOfTier = (tier) => (Number(tier) >= 21 ? 7 : Math.max(0, Math.min(6, Math.floor((Number(tier) || 0) / 3))));

/** the catalog's titles the lobby draws from (once per catalog) */
function lobbyPools(cat) {
  const titles = (cat && cat.titles) || [];
  const ids = (re) => titles.filter((t) => re.test(t[0])).map((t) => t[0]);
  const tour = {};
  for (const t of titles) {
    const m = /^AutoTour_\d+_([A-Za-z]+)_[12]$/.exec(t[0]);
    if (m && TOUR_RANKS.includes(m[1])) (tour[m[1]] = tour[m[1]] || []).push(t[0]);
  }
  return {
    gc: ids(/^(Season\d+GrandChampion|S\d+_Grand_Champion)$/),
    ssl: ids(/^S\d+_Super[Ss]onic_Legend$/),
    tour,
    esports: titles.filter((t) => t[3] === "esports" && /Contender|Elite|Finalist/.test(t[0])).map((t) => t[0]),
    plain: ids(/^XP_/),
    community: titles.filter((t) => t[3] === "community" && !/_Creator$/.test(t[0])).map((t) => t[0]),
  };
}

/** a number from a text (FNV-1a), and a small random generator on it: the same name, the same title */
function seedOf(text) {
  let h = 2166136261;
  for (const ch of String(text || "")) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickOne = (r, list) => (list && list.length ? list[Math.floor(r() * list.length)] : null);
function weighted(r, table) {
  const live = table.filter(([, w]) => w > 0);
  const sum = live.reduce((a, [, w]) => a + w, 0);
  let x = r() * sum;
  for (const [k, w] of live) {
    x -= w;
    if (x < 0) return k;
  }
  return live.length ? live[live.length - 1][0] : null;
}

/** how likely a player of a rank group shows a title at all, and what kind (weights per group 0 Bronze … 7 SSL) */
const LOBBY = [
  { show: 0.35, w: { plain: 55, tracker: 25, tour: 20 } },
  { show: 0.4, w: { plain: 50, tracker: 28, tour: 22 } },
  { show: 0.45, w: { plain: 40, tracker: 30, tour: 25, community: 5 } },
  { show: 0.55, w: { plain: 25, tracker: 30, tour: 35, community: 10 } },
  { show: 0.65, w: { plain: 15, tracker: 30, tour: 40, community: 10, season: 5 } },
  { show: 0.78, w: { plain: 8, tracker: 25, tour: 32, community: 7, season: 23, esports: 5 } },
  { show: 0.9, w: { plain: 3, tracker: 20, tour: 30, community: 5, season: 35, esports: 7 } },
  { show: 0.96, w: { tracker: 15, tour: 25, community: 4, season: 44, esports: 12 } },
];

/**
 * The title a player of a ranked lobby wears: { id, text } (text "" = the title's own words) or null (none).
 * seed: the player's name; tier: his ranked tier index; pools: lobbyPools(catalog); lang for the trackers' words.
 */
function lobbyTitle(seed, tier, pools, lang) {
  if (!pools) return null;
  const g = groupOfTier(tier);
  const r = rng(seedOf(`lobby:${seed}`));
  const row = LOBBY[g];
  if (r() >= row.show) return null;
  const kind = weighted(r, Object.entries(row.w));
  const de = lang === "de";
  if (kind === "season") {
    // a season title of a rank he reached: SSL players mostly carry SSL or GC titles, GCs red ones, Champions ours
    if (g >= 7 && r() < 0.55 && pools.ssl.length) return { id: pickOne(r, pools.ssl), text: "" };
    if (g >= 6 && pools.gc.length) return { id: pickOne(r, pools.gc), text: "" };
    return { id: LOOK.purple, text: `S${1 + Math.floor(r() * 16)} CHAMPION` };
  }
  if (kind === "tour") {
    // a tournament won at his rank or a bit below (the _2 versions glow brighter at the top)
    const at = Math.max(0, g - (r() < 0.65 ? 0 : 1));
    const list = pools.tour[TOUR_RANKS[at]] || [];
    const top = list.filter((id) => /_2$/.test(id));
    const id = pickOne(r, g >= 5 && top.length && r() < 0.6 ? top : list);
    return id ? { id, text: "" } : null;
  }
  if (kind === "esports") return pools.esports.length ? { id: pickOne(r, pools.esports), text: "" } : null;
  if (kind === "community") return pools.community.length ? { id: pickOne(r, pools.community), text: "" } : null;
  if (kind === "plain") return pools.plain.length ? { id: pickOne(r, pools.plain), text: "" } : null;
  // a tracker in a colour that fits the rank, with a number that fits too
  const t = pickOne(r, TRACKERS.filter((x) => x.id !== "ranked")) || TRACKERS[0];
  const looks = g >= 7 ? ["gold", "pink", "ssl", "red"] : g >= 6 ? ["red", "gold", "ice", "purple"] : g >= 4 ? ["ice", "purple", "gold", "lime"] : ["lime", "ice", "tracker"];
  const look = pickOne(r, looks);
  const top = t.steps[Math.min(t.steps.length - 1, Math.max(0, g - 3))] * (1.2 + g * 0.35);
  const v = Math.round(t.steps[0] * 0.5 + r() * top);
  return { id: LOOK[look] || LOOK.tracker, text: `${de ? t.de : t.en}: ${num(v, de ? "de" : "en")}` };
}

/** keep a stored title list tidy: one per code (the newest), at most 200 */
function addTo(list, t, at) {
  const out = Array.isArray(list) ? list.filter((x) => x && x.code !== t.code) : [];
  out.push(t.color ? { code: t.code, color: t.color, src: t.src, at: at || null } : { code: t.code, text: t.text, look: t.look, rank: t.rank, src: t.src, at: at || null, ...(t.fx ? { fx: t.fx } : {}) });
  return out.slice(-200);
}

module.exports = { LOOK, BRIGHT, LEVELS, TOP, TRACKERS, MILESTONE_LOOKS, seasonTitles, seasonRewards, seasonPreview, trackerTitles, trackerSample, eventTitle, eventPlacingTitles, lobbyPools, lobbyTitle, groupOfTier, seedOf, addTo, MODE };
