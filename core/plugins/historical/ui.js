"use strict";

/**
 * RLCS History (game window): the way into a career through the recorded RLCS, and its seasons as pages.
 *
 *  - a tile on the new-career screen; season, region, club and details in a window of ours (inside Rocket League:
 *    the menu's own pages, ingame/ui/p-history.js)
 *  - Competitions → RLCS History: every event of the season with its groups, Swiss tables and brackets
 *  - RLC.historical: the same for other plugins' pages
 */

module.exports = function activate(ctx) {
  const V = ctx.historicalView;
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const L = (de, en) => ({ de, en });
  const t = (x, v) => ctx.t(x, v);
  const get = (n) => (ctx.game.has(n) ? ctx.game.get(n) : undefined);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  ctx.i18n.add({ de: { "historical.section": "Historische Karriere" }, en: { "historical.section": "Historical career" } });

  const REGION = { eu: L("Europa", "Europe"), na: L("Nordamerika", "North America"), oce: L("Ozeanien", "Oceania"), sam: L("Südamerika", "South America"), mena: L("Naher Osten & Nordafrika", "Middle East & North Africa"), apac: L("Asien-Pazifik", "Asia-Pacific"), apacn: L("Asien-Pazifik Nord", "Asia-Pacific North"), apacs: L("Asien-Pazifik Süd", "Asia-Pacific South"), ssa: L("Subsahara-Afrika", "Sub-Saharan Africa") };
  const STAGE = { groups: L("Gruppen", "Groups"), swiss: L("Swiss", "Swiss stage"), tree: L("Bracket", "Bracket"), open: L("Offenes Bracket", "Open bracket"), playoffs: L("Playoffs", "Playoffs"), pool: L("Deine Quali-Gruppe", "Your qualifier pool") };
  const ROUND = { final: L("Final", "Final"), semi: L("Halbfinals", "Semi-finals"), quarter: L("Viertelfinals", "Quarter-finals"), round: L("Runde {n}", "Round {n}") };
  /** what an event is called in short, by its type (view.js typeOf) */
  const TYPE = { league: L("RLCS", "RLCS"), rivals: L("RLRS", "RLRS"), promotion: L("Promotion", "Promotion"), qualifier: L("Qualifikation", "Qualifier"), grid: L("The Grid", "The Grid"), lcq: L("LCQ", "LCQ"), kickoff: L("Kick-Off", "Kick-Off"), open: L("Open", "Open"), regional: L("Regional", "Regional"), major: L("Major", "Major"), worlds: L("Worlds", "Worlds"), championship: L("Championship", "Championship") };
  /** ... in the few letters a day of the calendar has room for */
  const SHORT = { league: "RLCS", rivals: "RLRS", promotion: "PROMO", qualifier: "Q", grid: "GRID", kickoff: "KO", regional: "R", championship: "CH" };
  /** ... and what it is about, where the game's own words mean today's RLCS */
  const MEANING = {
    league: L("Die Liga der RLCS: Die Besten der Region spielen danach um die Weltmeisterschaft.", "RLCS league play: the best of the region go on to the World Championship."),
    rivals: L("Die zweite Liga: Die Besten spielen um einen Platz in der RLCS.", "The second league: the best play for a place in the RLCS."),
    promotion: L("Die Letzten der RLCS gegen die Besten der Rival Series, um die Plätze der nächsten Saison.", "The last of the RLCS against the best of the Rival Series, for the places of next season."),
    qualifier: L("Wer hier durchkommt, spielt im nächsten Event. Zählt nicht für Statistiken und Rekorde.", "Whoever comes through plays in the next event. Does not count for stats and records."),
    grid: L("Wöchentliche Turniere mit Punkten für die Majors. Zählt nicht für Statistiken und Rekorde.", "Weekly tournaments with points for the Majors. Does not count for stats and records."),
    kickoff: L("Der Auftakt der Saison.", "The first event of the season."),
    worlds: L("Der Abschluss der Saison mit den Besten aller Regionen.", "The end of the season, with the best of every region."),
    championship: L("Der Abschluss der Saison: Jede Region spielt um ihren eigenen Titel.", "The end of the season: every region plays for a title of its own."),
  };
  const typeName = (ev) => t(TYPE[V.typeOf(ev)] || L(String(ev.kind || ""), String(ev.kind || "")));
  /** what each season was about, in one line */
  const ABOUT = {
    1: L("Die erste RLCS: zwei Qualifikationen, dann das Finale in Los Angeles.", "The first RLCS: two qualifiers, then the finals in Los Angeles."),
    2: L("Die Liga entsteht: acht Teams pro Region.", "The league takes shape: eight teams per region."),
    3: L("Ozeanien kommt dazu.", "Oceania joins."),
    4: L("Die Rival Series startet, mit Auf- und Abstieg.", "The Rival Series begins, with promotion and relegation."),
    5: L("Liga, Rival Series und das Finale in London.", "League play, Rival Series and the finals in London."),
    6: L("Liga, Rival Series und das Finale in Las Vegas.", "League play, Rival Series and the finals in Las Vegas."),
    7: L("Südamerika kommt dazu.", "South America joins."),
    8: L("Die Rival Series bekommt eigene Playoffs.", "The Rival Series gets playoffs of its own."),
    9: L("Zehn Teams pro Liga. Die Weltmeisterschaft fiel aus.", "Ten teams per league. The World Championship was cancelled."),
    X: L("Drei Splits, das Grid und regionale Meisterschaften statt Worlds.", "Three splits, The Grid and regional championships instead of Worlds."),
    2022: L("Alle Regionen, drei Majors und die Weltmeisterschaft.", "Every region, three Majors and the World Championship."),
    2023: L("Open, Cup und Invitational in jedem Split.", "Open, Cup and Invitational in every split."),
    2024: L("Sechs offene Qualifikationen und zwei Majors.", "Six open qualifiers and two Majors."),
    2025: L("Sechs Opens, zwei Majors und der Last Chance Qualifier.", "Six Opens, two Majors and the Last Chance Qualifier."),
    2026: L("Kick-Off, sechs Opens, zwei Majors und die Weltmeisterschaft.", "Kick-Off, six Opens, two Majors and the World Championship."),
    2027: L("Nur der Club Kick-Off bis zum 13. Dezember 2026. Danach endet die Aufzeichnung.", "The Club Kick-Off only, up to December 13, 2026. The records end there."),
  };
  const day = (iso) => {
    const f = get("fmtDateShort");
    try {
      return iso ? (typeof f === "function" ? f(iso) : iso) : "";
    } catch (e) {
      return iso;
    }
  };
  const src = (logo) => {
    try {
      return logo ? get("logoSrc")(logo) : "";
    } catch (e) {
      return "";
    }
  };
  /** some real crests are black: a thin light around them, as the game does it at the kickoff (our drawn ones have an edge) */
  const light = (logo) => (logo && !/^custom:/.test(logo) ? "filter:drop-shadow(0 0 1px rgba(255,255,255,.9)) drop-shadow(0 0 3px rgba(255,255,255,.4))" : null);
  /** a crest World plus is still drawing has no file yet: looked for again a moment later */
  const crestImg = (logo, cls) => {
    let left = 4;
    const img = h("img", { class: cls || null, src: src(logo), alt: "", style: light(logo) });
    img.addEventListener("load", () => (img.style.visibility = ""));
    img.addEventListener("error", () => {
      img.style.visibility = "hidden";
      if (left-- > 0) setTimeout(() => (img.src = `${src(logo)}${src(logo).includes("?") ? "&" : "?"}again=${left}`), 1200);
    });
    return img;
  };
  const career = () => (ctx.game.snapshot() || {}).career || null;
  const is = () => !!(career() && career().historical);

  // ------------------------------------------------------------------ a new career: the tile

  function tile() {
    return (
      '<button class="pm-tile pm-history" data-rlc-history="1">' +
      `<span class="pm-art" aria-hidden="true" style="background:url('${ctx.ui.asset("misc/trophy-worlds.png")}') center / contain no-repeat"></span><span class="pm-text">` +
      '<span class="pm-kick">2016 – 2027</span><span class="pm-title">RLCS History</span>' +
      `<span class="pm-desc">${esc(t(L("Starte in einer von 16 echten RLCS-Saisons, mit den Clubs, Spielern, Regionen und Formaten von damals.", "Start in one of 16 real RLCS seasons, with the clubs, players, regions and formats of the time.")))}</span>` +
      "</span></button>"
    );
  }
  function addTile(html) {
    if (typeof html !== "string" || html.includes("data-rlc-history") || !html.includes('class="pm-tiles')) return html;
    const open = html.indexOf('class="pm-tiles');
    const close = html.indexOf("</div>", open);
    if (close < 0) return html;
    return (html.slice(0, close) + tile() + html.slice(close)).replace(/class="pm-tiles[^"]*"/, 'class="pm-tiles four"').replace(/class="pm-wrap[^"]*"/, 'class="pm-wrap pm-four"');
  }
  try {
    ctx.hooks.around("hub:preModeHtml", (next, ...args) => addTile(next(...args)), { priority: 50 });
  } catch (e) {
    ctx.log.warn("the new-career screen was not found: RLCS History cannot be started from it");
  }
  document.addEventListener(
    "click",
    (e) => {
      const b = e.target && e.target.closest ? e.target.closest("[data-rlc-history]") : null;
      if (!b) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openNew();
    },
    true
  );
  function openNew() {
    const inside = typeof RLC !== "undefined" && RLC.ingame && RLC.ingame.historyNew;
    return inside ? inside() : wizard();
  }

  /**
   * The draft before the career: your three picks, one after the other. The picks, or null when you left it.
   */
  async function draft(form) {
    const picks = [];
    for (;;) {
      const { turn } = await ctx.invoke("draft", { ...form, picks });
      if (!turn) return picks;
      const id = await ctx.ui.choice({
        kicker: t(L("Runde {r} von 3 · Pick {n} von {m}", "Round {r} of 3 · Pick {n} of {m}"), { r: turn.round, n: turn.pick, m: turn.of }),
        title: L("Wen holst du?", "Who do you pick?"),
        text: turn.gone.length ? t(L("Zuletzt weg: {list}", "Just gone: {list}"), { list: turn.gone.map((x) => `${x.name} (${x.club})`).join(", ") }) : "",
        options: turn.options.map((p, i) => ({ value: p.key, label: p.name, hint: [p.nation && (get("nationText") ? get("nationText")(p.nation) : p.nation), t(L("{n} Jahre", "age {n}"), { n: p.age }), p.club].filter(Boolean).join(" · "), tag: String(p.rating), first: i === 0 })),
      });
      if (id == null) return null;
      picks.push(id);
    }
  }

  /** make it and open it; null: something went wrong and was said, or the draft was left */
  async function create(form) {
    let r;
    try {
      if (form.rosters === "draft") {
        const draftSeed = 1 + Math.floor(Math.random() * 999998);
        const picks = await draft({ ...form, draftSeed });
        if (!picks) return null;
        form = { ...form, draftSeed, picks };
      }
      r = await ctx.invoke("create", form);
    } catch (e) {
      ctx.log.warn("the career was not made:", e);
      r = null;
    }
    if (!r || !r.ok) {
      ctx.ui.toast(t(L("Die Karriere konnte nicht erstellt werden.", "The career could not be created.")), "error");
      return null;
    }
    return r;
  }

  /** the choices every start page offers (window and in-game) */
  function options(info) {
    return {
      mode: [{ value: "player", label: L("Spielerkarriere", "Player career") }, { value: "manager", label: L("Managerkarriere", "Manager career") }],
      rosters: [{ value: "real", label: L("Wie damals", "As it was") }, { value: "free", label: L("Frei", "Free") }, { value: "draft", label: L("Fantasy-Draft", "Fantasy draft") }],
      seriesLength: [{ value: "historical", label: L("Wie damals", "As it was") }, ...(info.lengths || []).map((x) => ({ value: x.id, label: x.name }))],
      difficulty: (info.difficulties || []).map((x) => ({ value: x.id, label: x.name })),
      eraBots: [{ value: false, label: L("Heutiges Niveau", "Today's level") }, { value: true, label: L("Niveau der Zeit", "Level of the time") }],
      matchLength: [3, 4, 5, 10].map((n) => ({ value: n, label: t(L("{n} Minuten", "{n} minutes"), { n }) })),
    };
  }
  const defaults = (info) => ({ era: "1", region: "eu", club: "", mode: "player", playerName: "", playerNation: "", playerAge: 17, playerRating: info.rating.default, rosters: "real", seriesLength: "historical", difficulty: "professional", eraBots: false, matchLength: 5 });
  /** what a choice of rosters means, in one line */
  const ROSTERS = {
    real: L("Jede Saison spielen alle dort, wo sie wirklich waren.", "Every season everybody plays where he really was."),
    free: L("Alle beginnen, wo sie waren. Danach bleiben, wechseln und unterschreiben sie wie in jeder Karriere.", "Everybody begins where he was. After that they stay, leave and sign as in any career."),
    draft: L("Vor der ersten Saison wählen die Clubs ihre Spieler neu, du auch: drei Runden. Danach frei.", "Before the first season the clubs pick their players anew, you too: three rounds. Free after that."),
  };
  const nations = () => Object.keys(get("preFlags") || {}).sort();

  async function wizard() {
    let info;
    try {
      info = await ctx.invoke("seasons");
    } catch (e) {
      ctx.log.warn("the seasons could not be read:", e);
      return void ctx.ui.toast(t(L("Die Saisons konnten nicht gelesen werden.", "The seasons could not be read.")), "error");
    }
    const f = defaults(info);
    const opts = options(info);
    let clubs = [];
    const body = h("div", { class: "rlch-new" });
    const field = (label, control) => h("label", { class: "rlch-f" }, h("span", null, t(label)), control);
    const pick = (key, list) => kit.select({ value: f[key], key: "hist/" + key, options: list.map((o) => ({ value: o.value, label: t(o.label) })), onChange: (v) => ((f[key] = list.find((o) => String(o.value) === String(v)).value), draw()) });
    async function load() {
      clubs = await ctx.invoke("clubs", { era: f.era, region: f.region }).catch(() => []);
      if (!clubs.some((c) => c.key === f.club)) f.club = clubs[0] ? clubs[0].key : "";
      draw();
    }
    function draw() {
      const s = info.seasons.find((x) => x.key === f.era);
      const c = clubs.find((x) => x.key === f.club);
      const top = body.querySelector(".rlch-clubs");
      const at = top ? top.scrollTop : 0;
      body.replaceChildren(
        h("div", { class: "rlch-seasons" }, info.seasons.map((x) => h("button", { class: ["rlch-s", x.key === f.era && "on"], "data-focus-key": "hist/s/" + x.key, onclick: () => ((f.era = x.key), x.regions.includes(f.region) || (f.region = x.regions[0]), load()) }, h("b", null, x.label), h("small", null, x.start.slice(0, 4))))),
        h("p", { class: "rlch-about" }, t(ABOUT[f.era]), " ", h("span", null, `${day(s.start)} – ${day(s.end)}`)),
        kit.pills({ items: s.regions.map((r) => ({ id: r, title: t(REGION[r]) })), value: f.region, key: "hist/r", onSelect: (r) => ((f.region = r), load()) }),
        h(
          "div",
          { class: "rlch-cols" },
          h("div", { class: "rlch-clubs" }, clubs.map((x) => h("button", { class: ["rlch-c", x.key === f.club && "on"], "data-focus-key": "hist/c/" + x.key, onclick: () => ((f.club = x.key), draw()) }, x.logo ? crestImg(x.logo) : h("i"), h("span", null, h("b", null, x.name), h("small", null, x.players.slice(0, 3).map((p) => p.name).join(", "))), h("em", null, String(x.strength))))),
          h(
            "div",
            { class: "rlch-form" },
            c ? h("div", { class: "rlch-pick" }, c.logo ? crestImg(c.logo) : null, h("div", null, h("b", null, c.name), c.players.map((p) => h("small", null, `${p.name} · ${p.rating}`)))) : null,
            field(L("Karriere", "Career"), pick("mode", opts.mode)),
            field(L("Dein Name", "Your name"), kit.input({ value: f.playerName, maxLength: 24, key: "hist/name", placeholder: t(f.mode === "player" ? L("Du", "You") : L("Manager", "Manager")), onInput: (v) => (f.playerName = v) })),
            field(L("Land", "Country"), kit.select({ value: f.playerNation, key: "hist/nation", options: [{ value: "", label: t(L("Keine Angabe", "Not set")) }, ...nations().map((n) => ({ value: n, label: (get("nationText") && get("nationText")(n)) || n }))], onChange: (v) => (f.playerNation = v) })),
            f.mode === "player" ? field(L("Alter", "Age"), kit.slider({ value: f.playerAge, min: 15, max: 30, step: 1, key: "hist/age", onChange: (v) => (f.playerAge = v) })) : null,
            f.mode === "player" ? field(L("Startstärke", "Starting rating"), kit.slider({ value: f.playerRating, min: info.rating.min, max: info.rating.max, step: 1, key: "hist/rating", onChange: (v) => (f.playerRating = v) })) : null,
            field(L("Kader", "Rosters"), pick("rosters", opts.rosters)),
            h("p", { class: "rlch-note" }, t(ROSTERS[f.rosters])),
            field(L("Serienlänge", "Series length"), pick("seriesLength", opts.seriesLength)),
            field(L("Schwierigkeit", "Difficulty"), pick("difficulty", opts.difficulty)),
            field(L("Bots", "Bots"), pick("eraBots", opts.eraBots)),
            field(L("Spiellänge", "Match length"), pick("matchLength", opts.matchLength))
          )
        )
      );
      body.querySelector(".rlch-clubs").scrollTop = at;
    }
    const o = ctx.ui.overlay({
      kind: "full",
      kicker: "RLCS History",
      title: t(L("Neue Karriere", "New career")),
      render: (el) => el.append(body),
      buttons: [
        { label: L("Abbrechen", "Cancel") },
        {
          label: L("Karriere starten", "Start the career"),
          kind: "gold",
          onClick: async () => {
            if (!f.club) return false;
            const r = await create(f);
            if (!r) return false;
            openSave(r.id);
          },
        },
      ],
    });
    load();
    return o;
  }
  /** the new save, opened the way the game opens one */
  async function openSave(id) {
    const hub = window.hub;
    try {
      const press = (data) => {
        const b = h("button", { hidden: true });
        Object.assign(b.dataset, data);
        (document.querySelector("#app") || document.body).append(b);
        b.click();
        b.remove();
      };
      press({ action: "pre-load" });
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 150));
        if ((get("preSaves") || []).some((s) => s.id === id)) {
          ctx.game.set("preLoadPick", id);
          return press({ action: "pre-open", id });
        }
      }
      if (hub && hub.loadSave) await hub.loadSave(id), ctx.game.refresh();
    } catch (e) {
      ctx.log.warn("the new career could not be opened by itself:", e);
    }
  }

  // ------------------------------------------------------------------ the game's own pages: what an event is called

  // the game writes "LCQ" on everything that is no title, and "O5" on Season 5's league
  const say = (name, fn) => {
    try {
      ctx.hooks.around("hub:" + name, (next, ev, ...rest) => (ev && ev.key && is() ? fn(ev, () => next(ev, ...rest)) : next(ev, ...rest)), { priority: 50 });
    } catch (e) {
      ctx.log.warn(`game part not found: ${name} (events of a recorded season keep the game's names there)`);
    }
  };
  say("evShort", (ev, next) => (ev.kind === "lcq" && V.typeOf(ev) !== "lcq" ? ev.name : next()));
  say("shortEventName", (ev, next) => {
    const s = SHORT[V.typeOf(ev)];
    return s ? s + (s === "R" ? (/(\d+)$/.exec(ev.key) || [])[1] || "" : "") : next();
  });
  say("eventMeaningHtml", (ev, next) => {
    const html = next();
    const m = MEANING[V.typeOf(ev)];
    return m && typeof html === "string" ? html.replace(/(class="ev-feeds">)[^<]*/, (_, a) => a + esc(t(m))) : html;
  });

  // ------------------------------------------------------------------ the season as a page

  const club = (c, id) => (c.teams || []).find((x) => x.id === id) || { id, name: "?" };
  const mark = (x) => (x.logo ? h("img", { class: "rlch-logo", src: src(x.logo), alt: "", loading: "lazy", style: light(x.logo) }) : h("i", { class: "rlch-logo" }));
  const side = (c, m, which) => {
    const id = which ? m.b : m.a;
    const x = id == null ? null : club(c, id);
    return h("div", { class: ["rlch-side", m.winner != null && (m.winner === id ? "win" : "lose"), id === c.userTeamId && "me"] }, x ? mark(x) : h("i", { class: "rlch-logo" }), h("b", null, x ? x.name : "–"), h("em", null, m.score ? String(m.score[which]) : ""));
  };
  const matchBox = (c, m) => h("div", { class: ["rlch-m", (m.a === c.userTeamId || m.b === c.userTeamId) && "mine"] }, side(c, m, 0), side(c, m, 1));
  const table = (c, rows, cut) => h("table", { class: "rlch-t" }, h("tbody", null, rows.map((r, i) => h("tr", { class: [r.id === c.userTeamId && "me", cut && i < cut && "in"] }, h("td", null, String(i + 1)), h("td", { class: "l" }, mark(club(c, r.id)), club(c, r.id).name), h("td", null, `${r.w}:${r.l}`), h("td", null, `${r.gw}:${r.gl}`)))));
  const roundName = (col, i) => t(ROUND[col.key] || ROUND.round, { n: i + 1 });

  function stageNode(c, s) {
    if (s.kind === "groups") return h("div", { class: "rlch-groups" }, s.groups.map((g) => kit.card({ title: s.groups.length > 1 ? t(L("Gruppe {g}", "Group {g}"), { g: g.name }) : t(STAGE[s.name] || STAGE.groups), body: table(c, g.table) })));
    if (s.kind === "swiss") return h("div", { class: "rlch-groups" }, kit.card({ title: STAGE.swiss, body: table(c, s.table) }), h("div", { class: "rlch-tree" }, s.rounds.map((r, i) => h("div", { class: "rlch-col" }, h("h4", null, t(ROUND.round, { n: i + 1 })), r.list.map((m) => matchBox(c, m))))));
    return h("div", { class: "rlch-tree" }, s.cols.map((col, i) => h("div", { class: "rlch-col" }, h("h4", null, roundName(col, i)), col.list.map((m) => matchBox(c, m)))));
  }
  const state = { ev: null };
  function eventsOf(c) {
    return (c.events || []).filter((e) => e && e.key && !e.qualificationSkipped);
  }
  function page(el) {
    const c = career();
    const evs = eventsOf(c);
    const now = evs.find((e) => e.id === state.ev) || evs.find((e) => e.stage === "groups" || e.stage === "playoffs") || evs.find((e) => e.stage === "pending") || evs[evs.length - 1];
    if (!now) return void el.append(kit.empty({ icon: "calendar", title: L("Keine Events", "No events") }));
    const st = V.stages(now, c.fixtures);
    const go = V.leadsTo(now, c.events);
    const place = (now.standings || []).find((r) => r.teamId === c.userTeamId);
    el.append(
      h(
        "div",
        { class: "rlch-page" },
        h("div", { class: "rlch-evs" }, evs.map((e) => h("button", { class: ["rlch-ev", e.id === now.id && "on", e.stage === "done" && "past"], "data-focus-key": "hist/ev/" + e.id, onclick: () => ((state.ev = e.id), ctx.ui.refresh()) }, h("b", null, e.name), h("small", null, `${day(e.startDate)}${e.championId != null ? " · " + club(c, e.championId).name : ""}`)))),
        h(
          "div",
          { class: "rlch-main" },
          h("h3", null, now.name),
          h("p", null, `${day(now.startDate)} – ${day(now.endDate)}`, place ? " · " + t(L("Platz {n}", "Place {n}"), { n: place.placement }) : "", now.open ? " · " + t(L("{n} Teams angemeldet", "{n} teams entered"), { n: now.open.field }) : ""),
          RLC.historical.realWinner(c.season, now) ? h("p", null, t(L("Damals gewannen {n}", "Back then {n} won"), { n: RLC.historical.realWinner(c.season, now) })) : null,
          go.length ? h("p", { class: "rlch-go" }, go.map((x) => (x.from ? t(L("Platz {a}–{b} → {e}", "Places {a}–{b} → {e}"), { a: x.from, b: x.take, e: x.name }) : x.take ? t(L("Top {n} → {e}", "Top {n} → {e}"), { n: x.take, e: x.name }) : t(L("Punkte für {e}", "Points towards {e}"), { e: x.name }))).join(" · ")) : null,
          st.length ? st.map((s) => stageNode(c, s)) : kit.empty({ icon: "bracket", title: now.open ? L("Du warst nicht dabei", "You were not in it") : L("Noch nicht ausgelost", "Not drawn yet"), size: "small" })
        )
      )
    );
  }
  ctx.ui.addTab({ id: "historical.season", section: "competitions", order: 2, title: { de: "RLCS History", en: "RLCS History" }, banner: "competitions", visible: () => is() && !!ctx.snapshot(), render: page });

  ctx.ui.addStyle(`
.rlch-new, .rlch-page { color: var(--rlc-text-1, #f3f4f6); }
.rlch-seasons { display: grid; grid-template-columns: repeat(8, 1fr); gap: 8px; }
.rlch-s { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--rlc-line-1, #2c313a); background: rgba(255,255,255,.03); color: inherit; text-align: left; cursor: pointer; }
.rlch-s small, .rlch-c small, .rlch-pick small, .rlch-ev small { color: var(--rlc-text-dim, #a3a6ad); }
.rlch-s.on, .rlch-c.on, .rlch-ev.on { border-color: var(--rlc-gold-2, #f2cf83); background: rgba(242,207,131,.12); }
.rlch-about { margin: 12px 0; } .rlch-about span { color: var(--rlc-text-dim, #a3a6ad); }
.rlch-cols { display: grid; grid-template-columns: 1fr 360px; gap: 18px; margin-top: 12px; }
.rlch-clubs { max-height: 48vh; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 8px; align-content: start; }
.rlch-c { display: grid; grid-template-columns: 36px 1fr auto; gap: 10px; align-items: center; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--rlc-line-1, #2c313a); background: rgba(255,255,255,.03); color: inherit; text-align: left; cursor: pointer; }
.rlch-c img, .rlch-c i { width: 36px; height: 36px; object-fit: contain; } .rlch-c span { min-width: 0; } .rlch-c b, .rlch-c small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rlch-c em, .rlch-side em { font-style: normal; font-weight: 700; }
.rlch-form { display: flex; flex-direction: column; gap: 10px; max-height: 48vh; overflow: hidden auto; padding-right: 8px; }
.rlch-f { display: grid; grid-template-columns: 110px minmax(0, 1fr); align-items: center; gap: 10px; } .rlch-f > * { min-width: 0; }
.rlch-note { margin: -4px 0 2px 120px; font-size: 13px; color: var(--rlc-text-dim, #a3a6ad); }
.rlch-pick { display: flex; gap: 12px; align-items: center; } .rlch-pick img { width: 64px; height: 64px; object-fit: contain; } .rlch-pick small { display: block; }
.rlch-page { display: grid; grid-template-columns: 300px 1fr; gap: 20px; }
.rlch-evs { display: flex; flex-direction: column; gap: 6px; }
.rlch-ev { display: block; padding: 8px 12px; border-radius: 10px; border: 1px solid var(--rlc-line-1, #2c313a); background: rgba(255,255,255,.03); color: inherit; text-align: left; cursor: pointer; } .rlch-ev b, .rlch-ev small { display: block; } .rlch-ev.past b { font-weight: 500; }
.rlch-main { min-width: 0; } .rlch-main h3 { margin: 0; font-size: 22px; } .rlch-main p { margin: 4px 0 12px; color: var(--rlc-text-dim, #a3a6ad); } .rlch-main p.rlch-go { color: var(--rlc-gold-2, #f2cf83); }
.rlch-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; margin-bottom: 18px; }
.rlch-t { width: 100%; border-collapse: collapse; } .rlch-t td { padding: 5px 8px; text-align: center; border-bottom: 1px solid var(--rlc-line-1, #2c313a); } .rlch-t td.l { text-align: left; } .rlch-t tr.me td { color: var(--rlc-gold-2, #f2cf83); font-weight: 700; }
.rlch-logo { width: 20px; height: 20px; object-fit: contain; display: inline-block; vertical-align: middle; margin-right: 8px; }
.rlch-tree { display: flex; gap: 16px; overflow-x: auto; padding-bottom: 10px; margin-bottom: 18px; } .rlch-col { min-width: 210px; display: flex; flex-direction: column; justify-content: space-around; gap: 8px; } .rlch-col h4 { margin: 0 0 4px; font-size: 13px; color: var(--rlc-text-dim, #a3a6ad); }
.rlch-m { border: 1px solid var(--rlc-line-1, #2c313a); border-radius: 8px; background: rgba(255,255,255,.03); } .rlch-m.mine { border-color: var(--rlc-gold-2, #f2cf83); }
.rlch-side { display: flex; align-items: center; padding: 5px 8px; } .rlch-side b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; } .rlch-side.win b { font-weight: 700; } .rlch-side.lose { opacity: .55; }
`);

  if (typeof RLC !== "undefined")
    RLC.historical = {
      is,
      now: () => ctx.snapshot(),
      /** the name of a season: "Season 5", "2021/22"; null in a normal career */
      label: (n) => (ctx.snapshot() && (ctx.snapshot().labels || {})[n]) || null,
      stages: V.stages,
      leadsTo: V.leadsTo,
      /** who won an event for real, once it is played here: "Gale Force eSports (ViolentPanda, Kaydop, Turbopolsa)", or null */
      realWinner: (season, ev) => (ev && ev.stage === "done" && ctx.snapshot() && (ctx.snapshot().real || {})[`${season}/${ev.key}`]) || null,
      call: (a, p) => ctx.invoke(a, p),
      on: (name, fn) => ctx.on(name, fn),
      text: { REGION, STAGE, ROUND, ABOUT, TYPE, MEANING, ROSTERS },
      typeOf: V.typeOf,
      /** "RLCS", "RLRS", "Qualifier" ...: an event ({ key, kind }) in short */
      typeName,
      options,
      defaults,
      create,
      crestImg,
      openNew,
    };
};
