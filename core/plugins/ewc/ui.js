"use strict";

/**
 * Esports World Cup (game window): a page in "Competitions" (groups, playoffs, LCQ, field, prize money),
 * a tab on the home screen while the event runs, the EWC in the game's calendar and the competition's name on
 * the game's match screens. Reads the view the main part adds to the game's snapshot (S.rlcCore.plugins.ewc).
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const t = ctx.t;
  const ui = ctx.ui;
  const L = (de, en) => ({ de, en });
  if (ctx.i18n && ctx.i18n.add) {
    ctx.i18n.add({
      de: { "ewc.section.career": "In dieser Karriere", "ewc.section.window": "Anzeige" },
      en: { "ewc.section.career": "In this career", "ewc.section.window": "Display" },
    });
  }

  const S = () => ctx.game.snapshot() || {};
  const career = () => (S().career && S().career.teams ? S().career : null);
  const info = () => (S().rlcCore && S().rlcCore.plugins && S().rlcCore.plugins[ctx.id]) || null;
  const isManager = () => !!career() && !!S().rlcCore && !!S().rlcCore.career && S().rlcCore.career.type === "manager";
  const view = () => (isManager() && info() && !info().off && info().events ? info() : null);
  const eventOf = (key) => {
    const v = view();
    return v ? v.events.find((e) => e.key === key) || null : null;
  };
  const today = () => (career() ? career().currentDate : "");
  const gameFn = (name) => {
    const f = ctx.game.get(name);
    return typeof f === "function" ? f : null;
  };
  const safe = (fn, fallback) => {
    try {
      return fn();
    } catch (e) {
      return fallback;
    }
  };

  // ------------------------------------------------------------------ texts

  const STAGE = {
    group: L("Gruppe", "Group"),
    r16: L("Achtelfinal", "Round of 16"),
    quarter: L("Viertelfinal", "Quarter-final"),
    semi: L("Halbfinal", "Semi-final"),
    third: L("Spiel um Platz 3", "Third place match"),
    final: L("Final", "Final"),
  };
  const ROUNDS = {
    r16: L("Achtelfinals", "Round of 16"),
    quarter: L("Viertelfinals", "Quarter-finals"),
    semi: L("Halbfinals", "Semi-finals"),
    final: L("Final", "Final"),
    third: L("Spiel um Platz 3", "Third place"),
  };
  const QUAL = {
    holder: L("Titelverteidiger", "Holder"),
    region: L("Region", "Region"),
    ranking: L("RLCS-Punkte", "RLCS points"),
    lcq: L("LCQ-Sieger", "LCQ winner"),
  };
  const MY = {
    later: [L("Einladungen nach dem Major 2", "Invitations after Major 2"), ""],
    invited: [L("Eingeladen", "Invited"), "ok"],
    lcq: [L("Spielt den LCQ", "Plays the LCQ"), "warn"],
    "lcq-out": [L("Im LCQ ausgeschieden", "Out in the LCQ"), "bad"],
    out: [L("Nicht dabei", "Not taking part"), ""],
    in: [L("Dabei", "In the event"), "ok"],
    eliminated: [L("Ausgeschieden", "Eliminated"), "bad"],
  };

  const isDe = () => t(L("1", "0")) === "1";
  const place = (n) => (isDe() ? `${n}.` : safe(() => gameFn("ordinal")(n), `${n}.`));
  const money = (n) => ctx.ui.money(n);
  /** one of the core's line icons, or null (an old core) */
  const icon = (name, size) => (typeof ctx.icon === "function" ? safe(() => ctx.icon(name, size), null) : null);
  const shortDate = (d) => safe(() => gameFn("fmtDateShort")(d), d);
  const placeRange = (p, prizes) => {
    const lines = prizes.map((x) => x.place).sort((a, b) => a - b);
    const next = lines.find((x) => x > p);
    const last = next ? next - 1 : 16;
    return last > p ? `${place(p)}–${place(last)}` : place(p);
  };
  const dateRange = (ev) => `${shortDate(ev.startDate)} – ${shortDate(ev.endDate)}`;

  // ------------------------------------------------------------------ clubs

  function clubOf(id) {
    const c = career();
    return c && id != null ? c.teams.find((x) => x && x.id === id) || null : null;
  }
  function crest(teamObj) {
    // no logo: our empty shield behind the short name (core/assets/misc), when the pictures are there
    const blank = ["ewc-crest", "blank", ctx.ui.asset("misc") && teamObj ? "rlc-ph-org" : ""];
    if (!teamObj || !teamObj.logo) return h("span", { class: blank }, teamObj ? String(teamObj.abbrev || teamObj.name || "?").slice(0, 3) : "");
    const src = safe(() => gameFn("logoSrc")(teamObj.logo), null);
    return src ? h("span", { class: "ewc-crest" }, h("img", { src, alt: "" })) : h("span", { class: blank }, String(teamObj.abbrev || teamObj.name).slice(0, 3));
  }
  const mine = (id) => career() && id === career().userTeamId;

  /** the text for a reference that is not decided yet ("Sieger VF 1", "1. Gruppe A") */
  function refLabel(ev, ref) {
    if (!ref) return t(L("Offen", "TBD"));
    if (ref.seed != null) {
      if (ev.key === "ewc" && ev.groups.length) {
        const g = ev.groups[ref.seed % 2];
        return t(L("{n}. Gruppe {g}", "Group {g} #{n}"), { n: Math.floor(ref.seed / 2) + 1, g: g ? g.letter : "?" });
      }
      return t(L("Setzplatz {n}", "Seed {n}"), { n: ref.seed + 1 });
    }
    const from = ev.slots.find((s) => s.id === ref.from);
    const name = from ? slotName(ev, from) : "";
    return ref.take === "winner" ? t(L("Sieger {m}", "Winner {m}"), { m: name }) : t(L("Verlierer {m}", "Loser {m}"), { m: name });
  }
  function slotName(ev, s) {
    const x = s.id.slice(s.id.lastIndexOf("-") + 1);
    const n = (x.match(/\d+$/) || [""])[0];
    if (s.stage === "group") return t(L("Gruppe", "Group")) + " " + (x.startsWith("open") ? "R1" : x.startsWith("dec") ? "R3" : "R2");
    const short = { r16: L("AF", "R16"), quarter: L("VF", "QF"), semi: L("HF", "SF") }[s.stage];
    if (short) return `${t(short)} ${ev.key === "lcq" ? (s.id.match(/m(\d+)$/) || [, ""])[1] : n}`.trim();
    return t(STAGE[s.stage] || L(s.stage, s.stage));
  }

  // ------------------------------------------------------------------ pieces

  function matchCard(ev, s, opts = {}) {
    const side = (id, ref, idx) => {
      const club = clubOf(id);
      const won = s.winner != null && s.winner === id;
      const score = s.score ? s.score[idx] : null;
      return h(
        "div",
        { class: ["ewc-side", won && "win", s.winner != null && !won && "lose", mine(id) && "me", id == null && "tbd"] },
        id != null ? crest(club) : h("span", { class: "ewc-crest blank" }),
        h("span", { class: "ewc-name" }, club ? club.name : refLabel(ev, ref)),
        h("b", { class: "ewc-score num" }, score != null ? String(score) : "–")
      );
    };
    const played = s.winner != null;
    const meta = [opts.label || null, `Bo${s.bestOf}`, !played && s.day != null ? shortDate(addDays(ev.startDate, s.day)) : null].filter(Boolean).join(" · ");
    return h(
      "div",
      { class: ["ewc-match", played && "done", (mine(s.a) || mine(s.b)) && "mine"] },
      side(s.a, s.ra, 0),
      side(s.b, s.rb, 1),
      h("div", { class: "ewc-meta" }, meta)
    );
  }

  function addDays(d, n) {
    const [y, m, dd] = String(d).slice(0, 10).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, dd) + n * 86400000).toISOString().slice(0, 10);
  }

  function statusChip(row) {
    if (!row.status) return h("span", { class: "rlc-chip" }, t(L("Im Rennen", "Still in")));
    if (row.status === "out") return h("span", { class: "rlc-chip bad" }, t(L("Raus", "Out")));
    return h("span", { class: ["rlc-chip", row.status === "q1" || row.status === "q2" ? "warn" : "ok"] }, t(L("Playoffs als {n}.", "Playoffs as #{n}"), { n: row.status.slice(1) }));
  }

  function groupCard(ev, g, compact) {
    const head = h("div", { class: "ewc-g-head" }, h("b", null, t(L("Gruppe {g}", "Group {g}"), { g: g.letter })), h("span", { class: "ewc-dim" }, t(L("GSL, 4 kommen weiter", "GSL, 4 go through"))));
    const table = h(
      "div",
      { class: "ewc-table" },
      h("div", { class: "ewc-tr head" }, h("span", { class: "pos" }, "#"), h("span", { class: "club" }, t(L("Club", "Club"))), h("span", { class: "v" }, t(L("Serien", "Series"))), h("span", { class: "v" }, t(L("Spiele", "Games"))), h("span", { class: "st" }, "")),
      (g.table.length ? g.table : g.seeds.map((id, i) => ({ teamId: id, seed: i + 1, w: 0, l: 0, gw: 0, gl: 0, status: null }))).map((r, i) => {
        const club = clubOf(r.teamId);
        return h(
          "div",
          { class: ["ewc-tr", mine(r.teamId) && "me", r.status === "out" && "out"] },
          h("span", { class: "pos num" }, String(i + 1)),
          h("span", { class: "club" }, crest(club), h("span", { class: "ewc-name" }, club ? club.name : "?")),
          h("span", { class: "v num" }, `${r.w}-${r.l}`),
          h("span", { class: "v num" }, `${r.gw}-${r.gl}`),
          h("span", { class: "st" }, statusChip(r))
        );
      })
    );
    if (compact) return h("div", { class: "ewc-group" }, head, table);
    const slots = ev.slots.filter((s) => s.id.indexOf(g.prefix + "-") === 0);
    const col = (title, ids) =>
      h(
        "div",
        { class: "ewc-col" },
        h("div", { class: "ewc-col-h" }, t(title)),
        ids.map((x) => slots.find((s) => s.id.endsWith("-" + x))).filter(Boolean).map((s) => matchCard(ev, s))
      );
    return h(
      "div",
      { class: "ewc-group" },
      head,
      table,
      h(
        "div",
        { class: "ewc-g-rounds" },
        col(L("Runde 1", "Round 1"), ["open1", "open2", "open3", "open4"]),
        col(L("Runde 2", "Round 2"), ["win1", "win2", "elim1", "elim2"]),
        col(L("Entscheidung", "Deciders"), ["dec1", "dec2"])
      )
    );
  }

  function bracket(ev) {
    const ps = ev.slots.filter((s) => s.id.indexOf(ev.playoffPrefix + "-") === 0);
    if (!ps.length) return h("div", { class: "rlc-empty inline ewc-empty" }, t(L("Noch nicht ausgelost.", "Not drawn yet.")));
    const order = ["r16", "quarter", "semi", "final"].filter((st) => ps.some((s) => s.stage === st));
    const third = ps.find((s) => s.stage === "third");
    return h(
      "div",
      { class: "ewc-bracket", style: { "--ewc-cols": String(order.length) } },
      order.map((st, i) =>
        h(
          "div",
          { class: ["ewc-bcol", i === order.length - 1 && "last"] },
          h("div", { class: "ewc-col-h" }, t(ROUNDS[st])),
          h(
            "div",
            { class: "ewc-bcol-in" },
            ps.filter((s) => s.stage === st).map((s) => h("div", { class: "ewc-bslot" }, matchCard(ev, s))),
            st === "final" && third ? h("div", { class: "ewc-third" }, h("div", { class: "ewc-col-h" }, t(ROUNDS.third)), matchCard(ev, third)) : null
          )
        )
      )
    );
  }

  function prizeTable(ev) {
    const byPlace = new Map();
    for (const p of ev.placings || []) {
      if (!byPlace.has(p.place)) byPlace.set(p.place, []);
      byPlace.get(p.place).push(p.teamId);
    }
    return h(
      "div",
      { class: "ewc-table prizes" },
      ev.prizes.map((p) =>
        h(
          "div",
          { class: ["ewc-tr", (byPlace.get(p.place) || []).some(mine) && "me"] },
          h("span", { class: "pos num wide" }, placeRange(p.place, ev.prizes)),
          h(
            "span",
            { class: "club" },
            (byPlace.get(p.place) || []).map((id) => h("span", { class: "ewc-mini" }, crest(clubOf(id)), (clubOf(id) || {}).name || "?"))
          ),
          h("span", { class: "v num money" }, money(p.money))
        )
      )
    );
  }

  function teamList(ids, reasonOf) {
    return h(
      "div",
      { class: "ewc-list" },
      ids.map((id, i) => {
        const club = clubOf(id);
        const why = reasonOf ? reasonOf(id) : null;
        return h(
          "div",
          { class: ["ewc-li", mine(id) && "me"] },
          h("span", { class: "pos num" }, String(i + 1)),
          crest(club),
          h("span", { class: "ewc-name" }, club ? club.name : "?"),
          why ? h("span", { class: ["rlc-chip", why === "holder" ? "warn" : ""] }, t(QUAL[why] || L(why, why))) : null
        );
      })
    );
  }

  function myLine(v) {
    const me = v.me || {};
    if (me.status === "done") return h("span", { class: ["rlc-chip", me.place === 1 ? "warn" : "ok"] }, me.place === 1 ? t(L("Weltmeister!", "World champions!")) : t(L("Platz {p}", "Finished {p}"), { p: place(me.place) }));
    const [label, cls] = MY[me.status] || MY.later;
    return h("span", { class: ["rlc-chip", cls] }, t(label));
  }

  /** the line under the page title: the season, the dates, the stage */
  function headSub(v, ev) {
    const stage = { pending: L("Noch nicht ausgelost", "Not drawn yet"), groups: L("Gruppenphase", "Group stage"), playoffs: L("Playoffs", "Playoffs"), done: L("Beendet", "Finished"), skipped: L("Diese Saison nicht", "Not this season") }[ev.stage];
    return [t(L("Saison {s} · 3v3 · 16 Clubs", "Season {s} · 3v3 · 16 clubs"), { s: v.season }), dateRange(ev), stage ? t(stage) : null].filter(Boolean).join(" · ");
  }

  /** one strip under the head: your club, the winner when there is one, then the facts as numbers without boxes */
  function header(v, ev) {
    const lcq = v.events.find((e) => e.key === "lcq");
    const champ = ev.championId != null ? clubOf(ev.championId) : null;
    return h(
      "div",
      { class: "ewc-top" },
      h(
        "div",
        { class: "ewc-top-l" },
        h("div", { class: "ewc-mine" }, h("span", { class: "ewc-dim" }, t(L("Dein Club:", "Your club:"))), myLine(v)),
        champ ? h("div", { class: "ewc-champ" }, crest(champ), h("b", null, champ.name), h("span", { class: "ewc-dim" }, t(L("gewinnt {s}", "win {s}"), { s: ev.finalScore }))) : null
      ),
      h(
        "div",
        { class: "ewc-facts" },
        fact(t(L("Preisgeld", "Prize pool")), money(ev.pool)),
        fact(t(L("Sieger", "Winner")), money((ev.prizes[0] || {}).money || 0)),
        fact(t(L("Vorstand", "Board")), t(L("Bonusziel: Titel", "Bonus target: title"))),
        lcq && lcq.stage !== "skipped" ? fact("LCQ", dateRange(lcq)) : null
      )
    );
  }
  const fact = (k, val) => h("div", { class: "ewc-fact" }, h("span", null, k), h("b", null, val));

  // ------------------------------------------------------------------ the page

  let sub = null; // the open sub view; back to the default when the event moves on
  let subFor = "";
  function defaultSub(v) {
    const ewc = v.events.find((e) => e.key === "ewc");
    const lcq = v.events.find((e) => e.key === "lcq");
    if (ewc.stage === "groups") return "groups";
    if (ewc.stage === "playoffs" || ewc.stage === "done") return "playoffs";
    if (lcq && lcq.stage === "playoffs") return "lcq";
    return "field";
  }

  /** the core page head (DESIGN.md §5); an old core without api.head draws nothing there */
  const setHead = (api, def) => {
    if (api && typeof api.head === "function") api.head(def);
  };

  function renderPage(el, api) {
    const v = view();
    if (!v) {
      el.append(h("div", { class: "rlc-empty inline ewc-empty" }, t(L("Diese Saison gibt es keine Esports World Cup.", "There is no Esports World Cup this season."))));
      return;
    }
    const ewc = v.events.find((e) => e.key === "ewc");
    const lcq = v.events.find((e) => e.key === "lcq");
    const phase = v.events.map((e) => e.stage).join("/");
    if (!sub || subFor !== phase) sub = defaultSub(v);
    subFor = phase;
    const subs = [
      ["groups", L("Gruppen", "Groups")],
      ["playoffs", L("Playoffs", "Playoffs")],
      lcq && lcq.stage !== "skipped" ? ["lcq", L("LCQ", "LCQ")] : null,
      ["field", L("Teilnehmer", "Field")],
      ["prizes", L("Preisgeld", "Prize money")],
    ].filter(Boolean);
    if (!subs.some((x) => x[0] === sub)) sub = subs[0][0];
    // the views: the core's switch (.rlc-pills), in the middle of the page head
    const pills = h(
      "div",
      { class: "rlc-pills ewc-pills", role: "tablist" },
      subs.map(([id, label]) =>
        h("button", { class: ["rlc-pill", sub === id && "active"], role: "tab", "aria-selected": String(sub === id), "data-focus-key": "ewc/sub-" + id, onclick: () => ((sub = id), ui.refresh()) }, t(label))
      )
    );
    const inHead = !!(api && typeof api.head === "function");
    setHead(api, { sub: headSub(v, ewc), center: pills });
    el.append(h("div", { class: "ewc-page" }, header(v, ewc), inHead ? null : pills, body(v, sub)));
  }

  function body(v, which) {
    const ewc = v.events.find((e) => e.key === "ewc");
    const lcq = v.events.find((e) => e.key === "lcq");
    if (which === "groups") {
      if (!ewc.groups.length) return h("div", { class: "rlc-empty inline ewc-empty" }, notDrawn(v, ewc));
      return h("div", { class: "ewc-groups" }, ewc.groups.map((g) => groupCard(ewc, g)));
    }
    if (which === "playoffs") {
      if (ewc.stage === "pending") return h("div", { class: "rlc-empty inline ewc-empty" }, notDrawn(v, ewc));
      if (ewc.stage === "groups")
        return h("div", null, h("div", { class: "ewc-note" }, t(L("Die Playoffs: die Gruppensieger gegen die Vierten der anderen Gruppe, die Zweiten gegen die Dritten.", "The playoffs: group winners against the other group's 4th, 2nd against 3rd."))), bracket(ewc));
      return bracket(ewc);
    }
    if (which === "lcq") {
      if (!lcq || lcq.stage === "pending") return h("div", { class: "rlc-empty inline ewc-empty" }, notDrawn(v, lcq || ewc));
      return h(
        "div",
        null,
        h("div", { class: "ewc-note" }, t(L("{d} · 16 Clubs, K.-o.-System · nur der Sieger fährt an die EWC", "{d} · 16 clubs, single elimination · only the winner goes to the EWC"), { d: dateRange(lcq) })),
        bracket(lcq)
      );
    }
    if (which === "field") {
      if (!v.invites) return h("div", { class: "rlc-empty inline ewc-empty" }, notDrawn(v, ewc));
      const qual = (id) => (ewc.qual && ewc.qual[id]) || (v.invites.find((x) => x.teamId === id) || {}).why || null;
      return h(
        "div",
        { class: "ewc-two" },
        h("div", null, h("div", { class: "rlc-section-title" }, t(L("Eingeladen ({n})", "Invited ({n})"), { n: v.invites.length })), teamList(v.invites.map((x) => x.teamId), qual)),
        h(
          "div",
          null,
          h("div", { class: "rlc-section-title" }, t(L("Last Chance Qualifier ({n})", "Last Chance Qualifier ({n})"), { n: (v.lcqField || []).length })),
          lcq && lcq.stage === "skipped"
            ? h("div", { class: "ewc-note" }, t(L("Diese Saison ohne LCQ: der nächste Club nach RLCS-Punkten bekommt den letzten Platz.", "No LCQ this season: the next club by RLCS points gets the last place.")))
            : null,
          teamList(v.lcqField || [], (id) => (lcq && lcq.championId === id ? "lcq" : null))
        )
      );
    }
    // prize money
    return h(
      "div",
      { class: "ewc-two" },
      h("div", null, h("div", { class: "rlc-section-title" }, "Esports World Cup · " + money(ewc.pool)), prizeTable(ewc)),
      lcq && lcq.stage !== "skipped" ? h("div", null, h("div", { class: "rlc-section-title" }, "LCQ · " + money(lcq.pool)), prizeTable(lcq)) : null
    );
  }

  function notDrawn(v, ev) {
    if (ev && ev.stage === "skipped") return t(L("Diese Saison nicht ausgetragen.", "Not held this season."));
    if (!v.invites) return t(L("Die Einladungen gehen nach dem Major 2 raus.", "The invitations go out after Major 2."));
    return t(L("Wird am {d} ausgelost.", "Drawn on {d}."), { d: shortDate(ev.startDate) });
  }

  // ------------------------------------------------------------------ home: the event while it runs

  function liveEvent() {
    const v = view();
    if (!v) return null;
    const d = today();
    const me = career().userTeamId;
    for (const ev of v.events.slice().reverse()) {
      if (ev.stage === "pending" || ev.stage === "skipped") continue;
      if (ev.key === "lcq" && !ev.field.includes(me)) continue;
      if (d >= ev.startDate && d <= addDays(ev.endDate, 1)) return ev;
    }
    return null;
  }

  function nextMatch(ev) {
    const me = career().userTeamId;
    return ev.slots.find((s) => s.winner == null && s.a != null && s.b != null && (s.a === me || s.b === me)) || null;
  }

  function renderHome(el, api) {
    const v = view();
    const ev = liveEvent();
    if (!v || !ev) return;
    const day = Math.min(5, Math.max(1, Math.round((Date.parse(today()) - Date.parse(ev.startDate)) / 86400000) + 1));
    const days = Math.round((Date.parse(ev.endDate) - Date.parse(ev.startDate)) / 86400000) + 1;
    const next = nextMatch(ev);
    const me = career().userTeamId;
    const myGroup = ev.groups.find((g) => g.seeds.includes(me));
    const stageView =
      ev.stage === "groups"
        ? h("div", { class: "ewc-groups" + (myGroup ? " one" : "") }, (myGroup ? [myGroup] : ev.groups).map((g) => groupCard(ev, g, true)))
        : bracket(ev);
    // the head: the event (LCQ or EWC) as the title, the day and dates under it, the whole EWC as its one button
    const open = h(
      "button",
      { class: ["rlc-btn", "secondary", "big"], "data-focus-key": "ewc/home-open", onclick: () => ((sub = null), ui.select("ewc.view")) },
      icon("trophy", 18),
      t(L("Ganze EWC ansehen", "See the whole EWC"))
    );
    const inHead = !!(api && typeof api.head === "function");
    setHead(api, { title: ev.name, sub: `${t(L("Tag {d} von {n}", "Day {d} of {n}"), { d: Math.min(day, days), n: days })} · ${dateRange(ev)}`, action: open });
    el.append(
      h(
        "div",
        { class: "ewc-page" },
        h(
          "div",
          { class: "ewc-top" },
          h(
            "div",
            { class: "ewc-top-l" },
            inHead ? null : h("div", { class: "ewc-kicker" }, ev.name),
            h("div", { class: "ewc-mine" }, h("span", { class: "ewc-dim" }, t(L("Dein Club:", "Your club:"))), myLine(v))
          ),
          h(
            "div",
            { class: "ewc-next" },
            h("div", { class: "ewc-col-h" }, next ? t(L("Dein nächstes Spiel", "Your next match")) : t(L("Kein Spiel offen", "No match open"))),
            next ? matchCard(ev, next, { label: next.stage === "group" ? t(L("Gruppe", "Group")) : t(STAGE[next.stage] || L("", "")) }) : null,
            inHead ? null : open
          )
        ),
        stageView
      )
    );
  }

  // ------------------------------------------------------------------ pages

  ui.addStyle(CSS);
  ui.addTab({
    id: "ewc.view",
    section: "competitions",
    title: L("EWC", "EWC"),
    pageTitle: "Esports World Cup",
    order: 40,
    visible: () => !!view(),
    render: (el, api) => renderPage(el, api),
  });
  ui.addTab({
    id: "ewc.home",
    section: "home",
    title: L("EWC", "EWC"),
    pageTitle: "Esports World Cup",
    order: 5,
    visible: () => ctx.settings.get("homeTab") !== false && !!liveEvent(),
    render: (el, api) => renderHome(el, api),
  });

  // redraw an open EWC page when the career moved on (a day, a result)
  let sig = "";
  const signature = () => {
    const v = view();
    return v ? `${today()}|${v.events.map((e) => e.stage + e.slots.filter((s) => s.winner != null).length).join(",")}` : "";
  };
  if (ctx.hooks && safe(() => ctx.game.has("render"), false)) {
    safe(() =>
      ctx.hooks.after("hub:render", () => {
        const now = signature();
        if (now === sig) return;
        sig = now;
        if (ui.page && String(ui.page).startsWith("ewc.")) requestAnimationFrame(() => ui.refresh());
      })
    );
  }

  // ------------------------------------------------------------------ the game's screens

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // the competition's name on the game's match screens (preview, results, next match)
  safe(() =>
    ctx.hooks.after("hub:compOf", (res, args) => {
      const f = args[0];
      const m = f && f.rlcEvent;
      if (res || !m) return res;
      const where = m.group ? t(L("Gruppe {g}", "Group {g}"), { g: m.group }) : STAGE[m.stage] ? t(STAGE[m.stage]) : "";
      return { name: where ? `${m.name} · ${where}` : m.name, kind: "rlc-event" };
    })
  );

  // the game's calendar: event plugins next to the RLCS events (the game lists its 1v1/2v2 the same way)
  const calOn = () => ctx.settings.get("calendar") !== false && isManager();
  const calId = (e) => `d:${e.owner}:${e.id}`;
  safe(() =>
    ctx.hooks.after("hub:calDuels", (list) => {
      if (!calOn()) return list;
      const extra = ((info() && info().calendar) || []).map((e) => ({ id: calId(e), kind: "duel", rlcEvent: e, mode: 3, name: e.name, startDate: e.startDate, endDate: e.endDate, stage: e.stage }));
      return (Array.isArray(list) ? list : []).concat(extra);
    })
  );
  safe(() => ctx.hooks.around("hub:calColour", (next, e, ...rest) => (e && e.rlcEvent ? "var(--gold)" : next(e, ...rest))));
  safe(() =>
    ctx.hooks.around("hub:calDuelHtml", (next, e, day, ...rest) => {
      if (!e || !e.rlcEvent) return next(e, day, ...rest);
      const ev = e.rlcEvent;
      const sim = safe(() => gameFn("simToButtonHtml")(day, t(L("Bis {d} simulieren", "Sim to {d}"), { d: shortDate(day) })), "");
      const status = { pending: L("Noch nicht ausgelost", "Not drawn yet"), groups: L("Gruppenphase", "Group stage"), playoffs: L("Playoffs", "Playoffs"), done: L("Beendet", "Finished") }[ev.stage] || L("", "");
      return (
        `<div class="tb-head"><span class="tb-swatch" style="background:var(--gold)"></span>${esc(ev.name)}</div>` +
        `<div class="cb-when">${esc(shortDate(ev.startDate))} &ndash; ${esc(shortDate(ev.endDate))}</div>` +
        sim +
        `<div class="ev-meaning"><div class="ev-meaning-l"><div class="ev-where">3v3</div><div class="ev-feeds">${esc(t(status))}</div></div></div>` +
        `<button class="btn primary sm" data-rlc-page="${esc(ev.page || "")}">${esc(t(L("Öffnen", "Open")))}</button>`
      );
    })
  );
  // "Open" in the calendar: close the game's window, then show the page
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest && e.target.closest("[data-rlc-page]");
    const page = b && b.getAttribute("data-rlc-page");
    if (!page) return;
    e.preventDefault();
    const close = document.querySelector("[data-action='big-close']");
    if (close) close.click();
    sub = null;
    requestAnimationFrame(() => ui.select(page));
  });
  // for another menu (the "ingame" plugin draws its own page): the event's data and its names
  if (typeof RLC !== "undefined") RLC.ewc = { view, headSub, refLabel, slotName, notDrawn, dateRange, placeRange, nextMatch, defaultSub, STAGE, ROUNDS, QUAL, MY };

};

