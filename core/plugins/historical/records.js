"use strict";

/**
 * The recorded RLCS (data/rlcs.json.gz, built by scripts/rlcs-history.js), read when a historical career needs it and
 * kept until the hub closes. Nothing in it may be changed.
 *
 *   eras     [{ key, label, start, end, phases, events, clubs, ratings }], a season each
 *   players  id -> { n: name, c: country, b: birthday, was: { <season>: name } }
 *   looks    club -> { tag, colors }
 */

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const FILE = path.join(__dirname, "data", "rlcs.json.gz");
let data = null;
let first = null;

const read = () => (data = data || JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE)).toString("utf8")));

/**
 * A country as the game writes it. About 600 players of the records only have the code or the small letters of the
 * wiki's flag ("uken", "chile"), and some the flag of a region, which is no country.
 */
const CODES = { uken: "England", uksc: "Scotland", ukwa: "Wales", ukni: "Northern Ireland", usca: null, mena: null, world: null, europe: null, "north america": null, "south america": null, "finland <!--": "Finland", "réunion": "Réunion" };
function nationOf(raw) {
  if (!raw) return null;
  const k = String(raw).trim().toLowerCase();
  if (Object.hasOwn(CODES, k)) return CODES[k];
  return raw === k ? k.replace(/(^|[ -])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : raw;
}
const eraOf = (state, more = 0) => read().eras[(state.season || 1) - 1 + more] || null;

/** a small number that is always the same for a text */
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const years = (a, b) => (Date.parse(b) - Date.parse(a)) / 31557600000;

/** how old somebody was: from the birthday, else 16 to 18 in the first season on record */
function ageOn(id, iso) {
  const p = read().players[id];
  if (!p) return 18;
  if (p.b) return Math.max(14, Math.floor(years(p.b, iso)));
  if (!first) {
    first = new Map();
    for (const e of data.eras) for (const k of Object.keys(e.ratings)) if (!first.has(k)) first.set(k, e.start);
  }
  return 16 + (hash(id) % 3) + Math.max(0, Math.floor(years(first.get(id) || iso, iso)));
}

/** a player in a season: { key, name, nation, rating, age, potential } */
function person(id, season) {
  const eras = read().eras;
  const era = eras[season - 1];
  const p = data.players[id] || { n: id };
  // (somebody asked for outside his seasons: as he was in the nearest one, a little weaker)
  let rating = era.ratings[id];
  for (let d = 1; rating == null && d < eras.length; d++) {
    const near = (eras[season - 1 + d] || { ratings: {} }).ratings[id] ?? (eras[season - 1 - d] || { ratings: {} }).ratings[id];
    if (near != null) rating = Math.max(48, near - 3);
  }
  rating = rating == null ? 55 : rating;
  const best = Math.max(rating, ...eras.slice(season - 1).map((e) => e.ratings[id] || 0));
  return { key: id, name: (p.was && p.was[era.key]) || p.n, nation: nationOf(p.c), rating, age: ageOn(id, era.start), potential: Math.min(97, best + 2) };
}

/** the line-up a club has in a part of a season: [phase, [ids], [substitutes]], null before it exists */
const lineupOf = (club, phase) => club.by.filter((b) => b[0] <= phase).pop() || null;

module.exports = { nationOf, read, eraOf, person, ageOn, lineupOf, hash };
