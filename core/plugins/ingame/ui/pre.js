"use strict";

/**
 * The game's own screens before a career, drawn by this menu: the question about the community bots, setup, and Kick
 * Off with all its steps. The game's screen stays under it (hidden); its values are read from there and a press here
 * presses its button, so everything the game and the other plugins put on it keeps working.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe } = ig;
  const $ = (s, at) => (at || document.querySelector("#app") || document).querySelector(s);
  const $$ = (s, at) => [...(at || document.querySelector("#app") || document).querySelectorAll(s)];
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const press = (b) => {
    if (b && !b.disabled) b.click();
    setTimeout(ig.sync, 40);
  };
  const logo = (img, cls) => h("span", { class: ["m-crest", cls] }, img ? h("img", { src: img.src, alt: "" }) : ctx.icon("shield", 60));

  /** which of these screens the game is on, "" when none */
  ig.preFront = () => {
    if ($(".doc-page")) return "pre/setup";
    if ($(".gate-actions, .setup-card .doc-progress")) return "pre/bots";
    if ($("#ko-list")) return "ko/list";
    if ($(".ko-sides")) return "ko/teams";
    if ($(".ko-pv")) return "ko/preview";
    if ($(".ko-set")) return "ko/settings";
    if ($(".ko-kits")) return "ko/kits";
    if ($(".ko-tm")) return "ko/lineup";
    return "";
  };

  // ------------------------------------------------------------------ rows whose value changes with left and right

  /**
   * One line with a value: left/right (or the arrows) change it, a press opens `open` or goes one on.
   * @param {{ key: string, label: any, value: any, art?: any, step: (n: number) => void, open?: () => void, first?: boolean, i?: number }} o
   */
  const stepper = (o) => {
    const el = h(
      "button",
      { class: ["g-row p-step", o.art && "art"], style: { "--i": o.i || 0 }, "data-focus-key": o.key, "data-focus-default": o.first ? "1" : null, onclick: () => (o.open ? o.open() : o.step(1)) },
      o.art ? h("span", { class: "g-art" }, o.art) : null,
      h("span", { class: "g-txt" }, h("small", null, o.label), h("b", null, o.value)),
      h("i", { class: "p-arr", onclick: (e) => (e.stopPropagation(), o.step(-1)) }, ctx.icon("back", 20)),
      h("i", { class: "p-arr r", onclick: (e) => (e.stopPropagation(), o.step(1)) }, ctx.icon("back", 20))
    );
    el._step = o.step;
    return el;
  };
  const stepping = (a) => {
    const el = ctx.focus.current;
    if ((a !== "left" && a !== "right") || !el || !el._step) return false;
    el._step(a === "left" ? -1 : 1);
    return true;
  };
  /** the game's "‹ value ›" as a row */
  const pick = (box, key, label, i, first) => {
    const b = $$("button", box);
    if (b.length < 2) return null;
    const again = (n) => {
      // the game draws the row again after each press: find the button again
      const s = b[n < 0 ? 0 : 1];
      const now = s.dataset.key ? $$(`[data-action="${s.dataset.action}"][data-key="${s.dataset.key}"][data-step="${s.dataset.step}"]`).find((x) => x) || s : s;
      press(now);
    };
    return stepper({ key, label, value: txt($("b", box)), step: again, i, first });
  };
  const select = (id, key, label, i) => {
    const s = $("#" + id);
    if (!s || s.options.length < 2) return null;
    const set = (n) => {
      s.selectedIndex = n;
      s.dispatchEvent(new Event("change", { bubbles: true }));
      setTimeout(ig.sync, 60);
    };
    return stepper({
      key, label, i, value: s.selectedOptions[0] ? s.selectedOptions[0].textContent.trim() : "",
      step: (n) => set((s.selectedIndex + n + s.options.length) % s.options.length),
      open: async () => {
        const v = await ctx.ui.choice({ title: label, options: [...s.options].map((o, k) => ({ label: o.textContent.trim(), value: k + 1, tag: o.selected ? L("Aktuell", "Current") : null })) });
        if (v) set(v - 1);
      },
    });
  };
  const act = (nodes) => h("div", { class: "m-act" }, h("span", { class: "gap" }), nodes);
  const cta = (label, run, icon) => h("button", { class: "g-cta", "data-focus-key": "pre/go", onclick: run }, h("b", null, icon ? ctx.icon(icon, 26) : null, h("span", null, label)));

  // ------------------------------------------------------------------ Kick Off: the two clubs

  const side = (which) => {
    const c = $(`.ko-card.${which}`);
    if (!c) return null;
    return { el: c, name: txt($(".ko-club-name", c)), who: txt($(".ko-who", c)), img: $("img.ko-crest", c), region: txt($(".ko-region-k", c)), stars: $$(".pre-star.on", c).length, figs: $$(".ko-fig", c).map((f) => [txt($(".ko-fig-k", f)), txt($(".ko-fig-v", f))]) };
  };
  const club = (s, cls) =>
    h("div", { class: ["m-big p-club", cls] }, logo(s.img, "xl"), h("b", null, s.name), h("small", null, "★".repeat(s.stars)), h("div", { class: "p-figs" }, s.figs.map(([k, v]) => h("span", null, h("small", null, k), h("b", null, v)))));
  ig.screens.set("ko/teams", {
    shot: "versus",
    mid: 0.12,
    cls: "m p-ko",
    sig: () => JSON.stringify([txt($(".ko-wrap")), $$(".ko-leagues select, .rlch-ko select").map((x) => x.value), RLC.shell.mode]),
    draw(el) {
      const a = side("home");
      const b = side("away");
      if (!a || !b) return;
      const clubRow = (s, which, i) =>
        stepper({ key: "ko/" + which, label: s.who, value: s.name, art: s.img ? h("img", { src: s.img.src, alt: "" }) : null, i, first: i === 0, step: (n) => press($(`[data-action="ko-club"][data-side="${which}"][data-step="${n < 0 ? -1 : 1}"]`)), open: () => ((region = -1), (listSide = which), press($(`[data-action="ko-team-list"][data-side="${which}"]`))) });
      const regionRow = (s, which, i) => stepper({ key: "ko/r-" + which, label: t(L("Region", "Region")), value: s.region, i, step: (n) => press($(`[data-action="ko-region"][data-side="${which}"][data-step="${n < 0 ? -1 : 1}"]`)) });
      // (clubs of past seasons: the historical plugin puts the choice on each side's card)
      const seasonRow = (which, i) => select("ko-season-" + which, "ko/s-" + which, t(L("Saison", "Season")), i);
      const rows = $$(".cu-ko-diff").map((d, i) => pick($(".cu-ko-pick", d), "ko/set" + i, txt($(".cu-ko-diff-k", d)), 6 + i));
      el.append(
        ig.head(L("Kick Off", "Kick Off"), L("Jeder Verein gegen jeden", "Any club against any other"), () => ig.preBack(), L("Zurück", "Back")),
        h("div", { class: "g-left p-list" }, clubRow(a, "home", 0), seasonRow("home", 1), regionRow(a, "home", 2), clubRow(b, "away", 3), seasonRow("away", 4), regionRow(b, "away", 5), h("div", { class: "g-hd" }, t(L("Match", "Match"))), rows, select("ko-year", "ko/year", t(L("Kader", "Rosters")), 10), select("ko-world", "ko/world", t(L("Welt", "World")), 11)),
        club(a, "blue"),
        club(b, "orange"),
        h("div", { class: "p-vs" }, "VS"),
        act([ig.btn2("ko/swap", "swap", L("Seiten tauschen", "Swap sides"), () => press($('[data-action="ko-swap-sides"]'))), ig.btn2("ko/random", "shuffle", L("Zufall", "Random"), () => press($('[data-action="ko-random"]'))), cta(t(L("Weiter", "Continue")), () => press($(".ko-play-big")))])
      );
    },
    action(a) {
      if (a === "aux") return press($(".ko-play-big")), true;
      return stepping(a);
    },
    back: () => ig.preBack(),
    hints: () => [["confirm", L("Vereine zeigen", "Show clubs")], ["aux", L("Weiter", "Continue"), () => press($(".ko-play-big"))], ["back", L("Zurück", "Back")]],
  });

  // every club, by region
  let region = -1;
  let listSide = "home";
  const groups = () => $$("#ko-list .ko-list-k").map((k) => ({ name: txt(k), clubs: $$(".ko-list-club", k.nextElementSibling || k) }));
  ig.screens.set("ko/list", {
    shot: "club",
    cls: "p-clubs",
    sig: () => JSON.stringify([region, txt($("#ko-list")).length, RLC.shell.mode]),
    draw(el) {
      const gs = groups();
      // it opens where the club is that plays now
      if (region < 0) region = gs.findIndex((g) => g.name === (side(listSide) || {}).region);
      region = Math.max(0, Math.min(region, gs.length - 1));
      const now = gs[region] || { clubs: [] };
      el.append(
        ig.head(L("Verein wählen", "Choose a club"), now.name, () => ig.preBack(), L("Zurück", "Back")),
        h("div", { class: "ig-bar" }, ...ig.keys("pages").slice(0, 1), h("div", { class: "ig-seg rlc-no-focus" }, gs.map((g, i) => h("button", { class: i === region ? "on" : "", tabindex: "-1", onclick: () => ((region = i), ig.sync()) }, g.name))), ...ig.keys("pages").slice(1)),
        h("div", { class: "ig-club-scroll wide" }, h("div", { class: "ig-club-grid" }, now.clubs.map((b, i) => h("button", { class: "ig-tile g-glass", disabled: b.disabled || null, style: { "--i": Math.min(i, 24) }, "data-focus-key": "ko/c" + region + "-" + i, "data-focus-default": txt($("span", b)) === (side(listSide) || {}).name || i === 0 ? "1" : null, onclick: () => press(b) }, h("span", { class: "ig-crest" }, h("img", { src: ($("img", b) || {}).src, alt: "" })), h("b", null, txt($("span", b)).replace(txt($("em", b)), "")), $("em", b) ? h("small", null, txt($("em", b))) : null))))
      );
    },
    action(a) {
      if (a !== "pagePrev" && a !== "pageNext") return false;
      const n = groups().length;
      region = (region + (a === "pageNext" ? 1 : -1) + n) % n;
      ctx.focus.unmark();
      ig.sync();
      return true;
    },
    // the game closes its list with the key
    back() {
      ctx.game.sendKey("Escape");
      setTimeout(ig.sync, 40);
    },
    hints: () => [["confirm", L("Auswählen", "Choose")], ["pages", L("Region", "Region")], ["back", L("Zurück", "Back")]],
  });

  // ------------------------------------------------------------------ Kick Off: the preview

  const players = (at) =>
    $$(".pcard:not(.ko-bench-add)", at).map((c) => ({ c, name: txt($(".sc-name span, .pc-name", c)), rating: txt($(".sc-ovr b, .pc-rating", c)), sub: txt($(".sc-ko-style, .pc-style", c)), me: !!$(".sc-you, .pc-rating.you", c), img: $(".sc-face img, img.ko-face", c) }));
  const face = (img) => h("span", { class: "v-art m-face", style: img ? { backgroundImage: `url("${img.src}")`, backgroundPosition: img.style.objectPosition || "50% 30%" } : null }, img ? null : ctx.icon("user", 34));
  const tile = (a) => $(`.mp-tile[data-action="${a}"]`);
  const theirs = () => !!$(".ko-pv .pcard") && txt($(".mh-away .mh-name")) === txt($(".ko-pv .sc-meta span"));
  ig.screens.set("ko/preview", {
    shot: "versus",
    bare: true,
    cls: "v n3 m p-pv",
    sig: () => JSON.stringify([txt($(".mp-head")), players($(".ko-pv")).map((p) => p.name + p.me), $$(".ko-pv-row").map((r) => txt(r)), $$(".mp-tile").map((x) => txt(x) + x.disabled), RLC.shell.mode]),
    draw(el) {
      const imgs = $$(".mh-crest img");
      const names = $$(".mh-name").map(txt);
      const subs = $$(".mh-sub").map(txt);
      const clubs = (i, cls) => h("div", { class: ["m-club", cls] }, logo(imgs[i]), h("span", null, h("b", null, names[i]), h("small", null, subs[i])));
      const cls = theirs() ? "orange" : "blue";
      const rows = $$(".ko-pv-row").map((r, i) => {
        const box = $(".cu-ko-pick, .cp-ko-pick", r);
        const label = txt($("span", r));
        return box ? pick(box, "ko/p" + i, label, i) : h("div", { class: "g-row p-flat", style: { "--i": i } }, h("span", { class: "g-txt" }, h("small", null, label), h("b", null, txt($("b", r)))));
      });
      const warn = txt($(".ko-pv-warn"));
      const b2 = (a, icon) => (tile(a) ? ig.btn2("ko/" + a, icon, txt(tile(a)), () => press(tile(a))) : null);
      el.append(
        h("div", { class: "v-top" }, h("span", null, t(L("Kick Off", "Kick Off"))), h("h1", null, `${names[0]} vs ${names[1]}`), h("i", null), warn ? h("p", { class: "m-extra" }, warn) : null),
        clubs(0, "blue"),
        clubs(1, "orange"),
        h("div", { class: ["v-side", cls] }, players($(".ko-pv")).map((p, i) => h("div", { class: ["v-card m-card", cls], style: { "--i": i } }, h("div", { class: "v-head" }, face(p.img), h("span", null, h("b", null, p.name), h("small", null, p.me ? t(L("Du", "You")) : p.sub)), h("strong", { class: "m-ovr" }, p.rating))))),
        h("div", { class: "g-panel g-glass p-set" }, h("div", { class: "g-scroll", "data-scroll": "ko/set" }, h("div", { class: "g-rows" }, rows)), $('[data-action="ko-settings"]') ? ig.btn2("ko/settings", "gear", L("Alle Einstellungen", "All settings"), () => press($('[data-action="ko-settings"]'))) : null),
        h(
          "div",
          { class: "m-act" },
          h("button", { class: "g-chip g-glass", "data-focus-key": "ko/back", onclick: () => press(tile("ko-teams")) }, ctx.icon("back", 18), ...ig.keys("back"), h("span", null, t(L("Zurück", "Back")))),
          h("span", { class: "gap" }),
          b2("ko-lineup", "users"),
          b2("ko-preview-side", "swap"),
          b2("ko-kits", "shirt"),
          b2("ko-watch", "eye"),
          tile("ko-play") ? h("button", { class: "g-cta", disabled: tile("ko-play").disabled || null, "data-focus-key": "ko/go", "data-focus-default": "1", onclick: () => press(tile("ko-play")) }, h("b", null, ctx.icon("play", 26), h("span", null, txt(tile("ko-play"))))) : null
        )
      );
    },
    action: (a) => stepping(a),
    back: () => press(tile("ko-teams")),
    hints: () => [["confirm", L("Auswählen", "Select")], ["back", L("Zurück", "Back")]],
  });

  ig.screens.set("ko/settings", {
    shot: "versus",
    cls: "m",
    sig: () => JSON.stringify([txt($(".ko-set")), RLC.shell.mode]),
    draw(el) {
      el.append(
        ig.head(L("Match-Einstellungen", "Match settings"), L("Kick Off", "Kick Off"), () => ig.preBack(), L("Zurück", "Back")),
        h("div", { class: "g-left p-list" }, $$(".ko-set-row").map((r, i) => pick($(".ko-set-v", r), "ko/s" + i, txt($(".ko-set-k", r)), i, i === 0))),
        txt($("#ko-set-note")) ? h("div", { class: "g-right" }, ig.panel(L("Dazu", "About this"), ig.line(txt($("#ko-set-note"))))) : null,
        act([$('[data-action="ko-defaults"]') ? ig.btn2("ko/reset", "refresh", L("Zurücksetzen", "Reset"), () => press($('[data-action="ko-defaults"]'))) : null, cta(t(L("Fertig", "Done")), () => ig.preBack())])
      );
    },
    action: (a) => stepping(a),
    back: () => ig.preBack(),
    hints: () => [["back", L("Zurück", "Back")]],
  });

  ig.screens.set("ko/kits", {
    shot: "versus",
    mid: 0.5,
    cls: "m p-kits",
    sig: () => JSON.stringify([$$(".ko-kit").map((k) => txt(k) + k.classList.contains("on")), RLC.shell.mode]),
    draw(el) {
      const col = (which, cls) => {
        const p = $(`.ko-kits-panel.${which}`);
        if (!p) return null;
        return h(
          "div",
          { class: cls },
          h("div", { class: "g-hd" }, txt($(".ko-panel-name", p))),
          $$(".ko-kit", p).map((k, i) => ig.row({ key: `ko/k-${which}-${i}`, i, on: k.classList.contains("on"), first: which === "home" && k.classList.contains("on"), art: h("i", { class: "p-dot", style: { background: ($(".ko-kit-dot", k) || { style: {} }).style.background } }), title: txt($(".ko-kit-k", k)), sub: txt($(".ko-kit-n", k)), side: k.classList.contains("on") ? ctx.icon("check", 22) : "", run: () => press(k) }))
        );
      };
      el.append(ig.head(L("Trikots", "Kits"), txt($(".ko-note")) || L("Kick Off", "Kick Off"), () => ig.preBack(), L("Zurück", "Back")), col("home", "g-left p-list"), col("away", "g-right p-list"), act([cta(t(L("Fertig", "Done")), () => ig.preBack())]));
    },
    back: () => ig.preBack(),
    hints: () => [["confirm", L("Auswählen", "Choose")], ["back", L("Zurück", "Back")]],
  });

  // who plays: a player is picked, then the one to swap with
  ig.screens.set("ko/lineup", {
    shot: "team",
    mid: 0.12,
    cls: "m",
    sig: () => JSON.stringify([txt($(".ko-tm")), $$(".ko-tm .pcard").map((c) => c.className), RLC.shell.mode]),
    draw(el) {
      const tabs = $$(".ko-tm-tab");
      const list = (at, from) =>
        players(at).map((p, i) => {
          const drive = $('[data-action="ko-drive"]', p.c);
          const sel = /\b(sel|picked|on-pick|selected|armed)\b/.test(p.c.className);
          return ig.row({
            key: `ko/l${from + i}`, i: from + i, first: from + i === 0, on: sel, art: ig.photo(p.img ? p.img.src : "", "", p.img && p.img.style.objectPosition), title: p.name, sub: p.me ? t(L("Du", "You")) : p.sub, side: p.rating,
            run: async () => {
              const v = await ctx.ui.choice({ title: p.name, options: [drive && !p.me ? { label: L("Als dieser Spieler spielen", "Play as this player"), value: "drive" } : null, { label: L("Tauschen", "Swap"), hint: L("mit einem anderen Spieler", "with another player"), value: "swap" }, tile("ko-remove") ? { label: txt(tile("ko-remove")), value: "remove" } : null].filter(Boolean) });
              if (v === "drive") return press(drive);
              if (!v) return;
              const id = `.ko-tm .pcard[data-ko-at="${p.c.dataset.koAt}"]`;
              press($(id));
              if (v === "remove") return void setTimeout(() => press(tile("ko-remove")), 80);
              const rest = players($(".ko-tm")).filter((x) => x.name && x.name !== p.name);
              const w = await ctx.ui.choice({ title: L("Tauschen mit", "Swap with"), options: rest.map((x, k) => ({ label: x.name, tag: x.rating, value: k + 1 })) });
              if (!w) return press($(id));
              press($(`.ko-tm .pcard[data-ko-at="${rest[w - 1].c.dataset.koAt}"]`));
            },
          });
        });
      const pitch = $(".ko-tm .pitch");
      const bench = $(".ko-tm .bench-list");
      const own = tabs.findIndex((x) => x.classList.contains("on"));
      const n = players(pitch).length;
      el.append(
        ig.head(L("Aufstellung", "Line-up"), txt($(".ko-tm-tab.on .ko-tm-sub")), () => ig.preBack(), L("Zurück", "Back"), h("div", { class: "g-seg-row" }, ...ig.keys("pages").slice(0, 1), ig.seg(tabs.map((x, i) => ({ id: i, title: txt($(".ko-tm-name", x)) })), own, (i) => press(tabs[i])), ...ig.keys("pages").slice(1))),
        h("div", { class: "g-left p-list" }, h("div", { class: "g-hd" }, t(L("Auf dem Feld", "On the pitch"))), list(pitch, 0)),
        h("div", { class: "g-right p-list" }, h("div", { class: "g-hd" }, t(L("Ersatz", "Substitutes"))), list(bench, n)),
        act([tile("ko-add") ? ig.btn2("ko/add", "plus", txt(tile("ko-add")), () => press(tile("ko-add"))) : null, cta(t(L("Fertig", "Done")), () => ig.preBack())])
      );
    },
    action(a) {
      if (a !== "pagePrev" && a !== "pageNext") return false;
      press($$(".ko-tm-tab").find((x) => !x.classList.contains("on")));
      return true;
    },
    back: () => ig.preBack(),
    hints: () => [["confirm", L("Auswählen", "Select")], ["pages", L("Team", "Team")], ["back", L("Zurück", "Back")]],
  });

  // ------------------------------------------------------------------ the community bots, asked once

  const progress = () => {
    const p = $(".doc-progress");
    if (!p) return null;
    const bar = $(".doc-bar-fill", p);
    return h("div", { class: "p-run" }, ig.meter(txt($(".doc-progress-msg", p)) || t(L("Wird installiert …", "Installing …")), bar ? parseFloat(bar.style.width) / 100 : 0, bar ? undefined : "", true));
  };
  ig.screens.set("pre/bots", {
    shot: "menu",
    cls: "m",
    sig: () => JSON.stringify([txt($(".setup-card")), ($(".doc-bar-fill") || { style: {} }).style.width, RLC.shell.mode]),
    draw(el) {
      const run = progress();
      el.append(
        ig.head(txt($(".setup-title")) || L("Community-Bots", "Community bots"), txt($(".setup-card .card-h"))),
        h(
          "div",
          { class: "g-left" },
          ig.panel("", ig.line(txt($(".setup-sub"))), h("div", { class: "g-box p-facts" }, $$(".gate-facts > div").map((x) => h("div", null, ctx.icon("check", 20), h("span", null, txt(x))))), run),
          run ? null : h("button", { class: "g-cta mv", "data-focus-key": "bots/get", "data-focus-default": "1", onclick: () => press($('[data-action="install-bots"]')) }, h("b", null, h("span", null, txt($('[data-action="install-bots"]'))))),
          run ? null : h("div", { class: "g-btns mv" }, ig.btn2("bots/skip", null, txt($('[data-action="skip-bots"]')), () => press($('[data-action="skip-bots"]'))), ig.btn2("bots/setup", "gear", L("Einrichtung", "Setup"), () => press($('.gate-foot [data-tab="setup"]'))))
        )
      );
    },
    hints: () => [["confirm", L("Auswählen", "Select")]],
  });

  // ------------------------------------------------------------------ setup: what is ready, and everything else the game keeps there

  const MARK = { ok: ["check", "g-up"], fail: ["close", "g-down"], warn: ["alert", "g-warn"], info: ["info", ""] };
  function setupItems() {
    const out = [];
    const page = $(".doc-page");
    if (!page) return out;
    const secs = $$(".doc-section", page);
    const checks = secs.find((s) => $(".doc-row", s));
    if (checks) {
      out.push({ line: txt($(".doc-section-title", checks)) });
      for (const r of $$(".doc-row", checks)) {
        const kind = Object.keys(MARK).find((k) => r.classList.contains(k)) || "info";
        out.push({ id: "c/" + txt($(".doc-label", r)), kind, title: txt($(".doc-label", r)), text: [txt($(".doc-detail", r))], buttons: $$("button", r) });
      }
      const where = $(".doc-platform", checks);
      if (where) out.push({ id: "where", kind: "info", title: txt($(".doc-platform-k", where)), text: $$(".doc-intro", where).map(txt), buttons: $$("button", where) });
      out.push({ line: t(L("Mehr", "More")) });
    }
    // help first, the credits last
    const rest = secs.filter((s) => s !== checks && !s.classList.contains("cred-section"));
    for (const s of [...rest, ...secs.filter((x) => x.classList.contains("cred-section"))]) {
      const credits = $$(".cred-row", s).map((r) => [txt($(".cred-title", r)), $$(".cred-name, .cred-text", r).map(txt).join(", ")]);
      out.push({ id: "s/" + txt($(".doc-section-title", s)), title: txt($(".doc-section-title", s)), text: credits.length ? [] : $$(".doc-intro, .cu-lang-head > span", s).map(txt), credits, buttons: $$("button", s).filter((b) => !b.classList.contains("cred-link")) });
    }
    return out;
  }
  ig.setupSig = () => JSON.stringify([txt($(".doc-page")).length, txt($(".doc-overall")), $$(".doc-page button").map((b) => txt(b) + b.disabled).join(), ($(".doc-page .doc-bar-fill") || { style: {} }).style.width, RLC.shell.mode]);
  ig.setupState = () => {
    const bad = $$(".doc-row.fail, .doc-row.warn").length;
    return bad ? t(bad === 1 ? L("1 Punkt offen", "1 thing to do") : L("{n} Punkte offen", "{n} things to do"), { n: bad }) : L("Alles bereit", "Everything is ready");
  };
  /** the list, what is selected in it and a running installation (also inside a career: p-system.js) */
  ig.setupList = () => {
    // the checks come a moment later than the rest: they are first then
    const items = setupItems();
    const ld = ig.listDetail({
      id: items.some((x) => x.kind) ? "setup" : "setup/wait",
      items,
      key: (x) => x.id || "line " + x.line,
      head: (x) => x.line,
      row: (x) => ({ title: x.title, side: x.kind ? h("span", { class: MARK[x.kind][1] }, ctx.icon(MARK[x.kind][0], 24)) : ctx.icon("chevron", 20) }),
      run: (x) => x.buttons.length === 1 && press(x.buttons[0]),
      detail: (x) =>
        ig.panel(
          x.title,
          x.text.filter(Boolean).map((s) => ig.line(s)),
          x.credits && x.credits.length ? h("div", { class: "g-scroll", "data-scroll": "credits" }, x.credits.map(([a, b]) => h("p", { class: "p-cred" }, h("small", null, a), b))) : null,
          x.buttons.length ? h("div", { class: "g-btns p-wrap" }, x.buttons.map((b, i) => ig.btn2(`setup/${x.id}/${i}`, null, txt(b), () => press(b)))) : null
        ),
    });
    return { list: ld.list, detail: ld.detail, run: progress() };
  };
  ig.screens.set("pre/setup", {
    shot: "settings",
    mid: 0.1,
    cls: "m p-setup",
    sig: () => ig.setupSig(),
    draw(el) {
      const { list, detail, run } = ig.setupList();
      el.append(
        ig.head(L("Einrichtung", "Setup"), ig.setupState(), () => ig.preBack(), L("Zurück", "Back")),
        h("div", { class: "g-left" }, ig.scroll("setup", list)),
        h("div", { class: "g-right" }, run, detail)
      );
    },
    back: () => ig.preBack(),
    hints: () => [["confirm", L("Auswählen", "Select")], ["back", L("Zurück", "Back")]],
  });
  safe(ig.sync, null);
};
