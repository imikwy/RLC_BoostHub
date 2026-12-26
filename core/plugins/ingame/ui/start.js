"use strict";

/**
 * Before a career: the title ("press to start"), the main menu, the saves, and making a new career (kind, club,
 * details). The game's own screens do the work underneath; these are only drawn anew and press the same buttons.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, $, $$, safe, g, menuList, crest, act } = ig;
  const set = (name, v) => ctx.game.has(name) && ctx.game.set(name, v);
  const step = () => g("preStep") || "door";
  /** a button of the game's own screen, looked up when it is pressed: the game draws its screens anew at any time */
  const again = (sel, i) => {
    const b = $$(sel)[i];
    if (b) b.click();
    setTimeout(ig.sync, 40);
  };

  // ------------------------------------------------------------------ the title

  let title = ctx.settings.get("titleScreen") !== false && !sessionStorage.getItem("ig.started") && !ig.career();
  ig.start = (source) => {
    if (!title) return false;
    title = false;
    sessionStorage.setItem("ig.started", "1");
    if (source !== "auto") ig.car("go");
    const el = ig.state.el;
    if (el) el.classList.add("go");
    setTimeout(() => ig.sync(), ig.lite ? 0 : 380);
    return true;
  };
  ig.screens.set("title", {
    shot: "title",
    cls: "title",
    draw(el) {
      const key = h("span", null);
      const drawKey = () => key.replaceChildren(...ig.keys("confirm"));
      drawKey();
      el.append(
        h("div", { class: "ig-logo" }, h("small", null, "RL Career"), h("b", null, "BoostHub")),
        h("button", { class: "ig-press", onclick: () => ig.start("mouse") }, ...(RLC.shell.mode === "keyboard" ? [t(L("Klicken oder ", "Click or press ")), key, t(L(" zum Starten", " to start"))] : [t(L("Drücke ", "Press ")), key, t(L(" zum Starten", " to start"))]))
      );
      el.addEventListener("click", () => ig.start("mouse"));
    },
    sig: () => RLC.shell.mode,
    hints: () => [],
  });
  window.addEventListener("keydown", (e) => {
    if (title && ig.state.front === "title" && !e.repeat && e.key !== "Escape") {
      e.preventDefault();
      e.stopPropagation();
      ig.start("keyboard");
    }
  }, true);

  // ------------------------------------------------------------------ the main menu

  const saves = () => g("preSaves") || null;
  const newest = () => (saves() || []).slice().sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))[0] || null;
  const src = (l) => (l ? safe(() => g("logoSrc")(l), "") : "");
  const goto = (s) => {
    if (s === "career") act({ action: "pre-career" });
    else if (s === "load") act({ action: "pre-load" });
    else act({ action: s });
    ig.sync();
  };
  let extras = false;
  let beside = ""; // the entry of the list that "right" left for the Discord card
  const back = (id, fn) => {
    ig.back = id;
    fn();
    ig.sync();
  };

  // the list of saves is read by the game when its load screen opens: asked for once, quietly
  let askedSaves = false;
  function askSaves() {
    if (askedSaves || saves()) return;
    askedSaves = true;
    const was = step();
    act({ action: "pre-load" });
    setTimeout(() => {
      if (step() === "load" && was === "door") act({ action: "pre-door" });
      ig.sync();
    }, 350);
  }

  function open(save) {
    if (!save) return;
    act({ action: "pre-load" });
    // the game opens a save that is pressed while it is the selected one: it is only selected here, or it opened twice
    // (every plugin started the career two times: titles told twice)
    if (ctx.game.has("preLoadPick")) set("preLoadPick", save.id);
    else act({ action: "pre-pick-save", id: save.id });
    ig.car("go");
    loading(save);
    act({ action: "pre-open", id: save.id });
    if (typeof ctx.ui.holdInput === "function") ctx.ui.holdInput();
  }
  /** a save by its id, also one that was written a moment ago (the list is read again first) */
  ig.openSave = (id) => {
    askedSaves = false;
    act({ action: "pre-load" });
    let tries = 0;
    const look = () => {
      const s = (saves() || []).find((x) => x.id === id);
      if (s) return open(s);
      if (++tries < 40) setTimeout(look, 150);
    };
    setTimeout(look, 250);
  };

  /** while a career opens: its crest, until the menu shows */
  function loading(save) {
    const el = h("div", { class: "ig-loading" }, crest(src(save.logo), save.club), h("b", null, save.club || save.name), h("i", null));
    ig.root.append(el);
    const t0 = Date.now();
    const id = setInterval(() => {
      if (!ig.career() && Date.now() - t0 < 30000) return;
      clearInterval(id);
      el.classList.add("out");
      setTimeout(() => el.remove(), 420);
    }, 120);
  }
  const saveLine = (s) => [t(s.mode === "player" ? L("Spielerkarriere", "Player career") : L("Managerkarriere", "Manager career")), ig.seasonName(s.season || 1)].join(" · ");
  const nextLine = (s) => (s.next && s.next.opponent ? "vs " + s.next.opponent + (s.next.event ? " · " + s.next.event : "") : "");

  ig.screens.set("door", {
    shot: "menu",
    sig: () => JSON.stringify([saves(), extras, ctx.i18n.language(), ig.friendCareers ? ig.friendCareers().map((x) => [x.id, x.title, x.sub, x.live]) : 0]),
    draw(el) {
      askSaves();
      const s = newest();
      const items = [];
      if (extras) {
        el.append(ig.head(L("Mehr", "More"), "BoostHub " + RLC.version, () => ((extras = false), (ig.back = "door"), ig.sync()), L("Zurück", "Back")));
        items.push(
          { id: "world", icon: "globe", title: L("Welt bearbeiten", "World editor"), sub: L("Eigene Vereine und Spieler für neue Karrieren", "Your own clubs and players for new careers"), run: () => press("#app .pm-door-world") },
          ...(RLC.saveBackups ? [{ id: "backups", icon: "save", title: L("Backups", "Backups"), sub: L("Einen früheren Stand zurückholen", "Bring back an earlier state"), run: () => ig.backups() }] : []),
          { id: "setup", icon: "pulse", title: L("Einrichtung & Community-Bots", "Setup & community bots"), sub: L("Rocket League, BakkesMod, Bots", "Rocket League, BakkesMod, bots"), run: () => act({ action: "tab", tab: "setup" }) },
          { id: "log", icon: "news", title: L("Neuigkeiten", "Update logs"), run: () => press("#app [data-rlc-changelog]") },
          { id: "lang", icon: "chat", title: L("Sprache", "Language"), run: () => language() }
        );
      } else {
        el.append(h("div", { class: "ig-logo small" }, h("small", null, "RL Career"), h("b", null, "BoostHub")));
        if (s) items.push({ id: "continue", hero: true, icon: "play", title: L("Fortsetzen", "Continue"), sub: [s.club, s.next && s.next.opponent && "vs " + s.next.opponent].filter(Boolean).join(" · "), run: () => open(s) });
        // a friend is in our career right now: that comes first, before a career of my own
        const with4 = ig.friendCareers ? ig.friendCareers() : [];
        const on = with4.find((/** @type {any} */ x) => x.live); // (one that was never entered yet counts too)
        if (on) {
          for (const x of items) x.hero = false;
          items.unshift({ ...on, title: on.short, hero: true, sub: t(L("Gerade online, geh hinein", "Online right now, join in")) });
        }
        items.push(...with4.filter((/** @type {any} */ x) => x !== on));
        items.push(
          { id: "new", hero: !s && !on, icon: "trophy", title: L("Neue Karriere", "New career"), sub: L("Manager, Spieler, Road to Pro oder RLCS History", "Manager, player, Road to Pro or RLCS History"), run: () => (act({ action: "pre-career" }), goto("pre-new")) },
          ...(s ? [{ id: "load", icon: "save", title: L("Karriere laden", "Load career"), badge: (saves() || []).length > 1 ? (saves() || []).length : 0, run: () => goto("load") }] : []),
          { id: "kick", icon: "target", title: L("Kick Off", "Kick Off"), sub: L("Jeder Verein gegen jeden", "Any club against any other"), run: () => press("#app .pm-door-kick") },
          { id: "coop", icon: "users", title: L("Mit Freunden", "With friends"), sub: L("Mit Freunden in eine Karriere", "One career with friends"), run: () => (ig.friends && RLC.together ? ig.friends() : press("#app [data-rlc-coop-menu]")) },
          { id: "more", icon: "menu", title: L("Mehr", "More"), run: () => ((extras = true), ig.sync(), ig.front("door", "on")) },
          { id: "quit", icon: "exit", quiet: true, title: L("Beenden", "Quit"), run: () => ig.quit() }
        );
      }
      items[0].on = true; // the start is the list, never the card above it
      el.append(menuList(items, { id: extras ? "more" : "door" }));
      // top right, where a career has its date and money: the way to BoostHub's Discord (plugin "community")
      const dc = extras ? null : RLC.community;
      if (dc)
        el.append(
          h("button", { class: "s-discord g-glass", "data-focus-key": "ig/door/discord", onclick: () => dc.join() }, h("span", { class: "s-dc-mark" }, dc.mark(38)), h("span", { class: "s-dc-t" }, h("b", null, t(dc.say.title)), h("span", null, t(dc.say.what)), h("small", null, t(dc.say.soon))))
        );
      if (!extras && s)
        el.append(
          h("button", { class: "ig-next g-glass rlc-no-focus", tabindex: "-1", onclick: () => open(s) }, h("small", null, [t(L("Letzter Spielstand", "Last save")), saveLine(s)].join(" • ")), h("div", null, crest(src(s.logo), s.club), h("b", null, s.club), h("span", { class: "d" }, nextLine(s) || safe(() => g("fmtDate")(s.date), s.date))))
        );
    },
    // the Discord card lies above the list's row, where left and right alone do not find it
    action(a) {
      if (a !== "left" && a !== "right") return false;
      const card = ig.state.el && ig.state.el.querySelector(".s-discord");
      const now = ctx.focus.current;
      if (!card || !now) return false;
      if (a === "right" && now.closest(".ig-list")) {
        beside = now.getAttribute("data-focus-key");
        ctx.focus.mark(card, true);
        return true;
      }
      if (a === "left" && now === card) {
        const rows = [...ig.state.el.querySelectorAll(".ig-item")];
        const row = rows.find((x) => x.getAttribute("data-focus-key") === beside) || rows[0];
        if (row) ctx.focus.mark(row, true);
        return !!row;
      }
      return false;
    },
    back() {
      if (!extras) return;
      extras = false;
      ig.front("door", "back");
    },
    hints: () => [["confirm", L("Auswählen", "Select")], ...(extras ? [["back", L("Zurück", "Back")]] : []), ["options", L("Einstellungen", "Settings"), () => ig.settings()]],
  });
  const press = (sel) => {
    const b = $(sel);
    if (b) b.click();
    else {
      // the button lives on the game's first screen: go there first
      act({ action: "pre-door" });
      setTimeout(() => ig.press(sel), 60);
    }
    setTimeout(ig.sync, 30);
  };
  /** a language's name alone: its button in the game's menu has a flag (or two letters for one) and a tick beside it */
  const langName = (/** @type {any} */ x) => ((x.querySelector(".lang-name") || x).textContent || "").trim() + (x.getAttribute("aria-checked") === "true" ? "  ✓" : "");
  /** the game's language, from its own menu */
  async function language() {
    const b = $("#app .lang-btn");
    if (b) b.click();
    await new Promise((r) => setTimeout(r, 120));
    const opts = $$("[data-action='set-lang'], [data-action='lang-set'], .lang-menu [data-lang], .lang-menu button").filter((x) => x.getClientRects().length || x.textContent.trim());
    if (!opts.length) return;
    const pick = await ctx.ui.choice({ title: L("Sprache", "Language"), options: opts.map((x, i) => ({ label: langName(x), value: i + 1 })) });
    if (pick) opts[pick - 1].click();
    else if ($("#app .lang-btn[aria-expanded='true']")) $("#app .lang-btn").click();
  }

  // ------------------------------------------------------------------ the saves

  let at = "";
  ig.screens.set("load", {
    shot: "career",
    mid: 0.05,
    cls: "g-two saves",
    sig: () => JSON.stringify([saves(), g("preDeleteArmed")]),
    draw(el) {
      const all = (saves() || []).slice().sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
      if (!all.some((s) => s.id === at)) at = all[0] ? all[0].id : "";
      el.append(ig.head(L("Karriere laden", "Load career"), all.length === 1 ? t(L("1 Spielstand", "1 save")) : t(L("{n} Spielstände", "{n} saves"), { n: all.length }), () => back("door", () => act({ action: "pre-door" })), L("Zurück", "Back")));
      if (!all.length) return void el.append(h("div", { class: "g-left" }, ig.sec(L("Noch keine Spielstände", "Nothing saved yet"))));
      const info = h("div", { class: "g-panel g-glass s-save mv" });
      const day = (d) => safe(() => g("fmtDate")(d), d);
      const cards = new Map();
      const show = (s) => {
        at = s.id;
        cards.forEach((c, id) => c.classList.toggle("on", id === at));
        info.replaceChildren(
          h("div", { class: "s-club" }, crest(src(s.logo), s.club), h("div", null, h("b", null, s.club), h("span", null, saveLine(s)), h("span", null, [s.manager, day(s.date)].filter(Boolean).join(" • ")))),
          s.next && s.next.opponent ? h("div", { class: "g-inset" }, h("span", { class: "g-k" }, t(L("Nächstes Match", "Next match"))), h("b", null, "vs " + s.next.opponent), h("span", null, [s.next.event, day(s.next.date)].filter(Boolean).join(" • ")), h("span", { class: "g-thumb" }, crest(src(s.next.opponentLogo), s.next.opponent))) : "",
          h("div", { class: "g-btns" }, ig.btn2("ig/save/edit", "edit", L("Bearbeiten", "Edit"), () => (act({ action: "pre-edit", id: at }), ig.sync())), ig.btn2("ig/save/delete", "trash", L("Löschen", "Delete"), () => ask(at)))
        );
      };
      all.forEach((s, i) => {
        const when = safe(() => new Date(s.savedAt).toLocaleString(ctx.i18n.locale(), { day: "numeric", month: "short" }), "");
        const c = ig.card({ key: "ig/save/" + s.id, i: Math.min(i, 8), first: all.some((x) => x.id === at) ? s.id === at : i === 0, art: crest(src(s.logo), s.club), title: s.name, plain: true, lines: [s.club, saveLine(s)], side: when, run: () => open(s) });
        c.addEventListener("focus", () => show(s));
        c.addEventListener("mouseenter", () => ctx.input.pointer && show(s));
        cards.set(s.id, c);
      });
      el.append(h("div", { class: "g-left" }, ig.sec(L("Deine Karrieren", "Your careers")), h("div", { class: "g-cards g-tight g-scroll" }, [...cards.values()])));
      el.append(h("div", { class: "g-right s-r" }, ig.sec(L("Spielstand", "Save")), info));
      show(all.find((s) => s.id === at) || all[0]);
    },
    holdAux: () => true,
    action(a, source) {
      // the controller holds the button, the keyboard is asked
      if (a === "aux") return source === "keyboard" && ask(at), true;
      if (a === "aux2") {
        act({ action: "pre-edit", id: at });
        ig.sync();
        return true;
      }
      if (a !== "auxHold") return false;
      remove(at);
      return true;
    },
    back: () => back("door", () => act({ action: "pre-door" })),
    hints: () => [["confirm", L("Laden", "Load")], ["aux2", L("Bearbeiten", "Edit"), () => (act({ action: "pre-edit", id: at }), ig.sync())], ["aux", RLC.shell.mode === "keyboard" ? L("Löschen", "Delete") : L("Halten: löschen", "Hold: delete"), () => ask(at)], ["back", L("Zurück", "Back")]],
  });
  /** the game's own delete asks twice: both answers at once, after a hold or a question of ours */
  function remove(id) {
    act({ action: "pre-delete", id });
    act({ action: "pre-delete", id });
    at = "";
    setTimeout(ig.sync, 200);
  }
  async function ask(id) {
    const s = (saves() || []).find((x) => x.id === id);
    if (!s) return;
    const ok = await ctx.ui.choice({ title: L("Spielstand löschen?", "Delete this save?"), text: s.name + " · " + s.club + "\n" + t(L("Das lässt sich nicht rückgängig machen.", "This cannot be undone.")), options: [{ label: L("Behalten", "Keep it"), value: 0 }, { label: L("Löschen", "Delete"), value: 1, kind: "danger" }] });
    if (ok) remove(id);
  }

  // ------------------------------------------------------------------ a new career: which kind

  /** clubs for the manager, faces for the player, the ranks for the way up */
  function art(i) {
    if (i === 0) return h("span", { class: "ig-fan" }, ["NRG.png", "GentleMates.svg", "TeamVitality.png", "TeamFalcons.png", "FURIA.png"].map((n) => h("span", { class: "ig-crest" }, h("img", { src: `logos/${n}`, alt: "", onerror: (e) => e.target.parentElement.remove() }))));
    if (i === 1) return h("span", { class: "ig-faces" }, [["Atow", "68% 41%"], ["Vatira", "52% 41%"], ["zen", "55% 31%"]].map(([n, at]) => h("span", { style: { backgroundImage: `url("players/${n}.jpg")`, backgroundPosition: at } })));
    if (i === 2) return h("span", { class: "ig-climb" }, ["bronze-1", "gold-1", "diamond-1", "champion-1", "supersonic-legend"].map((r) => h("img", { src: ig.rank(r), alt: "" })));
    if (i === 3) return h("img", { class: "ig-cup", src: ctx.ui.asset("misc/trophy-worlds.png"), alt: "" });
    return null;
  }
  ig.screens.set("mode", {
    cls: "g-two modes",
    sig: () => $$("#app .pm-tile").map((x) => x.className.replace(/rlc-gp-focus/g, "") + x.textContent).join("|"),
    draw(el) {
      const tiles = $$("#app .pm-tile");
      const ICONS = ["briefcase", "user", "star", "calendar"];
      const LINES = [L("Du führst den Verein", "You run the club"), L("Du spielst selbst", "You play the matches"), L("Von ganz unten nach oben", "From the bottom to the top"), L("Die echte RLCS ab 2016", "The real RLCS since 2016")];
      const name = (b) => (b.querySelector(".pm-title") || b).textContent.trim();
      const panel = h("div", { class: "g-panel g-glass s-mode mv" });
      const cards = [];
      const show = (i) => {
        cards.forEach((c, k) => c.classList.toggle("on", k === i));
        panel.replaceChildren(h("span", { class: ["s-art", "a" + i] }, art(i) || ctx.icon(ICONS[i] || "trophy", 120)), h("b", null, name(tiles[i])), h("p", null, (tiles[i].querySelector(".pm-desc") || { textContent: "" }).textContent.trim()));
      };
      tiles.forEach((b, i) => {
        const c = ig.card({ key: "ig/mode/" + i, i, first: !i, art: ctx.icon(ICONS[i] || "trophy", 78), title: name(b), lines: [LINES[i]], side: t(L("Wählen", "Select")), run: () => again("#app .pm-tile", i) });
        c.addEventListener("focus", () => show(i));
        c.addEventListener("mouseenter", () => ctx.input.pointer && show(i));
        cards.push(c);
      });
      el.append(ig.head(L("Neue Karriere", "New career"), L("Wie willst du anfangen?", "How do you want to start?"), () => back("door", () => act({ action: "pre-door" })), L("Zurück", "Back")));
      el.append(h("div", { class: "g-left" }, ig.sec(L("Karriere wählen", "Choose your career")), h("div", { class: "g-cards" }, cards)));
      el.append(h("div", { class: "g-right s-r" }, ig.sec(L("Darum geht es", "What it is about")), panel));
      if (tiles.length) show(0);
    },
    back: () => back("door", () => act({ action: "pre-door" })),
    hints: () => [["confirm", L("Auswählen", "Select")], ["back", L("Zurück", "Back")]],
  });

  // ------------------------------------------------------------------ the club

  const regions = () => g("preRegions") || [];
  const STARS = (n) => h("span", { class: "ig-stars" }, [1, 2, 3, 4, 5].map((i) => h("i", { class: i <= n ? "on" : "" }, "★")));
  const LEVELS = [null, L("Sehr tief", "Very low"), L("Tief", "Low"), L("Mittel", "Medium"), L("Ziemlich hoch", "Quite high"), L("Hoch", "High")];
  function region(i) {
    const n = regions().length;
    if (!n) return;
    set("preRegion", (i + n) % n);
    set("preClub", 0);
    safe(() => ctx.game.render(), null);
    ig.sync();
  }
  /** Road to Pro starts without a club: this step is about the region (plugin "career-setup") */
  const onRoad = () => document.documentElement.hasAttribute("data-rlc-road-to-pro");
  function regionScreen(el) {
    const rs = regions();
    const say = (/** @type {string} */ sel) => ($(sel) || { textContent: "" }).textContent.trim();
    const panel = h("div", { class: "g-panel g-glass s-mode s-road mv" });
    const cards = [];
    const show = (/** @type {number} */ i) => {
      cards.forEach((c, k) => c.classList.toggle("on", k === i));
      if (Number(g("preRegion")) !== i) {
        set("preRegion", i);
        safe(() => ctx.game.render(), null);
      }
      panel.replaceChildren(
        h("b", null, rs[i].name),
        h("p", null, say("#app .rlc-rtp-lead")),
        ig.kv($$("#app .rlc-rtp-steps li").map((x, k) => [`${k + 1}  ${(x.querySelector("b") || x).textContent}`, ""])),
        h("p", null, say("#app .rlc-rtp-note"))
      );
    };
    rs.forEach((x, i) => {
      const c = ig.row({ key: "ig/region/" + x.id, i, first: i === (Number(g("preRegion")) || 0), art: ctx.icon("globe", 32), title: x.name, sub: t(L("{n} Vereine schauen zu", "{n} clubs are watching"), { n: (x.clubs || []).length }), side: t(L("Wählen", "Select")), run: () => (show(i), pick()) });
      c.addEventListener("focus", () => show(i));
      c.addEventListener("mouseenter", () => ctx.input.pointer && show(i));
      cards.push(c);
    });
    el.append(
      ig.head("Road to Pro", L("Wo fängst du an?", "Where do you start?"), () => cancel(), L("Zurück", "Back")),
      h("div", { class: "g-left" }, ig.sec(L("Region wählen", "Choose your region")), h("div", { class: "g-cards g-rows" }, cards)),
      h("div", { class: "g-right s-r" }, ig.sec(L("So läuft es", "How it goes")), panel)
    );
    if (rs.length) show(Math.min(Number(g("preRegion")) || 0, rs.length - 1));
  }
  /** the game's buttons for the roster years, and for the worlds (the official one and your own) */
  const YEAR = "#app .pick-league-chip[data-action='pre-rosters']";
  const WORLD = "#app .pick-league-chip:not([data-action='pre-rosters'])";
  /** the worlds as one list: they have names of any length, and there can be many */
  function worldPick() {
    const real = /** @type {any} */ ($("#app .pick-league-select"));
    const chips = $$(WORLD);
    if ((real ? real.options.length : chips.length) < 2) return null;
    const names = (real ? [...real.options] : chips).map((x) => x.textContent.replace(/\s+/g, " ").trim());
    const el = h("select", { class: "ig-in ig-world", "data-focus-key": "ig/club/world", "aria-label": t(L("Welt", "World")) }, names.map((x, i) => h("option", { value: String(i) }, x)));
    el.value = String(Math.max(0, real ? real.selectedIndex : chips.findIndex((b) => b.classList.contains("on"))));
    el.addEventListener("change", () => {
      const now = /** @type {any} */ ($("#app .pick-league-select"));
      if (now) {
        now.selectedIndex = Number(el.value);
        now.dispatchEvent(new Event("change", { bubbles: true }));
      } else again(WORLD, Number(el.value));
      setTimeout(ig.sync, 40);
    });
    return el;
  }
  /** "Your own team" is what is selected on the club step (no club is, then) */
  let ownOn = false;
  /** a team was just made (plugin "career-setup"): it is taken at once, on to the last step @param {number} ri @param {number} ci */
  function teamMade(ri, ci) {
    const reg = regions()[ri];
    if (!reg || ig.state.front !== "club") return;
    ownOn = false;
    set("preRegion", ri);
    set("preClub", ci);
    ig.stand(`ig/club/${reg.id}${ci}`); // where "back" leads to
    pick();
  }
  RLC.ingame = Object.assign(RLC.ingame || {}, { teamMade });
  ig.screens.set("club", {
    cls: "g-two clubs",
    // the region step: the list shows the region itself, moving through it is no other screen
    sig: () => onRoad() ? "road" + regions().length : JSON.stringify([g("preRegion"), g("preRosterYear"), $$(WORLD).findIndex((b) => b.classList.contains("on")), regions().length, g("preMode"), ((regions()[g("preRegion")] || {}).clubs || []).length]),
    draw(el) {
      if (onRoad()) return regionScreen(el);
      const rs = regions();
      const ri = Number(g("preRegion")) || 0;
      const reg = rs[ri] || { clubs: [], name: "" };
      const years = $$(YEAR);
      const own = $("#app .rlc-setup-own");
      let was = false; // the mouse: the first click shows a club, the second one takes it
      const info = h("aside", { class: "ig-club g-glass mv" });
      if (!own) ownOn = false;
      const showOwn = () => {
        ownOn = true;
        mark(-1);
        const player = g("preMode") === "player";
        const line = (/** @type {string} */ icon, /** @type {any} */ title, /** @type {any} */ text) => h("div", { class: "ig-own-line" }, ctx.icon(icon, 30), h("div", null, h("b", null, t(title)), h("small", null, t(text))));
        info.style.setProperty("--c1", "#b98a35");
        info.replaceChildren(
          h("div", { class: "ig-club-head" }, h("span", { class: "ig-crest" }, ctx.icon("star", 84)), h("div", null, h("h2", null, t(L("Eigenes Team", "Your own team"))))),
          line("edit", L("Name, Kürzel und Farben", "Name, tag and colours"), L("Dein Verein, wie du ihn willst", "Your club, the way you want it")),
          line("users", L("Deine Freunde als Spieler", "Your friends as players"), player ? L("Drei Freunde, du kommst als vierter dazu", "Three friends, you join as the fourth") : L("Drei Spieler und ein Ersatz", "Three players and a substitute")),
          line("star", L("Echte Profis", "Real pros"), L("Heisst ein Spieler wie ein Profi, wechselt dieser in dein Team", "If a player has a pro's name, that pro joins your team")),
          h("button", { class: "g-cta", "data-focus-key": "ig/club/go", onclick: () => again("#app .rlc-setup-own", 0) }, h("b", null, t(L("Team erstellen", "Create team"))))
        );
        ig.shot("club", { glow: "#e5b453", mid: 0.13 });
      };
      const show = (/** @type {any} */ c, /** @type {number} */ i) => {
        ownOn = false;
        set("preClub", i);
        info.style.setProperty("--c1", (c.colors && c.colors[0]) || "#33507e");
        const player = g("preMode") === "player";
        info.replaceChildren(
          h("div", { class: "ig-club-head" }, crest(src(c.logo), c.name), h("div", null, h("h2", null, c.name), STARS(c.stars || 0))),
          h("small", { class: "ig-k" }, t(player ? L("An diesen dreien musst du vorbei", "The three you have to get past") : L("Dein Kader", "Your squad"))),
          h("div", { class: "ig-trio" }, (c.players || []).slice(0, 3).map((p) => h("div", null, h("span", { class: "ig-photo", style: p.photo ? { backgroundImage: `url("players/${encodeURIComponent(p.photo)}")`, backgroundPosition: `${p.x == null ? 50 : p.x}% ${p.y == null ? 30 : p.y}%` } : null }, p.photo ? null : ctx.icon("user", 34)), h("b", null, p.name), h("small", null, [p.nation, p.age].filter(Boolean).join(" · "))))),
          h("small", { class: "ig-k" }, t(L("Was der Verein will", "What the club is after"))),
          h("div", { class: "ig-exp" }, (c.expectations || []).map((e) => h("div", null, h("span", null, safe(() => g("tl")(e.label), e.label)), h("i", { style: { "--n": e.n } }), h("b", null, t(LEVELS[e.n] || ""))))),
          h("button", { class: "g-cta", "data-focus-key": "ig/club/go", onclick: () => pick() }, h("b", null, t(player ? L("Hier anfangen", "Start here") : L("Diesen Verein führen", "Run this club"))))
        );
        ig.shot("club", { glow: (c.colors && c.colors[0]) || "", mid: 0.13 });
      };
      const grid = h(
        "div",
        { class: "ig-club-grid" },
        own ? h("button", { class: "ig-tile g-glass own", style: { "--i": 0 }, "data-focus-key": "ig/club/own", "data-focus-default": ownOn ? "1" : null, onfocus: showOwn, onclick: () => (showOwn(), again("#app .rlc-setup-own", 0)) }, ctx.icon("star", 40), h("b", null, t(L("Eigenes Team", "Your own team")))) : null,
        reg.clubs.map((/** @type {any} */ c, /** @type {number} */ i) =>
          h("button", { class: "ig-tile g-glass", style: { "--i": Math.min(i + 1, 24) }, "data-focus-key": "ig/club/" + reg.id + i, "data-focus-default": !ownOn && i === (Number(g("preClub")) || 0) ? "1" : null, onpointerdown: () => (was = !ownOn && Number(g("preClub")) === i), onclick: () => (was || !ctx.input.pointer) && pick(), onfocus: () => (mark(i), show(c, i)) }, crest(src(c.logo), c.name), h("b", null, c.name), STARS(c.stars || 0))
        )
      );
      const tiles = [...grid.querySelectorAll(".ig-tile:not(.own)")];
      const ownTile = grid.querySelector(".ig-tile.own");
      /** the one that is selected: a club, or (-1) your own team */
      const mark = (/** @type {number} */ i) => {
        tiles.forEach((x, k) => x.classList.toggle("on", k === i));
        if (ownTile) ownTile.classList.toggle("on", i < 0);
      };
      el.append(
        ig.head(L("Verein wählen", "Choose a club"), reg.name, () => cancel(), L("Zurück", "Back")),
        h("div", { class: "ig-bar" }, ...ig.keys("pages").slice(0, 1), h("div", { class: "ig-seg rlc-no-focus" }, rs.map((r, i) => h("button", { class: i === ri ? "on" : "", tabindex: "-1", onclick: () => region(i) }, r.name))), ...ig.keys("pages").slice(1), years.length ? h("div", { class: "ig-seg small rlc-no-focus" }, years.map((b, i) => h("button", { class: b.classList.contains("on") ? "on" : "", tabindex: "-1", onclick: () => again(YEAR, i) }, b.textContent.trim()))) : null, worldPick()),
        h("div", { class: "ig-club-scroll" }, grid),
        info
      );
      const i = Math.min(Number(g("preClub")) || 0, reg.clubs.length - 1);
      if (ownOn) showOwn();
      else if (reg.clubs[i]) {
        show(reg.clubs[i], i);
        mark(i);
      }
    },
    action(a) {
      if (onRoad()) return false;
      if (a === "pagePrev") region((Number(g("preRegion")) || 0) - 1);
      else if (a === "pageNext") region((Number(g("preRegion")) || 0) + 1);
      else if (a === "aux") {
        const years = $$(YEAR);
        const next = years.find((b) => !b.classList.contains("on"));
        if (next) next.click();
        setTimeout(ig.sync, 30);
      } else return false;
      return true;
    },
    back: () => cancel(),
    hints: () => onRoad() ? [["confirm", L("Auswählen", "Choose")], ["back", L("Zurück", "Back")]] : [["confirm", L("Auswählen", "Choose")], ["pages", L("Region", "Region"), () => region((Number(g("preRegion")) || 0) + 1)], ...($$(YEAR).length > 1 ? [["aux", L("Kader-Jahr", "Roster year"), () => ig.screens.get("club").action("aux")]] : []), ["back", L("Zurück", "Back")]],
  });
  const cancel = () => back("mode", () => act({ action: "pre-new" }));
  function pick() {
    // the game's own screen draws the club that is selected here, then its button is pressed
    safe(() => ctx.game.render(), null);
    if (!ig.press("#app [data-action='pre-pick']")) act({ action: "pre-pick" });
    setTimeout(ig.sync, 30);
    return true;
  }

  // ------------------------------------------------------------------ the details: every field of the game's form, sorted

  /** the fields that matter now; everything else waits under "More" */
  const FIRST = /pre-(player|manager|name|nation|pronoun|age|rating|diff|savename)|pap/;
  /** "base", "ranks" (Road to Pro: the start in ranked), "more" */
  let part = "base";
  const PARTS = { base: L("Grunddaten", "Basics"), ranks: L("Start in Ranked", "Start in ranked"), friends: L("Mit Freunden", "With friends"), more: L("Match, Bots und Geld", "Match, bots and money") };
  /** co-op's block of the game's start step (plugin "coop"): the friends to tick, and a code for somebody new */
  const coopOn = () => !!$("#app .rlc-coop-start");
  const parts = () => ["base", onRoad() ? "ranks" : "", coopOn() ? "friends" : "", "more"].filter(Boolean);
  /** the friends of the start step: the boxes are the game's own, a press ticks the real one */
  const friendBoxes = () => $$("#app [data-rlc-coop-pick]").map((x) => ({ id: x.dataset.rlcCoopPick, on: !!x.checked, name: [...x.parentElement.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim(), online: !!x.parentElement.querySelector("small.on") }));
  const codeMade = () => ($("#app [data-rlc-coop-copy]") ? $("#app [data-rlc-coop-copy]").getAttribute("data-rlc-coop-copy") : "");
  const tick = (/** @type {string} */ id) => {
    const box = /** @type {any} */ ($$("#app [data-rlc-coop-pick]").find((x) => x.dataset.rlcCoopPick === id));
    if (!box) return;
    box.checked = !box.checked;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    ig.sync();
  };
  /** the code for somebody new: made when there is none, else copied */
  const copyCode = async () => {
    const code = codeMade();
    if (!code) return again("#app [data-rlc-coop-code]", 0);
    // the page inside Rocket League never has the focus a browser asks for: the main side writes it
    const r = RLC.together ? await RLC.together.clip(code).catch(() => null) : null;
    if (r && r.ok) ctx.ui.toast(L("Code kopiert", "Code copied"), "ok");
    else again("#app [data-rlc-coop-copy]", 0);
  };
  function friendsPart() {
    const list = friendBoxes();
    const code = codeMade();
    const say = (/** @type {string} */ sel) => ($(sel) || { textContent: "" }).textContent.trim();
    const left = h(
      "div",
      { class: "ig-form-col g-panel g-glass" },
      h("div", { class: "ig-field wide" }, h("span", null, t(onRoad() ? L("Wer geht den Weg mit dir?", "Who walks the road with you?") : L("Wer spielt mit dir?", "Who plays with you?"))), list.length ? h("div", { class: "g-cards g-rows" }, list.map((x, i) => ig.row({ key: "ig/form/friend/" + x.id, i, first: !i, on: x.on, art: ctx.icon("user", 32), title: x.name, sub: x.online ? L("online", "online") : L("offline", "offline"), side: h("i", { class: ["s-switch", x.on && "on"] }), run: () => tick(x.id) }))) : h("small", null, t(L("Noch niemand verbunden.", "Nobody linked yet.")))),
      h(
        "div",
        { class: "ig-coop" },
        code ? h("div", null, h("small", null, t(L("Code für einen neuen Mitspieler", "Code for a new teammate"))), h("b", null, code), h("small", null, t(L("Einzugeben im Hauptmenü unter „Mit Freunden“", "To be entered in the main menu under \"With friends\"")))) : null,
        h("button", { class: "g-btn2", "data-focus-key": "ig/form/code", "data-focus-default": list.length ? null : "1", onclick: () => copyCode() }, t(code ? L("Code kopieren", "Copy the code") : L("Code für einen neuen Mitspieler", "Code for a new teammate")))
      )
    );
    const right = h("div", { class: "ig-form-col g-panel g-glass" }, h("div", { class: "ig-coop" }, h("div", null, h("b", null, say("#app .rlc-coop-head b")), h("small", null, say("#app .rlc-coop-head span")))));
    return h("div", { class: "ig-form-cols" }, left, right);
  }
  const nextPart = (/** @type {number} */ n) => ((all) => all[(all.indexOf(part) + n + all.length) % all.length])(parts());
  ig.screens.set("start", {
    shot: "settings",
    mid: 0.12,
    cls: "g-two form",
    sig: () => $$("#app .pre-form input, #app .pre-form select, #app .pap-card").map((x) => x.id + (x.dataset.rlcSetup || "") + (x.dataset.papPick || "") + (x.classList.contains("on") ? 1 : 0) + (x.disabled ? "d" : "") + (x.options ? x.options.length : "")).join("|") + $$("#app .pre-note, #app .rlc-setup-hint").map((x) => x.textContent).join("") + part + friendBoxes().map((x) => x.id + Number(x.on) + Number(x.online) + x.name).join() + codeMade() + Number(coopOn()),
    draw(el) {
      const club = (regions()[Number(g("preRegion")) || 0] || { clubs: [] }).clubs[Number(g("preClub")) || 0] || {};
      const titleEl = $("#app .pre-title");
      const name = onRoad() ? "Road to Pro" : (titleEl && titleEl.textContent.trim()) || club.name || "";
      const fields = $$("#app .pre-form .pre-field").filter((f) => !f.classList.contains("pap-field"));
      const main = h("div", { class: "ig-form-col g-panel g-glass" });
      const side = h("div", { class: "ig-form-col g-panel g-glass" });
      const ranks = [h("div", { class: "ig-form-col g-panel g-glass" }), h("div", { class: "ig-form-col g-panel g-glass" })];
      const rest = h("div", { class: "ig-form-more g-panel g-glass" });
      const cards = $$("#app .pap-card");
      if (cards.length)
        main.append(
          h("div", { class: "ig-field wide" }, h("span", null, t(L("Spielen als", "Play as"))), h("div", { class: "ig-paps" }, cards.map((c, i) => {
            const img = c.querySelector("img");
            return h("button", { class: ["ig-pap", c.classList.contains("on") && "on"], "data-focus-key": "ig/pap/" + (c.dataset.papPick || "new"), onclick: () => again("#app .pap-card", i) }, h("span", { class: "ig-photo", style: img ? { backgroundImage: `url("${img.getAttribute("src")}")`, backgroundPosition: img.style.objectPosition } : null }, img ? null : ctx.icon("user", 30)), h("b", null, (c.querySelector("b") || c).textContent), h("small", null, (c.querySelector("small") || { textContent: "" }).textContent));
          })))
        );
      let n = 0;
      for (const f of fields) {
        const real = /** @type {any} */ (f.querySelector("input, select"));
        if (!real) continue;
        const node = field(f, real);
        // Road to Pro's own start has a part of its own: the three start ranks left, pace and sub-region right
        if (/^rtp/.test(real.dataset.rlcSetup || "")) ranks[real.type === "range" ? 0 : 1].append(node);
        else if (!FIRST.test(real.id)) rest.append(node);
        else (n++ % 2 && !/pre-(player|manager|name|nation|pronoun|age|savename)/.test(real.id) ? side : /pre-(rating|diff)/.test(real.id) ? side : main).append(node);
      }
      const hintText = $("#app .rlc-setup-hint");
      if (hintText) side.append(h("p", { class: "ig-note" }, ctx.icon("info", 20), hintText.textContent));
      // friends from the first day: who is picked, and the way to the part where they are picked
      if (coopOn()) {
        const all = friendBoxes();
        const with2 = all.filter((x) => x.on).map((x) => x.name);
        side.append(h("div", { class: "ig-coop" }, h("div", null, h("b", null, t(L("Mit Freunden", "With friends"))), h("small", null, with2.length ? t(L("Dabei: {n}", "With you: {n}"), { n: with2.join(", ") }) : ($("#app .rlc-coop-head span") || { textContent: "" }).textContent)), h("button", { class: "g-btn2", "data-focus-key": "ig/form/coop", onclick: () => flip("friends") }, t(all.length ? L("Freunde wählen", "Choose friends") : L("Freund einladen", "Invite a friend")))));
      }
      if (!parts().includes(part)) part = "base";
      const tab = (/** @type {string} */ id) => h("button", { class: part === id ? "on" : "", tabindex: "-1", onclick: () => flip(id) }, t(PARTS[id]));
      const bar = h("div", { class: "ig-bar" }, ...ig.keys("pages").slice(0, 1), h("div", { class: "ig-seg rlc-no-focus" }, parts().map(tab)), ...ig.keys("pages").slice(1));
      const go = $("#app [data-action='pre-start']");
      el.append(
        ig.head(name, L("Letzter Schritt", "Last step"), () => leave(), L("Zurück", "Back")),
        bar,
        h("div", { class: "ig-form" }, part === "more" ? rest : part === "ranks" ? h("div", { class: "ig-form-cols ranks" }, ranks) : part === "friends" ? friendsPart() : h("div", { class: "ig-form-cols" }, main, side)),
        ig.bar(
          [onRoad() ? [h("strong", null, "Road to Pro")] : [t(L("Verein: ", "Club: ")), h("strong", null, club.name || name)], [t(L("Region: ", "Region: ")), h("strong", null, (regions()[Number(g("preRegion")) || 0] || {}).name || "")]],
          { key: "ig/form/go", icon: "play", title: go ? go.textContent.trim() : L("Karriere starten", "Start the career"), run: () => begin(onRoad() ? { club: "Road to Pro" } : { club: name, logo: club.logo }) }
        )
      );
    },
    back: () => leave(),
    action(a) {
      if (a !== "pagePrev" && a !== "pageNext") return false;
      flip(nextPart(a === "pageNext" ? 1 : -1));
      return true;
    },
    hints: () => [["confirm", L("Auswählen", "Select")], ["pages", PARTS[nextPart(1)], () => flip(nextPart(1))], ["back", L("Zurück", "Back")]],
  });
  const flip = (/** @type {string} */ id) => {
    if (id === part) return;
    part = id;
    ig.redraw();
  };
  const leave = () => {
    part = "base";
    back("club", () => act({ action: "pre-club-back" }));
  };
  function begin(save) {
    if (!ig.press("#app [data-action='pre-start']")) return;
    ig.car("go");
    // a field the game wants filled first: its own message shows, nothing to wait for. The fields it means are on the
    // first part, wherever the player pressed
    setTimeout(() => {
      if (step() !== "start") loading(save);
      else flip("base");
    }, 60);
  }
  /** one field of the game's form in our dress: it writes into the real one, which does the work */
  function field(f, real) {
    const text = ([...f.childNodes].find((x) => x.nodeName === "SPAN") || { textContent: "" }).textContent.trim();
    const note = f.querySelector(".pre-note");
    const key = "ig/form/" + (real.id || real.dataset.rlcSetup || text);
    const sel = real.id ? "#" + CSS.escape(real.id) : `#app [data-rlc-setup="${real.dataset.rlcSetup}"]`;
    /** moving: a slider that is still held only says where it is; the rest follows when it is let go */
    const send = (/** @type {string} */ v, /** @type {boolean} */ moving) => {
      const now = /** @type {any} */ ($(sel)) || real;
      now.value = v;
      now.dispatchEvent(new Event("input", { bubbles: true }));
      if (moving) return;
      now.dispatchEvent(new Event("change", { bubbles: true }));
      setTimeout(ig.sync, 40);
    };
    let control;
    if (real.tagName === "SELECT") {
      control = h("select", { class: "ig-in", "data-focus-key": key, disabled: real.disabled || null, onchange: (e) => send(e.target.value, false) }, [...real.options].map((o) => h("option", { value: o.value, disabled: o.disabled || null }, o.textContent.trim() || t(L("Bitte wählen …", "Please choose …")))));
      control.value = real.value;
    } else if (real.type === "range") {
      // a start rank says its name, not only the number
      const said = () => (real.dataset.rlcMmrMode ? ($(`#app [data-rlc-mmr-out="${real.dataset.rlcSetup}"]`) || { textContent: "" }).textContent : "");
      const out = h("output", { class: real.dataset.rlcMmrMode ? "wide" : null }, said() || real.value);
      control = h("div", { class: "ig-range" }, h("input", { type: "range", min: real.min, max: real.max, step: real.step, value: real.value, "data-focus-key": key, oninput: (e) => (send(e.target.value, true), (out.textContent = said() || e.target.value)), onchange: (e) => send(e.target.value, false) }), out);
    } else {
      control = h("input", { class: "ig-in", type: real.type, maxlength: real.maxLength > 0 ? String(real.maxLength) : null, min: real.min || null, max: real.max || null, placeholder: real.placeholder, value: real.value, "data-focus-key": key, oninput: (e) => send(e.target.value, false) });
    }
    return h("label", { class: "ig-field" }, h("span", null, text), control, note && note.textContent.trim() ? h("small", null, note.textContent.trim()) : null);
  }

  // ------------------------------------------------------------------ the game's own screens before a career, on glass

  const setup = () => !!$("#app .doc-page");
  ig.prePage = () => {
    if (setup()) return { id: "setup", title: t(L("Einrichtung", "Setup")), kicker: t(L("Mehr", "More")) };
    const s = step();
    const names = { kickoff: L("Kick Off", "Kick Off"), worlds: L("Eigene Welten", "Your worlds"), world: L("Welt wählen", "Choose a world"), worlded: L("Welt bearbeiten", "World editor"), edit: L("Spielstand bearbeiten", "Edit save") };
    const name = $("#app .wed") ? names.worlded : names[/** @type {keyof typeof names} */ (s)];
    return { id: s, title: name ? t(name) : "", kicker: "" };
  };
  ig.preBack = () => {
    ig.back = "door";
    const b = $("#app .cu-pre-back") || $("#app .pre-back");
    if (b) b.click();
    return !!b;
  };

  // ------------------------------------------------------------------ which screen shows

  ig.wantFront = (/** @type {any} */ s) => {
    if (title) return "title";
    if (s.career) return ig.homeFront(s);
    if (s.page || s.win) return "";
    const own = ig.preFront ? ig.preFront() : "";
    if (own) return own;
    // a screen of the game itself (setup, the world editor, Kick Off, editing a save): on glass, with the way back
    if (setup()) return "";
    const at2 = step();
    if (at2 === "door" || at2 === "career") return "door";
    if (at2 === "load") return "load";
    if (at2 === "mode") return $("#app .pm-tile") ? "mode" : "";
    if (at2 === "club") return $("#app .pick") ? "club" : "";
    if (at2 === "start") return $("#app .pre-start-screen") ? "start" : "";
    return "";
  };
  ig.sync();
};
