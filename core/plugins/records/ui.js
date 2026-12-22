"use strict";

/**
 * Records (game window): the record book as a page (record list left, the chosen record's top ten right)
 * and a popup when a record is broken. The book comes from main.js; until main.js runs (it starts with the
 * game), the page builds it from the career the window has.
 */
module.exports = function activate(ctx) {
  const lib = ctx.recordsBook;
  if (!lib) {
    ctx.log.error("book.js did not load: the records stay off");
    return;
  }
  const { h, clear, keepFocus } = ctx.dom;
  const icon = ctx.icon;
  const t = (x, vars) => ctx.t(x, vars);
  const L = (de, en) => ({ de, en });
  const TAB = "records.main";

  ctx.i18n.add({ de: { "records.notify": "Meldungen" }, en: { "records.notify": "Notifications" } });

  // mails written while the game's language was not known yet stay English in the save: the window shows them in German
  if (ctx.ui.addGameTexts) {
    const texts = {
      "Record: {cat}": "Rekord: {cat}",
      "{who} sets a new record: {v} {unit}.": "{who} stellt einen neuen Rekord auf: {v} {unit}.",
      "The old record by {was} was {old}.": "Der alte Rekord von {was} lag bei {old}.",
      "Every record is under Stats → Records.": "Alle Rekorde findest du unter Statistiken → Rekorde.",
    };
    for (const c of lib.CATS) {
      if (c.label && c.label.en) texts[c.label.en] = c.label.de;
      if (c.unit && c.unit.en) texts[c.unit.en] = c.unit.de;
    }
    ctx.ui.addGameTexts(texts);
  }

  const career = () => {
    const s = ctx.game.snapshot();
    return s && s.career && s.career.teams ? s.career : null;
  };

  // ------------------------------------------------------------------ data

  const R = { group: "all", cat: null, data: null, loading: false, error: null, key: "" };
  let host = null;
  let root = null;
  let api = null; // the page's api (render's 2nd argument): the switch and the state line go into the page head

  function careerKey() {
    const c = career();
    return c ? [c.userTeamId, c.season, c.currentDate, (c.fixtures || []).filter((f) => f && f.played).length].join("|") : "";
  }

  /** the book from main.js, or built here from the career when main.js is not running yet */
  function load() {
    if (R.loading) return;
    R.loading = true;
    ctx
      .invoke("book")
      .then((d) => {
        if (!d) throw new Error("no career");
        return d;
      })
      .catch((e) => {
        const c = career();
        if (!c) throw e;
        ctx.log.info("book from the window (main part not running): " + e.message);
        const r = lib.compute(c);
        return { books: r.boards, teams: lib.teamsOf(c, r.boards), games: r.games, season: c.season, userTeamId: c.userTeamId, userPlayerId: c.userPlayerId, saved: false };
      })
      .then(
        (d) => {
          R.loading = false;
          R.error = null;
          R.data = d;
          draw();
        },
        (e) => {
          R.loading = false;
          R.error = e && e.message ? e.message : String(e);
          draw();
        }
      );
  }

  // ------------------------------------------------------------------ helpers

  const lang = () => (t(L("de", "en")) === "de" ? "de" : "en");
  const MONTHS = {
    de: ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."],
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  };
  function day(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return "";
    const mo = MONTHS[lang()][+m[2] - 1];
    return lang() === "de" ? `${+m[3]}. ${mo} ${m[1]}` : `${+m[3]} ${mo} ${m[1]}`;
  }
  const fmt = (n) => ctx.ui.number(n);
  const evName = (n) => (n ? t({ en: String(n) }) : "");

  function logoUrl(logo) {
    const f = ctx.game.get("logoSrc");
    try {
      if (typeof f === "function") return f(logo);
    } catch (e) {
      /* plain path below */
    }
    return "logos/" + encodeURI(logo);
  }
  function crest(team, size) {
    const box = h("span", { class: "rec-crest", style: { width: size + "px", height: size + "px" } });
    const text = () => {
      clear(box);
      box.classList.add("txt");
      // our empty shield behind the short name (core/assets/misc), when the pictures are there
      if (ctx.ui.asset("misc")) box.classList.add("rlc-ph-org");
      box.style.fontSize = Math.max(9, Math.round(size * 0.32)) + "px";
      box.textContent = String((team && (team.abbrev || team.name)) || "–").slice(0, 3).toUpperCase();
    };
    if (team && team.logo) {
      const img = h("img", { src: logoUrl(team.logo), alt: "", draggable: "false" });
      img.addEventListener("error", text);
      box.append(img);
    } else text();
    return box;
  }
  const teamOf = (id) => (R.data && R.data.teams && id != null ? R.data.teams[id] : null);
  const mine = (e) => !!R.data && ((e.pid != null && e.pid === R.data.userPlayerId) || (e.pid == null && e.tid != null && e.tid === R.data.userTeamId));

  /** a record holder: player name with the club, or the club */
  function holderName(e) {
    return e.name || e.team || "?";
  }
  function holderSub(e) {
    if (e.name) return e.team || (e.retired ? t(L("Zurückgetreten", "Retired")) : t(L("Ohne Team", "No team")));
    return "";
  }

  function context(c, e) {
    const bits = [];
    const opp = e.opp ? t(L("gegen {team}", "vs {team}"), { team: e.opp }) : "";
    if (c.group === "game") bits.push(opp, evName(e.ev), day(e.date));
    else if (c.id === "match.margin" || c.id === "match.total") bits.push(`${e.score || ""} ${opp}${e.ot ? " (OT)" : ""}`.trim(), evName(e.ev), day(e.date));
    else if (c.id === "match.comeback") bits.push(t(L("{down} hinten, {score} gewonnen {opp}", "{down} down, won {score} {opp}"), { down: e.down || "", score: e.score || "", opp }), evName(e.ev), day(e.date));
    else if (c.group === "season") bits.push(t(L("Saison {n}", "Season {n}"), { n: e.season }), t(L("{n} Spiele", "{n} games"), { n: e.games || 0 }), e.live ? t(L("läuft", "in progress")) : "");
    else if (c.group === "career") bits.push(t(L("{n} Spiele", "{n} games"), { n: e.games || 0 }), e.retired ? t(L("zurückgetreten", "retired")) : "");
    else if (c.id === "team.streak") bits.push(`${day(e.date)} – ${day(e.to)}`, e.live ? t(L("läuft noch", "still going")) : "");
    else if (c.id === "team.titles") bits.push(["worlds", "major", "open"].filter((k) => e.kinds && e.kinds[k]).map((k) => `${e.kinds[k]}× ${{ worlds: "Worlds", major: "Major", open: "Open" }[k]}`).join(" · "));
    else if (c.id === "team.points") bits.push(t(L("Saison {n}", "Season {n}"), { n: e.season }), e.live ? t(L("läuft", "in progress")) : "");
    return bits.filter(Boolean).join("  ·  ");
  }

  // ------------------------------------------------------------------ page

  function cats() {
    return lib.CATS.filter((c) => R.group === "all" || c.group === R.group);
  }

  function draw() {
    if (!host || !host.isConnected) return;
    keepFocus(host, () => {
      clear(host);
      root = h("div", { class: "rec-root" });
      host.append(root);
      head();
      if (R.error && !R.data) {
        root.append(
          h(
            "div",
            { class: "rlc-empty rec-empty" },
            t(L("Die Rekorde konnten nicht geladen werden: {msg}", "The records could not be loaded: {msg}"), { msg: R.error }),
            h("div", null, h("button", { class: "rlc-btn small", "data-focus-key": "rec/retry", onclick: () => ((R.error = null), load()) }, t(L("Nochmals versuchen", "Try again"))))
          )
        );
        return;
      }
      if (!R.data) {
        root.append(h("div", { class: "rlc-empty rec-empty" }, t(L("Rekorde werden gelesen …", "Reading the records …"))));
        return;
      }
      const list = cats();
      if (!list.some((c) => c.id === R.cat)) R.cat = list[0] ? list[0].id : null;
      const master = h("div", { class: "rec-list", role: "list" });
      let last = null;
      for (const c of list) {
        if (c.group !== last) {
          const g = lib.GROUPS.find((x) => x.id === c.group);
          master.append(h("div", { class: "rec-group-h" }, t(g.label)));
          last = c.group;
        }
        master.append(catRow(c));
      }
      const detail = h("div", { class: "rec-detail" });
      root.append(h("div", { class: "rec-split" }, h("div", { class: "rec-card rec-master" }, master), detail));
      fillDetail(detail, lib.catById.get(R.cat));
      requestAnimationFrame(() => {
        const on = master.querySelector(".rec-row.active");
        if (on) on.scrollIntoView({ block: "nearest" });
      });
    });
  }

  /** the page head: the groups as the switch in the middle, "289 games in the book" as the line under the title */
  function head() {
    if (!api || typeof api.head !== "function") return;
    let sub = null;
    if (R.data) {
      sub = t(L("{n} Spiele im Buch", "{n} games in the book"), { n: fmt(R.data.games) });
      if (R.data.saved === false) sub += "  ·  " + t(L("wird ab dem nächsten Spielstart gespeichert", "saved from the next game start"));
    }
    // the switch is drawn once and then only marked, so a press on it keeps the controller's place
    if (groupPills && groupPills.isConnected) {
      markPills(groupPills, "rec/group/" + R.group);
      api.head({ sub });
      return;
    }
    const items = [{ id: "all", title: L("Alle", "All") }].concat(lib.GROUPS.map((g) => ({ id: g.id, title: g.label })));
    groupPills = ctx.ui.kit.pills({
      key: "rec/group",
      className: "rec-pills",
      value: R.group,
      items,
      onSelect: (id) => {
        if (R.group === id) return;
        R.group = id;
        R.cat = null;
        draw();
      },
    });
    api.head({ center: groupPills, sub });
  }
  let groupPills = null;
  /** mark the pill with this focus key as the chosen one */
  function markPills(el, key) {
    for (const b of el.querySelectorAll(".rlc-pill")) {
      const on = b.getAttribute("data-focus-key") === key;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    }
  }

  function catRow(c) {
    const top = ((R.data.books || {})[c.id] || [])[0];
    return h(
      "button",
      {
        class: ["rec-row", c.id === R.cat && "active", top && mine(top) && "mine"],
        role: "listitem",
        "data-focus-key": "rec/cat/" + c.id,
        "data-rec-pick": c.id,
        onclick: (e) => pick(c.id, e.currentTarget, true),
      },
      h("span", { class: "rec-row-main" }, h("span", { class: "rec-row-label" }, t(c.label)), h("span", { class: "rec-row-who" }, top ? holderName(top) + (top.name && top.team ? " · " + top.team : "") : t(L("Noch kein Rekord", "No record yet")))),
      h("span", { class: "rec-row-v num" }, top ? fmt(top.v) : "–")
    );
  }

  function pick(id, el, clicked) {
    if (R.cat === id) {
      if (clicked && !ctx.input.pointer) {
        const first = root && root.querySelector(".rec-detail button");
        if (first) ctx.focus.mark(first, true);
      }
      return;
    }
    R.cat = id;
    if (!root) return;
    for (const r of root.querySelectorAll(".rec-row.active")) r.classList.remove("active");
    if (el) el.classList.add("active");
    const detail = root.querySelector(".rec-detail");
    if (detail) {
      fillDetail(detail, lib.catById.get(id));
      detail.scrollTop = 0;
    }
  }

  function fillDetail(el, c) {
    clear(el);
    if (!c) return;
    const entries = (R.data.books || {})[c.id] || [];
    const g = lib.GROUPS.find((x) => x.id === c.group);
    const top = entries[0];
    const team = top ? teamOf(top.tid) : null;
    // the hero: the record and its holder on the background, the number big with a soft gold glow (no frame)
    el.append(
      h(
        "div",
        { class: ["rec-hero", top && mine(top) && "mine"] },
        h(
          "div",
          { class: "rec-hero-text" },
          h("div", { class: "rec-eyebrow" }, t(g.label)),
          h("h2", null, t(c.label)),
          top
            ? h(
                "div",
                { class: "rec-holder" },
                crest(team, 52),
                h("div", null, h("b", null, holderName(top)), holderSub(top) ? h("span", null, holderSub(top)) : null, h("small", null, context(c, top)))
              )
            : h("div", { class: "rlc-empty inline rec-empty" }, t(L("Noch niemand hat diesen Rekord aufgestellt.", "Nobody has set this record yet.")))
        ),
        top ? h("div", { class: "rec-big" }, h("b", { class: "num" }, fmt(top.v)), h("span", null, t(c.unit))) : null
      )
    );
    if (entries.length > 1) {
      el.append(
        h(
          "div",
          { class: "rec-card rec-table" },
          h("div", { class: "rec-tr head" }, h("span", null, "#"), h("span", null, t(c.unit)), h("span", null), h("span", null, t(c.group === "team" || c.group === "match" ? L("Team", "Team") : L("Spieler", "Player"))), h("span", null, t(L("Wann", "When")))),
          h(
            "div",
            { class: "rec-rows" },
            entries.map((e, i) =>
              h(
                "div",
                { class: ["rec-tr", mine(e) && "mine"] },
                h("span", { class: "rec-n" }, placeBadge(i + 1)),
                h("span", { class: "rec-v num" }, fmt(e.v)),
                crest(teamOf(e.tid), 26),
                h("span", { class: "rec-who" }, h("b", null, holderName(e)), holderSub(e) ? h("small", null, holderSub(e)) : null),
                h("span", { class: "rec-ctx" }, context(c, e))
              )
            )
          )
        )
      );
    }
    el.append(
      h(
        "p",
        { class: "rec-note" },
        c.group === "game" || c.group === "match"
          ? t(L("Einzelspiele und Partien zählen die Serien deiner Region und der internationalen Turniere (nur von dort hat das Spiel die Spieldaten). 1v1, 2v2 und die WM zählen nicht.", "Single games and matches count the series of your region and the international events (the game has game data only for those). 1v1, 2v2 and the World Cup do not count."))
          : c.group === "team"
          ? t(L("Teamrekorde zählen alle Regionen: Serien, Titel (Opens, Majors, Worlds) und RLCS-Punkte.", "Team records count every region: series, titles (Opens, Majors, Worlds) and RLCS points."))
          : t(L("Saison- und Karriererekorde zählen alle Spieler aller Regionen. Ein Rekord bleibt, auch wenn sein Halter zurücktritt.", "Season and career records count every player of every region. A record stays even after its holder retires."))
      )
    );
  }

  /** places 1-3 as the leaderboard's badges (gold, silver, bronze), the rest as a plain number */
  function placeBadge(n) {
    return n <= 3 ? h("span", { class: ["rec-place", "p" + n] }, String(n)) : h("span", { class: "num" }, String(n));
  }

  ctx.focus.onMark((el) => {
    const id = el && el.getAttribute && el.getAttribute("data-rec-pick");
    if (id && root && root.contains(el)) pick(id, el, false);
  });

  ctx.ui.addTab({
    id: TAB,
    section: "stats",
    title: L("Rekorde", "Records"),
    order: 40,
    visible: () => !!career(),
    render(el, pageApi) {
      host = el;
      api = pageApi || null;
      groupPills = null;
      const k = careerKey();
      if (k !== R.key) {
        R.key = k;
        R.data = null;
      }
      draw();
      load(); // always fresh: matches may have been played since
      return () => {
        host = null;
        root = null;
        api = null;
        groupPills = null;
      };
    },
  });

  // for the menu inside Rocket League (ingame/ui/p-stats.js)
  if (typeof RLC !== "undefined") RLC.records = { view: () => ctx.invoke("book"), lib, holderName, holderSub, context };

  // ------------------------------------------------------------------ "record broken" popup

  // a core notification (Y / V opens the record); it never takes the focus away from the game
  const shown = new Set();
  function showPopup(items) {
    if (ctx.settings.get("popup") === false) return;
    const fresh = (items || []).filter((n) => n && !shown.has(n.id));
    if (!fresh.length) return;
    for (const n of fresh) shown.add(n.id);
    const n = fresh[fresh.length - 1];
    const c = lib.catById.get(n.cat);
    if (!c) return;
    const more = fresh.length > 1 ? `  (+${fresh.length - 1})` : "";
    ctx.ui.notify({
      kicker: t(L("Neuer Rekord", "New record")) + more,
      icon: icon("trophy", 16),
      title: t(c.label),
      text:
        `${fmt(n.v)} ${t(c.unit)} · ${n.who}${n.team ? " (" + n.team + ")" : ""}\n` +
        t(L("Bisher: {v} von {who}", "Before: {v} by {who}"), { v: fmt(n.prevV), who: n.prevWho + (n.prevTeam ? " (" + n.prevTeam + ")" : "") }),
      action: {
        label: L("Rekord ansehen", "View record"),
        run: () => {
          ctx.ui.select(TAB);
          R.group = "all";
          R.cat = n.cat;
          draw();
        },
      },
    });
    ctx.invoke("seen", { ids: fresh.map((x) => x.id) }).catch(() => {});
  }
  ctx.on("broken", (items) => {
    showPopup(items);
    if (host && host.isConnected) {
      R.data = null;
      load();
    }
  });
  // news that came while the window was loading
  ctx
    .invoke("news")
    .then((items) => showPopup(items))
    .catch(() => {});

  ctx.ui.addStyle(CSS);
};



