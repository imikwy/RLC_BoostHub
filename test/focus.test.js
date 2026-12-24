"use strict";

/**
 * Controller and arrow keys (core/renderer/focus.js): where a press goes, on the home screen as it is drawn at
 * 1920×1080 (the positions read from the hub). Only what really lies in the pressed direction counts.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const { distance } = require("../core/renderer/focus");

const R = (left, top, w, h) => ({ left, top, width: w, height: h, right: left + w, bottom: top + h });
const HOME = {
  advance: R(56, 353, 206, 54),
  "next-event": R(276, 353, 242, 54),
  "q/wellbeing": R(1556, 449, 52, 52),
  "q/ranked": R(1812, 449, 52, 52),
  "today-card": R(56, 519, 588, 294),
  "today-next": R(292, 722, 273, 37),
  season: R(666, 519, 588, 294),
  table: R(1276, 519, 588, 294),
  training: R(56, 839, 588, 156),
  inbox: R(666, 839, 588, 156),
  news: R(1276, 839, 588, 156),
};
/** where a press from `from` goes (the nearest that lies that way), or null */
function go(from, dir, layout = HOME) {
  let best = null;
  let score = Infinity;
  for (const [k, r] of Object.entries(layout)) {
    if (k === from) continue;
    const s = distance(layout[from], r, dir);
    if (s < score) {
      score = s;
      best = k;
    }
  }
  return best;
}

test("focus: left and right stay in the row, nothing beside or behind counts", () => {
  assert.equal(go("today-card", "right"), "season");
  assert.equal(go("season", "right"), "table");
  assert.equal(go("table", "right"), null, "the last card: no jump up to the small icons");
  assert.equal(go("news", "right"), null, "the last tile: no jump up to the small icons");
  assert.equal(go("training", "right"), "inbox");
  assert.equal(go("inbox", "left"), "training");
  assert.equal(go("q/wellbeing", "right"), "q/ranked");
  assert.equal(go("next-event", "right"), null, "the hero's last button: no jump down to a card");
  assert.equal(go("q/wellbeing", "left"), null, "the small icons: no jump down to a card");
  assert.equal(go("today-next", "left"), null, "the button in the Today card: no jump up to the hero");
});

test("focus: up and down go to what lies above and below", () => {
  assert.equal(go("today-card", "up"), "next-event", "from the Today card up to the hero's buttons");
  assert.equal(go("today-card", "down"), "training");
  assert.equal(go("season", "down"), "inbox");
  assert.equal(go("season", "up"), "next-event", "the hero, not the header (the header only when nothing is above)");
  assert.equal(go("table", "up"), "q/wellbeing");
  assert.equal(go("news", "up"), "table");
  assert.equal(go("training", "down"), null);
});

test("focus: a few pixels of overlap still count (cards that touch)", () => {
  const L = { a: R(0, 0, 100, 50), b: R(97, 0, 100, 50) };
  assert.equal(go("a", "right", L), "b");
  const M = { a: R(0, 0, 100, 50), b: R(90, 0, 100, 50) };
  assert.equal(go("a", "right", M), null, "10 px under it is beside it, not to the right");
});

test("focus: a page does not start in its search field (the keys for the next section would be typed into it)", () => {
  const { FocusNav } = require("../core/renderer/focus");
  const el = (tagName, top, type) => ({ tagName, type, classList: { contains: () => false }, matches: () => false, closest: () => null, getBoundingClientRect: () => ({ top, left: 0 }) });
  const search = el("INPUT", 10, "search");
  const button = el("BUTTON", 90);
  const self = { shell: { chromeEl: { contains: () => false } }, starts: [] };
  assert.equal(FocusNav.prototype.firstIn.call(self, [search, button]), button);
  assert.equal(FocusNav.prototype.firstIn.call(self, [search]), search, "unless there is nothing else");
});
