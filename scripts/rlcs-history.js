#!/usr/bin/env node
"use strict";

/**
 * Builds the records of "RLCS History" (core/plugins/historical/data/rlcs.json.gz): every RLCS and Rival Series season
 * since 2016 with its regions, events, stages, dates, prize money, points, clubs and players.
 *
 *   node scripts/rlcs-history.js             build
 *   node scripts/rlcs-history.js --report    build, and say what each season holds
 *
 * Read from the Liquipedia Rocket League wiki the way scripts/liquipedia-pack.js reads it (its User-Agent, one request
 * in two seconds, 50 pages each, all kept in .liquipedia-cache; CC-BY-SA 3.0, credited in CREDITS.md): dates, prize
 * money, points, line-ups, nations, birthdays and the results of about 24,000 series. No pictures.
 * Ours: how each season was played (rlcs-history/plan.js) and how strong everybody is (`ratings` below: worked out from
 * those results; nobody's numbers are taken over).
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const L = require("./liquipedia-pack");
const R = require("./rlcs-history/read");
const { PLAN } = require("./rlcs-history/plan");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "core", "plugins", "historical", "data", "rlcs.json.gz");
const PACK = path.join(ROOT, "core", "plugins", "world-plus", "packs", "rl-liquipedia.json");
const { fold } = L;

/** clubs a region keeps in a season (its qualifiers had hundreds more) */
const KEEP = { eu: 72, na: 72 };
const KEEP_OTHER = 40;

// ------------------------------------------------------------------ reading

async function readPages() {
  const client = new L.Client({ contact: L.HOMEPAGE, cacheDir: path.join(ROOT, ".liquipedia-cache"), log: console.log });
  const titles = [];
  let more = null;
  do {
    const j = await client.api(L.API, { action: "query", list: "allpages", apprefix: "Rocket League Championship Series", apnamespace: "0", aplimit: "500", apfilterredir: "nonredirects", ...(more ? { apcontinue: more } : {}) });
    titles.push(...j.query.allpages.map((p) => p.title));
    more = j.continue && j.continue.apcontinue;
  } while (more);
  const want = new Set(R.SEASONS.flatMap((s) => PLAN[s.key]().flatMap((e) => [pageOf(s, e), ...PARTS.map((x) => pageOf(s, e) + x)])));
  const texts = await L.pagesText(client, L.API, titles.filter((t) => want.has(t)), console.log);
  return { client, texts };
}
/** the birthday and nation on the players' own pages: 50 a request, every answer kept (null: no page) */
async function readPeople(client, titles) {
  const file = path.join(ROOT, ".liquipedia-cache", "rlcs-people.json");
  const kept = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const want = titles.filter((t) => t && kept[t] === undefined);
  for (let i = 0; i < want.length; i += 500) {
    const part = want.slice(i, i + 500);
    const pages = await L.pagesText(client, L.API, part);
    for (const t of part) {
      const p = pages.has(t) ? L.parsePlayerPage(pages.get(t), t) : null;
      kept[t] = p ? { born: p.born, nation: p.nation } : null;
    }
    fs.writeFileSync(file, JSON.stringify(kept));
    console.log(`  players' pages: ${Math.min(want.length, i + 500)} of ${want.length}`);
  }
  return new Map(Object.entries(kept).filter((x) => x[1]));
}
/** parts of an event that have a page of their own */
const PARTS = ["/Playoffs", "/Group Stage", "/Wildcard"];
const pageOf = (s, e) => R.RLCS + s.page + (e.page ? "/" + e.page : "");

// ------------------------------------------------------------------ clubs

