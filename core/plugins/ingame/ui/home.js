"use strict";

/** The career's menu: a few big entries; each slides away to the left and brings its own list. Play is two presses. */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe, menuList, crest } = ig;
  const career = () => RLC.career;
  let level = "root";
  ig.level = (x) => (level = x);

  const go = (to) => {
    level = to;
    ig.sync();
  };
  const up = (to) => {
    ig.back = "home/" + to;
    level = to;
    ig.sync();
  };

  /** today's place in the calendar: the buttons of a match day, else the way to the next match */
  function day() {
    const d = safe(() => career().home(), null);
    const s = safe(() => career().state(), {});
    return { d, s, over: !!safe(() => career().seasonOver(), false), choices: (ig.notMine && ig.notMine() ? null : d && d.choices) || [], busy: !!(s.next || s.running) };
  }

  const brand = (f) => h("div", { class: "g-brand" }, crest(f.crest, f.club), h("div", null, h("b", null, f.name), h("span", null, f.club)));
  /** the week in five small days; it runs while the calendar moves */
  function week(d) {
    const days = (d.d && d.d.advance && d.d.advance.days) || [];
    if (!days.length) return null;
    return h("div", { class: ["ig-week g-glass mv", d.busy && "run"] }, days.map((x) => h("div", { class: [x.today && "today", x.match && "match", x.event && "event"] }, h("small", null, x.dow), h("b", null, x.num), x.crests.length ? h("span", null, x.crests.map((src) => h("img", { src, alt: "" }))) : null)));
  }

  const menuHints = (back) => () => [["confirm", L("Auswählen", "Select")], ["back", back], ...(RLC.shell.sideAvailable ? [["menuR", L("Freunde", "Friends")]] : [])];

  // ------------------------------------------------------------------ the first list

  /** one place for each menu: its list and all its pages stand there (Play has its own for ranked and training) */
  const PLACE = { "road-to-pro": "career", career: "career", team: "team", garage: "garage", competitions: "cups", wealth: "money", social: "social", stats: "stats" };
  /** the car keeps its spot in the picture from the list to every page of a menu; the garage has its own cameras */
  ig.midOf = (place) => (place && place !== "garage" ? 0.05 : null);
  /** the place of the menu a page belongs to, "" when the page decides @param {string} tab */
  ig.placeOf = (tab) => {
    const g = ig.groups().find((x) => x.tabs.some((y) => y.id === tab));
    return (g && PLACE[/** @type {keyof typeof PLACE} */ (g.id)]) || "";
  };

  /** Play: the car drives off and in again at the kickoff spot */
  function toPlay() {
    if (level !== "play") ig.car("go");
    go("play");
  }

  ig.screens.set("home/root", {
    // the scene stays as it is while the light goes down the list, whatever is selected
    shot: "home",
    sig: () => JSON.stringify([ig.facts(), ig.groups().map((g) => ig.badgeOf(g.tabs)), day().choices.length, day().busy, day().over, ig.companySig && ig.companySig(), ig.clubBadge && ig.clubBadge(), ig.clubOn && ig.clubOn()]),
    draw(el) {
      const f = ig.facts();
      if (!f) return;
      const d = day();
      const items = ig.groups().map((g) => ({
        id: g.id,
        title: g.id === "play" ? L("Spielen", "Play") : g.title,
        icon: g.id === "play" ? "play" : null,
        hero: g.id === "play",
        sub: g.id === "play" ? (d.over ? L("Saison beendet", "Season complete") : f.next ? "vs " + f.next.name : L("Match, Ranked, Training", "Match, ranked, training")) : null,
        tag: g.tag ? f.tag : "",
        badge: g.id === "play" ? 0 : ig.badgeOf(g.tabs),
        on: g.id === (ig.lastGroup || "play"),
        run: () => {
          ig.lastGroup = g.id;
          if (g.id !== "play" && g.tabs.length === 1) return ig.openPage(g.tabs[0].id);
          if (g.id === "play") toPlay();
          else go(g.id);
        },
      }));
      // the club as a place, right after the matches
      if (ig.clubOn && ig.clubOn()) items.splice(1, 0, { id: "club", title: L("Vereinsheim", "Clubhouse"), icon: null, hero: false, sub: null, tag: "", badge: ig.clubBadge(), on: ig.lastGroup === "club", run: () => ((ig.lastGroup = "club"), ig.club()) });
      el.append(
        brand(f),
        h("div", { class: "g-hello", style: { "--i": 1 } }, h("i", null, t(ig.firstDay() ? L("Willkommen,", "Welcome,") : L("Willkommen zurück,", "Welcome back,"))), h("b", null, f.name), h("span", null, t(L("Kämpfe um Titel, klettere im Ranking", "Fight for titles, climb the rankings")))),
        menuList(items, {
          id: "root",
          onPick: (it) => (ig.lastGroup = it.id),
        }),
        nextCard(f, d) || "",
        (ig.company && ig.company()) || "",
        h("button", { class: "g-quick rlc-no-focus", style: { "--i": 9 }, tabindex: "-1", onclick: quick }, ...ig.keys("aux"), t(L("Schnelles Match", "Quick match")))
      );
    },
    back: () => ig.system(),
    // a card with a button of its own is up: the press is for it, as the hint says
    action: (a) => (a === "aux" && !RLC.shell.contextHints.has("rlc.note") ? (quick(), true) : false),
    hints: menuHints(L("Spielmenü", "Game menu")),
  });

  /** straight into what is next: today's match, else the way to the next one */
  function quick() {
    const d = day();
    const duo = ig.shared && ig.shared(!!d.choices.length, { run: () => kick(d.choices[0]) });
    if (d.over) return go("play");
    if (duo) return toPlay(), duo.main.busy || duo.main.off ? undefined : duo.main.run();
    if (d.choices.length) return kick(d.choices[0]);
    toPlay();
    career().next();
  }
  function kick(x) {
    ig.car("go");
    setTimeout(() => career().play(x.index), 420);
  }

  /** bottom right: the next match; a click goes to it */
  function nextCard(f, d) {
    const n = f.next;
    if (!n || d.over) return null;
    return h("button", { class: "ig-next g-glass rlc-no-focus", tabindex: "-1", onclick: () => toPlay() }, h("small", null, t(L("Nächstes Match", "Next match")) + (n.event ? " • " + n.event : "")), h("div", null, crest(f.crest, f.club), f.tag, h("i", null, "vs"), crest(n.logo, n.name), n.tag, h("span", { class: "d" }, d.choices.length ? t(L("Heute", "Today")) : n.date)));
  }

  // ------------------------------------------------------------------ Play: the ways to a match, today's one selected

  const ICON = { "ranked.play": "medal", "career-ui.training": "dumbbell" };
  ig.screens.set("home/play", {
    shot: "play",
    sig: () => {
      const d = day();
      return JSON.stringify([ig.facts(), d.choices.map((x) => [x.title, x.sub]), d.busy, d.over, ig.companySig && ig.companySig(), ig.roadToday ? (ig.roadToday() || {}).title : 0, d.s, d.d && d.d.advance && d.d.advance.days.map((x) => x.num + (x.today ? "*" : "")), (ig.groups()[0] || { tabs: [] }).tabs.map((x) => x.id)]);
    },
    draw(el) {
      const f = ig.facts();
      if (!f) return;
      const d = day();
      const today = d.choices[0];
      const n = f.next;
      const alone = d.over
        ? { title: career().seasonLabel(), icon: "trophy", sub: t(L("Die Saison ist vorbei", "The season is over")), run: () => career().nextSeason() }
        : today
          ? { title: L("Match spielen", "Play match"), icon: "play", sub: n ? "vs " + n.name : "", run: () => kick(today) }
          : { title: d.s.next ? L("Anhalten", "Stop") : L("Zum Match", "To the match"), icon: d.s.next ? "pause" : "forward", busy: !!d.s.next, sub: d.s.note || (n ? `${ig.when(n.days)} · vs ${n.name}` : ""), run: () => career().next() };
      // friends are here: the match and the calendar are everybody's
      const duo = !d.over && ig.shared ? ig.shared(!!today, alone) : null;
      // the new season is the host's to start; it comes to everybody
      const main = duo ? duo.main : d.over && ig.guestOf && ig.guestOf() ? { title: alone.title, icon: "trophy", off: true, sub: t(L("{n} startet die neue Saison", "{n} starts the new season"), { n: ig.guestOf() }), run: () => {} } : alone;
      const cards = [];
      if (n || d.over) cards.push({ key: "play/next", on: true, first: true, art: d.over || !n ? ctx.icon("trophy", 80) : crest(n.logo, n.name), title: d.over ? L("Saison beendet", "Season complete") : "vs " + n.name, lines: d.over ? [t(L("Neue Saison, neue Titel", "New season, new titles"))] : [n.event, today ? t(L("Heute", "Today")) : `${ig.when(n.days)} · ${n.date}`], side: [ig.tag(today ? L("Matchtag", "Match day") : L("Als Nächstes", "Up next"))], run: main.run });
      // Road to Pro: the cup of the day
      const cup = ig.roadToday ? ig.roadToday() : null;
      if (cup) cards.push({ key: "play/road", on: !cards.length, first: !cards.length, art: ctx.icon("trophy", 78), title: cup.title, lines: [cup.sub], side: [ig.tag(L("Spieltag", "Match day"))], run: cup.run });
      for (const tab of (ig.groups()[0] || { tabs: [] }).tabs) cards.push({ key: "play/" + tab.id, art: ctx.icon(ICON[/** @type {keyof typeof ICON} */ (tab.id)] || "medal", 78), title: ig.nameOf(tab), lines: [ig.subOf(tab)], side: [ctx.icon("chevron", 26)], run: () => ig.openPage(tab.id) });
      if (RLC.shell.sideTabs.has("coop.side")) cards.push({ key: "play/coop", art: ctx.icon("users", 78), title: L("Mit Freunden", "With friends"), lines: [t(L("Zusammen in eine Karriere", "One career together"))], side: t(L("Einladen", "Invite")), run: () => (ig.clubOn && ig.clubOn() ? ig.club("invite") : ctx.ui.openSide("coop.side")) });
      el.classList.add("g-two");
      el.append(ig.head(L("Spielen", "Play"), [f.club, f.date].join(" • "), () => up("root")));
      el.append(h("div", { class: "g-left" }, ig.sec(L("Wie willst du spielen?", "How do you want to play?")), h("div", { class: ["g-cards", cards.length > 3 && "g-tight"] }, cards.map((c, i) => ig.card({ ...c, i })))));
      const mates = today && ig.withYou ? ig.withYou() : null;
      if (mates) el.append(mates);
      const w = d.over || mates ? null : week(d);
      if (w) el.append(h("div", { class: "g-right g-low" }, ig.sec(L("Deine Woche", "Your week")), w));
      const sim = d.choices[1];
      const b = ig.bar(duo && duo.say ? duo.say : d.over ? [[t(L("Saison", "Season")) + " ", h("strong", null, String(f.season))], f.club] : [today ? [t(L("Heute gegen ", "Today against ")), h("strong", null, n ? n.name : "")] : n ? [t(L("Nächstes Match: ", "Next match: ")), h("strong", null, n.name)] : null, n && n.event ? [n.event] : null], { key: "play/go", ...main });
      if (duo && duo.more) for (const x of duo.more) b.insertBefore(x, b.lastChild);
      else if (sim) b.insertBefore(ig.btn2("play/sim", "forward", L("Simulieren", "Simulate"), () => career().play(sim.index)), b.lastChild);
      else if (!today && !d.over) b.insertBefore(ig.btn2("play/day", d.s.running ? "pause" : "calendar", d.s.running ? L("Anhalten", "Stop") : L("Tage", "Days"), () => career().advance()), b.lastChild);
      el.append(b);
    },
    back: () => up("root"),
    action: (a) => {
      if (a === "aux") return RLC.shell.contextHints.has("rlc.note") ? false : (quick(), true);
      // while the calendar runs, back stops it first
      if (a !== "back" || !day().busy) return false;
      const s = day().s;
      if (s.next) career().next();
      else career().advance();
      return true;
    },
    hints: () => (day().busy ? [["confirm", L("Auswählen", "Select")], ["back", L("Anhalten", "Stop")]] : menuHints(L("Zurück", "Back"))()),
  });

  /** the head of a second list: the way back and its name */
  ig.levelHead = (title, back) => ig.head(title, null, back, L("Zurück", "Back"));

  // ------------------------------------------------------------------ the other lists: the pages of a group

  function groupScreen(id) {
    const key = "home/" + id;
    if (ig.screens.has(key)) return;
    const group = () => ig.groups().find((g) => g.id === id);
    ig.screens.set(key, {
      shot: PLACE[/** @type {keyof typeof PLACE} */ (id)] || "home",
      mid: ig.midOf(PLACE[/** @type {keyof typeof PLACE} */ (id)]),
      sig: () => JSON.stringify([(group() || { tabs: [] }).tabs.map((x) => [x.id, t(x.title), ig.tabBadge(x)])]),
      draw(el) {
        const g = group();
        if (!g) return;
        const last = RLC.shell.lastTabOf;
        el.append(
          ig.levelHead(g.title, () => up("root")),
          menuList(
            g.tabs.map((tab) => ({ id: tab.id, title: ig.nameOf(tab), sub: ig.subOf(tab), badge: ig.tabBadge(tab), on: last.get(tab.section) === tab.id, run: () => ig.openPage(tab.id) })),
            { id, cls: g.tabs.length > 9 ? "dense" : "" }
          )
        );
      },
      back: () => up("root"),
      hints: menuHints(L("Zurück", "Back")),
    });
  }

  // ------------------------------------------------------------------ the game menu (back on the first list, or your picture)

  ig.system = () => {
    if (!ig.state.front) ig.home("system");
    else go("system");
  };
  ig.screens.set("home/system", {
    shot: "menu",
    draw(el) {
      const items = [{ id: "on", icon: "play", hero: true, title: L("Weiterspielen", "Continue"), run: () => up("root") }];
      items.push({ id: "settings", icon: "gear", title: L("Einstellungen", "Settings"), run: () => ig.settings() });
      const ed = RLC.shell.tabs.get("editor.main");
      if (ed && !(ed.visible && !ed.visible())) items.push({ id: "editor", icon: "edit", title: L("Editor", "Editor"), sub: L("Spieler, Clubs und Regionen dieser Karriere", "Players, clubs and regions of this career"), run: () => ig.openPage("editor.main") });
      for (const it of [...RLC.shell.menuItems.values()].sort((a, b) => a.order - b.order)) {
        if (it.id === "career-ui.settings" || (it.visible && !safe(() => it.visible(), false))) continue;
        items.push({ id: it.id, icon: it.icon, title: it.title, quiet: !!it.danger, run: () => (it.id === "career-ui.quit" ? ig.quit() : safe(() => it.run(), null)) });
      }
      items.splice(items.length - 2, 0, { id: "window", icon: "globe", title: L("Zum Hub-Fenster wechseln", "Switch to the hub window"), sub: L("Das Menü läuft dann wieder in einem eigenen Fenster", "The menu then runs in a window of its own again"), run: () => ig.toWindow() });
      el.append(ig.levelHead(L("Spielmenü", "Game menu"), () => up("root")), menuList(items, { id: "system", cls: items.length > 11 ? "long" : "" }));
    },
    back: () => up("root"),
    hints: menuHints(L("Zurück", "Back")),
  });
  /** the end, as in every game: Rocket League closes, and the hub with it (the hub's own button is only in its window) */
  ig.quit = async () => {
    const ok = await ctx.ui.choice({
      title: L("Spiel beenden?", "Quit the game?"),
      text: L("Rocket League und BoostHub werden geschlossen.", "Rocket League and BoostHub close."),
      options: [{ label: L("Beenden", "Quit"), value: true, kind: "primary" }, { label: L("Abbrechen", "Cancel"), value: false }],
    });
    if (ok) ctx.invoke("quit").catch((e) => ctx.ui.toast(e.message, "error"));
  };

  /** out of Rocket League, back into the hub's own window (asks first: the hub restarts for it) */
  ig.toWindow = async () => {
    const ok = await ctx.ui.choice({
      title: L("Zum Hub-Fenster wechseln?", "Switch to the hub window?"),
      text: L("Der Hub startet kurz neu und zeigt sich dann in seinem eigenen Fenster. Zurück geht es dort jederzeit über das Menü.", "The hub restarts for a moment and then shows in its own window. You can come back from its menu at any time."),
      options: [{ label: L("Wechseln", "Switch"), value: true, kind: "primary" }, { label: L("Hier bleiben", "Stay here"), value: false }],
    });
    if (ok) ctx.invoke("window").catch((e) => ctx.ui.toast(e.message, "error"));
  };

  /** which front screen a career shows: the menu, unless a page or a window of the game is up */
  ig.homeFront = ({ win }) => {
    if (win) return "";
    const tab = RLC.shell.activeTab();
    if (tab && tab.section !== "home") return "";
    if (!["root", "play", "system"].includes(level)) groupScreen(level);
    return ig.screens.has("home/" + level) ? "home/" + level : "home/root";
  };
};
