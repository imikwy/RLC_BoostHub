// @ts-check
"use strict";
// "To next event" (career-ui): the calendar stops at the user's next match or training, on anything the game stops on,
// and at the latest after MAX_DAYS days. The button sits next to Advance on the home and on the Today card.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const NE = require("../core/plugins/career-ui/next-event");
const DIR = path.join(__dirname, "..", "core", "plugins", "career-ui");

const player = (date, key, done) => ({ career: { currentDate: date, mode: "player" }, player: { week: { key, done, daysLeft: 0 } } });
const manager = (date, ready) => ({ career: { currentDate: date, mode: "manager" }, training: { ready, daysLeft: ready ? 0 : 3 } });

test("next event: marks read the game's drill week (player) and training (manager)", () => {
  assert.deepStrictEqual(NE.marks(player("2026-02-25", "2026-02-23", true)), { date: "2026-02-25", due: false, week: "2026-02-23" });
  assert.deepStrictEqual(NE.marks(player("2026-03-02", "2026-03-02", false)), { date: "2026-03-02", due: true, week: "2026-03-02" });
  assert.deepStrictEqual(NE.marks(manager("2026-02-25", true)), { date: "2026-02-25", due: true, week: null });
  assert.deepStrictEqual(NE.marks({}), { date: null, due: false, week: null });
  assert.deepStrictEqual(NE.marks(null), { date: null, due: false, week: null });
});

test("next event: a training stops the run when it becomes due, not one left at the start", () => {
  const done = NE.marks(player("2026-02-25", "2026-02-23", true));
  const open = NE.marks(player("2026-02-25", "2026-02-23", false));
  const nextWeek = NE.marks(player("2026-03-02", "2026-03-02", false));
  const sameWeek = NE.marks(player("2026-02-26", "2026-02-23", false));
  assert.strictEqual(NE.trainingBecameDue(done, nextWeek), true, "the new week's drill");
  assert.strictEqual(NE.trainingBecameDue(open, sameWeek), false, "this week's drill, skipped on purpose");
  assert.strictEqual(NE.trainingBecameDue(open, nextWeek), true, "the next week's drill after a skipped one");
  assert.strictEqual(NE.trainingBecameDue(done, NE.marks(player("2026-02-26", "2026-02-23", true))), false);
  assert.strictEqual(NE.trainingBecameDue(NE.marks(manager("d1", false)), NE.marks(manager("d2", true))), true, "manager: ready again");
  assert.strictEqual(NE.trainingBecameDue(NE.marks(manager("d1", true)), NE.marks(manager("d2", true))), false, "manager: was ready already");
});

test("next event: stop reasons", () => {
  const start = NE.marks(player("2026-02-25", "2026-02-23", true));
  const day = (date, key, done) => NE.marks(player(date, key, done));
  const r = (o) => NE.stopReason({ start, now: day("2026-02-26", "2026-02-23", true), prevDate: "2026-02-25", days: 1, ...o });
  assert.strictEqual(r({}), null, "an ordinary day goes on");
  assert.strictEqual(r({ stopped: "day" }), null);
  assert.strictEqual(r({ stopped: "matchday" }), "match", "the user's match");
  assert.strictEqual(r({ stopped: "season-end" }), "season-end", "the game's own stops keep their name");
  assert.strictEqual(r({ stopped: "drill" }), "drill");
  assert.strictEqual(r({ decision: true }), "decision", "a new message that needs an answer");
  assert.strictEqual(r({ now: day("2026-03-02", "2026-03-02", false), prevDate: "2026-03-01" }), "training");
  assert.strictEqual(r({ prevDate: "2026-02-26" }), "stuck", "the date did not move");
  assert.strictEqual(r({ days: NE.MAX_DAYS }), "limit");
  assert.strictEqual(r({ days: NE.MAX_DAYS - 1 }), null);
  assert.strictEqual(NE.MAX_DAYS, 60);
  // a match goes before a training due the same day
  assert.strictEqual(r({ stopped: "matchday", now: day("2026-03-02", "2026-03-02", false) }), "match");
});

test("next event: a full run over a calendar stops on the first match or training", () => {
  // Wed 25 Feb, drill done; Thu-Sun nothing; Mon 2 Mar a new week's drill
  const dates = ["2026-02-26", "2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"];
  const start = NE.marks(player("2026-02-25", "2026-02-23", true));
  let prev = start.date;
  let reason = null;
  let days = 0;
  for (const d of dates) {
    days++;
    const key = d >= "2026-03-02" ? "2026-03-02" : "2026-02-23";
    const now = NE.marks(player(d, key, key === "2026-02-23"));
    reason = NE.stopReason({ start, now, prevDate: prev, stopped: "day", days });
    prev = d;
    if (reason) break;
  }
  assert.strictEqual(reason, "training");
  assert.strictEqual(days, 5);
});

