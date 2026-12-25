"use strict";

/**
 * Road to Pro in the friend's own hub: the road of the host's career as one dialog, with or without a career open here.
 * "Play" shows the next match, what is open to the two of them and the team's chat; "The two of you" what they did
 * together. The friend suggests, votes and writes; the host's own click changes the career (road.js has the messages).
 * ui.js loads the data and hands it over (ctx.coopRoad.update).
 */

module.exports = function roadUi(ctx) {
  const ui = ctx.ui;
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t(L(de, en), vars);

  ui.addStyle(`
    .coop-r { display: grid; gap: 18px; padding: 0 0 8px; }
    .coop-r .num { font-family: var(--rlc-font-num); font-variant-numeric: tabular-nums; }
    .coop-r-top { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
    .coop-r-top > span { color: var(--rlc-text-dim); font-size: 14.5px; }
    .coop-r-two { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 34px; }
    .coop-r h4 { margin: 18px 0 4px; font-size: 14px; font-weight: 650; color: var(--rlc-text-dim); }
    .coop-r h4:first-child { margin-top: 0; }
    .coop-r-next h3 { margin: 2px 0 0; font-size: 25px; line-height: 1.2; font-weight: 750; overflow-wrap: anywhere; }
    .coop-r-next p { margin: 6px 0 0; color: var(--rlc-text-dim); font-size: 15.5px; line-height: 1.5; }
    .coop-r-vs { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 16px; align-items: baseline; margin: 14px 0 4px; padding: 14px 0; border-top: 1px solid var(--rlc-line); border-bottom: 1px solid var(--rlc-line); }
    .coop-r-vs b { font-size: 19px; overflow-wrap: anywhere; }
    .coop-r-vs b:last-child { text-align: right; }
    .coop-r-vs span { color: var(--rlc-text-faint); }
    .coop-r-go { display: block; width: 100%; min-height: 56px; margin-top: 14px; border: 0; border-radius: 16px; background: linear-gradient(180deg, #f3cd72, #d9a943); color: #17130a; font: inherit; font-size: 18px; font-weight: 750; cursor: pointer; box-shadow: 0 10px 34px rgba(229,180,83,.3), inset 0 1px 0 rgba(255,255,255,.4); }
    .coop-r-go:hover:not(:disabled), .coop-r-go:focus-visible { transform: translateY(-1px); }
    .coop-r-go:disabled { opacity: .45; cursor: default; box-shadow: none; }
    .coop-r-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 12px; }
    .coop-r-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 14px; align-items: center; padding: 11px 0; border-bottom: 1px solid var(--rlc-line); }
    .coop-r-row:last-child { border-bottom: 0; }
    .coop-r-row b { display: block; font-size: 15.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .coop-r-row small { color: var(--rlc-text-dim); font-size: 13.5px; }
    .coop-r-row .coop-r-acts { margin: 0; flex-wrap: nowrap; }
    .coop-r .up { color: var(--rlc-ok); }
    .coop-r .down { color: var(--rlc-bad); }
    .coop-r b.gold, .coop-r small.gold, .coop-r span.gold { color: var(--rlc-gold); }
    .coop-r-talk { display: flex; flex-direction: column; min-height: 0; padding-left: 34px; border-left: 1px solid var(--rlc-line); }
    .coop-r-chat { display: flex; flex-direction: column; gap: 9px; height: 320px; overflow-y: auto; scrollbar-width: thin; padding-right: 6px; }
    .coop-r-chat > div { align-self: flex-start; max-width: 88%; }
    .coop-r-chat > div.me { align-self: flex-end; text-align: right; }
    .coop-r-chat small { color: var(--rlc-text-faint); font-size: 12.5px; }
    .coop-r-chat p { margin: 2px 0 0; padding: 8px 14px; border-radius: 14px; background: rgba(255,255,255,.07); font-size: 15px; line-height: 1.4; overflow-wrap: anywhere; text-align: left; }
    .coop-r-chat .me p { background: rgba(229,180,83,.16); }
    .coop-r-note { margin: 6px 0 0; color: var(--rlc-text-dim); font-size: 14.5px; line-height: 1.5; }
    .coop-r-say { display: flex; gap: 10px; align-items: center; margin-top: 12px; }
    .coop-r-say .rlc-input { flex: 1; min-width: 0; }
    .coop-r-rec { display: grid; justify-items: center; }
    .coop-r-rec b { font-size: 56px; line-height: 1.05; font-weight: 800; }
    .coop-r-rec span { color: var(--rlc-text-dim); font-size: 15px; }
    .coop-r-stat { display: grid; grid-template-columns: 90px minmax(0, 1fr) 90px; align-items: baseline; padding: 9px 0; border-bottom: 1px solid var(--rlc-line); }
    .coop-r-stat b { font-size: 19px; }
    .coop-r-stat b:last-child { text-align: right; }
    .coop-r-stat span { text-align: center; color: var(--rlc-text-dim); font-size: 15px; }
    .coop-r-l { display: grid; grid-template-columns: minmax(0, 1fr) repeat(5, 80px); align-items: center; min-height: 42px; padding: 4px 14px; border-bottom: 1px solid var(--rlc-line); font-size: 15.5px; }
    .coop-r-l > span { text-align: center; color: var(--rlc-text-dim); }
    .coop-r-l.th { min-height: 30px; font-size: 13px; }
    .coop-r-l > b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .coop-r-l:not(.human) > b { font-weight: 500; color: var(--rlc-text-dim); }
    .coop-r-l.human { background: rgba(229,180,83,.1); }
    .coop-r-l:not(.opp) + .coop-r-l.opp { border-top: 2px solid rgba(255,255,255,.18); }
    .coop-r-big { display: grid; justify-items: center; }
    .coop-r-big b { font-size: 60px; line-height: 1; font-weight: 800; }
    .coop-r-big span { font-size: 19px; font-weight: 700; color: var(--rlc-text); }
    .coop-r-big p { margin: 6px 0 0; color: var(--rlc-text-dim); font-size: 15px; }
  `);

  let data = null; // the co-op view (ui.js)
  let pair = null; // whose road is open
  let dlg = null;
  let view = "play";
  let draft = "";
  let caret = null, typing = false, sayBox = null; // the chat's box: where the caret is, and whether it is being typed in
  let busy = false;
  const seen = new Set(); // opened by itself once per pairing and start of the hub

  const mateOf = (id) => ((data && data.mates) || []).find((m) => m.id === id) || null;
  const firstRoad = () => ((data && data.mates) || []).find((m) => m.road && m.theirParty) || ((data && data.mates) || []).find((m) => m.road) || null;
  /** the menu inside Rocket League: it draws the road and the recap as pages of its own (ingame/ui/p-road.js) */
  const ingame = () => (typeof RLC !== "undefined" && RLC.ingame) || {};
  const lang = () => (t("de", "en") === "de" ? "de-DE" : "en-US");
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString(lang());
  const date = (iso) => (iso ? new Date(iso + "T12:00:00Z").toLocaleDateString(lang() === "en-US" ? "en-GB" : lang(), { day: "numeric", month: "short", timeZone: "UTC" }) : "");
  const days = (from, to) => (from && to ? Math.round((new Date(to) - new Date(from)) / 864e5) : null);
  const inDays = (n) => (n == null ? "" : n <= 0 ? t("heute", "today") : n === 1 ? t("morgen", "tomorrow") : t("in {n} Tagen", "in {n} days", { n }));
  const TIER = { G: L("Community-Turnier", "Community Tournament"), D: L("Stufe D", "D-Tier"), C: L("Stufe C", "C-Tier"), B: L("Stufe B", "B-Tier"), A: L("RLCS", "RLCS"), S: L("Stufe S", "S-Tier") };
  /** the few words of a bracket that travel as they are (road-to-pro/words.js has the whole list) */
  const STAGE = { "Open Qualifiers": "Offene Qualifikation", "Round of 16": "Achtelfinale", "Swiss Stage": "Schweizer System", "Upper Quarterfinals": "Oberes Viertelfinale", "Lower Quarterfinals": "Unteres Viertelfinale", "Lower Round 1": "Untere Runde 1", "Lower Round 2": "Untere Runde 2", Quarterfinals: "Viertelfinale", Semifinals: "Halbfinale", "Grand Final": "Finale" };
  const stage = (x) => t(STAGE[x] || String(x || "").replace(/^Rank (\w)$/, "Rang $1"), x || "");

  const call = async (action, q) => {
    if (busy) return null;
    busy = true;
    const r = await ctx.invoke(action, { pair, ...q }).catch(() => null);
    busy = false;
    if (!r || !r.ok) ui.toast(t("{name} ist gerade nicht erreichbar.", "{name} cannot be reached right now.", { name: (mateOf(pair) || {}).name || "?" }), "error");
    return r;
  };
  const ask = async (what, extra) => {
    const r = await call("roadAsk", { what, ...(extra || {}) });
    if (r && r.ok) ui.toast(t("Vorgeschlagen. {name} entscheidet.", "Suggested. {name} decides.", { name: (mateOf(pair) || {}).name || "?" }), "ok");
  };
  const vote = (key, yes) => {
    const r = mateOf(pair).road;
    for (const x of [...r.cups.map((c) => ["cup:" + c.id, c]), r.deal ? [`deal:${r.deal.kind}:${r.deal.id}`, r.deal] : null]) if (x && x[0] === key) x[1].vote = yes ? 1 : -1;
    redraw();
    return call("roadVote", { key, yes });
  };

  // ------------------------------------------------------------------ play

  function nextBlock(x, r) {
    const n = r.next, host = x.name, on = x.online && x.careerOpen;
    const asked = x.roadAsked;
    if (!n) return h("div", { class: "coop-r-next" }, h("h3", null, t("Gerade ist nichts angemeldet", "Nothing is entered right now")), h("p", null, r.cups.length ? t("Sag, worauf du Lust hast.", "Say what you are up for.") : t("Neue Cups kommen mit den nächsten Tagen. 6Mans geht immer.", "New cups come with the next days. 6Mans is always on.")));
    const d = days(r.date, n.start);
    const line = [ctx.t(TIER[n.tier]), `${n.mode}v${n.mode}`, `Best of ${n.bestOf}`].join(" · ");
    const running = n.score[0] || n.score[1];
    return h(
      "div",
      { class: "coop-r-next" },
      h("small", { class: "gold" }, n.due ? (n.last ? t("nur noch heute", "today only") : t("Spieltag", "Match day")) : `${date(n.start)}, ${inDays(d)}`),
      h("h3", null, n.title),
      h("p", null, line),
      h("div", { class: "coop-r-vs" }, h("b", null, r.team.name || host), h("span", { class: "num" }, running ? `${n.score[0]}–${n.score[1]}` : t("gegen", "vs")), h("b", null, n.opp || t("noch offen", "to be decided"))),
      n.stage ? h("p", null, stage(n.stage)) : null,
      n.live
        ? h("p", { class: "up" }, t("Die Serie startet oder läuft in Rocket League.", "The series is starting or running in Rocket League."))
        : n.due && n.with
          ? h("button", { class: "coop-r-go", "data-focus-key": "coop/road/go", "data-focus-default": "", disabled: !on || !x.theirParty || Boolean(asked) || null, onclick: () => ask("cup", { id: n.id }) }, asked ? t("Vorgeschlagen, {name} entscheidet", "Suggested, {name} decides", { name: host }) : running ? t("Serie fortsetzen", "Resume the series") : t("Lass uns spielen", "Let's play"))
          : !n.with
            ? h("p", null, n.mode === 1 ? t("Ein Einzelturnier: {name} spielt allein.", "A solo event: {name} plays alone.", { name: host }) : t("Für diesen Cup stehst du nicht in der Aufstellung.", "You are not in the line-up of this cup."))
            : null
    );
  }

  function play(x, r) {
    const host = x.name, there = x.online && x.careerOpen, on = there && x.theirParty, asked = Boolean(x.roadAsked);
    const btn = (label, key, onClick, off) => ui.kit.button(label, { small: true, disabled: off || !on || asked, key: "coop/road/" + key, onClick });
    const open = r.cups.filter((c) => !c.entered), entered = r.cups.filter((c) => c.entered);
    const deal = r.deal;
    const DEAL = { invite: L("{club} lädt euch zum Probetraining ein", "{club} invite you two to a trial"), trial: L("Probetraining bei {club}: {w} von 2 Siegen", "Trial with {club}: {w} of 2 wins"), offer: L("{club} bietet euch beiden einen Vertrag", "{club} offer you both a contract") };
    const voted = (v, key, yes, no) => [
      ui.kit.button(yes, { small: true, kind: v > 0 ? "gold" : "", disabled: !there, key: `coop/road/vote/${key}/yes`, onClick: () => vote(key, true) }),
      ui.kit.button(no, { small: true, kind: v < 0 ? "danger" : "", disabled: !there, key: `coop/road/vote/${key}/no`, onClick: () => vote(key, false) }),
    ];
    const chat = x.roadChat || [];
    const box = h("div", { class: "coop-r-chat" }, chat.length ? chat.map((m) => h("div", { class: m.me ? "me" : "" }, h("small", null, m.me ? t("du", "you") : m.from), h("p", null, m.text))) : h("span", { class: "coop-r-note" }, t("Schreib {name}. Die Nachricht erscheint in der Karriere und im Menü von Rocket League.", "Write to {name}. The message shows in the career and in Rocket League's menu.", { name: host })));
    setTimeout(() => (box.scrollTop = box.scrollHeight), 0);
    const input = ui.kit.input({ value: draft, maxLength: 240, placeholder: L("Nachricht", "Message"), key: "coop/road/say", onInput: (v) => (draft = v) });
    const send = async () => {
      const text = draft.trim();
      if (!text) return;
      draft = "";
      const res = await call("roadChat", { text });
      if (!res || !res.ok) draft = text;
      redraw();
    };
    // the dialog is drawn again while you type: the caret stays where it was
    for (const ev of ["input", "keyup", "click", "select"]) input.addEventListener(ev, () => (caret = [input.selectionStart, input.selectionEnd]));
    input.addEventListener("focus", () => (typing = true));
    input.addEventListener("blur", () => input.isConnected && (typing = false));
    sayBox = input;
    input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), send()));
    return h(
      "div",
      { class: "coop-r-two" },
      h(
        "div",
        null,
        nextBlock(x, r),
        h("div", { class: "coop-r-acts" },
          btn(r.six.left ? L(`6Mans, noch ${r.six.left} heute`, `6Mans, ${r.six.left} left today`) : L("6Mans, heute Schluss", "6Mans, done for today"), "six", () => ask("six"), !r.six.left),
          btn(L("Ranked 2v2", "Ranked 2v2"), "ranked", () => ask("ranked", { mode: 2 })),
          btn(L("Nächster Tag", "Next day"), "day", () => ask("day"))),
        x.online && !x.theirParty ? h("p", { class: "coop-r-note" }, t("Du bist nicht in der Party von {name}. Von dort kommt die Einladung.", "You are not in {name}'s party. The invite comes from there.", { name: host })) : null,
        deal
          ? [h("h4", null, t("Vereine", "Clubs")), h("div", { class: "coop-r-row" }, h("div", null, h("b", null, ctx.t(DEAL[deal.kind], { club: deal.club, w: deal.wins })), h("small", null, deal.until ? t("bis {d}", "until {d}", { d: date(deal.until) }) : "")), h("div", { class: "coop-r-acts" }, voted(deal.vote, `deal:${deal.kind}:${deal.id}`, L("Dafür", "For it"), L("Dagegen", "Against it"))))]
          : null,
        open.length
          ? [h("h4", null, t("Offen für euch", "Open to you")), open.slice(0, 4).map((c) => h("div", { class: "coop-r-row" }, h("div", null, h("b", null, c.title), h("small", null, `${date(c.start)} · ${c.mode}v${c.mode}${c.prize ? ` · $${fmt(c.prize)}` : ""}`)), h("div", { class: "coop-r-acts" },
              ui.kit.button(L("Will ich spielen", "I want this one"), { small: true, kind: c.vote > 0 ? "gold" : "", disabled: !on, key: "coop/road/cup/" + c.id, onClick: async () => (await vote("cup:" + c.id, true), await ask("enter", { id: c.id })) }),
              ui.kit.button(L("Lieber nicht", "Rather not"), { small: true, kind: c.vote < 0 ? "danger" : "", disabled: !there, key: "coop/road/nocup/" + c.id, onClick: () => vote("cup:" + c.id, false) }))))]
          : null,
        entered.length ? [h("h4", null, t("Danach", "After that")), entered.map((c) => h("div", { class: "coop-r-row" }, h("div", null, h("b", null, c.title), h("small", null, `${date(c.start)} · ${c.mode}v${c.mode}`)), h("small", null, t("angemeldet", "entered"))))] : null
      ),
      h("div", { class: "coop-r-talk" }, h("h4", null, t("Teamchat", "Team chat")), box, h("div", { class: "coop-r-say" }, input, ui.kit.button(L("Senden", "Send"), { small: true, disabled: !there, key: "coop/road/send", onClick: send })))
    );
  }

  // ------------------------------------------------------------------ the two of you

  const MOMENT = {
    start: () => t("Ihr geht den Weg zusammen", "You walk the road together"), win: () => t("Erster gemeinsamer Sieg", "First win together"), wins: (m) => t("{n} Siege zusammen", "{n} wins together", { n: m.n }), streak: (m) => t("{n} Serien in Folge gewonnen", "{n} series won in a row", { n: m.n }),
    reverse: () => t("0:2 gedreht", "Came back from 0–2"), org: () => t("Erste Organisation geschlagen", "Beat the first organisation"), cup: () => t("Cup gewonnen", "Won a cup"), money: (m) => t("Erstes Preisgeld: ${n}", "First prize money: ${n}", { n: fmt(m.n) }), sign: () => t("Zusammen unterschrieben", "Signed together"), pro: () => t("Ihr seid Profis", "You are pros"),
  };
  function both(x, r) {
    const d = r.duo, me = (r.team.people.find((p) => p.you) || {}).name || t("du", "you");
    const row = (label, a, b) => h("div", { class: "coop-r-stat" }, h("b", { class: ["num", a > b && "gold"] }, fmt(a)), h("span", null, label), h("b", { class: ["num", b > a && "gold"] }, fmt(b)));
    return h(
      "div",
      { class: "coop-r-two" },
      h("div", null,
        h("div", { class: "coop-r-rec" }, h("b", { class: "num" }, `${d.wins}–${d.losses}`), h("span", null, d.streak > 1 ? t("{n} Siege in Folge", "{n} wins in a row", { n: d.streak }) : t("Serien zusammen", "series together"))),
        h("div", { class: "coop-r-stat" }, h("b", null, me), h("span", null, ""), h("b", null, r.host)),
        d.you.games || d.host.games
          ? [row(t("Tore", "Goals"), d.you.goals, d.host.goals), row(t("Vorlagen", "Assists"), d.you.assists, d.host.assists), row(t("Paraden", "Saves"), d.you.saves, d.host.saves), row(t("Schüsse", "Shots"), d.you.shots, d.host.shots), row(t("Bester der Serie", "Best of the series"), d.you.best, d.host.best), d.you.cash ? row(t("Preisgeld in $", "Prize money in $"), d.you.cash, d.host.cash) : null]
          : h("p", { class: "coop-r-note" }, t("Nach der ersten Serie in Rocket League stehen hier eure Zahlen.", "After the first series in Rocket League your numbers stand here.")),
        d.rw + d.rl ? row(t("Ranked: Siege und Niederlagen", "Ranked: won and lost"), d.rw, d.rl) : null),
      h("div", null,
        h("h4", null, t("Eure Momente", "Your moments")),
        r.moments.length ? r.moments.slice(0, 6).map((m) => h("div", { class: "coop-r-row" }, h("div", null, h("b", null, MOMENT[m.kind](m)), m.x && m.kind !== "start" ? h("small", null, m.kind === "win" || m.kind === "reverse" ? t("gegen {o}", "against {o}", { o: m.x }) : m.x) : null), h("small", { class: "num" }, date(m.date)))) : h("p", { class: "coop-r-note" }, t("Der erste gemeinsame Sieg steht hier.", "Your first win together goes here.")),
        r.recaps.length ? [h("h4", null, t("Letzte Serien", "Recent series")), r.recaps.map((s) => h("div", { class: "coop-r-row" }, h("div", null, h("b", null, s.title), h("small", null, [stage(s.stage), s.opp].filter(Boolean).join(" · "))), h("b", { class: ["num", s.won ? "up" : "down"] }, `${s.score[0]}–${s.score[1]}`)))] : null)
    );
  }

  // ------------------------------------------------------------------ the dialog

  function draw(body) {
    const x = mateOf(pair) || firstRoad();
    const r = x && x.road;
    if (!r) return body.append(h("div", { class: "coop-r" }, h("p", { class: "coop-r-note" }, t("Noch keine Karriere: sie erscheint, sobald dein Freund sie öffnet.", "No career yet: it shows up once your friend opens it."))));
    pair = x.id;
    const state = !x.online ? t("{name} ist offline. Stand vom {d}.", "{name} is offline. As of {d}.", { name: x.name, d: date(r.date) }) : x.careerOpen ? t("{name} ist online. Heute ist der {d}, Saison {s}.", "{name} is online. Today is {d}, season {s}.", { name: x.name, d: date(r.date), s: r.season }) : t("{name} ist online, die Karriere ist gerade zu.", "{name} is online, the career is closed right now.", { name: x.name });
    const el = h("div", { class: "coop-r" }, h("div", { class: "coop-r-top" }, h("span", null, state), ui.kit.pills({ key: "coop/road/view", value: view, items: [{ id: "play", title: L("Spielen", "Play") }, { id: "both", title: L("Ihr zwei", "The two of you") }], onSelect: (id) => ((view = id), redraw()) })), view === "both" ? both(x, r) : play(x, r));
    body.append(el);
  }
  /** draws the dialog again; whoever is typing goes on typing */
  function redraw() {
    if (!dlg) return;
    const was = typing, at = caret;
    dlg.update();
    typing = was && sayBox && sayBox.isConnected !== false;
    if (!typing) return;
    sayBox.focus();
    if (at && sayBox.setSelectionRange) sayBox.setSelectionRange(Math.min(at[0], draft.length), Math.min(at[1], draft.length));
  }
  function open(id, o = {}) {
    const x = id ? mateOf(id) : firstRoad();
    if (!x || !x.road) return false;
    if (ingame().coopRoad) return ingame().coopRoad(x.id, o), true;
    pair = x.id;
    if (o.view) view = o.view;
    ctx.invoke("roadOpen", { pair }).catch(() => {});
    if (dlg) return redraw(), true;
    dlg = ui.overlay({ kind: "wide", kicker: L("Road to Pro · zu zweit", "Road to Pro · together"), title: x.road.team.name || t("Mit {name}", "With {name}", { name: x.name }), render: draw, onClose: () => ((dlg = null), (typing = false)) });
    return true;
  }

  /** what a series on a friend's road brought in the career open here (road-to-pro creditGuest); "": nothing to say */
  function ownText(o) {
    if (!o) return "";
    if (o.why === "career") return t("Öffne deine eigene Karriere, bevor du beitrittst: dann zählen eure Serien auch dort.", "Open your own career before you join: then your series count there too.");
    if (o.six) {
      const vars = { n: `${o.six.delta >= 0 ? "+" : ""}${o.six.delta}`, r: o.six.rank };
      return o.six.promoted ? t("In deiner Karriere: {n} Punkte in 6Mans, jetzt Rang {r}", "In your own career: {n} points in 6Mans, now Rank {r}", vars) : t("In deiner Karriere: {n} Punkte in 6Mans", "In your own career: {n} points in 6Mans", vars);
    }
    return o.cash ? t("In deiner Karriere: ${n} Preisgeld", "In your own career: ${n} prize money", { n: fmt(o.cash) }) : "";
  }

  /** the series that just ended, as both of them see it */
  function recap(x, host) {
    if (ingame().coopRecap) return ingame().coopRecap(x, host, pair);
    const line = (l) => h("div", { class: ["coop-r-l", l.human && "human", l.team === 1 && "opp"] }, h("b", null, l.you ? t("{name} (du)", "{name} (you)", { name: l.name }) : l.name, x.best && l.name === x.best && l.team === 0 ? h("span", { class: "gold" }, t(" · Bester", " · best")) : null), ["goals", "assists", "saves", "shots", "score"].map((k) => h("span", { class: "num" }, String(l[k] || 0))));
    ui.overlay({
      kind: "wide",
      kicker: t("Mit {name}", "With {name}", { name: host || "?" }),
      title: x.title,
      render: (body) => body.append(h("div", { class: "coop-r" },
        h("div", { class: ["coop-r-big", x.won ? "up" : "down"] }, h("b", { class: "num" }, `${x.score[0]}–${x.score[1]}`), h("span", null, x.champion ? t("Cup gewonnen", "Cup won") : x.won ? t("Serie gewonnen", "Series won") : t("Serie verloren", "Series lost")), h("p", null, [stage(x.stage), x.opp ? t("gegen {o}", "against {o}", { o: x.opp }) : "", x.money ? t("${n} für jeden", "${n} each", { n: fmt(x.money) }) : ""].filter(Boolean).join(" · ")), ownText(x.own) ? h("p", null, ownText(x.own)) : null),
        x.lines.length ? h("div", null, h("div", { class: "coop-r-l th" }, h("span", null, ""), [t("Tore", "Goals"), t("Vorl.", "Assists"), t("Paraden", "Saves"), t("Schüsse", "Shots"), t("Punkte", "Score")].map((y) => h("span", null, y))), x.lines.map(line)) : null)),
      buttons: [{ label: L("Weiter", "Continue"), kind: "gold", onClick: () => (setTimeout(() => open(pair), 0), true) }],
      onClose: () => ctx.invoke("roadOpen", { pair, seen: true }).catch(() => {}),
    });
  }

  /** new data from the main side (ui.js) */
  function update(v) {
    data = v;
    const x = firstRoad();
    if (dlg) redraw();
    // without a career of their own the road is what the friend is here for: it opens by itself, once
    else if (x && x.theirParty && x.online && !v.inCareer && !seen.has(x.id)) {
      seen.add(x.id);
      open(x.id);
    }
  }

  /** the line in the Co-op view for a friend whose road we walk */
  function card(x) {
    const r = x.road;
    return h("div", { class: "sx-card hot" }, h("span", { class: "sx-kicker" }, t("Road to Pro mit {name}", "Road to Pro with {name}", { name: x.name || "?" })), h("b", null, r.team.name || "?"),
      h("span", { class: "sx-sub" }, [r.next ? `${r.next.title}: ${r.next.due ? t("heute", "today") : date(r.next.start)}` : null, r.duo.series ? t("{w}–{l} zusammen", "{w}–{l} together", { w: r.duo.wins, l: r.duo.losses }) : null].filter(Boolean).join(" · ")),
      h("div", { class: "sx-btns" }, h("button", { class: "sx-btn gold", "data-focus-key": "coop/road/" + x.id, onclick: () => open(x.id) }, t("Öffnen", "Open"))));
  }

  ctx.on("road", (m) => {
    if (!m) return;
    if (m.kind === "recap" && m.recap) {
      pair = m.id;
      recap(m.recap, m.name);
    } else if (m.kind === "chat" && !(dlg && view === "play" && pair === m.id) && !(ingame().coopChatOpen && ingame().coopChatOpen(m.id)))
      ui.notify({ kicker: L("Road to Pro", "Road to Pro"), icon: ctx.icon ? ctx.icon("users", 16) : null, title: m.name || "?", text: m.text || "", action: { label: L("Antworten", "Reply"), run: () => open(m.id, { view: "play" }) }, timeout: 15000 });
    else if (m.kind === "news") {
      const x = m.x || "";
      const NEWS = {
        due: [t("Spieltag: {x}", "Match day: {x}", { x }), t("{name} kann jederzeit mit dir loslegen.", "{name} can start with you at any time.", { name: m.name })],
        invite: [t("{x} lädt euch ein", "{x} invite you two", { x }), t("Sag, was du davon hältst.", "Say what you think of it.")],
        offer: [t("{x} bietet euch einen Vertrag", "{x} offer you a contract", { x }), t("Sag, was du davon hältst.", "Say what you think of it.")],
        signed: [t("Ihr spielt jetzt für {x}", "You play for {x} now", { x }), t("Beide unter Vertrag.", "Both of you under contract.")],
        in: [t("Du bist im Team {x}", "You are in the team {x}", { x }), ""],
        out: [t("Du bist nicht mehr im Team {x}", "You are no longer in the team {x}", { x }), t("Ihr bleibt verbunden.", "You stay linked.")],
      }[m.what];
      if (NEWS) ui.notify({ kicker: L("Road to Pro", "Road to Pro"), icon: ctx.icon ? ctx.icon("target", 16) : null, title: NEWS[0], text: NEWS[1], action: { label: L("Ansehen", "View"), run: () => open(m.id, { view: "play" }) }, timeout: 15000 });
    } else if (m.kind === "answer") {
      const what = { cup: L("Ihr spielt. Rocket League öffnet sich.", "You play. Rocket League opens."), enter: L("Ihr seid angemeldet.", "You are entered."), six: L("Es geht in die 6Mans-Lobby.", "Into the 6Mans lobby."), ranked: L("Die Ranked-Party kommt.", "The Ranked party is coming."), day: L("Es geht in den nächsten Tag.", "On to the next day.") }[m.what];
      ui.toast(m.yes ? `${m.name}: ${ctx.t(what)}` : t("{name}: gerade nicht.", "{name}: not right now.", { name: m.name || "?" }), m.yes ? "ok" : "");
    }
  });

  ctx.coopRoad = { update, card, open, recap, ownText };
};