/** one club under several names (its name of the time stays on show) */
const SAME = [
  ["nrg", "generalnrg"],
  ["vitality", "renaultvitality"],
  ["g2", "g2stride"],
  ["endpoint", "endpointcex"],
  ["gentlemates", "gentlematesalpine"],
  ["pioneers", "quiktrippioneers"],
  ["chiefs", "helfiechiefs"],
  ["geng", "gengmobil1racing"],
];
/** how the wiki's results shorten club names */
const SHORT = { rstv: "Team Vitality", wc: "Wildcard", "three rats": "3RATS", gfe: "Gale Force eSports", nv: "Team Envy", f3: "FlipSid3 Tactics", c9: "Cloud9", ng: "Northern Gaming", ibp: "iBUYPOWER", ssg: "Spacestation Gaming", kcorp: "Karmine Corp", kc: "Karmine Corp", pk: "Pittsburgh Knights", nip: "Ninjas in Pyjamas", eg: "Evil Geniuses", col: "Complexity Gaming", gzg: "Ground Zero Gaming", tsm: "TSM", bds: "Team BDS", v1: "Version1", jam: "Just a Minute Gaming", uudd: "Up Up Down Down", kou: "Kings of Urban", xl: "exceL eSports", barca: "FC Barcelona", dig: "Dignitas", nrg: "NRG", fk: "FlyQuest", gg: "Gaimin Gladiators" };
const AREA = (r) => (/^apac/.test(r) ? "apac" : r);
const core = (name) => {
  const k = fold(String(name).replace(/^(team|the) /i, "").replace(/\b(e-?sports?|gaming|club)\b/gi, "")) || fold(name) || String(name).trim().toLowerCase().replace(/\s+/g, "-");
  const s = SAME.find((x) => x.includes(k));
  return s ? s[0] : k;
};

/** the club a page's result means, among the line-ups that were there: exact, by its short name, else the one like it */
function finder(lineups) {
  const by = new Map(lineups.map((t) => [core(t.team), t]));
  const kept = new Map();
  return (name) => {
    if (kept.has(name)) return kept.get(name);
    const k = core(SHORT[name.toLowerCase()] || name.replace(/\s*\([^)]*\)\s*$/, ""));
    let hit = by.get(k) || null;
    if (!hit && k.length > 2) {
      const like = [...by].filter(([c]) => c.length > 2 && (c.startsWith(k) || k.startsWith(c)));
      if (like.length === 1) hit = like[0][1];
    }
    if (!hit) {
      const first = lineups.filter((t) => fold(t.team.split(/[\s-]+/).map((w) => w[0]).join("")) === k);
      if (first.length === 1) hit = first[0];
    }
    kept.set(name, hit);
    return hit;
  };
}

