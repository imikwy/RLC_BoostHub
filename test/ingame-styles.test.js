"use strict";

/**
 * The style sheets of the menu inside Rocket League and the hub's own window. The menu's result screen was called just
 * "r", and its rules reached the whole page: the game has an "r" of its own (away teams, right arrows, the finances),
 * so a dark layer lay over those pages, took the mouse, and the away teams left their rows (Gash, 2026-12-26).
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const CORE = path.join(__dirname, "..", "core");
const read = (f) => fs.readFileSync(path.join(CORE, f), "utf8");

/** the selectors of a style sheet, one by one (what is inside of @media too, the steps of @keyframes not) */
function selectors(css) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@keyframes [\w-]+ *\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  const out = [];
  for (const m of plain.matchAll(/([^{};]+)\{/g)) {
    if (m[1].trim().startsWith("@")) continue;
    let depth = 0;
    let one = "";
    for (const c of m[1] + ",") {
      if (c === "(") depth++;
      if (c === ")") depth--;
      if (c === "," && !depth) {
        out.push(one.trim());
        one = "";
      } else one += c;
    }
  }
  return out;
}

test("in the game: no rule of the menu is only about a name the game uses itself", () => {
  // the short names of the game's pages: left, right (.pick-arrow.r, .wc-mside.r, .fin-ends .r, .fx-mini-team.r)
  const bare = /^\.(r|l)(?![\w-])(?:::?[\w-]+)?(?=$|[ >+~])/;
  assert.ok(bare.test(".r > *") && bare.test(".r::before") && !bare.test(".r-top h1") && !bare.test(":where(.ig-lay).r > *"));
  const dir = path.join(CORE, "plugins/ingame/css");
  for (const f of fs.readdirSync(dir)) {
    const list = selectors(fs.readFileSync(path.join(dir, f), "utf8"));
    assert.ok(list.length, f);
    assert.deepEqual(list.filter((s) => bare.test(s)), [], f);
  }
});

test("in the game: every screen drawn as a result still gets the result's look", () => {
  const css = read("plugins/ingame/css/result.css");
  assert.match(css, /:where\(\.ig-lay, \.ig-screen\)\.r::before \{[^}]*position: absolute/);
  assert.match(css, /:where\(\.ig-lay, \.ig-screen\)\.r > \* \{ position: absolute; \}/);
  // who draws one: the ranked result, a scrim or showmatch, and the full time screen (frame.js makes that an .ig-screen)
  assert.match(read("plugins/ingame/ui/result.js"), /class: \["ig-lay r"/);
  assert.match(read("plugins/ingame/ui/after.js"), /class: \["ig-lay ig-screen", o\.cls\]/);
  assert.match(read("plugins/ingame/ui/frame.js"), /class: \["ig-screen", [^\]]*s\.cls\]/);
});

test("the hub's own window: the menu's style sheets stay out of it", () => {
  const src = read("renderer/main.js");
  const at = src.indexOf('const styles = p.id === "ingame" && !skin.active() ? [] : p.styles || [];');
  assert.ok(at > 0, "only the page drawn inside Rocket League gets them");
  assert.match(src.slice(at, at + 120), /for \(const css of styles\)/);
  assert.doesNotMatch(src, /of p\.styles/);
});

test("World Cup and season calendar: a date in any language keeps to its column", () => {
  const skin = read("plugins/career-ui/skin.css");
  const cols = /#office-root \.wc-m \{ grid-template-columns: (\d+)px /.exec(skin);
  // measured in the hub: the longest is "MAR 16 MARS" / "NIEDZ 14 MAR", 77px
  assert.ok(cols && Number(cols[1]) >= 80, "room for the longest date");
  assert.match(skin, /#office-root \.wc-mdate \{ white-space: nowrap; \}/);
  const cal = read("plugins/tournaments/season-ui.js");
  assert.match(cal, /\.ts-list \{ display: grid; grid-template-columns: 10px minmax\(50px, max-content\) minmax\(0, 1fr\) auto;/);
  assert.match(cal, /\.ts-row \{ display: grid; grid-template-columns: subgrid;/);
});

test("the hub's own window: scroll bars in our look, not the white ones of Windows", () => {
  // Chromium drops ::-webkit-scrollbar (renderer/theme.js) wherever scrollbar-width is set to something else
  for (const f of ["plugins/tournaments/season-ui.js", "plugins/road-to-pro/styles.js", "plugins/coop/road-ui.js"]) assert.doesNotMatch(read(f), /scrollbar-width: *thin/, f);
});
