"use strict";

/**
 * The team's pages: squad, training, staff, academy, transfers. The numbers and the steps are the game's own (its
 * snapshot, window.hub) or come from the plugin the hub's page belongs to; only the picture is made here.
 */
/**
 * How a club takes it when more is asked for a player: the game's own rule (counterOfferIn), which differs with the
 * realism of the career. Nobody pays more than the club has.
 * @param {number} ask @param {number} bid @param {number} budget what the club has @param {boolean} real
 * @returns {"good"|"fair"|"slim"|"none"}
 */
const askChance = (ask, bid, budget, real) => {
  const f = ask / bid;
  if (!(ask <= budget)) return "none";
  if (real) return f <= 1.05 ? "good" : f <= 1.15 ? "fair" : f <= 1.3 ? "slim" : "none";
  return f <= 1.3 ? "good" : f <= 1.35 ? "fair" : f <= 1.4 ? "slim" : "none";
};
/** the most that still has a good chance @param {number} bid @param {number} budget @param {boolean} real */
const askGood = (bid, budget, real) => Math.floor(Math.min(bid * (real ? 1.05 : 1.3), budget));

module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe } = ig;

  // ------------------------------------------------------------------ helpers

  const snap = () => ctx.game.snapshot() || {};
  const g = (name, ...a) => safe(() => ctx.game.get(name)(...a), null);
  const money = (v) => ctx.ui.money(Number(v) || 0, { full: true });
  const perWeek = (v) => t(L("{m} / Woche", "{m} / week"), { m: money(v) });
  /** a padlock, drawn like the other icons (the core has none) */
  const lock = () => {
    const box = h("span", { class: "pt-lock" });
    box.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
    return box;
  };
  const day = (iso) => (iso ? g("fmtDateShort", iso) || iso : "");
  const num = (v) => (Number(v) || 0).toLocaleString(t(L("de-DE", "en-US")));
  const signed = (v, digits) => {
    const n = Number(v) || 0;
    const s = digits ? n.toFixed(digits) : String(Math.round(n));
    return Number(s) > 0 ? "+" + s : Number(s) === 0 ? "0" : s.replace("-", "−");
  };
  const n1 = (n, de1, deN, en1, enN) => t(n === 1 ? L(de1, en1) : L(deN, enN), { n: num(n) });
  const seasons = (n) => n1(n, "{n} Saison", "{n} Saisons", "{n} season", "{n} seasons");
  const inDays = (n) => (n <= 0 ? t(L("heute", "today")) : n1(n, "in {n} Tag", "in {n} Tagen", "in {n} day", "in {n} days"));
  /** the game's texts come as HTML ("&middot;"); here only their words count */
  const plain = (html) => {
    const d = document.createElement("div");
    d.innerHTML = String(html == null ? "" : html);
    return (d.textContent || "").trim();
  };
  const html = (code, cls) => {
    const d = h("div", { class: cls || "" });
    d.innerHTML = String(code || "");
    return d;
  };
  const isPlayer = () => (ig.career() || {}).mode === "player";
  const go = (id) => ig.openPage(id);
  const ask = (title, text, yes, kind) =>
    ctx.ui.choice({
      title,
      text,
      options: [
        { label: yes, value: true, kind: kind || "primary" },
        { label: L("Abbrechen", "Cancel"), value: false },
      ],
    });

  /** a call of the game's own window.hub: it answers with the whole new state */
  async function hub(name, ...args) {
    const r = await window.hub[name](...args);
    if (!r || r.ok === false) throw new Error((r && r.error && plain(r.error)) || t(L("Das ging nicht", "That did not work")));
    if (r.career) {
      ctx.game.set("S", r);
      safe(() => ctx.game.render(), 0);
    }
    return r;
  }
  /** after a plugin changed the career on its own: the game's window asks for the state again */
  const fresh = async () => {
    const r = await window.hub.getState();
    if (r && r.career) {
      ctx.game.set("S", r);
      safe(() => ctx.game.render(), 0);
    }
  };

  /** pages inside pages, more than one deep: Back goes up one step, not out. x.up is where it came from */
  let visited = "";
  RLC.shell.onChange(() => {
    const tab = safe(() => RLC.shell.activeTab().id, "");
    if (tab !== visited) visited = "-";
  });
  /**
   * Left and right only find what lies in the same row. A list on the left and its buttons on the right rarely do,
   * so from anywhere in one column the other one can be reached: right to its first button, left back to the line chosen.
   */
  const cross = (a) => {
    if (a !== "left" && a !== "right") return false;
    const el = ctx.focus.current;
    const here = el && el.closest(a === "right" ? "#ig .g-left" : "#ig .g-right");
    if (!here) return false;
    const side = here.parentElement.querySelector(a === "right" ? ".g-right" : ".g-left");
    const free = (box) => (box ? [...box.querySelectorAll("button:not([disabled]), input:not([disabled])")].filter((x) => x.offsetParent) : []);
    const r = el.getBoundingClientRect();
    const beside = free(here).some((x) => {
      const q = x.getBoundingClientRect();
      return q.top < r.bottom && q.bottom > r.top && (a === "right" ? q.left >= r.right - 4 : q.right <= r.left + 4);
    });
    const ok = free(side);
    const to = !beside && ((a === "left" && ok.find((x) => x.classList.contains("on"))) || null);
    if (!to && ctx.focus.move(a)) return true;
    const next = to || ok[0];
    if (next) ctx.focus.mark(next, true);
    return true;
  };
  const deep = (page) => {
    let cur = null;
    let start = true;
    let seen = "";
    Object.defineProperty(page, "sub", { get: () => cur, set: (x) => (cur = x === null && cur && cur.up ? cur.up : x) });
    page.into = (x) => page.open({ ...x, up: cur });
    page.out = () => page.open(cur && cur.up ? cur.up : null);
    // opened again from the menu: from its start, not where it was left (a question on top does not count as leaving)
    const s = ig.screens.get("tab/" + page.id);
    const { draw, action } = s;
    s.action = (a, source) => (action && action(a, source)) || cross(a);
    s.draw = (el) => {
      if (!el.classList.contains("still")) {
        if (visited && visited !== page.id) cur = null;
        visited = page.id;
        start = true;
      }
      draw(el);
      // a new page or part begins on what matters there, not on whatever is nearest to the last selection
      const at = JSON.stringify([page.part, cur && [cur.kind, cur.pid, cur.role, cur.id]]);
      const fresh = start;
      if (page.v != null && (start || at !== seen) && !ctx.input.pointer)
        requestAnimationFrame(() => {
          const first = el.isConnected && !el.classList.contains("out") && ig.startOf(el, seen !== "" && !fresh);
          if (first) ctx.focus.mark(first, true, true);
        });
      if (page.v != null) (start = false), (seen = at);
    };
    return page;
  };

  // what is selected: left / right on it changes its value
  const steps = new WeakMap();
  const stepping = (a) => {
    if (a !== "left" && a !== "right") return false;
    const el = [ctx.focus.current, document.activeElement].find((x) => x && steps.has(x));
    const f = el && steps.get(el);
    if (!f) return false;
    f(a === "right" ? 1 : -1);
    return true;
  };
  /** a line whose value is changed with left and right @param {{ key: string, title: any, sub?: any, value: any, step: (n: number) => void, first?: boolean, i?: number, run?: () => void, cls?: string }} o */
  const stepRow = (o) => {
    const arrow = (n) => h("i", { class: n < 0 ? "l" : "", onclick: (e) => (e.stopPropagation(), o.step(n)) });
    const el = ig.row({ key: o.key, title: o.title, sub: o.sub, first: o.first, i: o.i, cls: "pt-step " + (o.cls || ""), run: o.run || (() => o.step(1)), side: h("span", { class: "s-pick" }, arrow(-1), h("b", null, ig.text(o.value)), arrow(1)) });
    steps.set(el, o.step);
    return el;
  };
  const swap = (list, at, n) => list[(list.indexOf(at) + n + list.length) % list.length];

  /**
   * Buttons of any shape, and a panel that follows the selected one (ig.listDetail with its own shapes).
   * node(x, i, extra) makes the button from extra (its key, its press, whether it comes first).
   */
  const last = new Map();
  const follow = (o) => {
    const box = h("div", { class: "g-detail" });
    let at = Math.max(0, o.items.findIndex((x) => String(o.key(x)) === last.get(o.id)));
    const nodes = [];
    const show = (i) => {
      const x = o.items[i];
      if (x == null) return;
      at = i;
      last.set(o.id, String(o.key(x)));
      nodes.forEach((n, k) => n.classList.toggle("on", k === i));
      box.replaceChildren(...[o.detail(x)].flat(4).filter((n) => n != null && n !== false));
      if (o.onPick) o.onPick(x);
    };
    o.items.forEach((x, i) => {
      const n = o.node(x, i, { key: `${o.id}/${o.key(x)}`, first: i === at, run: () => (at === i || !ctx.input.pointer ? o.run && o.run(x) : show(i)) });
      n.addEventListener("focus", () => show(i));
      n.addEventListener("mouseenter", () => ctx.input.pointer && show(i));
      nodes.push(n);
    });
    if (o.items.length) show(at);
    return { nodes, detail: box, at: () => o.items[at] };
  };
  const button = (cls, extra, ...nodes) => h("button", { class: cls, "data-focus-key": extra.key, "data-focus-default": extra.first ? "1" : null, onclick: extra.run, disabled: extra.off ? true : null, style: { "--i": extra.i || 0 } }, nodes);
  /** the buttons of a panel, under each other */
  const acts = (...list) => {
    const l = list.flat().filter(Boolean);
    return l.length ? h("div", { class: "pt-acts" }, l.map((x) => h("button", { class: ["pt-act", x.main && "main", x.bad && "bad"], "data-focus-key": x.key, "data-focus-default": x.first ? "1" : null, disabled: x.off ? true : null, onclick: x.run }, x.icon ? ctx.icon(x.icon, 22) : null, h("span", null, ig.text(x.title), x.sub ? h("small", null, ig.text(x.sub)) : null)))) : null;
  };
  /** the bar at the bottom, drawn again when the selection changes */
  const barNow = (b) => {
    const old = document.querySelector("#ig .ig-screen:not(.out) .g-bar");
    if (!old) return;
    const had = document.activeElement && old.contains(document.activeElement);
    if (had) return;
    const n = ig.bar(b.say || [], b.cta);
    for (const x of b.more || []) n.insertBefore(x, n.lastChild);
    n.style.animation = "none";
    old.replaceWith(n);
  };
  const say = (label, value) => [ig.text(label) + " ", h("strong", null, ig.text(value))];
  const flag = (nation, bare) => {
    const src = nation && (snap().flags || {})[nation];
    return nation ? h("span", { class: "pt-nat" }, src ? h("img", { src: "flags/" + encodeURI(src), alt: "" }) : null, bare && src ? null : g("nationText", nation) || nation) : null;
  };
  const dots = (...list) => {
    const l = list.flat().filter((x) => x != null && x !== "" && x !== false);
    return l.flatMap((x, i) => (i ? [" · ", x] : [x]));
  };
  const note = (x) => ig.panel(null, ig.line(x));
  const chip = (x, cls) => h("span", { class: ["pt-chip", cls] }, ig.text(x));

  // ------------------------------------------------------------------ players

  const byId = (id) => g("playerById", id);
  const viewOf = (id) => g("viewOf", id) || {};
  /** the photo of a player, or null: { url, pos } */
  const picture = (id) => {
    const p = byId(id);
    if (!p) return null;
    const d = document.createElement("template");
    d.innerHTML = String(g("faceHtml", p.name, id, "") || "");
    const img = d.content.querySelector("img");
    if (img && img.getAttribute("src")) return { url: img.getAttribute("src"), pos: img.style.objectPosition || "50% 30%" };
    const own = p.isUser && ((ig.career() || {}).profile || {}).avatar;
    return own ? { url: own, pos: "50% 30%" } : null;
  };
  const initials = (name) => String(name || "?").replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
  const face = (id, cls) => {
    const pic = picture(id);
    const p = byId(id) || {};
    return pic ? h("span", { class: ["ig-photo", cls], style: { backgroundImage: `url("${pic.url}")`, backgroundPosition: pic.pos } }) : h("span", { class: ["ig-photo pt-noface", cls] }, h("b", null, initials(p.name)));
  };
  const known = (id) => {
    const p = byId(id) || {};
    const v = viewOf(id);
    return v.ratingKnown || (p.isUser && isPlayer());
  };
  const ratingOf = (id) => {
    const v = viewOf(id);
    const p = byId(id) || {};
    return known(id) ? String(v.rating || p.rating) : p.isUser ? "–" : v.est ? `${v.est.ratingLo}–${v.est.ratingHi}` : "?";
  };
  const span = (a, b) => (a == null ? "?" : a === b || b == null ? String(a) : `${a}–${b}`);
  const potOf = (id) => {
    const v = viewOf(id);
    return v.potKnown ? span(v.potLo, v.potHi) : v.est ? span(v.est.potLo, v.est.potHi) : "?";
  };
  const teamName = (p) => (p.teamId >= 0 ? (ig.team(ig.career(), p.teamId) || {}).name || "" : t(L("Vereinslos", "Free agent")));
  const teamCrest = (id) => {
    const x = id >= 0 ? ig.team(ig.career(), id) : null;
    return x ? ig.crest(ig.logo(x), x.name) : null;
  };
  const moraleOf = (id) => (snap().morale || {})[id] || null;
  const cardOf = (id) => safe(() => RLC.squadCards.data(id), null) || {};
  const mine = () => ig.team(ig.career(), ig.career().userTeamId);
  const styles = (id) => plain(g("playstylesHtml", id) || "");
  const isImport = (id) => {
    const s = snap();
    const p = byId(id) || {};
    return !!(s.residency && (s.homes || {})[id] && s.homes[id] !== s.residency.region && !p.isUser);
  };
  /** the import place is taken by somebody else */
  const importFull = (id) => {
    const s = snap();
    const p = byId(id) || {};
    return p.teamId !== ig.career().userTeamId && isImport(id) && s.residency.imports.filter((x) => x !== id).length >= s.residency.max;
  };
  /** the game's own words in the player's language */
  const own = (x) => (x ? g("tl", x) || x : "");
  const region = (id) => own(g("regionName", id) || id);
  const windowOpen = () => !!safe(() => snap().econ.window.open, false);

  /** what stands out about somebody: one to three short words */
  const marks = (id, table) => {
    const p = byId(id) || {};
    const v = viewOf(id);
    const st = (snap().transferState || {})[id];
    const m = moraleOf(id);
    return [
      v.absent && chip(L(`Fehlt ${v.absenceDaysLeft} T.`, `Out ${v.absenceDaysLeft} d`), "bad"),
      st === "leaving" && chip(L("Geht", "Leaving"), "bad"),
      !isPlayer() && st === "bid" && chip(L("Angebot da", "Bid received"), "warm"),
      !isPlayer() && !st && p.transferListed && chip(L("Zum Verkauf", "Listed"), "warm"),
      !isPlayer() && m && m.refusing && chip(L("Verweigert", "Refusing"), "bad"),
      !isPlayer() && m && !m.refusing && m.wantsOut && chip(L("Will weg", "Wants out"), "bad"),
      !table && !isPlayer() && !p.isUser && p.teamId === (ig.career() || {}).userTeamId && p.contractSeasons <= 1 && chip(L("Vertrag endet", "Contract ending"), "warm"),
      isImport(id) && p.teamId === (ig.career() || {}).userTeamId && chip("Import"),
    ].filter(Boolean);
  };
  const totals = (p) => (k) => ((p.career || {})[k] || 0) + ((p.season || {})[k] || 0);
  /** name, face and the facts of somebody, as the top of a panel */
  const who = (id, extra) => {
    const p = byId(id) || {};
    const mineId = (ig.career() || {}).userTeamId;
    const away = p.teamId >= 0 && p.teamId !== mineId;
    return h(
      "div",
      { class: "pt-who" },
      face(id),
      h("div", null, h("b", null, p.name, p.isUser ? chip(L("Du", "You"), "me") : null), h("span", null, dots(p.teamId === mineId ? null : teamName(p), n1(p.age, "{n} Jahre", "{n} Jahre", "{n} years", "{n} years"), flag(g("nationOf", id) || p.nation, away || String(g("nationText", g("nationOf", id) || p.nation)).length > (p.teamId === mineId ? 18 : 12)))), extra ? h("span", null, extra) : null),
      h("div", { class: "pt-ovr" }, h("b", { class: ratingOf(id).length > 3 ? "s" : "" }, ratingOf(id)), h("small", null, t(L("Rating", "Rating"))))
    );
  };
  /** the panel of a member of the squad: how good, how he feels, how he plays */
  function about(id, ids, more) {
    const p = byId(id) || {};
    const d = cardOf(id);
    const v = viewOf(id);
    const s = p.season || {};
    const pairs = safe(() => RLC.squadCards.view().pairs, null) || {};
    const chem = (ids || []).filter((x) => x !== id).map((x) => [x, pairs[`${Math.min(x, id)}-${Math.max(x, id)}`]]).filter((x) => typeof x[1] === "number");
    const m = moraleOf(id);
    const moods = d.morale != null ? d.morale : typeof p.morale === "number" ? p.morale : null;
    return [
      h(
        "div",
        { class: "g-panel g-glass" },
        who(id, styles(id)),
        v.absent ? h("p", { class: "pt-out" }, t(L("Fehlt wegen {r} bis {d}", "Out with {r} until {d}"), { r: v.absenceReason, d: v.absenceUntil })) : null,
        h("div", { class: "pt-two" }, moods != null ? ig.meter(L("Moral", "Morale"), moods / 100, d.moraleLabel || (m && m.label) || "") : null, d.cond ? ig.meter(L("Fitness", "Fitness"), (d.cond.fitness || 0) / 100, Math.round(d.cond.fitness || 0) + " %") : null),
        h("div", { class: "pt-line4" }, [[L("Form", "Form"), signed(d.form != null ? d.form : p.form, 1)], [L("Spiele", "Matches"), num(s.games)], [L("Tore", "Goals"), num(s.goals)], [L("Vorlagen", "Assists"), num(s.assists)], ["MVP", num(s.mvps)]].map(([a, b]) => h("div", null, h("b", null, b), h("small", null, ig.text(a)))))
      ),
      chem.length ? h("div", { class: "g-panel g-glass pt-chem" }, h("span", { class: "g-k" }, t(L("Chemie", "Chemistry"))), h("div", { class: "pt-pairs" }, chem.slice(0, 3).map(([x, c]) => h("div", { class: c > 0 ? "good" : c < 0 ? "bad" : "" }, face(x), h("span", null, h("b", null, signed(c)), h("small", null, (byId(x) || {}).name)))))) : null,
      more || null,
    ];
  }

  // -- the profile of one player: everything known, everything one can do. Used by the squad and the transfers

  const matchesOf = (p) => {
    const c = ig.career();
    const club = p.teamId;
    if (!(club >= 0)) return [];
    return ig
      .list(c.fixtures)
      .filter((f) => f && f.played && (f.homeId === club || f.awayId === club))
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .slice(0, 14)
      .map((f) => {
        const home = f.homeId === club;
        const us = home ? f.homeGoals : f.awayGoals;
        const them = home ? f.awayGoals : f.homeGoals;
        const other = ig.team(c, home ? f.awayId : f.homeId) || {};
        return { f, won: us > them, score: `${us}–${them}`, other, goals: (f.scorerIds || []).filter((x) => x === p.id).length, assists: (f.assistIds || []).filter((x) => x === p.id).length, mvp: f.mvpId === p.id };
      });
  };
  /** the squad voice and the own pictures listen for their own buttons anywhere on the page */
  const pressed = (data) => {
    const b = document.createElement("button");
    b.style.display = "none";
    Object.assign(b.dataset, data);
    const box = h("div", { class: "sv-pp" }, b);
    document.body.append(box);
    b.click();
    setTimeout(() => box.remove(), 50);
  };
  const plugin = (id) => safe(() => snap().rlcCore.plugins[id], null) || null;

  function profile(page, sub) {
    const id = sub.pid;
    const p = byId(id);
    if (!p) return { left: { nodes: ig.empty("user", L("Nicht mehr da", "Not here any more")) } };
    const v = viewOf(id);
    const c = ig.career();
    const s = p.season || {};
    const all = totals(p);
    const ours = p.teamId === c.userTeamId;
    const boss = !isPlayer() && !sub.nation;
    const voice = plugin("squad-voice");
    const mate = voice && voice.on && (voice.mates || []).find((m) => m.id === id);
    const why = (voice && voice.why) || {};
    const full = importFull(id);
    const bid = boss && g("activeOfferFor", id);
    const scout = snap().scouting || {};
    const free = p.teamId === -1;
    const say1 = (kind, title) => ({ key: "pl/" + kind, icon: "chat", title, sub: why[kind] || null, off: !!why[kind], run: () => (pressed({ sv: kind, svId: String(id) }), setTimeout(page.draw, 600)) });
    const list = [
      boss && ours && !p.isUser && p.contractSeasons <= 1 && { key: "pl/renew", main: true, icon: "edit", title: L("Vertrag verlängern", "Renew contract"), off: !!talkOf(id), sub: talkOf(id) ? L("Er überlegt noch", "He is still thinking") : null, run: () => talk(page, "renew", id, id) },
      boss && ours && !p.isUser && { key: "pl/list", icon: "coin", title: p.transferListed ? L("Nicht mehr verkaufen", "Take off the transfer list") : L("Zum Verkauf stellen", "Put up for sale"), run: () => page.do(() => hub("setTransferListed", id, !p.transferListed)) },
      boss && !ours && !free && !p.isUser && { key: "pl/bid", main: true, icon: "coin", title: agreed(bid) ? L("Verhandeln", "Negotiate") : bid ? L("Angebot läuft", "Bid is out") : L("Angebot machen", "Make a bid"), off: agreed(bid) ? false : !!talkOf(id) || !!bid || !windowOpen() || full, sub: agreed(bid) ? L("Ablöse vereinbart", "Fee agreed") : talkOf(id) ? L("Er überlegt noch", "He is still thinking") : full ? L("Dein Importplatz ist belegt", "Your import place is taken") : !windowOpen() ? L("Transferfenster geschlossen", "Transfer window closed") : null, run: () => (agreed(bid) ? talk(page, "buy", bid.id, id) : page.into({ kind: "bid", pid: id, amount: null })) },
      boss && free && !p.isUser && { key: "pl/sign", main: true, icon: "edit", title: L("Verpflichten", "Sign"), off: !windowOpen() || full || !!talkOf(id), sub: talkOf(id) ? L("Er überlegt noch", "He is still thinking") : full ? L("Dein Importplatz ist belegt", "Your import place is taken") : !windowOpen() ? L("Transferfenster geschlossen", "Transfer window closed") : null, run: () => talk(page, "free", id, id) },
      boss && !ours && !p.isUser && !v.potKnown && scoutAct(page, id, "pl"),
      mate && (mate.starter ? say1("bench", L("Auf die Bank vorschlagen", "Suggest benching")) : say1("start", L("Für die Startformation vorschlagen", "Suggest to start"))),
      mate && say1("release", L("Abgang vorschlagen", "Suggest letting go")),
      voice && voice.on && !mate && !p.isUser && !ours && say1("sign", L("Der Org vorschlagen", "Suggest to the org")),
      ctx.game.has("photoOf") && plugin("player-photos") !== null && !p.isUser && { key: "pl/photo", icon: "user", title: L("Eigenes Bild wählen", "Choose own picture"), run: () => pressed({ ppPhoto: "pick", pid: String(id) }) },
      ig.past && ig.past.on() && { key: "pl/past", icon: "calendar", title: ig.past.title, sub: L("Saisons, Clubs, Titel", "Seasons, clubs, titles"), run: () => page.into({ kind: "past", pid: id }) },
      safe(() => plugin("player-photos").own[id], null) && { key: "pl/photo0", icon: "trash", title: L("Eigenes Bild entfernen", "Remove own picture"), run: () => pressed({ ppPhoto: "clear", pid: String(id) }) },
      ig.editPlayer && RLC.editor && RLC.editor.on() && { key: "pl/edit", icon: "edit", title: L("Im Editor ändern", "Change in the editor"), run: () => ig.editPlayer(id) },
    ].filter(Boolean);
    const m = matchesOf(p);
    const cups = (p.awards || []).filter((a) => a.kind === "mvp");
    const home = (snap().homes || {})[id];
    const fame = html(g("fameNotesHtml", id));
    const fameRows = [...fame.querySelectorAll(".fame-note")].map((li) => [own(plain(li.querySelector(".fame-label").innerHTML)), own(plain(li.querySelector(".fame-tier").innerHTML))]);
    const followers = (snap().fame || {})[id];
    return {
      title: p.name,
      sub: [teamName(p), styles(id)].filter(Boolean).join(" · "),
      left: {
        nodes: ig.scroll(
          "player" + id,
          h("div", { class: "g-panel g-glass mv" }, who(id), v.absent ? h("p", { class: "pt-out" }, t(L("Fehlt wegen {r} bis {d}", "Out with {r} until {d}"), { r: v.absenceReason, d: v.absenceUntil })) : null, h("div", { class: "pt-line4" }, [[L("Potenzial", "Potential"), v.isUser ? "–" : potOf(id)], [L("Vertrag", "Contract"), free ? "–" : p.isUser && !isPlayer() ? "–" : seasons(p.contractSeasons)], boss || p.isUser ? [L("Gehalt / Woche", "Wage / week"), money(p.wage)] : null, known(id) && !v.isUser ? [L("Wert", "Value"), money(v.value || g("valueOf", id))] : null].filter(Boolean).map(([a, b]) => h("div", null, h("b", null, b), h("small", null, ig.text(a)))))),
          list.length ? acts(list.map((x, i) => ({ ...x, first: !i }))) : null,
          home && isImport(id) ? note(t(ours ? L("Wohnt in {r} und belegt den Importplatz des Clubs.", "Lives in {r} and takes the club's import place.") : L("Wohnt in {r} und wäre dein Import. Erlaubt ist einer.", "Lives in {r} and would be your import. One is allowed."), { r: region(home) })) : null,
          followers ? ig.panel(null, ig.kv([[L("Follower", "Followers"), num(followers.followers)], ...(isPlayer() ? [] : fameRows)])) : null
        ),
      },
      right: {
        nodes: ig.scroll(
          "player2" + id,
          ig.panel(
            null,
            ig.table(
              [{ label: "", w: "1.3fr", left: true }, { label: L("Spiele", "Matches") }, { label: L("Tore", "Goals") }, { label: L("Vorl.", "Assists") }, { label: L("Paraden", "Saves") }, { label: "MVP" }],
              [
                { cells: [t(L("Saison", "Season")), num(s.games), num(s.goals), num(s.assists), num(s.saves), num(s.mvps)] },
                { cells: [t(L("Karriere", "Career")), num(all("games")), num(all("goals")), num(all("assists")), num(all("saves")), num(all("mvps"))] },
                p.intl && p.intl.caps ? { cells: [t(L("Nationalteam", "Country")), num(p.intl.caps), num((p.intl.stats || {}).goals), num((p.intl.stats || {}).assists), num((p.intl.stats || {}).saves), num((p.intl.stats || {}).mvps)] } : null,
              ].filter(Boolean)
            ),
            ig.kv([[L("Siege – Niederlagen", "Wins – losses"), `${num(all("wins"))} – ${num(all("losses"))}`], cups.length ? [L("Turnier-MVP", "Tournament MVP"), cups.slice().reverse().map((a) => plain(a.event) + (a.season ? ` (S${a.season})` : "")).join(", ")] : null, safe(() => p.intl.cups.some((x) => x.place === 1), false) ? [L("Mit dem Nationalteam", "With his country"), L("Weltmeister", "World champion")] : null])
          ),
          m.length
            ? ig.panel(
                L("Letzte Matches", "Latest matches"),
                m.map((x) => h("div", { class: ["pt-match", x.won ? "w" : "l"] }, h("b", null, t(x.won ? L("S", "W") : L("N", "L"))), h("strong", null, x.score), ig.crest(ig.logo(x.other), x.other.name), h("span", null, x.other.abbrev || x.other.name), h("small", null, day(x.f.date)), h("em", null, [x.goals && n1(x.goals, "{n} Tor", "{n} Tore", "{n} goal", "{n} goals"), x.assists && n1(x.assists, "{n} Vorlage", "{n} Vorlagen", "{n} assist", "{n} assists"), x.mvp && "MVP"].filter(Boolean).join(" · "))))
              )
            : ig.empty("calendar", L("Noch kein Match in dieser Saison", "No match this season yet"))
        ),
      },
    };
  }

  // -- scouting

  const scoutAct = (page, id, prefix) => {
    const v = viewOf(id);
    const s = snap().scouting || { slots: 0, used: 0 };
    if (v.scouting && !v.paused) return { key: prefix + "/recall", icon: "close", title: L("Scout zurückrufen", "Recall the scout"), sub: v.est ? L(`Bericht ${inDays(v.est.daysLeft)}`, `Report ${inDays(v.est.daysLeft)}`) : null, run: () => page.do(() => hub("unscoutPlayer", id)) };
    const none = s.used >= s.slots;
    return { key: prefix + "/scout", icon: "search", title: v.paused ? L("Weiter beobachten", "Resume scouting") : L("Beobachten", "Scout"), off: none, sub: none ? ((s.staff || []).length ? L("Alle Scouts sind unterwegs", "All scouts are busy") : L("Du hast keine Scouts", "You have no scouts")) : null, run: () => page.do(() => hub("scoutPlayer", id), L("Der Scout ist unterwegs", "The scout is on it")) };
  };

  // -- a bid for a player of another club

  const nice = (v) => {
    const s = v >= 1e6 ? 25e3 : v >= 1e5 ? 5e3 : v >= 2e4 ? 1e3 : v >= 5e3 ? 250 : 50;
    return Math.max(s, Math.round(v / s) * s);
  };
  const jump = (v) => (v >= 1e6 ? 5e4 : v >= 2e5 ? 1e4 : v >= 5e4 ? 25e2 : v >= 1e4 ? 500 : 100);
  /** a sum that is set with left and right: big, with what it is measured against */
  const sum = (key, title, value, set, foot) => {
    const change = (n) => set(Math.max(0, value() + n * jump(value() + (n < 0 ? -1 : 0))));
    const el = h("button", { class: "pt-sum g-glass mv", "data-focus-key": key, "data-focus-default": "1", onclick: () => change(1) }, h("small", null, ig.text(title)), h("div", null, h("i", { class: "l", onclick: (e) => (e.stopPropagation(), change(-1)) }), h("b", null, money(value())), h("i", { onclick: (e) => (e.stopPropagation(), change(1)) })), foot ? h("span", null, ig.text(foot)) : null);
    steps.set(el, change);
    return el;
  };

  function bidPage(page, sub) {
    const id = sub.pid;
    const p = byId(id);
    const worth = viewOf(id).value || g("valueOf", id) || 0;
    if (sub.amount == null) sub.amount = nice(sub.last ? sub.last * 1.15 : worth || 1000);
    const budget = mine().budget || 0;
    const over = sub.amount > budget;
    return {
      title: L("Angebot", "Bid"),
      sub: p.name + " · " + teamName(p),
      left: {
        nodes: [
          sum("bid/sum", L("Ablöse", "Fee"), () => sub.amount, (v) => ((sub.amount = v), page.draw()), over ? L("Mehr als dein Budget", "More than your budget") : known(id) ? L(`Wert ${money(worth)}`, `Worth ${money(worth)}`) : null),
          h("div", { class: "pt-quick" }, [[L("Wert", "Value"), 1], ["+10 %", 1.1], ["+25 %", 1.25], ["+50 %", 1.5]].map(([x, f], i) => h("button", { "data-focus-key": "bid/q" + i, onclick: () => ((sub.amount = nice(worth * f)), page.draw()) }, ig.text(x)))),
        ],
      },
      right: { nodes: [h("div", { class: "g-panel g-glass mv" }, who(id, styles(id)), ig.kv([[L("Potenzial", "Potential"), potOf(id)], [L("Wert", "Value"), known(id) ? money(worth) : "?"], [L("Vertrag", "Contract"), seasons(p.contractSeasons)], [L("Dein Budget", "Your budget"), money(budget)], [L("Danach", "Afterwards"), money(budget - sub.amount), over ? "bad" : ""]])), known(id) ? null : note(L("Nicht gescoutet: Ein zu kleines Angebot nimmt der Club übel.", "Not scouted: the club takes a bid that is too low badly."))] },
      bar: { say: [say(L("Du bietest", "You offer"), money(sub.amount)), t(L("Der Club antwortet in ein paar Tagen", "The club answers in a few days"))], cta: { key: "bid/send", title: L("Angebot senden", "Send bid"), icon: "check", off: over || !sub.amount, run: async () => { try { await hub("makeOffer", id, sub.amount); ctx.ui.toast(t(L("Angebot gesendet", "Bid sent")), "success"); page.sub = null; page.load(); } catch (e) { ctx.ui.toast(e.message, "error"); } } } },
    };
  }

  /** he has our terms and has not answered yet: { wage, seasons } */
  const talkOf = (id) => safe(() => ig.list(ig.career().pendingReplies).find((x) => x.kind === "contract" && x.data && x.data.playerId === id).data, null);

  // -- a contract: renew, a free player, or after an agreed fee

  async function talk(page, kind, ref, pid) {
    try {
      const info = await window.hub.contractInfo(kind, ref);
      if (!info || info.ok === false || info.error) throw new Error(plain((info && info.error) || t(L("Er will gerade nicht reden", "He does not want to talk right now"))));
      const step = safe(() => ctx.game.get("wageUnit")().per * ctx.game.get("wageUnit")().step, 10) || 10;
      page.into({ kind: "deal", type: kind, ref, pid: info.playerId != null ? info.playerId : pid, info, wage: info.demand, years: 2, role: "starter", step });
    } catch (e) {
      ctx.ui.toast(e.message || String(e), "error");
    }
  }
  function dealPage(page, sub) {
    const i = sub.info;
    const share = snap().subWage || 0.6;
    const asks = sub.role === "sub" ? i.demand * share : i.demand;
    const st = Math.max(sub.step, sub.wage >= 1e4 ? 100 : sub.wage >= 2e3 ? 50 : sub.step);
    const set = (v) => ((sub.wage = Math.max(sub.step, Math.round(v / sub.step) * sub.step)), page.draw());
    const wage = sum("deal/sum", L("Gehalt pro Woche", "Wage per week"), () => sub.wage, set, L(`Er will ${money(asks)}`, `He wants ${money(asks)}`));
    steps.set(wage, (n) => set(sub.wage + n * st));
    const [less, more] = wage.querySelectorAll("i");
    less.onclick = (e) => (e.stopPropagation(), set(sub.wage - st));
    more.onclick = (e) => (e.stopPropagation(), set(sub.wage + st));
    wage.onclick = () => set(asks);
    const over = sub.wage > i.wageRoom + (sub.type === "renew" ? (byId(sub.pid) || {}).wage || 0 : 0);
    const left = i.maxAttempts != null ? i.maxAttempts - (i.attempts || 0) : null;
    const pull = snap().squadPull || {};
    const ROLE = { starter: L("Startformation", "Starting three"), sub: L("Bank", "Bench") };
    return {
      title: L("Vertrag", "Contract"),
      sub: i.playerName,
      left: {
        nodes: [
          wage,
          h("div", { class: "g-cards g-rows pt-gap" }, stepRow({ key: "deal/years", title: L("Laufzeit", "Length"), value: seasons(sub.years), step: (n) => ((sub.years = swap([1, 2, 3, 4], sub.years, n)), page.draw()) }), stepRow({ key: "deal/role", title: L("Rolle", "Role"), sub: L("Auf der Bank reicht ihm weniger Gehalt", "On the bench he settles for less"), value: ROLE[sub.role], step: () => { const was = asks; sub.role = sub.role === "sub" ? "starter" : "sub"; if (Math.abs(sub.wage - was) < sub.step) sub.wage = Math.round((sub.role === "sub" ? i.demand * share : i.demand) / sub.step) * sub.step; page.draw(); } })),
          sub.err ? h("p", { class: "pt-err" }, sub.err) : null,
        ],
      },
      right: { nodes: [h("div", { class: "g-panel g-glass mv" }, who(sub.pid, styles(sub.pid)), ig.kv([[L("Er will pro Woche", "He wants per week"), money(asks)], [L("Platz im Gehaltsbudget", "Room in the wage budget"), money(i.wageRoom), over ? "bad" : ""], i.fee ? [L("Vereinbarte Ablöse", "Agreed fee"), money(i.fee)] : null, left != null ? [L("Versuche übrig", "Tries left"), num(left), left <= 1 ? "bad" : ""] : null])), i.lengthHint ? note(own(plain(i.lengthHint))) : null, pull.discount >= 0.01 && sub.type !== "renew" ? note(t(L("Er verlangt {p} % weniger, weil er mit {n} spielen will.", "He asks for {p} % less because he wants to play with {n}."), { p: Math.round(pull.discount * 100), n: pull.star })) : null] },
      bar: {
        say: [say(perWeek(sub.wage), ""), `${seasons(sub.years)} · ${t(ROLE[sub.role])}`],
        cta: {
          key: "deal/send", title: L("Vertrag anbieten", "Offer terms"), icon: "check", off: i.dead,
          run: async () => {
            const r = await window.hub.attemptContract(sub.type, sub.ref, sub.wage, sub.years, sub.role).catch((e) => ({ error: e.message }));
            if (r && r.career) ctx.game.set("S", r), safe(() => ctx.game.render(), 0);
            if (r && r.submitted) {
              ctx.ui.toast(n1(r.days || 1, "Angeboten. Er antwortet in {n} Tag", "Angeboten. Er antwortet in {n} Tagen", "Offered. He answers in {n} day", "Offered. He answers in {n} days"), "success");
              page.sub = null;
              return page.load();
            }
            sub.err = plain((r && r.error) || t(L("Das konnte nicht gesendet werden", "That could not be sent")));
            ctx.ui.toast(sub.err, "error");
            page.load();
          },
        },
      },
    };
  }

  /** the pages inside the squad and the transfers */
  const inside = (page) => {
    const s = page.sub;
    if (!s) return null;
    if (s.kind === "player") return profile(page, s);
    if (s.kind === "past") return { title: (byId(s.pid) || { name: "" }).name, sub: ig.past.title, ...ig.past.player(s.pid, page, "past" + s.pid) };
    if (s.kind === "bid") return bidPage(page, s);
    if (s.kind === "deal") return dealPage(page, s);
    return null;
  };

  // ------------------------------------------------------------------ the squad

  let held = null; // who is picked up to change places
  const startersOf = (ids) => ids.slice(0, 3);
  /** three tall cards and the bench under them; pick = change places by pressing two of them */
  function lineup(page, o) {
    const { ids, starters, edit } = o;
    const order = [...starters, ...ids.filter((x) => !starters.includes(x))];
    const f = follow({
      id: o.id,
      items: order,
      key: (x) => x,
      node: (x, i, extra) => {
        const p = byId(x) || {};
        const start = starters.includes(x);
        const d = cardOf(x);
        const m = moraleOf(x);
        const cls = [start ? "pt-card g-glass mv" : "pt-bench", held === x && "held", viewOf(x).absent && "off", p.isUser && "me"];
        const mk = marks(x);
        return start
          ? button(cls, { ...extra, i }, face(x), h("span", { class: "pt-rate" }, ratingOf(x)), h("span", { class: "pt-name" }, h("b", null, p.name), h("small", null, mk.length ? mk.slice(0, 1) : dots(flag(g("nationOf", x) || p.nation)))), d.moraleKey ? h("i", { class: "pt-mood " + d.moraleKey, title: d.moraleLabel || (m && m.label) || "" }) : null)
          : button(cls, { ...extra, i }, face(x), h("span", { class: "pt-name" }, h("b", null, p.name), h("small", null, mk.length ? mk.slice(0, 2) : dots(flag(g("nationOf", x) || p.nation)))), h("span", { class: "pt-rate" }, ratingOf(x)));
      },
      detail: (x) => about(x, starters.includes(x) ? starters : [x, ...starters], acts({ key: o.id + "/open", icon: "user", title: L("Profil öffnen", "Open profile"), run: () => page.open({ kind: "player", pid: x, nation: o.nation }) }, o.more ? o.more(x) : null)),
      run: async (x) => {
        if (!edit) return page.open({ kind: "player", pid: x, nation: o.nation });
        if (held == null) {
          held = x;
          return page.draw();
        }
        if (held === x) {
          held = null;
          return page.draw();
        }
        const next = order.slice();
        const a = next.indexOf(held);
        const b = next.indexOf(x);
        [next[a], next[b]] = [next[b], next[a]];
        held = null;
        await page.do(() => edit(next));
      },
    });
    const three = f.nodes.slice(0, starters.length);
    const bench = f.nodes.slice(starters.length);
    return {
      left: { nodes: [h("div", { class: ["pt-three", held != null && "moving"] }, three), bench.length ? h("div", { class: "pt-k mv" }, t(L("Bank", "Bench"))) : null, h("div", { class: ["pt-benches mv", held != null && "moving"] }, bench)] },
      right: { nodes: ig.scroll(o.id + "/d", f.detail) },
    };
  }

  const strength = () => (plugin("squad-cards") || {}).match || null;
  const PARTS = { form: L("Form", "Form"), morale: L("Moral", "Morale"), condition: L("Verfassung", "Condition"), chemistry: L("Chemie", "Chemistry"), teamMood: L("Stimmung im Team", "Team mood"), other: L("Sonstiges", "Other") };
  function strengthView() {
    const m = strength();
    const us = mine();
    if (!m) return { left: { nodes: ig.empty("bracket", L("Kein Match angesetzt", "No match scheduled")) } };
    const them = ig.team(ig.career(), m.opp.id) || m.opp;
    const lead = m.us.total - m.them.total;
    const side = (team, x, foe) => {
      const keys = Object.keys(PARTS).filter((k) => x.parts && typeof x.parts[k] === "number");
      return [
        h("div", { class: ["pt-str g-panel g-glass mv", foe && "foe"] }, h("div", { class: "pt-club" }, ig.crest(ig.logo(team), team.name), h("b", null, team.name)), h("div", { class: "pt-total" }, h("b", null, x.total.toFixed(1)), h("small", null, t(L("Teamstärke", "Team strength")))), ig.track(Math.max(0.04, (x.total - 40) / 60)), ig.kv([[L("Rating der drei", "Rating of the three"), x.rating.toFixed(1)], ...keys.map((k) => [PARTS[k], signed(x.parts[k], 1), x.parts[k] > 0.05 ? "good" : x.parts[k] < -0.05 ? "bad" : ""])])),
        h("div", { class: "g-cards g-rows pt-gap" }, (x.ids || []).map((id, i) => ig.row({ key: (foe ? "str/t" : "str/u") + id, i, art: face(id), title: (byId(id) || {}).name || "?", side: h("strong", { class: "pt-n" }, ratingOf(id)), run: () => squad.open({ kind: "player", pid: id }), first: !foe && !i }))),
      ];
    };
    return {
      sub: `${t(L("gegen {n}", "vs {n}"), { n: them.name })} · ${day(m.date)} · Bo${m.bestOf}`,
      left: { nodes: side(us, m.us, false) },
      right: { nodes: side(them, m.them, true) },
      bar: { say: [Math.abs(lead) < 1 ? t(L("Beide etwa gleich stark", "Both about equally strong")) : t(lead > 0 ? L("Ihr seid stärker, um {n}", "You are stronger, by {n}") : L("Der Gegner ist stärker, um {n}", "The opponent is stronger, by {n}"), { n: Math.abs(lead).toFixed(1) })], cta: { key: "str/train", title: L("Trainieren", "Train"), icon: "dumbbell", run: () => go("career-ui.training") } },
    };
  }

  function squadList(page) {
    const team = mine();
    const starters = g("squadStartingIds", team) || startersOf(team.playerIds);
    const boss = !isPlayer();
    const ids = team.playerIds;
    const ages = ids.map((x) => (byId(x) || {}).age).filter(Boolean);
    const out = ids.filter((x) => viewOf(x).absent).length;
    const cols = [
      { label: "", w: "58px" }, { label: L("Spieler", "Player"), w: "2.7fr", left: true }, { label: L("Rating", "Rating"), w: ".7fr" }, boss && { label: L("Pot.", "Pot."), w: ".8fr" }, { label: L("Alter", "Age"), w: ".6fr" },
      { label: L("Sp.", "GP"), w: ".5fr" }, { label: L("T", "G"), w: ".5fr" }, { label: L("V", "A"), w: ".5fr" }, { label: "MVP", w: ".6fr" }, boss && { label: L("Gehalt", "Wage"), w: ".8fr" }, boss && { label: L("Vertrag", "Deal"), w: ".8fr" }, boss && { label: L("Wert", "Value"), w: ".9fr" },
    ].filter(Boolean);
    const rows = [...starters, ...ids.filter((x) => !starters.includes(x))].map((x, i) => {
      const p = byId(x) || {};
      const s = p.season || {};
      return {
        key: "sq/l" + x, me: p.isUser, first: !i, cls: i === starters.length ? "pt-cut" : "", run: () => page.open({ kind: "player", pid: x }),
        cells: [face(x), h("span", { class: "pt-cell" }, p.name, marks(x, true).slice(0, 1)), h("b", null, ratingOf(x)), ...(boss ? [viewOf(x).isUser ? "–" : potOf(x)] : []), p.age, num(s.games), num(s.goals), num(s.assists), num(s.mvps), ...(boss ? [money(p.wage), p.isUser ? "–" : h("span", { class: p.contractSeasons <= 1 ? "pt-warm" : "" }, num(p.contractSeasons)), viewOf(x).isUser ? "–" : money(g("valueOf", x))] : [])],
      };
    });
    const econ = snap().econ || {};
    return {
      wide: true,
      left: { nodes: h("div", { class: "g-panel g-glass mv" }, ig.table(cols, rows, "pt-table")) },
      right: { nodes: ig.panel(L("Der Kader", "The squad"), ig.kv([[L("Gesamtstärke", "Overall"), String(g("squadOverall", team) || "–")], [L("Spieler", "Players"), num(ids.length)], [L("Durchschnittsalter", "Average age"), ages.length ? (ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1) : "–"], boss ? [L("Gehälter pro Woche", "Wages per week"), money(econ.myWages)] : null, boss ? [L("Gehaltsbudget", "Wage budget"), money(team.wageBudget)] : null, out ? [L("Fehlen gerade", "Unavailable"), num(out), "bad"] : null])) },
    };
  }

  const nation = () => safe(() => snap().intl.national, null);
  const natEdit = () => {
    const n = nation();
    return n && n.editable ? (ids) => hub("intlSquad", ids) : null;
  };
  function nationView(page) {
    const n = nation();
    const how = n.locked ? t(L("Das Turnier läuft, der Kader steht fest", "The tournament is on, the squad is set")) : n.coach ? t(L("Du bist der Nationaltrainer", "You are the national coach")) : t(L("Der Nationaltrainer stellt auf", "The national coach picks the side"));
    if (!(n.squad || []).length) return { left: { nodes: ig.empty("globe", L("Noch kein Kader", "No squad yet"), L("Er wird nach der Auslosung der nächsten Weltmeisterschaft benannt.", "It is named once the next World Cup is drawn.")) } };
    const edit = natEdit();
    const v = lineup(page, { id: "nat", nation: true, ids: n.squad, starters: (n.lineup && n.lineup.length ? n.lineup : n.squad).slice(0, 3), edit, more: (x) => (edit && !n.locked ? { key: "nat/drop", icon: "close", bad: true, title: L("Nicht mitnehmen", "Leave out"), off: n.squad.length <= 3, sub: n.squad.length <= 3 ? L("Mindestens drei müssen mit", "At least three have to come") : null, run: () => page.do(() => hub("intlSquad", n.squad.filter((y) => y !== x))) } : null) });
    return { ...v, sub: [g("nationText", n.nation) || n.nation, n.cupName].filter(Boolean).join(" · "), bar: moveBar(page) || { say: [how, [n.stage, n.group, n.target].map((x) => (typeof x === "string" ? plain(x) : "")).filter(Boolean).join(" · ")].filter(Boolean), cta: { key: "nat/season", title: L("Zur Saison", "Go to the season"), icon: "calendar", run: () => go("hub.season") } } };
  }
  function callups(page) {
    const n = nation();
    const full = n.squad.length >= n.max;
    const items = (n.pool || []).map((x) => (typeof x === "object" ? x.id : x)).filter((x) => !n.squad.includes(x) && byId(x));
    if (!items.length) return { left: { nodes: ig.empty("search", L("Niemand mehr zu berufen", "Nobody left to call up")) } };
    const call = (x) => (full ? ctx.ui.toast(t(L("Der Kader ist voll: lass erst jemanden weg", "The squad is full: leave someone out first")), "error") : page.do(() => hub("intlSquad", [...n.squad, x]), L("Berufen", "Called up")));
    const ld = ig.listDetail({ id: "call", items, key: String, row: (x) => ({ art: face(x), title: byId(x).name, sub: [teamName(byId(x)), byId(x).age, safe(() => byId(x).intl.caps, 0) ? n1(byId(x).intl.caps, "{n} Länderspiel", "{n} Länderspiele", "{n} cap", "{n} caps") : ""].filter(Boolean).join(" · "), side: h("strong", { class: "pt-n" }, ratingOf(x)) }), detail: (x) => about(x, [], acts({ key: "call/up", main: true, icon: "check", title: L("Berufen", "Call up"), off: full, run: () => call(x) })), run: call });
    return { sub: t(L("{n} von {m} Plätzen besetzt", "{n} of {m} places taken"), { n: n.squad.length, m: n.max }), left: { nodes: ig.scroll("call", ld.list) }, right: { nodes: ld.detail } };
  }
  const moveBar = (page) =>
    held == null
      ? null
      : { say: [say(L("Tauschen:", "Swap:"), (byId(held) || {}).name), t(L("Wähle, mit wem", "Choose with whom"))], cta: { key: "sq/stop", title: L("Abbrechen", "Cancel"), icon: "close", run: () => ((held = null), page.draw()) } };

  const squad = deep(
    ig.own("hub.squad", {
      place: "team",
      mid: true,
      title: L("Kader", "Squad"),
      sub: () => mine().name,
      load: () => ({}),
      every: 3000,
      sig: () => {
        const s = snap();
        const c = ig.career();
        const team = mine();
        const ids = team.playerIds || [];
        return [c.currentDate, ids, s.starters, held, ids.map((x) => [(s.transferState || {})[x], (byId(x) || {}).transferListed, (byId(x) || {}).contractSeasons, (s.morale || {})[x], viewOf(x).absent, viewOf(x).scouting]), nation() && [nation().squad, nation().lineup], plugin("squad-cards"), (plugin("squad-voice") || {}).why, s.photoById && Object.keys(s.photoById).length, c.offersOut && c.offersOut.length, ig.list(c.pendingReplies).length];
      },
      parts: () => {
        if (squad.sub) return [];
        const n = nation();
        return [{ id: "line", title: L("Aufstellung", "Line-up") }, { id: "list", title: L("Spieler", "Players") }, { id: "match", title: L("Nächstes Match", "Next match") }, ...(n ? [{ id: "nation", title: L("Nationalteam", "National team") }] : []), ...(n && n.editable && !n.locked ? [{ id: "call", title: L("Berufungen", "Call-ups") }] : [])];
      },
      view(v, part, page) {
        if (page.sub) return inside(page);
        if (part === "list") return squadList(page);
        if (part === "match") return strengthView();
        if (part === "nation") return nationView(page);
        if (part === "call") return callups(page);
        const team = mine();
        const s = snap();
        const starters = g("squadStartingIds", team) || startersOf(team.playerIds);
        const c = ig.career();
        const inIt = starters.includes(c.userPlayerId);
        const m = strength();
        const lock = s.benchLock;
        const how = isPlayer() ? (inIt ? t(L("Du stehst in der Startformation", "You are in the starting three")) : t(L("Du sitzt auf der Bank", "You are on the bench"))) : lock ? plain(lock.reason || t(L("Der Vorstand hat dich auf die Bank gesetzt", "The board has benched you"))) : inIt ? t(L("Du spielst selbst mit", "You play yourself")) : t(L("Du schaust zu", "You watch from the side"));
        return {
          ...lineup(page, { id: "sq", ids: team.playerIds, starters, edit: isPlayer() ? null : (ids) => hub("setSquadOrder", ids) }),
          bar: moveBar(page) || { say: [how, m ? [t(L("Stärke ", "Strength ")), h("strong", null, m.us.total.toFixed(1)), t(L(" gegen ", " against ")), h("strong", { class: "foe" }, m.them.total.toFixed(1))] : say(L("Gesamtstärke", "Overall"), String(g("squadOverall", team) || "–"))], cta: { key: "sq/train", title: L("Trainieren", "Train"), icon: "dumbbell", run: () => go("career-ui.training") } },
        };
      },
      action(a, page) {
        if (stepping(a)) return true;
        if (a === "aux" && !page.sub && ["line", "nation"].includes(page.part) && !isPlayer()) {
          const id = Number(last.get(page.part === "line" ? "sq" : "nat"));
          if (byId(id)) page.open({ kind: "player", pid: id });
          return true;
        }
        return false;
      },
      back(page) {
        if (held == null) return false;
        held = null;
        page.draw();
        return true;
      },
      hints: (v, part) => (!squad.sub && part === "line" && !isPlayer() ? [["aux", L("Profil", "Profile")]] : []),
    })
  );
  // ------------------------------------------------------------------ training

  const T = () => (RLC.training ? safe(() => RLC.training.view(), null) : null);
  const tr = () => safe(() => snap().player.training, null);
  const drillsOf = () => ((tr() || {}).drills || []).map((d) => ({ ...d, name: own(d.name) }));
  const drill = (kind) => drillsOf().find((d) => d.kind === kind) || null;
  const mapOf = (id) => ((tr() || {}).maps || []).find((m) => m.id === id) || null;
  const mapsOf = (kind) => ((tr() || {}).maps || []).filter((m) => m.kind === kind);
  const DIFF = { Easy: L("Leicht", "Easy"), Medium: L("Mittel", "Medium"), Hard: L("Schwer", "Hard") };
  const diff = (m) => (m && m.difficulty ? DIFF[m.difficulty] || m.difficulty : "");
  const time = (v) => (v == null ? "–" : v >= 60 ? `${Math.floor(v / 60)}:${(v % 60).toFixed(1).padStart(4, "0")}` : `${(+v).toFixed(1)} s`);
  const result = (e) => (!e ? "–" : e.score != null ? e.score + (e.total != null ? ` / ${e.total}` : "") : time(e.seconds));
  const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
  const ago = (today, date) => {
    const d = today && date ? Math.round((Date.parse(today.slice(0, 10)) - Date.parse(date.slice(0, 10))) / 864e5) : 0;
    return d <= 0 ? t(L("Heute", "Today")) : d === 1 ? t(L("Gestern", "Yesterday")) : t(L("vor {n} Tagen", "{n} days ago"), { n: d });
  };
  const pic = (src, cls, ...nodes) => h("div", { class: ["pt-pic", cls], style: src ? { backgroundImage: `url("${src}")` } : null }, nodes);
  const grade = (x) => h("span", { class: "pt-grade g" + String(x || "").charAt(0) }, x || "–");
  const kick = (id) => html(g("kickDiagramSvg", id), "pt-kick");
  const running = () => {
    const d = snap().drills || {};
    return d.running ? d : null;
  };
  const clubDone = () => !!safe(() => T().club.done, false) || !!safe(() => tr().week.done, false);
  let arenas = null; // free play: the arenas and the workshop maps
  const loadArenas = async () => {
    const r = await RLC.training.maps().catch(() => null);
    if (r && r.ok) arenas = r;
  };

  const startDrill = async (kind, map) => {
    try {
      if (map && (drill(kind) || {}).map !== map) await hub("setDrillMap", kind, map);
      await ctx.game.get("startTrainingDrill")(kind);
    } catch (e) {
      ctx.ui.toast(e.message || String(e), "error");
    }
    training.load();
  };
  // a drill that does not start: said here, see drillFailed
  let failing = false;
  setInterval(async () => {
    if (failing || !document.querySelector("#app .drill-loading.is-error")) return;
    failing = true;
    try {
      await drillFailed(document, (o) => ctx.ui.choice(o));
    } finally {
      failing = false;
      training.load();
    }
  }, 400);
  const simulate = async (kind, map) => {
    try {
      const r = await hub("simulateDrill", kind, map || null);
      const x = r.simulated || {};
      ctx.ui.toast(t(L("Simuliert: Note {g}, +{x} XP", "Simulated: grade {g}, +{x} XP"), { g: x.grade || "–", x: x.xp || 0 }), "success");
    } catch (e) {
      ctx.ui.toast(e.message, "error");
    }
    training.load();
  };
  const buy = async (d) => {
    if (!(await ask(L(`${d.name} freischalten?`, `Unlock ${d.name}?`), L(`Kostet ${money(d.price)}.`, `Costs ${money(d.price)}.`), L("Kaufen", "Buy")))) return;
    training.do(() => hub("buyDrill", d.kind), L("Freigeschaltet", "Unlocked"));
  };
  /** what a run on this map can bring */
  const growth = (m) => {
    const x = m && m.growth ? safe(() => ctx.game.get("drillGrowthParts")(m.growth), null) : null;
    if (!x) return null;
    return h("div", { class: "pt-grow" }, x.map(([name, from, to, p, add]) => h("div", null, h("span", null, h("span", null, plain(name)), h("b", null, plain(from), to !== from ? [" → ", h("em", null, plain(to))] : null)), h("i", { class: "g-track", style: { "--p": Math.round(p * 100) } }, h("i"), h("u", { style: { left: `${Math.min(100, p * 100)}%`, width: `${Math.max(0, Math.min(1 - p, add)) * 100}%` } })))));
  };

  const areaList = () => {
    const A = RLC.training.areas;
    const book = snap().kickoffBook;
    return ["mechanics", "shooting", "defense", "teamplay"].filter((id) => !A[id].kickoff || book).map((id) => ({ id, ...A[id] }));
  };
  const areaPic = (a) => {
    for (const k of a.drills) {
      const m = mapOf((drill(k) || {}).map) || mapsOf(k)[0];
      if (m && m.image) return m.image;
    }
    const any = ((tr() || {}).maps || []).find((m) => m.image);
    return any ? any.image : null;
  };
  /** the lines of an area: what can be played there and how it stands */
  const stand = (a) => {
    const s = T();
    const out = a.drills.map(drill).filter(Boolean).map((d) => {
      const best = Object.values(s.records || {}).filter((r) => r.kind === d.kind && r.best)[0];
      return [d.name, d.closed ? L("Kommt bald", "Coming soon") : !d.owned ? L("Gesperrt", "Locked") : best ? result(best.best) : L("Bereit", "Ready"), d.owned && !d.closed ? "" : "dim"];
    });
    if (a.heat) out.push(["Heatseeker", t(RLC.training.levelName[RLC.training.levels.filter((l) => s.heat[l] && s.heat[l].open).pop() || "easy"])]);
    if (a.kickoff) {
      const b = snap().kickoffBook;
      out.push([L("Gelernte Kickoffs", "Kickoffs learned"), `${b.learned} / ${b.of}`]);
    }
    return out;
  };

  function areasView(page) {
    const s = T();
    const week = tr().week || {};
    const rec = RLC.training.recommendation(s, tr());
    const club = !clubDone();
    const own = drillsOf().filter((d) => d.owned && !d.closed);
    const d = drill(week.kind) || own[own.length - 1];
    const ld = ig.listDetail({
      id: "tr", items: areaList(), key: (a) => a.id, card: true,
      row: (a) => {
        const open = a.drills.map(drill).filter((x) => x && x.owned && !x.closed).length;
        return { cls: "pt-area", art: a.kickoff ? pic(areaPic(a), "dark", kick("cheat")) : pic(areaPic(a)), title: a.title, lines: [a.kickoff ? L("Kickoffs mit dem Team", "Kickoffs with the team") : a.drills.map((k) => (drill(k) || {}).name).filter(Boolean).concat(a.heat ? "Heatseeker" : []).join(" · ")], side: a.kickoff ? null : a.drills.length && !open && !a.heat ? h("small", { class: "pt-shut" }, t(L("Gesperrt", "Locked"))) : null };
      },
      detail: (a) => [
        h("div", { class: "g-panel g-glass pt-hero" }, a.kickoff ? pic(areaPic(a), "dark", kick("cheat")) : pic(areaPic(a)), h("div", null, h("b", null, t(a.title)), h("p", null, t(a.text)), ig.kv(stand(a)))),
        rec && (rec.area === a.id || !rec.area) ? h("div", { class: "g-panel g-glass pt-coach" }, ctx.icon("chat", 30), h("div", null, h("small", null, s.coach ? s.coach.name : t(L("Trainer", "Coach"))), h("b", null, t(rec.quote)), h("span", null, t(rec.why)))) : null,
      ],
      run: (a) => page.open({ kind: "area", id: a.id }),
    });
    const map = d && mapOf(d.map);
    return {
      sub: week.daysLeft ? t(L("Neue Woche ", "New week ")) + inDays(week.daysLeft) : "",
      left: { nodes: ld.list },
      right: { nodes: ld.detail },
      bar: d
        ? { say: [club ? t(L("Dein Club-Drill ist noch offen", "Your club drill is still open")) : t(L("Club-Drill geschafft, Note {g}", "Club drill done, grade {g}"), { g: (s.club && s.club.grade) || "–" })], cta: { key: "tr/go", title: club ? L("Club-Drill", "Club drill") : L("Training", "Train"), icon: "play", sub: d.name + (map ? " · " + map.name : ""), run: () => startDrill(d.kind, d.map) } }
        : null,
    };
  }

  /** one area: every map to play there, on the right what it is and what it brings */
  function areaView(page, sub) {
    const s = T();
    const a = RLC.training.areas[sub.id];
    if (a.kickoff) return kickView(page);
    const items = [];
    for (const k of a.drills) {
      const d = drill(k);
      if (!d) continue;
      items.push({ id: "h" + k, head: d.name });
      if (d.owned && !d.closed) for (const m of mapsOf(k)) items.push({ id: m.id, d, m });
      else items.push({ id: "lock" + k, d, lock: true });
    }
    if (a.heat) {
      items.push({ id: "hh", head: "Heatseeker" });
      for (const l of RLC.training.levels) items.push({ id: "heat" + l, level: l, r: s.heat[l] });
    }
    const busy = !!running();
    const begin = (x) => {
      if (x.m) return x.m.available === false ? null : startDrill(x.d.kind, x.m.id);
      if (x.level) return x.r.open ? RLC.training.run("heat-start", { level: x.level }, L("Heatseeker startet", "Heatseeker is starting")).then(page.load) : null;
      if (x.lock && x.d.next && x.d.affordable) return buy(x.d);
      return null;
    };
    const barOf = (x) => {
      if (!x) return null;
      if (x.m) return { say: [x.d.name + " · " + x.m.name, clubDone() ? t(L("Zählt als eigenes Training", "Counts as your own training")) : t(L("Zählt als Club-Drill", "Counts as the club drill"))], cta: { key: "ar/go", title: L("Starten", "Start"), icon: "play", off: busy || x.m.available === false, run: () => begin(x) }, more: clubDone() ? [] : [ig.btn2("ar/sim", "forward", L("Simulieren", "Simulate"), () => simulate(x.d.kind, x.m.id))] };
      if (x.level) return { say: ["Heatseeker · " + t(RLC.training.levelName[x.level]), t(L("5 Minuten, 1 gegen 1", "5 minutes, 1v1"))], cta: { key: "ar/go", title: L("Spielen", "Play"), icon: "play", off: !x.r.open || !!s.launching, busy: !!s.launching, run: () => begin(x) } };
      return { say: [x.d.name, x.d.closed ? t(L("Kommt bald", "Coming soon")) : t(L("Noch gesperrt", "Still locked"))], cta: { key: "ar/go", title: x.d.price ? L(`Kaufen`, `Buy`) : L("Gesperrt", "Locked"), sub: x.d.price ? money(x.d.price) : null, off: !(x.d.next && x.d.affordable), run: () => begin(x) } };
    };
    const ld = ig.listDetail({
      id: "ar" + sub.id, items, key: (x) => x.id, head: (x) => x.head,
      row: (x) => {
        if (x.lock) return { art: lock(), title: x.d.name, sub: x.d.closed ? L("Kommt bald", "Coming soon") : s.unlock && s.unlock.next === x.d.kind ? L(`${s.unlock.points} von ${s.unlock.of} Punkten`, `${s.unlock.points} of ${s.unlock.of} points`) : L("Gesperrt", "Locked"), side: x.d.price && !x.d.closed ? money(x.d.price) : null };
        if (x.level) return { art: x.r.open ? ctx.icon("target", 30) : lock(), title: RLC.training.levelName[x.level], sub: x.r.played ? L(`${x.r.wins} S · ${x.r.draws} U · ${x.r.losses} N`, `${x.r.wins} W · ${x.r.draws} D · ${x.r.losses} L`) : x.r.open ? null : L("Gewinne erst auf der Stufe davor", "Win on the level before first"), side: x.r.best ? `${x.r.best.for}–${x.r.best.against}` : null };
        const r = (s.records || {})[x.m.id];
        return { cls: "pt-maprow", art: pic(x.m.image), title: x.m.name, sub: diff(x.m), side: [x.m.suggested ? ig.tag(L("Tipp", "Pick")) : null, r && r.best ? h("strong", { class: "pt-n" }, result(r.best)) : null].filter(Boolean) };
      },
      detail: (x) => {
        if (x.lock) {
          const next = s.unlock && s.unlock.next === x.d.kind;
          const m = mapsOf(x.d.kind)[0];
          return h("div", { class: "g-panel g-glass pt-hero" }, pic(m && m.image, "dark"), h("div", null, h("b", null, x.d.name), next ? [ig.meter(L("Punkte aus Club-Drills", "Points from club drills"), s.unlock.points / s.unlock.of, `${s.unlock.points} / ${s.unlock.of}`), ig.line(L("Note A gibt 3 Punkte, B gibt 2, C gibt 1.", "Grade A gives 3 points, B gives 2, C gives 1."), "dim pt-gap")] : ig.line(x.d.closed ? L("Diesen Drill gibt es bald.", "This drill is coming soon.") : (s.unlock && drill(s.unlock.next) ? L(`Zuerst kommt ${drill(s.unlock.next).name}.`, `${drill(s.unlock.next).name} comes first.`) : L("Schalte zuerst den Drill davor frei.", "Unlock the drill before it first.")))));
        }
        if (x.level) return h("div", { class: "g-panel g-glass pt-hero" }, h("div", null, h("b", null, "Heatseeker · ", t(RLC.training.levelName[x.level])), h("p", null, t(L("Nach jeder Berührung fliegt der Ball auf das andere Tor. Ein Sieg öffnet die nächste Stufe.", "After every touch the ball flies at the other goal. A win opens the next level."))), ig.kv([[L("Siege", "Wins"), num(x.r.wins)], [L("Unentschieden", "Draws"), num(x.r.draws)], [L("Niederlagen", "Losses"), num(x.r.losses)], [L("Bestes Spiel", "Best match"), x.r.best ? `${x.r.best.for} – ${x.r.best.against}` : "–"], [L("Bis zu", "Up to"), "+" + num(x.r.maxXp) + " XP"]])));
        const r = (s.records || {})[x.m.id];
        return h("div", { class: "g-panel g-glass pt-hero" }, pic(x.m.image), h("div", null, h("b", null, x.m.name), h("p", null, own(plain(x.m.desc || ""))), x.m.available === false ? ig.line(L("Diese Map ist noch nicht dran.", "This map is not open yet."), "dim") : null, ig.kv([[L("Dein Rekord", "Your record"), r && r.best ? result(r.best) : "–"], x.m.par ? [L("Richtwert", "Par"), typeof x.m.par === "object" ? result(x.m.par) : typeof x.m.par === "number" ? time(x.m.par) : plain(x.m.par)] : null]), clubDone() ? [ig.meter(L("XP heute", "XP today"), s.cap ? s.xp / s.cap : 0, `${num(s.xp)} / ${num(s.cap)}`), ig.line(L("Eigenes Training: weniger XP, bis zum Tageslimit. Form und Vertrauen bringt nur der Club-Drill.", "Your own training: less XP, up to the day's limit. Only the club drill brings form and trust."), "dim pt-gap")] : growth(x.m)));
      },
      onPick: (x) => {
        const b = barOf(x);
        if (b) barNow(b);
      },
      run: begin,
    });
    return { title: a.title, sub: t(a.text), left: { nodes: ig.scroll("ar" + sub.id, ld.list) }, right: { nodes: ld.detail }, bar: barOf(ld.at()) || undefined };
  }

  // -- kickoff strats: both careers

  function kickView(page) {
    const b = snap().kickoffBook;
    if (!b) return { left: { nodes: ig.empty("target", L("Dafür brauchst du einen Club", "You need a club for this")) } };
    const busy = b.thisWeek;
    const train = (x) =>
      x.learned || !b.ready || busy
        ? null
        : page.do(async () => {
            const r = await hub("trainKickoffStrat", x.id);
            ctx.ui.toast(r.learned ? t(L("Gelernt: ihr könnt ihn im Match ansagen", "Learned: you can call it in a match")) : t(L("Eine Woche geübt", "A week practised")), "success");
          });
    const items = b.strats.slice();
    if ((b.known || []).includes("cheat")) items.unshift({ id: "cheat", weeks: 0, done: 0, learned: true });
    const barOf = (x) => ({
      say: [g("kickStratName", x.id), x.learned ? t(L("Im Match ansagbar", "Can be called in a match")) : busy ? t(L("Diese Woche ist schon verplant", "This week is already taken")) : isPlayer() ? t(L("Statt des Club-Drills", "Instead of the club drill")) : t(L("Statt der Einheiten", "Instead of the sessions"))],
      cta: { key: "kk/go", title: x.learned ? L("Gelernt", "Learned") : L("Eine Woche üben", "Practise a week"), icon: x.learned ? "check" : "dumbbell", off: x.learned || !b.ready || !!busy, sub: !x.learned && !b.ready ? t(L("Bereit ", "Ready ")) + inDays(b.daysLeft) : null, run: () => train(x) },
    });
    const ld = ig.listDetail({
      id: "kick", items, key: (x) => x.id,
      row: (x) => ({ art: ctx.icon(x.learned ? "check" : "target", 28), title: g("kickStratName", x.id), sub: x.learned ? L("Gelernt", "Learned") : n1(x.weeks, "{n} Woche üben", "{n} Wochen üben", "{n} week of practice", "{n} weeks of practice"), side: x.learned ? null : h("span", { class: "pt-pips" }, Array.from({ length: x.weeks }, (_, i) => h("u", { class: i < x.done ? "on" : "" }))) }),
      detail: (x) => h("div", { class: "g-panel g-glass pt-kickbox" }, kick(x.id === "directional" ? "dir_left" : x.id), h("b", null, g("kickStratName", x.id)), h("p", null, g("kickStratBlurb", x.id))),
      onPick: (x) => barNow(barOf(x)),
      run: train,
    });
    return { title: page.sub ? L("Teamplay", "Teamplay") : null, sub: t(L("{n} von {m} Kickoffs gelernt", "{n} of {m} kickoffs learned"), { n: b.learned, m: b.of }), left: { nodes: ld.list }, right: { nodes: ld.detail }, bar: barOf(ld.at() || items[0]) };
  }

  // -- free play

  let driving = false; // on the way into free play
  function freeView(page) {
    const s = T();
    const fp = s.freeplay || {};
    if (!arenas) return { left: { nodes: ig.empty("play", L("Lädt ...", "Loading ...")) } };
    const full = s.xp >= s.cap;
    // this menu stands in free play already: it steps aside, in the arena that is picked
    const start = async () => {
      if (driving) return;
      driving = true;
      page.draw();
      const ok = await ctx.invoke("drive", { map: arenas.map, title: "FREEPLAY", sub: name, back: ig.freeBack ? ig.freeBack() : "" }).catch(() => false);
      driving = false;
      if (!ok) ctx.ui.toast(L("Rocket League ist gerade nicht bereit dafür", "Rocket League is not ready for that right now"), "error");
      page.load();
    };
    const name = (arenas.arenas.find((x) => x.id === arenas.map) || {}).name || "";
    const shops = arenas.workshop || [];
    const chosen = (id) => id === arenas.map;
    const set = async (id) => {
      const r = await RLC.training.setMap(id).catch((e) => ({ ok: false, text: e.message }));
      if (r && r.ok === false) return ctx.ui.toast(r.text || t(L("Das ging nicht", "That did not work")), "error");
      arenas.map = id;
      page.draw();
    };
    return {
      left: {
        nodes: ig.scroll(
          "free",
          h("div", { class: "g-grid", style: { "--cols": 2 } }, arenas.arenas.map((x, i) => h("button", { class: ["pt-arena", chosen(x.id) && "on"], style: { "--i": i }, "data-focus-key": "fp/" + x.id, "data-focus-default": chosen(x.id) ? "1" : null, onclick: () => set(x.id) }, h("b", null, x.name), chosen(x.id) ? ctx.icon("check", 24) : null))),
          h("div", { class: "pt-k" }, t(L("Workshop-Maps", "Workshop maps"))),
          shops.length ? h("div", { class: "g-cards g-rows" }, shops.map((m, i) => ig.row({ key: "ws/" + m.file, i, art: ctx.icon("globe", 28), title: m.name, sub: `${Math.round(m.size / 1048576)} MB`, side: L("Laden", "Load"), run: () => RLC.training.run("workshop-start", { file: m.file }, L("Map wird geladen", "The map is loading")).then(page.load) }))) : ig.row({ key: "ws/none", art: ctx.icon("globe", 28), title: L("Noch keine gefunden", "None found yet"), sub: L("Ordner in den Einstellungen unter Training wählen", "Choose the folder in the settings under Training"), run: () => go("core.settings") })
        ),
      },
      right: {
        nodes: h("div", { class: "g-panel g-glass mv" }, ig.big([{ label: L("XP heute", "XP today"), value: num(s.xp), sub: t(L("von {n}", "of {n}"), { n: num(s.cap) }) }, { label: L("Tage in Folge", "Days in a row"), value: num(s.streak || 0), sub: s.streak > 1 && s.streakBonus ? `+${Math.round(s.streakBonus * (s.streakBonus < 1 ? 100 : 1))} % XP` : null }]), ig.track(s.cap ? s.xp / s.cap : 0), h("div", { class: "pt-gap" }, ig.meter(L("Nächste XP", "Next XP"), fp.blockMs ? (fp.activeMs || 0) / fp.blockMs : 0, `${clock(fp.activeMs || 0)} / ${clock(fp.blockMs || 3e5)}`)), ig.line(full ? L("Für heute ist das Limit erreicht.", "Today's limit is reached.") : fp.counting ? L(`Zählt gerade, ${fp.touches} Ballkontakte`, `Counting, ${fp.touches} touches`) : L(`+${s.blockXp} XP für je 5 Minuten mit ${fp.blockTouches} Ballkontakten`, `+${s.blockXp} XP for every 5 minutes with ${fp.blockTouches} touches`), "dim pt-gap")),
      },
      bar: { say: [say(L("Arena:", "Arena:"), name), driving ? t(L("Die Arena lädt …", "The arena is loading …")) : fp.on === false ? t(RLC.training.why.off) : t(L("Allein auf dem Platz", "Alone on the pitch"))], cta: { key: "fp/go", title: L("Freeplay", "Free play"), icon: "play", off: !!s.launching || driving, busy: !!s.launching || driving, run: start } },
    };
  }

  // -- this week: goals, records, what was played

  function weekView() {
    const s = T();
    const week = (tr() || {}).week || {};
    const goalName = (x) => (x.id === "freeplay" ? L(`${x.target} Minuten Freeplay`, `${x.target} minutes of free play`) : x.id === "heat" ? (x.target === 1 ? L("1 Heatseeker-Sieg", "1 Heatseeker win") : L(`${x.target} Heatseeker-Siege`, `${x.target} Heatseeker wins`)) : L(`Club-Drill mit Note ${x.target} oder besser`, `Club drill at grade ${x.target} or better`));
    const goals = (s.goals || []).map((x) => h("div", { class: ["pt-goal", x.claimed && "done"] }, h("i", null, x.claimed ? ctx.icon("check", 24) : null), h("div", null, h("b", null, t(goalName(x))), x.id === "drill" ? null : ig.track(x.of ? x.now / x.of : 0)), h("span", null, x.id === "drill" || x.claimed ? "" : `${x.now} / ${x.of}`), h("em", null, `+${s.goalXp} XP`)));
    const recs = Object.entries(s.records || {}).filter(([, r]) => r.best).map(([id, r]) => ig.row({ cls: "pt-maprow", art: pic((mapOf(id) || {}).image), title: (mapOf(id) || {}).name || id, sub: (drill(r.kind) || {}).name || r.kind, side: h("strong", { class: "pt-n" }, result(r.best)) }));
    const heat = RLC.training.levels.slice().reverse().find((l) => s.heat[l] && s.heat[l].best);
    if (heat) recs.push(ig.row({ art: ctx.icon("target", 28), title: "Heatseeker", sub: RLC.training.levelName[heat], side: h("strong", { class: "pt-n" }, `${s.heat[heat].best.for}–${s.heat[heat].best.against}`) }));
    const recent = (s.recent || []).filter((e) => e.kind !== "goal").map((e) => {
      const when = ago(s.today, e.date);
      if (e.kind === "drill") return ig.row({ art: grade(e.grade), title: [(drill(e.drill) || {}).name || e.drill, (mapOf(e.map) || {}).name].filter(Boolean).join(" · "), sub: [when, result(e), e.pb && t(L("Rekord", "Record"))].filter(Boolean).join(" · "), side: e.xp ? `+${e.xp} XP` : null });
      if (e.kind === "heat") return ig.row({ art: grade(e.left ? "–" : e.grade), title: "Heatseeker · " + t(RLC.training.levelName[e.level] || e.level), sub: `${when} · ${e.left ? t(L("abgebrochen", "left early")) : `${e.for}–${e.against}`}`, side: e.xp ? `+${e.xp} XP` : null });
      return ig.row({ art: grade("FP"), title: L("Freeplay", "Free play"), sub: `${when} · ${t(L("{m} Min., {n} Ballkontakte", "{m} min, {n} touches"), { m: e.minutes, n: e.touches })}`, side: e.xp ? `+${e.xp} XP` : null });
    });
    const done = (s.goals || []).filter((x) => x.claimed).length;
    return {
      left: { title: L("Wochenziele", "Weekly goals"), nodes: [h("div", { class: "g-panel g-glass mv" }, ig.big([{ label: L("Geschafft", "Done"), value: `${done} / ${goals.length}` }, { label: L("XP heute", "XP today"), value: num(s.xp), sub: t(L("von {n}", "of {n}"), { n: num(s.cap) }) }, week.daysLeft ? { label: L("Neue Woche", "New week"), value: num(week.daysLeft), sub: t(week.daysLeft === 1 ? L("Tag", "day") : L("Tage", "days")) } : null])), h("div", { class: "pt-goals g-panel g-glass mv" }, goals)] },
      right: {
        nodes: recs.length || recent.length
          ? ig.scroll("week", recent.length ? [ig.sec(L("Zuletzt", "Recently")), h("div", { class: "g-cards g-rows" }, recent)] : null, recs.length ? [ig.sec(L("Rekorde", "Records")), h("div", { class: "g-cards g-rows" }, recs)] : null)
          : ig.empty("dumbbell", L("Noch nichts gespielt", "Nothing played yet"), L("Deine Rekorde und letzten Drills landen hier.", "Your records and last drills end up here.")),
      },
    };
  }

  /** a drill is on in Rocket League */
  function liveView(d) {
    const l = d.live || {};
    const m = mapOf(d.map) || {};
    return {
      title: (drill(d.running) || {}).name || L("Training", "Training"),
      sub: m.name || "",
      left: { nodes: [h("div", { class: "g-panel g-glass pt-hero" }, pic(m.image), h("div", null, h("b", null, t(L("Training läuft", "Training is on"))), l.of ? ig.meter(L("Fortschritt", "Progress"), (l.done || 0) / l.of, `${l.done || 0} / ${l.of}`) : ig.line(L("Rocket League startet den Drill.", "Rocket League starts the drill.")), l.best != null ? ig.kv([[L("Bestwert", "Best"), typeof l.best === "number" ? time(l.best) : plain(l.best)]]) : null))] },
      bar: { say: [m.name || t(L("Training", "Training"))], cta: { key: "tr/stop", title: L("Beenden", "End"), icon: "close", first: true, run: () => g("stopTrainingDrill") || training.load() } },
    };
  }

  // -- the manager's training week: five sessions, given out with left and right

  function sessions(page) {
    const x = snap().training;
    if (!x) return { left: { nodes: ig.empty("dumbbell", L("Kein Training möglich", "No training possible")) } };
    const ids = mine().playerIds.filter((id) => byId(id) && !byId(id).isUser && !byId(id).retired);
    const count = (id) => x.slots.filter((s) => s.pid === id).length;
    const used = x.slots.filter((s) => s.pid != null).length;
    const change = async (id, n) => {
      const i = n > 0 ? x.slots.findIndex((s) => s.pid == null) : x.slots.findIndex((s) => s.pid === id);
      if (i < 0) return n > 0 ? ctx.ui.toast(t(L("Alle Einheiten sind vergeben", "Every session is given out"))) : null;
      if (n > 0 && (x.held || {})[id] === "ceiling") return ctx.ui.toast(t(L("Er hat das höchste Rating", "He is at the highest rating")));
      try {
        await hub("setTraining", { index: i, pid: n > 0 ? id : null });
      } catch (e) {
        ctx.ui.toast(e.message, "error");
      }
      page.draw();
    };
    const run = async () => {
      const before = Object.fromEntries(ids.map((id) => [id, exact(id)]));
      try {
        await hub("runTraining");
        const up = ids.map((id) => [id, exact(id) - before[id]]).filter((y) => y[1] > 0.0005);
        ctx.ui.toast(up.length ? up.map(([id, v]) => `${byId(id).name} +${v.toFixed(2)}`).join(", ") : t(L("Training geschafft", "Training done")), "success");
      } catch (e) {
        ctx.ui.toast(e.message, "error");
      }
      page.load();
    };
    const dots = (n) => h("span", { class: "pt-pips" }, Array.from({ length: x.slotCount || 5 }, (_, i) => h("u", { class: i < n ? "on" : "" })));
    const f = follow({
      id: "ss", items: ids, key: (id) => id,
      node: (id, i, extra) => {
        const n = count(id);
        return stepRow({ key: extra.key, first: extra.first, i, title: byId(id).name, sub: (x.gain || {})[id] ? L(`+${x.gain[id].toFixed(2)} Rating`, `+${x.gain[id].toFixed(2)} rating`) : (x.held || {})[id] ? plain(g("trainHeldText", x.held[id])) : null, value: dots(n), step: (d) => change(id, d), run: () => change(id, 1), cls: "pt-ses" });
      },
      detail: (id) => {
        const ex = exact(id);
        const gain = (x.gain || {})[id] || 0;
        const pot = viewOf(id).potHi || byId(id).potential || 100;
        return h("div", { class: "g-panel g-glass" }, who(id, styles(id)), h("div", { class: "pt-gap" }, ig.big([{ label: L("Jetzt", "Now"), value: ex.toFixed(2) }, { label: L("Danach", "Afterwards"), value: (ex + gain).toFixed(2), cls: gain ? "up" : "" }, { label: L("Potenzial", "Potential"), value: potOf(id) }])), ig.track(pot ? ex / pot : 0), (x.held || {})[id] ? ig.line(plain(g("trainHeldText", x.held[id])), "dim pt-gap") : null);
      },
    });
    ids.forEach((id, i) => f.nodes[i].prepend(face(id)));
    return {
      sub: t(L("{n} von {m} Einheiten vergeben", "{n} of {m} sessions given out"), { n: used, m: x.slotCount }),
      left: { nodes: h("div", { class: "g-cards g-rows" }, f.nodes) },
      right: { nodes: f.detail },
      bar: { say: [[dots(used)], x.ready ? t(L("Links und rechts verteilt die Einheiten", "Left and right give out the sessions")) : t(L("Das Team braucht noch Pause", "The team still needs a break"))], cta: { key: "ss/go", title: x.ready ? L("Training starten", "Begin training") : L("Pause", "Break"), sub: x.ready ? null : t(L("Bereit ", "Ready ")) + inDays(x.daysLeft), icon: "dumbbell", off: !x.ready || !used, run }, more: used ? [ig.btn2("ss/clear", "close", L("Leeren", "Clear"), () => clearAll(page))] : [] },
    };
  }
  const exact = (id) => Number((snap().ratingExact || {})[id] || (byId(id) || {}).ratingExact || (byId(id) || {}).rating) || 0;
  const clearAll = async (page) => {
    try {
      for (const [i, s] of snap().training.slots.entries()) if (s.pid != null) await hub("setTraining", { index: i, pid: null });
    } catch (e) {
      ctx.ui.toast(e.message, "error");
    }
    page.draw();
  };

  const training = deep(
    ig.own("career-ui.training", {
      place: "training",
      mid: true,
      title: L("Training", "Training"),
      when: () => !!ig.career() && (isPlayer() ? !!(RLC.training && T() && tr()) : !!snap().training),
      load: async () => {
        if (isPlayer() && !arenas) await loadArenas();
        return {};
      },
      every: 2500,
      sig: () => {
        const s = snap();
        const x = T();
        return isPlayer() ? [x && { ...x, freeplay: { ...x.freeplay, activeMs: Math.round(((x.freeplay || {}).activeMs || 0) / 5000) } }, tr(), s.drills, s.kickoffBook, !!arenas] : [s.training, s.kickoffBook, mine().playerIds];
      },
      parts: () => {
        if (training.sub || running()) return [];
        if (isPlayer()) return [{ id: "train", title: L("Üben", "Practise") }, { id: "free", title: L("Freeplay", "Free play") }, { id: "week", title: L("Diese Woche", "This week") }];
        return [{ id: "ses", title: L("Einheiten", "Sessions") }, ...(snap().kickoffBook ? [{ id: "kick", title: L("Kickoffs", "Kickoffs") }] : [])];
      },
      // inside an area the bar lists the areas: L1/R1 go on to the next one, as they do between the parts
      mates: (page) => (isPlayer() && !running() && page.sub && page.sub.kind === "area" ? { list: areaList().map((a) => ({ id: a.id, title: a.title })), at: page.sub.id, go: (id) => id !== page.sub.id && page.open({ kind: "area", id }) } : null),
      view(v, part, page) {
        if (isPlayer()) {
          const d = running();
          if (d) return liveView(d);
          if (page.sub) return areaView(page, page.sub);
          return part === "free" ? freeView(page) : part === "week" ? weekView() : areasView(page);
        }
        return part === "kick" ? kickView(page) : sessions(page);
      },
      action(a, page) {
        if (stepping(a)) return true;
        if (a === "aux" && !isPlayer() && page.part === "ses") return clearAll(page), true;
        return false;
      },
      hints: (v, part) => (!isPlayer() && part === "ses" ? [["aux", L("Leeren", "Clear")]] : []),
    })
  );
  /**
   * The hub's tab opens the game's own training window, and a window covers every page of this menu. Here the tab is a
   * page like the others: nothing of the game has to be open for it.
   */
  const ownTab = () => {
    const tab = RLC.shell.tabs.get("career-ui.training");
    if (!tab || tab.ptOwn) return;
    const was = { render: tab.render, activate: tab.activate, isActive: tab.isActive };
    tab.ptOwn = was;
    tab.render = () => {};
    delete tab.activate;
    delete tab.isActive;
  };
  ownTab();
  RLC.shell.onChange(ownTab);
  // ------------------------------------------------------------------ the player's own staff

  const TIER = ["", "I", "II", "III"];
  const tierText = (n) => t(L("Stufe {n}", "Tier {n}"), { n: TIER[n] || n });
  const tier = (n) => h("span", { class: "pt-tier t" + n }, TIER[n] || "–");
  const sentence = (x) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : "");

  deep(
    ig.own("player-staff.staff", {
      place: "team",
      mid: true,
      title: L("Dein Team", "Your staff"),
      when: () => !!ig.career() && isPlayer() && !!RLC.playerStaff,
      load: () => RLC.playerStaff.view(),
      view(v, part, page) {
        const R = RLC.playerStaff;
        if (page.sub) return candidates(page, v, page.sub.role);
        const n = R.roles.filter((r) => v.staff[r]).length;
        const clash = (v.pending || [])[0];
        const decide = (side) => page.do(async () => mineDo("decide", { id: clash.id, side }));
        const tight = v.weekly && v.wallet < v.weekly * 2;
        const barOf = (r) =>
          clash
            ? { say: [t(L("Deine Trainer sind uneinig", "Your coaches disagree")), t(L("Wem folgst du?", "Whom do you follow?"))], cta: { key: "ps/own", title: L("Mein Coach", "My coach"), icon: "check", run: () => decide("own") }, more: [ig.btn2("ps/club", "users", L("Clubtrainer", "Club coach"), () => decide("club"))] }
            : { say: [say(L("Kosten", "Costs"), perWeek(v.weekly)), tight ? t(L("Dein Geld reicht keine zwei Wochen", "Your money lasts less than two weeks")) : say(L("Dein Lohn", "Your wage"), perWeek(v.wage))], cta: v.staff[r] ? { key: "ps/go", title: L("Schreiben", "Write"), icon: "chat", run: () => R.chat(r) } : { key: "ps/go", title: L("Kandidaten", "Candidates"), icon: "search", run: () => page.open({ role: r }) } };
        const ld = ig.listDetail({
          id: "ps", items: R.roles, key: (r) => r, card: true,
          row: (r) => {
            const p = v.staff[r];
            return { cls: "pt-role" + (p ? "" : " free"), art: ctx.icon(R.icon[r], 56), title: R.role[r], lines: [p ? `${p.name} · ${perWeek(p.wage)}` : L("Noch frei", "Still open")], side: p ? tier(p.tier) : ctx.icon("chevron", 26) };
          },
          detail: (r) => {
            const p = v.staff[r];
            const role = h("p", { class: "g-line" }, t(R.roleText[r]));
            const free = v.market[r] || [];
            if (!p) return h("div", { class: "g-panel g-glass pt-role-d" }, h("b", { class: "pt-h" }, t(R.role[r])), role, h("div", { class: "pt-gap" }, ig.kv([[L("Kandidaten", "Candidates"), num(free.length)], free.length ? [L("Lohn ab", "Wage from"), perWeek(Math.min(...free.map((c) => c.wage)))] : null])));
            return [
              h("div", { class: "g-panel g-glass pt-role-d" }, h("div", { class: "pt-p" }, tier(p.tier), h("div", null, h("b", null, p.name), h("small", null, sentence(t(R.manner[p.manner] || p.manner)) + " · " + perWeek(p.wage) + (p.unpaid ? " · " + t(L("Lohn offen", "wage owed")) : "")))), ig.meter(L("Meinung von dir", "Opinion of you"), (Math.max(-100, Math.min(100, p.opinion || 0)) + 100) / 200, t(R.opinion(p.opinion || 0))), h("p", { class: "g-line pt-gap" }, R.effect(p)), p.focused ? ig.line(L("Gerade hoch konzentriert", "Fully focused right now"), "dim") : null, p.since ? ig.kv([[L("Dabei seit", "With you since"), day(p.since)]]) : null),
              r === "social" && (v.posts || []).length ? ig.panel(L("Seine letzten Posts", "His last posts"), v.posts.slice(0, 2).map((x) => ig.line(x.text))) : null,
              acts(
                { key: "ps/swap", icon: "users", title: L("Kandidaten ansehen", "See the candidates"), run: () => page.open({ role: r }) },
                r === "social" && v.socials ? { key: "ps/pr", icon: "news", title: L("Was er postet", "What he posts"), run: () => ctx.events.emit("creator-hub:open", { page: "pr" }) } : null,
                {
                  key: "ps/fire", icon: "exit", bad: true, title: L("Entlassen", "Let go"), sub: L(`Kostet noch einen Wochenlohn, ${money(p.wage)}`, `Costs one more week's wage, ${money(p.wage)}`),
                  run: async () => (await ask(L(`${p.name} entlassen?`, `Let ${p.name} go?`), L("Wieder einstellen kannst du erst nach 7 Tagen.", "You can hire again only after 7 days."), L("Entlassen", "Let go"), "danger")) && page.do(async () => mineDo("fire", { role: r })),
                }
              ),
            ];
          },
          onPick: (r) => barNow(barOf(r)),
          run: (r) => page.open({ role: r }),
        });
        return {
          sub: t(L("{n} von {m} Stellen besetzt", "{n} of {m} roles filled"), { n, m: R.roles.length }),
          left: { nodes: ld.list },
          right: { nodes: ig.scroll("ps/d", ld.detail) },
          bar: barOf(ld.at()),
        };
      },
    })
  );
  const failed = (r) => {
    if (r && r.ok === false) throw new Error(RLC.playerStaff.error(r) || (r.error && plain(r.error)) || t(L("Das ging nicht", "That did not work")));
    return null;
  };
  /** something with your own staff, then the game's state again (wages come out of your money) */
  const mineDo = async (action, payload) => {
    failed(await RLC.playerStaff.invoke(action, payload));
    await fresh();
    return null;
  };
  function candidates(page, v, role) {
    const R = RLC.playerStaff;
    const now = v.staff[role];
    const list = v.market[role] || [];
    const foot = v.marketNext ? t(L("Neue Gesichter ab {d}", "New faces from {d}"), { d: day(v.marketNext) }) : "";
    if (!list.length) return { title: R.role[role], left: { nodes: ig.empty("users", L("Diesen Monat niemand mehr", "Nobody else this month"), foot) } };
    const cost = (c) => c.wage + (now ? now.wage : 0);
    const hire = async (c) => {
      if (c.former && !c.ready) return;
      const ok = await ask(L(`${c.name} einstellen?`, `Hire ${c.name}?`), now ? L(`Kostet jetzt ${money(cost(c))}, mit Abfindung für ${now.name}. Danach ${perWeek(c.wage)}.`, `Costs ${money(cost(c))} now, with severance for ${now.name}. Then ${perWeek(c.wage)}.`) : L(`Kostet jetzt ${money(c.wage)}, danach ${perWeek(c.wage)}.`, `Costs ${money(c.wage)} now, then ${perWeek(c.wage)}.`), L("Einstellen", "Hire"));
      if (!ok) return;
      let worked = false;
      await page.do(async () => {
        await mineDo("hire", { role, id: c.id });
        worked = true;
      }, L(`${c.name} ist dabei`, `${c.name} has joined`));
      if (worked) page.open(null);
    };
    const barOf = (c) => ({ say: [say(L("Jetzt", "Now"), money(cost(c))), say(L("Danach", "Then"), perWeek(c.wage))], cta: { key: "ps/hire", title: L("Einstellen", "Hire"), icon: "check", off: (c.former && !c.ready) || v.wallet < cost(c), sub: c.former && !c.ready ? t(L("Wieder ", "Again ")) + inDays(c.left) : v.wallet < cost(c) ? t(L("Zu wenig Geld", "Not enough money")) : null, run: () => hire(c) } });
    const ld = ig.listDetail({
      id: "ps/" + role, items: list, key: (c) => c.id,
      row: (c) => ({ cls: "pt-tall", art: tier(c.tier), title: c.name, sub: c.former ? L("War schon bei dir", "Worked for you before") : sentence(t(R.manner[c.manner] || c.manner)), side: perWeek(c.wage) }),
      detail: (c) => [
        h("div", { class: "g-panel g-glass pt-role-d" }, h("div", { class: "pt-p" }, tier(c.tier), h("div", null, h("b", null, c.name), h("small", null, tierText(c.tier) + " · " + sentence(t(R.manner[c.manner] || c.manner))))), h("p", { class: "g-line pt-gap" }, t(R.roleText[role])), c.effects ? h("p", { class: "g-line pt-gap g-up" }, R.effect(c)) : null, ig.kv([[L("Einstand", "Signing"), money(c.wage)], now ? [L("Abfindung", "Severance"), money(now.wage)] : null, [L("Dein Geld danach", "Your money afterwards"), money(v.wallet - cost(c)), v.wallet < cost(c) ? "bad" : ""]])),
        now ? ig.panel(L("Jetzt bei dir", "With you now"), h("div", { class: "pt-p s" }, tier(now.tier), h("div", null, h("b", null, now.name), h("small", null, perWeek(now.wage)))), h("p", { class: "g-line pt-gap" }, R.effect(now))) : null,
      ],
      onPick: (c) => barNow(barOf(c)),
      run: hire,
    });
    return { title: R.role[role], sub: foot, left: { nodes: ig.scroll("ps/c", ld.list) }, right: { nodes: ld.detail }, bar: barOf(ld.at()) };
  }

  // ------------------------------------------------------------------ the club's staff (manager)

  const staffDo = (page, action, payload, ok) =>
    page.do(async () => {
      const r = await RLC.staff.invoke(action, payload);
      if (!r || !r.ok) throw new Error(plain((r && r.error) || t(L("Das ging nicht", "That did not work"))));
      await fresh();
    }, ok);
  const letGo = async (page, m) => (await ask(L(`${m.name} entlassen?`, `Let ${m.name} go?`), L("Er verlässt den Club sofort.", "He leaves the club straight away."), L("Entlassen", "Let go"), "danger")) && staffDo(page, "fire", { id: m.id }, L("Entlassen", "Let go"));

  deep(
    ig.own("staff.overview", {
      place: "team",
      mid: true,
      title: L("Staff", "Staff"),
      when: () => !!ig.career() && !isPlayer() && !!RLC.staff,
      load: () => RLC.staff.view(),
      view(v, part, page) {
        if (page.sub) return page.sub.role === "others" ? otherStaff(page, v) : staffRole(page, v, v.roles.find((r) => r.key === page.sub.role));
        const items = [...v.roles, ...(v.others.length ? [{ key: "others", icon: "users", name: L("Weitere", "Others"), summary: L("Aus einer älteren Staff-Mod. Sie kosten Lohn, wirken hier aber nicht.", "From an older staff mod. They cost wages but have no effect here."), max: 99, hired: v.others, tiers: [] }] : [])];
        const filled = v.roles.filter((r) => r.hired.length).length;
        const ld = ig.listDetail({
          id: "st", items, key: (r) => r.key,
          row: (r) => {
            const top = r.hired.reduce((m, x) => Math.max(m, x.tier || 0), 0);
            return { cls: r.hired.length ? "" : "pt-free", art: ctx.icon(r.icon, 32), title: r.name, sub: r.hired.length ? r.hired.map((x) => x.name).join(", ") : L("Noch frei", "Still open"), side: top ? tier(top) : ctx.icon("chevron", 24) };
          },
          detail: (r) => [
            h("div", { class: "g-panel g-glass pt-role-d" }, h("b", { class: "pt-h" }, t(r.name)), h("p", { class: "g-line" }, t(r.summary))),
            r.hired.length ? r.hired.map((m) => h("div", { class: "g-panel g-glass" }, h("div", { class: "pt-p s" }, m.tier ? tier(m.tier) : null, h("div", null, h("b", null, m.name), h("small", null, [perWeek(m.wage), RLC.staff.busy(m)].filter(Boolean).join(" · ")))), m.effect ? h("p", { class: "g-line pt-gap" }, t(m.effect)) : null)) : null,
            acts({ key: "st/open", main: !r.hired.length, icon: r.hired.length ? "gear" : "search", title: r.hired.length ? L("Verwalten", "Manage") : L("Einstellen", "Hire"), run: () => page.open({ role: r.key }) }),
          ],
          run: (r) => page.open({ role: r.key }),
        });
        return {
          sub: t(L("{n} von {m} Rollen besetzt", "{n} of {m} roles filled"), { n: filled, m: v.roles.length }),
          left: { nodes: ig.scroll("st", ld.list) },
          right: { nodes: ig.scroll("st/d", ld.detail) },
          bar: { say: [say(L("Kosten", "Costs"), perWeek(v.staffWages)), say(L("Platz im Gehaltsbudget", "Room in the wage budget"), money(v.wageRoom))], cta: { key: "st/hq", title: v.hq.tier ? L("HQ", "HQ") : L("HQ bauen", "Get an HQ"), icon: "home", sub: v.hq.tier ? v.hq.name : t(L("Öffnet bessere Stufen", "Opens better tiers")), run: () => ig.toHq() } },
        };
      },
      action: (a) => stepping(a),
    })
  );
  function staffRole(page, v, r) {
    if (!r) return null;
    const one = r.max === 1;
    const now = one && r.hired[0] ? r.hired[0].tier : 0;
    const full = !one && r.hired.length >= r.max;
    const hire = async (x, m) => {
      if (x.locked || (!m && (now === x.tier || full))) return;
      if (now > x.tier && !(await ask(L(`Auf Stufe ${TIER[x.tier]} zurückgehen?`, `Go down to tier ${TIER[x.tier]}?`), L("Das kostet weniger Lohn, wirkt aber schwächer.", "It costs less but does less."), L("Zurückstufen", "Downgrade")))) return;
      // a press on a tier is how one looks at it with the mouse: money never goes without a question
      if (now <= x.tier && x.fee && !(await ask(t(word(x)) + "?", t(L("Handgeld {m}", "Signing fee {m}"), { m: money(x.fee) }) + " · " + perWeek(x.wage), word(x)))) return;
      staffDo(page, "hire", { role: r.key, tier: x.tier, memberId: m ? m.id : undefined }, L("Eingestellt", "Hired"));
    };
    const word = (x) => (now === x.tier ? L("Aktuelle Stufe", "Current tier") : x.locked ? L("Gesperrt", "Locked") : full ? L("Alle Plätze besetzt", "All places taken") : now ? (x.tier > now ? L("Aufsteigen", "Upgrade") : L("Zurückstufen", "Downgrade")) : L("Einstellen", "Hire"));
    const barOf = (x) => ({ say: [say(perWeek(x.wage), ""), x.locked ? t(L("Braucht als HQ: {n}", "Needs as HQ: {n}"), { n: own(x.needName) }) : x.fee ? say(L("Handgeld", "Signing fee"), money(x.fee)) : t(L("Kein Handgeld", "No signing fee"))], cta: x.locked ? { key: "sr/go", title: L("Zum HQ", "To the HQ"), icon: "home", run: () => ig.toHq() } : { key: "sr/go", title: word(x), icon: "check", off: full || now === x.tier, run: () => hire(x) } });
    const f = follow({
      id: "sr/" + r.key, items: r.tiers, key: (x) => x.tier,
      node: (x, i, extra) => button(["pt-tierc g-glass mv", x.locked && "locked", now === x.tier && "now"], { ...extra, i }, tier(x.tier), h("span", { class: "pt-tx" }, h("b", null, t(x.effect).split(" · ").map((y) => h("i", null, sentence(y)))), h("small", null, [perWeek(x.wage), x.locked ? t(L("Braucht: {n}", "Needs: {n}"), { n: own(x.needName) }) : x.fee ? t(L("Handgeld {m}", "Signing fee {m}"), { m: money(x.fee) }) : null].filter(Boolean).join(" · "))), now === x.tier ? ig.tag(L("Jetzt", "Now")) : null),
      detail: () => [],
      onPick: (x) => barNow(barOf(x)),
      run: (x) => hire(x),
    });
    const people = r.hired.map((m) => {
      const next = !one && m.tier < 3 ? r.tiers[m.tier] : null;
      return h("div", { class: "g-panel g-glass mv" }, h("div", { class: "pt-p" }, tier(m.tier), h("div", null, h("b", null, m.name), h("small", null, [perWeek(m.wage), RLC.staff.busy(m)].filter(Boolean).join(" · ")))), acts(next ? { key: "sr/up" + m.id, icon: "forward", title: L(`Auf Stufe ${TIER[next.tier]}`, `To tier ${TIER[next.tier]}`), sub: next.locked ? L(`Braucht: ${own(next.needName)}`, `Needs: ${own(next.needName)}`) : `${perWeek(next.wage)} · ${money(next.fee)}`, off: next.locked, run: () => hire(next, m) } : null, { key: "sr/fire" + m.id, icon: "exit", bad: true, title: L("Entlassen", "Let go"), off: !!m.busy, run: () => letGo(page, m) }));
    });
    const set = [];
    const onoff = (x) => (x ? L("An", "On") : L("Aus", "Off"));
    if (r.key === "assistant_coach" && r.hired.length) {
      set.push(stepRow({ key: "sr/auto", title: L("Training von selbst", "Automatic training"), sub: L(`Sobald die ${v.cooldown} Tage Pause vorbei sind`, `As soon as the ${v.cooldown}-day break is over`), value: onoff(v.autoTrain), step: () => staffDo(page, "autoTrain", { autoTrain: !v.autoTrain }) }));
      if (r.hired[0].tier >= 2) set.push(stepRow({ key: "sr/fill", title: L("Leere Plätze füllen", "Fill empty slots"), sub: L("Mit dem meisten Potenzial", "With the most potential"), value: onoff(v.autoFill), step: () => staffDo(page, "autoTrain", { autoFill: !v.autoFill }) }));
    }
    if (r.key === "playstyle_coach") {
      const keys = v.styles.map((x) => x.key);
      if (v.stylesOn) set.push(stepRow({ key: "sr/style", title: L("Schwerpunkt", "Focus"), sub: n1(v.styleCount, "{n} Spieler passt dazu", "{n} Spieler passen dazu", "{n} player matches", "{n} players match"), value: own((v.styles.find((x) => x.key === v.styleFocus) || {}).name) || "–", step: (n) => staffDo(page, "styleFocus", { style: swap(keys, v.styleFocus, n) }) }));
      else set.push(note(t(L("Spielstile gibt es mit dem Bot-System V2, V3 und den Community-Bots.", "Playstyles come with bot system V2, V3 and the community bots."))));
    }
    return {
      title: r.name,
      sub: one ? (r.hired.length ? r.hired[0].name : t(L("Noch frei", "Still open"))) : t(L("{n} von {m} Plätzen besetzt", "{n} of {m} places taken"), { n: r.hired.length, m: r.max }),
      left: { nodes: h("div", { class: "g-cards pt-tiers" }, f.nodes) },
      right: { nodes: ig.scroll("sr", people.length ? null : h("div", { class: "g-panel g-glass mv" }, h("p", { class: "g-line" }, t(r.summary))), people, set.length ? h("div", { class: "g-cards g-rows" }, set) : null) },
      bar: barOf(f.at()),
    };
  }
  function otherStaff(page, v) {
    if (!v.others.length) return { title: L("Weitere", "Others"), left: { nodes: ig.empty("users", L("Niemand mehr", "Nobody left")) } };
    return { title: L("Weitere", "Others"), sub: t(L("Sie kosten Lohn, wirken hier aber nicht", "They cost wages but have no effect here")), left: { nodes: h("div", { class: "g-cards g-rows" }, v.others.map((m, i) => ig.row({ key: "so/" + m.id, i, first: !i, art: ctx.icon("user", 30), title: m.name, sub: m.role, side: [perWeek(m.wage), ctx.icon("exit", 22)], run: () => letGo(page, m) }))) } };
  }

  // ------------------------------------------------------------------ the youth academy

  const rate = (v) => (Number(v) || 0).toFixed(1);
  const share = (v) => Math.round((v || 0) * 100) + " %";
  const yaDo = (page, action, payload, ok) =>
    page.do(async () => {
      const r = await RLC.youthAcademy.invoke(action, payload);
      if (!r || !r.ok) throw new Error(plain((r && r.error) || t(L("Das ging nicht", "That did not work"))));
      await fresh();
    }, ok);
  let focus = "balanced";

  const academy = deep(
    ig.own("youth-academy.main", {
      place: "team",
      mid: true,
      title: L("Akademie", "Academy"),
      when: () => !!ig.career() && !isPlayer() && !!RLC.youthAcademy,
      load: () => RLC.youthAcademy.view(),
      sub: (v) => (v ? t(L("{a} von {b} Plätzen belegt", "{a} of {b} places taken"), { a: v.prospects.filter((p) => p.status === "academy").length, b: v.places }) : ""),
      parts: (v) => {
        if (academy.sub || !v.level) return [];
        const n = v.prospects.filter((p) => p.status === "report").length;
        return [{ id: "in", title: L("Talente", "Prospects") }, { id: "report", title: L("Berichte", "Reports"), badge: n || null }, { id: "search", title: L("Suche", "Search") }, { id: "grad", title: L("Absolventen", "Graduates") }, { id: "house", title: L("Ausbau", "Facility") }];
      },
      view(v, part, page) {
        if (!v.level) return build(page, v);
        if (part === "report") return prospects(page, v, "report");
        if (part === "search") return search(page, v);
        if (part === "grad") return graduates(page, v);
        if (part === "house") return facility(page, v);
        return prospects(page, v, "academy");
      },
      action: (a) => stepping(a),
    })
  );
  const facts = (l, exp) => ig.big([{ label: L("Plätze", "Places"), value: num(l.places) }, { label: L("Pro Monat", "Per month"), value: "+" + ((exp || 0) * 4).toFixed(2), sub: t(L("Rating je Talent", "rating per prospect")) }, { label: L("Bis Potenzial", "Potential up to"), value: num(l.cap) }]);
  function build(page, v) {
    const l = v.levels[0];
    const can = v.budget >= v.nextPrice;
    return {
      sub: t(L("Dein eigener Nachwuchs", "Your own young talent")),
      left: {
        nodes: h("div", { class: "g-cards" }, [[ "search", L("Finden", "Find"), L("Deine Scouts bringen 15- und 16-Jährige", "Your scouts bring 15 and 16 year olds"), L(`${v.intakeCount} Sichtungen pro Saison`, `${v.intakeCount} intakes a season`)], ["dumbbell", L("Ausbilden", "Develop"), L("Sie werden jede Woche besser", "They get better every week"), L(`Bis sie ${v.leaveAge} sind`, `Until they are ${v.leaveAge}`)], ["edit", L("Verpflichten", "Sign"), L("Profivertrag oder Leihe", "Pro contract or loan"), null]].map(([icon, title, a, b], i) => h("div", { class: "g-card g-glass mv", style: { "--i": i } }, h("span", { class: "g-art" }, ctx.icon(icon, 60)), h("span", { class: "g-txt" }, h("b", null, t(title).toUpperCase()), h("span", { class: "l1" }, t(a)), b ? h("span", null, t(b)) : null)))),
      },
      right: { nodes: ig.panel(L("Stufe 1", "Level 1"), facts(l, v.expectedWeek), h("div", { class: "pt-gap" }, ig.kv([[L("Unterhalt", "Upkeep"), perWeek(l.upkeep)], [L("Je Talent", "Per prospect"), perWeek(v.prospectUpkeep)], [L("Weitere Plätze ab", "More places from"), money(v.placeFrom)], v.discount ? [L("Rabatt vom Ingenieur", "Engineer's discount"), "−" + share(v.discount), "good"] : null, [L("Dein Budget", "Your budget"), money(v.budget), can ? "" : "bad"]]))) },
      bar: { say: [say(L("Baukosten", "Cost"), money(v.nextPrice)), can ? t(L("Sofort fertig", "Ready straight away")) : t(L("Dir fehlen {m}", "You are {m} short"), { m: money(v.nextPrice - v.budget) })], cta: { key: "ya/build", first: true, title: L("Akademie bauen", "Build the academy"), icon: "home", off: !can, run: async () => (await ask(L("Akademie bauen?", "Build the academy?"), L(`Kostet ${money(v.nextPrice)}.`, `Costs ${money(v.nextPrice)}.`), L("Bauen", "Build"))) && yaDo(page, "build", {}, L("Die Akademie steht", "The academy is built")) } },
    };
  }
  /** a young one: his rating now and how far he may get, as one bar */
  const range = (now, lo, hi) => {
    const at = (x) => Math.max(0, Math.min(100, ((x - 40) / 60) * 100));
    return h("div", { class: "pt-range" }, h("i", { style: { width: at(now) + "%" } }), h("u", { style: { left: at(lo) + "%", width: Math.max(1.5, at(hi) - at(lo)) + "%" } }));
  };
  function prospects(page, v, kind) {
    const list = v.prospects.filter((p) => p.status === kind);
    const inside = v.prospects.filter((p) => p.status === "academy").length;
    const report = kind === "report";
    if (!list.length) return { left: { nodes: ig.empty(report ? "inbox" : "users", report ? L("Keine offenen Berichte", "No open reports") : L("Die Akademie ist leer", "The academy is empty"), report ? L("Schick Scouts auf Talentsuche.", "Send scouts to look for talent.") : L("Nimm Talente aus den Berichten auf.", "Take prospects from the reports.")) }, bar: { say: [say(L("Plätze", "Places"), `${inside} / ${v.places}`)], cta: { key: "ya/to", first: true, icon: "search", title: L("Talentsuche", "Talent search"), run: () => page.go("search") } } };
    const full = report ? inside >= v.places : v.squad >= v.rosterMax;
    const nowOf = (p) => (report ? (p.ratingLo + p.ratingHi) / 2 : p.rating);
    const main = (p) => (full ? null : report ? yaDo(page, "enroll", { id: p.id }, L(`${p.name} ist in der Akademie`, `${p.name} joined the academy`)) : yaDo(page, "sign", { id: p.id }, L(`${p.name} hat einen Profivertrag`, `${p.name} signed a pro contract`)));
    const away = async (p) => (report || (await ask(L(`${p.name} entlassen?`, `Release ${p.name}?`), L("Er verlässt die Akademie für immer.", "He leaves the academy for good."), L("Entlassen", "Release"), "danger"))) && yaDo(page, "release", { id: p.id }, report ? L("Bericht abgelegt", "Report dismissed") : L("Entlassen", "Released"));
    const barOf = (p) => ({ say: [p.name, report ? say(L("Plätze", "Places"), `${inside} / ${v.places}`) : say(L("Kader", "Squad"), `${v.squad} / ${v.rosterMax}`)], cta: { key: "ya/go", title: report ? L("Aufnehmen", "Take in") : L("Profivertrag", "Pro contract"), icon: "check", off: full, sub: full ? t(report ? L("Akademie voll", "Academy full") : L("Kader voll", "Squad full")) : !report && p.wage != null ? perWeek(p.wage) : null, run: () => main(p) }, more: [ig.btn2("ya/no", "close", report ? L("Ablehnen", "Dismiss") : L("Entlassen", "Release"), () => away(p))] });
    const ld = ig.listDetail({
      id: "ya/" + kind, items: list, key: (p) => p.id,
      row: (p) => ({ cls: "pt-tall", art: h("span", { class: "ig-photo pt-noface" }, h("b", null, initials(p.name))), title: p.name, sub: h("span", null, dots(n1(p.age, "{n} Jahre", "{n} Jahre", "{n} years", "{n} years"), flag(p.nation))), side: h("span", { class: "pt-up" }, h("b", null, report ? span(p.ratingLo, p.ratingHi) : rate(p.rating)), h("small", null, "→ " + span(p.estLo, p.estHi))) }),
      detail: (p) => h("div", { class: "g-panel g-glass" }, h("div", { class: "pt-who" }, h("span", { class: "ig-photo pt-noface" }, h("b", null, initials(p.name))), h("div", null, h("b", null, p.name), h("span", null, dots(n1(p.age, "{n} Jahre", "{n} Jahre", "{n} years", "{n} years"), flag(p.nation))))), h("div", { class: "pt-gap" }, ig.big([{ label: L("Rating", "Rating"), value: report ? span(p.ratingLo, p.ratingHi) : rate(p.rating) }, { label: L("Potenzial", "Potential"), value: span(p.estLo, p.estHi), sub: t(L("geschätzt", "estimated")) }])), range(nowOf(p), p.estLo, p.estHi), h("div", { class: "pt-gap" }, ig.kv([p.expectedWeek != null ? [L("In einem halben Jahr", "In half a year"), "+" + (p.expectedWeek * 26).toFixed(1)] : null, !report ? [L("Bisher verbessert", "Improved so far"), "+" + (p.gained || 0).toFixed(2) + (p.lastGain ? t(L(", letzte Woche +{g}", ", last week +{g}"), { g: p.lastGain.toFixed(2) }) : ""), "good"] : null, !report ? [L("In der Akademie", "In the academy"), n1(p.week || 0, "{n} Woche", "{n} Wochen", "{n} week", "{n} weeks")] : [L("Kosten", "Cost"), perWeek(v.upkeep.perProspect)], [L("Gefunden von", "Found by"), p.scoutName || "–"], [L("Muss gehen mit", "Has to leave at"), String(v.leaveAge)]]))),
      onPick: (p) => barNow(barOf(p)),
      run: main,
    });
    return { left: { nodes: ig.scroll("ya/" + kind, ld.list) }, right: { nodes: ld.detail }, bar: barOf(ld.at()) };
  }
  function search(page, v) {
    const p = v.plan;
    const open = !!(p && p.open);
    const names = v.focus.map((f) => f.key);
    const at = v.focus.find((f) => f.key === focus) || v.focus[0];
    const state = (s) => (s.search ? L(`Sucht bis ${day(s.search.endDate)}`, `Searching until ${day(s.search.endDate)}`) : s.busy === "job" ? (s.watching ? L(`Beobachtet ${s.watching}`, `Watching ${s.watching}`) : L("Unterwegs", "Away")) : s.busy ? L("Beschäftigt", "Busy") : L(`Schätzt auf ±${s.academy} genau`, `Judges within ±${s.academy}`));
    const send = async (s) => {
      if (s.search) return (await ask(L("Suche abbrechen?", "Cancel the search?"), L(`${s.name} kommt ohne Bericht zurück.`, `${s.name} comes back without a report.`), L("Abbrechen", "Cancel the search"), "danger")) && yaDo(page, "cancelSearch", { id: s.search.id }, L("Suche abgebrochen", "Search cancelled"));
      if (s.busy) return;
      if (!open) return ctx.ui.toast(p ? t(L("Die Scouts können ab {d} los", "Scouts can go from {d}"), { d: day(p.opens) }) : t(L("Die nächste Sichtung kommt in der neuen Saison", "The next intake comes next season")));
      return yaDo(page, "search", { scoutId: s.id, focus }, L(`${s.name} ist unterwegs`, `${s.name} is on the way`));
    };
    const FOCUS = { balanced: L("Von allem etwas", "A bit of everything"), talent: L("Viel Potenzial, noch roh", "High potential, still raw"), ready: L("Schon gut, weniger Luft nach oben", "Good already, less room to grow") };
    return {
      left: {
        nodes: [
          h("div", { class: "g-cards g-rows" }, stepRow({ key: "ya/focus", first: true, title: L("Gesucht wird", "Looking for"), sub: FOCUS[focus], value: at ? at.name : "–", step: (n) => ((focus = swap(names, focus, n)), page.draw()) })),
          h("div", { class: "pt-k" }, t(L("Wen schickst du los?", "Who do you send?"))),
          v.scouts.length ? h("div", { class: "g-cards g-rows" }, v.scouts.map((s, i) => ig.row({ key: "ya/s" + s.id, i: i + 1, art: tier(s.tier), title: s.name, sub: state(s), side: s.search ? L("Abbrechen", "Cancel") : s.busy ? null : open ? h("strong", { class: "pt-go" }, t(L("Losschicken", "Send"))) : null, run: () => send(s) }))) : ig.row({ key: "ya/hire", art: ctx.icon("search", 30), title: L("Du hast keine Scouts", "You have no scouts"), sub: L("Stell unter Staff welche ein", "Hire some under Staff"), side: ctx.icon("chevron", 24), run: () => go("staff.overview") }),
        ],
      },
      right: { nodes: [ig.panel(L("Sichtungen dieser Saison", "Intakes this season"), h("div", { class: "pt-days" }, (v.intakes || []).map((x) => h("div", { class: [x.past && "past", p && p.intake === x.date && "next"] }, x.past ? ctx.icon("check", 24) : ctx.icon("calendar", 24), h("b", null, day(x.date))))), ig.line(!p ? L("Die nächste kommt in der neuen Saison.", "The next one comes next season.") : open ? L(`Scouts können jetzt los, noch ${p.days} Tage.`, `Scouts can go now, ${p.days} days left.`) : L(`Scouts können ab ${day(p.opens)} los.`, `Scouts can go from ${day(p.opens)}.`), "pt-gap")), ig.panel(null, ig.kv([[L("Kosten je Suche", "Cost per search"), money(v.searchFee)], [L("Beste Funde", "Best finds"), t(L("Potenzial bis {n}", "Potential up to {n}"), { n: v.potentialCap })]]), ig.line(L("Wer früh losgeht, findet eher zwei Talente.", "Scouts sent early find two prospects more often."), "dim"))] },
    };
  }
  function graduates(page, v) {
    const list = v.graduates.filter((x) => x.here).reverse();
    const lm = v.loanManager;
    if (page.sub) {
      const x = list.find((y) => y.playerId === page.sub.id);
      if (x && x.canLoan) return loans(page, v, x);
    }
    if (!list.length) return { left: { nodes: ig.empty("star", L("Noch keine Absolventen im Kader", "No graduates in the squad yet"), L("Gib einem Talent einen Profivertrag.", "Give a prospect a pro contract.")) } };
    const ld = ig.listDetail({
      id: "ya/g", items: list, key: (x) => x.playerId,
      row: (x) => ({ cls: "pt-tall", art: face(x.playerId), title: x.name, sub: x.loan ? L(`Verliehen an ${x.loan.hostName}`, `On loan at ${x.loan.hostName}`) : L(`${x.age} Jahre`, `${x.age} years`), side: h("strong", { class: "pt-n" }, rate(x.rating)) }),
      detail: (x) => {
        const l = x.loan;
        const past = v.history.filter((y) => y.name === x.name);
        return [
          h("div", { class: "g-panel g-glass" }, who(x.playerId), h("div", { class: "pt-gap" }, ig.kv([[L("Seit der Akademie", "Since the academy"), "+" + rate(x.rating - x.fromRating), "good"], x.wage != null ? [L("Gehalt", "Wage"), perWeek(x.wage)] : null, [L("Profi seit", "Pro since"), day(x.signedOn)]]))),
          l ? ig.panel(L("Leihe", "Loan"), ig.kv([[L("Club", "Club"), l.hostName], [L("Bis", "Until"), day(l.endDate)], [L("Spiele", "Matches"), t(L("{g}, {w} Siege", "{g}, {w} wins"), { g: l.games, w: l.wins })], [L("Verbessert", "Improved"), "+" + (l.gained || 0).toFixed(2), "good"]])) : null,
          past.length ? ig.panel(L("Frühere Leihen", "Past loans"), past.map((y) => ig.line(`${y.hostName} · ${t(L("{g} Spiele", "{g} matches"), { g: y.games })} · +${(y.gained || 0).toFixed(2)}`))) : null,
          acts(
            l ? { key: "ya/back", icon: "back", title: L("Zurückholen", "Recall"), run: () => yaDo(page, "recall", { playerId: x.playerId }, L(`${x.name} ist zurück`, `${x.name} is back`)) } : { key: "ya/loan", icon: "forward", main: x.canLoan, title: L("Verleihen", "Loan out"), off: !x.canLoan, sub: x.canLoan ? null : lm ? x.loanBlock || L("Gerade nicht möglich", "Not possible right now") : L("Dafür brauchst du einen Leihmanager", "You need a loan manager for this"), run: () => page.open({ id: x.playerId }) },
            lm ? null : { key: "ya/lm", icon: "users", title: L("Leihmanager einstellen", "Hire a loan manager"), run: () => go("staff.overview") }
          ),
        ];
      },
      run: (x) => (x.canLoan && !x.loan ? page.open({ id: x.playerId }) : null),
    });
    return { sub: lm ? t(L("{n} von {m} Leihen belegt", "{n} of {m} loans in use"), { n: v.loans.length, m: lm.capacity }) : null, left: { nodes: ig.scroll("ya/g", ld.list) }, right: { nodes: ig.scroll("ya/gd", ld.detail) } };
  }
  function loans(page, v, x) {
    const send = async (o) => {
      let ok = false;
      await yaDo(page, "loan", { playerId: x.playerId, hostId: o.hostId, weeks: o.weeks }, L(`${x.name} geht zu ${o.hostName}`, `${x.name} joins ${o.hostName}`)).then(() => (ok = true));
      if (ok) page.open(null);
    };
    const barOf = (o) => ({ say: [o.hostName, n1(o.weeks, "{n} Woche", "{n} Wochen", "{n} week", "{n} weeks")], cta: { key: "ln/go", title: L("Verleihen", "Loan out"), icon: "check", run: () => send(o) } });
    const ld = ig.listDetail({
      id: "ln" + x.playerId, items: x.offers || [], key: (o) => o.hostId,
      row: (o) => ({ cls: "pt-tall", art: teamCrest(o.hostId), title: o.hostName, sub: o.playtimeName, side: "+" + (o.expected || 0).toFixed(2) }),
      detail: (o) => h("div", { class: "g-panel g-glass" }, h("div", { class: "pt-club" }, teamCrest(o.hostId), h("b", null, o.hostName)), h("div", { class: "pt-gap" }, ig.kv([[L("Rolle", "Role"), o.playtimeName], [L("Dauer", "Length"), n1(o.weeks, "{n} Woche", "{n} Wochen", "{n} week", "{n} weeks")], [L("Spiele geplant", "Matches scheduled"), num(o.games || 0)], [L("Erwartet", "Expected"), "+" + (o.expected || 0).toFixed(2), "good"]])), ig.line(L("Er bleibt bei dir unter Vertrag, fehlt aber so lange im Kader.", "He stays under contract with you but is out of the squad until then."), "dim pt-gap")),
      onPick: (o) => barNow(barOf(o)),
      run: send,
    });
    if (!(x.offers || []).length) return { title: x.name, left: { nodes: ig.empty("search", L("Diese Woche kein Angebot", "No offer this week")) } };
    return { title: x.name, sub: t(L("Angebote dieser Woche", "This week's offers")), left: { nodes: ig.scroll("ln", ld.list) }, right: { nodes: ld.detail }, bar: barOf(ld.at()) };
  }
  function facility(page, v) {
    const now = v.levels[v.level - 1];
    const next = v.level < v.maxLevel ? v.levels[v.level] : null;
    const can = next && v.budget >= v.nextPrice;
    const buy = async (what, price, ok) => (await ask(what, L(`Kostet ${money(price)}.`, `Costs ${money(price)}.`), L("Bauen", "Build"))) && ok();
    return {
      left: {
        nodes: [
          h("div", { class: "g-panel g-glass mv" }, h("div", { class: "pt-level" }, h("b", null, t(L("Stufe {n}", "Level {n}"), { n: v.level })), h("span", { class: "pt-steps" }, Array.from({ length: v.maxLevel }, (_, i) => h("i", { class: i < v.level ? "on" : "" })))), facts({ places: v.places, cap: v.potentialCap }, v.expectedWeek)),
          ig.panel(L("Unterhalt pro Woche", "Upkeep per week"), ig.kv([[L("Anlage", "Facility"), money(v.upkeep.facility)], v.extraPlaces ? [L("Gekaufte Plätze", "Places bought"), money(v.upkeep.places)] : null, [L("Talente", "Prospects"), money(v.upkeep.prospects)], [L("Zusammen", "Total"), money(v.upkeep.total)]]), v.coach ? ig.line(L("Mit Nachwuchstrainer entwickeln sie sich schneller.", "With a youth coach they develop faster."), "dim pt-gap") : null),
        ],
      },
      right: { nodes: [next ? ig.panel(L(`Stufe ${v.level + 1}`, `Level ${v.level + 1}`), facts({ places: next.places + (v.extraPlaces || 0), cap: next.cap }, v.expectedNext), h("div", { class: "pt-gap" }, ig.kv([[L("Kosten", "Cost"), money(v.nextPrice), can ? "" : "bad"], [L("Unterhalt", "Upkeep"), perWeek(next.upkeep)]]))) : ig.empty("check", L("Voll ausgebaut", "Fully built")), v.placePrice != null ? acts({ key: "ya/place", icon: "users", title: L("Einen Platz mehr", "One more place"), sub: L(`${money(v.placePrice)}, dann ${perWeek(v.upkeep.perPlace)}`, `${money(v.placePrice)}, then ${perWeek(v.upkeep.perPlace)}`), off: v.budget < v.placePrice, run: () => buy(L("Einen Platz mehr?", "One more place?"), v.placePrice, () => yaDo(page, "addPlace", {}, L("Ein Platz mehr", "One more place"))) }) : null] },
      bar: next ? { say: [say(L("Budget", "Budget"), money(v.budget)), can ? null : t(L("Dir fehlen {m}", "You are {m} short"), { m: money(v.nextPrice - v.budget) })], cta: { key: "ya/up", first: true, title: L("Ausbauen", "Upgrade"), icon: "home", sub: money(v.nextPrice), off: !can, run: () => buy(L(`Auf Stufe ${v.level + 1} ausbauen?`, `Upgrade to level ${v.level + 1}?`), v.nextPrice, () => yaDo(page, "build", {}, L("Ausgebaut", "Upgraded"))) } } : undefined,
    };
  }

  // ------------------------------------------------------------------ transfers

  const EMPTY = { name: "", status: "all", region: "", nation: "", style: "", rating: 0, age: 0, scouted: false };
  let find = { ...EMPTY };
  let found = { key: "", list: [], total: 0 };
  const STATUS = { all: L("Alle", "All"), free: L("Vereinslos", "Free agents"), contract: L("Unter Vertrag", "Under contract"), listed: L("Zum Verkauf", "For sale") };
  const STATUS_IDS = Object.keys(STATUS);
  const RATINGS = [0, 60, 65, 70, 75, 80, 85, 90];
  const AGES = [0, 18, 20, 22, 25, 30];
  /** the best sixty of the search, by what is known of them */
  function market() {
    const s = snap();
    const c = ig.career();
    const key = JSON.stringify([find, c.currentDate, c.userTeamId, (s.scouting || {}).used, c.players.length]);
    if (found.key === key) return found;
    const words = find.name.toLowerCase().split(/\s+/).filter(Boolean);
    const homes = s.homes || {};
    const list = (g("searchPool") || []).filter((p) => {
      if (p.isUser) return false;
      const club = p.teamId >= 0 ? g("teamById", p.teamId) : null;
      if (find.status === "free" && club) return false;
      if (find.status === "contract" && !club) return false;
      if (find.status === "listed" && !p.transferListed) return false;
      if (words.length && !words.every((w) => p.name.toLowerCase().includes(w) || (club && club.name.toLowerCase().includes(w)))) return false;
      if (find.age && p.age > find.age) return false;
      if (find.region && (club ? club.region : homes[p.id]) !== find.region) return false;
      if (find.nation && (g("nationOf", p.id) || p.nation) !== find.nation) return false;
      if (find.style && !g("hasPlaystyle", p.id, find.style)) return false;
      if (find.rating || find.scouted) {
        const v = viewOf(p.id);
        if (find.scouted && !v.potKnown) return false;
        if (find.rating && !((v.ratingKnown ? v.rating : v.est ? v.est.ratingHi : 0) >= find.rating)) return false;
      }
      return true;
    });
    const score = (p) => {
      const v = viewOf(p.id);
      return v.ratingKnown ? v.rating : v.est ? (v.est.ratingLo + v.est.ratingHi) / 2 - 0.5 : 0;
    };
    const sorted = list.map((p) => [score(p), p]).sort((a, b) => b[0] - a[0] || (a[1].name < b[1].name ? -1 : 1));
    return (found = { key, list: sorted.slice(0, 60).map((x) => x[1].id), total: list.length });
  }
  const filters = () => [
    { id: "status", title: L("Vertrag", "Contract"), ids: STATUS_IDS, name: (x) => STATUS[x] },
    { id: "rating", title: L("Rating ab", "Rating from"), ids: RATINGS, name: (x) => (x ? String(x) : L("Egal", "Any")) },
    { id: "age", title: L("Höchstens so alt", "At most this old"), ids: AGES, name: (x) => (x ? String(x) : L("Egal", "Any")) },
    { id: "region", title: L("Region", "Region"), ids: ["", ...(g("allRegions") || []).map((r) => r.id)], name: (x) => (x ? region(x) : L("Alle", "All")) },
    { id: "nation", title: L("Nation", "Nation"), ids: ["", ...nations()], name: (x) => (x ? g("nationText", x) || x : L("Alle", "All")) },
    g("playstylesOn") ? { id: "style", title: L("Spielstil", "Playstyle"), ids: ["", "bruiser", "relentless", "tiki_taka", "anticipate", "technical", "trickster"], name: (x) => (x ? g("playstyleName", x) : L("Alle", "All")) } : null,
    { id: "scouted", title: L("Nur fertig beobachtete", "Fully scouted only"), ids: [false, true], name: (x) => (x ? L("Ja", "Yes") : L("Nein", "No")) },
  ].filter(Boolean);
  const nations = () => (g("nationsInPlay") || []).map((x) => (typeof x === "string" ? x : x.name || x.id || x.nation)).filter(Boolean).sort((a, b) => String(g("nationText", a) || a).localeCompare(String(g("nationText", b) || b)));
  const filtered = () => Object.keys(EMPTY).filter((k) => k !== "name" && find[k] !== EMPTY[k]).length;

  const row = (id, extra) => {
    const p = byId(id) || {};
    return { cls: "pt-tall", art: face(id), title: p.name, sub: h("span", null, dots(teamName(p), String(p.age), flag(g("nationOf", id) || p.nation))), side: h("span", { class: "pt-up" }, h("b", null, ratingOf(id)), h("small", null, known(id) ? money(viewOf(id).value || g("valueOf", id)) : t(L("unbekannt", "unknown")))), ...extra };
  };
  const target = (page, id) => {
    const p = byId(id);
    const v = viewOf(id);
    const home = (snap().homes || {})[id];
    return [
      h("div", { class: "g-panel g-glass" }, who(id, styles(id)), h("div", { class: "pt-gap" }, ig.kv([[L("Potenzial", "Potential"), potOf(id)], home ? [L("Region", "Region"), region(home)] : null, isImport(id) ? ["Import", importFull(id) ? L("Dein Platz ist belegt", "Your place is taken") : L("Er wäre dein Import", "He would be yours"), importFull(id) ? "bad" : ""] : null, p.teamId >= 0 ? [L("Vertrag", "Contract"), seasons(p.contractSeasons)] : null, known(id) ? [L("Wert", "Value"), money(v.value || g("valueOf", id))] : null, known(id) ? [L("Gehalt", "Wage"), perWeek(v.wage || p.wage)] : null]))),
      acts(v.potKnown ? null : scoutAct(page, id, "mk"), { key: "mk/open", icon: "user", title: L("Profil öffnen", "Open profile"), run: () => page.into({ kind: "player", pid: id }) }),
    ];
  };
  /** the club said yes to the fee: the way on is his contract, wherever he is looked at */
  const agreed = (bid) => !!bid && bid.status === "fee_accepted";
  const dealBar = (page, id) => {
    const p = byId(id);
    if (!p) return null;
    const free = p.teamId === -1;
    const bid = g("activeOfferFor", id);
    const full = importFull(id);
    const shut = !windowOpen();
    const thinks = !!talkOf(id);
    return {
      say: [say(L("Budget", "Budget"), money(mine().budget)), windowText()],
      cta: { key: "mk/deal", title: free ? L("Verpflichten", "Sign") : agreed(bid) ? L("Verhandeln", "Negotiate") : bid ? L("Angebot läuft", "Bid is out") : L("Angebot machen", "Make a bid"), icon: free || agreed(bid) ? "edit" : "coin", off: agreed(bid) ? false : shut || full || !!bid || thinks, sub: agreed(bid) ? L("Ablöse vereinbart", "Fee agreed") : thinks ? t(L("Er überlegt noch", "He is still thinking")) : full ? t(L("Importplatz belegt", "Import place taken")) : null, run: () => (free ? talk(page, "free", id, id) : agreed(bid) ? talk(page, "buy", bid.id, id) : page.into({ kind: "bid", pid: id, amount: null })) },
    };
  };
  const windowText = () => {
    const w = snap().econ.window;
    return w.open ? t(L("Fenster offen", "Window open")) + (w.closesOn ? t(L(" bis {d}", " until {d}"), { d: day(w.closesOn) }) : "") : t(L("Fenster zu", "Window closed")) + (w.nextOpens ? t(L(" bis {d}", " until {d}"), { d: day(w.nextOpens) }) : "");
  };
  function marketView(page) {
    const r = market();
    const n = filtered();
    const input = h("input", { class: "ig-in s-find pt-find", type: "text", value: find.name, placeholder: t(L("Name oder Club", "Name or club")), "data-focus-key": "mk/find", oninput: (e) => ((find.name = e.target.value), clearTimeout(marketView.t), (marketView.t = setTimeout(() => (page.draw(), typing()), 240))) });
    const tools = h("div", { class: "pt-tools" }, input, h("button", { class: ["pt-filter", n && "on"], "data-focus-key": "mk/filter", onclick: () => page.open({ kind: "filter" }) }, ig.keys("aux"), h("span", null, t(L("Filter", "Filter"))), n ? h("em", null, String(n)) : null));
    if (!r.list.length) return { tools, left: { nodes: ig.empty("search", L("Niemand gefunden", "Nobody found"), L("Lockere die Filter.", "Loosen the filters.")) }, bar: { say: [n1(n, "{n} Filter", "{n} Filter", "{n} filter", "{n} filters")], cta: { key: "mk/reset", first: true, title: L("Filter löschen", "Clear filters"), icon: "close", run: () => ((find = { ...EMPTY }), page.draw()) } } };
    const ld = ig.listDetail({ id: "mk", items: r.list, key: String, row: (id) => row(id), detail: (id) => target(page, id), onPick: (id) => barNow(dealBar(page, id)), run: (id) => page.into({ kind: "player", pid: id }) });
    return { tools, sub: n1(r.total, "{n} Spieler", "{n} Spieler", "{n} player", "{n} players"), left: { nodes: ig.scroll("mk", ld.list, r.total > r.list.length ? ig.line(L(`Die besten ${r.list.length} von ${num(r.total)}. Such genauer für mehr.`, `The best ${r.list.length} of ${num(r.total)}. Narrow the search for more.`), "dim") : null) }, right: { nodes: ld.detail }, bar: dealBar(page, ld.at()) };
  }
  function filterView(page) {
    const list = filters();
    const total = market().total;
    return {
      title: L("Filter", "Filter"),
      sub: n1(total, "{n} Spieler gefunden", "{n} Spieler gefunden", "{n} player found", "{n} players found"),
      left: { nodes: h("div", { class: "g-cards g-rows" }, list.map((f, i) => stepRow({ key: "fl/" + f.id, i, first: !i, title: f.title, value: f.name(find[f.id]), cls: find[f.id] !== EMPTY[f.id] ? "set" : "", step: (n) => ((find[f.id] = swap(f.ids, find[f.id], n)), page.draw()) }))) },
      bar: { say: [h("strong", null, num(total)), t(L("Spieler passen", "players match"))], cta: { key: "fl/go", title: L("Anzeigen", "Show"), icon: "check", run: () => page.open(null) }, more: filtered() ? [ig.btn2("fl/reset", "close", L("Löschen", "Clear"), () => ((find = { ...EMPTY, name: find.name }), page.draw()))] : [] },
    };
  }
  function typing() {
    const f = ig.root.querySelector(".ig-screen:not(.out) .pt-find");
    if (!f || document.activeElement === f) return;
    f.focus();
    f.setSelectionRange(f.value.length, f.value.length);
  }
  function scoutView(page) {
    const s = snap().scouting || { slots: 0, used: 0, staff: [] };
    const list = (g("scoutedPlayers") || []).map((p) => p.id);
    const team = h("div", { class: "pt-scouts g-panel g-glass mv" }, (s.staff || []).length ? s.staff.map((x) => h("div", { class: x.out ? "out" : "" }, h("i"), h("b", null, x.name), h("small", null, x.out ? (x.watching ? t(L("bei {n}", "on {n}"), { n: x.watching }) : t(L("unterwegs", "away"))) : t(L("frei", "free"))))) : ig.line(L("Du hast keine Scouts.", "You have no scouts.")));
    const bar = { say: [t(L("{a} von {b} Scouts unterwegs", "{a} of {b} scouts are out"), { a: (s.staff || []).filter((x) => x.out).length, b: (s.staff || []).length })], cta: { key: "sc/find", title: L("Spieler suchen", "Find players"), icon: "search", run: () => page.go("market") }, more: [ig.btn2("sc/staff", "users", L("Scouts", "Scouts"), () => go("staff.overview"))] };
    if (!list.length) return { left: { nodes: [ig.empty("search", L("Noch niemand beobachtet", "Nobody scouted yet"), L("Such einen Spieler und schick einen Scout los.", "Find a player and send a scout.")), team] }, bar };
    const word = (id) => {
      const v = viewOf(id);
      return v.scouting && !v.paused ? (v.est ? t(L("Bericht ", "Report ")) + inDays(v.est.daysLeft) : t(L("Wird beobachtet", "Being watched"))) : v.paused ? t(L("Angehalten", "Paused")) : t(L("Bericht fertig", "Report ready"));
    };
    const ld = ig.listDetail({ id: "sc", items: list, key: String, row: (id) => row(id, { sub: word(id), side: h("span", { class: "pt-up" }, h("b", null, ratingOf(id)), h("small", null, "→ " + potOf(id))) }), detail: (id) => target(page, id), run: (id) => page.into({ kind: "player", pid: id }) });
    return { left: { nodes: ig.scroll("sc", ld.list, team) }, right: { nodes: ld.detail }, bar };
  }
  const OUT = { pending: L("Wartet auf Antwort", "Waiting for an answer"), fee_accepted: L("Ablöse vereinbart", "Fee agreed"), rejected: L("Abgelehnt", "Rejected"), expired: L("Abgelaufen", "Expired"), done: L("Abgeschlossen", "Completed"), talks_failed: L("Gespräche geplatzt", "Talks collapsed"), awaiting_player: L("Spieler überlegt", "Player is thinking") };
  const myBids = () => {
    const seen = new Set();
    // contracts on somebody's table count too: they answer after a day or two
    const talks = ig.list(ig.career().pendingReplies).filter((x) => x.kind === "contract" && x.data && x.data.playerId != null).map((x) => ({ id: "t" + x.id, playerId: x.data.playerId, amount: x.data.wage, status: "awaiting_player", talk: true }));
    return [...(ig.career().offersOut || []), ...talks].reverse().filter((o) => !seen.has(o.playerId) && seen.add(o.playerId)).slice(0, 12);
  };
  function bidsView(page) {
    const list = myBids().filter((o) => byId(o.playerId));
    if (!list.length) return { left: { nodes: ig.empty("coin", L("Noch kein Angebot gemacht", "No bids made yet"), L("Such dir auf dem Markt jemanden aus.", "Pick somebody on the market.")) }, bar: { say: [windowText()], cta: { key: "bd/find", first: true, title: L("Zum Markt", "To the market"), icon: "search", run: () => page.go("market") } } };
    const step = (o) => (o.status === "fee_accepted" ? talk(page, "buy", o.id, o.playerId) : ["rejected", "expired"].includes(o.status) && windowOpen() && !importFull(o.playerId) ? page.into({ kind: "bid", pid: o.playerId, amount: null, last: o.amount }) : page.into({ kind: "player", pid: o.playerId }));
    const barOf = (o) => ({ say: [t(OUT[o.status] || o.status), say(L("Dein Angebot", "Your offer"), o.talk ? perWeek(o.amount) : money(o.amount))], cta: { key: "bd/go", title: o.status === "fee_accepted" ? L("Verhandeln", "Negotiate") : ["rejected", "expired"].includes(o.status) && windowOpen() ? L("Neu bieten", "Bid again") : L("Profil", "Profile"), icon: o.status === "fee_accepted" ? "edit" : ["rejected", "expired"].includes(o.status) && windowOpen() ? "coin" : "user", run: () => step(o) } });
    const ld = ig.listDetail({ id: "bd", items: list, key: (o) => o.playerId, row: (o) => ({ ...row(o.playerId), sub: h("span", { class: "pt-st " + o.status }, t(OUT[o.status] || o.status)), side: o.talk ? perWeek(o.amount) : money(o.amount) }), detail: (o) => target(page, o.playerId), onPick: (o) => barNow(barOf(o)), run: step });
    return { left: { nodes: ig.scroll("bd", ld.list) }, right: { nodes: ld.detail }, bar: barOf(ld.at()) };
  }
  const openIn = () => (ig.career().offersIn || []).filter((o) => o.status === "pending" && byId(o.playerId));
  function offersView(page) {
    const list = openIn().slice().sort((a, b) => b.amount - a.amount);
    if (!list.length) return { left: { nodes: ig.empty("inbox", L("Keine Angebote für deine Spieler", "No bids for your players"), L("Stell jemanden im Profil zum Verkauf, dann melden sich Clubs.", "Put somebody up for sale in his profile and clubs will call.")) } };
    const club = (o) => ig.team(ig.career(), o.fromTeamId) || {};
    const worth = (o) => g("valueOf", o.playerId) || 0;
    const accept = async (o) => (await ask(L(`${byId(o.playerId).name} verkaufen?`, `Sell ${byId(o.playerId).name}?`), L(`${club(o).name} zahlt ${money(o.amount)}.`, `${club(o).name} pays ${money(o.amount)}.`), L("Verkaufen", "Sell"))) && page.do(() => hub("respondOfferIn", o.id, true), L("Angenommen", "Accepted"));
    const barOf = (o) => ({ say: [say(club(o).name || "", ""), money(o.amount)], cta: { key: "in/yes", title: L("Annehmen", "Accept"), icon: "check", run: () => accept(o) }, more: [ig.btn2("in/no", "close", L("Ablehnen", "Reject"), () => page.do(() => hub("respondOfferIn", o.id, false), L("Abgelehnt", "Rejected")))] });
    const ld = ig.listDetail({
      id: "in", items: list, key: (o) => o.id,
      row: (o) => ({ cls: "pt-tall", art: ig.crest(ig.logo(club(o)), club(o).name), title: club(o).name, sub: L(`Für ${byId(o.playerId).name}`, `For ${byId(o.playerId).name}`), side: h("strong", { class: "pt-n" }, money(o.amount)) }),
      detail: (o) => [
        h("div", { class: "g-panel g-glass" }, who(o.playerId, styles(o.playerId)), h("div", { class: "pt-gap" }, ig.kv([[L("Sie bieten", "They offer"), money(o.amount), o.amount >= worth(o) ? "good" : ""], [L("Wert", "Value"), money(worth(o))], [L("Vertrag", "Contract"), seasons(byId(o.playerId).contractSeasons)], [L("Gilt bis", "Valid until"), day(o.expiresDate)], o.improved ? [L("Verbessertes Angebot", "Improved bid"), t(L("Ja", "Yes"))] : null]))),
        acts({ key: "in/more", icon: "coin", title: L("Mehr verlangen", "Ask for more"), off: !!o.countered, sub: o.countered ? L("Schon verlangt", "Already asked") : null, run: () => page.into({ kind: "counter", oid: o.id, amount: null }) }, { key: "in/all", icon: "close", bad: true, title: L("Nicht zu verkaufen", "Not for sale"), sub: L(`Alle Angebote für ${byId(o.playerId).name} ablehnen`, `Reject every bid for ${byId(o.playerId).name}`), run: () => page.do(() => hub("refuseOffersFor", o.playerId), L("Alle abgelehnt", "All rejected")) }),
      ],
      onPick: (o) => barNow(barOf(o)),
      run: accept,
    });
    return { left: { nodes: ig.scroll("in", ld.list) }, right: { nodes: ld.detail }, bar: barOf(ld.at()) };
  }
  function counterPage(page, sub) {
    const o = (ig.career().offersIn || []).find((x) => x.id === sub.oid);
    const p = o && byId(o.playerId);
    if (!p) return { left: { nodes: ig.empty("inbox", L("Das Angebot ist weg", "The bid is gone")) } };
    const min = o.amount + 1;
    const most = safe(() => ctx.game.get("teamById")(o.fromTeamId).budget, Infinity);
    const real = (ig.career().realism || 0) >= 1;
    const good = askGood(o.amount, most, real);
    if (sub.amount == null) sub.amount = Math.max(min, good);
    const [word, look] = { good: [L("Gut", "Good"), "good"], fair: [L("Mittel", "Fair"), ""], slim: [L("Gering", "Slim"), "bad"], none: [L("Keine", "None"), "bad"] }[askChance(sub.amount, o.amount, most, real)];
    return {
      title: L("Mehr verlangen", "Ask for more"),
      sub: p.name,
      left: { nodes: [sum("ct/sum", L("Du verlangst", "You ask for"), () => sub.amount, (v) => ((sub.amount = Math.max(min, v)), page.draw()), L(`Sie bieten ${money(o.amount)}`, `They offer ${money(o.amount)}`)), h("div", { class: "pt-quick" }, (real ? [1.05, 1.1, 1.15, 1.3] : [1.1, 1.2, 1.3, 1.4]).map((f, i) => h("button", { "data-focus-key": "ct/q" + i, onclick: () => ((sub.amount = Math.max(min, Math.floor(o.amount * f))), page.draw()) }, `+${Math.round((f - 1) * 100)} %`)))] },
      right: { nodes: h("div", { class: "g-panel g-glass mv" }, who(p.id, styles(p.id)), ig.kv([[L("Wert", "Value"), money(g("valueOf", p.id))], [L("Vertrag", "Contract"), seasons(p.contractSeasons)], [L("Chance", "Chance"), t(word), look], good > o.amount ? [L("Gute Chance bis", "Good chance up to"), money(good)] : null, most < o.amount * 1.4 ? [L("Mehr haben sie nicht", "All they have"), money(most), "bad"] : null]), ig.line(L("Verlangst du zu viel, steigt der Club aus. Du kannst nur einmal fragen.", "Ask for too much and the club walks away. You can only ask once."), "dim pt-gap")) },
      bar: { say: [say(L("Du verlangst", "You ask for"), money(sub.amount))], cta: { key: "ct/go", title: L("Verlangen", "Send"), icon: "check", run: async () => { try { await hub("counterOfferIn", o.id, sub.amount); ctx.ui.toast(t(L("Gesendet", "Sent")), "success"); page.sub = null; } catch (e) { ctx.ui.toast(e.message, "error"); } page.load(); } } },
    };
  }

  const transfers = deep(
    ig.own("hub.transfers", {
      place: "team",
      mid: true,
      title: L("Transfers", "Transfers"),
      sub: () => windowText(),
      when: () => !!ig.career() && !isPlayer(),
      load: () => ({}),
      every: 3000,
      sig: () => {
        const c = ig.career();
        const s = snap();
        return [c.currentDate, c.offersOut, c.offersIn, ig.list(c.pendingReplies).length, s.econ && s.econ.window, mine().budget, mine().playerIds, [(s.scouting || {}).used, (s.scouting || {}).staff], (c.players || []).length];
      },
      parts: () => (transfers.sub ? [] : [{ id: "market", title: L("Markt", "Market") }, { id: "scout", title: L("Scouting", "Scouting") }, { id: "bids", title: L("Meine Angebote", "My bids"), badge: myBids().filter((o) => o.status === "fee_accepted").length || null }, { id: "in", title: L("Für uns", "Received"), badge: openIn().length || null }]),
      view(v, part, page) {
        const s = page.sub;
        if (s) return s.kind === "filter" ? filterView(page) : s.kind === "counter" ? counterPage(page, s) : inside(page);
        return part === "scout" ? scoutView(page) : part === "bids" ? bidsView(page) : part === "in" ? offersView(page) : marketView(page);
      },
      action(a, page) {
        if (stepping(a)) return true;
        if (page.sub || page.part !== "market") return false;
        if (a === "aux") return page.open({ kind: "filter" }), true;
        if (a === "aux2") return typing(), true;
        return false;
      },
      hints: (v, part) => (!transfers.sub && part === "market" ? [["aux", L("Filter", "Filter")], ["aux2", L("Suchen", "Search")]] : []),
    })
  );
  /** a player with everything a coach can do about him (an offer, his contract), from wherever */
  ig.toPlayer = (pid) => {
    // a page opened from elsewhere starts at its beginning: the player comes after that
    ig.openPage("hub.transfers");
    transfers.open({ kind: "player", pid });
  };
};