/** a tag of up to four letters for a club */
function tagOf(name) {
  const plain = String(name).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 ]/g, "").trim();
  const words = plain.split(/\s+/).filter((w) => w && !/^(team|the|e?sports?|gaming|club)$/i.test(w));
  const w = words.length ? words : plain.split(/\s+/);
  const t = w.length > 1 ? w.slice(0, 4).map((x) => x[0]).join("") : (w[0] || "TBD").slice(0, w[0] && w[0].length <= 4 ? 4 : 3);
  return (t || "TBD").toUpperCase();
}
const TAG = { nrg: "NRG", vitality: "VIT", g2: "G2", cloud9: "C9", flipsid3tactics: "F3", galeforce: "GFE", dignitas: "DIG", envy: "NV", spacestation: "SSG", karminecorp: "KC", bds: "BDS", ninjasinpyjamas: "NIP", evilgeniuses: "EG", complexity: "COL", northern: "NG", fcbarcelona: "FCB", reciprocity: "REC", falcons: "FLCN", geng: "GENG", psg: "PSG", groundzero: "GZG", chiefs: "CHF", renegades: "RNG", furia: "FUR", opticgaming: "OPTC", version1: "V1", moist: "MST", endpoint: "END", oxygen: "OXG", ghost: "GHST", rogue: "RGE", pittsburghknights: "PK", mockiteu: "MCK", ibuypower: "IBP", kingsofurban: "KOU", twistedminds: "TM", gentlemates: "M8", method: "MTD", eunited: "UTD", solomid: "TSM", teamsolomid: "TSM" };
/** colours of clubs our own pack has none or others for (the rest: made from the name) */
const COLOURS = { solomid: ["#f3f3f3", "#101010"], psg: ["#004170", "#da291c"], cloud9: ["#00aeef", "#f4f7fa"], flipsid3tactics: ["#1f9bd7", "#0b1a2b"], galeforce: ["#e4002b", "#1b1b1b"], ibuypower: ["#1f6fe0", "#111318"], kingsofurban: ["#7a3cff", "#15102a"], northern: ["#2f9e44", "#101a13"], mockiteu: ["#00a3e0", "#101820"], reciprocity: ["#c8102e", "#111111"], fcbarcelona: ["#a50044", "#004d98"], pittsburghknights: ["#ffb81c", "#101820"], method: ["#e8751a", "#1a1a1a"], rogue: ["#0a6cff", "#0c1220"], ghost: ["#f2f2f2", "#1b1b1b"], envy: ["#1c5eff", "#0a1030"], precisionz: ["#d62839", "#17171b"], orbit: ["#2fb4e9", "#0e1a24"], genesis: ["#8a2be2", "#150d22"], take3: ["#ff7f11", "#1a1410"], selfless: ["#c1121f", "#f1f1f1"], alphasydney: ["#e63946", "#12161c"], tainted: ["#7cb518", "#10150a"] };
function coloursOf(key, org) {
  if (COLOURS[key]) return COLOURS[key];
  if (org && org.colors && org.colors.length > 1) return org.colors.slice(0, 2);
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const hue = h % 360;
  const hex = (H, S, B) => "#" + [0, 8, 4].map((n) => { const k = (n + H / 30) % 12; const a = S * Math.min(B, 1 - B); return Math.round(255 * (B - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }).join("");
  return [hex(hue, 0.55 + ((h >> 9) % 30) / 100, 0.45 + ((h >> 14) % 12) / 100), hex((hue + 200) % 360, 0.25, 0.12)];
}

// ------------------------------------------------------------------ how strong everybody was

/** where a region starts when its first series is played; the Majors and World Championships move them from there */
const BASE = { eu: 1500, na: 1500, oce: 1340, sam: 1330, mena: 1380, apac: 1230, ssa: 1130 };

/**
 * Elo of every player over all recorded series, in the order they were played: a club is as strong as its three. A
 * season's value is the mean of a player's standing after each of its events, so it says how somebody played then: half
 * his own standing, half that of the three (nobody wins a series alone, and the results do not say who did what).
 */
function elo(events) {
  const now = new Map();
  const seasons = new Map(); // season -> player -> { sum, n }
  for (const ev of events) {
    const { rec, plan } = ev;
    const find = ev.find;
    const start = (t) => {
      const home = BASE[AREA(ev.areaOf(t))] || 1300;
      // (a newcomer starts near the two he plays with, not at the bottom)
      const mates = t.ids.filter((p) => now.has(p)).map((p) => now.get(p));
      const first = mates.length ? mates.reduce((n, x) => n + x, 0) / mates.length - 30 : home - (plan.kind === "lcq" ? 130 : plan.region === "world" ? 0 : 60);
      for (const p of t.ids) if (!now.has(p)) now.set(p, first);
    };
    const strength = (t) => t.ids.reduce((n, p) => n + now.get(p), 0) / t.ids.length;
    const K = plan.region === "world" ? 44 : plan.kind === "lcq" ? 18 : 26;
    for (const s of rec.series) {
      const a = find(s.a);
      const b = find(s.b);
      if (!a || !b || a === b) continue;
      start(a), start(b);
      const expect = 1 / (1 + 10 ** ((strength(b) - strength(a)) / 400));
      const gap = 1 + Math.min(3, Math.abs(s.s[0] - s.s[1])) * 0.12;
      const d = K * gap * ((s.w ? 0 : 1) - expect);
      for (const p of a.ids) now.set(p, now.get(p) + d);
      for (const p of b.ids) now.set(p, now.get(p) - d);
    }
    const m = seasons.get(ev.season) || seasons.set(ev.season, new Map()).get(ev.season);
    const weight = plan.kind === "lcq" ? 1 : plan.region === "world" ? 6 : 3;
    for (const t of rec.lineups) {
      start(t);
      for (const p of t.ids) {
        const x = m.get(p) || m.set(p, { sum: 0, n: 0 }).get(p);
        x.sum += (now.get(p) + strength(t)) * 0.5 * weight;
        x.n += weight;
      }
    }
  }
  return seasons;
}
/**
 * A season's Elo as the game's ratings: the best ten of the season stand for 92, whoever is behind them loses less and
 * less with every step (a regional qualifier player is about 60, nobody is below 48).
 */
function ratings(values) {
  const list = [...values].map(([p, x]) => [p, x.sum / x.n, x.n]);
  // (a season without international events: whoever played most of it)
  const enough = list.filter((x) => x[2] >= 6).length >= 10 ? 6 : 3;
  const best = list.filter((x) => x[2] >= enough).map((x) => x[1]).sort((a, b) => b - a).slice(0, 10);
  const top = best.reduce((n, x) => n + x, 0) / Math.max(1, best.length);
  return new Map(
    list.map(([p, e]) => {
      const d = top - e;
      const r = d <= 0 ? 92 - d / 45 : 92 - 44 * (1 - Math.exp(-d / 560));
      return [p, Math.max(48, Math.min(95, Math.round(r)))];
    })
  );
}

// ------------------------------------------------------------------ putting it together

const day = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
/** the stages of an event with their days inside it (from the page, else shared out evenly) */
function staged(plan, rec) {
  const span = day(rec.start, rec.end) + 1;
  const n = plan.stages.length;
  const fromPage = rec.days.length === n ? rec.days.map((d) => [Math.max(0, day(rec.start, d[0])), Math.min(span - 1, day(rec.start, d[1]))]) : null;
  const ok = fromPage && fromPage.every((d, i) => d[0] <= d[1] && (!i || d[0] >= fromPage[i - 1][0]));
  return plan.stages.map((s, i) => {
    const days = ok ? fromPage[i] : [Math.floor((i * span) / n), Math.max(Math.floor((i * span) / n), Math.floor(((i + 1) * span) / n) - 1)];
    return { ...s, days };
  });
}

/**
 * The arenas a season was played on: name -> how often, from the arena the pages give for every game. (Many series name
 * DFH Stadium for want of a better one: counted by its root, so it stays the most common and not the only one.)
 */
function arenasOf(texts, s) {
  const n = new Map();
  for (const [title, text] of texts)
    if (title.startsWith(R.RLCS + s.page + "/") || title === R.RLCS + s.page)
      for (const m of text.matchAll(/\|\s*map\s*=\s*([^|\n}{]+)/g)) {
        const name = m[1].trim().replace(/\s+/g, " ").replace("Aquadome", "AquaDome");
        if (/^[A-Z][A-Za-z ]+( \([A-Za-z0-9 ]+\))?$/.test(name) && name.length > 6 && name !== "Default") n.set(name, (n.get(name) || 0) + 1);
      }
  const all = [...n.values()].reduce((a, b) => a + b, 0);
  return Object.fromEntries([...n].filter((x) => x[1] >= Math.max(3, all * 0.004)).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(Math.sqrt(v))]));
}

