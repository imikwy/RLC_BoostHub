// @ts-check
"use strict";

/**
 * The world's own pictures (a crest from the editor, a player's photo) are files on the PC they were made on: the save
 * only names them ("custom:<key>"). A member asks for the ones they do not have, the host sends those its world uses.
 */

const fs = require("fs");
const path = require("path");

const KEY = /^[a-f0-9]{20}$/;
const URL_RE = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;
const MAX_ONE = 3 * 1024 * 1024;
const MAX_ALL = 8 * 1024 * 1024;
/** asked for at once */
const MANY = 20;

/** the pictures a world names @param {any} state @returns {string[]} */
function used(state) {
  const out = new Set();
  const add = (/** @type {any} */ v) => {
    const k = /^custom:([a-f0-9]{20})$/.exec(String(v || ""));
    if (k) out.add(k[1]);
  };
  for (const t of (state && state.teams) || []) if (t) add(t.logo);
  for (const p of (state && state.players) || []) if (p && p.customPhoto) KEY.test(String(p.customPhoto)) ? out.add(String(p.customPhoto)) : add(p.customPhoto);
  return [...out];
}

const file = (/** @type {string} */ dir, /** @type {string} */ key) => path.join(dir, key + ".png");

/** the ones that are not here yet */
const missing = (/** @type {any} */ state, /** @type {string} */ dir) => used(state).filter((k) => !fs.existsSync(file(dir, k))).slice(0, MANY);

/** the pictures somebody asked for, as data URLs: only what this world uses @returns {Record<string, string>} */
function read(/** @type {any} */ state, /** @type {string} */ dir, /** @type {any} */ need) {
  const mine = new Set(used(state));
  /** @type {Record<string, string>} */ const out = {};
  let all = 0;
  for (const k of (Array.isArray(need) ? need : []).slice(0, MANY)) {
    if (!KEY.test(String(k)) || !mine.has(k)) continue;
    let b;
    try {
      b = fs.readFileSync(file(dir, k));
    } catch (e) {
      continue; // gone on this PC too
    }
    if (b.length > MAX_ONE || (all += b.length) > MAX_ALL) continue;
    out[k] = "data:image/png;base64," + b.toString("base64");
  }
  return out;
}

/** what came, checked: only pictures, only ones this world names @returns {Record<string, string>} */
function clean(/** @type {any} */ state, /** @type {any} */ art) {
  const mine = new Set(used(state));
  /** @type {Record<string, string>} */ const out = {};
  for (const [k, v] of Object.entries(art && typeof art === "object" ? art : {}).slice(0, MANY)) if (KEY.test(k) && mine.has(k) && typeof v === "string" && v.length < MAX_ONE * 1.4 && URL_RE.test(v)) out[k] = v;
  return out;
}

module.exports = { used, missing, read, clean };