// ------------------------------------------------------------------ look (career-ui's brackets: dark slots, one gold line)

const CSS = `
.ewc-page { display: flex; flex-direction: column; gap: 20px; }
.ewc-dim { color: var(--rlc-text-dim); font-size: 13px; }
.ewc-note { margin: 0 0 14px; color: var(--rlc-text-dim); font-size: 13.5px; }
.ewc-top { display: flex; align-items: center; justify-content: space-between; gap: 28px; flex-wrap: wrap; }
.ewc-top-l { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.ewc-kicker { color: var(--rlc-gold); font-size: 12.5px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
.ewc-when { display: flex; align-items: center; gap: 12px; font-size: 19px; font-weight: 700; }
.ewc-mine, .ewc-champ { display: flex; align-items: center; gap: 10px; }
.ewc-champ b { font-size: 15px; }
/* the facts: numbers big, labels small, no boxes (like kit.stats), a thin line between them */
.ewc-facts { display: flex; flex-wrap: wrap; }
.ewc-fact { display: flex; flex-direction: column-reverse; gap: 3px; padding: 2px 26px; border-left: 1px solid var(--rlc-line-2); }
.ewc-fact:first-child { border-left: 0; padding-left: 0; }
.ewc-fact span { color: var(--rlc-text-dim); font-size: 13px; }
.ewc-fact b { font: 750 22px/1.15 var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.ewc-pills { margin: 0; }

.ewc-crest { flex: none; display: inline-grid; place-items: center; width: 26px; height: 26px; }
.ewc-crest img { max-width: 100%; max-height: 100%; object-fit: contain; }
.ewc-crest.blank { border-radius: 7px; background: rgba(255,255,255,.07); color: var(--rlc-text-faint); font-size: 9.5px; font-weight: 700; }
.ewc-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.ewc-match { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.ewc-side { display: flex; align-items: center; gap: 8px; height: 34px; padding-left: 8px; border-radius: 6px; background: rgba(255,255,255,.06); box-shadow: inset 3px 0 0 rgba(255,255,255,.18); font-size: 13.5px; font-weight: 600; }
.ewc-side .ewc-name { flex: 1; }
.ewc-side .ewc-score { align-self: stretch; display: grid; place-items: center; min-width: 34px; border-radius: 0 6px 6px 0; background: rgba(255,255,255,.1); font-size: 14px; }
.ewc-side.win { background: rgba(229,180,83,.16); box-shadow: inset 3px 0 0 rgba(229,180,83,.8); }
.ewc-side.lose { color: var(--rlc-text-dim); }
.ewc-side.tbd { color: var(--rlc-text-faint); font-weight: 500; }
.ewc-side.me .ewc-name { color: var(--rlc-gold-2); }
.ewc-match.mine .ewc-side { box-shadow: inset 3px 0 0 var(--rlc-gold); }
.ewc-meta { padding-left: 4px; color: var(--rlc-text-faint); font-size: 11.5px; }

.ewc-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(560px, 1fr)); gap: 22px; }
.ewc-groups.one { grid-template-columns: minmax(0, 760px); }
.ewc-group { display: flex; flex-direction: column; gap: 14px; padding: 20px 26px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); min-width: 0; }
.ewc-g-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.ewc-g-head b { font-size: 17px; }
.ewc-g-rounds { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.ewc-col { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.ewc-col-h { color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }

.ewc-table { display: flex; flex-direction: column; }
.ewc-tr { display: grid; grid-template-columns: 34px minmax(0, 1fr) 64px 64px 150px; align-items: center; gap: 8px; min-height: 38px; padding: 0 8px; border-top: 1px solid var(--rlc-line); font-size: 14px; }
.ewc-tr.head { min-height: 28px; border-top: 0; color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.ewc-tr .club { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ewc-tr .v { text-align: right; }
.ewc-tr .st { text-align: right; }
.ewc-tr.me { border-radius: 8px; background: linear-gradient(90deg, rgba(229,180,83,.16), rgba(229,180,83,.02)); }
.ewc-tr.me .ewc-name { color: var(--rlc-gold-2); }
.ewc-tr.out { color: var(--rlc-text-dim); }
.ewc-table.prizes .ewc-tr { grid-template-columns: 90px minmax(0, 1fr) 140px; min-height: 44px; }
.ewc-tr .pos.wide { color: var(--rlc-text-dim); }
.ewc-tr .money { color: var(--rlc-gold-2); font-weight: 700; }
.ewc-mini { display: inline-flex; align-items: center; gap: 6px; margin-right: 14px; white-space: nowrap; }
.ewc-mini .ewc-crest { width: 20px; height: 20px; }

.ewc-bracket { display: grid; grid-template-columns: repeat(var(--ewc-cols), minmax(220px, 1fr)); gap: 0 34px; overflow-x: auto; padding-bottom: 6px; }
.ewc-bcol { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ewc-bcol-in { flex: 1; display: flex; flex-direction: column; justify-content: space-around; gap: 18px; }
.ewc-bslot { position: relative; }
.ewc-bcol:not(.last) .ewc-bslot::after { content: ""; position: absolute; top: 34px; right: -34px; width: 34px; border-top: 1px solid rgba(255,255,255,.2); }
.ewc-third { margin-top: 18px; display: flex; flex-direction: column; gap: 10px; }

.ewc-two { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 28px; }
.ewc-two .rlc-section-title { margin-top: 4px; }
.ewc-list { display: flex; flex-direction: column; }
.ewc-li { display: flex; align-items: center; gap: 12px; min-height: 40px; padding: 0 8px; border-top: 1px solid var(--rlc-line); font-size: 14px; }
.ewc-li .pos { width: 24px; color: var(--rlc-text-faint); }
.ewc-li .ewc-name { flex: 1; }
.ewc-li.me { border-radius: 8px; background: linear-gradient(90deg, rgba(229,180,83,.16), rgba(229,180,83,.02)); }
.ewc-li.me .ewc-name { color: var(--rlc-gold-2); }
.ewc-next { display: flex; flex-direction: column; gap: 10px; width: 340px; }
`;
