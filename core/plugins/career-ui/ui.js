"use strict";

/**
 * Career UI: puts the game's career screens into the core frame.
 *
 *  - sections Home · Career · Team · Garage · Competitions · Stats (Settings sits behind the avatar),
 *    filled with the game's own tabs (found on screen, so new or modded tabs show up by themselves)
 *  - the player badge, date, money and avatar menu in the header
 *  - a new home screen made from what the game's home screen shows
 *  - controller focus inside the game's screens and dialogs
 *
 * It reads the game's screen and presses the game's own buttons; it never changes game data.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const icon = ctx.icon;
  const ui = ctx.ui;
  const L = (de, en) => ({ de, en });
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  const text = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");

  // ------------------------------------------------------------------ the game's screen

  const snap = () => ctx.game.snapshot() || {};
  /** the game window's live state (S), the snapshot when it cannot be read */
  const gameState = () => {
    try {
      const S = ctx.game.has("S") ? ctx.game.get("S") : null;
      return S && typeof S === "object" ? S : snap();
    } catch (e) {
      return snap();
    }
  };
  const career = () => {
    const s = snap();
    return s.career && s.career.teams ? s.career : null;
  };
  const find = (list, id) => (Array.isArray(list) ? list.find((x) => x && x.id === id) : list ? list[id] : null);
  const me = () => {
    const c = career();
    return c && c.userPlayerId != null ? find(c.players, c.userPlayerId) : null;
  };
  const myTeam = () => {
    const c = career();
    return c ? find(c.teams, c.userTeamId) : null;
  };
  const inCareer = () => !!career() && !!$("#app .navrow");

  function hubTabs() {
    return $$("#app .navrow .nav [data-action='tab'][data-tab]").map((b, i) => {
      const own = [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").trim();
      // the game's own badges: a number, or a dot (".nav-badge.dot": something new without a count)
      const badge = $$("*", b).map(text).find((t) => /^\d+$/.test(t));
      const dot = !badge && b.querySelector(".nav-badge.dot:not(.bad)");
      return { id: b.dataset.tab, label: own || text(b), badge: badge ? Number(badge) : dot ? "dot" : 0, index: i, active: b.classList.contains("active") };
    });
  }
  const activeHubTab = () => {
    const b = $("#app .navrow .nav [data-action='tab'].active");
    return b ? b.dataset.tab : null;
  };
  function pressTab(id) {
    const b = $(`#app .navrow [data-action='tab'][data-tab='${id}']`);
    if (b) b.click();
  }
  /** press a button of the game, found again at the moment of the press */
  function press(selector, index) {
    const list = $$(selector);
    const el = list[index || 0];
    if (el) el.click();
    else ctx.log.warn(`button not found: ${selector}`);
  }
  function careerMenu(action) {
    press("#app [data-action='career-menu']");
    requestAnimationFrame(() => press(`[data-action='${action}']`));
  }

  /** a club without a logo: its initials ("Free Agent" → FA), a one-word name its first three letters */
  function clubInitials(name) {
    const words = String(name || "").split(/\s+/).filter(Boolean);
    return words.length > 1 ? words.slice(0, 3).map((w) => w[0]).join("").toUpperCase() : String(name || "").slice(0, 3);
  }
  function readIdent() {
    const id = $("#app .topbar .ident");
    if (!id) return null;
    const img = $(".crest img", id);
    return {
      logo: img ? img.getAttribute("src") : null,
      name: text($(".ident-name", id)),
      club: text($(".ident-club", id)),
      ovr: text($(".ident-ovr", id)),
    };
  }
  function readStrip() {
    return $$("#app .topbar .statstrip .ss").map((s, i) => ({ key: text($(".ss-k", s)), value: text($(".ss-v", s)), action: s.dataset.action || null, index: i }));
  }

  // ------------------------------------------------------------------ sections and tabs

  const SECTIONS = [
    { id: "home", title: L("Home", "Home"), icon: "home", order: 0 },
    { id: "career", title: L("Karriere", "Career"), icon: "trophy", order: 10 },
    { id: "team", title: L("Team", "Team"), icon: "users", order: 20 },
    // like Rocket League's Garage: your car and your player identity (title)
    { id: "garage", title: L("Garage", "Garage"), icon: "car", order: 25 },
    { id: "competitions", title: L("Wettbewerbe", "Competitions"), icon: "bracket", order: 30 },
    { id: "stats", title: L("Statistiken", "Stats"), icon: "chart", order: 40 },
  ];
  for (const s of SECTIONS) ui.addSection({ ...s, visible: inCareer });

  const SECTION_OF = {
    home: "home",
    squad: "team", lineup: "team", tactics: "team", training: "team", staff: "team", youth: "team", academy: "team",
    transfers: "team", scouting: "team", market: "team", roster: "team",
    objectives: "career", agency: "career", socials: "career", inbox: "career", finances: "career", club: "career",
    board: "career", office: "career", sponsors: "career", contract: "career",
    season: "competitions", events: "competitions", calendar: "competitions", table: "competitions",
    standings: "competitions", bracket: "competitions", schedule: "competitions",
    stats: "stats", records: "stats", history: "stats", archives: "stats",
    locker: "garage", garage: "garage",
    setup: "settings",
  };
  const TITLE_OF = { setup: L("Spiel", "Game"), season: L("Saison", "Season") };

  const useDashboard = () => ctx.settings.get("dashboard") !== false;
  const registered = new Map(); // hub tab id -> remove()
  function syncTabs() {
    const tabs = inCareer() ? hubTabs() : [];
    const seen = new Set();
    for (const t of tabs) {
      seen.add(t.id);
      if (t.id === "home" && useDashboard()) continue;
      const key = `${t.id}|${t.label}`;
      const old = registered.get(t.id);
      if (old && old.key === key) continue;
      if (old) old.off();
      const off = ui.addTab({
        id: "hub." + t.id,
        section: SECTION_OF[t.id] || "career",
        title: TITLE_OF[t.id] || t.label,
        order: t.id === "setup" ? 5 : 10 + t.index,
        visible: inCareer,
        activate: () => pressTab(t.id),
        isActive: () => activeHubTab() === t.id,
        badge: () => (hubTabs().find((x) => x.id === t.id) || {}).badge || 0,
      });
      registered.set(t.id, { key, off });
    }
    for (const [id, r] of registered) {
      if (!seen.has(id) || (id === "home" && useDashboard())) {
        r.off();
        registered.delete(id);
      }
    }
  }

  // ------------------------------------------------------------------ header

  ui.setIdentity(() => {
    const id = readIdent();
    if (!id) return null;
    const badge = roadOf("roadBadge");
    if (badge && !badge.unlocked) return null;
    if (badge && badge.unlocked) {
      id.ovr = String(badge.ovr);
      id.club = badge.club;
    }
    return h(
      "div",
      { class: "cu-badge", title: id.name },
      h(
        "div",
        { class: "cu-badge-in" },
        h(
          "div",
          { class: "cu-logo" },
          badge?.crest
            ? h("span", { style: { background: badge.crest.color, color: "#fff", padding: "5px 7px", fontWeight: "700", fontSize: "12px", clipPath: "polygon(0 0,100% 0,90% 78%,50% 100%,10% 78%)" } }, badge.crest.tag)
            : id.logo
              ? h("img", { src: id.logo, alt: id.club })
              : h("span", null, clubInitials(id.club))
        ),
        h("div", { class: "cu-sep" }),
        h("div", { class: "cu-names" }, h("b", null, id.name), h("span", null, id.club))
      ),
      id.ovr ? h("div", { class: "cu-ovr num" }, h("span", null, id.ovr)) : null
    );
  });

  ui.addHeaderItem({
    id: "career-ui.date",
    order: 10,
    render: () => {
      const c = career();
      if (!c || !inCareer()) return null;
      return h("div", { class: "rlc-head-item" }, icon("calendar", 20), formatDate(c.currentDate));
    },
  });
  ui.addHeaderItem({
    id: "career-ui.money",
    order: 20,
    separator: true,
    render: () => {
      const c = career();
      if (!c || !inCareer()) return null;
      const t = myTeam();
      const value = c.mode === "player" ? c.wallet && c.wallet.balance : t && t.budget;
      if (typeof value !== "number") return null;
      return h("div", { class: "rlc-head-item rlc-coin num", title: ctx.t(L("Dein Geld", "Your money")) }, icon("coin", 20), ctx.ui.money(value, { full: true }));
    },
  });
  ui.setAvatar(() => {
    const c = career();
    return c && c.profile && typeof c.profile.avatar === "string" && inCareer() ? c.profile.avatar : null;
  });

  const MENU = [
    { id: "settings", title: L("Einstellungen", "Settings"), icon: "gear", run: () => ui.select("core.settings") },
    { id: "saves", title: L("Spielstände", "Saved games"), icon: "save", run: () => careerMenu("switch-career"), visible: inCareer },
    { id: "main", title: L("Speichern und Hauptmenü", "Save and main menu"), icon: "exit", run: () => careerMenu("close-career"), visible: inCareer },
    { id: "reset", title: L("Karriere löschen", "Delete career"), icon: "trash", danger: true, run: () => careerMenu("reset-career"), visible: inCareer },
    { id: "quit", title: L("Spiel beenden", "Quit game"), icon: "exit", danger: true, run: () => press("#hub-quit") },
  ];
  MENU.forEach((m, i) => ui.addMenuItem({ ...m, id: "career-ui." + m.id, order: i * 10 }));

  // ------------------------------------------------------------------ home dashboard

  ui.addTab({
    id: "home.dashboard",
    section: "home",
    title: L("Home", "Home"),
    order: 0,
    full: true,
    visible: () => inCareer() && useDashboard(),
    activate: () => {
      if (activeHubTab() !== "home") pressTab("home");
    },
    isActive: () => activeHubTab() === "home",
    render: (el) => renderHome(el),
  });

  // ------------------------------------------------------------------ Team → Training

  // The game opens its training (the Training Center) only from a tile on its home screen, so it had no place in
  // the menu: players could only find it on Home or in the squad's side card. It is a tab of Team now, like the
  // squad and the staff: the tab goes to the game's home and presses that tile.
  const trainingShown = () => !!$("#app .office-window.ow-training");
  let trainingTry = 0;
  /** the navigation count when Team → Training opened it: a close with nothing opened since was the way back */
  let trainingFromTeam = null;
  function openTraining() {
    trainingFromTeam = typeof ui.navSeq === "function" ? ui.navSeq() : null;
    if (trainingShown()) return;
    if (activeHubTab() !== "home") pressTab("home");
    const t0 = ++trainingTry;
    let n = 0;
    const tryIt = () => {
      if (t0 !== trainingTry) return;
      const tile = $("#app .grid-home .tile[data-key='training']");
      if (tile) return tile.click();
      if (++n < 30) setTimeout(tryIt, 50);
      else ctx.log.warn("training: the game's training tile was not found");
    };
    tryIt();
  }
  ui.addTab({
    id: "career-ui.training",
    section: "team",
    title: L("Training", "Training"),
    order: 12,
    visible: () => inCareer(),
    activate: openTraining,
    isActive: trainingShown,
    // reached from Team: Q/E and the top bar open Team's own first screen, not the training again
    remember: false,
  });

  function readHome() {
    const home = $("#app .grid-home");
    if (!home) return null;
    const choices = $$(".match-choice [data-action]", home).map((b, i) => ({
      action: b.dataset.action,
      index: i,
      title: text($(".mc-title", b)) || text(b),
      when: text($(".mc-when", b)),
      sub: text($(".mc-sub", b)),
      comp: text($(".mc-comp", b)),
      crest: ($(".mc-crest img", b) || {}).src || null,
    }));
    const notif = $(".notif-card", home);
    const news = $(".news-panel", home);
    const stand = $(".stand-card", home);
    const tile = $(".tile[data-action]", home);
    const poster = news && $(".gfx-poster", news);
    return {
      choices,
      advance: readAdvance(home),
      messages: notif ? $$(".msg", notif).map((m) => ({ date: text($(".msg-date", m)), title: text($(".msg-title", m)) })) : [],
      news: news ? { tag: text($(".hero-tag", news)), line: text($(".hero-line", news)).replace(text($(".hero-sub", news)), "").trim(), poster: poster ? poster.style.backgroundImage : "" } : null,
      stand: stand ? readStand(stand) : null,
      training: tile ? { title: text($(".tile-title", tile)), desc: text($(".tile-desc", tile)), action: tile.dataset.action } : null,
    };
  }

  // the game's own "Advance" card on a day without a match: a click starts fast-forwarding the calendar,
  // a second click stops it; while it runs the card carries the class "running" (paint-in/out are only its animation).
  // Its week strip (5 days from today, with matches and events) is read too, so the date is right on the card.
  function readAdvance(home) {
    const card = $("[data-action='advance-day']", home || $("#app .grid-home"));
    if (!card) return null;
    const days = $$(".adv-day", card).map((d) => {
      const vs = $(".adv-vs", d);
      return {
        dow: text($(".adv-dow", d)),
        num: text($(".adv-num", d)),
        today: d.classList.contains("today"),
        match: d.classList.contains("match"),
        event: d.classList.contains("event"),
        title: (vs && vs.getAttribute("title")) || "",
        tag: text($(".adv-ev", d)),
        crests: $$(".adv-vs img", d).map((i) => i.src).slice(0, 2),
      };
    });
    const flag = ctx.game.has("autoAdvance") ? ctx.game.get("autoAdvance") : undefined;
    return { running: typeof flag === "boolean" ? flag : card.classList.contains("running"), meta: text($(".card-meta", card)), days };
  }
  function topDate() {
    const bar = $("#app .topbar");
    const m = bar && bar.innerText.match(/(?:Datum|Date)\s*([^\n]+)/i);
    return m ? m[1].trim() : "";
  }
  function advSig() {
    const a = readAdvance();
    // the season end (and its start button) redraws the home too
    if (isSeasonOver()) return "season|" + (seasonPending ? "p" : "") + topDate();
    return a ? (a.running ? "run" : "stop") + "|" + a.meta + "|" + topDate() + "|" + (advPending ? "p" : "") + (nextRun ? "n" : "") : "none";
  }
  // a click: the game waits about 2 s before the first day, so the button says "starting" meanwhile;
  // every click is logged with what the game did, so a click that does nothing can be traced.
  // The game stops fast-forwarding on any click that is not on one of its own buttons, and it listens on the whole
  // window: our click must not travel on to it, or it stops what it has just started.
  let advPending = 0;
  let advNote = "";
  /** the note says that a training holds the day (true only while it does) */
  let advDrill = false;
  const noteNow = () => {
    if (NE) advNote = NE.noteNow(advNote, advDrill, gameState());
    if (!advNote) advDrill = false;
    return advNote;
  };
  /** the game could not work the day out (its error is in core.log, core/game/adapter.js): say so, and what to do */
  const dayFailed = () => {
    if (ui.toast) ui.toast(ctx.t(L("Dieser Tag liess sich nicht berechnen. Der Grund steht in logs\\core.log: stell die Datei bitte auf unseren Discord.", "This day could not be worked out. The reason is in logs\\core.log: please post that file on our Discord.")), "error");
    return ctx.t(L("Dieser Tag liess sich nicht berechnen.", "This day could not be worked out."));
  };
  // one press = one action: a key or pad press can arrive as two clicks; the second one within 500 ms is ignored
  let advLastPress = 0;
  function pressAdvance(ev) {
    if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
    if (Date.now() - advLastPress < 500) return;
    advLastPress = Date.now();
    // while "To next event" runs, Advance (and a click on the Today card) stops that run
    if (nextRun) {
      nextRun.stop = true;
      return;
    }
    const card = $("#app .grid-home [data-action='advance-day']");
    const cur = readAdvance();
    const before = { date: topDate(), running: !!(cur && cur.running) };
    // stop: the game's own stop (what Escape does), no toggle that could start it again
    const stop = ctx.game.get("stopAutoAdvance");
    if (before.running && typeof stop === "function") {
      try {
        stop();
        ctx.game.render();
      } catch (e) {
        ctx.log.warn("advance: stop failed:", e);
      }
      advPending = 0;
      advNote = ctx.t(L("Angehalten am ", "Stopped on ")) + topDate();
      ctx.log.info("advance: stopped by the button on " + topDate());
      ui.refresh();
      return;
    }
    if (!card) {
      ctx.log.warn("advance: the game's advance card is not there (date " + before.date + ")");
      ui.refresh();
      return;
    }
    card.click();
    advNote = "";
    advPending = before.running ? 0 : Date.now();
    ui.refresh();
    setTimeout(() => {
      const now = readAdvance();
      const after = { date: topDate(), running: !!(now && now.running) };
      const modal = ["modal-root", "office-root"].some((id) => {
        const r = document.getElementById(id);
        return !!r && [...r.children].some((c) => c.getClientRects().length > 0);
      });
      ctx.log.info(`advance: click (${before.running ? "stop" : "start"}) ${before.date} -> ${after.date}, running ${after.running}, popup ${modal}`);
      if (!before.running && !after.running && after.date === before.date) {
        // the reason the game gave, not a guess: the season end first, training only when a drill really runs
        const why = NE && NE.stuckReason ? NE.stuckReason({ S: gameState(), popup: modal }) : modal ? "decision" : "none";
        advNote =
          why === "season-end"
            ? ctx.t(L("Die Saison ist vorbei.", "The season is over."))
            : why === "decision"
              ? ctx.t(L("Angehalten: das Spiel wartet auf eine Entscheidung.", "Stopped: the game is waiting for a decision."))
              : why === "drill"
                ? ctx.t(L("Dein Training läuft noch: schliess Rocket League, dann spult der Hub weiter.", "Your training is still running: close Rocket League, then the hub advances."))
                : dayFailed();
        advDrill = why === "drill";
        if (why === "drill" && ui.toast) ui.toast(advNote, "error");
      } else if (!before.running && !after.running) {
        advNote = ctx.t(L("Angehalten am ", "Stopped on ")) + after.date;
      }
      advPending = 0;
      ui.refresh();
    }, 3200);
  }
  // the same stop for the plain "Advance", after the game has drawn the new day
  let roadSeen = null;
  try {
    ctx.hooks.after("hub:render", () => {
      const now = NE && NE.roadKey ? NE.roadKey(roadOf("roadMatchDay")) : null;
      const stop = ctx.game.has("stopAutoAdvance") ? ctx.game.get("stopAutoAdvance") : null;
      if (!nextRun && typeof stop === "function" && ctx.game.has("autoAdvance") && NE.roadStops(ctx.game.get("autoAdvance") === true, roadSeen, now)) {
        roadSeen = now; // first: the redraw below comes back here
        stop();
        advPending = 0;
        advNote = nextNote("road-match", 0);
        ctx.log.info("advance: stopped on " + topDate() + ", a Road to Pro cup match is due");
        setTimeout(() => (ctx.game.render(), ui.refresh()), 0);
      }
      roadSeen = now;
    });
  } catch (e) {
    ctx.log.warn("advance: no stop on cup days:", e);
  }

  // The season is over: the game's engine stops every advance ("season-end") and its own home shows
  // "Start next season" instead. Ours does the same, with the game's own call.
  const isSeasonOver = () => !!(NE && NE.seasonOver ? NE.seasonOver(gameState()) : gameState().seasonComplete);
  /** "Season 2 complete" and who won Worlds, if the game has it */
  function seasonEndInfo() {
    const c = career() || {};
    const evs = Array.isArray(c.events) ? c.events : [];
    const worlds = evs.filter((ev) => ev && (ev.kind === "worlds" || ev.kind === "finals") && ev.stage === "done" && ev.champion != null).pop();
    const champ = worlds ? find(c.teams, worlds.champion) : null;
    return { season: c.season || "", champion: champ && champ.name ? champ.name : null };
  }
  let seasonPending = false;
  async function pressNextSeason(ev) {
    if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
    if (seasonPending) return;
    const hub = typeof window !== "undefined" ? window.hub : null;
    if (!hub || typeof hub.startNextSeason !== "function") {
      ctx.log.warn("next season: window.hub.startNextSeason is not there");
      if (ui.toast) ui.toast(ctx.t(L("Das geht mit dieser Spielversion nicht.", "This does not work with this game version.")), "error");
      return;
    }
    seasonPending = true;
    ui.refresh();
    try {
      const s = await hub.startNextSeason();
      if (s && typeof s === "object") ctx.game.set("S", s);
      // what the game's own button resets as well (calendar page, round, objectives group), where it can be reached
      for (const [k, v] of [["calOffset", 0], ["viewRound", 0], ["objGroup", null]]) if (ctx.game.has(k)) ctx.game.set(k, v);
      ctx.game.render();
      advNote = "";
      ctx.log.info("next season: started, now season " + ((career() || {}).season || "?"));
    } catch (e) {
      ctx.log.warn("next season: failed:", e);
      if (ui.toast) ui.toast(ctx.t(L("Die neue Saison liess sich nicht starten.", "The next season could not be started.")), "error");
    } finally {
      seasonPending = false;
      ui.refresh();
    }
  }
  function nextSeasonLabel() {
    return seasonPending ? ctx.t(L("Startet …", "Starting …")) : ctx.t(L("Neue Saison starten", "Start next season"));
  }
  function advanceLabel(a) {
    if (advPending) return ctx.t(L("Startet …", "Starting …"));
    return a && a.running ? ctx.t(L("Vorspulen stoppen", "Stop advancing")) : ctx.t(L("Vorspulen", "Advance"));
  }

  // "To next event": the calendar moves one day at a time with the game's own step (advanceStep, what its
  // "Advance" runs every second) and stops at the user's next match or training (rules in next-event.js).
  // The game's step does everything a day brings (results, mails, its own stops and its decision popup).
  const NE = ctx.careerNextEvent || (typeof require === "function" ? require("./next-event") : null);
  const NEXT_STEP_MS = 350;
  /** @type {{ days: number, stop: boolean } | null} */
  let nextRun = null;
  const popupOpen = () =>
    ["modal-root", "office-root"].some((id) => {
      const r = document.getElementById(id);
      return !!r && [...r.children].some((c) => c.getClientRects().length > 0);
    });
  function nextNote(reason, days) {
    const t = ctx.t;
    const date = topDate();
    switch (reason) {
      case "match": return t(L("Angehalten: dein nächstes Spiel.", "Stopped: your next match."));
      case "road-match": return t(L("Angehalten: Road-to-Pro Turnier-Spieltag.", "Stopped: Road to Pro tournament match day."));
      case "sim-failed": return t(L("Angehalten: dein Spiel liess sich nicht simulieren.", "Stopped: your match could not be simulated."));
      case "training": return t(L("Angehalten: Training steht an.", "Stopped: training is due.")) + (date ? " · " + date : "");
      case "decision": return t(L("Angehalten: das Spiel wartet auf eine Entscheidung.", "Stopped: the game is waiting for a decision."));
      case "limit": return t(L("Nach {n} Tagen angehalten: kein Termin gefunden.", "Stopped after {n} days: no event found.")).replace("{n}", String(days));
      case "season-end": return t(L("Die Saison ist vorbei.", "The season is over."));
      case "stuck":
      case "error": return dayFailed();
      case "drill": return t(L("Dein Training läuft noch: schliess Rocket League, dann geht es weiter.", "Your training is still running: close Rocket League, then it carries on."));
      default: return t(L("Angehalten am ", "Stopped on ")) + date;
    }
  }
  async function pressNext(ev) {
    if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
    if (Date.now() - advLastPress < 500) return;
    advLastPress = Date.now();
    if (nextRun) {
      nextRun.stop = true;
      return;
    }
    const step = ctx.game.get("advanceStep");
    if (!NE || typeof step !== "function") {
      ctx.log.warn("next event: the game's day step (advanceStep) is not there");
      if (ui.toast) ui.toast(ctx.t(L("Das geht mit dieser Spielversion nicht.", "This does not work with this game version.")), "error");
      return;
    }
    // the game's own advance gives way first
    const stopAuto = ctx.game.get("stopAutoAdvance");
    if (typeof stopAuto === "function" && stopAuto()) ctx.game.render();
    advPending = 0;
    const ids = () => {
      const f = ctx.game.get("decisionIds");
      try {
        return typeof f === "function" ? f() : [];
      } catch (e) {
        return [];
      }
    };
    const start = NE.marks(snap());
    const from = topDate();
    const run = (nextRun = { days: 0, sims: 0, stop: false });
    const mode = NE.modeOf ? NE.modeOf(ctx.settings.get("nextStop")) : "both";
    advNote = "";
    ui.refresh();
    let reason = null;
    try {
      while (!reason) {
        if (run.stop) {
          reason = "stopped";
          break;
        }
        if (popupOpen()) {
          reason = "decision";
          break;
        }
        const known = new Set(ids());
        const prevDate = NE.marks(snap()).date;
        const prevRoad = NE.roadKey(roadOf("roadMatchDay"));
        const old = gameState();
        await step();
        const S = snap();
        // the game's step swallows an error and leaves the old picture, with the answer of some day before in it
        if (gameState() === old) {
          reason = "error";
          break;
        }
        run.days++;
        const curRoad = NE.roadKey(roadOf("roadMatchDay"));
        reason = NE.stopReason({
          start,
          now: NE.marks(S),
          prevDate,
          stopped: S.advance && S.advance.stopped,
          decision: ids().some((id) => !known.has(id)),
          days: run.days,
          mode,
        });
        if (!reason && curRoad && curRoad !== prevRoad && (mode === "both" || mode === "match")) {
          reason = "road-match";
        }
        // the setting says: simulate the match (the game's own series sim) and go on
        if (reason === "match" && NE.simsMatches && NE.simsMatches(mode) && !run.stop) {
          const ok = await simMyMatch(run);
          if (ok) {
            run.sims++;
            reason = null;
          } else reason = run.stop ? "stopped" : "sim-failed";
        }
        if (!reason) {
          ui.refresh();
          await new Promise((r) => setTimeout(r, NEXT_STEP_MS));
        }
      }
    } catch (e) {
      ctx.log.warn("next event: a day step failed:", e);
      reason = "error";
    }
    nextRun = null;
    advDrill = reason === "drill";
    advNote = nextNote(reason, run.days) + (run.sims ? " · " + ctx.t(L("{n} Spiel(e) simuliert", "{n} match(es) simulated")).replace("{n}", String(run.sims)) : "");
    ctx.log.info(`next event (${mode}): ${from} -> ${topDate()}, ${run.days} day(s), ${run.sims} simulated, stopped: ${reason}`);
    ui.refresh();
  }
  /**
   * Simulate the user's match through the game's own buttons, as a player would: "Sim match" on the home screen,
   * then "Sim game" until the series is over, "Full time", and close the full-time screen. False when a step is
   * not there in time (nothing is forced).
   */
  async function simMyMatch(run) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const q = (sel) => document.querySelector(sel);
    const until = async (fn, ms) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (run.stop) return null;
        const v = fn();
        if (v) return v;
        await wait(120);
      }
      return null;
    };
    const ready = (el) => (el && !el.disabled && !el.classList.contains("disabled") ? el : null);
    const sim = await until(() => ready(q("#app [data-action='sim-my']")), 4000);
    if (!sim) {
      ctx.log.warn("next event: no 'Sim match' button on the match day");
      return false;
    }
    sim.click();
    for (let i = 0; i < 12; i++) {
      const b = await until(() => ready(q("[data-action='ss-fulltime']")) || ready(q("[data-action='ss-skip']")) || ready(q("[data-action='ss-sim']")), 20000);
      if (!b) return false;
      const action = b.dataset.action;
      b.click();
      if (action === "ss-fulltime") break;
      await wait(250);
    }
    const close = await until(() => ready(q("[data-action='ft-close']")), 6000);
    if (close) close.click();
    await wait(400);
    return true;
  }
  function nextLabel() {
    return nextRun ? ctx.t(L("Stoppen", "Stop")) : ctx.t(L("Bis zum nächsten Termin", "To next event"));
  }
  function weekStrip(a) {
    if (!a || !a.days || !a.days.length) return null;
    return h(
      "div",
      { class: "cu-week" },
      a.days.map((d) =>
        h(
          "div",
          { class: ["cu-wday", d.today && "today", d.match && "match", d.event && "event"], title: d.title || null },
          h("span", { class: "dow" }, d.dow),
          h("b", null, d.num),
          d.crests.length ? h("span", { class: "crests" }, d.crests.map((src) => h("img", { src }))) : h("span", { class: "tag" }, d.tag || "")
        )
      )
    );
  }

  function readStand(card) {
    const tabs = $$(".ptabs [data-action]", card).map((b, i) => ({ label: text(b), active: b.classList.contains("active"), index: i }));
    // tournament view: group tables drawn as rows of spans
    const groups = $$(".gfx-group", card);
    if (groups.length) {
      const group = groups.find((g) => $(".gfx-row.mine", g)) || groups[0];
      let rows = $$(".gfx-row", group).map((r, i) => {
        const img = $(".gfx-badge img", r);
        return { me: r.classList.contains("mine"), cells: [String(i + 1), text($(".gfx-name", r)), text($(".gfx-pts", r)), text($(".gfx-gd", r))], logo: img ? img.src : null };
      });
      const mine = rows.findIndex((r) => r.me);
      if (rows.length > 5 && mine > 3) rows = rows.slice(0, 3).concat(rows.slice(mine - 1, mine + 1));
      return { group: true, title: null, event: text($(".gfx-event", card)), tabs, head: ["#", "", "Pkt", "TD"], rows: rows.slice(0, 5) };
    }
    const tables = $$("table", card);
    const table = tables.find((t) => $("tr.me", t)) || tables[0];
    if (!table) return { title: text($(".card-h", card)), tabs, head: [], rows: [] };
    const head = $$("thead th", table).map(text);
    let rows = $$("tbody tr", table).map((tr) => {
      const cells = $$("td", tr);
      const img = $("img", tr);
      return { me: tr.classList.contains("me"), cells: cells.map(text), logo: img ? img.src : null };
    });
    // around the player's own row when the table is long
    const mine = rows.findIndex((r) => r.me);
    if (rows.length > 5 && mine > 3) rows = rows.slice(0, 3).concat(rows.slice(mine - 1, mine + 1));
    return { title: text($(".card-h", card)), tabs, head, rows: rows.slice(0, 5) };
  }

  function renderHome(el) {
    const data = readHome();
    const id = readIdent() || {};
    const c = career();
    const player = c && c.mode === "player";
    const t = ctx.t;
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg-image").trim();

    const play = data && data.choices[0];
    const rest = data ? data.choices.slice(1) : [];
    const seasonOver = isSeasonOver();
    const buttons = [];
    if (play) {
      buttons.push(
        h(
          "button",
          { class: "cu-cta", "data-focus-key": "home/play", onclick: () => press(".grid-home .match-choice [data-action]", play.index) },
          icon("play", 18),
          h("span", null, play.title),
          icon("chevron", 18)
        )
      );
    }
    for (const r of rest) {
      buttons.push(
        h("button", { class: "cu-ghost", "data-focus-key": "home/c" + r.index, onclick: () => press(".grid-home .match-choice [data-action]", r.index) }, icon("forward", 18), r.title)
      );
    }
    if (!play && seasonOver) {
      buttons.push(
        h(
          "button",
          { class: ["cu-cta", seasonPending && "running"], "data-focus-key": "home/next-season", onclick: pressNextSeason },
          icon("trophy", 18),
          h("span", null, nextSeasonLabel()),
          icon("chevron", 18)
        )
      );
      buttons.push(
        h(
          "button",
          { class: "cu-ghost", disabled: true, title: t(L("Die Saison ist vorbei.", "The season is over.")), "data-focus-key": "home/next-event" },
          icon("target", 18),
          nextLabel()
        )
      );
    } else if (!play && data && data.advance) {
      const roadMatch = roadOf("roadMatchDay");
      if (roadMatch) {
        buttons.push(
          h(
            "button",
            { class: "cu-cta", "data-focus-key": "home/road-match", onclick: () => ui.select("road-to-pro.cups") },
            icon("trophy", 18),
            h("span", null, t(L("Turnier spielen", "Play Cup Match")) + " · " + (roadMatch.tierLabel || (roadMatch.tier === "G" ? "Community" : roadMatch.tier + "-Tier"))),
            icon("chevron", 18)
          )
        );
      }
      buttons.push(
        h(
          "button",
          { class: [roadMatch ? "cu-ghost" : "cu-cta", (data.advance.running || advPending) && "running"], "data-focus-key": "home/advance", onclick: pressAdvance },
          icon(data.advance.running || advPending ? "pause" : "forward", 18),
          h("span", null, advanceLabel(data.advance)),
          roadMatch ? null : icon("chevron", 18)
        )
      );
      buttons.push(
        h(
          "button",
          { class: "cu-ghost", "data-focus-key": "home/next-event", onclick: pressNext },
          icon(nextRun ? "pause" : "target", 18),
          nextLabel()
        )
      );
    }
    // no "Season overview" button: the Season card below opens it, the bar has Competitions

    const hero = h(
      "section",
      { class: "cu-hero" },
      h("div", { class: "cu-hero-bg", style: bg ? { backgroundImage: bg } : null }),
      h("div", { class: "cu-hero-car" }),
      h(
        "div",
        { class: "cu-hero-text" },
        h("div", { class: "cu-kicker" }, t(career() && career().currentDate === career().startDate ? L("Willkommen", "Welcome") : L("Willkommen zurück", "Welcome back"))),
        h("h1", null, id.name || (me() || {}).name || ""),
        h(
          "p",
          null,
          t(
            player
              ? L("Kämpfe um Titel, steig im Ranking auf und schreibe deine eigene Rocket League Geschichte.", "Fight for titles, climb the rankings and write your own Rocket League story.")
              : L("Verwalte dein Team, kämpfe um Titel und schreibe deine eigene Rocket League Geschichte.", "Run your team, fight for titles and write your own Rocket League story.")
          )
        ),
        h("div", { class: "cu-hero-actions" }, buttons)
      )
    );

    if (!data) {
      el.append(h("div", { class: "cu-home" }, hero));
      return;
    }

    const cards = h("div", { class: "cu-cards" }, (seasonOver && !(data.choices || []).length ? seasonEndCard() : matchCard(data, id)), seasonCard(), standCard(data.stand));
    const tileList = quickTiles(data);
    const tiles = h("div", { class: "cu-tiles", style: { gridTemplateColumns: `repeat(${Math.max(3, tileList.length)}, minmax(0, 1fr))` } }, tileList);
    el.append(h("div", { class: "cu-home" }, hero, quickRow(), cards, tiles));
    watchQuick(el);
  }

  /**
   * The career home for another menu (the "ingame" plugin draws its own over Rocket League): what the home shows and
   * the same buttons behind it.
   */
  if (typeof RLC !== "undefined") RLC.career = {
    home: readHome,
    ident: readIdent,
    date: topDate,
    /** the match buttons of today: 0 = play, 1 = simulate */
    play: (/** @type {number} */ index) => press(".grid-home .match-choice [data-action]", index),
    // from another menu's button: the click that asked for it still travels to the window, where the game takes any click
    // that is not on a button of its own for "stop" (the days never went by in the menu inside Rocket League). So a start
    // waits until that click is through; a stop is done at once, or the late one would start it again.
    advance: () => {
      const cur = readAdvance();
      if (cur && cur.running) return pressAdvance();
      // (60 ms: a page that was drawn again under the finger gets a second click some 10 ms later)
      setTimeout(() => pressAdvance(), 60);
    },
    next: () => pressNext(),
    nextSeason: () => pressNextSeason(),
    seasonOver: isSeasonOver,
    seasonEnd: seasonEndInfo,
    state: () => ({ next: !!nextRun, running: !!((readAdvance() || {}).running || advPending), note: noteNow(), season: seasonPending }),
    nextLabel,
    seasonLabel: nextSeasonLabel,
    menu: careerMenu,
    training: openTraining,
    goTab,
  };

  // ------------------------------------------------------------------ quick icons (other plugins' home cards)

  // ctx.ui.addHomeCard: the home does not scroll, so a plugin's card is a small round button above the table card;
  // it shows a gold count (badge()) and opens the card in a popup
  const valueOf = (/** @type {any} */ v) => {
    if (typeof v !== "function") return v;
    try {
      return v();
    } catch (e) {
      return null;
    }
  };
  const quickBadge = (/** @type {any} */ c) => {
    const b = valueOf(c.badge);
    return b === "dot" || (typeof b === "number" && b > 0) ? b : 0;
  };
  function quickRow() {
    // the bar already leads to every page: a plugin's card shows here only while it has something new (a badge);
    // a card that has its own tile in the row below is not repeated here
    const list = (ui.homeCards ? ui.homeCards() : []).filter((c) => quickBadge(c) && !c.tile);
    if (!list.length) return null;
    return h(
      "div",
      { class: "cu-qrow" },
      h(
        "div",
        { class: "cu-quick" },
        list.map((c) => {
          const badge = quickBadge(c);
          const title = ctx.t(c.title || c.id);
          const hint = valueOf(c.hint);
          return h(
            "button",
            {
              class: ["cu-qbtn", badge && "has"],
              "data-focus-key": "home/q/" + c.id,
              "data-home-card": c.id,
              "aria-label": title,
              onclick: () => openCard(c),
            },
            c.glyph ? h("span", { class: "cu-qglyph" }, c.glyph) : icon(c.icon || "star", 24),
            badge === "dot" ? h("i", { class: "cu-qbadge dot" }) : badge ? h("i", { class: "cu-qbadge" }, badge > 99 ? "99+" : String(badge)) : null,
            h("span", { class: "cu-qtip" }, h("b", null, title), hint ? h("small", null, ctx.t(String(hint))) : null)
          );
        })
      )
    );
  }
  function openCard(c) {
    const chip = valueOf(c.chip);
    ui.overlay({
      kicker: chip || chip === 0 ? ctx.t(String(chip)) : null,
      title: ctx.t(c.title || c.id),
      dismiss: true,
      render: (body, o) => {
        const box = h("div", { class: "cu-qcard" });
        body.append(box);
        try {
          c.render(box, { close: () => o && o.close && o.close() });
        } catch (e) {
          ctx.log.error(`home card ${c.id} failed:`, e);
        }
        // a button inside that leaves the home (to a page) closes the popup with it
        box.addEventListener("click", (e) => {
          const b = e.target && e.target.closest && e.target.closest("button,[role=button]");
          if (b && !b.hasAttribute("data-keep-open")) setTimeout(() => { if (ui.page !== "home.dashboard" && o && o.close) o.close(); }, 0);
        });
      },
    });
  }
  // the counts change while the home is open (a mention, a warning): redraw only the icons
  let quickTimer = null;
  function watchQuick(el) {
    if (quickTimer) clearInterval(quickTimer);
    const sig = () => (ui.homeCards ? ui.homeCards() : []).map((c) => c.id + ":" + quickBadge(c)).join("|");
    let last = sig();
    let lastAdv = advSig();
    quickTimer = setInterval(() => {
      if (!el.isConnected) {
        clearInterval(quickTimer);
        quickTimer = null;
        return;
      }
      const adv = advSig();
      if (adv !== lastAdv) {
        lastAdv = adv;
        ui.refresh();
        return;
      }
      const now = sig();
      if (now === last) return;
      last = now;
      const old = el.querySelector(".cu-qrow");
      const fresh = quickRow();
      if (old && fresh) ctx.dom.keepFocus(el, () => old.replaceWith(fresh));
      else ui.refresh();
    }, 700);
  }

  function cardHead(iconName, title, chip) {
    return h("div", { class: "cu-card-h" }, icon(iconName, 20), h("b", null, title), chip ? h("span", { class: "cu-pill" }, chip) : null);
  }

  /** the season is over: what the game's own home shows, "Season n complete", who won Worlds, Start next season */
  function seasonEndCard() {
    const t = ctx.t;
    const info = seasonEndInfo();
    return h(
      "div",
      { class: ["cu-card featured clickable cu-adv", seasonPending && "running"], role: "button", tabindex: "0", "data-focus-key": "home/next-season-card", onclick: pressNextSeason },
      cardHead("trophy", t(L("Saison {n} beendet", "Season {n} complete")).replace("{n}", String(info.season)), topDate() || null),
      h(
        "div",
        { class: "cu-adv-top" },
        h(
          "div",
          { class: "cu-adv-state" },
          info.champion
            ? t(L("Weltmeister: {c}", "World champion: {c}")).replace("{c}", info.champion)
            : t(L("Die Saison ist vorbei.", "The season is over."))
        )
      ),
      h("div", { class: "cu-adv-btn" }, h("span", { class: "rlc-chip gold" }, icon("trophy", 16), " ", nextSeasonLabel()))
    );
  }

  function matchCard(data, id) {
    const t = ctx.t;
    const m = data.choices.find((x) => x.sub) || data.choices[0];
    if (!m) {
      const roadMatch = roadOf("roadMatchDay") || roadOf("roadNextEvent");
      if (roadMatch) {
        const assetUrl = (rel) => {
          try {
            return rel && typeof ctx.ui.asset === "function" ? ctx.ui.asset(rel) : "";
          } catch {
            return "";
          }
        };
        const tierText = roadMatch.tierLabel || (roadMatch.tier === "G" ? "Community" : `${roadMatch.tier}-Tier`);
        const modeText = roadMatch.modeLabel || (typeof roadMatch.mode === "number" ? `${roadMatch.mode}v${roadMatch.mode}` : roadMatch.mode || "3v3");
        const myName = roadMatch.myName || (myTeam() || {}).name || id.club || "Your Stack";
        const oppName = roadMatch.oppName || roadMatch.opponent?.name || "TBD";
        const myCrestSrc = !roadMatch.mySolo && id.logo ? id.logo : assetUrl(roadMatch.myRankAsset);
        const oppCrestSrc = assetUrl(roadMatch.oppRankAsset);
        let compBadge;
        if (roadMatch.logoSvg) {
          const logoEl = h("span", { style: { display: "inline-flex", width: "20px", height: "20px", flexShrink: "0", alignItems: "center", justifyContent: "center" } });
          logoEl.innerHTML = roadMatch.logoSvg;
          compBadge = h(
            "span",
            { style: { display: "inline-flex", alignItems: "center", gap: "6px" } },
            logoEl,
            `${tierText} · ${roundName(roadMatch.stage)}`
          );
        } else {
          compBadge = `${tierText} · ${roundName(roadMatch.stage)}`;
        }
        return h(
          "div",
          { class: "cu-card featured clickable", role: "button", tabindex: "0", "data-focus-key": "home/road-match-card", onclick: () => ui.select("road-to-pro.cups") },
          cardHead("trophy", roadMatch.today ? t(L("Turnier-Spieltag", "Tournament Match Day")) : t(L("Nächstes Turnier", "Next Tournament")), compBadge),
          h(
            "div",
            { class: "cu-vs" },
            h("div", { class: "cu-team" }, myCrestSrc ? h("div", { class: "cu-crest" }, h("img", { src: myCrestSrc })) : null, h("b", null, myName)),
            h("span", { class: "cu-vs-x" }, "VS"),
            h("div", { class: "cu-team" }, oppCrestSrc ? h("div", { class: "cu-crest" }, h("img", { src: oppCrestSrc })) : null, h("b", null, oppName))
          ),
          h(
            "div",
            { class: "cu-when" },
            icon("calendar", 16),
            roadMatch.title,
            h("span", { class: "dim" }, `${roadMatch.today ? "" : (roadMatch.start ? formatDate(roadMatch.start) + " · " : "")}Bo${roadMatch.bestOf || 3} · ${modeText}`)
          )
        );
      }
      const a = data.advance;
      if (!a) return h("div", { class: "cu-card featured" }, cardHead("star", t(L("Nächstes Spiel", "Next match"))), h("div", { class: "rlc-empty small cu-empty" }, t(L("Heute kein Spiel.", "No match today."))));
      const today = a.days.find((d) => d.today) || a.days[0];
      const busy = a.running || !!advPending || !!nextRun;
      const idle = noteNow() || (today && today.title ? today.title + " · " + t(L("kein Spiel für dich", "no match for you")) : t(L("Heute kein Spiel.", "No match today.")));
      const state = nextRun
        ? t(L("Bis zum nächsten Termin … klick zum Stoppen.", "To next event … click to stop."))
        : busy
          ? t(L("Kalender läuft … klick zum Stoppen.", "Calendar running … click to stop."))
          : idle;
      // the hero above has Advance and To next event: the card only shows the day and the week (nothing twice)
      return h(
        "div",
        { class: ["cu-card cu-adv", busy && "running"] },
        cardHead("calendar", t(L("Heute", "Today")), a.meta || null),
        h(
          "div",
          { class: "cu-adv-top" },
          h("div", { class: "cu-adv-date" }, h("b", null, today ? today.dow + " " + today.num + "." : topDate())),
          h("div", { class: "cu-adv-state" }, state)
        ),
        weekStrip(a)
      );
    }
    const vs = m.sub.split(/\s+vs\.?\s+/i);
    const opponent = vs.length > 1 ? vs[1] : m.sub;
    const home = /^(heim|home)/i.test(vs[0] || "");
    const mine = h("div", { class: "cu-team" }, h("div", { class: "cu-crest" }, id.logo ? h("img", { src: id.logo }) : null), h("b", null, (myTeam() || {}).name || id.club));
    const theirs = h("div", { class: "cu-team" }, h("div", { class: "cu-crest" }, m.crest ? h("img", { src: m.crest }) : null), h("b", null, opponent));
    return h(
      "div",
      { class: "cu-card featured clickable", role: "button", tabindex: "0", "data-focus-key": "home/match", onclick: () => press(".grid-home .match-choice [data-action]", m.index) },
      cardHead("star", t(L("Nächstes Spiel", "Next match")), m.comp),
      h("div", { class: "cu-vs" }, home ? mine : theirs, h("span", { class: "cu-vs-x" }, "VS"), home ? theirs : mine),
      h("div", { class: "cu-when" }, icon("calendar", 16), capitalise(m.when.toLowerCase()), h("span", { class: "dim" }, home ? t(L("Heimspiel", "Home")) : t(L("Auswärts", "Away"))))
    );
  }

  function seasonCard() {
    const t = ctx.t;
    const c = career() || {};
    const strip = readStrip().filter((s) => !/datum|date|geld|money/i.test(s.key));
    const meter = strip.find((s) => /\d+\s*\/\s*\d+/.test(s.value));
    const others = strip.filter((s) => s !== meter);
    const p = me();
    const ss = p && p.season;
    let bar = null;
    if (meter) {
      const [a, b] = meter.value.match(/\d+/g).map(Number);
      bar = h(
        "div",
        { class: "cu-meter" },
        h("div", { class: "cu-meter-row" }, h("span", null, meter.key), h("b", { class: "num" }, meter.value)),
        h("div", { class: "rlc-progress" }, h("i", { style: { width: Math.max(2, Math.min(100, (a / (b || 1)) * 100)) + "%" } }))
      );
    }
    const headline = others.find((s) => /stand|status/i.test(s.key)) || others[0];
    return h(
      "div",
      { class: "cu-card clickable", role: "button", tabindex: "0", "data-focus-key": "home/season-card", onclick: () => ui.select("hub.season") },
      cardHead("trophy", t(L("Saisonübersicht", "Season overview")), t(L("Saison ", "Season ")) + (c.season || "")),
      h(
        "div",
        { class: "cu-season" },
        h("div", { class: "cu-emblem" }, icon("medal", 40)),
        h(
          "div",
          null,
          headline ? h("div", { class: "cu-label" }, headline.key) : null,
          h("div", { class: "cu-big" }, headline ? headline.value : "—"),
          facts(others.filter((s) => s !== headline))
        )
      ),
      ss
        ? h(
            "div",
            { class: "cu-mini" },
            mini(t(L("Spiele", "Games")), ss.games),
            mini(t(L("Siege", "Wins")), ss.wins),
            mini(t(L("Tore", "Goals")), ss.goals),
            mini(t(L("Vorlagen", "Assists")), ss.assists),
            mini("MVPs", ss.mvps)
          )
        : null,
      bar
    );
  }

  /** the game's top strip as short label/value lines: "S1 · 1." is the season and the table position, the
      training button says what is due this week */
  function facts(list) {
    const t = ctx.t;
    const rows = list.map((s) => {
      if (/^S\d+\s*·/.test(s.value)) return [t(L("Tabellenplatz", "Table position")), s.value.split("·").pop().trim()];
      if (s.action === "see-all") return [t(L("Training diese Woche", "Training this week")), s.value];
      return [s.key, s.value];
    });
    if (!rows.length) return null;
    return h("div", { class: "cu-facts" }, rows.map(([k, v]) => h("div", null, h("span", null, k), h("b", null, v))));
  }

  function mini(label, value) {
    return h("div", null, h("b", { class: "num" }, String(value ?? 0)), h("span", null, label));
  }

  function standCard(stand) {
    const t = ctx.t;
    if (!stand) return h("div", { class: "cu-card" }, cardHead("users", t(L("Tabelle", "Table"))));
    const active = stand.tabs.find((x) => x.active);
    const valueCols = stand.head.length > 2 ? [stand.head.length - 2, stand.head.length - 1] : [];
    const title = stand.group ? t(L("Gruppenphase", "Group stage")) : stand.title || t(L("Tabelle", "Table"));
    return h(
      "div",
      { class: "cu-card clickable", role: "button", tabindex: "0", "data-focus-key": "home/table", onclick: () => press(".grid-home .stand-card") },
      cardHead("users", title, stand.event || (active ? active.label : null)),
      h(
        "div",
        { class: "cu-table" },
        stand.rows.map((r) =>
          h(
            "div",
            { class: ["cu-tr", r.me && "me"] },
            h("span", { class: "pos num" }, r.cells[0]),
            r.logo ? h("img", { src: r.logo }) : h("i"),
            h("span", { class: "name" }, r.cells[1] || ""),
            valueCols.map((i) => h("span", { class: "v num" }, r.cells[i] || ""))
          )
        )
      )
    );
  }

  /** when the next training is, from the game's own numbers (the tile's line cut it off): { text, now } or null */
  function trainingWhen() {
    const S = ctx.game.snapshot && ctx.game.snapshot();
    if (!S) return null;
    const tx = (d, e) => ctx.t(L(d, e));
    const days = (n, d1, dn, e1, en) => (n === 1 ? tx(d1, e1) : tx(dn, en)).replace("{n}", String(n));
    if (S.player) {
      const w = S.player.week;
      if (!w || w.daysLeft == null) return null;
      const n = Math.max(0, Number(w.daysLeft) || 0);
      if (w.done) return { text: n === 0 ? tx("Neues Training morgen", "Next drill tomorrow") : days(n, "Nächstes Training in {n} Tag", "Nächstes Training in {n} Tagen", "Next drill in {n} day", "Next drill in {n} days"), now: false };
      return { text: n === 0 ? tx("Heute letzter Trainingstag", "Last day to train") : days(n, "Noch {n} Tag zum Trainieren", "Noch {n} Tage zum Trainieren", "{n} day left to train", "{n} days left to train"), now: true };
    }
    const tr = S.training;
    if (!tr) return null;
    if (tr.ready) return { text: tx("Training bereit", "Training ready"), now: true };
    if (tr.daysLeft == null) return null;
    const n = Math.max(0, Number(tr.daysLeft) || 0);
    return { text: days(n, "Training in {n} Tag", "Training in {n} Tagen", "Training in {n} day", "Training in {n} days"), now: false };
  }
  /** the tile's line without the countdown the game put second (it has its own pill now) */
  function trainingDesc(desc) {
    const S = ctx.game.snapshot && ctx.game.snapshot();
    const parts = String(desc || "").split(/\s+·\s+/);
    if (S && S.player && parts.length > 1) parts.splice(1, 1);
    return S && S.player ? parts.join(" · ") : String(desc || "");
  }

  function quickTiles(data) {
    const t = ctx.t;
    // only what waits for you (training, mail, news): Competitions and Team are in the bar already
    const tiles = [
      data.training && {
        key: "training",
        icon: "dumbbell",
        title: data.training.title || L("Training", "Training"),
        desc: trainingWhen() ? trainingDesc(data.training.desc) : data.training.desc,
        pill: trainingWhen(),
        art: "art/modes/agents-cars.webp",
        run: () => press(".grid-home .tile[data-action]"),
      },
      // a plugin's home card that asks for a tile (ctx.ui.addHomeCard({ tile: { open } })): Ranked, Road to Pro, etc.
      ...(ui.homeCards ? ui.homeCards() : [])
        .filter((c) => c.tile && typeof c.tile.open === "function")
        .map((c) => ({
          key: c.id,
          icon: c.icon || "star",
          title: c.title || c.id,
          desc: String(valueOf(c.hint) || ""),
          pill: quickBadge(c) && quickBadge(c) !== "dot" ? { text: String(quickBadge(c)), now: true } : null,
          art: c.tile.art || null,
          run: () => c.tile.open(),
        })),
      !(ui.homeCards ? ui.homeCards() : []).some((c) => c.tile && c.tile.replacesInbox) && {
        key: "inbox",
        icon: "inbox",
        title: L("Posteingang", "Inbox"),
        desc: data.messages[0] ? data.messages[0].title : L("Keine neuen Nachrichten", "No new messages"),
        run: () => press(".grid-home .notif-card"),
      },
      data.news && {
        key: "news",
        icon: "news",
        title: L("News", "News"),
        desc: data.news.line || data.news.tag,
        poster: data.news.poster,
        run: () => press(".grid-home .news-panel"),
      },
    ].filter(Boolean);
    return tiles.map((x) =>
      h(
        "button",
        { class: "cu-tile", "data-focus-key": "home/tile-" + x.key, onclick: x.run },
        h("div", { class: "cu-tile-art", style: x.poster ? { backgroundImage: x.poster } : x.art ? { backgroundImage: `url("${x.art}")` } : null }),
        x.pill ? h("span", { class: "cu-tile-pill" + (x.pill.now ? " now" : "") }, x.pill.text) : null,
        h("div", { class: "cu-tile-body" }, icon(x.icon, 26), h("b", null, t(x.title)), h("span", null, t(x.desc))),
        h("span", { class: "cu-tile-go" }, icon("chevron", 20))
      )
    );
  }

  // ------------------------------------------------------------------ stats page

  ui.addTab({
    id: "stats.me",
    section: "stats",
    title: L("Meine Karriere", "My career"),
    order: 0,
    visible: () => inCareer() && !!me(),
    render: (el) => renderStats(el),
  });

  function renderStats(el) {
    const t = ctx.t;
    const p = me();
    const c = career();
    if (!p || !c) return;
    const ss = p.season || {};
    const total = {};
    for (const k of Object.keys(ss)) total[k] = (ss[k] || 0) + ((p.career || {})[k] || 0);
    const LABELS = [
      ["games", L("Spiele", "Games")],
      ["wins", L("Siege", "Wins")],
      ["losses", L("Niederlagen", "Losses")],
      ["goals", L("Tore", "Goals")],
      ["assists", L("Vorlagen", "Assists")],
      ["saves", L("Paraden", "Saves")],
      ["shots", L("Schüsse", "Shots")],
      ["mvps", "MVPs"],
    ];
    // one table instead of the same ten numbers twice: the stat, this season, the whole career
    const ROWS = [
      ...LABELS.map(([k, label]) => [label, (o) => formatNumber(o[k] || 0)]),
      [L("Siegquote (Serien)", "Series win rate"), (o) => pct(o.wins, (o.wins || 0) + (o.losses || 0))],
      [L("Trefferquote", "Shot accuracy"), (o) => ratio(o.goals, o.shots)],
    ];
    const table = h(
      "div",
      { class: "cu-me-card" },
      h("div", { class: "cu-me-row head" }, h("span", null, ""), h("span", null, `${t(L("Saison", "Season"))} ${c.season}`), h("span", null, t(L("Karriere", "Career")))),
      ROWS.map(([label, val]) => h("div", { class: "cu-me-row" }, h("span", null, t(label)), h("b", { class: "num" }, val(ss)), h("b", { class: "num" }, val(total))))
    );
    // the game's own wording ("RLCS 2026 Regionalmeister"), the same as on the Titles page
    const titles = (p.titles || []).map((x) => (x.y ? t({ en: "RLCS {year} " + humanize(x.k) }, { year: x.y }) : t({ en: humanize(x.k) })));
    const awards = (p.awards || []).map((a) => `${a.kind === "mvp" ? "MVP" : humanize(a.kind)} · ${a.event || ""}`);
    const honours = h(
      "div",
      { class: "cu-me-card" },
      h("div", { class: "cu-me-h" }, icon("trophy", 18), h("b", null, t(L("Titel und Auszeichnungen", "Titles and awards"))), h("small", null, String(titles.length + awards.length))),
      titles.length || awards.length
        ? h(
            "div",
            { class: "cu-me-list" },
            titles.map((x) => h("div", { class: "cu-me-item" }, icon("trophy", 18), h("span", null, x))),
            awards.map((x) => h("div", { class: "cu-me-item" }, icon("medal", 18), h("span", null, x)))
          )
        : h("p", { class: "cu-me-empty" }, t(L("Noch keine Titel. Sie stehen hier, sobald du einen gewinnst.", "No titles yet. They show here once you win one.")))
    );
    el.append(h("div", { class: "cu-me" }, table, honours));
  }

  // ------------------------------------------------------------------ focus inside the game

  ctx.focus.setModalFinder(() => {
    for (const id of ["modal-root", "office-root"]) {
      const root = document.getElementById(id);
      if (root && [...root.children].some((c) => c.getClientRects().length && c.getBoundingClientRect().height > 20)) return root;
    }
    const menu = $("#app .career-menu-wrap .cm, #app .career-menu-wrap [role='menu']");
    if (menu && menu.getClientRects().length) return menu;
    return null;
  });
  ctx.focus.setGameRoot(() => document.getElementById("app"));
  // where the game's screens start for the controller: on the thing you came for, not on the first card
  // (the match preview starts on "Play match", not on a player; after the match on "Continue")
  if (typeof ctx.focus.preferStart === "function") {
    for (const sel of [
      ".card-talk-main:not([disabled])",
      ".ft-actions .mp-tile:not([disabled])",
      ".mp-tile[data-action='ko-play']:not([disabled])",
      ".mp-tile[data-action='launch-match']:not([disabled])",
    ])
      ctx.focus.preferStart(sel);
  }

  // ---- save list ("Laden"): the game wants a click to pick a save and a second one to load it.
  // Here a click on a save loads it; with keys or a pad the game's gold highlight follows the selection
  // and ✕ loads.
  let pickOnly = false;
  // Clicks or Enter given while the save loads (the game's own list wants two clicks; a long load invites
  // another) would land on the career's first screen: the core holds input back until it shows (input-guard.js).
  const loadPicked = () => {
    const open = $('#app [data-action="pre-open"]');
    if (!open || open.disabled) return;
    open.click();
    if (typeof ui.holdInput === "function") ui.holdInput();
  };
  document.addEventListener("click", (e) => {
    const target = /** @type {any} */ (e.target);
    const row = target && target.closest && target.closest("#app .pl-row");
    if (!row || pickOnly) return;
    if (target.closest(".pl-act") || (target.closest("button") && !target.closest("button").classList.contains("pl-row"))) return;
    setTimeout(loadPicked, 0);
  });
  document.addEventListener("focusin", (e) => {
    const target = /** @type {any} */ (e.target);
    const row = target && target.closest && target.closest("#app .pl-row");
    if (!row || row.classList.contains("on") || ctx.input.pointer) return;
    pickOnly = true;
    try {
      row.click();
    } finally {
      pickOnly = false;
    }
  });

  // ------------------------------------------------------------------ "back" where the game has none

  /** go to one of the game's screens (also the start screen "home", which has no button of its own) */
  function goTab(id) {
    const b = document.createElement("button");
    b.dataset.action = "tab";
    b.dataset.tab = id;
    b.style.display = "none";
    const app = document.getElementById("app");
    if (!app) return;
    app.appendChild(b);
    try {
      b.click();
    } finally {
      b.remove();
    }
  }
  const shown = (el) => !!(el && el.getClientRects().length);
  /** the game's settings page opened from the start screen ("Einrichtung & Community-Bots") */
  const preSetupOpen = () => !career() && !!$("#app .doc-page") && !$("#app .pm-tile");
  ui.onBack(() => {
    // the language list (flag button): the game only closes it with another click on the flag
    if (ctx.game.get("langMenuOpen")) {
      press("#app [data-action='lang-menu']");
      return true;
    }
    const cm = $("#app .career-menu-wrap .cm, #app .career-menu-wrap [role='menu']");
    if (shown(cm)) {
      press("#app [data-action='career-menu']");
      return true;
    }
    if (preSetupOpen()) {
      goTab("home");
      return true;
    }
    // Kick Off, match preview: the game has no Esc there, only its Back tile (back to the clubs)
    const koBack = $("#app .pm.ko.ko-pv .mp-tile[data-action='ko-teams']");
    if (koBack && !$("#app .ko-over")) {
      koBack.click();
      return true;
    }
    return false;
  });
  // the training window opens on its overview every time (the game keeps the last sub view, e.g. kickoffs)
  let trainingOpen = false;
  function syncTraining() {
    const open = !!$("#office-root .ow-training");
    if (trainingOpen && !open && ctx.game.has("drillScreen") && ctx.game.get("drillScreen")) {
      try {
        ctx.game.set("drillScreen", null);
      } catch (e) {
        ctx.log.warn("could not reset the training view: " + e.message);
      }
    }
    // opened from Team and closed with Esc or the back button (nothing else opened since): back to Team, not Home
    if (trainingOpen && !open && trainingFromTeam != null) {
      const seq = trainingFromTeam;
      trainingFromTeam = null;
      if (typeof ui.navSeq === "function" && ui.navSeq() === seq && inCareer()) setTimeout(() => ui.selectSection && ui.selectSection("team"), 0);
    }
    trainingOpen = open;
  }
  const office = document.getElementById("office-root");
  if (office) {
    new MutationObserver(() => syncTraining()).observe(office, { childList: true });
    new MutationObserver(() => queue()).observe(office, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  // the inbox's reading pane: who wrote it and when, above the message
  // ------------------------------------------------------------------ the head over the game's own screens

  // Our pages get the core's head (kicker, big title, one line); the game's own screens (Objectives, Agency, Squad,
  // Season, Game) get the same head, put in front of the screen, so every page of the menu starts the same way.
  // A screen's own heading that would say the same again goes into the head's line instead (Objectives).
  const SECTION_TITLE = Object.fromEntries(SECTIONS.map((x) => [x.id, x.title]));
  SECTION_TITLE.settings = L("Einstellungen", "Settings");
  function syncGameHead() {
    const content = $("#app > .content");
    if (!content) return;
    const id = activeHubTab();
    const old = [...content.children].find((c) => c.classList.contains("cu-ghead"));
    if (!inCareer() || !id || id === "home" || ui.page) {
      if (old) old.remove();
      return;
    }
    const tab = hubTabs().find((x) => x.id === id);
    const title = ctx.t(TITLE_OF[id] || (tab && tab.label) || "");
    const kicker = ctx.t(SECTION_TITLE[SECTION_OF[id] || "career"] || "");
    const sub = id === "objectives" ? $$(".objectives-panel .panel-sub .stat-bit", content).map(text).filter(Boolean).join(" · ") : "";
    const sig = [kicker, title, sub].join("|");
    if (old && old.dataset.sig === sig && content.firstElementChild === old) return;
    const fresh = h("div", { class: "cu-ghead", "data-sig": sig }, h("div", { class: "cu-ghead-k" }, kicker), h("h1", null, title), sub ? h("p", null, sub) : null);
    if (old) old.remove();
    content.prepend(fresh);
  }

  // Objectives: the game draws the screen anew when a group is picked, and its group list (which scrolls on its own
  // in the skin) starts at the top again: the picked group is brought back into the list's view, only the list moves
  function syncObjectives() {
    const list = $("#app .objectives-panel .sog-list");
    if (!list || list.dataset.cuKept) return;
    list.dataset.cuKept = "1";
    const on = list.querySelector(".sog.on");
    if (!on || list.scrollHeight <= list.clientHeight) return;
    const top = on.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    if (top + on.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + on.offsetHeight - list.clientHeight + 8;
  }

  function syncInbox() {
    const read = $("#office-root .ib-read");
    const row = $("#office-root .ib-row.on");
    if (!read || !row) return;
    const key = row.dataset.mid || text(row);
    const old = read.querySelector(":scope > .cu-ib-head");
    if (old && old.dataset.key === key) return;
    if (old) old.remove();
    read.prepend(
      h(
        "div",
        { class: "cu-ib-head", "data-key": key },
        h("span", { class: "cu-ib-from" }, text($(".ib-row-from", row))),
        h("span", { class: "cu-ib-date" }, text($(".ib-row-date", row)))
      )
    );
  }

  // ---- match preview: form of both clubs on the left, the match facts on the right (like the mock-up)
  function teamForm(teamId, before) {
    const c = career();
    if (!c || teamId == null) return [];
    const list = (Array.isArray(c.fixtures) ? c.fixtures : Object.values(c.fixtures || {}))
      .filter((f) => f && f.played && (f.homeId === teamId || f.awayId === teamId) && (!before || f.date <= before))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id))
      .slice(0, 5)
      .reverse();
    return list.map((f) => {
      const home = f.homeId === teamId;
      const mine = home ? f.homeWins : f.awayWins;
      const theirs = home ? f.awayWins : f.homeWins;
      return mine > theirs;
    });
  }
  function syncPreview() {
    const board = $("#office-root .mp-board");
    if (!board) return;
    const id = ctx.game.get("previewFx");
    const c = career();
    const f = c && (c.fixtures || []).find && c.fixtures.find((x) => x && x.id === id);
    const key = String(id) + "|" + ctx.t(L("de", "en"));
    const old = board.querySelector(":scope > .cu-mp-form");
    if (old && old.dataset.key === key) return;
    board.querySelectorAll(":scope > .cu-mp-side").forEach((x) => x.remove());
    if (!f) return;
    const t = ctx.t;
    const side = (sel) => {
      const el = $(sel, board);
      const img = el && $(".mh-crest img", el);
      return { name: text(el && $(".mh-name", el)), logo: img ? img.getAttribute("src") : null };
    };
    const home = side(".mh-home");
    const away = side(".mh-away");
    const pills = (wins) =>
      wins.length
        ? wins.map((w) => h("span", { class: ["cu-form-pill", w ? "w" : "l"] }, w ? t(L("S", "W")) : t(L("N", "L"))))
        : [h("span", { class: "cu-form-none" }, t(L("Noch keine Spiele", "No games yet")))];
    const row = (club, teamId) =>
      h(
        "div",
        { class: "cu-form-row" },
        h("div", { class: "cu-form-crest" }, club.logo ? h("img", { src: club.logo, alt: "" }) : null),
        h("div", { class: "cu-form-text" }, h("b", null, club.name), h("div", { class: "cu-form-pills" }, pills(teamForm(teamId, f.date))))
      );
    const ev = ctx.game.has("eventById") ? safeCall(() => ctx.game.get("eventById")(f.eventId)) : null;
    const evName = (ev && ev.name) || "";
    const mode = `${matchSize(f, evName)}v${matchSize(f, evName)}`;
    const date = ctx.game.has("fmtDate") ? safeCall(() => ctx.game.get("fmtDate")(f.date)) : f.date;
    const fact = (iconName, label, value) => (value ? h("div", { class: "cu-fact" }, icon(iconName, 18), h("span", null, label), h("b", null, value)) : null);
    const where = text($(".mh-where", board));
    board.append(
      h("aside", { class: "cu-mp-side cu-mp-form", "data-key": key }, h("div", { class: "cu-side-h" }, t(L("Form", "Form"))), row(home, f.homeId), row(away, f.awayId)),
      h(
        "aside",
        { class: "cu-mp-side cu-mp-info" },
        h("div", { class: "cu-side-h" }, t(L("Matchdetails", "Match details"))),
        fact("globe", t(L("Arena", "Arena")), where),
        fact("users", t(L("Modus", "Mode")), mode),
        fact("trophy", t(L("Wettbewerb", "Competition")), evName),
        fact("medal", t(L("Format", "Format")), "Best of " + (f.bestOf || 1)),
        fact("calendar", t(L("Datum", "Date")), date)
      )
    );
  }
  function safeCall(fn) {
    try {
      return fn();
    } catch (e) {
      return null;
    }
  }

  function syncPreBack() {
    const page = $("#app .doc-page");
    if (!page || !preSetupOpen() || page.querySelector(":scope > .cu-pre-back")) return;
    page.prepend(
      h("button", { class: "cu-pre-back", type: "button", "data-focus-key": "pre/back", onclick: () => goTab("home") }, icon("back", 18), ctx.t(L("Zurück zum Hauptmenü", "Back to the main menu")))
    );
  }

  // ---- lists where the selection is the choice: with keys or a pad, moving onto an entry picks it
  // (no "move, then ✕" for a kickoff strategy, an objectives group or a region on the world map)
  const PICK_ON_FOCUS = [
    '[data-action="kick-strat-pick"]',
    '[data-action="obj-group"]',
    '[data-action="world-region"]',
    '[data-action="stand-view"]',
    '[data-action="pick-region"]',
    '[data-action="inbox-open"]',
    '[data-action="news-open"]',
  ].join(",");
  const isOn = (el) => /(^|\s)(on|active|picked|sel|selected)(\s|$)/.test(el.className);
  ctx.focus.onMark((target) => {
    const el = target && target.closest && target.closest(PICK_ON_FOCUS);
    if (!el || isOn(el)) return;
    // after the selection has settled (the game redraws on the click)
    setTimeout(() => {
      if (el.isConnected && !isOn(el) && ctx.focus.current === el) el.click();
    }, 0);
  });

  // ------------------------------------------------------------------ Kick Off: difficulty and bots right where they show
  // The game changes a setting with its own "ko-set" action, the arrows on its settings screen.
  // These are the same buttons (same data-action, key and step): the game's own click handler makes
  // the change and draws the screen again; nothing here keeps a setting of its own.
  function koPick(key, value, labels) {
    const arrow = (step, label) =>
      h(
        "button",
        { type: "button", class: "cu-ko-arrow", "data-action": "ko-set", "data-key": key, "data-step": String(step), "aria-label": label, title: label },
        step < 0 ? "◀" : "▶"
      );
    return h("span", { class: "cu-ko-pick" }, arrow(-1, labels[0]), typeof value === "string" ? h("b", null, value) : value, arrow(1, labels[1]));
  }
  let koPreviewWas = false;
  function syncKickoff() {
    // the preview just opened (not drawn again after an arrow): the controller starts on Play, as before
    const preview = !!$("#app .pm.ko.ko-pv");
    if (preview && !koPreviewWas) {
      requestAnimationFrame(() => {
        if (ctx.focus.pointer || !ctx.focus.mark) return;
        const play = $("#app .pm.ko.ko-pv .mp-tile[data-action='ko-play']:not([disabled])");
        if (play) ctx.focus.mark(play, true);
      });
    }
    koPreviewWas = preview;
    const root = $("#app .pm.ko");
    if (!root) return;
    const t = ctx.t;
    const tl = ctx.game.get("tl");
    const gameText = (s) => (typeof tl === "function" ? safeCall(() => tl(s)) || s : s);
    const levels = [t(L("Vorherige Stufe", "Previous level")), t(L("Nächste Stufe", "Next level"))];
    const bots = [t(L("Vorherige Bots", "Previous bots")), t(L("Nächste Bots", "Next bots"))];
    const modes = [t(L("Vorheriger Modus", "Previous mode")), t(L("Nächster Modus", "Next mode"))];
    // The game plays Kick Off as 1v1, 2v2 or 3v3 ("Team size", its settings key teamSize): it fills the starters
    // by rating, keeps your own player among them and asks for the community bots below 3v3. Here only the
    // switch comes forward, out of the settings screen.
    const size = () => {
      const n = ctx.game.has("koSize") ? Number(safeCall(() => ctx.game.get("koSize")())) : NaN;
      return [1, 2, 3].includes(n) ? n : null;
    };
    const sizeNote = (n) => {
      const s = koSizeNote(n);
      return s ? gameText(s) : null;
    };
    // The series is the game's too ("Series length", key bestOf: single game, Bo3, Bo5, Bo7). The game keeps it
    // on the fixture and plays, counts and shows the series by itself, for every team size.
    const series = [t(L("Kürzere Serie", "Shorter series")), t(L("Längere Serie", "Longer series"))];
    const seriesText = () => {
      const k = ctx.game.has("ko") ? safeCall(() => ctx.game.get("ko")) : null;
      const f = ctx.game.has("koBestOfText") ? ctx.game.get("koBestOfText") : null;
      const n = k && k.settings ? Number(k.settings.bestOf) : NaN;
      return typeof f === "function" && [1, 3, 5, 7].includes(n) ? safeCall(() => String(f(n))) : null;
    };

    // the clubs: under "3v3 · Best of 5", where the game only names the difficulty
    const foot = $(".ko-mid-foot", root);
    const mid = foot && $(".ko-mid-k", foot);
    if (mid && !$(".cu-ko-diff", foot)) {
      // "3v3 · Best of 5": the mode and the series each get their own arrows (the line itself is hidden then)
      const line = $(".ko-mid-v", foot);
      const m = koModeLine(text(line), size());
      if (m.mode) foot.append(h("div", { class: "cu-ko-diff cu-ko-mode" }, h("span", { class: "cu-ko-diff-k" }, t(L("Modus", "Mode"))), koPick("teamSize", m.mode, modes)));
      const bo = m.rest || seriesText();
      if (bo) foot.append(h("div", { class: "cu-ko-diff cu-ko-series" }, h("span", { class: "cu-ko-diff-k" }, t(L("Serie", "Series"))), koPick("bestOf", bo, series)));
      if (line && m.mode && bo) line.classList.add("cu-ko-hidden");
      foot.append(h("div", { class: "cu-ko-diff" }, h("span", { class: "cu-ko-diff-k" }, t(L("Schwierigkeit", "Difficulty"))), koPick("difficulty", text(mid), levels)));
    }

    // the match preview: the settings beside the pitch
    const box = $(".ko-pv-set", root);
    if (!box || box.classList.contains("cu-ko-done")) return;
    box.classList.add("cu-ko-done");
    const rows = $$(":scope > .ko-pv-row", box).filter((r) => !r.classList.contains("cp-ko-row"));
    // found by the game's own label, or by place while the panel has its usual eight rows
    // (team size, series, game length, difficulty, bots, arena, boost, kits)
    const rowOf = (label, i) => rows.find((r) => text($(":scope > span", r)) === gameText(label)) || (rows.length === 8 ? rows[i] : null);
    const make = (row, key, labels) => {
      const b = row && $(":scope > b", row);
      if (!b) return null;
      row.classList.add("cu-ko-row");
      row.append(koPick(key, b, labels));
      return row;
    };
    const team = make(rowOf("Team size", 0), "teamSize", modes);
    const note = team && sizeNote(size());
    if (note) team.after(h("div", { class: "cu-ko-note" }, note));
    make(rowOf("Series length", 1), "bestOf", series);
    const diff = make(rowOf("Difficulty", 3), "difficulty", levels);
    make(rowOf("Bots", 4), "botSystem", bots);
    const d = ctx.game.has("koDifficulty") ? safeCall(() => ctx.game.get("koDifficulty")()) : null;
    if (diff && d && d.blurb) diff.after(h("div", { class: "cu-ko-note" }, String(d.blurb)));
    const head = $(".ko-pv-k", box);
    const change = $(".ko-btn", box);
    if (head) {
      head.after(
        h(
          "div",
          { class: "cu-ko-hint" },
          t(L("◀ ▶ ändert es direkt hier · «{btn}» zeigt alle Einstellungen", "◀ ▶ changes it right here · “{btn}” shows every setting"), {
            btn: text(change) || t(L("Ändern", "Change")),
          })
        )
      );
    }
  }
  // right away, not a frame later: the core's focus looks for the pressed arrow again in the next frame
  const appRoot = document.getElementById("app");
  // ---- News fixes: (1) hide phantom "Major" player stat card, (2) preserve scroll position when clicking news rows
  let savedNewsScroll = null;
  function captureNewsScroll() {
    const desk = $("#app .news-desk");
    if (!desk) return;
    const list = desk.querySelector(".nd-list, .news-list") || desk.firstElementChild;
    const scroller = document.scrollingElement || document.documentElement;
    savedNewsScroll = {
      at: Date.now(),
      winY: scroller ? scroller.scrollTop : 0,
      appY: appRoot ? appRoot.scrollTop : 0,
      deskY: desk.scrollTop || 0,
      listY: list ? list.scrollTop || 0 : 0,
    };
  }
  function restoreNewsScroll() {
    if (!savedNewsScroll || Date.now() - savedNewsScroll.at > 800) {
      savedNewsScroll = null;
      return;
    }
    const snap = savedNewsScroll;
    requestAnimationFrame(() => {
      const desk = $("#app .news-desk");
      if (!desk) return;
      const list = desk.querySelector(".nd-list, .news-list") || desk.firstElementChild;
      const scroller = document.scrollingElement || document.documentElement;
      if (scroller && snap.winY) scroller.scrollTop = snap.winY;
      if (appRoot && snap.appY) appRoot.scrollTop = snap.appY;
      if (snap.deskY) desk.scrollTop = snap.deskY;
      if (list && snap.listY) list.scrollTop = snap.listY;
    });
  }
  function hidePhantomMajorInNews() {
    const desk = $("#app .news-desk");
    if (!desk) return;
    const candidates = desk.querySelectorAll("span, div, b, p, a, button");
    for (const el of candidates) {
      if (el.children.length > 0) continue;
      if (String(el.textContent || "").trim().toLowerCase() !== "major") continue;
      const card = el.closest(".nd-player, .news-player, .player-card, .nd-card, .card, section, article") || el.parentElement?.parentElement;
      if (card && card !== desk && !card.classList.contains("news-desk") && /series played|goals|assists|mvps/i.test(card.textContent || "")) {
        card.style.display = "none";
      }
    }
  }
  if (typeof document !== "undefined") {
    document.addEventListener(
      "pointerdown",
      (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest('[data-action="news-open"], .nd-row')) captureNewsScroll();
      },
      true
    );
    document.addEventListener(
      "click",
      (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest('[data-action="news-open"], .nd-row')) {
          if (!savedNewsScroll || Date.now() - savedNewsScroll.at > 400) captureNewsScroll();
          restoreNewsScroll();
        }
      },
      true
    );
  }
  if (appRoot)
    new MutationObserver(() => {
      try {
        syncKickoff();
        hidePhantomMajorInNews();
        restoreNewsScroll();
      } catch (e) {
        ctx.log.warn("kick off: " + (e && e.message));
      }
    }).observe(appRoot, { childList: true, subtree: true });

  // ------------------------------------------------------------------ keep in step with the game

  let lastSig = "";
  let homeSig = "";
  let queued = false;
  // the game's own key strip on its start screens ("Esc Back", "Enter Load"): shown in the core bar instead
  let lastKeys = "";
  function syncGameKeys() {
    // "Load" on the save list is ✕ on the save itself now: no second key for it
    // "Select" is the confirm key anyway: no second Enter in the bar
    const buttons = $$("#app .pre-hint").filter((b) => !b.disabled && !["pre-open", "ko-select"].includes(b.dataset.action));
    const sig = buttons.map((b) => text(b)).join("|");
    if (sig === lastKeys) return;
    lastKeys = sig;
    const slots = ["aux", "aux2"];
    ui.setContextHints(
      "career-ui.game-keys",
      buttons.slice(0, 2).map((b, i) => {
        const key = text($(".pre-key", b));
        const label = text(b).replace(key, "").trim();
        const action = b.dataset.action;
        return {
          action: slots[i],
          key,
          label,
          run: () => {
            const live = $(`#app .pre-hint[data-action="${action}"]`);
            if (live) live.click();
          },
        };
      })
    );
  }

  // ---- language packs, inside the game's own language section (Settings → Game)
  const langForm = { open: false, code: "", name: "", base: "", note: "" };
  function syncLanguageBlock() {
    const section = $('#app .doc-page .doc-section:has([data-action="set-language"])');
    if (!section || section.querySelector(".cu-lang")) return;
    const t = ctx.t;
    const core = window.RLC && window.RLC.bridge;
    const block = h("div", { class: "cu-lang" });
    const draw = () => {
      block.textContent = "";
      block.append(
        h(
          "div",
          { class: "cu-lang-head" },
          h("span", null, t(L("Deine Sprache fehlt? Erstelle ein Sprachpaket, übersetze es und teile es mit anderen.", "Missing your language? Make a language pack, translate it and share it."))),
          h(
            "button",
            { class: "btn", type: "button", onclick: () => ((langForm.open = !langForm.open), draw()) },
            t(langForm.open ? L("Schliessen", "Close") : L("Sprachpaket erstellen", "Create language pack"))
          )
        )
      );
      if (!langForm.open) return;
      const input = (key, ph, w) =>
        h("input", { class: "cu-lang-input", value: langForm[key], placeholder: ph, style: `width:${w}px`, oninput: (e) => (langForm[key] = e.target.value) });
      const langs = window.I18N && window.I18N.languages ? window.I18N.languages().filter((l) => l.code !== "en" && !l.dev) : [];
      const base = h(
        "select",
        { class: "cu-lang-input", onchange: (e) => (langForm.base = e.target.value) },
        h("option", { value: "" }, t(L("Leer (Englisch)", "Empty (English)"))),
        langs.map((l) => h("option", { value: l.code, selected: langForm.base === l.code }, l.name))
      );
      const field = (label, el) => h("label", { class: "cu-lang-field" }, h("span", null, t(label)), el);
      block.append(
        h(
          "div",
          { class: "cu-lang-form" },
          field(L("Sprachcode", "Language code"), input("code", "pl", 110)),
          field(L("Name", "Name"), input("name", "Polski", 200)),
          field(L("Ausgehend von", "Start from"), base),
          h(
            "button",
            {
              class: "btn primary",
              type: "button",
              onclick: () => {
                const code = langForm.code.trim().toLowerCase();
                core
                  .invoke("core", "lang.template", { code, name: langForm.name.trim(), locale: code, base: langForm.base || undefined })
                  .then(
                    (r) => {
                      langForm.note =
                        t(L("Erstellt in {dir}. Übersetze {file} und starte das Spiel neu.", "Created in {dir}. Translate {file} and restart the game."), { dir: r.dir, file: code + ".json" }) +
                        " " +
                        t(L("{game} Spieltexte und {core} BoostHub-Texte zum Übersetzen.", "{game} game texts and {core} BoostHub texts to translate."), r);
                      draw();
                    },
                    (e) => {
                      langForm.note = t("core.error", { msg: e.message });
                      draw();
                    }
                  );
              },
            },
            t(L("Erstellen", "Create"))
          ),
          h("button", { class: "btn", type: "button", onclick: () => core.invoke("core", "openFolder", { which: "plugins" }) }, t(L("Ordner öffnen", "Open folder")))
        )
      );
      if (langForm.note) block.append(h("p", { class: "doc-intro" }, langForm.note));
    };
    draw();
    section.append(block);
  }

  function sync() {
    queued = false;
    syncGameKeys();
    syncLanguageBlock();
    syncPreBack();
    syncInbox();
    syncPreview();
    syncGameHead();
    syncObjectives();
    const on = inCareer();
    document.documentElement.classList.toggle("cu-on", on);
    syncTabs();
    ui.setChrome(on);
    // the game is on its home screen: show the dashboard (unless a core page is open)
    if (on && useDashboard() && activeHubTab() === "home" && !ui.page) ui.select("home.dashboard");
    const sig = [on, activeHubTab(), JSON.stringify(readIdent()), text($("#app .topbar .statstrip")), hubTabs().map((x) => x.id + x.badge).join()].join("|");
    if (sig !== lastSig) {
      lastSig = sig;
      ui.update();
    }
    if (ui.page === "home.dashboard") {
      const hs = text($("#app .grid-home")) + "|" + $$("#app .grid-home img").map((i) => i.src).join();
      if (hs !== homeSig) {
        homeSig = hs;
        ui.refresh();
      }
    }
  }
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(sync);
  };
  const app = document.getElementById("app");
  if (app) new MutationObserver(queue).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"], characterData: true });
  ctx.events.on("settings:changed", queue);
  queue();

  ui.addStyle(CSS);

  // ------------------------------------------------------------------ the home calendar (calendar.js)

  // The game's month card draws one code per day ("O4") over a line and a "⇆" on every transfer window day. It now
  // draws the events as named bars across their days (in lanes when two run at once), the season circuit's free
  // weeks, the user's match days with the opponent's crest, a legend and the next event. Same card, same month
  // buttons (the game's cal-prev / cal-next), same click to the big calendar.
  const KAL = ctx.careerCalendar || (typeof require === "function" ? require("./calendar") : null);
  const calText = {
    legend: {
      "rlcs-top": L("RLCS LAN", "RLCS LAN"),
      rlcs: L("RLCS online", "RLCS online"),
      intl: L("International", "International"),
      special: L("Special Events", "Special events"),
      region: L("Cups deiner Region", "Your region's cups"),
      own: L("Dein Turnier", "Your tournament"),
      free: L("Freie Woche", "Free week"),
      window: L("Transferfenster", "Transfer window"),
      match: L("Dein Spiel", "Your match"),
    },
    free: L("Frei für dein Turnier", "Free for your tournament"),
    freeTitle: L("Freie Woche: Platz für ein eigenes Turnier", "Free week: room for a tournament of your own"),
    now: [L("Läuft: ", "Now: "), L("", "")],
    today: [L("Heute: ", "Today: "), L("", "")],
    soon: [L("Nächstes: ", "Next: "), L(" · morgen", " · tomorrow")],
    later: [L("Nächstes: ", "Next: "), L(" · in {n} Tagen", " · in {n} days")],
  };
  function calendarInput(offset) {
    const g = (n) => (ctx.game.has(n) ? ctx.game.get(n) : null);
    const C = g("C");
    const c = typeof C === "function" ? C() : null;
    if (!c || !c.currentDate) return null;
    const S = gameState();
    const [y, m] = c.currentDate.split("-").map(Number);
    const off = offset != null ? Number(offset) || 0 : Number(g("calOffset")) || 0;
    const first = new Date(Date.UTC(y, m - 1 + off, 1));
    const year = first.getUTCFullYear();
    const month = first.getUTCMonth();
    const events = [];
    for (const e of c.events || []) if (e && e.startDate) events.push({ id: `g${e.id}`, kind: e.kind, name: e.name, startDate: e.startDate, endDate: e.endDate || e.startDate, stage: e.stage });
    const call = (name) => {
      const f = g(name);
      try {
        return typeof f === "function" ? f() : null;
      } catch (e) {
        return null;
      }
    };
    const cup = call("calWorldCup");
    if (cup) events.push(Object.assign({}, cup, { kind: "worldcup" }));
    for (const d of call("calDuels") || []) {
      if (!d || !d.startDate) continue;
      if (d.rlcEvent) events.push(Object.assign({}, d.rlcEvent, { id: d.id, kind: "duel", owner: d.rlcEvent.owner || "plugin", tier: d.rlcEvent.tier || (d.rlcEvent.owner === "tournaments" ? "own" : "intl") }));
      else events.push({ id: d.id, kind: "duel", name: d.name, startDate: d.startDate, endDate: d.endDate || d.startDate, stage: d.stage });
    }
    const tour = S.rlcCore && S.rlcCore.plugins && S.rlcCore.plugins.tournaments;
    const free = tour && tour.circuit && Array.isArray(tour.circuit.free) ? tour.circuit.free : [];
    // the user's matches: the opponent's crest (the game's own crest markup)
    const matches = {};
    const sideOf = g("sideOf");
    const teamById = g("teamById");
    const crest = g("crest");
    for (const f of c.fixtures || []) {
      if (!f || !f.date || typeof sideOf !== "function") continue;
      const side = sideOf(f);
      if (f.homeId !== side && f.awayId !== side) continue;
      const opp = typeof teamById === "function" ? teamById(f.homeId === side ? f.awayId : f.homeId) : null;
      const row = (matches[f.date] = matches[f.date] || { opp: [], played: !!f.played });
      if (opp) row.opp.push({ name: opp.name, html: typeof crest === "function" ? crest(opp, "cal") : "" });
    }
    // the transfer window and the notes, for the month's days
    const windows = {};
    const notes = (S && S.notes) || {};
    const windowOn = g("windowOn");
    const kindText = g("windowKindText");
    if (typeof windowOn === "function") {
      const len = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      for (let d = 1; d <= len; d++) {
        const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const w = windowOn(iso);
        if (w) windows[iso] = `${ctx.t(calText.legend.window)}${typeof kindText === "function" ? ` · ${kindText(w.kind)}` : ""}`;
      }
    }
    return { year, month, today: c.currentDate, events, free, matches, windows, notes };
  }
  function calendarCard(next, args) {
    const input = calendarInput();
    if (!KAL || !input) return next(...args);
    const g = (n) => (ctx.game.has(n) ? ctx.game.get(n) : null);
    const monthName = g("monthName");
    const dowShort = g("dowShort");
    const tl = g("tl");
    const model = KAL.monthModel(input);
    const nextText = (n) => {
      const pick = n.startsToday ? calText.today : n.running ? calText.now : n.inDays === 1 ? calText.soon : calText.later;
      return { lead: ctx.t(pick[0]), tail: ctx.t(pick[1], { n: n.inDays }) };
    };
    const words = {
      dows: [1, 2, 3, 4, 5, 6, 0].map((d) => (typeof dowShort === "function" ? String(dowShort(d)).slice(0, 2) : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][d])),
      legend: Object.fromEntries(Object.entries(calText.legend).map(([k, v]) => [k, ctx.t(v)])),
      free: ctx.t(calText.free),
      freeTitle: ctx.t(calText.freeTitle),
      next: nextText,
    };
    const body = KAL.html(model, words);
    const title = `${typeof monthName === "function" ? monthName(input.month) : input.month + 1} ${input.year}`;
    const head = typeof tl === "function" ? tl("Calendar") : ctx.t(L("Kalender", "Calendar"));
    return (
      `<div class="card rlc-cal-card"><div class="card-h">${head}</div><div class="card-b">` +
      `<div class="cal-head">${KAL.nextHtml(model, words)}<button class="cal-nav" data-action="cal-prev">&#8249;</button><div class="cal-title">${title}</div><button class="cal-nav" data-action="cal-next">&#8250;</button></div>` +
      body +
      "</div></div>"
    );
  }
  /** the month as data (weeks, days, event bars) for another menu; offset counts from the current month */
  if (typeof RLC !== "undefined") RLC.career.month = (/** @type {number} */ offset, /** @type {number} */ lanes) => {
    const input = KAL ? calendarInput(offset || 0) : null;
    return input ? Object.assign({ year: input.year, month: input.month }, KAL.monthModel(Object.assign(input, { lanes: lanes || 3 }))) : null;
  };
  // the big calendar (the game's "Select event" window): the same month, larger, the game's clicks on every day
  function calendarBig(next, args) {
    const g = (n) => (ctx.game.has(n) ? ctx.game.get(n) : null);
    const selected = args[0];
    const bigMonth = g("calBigMonth");
    const input = calendarInput(typeof bigMonth === "function" ? bigMonth(selected) : 0);
    if (!KAL || !input) return next(...args);
    input.lanes = 3;
    const model = KAL.monthModel(input);
    const dowShort = g("dowShort");
    const dayMap = typeof g("eventDayMap") === "function" ? g("eventDayMap")() : {};
    const calDay = g("calDay");
    const simTo = g("simTo");
    const C = g("C");
    const today = typeof C === "function" ? (C() || {}).currentDate : null;
    const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
    const cell = (d) => {
      const ev = dayMap && dayMap[d.iso];
      const cls = [];
      if (ev) cls.push("ev");
      if (ev && String(ev.id) === String(selected)) cls.push("on");
      if (d.iso === calDay) cls.push("sel");
      if (simTo && d.iso > simTo.from && d.iso < today) cls.push("simmed");
      if (simTo && d.iso === simTo.target) cls.push("sim-target");
      const attrs = ev ? ` data-action="cal-event" data-eid="${esc(ev.id)}" data-day="${esc(d.iso)}"` : ` data-action="day-open" data-day="${esc(d.iso)}"`;
      return { cls, attrs: attrs + ' role="button" tabindex="0"' };
    };
    const nextText = (n) => {
      const pick = n.startsToday ? calText.today : n.running ? calText.now : n.inDays === 1 ? calText.soon : calText.later;
      return { lead: ctx.t(pick[0]), tail: ctx.t(pick[1], { n: n.inDays }) };
    };
    return KAL.bigHtml(
      model,
      {
        dows: [1, 2, 3, 4, 5, 6, 0].map((d) => (typeof dowShort === "function" ? String(dowShort(d)).slice(0, 2) : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][d])),
        legend: Object.fromEntries(Object.entries(calText.legend).map(([k, v]) => [k, ctx.t(v)])),
        free: ctx.t(calText.free),
        freeTitle: ctx.t(calText.freeTitle),
        next: nextText,
        selected,
      },
      cell
    );
  }
  // The match preview shows the club's starting three, whatever the match is: in a 1v1 or 2v2 cup and in a showmatch the
  // match itself says who was entered for each side (ikwy's Solo Showdown: all three stood there against zen alone).
  // The pitch has as many places as the match has players a side (a third one said "Nobody fit" in a 2v2).
  // Only while the preview is drawn: the squad page keeps the club's own line-up.
  try {
    let previewed = null;
    ctx.hooks.around("hub:matchPreviewHtml", (next, ...args) => {
      const get = ctx.game.get("previewFixture");
      try {
        previewed = typeof get === "function" ? get() : null;
      } catch (e) {
        previewed = null;
      }
      try {
        return next(...args);
      } finally {
        previewed = null;
      }
    });
    ctx.hooks.around("hub:squadStartingIds", (next, team, ...rest) => {
      const f = previewed;
      const sides = f && team ? (f.rlcEvent && f.rlcEvent.lineups) || f.lineups : null;
      const ids = sides && sides[team.id];
      return Array.isArray(ids) && ids.length ? ids.slice(0, 3) : next(team, ...rest);
    }, { priority: 1000 });
    ctx.hooks.around("hub:previewPitchHtml", (next, ids, places, ...rest) => {
      const size = previewed ? matchSize(previewed) : 3;
      return size < 3 && Array.isArray(ids) ? next(ids.slice(0, size), size, ...rest) : next(ids, places, ...rest);
    }, { priority: 1000 });
  } catch (e) {
    ctx.log.warn("the preview of a 1v1 or 2v2 match keeps the club's line-up:", e);
  }
  try {
    ctx.hooks.around("hub:calBigGridHtml", (next, ...args) => {
      if (ctx.settings.get("calendar") === false) return next(...args);
      try {
        return calendarBig(next, args);
      } catch (e) {
        ctx.log.warn("big calendar:", e);
        return next(...args);
      }
    });
  } catch (e) {
    ctx.log.warn("game window part not found: calBigGridHtml");
  }
  try {
    ctx.hooks.around("hub:calendarCardHtml", (next, ...args) => {
      if (ctx.settings.get("calendar") === false) return next(...args);
      try {
        return calendarCard(next, args);
      } catch (e) {
        ctx.log.warn("calendar card:", e);
        return next(...args);
      }
    });
  } catch (e) {
    ctx.log.warn("game window part not found: calendarCardHtml");
  }

  // ------------------------------------------------------------------ agency: the contract tile shows the contract

  // The game leaves this tile empty (it only opens the contract). It now shows the main terms, in the game's own
  // words (its tl), so the four tiles on top all say something.
  try {
    ctx.hooks.around("hub:agencyContractPanelHtml", (next, ...args) => {
      const html = next(...args);
      try {
        const body = contractTileBody();
        return body ? html.replace('<div class="panel-body"></div>', () => `<div class="panel-body cu-contract">${body}</div>`) : html;
      } catch (e) {
        ctx.log.warn("contract tile:", e);
        return html;
      }
    });
  } catch (e) {
    ctx.log.warn("game window part not found: agencyContractPanelHtml");
  }

  // the agent and coach tiles only showed a car: they now say who works for you (the car stays, smaller, below)
  const tileHook = (id, body) => {
    try {
      ctx.hooks.around(id, (next, ...args) => {
        const html = next(...args);
        try {
          const text = body();
          // a function, not a string: "$10K" in the text must not be read as "$1"
          return text ? html.replace(/<div class="panel-body">(<div class="agy-cars?" aria-hidden="true"><\/div>)<\/div>/, (m, art) => `<div class="panel-body cu-agy">${text}${art}</div>`) : html;
        } catch (e) {
          ctx.log.warn(`${id}:`, e);
          return html;
        }
      });
    } catch (e) {
      ctx.log.warn(`game window part not found: ${id}`);
    }
  };
  const escHtml = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const tileRow = (k, v) => `<div class="cu-ct-row"><span>${escHtml(k)}</span><b>${escHtml(v)}</b></div>`;
  const pctText = (x) => `${Math.round((Number(x) || 0) * 1000) / 10} %`;
  tileHook("hub:agencyAgentsPanelHtml", () => {
    const s = ctx.game.snapshot();
    const list = (s && s.careerChat && s.careerChat.agents) || [];
    const a = list.find((x) => x.current);
    if (!a) {
      const open = list.filter((x) => x.willTake).length;
      return `<div class="cu-agy-name dim">${escHtml(ctx.t(L("Kein Berater", "No agent")))}</div>${tileRow(ctx.t(L("Würden dich nehmen", "Would take you")), String(open))}`;
    }
    return `<div class="cu-agy-name">${escHtml(a.name)}</div>${tileRow(ctx.t(L("Agentur", "Agency")), a.agency || "")}${tileRow(ctx.t(L("Provision", "Commission")), pctText(a.cut))}`;
  });
  tileHook("hub:agencyCoachPanelHtml", () => {
    const s = ctx.game.snapshot();
    const c = s && s.player && s.player.coaches;
    if (!c) return "";
    const list = c.coaches || [];
    const cur = list.find((x) => x.current) || (c.current && list.find((x) => x.tier === c.current)) || null;
    if (cur) return `<div class="cu-agy-name">${escHtml(cur.name)}</div>${tileRow(ctx.t(L("Rolle", "Role")), cur.title || "")}${tileRow(ctx.t(L("Training", "Training")), `XP ×${cur.xp}`)}`;
    const cheapest = list.reduce((m, x) => (m == null || x.cost < m ? x.cost : m), null);
    return `<div class="cu-agy-name dim">${escHtml(ctx.t(L("Kein Trainer", "No coach")))}</div>${tileRow(ctx.t(L("Zur Wahl", "To choose from")), String(list.length))}${cheapest != null ? tileRow(ctx.t(L("Ab", "From")), ctx.ui.money(cheapest)) : ""}`;
  });

  function contractTileBody() {
    const s = ctx.game.snapshot();
    const c = s && s.player && s.player.contract;
    if (!c || c.clubId == null) return "";
    const tl = ctx.game.get("tl");
    const tln = ctx.game.get("tln");
    const money = (n) => ctx.ui.money(n, { full: true });
    const team = ctx.game.has("teamById") ? safeCall(() => ctx.game.get("teamById")(c.clubId)) : null;
    const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
    const row = (k, v) => `<div class="cu-ct-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
    const name = (team && team.name) || c.club || "";
    const earned = c.earned || {};
    const rows = [
      row(tl("Wage"), tl("{money} / wk", { money: money(c.wage || 0) })),
      c.seasons != null ? row(tl("Contract Length"), tln("{n} season left", "{n} seasons left", c.seasons)) : "",
      earned.prize ? row(ctx.t(L("Preisgeld diese Saison", "Prize money this season")), money(earned.prize)) : "",
      earned.paid ? row(ctx.t(L("Boni diese Saison", "Bonuses this season")), money(earned.paid)) : "",
    ].join("");
    return `<div class="cu-ct-club">${esc(name)}</div>${rows}`;
  }

  // ------------------------------------------------------------------ helpers

  function formatDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return iso || "";
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    const de = ctx.dom && RLC_lang() === "de";
    const code = ctx.i18n && typeof ctx.i18n.language === "function" ? String(ctx.i18n.language() || "en") : "en";
    if (!de && code !== "en") {
      try {
        const s = d.toLocaleDateString(code, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
        return s.charAt(0).toUpperCase() + s.slice(1);
      } catch (e) {
        /* a language this browser does not know: English below */
      }
    }
    const wd = (de ? ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"])[d.getUTCDay()];
    const mo = (de ? ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"] : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])[d.getUTCMonth()];
    return de ? `${wd}, ${d.getUTCDate()}. ${mo} ${d.getUTCFullYear()}` : `${wd}, ${d.getUTCDate()} ${mo} ${d.getUTCFullYear()}`;
  }
  /** a field Road to Pro keeps on the player: worth nothing once that plugin is off */
  function roadOf(key) {
    return window.RLC?.plugins?.has("road-to-pro") ? me()?.[key] : null;
  }
  /** a round's name in the player's language (Road to Pro's own words) */
  const ROUND = { "Grand Final": "Finale", Final: "Finale", Semifinals: "Halbfinale", Quarterfinals: "Viertelfinale", "Upper Quarterfinals": "Oberes Viertelfinale", "Lower Quarterfinals": "Unteres Viertelfinale", "Lower Round 1": "Untere Runde 1", "Lower Round 2": "Untere Runde 2", "Round of 16": "Achtelfinale", "Open Qualifiers": "Offene Qualifikation", "Open Bracket": "Offenes Bracket", "Swiss Stage": "Schweizer System", "Group Stage": "Gruppenphase", "Play-In": "Play-in" };
  const roundName = (x) => ctx.t(L(ROUND[x] || x, x));
  function RLC_lang() {
    return ctx.t(L("de", "en"));
  }
  function formatNumber(n) {
    return ctx.ui.number(n);
  }
  function pct(a, b) {
    return b ? Math.round(((a || 0) / b) * 100) + "%" : "–";
  }
  function ratio(a, b) {
    return b ? Math.round(((a || 0) / b) * 100) + "%" : "–";
  }
  function capitalise(s) {
    return s.replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  }
  function humanize(k) {
    return capitalise(String(k || "").replace(/_/g, " "));
  }
};

/**
 * Kick Off's line under the clubs, "3v3 · Best of 5": the mode for its own arrows and the rest of the line.
 * size is the game's team size (koSize) when known; rest is null when the line has no mode to take out.
 * @param {string} line @param {number|null} size @returns {{ mode: string|null, rest: string|null }}
 */
function koModeLine(line, size) {
  const parts = String(line || "")
    .split("·")
    .map((s) => s.trim())
    .filter(Boolean);
  const head = /^([123])v\1$/.exec(parts[0] || "");
  if (head) return { mode: head[0], rest: parts.slice(1).join(" · ") };
  const n = Number(size);
  return { mode: [1, 2, 3].includes(n) ? `${n}v${n}` : null, rest: null };
}
/** the game's own note for a team size below 3v3 (its text, translated by the game), or null @param {number|null} n */
function koSizeNote(n) {
  if (n === 1) return "One car each. Needs the community bots.";
  if (n === 2) return "Two cars a side. Needs the community bots.";
  return null;
}
/**
 * The players a side of a match: what the fixture itself says (a hosted or a circuit tournament, a showmatch or Kick Off,
 * the game's own RLCS 1v1 and 2v2); only a match that says nothing goes by its event's name.
 * @param {any} f @param {string} [name]
 */
function matchSize(f, name) {
  const said = f && (f.rlcEvent && f.rlcEvent.teamSize != null ? f.rlcEvent.teamSize : f.kickoff ? f.teamSize : f.duelId != null ? f.mode : null);
  if ([1, 2, 3].includes(Number(said))) return Number(said);
  return /1v1/i.test(name || "") ? 1 : /2v2/i.test(name || "") ? 2 : 3;
}
module.exports.matchSize = matchSize;
module.exports.koModeLine = koModeLine;
module.exports.koSizeNote = koSizeNote;

const CSS = `
/* player badge (compact so top HUD fits money pill & avatar on all widths) */
.cu-badge { display: flex; align-items: stretch; height: 46px; transform: skewX(-14deg); margin-left: 8px; position: relative; border-radius: 10px; flex-shrink: 1; min-width: 0; }
.cu-badge::before {
  content: ""; position: absolute; inset: 0; border-radius: 10px; padding: 1.5px; pointer-events: none;
  background: linear-gradient(100deg, #f2c46a 0%, rgba(242,196,106,.6) 14%, rgba(255,255,255,.42) 34%, rgba(255,255,255,.3) 100%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
}
.cu-badge::after { content: ""; position: absolute; left: -2px; top: 6px; bottom: 6px; width: 10px; border-radius: 10px; box-shadow: -4px 0 16px rgba(242,196,106,.55); pointer-events: none; }
.cu-badge-in { display: flex; align-items: center; gap: 10px; padding: 0 12px 0 12px; border-radius: 10px 0 0 10px; background: linear-gradient(100deg, rgba(24,29,42,.95), rgba(36,44,64,.85)); min-width: 0; }
.cu-badge-in > * { transform: skewX(14deg); }
.cu-logo { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; overflow: hidden; flex: none; }
.cu-logo img, .cu-logo svg { display: block; width: 100%; height: 100%; max-width: 100%; max-height: 100%; object-fit: contain; }
.cu-sep { width: 1px; height: 26px; background: rgba(255,255,255,.22); flex: none; }
.cu-names { display: flex; flex-direction: column; line-height: 1.1; min-width: 0; }
.cu-names b { font-size: 15.5px; font-weight: 700; letter-spacing: -.01em; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cu-names span { font-size: 11.5px; color: #a8adb8; font-weight: 600; letter-spacing: .02em; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cu-ovr { display: grid; place-items: center; min-width: 48px; padding: 0 10px; border-radius: 0 10px 10px 0; background: linear-gradient(100deg, rgba(120,126,140,.55), rgba(150,156,170,.45)); font-size: 23px; font-weight: 700; flex: none; }
.cu-ovr span { display: inline-block; transform: skewX(14deg); }
.cu-crest { overflow: hidden; display: flex; align-items: center; justify-content: center; }
.cu-crest img, .cu-crest svg, .cu-form-crest img, .cu-form-crest svg { display: block; width: 100%; height: 100%; max-width: 100%; max-height: 100%; object-fit: contain; }

/* home: exactly one window high (the page is "full": no header or hints space of its own), so it never scrolls.
   Everything below the hero keeps its own height (the cards grow with what the game shows: the season card in a
   player career has the standing, two facts, five stats and the coach's trust); the hero gives up the room they
   need, down to what its text takes. Shorter windows get the tighter sizes at the end of this block. */
.cu-home { display: flex; flex-direction: column; height: 100vh; padding: 0 var(--rlc-pad-x) calc(34px + var(--rlc-hints-h)); background: var(--rlc-bg); }
.cu-home > * { flex: none; }
/* the hero runs up behind the (see-through) header, like the mock-up; its text sits at its foot, so a smaller hero
   loses empty room under the header first, never the buttons */
.cu-hero { position: relative; display: flex; flex-direction: column; justify-content: flex-end; min-height: min-content; margin: 0 calc(-1 * var(--rlc-pad-x)); padding: calc(12px + var(--rlc-header-h)) var(--rlc-pad-x) 48px; overflow: hidden; }
.cu-home > .cu-hero { flex: 0 1 calc(380px + var(--rlc-header-h)); }
.cu-hero-bg { position: absolute; inset: 0; background: #11141a center 40% / cover no-repeat; filter: saturate(.45) brightness(.62) contrast(1.05); }
.cu-hero::after { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(90deg, #0b0d11 12%, rgba(11,13,17,.78) 38%, rgba(11,13,17,.25) 70%, rgba(11,13,17,.35) 100%), linear-gradient(0deg, #0b0d11 2%, rgba(11,13,17,0) 42%), linear-gradient(180deg, rgba(11,13,17,.55), rgba(11,13,17,0) 120px); }
.cu-hero-car { position: absolute; right: 3%; top: calc(16px + var(--rlc-header-h)); bottom: 24px; width: 48%; z-index: 1; background: url("art/modes/agents-cars.webp") right center / contain no-repeat; filter: drop-shadow(0 24px 40px rgba(0,0,0,.6)) saturate(.85); opacity: .92; }
.cu-hero-text { position: relative; z-index: 2; max-width: 820px; }
.cu-kicker { color: var(--rlc-gold); font-size: 13px; font-weight: 650; letter-spacing: .28em; text-transform: uppercase; text-shadow: 0 1px 10px rgba(0,0,0,.7); }
.cu-hero-text h1 { margin: 10px 0 10px; font-size: 76px; line-height: .98; font-weight: 800; letter-spacing: -.035em; }
.cu-hero-text p { margin: 0 0 28px; font-size: 18px; line-height: 1.45; color: #c4c7cf; max-width: 540px; }
.cu-hero-actions { display: flex; gap: 14px; flex-wrap: wrap; }
/* the one main action of Home (Ranked's "Start matchmaking"), and the quiet pill beside it */
.cu-cta { display: inline-flex; align-items: center; gap: 14px; height: 58px; padding: 0 22px 0 26px; border: 0; border-radius: 16px; background: linear-gradient(180deg, #f3cd72, #d9a943); color: #17130a; font-size: 18px; font-weight: 750; box-shadow: 0 10px 34px rgba(229,180,83,.3), inset 0 1px 0 rgba(255,255,255,.4); transition: transform .12s, box-shadow .12s; }
.cu-cta span { margin-right: 18px; }
.cu-cta:hover, .cu-cta.gp-focus { transform: translateY(-1px); box-shadow: 0 14px 40px rgba(229,180,83,.42), inset 0 1px 0 rgba(255,255,255,.4); }
.cu-ghost { display: inline-flex; align-items: center; gap: 12px; height: 58px; padding: 0 24px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14); background: rgba(12,14,20,.72); color: var(--rlc-text); font-size: 15px; font-weight: 600; backdrop-filter: blur(8px); }
.cu-ghost:hover, .cu-ghost.gp-focus { border-color: rgba(255,255,255,.3); background: rgba(255,255,255,.06); }
.cu-ghost:disabled { opacity: .45; cursor: default; background: rgba(16,18,23,.72); }
.cu-ghost .rlc-icon { color: var(--rlc-text-dim); }

.cu-cards { position: relative; z-index: 2; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; margin-top: 4px; }
.cu-card { position: relative; display: flex; flex-direction: column; gap: 14px; min-height: 236px; padding: 22px 26px; border-radius: 22px; text-align: left;
  background: linear-gradient(180deg, rgba(22,25,33,.9), rgba(14,16,22,.9)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); color: var(--rlc-text); font: inherit; }
.cu-card.clickable { cursor: pointer; }
.cu-card.clickable:hover { border-color: rgba(255,255,255,.14); }
.cu-label { font-size: 12.5px; color: var(--rlc-text-dim); margin-bottom: 2px; }
.cu-card.featured { border-color: rgba(240,199,104,.35); }
.cu-card.clickable:hover, .cu-card.clickable.gp-focus { border-color: rgba(229,180,83,.6); }
.cu-card-h { display: flex; align-items: center; gap: 12px; font-size: 19px; }
.cu-card-h .rlc-icon { color: var(--rlc-gold); }
.cu-card-h b { font-weight: 700; }
.cu-pill { margin-left: auto; padding: 3px 10px; border-radius: 999px; border: 1px solid var(--rlc-line); color: var(--rlc-text-faint); font-size: 12.5px; font-weight: 600; }
.cu-vs { flex: 1; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; }
.cu-team { display: flex; flex-direction: column; align-items: center; gap: 10px; min-width: 0; }
.cu-team b { font-size: 17px; font-weight: 700; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.cu-crest { width: 68px; height: 68px; display: flex; align-items: center; justify-content: center; padding: 4px; box-sizing: border-box; overflow: hidden; flex: none; }
.cu-crest img, .cu-crest svg { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; object-fit: contain; filter: drop-shadow(0 6px 14px rgba(0,0,0,.45)); }
.cu-vs-x { font-family: var(--rlc-font-num); font-weight: 700; color: var(--rlc-text-dim); font-size: 20px; }
.cu-when { display: flex; justify-content: center; align-items: center; gap: 8px; color: #c4c7cf; font-size: 14px; }
.cu-when .rlc-icon { color: var(--rlc-text-dim); }
.dim { color: var(--rlc-text-dim); }
.cu-when .dim::before { content: "·"; margin-right: 8px; }
.cu-empty { flex: 1; }
.cu-cta.running { background: linear-gradient(180deg, #f3c862, #d9a63a); }
.cu-adv .cu-adv-btn { display: flex; justify-content: center; flex-wrap: wrap; gap: 10px; }
.cu-adv .cu-adv-btn .cu-adv-next { border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.05); color: var(--rlc-text); letter-spacing: .08em; text-transform: uppercase; font-size: 12px; cursor: pointer; font-family: inherit; }
.cu-adv .cu-adv-btn .cu-adv-next:hover { background: rgba(255,255,255,.10); }
.cu-adv .cu-adv-btn .rlc-chip { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; padding: 8px 16px; }
.cu-adv .cu-adv-btn .cu-adv-next.running, .cu-ghost.running { border-color: rgba(229,180,83,.7); color: var(--rlc-gold-2); }
.cu-ghost.running .rlc-icon { color: var(--rlc-gold-2); }
.cu-adv { gap: 12px; }
.cu-adv-top { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; }
.cu-adv-date b { font-size: 30px; font-weight: 750; letter-spacing: -.01em; }
.cu-adv-date span { margin-left: 8px; color: var(--rlc-text-dim); font-size: 14px; }
.cu-adv-state { color: var(--rlc-text-dim); font-size: 14px; text-align: right; }
.cu-adv.running { border-color: rgba(240,199,104,.35); }
.cu-adv.running .cu-adv-state { color: var(--rlc-gold, #f3c862); }
.cu-week { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
.cu-wday { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 4px; border-radius: 10px; background: rgba(255,255,255,.04); border: 1px solid transparent; }
.cu-wday .dow { font-size: 12px; color: var(--rlc-text-dim); text-transform: uppercase; }
.cu-wday b { font-size: 18px; }
.cu-wday .tag { min-height: 20px; font-size: 11px; font-weight: 700; color: var(--rlc-text-dim); }
.cu-wday .crests { display: flex; gap: 2px; min-height: 20px; }
.cu-wday .crests img { width: 20px; height: 20px; object-fit: contain; }
.cu-wday.today { border-color: var(--rlc-gold, #f3c862); background: rgba(243,200,98,.10); }
.cu-wday.match .tag, .cu-wday.match b { color: var(--rlc-gold, #f3c862); }
.cu-wday.event .tag { color: var(--rlc-text); }

.cu-season { display: flex; align-items: center; gap: 18px; }
.cu-emblem { width: 74px; height: 74px; display: grid; place-items: center; border-radius: 18px; color: var(--rlc-gold); background: radial-gradient(circle at 50% 35%, rgba(229,180,83,.22), rgba(229,180,83,.04) 70%); border: 1px solid rgba(229,180,83,.25); }
.cu-big { font-size: 26px; font-weight: 750; letter-spacing: -.01em; }
.cu-season > div:last-child { flex: 1; min-width: 0; }
.cu-facts { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; font-size: 13px; }
.cu-facts > div { display: flex; justify-content: space-between; gap: 14px; }
.cu-facts span { color: var(--rlc-text-dim); }
.cu-facts b { font-weight: 600; text-align: right; }
.cu-mini { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.cu-mini div { display: flex; flex-direction: column; align-items: flex-start; padding: 2px 0; }
.cu-mini b { font: 800 22px/1.1 var(--rlc-font-num); }
.cu-mini span { font-size: 11.5px; color: var(--rlc-text-dim); }
.cu-meter { margin-top: auto; }
.cu-meter-row { display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px; color: var(--rlc-text-dim); }
.cu-meter-row b { color: var(--rlc-text); font-weight: 600; }

.cu-ptabs { display: flex; gap: 6px; flex-wrap: wrap; margin-top: -4px; }
.cu-ptab { padding: 5px 10px; border-radius: 8px; border: 0; background: transparent; color: var(--rlc-text-dim); font-size: 12.5px; font-weight: 600; }
.cu-ptab:hover { color: var(--rlc-text); background: rgba(255,255,255,.05); }
.cu-ptab.on { color: var(--rlc-gold-2); background: var(--rlc-gold-soft); }
.cu-table { display: flex; flex-direction: column; padding: 0; border: 0; background: none; text-align: left; color: inherit; font: inherit; border-radius: 10px; }
.cu-tr { display: grid; grid-template-columns: 26px 26px 1fr auto auto; gap: 12px; align-items: center; height: 36px; padding: 0 6px; border-top: 1px solid rgba(255,255,255,.06); font-size: 14.5px; }
.cu-tr:first-child { border-top: 0; }
.cu-tr img, .cu-tr i { width: 22px; height: 22px; object-fit: contain; }
.cu-tr .pos { color: var(--rlc-text-dim); text-align: center; }
.cu-tr .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cu-tr .v { min-width: 34px; text-align: right; color: #d5d7dc; }
.cu-tr.me { background: linear-gradient(90deg, rgba(229,180,83,.14), rgba(229,180,83,0)); border-radius: 8px; }
.cu-tr.me .name, .cu-tr.me .pos { color: var(--rlc-gold-2); font-weight: 650; }

/* quick icons above the table card */
/* (the row lies over the hero's foot on short windows: only the icons take clicks, not its empty left part) */
.cu-qrow { position: relative; z-index: 3; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; margin: -6px 0 14px; pointer-events: none; }
.cu-quick { grid-column: 3; display: flex; justify-content: flex-end; gap: 12px; pointer-events: auto; }
.cu-qbtn { position: relative; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; border: 1px solid var(--rlc-line-2, rgba(255,255,255,.12)); background: rgba(21,24,30,.82); backdrop-filter: blur(8px); color: var(--rlc-text-dim); transition: color var(--rlc-speed), border-color var(--rlc-speed), background var(--rlc-speed), transform var(--rlc-speed); }
.cu-qbtn:hover, .cu-qbtn.gp-focus, .cu-qbtn:focus-visible { color: var(--rlc-text); border-color: rgba(229,180,83,.7); background: rgba(31,34,41,.92); transform: translateY(-1px); }
.cu-qbtn.has { color: var(--rlc-text); }
.cu-qglyph { font-size: 22px; font-weight: 800; line-height: 1; letter-spacing: -.02em; }
.cu-qbadge { position: absolute; top: -4px; right: -4px; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; background: var(--rlc-gold); color: var(--rlc-gold-ink); font: 800 12px/20px var(--rlc-font-num); font-style: normal; text-align: center; box-shadow: 0 0 0 3px var(--rlc-bg); }
.cu-qbadge.dot { min-width: 12px; width: 12px; height: 12px; padding: 0; top: 0; right: 0; }
/* the icons sit at the right edge of the screen: the tip opens to the left, never past the window (no scrollbars) */
.cu-qtip { position: absolute; top: calc(100% + 10px); right: 0; display: none; flex-direction: column; align-items: flex-end; max-width: 520px; gap: 2px; padding: 7px 12px; border-radius: 10px; background: var(--rlc-surface-solid); border: 1px solid var(--rlc-line); white-space: nowrap; pointer-events: none; z-index: 5; }
.cu-qtip b { font-size: 13px; font-weight: 650; color: var(--rlc-text); }
.cu-qtip small { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 12px; color: var(--rlc-text-dim); }
.cu-qbtn:hover .cu-qtip, .cu-qbtn.gp-focus .cu-qtip, .cu-qbtn:focus-visible .cu-qtip { display: flex; }
.cu-qcard { display: flex; flex-direction: column; gap: 12px; min-width: 460px; max-width: 620px; }
.cu-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; margin-top: 26px; }
/* Stats → My career: one table (season · career) and the honours beside it, one screen */
.cu-me { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 22px; align-items: start; }
.cu-me-card { display: grid; padding: 12px 30px 14px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); min-width: 0; }
.cu-me-row { display: grid; grid-template-columns: minmax(0, 1fr) 140px 140px; align-items: baseline; gap: 14px; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,.07); font-size: 16px; color: var(--rlc-text-dim); }
.cu-me-row:last-child { border-bottom: 0; }
.cu-me-row b { text-align: right; color: var(--rlc-text); font-size: 18px; font-family: var(--rlc-font-num); font-weight: 700; }
.cu-me-row.head { padding: 12px 0; font-size: 12.5px; text-transform: uppercase; letter-spacing: .08em; color: var(--rlc-text-faint); }
.cu-me-row.head span { text-align: right; }
.cu-me-h { display: flex; align-items: center; gap: 12px; padding: 12px 0 10px; }
.cu-me-h b { font-size: 19px; }
.cu-me-h .rlc-icon { color: var(--rlc-gold); }
.cu-me-h small { margin-left: auto; color: var(--rlc-text-faint); font-size: 13px; }
.cu-me-list { display: grid; max-height: calc(100vh - 420px); overflow-y: auto; }
.cu-me-item { display: flex; align-items: center; gap: 12px; padding: 11px 0; border-top: 1px solid rgba(255,255,255,.07); font-size: 16px; font-weight: 650; }
.cu-me-item .rlc-icon { color: var(--rlc-gold); }
.cu-me-empty { margin: 4px 0 10px; color: var(--rlc-text-dim); font-size: 14px; }
@media (max-width: 1200px) { .cu-me { grid-template-columns: 1fr; } }
.cu-tile { position: relative; display: flex; align-items: flex-end; height: 156px; padding: 0; overflow: hidden; border-radius: 22px; text-align: left;
  border: 1px solid rgba(255,255,255,.07); background: linear-gradient(180deg, #1a1d24, #13151a); color: var(--rlc-text); font: inherit; }
.cu-tile:hover, .cu-tile.gp-focus { border-color: rgba(229,180,83,.6); }
.cu-tile-art { position: absolute; inset: 0; background: right 30% center / auto 115% no-repeat; opacity: .5; filter: grayscale(.55) brightness(.75); -webkit-mask: linear-gradient(90deg, transparent 18%, #000 75%); }
.cu-tile-art[style*="art/events"] { background-size: cover; background-position: center; opacity: .35; filter: grayscale(.4) brightness(.6); -webkit-mask: linear-gradient(90deg, transparent 0%, #000 70%); }
.cu-tile-art[style*="sections/"] { background-size: cover; background-position: right center; opacity: .5; filter: saturate(.8) brightness(.8); -webkit-mask: linear-gradient(90deg, transparent 10%, #000 70%); }
.cu-tile-body { position: relative; display: flex; flex-direction: column; gap: 2px; padding: 0 44px 18px 20px; min-width: 0; }
.cu-tile-body .rlc-icon { margin-bottom: 12px; color: #e8e9ec; }
.cu-tile-body b { font-size: 17px; font-weight: 700; }
.cu-tile-body span { font-size: 13px; color: var(--rlc-text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cu-tile-go { position: absolute; right: 16px; bottom: 18px; color: var(--rlc-text-dim); }
.cu-tile-pill { position: absolute; top: 14px; right: 14px; z-index: 1; max-width: calc(100% - 28px); padding: 5px 11px; border-radius: 999px;
  background: rgba(255,255,255,.1); color: #e8e9ec; font-size: 12.5px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cu-tile-pill.now { background: var(--rlc-gold); color: var(--rlc-gold-ink); }

/* shorter windows (1600x900, a 1080p screen with a title bar): the same home, a little tighter; the quick icons sit
   on the hero's foot (on the right, the buttons are on the left) */
@media (max-height: 1040px) {
  .cu-home { padding-bottom: calc(16px + var(--rlc-hints-h)); }
  .cu-home > .cu-hero { flex-basis: calc(340px + var(--rlc-header-h)); }
  .cu-hero { padding-top: calc(8px + var(--rlc-header-h)); padding-bottom: 28px; }
  .cu-hero-text h1 { margin: 10px 0 8px; font-size: 56px; }
  .cu-hero-text p { margin-bottom: 18px; font-size: 16px; }
  .cu-cta, .cu-ghost { height: 46px; }
  .cu-qrow { margin: -34px 0 8px; }
  .cu-card { min-height: 0; padding: 16px 20px; gap: 10px; }
  .cu-crest { width: 60px; height: 60px; }
  .cu-emblem { width: 64px; height: 64px; }
  .cu-big { font-size: 24px; }
  .cu-facts { margin-top: 6px; gap: 3px; }
  .cu-mini div { padding: 6px 9px; }
  .cu-mini b { font-size: 17px; }
  .cu-tr { height: 32px; }
  .cu-tiles { margin-top: 16px; }
  .cu-tile { height: 112px; }
  .cu-tile-body { padding-bottom: 14px; }
  .cu-tile-body .rlc-icon { margin-bottom: 6px; }
  .cu-tile-go { bottom: 14px; }
}
/* small windows (1366x768): no subtitle under the name, no fact lines in the season card (the table and the
   training tile show them) */
@media (max-height: 860px) {
  .cu-home { padding-bottom: calc(10px + var(--rlc-hints-h)); }
  .cu-home > .cu-hero { flex-basis: calc(280px + var(--rlc-header-h)); }
  .cu-hero { padding-top: calc(6px + var(--rlc-header-h)); padding-bottom: 22px; }
  .cu-hero-text h1 { margin: 8px 0 12px; font-size: 44px; }
  .cu-hero-text p { display: none; }
  .cu-cta, .cu-ghost { height: 44px; }
  .cu-qrow { margin: -30px 0 6px; }
  .cu-card { padding: 14px 18px; }
  .cu-crest { width: 52px; height: 52px; }
  .cu-emblem { width: 56px; height: 56px; }
  .cu-big { font-size: 22px; }
  .cu-facts { display: none; }
  .cu-mini div { padding: 5px 8px; }
  .cu-mini b { font-size: 16px; }
  .cu-meter-row { margin-bottom: 6px; }
  .cu-tr { height: 30px; }
  .cu-adv-date b { font-size: 24px; }
  .cu-wday { padding: 4px; }
  .cu-tiles { margin-top: 14px; }
  .cu-tile { height: 96px; }
  .cu-tile-body .rlc-icon { margin-bottom: 4px; }
}

/* stats */
.cu-statgrid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }
.cu-stat { display: flex; flex-direction: column; gap: 4px; padding: 18px 20px; border-radius: 14px; background: var(--rlc-surface); border: 1px solid var(--rlc-line); }
.cu-stat b { font-size: 30px; font-weight: 600; }
.cu-stat span { color: var(--rlc-text-dim); font-size: 13px; }
`;
