"use strict";
// The Road to Pro window code on a small stand-in for the page (sdk/testing/fake-dom): every page, view and dialog
// is drawn in German and English for three points of a career, and the main buttons do what they say. Layout, colours
// and Rocket League are not in here; scripts/road-preview.js shows the pages in a browser.

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const { byKey, text } = require("../sdk/testing/fake-dom");
const { open } = require("./fixtures/road-window");


const VIEWS = { home: [null], discord: [null], sixmans: ["play", "table", "series"], team: ["team", "market", "former"], cups: ["cups", "rlcs", "archive"], career: ["standing", "offers", "money", "story"] };
const BROKEN = /undefined|\bnull\b|NaN|\[object|Infinity|\$\{|\b\d{4}-\d{2}-\d{2}\b/;
const say = (where, s) => assert.ok(!BROKEN.test(s), `${where}: …${(BROKEN.exec(s) && s.slice(Math.max(0, BROKEN.exec(s).index - 60), BROKEN.exec(s).index + 60)) || ""}`);

async function look(lab, where) {
  for (const lang of ["de", "en"]) {
    const w = await open(lab, lang);
    try {
      for (const [tab, views] of Object.entries(VIEWS)) for (const v of views) say(`${where} ${lang} ${tab}/${v}`, w.show(tab, v));
      for (const e of w.road.scene().events) {
        w.road.showCup(e.id, "cups");
        say(`${where} ${lang} cup ${e.title}`, w.show("cups"));
      }
      const b = w.road.board();
      const open1 = (name, fn) => {
        fn();
        for (const d of w.dialogs.splice(0)) say(`${where} ${lang} ${name}`, text(d.body));
      };
      for (const m of [...b.team.mates.map((x) => x.name), w.road.scene().name, w.road.scene().members[0].name]) open1("player " + m, () => w.road.player(m));
      for (const x of b.runs) open1("run " + x.title, () => w.road.run(x.id));
      for (const x of b.rivals) open1("rival " + x.name, () => w.road.rival(x.name));
      for (const x of (w.road.scene().six.history || []).slice(0, 5)) open1("series", () => w.road.series(x));
      open1("rules", () => w.road.rules());
      assert.equal(typeof w.tabs.get("card").hint(), "string");
    } finally {
      w.close();
    }
  }
}

/** some weeks with cups and 6Mans */
async function play(lab, days) {
  const r = lab.scene();
  for (let i = 0; i < days; i++) {
    const v = await lab.view();
    for (const e of v.scene.events) if (e.mode === 3 && e.state.code === "open" && !e.eligibility && e.start > v.date) await lab.act("cup", { type: "register", eventId: e.id });
    for (const en of Object.values(r.entries))
      for (let n = 0; en.event.start <= v.date && r.entries[en.event.id] && n < 12; n++) if (!(await lab.act("cup", { type: "play", eventId: en.event.id, how: "sim", round: en.rounds.length, stageIdx: en.stageIdx })).ok) break;
    if (i % 3 === 0 && !r.six.lobby) {
      await lab.act("sixmans", { type: "queue" });
      await lab.act("sixmans", { type: "play", how: "sim" });
    }
    lab.advance();
  }
}

test("Road UI • every page, view and dialog draws on the first day", async () => {
  const lab = await Lab.start();
  await look(lab, "day 1");
  lab.stop();
});

test("Road UI • every page, view and dialog draws weeks into a career", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance();
  await play(lab, 24);
  assert.ok((await lab.view()).scene.board.runs.length, "there are played cups to look at");
  await look(lab, "season");
  lab.stop();
});

test("Road UI • the Overview's button does the thing it names, and a cup ends with its report", async () => {
  const lab = await Lab.start();
  const w = await open(lab, "en");
  try {
    const first = w.road.board().next[0];
    assert.equal(first.act.payload.type, "register");
    w.show("home");
    await w.press("rp/next/0");
    const id = first.act.payload.eventId;
    assert.ok(w.road.board().mine.some((x) => x.id === id), "entered");
    lab.advance(w.road.daysTo(w.road.board().mine.find((x) => x.id === id).start));
    await w.road.loadView();
    w.road.showCup(id, "cups");
    w.show("cups");
    for (let i = 0; i < 12 && w.road.board().mine.some((x) => x.id === id); i++) await w.press("rp/cup/sim");
    assert.ok(w.road.board().runs.some((x) => x.id === id), "in the archive");
    assert.equal(w.dialogs.length, 1, "the report is open");
    assert.equal(w.dialogs[0].def.title, first.title.en.replace(/: entries are open$/, ""));
  } finally {
    w.close();
    lab.stop();
  }
});

test("Road UI • 6Mans on the page changes 6Mans points and no Ranked rating; the profile knows the series", async () => {
  const lab = await Lab.start();
  const w = await open(lab, "en");
  try {
    const sc = () => w.road.scene();
    const before = [sc().mmr1, sc().mmr2, sc().mmr3];
    w.show("sixmans", "play");
    await w.press("rp/six/queue");
    assert.ok(sc().six.lobby, "a lobby");
    await w.road.act("sixmans", { type: "play", how: "sim" });
    const g = sc().six.history[0];
    assert.equal(sc().six.points, 1000 + g.delta);
    assert.deepEqual([sc().mmr1, sc().mmr2, sc().mmr3], before);
    const mate = g.players.find((p) => !p.isUser);
    w.road.player(mate.name);
    assert.match(text(w.dialogs.at(-1).body), /Your 6Mans series/);
  } finally {
    w.close();
    lab.stop();
  }
});

test("Road UI • a refusal is said in the reader's language and changes nothing", async () => {
  const lab = await Lab.start();
  const w = await open(lab, "de");
  try {
    const [a, b] = w.road.scene().events.filter((e) => e.state.code === "open" && !e.eligibility && !e.kind);
    // the rule itself, past the page: another cup on the same day
    const r = lab.scene();
    r.entries[a.id] = { event: { ...a, start: b.start }, roster: [], rounds: [], stageIdx: 0 };
    const res = await w.road.act("cup", { type: "register", eventId: b.id });
    assert.equal(res.ok, false);
    assert.deepEqual(w.toasts.at(-1), [`Beginnt am selben Tag wie ${a.title}. Melde dich dort zuerst ab.`, "error"]);
    assert.equal(r.entries[b.id], undefined);
  } finally {
    w.close();
    lab.stop();
  }
});

test("Road UI • when a contract is up, the game's screen offers to carry on without a club", async () => {
  const lab = await Lab.start();
  Lab.team(lab);
  lab.advance(3);
  const s = lab.state(), kestrel = s.teams.find((t) => t.name === "Kestrel");
  lab.data().offer = { id: 900, clubId: kestrel.id, club: "Kestrel", role: "squad", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr: 72 };
  assert.ok((await lab.act("sign")).ok);
  lab.advance(2);
  await look(lab, "club");
  const w = await open(lab, "de");
  try {
    const press = { target: { closest: (q) => (q.includes("road-go-free") ? {} : null) }, preventDefault() {}, stopPropagation() {} };
    for (const fn of w.clicks) await fn(press);
    assert.deepEqual(w.toasts.at(-1), ["Dein Vertrag läuft noch.", "error"], "not out of a running contract");
    s.freeAgency = { from: kestrel.id, on: s.currentDate, listed: false, offers: [] };
    const html = w.hooks["hub:freeAgentHtml"]('<div class="fa"><h1>Contract up</h1></div>');
    assert.match(html, /^<div class="fa"><h1>Contract up<\/h1>.*data-action="road-go-free".*<\/div>$/s);
    for (const fn of w.clicks) await fn(press);
    assert.equal(s.freeAgency, null);
    assert.equal(w.road.board().club, null);
    assert.equal(w.shown.id, w.road.TAB.home, "and lands on the Overview");
  } finally {
    w.close();
    lab.stop();
  }
});
