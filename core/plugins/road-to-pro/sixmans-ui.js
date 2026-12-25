"use strict";

/** 6Mans: the queue, the month's table, played series, and the match screen that covers the game's own loader. */

module.exports = function sixmansPage(ctx) {
  const road = ctx.road;
  const { h, L, t, kit, X, snap, gameFn, act, fmtNum, fmtDay, fmtDateShort, signed, avatarEl, sixMansCrestSvg, rankLabelOfMmr, rankIconUrlForMmr, loadView } = road;

  // ------------------------------------------------------------------ the match screen
  // It covers the game's own loader from "match found" to the result, and it can always be left.

  let sixOv = null; // { stage: "loading"|"live"|"error"|"result", lobby, rank, result, err, timer, refs, o, busy }

  // the game shows an error for a moment only: read from its line at the bottom, else the screen stays on "loading" or
  // "live" for good (the same as in Ranked, ranked/ui.js)
  let gameError = null; // { at, msg }
  try {
    ctx.hooks.around("hub:setStatus", (next, phase, msg, ...rest) => {
      if (phase === "error" && sixOv && (sixOv.stage === "loading" || sixOv.stage === "live")) {
        gameError = { at: Date.now(), msg: String(msg || "") };
        return next(null);
      }
      return next(phase, msg, ...rest);
    });
  } catch {
    /* a game version without it */
  }
  function hubLoad() {
    const S = snap();
    const st = S.matchStatus || null;
    let pct = null;
    let label = null;
    try {
      const lv = gameFn("loadValue");
      const ln = gameFn("loadNow");
      if (lv && ln) pct = Number(lv(ln()));
    } catch {
      pct = null;
    }
    try {
      const lb = ctx.game.has("loadBar") ? ctx.game.get("loadBar") : null;
      const steps = ctx.game.has("LOAD_STEPS") ? ctx.game.get("LOAD_STEPS") : null;
      const tl = gameFn("tl");
      const s = lb && steps ? steps[lb.step] : null;
      if (s) label = tl ? tl(s.label) : s.label;
    } catch {
      label = null;
    }
    return { phase: st ? st.phase : null, msg: st ? st.msg : null, pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null, label };
  }

  const mountedSixOverlays = new Set();
  let cancellingSix = false;

  function closeSixOverlay() {
    const cur = sixOv;
    sixOv = null;
    if (cur && cur.timer) clearInterval(cur.timer);
    const list = [...mountedSixOverlays];
    mountedSixOverlays.clear();
    if (cur && cur.o && !list.includes(cur.o)) list.push(cur.o);
    for (const o of list) {
      try {
        o.close(null);
      } catch {
        /* already closed */
      }
    }
  }

  function mountSixOverlayInstance(self, canDismiss) {
    let mounted = null;
    mounted = ctx.ui.overlay({
      kind: "full",
      className: "rtp-6m-ov",
      dismiss: canDismiss,
      render: (body) => drawSixOverlayInto(body),
      onClose: () => {
        if (mounted) mountedSixOverlays.delete(mounted);
        // Only tear down sixOv if THIS exact mounted overlay is still the active one (never on old.close during stage swap!)
        if (sixOv === self && self.o === mounted) {
          if (self.timer) clearInterval(self.timer);
          sixOv = null;
        }
      },
    });
    if (mounted) mountedSixOverlays.add(mounted);
    return mounted;
  }

  function openSixOverlay(stage, opts = {}) {
    const sc = road.view?.scene || {};
    const lobby = opts.lobby || sc.liveSixMans || sc.six?.lobby || sixOv?.lobby || null;
    const rankId = opts.rank || lobby?.rank || sc.six?.rank || "C";
    const canDismiss = stage === "found" || stage === "result";
    if (sixOv) {
      const wasDismiss = sixOv.stage === "found" || sixOv.stage === "result";
      sixOv.stage = stage;
      if (lobby) sixOv.lobby = lobby;
      sixOv.rank = rankId;
      if (opts.gameNo != null) sixOv.gameNo = opts.gameNo;
      if (opts.homeWins != null) sixOv.homeWins = opts.homeWins;
      if (opts.awayWins != null) sixOv.awayWins = opts.awayWins;
      if (opts.result !== undefined) sixOv.result = opts.result;
      if (opts.err !== undefined) sixOv.err = opts.err;
      if (!sixOv.timer) sixOv.timer = setInterval(tickSixOverlay, 150);
      if (wasDismiss !== canDismiss) {
        const old = sixOv.o;
        const self = sixOv;
        self.o = mountSixOverlayInstance(self, canDismiss);
        if (old) {
          mountedSixOverlays.delete(old);
          try {
            old.close(null);
          } catch {
            /* already closed */
          }
        }
      } else if (sixOv.o) {
        sixOv.o.update();
      }
      return;
    }
    sixOv = {
      stage,
      lobby,
      rank: rankId,
      gameNo: opts.gameNo || 1,
      homeWins: opts.homeWins || 0,
      awayWins: opts.awayWins || 0,
      result: opts.result || null,
      err: opts.err || null,
      busy: false,
      refs: {},
      timer: null,
      o: null,
    };
    const self = sixOv;
    self.o = mountSixOverlayInstance(self, canDismiss);
    self.timer = setInterval(tickSixOverlay, 150);
  }

  function tickSixOverlay() {
    if (!sixOv || (sixOv.stage !== "loading" && sixOv.stage !== "live")) return;
    const x = hubLoad();
    if (x.phase === "error" && !sixOv.busy) {
      openSixOverlay("error", { err: x.msg || t(L("Rocket League konnte das 6Mans-Match nicht starten.", "Rocket League could not start the 6Mans match.")) });
      return;
    }
    // a match that ran: its result may still be on its way for a moment
    if (gameError && !sixOv.busy && (sixOv.stage === "loading" || Date.now() - gameError.at >= 4000)) {
      const { msg } = gameError;
      gameError = null;
      openSixOverlay("error", { err: msg || t(L("Rocket League konnte das 6Mans-Match nicht starten.", "Rocket League could not start the 6Mans match.")) });
      return;
    }
    if (x.phase === "inmatch" && sixOv.stage === "loading") {
      openSixOverlay("live");
      return;
    }
    if (sixOv.stage === "loading" && sixOv.refs) {
      if (sixOv.refs.fill && x.pct != null) sixOv.refs.fill.style.width = `${x.pct.toFixed(1)}%`;
      if (sixOv.refs.pct && x.pct != null) sixOv.refs.pct.textContent = `${Math.floor(x.pct)}%`;
      if (sixOv.refs.step) sixOv.refs.step.textContent = x.label || t(L("Rocket League startet", "Rocket League is starting"));
      if (sixOv.refs.msg) sixOv.refs.msg.textContent = x.msg || "";
    }
  }

  async function cancelSixLive() {
    if (cancellingSix) return;
    cancellingSix = true;
    if (sixOv) sixOv.busy = true;
    // Close overlay immediately so the user is NEVER trapped even if cancelLive takes a moment
    closeSixOverlay();
    try {
      await ctx.invoke("cancelLive");
    } catch {
      /* fallback below */
    }
    try {
      const S = ctx.game.has("S") ? ctx.game.get("S") : null;
      if (S && S.matchStatus) S.matchStatus = null;
    } catch {
      /* ignore */
    }
    try {
      await loadView();
      ctx.ui.refresh();
    } finally {
      cancellingSix = false;
    }
    ctx.ui.toast(t(L("Abgebrochen. Nichts wurde gewertet, die Lobby steht noch.", "Cancelled. Nothing counted, the lobby is still open.")));
  }

  function drawSixOverlayInto(body) {
    if (!sixOv) return;
    sixOv.refs = {};
    const sc = road.view?.scene || {};
    const live = sc.liveSixMans || null;
    const lobby = sixOv.lobby || live || sc.six?.lobby || null;
    const rankId = sixOv.rank || lobby?.rank || sc.six?.rank || "C";
    const ranks = sc.sixRanks || [
      { id: "E", name: "Rank E", color: "#7cc4ff", glow: "#3b82f6" },
      { id: "D", name: "Rank D", color: "#c084fc", glow: "#8b5cf6" },
      { id: "C", name: "Rank C", color: "#fb7185", glow: "#e11d48" },
      { id: "B", name: "Rank B", color: "#fbbf24", glow: "#d97706" },
      { id: "A", name: "Rank A", color: "#34d399", glow: "#059669" },
      { id: "X", name: "Rank X", color: "#f472d0", glow: "#c0268a" },
      { id: "S", name: "Rank S", color: "#f8fafc", glow: "#efbd59" },
    ];
    const rMeta = ranks.find((x) => x.id === rankId) || ranks[2];
    const byName = new Map((sc.members || []).map((m) => [m.name.toLowerCase(), m]));
    const stage = sixOv.stage;

    const gameNo = Math.max(Number(live?.gameNo) || 0, Number(sixOv.gameNo) || 1);
    const bestOf = Number(live?.bestOf || lobby?.bestOf) || 5;
    const hw = Math.max(Number(live?.homeWins) || 0, Number(sixOv.homeWins) || 0);
    const aw = Math.max(Number(live?.awayWins) || 0, Number(sixOv.awayWins) || 0);
    // the menu inside Rocket League has a screen of its own for this (plugin "ingame", ui/p-road.js)
    if (typeof RLC !== "undefined" && RLC.ingame && RLC.ingame.sixmans) {
      const simulate = async () => {
        const res = await act("sixmans", { id: lobby?.id, type: "play", how: "sim" });
        if (res?.ok && res.result) openSixOverlay("result", { lobby, rank: rankId, result: res.result });
        else if (stage === "error") closeSixOverlay();
      };
      const done = RLC.ingame.sixmans(body, {
        stage, lobby, rank: rankId, games: { no: gameNo, home: hw, away: aw }, result: sixOv.result, err: sixOv.err, canPlay: Boolean(sc.canPlayLive), load: hubLoad, play: () => launchSixMansLive(), sim: simulate, cancel: () => cancelSixLive(), close: () => closeSixOverlay(),
        leave: async () => { const left = await act("sixmans", { type: "cancel", id: lobby?.id }); if (left?.ok) closeSixOverlay(); },
        draft: async (name) => { const x = await act("sixmans", { type: "draft", id: lobby.id, name }); if (x?.ok) openSixOverlay("found", { lobby: x.lobby, rank: rankId }); },
      });
      if (done) return;
    }
    const titles = {
      found: t(L("Match gefunden", "Match found")),
      loading: t(L(`Spiel ${gameNo} wird geladen`, `Loading game ${gameNo}`)),
      live: t(L(`Spiel ${gameNo} von ${bestOf} läuft`, `Game ${gameNo} of ${bestOf} is live`)),
      error: t(L("Kein Ergebnis", "No result")),
      result: sixOv.result?.won ? t(L("Serie gewonnen", "Series won")) : t(L("Serie verloren", "Series lost")),
    };

    const renderTeamCol = (sideTitle, sideCls, players) => {
      const list = Array.isArray(players) ? players : [];
      const avg = list.length ? Math.round(list.reduce((s, p) => s + (Number(p.mmr) || 1500), 0) / list.length) : 0;
      const right = sideCls === "orange";
      return h(
        "div",
        { class: ["rtp-ms-col", sideCls] },
        h(
          "div",
          { class: "rtp-ms-ch" },
          h("span", { class: "rtp-ms-side-t" }, sideTitle),
          avg ? h("span", { class: "rtp-ms-avg num" }, t(L(`Schnitt ${fmtNum(avg)}`, `Average ${fmtNum(avg)}`))) : null
        ),
        list.map((p) => {
          const full = byName.get(String(p.name || "").toLowerCase()) || p;
          const rIcon = rankIconUrlForMmr(p.mmr, 3);
          return h(
            "div",
            { class: ["rtp-ms-row", p.isUser && "me", right && "rev"] },
            avatarEl(full, 44, p.isUser),
            h(
              "div",
              { class: "rtp-ms-info" },
              h(
                "div",
                { class: "rtp-ms-ntop" },
                h("b", null, p.name),
                p.clubTag ? h("span", { class: "rtp-ctag org" }, p.clubTag) : null
              ),
              h("small", { class: "num" }, `${rankLabelOfMmr(p.mmr, 3)} · ${fmtNum(p.mmr)} MMR`)
            ),
            h(
              "div",
              { class: "rtp-ms-rk" },
              rIcon ? h("img", { src: rIcon, alt: "", class: "rtp-ms-rk-img" }) : null
            )
          );
        })
      );
    };

    let midBody = null;
    let footerActs = [];

    if (stage === "found") {
      footerActs = [
        h("button", { class: "rtp-6m-go", disabled: !sc.canPlayLive, onclick: () => launchSixMansLive() }, lobby?.resume ? t(L("Serie fortsetzen", "Resume the series")) : t(L("In Rocket League spielen", "Play in Rocket League"))),
        h(
          "button",
          {
            class: "rlc-btn",
            onclick: async () => {
              if (!(await road.duoSim((lobby?.blue || []).map((p) => p.name)))) return;
              const res = await act("sixmans", { id:lobby?.id, type: "play", how: "sim" });
              if (res?.ok && res.result) openSixOverlay("result", { lobby, rank: rankId, result: res.result });
            },
          },
          t(L("Simulieren", "Simulate"))
        ),
        h(
          "button",
          {
            class: "rtp-ghost-btn",
            disabled: Boolean(lobby?.resume),
            title: lobby?.resume ? t(L("Eine angefangene Serie wird zu Ende gespielt.", "A series that has begun is played to the end.")) : "",
            onclick: async () => {
              const left=await act("sixmans", { type: "cancel",id:lobby?.id });
              if(left?.ok) closeSixOverlay();
            },
          },
          t(L("Lobby verlassen", "Leave the lobby"))
        ),
      ];
      if(lobby?.captain && !lobby.drafted && !lobby.resume) {
        midBody=h("div",{class:"rtp-row-acts"},h("span",null,t(L(`Du darfst einen Mitspieler wählen. Danach wählt ${lobby.captain} zwei.`, `You may pick one teammate. Then ${lobby.captain} picks two.`))),
          [...lobby.blue,...lobby.orange].filter(x=>!x.isUser && x.name!==lobby.captain).map(x=>
            h("button",{class:"rlc-btn small",onclick:async()=>{
              const updated=await act("sixmans",{type:"draft",id:lobby.id,name:x.name});
              if(updated.ok) openSixOverlay("found",{lobby:updated.lobby,rank:rankId});
            }},x.name+" · "+fmtNum(x.mmr))));
      }
    } else if (stage === "loading") {
      const x = hubLoad();
      const fill = h("i", { style: { width: `${(x.pct || 0).toFixed(1)}%` } });
      const pct = h("b", { class: "num" }, `${Math.floor(x.pct || 0)}%`);
      const step = h("span", null, x.label || t(L("Rocket League startet", "Rocket League is starting")));
      const msg = h("div", { class: "rtp-ov-msg" }, x.msg || "");
      sixOv.refs = { fill, pct, step, msg };
      midBody = h(
        "div",
        { class: "rtp-ov-load" },
        h("div", { class: "rtp-ov-track" }, fill),
        h("div", { class: "rtp-ov-lrow" }, step, pct),
        msg
      );
      footerActs = [
        h("button", { class: "rtp-ghost-btn", disabled: !!sixOv.busy, onclick: () => cancelSixLive() }, t(L("Abbrechen", "Cancel"))),
      ];
    } else if (stage === "live") {
      midBody = h(
        "div",
        { class: "rtp-ov-load center" },
        h("div", { class: "rtp-ov-live-pill" }, h("span", { class: "rtp-live-dot" }), t(L(`Stand der Serie: ${hw} – ${aw}, Best of ${bestOf}`, `Series: ${hw} – ${aw}, best of ${bestOf}`))),
        h("p", { class: "rtp-ov-note" }, t(L("Das Match läuft in Rocket League. Ergebnis und Punkte kommen von selbst, sobald die Serie vorbei ist.", "The match is running in Rocket League. Result and points arrive by themselves when the series is over.")))
      );
      footerActs = [
        h("button", { class: "rtp-ghost-btn", disabled: !!sixOv.busy, onclick: () => cancelSixLive() }, t(L("Match hängt: abbrechen", "Match is stuck: cancel"))),
      ];
    } else if (stage === "error") {
      midBody = h(
        "div",
        { class: "rtp-ov-load center" },
        h("p", { class: "rtp-ov-err" }, sixOv.err || t(L("Rocket League wurde geschlossen oder hat kein Ergebnis gemeldet. Nichts wurde gewertet.", "Rocket League was closed or reported no result. Nothing counted."))),
        h("p", { class: "rtp-ov-note" }, t(L("Du kannst neu starten, simulieren oder zurückgehen. Fertige Spiele der Serie bleiben stehen.", "You can start again, simulate or go back. Finished games of the series are kept.")))
      );
      footerActs = [
        h("button", { class: "rtp-6m-go sm", onclick: () => launchSixMansLive() }, t(L("Neu starten", "Start again"))),
        h(
          "button",
          {
            class: "rlc-btn",
            onclick: async () => {
              const res = await act("sixmans", { id:lobby?.id, type: "play", how: "sim" });
              if (res?.ok && res.result) openSixOverlay("result", { result: res.result });
              else closeSixOverlay();
            },
          },
          t(L("Simulieren", "Simulate"))
        ),
        h("button", { class: "rtp-ghost-btn", onclick: () => cancelSixLive() }, t(L("Zurück zu 6Mans", "Back to 6Mans"))),
      ];
    } else if (stage === "result") {
      const rec = sixOv.result || {};
      midBody = h(
        "div",
        { class: "rtp-ov-res" },
        h("div", { class: ["rtp-ov-score", rec.won ? "win" : "loss"] }, rec.score || (rec.won ? "3-1" : "1-3")),
        h("div", { class: ["rtp-ov-delta", rec.won ? "win" : "loss"] }, `${signed(rec.delta || 0)} ${t(L("6Mans-Punkte", "6Mans points"))}`),
        rec.promoted ? h("div", { class: "rtp-ov-promo" }, t(L(`Aufstieg in Rang ${rec.promoted}`, `Promoted to rank ${rec.promoted}`))) : null,
        rec.demoted ? h("div", { class: "rtp-ov-promo down" }, t(L(`Abstieg in Rang ${rec.demoted}`, `Relegated to rank ${rec.demoted}`))) : null,
        rec.upset ? h("div", { class: "rtp-ov-promo" }, t(L("Sieg gegen RLCS-Profis. Die Scouts haben es gesehen.", "You beat RLCS pros. The scouts saw it."))) : null
      );
      footerActs = [
        h("button", { class: "rtp-6m-go sm", onclick: () => closeSixOverlay() }, t(L("Weiter", "Continue"))),
      ];
    }

    const crestMini = h("div", { class: "rtp-ms-crest" });
    crestMini.innerHTML = sixMansCrestSvg(rankId, 54);

    body.append(
      h(
        "div",
        { class: "rtp-ms", style: { "--ov-accent": rMeta.color, "--ov-glow": rMeta.glow } },
        h(
          "div",
          { class: "rtp-ov-top" },
          h("div", { class: "rtp-ms-kicker" }, crestMini, h("span", null, t(L(`6Mans · Rang ${rankId} · Best of ${lobby?.bestOf || 5} · ${lobby?.drafted ? "gewählte Teams" : "ausgeglichene Teams"}`, `6Mans · Rank ${rankId} · Best of ${lobby?.bestOf || 5} · ${lobby?.drafted ? "captains' picks" : "balanced teams"}`)))),
          h("h2", { class: ["rtp-ov-title", stage] }, stage === "live" ? h("span", { class: "rtp-live-dot" }) : null, titles[stage] || "6Mans")
        ),
        lobby
          ? h(
              "div",
              { class: "rtp-ms-stage" },
              renderTeamCol(t(L("Blau", "Blue")), "blue", lobby.blue),
              h("div", { class: "rtp-ms-mid" }, h("b", null, stage === "live" || (stage === "loading" && (hw > 0 || aw > 0)) ? `${hw}–${aw}` : stage === "result" ? sixOv.result?.score || "GG" : "VS"), h("small", null, t(L(`Rang ${rankId}`, `Rank ${rankId}`)))),
              renderTeamCol(t(L("Orange", "Orange")), "orange", lobby.orange)
            )
          : null,
        midBody,
        h("div", { class: "rtp-ov-acts" }, ...footerActs)
      )
    );
  }

  async function launchSixMansLive() {
    const lobby = road.view?.scene?.six?.lobby;
    if (!lobby) return;
    openSixOverlay("loading", { lobby, rank: lobby.rank });
    const res = await act("sixmans", { id:lobby?.id, type: "play", how: "rl" });
    if (!res || res.ok === false) {
      openSixOverlay("error", { err: res?.message || t(L("Rocket League konnte nicht gestartet werden.", "Rocket League could not be started.")) });
    }
  }

  // ------------------------------------------------------------------ the page

  let lbRank = null;
  let searching = false;

  const VIEWS = [
    { id: "play", title: L("Spielen", "Play") },
    { id: "table", title: L("Tabelle", "Table") },
    { id: "series", title: L("Serien", "Series") },
  ];

  async function queue() {
    searching = true;
    ctx.ui.refresh();
    const res = await act("sixmans", { type: "queue" });
    searching = false;
    ctx.ui.refresh();
    if (res?.ok && res.lobby) openSixOverlay("found", { lobby: res.lobby, rank: res.lobby.rank });
  }

  function play(v) {
    const sc = v.scene, six = sc.six, b = sc.board, daily = sc.sixDaily, month = sc.sixMonth;
    const tier = (sc.sixRanks || []).find((x) => x.id === six.rank) || {};
    const me = (sc.sixLeaderboard || []).find((x) => x.isUser);
    const crest = h("div", { class: "rp-crest" });
    crest.innerHTML = sixMansCrestSvg(six.rank, 168);
    const risk = b.today.risk;
    const lobby = six.lobby;
    const left = road.card(
      L("Dein Monat", "Your month"),
      me?.pos ? t(L(`Platz ${me.pos}`, `Place ${me.pos}`)) : t(L("Noch ohne Platz", "Not placed yet")),
      road.kv(L("Siege – Niederlagen", "Wins – losses"), `${six.wins} – ${six.losses}`),
      road.kv(six.streak < 0 ? L("Niederlagen in Folge", "Losses in a row") : L("Siege in Folge", "Wins in a row"), String(Math.abs(six.streak || 0)), six.streak > 0 ? "up" : six.streak < 0 ? "down" : ""),
      road.kv(L("Bester Rang", "Best rank"), six.peakRank || six.rank),
      road.kv(L("Heute gespielt", "Played today"), t(L(`${daily.played} von ${daily.cap}`, `${daily.played} of ${daily.cap}`)))
    );
    const right = road.card(
      L("Auf- und Abstieg", "Promotion and relegation"),
      t(L(`noch ${month.left} Tage`, `${month.left} days left`)),
      road.kv(L(`Aufstieg ab ${fmtNum(1150)}`, `Promotion from ${fmtNum(1150)}`), t(L(`noch ${fmtNum(Math.max(0, 1150 - six.points))} Punkte`, `${fmtNum(Math.max(0, 1150 - six.points))} points to go`))),
      road.kv(L(`Abstieg bei ${fmtNum(850)}`, `Relegation at ${fmtNum(850)}`), t(L(`${fmtNum(Math.max(0, six.points - 850))} Punkte Abstand`, `${fmtNum(Math.max(0, six.points - 850))} points away`))),
      road.bar((six.points - 850) / 300),
      road.note(L(`In die Tabelle kommst du nach 3 Serien. Der Monatspreis braucht 8 Serien und einen Platz unter den ersten drei. Am ${fmtDay(month.endDate)} beginnt ein neuer Monat.`, `You enter the table after 3 series. The monthly prize takes 8 series and a place in the top three. A new month starts after ${fmtDay(month.endDate)}.`))
    );
    const center = h(
      "div",
      { class: "rp-center" },
      h("div", { class: "rp-arc", "aria-hidden": "true" }),
      crest,
      h("div", { class: "rp-center-t" }, t(L(`Rang ${six.rank}`, `Rank ${six.rank}`))),
      h("div", { class: "rp-center-m" }, h("b", { class: "num" }, fmtNum(six.points)), " ", t(L("Punkte", "points")), tier.label ? ` · ${tier.label}` : ""),
      lobby
        ? h("button", { class: "rp-go", "data-focus-key": "rp/six/open", "data-focus-default": "", onclick: () => openSixOverlay("found", { lobby, rank: lobby.rank }) }, lobby.resume ? t(L(`Serie fortsetzen (${lobby.resume.homeWins}–${lobby.resume.awayWins})`, `Resume the series (${lobby.resume.homeWins}–${lobby.resume.awayWins})`)) : t(L("Zur Lobby", "Open the lobby")))
        : h("button", { class: "rp-go", "data-focus-key": "rp/six/queue", "data-focus-default": "", disabled: !daily.ok || searching, onclick: queue }, searching ? t(L("Suche läuft", "Searching")) : t(L("Lobby suchen", "Find a lobby"))),
      road.duoLine(lobby ? lobby.blue.map((p) => p.name) : (sc.duo?.mates || []).filter((m) => m.inTeam && m.online).map((m) => m.name), "rp/six/party"),
      risk && !lobby && daily.ok ? h("p", { class: "rp-risk" }, ctx.icon("info", 16), X(risk)) : null,
      h("p", { class: "rp-sub" }, lobby ? t(L("Fünf Spieler warten auf dich.", "Five players are waiting for you.")) : daily.ok ? t(L(`${sc.waiting} Spieler deines Rangs sind da. Heute sind noch ${daily.remaining} Serien drin.`, `${sc.waiting} players of your rank are around. ${daily.remaining} more series today.`)) : t(L("Für heute ist Schluss. Morgen geht es weiter.", "That is it for today. You can queue again tomorrow.")))
    );
    const last = (six.history || []).slice(0, 5);
    return [
      h("div", { class: "rp-stage" }, left, center, right),
      h("div", { class: "rp-strip" }, h("b", null, t(L("Letzte Serien", "Last series"))), last.length ? h("div", { class: "rp-strip-l" }, last.map((g) => h("button", { class: "rp-chip-b", "data-focus-key": "rp/six/last/" + (g.id || g.date + g.score), onclick: () => road.series(g) }, h("b", { class: g.won ? "up" : "down" }, t(g.won ? L("Sieg", "Win") : L("Niederlage", "Loss"))), h("span", { class: "num" }, `${g.score} · ${signed(g.delta)}`)))) : h("span", { class: "dim" }, t(L("Diesen Monat noch keine Serie.", "No series this month yet.")))),
    ];
  }

  function table(v) {
    const sc = v.scene, rank = lbRank || sc.six.rank;
    const rows = sc.sixLeaderboards?.[rank] || [];
    return h(
      "section",
      { class: "rp-card grow" },
      h("div", { class: "rp-card-h" }, kit.pills({ key: "rp/six/rank", value: rank, items: (sc.sixRanks || []).map((x) => ({ id: x.id, title: t(L(`Rang ${x.id}`, `Rank ${x.id}`)) })), onSelect: (id) => ((lbRank = id), ctx.ui.refresh()) }), h("div", { class: "rp-card-r" }, h("small", null, t(L(`${rows.length} Spieler, ${monthName(sc.six.monthKey)}`, `${rows.length} players, ${monthName(sc.six.monthKey)}`))))),
      h("div", { class: "rp-tr th six" }, h("span", null, "#"), h("span", null, t(L("Spieler", "Player"))), h("span", null, t(L("Siege – Niederlagen", "Wins – losses"))), h("span", null, t(L("Punkte", "Points")))),
      rows.length
        ? road.scroller("six-table", "", rows.map((r) => h("button", { class: ["rp-tr six", r.isUser && "me"], "data-focus-key": `rp/six/row/${r.id || r.name}`, onclick: () => road.player(r.name) }, h("b", { class: "num" }, String(r.pos)), h("span", { class: "rp-tr-n" }, avatarEl(r, 28, r.isUser), h("b", null, r.name), r.clubTag ? h("small", null, r.clubTag) : null), h("span", { class: "num" }, `${r.wins} – ${r.losses}`), h("b", { class: "num" }, fmtNum(r.points)))))
        : road.empty(L("In diesem Rang hat diesen Monat noch niemand drei Serien gespielt.", "Nobody has played three series in this rank this month."))
    );
  }
  const monthName = (key) => (/^\d{4}-\d{2}$/.test(key || "") ? new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)) - 1, 15)).toLocaleDateString(road.isDe() ? "de-DE" : "en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : "");

  function series(v) {
    const six = v.scene.six, others = v.scene.board.sixSeries || [];
    const line = (g, key) => {
      const names = (s) => (g.players || []).filter((p) => p.side === s).map((p) => p.name).join(", ");
      return h("button", { class: "rp-line wide", "data-focus-key": key, onclick: () => road.series(g) }, h("span", { class: "num dim" }, fmtDay(g.date)), h("span", { class: "rp-cut" }, names("blue") || g.mates?.join(", ")), h("b", { class: "num" }, g.score), h("span", { class: "rp-cut" }, names("orange") || g.opps?.join(", ")), h("b", { class: ["num", g.delta != null && (g.won ? "up" : "down")] }, g.delta != null ? signed(g.delta) : t(L(`Rang ${g.rank}`, `Rank ${g.rank}`))));
    };
    const mine = six.history || [];
    return h(
      "div",
      { class: "rp-two" },
      h("section", { class: "rp-card grow" }, h("div", { class: "rp-card-h" }, h("h3", null, t(L("Deine Serien", "Your series")))), mine.length ? road.scroller("six-mine", "", mine.map((g, i) => line(g, "rp/six/mine/" + (g.id || i)))) : road.empty(L("Noch keine Serie gespielt.", "No series played yet."), kit.button(L("Lobby suchen", "Find a lobby"), { small: true, key: "rp/six/toplay", onClick: () => ((road.pageView.sixmans = "play"), ctx.ui.refresh()) }))),
      h("section", { class: "rp-card grow" }, h("div", { class: "rp-card-h" }, h("h3", null, t(L("Serien der anderen", "Everyone else")))), others.length ? road.scroller("six-others", "", others.map((g, i) => line(g, "rp/six/other/" + (g.id || i)))) : road.empty(L("Heute hat noch niemand gespielt.", "Nobody has played yet today.")))
    );
  }

  function renderSixMans(el, api) {
    const v = road.view;
    const view = VIEWS.some((x) => x.id === road.pageView.sixmans) ? road.pageView.sixmans : "play";
    api.head({ sub: t(L(`Zu sechst, zwei Teams, Best of ${v.scene.six.bestOf || 5}. Punkte zählen nur hier und nur für diesen Monat.`, `Six players, two teams, best of ${v.scene.six.bestOf || 5}. Points count here only, and only this month.`)), center: kit.pills({ key: "rp/six/view", value: view, items: VIEWS, onSelect: (id) => ((road.pageView.sixmans = id), ctx.ui.refresh()) }) });
    el.append(h("div", { class: ["rp-page", view !== "play" && "fill"] }, view === "play" ? play(v) : view === "table" ? table(v) : series(v)));
  }

  Object.assign(road, { renderSixMans, openSixOverlay, closeSixOverlay, sixOverlayOpen: () => Boolean(sixOv) });
};