/** the year a season began in */
const yearOf = (s) => ({ 1: 2016, 2: 2016, 3: 2017, 4: 2017, 5: 2018, 6: 2018, 7: 2019, 8: 2019, 9: 2020, X: 2020, 2022: 2021, 2023: 2022, 2026: 2025, 2027: 2026 })[s.key] || Number(s.key);

/** the split an event belongs to: rosters change between them */
const PHASE = (season, key) => {
  if (/^(X|2022|2023)$/.test(season)) return /winter/.test(key) ? 1 : /spring|championship|worlds/.test(key) ? 2 : 0;
  if (/^(2024|2025|2026)$/.test(season)) return /open-[456]|major-2|raleigh|paris|lcq|worlds/.test(key) ? 1 : 0;
  return 0;
};

function assemble(texts, pack, born) {
  const orgs = new Map();
  for (const o of pack.orgs) for (const n of [o.name, ...(o.aliases || [])]) if (!orgs.has(core(n))) orgs.set(core(n), o);
  const known = new Map();
  for (const p of pack.players) known.set(fold(p.handle), known.has(fold(p.handle)) ? null : p);

  // Two people of one name: the wiki tells them apart only once both have a page. Who plays in two parts of the world
  // in the same season under two flags (or does so twice), or was not thirteen yet, is somebody else. (Somebody who
  // moved is in one part of the world after the other.)
  const pageOfName = new Map([...(born || [])].map(([t, p]) => [fold(t), p]));
  const seenIn = new Map(); // id -> area -> { flags, seasons, n }
  for (const s of R.SEASONS)
    for (const plan of PLAN[s.key]()) {
      if (plan.region === "world") continue;
      for (const t of R.lineupsOf(texts.get(pageOf(s, plan)) || ""))
        for (const p of [...t.players, ...t.subs]) {
          const id = fold(p.link || p.name);
          const areas = seenIn.get(id) || seenIn.set(id, new Map()).get(id);
          const x = areas.get(AREA(plan.region)) || areas.set(AREA(plan.region), { flags: new Set(), seasons: new Set(), n: 0, young: false }).get(AREA(plan.region));
          if (p.flag) x.flags.add(L.FLAGS[String(p.flag).toLowerCase()] || String(p.flag).toLowerCase());
          x.seasons.add(s.key);
          x.n++;
          const page = pageOfName.get(id);
          if (page && page.born && yearOf(s) - Number(page.born.slice(0, 4)) < 13) x.young = true;
          if (page && page.nation) x.page = page.nation;
        }
    }
  const others = new Map(); // id -> the areas where the name is somebody else
  for (const [id, areas] of seenIn) {
    if (areas.size < 2 && ![...areas.values()].some((x) => x.young)) continue;
    const list = [...areas].sort((a, b) => Number(a[1].young) - Number(b[1].young) || b[1].n - a[1].n);
    const main = list[0][1];
    const nation = main.page || [...main.flags][0];
    const twice = (x) => [...x.seasons].filter((q) => main.seasons.has(q)).length;
    const no = list.filter(([, x], i) => x.young || (i && twice(x) >= (x.flags.size && nation && !x.flags.has(nation) && ![...main.flags].some((f) => x.flags.has(f)) ? 1 : 2))).map((x) => x[0]);
    if (no.length) others.set(id, new Map(no.map((a) => [a, seenIn.get(id).get(a).seasons])));
  }
  if (process.argv.includes("--report")) console.log(`names of two people: ${others.size}, e.g. ${[...others.keys()].slice(0, 12).join(", ")}`);

  // every event with its record, in the order they were played
  const all = [];
  const people = new Map(); // id -> { name, flags, born }
  const idOf = (p, season, region) => {
    const id = fold(p.link || p.name) || "p-" + encodeURIComponent(String(p.link || p.name)).toLowerCase();
    const no = others.get(id);
    if (!no) return id;
    const a = region !== "world" ? (no.has(AREA(region)) ? AREA(region) : null) : ([...no].find(([, seasons]) => seasons.has(season) && ![...seenIn.get(id)].some(([b, x]) => !no.has(b) && x.seasons.has(season))) || [null])[0];
    return a ? `${id}~${a}` : id;
  };
  for (const s of R.SEASONS)
    for (const plan of PLAN[s.key]()) {
      const title = pageOf(s, plan);
      const rec = R.parseEvent(title, texts.get(title) || "");
      if (!rec) throw new Error(`no event on ${title}`);
      for (const part of PARTS) {
        if (!texts.get(title + part)) continue;
        const x = L.findTemplates(texts.get(title + part));
        if (part === "/Playoffs") rec.winner = R.bracketWinner(x) || rec.winner;
        const said = new Set(rec.series.map((q) => q.a + q.b));
        rec.series.push(...R.seriesOf(x).filter((q) => !said.has(q.a + q.b)));
      }
      for (const t of rec.lineups) {
        const row = (p) => {
          const id = idOf(p, s.key, plan.region);
          const x = people.get(id) || people.set(id, { names: new Map(), links: new Set(), nation: null }).get(id);
          x.names.set(s.key, p.name);
          if (p.link) x.links.add(p.link);
          if (p.flag && !x.nation) x.nation = L.FLAGS[String(p.flag).toLowerCase()] || (String(p.flag).length > 3 ? p.flag : null);
          return id;
        };
        t.ids = [...new Set(t.players.map(row))];
        t.subIds = t.subs.map(row).filter((x) => !t.ids.includes(x));
      }
      rec.lineups = rec.lineups.filter((t) => t.ids.length === 3);
      all.push({ season: s.key, plan, rec, find: finder(rec.lineups) });
    }
  all.sort((a, b) => (a.rec.start < b.rec.start ? -1 : a.rec.start > b.rec.start ? 1 : Number(b.plan.kind === "lcq") - Number(a.plan.kind === "lcq")));

  // where somebody plays: the region of the season's regional events; an international event asks its players first
  // (a club may have changed its name on the way there), then the club's name
  const home = new Map(); // season -> { player or "club:<core>" -> region }
  for (const e of all) {
    if (e.plan.region === "world" || (e.season === "2022" && e.plan.region === "apac")) continue;
    const m = home.get(e.season) || home.set(e.season, new Map()).get(e.season);
    for (const t of e.rec.lineups) for (const k of [...t.ids, "club:" + core(t.team)]) if (!m.has(k) || e.plan.kind !== "lcq") m.set(k, e.plan.region);
  }
  for (const e of all) {
    const m = home.get(e.season) || new Map();
    e.areaOf = (t) => {
      if (e.plan.region !== "world" && !(e.season === "2022" && e.plan.region === "apac")) return e.plan.region;
      const n = {};
      for (const p of t.ids) if (m.has(p)) n[m.get(p)] = (n[m.get(p)] || 0) + 1;
      const [most] = Object.entries(n).sort((x, y) => y[1] - x[1]);
      if (most && (most[1] > 1 || !m.has("club:" + core(t.team)))) return most[0];
      if (m.has("club:" + core(t.team))) return m.get("club:" + core(t.team));
      // a club that was invited and played no regional event: where it (else its players) played the season before
      for (const s of R.SEASONS.slice(0, R.SEASONS.findIndex((x) => x.key === e.season)).reverse()) {
        const was = home.get(s.key);
        if (!was) continue;
        if (was.has("club:" + core(t.team))) return was.get("club:" + core(t.team));
        const [p] = t.ids.filter((x) => was.has(x));
        if (p) return was.get(p);
      }
      return "eu";
    };
  }

  const strong = elo(all);
  const eras = [];
  const seasonsOf = [];
  const said = new Map(); // players that are used at all
  for (const [index, s] of R.SEASONS.entries()) {
    const mine = all.filter((e) => e.season === s.key);
    const rate = ratings(strong.get(s.key));
    // (a club that went to the finals under a new name is the club whose three players it has)
    const renamed = new Map();
    const keyOf = (t, r) => renamed.get(`${AREA(r)}:${core(t.team)}`) || `${AREA(r)}:${core(t.team)}`;
    const regional = new Map();
    for (const e of mine) if (e.plan.region !== "world" && e.plan.kind !== "lcq") for (const t of e.rec.lineups) for (const p of t.ids) regional.set(p, keyOf(t, e.areaOf(t)));
    const names = new Set(regional.values());
    for (const e of mine) {
      if (e.plan.region !== "world") continue;
      for (const t of e.rec.lineups) {
        const own = keyOf(t, e.areaOf(t));
        const was = t.ids.map((p) => regional.get(p)).filter(Boolean);
        const most = was.find((k) => was.filter((x) => x === k).length > 1);
        if (!names.has(own) && most) renamed.set(own, most);
      }
    }
    // the clubs: every line-up of the season under its club, by split
    const clubs = new Map();
    for (const e of mine) {
      for (const t of e.rec.lineups) {
        const region = e.areaOf(t);
        const key = keyOf(t, region);
        const c = clubs.get(key) || clubs.set(key, { key, name: t.team, region, main: 0, lineups: [] }).get(key);
        if (e.plan.kind !== "lcq") (c.main += e.plan.region === "world" || /league|rivals/.test(e.plan.key) ? 5 : 1), (c.name = e.plan.region === "world" && c.lineups.length ? c.name : t.team);
        c.lineups.push({ phase: PHASE(s.key, e.plan.key), world: e.plan.region === "world", main: e.plan.kind !== "lcq", ids: t.ids, subs: t.subIds, coach: t.coach });
      }
    }
    for (const c of clubs.values()) c.strength = c.lineups.reduce((n, l) => n + l.ids.reduce((x, p) => x + rate.get(p), 0) / 3, 0) / c.lineups.length;
    const strengthOf = (c) => c.strength + Math.min(12, c.main * 3);
    const kept = [];
    for (const r of new Set([...clubs.values()].map((c) => c.region))) {
      const list = [...clubs.values()].filter((c) => c.region === r).sort((a, b) => strengthOf(b) - strengthOf(a) || (a.key < b.key ? -1 : 1));
      kept.push(...list.slice(0, KEEP[r] || KEEP_OTHER));
    }
    // line-ups by split: a club plays the split with the last three it had in it, a player is at one club
    const phases = Math.max(...mine.map((e) => PHASE(s.key, e.plan.key))) + 1;
    const taken = Array.from({ length: phases }, () => new Set());
    for (const c of [...kept].sort((a, b) => b.main - a.main || b.strength - a.strength)) {
      c.by = [];
      for (let f = 0; f < phases; f++) {
        const own = c.lineups.filter((l) => l.phase === f);
        const best = (own.some((l) => l.main) ? own.filter((l) => l.main) : own).filter((l) => !(f === 0 && l.world && own.length > 1));
        const free = best.filter((l) => l.ids.every((p) => !taken[f].has(p)));
        const l = free[free.length - 1];
        if (!l) continue;
        l.ids.forEach((p) => taken[f].add(p));
        const subs = l.subs.filter((p) => !taken[f].has(p)).slice(0, 1);
        subs.forEach((p) => taken[f].add(p));
        c.by.push([f, l.ids, ...(subs.length ? [subs] : [])]);
        if (l.coach) c.coach = l.coach;
      }
    }
    const playing = kept.filter((c) => c.by.length);
    seasonsOf.push({ s, index, mine, rate, kept: playing, keyOf, phases });
  }
  // a region whose small events have hardly any line-ups on record (North America in Season 1) borrows clubs of the
  // season after it
  seasonsOf.forEach((x, i) => {
    const next = seasonsOf[i + 1];
    if (!next) return;
    for (const r of new Set(x.kept.map((c) => c.region))) {
      const here = x.kept.filter((c) => c.region === r);
      const busy = new Set(x.kept.flatMap((c) => c.by.flatMap((b) => b.slice(1).flat())));
      const names = new Set(x.kept.map((c) => c.key));
      for (const c of next.kept.filter((n) => n.region === r && !names.has(n.key) && n.by[0][0] === 0 && !n.by[0][1].some((p) => busy.has(p))).slice(-Math.max(0, 28 - here.length))) {
        if (here.length >= 28) break;
        x.kept.push({ ...c, main: 0, by: [[0, c.by[0][1]]] });
        for (const p of c.by[0][1]) x.rate.set(p, Math.max(48, next.rate.get(p) - 4));
      }
    }
  });
  for (const { s, index, mine, rate, kept: playing, keyOf, phases } of seasonsOf) {
    const has = new Set(playing.map((c) => c.key));
    // a substitute who never started that season: a little below the three he stands in for
    for (const c of playing) for (const [, three, subs] of c.by) for (const p of subs || []) if (!rate.has(p)) rate.set(p, Math.max(48, Math.round(three.reduce((n, x) => n + rate.get(x), 0) / 3) - 5));
    const used = new Set(playing.flatMap((c) => c.by.flatMap((b) => b.slice(1).flat())));
    for (const p of used) said.set(p, true);
    // an event starts after the ones its clubs come from (some pages give one date for a whole season)
    const byKey = new Map(mine.map((e) => [e.plan.key, e]));
    for (let pass = 0; pass < 3; pass++)
      for (const e of mine)
        for (const f of e.plan.field || []) {
          const src = f && f.from && byKey.get(f.from);
          if (!src || src.rec.end < e.rec.start) continue;
          const start = new Date(Date.parse(src.rec.end) + 86400000).toISOString().slice(0, 10);
          if (process.argv.includes("--report")) console.log(`  ${s.label} ${e.plan.key}: ${e.rec.start} moved to ${start}, after ${f.from}`);
          e.rec.start = start;
          if (e.rec.end < start) e.rec.end = start;
        }
    // the events
    const events = mine.map((e) => {
      const { plan, rec } = e;
      const slots = plan.slots ? {} : undefined;
      if (slots) {
        const n = {};
        // (two pages also list the guests of a show match: who played one series was not in the event)
        const played = new Map();
        for (const t of rec.series.flatMap((x) => [e.find(x.a), e.find(x.b)])) played.set(t, (played.get(t) || 0) + 1);
        const came = [8, 10, 12, 16, 20, 24].includes(rec.lineups.length) ? rec.lineups : rec.lineups.filter((t) => played.get(t) > 1);
        for (const t of came) n[e.areaOf(t)] = (n[e.areaOf(t)] || 0) + 1;
        if (process.argv.includes("--worlds")) console.log(s.key, plan.key, rec.lineups.map((t) => `${t.team} ${e.areaOf(t)}`).join(", "));
        for (const [r, from] of Object.entries(plan.slots)) {
          const c = r === "apac" ? (n.apac || 0) + (n.apacn || 0) + (n.apacs || 0) : from.take || n[r] || 0;
          if (c) slots[r] = { ...from, take: c };
        }
      }
      const win = rec.winner || (rec.prizes[0] && rec.prizes[0].teams[0]);
      const champ = win && e.find(win);
      if (champ) champ.ids.forEach((p) => said.set(p, true));
      return {
        key: plan.key,
        name: plan.name,
        kind: plan.kind,
        region: plan.region,
        ...(plan.div ? { div: plan.div } : {}),
        start: rec.start,
        end: rec.end,
        ...(rec.lan ? { lan: 1, city: rec.city } : {}),
        phase: PHASE(s.key, plan.key),
        ...(plan.points ? { points: 1 } : {}),
        stages: staged(plan, rec),
        ...(plan.field ? { field: plan.field } : {}),
        ...(slots ? { slots } : {}),
        prizes: plan.kind === "lcq" && !plan.points ? undefined : rec.prizes.filter((p) => p.usd || p.points).map((p) => [p.from, p.to, p.usd, p.points]),
        teams: rec.lineups.map((t) => keyOf(t, e.areaOf(t))).filter((k) => has.has(k)),
        ...(champ && plan.kind !== "lcq" ? { won: [champ.team, ...champ.ids] } : {}),
      };
    });
    eras.push({
      key: s.key,
      label: s.label,
      season: index + 1,
      start: events.map((e) => e.start).sort()[0],
      end: events.map((e) => e.end).sort().pop(),
      phases,
      arenas: arenasOf(texts, s),
      events,
      clubs: playing.map((c) => ({ key: c.key, name: c.name, region: c.region, ...(c.coach ? { coach: c.coach } : {}), level: c.main >= 5 ? 2 : c.main ? 1 : 0, by: c.by })),
      ratings: Object.fromEntries([...used].map((p) => [p, rate.get(p)])),
    });
  }
  // who they are
  const players = {};
  const asks = [];
  const last = (m) => [...m.values()].pop();
  for (const id of said.keys()) {
    const x = people.get(id);
    const k = known.get(id) || known.get(fold(last(x.names)));
    const other = id.includes("~"); // (somebody of the same name: nothing on that page is about him)
    const nation = x.nation || (!other && ((k && k.nation) || (born && born.get([...x.links][0] || last(x.names)) || {}).nation)) || null;
    const page = [...x.links][0] || last(x.names);
    const read = !id.includes("~") && born && born.get(page);
    asks.push(page);
    const same = k && !id.includes("~") && (!x.nation || !k.nation || k.nation === x.nation);
    players[id] = { n: last(x.names), ...(nation ? { c: nation } : {}), ...(read && read.born ? { b: read.born } : same && k.born ? { b: k.born } : {}) };
    const names = Object.fromEntries([...x.names].filter(([, n]) => n !== last(x.names)));
    if (Object.keys(names).length) players[id].was = names;
  }
  // what the clubs look like
  const looks = {};
  for (const e of eras)
    for (const c of e.clubs) {
      const k = c.key.split(":")[1];
      if (!looks[c.key]) looks[c.key] = { tag: TAG[k] || tagOf(c.name), colors: coloursOf(k, orgs.get(k)) };
    }
  return { asks, data: { version: 2, source: "Liquipedia Rocket League wiki, CC-BY-SA 3.0", eras, players, looks } };
}

