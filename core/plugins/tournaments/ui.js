"use strict";

/**
 * Hosted tournaments (game window): the page "Tournaments" in Competitions (planned, running, finished, archive),
 * the wizard "Host a tournament" (preset, field, format, series, dates, venue, prize pool, budget), a page per
 * tournament (overview, bracket, field, sponsors, money, prize money), a card on the home screen while one runs,
 * notifications for sponsor offers and invitations, and the tournaments in the game's calendar.
 * Reads the view the main part adds to the snapshot (S.rlcCore.plugins.tournaments); everything else by actions.
 * Every control is a button (steppers, pills, toggles), so a controller works everywhere.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const t = ctx.t;
  const ui = ctx.ui;
  const L = (de, en) => ({ de, en });
  if (ctx.i18n && ctx.i18n.add) {
    ctx.i18n.add({
      de: { "tournaments.section.career": "In dieser Karriere", "tournaments.section.window": "Anzeige" },
      en: { "tournaments.section.career": "In this career", "tournaments.section.window": "Display" },
    });
  }
  const PAGE = "tournaments.main";

  const S = () => ctx.game.snapshot() || {};
  const career = () => (S().career && S().career.teams ? S().career : null);
  const info = () => (S().rlcCore && S().rlcCore.plugins && S().rlcCore.plugins[ctx.id]) || null;
  const view = () => {
    const v = info();
    return v && !v.off && Array.isArray(v.list) ? v : null;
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
  const isDe = () => t(L("1", "0")) === "1";
  const money = (n) => ctx.ui.money(Math.round(n));
  const signed = (n) => (n >= 0 ? "+" : "−") + money(Math.abs(n));
  const shortDate = (d) => (d ? safe(() => gameFn("fmtDateShort")(d), d) : "");
  const place = (n) => (isDe() ? `${n}.` : safe(() => gameFn("ordinal")(n), `#${n}`));
  const pct = (x) => `${Math.round(x * 100)} %`;

  function addDays(d, n) {
    const [y, m, dd] = String(d).slice(0, 10).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, dd) + n * 86400000).toISOString().slice(0, 10);
  }
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

  // ------------------------------------------------------------------ texts

  const STATUS = {
    announced: [L("Geplant", "Planned"), "warn"],
    running: [L("Läuft", "Running"), "ok"],
    done: [L("Beendet", "Finished"), ""],
    cancelled: [L("Abgesagt", "Cancelled"), "bad"],
  };
  /** the trophy of a kind of event (core/assets/misc/trophy-*.png) */
  const PRESET_TROPHY = { worldcup: "worldcup", worlds: "worlds", major: "major", open: "regional", invitational: "regional" };
  /** the templates whose prize pool is the career's own RLCS event's */
  const RLCS_NOTE = {
    open: L("Preisgeld wie bei einem RLCS-Open dieser Karriere.", "Prize pool like an RLCS Open in this career."),
    major: L("Preisgeld wie bei einem RLCS-Major dieser Karriere.", "Prize pool like an RLCS Major in this career."),
    worlds: L("Preisgeld wie bei der RLCS-Weltmeisterschaft dieser Karriere.", "Prize pool like the RLCS World Championship in this career."),
  };
  const PRESET_ICON = { ewc: "EWC", worldcup: "WC", worlds: "W", major: "M", open: "O", invitational: "INV", duel1: "1v1", duel2: "2v2", custom: "+", random: "?" };
  const FORMAT = {
    se: L("K.-o.", "Knockout"),
    de: L("Double Elim.", "Double elim."),
    groups: L("Gruppen + Playoffs", "Groups + playoffs"),
    swiss: L("Swiss + Playoffs", "Swiss + playoffs"),
    open: L("Open (Quali, Swiss, Playoffs)", "Open (qualifier, Swiss, playoffs)"),
    league: L("Jeder gegen jeden", "Round robin"),
    ladder: L("Gauntlet", "Gauntlet"),
    lives: L("Leben", "Lives"),
    clash: L("Region gegen Region", "Region against region"),
    qualifier: L("Open-Qualifikation", "Open qualifier"),
  };
  const FORMAT_HINT = {
    se: L("Wer verliert, ist raus.", "Lose once and you are out."),
    de: L("Upper und Lower Bracket: erst die zweite Niederlage wirft raus. Grand Final, optional mit Reset.", "Upper and lower bracket: the second loss knocks you out. Grand final, optionally with a reset."),
    groups: L("Gruppen (Jeder gegen jeden oder GSL), die Besten in die Playoffs.", "Groups (round robin or GSL), the best go to the playoffs."),
    swiss: L("Gleiche Bilanz trifft sich; mit 3 Siegen weiter, mit 3 Niederlagen raus.", "Same records meet; 3 wins and you are through, 3 losses and you are out."),
    open: L("Grosses Feld: K.-o.-Qualifikation, dann Swiss, dann Playoffs.", "A big field: knockout qualifier, then Swiss, then playoffs."),
    league: L("Eine Tabelle, jeder spielt gegen jeden (bis 10 Teams).", "One table, everyone plays everyone (up to 10 teams)."),
    ladder: L("Die zwei schwächsten Setzplätze beginnen, der Sieger bleibt und trifft auf den nächstbesseren. Setzplatz 1 wartet im Final.", "The two lowest seeds begin, the winner stays on and meets the next better one. Seed 1 waits in the final."),
    lives: L("Kein Bracket: jede Niederlage kostet ein Leben, jede Runde wird neu ausgelost. Wer zuletzt steht, gewinnt.", "No bracket: every loss costs a life, every round is drawn again. The last one standing wins."),
    clash: L("Zwei Regionen, jeder Club spielt gegen jeden der anderen Seite. Jede gewonnene Serie ist ein Punkt.", "Two regions, every club plays every club of the other side. Every series won is a point."),
    qualifier: L("K.-o., bis nur noch die Plätze im Open übrig sind.", "Knockout until only the Open's places are left."),
  };
  const STAGE_TYPE = {
    se: L("K.-o.", "Knockout"),
    de: L("Double Elimination", "Double elimination"),
    rr: L("Gruppen: Jeder gegen jeden", "Groups: round robin"),
    gsl: L("Gruppen: GSL", "Groups: GSL"),
    swiss: L("Swiss", "Swiss"),
    ladder: L("Gauntlet", "Gauntlet"),
    lives: L("Leben, jede Runde neu ausgelost", "Lives, a new draw every round"),
    clash: L("Region gegen Region", "Region against region"),
  };
  const STAGE_KEY = { l: L("Gauntlet", "Gauntlet"), v: L("Bis zum Letzten", "To the last one"), c: L("Das Duell", "The clash"), q: L("Qualifikation", "Qualifier"), g: L("Gruppenphase", "Group stage"), s: L("Swiss-Phase", "Swiss stage"), p: L("Playoffs", "Playoffs") };
  const SLOT_STAGE = {
    qualifier: L("Quali", "Qualifier"),
    group: L("Gruppe", "Group"),
    swiss: L("Swiss", "Swiss"),
    ladder: L("Gauntlet", "Gauntlet"),
    lives: L("Runde", "Round"),
    clash: L("Punkt", "Point"),
    upper: L("Upper", "Upper"),
    lower: L("Lower", "Lower"),
    r64: L("1/32-Final", "Round of 64"),
    r32: L("Sechzehntelfinal", "Round of 32"),
    r16: L("Achtelfinal", "Round of 16"),
    quarter: L("Viertelfinal", "Quarter-final"),
    semi: L("Halbfinal", "Semi-final"),
    third: L("Spiel um Platz 3", "Third place"),
    final: L("Final", "Final"),
  };
  const INVITE = {
    ranking: L("Rangliste", "Ranking"),
    regions: L("Regionen", "Regions"),
    pick: L("Eigene Auswahl", "Own picks"),
    random: L("Zufällig", "Random"),
  };
  const SEEDING = { ranking: L("Nach Rangliste", "By ranking"), random: L("Ausgelost", "Drawn"), manual: L("Nach Einladung", "By invitation order") };
  const VENUE = {
    hall: [L("Halle", "Hall"), L("1'200 Plätze", "1,200 seats")],
    arena: [L("Arena", "Arena"), L("6'000 Plätze", "6,000 seats")],
    stadium: [L("Stadion", "Stadium"), L("15'000 Plätze", "15,000 seats")],
  };
  const PRODUCTION = {
    basic: [L("Einfach", "Basic"), L("Ein Caster, Stream ohne Extras.", "One caster, a plain stream.")],
    pro: [L("Professionell", "Professional"), L("Caster-Duo, Studio, Replays, Medienrechte.", "A caster duo, studio, replays, media rights.")],
    premium: [L("Premium", "Premium"), L("Grosse Show, Desk, Interviews, internationale Rechte.", "A big show, desk, interviews, international rights.")],
  };
  const DIST = {
    top: [L("Sieger nimmt viel", "Winner takes most"), L("50 / 25 / 15 / 10", "50 / 25 / 15 / 10")],
    balanced: [L("Ausgeglichen", "Balanced"), L("35 / 20 / 18 / 17 / 10", "35 / 20 / 18 / 17 / 10")],
    wide: [L("Breit verteilt", "Spread wide"), L("bis Platz 32", "down to 32nd")],
    custom: [L("Eigene Anteile", "Custom"), L("in 5-%-Schritten", "in 5% steps")],
  };
  const COST = {
    prize: [L("Preisgeld", "Prize pool"), L("Geht nach Platzierung an die Teams.", "Goes to the teams by placing.")],
    production: [L("Produktion", "Production"), L("Stream, Caster, Technik, Grafik für {days} Tage.", "Stream, casters, tech and graphics for {days} days.")],
    venue: [L("Halle / Arena", "Venue"), L("Aufbau und Miete für {days} Tage, {seats} Plätze.", "Build and rent for {days} days, {seats} seats.")],
    staff: [L("Personal", "Staff"), L("Admins, Schiedsrichter und Helfer für {teams} Teams.", "Admins, referees and helpers for {teams} teams.")],
    travel: [L("Reisen und Hotels", "Travel and hotels"), L("Flüge und Zimmer für {persons} Personen pro Team (Spieler und Coach).", "Flights and rooms for {persons} people per team (players and coach).")],
    licence: [L("Lizenz", "Licence"), L("Sanktionsgebühr: Grundbetrag plus 4 % des Preisgelds.", "Sanctioning fee: a base plus 4% of the prize pool.")],
    marketing: [L("Marketing", "Marketing"), L("Trailer, Werbung, Social Media.", "Trailers, ads, social media.")],
    reserve: [L("Reserve", "Reserve"), L("3 % Puffer für Unvorhergesehenes.", "A 3% buffer for surprises.")],
  };
  const INCOME = {
    sponsors: [L("Sponsoren", "Sponsors"), L("Sie tragen {share} % des Budgets, das Tickets und Medien offen lassen: nach Preisgeld, Prestige und deinem Namen ({standing}× der Reichweite, die dieses Preisgeld braucht). Angebote kommen vor dem Start per Mail.", "They carry {share}% of the budget tickets and media leave open: by prize pool, prestige and your name ({standing}× the reach this prize pool needs). Offers arrive by mail before the start.")],
    rights: [L("Medienrechte", "Media rights"), L("Sender zahlen pro Tag nach Produktion, Grösse und Publikum; ein grosser Name bekommt mehr.", "Broadcasters pay per day by production, size and audience; a big name gets more.")],
    tickets: [L("Tickets", "Tickets"), L("{seats} Plätze zu {price}, erwartet {fill} % voll.", "{seats} seats at {price}, about {fill}% full.")],
    stream: [L("Stream", "Stream"), L("Ø {viewers} Zuschauer: Werbung und Abos.", "{viewers} average viewers: ads and subs.")],
    merch: [L("Merch", "Merch"), L("Trikots und Fanartikel.", "Jerseys and fan gear.")],
    entry: [L("Startgelder", "Entry fees"), L("{teams} × {fee}.", "{teams} × {fee}.")],
  };
  const LINE = Object.assign({}, COST, INCOME, {
    deposit: [L("Anzahlung", "Deposit")],
    rest: [L("Restzahlung", "Rest payment")],
    refund: [L("Rückzahlung", "Refund")],
  });
  const STEPS = [
    L("Vorlage", "Preset"),
    L("Teilnehmer", "Field"),
    L("Format", "Format"),
    L("Serien", "Series"),
    L("Termin", "Dates"),
    L("Austragung", "Venue"),
    L("Preisgeld", "Prize pool"),
    L("Budget", "Budget"),
  ];
  /** the header of each step: a title and one line on what is decided there */
  const STEP_INFO = [
    [L("Vorlage wählen", "Pick a template"), L("Blättere durch die Formate der grossen Turniere oder starte mit einem eigenen. Alles lässt sich danach anpassen.", "Browse the formats of the big events or start your own. You can change everything afterwards.")],
    [L("Wer spielt mit?", "Who plays?"), L("Teamgrösse, Anzahl Teams und wer eingeladen wird.", "Team size, number of teams and who gets invited.")],
    [L("Wie wird gespielt?", "How is it played?"), L("Der Modus vom ersten Spiel bis zum Final.", "The mode from the first match to the final.")],
    [L("Wie lang sind die Serien?", "How long are the series?"), L("Best-of pro Phase: längere Serien brauchen mehr Turniertage.", "Best-of per stage: longer series need more days.")],
    [L("Wann findet es statt?", "When is it?"), L("Wähle den Starttag; Überschneidungen siehst du sofort.", "Pick the first day; you see clashes right away.")],
    [L("Wo und wie?", "Where and how?"), L("Online oder LAN, Halle, Produktion und Startgeld.", "Online or LAN, venue, production and entry fee.")],
    [L("Was gibt es zu gewinnen?", "What is there to win?"), L("Die Höhe des Preisgelds und wie es verteilt wird.", "How big the prize pool is and how it is split.")],
    [L("Rechnet es sich?", "Does it add up?"), L("Name, Kosten und Einnahmen, wer bezahlt. Dann ankündigen.", "Name, costs and income, who pays. Then announce.")],
  ];
  /** short lines on the tiles (the long one, FORMAT_HINT, stays below them) */
  const FORMAT_SHORT = {
    se: L("Eine Niederlage, und man ist raus", "One loss and you are out"),
    de: L("Erst die zweite Niederlage wirft raus", "Out after the second loss"),
    groups: L("Gruppen, dann Playoffs", "Groups, then playoffs"),
    swiss: L("Gleiche Bilanz trifft sich", "Same records meet"),
    open: L("Quali, Swiss, Playoffs (ab 32 Teams)", "Qualifier, Swiss, playoffs (32+ teams)"),
    league: L("Eine Tabelle (bis 10 Teams)", "One table (up to 10 teams)"),
    ladder: L("Der Sieger bleibt stehen (bis 10 Teams)", "The winner stays on (up to 10 teams)"),
    lives: L("Zwei oder drei Leben, kein Bracket (bis 16)", "Two or three lives, no bracket (up to 16)"),
    clash: L("Zwei Regionen, Punkte", "Two regions, points"),
    qualifier: L("K.-o. bis zu den Open-Plätzen", "Knockout to the Open's places"),
  };
  const TEAM_HINT = { 3: L("Standard", "Standard"), 2: L("Duos", "Duos"), 1: L("Solo", "Solo") };
  const INVITE_HINT = {
    ranking: L("Die Besten der Rangliste", "The best of the ranking"),
    regions: L("Die Besten gewählter Regionen", "The best of chosen regions"),
    pick: L("Du wählst die Teams", "You pick the teams"),
    random: L("Ein bunt gemischtes Feld", "A mixed field"),
  };
  const SEEDING_HINT = {
    ranking: L("Die Besten treffen spät aufeinander", "The best meet late"),
    random: L("Alles ist offen", "Anything can happen"),
    manual: L("Die Reihenfolge deiner Auswahl", "The order of your picks"),
  };
  const txt = (x) => (x == null ? "" : typeof x === "string" ? x : t(x));
  /** one of the core's line icons, or null (tests, old cores) */
  const icon = (name, size) => (typeof ctx.icon === "function" ? safe(() => ctx.icon(name, size), null) : null);
  const stagesText = (cfg) => formatStages(cfg).map((x) => t(x)).join(" → ");

  // ------------------------------------------------------------------ the page's state

  let mode = "list";
  let openId = null;
  let detail = null;
  let detailBusy = false;
  let sub = "overview";
  // car: the template the carousel shows in the middle; from: the card the config came from (gold on its card)
  const W = { step: 0, setup: null, cfg: null, pv: null, seq: 0, timer: 0, month: null, busy: false, loading: false, msg: null, tplName: "", host: "self", car: null, from: null };
  /** the carousel's elements of the last drawing, so left/right can move it without drawing the page again */
  const car = { root: null, cards: [], prev: null, next: null, dots: [], count: null, go: null, wheel: 0 };

  const card = (id) => {
    const v = view();
    return v ? v.list.find((x) => x.id === id) || null : null;
  };
  const teamName = (id) => {
    if (detail && detail.names && detail.names[id]) return detail.names[id].name;
    const c = career();
    const x = c && c.teams.find((tm) => tm && tm.id === id);
    return x ? x.name : "?";
  };
  const mine = (id) => career() && id === career().userTeamId;
  function crest(id) {
    const c = career();
    const tm = c && c.teams.find((x) => x && x.id === id);
    const nm = (detail && detail.names && detail.names[id]) || tm;
    const label = nm ? String(nm.abbrev || nm.name || "?").slice(0, 3) : "";
    if (!tm || !tm.logo) return h("span", { class: "tour-crest blank" }, label);
    const src = safe(() => gameFn("logoSrc")(tm.logo), null);
    return src ? h("span", { class: "tour-crest" }, h("img", { src, alt: "" })) : h("span", { class: "tour-crest blank" }, label);
  }

  /** open a tournament's page; tab: a view of it; from: the page Back leads to (the season calendar) */
  let cameFrom = null;
  function open(id, tab, from) {
    cameFrom = from || null;
    mode = "detail";
    openId = id;
    detail = null;
    sub = tab || "auto";
    loadDetail();
    ui.select(PAGE);
    ui.refresh();
  }
  function loadDetail() {
    if (!openId || detailBusy) return;
    detailBusy = true;
    ctx
      .invoke("detail", { id: openId })
      .then((d) => {
        detail = d;
      })
      .catch(() => {
        detail = null;
      })
      .finally(() => {
        detailBusy = false;
        if (mode === "detail") ui.refresh();
      });
  }

  // ------------------------------------------------------------------ small controls

  const btn = (label, onclick, opts = {}) => h("button", { class: ["rlc-btn", opts.kind, opts.small && "small", opts.big && "big", opts.active && "active"], "data-focus-key": opts.key, disabled: !!opts.disabled, onclick }, label);
  /** a team of an archived tournament: a drafted team's own name, else the club */
  const archName = (a, id) => (a.names && a.names[id]) || teamName(id);
  const archWinner = (a) => (a.camps && a.result && a.camps[a.result.camp] ? a.camps[a.result.camp].label : archName(a, a.result.champion));
  /** the page's one secondary button, top right in the head (History-style pill, gold border) */
  const headBtn = (label, onclick, key, ic) => btn([ic ? icon(ic, 18) : null, label], onclick, { kind: "secondary", big: true, key });
  /** sub-views and filters: the core's segmented switch (.rlc-pills); keys `${key}/${id}` */
  const pills = (key, items, value, onPick) =>
    h(
      "div",
      { class: "rlc-pills", role: "tablist" },
      items.map(([id, label]) => h("button", { class: ["rlc-pill", id === value && "active"], role: "tab", "aria-selected": String(id === value), "data-focus-key": `${key}/${id}`, onclick: () => onPick(id) }, txt(label)))
    );
  /**
   * The page head (DESIGN.md §5) through the core (api.head): kicker, title, the line under it, a switch in the
   * middle, one button on the right. Without api.head (an old core, a test) the same parts go on top of the page.
   */
  /** the one empty state of the core (one quiet line: a title and a sentence) */
  const emptyState = (title, text) =>
    typeof ui.empty === "function" ? ui.empty({ title, text }) : h("div", { class: "rlc-empty" }, h("b", null, txt(title)), h("span", null, txt(text)));
  function pageHead(api, def) {
    if (api && typeof api.head === "function") {
      api.head(def);
      return null;
    }
    return h(
      "div",
      { class: "tour-head" },
      h("div", null, def.kicker ? h("div", { class: "tour-kicker" }, txt(def.kicker)) : null, def.title ? h("h2", { class: "tour-title" }, txt(def.title)) : null, def.sub ? h("div", { class: "tour-dim" }, txt(def.sub)) : null),
      def.center || null,
      def.action || null
    );
  }
  function stepper(key, label, value, text, onStep, opts = {}) {
    const steps = opts.steps || [-1, 1];
    return h(
      "div",
      { class: ["tour-stepper", opts.cls] },
      label ? h("span", { class: "tour-stepper-l" }, label) : null,
      h(
        "div",
        { class: "tour-stepper-c" },
        steps
          .filter((s) => s < 0)
          .map((s, i) => h("button", { class: "rlc-btn small", "data-focus-key": `${key}/m${i}`, disabled: opts.min != null && value <= opts.min, onclick: () => onStep(s) }, opts.labels ? opts.labels[s] : "−")),
        h("b", { class: "tour-stepper-v num" }, text != null ? text : String(value)),
        steps
          .filter((s) => s > 0)
          .map((s, i) => h("button", { class: "rlc-btn small", "data-focus-key": `${key}/p${i}`, disabled: opts.max != null && value >= opts.max, onclick: () => onStep(s) }, opts.labels ? opts.labels[s] : "+"))
      )
    );
  }
  function toggle(key, label, on, onFlip, hint) {
    return h(
      "button",
      { class: "tour-toggle-row", "data-focus-key": key, onclick: () => onFlip(!on) },
      h("span", { class: "tour-toggle-t" }, h("span", null, label), hint ? h("span", { class: "tour-dim" }, hint) : null),
      h("span", { class: ["rlc-toggle", on && "on"] })
    );
  }
  const chip = (text, kind) => h("span", { class: ["rlc-chip", kind] }, text);
  const section = (title, ...body) => h("div", { class: "tour-block" }, h("div", { class: "rlc-section-title" }, title), ...body);
  const fact = (label, value) => h("div", { class: "tour-fact" }, h("span", null, label), h("b", null, value));
  /**
   * Large choices (the wizard): one button per option, the picked one gold with a check. Same keys as pills.
   * options: [{ value, label, hint, meta, icon, disabled }]; opts.min: the smallest tile width in px
   */
  function tiles(key, options, value, onPick, opts = {}) {
    return h(
      "div",
      { class: ["tour-tiles", opts.cls], style: { gridTemplateColumns: `repeat(auto-fill, minmax(${opts.min || 170}px, 1fr))` } },
      options.map((o) => {
        const on = o.value === value;
        return h(
          "button",
          { class: ["tour-tile", on && "active", o.disabled && "off"], "data-focus-key": `${key}/${o.value}`, disabled: !!o.disabled, onclick: () => onPick(o.value) },
          o.icon ? h("span", { class: "tour-tile-ic" }, icon(o.icon, 20)) : null,
          h("span", { class: "tour-tile-t" }, txt(o.label)),
          o.hint ? h("span", { class: "tour-tile-h" }, txt(o.hint)) : null,
          o.meta ? h("span", { class: "tour-tile-m num" }, txt(o.meta)) : null,
          h("span", { class: "tour-tile-check", "aria-hidden": "true" }, on ? icon("check", 14) || "✓" : null)
        );
      })
    );
  }
  /** a segmented control: a few short, equal options in one bar (Bo1 … Bo7) */
  function seg(key, options, value, onPick) {
    return h(
      "div",
      { class: "tour-seg" },
      options.map((o) => h("button", { class: ["tour-seg-b", o.value === value && "active"], "data-focus-key": `${key}/${o.value}`, disabled: !!o.disabled, onclick: () => onPick(o.value) }, txt(o.label)))
    );
  }
  /** blocks side by side where the width allows it (two columns on a wide screen, one on a narrow one) */
  const cols = (...blocks) => h("div", { class: "tour-cols" }, blocks.filter(Boolean));

  // ------------------------------------------------------------------ the list

  /** what a season-circuit event is, in a few words: "RLCS", "International LAN · London", "Cup in your region" */
  function circuitKicker(ci) {
    const base = { rlcs: L("RLCS", "RLCS"), intl: L("Internationale LAN", "International LAN"), special: L("Special Event", "Special event"), region: L("Event in deiner Region", "Event in your region") }[ci.tier] || L("Saison-Circuit", "Season circuit");
    return t(base) + (ci.city ? ` · ${ci.city}` : "");
  }

  function tourCard(c) {
    const st = STATUS[c.status] || [L(c.status, c.status), ""];
    const when = c.status === "running" ? t(L("Tag {d} von {n}", "Day {d} of {n}"), { d: c.day, n: c.days }) : `${shortDate(c.startDate)} – ${shortDate(c.endDate)}`;
    let own = null;
    if (c.status === "done" && c.championName) own = t(L("Sieger: {c}", "Winner: {c}"), { c: c.championName }) + (c.ownPlace ? " · " + t(L("Dein Team: {p}", "Your team: {p}"), { p: place(c.ownPlace) }) : "");
    else if (c.own && c.own.status === "in") own = t(L("Dein Team ist noch dabei", "Your team is still in"));
    else if (c.own && c.own.status === "out") own = t(L("Dein Team ist ausgeschieden", "Your team is out"));
    else if (c.status === "announced" && !c.ai) own = t(L("{a} von {n} Teams haben zugesagt", "{a} of {n} teams accepted"), { a: c.accepted, n: c.planned }) + (c.pending ? ` · ${t(L("{p} offen", "{p} open"), { p: c.pending })}` : "");
    return h(
      "div",
      { class: ["tour-card", c.status, c.ai && "ai"] },
      h(
        "div",
        { class: "tour-card-main" },
        h("div", { class: "tour-card-kicker" }, c.circuit ? circuitKicker(c.circuit) : c.ai ? t(L("Gastgeber: {h}", "Host: {h}"), { h: c.host }) : c.organized ? t(L("Veranstaltet von {h}", "Run by {h}"), { h: c.funder }) : c.funder ? t(L("Dein Turnier · bezahlt von {h}", "Your tournament · paid by {h}"), { h: c.funder }) : t(L("Dein Turnier", "Your tournament"))),
        h("div", { class: "tour-card-name" }, c.name),
        h(
          "div",
          { class: "tour-card-chips" },
          chip(t(st[0]), st[1]),
          chip(`${c.teamSize}v${c.teamSize}`),
          chip(c.lan ? "LAN" : t(L("Online", "Online"))),
          chip(money(c.prize), "gold"),
          c.offers ? chip(t(L("{n} Sponsor-Angebot(e)", "{n} sponsor offer(s)"), { n: c.offers }), "warn") : null,
          c.userInvite === "pending" ? chip(t(L("Einladung offen", "Invitation open")), "warn") : c.turn ? chip(t(L("Draft offen", "Draft open")), "warn") : null,
          c.flop ? chip(t(L("Flop", "Flop")), "bad") : null
        ),
        h("div", { class: "tour-dim" }, when, own ? ` · ${own}` : "")
      ),
      h(
        "div",
        { class: "tour-card-side" },
        c.net != null ? h("div", { class: ["tour-net", c.net >= 0 ? "pos" : "neg"] }, signed(c.net)) : null,
        btn(t(L("Öffnen", "Open")), () => open(c.id), { small: true, key: `tour/open/${c.id}` })
      )
    );
  }

  function renderList(el, api) {
    const v = view();
    // the title and the line under it come from the tab (the core head); the one button sits on its right.
    // No balance here: the wallet is in the top bar.
    const head = pageHead(api, { action: headBtn(t(L("Turnier hosten", "Host a tournament")), startWizard, "tour/host", "trophy") });
    if (!v) return el.append(h("div", { class: "tour-page" }, head));
    const groups = [
      [L("Läuft", "Running"), v.list.filter((c) => c.status === "running")],
      [L("Einladungen an dein Team", "Invitations to your team"), v.list.filter((c) => c.ai && c.status === "announced" && c.userInvite)],
      [L("Im Saison-Circuit", "On the season circuit"), v.list.filter((c) => c.circuit && c.status === "announced" && !c.userInvite)],
      [L("Geplant", "Planned"), v.list.filter((c) => c.status === "announced" && !c.ai)],
      [L("Beendet", "Finished"), v.list.filter((c) => (c.status === "done" || c.status === "cancelled") && (!c.ai || c.ownPlace))],
    ].filter((g) => g[1].length);
    const body = groups.length
      ? groups.map(([title, list]) => section(t(title), h("div", { class: "tour-cards" }, list.map(tourCard))))
      : [emptyState(L("Noch kein Turnier", "No tournament yet"), L("Wähle eine Vorlage wie EWC, Worlds, Major oder Open, oder baue dein eigenes Format. Die Kosten siehst du vor dem Ankündigen.", "Pick a preset like EWC, Worlds, Major or Open, or build your own format. You see the costs before announcing."))];
    const arch = (v.archive || []).filter((a) => !a.ai || (a.result && a.result.own));
    el.append(
      h(
        "div",
        { class: "tour-page" },
        head,
        askSection(v),
        body,
        arch.length
          ? section(
              t(L("Archiv", "Archive")),
              h(
                "div",
                { class: "tour-list" },
                arch.map((a) =>
                  h(
                    "div",
                    { class: "tour-li" },
                    h("span", { class: "tour-li-name" }, a.name),
                    h("span", { class: "tour-dim" }, `${shortDate(a.startDate)} · ${a.size} ${t(L("Teams", "teams"))} · ${money(a.prize)}`),
                    h("span", { class: "tour-dim" }, a.status === "cancelled" ? t(L("abgesagt", "cancelled")) : a.result ? t(L("Sieger: {c}", "Winner: {c}"), { c: archWinner(a) }) : ""),
                    a.money && a.money.net != null ? h("span", { class: ["tour-net", a.money.net >= 0 ? "pos" : "neg"] }, signed(a.money.net)) : h("span"),
                    btn(t(L("Ansehen", "View")), () => open(a.id), { small: true, key: `tour/arch/${a.id}` })
                  )
                )
              )
            )
          : null
      )
    );
  }

  // ------------------------------------------------------------------ the wizard

  function startWizard() {
    mode = "wizard";
    Object.assign(W, { step: 0, cfg: null, pv: null, msg: null, loading: true, tplName: "", host: "self", car: null, from: null });
    ctx
      .invoke("setup")
      .then((s) => {
        W.setup = s;
        W.loading = false;
        if (s && !W.cfg) pickPreset(s.presetKeys.find((k) => k === "invitational") || s.presetKeys[0], true);
      })
      .catch(() => (W.loading = false))
      .finally(() => {
        ui.refresh();
        // keys or a pad opened the wizard: they start on the template in the middle
        carFocus();
      });
    ui.refresh();
  }

  function hostRegion() {
    const c = career();
    const st = W.setup;
    const own = st && st.clubs.find((x) => x.own);
    return own ? own.region : c && c.teams.find((x) => x && x.id === c.userTeamId) ? c.teams.find((x) => x.id === c.userTeamId).region : null;
  }

  function defaultStart() {
    const st = W.setup;
    let d = addDays(st.today, Math.max(st.minLead, 14));
    // the first free stretch of a week: no own match, no other own tournament
    for (let i = 0; i < 60; i++) {
      const end = addDays(d, 4);
      const busy = st.fixtures.some((f) => f >= d && f <= end) || st.own.some((o) => !(o.endDate < d || o.startDate > end));
      if (!busy) return d;
      d = addDays(d, 1);
    }
    return addDays(st.today, Math.max(st.minLead, 14));
  }

  function pickPreset(key, silent) {
    const st = W.setup;
    if (!st || !st.presets[key]) return;
    const cfg = JSON.parse(JSON.stringify(st.presets[key].cfg));
    if (cfg.invite.mode === "regions" && !cfg.invite.regions.length && hostRegion()) cfg.invite.regions = key === "ewc" ? st.regions.map((r) => r.id) : [hostRegion()];
    if (key === "open" && hostRegion()) cfg.invite = { mode: "regions", regions: [hostRegion()], picks: [] };
    if (!st.hostTeamId) cfg.includeOwn = false;
    if (cfg.nations) cfg.size = Math.min(cfg.size, largestSize(st.nations.length));
    else cfg.size = Math.min(cfg.size, largestSize(st.clubs.length));
    cfg.startDate = (W.cfg && W.cfg.startDate) || defaultStart();
    cfg.name = "";
    cfg.days = null;
    W.cfg = cfg;
    W.from = key;
    if (!silent) W.step = 1;
    changed(true);
  }
  const largestSize = (n) => (W.setup ? W.setup.sizes.filter((s) => s <= n).pop() || 4 : 4);

  function randomTournament() {
    ctx.invoke("random").then((cfg) => {
      if (!cfg) return;
      cfg.startDate = defaultStart();
      if (!W.setup.hostTeamId) cfg.includeOwn = false;
      if (cfg.invite.mode === "regions" && !cfg.invite.regions.length && hostRegion()) cfg.invite.regions = [hostRegion()];
      cfg.days = null;
      W.cfg = cfg;
      W.from = "random";
      W.step = 1;
      changed(true);
    });
  }

  /** the config changed: a new preview soon (keepDays: the days per stage stay as the user set them) */
  function changed(resetDays) {
    if (resetDays && W.cfg) W.cfg.days = null;
    W.msg = null;
    clearTimeout(W.timer);
    const seq = ++W.seq;
    W.timer = setTimeout(() => {
      ctx
        .invoke("preview", { cfg: W.cfg })
        .then((pv) => {
          if (seq !== W.seq || !pv) return;
          W.pv = pv;
          // the server completes the config (fallbacks); keep its view of it, but not the user's text
          const name = W.cfg.name;
          W.cfg = Object.assign(pv.cfg, { name });
        })
        .finally(() => mode === "wizard" && ui.refresh());
    }, 90);
    ui.refresh();
  }
  const set = (fn, resetDays = true) => {
    fn(W.cfg);
    changed(resetDays);
  };

  // ------------------------------------------------------------------ the first step: the templates as a carousel

  const carKeys = () => (W.setup ? W.setup.presetKeys.concat(["random"]) : []);
  const CAR_POS = ["p0", "p1", "p-1", "p2", "p-2", "pl", "pr"];

  /** the index of the card in the middle: where the player left it, else the template the config came from */
  function carIndex() {
    const keys = carKeys();
    if (W.car == null || W.car >= keys.length) W.car = Math.max(0, keys.indexOf(W.from || (W.cfg && W.cfg.preset)));
    return W.car;
  }

  function presetCard(k, i, at) {
    const p = W.setup.presets[k];
    const c = p ? p.cfg : null;
    const off = !!(p && p.off);
    const sel = W.from === k;
    const factBox = (label, value, sub, cls) => h("span", { class: ["tour-car-fact", cls] }, h("span", { class: "tour-car-fl" }, label), h("b", { class: "tour-car-fv" }, value), sub ? h("span", { class: "tour-car-fs" }, sub) : null);
    const facts = c
      ? [
          factBox(t(L("Preisgeld", "Prize pool")), h("span", { class: "num" }, money(c.prize)), null, "gold"),
          factBox(t(L("Teams", "Teams")), h("span", { class: "num" }, String(c.size)), c.nations ? t(L("Nationalteams", "national teams")) : `${c.teamSize}v${c.teamSize}`),
          factBox(t(L("Austragung", "Where")), c.lan ? "LAN" : t(L("Online", "Online")), c.lan ? t((VENUE[c.venue] || VENUE.hall)[0]) : t(L("ohne Halle", "no venue"))),
          factBox(t(L("Format", "Format")), stagesText(c), null, "text"),
        ]
      : [
          factBox(t(L("Preisgeld", "Prize pool")), "?", null, "gold"),
          factBox(t(L("Teams", "Teams")), "?", null),
          factBox(t(L("Austragung", "Where")), t(L("LAN / Online", "LAN / online")), null, "text"),
          factBox(t(L("Format", "Format")), t(L("Überraschung", "Surprise")), null, "text"),
        ];
    const stars = p ? prestigeStars(p.prestige) : 0;
    const kicker = p
      ? h("span", { class: "tour-car-kick", title: t(L("Prestige {n} von 5", "Prestige {n} of 5"), { n: stars }) }, t(L("Prestige", "Prestige")), h("span", { class: "tour-car-stars" }, [1, 2, 3, 4, 5].map((n) => h("span", { class: ["tour-car-star", n <= stars && "on"] }, icon("star", 13)))))
      : h("span", { class: "tour-car-kick" }, t(L("Überraschung", "Surprise")));
    const badge = off
      ? h("span", { class: "tour-car-badge off" }, t(L("Nicht verfügbar", "Not available")))
      : sel
        ? h("span", { class: "tour-car-badge sel" }, icon("check", 14), t(L("Gewählt", "Selected")))
        : h("span", { class: "tour-car-badge pick" }, t(L("Wählen", "Pick")));
    return h(
      "button",
      {
        class: ["tour-car-card", carClass(i, at), i !== at && "rlc-no-focus", sel && "sel", off && "off", !p && "rnd"],
        "data-focus-key": `tour/preset/${k}`,
        "aria-disabled": off ? "true" : null,
        onclick: () => carClick(i),
      },
      h("span", { class: "tour-car-glow", "aria-hidden": "true" }),
      h(
        "span",
        { class: "tour-car-top" },
        h("span", { class: "tour-car-art" }, (PRESET_TROPHY[k] && ctx.ui.picture(`misc/trophy-${PRESET_TROPHY[k]}.png`, { className: "tour-car-pic" })) || h("span", { class: "tour-car-mark" }, PRESET_ICON[k] || "?")),
        h("span", { class: "tour-car-id" }, kicker, h("b", { class: "tour-car-name" }, p ? t(p.name) : t(L("Zufällig", "Random")))),
        badge
      ),
      h("span", { class: "tour-car-facts" }, facts),
      h("span", { class: "tour-car-about" }, p ? (off ? t(L("Diese Karriere hat (noch) zu wenige Nationalteams.", "This career has too few national teams (yet).")) : t(p.about) + (p.rlcs ? " " + t(RLCS_NOTE[p.rlcs]) : "")) : t(L("Ein passendes Turnier, zufällig zusammengestellt.", "A fitting tournament, put together at random.")))
    );
  }

  /** big cards side by side: the one in the middle large, its neighbours peeking; left/right move it (onAction below) */
  function stepPreset() {
    const keys = carKeys();
    const at = carIndex();
    car.cards = keys.map((k, i) => presetCard(k, i, at));
    car.prev = h("button", { class: "tour-car-arrow prev rlc-no-focus", tabindex: "-1", "data-focus-key": "tour/car/prev", "aria-label": t(L("Vorherige Vorlage", "Previous template")), disabled: at <= 0, onclick: () => carMove(-1) }, icon("back", 24) || "‹");
    car.next = h("button", { class: "tour-car-arrow next rlc-no-focus", tabindex: "-1", "data-focus-key": "tour/car/next", "aria-label": t(L("Nächste Vorlage", "Next template")), disabled: at >= keys.length - 1, onclick: () => carMove(1) }, icon("chevron", 24) || "›");
    car.root = h("div", { class: "tour-car" }, h("div", { class: "tour-car-view", onwheel: carWheel }, car.cards), car.prev, car.next);
    return h("div", { class: "tour-step tour-step-preset" }, car.root);
  }

  /** where the carousel stands (the foot of the first step): a dot per template, "3 / 10"; the dots are for the mouse */
  function carIndicator() {
    const keys = carKeys();
    const at = carIndex();
    car.dots = keys.map((k, i) => {
      const p = W.setup.presets[k];
      return h("button", { class: ["tour-car-dot", i === at && "on"], tabindex: "-1", "data-focus-key": `tour/car/dot/${i}`, "aria-label": p ? t(p.name) : t(L("Zufällig", "Random")), onclick: () => carJump(i) });
    });
    car.count = h("span", { class: "tour-car-count num" }, `${at + 1} / ${keys.length}`);
    return h("div", { class: "tour-car-ind rlc-no-focus" }, h("span", { class: "tour-car-dots" }, car.dots), car.count);
  }

  /** "Next" on the first step: on with the config when the middle card is where it came from, else take that card */
  function carGo() {
    const k = carKeys()[carIndex()];
    if (W.cfg && W.from === k) {
      W.step = 1;
      ui.refresh();
    } else carPick(carIndex());
  }
  function carGoLabel() {
    const k = carKeys()[carIndex()];
    if (W.cfg && W.from === k) return t(L("Weiter", "Next"));
    if (k === "random") return t(L("Zufällig zusammenstellen", "Roll a random one"));
    const p = W.setup && W.setup.presets[k];
    return p ? t(L("{n} wählen", "Pick {n}"), { n: t(p.name) }) : t(L("Weiter", "Next"));
  }
  const carGoOff = () => {
    const p = W.setup && W.setup.presets[carKeys()[carIndex()]];
    return !!(p && p.off);
  };

  /** a click on a card: the one in the middle is taken (and on to the next step), another one comes to the middle */
  function carClick(i) {
    if (i !== carIndex()) carJump(i);
    else carPick(i);
  }
  function carPick(i) {
    const k = carKeys()[i];
    if (k === "random") return randomTournament();
    const p = W.setup && W.setup.presets[k];
    if (p && !p.off) pickPreset(k);
  }
  /** put card i in the middle; false when it is there already */
  function carJump(i) {
    const to = carStep(i, carKeys().length, 0);
    if (to === carIndex()) return false;
    W.car = to;
    if (!carApply()) ui.refresh();
    return true;
  }
  function carMove(d) {
    carJump(carStep(carIndex(), carKeys().length, d));
    carFocus();
  }
  /** move the drawn carousel in place (its cards slide); false when it is not on screen */
  function carApply() {
    if (!car.root || !car.root.isConnected) return false;
    const at = carIndex();
    const n = car.cards.length;
    car.cards.forEach((el, i) => {
      el.classList.remove(...CAR_POS);
      el.classList.add(carClass(i, at));
      el.classList.toggle("rlc-no-focus", i !== at);
    });
    if (car.prev) car.prev.disabled = at <= 0;
    if (car.next) car.next.disabled = at >= n - 1;
    car.dots.forEach((d, i) => d.classList.toggle("on", i === at));
    if (car.count) car.count.textContent = `${at + 1} / ${n}`;
    if (car.go && car.go.isConnected) {
      car.go.disabled = carGoOff();
      const label = car.go.querySelector(".tour-go-l");
      if (label) label.textContent = carGoLabel();
    }
    return true;
  }
  /** keys or a pad: the controller focus goes with the middle card (no scrolling) */
  function carFocus() {
    if (mode !== "wizard" || !ctx.focus || typeof ctx.focus.mark !== "function" || (ctx.input && ctx.input.pointer)) return;
    const el = car.cards[carIndex()];
    if (el && el.isConnected) ctx.focus.mark(el, true, true);
  }
  /** a sideways wheel (touchpad, Shift + wheel) turns the carousel; up and down still scroll the page */
  function carWheel(e) {
    const x = e.shiftKey ? e.deltaX || e.deltaY : e.deltaX;
    const y = e.shiftKey ? 0 : e.deltaY;
    if (Math.abs(x) < 6 || Math.abs(x) <= Math.abs(y)) return;
    e.preventDefault();
    const now = Date.now();
    if (now - car.wheel < 260) return;
    car.wheel = now;
    carMove(x > 0 ? 1 : -1);
  }

  function savedTemplates() {
    const st = W.setup;
    if (!st.templates.length) return null;
    return section(
      t(L("Gespeicherte Vorlagen", "Saved templates")),
      h(
        "div",
        { class: "tour-list tour-tpls" },
        st.templates.map((tp) =>
          h(
            "div",
            { class: "tour-li" },
            h("span", { class: "tour-li-name" }, tp.name),
            h("span", { class: "tour-dim" }, `${tp.cfg.size} ${t(L("Teams", "teams"))} · ${tp.cfg.teamSize}v${tp.cfg.teamSize} · ${t(FORMAT[tp.cfg.format.type] || FORMAT.se)}`),
            h("span", { class: "tour-dim" }, tp.saved || ""),
            btn(t(L("Laden", "Load")), () => loadTemplate(tp.id), { small: true, key: `tour/tpl/${tp.id}` }),
            btn(t(L("Löschen", "Delete")), () => deleteTemplate(tp.id), { small: true, key: `tour/tpldel/${tp.id}` })
          )
        )
      )
    );
  }
  function loadTemplate(id) {
    ctx.invoke("loadTemplate", { id }).then((r) => {
      if (!r || !r.ok) return;
      r.cfg.startDate = defaultStart();
      if (!W.setup.hostTeamId) r.cfg.includeOwn = false;
      W.cfg = r.cfg;
      W.from = `tpl:${id}`;
      W.step = 1;
      changed(false);
    });
  }
  function deleteTemplate(id) {
    ui.choice({ kicker: t(L("Vorlagen", "Templates")), title: t(L("Vorlage löschen?", "Delete the template?")), options: [{ label: t(L("Löschen", "Delete")), value: true, kind: "danger" }, { label: t(L("Behalten", "Keep")), value: false }] }).then((yes) => {
      if (!yes) return;
      ctx.invoke("deleteTemplate", { id }).then((r) => {
        if (r && r.list) W.setup.templates = r.list;
        ui.refresh();
      });
    });
  }

  function stepField() {
    const st = W.setup;
    const c = W.cfg;
    const pv = W.pv;
    const pool = c.nations ? st.nations.length : st.clubs.length;
    const sizes = st.sizes.filter((n) => n <= pool);
    const sizeIdx = Math.max(0, sizes.indexOf(c.size));
    const out = [];
    out.push(
      cols(
        section(
          t(L("Teamgrösse", "Team size")),
          tiles(
            "tour/ts",
            [3, 2, 1].map((n) => ({ value: n, label: `${n}v${n}`, hint: TEAM_HINT[n], disabled: c.nations && n !== 3 })),
            c.teamSize,
            (v) => set((x) => (x.teamSize = v)),
            { min: 110, cls: "compact" }
          ),
          c.teamSize < 3
            ? h(
                "div",
                { class: "tour-note" },
                st.smallSim
                  ? t(L("{n}v{n} wird simuliert: die Spiele deines Teams laufen nicht in Rocket League. Es spielen die besten {n} des Kaders.", "{n}v{n} is simulated: your team's matches are not played in Rocket League. The best {n} of each roster play."), { n: c.teamSize })
                  : t(L("{n}v{n}: die besten {n} jedes Kaders spielen. Deine Spiele sind echte Spieltage; spielen in Rocket League braucht die Community-Bots des Spiels (wie seine eigenen 1v1/2v2-Events).", "{n}v{n}: the best {n} of every roster play. Your matches are real match days; playing them in Rocket League needs the game's community bots (like its own 1v1/2v2 events)."), { n: c.teamSize })
              )
            : null,
          c.nations ? h("div", { class: "tour-note" }, t(L("Nationalteams mit ihren besten drei Spielern. Ihre Spiele werden simuliert.", "National teams with their best three players. Their matches are simulated."))) : null
        ),
        section(
          t(L("Teilnehmer", "Field")),
          stepper("tour/size", t(L("Teams", "Teams")), sizeIdx, String(c.size), (d) => set((x) => (x.size = sizes[Math.max(0, Math.min(sizes.length - 1, sizeIdx + d))])), { min: 0, max: sizes.length - 1, cls: "big" }),
          !c.nations && st.hostTeamId != null ? toggle("tour/own", t(L("Mein Team spielt mit", "My team plays")), c.includeOwn, (v) => set((x) => (x.includeOwn = v)), t(L("Es wird immer eingeladen und sagt immer zu.", "Always invited, always accepts."))) : null
        )
      )
    );
    if (!c.nations) {
      out.push(
        section(
          t(L("Wer eingeladen wird", "Who gets invited")),
          tiles(
            "tour/inv",
            Object.keys(INVITE).map((k) => ({ value: k, label: INVITE[k], hint: INVITE_HINT[k] })),
            c.invite.mode,
            (v) =>
              set((x) => {
                x.invite.mode = v;
                if (v === "regions" && !x.invite.regions.length && hostRegion()) x.invite.regions = [hostRegion()];
              }),
            { min: 170 }
          )
        )
      );
    }
    if (!c.nations && c.invite.mode === "regions") {
      out.push(
        section(
          t(L("Regionen", "Regions")),
          h(
            "div",
            { class: "tour-chips" },
            st.regions.map((r) => {
              const on = c.invite.regions.includes(r.id);
              return h("button", { class: ["rlc-btn", "small", "tour-pill", on && "active"], "data-focus-key": `tour/reg/${r.id}`, onclick: () => set((x) => (x.invite.regions = on ? x.invite.regions.filter((y) => y !== r.id) : x.invite.regions.concat([r.id]))) }, r.short || r.name);
            })
          ),
          h("div", { class: "tour-dim" }, t(L("Mehrere Regionen: abwechselnd die Besten jeder Region. Online fern der Heimat sagen weniger zu.", "Several regions: the best of each region in turn. Online, teams far from home accept less often.")))
        )
      );
    }
    if (!c.nations && c.invite.mode === "pick") {
      const picks = c.invite.picks;
      out.push(
        section(
          t(L("Deine Auswahl ({n} von {m})", "Your picks ({n} of {m})"), { n: picks.length + (c.includeOwn ? 1 : 0), m: c.size }),
          h("div", { class: "tour-dim" }, t(L("Wer absagt, wird durch das nächste Team der Rangliste ersetzt.", "Who declines is replaced by the next team of the ranking."))),
          h(
            "div",
            { class: "tour-picks" },
            st.clubs
              .filter((x) => !x.own)
              .slice(0, 80)
              .map((x) => {
                const on = picks.includes(x.id);
                return h(
                  "button",
                  { class: ["tour-pick", on && "active"], "data-focus-key": `tour/pick/${x.id}`, onclick: () => set((y) => (y.invite.picks = on ? y.invite.picks.filter((z) => z !== x.id) : y.invite.picks.concat([x.id]))) },
                  h("span", { class: "num tour-dim" }, `#${x.rank}`),
                  h("span", { class: "tour-pick-n" }, x.name),
                  h("span", { class: "tour-dim" }, String(x.region || "").toUpperCase())
                );
              })
          )
        )
      );
    }
    if (c.teamSize < 3 && c.includeOwn && st.roster.length) {
      const sel = (c.lineup || []).filter((id) => st.roster.some((p) => p.id === id));
      out.push(
        section(
          t(L("Deine Spieler ({n} von {m})", "Your players ({n} of {m})"), { n: Math.min(sel.length, c.teamSize), m: c.teamSize }),
          h("div", { class: "tour-dim" }, st.career === "player" ? t(L("Du spielst immer selbst.", "You always play yourself.")) : t(L("Ohne Auswahl spielen die Besten.", "Without a choice the best play."))),
          h(
            "div",
            { class: "tour-chips" },
            st.roster.map((p) => {
              const on = sel.includes(p.id) || p.user;
              return h("button", { class: ["rlc-btn", "small", "tour-pill", on && "active"], "data-focus-key": `tour/lu/${p.id}`, disabled: p.user, onclick: () => set((x) => (x.lineup = on ? sel.filter((y) => y !== p.id) : sel.concat([p.id]).slice(-c.teamSize))) }, `${p.name} · ${p.rating}`);
            })
          )
        )
      );
    }
    if (pv && pv.field) {
      out.push(
        section(
          t(L("Eingeladen werden ({n})", "Invited ({n})"), { n: pv.field.length }),
          h(
            "div",
            { class: "tour-field" },
            pv.field.map((x) => h("span", { class: ["tour-fieldchip", x.own && "me"] }, x.rank ? h("span", { class: "tour-dim num" }, `#${x.rank} `) : null, x.name || "?"))
          ),
          h("div", { class: "tour-dim" }, t(L("Dazu {n} Ersatzteams, falls jemand absagt.", "Plus {n} replacement teams in case someone declines."), { n: pv.reserve }))
        )
      );
    }
    return h("div", { class: "tour-step" }, out);
  }

  function stepFormat() {
    const c = W.cfg;
    const f = c.format;
    const types = ["se", "de", "groups", "swiss", "open", "league", "ladder", "lives"].map((k) => ({ value: k, label: FORMAT[k], hint: FORMAT_SHORT[k], disabled: (k === "ladder" && c.size > 10) || (k === "lives" && c.size > 16) || (k === "swiss" && c.size < 8) || (k === "open" && c.size < 32) || (k === "league" && c.size > 10) }));
    const out = [section(t(L("Format", "Format")), tiles("tour/fmt", types, f.type, (v) => set((x) => (x.format.type = v)), { min: 200 }), h("div", { class: "tour-note" }, t(FORMAT_HINT[f.type])))];
    const opts = [];
    if (f.type === "groups") {
      const maxGroups = Math.max(1, Math.floor(c.size / 3));
      opts.push(
        section(
          t(L("Gruppen", "Groups")),
          tiles(
            "tour/gk",
            [
              { value: "rr", label: L("Jeder gegen jeden", "Round robin"), hint: L("Eine Tabelle pro Gruppe", "A table per group") },
              { value: "gsl", label: L("GSL (4 oder 8 pro Gruppe)", "GSL (4 or 8 per group)"), hint: L("Doppel-K.-o. in der Gruppe", "Double elimination in the group") },
            ],
            f.groupKind,
            (v) => set((x) => (x.format.groupKind = v)),
            { min: 150, cls: "compact" }
          ),
          stepper("tour/gn", t(L("Anzahl Gruppen", "Number of groups")), f.groups, String(f.groups), (d) => set((x) => (x.format.groups = x.format.groups + d)), { min: 1, max: maxGroups }),
          f.groupKind === "rr" ? stepper("tour/ga", t(L("Weiter pro Gruppe", "Through per group")), f.advance, String(f.advance), (d) => set((x) => (x.format.advance = x.format.advance + d)), { min: 1, max: Math.max(1, Math.ceil(c.size / f.groups) - 1) }) : h("div", { class: "tour-dim" }, t(L("GSL: Gruppen mit 4 Teams schicken 2 weiter, mit 8 Teams 4.", "GSL: groups of 4 send 2 through, groups of 8 send 4.")))
        )
      );
    }
    if (f.type === "swiss" || f.type === "open") {
      opts.push(
        section(
          t(L("Swiss", "Swiss")),
          stepper("tour/sw", t(L("Siege bis weiter", "Wins to go through")), f.wins, String(f.wins), (d) => set((x) => (x.format.wins = x.format.wins + d)), { min: 2, max: 4 }),
          stepper("tour/sl", t(L("Niederlagen bis raus", "Losses to go out")), f.losses, String(f.losses), (d) => set((x) => (x.format.losses = x.format.losses + d)), { min: 2, max: 4 }),
          f.type === "open" ? seg("tour/cut", [8, 16, 32].filter((n) => n < c.size).map((n) => ({ value: n, label: t(L("Quali auf {n}", "Qualifier to {n}"), { n }) })), f.cutTo, (v) => set((x) => (x.format.cutTo = v))) : null
        )
      );
    }
    if (f.type === "lives") opts.push(section(t(L("Leben", "Lives")), seg("tour/lives", [2, 3].map((n) => ({ value: n, label: t(L("{n} Leben", "{n} lives"), { n }) })), f.lives || 2, (v) => set((x) => (x.format.lives = v)))));
    if (f.type === "groups" || f.type === "swiss" || f.type === "open") {
      opts.push(
        section(
          t(L("Playoffs", "Playoffs")),
          tiles(
            "tour/po",
            [
              { value: "se", label: L("K.-o.", "Knockout"), hint: L("Wer verliert, ist raus", "Lose and you are out") },
              { value: "de", label: L("Upper + Lower Bracket", "Upper + lower bracket"), hint: L("Zweite Chance im Lower Bracket", "A second chance in the lower bracket") },
              { value: "ladder", label: L("Gauntlet", "Gauntlet"), hint: L("Der Sieger bleibt (bis 8 Teams)", "The winner stays on (up to 8 teams)") },
            ],
            f.playoff,
            (v) => set((x) => (x.format.playoff = v)),
            { min: 150, cls: "compact" }
          ),
          f.playoff === "se" ? toggle("tour/third", t(L("Spiel um Platz 3", "Third place match")), f.third, (v) => set((x) => (x.format.third = v))) : f.playoff === "ladder" ? null : toggle("tour/reset", t(L("Bracket-Reset im Grand Final", "Bracket reset in the grand final")), f.reset, (v) => set((x) => (x.format.reset = v)), t(L("Gewinnt das Team aus dem Lower Bracket, gibt es ein zweites Final.", "If the lower bracket team wins, a second final is played.")))
        )
      );
    }
    if (f.type === "se") opts.push(section(t(L("Optionen", "Options")), toggle("tour/third", t(L("Spiel um Platz 3", "Third place match")), f.third, (v) => set((x) => (x.format.third = v)))));
    if (f.type === "de") opts.push(section(t(L("Optionen", "Options")), toggle("tour/reset", t(L("Bracket-Reset im Grand Final", "Bracket reset in the grand final")), f.reset, (v) => set((x) => (x.format.reset = v)))));
    opts.push(
      section(
        t(L("Setzliste", "Seeding")),
        tiles(
          "tour/seed",
          Object.keys(SEEDING).map((k) => ({ value: k, label: SEEDING[k], hint: SEEDING_HINT[k] })),
          c.seeding,
          (v) => set((x) => (x.seeding = v), false),
          { min: 150, cls: "compact" }
        )
      )
    );
    out.push(cols(...opts));
    if (W.pv && W.pv.stages) out.push(section(t(L("Ablauf", "Stages")), stageSummary(W.pv.stages)));
    if (W.pv && W.pv.warnings.length) out.push(h("div", { class: "tour-note warn" }, W.pv.warnings.map((w) => h("div", null, w.text))));
    return h("div", { class: "tour-step" }, out);
  }

  function stageSummary(stages) {
    return h(
      "div",
      { class: "tour-stages" },
      stages.map((s, i) =>
        h(
          "div",
          { class: "tour-stage" },
          h("span", { class: "tour-stage-n num" }, String(i + 1)),
          h("b", null, t(STAGE_KEY[s.key] || L(s.key, s.key))),
          h("span", { class: "tour-dim" }, stageText(s)),
          h("span", { class: "tour-dim" }, t(L("{n} Tag(e)", "{n} day(s)"), { n: s.days }))
        )
      )
    );
  }
  function stageText(s) {
    if (s.type === "swiss") return t(L("Swiss, {w} Siege weiter, {l} Niederlagen raus ({n} Teams)", "Swiss, {w} wins through, {l} losses out ({n} teams)"), { w: s.wins, l: s.losses, n: s.expect });
    if (s.type === "rr" || s.type === "gsl") return `${t(STAGE_TYPE[s.type])}, ${s.groups > 1 ? t(L("{g} Gruppen", "{g} groups"), { g: s.groups }) : t(L("eine Gruppe", "one group"))}${s.advance ? ", " + t(L("{a} weiter", "{a} through"), { a: s.advance }) : ""}`;
    if (s.type === "se" && s.advance) return t(L("K.-o. bis {n} übrig sind ({m} Teams)", "Knockout until {n} are left ({m} teams)"), { n: s.advance, m: s.expect });
    return `${t(STAGE_TYPE[s.type] || L(s.type, s.type))} (${s.expect} ${t(L("Teams", "teams"))})`;
  }

  function stepSeries() {
    const c = W.cfg;
    const f = c.format.type;
    const rows = [];
    if (f === "open") rows.push(["qualifier", L("Qualifikation", "Qualifier")]);
    if (f === "groups" || f === "league") rows.push(["groups", L("Gruppen", "Groups")]);
    if (f === "swiss" || f === "open") rows.push(["swiss", L("Swiss", "Swiss")]);
    if (f !== "league") rows.push(["playoffs", L("Playoff-Runden", "Playoff rounds")], ["semi", L("Halbfinals", "Semi-finals")], ["final", L("Final", "Final")]);
    return h(
      "div",
      { class: "tour-step" },
      cols(
        section(
          t(L("Serienlänge pro Phase", "Series length per stage")),
          h("div", { class: "tour-dim" }, t(L("Bo1 bis Bo7. Längere Serien brauchen mehr Turniertage.", "Bo1 to Bo7. Longer series need more days."))),
          h(
            "div",
            { class: "tour-bo" },
            rows.map(([k, label]) =>
              h(
                "div",
                { class: "tour-bo-row" },
                h("span", { class: "tour-bo-l" }, t(label)),
                seg(
                  `tour/bo/${k}`,
                  [1, 3, 5, 7].map((n) => ({ value: n, label: `Bo${n}` })),
                  c.bo[k],
                  (v) => set((x) => (x.bo[k] = v))
                )
              )
            )
          )
        ),
        W.pv && W.pv.stages ? section(t(L("Ablauf", "Stages")), stageSummary(W.pv.stages)) : null
      )
    );
  }

  const WEEK = { de: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"], en: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] };
  function monthGrid() {
    const st = W.setup;
    const c = W.cfg;
    const pv = W.pv;
    const base = W.month || String(c.startDate || st.today).slice(0, 7);
    const [y, m] = base.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7;
    const start = c.startDate;
    const end = pv && pv.endDate;
    const earliest = addDays(st.today, st.minLead);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(h("span", { class: "tour-day blank" }));
    for (let d = 1; d <= days; d++) {
      const iso = `${base}-${String(d).padStart(2, "0")}`;
      const evs = st.calendar.filter((e) => iso >= e.startDate && iso <= e.endDate);
      const fx = st.fixtures.includes(iso);
      const ownT = st.own.find((o) => iso >= o.startDate && iso <= o.endDate);
      const inRange = start && end && iso >= start && iso <= end;
      const ok = iso >= earliest && iso <= st.seasonEnd;
      cells.push(
        h(
          "button",
          {
            class: ["tour-day", inRange && "sel", iso === start && "first", evs.length && "ev", evs.some((e) => e.big) && "big", fx && "fx", ownT && "own", !ok && "past", iso === st.today && "today"],
            "data-focus-key": `tour/day/${iso}`,
            disabled: !ok,
            title: [evs.map((e) => e.name).join(", "), fx ? t(L("Spiel deines Teams", "Your team plays")) : "", ownT ? ownT.name : ""].filter(Boolean).join(" · "),
            onclick: () => set((x) => (x.startDate = iso), false),
          },
          h("span", { class: "num" }, String(d)),
          evs.length ? h("span", { class: "tour-day-ev" }, evs[0].name) : null
        )
      );
    }
    const monthName = safe(() => new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(ctx.i18n.locale({ de: "de-CH", en: "en-GB" }), { month: "long", year: "numeric", timeZone: "UTC" }), base);
    const shift = (n) => {
      const d = new Date(Date.UTC(y, m - 1 + n, 1));
      W.month = d.toISOString().slice(0, 7);
      ui.refresh();
    };
    return h(
      "div",
      { class: "tour-cal" },
      h("div", { class: "tour-cal-head" }, btn("‹", () => shift(-1), { small: true, key: "tour/cal/prev" }), h("b", null, monthName), btn("›", () => shift(1), { small: true, key: "tour/cal/next" })),
      h("div", { class: "tour-cal-grid" }, (isDe() ? WEEK.de : WEEK.en).map((w) => h("span", { class: "tour-day-h" }, w)), cells),
      h(
        "div",
        { class: "tour-cal-key" },
        h("span", { class: "k sel" }, t(L("Dein Turnier", "Your tournament"))),
        h("span", { class: "k ev" }, t(L("Saison-Event", "Season event"))),
        h("span", { class: "k fx" }, t(L("Spiel deines Teams", "Your team's match"))),
        h("span", { class: "k own" }, t(L("Anderes eigenes Turnier", "Another own tournament")))
      )
    );
  }

  function stepDates() {
    const c = W.cfg;
    const pv = W.pv;
    const cal = section(t(L("Starttag wählen", "Pick the first day")), monthGrid());
    const out = [];
    if (pv) {
      out.push(
        section(
          t(L("Tage pro Phase", "Days per stage")),
          h("div", { class: "tour-dim" }, t(L("Vorschlag nach Anzahl Runden und Serienlänge; anpassbar.", "Suggested by rounds and series length; adjustable."))),
          pv.stages.map((s, i) =>
            stepper(`tour/days/${i}`, `${t(STAGE_KEY[s.key] || L(s.key, s.key))} · ${t(L("{w} Runden", "{w} rounds"), { w: s.waves })}`, s.days, t(L("{n} Tag(e)", "{n} day(s)"), { n: s.days }), (d) =>
              set((x) => {
                x.days = pv.stages.map((y) => y.days);
                x.days[i] = Math.max(1, Math.min(10, x.days[i] + d));
              }, false), { min: 1, max: 10 }
            )
          ),
          pv.startDate ? h("div", { class: "tour-when" }, h("span", { class: "tour-when-ic" }, icon("calendar", 18)), h("b", null, `${shortDate(pv.startDate)} – ${shortDate(pv.endDate)}`), h("span", { class: "tour-dim" }, t(L("{n} Tage", "{n} days"), { n: pv.days }))) : null
        )
      );
      const cl = pv.clash || { fixtures: [], events: [], tours: [] };
      const lines = []
        .concat(cl.fixtures.length ? [[t(L("Dein Team spielt an diesen Tagen: {d}. Mit eigenem Team geht das nicht.", "Your team plays on these days: {d}. Not possible with your own team in it."), { d: cl.fixtures.map(shortDate).join(", ") }), "bad"]] : [])
        .concat(cl.tours.map((n) => [t(L("Überschneidet sich mit deinem Turnier {n}.", "Overlaps your tournament {n}."), { n }), "bad"]))
        .concat(cl.events.map((e) => [t(L("Gleichzeitig: {n}. Teams dort sagen eher ab.", "At the same time: {n}. Teams playing there tend to decline."), { n: e.name }), e.big || e.mine ? "warn" : ""]));
      out.push(section(t(L("Überschneidungen", "Clashes")), lines.length ? lines.map(([text, kind]) => h("div", { class: ["tour-clash", kind] }, text)) : h("div", { class: "tour-clash ok" }, t(L("Keine: freie Bahn.", "None: the way is clear.")))));
    }
    return h("div", { class: "tour-step" }, cols(cal, out.length ? h("div", { class: "tour-stack" }, out) : null));
  }

  function stepVenue() {
    const c = W.cfg;
    return h(
      "div",
      { class: "tour-step" },
      cols(
        section(
          t(L("Austragung", "Where")),
          tiles(
            "tour/lan",
            [
              { value: false, label: L("Online", "Online"), hint: L("Günstig, keine Halle, keine Tickets.", "Cheap, no venue, no tickets."), icon: "globe" },
              { value: true, label: L("LAN", "LAN"), hint: L("Halle, Reisen, Tickets: teurer, mehr Prestige.", "Venue, travel, tickets: dearer, more prestige."), icon: "users" },
            ],
            c.lan,
            (v) => set((x) => (x.lan = v), false),
            { min: 170 }
          )
        ),
        c.lan
          ? section(
              t(L("Halle", "Venue")),
              tiles(
                "tour/venue",
                Object.keys(VENUE).map((k) => ({ value: k, label: VENUE[k][0], hint: VENUE[k][1] })),
                c.venue,
                (v) => set((x) => (x.venue = v), false),
                { min: 120, cls: "compact" }
              )
            )
          : null
      ),
      cols(
        section(
          t(L("Produktion", "Production")),
          tiles(
            "tour/prod",
            Object.keys(PRODUCTION).map((k) => ({ value: k, label: PRODUCTION[k][0], hint: PRODUCTION[k][1] })),
            c.production,
            (v) => set((x) => (x.production = v), false),
            { min: 150 }
          )
        ),
        section(
          t(L("Startgeld pro Team", "Entry fee per team")),
          stepper("tour/fee", null, c.entryFee, c.entryFee ? money(c.entryFee) : t(L("keines", "none")), (d) => set((x) => (x.entryFee = Math.max(0, x.entryFee + d * 50 * (W.setup.scale || 1))), false), { min: 0, cls: "big" }),
          h("div", { class: "tour-dim" }, t(L("Üblich bei Opens. Senkt die Zusagen nicht, bringt aber wenig.", "Usual for opens. Does not lower acceptance, but brings little.")))
        )
      )
    );
  }

  function prizeStep(n) {
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(n, 1000))));
    return { small: mag / 4, big: mag };
  }
  function stepPrize() {
    const c = W.cfg;
    const pv = W.pv;
    const s = prizeStep(c.prize);
    const min = pv ? pv.eco.minPrize : 0;
    const bump = (d) => set((x) => (x.prize = Math.max(0, Math.round((x.prize + d) / s.small) * s.small)), false);
    const out = [
      cols(
        section(
          t(L("Preisgeld", "Prize pool")),
          h(
            "div",
            { class: ["tour-prize", pv && c.prize < min && "low"] },
            h("b", { class: "tour-prize-v num" }, money(c.prize)),
            h(
              "div",
              { class: "tour-prize-steps" },
              btn(`−${money(s.big)}`, () => bump(-s.big), { small: true, key: "tour/pz/mm" }),
              btn(`−${money(s.small)}`, () => bump(-s.small), { small: true, key: "tour/pz/m" }),
              btn(`+${money(s.small)}`, () => bump(s.small), { small: true, key: "tour/pz/p" }),
              btn(`+${money(s.big)}`, () => bump(s.big), { small: true, key: "tour/pz/pp" })
            )
          ),
          h(
            "div",
            { class: "tour-chips tour-prize-quick" },
            [1, 2, 5, 10].map((k) => btn(money(Math.round(min * k)), () => set((x) => (x.prize = Math.round(min * k)), false), { small: true, key: `tour/pz/q${k}` }))
          ),
          pv ? h("div", { class: ["tour-dim", c.prize < min && "bad"] }, t(L("Minimum für dieses Feld: {m} (Teams, Teamgrösse, LAN).", "Minimum for this field: {m} (teams, team size, LAN)."), { m: money(min) })) : null
        ),
        section(
          t(L("Verteilung", "Distribution")),
          tiles(
            "tour/dist",
            Object.keys(DIST).map((k) => ({ value: k, label: DIST[k][0], hint: DIST[k][1] })),
            c.dist,
            (v) =>
              set((x) => {
                x.dist = v;
                // the main part fills the shares from the balanced split, one per place band of the format
                if (v === "custom" && (!x.custom || x.custom.reduce((a, b) => a + b, 0) !== 100)) x.custom = null;
              }, false),
            { min: 170, cls: "compact" }
          )
        )
      ),
    ];
    const more = [];
    if (c.dist === "custom" && Array.isArray(c.custom)) {
      // the places the chosen format hands out (Swiss + 8 SE: 1, 2, 3-4, 5-8, 9-11, 12-14, 15-16)
      const bands = pv && Array.isArray(pv.bands) && pv.bands.length === c.custom.length ? pv.bands : null;
      const sum = c.custom.reduce((a, b) => a + b, 0);
      more.push(
        section(
          t(L("Anteile (zusammen {s} %)", "Shares (together {s}%)"), { s: sum }),
          (bands || []).map(([from, to], i) =>
            stepper(`tour/cb/${i}`, `${t(L("Platz", "Place"))} ${to > from ? `${place(from)}–${place(to)}` : place(from)}`, c.custom[i], `${c.custom[i]} %`, (d) => set((x) => (x.custom[i] = Math.max(0, Math.min(100, x.custom[i] + d * 5))), false), { min: 0, max: 100 })
          ),
          sum !== 100 ? h("div", { class: "tour-clash bad" }, t(L("Zusammen müssen es 100 % sein.", "They must add up to 100%."))) : null
        )
      );
    }
    if (pv && pv.prizes) more.push(section(t(L("So wird verteilt", "How it is split")), prizeRows(pv.prizes)));
    if (more.length) out.push(cols(...more));
    return h("div", { class: "tour-step" }, out);
  }
  function prizeRows(rows) {
    return h(
      "div",
      { class: "tour-list" },
      rows.map((r) => h("div", { class: "tour-li prize" }, h("span", null, r.to > r.from ? `${place(r.from)}–${place(r.to)}` : place(r.from)), h("b", { class: "tour-money" }, money(r.each)), h("span", { class: "tour-dim" }, r.to > r.from ? t(L("je Team", "each")) : "")))
    );
  }

  function ecoSheet(eco, opts = {}) {
    const vars = (l) => Object.assign({}, l.vars || {}, { price: l.vars && l.vars.price != null ? money(l.vars.price) : "", fee: l.vars && l.vars.fee != null ? money(l.vars.fee) : "", viewers: l.vars && l.vars.viewers != null ? Number(l.vars.viewers).toLocaleString(isDe() ? "de-CH" : "en-US") : "" });
    const row = (label, about, value, cls) => h("div", { class: ["tour-eco-row", cls] }, h("div", { class: "tour-eco-l" }, h("span", null, label), about && opts.explain !== false ? h("span", { class: "tour-dim" }, about) : null), h("b", { class: "num" }, value));
    return h(
      "div",
      { class: "tour-eco" },
      h("div", { class: "tour-eco-h" }, t(L("Kosten", "Costs"))),
      eco.costs.map((cst) => row(t((COST[cst.key] || [L(cst.key, cst.key)])[0]), COST[cst.key] && COST[cst.key][1] ? t(COST[cst.key][1], vars(cst)) : null, money(cst.amount))),
      row(t(L("Kosten total", "Total costs")), null, money(eco.cost), "total"),
      h("div", { class: "tour-eco-h" }, t(L("Einnahmen (Prognose)", "Income (forecast)"))),
      eco.income.map((l) =>
        row(
          t((INCOME[l.key] || [L(l.key, l.key)])[0]),
          INCOME[l.key] ? t(INCOME[l.key][1], vars(l)) + (l.key === "sponsors" && l.vars && l.vars.title >= 20 ? " " + t(L("Ein Titelsponsor allein deckt etwa {p} % des Preisgelds.", "A title sponsor alone covers about {p}% of the prize pool."), { p: l.vars.title }) : "") : null,
          l.low === l.high ? money(l.exp) : `${money(l.low)} – ${money(l.high)}`
        )
      ),
      row(t(L("Einnahmen total", "Total income")), null, `${money(eco.incomeLow)} – ${money(eco.incomeHigh)}`, "total"),
      row(t(L("Ergebnis (erwartet {e})", "Result (expected {e})"), { e: signed(eco.netExp) }), t(L("Dein Preisgeld kommt dazu, falls dein Team gut abschneidet.", "Your own prize money comes on top if your team does well.")), `${signed(eco.netLow)} … ${signed(eco.netHigh)}`, ["result", eco.netExp >= 0 ? "pos" : "neg"])
    );
  }

  function stepBudget() {
    const c = W.cfg;
    const pv = W.pv;
    if (!pv) return h("div", { class: "tour-step" }, h("div", { class: "tour-dim" }, t(L("Wird berechnet …", "Calculating …"))));
    const eco = pv.eco;
    return h(
      "div",
      { class: "tour-step" },
      section(
        t(L("Name", "Name")),
        h("input", { class: "rlc-input tour-name", "data-focus-key": "tour/name", value: c.name || "", placeholder: pv.name, maxlength: 60, oninput: (e) => (W.cfg.name = e.target.value) })
      ),
      // what is picked is in the summary at the side (each line a way back to its step); not twice here
      hostSection(),
      W.host === "organizer" ? organizerSection() : cols(
        section(t(L("Budget", "Budget")), ecoSheet(eco)),
        h(
          "div",
          { class: "tour-stack" },
          pickedHost() ? hostPayments(pickedHost(), eco) : section(
        t(L("Zahlungen", "Payments")),
        h(
          "div",
          { class: "tour-facts" },
          fact(t(L("Anzahlung jetzt", "Deposit now")), money(eco.deposit)),
          fact(t(L("Rest am ersten Tag", "Rest on the first day")), money(eco.rest)),
          pv.funds >= eco.deposit ? null : fact(t(L("Verfügbar (zu wenig)", "Available (not enough)")), money(pv.funds))
        ),
        h("div", { class: "tour-dim" }, t(L("Anzahlung: Lizenz, ein Viertel von Produktion, Halle und Marketing, ein Viertel des Preisgelds. Sponsoren und Startgelder verrechnen sich mit der Restzahlung; Tickets, Stream und Merch kommen nach dem Turnier. Absage: das Preisgeld kommt ganz zurück, bis 14 Tage vorher auch die Hälfte der übrigen Anzahlung.", "Deposit: the licence, a quarter of production, venue and marketing, a quarter of the prize pool. Sponsors and entry fees are set against the rest payment; tickets, stream and merch come after the event. Cancelling: the prize money comes back in full, up to 14 days before also half of the rest of the deposit.")))
          ),
          section(
            t(L("Vorlage", "Template")),
            h(
              "div",
              { class: "tour-tpl" },
              h("input", { class: "rlc-input", "data-focus-key": "tour/tplname", value: W.tplName || "", placeholder: t(L("Name der Vorlage", "Template name")), maxlength: 40, oninput: (e) => (W.tplName = e.target.value) }),
              btn(t(L("Vorlage speichern", "Save template")), saveTemplate, { small: true, key: "tour/tplsave" })
            )
          )
        )
      )
    );
  }
  /** an organizer's event: who runs it, what the user pays (nothing) and gets (the prize money) */
  function organizerSection() {
    const pv = W.pv;
    const org = pv.organized || { used: 0, max: 3 };
    return section(
      t(L("Veranstalter", "Organizer")),
      h("input", { class: "rlc-input tour-name", "data-focus-key": "tour/organizer", value: W.organizer || "", placeholder: t(L("Name des Veranstalters (leer: wie das Turnier)", "The organizer's name (empty: like the tournament)")), maxlength: 40, oninput: (e) => (W.organizer = e.target.value) }),
      h(
        "div",
        { class: "tour-facts" },
        fact(t(L("Du zahlst", "You pay")), money(0)),
        fact(t(L("Preisgeld bezahlt", "Prize pool paid by")), t(L("Veranstalter", "Organizer"))),
        fact(t(L("Diese Saison", "This season")), `${org.used} / ${org.max}`)
      ),
      h("div", { class: "tour-dim" }, t(L("Das Turnier kommt in deinen Kalender und dein Team ist im Feld. Kosten, Sponsoren und Einnahmen gehören dem Veranstalter; du bekommst nur das Preisgeld deines Platzes. Höchstens {m} solche Turniere pro Saison.", "The tournament goes on your calendar and your team is in the field. Costs, sponsors and income are the organizer's; you only get the prize money of your place. At most {m} such events a season."), { m: org.max }))
    );
  }
  // ------------------------------------------------------------------ asking a host (someone else pays)

  /** the host picked in the wizard (null: the user pays himself or an organizer runs it) */
  function pickedHost() {
    const pv = W.pv;
    if (!pv || !pv.hosts || W.host === "self") return null;
    return pv.hosts.find((x) => x.id === W.host) || null;
  }
  const BAND_KIND = ["bad", "bad", "warn", "ok", "ok"];
  /** why a request cannot go out right now (text), or null */
  function askBlock(o) {
    const pv = W.pv;
    if (!o || !pv) return null;
    if (o.blockedText) return o.blockedText;
    if (pv.hostLead) return pv.hostLead;
    if (pv.asksOpen >= pv.asksMax) return t(L("Es sind schon {n} Anfragen offen: warte erst ihre Antworten ab.", "{n} requests are already open: wait for their answers first."), { n: pv.asksOpen });
    return null;
  }
  function hostSection() {
    const pv = W.pv;
    if (!pv) return null;
    if (W.host !== "self" && W.host !== "organizer" && !pickedHost()) W.host = "self";
    const canSelf = pv.funds >= pv.eco.deposit;
    const self = h(
      "button",
      { class: ["tour-host", W.host === "self" && "active"], "data-focus-key": "tour/hst/self", onclick: () => ((W.host = "self"), ui.refresh()) },
      h("span", { class: "tour-card-kicker" }, t(L("Du selbst", "Yourself"))),
      h("b", null, t(L("Selbst bezahlen", "Pay yourself"))),
      h("span", { class: "tour-dim" }, t(L("Du trägst Kosten und Risiko, die Einnahmen gehören dir.", "You carry the costs and the risk, the income is yours."))),
      h("span", { class: "tour-host-foot" }, chip(canSelf ? t(L("Anzahlung {m}", "Deposit {m}"), { m: money(pv.eco.deposit) }) : t(L("Zu wenig Geld ({m})", "Not enough money ({m})"), { m: money(pv.funds) }), canSelf ? "" : "bad"))
    );
    const org = pv.organized || { used: 0, max: 3 };
    const orgFull = org.used >= org.max;
    const organizer = h(
      "button",
      { class: ["tour-host", W.host === "organizer" && "active", orgFull && "off"], "data-focus-key": "tour/hst/organizer", onclick: () => ((W.host = "organizer"), ui.refresh()) },
      h("span", { class: "tour-card-kicker" }, t(L("Veranstalter", "Organizer"))),
      h("b", null, t(L("Ein Veranstalter richtet es aus", "An organizer runs it"))),
      h("span", { class: "tour-dim" }, t(L("Wie ein Event im echten RL: der Veranstalter bezahlt Preisgeld und Kosten, dein Team spielt mit.", "Like an event in real RL: the organizer pays the prize pool and the costs, your team plays."))),
      h("span", { class: "tour-host-foot" }, chip(t(L("Diese Saison {n} von {m}", "This season {n} of {m}"), { n: org.used, m: org.max }), orgFull ? "bad" : ""))
    );
    const cards = (pv.hosts || []).map((o) =>
      h(
        "button",
        { class: ["tour-host", W.host === o.id && "active", o.blocked && "off"], "data-focus-key": `tour/hst/${o.id}`, onclick: () => ((W.host = o.id), ui.refresh()) },
        h("span", { class: "tour-card-kicker" }, o.kindText + (o.sub ? ` · ${o.sub}` : "")),
        h("b", null, o.name),
        h("span", { class: "tour-dim" }, t(L("Budget bis etwa {m}", "Budget up to about {m}"), { m: money(o.cap) })),
        o.reasons.length ? h("span", { class: "tour-host-why" }, o.reasons.slice(0, 2).map((r) => h("span", { class: r.good ? "pos" : "neg" }, `${r.good ? "+" : "−"} ${r.text}`))) : null,
        h(
          "span",
          { class: "tour-host-foot" },
          o.blocked ? chip(o.blocked === "pending" ? t(L("Anfrage offen", "Request open")) : t(L("Noch nicht wieder", "Not again yet")), "warn") : chip(t(L("Chance: {b}", "Chance: {b}"), { b: o.bandText }), BAND_KIND[o.band]),
          !o.blocked && o.counterText ? chip(t(L("mit Bedingungen: {b}", "with conditions: {b}"), { b: o.counterBandText }), BAND_KIND[o.counterBand]) : null
        )
      )
    );
    return section(
      t(L("Wer richtet aus?", "Who hosts it?")),
      pv.hosts ? h("div", { class: "tour-dim" }, t(L("Du musst nicht alles selbst bezahlen: frag deinen Club, deinen Coach, Sponsoren oder befreundete Orgs. Sie tragen die Kosten und behalten die Einnahmen; du bekommst Ruhm, Follower und bessere Beziehungen. Die Chance ist eine Schätzung, die Antwort kommt nach ein paar Tagen per Mail.", "You do not have to pay for everything yourself: ask your club, your coach, sponsors or friendly orgs. They carry the costs and keep the income; you get fame, followers and better relations. The chance is an estimate; the answer comes by mail after a few days."))) : null,
      h("div", { class: "tour-hosts" }, self, organizer, cards)
    );
  }
  function hostPayments(o) {
    const block = askBlock(o);
    return section(
      t(L("Wer zahlt was", "Who pays what")),
      h(
        "div",
        { class: "tour-facts" },
        fact(t(L("{h} trägt", "{h} carries"), { h: o.name }), money(o.cost)),
        fact(t(L("Du zahlst", "You pay")), money(0)),
        o.fee ? fact(t(L("Mögliche Gage", "Possible fee")), money(o.fee)) : null,
        fact(t(L("Chance", "Chance")), o.bandText)
      ),
      o.counterText ? h("div", { class: "tour-note" }, t(L("Gut möglich, dass ein Gegenangebot kommt: {c}.", "A counter-offer may well come: {c}."), { c: o.counterText })) : null,
      block ? h("div", { class: "tour-clash bad" }, block) : null,
      h("div", { class: "tour-dim" }, t(L("Mit dem Namen von {h} rechnen Sponsoren und Medien anders als oben; Einnahmen und Verlust gehören {h}. Ein gutes Turnier stärkt eure Beziehung, ein Flop oder eine Absage schadet ihr. Ein Nein merken sie sich eine Weile.", "With {h}'s name sponsors and media count differently from above; income and losses are {h}'s. A good event strengthens your relation, a flop or a cancellation hurts it. They remember a no for a while."), { h: o.name }))
    );
  }
  function askHost() {
    const o = pickedHost();
    if (W.busy || !W.pv || !o || askBlock(o)) return;
    ui.choice({
      kicker: t(L("Gastgeber anfragen", "Ask a host")),
      title: o.name,
      text: t(L("{h} bekommt deine Anfrage für {n}. Die Antwort kommt in ein paar Tagen per Mail; bis dahin zahlst du nichts.", "{h} gets your request for {n}. The answer comes by mail in a few days; until then you pay nothing."), { h: o.name, n: W.cfg.name || W.pv.name }),
      options: [
        { label: t(L("Anfrage senden", "Send request")), value: true, kind: "gold" },
        { label: t(L("Zurück", "Back")), value: false },
      ],
    }).then((yes) => {
      if (!yes) return;
      W.busy = true;
      ctx
        .invoke("askHost", { cfg: W.cfg, host: o.id })
        .then((r) => {
          if (r && r.ok) {
            ui.toast(t(L("Anfrage an {h} verschickt", "Request sent to {h}"), { h: o.name }));
            mode = "list";
          } else W.msg = (r && r.text) || t(L("Das ging nicht.", "That did not work."));
        })
        .finally(() => {
          W.busy = false;
          ui.refresh();
        });
    });
  }

  const ASK_STATUS = {
    pending: [L("wartet auf Antwort", "waiting for an answer"), "warn"],
    counter: [L("Gegenangebot", "Counter-offer"), "warn"],
    yes: [L("zugesagt", "said yes"), "ok"],
    accepted: [L("angenommen", "accepted"), "ok"],
    no: [L("abgesagt", "said no"), "bad"],
    declined: [L("abgelehnt", "turned down"), ""],
    expired: [L("verfallen", "expired"), ""],
    withdrawn: [L("zurückgezogen", "withdrawn"), ""],
    failed: [L("geht nicht", "not possible"), "bad"],
  };
  function askCard(a) {
    const st = ASK_STATUS[a.status] || [L(a.status, a.status), ""];
    const line =
      a.status === "pending"
        ? t(L("Antwort bis {d}", "Answer by {d}"), { d: shortDate(a.answerOn) })
        : a.status === "counter"
          ? t(L("Bedingungen: {c}", "Conditions: {c}"), { c: a.changesText }) + (a.until ? ` · ${t(L("gilt bis {d}", "stands until {d}"), { d: shortDate(a.until) })}` : "")
          : a.status === "failed"
            ? a.errorText
            : a.why;
    return h(
      "div",
      { class: ["tour-card", "ask", a.status] },
      h(
        "div",
        { class: "tour-card-main" },
        h("div", { class: "tour-card-kicker" }, t(L("Anfrage an {h}", "Request to {h}"), { h: a.host })),
        h("div", { class: "tour-card-name" }, a.name),
        h("div", { class: "tour-card-chips" }, chip(t(st[0]), st[1]), chip(`${a.teamSize}v${a.teamSize}`), chip(a.lan ? "LAN" : t(L("Online", "Online"))), chip(money(a.prize), "gold"), a.fee ? chip(t(L("Gage {m}", "Fee {m}"), { m: money(a.fee) }), "ok") : null),
        line ? h("div", { class: "tour-dim" }, line) : null
      ),
      h(
        "div",
        { class: "tour-card-side" },
        a.status === "counter" ? btn(t(L("Annehmen", "Accept")), () => answerCounter(a, true), { small: true, key: `tour/ask/${a.id}/y` }) : null,
        a.status === "counter" ? btn(t(L("Ablehnen", "Decline")), () => answerCounter(a, false), { small: true, key: `tour/ask/${a.id}/n` }) : null,
        a.status === "pending" ? btn(t(L("Zurückziehen", "Withdraw")), () => withdrawAsk(a), { small: true, key: `tour/ask/${a.id}/w` }) : null,
        a.tournament && (a.status === "yes" || a.status === "accepted") ? btn(t(L("Öffnen", "Open")), () => open(a.tournament), { small: true, key: `tour/ask/${a.id}/o` }) : null
      )
    );
  }
  function askSection(v) {
    const list = (v && v.asks) || [];
    if (!list.length) return null;
    return section(t(L("Anfragen an Gastgeber", "Requests to hosts")), h("div", { class: "tour-cards" }, list.map(askCard)));
  }
  function answerCounter(a, yes) {
    ctx.invoke("counter", { id: a.id, yes }).then((r) => {
      if (r && r.ok && yes && r.id) {
        ui.toast(t(L("Angenommen: {h} richtet es aus", "Accepted: {h} hosts it"), { h: a.host }));
        open(r.id);
        return;
      }
      ui.toast(r && r.ok ? t(L("Abgelehnt", "Declined")) : (r && r.text) || t(L("Das ging nicht.", "That did not work.")));
      ui.refresh();
    });
  }
  function withdrawAsk(a) {
    ctx.invoke("withdraw", { id: a.id }).then(() => {
      ui.toast(t(L("Anfrage zurückgezogen", "Request withdrawn")));
      ui.refresh();
    });
  }

  function saveTemplate() {
    const name = (W.tplName || W.cfg.name || (W.pv && W.pv.name) || "").trim();
    ctx.invoke("saveTemplate", { name, cfg: W.cfg }).then((r) => {
      if (r && r.ok) {
        W.setup.templates = r.list;
        ui.toast(t(L("Vorlage gespeichert", "Template saved")));
      }
    });
  }

  function announce() {
    if (W.busy || !W.pv) return;
    const eco = W.pv.eco;
    const byOrganizer = W.host === "organizer";
    ui.choice({
      kicker: byOrganizer ? t(L("Turnier eintragen", "Add the tournament")) : t(L("Turnier ankündigen", "Announce the tournament")),
      title: W.cfg.name || W.pv.name,
      text: byOrganizer ? t(L("Der Veranstalter bezahlt alles, die Einladungen gehen sofort raus. Dein Team ist dabei.", "The organizer pays for everything, the invitations go out right away. Your team is in.")) : t(L("Jetzt werden {d} als Anzahlung fällig, am ersten Tag {r}. Die Einladungen gehen sofort raus.", "{d} is due now as the deposit, {r} on the first day. The invitations go out right away."), { d: money(eco.deposit), r: money(eco.rest) }),
      options: [
        { label: byOrganizer ? t(L("Eintragen", "Add")) : t(L("Ankündigen", "Announce")), value: true, kind: "gold" },
        { label: t(L("Zurück", "Back")), value: false },
      ],
    }).then((yes) => {
      if (!yes) return;
      W.busy = true;
      ctx
        .invoke("announce", byOrganizer ? { cfg: W.cfg, organizer: W.organizer || "" } : { cfg: W.cfg })
        .then((r) => {
          if (r && r.ok) {
            ui.toast(byOrganizer ? t(L("Eingetragen: die Einladungen sind raus", "Added: the invitations are out")) : t(L("Angekündigt: die Einladungen sind raus", "Announced: the invitations are out")));
            open(r.id);
          } else W.msg = (r && r.text) || t(L("Das ging nicht.", "That did not work."));
        })
        .finally(() => {
          W.busy = false;
          ui.refresh();
        });
    });
  }

  /** what is picked so far; each line jumps to its step */
  function picksBlock() {
    const c = W.cfg;
    const pv = W.pv;
    const p = W.setup && W.setup.presets[c.preset];
    const tpl = W.from === "random" ? t(L("Zufällig", "Random")) : p ? t(p.name) : "–";
    const rows = [
      [0, L("Vorlage", "Template"), tpl],
      [1, L("Teilnehmer", "Field"), `${c.size} × ${c.teamSize}v${c.teamSize}${c.nations ? ` · ${t(L("Nationen", "nations"))}` : ""}`],
      [2, L("Format", "Format"), stagesText(c)],
      [4, L("Termin", "Dates"), pv && pv.startDate ? `${shortDate(pv.startDate)} – ${shortDate(pv.endDate)}` : shortDate(c.startDate) || "–"],
      [5, L("Austragung", "Where"), c.lan ? `LAN · ${t((VENUE[c.venue] || VENUE.hall)[0])}` : t(L("Online", "Online"))],
      [6, L("Preisgeld", "Prize pool"), money(c.prize), "gold"],
    ];
    return [
      h("div", { class: "tour-side-name" }, h("span", { class: "tour-side-h" }, t(L("Dein Turnier", "Your tournament"))), h("b", null, c.name || (pv && pv.name) || t(L("Neues Turnier", "New tournament")))),
      h(
        "div",
        { class: "tour-sum" },
        rows.map(([step, label, value, cls]) =>
          h(
            "button",
            { class: ["tour-sum-row", step === W.step && "cur", cls], "data-focus-key": `tour/sum/${step}`, onclick: () => ((W.step = step), ui.refresh()) },
            h("span", null, t(label)),
            h("b", { class: cls === "gold" ? "num" : null }, value)
          )
        )
      ),
    ];
  }

  function sideSheet() {
    const pv = W.pv;
    if (!pv) return h("div", { class: "tour-side" }, picksBlock(), h("div", { class: "tour-dim" }, t(L("Wird berechnet …", "Calculating …"))));
    const eco = pv.eco;
    return h(
      "div",
      { class: "tour-side" },
      picksBlock(),
      h("div", { class: "tour-side-h" }, t(L("Budget live", "Live budget"))),
      h("div", { class: "tour-side-row" }, h("span", null, t(L("Kosten", "Costs"))), h("b", { class: "num" }, money(eco.cost))),
      h("div", { class: "tour-side-row" }, h("span", null, t(L("Einnahmen", "Income"))), h("b", { class: "num" }, `${money(eco.incomeLow)} – ${money(eco.incomeHigh)}`)),
      h("div", { class: ["tour-side-row", "big", eco.netExp >= 0 ? "pos" : "neg"] }, h("span", null, t(L("Erwartet", "Expected"))), h("b", { class: "num" }, signed(eco.netExp))),
      pickedHost() ? h("div", { class: "tour-side-row" }, h("span", null, t(L("Gastgeber", "Host"))), h("b", null, pickedHost().name)) : null,
      pickedHost() ? h("div", { class: "tour-side-row" }, h("span", null, t(L("Chance", "Chance"))), h("b", null, pickedHost().bandText)) : null,
      pickedHost() ? h("div", { class: "tour-side-row pos" }, h("span", null, t(L("Du zahlst", "You pay"))), h("b", { class: "num" }, money(0))) : null,
      pickedHost() ? null : h("div", { class: "tour-side-row" }, h("span", null, t(L("Anzahlung", "Deposit"))), h("b", { class: "num" }, money(eco.deposit))),
      // the balance itself is in the top bar; here only when it is too small for the deposit
      pickedHost() || pv.funds >= eco.deposit ? null : h("div", { class: "tour-side-row neg" }, h("span", null, t(L("Verfügbar (zu wenig)", "Available (not enough)"))), h("b", { class: "num" }, money(pv.funds))),
      h("div", { class: "tour-side-row" }, h("span", null, t(L("Zuschauer", "Viewers"))), h("b", { class: "num" }, `Ø ${ctx.ui.number(eco.viewers)}`)),
      pv.errors.length
        ? h("div", { class: "tour-side-errs" }, pv.errors.map((e) => h("div", { class: "tour-clash bad" }, e.text)))
        : pickedHost()
          ? askBlock(pickedHost())
            ? h("div", { class: "tour-clash bad" }, askBlock(pickedHost()))
            : h("div", { class: "tour-clash ok" }, t(L("Bereit zum Anfragen.", "Ready to ask.")))
          : h("div", { class: "tour-clash ok" }, t(L("Bereit zum Ankündigen.", "Ready to announce.")))
    );
  }

  function renderWizard(el, api) {
    const st = W.setup;
    const ready = !(W.loading || !st);
    const info = STEP_INFO[W.step] || STEP_INFO[0];
    // the step in the core head: where we are as the kicker, the question as the title, one line under it
    const head = pageHead(api, {
      kicker: ready ? t(L("Turnier hosten · Schritt {n} von {m}", "Host a tournament · Step {n} of {m}"), { n: W.step + 1, m: STEPS.length }) : t(L("Turnier hosten", "Host a tournament")),
      title: ready ? t(info[0]) : t(L("Neues Turnier", "New tournament")),
      sub: ready ? t(info[1]) : null,
      action: headBtn(t(L("Abbrechen", "Cancel")), () => ((mode = "list"), ui.refresh()), "tour/wiz/close", "back"),
    });
    if (!ready) return el.append(h("div", { class: "tour-page tour-wizard" }, head, h("div", { class: "tour-dim" }, t(L("Wird geladen …", "Loading …")))));
    const steps = h(
      "div",
      { class: "tour-steps" },
      STEPS.map((s, i) =>
        h(
          "button",
          { class: ["tour-stepbtn", i === W.step && "active", i < W.step && "done"], "data-focus-key": `tour/step/${i}`, disabled: !W.cfg && i > 0, onclick: () => ((W.step = i), ui.refresh()) },
          h("span", { class: "tour-stepbtn-n num" }, String(i + 1)),
          h("span", { class: "tour-stepbtn-l" }, t(s))
        )
      )
    );
    const first = !W.cfg || W.step === 0;
    const body = first ? stepPreset() : [stepPreset, stepField, stepFormat, stepSeries, stepDates, stepVenue, stepPrize, stepBudget][W.step]();
    const last = W.step === STEPS.length - 1;
    car.go = first ? btn([h("span", { class: "tour-go-l" }, carGoLabel()), icon("chevron", 16)], carGo, { kind: "secondary", key: "tour/wiz/next", disabled: carGoOff() }) : null;
    const foot = h(
      "div",
      { class: ["tour-foot", first && "first"] },
      first ? carIndicator() : btn([icon("back", 16), t(L("Zurück", "Back"))], () => ((W.step -= 1), ui.refresh()), { key: "tour/wiz/back" }),
      W.msg ? h("div", { class: "tour-clash bad" }, W.msg) : null,
      first
        ? car.go
        : last
          ? pickedHost()
            ? btn(W.busy ? t(L("Einen Moment …", "One moment …")) : t(L("Anfrage senden", "Send request")), askHost, { kind: "gold", key: "tour/wiz/go", disabled: W.busy || !W.pv || W.pv.errors.length > 0 || !!askBlock(pickedHost()) })
            : btn(W.busy ? t(L("Einen Moment …", "One moment …")) : W.host === "organizer" ? t(L("Eintragen", "Add")) : t(L("Ankündigen", "Announce")), announce, { kind: "gold", key: "tour/wiz/go", disabled: W.busy || !W.pv || W.pv.errors.length > 0 || (W.host === "organizer" && !!W.pv.organized && W.pv.organized.used >= W.pv.organized.max) })
          : btn([t(L("Weiter", "Next")), icon("chevron", 16)], () => ((W.step += 1), ui.refresh()), { kind: "secondary", key: "tour/wiz/next", disabled: !W.cfg })
    );
    const side = !first && W.cfg ? sideSheet() : null;
    el.append(
      h(
        "div",
        { class: "tour-page tour-wizard" },
        head,
        steps,
        h("div", { class: ["tour-wiz", side && "with-side"] }, h("div", { class: "tour-wiz-main" }, body, foot, first ? savedTemplates() : null), side)
      )
    );
  }

  // ------------------------------------------------------------------ one tournament

  function slotCard(s, d) {
    const side = (id, idx) => {
      const won = s.winner != null && s.winner === id;
      const score = s.score ? s.score[idx] : null;
      const known = id != null && id > 0;
      return h(
        "div",
        { class: ["tour-side-t", won && "win", s.winner != null && !won && "lose", known && mine(id) && "me", !known && "tbd"] },
        known ? crest(id) : h("span", { class: "tour-crest blank" }),
        h("span", { class: "tour-nm" }, known ? teamName(id) : s.bye && id === -1 ? t(L("Freilos", "Bye")) : t(L("offen", "TBD"))),
        h("b", { class: "tour-score num" }, score != null && !s.bye ? String(score) : "–")
      );
    };
    const meta = [s.stage && SLOT_STAGE[s.stage] ? t(SLOT_STAGE[s.stage]) : null, `Bo${s.bestOf}`, s.winner == null && s.day != null ? shortDate(addDays(d.startDate, s.day)) : null, s.skipped ? t(L("nicht nötig", "not needed")) : null].filter(Boolean).join(" · ");
    return h("div", { class: ["tour-match", (mine(s.a) || mine(s.b)) && "mine", s.skipped && "skipped"] }, side(s.a, 0), side(s.b, 1), h("div", { class: "tour-meta" }, meta));
  }

  function table(rows) {
    return h(
      "div",
      { class: "tour-table" },
      h("div", { class: "tour-tr head" }, h("span", null, "#"), h("span", null, t(L("Team", "Team"))), h("span", { class: "v" }, t(L("Serien", "Series"))), h("span", { class: "v" }, t(L("Spiele", "Games"))), h("span", { class: "v" }, "")),
      rows.map((r, i) =>
        h(
          "div",
          { class: ["tour-tr", mine(r.teamId) && "me", r.status === "out" && "out"] },
          h("span", { class: "num" }, String(i + 1)),
          h("span", { class: "club" }, crest(r.teamId), h("span", { class: "tour-nm" }, teamName(r.teamId))),
          h("span", { class: "v num" }, `${r.w}-${r.l}`),
          h("span", { class: "v num" }, `${r.gw}-${r.gl}`),
          h("span", { class: "v" }, r.status === "q" || /^q\d/.test(r.status || "") ? chip(t(L("weiter", "through")), "ok") : r.status === "out" ? chip(t(L("raus", "out")), "bad") : "")
        )
      )
    );
  }

  function columns(slots, keyOf, labelOf, d) {
    const keys = [...new Set(slots.map(keyOf))].sort((a, b) => a - b);
    return h(
      "div",
      { class: "tour-bracket", style: { "--tour-cols": String(Math.max(1, keys.length)) } },
      keys.map((k) => h("div", { class: "tour-bcol" }, h("div", { class: "tour-col-h" }, labelOf(k)), h("div", { class: "tour-bcol-in" }, slots.filter((s) => keyOf(s) === k).map((s) => slotCard(s, d)))))
    );
  }

  function stageView(st, d) {
    const title = h("div", { class: "tour-stage-title" }, h("b", null, t(STAGE_KEY[st.key] || L(st.key, st.key))), h("span", { class: "tour-dim" }, `${t(STAGE_TYPE[st.type] || L(st.type, st.type))}${st.from != null ? " · " + shortDate(addDays(d.startDate, st.from)) + (st.to > st.from ? " – " + shortDate(addDays(d.startDate, st.to)) : "") : ""}`), st.status === "done" ? chip(t(L("beendet", "finished"))) : st.drawn ? chip(t(L("läuft", "live")), "ok") : chip(t(L("noch nicht ausgelost", "not drawn yet"))));
    if (!st.drawn) return h("div", { class: "tour-stagebox" }, title, previewOf(st));
    const slots = st.slots.filter((s) => !(s.bye && (s.a == null || s.a < 0 || s.b == null || s.b < 0) && st.type !== "swiss"));
    let body;
    if (st.type === "rr" || st.type === "gsl") {
      body = h(
        "div",
        { class: "tour-groups" },
        st.groups.map((g) =>
          h(
            "div",
            { class: "tour-group" },
            h("div", { class: "tour-group-h" }, h("b", null, g.letter ? t(L("Gruppe {g}", "Group {g}"), { g: g.letter }) : t(L("Tabelle", "Table")))),
            table(g.table),
            columns(
              slots.filter((s) => s.id.indexOf(g.prefix + "-") === 0),
              (s) => s.wave || 0,
              (k) => t(L("Runde {r}", "Round {r}"), { r: k + 1 }),
              d
            )
          )
        )
      );
    } else if (st.type === "ladder") {
      // a staircase: every series one step higher, the final at the top right
      const n = slots.length;
      body = h(
        "div",
        { class: "tour-stairs", style: { "--tour-cols": String(n) } },
        slots.map((s, i) => {
          const el = slotCard(s, d);
          el.style.gridColumn = String(i + 1);
          el.style.gridRow = `${n - i} / span 3`;
          return el;
        })
      );
    } else if (st.type === "lives") {
      const rows = st.groups[0] ? st.groups[0].table : [];
      // more than eight: the table in two halves next to each other
      const half = rows.length > 8 ? Math.ceil(rows.length / 2) : rows.length;
      const part = (from) =>
        h(
          "div",
          { class: "tour-table" },
          rows.slice(from, from + half).map((r, k) => {
            const i = from + k;
            return (
            h(
              "div",
              { class: ["tour-tr", mine(r.teamId) && "me", !r.left && "out"] },
              h("span", { class: "num" }, String(i + 1)),
              h("span", { class: "club" }, crest(r.teamId), h("span", { class: "tour-nm" }, teamName(r.teamId))),
              h("span", { class: "v num" }, `${r.w}-${r.l}`),
              h("span", { class: "v num" }, `${r.gw}-${r.gl}`),
              h("span", { class: "v tour-lives", title: t(L("{n} Leben", "{n} lives"), { n: r.left }) }, "♥".repeat(r.left), h("i", null, "♥".repeat(Math.max(0, (st.lives || 2) - r.left))))
            )
            );
          })
        );
      body = h(
        "div",
        { class: "tour-swiss" },
        h("div", { class: "tour-groups" }, part(0), half < rows.length ? part(half) : null),
        columns(slots, (s) => s.round || 0, (k) => t(L("Runde {r}", "Round {r}"), { r: k + 1 }), d)
      );
    } else if (st.type === "clash") {
      const pts = st.clash || [0, 0];
      const camp = (i) => (d.camps && d.camps[i] ? d.camps[i].label : "");
      const rows = st.groups[0] ? st.groups[0].table : [];
      body = h(
        "div",
        { class: "tour-swiss" },
        h("div", { class: "tour-camps" }, h("b", { class: pts[0] > pts[1] && "win" }, camp(0)), h("span", { class: "tour-camp-pts" }, String(pts[0]), h("i", null, ":"), String(pts[1])), h("b", { class: pts[1] > pts[0] && "win" }, camp(1))),
        h("div", { class: "tour-groups" }, [0, 1].map((i) => h("div", { class: "tour-group" }, table(rows.filter((r) => r.camp === i))))),
        columns(slots.filter((s) => !(s.stage === "final" && (s.skipped || s.a == null))), (s) => s.round || 0, (k) => (k === rows.length / 2 ? t(L("Entscheidung", "Decider")) : t(L("Runde {r}", "Round {r}"), { r: k + 1 })), d)
      );
    } else if (st.type === "swiss") {
      body = h("div", { class: "tour-swiss" }, st.groups[0] ? table(st.groups[0].table) : null, columns(slots, (s) => s.round || 0, (k) => t(L("Runde {r}", "Round {r}"), { r: k + 1 }), d));
    } else if (st.type === "de") {
      const up = slots.filter((s) => s.bracket === "upper");
      const low = slots.filter((s) => s.bracket === "lower");
      const fin = slots.filter((s) => !s.bracket);
      body = h(
        "div",
        { class: "tour-de" },
        h("div", { class: "tour-sub-t" }, t(L("Upper Bracket", "Upper bracket"))),
        columns(up, (s) => s.wave || 0, (k) => t(L("Runde {r}", "Round {r}"), { r: k / 2 + 1 }), d),
        h("div", { class: "tour-sub-t" }, t(L("Lower Bracket", "Lower bracket"))),
        columns(low, (s) => s.wave || 0, (k) => t(L("Runde {r}", "Round {r}"), { r: Math.ceil(k / 2) }), d),
        h("div", { class: "tour-sub-t" }, t(L("Grand Final", "Grand final"))),
        h("div", { class: "tour-finals" }, fin.map((s) => slotCard(s, d)))
      );
    } else {
      const main = slots.filter((s) => s.stage !== "third");
      const third = slots.filter((s) => s.stage === "third");
      body = h("div", null, columns(main, (s) => s.wave != null ? s.wave : s.round || 0, (k) => {
        const any = main.find((s) => (s.wave != null ? s.wave : s.round || 0) === k);
        return any && SLOT_STAGE[any.stage] ? t(SLOT_STAGE[any.stage]) : t(L("Runde {r}", "Round {r}"), { r: k + 1 });
      }, d), third.length ? h("div", { class: "tour-finals" }, h("div", { class: "tour-sub-t" }, t(SLOT_STAGE.third)), third.map((s) => slotCard(s, d))) : null);
    }
    return h("div", { class: "tour-stagebox" }, title, body);
  }

  /** a stage before its draw: how it will run (Swiss by records, the knockout tree with seeds, the groups) */
  function previewOf(st) {
    const p = st.preview;
    if (!p) return null;
    const note = h("div", { class: "tour-dim tour-pv-note" }, t(L("Vorschau: ausgelost wird, wenn die Phase beginnt.", "Preview: the draw happens when the stage starts.")));
    const side = (x) =>
      h(
        "div",
        { class: ["tour-side-t", "tbd", x.bye && "bye"] },
        h("span", { class: "tour-crest blank" }),
        h(
          "span",
          { class: "tour-nm" },
          x.seed != null
            ? t(L("Setzplatz {n}", "Seed {n}"), { n: x.seed })
            : x.win
              ? t(L("Sieger {r} {m}", "Winner {r} {m}"), { r: t(SLOT_STAGE[p.names[x.win[0]]] || L("Runde", "Round")), m: x.win[1] + 1 })
              : t(L("Freilos", "Bye"))
        ),
        h("b", { class: "tour-score num" }, "–")
      );
    const tree = (rounds, names) =>
      h(
        "div",
        { class: "tour-bracket", style: { "--tour-cols": String(rounds.length) } },
        rounds.map((r, i) =>
          h("div", { class: "tour-bcol" }, h("div", { class: "tour-col-h" }, t(SLOT_STAGE[names[i]] || L("Runde {r}", "Round {r}"), { r: i + 1 })), h("div", { class: "tour-bcol-in" }, r.map((m) => h("div", { class: "tour-match pv" }, side(m.a), side(m.b)))))
        )
      );
    let body;
    if (p.kind === "swiss") {
      body = h(
        "div",
        { class: "tour-bracket", style: { "--tour-cols": String(p.rounds.length) } },
        p.rounds.map((r, i) =>
          h(
            "div",
            { class: "tour-bcol" },
            h("div", { class: "tour-col-h" }, t(L("Runde {r}", "Round {r}"), { r: i + 1 })),
            h(
              "div",
              { class: "tour-bcol-in" },
              r.buckets.map((b) => h("div", { class: "tour-pv-rec" }, h("b", { class: "num" }, `${b.w}-${b.l}`), h("span", { class: "tour-dim" }, t(L("{n} Serien", "{n} series"), { n: b.matches })))),
              r.through.map((x) => h("div", { class: "tour-pv-rec ok" }, h("b", { class: "num" }, `${x.w}-${x.l}`), h("span", null, t(L("{n} weiter", "{n} through"), { n: x.n })))),
              r.out.map((x) => h("div", { class: "tour-pv-rec bad" }, h("b", { class: "num" }, `${x.w}-${x.l}`), h("span", null, t(L("{n} raus", "{n} out"), { n: x.n }))))
            )
          )
        )
      );
    } else if (p.kind === "tree") {
      body = h(
        "div",
        null,
        tree(p.rounds, p.names),
        p.third ? h("div", { class: "tour-finals" }, h("div", { class: "tour-sub-t" }, t(SLOT_STAGE.third)), h("div", { class: "tour-dim" }, t(L("Die beiden Verlierer der Halbfinals", "The two semi-final losers")))) : null
      );
    } else if (p.kind === "ladder") {
      const n = p.matches.length;
      body = h(
        "div",
        { class: "tour-stairs", style: { "--tour-cols": String(n) } },
        p.matches.map((m, i) => {
          const b = m.b.win != null ? h("div", { class: "tour-side-t tbd" }, h("span", { class: "tour-crest blank" }), h("span", { class: "tour-nm" }, t(L("Sieger davor", "Winner before"))), h("b", { class: "tour-score num" }, "–")) : side(m.b);
          const el = h("div", { class: "tour-match pv" }, side(m.a), b);
          el.style.gridColumn = String(i + 1);
          el.style.gridRow = `${n - i} / span 3`;
          return el;
        })
      );
    } else if (p.kind === "lives") {
      body = h("div", { class: "tour-dim" }, t(L("{n} Teams, {l} Leben. Etwa {r} Runden, bis nur noch eines steht.", "{n} teams, {l} lives. About {r} rounds until only one is left."), { n: p.n, l: p.lives, r: p.rounds }));
    } else if (p.kind === "clash") {
      body = h("div", { class: "tour-dim" }, t(L("{k} gegen {k} Clubs, {p} Serien, {p} Punkte. Bei Gleichstand spielen die Besten beider Seiten die Entscheidung.", "{k} against {k} clubs, {p} series, {p} points. If it is level, the best of both sides play the decider."), { k: p.k, p: p.points }));
    } else if (p.kind === "de") {
      body = h(
        "div",
        { class: "tour-de" },
        h("div", { class: "tour-sub-t" }, t(L("Upper Bracket", "Upper bracket"))),
        tree(p.rounds, p.names),
        h("div", { class: "tour-sub-t" }, t(L("Lower Bracket", "Lower bracket"))),
        h(
          "div",
          { class: "tour-bracket", style: { "--tour-cols": String(p.lower.length) } },
          p.lower.map((r, i) =>
            h(
              "div",
              { class: "tour-bcol" },
              h("div", { class: "tour-col-h" }, t(L("Runde {r}", "Round {r}"), { r: i + 1 })),
              h("div", { class: "tour-bcol-in" }, h("div", { class: "tour-pv-rec" }, h("b", { class: "num" }, String(r.matches)), h("span", { class: "tour-dim" }, r.drop ? t(L("Serien, mit den Verlierern oben", "series, with the upper losers")) : t(L("Serien", "series")))))
            )
          )
        ),
        h("div", { class: "tour-sub-t" }, t(L("Grand Final", "Grand final"))),
        h("div", { class: "tour-dim" }, p.reset ? t(L("Sieger Upper gegen Sieger Lower, mit Bracket-Reset", "Upper winner against lower winner, with a bracket reset")) : t(L("Sieger Upper gegen Sieger Lower", "Upper winner against lower winner")))
      );
    } else {
      body = h(
        "div",
        { class: "tour-groups" },
        p.groups.map((g) =>
          h(
            "div",
            { class: "tour-group" },
            h("div", { class: "tour-group-h" }, h("b", null, t(L("Gruppe {g}", "Group {g}"), { g: g.letter }))),
            h("div", { class: "tour-dim" }, p.advance ? t(L("{n} Teams, die besten {a} weiter", "{n} teams, the best {a} go through"), { n: g.n, a: p.advance }) : t(L("{n} Teams", "{n} teams"), { n: g.n }))
          )
        )
      );
    }
    return h("div", { class: "tour-pv" }, note, body);
  }

  function nextOwnMatch(d) {
    const own = career() && career().userTeamId;
    for (const st of d.stages) for (const s of st.slots) if (s.winner == null && (s.a === own || s.b === own) && s.a > 0 && s.b > 0) return s;
    return null;
  }

  function overview(d) {
    const c = d.card;
    const cfg = d.cfg;
    const out = [];
    out.push(
      h(
        "div",
        { class: "tour-facts" },
        fact(t(L("Termin", "Dates")), `${shortDate(d.startDate)} – ${shortDate(d.endDate)}`),
        fact(t(L("Feld", "Field")), `${c.size} × ${cfg.teamSize}v${cfg.teamSize}`),
        fact(t(L("Format", "Format")), cfg.format.type === "groups" && cfg.format.playoff === "ladder" ? t(L("Gruppen + Gauntlet", "Groups + gauntlet")) : t(FORMAT[cfg.format.type] || FORMAT.se)),
        fact(t(L("Austragung", "Where")), cfg.lan ? `LAN · ${t(VENUE[cfg.venue][0])}` : t(L("Online", "Online"))),
        fact(t(L("Preisgeld", "Prize pool")), money(cfg.prize)),
        fact(t(L("Gastgeber", "Host")), d.funder ? d.funder.name : d.host.name),
        d.funder && d.funder.fee ? fact(t(L("Deine Gage", "Your fee")), money(d.funder.fee)) : null
      )
    );
    if (d.internal) out.push(h("div", { class: "tour-note" }, cfg.nations ? t(L("Die Spiele der Nationalteams werden simuliert.", "The national teams' matches are simulated.")) : t(L("{n}v{n} wird simuliert: Resultate kommen per Mail.", "{n}v{n} is simulated: results come by mail."), { n: cfg.teamSize })));
    const won = d.camps && d.result && d.result.camp != null ? d.result.camp : null;
    if (won != null && d.camps[won]) {
      // a clash of two regions: a side won on points, there was no final between two clubs
      out.push(
        section(
          t(L("Sieger", "Champion")),
          h("div", { class: "tour-champ" }, h("b", null, d.camps[won].label), h("span", { class: "tour-dim" }, `${d.result.score} · ${d.camps[1 - won].label}`)),
          d.result.own ? h("div", { class: "tour-dim" }, t(L("Dein Team: {p}, {m}", "Your team: {p}, {m}"), { p: place(d.result.own.place > 1 ? 2 : 1), m: money(d.result.own.prize) })) : null
        )
      );
    } else if (d.result && d.result.champion != null) {
      out.push(
        section(
          t(L("Sieger", "Champion")),
          h("div", { class: "tour-champ" }, crest(d.result.champion), h("b", null, teamName(d.result.champion)), h("span", { class: "tour-dim" }, d.result.score ? t(L("{s} im Final gegen {r}", "{s} in the final against {r}"), { s: d.result.score, r: teamName(d.result.runnerUp) }) : "")),
          d.result.own ? h("div", { class: "tour-dim" }, t(L("Dein Team: {p}, {m}", "Your team: {p}, {m}"), { p: place(d.result.own.place), m: money(d.mixed ? Math.floor(d.result.own.prize / Math.max(1, d.mixed.size)) : d.result.own.prize) })) : null,
          d.result.flop ? h("div", { class: "tour-clash bad" }, t(L("Das Turnier gilt als Flop: das kostet Ansehen.", "The tournament counts as a flop: that costs reputation."))) : null
        )
      );
    }
    if (d.cancelled) out.push(h("div", { class: "tour-clash bad" }, t(L("Abgesagt am {d}. Zurück: {m}.", "Cancelled on {d}. Refunded: {m}."), { d: shortDate(d.cancelled.date), m: money(d.cancelled.refund || 0) })));
    const next = c.status === "running" ? nextOwnMatch(d) : null;
    if (next) out.push(section(t(L("Dein nächstes Spiel", "Your next match")), h("div", { class: "tour-next" }, slotCard(next, d))));
    if (c.ai && c.status === "announced" && d.invites.find((r) => r.userInvite && r.status === "pending")) {
      out.push(
        section(
          t(L("Einladung an dein Team", "Invitation to your team")),
          h("div", { class: "tour-dim" }, t(cfg.lan ? L("{h} lädt dich ein. Preisgeld {p}, ab {d}, LAN.", "{h} invites you. Prize pool {p}, from {d}, LAN.") : L("{h} lädt dich ein. Preisgeld {p}, ab {d}, online.", "{h} invites you. Prize pool {p}, from {d}, online."), { h: d.host.name, p: money(cfg.prize), d: shortDate(d.startDate) })),
          h("div", { class: "tour-row" }, btn(t(L("Zusagen", "Accept")), () => answerInvite(true), { kind: "gold", key: "tour/inv/yes" }), btn(t(L("Absagen", "Decline")), () => answerInvite(false), { key: "tour/inv/no" }))
        )
      );
    }
    if (!c.ai && c.status === "announced" && !d.budget) {
      // an organizer's event: nothing to pay, it can only come off the calendar
      out.push(
        section(
          t(L("Bis zum Start", "Until the start")),
          h("div", { class: "tour-facts" }, fact(t(L("Zusagen", "Accepted")), `${c.accepted} / ${c.planned}`), fact(t(L("Antworten offen", "Answers open")), String(c.pending))),
          h("div", { class: "tour-row" }, btn(t(L("Aus dem Kalender nehmen", "Take it off the calendar")), () => cancelTour(d), { key: "tour/cancel" }), h("span", { class: "tour-dim" }, t(L("Kostet dich nichts.", "Costs you nothing."))))
        )
      );
    } else if (!c.ai && c.status === "announced") {
      const b = d.budget;
      out.push(
        section(
          t(L("Bis zum Start", "Until the start")),
          h(
            "div",
            { class: "tour-facts" },
            fact(t(L("Zusagen", "Accepted")), `${c.accepted} / ${c.planned}`),
            fact(t(L("Antworten offen", "Answers open")), String(c.pending)),
            fact(t(L("Sponsoren zugesagt", "Sponsors signed")), money(d.sponsors.filter((s) => s.status === "accepted").reduce((a, s) => a + s.amount, 0))),
            fact(b.startPayment >= 0 ? t(L("Am ersten Tag erhältst du", "On the first day you get")) : t(L("Am ersten Tag zahlst du", "On the first day you pay")), money(Math.abs(b.startPayment)))
          ),
          h("div", { class: "tour-row" }, btn(t(L("Turnier absagen", "Cancel the tournament")), () => cancelTour(d), { key: "tour/cancel" }), h("span", { class: "tour-dim" }, t(L("Zurück kämen jetzt {m}.", "Refund right now: {m}."), { m: money(b.refundNow) })))
        )
      );
    }
    return out;
  }

  function answerInvite(yes) {
    ctx.invoke("invite", { id: openId, yes }).then((r) => {
      ui.toast(yes ? t(L("Zugesagt", "Accepted")) : t(L("Abgesagt", "Declined")));
      // a captain's yes starts the draft
      if (r && r.draft) sub = "teams";
      loadDetail();
    });
  }
  function cancelTour(d) {
    ui.choice({
      kicker: d.card.name,
      title: d.budget ? t(L("Turnier absagen?", "Cancel the tournament?")) : t(L("Aus dem Kalender nehmen?", "Take it off the calendar?")),
      text: d.budget ? t(L("Zurück kommen {m}. Eingeladene Teams und Fans nehmen es dir übel.", "{m} comes back. Invited teams and fans will hold it against you."), { m: money(d.budget.refundNow) }) : t(L("Das Turnier fällt aus. Es kostet dich nichts.", "The tournament is off. It costs you nothing.")),
      options: [
        { label: t(L("Absagen", "Cancel it")), value: true, kind: "danger" },
        { label: t(L("Weiter planen", "Keep planning")), value: false },
      ],
    }).then((yes) => {
      if (!yes) return;
      ctx.invoke("cancel", { id: d.id }).then(() => loadDetail());
    });
  }
  function answerSponsor(sid, yes) {
    ctx.invoke("sponsor", { id: openId, sponsor: sid, yes }).then(() => loadDetail());
  }

  const INV_STATUS = {
    accepted: [L("zugesagt", "accepted"), "ok"],
    declined: [L("abgesagt", "declined"), "bad"],
    pending: [L("offen", "open"), "warn"],
    late: [L("keine Antwort", "no answer"), ""],
  };
  const WHY = { own: L("dein Team", "your team"), first: L("eingeladen", "invited"), replacement: L("Ersatz", "replacement"), user: L("dein Team", "your team") };
  function fieldTab(d) {
    return h(
      "div",
      { class: "tour-list" },
      d.invites.map((r) => {
        const s = INV_STATUS[r.status] || [L(r.status, r.status), ""];
        const n = d.names[r.teamId] || { name: "?" };
        return h(
          "div",
          { class: ["tour-li", mine(r.teamId) && "me"] },
          h("span", { class: "tour-li-name" }, crest(r.teamId), " ", n.name),
          h("span", { class: "tour-dim" }, [n.rank ? `#${n.rank}` : null, String(n.region || "").toUpperCase(), t(WHY[r.why] || L(r.why, r.why))].filter(Boolean).join(" · ")),
          h("span", { class: "tour-dim" }, r.status === "pending" ? t(L("Antwort bis {d}", "Answer by {d}"), { d: shortDate(r.answerOn) }) : r.chance != null ? t(L("Chance war {p}", "Chance was {p}"), { p: pct(r.chance) }) : ""),
          chip(t(s[0]), s[1])
        );
      })
    );
  }
  const TIER = { title: L("Titelsponsor", "Title sponsor"), main: L("Hauptpartner", "Main partner"), partner: L("Partner", "Partner"), supplier: L("Ausrüster", "Supplier") };
  const SP_STATUS = { future: [L("kommt noch", "still to come"), ""], offered: [L("Angebot offen", "offer open"), "warn"], accepted: [L("unterschrieben", "signed"), "ok"], declined: [L("abgelehnt", "declined"), "bad"], expired: [L("verfallen", "expired"), ""] };
  function sponsorTab(d) {
    if (!d.sponsors.length) return h("div", { class: "tour-dim" }, t(L("Keine Sponsoren.", "No sponsors.")));
    return h(
      "div",
      { class: "tour-list" },
      d.sponsors.map((s) => {
        const st = SP_STATUS[s.status] || [L(s.status, s.status), ""];
        return h(
          "div",
          { class: "tour-li" },
          h("span", { class: "tour-li-name" }, s.status === "future" ? t(L("Noch unbekannt", "Not known yet")) : s.name),
          h("span", { class: "tour-dim" }, t(TIER[s.tier] || L(s.tier, s.tier))),
          h("b", { class: "tour-money" }, s.status === "future" ? "?" : money(s.amount)),
          s.status === "offered"
            ? h("span", { class: "tour-row" }, btn(t(L("Annehmen", "Accept")), () => answerSponsor(s.id, true), { small: true, key: `tour/sp/${s.id}/y` }), btn(t(L("Ablehnen", "Decline")), () => answerSponsor(s.id, false), { small: true, key: `tour/sp/${s.id}/n` }), h("span", { class: "tour-dim" }, t(L("bis {d}", "until {d}"), { d: shortDate(s.until) })))
            : chip(t(st[0]), st[1])
        );
      })
    );
  }
  function moneyTab(d) {
    const b = d.budget;
    if (!b) return h("div", { class: "tour-dim" }, d.funder && d.funder.kind === "organizer" ? t(L("{h} trägt Kosten und Einnahmen. Für dich zählt nur das Preisgeld deines Platzes.", "{h} carries the costs and the income. For you only your place's prize money counts."), { h: d.funder.name }) : t(L("Ein Turnier einer anderen Org.", "Another org's tournament.")));
    return h(
      "div",
      null,
      section(
        t(L("Abrechnung", "Money sheet")),
        h(
          "div",
          { class: "tour-list" },
          b.lines.map((l) => h("div", { class: "tour-li" }, h("span", { class: "tour-dim" }, shortDate(l.date)), h("span", { class: "tour-li-name" }, t((LINE[l.key] || [L(l.key, l.key)])[0])), h("b", { class: ["num", l.amount >= 0 ? "pos" : "neg"] }, signed(l.amount)))),
          b.net != null ? h("div", { class: "tour-li total" }, h("span"), h("b", null, t(L("Ergebnis", "Result"))), h("b", { class: ["num", b.net >= 0 ? "pos" : "neg"] }, signed(b.net))) : null,
          b.ownPrize ? h("div", { class: "tour-li" }, h("span"), h("span", { class: "tour-li-name" }, t(L("Preisgeld deines Teams (an den Club)", "Your team's prize money (to the club)"))), h("b", { class: "num pos" }, signed(b.ownPrize))) : null
        )
      ),
      section(t(L("Prognose beim Ankündigen", "Forecast when announced")), ecoSheet(b.forecast))
    );
  }
  function prizeTab(d) {
    if (d.placings && d.placings.length) {
      return h(
        "div",
        { class: "tour-list" },
        d.placings.map((p) => h("div", { class: ["tour-li", mine(p.teamId) && "me"] }, h("span", { class: "num" }, place(p.place)), h("span", { class: "tour-li-name" }, crest(p.teamId), " ", teamName(p.teamId)), h("b", { class: "tour-money" }, p.prize ? money(p.prize) : "–")))
      );
    }
    return prizeRows(d.prizes);
  }

  const backBtn = () => headBtn(t(L("Zurück", "Back")), back, "tour/back", "back");
  function archived(a, api) {
    const s = a.summary;
    return h(
      "div",
      { class: "tour-page" },
      pageHead(api, { kicker: t(L("Archiv", "Archive")), title: s.name, sub: `${shortDate(s.startDate)} – ${shortDate(s.endDate)} · ${s.size} ${t(L("Teams", "teams"))} · ${money(s.prize)}`, action: backBtn() }),
      s.result ? section(t(L("Platzierungen", "Placings")), h("div", { class: "tour-list" }, s.result.placings.map((p) => h("div", { class: ["tour-li", mine(p.teamId) && "me"] }, h("span", { class: "num" }, place(p.place)), h("span", { class: "tour-li-name" }, archName(s, p.teamId)), h("b", { class: "tour-money" }, p.prize ? money(p.prize) : "–"))))) : null,
      s.money ? section(t(L("Abrechnung", "Money sheet")), h("div", { class: "tour-list" }, s.money.lines.map((l) => h("div", { class: "tour-li" }, h("span", { class: "tour-dim" }, shortDate(l.date)), h("span", { class: "tour-li-name" }, t((LINE[l.key] || [L(l.key, l.key)])[0])), h("b", { class: ["num", l.amount >= 0 ? "pos" : "neg"] }, signed(l.amount)))))) : null
    );
  }
  function back() {
    mode = "list";
    openId = null;
    detail = null;
    ui.refresh();
    // opened from the season calendar: back to it
    if (cameFrom) {
      const page = cameFrom;
      cameFrom = null;
      ui.select(page);
    }
  }

  function renderDetail(el, api) {
    const d = detail;
    if (!d) {
      if (!detailBusy) loadDetail();
      return el.append(h("div", { class: "tour-page" }, pageHead(api, { sub: t(L("Wird geladen …", "Loading …")), action: backBtn() })));
    }
    if (d.archived) return el.append(archived(d, api));
    const c = d.card;
    const st = STATUS[c.status] || [L(c.status, c.status), ""];
    const drafting = !!(d.mixed && d.mixed.draft && !d.mixed.draft.done);
    const tabs = [
      ["overview", L("Übersicht", "Overview")],
      d.mixed && seasonUi ? ["teams", drafting ? L("Draft", "Draft") : L("Teams", "Teams")] : null,
      ["bracket", L("Tableau", "Bracket")],
      d.mixed && seasonUi ? null : ["field", L("Teilnehmer", "Field")],
      !c.ai && !c.organized ? ["sponsors", L("Sponsoren", "Sponsors")] : null,
      !c.ai && !c.organized ? ["money", L("Finanzen", "Money")] : null,
      ["prizes", L("Preisgeld", "Prize money")],
    ].filter(Boolean);
    if (sub === "auto" && d.mixed && d.mixed.draft && d.mixed.draft.turn && c.userInvite === "accepted") sub = "teams";
    if (!tabs.find((x) => x[0] === sub)) sub = "overview";
    const body =
      sub === "teams"
        ? seasonUi.teams(d, (next) => {
            if (next) detail = next;
          })
        : sub === "bracket"
        ? d.stages.map((s) => stageView(s, d))
        : sub === "field"
          ? fieldTab(d)
          : sub === "sponsors"
            ? sponsorTab(d)
            : sub === "money"
              ? moneyTab(d)
              : sub === "prizes"
                ? prizeTab(d)
                : overview(d);
    // the tournament in the core head: who runs it, its name, one line of facts; the views as the switch in the
    // middle, Back on the right
    const facts = [t(st[0]), c.status === "running" ? t(L("Tag {d} von {n}", "Day {d} of {n}"), { d: c.day, n: c.days }) : null, `${c.teamSize}v${c.teamSize}`, c.lan ? "LAN" : "Online", money(c.prize)];
    el.append(
      h(
        "div",
        { class: "tour-page" },
        pageHead(api, {
          kicker: c.circuit ? circuitKicker(c.circuit) : c.ai ? t(L("Turnier von {h}", "Tournament by {h}"), { h: c.host }) : c.organized ? t(L("Veranstaltet von {h}", "Run by {h}"), { h: c.funder }) : t(L("Dein Turnier", "Your tournament")),
          title: c.name,
          sub: facts.filter(Boolean).join(" · "),
          center: pills("tour/tab", tabs, sub, (k) => ((sub = k), ui.refresh())),
          action: backBtn(),
        }),
        h("div", { class: "tour-body" }, body)
      )
    );
  }

  // ------------------------------------------------------------------ the season calendar page (season-ui.js)

  const SEASON = ctx.tourSeasonUi || (typeof require === "function" ? require("./season-ui") : null);
  const SEASON_PAGE = "tournaments.season";
  const seasonUi = SEASON
    ? SEASON.createSeason({
        ctx, h, t, L, icon, btn, money, place, shortDate, headBtn, pageHead, emptyState,
        open: (id, tab) => open(id, tab, SEASON_PAGE),
        refresh: () => ui.refresh(),
        signature: () => signature(),
        host: () => {
          ui.select(PAGE);
          startWizard();
        },
      })
    : null;
  // ------------------------------------------------------------------ pages, home card, notes

  ui.addStyle(CSS);

  // the template carousel: left/right (stick, d-pad, arrow keys) go to the previous/next template, never to
  // another button and without scrolling; up and down move on as usual (steps above, "Next" below)
  if (typeof ui.onAction === "function") {
    ui.onAction((action) => {
      if ((action !== "left" && action !== "right") || mode !== "wizard" || ui.page !== PAGE || !car.root || !car.root.isConnected) return false;
      const cur = ctx.focus && ctx.focus.current;
      const key = cur && cur.getAttribute ? String(cur.getAttribute("data-focus-key") || "") : "";
      // on a card, or nothing selected yet (after the mouse): the carousel; anywhere else the normal move
      if (cur && !key.startsWith("tour/preset/")) return false;
      carMove(action === "left" ? -1 : 1);
      return true;
    });
  }

  ui.addTab({
    id: PAGE,
    section: "competitions",
    title: L("Turniere", "Tournaments"),
    pageTitle: L("Turniere", "Tournaments"),
    subtitle: L("Richte dein eigenes Turnier aus oder trag eines ein, das ein Veranstalter bezahlt: Feld, Format, Termin und Preisgeld bestimmst du.", "Host your own tournament or add one an organizer pays for: you set the field, format, dates and prize pool."),
    order: 45,
    visible: () => !!view(),
    render: (el, api) => {
      if (mode === "wizard") return renderWizard(el, api);
      if (mode === "detail") return renderDetail(el, api);
      return renderList(el, api);
    },
  });
  if (seasonUi) {
    ui.addStyle(SEASON.CSS);
    ui.addTab({
      id: SEASON_PAGE,
      section: "competitions",
      title: L("Saisonkalender", "Season calendar"),
      pageTitle: L("Saisonkalender", "Season calendar"),
      subtitle: L("Die ganze Saison auf einen Blick.", "The whole season at a glance."),
      order: 44,
      badge: () => {
        const v = view();
        return (v && v.circuit && v.circuit.waiting) || 0;
      },
      visible: () => !!view(),
      render: (el, api) => seasonUi.render(el, api),
    });
  }

  const liveCard = () => {
    const v = view();
    if (!v) return null;
    return v.list.find((c) => c.status === "running" && (!c.ai || (c.own && c.own.status))) || null;
  };
  if (ui.addHomeCard) {
    ui.addHomeCard({
      id: "tournaments.live",
      order: 30,
      title: L("Turnier", "Tournament"),
      chip: () => {
        const c = liveCard();
        return c ? t(L("Tag {d}/{n}", "Day {d}/{n}"), { d: c.day, n: c.days }) : "";
      },
      visible: () => ctx.settings.get("homeCard") !== false && !!liveCard(),
      render: (el) => {
        const c = liveCard();
        if (!c) return;
        el.append(
          h(
            "div",
            { class: "tour-home" },
            h("b", null, c.name),
            h("div", { class: "tour-dim" }, c.own && c.own.status === "in" ? t(L("Dein Team ist noch dabei.", "Your team is still in.")) : c.own && c.own.status === "out" ? t(L("Dein Team ist ausgeschieden.", "Your team is out.")) : t(L("Du bist Gastgeber.", "You are the host."))),
            btn(t(L("Turnier ansehen", "See the tournament")), () => open(c.id), { small: true, key: "tour/home/open" })
          )
        );
      },
    });
  }

  ctx.on("note", (n) => {
    if (!n) return;
    if (n.kind === "sponsor") ui.notify({ kicker: t(L("Turniere", "Tournaments")), title: t(L("Sponsoring-Angebot: {s}", "Sponsor offer: {s}"), { s: n.name }), text: money(n.amount), action: { label: t(L("Ansehen", "View")), run: () => ((sub = "sponsors"), open(n.tournament), (sub = "sponsors")) } });
    else if (n.kind === "host") {
      const title = n.answer === "yes" ? L("{h} richtet {n} aus", "{h} will host {n}") : n.answer === "counter" ? L("Gegenangebot von {h}", "A counter-offer from {h}") : L("{h} sagt ab", "{h} says no");
      ui.notify({
        kicker: t(L("Turniere", "Tournaments")),
        title: t(title, { h: n.host, n: n.name }),
        text: n.name,
        action: { label: t(L("Ansehen", "View")), run: () => (n.tournament ? open(n.tournament) : ((mode = "list"), ui.select(PAGE), ui.refresh())) },
      });
    } else if (n.kind === "waiting") {
      ui.notify({ kicker: t(L("Saisonkalender", "Season calendar")), title: t(n.draft ? L("Dein Draft wartet: {n}", "Your draft is waiting: {n}") : L("Antwort fehlt: {n}", "Answer needed: {n}"), { n: n.name }), text: t(L("Es geht bald los.", "It starts soon.")), action: { label: t(L("Ansehen", "View")), run: () => open(n.tournament, n.draft ? "teams" : undefined) } });
    } else if (n.kind === "invite") ui.notify({ kicker: t(L("Turniere", "Tournaments")), title: t(L("Einladung: {n}", "Invitation: {n}"), { n: n.name }), text: n.host, action: { label: t(L("Ansehen", "View")), run: () => open(n.tournament) } });
  });

  // redraw when the career moved on (a day, a result, an answer)
  let sig = "";
  const signature = () => {
    const v = view();
    return v ? `${today()}|${v.list.map((c) => `${c.id}${c.status}${c.accepted}${c.offers}${c.day}${c.userInvite || ""}${c.turn ? "t" : ""}`).join(",")}|${(v.asks || []).map((a) => `${a.id}${a.status}`).join(",")}` : "";
  };
  if (ctx.hooks && safe(() => ctx.game.has("render"), false)) {
    safe(() =>
      ctx.hooks.after("hub:render", () => {
        const now = signature();
        if (now === sig) return;
        sig = now;
        if (ui.page === SEASON_PAGE) requestAnimationFrame(() => ui.refresh());
        if (ui.page === PAGE) {
          if (mode === "detail") loadDetail();
          else requestAnimationFrame(() => ui.refresh());
        }
      })
    );
  }

  // ------------------------------------------------------------------ the game's screens

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  safe(() =>
    ctx.hooks.after("hub:compOf", (res, args) => {
      const f = args[0];
      const m = f && f.rlcEvent;
      if (res || !m || m.owner !== "tournaments") return res;
      const where = m.group ? t(L("Gruppe {g}", "Group {g}"), { g: m.group }) : SLOT_STAGE[m.stage] ? t(SLOT_STAGE[m.stage]) : "";
      const size = m.teamSize && m.teamSize < 3 ? ` · ${m.teamSize}v${m.teamSize}` : "";
      // drafted rosters: the clubs only carry the teams, so the line says who really plays
      const sides = m.sides && m.sides[f.homeId] && m.sides[f.awayId] ? ` · ${m.sides[f.homeId]} – ${m.sides[f.awayId]}` : "";
      return { name: (where ? `${m.name} · ${where}` : m.name) + size + sides, kind: "rlc-event" };
    })
  );

  // the game's calendar: our entries when the EWC's calendar does not carry them already (player careers)
  const calOn = () => ctx.settings.get("calendar") !== false && !!view();
  const viaEwc = () => {
    const e = S().rlcCore && S().rlcCore.plugins && S().rlcCore.plugins.ewc;
    return !!(e && Array.isArray(e.calendar) && e.calendar.some((x) => x.owner === "tournaments"));
  };
  safe(() =>
    ctx.hooks.after("hub:calDuels", (list) => {
      if (!calOn() || viaEwc()) return list;
      const extra = (view().calendar || []).map((e) => ({ id: `d:tournaments:${e.id}`, kind: "duel", rlcEvent: Object.assign({ owner: "tournaments" }, e), mode: e.mode || 3, name: e.name, startDate: e.startDate, endDate: e.endDate, stage: e.stage }));
      return (Array.isArray(list) ? list : []).concat(extra);
    })
  );
  safe(() => ctx.hooks.around("hub:calColour", (next, e, ...rest) => (e && e.rlcEvent && e.rlcEvent.owner === "tournaments" ? "var(--gold)" : next(e, ...rest))));
  safe(() =>
    ctx.hooks.around("hub:calDuelHtml", (next, e, day, ...rest) => {
      if (!e || !e.rlcEvent || e.rlcEvent.owner !== "tournaments") return next(e, day, ...rest);
      const ev = e.rlcEvent;
      const sim = safe(() => gameFn("simToButtonHtml")(day, t(L("Bis {d} simulieren", "Sim to {d}"), { d: shortDate(day) })), "");
      const status = { pending: L("Geplant", "Planned"), planned: L("Angekündigt, Feld folgt", "Announced, field to come"), groups: L("Läuft", "Running"), playoffs: L("Playoffs", "Playoffs"), done: L("Beendet", "Finished") }[ev.stage] || L("", "");
      const where = `${ev.mode || 3}v${ev.mode || 3} · ${ev.lan ? (ev.city ? `LAN ${ev.city}` : "LAN") : t(L("Online", "Online"))}`;
      return (
        `<div class="tb-head"><span class="tb-swatch" style="background:var(--gold)"></span>${esc(ev.name)}</div>` +
        `<div class="cb-when">${esc(shortDate(ev.startDate))} &ndash; ${esc(shortDate(ev.endDate))}</div>` +
        sim +
        `<div class="ev-meaning"><div class="ev-meaning-l"><div class="ev-where">${esc(where)}</div><div class="ev-feeds">${esc(t(status))}</div></div></div>` +
        (ev.stage === "planned" ? "" : `<button class="btn primary sm" data-rlc-tour="${esc(ev.id)}">${esc(t(L("Öffnen", "Open")))}</button>`)
      );
    })
  );
  // ------------------------------------------------------------------ the new-career screen: the season calendar

  // one select next to the game's own (series length, difficulty, bots); main.js gives the new career the mode
  let circuitPick = "realistic";
  const CIRCUIT_NOTE = {
    realistic: L("2026 und 2027 wie im echten Rocket League (Kick-Off, ab 2027 die Club Championship), dazu Cups, LANs, Special Events mit gemischten Teams und freie Wochen für eigene Turniere.", "2026 and 2027 like real Rocket League (Kick-Off, the Club Championship from 2027), plus cups, LANs, special events with mixed teams and free weeks for your own tournaments."),
    advanced: L("Wie Realistisch, aber dichter: mehr Cups, Special Events und Midweek-Abende, höhere Preisgelder, eine freie Woche weniger.", "Like Realistic, but denser: more cups, special events and midweek nights, bigger prize pools, one free week less."),
  };
  function circuitField() {
    const opt = (v, label) => `<option value="${v}"${circuitPick === v ? " selected" : ""}>${esc(t(label))}</option>`;
    return (
      '<label class="pre-field">' +
      `<span>${esc(t(L("Saisonkalender", "Season calendar")))}</span>` +
      `<select id="rlc-pre-circuit" class="pre-select" data-focus-key="pre/circuit">${opt("realistic", L("Realistisch", "Realistic"))}${opt("advanced", L("Erweitert", "Advanced"))}</select>` +
      `<div class="pre-note" aria-live="polite">${esc(t(CIRCUIT_NOTE[circuitPick] || CIRCUIT_NOTE.realistic))}</div>` +
      "</label>"
    );
  }
  safe(() =>
    ctx.hooks.after("hub:preStartHtml", (html) => {
      if (typeof html !== "string" || ctx.settings.get("enabled") === false) return html;
      const go = '<button class="btn primary pre-go"';
      const at = html.indexOf(go);
      const end = at > 0 ? html.lastIndexOf("</div>", at) : -1;
      return end > 0 ? html.slice(0, end) + circuitField() + html.slice(end) : html;
    })
  );
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (!el || el.id !== "rlc-pre-circuit") return;
    circuitPick = el.value === "advanced" ? "advanced" : "realistic";
    const note = el.parentElement && el.parentElement.querySelector(".pre-note");
    if (note) note.textContent = t(CIRCUIT_NOTE[circuitPick]);
    ctx.invoke("circuit-pick", { mode: circuitPick }).catch(() => {});
  });
  // the career starts: say the pick once more (main.js forgets it after one new career)
  document.addEventListener(
    "click",
    (e) => {
      if (e.target && e.target.closest && e.target.closest("#app [data-action='pre-start']")) ctx.invoke("circuit-pick", { mode: circuitPick }).catch(() => {});
    },
    true
  );

  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest && e.target.closest("[data-rlc-tour]");
    const id = b && b.getAttribute("data-rlc-tour");
    if (!id) return;
    e.preventDefault();
    const close = document.querySelector("[data-action='big-close']");
    if (close) close.click();
    requestAnimationFrame(() => open(id));
  });
  // for another menu (the "ingame" plugin draws its own page): the data, the actions and every name
  if (typeof RLC !== "undefined") RLC.tournaments = {
    view,
    call: (/** @type {string} */ action, /** @type {any} */ args) => ctx.invoke(action, args),
    /** the tournament a mail or the calendar wants to show (once) */
    take: () => {
      const id = mode === "detail" ? openId : null;
      if (id) {
        mode = "list";
        openId = null;
      }
      return id;
    },
    /** the view of that tournament it was opened on ("teams": the draft) */
    tab: () => sub,
    /** the season calendar's names and lines (season-ui.js); null without it */
    season: seasonUi ? { text: seasonUi.text, formatText: seasonUi.formatText, rosterText: seasonUi.rosterText, aboutText: seasonUi.aboutText, where: seasonUi.where } : null,
    stages: formatStages,
    stars: prestigeStars,
    circuitKicker,
    stageText,
    text: { STATUS, PRESET_TROPHY, RLCS_NOTE, FORMAT, FORMAT_HINT, FORMAT_SHORT, STAGE_KEY, STAGE_TYPE, SLOT_STAGE, INVITE, INVITE_HINT, SEEDING, SEEDING_HINT, TEAM_HINT, VENUE, PRODUCTION, DIST, COST, INCOME, LINE, ASK_STATUS, INV_STATUS, WHY, TIER, SP_STATUS },
  };

};

