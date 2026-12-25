"use strict";

/**
 * The menu inside Rocket League, shared parts (ctx.ig): texts, the career's facts, the drawn button symbols, the key
 * hints, the camera and the list every menu is made of. Only there: in the hub's own window nothing of this runs.
 */
module.exports = function activate(ctx) {
  if (!document.documentElement.classList.contains("rlc-ingame")) return;
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = ctx.t;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const safe = (fn, d) => {
    try {
      const v = fn();
      return v == null ? d : v;
    } catch (e) {
      return d;
    }
  };
  const g = (name) => (ctx.game.has(name) ? ctx.game.get(name) : null);

  // ------------------------------------------------------------------ the career

  const career = () => {
    const s = ctx.game.snapshot() || {};
    return s.career && s.career.teams ? s.career : null;
  };
  /** the career has only just begun: nobody is "back" yet */
  const firstDay = () => { const c = career(); return !!c && !!c.startDate && c.currentDate === c.startDate; };
  const list = (x) => (Array.isArray(x) ? x : Object.values(x || {}));
  const team = (c, id) => safe(() => g("teamById")(id), null) || list(c.teams).find((x) => x && x.id === id) || {};
  const logo = (x) => (x && x.logo ? safe(() => g("logoSrc")(x.logo), "") : "");
  const date = (iso) => safe(() => g("fmtDate")(iso), iso || "");
  /** the event of a match; the RLCS 1v1 and 2v2, the World Cup and the hosted ones are no events of the league's list */
  const eventOf = (/** @type {any} */ f) => safe(() => g("eventById")(f.eventId).name, "") || safe(() => g("compOf")(f).name, "") || (f.rlcEvent && f.rlcEvent.name) || "";
  /** @type {any} */
  let known = null;
  /** who the player is, their club, date, money and next match */
  function facts() {
    const c = career();
    if (!c) return null;
    // (the hub's loading screens have no top bar to read it from: as it was then)
    const who = c.userPlayerId + "|" + c.userTeamId;
    const id = safe(() => RLC.career.ident(), null) || (known && known.who === who ? known.id : {});
    if (id.name) known = { who, id };
    const mine = team(c, c.userTeamId);
    // the player's own 1v1 or 2v2 has a side of its own next to the club
    const sides = new Set([c.userTeamId, ...list(c.duels && c.duels.sides).filter((x) => x && x.entry).map((x) => x.id)]);
    const next = list(c.fixtures)
      .filter((f) => f && !f.played && (sides.has(f.homeId) || sides.has(f.awayId)) && !(ctx.ig.theirs && ctx.ig.theirs(f, c)))
      .sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    const other = next ? team(c, sides.has(next.homeId) ? next.awayId : next.homeId) : null;
    const days = next ? Math.max(0, Math.round((Date.parse(next.date) - Date.parse(c.currentDate)) / 864e5)) : null;
    return {
      name: id.name || "",
      ovr: id.ovr || "",
      club: id.club || mine.name || "",
      tag: mine.tag || mine.abbrev || mine.short || mine.name || "",
      crest: id.logo || logo(mine),
      avatar: c.profile && typeof c.profile.avatar === "string" ? c.profile.avatar : "",
      player: c.mode === "player",
      date: date(c.currentDate),
      season: c.season || 1,
      money: c.mode === "player" ? c.wallet && c.wallet.balance : mine.budget,
      next: next ? { date: date(next.date), days, event: eventOf(next), name: other.name || "", tag: other.tag || other.abbrev || other.short || other.name || "", logo: logo(other) } : null,
    };
  }
  /** "today", "tomorrow", "in 4 days" */
  const when = (n) => (n == null ? "" : n <= 0 ? t(L("Heute", "Today")) : n === 1 ? t(L("Morgen", "Tomorrow")) : t(L("In {n} Tagen", "In {n} days"), { n }));

  /** the emblem of a rank ("gold-2", "supersonic-legend") */
  const rank = (name) => safe(() => ctx.ui.asset(`ranks/rl/${name}.png`), "");

  /** one of the game's own actions, as if its button was pressed (it listens for data-action on the whole page) */
  function act(data) {
    const app = $("#app");
    if (!app) return;
    const b = document.createElement("button");
    b.style.display = "none";
    Object.assign(b.dataset, data);
    app.append(b);
    try {
      b.click();
    } finally {
      b.remove();
    }
  }
  const press = (sel) => {
    const b = $(sel);
    if (b) b.click();
    else ctx.log.warn("not there: " + sel);
    return !!b;
  };

  // ------------------------------------------------------------------ the buttons, drawn

  const svg = (body, w, h2) => `<svg viewBox="0 0 ${w} ${h2}" width="${w}" height="${h2}" aria-hidden="true">${body}</svg>`;
  const PS = {
    confirm: ["#8fbcff", '<path d="M12.5 12.5 21.5 21.5M21.5 12.5 12.5 21.5"/>'],
    back: ["#ff8494", '<circle cx="17" cy="17" r="5.6"/>'],
    aux: ["#f3a9e0", '<rect x="12" y="12" width="10" height="10" rx=".6"/>'],
    aux2: ["#66e6bd", '<path d="M17 10.8 22.8 21H11.2Z"/>'],
  };
  const XB = { confirm: ["A", "#7ddc5a"], back: ["B", "#ff6b62"], aux: ["X", "#5fb2ff"], aux2: ["Y", "#ffcb4d"] };
  const face = (ring, inner) => svg(`<circle cx="17" cy="18.4" r="15" fill="rgba(2,5,16,.55)"/><circle cx="17" cy="17" r="15" fill="#18233f"/><path d="M4 12.5A14 14 0 0 1 30 12.5" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="1.2"/><circle cx="17" cy="17" r="15" fill="none" stroke="${ring}" stroke-opacity=".55" stroke-width="1.4"/>${inner}`, 34, 35);
  const label = (x, y, s, size) => `<text x="${x}" y="${y}" text-anchor="middle" font-family="Bahnschrift, Segoe UI, sans-serif" font-weight="700" font-size="${size || 14}" fill="#f4f8ff">${s}</text>`;
  const bumper = (s, left) =>
    svg(`<path d="${left ? "M3 26V14C3 7 8 4 15 4h22a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" : "M41 26V14c0-7-5-10-12-10H7a4 4 0 0 0-4 4v18a4 4 0 0 0 4 4h30a4 4 0 0 0 4-4Z"}" fill="#18233f" stroke="rgba(180,205,245,.5)" stroke-width="1.4"/>${label(22, 22, s)}`, 44, 34);
  const trigger = (s, left) =>
    svg(`<path d="${left ? "M4 34V17C4 7 10 2 19 2h9a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z" : "M36 34V17C36 7 30 2 21 2h-9a4 4 0 0 0-4 4v28a4 4 0 0 0 4 4h20a4 4 0 0 0 4-4Z"}" fill="#18233f" stroke="rgba(180,205,245,.55)" stroke-width="1.4"/>${label(left ? 18 : 22, 26, s)}`, 40, 40);
  const cap = (s) => {
    const w = Math.max(34, 18 + s.length * 9.4);
    return svg(`<rect x="1" y="3" width="${w - 2}" height="31" rx="6" fill="#060b1a"/><rect x="1" y="1" width="${w - 2}" height="29" rx="6" fill="#22315a" stroke="rgba(190,212,250,.5)" stroke-width="1.2"/><rect x="4" y="3" width="${w - 8}" height="22" rx="4" fill="#2c3e6e"/>${label(w / 2, 19, s, 14)}`, Math.round(w), 35);
  };
  const KB = { confirm: ["Enter"], back: ["Esc"], aux: [t(L("Leer", "Space"))], aux2: ["Tab"], menuL: ["Q"], menuR: ["E"], pages: ["1", "3"], options: ["F10"], move: ["↑", "↓"], turn: [t(L("Maus", "Mouse"))] };
  /** the symbols of an action on what the player holds now (PlayStation, Xbox, keyboard) @returns {HTMLElement[]} */
  function keys(action) {
    const mode = RLC.shell.mode;
    let out;
    if (mode === "keyboard") out = (KB[action] || ["?"]).map(cap);
    else {
      const xb = mode === "xbox";
      if (PS[action]) out = xb ? [face(XB[action][1], `<text x="17" y="22.6" text-anchor="middle" font-family="Bahnschrift, Segoe UI" font-weight="700" font-size="16" fill="${XB[action][1]}">${XB[action][0]}</text>`)] : [face(PS[action][0], `<g fill="none" stroke="${PS[action][0]}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${PS[action][1]}</g>`)];
      else if (action === "menuL") out = [trigger(xb ? "LT" : "L2", true)];
      else if (action === "menuR") out = [trigger(xb ? "RT" : "R2", false)];
      else if (action === "pages") out = [bumper(xb ? "LB" : "L1", true), bumper(xb ? "RB" : "R1", false)];
      else if (action === "options") out = [face("#b9cbea", '<path d="M11.5 13h11M11.5 17h11M11.5 21h11" stroke="#f4f8ff" stroke-width="2" stroke-linecap="round"/>')];
      else if (action === "move") out = [face("#b9cbea", '<path d="M14.6 9.5h4.8v5.1h5.1v4.8h-5.1v5.1h-4.8v-5.1H9.5v-4.8h5.1z" fill="#f4f8ff"/>')];
      else out = [face("#b9cbea", '<circle cx="17" cy="17" r="8" fill="#2c3e6e" stroke="#f4f8ff" stroke-width="1.6"/>' + label(17, 21.5, "R", 11.5))];
    }
    return out.map((s) => {
      const el = h("span", { class: "ig-key" });
      el.innerHTML = s;
      return el;
    });
  }
  /** a key hint: the symbol and what it does; a click does it too */
  const hint = (action, text, run, extra) => h("button", { class: ["ig-hint rlc-no-focus", extra], tabindex: "-1", onclick: run || null }, keys(action), h("span", null, typeof text === "string" ? text : t(text)));

  // ------------------------------------------------------------------ the camera and the car (scene.js names the shots)

  let shotNow = "";
  /** another place of the arena (a short blink, the car stands there; in: it drives in); the same one again does nothing */
  function shot(name, extra) {
    const key = name + JSON.stringify(extra || 0);
    if (key === shotNow) return;
    shotNow = key;
    // "": forget where the camera is, the next screen flies again
    if (!name) return;
    ctx.invoke("shot", { name, ...(extra || {}) }).catch(() => {});
  }
  /** "go": the car drives off with its boost and drives in at the next shot; "boost": its boost burns while it stands (the garage) */
  const car = (what) => ctx.invoke("car", { what }).catch(() => {});

  // ------------------------------------------------------------------ the list every menu is made of

  /**
   * A menu list: one column of entries with one light that slides to the selected one.
   * @param {{ id: string, title: any, sub?: any, badge?: any, hero?: boolean, icon?: string, body?: () => any, run: () => void, quiet?: boolean, on?: boolean }[]} items
   */
  function menuList(items, o) {
    const opt = o || {};
    const light = h("i", { class: "ig-light", "aria-hidden": "true" });
    const el = h("div", { class: ["ig-list", opt.cls] }, light);
    const rows = items.map((it, i) =>
      h(
        "button",
        {
          class: ["ig-item", it.hero && "lead", it.quiet && "quiet", it.noted && "noted", it.body && "rich"],
          style: { "--i": i },
          "data-focus-key": `ig/${opt.id || "menu"}/${it.id}`,
          "data-focus-default": it.on ? "1" : null,
          onclick: () => it.run(),
          onmouseenter: () => ctx.input.pointer && pick(i),
        },
        it.icon ? ctx.icon(it.icon, it.hero ? 34 : 24) : null,
        h("span", { class: "ig-item-t" }, h("b", null, typeof it.title === "string" ? it.title : t(it.title)), it.sub ? h("small", null, h("span", null, typeof it.sub === "string" ? it.sub : t(it.sub))) : null),
        it.tag ? h("em", null, it.tag) : null,
        it.badge ? h("em", { class: "n" }, it.badge === "dot" ? "" : it.badge > 99 ? "99+" : String(it.badge)) : null,
        it.body ? it.body() : null
      )
    );
    el.append(...rows);
    let at = -1;
    function place() {
      const r = rows[at];
      if (!r || !r.isConnected) return;
      light.style.transform = `translateY(${r.offsetTop}px)`;
      light.style.height = r.offsetHeight + "px";
    }
    function pick(i) {
      if (i === at) return;
      at = i;
      rows.forEach((r, k) => r.classList.toggle("on", k === i));
      place();
      if (opt.onPick) opt.onPick(items[i], i);
    }
    el.addEventListener("focusin", (e) => {
      const i = rows.findIndex((r) => r.contains(/** @type {Node} */ (e.target)));
      if (i >= 0) pick(i);
    });
    // the rows grow while their line opens: the light goes along
    const ro = new ResizeObserver(place);
    rows.forEach((r) => ro.observe(r));
    const start = Math.max(0, items.findIndex((x) => x.on));
    requestAnimationFrame(() => {
      light.style.transition = "none";
      if (at < 0) pick(start);
      place();
      requestAnimationFrame(() => (light.style.transition = ""));
    });
    return el;
  }

  /** a team's crest, or its initials */
  const crest = (src, name) => h("span", { class: "ig-crest" }, src ? h("img", { src, alt: "" }) : h("b", null, String(name || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase()));

  // the layer everything of this menu is drawn in: over the pages, under the game's own dialogs
  const root = h("div", { id: "ig" });
  document.body.append(root);
  // pages of this plugin inside the core's frame (settings, Ranked) get the same styles as this layer
  ctx.ig = { h, L, t, $, $$, safe, g, career, firstDay, team, logo, list, date, facts, when, rank, act, press, keys, hint, shot, car, menuList, crest, root, on: new Set() };
  /** "Season 3"; a career through the recorded RLCS says its season's own name ("2021/22") */
  ctx.ig.seasonName = (/** @type {any} */ n) => (window.RLC && RLC.historical && RLC.historical.label(n)) || t(L("Saison {n}", "Season {n}"), { n });
  Object.defineProperty(ctx.ig, "lite", { get: () => document.documentElement.classList.contains("rlc-lite") });
};
