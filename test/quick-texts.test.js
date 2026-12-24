"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { quickTexts, indexOf } = require("../core/boot/quick-texts.js");

/** the game's way in small: a private list, built at the first text, the one with the least in its gaps wins */
function game() {
  let pats = null;
  const looked = { n: 0 };
  const texts = ["{a} beat {b} in {c}", "{a} beat {b}", "Welcome to {club}", "{a} hat {b} geschlagen", "{x}!", "ab {q}", "Season {n} is over"];
  const list = () => {
    if (pats) return pats;
    pats = [];
    for (const key of texts) {
      const parts = key.split(/(\{\w+\})/);
      const probe = parts.filter((_, i) => i % 2 === 0).reduce((x, y) => (y.length > x.length ? y : x), "");
      pats.push({ re: new RegExp("^" + parts.map((p, i) => (i % 2 ? `(?<${p.slice(1, -1)}>[\\s\\S]+?)` : p)).join("") + "$", "u"), key, probe, lit: probe.length });
    }
    pats.sort((x, y) => y.lit - x.lit);
    return pats;
  };
  const localize = (s) => {
    let best = null;
    let least = Infinity;
    for (const p of list()) {
      looked.n++;
      if (p.probe && s.indexOf(p.probe) === -1) continue;
      const m = p.re.exec(s);
      if (!m) continue;
      const gaps = Object.values(m.groups).join("").length;
      if (gaps < least) (best = p.key), (least = gaps);
    }
    return best ? `[${best}]` : s;
  };
  return { I18N: { localize }, looked };
}
const TEXTS = ["Vitality beat Falcons in Paris", "Vitality beat Falcons", "Welcome to Karmine", "nothing of it", "NRG hat G2 geschlagen", "wow!", "ab c", "Season 3 is over", "a", ""];

test("stored texts: the same results with far fewer patterns looked at", () => {
  const plain = game();
  const fast = game();
  const said = [];
  assert.equal(quickTexts(fast.I18N, { info: (x) => said.push(x), warn: (x) => assert.fail(x) }), true);
  assert.equal(quickTexts(fast.I18N, { info() {}, warn() {} }), false, "not twice");
  const push = Array.prototype.push;
  const want = TEXTS.map(plain.I18N.localize);
  assert.deepEqual(TEXTS.map((s) => fast.I18N.localize(s)), want);
  assert.equal(Array.prototype.push, push, "nothing of the language itself stays changed");
  assert.ok(fast.looked.n < plain.looked.n / 2, `${fast.looked.n} of ${plain.looked.n}`);
  assert.match(said[0], /7 patterns/);
});

test("stored texts: another version of the game keeps its own way", () => {
  let warned = 0;
  const I18N = { localize: (s) => String(s).toUpperCase() };
  quickTexts(I18N, { info() {}, warn: () => warned++ });
  assert.deepEqual(["a", "b"].map(I18N.localize), ["A", "B"]);
  assert.equal(warned, 1);
  assert.equal(quickTexts(null, { info() {}, warn() {} }), false);
  assert.equal(quickTexts({}, { info() {}, warn() {} }), false);
});

test("stored texts: every pattern whose fixed piece is in the text, in order", () => {
  const pats = ["is over", "", "ab", "is over", "over", "zz"].map((probe, i) => ({ probe, i }));
  assert.deepEqual(indexOf(pats)("Season is over").map((p) => p.i), [0, 1, 3, 4]);
  assert.deepEqual(indexOf(pats)("ab").map((p) => p.i), [1, 2]);
});