// ------------------------------------------------------------------ pure helpers (also used by the tests)

const LM = (de, en) => ({ de, en });
const SHORT = {
  ko: LM("K.-o.", "Knockout"),
  de: LM("Double Elimination", "Double elimination"),
  deShort: LM("Double Elim.", "Double elim."),
  league: LM("Jeder gegen jeden", "Round robin"),
  groups: LM("Gruppen", "Groups"),
  gsl: LM("GSL-Gruppen", "GSL groups"),
  swiss: LM("Swiss", "Swiss"),
  qualifier: LM("Quali", "Qualifier"),
  ladder: LM("Gauntlet", "Gauntlet"),
  lives: LM("Leben", "Lives"),
  clash: LM("Duell", "Clash"),
};

/**
 * The stages of a format in short words, for the big "Format" fact of a template card and the summary:
 * e.g. [Swiss, K.-o.] for the Worlds style. Returns { de, en } texts.
 */
function formatStages(cfg) {
  const f = (cfg && cfg.format) || {};
  const playoff = f.playoff === "de" ? SHORT.deShort : f.playoff === "ladder" ? SHORT.ladder : SHORT.ko;
  if (["ladder", "lives", "clash"].includes(f.type)) return [SHORT[f.type]];
  if (f.type === "de") return [SHORT.de];
  if (f.type === "league") return [SHORT.league];
  if (f.type === "groups") return [f.groupKind === "gsl" ? SHORT.gsl : SHORT.groups, playoff];
  if (f.type === "swiss") return [SHORT.swiss, playoff];
  if (f.type === "open") return [SHORT.qualifier, SHORT.swiss, playoff];
  if (f.type === "qualifier") return [SHORT.qualifier];
  return [SHORT.ko];
}

