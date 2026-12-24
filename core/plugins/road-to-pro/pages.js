"use strict";

/**
 * Overview, Team, Cups & RLCS and Career. They draw what board.js worked out and offer only what it offers, so a
 * page never has a rule of its own. The Overview is built around one decision: what is next, until when, and what
 * happens otherwise.
 */

module.exports = function pages(ctx) {
  const road = ctx.road;
  const { h, L, t, kit, X, fmtNum, money, fmtDay, fmtDateShort, inDays, pts, signed, card, kv, bar, note, empty, nameBtn, scroller, offerButton, avatarEl, tierTag, tournamentLogoEl, rankLabelOfMmr, rankIconUrlForMmr, act } = road;
  const T = (de, en) => t(L(de, en));
  const refresh = () => ctx.ui.refresh();
  const more = (label, key, onClick) => h("button", { class: "rp-more", "data-focus-key": key, onclick: onClick }, X(label), ctx.icon("chevron", 14));
  const pills = (tab, items) => {
    const value = items.some((x) => x.id === road.pageView[tab]) ? road.pageView[tab] : items[0].id;
    return { value, el: kit.pills({ key: `rp/${tab}/view`, value, items, onSelect: (id) => ((road.pageView[tab] = id), refresh()) }) };
  };
  // ------------------------------------------------------------------ a tryout: in the market and in the message thread

  const goPage = { ranked: () => ctx.ui.select("ranked.play"), sixmans: () => road.go({ tab: "sixmans" }) };
  /** three ways to try somebody out, what happened, and your decision */
  road.tryoutCard = (x, where) => {
    const key = `rp/try/${where}`, un = (n) => (n == null ? "–" : `${signed(n)} ${x.unit === "pts" ? T("Punkte", "pts") : "MMR"}`);
    const press = (a, i) => kit.button(X(a.label), { small: true, kind: a.main || a.on ? "gold" : a.danger ? "danger" : "", title: a.hint ? X(a.hint) : undefined, key: `${key}/${i}`, onClick: async () => { const res = await road.perform(a); if (res?.open) goPage[res.open]?.(); } });
    const r = x.report;
    return h("section", { class: "rp-card rp-try" },
      h("div", { class: "rp-card-h" }, h("h3", null, T(`Tryout mit ${x.name}`, `Tryout with ${x.name}`)), h("div", { class: "rp-card-r" }, h("small", null, T(`bis ${fmtDay(x.until)}`, `until ${fmtDay(x.until)}`)))),
      x.how ? null : h("p", { class: "rp-say" }, T("Wie willst du sehen, ob es passt?", "How do you want to see whether it fits?")),
      x.choices.length ? h("div", { class: "rp-ways" }, x.choices.map((a, i) => h("button", { class: ["rp-way", a.on && "on"], "aria-pressed": String(Boolean(a.on)), "data-focus-key": `${key}/way/${i}`, onclick: () => road.perform(a) }, h("b", null, X(a.label)), h("small", null, X(a.hint))))) : null,
      x.how && x.how !== "watch" ? [
        kv(L("Gespielt", "Played"), T(`${x.games.length} von ${x.of}`, `${x.games.length} of ${x.of}`)),
        x.games.length ? kv(L("Ergebnisse", "Results"), h("span", null, x.games.map((g) => h("b", { class: g.won ? "up" : "down" }, ` ${g.won ? T("S", "W") : T("N", "L")}${g.note ? ` ${g.note}` : ""}`)))) : null,
        x.games.length ? kv(L("Deine Wertung", "Your rating"), un(x.mine), x.mine >= 0 ? "up" : "down") : null,
        x.games.length ? kv(`${x.name}`, un(x.his), (x.his || 0) >= 0 ? "up" : "down") : null,
      ] : null,
      x.how === "watch" && !r ? h("p", { class: "rp-say" }, T("Du siehst morgen zu. Geh einen Tag weiter.", "You watch tomorrow. Go on by a day.")) : null,
      r ? [
        r.w + r.l ? kv(L("Ranked an diesem Tag", "Ranked that day"), T(`${r.w} Siege, ${r.l} Niederlagen, ${signed(r.mmr)} MMR`, `${r.w} won, ${r.l} lost, ${signed(r.mmr)} MMR`), r.mmr >= 0 ? "up" : "down") : null,
        r.six ? kv(L("6Mans an diesem Tag", "6Mans that day"), T(`${r.six.w} Siege, ${r.six.l} Niederlagen, ${signed(r.six.pts)} Punkte`, `${r.six.w} won, ${r.six.l} lost, ${signed(r.six.pts)} pts`), r.six.pts >= 0 ? "up" : "down") : null,
        kv(L("Eindruck", "Impression"), r.steady == null ? T("zu wenig Spiele für ein Urteil", "too few games to judge") : r.steady ? T("konstant", "steady") : T("schwankend", "up and down")),
      ] : null,
      x.done ? h("p", { class: "rp-say ok" }, x.full ? T("Dein Team ist voll. Du kannst den Spieler als Ersatz behalten.", "Your team is full. You can keep the player as a reserve.") : T("Fertig gespielt. Die Entscheidung liegt bei dir.", "All played. The decision is yours.")) : null,
      h("div", { class: "rp-acts" }, x.actions.map(press)));
  };

  const place = (n) => (n ? T(`Platz ${n}`, `Place ${n}`) : "–");
  /** a cup of several days: it has begun and is not over yet */
  const running = (e) => (road.daysTo(e.start) < 0 && road.daysTo(e.end || e.start) >= 0 ? `${fmtDay(e.start)}, ${T("läuft", "under way")}` : when(e.start));
  const when = (iso) => (iso ? `${fmtDay(iso)}, ${inDays(road.daysTo(iso))}` : "");

  // ------------------------------------------------------------------ Overview

  const KIND = { cup: L("Cup", "Cup"), problem: L("Das hält dich auf", "This is in your way"), offer: L("Angebot", "Offer"), team: L("Team", "Team"), club: L("Verein", "Club"), six: "6Mans" };
  const doNext = (x, key, kind) => kit.button(X(x.button), { kind, small: !kind, key, onClick: () => (x.act ? act(x.act.action, x.act.payload, x.act.payload?.type === "register" ? L("Du bist angemeldet.", "You are entered.") : null) : road.go(x.go)) });

  function heroNext(b) {
    const x = b.next[0];
    return h(
      "div",
      { class: "rp-center next" },
      h("div", { class: "rp-arc", "aria-hidden": "true" }),
      h("div", { class: ["rp-hero-k", x.level === 3 && "now"] }, X(KIND[x.kind] || KIND.cup), x.when ? h("span", null, x.days === 0 ? T("nur noch heute", "today only") : T(`bis ${fmtDay(x.when)}, ${inDays(x.days)}`, `until ${fmtDay(x.when)}, ${inDays(x.days)}`)) : null),
      h("h2", { class: "rp-hero-t" }, X(x.title)),
      h("p", { class: "rp-hero-p" }, X(x.text)),
      h("button", { class: "rp-go", "data-focus-key": "rp/next/0", "data-focus-default": "", onclick: () => (x.act ? act(x.act.action, x.act.payload, x.act.payload?.type === "register" ? L("Du bist angemeldet.", "You are entered.") : null) : road.go(x.go)) }, X(x.button)),
      b.today.risk && x.kind === "six" ? h("p", { class: "rp-risk" }, ctx.icon("info", 16), X(b.today.risk)) : null
    );
  }

  const HOW = { direct: L("Qualifiziert", "Qualified"), lcq: L("Über die Last Chance", "Through the Last Chance") };
  /** before the last event of a table nobody is in for good, only the winner of a Last Chance Qualifier is */
  const howOf = (how, final) => (final || how === "lcq" ? X(HOW[how]) : T("Derzeit dabei", "In as it stands"));
  function raceCard(b) {
    const r = b.race;
    if (!r) return card(L("Dein Split", "Your split"), null, empty(L("Die Saison hat noch keine Termine.", "The season has no dates yet.")));
    const name = r.kind === "major" ? T(`Weg zum Major ${r.split}`, `Road to Major ${r.split}`) : T("Weg zur Weltmeisterschaft", "Road to the World Championship");
    const done = r.sources.filter((s) => s.done).length;
    const state = !r.points && !done ? T("Noch nichts gespielt", "Nothing played yet") : r.how ? howOf(r.how, r.final) : T("Noch nicht dabei", "Not in yet");
    return card(
      name,
      r.final ? T("entschieden", "decided") : T(`${done} von ${r.sources.length} gespielt`, `${done} of ${r.sources.length} played`),
      kv(r.final ? L("Ergebnis", "Result") : L("Stand jetzt", "As it stands"), state, r.how ? "up" : ""),
      kv(L("Deine RLCS-Punkte", "Your RLCS points"), fmtNum(r.points)),
      kv(L("Platz in der Region", "Place in the region"), place(r.place)),
      kv(L("Grenze", "Line"), r.line == null ? "–" : r.gap == null ? pts(r.line) : r.gap >= 0 ? T(`${pts(r.gap)} darüber`, `${pts(r.gap)} above`) : T(r.gap === -1 ? "1 Punkt fehlt" : `${pts(-r.gap)} fehlen`, `${pts(-r.gap)} short`)),
      more(L("Zur Tabelle", "Open the table"), "rp/home/table", () => ((road.pageView.cups = "rlcs"), (cup.table = r.id), ctx.ui.select(road.TAB.cups)))
    );
  }

  const energyWord = (n) => (n >= 70 ? T("frisch", "fresh") : n >= 40 ? T("geht noch", "all right") : T("müde", "tired"));
  function todayCard(b, compact = false) {
    const d = b.today;
    return card(
      L("Heute", "Today"),
      d.free ? T(`${d.free} von 3 Zeiten frei`, `${d.free} of 3 slots free`) : T("alles verplant", "fully planned"),
      kv(L("Energie", "Energy"), `${d.energy}, ${energyWord(d.energy)}`),
      bar(d.energy / 100, d.energy < 40 ? "bad" : ""),
      kv(L("Frust", "Tilt"), T(`${d.tilt} von 5`, `${d.tilt} of 5`)),
      d.rust ? kv(L("Ausser Übung", "Out of practice"), T(`noch ${d.rust} Trainings`, `${d.rust} more practices`)) : null,
      kv(L("Deine Rolle", "Your role"), X(d.role)),
      compact ? null : h("div", { class: "rp-slots" }, d.slots.map((s) => h("div", { class: s.did && "used" }, h("small", null, X(s.name)), h("span", null, s.did ? X(s.did) : T("frei", "free"))))),
      d.booking ? note(L(`Verabredet: Ranked mit ${d.booking.name} am ${fmtDay(d.booking.day)}.`, `Booked: Ranked with ${d.booking.name} on ${fmtDay(d.booking.day)}.`)) : null,
      h("div", { class: "rp-acts" }, d.actions.map((a) => offerButton(a, "rp/today/" + a.payload.type)))
    );
  }

  function renderOverview(el, api) {
    const v = road.view, sc = v.scene, b = sc.board;
    const status = [sc.club || sc.teamName || T("Ohne Verein", "Free agent"), X(sc.standingInfo?.label), T(`Saison ${b.season}, Split ${b.chronicle.now.split}`, `Season ${b.season}, split ${b.chronicle.now.split}`)];
    api.head({ sub: status.filter(Boolean).join(" · "), action: kit.button(L("Regeln", "Rules"), { kind: "secondary", className: "big", icon: "gear", key: "rp/rules", onClick: rules }) });
    const rest = b.next.slice(1);
    const now = b.chronicle.now;
    el.append(
      h(
        "div",
        { class: "rp-page" },
        h("div", { class: "rp-stage" }, raceCard(b), heroNext(b), todayCard(b)),
        road.duoBar(),
        h(
          "div",
          { class: "rp-two wide-left" },
          card(
            L("Danach", "After that"), null,
            rest.length
              ? scroller("home-next", "short", rest.map((x, i) => h("div", { class: ["rp-todo", x.kind === "problem" && "problem"] }, h("div", { class: "rp-todo-w" }, x.when ? [h("b", { class: "num" }, fmtDay(x.when)), h("small", null, inDays(x.days))] : h("small", null, T("ohne Frist", "no deadline"))), h("div", { class: "rp-todo-t" }, h("b", null, X(x.title)), h("p", null, X(x.text))), doNext(x, `rp/next/${i + 1}`))))
              : note(L("Sonst steht nichts an.", "Nothing else is waiting."))
          ),
          card(
            L("Das bleibt von diesem Split", "What stays from this split"), T(`bis ${fmtDay(now.to)}`, `until ${fmtDay(now.to)}`),
            now.items.length ? now.items.map((m, i) => moment(m, "rp/home/moment/" + i)) : note(L("Noch nichts. Hier stehen am Ende die drei stärksten Ergebnisse, immer mit dem Cup dahinter.", "Nothing yet. In the end this holds the three strongest results, each with its cup."))
          )
        )
      )
    );
  }
  const moment = (m, key) => h(m.ref?.run ? "button" : "div", { class: "rp-moment", ...(m.ref?.run ? { "data-focus-key": key, onclick: () => road.run(m.ref.run) } : {}) }, h("span", { class: "num dim" }, fmtDay(m.date)), h("div", null, h("b", null, X(m.title)), h("small", null, X(m.text))), m.ref?.run ? ctx.icon("chevron", 14) : null);

  // ------------------------------------------------------------------ Cups & RLCS

  const cup = { open: null, table: null, season: null, region: "", mode: 0 };
  road.showCup = (id, view) => {
    road.pageView.cups = view || "cups";
    if (id) cup.open = id;
  };

  const LOGO = (e, size) => h("span", { class: "rp-logo" }, tournamentLogoEl(e.logo, size));
  const stateWord = (e, mine) => {
    if (mine) return mine.due ? [mine.ready || mine.live ? T("Heute spielen", "Play today") : T("Blockiert", "Blocked"), mine.ready || mine.live ? "gold" : "bad"] : [T("Angemeldet", "Entered"), "ok"];
    const code = e.state?.code;
    if (code === "refused") return [T("Nicht angemeldet", "Not entered"), "bad"];
    if (code === "open" && !e.eligibility) return e.auto ? [T("Automatisch", "Automatic"), ""] : [T("Offen", "Open"), "gold"];
    if (code === "done") return [T("Vorbei", "Over"), ""];
    return [T("Gesperrt", "Locked"), ""];
  };

  function cupList(sc, b) {
    const mine = new Map(b.mine.map((x) => [x.id, x]));
    // what is over and was not yours is no longer a choice
    const rows = sc.events.filter((e) => mine.has(e.id) || e.start >= road.view.date).sort((x, y) => Number(mine.has(y.id) && mine.get(y.id).due) - Number(mine.has(x.id) && mine.get(x.id).due) || (x.start < y.start ? -1 : 1)).filter((e) => !cup.mode || e.mode === cup.mode);
    if (!rows.some((e) => e.id === cup.open)) cup.open = (rows.find((e) => mine.has(e.id)) || rows.find((e) => e.state?.code === "open" && !e.eligibility) || rows[0])?.id || null;
    return [
      rows,
      h(
        "section",
        { class: "rp-card grow" },
        h("div", { class: "rp-card-h" }, h("h3", null, T("Termine", "Dates")), h("div", { class: "rp-card-r" }, kit.pills({ key: "rp/cups/mode", value: String(cup.mode), items: [["0", T("Alle", "All")], ["1", "1v1"], ["2", "2v2"], ["3", "3v3"]].map(([id, title]) => ({ id, title })), onSelect: (id) => ((cup.mode = Number(id)), refresh()) }))),
        rows.length
          ? scroller("cups", "", rows.map((e) => {
              const [word, tone] = stateWord(e, mine.get(e.id));
              return h("button", { class: ["rp-cup", e.id === cup.open && "on"], "data-focus-key": "rp/cup/" + e.id, "aria-pressed": String(e.id === cup.open), onclick: () => ((cup.open = e.id), refresh()) }, LOGO(e, 40), h("div", { class: "rp-cup-t" }, h("b", null, e.title), h("small", null, `${running(e)} · ${e.mode}v${e.mode} · ${X(e.official || e.kind ? "RLCS" : tierName(e.tier))}`)), h("span", { class: ["rp-state", tone] }, word));
            }))
          : empty(L("In diesem Modus ist kein Cup ausgeschrieben.", "No cup is announced in this mode."))
      ),
    ];
  }
  const tierName = (x) => ({ G: L("Community-Turnier", "Community Tournament"), D: L("Stufe D", "D-Tier"), C: L("Stufe C", "C-Tier"), B: L("Stufe B", "B-Tier"), A: "RLCS", S: L("Stufe S", "S-Tier") })[x] || x;

  function cupDetail(e, sc, b) {
    if (!e) return h("section", { class: "rp-card grow" }, empty(L("Gerade ist kein Cup ausgeschrieben.", "No cup is announced right now.")));
    const m = b.mine.find((x) => x.id === e.id) || null;
    const v = sc.lifeVersion, plan = (type, label, o = {}) => offerButton({ action: "plan", payload: { type, id: e.id, version: v }, label, ...o }, `rp/cup/act/${type}`);
    const say = (text, tone = "") => h("p", { class: ["rp-say", tone] }, X(text));
    const parts = [
      h("div", { class: "rp-cup-h" }, LOGO(e, 72), h("div", null, h("h2", null, e.title), h("span", null, [`${fmtDateShort(e.start)}`, `${e.mode}v${e.mode}`, `Best of ${m?.bestOf || e.bestOf}${!m && e.bestOfFinals > e.bestOf ? " / " + e.bestOfFinals : ""}`, e.filter && e.filter !== "Open" ? X(e.filter) : null].filter(Boolean).join(" · "))), tierTag(e.tier)),
    ];
    if (m) {
      const myName = m.mySide?.name || sc.club || sc.teamName || sc.name;
      const oppName = m.oppSide?.name || m.opponent || T("noch offen", "to be decided");
      const mode = Number(e.mode) || 3;
      const sideCol = (side, cls) => {
        if (!side) return null;
        const players = side.players || [];
        return h(
          "div",
          { class: ["rp-mcol", cls] },
          h(
            "div",
            { class: "rp-mcol-h" },
            side.solo && side.mmr ? h("img", { src: rankIconUrlForMmr(side.mmr, mode), alt: "" }) : null,
            h("b", null, side.name),
            side.mmr ? h("small", { class: "num" }, players.length > 1 ? T(`Ø ${fmtNum(side.mmr)} MMR`, `Avg ${fmtNum(side.mmr)} MMR`) : `${fmtNum(side.mmr)} MMR`) : null
          ),
          players.map((p) => {
            const mem = p.isUser ? { name: sc.name, status: "Online" } : (road.memberOf(p.name) || { name: p.name, playerId: p.playerId, portraitFile: p.portraitFile });
            const ri = ctx.roadRanks.rankInfo(p.mmr, mode);
            const pri = p.peakMmr ? ctx.roadRanks.rankInfo(p.peakMmr, mode) : null;
            return h(
              "div",
              { class: "rp-mrow" },
              avatarEl(mem, 34, Boolean(p.isUser)),
              h(
                "div",
                { class: "rp-mrow-i" },
                h("div", { class: "rp-mrow-n" }, nameBtn(p.name, `cup/${e.id}/${cls}`)),
                h("div", { class: "rp-mrow-sub num", title: ri.full }, `${ri.short} · ${fmtNum(p.mmr)} MMR`),
                p.peakMmr ? h("div", { class: "rp-mrow-peak num" }, T(`Peak ${fmtNum(p.peakMmr)}${pri ? ` (${pri.short})` : ""}`, `Peak ${fmtNum(p.peakMmr)}${pri ? ` (${pri.short})` : ""}`)) : null
              ),
              p.mmr ? h("img", { class: "rp-mrow-rk", src: rankIconUrlForMmr(p.mmr, mode), title: ri.full, alt: ri.short }) : null
            );
          })
        );
      };
      parts.push(
        h("div", { class: "rp-vs" }, h("div", null, h("small", null, m.roster.length ? [sc.name, ...m.roster].join(", ") : `${mode}v${mode}`), h("b", null, myName)), h("span", null, m.resume ? `${m.resume.mine}–${m.resume.theirs}` : T("gegen", "vs")), h("div", null, h("small", null, X(m.stage)), h("b", null, oppName))),
        m.mySide || m.oppSide ? h("div", { class: "rp-matchup" }, sideCol(m.mySide, "mine"), sideCol(m.oppSide, "opp")) : null,
        !m.record ? null
          : b.rivals.some((x) => x.name === m.opponent)
            ? h("button", { class: "rp-more", "data-focus-key": "rp/cup/rival", onclick: () => road.rival(m.opponent) }, T(`Ihr kennt euch: ${m.record.w} Siege, ${m.record.l} Niederlagen`, `You have met: ${m.record.w} won, ${m.record.l} lost`), ctx.icon("chevron", 14))
            : note(L(`Ihr kennt euch: ${m.record.w} Siege, ${m.record.l} Niederlagen`, `You have met: ${m.record.w} won, ${m.record.l} lost`)),
        m.possible.length ? note(L(`Danach wartet ${m.possible.join(" oder ")}.`, `Next in the draw: ${m.possible.join(" or ")}.`)) : null
      );
      if (m.live) parts.push(say(L("Das Match läuft in Rocket League. Das Ergebnis kommt von selbst.", "The match is running in Rocket League. The result arrives by itself.")), h("div", { class: "rp-acts" }, kit.button(L("Abbrechen", "Cancel"), { kind: "danger", key: "rp/cup/cancel", onClick: () => act("cancelLive", undefined, L("Abgebrochen. Nichts wurde gewertet.", "Cancelled. Nothing counted.")) })));
      else if (m.due && m.ready) {
        // the last series closes the cup: then its report opens, with the way through it and what it brought
        const go = async (how) => {
          if (how === "sim" && !(await road.duoSim(m.roster))) return;
          await act("cup", { type: "play", round: m.round, stageIdx: m.stageIdx, eventId: e.id, how });
          if (!road.board()?.mine.some((x) => x.id === e.id) && road.board()?.runs.some((x) => x.id === e.id)) road.run(e.id);
        };
        parts.push(
          m.lastDay ? say(L("Heute ist der letzte Tag. Ohne Spiel giltst du als nicht angetreten.", "Today is the last day. Without a match you count as a no-show."), "bad") : null,
          m.clash ? note(L(`Läuft an denselben Tagen wie ${m.clash}. Du kannst beide spielen, jede Serie kostet Energie.`, `Runs on the same days as ${m.clash}. You can play both, every series costs energy.`)) : null,
          b.today.energy < 40 ? say(L(`Du hast nur noch ${b.today.energy} Energie. Unter 40 spielt ihr schwächer.`, `You are down to ${b.today.energy} energy. Below 40 your team plays worse.`), "bad") : null,
          road.duoLine(m.roster, "rp/cup/party"),
          h("div", { class: "rp-acts big" }, h("button", { class: "rp-go", "data-focus-key": "rp/cup/play", "data-focus-default": "", disabled: !b.live.ok, onclick: () => go("rl") }, m.resume ? T("Serie fortsetzen", "Resume the series") : T("In Rocket League spielen", "Play in Rocket League")), kit.button(L("Simulieren", "Simulate"), { key: "rp/cup/sim", onClick: () => go("sim") })),
          b.live.ok ? null : note(b.live.why === "match" ? L("Es läuft schon ein Match.", "A match is already running.") : L("Rocket League ist gerade nicht erreichbar. Simulieren geht.", "Rocket League cannot be reached right now. Simulating works."))
        );
      } else if (m.due) parts.push(say(m.why, "bad"), h("div", { class: "rp-acts" }, kit.button(L("Team ansehen", "Open the team"), { kind: "gold", key: "rp/cup/team", onClick: () => road.go({ tab: "team" }) })));
      else parts.push(say(L(`Beginn ${when(e.start)}.`, `Starts ${when(e.start)}.`)), m.clash ? note(L(`Läuft an denselben Tagen wie ${m.clash}. Du kannst beide spielen, jede Serie kostet Energie.`, `Runs on the same days as ${m.clash}. You can play both, every series costs energy.`)) : null);
      if (!m.live) parts.push(h("div", { class: "rp-acts" },
        m.opponent && !m.prepared ? plan("prep", L("Gegner im Training nachstellen", "Rehearse against them"), { hint: L("Energie −12, drei Tage Vorteil", "Energy −12, three days of advantage"), off: b.today.free < 1 }) : null,
        m.opponent && !m.prepared && m.film ? plan("film", L("Alte Spiele ansehen", "Watch old games"), { hint: L("Kostet eine Zeit des Tages, drei Tage Vorteil", "Costs one slot of the day, three days of advantage"), off: b.today.free < 1 }) : null,
        m.canAmend && e.mode > 1 ? plan("amend", L("Aufstellung erneuern", "Update the line-up"), { hint: L("Meldet dein heutiges Team", "Enters your team of today") }) : null,
        m.canWithdraw ? plan("withdraw", L("Abmelden", "Withdraw"), { danger: true, ask: true, askTitle: L(`${e.title} absagen?`, `Withdraw from ${e.title}?`), askText: L("Du kannst dich für diesen Cup danach nicht wieder anmelden.", "You cannot enter this cup again afterwards.") }) : null
      ));
      if (m.prepared) parts.push(say(L("Ihr seid auf diesen Gegner vorbereitet.", "You are prepared for this opponent."), "ok"));
      if (m.rounds.length) parts.push(h("div", { class: "rp-list" }, h("h4", null, T("Bisher", "So far")), m.rounds.map((r) => {
        const rMode = Number(r.mode || e.mode) || 3;
        const players = Array.isArray(r.oppPlayers) && r.oppPlayers.length ? r.oppPlayers : null;
        const isSoloRound = rMode === 1 || !players || players.length <= 1;
        const soloMmr = players?.[0]?.mmr ?? r.mmr;
        const soloLabel = players?.[0]?.rankLabel || r.oppRankLabel || (soloMmr != null ? rankLabelOfMmr(soloMmr, rMode) : null);
        const soloIcon = soloMmr != null ? rankIconUrlForMmr(soloMmr, rMode) : null;
        const oppCell = isSoloRound
          ? h(
              "div",
              { style: { display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: "5px" } },
              h("b", null, r.opponent),
              soloLabel
                ? h(
                    "span",
                    { style: { display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11.5px", color: "#b6c0d2", fontWeight: "600" } },
                    soloIcon ? h("img", { src: soloIcon, alt: soloLabel, style: { width: "16px", height: "16px", objectFit: "contain" } }) : null,
                    soloLabel,
                    soloMmr != null ? h("span", { class: "num dim" }, `(${fmtNum(soloMmr)})`) : null
                  )
                : null
            )
          : h(
              "div",
              { style: { display: "grid", gap: "3px" } },
              h("b", null, r.opponent),
              h(
                "div",
                { style: { display: "flex", flexWrap: "wrap", gap: "4px 10px" } },
                players.map((p) => {
                  const pIc = p.mmr != null ? rankIconUrlForMmr(p.mmr, rMode) : null;
                  const pLbl = p.rankLabel || (p.mmr != null ? rankLabelOfMmr(p.mmr, rMode) : "");
                  return h(
                    "span",
                    { style: { display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11.5px", color: "#b6c0d2" } },
                    pIc ? h("img", { src: pIc, alt: pLbl, style: { width: "15px", height: "15px", objectFit: "contain" } }) : null,
                    h("span", { style: { color: "#e5e9f2", fontWeight: "600" } }, p.name),
                    pLbl ? h("span", null, pLbl) : null,
                    p.mmr != null ? h("span", { class: "num dim" }, `(${fmtNum(p.mmr)})`) : null
                  );
                })
              )
            );
        return h("div", { class: "rp-line" }, h("span", null, X(r.stage)), oppCell, h("span", { class: "num" }, String(r.score).replace("-", "–")), h("b", { class: r.won ? "up" : "down" }, r.won ? T("Sieg", "Win") : T("Niederlage", "Loss")));
      })));
    } else {
      const code = e.state?.code, open = code === "open" && !e.eligibility;
      if (open) parts.push(road.duoVote("cup:" + e.id));
      parts.push(
        open ? say(e.auto ? L("Euer Team wird von selbst angemeldet.", "Your team is entered by itself.") : L(`Die Anmeldung ist offen, Beginn ${when(e.start)}.`, `Entries are open, start ${when(e.start)}.`)) : say(code === "refused" ? e.state.why : e.eligibility || e.status, code === "refused" ? "bad" : ""),
        h("div", { class: "rp-acts" }, open && !e.auto ? h("button", { class: "rp-go", "data-focus-key": "rp/cup/enter", "data-focus-default": "", onclick: () => act("cup", { type: "register", eventId: e.id }, L(`Angemeldet: ${e.title}`, `Entered: ${e.title}`)) }, T("Anmelden", "Enter")) : null, e.mode > 1 && !open && !sc.club ? kit.button(L("Team ansehen", "Open the team"), { key: "rp/cup/team", onClick: () => road.go({ tab: "team" }) }) : null)
      );
    }
    parts.push(
      h("div", { class: "rp-facts" }, kv(e.kind ? L("Preisgeld für den Sieg", "Prize for the winner") : L("Preisgeld", "Prize money"), e.prize ? money(e.prize) : T("keins", "none")), kv(L("Weg", "Stages"), (e.stages || []).map(X).join(" · ")), e.kind ? kv(L("Es geht um", "At stake"), X((e.kind === "open" && e.mode !== 3 ? STAKE.duel : STAKE[e.kind]) || "")) : null),
      e.access && !e.access.allowed && !m ? null : h("div", { class: "rp-acts" }, kit.button(L("Zum Turnier-Discord", "Go to Tournament Discord"), { icon: road.svgSpan(road.ICO.chat), key: "rp/cup/server", onClick: () => cupServer(e, m, sc) }))
    );
    return h("section", { class: "rp-card grow detail" }, scroller("cup-" + e.id, "", parts));
  }
  /** the cup's own server; you join it on the way when you are not on it yet */
  async function cupServer(e, m, sc) {
    const server = e.official ? "rlcs" : e.name;
    if (!e.official && !(sc.servers || []).includes(e.name)) {
      const res = await act("discord", { type: "joinServer", name: e.name, eventId: e.id });
      if (!res || res.ok === false) return;
    }
    road.go({ tab: "discord", server, channel: m ? "brackets" : e.state?.code === "open" ? "registration" : "announcements" });
  }
  const STAKE = { open: L("Punkte für Major und Weltmeisterschaft", "Points for the Major and the World Championship"), duel: L("Der Platz deiner Region bei der Weltmeisterschaft", "Your region's place at the World Championship"), lcq: L("Der letzte Platz bei der Weltmeisterschaft", "The last place at the World Championship"), major: L("Punkte für die Weltmeisterschaft", "Points for the World Championship"), qualifier: L("Ein Platz im EWC-Finale", "A place in the EWC finals"), worlds: L("Der Weltmeistertitel", "The world title"), ewc: L("Der EWC-Titel", "The EWC title") };

  const KINDNAME = (x) => (x.kind === "major" ? T(`Major ${x.split}`, `Major ${x.split}`) : x.kind === "ewc" ? T("EWC-Finale", "EWC finals") : T(`Weltmeisterschaft ${x.mode}v${x.mode}`, `World Championship ${x.mode}v${x.mode}`));
  const RULE = {
    major: L("Es zählen nur die drei Opens dieses Splits. Jede Region hat feste Plätze, zusammen 16.", "Only this split's three Opens count. Every region has its fixed places, 16 in all."),
    worlds3: L("Es zählen alle sechs Opens und beide Majors. 16 Teams kommen über die Punkte, vier über die Last Chance Qualifiers.", "All six Opens and both Majors count. 16 teams get in on points, four through the Last Chance Qualifiers."),
    worlds: L("Nur der Sieger des Opens ist dabei, und nur aus EU, NA, SAM und MENA.", "Only the winner of the Open is in, and only from EU, NA, SAM and MENA."),
    ewc: L("Es zählen die EWC-Qualifikationen, getrennt von der RLCS. Die besten 16 sind dabei.", "The EWC qualifiers count, apart from the RLCS. The best 16 are in."),
  };

  function rlcs(sc, b) {
    const seasons = [...new Set(b.tables.map((x) => x.season))];
    if (!seasons.includes(cup.season)) cup.season = b.season;
    const tables = b.tables.filter((x) => x.season === cup.season);
    const tab = tables.find((x) => x.id === cup.table) || tables.find((x) => x.id === b.race?.id) || tables[0];
    const regions = [...new Set(tab.rows.map((x) => x.region))];
    if (cup.region && !regions.includes(cup.region)) cup.region = "";
    const rows = tab.rows.filter((x) => (cup.region ? x.region === cup.region : x.how || x.me || x.place <= 24));
    const line = rows.reduce((n, x, i) => (x.how ? i : n), -1);
    const short = (title) => (/^EWC/.test(title) ? "EWC " : "") + title.replace(/Finals$/, T("Finale", "finals")).replace(/(?<!Chance )Qualifier/, T("Quali", "qualifier")).replace(/World Championship/, T("WM", "Worlds")).replace(/Last Chance Qualifier/, "LCQ").replace(/^RLCS S\d+ · |^EWC S\d+ · /, "").replace(/^\dv\d (?=EU|NA|SAM|MENA|APAC|OCE|SSA|Major)/, "").replace(/ · Split \d/, "").replace(/^(EU|NA|SAM|MENA|APAC|OCE|SSA) /, "");
    return h(
      "div",
      { class: "rp-rlcs" },
      h("section", { class: "rp-path", "aria-label": T("Weg der Saison", "The season's path") }, b.path.map((x) => h("div", { class: ["rp-step", x.done && "done", !x.done && x.days <= 14 && x.days >= -7 && "near", x.tier === "S" && "major"] }, h("i"), h("b", null, short(x.title)), h("small", null, x.done ? (x.done.me ? (x.own ? `Top ${x.done.me}` : `Top ${x.done.me}, ${pts(x.done.points)}`) : T("ohne dich", "without you")) : fmtDay(x.start))))),
      h(
        "div",
        { class: "rp-two side" },
        h(
          "section",
          { class: "rp-card grow" },
          h("div", { class: "rp-card-h" },
            kit.select({ value: tab.id, key: "rp/rlcs/table", options: tables.map((x) => ({ value: x.id, label: KINDNAME(x) })), onChange: (id) => ((cup.table = id), (cup.region = ""), refresh()) }),
            h("div", { class: "rp-card-r" }, seasons.length > 1 ? kit.select({ value: String(cup.season), key: "rp/rlcs/season", options: seasons.map((s) => ({ value: String(s), label: T(`Saison ${s}`, `Season ${s}`) })), onChange: (s) => ((cup.season = Number(s)), refresh()) }) : h("small", null, T(`Saison ${cup.season}`, `Season ${cup.season}`)),
              regions.length > 1 ? kit.select({ value: cup.region, key: "rp/rlcs/region", options: [{ value: "", label: T("Alle Regionen", "All regions") }, ...regions.map((x) => ({ value: x, label: x }))], onChange: (x) => ((cup.region = x), refresh()) }) : null)),
          h("div", { class: "rp-tr th rlcs" }, h("span", null, "#"), h("span", null, T("Team", "Team")), h("span", null, T("Region", "Region")), h("span", null, T("Aus", "From")), h("span", null, T("Punkte", "Points")), h("span", null, T("Stand", "Status"))),
          rows.length
            ? scroller("rlcs-" + tab.id, "", rows.map((x, i) => h("div", { class: ["rp-tr rlcs", x.me && "me", i === line && "line"] }, h("b", { class: "num" }, String(cup.region ? x.regionPlace : x.place)), h("b", { class: "rp-cut" }, x.name), h("span", null, x.region), h("span", { class: "num dim" }, x.parts.map((p) => p.points).join(" + ")), h("b", { class: "num" }, fmtNum(x.points)), h("span", { class: x.how ? "up" : "dim" }, x.how ? howOf(x.how, tab.final) : T("nicht dabei", "not in")))))
            : empty(L("Hier hat noch niemand Punkte. Die Tabelle füllt sich mit dem ersten Turnier.", "Nobody has points here yet. The table fills with the first event."))
        ),
        h(
          "section",
          { class: "rp-card" },
          h("div", { class: "rp-card-h" }, h("h3", null, KINDNAME(tab))),
          note(tab.kind === "worlds" && tab.mode === 3 ? RULE.worlds3 : RULE[tab.kind]),
          kv(L("Dein Stand", "Your place"), tab.me ? place(tab.me.regionPlace) + ` (${tab.me.region})` : T("noch ohne Punkte", "no points yet")),
          tab.me ? kv(L("Deine Punkte", "Your points"), fmtNum(tab.me.points), "gold") : null,
          tab.line != null ? kv(L("Grenze", "Line"), tab.gap == null ? fmtNum(tab.line) : tab.gap >= 0 ? T(`${tab.gap} darüber`, `${tab.gap} above`) : T(`${-tab.gap} fehlen`, `${-tab.gap} short`)) : null,
          tab.rule.size === 16 && tab.kind === "ewc" ? null : h("div", { class: "rp-list" }, h("h4", null, T("Plätze je Region", "Places per region")), h("div", { class: "rp-points" }, Object.entries(tab.rule.slots).filter(([, n]) => n).map(([reg, n]) => h("div", { class: reg === sc.region ? "gold" : "" }, h("small", null, reg), h("b", { class: "num" }, String(n)))), tab.rule.lcq ? h("div", null, h("small", null, "LCQ"), h("b", { class: "num" }, String(tab.rule.lcq))) : null)),
          h("div", { class: "rp-list" }, h("h4", null, T("Daraus wird gezählt", "What counts")), tab.sources.map((s) => {
            const mine = tab.me?.parts.find((p) => p.title === s.title);
            const run = mine && tab.me.key === "user" && b.runs.find((x) => x.title === s.title);
            return h(run ? "button" : "div", { class: "rp-line two", ...(run ? { "data-focus-key": "rp/rlcs/src/" + s.title, onclick: () => road.run(run.id) } : {}) }, h("span", null, short(s.title)), h("b", { class: "num" }, mine ? `Top ${mine.place}, ${pts(mine.points)}` : s.done ? T("ohne dich", "without you") : fmtDay(s.start)));
          })),
          tab.kind === "worlds" && tab.mode !== 3 ? null : h("div", { class: "rp-list" }, h("h4", null, tab.kind === "worlds" ? T("Punkte je Platz, Major 2", "Points per place, Major 2") : T("Punkte je Platz im Open", "Points per place in an Open")), h("div", { class: "rp-points" }, b.points[tab.kind === "worlds" ? "major2" : tab.split === 2 ? "open2" : "open1"].map(([p, n]) => h("div", null, h("small", null, p === 1 ? T("Sieg", "Win") : `Top ${p}`), h("b", { class: "num" }, String(n))))))
        )
      )
    );
  }

  function archive(b) {
    return h(
      "section",
      { class: "rp-card grow" },
      h("div", { class: "rp-card-h" }, h("h3", null, T("Gespielte Cups", "Played cups")), h("div", { class: "rp-card-r" }, h("small", null, T(`${b.runs.length} Cups, ${b.runs.filter((x) => x.won).length} gewonnen`, `${b.runs.length} cups, ${b.runs.filter((x) => x.won).length} won`)))),
      b.runs.length
        ? scroller("runs", "", b.runs.map((x) => h("button", { class: "rp-tr runs", "data-focus-key": "rp/run/" + x.id, onclick: () => road.run(x.id) }, h("span", { class: "num dim" }, fmtDateShort(x.date)), h("b", { class: "rp-cut" }, x.title), h("span", { class: "rp-cut dim" }, x.team || x.roster.join(", ")), h("b", { class: x.won ? "gold" : "" }, x.won ? T("Gewonnen", "Won") : x.place ? `Top ${x.place}` : X(x.stage)), h("span", { class: "num" }, x.points != null ? pts(x.points) : ""), h("span", { class: "num" }, x.money ? money(x.money) : ""))))
        : empty(L("Du hast noch keinen Cup zu Ende gespielt.", "You have not finished a cup yet."), kit.button(L("Cups ansehen", "Look at the cups"), { small: true, key: "rp/runs/to", onClick: () => ((road.pageView.cups = "cups"), refresh()) }))
    );
  }

  function renderCups(el, api) {
    const v = road.view, sc = v.scene, b = sc.board;
    const p = pills("cups", [{ id: "cups", title: L("Cups", "Cups"), badge: b.mine.filter((x) => x.due).length || undefined }, { id: "rlcs", title: "RLCS" }, { id: "archive", title: L("Archiv", "Archive") }]);
    const due = b.mine.find((x) => x.due);
    api.head({ sub: due ? T(`${due.title}: heute ist Spieltag.`, `${due.title}: today is match day.`) : b.mine[0] ? T(`Als Nächstes: ${b.mine[0].title}, ${inDays(b.mine[0].days)}.`, `Next up: ${b.mine[0].title}, ${inDays(b.mine[0].days)}.`) : T("Du bist gerade für nichts angemeldet.", "You are not entered in anything right now."), center: p.el });
    let body;
    if (p.value === "rlcs") body = rlcs(sc, b);
    else if (p.value === "archive") body = archive(b);
    else {
      const [rows, list] = cupList(sc, b);
      body = h("div", { class: "rp-two cups" }, list, cupDetail(rows.find((e) => e.id === cup.open), sc, b));
    }
    el.append(h("div", { class: "rp-page fill" }, body));
  }

  // ------------------------------------------------------------------ Team

  let picked = null;
  let nameDraft = null;
  const TREND = { peaking: L("in Form", "in form"), steady: L("stabil", "steady"), cold: L("ausser Form", "out of form") };
  const COMMIT = { locked: L("will bleiben", "wants to stay"), testing: L("wartet Ergebnisse ab", "waits for results"), wandering: L("schaut sich um", "is looking around") };

  function mateCard(m, sc) {
    const me = !m;
    const name = me ? sc.name : m.name;
    const mmr = me ? sc.mmr2 || sc.mmr : m.mmr2 || road.memberOf(m.name)?.mmr2;
    const friend = me ? null : road.duoMate(m);
    return h(
      "button",
      { class: ["rp-mate", picked === name && "on"], "data-focus-key": "rp/mate/" + name, "aria-pressed": String(picked === name), onclick: () => ((picked = name), refresh()) },
      avatarEl(me ? { name, status: "Online" } : road.memberOf(name) || { name }, 64, me),
      h("div", null, h("b", null, name), h("span", null, friend ? [friend.dot, friend.state] : me ? X(sc.board.today.role) : `${X(m.role)}${m.captain ? T(", Kapitän", ", captain") : ""}`), mmr ? h("small", { class: "num" }, `2v2 ${rankLabelOfMmr(mmr)} · ${fmtNum(mmr)}`) : null),
      me || friend ? null : h("div", { class: "rp-mate-s" }, h("small", null, T(`Vertrauen ${m.trust}`, `Trust ${m.trust}`)), bar(m.trust / 100))
    );
  }

  function mateDetail(m, sc, b) {
    if (!m) {
      const own = [...(sc.six?.history || []).map((g) => ({ date: g.date, kind: `6Mans · ${T(`Rang ${g.rank}`, `Rank ${g.rank}`)}`, result: g.score, unit: "pts", delta: g.delta })), ...b.runs.map((x) => ({ date: x.date, kind: x.title, result: null, unit: "cup", delta: null, good: x.won ? 1 : -1, place: x.place, stage: x.stage }))].sort((x, y) => (x.date < y.date ? 1 : -1));
      return card(
        sc.name, T("du", "you"),
        h("div", { class: "rp-ratings" }, [1, 2, 3].map((mode) => h("div", null, h("small", null, `${mode}v${mode}`), sc["mmr" + mode] ? h("img", { src: rankIconUrlForMmr(sc["mmr" + mode], mode), alt: "" }) : null, h("b", { class: "num" }, fmtNum(sc["mmr" + mode] || null)), h("span", null, sc["mmr" + mode] ? rankLabelOfMmr(sc["mmr" + mode], mode) : T("Ohne Rang", "Unranked"))))),
        h("div", { class: "rp-list" }, h("h4", null, T("Deine letzten Spiele", "Your recent games")), road.sessionRows(own, 6))
      );
    }
    if (road.friendOf(m.name)) return road.duoDetail(m);
    const f = { ...road.memberOf(m.name), mmr1: m.mmr1, mmr2: m.mmr2, mmr3: m.mmr3 };
    return card(
      m.name, [X(TREND[m.trend] || TREND.steady), m.commitment ? X(COMMIT[m.commitment]) : null].filter(Boolean).join(" · "),
      h("p", { class: "rp-say" }, T(`${X(m.role)}, spielt am liebsten ${X(m.slot).toLowerCase()}s. Ziel: ${X(m.goal)}.`, `${X(m.role)}, prefers the ${X(m.slot).toLowerCase()}. Goal: ${X(m.goal)}.`), m.club ? T(` Unter Vertrag bei ${m.club}.`, ` Under contract with ${m.club}.`) : ""),
      h("div", { class: "rp-ratings" }, [1, 2, 3].map((mode) => h("div", null, h("small", null, `${mode}v${mode}`), f["mmr" + mode] ? h("img", { src: rankIconUrlForMmr(f["mmr" + mode], mode), alt: "" }) : null, h("b", { class: "num" }, fmtNum(f["mmr" + mode])), h("span", null, f["mmr" + mode] ? rankLabelOfMmr(f["mmr" + mode], mode) : "")))),
      m.plans ? h("p", { class: "rp-quote" }, `“${m.plans}”`) : null,
      h("div", { class: "rp-list" }, h("h4", null, T("Letzte Spiele", "Recent games")), road.sessionRows(m.sessions, 5)),
      m.releases.length ? h("div", { class: "rp-list" }, h("h4", null, T(`Freigaben von ${m.club}`, `Releases by ${m.club}`)), m.releases.map((x) => h("div", { class: "rp-line two" }, h("span", null, `${x.title}, ${fmtDay(x.start)}`), x.given ? h("b", { class: "up" }, T("erteilt", "given")) : offerButton({ ...x.ask, label: L("Anfragen", "Ask") }, "rp/release/" + x.id)))) : null,
      h("div", { class: "rp-acts" },
        kit.button(L("Schreiben", "Message"), { kind: "gold", small: true, key: "rp/mate/dm", onClick: () => road.go({ tab: "discord", server: "dm", dm: m.name }) }),
        m.actions.map((a) => offerButton(a, "rp/mate/" + a.payload.type)),
        b.club ? null : kit.button(L("Nach Plänen fragen", "Ask about plans"), { small: true, key: "rp/mate/plans", onClick: () => act("discord", { type: "askPlans", name: m.name }) }),
        b.club ? null : kit.button(L("Aus dem Team nehmen", "Remove from the team"), { kind: "danger", small: true, key: "rp/mate/remove", onClick: async () => { if (await kit.confirm({ title: T(`${m.name} aus dem Team nehmen?`, `Remove ${m.name} from the team?`), text: T("Laufende Anmeldungen brauchen danach eine neue Aufstellung. Mit zwei neuen Leuten beginnen auch die RLCS-Punkte von vorn.", "Open entries then need a new line-up. With two new players the RLCS points start again as well."), yes: T("Entfernen", "Remove"), danger: true })) { picked = null; await act("discord", { type: "removeStack", name: m.name }); } } })
      )
    );
  }

  function rename() {
    const sc = road.scene();
    nameDraft = sc.teamName || "";
    const save = async () => {
      const name = String(nameDraft || "").trim();
      if (!name) return false;
      await act("discord", { type: "renameStack", name, rebrand: Boolean(sc.pendingRebrand) }, L("Der Name steht.", "The name is set."));
      return true;
    };
    ctx.ui.overlay({
      kind: "popup", kicker: X(L("Team", "Team")), title: X(L("Wie heisst euer Team?", "What is your team called?")), className: "rp-ov",
      render: (body, o) => body.append(kit.input({ value: nameDraft, maxLength: 24, key: "rp/name", onInput: (x) => (nameDraft = x), onChange: (x) => (nameDraft = x) }), h("div", { class: "rp-acts" }, (sc.stackSuggestions || []).map((x) => kit.button(x, { small: true, key: "rp/name/" + x, onClick: () => ((nameDraft = x), o.update()) })))),
      buttons: [{ label: L("Abbrechen", "Cancel"), kind: "ghost" }, { label: L("Speichern", "Save"), kind: "gold", onClick: save }],
    });
  }

  function teamView(sc, b) {
    const tm = b.team;
    const names = [sc.name, ...tm.mates.map((m) => m.name)];
    if (!names.includes(picked)) picked = tm.mates[0]?.name || sc.name;
    const open = Math.max(0, 3 - tm.size);
    const ch = tm.charter;
    return h(
      "div",
      { class: "rp-two side" },
      h(
        "div",
        { class: "rp-col" },
        h("div", { class: "rp-mates" }, mateCard(null, sc), tm.mates.map((m) => mateCard(m, sc)), Array.from({ length: open }, (_, i) => h("button", { class: "rp-mate free", "data-focus-key": "rp/mate/free" + i, onclick: () => ((road.pageView.team = "market"), refresh()) }, h("b", null, T("Freier Platz", "Open place")), h("span", null, T("Spieler suchen", "Find a player"))))),
        mateDetail(tm.mates.find((m) => m.name === picked), sc, b)
      ),
      h(
        "div",
        { class: "rp-col" },
        card(
          L("Eure Abmachung", "Your agreement"), ch.deadline ? T(`bis ${fmtDay(ch.deadline)}`, `until ${fmtDay(ch.deadline)}`) : null,
          kv(L("Preisgeld", "Prize money"), X(ch.label)),
          kv(L("Trainings", "Practices"), T(`${ch.done} von ${ch.sessions} diese Woche`, `${ch.done} of ${ch.sessions} this week`)),
          kv(L("Teamchemie", "Team chemistry"), `${tm.chem} / 100`), bar(tm.chem / 100),
          kv(L("Kapitän", "Captain"), tm.captain),
          tm.reserve ? kv(L("Ersatz", "Reserve"), tm.reserve) : null,
          tm.bringIn ? h("div", { class: "rp-acts" }, offerButton(tm.bringIn, "rp/team/reserve")) : null,
          kv(L("RLCS-Status", "RLCS status"), tm.official ? T("offizielles Team", "official team") : T("noch nicht offiziell", "not official yet")),
          tm.mates.length === 2 ? h("div", { class: "rp-acts" }, ch.actions.map((a) => offerButton(a, "rp/charter/" + a.payload.type))) : note(L("Eine feste Abmachung trefft ihr, sobald ihr zu dritt seid.", "You settle a fixed agreement once you are three."))
        ),
        tm.leaving ? card(L("Abschied", "Leaving"), null, note(L(`${tm.leaving.name} geht am ${fmtDay(tm.leaving.date)} zu ${tm.leaving.to}.`, `${tm.leaving.name} leaves for ${tm.leaving.to} on ${fmtDay(tm.leaving.date)}.`))) : null,
        tm.poach ? card(L("Abwerbung", "Transfer interest"), inDays(road.daysTo(tm.poach.until)), note(L(`${tm.poach.by} will ${tm.poach.name}.`, `${tm.poach.by} want ${tm.poach.name}.`)), h("div", { class: "rp-acts" }, kit.button(L("Antworten", "Answer"), { small: true, kind: "gold", key: "rp/poach", onClick: () => road.go({ tab: "discord", server: "dm", dm: tm.poach.name }) }), tm.poach.delay ? offerButton({ ...tm.poach.delay, label: L("Erst die laufenden Cups", "Finish the running cups first") }, "rp/poach/delay") : null)) : null
      )
    );
  }

  function marketView(b) {
    const m = b.market, r = m.review;
    const last = (x) => (x === "W" ? h("b", { class: "up" }, T("Sieg", "Win")) : h("b", { class: "down" }, T("Niederlage", "Loss")));
    return h(
      "div",
      { class: "rp-two side" },
      h(
        "section",
        { class: "rp-card grow" },
        h("div", { class: "rp-card-h" }, h("h3", null, T("Wer Zeit hat", "Who is available")), h("div", { class: "rp-card-r" }, h("small", null, m.listing ? T(`Gesucht: ${X(m.listing.role)}, bis ${fmtDay(m.listing.until)}`, `Looking for: ${X(m.listing.role)}, until ${fmtDay(m.listing.until)}`) : ""))),
        m.people.length
          ? scroller("market", "", m.people.map((p) => h("div", { class: "rp-cand" }, avatarEl(road.memberOf(p.name) || { name: p.name }, 44), h("div", null, nameBtn(p.name, "market"), h("small", null, `${X(p.role)} · ${X(p.slot)} · ${X(p.goal)}`)), h("span", { class: "num" }, `${rankLabelOfMmr(p.mmr2)} · ${fmtNum(p.mmr2)}`), h("div", { class: "rp-fit" }, h("span", { class: p.sameSlot ? "up" : "dim" }, p.sameSlot ? T("passende Zeiten", "same hours") : T("andere Zeiten", "other hours")), h("span", { class: p.newRole ? "up" : "dim" }, p.newRole ? T("neue Rolle", "a new role") : T("Rolle doppelt", "role taken"))), kit.button(p.blocked ? L(`Abgelehnt, ab ${fmtDay(p.blocked)}`, `Declined, ask again ${fmtDay(p.blocked)}`) : L("Spieler anschreiben", "DM player"), { small: true, disabled: Boolean(p.blocked || (m.tryout && m.tryout.name !== p.name)), key: "rp/market/" + p.name, onClick: () => road.recruit(p.name) }))))
          : empty(m.listing ? L("Noch hat sich niemand gemeldet. Neue Spieler kommen mit den nächsten Tagen.", "Nobody has answered yet. New players turn up over the next days.") : L("Schreib aus, welche Rolle euch fehlt. Dann melden sich Spieler.", "Say which role you are missing. Then players answer."))
      ),
      h(
        "div",
        { class: "rp-col" },
        m.tryout ? road.tryoutCard(m.tryout, "market") : null,
        r
          ? card(
              T(`Test mit ${r.name}`, `Trying out ${r.name}`), T(`bis ${fmtDay(r.until)}`, `until ${fmtDay(r.until)}`),
              note(L(`${X(r.role)}, ${X(r.slot)}. Ziel: ${X(r.goal)}.`, `${X(r.role)}, ${X(r.slot)}. Goal: ${X(r.goal)}.`)),
              r.steps.map((s, i) => kv(s, r.results[i] ? last(r.results[i]) : i === r.results.length && !r.answer ? T("als Nächstes", "next") : "–")),
              r.answer ? h("p", { class: ["rp-say", r.answer === "Interested" ? "ok" : "bad"] }, h("b", null, r.answer === "Interested" ? T("Zusage. ", "Yes. ") : T("Absage. ", "No. ")), r.why ? X(r.why) : "") : null,
              h("div", { class: "rp-acts" }, r.actions.map((a) => offerButton(a, "rp/review/" + a.payload.type)))
            )
          : null,
        card(L("Eure Suche", "Your search"), null, h("h4", null, T("Welche Rolle fehlt euch?", "Which role are you missing?")), h("div", { class: "rp-acts" }, m.roles.map((x) => offerButton({ ...x, main: x.on }, "rp/list/" + x.id))), h("h4", null, T("Wann trainiert ihr?", "When do you practise?")), h("div", { class: "rp-acts" }, m.slots.map((x) => offerButton({ ...x, main: x.id === m.slot }, "rp/slot/" + x.id))), note(L("Eine Anzeige steht sieben Tage. Drei verschiedene Rollen spielen besser zusammen.", "A listing stands for seven days. Three different roles play better together.")))
      )
    );
  }

  function clubView(sc, b) {
    const c = b.club;
    return h(
      "div",
      { class: "rp-two side" },
      h(
        "section",
        { class: "rp-card grow" },
        h("div", { class: "rp-card-h" }, h("h3", null, T("Kader", "Squad"))),
        scroller("squad", "", c.mates.map((m) => h("button", { class: "rp-tr squad", "data-focus-key": "rp/squad/" + m.id, onclick: () => road.player(m.name) }, avatarEl(road.memberOf(m.name) || { name: m.name, playerId: m.id }, 40), h("b", null, m.name), h("span", { class: "dim" }, m.starts ? T("Stammspieler", "Starter") : T("Reserve", "Reserve")), h("b", { class: "num" }, String(m.ovr)))))
      ),
      h(
        "div",
        { class: "rp-col" },
        card(
          L("Was der Coach sagt", "What the coach says"), c.asked ? fmtDay(c.asked) : null,
          h("p", { class: "rp-say" }, X(c.why)),
          kv(L("Deine Rolle", "Your role"), X(c.role)),
          kv(L("Vertrauen des Coachs", "Coach's confidence"), `${c.form} / 100${c.change ? ` (${signed(c.change)})` : ""}`), bar(c.form / 100, c.form < 40 ? "bad" : ""),
          note(c.how),
          c.last ? kv(L("Letzter Cup", "Last cup"), `${c.last.title}: ${/^\d+$/.test(c.last.place) ? "Top " + c.last.place : X(c.last.place)}`) : null,
          c.appearances ? kv(L("Zugesagte Einsätze", "Promised appearances"), T(`${c.appearances.count} von ${c.appearances.of}, bis ${fmtDay(c.appearances.deadline)}`, `${c.appearances.count} of ${c.appearances.of}, until ${fmtDay(c.appearances.deadline)}`)) : null,
          c.openToMove ? note(L("Die Zusage wurde nicht gehalten. Du bist offen für einen Wechsel.", "The promise was not kept. You are open to a move.")) : null,
          c.ask ? h("div", { class: "rp-acts" }, offerButton({ ...c.ask, label: L("Zwei Einsätze verlangen", "Ask for two appearances"), hint: L("Der Coach hat 14 Tage. Hält er es nicht, darfst du dich umsehen.", "The coach has 14 days. If not kept, you may look around.") }, "rp/club/minutes")) : null
        ),
        todayCard(b, true)
      )
    );
  }

  function formerView(b) {
    const list = b.team.former;
    return h("section", { class: "rp-card grow" }, h("div", { class: "rp-card-h" }, h("h3", null, T("Mit wem du angefangen hast", "Who you started with"))), list.length ? list.map((p) => h("div", { class: "rp-cand" }, avatarEl(road.memberOf(p.name) || { name: p.name }, 44), h("div", null, nameBtn(p.name, "former"), h("small", null, p.club || T("Ohne Verein", "Free agent"))), h("span", { class: "num" }, T(`${p.played} Serien zusammen`, `${p.played} series together`)), p.thank ? offerButton({ ...p.thank, label: L("Danke sagen", "Say thanks") }, "rp/thank/" + p.name) : h("small", { class: "dim" }, T("Du hast dich bedankt", "You said thanks")))) : empty(L("Hier stehen später deine alten Mitspieler.", "Your old teammates will be listed here.")));
  }

  function renderTeam(el, api) {
    const sc = road.scene(), b = sc.board;
    const items = [{ id: "team", title: b.club ? L("Verein", "Club") : L("Team", "Team") }];
    if (b.market) items.push({ id: "market", title: L("Spieler suchen", "Find players"), badge: b.market.review?.answer ? 1 : undefined });
    if (b.team.former.length) items.push({ id: "former", title: L("Alte Mitspieler", "Old teammates") });
    const p = pills("team", items);
    const sub = b.club ? T(`${b.club.name}, ${X(b.club.role)}`, `${b.club.name}, ${X(b.club.role)}`) : [sc.teamName || T("Noch ohne Namen", "No name yet"), T(`${b.team.size} von 3 Spielern`, `${b.team.size} of 3 players`), X(sc.prestige?.label)].filter(Boolean).join(" · ");
    api.head({ sub, center: items.length > 1 ? p.el : null, action: !b.club && b.team.mates.length ? kit.button(sc.pendingRebrand ? L("Neuer Name", "New name") : L("Team benennen", "Name the team"), { kind: "secondary", className: "big", key: "rp/team/name", onClick: rename }) : null });
    el.append(h("div", { class: "rp-page fill" }, p.value === "market" ? marketView(b) : p.value === "former" ? formerView(b) : b.club ? clubView(sc, b) : teamView(sc, b)));
  }

  // ------------------------------------------------------------------ Career

  const LEVELS = ["Unknown", "Local Grinder", "Grassroots Name", "Bubble Prospect", "RLCS Contender", "Tier-2 Threat", "Main Event Pro", "Global Elite"];
  function standingView(v, sc, b) {
    const now = sc.standing?.level || 1, peak = sc.standing?.peakLegacy || 1;
    const games = (sc.rankedGamesPlayed || 0) + (sc.six?.totalPlayed || 0) + (sc.cupGames || 0);
    const seen = sc.wikiUnlocked || sc.club;
    return h(
      "div",
      { class: "rp-col" },
      h("section", { class: "rp-path levels", "aria-label": T("Dein Ansehen in der Szene", "Your standing in the scene") }, LEVELS.map((x, i) => h("div", { class: ["rp-step", i + 1 < now && "done", i + 1 === now && "near"] }, h("i"), h("b", null, X(x)), h("small", null, i + 1 === now ? T("hier stehst du", "you are here") : i + 1 === peak && peak > now ? T("dein Höchststand", "your highest") : "")))),
      h(
        "div",
        { class: "rp-three" },
        card(
          L("Deine Werte", "Your ratings"), null,
          h("div", { class: "rp-ratings" }, [1, 2, 3].map((mode) => h("div", null, h("small", null, `${mode}v${mode}`), sc["mmr" + mode] ? h("img", { src: rankIconUrlForMmr(sc["mmr" + mode], mode), alt: "" }) : null, h("b", { class: "num" }, fmtNum(sc["mmr" + mode] || null)), h("span", null, sc["mmr" + mode] ? rankLabelOfMmr(sc["mmr" + mode], mode) : T("Ohne Rang", "Unranked"))))),
          kv(L("Form", "Form"), `${sc.standing?.form || 65} / 100`), kv(L("Bekanntheit", "Buzz"), `${Math.round(sc.standing?.buzz || 0)} / 100`), kv(L("Preisgeld bisher", "Prize money so far"), money(sc.cash)), kv("Liquipedia", sc.wikiUnlocked ? T("eigene Seite", "own page") : T("noch keine Seite", "no page yet"))
        ),
        proCard(sc) || card(
          seen ? L("Dein Rating", "Your rating") : L("Was Scouts schätzen", "What scouts think"), seen ? null : T(`${Math.min(3, games)} von 3 Spielen gesehen`, `${Math.min(3, games)} of 3 games seen`),
          seen ? h("div", { class: "rp-ovr" }, h("b", { class: "num" }, String(sc.officialOvr || v.level || "–")), h("span", null, T("offiziell bewertet", "officially rated"))) : null,
          (sc.scoutEvals || []).length ? sc.scoutEvals.map((x) => h("div", { class: "rp-scout" }, h("div", null, h("b", null, x.club), h("small", null, `${X(x.focus)} · ${X(x.next)}`)), h("b", { class: "num" }, String(x.ovr)))) : seen ? null : [bar(Math.min(3, games) / 3), note(L("Spiel drei Matches in Ranked, 6Mans oder einem Cup. Danach geben die ersten Scouts eine Einschätzung ab.", "Play three matches in Ranked, 6Mans or a cup. Then the first scouts give an estimate."))]
        ),
        card(
          L("Was du Vereinen zeigst", "What you show to clubs"), b.portfolio.length ? T("belegte Auftritte", "proven runs") : null,
          b.portfolio.length
            ? scroller("shows", "shows", b.portfolio.map((x) => h("div", { class: "rp-show" }, h("button", { class: "rp-name", "data-focus-key": "rp/show/" + x.id, onclick: () => road.run(String(x.id).split("/")[0]) }, x.title), h("small", null, `${fmtDay(x.date)} · ${x.place === 1 ? T("Gewonnen", "Won") : `Top ${x.place}`}${x.sent ? T(` · liegt bei Scouts bis ${fmtDay(x.sent)}`, ` · with scouts until ${fmtDay(x.sent)}`) : ""}`), h("div", { class: "rp-acts" }, x.sent ? null : offerButton({ ...x.send, label: L("An Scouts schicken", "Send to scouts") }, "rp/show/send/" + x.id), x.open ? h("small", { class: "dim" }, T("öffentlich", "public")) : offerButton({ ...x.publish, label: L("Veröffentlichen", "Publish") }, "rp/show/pub/" + x.id)))))
            : note(L("Jeder Cup, den du zu Ende spielst, wird hier zu einem Nachweis für Vereine.", "Every cup you finish becomes proof for clubs here."))
        )
      )
    );
  }

  function trialCard(v) {
    if (v.invite) return card(T(`Einladung von ${v.invite.club}`, `Invitation from ${v.invite.club}`), T(`bis ${fmtDay(v.invite.expires)}, ${inDays(road.daysTo(v.invite.expires))}`, `until ${fmtDay(v.invite.expires)}, ${inDays(road.daysTo(v.invite.expires))}`), note(L("Vier Tests, zwei Siege reichen. Eine Absage kostet dich 30 Tage bei diesem Verein.", "Four tests, two wins are enough. Declining costs you 30 days with this club.")), v.invite.evalOvr ? kv(L("Ihre Einschätzung", "Their estimate"), String(v.invite.evalOvr)) : null, v.invite.along?.length ? note(L(`Eingeladen seid ihr zusammen: Einen Vertrag bekommt ihr beide oder keiner.`, `You are invited together: a contract is for both of you or for nobody.`)) : null, road.duoVote("deal:invite:" + v.invite.id), h("div", { class: "rp-acts" }, kit.button(L("Annehmen", "Accept"), { kind: "gold", key: "rp/invite/yes", onClick: () => act("accept") }), kit.button(L("Ablehnen", "Decline"), { small: true, key: "rp/invite/no", onClick: () => act("decline") })));
    if (!v.trial) return null;
    const x = v.trial, step = x.step || 0;
    const STEPS = [L("Mit der ersten Mannschaft", "With the first team"), L("Mit der Rotation", "With the rotation"), L("Unter Druck", "Under pressure"), L("Mit der geplanten Aufstellung", "With the projected line-up")];
    return card(
      T(`Probetraining bei ${x.club}`, `Trial with ${x.club}`), T(`bis ${fmtDay(x.expires)}`, `until ${fmtDay(x.expires)}`),
      STEPS.map((s, i) => kv(s, i < step ? T("gespielt", "played") : i === step ? T("als Nächstes", "next") : "–", i === step ? "gold" : "")),
      kv(L("Siege", "Wins"), T(`${x.wins || 0} von 2 nötigen`, `${x.wins || 0} of 2 needed`)),
      road.duoLine((road.scene().duo?.mates || []).filter((m) => m.inTeam && m.online).map((m) => m.name), "rp/trial/party"),
      road.duoVote("deal:trial:" + x.id),
      h("div", { class: "rp-acts" }, kit.button(L("In Rocket League spielen", "Play in Rocket League"), { kind: "gold", disabled: !x.canPlay, key: "rp/trial/rl", onClick: () => act("play", { how: "rl" }) }), kit.button(L("Test simulieren", "Simulate this test"), { small: true, key: "rp/trial/step", onClick: () => act("play", { how: "sim", step: true }) }), kit.button(L("Alle simulieren", "Simulate them all"), { small: true, key: "rp/trial/all", onClick: () => act("play", { how: "sim" }) }), kit.button(L("Abbrechen", "Walk away"), { kind: "danger", small: true, key: "rp/trial/no", onClick: async () => { if (await kit.confirm({ title: T("Probetraining abbrechen?", "Walk away from the trial?"), text: T(`${x.club} meldet sich danach 30 Tage nicht.`, `${x.club} will stay away for 30 days.`), yes: T("Abbrechen", "Walk away"), danger: true })) act("decline"); } }))
    );
  }

  function offersView(v, b) {
    const list = b.offers, trial = trialCard(v);
    const ROWS = [["kind", L("Was es ist", "What it is")], ["sure", L("Sicher", "Guaranteed")], ["bonus", L("Bonus", "Bonus")], ["role", L("Rolle", "Role")], ["term", L("Laufzeit", "Term")], ["who", L("Wer mitkommt", "Who comes along")], ["duty", L("Bedingung", "Condition")], ["orgless", L("Cups ohne Organisation", "Cups without an organisation")]];
    const cells = `190px repeat(${list.length}, minmax(180px, 1fr))`;
    return h(
      "div",
      { class: "rp-col" },
      trial,
      list.length
        ? h(
            "section",
            { class: "rp-card" },
            h("div", { class: "rp-card-h" }, h("h3", null, T("Deine Angebote im Vergleich", "Your offers side by side"))),
            v.offer ? road.duoVote("deal:offer:" + v.offer.id) : null,
            h(
              "div",
              { class: "rp-offers" },
              h("div", { class: "rp-offer-r head", style: { gridTemplateColumns: cells } }, h("span"), list.map((o) => h("div", null, h("b", null, X(o.name)), h("small", null, o.until ? T(`bis ${fmtDay(o.until)}, ${inDays(road.daysTo(o.until))}`, `until ${fmtDay(o.until)}, ${inDays(road.daysTo(o.until))}`) : T("ohne Frist", "no deadline"))))),
              ROWS.map(([k, label]) => h("div", { class: "rp-offer-r", style: { gridTemplateColumns: cells } }, h("span", null, X(label)), list.map((o) => h("div", null, o[k] ? X(o[k]) : "–")))),
              h("div", { class: "rp-offer-r foot", style: { gridTemplateColumns: cells } }, h("span"), list.map((o) => h("div", { class: "rp-acts" }, o.actions.map((a, i) => offerButton({ ...a, askTitle: L(`${X(o.name)}: unterschreiben?`, `${X(o.name)}: sign?`), askText: o.duty }, `rp/offer/${o.id}/${i}`)))))
            )
          )
        : trial ? null : h("section", { class: "rp-card" }, empty(b.club ? L("Du stehst unter Vertrag. Neue Angebote kommen über den Verein.", "You are under contract. New offers come through the club.") : L("Gerade liegt kein Angebot vor. Vereine achten auf Ranked, 6Mans und vor allem auf Cups.", "There is no offer right now. Clubs watch Ranked, 6Mans and above all cups."), b.club ? null : kit.button(L("Cups ansehen", "Look at the cups"), { small: true, key: "rp/offers/cups", onClick: () => road.go({ tab: "cups" }) })))
    );
  }

  function moneyView(sc, b) {
    const d = b.deals;
    return h(
      "div",
      { class: "rp-two side" },
      h(
        "section",
        { class: "rp-card grow" },
        h("div", { class: "rp-card-h" }, h("h3", null, T("Einnahmen", "Income")), h("div", { class: "rp-card-r" }, h("small", null, T(`gesamt ${money(sc.cash)}`, `${money(sc.cash)} in total`)))),
        d.ledger.length
          ? scroller("ledger", "", d.ledger.map((x, i) => h(x.run ? "button" : "div", { class: "rp-tr money", ...(x.run ? { "data-focus-key": "rp/money/" + i, onclick: () => road.run(x.run) } : {}) }, h("span", { class: "num dim" }, fmtDateShort(x.date)), h("b", { class: "rp-cut" }, X(x.reason)), h("span", { class: "rp-cut dim num" }, x.shares ? x.shares.map((s) => `${s.name} ${money(s.amount)}`).join(", ") : ""), h("b", { class: "num up" }, money(x.amount)))))
          : empty(L("Noch kein Geld verdient. Preisgeld gibt es ab den ersten Plätzen in jedem Cup.", "No money earned yet. Every cup pays its top places."))
      ),
      h(
        "div",
        { class: "rp-col" },
        d.org ? card(d.org.name, d.org.until ? T(`bis ${fmtDay(d.org.until)}`, `until ${fmtDay(d.org.until)}`) : null, kv(L("Ziel", "Goal"), X(d.org.goal)), kv(L("Bonus", "Bonus"), d.org.paid ? T(`${money(d.org.bonus)}, ausgezahlt`, `${money(d.org.bonus)}, paid`) : money(d.org.bonus), d.org.paid ? "up" : "")) : null,
        d.partner ? card(L("Partner", "Partner"), T(`bis ${fmtDay(d.partner.until)}`, `until ${fmtDay(d.partner.until)}`), kv(L("$200 für einen 3v3-Cup", "$200 for one 3v3 cup"), d.partner.paid ? T("ausgezahlt", "paid") : T("noch offen", "still open"), d.partner.paid ? "up" : "")) : null,
        !d.org && !d.partner ? card(L("Verträge", "Contracts"), null, note(b.club ? L(`Du stehst bei ${b.club.name} unter Vertrag. Dein Gehalt steht auf den Geldseiten des Spiels.`, `You are under contract with ${b.club.name}. Your wage is on the game's own money pages.`) : L("Du hast keinen laufenden Vertrag mit einer Organisation oder einem Partner.", "You have no running contract with an organisation or a partner."))) : null
      )
    );
  }

  function storyView(b) {
    const c = b.chronicle;
    return h(
      "div",
      { class: "rp-two side" },
      h("section", { class: "rp-card grow" }, h("div", { class: "rp-card-h" }, h("h3", null, T("Verlauf", "Timeline"))), c.log.length ? scroller("log", "", c.log.map((x, i) => h(x.run ? "button" : "div", { class: "rp-log", ...(x.run ? { "data-focus-key": "rp/log/" + i, onclick: () => road.run(x.run) } : {}) }, h("span", { class: "num dim" }, fmtDay(x.date)), h("span", null, X(x.text)), x.run ? ctx.icon("chevron", 14) : null))) : empty(L("Deine Geschichte beginnt mit dem ersten Tag.", "Your story starts with the first day."))),
      h(
        "div",
        { class: "rp-col" },
        c.rumor ? card(L("Ein Gerücht über dich", "A rumour about you"), T(`bis ${fmtDay(c.rumor.until)}`, `until ${fmtDay(c.rumor.until)}`), h("p", { class: "rp-say" }, X(c.rumor.text)), h("div", { class: "rp-acts" }, c.rumor.actions.map((a) => offerButton(a, "rp/rumor/" + a.payload.type)))) : null,
        card(L("Rivalen", "Rivals"), null, b.rivals.length ? b.rivals.map((x) => h("button", { class: "rp-line two", "data-focus-key": "rp/rival/" + x.name, onclick: () => road.rival(x.name) }, h("b", null, x.name), h("span", { class: "num" }, T(`${x.w} Siege, ${x.l} Niederlagen`, `${x.w} won, ${x.l} lost`)))) : note(L("Wer dir zweimal in Cups begegnet, wird hier zum Rivalen.", "Whoever you meet twice in cups becomes a rival here."))),
        card(L("Frühere Splits", "Earlier splits"), null, c.past.length ? c.past.map((x) => h("div", { class: "rp-list" }, h("h4", null, T(`Saison ${x.season}, Split ${x.split}`, `Season ${x.season}, split ${x.split}`)), x.items.map((m, i) => moment(m, `rp/past/${x.season}/${x.split}/${i}`)))) : note(L("Am Ende eines Splits bleiben hier seine drei stärksten Momente.", "At the end of a split its three strongest moments stay here.")))
      )
    );
  }

  function renderCareer(el, api) {
    const v = road.view, sc = v.scene, b = sc.board;
    const waiting = (v.invite ? 1 : 0) + (v.trial ? 1 : 0) + (v.offer ? 1 : 0) + (sc.orgPickupOffers || []).length;
    const p = pills("career", [{ id: "standing", title: L("Ansehen", "Standing") }, { id: "offers", title: L("Angebote", "Offers"), badge: waiting || undefined }, { id: "money", title: L("Geld", "Money") }, { id: "story", title: L("Geschichte", "Story") }]);
    api.head({ sub: [sc.name, T(`${sc.age} Jahre`, `aged ${sc.age}`), `${sc.region}${sc.subRegion && sc.subRegion !== sc.region ? ` (${sc.subRegion})` : ""}`, X(sc.standingInfo?.label)].join(" · "), center: p.el });
    el.append(h("div", { class: ["rp-page", p.value !== "offers" && p.value !== "standing" && "fill"] }, p.value === "offers" ? offersView(v, b) : p.value === "money" ? moneyView(sc, b) : p.value === "story" ? storyView(b) : standingView(v, sc, b)));
  }

  // ------------------------------------------------------------------ the road is done

  const GOAL = {
    club: [L("Vertrag bei einem starken Verein", "A contract with a strong club"), (g) => (g.have ? T(`Platz ${g.have} der Region, nötig Top ${g.need}`, `Place ${g.have} in the region, top ${g.need} needed`) : T("kein Verein", "no club"))],
    rating: [L("Wertung und MMR eines Profis", "The rating and MMR of a pro"), (g) => `${g.have} / ${g.need} OVR · ${fmtNum(g.mmr)} / ${fmtNum(g.needMmr)} MMR`],
    result: [L("Ein Ergebnis gegen Profis", "A result against pros"), (g) => (g.have ? `Top ${g.have}` : T(`Top ${g.need} in der RLCS oder ein Cup der Stufe B`, `Top ${g.need} in the RLCS or a B-Tier cup`))],
    name: [L("Ein Name in der Szene", "A name in the scene"), (g) => X(LEVELS[g.have - 1])],
  };
  /** what is still missing on the way to a pro; only with a contract, before that it would say nothing */
  function proCard(sc) {
    const p = sc.pro;
    if (p?.done) return card(L("Road to Pro abgeschlossen", "Road to Pro complete"), fmtDateShort(p.done.date), note(L(`Nach ${fmtNum(p.done.days)} Tagen, bei ${p.done.club}.`, `After ${fmtNum(p.done.days)} days, at ${p.done.club}.`)), h("div", { class: "rp-acts" }, kit.button(L("Dein Weg", "Your road"), { small: true, key: "rp/pro/again", onClick: () => proScreen() })));
    if (!p?.goals) return null;
    return card(L("Bis zum Profi", "Until you are a pro"), T(`${p.goals.filter((g) => g.met).length} von ${p.goals.length}`, `${p.goals.filter((g) => g.met).length} of ${p.goals.length}`), p.goals.map((g) => h("div", { class: ["rp-goal", g.met && "met"] }, h("i", null, g.met ? "✓" : ""), h("div", null, h("b", null, X(GOAL[g.id][0])), h("small", { class: "num" }, GOAL[g.id][1](g))))));
  }
  let proShown = null;
  /** the one look back at the whole way; `auto`: by itself, once (every redraw asks again), later from the career page */
  function proScreen(auto = false) {
    const x = road.scene()?.pro?.done;
    if (!x || (auto && (x.seen || proShown === x.club + x.date))) return;
    proShown = x.club + x.date;
    if (!x.seen) act("proSeen");
    const big = (n, label) => h("div", null, h("b", { class: "num" }, n), h("small", null, label));
    ctx.ui.overlay({
      kind: "wide", className: "rp-ov rp-pro", kicker: x.club, title: X(L("Road to Pro abgeschlossen!", "Road to Pro Complete!")),
      render: (body) => body.append(h("div", { class: "rp-ov-b" },
        h("p", { class: "rp-pro-lead" }, T(`Vom ersten offenen Cup zum Vertrag bei ${x.club} in ${fmtNum(x.days)} Tagen. Du bist Profi.`, `From the first open cup to a contract with ${x.club} in ${fmtNum(x.days)} days. You are a pro.`)),
        h("div", { class: "rp-pro-n" }, big(fmtNum(x.days), T("Tage", "days")), big(x.startMmr ? `${fmtNum(x.startMmr)} → ${fmtNum(x.mmr)}` : fmtNum(x.mmr), "MMR"), big(String(x.ovr), "OVR"), big(fmtNum(x.cups), T("Cups gewonnen", "cups won")), big(money(x.money), T("verdient", "earned"))),
        x.six ? h("div", { class: "rp-pro-six" }, road.svgSpan(road.sixMansCrestSvg(x.six, 96), "rtp-ms-crest"), h("span", null, T(`Höchster 6Mans-Rang: ${x.six}`, `Highest 6Mans rank: ${x.six}`))) : null,
        x.place ? kv(L("Bestes RLCS-Ergebnis", "Best RLCS result"), x.place === 1 ? T("Gewonnen", "Won") : `Top ${x.place}`) : null,
        x.best ? kv(L("Grösster Sieg", "Biggest win"), x.best) : null,
        x.titles.length ? kv(L("Titel", "Titles"), x.titles.join(", ")) : null,
        x.mates.length ? kv(L("Mitspieler auf dem Weg", "Mates on the way"), x.mates.join(", ")) : null,
        x.rivals.length ? kv(L("Rivalen", "Rivals"), x.rivals.join(", ")) : null)),
      buttons: [{ label: L("Pro-Karriere fortsetzen", "Continue Pro Career"), kind: "gold", onClick: () => true }],
    });
  }

  // ------------------------------------------------------------------ rules of this career

  function rules() {
    const o = ctx.ui.overlay({
      kind: "popup", className: "rp-ov", kicker: "Road to Pro", title: X(L("Regeln dieser Karriere", "Rules of this career")),
      render(body) {
        const sc = road.scene(), p = sc.pacing || {};
        const set = (payload, done) => act("settings", payload, done).then(() => o.update());
        body.append(
          kit.field({ label: L("Tempo", "Pace"), text: X(p.locked ? L("Realistisch: 6 Ranked-Spiele und 3 Serien 6Mans am Tag.", "Realistic: 6 Ranked games and 3 6Mans series a day.") : L("Schnell: mehr Spiele am Tag, 6Mans-Punkte einstellbar.", "Fast: more games a day, 6Mans points adjustable.")), control: p.locked ? kit.button(L("Auf schnell stellen", "Switch to fast"), { small: true, key: "rp/rules/fast", onClick: async () => { if (await kit.confirm({ title: T("Auf schnell stellen?", "Switch to fast?"), text: T("Das lässt sich in dieser Karriere nicht zurückstellen.", "This career cannot be switched back."), yes: T("Umstellen", "Switch") })) set({ type: "unlock" }); } }) : kit.pills({ key: "rp/rules/x", value: String(p.sixMansMultiplier || 1), items: ["1", "1.5", "2", "3"].map((id) => ({ id, title: `${road.isDe() ? id.replace(".", ",") : id}×` })), onSelect: (id) => set({ type: "multipliers", sixMansMultiplier: Number(id) }) }) }),
          kit.field({ label: L("Abwerbungen", "Transfer interest"), text: X(L("Andere Teams dürfen deine Mitspieler ansprechen.", "Other teams may approach your teammates.")), control: kit.toggle({ value: Boolean(sc.poachingEnabled), key: "rp/rules/poach", onChange: () => set({ type: "poaching" }) }) }),
          kit.field({ label: L("Studierend", "Student"), text: X(L("Öffnet Cups für Studierende.", "Opens cups for students.")), control: kit.toggle({ value: Boolean(sc.student), key: "rp/rules/student", onChange: () => set({ type: "student" }) }) }),
          kit.field({ label: L("Teilregion", "Sub-region"), text: X(L("Manche Cups sind nur für eine Teilregion.", "Some cups are for one sub-region only.")), control: kit.select({ value: sc.subRegion, key: "rp/rules/sub", options: (sc.subRegions || []).map((x) => ({ value: x, label: x })), onChange: (value) => set({ type: "subRegion", value }) }) })
        );
      },
      buttons: [{ label: L("Fertig", "Done"), kind: "gold" }],
    });
  }

  Object.assign(road, { renderOverview, renderCups, renderTeam, renderCareer, rules, proScreen });
};
