"use strict";

/** The found match: you on the left in blue, the opponents on the right in orange, the ball between them, and the
 *  button that starts it. The same picture stays while Rocket League loads the match. */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t } = ig;
  const TIPS = {
    1: [L("Boost ist im 1v1 alles. Nimm deinem Gegner die Pads weg.", "Boost control is essential in 1v1. Starve the opponent's pads."), L("Wer zuerst springt, verliert oft. Warte seinen Zug ab.", "Whoever jumps first often loses. Wait for their move.")],
    2: [L("Nicht beide auf den Ball: einer geht, einer sichert ab.", "Never both on the ball: one goes, one covers."), L("Ein Pass vor das Tor ist mehr wert als ein harter Schuss von aussen.", "A pass in front of goal beats a hard shot from the side.")],
    3: [L("Dreht weiter: Wer vorne war, geht nach hinten.", "Keep rotating: whoever was up front goes back."), L("Die kleinen Pads auf dem Weg reichen fast immer.", "The small pads on your way are nearly always enough.")],
  };
  const num = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : Math.round(Number(n)).toLocaleString("en-US"));

  /**
   * One player's card.
   * @param {{ name: string, sub?: string, art?: any, badge?: any, line?: any[], more?: string, foot?: string }} p
   */
  const player = (p, side, i) =>
    h(
      "div",
      { class: ["v-card", side], style: { "--i": i } },
      h("div", { class: "v-head" }, h("span", { class: "v-art" }, p.art || ctx.icon("user", 34)), h("span", null, h("b", null, p.name), p.sub ? h("small", null, p.sub) : null), p.badge || null),
      p.line ? h("div", { class: "v-line" }, p.line) : null,
      p.more ? h("div", { class: "v-more" }, p.more) : null,
      p.foot ? h("span", { class: "v-foot" }, p.foot) : null
    );
  /**
   * The whole screen.
   * @param {{ kicker: any, title: any, sub: any, info: any, mine: any[], theirs: any[], tip?: any, act?: any }} o
   */
  function screen(o) {
    const many = Math.max(o.mine.length, o.theirs.length);
    return h(
      "div",
      { class: ["ig-lay v", "n" + many] },
      h("div", { class: "v-top" }, h("span", null, o.kicker), h("h1", null, o.title), h("span", null, o.sub), h("i"), h("p", null, o.info)),
      h("div", { class: "v-side blue" }, o.mine.map((p, i) => player(p, "blue", i)), h("i", { class: "v-chev" }, h("i"), h("i"), h("i"))),
      h("div", { class: "v-vs", "aria-hidden": "true" }, h("b", null, "V"), h("i"), h("b", null, "S")),
      h("div", { class: "v-side orange" }, o.theirs.map((p, i) => player(p, "orange", i)), h("i", { class: "v-chev" }, h("i"), h("i"), h("i"))),
      o.tip ? h("div", { class: "v-tip" }, h("b", null, t(L("Tipp:", "Pro tip:"))), h("span", null, t(o.tip))) : null,
      h("div", { class: "v-act" }, o.act || null)
    );
  }
  const readyBtn = (label, sub, run, key) => [h("button", { class: "v-go g-glass", "data-focus-key": key || "versus/go", "data-focus-default": "1", onclick: run }, ...ig.keys("confirm"), h("b", null, label)), sub ? h("small", null, sub) : null];
  const loadBar = (label) => {
    const el = h("div", { class: "v-load g-glass" }, h("span", null, h("b", null, label), h("em", null)), h("i", { class: "g-track g-warm", style: { "--p": 0 } }, h("i")));
    return el;
  };
  Object.assign(ig, { versus: screen, versusReady: readyBtn, versusLoad: loadBar });

  // ------------------------------------------------------------------ Ranked

  const ORG = L("Ohne Verein", "Free agent");
  function person(e, mode, me) {
    const R = RLC.ranked;
    const placed = e.tier != null && e.tier >= 0;
    const streak = e.streak ? h("em", { class: e.streak > 0 ? "g-up" : "g-down" }, e.streak > 0 ? t(L("Siegesserie: +{n}", "Win streak: +{n}"), { n: e.streak }) : t(L("Niederlagen: {n}", "Losses: {n}"), { n: -e.streak })) : null;
    const rec = Array.isArray(e.rec) && e.rec[0] + e.rec[1] ? h("em", null, t(me === "mate" ? L("Zusammen: {a}:{b}", "Together: {a}:{b}") : L("Gegen dich: {a}:{b}", "Vs you: {a}:{b}"), { a: e.rec[0], b: e.rec[1] })) : null;
    const more = [e.worldPos ? t(L("#{n} weltweit", "#{n} world"), { n: num(e.worldPos) }) : "", e.peak ? t(L("Bestwert: {n}", "Peak: {n}"), { n: num(e.peak) }) : "", e.region ? String(e.region).toUpperCase() : ""].filter(Boolean).join(" • ");
    return {
      name: e.name || "?",
      sub: placed ? R.rankLabel(e.tier, e.div) : t(L("Nicht platziert", "Unranked")),
      art: R.emblem(placed ? e.tier : -1, 60),
      line: [h("b", null, "MMR: " + num(e.mmr)), streak || rec ? " • " : null, streak || rec],
      more,
      foot: `${me === "opp" ? t(L("Gast", "Away")) : t(L("Heim", "Home"))} • ${e.org || t(e.noClub === "real" ? L("echter Spieler", "real player") : e.noClub ? L("unbekannt", "unknown") : ORG)}`,
    };
  }
  // a screen of ours in an overlay stands alone: the menu below is gone for as long as one is up
  const layer = RLC.shell.overlays.root;
  const cover = () => {
    const all = /** @type {HTMLElement[]} */ ([...layer.querySelectorAll(".ig-clear")]);
    // of two whole screens over each other only the newer one shows
    all.forEach((x, i) => (x.style.display = i < all.length - 1 ? "none" : ""));
    const on = all.length > 0;
    if (on === document.documentElement.classList.contains("ig-covered")) return;
    document.documentElement.classList.toggle("ig-covered", on);
    if (on) return;
    shotOf = "";
    // the camera goes back to the screen below (a cancelled search left it circling the car)
    ig.shot("");
    ig.aim();
    ig.redraw();
  };
  new MutationObserver(cover).observe(layer, { childList: true });
  const wrap = (body) => {
    const ov = body.closest(".rlc-ov");
    if (ov) ov.classList.add("ig-clear");
    // drawn before it is attached the first time
    setTimeout(() => {
      const el = body.closest(".rlc-ov");
      if (el) el.classList.add("ig-clear");
      cover();
    }, 0);
  };
  let shotOf = "";
  ig.clear = wrap;

  function match(body, s) {
    const { stage, p, v } = s;
    wrap(body);
    if (stage === "search" && !s.guest) {
      // the Ranked page itself, with the search running in its button
      ig.shot("search");
      const el = h("div", { class: "ig-lay ig-screen still" });
      ig.rankedPage(el, v, { mode: p.mode, t0: s.t0, free: s.free });
      body.append(el);
      return true;
    }
    // found: the car drives onto its side
    const fresh = stage === "found" && shotOf !== p.id;
    if (stage !== "search") ig.search(null);
    if (fresh) (shotOf = p.id), ig.feel("found");
    ig.shot("versus", fresh ? { in: true } : null);
    const left = h("strong", null, "");
    let act = null;
    let text = null;
    if (s.guest) {
      // a co-op friend's screen: the host's match as it is, nothing here steers it
      const host = s.guest.host;
      const say = { search: L("{host} sucht ein Match", "{host} is looking for a match"), found: L("{host} startet das Match gleich", "{host} starts the match in a moment"), loading: L("Das Match startet. Beim Anstoss kommt dein Rocket League nach vorne.", "The match is starting. At the kickoff your Rocket League comes to the front.") };
      text = [h("span", null, t(say[/** @type {keyof typeof say} */ (stage)] || L("Das Ergebnis kommt hierher und zählt für euch alle", "The result comes here and counts for all of you"), { host })), s.cdUntil && stage === "found" ? " • " : null, s.cdUntil && stage === "found" ? left : null];
      const clock = stage === "search" ? () => Math.max(0, Math.floor((Date.now() - s.t0) / 1000)) : stage === "found" && s.cdUntil ? () => Math.max(0, Math.ceil((s.cdUntil - Date.now()) / 1000)) : null;
      const bar = stage === "found" ? null : loadBar(t(stage === "search" ? L("Suche läuft", "Searching") : stage === "live" ? L("Live in Rocket League", "Live in Rocket League") : L("Rocket League lädt", "Loading the match")));
      if (bar) bar.querySelector(".g-track").style.setProperty("--p", stage === "live" ? "100" : stage === "search" ? "20" : "60");
      if (clock) {
        const tick = () => {
          const n = clock();
          if (stage === "found") left.textContent = n + " …";
          else bar.querySelector("em").textContent = `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
        };
        tick();
        const id = setInterval(() => ((bar || left).isConnected ? tick() : clearInterval(id)), 250);
      }
      const drive = stage === "search" ? ig.freeBtn(true) : null;
      if (drive) ig.search({ mode: Number(p.mode) || 2, t0: s.t0, el: drive });
      act = [bar, drive, h("button", { class: "v-link", "data-focus-key": "versus/hide", "data-focus-default": "1", onclick: () => s.guest.hide() }, t(L("Ausblenden", "Hide")))];
    } else if (stage === "found") {
      text = [h("span", null, t(L("Siegchance", "Win chance")) + " ", h("strong", null, p.chance + "%")), " • ", h("span", null, h("em", { class: "g-up" }, "+" + Math.abs(p.winGain)), " / ", h("em", { class: "g-down" }, "−" + Math.abs(p.lossCost)), " MMR"), s.cdUntil ? " • " : null, s.cdUntil ? h("span", null, t(L("Match startet in ", "Match starting in ")), left) : null];
      if (s.cdUntil) {
        const tick = () => (left.textContent = Math.max(0, Math.ceil((s.cdUntil - Date.now()) / 1000)) + " …");
        tick();
        const id = setInterval(() => (left.isConnected ? tick() : clearInterval(id)), 200);
      }
      act = readyBtn(t(s.how === "sim" ? L("Jetzt simulieren", "Simulate now") : L("Bereit", "Ready")), s.how === "sim" ? null : t(L("Der Anstoss wartet, bis du im Spiel bist", "The kickoff waits until you are in the game")), () => s.go());
      // together the party can still leave before it is on: nothing counts
      if (s.coop) act.push(h("button", { class: "v-link", "data-focus-key": "versus/drop", onclick: () => s.coop.drop() }, t(L("Match verlassen (zählt nicht)", "Leave the match (does not count)"))));
    } else if (stage === "error" && s.coop) {
      text = s.err || s.coop.why(p.coop.why);
      act = [...readyBtn(t(L("Nochmals starten", "Start again")), null, () => s.again("rl")), h("button", { class: "v-go two g-glass", "data-focus-key": "versus/giveup", onclick: () => s.coop.drop() }, h("b", null, t(L("Aufgeben (zählt nicht)", "Give up (does not count)"))))];
    } else if (stage === "loading" && s.coop) {
      // the steps of a start together, the one that runs now in the bar
      const at = Math.max(0, s.coop.steps.findIndex(([k]) => k === p.coop.stage));
      const el = loadBar(t(s.coop.steps[at][1]));
      el.querySelector(".g-track").style.setProperty("--p", String(Math.round((100 * (at + 0.5)) / s.coop.steps.length)));
      el.querySelector("em").textContent = p.coop.msg || `${at + 1} / ${s.coop.steps.length}`;
      act = [el, h("button", { class: "v-link", "data-focus-key": "versus/stop", onclick: () => s.coop.stop() }, t(L("Start abbrechen", "Stop the start")))];
      text = t(L("Ihr spielt zusammen, das Ergebnis zählt für euch beide", "You play together, the result counts for both of you"));
    } else if (stage === "error") {
      text = s.err || t(L("Rocket League hat kein Ergebnis gemeldet. Bisher zählt nichts.", "Rocket League reported no result. Nothing counts so far."));
      act = [...readyBtn(t(L("Nochmals starten", "Start again")), null, () => s.again("rl")), h("button", { class: "v-go two g-glass", "data-focus-key": "versus/sim", onclick: () => s.again("sim") }, h("b", null, t(L("Simulieren (zählt)", "Simulate (counts)"))))];
    } else {
      const el = loadBar(t(stage === "live" ? L("Live in Rocket League", "Live in Rocket League") : stage === "simulating" ? L("Wird simuliert", "Simulating") : L("Rocket League lädt", "Loading the match")));
      const id = setInterval(() => {
        if (!el.isConnected) return clearInterval(id);
        const x = s.load();
        el.querySelector(".g-track").style.setProperty("--p", String(stage === "live" ? 100 : x.pct || 0));
        el.querySelector("em").textContent = x.label || "";
      }, 200);
      act = [el, stage === "loading" || stage === "live" ? h("button", { class: "v-link", "data-focus-key": "versus/stuck", onclick: () => s.stuck() }, t(L("Hängt das Match?", "Match stuck?"))) : null];
      text = t(stage === "live" ? L("Das Ergebnis kommt hierher, sobald das Match vorbei ist", "The result comes here the moment the match ends") : L("Gleich geht es los", "Nearly there"));
    }
    const S = v.ranked;
    const tips = TIPS[/** @type {1|2|3} */ (p.mode)] || TIPS[3];
    body.append(
      screen({
        kicker: stage === "search" ? t(L("Party von {host}", "{host}'s party"), { host: s.guest.host }) : [p.blueName, p.orangeName].filter(Boolean).join(" • ") || `${(p.me && p.me.name) || ""} vs ${(p.opps[0] && p.opps[0].name) || ""}`,
        title: ig.rankedName(p.mode),
        sub: "Competitive Ranked" + (S ? ` • ${t(L("Saison", "Season"))} ${S.n}` : ""),
        info: text,
        mine: [person(p.me || {}, p.mode, "me"), ...p.mates.map((e) => person(e, p.mode, "mate"))],
        theirs: stage === "search" ? Array.from({ length: Number(p.mode) || 2 }, () => ({ name: "?", sub: t(L("Wird gesucht", "Searching")) })) : p.opps.map((e) => person(e, p.mode, "opp")),
        tip: tips[(p.me && p.me.mmr ? Math.round(p.me.mmr) : 0) % tips.length],
        act,
      })
    );
    return true;
  }
  RLC.ingame = Object.assign(RLC.ingame || {}, { match });
};
