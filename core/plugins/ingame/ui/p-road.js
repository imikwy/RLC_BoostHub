"use strict";

/**
 * Road to Pro: what is next, 6Mans, the team, the cups with the RLCS tables, and the career so far. The data, the words
 * and every action come from the plugin itself (RLC.road, core/plugins/road-to-pro): a page here never has a rule of its
 * own. Discord is not here: it is an app and keeps its own look (renderer/ingame-skin.js, APP).
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe } = ig;
  const { go, btns, name, who, chip, dial, dialKey } = ig.more;
  const R = () => RLC.road;
  const T = (de, en) => t(L(de, en));
  const X = (x) => R().X(x);
  const num = (n) => R().fmtNum(n);
  const day = (iso) => R().fmtDay(iso);
  const until = (iso) => T(`bis ${day(iso)}`, `until ${day(iso)}`);
  const soon = (iso) => `${day(iso)}, ${R().inDays(R().daysTo(iso))}`;
  const shown = () => !!ig.career() && !!R() && !!R().scene();
  const board = () => R().board();
  const pic = (el, px) => h("span", { class: "rd-pic", style: { "--s": (px || 50) + "px" } }, el);
  const face = (who2, me, px) => pic(R().avatarEl(who2, px || 50, !!me), px);
  const member = (n) => R().memberOf(n) || { name: n };
  const logo = (e, px) => pic(R().tournamentLogoEl(e.logo, px || 50), px);
  const rankImg = (mmr, mode, px) => (mmr ? h("img", { class: "rd-rank", src: R().rankIconUrlForMmr(mmr, mode), alt: "", style: { "--s": (px || 40) + "px" } }) : null);
  const rankOf = (mmr, mode) => (mmr ? R().rankLabelOfMmr(mmr, mode) : T("Ohne Rang", "Unranked"));
  const dash = (s) => String(s || "").replace("-", "–");
  const wonWord = (won) => h("b", { class: won ? "g-up" : "g-down" }, won ? T("Sieg", "Win") : T("Niederlage", "Loss"));
  const note = (x) => ig.line(X(x), "dim");
  const say = (x, cls) => ig.line(X(x), cls);

  // ------------------------------------------------------------------ what every page here needs

  /** @type {Record<string, any>} the pages by the name Road to Pro has for them */
  const pages = {};
  const active = () => Object.values(pages).find((p) => ig.state.front === "tab/" + p.id) || null;
  /** run something of the plugin, then show what came of it */
  const run = (page, fn) => async () => {
    const res = await fn();
    await page.load();
    return res;
  };
  const press = (page, a) => run(page, () => R().perform(a));
  /** the actions a thing offers: the main one big, the others as rows with what they cost */
  const offers = (page, list, key) => {
    const real = (list || []).filter(Boolean);
    const main = real.find((a) => a.main && !a.off);
    return [
      main ? go(`${key}/${main.payload && main.payload.type}`, null, X(main.label), press(page, main), main.hint ? { sub: X(main.hint) } : null) : null,
      real.length > (main ? 1 : 0)
        ? h("div", { class: "g-cards g-rows" }, real.filter((a) => a !== main).map((a, i) => ig.row({ key: `${key}/${(a.payload && a.payload.type) || "a"}/${i}`, title: X(a.label), sub: a.hint ? X(a.hint) : null, off: !!a.off, cls: "cr-slim", side: a.on ? ctx.icon("check", 24) : ctx.icon("chevron", 22), run: press(page, a) })))
        : null,
    ];
  };
  const ratings = (m) => ig.big([1, 2, 3].map((mode) => ({ label: `${mode}v${mode}`, value: m["mmr" + mode] ? num(m["mmr" + mode]) : "–", sub: rankOf(m["mmr" + mode], mode) })));
  const sessions = (list, n) =>
    list && list.length
      ? h("div", { class: "g-kv" }, list.slice(0, n).map((s) => h("div", null, h("span", null, `${day(s.date)}  ·  ${X(String(s.kind || "").replace(/^RL6Mans/, "6Mans"))}`), s.delta != null ? h("b", { class: s.delta > 0 ? "g-up" : s.delta < 0 ? "g-down" : "" }, `${R().signed(s.delta)} ${s.unit === "pts" ? T("Punkte", "pts") : s.unit || ""}`) : h("b", null, s.place ? `Top ${s.place}` : T("Ausgeschieden", "Knocked out")))))
      : ig.line(L("Noch keine Spiele", "No games yet"), "dim");
  const people = (list, mode) => ig.kv(list.map((p) => [p.name, p.mmr ? `${rankOf(p.mmr, mode)}  ·  ${num(p.mmr)}` : "–"]));

  /** where Road to Pro sends the player: the page, its part and the thing on it */
  const want = { cup: /** @type {any} */ (null) };
  let hooked = null;
  /** the plugin's own ways around end on these pages: its links, and what it opens over a page */
  function hook() {
    const road = R();
    if (!road || hooked === road) return;
    hooked = road;
    const showCup = road.showCup;
    road.showCup = (id, view) => {
      showCup(id, view);
      if (id) want.cup = id;
    };
    for (const kind of ["player", "run", "rival", "series"]) {
      const own = road[kind];
      // from Discord (an app with its own look) and from anywhere else it stays the plugin's own window
      road[kind] = (x) => {
        const page = active();
        return page ? page.open({ kind, x, from: page.sub }) : own(x);
      };
    }
  }
  /** a page inside the page; back leads to the one before it */
  const SUBS = { player: personPage, run: runPage, rival: rivalPage, series: seriesPage };
  const back = (page) => {
    if (!page.sub || !page.sub.from) return false;
    page.sub = page.sub.from;
    page.draw();
    return true;
  };
  function own(key, id, def) {
    pages[key] = ig.own(id, {
      place: "career",
      mid: true,
      when: shown,
      every: 15000,
      load: () => R().loadView(),
      ...def,
      sig: (v) => (v && v.scene ? [v.date, v.scene.lifeVersion, v.scene.cash, v.scene.board.next.map((x) => [x.id, x.title]), (v.scene.six || {}).points, !!(v.scene.six || {}).lobby] : 0),
      action: (a, page) => dialKey(a) || (a === "back" && back(page)) || !!(def.action && def.action(a, page)),
      view: (v, part, page) => {
        hook();
        if (!v || !v.scene) return { left: { nodes: ig.empty("target", L("Road to Pro lädt", "Road to Pro is loading"), "") } };
        const to = R().pageView[key];
        if (to) {
          delete R().pageView[key];
          const list = typeof def.parts === "function" ? def.parts(v) : def.parts || [];
          if (to !== part && list.some((x) => x.id === to)) return page.go(to), null;
        }
        if (page.sub && SUBS[page.sub.kind]) return SUBS[page.sub.kind](page.sub.x, page, v);
        return def.view(v, part, page);
      },
    });
    return pages[key];
  }

  // ------------------------------------------------------------------ what opens over a page

  function personPage(n, page, v) {
    const sc = v.scene;
    const b = sc.board;
    const me = n === sc.name;
    const mate = b.team.mates.find((x) => x.name === n) || null;
    const m = me ? sc : R().memberOf(n) || (sc.contacts || []).find((c) => c.name === n) || { name: n };
    const friend = (sc.friends || []).includes(n);
    const party = (sc.rankedPartyNames || []).includes(n);
    const series = ((sc.six && sc.six.history) || []).filter((g) => g.players && g.players.some((p) => p.name === n));
    const cups = b.runs.filter((x) => x.roster.includes(n));
    const team = m.club || m.stackName || (me ? sc.club || sc.teamName : null) || T("Ohne Team", "No team");
    const inTeam = (sc.stack || []).includes(n);
    const shut = b.cooldowns && b.cooldowns[n.toLowerCase()] > v.date ? b.cooldowns[n.toLowerCase()] : null;
    const all = mate ? { ...m, mmr1: mate.mmr1 || m.mmr1, mmr2: mate.mmr2 || m.mmr2, mmr3: mate.mmr3 || m.mmr3 } : m;
    return {
      title: n,
      sub: [team, m.region ? String(m.region).toUpperCase() : "", m.sixRank ? T(`6Mans Rang ${m.sixRank}`, `6Mans rank ${m.sixRank}`) : ""].filter(Boolean).join(" • "),
      left: {
        nodes: ig.scroll(
          "road/who",
          ig.panel(null, who(face(m, me, 84), n, mate ? `${X(mate.role)} · ${X(mate.slot)}` : m.status ? X(m.status) : "", friend ? chip(L("Freund", "Friend"), "good") : null), ratings(all)),
          mate || series.length || cups.length || (friend && sc.friendMeta && sc.friendMeta[n])
            ? ig.panel(
                L("Zusammen", "Together"),
                ig.kv([
                  mate ? [L("Vertrauen", "Trust"), `${mate.trust} / 100`] : friend && sc.friendMeta[n] ? [L("Verständnis", "Chemistry"), `${Math.round(sc.friendMeta[n].chem || 0)} / 100`] : null,
                  mate ? [L("Zusammen gespielt", "Played together"), T(`${mate.played} Serien, ${mate.wins} gewonnen`, `${mate.played} series, ${mate.wins} won`)] : null,
                  series.length ? [L("6Mans-Serien", "6Mans series"), String(series.length)] : null,
                  cups.length ? [L("Gemeinsame Cups", "Cups together"), String(cups.length)] : null,
                ])
              )
            : null
        ),
      },
      right: me
        ? null
        : {
            nodes: [
              go("road/who/dm", "chat", L("Nachricht schreiben", "Send a message"), () => R().go({ tab: "discord", server: "dm", dm: n })),
              btns(
                friend
                  ? party ? null : ig.btn2("road/who/party", "medal", L("In die Ranked-Party", "To the Ranked party"), run(page, () => R().act("discord", { type: "partyRanked", names: [n], mode: 2 }, L(`${n} ist in deiner 2v2-Party.`, `${n} is in your 2v2 party.`))))
                  : ig.btn2("road/who/friend", "plus", L("Als Freund hinzufügen", "Add as a friend"), run(page, () => R().act("discord", { type: "addFriend", name: n }, L(`${n} ist jetzt dein Freund.`, `${n} is your friend now.`)))),
                !inTeam && !m.club && !sc.club && (sc.stack || []).length < 2 && !b.tryout && !shut ? ig.btn2("road/who/team", "users", L("Für dein Team anschreiben", "Message about your team"), () => R().recruit(n)) : null
              ),
              shut ? note(L(`Abgelehnt, wieder ab ${day(shut)}`, `Declined, ask again on ${day(shut)}`)) : null,
              mate && mate.sessions.length ? ig.panel(L("Letzte Spiele", "Recent games"), sessions(mate.sessions, 5)) : null,
              series.length ? ig.panel(L("Eure 6Mans-Serien", "Your 6Mans series"), h("div", { class: "g-cards g-rows" }, series.slice(0, 4).map((g, i) => seriesRow(g, "road/who/s" + i, page)))) : null,
            ],
          },
    };
  }

  const seriesRow = (g, key, page) => ig.row({ key, title: `${dash(g.score)}`, sub: `${day(g.date)}  ·  ${T(`Rang ${g.rank}`, `Rank ${g.rank}`)}`, side: g.delta != null ? h("b", { class: g.won ? "g-up" : "g-down" }, R().signed(g.delta)) : "", cls: "cr-slim", run: () => page.open({ kind: "series", x: g, from: page.sub }) });
  const seriesNodes = (g) => {
    const side = (s) => (g.players || []).filter((p) => p.side === s);
    return [
      g.delta != null ? ig.panel(null, ig.big([{ label: L("Ergebnis", "Result"), value: dash(g.score), cls: g.won ? "good" : "" }, { label: L("Deine Punkte", "Your points"), value: R().signed(g.delta) }])) : null,
      g.players ? [ig.panel(L("Blau", "Blue"), people(side("blue"), 3)), ig.panel(L("Orange", "Orange"), people(side("orange"), 3))] : ig.panel(null, note(L("Von dieser alten Serie ist nur das Ergebnis gespeichert.", "Only the result of this old series was kept."))),
    ];
  };
  function seriesPage(g) {
    return { title: L("6Mans-Serie", "6Mans series"), sub: `${R().fmtDateShort(g.date)} • ${T(`Rang ${g.rank}, Best of 5`, `Rank ${g.rank}, best of 5`)}`, left: { nodes: seriesNodes(g) } };
  }

  /** the way through a cup, round by round */
  const rounds = (list, mode) =>
    h("div", { class: "g-cards g-rows" }, list.map((r, i) => {
      const p = Array.isArray(r.oppPlayers) && r.oppPlayers.length ? r.oppPlayers : null;
      const mmr = p && p.length ? Math.round(p.reduce((a, x) => a + (Number(x.mmr) || 0), 0) / p.length) : r.mmr;
      return ig.row({ i, title: r.opponent || "–", sub: `${X(r.stage)}${mmr ? `  ·  ${rankOf(mmr, Number(r.mode || mode) || 3)}` : ""}`, side: [h("b", null, dash(r.score)), wonWord(r.won)], cls: "cr-slim" });
    }));
  const placeOf = (x) => (x.won || x.place === 1 ? T("Gewonnen", "Won") : x.place ? `Top ${x.place}` : X(x.stage));
  const runNodes = (x) => [
    ig.panel(
      null,
      who(chip(x.kind ? "RLCS" : `${x.mode}v${x.mode}`, x.won ? "hot" : ""), x.title, `${R().fmtDateShort(x.date)} · ${x.team || x.roster[0]}`, h("b", { class: x.won ? "g-up" : "" }, placeOf(x))),
      ig.kv([[L("Aufstellung", "Line-up"), x.roster.join(", ")], x.points != null ? [L("RLCS-Punkte", "RLCS points"), num(x.points), "good"] : null, ...(x.shares.some((s) => s.amount) ? x.shares.map((s) => [T(`Preisgeld ${s.name}`, `Prize money ${s.name}`), R().money(s.amount)]) : x.money ? [[L("Dein Preisgeld", "Your prize money"), R().money(x.money)]] : [])])
    ),
    x.rounds.length ? rounds(x.rounds, x.mode) : ig.panel(null, note(L("Hier wurde kein Spiel ausgetragen.", "No match was played here."))),
    x.champion && !x.won ? ig.panel(T(`${x.champion} hat gewonnen`, `${x.champion} won it`), ig.kv(x.way.map((w, i) => [`${i + 1}  ${w.opponent}`, wonWord(w.won)]))) : null,
  ];
  function runPage(id) {
    const x = board().runs.find((r) => r.id === id);
    if (!x) return { title: L("Gespielter Cup", "Played cup"), left: { nodes: ig.empty("trophy", L("Dieser Cup ist nicht mehr im Archiv.", "This cup is no longer in the archive."), "") } };
    const [top, way, champ] = runNodes(x);
    return { title: x.title, sub: placeOf(x), left: { title: L("Dein Weg", "Your way"), nodes: ig.scroll("road/run", way) }, right: { nodes: ig.scroll("road/run/r", top, champ) } };
  }

  function rivalPage(n, page) {
    const x = board().rivals.find((r) => r.name === n);
    if (!x) return { title: n, left: { nodes: ig.empty("users", n, "") } };
    return {
      title: n,
      sub: L("Rivale", "Rival"),
      left: { title: L("Eure Treffen", "Your meetings"), nodes: x.meetings.length ? ig.scroll("road/rival", h("div", { class: "g-cards g-rows" }, x.meetings.map((m, i) => ig.row({ key: "road/rival/" + i, i, first: !i, title: m.title, sub: `${day(m.date)}  ·  ${X(m.stage)}`, side: h("b", null, dash(m.score)), run: m.run ? () => page.open({ kind: "run", x: m.run, from: page.sub }) : null })))) : ig.panel(null, note(L("Die Treffen von früher sind nur noch als Bilanz gespeichert.", "Earlier meetings are kept as a record only."))) },
      right: { nodes: [ig.panel(null, ig.big([{ label: L("Deine Siege", "Your wins"), value: x.w, cls: "good" }, { label: L("Ihre Siege", "Their wins"), value: x.l }])), x.call ? go("road/rival/call", null, L("Öffentlich herausfordern", "Challenge in public"), press(page, x.call), { sub: L("Bringt Aufmerksamkeit, kostet Ruhe", "Brings attention, costs calm") }) : x.called ? note(L("Du hast sie öffentlich herausgefordert.", "You challenged them in public.")) : null] },
    };
  }

  // ------------------------------------------------------------------ Overview

  const KIND = { cup: L("Cup", "Cup"), problem: L("Das hält dich auf", "This is in your way"), offer: L("Angebot", "Offer"), team: L("Team", "Team"), club: L("Verein", "Club"), six: "6Mans" };
  const KICON = { cup: "trophy", problem: "info", offer: "briefcase", team: "users", club: "shield", six: "target" };
  const doNext = (page, x) => (x.act ? run(page, () => R().act(x.act.action, x.act.payload, x.act.payload && x.act.payload.type === "register" ? L("Du bist angemeldet.", "You are entered.") : null)) : () => R().go(x.go));
  const energyWord = (n) => (n >= 70 ? T("frisch", "fresh") : n >= 40 ? T("geht noch", "all right") : T("müde", "tired"));

  /** the season's race: the Major of this split, or the World Championship */
  function race(b) {
    const r = b.race;
    if (!r) return ig.panel(L("Dein Split", "Your split"), note(L("Die Saison hat noch keine Termine.", "The season has no dates yet.")));
    const title = r.kind === "major" ? T(`Weg zum Major ${r.split}`, `Road to Major ${r.split}`) : T("Weg zur Weltmeisterschaft", "Road to the World Championship");
    const done = r.sources.filter((s) => s.done).length;
    const state = !r.points && !done ? T("Noch nichts gespielt", "Nothing played yet") : r.how ? T(r.final ? "Qualifiziert" : "Derzeit dabei", r.final ? "Qualified" : "In as it stands") : T("Noch nicht dabei", "Not in yet");
    return ig.panel(
      title,
      ig.kv([
        [L("Stand", "Standing"), state, r.how ? "good" : ""],
        [L("Deine RLCS-Punkte", "Your RLCS points"), num(r.points)],
        [L("Platz in der Region", "Place in the region"), r.place ? "#" + r.place : "–"],
        r.line == null ? null : [L("Grenze", "Line"), r.gap == null ? num(r.line) : r.gap >= 0 ? T(`${num(r.gap)} darüber`, `${num(r.gap)} above`) : T(`${num(-r.gap)} fehlen`, `${num(-r.gap)} short`), r.gap != null && r.gap < 0 ? "bad" : "good"],
        [L("Gespielt", "Played"), `${done} / ${r.sources.length}`],
      ])
    );
  }

  /** the rules of this career: pace, transfer interest, student cups, the sub-region */
  const rules = (page, v) => {
    const sc = v.scene;
    const p = sc.pacing || {};
    const set = (payload) => run(page, () => R().act("settings", payload));
    const MULT = [1, 1.5, 2, 3];
    const subs = sc.subRegions || [];
    const turn = (list, at, n) => list[(list.indexOf(at) + n + list.length) % list.length];
    const on = (x) => (x ? T("An", "On") : T("Aus", "Off"));
    return {
      title: L("Regeln dieser Karriere", "Rules of this career"),
      left: {
        nodes: h(
          "div",
          { class: "g-cards g-rows" },
          p.locked
            ? ig.row({ key: "road/rules/fast", first: true, title: L("Tempo: realistisch", "Pace: realistic"), sub: L("6 Ranked-Spiele und 3 Serien 6Mans am Tag", "6 Ranked games and 3 6Mans series a day"), side: T("Auf schnell", "To fast"), run: async () => (await ig.more.ask(T("Auf schnell stellen?", "Switch to fast?"), T("Das lässt sich in dieser Karriere nicht zurückstellen.", "This career cannot be switched back."), T("Umstellen", "Switch"))) && set({ type: "unlock" })() })
            : dial({ key: "road/rules/x", first: true, label: L("6Mans-Punkte", "6Mans points"), note: L("Schnell: mehr Spiele am Tag", "Fast: more games a day"), value: `${String(p.sixMansMultiplier || 1)}×`, step: (n) => set({ type: "multipliers", sixMansMultiplier: turn(MULT, Number(p.sixMansMultiplier) || 1, n) })() }),
          dial({ key: "road/rules/poach", label: L("Abwerbungen", "Transfer interest"), note: L("Andere Teams dürfen deine Mitspieler ansprechen", "Other teams may approach your teammates"), value: on(sc.poachingEnabled), step: () => set({ type: "poaching" })() }),
          dial({ key: "road/rules/student", label: L("Studierend", "Student"), note: L("Öffnet Cups für Studierende", "Opens cups for students"), value: on(sc.student), step: () => set({ type: "student" })() }),
          subs.length > 1 ? dial({ key: "road/rules/sub", label: L("Teilregion", "Sub-region"), note: L("Manche Cups sind nur für eine Teilregion", "Some cups are for one sub-region only"), value: sc.subRegion, step: (n) => set({ type: "subRegion", value: turn(subs, sc.subRegion, n) })() }) : null
        ),
      },
    };
  };
  const moment = (m) => ({ title: X(m.title), sub: X(m.text), side: day(m.date) });

  own("home", "road-to-pro.page", {
    title: L("Road to Pro", "Road to Pro"),
    sub: (v) => {
      const sc = v && v.scene;
      return sc ? [sc.club || sc.teamName || T("Ohne Verein", "Free agent"), sc.standingInfo ? X(sc.standingInfo.label) : "", T(`Saison ${sc.board.season}, Split ${sc.board.chronicle.now.split}`, `Season ${sc.board.season}, split ${sc.board.chronicle.now.split}`)].filter(Boolean).join(" • ") : "";
    },
    parts: () => [{ id: "next", title: L("Als Nächstes", "Next") }, { id: "day", title: L("Heute", "Today") }, { id: "split", title: L("Dieser Split", "This split") }],
    view(v, part, page) {
      const b = v.scene.board;
      if (page.sub === "rules") return rules(page, v);
      const more = [ig.btn2("road/rules", "gear", L("Regeln", "Rules"), () => page.open("rules"))];
      const d = b.today;
      if (part === "day") {
        return {
          left: {
            nodes: [
              ig.panel(null, ig.big([{ label: L("Energie", "Energy"), value: d.energy, sub: energyWord(d.energy) }, { label: L("Frust", "Tilt"), value: `${d.tilt} / 5` }, { label: L("Zeiten frei", "Slots free"), value: `${d.free} / 3` }]), ig.track(d.energy / 100, d.energy < 40)),
              ig.panel(L("Dein Tag", "Your day"), ig.kv([...d.slots.map((s) => [X(s.name), s.did ? X(s.did) : T("frei", "free"), s.did ? "" : "good"]), [L("Deine Rolle", "Your role"), X(d.role)], d.rust ? [L("Ausser Übung", "Out of practice"), T(`noch ${d.rust} Trainings`, `${d.rust} more practices`), "bad"] : null])),
              d.booking ? ig.panel(null, say(L(`Verabredet: Ranked mit ${d.booking.name} am ${day(d.booking.day)}.`, `Booked: Ranked with ${d.booking.name} on ${day(d.booking.day)}.`))) : null,
            ],
          },
          right: { title: L("Was du tun kannst", "What you can do"), nodes: offers(page, d.actions, "road/day") },
          bar: { say: [t(L("Energie", "Energy")), h("strong", null, `${d.energy} · ${energyWord(d.energy)}`)], more, cta: { key: "road/day/on", icon: "forward", title: L("Weiter", "Go on"), run: () => ig.home("play") } },
        };
      }
      if (part === "split") {
        const now = b.chronicle.now;
        const ld = ig.listDetail({ id: "road/split", items: now.items.map((m, i) => ({ ...m, k: "m" + i })), key: (m) => m.k, row: moment, detail: (m) => ig.panel(day(m.date), name(X(m.title)), ig.line(X(m.text)), m.ref && m.ref.run ? ig.line(L("Drück darauf für den ganzen Cup", "Press it for the whole cup"), "dim") : null), run: (m) => m.ref && m.ref.run && page.open({ kind: "run", x: m.ref.run }) });
        return { left: { title: T(`Bis ${day(now.to)}`, `Until ${day(now.to)}`), nodes: now.items.length ? ld.list : ig.empty("trophy", L("Noch nichts", "Nothing yet"), L("Am Ende des Splits bleiben hier die drei stärksten Ergebnisse.", "At the end of the split its three strongest results stay here.")) }, right: { nodes: [now.items.length ? ld.detail : null, race(b)] } };
      }
      const first = b.next[0];
      const ld = ig.listDetail({
        id: "road/next",
        items: b.next,
        key: (x) => x.id,
        row: (x) => ({ art: ctx.icon(KICON[/** @type {keyof typeof KICON} */ (x.kind)] || "trophy", 32), title: X(x.title), sub: x.when ? soon(x.when) : T("ohne Frist", "no deadline"), side: x.level === 3 ? chip(x.days === 0 ? L("Heute", "Today") : L("Wichtig", "Important"), "hot") : null }),
        detail: (x) => [ig.panel(X(KIND[/** @type {keyof typeof KIND} */ (x.kind)] || KIND.cup), name(X(x.title)), ig.line(X(x.text)), x.when ? ig.kv([[L("Frist", "Deadline"), soon(x.when)]]) : null), x === first ? null : go("road/next/go", null, X(x.button), doNext(page, x), { soft: true })],
        run: (x) => doNext(page, x)(),
      });
      return {
        left: { nodes: ig.scroll("road/next", ld.list) },
        right: { nodes: ig.scroll("road/next/r", ld.detail, race(b)) },
        bar: { say: [t(L("Heute frei", "Free today")), h("strong", null, T(`${d.free} von 3 Zeiten`, `${d.free} of 3 slots`))], more, cta: { key: "road/go", icon: "forward", title: X(first.button), run: doNext(page, first) } },
      };
    },
  });

  // ------------------------------------------------------------------ 6Mans

  const crest = (rank, px) => {
    const el = h("span", { class: "rd-crest" });
    el.innerHTML = R().sixMansCrestSvg(rank, px || 120);
    return el;
  };
  let tableRank = "";
  let searching = false;
  const lobbyOf = (v) => v.scene.six.lobby;
  const openLobby = (v) => R().openSixOverlay("found", { lobby: lobbyOf(v), rank: lobbyOf(v).rank });
  const queueSix = (page) => async () => {
    searching = true;
    page.draw();
    const res = await R().act("sixmans", { type: "queue" });
    searching = false;
    await page.load();
    if (res && res.ok && res.lobby) R().openSixOverlay("found", { lobby: res.lobby, rank: res.lobby.rank });
  };

  own("sixmans", "road-to-pro.sixmans", {
    place: "ranked",
    title: "6Mans",
    sub: L("Zu sechst, zwei Teams, Best of 5", "Six players, two teams, best of 5"),
    parts: () => [{ id: "play", title: L("Spielen", "Play") }, { id: "table", title: L("Tabelle", "Table") }, { id: "series", title: L("Serien", "Series") }],
    view(v, part, page) {
      const sc = v.scene;
      const six = sc.six;
      const daily = sc.sixDaily;
      const month = sc.sixMonth;
      const me = (sc.sixLeaderboard || []).find((x) => x.isUser);
      if (part === "table") {
        const ids = (sc.sixRanks || []).map((x) => x.id);
        const rank = ids.includes(tableRank) ? tableRank : six.rank;
        const rows = (sc.sixLeaderboards && sc.sixLeaderboards[rank]) || [];
        return {
          wide: true,
          left: { nodes: rows.length ? ig.scroll("road/six/t", ig.table([{ label: "#", w: "60px" }, { label: L("Spieler", "Player"), left: true }, { label: L("Siege", "Wins"), w: "110px" }, { label: L("Niederlagen", "Losses"), w: "150px" }, { label: L("Punkte", "Points"), w: "120px" }], rows.map((r) => ({ key: "road/six/t/" + (r.id || r.name), me: r.isUser, run: () => R().player(r.name), cells: [r.pos, [face(r, r.isUser, 34), " ", r.name, r.clubTag ? h("small", { class: "c-dim" }, "  " + r.clubTag) : null], r.wins, r.losses, num(r.points)] })))) : ig.empty("medal", L("Noch leer", "Still empty"), L("In diesem Rang hat diesen Monat noch niemand drei Serien gespielt.", "Nobody has played three series in this rank this month.")) },
          right: { nodes: [ig.panel(null, h("div", { class: "rd-mid" }, crest(rank, 150))), h("div", { class: "g-cards g-rows" }, dial({ key: "road/six/rank", first: true, label: L("Rang", "Rank"), value: rank, step: (n) => ((tableRank = ids[(ids.indexOf(rank) + n + ids.length) % ids.length]), page.draw()) })), ig.panel(null, ig.kv([[L("Spieler", "Players"), String(rows.length)], [L("Neuer Monat ab", "New month from"), day(month.endDate)]]))] },
        };
      }
      if (part === "series") {
        const mine = (six.history || []).map((g, i) => ({ ...g, k: "m" + i, mine: true }));
        const others = (sc.board.sixSeries || []).map((g, i) => ({ ...g, k: "o" + i }));
        const items = [...(mine.length ? [{ k: "h1", head: L("Deine Serien", "Your series") }, ...mine] : []), ...(others.length ? [{ k: "h2", head: L("Serien der anderen", "Everyone else") }, ...others] : [])];
        if (!items.length) return { left: { nodes: ig.empty("target", L("Noch keine Serie gespielt", "No series played yet"), "") } };
        const names = (g, s) => (g.players || []).filter((p) => p.side === s).map((p) => p.name).join(", ");
        const ld = ig.listDetail({ id: "road/six/s", items, key: (g) => g.k, head: (g) => g.head, row: (g) => ({ title: dash(g.score), sub: g.players ? `${names(g, "blue")}  –  ${names(g, "orange")}` : day(g.date), side: g.delta != null ? h("b", { class: g.won ? "g-up" : "g-down" }, R().signed(g.delta)) : T(`Rang ${g.rank}`, `Rank ${g.rank}`) }), detail: (g) => [ig.panel(null, ig.kv([[L("Datum", "Date"), day(g.date)], [L("Rang", "Rank"), g.rank]])), seriesNodes(g)] });
        return { left: { nodes: ig.scroll("road/six/s", ld.list) }, right: { nodes: ig.scroll("road/six/sr", ld.detail) } };
      }
      const lobby = lobbyOf(v);
      const risk = sc.board.today.risk;
      const last = (six.history || []).slice(0, 4);
      return {
        left: {
          nodes: [
            ig.panel(null, h("div", { class: "rd-six" }, crest(six.rank, 150), h("div", null, name(T(`Rang ${six.rank}`, `Rank ${six.rank}`)), h("b", { class: "rd-pts" }, num(six.points)), h("small", null, T("Punkte diesen Monat", "points this month")))), ig.track((six.points - 850) / 300), ig.kv([[T(`Abstieg bei ${num(850)}`, `Relegation at ${num(850)}`), T(`${num(Math.max(0, six.points - 850))} Abstand`, `${num(Math.max(0, six.points - 850))} away`)], [T(`Aufstieg ab ${num(1150)}`, `Promotion from ${num(1150)}`), T(`noch ${num(Math.max(0, 1150 - six.points))}`, `${num(Math.max(0, 1150 - six.points))} to go`)], [L("Neuer Monat", "New month"), T(`in ${month.left} Tagen`, `in ${month.left} days`)]])),
            last.length ? ig.panel(L("Letzte Serien", "Last series"), h("div", { class: "g-cards g-rows" }, last.map((g, i) => seriesRow(g, "road/six/last" + i, page)))) : null,
          ],
        },
        right: {
          title: L("Dein Monat", "Your month"),
          nodes: [
            ig.panel(null, ig.stats([{ icon: "trophy", label: L("Siege", "Wins"), value: String(six.wins) }, { icon: "close", label: L("Niederlagen", "Losses"), value: String(six.losses) }, { icon: "globe", label: L("Platz", "Place"), value: me && me.pos ? "#" + me.pos : "–" }, { icon: "medal", label: L("Bester Rang", "Best rank"), value: six.peakRank || six.rank }, { icon: "calendar", label: L("Heute", "Today"), value: `${daily.played} / ${daily.cap}` }])),
            risk && !lobby && daily.ok ? ig.panel(null, say(risk)) : null,
          ],
        },
        bar: {
          say: [lobby ? T("Fünf Spieler warten", "Five players wait") : daily.ok ? T(`${sc.waiting} Spieler sind da`, `${sc.waiting} players around`) : T("Für heute ist Schluss", "That is it for today")],
          cta: lobby ? { key: "road/six/go", first: true, icon: "play", title: lobby.resume ? L("Serie fortsetzen", "Resume the series") : L("Zur Lobby", "Open the lobby"), sub: lobby.resume ? `${lobby.resume.homeWins}–${lobby.resume.awayWins}` : null, run: () => openLobby(v) } : { key: "road/six/go", first: true, icon: "search", title: searching ? L("Suche läuft", "Searching") : L("Lobby suchen", "Find a lobby"), busy: searching, off: !daily.ok, run: queueSix(page) },
        },
      };
    },
  });

  /**
   * 6Mans' own match screen (lobby found, loading, live, result) as the found match of this menu. The plugin asks for it
   * where it would draw its own (sixmans-ui.js); s: { stage, lobby, rank, games, result, err, load, play, sim, leave, cancel, draft, close }
   */
  function sixmans(body, s) {
    if (!s.lobby && s.stage !== "result") return false;
    ig.clear(body);
    ig.shot(s.stage === "result" ? (s.result && s.result.won ? "won" : "lost") : "versus");
    const lobby = s.lobby || { blue: [], orange: [] };
    const card = (p) => ({ name: p.name, sub: rankOf(p.mmr, 3), art: face(member(p.name), p.isUser, 60), badge: p.clubTag ? h("em", { class: "g-tag" }, p.clubTag) : null, line: [h("b", null, `MMR: ${num(p.mmr)}`)] });
    const best = lobby.bestOf || 5;
    const two = (label, fn, key) => h("button", { class: "v-go two g-glass", "data-focus-key": "road/six/" + key, onclick: fn }, h("b", null, text2(label)));
    const link = (label, fn, key) => h("button", { class: "v-link", "data-focus-key": "road/six/" + key, onclick: fn }, text2(label));
    let act;
    let info = "";
    let aside = null;
    if (s.stage === "found") {
      const pick = lobby.captain && !lobby.drafted && !lobby.resume ? [...lobby.blue, ...lobby.orange].filter((x) => !x.isUser && x.name !== lobby.captain) : [];
      info = pick.length ? T(`Du darfst einen Mitspieler wählen. Danach wählt ${lobby.captain} zwei.`, `You may pick one teammate. Then ${lobby.captain} picks two.`) : lobby.resume ? T(`Die Serie steht ${lobby.resume.homeWins}–${lobby.resume.awayWins}`, `The series stands ${lobby.resume.homeWins}–${lobby.resume.awayWins}`) : "";
      if (pick.length) aside = h("div", { class: "rd-pick" }, h("small", null, T("Dein Mitspieler", "Your teammate")), h("div", null, pick.map((p) => two(p.name, () => s.draft(p.name), "pick/" + p.name))));
      act = [
        ...(s.canPlay ? ig.versusReady(lobby.resume ? T("Serie fortsetzen", "Resume the series") : T("Bereit", "Ready"), null, s.play, "road/six/play") : []),
        two(L("Simulieren", "Simulate"), s.sim, "sim"),
        lobby.resume ? null : link(L("Lobby verlassen", "Leave the lobby"), s.leave, "leave"),
      ];
    } else if (s.stage === "result") {
      const r = s.result || {};
      info = [h("em", { class: r.won ? "g-up" : "g-down" }, `${R().signed(r.delta || 0)} ${T("6Mans-Punkte", "6Mans points")}`), r.promoted ? ` • ${T(`Aufstieg in Rang ${r.promoted}`, `Promoted to rank ${r.promoted}`)}` : r.demoted ? ` • ${T(`Abstieg in Rang ${r.demoted}`, `Relegated to rank ${r.demoted}`)}` : "", r.upset ? ` • ${T("Sieg gegen RLCS-Profis", "You beat RLCS pros")}` : ""];
      act = ig.versusReady(T("Weiter", "Continue"), null, s.close, "road/six/on");
    } else if (s.stage === "error") {
      info = s.err || T("Rocket League hat kein Ergebnis gemeldet. Nichts wurde gewertet.", "Rocket League reported no result. Nothing counted.");
      act = [...ig.versusReady(T("Nochmals starten", "Start again"), null, s.play, "road/six/again"), two(L("Simulieren", "Simulate"), s.sim, "sim"), link(L("Zurück zu 6Mans", "Back to 6Mans"), s.cancel, "back")];
    } else {
      const live = s.stage === "live";
      info = live ? T("Das Ergebnis kommt hierher, sobald die Serie vorbei ist", "The result comes here the moment the series is over") : T("Gleich geht es los", "Nearly there");
      const el = ig.versusLoad(live ? T("Live in Rocket League", "Live in Rocket League") : T("Rocket League lädt", "Loading the match"));
      const id = setInterval(() => {
        if (!el.isConnected) return clearInterval(id);
        const x = s.load();
        el.querySelector(".g-track").style.setProperty("--p", String(live ? 100 : x.pct || 0));
        el.querySelector("em").textContent = x.label || x.msg || "";
      }, 200);
      act = [el, link(live ? L("Hängt das Match?", "Match stuck?") : L("Abbrechen", "Cancel"), s.cancel, "cancel")];
    }
    const g = s.games;
    const res = s.result || {};
    body.append(
      ig.versus({
        kicker: `6Mans • ${T(`Rang ${s.rank}`, `Rank ${s.rank}`)}`,
        title: s.stage === "result" ? (res.won ? T("Serie gewonnen", "Series won") : T("Serie verloren", "Series lost")) : s.stage === "found" ? T("Match gefunden", "Match found") : T(`Spiel ${g.no} von ${best}`, `Game ${g.no} of ${best}`),
        sub: s.stage === "result" ? dash(res.score) : g.home || g.away ? `${g.home}–${g.away}` : `Best of ${best}`,
        info,
        mine: lobby.blue.map(card),
        theirs: lobby.orange.map(card),
        act,
      })
    );
    if (aside) body.lastChild.append(aside);
    return true;
  }
  const text2 = (x) => ig.text(x);
  RLC.ingame = Object.assign(RLC.ingame || {}, { sixmans });

  // ------------------------------------------------------------------ Cups & RLCS

  const TIER = { G: L("Community", "Community"), D: L("Stufe D", "D-Tier"), C: L("Stufe C", "C-Tier"), B: L("Stufe B", "B-Tier"), A: "RLCS", S: L("Stufe S", "S-Tier") };
  const STAKE = { open: L("Punkte für Major und Weltmeisterschaft", "Points for the Major and Worlds"), duel: L("Der Platz deiner Region bei der Weltmeisterschaft", "Your region's place at Worlds"), lcq: L("Der letzte Platz bei der Weltmeisterschaft", "The last place at Worlds"), major: L("Punkte für die Weltmeisterschaft", "Points for Worlds"), qualifier: L("Ein Platz im EWC-Finale", "A place in the EWC finals"), worlds: L("Der Weltmeistertitel", "The world title"), ewc: L("Der EWC-Titel", "The EWC title") };
  const MODES = [0, 1, 2, 3];
  const table = { id: "", season: 0, region: "", mode: 0 };

  const stateOf = (e, m) => {
    if (m) return m.due ? (m.ready || m.live ? chip(L("Heute", "Today"), "hot") : chip(L("Blockiert", "Blocked"), "bad")) : chip(L("Angemeldet", "Entered"), "good");
    const code = e.state && e.state.code;
    if (code === "refused") return chip(L("Nicht angemeldet", "Not entered"), "bad");
    if (code === "open" && !e.eligibility) return e.auto ? h("span", { class: "c-dim" }, T("Automatisch", "Automatic")) : chip(L("Offen", "Open"));
    return h("span", { class: "c-dim" }, code === "done" ? T("Vorbei", "Over") : T("Gesperrt", "Locked"));
  };
  const starts = (e) => (R().daysTo(e.start) < 0 && R().daysTo(e.end || e.start) >= 0 ? `${day(e.start)}, ${T("läuft", "under way")}` : soon(e.start));

  /** a cup's own server; you join it on the way when you are not on it yet */
  const server = (e, m, sc) => async () => {
    if (!e.official && !(sc.servers || []).includes(e.name)) {
      const res = await R().act("discord", { type: "joinServer", name: e.name, eventId: e.id });
      if (!res || res.ok === false) return;
    }
    R().go({ tab: "discord", server: e.official ? "rlcs" : e.name, channel: m ? "brackets" : e.state && e.state.code === "open" ? "registration" : "announcements" });
  };
  function cupNodes(e, page, sc) {
    const b = sc.board;
    const m = b.mine.find((x) => x.id === e.id) || null;
    const plan = (type, label, o) => ({ action: "plan", payload: { type, id: e.id, version: sc.lifeVersion }, label, ...o });
    const top = ig.panel(
      null,
      who(logo(e, 84), e.title, `${e.mode}v${e.mode} · Best of ${(m && m.bestOf) || e.bestOf}${!m && e.bestOfFinals > e.bestOf ? " / " + e.bestOfFinals : ""}`, chip(X(TIER[/** @type {keyof typeof TIER} */ (e.tier)] || e.tier))),
      ig.kv([[L("Beginn", "Start"), starts(e)], [e.kind ? L("Preisgeld für den Sieg", "Prize for the winner") : L("Preisgeld", "Prize money"), e.prize ? R().money(e.prize) : T("keins", "none")], [L("Weg", "Stages"), (e.stages || []).map(X).join(" · ")], e.kind ? [L("Es geht um", "At stake"), X((e.kind === "open" && e.mode !== 3 ? STAKE.duel : STAKE[/** @type {keyof typeof STAKE} */ (e.kind)]) || "")] : null, e.filter && e.filter !== "Open" ? [L("Offen für", "Open to"), X(e.filter)] : null])
    );
    const chat = e.access && !e.access.allowed && !m ? null : ig.btn2("road/cup/server", "chat", L("Turnier-Discord", "Tournament Discord"), server(e, m, sc));
    if (!m) {
      const code = e.state && e.state.code;
      const open = code === "open" && !e.eligibility;
      return [
        top,
        open ? (e.auto ? ig.panel(null, note(L("Euer Team wird von selbst angemeldet.", "Your team is entered by itself."))) : go("road/cup/enter", "check", L("Anmelden", "Enter"), run(page, () => R().act("cup", { type: "register", eventId: e.id }, L(`Angemeldet: ${e.title}`, `Entered: ${e.title}`))))) : ig.panel(null, say(code === "refused" ? e.state.why : e.eligibility || e.status || "")),
        btns(e.mode > 1 && !open && !sc.club ? ig.btn2("road/cup/team", "users", L("Team ansehen", "Open the team"), () => R().go({ tab: "team" })) : null, chat),
      ];
    }
    const play = (how) => async () => {
      await R().act("cup", { type: "play", round: m.round, stageIdx: m.stageIdx, eventId: e.id, how });
      await page.load();
      // the last series closes the cup: its report opens
      if (!board().mine.some((x) => x.id === e.id) && board().runs.some((x) => x.id === e.id)) page.open({ kind: "run", x: e.id });
    };
    const opp = (m.oppSide && m.oppSide.name) || m.opponent;
    const mode = Number(e.mode) || 3;
    const free = b.today.free < 1;
    const bad = (x) => ig.panel(null, h("p", { class: "g-line g-down" }, X(x)));
    return [
      top,
      ig.panel(X(m.stage), ig.big([{ label: (m.mySide && m.mySide.name) || sc.club || sc.teamName || sc.name, value: m.mySide && m.mySide.mmr ? num(m.mySide.mmr) : "–", sub: "MMR" }, { label: opp || T("noch offen", "to be decided"), value: m.oppSide && m.oppSide.mmr ? num(m.oppSide.mmr) : "–", sub: "MMR" }]), m.resume ? ig.line(T(`Die Serie steht ${m.resume.mine}–${m.resume.theirs}`, `The series stands ${m.resume.mine}–${m.resume.theirs}`)) : null, m.record ? ig.line(T(`Ihr kennt euch: ${m.record.w} Siege, ${m.record.l} Niederlagen`, `You have met: ${m.record.w} won, ${m.record.l} lost`), "dim") : null, m.possible.length ? ig.line(T(`Danach wartet ${m.possible.join(" oder ")}`, `Next in the draw: ${m.possible.join(" or ")}`), "dim") : null),
      m.live
        ? [ig.panel(null, say(L("Das Match läuft in Rocket League. Das Ergebnis kommt von selbst.", "The match is running in Rocket League. The result arrives by itself."))), btns(ig.btn2("road/cup/cancel", "close", L("Abbrechen", "Cancel"), run(page, () => R().act("cancelLive", undefined, L("Abgebrochen. Nichts wurde gewertet.", "Cancelled. Nothing counted.")))))]
        : m.due && m.ready
          ? [
              m.lastDay ? bad(L("Heute ist der letzte Tag. Ohne Spiel giltst du als nicht angetreten.", "Today is the last day. Without a match you count as a no-show.")) : null,
              b.today.energy < 40 ? bad(L(`Du hast nur noch ${b.today.energy} Energie. Unter 40 spielt ihr schwächer.`, `You are down to ${b.today.energy} energy. Below 40 your team plays worse.`)) : null,
              go("road/cup/play", "play", m.resume ? L("Serie fortsetzen", "Resume the series") : L("Spielen", "Play"), play("rl"), { off: !b.live.ok, sub: b.live.ok ? "Rocket League" : b.live.why === "match" ? T("Es läuft schon ein Match", "A match is already running") : T("Rocket League ist gerade nicht erreichbar", "Rocket League cannot be reached right now") }),
              btns(ig.btn2("road/cup/sim", "forward", L("Simulieren", "Simulate"), play("sim"))),
            ]
          : m.due
            ? [bad(m.why), btns(ig.btn2("road/cup/team", "users", L("Team ansehen", "Open the team"), () => R().go({ tab: "team" })))]
            : null,
      m.prepared ? ig.panel(null, h("p", { class: "g-line g-up" }, T("Ihr seid auf diesen Gegner vorbereitet.", "You are prepared for this opponent."))) : null,
      m.live
        ? null
        : offers(
            page,
            [
              m.opponent && !m.prepared ? plan("prep", L("Gegner im Training nachstellen", "Rehearse against them"), { hint: L("Energie −12, drei Tage Vorteil", "Energy −12, three days of advantage"), off: free }) : null,
              m.opponent && !m.prepared && m.film ? plan("film", L("Alte Spiele ansehen", "Watch old games"), { hint: L("Kostet eine Zeit des Tages, drei Tage Vorteil", "Costs one slot of the day, three days of advantage"), off: free }) : null,
              m.canAmend && e.mode > 1 ? plan("amend", L("Aufstellung erneuern", "Update the line-up"), { hint: L("Meldet dein heutiges Team", "Enters your team of today") }) : null,
              m.canWithdraw ? plan("withdraw", L("Abmelden", "Withdraw"), { danger: true, ask: true, askTitle: L(`${e.title} absagen?`, `Withdraw from ${e.title}?`), askText: L("Du kannst dich für diesen Cup danach nicht wieder anmelden.", "You cannot enter this cup again afterwards.") }) : null,
            ],
            "road/cup"
          ),
      m.mySide && m.mySide.players && m.mySide.players.length ? ig.panel(L("Dein Team", "Your team"), people(m.mySide.players, mode)) : null,
      m.oppSide && m.oppSide.players && m.oppSide.players.length ? ig.panel(opp, people(m.oppSide.players, mode)) : null,
      m.rounds.length ? ig.panel(L("Bisher", "So far"), rounds(m.rounds, mode)) : null,
      btns(chat),
    ];
  }

  const raceName = (x) => (x.kind === "major" ? `Major ${x.split}` : x.kind === "ewc" ? T("EWC-Finale", "EWC finals") : T(`Weltmeisterschaft ${x.mode}v${x.mode}`, `Worlds ${x.mode}v${x.mode}`));
  const short = (title) => String(title).replace(/^RLCS S\d+ · |^EWC S\d+ · /, "").replace(/World Championship/, T("WM", "Worlds")).replace(/Last Chance Qualifier/, "LCQ").replace(/ · Split \d/, "");
  function rlcs(v, page) {
    const sc = v.scene;
    const b = sc.board;
    const seasons = [...new Set(b.tables.map((x) => x.season))];
    if (!seasons.includes(table.season)) table.season = b.season;
    const list = b.tables.filter((x) => x.season === table.season);
    const tab = list.find((x) => x.id === table.id) || list.find((x) => b.race && x.id === b.race.id) || list[0];
    if (!tab) return { left: { nodes: ig.empty("bracket", L("Noch keine Tabelle", "No table yet"), "") } };
    const regions = ["", ...new Set(tab.rows.map((x) => x.region))];
    if (!regions.includes(table.region)) table.region = "";
    const rows = tab.rows.filter((x) => (table.region ? x.region === table.region : x.how || x.me || x.place <= 24));
    const turn = (arr, at, n) => arr[(arr.indexOf(at) + n + arr.length) % arr.length];
    const inWord = (x) => (x.how ? h("span", { class: "g-up" }, x.how === "lcq" ? "LCQ" : tab.final ? T("Dabei", "Qualified") : T("Derzeit dabei", "In for now")) : "–");
    return {
      wide: true,
      left: { nodes: rows.length ? ig.scroll("road/rlcs", ig.table([{ label: "#", w: "60px" }, { label: L("Team", "Team"), left: true }, { label: L("Region", "Region"), w: "100px" }, { label: L("Punkte", "Points"), w: "110px" }, { label: L("Stand", "Status"), w: "170px" }], rows.map((x) => ({ me: x.me, cells: [table.region ? x.regionPlace : x.place, x.name, x.region, num(x.points), inWord(x)] })))) : ig.empty("bracket", L("Hier hat noch niemand Punkte", "Nobody has points here yet"), L("Die Tabelle füllt sich mit dem ersten Turnier.", "The table fills with the first event.")) },
      right: {
        nodes: ig.scroll(
          "road/rlcs/r",
          h(
            "div",
            { class: "g-cards g-rows" },
            dial({ key: "road/rlcs/table", first: true, label: L("Tabelle", "Table"), value: raceName(tab), step: (n) => ((table.id = turn(list.map((x) => x.id), tab.id, n)), page.draw()) }),
            regions.length > 2 ? dial({ key: "road/rlcs/region", label: L("Region", "Region"), value: table.region || T("Alle", "All"), step: (n) => ((table.region = turn(regions, table.region, n)), page.draw()) }) : null,
            seasons.length > 1 ? dial({ key: "road/rlcs/season", label: L("Saison", "Season"), value: String(table.season), step: (n) => ((table.season = turn(seasons, table.season, n)), page.draw()) }) : null
          ),
          ig.panel(L("Dein Stand", "Your place"), ig.kv([[L("Platz in der Region", "Place in the region"), tab.me ? `#${tab.me.regionPlace} ${tab.me.region}` : T("noch ohne Punkte", "no points yet")], tab.me ? [L("Punkte", "Points"), num(tab.me.points)] : null, tab.line != null ? [L("Grenze", "Line"), tab.gap == null ? num(tab.line) : tab.gap >= 0 ? T(`${num(tab.gap)} darüber`, `${num(tab.gap)} above`) : T(`${num(-tab.gap)} fehlen`, `${num(-tab.gap)} short`), tab.gap != null && tab.gap < 0 ? "bad" : ""] : null])),
          ig.panel(L("Daraus wird gezählt", "What counts"), ig.kv(tab.sources.map((s) => { const x = tab.me && tab.me.parts.find((p) => p.title === s.title); return [short(s.title), x ? `Top ${x.place} · ${num(x.points)}` : s.done ? T("ohne dich", "without you") : day(s.start)]; }))),
          ig.panel(L("Weg der Saison", "The season's path"), ig.kv(b.path.map((x) => [short(x.title), x.done ? (x.done.me ? `Top ${x.done.me}` : T("ohne dich", "without you")) : day(x.start), !x.done && x.days <= 14 && x.days >= -7 ? "good" : ""])))
        ),
      },
    };
  }

  own("cups", "road-to-pro.cups", {
    place: "cups",
    title: L("Cups & RLCS", "Cups & RLCS"),
    sub: (v) => {
      const b = v && v.scene && v.scene.board;
      const due = b && b.mine.find((x) => x.due);
      return !b ? "" : due ? T(`${due.title}: heute ist Spieltag`, `${due.title}: today is match day`) : b.mine[0] ? T(`Als Nächstes: ${b.mine[0].title}, ${R().inDays(b.mine[0].days)}`, `Next up: ${b.mine[0].title}, ${R().inDays(b.mine[0].days)}`) : T("Du bist gerade für nichts angemeldet", "You are not entered in anything right now");
    },
    parts: (v) => [{ id: "cups", title: L("Cups", "Cups"), badge: (v && v.scene && v.scene.board.mine.filter((x) => x.due).length) || 0 }, { id: "rlcs", title: "RLCS" }, { id: "archive", title: L("Archiv", "Archive") }],
    view(v, part, page) {
      const sc = v.scene;
      const b = sc.board;
      if (part === "rlcs") return rlcs(v, page);
      if (part === "archive") {
        if (!b.runs.length) return { left: { nodes: ig.empty("trophy", L("Du hast noch keinen Cup zu Ende gespielt", "You have not finished a cup yet"), "") } };
        const ld = ig.listDetail({ id: "road/runs", items: b.runs, key: (x) => String(x.id), row: (x) => ({ title: x.title, sub: `${R().fmtDateShort(x.date)}  ·  ${x.team || x.roster.join(", ")}`, side: h("b", { class: x.won ? "g-up" : "" }, placeOf(x)) }), detail: runNodes, run: (x) => page.open({ kind: "run", x: x.id }) });
        return { left: { title: T(`${b.runs.length} Cups, ${b.runs.filter((x) => x.won).length} gewonnen`, `${b.runs.length} cups, ${b.runs.filter((x) => x.won).length} won`), nodes: ig.scroll("road/runs", ld.list) }, right: { nodes: ig.scroll("road/runs/r", ld.detail) } };
      }
      const mine = new Map(b.mine.map((x) => [x.id, x]));
      const due = (e) => Number(!!(mine.get(e.id) && mine.get(e.id).due));
      const rows = sc.events.filter((e) => (mine.has(e.id) || e.start >= v.date) && (!table.mode || e.mode === table.mode)).sort((x, y) => due(y) - due(x) || (x.start < y.start ? -1 : 1));
      const tools = ig.seg(MODES.map((m) => ({ id: m, title: m ? `${m}v${m}` : T("Alle", "All") })), table.mode, (m) => ((table.mode = m), page.draw()));
      if (!rows.length) return { tools, left: { nodes: ig.empty("trophy", L("Gerade ist kein Cup ausgeschrieben", "No cup is announced right now"), "") } };
      const id = "road/cups" + (want.cup ? "/" + want.cup : "");
      // a link of another page points at one cup: it is the selected one
      const items = want.cup ? [...rows].sort((x, y) => Number(y.id === want.cup) - Number(x.id === want.cup)) : rows;
      const ld = ig.listDetail({ id, items, key: (e) => String(e.id), row: (e) => ({ art: logo(e), title: e.title, sub: `${starts(e)}  ·  ${e.mode}v${e.mode}  ·  ${X(e.official || e.kind ? "RLCS" : TIER[/** @type {keyof typeof TIER} */ (e.tier)] || e.tier)}`, side: stateOf(e, mine.get(e.id)) }), detail: (e) => cupNodes(e, page, sc), run: () => toRight(["road/cup/play", "road/cup/enter", "road/cup/server"]) });
      return { tools, left: { nodes: ig.scroll("road/cups", ld.list) }, right: { nodes: ig.scroll("road/cups/r", ld.detail) } };
    },
  });
  /** from the list to the first button of the panel that is there */
  const toRight = (keys) => {
    const el = keys.map((k) => document.querySelector(`.ig-screen:not(.out) [data-focus-key="${k}"]:not(:disabled)`)).find(Boolean) || document.querySelector(".ig-screen:not(.out) .g-right [data-focus-key]:not(:disabled)");
    if (el) ctx.focus.mark(el, true);
  };

  // ------------------------------------------------------------------ Team

  const TREND = { peaking: L("in Form", "in form"), steady: L("stabil", "steady"), cold: L("ausser Form", "out of form") };
  const COMMIT = { locked: L("will bleiben", "wants to stay"), testing: L("wartet Ergebnisse ab", "waits for results"), wandering: L("schaut sich um", "is looking around") };

  const rename = async (page, sc) => {
    const input = h("input", { class: "ig-in", type: "text", maxlength: "24", value: sc.teamName || "" });
    const save = () => {
      const n = input.value.trim();
      if (n) run(page, () => R().act("discord", { type: "renameStack", name: n, rebrand: !!sc.pendingRebrand }, L("Der Name steht.", "The name is set.")))();
    };
    const o = ctx.ui.overlay({
      title: L("Wie heisst euer Team?", "What is your team called?"),
      text: (sc.stackSuggestions || []).join("  ·  "),
      render: (el) => el.append(h("div", { class: "ig-lay-in" }, input)),
      buttons: [{ label: L("Speichern", "Save"), kind: "primary", onClick: save }, { label: L("Abbrechen", "Cancel") }],
    });
    input.addEventListener("keydown", (e) => e.key === "Enter" && (save(), o.close()));
    setTimeout(() => (input.focus(), input.select()), 60);
  };
  const removeMate = (page, m) => async () => {
    if (!(await ig.more.ask(T(`${m.name} aus dem Team nehmen?`, `Remove ${m.name} from the team?`), T("Laufende Anmeldungen brauchen danach eine neue Aufstellung. Mit zwei neuen Leuten beginnen auch die RLCS-Punkte von vorn.", "Open entries then need a new line-up. With two new players the RLCS points start again as well."), T("Entfernen", "Remove"), true))) return;
    await run(page, () => R().act("discord", { type: "removeStack", name: m.name }))();
  };
  function mateNodes(m, page, sc) {
    const club = sc.board.club;
    return [
      ig.panel(null, who(face(member(m.name), false, 84), m.name, [X(m.role), X(TREND[/** @type {keyof typeof TREND} */ (m.trend)] || TREND.steady), m.commitment ? X(COMMIT[/** @type {keyof typeof COMMIT} */ (m.commitment)]) : ""].filter(Boolean).join(" · "), m.captain ? chip(L("Kapitän", "Captain")) : null), ig.meter(L("Vertrauen", "Trust"), m.trust / 100, `${m.trust} / 100`), ig.kv([[L("Spielt am liebsten", "Prefers"), X(m.slot)], [L("Ziel", "Goal"), X(m.goal)], m.club ? [L("Unter Vertrag bei", "Under contract with"), m.club] : null]), m.plans ? ig.inset(`“${m.plans}”`) : null),
      go("road/mate/dm", "chat", L("Schreiben", "Message"), () => R().go({ tab: "discord", server: "dm", dm: m.name })),
      offers(page, m.actions, "road/mate"),
      m.releases.length ? ig.panel(T(`Freigaben von ${m.club}`, `Releases by ${m.club}`), h("div", { class: "g-cards g-rows" }, m.releases.map((x, i) => ig.row({ key: "road/rel/" + i, title: x.title, sub: day(x.start), side: x.given ? T("erteilt", "given") : T("Anfragen", "Ask"), cls: "cr-slim", run: x.given ? null : press(page, { ...x.ask, label: L("Anfragen", "Ask") }) })))) : null,
      ig.panel(null, ratings({ ...member(m.name), mmr1: m.mmr1, mmr2: m.mmr2, mmr3: m.mmr3 })),
      ig.panel(L("Letzte Spiele", "Recent games"), sessions(m.sessions, 5)),
      btns(ig.btn2("road/mate/who", "user", L("Profil", "Profile"), () => R().player(m.name)), club ? null : ig.btn2("road/mate/plans", "chat", L("Nach Plänen fragen", "Ask about plans"), run(page, () => R().act("discord", { type: "askPlans", name: m.name }))), club ? null : ig.btn2("road/mate/out", "close", L("Aus dem Team nehmen", "Remove"), removeMate(page, m))),
    ];
  }
  function charterNodes(tm, page) {
    const ch = tm.charter;
    return [
      ig.panel(ch.deadline ? until(ch.deadline) : null, name(T("Eure Abmachung", "Your agreement")), ig.kv([[L("Preisgeld", "Prize money"), X(ch.label)], [L("Trainings", "Practices"), T(`${ch.done} von ${ch.sessions} diese Woche`, `${ch.done} of ${ch.sessions} this week`)], [L("Kapitän", "Captain"), tm.captain], tm.reserve ? [L("Ersatz", "Reserve"), tm.reserve] : null, [L("RLCS-Status", "RLCS status"), tm.official ? T("offizielles Team", "official team") : T("noch nicht offiziell", "not official yet"), tm.official ? "good" : ""]]), ig.meter(L("Teamchemie", "Team chemistry"), tm.chem / 100, `${tm.chem} / 100`)),
      tm.mates.length === 2 ? offers(page, [...(tm.bringIn ? [tm.bringIn] : []), ...ch.actions], "road/charter") : ig.panel(null, note(L("Eine feste Abmachung trefft ihr, sobald ihr zu dritt seid.", "You settle a fixed agreement once you are three."))),
    ];
  }
  function teamPart(v, page) {
    const sc = v.scene;
    const tm = sc.board.team;
    const items = [
      { k: "me", me: true },
      ...tm.mates.map((m) => ({ k: "m:" + m.name, m })),
      ...Array.from({ length: Math.max(0, 3 - tm.size) }, (_, i) => ({ k: "free" + i, free: true })),
      { k: "h", head: L("Zusammen", "Together") },
      { k: "charter", charter: true },
      ...(tm.leaving ? [{ k: "leaving", leaving: tm.leaving }] : []),
      ...(tm.poach ? [{ k: "poach", poach: tm.poach }] : []),
    ];
    const ld = ig.listDetail({
      id: "road/team",
      items,
      key: (x) => x.k,
      head: (x) => x.head,
      row: (x) =>
        x.me
          ? { art: face({ name: sc.name, status: "Online" }, true), title: sc.name, sub: X(sc.board.today.role), side: sc.mmr2 ? [rankImg(sc.mmr2, 2, 36), num(sc.mmr2)] : null }
          : x.m
            ? { art: face(member(x.m.name)), title: x.m.name, sub: X(x.m.role), side: x.m.mmr2 ? [rankImg(x.m.mmr2, 2, 36), num(x.m.mmr2)] : null }
            : x.free
              ? { art: ctx.icon("plus", 32), title: L("Freier Platz", "Open place"), sub: L("Spieler suchen", "Find a player") }
              : x.charter
                ? { art: ctx.icon("edit", 30), title: L("Eure Abmachung", "Your agreement"), sub: T(`Teamchemie ${tm.chem} / 100`, `Team chemistry ${tm.chem} / 100`) }
                : x.leaving
                  ? { art: ctx.icon("info", 30), title: T(`${x.leaving.name} geht`, `${x.leaving.name} is leaving`), sub: `${day(x.leaving.date)}  ·  ${x.leaving.to}` }
                  : { art: ctx.icon("info", 30), title: T(`${x.poach.by} will ${x.poach.name}`, `${x.poach.by} want ${x.poach.name}`), sub: soon(x.poach.until), side: chip(L("Antwort", "Answer"), "hot") },
      detail: (x) =>
        x.me
          ? [ig.panel(null, who(face({ name: sc.name, status: "Online" }, true, 84), sc.name, T("du", "you")), ratings(sc)), ig.panel(L("Deine letzten Spiele", "Your recent games"), sessions([...((sc.six && sc.six.history) || []).map((g) => ({ date: g.date, kind: `6Mans ${dash(g.score)}`, unit: "pts", delta: g.delta })), ...sc.board.runs.map((r) => ({ date: r.date, kind: r.title, place: r.place }))].sort((p, q) => (p.date < q.date ? 1 : -1)), 7))]
          : x.m
            ? mateNodes(x.m, page, sc)
            : x.free
              ? [ig.panel(null, name(T("Freier Platz", "Open place")), note(L("Schreib aus, welche Rolle euch fehlt, oder schreib jemanden an.", "Say which role you are missing, or write to somebody."))), go("road/find", "search", L("Spieler suchen", "Find players"), () => page.go("market"))]
              : x.charter
                ? charterNodes(tm, page)
                : x.leaving
                  ? ig.panel(null, say(L(`${x.leaving.name} geht am ${day(x.leaving.date)} zu ${x.leaving.to}.`, `${x.leaving.name} leaves for ${x.leaving.to} on ${day(x.leaving.date)}.`)))
                  : [ig.panel(null, say(L(`${x.poach.by} will ${x.poach.name}.`, `${x.poach.by} want ${x.poach.name}.`))), go("road/poach", "chat", L("Antworten", "Answer"), () => R().go({ tab: "discord", server: "dm", dm: x.poach.name })), x.poach.delay ? offers(page, [{ ...x.poach.delay, label: L("Erst die laufenden Cups", "Finish the running cups first") }], "road/poach") : null],
      run: (x) => (x.free ? page.go("market") : toRight([])),
    });
    return {
      left: { nodes: ig.scroll("road/team", ld.list) },
      right: { nodes: ig.scroll("road/team/r", ld.detail) },
      bar: tm.mates.length ? { say: [t(L("Team", "Team")), h("strong", null, sc.teamName || T("Noch ohne Namen", "No name yet"))], more: [ig.btn2("road/name", "edit", sc.pendingRebrand ? L("Neuer Name", "New name") : L("Umbenennen", "Rename"), () => rename(page, sc))], cta: { key: "road/chat", icon: "chat", title: L("Team-Chat", "Team chat"), run: () => R().go({ tab: "discord", server: "dm", dm: "__group__" }) } } : null,
    };
  }

  /** three ways to try somebody out, what happened, and your decision */
  function tryoutNodes(x, page) {
    const un = (n) => (n == null ? "–" : `${R().signed(n)} ${x.unit === "pts" ? T("Punkte", "pts") : "MMR"}`);
    const r = x.report;
    const doIt = (a) => async () => {
      const res = await R().perform(a);
      await page.load();
      if (res && res.open === "ranked") ig.openPage("ranked.play");
      if (res && res.open === "sixmans") R().go({ tab: "sixmans" });
    };
    const list = [...x.choices, ...x.actions];
    return [
      ig.panel(
        until(x.until),
        name(T(`Tryout mit ${x.name}`, `Tryout with ${x.name}`)),
        x.how ? null : say(L("Wie willst du sehen, ob es passt?", "How do you want to see whether it fits?")),
        x.how && x.how !== "watch" ? ig.kv([[L("Gespielt", "Played"), `${x.games.length} / ${x.of}`], x.games.length ? [L("Deine Wertung", "Your rating"), un(x.mine), x.mine >= 0 ? "good" : "bad"] : null, x.games.length ? [x.name, un(x.his), (x.his || 0) >= 0 ? "good" : "bad"] : null]) : null,
        x.how === "watch" && !r ? note(L("Du siehst morgen zu. Geh einen Tag weiter.", "You watch tomorrow. Go on by a day.")) : null,
        r ? ig.kv([r.w + r.l ? ["Ranked", `${r.w} – ${r.l}  ·  ${R().signed(r.mmr)} MMR`, r.mmr >= 0 ? "good" : "bad"] : null, r.six ? ["6Mans", `${r.six.w} – ${r.six.l}  ·  ${R().signed(r.six.pts)}`, r.six.pts >= 0 ? "good" : "bad"] : null, [L("Eindruck", "Impression"), r.steady == null ? T("zu wenig Spiele", "too few games") : r.steady ? T("konstant", "steady") : T("schwankend", "up and down")]]) : null,
        x.done ? say(x.full ? L("Dein Team ist voll. Du kannst den Spieler als Ersatz behalten.", "Your team is full. You can keep the player as a reserve.") : L("Fertig gespielt. Die Entscheidung liegt bei dir.", "All played. The decision is yours.")) : null
      ),
      h("div", { class: "g-cards g-rows" }, list.map((a, i) => ig.row({ key: "road/try/" + i, title: X(a.label), sub: a.hint ? X(a.hint) : null, side: a.on ? ctx.icon("check", 24) : ctx.icon("chevron", 22), off: !!a.off, cls: "cr-slim", run: doIt(a) }))),
    ];
  }
  function marketPart(v, page) {
    const m = v.scene.board.market;
    const r = m.review;
    const items = [...(m.tryout ? [{ k: "tryout", tryout: m.tryout }] : []), ...(r ? [{ k: "review", review: r }] : []), { k: "search", search: true }, { k: "h", head: L("Wer Zeit hat", "Who is available") }, ...m.people.map((p) => ({ k: "p:" + p.name, p }))];
    const ld = ig.listDetail({
      id: "road/market",
      items,
      key: (x) => x.k,
      head: (x) => x.head,
      row: (x) =>
        x.p
          ? { art: face(member(x.p.name)), title: x.p.name, sub: `${X(x.p.role)}  ·  ${X(x.p.slot)}`, side: x.p.blocked ? T("Abgelehnt", "Declined") : [rankImg(x.p.mmr2, 2, 36), num(x.p.mmr2)] }
          : x.tryout
            ? { art: face(member(x.tryout.name)), title: T(`Tryout mit ${x.tryout.name}`, `Tryout with ${x.tryout.name}`), sub: until(x.tryout.until), side: x.tryout.done ? chip(L("Entscheiden", "Decide"), "hot") : null }
            : x.review
              ? { art: face(member(x.review.name)), title: T(`Test mit ${x.review.name}`, `Trying out ${x.review.name}`), sub: until(x.review.until), side: x.review.answer ? chip(L("Antwort", "Answer"), "hot") : null }
              : { art: ctx.icon("search", 30), title: L("Eure Suche", "Your search"), sub: m.listing ? T(`Gesucht: ${X(m.listing.role)}, bis ${day(m.listing.until)}`, `Looking for: ${X(m.listing.role)}, until ${day(m.listing.until)}`) : T("Noch keine Anzeige", "No listing yet") },
      detail: (x) => {
        if (x.tryout) return tryoutNodes(x.tryout, page);
        if (x.review)
          return [
            ig.panel(until(r.until), name(r.name), ig.line(`${X(r.role)} · ${X(r.slot)} · ${X(r.goal)}`, "dim"), ig.kv(r.steps.map((s, i) => [X(s), r.results[i] ? wonWord(r.results[i] === "W") : i === r.results.length && !r.answer ? T("als Nächstes", "next") : "–"])), r.answer ? h("p", { class: ["g-line", r.answer === "Interested" ? "g-up" : "g-down"] }, (r.answer === "Interested" ? T("Zusage. ", "Yes. ") : T("Absage. ", "No. ")) + (r.why ? X(r.why) : "")) : null),
            offers(page, r.actions, "road/review"),
          ];
        if (x.search)
          return [
            ig.panel(null, name(T("Welche Rolle fehlt euch?", "Which role are you missing?")), note(L("Eine Anzeige steht sieben Tage. Drei verschiedene Rollen spielen besser zusammen.", "A listing stands for seven days. Three different roles play better together."))),
            h("div", { class: "g-cards g-rows" }, m.roles.map((a) => ig.row({ key: "road/role/" + a.id, title: X(a.label), on: !!a.on, side: a.on ? ctx.icon("check", 24) : null, cls: "cr-slim", run: press(page, a) })), h("div", { class: "g-hd" }, T("Wann trainiert ihr?", "When do you practise?")), m.slots.map((a) => ig.row({ key: "road/slot/" + a.id, title: X(a.label), on: a.id === m.slot, side: a.id === m.slot ? ctx.icon("check", 24) : null, cls: "cr-slim", run: press(page, a) }))),
          ];
        const p = x.p;
        const off = !!(p.blocked || (m.tryout && m.tryout.name !== p.name));
        return [
          ig.panel(null, who(face(member(p.name), false, 84), p.name, `${X(p.role)} · ${X(p.slot)}`), ig.kv([[L("Ziel", "Goal"), X(p.goal)], ["2v2", `${rankOf(p.mmr2, 2)}  ·  ${num(p.mmr2)}`], [L("Zeiten", "Hours"), p.sameSlot ? T("passen", "fit") : T("andere", "different"), p.sameSlot ? "good" : ""], [L("Rolle", "Role"), p.newRole ? T("fehlt euch", "you need it") : T("habt ihr schon", "you have it"), p.newRole ? "good" : ""]])),
          go("road/dm", "chat", p.blocked ? L("Abgelehnt", "Declined") : L("Anschreiben", "Message"), () => R().recruit(p.name), { off, sub: p.blocked ? T(`Wieder ab ${day(p.blocked)}`, `Ask again on ${day(p.blocked)}`) : null }),
          btns(ig.btn2("road/market/who", "user", L("Profil", "Profile"), () => R().player(p.name))),
        ];
      },
      run: () => toRight([]),
    });
    return { left: { nodes: ig.scroll("road/market", ld.list, m.people.length ? null : ig.panel(null, note(m.listing ? L("Noch hat sich niemand gemeldet. Neue Spieler kommen mit den nächsten Tagen.", "Nobody has answered yet. New players turn up over the next days.") : L("Schreib aus, welche Rolle euch fehlt. Dann melden sich Spieler.", "Say which role you are missing. Then players answer.")))) }, right: { nodes: ig.scroll("road/market/r", ld.detail) } };
  }
  function clubPart(v, page) {
    const c = v.scene.board.club;
    const ld = ig.listDetail({
      id: "road/club",
      items: [{ k: "coach", coach: true }, { k: "h", head: L("Kader", "Squad") }, ...c.mates.map((m) => ({ k: "p" + m.id, m }))],
      key: (x) => x.k,
      head: (x) => x.head,
      row: (x) => (x.coach ? { art: ctx.icon("chat", 32), title: L("Was der Coach sagt", "What the coach says"), sub: X(c.role) } : { art: face(R().memberOf(x.m.name) || { name: x.m.name, playerId: x.m.id }), title: x.m.name, sub: x.m.starts ? T("Stammspieler", "Starter") : T("Reserve", "Reserve"), side: h("b", null, String(x.m.ovr)) }),
      detail: (x) =>
        x.coach
          ? [
              ig.panel(null, say(c.why), ig.meter(L("Vertrauen des Coachs", "Coach's confidence"), c.form / 100, `${c.form} / 100${c.change ? ` (${R().signed(c.change)})` : ""}`, c.form < 40), note(c.how), ig.kv([c.last ? [L("Letzter Cup", "Last cup"), `${c.last.title}: ${/^\d+$/.test(c.last.place) ? "Top " + c.last.place : X(c.last.place)}`] : null, c.appearances ? [L("Zugesagte Einsätze", "Promised appearances"), T(`${c.appearances.count} von ${c.appearances.of}, bis ${day(c.appearances.deadline)}`, `${c.appearances.count} of ${c.appearances.of}, until ${day(c.appearances.deadline)}`)] : null])),
              c.ask ? offers(page, [{ ...c.ask, main: true, label: L("Zwei Einsätze verlangen", "Ask for two appearances"), hint: L("Der Coach hat 14 Tage", "The coach has 14 days") }], "road/coach") : null,
            ]
          : [ig.panel(null, who(face(R().memberOf(x.m.name) || { name: x.m.name, playerId: x.m.id }, false, 84), x.m.name, `OVR ${x.m.ovr}`)), btns(ig.btn2("road/club/who", "user", L("Profil", "Profile"), () => R().player(x.m.name)))],
      run: () => toRight([]),
    });
    return { left: { nodes: ig.scroll("road/club", ld.list) }, right: { nodes: ig.scroll("road/club/r", ld.detail) } };
  }
  own("team", "road-to-pro.stack", {
    place: "team",
    title: L("Team", "Team"),
    sub: (v) => {
      const sc = v && v.scene;
      if (!sc) return "";
      const b = sc.board;
      return b.club ? `${b.club.name} • ${X(b.club.role)}` : [sc.teamName || T("Noch ohne Namen", "No name yet"), T(`${b.team.size} von 3 Spielern`, `${b.team.size} of 3 players`), sc.prestige ? X(sc.prestige.label) : ""].filter(Boolean).join(" • ");
    },
    parts: (v) => {
      const b = v && v.scene && v.scene.board;
      if (!b) return [];
      return [{ id: "team", title: b.club ? L("Verein", "Club") : L("Team", "Team") }, ...(b.market ? [{ id: "market", title: L("Spieler suchen", "Find players"), badge: (b.market.review && b.market.review.answer) || (b.market.tryout && b.market.tryout.done) ? 1 : 0 }] : []), ...(b.team.former.length ? [{ id: "former", title: L("Alte Mitspieler", "Old teammates") }] : [])];
    },
    view(v, part, page) {
      const b = v.scene.board;
      if (part === "market" && b.market) return marketPart(v, page);
      if (part === "former") {
        const ld = ig.listDetail({ id: "road/former", items: b.team.former, key: (p) => p.name, row: (p) => ({ art: face(member(p.name)), title: p.name, sub: p.club || T("Ohne Verein", "Free agent"), side: T(`${p.played} Serien`, `${p.played} series`) }), detail: (p) => [ig.panel(null, who(face(member(p.name), false, 84), p.name, p.club || T("Ohne Verein", "Free agent")), ig.kv([[L("Zusammen gespielt", "Played together"), T(`${p.played} Serien`, `${p.played} series`)]])), p.thank ? go("road/thank", "star", L("Danke sagen", "Say thanks"), press(page, { ...p.thank, label: L("Danke sagen", "Say thanks") })) : note(L("Du hast dich bedankt.", "You said thanks.")), btns(ig.btn2("road/former/who", "user", L("Profil", "Profile"), () => R().player(p.name)))], run: () => toRight([]) });
        return { left: { nodes: ig.scroll("road/former", ld.list) }, right: { nodes: ld.detail } };
      }
      return b.club ? clubPart(v, page) : teamPart(v, page);
    },
  });

  // ------------------------------------------------------------------ Career

  const LEVELS = ["Unknown", "Local Grinder", "Grassroots Name", "Bubble Prospect", "RLCS Contender", "Tier-2 Threat", "Main Event Pro", "Global Elite"];
  const GOAL = {
    club: [L("Vertrag bei einem starken Verein", "A contract with a strong club"), (g) => (g.have ? T(`Platz ${g.have} der Region, nötig Top ${g.need}`, `Place ${g.have} in the region, top ${g.need} needed`) : T("kein Verein", "no club"))],
    rating: [L("Wertung und MMR eines Profis", "The rating and MMR of a pro"), (g) => `${g.have} / ${g.need} OVR · ${num(g.mmr)} / ${num(g.needMmr)} MMR`],
    result: [L("Ein Ergebnis gegen Profis", "A result against pros"), (g) => (g.have ? `Top ${g.have}` : T(`Top ${g.need} in der RLCS oder ein Cup der Stufe B`, `Top ${g.need} in the RLCS or a B-Tier cup`))],
    name: [L("Ein Name in der Szene", "A name in the scene"), (g) => X(LEVELS[g.have - 1])],
  };
  function standingPart(v, page) {
    const sc = v.scene;
    const b = sc.board;
    const now = (sc.standing && sc.standing.level) || 1;
    const seen = sc.wikiUnlocked || sc.club;
    const pro = sc.pro || {};
    const games = (sc.rankedGamesPlayed || 0) + ((sc.six && sc.six.totalPlayed) || 0) + (sc.cupGames || 0);
    const items = [
      { k: "level", title: L("Dein Ansehen", "Your standing"), sub: X(LEVELS[now - 1]), icon: "star" },
      { k: "ratings", title: L("Deine Werte", "Your ratings"), sub: sc.mmr2 ? `2v2 ${rankOf(sc.mmr2, 2)}` : "", icon: "medal" },
      pro.goals || pro.done ? { k: "pro", title: L("Bis zum Profi", "Until you are a pro"), sub: pro.done ? T("Geschafft", "Done") : `${pro.goals.filter((g) => g.met).length} / ${pro.goals.length}`, icon: "target" } : { k: "scouts", title: seen ? L("Dein Rating", "Your rating") : L("Was Scouts schätzen", "What scouts think"), sub: seen ? `OVR ${sc.officialOvr || v.level || "–"}` : T(`${Math.min(3, games)} von 3 Spielen gesehen`, `${Math.min(3, games)} of 3 games seen`), icon: "search" },
      { k: "h", head: L("Was du Vereinen zeigst", "What you show to clubs") },
      ...(b.portfolio.length ? b.portfolio.map((x) => ({ k: "s:" + x.id, show: x, title: x.title, sub: `${day(x.date)}  ·  ${x.place === 1 ? T("Gewonnen", "Won") : `Top ${x.place}`}`, icon: "trophy" })) : [{ k: "none", title: L("Noch kein Nachweis", "No proof yet"), sub: L("Spiel einen Cup zu Ende", "Finish a cup"), icon: "trophy" }]),
    ];
    const ld = ig.listDetail({
      id: "road/standing",
      items,
      key: (x) => x.k,
      head: (x) => x.head,
      row: (x) => ({ art: ctx.icon(x.icon, 32), title: x.title, sub: x.sub }),
      detail: (x) => {
        if (x.show) {
          const s = x.show;
          return [ig.panel(null, name(s.title), ig.kv([[L("Datum", "Date"), day(s.date)], [L("Ergebnis", "Result"), s.place === 1 ? T("Gewonnen", "Won") : `Top ${s.place}`], s.sent ? [L("Liegt bei Scouts", "With scouts"), until(s.sent)] : null, [L("Öffentlich", "Public"), s.open ? T("Ja", "Yes") : T("Nein", "No")]])), offers(page, [s.sent ? null : { ...s.send, main: true, label: L("An Scouts schicken", "Send to scouts") }, s.open ? null : { ...s.publish, label: L("Veröffentlichen", "Publish") }], "road/show"), btns(ig.btn2("road/show/run", "trophy", L("Der ganze Cup", "The whole cup"), () => page.open({ kind: "run", x: String(s.id).split("/")[0] })))];
        }
        if (x.k === "ratings") return [ig.panel(null, ratings(sc)), ig.panel(null, ig.kv([[L("Form", "Form"), `${(sc.standing && sc.standing.form) || 65} / 100`], [L("Bekanntheit", "Buzz"), `${Math.round((sc.standing && sc.standing.buzz) || 0)} / 100`], [L("Preisgeld bisher", "Prize money so far"), R().money(sc.cash)], ["Liquipedia", sc.wikiUnlocked ? T("eigene Seite", "own page") : T("noch keine Seite", "no page yet")]]))];
        if (x.k === "scouts") return [seen ? ig.panel(null, ig.big([{ label: "OVR", value: String(sc.officialOvr || v.level || "–"), sub: T("offiziell bewertet", "officially rated") }])) : null, (sc.scoutEvals || []).length ? h("div", { class: "g-cards g-rows" }, sc.scoutEvals.map((s, i) => ig.row({ i, title: s.club, sub: `${X(s.focus)} · ${X(s.next)}`, side: h("b", null, String(s.ovr)) }))) : seen ? null : ig.panel(null, note(L("Spiel drei Matches in Ranked, 6Mans oder einem Cup. Danach geben die ersten Scouts eine Einschätzung ab.", "Play three matches in Ranked, 6Mans or a cup. Then the first scouts give an estimate.")))];
        if (x.k === "pro") return pro.done ? [ig.panel(R().fmtDateShort(pro.done.date), name(T("Road to Pro abgeschlossen", "Road to Pro complete")), say(L(`Nach ${num(pro.done.days)} Tagen, bei ${pro.done.club}.`, `After ${num(pro.done.days)} days, at ${pro.done.club}.`)))] : [h("div", { class: "g-cards g-rows" }, pro.goals.map((g, i) => ig.row({ i, art: ctx.icon(g.met ? "check" : "target", 30), title: X(GOAL[/** @type {keyof typeof GOAL} */ (g.id)][0]), sub: GOAL[/** @type {keyof typeof GOAL} */ (g.id)][1](g) })))];
        if (x.k === "none") return ig.panel(null, note(L("Jeder Cup, den du zu Ende spielst, wird hier zu einem Nachweis für Vereine.", "Every cup you finish becomes proof for clubs here.")));
        return ig.panel(L("Dein Ansehen in der Szene", "Your standing in the scene"), ig.kv(LEVELS.map((l, i) => [X(l), i + 1 === now ? T("hier stehst du", "you are here") : i + 1 < now ? ctx.icon("check", 22) : "", i + 1 === now ? "good" : ""])));
      },
      run: () => toRight([]),
    });
    return { left: { nodes: ig.scroll("road/standing", ld.list) }, right: { nodes: ig.scroll("road/standing/r", ld.detail) } };
  }

  const TRIAL = [L("Mit der ersten Mannschaft", "With the first team"), L("Mit der Rotation", "With the rotation"), L("Unter Druck", "Under pressure"), L("Mit der geplanten Aufstellung", "With the projected line-up")];
  const ROWS = [["kind", L("Was es ist", "What it is")], ["sure", L("Sicher", "Guaranteed")], ["bonus", L("Bonus", "Bonus")], ["role", L("Rolle", "Role")], ["term", L("Laufzeit", "Term")], ["who", L("Wer mitkommt", "Who comes along")], ["duty", L("Bedingung", "Condition")], ["orgless", L("Cups ohne Organisation", "Cups without an organisation")]];
  function offersPart(v, page) {
    const b = v.scene.board;
    const items = [...(v.invite ? [{ k: "invite", invite: v.invite }] : []), ...(v.trial ? [{ k: "trial", trial: v.trial }] : []), ...b.offers.map((o) => ({ k: "o" + o.id, o }))];
    if (!items.length) return { left: { nodes: ig.empty("briefcase", L("Gerade kein Angebot", "No offer right now"), b.club ? L("Du stehst unter Vertrag. Neue Angebote kommen über den Verein.", "You are under contract. New offers come through the club.") : L("Vereine achten auf Ranked, 6Mans und vor allem auf Cups.", "Clubs watch Ranked, 6Mans and above all cups.")) }, bar: b.club ? null : { say: [], cta: { key: "road/offers/cups", first: true, icon: "trophy", title: L("Cups ansehen", "Look at the cups"), run: () => R().go({ tab: "cups" }) } } };
    const act = (action, payload) => run(page, () => R().act(action, payload));
    const ld = ig.listDetail({
      id: "road/offers",
      items,
      key: (x) => x.k,
      row: (x) => (x.o ? { art: ctx.icon("briefcase", 32), title: X(x.o.name), sub: x.o.kind ? X(x.o.kind) : "", side: x.o.until ? soon(x.o.until) : "" } : x.invite ? { art: ctx.icon("inbox", 32), title: x.invite.club, sub: L("Einladung zum Probetraining", "Invitation to a trial"), side: soon(x.invite.expires) } : { art: ctx.icon("target", 32), title: x.trial.club, sub: L("Probetraining", "Trial"), side: until(x.trial.expires) }),
      detail: (x) => {
        if (x.invite) return [ig.panel(soon(x.invite.expires), name(T(`Einladung von ${x.invite.club}`, `Invitation from ${x.invite.club}`)), note(L("Vier Tests, zwei Siege reichen. Eine Absage kostet dich 30 Tage bei diesem Verein.", "Four tests, two wins are enough. Declining costs you 30 days with this club.")), x.invite.evalOvr ? ig.kv([[L("Ihre Einschätzung", "Their estimate"), String(x.invite.evalOvr)]]) : null), go("road/invite/yes", "check", L("Annehmen", "Accept"), act("accept")), btns(ig.btn2("road/invite/no", "close", L("Ablehnen", "Decline"), act("decline")))];
        if (x.trial) {
          const tr = x.trial;
          const step = tr.step || 0;
          return [
            ig.panel(until(tr.expires), name(T(`Probetraining bei ${tr.club}`, `Trial with ${tr.club}`)), ig.kv([...TRIAL.map((s, i) => [X(s), i < step ? T("gespielt", "played") : i === step ? T("als Nächstes", "next") : "–", i === step ? "good" : ""]), [L("Siege", "Wins"), T(`${tr.wins || 0} von 2 nötigen`, `${tr.wins || 0} of 2 needed`)]])),
            go("road/trial/rl", "play", L("Spielen", "Play"), act("play", { how: "rl" }), { off: !tr.canPlay, sub: "Rocket League" }),
            btns(ig.btn2("road/trial/step", "forward", L("Test simulieren", "Simulate this test"), act("play", { how: "sim", step: true })), ig.btn2("road/trial/all", "forward", L("Alle simulieren", "Simulate them all"), act("play", { how: "sim" })), ig.btn2("road/trial/no", "close", L("Abbrechen", "Walk away"), async () => (await ig.more.ask(T("Probetraining abbrechen?", "Walk away from the trial?"), T(`${tr.club} meldet sich danach 30 Tage nicht.`, `${tr.club} will stay away for 30 days.`), T("Abbrechen", "Walk away"), true)) && act("decline")())),
          ];
        }
        const o = x.o;
        return [ig.panel(o.until ? soon(o.until) : null, name(X(o.name)), ig.kv(ROWS.map(([k, label]) => (o[/** @type {string} */ (k)] ? [label, X(o[/** @type {string} */ (k)])] : null)))), offers(page, o.actions.map((a) => ({ ...a, askTitle: L(`${X(o.name)}: unterschreiben?`, `${X(o.name)}: sign?`), askText: o.duty })), "road/offer")];
      },
      run: () => toRight([]),
    });
    return { left: { nodes: ig.scroll("road/offers", ld.list) }, right: { nodes: ig.scroll("road/offers/r", ld.detail) } };
  }

  function moneyPart(v, page) {
    const sc = v.scene;
    const b = sc.board;
    const d = b.deals;
    return {
      left: { title: L("Einnahmen", "Income"), nodes: d.ledger.length ? ig.scroll("road/money", h("div", { class: "g-cards g-rows" }, d.ledger.map((x, i) => ig.row({ key: "road/money/" + i, i, first: !i, title: X(x.reason), sub: `${R().fmtDateShort(x.date)}${x.shares ? "  ·  " + x.shares.map((s) => `${s.name} ${R().money(s.amount)}`).join(", ") : ""}`, side: h("b", { class: "g-up" }, R().money(x.amount)), run: x.run ? () => page.open({ kind: "run", x: x.run }) : null })))) : ig.empty("coin", L("Noch kein Geld verdient", "No money earned yet"), L("Preisgeld gibt es ab den ersten Plätzen in jedem Cup.", "Every cup pays its top places.")) },
      right: {
        nodes: [
          ig.panel(null, ig.big([{ label: L("Gesamt verdient", "Earned in total"), value: R().money(sc.cash) }])),
          d.org ? ig.panel(d.org.until ? until(d.org.until) : null, name(d.org.name), ig.kv([[L("Ziel", "Goal"), X(d.org.goal)], [L("Bonus", "Bonus"), d.org.paid ? T(`${R().money(d.org.bonus)}, ausgezahlt`, `${R().money(d.org.bonus)}, paid`) : R().money(d.org.bonus), d.org.paid ? "good" : ""]])) : null,
          d.partner ? ig.panel(until(d.partner.until), name(T("Partner", "Partner")), ig.kv([[L("$200 für einen 3v3-Cup", "$200 for one 3v3 cup"), d.partner.paid ? T("ausgezahlt", "paid") : T("noch offen", "still open"), d.partner.paid ? "good" : ""]])) : null,
          !d.org && !d.partner ? ig.panel(L("Verträge", "Contracts"), note(b.club ? L(`Du stehst bei ${b.club.name} unter Vertrag.`, `You are under contract with ${b.club.name}.`) : L("Du hast keinen laufenden Vertrag mit einer Organisation oder einem Partner.", "You have no running contract with an organisation or a partner."))) : null,
        ],
      },
    };
  }

  function storyPart(v, page) {
    const b = v.scene.board;
    const c = b.chronicle;
    const sec2 = (k, head, list) => (list.length ? [{ k, head }, ...list] : []);
    const items = [
      ...(c.rumor ? [{ k: "rumor", rumor: c.rumor }] : []),
      ...sec2("h1", L("Rivalen", "Rivals"), b.rivals.map((x) => ({ k: "r:" + x.name, rival: x }))),
      ...sec2("h2", L("Verlauf", "Timeline"), c.log.map((x, i) => ({ k: "l" + i, log: x }))),
      ...c.past.flatMap((x) => sec2(`h${x.season}/${x.split}`, T(`Saison ${x.season}, Split ${x.split}`, `Season ${x.season}, split ${x.split}`), x.items.map((m, i) => ({ k: `p${x.season}/${x.split}/${i}`, m })))),
    ];
    if (!items.length) return { left: { nodes: ig.empty("calendar", L("Deine Geschichte beginnt mit dem ersten Tag", "Your story starts with the first day"), "") } };
    const ld = ig.listDetail({
      id: "road/story",
      items,
      key: (x) => x.k,
      head: (x) => x.head,
      row: (x) => (x.rumor ? { art: ctx.icon("chat", 30), title: L("Ein Gerücht über dich", "A rumour about you"), sub: until(x.rumor.until), side: chip(L("Neu", "New"), "hot") } : x.rival ? { art: ctx.icon("users", 30), title: x.rival.name, side: `${x.rival.w} – ${x.rival.l}` } : x.log ? { title: X(x.log.text), sub: day(x.log.date), side: x.log.run ? ctx.icon("chevron", 22) : null, cls: "cr-slim" } : moment(x.m)),
      detail: (x) =>
        x.rumor
          ? [ig.panel(until(x.rumor.until), say(x.rumor.text)), offers(page, x.rumor.actions, "road/rumor")]
          : x.rival
            ? ig.panel(null, name(x.rival.name), ig.big([{ label: L("Deine Siege", "Your wins"), value: x.rival.w }, { label: L("Ihre Siege", "Their wins"), value: x.rival.l }]), ig.line(L("Drück darauf für alle Treffen", "Press it for every meeting"), "dim"))
            : x.log
              ? ig.panel(day(x.log.date), ig.line(X(x.log.text)), x.log.run ? ig.line(L("Drück darauf für den ganzen Cup", "Press it for the whole cup"), "dim") : null)
              : ig.panel(day(x.m.date), name(X(x.m.title)), ig.line(X(x.m.text))),
      run: (x) => {
        const id = x.log ? x.log.run : x.m && x.m.ref && x.m.ref.run;
        if (x.rival) page.open({ kind: "rival", x: x.rival.name });
        else if (id) page.open({ kind: "run", x: id });
        else toRight([]);
      },
    });
    return { left: { nodes: ig.scroll("road/story", ld.list) }, right: { nodes: ig.scroll("road/story/r", ld.detail) } };
  }

  own("career", "road-to-pro.career", {
    title: L("Karriere", "Career"),
    sub: (v) => {
      const sc = v && v.scene;
      return sc ? [sc.name, T(`${sc.age} Jahre`, `aged ${sc.age}`), `${sc.region}${sc.subRegion && sc.subRegion !== sc.region ? ` (${sc.subRegion})` : ""}`, sc.standingInfo ? X(sc.standingInfo.label) : ""].filter(Boolean).join(" • ") : "";
    },
    parts: (v) => [{ id: "standing", title: L("Ansehen", "Standing") }, { id: "offers", title: L("Angebote", "Offers"), badge: v && v.scene ? (v.invite ? 1 : 0) + (v.trial ? 1 : 0) + (v.offer ? 1 : 0) + (v.scene.orgPickupOffers || []).length : 0 }, { id: "money", title: L("Geld", "Money") }, { id: "story", title: L("Geschichte", "Story") }],
    view: (v, part, page) => (part === "offers" ? offersPart(v, page) : part === "money" ? moneyPart(v, page) : part === "story" ? storyPart(v, page) : standingPart(v, page)),
  });

  /** the cup of the day, for the Play menu (home.js): { title, sub, run } or null */
  ig.roadToday = () => {
    if (!shown()) return null;
    const due = safe(() => board().mine.find((x) => x.due), null);
    return due ? { title: due.title, sub: due.opponent ? "vs " + due.opponent : X(due.stage || ""), run: () => R().go({ tab: "cups", event: due.id }) } : null;
  };
};
