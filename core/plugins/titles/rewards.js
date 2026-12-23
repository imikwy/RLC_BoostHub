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

/** infer a numeric season order from a Rocket League title id/label (so old vs recent seasons separate cleanly) */
function seasonNumOf(t) {
  const id = String(t[0] || "");
  const lbl = String(t[1] || "");
  const m1 = /\bS(\d{1,2})\b/i.exec(lbl);
  if (m1) return Number(m1[1]);
  const m2 = /^S(\d{1,2})_/i.exec(id);
  if (m2) return Number(m2[1]);
  const m3 = /^Season(\d{1,2})/i.exec(id);
  if (m3) return Number(m3[1]);
  return 0;
}

/** the catalog's titles the lobby draws from (once per catalog) */
function lobbyPools(cat) {
  const titles = (cat && cat.titles) || [];
  const ids = (re) => titles.filter((t) => re.test(t[0])).map((t) => t[0]);
  const tour = {};
  const tourRecent = {};
  const tourOld = {};
  const pentathlon = {};
  const tourRows = {};
  for (const t of titles) {
    const m = /^AutoTour_(\d+)_([A-Za-z]+)_[12]$/.exec(t[0]);
    if (m && TOUR_RANKS.includes(m[2])) {
      (tour[m[2]] = tour[m[2]] || []).push(t[0]);
      (tourRows[m[2]] = tourRows[m[2]] || []).push([Number(m[1]) || 0, t[0]]);
    }
    const mp = /^Pentathlon_\d+_([A-Za-z]+)_[12]$/.exec(t[0]);
    if (mp && TOUR_RANKS.includes(mp[1])) (pentathlon[mp[1]] = pentathlon[mp[1]] || []).push(t[0]);
  }
  for (const [rk, rows] of Object.entries(tourRows)) {
    rows.sort((a, b) => a[0] - b[0]);
    const cut = Math.max(1, Math.floor(rows.length * 0.55));
    tourOld[rk] = rows.slice(0, cut).map((x) => x[1]);
    tourRecent[rk] = rows.slice(cut).map((x) => x[1]);
    if (!tourRecent[rk].length) tourRecent[rk] = tour[rk];
  }
  const gcRows = titles.filter((t) => /^(Season\d+GrandChampion|S\d+_Grand_Champion)$/i.test(t[0]));
  const sslRows = titles.filter((t) => /^S\d+_Super[Ss]onic_Legend$/i.test(t[0]));
  gcRows.sort((a, b) => seasonNumOf(a) - seasonNumOf(b));
  sslRows.sort((a, b) => seasonNumOf(a) - seasonNumOf(b));
  const splitHalf = (rows) => {
    const list = rows.map((t) => t[0]);
    const cut = Math.max(1, Math.floor(list.length * 0.5));
    return { all: list, old: list.slice(0, cut), recent: list.slice(cut) };
  };
  const gcSplit = splitHalf(gcRows);
  const sslSplit = splitHalf(sslRows);

  const gcExtra = titles
    .filter((t) => /Dunk.?Master|RNG.?Champ|Blizzard.?Wizard|Floor.?Destroyer/i.test(t[0] + " " + (t[1] || "")))
    .map((t) => t[0]);
  const sslExtra = titles
    .filter((t) => /SSL_(Rumble|DropShot|Hoops|SnowDay)|Ice.?Titan|Tile.?Annihilator|RNGenius|Legendary.?Baller/i.test(t[0] + " " + (t[1] || "")))
    .map((t) => t[0]);
  const fun = titles
    .filter(
      (t) =>
        (t[3] === "rocketpass" || t[3] === "community" || /^Est_|^RP_|^XP_/.test(t[0])) &&
        !/_Creator$|Developer|Moderator|Analyst|Caster|RLCS|Coach|Staff|Admin/i.test(t[0] + " " + (t[1] || ""))
    )
    .map((t) => t[0]);

  return {
    gc: gcSplit.all,
    gcOld: gcSplit.old,
    gcRecent: gcSplit.recent.length ? gcSplit.recent : gcSplit.all,
    ssl: sslSplit.all,
    sslOld: sslSplit.old,
    sslRecent: sslSplit.recent.length ? sslSplit.recent : sslSplit.all,
    gcExtra,
    sslExtra,
    tour,
    tourRecent,
    tourOld,
    pentathlon,
    esports: titles.filter((t) => t[3] === "esports" && /Contender|Elite|Finalist/.test(t[0])).map((t) => t[0]),
    plain: ids(/^XP_/),
    community: titles.filter((t) => t[3] === "community" && !/_Creator$|Developer|Moderator|Analyst|Caster/i.test(t[0])).map((t) => t[0]),
    fun,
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
  { show: 0.42, w: { plain: 44, fun: 20, tour: 26, pentathlon: 4, tracker: 6 } },
  { show: 0.5, w: { plain: 38, fun: 22, tour: 28, pentathlon: 5, tracker: 7 } },
  { show: 0.58, w: { plain: 30, fun: 22, tour: 32, pentathlon: 6, community: 4, tracker: 6 } },
  { show: 0.66, w: { plain: 20, fun: 22, tour: 36, pentathlon: 8, community: 6, tracker: 8 } },
  { show: 0.74, w: { plain: 12, fun: 20, tour: 40, pentathlon: 10, community: 8, tracker: 10 } },
  { show: 0.84, w: { plain: 6, fun: 16, tour: 34, pentathlon: 10, season: 20, extra: 4, community: 5, tracker: 5 } },
  { show: 0.91, w: { fun: 10, tour: 26, pentathlon: 8, season: 36, extra: 10, esports: 5, tracker: 5 } },
  { show: 0.95, w: { fun: 6, tour: 28, pentathlon: 6, season: 42, extra: 6, esports: 9, tracker: 3 } },
];

/**
 * The title a player of a ranked / 6Mans / cup lobby wears: { id, text } (text "" = the title's own words) or null (none).
 * Uses Current MMR & Peak MMR when provided in `meta` ({ mmr, peakMmr }) for authentic RL title distribution:
 *   - Peak MMR >= 2000+: Pink SSL Tournament Winner, Recent SSL, SSL Extra, Esports
 *   - Peak SSL (>= 1860) & currently high GC3/SSL (>= 1760): Recent Season SSL / SSL Tourney
 *   - Peak SSL (>= 1860) & currently low GC (1435..1759): Older Season SSL (authentic ex-SSL vibe!)
 *   - Peak GC (1435..1859): Recent Season GC, Red/White GC Tourney, Dunk Master / Extra GC, Pentathlon
 *   - Bronze..Champion: Rank-accurate Tournament Winners (including 3x Green _2!), Pentathlon, Fun/XP tags, rare no-title
 */
function lobbyTitle(seed, tier, pools, lang, meta = null) {
  if (!pools) return null;
  const g = groupOfTier(tier);
  const r = rng(seedOf(`lobby:${seed}`));
  const row = LOBBY[g];
  if (r() >= row.show) return null;

  const curMmr = meta && Number.isFinite(Number(meta.mmr)) ? Number(meta.mmr) : null;
  const peakMmr = meta && Number.isFinite(Number(meta.peakMmr)) ? Number(meta.peakMmr) : curMmr;
  const tIdx = Math.max(0, Math.min(21, Number(tier) || 0));
  const sub = tIdx >= 21 ? 2 : tIdx % 3; // 0 = I, 1 = II, 2 = III
  const effectivePeakGroup =
    peakMmr != null
      ? peakMmr >= 1860
        ? 7
        : peakMmr >= 1435
          ? 6
          : peakMmr >= 1075
            ? 5
            : peakMmr >= 835
              ? 4
              : g
      : g;
  const isHighSsl = (peakMmr != null && peakMmr >= 2000) || (curMmr != null && curMmr >= 1980);
  const isWashedSsl = peakMmr != null && peakMmr >= 1860 && curMmr != null && curMmr < 1760;

  const kind = weighted(r, Object.entries(row.w));
  const de = lang === "de";

  const pickTourFrom = (list, glowChance) => {
    if (!list || !list.length) return null;
    const glowing = list.filter((id) => /_2$/.test(id));
    const id = pickOne(r, glowing.length && r() < glowChance ? glowing : list);
    return id ? { id, text: "" } : null;
  };

  if (kind === "season") {
    // Ex-SSL sitting in low GC or GC3 wears an OLDER season SSL title!
    if ((isWashedSsl || tIdx === 20) && pools.sslOld && pools.sslOld.length && r() < (tIdx === 20 ? 0.45 : 0.72)) {
      return { id: pickOne(r, pools.sslOld), text: "" };
    }
    // Current high GC3 / SSL with SSL peak wears a RECENT season SSL title!
    if ((effectivePeakGroup >= 7 || g >= 7) && (pools.sslRecent?.length || pools.ssl?.length)) {
      if (g >= 7 || (curMmr != null && curMmr >= 1760) || r() < 0.55) {
        return { id: pickOne(r, pools.sslRecent?.length ? pools.sslRecent : pools.ssl), text: "" };
      }
      if (pools.sslOld?.length) return { id: pickOne(r, pools.sslOld), text: "" };
    }
    // GC1-GC3 wears a RECENT season GC title (or occasional older GC)
    if ((effectivePeakGroup >= 6 || g >= 6) && (pools.gcRecent?.length || pools.gc?.length)) {
      const src = r() < 0.78 && pools.gcRecent?.length ? pools.gcRecent : pools.gc;
      return { id: pickOne(r, src), text: "" };
    }
    // High Champion (C2-C3): older Grand Champion season title (S10-S19) or older GC Tournament Winner (ex-GC vibe!)
    if (g === 5 && sub >= 1) {
      if (pools.gcOld?.length && r() < (sub === 2 ? 0.65 : 0.45)) {
        return { id: pickOne(r, pools.gcOld), text: "" };
      }
      const gcTour = pickTourFrom(pools.tourOld?.GrandChampion?.length ? pools.tourOld.GrandChampion : pools.tour.GrandChampion, 0.25);
      if (gcTour) return gcTour;
    }
    // Never generate fake "S15 CHAMPION" titles (they don't exist in Rocket League): use Champion Tournament / Pentathlon instead!
    const champGlow = g === 5 ? (sub === 2 ? 0.65 : sub === 1 ? 0.44 : 0.22) : 0.25;
    const champTour = pickTourFrom(pools.tour.Champion, champGlow);
    if (champTour) return champTour;
    const champPent = pickOne(r, pools.pentathlon?.Champion);
    return champPent ? { id: champPent, text: "" } : null;
  }

  if (kind === "tour") {
    // High SSL (2000+): Pink SSL Tournament Winner (_2) heavily featured!
    if (isHighSsl && pools.tour.SuperSonicLegend?.length) {
      return pickTourFrom(pools.tour.SuperSonicLegend, 0.68);
    }
    // GC3 (tier 20): chance of SSL Tournament Winner (ex-SSL / tournament winner)
    if (tIdx === 20 && pools.tour.SuperSonicLegend?.length && r() < 0.35) {
      return pickTourFrom(pools.tour.SuperSonicLegend, 0.25);
    }
    // D3 (tier 14): chance of recent Champion Tournament Winner (recently dropped from Champ)
    if (tIdx === 14 && (pools.tourRecent?.Champion?.length || pools.tour.Champion?.length) && r() < 0.38) {
      return pickTourFrom(pools.tourRecent?.Champion?.length ? pools.tourRecent.Champion : pools.tour.Champion, 0.18);
    }
    // C2-C3 (tier 16-17): occasional older Grand Champion Tournament Winner
    if (g === 5 && sub >= 1 && (pools.tourOld?.GrandChampion?.length || pools.tour.GrandChampion?.length) && r() < (sub === 2 ? 0.28 : 0.16)) {
      return pickTourFrom(pools.tourOld?.GrandChampion?.length ? pools.tourOld.GrandChampion : pools.tour.GrandChampion, 0.22);
    }
    const baseGroup = Math.max(g, effectivePeakGroup);
    const at = Math.max(0, baseGroup - (r() < 0.72 ? 0 : 1));
    const list = pools.tour[TOUR_RANKS[at]] || [];
    // _2 is Green 3x Tournament Winner for Bronze..Champion (higher chance on C2-C3!), Red for GC, Pink for SSL!
    const glowChance = at >= 7 ? (isHighSsl ? 0.68 : 0.35) : at >= 6 ? 0.5 : at === 5 ? (sub === 2 ? 0.65 : sub === 1 ? 0.44 : 0.22) : 0.32;
    return pickTourFrom(list, glowChance);
  }

  if (kind === "pentathlon") {
    const at = Math.max(0, Math.min(7, Math.max(g, effectivePeakGroup) - (r() < 0.75 ? 0 : 1)));
    const list = (pools.pentathlon && pools.pentathlon[TOUR_RANKS[at]]) || [];
    if (list.length) return { id: pickOne(r, list), text: "" };
  }

  if (kind === "extra") {
    if ((g >= 7 || effectivePeakGroup >= 7) && pools.sslExtra?.length && r() < 0.45) {
      return { id: pickOne(r, pools.sslExtra), text: "" };
    }
    if (pools.gcExtra?.length) return { id: pickOne(r, pools.gcExtra), text: "" };
  }

  if (kind === "esports") return pools.esports.length ? { id: pickOne(r, pools.esports), text: "" } : null;
  if (kind === "fun") return pools.fun?.length ? { id: pickOne(r, pools.fun), text: "" } : pools.community.length ? { id: pickOne(r, pools.community), text: "" } : null;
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
