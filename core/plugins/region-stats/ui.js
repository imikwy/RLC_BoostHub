"use strict";

/**
 * World stats (game window): one leaderboard for every region and a profile page per player.
 * Reads the career the game window already has (S.career); writes nothing.
 *
 *   home     filters (region, season / career, totals / per game), the stat pills, a search and the table
 *   player   photo, club, rating, the player's numbers with places, every season as a bar, titles, awards,
 *            records and ranked (the last three from main.js, which reads the other features)
 */
module.exports = function activate(ctx) {
  // lib.js runs first in the game window and leaves itself on ctx; in Node (tests) it is required
  let lib = ctx.regionStatsLib;
  if (!lib && typeof require === "function") {
    try {
      lib = require("./lib");
    } catch (e) {
      lib = null;
    }
  }
  if (!lib) {
    ctx.log.error("lib.js did not load: World stats stay off");
    return;
  }
  const { h, clear, keepFocus } = ctx.dom;
  const kit = ctx.ui.kit;
  const icon = ctx.icon;
  const t = (x, vars) => ctx.t(x, vars);
  const L = (de, en) => ({ de, en });
  const TAB = "region-stats.main";
  const PAGE = 100;

  const STAT_LABEL = {
    goals: L("Tore", "Goals"),
    assists: L("Vorlagen", "Assists"),
    saves: L("Paraden", "Saves"),
    shots: L("Schüsse", "Shots"),
    mvps: L("MVPs", "MVPs"),
    games: L("Spiele", "Games played"),
    wins: L("Siege", "Wins"),
    losses: L("Niederlagen", "Losses"),
  };
  const STAT_SHORT = { ...STAT_LABEL, games: L("Spiele", "Games") };

  const TITLE_LABEL = {
    worlds_champion: L("Weltmeister", "World Champion"),
    major_champion: L("Major-Sieger", "Major Champion"),
    season_champion: L("Saisonsieger", "Season Champion"),
    regional_champion: L("Regionalmeister", "Regional Champion"),
    solo_champion: L("1v1-Meister", "1v1 Champion"),
    worlds_finalist: L("WM-Finalist", "Worlds Finalist"),
    major_finalist: L("Major-Finalist", "Major Finalist"),
    season_finalist: L("Saisonfinalist", "Season Finalist"),
    regional_finalist: L("Regionalfinalist", "Regional Finalist"),
    worlds_elite: L("WM-Elite", "Worlds Elite"),
    major_elite: L("Major-Elite", "Major Elite"),
    season_elite: L("Saison-Elite", "Season Elite"),
    worlds_contender: L("WM-Teilnahme", "Worlds Contender"),
    major_contender: L("Major-Teilnahme", "Major Contender"),
    wildcard_contender: L("Wildcard-Teilnahme", "Wildcard Contender"),
    contender: L("RLCS-Teilnahme", "RLCS Contender"),
    challenger: L("Challenger", "Challenger"),
    // the kinds our own plugins add: 1v1 and 2v2 (titles) and the golden awards (awards)
    rlc1v1_worlds: L("1v1-Weltmeister", "1v1 World Champion"),
    rlc2v2_worlds: L("2v2-Weltmeister", "2v2 World Champion"),
    rlc1v1_open: L("1v1-Regionalmeister", "1v1 Regional Champion"),
    rlc2v2_open: L("2v2-Regionalmeister", "2v2 Regional Champion"),
    awards_superwheel: L("Super Wheel d'Or", "Super Wheel d'Or"),
    awards_wheel: L("Wheel d'Or", "Wheel d'Or"),
    awards_striker: L("Golden Striker", "Golden Striker"),
    awards_playmaker: L("Golden Playmaker", "Golden Playmaker"),
    awards_savior: L("Golden Savior", "Golden Savior"),
    awards_regional: L("Regional MVP", "Regional MVP"),
    awards_ascent: L("Golden Ascent", "Golden Ascent"),
    awards_rookie: L("Rookie der Saison", "Rookie of the Year"),
  };
  const titleLabel = (k) => (TITLE_LABEL[k] ? t(TITLE_LABEL[k]) : String(k).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));
  const GOLD_TITLES = new Set(["worlds_champion", "major_champion", "season_champion", "regional_champion", "solo_champion", "rlc1v1_worlds", "rlc2v2_worlds", "awards_superwheel", "awards_wheel"]);

  // ------------------------------------------------------------------ data (cached per career day)

  const snap = () => ctx.game.snapshot() || {};
  const career = () => {
    const s = ctx.game.snapshot();
    if (!(s && s.career && s.career.teams && s.career.players)) return null;
    return typeof ctx.game.history === "function" ? ctx.game.history() : s.career;
  };
  const estimateOn = () => ctx.settings.get("estimate") !== false;

  let cache = null;
  function data() {
    const c = career();
    if (!c) return null;
    const nations = (ctx.snapshot() || {}).nationRegion || {};
    let played = 0;
    for (const f of c.fixtures || []) if (f && f.played) played++;
    const key = [c.userTeamId, c.season, c.currentDate, played, (c.seasonHistory || []).length, (c.players || []).length, estimateOn(), Object.keys(nations).length].join("|");
    if (cache && cache.key === key && cache.career === c) return cache.data;
    let d = null;
    try {
      d = lib.compute(c, { estimate: estimateOn(), regionOf: (n) => nations[n] || null });
    } catch (e) {
      ctx.log.error("World stats could not read the career:", e);
      d = null;
    }
    cache = { key, career: c, data: d, boards: new Map() };
    return d;
  }
  /** a board, cached with the data */
  function boardOf(q) {
    const d = data();
    if (!d) return null;
    const k = [q.region || "all", q.period, q.view, q.stat].join("|");
    if (!cache.boards.has(k)) cache.boards.set(k, lib.board(d, q));
    return cache.boards.get(k);
  }

  // the filters stay while the game runs
  const R = { region: "all", period: "season", view: "total", stat: "goals", query: "", limit: PAGE, metric: "goals" };

  // ------------------------------------------------------------------ helpers

  const fmt = (n) => ctx.ui.number(n);
  function fmtValue(v, stat, perGame) {
    if (!perGame || stat === "games") return fmt(Math.round(v));
    if (stat === "wins") return `${Math.round(v * 100)} %`;
    return (Math.round(v * 100) / 100).toFixed(2);
  }
  const perGameText = (line, stat) => (line.games ? (line[stat] / line.games).toFixed(2) : "0.00");
  const regionById = (id) => {
    const d = data();
    return d && id ? d.regions.find((r) => r.id === id) || null : null;
  };
  const regionName = (id) => {
    const r = regionById(id);
    return r ? t({ en: r.name }) : t(L("Ohne Region", "No region"));
  };
  const regionShort = (id) => {
    const r = regionById(id);
    return r ? r.short : "–";
  };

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
    const box = h("span", { class: "xr-crest", style: { width: size + "px", height: size + "px" } });
    const text = () => {
      clear(box);
      box.classList.add("txt");
      if (ctx.ui.asset("misc")) box.classList.add("rlc-ph-org");
      box.style.fontSize = Math.max(8, Math.round(size * 0.32)) + "px";
      box.textContent = String((team && (team.abbrev || team.name)) || "–").slice(0, 3).toUpperCase();
    };
    if (team && team.logo) {
      const img = h("img", { src: logoUrl(team.logo), alt: "", draggable: "false" });
      img.addEventListener("error", text);
      box.append(img);
    } else text();
    return box;
  }

  /** the player's photo: the user's own picture, else the game's photo of the pro, else our silhouette */
  function face(p, size) {
    const s = snap();
    const avatar = p.isUser ? (s.social && s.social.profile && s.social.profile.avatar) || (s.career && s.career.profile && s.career.profile.avatar) : null;
    const ph = !avatar && s.photoById ? s.photoById[p.id] : null;
    const src = avatar || (ph ? ph.src || (ph.file ? "players/" + encodeURI(ph.file) : null) : null);
    const box = h("span", { class: ["xr-face", p.isUser && "me"], style: { width: size + "px", height: size + "px" } });
    if (ctx.ui.asset("misc")) box.classList.add("rlc-ph-player");
    else box.append(h("span", { class: "xr-initials", style: { fontSize: Math.round(size * 0.36) + "px" } }, initialsOf(p.name)));
    if (src) {
      const img = h("img", { src, alt: "", draggable: "false", decoding: "async", style: ph ? { objectPosition: `${ph.x == null ? 50 : ph.x}% ${ph.y == null ? 50 : ph.y}%` } : null });
      img.addEventListener("error", () => img.remove());
      box.append(img);
    }
    return box;
  }
  function initialsOf(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : parts[0].slice(0, 2)).toUpperCase();
  }

  function statusChip(p) {
    if (p.retired) return h("span", { class: "xr-tag" }, t(L("Zurückgetreten", "Retired")));
    if (p.isUser) return h("span", { class: "xr-tag gold" }, t(L("Du", "You")));
    return null;
  }
  const estMark = (title) => h("span", { class: "xr-est", title: t(title || L("Teilweise geschätzt", "Partly estimated")) }, "≈");

  // ------------------------------------------------------------------ home: the leaderboard

  let homeHost = null;
  let boardHost = null;
  let homeApi = null; // the page's api: the stat switch and the state line go into the page head
  let statPillsEl = null;

  /** mark the pill with this focus key as the chosen one (the head's switch is drawn once, then only marked) */
  function markPills(el, key) {
    for (const b of el.querySelectorAll(".rlc-pill")) {
      const on = b.getAttribute("data-focus-key") === key;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    }
  }

  function drawHome(nav) {
    if (!homeHost || !homeHost.isConnected) return;
    keepFocus(homeHost, () => {
      clear(homeHost);
      const d = data();
      if (!d) {
        homeHost.append(kit.empty({ icon: "chart", title: L("Keine Karriere geladen", "No career loaded"), text: L("Lade eine Karriere, dann siehst du hier alle Spieler aller Regionen.", "Load a career to see every player of every region here.") }));
        return;
      }
      if (!d.regions.some((r) => r.id === R.region)) R.region = "all";
      const root = h("div", { class: "xr-root" });
      homeHost.append(root);
      // the head: the stats as the switch in the middle, the region's numbers as the line under the title
      if (homeApi && typeof homeApi.head === "function") {
        const def = { sub: summary(d) };
        if (statPillsEl && statPillsEl.isConnected) markPills(statPillsEl, "xr/stat/" + R.stat);
        else def.center = statPillsEl = statPills(nav);
        homeApi.head(def);
      } else root.append(statPills(nav), h("p", { class: "xr-summary" }, summary(d)));
      root.append(filters(nav));
      boardHost = h("div", { class: "xr-board-host" });
      root.append(boardHost);
      drawBoard(nav);
    });
  }

  function filters(nav) {
    const d = data();
    const regionSel = kit.select({
      value: R.region,
      key: "xr/region",
      options: [{ value: "all", label: L("Alle Regionen", "All regions") }].concat(d.regions.map((r) => ({ value: r.id, label: t({ en: r.name }) }))),
      onChange: (v) => {
        R.region = v;
        R.limit = PAGE;
        drawHome(nav);
      },
    });
    const seg = (items, value, key, onSelect) =>
      kit.pills({ key, value, className: "xr-seg", items: items.map(([id, title]) => ({ id, title })), onSelect: (id) => value !== id && onSelect(id) });
    const search = kit.input({
      value: R.query,
      key: "xr/search",
      maxLength: 32,
      placeholder: L("Spieler, Club oder Nation suchen", "Search a player, club or nation"),
      onInput: (v) => {
        R.query = v;
        R.limit = PAGE;
        drawBoard(nav);
      },
    });
    // the filters in one row, no frame (like Ranked's leaderboards): two switches, the region, the search
    return h(
      "div",
      { class: "xr-filters" },
      seg([["season", L("Saison", "Season")], ["career", L("Karriere", "Career")]], R.period, "xr/period", (id) => {
        R.period = id;
        R.limit = PAGE;
        drawHome(nav);
      }),
      seg([["total", L("Total", "Totals")], ["pergame", L("Pro Spiel", "Per game")]], R.view, "xr/view", (id) => {
        R.view = id;
        R.limit = PAGE;
        drawHome(nav);
      }),
      h("label", { class: "xr-dd" }, regionSel, icon("chevron", 16)),
      h("label", { class: "xr-search" }, search)
    );
  }

  function statPills(nav) {
    return kit.pills({
      key: "xr/stat",
      className: "xr-stat-pills",
      value: R.stat,
      items: lib.BOARD_STATS.map((s) => ({ id: s, title: STAT_LABEL[s] })),
      onSelect: (id) => {
        R.stat = id;
        R.limit = PAGE;
        drawHome(nav);
      },
    });
  }

  /** the line under the title: the period, the region and its numbers */
  function summary(d) {
    const r = regionById(R.region);
    const bits = [R.period === "season" ? t(L("Saison {s}", "Season {s}"), { s: d.seasonLabel }) : t(L("Karriere", "Career")), r ? t({ en: r.name }) : t(L("Alle Regionen", "All regions"))];
    if (r) {
      if (r.id === d.userRegion) bits[1] += " (" + t(L("deine Region", "your region")) + ")";
      bits.push(t(L("{n} Clubs", "{n} clubs"), { n: r.teams }), t(L("{n} Spieler unter Vertrag", "{n} players with a club"), { n: r.active }));
      if (r.free) bits.push(t(L("{n} vereinslos", "{n} free agents"), { n: r.free }));
      if (r.retired) bits.push(t(L("{n} zurückgetreten", "{n} retired"), { n: r.retired }));
    } else {
      const active = d.regions.reduce((s, x) => s + x.active, 0);
      bits.push(t(L("{n} Regionen", "{n} regions"), { n: d.regions.length }), t(L("{n} Spieler unter Vertrag", "{n} players with a club"), { n: active }));
      const free = d.players.filter((p) => p.free).length;
      if (free) bits.push(t(L("{n} vereinslos", "{n} free agents"), { n: free }));
      const retired = d.players.filter((p) => p.retired).length;
      if (retired) bits.push(t(L("{n} zurückgetreten", "{n} retired"), { n: retired }));
    }
    const est = d.estimate && (r ? r.estimated : d.regions.some((x) => x.estimated));
    if (est) bits.push("≈ " + t(L("enthält geschätzte Werte", "includes estimates")));
    return bits.join("  ·  ");
  }

  /** the rows to show: the board, or with a search every matching player (also those without games) */
  function rowsNow(b) {
    const d = data();
    if (!R.query.trim()) return b.rows;
    const found = lib.search(b.rows, R.query, d.teams);
    const onBoard = new Set(found.map((r) => r.p.id));
    const extra = lib
      .search(
        d.players.filter((p) => !onBoard.has(p.id) && (R.region === "all" || p.region === R.region)).map((p) => ({ p, line: p[R.period], games: p[R.period].games, value: lib.valueOf(p[R.period], R.stat, R.view === "pergame"), rank: null, est: 0 })),
        R.query,
        d.teams
      )
      .sort((a, b2) => b2.value - a.value || a.p.name.localeCompare(b2.p.name));
    return found.concat(extra);
  }

  function drawBoard(nav) {
    if (!boardHost || !boardHost.isConnected) return;
    const d = data();
    const b = boardOf({ region: R.region, period: R.period, view: R.view, stat: R.stat });
    clear(boardHost);
    if (!d || !b) return;
    const perGame = R.view === "pergame";
    const rows = rowsNow(b);
    const shown = rows.slice(0, R.limit);
    // one slim line on top of the table card: how many, what the value means, the notes behind a quiet button
    const what = perGame && R.stat !== "games" ? (R.stat === "wins" ? t(L("Siegquote (Serien)", "Win rate (series)")) : t(L("pro Spiel", "per game"))) : null;
    const head = h(
      "div",
      { class: "xr-board-head" },
      h("span", { class: "xr-count" }, [R.query.trim() ? t(L("{n} Treffer", "{n} found"), { n: fmt(rows.length) }) : t(L("{n} Spieler", "{n} players"), { n: fmt(b.total) }), what].filter(Boolean).join("  ·  "))
    );
    // the head stays, only the rows scroll (inside the card, not the page)
    const table = h("div", { class: "xr-table", role: "list" });
    const rowsBox = h("div", { class: "xr-rows" });
    table.append(
      h(
        "div",
        { class: "xr-th" },
        h("span", { class: "c-rank" }, "#"),
        h("span", { class: "c-player" }, t(L("Spieler", "Player"))),
        h("span", { class: "c-club" }, t(L("Club", "Club"))),
        h("span", { class: "c-region" }, t(L("Region", "Region"))),
        h("span", { class: "c-games" }, t(L("Spiele", "Games"))),
        h("span", { class: "c-val" }, t(STAT_SHORT[R.stat]), perGame && R.stat !== "games" ? (R.stat === "wins" ? " %" : " / " + t(L("Spiel", "game"))) : "")
      )
    );
    if (!shown.length) {
      rowsBox.append(
        kit.empty({
          size: "inline",
          text: R.query.trim()
            ? L("Niemand gefunden.", "Nobody found.")
            : R.period === "season"
            ? L("In dieser Saison hat hier noch niemand gespielt.", "Nobody has played here this season yet.")
            : L("Hier hat noch niemand gespielt.", "Nobody has played here yet."),
        })
      );
    }
    for (const r of shown) rowsBox.append(rowEl(r, d, perGame, nav));
    table.append(rowsBox);
    boardHost.append(h("div", { class: "xr-board" }, head, table));
    const foot = [];
    if (rows.length > shown.length) {
      foot.push(
        kit.button(t(L("Weitere {n} zeigen", "Show {n} more"), { n: Math.min(PAGE, rows.length - shown.length) }), {
          small: true,
          key: "xr/more",
          onClick: () => {
            R.limit += PAGE;
            keepFocus(boardHost, () => drawBoard(nav));
          },
        })
      );
    }
    const notes = [];
    // per game: the threshold matters for reading the table, so it stays in sight (one short line in the head)
    if (b.minGames) head.append(h("span", { class: "xr-min" }, t(L("Pro Spiel zählt ab {n} Spielen (ein Drittel der meisten Spiele).", "Per game counts from {n} games (a third of the most games)."), { n: b.minGames })));
    if (d.estimate && d.regions.some((x) => x.estimated))
      notes.push(
        t(
          L(
            "≈ Teilweise geschätzt: Das Spiel führt Tore, Paraden und MVPs nur für deine Region und die internationalen Turniere. Für die Serien der anderen Regionen kennt es nur das Resultat. Daraus, aus der Wertung der Spieler und dem Schnitt der echten Spiele schätzt die Weltstatistik die Werte, immer gleich. Abschaltbar unter Plugins → Weltstatistik.",
            "≈ Partly estimated: the game keeps goals, saves and MVPs only for your region and the international events. For the series of the other regions it knows only the result. From that, the players' ratings and the average of the real games World stats estimates the numbers, always the same. Can be turned off under Plugins → World stats."
          )
        )
      );
    if (!d.estimate) notes.push(t(L("Schätzungen sind aus: andere Regionen zählen nur internationale Turniere.", "Estimates are off: other regions count the international events only.")));
    if (d.unknownRegion && R.region === "all") notes.push(t(L("{n} Spieler ohne bekannte Region erscheinen nur unter «Alle Regionen».", "{n} players without a known region show only under \"All regions\"."), { n: d.unknownRegion }));
    // "show more" at the end of the rows; the notes behind one quiet link (the page does not grow)
    if (foot.length) rowsBox.append(h("div", { class: "xr-more" }, foot));
    if (notes.length) {
      head.append(
        h(
          "button",
          {
            class: "xr-info",
            "data-focus-key": "xr/info",
            onclick: () =>
              ctx.ui.overlay({
                kicker: L("Weltstatistik", "World stats"),
                title: L("Woher die Zahlen kommen", "Where the numbers come from"),
                dismiss: true,
                render: (body) => body.append(...notes.map((n) => h("p", { class: "xr-note" }, n))),
              }),
          },
          d.estimate ? t(L("≈ Was ist geschätzt?", "≈ What is estimated?")) : t(L("Hinweise", "Notes"))
        )
      );
    }
  }

  function rowEl(r, d, perGame, nav) {
    const p = r.p;
    const team = p.teamId != null ? d.teams[p.teamId] : null;
    return h(
      "button",
      {
        class: ["xr-tr", r.rank === 1 && "first", p.isUser && "mine", p.retired && "retired"],
        role: "listitem",
        "data-focus-key": "xr/p/" + p.id,
        onclick: () => nav.open("player", { id: p.id }),
      },
      h("span", { class: "c-rank" }, h("span", { class: ["xr-rank", r.rank != null && r.rank <= 3 && "p" + r.rank] }, r.rank == null ? "–" : String(r.rank))),
      h("span", { class: "c-player" }, face(p, 30), h("span", { class: "xr-name" }, p.name), statusChip(p)),
      h("span", { class: "c-club" }, team ? [crest(team, 24), h("span", { class: "xr-club" }, team.name)] : h("span", { class: "xr-club dim" }, p.retired ? "–" : t(L("Vereinslos", "Free agent")))),
      h("span", { class: "c-region" }, p.region ? h("span", { title: regionName(p.region) }, regionName(p.region)) : h("span", { class: "dim" }, "–")),
      h("span", { class: "c-games num" }, fmt(r.games)),
      h("span", { class: "c-val num" }, r.est ? estMark() : null, fmtValue(r.value, R.stat, perGame))
    );
  }

  // ------------------------------------------------------------------ the player page

  const extrasCache = new Map();

  function drawPlayer(body, params, nav, api) {
    const d = data();
    const p = d && d.players.find((x) => x.id === params.id);
    if (!p) {
      body.append(kit.empty({ icon: "user", title: L("Spieler nicht gefunden", "Player not found") }));
      return;
    }
    const host = h("div", { class: "xr-root xr-profile" });
    body.append(host);
    let alive = true;
    // the period is the page's switch: in the head's middle when there is a head
    const inHead = !!(api && typeof api.head === "function");
    let pp = null;
    const draw = () => {
      if (!alive || !host.isConnected) return;
      if (inHead) {
        if (pp && pp.isConnected) markPills(pp, "xr/pp/" + R.period);
        else api.head({ center: (pp = periodBar(draw)), sub: t(L("Spielerprofil", "Player profile")) });
      }
      keepFocus(host, () => {
        clear(host);
        host.append(hero(p, d, api), inHead ? null : periodBar(draw), tiles(p, d), h("div", { class: "xr-cols" }, chartCard(p, draw), achievementsCard(p)));
      });
    };
    draw();
    if (!extrasCache.has(p.id)) {
      ctx
        .invoke("extras", { id: p.id })
        .then((x) => {
          extrasCache.set(p.id, x || {});
          draw();
        })
        .catch(() => extrasCache.set(p.id, {}));
    }
    return () => {
      alive = false;
    };
  }

  function hero(p, d, api) {
    const team = p.teamId != null ? d.teams[p.teamId] : null;
    const facts = [];
    if (p.nation) facts.push(t({ en: p.nation }));
    if (p.age != null) facts.push(t(L("{n} Jahre", "{n} years old"), { n: p.age }));
    return h(
      "div",
      { class: ["xr-hero", p.isUser && "mine"] },
      face(p, 128),
      h(
        "div",
        { class: "xr-hero-text" },
        h("div", { class: "xr-eyebrow" }, t(L("Spielerprofil", "Player profile")), statusChip(p)),
        api && typeof api.head === "function" ? null : h("h2", null, p.name),
        facts.length ? h("div", { class: "xr-facts" }, facts.join("  ·  ")) : null,
        h(
          "div",
          { class: "xr-hero-chips" },
          h("span", { class: "xr-pill-info" }, team ? [crest(team, 26), h("b", null, team.name)] : h("b", null, p.retired ? t(L("Zurückgetreten", "Retired")) : t(L("Vereinslos", "Free agent")))),
          h("span", { class: "xr-pill-info" }, icon("globe", 16), h("b", null, regionName(p.region)))
        )
      ),
      p.rating != null ? h("div", { class: "xr-rating" }, h("b", { class: "num" }, String(p.rating)), h("span", null, t(L("Wertung", "Rating")))) : null
    );
  }

  function periodBar(redraw) {
    return h(
      "div",
      { class: "xr-period" },
      kit.pills({
        key: "xr/pp",
        className: "xr-pp",
        value: R.period,
        items: [
          { id: "season", title: L("Diese Saison", "This season") },
          { id: "career", title: L("Karriere", "Career") },
        ],
        onSelect: (id) => {
          R.period = id;
          redraw();
        },
      })
    );
  }

  function tiles(p, d) {
    const line = p[R.period];
    const places = lib.placesOf(d, p.id, R.period, false);
    const place = (stat) => {
      const pl = places[stat];
      if (!pl || pl.world == null) return "";
      return pl.region != null && p.region ? t(L("#{w} weltweit · #{r} {reg}", "#{w} world · #{r} {reg}"), { w: pl.world, r: pl.region, reg: regionShort(p.region) }) : t(L("#{w} weltweit", "#{w} world"), { w: pl.world });
    };
    const series = line.wins + line.losses;
    const tile = (stat, sub, gold) =>
      h(
        "div",
        { class: ["xr-tile", gold && "gold"] },
        h("span", null, t(STAT_LABEL[stat])),
        h("b", { class: "num" }, fmt(line[stat])),
        sub ? h("small", null, sub) : null,
        place(stat) ? h("em", null, place(stat)) : null
      );
    const est = R.period === "season" ? p.estSeason : p.estCareer;
    return h(
      "div",
      null,
      h(
        "div",
        { class: "xr-tiles" },
        tile("games", ""),
        tile("wins", series ? t(L("{n} % der Serien", "{n} % of series"), { n: Math.round((line.wins / series) * 100) }) : ""),
        tile("losses", ""),
        tile("goals", t(L("{n} pro Spiel", "{n} per game"), { n: perGameText(line, "goals") }), true),
        tile("assists", t(L("{n} pro Spiel", "{n} per game"), { n: perGameText(line, "assists") })),
        tile("saves", t(L("{n} pro Spiel", "{n} per game"), { n: perGameText(line, "saves") })),
        tile("shots", t(L("{n} pro Spiel", "{n} per game"), { n: perGameText(line, "shots") })),
        tile("mvps", t(L("{n} pro Spiel", "{n} per game"), { n: perGameText(line, "mvps") }))
      ),
      est
        ? h(
            "p",
            { class: "xr-note" },
            estMark(),
            t(L("{n} von {all} Spielen sind aus Serienresultaten geschätzt (Spiele in der eigenen Region, die das Spiel nur als Resultat führt).", "{n} of {all} games are estimated from series results (games in the player's region that the game keeps as results only)."), { n: fmt(est), all: fmt(line.games) })
          )
        : null
    );
  }

  function chartCard(p, redraw) {
    const metric = lib.STATS.includes(R.metric) ? R.metric : "goals";
    const years = p.years;
    const bars = h("div", { class: "xr-chart" });
    if (!years.length) bars.append(kit.empty({ size: "inline", text: L("Noch keine Spiele.", "No games yet.") }));
    else {
      const max = Math.max(1, ...years.map((y) => y.real[metric] + y.est[metric]));
      for (const y of years) {
        const real = y.real[metric];
        const est = y.est[metric];
        const all = real + est;
        bars.append(
          h(
            "div",
            { class: ["xr-bar", y.current && "now"], title: est ? t(L("{r} echt, {e} geschätzt", "{r} real, {e} estimated"), { r: fmt(real), e: fmt(est) }) : "" },
            h("b", { class: "num" }, est ? estMark() : null, fmt(all)),
            h(
              "span",
              { class: "xr-bar-col" },
              est ? h("i", { class: "est", style: { height: `${(est / max) * 100}%` } }) : null,
              h("i", { class: "real", style: { height: `${(real / max) * 100}%` } })
            ),
            h("small", null, y.label)
          )
        );
      }
    }
    return h(
      "div",
      { class: "xr-card xr-chart-card" },
      h("div", { class: "xr-card-h" }, t(L("Pro Saison", "By season"))),
      kit.pills({
        key: "xr/metric",
        value: metric,
        className: "xr-metric-pills",
        items: ["goals", "assists", "saves", "shots", "mvps", "games", "wins"].map((s) => ({ id: s, title: STAT_SHORT[s] })),
        onSelect: (id) => {
          R.metric = id;
          redraw();
        },
      }),
      bars
    );
  }

  function achievementsCard(p) {
    const ach = lib.achievements(p.titles);
    const x = extrasCache.get(p.id);
    const blocks = [];
    if (ach.length) {
      blocks.push(
        h(
          "div",
          { class: "xr-ach" },
          ach.map((a) =>
            h(
              "div",
              { class: ["xr-ach-i", GOLD_TITLES.has(a.k) && "gold"] },
              h("b", null, titleLabel(a.k), a.n > 1 ? h("span", { class: "xr-times num" }, `${a.n}×`) : null),
              a.years.length ? h("small", null, a.years.join(" · ")) : null
            )
          )
        )
      );
    }
    if (x && x.awards && x.awards.length) {
      blocks.push(
        h("div", { class: "xr-sub-h" }, t(L("Awards", "Awards"))),
        h(
          "div",
          { class: "xr-ach" },
          x.awards.map((a) => h("div", { class: "xr-ach-i gold" }, h("b", null, a.label ? t(a.label) : a.c), h("small", null, [a.year || t(L("Saison {n}", "Season {n}"), { n: a.season }), a.region ? regionShort(a.region) : null].filter(Boolean).join(" · "))))
        )
      );
    }
    if (x && x.records && x.records.length) {
      blocks.push(
        h("div", { class: "xr-sub-h" }, t(L("Rekordbuch", "Record book"))),
        h(
          "div",
          { class: "xr-recs" },
          x.records.map((r) =>
            h("div", { class: ["xr-rec", r.place === 1 && "gold"] }, h("span", { class: "num" }, `#${r.place}`), h("b", null, r.label ? t(r.label) : r.id), h("small", { class: "num" }, `${fmt(r.v)}${r.unit ? " " + t(r.unit) : ""}`))
          )
        )
      );
    }
    if (x && x.ranked) {
      const modes = [1, 2, 3].filter((m) => x.ranked[m]);
      blocks.push(
        h("div", { class: "xr-sub-h" }, t(L("Ranked", "Ranked"))),
        h(
          "div",
          { class: "xr-ranked" },
          modes.map((m) => {
            const r = x.ranked[m];
            return h("div", { class: "xr-rk" }, h("span", null, `${m}v${m}`), h("b", { class: "num" }, fmt(r.mmr)), h("small", null, [r.name ? t(r.name) : "", r.pos ? `#${fmt(r.pos)}` : ""].filter(Boolean).join(" · ")));
          })
        )
      );
    }
    if (!blocks.length) blocks.push(kit.empty({ size: "inline", text: x ? L("Noch keine Erfolge.", "No achievements yet.") : L("Erfolge werden gelesen …", "Reading achievements …") }));
    return h("div", { class: "xr-card xr-ach-card" }, h("div", { class: "xr-card-h" }, t(L("Erfolge", "Achievements"))), h("div", { class: "xr-ach-scroll" }, blocks));
  }

  // ------------------------------------------------------------------ the tab

  const nav = kit.subpages({
    tab: TAB,
    home(el, n, api) {
      homeApi = api || null;
      statPillsEl = null;
      homeHost = h("div", { class: "xr-home" });
      el.append(homeHost);
      drawHome(n);
      return () => {
        homeHost = null;
        boardHost = null;
        homeApi = null;
        statPillsEl = null;
      };
    },
    pages: {
      player: {
        title: (q) => {
          const d = data();
          const p = d && d.players.find((x) => x.id === q.id);
          return p ? p.name : "";
        },
        render: (body, q, n, api) => drawPlayer(body, q, n, api),
      },
    },
  });

  ctx.ui.addTab({
    id: TAB,
    section: "stats",
    order: 45,
    title: L("Weltstatistik", "World stats"),
    visible: () => !!career(),
    render: nav.render,
  });

  /** open a player's profile from anywhere (other plugins: ctx.ui.select is enough for the page itself) */
  ctx.regionStatsOpen = (id) => nav.open("player", { id: Number(id) });

  ctx.events.on("settings:changed", () => {
    cache = null;
    if (ctx.ui.page === TAB) ctx.ui.refresh();
  });
  ctx.events.on("game:history", () => {
    if (ctx.ui.page === TAB) ctx.ui.refresh();
  });
  ctx.events.on("game:career-loaded", () => {
    cache = null;
    extrasCache.clear();
  });

  // for the menu inside Rocket League (ingame/ui/p-stats.js)
  if (typeof RLC !== "undefined") RLC.regionStats = { lib, data, board: boardOf, extras: (id) => ctx.invoke("extras", { id }), fmtValue, titleLabel, STAT_LABEL, GOLD_TITLES };

  ctx.ui.addStyle(CSS);
};

