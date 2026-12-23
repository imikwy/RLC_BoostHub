"use strict";

/**
 * Ranked season titles in the save, small (pure, no game access). A season end gives titles to every pro from
 * Champion up, a thousand and more of them. Written out, with their source text in two languages and as a template,
 * they took 2 to 5 MB per career. They all follow from three numbers (rewards.js seasonTitles): the season, the
 * reward level and the place per mode. So only those are stored, one short text per player, and the titles are made
 * from it when they are shown:
 *
 *   "1-3:7 4:6 1/2#10 4/1#87"
 *     1-3:7    seasons 1 to 3: reward level 7 (the levels of rewards.js LEVELS; -1: none, only a place)
 *     1/2#10   season 1, mode 2 (2v2): place 10
 *     5:6!     the "!": this season gave its titles but no tracker colours (saves of the first versions)
 *
 * The titles' words and colours come from rewards.js: a change there changes the titles already earned too.
 */
const R = require("./rewards");

const LEVEL = /^(\d+)(?:-(\d+))?:(-?\d+)(!?)$/;
const PLACE = /^(\d+)\/(\d)#(\d+)$/;

/** a stored text as Map(season -> { level, bare, places: { [mode]: place } }) */
function parse(text) {
  const out = new Map();
  const at = (s) => {
    if (!out.has(s)) out.set(s, { level: -1, bare: false, places: {} });
    return out.get(s);
  };
  for (const part of String(text || "").split(" ")) {
    let m = LEVEL.exec(part);
    if (m) {
      const from = Number(m[1]);
      const to = Math.min(Number(m[2] || from), from + 9999); // a broken text never loops for long
      for (let s = from; s <= to; s++) Object.assign(at(s), { level: Number(m[3]), bare: !!m[4] });
      continue;
    }
    m = PLACE.exec(part);
    if (m) at(Number(m[1])).places[m[2]] = Number(m[3]);
  }
  return out;
}

/** the text of such a map; seasons in a row with the same level are one part */
function format(map) {
  const seasons = [...map.keys()].sort((a, b) => a - b);
  const runs = [];
  const places = [];
  for (const s of seasons) {
    const x = map.get(s);
    const tail = `${x.level}${x.bare ? "!" : ""}`;
    const last = runs[runs.length - 1];
    if (tail !== "-1") {
      if (last && last.to === s - 1 && last.tail === tail) last.to = s;
      else runs.push({ from: s, to: s, tail });
    }
    for (const [mode, p] of Object.entries(x.places)) places.push(`${s}/${mode}#${p}`);
  }
  return runs.map((r) => `${r.from}${r.to > r.from ? "-" + r.to : ""}:${r.tail}`).concat(places).join(" ");
}

const titlesOf = (s, x) => R.seasonTitles(s, x.level, x.places).filter((t) => !(x.bare && t.color));

/** the titles and tracker colours of a stored text, oldest season first, one per code (as rewards.js gives them) */
function expand(text) {
  const out = [];
  const seen = new Set();
  for (const [s, x] of [...parse(text)].sort((a, b) => a[0] - b[0])) {
    for (const t of titlesOf(s, x)) {
      if (seen.has(t.code)) continue;
      seen.add(t.code);
      out.push(t);
    }
  }
  return out;
}

const has = (text, season) => parse(text).has(Number(season));

/** a season's result added to a stored text (only what gives a title); the text as it was when it gives nothing */
function add(text, season, level, positions) {
  const s = Number(season);
  const given = R.seasonTitles(s, level, positions);
  if (!given.length) return text || "";
  const places = {};
  // a place that gives nothing (past the top 100) is not kept
  for (const [mode, p] of Object.entries(positions || {})) if (R.seasonTitles(s, -1, { [mode]: p }).length) places[mode] = Number(p);
  const map = parse(text);
  map.set(s, { level: Math.max(-1, ...R.LEVELS.map((r) => r.level).filter((l) => l <= Number(level))), bare: false, places });
  return format(map);
}

/** the same title for the player: its words, its look, its standing and where it comes from */
const same = (a, b) => !!a && !!b && !a.fx && a.text === b.text && a.look === b.look && a.rank === b.rank && !!a.src && a.src.de === b.src.de && a.src.en === b.src.en;

/**
 * Move the ranked season titles of a written-out list into the short text: { list, text }. Lossless: a title is only
 * taken when the short text gives exactly the same one back, everything else stays in the list as it is; and nothing
 * the player does not have is added.
 */
function compact(list, text) {
  const items = (Array.isArray(list) ? list : []).filter(Boolean);
  const byCode = new Map(items.map((t) => [t.code, t]));
  const map = parse(text);
  const colors = new Set(expand(text).concat(items).filter((t) => t.color).map((t) => t.color));
  const bySeason = new Map();
  for (const t of items) {
    const m = /^rs:(\d+):([a-z0-9]+)(?::(\d))?$/.exec(String(t.code || ""));
    if (!m || t.color || map.has(Number(m[1]))) continue;
    if (!bySeason.has(m[1])) bySeason.set(m[1], []);
    bySeason.get(m[1]).push({ t, id: m[2], mode: m[3] || null });
  }
  const gone = new Set();
  const fits = (s, level, places) => {
    const want = R.seasonTitles(s, level, places).filter((t) => !t.color);
    return want.length > 0 && want.every((t) => same(byCode.get(t.code), t));
  };
  for (const [key, rows] of bySeason) {
    const s = Number(key);
    const x = { level: -1, bare: false, places: {} };
    const level = Math.max(-1, ...rows.filter((r) => !r.mode).map((r) => (R.LEVELS.find((l) => l.id === r.id) || { level: -1 }).level));
    if (level >= 0 && fits(s, level, {})) x.level = level;
    for (const r of rows) {
      if (!r.mode) continue;
      const p = Number((r.t.src && r.t.src.vars && r.t.src.vars.p) || (/#(\d+)/.exec(String((r.t.src && r.t.src.en) || "")) || [])[1]);
      if (p >= 1 && fits(s, -1, { [r.mode]: p }) && !x.places[r.mode]) x.places[r.mode] = p;
    }
    const given = titlesOf(s, x);
    if (!given.length) continue;
    x.bare = given.some((t) => t.color && !colors.has(t.color));
    for (const t of given) if (!t.color) gone.add(t.code);
    map.set(s, x);
  }
  const out = format(map);
  for (const t of expand(out)) if (t.color) gone.add(t.code);
  return { list: items.filter((t) => !gone.has(t.code)), text: out };
}

/** the plugin's career data with every player's season titles in the short form (safe to run again) */
function compactAll(data) {
  const old = data && data.earned && typeof data.earned === "object" ? data.earned : {};
  const short = data && data.seasons && typeof data.seasons === "object" ? data.seasons : {};
  const earned = {};
  const seasons = { ...short };
  for (const [pid, list] of Object.entries(old)) {
    const r = compact(list, short[pid]);
    if (r.list.length) earned[pid] = r.list;
    if (r.text) seasons[pid] = r.text;
  }
  return { ...data, earned, seasons };
}

/** the order of two titles that stand equally high: the older ranked season first, as they were earned */
function older(a, b) {
  const n = (t) => /^rs:(\d+):/.exec(String(t.code || ""));
  const x = n(a);
  const y = n(b);
  if (!x || !y) return 0;
  return Number(x[1]) - Number(y[1]) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
}

module.exports = { parse, format, expand, has, add, compact, compactAll, older };
