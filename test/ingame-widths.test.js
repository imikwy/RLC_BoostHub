"use strict";

/**
 * The menu inside Rocket League is drawn for 16:9 and scaled by the height: on 16:10, 4:3 or 5:4 the page is narrower.
 * A left and a right side with a fixed width then lay on top of each other (squad table, settings, changelog).
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "..", "core", "plugins", "ingame", "css");
/** the width a rule gives at this page width */
const width = (value, W) => {
  const m = /^min\((\d+)px, calc\(\(100vw - 170px\) (?:\* (\.\d+)|\/ (\d))\)\)$/.exec(value);
  if (!m) return Number((/^(\d+)px$/.exec(value) || [])[1]);
  return Math.min(Number(m[1]), (W - 170) * (m[2] ? Number(m[2]) : 1 / Number(m[3])));
};
const rule = (file, start) => {
  const css = fs.readFileSync(path.join(DIR, file), "utf8");
  const at = css.indexOf(start);
  assert.ok(at >= 0, `${file}: ${start}`);
  return /width: ([^;}]+?);? *\}/.exec(css.slice(at + start.length, at + start.length + 200))[1].trim();
};

test("in the game: the two sides of a page never lie on each other, and 16:9 stays as drawn", () => {
  const pages = {
    plain: [rule("look.css", ".g-left, .g-right {"), rule("own.css", ".g-right:not(.g-w) {"), 672, 600],
    wide: [rule("own.css", ".g-w.g-left {"), rule("own.css", ".g-w.g-right {"), 1100, 600],
    ranked: [rule("look.css", ".g-left, .g-right {"), rule("own.css", '[data-screen="tab/ranked.play"] .g-right {'), 672, 672],
    settings: [rule("p-settings.css", '[data-screen="tab/core.settings"] .g-left {'), rule("p-settings.css", '[data-screen="tab/core.settings"] .g-right {'), 860, 620],
    log: [rule("p-log.css", '[data-screen="tab/over.log"] .g-w.g-left {'), rule("p-log.css", '[data-screen="tab/over.log"] .g-w.g-right {'), 620, 1110],
  };
  for (const [name, [left, right, l, r]] of Object.entries(pages)) {
    assert.deepEqual([width(left, 1920), width(right, 1920)], [l, r], `${name}: 16:9`);
    for (const [ratio, W] of [["16:10", 1728], ["4:3", 1440], ["5:4", 1350]]) assert.ok(73 + width(left, W) + width(right, W) + 73 < W, `${name}: ${ratio}`);
  }
});

test("in the game: the match report gets smaller where its three columns have no room", () => {
  const css = fs.readFileSync(path.join(DIR, "after.css"), "utf8");
  const steps = [...css.matchAll(/@media \(max-width: (\d+)px\) \{ \.a-rep \{ zoom: (\.\d+); \} \}/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(steps.length, 4);
  for (const W of [1900, 1728, 1620, 1600, 1440, 1350]) {
    const zoom = steps.filter(([max]) => W <= max).reduce((z, [, x]) => x, 1);
    assert.ok(1920 * zoom <= W + 1, `${W}: ${zoom}`);
  }
});