test("next event: the buttons are wired in ui.js, the module loads before it", () => {
  const ui = fs.readFileSync(path.join(DIR, "ui.js"), "utf8");
  const manifest = JSON.parse(fs.readFileSync(path.join(DIR, "plugin.json"), "utf8"));
  const r = manifest.renderer;
  assert.ok(r.indexOf("next-event.js") >= 0 && r.indexOf("next-event.js") < r.indexOf("ui.js"), "next-event.js before ui.js");
  assert.match(ui, /"data-focus-key": "home\/next-event", onclick: pressNext/, "hero button next to Advance");
  // nothing twice: Advance and To next event are in the hero only, the Today card shows the day and the week
  assert.doesNotMatch(ui, /home\/next-event-card|home\/advance-card/, "no second pair of buttons on the Today card");
  assert.match(ui, /ctx\.game\.get\("advanceStep"\)/, "the game's own day step");
  assert.match(ui, /Bis zum nächsten Termin", "To next event"/);
  // pressNext stops the click from reaching the card (and the game's window listener)
  const fn = ui.slice(ui.indexOf("async function pressNext"), ui.indexOf("function nextLabel"));
  assert.match(fn, /stopPropagation/);
});

test("next event: German texts write ss, never the sharp s", () => {
  const files = ["ui.js", "next-event.js"].map((f) => fs.readFileSync(path.join(DIR, f), "utf8"));
  const ui = files[0];
  const part = ui.slice(ui.indexOf('// "To next event"'), ui.indexOf("function nextLabel"));
  assert.ok(part.length > 0);
  assert.doesNotMatch(part + files[1], /ß/);
});

test("next event: the setting decides what stops it", () => {
  const start = { date: "2026-03-01", due: false, week: "2026-02-23" };
  const due = { date: "2026-03-02", due: true, week: "2026-03-02" };
  const o = (mode, extra) => NE.stopReason({ start, now: due, prevDate: "2026-03-01", days: 1, mode, ...extra });
  assert.equal(o("both"), "training");
  assert.equal(o(undefined), "training", "default: both");
  assert.equal(o("training"), "training");
  assert.equal(o("match"), null, "match only: training passed");
  assert.equal(o("sim"), null, "simulate everything: training passed");
  assert.equal(o("sim", { stopped: "matchday" }), "match", "the caller simulates it");
  assert.equal(NE.simsMatches("sim"), true);
  assert.equal(NE.simsMatches("training"), true);
  assert.equal(NE.simsMatches("both"), false);
  assert.equal(NE.simsMatches("match"), false);
  const ui = fs.readFileSync(path.join(DIR, "ui.js"), "utf8");
  for (const a of ["sim-my", "ss-sim", "ss-fulltime", "ft-close"]) assert.ok(ui.includes(a), "the game's own sim button " + a);
  const m = JSON.parse(fs.readFileSync(path.join(DIR, "plugin.json"), "utf8")).settings.find((s) => s.key === "nextStop");
  assert.deepEqual(m.options.map((x) => x.value), ["both", "match", "training", "sim"]);
});

test("advance: the season end is named, never a training that does not run", () => {
  const over = { seasonComplete: true, advance: { stopped: "season-end" }, career: { mode: "player" } };
  assert.strictEqual(NE.seasonOver(over), true);
  assert.strictEqual(NE.seasonOver({ seasonComplete: true }), true, "the game's flag alone");
  assert.strictEqual(NE.seasonOver({ advance: { stopped: "season-end" } }), true, "the engine's answer alone");
  assert.strictEqual(NE.seasonOver({ seasonComplete: false }), false);
  assert.strictEqual(NE.seasonOver(null), false);
  assert.strictEqual(NE.stuckReason({ S: over, popup: false }), "season-end");
  assert.strictEqual(NE.stuckReason({ S: over, popup: true }), "season-end", "the season end comes first");
  assert.strictEqual(NE.stuckReason({ S: { advance: { stopped: "drill" } } }), "drill");
  assert.strictEqual(NE.stuckReason({ S: { career: { mode: "player" } } }), "none", "a player career alone is no running training");
  assert.strictEqual(NE.stuckReason({ S: {}, popup: true }), "decision");
  assert.strictEqual(NE.stuckReason({}), "none");
});

test("advance: the home offers the game's Start next season at the season end", () => {
  const ui = fs.readFileSync(path.join(DIR, "ui.js"), "utf8");
  assert.match(ui, /hub\.startNextSeason\(\)/, "the game's own call");
  assert.match(ui, /ctx\.game\.set\("S", s\)/, "the new state goes back into the game window");
  assert.match(ui, /Neue Saison starten/);
  assert.match(ui, /Start next season/);
  // the training note only for a drill the game reported
  const i = ui.indexOf("Your training is still running: close Rocket League, then the hub advances.");
  assert.ok(i > 0);
  assert.match(ui.slice(i - 200, i), /why === "drill"/);
});

test("a Road to Pro cup match stops the game's own Advance once, and pressing it again goes on", () => {
  const { roadKey, roadStops } = require("../core/plugins/career-ui/next-event");
  assert.equal(roadKey(null), null);
  const cup = roadKey({ eventId: "EU:0:2:Solo Fastcup 1v1:1", stage: "Round of 16" });
  assert.equal(roadStops(true, null, cup), true, "the day of the cup has come");
  assert.equal(roadStops(true, cup, cup), false, "pressed again: the player lets it go");
  assert.equal(roadStops(true, cup, roadKey({ eventId: "EU:0:2:Solo Fastcup 1v1:1", stage: "Quarterfinals" })), true);
  assert.equal(roadStops(false, null, cup), false);
  assert.equal(roadStops(true, null, null), false);
});
