"use strict";

/**
 * A career match from the preview to the final whistle: the preview (both line-ups, the car between them), the
 * simulated match (a scoreboard that runs) and full time. The game's own windows stay open behind these screens and are
 * hidden; what they say is read from them, and a press here presses their button.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe, text } = ig;
  const win = () => document.querySelector("#office-root .office-window");
  const q = (s) => (win() ? win().querySelector(s) : null);
  const qa = (s) => (win() ? [...win().querySelectorAll(s)] : []);
  const say = (s) => ((q(s) || {}).textContent || "").trim();
  const press = (action) => {
    const b = q(`[data-action="${action}"]`);
    if (b && !b.disabled) b.click();
    setTimeout(ig.sync, 60);
  };
  const label = (action) => ((q(`[data-action="${action}"]`) || {}).textContent || "").trim();
  /** the game's crest as it is (some are a cut-out of a wider picture) */
  const crest = (el, cls) => {
    const own = el && el.querySelector(".crest");
    const copy = own ? own.cloneNode(true) : ctx.icon("shield", 60);
    // the mark sits centred in its cut-out: what is right of it belongs to the name beside it
    const img = own && own.classList.contains("cropped") ? copy.querySelector("img") : null;
    const left = img ? parseFloat(img.style.left) : 0;
    if (left > 0) copy.style.clipPath = `inset(0 ${left + 0.5}% 0 0)`;
    return h("span", { class: ["m-crest", cls] }, copy);
  };
  const face = (img) => h("span", { class: "v-art m-face", style: img ? { backgroundImage: `url("${img.src}")`, backgroundPosition: img.style.objectPosition || "50% 30%" } : null }, img ? null : ctx.icon("user", 34));
  const mineFirst = (a, b, swap) => (swap ? [b, a] : [a, b]);
  /** the side of a match that is the user's: the club, the nation in a World Cup match, their own side in a 1v1 or 2v2 */
  const mySide = (/** @type {any} */ c, /** @type {any} */ f) => {
    const id = safe(() => ctx.game.get("sideOf")(f), null);
    return id != null && (id === f.homeId || id === f.awayId) ? id : c.userTeamId;
  };
  const entries = (/** @type {any} */ f) => (f.rlcEvent && f.rlcEvent.lineups) || f.lineups || {};
  /**
   * Whether a player stands on the user's side of this match. The club does not say it: in Mixed Duos the mate comes
   * from another club, and one from the user's own can be the opponent. First who was entered for which side, then the
   * squads of the two sides (a nation has players of many clubs), and only then the club.
   */
  function isOurs(/** @type {any} */ c, /** @type {any} */ f, /** @type {any} */ p) {
    const us = mySide(c, f);
    const them = f.homeId === us ? f.awayId : f.homeId;
    const squad = (/** @type {any} */ id) => (id == null ? null : ig.team(c, id).playerIds);
    for (const [a, b] of [[entries(f)[us], entries(f)[them]], [squad(us), squad(them)]]) {
      const [mine, theirs] = [a, b].map((x) => Array.isArray(x) && x.includes(p.id));
      if (mine !== theirs) return mine;
    }
    return p.teamId === us;
  }

  const KINDS = ["preview", "seriessim", "fulltime"];
  /** the screen for the game's window that is open, "" when it has none here */
  ig.winFront = () => {
    // a question on top (the kickoffs): the screen it was asked on stays, the game's own window under it is never seen
    if (RLC.shell.overlays && RLC.shell.overlays.open) return /^win\//.test(ig.state.front || "") && (win() || (ig.modalFront && ig.modalFront())) ? ig.state.front : "";
    if (ig.modalFront && ig.modalFront()) return ig.modalFront();
    const el = win();
    const kind = el && KINDS.find((k) => el.classList.contains("ow-" + k));
    return kind && q(".mp") ? "win/" + kind : "";
  };

  // ------------------------------------------------------------------ the preview

  const fixture = () => {
    const c = ig.career();
    const id = ctx.game.has("previewFx") ? ctx.game.get("previewFx") : null;
    return c && id != null ? ig.list(c.fixtures).find((f) => f && f.id === id) || null : null;
  };
  function lineups() {
    const c = ig.career();
    const f = /** @type {any} */ (fixture()) || {};
    const all = ig.list(c.players);
    const own = [];
    const other = [];
    for (const el of qa(".pcard[data-pid]")) {
      const p = all.find((x) => x && String(x.id) === el.dataset.pid);
      if (!p) continue;
      (isOurs(c, f, p) ? own : other).push({ p, img: el.querySelector(".sc-face img, .pc-face img, img[src*='players/']"), style: ((el.querySelector(".sc-style") || {}).title || "").replace(/^[^:]*:\s*/, "").replace(/\s*\(.*$/, "") });
    }
    // a 1v1, a 2v2 or a showmatch: only who was entered, on both sides
    const entered = Object.values(entries(f)).flatMap((x) => (Array.isArray(x) ? x : []));
    const cut = (/** @type {any[]} */ side) => ((only) => (only.length ? only : side))(side.filter((x) => entered.includes(x.p.id)));
    return [cut(own), cut(other)];
  }
  const sign = (n) => (n > 0 ? "+" + n : String(n || 0));
  const seen = (/** @type {any} */ p) => ig.rated(p);
  function card({ p, img, style }, side, i) {
    return h(
      "div",
      { class: ["v-card m-card", side], style: { "--i": i } },
      h("div", { class: "v-head" }, face(img), h("span", null, h("b", null, p.name), h("small", null, style || p.nation || "")), h("strong", { class: "m-ovr" }, seen(p))),
      h("div", { class: "m-facts" }, h("span", null, t(L("Form", "Form")), h("b", { class: p.form > 0 ? "g-up" : p.form < 0 ? "g-down" : "" }, sign(p.form))), p.morale != null ? h("span", null, t(L("Moral", "Morale")), h("b", null, String(Math.round(p.morale)))) : null, p.season && p.season.games ? h("span", null, t(L("Tore", "Goals")), h("b", null, String(p.season.goals))) : null)
    );
  }
  const formOf = (i) => {
    const r = qa(".cu-form-row")[i];
    return r ? [...r.querySelectorAll(".cu-form-pill")].map((x) => (x.classList.contains("w") ? "w" : x.classList.contains("l") ? "l" : "")) : [];
  };
  const form = (list) => h("span", { class: "m-form" }, list.map((x) => h("i", { class: x })));

  ig.screens.set("win/preview", {
    shot: "versus",
    bare: true,
    cls: "v m",
    sig: () => JSON.stringify([say(".mh-name"), qa(".pcard[data-pid]").map((x) => x.dataset.pid), qa(".cu-fact b").map((x) => x.textContent), qa(".cu-form-pill").length, qa(".kick-select").map((x) => x.value), label("launch-match"), label("preview-kit"), say(".rv-mp"), say(".bt-rival"), RLC.shell.mode]),
    draw(el) {
      const c = ig.career();
      const f = fixture() || {};
      const [own, other] = lineups();
      const crests = qa(".mh-crest");
      const names = qa(".mh-name").map((x) => x.textContent.trim());
      const away = f.homeId != null ? f.awayId === mySide(c, f) : qa(".mh-club")[1] && say(".mh-away .mh-name") === (ig.facts() || {}).club;
      const [ca, cb] = mineFirst(crests[0], crests[1], away);
      const [na, nb] = mineFirst(names[0], names[1], away);
      const [fa, fb] = mineFirst(formOf(0), formOf(1), away);
      const facts = qa(".cu-fact b").map((x) => x.textContent.trim());
      const where = facts[0] || say(".mh-where");
      const meta = say(".mh-meta").split("|").map((x) => x.trim());
      const avg = (list) => (list.length ? (list.reduce((s, x) => s + (x.p.ratingExact || x.p.rating), 0) / list.length).toFixed(1) : "");
      const club = (cr, name, side, list, fm) => h("div", { class: ["m-club", side] }, crest(cr), h("span", null, h("b", null, name), h("small", null, avg(list) ? "Ø " + avg(list) : null, form(fm))));
      const extra = [say(".rv-mp"), say(".bt-rival")].filter(Boolean)[0];
      const kick = qa(".kick-select");
      el.classList.add("n3");
      el.append(
        h("div", { class: "v-top" }, h("span", null, t(L("Nächstes Match", "Next match"))), h("h1", null, meta[0] || facts[2] || ""), h("i", null), h("p", null, [meta[1], where, meta[2]].filter(Boolean).join("  •  ")), extra ? h("p", { class: "m-extra" }, extra) : null),
        club(ca, na, "blue", own, fa),
        club(cb, nb, "orange", other, fb),
        h("div", { class: "v-side blue" }, own.map((x, i) => card(x, "blue", i))),
        h("div", { class: "v-side orange" }, other.map((x, i) => card(x, "orange", i))),
        h("div", { class: "v-vs" }, h("b", null, "V"), h("b", null, "S")),
        h(
          "div",
          { class: "m-act" },
          h("button", { class: "g-chip g-glass", "data-focus-key": "match/back", onclick: () => press("big-close") }, ctx.icon("back", 18), ...ig.keys("back"), h("span", null, t(L("Zurück", "Back")))),
          h("span", { class: "gap" }),
          kick.length ? ig.btn2("match/kick", "flag", L("Anstoss", "Kickoff"), () => kickoffs()) : null,
          q('[data-action="preview-side"]') && !(own.length && other.length) ? ig.btn2("match/lineup", "users", label("preview-side"), () => press("preview-side")) : null,
          (q('[data-action="preview-kit"]') || {}).disabled === false ? ig.btn2("match/kit", "shirt", label("preview-kit"), () => press("preview-kit")) : null,
          h("button", { class: "g-cta", "data-focus-key": "match/go", "data-focus-default": "1", onclick: () => (ig.car("go"), press("launch-match")) }, h("b", null, ctx.icon("play", 26), h("span", null, label("launch-match") || t(L("Match spielen", "Play match")))))
        )
      );
    },
    back: () => press("big-close"),
    hints: () => [["confirm", L("Auswählen", "Select")], ["back", L("Zurück", "Back")]],
  });
  /** the calls for the two kickoff keys, and learning new ones */
  async function kickoffs() {
    const sel = qa(".kick-select");
    const learn = q('[data-action="kick-learn"]');
    const pick = await ctx.ui.choice({
      title: L("Anstoss-Varianten", "Kickoff calls"),
      text: L("Im Countdown gedrückt, spielt dein Team diese Variante.", "Pressed in the countdown, your team plays that kickoff."),
      options: [...sel.map((s, i) => ({ label: s.getAttribute("aria-label") || String(i + 1), tag: s.selectedOptions[0] ? s.selectedOptions[0].textContent.trim() : "", value: "k" + i })), learn ? { label: L("Neue Varianten lernen", "Learn new ones"), hint: learn.title, value: "learn" } : null].filter(Boolean),
    });
    if (!pick) return;
    if (pick === "learn") return press("kick-learn");
    const s = sel[Number(pick.slice(1))];
    const v = await ctx.ui.choice({ title: s.getAttribute("aria-label") || "", options: [...s.options].map((o, i) => ({ label: o.textContent.trim(), value: i + 1, disabled: o.disabled, tag: o.selected ? L("Aktuell", "Current") : null })) });
    if (!v || s.options[v - 1].disabled) return;
    s.selectedIndex = v - 1;
    s.dispatchEvent(new Event("change", { bubbles: true }));
    setTimeout(ig.sync, 60);
  }

  // ------------------------------------------------------------------ the simulated match

  const pills = () =>
    qa(".ss-pill").map((x) => ({ cls: x.classList.contains("win") ? "w" : x.classList.contains("loss") ? "l" : x.classList.contains("live") || x.classList.contains("on") ? "now" : "", text: x.textContent.trim() }));
  function club(i, side) {
    const box = qa(".ft-club")[i];
    if (!box) return null;
    return h("div", { class: ["m-big", side] }, crest(box, "xl"), h("b", null, (box.querySelector(".ft-club-name") || {}).textContent), h("small", null, (box.querySelector(".ft-club-sub") || {}).textContent));
  }
  let live = null;
  ig.screens.set("win/seriessim", {
    shot: "versus",
    bare: true,
    cls: "v m sim",
    sig: () => JSON.stringify([say(".ft-when"), say(".ft-scoreline"), qa(".ft-club-sub").map((x) => x.textContent), pills(), qa(".ft-actions button").map((x) => [x.dataset.action, x.disabled]), RLC.shell.mode]),
    draw(el) {
      const when = say(".ft-when").split("·").map((x) => x.trim());
      live = { us: h("b", { class: "blue" }, say("#ss-us")), them: h("b", { class: "orange" }, say("#ss-them")), clock: h("span", null, say("#ss-clock")), verb: h("p", { class: "m-verb" }, say("#ss-verb")), graph: h("div", { class: "m-graph" }), was: say("#ss-us") + say("#ss-them") };
      const main = qa(".ft-actions button").find((b) => b.dataset.action !== "big-close");
      const rest = qa(".ft-actions button").filter((b) => b !== main && b.dataset.action !== "big-close");
      const icon = { "ss-sim": "forward", "ss-skip": "forward", "ss-fulltime": "check", "ss-play": "play" };
      el.append(
        h("div", { class: "v-top" }, h("span", null, when.slice(1).join("  •  ")), h("h1", null, when[0] || ""), h("i", null)),
        club(0, "blue"),
        club(1, "orange"),
        h("div", { class: "m-board" }, h("div", { class: "m-score" }, live.us, h("div", null, live.clock, h("small", null, say(".ft-scoreline"))), live.them), h("div", { class: "m-pills" }, pills().map((x) => h("span", { class: x.cls }, x.text)))),
        h("div", { class: "m-low" }, live.verb, h("div", { class: "g-panel g-glass" }, live.graph)),
        h(
          "div",
          { class: "m-act" },
          q('[data-action="big-close"]') ? h("button", { class: "g-chip g-glass", "data-focus-key": "match/back", onclick: () => press("big-close") }, ctx.icon("back", 18), ...ig.keys("back"), h("span", null, t(L("Zurück", "Back")))) : null,
          h("span", { class: "gap" }),
          rest.map((b) => ig.btn2("match/" + b.dataset.action, icon[b.dataset.action] || null, b.textContent.trim(), () => press(b.dataset.action))),
          main ? h("button", { class: "g-cta", disabled: main.disabled || null, "data-focus-key": "match/go", "data-focus-default": "1", onclick: () => press(main.dataset.action) }, h("b", null, ctx.icon(icon[main.dataset.action] || "forward", 26), h("span", null, main.textContent.trim()))) : null
        )
      );
      follow();
    },
    back: () => press("big-close"),
    hints: () => [["confirm", L("Auswählen", "Select")], ["back", L("Zurück", "Back")]],
  });
  /** score, clock and the line of what happens run along with the game's own */
  function follow() {
    if (!live || !live.us.isConnected || !q("#ss-us")) return;
    const set = (el, s) => el.textContent !== s && (el.textContent = s);
    const now = say("#ss-us") + say("#ss-them");
    if (now !== live.was) {
      const mine = live.us.textContent !== say("#ss-us");
      const el = mine ? live.us : live.them;
      if (Number(mine ? say("#ss-us") : say("#ss-them")) > 0) {
        el.classList.remove("goal");
        void el.offsetWidth;
        el.classList.add("goal");
      }
      live.was = now;
    }
    set(live.us, say("#ss-us"));
    set(live.them, say("#ss-them"));
    set(live.clock, say("#ss-clock"));
    set(live.verb, say("#ss-verb"));
    const g = q("#ss-graph");
    if (g && g.innerHTML !== live.svg) {
      live.svg = g.innerHTML;
      const copy = g.cloneNode(true);
      copy.setAttribute("preserveAspectRatio", "none");
      live.graph.replaceChildren(copy);
    }
  }
  let queued = false;
  const office = document.querySelector("#office-root");
  if (office)
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        safe(follow, null);
        if (ig.state.front !== (ig.winFront() || ig.state.front)) ig.sync();
      });
    }).observe(office, { childList: true, subtree: true, characterData: true });

  // ------------------------------------------------------------------ in Rocket League: loading, and between two games

  /** the match of the career (or Kick Off) that Rocket League has now; ranked and 6Mans bring screens of their own */
  const running = () => {
    const c = ig.career();
    if (!c || c.pendingMatch == null) return null;
    const f = ig.list(c.fixtures).find((x) => x && x.id === c.pendingMatch);
    return f && !f.rlcRanked && !f.rlcSixMans ? f : null;
  };
  const status = () => (ctx.game.snapshot() || {}).matchStatus || {};
  /** the friends the start waits for (coop, matchWait) */
  let waits = /** @type {string[]} */ ([]);
  let asking = false;
  /** how far the game's own loading bar is, 0..100 */
  const loaded = () => safe(() => Math.max(0, Math.min(100, Number(ctx.game.get("loadValue")(ctx.game.get("loadNow")())))) || 0, 0);
  ig.matchFront = () => (running() ? "match/running" : "");
  ig.screens.set("match/running", {
    shot: "versus",
    bare: true,
    cls: "v",
    sig: () => {
      const f = running() || {};
      return JSON.stringify([f.id, f.homeWins, f.awayWins, status().phase, RLC.shell.mode, waits.join()]);
    },
    draw(el) {
      const f = running();
      if (!f) return;
      const c = ig.career();
      const away = f.awayId === mySide(c, f);
      const [us, them] = mineFirst(ig.team(c, f.homeId), ig.team(c, f.awayId), away);
      const names = (club) => ((f.lineups && f.lineups[club.id]) || []).map((id) => ig.list(c.players).find((p) => p && p.id === id)).filter(Boolean);
      const person = (club, side) => (p) => ({
        name: p.name,
        sub: club.name || "",
        art: ig.kit ? ig.kit.face(p.id, p.id === c.userPlayerId) : null,
        line: [h("b", null, "OVR " + seen(p)), " • ", h("em", { class: p.form > 0 ? "g-up" : p.form < 0 ? "g-down" : "" }, t(L("Form {n}", "Form {n}"), { n: sign(p.form) }))],
        foot: side,
      });
      const event = f.kickoff ? "Kick Off" : safe(() => ctx.game.get("eventById")(f.eventId).name, "") || (f.rlcEvent && f.rlcEvent.name) || t(L("Match", "Match"));
      const wins = mineFirst(f.homeWins || 0, f.awayWins || 0, away);
      const live = status().phase === "inmatch";
      const bar = ig.versusLoad(t(live ? L("Live in Rocket League", "Live in Rocket League") : L("Rocket League lädt", "Loading the match")));
      // a match with friends says whom it waits for: "Loading the match" stood there for minutes
      const info = h("span", null);
      const tick = () => {
        bar.querySelector(".g-track").style.setProperty("--p", String(live ? 100 : loaded()));
        const now = status().msg || t(L("Gleich geht es los", "Nearly there"));
        if (info.textContent !== now) info.textContent = now;
      };
      tick();
      const id = setInterval(() => (bar.isConnected ? tick() : clearInterval(id)), 200);
      el.append(
        ig.versus({
          kicker: event,
          title: `${us.abbrev || us.tag || us.name || ""} vs ${them.abbrev || them.tag || them.name || ""}`,
          sub: (f.bestOf || 1) > 1 ? "Best of " + f.bestOf : t(L("Ein Spiel", "Single game")),
          info: (f.bestOf || 1) > 1 && wins[0] + wins[1] > 0 ? [t(L("Serie: ", "Series: ")), h("strong", null, `${wins[0]} – ${wins[1]}`)] : live ? "" : info,
          mine: names(us).map(person(us, t(away ? L("Gast", "Away") : L("Heim", "Home")))),
          theirs: names(them).map(person(them, t(away ? L("Heim", "Home") : L("Gast", "Away")))),
          act: [bar, waits.length && !live ? h("button", { class: "v-link", "data-focus-key": "match/without", onclick: () => RLC.invoke("coop", "playWithout").catch(() => null) }, t(L("Ohne {name} spielen", "Play without {name}"), { name: waits.join(", ") })) : null, h("button", { class: "v-link", "data-focus-key": "match/stuck", onclick: () => stuck() }, t(L("Hängt das Match?", "Match stuck?")))],
        })
      );
    },
    back: () => {},
    hints: () => [],
  });
  async function stuck() {
    const yes = await ctx.ui.choice({
      title: L("Match abbrechen?", "Cancel the match?"),
      text: L("Nur wenn Rocket League hängt oder zu ist. Bisher zählt nichts, du kannst es danach nochmals starten.", "Only when Rocket League hangs or is closed. Nothing counts so far, you can start it again afterwards."),
      options: [{ label: L("Weiter warten", "Keep waiting"), value: 1, kind: "primary" }, { label: L("Abbrechen", "Cancel the match"), value: 2, kind: "danger" }],
    });
    if (yes !== 2) return;
    await Promise.resolve(window.hub.cancelPlay()).catch((/** @type {any} */ e) => ctx.ui.toast(e.message || String(e), "error"));
    await ctx.game.refresh().catch(() => null);
    ig.sync();
  }
  // the game says it only in its data: looked at while the menu stands
  let ranAt = "";
  setInterval(() => {
    const f = running();
    if (f && status().phase !== "inmatch" && !asking) {
      asking = true;
      RLC.invoke("coop", "matchWait").then((/** @type {any} */ w) => (waits = (w && w.names) || []), () => (waits = [])).finally(() => (asking = false));
    } else if (!f && waits.length) waits = [];
    const now = f ? `${f.id}/${f.homeWins}/${f.awayWins}/${status().phase}/${waits.join()}` : "";
    if (now !== ranAt) (ranAt = now), ig.sync();
  }, 500);

  // ------------------------------------------------------------------ full time

  const tabs = () => qa('[data-action="ft-game"]');
  const turn = (n) => {
    const list = tabs();
    const i = list.findIndex((x) => x.classList.contains("on"));
    if (list.length > 1) list[(i + n + list.length) % list.length].click();
    setTimeout(ig.sync, 40);
  };
  /** it was played in Rocket League just now: there is a report (heatmap, speed, boost) */
  const played = () => !!RLC.matchReport && Date.now() - RLC.matchReport.at < 600000;
  const lost = () => !!q(".ft-verdict") && !q(".ft-verdict.win");
  ig.screens.set("win/fulltime", {
    shot: () => (lost() ? "lost" : "won"),
    bare: true,
    cls: "r m ft",
    sig: () => JSON.stringify([say(".ft-board"), tabs().map((x) => x.classList.contains("on")), qa(".ft-actions button").map((x) => x.dataset.action), RLC.shell.mode, played()]),
    draw(el) {
      el.classList.toggle("lost", lost());
      const when = say(".ft-when").split("·").map((x) => x.trim());
      const ot = say(".ft-ot");
      const score = say(".ft-score").replace(ot, "").split(":").map((x) => x.trim());
      const names = qa(".ft-club-name").map((x) => x.textContent);
      const list = tabs();
      // "Series lost" and a big 1 : 3 read as the series' score, and it was the last game's: big is the series, the
      // game that is picked stands under it
      const wins = qa(".ft-club-sub").map((x) => parseInt((x.textContent || "").replace(/\D+/g, ""), 10) || 0);
      const series = list.length > 1 && wins.length === 2 ? wins : null;
      const rows = qa(".ft-row").map((r) => ({
        k: (r.querySelector(".ft-k") || {}).textContent,
        // own goals can make more goals than shots: a share stays a share
        v: [...r.querySelectorAll(".ft-n")].map((x) => (/%/.test(x.textContent) && parseFloat(x.textContent) > 100 ? "100%" : x.textContent)),
      }));
      const num = (x) => parseFloat(String(x).replace(",", ".")) || 0;
      const sheet = (s, side) => {
        const heads = [...s.querySelectorAll(".ft-sheet-h > span")].map((x) => x.textContent.trim());
        return h(
          "div",
          { class: ["g-panel g-glass m-sheet", side] },
          h("div", { class: "top" }, heads.map((x) => h("span", null, x))),
          [...s.querySelectorAll(".ft-sh-row")].map((r) => {
            const img = r.querySelector("img");
            return h("div", null, h("span", { class: "who" }, h("i", { class: "ig-photo", style: img ? { backgroundImage: `url("${img.src}")`, backgroundPosition: img.style.objectPosition } : null }), h("b", null, (r.querySelector("b") || {}).textContent)), [...r.children].slice(1).map((x) => h("span", null, x.textContent)));
          })
        );
      };
      const sheets = qa(".ft-sheet");
      const cta = qa(".ft-actions button").find((b) => b.dataset.action === "ft-close") || qa(".ft-actions button")[0];
      const more = qa(".ft-actions button").filter((b) => b !== cta);
      el.append(
        h(
          "div",
          { class: "r-top" },
          h("span", null, when.slice(0, 2).join("  •  ")),
          h("h1", null, say(".ft-verdict") || say(".mp-title")),
          h("div", { class: "r-score" }, h("span", null, names[0]), h("b", { class: "blue" }, series ? series[0] : score[0]), h("i", null, (!series && ot) || ":"), h("b", { class: "orange" }, series ? series[1] : score[1]), h("span", null, names[1])),
          list.length ? h("div", { class: "m-tabs" }, ...ig.keys("pages").slice(0, 1), h("div", { class: "ig-seg rlc-no-focus" }, list.map((x) => h("button", { class: x.classList.contains("on") ? "on" : "", tabindex: "-1", onclick: () => (x.click(), setTimeout(ig.sync, 40)) }, x.textContent.trim()))), ...ig.keys("pages").slice(1)) : null,
          series ? h("div", { class: "m-one" }, h("b", { class: "blue" }, score[0]), h("i", null, ot || ":"), h("b", { class: "orange" }, score[1])) : null
        ),
        sheets[0] ? sheet(sheets[0], "blue") : null,
        sheets[1] ? sheet(sheets[1], "orange") : null,
        rows.length
          ? h("div", { class: "g-panel g-glass m-stats" }, rows.map((r) => {
              const [a, b] = r.v.map(num);
              return h("div", null, h("b", null, r.v[0]), h("span", null, r.k), h("b", null, r.v[1]), h("i", { style: { "--a": a + b ? (100 * a) / (a + b) : 50 } }));
            }))
          : null,
        h("div", { class: "m-act end" }, played() ? ig.btn2("match/report", "chart", L("Match-Bericht", "Match report"), () => RLC.matchReport.open()) : null, more.map((b) => ig.btn2("match/" + b.dataset.action, null, b.textContent.trim(), () => press(b.dataset.action))), cta ? h("button", { class: "g-cta", "data-focus-key": "match/go", "data-focus-default": "1", onclick: () => press(cta.dataset.action) }, h("b", null, h("span", null, cta.textContent.trim()))) : null)
      );
    },
    action(a) {
      if (a !== "pagePrev" && a !== "pageNext") return false;
      turn(a === "pageNext" ? 1 : -1);
      return true;
    },
    back: () => press("ft-close"),
    hints: () => [["confirm", L("Weiter", "Continue")], ...(tabs().length > 1 ? [["pages", L("Spiel", "Game")]] : [])],
  });
};
