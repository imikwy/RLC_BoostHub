"use strict";

/**
 * The season calendar page (window): the whole season on one screen, as five acts next to each other, with the event
 * in focus on top: what it is, when, and what the user can do now. Also the draft of an event with drafted rosters
 * (a tab of the tournament's page). The data comes from season.js and mixed.js through main.js; ui.js owns the tab
 * and hands over its small parts (`kit`).
 *
 * In the game window the files of a plugin share its ctx (there is no require there): ui.js finds this module at
 * ctx.tourSeasonUi.
 */

function createSeason(kit) {
  const { ctx, h, t, L, icon, btn, money, place, shortDate, open, refresh, headBtn, pageHead, emptyState } = kit;

  const ACT = {
    opening: L("Auftakt", "Opening"),
    split1: L("Split 1", "Split 1"),
    split2: L("Split 2", "Split 2"),
    summer: L("Sommer", "Summer"),
    worlds: L("Worlds", "Worlds"),
  };
  const TIER = {
    "rlcs-top": L("RLCS-Highlight", "RLCS highlight"),
    rlcs: L("RLCS", "RLCS"),
    intl: L("International", "International"),
    special: L("Special", "Special"),
    region: L("Deine Region", "Your region"),
    own: L("Dein Turnier", "Your tournament"),
    free: L("Freie Woche", "Free week"),
  };
  const ROSTER = {
    draft: L("Gedraftete Teams", "Drafted teams"),
    allstar: L("Regionsauswahl", "Region selections"),
    nations: L("Nationalteams", "National teams"),
    camps: L("Region gegen Region", "Region against region"),
  };
  const DUOS = L("Gemischte Duos", "Mixed duos");
  const FORMAT = {
    se: L("K.-o.", "Knockout"),
    de: L("Double Elimination", "Double elimination"),
    league: L("Jeder gegen jeden", "Round robin"),
    ladder: L("Gauntlet", "Gauntlet"),
    lives: L("Leben statt Bracket", "Lives, no bracket"),
    clash: L("Duell nach Punkten", "Clash on points"),
    qualifier: L("Qualifikation", "Qualifier"),
    groups: L("Gruppen", "Groups"),
    gsl: L("GSL-Gruppen", "GSL groups"),
    swiss: L("Swiss", "Swiss"),
    open: L("Quali, Swiss", "Qualifier, Swiss"),
  };
  /** what an event is, in one or two sentences: the thing worth knowing about it */
  const ABOUT = {
    open: L("Drei Tage, eine Region, Punkte für die Majors und für Worlds.", "Three days, one region, points for the Majors and for Worlds."),
    major: L("Die besten Teams der Welt auf einer Bühne. Hier endet der Split.", "The best teams in the world on one stage. The split ends here."),
    lcq: L("Die letzten Plätze für Worlds. Wer hier verliert, hat Pause bis zur neuen Saison.", "The last places at Worlds. Lose here and you are off until next season."),
    worlds: L("Darum ging es das ganze Jahr.", "This is what the whole year was about."),
    duel: L("Die RLCS im kleinen Format: nur du, oder du und ein Mitspieler.", "The RLCS in the small modes: just you, or you and one team-mate."),
    worldcup: L("Die Nationen spielen um den Titel, die Clubs machen Pause.", "The nations play for the title, the clubs take a break."),
    ewc: L("Das grösste Turnier ausserhalb der RLCS.", "The biggest tournament outside the RLCS."),
    kickoff: L("Der erste LAN-Titel der Saison. Eine Niederlage ist erlaubt, die zweite nicht.", "The first LAN title of the season. One loss is allowed, a second is not."),
    "club-open": L("Der Weg in die Club Championship für alle ohne Partnerplatz.", "The way into the Club Championship for everybody without a partner place."),
    "club-league": L("Ein Spieltag pro Woche. Die besten deiner Region fahren ans Club Finale.", "One match day a week. The best of your region go to the Club Finale."),
    "club-finale": L("16 Clubs, ein LAN in den USA, der Titel der Club Championship.", "16 clubs, one LAN in the USA, the Club Championship title."),
    "mixed-duos": L("Zwei Freunde aus zwei Clubs. Du suchst dir deinen Partner im Draft aus.", "Two friends from two clubs. You pick your partner in the draft."),
    "captains-draft": L("Acht Captains, ein Draft, keine Clubkollegen. Der Schwächste wählt zuerst, dann dreht die Reihenfolge.", "Eight captains, one draft, no club mates. The weakest picks first, then the order turns."),
    "nations-showdown": L("Die acht stärksten Nationen mit ihren drei besten Spielern.", "The eight strongest nations with their three best players."),
    "next-gen": L("Nur Talente. Die Captains draften aus den besten jungen Spielern deiner Region.", "Talents only. The captains draft from the best young players of your region."),
    "all-star": L("Jede Region schickt ihre drei Stars, nach Leistung und Fans. Dazu das Team World.", "Every region sends its three stars, by level and by fans. Plus Team World."),
    generations: L("Jeder Captain draftet einen Rookie und einen Veteranen.", "Every captain drafts one rookie and one veteran."),
    rivalry: L("Vier Clubs gegen vier Clubs. Jede gewonnene Serie ist ein Punkt für die ganze Region.", "Four clubs against four clubs. Every series won is a point for the whole region."),
    "last-standing": L("Jede Niederlage kostet ein Leben, jede Runde wird neu ausgelost. Wer zuletzt steht, gewinnt.", "Every loss costs a life, every round is drawn again. The last one standing wins."),
    "legends-cup": L("Die erfahrensten Spieler der Szene, neu gemischt im Draft.", "The most experienced players of the scene, mixed anew in the draft."),
    midweek: L("Ein Abend, ein Cup, Punkte für die Saisontabelle: 10, 7, 5, 3, 1.", "One evening, one cup, points for the season's table: 10, 7, 5, 3, 1."),
    "midweek-finals": L("Die besten acht der Midweek Series. Deine Punkte bestimmen, wo du in den Gauntlet einsteigst.", "The best eight of the Midweek Series. Your points decide where you enter the gauntlet."),
    free: L("Nichts angesetzt. Platz für dein eigenes Turnier.", "Nothing scheduled. Room for a tournament of your own."),
  };
  /** how a format works, for events without a line of their own */
  const HOW = {
    se: L("Wer verliert, ist raus.", "Lose once and you are out."),
    de: L("Erst die zweite Niederlage wirft raus.", "Only the second loss knocks you out."),
    ladder: L("Einer nach dem anderen: der Sieger bleibt und trifft auf den nächstbesseren Setzplatz.", "One after the other: the winner stays on and meets the next better seed."),
    lives: L("Jede Niederlage kostet ein Leben, jede Runde wird neu ausgelost.", "Every loss costs a life, every round is drawn again."),
    swiss: L("Gleiche Bilanz trifft sich, die Besten spielen die Playoffs.", "Same records meet, the best play the playoffs."),
    groups: L("Erst die Gruppe, dann die Playoffs.", "First the group, then the playoffs."),
    gsl: L("Zwei Siege in der Gruppe, und du bist in den Playoffs.", "Two wins in the group and you are in the playoffs."),
    open: L("Ein grosses Feld: Quali, Swiss, Playoffs.", "A big field: qualifier, Swiss, playoffs."),
    league: L("Jeder gegen jeden, die Tabelle entscheidet.", "Everybody plays everybody, the table decides."),
  };

  const P = { data: null, sel: null, busy: false, sig: null, err: false, working: false };

  function load(sig) {
    if (P.busy) return;
    P.busy = true;
    ctx
      .invoke("season")
      .then((d) => {
        P.data = d;
        P.err = !d;
        P.sig = sig;
        const all = events();
        if (!P.sel || !all.some((e) => e.id === P.sel)) P.sel = d ? d.focus : null;
      })
      .catch(() => {
        P.err = true;
        P.sig = sig; // tried for this day: the next change tries again, not the next drawing
      })
      .finally(() => {
        P.busy = false;
        refresh();
      });
  }
  const events = () => (P.data ? P.data.acts.flatMap((a) => a.events) : []);
  const isMidweek = (e) => /^midweek-\d/.test(e.kind || "");
  const formatText = (e) => {
    if (!e.format) return "";
    const [a, b] = e.format.split("+");
    const first = FORMAT[a] ? t(FORMAT[a]) : a;
    return b ? `${first} + ${b === "se" ? t(L("Playoffs", "Playoffs")) : t(FORMAT[b] || L(b, b))}` : first;
  };
  const rosterText = (e) => (e.roster === "draft" && e.size === 2 ? t(DUOS) : e.roster ? t(ROSTER[e.roster] || L("", "")) : "");
  const where = (e) => (e.lan ? (e.city ? `LAN ${e.city}` : "LAN") : t(L("Online", "Online")));
  const aboutText = (e) => {
    const base = ABOUT[isMidweek(e) ? "midweek" : e.kind];
    if (base) return t(base);
    return e.format && HOW[e.format.split("+")[0]] ? t(HOW[e.format.split("+")[0]]) : "";
  };
  const nameOf = (e) => (e.tier === "free" ? t(TIER.free) : String(e.short || e.name || "").replace(/\s+20\d\d$/, ""));
  /** "14.–16. Nov": one month once; a single day as it is */
  function range(e) {
    if (e.start === e.end) return shortDate(e.start);
    const a = shortDate(e.start);
    const b = shortDate(e.end);
    if (e.start.slice(0, 7) !== e.end.slice(0, 7)) return `${a} – ${b}`;
    const d1 = String(Number(e.start.slice(8, 10)));
    const at = b.search(/\d/);
    // the day in front ("16. Nov") or behind ("Nov 16")
    return at === 0 ? `${d1}${/^\d+\./.test(b) ? "." : ""}–${b}` : `${a}–${Number(e.end.slice(8, 10))}`;
  }

  // ------------------------------------------------------------------ the event in focus

  function focusBlock(e) {
    const live = e.status === "live";
    const invited = e.mine && e.mine.state === "invited";
    let big;
    let unit;
    if (e.status === "done") {
      big = e.mine && e.mine.place ? place(e.mine.place) : "–";
      unit = e.mine && e.mine.place ? t(L("dein Platz", "your place")) : t(L("vorbei", "over"));
    } else if (live) {
      big = "LIVE";
      unit = e.day && e.day > P.data.today ? t(L("nächster Spieltag {d}", "next match day {d}"), { d: shortDate(e.day) }) : t(L("bis {d}", "until {d}"), { d: shortDate(e.end) });
    } else {
      big = String(e.inDays);
      unit = e.inDays === 1 ? t(L("Tag", "day")) : t(L("Tage", "days"));
    }
    const facts = [
      range(e),
      e.tier === "free" ? null : where(e),
      e.size && e.tier !== "free" ? `${e.size}v${e.size}` : null,
      e.teams ? t(e.camps ? L("{n} Clubs", "{n} clubs") : L("{n} Teams", "{n} teams"), { n: e.teams }) : null,
      formatText(e) || null,
      e.prize ? money(e.prize) : null,
    ].filter(Boolean);
    const kicker = [e.debut ? t(L("Neu", "New")) : null, t(TIER[e.tier] || TIER.region), rosterText(e)].filter(Boolean).join(" · ");
    const rule = e.rule && e.rule.limit != null ? (Array.isArray(e.rule.limit) ? t(L("Rookies bis {a}, Veteranen ab {b} Jahren.", "Rookies up to {a}, veterans from {b} years."), { a: e.rule.limit[0], b: e.rule.limit[1] }) : e.rule.ages === "max" ? t(L("Alterslimit: {n} Jahre.", "Age limit: {n} years."), { n: e.rule.limit }) : t(L("Ab {n} Jahren.", "From {n} years on."), { n: e.rule.limit })) : "";
    const camps = e.camps && e.camps.length === 2 ? `${e.camps[0]} – ${e.camps[1]}. ` : "";
    const state = e.status === "done" && e.champion ? t(L("Sieger: {c}", "Winner: {c}"), { c: e.champion }) : invited ? t(L("Deine Antwort fehlt noch.", "Your answer is still open.")) : e.turn ? t(L("Der Draft wartet auf dich.", "The draft waits for you.")) : e.mine && e.mine.state === "in" ? t(L("Du bist dabei.", "You are in.")) : e.source === "planned" && e.from ? t(L("Das Feld steht ab {d}.", "The field is set from {d}."), { d: shortDate(e.from) }) : "";
    const actions = [];
    if (invited) {
      actions.push(btn(e.roster === "draft" ? t(L("Zusagen und draften", "Accept and draft")) : t(L("Zusagen", "Accept")), () => answer(e, true), { kind: "gold", big: true, key: "season/yes", disabled: P.working }));
      actions.push(btn(t(L("Absagen", "Decline")), () => answer(e, false), { big: true, key: "season/no", disabled: P.working }));
    } else if (e.turn) actions.push(btn(t(L("Zum Draft", "To the draft")), () => open(e.open, "teams"), { kind: "gold", big: true, key: "season/draft" }));
    if (e.open && !e.turn && !invited) actions.push(btn(t(L("Ansehen", "View")), () => open(e.open), { big: true, key: "season/open" }));
    if (e.tier === "free" && kit.host) actions.push(btn(t(L("Turnier hosten", "Host a tournament")), kit.host, { big: true, key: "season/host" }));
    return h(
      "section",
      { class: ["ts-focus", live && "live", e.status === "done" && "done"] },
      h("div", { class: "ts-count" }, h("b", { class: ["num", String(big).length > 3 && "word"] }, big), h("span", null, unit)),
      h(
        "div",
        { class: "ts-what" },
        h("div", { class: "ts-kick" }, kicker),
        h("h2", { class: "ts-name" }, e.tier === "free" ? t(TIER.free) : String(e.name || "").replace(/\s+20\d\d(?=$| )/, "")),
        h("div", { class: "ts-facts" }, facts.map((x) => h("span", null, x))),
        h("p", { class: "ts-about" }, camps + aboutText(e) + (rule ? ` ${rule}` : ""), state ? h("b", null, ` ${state}`) : null)
      ),
      actions.length ? h("div", { class: "ts-act-btns" }, actions) : null
    );
  }

  function answer(e, yes) {
    if (P.working) return;
    P.working = true;
    refresh();
    ctx
      .invoke("invite", { id: e.open, yes })
      .then((r) => {
        if (r && r.ok && yes && r.draft) return open(e.open, "teams");
        if (r && !r.ok && ctx.ui.toast) ctx.ui.toast(t(L("Das geht nicht mehr.", "That is no longer possible.")), "error");
        return null;
      })
      .catch(() => {})
      .finally(() => {
        P.working = false;
        P.sig = null;
        load(kit.signature());
      });
  }

  // ------------------------------------------------------------------ the five acts

  function row(e) {
    const on = P.sel === e.id;
    const free = e.tier === "free";
    const mineState = e.mine ? e.mine.state : null;
    let mark = null;
    if (mineState === "played" && e.mine.place) mark = h("span", { class: ["ts-place num", `p${Math.min(4, e.mine.place)}`] }, place(e.mine.place));
    else if (mineState === "invited" || e.turn) mark = h("span", { class: "ts-flag" }, e.turn ? t(L("Draft", "Draft")) : t(L("Einladung", "Invite")));
    else if (mineState === "in") mark = h("span", { class: "ts-in", title: t(L("Du bist dabei", "You are in")) }, icon("check", 13) || "✓");
    const meta = e.status === "done" && e.champion ? e.champion : rosterText(e) || [where(e), e.size && e.size < 3 ? `${e.size}v${e.size}` : null].filter(Boolean).join(" · ");
    return h(
      "button",
      {
        class: ["ts-row", `t-${e.tier}`, e.status, on && "on", mineState && "mine"],
        "data-focus-key": `season/e/${e.id}`,
        "aria-pressed": String(on),
        title: free ? t(ABOUT.free) : `${e.name} · ${range(e)}`,
        onclick: () => {
          // the second press on the event in focus opens it
          if (on && e.open) return open(e.open, e.turn ? "teams" : undefined);
          P.sel = e.id;
          refresh();
          return null;
        },
      },
      h("i", { class: "ts-bar", "aria-hidden": "true" }),
      h("span", { class: "ts-date num" }, shortDate(e.start)),
      h("span", { class: "ts-nm" }, h("b", null, nameOf(e)), free ? null : h("small", null, meta)),
      e.status === "live" ? h("span", { class: "ts-live" }, "LIVE") : mark
    );
  }

  /** the rows of an act; in the one being played a line says where today is */
  function withToday(list, today) {
    if (!today) return list.map(row);
    const at = list.findIndex((e) => e.start > today);
    const line = h("div", { class: "ts-today" }, h("span", { class: "num" }, shortDate(today)), h("b", null, t(L("Heute", "Today"))));
    const rows = list.map(row);
    rows.splice(at < 0 ? rows.length : at, 0, line);
    return rows;
  }

  function acts(d) {
    return h(
      "section",
      { class: ["ts-acts", Math.max(...d.acts.map((a) => a.events.length)) > 11 && "dense"] },
      h(
        "div",
        { class: "ts-cols" },
        d.acts.map((a, i) => {
          const list = a.events;
          const real = list.filter((e) => e.tier !== "free");
          const done = real.filter((e) => e.status === "done").length;
          const now = i === d.act;
          return h(
            "div",
            { class: ["ts-act", now && "now", i < d.act && "past"] },
            h("div", { class: "ts-act-h" }, h("b", null, t(ACT[a.key])), h("span", { class: "num" }, `${done}/${real.length}`)),
            h("div", { class: "ts-act-bar" }, h("i", { style: { width: `${real.length ? Math.round((done / real.length) * 100) : 0}%` } })),
            h("div", { class: "ts-list" }, list.length ? withToday(list, now ? d.today : null) : h("div", { class: "ts-none" }, t(L("Noch keine Termine.", "No dates yet."))))
          );
        })
      ),
      legend(d)
    );
  }
  function legend(d) {
    const has = new Set(d.acts.flatMap((a) => a.events.map((e) => e.tier)));
    return h(
      "div",
      { class: "ts-legend" },
      ["rlcs-top", "rlcs", "intl", "special", "region", "own", "free"].filter((k) => has.has(k)).map((k) => h("span", { class: `t-${k}` }, h("i", { class: "ts-bar" }), t(TIER[k])))
    );
  }

  /** the Midweek Series' table, in a dialog */
  function midweek() {
    const m = P.data && P.data.midweek;
    const body = !m
      ? h("p", { class: "ts-dim" }, t(L("Noch kein Abend gespielt. Jeder Platz gibt Punkte: 10 für den Sieg, 7, 5, 3 und 1 fürs Mitspielen. Die besten acht spielen die Midweek Finals.", "No night played yet. Every place gives points: 10 for the win, 7, 5, 3 and 1 for playing. The best eight play the Midweek Finals.")))
      : h(
          "div",
          null,
          h("p", { class: "ts-dim" }, t(L("{n} von {of} Abenden gespielt. Die besten acht spielen die Finals, gesetzt nach Punkten.", "{n} of {of} nights played. The best eight play the finals, seeded by points."), { n: m.nights, of: m.of })),
          h(
            "div",
            { class: "ts-table" },
            m.rows.concat(m.own && m.own.place > 8 ? [m.own] : []).map((r) => h("div", { class: ["ts-tr", r.own && "me", r.place === 9 && "cut"] }, h("span", { class: "num" }, String(r.place)), h("b", null, r.name), h("span", { class: "num" }, String(r.points))))
          )
        );
    ctx.ui.overlay({ kicker: t(TIER.region), title: "Midweek Series", render: (el) => el.append(h("div", { class: "ts-mw" }, body)) });
  }

  function render(el, api) {
    const sig = kit.signature();
    if (P.sig !== sig) load(sig);
    const d = P.data;
    const T0 = d ? d.totals : null;
    const sub = !d
      ? P.err
        ? t(L("Der Kalender ist gerade nicht da.", "The calendar is not available right now."))
        : t(L("Wird geladen …", "Loading …"))
      : [t(L("Saison {y}", "Season {y}"), { y: d.year }), t(L("{n} Events", "{n} events"), { n: T0.events }), T0.played ? t(L("{n} gespielt", "{n} played"), { n: T0.played }) : null, T0.titles ? t(T0.titles === 1 ? L("1 Titel", "1 title") : L("{n} Titel", "{n} titles"), { n: T0.titles }) : T0.best ? t(L("bester Platz: {p}", "best place: {p}"), { p: place(T0.best) }) : null].filter(Boolean).join(" · ");
    const head = pageHead(api, { sub, action: d && ctx.ui.overlay ? headBtn("Midweek Series", midweek, "season/midweek", "chart") : null });
    const root = h("div", { class: "ts-page" }, head);
    if (d) {
      const list = events();
      const e = list.find((x) => x.id === P.sel) || list.find((x) => x.id === d.focus);
      if (!list.length) root.append(emptyState(L("Noch keine Termine", "No dates yet"), L("Der Kalender füllt sich, sobald die Saison angesetzt ist.", "The calendar fills up once the season is scheduled.")));
      else root.append(...[e ? focusBlock(e) : null, acts(d)].filter(Boolean));
    }
    el.append(root);
  }

  // ------------------------------------------------------------------ the draft and the rosters (a tab of an event)

  const D = { busy: false };
  function pick(d, p, done) {
    if (D.busy) return;
    D.busy = true;
    ctx
      .invoke("draftPick", { id: d.id, player: p.id })
      .then((r) => {
        if (r && r.ok) {
          done(r.detail);
          const m = r.detail && r.detail.mixed;
          const mineT = r.done && m ? m.teams.find((x) => x.mine) : null;
          if (mineT && ctx.ui.toast) ctx.ui.toast(t(L("Dein Team steht: {p}", "Your team is set: {p}"), { p: mineT.players.map((x) => x.name).join(", ") }));
        } else if (ctx.ui.toast) ctx.ui.toast(t(L("Dieser Spieler ist nicht mehr da.", "This player is gone.")), "error");
      })
      .catch(() => {})
      .finally(() => {
        D.busy = false;
        P.sig = null;
        refresh();
      });
  }
  const POT = { 0: L("Rookies", "Rookies"), 1: L("Veteranen", "Veterans") };

  function teams(d, done) {
    const m = d.mixed;
    if (!m) return null;
    const dr = m.draft;
    const running = dr && !dr.done;
    const grid = h(
      "div",
      { class: ["ts-teams", !running && "wide"] },
      m.teams.map((x) =>
        h(
          "div",
          { class: ["ts-team", x.mine && "mine", x.clock && "clock"] },
          h("div", { class: "ts-team-h" }, h("b", null, x.name), h("span", { class: "num", title: t(L("Teamstärke", "Team strength")) }, x.level ? String(Math.round(x.level)) : "")),
          Array.from({ length: m.size }, (_, i) => {
            const p = x.players[i];
            return p
              ? h("div", { class: ["ts-pl", p.user && "me"] }, h("span", null, p.name, i === 0 && dr ? h("em", { title: "Captain" }, "C") : null), h("small", null, p.clubName))
              : h("div", { class: "ts-pl open" }, h("span", null, x.clock && i === x.players.length ? t(L("wählt …", "picking …")) : "–"));
          })
        )
      )
    );
    if (!running) return h("div", { class: "ts-draft done" }, grid);
    const pots = m.pots ? [0, 1] : [null];
    const pool = h(
      "div",
      { class: "ts-pool" },
      h("div", { class: "ts-pool-h" }, h("b", null, dr.turn ? t(L("Du bist dran", "You are on the clock")) : t(L("Noch zu haben", "Still available"))), h("span", null, t(L("Pick {a} von {b} · Runde {r}", "Pick {a} of {b} · round {r}"), { a: dr.pick, b: dr.of, r: dr.round }))),
      h(
        "div",
        { class: "ts-pool-l" },
        pots.flatMap((k) => [
          k != null ? h("div", { class: "ts-pot" }, t(POT[k])) : null,
          ...dr.pool
            .filter((p) => k == null || p.pot === k)
            .map((p) =>
              h(
                "button",
                { class: ["ts-pp", p.can && "can"], disabled: !p.can || D.busy, "data-focus-key": `draft/${p.id}`, onclick: () => pick(d, p, done) },
                h("span", { class: "ts-rt num" }, String(p.rating)),
                h("span", { class: "ts-pn" }, h("b", null, p.name), h("small", null, [p.clubName, p.nation, p.age ? t(L("{n} Jahre", "age {n}"), { n: p.age }) : null].filter(Boolean).join(" · "))),
                p.can ? h("span", { class: "ts-pick" }, t(L("Draften", "Draft"))) : null
              )
            ),
        ])
      )
    );
    const note = dr.turn ? null : h("p", { class: "ts-dim" }, t(L("Sag zuerst zu, dann beginnt der Draft.", "Accept first, then the draft begins.")));
    return h("div", { class: "ts-draft" }, h("div", null, note, pool), grid);
  }

  // for another menu (the "ingame" plugin draws the season in its own look): every name and the lines about an event
  const text = { ACT, TIER, ROSTER, DUOS, FORMAT, ABOUT, HOW, POT };
  return { render, teams, P, range, formatText, row, text, rosterText, aboutText, where };
}


