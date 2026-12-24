"use strict";

/** The crash test's finds in the career setup and in the windows of the core (block 2, 2026-12-24). */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { install } = require("../sdk/testing/fake-dom");

const read = (...p) => fs.readFileSync(path.join(__dirname, "..", "core", ...p), "utf8");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** calls what an element listens to (the stand-in page has no events that travel) */
const fire = (el, type, e) => {
  for (const fn of [...((el._on && el._on[type]) || (el.listeners && (el.listeners.get ? el.listeners.get(type) : el.listeners[type])) || [])]) (fn.fn || fn)(e);
};

function overlays() {
  const { Overlays } = require("../core/renderer/overlay");
  return new Overlays({ theme: "", focus: { unmark() {}, ensure() {} }, shell: { setContextHints() {} }, t: (x) => (x && x.en) || String(x) });
}

test("windows: a click beside a form never throws away what was typed", async () => {
  const dom = install();
  try {
    const o = overlays();
    let closed = 0;
    const open = () => o.show({ title: "Form", render() {}, onClose: () => closed++ });
    const typed = open();
    fire(typed.body, "input", { target: { tagName: "INPUT", type: "text", value: "Crash Test FC" } });
    fire(typed.el, "mousedown", { target: typed.el });
    assert.equal(closed, 0, "typed text stays");
    typed.close(null);
    const slider = open();
    fire(slider.body, "input", { target: { tagName: "INPUT", type: "range", value: "80" } });
    fire(slider.el, "mousedown", { target: slider.el });
    assert.equal(closed, 2, "nothing typed: beside it closes, as before");
    await wait(5);
  } finally {
    dom.restore();
  }
});

test("windows: a button whose answer takes a moment counts once, and a refusal keeps the window", async () => {
  const dom = install();
  try {
    const o = overlays();
    let asked = 0;
    let closed = 0;
    let answer = false;
    const w = o.show({ title: "Team", render() {}, onClose: () => closed++, buttons: [{ label: "Create", onClick: async () => (asked++, await wait(20), answer) }] });
    const press = () => fire(w.foot.children[0], "click", {});
    press();
    press();
    await wait(40);
    assert.equal(asked, 1, "a double click asks once");
    assert.equal(closed, 0, "refused: the window and its fields stay");
    answer = true;
    press();
    await wait(40);
    assert.deepEqual([asked, closed], [2, 1]);
  } finally {
    dom.restore();
  }
});

test("your own team: a taken name keeps the form, two players of one name are caught", () => {
  const src = read("plugins", "career-setup", "ui.js");
  assert.match(src, /return saveTeam\(\{/, "the button waits for the answer");
  assert.match(src, /ctx\.ui\.toast\(m, "error"\);\s+return false;/);
  assert.match(src, /is there twice/);
});

test("a new career: no welcome back, no new titles for effects won long ago, missing fields are shown", () => {
  assert.match(read("plugins", "ingame", "ui", "home.js"), /ig\.firstDay\(\) \? L\("Willkommen,", "Welcome,"\)/);
  assert.match(read("plugins", "titles", "main.js"), /award\(state, state\.userPlayerId, t, true\)\) n\+\+/);
  assert.match(read("plugins", "ingame", "ui", "start.js"), /if \(step\(\) !== "start"\) loading\(save\);\s+else flip\("base"\);/);
});
