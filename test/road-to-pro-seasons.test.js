"use strict";
// Road to Pro over two seasons with the real Ranked plugin (stand-ins: the game's engine and Rocket League): the save is
// closed and opened again every week, and in the middle of cups. Own file: it takes the longest, so it runs beside the others.

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const World = require("../core/plugins/road-to-pro/world");
const { team } = Lab;

test("Road 4 • two seasons, closed and opened every week: nothing paid twice, nobody in two clubs, nothing stuck", async () => {
  let lab = await Lab.start();
  team(lab);
  lab.advance(2);
  lab.scene().officialTeam = true;
  const seen = new Map();
  let days = 0, played = 0, worst = 0, cups = 0;
  const all = { G: 0, D: 0, C: 0, B: 0, A: 0, S: 0 };
  while (days < 728) {
    const t = process.hrtime.bigint();
    lab.advance();
    worst = Math.max(worst, Number(process.hrtime.bigint() - t) / 1e6);
    days++;
    const s = lab.state(), r = lab.scene();
    if (days % 3 === 0) {
      const open = World.generateCalendar(r, s.currentDate).find((e) => e.mode === 3 && e.start > s.currentDate && World.entryState(r, e).code === "open");
      if (open) await lab.act("cup", { type: "register", eventId: open.id });
    }
    for (const en of Object.values(r.entries)) {
      assert.ok(en.event.end >= s.currentDate, "a finished cup left the list: " + en.event.title);
      if (en.event.start > s.currentDate) continue;
      let g = 0;
      all[en.event.tier]++;
      while (r.entries[en.event.id] && g++ < 15) {
        const x = r.entries[en.event.id];
        const res = await lab.act("cup", { type: "play", eventId: en.event.id, how: "sim", round: x.rounds.length, stageIdx: x.stageIdx });
        if (!res.ok) break;
        played++;
        if (g === 2 && ++cups % 4 === 0) lab = Lab.reload(lab); // in the middle of a cup
        if (lab.scene() !== r) break;
      }
      if (lab.scene() !== r) break;
    }
    if (days % 7 === 0) lab = Lab.reload(lab);
  }
  const s = lab.state(), r = lab.scene();
  for (const x of r.life.ledger) { assert.equal(seen.has(x.id), false, "paid twice: " + x.id); seen.set(x.id, 1); }
  const clubs = new Map();
  for (const t of s.teams) for (const id of t.playerIds) { assert.equal(clubs.has(id), false, "in two clubs: " + id); clubs.set(id, t.id); }
  assert.ok(played > 60, "cup series: " + played);
  const majors = Object.values(r.circuit).filter((x) => x.kind === "major");
  assert.ok(majors.length >= 2);
  // the world around you went on by itself: teams were signed under new names, nobody plays in two of them
  const signed = r.world.extendedTeams.filter((t) => t.signedOrg);
  assert.ok(signed.length >= 5, "teams found an organisation: " + signed.length);
  assert.equal(new Set(signed.map((t) => t.signedOrg)).size, signed.length);
  for (const reg of World.REGIONS) assert.equal(r.world[reg].slots.length, 600);
  const people = r.world.extendedTeams.flatMap((t) => t.players.map((p) => p.name.toLowerCase()));
  assert.equal(new Set(people).size, people.length, "no player in two imported teams");
  assert.ok(Object.values(r.circuit).filter((x) => x.kind === "open").every((x) => x.points.length >= 7 * 16), "every Open was played in all seven regions");
  const size = JSON.stringify(r).length / 1e6;
  assert.ok(size < 2.5, "the save stays small: " + size.toFixed(2) + " MB");
  console.log(`# 728 days, ${played} cup series ${JSON.stringify(all)}, slowest day ${worst.toFixed(0)} ms, scene ${size.toFixed(2)} MB`);
  lab.stop();
});
