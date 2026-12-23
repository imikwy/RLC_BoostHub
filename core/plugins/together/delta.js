// @ts-check
"use strict";

/**
 * What changed in a world, small enough to travel after every day. Lists of things with an id (players, matches,
 * clubs, events) are compared thing by thing, everything else field by field.
 *
 *   index(world)              a short sign for every thing of a world (kept by the host for its last state)
 *   diff(before, world)       { delta, index }: what is new since that index, null when nothing changed
 *   apply(world, delta)       the newer world, in place
 *   pack / unpack             a Buffer (gzip) and back; unpack never throws, a broken one is null
 *   sign(index)               one sign for a whole world: both sides have the same one, or the member asks for all of it
 */

const zlib = require("zlib");
const crypto = require("crypto");

/** lists whose entries have an id of their own */
const LISTS = ["players", "fixtures", "teams", "events"];
/** no world is bigger than this unpacked (a broken or hostile packet never fills the memory) */
const MAX = 64 * 1024 * 1024;

const sha = (/** @type {string} */ s) => crypto.createHash("sha1").update(s).digest("base64").slice(0, 12);
const str = (/** @type {any} */ v) => JSON.stringify(v) || "null";

/** @param {any} world */
function index(world) {
  /** @type {any} */ const ix = { keys: {}, lists: {} };
  for (const [k, v] of Object.entries(world)) {
    if (v === undefined) continue; // it does not travel either: both sides must come to the same sign
    if (LISTS.includes(k) && Array.isArray(v)) {
      const m = new Map();
      for (const x of v) if (x && x.id != null) m.set(x.id, sha(str(x)));
      ix.lists[k] = m;
    } else ix.keys[k] = sha(str(v));
  }
  return ix;
}

/** @param {any} ix */
function sign(ix) {
  const h = crypto.createHash("sha1");
  for (const k of Object.keys(ix.keys).sort()) h.update(k + ix.keys[k]);
  for (const k of Object.keys(ix.lists).sort()) {
    h.update(k);
    for (const [id, s] of [...ix.lists[k]].sort((a, b) => (a[0] > b[0] ? 1 : -1))) h.update(id + s);
  }
  return h.digest("base64").slice(0, 16);
}

/** @param {any} before an index() @param {any} world */
function diff(before, world) {
  const now = index(world);
  /** @type {any} */ const d = { set: {}, gone: [], up: {}, del: {} };
  let any = false;
  for (const k of Object.keys(now.keys)) if (now.keys[k] !== before.keys[k]) (d.set[k] = world[k]), (any = true);
  for (const k of [...Object.keys(before.keys), ...Object.keys(before.lists)]) if (!(k in now.keys) && !(k in now.lists)) d.gone.push(k), (any = true);
  for (const k of Object.keys(now.lists)) {
    const old = before.lists[k] || new Map();
    const up = world[k].filter((/** @type {any} */ x) => x && old.get(x.id) !== now.lists[k].get(x.id));
    const del = [...old.keys()].filter((id) => !now.lists[k].has(id));
    if (up.length) (d.up[k] = up), (any = true);
    if (del.length) (d.del[k] = del), (any = true);
  }
  return { delta: any ? d : null, index: now };
}

/** @param {any} world @param {any} d */
function apply(world, d) {
  if (!d || typeof d !== "object") return world;
  for (const k of d.gone || []) delete world[k];
  Object.assign(world, d.set || {});
  for (const k of LISTS) {
    const up = (d.up || {})[k];
    const del = (d.del || {})[k];
    if (!up && !del) continue;
    const at = new Map((world[k] || []).map((/** @type {any} */ x, /** @type {number} */ i) => [x && x.id, i]));
    const list = (world[k] || []).slice();
    for (const x of up || []) {
      if (at.has(x.id)) list[at.get(x.id)] = x;
      else list.push(x);
    }
    const out = new Set(del || []);
    world[k] = out.size ? list.filter((/** @type {any} */ x) => !x || !out.has(x.id)) : list;
  }
  return world;
}

const pack = (/** @type {any} */ v) => zlib.gzipSync(Buffer.from(str(v), "utf8"), { level: 6 });
/** @param {Buffer} b */
function unpack(b) {
  try {
    return JSON.parse(zlib.gunzipSync(b, { maxOutputLength: MAX }).toString("utf8"));
  } catch (e) {
    return null;
  }
}

module.exports = { LISTS, index, sign, diff, apply, pack, unpack };
