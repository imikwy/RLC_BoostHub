// @ts-check
"use strict";
// Kick Off's mode (1v1 / 2v2 / 3v3): the game plays all three by itself (its "Team size" setting, key teamSize).
// career-ui brings the switch forward with ◀ ▶ onto the club screen and the match preview, as it does for the
// difficulty and the bots, and presses the game's own "ko-set" buttons. These check the text handling and the wiring.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "..", "core", "plugins", "career-ui");
const ui = require(path.join(dir, "ui.js"));
const src = fs.readFileSync(path.join(dir, "ui.js"), "utf8");
const skin = fs.readFileSync(path.join(dir, "skin.css"), "utf8");

test("kick off mode: the mode comes out of the line under the clubs, the series stays", () => {
  assert.deepStrictEqual(ui.koModeLine("3v3 · Best of 5", 3), { mode: "3v3", rest: "Best of 5" });
  assert.deepStrictEqual(ui.koModeLine("1v1 · Best of 7", null), { mode: "1v1", rest: "Best of 7" });
  assert.deepStrictEqual(ui.koModeLine("  2v2  ·  Best of 3 ", 2), { mode: "2v2", rest: "Best of 3" });
  assert.deepStrictEqual(ui.koModeLine("2v2", 2), { mode: "2v2", rest: "" });
});

test("kick off mode: a line without a mode keeps its text, the game's team size names the mode", () => {
  assert.deepStrictEqual(ui.koModeLine("Best of 5", 2), { mode: "2v2", rest: null });
  assert.deepStrictEqual(ui.koModeLine("", 1), { mode: "1v1", rest: null });
  // no mode the game plays: nothing to switch
  assert.deepStrictEqual(ui.koModeLine("4v4 · Best of 5", null), { mode: null, rest: null });
  assert.deepStrictEqual(ui.koModeLine("", 5), { mode: null, rest: null });
  assert.deepStrictEqual(ui.koModeLine(/** @type {any} */ (undefined), null), { mode: null, rest: null });
});

test("kick off mode: the game's own note only below 3v3", () => {
  assert.match(String(ui.koSizeNote(1)), /community bots/);
  assert.match(String(ui.koSizeNote(2)), /community bots/);
  assert.strictEqual(ui.koSizeNote(3), null);
  assert.strictEqual(ui.koSizeNote(null), null);
});

test("kick off mode: both screens press the game's own teamSize setting", () => {
  // the club screen: a "Mode" pick above the difficulty
  assert.match(src, /koPick\("teamSize", m\.mode, modes\)/);
  assert.match(src, /L\("Modus", "Mode"\)/);
  // the match preview: the game's "Team size" row (the first of its eight) gets the arrows
  assert.match(src, /make\(rowOf\("Team size", 0\), "teamSize", modes\)/);
  // the arrows are the game's own buttons: same action, key and step
  assert.match(src, /"data-action": "ko-set", "data-key": key, "data-step": String\(step\)/);
  // bilingual labels for the arrows, no ß
  assert.match(src, /L\("Vorheriger Modus", "Previous mode"\)/);
  assert.match(src, /L\("Nächster Modus", "Next mode"\)/);
  assert.doesNotMatch(src, /ß/);
});

test("kick off series: single game, Bo3, Bo5, Bo7 on both screens, the game's own bestOf setting", () => {
  // the club screen: the series out of "3v3 · Best of 5" (or the game's own text for its setting) gets arrows
  assert.match(src, /const bo = m\.rest \|\| seriesText\(\);/);
  assert.match(src, /koPick\("bestOf", bo, series\)/);
  assert.match(src, /L\("Serie", "Series"\)/);
  // the game's text for the series it keeps (ko.settings.bestOf), only for the lengths it plays
  assert.match(src, /\[1, 3, 5, 7\]\.includes\(n\)/);
  assert.match(src, /ctx\.game\.get\("koBestOfText"\)/);
  // the match preview: the game's "Series length" row (the second of its eight)
  assert.match(src, /make\(rowOf\("Series length", 1\), "bestOf", series\)/);
  assert.match(src, /L\("Kürzere Serie", "Shorter series"\)/);
  assert.match(src, /L\("Längere Serie", "Longer series"\)/);
});

test("kick off series: the series comes out of the line for every mode", () => {
  for (const mode of ["1v1", "2v2", "3v3"]) {
    for (const bo of ["Single game", "Best of 3", "Best of 5", "Best of 7", "Einzelspiel"]) {
      assert.deepStrictEqual(ui.koModeLine(`${mode} · ${bo}`, null), { mode, rest: bo });
    }
  }
});

test("kick off mode and series: they sit with the difficulty under the clubs, the game's line goes", () => {
  assert.match(skin, /#app \.pm\.ko \.cu-ko-diff \+ \.cu-ko-diff \{/);
  assert.match(skin, /#app \.pm\.ko \.ko-mid-v\.cu-ko-hidden \{\s*display: none !important;/);
  assert.match(src, /if \(line && m\.mode && bo\) line\.classList\.add\("cu-ko-hidden"\)/);
});

test("match preview: a match's size comes from the match, its event's name only when nothing else says it", () => {
  // mafe's "Duo Masters 2028": a 2v2 without "2v2" in its name said 3v3
  assert.strictEqual(ui.matchSize({ rlcEvent: { owner: "tournaments", name: "Duo Masters 2028", teamSize: 2 } }, "Duo Masters 2028"), 2);
  assert.strictEqual(ui.matchSize({ rlcEvent: { owner: "tournaments", teamSize: 1 } }, ""), 1);
  assert.strictEqual(ui.matchSize({ rlcEvent: { owner: "tournaments", teamSize: 3 } }, "The 2v2 friends' cup"), 3);
  assert.strictEqual(ui.matchSize({ rlcEvent: { owner: "ewc" } }, "Esports World Cup"), 3);
  assert.strictEqual(ui.matchSize({ duelId: 4, mode: 1 }, "RLCS"), 1);
  assert.strictEqual(ui.matchSize({ kickoff: true, teamSize: 2 }, ""), 2);
  assert.strictEqual(ui.matchSize({ eventId: 3 }, "RLCS 2v2 Open"), 2);
  assert.strictEqual(ui.matchSize({ eventId: 3 }, "RLCS Open 1"), 3);
  assert.strictEqual(ui.matchSize(null, ""), 3);
  // the pitch gets its size before the cards are drawn (squad-cards draws its own pitch in the same hook)
  assert.match(src, /hub:previewPitchHtml[^]*?matchSize\(previewed\)[^]*?priority: 1000/);
});
