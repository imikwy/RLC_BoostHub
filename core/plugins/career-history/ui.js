"use strict";

/**
 * My career (window): Career › My career.
 * Left: "Season by season" and one entry per club (newest first). Right: the details of what is selected.
 * Moving the selection with keys or a pad shows the details right away.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const t = (de, en, vars) => ctx.t({ de, en }, vars);
  const lang = () => (typeof RLC !== "undefined" && RLC.i18n ? RLC.i18n.language : "en");
  const career = () => {
    const s = ctx.game.snapshot();
    return s && s.career && Array.isArray(s.career.teams) ? s.career : null;
  };

  ctx.i18n.add({
    de: { "career-history.sec.save": "Spielstand", "career-history.sec.view": "Anzeige" },
    en: { "career-history.sec.save": "Save", "career-history.sec.view": "Display" },
  });

  let pick = "overview";

  ctx.ui.addTab({
    id: "career-history.main",
    section: "stats",
    title: { de: "Laufbahn", en: "Career path" },
    subtitle: { de: "Deine Clubs, wie es jeweils endete, deine Titel und das RLCS-Ranking Saison für Saison.", en: "Your clubs, how each one ended, your titles and the RLCS ranking season by season." },
    order: 5,
    visible: () => !!career(),
    render(el, api) {
      const head = (def) => {
        if (api && typeof api.head === "function") api.head(def);
      };
      el.append(h("div", { class: "ch-wait" }, t("Lädt …", "Loading …")));
      let alive = true;
      ctx
        .invoke("summary")
        .then((sum) => {
          if (!alive) return;
          el.textContent = "";
          if (!sum || !sum.stints || !sum.stints.length) {
            el.append(h("div", { class: "rlc-empty inline ch-empty" }, t("Noch keine Karriere zum Anzeigen.", "No career to show yet.")));
            return;
          }
          // the page's state in one line under the title: clubs, titles, seasons and where you are now
          head({ sub: headLine(sum) });
          draw(el, sum);
        })
        .catch((e) => {
          if (!alive) return;
          el.textContent = "";
          el.append(h("div", { class: "rlc-problem" }, t("Konnte die Karriere nicht laden: {msg}", "Could not load the career: {msg}", { msg: e.message })));
        });
      return () => {
        alive = false;
      };
    },
  });

  // ------------------------------------------------------------------ page

  function draw(el, sum) {
    const keys = ["overview", ...sum.stints.map((s, i) => "c" + i)];
    if (!keys.includes(pick)) pick = "overview";
    const detail = h("div", { class: "ch-card ch-detail" });
    const items = [];
    const select = (key) => {
      if (pick === key && detail.firstChild) return;
      pick = key;
      for (const b of items) b.classList.toggle("active", b.dataset.key === key);
      detail.textContent = "";
      detail.append(...detailOf(sum, key));
      detail.scrollTop = 0;
    };
    const item = (key, ...children) => {
      const b = h("button", { class: ["ch-item", key === pick && "active"], "data-key": key, "data-focus-key": "ch/" + key, onclick: () => select(key), onfocus: () => select(key) }, ...children);
      items.push(b);
      return b;
    };

    const list = h(
      "div",
      { class: "ch-list" },
      item(
        "overview",
        h("div", { class: "ch-item-icon" }, ctx.icon("chart", 22)),
        h(
          "div",
          { class: "ch-item-text" },
          h("b", null, t("Saison für Saison", "Season by season")),
          h("span", null, sum.startDate ? t("Seit {date}", "Since {date}", { date: fmtDate(sum.startDate) }) : "")
        )
      ),
      sum.stints.map((s, i) =>
        item(
          "c" + i,
          crest(s, 30),
          h("div", { class: "ch-item-text" }, h("b", null, s.name), h("span", null, dates(s))),
          h("div", { class: "ch-item-side" }, reasonChip(s), h("small", null, titleCount(s.titles.length)))
        )
      )
    );

    detail.append(...detailOf(sum, pick));
    el.append(h("div", { class: "ch-root" }, h("div", { class: "ch-split" }, h("div", { class: "ch-card ch-master" }, list), detail)));
  }

  /** "2 clubs · 1 title · 1 season · at GHT since 28 Oct 2025" */
  function headLine(sum) {
    const n = sum.seasons.length;
    const cur = sum.stints[0];
    const bits = [
      sum.clubs === 1 ? t("1 Club", "1 club") : t("{n} Clubs", "{n} clubs", { n: sum.clubs }),
      sum.titles === 1 ? t("1 Titel", "1 title") : t("{n} Titel", "{n} titles", { n: sum.titles }),
      n === 1 ? t("1 Saison", "1 season") : t("{n} Saisons", "{n} seasons", { n }),
    ];
    if (cur) bits.push(cur.start ? t("Bei {club} seit {date}", "At {club} since {date}", { club: cur.name, date: fmtDate(cur.start) }) : cur.name);
    return bits.join("  ·  ");
  }

  function detailOf(sum, key) {
    if (key === "overview") {
      return [
        h("h3", { class: "ch-title" }, t("Saison für Saison", "Season by season")),
        h("p", { class: "ch-note" }, sum.type === "player" ? t("Dein Club am Ende jeder Saison, sein Platz im RLCS-Ranking und deine Zahlen.", "Your club at the end of each season, its place in the RLCS ranking and your numbers.") : t("Dein Club am Ende jeder Saison und sein Platz im RLCS-Ranking, weltweit und in seiner Region.", "Your club at the end of each season and its place in the RLCS ranking, worldwide and in its region.")),
        seasonTable(sum.seasons, true, sum.type === "player"),
      ];
    }
    const s = sum.stints[Number(key.slice(1))];
    if (!s) return [];
    const out = [
      h(
        "div",
        { class: "ch-head" },
        crest(s, 56),
        h("div", { class: "ch-head-text" }, h("h2", null, s.name), h("span", null, [s.regionName, dates(s)].filter(Boolean).join("  ·  "))),
        reasonChip(s)
      ),
      h("div", { class: "ch-reason" }, ctx.icon(s.reason === "current" ? "check" : "forward", 16), reasonText(s)),
    ];

    if (s.record && s.record.length) {
      const sumOf = (k) => s.record.reduce((n, r) => n + (Number(r[k]) || 0), 0);
      out.push(
        h("div", { class: "rlc-section-title" }, t("Deine Bilanz hier", "Your record here")),
        h(
          "div",
          { class: "ch-stats" },
          mini(sumOf("played"), t("Serien", "Series")),
          mini(sumOf("won"), t("Gewonnen", "Won")),
          mini(sumOf("goals"), t("Tore", "Goals")),
          mini(sumOf("assists"), t("Vorlagen", "Assists")),
          mini(sumOf("mvps"), "MVPs")
        )
      );
    }

    out.push(h("div", { class: "rlc-section-title" }, t("Titel", "Titles")));
    out.push(
      s.titles.length
        ? h(
            "div",
            { class: "ch-rows" },
            s.titles.map((x) => h("div", { class: "ch-row" }, h("span", { class: "ch-gold" }, ctx.icon("trophy", 18)), h("b", null, x.name), h("span", { class: "ch-dim" }, kindName(x.type || x.kind)), h("span", { class: "ch-right" }, t("Saison {n}", "Season {n}", { n: x.season }))))
          )
        : h("p", { class: "ch-note" }, t("Kein Titel mit diesem Club.", "No title with this club."))
    );

    const kinds = BEST.filter((k) => s.best[k]);
    out.push(h("div", { class: "rlc-section-title" }, t("Beste Resultate", "Best results")));
    out.push(
      kinds.length
        ? h(
            "div",
            { class: "ch-rows" },
            kinds.map((k) => {
              const b = s.best[k];
              return h(
                "div",
                { class: "ch-row" },
                h("span", { class: b.place === 1 ? "ch-gold" : "ch-dim" }, ctx.icon("medal", 18)),
                h("b", null, kindName(k)),
                h("span", { class: "ch-dim" }, t("{n}× gespielt", "played {n}×", { n: b.played })),
                h("span", { class: "ch-right num" }, ordinal(b.place) + (b.times > 1 ? `  ×${b.times}` : ""))
              );
            })
          )
        : h("p", { class: "ch-note" }, t("Mit diesem Club noch kein Turnier beendet.", "No tournament finished with this club yet."))
    );

    out.push(h("div", { class: "rlc-section-title" }, t("Saison für Saison", "Season by season")));
    out.push(seasonTable(s.seasons, false, sum.type === "player"));
    return out;
  }

  function seasonTable(rows, withClub, player) {
    if (!rows.length) return h("p", { class: "ch-note" }, t("Noch keine Saison mit diesem Club.", "No season with this club yet."));
    const head = [t("Saison", "Season"), withClub && t("Club", "Club"), t("Welt", "World"), t("Region", "Region"), t("Punkte", "Points")];
    if (player) head.push(t("Spiele", "Games"), t("Siege", "Wins"), t("Tore", "Goals"), t("Vorl.", "Ast."), t("Paraden", "Saves"), "MVPs");
    const cols = head.filter((x) => x !== false);
    return h(
      "div",
      { class: "ch-table-wrap" },
      h(
        "table",
        { class: ["ch-table", player && "wide"] },
        h("thead", null, h("tr", null, cols.map((c, i) => h("th", { class: i < (withClub ? 2 : 1) ? "l" : "" }, c)))),
        h(
          "tbody",
          null,
          rows.map((r) => {
            const st = r.stats || {};
            return h(
              "tr",
              { class: r.done ? "" : "live" },
              h("td", { class: "l" }, t("Saison {n}", "Season {n}", { n: r.season }), r.done ? null : h("small", null, t("läuft", "ongoing"))),
              withClub ? h("td", { class: "l" }, r.club || "—") : null,
              h("td", { class: "num" }, r.world ? ordinal(r.world) : "—"),
              h("td", { class: "num" }, r.region ? ordinal(r.region) : "—"),
              h("td", { class: "num" }, String(r.points || 0)),
              player ? ["games", "wins", "goals", "assists", "saves", "mvps"].map((k) => h("td", { class: "num" }, r.stats ? String(st[k] || 0) : "—")) : null
            );
          })
        )
      )
    );
  }

  // ------------------------------------------------------------------ pieces

  function mini(value, label) {
    return h("div", null, h("b", { class: "num" }, String(value)), h("span", null, label));
  }
  function crest(s, size) {
    const src = logoSrc(s.logo);
    const c = (s.colors && s.colors[0]) || "#2a2e36";
    return h(
      "span",
      { class: "ch-crest", style: { width: size + "px", height: size + "px" } },
      src ? h("img", { src, alt: "" }) : h("i", { class: ctx.ui.asset("misc") ? "rlc-ph-org" : null, style: { background: c } }, (s.name || "?").slice(0, 2).toUpperCase())
    );
  }
  function logoSrc(logo) {
    if (!logo) return null;
    const fn = ctx.game.get("logoSrc");
    try {
      if (typeof fn === "function") return fn(logo);
    } catch (e) {
      /* fall back */
    }
    return /^(data:|https?:|rlcart:|logos\/)/.test(logo) ? logo : "logos/" + encodeURI(logo);
  }
  function titleCount(n) {
    return n === 0 ? t("Kein Titel", "No title") : n === 1 ? t("1 Titel", "1 title") : t("{n} Titel", "{n} titles", { n });
  }
  function reasonChip(s) {
    const map = {
      current: ["gold", t("Aktuell", "Current")],
      "sacked-now": ["bad", t("Entlassen", "Sacked")],
      sacked: ["bad", t("Entlassen", "Sacked")],
      offer: ["warn", t("Angebot angenommen", "Offer accepted")],
      transfer: ["warn", t("Transfer", "Transfer")],
      released: ["", t("Vertrag ausgelaufen", "Contract ended")],
      left: ["", t("Gewechselt", "Moved on")],
    };
    const [cls, label] = map[s.reason] || map.left;
    return h("span", { class: ["rlc-chip", cls] }, label);
  }
  function reasonText(s) {
    const to = s.to || "?";
    switch (s.reason) {
      case "current":
        return t("Dein aktueller Club.", "Your current club.");
      case "sacked-now":
        return t("Der Vorstand hat dich entlassen.", "The board sacked you.");
      case "sacked":
        return t("Entlassen, danach hast du bei {club} unterschrieben.", "Sacked, then you signed for {club}.", { club: to });
      case "offer":
        return t("Du hast das Angebot von {club} angenommen.", "You accepted the offer from {club}.", { club: to });
      case "transfer":
        return s.fee ? t("Für {fee} zu {club} gewechselt.", "Moved to {club} for {fee}.", { club: to, fee: money(s.fee) }) : t("Zu {club} gewechselt.", "Moved to {club}.", { club: to });
      case "released":
        return t("Der Vertrag wurde nicht verlängert, danach ging es zu {club}.", "The contract was not renewed, then you joined {club}.", { club: to });
      default:
        return t("Weiter zu {club}.", "Moved on to {club}.", { club: to });
    }
  }
  /** the lines of "best results", the big events first (the ones in the middle: seasons on record) */
  const BEST = ["worlds", "championship", "major", "kickoff", "lcq", "open", "regional", "league", "rivals", "promotion", "grid", "qualifier"];
  function kindName(k) {
    const past = typeof RLC !== "undefined" && RLC.historical && RLC.historical.text.TYPE;
    if (past && past[k] && !["open", "major", "lcq", "worlds"].includes(k)) return ctx.t(past[k]);
    return {
      open: t("Open", "Open"),
      major: t("Major", "Major"),
      lcq: t("Last Chance Qualifier", "Last Chance Qualifier"),
      worlds: t("Weltmeisterschaft", "World Championship"),
      // the tournaments plugin's events
      "rlcs-top": t("RLCS LAN", "RLCS LAN"),
      rlcs: t("RLCS", "RLCS"),
      intl: t("Internationales Turnier", "International event"),
      region: t("Cup", "Cup"),
      own: t("Eigenes Turnier", "Own tournament"),
    }[k] || k;
  }
  function dates(s) {
    return `${s.start ? fmtDate(s.start) : "?"} – ${s.end ? fmtDate(s.end) : t("heute", "today")}`;
  }
  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return iso || "";
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    try {
      return new Intl.DateTimeFormat(lang() === "de" ? "de-CH" : lang() === "en" ? "en-GB" : lang(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(d);
    } catch (e) {
      return iso.slice(0, 10);
    }
  }
  function ordinal(n) {
    if (lang() === "en") {
      const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th";
      return n + s;
    }
    return n + ".";
  }
  function money(v) {
    return ctx.ui.money(v || 0);
  }

  // for the menu inside Rocket League (ingame/ui/p-stats.js)
  if (typeof RLC !== "undefined") RLC.careerHistory = { view: () => ctx.invoke("summary"), headLine, reasonText, kindName, BEST, dates, ordinal };

  ctx.ui.addStyle(CSS);
};

