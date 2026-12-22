"use strict";

/**
 * Pages about the career itself: Road to Pro, condition, rivals, objectives, the agency (contract, move, manager, agent,
 * coach, sponsors, mail) and, for a manager, the inbox with the office, job offers and the club's businesses.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe, text } = ig;

  // ------------------------------------------------------------------ the game's own side

  const g = (name) => (ctx.game.has(name) ? ctx.game.get(name) : null);
  /** a text of the game in its language */
  const tl = (x, v) => safe(() => g("tl")(x, v), x);
  const tln = (one, many, n) => safe(() => g("tln")(one, many, n), String(n));
  const S = () => ctx.game.get("S") || {};
  const C = () => S().career || {};
  const fm = (n) => safe(() => g("fmtMoney")(n || 0), String(n || 0));
  const full = (n) => safe(() => g("fmtFullMoney")(n || 0), String(n || 0));
  const week = (n) => tl("{money} / wk", { money: full(n) });
  const short = (iso) => safe(() => g("fmtDateShort")(iso), iso || "");
  const seasons = (n) => tln("{n} season", "{n} seasons", n);
  const clubOf = (id) => ig.team(C(), id);
  const plain = (html) => {
    const d = document.createElement("div");
    d.innerHTML = String(html || "").replace(/<br\s*\/?>/g, "\n").replace(/(<span class="mail-hi">.*?<\/span>)/g, "$1\n\n").replace(/<span class="mail-sign">/g, "\n\n$&").replace(/<\/p>/g, "\n");
    return d.textContent.trim();
  };
  /** a new state from the game's API, or what went wrong */
  function take(r, ok) {
    if (!r || r.ok === false) {
      ctx.ui.toast((r && r.error) || tl("That did not work."), "error");
      return false;
    }
    if (r.career || r.player) ctx.game.set("S", r);
    safe(() => ctx.game.render(), 0);
    if (ctx.game.refresh) Promise.resolve(ctx.game.refresh()).catch(() => {});
    if (ok) ctx.ui.toast(text(ok), "success");
    return true;
  }
  const api = async (page, fn, ok) => {
    try {
      take(await fn(window.hub), ok);
    } catch (e) {
      ctx.ui.toast(e.message || String(e), "error");
    }
    return page.load();
  };
  const ask = async (title, body, yes, danger) => (await ctx.ui.choice({ title, text: body, options: [{ label: yes, value: 1, kind: danger ? "danger" : "primary" }, { label: L("Abbrechen", "Cancel"), value: 0 }] })) === 1;

  // ------------------------------------------------------------------ blocks these pages share (p-life.js uses them too)

  /** the one big button of a panel */
  const go = (key, icon, title, run, o) =>
    h("button", { class: ["g-cta cr-go", o && o.soft && "soft"], "data-focus-key": key, disabled: !!(o && o.off), onclick: run }, h("b", null, icon ? ctx.icon(icon, 24) : null, h("span", null, text(title))), o && o.sub ? h("small", null, text(o.sub)) : null);
  const btns = (...list) => h("div", { class: "g-btns cr-btns" }, list);
  const name = (x) => h("b", { class: "cr-name" }, text(x));
  const face = (src, size) => h("span", { class: "ig-photo cr-face", style: { "--s": (size || 92) + "px", ...(src ? { backgroundImage: `url("${encodeURI(src)}")` } : {}) } }, src ? null : ctx.icon("user", 40));
  /** the top of a panel: a face or a crest, a name, a line, and something on the right */
  const who = (art, title, sub, side) => h("div", { class: "cr-who" }, art, h("div", null, name(title), sub ? h("small", null, text(sub)) : null), side ? h("span", { class: "cr-side" }, side) : null);
  /** a wide picture at the top of a panel */
  const wide = (src, cls) => (src ? h("div", { class: ["cr-pic", cls], style: { backgroundImage: `url("${src}")` } }) : null);
  const asset = (path) => safe(() => ctx.ui.asset(path), "");
  const chip = (x, cls) => h("em", { class: ["cr-chip", cls] }, text(x));
  const chev = () => ctx.icon("chevron", 24);
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  /** a value that left and right change; pressing it lets you type @param {{ key: string, label: any, value: any, step: (n: number) => void, run?: () => void, off?: boolean, note?: any, first?: boolean }} o */
  function dial(o) {
    const el = h(
      "button",
      { class: "g-row cr-dial", "data-focus-key": o.key, "data-focus-default": o.first ? "1" : null, disabled: o.off ? true : null, onclick: () => (o.run ? o.run() : o.step(1)) },
      h("span", { class: "g-txt" }, h("b", null, text(o.label)), o.note ? h("small", null, text(o.note)) : null),
      h("span", { class: "cr-set" }, h("i", { class: "l", onclick: (e) => (e.stopPropagation(), o.step(-1)) }), h("b", null, text(o.value)), h("i", { onclick: (e) => (e.stopPropagation(), o.step(1)) }))
    );
    if (!o.off) /** @type {any} */ (el).igStep = o.step;
    return el;
  }
  /** left and right on a dial; every page with one calls this first in its action */
  const dialKey = (a) => {
    const el = ctx.focus.current;
    if ((a !== "left" && a !== "right") || !el || !el.igStep) return false;
    el.igStep(a === "right" ? 1 : -1);
    return true;
  };
  /** type a number @returns {Promise<number|null>} */
  const typeNumber = (title, value, note) =>
    new Promise((done) => {
      const input = h("input", { class: "ig-in", type: "number", value: String(value) });
      let out = null;
      const o = ctx.ui.overlay({
        title,
        text: note,
        render: (el) => el.append(h("div", { class: "ig-lay-in" }, input)),
        buttons: [{ label: L("Übernehmen", "Apply"), kind: "primary", onClick: () => void (out = Number(input.value)) }, { label: L("Abbrechen", "Cancel") }],
        onClose: () => done(out != null && out >= 0 ? Math.round(out) : null),
      });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        out = Number(input.value);
        o.close();
      });
      setTimeout(() => (input.focus(), input.select()), 60);
    });
  /** a line over time, filled below @param {number[]} values */
  function spark(values, o) {
    const v = values.filter((x) => typeof x === "number" && isFinite(x));
    if (v.length < 2) return null;
    const opt = o || {};
    const lo = opt.min != null ? opt.min : Math.min(...v);
    const hi = opt.max != null ? opt.max : Math.max(...v);
    const W = 560;
    const H = opt.height || 110;
    const pts = v.map((y, i) => [(i / (v.length - 1)) * W, H - 6 - ((y - lo) / (hi - lo || 1)) * (H - 14)]);
    const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
    const el = h("div", { class: ["cr-spark", opt.warm && "warm"], style: { height: H + "px" } });
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="f" d="${d}L${W} ${H}L0 ${H}Z"/><path class="l" pathLength="1" d="${d}" vector-effect="non-scaling-stroke"/></svg>`;
    return el;
  }
  Object.assign(ig, { more: { go, btns, name, face, who, wide, asset, chip, chev, dial, dialKey, typeNumber, spark, ask } });

  // ------------------------------------------------------------------ Road to Pro

  ig.own("road-to-pro.main", {
    place: "career",
    mid: true,
    when: () => !!ig.career() && !!RLC.roadToPro && RLC.roadToPro.shown(),
    load: () => RLC.roadToPro.view(),
    sub: (v) => (v.road ? t(L("Free Agent seit {d}", "Free agent since {d}"), { d: ig.date(v.since) }) : ""),
    view(v, part, page) {
      const X = RLC.roadToPro;
      const role = (r) => X.ROLE[r] || X.ROLE.squad;
      const act = async (...a) => {
        await X.act(...a);
        page.load();
      };
      const past = (n) => (v.history || []).slice(0, n).map((x, i) => ig.row({ i, title: t(X.KIND[x.kind] || L(x.kind, x.kind), { club: x.club || "", from: x.from || "" }), side: ig.date(x.date), cls: "cr-slim" }));
      if (!v.on || (!v.road && !v.signed)) return { left: { nodes: ig.empty("check", L("Du hast schon einen Club", "You already have a club"), L("Road to Pro ist ein eigener Modus: Du wählst ihn beim Start einer neuen Karriere.", "Road to Pro is its own mode: you pick it when you start a new career.")) }, right: (v.history || []).length ? { title: L("Bisher", "So far"), nodes: h("div", { class: "g-cards g-rows" }, past(8)) } : null };
      if (!v.road) {
        const s = v.signed;
        return {
          left: { title: L("Geschafft", "You made it"), nodes: ig.panel(null, who(ctx.icon("trophy", 64), s.club, role(s.role)), ig.kv([[L("Unterschrieben am", "Signed on"), ig.date(s.date)], [L("Rolle", "Role"), role(s.role)]])) },
          right: v.history.length ? { title: L("Dein Weg", "Your road"), nodes: ig.scroll("road/h", h("div", { class: "g-cards g-rows" }, past(30))) } : null,
        };
      }
      if (page.sub === "history") return { title: L("Bisher", "So far"), left: { nodes: ig.scroll("road/h", h("div", { class: "g-cards g-rows" }, past(60))) } };
      let main;
      let bar;
      const more = [];
      if (v.offer) {
        const o = v.offer;
        main = [who(ctx.icon("briefcase", 64), o.club, L("Vertragsangebot", "Contract offer")), ig.big([{ label: L("Lohn pro Woche", "Wage a week"), value: "$" + o.wage }, { label: L("Laufzeit", "Length"), value: o.seasons, sub: t(o.seasons === 1 ? L("Saison", "season") : L("Saisons", "seasons")) }]), ig.kv([[L("Rolle", "Role"), role(o.role), o.role === "starter" ? "good" : ""], [L("Gilt bis", "Open until"), ig.date(o.expires)]])];
        bar = { say: [t(L("Angebot von", "Offer from")), h("strong", null, o.club)], cta: { key: "road/go", first: true, icon: "edit", title: L("Unterschreiben", "Sign"), run: () => act("sign", null, { kicker: L("Vertrag", "Contract"), title: t(L("Bei {club} unterschreiben?", "Sign with {club}?"), { club: o.club }), yes: L("Unterschreiben", "Sign"), no: L("Noch nicht", "Not yet") }) } };
        more.push(ig.btn2("road/no", "close", L("Ablehnen", "Turn down"), () => act("refuse", null, { kicker: L("Angebot", "Offer"), title: t(L("Das Angebot von {club} ablehnen?", "Turn down {club}'s offer?"), { club: o.club }), yes: L("Ablehnen", "Turn down"), no: L("Zurück", "Back"), danger: true })));
      } else if (v.trial) {
        const x = v.trial;
        main = [who(ctx.icon("target", 64), x.club, L("Probetraining", "Trial")), ig.line(L("Ein Spiel mit zwei Spielern des Clubs gegen ein Team der Region. Ein Sieg hilft, eine hohe Niederlage schadet.", "One game with two of the club's players against a side of the region. A win helps, a big loss hurts.")), !x.canPlay && x.why ? ig.line(typeof x.why === "string" ? x.why : text(x.why), "dim") : null];
        const sim = () => act("play", { how: "sim" });
        bar = { say: [t(L("Probetraining bei", "Trial at")), h("strong", null, x.club)], cta: x.canPlay ? { key: "road/go", first: true, icon: "play", title: L("Spielen", "Play"), sub: "Rocket League", run: () => act("play", { how: "rl" }) } : { key: "road/go", first: true, icon: "forward", title: L("Simulieren", "Simulate"), run: sim } };
        if (x.canPlay) more.push(ig.btn2("road/sim", "forward", L("Simulieren", "Simulate"), sim));
        more.push(ig.btn2("road/no", "close", L("Absagen", "Call it off"), () => act("decline", null, { kicker: L("Probetraining", "Trial"), title: t(L("Das Probetraining bei {club} absagen?", "Call off the trial at {club}?"), { club: x.club }), yes: L("Absagen", "Call it off"), no: L("Zurück", "Back"), danger: true })));
      } else if (v.invite) {
        const x = v.invite;
        main = [who(ctx.icon("inbox", 64), x.club, L("Einladung zum Probetraining", "Invitation to a trial")), ig.kv([[L("Antworten bis", "Answer by"), ig.date(x.expires)]])];
        bar = { say: [t(L("Einladung von", "Invitation from")), h("strong", null, x.club)], cta: { key: "road/go", first: true, icon: "check", title: L("Zusagen", "Say yes"), run: () => act("accept") } };
        more.push(ig.btn2("road/no", "close", L("Absagen", "Say no"), () => act("decline")));
      } else {
        main = [who(ctx.icon("search", 64), v.placed ? L("Noch keine Einladung", "No invitation yet") : L("Erst auf die Rangliste", "Get on the ladder first"), L("Die Scouts", "The scouts")), ig.line(v.placed ? L("Spiel Ranked und steig auf. Clubs laden dich ein, sobald du fast so gut bist wie ihre Stammspieler. 2v2 und 3v3 zählen am meisten.", "Play Ranked and climb. Clubs invite you once you are nearly as good as their starters. 2v2 and 3v3 count the most.") : L("Spiel deine Platzierungsspiele in einem Modus fertig. Erst mit einem Rang sieht dich ein Club.", "Finish your placement matches in one playlist. A club only sees you once you have a rank."))];
        bar = { say: [t(L("Der Weg führt über", "The road leads through")), h("strong", null, "Ranked")], cta: { key: "road/go", first: true, icon: "play", title: "Ranked", run: () => ig.openPage("ranked.play") } };
      }
      const best = Math.max(1, v.level || 0, ...v.watching.map((c) => c.bar));
      return {
        left: { title: L("Als Nächstes", "Next step"), nodes: [ig.panel(null, main), btns(more, v.history.length ? ig.btn2("road/h", "calendar", L("Bisher", "So far"), () => page.open("history")) : null)] },
        right: {
          title: L("So sehen dich die Scouts", "How the scouts rate you"),
          nodes: [
            ig.panel(null, ig.big([{ label: L("Dein Niveau", "Your level"), value: v.level != null ? Math.round(v.level) : "–" }, { label: L("Aus Ranked", "From Ranked"), value: v.rank != null ? Math.round(v.rank) : "–" }, { label: L("Rangliste", "Ladder"), value: "+" + (v.ladder || 0) }])),
            v.watching.length ? ig.panel(L("Clubs deiner Region", "Clubs of your region"), v.watching.slice(0, 6).map((c) => ig.meter(c.name, (v.level || 0) >= c.bar ? 1 : (v.level || 0) / (c.bar || best), t(c.close ? L("in Reichweite · {n}", "within reach · {n}") : L("ab {n}", "from {n}"), { n: c.bar }), c.close))) : null,
          ],
        },
        bar,
      };
    },
  });

  // ------------------------------------------------------------------ condition (wellbeing)

  const KEYS = ["f", "m", "x"];
  const state = (k, v) => (RLC.wellbeing.critical(k, v) ? "bad" : RLC.wellbeing.good(k, v) ? "good" : "");
  const change = (X, ch) =>
    Object.entries(ch)
      .filter(([, d]) => Math.abs(/** @type {number} */ (d)) >= 0.1)
      .map(([k, d]) => ({ k: k === "fitness" ? "f" : k === "mind" ? "m" : "x", d: /** @type {number} */ (d) }));
  /** one player's three values */
  const three = (X, c) => KEYS.map((k) => h("div", { class: ["cr-three", state(k, c[k])] }, ig.meter(X.PART[k].label, c[k] / 100, `${X.word(k, c[k])} · ${c[k]}`, k === "x")));

  const mate = (X, p, chem) => [
    ig.panel(null, who(face(mePhoto(p.name)), p.name, [t(L("Rating {n}", "Rating {n}"), { n: p.rating }), p.away ? t(L("Fällt aus", "Out")) : ""].filter(Boolean).join(" · "), p.burnout ? chip("Burnout", "bad") : null), three(X, p.c)),
    chem ? ig.panel(L("Chemie mit dir", "Chemistry with you"), who(ctx.icon("users", 54), X.chemWord(p.chem || 0), p.why && p.why[0] ? X.why(p.why[0].why) : "", h("b", { class: (p.chem || 0) >= 20 ? "g-up" : (p.chem || 0) <= -20 ? "g-down" : "" }, X.signed(p.chem || 0)))) : null,
  ];
  const mePhoto = (n) => safe(() => { const s = S(); const p = Object.values(C().players || {}).find((x) => x && x.name === n); const f = p && s.photoById && s.photoById[p.id]; return f ? f.src || "players/" + f.file : ""; }, "");

  ig.own("wellbeing.main", {
    place: "training",
    mid: true,
    when: () => !!ig.career() && !!RLC.wellbeing,
    load: () => RLC.wellbeing.view(),
    parts: (v) =>
      v.player
        ? [
            { id: "me", title: L("Du", "You") },
            { id: "help", title: L("Hilfe", "Help") },
            { id: "team", title: L("Team", "Team") },
          ]
        : [],
    sub: (v) => (v.player && v.me ? RLC.wellbeing.FOCUS[v.me.focus] || RLC.wellbeing.FOCUS.fine : L("Wer lange am Anschlag ist, spielt schwächer", "Whoever stays maxed out plays worse")),
    view(v, part, page) {
      const X = RLC.wellbeing;
      if (!v.player || part === "team") {
        if (!v.team.length) return { left: { nodes: ig.empty("users", L("Keine Mitspieler", "No teammates")) } };
        const ld = ig.listDetail({
          id: "wb/team",
          items: v.team,
          key: (p) => p.name,
          row: (p) => ({ art: face(mePhoto(p.name), 52), title: p.name, sub: p.burnout ? "Burnout" : p.away ? L("Fällt aus", "Out") : KEYS.map((k) => `${t(X.PART[k].label)} ${p.c[k]}`).join("  ·  "), side: chip(KEYS.some((k) => X.critical(k, p.c[k])) ? L("Achtung", "Careful") : X.word("f", p.c.f), KEYS.some((k) => X.critical(k, p.c[k])) ? "bad" : state("f", p.c.f)) }),
          detail: (p) => mate(X, p, v.player),
          run: () => {},
        });
        return { left: { nodes: ig.scroll("wb/team", ld.list) }, right: { nodes: ld.detail } };
      }
      if (part === "help") {
        const ld = ig.listDetail({
          id: "wb/help",
          card: true,
          items: v.help,
          key: (x) => x.key,
          row: (x) => ({ art: h("img", { src: asset(`wellbeing/help-${x.key}.png`), alt: "" }), title: X.HELP[x.key].name, lines: [X.helpStatus(x).text], cls: X.helpStatus(x).ok ? "" : "cr-off", side: x.active ? tagOf(L("Läuft", "On")) : null }),
          detail: (x) => {
            const st = X.helpStatus(x);
            return ig.panel(null, h("img", { class: "cr-hero", src: asset(`wellbeing/help-${x.key}.png`), alt: "" }), name(X.HELP[x.key].name), ig.line(X.HELP[x.key].text), ig.kv([[L("Kosten", "Cost"), x.cost ? x.costText : x.own ? t(L("Gratis: {name} macht es", "Free: {name} does it"), { name: x.own }) : t(L("Gratis", "Free"))], [L("Wieder möglich nach", "Possible again after"), t(L("{n} Tagen", "{n} days"), { n: x.cooldown })], !st.ok ? [L("Gerade", "Right now"), st.text, "bad"] : null]), go("wb/book/" + x.key, "check", x.cost ? L("Buchen", "Book") : L("Machen", "Do it"), () => book(x), { off: !st.ok, sub: x.cost ? x.costText : null }));
          },
          run: (x) => book(x),
        });
        const book = async (x) => {
          await X.askHelp(x);
          page.load();
        };
        return { left: { nodes: ld.list }, right: { nodes: ld.detail } };
      }
      const me = v.me;
      const ex = me.explain;
      const icons = { f: "dumbbell", m: "star", x: "pulse" };
      const items = [...KEYS.map((k) => ({ id: k, k })), { id: "rating" }];
      const ld = ig.listDetail({
        id: "wb/me",
        card: true,
        items,
        key: (x) => x.id,
        row: (x) =>
          x.k
            ? { cls: "cr-cond", art: ctx.icon(icons[x.k], 60), title: X.PART[x.k].label, lines: [h("em", { class: "cr-word " + state(x.k, me.c[x.k]) }, X.word(x.k, me.c[x.k])), ig.track(me.c[x.k] / 100, x.k === "x")], side: [h("b", { class: "cr-num" }, String(me.c[x.k])), me.t[x.k] ? h("small", { class: (x.k === "x" ? -me.t[x.k] : me.t[x.k]) > 0 ? "g-up" : "g-down" }, t(me.t[x.k] > 0 ? L("steigt", "rising") : L("sinkt", "falling"))) : h("small", null, t(L("gleich", "steady")))] }
            : { cls: "cr-cond", art: ctx.icon("chart", 60), title: L("Im Spiel", "In a match"), lines: [ex.mods.length ? t(L("Was dein Rating verändert", "What changes your rating")) : t(L("Nichts drückt dein Rating", "Nothing moves your rating"))], side: [h("b", { class: "cr-num" }, ex.final != null ? String(Math.round(ex.final)) : "–"), h("small", null, "Rating")] },
        detail: (x) => {
          if (!x.k)
            return ig.panel(
              L("Dein Rating im Spiel", "Your rating in a match"),
              ig.kv([ex.base != null ? [L("Grundwert", "Base"), String(Math.round(ex.base))] : null, ex.morale ? [L("Moral", "Morale"), X.signed(ex.morale), ex.morale > 0 ? "good" : "bad"] : null, ...ex.mods.map((m) => [m.mine && X.MOD[m.label] ? X.MOD[m.label] : m.label + (m.mine ? "" : " · " + m.owner), X.signed(m.delta), m.delta > 0 ? "good" : "bad"]), ex.final != null ? [L("Im Spiel", "In a match"), String(Math.round(ex.final))] : null]),
              me.teamPull ? ig.inset(t(me.teamPull < 0 ? L("Dein Kopf zieht das Team runter: jeder Mitspieler −1.", "Your head drags the team down: every teammate −1.") : L("Du ziehst das Team mit: jeder Mitspieler +1.", "You lift the team: every teammate +1."))) : null,
              v.effects ? null : ig.inset(t(L("Die Auswirkungen sind in den Einstellungen ausgeschaltet.", "The effects are switched off in the settings.")))
            );
          const log = me.log.map((e) => ({ e, c: change(X, e.ch).find((c) => c.k === x.k) })).filter((y) => y.c);
          const curve = spark(me.hist.map((d) => d[x.k]), { min: 0, max: 100, warm: x.k === "x" });
          return [
            ig.panel(t(L("{part}, letzte {n} Tage", "{part}, last {n} days"), { part: t(X.PART[x.k].label), n: me.hist.length }), curve || ig.line(L("Der Verlauf beginnt morgen.", "The history starts tomorrow."), "dim")),
            me.burnout ? h("div", { class: "g-panel g-glass cr-warn" }, h("img", { src: asset("wellbeing/burnout.png"), alt: "" }), h("p", null, t(L("Burnout seit {d}. Vorbei, sobald die Belastung unter 40 ist.", "Burnout since {d}. Over once the load is below 40."), { d: X.day(me.since) }))) : me.high > 0 ? h("div", { class: "g-panel g-glass cr-warn" }, h("p", null, t(L("{n} Tag(e) am Anschlag. Nach 7 Tagen folgt ein Burnout.", "{n} day(s) maxed out. After 7 days comes a burnout."), { n: me.high }))) : null,
            me.rest ? ig.panel(null, ig.line(me.rest === "holiday" ? L("Du bist im Kurzurlaub.", "You are on a short holiday.") : L("Heute ist Ruhetag.", "Today is a rest day."))) : null,
            ig.panel(
              L("Was es verändert hat", "What changed it"),
              log.length ? h("div", { class: "cr-log" }, log.slice(0, me.burnout || me.high > 0 || me.rest ? 4 : 6).map(({ e, c }) => h("div", null, h("span", null, X.day(e.d)), h("b", null, X.why(e.why, e.by, e.n)), h("em", { class: (x.k === "x" ? c.d < 0 : c.d > 0) ? "g-up" : "g-down" }, X.signed(c.d))))) : ig.line(L("In letzter Zeit nichts.", "Nothing lately."), "dim")
            ),
          ];
        },
        run: (x) => (x.k ? page.go("help") : null),
      });
      return { left: { nodes: ld.list }, right: { nodes: ld.detail } };
    },
  });
  const tagOf = (x) => ig.tag(x);

  // ------------------------------------------------------------------ rivals

  ig.own("rivals.main", {
    place: "arena",
    mid: true,
    when: () => !!ig.career() && !!RLC.rivals && RLC.rivals.shown(),
    load: () => RLC.rivals.view(),
    sub: (v) => (v.error || !v.rivals ? "" : RLC.rivals.stateLine(v)),
    parts: (v) =>
      v.error || !v.rivals
        ? []
        : [
            { id: "duels", title: L("Showmatches", "Showmatches"), badge: v.open.filter((c) => (c.status === "pending" && c.dir === "in") || c.canSim || c.canPlay).length || null },
            { id: "list", title: L("Rivalen", "Rivals") },
          ],
    view(v, part, page) {
      const X = RLC.rivals;
      if (v.error || !v.rivals) return { left: { nodes: ig.empty("users", L("Gerade keine Rivalen", "No rivals right now"), typeof v.error === "string" ? v.error : "") } };
      const then = (fn) => async () => {
        await fn();
        page.load();
      };
      const other = (id, n, sub, side) => who(face(photoOf(id, n)), n, sub, side);
      const challenge = then(() => X.challengeFlow(null));
      const bar = { say: ["1v1 · Best of 5", h("strong", null, t(L("Zählt nicht für die Tabelle", "Does not count for the table")))], cta: { key: "rv/new", icon: "target", title: L("Herausfordern", "Challenge"), run: challenge } };
      if (part === "list") {
        if (!v.rivals.length) return { left: { nodes: ig.empty("users", L("Noch keine Rivalen", "No rivals yet"), L("Rivalen entstehen aus knappen Serien, Sprüchen auf Y und Showmatches.", "Rivals grow out of close series, talk on Y and showmatches.")) }, bar };
        const ld = ig.listDetail({
          id: "rv/list",
          items: v.rivals,
          key: (r) => String(r.id),
          row: (r) => ({ art: face(photoOf(r.id, r.name), 52), title: r.name, sub: [r.team, r.rating].filter(Boolean).join(" · "), side: r.level ? chip(X.LEVEL[r.level], r.level === "nemesis" ? "bad" : "") : null }),
          detail: (r) => [
            ig.panel(
              null,
              other(r.id, r.name, [r.team, r.rating ? t(L("Rating {n}", "Rating {n}"), { n: r.rating }) : ""].filter(Boolean).join(" · "), r.level ? chip(X.LEVEL[r.level], r.level === "nemesis" ? "bad" : "") : null),
              rel(X, L("Er über dich", "Him about you"), r.him),
              rel(X, L("Du über ihn", "You about him"), r.me),
              ig.kv([
                [L("Serien", "Series"), `${r.h2h.w} : ${r.h2h.l}`],
                r.h2h.sw || r.h2h.sl ? [L("Showmatches", "Showmatches"), `${r.h2h.sw} : ${r.h2h.sl}`] : null,
                r.last ? [L("Zuletzt", "Last time"), [r.last.score, X.day(r.last.date, v.today)].filter(Boolean).join(" · "), r.last.won === true ? "good" : r.last.won === false ? "bad" : ""] : null,
                r.since ? [L("Seit", "Since"), X.day(r.since, v.today)] : null,
              ])
            ),
            r.why && r.why.length ? ig.panel(L("Warum", "Why"), r.why.slice(0, 3).map((w) => ig.line(X.reasonText(w)))) : null,
            r.calm ? ig.panel(null, ig.line(typeof r.calm === "string" ? r.calm : L("Es wird ruhiger zwischen euch.", "Things are calming down between you."), "dim")) : null,
            go("rv/ch/" + r.id, "target", L("Zum 1v1 fordern", "Challenge to a 1v1"), then(() => X.challengeFlow(r.id)), { off: !!r.blocked, soft: true, sub: r.blocked && X.BLOCK[r.blocked] ? X.BLOCK[r.blocked] : null }),
          ],
          run: (r) => (r.blocked ? ctx.ui.toast(t(X.BLOCK[r.blocked] || L("Gerade nicht möglich.", "Not possible right now."))) : then(() => X.challengeFlow(r.id))()),
        });
        return { left: { nodes: ig.scroll("rv/list", ld.list) }, right: { nodes: ig.scroll("rv/list-d", ld.detail) }, bar };
      }
      const items = [];
      if (v.open.length) items.push({ head: L("Offen", "Open") }, ...v.open.map((c) => ({ id: "o" + c.id, c })));
      if (v.played.length) items.push({ head: L("Gespielt", "Played") }, ...v.played.map((p) => ({ id: "p" + p.id, p })));
      if (v.closed.length || (v.ended || []).length) items.push({ head: L("Vorbei", "Over") }, ...v.closed.map((c, i) => ({ id: "c" + i, x: c })), ...(v.ended || []).map((e, i) => ({ id: "e" + i, e })));
      if (!items.length) return { left: { nodes: ig.empty("target", L("Noch kein Showmatch", "No showmatch yet"), L("Deine Form, dein Kopf und dein Körper zählen. Tabelle und Statistik bleiben unberührt.", "Your form, head and body count. Table and stats stay untouched.")) }, bar: { ...bar, cta: { ...bar.cta, first: true } } };
      const over = (c) => (c.status === "expired" ? L("Verfallen", "Expired") : c.snub ? L("Hat dich ignoriert", "Ignored you") : c.by === "me" ? L("Von dir abgelehnt", "Declined by you") : L("Hat abgelehnt", "Declined"));
      const main = (c) => (c.status === "pending" && c.dir === "in" ? then(() => X.answerFlow(c)) : c.canPlay ? then(() => X.playFlow(c)) : c.canSim ? then(() => X.simFlow(c)) : null);
      const ld = ig.listDetail({
        id: "rv/duels",
        items,
        key: (x) => x.id || "h",
        head: (x) => x.head,
        row: (x) =>
          x.c
            ? { art: face(photoOf(x.c.other.id, x.c.other.name), 52), title: x.c.other.name, sub: cap(X.statusText(x.c, v.today)), side: main(x.c) ? chip(L("Du bist dran", "Your move"), "hot") : null }
            : x.p
              ? { art: face(photoOf(x.p.other.id, x.p.other.name), 52), title: x.p.other.name, sub: X.day(x.p.date, v.today), side: h("b", { class: x.p.won ? "g-up" : "g-down" }, x.p.score) }
              : x.e
                ? { title: x.e.name, sub: L("Rivalität vorbei", "Rivalry over"), cls: "cr-slim" }
                : { title: x.x.other.name, sub: over(x.x), side: X.day(x.x.date, v.today), cls: "cr-slim" },
        detail: (x) => {
          if (x.c) {
            const c = x.c;
            return [
              ig.panel(
                null,
                other(c.other.id, c.other.name, c.other.team, c.level ? chip(X.LEVEL[c.level], c.level === "nemesis" ? "bad" : "") : null),
                ig.line(cap(X.statusText(c, v.today))),
                c.live ? ig.line(L("Läuft gerade in Rocket League.", "Running in Rocket League right now."), "dim") : null,
                c.status === "pending" && c.dir === "in" ? go("rv/a/" + c.id, "chat", L("Antworten", "Answer"), main(c)) : null,
                c.canPlay ? go("rv/play/" + c.id, "play", L("Spielen", "Play"), then(() => X.playFlow(c)), { sub: "Rocket League" }) : null,
                c.canSim ? go("rv/sim/" + c.id, "forward", L("Simulieren", "Simulate"), then(() => X.simFlow(c)), { soft: c.canPlay }) : null
              ),
            ];
          }
          if (x.p) {
            const p = x.p;
            const said = p.reacted === "respect" ? L("Respekt gezeigt", "Showed respect") : p.reacted === "trash" ? (p.won ? L("Nachgetreten", "Rubbed it in") : L("Ausreden gesucht", "Made excuses")) : p.reacted ? L("Nichts gesagt", "Said nothing") : null;
            return [
              ig.panel(null, other(p.other.id, p.other.name, X.day(p.date, v.today)), ig.big([{ label: p.won ? L("Sieg", "Win") : L("Niederlage", "Loss"), value: p.score, cls: p.won ? "g-up" : "g-down" }]), h("div", { class: "cr-games" }, p.games.map((q) => h("span", { class: q[0] > q[1] ? "w" : "" }, `${q[0]}-${q[1]}`, q[2] ? h("small", null, "OT") : null))), p.auto ? ig.line(L("Automatisch gespielt", "Played automatically"), "dim") : null, said ? ig.line(said, "dim") : null, p.canReact ? go("rv/r/" + p.id, "chat", L("Auf Y reagieren", "React on Y"), then(() => X.reactFlow(p))) : null),
            ];
          }
          return ig.panel(null, name(x.e ? x.e.name : x.x.other.name), ig.line(x.e ? L("Ihr seid keine Rivalen mehr.", "You are no longer rivals.") : over(x.x), "dim"), x.x && x.x.other.id != null ? go("rv/again/" + x.x.other.id, "target", L("Nochmals fordern", "Challenge again"), then(() => X.challengeFlow(x.x.other.id)), { soft: true }) : null);
        },
        run: (x) => (x.c ? main(x.c) && main(x.c)() : x.p && x.p.canReact ? then(() => X.reactFlow(x.p))() : null),
      });
      return { left: { nodes: ig.scroll("rv/duels", ld.list) }, right: { nodes: ig.scroll("rv/duels-d", ld.detail) }, bar };
    },
  });
  const photoOf = (id, n) => safe(() => { const f = S().photoById && S().photoById[id]; return f ? f.src || "players/" + f.file : ""; }, "") || mePhoto(n);
  /** -100 to 100: a mark on a line, the middle is neutral */
  const rel = (X, label, v) => h("div", { class: "cr-rel" }, h("span", null, h("span", null, text(label)), h("b", { class: v >= 10 ? "g-up" : v <= -10 ? "g-down" : "" }, X.signed(v || 0))), h("i", { style: { "--p": 50 + Math.max(-100, Math.min(100, v || 0)) / 2 } }));

  // ------------------------------------------------------------------ objectives

  ig.own("hub.objectives", {
    place: "cups",
    mid: true,
    title: L("Saisonziele", "Season objectives"),
    when: () => !!ig.career() && !!(S().player && S().player.objectives),
    load: () => {
      const o = S().player.objectives;
      // the titles plugin's challenges: a group like the others, its rewards are titles
      const x = safe(() => RLC.titles.challenges(), []);
      if (!x.length) return o;
      const done = x.filter((e) => e.unlocked).length;
      return { ...o, groups: [...o.groups, { key: "titles", kind: "titles", name: t(L("Titel-Herausforderungen", "Title challenges")), state: done === x.length ? "done" : "open", done, of: x.length, objectives: x.map((e) => ({ text: e.task, have: e.progress, target: e.goal, done: e.unlocked, title: e })) }] };
    },
    sig: (v) => [v.xp, v.done, v.bar, v.groups.map((x) => [x.state, x.done, x.objectives.map((o) => o.have)])],
    sub: (v) => t(L("{a} von {b} geschafft", "{a} of {b} done"), { a: v.done, b: v.of }),
    view(v) {
      const xp = (n) => `+${n} XP`;
      const word = { open: L("Läuft", "Open"), done: L("Geschafft", "Done"), out: L("Nicht qualifiziert", "Not qualified"), missed: L("Vorbei", "Over"), locked: L("Später", "Later") };
      const order = [...v.groups.filter((x) => x.state === "open"), ...v.groups.filter((x) => x.state === "locked"), ...v.groups.filter((x) => !["open", "locked"].includes(x.state))];
      const items = [];
      let was = "";
      for (const x of order) {
        const hd = x.state === "open" ? "now" : x.state === "locked" ? "next" : "past";
        if (hd !== was) items.push({ head: { now: L("Jetzt", "Now"), next: L("Kommt noch", "Coming up"), past: L("Vorbei", "Over") }[hd] });
        was = hd;
        items.push(x);
      }
      const ld = ig.listDetail({
        id: "obj",
        items,
        key: (x) => String(x.key),
        head: (x) => x.head,
        row: (x) => ({ art: x.state === "done" ? ctx.icon("check", 34) : ctx.icon(x.kind === "season" ? "calendar" : x.kind === "titles" ? "medal" : x.kind === "open" ? "bracket" : "trophy", 34), title: tl(x.name), sub: x.state === "locked" && x.opens ? t(L("Ab {d}", "From {d}"), { d: ig.date(x.opens) }) : word[x.state] || "", side: h("b", { class: "cr-of" }, String(x.done), h("small", null, "/" + x.of)), cls: x.state === "missed" || x.state === "out" ? "cr-off" : "" }),
        detail: (x) =>
          ig.panel(
            null,
            who(h("span", { class: "cr-ring", style: { "--p": Math.round((x.done / Math.max(1, x.of)) * 100) } }, h("b", null, `${x.done}/${x.of}`)), tl(x.name), x.state === "locked" && x.opens ? t(L("Ab {d}", "From {d}"), { d: ig.date(x.opens) }) : x.state === "open" && x.ends ? t(L("Bis {d}", "Until {d}"), { d: ig.date(x.ends) }) : word[x.state]),
            h("div", { class: "cr-goals" }, x.objectives.map((o) => h("div", { class: o.done ? "done" : "" }, h("span", null, o.done ? ctx.icon("check", 20) : null, h("b", null, tl(o.text)), o.title ? h("em", { class: "titles-fx-" + o.title.id }, o.title.title) : h("em", null, xp(o.xp))), h("div", null, ig.track(Math.min(1, (o.have || 0) / Math.max(1, o.target)), false), h("small", null, `${Math.min(o.have || 0, o.target)} / ${o.target}`))))),
            x.kind === "titles" ? null : h("div", { class: "g-box cr-all" }, h("span", null, t(x.paid ? L("Bonus erhalten", "Bonus received") : L("Alles geschafft", "All done"))), h("b", null, xp(x.bonus) + (x.trust ? " · " + t(L("Vertrauen des Trainers", "manager's trust")) : "")))
          ),
        run: () => {},
      });
      const b = v.bar || {};
      return {
        left: {
          nodes: [
            b.rating != null ? h("div", { class: "g-panel g-glass mv cr-xp" }, h("b", null, String(Math.floor(b.rating))), h("div", null, ig.track(b.max ? 1 : b.frac || 0), h("small", null, b.max ? t(L("Höchstes Rating", "Top rating")) : `${Math.round(b.xp || 0)} / ${Math.round(b.of || 0)} XP`)), h("b", null, b.max ? "" : String(b.next != null ? b.next : ""))) : null,
            h("div", { class: "cr-under" }, ig.scroll("obj", ld.list)),
          ],
        },
        right: { nodes: ig.scroll("obj-d", ld.detail) },
      };
    },
  });

  // ------------------------------------------------------------------ mail (agency of a player, inbox of a manager)

  /** which mails were new when the page was opened: they keep their dot until you leave, the game marks them read */
  let fresh = new Set();
  let freshAt = 0;
  const isNew = (m) => m.unread || fresh.has(m.id);
  function readMails() {
    const list = (C().inbox || []).filter((m) => m.unread);
    if (Date.now() - freshAt > 20000) fresh = new Set();
    freshAt = Date.now();
    if (!list.length) return;
    list.forEach((m) => fresh.add(m.id));
    const r = safe(() => window.hub.inboxRead(), null);
    Promise.resolve(r)
      .then((x) => {
        if (x && x.ok !== false && x.career) ctx.game.set("S", x);
        if (ctx.game.refresh) return ctx.game.refresh();
      })
      .catch(() => {});
  }
  const needs = (m) => safe(() => g("msgNeedsYou")(m, C()), false);
  const from = (m) => safe(() => g("msgFrom")(m), "");
  const bodyOf = (m) => plain(safe(() => g("mailBodyHtml")(m), m.body));
  /** the buttons of a mail, also those a plugin puts there: what they do stays with whoever made them */
  /** a bid is answered on the transfers page, not in the game's own paper dialog */
  function toTransfers(part) {
    ig.openPage("hub.transfers");
    let tries = 0;
    const pick = () => {
      if (ig.state.front !== "tab/hub.transfers") return tries++ < 20 && setTimeout(pick, 100);
      // its parts in order: market, scouting, my bids, received
      const b = document.querySelectorAll("#ig .ig-screen:not(.out) .ig-seg button")[part === "in" ? 3 : 2];
      if (b) return /** @type {HTMLElement} */ (b).click();
      // a player was left open there: the parts are one step back
      if (tries === 10) ig.screens.get("tab/hub.transfers").back();
      if (tries++ < 20) setTimeout(pick, 100);
    };
    pick();
  }
  function mailButtons(page, m) {
    const d = document.createElement("div");
    d.innerHTML = safe(() => g("msgActionsHtml")(m, C()), "");
    return [...d.querySelectorAll("button, [data-action]")].map((b, i) => {
      const data = { .../** @type {HTMLElement} */ (b).dataset };
      return {
        id: i,
        label: (b.textContent || "").trim(),
        main: b.classList.contains("primary") || b.classList.contains("gold"),
        off: /** @type {any} */ (b).disabled,
        run: () => {
          if (data.action === "career-open") return agency.open("move:" + data.oid), ig.state.front === "tab/hub.agency" ? null : ig.openPage("hub.agency");
          const part = { "deal-open-bid": "in", negotiate: "bids" }[data.action];
          if (part && ig.screens.has("tab/hub.transfers")) return toTransfers(part);
          ig.act(data);
          soon(page);
        },
      };
    });
  }
  /** an action of the game runs on its own time: look again a little later */
  const soon = (page) => [250, 900, 2200].forEach((ms) => setTimeout(() => page.load(), ms));
  /** where a mail leads to */
  function mailGoal(m) {
    const to = safe(() => g("mailTarget")(m), "");
    if (!to || to === "inbox" || (to === "agency" && ig.state.front === "tab/hub.agency")) return null;
    const tab = RLC.shell.tabs.get(to.includes(".") ? to : "hub." + to);
    if (to === "mycontract") return { title: L("Zum Vertrag", "To the contract"), run: () => (agency.open("contract"), ig.state.front !== "tab/hub.agency" && ig.openPage("hub.agency")) };
    if (tab && (!tab.visible || tab.visible())) return { title: ig.nameOf(tab), run: () => ig.openPage(tab.id) };
    const names = { training: L("Zum Training", "To training"), worldcup: L("Zum World Cup", "To the World Cup"), duels: L("Zu den Duellen", "To the duels") };
    return { title: names[to] || L("Öffnen", "Open"), run: () => g("goToMailTarget")(to) };
  }
  const MAIL_ICON = { news: "news", salary: "coin", training: "dumbbell", board: "briefcase", scout_report: "search", offer_in: "forward", offer_rejected: "forward", fee_accepted: "forward", transfer_done: "check", transfer_failed: "close", intl_offer: "globe", intl: "globe", intl_callup: "globe", absence: "pulse", objectives: "target", career_offer: "forward", career_reply: "forward", career_contract: "edit", contract_expiring: "edit", contract_rejected: "edit", welcome: "chat", review: "chart" };
  let older = 60;
  function mailView(page) {
    const all = (C().inbox || []).slice().reverse();
    if (!all.length) return { left: { nodes: ig.empty("inbox", L("Keine Post", "No mail"), L("Club, Trainer und Nationalteam schreiben dir hierher.", "The club, the manager and your national team write to you here.")) } };
    const want = all.filter(needs);
    const rest = all.filter((m) => !want.includes(m));
    const items = [...(want.length ? [{ head: L("Wartet auf dich", "Waiting for you") }, ...want, { head: L("Alle Mails", "All mail") }] : []), ...rest.slice(0, older)];
    if (rest.length > older) items.push({ id: "more", more: rest.length - older });
    const ld = ig.listDetail({
      id: "mail",
      items,
      key: (m) => String(m.id),
      head: (m) => m.head,
      row: (m) => (m.more ? { art: ctx.icon("calendar", 30), title: t(L("Ältere zeigen ({n})", "Show older ones ({n})"), { n: m.more }), run: () => ((older += 100), page.draw()) } : { cls: isNew(m) ? "cr-new" : "", art: ctx.icon(MAIL_ICON[m.type] || "inbox", 30), title: m.title, sub: from(m) + "  ·  " + short(m.date), side: needs(m) ? chip(L("Antworten", "Answer"), "hot") : isNew(m) ? h("i", { class: "cr-dot" }) : null }),
      detail: (m) => {
        if (m.more) return null;
        const list = mailButtons(page, m);
        const to = mailGoal(m);
        const main = list.find((b) => b.main) || (list.length === 1 ? list[0] : null);
        return ig.panel(
          null,
          who(h("span", { class: "cr-ico" }, ctx.icon(MAIL_ICON[m.type] || "inbox", 40)), m.title, from(m) + "  ·  " + ig.date(m.date)),
          ig.scroll("mail/" + m.id, h("p", { class: "cr-mail" }, bodyOf(m))),
          main ? go(`mail/${m.id}/${main.id}`, null, main.label, main.run, { off: main.off }) : null,
          list.length > (main ? 1 : 0) || to ? btns(list.filter((b) => b !== main).map((b) => ig.btn2(`mail/${m.id}/${b.id}`, null, b.label, b.run)), to ? ig.btn2(`mail/${m.id}/to`, "forward", to.title, to.run) : null) : null
        );
      },
      run: (m) => {
        const b = mailButtons(page, m).find((x) => x.main && !x.off);
        const to = mailGoal(m);
        if (b) b.run();
        else if (to && m.type !== "news") to.run();
      },
    });
    return { left: { nodes: ig.scroll("mail", ld.list) }, right: { nodes: ld.detail } };
  }

  /** a talk: what was said, the newest at the bottom @param {{ me: boolean, note?: boolean, name?: string, text: string }[]} list */
  function talk(id, list) {
    const box = ig.scroll("talk/" + id, list.length ? list.map((m) => (m.note ? h("div", { class: "cr-note" }, m.text) : h("div", { class: ["cr-msg", m.me && "me"] }, m.name ? h("small", null, m.name) : null, h("span", null, m.text)))) : h("p", { class: "cr-none" }, t(L("Noch nichts geschrieben.", "Nothing said yet."))));
    box.classList.add("cr-talk");
    setTimeout(() => (box.scrollTop = 1e6), 0);
    return box;
  }
  const say = (key, o, run, first) => ig.row({ key, first, title: o.label, sub: o.disabled && o.why ? o.why : o.detail || "", off: !!o.disabled, run, cls: "cr-say" + (o.tone === "cold" ? " cold" : ""), side: chev() });

  // ------------------------------------------------------------------ the agency: contract, move, manager, agent, coach, sponsors

  const STAND = { secure: "good", fine: "good", pressure: "warn", warning: "bad", listed: "bad", leaving: "bad", free: "bad" };
  const standing = () => {
    const s = S().player && S().player.standing;
    return s ? { s, word: safe(() => g("standingWords")()[s.level], ""), tip: safe(() => g("standingTip")(s), ""), cls: STAND[s.level] || "" } : null;
  };
  const clauses = (c) => [
    [L("Bonus pro Tor", "Goal bonus"), c && c.goal ? full(c.goal) : tl("None")],
    [L("Bonus pro Vorlage", "Assist bonus"), c && c.assist ? full(c.assist) : tl("None")],
    [L("Bonus Turnier-MVP", "Tournament MVP bonus"), c && c.mvp ? full(c.mvp) : tl("None")],
  ];
  const unit = () => safe(() => g("wageUnit")(), null) || { per: 1, step: "50", min: "50" };
  const bonusStep = () => (unit().per === 1 ? 50 : 1000);
  /** the terms being set up: { wage, seasons, goal, assist, mvp } */
  let draft = null;
  function terms(page, d, key, locked) {
    const open = (S().player && S().player.contract && S().player.contract.bonusOpen) || {};
    const u = unit();
    const put = (k, v) => ((d[k] = Math.max(k === "wage" ? u.per * Number(u.min) : 0, Math.round(v))), page.draw());
    const num = (k, label, step) => {
      const o = open[k];
      const shut = o && !o.open && !(d[k] > 0);
      // the further you push, the bigger the steps
      const by = step * (d[k] >= step * 200 ? 10 : d[k] >= step * 60 ? 4 : 1);
      return dial({ key: `${key}/${k}`, label, note: shut ? t(L("Ab Rating {n}", "From rating {n}"), { n: o.at }) : null, value: shut ? "–" : d[k] ? full(d[k]) : tl("None"), off: locked || shut, step: (n) => put(k, d[k] + n * by), run: async () => { const x = await typeNumber(label, d[k]); if (x != null) put(k, x); } });
    };
    return [
      num("wage", L("Lohn pro Woche", "Wage a week"), u.per * Number(u.step)),
      dial({ key: `${key}/len`, label: L("Laufzeit", "Length"), value: seasons(d.seasons), off: locked, step: (n) => ((d.seasons = Math.max(1, Math.min(4, d.seasons + n))), page.draw()) }),
      num("goal", L("Bonus pro Tor", "Goal bonus"), bonusStep()),
      num("assist", L("Bonus pro Vorlage", "Assist bonus"), bonusStep()),
      num("mvp", L("Bonus Turnier-MVP", "Tournament MVP bonus"), bonusStep()),
    ];
  }
  const termsOf = (d) => ({ wage: d.wage, seasons: d.seasons, clauses: { goal: d.goal, assist: d.assist, mvp: d.mvp } });
  const talks = () => {
    const c = S().player && S().player.contract;
    return (c && c.talks) || null;
  };

  const PAGES = {
    contract: {
      icon: "edit",
      title: L("Vertrag", "Contract"),
      line: () => {
        const c = S().player.contract;
        return c && c.clubId != null ? `${week(c.wage)}  ·  ${tln("{n} season left", "{n} seasons left", c.seasons)}` : tl("You have no club, so there is no contract.");
      },
      side: () => {
        const x = talks();
        const s = standing();
        return x && x.status === "countered" ? chip(L("Gegenangebot", "Counter offer"), "hot") : s ? chip(s.word, s.cls) : null;
      },
      about() {
        const c = S().player.contract;
        if (!c || c.clubId == null) return ig.panel(null, ig.line(tl("You have no club, so there is no contract.")));
        const s = standing();
        const club = clubOf(c.clubId);
        const e = c.earned || {};
        const keep = s && s.s.lastSeason && { keep: tl("The club wants to keep you"), depends: tl("Depends on this season"), release: tl("Will not be renewed") }[s.s.verdict];
        return [
          ig.panel(null, who(ig.crest(ig.logo(club), club.name), club.name, [tln("{n} season left", "{n} seasons left", c.seasons), c.signed ? t(L("seit {d}", "since {d}"), { d: ig.date(c.signed) }) : ""].filter(Boolean).join("  ·  ")), ig.kv([[L("Lohn", "Wage"), week(c.wage)], ...clauses(c.clauses), s ? [L("Stand beim Club", "Club standing"), s.word, s.cls] : null, keep ? [L("Verlängerung", "Renewal"), keep] : null]), s && s.cls !== "good" ? ig.inset(s.tip) : null),
          ig.panel(L("Diese Saison", "This season"), ig.big([{ label: L("Tore", "Goals"), value: e.goals || 0 }, { label: L("Vorlagen", "Assists"), value: e.assists || 0 }, { label: "MVP", value: e.mvps || 0 }]), ig.kv([[L("Boni erhalten", "Bonuses paid"), full(e.paid)], [L("Preisgeld", "Prize money"), full(e.prize)]])),
        ];
      },
      page(page) {
        const c = S().player.contract;
        if (!c || c.clubId == null) return { left: { nodes: this.about() } };
        const club = clubOf(c.clubId);
        const x = c.talks;
        const last = !x ? "" : x.status === "refused" ? tl("{club} turned your last terms down.", { club: club.name }) : x.status === "lapsed" ? tl("Their last counter offer lapsed.") : x.status === "declined" ? tl("You turned their last counter offer down.") : x.status === "signed" ? tl("Your last talks ended in a new contract.") : "";
        let right;
        if (x && x.status === "sent") right = { title: L("Deine Forderung", "Your terms"), nodes: ig.panel(null, ig.kv([[L("Lohn", "Wage"), week(x.wage)], [L("Laufzeit", "Length"), seasons(x.seasons)], ...clauses(x.clauses)]), ig.inset(tl("{club} will answer by {date}.", { club: club.name, date: short(x.replyOn) }))) };
        else if (x && x.status === "countered" && x.counter) {
          const answer = (yes) => api(page, (hub) => hub.careerContractAnswer(yes), yes ? tl("Signed. Your new contract starts now.") : tl("You turned it down."));
          right = { title: L("Ihr Gegenangebot", "Their counter offer"), nodes: ig.panel(null, ig.kv([[L("Lohn", "Wage"), week(x.counter.wage), x.counter.wage > c.wage ? "good" : ""], [L("Laufzeit", "Length"), seasons(x.counter.seasons)], ...clauses(x.counter.clauses), [L("Gilt bis", "Open until"), short(x.expires)]]), go("ct/yes", "edit", L("Unterschreiben", "Sign"), () => answer(true)), btns(ig.btn2("ct/no", "close", L("Ablehnen", "Turn down"), () => answer(false)))) };
        } else {
          if (!draft || draft.of !== "own") draft = { of: "own", wage: c.wage, seasons: Math.max(1, Math.min(4, c.seasons || 2)), goal: (c.clauses || {}).goal || 0, assist: (c.clauses || {}).assist || 0, mvp: (c.clauses || {}).mvp || 0 };
          const agent = S().careerChat && S().careerChat.agent;
          const hint = c.block ? c.block : agent && c.band ? tl("I reckon {club} would go to between {lo} and {hi} a week, bonuses included. Ask for much more and they will turn you down.", { club: club.name, lo: fm(c.band[0]), hi: fm(c.band[1]) }) : t(L("Ohne Agent weisst du nicht, wie weit {club} geht. Wer zu viel will, bekommt ein Nein.", "Without an agent you do not know how far {club} will go. Ask too much and they say no."), { club: club.name });
          const send = async () => {
            const r = await safe(() => window.hub.careerContract(termsOf(draft)), null);
            if (take(r, r && r.replyOn ? tl("Sent. The club will answer by {date}.", { date: short(r.replyOn) }) : null)) draft = null;
            page.load();
          };
          right = { title: L("Neuer Vertrag", "New contract"), nodes: [h("div", { class: "g-cards g-rows" }, terms(page, draft, "ct", !!c.block)), ig.inset(h("div", null, last ? ig.line(last, "dim") : null, ig.line((c.invited && !c.block ? tl("Now is the time to ask - you are playing well.") + " " : "") + hint))), go("ct/send", "forward", L("An den Club schicken", "Send to the club"), send, { off: !!c.block })] };
        }
        return { left: { nodes: this.about() }, right };
      },
    },
    move: {
      icon: "forward",
      title: L("Clubwechsel", "Transfer"),
      show: () => !!S().careerMove,
      line: () => {
        const n = S().careerMove.offers.filter((o) => o.status === "pending").length;
        return n ? tln("{n} offer", "{n} offers", n).replace(/^\{.*$/, String(n)) : S().careerMove.request ? t(L("Du willst weg, noch kein Angebot", "You want to leave, no offer yet")) : t(L("Kein Angebot", "No offer"));
      },
      side: () => (S().careerMove.offers.some((o) => o.status === "pending") ? chip(L("Angebot", "Offer"), "hot") : null),
      about: () => {
        const m = S().careerMove;
        const w = m.window || {};
        return ig.panel(null, name(L("Clubwechsel", "Transfer")), ig.kv([[L("Transferfenster", "Transfer window"), w.open ? t(L("Offen", "Open")) : t(L("Geschlossen", "Closed")), w.open ? "good" : ""], w.open && w.closesOn ? [L("Schliesst am", "Closes on"), ig.date(w.closesOn)] : !w.open && (w.nextOpens || w.opensOn) ? [L("Öffnet am", "Opens on"), ig.date(w.nextOpens || w.opensOn)] : null, [L("Dein Lohn", "Your wage"), week(m.myWage)], m.clubAsk ? [L("Dein Club will etwa", "Your club asks about"), fm(m.clubAsk)] : null]));
      },
      page(page, arg) {
        const m = S().careerMove;
        const offers = m.offers.slice().sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || b.id - a.id);
        const regions = [["any", tl("Any region")], ["home", tl("Only {region}", { region: regionOf(m.home) })], ...(m.regions || []).filter((x) => x.id !== m.home).map((x) => [x.id, regionOf(x.id)])];
        const at = Math.max(0, regions.findIndex((x) => x[0] === m.region));
        const where = (m.regions || []).length > 1 && m.home ? dial({ key: "mv/region", label: L("Clubs aus", "Clubs from"), value: regions[at][1], step: (n) => api(page, (hub) => hub.careerRegion(regions[(at + n + regions.length) % regions.length][0])) }) : null;
        const leave = ig.row({ key: "mv/ask", title: L("Ich will weg", "I want to leave"), sub: m.request ? L("Der Club weiss, dass du gehen willst", "The club knows you want to go") : L("Sagst du es dem Club, kommen mehr Angebote", "Tell the club and more offers come in"), side: h("span", { class: ["s-switch", m.request && "on"] }), run: async () => (m.request || (await ask(L("Dem Club sagen, dass du weg willst?", "Tell the club you want to leave?"), L("Deinem Trainer gefällt das nicht.", "Your manager will not like it."), L("Ja, sagen", "Yes, tell them")))) && api(page, (hub) => hub.careerRequest(!m.request)) });
        const ld = ig.listDetail({
          id: "mv/offers",
          items: offers,
          key: (o) => String(o.id),
          row: (o) => {
            const c = clubOf(o.teamId);
            const w = { pending: L("Wartet", "Waiting"), accepted: L("Angenommen", "Accepted"), rejected: L("Abgelehnt", "Turned down"), countered: L("Verhandelt", "In talks"), expired: L("Verfallen", "Expired") }[o.status];
            return { art: ig.crest(ig.logo(c), c.name), title: c.name || o.club, sub: `${week(o.wage)}  ·  ${seasons(o.seasons)}`, side: o.status === "pending" ? chip(L("Antworten", "Answer"), "hot") : w ? t(w) : "", cls: o.status === "pending" ? "" : "cr-off" };
          },
          detail: (o) => offerPanel(page, m, o),
          run: () => {},
        });
        if (arg) safe(() => ld.list.querySelector(`[data-focus-key="mv/offers/${arg}"]`).dispatchEvent(new Event("focus")), 0);
        return {
          left: { nodes: [h("div", { class: "g-cards g-rows" }, where, leave), h("div", { class: "cr-gap" }, ig.sec(L("Angebote", "Offers")), offers.length ? ig.scroll("mv/list", ld.list) : ig.panel(null, ig.line(L("Noch kein Club hat geschrieben.", "No club has written yet."), "dim")))] },
          right: { nodes: offers.length ? ig.scroll("mv/d", ld.detail) : this.about() },
        };
      },
    },
    manager: {
      icon: "chat",
      title: L("Trainer", "Manager"),
      show: () => !!(S().careerChat && S().careerChat.manager),
      line: () => S().careerChat.manager.name,
      side: () => (S().careerChat.manager.unread ? chip(L("Neu", "New"), "hot") : t(L("Vertrauen {n}", "Trust {n}"), { n: S().careerChat.manager.trust })),
      about: () => {
        const m = S().careerChat.manager;
        return [ig.panel(null, who(face("", 92), m.name, m.styleText), ig.meter(L("Vertrauen in dich", "Trust in you"), m.trust / 100, m.trust), m.favourite ? ig.line(L("Du bist einer seiner Lieblinge.", "You are one of his favourites."), "dim") : null), ...stakes()];
      },
      page(page) {
        const m = S().careerChat.manager;
        const send = async (o) => {
          let arg = null;
          if (o.id === "playtime") {
            arg = await ctx.ui.choice({ title: L("Warum sollst du spielen?", "Why should you play?"), options: m.reasons.map((r) => ({ label: r.label, value: r.id })) });
            if (!arg) return;
          }
          await chat(page, "manager", o.id, arg);
        };
        return {
          left: { nodes: ig.panel(null, who(face("", 72), m.name, m.styleText), ig.meter(L("Vertrauen in dich", "Trust in you"), m.trust / 100, m.trust), talk("manager", m.messages.map((x) => ({ me: x.from === "me", note: x.from === "note", text: x.text })))) },
          right: { title: L("Was sagst du?", "What do you say?"), nodes: [...stakes(), m.mutedUntil ? ig.panel(null, ig.line(tl("{name} has muted you until {date}. Your messages will not be read before then.", { name: m.name, date: short(m.mutedUntil) }))) : null, ig.scroll("mg/opts", h("div", { class: "g-cards g-rows" }, m.options.map((o, i) => say("mg/" + o.id, o, () => send(o), !i))))] },
        };
      },
      read: "manager",
    },
    agent: {
      icon: "user",
      title: L("Agent", "Agent"),
      show: () => !!S().careerChat,
      line: () => {
        const a = S().careerChat.agent;
        return a ? `${a.name}  ·  ${a.agency}` : t(L("Du hast keinen Agenten", "You have no agent"));
      },
      side: () => (S().careerChat.agentUnread ? chip(L("Neu", "New"), "hot") : S().careerChat.agent && S().careerChat.agent.searching ? chip(L("Sucht Clubs", "Looking"), "good") : null),
      about: () => {
        const a = S().careerChat.agent;
        return a ? agentPanel(a) : ig.panel(null, name(L("Kein Agent", "No agent")), ig.line(tl("An agent takes a cut of your wage. In return clubs come in for you more often, the wages they offer go up, and the better ones reach bigger clubs - and leak your bids to the press, which your manager does not like.")));
      },
      page(page, arg) {
        const cc = S().careerChat;
        if (cc.agent && arg !== "all") {
          const send = (id) => async () => {
            if (id === "fire" && !(await ask(t(L("Von {name} trennen?", "Part ways with {name}?"), { name: cc.agent.name }), tl("No cut any more - and nobody working for you."), L("Trennen", "Part ways"), true))) return;
            await chat(page, "agent", id, null);
          };
          return {
            left: { nodes: ig.panel(null, who(face("", 72), cc.agent.name, tl("Your agent - {n}% of your wage", { n: Math.round(cc.agent.cut * 100) }), cc.agent.searching ? chip(L("Sucht Clubs", "Looking"), "good") : null), talk("agent", (cc.agentMessages || []).map((x) => ({ me: x.from === "me", note: x.from === "note", text: x.text })))) },
            right: {
              title: L("Was sagst du?", "What do you say?"),
              nodes: h("div", { class: "g-cards g-rows" }, [
                say("ag/find", { label: tl("Find me a club"), detail: tl("Your agent makes calls: clubs come in more often until the window shuts.") }, send("find"), true),
                say("ag/market", { label: tl("How is the market looking?"), detail: tl("Which clubs could take you right now.") }, send("market")),
                say("ag/renew", { label: tl("Let us talk about a new contract"), detail: tl("Set out your wage, length and bonuses - your agent takes them to the club.") }, send("renew")),
                say("ag/all", { label: t(L("Andere Agenten ansehen", "Look at other agents")), detail: t(L("Ein neuer ersetzt den alten", "A new one replaces the old one")) }, () => page.open("agent:all")),
                say("ag/fire", { label: tl("Part ways"), detail: tl("No cut any more - and nobody working for you."), tone: "cold" }, send("fire")),
              ]),
            },
          };
        }
        const hire = async (a) => {
          if (a.current) return page.open("agent");
          if (!a.willTake) return ctx.ui.toast(tl("{name} only takes on players rated {rating} or more, or with {followers} followers.", { name: a.name, rating: a.rating, followers: Math.round(a.followers / 1000) + "K" }));
          if (cc.agent && !(await ask(tl("{name} would replace {old}.", { name: a.name, old: cc.agent.name }), "", L("Wechseln", "Switch")))) return;
          ig.act({ action: "agent-hire", agent: a.tier });
          if (!cc.agent) setTimeout(() => page.sub && page.open("agent"), 1000);
          soon(page);
        };
        const ld = ig.listDetail({
          id: "ag/list",
          card: true,
          items: cc.agents || [],
          key: (a) => a.tier,
          row: (a) => ({ art: face("", 92), title: a.name, lines: [a.agency, tl("{n}% of your wage", { n: Math.round(a.cut * 100) })], cls: a.willTake ? "cr-slimcard" : "cr-slimcard cr-off", side: a.current ? ig.tag(L("Deiner", "Yours")) : a.willTake ? null : [ctx.icon("star", 24), h("small", null, t(L("ab {n}", "from {n}"), { n: a.rating }))] }),
          detail: (a) => [agentPanel(a), a.current ? go("ag/fire2", "close", L("Trennen", "Part ways"), async () => (await ask(t(L("Von {name} trennen?", "Part ways with {name}?"), { name: a.name }), "", L("Trennen", "Part ways"), true)) && (ig.act({ action: "agent-fire" }), soon(page)), { soft: true }) : go("ag/hire", "check", L("Verpflichten", "Hire"), () => hire(a), { off: !a.willTake })],
          run: hire,
        });
        return { title: L("Agenten", "Agents"), left: { nodes: ig.scroll("ag/list", ld.list) }, right: { nodes: ld.detail } };
      },
      read: "agent",
    },
    coach: {
      icon: "dumbbell",
      title: L("Privattrainer", "Private coach"),
      show: () => !!(S().player && S().player.coaches),
      line: () => {
        const c = S().player.coaches;
        return c.current ? `${c.current.name}  ·  ${c.current.xp}x XP` : c.open ? t(L("Mehr XP aus allem, was du spielst", "More XP from everything you play")) : t(L("Ab Rating {n}", "From rating {n}"), { n: c.need });
      },
      side: () => (S().player.coaches.open ? null : ctx.icon("medal", 24)),
      about: () => {
        const c = S().player.coaches;
        const now = c.current && c.coaches.find((x) => x.current);
        if (now) return coachPanel(now);
        const from = Math.min(...c.coaches.map((x) => x.price));
        return ig.panel(null, name(L("Privattrainer", "Private coach")), ig.line(L("Ein eigener Trainer holt mehr XP aus deinen Matches und Drills. Du zahlst ihn einmal.", "A coach of your own gets more XP out of your matches and drills. You pay once.")), ig.kv([[L("Zur Auswahl", "To choose from"), c.coaches.length], [L("Ab", "From"), fm(from)], c.open ? null : [L("Frei ab Rating", "Opens at rating"), c.need]]));
      },
      page(page) {
        const c = S().player.coaches;
        const hire = async (x) => {
          if (x.current || x.below) return;
          if (!c.open) return ctx.ui.toast(t(L("Privattrainer gibt es ab Rating {n}.", "Private coaches open at rating {n}."), { n: c.need }));
          if ((c.balance || 0) < x.cost) return ctx.ui.toast(tl("That is {amount} more than you have.", { amount: fm(x.cost - (c.balance || 0)) }));
          if (!(await ask(t(L("{name} für {money} verpflichten?", "Hire {name} for {money}?"), { name: x.name, money: fm(x.cost) }), c.current ? tl("{name} would replace {old}. You pay the difference.", { name: x.name, old: c.current.name }) : "", L("Verpflichten", "Hire")))) return;
          ig.act({ action: "coach-hire", coach: x.tier });
          soon(page);
        };
        const ld = ig.listDetail({
          id: "co/list",
          card: true,
          items: c.coaches,
          key: (x) => x.tier,
          row: (x) => ({ art: face(x.photo ? "coaches/" + x.photo : "", 104), title: x.name, lines: [tl(x.title), x.current ? "" : x.below ? tl("You already have a better coach.") : fm(x.cost)], cls: "cr-slimcard" + (x.below || !c.open ? " cr-off" : ""), side: x.current ? ig.tag(L("Deiner", "Yours")) : h("b", { class: "cr-num" }, x.xp + "x") }),
          detail: (x) => [coachPanel(x), x.current || x.below ? null : go("co/hire", "check", c.current ? L("Wechseln", "Upgrade") : L("Verpflichten", "Hire"), () => hire(x), { off: !c.open || (c.balance || 0) < x.cost, sub: !c.open ? t(L("Ab Rating {n}", "From rating {n}"), { n: c.need }) : fm(x.cost) })],
          run: hire,
        });
        return { left: { nodes: ig.scroll("co/list", ld.list) }, right: { nodes: ld.detail } };
      },
    },
    sponsors: {
      icon: "coin",
      title: L("Sponsoren", "Sponsors"),
      show: () => !!(S().player && S().player.sponsors),
      line: () => {
        const s = S().player.sponsors;
        const n = (S().mediaOffers || []).length;
        return !s.open ? tl("{n} followers needed", { n: count(s.need) }) : n ? t(L("{n} Angebote", "{n} offers"), { n }) : t(L("Gerade kein Angebot", "No offer right now"));
      },
      side: () => ((S().mediaOffers || []).some((o) => !o.accepted) ? chip(L("Angebot", "Offer"), "hot") : null),
      about: () => {
        const s = S().player.sponsors;
        return ig.panel(null, name(L("Sponsoren", "Sponsors")), s.open ? ig.line(L("Marken schreiben dir. Ein Dreh dauert Tage, eine Kampagne Wochenenden. In der Zeit spielt dein Club ohne dich.", "Brands write to you. A shoot takes days, a campaign weekends. Your club plays without you in that time.")) : [ig.line(L("Marken kommen, sobald dir genug Leute auf Y folgen.", "Brands come once enough people follow you on Y.")), ig.meter(L("Follower auf Y", "Followers on Y"), (s.followers || 0) / s.need, `${count(s.followers)} / ${count(s.need)}`)]);
      },
      page(page) {
        if (!S().player.sponsors.open || !(S().mediaOffers || []).length) return { left: { nodes: this.about() } };
        return media(page);
      },
    },
    mail: {
      icon: "inbox",
      title: L("Post", "Mail"),
      show: () => !RLC.shell.tabs.get("hub.inbox") || !(RLC.shell.tabs.get("hub.inbox").visible || (() => true))(),
      line: () => {
        const n = (C().inbox || []).filter(isNew).length;
        return n ? t(n === 1 ? L("1 neue Mail", "1 new mail") : L("{n} neue Mails", "{n} new mails"), { n }) : t(L("Nichts Neues", "Nothing new"));
      },
      side: () => ((C().inbox || []).some(needs) ? chip(L("Antworten", "Answer"), "hot") : (C().inbox || []).some(isNew) ? h("i", { class: "cr-dot" }) : null),
      about: () => ig.panel(L("Zuletzt", "Latest"), (C().inbox || []).slice(-5).reverse().map((m, i) => ig.row({ i, cls: "cr-slim", title: m.title, sub: from(m) + "  ·  " + short(m.date) }))),
      page: (page) => mailView(page),
    },
  };
  const count = (n) => safe(() => g("fmtFollowers")(n), String(n));
  const regionOf = (id) => safe(() => g("regionName")(id), id);

  const agentPanel = (a) =>
    ig.panel(
      null,
      who(face("", 92), a.name, a.agency),
      a.blurb ? ig.line(tl(a.blurb)) : null,
      ig.kv([
        [L("Anteil", "Cut"), [Math.round(a.cut * 100) + " % ", safe(() => (g("agentCutMoney")(a) ? `(${g("agentCutMoney")(a)}${t(L(" im Monat", " a month"))})` : ""), "")].join("")],
        [L("Clubs melden sich", "Clubs coming in"), t(L("{x}x so oft", "{x}x as often"), { x: a.bids })],
        [L("Lohn in Angeboten", "Wage in offers"), "+" + Math.round(a.pay * 100) + " %"],
        [L("Grössere Clubs", "Bigger clubs"), a.reach ? (a.reach === 1 ? t(L("Eine Stufe höher", "One level up")) : tl("+{n} levels", { n: a.reach })) : tl("No further than you")],
        [L("Presse", "The press"), safe(() => g("agentPressText")(a), ""), a.leak >= 0.2 ? "bad" : ""],
        [L("Nimmt", "Takes"), safe(() => g("agentNeedText")(a), ""), a.willTake ? "" : "bad"],
      ])
    );
  const coachPanel = (x) => ig.panel(null, who(face(x.photo ? "coaches/" + x.photo : "", 104), x.name, tl(x.title), h("b", { class: "cr-num" }, x.xp + "x")), x.blurb ? ig.line(tl(x.blurb)) : null, ig.kv([[L("XP aus Matches und Drills", "XP from matches and drills"), tl("{x} times as much", { x: x.xp }), "good"], [L("Preis", "Price"), fm(x.price)], x.current || x.below || x.cost === x.price ? null : [L("Du zahlst jetzt", "You pay now"), fm(x.cost)]]));
  /** what is at stake with the manager right now */
  function stakes() {
    const c = S().careerChat;
    return [
      c.test ? ig.panel(null, ig.line(tl("You start the next series")), ig.line(tl("Win it, or be the best player out there - or lose a lot of his trust."), "dim")) : null,
      c.target ? ig.panel(L("Sein Ziel für dich", "His target for you"), ig.meter(c.target.text, c.target.have / Math.max(1, c.target.need), `${c.target.have} / ${c.target.need}`), ig.line(t(L("Bis {d}", "Until {d}"), { d: short(c.target.until) }), "dim")) : null,
      c.blockUntil ? ig.panel(null, ig.line(tl("He will not hear about playing time until {date}.", { date: short(c.blockUntil) }), "dim")) : null,
    ].filter(Boolean);
  }
  async function chat(page, to, msg, arg) {
    try {
      const r = await window.hub.careerChat(to, msg, arg);
      if (take(r) && r.open === "contract") return page.open("contract");
      if (to === "agent" && msg === "fire") return page.open(null);
    } catch (e) {
      ctx.ui.toast(e.message || String(e), "error");
    }
    page.load();
  }

  /** an offer of a club for you */
  let counter = null;
  function offerPanel(page, m, o) {
    const c = clubOf(o.teamId);
    const answer = async (how, x) => {
      const r = await safe(() => window.hub.careerOffer(o.id, how, x || null), null);
      const mine = clubOf(C().userTeamId);
      if (take(r, how === "accept" ? tl("Signed. {club} will decide on the fee within a few days.", { club: mine.name }) : how === "counter" ? tl("Counter sent. {club} will come back to you in a few days.", { club: c.name }) : tl("You turned {club} down.", { club: c.name }))) counter = null;
      page.load();
    };
    const top = ig.panel(
      null,
      who(ig.crest(ig.logo(c), c.name), c.name || o.club, o.region ? regionOf(o.region) : "", o.final ? chip(L("Letztes Angebot", "Final offer"), "bad") : null),
      ig.kv([
        [L("Lohn", "Wage"), week(o.wage), o.wage > m.myWage ? "good" : o.wage < m.myWage ? "bad" : ""],
        [L("Dein Lohn jetzt", "Your wage now"), week(m.myWage)],
        [L("Laufzeit", "Length"), seasons(o.seasons)],
        [L("Rolle", "Role"), o.role === "starter" ? tl("Starter") : tl("Squad player"), o.role === "starter" ? "good" : ""],
        [L("Ablöse", "Transfer fee"), fm(o.fee), m.clubAsk && o.fee < m.clubAsk * 0.9 ? "bad" : ""],
        o.status === "pending" ? [L("Gilt bis", "Open until"), short(o.expires)] : null,
      ])
    );
    if (o.status !== "pending") return [top];
    if (counter && counter.of === o.id)
      return [ig.panel(null, who(ig.crest(ig.logo(c), c.name), c.name || o.club, t(L("Bietet {w}, {s}", "Offers {w}, {s}"), { w: week(o.wage), s: seasons(o.seasons) }))), h("div", { class: "g-cards g-rows" }, terms(page, counter, "mvc", false)), go("mv/send", "forward", L("Gegenangebot schicken", "Send counter offer"), () => answer("counter", termsOf(counter))), btns(ig.btn2("mv/cancel", "close", L("Doch nicht", "Never mind"), () => ((counter = null), page.draw())))];
    const ratio = m.clubAsk ? o.fee / m.clubAsk : 1;
    return [
      top,
      ig.inset(ig.line(ratio >= 1.1 ? L("Dein Club wird sehr wahrscheinlich verkaufen.", "Your club will very likely sell.") : ratio >= 0.9 ? L("Ob dein Club verkauft, ist offen.", "It is open whether your club sells.") : L("Dein Club wird wohl ablehnen: Die Ablöse ist zu tief.", "Your club will probably say no: the fee is too low.")), !o.final && o.stretch ? ig.line(t(L("Beim Lohn sind wohl {lo} bis {hi} drin.", "They would probably stretch to {lo} to {hi}."), { lo: fm(o.stretch[0]), hi: fm(o.stretch[1]) }), "dim") : null),
      go("mv/yes", "edit", L("Unterschreiben", "Sign"), async () => (await ask(t(L("Bei {club} unterschreiben?", "Sign with {club}?"), { club: c.name }), "", L("Unterschreiben", "Sign"))) && answer("accept")),
      btns(o.final ? null : ig.btn2("mv/counter", "edit", L("Gegenangebot", "Counter"), () => ((counter = { of: o.id, wage: o.stretch ? o.stretch[0] : o.wage, seasons: o.seasons, goal: 0, assist: 0, mvp: 0 }), page.draw())), ig.btn2("mv/no", "close", L("Ablehnen", "Turn down"), async () => (await ask(t(L("{club} absagen?", "Turn {club} down?"), { club: c.name }), "", L("Ablehnen", "Turn down"), true)) && answer("reject"))),
    ];
  }

  /** offers of brands: for you, or (manager) for your players */
  function media(page) {
    const list = safe(() => g("mediaOffers")(), S().mediaOffers || []);
    const kind = (o) => (o.kind === "campaign" ? L("Kampagne", "Campaign") : L("Dreh", "Shoot"));
    const long = (o) => (o.weeks ? t(o.weeks === 1 ? L("{n} Wochenende", "{n} weekend") : L("{n} Wochenenden", "{n} weekends"), { n: o.weeks }) : t(o.days === 1 ? L("{n} Tag", "{n} day") : L("{n} Tage", "{n} days"), { n: o.days || 1 }));
    const mark = (o) => {
      const src = safe(() => S().art.brandMarks[o.brandId], "");
      return h("span", { class: "cr-brand", style: { background: o.colour || "#333", color: o.ink || "#fff" } }, src ? h("img", { src, alt: "" }) : String(o.brandName || "?").slice(0, 3));
    };
    const warn = (o) => plain(safe(() => g("mediaWarnHtml")(o), ""));
    const accept = async (o) => {
      if (o.accepted) return;
      if (o.available === false || o.freeOn) return ctx.ui.toast(t(L("Gerade nicht verfügbar.", "Not available right now.")));
      if (!(await ask(t(L("{brand} zusagen?", "Say yes to {brand}?"), { brand: o.brandName }), warn(o), t(L("Zusagen für {money}", "Accept for {money}"), { money: fm(o.fee) })))) return;
      ig.act({ action: "media-accept", id: o.id });
      soon(page);
    };
    const mine = C().mode === "player";
    const ld = ig.listDetail({
      id: "media",
      items: list,
      key: (o) => String(o.id),
      row: (o) => ({ art: mark(o), title: o.brandName, sub: [mine ? "" : o.playerName, t(kind(o)), long(o)].filter(Boolean).join("  ·  "), side: o.accepted ? chip(safe(() => g("mediaLeftText")(o), ""), "good") : h("b", { class: "cr-money" }, fm(o.fee)) }),
      detail: (o) => [
        ig.panel(
          null,
          who(mark(o), o.brandName, [mine ? "" : o.playerName, t(kind(o))].filter(Boolean).join("  ·  ")),
          ig.scroll("media/" + o.id, h("p", { class: "cr-mail" }, plain(safe(() => g(mine ? "sponsorMailHtml" : "mediaMailHtml")(o), "")))),
          ig.kv([[L("Gage", "Fee"), fm(o.fee), "good"], [L("Dauer", "Takes"), long(o)], mine ? null : [L("Stimmung des Spielers", "The player's mood"), tl(safe(() => g("moodLabelOf")(o.pid), "–"))], o.accepted ? [L("Läuft noch", "Still running"), safe(() => g("mediaLeftText")(o), "")] : [L("Gilt noch", "Open for"), tln("{n} day", "{n} days", safe(() => g("mediaDaysLeft")(o), 0))]]),
          o.accepted || !warn(o) ? null : ig.inset(warn(o))
        ),
        o.accepted ? null : go("media/yes/" + o.id, "check", L("Zusagen", "Accept"), () => accept(o), { off: o.available === false || !!o.freeOn, sub: o.freeOn ? t(L("Frei ab {d}", "Free from {d}"), { d: short(o.freeOn) }) : null }),
      ],
      run: accept,
    });
    return { left: { nodes: ig.scroll("media", ld.list) }, right: { nodes: ld.detail } };
  }

  const agency = ig.own("hub.agency", {
    place: "career",
    mid: true,
    title: L("Karriere", "Career"),
    when: () => C().mode === "player" && !!S().player,
    load: () => ({ at: Date.now() }),
    every: 4000,
    sig: () => {
      const s = S();
      const c = s.careerChat || {};
      return [s.career && s.career.currentDate, (s.career.inbox || []).length, (s.career.inbox || []).filter(needs).length, s.player.contract, s.player.standing, s.careerMove, c.manager && [c.manager.messages.length, c.manager.trust, c.manager.options], c.agent && c.agent.tier, (c.agentMessages || []).length, s.player.coaches && [s.player.coaches.current, s.player.coaches.balance], s.player.sponsors, s.mediaOffers];
    },
    view(v, part, page) {
      const list = Object.entries(PAGES).filter(([, p]) => !p.show || safe(p.show, false));
      if (page.sub) {
        const [id, arg] = String(page.sub).split(":");
        const p = PAGES[id];
        if (p && list.some(([k]) => k === id)) {
          if (p.read && safe(() => (p.read === "agent" ? S().careerChat.agentUnread : S().careerChat.manager.unread), 0)) Promise.resolve(window.hub.careerChatRead(p.read)).then((r) => r && r.career && ctx.game.set("S", r)).catch(() => {});
          if (id === "mail") readMails();
          const out = p.page(page, arg);
          return { title: p.title, ...out };
        }
      }
      const ld = ig.listDetail({
        id: "agy",
        items: list,
        key: ([id]) => id,
        row: ([id, p]) => ({ art: ctx.icon(p.icon, 34), title: p.title, sub: p.line(), side: [safe(p.side, null), chev()], cls: "cr-tall" }),
        detail: ([, p]) => p.about(),
        run: ([id]) => page.open(id),
      });
      return { left: { nodes: ld.list }, right: { nodes: ig.scroll("agy/d", ld.detail) } };
    },
    sub: () => {
      const s = standing();
      return s && s.s.level !== "free" ? `${clubOf(C().userTeamId).name || ""}  ·  ${s.word}` : tl("Free agent");
    },
    action(a, page) {
      if (dialKey(a)) return true;
      if (a === "back" && page.sub === "agent:all") return page.open("agent"), true;
      if (a === "back" && counter) return (counter = null), page.draw(), true;
      return false;
    },
  });

  // ------------------------------------------------------------------ the inbox of a manager: mail, the players' talks, the office

  let budget = null; // the transfer budget being set up
  let bet = { side: null, stake: null, of: null };
  const morale = (c) => chip(tl(c.morale.label), { happy: "good", great: "good", angry: "bad", unhappy: "bad" }[c.morale.key] || "");
  const waits = (c) => !!((c.options || []).length || c.asking);

  function chats(page) {
    const list = (S().chats || []).slice().sort((a, b) => (waits(b) ? 1 : 0) - (waits(a) ? 1 : 0) || String(b.lastDate || "").localeCompare(String(a.lastDate || "")));
    if (!list.length) return { left: { nodes: ig.empty("chat", L("Noch keine Nachrichten", "No messages yet"), L("Deine Spieler schreiben dir, wenn sie etwas wollen.", "Your players write when they want something.")) } };
    const ld = ig.listDetail({
      id: "chat",
      items: list,
      key: (c) => String(c.playerId),
      row: (c) => {
        const m = c.messages[c.messages.length - 1];
        return { art: face(photoOf(c.playerId, c.name), 52), title: c.name, sub: m ? m.text : L("Noch nichts geschrieben", "Nothing said yet"), side: waits(c) ? chip(L("Antworten", "Answer"), "hot") : c.unread ? h("i", { class: "cr-dot" }) : m ? short(m.date) : null, cls: c.unread || waits(c) ? "cr-new" : "" };
      },
      detail: (c) => {
        const p = c.promise;
        const note = c.gone ? tl("He is no longer your player.") : p ? tl("You promised him {what}.", { what: safe(() => g("promiseWord")(p.kind), "") }) + " " + (p.matchesLeft != null ? tln("{n} consecutive start still required. Benching him breaks the promise.", "{n} consecutive starts still required. Benching him breaks the promise.", p.matchesLeft) : p.deadline ? tl("Deliver by {date}.", { date: short(p.deadline) }) : "") : "";
        const log = talk("p" + c.playerId, c.messages.map((m) => ({ me: m.from === "manager", text: m.text })));
        if ((c.options || []).length || note) log.classList.add("less");
        return [ig.panel(null, who(face(photoOf(c.playerId, c.name), 84), c.name, t(L("Rating {n}, {a} Jahre", "Rating {n}, age {a}"), { n: c.rating == null ? "?" : c.rating, a: c.age }), morale(c)), log), note ? ig.panel(null, ig.line(note)) : null, (c.options || []).length ? h("div", { class: "g-cards g-rows" }, c.options.map((o) => say(`chat/${c.playerId}/${o.id}`, o, () => (ig.act({ action: "chat-reply", pid: c.playerId, opt: o.id }), soon(page))))) : null];
      },
      onPick: (c) => c.unread && Promise.resolve(window.hub.chatRead(c.playerId)).then((r) => r && r.career && ctx.game.set("S", r)).catch(() => {}),
      run: () => {},
    });
    return { left: { nodes: ig.scroll("chat", ld.list) }, right: { nodes: ig.scroll("chat/d", ld.detail) } };
  }

  /** what is on the board's mind: the rows come from the game's own texts */
  function boardRows(key) {
    const d = document.createElement("div");
    d.innerHTML = safe(() => g("boardDetailHtml")(S().boardDetail, key), "");
    const cls = (el, pre) => ([...el.classList].map((c) => c.replace(pre, "")).find((c) => ["met", "on", "risk", "missed", "later", "none"].includes(c)) || "none");
    const tone = { met: "good", on: "good", risk: "warn", missed: "bad" };
    const bar = d.querySelector(".fac-row");
    const fill = bar && bar.querySelector("i");
    const goal = bar && bar.querySelector("em");
    return {
      bar: bar ? h("div", { class: "cr-goal" }, ig.meter(bar.querySelector(".fac-row-k").textContent, fill ? parseFloat(fill.style.width) / 100 : 0, bar.querySelector(".fac-row-v").textContent), goal ? h("u", { style: { left: goal.style.left } }) : null) : null,
      note: [...d.querySelectorAll(".bd-note")].map((x) => ig.line(x.textContent, "dim")),
      rows: [...d.querySelectorAll(".bd-row")].map((x) => [x.querySelector(".bd-row-t").textContent, x.querySelector(".bd-row-v") ? x.querySelector(".bd-row-v").textContent : "", tone[cls(x.querySelector(".bd-dot"), "bd-")] || "", !!x.querySelector(".bd-sub")]),
    };
  }
  const boardWord = (key) => {
    const b = S().boardDetail;
    const st = safe(() => g("boardItemStatus")(b, key), "none");
    return [key === "overview" ? safe(() => g("boardOverviewText")(b), "") : safe(() => g("boardStatusText")(st, ["youth", "brand", "financial"].includes(key)), ""), { met: "good", on: "good", risk: "warn", missed: "bad" }[st] || ""];
  };

  const bill = () => (S().econ && S().econ.bill) || { players: 0, staff: 0, creators: 0, total: 0 };
  const ledger = (kind) => ((S().econ && S().econ.ledger) || []).filter((x) => x.kind === kind).reduce((a, x) => a + x.amount, 0);
  const step$ = () => safe(() => g("moneyStep")(), 1000);
  const wageFor = (b, tr) => b.wage - Math.round((tr - b.transfer) / b.weeks / step$()) * step$();

  const OFFICE = {
    finances: {
      icon: "coin",
      title: L("Finanzen", "Finances"),
      show: () => !!S().budgetSplit,
      line: () => t(L("{a} für Transfers", "{a} for transfers"), { a: fm(S().budgetSplit.transfer) }),
      about: () => {
        const b = S().budgetSplit;
        const room = b.wage - bill().total;
        return ig.panel(null, name(L("Finanzen", "Finances")), ig.kv([[tl("Transfer budget"), fm(b.transfer)], [tl("Wage budget"), week(b.wage)], [tl("Wage room"), week(room), room >= 0 ? "good" : "bad"], [tl("Sponsorship"), tl("{money} / season", { money: fm(S().sponsor || 0) })]]));
      },
      page(page, arg) {
        const b = S().budgetSplit;
        const e = S().econ || {};
        if (arg === "bill") {
          const rows = e.billRows || [];
          const word = { player: tl("Players"), staff: tl("Staff"), creator: tl("Creators") };
          const items = ["player", "staff", "creator"].flatMap((k) => {
            const l = rows.filter((x) => x.kind === k);
            return l.length ? [{ head: `${word[k]}  ·  ${week(l.reduce((a, x) => a + x.wage, 0))}` }, ...l] : [];
          });
          const drop = async (x) => (await ask(tl("Release {name}", { name: x.name }) + "?", "", tl("Release"), true)) && (ig.act({ action: "creator-release", cid: x.id }), soon(page));
          const ld = ig.listDetail({ id: "of/bill", items, key: (x) => x.kind + x.id, head: (x) => x.head, row: (x) => ({ art: x.kind === "player" ? face(photoOf(x.id, x.name), 52) : ctx.icon(x.kind === "staff" ? "briefcase" : "users", 30), title: x.name, sub: plain(x.sub), side: week(x.wage) }), detail: (x) => ig.panel(null, who(x.kind === "player" ? face(photoOf(x.id, x.name), 84) : h("span", { class: "cr-ico" }, ctx.icon(x.kind === "staff" ? "briefcase" : "users", 40)), x.name, plain(x.sub)), ig.kv([[tl("Wage"), week(x.wage)], [L("Anteil an der Lohnliste", "Share of the wage bill"), Math.round((x.wage / Math.max(1, bill().total)) * 100) + " %"]]), x.kind === "creator" ? go("of/drop", "close", tl("Release"), () => drop(x), { soft: true }) : null), run: (x) => x.kind === "creator" && drop(x) });
          return { title: L("Lohnliste", "Wage bill"), left: { nodes: ig.scroll("of/bill", ld.list) }, right: { nodes: [ld.detail, h("div", { class: "cr-gap" }, ig.panel(null, ig.kv([[tl("Total"), week(bill().total)], [tl("Wage room"), week(b.wage - bill().total), b.wage >= bill().total ? "good" : "bad"]]), ig.line(tl("The board pays the wages inside your wage budget. Only what goes over it comes out of your bank."), "dim")))] } };
        }
        if (arg === "income") {
          const src = [["prize", "Prize money"], ["sale", "Player sales"], ["sponsor", "Sponsorship"], ["platform", "Y payout"], ["bonus", "Board bonus"], ["bet-won", "Bets returned"], ["allocation", "Board allocation"], ["media", "Media work"]].map(([k, w]) => [tl(w), Math.max(0, ledger(k))]).sort((a, x) => x[1] - a[1]);
          const sum = src.reduce((a, x) => a + x[1], 0);
          const paid = Math.abs(ledger("buy"));
          const got = ledger("sale");
          const r = e.ranks;
          const place = (label, n, mid) => (r ? ig.meter(label, 1 - (n - 1) / Math.max(1, r.of), t(L("Platz {n} von {of}", "{n} of {of}"), { n, of: r.of })) : null);
          return {
            title: L("Einnahmen", "Income"),
            left: { title: t(L("Bisher {n}", "So far {n}"), { n: fm(sum) }), nodes: ig.panel(null, sum ? src.filter((x) => x[1] > 0).map(([w, n]) => ig.meter(w, n / sum, fm(n))) : ig.line(L("Noch keine Einnahmen verbucht.", "No income booked yet."), "dim")) },
            right: { nodes: [ig.panel(L("Transfermarkt", "Transfer market"), ig.big([{ label: tl("Fees paid"), value: fm(paid) }, { label: tl("Fees received"), value: fm(got) }]), ig.kv([[tl("Net"), (got >= paid ? "+" : "") + fm(got - paid), got >= paid ? "good" : "bad"]])), r ? ig.panel(tl("Against the league"), place(tl("Richest"), r.budget), place(tl("Most valuable squad"), r.squad), place(tl("Biggest wage bill"), r.wages), ig.line(t(L("Mitte der Liga: {a} auf dem Konto, Kader für {b}", "Middle of the league: {a} in the bank, squad worth {b}"), { a: fm(r.medianBudget), b: fm(r.medianSquad) }), "dim")) : null] },
          };
        }
        const tr = budget == null ? b.transfer : Math.max(b.minTransfer || 0, Math.min(b.maxTransfer, budget));
        const wage = wageFor(b, tr);
        const moved = tr - b.transfer;
        const unit$ = Math.max(step$(), Math.round(b.maxTransfer / 40 / 1000) * 1000);
        const put = (n) => ((budget = Math.max(b.minTransfer || 0, Math.min(b.maxTransfer, n))), page.draw());
        const y = safe(() => g("payFromY")(), null);
        const hist = (e.history || []).map((x) => x.budget);
        const apply = () => api(page, async (hub) => { const r = await hub.setBudget(tr); if (r && r.ok !== false) budget = null; return r; }, moved > 0 ? tl("Moved {money} into the transfer budget.", { money: fm(moved) }) : tl("Moved {money} into the wage budget.", { money: fm(-moved) }));
        return {
          left: {
            title: L("Budget aufteilen", "Split the budget"),
            nodes: [
              ig.panel(null, ig.big([{ label: tl("Transfer budget"), value: fm(tr), cls: moved > 0 ? "g-up" : "" }, { label: tl("Wage budget"), value: fm(wage), sub: t(L("pro Woche", "a week")), cls: moved < 0 ? "g-up" : "" }])),
              h("div", { class: "g-cards g-rows cr-top" }, dial({ key: "of/move", first: true, label: L("Geld verschieben", "Move money"), note: moved ? (moved > 0 ? tl("Taking {money} out of wages", { money: fm(moved) }) : tl("Putting {money} into wages", { money: fm(-moved) })) : tl("Nothing moved yet"), value: fm(tr), step: (n) => put(tr + n * unit$), run: async () => { const x = await typeNumber(tl("Transfer budget"), tr); if (x != null) put(x); } })),
              go("of/apply", "check", tl("Confirm"), apply, { off: !moved }),
              moved ? btns(ig.btn2("of/reset", "back", tl("Reset"), () => ((budget = null), page.draw()))) : null,
            ],
          },
          right: {
            title: L("Der Club", "The club"),
            nodes: [
              ig.panel(null, ig.kv([[tl("In the bank"), fm(clubOf(C().userTeamId).budget)], e.ranks ? [tl("Squad value"), fm(e.ranks.squadValue)] : null, [L("Lohnliste", "Wage bill"), week(bill().total)], [tl("Wage room"), week(b.wage - bill().total), b.wage >= bill().total ? "good" : "bad"], [tl("Sponsorship"), tl("{money} / season", { money: fm(S().sponsor || 0) })], y ? [tl("Next Y payday"), `${fm(y.amount)}  ·  ${ig.when(y.days)}`] : null]), hist.length > 1 ? spark(hist, { height: 90 }) : null),
              btns(ig.btn2("of/bill", "users", L("Lohnliste", "Wage bill"), () => page.open("finances:bill")), ig.btn2("of/income", "chart", L("Einnahmen", "Income"), () => page.open("finances:income"))),
            ],
          },
        };
      },
    },
    board: {
      icon: "briefcase",
      title: L("Vorstand", "Board"),
      show: () => !!(S().board || S().boardDetail),
      line: () => (S().boardDetail ? boardWord("overview")[0] : tl("The board has nothing to judge this season.")),
      side: () => (S().boardDetail && boardWord("overview")[1] !== "good" ? chip(boardWord("overview")[0], boardWord("overview")[1]) : null),
      about: () => {
        if (!S().boardDetail) return ig.panel(null, ig.line(tl("The board has nothing to judge this season.")));
        const r = boardRows("overview");
        return ig.panel(null, name(boardWord("overview")[0]), r.bar, ig.kv(r.rows));
      },
      page() {
        if (!S().boardDetail) return { left: { nodes: this.about() } };
        const items = ["overview", "domestic", "continental", "financial", "brand", "youth"];
        const ld = ig.listDetail({
          id: "of/board",
          items,
          key: (k) => k,
          row: (k) => {
            const pr = k === "overview" || boardWord(k)[1] === "" ? null : safe(() => g("boardPriority")(S().boardDetail.levels[k]).label, null);
            return { art: ctx.icon({ overview: "briefcase", domestic: "bracket", continental: "trophy", financial: "coin", brand: "users", youth: "star" }[k], 32), title: safe(() => g("boardTileName")(k), k), sub: pr ? t(L("Wichtigkeit: {n}", "Priority: {n}"), { n: pr }) : k === "overview" ? L("So sieht dich der Vorstand", "How the board sees you") : L("Diese Saison nicht bewertet", "Not judged this season"), side: chip(...boardWord(k)), cls: "cr-tall" };
          },
          detail: (k) => {
            const r = boardRows(k);
            return ig.panel(null, name(safe(() => g("boardTileName")(k), k)), ig.line(safe(() => g("boardTileBlurb")(k), ""), "dim"), r.bar, r.note, h("div", { class: "g-kv cr-board" }, r.rows.map(([a, x, c, sub]) => h("div", { class: [c, sub && "sub"] }, h("span", null, a), h("b", null, x)))));
          },
          run: () => {},
        });
        return { left: { nodes: ld.list }, right: { nodes: ig.scroll("of/board", ld.detail) } };
      },
    },
    media: {
      icon: "star",
      title: L("Medienangebote", "Media offers"),
      line: () => {
        const n = (S().mediaOffers || []).filter((o) => !o.accepted).length;
        return n ? t(n === 1 ? L("1 Angebot für deine Spieler", "1 offer for your players") : L("{n} Angebote für deine Spieler", "{n} offers for your players"), { n }) : tl("No offers on the board.");
      },
      about: () => ig.panel(null, name(L("Medienangebote", "Media offers")), ig.line(L("Marken wollen deine Spieler. Der Club bekommt das Geld, der Spieler fehlt so lange.", "Brands want your players. The club gets the money, the player is away for that long.")), (S().mediaOffers || []).slice(0, 4).map((o, i) => ig.row({ i, cls: "cr-slim", title: o.brandName, sub: o.playerName, side: h("b", { class: "cr-money" }, fm(o.fee)) }))),
      page: (page) => ((S().mediaOffers || []).length ? media(page) : { left: { nodes: ig.empty("star", tl("No offers on the board.")) } }),
    },
    facilities: {
      icon: "home",
      title: L("Hauptquartier", "Headquarters"),
      show: () => !!(S().facilities && S().facilities.list.length),
      line: () => {
        const x = S().facilities.list.find((y) => y.owned);
        return x ? x.name : tl("The club has no headquarters yet.");
      },
      about: () => {
        const f = S().facilities;
        const x = f.list.find((y) => y.owned) || f.list[0];
        return facility(x, f);
      },
      page(page) {
        const f = S().facilities;
        const own = f.list.find((x) => x.owned);
        const buy = async (x) => {
          if (x.owned || x.below) return;
          if (!x.affordable) return ctx.ui.toast(tl("Not enough money ({money})", { money: fm(x.cost) }));
          if (await ask(`${x.name}?`, own ? tl("Your {name} is sold back for what you paid, so you only pay the difference.", { name: own.name }) : "", tl("Buy for {money}", { money: fm(x.cost) }))) (ig.act({ action: "fac-buy", tier: x.tier }), soon(page));
        };
        const ld = ig.listDetail({
          id: "of/fac",
          items: f.list,
          key: (x) => String(x.tier),
          row: (x) => ({ art: h("span", { class: "ig-photo cr-shot", style: { backgroundImage: `url("art/facilities/hq-${x.tier}.jpg")` } }), title: x.name, sub: x.owned ? tl("Your headquarters") : x.below ? tl("Below yours") : fm(x.cost), side: x.owned ? chip(L("Deins", "Yours"), "good") : null, cls: "cr-hq" + (!x.owned && (x.below || !x.affordable) ? " cr-off" : "") }),
          detail: (x) => [facility(x, f), x.owned || x.below ? null : go("of/fac/buy", "check", own ? L("Umziehen", "Move up") : L("Kaufen", "Buy"), () => buy(x), { off: !x.affordable, sub: x.affordable ? fm(x.cost) : tl("Not enough money ({money})", { money: fm(x.cost) }) })],
          run: buy,
        });
        return { left: { nodes: ig.scroll("of/fac", ld.list) }, right: { nodes: ld.detail } };
      },
    },
    bets: {
      icon: "target",
      title: L("Wetten", "Bets"),
      show: () => !!S().bets,
      line: () => {
        const n = S().bets.open.length;
        return n ? t(n === 1 ? L("1 Wette läuft", "1 bet running") : L("{n} Wetten laufen", "{n} bets running"), { n }) : t(L("{n} Partien offen", "{n} matches open"), { n: S().bets.cards.length });
      },
      about: () => {
        const b = S().bets;
        return ig.panel(null, name(L("Wetten", "Bets")), ig.line(L("Einsätze kommen aus dem Transferbudget.", "Stakes come out of the transfer budget.")), ig.kv([[L("Gesetzt", "Staked"), fm(b.staked)], [L("Zurückbekommen", "Returned"), fm(b.returned)], [L("Bilanz", "Balance"), (b.profit > 0 ? "+" : "") + fm(b.profit), b.profit > 0 ? "good" : b.profit < 0 ? "bad" : ""]]), b.open.slice(0, 4).map((x, i) => betLine(x, i)));
      },
      page(page) {
        const b = S().bets;
        const key = (c) => `${c.kind}:${c.ref}`;
        const items = [...b.cards.map((c) => ({ c, id: key(c) })), ...(b.open.length ? [{ head: L("Läuft", "Running") }, ...b.open.map((x, i) => ({ x, id: "o" + i }))] : []), ...(b.past.length ? [{ head: L("Vorbei", "Settled") }, ...b.past.slice(0, 12).map((x, i) => ({ x, id: "p" + i }))] : [])];
        if (!items.length) return { left: { nodes: ig.empty("target", L("Nichts zum Wetten", "Nothing to bet on"), L("Sobald das nächste Event ausgelost ist, stehen seine Serien hier.", "Once the next event is drawn, its series are here.")) } };
        const mine = (c) => c.kind === "match" && (c.homeId === b.myTeamId || c.awayId === b.myTeamId);
        const place = async (c) => {
          const r = await safe(() => window.hub.placeBet({ kind: c.kind, ref: c.ref, teamId: bet.side, stake: bet.stake }), null);
          if (take(r, r && r.bet ? tl("On at {odds}.", { odds: Number(r.bet.odds).toFixed(2) }) : null)) bet = { side: null, stake: null, of: null };
          page.load();
        };
        const ld = ig.listDetail({
          id: "of/bets",
          items,
          key: (x) => x.id || "h",
          head: (x) => x.head,
          row: (x) => {
            if (x.x) return { title: clubOf(x.x.teamId).name || "?", sub: x.x.label, side: betEnd(x.x), cls: "cr-slim" };
            const c = x.c;
            if (c.kind !== "match") return { art: ctx.icon("trophy", 32), title: c.name, sub: [t(L("Turniersieger", "Outright winner")), short(c.date)].join("  ·  ") };
            const [a, z] = [clubOf(c.homeId), clubOf(c.awayId)];
            return { art: h("span", { class: "cr-duo" }, ig.crest(ig.logo(a), a.name), ig.crest(ig.logo(z), z.name)), title: `${a.name} – ${z.name}`, sub: [c.eventName, short(c.date)].filter(Boolean).join("  ·  "), side: mine(c) ? chip(L("Dein Club", "Your club")) : null, cls: "cr-match" };
          },
          detail: (x) => {
            if (x.x) return ig.panel(null, name(clubOf(x.x.teamId).name || "?"), ig.line(x.x.label, "dim"), ig.kv([[L("Einsatz", "Stake"), fm(x.x.stake)], [L("Quote", "Odds"), Number(x.x.odds).toFixed(2)], [x.x.won || x.x.returned ? L("Ausgezahlt", "Paid out") : L("Möglich", "Possible"), fm(x.x.returned || x.x.stake * x.x.odds)]]));
            const c = x.c;
            const all = safe(() => g("betRunners")(c), []);
            if (bet.of !== x.id || !all.includes(bet.side)) bet = { of: x.id, side: mine(c) ? b.myTeamId : all[0], stake: bet.stake || b.min };
            const stake = Math.max(b.min, Math.min(bet.stake, Math.max(b.min, b.budget)));
            bet.stake = stake;
            const odds = c.odds[bet.side];
            const st = b.min * (stake >= b.min * 100 ? 20 : stake >= b.min * 20 ? 5 : 1);
            return [
              ig.panel(c.kind === "match" ? L("Wer gewinnt?", "Who wins?") : c.name, ig.scroll("of/run", h("div", { class: "cr-odds" }, all.map((id) => h("button", { class: ["cr-odd", id === bet.side && "on"], "data-focus-key": `bet/${x.id}/${id}`, disabled: mine(c) && id !== b.myTeamId ? true : null, onclick: () => ((bet.side = id), page.draw()) }, ig.crest(ig.logo(clubOf(id)), clubOf(id).name), h("span", null, clubOf(id).name), h("b", null, Number(c.odds[id]).toFixed(2)))))), mine(c) ? ig.line(tl("Your club is in this one, so the only side you can back is your own."), "dim") : null),
              dial({ key: "bet/stake", label: L("Einsatz", "Stake"), note: t(L("Zurück gäbe es {n}", "Would return {n}"), { n: fm(stake * odds) }), value: fm(stake), step: (n) => ((bet.stake = stake + n * st), page.draw()), run: async () => { const n = await typeNumber(L("Einsatz", "Stake"), stake); if (n != null) ((bet.stake = n), page.draw()); } }),
              go("bet/go", "check", L("Setzen", "Place bet"), () => place(c), { off: stake > b.budget, sub: stake > b.budget ? tl("Transfer budget {money}", { money: fm(b.budget) }) : null }),
            ];
          },
          run: (x) => {
            const el = x.c && document.querySelector(`[data-focus-key="bet/${x.id}/${bet.side}"]`);
            if (el) ctx.focus.mark(el, true);
          },
        });
        return { left: { nodes: ig.scroll("of/bets", ld.list) }, right: { nodes: ld.detail } };
      },
    },
  };
  const betEnd = (x) => (x.won ? h("b", { class: "g-up" }, "+" + fm(x.returned)) : x.returned ? tl("void") : x.won === false ? h("b", { class: "g-down" }, "-" + fm(x.stake)) : `${fm(x.stake)} @ ${Number(x.odds).toFixed(2)}`);
  const betLine = (x, i) => ig.row({ i, cls: "cr-slim", title: clubOf(x.teamId).name || "?", sub: x.label, side: betEnd(x) });
  const facility = (x, f) => {
    const top = f.list[f.list.length - 1];
    const own = f.list.find((y) => y.owned);
    const a = safe(() => g("facilityStats")(own, top), []);
    const z = safe(() => g("facilityStats")(x, top), []);
    return ig.panel(null, wide(`art/facilities/hq-${x.tier}.jpg`), who(null, x.name, safe(() => g("facilityBlurb")(x.key), "")), z.map(([label, p, val], i) => ig.meter(label, p, own && !x.owned && !x.below && a[i][2] !== val ? `${a[i][2]}  →  ${val}` : val)));
  };

  const inbox = ig.own("hub.inbox", {
    place: "club",
    mid: true,
    title: L("Büro", "Office"),
    when: () => !!ig.career() && C().mode !== "player",
    load: () => ({}),
    every: 4000,
    sig: () => {
      const s = S();
      return [s.career.currentDate, (s.career.inbox || []).map((m) => [m.id, m.resolved]), (s.career.inbox || []).filter(needs).length, s.budgetSplit, s.boardDetail, s.mediaOffers, s.facilities, s.bets, (s.chats || []).map((c) => [c.messages.length, c.options, c.promise, c.morale])];
    },
    parts: () => [
      { id: "mail", title: L("Post", "Mail"), badge: (C().inbox || []).filter(needs).length || null },
      { id: "chat", title: L("Spieler", "Players"), badge: (S().chats || []).filter((c) => c.unread || waits(c)).length || null },
      { id: "office", title: L("Büro", "Office") },
    ],
    sub: () => clubOf(C().userTeamId).name || "",
    view(v, part, page) {
      if (part === "mail") return readMails(), mailView(page);
      if (part === "chat") return chats(page);
      const list = Object.entries(OFFICE).filter(([, p]) => !p.show || safe(p.show, false));
      if (page.sub) {
        const [id, arg] = String(page.sub).split(":");
        const p = OFFICE[id];
        if (p && list.some(([k]) => k === id)) return { title: p.title, ...p.page(page, arg) };
      }
      const ld = ig.listDetail({ id: "of", items: list, key: ([id]) => id, row: ([id, p]) => ({ art: ctx.icon(p.icon, 34), title: p.title, sub: p.line(), side: [p.side ? safe(p.side, null) : null, chev()], cls: "cr-tall" }), detail: ([, p]) => p.about(), run: ([id]) => page.open(id) });
      return { left: { nodes: ld.list }, right: { nodes: ig.scroll("of/d", ld.detail) } };
    },
    action(a, page) {
      if (dialKey(a)) return true;
      if (a === "back" && /^finances:/.test(String(page.sub))) return page.open("finances"), true;
      return false;
    },
  });

  // ------------------------------------------------------------------ job offers of other clubs (club-offers)

  ig.own("club-offers.main", {
    place: "club",
    mid: true,
    when: () => !!ig.career() && !!RLC.clubOffers && RLC.clubOffers.shown(),
    load: () => RLC.clubOffers.view() || { offers: [], history: [] },
    every: 3000,
    sub: (v) => (v.rep ? RLC.clubOffers.headLine(v) : ""),
    view(v, part, page) {
      const X = RLC.clubOffers;
      const past = (n) => (v.history || []).slice(0, n).map((x, i) => ig.row({ i, cls: "cr-slim", title: x.to ? `${x.from || "–"} → ${x.to}` : x.from, side: X.fmtDate(x.date) }));
      const rep = ig.panel(L("Dein Ruf", "Your reputation"), who(ctx.icon("star", 54), X.repName(v.rep ? v.rep.level : 0), v.club ? (typeof v.club === "string" ? v.club : v.club.name) : ""), v.rep && v.rep.value != null ? ig.track(Math.max(0, Math.min(1, v.rep.value > 1 ? v.rep.value / 100 : v.rep.value))) : null, v.window ? ig.kv([[L("Trainermarkt", "Manager market"), v.window.open ? X.windowName(v.window.kind) : t(L("Geschlossen", "Closed")), v.window.open ? "good" : ""], v.window.open && v.window.closesOn ? [L("Schliesst am", "Closes on"), X.fmtDate(v.window.closesOn)] : v.window.nextOpens ? [L("Öffnet am", "Opens on"), X.fmtDate(v.window.nextOpens)] : null]) : null);
      if (!(v.offers || []).length)
        return { left: { nodes: ig.empty("briefcase", L("Kein Angebot", "No offer"), L("Clubs melden sich in der Transferzeit, wenn deine Resultate sie beeindrucken.", "Clubs get in touch in the transfer window when your results impress them.")) }, right: { nodes: [rep, (v.history || []).length ? ig.panel(L("Deine Clubs", "Your clubs"), past(5)) : null] } };
      const accept = async (o) => {
        if (!(await ask(t(L("Zu {club} wechseln?", "Move to {club}?"), { club: o.name }), v.sacked ? "" : L("Du verlässt deinen jetzigen Club.", "You leave your current club."), L("Wechseln", "Move")))) return;
        await X.accept(o.id);
        page.load();
      };
      const no = async (id) => {
        await X.decline(id);
        page.load();
      };
      const ld = ig.listDetail({
        id: "off",
        card: true,
        items: v.offers,
        key: (o) => String(o.id),
        row: (o) => ({ art: ig.crest(ig.logo(X.teamOf(o.clubId) || {}), o.name), title: o.name, lines: [X.level(o.level), o.regionName], cls: "cr-slimcard", side: [h("b", null, "#" + o.regionPos), h("small", null, t(L("von {n}", "of {n}"), { n: o.regionN }))] }),
        detail: (o) => [ig.panel(null, who(ig.crest(ig.logo(X.teamOf(o.clubId) || {}), o.name), o.name, `${o.regionName}  ·  ${X.level(o.level)}`), ig.big([{ label: L("Transferbudget", "Transfer budget"), value: X.money(o.budget) }, { label: L("Lohnbudget", "Wage budget"), value: X.money(o.wageBudget), sub: t(L("pro Woche", "a week")) }]), (o.lineup || []).length ? ig.kv([[L("Startformation", "Starters"), o.lineup.join(", ")], o.expires && !v.sacked ? [L("Gilt bis", "Stands until"), X.fmtDate(o.expires)] : null]) : null, ig.inset(X.whyText(o.why))), go("off/yes/" + o.id, "check", L("Annehmen", "Accept"), () => accept(o)), v.sacked ? null : btns(ig.btn2("off/no/" + o.id, "close", L("Ablehnen", "Decline"), () => no(o.id)))],
        run: accept,
      });
      return { left: { nodes: [ig.scroll("off", ld.list), v.sacked ? null : btns(ig.btn2("off/stay", "home", L("Beim Club bleiben", "Stay at the club"), async () => (await ask(L("Alle Angebote ablehnen?", "Turn all offers down?"), "", L("Ich bleibe", "I stay"))) && no(null)), ig.btn2("off/rep", "star", L("Ruf und Clubs", "Reputation, clubs"), () => page.open("rep")))] }, right: { nodes: page.sub === "rep" ? [rep, (v.history || []).length ? ig.panel(L("Deine Clubs", "Your clubs"), past(5)) : null] : ld.detail } };
    },
  });

  // ------------------------------------------------------------------ the club's businesses (club-business)

  ig.own("club-business.main", {
    place: "money",
    mid: true,
    when: () => !!ig.career() && !!RLC.clubBusiness && RLC.clubBusiness.shown(),
    load: () => RLC.clubBusiness.view() || { buildings: [], requests: [] },
    every: 3000,
    sub: (v) => (v.buildings.length ? RLC.clubBusiness.headLine(v) : ""),
    view(v, part, page) {
      const X = RLC.clubBusiness;
      if (!v.buildings.length) return null;
      const build = async (b) => {
        if (b.owned) return;
        if (!b.affordable) return ctx.ui.toast(t(L("Zu wenig Geld ({n})", "Not enough money ({n})"), { n: X.money(b.price) }));
        if (!(await ask(t(L("{name} bauen?", "Build the {name}?"), { name: t(X.INFO[b.key].name) }), "", t(L("Bauen für {n}", "Build for {n}"), { n: X.money(b.price) })))) return;
        await X.build(b.key);
        page.load();
      };
      const answer = async (o, yes) => {
        await X.answer(o.id, yes);
        page.load();
      };
      const line = (b) => (b.key === "bootcamp" ? t(L("bis {n} pro Woche Miete", "up to {n} rent a week"), { n: X.money(b.max) }) : t(L("{n} pro Woche", "{n} a week"), { n: X.money(b.est.money) }));
      const ld = ig.listDetail({
        id: "biz",
        card: true,
        items: v.buildings,
        key: (b) => b.key,
        row: (b) => ({ art: ctx.icon(X.INFO[b.key].icon, 64), title: X.INFO[b.key].name, lines: [line(b), b.owned && b.key !== "bootcamp" ? t(L("Offen seit {d}", "Open since {d}"), { d: X.fmtDate(b.since) }) : ""], side: b.owned ? (b.offers || []).length ? [ig.tag(L("Anfrage", "Request")), h("small", null, String(b.offers.length))] : ig.tag(L("Deins", "Yours")) : [h("b", { class: "cr-money" }, X.money(b.price)), h("small", null, t(L("Preis", "Price")))] }),
        detail: (b) => {
          const camp = b.key === "bootcamp";
          return [
            // somebody waits for an answer: that comes first
            ...(b.offers || []).slice(0, 2).map((o) => ig.panel(L("Anfrage", "Request"), who(null, o.team, `${o.lan}  ·  ${X.fmtDate(o.from)} – ${X.fmtDate(o.to)}`, h("b", { class: "cr-money" }, X.money(o.price))), btns(ig.btn2("biz/yes/" + o.id, "check", L("Annehmen", "Accept"), () => answer(o, true)), ig.btn2("biz/no/" + o.id, "close", L("Ablehnen", "Decline"), () => answer(o, false))))),
            ig.panel(
              null,
              name(X.INFO[b.key].name),
              ig.line(X.INFO[b.key].text),
              ig.kv(
                camp
                  ? [[L("Eine Woche Bootcamp", "A week of bootcamp"), t(L("bis zu {n}", "up to {n}"), { n: X.money(b.max) })], b.best ? [L("Bestes Team der Region", "Top team of the region"), `${b.best.team}  ·  ${X.money(b.best.price)}`] : null, b.low ? [L("Schwächstes Team", "Lowest team"), `${b.low.team}  ·  ${X.money(b.low.price)}`] : null, b.owned ? [L("Vermietet diese Saison", "Booked this season"), `${b.used} / ${b.perSeason}`] : null, b.owned ? [L("Bisher verdient", "Earned so far"), X.money(b.earned), "good"] : null, b.owned && b.next && b.used < b.perSeason ? [L("Nächste Anfrage", "Next request"), `${b.next.name}, ${X.fmtDate(b.next.date)}`] : null]
                  : [[L("Einnahmen pro Woche", "Revenue a week"), X.money(b.est.money), "good"], b.est.moneyBusy > b.est.money ? [b.key === "store" ? L("Nach zwei Siegen", "After two wins") : L("Mit zwei Spielen", "With two matches"), X.money(b.est.moneyBusy)] : null, b.key === "studio" && b.est.club ? [L("Club-Follower pro Woche", "Club followers a week"), `+${X.count(b.est.club)}  ·  ${t(L("bis", "up to"))} +${X.count(b.est.clubBusy)}`] : null, b.key === "studio" && b.est.club ? [L("Spieler-Follower pro Woche", "Player followers a week"), "+" + (b.est.player * 100).toFixed(1) + " %"] : null, b.owned ? [L("Bisher verdient", "Earned so far"), t(L("{n} in {w} Wochen", "{n} in {w} weeks"), { n: X.money(b.earned), w: b.weeks }), "good"] : null, b.owned && b.key === "studio" ? [L("Neue Follower", "New followers"), t(L("Club +{a}, Spieler +{b}", "Club +{a}, players +{b}"), { a: X.count(b.followers), b: X.count(b.playerFollowers) })] : null, b.owned && b.last ? [L("Letzte Woche", "Last week"), t(L("{n}, {s} Serien", "{n}, {s} series"), { n: X.money(b.last.money), s: b.last.matches || 0 })] : null]
              )
            ),
            camp && b.owned && (b.rentals || []).length ? ig.panel(L("Vermietungen", "Past bookings"), b.rentals.slice(0, 4).map((r, i) => ig.row({ i, cls: "cr-slim", title: r.team, sub: `${r.lan}  ·  ${t(L("Saison {n}", "Season {n}"), { n: r.season })}`, side: X.money(r.price) }))) : null,
            b.owned ? null : go("biz/build/" + b.key, "check", L("Bauen", "Build"), () => build(b), { off: !b.affordable, sub: b.affordable ? X.money(b.price) : t(L("Zu wenig Geld ({n})", "Not enough money ({n})"), { n: X.money(b.price) }) }),
          ];
        },
        run: build,
      });
      return { left: { nodes: ld.list }, right: { nodes: ig.scroll("biz", ld.detail) } };
    },
  });
};
