"use strict";

/**
 * Archive (game window): every season, region and event of the career, the RLCS ranking of each season
 * and a page per team. Reads the career the game window already has (S.career); writes nothing.
 *
 *   events   list of events (left) · the selected event: standings and series (right)
 *   ranking  RLCS points of the season (left) · the selected club's season (right)
 *   teams    every club as a tile
 *   team     one club through all seasons (from any team name; ○ / Esc goes back to where you were)
 */
module.exports = function activate(ctx) {
  const lib = ctx.archivesLib;
  if (!lib) {
    ctx.log.error("lib.js did not load: the archive stays off");
    return;
  }
  const { h, clear, keepFocus } = ctx.dom;
  const icon = ctx.icon;
  const t = (x, vars) => ctx.t(x, vars);
  const L = (de, en) => ({ de, en });
  const TAB = "archives.main";

  ctx.i18n.add({ de: { "archives.view": "Ansicht" }, en: { "archives.view": "View" } });

  // ------------------------------------------------------------------ data (cached per career day)

  const career = () => {
    const s = ctx.game.snapshot();
    return s && s.career && s.career.teams ? (typeof ctx.game.history === "function" ? ctx.game.history() : s.career) : null;
  };
  let cacheKey = "";
  let cache = new Map();
  function sig(c) {
    const tv = tours();
    return [c.season, c.currentDate, (c.seasonHistory || []).length, (c.seasonHistory || []).filter((h) => h && h.teams).length, c.userTeamId, (c.events || []).filter((e) => e && e.stage === "done").length, tv ? tv.list.map((x) => x.id + x.status).join() + tv.archive.length : ""].join("|");
  }
  function shaped(n) {
    const c = career();
    if (!c) return null;
    const k = sig(c);
    if (k !== cacheKey) {
      cacheKey = k;
      cache = new Map();
    }
    const key = n == null ? c.season : n;
    if (!cache.has(key)) {
      try {
        cache.set(key, lib.season(c, key, tours()));
      } catch (e) {
        ctx.log.error("season " + key + " could not be read:", e);
        cache.set(key, null);
      }
    }
    return cache.get(key);
  }
  /** the tournaments plugin's events (its view in the snapshot): the circuit's cups, LANs, the user's own */
  function tours() {
    const S = ctx.game.has("S") ? ctx.game.get("S") : null;
    const v = S && S.rlcCore && S.rlcCore.plugins && S.rlcCore.plugins.tournaments;
    return v ? { list: v.list || [], archive: v.archive || [] } : null;
  }
  function seasonList() {
    const c = career();
    return c ? lib.seasons(c) : [];
  }

  // ------------------------------------------------------------------ page state

  const A = {
    view: null, // events | ranking | teams | team
    season: null,
    region: null,
    event: null,
    rankTeam: null,
    team: null,
    stack: [], // where "back" returns to
  };
  let root = null; // the drawn page
  const setting = (k, d) => {
    const v = ctx.settings.get(k);
    return v === undefined ? d : v;
  };
  const duelsOn = () => setting("duels", true) !== false;

  function startState() {
    const c = career();
    A.view = ["events", "ranking", "teams"].includes(setting("startView", "events")) ? setting("startView", "events") : "events";
    A.season = c ? c.season : null;
    A.region = setting("region", "all") === "mine" && c ? c.userRegion : "all";
    A.event = null;
    A.rankTeam = null;
    A.team = null;
    A.stack = [];
  }

  function snapshotState(focusKey) {
    const list = root && root.querySelector(".arc-list");
    const detail = root && root.querySelector(".arc-detail, .arc-scroll");
    return {
      view: A.view,
      season: A.season,
      region: A.region,
      event: A.event,
      rankTeam: A.rankTeam,
      team: A.team,
      focusKey,
      listTop: list ? list.scrollTop : 0,
      detailTop: detail ? detail.scrollTop : 0,
    };
  }

  /** go somewhere and remember where we came from */
  function go(change, fromEl) {
    const key = fromEl && fromEl.closest && fromEl.closest("[data-focus-key]") ? fromEl.closest("[data-focus-key]").getAttribute("data-focus-key") : null;
    A.stack.push(snapshotState(key));
    if (A.stack.length > 30) A.stack.shift();
    Object.assign(A, change);
    draw();
    const scroller = root && root.querySelector(".arc-scroll");
    if (scroller) scroller.scrollTop = 0;
  }

  function back() {
    const prev = A.stack.pop();
    if (!prev) return false;
    Object.assign(A, { view: prev.view, season: prev.season, region: prev.region, event: prev.event, rankTeam: prev.rankTeam, team: prev.team });
    draw();
    const list = root && root.querySelector(".arc-list");
    const detail = root && root.querySelector(".arc-detail, .arc-scroll");
    if (list) list.scrollTop = prev.listTop || 0;
    if (detail) detail.scrollTop = prev.detailTop || 0;
    // the core clears the selection after "back": put it on what opened the team page again
    if (prev.focusKey) {
      setTimeout(() => {
        const el = root && [...root.querySelectorAll("[data-focus-key]")].find((x) => x.getAttribute("data-focus-key") === prev.focusKey);
        if (el && el.isConnected && !ctx.input.pointer) ctx.focus.mark(el, true);
      }, 0);
    }
    return true;
  }

  ctx.ui.onBack(() => {
    if (ctx.ui.page !== TAB || !A.stack.length || !root || !root.isConnected) return false;
    if (document.documentElement.classList.contains("rlc-overlay")) return false;
    return back();
  });

  // ------------------------------------------------------------------ helpers

  const lang = () => (t(L("de", "en")) === "de" ? "de" : "en");
  const MONTHS = {
    de: ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."],
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  };
  function parts(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null;
  }
  function day(iso, withYear) {
    const p = parts(iso);
    if (!p) return "";
    const mo = MONTHS[lang()][p.m];
    const s = lang() === "de" ? `${p.d}. ${mo}` : `${p.d} ${mo}`;
    return withYear ? `${s} ${p.y}` : s;
  }
  function range(a, b) {
    const p = parts(a);
    const q = parts(b);
    if (!p) return "";
    if (!q || (p.y === q.y && p.m === q.m && p.d === q.d)) return day(a, true);
    if (p.y === q.y && p.m === q.m) return lang() === "de" ? `${p.d}.–${day(b, true)}` : `${p.d}–${day(b, true)}`;
    return `${day(a, p.y !== q.y)} – ${day(b, true)}`;
  }
  function money(n) {
    return n == null ? "" : ctx.ui.money(n);
  }
  const evName = (name) => t({ en: String(name || "") });
  function kindLabel(ev) {
    // the tournaments plugin's events: their short name, else what they are
    if (ev.type === "tour") return ev.label || (ev.teamSize !== 3 ? `${ev.teamSize}v${ev.teamSize}` : t(ev.kind === "own" ? L("Eigenes", "Own") : ev.international ? L("International", "International") : L("Cup", "Cup")));
    if (ev.mode !== 3) return ev.mode === 2 ? "2v2" : "1v1";
    // (league play, the Rival Series and qualifiers of a recorded season are none of the game's kinds)
    if (ev.of && typeof RLC !== "undefined" && RLC.historical) return RLC.historical.typeName({ key: ev.of, kind: ev.kind });
    return { open: "Open", major: "Major", lcq: "LCQ", worlds: "Worlds" }[ev.kind] || String(ev.kind || "").toUpperCase();
  }
  /** the trophy of the event's kind (core/assets/misc/trophy-*.png), or null */
  function trophyOf(ev) {
    const k = String((ev && ev.kind) || "");
    const which = /worlds|finals/.test(k) ? "worlds" : k === "major" ? "major" : k === "open" ? "regional" : null;
    return which ? ctx.ui.picture(`misc/trophy-${which}.png`, { className: "arc-champ-pic" }) : null;
  }
  function regionShort(d, id) {
    if (id == null) return t(L("International", "International"));
    const r = d && d.regions.find((x) => x.id === id);
    return r ? r.short : String(id).toUpperCase();
  }
  function regionName(d, id) {
    if (id == null) return t(L("International", "International"));
    const r = d && d.regions.find((x) => x.id === id);
    return r ? t({ en: r.name }) : String(id).toUpperCase();
  }
  const STAGE = { done: L("Beendet", "Finished"), live: L("Läuft", "Running"), pending: L("Geplant", "Upcoming"), skipped: L("Ausgefallen", "Cancelled") };
  function placeClass(p) {
    return p === 1 ? "p1" : p === 2 ? "p2" : p != null && p <= 4 ? "p3" : "";
  }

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
    const box = h("span", { class: "arc-crest", style: { width: size + "px", height: size + "px" } });
    const text = () => {
      clear(box);
      box.classList.add("txt");
      // our empty shield behind the short name (core/assets/misc), when the pictures are there
      if (ctx.ui.asset("misc")) box.classList.add("rlc-ph-org");
      box.style.fontSize = Math.max(9, Math.round(size * 0.32)) + "px";
      box.textContent = String((team && (team.abbrev || team.name)) || "?").slice(0, 3).toUpperCase();
    };
    if (team && team.logo) {
      const img = h("img", { src: logoUrl(team.logo), alt: "", draggable: "false" });
      img.addEventListener("error", text);
      box.append(img);
    } else text();
    return box;
  }

  /** a club (or a 1v1/2v2 side) as a button that opens its team page */
  function teamLink(d, id, key, opts) {
    const o = opts || {};
    const x = lib.who(d, id);
    if (!x) return h("span", { class: "arc-team dim" }, "?");
    const club = x.duel ? (x.club != null ? d.teams[x.club] : null) : x;
    const mine = (x.duel ? x.club : x.id) === d.userTeamId;
    const label = [h("span", { class: "arc-tn" }, o.name || x.name)];
    if (x.duel && club && !o.noClub) label.push(h("small", null, club.name));
    const inner = [o.crest === false ? null : crest(x.duel ? club || x : x, o.size || 22), h("span", { class: "arc-tlabel" }, label)];
    if (!club) return h("span", { class: ["arc-team", mine && "mine"] }, inner);
    return h(
      "button",
      {
        class: ["arc-team", mine && "mine", o.cls],
        "data-focus-key": key,
        title: t(L("Teamseite öffnen", "Open team page")),
        onclick: (e) => {
          e.stopPropagation();
          go({ view: "team", team: club.id }, e.currentTarget);
        },
      },
      inner
    );
  }

  /** mark the pill with this focus key as the chosen one (the head's switch is drawn once, then only marked) */
  function markPills(el, key) {
    for (const b of el.querySelectorAll(".rlc-pill")) {
      const on = b.getAttribute("data-focus-key") === key;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    }
  }

  // ------------------------------------------------------------------ drawing

  let host = null; // the tab's element
  let api = null; // the page's api (render's 2nd argument): title, state line, switch and Back go into the page head
  let viewPills = null; // the view switch in the head
  ctx.events.on("game:history", () => draw());
  function draw() {
    if (!host || !host.isConnected) return;
    keepFocus(host, () => {
      clear(host);
      root = h("div", { class: "arc-root" });
      host.append(root);
      const c = career();
      if (!c) {
        root.append(h("div", { class: "rlc-empty inline arc-empty" }, t(L("Keine Karriere geladen.", "No career loaded."))));
        return;
      }
      if (A.view === "team") drawTeam();
      else drawSeason();
    });
    hints();
  }

  /** the page head of the season views: the title, the season as the line under it, the view switch in the middle */
  function seasonHead(d) {
    if (!api || typeof api.head !== "function") return;
    const ss = seasonList();
    const s = ss.find((x) => x.season === A.season);
    const sub = [t(L("Saison {n}", "Season {n}"), { n: A.season }), s && s.years, s && s.current ? t(L("läuft", "in progress")) : null].filter(Boolean).join("  ·  ");
    if (viewPills && viewPills.isConnected) {
      markPills(viewPills, "arc/view/" + A.view);
      api.head({ title: L("Archiv", "Archive"), sub, action: null });
      return;
    }
    viewPills = ctx.ui.kit.pills({
      key: "arc/view",
      className: "arc-views",
      value: A.view,
      items: [
        { id: "events", title: L("Turniere", "Events") },
        { id: "ranking", title: L("RLCS-Ranking", "RLCS ranking") },
        { id: "teams", title: L("Teams", "Teams") },
      ],
      onSelect: (v) => {
        if (v === A.view) return;
        if (A.region === "intl" && v !== "events") A.region = "all";
        A.view = v;
        draw();
      },
    });
    api.head({ title: L("Archiv", "Archive"), sub, center: viewPills, action: null });
  }

  /** the filters in one row above the list (like Ranked's leaderboards): the regions, the season on the right */
  function filterRow(d) {
    const regions = (d ? d.regions : []).map((r) => ({ id: r.id, title: { en: r.short } }));
    const regionItems = A.view === "events" ? [{ id: "all", title: L("Alle", "All") }, { id: "intl", title: L("International", "International") }, ...regions] : [{ id: "all", title: L("Welt", "World") }, ...regions];
    const regionPills = ctx.ui.kit.pills({
      key: "arc/region",
      className: "arc-regions",
      value: A.region,
      items: regionItems,
      onSelect: (v) => {
        if (v === A.region) return;
        A.region = v;
        A.event = null;
        A.rankTeam = null;
        draw();
      },
    });
    const ss = seasonList();
    const season =
      ss.length > 1
        ? h(
            "label",
            { class: "arc-dd" },
            ctx.ui.kit.select({
              key: "arc/season",
              value: A.season,
              options: ss.map((x) => ({ value: x.season, label: t(L("Saison {n}", "Season {n}"), { n: x.season }) + (x.years ? "  ·  " + x.years : "") })),
              onChange: (v) => {
                A.season = Number(v);
                A.event = null;
                A.rankTeam = null;
                draw();
              },
            }),
            icon("chevron", 16)
          )
        : null;
    return h("div", { class: "arc-filters" }, regionPills, season);
  }

  function drawSeason() {
    const d = shaped(A.season);
    if (!d) {
      A.season = (career() || {}).season;
      root.append(h("div", { class: "rlc-empty inline arc-empty" }, t(L("Diese Saison ist nicht im Spielstand.", "This season is not in the save."))));
      return;
    }
    if (A.region !== "all" && A.region !== "intl" && !d.regions.some((r) => r.id === A.region)) A.region = "all";
    if (A.region === "intl" && A.view !== "events") A.region = "all";
    seasonHead(d);
    root.append(filterRow(d));
    if (A.view === "ranking") drawRanking(d);
    else if (A.view === "teams") drawTeams(d);
    else drawEvents(d);
  }

  // ---- events

  function pickDefaultEvent(evs, d) {
    if (A.event && evs.some((e) => e.key === A.event)) return A.event;
    const played = evs.filter((e) => e.stage === "done" || e.stage === "live");
    const own = played.filter((e) => e.region === d.userRegion || e.region == null);
    const pool = own.length ? own : played;
    return pool.length ? pool[pool.length - 1].key : evs[0] ? evs[0].key : null;
  }

  function drawEvents(d) {
    const evs = lib.filterEvents(d, A.region, { duels: duelsOn() });
    if (!evs.length) {
      root.append(h("div", { class: "rlc-empty inline arc-empty" }, t(L("Hier gibt es noch kein Turnier.", "No event here yet."))));
      return;
    }
    A.event = pickDefaultEvent(evs, d);
    const listEl = h("div", { class: "arc-list", role: "list" }, evs.map((ev) => eventRow(d, ev)));
    const detail = h("div", { class: "arc-detail" });
    root.append(h("div", { class: "arc-split" }, h("div", { class: "arc-card arc-master" }, listHead(evs.length, L("Turniere", "Events")), listEl), detail));
    fillEvent(detail, d, evs.find((e) => e.key === A.event));
    requestAnimationFrame(() => {
      const on = listEl.querySelector(".arc-row.active");
      if (on && !A.stack.length) on.scrollIntoView({ block: "nearest" });
    });
  }

  function listHead(n, label) {
    return h("div", { class: "arc-list-head" }, h("span", null, t(label)), h("span", { class: "num" }, String(n)));
  }

  function eventRow(d, ev) {
    const champ = ev.champion != null ? lib.who(d, ev.champion) : null;
    const champClub = champ && champ.duel ? (champ.club != null ? d.teams[champ.club] : null) : champ;
    let right;
    if (ev.stage === "done" && champ) {
      right = h("span", { class: "arc-row-champ" }, crest(champClub || champ, 26), h("span", { class: "arc-row-cn" }, ev.mode === 3 ? champ.abbrev || champ.name : ev.championName || champ.name));
    } else right = h("span", { class: ["arc-stage", ev.stage] }, t(STAGE[ev.stage] || STAGE.pending));
    return h(
      "button",
      {
        class: ["arc-row", "k-" + (ev.mode === 3 ? ev.kind : "duel"), ev.key === A.event && "active"],
        role: "listitem",
        "data-focus-key": "arc/ev/" + ev.key,
        "data-arc-pick": "event:" + ev.key,
        onclick: (e) => pickEvent(ev.key, e.currentTarget, true),
      },
      h("span", { class: "arc-row-mark" }),
      h(
        "span",
        { class: "arc-row-main" },
        h("span", { class: "arc-row-name" }, evName(ev.name), h("span", { class: ["arc-kind", ev.mode !== 3 && "duel", (ev.kind === "worlds" || ev.kind === "major") && "big"] }, kindLabel(ev))),
        h("span", { class: "arc-row-sub" }, range(ev.start, ev.end), h("b", null, "·"), regionShort(d, ev.region))
      ),
      right
    );
  }

  /** a row was chosen (click, or keys/pad moved onto it) */
  function pickEvent(key, el, clicked) {
    if (A.event === key) {
      // a second ✕ on the chosen event: into its details
      if (clicked && !ctx.input.pointer) {
        const first = root && root.querySelector(".arc-detail button");
        if (first) ctx.focus.mark(first, true);
      }
      return;
    }
    A.event = key;
    const d = shaped(A.season);
    const ev = d && d.events.find((x) => x.key === key);
    if (!ev || !root) return;
    for (const r of root.querySelectorAll(".arc-row.active")) r.classList.remove("active");
    if (el) el.classList.add("active");
    const detail = root.querySelector(".arc-detail");
    if (detail) {
      fillEvent(detail, d, ev);
      detail.scrollTop = 0;
    }
  }

  function fillEvent(el, d, ev) {
    clear(el);
    if (!ev) return;
    const champ = ev.champion != null ? lib.who(d, ev.champion) : null;
    const facts = [
      h("span", null, icon("calendar", 16), range(ev.start, ev.end)),
      h("span", null, icon("globe", 16), regionName(d, ev.region)),
      ev.size ? h("span", null, icon("users", 16), t(ev.mode === 3 ? L("{n} Teams", "{n} teams") : L("{n} Teilnehmer", "{n} entrants"), { n: ev.size })) : null,
      h("span", { class: ["arc-stage", ev.stage] }, t(STAGE[ev.stage] || STAGE.pending)),
    ];
    // a tournament of the tournaments plugin: who holds it, where, the prize money
    if (ev.type === "tour") {
      if (ev.lan || ev.city) facts.push(h("span", null, icon("target", 16), [ev.lan ? "LAN" : t(L("Online", "Online")), ev.city].filter(Boolean).join(" · ")));
      if (ev.host) facts.push(h("span", null, icon("users", 16), t(L("Veranstalter: {h}", "Host: {h}"), { h: ev.host })));
      if (ev.prize) facts.push(h("span", null, icon("coin", 16), money(ev.prize)));
    }
    const head = h(
      "div",
      { class: "arc-ev-head" },
      h("div", { class: "arc-ev-text" }, h("div", { class: "arc-eyebrow" }, kindLabel(ev) + " · " + (ev.mode === 1 ? t(L("Einzelturnier", "Solo event")) : ev.mode === 2 ? t(L("Doppelturnier", "Duo event")) : regionName(d, ev.region))), h("h2", null, evName(ev.name)), h("div", { class: "arc-facts" }, facts)),
      champ
        ? h(
            "div",
            { class: ["arc-champ", trophyOf(ev) && "has-pic"] },
            trophyOf(ev),
            h(
              "div",
              { class: "arc-champ-body" },
              h("div", { class: "arc-champ-label" }, icon("trophy", 16), t(L("Sieger", "Champion"))),
              teamLink(d, ev.champion, "arc/champ/" + ev.key, { size: 44, name: ev.mode === 3 ? null : ev.championName, cls: "big" })
            )
          )
        : null
    );
    el.append(head);

    // its brackets and series live on the tournament's own page
    const tourLink = ev.type === "tour" ? h("button", { class: "rlc-btn small", "data-focus-key": "arc/tour/" + ev.key, onclick: () => ctx.ui.select("tournaments.main") }, t(L("Zum Turnier", "Open the tournament"))) : null;
    if (ev.stage === "pending") {
      el.append(h("div", { class: "arc-none" }, t(L("Noch nicht gespielt. Beginnt am {d}.", "Not played yet. Starts on {d}."), { d: day(ev.start, true) })));
      if (tourLink) el.append(tourLink);
      return;
    }
    const cols = h("div", { class: "arc-card arc-ev-cols" });
    // final standings
    const st = h("section", { class: "arc-block" }, h("div", { class: "arc-block-h" }, t(L("Endstand", "Final standings"))));
    if (ev.standings.length) {
      const hasPrize = ev.standings.some((p) => p.prize);
      const hasPts = ev.standings.some((p) => p.points);
      // only the columns this event has
      const cols = ["52px", "minmax(0, 1fr)"].concat(hasPts ? ["54px"] : [], hasPrize ? ["78px"] : []).join(" ");
      st.append(
        h(
          "div",
          { class: "arc-table", style: "--arc-cols: " + cols },
          h("div", { class: "arc-tr head" }, h("span", null, t(L("Platz", "Place"))), h("span", null, ev.mode === 3 ? t(L("Team", "Team")) : t(L("Spieler", "Players"))), hasPts ? h("span", { class: "r" }, t(L("Punkte", "Points"))) : null, hasPrize ? h("span", { class: "r" }, t(L("Preisgeld", "Prize money"))) : null),
          ev.standings.map((p, i) =>
            h(
              "div",
              { class: ["arc-tr", placeClass(p.from), (lib.who(d, p.teamId) || {}).id === d.userTeamId && "mine", i > 0 && ev.standings[i - 1].from !== p.from && "gap"] },
              h("span", { class: "arc-place num" }, p.label),
              teamLink(d, p.teamId, "arc/st/" + ev.key + "/" + i, { name: ev.mode === 3 ? null : p.name }),
              hasPts ? h("span", { class: "r num dim" }, p.points ? String(p.points) : "") : null,
              hasPrize ? h("span", { class: "r num" }, p.prize ? money(p.prize) : "") : null
            )
          )
        )
      );
    } else st.append(h("div", { class: "arc-none" }, t(L("Der Endstand folgt, wenn das Turnier fertig ist.", "The final standings follow when the event is over."))));
    cols.append(st);

    // series
    const se = h("section", { class: "arc-block" }, h("div", { class: "arc-block-h" }, t(L("Serien", "Series")), h("span", { class: "num dim" }, String(ev.series.length))));
    if (ev.series.length) {
      let last = null;
      for (const x of ev.series.slice().reverse()) {
        const label = roundLabel(x);
        if (label !== last) {
          se.append(h("div", { class: "arc-round" }, label));
          last = label;
        }
        const score = x.wa == null ? "–" : `${x.wa} : ${x.wb}`;
        se.append(
          h(
            "div",
            { class: "arc-series" },
            h("span", { class: ["side", "a", x.winner === x.a && "won"] }, teamLink(d, x.a, "arc/se/" + x.id + "/a", { size: 20, noClub: true })),
            h("span", { class: "arc-score num" }, score),
            h("span", { class: ["side", "b", x.winner === x.b && "won"] }, teamLink(d, x.b, "arc/se/" + x.id + "/b", { size: 20, noClub: true }))
          )
        );
      }
    } else se.append(h("div", { class: "arc-none" }, t(L("Keine gespielten Serien.", "No series played."))));
    if (ev.type !== "tour") cols.append(se);
    el.append(cols);
    if (tourLink) el.append(tourLink);
  }

  function roundLabel(x) {
    if (x.round === "group") return t(L("Gruppe {g}", "Group {g}"), { g: x.group });
    return t(
      {
        upper: L("Upper Bracket", "Upper bracket"),
        lower: L("Lower Bracket", "Lower bracket"),
        quarter: L("Viertelfinal", "Quarter-finals"),
        semi: L("Halbfinal", "Semi-finals"),
        final: L("Final", "Final"),
      }[x.round] || L("Playoffs", "Playoffs")
    );
  }

  // ---- ranking

  function drawRanking(d) {
    const rows = d.ranking.filter((r) => A.region === "all" || r.region === A.region);
    if (!rows.length) {
      root.append(h("div", { class: "rlc-empty inline arc-empty" }, t(L("Keine Teams in dieser Region.", "No teams in this region."))));
      return;
    }
    if (A.rankTeam == null || !rows.some((r) => r.teamId === A.rankTeam)) A.rankTeam = (rows.find((r) => r.teamId === d.userTeamId) || rows[0]).teamId;
    const max = Math.max(1, ...rows.map((r) => r.points));
    const listEl = h(
      "div",
      { class: "arc-list", role: "list" },
      rows.map((r, i) => {
        const tm = d.teams[r.teamId];
        return h(
          "button",
          {
            class: ["arc-rank", r.teamId === d.userTeamId && "mine", r.teamId === A.rankTeam && "active"],
            role: "listitem",
            "data-focus-key": "arc/rank/" + r.teamId,
            "data-arc-pick": "rank:" + r.teamId,
            onclick: (e) => pickRank(r.teamId, e.currentTarget, true),
          },
          h("span", { class: "arc-rank-n num" }, String(i + 1)),
          crest(tm, 28),
          h("span", { class: "arc-rank-name" }, h("b", null, tm.name), h("small", null, regionShort(d, tm.region) + (A.region === "all" ? "" : ` · #${r.worldRank} ${t(L("Welt", "world"))}`))),
          h("span", { class: "arc-rank-titles" }, r.titles ? [icon("trophy", 15), h("span", { class: "num" }, String(r.titles))] : null),
          h("span", { class: "arc-rank-pts" }, h("b", { class: "num" }, String(r.points)), h("i", { class: "arc-bar" }, h("i", { style: { width: Math.round((r.points / max) * 100) + "%" } })))
        );
      })
    );
    const detail = h("div", { class: "arc-detail" });
    root.append(
      h(
        "div",
        { class: "arc-split rank" },
        h("div", { class: "arc-card arc-master" }, h("div", { class: "arc-list-head" }, h("span", null, "#  " + t(L("Team", "Team"))), h("span", null, t(L("Titel · Punkte", "Titles · Points")))), listEl),
        detail
      )
    );
    fillRank(detail, d, A.rankTeam);
    requestAnimationFrame(() => {
      const on = listEl.querySelector(".arc-rank.active");
      if (on && !A.stack.length) on.scrollIntoView({ block: "nearest" });
    });
  }

  function pickRank(id, el, clicked) {
    if (A.rankTeam === id) {
      if (clicked) go({ view: "team", team: id }, el);
      return;
    }
    A.rankTeam = id;
    for (const r of root.querySelectorAll(".arc-rank.active")) r.classList.remove("active");
    if (el) el.classList.add("active");
    const detail = root.querySelector(".arc-detail");
    if (detail) {
      fillRank(detail, shaped(A.season), id);
      detail.scrollTop = 0;
    }
  }

  function fillRank(el, d, id) {
    clear(el);
    const tm = d && d.teams[id];
    if (!tm) return;
    const r = d.ranking.find((x) => x.teamId === id) || {};
    const res = [];
    for (const ev of d.events) {
      if (ev.mode !== 3) continue;
      const p = ev.standings.find((x) => x.teamId === id);
      if (p) res.push({ ev, p });
    }
    el.append(
      h(
        "div",
        { class: "arc-team-head small" },
        crest(tm, 64),
        h("div", null, h("div", { class: "arc-eyebrow" }, regionName(d, tm.region) + " · " + t(L("Saison {n}", "Season {n}"), { n: d.season })), h("h2", null, tm.name)),
        h(
          "button",
          { class: "rlc-btn arc-open", "data-focus-key": "arc/rank-open/" + id, onclick: (e) => go({ view: "team", team: id }, e.currentTarget) },
          t(L("Teamseite", "Team page")),
          icon("chevron", 16)
        )
      ),
      h(
        "div",
        { class: "arc-stats" },
        stat(String(r.points || 0), L("RLCS-Punkte", "RLCS points")),
        stat(r.regionRank ? "#" + r.regionRank : "–", L("in der Region", "in the region")),
        stat(r.worldRank ? "#" + r.worldRank : "–", L("weltweit", "worldwide")),
        stat(String(r.titles || 0), L("Titel", "Titles"), r.titles ? "gold" : "")
      ),
      h("div", { class: "arc-block-h" }, t(L("Resultate der Saison", "Results of the season")))
    );
    if (!res.length) el.append(h("div", { class: "arc-none" }, t(L("Noch keine Resultate.", "No results yet."))));
    else
      el.append(
        h(
          "div",
          { class: "arc-card arc-results" },
          res.map(({ ev, p }) =>
            h(
              "button",
              { class: ["arc-result", placeClass(p.from)], "data-focus-key": "arc/rres/" + ev.key, onclick: (e) => go({ view: "events", event: ev.key, region: "all" }, e.currentTarget) },
              h("span", { class: "arc-result-place num" }, p.label),
              h("span", { class: "arc-result-name" }, h("b", null, evName(ev.name)), h("small", null, `${kindLabel(ev)} · ${day(ev.start, true)}`)),
              p.prize ? h("span", { class: "arc-result-prize num" }, money(p.prize)) : null
            )
          )
        )
      );
    // the club over all seasons of the save
    let past = null;
    try {
      past = lib.team(career(), id, shaped);
    } catch (e) {
      past = null;
    }
    if (past && past.seasons.length) {
      el.append(
        h("div", { class: "arc-block-h" }, t(L("Alle Saisons", "All seasons"))),
        h(
          "div",
          { class: "arc-card arc-table arc-past" },
          h("div", { class: "arc-tr head" }, h("span", null, t(L("Saison", "Season"))), h("span", { class: "r" }, t(L("Punkte", "Points"))), h("span", { class: "r" }, t(L("Region", "Region"))), h("span", { class: "r" }, t(L("Welt", "World"))), h("span", { class: "r" }, t(L("Titel", "Titles")))),
          past.seasons.map((s) =>
            h(
              "div",
              { class: ["arc-tr", s.season === d.season && "mine"] },
              h("span", null, h("b", null, String(s.season)), h("small", { class: "dim" }, "  " + (s.years || ""))),
              h("span", { class: "r num" }, String(s.points)),
              h("span", { class: "r num" }, s.regionRank ? "#" + s.regionRank : "–"),
              h("span", { class: "r num" }, s.worldRank ? "#" + s.worldRank : "–"),
              h("span", { class: ["r num", s.titles && "gold"] }, String(s.titles))
            )
          )
        )
      );
    }
  }

  function stat(value, label, cls) {
    return h("div", { class: ["arc-stat", cls] }, h("b", { class: "num" }, value), h("span", null, t(label)));
  }

  // ---- teams

  function drawTeams(d) {
    const c = career();
    const titles = lib.allTitles(c, shaped);
    const list = Object.values(d.teams)
      .filter((tm) => A.region === "all" || tm.region === A.region)
      .sort((a, b) => (titles[b.id] || 0) - (titles[a.id] || 0) || a.name.localeCompare(b.name));
    if (!list.length) {
      root.append(h("div", { class: "rlc-empty inline arc-empty" }, t(L("Keine Teams in dieser Region.", "No teams in this region."))));
      return;
    }
    root.append(
      h(
        "div",
        { class: "arc-scroll" },
        h(
          "div",
          { class: "arc-card arc-tiles" },
          list.map((tm) =>
            h(
              "button",
              { class: ["arc-tile", tm.id === d.userTeamId && "mine"], "data-focus-key": "arc/tile/" + tm.id, onclick: (e) => go({ view: "team", team: tm.id }, e.currentTarget) },
              crest(tm, 40),
              h("span", { class: "arc-tile-text" }, h("b", null, tm.name), h("small", null, regionShort(d, tm.region))),
              titles[tm.id] ? h("span", { class: "arc-tile-titles" }, icon("trophy", 15), h("span", { class: "num" }, String(titles[tm.id]))) : null
            )
          )
        )
      )
    );
  }

  // ---- one team through the seasons

  function drawTeam() {
    const c = career();
    let data = null;
    try {
      data = lib.team(c, A.team, shaped);
    } catch (e) {
      ctx.log.error("team page failed:", e);
    }
    const backBtn = h(
      "button",
      { class: "rlc-btn secondary big arc-back", "data-focus-key": "arc/back", onclick: () => back() },
      icon("back", 18),
      t(L("Zurück", "Back"))
    );
    viewPills = null;
    const curD = shaped(null);
    if (api && typeof api.head === "function") {
      const sub = data ? [regionName(curD, data.region), data.teamId === (curD && curD.userTeamId) ? t(L("Dein Team", "Your team")) : null].filter(Boolean).join("  ·  ") : null;
      api.head({ title: data ? { en: data.name } : L("Archiv", "Archive"), sub, center: null, action: backBtn });
    } else root.append(h("div", { class: "arc-filters" }, backBtn));
    if (!data || !data.seasons.length) {
      root.append(h("div", { class: "rlc-empty inline arc-empty" }, t(L("Zu diesem Team gibt es nichts im Archiv.", "Nothing about this team in the archive."))));
      return;
    }
    const kinds = ["worlds", "major", "open"].filter((k) => data.titleKinds[k]).map((k) => h("span", { class: "rlc-chip gold" }, `${data.titleKinds[k]}× ${{ worlds: "Worlds", major: "Major", open: "Open" }[k]}`));
    const page = h(
      "div",
      { class: "arc-scroll" },
      h(
        "div",
        { class: "arc-team-head" },
        crest(data, 84),
        h(
          "div",
          { class: "arc-stats" },
          stat(String(data.titles), L("Titel", "Titles"), data.titles ? "gold" : ""),
          stat(String(data.finals), L("Finals", "Finals")),
          stat(String(data.seasons.length), L("Saisons im Archiv", "Seasons in the archive")),
          stat(data.bestWorldRank ? "#" + data.bestWorldRank : "–", L("Bester Weltrang", "Best world rank")),
          stat(String(data.duelTitles), L("1v1/2v2-Titel", "1v1/2v2 titles"))
        ),
        kinds.length ? h("div", { class: "arc-chips" }, kinds) : null
      ),
      h("div", { class: "arc-card arc-seasons" }, data.seasons.map((s) => seasonCard(s, data)))
    );
    root.append(page);
  }

  function seasonCard(s, data) {
    const d = shaped(s.season);
    const head = h(
      "div",
      { class: "arc-season-h" },
      h("b", null, t(L("Saison {n}", "Season {n}"), { n: s.season })),
      s.years ? h("span", { class: "dim" }, s.years) : null,
      s.name !== data.name ? h("span", { class: "rlc-chip" }, s.name) : null,
      s.current ? h("span", { class: "rlc-chip warn" }, t(L("läuft", "in progress"))) : null,
      s.titles ? h("span", { class: "arc-season-titles" }, icon("trophy", 15), t(s.titles === 1 ? L("1 Titel", "1 title") : L("{n} Titel", "{n} titles"), { n: s.titles })) : null,
      h(
        "span",
        { class: "arc-season-pts" },
        h("b", { class: "num" }, String(s.points)),
        t(L(" Punkte", " points")),
        h("i", null, "·"),
        "#" + (s.regionRank || "–") + " " + t(L("Region", "region")),
        h("i", null, "·"),
        "#" + (s.worldRank || "–") + " " + t(L("Welt", "world"))
      )
    );
    const res = s.results.length
      ? h(
          "div",
          { class: "arc-results wrap" },
          s.results.map((x, i) =>
            h(
              "button",
              {
                class: ["arc-result", placeClass(x.place), x.mode !== 3 && "duel"],
                "data-focus-key": `arc/tres/${s.season}/${x.key}/${i}`,
                onclick: (e) => go({ view: "events", season: s.season, event: x.key, region: "all" }, e.currentTarget),
              },
              h("span", { class: "arc-result-place num" }, x.label || "…"),
              h(
                "span",
                { class: "arc-result-name" },
                h("b", null, evName(x.name)),
                h("small", null, [x.mode !== 3 ? (x.mode === 2 ? "2v2" : "1v1") : kindLabel(x), x.region ? regionShort(d, x.region) : null, x.names].filter(Boolean).join(" · "))
              )
            )
          )
        )
      : h("div", { class: "arc-none" }, t(L("Noch keine Resultate.", "No results yet.")));
    return h("section", { class: "arc-season" }, head, res);
  }

  // ------------------------------------------------------------------ controller extras

  /** keys or the pad moved onto a list entry: it is the choice (no extra ✕) */
  ctx.focus.onMark((el) => {
    const pick = el && el.getAttribute && el.getAttribute("data-arc-pick");
    if (!pick || !root || !root.contains(el)) return;
    const [kind, value] = [pick.slice(0, pick.indexOf(":")), pick.slice(pick.indexOf(":") + 1)];
    if (kind === "event") pickEvent(value, el, false);
    else if (kind === "rank") pickRank(Number(value), el, false);
  });

  /** □ / S: next season, △ / R: next region */
  function cycleSeason() {
    const ss = seasonList();
    if (ss.length < 2 || A.view === "team") return;
    const i = ss.findIndex((s) => s.season === A.season);
    A.season = ss[(i + 1) % ss.length].season;
    A.event = null;
    A.rankTeam = null;
    draw();
  }
  function cycleRegion() {
    const d = shaped(A.season);
    if (!d || A.view === "team") return;
    const items = (A.view === "events" ? ["all", "intl"] : ["all"]).concat(d.regions.map((r) => r.id));
    const i = items.indexOf(A.region);
    A.region = items[(i + 1) % items.length];
    A.event = null;
    A.rankTeam = null;
    draw();
  }
  function hints() {
    if (ctx.ui.page !== TAB || A.view === "team") {
      ctx.ui.setContextHints(TAB, []);
      return;
    }
    const list = [{ action: "aux2", key: "R", label: L("Region", "Region"), run: cycleRegion }];
    if (seasonList().length > 1) list.unshift({ action: "aux", key: "S", label: L("Saison", "Season"), run: cycleSeason });
    ctx.ui.setContextHints(TAB, list);
  }
  window.addEventListener(
    "keydown",
    (e) => {
      if (ctx.ui.page !== TAB || !root || !root.isConnected || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const a = e.composedPath()[0];
      if (a && a.matches && a.matches("input, textarea, select, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      if (k === "s") cycleSeason();
      else if (k === "r") cycleRegion();
      else return;
      e.preventDefault();
    },
    true
  );

  // ------------------------------------------------------------------ the tab

  ctx.ui.addTab({
    id: TAB,
    section: "stats",
    title: L("Archiv", "Archive"),
    order: 20,
    visible: () => !!career(),
    render(el, pageApi) {
      host = el;
      api = pageApi || null;
      viewPills = null;
      if (A.view == null || !seasonList().some((s) => s.season === A.season)) startState();
      draw();
      return () => {
        ctx.ui.setContextHints(TAB, []);
        host = null;
        root = null;
        api = null;
        viewPills = null;
      };
    },
  });

  // for the menu inside Rocket League (ingame/ui/p-stats.js)
  if (typeof RLC !== "undefined") RLC.archives = { lib, shaped, seasonList, setting, duelsOn, kindLabel, regionShort, regionName, evName, roundLabel, day, range, STAGE };

  ctx.ui.addStyle(CSS);
};

const CSS = `
/* the archive fills the page: its lists scroll, the page does not */
.rlc-host:not(.hidden):has(.arc-root) { display: flex; flex-direction: column; overflow: hidden; padding-bottom: 14px; }
.rlc-host:has(.arc-root) > .rlc-page { flex: 1 1 auto; min-height: 0; max-width: none; display: flex; flex-direction: column; }
.rlc-host:has(.arc-root) > .rlc-page > .rlc-page { flex: 1 1 auto; min-height: 0; max-width: none; display: flex; flex-direction: column; }
.arc-root { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 18px; }
.arc-root .dim { color: var(--rlc-text-dim); }
.arc-root ::-webkit-scrollbar { width: 8px; height: 8px; }
.arc-root ::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.arc-views, .arc-regions { margin-bottom: 0; }

/* the Ranked card */
.arc-card { border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }

/* the filters in one row: regions, the season on the right */
.arc-filters { flex: none; display: flex; align-items: center; gap: 18px 22px; flex-wrap: wrap; }
.arc-dd { position: relative; margin-left: auto; display: inline-flex; align-items: center; }
.arc-dd .rlc-select { appearance: none; -webkit-appearance: none; min-width: 220px; height: 48px; padding: 0 46px 0 22px; border-radius: 999px; border: 1px solid rgba(255,255,255,.12); background: rgba(12,14,20,.72); color: var(--rlc-text); font: inherit; font-size: 15px; cursor: pointer; }
.arc-dd .rlc-select:hover, .arc-dd .rlc-select:focus-visible, .arc-dd .rlc-select.gp-focus { border-color: rgba(255,255,255,.3); }
.arc-dd .rlc-icon { position: absolute; right: 18px; pointer-events: none; transform: rotate(90deg); color: var(--rlc-text-dim); }
.arc-dd option { background: #12151c; color: var(--rlc-text); }

/* master / detail */
.arc-split { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(420px, 34%) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 28px; }
.arc-master { min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.arc-list-head { display: flex; justify-content: space-between; padding: 14px 22px 10px; font-size: 13px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--rlc-text-faint); border-bottom: 1px solid rgba(255,255,255,.07); }
.arc-list { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 6px 10px 10px; display: flex; flex-direction: column; }
.arc-detail { min-height: 0; overflow: auto; padding: 0 4px 18px 0; display: flex; flex-direction: column; gap: 18px; }
.arc-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 0 6px 18px 2px; display: flex; flex-direction: column; gap: 22px; }

/* list rows: thin lines, the chosen one like your own row on the leaderboard */
.arc-row { position: relative; display: grid; grid-template-columns: 4px minmax(0, 1fr) auto; align-items: center; gap: 14px; width: 100%; min-height: 62px; padding: 8px 14px 8px 8px;
  border: 0; border-top: 1px solid rgba(255,255,255,.05); border-radius: 12px; background: none; text-align: left; color: var(--rlc-text); transition: background var(--rlc-speed); }
.arc-list > :first-child { border-top-color: transparent; }
.arc-row:hover, .arc-row.gp-focus, .arc-row:focus-visible, .arc-rank:hover, .arc-rank.gp-focus, .arc-rank:focus-visible { background: var(--rlc-gold-soft); }
.arc-row.active, .arc-rank.active { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.arc-row-mark { align-self: stretch; border-radius: 3px; background: rgba(255,255,255,.08); }
.arc-row.active .arc-row-mark { background: transparent; }
.arc-row.k-major .arc-row-mark, .arc-row.k-worlds .arc-row-mark { background: var(--rlc-gold); }
.arc-row.k-lcq .arc-row-mark { background: rgba(229,180,83,.45); }
.arc-row-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.arc-row-name { display: flex; align-items: center; gap: 8px; font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arc-row-sub { display: flex; gap: 7px; color: var(--rlc-text-dim); font-size: 13px; white-space: nowrap; overflow: hidden; }
.arc-row-sub b { color: var(--rlc-text-faint); font-weight: 400; }
.arc-row-champ { display: flex; align-items: center; gap: 9px; max-width: 170px; }
.arc-row-cn { font-size: 14px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arc-kind { flex: none; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--rlc-text-dim); border: 1px solid var(--rlc-line); }
.arc-kind.big { color: var(--rlc-gold); border-color: rgba(229,180,83,.45); background: var(--rlc-gold-soft); }
.arc-kind.duel { color: var(--rlc-text); }
.arc-stage { flex: none; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 650; color: var(--rlc-text-dim); border: 1px solid var(--rlc-line); white-space: nowrap; }
.arc-stage.live { color: var(--rlc-gold); border-color: rgba(229,180,83,.45); background: var(--rlc-gold-soft); }

/* crests and team names */
.arc-crest { flex: none; display: inline-grid; place-items: center; }
.arc-crest img { max-width: 100%; max-height: 100%; object-fit: contain; filter: drop-shadow(0 2px 6px rgba(0,0,0,.45)); }
.arc-crest.txt { border-radius: 8px; background: var(--rlc-surface-3); border: 1px solid var(--rlc-line-2); color: var(--rlc-text); font-family: var(--rlc-font-num); font-weight: 700; letter-spacing: .02em; }
.arc-team { display: inline-flex; align-items: center; gap: 10px; min-width: 0; max-width: 100%; padding: 3px 8px 3px 4px; margin: -3px 0; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; }
button.arc-team:hover, button.arc-team.gp-focus, button.arc-team:focus-visible { background: var(--rlc-gold-soft); }
.arc-tlabel { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
.arc-tn { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arc-tlabel small { color: var(--rlc-text-faint); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arc-team.mine .arc-tn { color: var(--rlc-gold-2); font-weight: 700; }
.arc-team.big { gap: 14px; }
.arc-team.big .arc-tn { font-size: 22px; font-weight: 800; }

/* event detail: the head stands free (no card), standings and series share one card */
.arc-ev-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 4px 4px 0; }
.arc-ev-text { min-width: 0; }
.arc-eyebrow { font-size: 12.5px; font-weight: 650; letter-spacing: .12em; text-transform: uppercase; color: var(--rlc-gold); }
.arc-root h2 { margin: 6px 0 10px; font-size: clamp(28px, 3.6vh, 38px); font-weight: 800; letter-spacing: -.015em; line-height: 1.1; text-shadow: 0 2px 18px rgba(0,0,0,.6); }
.arc-facts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; color: var(--rlc-text-dim); font-size: 14.5px; }
.arc-facts > span:not(.arc-stage) { display: inline-flex; align-items: center; gap: 7px; }
.arc-champ { position: relative; flex: none; display: flex; flex-direction: column; gap: 10px; max-width: 46%; isolation: isolate; }
.arc-champ::before { content: ""; position: absolute; z-index: -1; inset: -30% -10%; border-radius: 50%; background: radial-gradient(closest-side, rgba(240,199,104,.14), transparent); }
.arc-champ.has-pic { flex-direction: row; align-items: center; gap: 16px; }
.arc-champ-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.arc-champ-pic { width: 84px; height: 84px; flex: none; filter: drop-shadow(0 10px 18px rgba(0,0,0,.55)); }
.arc-champ-label { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 650; letter-spacing: .1em; text-transform: uppercase; color: var(--rlc-gold); }
.arc-ev-cols { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); align-items: start; padding: 8px 0 10px; }
.arc-block { min-width: 0; padding: 0 26px; }
.arc-block + .arc-block { border-left: 1px solid rgba(255,255,255,.07); }
.arc-block-h { display: flex; justify-content: space-between; align-items: center; margin: 0 0 6px; padding: 12px 0 10px; font-size: 13px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--rlc-text-faint); border-bottom: 1px solid rgba(255,255,255,.07); }
.arc-detail > .arc-block-h { margin: 0; padding: 0; border: 0; font-size: 12.5px; font-weight: 650; letter-spacing: .06em; color: var(--rlc-text-dim); }
.arc-none { padding: 8px 0; color: var(--rlc-text-faint); font-size: 14px; }
.arc-table { display: flex; flex-direction: column; }
.arc-tr { display: grid; grid-template-columns: var(--arc-cols, 52px minmax(0, 1fr) 54px 78px); align-items: center; gap: 10px; min-height: 40px; padding: 0 8px; border-top: 1px solid rgba(255,255,255,.05); border-radius: 8px; font-size: 15px; }
.arc-tr.head { min-height: 32px; border-top: 0; font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--rlc-text-faint); }
.arc-tr .r { text-align: right; }
.arc-past { padding: 8px 22px 10px; }
.arc-past .arc-tr { grid-template-columns: minmax(0, 1fr) 90px 90px 90px 80px; }
.arc-past .arc-tr.head { border-bottom: 1px solid rgba(255,255,255,.07); }
.arc-past .arc-tr.head + .arc-tr { border-top: 0; }
.arc-past .arc-tr .r { text-align: center; }
.arc-root .gold { color: var(--rlc-gold); font-weight: 700; }
.arc-tr.mine { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.arc-place { justify-self: start; min-width: 36px; text-align: center; font-weight: 700; color: var(--rlc-text-dim); }
/* places 1-3 as the leaderboard's badges */
.arc-tr.p1 .arc-place, .arc-tr.p2 .arc-place, .arc-tr.p3 .arc-place, .arc-result.p1 .arc-result-place, .arc-result.p2 .arc-result-place, .arc-result.p3 .arc-result-place { display: inline-grid; place-items: center; height: 22px; padding: 0 6px; border-radius: 7px; font: 800 13px var(--rlc-font-num); }
.arc-tr.p1 .arc-place, .arc-result.p1 .arc-result-place { background: linear-gradient(180deg, #f3cd72, #c9962f); color: #3a2a07; }
.arc-tr.p2 .arc-place, .arc-result.p2 .arc-result-place { background: linear-gradient(180deg, #d6dbe2, #8e98a5); color: #1c2026; }
.arc-tr.p3 .arc-place, .arc-result.p3 .arc-result-place { background: linear-gradient(180deg, #d9a273, #9a6238); color: #2a1709; }
.arc-round { margin: 12px 0 4px; font-size: 12px; font-weight: 650; letter-spacing: .07em; text-transform: uppercase; color: var(--rlc-text-dim); }
.arc-block-h + .arc-round { margin-top: 4px; }
.arc-series { display: grid; grid-template-columns: minmax(0, 1fr) 62px minmax(0, 1fr); align-items: center; gap: 8px; min-height: 38px; border-top: 1px solid rgba(255,255,255,.05); font-size: 14.5px; color: var(--rlc-text-dim); }
.arc-round + .arc-series { border-top: 0; }
.arc-series .side { display: flex; min-width: 0; }
.arc-series .side.a { justify-content: flex-end; }
.arc-series .side.won { color: var(--rlc-text); font-weight: 700; }
.arc-score { text-align: center; color: var(--rlc-text); font-weight: 700; font-family: var(--rlc-font-num); }

/* ranking */
.arc-rank { display: grid; grid-template-columns: 30px 28px minmax(0, 1fr) 48px 150px; align-items: center; gap: 12px; width: 100%; min-height: 54px; padding: 6px 14px 6px 10px;
  border: 0; border-top: 1px solid rgba(255,255,255,.05); border-radius: 12px; background: none; text-align: left; color: var(--rlc-text); transition: background var(--rlc-speed); }
.arc-rank-n { text-align: center; color: var(--rlc-text-dim); font-family: var(--rlc-font-num); font-weight: 700; }
.arc-rank-name { display: flex; flex-direction: column; min-width: 0; }
.arc-rank-name b { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arc-rank-name small { color: var(--rlc-text-faint); font-size: 12.5px; }
.arc-rank.mine .arc-rank-name b, .arc-rank.mine .arc-rank-n { color: var(--rlc-gold-2); }
.arc-rank-titles { display: inline-flex; align-items: center; gap: 5px; color: var(--rlc-gold); font-weight: 700; font-size: 14px; }
.arc-rank-pts { display: flex; align-items: center; gap: 10px; }
.arc-rank-pts b { min-width: 34px; text-align: right; font: 700 16px var(--rlc-font-num); }
.arc-bar { flex: 1; height: 6px; border-radius: 6px; background: rgba(255,255,255,.08); overflow: hidden; }
.arc-bar i { display: block; height: 100%; border-radius: 6px; background: linear-gradient(90deg, #d9a943, #f3cf6b); }

.arc-team-head { flex: none; display: flex; align-items: center; gap: 30px; padding: 4px 4px 0; }
.arc-team-head > div:not(.arc-stats):not(.arc-chips) { min-width: 0; flex: 1; }
.arc-team-head h2 { margin-bottom: 0; }
.arc-team-head .arc-open { flex: none; align-self: center; }
.arc-team-head > .arc-crest { filter: drop-shadow(0 14px 30px rgba(0,0,0,.5)); }
.arc-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
/* big numbers with a small label, no boxes */
.arc-stats { display: flex; flex-wrap: wrap; gap: 12px 44px; }
.arc-stat { display: flex; flex-direction: column-reverse; gap: 4px; min-width: 0; }
.arc-stat b { font: 800 30px/1.05 var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.arc-stat span { color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; }
.arc-stat.gold b { color: var(--rlc-gold); }

/* results: rows with thin lines, no boxes */
.arc-results { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); column-gap: 26px; padding: 8px 22px 10px; }
.arc-results.wrap { padding: 0; }
.arc-result { display: flex; align-items: center; gap: 14px; min-width: 0; padding: 9px 10px; border: 0; border-top: 1px solid rgba(255,255,255,.05); border-radius: 10px; background: none; color: var(--rlc-text); text-align: left; transition: background var(--rlc-speed); }
.arc-result:hover, .arc-result.gp-focus, .arc-result:focus-visible { background: var(--rlc-gold-soft); }
.arc-result-place { flex: none; min-width: 40px; text-align: center; font: 700 15px var(--rlc-font-num); color: var(--rlc-text-dim); }
.arc-result-name { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.arc-result-name b { font-size: 15px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arc-result-name small { color: var(--rlc-text-faint); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arc-result-prize { color: var(--rlc-text-dim); font: 600 14px var(--rlc-font-num); }

/* teams: one card, the clubs as rows in columns */
.arc-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); column-gap: 26px; padding: 10px 22px 14px; }
.arc-tile { display: flex; align-items: center; gap: 14px; min-height: 60px; padding: 8px 10px; border: 0; border-top: 1px solid rgba(255,255,255,.05); border-radius: 12px; background: none; color: var(--rlc-text); text-align: left; transition: background var(--rlc-speed); }
.arc-tile:hover, .arc-tile.gp-focus, .arc-tile:focus-visible { background: var(--rlc-gold-soft); }
.arc-tile.mine { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.arc-tile-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.arc-tile-text b { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arc-tile-text small { color: var(--rlc-text-faint); font-size: 12.5px; }
.arc-tile-titles { display: inline-flex; align-items: center; gap: 5px; color: var(--rlc-gold); font-weight: 700; font-size: 14px; }

/* team page: the seasons in one card, a line between them */
.arc-seasons { padding: 6px 26px 10px; }
.arc-season { padding: 16px 0 12px; border-top: 1px solid rgba(255,255,255,.07); }
.arc-season:first-child { border-top: 0; }
.arc-season-h { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-bottom: 8px; font-size: 15px; }
.arc-season-h > b { font-size: 18px; }
.arc-season-titles { display: inline-flex; align-items: center; gap: 6px; color: var(--rlc-gold); font-weight: 700; font-size: 14px; }
.arc-season-pts { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; color: var(--rlc-text-dim); font-size: 14px; }
.arc-season-pts b { color: var(--rlc-text); font: 700 16px var(--rlc-font-num); }
.arc-season-pts i { font-style: normal; color: var(--rlc-text-faint); }

@media (max-width: 1500px) { .arc-ev-cols { grid-template-columns: minmax(0, 1fr); } .arc-block + .arc-block { border-left: 0; border-top: 1px solid rgba(255,255,255,.07); margin-top: 8px; } }
@media (max-width: 1250px) { .arc-split { grid-template-columns: minmax(320px, 40%) minmax(0, 1fr); } .arc-ev-head, .arc-team-head { flex-wrap: wrap; } .arc-champ { max-width: none; } }
.arc-empty { margin: 6px 0; }
`;
