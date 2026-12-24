"use strict";

/** What is new in BoostHub (the "changelog" plugin's window as a page): versions, what is being built, plans, features, credits. */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t } = ig;
  const X = () => RLC.changelog;
  const MARK = { done: "check", progress: "gear", planned: "calendar" };
  const point = (text, sub, icon) => h("div", { class: "lg-p" }, h("i", null, ctx.icon(icon || "check", 20)), h("div", null, X().md(text), sub && sub.length ? h("ul", null, sub.map((x) => h("li", null, X().md(x)))) : null));
  const head = (x) => h("span", { class: "g-k" }, x);
  /** a box of text the controller can stand on, so that it scrolls */
  const read = (id, ...nodes) => ig.scroll(id, h("div", { class: "g-panel g-glass lg-read", tabindex: "0", "data-focus-key": id }, nodes));
  const empty = (a, b) => ({ left: { nodes: ig.empty("news", L(a, b)) } });

  const page = ig.own("over.log", {
    over: true,
    place: "menu",
    title: L("Neuigkeiten", "Update logs"),
    load: () => X().view(),
    every: 600000,
    sub: (v) => t(L("Installiert: {v}", "Installed: {v}"), { v: (v && v.current) || RLC.version }),
    parts: (v) =>
      v && v.ok
        ? [
            { id: "versions", title: L("Versionen", "Versions") },
            { id: "progress", title: L("In Arbeit", "In progress") },
            { id: "planned", title: L("Geplant", "Planned") },
            { id: "features", title: L("Alle Features", "All features") },
            { id: "credits", title: L("Credits", "Credits") },
          ]
        : [],
    view(v, part) {
      if (!v || !v.ok) return empty("Die Update-Logs liegen in dieser Installation nicht bei.", "The update logs are not part of this install.");
      if (part === "versions") {
        const ld = ig.listDetail({
          id: "log",
          items: v.versions,
          key: (x) => x.version,
          row: (x) => ({ title: "v" + x.version, sub: x.title, side: x.version === v.current ? ig.tag(L("Installiert", "Installed")) : x.date || "" }),
          detail: (x) => h("div", { class: "g-panel g-glass lg-read" }, h("h3", null, x.title), h("small", null, ["v" + x.version, x.date].filter(Boolean).join("  ·  ")), x.groups.map((g) => [g.head ? head(g.head) : null, g.items.map((i) => point(i.text, i.sub))])),
        });
        return { wide: true, left: { nodes: ig.scroll("log/l", ld.list) }, right: { nodes: ig.scroll("log/r", ld.detail) } };
      }
      if (part === "features") {
        const n = (x, m) => x.items.filter((i) => i.mark === m).length;
        const word = { done: L("Fertig", "Done"), progress: L("Gebaut, wird noch getestet", "Built, still being tested"), planned: L("Geplant", "Planned") };
        const ld = ig.listDetail({
          id: "logf",
          items: v.features.map((x, i) => ({ ...x, i })),
          key: (x) => String(x.i),
          row: (x) => ({ title: x.head, sub: x.career ? (x.career === "player" ? L("Spielerkarriere", "Player career") : L("Managerkarriere", "Manager career")) : "", side: String(n(x, "done")) }),
          detail: (x) => h("div", { class: "g-panel g-glass lg-read" }, h("h3", null, x.head), Object.keys(word).map((m) => (n(x, m) ? [head(t(word[m])), x.items.filter((i) => i.mark === m).map((i) => point(i.text, i.sub, MARK[m]))] : null))),
        });
        return { wide: true, left: { nodes: ig.scroll("logf/l", ld.list) }, right: { nodes: ig.scroll("logf/r", ld.detail) } };
      }
      if (part === "progress") {
        if (!v.progress.length) return empty("Gerade ist alles draussen", "Everything is out right now");
        return { full: read("log/p", v.progress.map((e) => [h("h3", null, X().md(e.title)), e.status ? h("small", null, e.status) : null, e.items.map((i) => point(i.text, i.sub, "gear"))])) };
      }
      if (part === "planned") {
        if (!v.planned.length) return empty("Gerade ist nichts geplant", "Nothing planned right now");
        return { full: read("log/n", v.planned.map((g) => [head(g.head), g.items.map((x) => point(x, null, "calendar"))])) };
      }
      const c = v.credits || { crew: [], thanks: [], parts: [] };
      return {
        full: read(
          "log/c",
          h("div", { class: "lg-crew" }, c.crew.map((r) => h("div", { class: "g-box" }, h("b", { style: { color: r.color || "#fff" } }, r.tag), h("small", null, t(L(r.de, r.en))), h("p", null, r.people.join("  ·  "))))),
          c.thanks.length ? [head(t(L("Ideen & Dank", "Ideas & thanks"))), c.thanks.map((x) => point(x.text, x.sub, "star"))] : null,
          head(t(L("Verwendet", "Built with"))),
          c.parts.map((p) => h("div", { class: "lg-p" }, h("i"), h("div", null, h("b", null, p.name), " · ", p.by, h("small", null, p.text)))),
          h(
            "small",
            null,
            t(
              L(
                "BoostHub ist ein inoffizielles Fanprojekt, nicht verbunden mit Psyonix, Epic Games oder den Machern von RL Career Hub. Rocket League ist eine Marke von Psyonix LLC.",
                "BoostHub is an unofficial fan project, not affiliated with Psyonix, Epic Games or the makers of RL Career Hub. Rocket League is a trademark of Psyonix LLC."
              )
            )
          )
        ),
      };
    },
    // a page of text: up and down scroll it
    action(a) {
      if (a !== "up" && a !== "down") return false;
      const el = /** @type {any} */ (ctx.focus.current);
      const box = el && el.classList.contains("lg-read") && el.closest(".g-scroll");
      if (!box) return false;
      box.scrollBy({ top: a === "down" ? 220 : -220, behavior: "smooth" });
      return true;
    },
  });
  RLC.ingame = Object.assign(RLC.ingame || {}, { log: () => page.show() });
};