const CSS = `
.ts-page { display: flex; flex-direction: column; gap: clamp(12px, 2vh, 22px); }
.ts-page .num, .ts-draft .num { font-family: var(--rlc-font-num); font-variant-numeric: tabular-nums; }

/* the event in focus: free on the background, no frame (DESIGN.md: the hero) */
.ts-focus { position: relative; display: grid; grid-template-columns: minmax(150px, auto) minmax(0, 1fr) auto; align-items: center; gap: 34px; min-height: 140px; padding: 4px 6px; }
.ts-focus::before { content: ""; position: absolute; z-index: -1; left: -60px; top: 50%; width: 420px; height: 260px; transform: translateY(-50%); background: radial-gradient(closest-side, rgba(240,199,104,.16), transparent); pointer-events: none; }
.ts-focus.done::before { opacity: .35; }
.ts-count { display: flex; flex-direction: column; align-items: center; gap: 2px; padding-right: 34px; border-right: 1px solid rgba(255,255,255,.12); text-align: center; }
.ts-count b { font-size: clamp(64px, 8.4vh, 92px); font-weight: 800; line-height: .95; letter-spacing: -.02em; color: var(--rlc-gold-2); text-shadow: 0 2px 26px rgba(229,180,83,.35); }
.ts-count b.word { font-size: clamp(40px, 5.4vh, 58px); line-height: 1.1; }
.ts-focus.done .ts-count b { color: var(--rlc-text); text-shadow: none; }
.ts-count span { color: var(--rlc-text-dim); font-size: 14px; white-space: nowrap; }
.ts-what { min-width: 0; text-shadow: 0 1px 10px rgba(0,0,0,.7); }
.ts-kick { color: var(--rlc-gold); font-size: 12.5px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.ts-name { margin: 3px 0 7px; font-size: clamp(28px, 3.8vh, 40px); font-weight: 800; line-height: 1.08; letter-spacing: -.01em; }
.ts-facts { display: flex; flex-wrap: wrap; gap: 4px 0; font-size: 15px; font-weight: 600; }
.ts-facts span + span::before { content: "·"; margin: 0 9px; color: var(--rlc-text-faint); }
.ts-about { max-width: 1080px; margin: 7px 0 0; color: var(--rlc-text-dim); font-size: 14.5px; line-height: 1.45; }
.ts-about b { color: var(--rlc-text); font-weight: 650; }
.ts-act-btns { display: flex; gap: 10px; align-items: center; }

/* the season: one card, five acts next to each other */
.ts-acts { padding: 18px 10px 12px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ts-cols { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); }
.ts-act { min-width: 0; padding: 0 14px; }
.ts-act + .ts-act { border-left: 1px solid rgba(255,255,255,.07); }
.ts-act-h { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 0 8px; }
.ts-act-h b { font-size: 18px; font-weight: 700; }
.ts-act-h span { color: var(--rlc-text-faint); font-size: 13.5px; }
.ts-act.now .ts-act-h b { color: var(--rlc-gold-2); }
.ts-act.past .ts-act-h b { color: var(--rlc-text-dim); }
.ts-act-bar { height: 3px; margin: 8px 8px 8px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; }
.ts-act-bar i { display: block; height: 100%; border-radius: 3px; background: linear-gradient(90deg, #d9a943, #f3cf6b); }
.ts-act.past .ts-act-bar i { opacity: .45; }
/* one grid for all rows of an act: the date is as wide as the language writes it ("VEN 30 OCT"), the names stay in line;
   the first column holds the row's own 6px and the 4px mark */
.ts-list { display: grid; grid-template-columns: 10px minmax(50px, max-content) minmax(0, 1fr) auto; align-content: start; gap: 1px 9px; max-height: calc(100vh - 612px); min-height: 260px; overflow-y: auto; }
/* a full season (the advanced calendar): tighter rows, so the year still fits the screen */
.ts-acts.dense .ts-row { min-height: 35px; padding-top: 1px; padding-bottom: 1px; }
.ts-acts.dense .ts-row.t-free { min-height: 22px; }
.ts-acts.dense .ts-list { row-gap: 0; }
.ts-list > * { grid-column: 1 / -1; }
.ts-none { padding: 10px 8px; color: var(--rlc-text-faint); font-size: 13px; }
.ts-row { display: grid; grid-template-columns: subgrid; align-items: center; column-gap: 9px; width: 100%; min-height: 40px; padding: 4px 8px 4px 6px; border: 0; border-radius: 10px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background var(--rlc-speed, 160ms); }
.ts-row:hover, .ts-row.gp-focus, .ts-row:focus-visible { background: rgba(255,255,255,.06); outline: none; }
.ts-row.on { background: var(--rlc-gold-soft); }
.ts-date { color: var(--rlc-text-dim); font-size: 13px; white-space: nowrap; }
.ts-nm { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.ts-nm b { overflow: hidden; font-size: 14px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
.ts-nm small { overflow: hidden; color: var(--rlc-text-faint); font-size: 11.5px; text-overflow: ellipsis; white-space: nowrap; }
.ts-row.done .ts-nm b, .ts-row.done .ts-date { color: var(--rlc-text-faint); font-weight: 550; }
.ts-row.done.mine .ts-nm b { color: var(--rlc-text-dim); }
.ts-row.done .ts-bar { opacity: .4; }
.ts-row.on .ts-nm b { color: var(--rlc-text); }
.ts-today { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: center; gap: 9px; min-height: 22px; margin-left: 19px; color: var(--rlc-gold); font-size: 12px; }
.ts-today b { font-weight: 700; letter-spacing: .04em; }
.ts-today::after { content: ""; height: 1px; background: linear-gradient(90deg, rgba(229,180,83,.6), transparent); }
.ts-row.t-free { min-height: 26px; }
.ts-row.t-free .ts-nm b { color: var(--rlc-text-faint); font-size: 12.5px; font-weight: 550; }
/* one mark per kind, the same language as the month calendar */
.ts-bar { display: inline-block; width: 4px; height: 24px; border-radius: 4px; background: rgba(255,255,255,.2); }
.t-rlcs-top > .ts-bar { background: linear-gradient(180deg, #f3cd72, #d9a943); box-shadow: 0 0 10px rgba(229,180,83,.45); }
.t-rlcs > .ts-bar { background: rgba(229,180,83,.45); }
.t-intl > .ts-bar { background: none; box-shadow: inset 0 0 0 1px rgba(229,180,83,.85); }
.t-special > .ts-bar { background: #f3f3f5; }
.t-own > .ts-bar { background: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,.7); }
.t-free > .ts-bar { height: 12px; background: repeating-linear-gradient(180deg, rgba(255,255,255,.28) 0 3px, transparent 3px 6px); }
.ts-place { min-width: 30px; padding: 2px 7px; border-radius: 7px; background: rgba(255,255,255,.08); color: var(--rlc-text-dim); font-size: 12.5px; font-weight: 700; text-align: center; }
.ts-place.p1 { background: linear-gradient(180deg, #f3cd72, #c9962f); color: #3a2a07; }
.ts-place.p2 { background: linear-gradient(180deg, #d6dbe2, #8e98a5); color: #1c2026; }
.ts-place.p3 { background: linear-gradient(180deg, #d9a273, #9a6238); color: #2a1709; }
.ts-flag, .ts-live { padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }
.ts-flag { border: 1px solid rgba(240,199,104,.45); background: rgba(240,199,104,.12); color: var(--rlc-gold); }
.ts-live { background: var(--rlc-gold); color: var(--rlc-gold-ink); letter-spacing: .06em; }
.ts-in { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: rgba(229,180,83,.16); color: var(--rlc-gold); font-size: 11px; }
.ts-legend { display: flex; flex-wrap: wrap; gap: 6px 22px; margin: 12px 22px 2px; padding-top: 11px; border-top: 1px solid rgba(255,255,255,.07); color: var(--rlc-text-faint); font-size: 12.5px; }
.ts-legend span { display: inline-flex; align-items: center; gap: 8px; }
.ts-legend .ts-bar { height: 14px; }

/* the draft */
.ts-dim { margin: 0 0 12px; color: var(--rlc-text-dim); font-size: 14px; }
.ts-draft { display: grid; grid-template-columns: minmax(380px, 5fr) minmax(0, 8fr); gap: 24px; align-items: start; }
.ts-draft.done { grid-template-columns: minmax(0, 1fr); }
.ts-pool, .ts-teams { border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ts-pool { padding: 18px 14px 10px; }
.ts-pool-h { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 0 12px 10px; }
.ts-pool-h b { font-size: 19px; font-weight: 700; }
.ts-pool-h span { color: var(--rlc-text-faint); font-size: 13px; }
.ts-pool-l { display: flex; flex-direction: column; max-height: calc(100vh - 464px); min-height: 300px; overflow-y: auto; }
.ts-pot { padding: 12px 12px 4px; color: var(--rlc-text-dim); font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; }
.ts-pp { display: grid; grid-template-columns: 42px minmax(0, 1fr) auto; align-items: center; gap: 12px; min-height: 50px; padding: 5px 12px; border: 0; border-top: 1px solid rgba(255,255,255,.05); background: none; color: inherit; font: inherit; text-align: left; }
.ts-pp.can { cursor: pointer; border-radius: 10px; }
.ts-pp:disabled { opacity: .45; }
.ts-pp.can:hover, .ts-pp.can.gp-focus, .ts-pp.can:focus-visible { background: var(--rlc-gold-soft); outline: none; }
.ts-rt { font-size: 24px; font-weight: 800; text-align: center; }
.ts-pn { display: flex; flex-direction: column; min-width: 0; }
.ts-pn b { font-size: 16px; font-weight: 700; }
.ts-pn small { overflow: hidden; color: var(--rlc-text-dim); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
.ts-pick { padding: 7px 14px; border: 1px solid rgba(255,255,255,.14); border-radius: 999px; font-size: 13px; font-weight: 650; }
.ts-pp.can:hover .ts-pick, .ts-pp.can.gp-focus .ts-pick { border-color: var(--rlc-gold); color: var(--rlc-gold); }
.ts-teams { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 30px; padding: 12px 26px 16px; }
.ts-teams.wide { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.ts-team { min-width: 0; padding: 12px 10px 10px; border-top: 1px solid rgba(255,255,255,.07); }
.ts-teams:not(.wide) .ts-team:nth-child(-n+2), .ts-teams.wide .ts-team:nth-child(-n+4) { border-top-color: transparent; }
.ts-team.mine { background: rgba(229,180,83,.1); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.ts-team.clock:not(.mine) { background: rgba(255,255,255,.04); }
.ts-team-h { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 5px; }
.ts-team-h b { overflow: hidden; font-size: 16.5px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.ts-team.mine .ts-team-h b { color: var(--rlc-gold-2); }
.ts-team-h span { font-size: 17px; font-weight: 700; }
.ts-pl { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; min-height: 25px; font-size: 14px; }
.ts-pl small { overflow: hidden; color: var(--rlc-text-faint); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.ts-pl em { margin-left: 7px; color: var(--rlc-gold); font-size: 11px; font-style: normal; font-weight: 800; }
.ts-pl.me span { color: var(--rlc-gold-2); font-weight: 700; }
.ts-pl.open { color: var(--rlc-text-faint); }
/* below this five acts leave no room for the names beside a long date */
@media (max-width: 1560px) { .ts-cols { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 18px; } .ts-list { max-height: none; min-height: 0; } }
@media (max-width: 1300px) { .ts-draft { grid-template-columns: minmax(0, 1fr); } .ts-focus { grid-template-columns: auto minmax(0, 1fr); } .ts-act-btns { grid-column: 1 / -1; } .ts-teams.wide { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-height: 860px) { .ts-focus { min-height: 100px; } .ts-list { max-height: calc(100vh - 470px); min-height: 220px; } .ts-row { min-height: 34px; } .ts-about { font-size: 13.5px; } }
:host(.lite) .ts-row { transition: none; }

/* the Midweek table (a dialog) */
.ts-mw .ts-dim { margin: 0 0 12px; color: #a3a6ad; font-size: 13.5px; line-height: 1.5; }
.ts-mw .ts-tr { display: grid; grid-template-columns: 34px minmax(0, 1fr) 60px; align-items: center; min-height: 38px; padding: 0 10px; border-top: 1px solid rgba(255,255,255,.07); font-size: 15px; }
.ts-mw .ts-tr .num { font-family: "Bahnschrift", sans-serif; font-variant-numeric: tabular-nums; color: #a3a6ad; }
.ts-mw .ts-tr .num:last-child { color: #f3f3f5; font-weight: 700; font-size: 17px; text-align: right; }
.ts-mw .ts-tr.me { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 #e5b453; }

/* show formats in the bracket tab */
.tour-stairs { display: grid; grid-template-columns: repeat(var(--tour-cols), minmax(170px, 1fr)); grid-auto-rows: 38px; gap: 0 14px; overflow-x: auto; padding: 4px 2px 8px; }
.tour-stairs .tour-match { grid-row: span 3; }
.tour-lives { color: var(--rlc-gold); font-size: 14px; letter-spacing: 2px; }
.tour-lives i { color: rgba(255,255,255,.16); font-style: normal; }
.tour-camps { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 28px; padding: 4px 0 10px; }
.tour-camps b { font-size: 22px; font-weight: 800; }
.tour-camps b:last-child { text-align: right; }
.tour-camps b.win { color: var(--rlc-gold-2); }
.tour-camps .tour-camp-pts { font-family: var(--rlc-font-num); font-size: 48px; font-weight: 800; line-height: 1; }
.tour-camp-pts i { margin: 0 12px; color: var(--rlc-text-faint); font-style: normal; font-weight: 400; }
`;

module.exports = { createSeason, CSS };
if (typeof ctx === "object" && ctx) ctx.tourSeasonUi = module.exports;