const CSS = `
/* the record book fills the page: its lists scroll, the page does not */
.rlc-host:not(.hidden):has(.rec-root) { display: flex; flex-direction: column; overflow: hidden; padding-bottom: 14px; }
.rlc-host:has(.rec-root) > .rlc-page { flex: 1 1 auto; min-height: 0; max-width: none; display: flex; flex-direction: column; }
.rlc-host:has(.rec-root) > .rlc-page > .rlc-page { flex: 1 1 auto; min-height: 0; max-width: none; display: flex; flex-direction: column; }
.rec-root { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 14px; }
.rec-root ::-webkit-scrollbar { width: 8px; }
.rec-root ::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.rec-pills { margin-bottom: 0; }

/* the Ranked card */
.rec-card { border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }

.rec-split { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(400px, 32%) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 28px; }
.rec-master { min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.rec-list { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 6px 10px 10px; display: flex; flex-direction: column; scrollbar-width: thin; }
.rec-group-h { padding: 16px 14px 6px; font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; color: var(--rlc-text-dim); }
.rec-group-h:first-child { padding-top: 10px; }
/* rows with thin lines; the chosen one like your own row on the leaderboard */
.rec-row { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 56px; padding: 8px 16px 8px 14px; border: 0; border-top: 1px solid rgba(255,255,255,.05); border-radius: 12px; background: none; text-align: left; color: var(--rlc-text); transition: background var(--rlc-speed); }
.rec-group-h + .rec-row { border-top-color: transparent; }
.rec-row:hover, .rec-row.gp-focus, .rec-row:focus-visible { background: var(--rlc-gold-soft); }
.rec-row.active { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.rec-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.rec-row-label { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rec-row-who { font-size: 13px; color: var(--rlc-text-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rec-row.mine .rec-row-who { color: var(--rlc-gold-2); }
.rec-row-v { flex: none; min-width: 44px; text-align: right; font: 700 20px var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.rec-row.active .rec-row-v { color: var(--rlc-gold); }

.rec-detail { min-height: 0; display: flex; flex-direction: column; gap: 18px; overflow-x: hidden; overflow-y: auto; padding: 0 2px 4px 0; }
/* the hero: no frame, the number large with a soft gold glow */
.rec-hero { flex: none; display: flex; align-items: center; gap: 28px; padding: 6px 8px 0 4px; }
.rec-hero-text { flex: 1; min-width: 0; }
.rec-eyebrow { font-size: 12.5px; font-weight: 650; letter-spacing: .12em; text-transform: uppercase; color: var(--rlc-gold); }
.rec-root h2 { margin: 6px 0 16px; font-size: clamp(28px, 3.6vh, 38px); font-weight: 800; letter-spacing: -.015em; line-height: 1.1; text-shadow: 0 2px 18px rgba(0,0,0,.6); }
.rec-holder { display: flex; align-items: center; gap: 16px; min-width: 0; }
.rec-holder > div { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
.rec-holder b { font-size: 20px; font-weight: 750; }
.rec-hero.mine .rec-holder b { color: var(--rlc-gold-2); }
.rec-holder span { color: var(--rlc-text-dim); font-size: 15px; }
.rec-holder small { color: var(--rlc-text-faint); font-size: 13.5px; margin-top: 2px; }
.rec-big { position: relative; flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 190px; padding: 10px 24px; isolation: isolate; }
.rec-big::before { content: ""; position: absolute; z-index: -1; inset: -20% -10%; border-radius: 50%; background: radial-gradient(closest-side, rgba(240,199,104,.16), transparent); }
.rec-big b { font: 800 56px/1 var(--rlc-font-num); font-variant-numeric: tabular-nums; color: var(--rlc-gold); text-shadow: 0 6px 24px rgba(0,0,0,.5); }
.rec-big span { margin-top: 8px; font-size: 12.5px; font-weight: 650; letter-spacing: .08em; text-transform: uppercase; color: var(--rlc-text-dim); text-align: center; }

/* the leaderboard: one table card like Ranked's, only the rows scroll */
.rec-table { flex: 0 1 auto; min-height: 0; display: flex; flex-direction: column; padding: 8px 22px 10px; }
.rec-rows { min-height: 0; overflow-y: auto; scrollbar-width: thin; }
.rec-tr { display: grid; grid-template-columns: 56px 80px 26px minmax(160px, 1fr) minmax(0, 1.5fr); align-items: center; gap: 14px; padding: 7px 8px; border-top: 1px solid rgba(255,255,255,.05); font-size: 16px; }
.rec-rows > .rec-tr:first-child { border-top: 0; }
.rec-tr.head { padding: 12px 8px; border-top: 0; border-bottom: 1px solid rgba(255,255,255,.07); color: var(--rlc-text-faint); font-size: 13px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
.rec-tr.head > span:nth-child(-n+2) { text-align: center; }
.rec-tr.mine { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); border-radius: 8px; }
.rec-n { display: flex; justify-content: center; color: var(--rlc-text-dim); font-family: var(--rlc-font-num); font-weight: 700; }
.rec-place { display: inline-grid; place-items: center; min-width: 32px; height: 22px; padding: 0 6px; border-radius: 7px; font: 800 13px var(--rlc-font-num); }
.rec-place.p1 { background: linear-gradient(180deg, #f3cd72, #c9962f); color: #3a2a07; }
.rec-place.p2 { background: linear-gradient(180deg, #d6dbe2, #8e98a5); color: #1c2026; }
.rec-place.p3 { background: linear-gradient(180deg, #d9a273, #9a6238); color: #2a1709; }
.rec-v { text-align: center; font: 650 17px var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.rec-who { display: flex; flex-direction: column; min-width: 0; }
.rec-who b { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rec-who small { color: var(--rlc-text-faint); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rec-tr.mine .rec-who b { color: var(--rlc-gold-2); }
.rec-ctx { color: var(--rlc-text-dim); font-size: 14px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rec-note { flex: none; margin: 0 2px; color: var(--rlc-text-faint); font-size: 13px; line-height: 1.5; max-width: 900px; }

.rec-crest { flex: none; display: inline-grid; place-items: center; }
.rec-crest img { max-width: 100%; max-height: 100%; object-fit: contain; filter: drop-shadow(0 2px 6px rgba(0,0,0,.45)); }
.rec-crest.txt { border-radius: 8px; background: var(--rlc-surface-3); border: 1px solid var(--rlc-line-2); color: var(--rlc-text); font-family: var(--rlc-font-num); font-weight: 700; }
@media (max-width: 1250px) { .rec-split { grid-template-columns: minmax(300px, 40%) minmax(0, 1fr); } .rec-tr { grid-template-columns: 44px 60px 26px minmax(0, 1fr); } .rec-ctx { grid-column: 3 / -1; white-space: normal; } .rec-tr.head > span:last-child { display: none; } .rec-hero { flex-wrap: wrap; } }
`;