const CSS = `
.ch-wait { color: var(--rlc-text-dim); }
/* the page fills the screen: the list and the details scroll inside their cards, the page does not */
.rlc-host:not(.hidden):has(.ch-root) { display: flex; flex-direction: column; overflow: hidden; padding-bottom: 14px; }
.rlc-host:has(.ch-root) > .rlc-page { flex: 1 1 auto; min-height: 0; max-width: none; display: flex; flex-direction: column; }
.rlc-host:has(.ch-root) > .rlc-page > .rlc-page { flex: 1 1 auto; min-height: 0; max-width: none; display: flex; flex-direction: column; }
.ch-root { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.ch-split { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(320px, 400px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 24px; align-items: start; }

/* the Ranked card */
.ch-card { min-height: 0; max-height: 100%; overflow: auto; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ch-card::-webkit-scrollbar { width: 8px; height: 8px; }
.ch-card::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.ch-master { padding: 8px 10px; }
.ch-list { display: flex; flex-direction: column; }
.ch-detail { padding: 22px 30px 18px; }

/* the list: rows with thin lines, the chosen one like your own row on the leaderboard */
.ch-item { display: flex; align-items: center; gap: 14px; width: 100%; padding: 12px 14px; border: 0; border-top: 1px solid rgba(255,255,255,.05); border-radius: 12px; background: none; text-align: left; color: var(--rlc-text);
  transition: background var(--rlc-speed); }
.ch-item:first-child { border-top-color: transparent; }
.ch-item:hover, .ch-item.gp-focus, .ch-item:focus-visible { background: var(--rlc-gold-soft); }
.ch-item.active { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.ch-item.active + .ch-item, .ch-item:hover + .ch-item { border-top-color: transparent; }
.ch-item-icon { width: 30px; height: 30px; display: grid; place-items: center; color: var(--rlc-gold); flex: none; }
.ch-item-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ch-item-text b { font-size: 16px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch-item-text span { font-size: 13px; color: var(--rlc-text-dim); }
.ch-item-side { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; flex: none; }
.ch-item-side small { font-size: 12.5px; color: var(--rlc-text-faint); }

.ch-crest { display: inline-grid; place-items: center; flex: none; }
.ch-crest img { max-width: 100%; max-height: 100%; object-fit: contain; filter: drop-shadow(0 4px 10px rgba(0,0,0,.45)); }
.ch-crest i { width: 100%; height: 100%; display: grid; place-items: center; border-radius: 8px; font-style: normal; font-weight: 800; font-size: 11px; color: var(--rlc-text); }

.ch-title { margin: 0 0 4px; font-size: 19px; font-weight: 700; }
.ch-head { display: flex; align-items: center; gap: 18px; padding: 0 0 4px; }
.ch-head-text { flex: 1; min-width: 0; }
.ch-head-text h2 { margin: 0 0 2px; font-size: 26px; font-weight: 800; letter-spacing: -.01em; }
.ch-head-text span { color: var(--rlc-text-dim); font-size: 14px; }
.ch-reason { display: flex; align-items: center; gap: 8px; margin-top: 8px; color: var(--rlc-text-dim); font-size: 14.5px; }
.ch-reason .rlc-icon { color: var(--rlc-gold); }
.ch-note { margin: 0 0 12px; color: var(--rlc-text-dim); font-size: 14px; }
.ch-detail .rlc-section-title { margin: 24px 0 8px; }

/* rows: label left, value right, a thin line between them */
.ch-rows { display: flex; flex-direction: column; }
.ch-row { display: grid; grid-template-columns: 26px minmax(0, 1fr) auto minmax(90px, auto); gap: 12px; align-items: center; padding: 11px 4px; border-top: 1px solid rgba(255,255,255,.07); font-size: 16px; }
.ch-row:first-child { border-top: 0; }
.ch-row b { font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch-gold { color: var(--rlc-gold); display: inline-flex; }
.ch-dim { color: var(--rlc-text-dim); font-size: 14px; display: inline-flex; }
.ch-right { text-align: right; color: var(--rlc-text); font-weight: 700; }

/* big numbers with a small label, no boxes */
.ch-stats { display: flex; flex-wrap: wrap; gap: 10px 44px; }
.ch-stats > div { display: flex; flex-direction: column-reverse; gap: 4px; min-width: 0; }
.ch-stats b { font: 800 28px/1.05 var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.ch-stats span { color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }

/* the season table, like the Ranked leaderboard */
.ch-table-wrap { overflow-x: auto; }
.ch-table { width: 100%; border-collapse: collapse; font-size: 16px; }
.ch-table th { padding: 12px 8px; text-align: center; color: var(--rlc-text-faint); font-size: 13px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; border-bottom: 1px solid rgba(255,255,255,.07); white-space: nowrap; }
.ch-table td { padding: 10px 8px; text-align: center; border-top: 1px solid rgba(255,255,255,.05); white-space: nowrap; }
.ch-table tbody tr:first-child td { border-top: 0; }
.ch-table td.num { font-family: var(--rlc-font-num); font-weight: 650; font-variant-numeric: tabular-nums; }
.ch-table .l { text-align: left; }
.ch-table td.l:first-child { font-weight: 700; }
.ch-table td small { margin-left: 8px; padding: 2px 9px; border-radius: 999px; background: var(--rlc-gold-soft); color: var(--rlc-gold-2); font-size: 11.5px; font-weight: 650; }
.ch-table tbody tr:hover td { background: var(--rlc-gold-soft); }
@media (max-width: 1250px) { .ch-split { grid-template-columns: minmax(280px, 34%) minmax(0, 1fr); } .ch-detail { padding: 18px 20px; } }
`;
