// @ts-check
"use strict";

/**
 * Opening a career took up to ten seconds, nearly all of it in one function of the game: I18N.localize puts every
 * stored text (mails, news, chats) into the player's language. For that it holds each piece of a text against the
 * patterns of all languages, about 20,000 of them, up to fifty times per text.
 *
 * A pattern can only fit a text that contains its longest fixed piece (the game calls it "probe" and skips the others
 * itself, one by one). So which patterns are possible is looked up once per text, and the game's own function then
 * walks only those. It still does all of the work and the result is the same; it just gets there sooner.
 *
 * The list is private to the game's module: it is recognised while the game builds it (each entry has "re" and
 * "probe"). Is it not found (another version of the game), everything stays as it was.
 */

const N = 3;

/** the patterns by the first letters of their probe @param {any[]} pats */
function indexOf(pats) {
  /** @type {Map<string, Map<string, number[]>>} */ const by = new Map();
  /** @type {[string, number[]][]} */ const short = [];
  /** @type {number[]} */ const always = [];
  /** @type {Map<string, number[]>} */ const groups = new Map();
  pats.forEach((p, i) => {
    if (!p.probe) return void always.push(i);
    const same = groups.get(p.probe);
    if (same) return void same.push(i);
    const list = [i];
    groups.set(p.probe, list);
    if (p.probe.length < N) return void short.push([p.probe, list]);
    const k = p.probe.slice(0, N);
    const m = by.get(k) || new Map();
    m.set(p.probe, list);
    by.set(k, m);
  });
  /** the patterns whose probe is in the text, in the game's order @param {string} s */
  return (s) => {
    const hit = always.slice();
    for (const [probe, list] of short) if (s.includes(probe)) hit.push(...list);
    const seen = new Set();
    for (let i = 0; i + N <= s.length; i++) {
      const k = s.slice(i, i + N);
      if (seen.has(k)) continue;
      seen.add(k);
      const m = by.get(k);
      if (m) for (const [probe, list] of m) if (s.includes(probe)) hit.push(...list);
    }
    return hit.sort((a, b) => a - b).map((i) => pats[i]);
  };
}

/** @param {any} I18N the game's texts (renderer/i18n.js in the main process) @param {{ info: Function, warn: Function }} log */
function quickTexts(I18N, log) {
  if (!I18N || typeof I18N.localize !== "function" || I18N.localize.__rlcQuick) return false;
  const original = I18N.localize;
  /** @type {null | false | ((s: string) => any[])} */ let possible = null; // false: the list was not found
  /** @type {any[] | null} */ let now = null;

  /** the first text: the game builds its list during this call */
  function first(/** @type {any} */ s) {
    /** @type {any} */ let list = null;
    const push = Array.prototype.push;
    // eslint-disable-next-line no-extend-native
    Array.prototype.push = function (/** @type {any[]} */ ...x) {
      const p = x.length === 1 ? x[0] : null;
      if (p && typeof p === "object" && p.re instanceof RegExp && typeof p.probe === "string") list = this;
      return push.apply(this, x);
    };
    /** @type {any} */ let out;
    try {
      out = original(s);
    } finally {
      // eslint-disable-next-line no-extend-native
      Array.prototype.push = push;
    }
    if (!list) {
      possible = false;
      log.warn("the game's text patterns were not found: opening a career takes as long as in the plain hub");
      return out;
    }
    const all = list;
    const walk = Array.prototype[Symbol.iterator];
    Object.defineProperty(all, Symbol.iterator, { configurable: true, value: () => walk.call(now || all) });
    possible = indexOf(Array.from({ length: all.length }, (_, i) => all[i]));
    log.info(`stored texts: ${all.length} patterns sorted, a text only meets the ones that can fit`);
    return out;
  }

  const quick = (/** @type {any} */ s) => {
    if (typeof s !== "string" || !s || possible === false) return original(s);
    if (!possible) return first(s);
    now = possible(s);
    try {
      return original(s);
    } finally {
      now = null;
    }
  };
  quick.__rlcQuick = true;
  I18N.localize = quick;
  return true;
}

module.exports = { quickTexts, indexOf };
