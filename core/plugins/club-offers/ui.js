"use strict";

/**
 * Club offers (window): Career › Club offers, and the offers on the game's "Career over" screen.
 * Manager careers only: the tab hides itself in player careers.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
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
  const teamOf = (id) => {
    const c = career();
    return c ? c.teams.find((x) => x.id === id) || null : null;
  };

  ctx.i18n.add({
    de: { "club-offers.sec.offers": "Angebote", "club-offers.sec.sacked": "Entlassung" },
    en: { "club-offers.sec.offers": "Offers", "club-offers.sec.sacked": "Sacked" },
  });

  const L = (de, en) => ({ de, en });
  const LEVELS = [L("Abstiegskandidat", "Bottom-of-the-table club"), L("Kleiner Club", "Small club"), L("Mittelfeld-Club", "Mid-table club"), L("Grosser Club", "Big club"), L("Weltklasse-Club", "World-class club")];
  const REPS = [L("Unbekannt", "Unknown"), L("Aufstrebend", "Rising"), L("Solide", "Solid"), L("Gefragt", "In demand"), L("Weltklasse", "World-class")];
  const level = (n) => ctx.t(LEVELS[n] || L("Club", "Club"));
  const repName = (n) => ctx.t(REPS[n] || REPS[0]);

  const ERRORS = {
    "manager-only": L("Nur in einer Manager-Karriere.", "Only in a manager career."),
    match: L("Spiele zuerst das laufende Match fertig.", "Finish the current match first."),
    gone: L("Dieses Angebot gibt es nicht mehr.", "This offer no longer exists."),
    club: L("Der Club wurde nicht gefunden.", "The club was not found."),
    game: L("Ein Teil des Spiels fehlt (siehe Log).", "A part of the game is missing (see the log)."),
  };

  let confirmId = null;
  let busy = false;

  // ------------------------------------------------------------------ actions

  function toast(msg, kind) {
    const st = ctx.game.get("showToast");
    if (typeof st === "function") st(msg, kind);
    else ctx.ui.toast(msg, kind);
  }
  /** the game's state changed in the main process: fetch it and draw again */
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
  async function accept(id) {
    if (busy) return;
    if (confirmId !== id) {
      confirmId = id;
      ctx.game.render();
      ctx.ui.refresh();
      return;
    }
    busy = true;
    try {
      const res = await ctx.invoke("accept", id);
      if (res && res.ok) toast(t("Willkommen bei {club}!", "Welcome to {club}!", { club: res.club }));
      else toast(ctx.t(ERRORS[res && res.error] || L("Das hat nicht geklappt.", "That did not work.")), "error");
    } catch (e) {
      toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
    }
    busy = false;
    confirmId = null;
    await reload();
  }
  async function decline(id) {
    if (busy) return;
    busy = true;
    try {
      await ctx.invoke("decline", id);
    } catch (e) {
      toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
    }
    busy = false;
    confirmId = null;
    await reload();
  }

  // ------------------------------------------------------------------ page

  ctx.ui.addTab({
    id: "club-offers.main",
    section: "career",
    title: { de: "Vereinsangebote", en: "Club offers" },
    subtitle: { de: "Clubs, die dich als Manager wollen. Wechselst du, kommt dein Spieler mit.", en: "Clubs that want you as their manager. If you move, your player comes with you." },
    order: 6,
    visible: isManager,
    badge: () => {
      const v = view();
      return v && !v.sacked ? v.offers.length : 0;
    },
    render(el, api) {
      const v = view();
      if (v) return draw(el, v, api);
      el.append(h("div", { class: "rlc-empty inline" }, t("Lädt …", "Loading …")));
      ctx.invoke("view").then((x) => {
        el.textContent = "";
        if (x) draw(el, x, api);
      });
    },
  });

  /** the page's state in one line in the head: the transfer window (or the new start after a sacking) */
  function headLine(v) {
    if (v.sacked) return t("Nach deiner Entlassung geben dir diese Clubs sofort eine neue Chance. Dein Spieler kommt mit.", "After your sacking, these clubs give you a new chance straight away. Your player comes with you.");
    const w = v.window;
    if (w && w.open) return w.closesOn ? t("Transferfenster offen ({kind}) bis {date}", "Transfer window open ({kind}) until {date}", { kind: windowName(w.kind), date: fmtDate(w.closesOn) }) : t("Transferfenster offen ({kind})", "Transfer window open ({kind})", { kind: windowName(w.kind) });
    if (w && w.nextOpens) return t("Transferfenster geschlossen · öffnet am {date}", "Transfer window closed · opens on {date}", { date: fmtDate(w.nextOpens) });
    return t("Angebote kommen nur in den Transferfenstern.", "Offers only come during the transfer windows.");
  }

  /** your standing on the left (like Ranked's stats card), the offers beside it */
  function draw(el, v, api) {
    const club = v.club || "";
    const rep = v.rep;
    const hasHead = !!(api && typeof api.head === "function");
    // staying is the page's one secondary button, in the head
    const stay = v.offers.length && !v.sacked ? h("button", { class: "rlc-btn secondary big", "data-focus-key": "co/stay", disabled: busy, onclick: () => decline(null) }, ctx.icon("check", 18), t("Bei {club} bleiben", "Stay at {club}", { club })) : null;
    if (hasHead) api.head({ sub: headLine(v), action: stay });

    const left = h(
      "div",
      { class: "co-card co-me" },
      h("div", { class: "co-card-h" }, ctx.icon("star", 18), h("b", null, t("Dein Ruf als Manager", "Your reputation as a manager"))),
      h("div", { class: "co-rep" }, rep ? repName(rep.level) : t("Noch offen", "Not yet known")),
      rep ? h("div", { class: "rlc-progress co-prog" }, h("i", { style: { width: Math.max(3, Math.round(rep.value * 100)) + "%" } })) : null,
      h("span", { class: "co-hint" }, rep ? t("Clubs auf dem Niveau: {level}", "Clubs at the level of: {level}", { level: level(rep.level) }) : t("Wird nach den ersten Spielen gemessen.", "Measured after your first games.")),
      h("dl", { class: "rlc-kv co-kv-me" }, club ? [h("dt", null, t("Dein Club", "Your club")), h("dd", null, club)] : null, h("dt", null, t("Offene Angebote", "Open offers")), h("dd", null, String(v.offers.length)))
    );
    if (v.history && v.history.length) {
      left.append(
        h("div", { class: "co-sec" }, t("Deine Wechsel", "Your moves")),
        h(
          "div",
          { class: "co-moves" },
          v.history.map((m) =>
            h(
              "div",
              { class: "co-move" },
              h("div", { class: "co-move-t" }, h("b", null, `${m.from} → ${m.to}`), h("span", null, `${fmtDate(m.date)} · ${t("Saison {n}", "Season {n}", { n: m.season })} · ${m.reason === "sacked" ? t("nach Entlassung", "after a sacking") : t("Angebot angenommen", "offer accepted")}`))
            )
          )
        )
      );
    }

    const w = v.window;
    const right = h("div", { class: "co-offers" }, h("div", { class: "co-sec top" }, v.sacked ? t("Ein Neustart", "A new start") : t("Angebote", "Offers")));
    if (v.offers.length) {
      right.append(h("div", { class: "co-grid" }, v.offers.map((o) => offerCard(o, v.sacked))));
      if (stay && !hasHead) right.append(h("div", { class: "co-stay" }, stay));
      if (!v.sacked) right.append(h("p", { class: "co-note" }, t("Bleiben lehnt alle Angebote ab. In diesem Fenster ruft dann niemand mehr an.", "Staying declines every offer. Nobody else calls in this window.")));
    } else {
      right.append(
        h(
          "p",
          { class: "co-note" },
          w && w.open
            ? t("Im Moment kein Angebot. Neue Angebote kommen per Mail, solange das Fenster offen ist.", "No offer right now. New offers arrive by mail while the window is open.")
            : t("Kein Angebot. Clubs melden sich in den Transferfenstern, je nach deiner Saison und deinem Ruf.", "No offer. Clubs call during the transfer windows, depending on your season and your reputation.")
        )
      );
    }
    el.append(h("div", { class: "co-stage" }, left, right));
  }

  function offerCard(o, sacked) {
    const team = teamOf(o.clubId);
    const confirming = confirmId === o.id;
    return h(
      "div",
      { class: ["co-card", confirming && "confirm"] },
      h(
        "div",
        { class: "co-offer-h" },
        crest(team, o),
        h("div", { class: "co-offer-t" }, h("b", null, o.name), h("span", null, `${o.regionName} · ${t("{pos}. von {n} in der Region", "{pos} of {n} in their region", { pos: o.regionPos, n: o.regionN })}`)),
        h("em", null, level(o.level))
      ),
      h(
        "dl",
        { class: "rlc-kv co-kv" },
        h("dt", null, t("Transferbudget", "Transfer budget")),
        h("dd", null, money(o.budget)),
        h("dt", null, t("Lohnbudget", "Wage budget")),
        h("dd", null, t("{money} pro Woche", "{money} a week", { money: money(o.wageBudget) })),
        o.lineup && o.lineup.length ? [h("dt", null, t("Startformation", "Starters")), h("dd", { class: "co-text-dd" }, o.lineup.join(", "))] : null,
        o.expires && !sacked ? [h("dt", null, t("Gilt bis", "Stands until")), h("dd", null, fmtDate(o.expires))] : null
      ),
      h("p", { class: "co-why" }, whyText(o.why)),
      h(
        "div",
        { class: "co-actions" },
        // a list of offers has no gold button per card; only the one confirm step turns gold
        h(
          "button",
          { class: ["rlc-btn", confirming && "gold"], "data-focus-key": "co/accept/" + o.id, disabled: busy, onclick: () => accept(o.id) },
          ctx.icon("check", 18),
          confirming ? t("Wechsel zu {club} bestätigen", "Confirm: sign for {club}", { club: o.name }) : t("Annehmen", "Accept")
        ),
        sacked ? null : h("button", { class: "rlc-btn ghost", "data-focus-key": "co/decline/" + o.id, disabled: busy, onclick: () => decline(o.id) }, t("Ablehnen", "Decline"))
      )
    );
  }

  // ------------------------------------------------------------------ the game's "Career over" screen

  try {
    ctx.hooks.after("hub:sackedHtml", (html) => {
      try {
        const v = view();
        if (!isManager() || !v || !v.sacked || !v.offers.length || typeof html !== "string") return html;
        const block =
          '<div class="co-sacked" style="text-align:left;margin:6px 0 18px;padding-top:16px;border-top:1px solid var(--line, rgba(255,255,255,.12))">' +
          `<div style="font-weight:800;text-transform:uppercase;letter-spacing:.08em;margin-bottom:4px">${esc(t("Neustart anderswo", "Bounce back elsewhere"))}</div>` +
          `<div style="opacity:.75;font-size:13px;line-height:1.45;margin-bottom:8px">${esc(t("Diese Clubs aus dem unteren Teil der Tabelle geben dir sofort eine neue Chance. Dein Spieler kommt mit.", "These clubs near the bottom of the table give you a new chance straight away. Your player comes with you."))}</div>` +
          v.offers.map(sackedCard).join("") +
          "</div>";
        const anchor = '<button class="btn primary" data-action="reset-career-confirm"';
        return html.includes(anchor) ? html.replace(anchor, block + anchor) : html + block;
      } catch (e) {
        ctx.log.error("sacked screen:", e);
        return html;
      }
    });
  } catch (e) {
    ctx.log.warn("the game's sacked screen was not found:", e.message);
  }

  function sackedCard(o) {
    const confirming = confirmId === o.id;
    return (
      '<div style="display:flex;align-items:center;gap:14px;padding:12px 14px;margin:8px 0;border:1px solid rgba(255,255,255,.12);border-radius:10px">' +
      `<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:16px">${esc(o.name)}</div>` +
      `<div style="opacity:.7;font-size:12.5px">${esc(o.regionName)} · ${esc(level(o.level))} · ${esc(t("Transferbudget {money}", "Transfer budget {money}", { money: money(o.budget) }))}</div></div>` +
      `<button class="btn ${confirming ? "primary" : ""}" data-action="club-offers-accept" data-offer="${o.id}" data-focus-key="co/sacked/${o.id}">` +
      esc(confirming ? t("Bestätigen: {club}", "Confirm: {club}", { club: o.name }) : t("Annehmen", "Accept")) +
      "</button></div>"
    );
  }

  document.addEventListener(
    "click",
    (ev) => {
      const el = ev.target && ev.target.closest ? ev.target.closest('[data-action="club-offers-accept"]') : null;
      if (!el) return;
      ev.preventDefault();
      ev.stopPropagation();
      accept(Number(el.getAttribute("data-offer")));
    },
    true
  );

  // ------------------------------------------------------------------ helpers

  function whyText(why) {
    return (
      {
        "step-up": t("Deine Saison hat sie beeindruckt: Sie wollen dich an der Seitenlinie.", "Your season has impressed them: they want you in charge."),
        noticed: t("Deine Resultate sind ihnen aufgefallen.", "Your results have caught their eye."),
        project: t("Sie trauen dir zu, ihr Projekt wieder in Gang zu bringen.", "They think you can get their project going again."),
        restart: t("Nach deiner Entlassung wollen sie dir eine Chance geben.", "After your sacking, they are ready to give you a chance."),
      }[why] || ""
    );
  }
  function windowName(kind) {
    return { "pre-season": t("Vor der Saison", "Pre-season"), "mid-season": t("Mitte der Saison", "Mid-season"), "off-season": t("Nach der Saison", "Off-season") }[kind] || t("Offen", "Open");
  }
  function crest(team, o) {
    const logo = team && team.logo;
    let src = null;
    if (logo) {
      const fn = ctx.game.get("logoSrc");
      try {
        src = typeof fn === "function" ? fn(logo) : "logos/" + encodeURI(logo);
      } catch (e) {
        src = null;
      }
    }
    const c = (team && team.colors && team.colors[0]) || "var(--rlc-surface-2)";
    return h("span", { class: "co-crest" }, src ? h("img", { src, alt: "" }) : h("i", { class: ctx.ui.asset("misc") ? "rlc-ph-org" : null, style: { background: c } }, (o.name || "?").slice(0, 2).toUpperCase()));
  }
  function money(v) {
    return ctx.ui.money(v || 0);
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
  if (typeof RLC !== "undefined") RLC.clubOffers = {
    view,
    accept: (id) => ((confirmId = id), accept(id)),
    decline, headLine, level, repName, whyText, windowName, fmtDate, money, teamOf, shown: isManager,
  };
};

