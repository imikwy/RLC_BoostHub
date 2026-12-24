"use strict";

/**
 * Fill {name} in a text from vars. A plural written in brackets follows its number: "Again in {n} day(s)" becomes
 * "Again in 1 day" and "Again in 3 days", in every language that writes it that way ("Tag(en)", "partida(s)").
 * A placeholder without a value stays as it is.
 * @param {any} text @param {Record<string, any>} [vars]
 * @returns {string}
 */
function fill(text, vars) {
  const s = String(text ?? "");
  if (!vars) return s;
  const has = (/** @type {string} */ k) => k in vars && vars[k] != null;
  return s
    .replace(/\{(\w+)\}([^{]*)/g, (all, k, rest) => {
      if (!rest.includes("(") || !has(k) || !/^\d/.test(String(vars[k]))) return all;
      const one = Number(vars[k]) === 1;
      return `{${k}}` + rest.replace(/(\p{L})\((\p{Ll}{1,3})\)/gu, (/** @type {string} */ _m, /** @type {string} */ last, /** @type {string} */ end) => (one ? last : last + end));
    })
    .replace(/\{(\w+)\}/g, (m, k) => (has(k) ? String(vars[k]) : m));
}

module.exports = { fill };
