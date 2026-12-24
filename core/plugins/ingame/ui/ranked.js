"use strict";

/** Ranked: the playlists on the left, your season on the right, the search at the bottom. While a match is searched
 *  the page stays as it is and the button counts; the found match has a screen of its own (versus.js). */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe } = ig;
  const R = () => RLC.ranked;
  const MODES = [1, 2, 3];
  const NAME = { 1: L("Solo-Duell", "Solo duel"), 2: L("Doppel", "Doubles"), 3: L("Standard", "Standard") };
  const nameOf = (m) => `${m}v${m} ${t(NAME[m])}`;
  /** big: "1v1 SOLO DUEL" */
  const bigName = (m) => `${m}v${m} ${t(NAME[m]).toUpperCase()}`;
  let mode = 0;
  /** @type {any} */ let view = null;
  let asked = 0;
  let loading = false;

  function load() {
    if (loading || !R()) return;
    loading = true;
    asked = Date.now();
    R().view().then((v) => (view = v), (e) => ctx.log.warn("ranked:", e)).finally(() => {
      loading = false;
      ig.sync();
    });
  }
  const modeOf = (v) => (mode ? mode : (mode = v.party ? 2 : (v.log && v.log[0] && Number(v.log[0].mode)) || 2));
  const placed = (m) => !!(m && m.placement && m.placement.done);
  const n0 = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : Math.round(Number(n)).toLocaleString("en-US"));

  /** why this playlist cannot be searched now ("" = it can) */
  function blocked(v, m) {
    const mates = v.party ? v.party.mates.filter((x) => x.coop) : [];
    if (v.party && m === 1) return R().errText("party1");
    if (v.party && m === 2 && v.party.size >= 3) return R().errText("party2");
    if (v.party && m === 3 && v.party.blocked3) return R().errText("partyRanks");
    const wait = mates.find((x) => !R().coopReady(x));
    if (wait) return t(L("Warte auf {name}", "Waiting for {name}"), { name: wait.name });
    const rl = (v.rl && v.rl[m]) || { ok: false, why: "game" };
    return rl.ok || mates.length ? "" : R().errText(rl.why);
  }

  function playlist(v, m, i, live) {
    const x = v.modes[m] || {};
    const on = m === modeOf(v);
    const streak = x.streak > 1 ? h("span", { class: "g-up" }, ` (${t(L("{n} Siege in Folge", "{n} win streak"), { n: x.streak })})`) : x.streak < -1 ? h("span", { class: "g-down" }, ` (${t(L("{n} Niederlagen", "{n} losses"), { n: -x.streak })})`) : null;
    if (streak) streak.style.cssText = "display:inline";
    const left = x.placement ? x.placement.of - x.placement.played : v.placements || 10;
    return ig.card({
      key: "ranked/mode/" + m,
      i,
      on,
      first: on,
      art: R().emblem(placed(x) ? x.tier : -1, 104),
      title: bigName(m),
      plain: true,
      lines: placed(x)
        ? [R().rankLabel(x.tier, x.div), t(L("Bestwert: {p}", "Peak: {p}"), { p: x.peakRank ? R().rankLabel(x.peakRank.tier, x.peakRank.div) : n0(x.peak) }), h("span", null, `MMR: ${n0(x.mmr)}`, streak)]
        : [t(L("Nicht platziert", "Unranked")), left === 1 ? t(L("Noch 1 Platzierungsspiel", "1 placement match left")) : t(L("Noch {n} Platzierungsspiele", "{n} placement matches left"), { n: left }), x.mmr != null ? `${x.w} – ${x.l}` : null],
      side: on ? [ig.tag(L("Gewählt", "Selected")), live || (!blocked(v, m) && !v.pending) ? h("small", null, t(live ? L("Suche läuft", "Matchmaking active") : L("Bereit zur Suche", "Ready to queue"))) : null] : t(L("Wählen", "Select")),
      run: () => {
        if (live) return;
        // the playlist that is chosen already: a second press searches (two presses to a match)
        if (on) return blocked(v, m) ? ctx.ui.toast(blocked(v, m), "info") : find(v);
        mode = m;
        ig.redraw();
      },
    });
  }

  function overview(v) {
    const m = modeOf(v);
    const x = v.modes[m] || {};
    const games = (x.w || 0) + (x.l || 0);
    const mine = (v.log || []).filter((r) => Number(r.mode) === m && r.line && r.line.goals != null);
    const sum = (k) => mine.reduce((a, r) => a + (Number(r.line[k]) || 0), 0);
    const ok = placed(x);
    const top = ok ? x.peakRank || { tier: x.tier, div: x.div } : null;
    const items = [
      { icon: "calendar", label: L("Matches", "Matches"), value: n0(games) },
      { icon: "trophy", label: L("Siege", "Wins"), value: games ? `${x.w} (${Math.round((100 * x.w) / games)}%)` : "0" },
      mine.length ? { icon: "target", label: L("Tore", "Goals"), value: n0(sum("goals")) } : { icon: "chart", label: L("Serie", "Streak"), value: x.streak ? String(x.streak) : "0" },
      mine.length ? { icon: "users", label: L("Vorlagen", "Assists"), value: n0(sum("assists")) } : { icon: "globe", label: L("Weltweit", "Worldwide"), value: x.pos ? "#" + n0(x.pos) : "–" },
      { art: R().emblem(top ? top.tier : -1, 38), label: L("Bestwert", "Peak rank"), value: top ? R().rankLabel(top.tier, top.div) : "–" },
    ];
    const lo = ok ? R().bounds(m)[x.tier] : 0;
    const hi = ok ? R().bounds(m)[x.tier + 1] : 0;
    const s = v.ranked;
    const r = s && s.reward;
    return h(
      "div",
      { class: "g-panel g-glass mv", style: { "--i": 1 } },
      h("span", { class: "g-k" }, t(L("Deine Saison · {m}", "Season stats · {m}"), { m: nameOf(m) })),
      ig.stats(items),
      ok
        ? h("div", { class: "g-prog" }, R().emblem(x.tier, 42), h("div", null, h("span", { class: "g-k" }, t(L("Fortschritt", "Rank progress"))), ig.track(hi ? (x.mmr - lo) / (hi - lo) : 1), h("span", { class: "g-ends" }, h("span", null, `${n0(x.mmr)} MMR`), hi ? h("span", null, `${R().rankLabel(x.tier + 1, 0, false)} · ${n0(hi)}`) : null)), hi ? R().emblem(x.tier + 1, 42) : h("i"))
        : h("div", { class: "g-prog" }, R().emblem(-1, 42), h("div", null, h("span", { class: "g-k" }, t(L("Platzierungsspiele", "Placement matches"))), ig.track(x.placement ? x.placement.played / x.placement.of : 0), h("span", { class: "g-ends" }, h("span", null, `${x.placement ? x.placement.played : 0} / ${x.placement ? x.placement.of : v.placements || 10}`), h("span", null, t(L("dann siehst du deinen Rang", "then your rank shows"))))), h("i")),
      r
        ? h(
            "div",
            { class: "g-inset" },
            h("b", null, t(L("Saison-Belohnungen", "Season rewards"))),
            h("span", null, r.next != null ? t(L("Nächste Stufe: {l}", "Next level: {l}"), { l: R().levelName(r.next) }) : t(L("Höchste Stufe erreicht", "Top level reached"))),
            ig.track(r.next != null ? r.wins / r.of : 1, true),
            h("span", null, r.next != null ? t(L("{a} von {b} Siegen", "{a} of {b} wins"), { a: r.wins, b: r.of }) : ""),
            h("span", { class: "g-thumb" }, R().emblem(r.next != null ? r.next : r.tier, 62))
          )
        : null,
      h(
        "div",
        { class: "g-btns" },
        ig.btn2("ranked/boards", "globe", L("Bestenliste", "Leaderboard"), () => ig.boardsOf(m)),
        ig.btn2("ranked/history", "calendar", L("Letzte Matches", "Match history"), () => ig.rankedLog()),
        s && s.rewards ? ig.btn2("ranked/rewards", "medal", L("Belohnungen", "Rewards"), () => ig.rankedRewards()) : null,
        ig.btn2("ranked/sim", "forward", t(L("Simulieren ({n})", "Simulate ({n})"), { n: Math.max(0, (v.simCap || 0) - (v.sims || 0)) }), () => R().queue(m, null, "sim"))
      )
    );
  }

  function party(v) {
    const f = ig.facts() || {};
    const mates = (v.party && v.party.mates) || [];
    const who = (name, sub, pic, run) => h(run ? "button" : "div", { class: "g-who", "data-focus-key": run ? "ranked/party/" + name : null, onclick: run || null }, h("span", { class: "g-pic", style: pic ? { backgroundImage: `url("${pic}")` } : null }, pic ? null : ctx.icon("user", 24)), h("span", null, h("b", null, name), h("small", { class: "g-up" }, sub)));
    const add = (i) => h("button", { class: "g-who add", "data-focus-key": "ranked/invite/" + i, onclick: () => ig.partyPage(modeOf(v) === 3 || mates.length ? 3 : 2) }, "+ ", t(L("Einladen", "Invite friend")));
    const cells = [who(f.name || "", t(L("Bereit", "Ready")), f.avatar), ...mates.slice(0, 2).map((m) => who(m.name, !m.coop || R().coopReady(m) ? t(L("Bereit", "Ready")) : t(L("Wartet", "Waiting")), null, () => ig.partyPage()))];
    // somebody asks to play with you today
    const ask = cells.length < 3 && (v.invites || [])[0];
    if (ask)
      cells.push(
        h("button", { class: "g-who add", "data-focus-key": "ranked/asks/" + ask.pid, onclick: async () => {
          const a = await R().call("partyInvite", { pid: ask.pid, mode: ask.mode || 2 });
          if (a && a.yes) ctx.ui.toast(t(L("Du bist mit {name} in einer Party", "You are in a party with {name}"), { name: a.name }), "success");
          load();
        } }, t(L("{name} fragt: {m}?", "{name} asks: {m}?"), { name: ask.name, m: `${ask.mode || 2}v${ask.mode || 2}` }))
      );
    while (cells.length < 3 && v.parties !== false) cells.push(add(cells.length));
    return h("div", { class: "g-party g-glass" }, h("span", { class: "g-k" }, t(L("Squad", "Party queue"))), h("div", null, cells));
  }

  const find = (v) => R().queue(modeOf(v), null, "rl");
  const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

  /** the whole page; live: the search that is on ({ mode, t0 }) */
  function page(el, v, live) {
    if (live) mode = live.mode;
    const m = modeOf(v);
    const s = v.ranked;
    const why = blocked(v, m);
    const region = (v.modes[m] || {}).region;
    el.classList.add("g-two");
    el.append(ig.head("Ranked", s ? [`${t(L("Saison", "Season"))} ${s.n}`, R().seasonEnds(s)].join(" • ") : "", () => (live ? R().leaveQueue() : ig.goBack()), live ? L("Suche abbrechen", "Cancel search") : null));
    el.append(party(v));
    el.append(h("div", { class: "g-left" }, ig.sec(L("Playlist wählen", "Choose playlist")), h("div", { class: "g-cards" }, MODES.map((x, i) => playlist(v, x, i, live)))));
    el.append(h("div", { class: "g-right" }, ig.sec(L("Deine Übersicht", "Competitive overview")), overview(v)));
    const time = h("span", null, live ? clock(Date.now() - live.t0) : "");
    if (live) {
      const tick = setInterval(() => (time.isConnected ? (time.textContent = clock(Date.now() - live.t0)) : clearInterval(tick)), 250);
    }
    const mates = (v.party && v.party.mates) || [];
    // found, and not played yet (closed, or Rocket League did not start): it comes first, and says so
    const waits = !live && v.pending ? v.pending : null;
    const b = waits ? ig.bar(
      [t(L("Dein Match wartet noch", "Your match is still waiting")), h("strong", null, t(L("gegen {n}", "vs {n}"), { n: (waits.opps || []).map((x) => x.name).join(", ") }))],
      { key: "ranked/find", title: L("Zum Match", "To the match"), icon: "play", first: true, sub: nameOf(waits.mode), run: () => R().queue(waits.mode, null, "rl") }
    ) : ig.bar(
      [[t(L("Du spielst mit: ", "Queueing with: ")), h("strong", null, mates.length ? mates.map((x) => x.name).join(", ") : t(L("allein", "solo")))], v.warn ? h("em", { class: "g-down" }, t(v.warn === "burnout" ? L("Burnout droht", "Burnout ahead") : L("Du bist müde", "You are tired"))) : region ? [t(L("Region: ", "Region: ")), h("strong", null, String(region).toUpperCase())] : null],
      live
        ? { key: "ranked/find", title: L("Abbrechen", "Cancel"), icon: "close", busy: true, first: true, sub: h("span", null, t(L("Suche ", "Searching ")), nameOf(m), " · ", time), run: () => R().leaveQueue() }
        : { key: "ranked/find", title: L("Match suchen", "Find match"), icon: "search", off: !!why, sub: why || nameOf(m), run: () => find(v) }
    );
    // now and then there is more: a scrim, or the career of a friend you play with
    const more = [
      v.scrims && v.scrims.on && (v.scrims.offers.length || v.scrims.next) ? ig.btn2("ranked/scrims", "dumbbell", v.scrims.next && v.scrims.next.today ? L("Scrim heute", "Scrim today") : L("Scrims", "Scrims"), () => ig.scrimsPage()) : null,
      v.coopFriend ? ig.btn2("ranked/host", "users", t(L("Bei {host}", "With {host}"), { host: v.coopFriend.host || "?" }), () => ig.rankedHost()) : null,
    ].filter(Boolean);
    if (!live) for (const x of more) b.insertBefore(x, b.lastChild);
    else b.insertBefore(ig.freeBtn(), b.lastChild), ig.search({ mode: m, t0: live.t0, el: b, free: live.free });
    el.append(b);
  }

  /** the first time: where the climb starts */
  function begin(el, v) {
    const opt = (tier, title, line, i, art) => ig.card({ key: "ranked/start/" + tier, i, first: !i, art: R().emblem(art, 104), title, lines: [line], side: t(L("Wählen", "Select")), run: () => R().start(tier).then(load) });
    const by = R().rankOfMmr(v.starts[2], 2);
    el.append(ig.head("Ranked", t(L("{n} Platzierungsspiele je Playlist, dann steht dein Rang", "{n} placement matches per playlist, then your rank shows"), { n: v.placements }), () => ig.goBack()));
    el.append(
      h("div", { class: "g-left" }, ig.sec(L("Wo fängst du an?", "Where do you start?")), h("div", { class: "g-cards g-tight" }, [opt("skill", L("Nach meinem Können", "By my skill"), t(L("Etwa {r}, aus deinem Rating", "About {r}, from your rating"), { r: R().rankLabel(by, 0, false) }), 0, by), opt(12, R().rankLabel(12, 0, false), L("Ruhiger Einstieg", "A gentle start"), 1, 12), opt(15, R().rankLabel(15, 0, false), L("Wie viele Profis privat", "Like many pros in private"), 2, 15), opt(18, R().rankLabel(18, 0, false), L("Direkt oben mitspielen", "Straight into the top"), 3, 18)]))
    );
  }

  ig.screens.set("tab/ranked.play", {
    shot: "ranked",
    bare: true,
    when: () => !!R(),
    sig: () => {
      if (Date.now() - asked > 5000) load();
      return JSON.stringify([view && [view.modes, view.party, view.rl, view.ranked && view.ranked.left, view.started, (view.log || []).length, view.pending && view.pending.id, view.sims, view.coopFriend, view.invites, view.scrims, view.warn], mode]);
    },
    draw(el) {
      const v = view;
      if (!v) {
        el.append(ig.head("Ranked", L("Lädt …", "Loading …"), () => ig.goBack()));
        return load();
      }
      if (v.career !== "player" || v.error) return void el.append(ig.head("Ranked", v.error ? R().errText(v.error) : L("Als Manager hast du keinen eigenen Ranked-Account", "As a manager you have no ranked account of your own"), () => ig.goBack()));
      if (v.coopFriend && v.coopFriend.kind !== "career") return ig.rankedGuest(el, v);
      if (!v.started) return begin(el, v);
      page(el, v, null);
    },
    back: () => ig.goBack(),
    action: (a) => {
      if (a !== "aux" || !view || !view.started || (view.coopFriend && view.coopFriend.kind !== "career")) return false;
      const why = view.pending ? "" : blocked(view, modeOf(view));
      if (why) ctx.ui.toast(why, "info");
      else find(view);
      return true;
    },
    hints: () => [["confirm", L("Wählen", "Select")], ...(view && view.coopFriend && view.coopFriend.kind !== "career" ? [] : [["aux", L("Match suchen", "Find match")]]), ["back", L("Menü", "Menu")], ...(RLC.shell.sideAvailable ? [["menuR", L("Freunde", "Friends")]] : [])],
  });
  ig.rankedPage = page;
  ig.rankedLoad = load;
  ig.rankedName = bigName;
};