const CSS = `
.co-note { margin: 0; color: var(--rlc-text-faint); font-size: 13.5px; line-height: 1.45; }
.co-stage { display: grid; grid-template-columns: minmax(320px, 400px) minmax(0, 1fr); gap: 28px; align-items: start; }
.co-card { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 22px 28px 18px; border-radius: 22px;
  background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.co-card.confirm { border-color: rgba(240,199,104,.6); }
.co-card-h { display: flex; align-items: center; gap: 10px; margin-bottom: 4px; }
.co-card-h .rlc-icon { color: var(--rlc-gold); flex: none; }
.co-card-h b { font-size: 19px; font-weight: 700; }
.co-rep { font-size: clamp(28px, 3.6vh, 38px); font-weight: 800; letter-spacing: -.01em; line-height: 1.1; }
.co-prog { margin: 6px 0 2px; height: 6px; }
.co-hint { color: var(--rlc-text-faint); font-size: 13px; }
.co-kv-me { margin-top: 6px; }
.co-sec { margin: 14px 0 2px; color: var(--rlc-text-dim); font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; }
.co-sec.top { margin: 2px 0 12px; }
.co-moves { display: flex; flex-direction: column; max-height: 220px; overflow: auto; }
.co-moves::-webkit-scrollbar { width: 8px; }
.co-moves::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.co-move { padding: 9px 0; border-top: 1px solid var(--rlc-line); }
.co-move:first-child { border-top: 0; }
.co-move-t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.co-move-t b { font-weight: 650; font-size: 14.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.co-move-t span { color: var(--rlc-text-dim); font-size: 12.5px; }

.co-offers { min-width: 0; }
.co-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 22px; align-items: start; margin-bottom: 14px; }
.co-offer-h { display: flex; align-items: center; gap: 14px; margin-bottom: 2px; }
.co-offer-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.co-offer-t b { font-size: 19px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.co-offer-t span { color: var(--rlc-text-dim); font-size: 13px; }
.co-offer-h em { flex: none; font-style: normal; padding: 3px 10px; border-radius: 999px; background: rgba(240,199,104,.12); color: var(--rlc-gold); font-size: 11.5px; font-weight: 700; letter-spacing: .04em; }
.co-crest { width: 46px; height: 46px; display: grid; place-items: center; flex: none; }
.co-crest img { max-width: 100%; max-height: 100%; object-fit: contain; filter: drop-shadow(0 6px 12px rgba(0,0,0,.45)); }
.co-crest i { width: 100%; height: 100%; display: grid; place-items: center; border-radius: 12px; font-style: normal; font-weight: 800; font-size: 13px; color: var(--rlc-text); }
.co-kv { font-size: 14.5px; }
.co-kv dd.co-text-dd { font: 500 14px var(--rlc-font); color: var(--rlc-text-dim); padding-left: 16px; }
.co-why { margin: 2px 0 0; color: var(--rlc-text-dim); font-size: 13.5px; line-height: 1.45; }
.co-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
.co-stay { margin-bottom: 10px; }
@media (max-width: 1300px) { .co-stage { grid-template-columns: 1fr; } }
`;
