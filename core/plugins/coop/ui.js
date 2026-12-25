"use strict";

/**
 * Co-op in the window: the first tab of the Social panel (hold △ / Tab).
 *  - host (a career open): "Mitspieler einladen" makes a code (a card with the code and Copy), the invited friends with
 *    an online dot; a code not used yet can be shown again or taken back
 *  - friend: "Code eingeben" (once), then the hosts with their career and online dot
 * The look is the Social panel's own (its sx- styles), plus a few coop- ones (never cp-: the car presets' classes are cp-, and plugin styles reach every page).
 */
module.exports = function activate(ctx) {
  const ui = ctx.ui;
  const { h } = ctx.dom;
  const icon = (n, s) => (ctx.icon ? ctx.icon(n, s || 16) : null);
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t(L(de, en), vars);
  const TAB = "coop.side";

  ui.addStyle(`
    .coop-input { width: 100%; box-sizing: border-box; height: 46px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--rlc-line-2);
      background: rgba(0,0,0,.25); color: var(--rlc-text); font: 600 15px var(--rlc-font-num); letter-spacing: .06em; text-transform: uppercase; }
    .coop-input:focus { outline: none; border-color: var(--rlc-gold); }
    .coop-select { margin-top: 6px; max-width: 100%; height: 30px; padding: 0 8px; border-radius: 9px; border: 1px solid var(--rlc-line-2);
      background: rgba(0,0,0,.28); color: var(--rlc-text); font: inherit; font-size: 12.5px; }
    .coop-select:focus { outline: none; border-color: var(--rlc-gold); }
    /* the party behind your own picture (the menu button): smaller, a little to the side, your picture on top */
    .coop-faces { position: relative; z-index: 0; display: flex; flex-direction: row-reverse; align-items: center; margin-right: -34px; padding: 0; cursor: pointer; background: none; border: 0; }
    .coop-faces:focus-visible { outline: 2px solid var(--rlc-gold); outline-offset: 3px; border-radius: 999px; }
    .coop-faces:hover .coop-face { transform: translateX(-3px); }
    .coop-face { position: relative; width: 34px; height: 34px; border-radius: 50%; margin-left: -14px; display: grid; place-items: center; transition: transform .15s ease;
      background: var(--rlc-surface-3) center / cover no-repeat; color: var(--rlc-text); font-size: 11.5px; font-weight: 800; letter-spacing: .03em;
      border: 2px solid #0b0d11; box-shadow: 0 0 0 2px rgba(255,255,255,.14); }
    .coop-face:last-child { margin-left: 0; }
    .coop-face.r-ready { box-shadow: 0 0 0 2px var(--rlc-ok); }
    .coop-face.r-training { box-shadow: 0 0 0 2px #4aa8ff; }
    .coop-face.r-match { box-shadow: 0 0 0 2px #ff5a5a; }
    .coop-face.r-away { box-shadow: 0 0 0 2px var(--rlc-gold); }
    .coop-face.off { filter: grayscale(1) brightness(.6); }
    .coop-face i { position: absolute; right: -1px; bottom: 0; width: 10px; height: 10px; border-radius: 50%; border: 2px solid #0b0d11; background: rgba(255,255,255,.3); }
    .coop-face.r-ready i { background: var(--rlc-ok); }
    .coop-face.r-training i { background: #4aa8ff; }
    .coop-face.r-match i { background: #ff5a5a; }
    .coop-face.r-away i { background: var(--rlc-gold); }
    .coop-me-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    /* a friend's stream: LIVE, its title, a line for its chat */
    .coop-mate { display: flex; flex-direction: column; }
    .coop-live { display: flex; flex-direction: column; gap: 6px; margin: 2px 12px 8px 58px; padding: 10px 12px; border-radius: 12px; background: rgba(229,72,77,.08); border: 1px solid rgba(229,72,77,.25); }
    .coop-live-t { font-size: 12.5px; color: var(--rlc-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .coop-live-t i { font-style: normal; font-weight: 800; font-size: 11px; letter-spacing: .06em; padding: 2px 6px; border-radius: 5px; background: #e5484d; color: #fff; }
    .coop-live-t small { color: var(--rlc-text-dim); }
    .coop-live-row { display: flex; gap: 6px; align-items: center; }
    .coop-live-in { flex: 1; min-width: 0; height: 30px; font: inherit; font-size: 13px; letter-spacing: 0; text-transform: none; padding: 0 10px; }
    /* the region's season standings on the friend's path card */
    .coop-table { display: grid; gap: 2px; margin-top: 4px; font-size: 12.5px; }
    .coop-table-row { display: grid; grid-template-columns: 26px 1fr auto; gap: 8px; align-items: center; padding: 4px 8px; border-radius: 8px; background: rgba(255,255,255,.03); color: var(--rlc-text-dim); }
    .coop-table-row b { font-family: var(--rlc-font-num); font-weight: 700; color: var(--rlc-text-faint); }
    .coop-table-row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .coop-table-row em { font-style: normal; font-family: var(--rlc-font-num); font-weight: 700; }
    .coop-table-row.you { background: rgba(229,180,83,.16); color: var(--rlc-text); }
    .coop-table-row.you b, .coop-table-row.you em { color: var(--rlc-gold-2); }
    .coop-table-row.host:not(.you) { box-shadow: inset 2px 0 0 #4aa8ff; color: var(--rlc-text); }
    .coop-table-gap { height: 6px; }
    .coop-code { display: block; padding: 12px 14px; border-radius: 12px; background: rgba(0,0,0,.3); border: 1px dashed rgba(229,180,83,.5);
      color: var(--rlc-gold-2); font: 700 15px var(--rlc-font-num); letter-spacing: .06em; text-align: center; word-break: break-all; user-select: text; }
    .coop-dot { width: 10px; height: 10px; border-radius: 50%; background: rgba(255,255,255,.18); flex: none; }
    .coop-dot.on { background: var(--rlc-ok); box-shadow: 0 0 8px rgba(79,200,131,.6); }
    .coop-state { color: var(--rlc-text-faint); font-size: 12px; }
    .coop-err { color: var(--rlc-bad); font-size: 12.5px; }
    .coop-steps { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
    .coop-step { display: flex; align-items: center; gap: 9px; color: var(--rlc-text-faint); font-size: 12.5px; }
    .coop-step i { width: 9px; height: 9px; border-radius: 50%; border: 2px solid currentColor; flex: none; }
    .coop-step.done { color: var(--rlc-text-dim); }
    .coop-step.done i { background: var(--rlc-ok); border-color: var(--rlc-ok); }
    .coop-step.now { color: var(--rlc-text); font-weight: 600; }
    .coop-step.now i { border-color: var(--rlc-gold); }
    .coop-big { font: 800 28px var(--rlc-font-num); letter-spacing: .02em; }
    .coop-big.win { color: var(--rlc-ok); }
    .coop-big.loss { color: var(--rlc-bad); }
    .coop-mmr { font: 700 15px var(--rlc-font-num); }
  `);

  const MODE = { 2: "2v2", 3: "3v3" };
  const PHASE = {
    idle: L("Warte, bis {host} die Suche startet.", "Waiting for {host} to start the search."),
    searching: L("{host} sucht Gegner …", "{host} is looking for opponents …"),
    found: L("Match gefunden. Gleich geht es los.", "Match found. It starts in a moment."),
    starting: L("Das Match startet …", "The match is starting …"),
    playing: L("Ihr spielt in Rocket League.", "You are playing in Rocket League."),
    result: L("Das Spiel ist vorbei. Warte auf das nächste.", "The game is over. Waiting for the next one."),
  };
  const GAME = {
    off: L("Rocket League ist zu", "Rocket League is closed"),
    starting: L("Rocket League startet …", "Rocket League is starting …"),
    ready: L("Rocket League bereit", "Rocket League ready"),
    busy: L("Rocket League ist noch in einem Spiel: geh ins Hauptmenü", "Rocket League is still in a game: go to the main menu"),
    failed: L("Rocket League ging nicht auf", "Rocket League did not open"),
    normal: L("Rocket League läuft ohne BoostHub-Plugin: schliessen und über den Hub öffnen", "Rocket League runs without BoostHub's plugin: close it and open it from the hub"),
  };
  const GAME_WHY = {
    normal: L("Es läuft im normalen Modus (mit Anti-Cheat). Schliess Rocket League, dann «Nochmals».", "It runs in normal mode (with anti-cheat). Close Rocket League, then \"Try again\"."),
    plugin: L("Das BoostHub-Plugin in BakkesMod antwortet nicht. Ist BakkesMod installiert?", "The BoostHub plugin in BakkesMod does not answer. Is BakkesMod installed?"),
    anticheat: L("Easy Anti-Cheat läuft noch. Schliess Rocket League ganz, dann «Nochmals».", "Easy Anti-Cheat is still running. Close Rocket League fully, then \"Try again\"."),
    open: L("Rocket League liess sich nicht öffnen.", "Rocket League could not be opened."),
  };
  const STEPS = [
    ["game", L("Der Host startet Rocket League", "The host starts Rocket League")],
    ["lobby", L("Lobby geht auf", "The lobby opens")],
    ["joining", L("Du trittst bei", "You are joining")],
    ["bots", L("Die Bots kommen", "The bots are coming")],
    ["kickoff", L("Anstoss", "Kickoff")],
  ];
  const JOIN_WHY = {
    port: L("Der Port 7777 auf deinem PC ist belegt.", "Port 7777 on your PC is taken."),
    plugin: L("Das BoostHub-Plugin antwortet nicht.", "The BoostHub plugin does not answer."),
    join: L("Keine Antwort vom Spiel des Hosts.", "No answer from the host's game."),
    closed: L("Dein Rocket League wurde geschlossen oder ist abgestürzt.", "Your Rocket League was closed or crashed."),
  };

  let v = null;
  let menuDlg = null; // the Co-op dialog of the main menu (no career open: no frame, no side panel)
  let shownCode = null; // { id, code } the card open right now
  let codeInput = "";
  let nameInput = null;
  let error = "";
  let busy = false;

  const ERR = {
    empty: L("Bitte den Code eingeben.", "Please enter the code."),
    chars: L("Das ist kein BoostHub-Code.", "That is not a BoostHub code."),
    length: L("Der Code ist zu kurz oder zu lang.", "The code is too short or too long."),
    version: L("Dieser Code ist von einer anderen BoostHub-Version.", "This code is from another BoostHub version."),
    typo: L("Da stimmt ein Zeichen nicht. Am besten kopieren und einfügen.", "One character is wrong. Best copy and paste it."),
    own: L("Das ist dein eigener Code: schick ihn deinem Freund.", "That is your own code: send it to your friend."),
    full: L("Höchstens 20 Freunde pro Karriere.", "At most 20 friends per career."),
    career: L("Lade zuerst eine Karriere.", "Load a career first."),
  };

  function load(api) {
    ctx.invoke("view").then(
      (r) => {
        const before = JSON.stringify(headerParty());
        v = r;
        if (ctx.coopRoad) ctx.coopRoad.update(r);
        if (api) api.refresh();
        else if (ui.sideOpen && ui.sideTab === TAB) ui.refreshSide();
        else if (menuDlg) menuDlg.update();
        if (JSON.stringify(headerParty()) !== before && ui.update) ui.update();
      },
      () => {}
    );
  }

  const dot = (on) => h("span", { class: ["coop-dot", on && "on"] });
  const initials = (n) =>
    String(n || "?")
      .replace(/[^\p{L}\p{N} ]/gu, "")
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?";
  const face = (name) => h("span", { class: "sx-face", style: { width: "40px", height: "40px", fontSize: "14px" } }, initials(name));

  // ---- the party's calendar and training (career-life.js)
  const READY = {
    ready: L("Bereit", "Ready"),
    training: L("Trainiert (Freies Spiel)", "Training (free play)"),
    match: L("Spielt gerade", "In a match"),
    away: L("Noch nicht bereit", "Not ready yet"),
    off: L("Offline", "Offline"),
  };

  // ---- the party in the header, beside your own picture (top right): their pictures, a ring for what they do
  /** the party as the header shows it: [{ name, face, ready, online }] (host: the friends; friend: the host and mates) */
  function headerParty() {
    if (!v) return [];
    if (v.party) {
      const hostMate = (v.mates || []).find((m) => m.theirParty);
      return (v.party.mates || [])
        .filter((m) => !m.you)
        .map((m) => ({ name: m.name, face: m.host && hostMate ? hostMate.face : null, ready: m.host ? "ready" : m.ready || "ready", online: true }));
    }
    return (v.mates || []).filter((m) => m.inParty).map((m) => ({ name: m.name, face: m.face, ready: m.online ? m.ready || "ready" : "off", online: !!m.online }));
  }
  ui.addHeaderItem({
    id: "coop.party",
    order: 25,
    // no line before it: the faces sit behind your own picture (the menu button), right after this
    render: () => {
      const list = headerParty().slice(0, 3);
      if (!list.length) return null;
      const tip = list.map((m) => `${m.name || "?"} · ${ctx.t(READY[m.ready] || READY.ready)}`).join("\n");
      return h(
        "button",
        { class: "coop-faces", "data-focus-key": "coop/faces", title: `${t("Deine Party", "Your party")}\n${tip}`, onclick: () => openTab() },
        // the first right behind your picture, each next one behind that (like cards in a hand)
        list.map((m, i) =>
          h("span", { class: ["coop-face", "r-" + (m.ready || "ready"), !m.online && "off"], style: { zIndex: String(list.length - i), ...(m.face ? { backgroundImage: `url("${m.face}")` } : {}) } }, m.face ? null : initials(m.name), h("i"))
        )
      );
    },
  });

  // ---- our own picture for the friends' headers: the career's profile picture, made 64 px, sent when it changed
  let faceFrom = "";
  function ownFace() {
    let src = null;
    try {
      const S = ctx.game.has("S") ? ctx.game.get("S") : null;
      const c = S && S.career;
      src = c && c.profile && typeof c.profile.avatar === "string" ? c.profile.avatar : null;
    } catch (e) {
      src = null;
    }
    if (!src || !/^data:image\//.test(src)) return;
    const key = `${src.length}:${src.slice(-40)}`;
    if (key === faceFrom) return;
    faceFrom = key;
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 64;
        const g = c.getContext("2d");
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 64, 64);
        ctx.invoke("setFace", { img: c.toDataURL("image/jpeg", 0.78) }).catch(() => {});
      } catch (e) {
        faceFrom = "";
      }
    };
    img.onerror = () => (faceFrom = "");
    img.src = src;
  }
  setInterval(() => ownFace(), 30000);
  setTimeout(() => ownFace(), 4000);

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      ui.toast(t("Code kopiert", "Code copied"), "ok");
    } catch (e) {
      ui.toast(t("Kopieren ging nicht: markiere den Code", "Copying failed: select the code"), "error");
    }
  }

  function draw(el, api) {
    if (!v) {
      el.append(h("div", { class: "sx-empty" }, t("Lädt …", "Loading …")));
      load(api);
      return;
    }
    const box = h("div", { class: "sx" });

    // ---- ranked together (friend): invites, the party, the last result
    for (const inv of v.invites || []) box.append(inviteCard(inv, api));
    if (v.party) box.append(partyCard(v.party, api));
    if (v.result) box.append(resultCard(v.result, api));

    // ---- Road to Pro together: the way to the road of a friend's career
    if (ctx.coopRoad) for (const x of v.mates || []) if (x.road) box.append(ctx.coopRoad.card(x));

    // ---- the host side: invite (only with a career open)
    if (v.inCareer) {
      if (shownCode) {
        box.append(
          h(
            "div",
            { class: "sx-card hot" },
            h("span", { class: "sx-kicker" }, t("Einladung", "Invite")),
            h("b", null, t("Ein Code für alle: schick ihn deinen Freunden", "One code for everybody: send it to your friends")),
            h("span", { class: "coop-code" }, shownCode.code),
            h(
              "div",
              { class: "sx-btns" },
              h("button", { class: "sx-btn gold", "data-focus-key": "coop/copy", "data-focus-default": "", onclick: () => copy(shownCode.code) }, icon("check"), t("Kopieren", "Copy")),
              h("button", { class: "sx-btn", "data-focus-key": "coop/done", onclick: () => ((shownCode = null), api.refresh()) }, t("Fertig", "Done"))
            ),
            h("span", { class: "sx-tip" }, t("Dein Freund gibt den Code einmal im eigenen Hub ein (Social → Co-op). Ab dann seht ihr euch, wenn ihr online seid, und jeder kann den anderen in seine Party holen, egal wer den Code gemacht hat. Der Code gilt für alle, bis zu 100 Leute in einer Karriere.", "Your friend enters it once in their hub (Social → Co-op). From then on you see each other when you are online, and either of you can bring the other into a party, whoever made the code. The code works for everybody, up to 100 people in one career."))
          )
        );
      } else {
        box.append(
          h(
            "button",
            {
              class: "sx-btn wide gold",
              "data-focus-key": "coop/invite",
              "data-focus-default": "",
              disabled: busy || null,
              onclick: async () => {
                busy = true;
                const r = await ctx.invoke("careerCode").catch(() => null);
                busy = false;
                if (r && r.ok) {
                  shownCode = { id: r.id, code: r.code };
                  copy(r.code);
                } else ui.toast(t(ERR[(r && r.error) || "career"].de, ERR[(r && r.error) || "career"].en), "error");
                load(api);
              },
            },
            icon("globe"),
            t("Mitspieler einladen", "Invite a player")
          )
        );
      }
      // the party: who plays the career's matches with you now (anyone you are paired with, whoever made the code)
      const mates = v.mates || [];
      const inParty = mates.filter((x) => x.inParty);
      // a friend of the party at another club is not in your matches (the tab said you play together all the same)
      const mine = (v.clubs || []).find((c) => c.mine);
      const apart = (x) => !!(mine && x.club && !x.club.mine && v.hostParty && v.hostParty.together);
      if (mates.some((x) => x.name)) {
        box.append(h("div", { class: "sx-sec" }, t("Deine Party", "Your party"), h("i", null, `${inParty.length + 1}/${((v.hostParty && v.hostParty.max) || 2) + 1}`)));
        box.append(
          h(
            "div",
            { class: "sx-list" },
            h("div", { class: "sx-row" }, face(t("Du", "You")), h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, t("Du", "You")), h("small", null, "Host")), h("span", { class: "sx-sub" }, ctx.t(PHASE_HOST[(v.hostParty && v.hostParty.phase) || "idle"] || PHASE_HOST.idle))), h("span", { class: "sx-right" }, dot(true))),
            inParty.map((x) => h("div", { class: "sx-row" }, face(x.name), h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, x.name || "?")), h("span", { class: "sx-sub" }, ctx.t(GAME[x.game] || GAME.off)), apart(x) ? h("span", { class: "sx-sub" }, t("Spielt hier für {club}: nur dabei, wenn ihr gegeneinander spielt", "Plays for {club} here: only in it when you meet as rivals", { club: x.club.name })) : null), h("span", { class: "sx-right" }, apart(x) ? h("button", { class: "sx-btn gold", "data-focus-key": `coop/bring/${x.id}`, onclick: () => setClub(x, mine.id, api) }, t("In meinen Club", "To my club")) : null, dot(x.online), h("button", { class: "sx-btn", "data-focus-key": `coop/kick/${x.id}`, onclick: async () => (await ctx.invoke("partyRemove", { id: x.id }).catch(() => null), load(api)) }, t("Raus", "Out"))))),
            inParty.length ? null : h("span", { class: "sx-tip" }, t("Hol Freunde in die Party: unten bei «Freunde». Wer in der Party ist, spielt deine Karriere-Spiele mit.", "Bring friends into the party below, under \"Friends\". Who is in the party plays your career's matches with you.")),
            // the career's matches together (career-play.js): what happens at the next one
            inParty.length && v.hostParty
              ? h(
                  "span",
                  { class: "sx-tip" },
                  !v.hostParty.careerMatch && v.hostParty.together && !inParty.some((x) => !x.club || x.club.mine)
                    ? t("Niemand aus der Party spielt für deinen Club: deine Karrierespiele laufen ohne sie.", "Nobody of the party plays for your club: your career's matches go without them.")
                    : v.hostParty.careerMatch
                    ? t("Ein Karrierespiel läuft gerade zusammen.", "A career match is being played together now.")
                    : v.hostParty.together
                      ? t(
                          "Karrierespiele spielt ihr zusammen: {names} stehen in deiner Aufstellung. Beim Spielstart öffnet sich ihr Rocket League; wer nach drei Minuten nicht bereit ist, spielt dieses Spiel als Bot.",
                          "You play the career's matches together: {names} stand in your line-up. At the start their Rocket League opens; whoever is not ready after three minutes plays that game as a bot.",
                          { names: inParty.filter((x) => !x.club || x.club.mine).map((x) => x.name || "?").join(", ") }
                        )
                      : t("Karrierespiele zusammen sind aus (Einstellungen → Co-op).", "Career matches together are off (Settings → Co-op).")
                )
              : null
          )
        );
      }
    }

    // ---- everyone you are paired with: one list, both ways (who made the code does not matter)
    const mates = v.mates || [];
    if (mates.length) {
      box.append(h("div", { class: "sx-sec" }, t("Freunde", "Friends"), h("i", null, `${mates.length}`)));
      box.append(h("div", { class: "sx-list" }, mates.map((x) => mateRow(x, api))));
    }
    for (const x of mates) if (x.path && !x.road) box.append(pathCard(x));

    // your name in a friend's career: without a career of your own, pick one before (or after) entering a code
    if (!v.inCareer) {
      box.append(h("div", { class: "sx-sec" }, t("Dein Name bei Freunden", "Your name with friends")));
      const nameIn = h("input", { class: "coop-input", style: { textTransform: "none", letterSpacing: "0" }, "data-focus-key": "coop/name", placeholder: t("Spielername", "Player name"), value: nameInput == null ? v.myName || "" : nameInput, maxlength: "24", oninput: (e) => (nameInput = e.target.value) });
      box.append(
        nameIn,
        h(
          "button",
          {
            class: "sx-btn wide",
            "data-focus-key": "coop/setname",
            onclick: async () => {
              const r = await ctx.invoke("setName", { name: nameIn.value }).catch(() => null);
              if (r && r.ok) {
                nameInput = null;
                ui.toast(t("Gespeichert: so heisst dein Spieler in der Karriere deines Freundes.", "Saved: that is your player's name in your friend's career."), "ok");
              } else ui.toast(t("Mindestens 2 Zeichen.", "At least 2 characters."), "error");
              load(api);
            },
          },
          t("Namen speichern", "Save the name")
        )
      );
      if (!v.myName) box.append(h("span", { class: "sx-tip" }, t("Ohne Namen kann dich der Host nicht in seine Karriere holen.", "Without a name the host cannot bring you into their career.")));
    }
    box.append(h("div", { class: "sx-sec" }, t("Code von einem Freund", "A friend's code")));
    const input = h("input", {
      class: "coop-input",
      "data-focus-key": "coop/code",
      placeholder: "BH-XXXX-XXXX-…",
      value: codeInput,
      spellcheck: "false",
      oninput: (e) => {
        codeInput = e.target.value;
        error = "";
      },
    });
    box.append(
      input,
      h(
        "button",
        {
          class: "sx-btn wide",
          "data-focus-key": "coop/redeem",
          disabled: busy || null,
          onclick: async () => {
            busy = true;
            const r = await ctx.invoke("redeem", { code: codeInput }).catch(() => null);
            busy = false;
            if (r && r.ok) {
              codeInput = "";
              error = "";
              ui.toast(r.already ? t("Den hast du schon", "You have that one already") : t("Verbunden. Sobald der Host online ist, seht ihr euch.", "Linked. You see each other once the host is online."), "ok");
            } else error = ctx.t(ERR[(r && r.error) || "chars"] || ERR.chars);
            load(api);
          },
        },
        t("Code eingeben", "Enter the code")
      ),
    );
    if (error) box.append(h("span", { class: "coop-err" }, error));
    // what goes where, said before anything goes (the network starts only with the first invite or code)
    if (!(v.mates || []).length)
      box.append(
        h(
          "span",
          { class: "sx-tip" },
          t(
            "So funktioniert es: Mit der ersten Einladung oder dem ersten Code geht dein Hub online. Er findet deine Freunde über öffentliche Nostr-Relays (sie sehen nur verschlüsselte Daten, keine Namen) und fragt STUN-Server (Google, Cloudflare) nach deiner öffentlichen Adresse. Das Spiel selbst läuft direkt von PC zu PC.",
            "How it works: with the first invite or code your hub goes online. It finds your friends over public Nostr relays (they see encrypted data only, no names) and asks STUN servers (Google, Cloudflare) for your public address. The game itself runs directly from PC to PC."
          )
        )
      );
    box.append(h("span", { class: "coop-state" }, v.relays ? t("Online-Dienst verbunden ({n})", "Online service connected ({n})", { n: v.relays }) : (v.mates || []).length ? t("Verbinde mit dem Online-Dienst …", "Connecting to the online service …") : ""));
    el.append(box);
  }

  const PHASE_HOST = {
    idle: L("Bereit", "Ready"),
    searching: L("Sucht Gegner …", "Looking for opponents …"),
    found: L("Match gefunden", "Match found"),
    starting: L("Das Match startet …", "The match is starting …"),
    playing: L("Im Spiel", "In a match"),
    result: L("Spiel vorbei", "Game over"),
  };
  const PARTY_ERR = {
    offline: L("Der Freund ist nicht online.", "Your friend is not online."),
    inParty: L("Schon in der Party.", "In the party already."),
    partyFull: L("Die Party ist voll: du und fünf Freunde, so viele wie in ein 3v3 passen.", "The party is full: you and five friends, as many as fit in a 3v3."),
    career: L("Lade zuerst eine Karriere.", "Load a career first."),
    stranger: L("Dieser Freund hat noch keinen Spieler in der Karriere.", "This friend has no player in the career yet."),
    theirParty: L("Du bist in der Party dieses Freundes. Verlass sie zuerst, dann geht die Einladung in deine.", "You are in their party. Leave it first, then you can bring them into yours."),
  };
  const fmtDate = (d) => (d ? d.slice(8, 10) + "." + d.slice(5, 7) + "." : "");

  /** one friend you are paired with (either way): who they are, what they do now, invite them, end it */
  /** a friend's stream: LIVE with its title, and a line for its chat (it shows there with your name) */
  const liveDraft = new Map(); // pairing id -> the line being written
  function liveBox(x) {
    const send = async (input) => {
      const text = String(input.value || "").trim();
      if (!text) return;
      const r = await ctx.invoke("liveChat", { id: x.id, text }).catch(() => null);
      if (r && r.ok) {
        input.value = "";
        liveDraft.delete(x.id);
        ui.toast(t("Im Chat von {name}.", "In {name}'s chat.", { name: x.name || "?" }), "ok");
      } else ui.toast(t("Der Stream ist vorbei oder {name} ist offline.", "The stream is over or {name} is offline.", { name: x.name || "?" }), "error");
    };
    const input = h("input", {
      class: "coop-input coop-live-in",
      "data-focus-key": `coop/live/${x.id}`,
      placeholder: t("In den Chat schreiben …", "Write in the chat …"),
      maxlength: "120",
      value: liveDraft.get(x.id) || "",
      oninput: (e) => liveDraft.set(x.id, e.target.value),
      onkeydown: (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          send(e.target);
        }
      },
    });
    return h(
      "span",
      { class: "coop-live" },
      h("span", { class: "coop-live-t" }, h("i", null, "LIVE"), ` ${x.live.title || ""}`, x.live.viewers ? h("small", null, ` · ${t("{n} Zuschauer", "{n} viewers", { n: x.live.viewers })}`) : null),
      h("span", { class: "coop-live-row" }, input, h("button", { class: "sx-btn gold", "data-focus-key": `coop/live/send/${x.id}`, onclick: () => send(input) }, t("Senden", "Send")))
    );
  }

  /** a friend's player to that club of the career (a full squad: who made room for them) */
  async function setClub(x, teamId, api) {
    const r = await ctx.invoke("friendClub", { id: x.id, teamId }).catch((e) => (/locked:/.test(String(e && e.message)) ? { ok: false, error: "busy" } : null));
    const who = { name: x.name || "?", club: (r && r.club) || "", out: (r && r.out) || "" };
    if (r && r.ok) ui.toast(who.out ? t("{name} spielt jetzt für {club}. {out} hat dafür Platz gemacht.", "{name} plays for {club} now. {out} made room.", who) : t("{name} spielt jetzt für {club}.", "{name} plays for {club} now.", who), "ok");
    else ui.toast(r && r.error === "busy" ? t("Nicht während eines Spiels oder einer Serie.", "Not during a match or a series.") : t("Das ging nicht.", "That did not work."), "error");
    load(api);
  }

  function mateRow(x, api) {
    const sub = x.code
      ? t("Code noch nicht eingegeben", "Code not entered yet")
      : !x.name
      ? t("Wartet, bis dein Freund online ist", "Waiting for your friend to come online")
      : x.online
      ? x.theirParty
        ? t("Online · du bist in dieser Party", "Online · you are in their party")
        : x.careerOpen
        ? x.you
          ? t("Online · in dieser Karriere spielst du als {name}", "Online · in their career you play as {name}", { name: x.you.name })
          : t("Online · Karriere offen: {c}", "Online · career open: {c}", { c: x.career || "?" })
        : x.linked
        ? t("Online · verbunden", "Online · linked")
        : t("Online", "Online")
      : t("Offline", "Offline");
    const canInvite = v.inCareer && !x.code && x.name && x.online && !x.inParty && !x.theirParty;
    // the friend's club in this career: with you, or another club (then you meet as rivals)
    const clubPick =
      v.inCareer && x.club && Array.isArray(v.clubs) && v.clubs.length > 1
        ? h(
            "select",
            {
              class: "coop-select",
              "data-focus-key": `coop/club/${x.id}`,
              title: t("Für welchen Club {name} spielt", "The club {name} plays for", { name: x.name || "?" }),
              onchange: (ev) => setClub(x, Number(ev.target.value), api),
            },
            v.clubs.map((c) => h("option", { value: String(c.id), selected: c.id === x.club.id || null }, c.mine ? t("{club} (mit dir)", "{club} (with you)", { club: c.name }) : c.name))
          )
        : null;
    const row = h(
      "div",
      { class: "sx-row" },
      face(x.name),
      h(
        "span",
        { class: "sx-main" },
        h("span", { class: "sx-name" }, h("b", null, x.name || t("Wartet auf den Code", "Waiting for the code")), x.codeCareer && x.code ? h("small", null, x.codeCareer) : null),
        h("span", { class: "sx-sub" }, sub),
        x.club && !x.club.mine ? h("span", { class: "sx-sub" }, t("Spielt für {club}: ihr trefft euch als Gegner", "Plays for {club}: you meet as rivals", { club: x.club.name })) : null,
        clubPick
      ),
      h(
        "span",
        { class: "sx-right" },
        x.code ? h("button", { class: "sx-btn", "data-focus-key": `coop/show/${x.id}`, onclick: () => ((shownCode = { id: x.id, code: x.code }), api.refresh()) }, t("Code", "Code")) : dot(x.online),
        canInvite
          ? h(
              "button",
              {
                class: "sx-btn gold",
                "data-focus-key": `coop/party/${x.id}`,
                disabled: x.invited || null,
                onclick: async () => {
                  const r = await ctx.invoke("partyInvite", { id: x.id }).catch(() => null);
                  if (!r || !r.ok) ui.toast(ctx.t(PARTY_ERR[(r && r.error) || "offline"] || PARTY_ERR.offline), "error");
                  else ui.toast(t("Einladung an {name} geschickt.", "Invite sent to {name}.", { name: x.name || "?" }), "ok");
                  load(api);
                },
              },
              x.invited ? t("Eingeladen", "Invited") : t("Party", "Party")
            )
          : null,
        h(
          "button",
          {
            class: "sx-btn bad",
            "data-focus-key": `coop/end/${x.id}`,
            title: t("Co-op beenden", "End co-op"),
            onclick: async () => {
              const ok = await ctx.ui.kit.confirm({
                title: t("Co-op beenden?", "End co-op?"),
                text: x.name ? t("Ihr seid dann nicht mehr verbunden, bei beiden. Spieler in euren Karrieren bleiben als normale Spieler.", "You are no longer linked, on both sides. Players in your careers stay as ordinary players.") : t("Der Code gilt dann nicht mehr.", "The code stops working."),
                yes: L("Beenden", "End"),
                danger: true,
              });
              if (!ok) return;
              await ctx.invoke(x.mine ? "revoke" : "leave", { id: x.id }).catch(() => null);
              if (shownCode && shownCode.id === x.id) shownCode = null;
              load(api);
            },
          },
          icon("exit")
        )
      )
    );
    // their stream: under the row, the whole width (LIVE, its title, a line for its chat)
    return x.live && x.online ? h("div", { class: "coop-mate" }, row, liveBox(x)) : row;
  }

  /** the region's season standings of the friend's club (career:you's table): the top, then the friend's club and the
   *  host's when they are further down; the host's club marked blue at the edge */
  function standings(tb) {
    if (!tb || !Array.isArray(tb.rows) || !tb.rows.length) return null;
    const rows = [];
    let last = 0;
    for (const r of tb.rows) {
      if (last && r.pos > last + 1) rows.push(h("div", { class: "coop-table-gap" }));
      last = r.pos;
      const who = r.you ? ` (${t("dein Club", "your club")})` : r.host ? ` (${t("Host", "host")})` : "";
      rows.push(h("div", { class: ["coop-table-row", r.you ? "you" : "", r.host ? "host" : ""].filter(Boolean).join(" ") }, h("b", null, `${r.pos}.`), h("span", null, r.name + who), h("em", null, t("{p} Pkt.", "{p} pts", { p: r.pts }))));
    }
    return h(
      "div",
      { class: "coop-table-wrap" },
      h("span", { class: "sx-sub" }, t("Tabelle {r} · Platz {n}", "Standings {r} · place {n}", { r: tb.region || "", n: tb.place || "?" })),
      h("div", { class: "coop-table" }, rows)
    );
  }

  /** the friend: their own path in the host's career (career:you) */
  function pathCard(x) {
    const p = x.path;
    const me = p.player || {};
    const st = me.season || {};
    const tm = p.team || null;
    return h(
      "div",
      { class: "sx-card" },
      h("span", { class: "sx-kicker" }, t("Deine Laufbahn · Karriere von {host}", "Your path · {host}'s career", { host: x.name || (x.host && x.host.name) || "?" })),
      h("b", null, tm ? `${me.name} · ${tm.name}` : me.name),
      h("span", { class: "sx-sub" }, t("Rating {r} · Potenzial {p} · {a} Jahre · Form {f} · Moral {m}", "Rating {r} · potential {p} · age {a} · form {f} · morale {m}", { r: me.rating, p: me.potential, a: me.age, f: me.form > 0 ? "+" + me.form : me.form, m: me.morale })),
      h("span", { class: "sx-sub" }, t("Saison: {g} Spiele · {go} Tore · {as} Vorlagen · {sv} Paraden · {mvp} MVP", "Season: {g} games · {go} goals · {as} assists · {sv} saves · {mvp} MVP", { g: st.games || 0, go: st.goals || 0, as: st.assists || 0, sv: st.saves || 0, mvp: st.mvps || 0 })),
      me.wage ? h("span", { class: "sx-sub" }, t("Lohn {w} pro Woche · Vertrag {c} Saisons", "Wage {w} a week · contract {c} seasons", { w: ctx.ui.money ? ctx.ui.money(me.wage) : me.wage, c: me.contract })) : null,
      me.titles && me.titles.length ? h("span", { class: "sx-sub" }, t("Titel: {t}", "Titles: {t}", { t: me.titles.join(", ") })) : null,
      p.next ? h("span", { class: "sx-tip" }, t("Nächstes Spiel: {d} gegen {o}{e}", "Next match: {d} against {o}{e}", { d: fmtDate(p.next.date), o: p.next.opp, e: p.next.event ? ` · ${p.next.event}` : "" })) : null,
      p.last && p.last.length
        ? h("span", { class: "sx-sub" }, t("Zuletzt: {l}", "Last: {l}", { l: p.last.map((r) => (r.score ? `${r.won ? t("S", "W") : t("N", "L")} ${r.score[0]}:${r.score[1]} ${r.opp}` : r.opp)).join(" · ") }))
        : null,
      tm && tm.mates && tm.mates.length
        ? h("span", { class: "sx-sub" }, t("Team: {m}", "Team: {m}", { m: tm.mates.map((m) => `${m.name}${m.you ? " (" + t("du", "you") + ")" : m.human ? " ★" : ""} ${m.rating}`).join(", ") }))
        : null,
      standings(p.table),
      h("span", { class: "coop-state" }, x.online ? t("Stand von heute ({d})", "As of today ({d})", { d: fmtDate(p.date) }) : t("Stand vom {d}: der Host ist offline", "As of {d}: the host is offline", { d: fmtDate(p.date) }))
    );
  }

  function inviteCard(inv, api) {
    const answer = async (yes) => {
      busy = true;
      await ctx.invoke("answer", { id: inv.id, yes }).catch(() => null);
      busy = false;
      if (yes) ui.toast(t("Du bist in der Party. Rocket League wird vorbereitet.", "You are in the party. Getting Rocket League ready."), "ok");
      load(api);
    };
    return h(
      "div",
      { class: "sx-card hot" },
      inv.kind === "career"
        ? h("span", { class: "sx-kicker" }, t("Einladung · Karriere", "Invite · Career"))
        : h("span", { class: "sx-kicker" }, t("Einladung · Ranked {m}", "Invite · Ranked {m}", { m: MODE[inv.mode] || "2v2" })),
      inv.kind === "career"
        ? h("b", null, t("{host} will mit dir die Karriere spielen", "{host} wants to play the career with you", { host: inv.host || "?" }))
        : h("b", null, t("{host} will mit dir Ranked spielen", "{host} wants to play ranked with you", { host: inv.host || "?" })),
      inv.career ? h("span", { class: "sx-tip" }, inv.career) : null,
      h(
        "div",
        { class: "sx-btns" },
        h("button", { class: "sx-btn gold", "data-focus-key": `coop/join/${inv.id}`, "data-focus-default": "", disabled: busy || null, onclick: () => answer(true) }, icon("check"), t("Beitreten", "Join")),
        h("button", { class: "sx-btn", "data-focus-key": `coop/decline/${inv.id}`, disabled: busy || null, onclick: () => answer(false) }, t("Ablehnen", "Decline"))
      )
    );
  }

  function partyCard(p, api) {
    const g = p.game || { state: "off", why: "" };
    const m = p.match;
    const at = m ? STEPS.findIndex(([k]) => k === m.stage) : -1;
    const stepNow = m && m.stage === "joined" ? STEPS.length - 2 : at;
    return h(
      "div",
      { class: "sx-card" },
      p.kind === "career" ? h("span", { class: "sx-kicker" }, t("Party · Karriere von {host}", "Party · {host}'s career", { host: p.host || "?" })) : h("span", { class: "sx-kicker" }, t("Party · Ranked {m}", "Party · Ranked {m}", { m: MODE[p.mode] || "2v2" })),
      h("b", null, t("Mit {host}", "With {host}", { host: p.host || "?" })),
      p.mates.length
        ? h(
            "div",
            { class: "sx-list" },
            p.mates.map((x) => h("div", { class: "sx-row" }, face(x.name), h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, x.name || "?"), x.host ? h("small", null, "Host") : x.you ? h("small", null, t("Du", "You")) : null), h("span", { class: "sx-sub" }, ctx.t(GAME[x.game] || GAME.off))), h("span", { class: "sx-right" }, dot(x.game === "ready"))))
          )
        : null,
      // our own game's line only when the list does not show it already
      !p.mates.some((x) => x.you) ? h("span", { class: "sx-sub" }, dot(g.state === "ready"), " ", ctx.t(GAME[g.state] || GAME.off)) : null,
      g.state === "failed" && GAME_WHY[g.why] ? h("span", { class: "coop-err" }, ctx.t(GAME_WHY[g.why])) : null,
      // a career party: the calendar waits for us; our training counts for our player there
      p.kind === "career" && v && v.me
        ? h(
            "div",
            { class: "coop-me-line" },
            h("span", { class: "sx-sub" }, t("Für den Kalender: {s}", "For the calendar: {s}", { s: ctx.t(READY[v.me.ready] || READY.ready) })),
            h(
              "button",
              {
                class: "sx-btn",
                "data-focus-key": "coop/ready",
                onclick: async () => {
                  await ctx.invoke("setReady", { ready: !!v.me.away }).catch(() => null);
                  load(api);
                },
              },
              v.me.away ? t("Bereit", "Ready") : t("Noch nicht bereit", "Not ready yet")
            )
          )
        : null,
      p.kind === "career"
        ? h(
            "span",
            { class: "sx-tip" },
            v && v.me && v.me.train
              ? t("Training heute: {x} / {c} XP für deinen Spieler{r}", "Training today: {x} / {c} XP for your player{r}", { x: v.me.train.day, c: v.me.train.cap, r: v.me.train.up ? t(" · jetzt Rating {n}", " · now rated {n}", { n: v.me.train.rating }) : "" })
              : t("Freies Spiel in deinem Rocket League zählt als Training für deinen Spieler in dieser Karriere (Blöcke von 5 Minuten mit dem Ball, mit Tageslimit).", "Free play in your Rocket League counts as training for your player in this career (5-minute blocks with the ball, with a daily limit).")
          )
        : null,
      m && !m.why
        ? h(
            "div",
            { class: "coop-steps" },
            STEPS.map(([, label], i) => h("div", { class: ["coop-step", i < stepNow ? "done" : i === stepNow ? "now" : ""] }, h("i"), ctx.t(label)))
          )
        : h("span", { class: "sx-tip" }, ctx.t(PHASE[p.phase] || PHASE.idle, { host: p.host || "Host" })),
      m && m.why ? h("span", { class: "coop-err" }, ctx.t(JOIN_WHY[m.why] || JOIN_WHY.join)) : null,
      h(
        "div",
        { class: "sx-btns" },
        g.state === "failed" || g.state === "off"
          ? h("button", { class: "sx-btn gold", "data-focus-key": "coop/game", onclick: async () => (await ctx.invoke("gameRetry").catch(() => null), load(api)) }, t(g.state === "off" ? "Rocket League starten" : "Nochmals", g.state === "off" ? "Start Rocket League" : "Try again"))
          : null,
        h(
          "button",
          {
            class: "sx-btn bad",
            "data-focus-key": "coop/party/leave",
            onclick: async () => {
              await ctx.invoke("partyLeave").catch(() => null);
              load(api);
            },
          },
          icon("exit"),
          t("Party verlassen", "Leave the party")
        )
      )
    );
  }

  /** "Serie 2:1 (Best of 5)" / "Serie gewonnen 3:1" */
  function seriesText(x) {
    if (x.over) return x.us > x.them ? t("Serie gewonnen {a}:{b}", "Series won {a}:{b}", { a: x.us, b: x.them }) : t("Serie verloren {a}:{b}", "Series lost {a}:{b}", { a: x.us, b: x.them });
    return t("Serie {a}:{b} (Best of {n})", "Series {a}:{b} (best of {n})", { a: x.us, b: x.them, n: x.bestOf });
  }

  function resultCard(r, api) {
    const mmr = r.mmr;
    const me = (r.lines || []).find((l) => l.you);
    return h(
      "div",
      { class: "sx-card" },
      h(
        "span",
        { class: "sx-kicker" },
        r.kind === "career"
          ? t("Karriere mit {host}", "Career with {host}", { host: r.host || "?" }) + (r.label ? ` · ${r.label}` : "")
          : t("Ranked {m} mit {host}", "Ranked {m} with {host}", { m: MODE[r.mode] || "2v2", host: r.host || "?" })
      ),
      h("span", { class: ["coop-big", r.won ? "win" : "loss"] }, `${r.won ? t("Sieg", "Win") : t("Niederlage", "Loss")} ${r.score[0]}:${r.score[1]}${r.ot ? " OT" : ""}`),
      mmr ? h("span", { class: "coop-mmr" }, `${mmr.before} → ${mmr.after} MMR (${mmr.delta >= 0 ? "+" : "−"}${Math.abs(mmr.delta)})`) : null,
      r.kind === "career" && r.series && r.series.bestOf > 1 ? h("span", { class: "coop-mmr" }, seriesText(r.series)) : null,
      me ? h("span", { class: "sx-sub" }, t("{g} Tore · {a} Vorlagen · {s} Paraden", "{g} goals · {a} assists · {s} saves", { g: me.goals, a: me.assists, s: me.saves })) : null,
      h("div", { class: "sx-btns" }, h("button", { class: "sx-btn", "data-focus-key": "coop/result/ok", onclick: async () => (await ctx.invoke("resultSeen").catch(() => null), load(api)) }, "OK"))
    );
  }

  ui.addSideTab({
    id: TAB,
    order: 5,
    icon: "globe",
    title: L("Co-op", "Co-op"),
    subtitle: L("Deine Karriere mit Freunden spielen", "Play your career with friends"),
    visible: () => {
      if (!(RLC.ingame && RLC.ingame.club && RLC.together && RLC.together.v && RLC.together.v.on)) return true;
      const x = v || {};
      return ui.sideTab === TAB || Date.now() - asked < 1500 || !!((x.invites || []).length || (x.party && x.party.kind !== "career"));
    },
    render: (el, api) => {
      draw(el, api);
      return () => {};
    },
  });

  ctx.on("changed", () => load());
  // who is there when the hub starts: the header's faces, an open invite, the road of a friend's career
  setTimeout(() => load(), 1200);
  ctx.on("message", () => load());

  // ---- a new career with friends from its first day: a block in the game's start step (the new-career setup)
  // The friends we are paired with, to tick, and a code for someone new (it belongs to the career about to start).
  // The start button sends the pick (planCareer); the career's first load makes them players of our club and
  // invites those online into its party (main.js takePlan).
  {
    const esc = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const tx = (de, en, vars) => t(de, en, vars);
    const has = (n) => {
      try {
        return ctx.game.has(n);
      } catch (e) {
        return false;
      }
    };
    const picks = new Set();
    let start = null; // { list, code, at }
    let asking = false;
    function loadStart(force) {
      if (asking || (!force && start && Date.now() - start.at < 8000)) return;
      asking = true;
      ctx
        .invoke("setupFriends")
        .then((r) => {
          asking = false;
          if (!r || !r.ok) return;
          const before = JSON.stringify(start && [start.list, start.code]);
          start = { list: r.list || [], code: r.code || null, at: Date.now() };
          for (const id of [...picks]) if (!start.list.some((f) => f.id === id)) picks.delete(id);
          if (before !== JSON.stringify([start.list, start.code]) && has("preStep") && ctx.game.get("preStep") === "start") ctx.game.render();
        })
        .catch(() => (asking = false));
    }
    // Road to Pro has no club to share: the friend is the first mate of the user's own team (road-to-pro/duo.js)
    const onRoad = () => document.documentElement.getAttribute("data-rlc-road-to-pro") === "1";
    function startBlock() {
      const list = (start && start.list) || [];
      const rows = list.length
        ? `<div class="rlc-coop-list">${list
            .map(
              (f) =>
                `<label class="rlc-coop-pick"><input type="checkbox" data-rlc-coop-pick="${esc(f.id)}"${picks.has(f.id) ? " checked" : ""}>${esc(f.name)}<small class="${f.online ? "on" : ""}">${esc(f.online ? tx("online", "online") : tx("offline", "offline"))}</small></label>`
            )
            .join("")}</div>`
        : "";
      const code = start && start.code
        ? `<div class="rlc-coop-code">${esc(tx("Code für einen neuen Mitspieler:", "Code for a new teammate:"))}<code>${esc(start.code)}</code><button type="button" data-rlc-coop-copy="${esc(start.code)}">${esc(tx("Kopieren", "Copy"))}</button></div>`
        : `<div class="rlc-coop-code"><button type="button" data-rlc-coop-code="1">${esc(tx("Code für einen neuen Mitspieler", "Code for a new teammate"))}</button><span>${esc(tx("Er gibt ihn in seinem Hub ein (Tab → Co-op).", "They enter it in their hub (Tab → Co-op)."))}</span></div>`;
      return (
        `<div class="rlc-coop-start"><div class="rlc-coop-head"><b>${esc(onRoad() ? tx("Zusammen Profi werden", "Turn pro together") : tx("Mit Freunden spielen", "Play with friends"))}</b><span>${esc(
          onRoad()
            ? list.length
              ? tx("Bis zu zwei Freunde starten mit dir ohne Verein, auf deinem Rang und in deinem Team: Cups, 6Mans, Probetraining und Vertrag erlebt ihr gemeinsam.", "Up to two friends start with you: no club, your rank, your team. Cups, 6Mans, trials and the contract are yours together.")
              : tx("Noch niemand verbunden: mach einen Code, dann geht dein Freund den Weg vom ersten Tag an mit dir.", "Nobody linked yet: make a code and your friend walks the road with you from day one.")
            : list.length
            ? tx("Wen du hier wählst, ist vom ersten Tag an Spieler in deinem Team und wird in die Karriere-Party eingeladen.", "Whoever you pick here is a player of your team from day one and gets invited into the career party.")
            : tx("Noch niemand verbunden: mach einen Code, dann spielt ihr diese Karriere zusammen.", "Nobody linked yet: make a code, then you play this career together.")
        )}</span></div>${rows}${code}</div>`
      );
    }
    try {
      ctx.hooks.around("hub:preStartHtml", (next, ...args) => {
        const html = next(...args);
        if (typeof html !== "string") return html;
        try {
          loadStart(false);
          const go = html.indexOf('data-action="pre-start"');
          const at = go > 0 ? html.lastIndexOf("<button", go) : -1;
          return at > 0 ? html.slice(0, at) + startBlock() + html.slice(at) : html;
        } catch (e) {
          return html;
        }
      });
    } catch (e) {
      /* a game without the start step's hook: the Co-op tab still works in the career */
    }
    document.addEventListener("change", (e) => {
      const id = e.target && e.target.getAttribute && e.target.getAttribute("data-rlc-coop-pick");
      if (!id) return;
      if (e.target.checked) picks.add(id);
      else picks.delete(id);
    });
    document.addEventListener(
      "click",
      (e) => {
        const el = e.target && e.target.closest ? e.target : null;
        if (!el) return;
        if (el.closest("[data-rlc-coop-code]")) {
          e.preventDefault();
          ctx.invoke("setupCode").then(() => loadStart(true)).catch(() => {});
          return;
        }
        const copy = el.closest("[data-rlc-coop-copy]");
        if (copy) {
          e.preventDefault();
          navigator.clipboard.writeText(copy.getAttribute("data-rlc-coop-copy")).then(() => ui.toast(tx("Code kopiert.", "Code copied."), "ok"), () => {});
          return;
        }
        if (el.closest('[data-action="pre-start"]')) {
          ctx.invoke("planCareer", { ids: [...picks] }).catch(() => {});
        }
      },
      true
    );
  }

  // ---- outside a career (the game's main menu) there is no frame and no side panel: the same Co-op view opens as a
  // dialog, from a button in the menu's row (next to "Update logs") and from every co-op notification. A friend who
  // has no career of their own enters the host's code, picks their name and answers invites here.
  const dlgApi = { refresh: () => menuDlg && menuDlg.update() };
  function openDialog() {
    if (menuDlg) return;
    menuDlg = ui.overlay({
      kind: "wide",
      kicker: L("Co-op", "Co-op"),
      title: L("Mit Freunden spielen", "Play with friends"),
      render: (body) => draw(body, dlgApi),
      onClose: () => (menuDlg = null),
    });
    load(dlgApi);
  }
  try {
    ctx.hooks.around("hub:langButtonHtml", (next, ...args) => {
      const flag = next(...args);
      const n = v ? (v.invites || []).length : 0;
      return `<button class="btn ghost coop-menu-btn" data-rlc-coop-menu="1" data-focus-key="coop/menu">${t("Co-op", "Co-op")}${n ? `<span class="coop-menu-n">${n}</span>` : ""}</button>${flag || ""}`;
    });
  } catch (e) {
    ctx.log.warn("main menu: the language button was not found, no Co-op button there");
  }
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-rlc-coop-menu]") : null;
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    openDialog();
  });

  // ---- news for the friend, wherever they are in the hub
  // in the menu inside Rocket League the friends have their own pages: this tab is only there while it is needed
  let asked = 0;
  const openTab = () => {
    asked = Date.now();
    if (ui.openSide && ui.openSide(TAB)) return;
    if (!ui.sideOpen) openDialog();
  };
  ctx.on("invite", (m) => {
    ui.notify({
      kicker: L("Co-op", "Co-op"),
      icon: icon("users", 16),
      title: t("{host} lädt dich ein", "{host} invites you", { host: (m && m.host) || "?" }),
      text: m && m.kind === "career" ? t("Eure Karriere zusammen spielen", "Play your career together") : t("Ranked {m} zusammen spielen", "Play ranked {m} together", { m: MODE[m && m.mode] || "2v2" }),
      action: { label: L("Ansehen", "View"), run: openTab },
      timeout: 20000,
    });
    load();
  });
  // a friend went live: say so, the Co-op tab has their chat
  ctx.on("live", (m) => {
    if (!m) return;
    ui.notify({
      kicker: L("Co-op · Twitch", "Co-op · Twitch"),
      icon: icon("play", 16),
      title: t("{name} ist live", "{name} is live", { name: m.name || "?" }),
      text: m.title || "",
      action: { label: L("Zum Chat", "To the chat"), run: openTab },
      timeout: 15000,
    });
    load();
  });
  /** we live in this career together (plugin "together"): its locker room and clubhouse tell this, no card of the guest's view */
  const living = () => !!(RLC.together && RLC.together.v && RLC.together.v.on && RLC.together.v.role);
  ctx.on("result", (r) => {
    if (!r) return;
    if (r.kind === "career" && living()) return void load();
    ui.notify({
      kicker: r.kind === "career" ? L("Co-op · Karriere", "Co-op · Career") : L("Co-op · Ranked", "Co-op · Ranked"),
      icon: icon("medal", 16),
      title: `${r.won ? t("Sieg", "Win") : t("Niederlage", "Loss")} ${r.score[0]}:${r.score[1]}`,
      text: r.kind === "career" ? [r.label, r.series && r.series.bestOf > 1 ? seriesText(r.series) : ""].filter(Boolean).join(" · ") : r.mmr ? `${r.mmr.after} MMR (${r.mmr.delta >= 0 ? "+" : "−"}${Math.abs(r.mmr.delta)})` : "",
      kind: r.won ? "" : "bad",
      action: { label: L("Ansehen", "View"), run: openTab },
    });
    load();
  });
  // the friend: a new result in the host's career
  ctx.on("career", (m) => {
    if (!m || !m.last) return;
    if (living()) return void load();
    const r = m.last;
    ui.notify({
      kicker: L("Co-op · Karriere", "Co-op · Career"),
      icon: icon("medal", 16),
      title: r.score ? `${r.won ? t("Sieg", "Win") : t("Niederlage", "Loss")} ${r.score[0]}:${r.score[1]}` : t("Neues Ergebnis", "New result"),
      text: t("{team} gegen {opp}", "{team} against {opp}", { team: m.team || "", opp: r.opp || "" }),
      kind: r.won === false ? "bad" : "",
      action: { label: L("Ansehen", "View"), run: openTab },
    });
    load();
  });
  const PARTY_NEWS = {
    join: ["{name} ist in deiner Party.", "{name} is in your party."],
    declined: ["{name} hat abgelehnt.", "{name} said no."],
    leave: ["{name} hat die Party verlassen.", "{name} left the party."],
    kicked: ["Du bist nicht mehr in der Party von {name}.", "You are no longer in {name}'s party."],
    closed: ["Die Party von {name} ist vorbei.", "{name}'s party is over."],
    over: ["Der Start wurde abgebrochen. Es zählt nichts.", "The start was given up. Nothing counts."],
    rejoined: ["Wieder in der Karriere-Party von {name}.", "Back in {name}'s career party."],
  };
  // the host starts a career match together: our Rocket League opens for it
  const prepareNews = (m) =>
    ui.notify({
      kicker: L("Co-op · Karriere", "Co-op · Career"),
      icon: icon("users", 16),
      title: t("{name} startet ein Karrierespiel", "{name} is starting a career match", { name: (m && m.name) || "?" }),
      text: (m && m.label) || t("Rocket League öffnet sich für euer Spiel.", "Rocket League opens for your match."),
      action: { label: L("Ansehen", "View"), run: openTab },
      timeout: 15000,
    });
  // host: the calendar waits for the party
  ctx.on("calendar", (m) => {
    const list = (m && m.waiting) || [];
    if (!list.length) return;
    ui.notify({
      kicker: L("Co-op · Kalender", "Co-op · Calendar"),
      icon: icon("calendar", 16),
      title: t("Der Kalender wartet auf deine Party", "The calendar waits for your party"),
      text: list.map((x) => `${x.name}: ${ctx.t(READY[x.why] || READY.away)}`).join(" · "),
      action: {
        label: L("Trotzdem weiter", "Continue anyway"),
        run: async () => {
          await ctx.invoke("advanceAnyway").catch(() => null);
          // the game's own Advance, as if pressed again
          const btn = document.querySelector('[data-action="advance-day"]');
          if (btn) btn.click();
        },
      },
      timeout: 15000,
    });
  });
  // the header follows the party (pictures, rings)
  ctx.on("faces", () => {
    load();
    setTimeout(() => ui.update && ui.update(), 300);
  });
  ctx.on("party", (m) => {
    if (m && m.kind === "wait") {
      ui.notify({
        kicker: L("Co-op · Kalender", "Co-op · Calendar"),
        icon: icon("calendar", 16),
        title: t("{name} möchte weiter", "{name} wants to go on", { name: (m && m.name) || "?" }),
        text: t("Der Kalender wartet auf dich. Fertig mit Training oder Spiel?", "The calendar waits for you. Done training or playing?"),
        action: { label: L("Bereit", "Ready"), run: async () => (await ctx.invoke("setReady", { ready: true }).catch(() => null), load()) },
        timeout: 20000,
      });
      return;
    }
    if (m && m.kind === "prepare") {
      prepareNews(m);
      load();
      return;
    }
    // host: a career match starts, a friend of the party plays for another club of the career
    if (m && m.kind === "elsewhere") {
      if (living() && RLC.together.company()) return;
      ui.notify({
        kicker: L("Co-op · Karriere", "Co-op · Career"),
        icon: icon("users", 16),
        title: t("Dieses Spiel läuft ohne {names}", "This match goes without {names}", { names: (m.names || []).join(", ") || "?" }),
        text: t("In dieser Karriere bei einem anderen Club. Im Co-op-Tab kannst du das ändern.", "At another club in this career. You can change that in the Co-op tab."),
        action: { label: L("Ansehen", "View"), run: openTab },
        timeout: 15000,
      });
      return;
    }
    // no direct connection between the two PCs: the match goes on without (its data cannot go over the relays)
    const far = m && (m.kind === "far" || (m.kind === "over" && m.why === "no link"));
    if (far) {
      ui.notify({
        kicker: L("Co-op · Verbindung", "Co-op · Connection"),
        icon: icon("alert", 16),
        kind: "bad",
        title: m.kind === "far" ? t("Keine direkte Verbindung zu {names}", "No direct connection to {names}", { names: (m.names || []).join(", ") }) : t("Keine direkte Verbindung zum Host", "No direct connection to the host"),
        text: t("Das Match läuft, ein Bot springt ein. Oft hilft: VPN aus, BoostHub in der Firewall erlauben, UPnP im Router an.", "The match goes on, a bot steps in. This often helps: VPN off, allow BoostHub in the firewall, UPnP on in the router."),
        timeout: 20000,
      });
      return void load();
    }
    const n = m && PARTY_NEWS[m.kind];
    if (n) ui.toast(t(n[0], n[1], { name: (m && m.name) || "?" }), m.kind === "join" ? "ok" : m.kind === "declined" || m.kind === "leave" ? "error" : "");
    load();
  });

  // the menu inside Rocket League draws the road of a friend's career as a page of its own (ingame/ui/p-road.js): the
  // view as it was last loaded, and what a friend can say to the host (road.js has the messages)
  if (typeof RLC !== "undefined")
    RLC.coop = {
      get v() {
        return v;
      },
      view: () => ctx.invoke("view").then((r) => (r ? (v = r) : v)),
      roadOpen: (pair, seen) => ctx.invoke("roadOpen", { pair, seen: !!seen }),
      roadAsk: (pair, what, extra) => ctx.invoke("roadAsk", { pair, what, ...(extra || {}) }),
      roadVote: (pair, key, yes) => ctx.invoke("roadVote", { pair, key, yes }),
      roadChat: (pair, text) => ctx.invoke("roadChat", { pair, text }),
      /** what a series on their road brought in the career open here ("" for nothing) */
      ownText: (own) => (ctx.coopRoad ? ctx.coopRoad.ownText(own) : ""),
      /** the answer to a host's invite into their party */
      answer: (id, yes) => ctx.invoke("answer", { id, yes: !!yes }),
    };
};
