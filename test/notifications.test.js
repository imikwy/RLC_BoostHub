"use strict";

/**
 * Notification cards (core/renderer/overlay.js): at most three are up, and the button bar shows one action, the
 * newest card's. Before, a card pushed out by the fourth left its hint behind: an old career opened after an update
 * filled the whole bar with "Pick title".
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { install, text } = require("../sdk/testing/fake-dom");
const { loadWindow } = require("../sdk/testing");

test("notifications: three cards, one hint, and the button runs the newest", () => {
  const dom = install();
  try {
    const { Overlays } = require("../core/renderer/overlay");
    const hints = new Map();
    const shell = { setContextHints: (id, list) => (list.length ? hints.set(id, list) : hints.delete(id)) };
    const o = new Overlays({ theme: "", focus: {}, shell, t: (x) => (x && x.en) || String(x) });
    const ran = [];
    const cards = [1, 2, 3, 4, 5].map((n) => o.notify({ title: `Card ${n}`, action: { label: `Do ${n}`, run: () => ran.push(n) } }));
    assert.equal(o.notes.children.length, 3);
    assert.match(text(o.notes), /Card 5.*Card 4.*Card 3/s);
    assert.deepEqual([...hints.values()].flat().map((x) => x.label), ["Do 5"]);
    [...hints.values()][0][0].run();
    assert.deepEqual(ran, [5]);
    assert.deepEqual([...hints.values()].flat().map((x) => x.label), ["Do 4"], "the next one takes over");
    const plain = o.notify({ title: "No action" });
    assert.deepEqual([...hints.values()].flat().map((x) => x.label), ["Do 4"], "a card without an action keeps the hint of the one below");
    plain.close();
    cards.forEach((c) => c.close());
    assert.equal(hints.size, 0);
    assert.equal(o.notes.children.length, 0);
  } finally {
    dom.restore();
  }
});

test("titles: many earned at once are one notice, a few come one by one", async () => {
  const win = loadWindow(path.join(__dirname, "..", "core", "plugins", "titles"), { language: "en" });
  try {
    const wait = () => new Promise((r) => setTimeout(r, 350));
    for (const n of [1, 2]) win.push("earned", { text: `T${n}` });
    await wait();
    assert.deepEqual(win.notes.map((n) => n.title), ["T1", "T2"]);
    for (let n = 1; n <= 14; n++) win.push("earned", n === 14 ? { color: "#fff" } : { text: `T${n}` });
    await wait();
    assert.equal(win.notes.length, 3);
    assert.equal(win.notes[2].title, "14 new titles and colours");
    assert.equal(win.notes[2].text, "T1 · T2 · T3 · T4 · T5 · …");
  } finally {
    win.restore();
  }
});