module.exports.askChance = askChance;
module.exports.askGood = askGood;

/**
 * A drill that does not start gets a whole screen of the hub's own, in the window nobody sees here: no word about it in
 * the menu, and until somebody presses its button there the hub draws nothing else (no name, no training).
 * @param {any} doc @param {(o: any) => Promise<any>} choice @param {number} [step]
 */
async function drillFailed(doc, choice, step = 200) {
  const L = (de, en) => ({ de, en });
  const failed = () => doc.querySelector("#app .drill-loading.is-error");
  const el = failed();
  if (!el) return;
  const said = ((el.querySelector(".dl-status p") || {}).textContent || "").trim();
  const again = await choice({
    title: L("Das Training ist nicht gestartet", "The training did not start"),
    // an error of the program itself says nothing to a player
    text: !said || /_0x|is not a function|undefined/.test(said) ? L("Rocket League liess sich nicht starten. Versuch es nochmals, oder schau in der Einrichtung nach, ob alles bereit ist.", "Rocket League could not be started. Try again, or look in Setup whether everything is ready.") : said,
    options: [{ label: L("Nochmals versuchen", "Try again"), value: true, kind: "primary" }, { label: L("Zurück", "Back"), value: false }],
  });
  const b = doc.querySelector(`#app [data-action="${again ? "drill-loading-retry" : "drill-loading-back"}"]`);
  if (b) b.click();
  // until the hub has drawn the next step
  for (let i = 0; i < 40 && failed(); i++) await new Promise((r) => setTimeout(r, step));
}
module.exports.drillFailed = drillFailed;
