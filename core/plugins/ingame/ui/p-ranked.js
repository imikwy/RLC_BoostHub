"use strict";

/**
 * What belongs to Ranked besides the page itself (ranked.js): the party with its invites, your matches and seasons,
 * the season's rewards, scrims, and the search in a co-op friend's career. In the hub these are windows and bars; here
 * they are pages over the Ranked page (ig.own with over). The data and every action come from the ranked plugin.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.kit || !ig.more) return;
  const { h, L, t } = ig;
  const { deep, who, show } = ig.kit;
  const { go, btns, chip } = ig.more;
  const R = () => RLC.ranked;
  const P = () => RLC.ranked.party;
  const n0 = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : Math.round(Number(n)).toLocaleString("en-US"));
  const sign = (n) => (n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "±0");
  const delta = (n) => h("b", { class: n >= 0 ? "g-up" : "g-down" }, sign(n));
  const vs = (m) => `${m}v${m}`;
  const emblem = (tier, size) => R().emblem(tier == null ? -1 : tier, size);
  /** the page shows a moment later what an action changed */
  const again = (page) => (ig.rankedLoad(), page.load());

  // ------------------------------------------------------------------ the party: who is in it, who can come

  let askFor = 0;
  const party = deep(
    ig.own("over.party", {
      over: true,
      place: "ranked",
      title: L("Party", "Party"),
      sub: (v) => {
        const r = v[2] || v[3];
        return t(L("{n} Einladungen übrig heute", "{n} invites left today"), { n: r && r.asks ? r.asks.left : 0 });
      },
      every: 8000,
      load: async () => {
        const [view, two, three] = await Promise.all([R().view(), P().list(2), P().list(3)]);
        return { view, 2: two, 3: three };
      },
      sig: (v) => [v.view && v.view.party, v[2] && v[2].list, v[3] && v[3].list],
      parts: (v) => {
        if (askFor) {
          party.part = String(askFor);
          askFor = 0;
        }
        return [v.view && v.view.party ? { id: "now", title: L("Deine Party", "Your party") } : null, { id: "2", title: "2v2" }, { id: "3", title: "3v3" }].filter(Boolean);
      },
      view: (v, part, page) => (part === "now" ? partyNow(v) : people(v[/** @type {2} */ (Number(part))], Number(part), page)),
    })
  );
  function partyNow(v) {
    // rank and MMR of a mate are in the lists of who can come
    const known = new Map([...((v[3] && v[3].list) || []), ...((v[2] && v[2].list) || [])].map((x) => [x.id, x]));
    const p = { ...v.view.party, mates: v.view.party.mates.map((m) => ({ ...(known.get(m.id) || {}), ...m })) };
    const ld = ig.listDetail({
      id: "pty/now",
      items: p.mates,
      key: (m) => String(m.id != null ? m.id : m.name),
      row: (m) => ({ art: emblem(m.tier, 44), title: m.name, sub: m.coop ? P().coopLine(m) : `${t(L("Chemie", "Chemistry"))} ${sign(Math.round(m.chem || 0))}`, side: !m.coop || R().coopReady(m) ? chip(L("Bereit", "Ready"), "good") : chip(L("Wartet", "Waiting"), "warn") }),
      detail: (m) => ig.panel(null, who(emblem(m.tier, 74), m.name, m.coop ? "Co-op" : m.org || ""), ig.kv([m.mmr != null ? ["MMR", n0(m.mmr)] : null, m.coop ? null : [L("Chemie", "Chemistry"), `${sign(Math.round(m.chem || 0))}  ·  ${P().chemLabel(m.chem)}`], [L("Heute zusammen", "Together today"), `${p.w || 0} – ${p.l || 0}`]])),
    });
    return {
      left: { nodes: ld.list },
      right: { nodes: [ld.detail, go("pty/leave", "exit", L("Party verlassen", "Leave the party"), async () => (await R().call("partyLeave")) && (ig.rankedLoad(), ig.leaveOver()), { soft: true }), ig.line(L("Die Party endet mit dem Tag.", "The party ends with the day."), "dim")] },
    };
  }
  const GROUPS = [
    [L("Co-op-Freunde", "Co-op friends"), (x) => x.coop],
    [L("Dein Team", "Your team"), (x) => !x.coop && x.club],
    [L("Folgen dir auf Y", "Follow you on Y"), (x) => !x.coop && !x.club && x.follows],
    [L("Ranked-Freunde und Partner", "Ranked friends and partners"), (x) => !x.coop && !x.club && !x.follows],
  ];
  function people(r, mode, page) {
    if (!r) return { left: { nodes: ig.empty("users", L("Gerade geht keine Party", "No party right now")) } };
    const items = GROUPS.flatMap(([title, f], i) => {
      const list = r.list.filter(f);
      return list.length ? [{ id: "h" + i, head: title }, ...list] : [];
    });
    if (!items.length) return { left: { nodes: ig.empty("users", L("Noch niemand", "Nobody yet"), L("Spiel Ranked mit Profis oder mit deinem Team: dann kannst du sie einladen.", "Play ranked with pros or with your team: then you can invite them.")) } };
    const can = (x) => x.status === "ok" && (x.coop || (r.asks && r.asks.left > 0));
    const invite = async (x) => {
      if (!can(x)) return ctx.ui.toast(x.status === "ok" ? t(L("Heute hast du keine Einladungen mehr", "No invites left today")) : P().why(x.status), "info");
      const a = await R().call("partyInvite", { pid: x.id, mode });
      if (!a) return;
      if (a.pending) ctx.ui.toast(t(L("Einladung an {name} geschickt", "Invite sent to {name}"), { name: a.name }), "success");
      else if (a.yes) ctx.ui.toast(t(L("{name} ist dabei", "{name} is in"), { name: a.name }), "success");
      else {
        ctx.ui.toast(`${t(L("{name} sagt ab.", "{name} says no."), { name: a.name })} ${P().why(a.why)}`, "error");
        return again(page);
      }
      ig.rankedLoad();
      ig.leaveOver();
    };
    const line = (x) =>
      x.coop
        ? `Co-op  ·  ${x.online ? "online" : "offline"}`
        : [x.org || t(L("Ohne Verein", "Free agent")), x.friend ? t(L("Freund", "Friend")) : "", x.pal ? t(L("zusammen {w} – {l}", "together {w} – {l}"), { w: x.pal.w, l: x.pal.l }) : ""].filter(Boolean).join("  ·  ");
    const ld = ig.listDetail({
      id: "pty/" + mode,
      items,
      key: (x) => String(x.id),
      head: (x) => x.head,
      row: (x) => ({ art: emblem(x.tier, 44), title: x.name, sub: line(x), cls: can(x) ? "" : "s-off", side: x.status === "ok" ? h("b", { class: "tl-money" }, n0(x.mmr)) : ctx.icon("close", 22) }),
      detail: (x) => [
        ig.panel(null, who(emblem(x.tier, 74), x.name, line(x)), ig.kv([["MMR", x.gap == null ? n0(x.mmr) : `${n0(x.mmr)}  (${sign(x.gap)})`], x.coop ? null : [L("Chemie", "Chemistry"), `${sign(Math.round(x.chem || 0))}  ·  ${P().chemLabel(x.chem)}`], x.official ? [L("Heute", "Today"), L("Hat ein Match", "Has a match")] : null, x.far3 ? ["3v3", L("Nur zu dritt", "Only as a trio")] : null])),
        go("pty/ask", "plus", x.status === "ok" ? L("Einladen", "Invite") : L("Geht gerade nicht", "Not right now"), () => invite(x), { off: !can(x), sub: x.status === "ok" ? vs(mode) : P().why(x.status) }),
      ],
      run: invite,
    });
    return { left: { nodes: ig.scroll("pty/" + mode, ld.list) }, right: { nodes: ld.detail } };
  }
  /** @param {number} [mode] 2 or 3: who can come; without it the party itself */
  ig.partyPage = (mode) => {
    askFor = mode || 0;
    party.part = "now";
    party.show();
  };

  // ------------------------------------------------------------------ your matches and seasons

  const STAT = [["goals", L("Tore", "Goals")], ["assists", L("Vorlagen", "Assists")], ["saves", L("Paraden", "Saves")], ["shots", L("Schüsse", "Shots")]];
  const score = (g) => (Array.isArray(g.score) ? `${g.score[0]} – ${g.score[1]}${g.ot ? "  OT" : ""}` : "");
  const history = deep(
    ig.own("over.ranked-log", {
      over: true,
      place: "ranked",
      title: L("Letzte Matches", "Match history"),
      sub: (v) => t(L("Heute {g} von {n} Spielen", "{g} of {n} games today"), { g: v.games, n: v.limit }),
      every: 30000,
      load: () => R().view(),
      sig: (v) => [(v.log || []).length, v.games, v.sims],
      parts: () => [{ id: "games", title: L("Matches", "Matches") }, { id: "now", title: L("Diese Saison", "This season") }, { id: "past", title: L("Frühere Saisons", "Past seasons") }],
      view: (v, part) => (part === "now" ? seasonView(v) : part === "past" ? pastView(v) : gamesView(v)),
    })
  );
  function gamesView(v) {
    if (!(v.log || []).length) return { left: { nodes: ig.empty("calendar", L("Noch keine Spiele", "No games yet")) } };
    const ld = ig.listDetail({
      id: "rlog/g",
      items: v.log.map((g, i) => ({ ...g, i })),
      key: (g) => String(g.i),
      row: (g) => ({ art: h("b", { class: g.won ? "g-up" : "g-down" }, t(g.won ? L("S", "W") : L("N", "L"))), title: `${vs(g.mode)}  ·  ${score(g)}`, sub: g.opps.map((o) => o.name).join(", "), side: delta(g.delta) }),
      detail: (g) => [
        ig.panel(vs(g.mode), ig.big([{ label: g.won ? L("Sieg", "Win") : L("Niederlage", "Loss"), value: score(g) || "–" }, { label: "MMR", value: sign(g.delta), cls: g.delta >= 0 ? "g-up" : "g-down" }]), ig.kv([[L("Gegner", "Opponents"), g.opps.map((o) => o.name).join(", ")], g.pl ? [L("Rang", "Rank"), L("Platzierung", "Placement")] : g.mmr != null ? ["MMR", n0(g.mmr)] : null, g.bonus ? [L("Serien-Bonus", "Streak bonus"), "+" + g.bonus] : null, [L("Gespielt", "Played"), g.how === "sim" ? L("Simuliert", "Simulated") : g.ff ? L("Rocket League, aufgegeben", "Rocket League, forfeit") : "Rocket League"]])),
        g.line && g.line.goals != null ? ig.panel(L("Deine Zahlen", "Your numbers"), ig.kv(STAT.map(([k, label]) => (g.line[k] == null ? null : [label, String(g.line[k])])))) : null,
      ],
    });
    return { left: { nodes: ig.scroll("rlog/g", ld.list) }, right: { nodes: ld.detail } };
  }
  function seasonView(v) {
    const ld = ig.listDetail({
      id: "rlog/s",
      items: [1, 2, 3],
      key: String,
      row: (m) => {
        const x = v.modes[m] || {};
        const ok = x.placement && x.placement.done;
        return { art: emblem(ok ? x.tier : -1, 50), title: ig.rankedName(m), sub: ok ? R().rankLabel(x.tier, x.div) : x.mmr == null ? L("Noch nicht gespielt", "Not played yet") : t(L("Platzierung {a} von {b}", "Placement {a} of {b}"), { a: x.placement.played, b: x.placement.of }), side: h("b", { class: "tl-money" }, ok ? n0(x.mmr) : "–") };
      },
      detail: (m) => {
        const x = v.modes[m] || {};
        const ok = x.placement && x.placement.done;
        const region = x.regionPos ? `#${n0(x.regionPos)} ${t(R().boards.REGION[x.region] || "")}` : null;
        return ig.panel(vs(m), show(emblem(ok ? x.tier : -1, 120), ok ? R().rankLabel(x.tier, x.div) : L("Nicht platziert", "Unranked"), ok ? `${n0(x.mmr)} MMR` : ""), ig.kv([[L("Bilanz", "Record"), `${x.w || 0} – ${x.l || 0}`], x.streak ? [L("Serie", "Streak"), t(x.streak > 0 ? L("{n} Siege", "{n} wins") : L("{n} Niederlagen", "{n} losses"), { n: Math.abs(x.streak) })] : null, ok ? [L("Weltweit", "Worldwide"), x.pos ? "#" + n0(x.pos) : "–"] : null, ok && region ? [L("Region", "Region"), region] : null, ok && x.peak ? [L("Bestwert", "Peak"), R().boards.peakText(x.peak, x.peakRank)] : null, x.bonus ? [L("Serien-Bonus", "Streak bonus"), `+${x.bonus} MMR`] : null]));
      },
    });
    const day = ig.panel(L("Heute", "Today"), ig.kv([[L("Spiele", "Games"), `${v.games} / ${v.limit}`], [L("Simulationen übrig", "Sims left"), String(Math.max(0, (v.simCap || 0) - (v.sims || 0)))], v.fatigue != null ? [L("Müdigkeit", "Fatigue"), String(v.fatigue)] : null]));
    return { left: { nodes: [ld.list, h("div", { class: "tl-top" }), day] }, right: { nodes: ld.detail } };
  }
  function pastView(v) {
    if (!(v.seasons || []).length) return { left: { nodes: ig.empty("medal", L("Die erste Saison läuft", "The first season is running"), L("An ihrem Ende kommen deine Endränge hierher.", "At its end your final ranks show here.")) } };
    const won = (n) => (v.rewards || []).filter((r) => r.s === n);
    const label = (r) => (r.kind === "level" ? R().levelName(r.tier) : `${vs(r.mode)}  ·  ${r.kind === "rank" ? R().rankLabel(r.tier, 0, false) : r.kind === "no1" ? "#1" : r.kind === "top10" ? "Top 10" : "Top 100"}`);
    const ld = ig.listDetail({
      id: "rlog/p",
      items: v.seasons,
      key: (s) => String(s.s),
      row: (s) => ({ art: emblem(Math.max(-1, ...Object.values(s.m).map((x) => x[2])), 50), title: `${t(L("Saison", "Season"))} ${s.s}`, sub: Object.entries(s.m).map(([m, x]) => `${vs(m)} ${x[2] >= 0 ? R().rankLabel(x[2], 0, false) : "–"}`).join("  ·  ") }),
      detail: (s) => [
        ig.panel(`${t(L("Saison", "Season"))} ${s.s}`, Object.entries(s.m).map(([m, x]) => ig.row({ art: emblem(x[2], 44), title: ig.rankedName(Number(m)), sub: x[2] >= 0 ? R().rankLabel(x[2], 0, false) : L("Nicht platziert", "Unranked"), side: x[3] ? "#" + n0(x[3]) : "" }))),
        won(s.s).length ? ig.panel(L("Belohnungen", "Rewards"), h("div", { class: "rx-won" }, won(s.s).map((r) => chip(label(r), "good")))) : null,
      ],
    });
    return { left: { nodes: ig.scroll("rlog/p", ld.list) }, right: { nodes: ld.detail } };
  }
  ig.rankedLog = () => history.show();

  // ------------------------------------------------------------------ the season's rewards

  const TIER = { gold: 6, diamond: 12, champion: 15, gc: 18, ssl: 21 };
  const rewards = ig.own("over.rewards", {
    over: true,
    place: "ranked",
    title: L("Belohnungen", "Rewards"),
    sub: (v) => (v.ranked ? `${t(L("Saison", "Season"))} ${v.ranked.n}` : ""),
    every: 60000,
    load: () => R().view(),
    sig: (v) => v.ranked && v.ranked.rewards,
    view(v) {
      const rw = v.ranked && v.ranked.rewards;
      if (!rw) return { left: { nodes: ig.empty("medal", L("Diese Saison hat keine Belohnungen", "This season has no rewards")) } };
      const nameOf = (r) => (r.level != null ? R().levelName(TIER[r.id]) : t(r.id === "top1" ? L("Nummer 1", "Number 1") : r.id === "top10" ? L("Top 10", "Top 10") : L("Top 100", "Top 100")));
      const art = (r, size) => (r.level != null ? emblem(TIER[r.id], size) : h("b", { class: "rx-top" }, r.id === "top1" ? "#1" : r.id === "top10" ? "10" : "100"));
      // the title in the colour it has under your name in Rocket League
      const plate = (text, x) => h("b", { class: "rx-plate", style: { color: /^[0-9A-Fa-f]{6}$/.test(x.color || "") ? "#" + x.color : "", textShadow: /^[0-9A-Fa-f]{6}$/.test(x.glow || "") && x.glow !== "000000" ? `0 0 12px #${x.glow}` : "" } }, text);
      const ld = ig.listDetail({
        id: "rrw",
        items: rw.rows,
        key: (r) => r.id,
        row: (r) => ({ art: art(r, 48), title: nameOf(r), sub: r.need, side: r.got ? chip(L("Erreicht", "Reached"), "good") : null }),
        detail: (r) => [
          ig.panel(null, show(art(r, 120), nameOf(r), r.need)),
          ig.panel(L("Das bekommst du", "What you get"), r.title ? ig.kv([[L("Titel", "Title"), plate(r.title.text, r.title)]]) : null, r.tracker && rw.sample ? ig.kv([[L("Farbe deiner Zähler-Titel", "Colour of your tracker titles"), plate(rw.sample, r.tracker)]]) : null),
          ig.line(L("Am Saisonende bekommst du alles bis zur erreichten Stufe. Danach gibt es einen Soft Reset.", "At the season's end you get everything up to the level you reached. Then there is a soft reset."), "dim"),
        ],
      });
      return { left: { nodes: ig.scroll("rrw", ld.list) }, right: { nodes: ld.detail } };
    },
  });
  ig.rankedRewards = () => rewards.show();

  // ------------------------------------------------------------------ scrims

  const scrims = ig.own("over.scrims", {
    over: true,
    place: "ranked",
    title: L("Scrims", "Scrims"),
    sub: L("Training gegen andere Teams: kein MMR, aber Chemie und Vertrauen beim Coach", "Practice against other teams: no MMR, but chemistry and the coach's trust"),
    every: 8000,
    load: () => R().view(),
    sig: (v) => [v.scrims, !!v.pending],
    view(v, _, page) {
      const sc = v.scrims || { offers: [], log: [] };
      const items = [sc.next ? { ...sc.next, k: "next" } : null, ...sc.offers.map((o) => ({ ...o, k: "o" + o.id })), sc.log && sc.log[0] ? { ...sc.log[0], k: "last" } : null].filter(Boolean);
      if (!items.length) return { left: { nodes: ig.empty("dumbbell", L("Gerade kein Scrim", "No scrim right now")) } };
      const what = (x) => [x.mode ? vs(x.mode) : "", x.bestOf ? "Bo" + x.bestOf : "", x.date ? ig.date(x.date) : ""].filter(Boolean).join("  ·  ");
      const answer = (x, yes) => async () => (await R().call("scrimAnswer", { id: x.id, yes })) && again(page);
      const rl = sc.next && v.rl && v.rl[sc.next.mode];
      const ld = ig.listDetail({
        id: "scrims",
        items,
        key: (x) => x.k,
        row: (x) => ({ art: ctx.icon(x.k === "last" ? "calendar" : "dumbbell", 32), title: "vs " + x.club, sub: what(x), side: x.k === "last" ? h("b", { class: "tl-money" }, `${x.score[0]} – ${x.score[1]}`) : x.k === "next" ? chip(x.today ? L("Heute", "Today") : L("Geplant", "Planned"), "good") : chip(L("Anfrage", "Request"), "warn") }),
        detail: (x) => {
          if (x.k === "last") return ig.panel(L("Letztes Scrim", "Last scrim"), ig.big([{ label: "vs " + x.club, value: `${x.score[0]} – ${x.score[1]}`, sub: what(x) }]));
          if (x.k !== "next") return [ig.panel(L("Anfrage", "Request"), ig.line(t(L("{name} von {club} schlägt ein Scrim vor.", "{name} of {club} proposes a scrim."), { name: x.name, club: x.club })), ig.kv([[L("Wann", "When"), ig.date(x.date)], [L("Modus", "Mode"), `${vs(x.mode)}  ·  Bo${x.bestOf}`]])), go("scrims/yes", "check", L("Zusagen", "Accept"), answer(x, true)), btns(ig.btn2("scrims/no", "close", L("Absagen", "Decline"), answer(x, false)))];
          return [
            ig.panel(x.today ? L("Heute", "Today") : L("Geplant", "Planned"), ig.kv([[L("Gegner", "Opponent"), x.club], [L("Wann", "When"), ig.date(x.date)], [L("Modus", "Mode"), `${vs(x.mode)}  ·  Bo${x.bestOf}`]])),
            sc.live ? ig.inset(t(L("Läuft in Rocket League", "Live in Rocket League"))) : x.today ? go("scrims/play", "play", L("Spielen", "Play"), () => P().scrim("rl").then(() => again(page)), { off: !(rl && rl.ok) || !!v.pending, sub: "Rocket League" }) : null,
            x.today && !sc.live && !v.pending ? btns(ig.btn2("scrims/sim", "forward", L("Simulieren", "Simulate"), () => P().scrim("sim").then(() => again(page)))) : null,
          ];
        },
      });
      return { left: { nodes: ld.list }, right: { nodes: ld.detail } };
    },
  });
  ig.scrimsPage = () => scrims.show();

  // ------------------------------------------------------------------ in a co-op friend's party or career

  const PHASE = {
    idle: L("Warte, bis {host} die Suche startet", "Waiting for {host} to start the search"),
    searching: L("{host} sucht Gegner", "{host} is looking for opponents"),
    found: L("Match gefunden", "Match found"),
    starting: L("Das Match startet", "The match is starting"),
    playing: L("Ihr spielt in Rocket League", "You are playing in Rocket League"),
    result: L("Das Spiel ist vorbei", "The game is over"),
  };
  const leaveParty = async () => {
    await R().invoke("coopLeave").catch(() => null);
    ig.rankedLoad();
  };
  /** the Ranked page while you are in a friend's ranked party: the host searches, the numbers are the host's */
  ig.rankedGuest = (el, v) => {
    const fp = v.coopFriend;
    const host = fp.host || "?";
    const game = (fp.game && fp.game.state) || "off";
    const phase = t(PHASE[/** @type {keyof typeof PHASE} */ (fp.phase)] || PHASE.idle, { host });
    el.classList.add("g-two");
    el.append(ig.head("Ranked", t(L("Party von {host}", "{host}'s party"), { host }), () => ig.goBack()));
    el.append(
      h("div", { class: "g-left" }, ig.sec(fp.mode === 3 ? "3v3" : "2v2"), h("div", { class: "g-cards g-tight" }, (fp.mates || []).map((x, i) => ig.card({ key: "ranked/fp/" + i, i, first: !i, on: !!x.you, art: emblem(x.tier, 92), title: x.name || "?", plain: true, lines: [[x.host ? "Host" : "", x.you ? t(L("Du", "You")) : ""].filter(Boolean).join(" · ") || null, x.mmr != null ? `${R().rankLabel(x.tier, x.div)}  ·  ${n0(x.mmr)} MMR` : null], side: x.game === "ready" ? ig.tag(L("Bereit", "Ready")) : P().coopGame(x.game), run: () => {} }))))
    );
    el.append(
      h(
        "div",
        { class: "g-right" },
        ig.sec(L("Party", "Party")),
        ig.panel(null, ig.more.name(phase), ig.line(t(L("Die MMR zählt in der Karriere von {host}: beide Bildschirme zeigen dieselben Zahlen.", "The MMR counts in {host}'s career: both screens show the same numbers."), { host })), game === "busy" ? ig.line(L("Dein Rocket League ist noch in einem Spiel: geh ins Hauptmenü.", "Your Rocket League is still in a game: go to the main menu.")) : null, game === "failed" && fp.game.why ? ig.line(P().coopWhy(fp.game.why)) : null),
        btns(ig.btn2("ranked/fp/leave", "exit", L("Party verlassen", "Leave the party"), leaveParty))
      )
    );
    const ready = game === "ready";
    el.append(ig.bar([[t(L("Host: ", "Host: ")), h("strong", null, host)], fp.mode === 3 ? "3v3" : "2v2"], { key: "ranked/fp/game", icon: ready ? "check" : "play", title: ready ? L("Bereit", "Ready") : game === "starting" ? L("Startet …", "Starting …") : L("Rocket League öffnen", "Open Rocket League"), sub: ready ? t(L("{host} startet die Suche", "{host} starts the search"), { host }) : "", off: ready || game === "starting" || game === "busy", run: async () => (await R().invoke("coopGame").catch(() => null), ig.rankedLoad()) }));
  };
  /** your own search in the career of a friend you play with */
  let hostMode = 2;
  const hosted = ig.own("over.ranked-host", {
    over: true,
    place: "ranked",
    title: "Ranked",
    sub: (v) => (v.coopFriend ? t(L("In der Karriere von {host}", "In {host}'s career"), { host: v.coopFriend.host || "?" }) : ""),
    every: 3000,
    load: () => R().view(),
    sig: (v) => [v.coopFriend, hostMode],
    view(v, _, page) {
      const fp = v.coopFriend;
      if (!fp) return { left: { nodes: ig.empty("users", L("Du bist in keiner Karriere eines Freundes", "You are not in a friend's career")) } };
      const q = fp.queue && fp.queue.phase === "searching" ? fp.queue : null;
      const mode = q ? q.mode : hostMode;
      const ready = (fp.game && fp.game.state) === "ready";
      const clock = h("span", null, "");
      const tick = () => {
        const s = q ? Math.max(0, Math.floor((Date.now() - (Number(q.since) || Date.now())) / 1000)) : 0;
        clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      };
      if (q) {
        tick();
        const id = setInterval(() => (clock.isConnected ? tick() : clearInterval(id)), 500);
      }
      const drive = q ? ig.freeBtn() : null;
      if (drive) ig.search({ mode, t0: Number(q.since) || Date.now(), el: drive });
      const search = async () => {
        const r = q ? await R().invoke("coopUnqueue").catch(() => null) : await R().invoke("coopQueue", { mode }).catch(() => null);
        if (!q && (!r || !r.ok)) ctx.ui.toast(t(L("Die Suche ging nicht los", "The search did not start")), "error");
        page.load();
      };
      return {
        left: { title: L("Playlist wählen", "Choose playlist"), nodes: h("div", { class: "g-cards g-tight" }, [1, 2, 3].map((m, i) => ig.card({ key: "rhost/" + m, i, first: m === mode, on: m === mode, art: emblem(-1, 80), title: ig.rankedName(m), plain: true, lines: [], side: m === mode ? ig.tag(L("Gewählt", "Selected")) : t(L("Wählen", "Select")), run: () => q || ((hostMode = m), page.draw()) }))) },
        right: { title: L("So läuft es", "How it works"), nodes: ig.panel(null, ig.line(t(L("Wer in der Karriere von {host} dasselbe sucht und deine MMR hat, landet in deinem Match: mit dir oder gegen dich.", "Whoever in {host}'s career searches the same near your MMR lands in your match: with you or against you."), { host: fp.host || "?" }))) },
        bar: { more: drive ? [drive] : [], say: [[t(L("Karriere: ", "Career: ")), h("strong", null, fp.host || "?")]], cta: { key: "rhost/find", icon: q ? "close" : "search", busy: !!q, title: q ? L("Abbrechen", "Cancel") : L("Match suchen", "Find match"), sub: q ? clock : ready ? ig.rankedName(mode) : t(L("Dein Rocket League muss bereit sein", "Your Rocket League has to be ready")), off: !q && !ready, run: search } },
      };
    },
  });
  ig.rankedHost = () => hosted.show();
};
