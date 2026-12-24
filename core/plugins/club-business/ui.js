"use strict";

/**
 * Club business (window): Career › Club business, and the answer buttons in the bootcamp mails.
 * Manager careers only: the tab hides itself in player careers.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t({ de, en }, vars);
  const lang = () => (typeof RLC !== "undefined" && RLC.i18n ? RLC.i18n.language : "en");
  const career = () => {
    const s = ctx.game.snapshot();
    return s && s.career && Array.isArray(s.career.teams) ? s.career : null;
  };
  const isManager = () => {
    const c = career();
    return !!c && c.mode !== "player";
  };
  const view = () => {
    const s = ctx.game.snapshot();
    return (s && s.rlcCore && s.rlcCore.plugins && s.rlcCore.plugins[ctx.id]) || null;
  };

  ctx.i18n.add({
    de: { "club-business.sec.income": "Einnahmen", "club-business.sec.bootcamp": "Bootcamp" },
    en: { "club-business.sec.income": "Income", "club-business.sec.bootcamp": "Bootcamp" },
  });

  const INFO = {
    store: {
      name: L("Fanshop", "Club store"),
      short: L("Trikots, Merch und Fan-Events", "Jerseys, merch and fan events"),
      icon: "coin",
      text: L(
        "Ein eigener Shop für Trikots, Merch und Fan-Events. Er verkauft jede Woche, mehr je mehr Follower der Club hat und nach gewonnenen Serien.",
        "A store of the club's own for jerseys, merch and fan events. It sells every week, more the more followers the club has and after series won."
      ),
    },
    studio: {
      name: L("Stream-Studio", "Stream studio"),
      short: L("Streams, Videos und neue Follower", "Streams, videos and new followers"),
      icon: "play",
      text: L(
        "Ein Content-Haus mit Streaming-Plätzen. Jede Woche Einnahmen aus Streams und neue Follower für den Club und die Spieler, mehr in Wochen mit Spielen.",
        "A content house with streaming setups. Stream revenue every week and new followers for the club and the players, more in weeks with matches."
      ),
    },
    bootcamp: {
      name: L("Bootcamp", "Bootcamp facility"),
      short: L("Vor LANs an Rivalen vermietet", "Rented to rivals before LANs"),
      icon: "home",
      text: L(
        "Eine Trainingsanlage in deiner Region. Vor einem Major oder der WM fragen Clubs aus deiner Region an, ob sie sich hier vorbereiten dürfen. Je besser sie im RLCS-Ranking stehen, desto mehr zahlen sie.",
        "A training facility in your region. Before a Major or the Worlds, clubs from your region ask to prepare here. The higher they are in the RLCS ranking, the more they pay."
      ),
    },
  };
  const ERRORS = {
    "manager-only": L("Nur in einer Manager-Karriere.", "Only in a manager career."),
    owned: L("Der Club hat das schon.", "The club already has it."),
    money: L("Zu wenig Geld im Budget.", "Not enough money in the budget."),
    "no-club": L("Kein Club.", "No club."),
    unknown: L("Dieses Gebäude gibt es nicht.", "There is no such building."),
    "no-bootcamp": L("Der Club hat kein Bootcamp.", "The club has no bootcamp."),
    closed: L("Diese Anfrage ist nicht mehr offen.", "This request is no longer open."),
    full: L("Das Bootcamp ist diese Saison schon ausgebucht.", "The bootcamp is fully booked this season."),
  };

  let busy = false;

  function toast(msg, kind) {
    const st = ctx.game.get("showToast");
    if (typeof st === "function") st(msg, kind);
    else ctx.ui.toast(msg, kind);
  }
  async function reload() {
    try {
      const api = window.hub;
      if (api && typeof api.getState === "function") ctx.game.set("S", await api.getState());
    } catch (e) {
      ctx.log.warn("could not refresh the game state:", e);
    }
    ctx.game.render();
    ctx.ui.update();
    ctx.ui.refresh();
  }
  async function run(action, payload, ok) {
    if (busy) return;
    busy = true;
    try {
      const res = await ctx.invoke(action, payload);
      if (res && res.ok) toast(ok(res));
      else toast(ctx.t(ERRORS[res && res.error] || L("Das hat nicht geklappt.", "That did not work.")), "error");
    } catch (e) {
      toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
    }
    busy = false;
    await reload();
  }
  const build = (key) => run("buy", key, () => t("{name} ist eröffnet", "{name} is open", { name: ctx.t(INFO[key].name) }));
  const answer = (id, yes) => run("answer", { id, yes }, (r) => (yes ? t("Gebucht: {money} für den Club", "Booked: {money} for the club", { money: money(r.price || 0) }) : t("Anfrage abgelehnt", "Request declined")));

  // ------------------------------------------------------------------ page

  ctx.ui.addTab({
    id: "club-business.main",
    section: "career",
    title: { de: "Vereinsgeschäft", en: "Club business" },
    subtitle: { de: "Gebäude, die dem Club jede Woche Geld bringen.", en: "Buildings that bring the club money every week." },
    order: 7,
    visible: isManager,
    badge: () => {
      const v = view();
      return v ? v.requests.length : 0;
    },
    render(el, api) {
      const v = view();
      if (!v) {
        el.append(h("div", { class: "rlc-empty inline" }, t("Nicht verfügbar.", "Not available.")));
        return;
      }
      draw(el, v, api);
    },
  });

  /** the page's state in one line in the head: what the buildings bring and what waits for an answer */
  function headLine(v) {
    const open = v.requests.length;
    const parts = [];
    if (v.week) parts.push(t("+{money} pro Woche", "+{money} a week", { money: money(v.week) }));
    if (v.earned) parts.push(t("{money} bisher verdient", "{money} earned so far", { money: money(v.earned) }));
    if (open) parts.push(open === 1 ? t("1 offene Anfrage", "1 open request") : t("{n} offene Anfragen", "{n} open requests", { n: open }));
    return parts.length ? parts.join(" · ") : t("Noch nichts gebaut. Jedes Gebäude bringt jede Woche etwas.", "Nothing built yet. Every building pays every week.");
  }

  /** three even cards, one per building: what it is, what it brings, building it or its requests */
  function draw(el, v, api) {
    if (api && typeof api.head === "function") api.head({ sub: headLine(v) });
    el.append(h("div", { class: "cb-cards" }, v.buildings.map((b) => card(v, b))));
  }

  function card(v, b) {
    const key = b.key;
    const info = INFO[key];
    const out = h(
      "div",
      { class: ["cb-card", b.owned && "owned"], "data-focus-key": "cb/" + key },
      h(
        "div",
        { class: "cb-card-h" },
        ctx.icon(info.icon, 18),
        h("b", null, ctx.t(info.name)),
        b.owned ? h("em", null, t("Gehört dir", "Yours")) : h("em", { class: "price num" }, money(b.price))
      ),
      h("p", { class: "cb-text" }, ctx.t(info.text))
    );
    const rows = [];
    const row = (k, val) => rows.push(h("dt", null, k), h("dd", null, val));
    if (key === "bootcamp") {
      row(t("Eine Woche Bootcamp", "A week of bootcamp"), t("bis zu {money}", "up to {money}", { money: money(b.max) }));
      if (b.best) row(t("Bestes Team deiner Region", "Top team of your region"), `${b.best.team} · ${money(b.best.price)}`);
      if (b.low) row(t("Schwächstes Team deiner Region", "Lowest team of your region"), `${b.low.team} · ${money(b.low.price)}`);
      if (b.owned) {
        row(t("Vermietungen diese Saison", "Bookings this season"), `${b.used} / ${b.perSeason}`);
        row(t("Bisher verdient", "Earned so far"), money(b.earned));
        if (b.next && b.used < b.perSeason) row(t("Nächste Anfrage", "Next request"), t("vor {event}, um den {date}", "before {event}, around {date}", { event: b.next.name, date: fmtDate(b.next.date) }));
      }
    } else {
      row(
        t("Einnahmen pro Woche", "Revenue a week"),
        h("span", null, money(b.est.money), b.est.moneyBusy > b.est.money ? h("small", null, key === "store" ? t("{money} nach zwei Siegen", "{money} after two wins", { money: money(b.est.moneyBusy) }) : t("{money} mit zwei Spielen", "{money} with two matches", { money: money(b.est.moneyBusy) })) : null)
      );
      if (key === "studio" && b.est.club) {
        row(t("Club-Follower pro Woche", "Club followers a week"), h("span", null, "+" + count(b.est.club), h("small", null, t("+{n} mit zwei Spielen", "+{n} with two matches", { n: count(b.est.clubBusy) }))));
        row(t("Spieler-Follower pro Woche", "Player followers a week"), "+" + (b.est.player * 100).toFixed(1) + " %");
      }
      if (b.owned) {
        row(t("Offen seit", "Open since"), fmtDate(b.since));
        row(t("Bisher verdient", "Earned so far"), t("{money} in {n} Wochen", "{money} in {n} weeks", { money: money(b.earned), n: b.weeks }));
        if (key === "studio") row(t("Neue Follower", "New followers"), t("Club +{a} · Spieler +{b}", "Club +{a} · players +{b}", { a: count(b.followers), b: count(b.playerFollowers) }));
        if (b.last) row(t("Letzte Woche", "Last week"), `${money(b.last.money)} · ${t("{n} Serien", "{n} series", { n: b.last.matches || 0 })}`);
      }
    }
    out.append(h("dl", { class: "rlc-kv cb-kv" }, rows));

    if (key === "bootcamp" && b.owned && b.offers.length) {
      out.append(
        h("div", { class: "cb-sec" }, t("Anfragen", "Requests")),
        h(
          "div",
          { class: "cb-rows" },
          b.offers.map((o) =>
            h(
              "div",
              { class: "cb-offer" },
              h("div", { class: "cb-offer-text" }, h("b", null, `${o.team} · ${o.lan}`), h("span", null, `${fmtDate(o.from)} – ${fmtDate(o.to)} · ${money(o.price)}`)),
              h("button", { class: "rlc-btn small", "data-focus-key": "cb/yes/" + o.id, disabled: busy, onclick: () => answer(o.id, true) }, t("Annehmen", "Accept")),
              h("button", { class: "rlc-btn small ghost", "data-focus-key": "cb/no/" + o.id, disabled: busy, onclick: () => answer(o.id, false) }, t("Ablehnen", "Decline"))
            )
          )
        ),
        h("p", { class: "cb-note" }, t("Antworte, bevor der Aufenthalt beginnt, sonst verfällt die Anfrage.", "Answer before the stay begins, or the request is lost."))
      );
    }
    if (key === "bootcamp" && b.owned && b.rentals.length) {
      out.append(
        h("div", { class: "cb-sec" }, t("Vermietungen", "Past bookings")),
        h(
          "div",
          { class: "cb-rows" },
          b.rentals.map((r) => h("div", { class: "cb-line" }, h("span", { class: "cb-dim" }, t("Saison {n}", "Season {n}", { n: r.season })), h("b", null, r.team), h("span", { class: "cb-dim" }, r.lan), h("span", { class: "cb-right num" }, money(r.price))))
        )
      );
    }

    out.append(
      h(
        "div",
        { class: "cb-act" },
        b.owned
          ? h("span", { class: "cb-note" }, key === "bootcamp" ? (b.offers.length ? "" : t("Anfragen kommen per Mail, etwa zwei Wochen vor jeder LAN.", "Requests arrive by mail about two weeks before each LAN.")) : t("Der Club betreibt es. Das Geld kommt jede Woche.", "The club runs it. The money comes in every week."))
          : h(
              "button",
              { class: "rlc-btn", "data-focus-key": "cb/build/" + key, disabled: !b.affordable || busy, onclick: () => build(key) },
              b.affordable ? t("Für {money} bauen", "Build for {money}", { money: money(b.price) }) : t("Zu wenig Geld ({money})", "Not enough money ({money})", { money: money(b.price) })
            )
      )
    );
    return out;
  }

  // ------------------------------------------------------------------ bootcamp mails in the game's inbox

  const mailOffer = (m) => {
    const id = m && m.data && m.data.clubBusiness && m.data.clubBusiness.offer;
    if (id == null || m.resolved) return null;
    const v = view();
    return (v && v.requests.find((o) => o.id === id)) || null;
  };
  try {
    ctx.hooks.after("hub:msgNeedsYou", (result, args) => (isManager() && mailOffer(args[0]) ? true : result));
  } catch (e) {
    ctx.log.warn("inbox marker not found:", e.message);
  }
  try {
    ctx.hooks.around("hub:msgActionsHtml", (next, m, ...rest) => {
      const o = isManager() ? mailOffer(m) : null;
      if (!o) return next(m, ...rest);
      return (
        '<div class="cb-mail" style="margin-top:10px">' +
        `<div style="font-size:13px"><b>${esc(o.team)}</b> · ${esc(o.lan)} · ${esc(fmtDate(o.from))} – ${esc(fmtDate(o.to))} · <b>${esc(money(o.price))}</b></div>` +
        '<div class="btnrow" style="justify-content:flex-start;margin-top:8px;">' +
        `<button class="btn primary sm" data-action="club-business-answer" data-id="${o.id}" data-yes="1">${esc(t("Annehmen", "Accept"))}</button>` +
        `<button class="btn ghost sm" data-action="club-business-answer" data-id="${o.id}" data-yes="0">${esc(t("Ablehnen", "Decline"))}</button>` +
        "</div>" +
        `<div style="margin-top:6px;font-size:12px;opacity:.7">${esc(t("Antworte vor dem {date}, sonst verfällt die Anfrage.", "Answer before {date}, or the request is lost.", { date: fmtDate(o.from) }))}</div>` +
        "</div>"
      );
    });
  } catch (e) {
    ctx.log.warn("inbox buttons not found:", e.message);
  }
  document.addEventListener(
    "click",
    (ev) => {
      const el = ev.target && ev.target.closest ? ev.target.closest('[data-action="club-business-answer"]') : null;
      if (!el) return;
      ev.preventDefault();
      ev.stopPropagation();
      answer(Number(el.getAttribute("data-id")), el.getAttribute("data-yes") === "1");
    },
    true
  );

  // ------------------------------------------------------------------ helpers

  function money(v) {
    return ctx.ui.money(v || 0);
  }
  function count(n) {
    const fn = ctx.game.get("fmtFollowers");
    return typeof fn === "function" ? fn(n) : String(Math.round(n || 0));
  }
  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return iso || "";
    try {
      return new Intl.DateTimeFormat(lang() === "de" ? "de-CH" : lang() === "en" ? "en-GB" : lang(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    } catch (e) {
      return iso.slice(0, 10);
    }
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  ctx.ui.addStyle(CSS);

  // the menu inside Rocket League draws this page its own way: data, words and steps come from here
  if (typeof RLC !== "undefined") RLC.clubBusiness = { view, build, answer, INFO, headLine, fmtDate, count, money, busy: () => busy, shown: isManager };
};

const CSS = `
.cb-note { color: var(--rlc-text-faint); font-size: 13px; line-height: 1.45; }
.cb-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; align-items: start; }
.cb-card { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 22px 28px 18px; border-radius: 22px;
  background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.cb-card.owned { border-color: rgba(240,199,104,.35); }
.cb-card-h { display: flex; align-items: center; gap: 10px; margin-bottom: 4px; }
.cb-card-h .rlc-icon { color: var(--rlc-gold); flex: none; }
.cb-card-h b { flex: 1; min-width: 0; font-size: 19px; font-weight: 700; }
.cb-card-h em { flex: none; font-style: normal; padding: 3px 10px; border-radius: 999px; background: rgba(240,199,104,.12); color: var(--rlc-gold); font-size: 11.5px; font-weight: 700; letter-spacing: .04em; }
.cb-card-h em.price { background: rgba(255,255,255,.06); color: var(--rlc-text-dim); font-size: 13px; letter-spacing: 0; }
.cb-text { margin: 0 0 6px; color: var(--rlc-text-dim); font-size: 14px; line-height: 1.5; }
.cb-kv { font-size: 14.5px; }
.cb-kv dd small { display: block; margin-top: 2px; color: var(--rlc-text-faint); font: 500 12.5px var(--rlc-font); }
.cb-sec { margin: 14px 0 2px; color: var(--rlc-text-dim); font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; }
.cb-rows { display: flex; flex-direction: column; max-height: 210px; overflow: auto; }
.cb-rows::-webkit-scrollbar { width: 8px; }
.cb-rows::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.cb-offer { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--rlc-line); }
.cb-offer:first-child { border-top: 0; }
.cb-offer-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.cb-offer-text b { font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cb-offer-text span { color: var(--rlc-text-dim); font-size: 13px; }
.cb-line { display: grid; grid-template-columns: 72px minmax(0, 1fr) auto 90px; gap: 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--rlc-line); font-size: 14px; }
.cb-line:first-child { border-top: 0; }
.cb-line b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cb-dim { color: var(--rlc-text-dim); font-size: 13px; }
.cb-right { text-align: right; }
.cb-act { margin-top: 12px; display: flex; align-items: center; gap: 14px; }
.cb-act:empty { display: none; }
@media (max-width: 1300px) { .cb-cards { grid-template-columns: 1fr; } }
`;
