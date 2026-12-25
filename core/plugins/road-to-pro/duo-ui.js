"use strict";

/**
 * Together: the page for the road with a friend (co-op), and what the other pages show of them. The page answers one
 * question, "what do we play now?": the two of you in the middle with one button, who carries whom on the left, the
 * team's chat on the right, below what you have been through. Everything comes from duo.js (scene.duo).
 */

module.exports = function duoUi(ctx) {
  const road = ctx.road;
  const { h, L, t, X, kit, card, note, bar, fmtNum, fmtDay, act, avatarEl, rankLabelOfMmr, scroller } = road;
  const T = (de, en) => t(L(de, en));
  const refresh = () => ctx.ui.refresh();
  const duo = () => road.scene()?.duo || null;
  const mates = () => duo()?.mates || [];
  /** the friend behind a name, or null */
  road.friendOf = (name) => mates().find((m) => m.name.toLowerCase() === String(name || "").toLowerCase()) || null;
  const team = () => mates().filter((m) => m.inTeam);
  const names = (list) => list.map((m) => m.name).join(T(" und ", " and "));

  // ------------------------------------------------------------------ who is there

  const GAME = {
    off: L("Rocket League öffnet sich beim Start", "Rocket League opens at the start"), starting: L("Rocket League startet", "Rocket League is starting"), ready: L("Rocket League bereit", "Rocket League ready"),
    busy: L("noch in einem Spiel", "still in a game"), failed: L("Rocket League ging nicht auf", "Rocket League did not open"), normal: L("Rocket League läuft ohne Plugin", "Rocket League runs without the plugin"),
  };
  /** what a friend is doing now, in a word, and its tone */
  function state(m) {
    if (!m.linked) return [T("nicht mehr verbunden", "no longer linked"), "off"];
    if (!m.online) return [T("offline", "offline"), "off"];
    if (m.invited) return [T("eingeladen", "invited"), "wait"];
    if (!m.inParty) return [T("online", "online"), "wait"];
    if (m.ready === "training") return [T("trainiert gerade", "training right now"), "on"];
    if (m.ready === "away") return [T("noch nicht bereit", "not ready yet"), "wait"];
    return [t(GAME[m.game] || GAME.off), m.game === "failed" || m.game === "normal" ? "bad" : "on"];
  }
  const dot = (m) => h("i", { class: ["rp-duo-dot", state(m)[1]] });
  const face = (m, size) => h("span", { class: ["rp-duo-face", m && state(m)[1]] }, avatarEl(m ? { ...(road.memberOf(m.name) || {}), name: m.name } : { name: road.scene().name }, size, !m));
  const invite = (m) => act("duo", { type: "invite", pid: m.pid }, L(`${m.name} ist eingeladen.`, `${m.name} is invited.`));

  /** does this friend play the next series with you, in words */
  const seat = (m) => {
    const ready = m.online && m.inParty;
    return { ready, text: ready ? T(`${m.name} spielt mit.`, `${m.name} plays with you.`) : m.online ? T(`${m.name} ist online, aber nicht in deiner Party.`, `${m.name} is online, but not in your party.`) : T(`${m.name} ist offline. Den Platz übernimmt die KI.`, `${m.name} is offline. The AI takes the seat.`) };
  };
  /** one line beside a play button: does the friend play this one? roster: the names in the line-up */
  road.duoLine = (roster, key) => {
    const list = mates().filter((m) => roster.includes(m.name));
    if (!list.length) return null;
    return h("div", { class: "rp-duo-line" }, list.map((m) => {
      const s = seat(m);
      return h("div", null, dot(m), h("span", null, s.text),
        !s.ready && m.online ? kit.button(m.invited ? L("Eingeladen", "Invited") : L("In die Party holen", "Bring into the party"), { small: true, disabled: m.invited, key: `${key}/${m.pid}`, onClick: () => invite(m) }) : null);
    }));
  };

  /**
   * What the match that was started does now: the game's own words while it loads or waits for a friend, "running" only
   * once it runs. It keeps itself up to date while it is on the page; `without` (a button) shows only while the start
   * waits for a friend, and starts the match without them.
   */
  road.runningLine = (cls) => {
    const line = h("p", { class: cls || "rp-say" });
    const show = () => {
      const s = (ctx.game.snapshot() || {}).matchStatus || {};
      const text = s.phase === "inmatch" ? T("Das Match läuft in Rocket League. Das Ergebnis kommt von selbst.", "The match is running in Rocket League. The result arrives by itself.") : s.msg || T("Rocket League lädt das Match.", "Rocket League is loading the match.");
      if (line.textContent !== text) line.textContent = text;
    };
    keep(line, show);
    return line;
  };
  road.without = (button) => {
    button.hidden = true;
    button.style.display = "none";
    let busy = false;
    keep(button, async () => {
      if (busy) return;
      busy = true;
      const w = await RLC.invoke("coop", "matchWait").catch(() => null);
      busy = false;
      const label = button.querySelector("span") || button;
      const on = !!(w && w.names && w.names.length);
      if (on) label.textContent = T(`Ohne ${w.names.join(", ")} spielen`, `Play without ${w.names.join(", ")}`);
      button.hidden = !on;
      button.style.display = on ? "" : "none";
    });
    return button;
  };
  road.playWithout = () => RLC.invoke("coop", "playWithout").catch(() => null);
  /** runs fn now and again while the element is on the page */
  function keep(el, fn) {
    let seen = false, n = 0;
    fn();
    const id = setInterval(() => {
      if (el.isConnected) seen = true;
      else if (seen || ++n > 10) return clearInterval(id);
      fn();
    }, 700);
  }

  /** before simulating a series a friend is here for: they would rather play it. True = simulate */
  road.duoSim = (roster) => {
    const list = mates().filter((m) => roster.includes(m.name) && m.online && m.inParty);
    if (!list.length) return true;
    return kit.confirm({ title: T("Ohne zu spielen weiter?", "Go on without playing?"), text: T(`${names(list)} ist da und könnte diese Serie mit dir spielen. Simuliert zählt sie genauso.`, `${names(list)} is here and could play this series with you. Simulated, it counts just the same.`), yes: T("Simulieren", "Simulate") });
  };

  // ------------------------------------------------------------------ what the friend suggests

  const ASK = {
    cup: (a) => T(`${a.name} will ${a.title || "den Cup"} jetzt spielen`, `${a.name} wants to play ${a.title || "the cup"} now`),
    enter: (a) => T(`${a.name} will bei ${a.title || "einem Cup"} antreten`, `${a.name} wants to enter ${a.title || "a cup"}`),
    six: (a) => T(`${a.name} will 6Mans spielen`, `${a.name} wants to play 6Mans`),
    ranked: (a) => T(`${a.name} will ${a.mode || 2}v${a.mode || 2} Ranked spielen`, `${a.name} wants to play ${a.mode || 2}v${a.mode || 2} Ranked`),
    day: (a) => T(`${a.name} ist für heute fertig`, `${a.name} is done for today`),
  };
  const YES = { cup: L("Los geht's", "Let's go"), enter: L("Anmelden", "Enter"), six: L("6Mans öffnen", "Open 6Mans"), ranked: L("Einladen", "Invite"), day: L("Nächster Tag", "Next day") };
  async function answer(a, yes) {
    const res = await act("duo", { type: "answer", key: a.key, yes });
    if (!yes || !res?.ok) return res;
    if (res.open === "day") nextDay();
    else if (res.open === "ranked") ctx.ui.select("ranked.play");
    else if (res.open === "sixmans") road.go({ tab: "sixmans" });
    else if (res.open === "cups") road.go({ tab: "cups", event: res.event, view: "cups" });
    return res;
  }
  /** the game's own Advance, as if pressed (it waits for the party the co-op way) */
  function nextDay() {
    const b = document.querySelector('[data-action="advance-day"]');
    if (b) b.click();
    else ctx.ui.toast(T("Geh mit «Weiter» in den nächsten Tag.", "Use Advance to go on to the next day."));
  }
  /** the suggestions as one strip on top of every page of the road */
  road.duoAsks = () => {
    const list = duo()?.asks || [];
    return list.length ? h("div", { class: "rp-duo-asks" }, list.map((a) => h("div", { class: "rp-duo-ask" }, h("b", null, (ASK[a.what] || ASK.cup)(a)), h("div", { class: "rp-acts" },
      kit.button(YES[a.what] || YES.cup, { small: true, kind: "gold", key: `rp/ask/${a.key}/yes`, onClick: () => answer(a, true) }), kit.button(L("Gerade nicht", "Not now"), { small: true, key: `rp/ask/${a.key}/no`, onClick: () => answer(a, false) }))))) : null;
  };

  /** what the friend thinks of a cup or an offer: a quiet word, or nothing */
  const votesOf = (key) => {
    const votes = duo()?.votes?.[key] || {};
    return mates().filter((m) => votes[m.pid]).map((m) => ({ up: votes[m.pid] > 0, text: votes[m.pid] > 0 ? T(`${m.name} ist dafür`, `${m.name} is for it`) : T(`${m.name} ist dagegen`, `${m.name} is against it`) }));
  };
  road.duoVote = (key) => {
    const list = votesOf(key);
    return list.length ? h("p", { class: "rp-duo-votes" }, list.map((x) => h("span", { class: x.up ? "up" : "down" }, x.text))) : null;
  };

  // ------------------------------------------------------------------ the page

  let draft = "", caret = null;
  const MOMENT = {
    start: (m) => [T(`Mit ${m.x} auf dem Weg`, `On the road with ${m.x}`), T("Ab hier zu zweit", "From here on together")],
    win: (m) => [T("Erster gemeinsamer Sieg", "First win together"), m.x ? T(`gegen ${m.x}`, `against ${m.x}`) : ""],
    wins: (m) => [T(`${m.n} Siege zusammen`, `${m.n} wins together`), ""],
    streak: (m) => [T(`${m.n} Serien in Folge gewonnen`, `${m.n} series won in a row`), ""],
    reverse: (m) => [T("0:2 gedreht", "Came back from 0–2"), m.x ? T(`gegen ${m.x}`, `against ${m.x}`) : ""],
    org: (m) => [T("Erste Organisation geschlagen", "Beat the first organisation"), m.x || ""],
    cup: (m) => [T("Cup gewonnen", "Won a cup"), m.x || ""],
    money: (m) => [T("Erstes gemeinsames Preisgeld", "First prize money together"), T(`${road.money(m.n)} für jeden`, `${road.money(m.n)} each`)],
    sign: (m) => [T(`Zusammen bei ${m.x} unterschrieben`, `Signed with ${m.x} together`), ""],
    pro: () => [T("Beide sind Profis", "Both of you are pros"), ""],
  };
  const stageOf = (x) => (/^Rank \w$/.test(x || "") ? T(`Rang ${x.slice(5)}`, x) : X(x || ""));
  const score = (x) => `${x.score?.[0] ?? 0}–${x.score?.[1] ?? 0}`;

  function statRow(label, a, b) {
    const sum = (a || 0) + (b || 0);
    return h("div", { class: "rp-duo-stat" }, h("b", { class: ["num", a > b && "gold"] }, fmtNum(a || 0)), h("span", null, X(label)), h("b", { class: ["num", b > a && "gold"] }, fmtNum(b || 0)), h("i", null, h("u", { style: { width: `${sum ? Math.round(((a || 0) / sum) * 100) : 50}%` } })));
  }
  function statsCard(d, m) {
    const me = d.me, he = m.stats;
    return card(
      L("Ihr zwei", "The two of you"), d.series ? T(`${d.series} Serien`, `${d.series} series`) : null,
      h("div", { class: "rp-duo-names" }, h("b", null, road.scene().name), h("b", null, m.name)),
      me.games || he.games
        ? [statRow(L("Tore", "Goals"), me.goals, he.goals), statRow(L("Vorlagen", "Assists"), me.assists, he.assists), statRow(L("Paraden", "Saves"), me.saves, he.saves), statRow(L("Schüsse", "Shots"), me.shots, he.shots), statRow(L("Bester der Serie", "Best of the series"), me.best, he.best), me.cash ? road.kv(L("Preisgeld für jeden", "Prize money each"), road.money(me.cash)) : null]
        : note(L("Nach der ersten Serie in Rocket League stehen hier eure Zahlen nebeneinander.", "After the first series in Rocket League your numbers stand side by side here.")),
      d.ranked[0] + d.ranked[1] ? road.kv(L("Ranked zusammen", "Ranked together"), `${d.ranked[0]}–${d.ranked[1]}`) : null
    );
  }

  /** the one button: what makes sense right now */
  function mainAction(d, list, b) {
    const m = list.find((x) => x.online && !x.inParty && !x.invited);
    if (m) return { label: L(`${m.name} in die Party holen`, `Bring ${m.name} into the party`), run: () => invite(m) };
    const due = b.mine.find((x) => x.due && x.ready && !x.live && list.some((y) => x.roster?.includes(y.name)));
    if (due) return { label: L(`${X(due.stage)} spielen`, `Play now: ${X(due.stage)}`), hint: due.title, run: () => road.go({ tab: "cups", event: due.id, view: "cups" }) };
    return { label: "6Mans", hint: T("Ihr steht immer auf derselben Seite.", "You always stand on the same side."), run: () => road.go({ tab: "sixmans" }) };
  }

  function hero(d, list, b) {
    const a = mainAction(d, list, b);
    const out = mates().filter((m) => !m.inTeam);
    return h(
      "div",
      { class: "rp-center" },
      h("div", { class: "rp-arc", "aria-hidden": "true" }),
      h("div", { class: "rp-duo-faces" }, face(null, 84), list.map((m) => face(m, 84))),
      h("h2", { class: "rp-hero-t" }, [road.scene().name, ...list.map((m) => m.name)].join(" & ")),
      h("div", { class: "rp-duo-who" }, list.map((m) => h("span", null, dot(m), list.length > 1 ? `${m.name}: ` : "", state(m)[0]))),
      d.series ? h("div", { class: "rp-duo-rec" }, h("b", { class: "num" }, `${d.wins}–${d.losses}`), h("span", null, d.streak > 1 ? T(`${d.streak} Siege in Folge`, `${d.streak} wins in a row`) : d.streak < -1 ? T(`${-d.streak} Niederlagen in Folge`, `${-d.streak} losses in a row`) : T("in Serien", "in series"))) : null,
      h("button", { class: "rp-go", "data-focus-key": "rp/duo/go", "data-focus-default": "", onclick: a.run }, X(a.label)),
      a.hint ? h("p", { class: "rp-sub" }, a.hint) : null,
      h("div", { class: "rp-acts" },
        list.some((m) => m.online) ? kit.button(L("Ranked zusammen", "Ranked together"), { small: true, key: "rp/duo/ranked", onClick: async () => { const r = await act("discord", { type: "partyRanked", names: list.map((m) => m.name), mode: list.length > 1 ? 3 : 2 }); if (r?.ok) ctx.ui.select("ranked.play"); } }) : null,
        out.map((m) => (d.names.length + list.length < 2 ? kit.button(L(`${m.name} ins Team holen`, `Bring ${m.name} into the team`), { small: true, key: "rp/duo/bring/" + m.pid, onClick: () => bring(m) }) : kit.button(L(`Platz machen für ${m.name}`, `Make room for ${m.name}`), { small: true, disabled: !d.names.length || d.locked, key: "rp/duo/bring/" + m.pid, onClick: () => makeRoom(m) }))))
    );
  }
  const bring = (m, out) => act("duo", { type: "bring", pid: m.pid, out }, L(`${m.name} ist im Team.`, `${m.name} is in the team.`));
  async function makeRoom(m) {
    const out = await ctx.ui.choice({ title: T(`Wer macht Platz für ${m.name}?`, `Who makes room for ${m.name}?`), text: T("Ihr seid schon zu dritt. Der andere bleibt dein Freund.", "You are three already. The other one stays your friend."), options: duo().names.map((n) => ({ label: n, value: n })) });
    if (out) await bring(m, out);
  }

  async function send() {
    const text = draft.trim();
    if (!text) return;
    draft = "";
    caret = null;
    await act("duo", { type: "say", text });
  }
  function chatCard(d, list) {
    const seen = d.chat.slice(-40);
    if (d.unread) (d.unread = 0), ctx.invoke("duo", { type: "read" }).catch(() => {});
    const box = scroller("duo-chat", "rp-duo-chat", seen.length ? seen.map((x) => h("div", { class: x.pid == null ? "me" : "" }, h("small", null, x.pid == null ? T("du", "you") : x.from), h("p", null, x.text))) : note(L("Schreib deinem Freund. Er liest es im Hub, im Menü auch in Rocket League.", "Write to your friend. They read it in the hub, and in Rocket League's menu too.")));
    setTimeout(() => (box.scrollTop = box.scrollHeight), 0);
    const input = kit.input({ value: draft, maxLength: 240, placeholder: L(`Nachricht an ${names(list)}`, `Message to ${names(list)}`), key: "rp/duo/say", onInput: (x) => (draft = x) });
    // the page is drawn again while you type (and gets its focus back): the caret stays where it was
    const at = caret;
    for (const ev of ["input", "keyup", "click", "select"]) input.addEventListener(ev, () => (caret = [input.selectionStart, input.selectionEnd]));
    input.addEventListener("focus", () => at && input.setSelectionRange?.(Math.min(at[0], draft.length), Math.min(at[1], draft.length)), { once: true });
    input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), send()));
    return h("section", { class: "rp-card rp-duo-talk" }, h("div", { class: "rp-card-h" }, h("h3", null, T("Chat", "Chat")), h("div", { class: "rp-card-r" }, h("small", null, list.some((m) => m.online) ? "" : T("kommt an, sobald ihr beide online seid", "arrives once you are both online")))), box, h("div", { class: "rp-duo-say" }, input, kit.button(L("Senden", "Send"), { small: true, key: "rp/duo/send", onClick: send })));
  }

  const row = (x) => h("button", { class: "rp-line rp-duo-series", "data-focus-key": "rp/duo/series/" + x.id, onclick: () => road.duoRecap(x) }, h("span", { class: "num dim" }, fmtDay(x.date)), h("b", { class: "rp-cut" }, x.title), h("span", { class: "rp-cut dim" }, [stageOf(x.stage), x.opp].filter(Boolean).join(" · ")), h("b", { class: ["num", x.won ? "up" : "down"] }, score(x)));

  function story(d) {
    return h("section", { class: "rp-card rp-duo-story" }, h("div", { class: "rp-two" },
      h("div", null, h("h4", null, T("Eure Momente", "Your moments")), scroller("duo-moments", "", d.moments.length ? d.moments.map((m) => { const [a, b] = (MOMENT[m.kind] || (() => ["", ""]))(m); return h("div", { class: "rp-moment" }, h("span", { class: "num dim" }, fmtDay(m.date)), h("div", null, h("b", null, a), b ? h("small", null, b) : null)); }) : note(L("Der erste gemeinsame Sieg steht hier.", "Your first win together goes here.")))),
      h("div", null, h("h4", null, T("Letzte Serien", "Recent series")), scroller("duo-series", "", d.recaps.length ? d.recaps.map(row) : note(L("Noch keine Serie zusammen gespielt.", "No series played together yet."))))));
  }

  /** the numbers of one series: who did what, and who was the best of you */
  function recapBody(x) {
    const best = x.best;
    const line = (l) => h("div", { class: ["rp-duo-l", l.human && "human", l.team === 1 && "opp"] }, h("b", { class: "rp-cut" }, l.name, best && l.name === best && l.team === 0 ? h("em", null, T("Bester", "Best")) : null), ["goals", "assists", "saves", "shots", "score"].map((k) => h("span", { class: "num" }, String(l[k] || 0))));
    return [
      h("div", { class: ["rp-duo-big", x.won ? "up" : "down"] }, h("b", { class: "num" }, score(x)), h("span", null, x.champion ? T("Cup gewonnen", "Cup won") : x.won ? T("Serie gewonnen", "Series won") : T("Serie verloren", "Series lost"))),
      h("p", { class: "rp-note" }, [x.stage ? stageOf(x.stage) : null, x.opp ? T(`gegen ${x.opp}`, `against ${x.opp}`) : null, x.champion ? null : x.place > 1 ? `Top ${x.place}` : null, x.money ? T(`${road.money(x.money)} für jeden`, `${road.money(x.money)} each`) : null].filter(Boolean).join(" · ")),
      x.lines?.length ? h("div", { class: "rp-duo-lines" }, h("div", { class: "rp-duo-l th" }, h("span", null, ""), [L("Tore", "Goals"), L("Vorl.", "Assists"), L("Paraden", "Saves"), L("Schüsse", "Shots"), L("Punkte", "Score")].map((y) => h("span", null, t(y)))), x.lines.map(line)) : note(L("Diese Serie lief ohne euch beide in Rocket League, darum gibt es keine Zahlen.", "This series was not played by both of you in Rocket League, so there are no numbers.")),
    ];
  }
  function recap(x) {
    return ctx.ui.overlay({ kind: "wide", className: "rp-ov", kicker: T("Zusammen", "Together"), title: x.title, render: (body) => body.append(h("div", { class: "rp-ov-b" }, recapBody(x))), buttons: [{ label: L("Weiter", "Continue"), kind: "gold" }] });
  }
  road.duoRecap = recap;

  const openCoop = () => (ctx.ui.openSide?.("coop.side") ? null : ctx.ui.toast(T("Halte Tab oder △ gedrückt: dort ist Co-op.", "Hold Tab or △: Co-op is in there.")));

  road.renderDuo = (el, api) => {
    const d = duo(), b = road.board();
    if (!d?.on || !mates().length) {
      api.head({ sub: T("Ein Freund, dein Team, derselbe Vertrag.", "A friend, your team, the same contract.") });
      el.append(h("div", { class: "rp-page" }, h("div", { class: "rp-center rp-duo-none" }, h("div", { class: "rp-arc", "aria-hidden": "true" }),
        h("h2", { class: "rp-hero-t" }, T("Geh den Weg zu zweit", "Walk the road together")),
        h("p", { class: "rp-hero-p" }, T("Dein Freund wird ein echter Spieler deines Teams: Cups, 6Mans und Ranked zusammen in Rocket League, Probetraining Seite an Seite, ein Vertrag für beide.", "Your friend becomes a real player of your team: cups, 6Mans and Ranked together in Rocket League, trials side by side, one contract for both.")),
        h("button", { class: "rp-go", "data-focus-key": "rp/duo/start", "data-focus-default": "", onclick: openCoop }, T("Freund einladen", "Invite a friend")),
        h("p", { class: "rp-sub" }, T("Einmal einen Code schicken, ab dann findet ihr euch von selbst.", "Send a code once, from then on you find each other by yourselves.")))));
      return;
    }
    const list = team().length ? team() : mates();
    const m = list[0];
    api.head({ sub: team().length ? [road.scene().club || road.scene().teamName, m.since ? T(`zusammen seit ${fmtDay(m.since)}`, `together since ${fmtDay(m.since)}`) : null].filter(Boolean).join(" · ") : T(`${names(list)} ist verbunden, aber noch nicht in deinem Team.`, `${names(list)} is linked, but not in your team yet.`), action: kit.button(L("Co-op", "Co-op"), { kind: "secondary", className: "big", icon: "users", key: "rp/duo/coop", onClick: openCoop }) });
    el.append(h("div", { class: "rp-page rp-duo-page" }, h("div", { class: "rp-stage rp-duo-stage" }, statsCard(d, m), hero(d, list, b), chatCard(d, list)), story(d)));
  };

  // ------------------------------------------------------------------ on the other pages

  /** Overview: one bar with the friend, the record and the way to the page */
  road.duoBar = () => {
    const d = duo(), list = team();
    if (!d) return null;
    const open = () => ctx.ui.select(road.TAB.duo);
    if (!list.length)
      return d.series ? null : h("button", { class: "rp-duo-bar", "data-focus-key": "rp/home/duo", onclick: open }, ctx.icon("users", 20), h("div", null, h("b", null, T("Den Weg zu zweit gehen", "Walk the road together")), h("span", null, T("Ein Freund spielt als echter Spieler in deinem Team mit.", "A friend plays as a real player of your team."))), ctx.icon("chevron", 16));
    return h("button", { class: "rp-duo-bar", "data-focus-key": "rp/home/duo", onclick: open }, h("span", { class: "rp-duo-faces small" }, list.map((m) => face(m, 44))), h("div", null, h("b", null, names(list)), h("span", null, list.map((m) => state(m)[0]).join(" · "))),
      d.series ? h("strong", { class: "num" }, `${d.wins}–${d.losses}`) : null, d.unread ? h("em", null, d.unread === 1 ? T("1 Nachricht", "1 message") : T(`${d.unread} Nachrichten`, `${d.unread} messages`)) : null, ctx.icon("chevron", 16));
  };
  /** Team: the card of a friend in the row of mates, and what stands under it */
  road.duoMate = (m) => {
    const f = road.friendOf(m.name);
    return f ? { state: state(f)[0], dot: dot(f), rating: f.rating } : null;
  };
  road.duoDetail = (m) => {
    const f = road.friendOf(m.name), d = duo();
    if (!f) return null;
    return card(
      f.name, state(f)[0],
      h("div", { class: "rp-ratings" }, [1, 2, 3].map((mode) => h("div", null, h("small", null, `${mode}v${mode}`), h("img", { src: road.rankIconUrlForMmr(f.mmr[mode - 1], mode), alt: "" }), h("b", { class: "num" }, fmtNum(f.mmr[mode - 1])), h("span", null, rankLabelOfMmr(f.mmr[mode - 1], mode))))),
      road.kv(L("Serien zusammen", "Series together"), T(`${f.series}, davon ${f.wins} gewonnen`, `${f.series}, ${f.wins} won`)),
      road.kv(L("Tore und Vorlagen", "Goals and assists"), `${f.stats.goals} + ${f.stats.assists}`),
      road.kv(L("Rating", "Rating"), String(f.rating)),
      note(L("Dein Freund entscheidet für sich selbst: keine Abwerbung, keine simulierten Spiele. Freies Spiel in Rocket League zählt als Training.", "Your friend decides for themselves: nobody poaches them, no simulated games. Free play in Rocket League counts as training.")),
      h("div", { class: "rp-acts" },
        kit.button(L("Schreiben", "Message"), { small: true, kind: "gold", key: "rp/mate/dm", onClick: () => ctx.ui.select(road.TAB.duo) }),
        f.online && !f.inParty ? kit.button(f.invited ? L("Eingeladen", "Invited") : L("In die Party holen", "Bring into the party"), { small: true, disabled: f.invited, key: "rp/mate/party", onClick: () => invite(f) }) : null,
        road.board().club || d.locked ? null : kit.button(L("Aus dem Team nehmen", "Remove from the team"), { small: true, kind: "danger", key: "rp/mate/remove", onClick: async () => { if (await kit.confirm({ title: T(`${f.name} aus dem Team nehmen?`, `Remove ${f.name} from the team?`), text: T("Ihr bleibt verbunden. Hier auf der Seite kannst du deinen Freund jederzeit zurückholen.", "You stay linked. You can bring your friend back from the Together page at any time."), yes: T("Entfernen", "Remove"), danger: true })) await act("discord", { type: "removeStack", name: f.name }); } }))
    );
  };

  // ------------------------------------------------------------------ what comes in

  const shownHere = () => {
    const now = ctx.ui.activeTab?.();
    return (now?.id || now) === road.TAB.duo;
  };
  const reload = () => road.loadView().then(refresh);
  const tell = (title, text, action, kind) => ctx.ui.notify?.({ kicker: L("Road to Pro", "Road to Pro"), icon: ctx.icon("users", 16), title, text, action, kind, timeout: 15000 });
  ctx.on("duo", reload);
  ctx.on("duoAsk", (a) => {
    if (a) tell((ASK[a.what] || ASK.cup)(a), "", { label: YES[a.what] || YES.cup, run: () => answer(a, true) });
    reload();
  });
  ctx.on("duoChat", (m) => {
    if (m && !shownHere()) tell(m.name, m.text, { label: L("Antworten", "Reply"), run: () => road.go({ tab: "duo", view: "chat" }) });
    reload();
  });
  ctx.on("duoVote", reload);
  ctx.on("duoRecap", (m) =>
    road.loadView().then(() => {
      refresh();
      const x = duo()?.recaps.find((y) => y.id === m?.id);
      if (x) road.duoRecap(x);
    })
  );

  // the menu inside Rocket League draws all of this with its own blocks (ingame/ui/p-road.js): the words and the steps
  road.duo = {
    state, seat, votesOf, stageOf, mainAction, invite, bring, makeRoom,
    askText: (a) => (ASK[a.what] || ASK.cup)(a),
    yesText: (a) => YES[a.what] || YES.cup,
    momentText: (m) => (MOMENT[m.kind] || (() => ["", ""]))(m),
    say: (text) => act("duo", { type: "say", text }),
    read: () => ctx.invoke("duo", { type: "read" }).catch(() => {}),
  };
};
