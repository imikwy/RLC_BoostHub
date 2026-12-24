"use strict";
// Road to Pro together in both windows, on the stand-in for the page (sdk/testing/fake-dom): the host's pages with a
// friend, and the friend's own view of the road. Two real hubs behind them (test/fixtures/road-duo.js).

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Duo = require("./fixtures/road-duo");
const { open } = require("./fixtures/road-window");
const { install, byKey, text } = require("../sdk/testing/fake-dom");
const { createKit } = require("../core/renderer/kit");
const { icon } = require("../core/renderer/icons");
const { h } = require("../core/renderer/dom");
const { until } = Duo;

const BROKEN = /undefined|\bnull\b|NaN|\[object|Infinity|\$\{|\{\w+\}|\b\d{4}-\d{2}-\d{2}\b/;
const say = (where, s) => assert.ok(!BROKEN.test(s), `${where}: ${s.slice(Math.max(0, (BROKEN.exec(s)?.index || 0) - 60), (BROKEN.exec(s)?.index || 0) + 60)}`);

/** the friend's window: the co-op plugin's road-ui.js alone, as ui.js uses it */
function friendWindow(duo, lang) {
  const dom = install(), dialogs = [], notes = [], toasts = [], on = {};
  const t = (x, v) => String(x == null ? "" : typeof x === "string" ? x : x[lang] ?? x.en).replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? String(v[k]) : m));
  const ui = {
    addStyle() {}, notify: (n) => notes.push(n), toast: (m) => toasts.push(t(m)),
    overlay(def) {
      const body = dom.document.createElement("div");
      const o = { def, body, close: () => (dialogs.splice(dialogs.indexOf(o), 1), def.onClose?.()), update: () => ((body.textContent = ""), def.render(body, o)) };
      dialogs.push(o);
      def.render(body, o);
      return o;
    },
  };
  ui.kit = createKit({ t, h, icon, choice: async () => true, log: { error: (e) => assert.fail(e) } });
  const ctx = { ui, t, icon, dom: { h }, on: (n, fn) => (on[n] = fn), invoke: (a, q) => duo.coop(a, q) };
  const module = { exports: {} };
  new Function("module", "exports", "ctx", "require", fs.readFileSync(path.join(__dirname, "..", "core", "plugins", "coop", "road-ui.js"), "utf8"))(module, module.exports, ctx, require);
  module.exports(ctx);
  return { ctx, dialogs, notes, toasts, on, close: () => dom.restore(), refresh: async () => ctx.coopRoad.update(await duo.coop("view")), page: () => dialogs.at(-1)?.body };
}

describe("road together, the windows", () => {
  it("before anybody is there: one page that says what it is and how it starts", async () => {
    const duo = await Duo.start({ late: true });
    try {
      const lab = { state: duo.state, view: () => duo.act("view"), act: duo.act };
      for (const lang of ["de", "en"]) {
        const w = await open(lab, lang);
        try {
          const page = w.show("duo");
          say(lang, page);
          assert.match(page, lang === "de" ? /Geh den Weg zu zweit.*Freund einladen/ : /Walk the road together.*Invite a friend/);
          assert.match(w.show("home"), lang === "de" ? /Den Weg zu zweit gehen/ : /Walk the road together/);
        } finally {
          w.close();
        }
      }
    } finally {
      await duo.stop();
    }
  });

  it("the host's pages with a friend, a suggestion, a chat and a played series; the friend's view of the same road", async () => {
    const duo = await Duo.start();
    try {
      const r = duo.scene(), lab = { state: duo.state, view: () => duo.act("view"), act: duo.act };
      await duo.act("sixmans", { type: "queue" });
      await duo.act("sixmans", { type: "play", how: "rl" });
      await duo.games([[0, 1], [0, 2], [2, 1], [3, 1], [1, 0]]);
      await until(() => r.duo.recaps[0]?.live, "recap");
      const road = await until(async () => { const x = await duo.road(); return x?.duo.series ? x : null; }, "road");
      const pair = (await duo.mate()).id;
      await duo.coop("roadChat", { pair, text: "nice one" });
      await duo.coop("roadVote", { pair, key: "cup:" + road.cups[0].id, yes: true });
      await duo.coop("roadAsk", { pair, what: "enter", id: road.cups[0].id });
      await until(async () => (await duo.act("view")).scene.duo.asks.length && r.duo.chat.length, "both there");
      for (const lang of ["de", "en"]) {
        const de = lang === "de", w = await open(lab, lang);
        try {
          for (const tab of ["home", "duo", "team", "sixmans", "cups", "career"]) say(`${lang} ${tab}`, w.show(tab));
          const page = w.show("duo");
          for (const x of ["nova", "zen", "1–0", "nice one", de ? "0:2 gedreht" : "Came back from 0–2", de ? "Rang C" : "Rank C"]) assert.ok(page.includes(x), `${lang}: ${x} in ${page}`);
          assert.match(page, de ? /zen will bei .* antreten/ : /zen wants to enter/);
          // a friend's card says what they are doing, not how much a bot trusts you
          const team = w.show("team");
          assert.ok(!/Vertrauen 5|Trust 5|schaut sich um|looking around/.test(team));
          w.road.showCup(road.cups[0].id, "cups");
          assert.match(w.show("cups"), de ? /zen ist dafür/ : /zen is for it/);
          w.show("duo");
          await w.press("rp/duo/series/" + r.duo.recaps[0].id);
          const recap = text(w.dialogs.at(-1).body);
          say(lang, recap);
          assert.match(recap, /3–2/);
          assert.ok(recap.includes(de ? "Bester" : "Best"));
        } finally {
          w.close();
        }
      }
      // one click on the strip: the two are entered
      const w = await open(lab, "en");
      try {
        w.show("home");
        await w.press("rp/ask/" + (await duo.act("view")).scene.duo.asks[0].key + "/yes");
        assert.ok(r.entries[road.cups[0].id]);
        // writing: typed, sent with a click, the box is empty again
        w.show("duo");
        const input = byKey(w.page(), "rp/duo/say")[0];
        input.value = "see you there";
        input.dispatchEvent({ type: "input", target: input });
        await w.press("rp/duo/send");
        assert.ok(r.duo.chat.some((x) => x.text === "see you there"));
      } finally {
        w.close();
      }

      await until(async () => (await duo.road()).next?.id === road.cups[0].id, "the friend sees the entry");
      const recap = (await duo.mate()).roadRecap;
      assert.ok(recap);
      for (const lang of ["de", "en"]) {
        const f = friendWindow(duo, lang);
        try {
          await f.refresh();
          assert.equal(f.dialogs.length, 1, "without a career of their own the road opens by itself");
          say(lang + " play", text(f.page()));
          assert.ok(text(f.page()).includes("see you there"));
          byKey(f.page(), "coop/road/view/both")[0].click();
          const both = text(f.page());
          say(lang + " both", both);
          assert.ok(both.includes("1–0") && both.includes(lang === "de" ? "0:2 gedreht" : "Came back from 0–2"));
          f.dialogs.at(-1).close();
          await f.refresh();
          assert.equal(f.dialogs.length, 0, "closed is closed");
          // a series ends: its numbers come up, then the road again
          f.on.road({ kind: "recap", id: pair, name: "nova", recap });
          say(lang + " recap", text(f.page()));
          f.dialogs.at(-1).close();
          f.on.road({ kind: "chat", id: pair, name: "nova", text: "hi" });
          assert.equal(f.notes.length, 1);
        } finally {
          f.close();
        }
      }
    } finally {
      await duo.stop();
    }
  });
});
