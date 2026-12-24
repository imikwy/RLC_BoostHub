"use strict";

/**
 * Sentences with values already in them ("Sell Zed?", "Rank 5, best of 5"). A plugin that writes L(`…${x}`, `…${x}`)
 * asks for a text no language pack can have. A pack holds the sentence with numbered places instead
 * ("Sell {1}?": "Vender {1}?"); this finds it and puts the values in. Only for texts nothing else translates.
 *
 * A sentence that is hardly more than its values ("{1} of {2}", "Rank {1}") only takes numbers, a date or one capital
 * letter: it would tear names apart. A question or a full stop makes it a sentence ("Sell {1}?").
 */
const { fill } = require("./fill");

const SHORT = 6; // fewer letters of its own than this (a sign at its end counts for two)
const NUMBER = "([+\\-−#$€≈~±]?\\d[\\d.,:%KMk]*(?: \\p{L}{3,9}\\.?)?|\\p{Lu})";
const esc = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {Record<string, string>} texts English -> translation; the ones with {1} are the patterns */
function createPatterns(texts) {
  /** @type {{ re: RegExp, places: string[], out: string, own: number }[]} */
  const list = [];
  for (const [en, out] of Object.entries(texts || {})) {
    if (typeof out !== "string" || !/\{\d\}/.test(en)) continue;
    const parts = en.split(/\{(\d)\}/);
    const words = parts.filter((_, i) => i % 2 === 0).join("");
    const letters = words.replace(/[^\p{L}]/gu, "").length;
    if (!letters) continue;
    const own = letters + (/[?!.:“”"@]/.test(words) ? 2 : 0);
    const re = parts.map((p, i) => (i % 2 ? (own < SHORT ? NUMBER : "(.+?)") : esc(p))).join("");
    list.push({ re: new RegExp(`^${re}$`, "su"), places: parts.filter((_, i) => i % 2 === 1), out, own });
  }
  // the sentence with the most words of its own is the right one
  list.sort((a, b) => b.own - a.own);
  /** @type {Map<string, string|null>} */
  const known = new Map();
  return (/** @type {string} */ text) => {
    if (!list.length || typeof text !== "string" || !text) return null;
    const had = known.get(text);
    if (had !== undefined) return had;
    let hit = null;
    for (const p of list) {
      const m = p.re.exec(text);
      if (!m) continue;
      /** @type {Record<string, string>} */
      const vars = {};
      p.places.forEach((n, i) => (vars[n] = m[i + 1]));
      hit = fill(p.out, vars);
      break;
    }
    if (known.size > 3000) known.clear();
    known.set(text, hit);
    return hit;
  };
}

module.exports = { createPatterns };