/** the carousel's index after a step of delta: stays inside 0 … count-1 (no wrap at the ends) */
function carStep(index, count, delta) {
  if (!(count > 0)) return 0;
  const i = Math.round(Number(index) || 0) + Math.round(Number(delta) || 0);
  return Math.max(0, Math.min(count - 1, i));
}

/** where card i sits when card `active` is in the middle: "p0", its neighbours "p-1"/"p1", then "p-2"/"p2", the rest "pl"/"pr" (hidden) */
function carClass(i, active) {
  const d = i - active;
  if (d < -2) return "pl";
  if (d > 2) return "pr";
  return `p${d}`;
}

/** a template's prestige (0.7 … 1.3) as 1 to 5 stars */
function prestigeStars(prestige) {
  const p = Number(prestige);
  if (!Number.isFinite(p)) return 3;
  return Math.max(1, Math.min(5, Math.round((p - 0.55) / 0.15)));
}

module.exports.formatStages = formatStages;
module.exports.carStep = carStep;
module.exports.carClass = carClass;
module.exports.prestigeStars = prestigeStars;

// ------------------------------------------------------------------ look (dark graphite, gold the only accent)

const CSS = `
.tour-page { display: flex; flex-direction: column; gap: 20px; }
.tour-dim { color: var(--rlc-text-dim); font-size: 13px; }
.tour-dim.bad, .tour-clash.bad { color: var(--rlc-bad); }
.tour-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
.tour-kicker { color: var(--rlc-gold); font-size: 12.5px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
.tour-title { margin: 4px 0 6px; font-size: 24px; }
.tour-block { display: flex; flex-direction: column; gap: 10px; }
.tour-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); gap: 14px; }
/* a tournament: the Ranked card (DESIGN.md §6); a running one gets the gold border of an active card */
.tour-card { display: flex; justify-content: space-between; gap: 16px; padding: 18px 24px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.tour-card.running { border-color: rgba(240,199,104,.35); }
.tour-card-main { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.tour-card-kicker { color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
.tour-card-name { font-size: 17px; font-weight: 700; }
.tour-card-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.tour-card-side { display: flex; flex-direction: column; align-items: flex-end; justify-content: space-between; gap: 10px; }
.tour-net.pos, .pos { color: var(--rlc-ok); }
.tour-net.neg, .neg { color: var(--rlc-bad); }
.tour-net { font: 700 16px var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.tour-list { display: flex; flex-direction: column; }
.tour-li { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) auto auto; align-items: center; gap: 12px; min-height: 42px; padding: 4px 8px; border-top: 1px solid var(--rlc-line); font-size: 14px; }
.tour-li.prize { grid-template-columns: 120px 160px 1fr; }
.tour-li.total { font-weight: 700; }
.tour-li.me { border-radius: 8px; background: linear-gradient(90deg, rgba(229,180,83,.16), rgba(229,180,83,.02)); }
.tour-li-name { display: flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.tour-money { color: var(--rlc-gold-2); }
/* facts are label/value rows with thin lines (DESIGN.md §6, like .rk-kv), in columns where the width allows */
.tour-facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); column-gap: 36px; max-width: 1180px; }
.tour-fact { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; min-width: 0; padding: 10px 0; border-bottom: 1px solid var(--rlc-line); }
.tour-fact span { flex: none; color: var(--rlc-text-dim); font-size: 14.5px; }
.tour-fact b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 700 16px var(--rlc-font-num); font-variant-numeric: tabular-nums; text-align: right; }
.tour-note { padding: 10px 14px; border-radius: var(--rlc-radius-sm); background: rgba(255,255,255,.04); border-left: 3px solid var(--rlc-gold); color: var(--rlc-text-dim); font-size: 13.5px; }
.tour-note.warn { border-left-color: var(--rlc-warn); }
.tour-clash { font-size: 13.5px; padding: 4px 0; }
.tour-clash.warn { color: var(--rlc-warn); }
.tour-clash.ok { color: var(--rlc-ok); }
.tour-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.tour-row-l { min-width: 150px; color: var(--rlc-text-dim); }
.tour-sub { display: flex; flex-direction: column; gap: 8px; margin-top: 6px; }
.tour-sub-t { color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; margin-top: 6px; }

.tour-pills, .tour-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.tour-pill { display: inline-flex; flex-direction: column; align-items: flex-start; gap: 2px; border-radius: 12px; padding: 8px 16px; text-align: left; }
.tour-pill-h { color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 500; }
.tour-pill.active { background: linear-gradient(180deg, #f0c768, #d9a943); border-color: transparent; color: var(--rlc-gold-ink); font-weight: 700; }
.tour-pill.active .tour-pill-h { color: var(--rlc-gold-ink); opacity: .75; }
.tour-stepper { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 7px 8px 7px 14px; border-radius: 12px; background: rgba(255,255,255,.025); border: 1px solid var(--rlc-line); }
.tour-stepper-l { color: var(--rlc-text-dim); font-size: 13.5px; }
.tour-stepper-c { display: flex; align-items: center; gap: 8px; }
.tour-stepper-v { min-width: 90px; text-align: center; font-size: 15px; }
.tour-stepper.big { padding: 10px 10px 10px 16px; }
.tour-stepper > .tour-stepper-c:only-child { margin: 0 auto; }
.tour-stepper.big .tour-stepper-l { color: var(--rlc-text); font-size: 14.5px; font-weight: 600; }
.tour-stepper.big .tour-stepper-v { min-width: 110px; color: var(--rlc-gold-2); font-size: 24px; }
.tour-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 11px 14px; border-radius: 12px; background: rgba(255,255,255,.025); border: 1px solid var(--rlc-line); color: inherit; font: inherit; text-align: left; cursor: pointer; }
.tour-toggle-row:hover { background: rgba(255,255,255,.05); }
.tour-toggle-t { display: flex; flex-direction: column; gap: 2px; }

/* ---------- the wizard "Host a tournament" ---------- */
.tour-wizard { gap: 16px; }

/* the steps: a rail of eight, done ones gold-lined, the open one gold */
.tour-steps { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 6px; }
.tour-stepbtn { position: relative; display: flex; align-items: center; gap: 8px; min-width: 0; padding: 8px 10px 12px; border-radius: 10px; background: rgba(255,255,255,.025); border: 1px solid var(--rlc-line); color: var(--rlc-text-faint); font: inherit; font-size: 13px; font-weight: 600; text-align: left; cursor: pointer; transition: background var(--rlc-speed), border-color var(--rlc-speed), color var(--rlc-speed); }
.tour-stepbtn::after { content: ""; position: absolute; left: 10px; right: 10px; bottom: 5px; height: 2px; border-radius: 2px; background: rgba(255,255,255,.07); }
.tour-stepbtn:hover:not([disabled]) { background: rgba(255,255,255,.05); color: var(--rlc-text-dim); }
.tour-stepbtn[disabled] { opacity: .45; cursor: default; }
.tour-stepbtn-n { flex: none; display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: rgba(255,255,255,.07); font-size: 11.5px; }
.tour-stepbtn-l { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tour-stepbtn.done { color: var(--rlc-text-dim); }
.tour-stepbtn.done .tour-stepbtn-n { background: rgba(229,180,83,.18); color: var(--rlc-gold-2); }
.tour-stepbtn.done::after { background: rgba(229,180,83,.45); }
.tour-stepbtn.active { color: var(--rlc-text); border-color: rgba(229,180,83,.55); background: linear-gradient(180deg, rgba(229,180,83,.16), rgba(229,180,83,.04)); }
.tour-stepbtn.active .tour-stepbtn-n { background: var(--rlc-gold); color: var(--rlc-gold-ink); }
.tour-stepbtn.active::after { background: var(--rlc-gold); }

.tour-wiz { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; align-items: start; }
.tour-wiz.with-side { grid-template-columns: minmax(0, 1fr) clamp(270px, 21vw, 350px); }
.tour-wiz-main { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
.tour-step { display: flex; flex-direction: column; gap: 22px; }
.tour-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); gap: 22px 28px; align-items: start; }
.tour-stack { display: flex; flex-direction: column; gap: 22px; min-width: 0; }
.tour-foot { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding-top: 14px; border-top: 1px solid var(--rlc-line); }
.tour-foot.first { padding-top: 0; border-top: 0; }
.tour-foot .rlc-btn > .rlc-icon { margin: 0 -3px; }

/* the side: what is picked (each line jumps to its step), then the live budget */
.tour-side { position: sticky; top: 0; max-height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 40px); overflow-y: auto; display: flex; flex-direction: column; gap: 7px; padding: 18px 22px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.tour-side-name { display: flex; flex-direction: column; gap: 3px; padding-bottom: 10px; border-bottom: 1px solid var(--rlc-line); }
.tour-side-name b { font-size: 16px; font-weight: 700; line-height: 1.25; overflow-wrap: anywhere; }
.tour-side-h { margin-top: 4px; color: var(--rlc-gold); font-size: 11.5px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.tour-side-name .tour-side-h { margin-top: 0; }
.tour-sum { display: flex; flex-direction: column; margin: 0 -8px 4px; }
.tour-sum-row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 6px 8px; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.tour-sum-row:hover { background: rgba(255,255,255,.05); }
.tour-sum-row span { flex: none; color: var(--rlc-text-faint); }
.tour-sum-row b { min-width: 0; font-weight: 600; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tour-sum-row.cur { background: rgba(229,180,83,.08); }
.tour-sum-row.cur span { color: var(--rlc-gold-2); }
.tour-sum-row.gold b { color: var(--rlc-gold-2); font-size: 15px; }
.tour-side-row { display: flex; justify-content: space-between; gap: 10px; font-size: 13.5px; }
.tour-side-row span { color: var(--rlc-text-dim); }
.tour-side-row.big b { font-size: 18px; }
.tour-side-row.pos b { color: var(--rlc-ok); }
.tour-side-row.neg b { color: var(--rlc-bad); }
.tour-side-errs { display: flex; flex-direction: column; }

/* large choices */
.tour-tiles { display: grid; gap: 10px; }
.tour-tile { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; padding: 14px 40px 14px 16px; border-radius: 12px; background: rgba(255,255,255,.03); border: 1px solid var(--rlc-line-2); color: var(--rlc-text); font: inherit; text-align: left; cursor: pointer; transition: background var(--rlc-speed), border-color var(--rlc-speed); }
.tour-tile:hover:not([disabled]) { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.22); }
.tour-tile[disabled] { opacity: .4; cursor: default; }
.tour-tile-ic { display: inline-grid; place-items: center; width: 34px; height: 34px; margin-bottom: 4px; border-radius: 10px; background: rgba(255,255,255,.06); color: var(--rlc-text-dim); }
.tour-tile-t { font-size: 15px; font-weight: 700; line-height: 1.25; }
.tour-tile-h { color: var(--rlc-text-dim); font-size: 12.5px; line-height: 1.4; }
.tour-tile-m { margin-top: 2px; color: var(--rlc-gold-2); font-size: 13px; font-weight: 700; }
.tour-tile-check { position: absolute; top: 12px; right: 12px; display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; border: 1.5px solid rgba(255,255,255,.18); color: var(--rlc-gold-ink); font-size: 12px; font-weight: 800; }
.tour-tile.active { border-color: var(--rlc-gold); background: linear-gradient(160deg, rgba(229,180,83,.2), rgba(229,180,83,.06)); }
.tour-tile.active .tour-tile-check { border-color: transparent; background: var(--rlc-gold); }
.tour-tile.active .tour-tile-ic { background: rgba(229,180,83,.22); color: var(--rlc-gold-2); }
.tour-tiles.compact .tour-tile { padding: 11px 36px 11px 14px; }
.tour-tiles.compact .tour-tile-t { font-size: 14px; }
.tour-tiles.compact .tour-tile-check { top: 10px; right: 10px; }

/* a segmented control (Bo1 … Bo7) */
.tour-seg { display: inline-grid; grid-auto-flow: column; grid-auto-columns: minmax(62px, 1fr); gap: 3px; padding: 3px; border-radius: 11px; background: rgba(255,255,255,.04); border: 1px solid var(--rlc-line); }
.tour-seg-b { padding: 7px 12px; border: 0; border-radius: 8px; background: none; color: var(--rlc-text-dim); font: inherit; font-size: 13.5px; font-weight: 650; white-space: nowrap; cursor: pointer; }
.tour-seg-b:hover:not([disabled]) { background: rgba(255,255,255,.06); color: var(--rlc-text); }
.tour-seg-b.active { background: linear-gradient(180deg, #f0c768, #d9a943); color: var(--rlc-gold-ink); }
.tour-bo { display: flex; flex-direction: column; gap: 8px; }
.tour-bo-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 7px 7px 7px 14px; border-radius: 12px; background: rgba(255,255,255,.025); border: 1px solid var(--rlc-line); }
.tour-bo-l { font-weight: 600; }

/* the template carousel: the card in the middle big, its neighbours peeking; the cards slide (left/right) */
.tour-car { --tour-cw: clamp(340px, 30vw, 540px); --tour-ch: clamp(236px, calc(100vh - 528px), 396px); --tour-step: calc(var(--tour-cw) * .93 + 24px); position: relative; }
.tour-car-view { position: relative; height: var(--tour-ch); overflow: hidden; overflow: clip; -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 7%, #000 93%, transparent 100%); mask-image: linear-gradient(90deg, transparent 0, #000 7%, #000 93%, transparent 100%); }
.tour-car-card { position: absolute; top: 10px; left: 50%; display: flex; flex-direction: column; gap: 14px; width: var(--tour-cw); height: calc(var(--tour-ch) - 20px); padding: 20px 22px; border-radius: 18px; overflow: hidden; isolation: isolate; background: linear-gradient(165deg, #22262e 0%, #181b21 55%, #131519 100%); border: 1px solid var(--rlc-line-2); color: var(--rlc-text); font: inherit; text-align: left; cursor: pointer; opacity: 0; visibility: hidden; transform: translateX(-50%) scale(.7); transition: transform .38s cubic-bezier(.2,.75,.25,1), opacity .38s ease, visibility .38s, border-color .2s; }
.tour-car-card.p0 { z-index: 3; opacity: 1; visibility: visible; transform: translateX(-50%); border-color: rgba(255,255,255,.22); box-shadow: 0 22px 60px rgba(0,0,0,.55); }
.tour-car-card.p-1, .tour-car-card.p1 { z-index: 2; opacity: .5; visibility: visible; }
.tour-car-card.p-1 { transform: translateX(calc(-50% - var(--tour-step))) scale(.86); }
.tour-car-card.p1 { transform: translateX(calc(-50% + var(--tour-step))) scale(.86); }
.tour-car-card.p-2, .tour-car-card.p2 { z-index: 1; opacity: .2; visibility: visible; }
.tour-car-card.p-2 { transform: translateX(calc(-50% - 2 * var(--tour-step))) scale(.74); }
.tour-car-card.p2 { transform: translateX(calc(-50% + 2 * var(--tour-step))) scale(.74); }
.tour-car-card.pl { transform: translateX(calc(-50% - 3 * var(--tour-step))) scale(.7); }
.tour-car-card.pr { transform: translateX(calc(-50% + 3 * var(--tour-step))) scale(.7); }
.tour-car-card.p-1:hover, .tour-car-card.p1:hover { opacity: .72; }
.tour-car-card.sel { border-color: var(--rlc-gold); }
.tour-car-card.p0.sel { box-shadow: 0 22px 60px rgba(0,0,0,.55), 0 0 0 1px rgba(229,180,83,.45), 0 0 44px rgba(229,180,83,.12); }
.tour-car-card.off .tour-car-art, .tour-car-card.off .tour-car-facts { opacity: .45; filter: grayscale(.8); }
.tour-car-glow { position: absolute; z-index: -1; top: -45%; left: -20%; right: -20%; height: 80%; background: radial-gradient(closest-side, rgba(229,180,83,.16), transparent); opacity: .5; pointer-events: none; }
.tour-car-card.p0 .tour-car-glow { opacity: 1; }
.tour-car-card.sel .tour-car-glow { background: radial-gradient(closest-side, rgba(229,180,83,.3), transparent); }
.tour-car-top { display: flex; align-items: center; gap: 16px; min-width: 0; }
.tour-car-art { position: relative; z-index: 0; flex: none; display: grid; place-items: center; width: 92px; height: 92px; }
.tour-car-art::before { content: ""; position: absolute; z-index: -1; inset: 4%; border-radius: 50%; background: radial-gradient(closest-side, rgba(229,180,83,.22), transparent); }
.tour-car-pic { width: 100%; height: 100%; object-fit: contain; filter: drop-shadow(0 8px 14px rgba(0,0,0,.5)); }
.tour-car-mark { display: inline-grid; place-items: center; min-width: 64px; height: 64px; padding: 0 10px; border-radius: 18px; background: linear-gradient(160deg, rgba(229,180,83,.28), rgba(229,180,83,.08)); border: 1px solid rgba(229,180,83,.45); color: var(--rlc-gold-2); font: 800 20px/1 var(--rlc-font-num); letter-spacing: .02em; }
.tour-car-id { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.tour-car-kick { display: flex; align-items: center; gap: 8px; color: var(--rlc-text-faint); font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.tour-car-stars { display: inline-flex; gap: 1px; }
.tour-car-star { display: inline-flex; color: rgba(255,255,255,.2); }
.tour-car-star.on { color: var(--rlc-gold); }
.tour-car-star.on .rlc-icon { fill: currentColor; }
.tour-car-name { font-size: 21px; font-weight: 750; line-height: 1.15; letter-spacing: -.01em; overflow-wrap: anywhere; }
.tour-car-badge { position: absolute; top: 14px; right: 14px; display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 999px; font-size: 11px; font-weight: 750; letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; }
.tour-car-badge.sel { background: var(--rlc-gold); color: var(--rlc-gold-ink); }
.tour-car-badge.pick { border: 1px solid var(--rlc-line-2); color: var(--rlc-text-dim); opacity: 0; transition: opacity .2s; }
.tour-car-card.p0 .tour-car-badge.pick { opacity: 1; }
.tour-car-badge.off { background: rgba(232,102,95,.14); color: var(--rlc-bad); }
.tour-car-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 22px; }
/* the card's facts: big numbers with a small label, no boxes (no card in a card) */
.tour-car-fact { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; column-gap: 8px; row-gap: 3px; min-width: 0; padding: 10px 0 4px; border-top: 1px solid var(--rlc-line); }
.tour-car-fl { grid-column: 1 / -1; color: var(--rlc-text-faint); font-size: 10.5px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.tour-car-fv { font-size: 24px; font-weight: 700; line-height: 1.15; }
.tour-car-fs { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rlc-text-dim); font-size: 12.5px; }
.tour-car-fact.gold .tour-car-fv { color: var(--rlc-gold-2); }
.tour-car-fact.text .tour-car-fv { grid-column: 1 / -1; font-size: 15.5px; line-height: 1.3; }
.tour-car-about { flex: 0 1 auto; min-height: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; color: var(--rlc-text-dim); font-size: 13.5px; line-height: 1.45; }
.tour-car-arrow { position: absolute; top: 50%; z-index: 5; display: grid; place-items: center; width: 48px; height: 48px; margin-top: -24px; padding: 0; border-radius: 50%; background: rgba(21,24,30,.88); border: 1px solid var(--rlc-line-2); color: var(--rlc-text); font-size: 26px; line-height: 1; cursor: pointer; box-shadow: 0 8px 24px rgba(0,0,0,.45); transition: background var(--rlc-speed), color var(--rlc-speed), opacity var(--rlc-speed); }
.tour-car-arrow.prev { left: calc(50% - var(--tour-cw) / 2 - 68px); }
.tour-car-arrow.next { right: calc(50% - var(--tour-cw) / 2 - 68px); }
.tour-car-arrow:hover:not([disabled]), .tour-car-arrow.gp-focus { border-color: var(--rlc-gold); color: var(--rlc-gold); }
.tour-car-arrow[disabled] { opacity: 0; pointer-events: none; }
.tour-car-ind { display: flex; align-items: center; gap: 14px; }
.tour-car-dots { display: flex; align-items: center; gap: 6px; }
.tour-car-dot { width: 8px; height: 8px; padding: 0; border: 0; border-radius: 999px; background: rgba(255,255,255,.18); cursor: pointer; transition: width .25s, background .25s; }
.tour-car-dot:hover { background: rgba(255,255,255,.35); }
.tour-car-dot.on { width: 26px; background: var(--rlc-gold); }
.tour-car-count { color: var(--rlc-text-faint); font-size: 13px; }
:host(.lite) .tour-car-card, :host(.lite) .tour-car-arrow, :host(.lite) .tour-car-dot { transition: none; box-shadow: none; }
:host(.lite) .tour-car-pic { filter: none; }

/* a tall window (1080p): the card's facts bigger */
@media (min-height: 940px) {
  .tour-car-card { gap: 18px; padding: 24px 26px; }
  .tour-car-art { width: 104px; height: 104px; }
  .tour-car-mark { min-width: 76px; height: 76px; font-size: 24px; }
  .tour-car-name { font-size: 25px; }
  .tour-car-kick { font-size: 11.5px; }
  .tour-car-facts { gap: 10px 26px; }
  .tour-car-fact { padding: 12px 0 4px; }
  .tour-car-fl { font-size: 11px; }
  .tour-car-fv { font-size: 30px; }
  .tour-car-fs { font-size: 13.5px; }
  .tour-car-fact.text .tour-car-fv { font-size: 17px; }
  .tour-car-about { font-size: 14.5px; }
}
/* a lower window (1366 × 768): the same, tighter */
@media (max-height: 860px) {
  .tour-wizard { gap: 12px; }
  .tour-stepbtn { padding: 6px 9px 10px; }
  /* wider and lower: the four facts in one row, so the description still fits */
  .tour-car { --tour-cw: clamp(340px, 40vw, 560px); }
  .tour-car-card { gap: 10px; padding: 14px 16px; }
  .tour-car-facts { grid-template-columns: minmax(0, 1fr) minmax(0, .8fr) minmax(0, 1fr) minmax(0, 1.3fr); gap: 6px 16px; }
  .tour-car-art { width: 52px; height: 52px; }
  .tour-car-mark { min-width: 46px; height: 46px; border-radius: 14px; font-size: 15px; }
  .tour-car-name { font-size: 18px; }
  .tour-car-badge { top: 10px; right: 10px; }
  .tour-car-fact { padding: 6px 0 2px; column-gap: 6px; }
  .tour-car-fv { font-size: 18px; }
  .tour-car-fs { font-size: 11.5px; }
  .tour-car-fact.text .tour-car-fv { font-size: 13.5px; }
  .tour-car-about { -webkit-line-clamp: 2; font-size: 12.5px; }
}
.tour-hosts { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; }
.tour-host { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 14px 16px; border-radius: 12px; background: rgba(255,255,255,.03); border: 1px solid var(--rlc-line-2); color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background var(--rlc-speed), border-color var(--rlc-speed); }
.tour-host:hover { background: rgba(255,255,255,.06); }
.tour-host.active { border-color: var(--rlc-gold); background: linear-gradient(160deg, rgba(229,180,83,.2), rgba(229,180,83,.06)); }
.tour-host.off { opacity: .55; }
.tour-host-why { display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; }
.tour-host-foot { display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; padding-top: 4px; }
.tour-picks { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 6px; max-height: 380px; overflow: auto; }
.tour-pick { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 8px; background: rgba(255,255,255,.03); border: 1px solid var(--rlc-line); color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.tour-pick.active { border-color: var(--rlc-gold); background: rgba(229,180,83,.12); }
.tour-pick-n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tour-field { display: flex; gap: 6px; flex-wrap: wrap; }
.tour-fieldchip { padding: 5px 10px; border-radius: 999px; background: rgba(255,255,255,.05); font-size: 13px; }
.tour-fieldchip.me { background: rgba(229,180,83,.18); color: var(--rlc-gold-2); }
.tour-stages { display: flex; flex-direction: column; gap: 6px; }
.tour-stage { display: grid; grid-template-columns: 28px 140px minmax(0, 1fr) 90px; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,.03); }
.tour-stage-n { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: rgba(229,180,83,.18); color: var(--rlc-gold-2); font-size: 12px; }
.tour-when { display: flex; align-items: center; gap: 10px; margin-top: 4px; padding: 12px 14px; border-radius: 12px; background: rgba(229,180,83,.08); border: 1px solid rgba(229,180,83,.3); }
.tour-when b { font-size: 15px; }
.tour-when-ic { display: inline-flex; color: var(--rlc-gold); }
.tour-prize { display: flex; flex-direction: column; align-items: stretch; gap: 12px; padding: 18px; border-radius: var(--rlc-radius); background: radial-gradient(120% 140% at 50% 0%, rgba(229,180,83,.16), rgba(229,180,83,.03) 60%), rgba(255,255,255,.02); border: 1px solid rgba(229,180,83,.35); }
.tour-prize.low { border-color: rgba(232,102,95,.5); }
.tour-prize-v { text-align: center; font-size: 38px; line-height: 1.1; color: var(--rlc-gold-2); letter-spacing: -.01em; }
.tour-prize-steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.tour-prize-steps .rlc-btn { justify-content: center; }
.tour-fact.gold b { color: var(--rlc-gold-2); }
.tour-tpl { display: flex; gap: 10px; align-items: center; }
.tour-tpl .rlc-input { flex: 1; min-width: 0; }
.tour-name { width: 100%; }

.tour-cal { display: flex; flex-direction: column; gap: 10px; max-width: 760px; }
.tour-cal-head { display: flex; align-items: center; gap: 12px; }
.tour-cal-head b { min-width: 180px; text-align: center; text-transform: capitalize; }
.tour-cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.tour-day-h { color: var(--rlc-text-faint); font-size: 11px; font-weight: 700; text-align: center; padding-bottom: 2px; }
.tour-day { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-height: 54px; padding: 6px 7px; border-radius: 8px; background: rgba(255,255,255,.035); border: 1px solid transparent; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; overflow: hidden; }
.tour-day.blank { background: none; cursor: default; }
.tour-day.past { opacity: .35; cursor: default; }
.tour-day.ev { box-shadow: inset 0 -3px 0 rgba(255,255,255,.25); }
.tour-day.big { box-shadow: inset 0 -3px 0 rgba(229,180,83,.8); }
.tour-day.fx::after { content: ""; position: absolute; top: 7px; right: 7px; width: 7px; height: 7px; border-radius: 50%; background: var(--rlc-bad); }
.tour-day.own { outline: 1px dashed rgba(255,255,255,.35); }
.tour-day.sel { background: rgba(229,180,83,.2); border-color: rgba(229,180,83,.5); }
.tour-day.first { border-color: var(--rlc-gold); }
.tour-day.today { border-color: rgba(255,255,255,.4); }
.tour-day-ev { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rlc-text-faint); font-size: 10.5px; }
.tour-cal-key { display: flex; gap: 16px; flex-wrap: wrap; color: var(--rlc-text-faint); font-size: 12px; }
.tour-cal-key .k::before { content: ""; display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 3px; vertical-align: -1px; }
.tour-cal-key .k.sel::before { background: rgba(229,180,83,.6); }
.tour-cal-key .k.ev::before { background: rgba(255,255,255,.3); }
.tour-cal-key .k.fx::before { background: var(--rlc-bad); border-radius: 50%; }
.tour-cal-key .k.own::before { border: 1px dashed rgba(255,255,255,.5); }

.tour-eco { display: flex; flex-direction: column; }
.tour-eco-h { margin: 10px 0 4px; color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
.tour-eco-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 7px 4px; border-top: 1px solid var(--rlc-line); }
.tour-eco-l { display: flex; flex-direction: column; gap: 2px; }
.tour-eco-row.total { font-weight: 700; }
.tour-eco-row.result { font-size: 15px; font-weight: 700; }
.tour-eco-row.result.pos b { color: var(--rlc-ok); }
.tour-eco-row.result.neg b { color: var(--rlc-bad); }

.tour-body { display: flex; flex-direction: column; gap: 22px; }
.tour-champ { display: flex; align-items: center; gap: 10px; font-size: 17px; }
.tour-next { max-width: 360px; }
.tour-home { display: flex; flex-direction: column; gap: 8px; }

.tour-crest { flex: none; display: inline-grid; place-items: center; width: 24px; height: 24px; }
.tour-crest img { max-width: 100%; max-height: 100%; object-fit: contain; }
.tour-crest.blank { border-radius: 7px; background: rgba(255,255,255,.07); color: var(--rlc-text-faint); font-size: 9px; font-weight: 700; }
.tour-nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tour-match { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.tour-pv { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; }
.tour-pv-note { font-size: 12.5px; }
.tour-match.pv .tour-side-t { color: var(--rlc-text-dim); }
.tour-side-t.bye { opacity: .5; }
.tour-pv-rec { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 9px 12px; border-radius: 8px; background: rgba(255,255,255,.05); box-shadow: inset 3px 0 0 rgba(255,255,255,.18); font-size: 13px; }
.tour-pv-rec b { font-size: 15px; }
.tour-pv-rec.ok { background: rgba(79,200,131,.1); box-shadow: inset 3px 0 0 rgba(79,200,131,.7); color: var(--rlc-ok); }
.tour-pv-rec.bad { background: rgba(232,102,95,.08); box-shadow: inset 3px 0 0 rgba(232,102,95,.6); color: var(--rlc-bad); }
.tour-match.skipped { opacity: .45; }
.tour-side-t { display: flex; align-items: center; gap: 8px; height: 32px; padding-left: 8px; border-radius: 6px; background: rgba(255,255,255,.06); box-shadow: inset 3px 0 0 rgba(255,255,255,.18); font-size: 13px; font-weight: 600; }
.tour-side-t .tour-score { align-self: stretch; display: grid; place-items: center; min-width: 32px; border-radius: 0 6px 6px 0; background: rgba(255,255,255,.1); }
.tour-side-t.win { background: rgba(229,180,83,.16); box-shadow: inset 3px 0 0 rgba(229,180,83,.8); }
.tour-side-t.lose { color: var(--rlc-text-dim); }
.tour-side-t.tbd { color: var(--rlc-text-faint); font-weight: 500; }
.tour-side-t.me .tour-nm { color: var(--rlc-gold-2); }
.tour-match.mine .tour-side-t { box-shadow: inset 3px 0 0 var(--rlc-gold); }
.tour-meta { padding-left: 4px; color: var(--rlc-text-faint); font-size: 11.5px; }
.tour-stagebox { display: flex; flex-direction: column; gap: 14px; padding: 20px 26px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.tour-stage-title { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.tour-stage-title b { font-size: 17px; }
.tour-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 18px; }
.tour-group { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.tour-group-h b { font-size: 15px; }
.tour-swiss, .tour-de { display: flex; flex-direction: column; gap: 14px; }
.tour-bracket { display: grid; grid-template-columns: repeat(var(--tour-cols), minmax(210px, 1fr)); gap: 0 26px; overflow-x: auto; padding-bottom: 6px; }
.tour-bcol { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.tour-bcol-in { flex: 1; display: flex; flex-direction: column; justify-content: space-around; gap: 14px; }
.tour-col-h { color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
.tour-finals { display: flex; gap: 18px; flex-wrap: wrap; }
.tour-finals .tour-match { width: 260px; }
.tour-table { display: flex; flex-direction: column; }
.tour-tr { display: grid; grid-template-columns: 30px minmax(0, 1fr) 64px 64px 90px; align-items: center; gap: 8px; min-height: 36px; padding: 0 8px; border-top: 1px solid var(--rlc-line); font-size: 13.5px; }
.tour-tr.head { min-height: 26px; border-top: 0; color: var(--rlc-text-faint); font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.tour-tr .club { display: flex; align-items: center; gap: 8px; min-width: 0; }
.tour-tr .v { text-align: right; }
.tour-tr.me { border-radius: 8px; background: linear-gradient(90deg, rgba(229,180,83,.16), rgba(229,180,83,.02)); }
.tour-tr.out { color: var(--rlc-text-dim); }
`;
