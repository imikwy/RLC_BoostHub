"use strict";

/**
 * What every page of the menu is built from: the title with the way back under it, cards on the left, a panel on the
 * right, one bar at the bottom with the button that matters. The middle stays free: there stands the car.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, t, L } = ig;
  const text = (x) => (x == null ? "" : typeof x === "object" && !x.nodeType && !Array.isArray(x) ? t(x) : x);

  /** the way back: a framed chip with the button that does it */
  const back = (run, label) => h("button", { class: "g-chip g-glass g-back rlc-no-focus mv", tabindex: "-1", onclick: run }, ctx.icon("back", 18), ...ig.keys("back"), h("span", null, text(label || (ig.cameFrom && ig.cameFrom() ? L("Zurück", "Back") : L("Zurück zum Menü", "Back to menu")))));
  const head = (title, sub, run, label) => h("div", { class: "g-head" }, h("h1", { class: "mv" }, text(title)), sub ? h("p", { class: "mv", style: { "--i": 1 } }, text(sub)) : null, run ? back(run, label) : null);
  const sec = (x) => h("h2", { class: "g-sec mv" }, text(x));

  /**
   * A card: a picture, a name, up to three lines, and on the right what a press does.
   * @param {{ key: string, art?: any, title: any, lines?: any[], side?: any, on?: boolean, run: () => void, i?: number, cls?: string, first?: boolean }} o
   */
  const card = (o) =>
    h(
      "button",
      { class: ["g-card g-glass mv", o.on && "on", o.cls], style: { "--i": (o.i || 0) + 1 }, "data-focus-key": o.key, "data-focus-default": o.first ? "1" : null, onclick: o.run },
      h("span", { class: "g-art" }, o.art || null),
      h("span", { class: "g-txt" }, h("b", null, o.plain ? text(o.title) : text(o.title).toUpperCase()), (o.lines || []).filter(Boolean).map((x, i) => h("span", { class: i ? "" : "l1" }, text(x)))),
      o.side ? h("span", { class: "g-side" }, o.side) : null
    );
  const tag = (x) => h("span", { class: "g-tag" }, text(x));

  /** numbers with a symbol each @param {{ icon?: string, art?: any, label: any, value: any }[]} items */
  const stats = (items) => h("div", { class: "g-stats" }, items.map((x) => h("div", null, x.art || ctx.icon(x.icon || "chart", 32), h("small", null, text(x.label)), h("b", null, text(x.value)))));
  const track = (p, warm) => h("i", { class: ["g-track", warm && "g-warm"], style: { "--p": Math.max(0, Math.min(100, Math.round(p * 100))) } }, h("i"));
  const btn2 = (key, icon, label, run) => h("button", { class: "g-btn2", "data-focus-key": key, onclick: run }, icon ? ctx.icon(icon, 21) : null, h("span", null, text(label)));
  /** the bar at the bottom: what is set up, and the button */
  const bar = (say, cta) =>
    h(
      "div",
      { class: "g-bar g-glass" },
      h("div", { class: "g-say" }, say.filter(Boolean).map((x) => h("b", null, x))),
      h("button", { class: ["g-cta", cta.busy && "busy"], disabled: !!cta.off, "data-focus-key": cta.key, "data-focus-default": cta.first ? "1" : null, onclick: cta.run }, h("b", null, cta.icon ? ctx.icon(cta.icon, 26) : null, h("span", null, text(cta.title))), cta.sub ? h("small", null, text(cta.sub)) : null)
    );

  Object.assign(ig, { text, backChip: back, head, sec, card, tag, stats, track, btn2, bar });
};