const CSS = `
/* the leaderboard fills the page: only its rows scroll (the player page scrolls as usual) */
.rlc-host:not(.hidden):has(.xr-home) { display: flex; flex-direction: column; overflow: hidden; padding-bottom: 14px; }
.rlc-host:has(.xr-home) > .rlc-page { flex: 1 1 auto; min-height: 0; max-width: none; display: flex; flex-direction: column; }
.rlc-host:has(.xr-home) > .rlc-page > .rlc-page { flex: 1 1 auto; min-height: 0; max-width: none; display: flex; flex-direction: column; }
.xr-home { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.xr-home > .xr-root { flex: 1 1 auto; min-height: 0; }
.xr-board-host { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.xr-root { display: flex; flex-direction: column; gap: 18px; }
.xr-stat-pills, .xr-seg, .xr-pp { margin-bottom: 0; }
.xr-summary { margin: 0; color: var(--rlc-text-dim); font-size: 14px; }
.xr-est { display: inline-block; margin-right: 4px; color: var(--rlc-gold-2); opacity: .8; font-weight: 700; }

/* the filters in one row, no frame: two switches, the region as a dropdown pill, the search */
.xr-filters { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 14px 22px; }
.xr-dd { position: relative; display: inline-flex; align-items: center; }
.xr-dd .rlc-select { appearance: none; -webkit-appearance: none; min-width: 220px; height: 48px; padding: 0 46px 0 22px; border-radius: 999px; border: 1px solid rgba(255,255,255,.12); background: rgba(12,14,20,.72); color: var(--rlc-text); font: inherit; font-size: 15px; cursor: pointer; }
.xr-dd .rlc-select:hover, .xr-dd .rlc-select:focus-visible, .xr-dd .rlc-select.gp-focus { border-color: rgba(255,255,255,.3); }
.xr-dd .rlc-icon { position: absolute; right: 18px; pointer-events: none; transform: rotate(90deg); color: var(--rlc-text-dim); }
.xr-dd option { background: #12151c; color: var(--rlc-text); }
.xr-search { flex: 1 1 260px; display: flex; justify-content: flex-end; min-width: 0; }
.xr-search .rlc-input { width: 100%; max-width: 420px; height: 48px; padding: 0 22px; border-radius: 999px; border: 1px solid rgba(255,255,255,.12); background: rgba(12,14,20,.72); font-size: 15px; }
.xr-search .rlc-input:hover, .xr-search .rlc-input:focus, .xr-search .rlc-input.gp-focus { border-color: rgba(255,255,255,.3); outline: 0; }

/* the table: one card like Ranked's leaderboard, the head stays, the rows scroll inside it */
.xr-board { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; border-radius: 20px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.07); box-shadow: 0 18px 40px rgba(0,0,0,.25); overflow: hidden; }
.xr-board-head { flex: none; display: flex; align-items: center; gap: 16px; padding: 14px 30px 0; }
.xr-count { color: var(--rlc-text-dim); font-size: 14px; }
.xr-min { color: var(--rlc-text-faint); font-size: 13px; }
.xr-info { margin-left: auto; padding: 7px 16px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14); background: rgba(12,14,20,.55); color: var(--rlc-text-dim); font: inherit; font-size: 13.5px; cursor: pointer; }
.xr-info:hover, .xr-info:focus-visible, .xr-info.gp-focus { color: var(--rlc-text); border-color: rgba(255,255,255,.3); }
.xr-table { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding: 4px 22px 10px; }
.xr-rows { flex: 1 1 auto; min-height: 120px; display: flex; flex-direction: column; overflow-y: auto; }
.xr-rows::-webkit-scrollbar { width: 8px; }
.xr-rows::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.xr-th, .xr-tr { display: grid; grid-template-columns: 70px minmax(180px, 1.5fr) minmax(150px, 1.3fr) minmax(110px, 1fr) 90px 120px; align-items: center; gap: 12px; padding: 0 8px; }
.xr-th { flex: none; padding-top: 12px; padding-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,.07); font-size: 13px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--rlc-text-faint); }
.xr-tr { flex: none; width: 100%; min-height: 46px; padding-top: 6px; padding-bottom: 6px; border: 0; border-top: 1px solid rgba(255,255,255,.05); border-radius: 0; background: none; color: var(--rlc-text); text-align: left; font-size: 16px; transition: background var(--rlc-speed); }
.xr-rows > .xr-tr:first-child { border-top: 0; }
.xr-tr:hover, .xr-tr.gp-focus, .xr-tr:focus-visible { background: var(--rlc-gold-soft); }
.xr-tr.mine { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.xr-tr.mine .xr-name { color: var(--rlc-gold-2); }
.xr-tr.retired .xr-name { color: var(--rlc-text-dim); }
.c-rank { display: flex; justify-content: center; }
.c-games, .c-val { text-align: center; }
.c-player, .c-club, .c-region { display: flex; align-items: center; gap: 10px; min-width: 0; }
.c-region span, .xr-club { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.c-region { color: var(--rlc-text-dim); }
.c-games { color: var(--rlc-text-dim); font-family: var(--rlc-font-num); }
.xr-tr .c-val { font: 700 17px var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.xr-tr.first .c-val { color: var(--rlc-gold); }
/* places 1-3 as the leaderboard's badges */
.xr-rank { display: inline-grid; place-items: center; min-width: 32px; height: 22px; padding: 0 6px; border-radius: 7px; font: 700 15px var(--rlc-font-num); color: var(--rlc-text-dim); }
.xr-rank.p1, .xr-rank.p2, .xr-rank.p3 { font-size: 13px; font-weight: 800; }
.xr-rank.p1 { background: linear-gradient(180deg, #f3cd72, #c9962f); color: #3a2a07; }
.xr-rank.p2 { background: linear-gradient(180deg, #d6dbe2, #8e98a5); color: #1c2026; }
.xr-rank.p3 { background: linear-gradient(180deg, #d9a273, #9a6238); color: #2a1709; }
.xr-name { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.xr-tag { flex: none; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 650; color: var(--rlc-text-dim); border: 1px solid var(--rlc-line); }
.xr-tag.gold { background: var(--rlc-gold-soft); color: var(--rlc-gold); border-color: rgba(229,180,83,.45); }
.dim { color: var(--rlc-text-faint); }
.xr-more { display: flex; justify-content: center; padding: 10px 0 4px; }
.xr-note { margin: 0; color: var(--rlc-text-faint); font-size: 13px; line-height: 1.5; max-width: 1000px; }

.xr-crest { flex: none; display: inline-grid; place-items: center; }
.xr-crest img { max-width: 100%; max-height: 100%; object-fit: contain; filter: drop-shadow(0 2px 5px rgba(0,0,0,.45)); }
.xr-crest.txt { border-radius: 7px; background: var(--rlc-surface-3); border: 1px solid var(--rlc-line-2); color: var(--rlc-text); font-family: var(--rlc-font-num); font-weight: 700; }
.xr-face { flex: none; position: relative; display: inline-grid; place-items: center; border-radius: 50%; overflow: hidden; background-color: var(--rlc-surface-3); background-size: cover; background-position: center; border: 1px solid var(--rlc-line-2); }
.xr-face.me { border-color: var(--rlc-gold); }
.xr-face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.xr-initials { font-weight: 750; color: var(--rlc-text-dim); }
:host(.lite) .xr-crest img { filter: none; }

/* the player page: the hero stands free, the numbers without boxes, then two cards */
.xr-profile { gap: 24px; }
.xr-hero { position: relative; display: flex; align-items: center; gap: 30px; padding: 4px 4px 0; isolation: isolate; }
.xr-hero .xr-face { border-width: 2px; box-shadow: 0 14px 30px rgba(0,0,0,.5); }
.xr-hero-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.xr-eyebrow { display: flex; align-items: center; gap: 12px; font-size: 12.5px; font-weight: 650; letter-spacing: .12em; text-transform: uppercase; color: var(--rlc-gold); }
.xr-eyebrow .xr-tag { letter-spacing: 0; text-transform: none; }
.xr-hero h2 { margin: 0; font-size: clamp(28px, 3.6vh, 38px); font-weight: 800; letter-spacing: -.02em; line-height: 1.1; }
.xr-facts { color: var(--rlc-text-dim); font-size: 15px; }
.xr-hero-chips { display: flex; flex-wrap: wrap; gap: 10px 22px; margin-top: 2px; }
.xr-pill-info { display: inline-flex; align-items: center; gap: 10px; color: var(--rlc-text-dim); }
.xr-pill-info .rlc-icon { color: var(--rlc-gold); }
.xr-pill-info b { color: var(--rlc-text); font-weight: 700; font-size: 16px; }
.xr-rating { position: relative; flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 170px; padding: 10px 22px; isolation: isolate; }
.xr-rating::before { content: ""; position: absolute; z-index: -1; inset: -20% -10%; border-radius: 50%; background: radial-gradient(closest-side, rgba(240,199,104,.16), transparent); }
.xr-rating b { font: 800 56px/1 var(--rlc-font-num); color: var(--rlc-gold); text-shadow: 0 6px 24px rgba(0,0,0,.5); }
.xr-rating span { margin-top: 8px; font-size: 12.5px; font-weight: 650; letter-spacing: .08em; text-transform: uppercase; color: var(--rlc-text-dim); }
.xr-tiles { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 14px 28px; padding: 0 4px; }
.xr-tile { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.xr-tile > span { font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--rlc-text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.xr-tile b { font: 800 30px/1.1 var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.xr-tile small { color: var(--rlc-text-dim); font-size: 12.5px; }
.xr-tile em { font-style: normal; color: var(--rlc-gold-2); font-size: 12px; font-weight: 650; }
.xr-tile.gold b { color: var(--rlc-gold); }
.xr-profile > div > .xr-note { margin-top: 12px; padding: 0 4px; }
.xr-cols { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(320px, 1fr); gap: 24px; align-items: start; }
.xr-card { padding: 22px 30px 16px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); min-width: 0; }
.xr-card-h { margin-bottom: 12px; font-size: 19px; font-weight: 700; }
.xr-metric-pills { margin-bottom: 16px; }
.xr-metric-pills .rlc-pill { min-width: 0; height: 36px; padding: 0 14px; font-size: 14px; }
.xr-chart { display: flex; align-items: flex-end; gap: 12px; height: 220px; padding: 0 4px; overflow-x: auto; }
.xr-bar { flex: 0 0 auto; width: 64px; height: 100%; display: flex; flex-direction: column; align-items: center; gap: 6px; }
.xr-bar > b { font: 700 15px var(--rlc-font-num); white-space: nowrap; }
.xr-bar-col { flex: 1; width: 100%; display: flex; flex-direction: column; justify-content: flex-end; }
.xr-bar-col i { display: block; width: 100%; }
.xr-bar-col i.real { border-radius: 0 0 6px 6px; background: linear-gradient(180deg, #f3cf6b, #d9a943); }
.xr-bar-col i.real:first-child { border-radius: 6px; }
.xr-bar-col i.est { border-radius: 6px 6px 0 0; background: repeating-linear-gradient(135deg, rgba(229,180,83,.45) 0 6px, rgba(229,180,83,.22) 6px 12px); }
.xr-bar.now > b { color: var(--rlc-gold); }
.xr-bar small { font-size: 12px; color: var(--rlc-text-faint); white-space: nowrap; }
.xr-ach-scroll { max-height: 360px; overflow: auto; padding-right: 4px; }
/* achievements as rows with thin lines, no boxes */
.xr-ach { display: flex; flex-direction: column; }
.xr-ach-i { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid rgba(255,255,255,.07); }
.xr-ach-i:first-child { border-top: 0; }
.xr-ach-i b { font-size: 15.5px; font-weight: 700; display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.xr-ach-i small { color: var(--rlc-text-dim); font-size: 13px; text-align: right; }
.xr-ach-i.gold b { color: var(--rlc-gold-2); }
.xr-times { color: var(--rlc-text-dim); font-size: 13px; font-family: var(--rlc-font-num); }
.xr-sub-h { margin: 20px 0 6px; font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; color: var(--rlc-text-dim); }
.xr-recs { display: flex; flex-direction: column; }
.xr-rec { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid rgba(255,255,255,.07); }
.xr-rec:first-child { border-top: 0; }
.xr-rec span { color: var(--rlc-text-faint); font-weight: 700; }
.xr-rec b { font-size: 15px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.xr-rec small { color: var(--rlc-text); font: 700 15px var(--rlc-font-num); }
.xr-rec.gold span, .xr-rec.gold b { color: var(--rlc-gold-2); }
.xr-ranked { display: flex; flex-wrap: wrap; gap: 12px 40px; padding-top: 4px; }
.xr-rk { display: flex; flex-direction: column; gap: 2px; }
.xr-rk span { font-size: 11.5px; font-weight: 700; letter-spacing: .08em; color: var(--rlc-text-faint); }
.xr-rk b { font: 800 24px var(--rlc-font-num); }
.xr-rk small { color: var(--rlc-text-dim); font-size: 12.5px; }
@media (max-width: 1500px) { .xr-tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@media (max-width: 1250px) {
  .xr-th, .xr-tr { grid-template-columns: 52px minmax(150px, 1.4fr) minmax(120px, 1.2fr) 70px 70px 90px; }
  .c-region span { font-size: 13px; }
  .xr-cols { grid-template-columns: minmax(0, 1fr); }
  .xr-hero { flex-wrap: wrap; }
  .xr-search { flex-basis: 100%; justify-content: flex-start; }
}
`;
