"use strict";

/** After a ranked match: the verdict and the score in the middle, your rank on the left, the MMR on the right, and one
 *  press to the next match. The car celebrates (or does not). */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t } = ig;
  const R = () => RLC.ranked;
  const num = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
  const sign = (n) => (n >= 0 ? "+" : "−") + num(Math.abs(n));

  /** runs f(0..1) over ms, eased; the last call is always 1 */
  function count(ms, f, done) {
    const t0 = performance.now();
    const step = () => {
      const k = ig.lite ? 1 : Math.min(1, (performance.now() - t0) / ms);
      f(1 - Math.pow(1 - k, 3));
      if (k < 1) requestAnimationFrame(step);
      else if (done) done();
    };
    step();
  }

  function rankPanel(r) {
    const a = r.rankAfter || {};
    const b = r.rankBefore || {};
    const moved = r.placed && !r.placedNow && a.i !== b.i;
    const up = a.i > b.i || (a.i === b.i && a.div > b.div);
    const down = a.i < b.i || (a.i === b.i && a.div < b.div);
    const news = r.placedNow ? L("Platzierung abgeschlossen", "Placements done") : !r.placed ? null : up ? (moved ? L("Aufstieg", "Rank up") : L("Division hoch", "Division up")) : down ? (moved ? L("Abstieg", "Rank down") : L("Division runter", "Division down")) : null;
    const pic = h("div", { class: "r-emb" }, R().emblem(!r.placed ? -1 : moved ? b.i : r.placedNow ? -1 : a.i, 190));
    const part = (m) => (a.hi == null || a.hi <= a.lo ? 1 : Math.max(0, Math.min(1, (m - a.lo) / (a.hi - a.lo))));
    const from = moved || r.placedNow ? (up || r.placedNow ? 0 : 1) : part(r.before);
    const bar = h("i", { class: "g-track", style: { "--p": 100 * from } }, h("i", { style: { animation: "none" } }));
    const place = r.placement;
    const el = h(
      "div",
      { class: ["g-panel g-glass r-side", news && (up || r.placedNow ? "good" : "bad")] },
      pic,
      h("b", { class: "r-rank" }, r.placed ? R().rankLabel(a.i, a.div) : t(L("Platzierungsspiele", "Placement matches"))),
      news ? h("span", { class: "g-tag" }, t(news)) : null,
      r.placed
        ? h("div", { class: "r-way" }, bar, h("span", { class: "g-ends" }, h("span", null, num(r.mmr) + " MMR"), h("span", null, a.hi == null ? t(L("Höchster Rang", "Top rank")) : t(L("noch {n} bis zum nächsten Rang", "{n} to the next rank"), { n: num(Math.max(0, a.hi - r.mmr)) }))))
        : place
        ? h("div", { class: "r-way" }, h("div", { class: "r-pips" }, [...Array(place.of).keys()].map((i) => h("i", { class: [i < place.played && "on", i === place.played - 1 && (r.won ? "w new" : "l new")] }))), h("span", { class: "g-ends" }, h("span", null, `${place.played} / ${place.of}`), h("span", null, t(L("dann siehst du deinen Rang", "then your rank shows")))))
        : null
    );
    setTimeout(() => {
      if (r.placed) count(1200, (k) => bar.style.setProperty("--p", String(100 * (from + (part(r.mmr) - from) * k))));
      if (moved || r.placedNow)
        setTimeout(() => {
          pic.textContent = "";
          pic.append(R().emblem(a.i, 190));
          pic.classList.add(up || r.placedNow ? "up" : "down");
        }, 1250);
    }, 550);
    return el;
  }

  function mmrPanel(r) {
    const big = h("b", { class: "r-mmr" }, num(r.before));
    setTimeout(() => count(1200, (k) => (big.textContent = num(r.before + (r.mmr - r.before) * k))), 550);
    const row = (label, value, cls) => h("div", null, h("span", null, t(label)), h("b", { class: cls || "" }, value));
    const e = r.effects || {};
    const rows = [
      r.bonus ? row(L("Serien-Bonus", "Streak bonus"), "+" + num(r.bonus), "g-up") : null,
      r.streak && Math.abs(r.streak) > 1 ? row(r.streak > 0 ? L("Siege in Folge", "Wins in a row") : L("Niederlagen in Folge", "Losses in a row"), String(Math.abs(r.streak)), r.streak > 0 ? "g-up" : "g-down") : null,
      r.placed && r.pos ? row(L("Weltweit", "Worldwide"), `#${num(r.pos)}${r.posBefore && r.posBefore !== r.pos ? (r.pos < r.posBefore ? "  ▲ " : "  ▼ ") + num(Math.abs(r.posBefore - r.pos)) : ""}`) : null,
      r.won && r.placed && r.reward && r.reward.wins && r.reward.reached == null ? row(L("Saison-Belohnung", "Season reward"), `${r.reward.wins} / ${r.reward.of}`) : null,
      e.followers ? row(L("Neue Follower", "New followers"), "+" + num(e.followers)) : null,
      e.fatigue ? row(e.over ? L("Müdigkeit (zu viel heute)", "Fatigue (too much today)") : L("Müdigkeit", "Fatigue"), "+" + e.fatigue) : null,
      r.won && r.nextBonus ? row(L("Bonus beim nächsten Sieg", "Bonus for the next win"), "+" + num(r.nextBonus)) : null,
    ].filter(Boolean);
    const bits = R().bits;
    const news = [
      ...(r.milestones || []).map((m) => bits.mileLabel(m)),
      r.reward && r.reward.reached != null ? t(L("Belohnung {l} erreicht", "{l} rewards reached"), { l: R().levelName(r.reward.reached >= 7 ? 21 : r.reward.reached * 3) }) : null,
      e.matchDay ? t(e.matchDay === "warm" ? L("Aufgewärmt: Der Coach hat es gesehen", "Warmed up: the coach saw it") : L("Zu viel Ranked am Spieltag: Der Coach hat es gesehen", "Too much ranked on a match day: the coach saw it")) : null,
    ].filter(Boolean);
    return h("div", { class: "g-panel g-glass r-side" }, h("span", { class: "g-k" }, "MMR"), big, h("em", { class: ["r-delta", r.delta >= 0 ? "g-up" : "g-down"] }, sign(r.delta)), h("div", { class: "r-rows" }, rows), news.length ? h("div", { class: "r-news" }, news.map((x) => h("span", { class: "g-tag" }, x))) : null, r.party ? bits.partyLine(r.party) : null);
  }

  /** the four team numbers and everybody's line, when Rocket League sent them */
  function sheet(r) {
    const x = r.lines && (r.lines.mine || []).length ? r.lines : null;
    if (!x) return r.line && r.line.goals != null ? h("div", { class: "r-line" }, t(L("Dein Spiel: {g} Tore • {a} Vorlagen • {s} Paraden • {sh} Schüsse", "Your game: {g} goals • {a} assists • {s} saves • {sh} shots"), { g: r.line.goals, a: r.line.assists, s: r.line.saves, sh: r.line.shots })) : null;
    const cols = [
      [L("Pkt", "Pts"), "score"],
      [L("Tore", "Goals"), "goals"],
      [L("Vorl.", "Assists"), "assists"],
      [L("Par.", "Saves"), "saves"],
      [L("Schüsse", "Shots"), "shots"],
    ];
    // Rocket League did not send the points: no column of zeros
    if (![...(x.mine || []), ...(x.theirs || [])].some((p) => p.score)) cols.shift();
    const rows = (list, side) => (list || []).map((p) => h("div", { class: [side, p.me && "me"] }, h("b", null, p.name), cols.map(([, k]) => h("span", null, String(p[k] || 0)))));
    return h("div", { class: "g-glass r-sheet" }, h("div", { class: "top" }, h("b"), cols.map(([l]) => h("span", null, t(l)))), rows(x.mine, "blue"), rows(x.theirs, "orange"));
  }

  function result(r, close, body) {
    ig.clear(body);
    ig.feel(r.won ? "won" : "lost");
    ig.shot(r.won ? "won" : "lost", r.won ? { in: true } : null);
    const score = Array.isArray(r.score) ? r.score : [0, 0];
    const names = (list) => (list || []).map((x) => x.name).filter(Boolean).join(", ");
    const mine = [r.playerName || t(L("Du", "You")), names(r.mates)].filter(Boolean).join(", ");
    const party = Boolean(r.party);
    const again = () => {
      close();
      // the page below first gets its new numbers, then the next search starts on it
      setTimeout(() => R().queue(r.mode, null, r.how === "sim" ? "sim" : "rl"), 60);
    };
    return h(
      "div",
      { class: ["ig-lay r", r.won ? "won" : "lost"] },
      h(
        "div",
        { class: "r-top" },
        h("span", null, `Ranked • ${ig.rankedName(r.mode)}${r.how === "sim" ? " • " + t(L("Simuliert", "Simulated")) : ""}`),
        h("h1", null, t(r.won ? L("Sieg", "Victory") : L("Niederlage", "Defeat"))),
        h("i", { class: "rk-rs-verdict", hidden: true }),
        r.forfeit ? h("span", { class: "g-tag" }, t(R().bits.forfeitText(r))) : null,
        h("div", { class: "r-score" }, h("span", null, mine), h("b", { class: "blue" }, String(score[0])), h("i", null, r.ot ? t(L("n.V.", "OT")) : "–"), h("b", { class: "orange" }, String(score[1])), h("span", null, names(r.opps)))
      ),
      rankPanel(r),
      mmrPanel(r),
      sheet(r),
      h(
        "div",
        { class: "g-bar g-glass" },
        h("div", { class: "g-say" }, h("button", { class: "g-btn2", "data-focus-key": "result/close", onclick: () => close() }, ...ig.keys("back"), h("span", null, t(L("Zu Ranked", "To Ranked")))), r.how !== "sim" && RLC.matchReport ? ig.btn2("result/report", "chart", L("Match-Bericht", "Match report"), () => RLC.matchReport.open()) : null),
        h("button", { class: "g-cta", "data-focus-key": "result/again", "data-focus-default": "1", onclick: again }, h("b", null, ctx.icon("play", 26), h("span", null, t(L("Nächstes Match", "Next match")))), h("small", null, party ? t(L("mit deiner Party", "with your party")) : ig.rankedName(r.mode)))
      )
    );
  }
  RLC.ingame = Object.assign(RLC.ingame || {}, { result });
};
