"use strict";

/**
 * The home screen of the hub inside Rocket League (boot/ingame.js): the player's car in the arena is the picture, the
 * menu stands around it. Only there: in the hub's own window nothing of this shows.
 */
module.exports = function activate(ctx) {
  if (!document.documentElement.classList.contains("rlc-ingame")) return;
  const { h } = ctx.dom;
  const t = ctx.t;
  const L = (de, en) => ({ de, en });
  const $ = (s) => document.querySelector(s);
  const g = (name) => (ctx.game.has(name) ? ctx.game.get(name) : null);
  const safe = (fn, d) => {
    try {
      const v = fn();
      return v == null ? d : v;
    } catch (e) {
      return d;
    }
  };
  const career = () => {
    const s = ctx.game.snapshot() || {};
    return s.career && s.career.teams ? s.career : null;
  };
  const press = (sel) => {
    const b = $(sel);
    if (b) b.click();
    else ctx.log.warn("not there: " + sel);
  };

  const root = h("div", { id: "igh" });
  document.body.append(root);
  let at = 0;
  let drawn = "";

  const section = (id) => () => RLC.shell.selectSection(id);
  const ITEMS = [
    { title: L("Match spielen", "Play match"), run: () => press("#app .grid-home .match-choice [data-action]") },
    { title: L("Karriere", "Career"), run: section("career") },
    { title: L("Team & Kader", "Team & roster"), run: section("team"), tag: true },
    { title: L("Garage", "Garage"), run: section("garage") },
    { title: L("Wettbewerbe", "Competitions"), run: section("competitions") },
    { title: L("Vermögen & Sponsoren", "Wealth & sponsors"), run: section("lifestyle") },
    { title: L("Socials", "Socials"), run: () => ctx.ui.select("creator-hub.live") },
    { title: L("Statistiken", "Stats"), run: section("stats") },
  ];

  /** the player's club, date, money and next match */
  function facts() {
    const c = career();
    if (!c) return null;
    const team = (id) => safe(() => g("teamById")(id), null) || (c.teams.find ? c.teams.find((x) => x.id === id) : c.teams[id]) || {};
    const me = (Array.isArray(c.players) ? c.players.find((p) => p.id === c.userPlayerId) : null) || {};
    const mine = team(c.userTeamId);
    const crest = safe(() => $("#app .topbar .ident .crest img").getAttribute("src"), "");
    const date = (iso) => safe(() => g("fmtDate")(iso), iso);
    const next = (Array.isArray(c.fixtures) ? c.fixtures : Object.values(c.fixtures || {}))
      .filter((f) => f && !f.played && (f.homeId === c.userTeamId || f.awayId === c.userTeamId))
      .sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    const other = next ? team(next.homeId === c.userTeamId ? next.awayId : next.homeId) : null;
    const logo = (x) => (x && x.logo ? safe(() => g("logoSrc")(x.logo), "") : "");
    return {
      name: safe(() => $("#app .topbar .ident-name").textContent.trim(), "") || me.name || "",
      ovr: safe(() => $("#app .topbar .ident-ovr").textContent.trim(), ""),
      club: mine.name || "",
      tag: mine.tag || mine.abbrev || mine.short || mine.name || "",
      crest,
      avatar: c.profile && typeof c.profile.avatar === "string" ? c.profile.avatar : "",
      date: date(c.currentDate),
      money: c.mode === "player" ? c.wallet && c.wallet.balance : mine.budget,
      next: next ? { date: date(next.date), event: safe(() => g("eventById")(next.eventId).name, ""), other: other.name || "", logo: logo(other) } : null,
    };
  }

  function draw() {
    const f = facts();
    if (!f) return;
    const key = JSON.stringify([f, at]);
    if (key === drawn) return;
    drawn = key;
    const icon = (n) => ctx.icon(n, 16);
    root.replaceChildren(
      h("div", { class: "igh-brand" }, f.crest ? h("img", { src: f.crest, alt: "" }) : null, h("div", null, h("b", null, f.name), h("span", null, f.club))),
      h("div", { class: "igh-hello" }, h("i", null, t(L("Willkommen zurück,", "Welcome back,"))), h("b", null, f.name), h("span", null, t(L("Kämpfe um Titel, klettere im Ranking", "Fight for titles, climb the rankings")))),
      h(
        "div",
        { class: "igh-menu" },
        ITEMS.map((it, i) => {
          const b = h("button", { class: ["igh-item igh-glass", i === at ? "on" : ""], onclick: () => it.run(), onmouseenter: () => mark(i) }, t(it.title), it.tag ? h("em", null, f.tag) : null);
          if (i) return b;
          const words = [L("Spielen", "Play match"), L("Simulieren", "Sim match"), L("Training", "Training")];
          return h("div", { class: "igh-play" }, b, h("div", { class: "igh-sub igh-glass" }, words.flatMap((w, k) => [k ? "•" : null, h("button", { onclick: () => sub(k) }, t(w))])));
        })
      ),
      h(
        "div",
        { class: "igh-top igh-glass" },
        h("div", null, f.avatar ? h("img", { class: "igh-face", src: f.avatar, alt: "" }) : h("span", { class: "igh-face" }, icon("user")), h("span", null, h("b", null, f.name), h("small", null, f.ovr ? "OVR " + f.ovr : ""))),
        h("div", null, icon("calendar"), h("span", null, h("small", null, t(L("Datum", "Date"))), h("b", null, f.date))),
        h("div", { class: "igh-coin" }, icon("coin"), h("span", null, h("small", null, t(L("Vermögen", "Wealth"))), h("b", null, typeof f.money === "number" ? ctx.ui.money(f.money, { full: true }) : ""))),
        h(
          "div",
          { class: "igh-end" },
          t(L("Gruppe:", "Squad:")),
          h("button", { class: "igh-ib", onclick: () => RLC.shell.openSide() }, "+ " + t(L("Einladen", "Invite"))),
          h("button", { class: "igh-ib", onclick: () => RLC.shell.openSide() }, icon("users")),
          h("button", { class: "igh-ib", onclick: () => RLC.shell.openSide() }, icon("inbox")),
          h("button", { class: "igh-ib", onclick: () => ctx.ui.select("core.settings") }, icon("gear"))
        )
      ),
      f.next
        ? h(
            "button",
            { class: "igh-next igh-glass", onclick: ITEMS[0].run },
            h("small", null, t(L("Nächstes Match", "Next match")) + (f.next.event ? " • " + f.next.event : "")),
            h("div", null, f.crest ? h("img", { src: f.crest, alt: "" }) : null, f.tag, h("i", null, "vs"), f.next.logo ? h("img", { src: f.next.logo, alt: "" }) : null, f.next.other, h("span", null, f.next.date))
          )
        : "",
      h("div", { class: "igh-key" }, t(L("[Leertaste] Schnelles Match", "[Space] Quick match")))
    );
  }
  function sub(k) {
    if (k === 2) return section("team")();
    const list = document.querySelectorAll("#app .grid-home .match-choice [data-action]");
    if (list[k]) list[k].click();
  }
  function mark(i) {
    if (i === at) return;
    at = i;
    root.querySelectorAll(".igh-item").forEach((b, k) => b.classList.toggle("on", k === at));
    drawn = "";
  }

  /** home, no page and no dialog over it */
  const showing = () => {
    const tab = RLC.shell.activeTab();
    return !!career() && !!tab && tab.section === "home" && !document.querySelector("#modal-root > *, #office-root > *") && !RLC.shell.menu;
  };
  function sync() {
    const on = !!safe(showing, false);
    document.documentElement.classList.toggle("igh-on", on);
    if (on) draw();
  }
  ctx.input.onAction((action) => {
    if (!document.documentElement.classList.contains("igh-on")) return false;
    if (action === "up" || action === "down") {
      mark((at + (action === "up" ? ITEMS.length - 1 : 1)) % ITEMS.length);
      return true;
    }
    if (action === "confirm") {
      ITEMS[at].run();
      return true;
    }
    return action === "left" || action === "right";
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === " " && document.documentElement.classList.contains("igh-on")) {
      e.preventDefault();
      ITEMS[0].run();
    }
  });
  setInterval(sync, 250);
  sync();
};