async function main() {
  const { client, texts } = await readPages();
  const pack = JSON.parse(fs.readFileSync(PACK, "utf8"));
  const people = await readPeople(client, assemble(texts, pack).asks);
  const { data } = assemble(texts, pack, people);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const z = zlib.gzipSync(Buffer.from(JSON.stringify(data)), { level: 9 });
  fs.writeFileSync(OUT, z);
  console.log(`${path.relative(ROOT, OUT)}: ${data.eras.length} seasons, ${data.eras.reduce((n, e) => n + e.events.length, 0)} events, ${Object.keys(data.looks).length} clubs, ${Object.keys(data.players).length} players, ${(z.length / 1024).toFixed(0)} KB (${client.asked} requests)`);
  if (process.argv.includes("--report")) report(data);
}
function report(data) {
  for (const e of data.eras) {
    const by = {};
    for (const c of e.clubs) by[c.region] = (by[c.region] || 0) + 1;
    console.log(`\n${e.label}: ${e.start} to ${e.end}, ${e.events.length} events, clubs ${JSON.stringify(by)}`);
    const mean = (c) => c.by[0][1].reduce((n, p) => n + e.ratings[p], 0) / 3;
    for (const r of Object.keys(by)) console.log(`  ${r}: ` + e.clubs.filter((c) => c.region === r).map((c) => [c.name, Math.round(mean(c)), c.by[0][1].map((p) => data.players[p].n).join("/")]).sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x.join(" ")).join(" | "));
    for (const x of e.events.filter((v) => v.region === "world")) console.log(`  ${x.name}: ${JSON.stringify(Object.fromEntries(Object.entries(x.slots || {}).map(([k, v]) => [k, v.take])))} won by ${x.won ? x.won[0] : "?"}`);
  }
  const p = Object.values(data.players);
  console.log(`\nplayers with a nation: ${p.filter((x) => x.c).length}, with a birthday: ${p.filter((x) => x.b).length} of ${p.length}`);
}
module.exports = { assemble, core, finder, tagOf, coloursOf, ratings, staged, OUT };
if (require.main === module) main().catch((e) => (console.error(e), process.exit(1)));
