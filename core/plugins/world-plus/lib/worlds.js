// @ts-check
"use strict";

/**
 * The game's World editor, with every club of World plus. The editor and the worlds made with it knew the game's own 16
 * clubs per region only; the packs came in afterwards, when a career was made. Here the merged world is the base: of the
 * editor's lists, of the check of a world, and of what a world is applied to. Pure functions, main.js hooks them in.
 */
const { fold } = require("./util");

const nameKey = (/** @type {any} */ s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const pictureOf = (/** @type {any} */ photo) => (typeof photo === "string" && photo.startsWith("custom:") ? `rlcart://art/${photo.slice(7)}.png` : null);

/** the game's free agents, and the packs' ones (they carry their own entry in `plus`) @param {any} market @param {any} real */
function marketOf(market, real) {
  const own = (market && market.players) || [];
  const there = new Set(own.map((/** @type {any} */ p) => nameKey(p.handle)));
  const more = (real.customFreeAgents || []).filter((/** @type {any} */ p) => p && p.name && !there.has(nameKey(p.name)));
  return { ...market, players: own.concat(more.map((/** @type {any} */ p) => ({ handle: p.name, age: p.age, nation: p.nation || null, rating: p.rating, plus: p }))) };
}

/** what the editor lists: tags, faces, ages and ratings of what the packs brought @param {any[]} list the game's list, made from the merged world @param {any} real */
function dress(list, real) {
  const teams = new Map((real.regions || []).flatMap((/** @type {any} */ r) => (r.teams || []).map((/** @type {any} */ t) => [t.name, t])));
  for (const r of list || []) {
    for (const t of r.teams || []) {
      const src = teams.get(t.name);
      if (!src) continue;
      if (!t.abbrev && src.abbrev) t.abbrev = src.abbrev;
      (t.players || []).forEach((/** @type {any} */ p) => {
        const raw = (src.players || []).find((/** @type {any} */ x) => x && x.name === p.name);
        if (!raw) return;
        const face = pictureOf(raw.photo);
        if (face) Object.assign(p, { face, x: 50, y: 34 });
        if (!raw.custom) return;
        if (Number.isFinite(Number(raw.rating))) p.rating = Math.round(Number(raw.rating));
        p.age = raw.age || p.age;
        p.nation = raw.nation || p.nation;
      });
    }
  }
  return list;
}

/** the same for the free agents @param {any[]} list @param {any} real */
function dressFree(list, real) {
  const own = new Map((real.customFreeAgents || []).map((/** @type {any} */ p) => [p.name, p]));
  for (const f of list || []) {
    const raw = own.get(f.name);
    const face = raw && pictureOf(raw.photo);
    if (face) Object.assign(f, { face, x: 50, y: 34 });
  }
  return list;
}

/**
 * A world made before the packs were in the editor (or with other packs): a club the packs replaced and a player they
 * moved are still meant, under their name of now. Nothing is changed in the world that is handed in.
 * @param {any} world @param {any} real @param {any} market @param {{ from: string, to: string }[]} [replaced]
 */
function follow(world, real, market, replaced = []) {
  if (!world || typeof world !== "object") return world;
  const teams = new Map((real.regions || []).flatMap((/** @type {any} */ r) => (r.teams || []).map((/** @type {any} */ t) => [t.name, t])));
  const byFold = new Map([...teams.keys()].map((n) => [fold(n), n]));
  const now = new Map(replaced.map((x) => [x.from, x.to]));
  const teamOf = (/** @type {string} */ n) => (teams.has(n) ? n : teams.has(now.get(n)) ? /** @type {string} */ (now.get(n)) : byFold.get(fold(n)) || n);
  /** @type {Map<string, string>} */ const refs = new Map();
  /** @type {Set<string>} */ const good = new Set();
  for (const p of market.players || []) refs.set(nameKey(p.handle), "f:" + p.handle);
  for (const t of teams.values()) for (const p of t.players || []) if (p && p.name) (good.add(`r:${t.name}|${p.name}`), refs.set(nameKey(p.name), `r:${t.name}|${p.name}`));
  const refOf = (/** @type {any} */ x) => {
    const ref = String(x);
    if (ref.startsWith("c:") || good.has(ref)) return ref;
    return refs.get(nameKey(ref.startsWith("f:") ? ref.slice(2) : ref.slice(ref.indexOf("|") + 1))) || ref;
  };
  /** @param {any} o @param {(v: any) => any} f */
  const keys = (o, f) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [teamOf(k), f(v)]));
  return { ...world, teams: keys(world.teams, (v) => v), rosters: keys(world.rosters, (v) => (Array.isArray(v) ? [...new Set(v.map(refOf))] : v)) };
}

/**
 * After the game applied a world: a free agent of the packs in a squad is his own entry again (the game made him one of
 * its market), and the ones in no squad are free agents still (the game leaves only the world's own players there).
 * @param {any} out @param {any} real the merged world it was made from
 */
function finish(out, real) {
  const used = new Set();
  for (const r of out.regions || []) {
    for (const t of r.teams || []) {
      t.players = (t.players || []).map((/** @type {any} */ p) => (p && p.marketSource && p.marketSource.plus ? p.marketSource.plus : p));
      for (const p of t.players) if (p && p.name) used.add(nameKey(p.name));
    }
  }
  const mine = out.customFreeAgents || [];
  for (const p of mine) if (p && p.name) used.add(nameKey(p.name));
  out.customFreeAgents = mine.concat((real.customFreeAgents || []).filter((/** @type {any} */ p) => p && p.name && !used.has(nameKey(p.name))).map((/** @type {any} */ p) => JSON.parse(JSON.stringify(p))));
  return out;
}

module.exports = { marketOf, dress, dressFree, follow, finish, nameKey };
