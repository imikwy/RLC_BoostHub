"use strict";

/**
 * Ranked (game window): a "Ranked" section with "Play" (player careers) and "Leaderboards", player profiles,
 * the result with the rank-up / rank-down animation, a home card and notices. Rank emblems are our own SVG.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (x, vars) => ctx.t(x, vars);
  const SECTION = "ranked";
  const TAB_PLAY = "ranked.play";
  const TAB_BOARDS = "ranked.boards";
  const MODES = [1, 2, 3];
  const MODE = { 1: "1v1", 2: "2v2", 3: "3v3" };
  const MODE_NAME = { 1: L("Duell", "Duel"), 2: L("Doppel", "Doubles"), 3: L("Standard", "Standard") };

  // ------------------------------------------------------------------ ranks and emblems (our own drawing)

  const FAMILY = ["bronze", "bronze", "bronze", "silver", "silver", "silver", "gold", "gold", "gold", "platinum", "platinum", "platinum", "diamond", "diamond", "diamond", "champion", "champion", "champion", "gc", "gc", "gc", "ssl"];
  const FAMILY_NAME = {
    bronze: L("Bronze", "Bronze"),
    silver: L("Silber", "Silver"),
    gold: L("Gold", "Gold"),
    platinum: L("Platin", "Platinum"),
    diamond: L("Diamant", "Diamond"),
    champion: L("Champion", "Champion"),
    gc: L("Grand Champion", "Grand Champion"),
    ssl: L("Supersonic Legend", "Supersonic Legend"),
  };
  const COLORS = {
    bronze: ["#c98b5a", "#7a4a2a"],
    silver: ["#d9e0e7", "#7d8893"],
    gold: ["#f3cf6b", "#a8781f"],
    platinum: ["#8fe6e0", "#2f8f95"],
    diamond: ["#8fb4ff", "#3459c9"],
    champion: ["#c79bff", "#6a35c2"],
    gc: ["#ff8a80", "#b0262a"],
    ssl: ["#ffffff", "#9aa6b8"],
    none: ["#5b616c", "#2b2f36"],
  };
  const ROMAN = ["I", "II", "III", "IV"];
  /** a peak with its rank: "1,550 · Grand Champion I · Div II" (slipz: the peak as a rank too) */
  const peakText = (mmr, pr) => (mmr == null ? "–" : pr ? `${fmt(mmr)} · ${rankLabel(pr.tier, pr.div)}` : fmt(mmr));
  const rankLabel = (tier, div, withDiv = true) => {
    if (tier == null || tier < 0) return t(L("Nicht platziert", "Unranked"));
    const fam = FAMILY[tier];
    if (fam === "ssl") return t(FAMILY_NAME.ssl);
    const step = tier % 3;
    const name = `${t(FAMILY_NAME[fam])} ${ROMAN[step]}`;
    return withDiv && div ? `${name} · Div ${ROMAN[div - 1]}` : name;
  };
  // ------------------------------------------------------------------ our pictures (core/assets)
  /** the URL of one of our pictures, "" when the core has none (then the drawn version shows) */
  const art = (file) => {
    try {
      return typeof ctx.ui.asset === "function" ? ctx.ui.asset(file) || "" : "";
    } catch (e) {
      return "";
    }
  };
  const cssUrl = (u) => `url("${String(u).replace(/["\\\n]/g, (c) => (c === "\n" ? "" : `\\${c}`))}")`;
  /** a picture as a background under a dark gradient (text on top stays readable) */
  const artBg = (file, shade) => {
    const u = art(file);
    return u ? { backgroundImage: `${shade}, ${cssUrl(u)}` } : null;
  };
  // the rank families and their pictures (ranks/*.png, 256 px): the steps I-III are drawn under them
  const RANK_ART = { none: "unranked", bronze: "bronze", silver: "silver", gold: "gold", platinum: "platinum", diamond: "diamond", champion: "champion", gc: "grand-champion", ssl: "supersonic-legend" };
  /** the step I-III of a rank as small chevrons under the picture (dots when the emblem is small) */
  function stepMarks(fam, step, px) {
    const n = step + 1;
    const hi = COLORS[fam][0];
    const el = h("span", { class: "rk-emb-step", "aria-hidden": "true" });
    if (px >= 48) {
      const hgt = Math.max(7, Math.round(px * 0.1));
      const w = Math.round(hgt * 1.7);
      let marks = "";
      for (let i = 0; i < n; i++) marks += `<path d="M${i * 16 + 2} 9l6-6 6 6" fill="none" stroke="${hi}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
      el.innerHTML = `<svg viewBox="0 0 ${n * 16} 11" width="${w * n}" height="${hgt}">${marks}</svg>`;
    } else {
      let dots = "";
      for (let i = 0; i < n; i++) dots += `<circle cx="${i * 6 + 3}" cy="3" r="2.1" fill="${hi}"/>`;
      el.innerHTML = `<svg viewBox="0 0 ${n * 6} 6" width="${n * 6}" height="6">${dots}</svg>`;
    }
    return el;
  }
  /** Rocket League's own emblem of a rank (ranks/rl/*.png, one per step), "" when switched off or missing */
  function rlArt(tier, fam) {
    let pick = "rl";
    try {
      pick = ctx.settings.get("rankIcons") || "rl";
    } catch (e) {
      pick = "rl";
    }
    if (pick === "own") return "";
    const name = fam === "none" || fam === "ssl" ? RANK_ART[fam] : `${RANK_ART[fam]}-${(tier % 3) + 1}`;
    return art(`ranks/rl/${name}.png`);
  }
  /** a rank emblem: the game's own (default), else our picture of the family and the step; the drawn crest last */
  function emblem(tier, size = 40, extra) {
    const fam = tier == null || tier < 0 ? "none" : FAMILY[tier];
    const real = rlArt(tier, fam);
    if (real) {
      const px = Math.min(128, Math.round(size));
      const el = h(
        "span",
        { class: ["rk-emb", "art", "rl", fam, extra] },
        h("img", {
          class: "rk-emb-img",
          src: real,
          alt: "",
          width: px,
          height: px,
          draggable: "false",
          decoding: "async",
          // the picture is missing: ours instead
          onerror: () => {
            if (typeof el.replaceWith === "function") el.replaceWith(ownEmblem(tier, size, extra, fam));
          },
        })
      );
      return el;
    }
    return ownEmblem(tier, size, extra, fam);
  }
  /** our picture of the rank family with the step I-III under it; the drawn crest without the picture */
  function ownEmblem(tier, size, extra, fam) {
    const url = art(`ranks/${RANK_ART[fam]}.png`);
    if (!url) return drawnEmblem(tier, size, extra);
    const px = Math.min(128, Math.round(size));
    const step = fam === "none" || fam === "ssl" ? -1 : tier % 3;
    const el = h(
      "span",
      { class: ["rk-emb", "art", fam, extra] },
      h("img", {
        class: "rk-emb-img",
        src: url,
        alt: "",
        width: px,
        height: px,
        draggable: "false",
        decoding: "async",
        // the picture is missing: the drawn crest instead
        onerror: () => {
          const d = drawnEmblem(tier, size, extra);
          if (typeof el.replaceWith === "function") el.replaceWith(d);
        },
      }),
      // the step under the picture; tiny emblems inside a line of text have the rank name beside them
      step >= 0 && px >= 24 ? stepMarks(fam, step, px) : null
    );
    return el;
  }
  let gid = 0;
  /** the drawn rank emblem: a faceted crest in the family's colours, one to three chevrons for the step, a star for SSL */
  function drawnEmblem(tier, size = 40, extra) {
    const fam = tier == null || tier < 0 ? "none" : FAMILY[tier];
    const [hi, lo] = COLORS[fam];
    const step = tier == null || tier < 0 ? -1 : fam === "ssl" ? 3 : tier % 3;
    const id = `rk-g${++gid}`;
    const top = fam === "gc" || fam === "ssl" || fam === "champion";
    let marks = "";
    if (fam === "ssl") marks = `<path d="M32 17l4.2 8.6 9.4 1.3-6.8 6.6 1.6 9.4L32 38.5l-8.4 4.4 1.6-9.4-6.8-6.6 9.4-1.3z" fill="#fff" stroke="${lo}" stroke-width="1.2"/>`;
    else
      for (let i = 0; i <= step; i++) {
        const y = 40 - i * 8;
        marks += `<path d="M21 ${y}l11-7 11 7" fill="none" stroke="rgba(255,255,255,.92)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
    const wings = top ? `<path d="M8 22l-5 6 7 2-3 7 9-4M56 22l5 6-7 2 3 7-9-4" fill="${hi}" opacity=".75"/>` : "";
    const crown = fam === "gc" || fam === "ssl" ? `<path d="M22 9l4 5 6-7 6 7 4-5-1 8H23z" fill="${hi}" stroke="${lo}" stroke-width="1"/>` : "";
    const svg = `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset="1" stop-color="${lo}"/></linearGradient></defs>${wings}<path d="M32 6l20 9v17c0 12-9 21-20 26C21 53 12 44 12 32V15z" fill="url(#${id})" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/><path d="M32 10l16 7v15c0 9.5-7 17-16 21.5" fill="rgba(255,255,255,.12)"/>${crown}${marks}</svg>`;
    const el = h("span", { class: ["rk-emb", fam, extra] });
    el.innerHTML = svg;
    return el;
  }

  // ------------------------------------------------------------------ words

  const ERR = {
    career: L("Ranked spielst du in einer Spieler-Karriere.", "You play ranked in a player career."),
    mode: L("Diesen Modus gibt es nicht.", "No such mode."),
    start: L("Wähle zuerst deinen Start-Rang.", "Pick your start rank first."),
    match: L("Gerade läuft ein Match.", "A match is running."),
    busy: L("Dieses Spiel läuft schon in Rocket League.", "This game is already running in Rocket League."),
    none: L("Kein Spiel in der Queue.", "No game in the queue."),
    simCap: L("Für heute sind alle schnellen Simulationen aufgebraucht. Spiel in Rocket League oder morgen wieder.", "No quick sims left today. Play in Rocket League, or again tomorrow."),
    off: L("Spielen in Rocket League ist in den Einstellungen aus.", "Playing in Rocket League is off in the settings."),
    freeAgency: L("Ohne Team startet das Spiel keine Matches in Rocket League. Simuliere oder finde zuerst ein Team.", "Without a team the game starts no matches in Rocket League. Simulate, or find a team first."),
    club: L("Ohne Team startet das Spiel keine Matches in Rocket League.", "Without a team the game starts no matches in Rocket League."),
    game: L("Diese Spielversion lässt Ranked nicht in Rocket League starten. Schnell simulieren geht.", "This game version does not let ranked start in Rocket League. Quick sim works."),
    gameOld: L("Dein RL Career Hub ist zu alt für 1v1 und 2v2. Öffne einmal den normalen RL Career Hub, damit er sich aktualisiert, und starte dann BoostHub neu.", "Your RL Career Hub is too old for 1v1 and 2v2. Open the plain RL Career Hub once so that it updates itself, then start BoostHub again."),
    gameMod: L("Eine andere Mod hat deinen RL Career Hub verändert: 1v1 und 2v2 gehen so nicht. Installiere RL Career Hub frisch und starte danach «Repair or update RLC BoostHub».", "Another mod has changed your RL Career Hub: 1v1 and 2v2 do not work like this. Install RL Career Hub again, then run \"Repair or update RLC BoostHub\"."),
    bots: L("1v1 und 2v2 brauchen die Community-Bots (Setup, Bots installieren). Bis dahin: simulieren.", "1v1 and 2v2 need the community bots (Setup, install bots). Until then: simulate."),
    player: L("Diesen Spieler gibt es nicht mehr.", "This player is gone."),
    signed: L("Er ist jetzt Profi.", "He is a pro now."),
    manager: L("Nur als Manager.", "Managers only."),
    full: L("Dein Kader ist voll.", "Your roster is full."),
    open: L("Er ist schon eingeladen.", "He is already invited."),
    trials: L("Höchstens drei Probetrainings gleichzeitig.", "At most three trials at a time."),
    realEmpty: L("In diesem Text wurde keine Rangliste erkannt: Es braucht pro Zeile einen Namen und ein MMR.", "No leaderboard found in this text: every row needs a name and an MMR."),
    "ranked:off": L("Ranked ist in dieser Karriere aus.", "Ranked is off in this career."),
    locked: L("Ranked-Matches können nach dem Finden nicht abgebrochen werden.", "Ranked matches cannot be cancelled once found."),
    party1: L("Mit einer Party geht nur 2v2 oder 3v3. Verlass die Party für 1v1.", "A party plays 2v2 or 3v3 only. Leave the party for 1v1."),
    partyMode: L("Dein Mate spielt diesen Modus nicht.", "Your mate does not play this mode."),
    partyGap: L("Ihr liegt in diesem Modus zu weit auseinander (mehr als 450 MMR).", "You are too far apart in this mode (more than 450 MMR)."),
    partyRanks: L("Zu zweit im 3v3 dürft ihr höchstens 3 Ränge auseinander sein (wie in Rocket League). Spielt 2v2 oder holt einen Dritten in die Party.", "Two in 3v3 may be at most 3 ranks apart (as in Rocket League). Play 2v2 or get a third into the party."),
    partiesOff: L("Partys sind in den Einstellungen aus.", "Parties are off in the settings."),
    queued: L("Erst das Spiel in der Queue fertig spielen.", "Finish the queued game first."),
    inParty: L("Du bist schon in einer Party.", "You are in a party already."),
    stranger: L("Ihn kennst du noch nicht gut genug für eine Einladung.", "You do not know him well enough to invite him yet."),
    asked: L("Er hat heute schon abgesagt.", "He already said no today."),
    asks: L("Für heute hast du genug Leute gefragt.", "You have asked enough people today."),
    noClub: L("Dafür brauchst du einen Verein.", "You need a club for that."),
    party2: L("Zu dritt geht nur 3v3. Schick einen Mate weg für 2v2.", "A 3-stack plays 3v3 only. Send one mate off for 2v2."),
    partyFull: L("Deine Party ist voll (du und zwei Mates).", "Your party is full (you and two mates)."),
    scrimsOff: L("Scrims sind in den Einstellungen aus.", "Scrims are off in the settings."),
    scrimGone: L("Dieses Scrim gibt es nicht mehr.", "This scrim is gone."),
    scrimBusy: L("Ihr habt schon ein Scrim geplant.", "You have a scrim planned already."),
    scrimWho: L("Mit ihm geht kein Scrim: Es braucht einen Freund bei einer anderen Org mit genug Spielern.", "No scrim with him: it takes a friend at another org with enough players."),
    scrimNoDay: L("In den nächsten Tagen hat einer der Vereine immer ein Spiel.", "One of the clubs has a match on every day ahead."),
    scrimNotToday: L("Das Scrim ist nicht heute.", "The scrim is not today."),
    scrimMatchDay: L("Heute ist ein offizielles Spiel.", "There is an official match today."),
    scrimShort: L("Ein Team hat nicht genug fitte Spieler.", "A team does not have enough fit players."),
    notFa: L("Empfehlen geht nur bei Free Agents.", "You can only recommend free agents."),
    fewGames: L("Spielt erst mehr zusammen (8 Spiele).", "Play more together first (8 games)."),
    lowChem: L("Eure Chemie reicht dafür noch nicht.", "Your chemistry is not there yet."),
    recDone: L("Diese Saison hast du ihn schon empfohlen.", "You recommended him this season already."),
    coopOff: L("Co-op ist aus oder nicht installiert.", "Co-op is off or not installed."),
    coopOffline: L("Dein Freund ist gerade nicht online.", "Your friend is not online right now."),
    coopAway: L("Dein Co-op-Freund ist nicht mehr in der Party. Lade nochmals ein.", "Your co-op friend is not in the party any more. Invite again."),
    coopGone: L("Dein Co-op-Freund ist nicht mehr da: Das Match ist aufgelöst und zählt für niemanden.", "Your co-op friend is not there any more: the match is called off and counts for nobody."),
    coopGame: L("Warte, bis Rocket League bei deinem Freund bereit ist.", "Wait until Rocket League is ready on your friend's PC."),
    coopFriend: L("Du bist in einer Co-op-Party: Nur der Host startet die Suche, ihr spielt dann zusammen.", "You are in a co-op party: only the host starts the search, then you play together."),
    coopSim: L("Mit einem Co-op-Freund spielt ihr in Rocket League, nicht in der Simulation.", "With a co-op friend you play in Rocket League, not in the sim."),
  };
  /** a base game before 0.2.0-beta.38 knows no 1v1 and 2v2; the same from a newer one means that it was changed */
  const oldGame = () => {
    const m = /^0\.2\.0-beta\.(\d+)/.exec(String((typeof RLC !== "undefined" && RLC.gameVersion) || ""));
    return !m || Number(m[1]) < 38;
  };
  const errText = (code) => t(ERR[code === "gameOld" && !oldGame() ? "gameMod" : code] || L("Das ging nicht.", "That did not work."));
  const REGION = { eu: "EU", na: "NA", sam: "SAM", mena: "MENA", oce: "OCE", apac: "APAC", ssa: "SSA" };
  // numbers like the game and the other screens: 1,437
  const fmt = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : Math.round(Number(n)).toLocaleString("en-US"));
  const pos = (n) => (n == null ? "–" : `#${fmt(n)}`);
  const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0");

  const snap = () => ctx.game.snapshot() || {};
  const compact = () => {
    const s = snap();
    const c = s.rlcCore && s.rlcCore.plugins && s.rlcCore.plugins[ctx.id];
    return c && c.ready ? c : null;
  };
  const isPlayer = () => {
    const c = compact();
    return !!c && c.player;
  };

  // ------------------------------------------------------------------ calls

  async function call(action, payload, quiet) {
    try {
      const r = await ctx.invoke(action, payload);
      if (r && r.ok === false) {
        if (!quiet) ctx.ui.toast(errText(r.error), "error");
        return null;
      }
      return r;
    } catch (e) {
      const m = e && e.message ? e.message : String(e);
      if (!quiet) ctx.ui.toast(ERR[m] ? errText(m) : m, "error");
      return null;
    }
  }
  async function refresh() {
    try {
      await ctx.game.refresh();
    } catch (e) {
      /* the next snapshot brings it */
    }
    loadPlay();
    loadBoards();
  }

  // ------------------------------------------------------------------ play

  let playHost = null;
  let playView = null;
  let playLoading = false;

  function loadPlay() {
    if (!playHost || playLoading) return;
    playLoading = true;
    ctx
      .invoke("view")
      .then(
        (v) => {
          playView = v;
          drawPlay();
        },
        (e) => {
          playView = { error: e && e.message };
          drawPlay();
        }
      )
      .finally(() => {
        playLoading = false;
      });
  }
  function drawPlay() {
    if (!playHost || !playHost.isConnected) return;
    ctx.dom.keepFocus(playHost, () => {
      playHost.textContent = "";
      playHost.append(playPage(playView));
    });
  }

  function playPage(v) {
    if (!v) return h("div", { class: "rk-page" }, h("p", { class: "rk-note" }, t(L("Lädt …", "Loading …"))));
    if (v.error) return h("div", { class: "rk-page" }, h("p", { class: "rk-note" }, errText(v.error)));
    if (v.career !== "player") return h("div", { class: "rk-page" }, seasonBar(v), h("p", { class: "rk-note" }, t(L("Als Manager hast du keinen eigenen Ranked-Account. Die Ranglisten und das Scouting stehen dir offen.", "As a manager you have no ranked account of your own. The leaderboards and scouting are open to you."))));
    if (!v.started) return startPage(v);
    if (v.pending) return h("div", { class: "rk-page" }, matchPanel(v));
    return rankedHome(v);
  }

  function startPage(v) {
    const pick = async (tier) => {
      const r = await call("start", { tier });
      if (r) refresh();
    };
    const opt = (tier, label, hint, key) =>
      h("button", { class: "rk-start-opt", "data-focus-key": `ranked/start/${key}`, onclick: () => pick(tier) }, h("b", null, label), h("small", null, hint));
    return h(
      "div",
      { class: "rk-page" },
      h(
        "div",
        { class: "rlc-card rk-start" },
        h("div", { class: "rk-kicker" }, t(L("Ranked", "Ranked"))),
        h("h2", null, t(L("Wo fängst du an?", "Where do you start?"))),
        h("p", { class: "rk-note" }, t(L("Wähle deinen Start-Rang. Danach spielst du in jedem Modus {n} Platzierungsspiele, bevor dein Rang sichtbar wird.", "Pick your start rank. Then you play {n} placement matches in each mode before your rank shows."), { n: v.placements })),
        h(
          "div",
          { class: "rk-start-opts" },
          opt("skill", t(L("Nach meinem Können", "By my skill")), t(L("Etwa {r} in 2v2, aus deinem Rating.", "About {r} in 2v2, from your rating."), { r: rankLabel(rankOfMmr(v.starts[2], 2), 0, false) }), "skill"),
          opt(12, rankLabel(12, 0, false), t(L("Ruhiger Einstieg", "A gentle start")), "d1"),
          opt(15, rankLabel(15, 0, false), t(L("Wie viele Profis privat", "Like many pros in private")), "c1"),
          opt(18, rankLabel(18, 0, false), t(L("Direkt oben mitspielen", "Straight into the top")), "gc1")
        )
      )
    );
  }
  // the ladder's bounds (rating.js BOUNDS), for the start choice only
  const BOUNDS_TEAM = [0, 160, 225, 290, 350, 410, 470, 530, 590, 655, 715, 775, 835, 915, 995, 1075, 1195, 1315, 1435, 1575, 1715, 1860];
  const BOUNDS_SOLO = BOUNDS_TEAM.map((x, i) => (i === 0 ? 0 : 150 + (i - 1) * 60));
  const rankOfMmr = (mmr, mode) => {
    const b = mode === 1 ? BOUNDS_SOLO : BOUNDS_TEAM;
    let i = 0;
    while (i < b.length - 1 && mmr >= b[i + 1]) i++;
    return i;
  };

  const MONTH = [L("Januar", "January"), L("Februar", "February"), L("März", "March"), L("April", "April"), L("Mai", "May"), L("Juni", "June"), L("Juli", "July"), L("August", "August"), L("September", "September"), L("Oktober", "October"), L("November", "November"), L("Dezember", "December")];
  /** an in-game date: "1. April 2026" / "April 1, 2026" */
  const dateLabel = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return "";
    return t(L("{d}. {m} {y}", "{m} {d}, {y}"), { d: Number(m[3]), m: t(MONTH[Number(m[2]) - 1]), y: m[1] });
  };
  /** the reward level's name: "Gold", "Supersonic Legend" */
  const levelName = (tier) => t(FAMILY_NAME[FAMILY[tier]] || FAMILY_NAME.bronze);

  /**
   * The ranked season like in Rocket League: its number, when it ends (the in-game calendar) and the season reward
   * level with the wins towards the next one (setting rewardWins, 10 like Rocket League).
   */
  function seasonBar(v) {
    const s = v.ranked;
    if (!s) return null;
    const ends =
      s.end == null
        ? t(s.cycle === "career" ? L("Endet mit der Karriere-Saison", "Ends with the career season") : L("Ohne Ende (Saisons aus)", "No end (seasons off)"))
        : s.left === 0
        ? t(L("Endet heute", "Ends today"))
        : t(s.left === 1 ? L("Endet morgen · {date}", "Ends tomorrow · {date}") : L("Endet in {n} Tagen · {date}", "Ends in {n} days · {date}"), { n: s.left, date: dateLabel(s.end) });
    const r = s.reward;
    const reward =
      v.career === "player" && r
        ? h(
            "div",
            { class: "rk-sb-reward", title: t(L("Wie in Rocket League: Siege in einem Rang (nach den Platzierungsspielen) bringen seine Belohnungsstufe. Am Saisonende bekommst du die erreichte Stufe.", "Like Rocket League: wins at a rank (after the placement matches) earn its reward level. At the season end you get the level you reached.")) },
            r.tier != null ? emblem(r.tier, 30) : emblem(-1, 30),
            h(
              "div",
              { class: "rk-sb-lvl" },
              h("small", null, t(L("Saison-Belohnung", "Season reward"))),
              h("b", null, r.tier != null ? levelName(r.tier) : t(L("Noch keine", "None yet"))),
              r.next != null
                ? h(
                    "span",
                    { class: "rk-sb-prog" },
                    h("span", { class: "rk-sb-bar" }, h("i", { style: `width:${Math.round((100 * r.wins) / r.of)}%` })),
                    t(L("{w}/{of} Siege bis {next}", "{w}/{of} wins to {next}"), { w: r.wins, of: r.of, next: levelName(r.next) })
                  )
                : h("span", { class: "rk-sb-prog" }, t(L("Höchste Stufe erreicht", "Top level reached")))
            )
          )
        : null;
    return h(
      "div",
      { class: "rlc-card rk-season-bar" },
      h("div", { class: "rk-sb-head" }, h("small", null, t(L("Ranked-Saison", "Ranked season"))), h("b", null, `${t(L("Saison", "Season"))} ${s.n}`), h("span", { class: "rk-faint" }, ends)),
      reward
    );
  }

  /** when the season ends, in words */
  const seasonEnds = (s) =>
    s.end == null
      ? t(s.cycle === "career" ? L("endet mit der Karriere-Saison", "ends with the career season") : L("ohne Ende", "no end"))
      : s.left === 0
      ? t(L("endet heute", "ends today"))
      : t(s.left === 1 ? L("endet morgen", "ends tomorrow") : L("endet in {n} Tagen", "ends in {n} days"), { n: s.left });
  const REWARD_HOW = L("Wie in Rocket League: Siege in einem Rang (nach den Platzierungsspielen) bringen seine Belohnungsstufe. Am Saisonende bekommst du die erreichte Stufe.", "Like Rocket League: wins at a rank (after the placement matches) earn its reward level. At the season end you get the level you reached.");

  // ------------------------------------------------------------------ the ranked home (Play)
  //
  // One screen, like the menu of the real game: the head (Competitive · Ranked) with the mode switch, in the middle
  // the chosen mode's emblem, rank, MMR and "Matchmaking starten" on a golden arc, left the season card, right the
  // streak bonus and the season reward, at the bottom the bar for queueing with friends. The rest is in History.

  let selMode = null; // the mode on show (1, 2, 3); null: the last one played, in a party 2v2
  const pickMode = (v) => {
    if (MODES.includes(selMode)) return selMode;
    if (v.party) return 2;
    const last = v.log && v.log[0] && Number(v.log[0].mode);
    return MODES.includes(last) ? last : 2;
  };
  const nf = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : Math.round(Number(n)).toLocaleString(t(L("de-DE", "en-US"))));
  const initials = (name) =>
    String(name || "?")
      .replace(/[^\p{L}\p{N} ]/gu, " ")
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?";

  function rankedHome(v) {
    const mode = pickMode(v);
    return h(
      "div",
      { class: "rk-page rk-home" },
      homeHead(v, mode),
      h("div", { class: "rk-stage" }, seasonCard(v, mode), stageCenter(v, mode), bonusCard(v, mode)),
      friendsBar(v),
      v.scrims && v.scrims.on && (v.scrims.offers.length || v.scrims.next) ? scrimPanel(v) : null
    );
  }

  function homeHead(v, mode) {
    return h(
      "div",
      { class: "rk-head" },
      h(
        "div",
        { class: "rk-head-t" },
        h("div", { class: "rk-head-k" }, "Competitive"),
        h("h1", null, "Ranked"),
        h("p", null, t(L("Tritt in kompetitiven Matches an und steigere deinen Rang.", "Compete in competitive matches and climb the ranks.")))
      ),
      h(
        "div",
        { class: "rk-switch", role: "tablist" },
        MODES.map((m) =>
          h(
            "button",
            {
              class: ["rk-switch-b", m === mode ? "on" : ""],
              role: "tab",
              "aria-selected": String(m === mode),
              "data-focus-key": `ranked/mode/${m}`,
              title: t(MODE_NAME[m]),
              onclick: () => {
                selMode = m;
                drawPlay();
              },
            },
            MODE[m]
          )
        )
      ),
      h("div", { class: "rk-head-r" }, h("button", { class: "rk-hist-b", "data-focus-key": "ranked/history", onclick: () => showHistory(v) }, ctx.icon ? ctx.icon("chart", 18) : null, t(L("Verlauf", "History"))))
    );
  }

  /** a row of a side card: label left, value right */
  const kv = (label, value, cls) => h("div", { class: "rk-kv" }, h("span", null, label), h("b", { class: cls || "" }, value));

  function seasonCard(v, mode) {
    const m = v.modes[mode] || {};
    const placed = m.placement && m.placement.done;
    const rows = [];
    if (m.mmr == null) rows.push(kv(t(L("Bilanz", "Record")), "–"), kv(t(L("Platzierung", "Placement")), `0 / ${(m.placement && m.placement.of) || v.placements || 10}`));
    else {
      rows.push(kv(t(L("Bilanz", "Record")), `${m.w} – ${m.l}`));
      if (!placed) rows.push(kv(t(L("Platzierung", "Placement")), `${m.placement.played} / ${m.placement.of}`));
      rows.push(
        m.streak < 0
          ? kv(t(L("Niederlagen in Folge", "Losses in a row")), String(-m.streak), "down")
          : kv(t(L("Siege in Folge", "Wins in a row")), String(m.streak > 0 ? m.streak : 0), m.streak > 0 ? "up" : "")
      );
      if (placed) rows.push(kv(t(L("Bestwert", "Peak")), m.peakRank ? `${nf(m.peak)} · ${rankLabel(m.peakRank.tier, m.peakRank.div)}` : nf(m.peak)));
      if (placed && m.pos) rows.push(kv(t(L("Weltweit", "Worldwide")), `#${nf(m.pos)}${m.regionPos ? ` · #${nf(m.regionPos)} ${REGION[m.region] || ""}` : ""}`));
    }
    return h(
      "div",
      { class: "rk-side" },
      h("div", { class: "rk-side-h" }, ctx.icon ? ctx.icon("chart", 18) : null, h("b", null, t(L("{m} · Statistik", "{m} · Stats"), { m: MODE[mode] }))),
      rows
    );
  }

  const dayOf = (iso) => {
    const x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    return x ? Math.round(Date.UTC(Number(x[1]), Number(x[2]) - 1, Number(x[3])) / 86400000) : null;
  };
  /** the right card: the season with a countdown to its end (and how much of it has passed), the streak bonus, the season reward */
  function bonusCard(v, mode) {
    const m = v.modes[mode] || {};
    const s = v.ranked;
    const r = s && s.reward;
    const pct = r && r.next != null ? Math.round((100 * r.wins) / r.of) : 100;
    let count = null;
    if (s) {
      const a = dayOf(s.start);
      const b = dayOf(s.end);
      const now = dayOf(v.today);
      const done = a != null && b != null && now != null && b > a ? Math.max(0, Math.min(1, (now - a) / (b - a))) : null;
      count = h(
        "div",
        { class: "rk-count" },
        s.end == null
          ? h("div", { class: "rk-count-n" }, h("b", { class: "small" }, t(s.cycle === "career" ? L("Endet mit der Karriere-Saison", "Ends with the career season") : L("Ohne Ende", "No end"))))
          : h(
              "div",
              { class: "rk-count-n" },
              s.left === 0 ? h("b", null, t(L("Heute", "Today"))) : [h("b", null, String(s.left)), h("span", null, t(s.left === 1 ? L("Tag übrig", "day left") : L("Tage übrig", "days left")))],
              h("small", null, t(L("bis {date}", "until {date}"), { date: dateLabel(s.end) }))
            ),
        done != null ? h("div", { class: "rk-prog season", title: t(L("{n} % der Saison vorbei", "{n} % of the season over"), { n: Math.round(done * 100) }) }, h("i", { style: `width:${Math.round(done * 100)}%` })) : null
      );
    }
    return h(
      "div",
      { class: "rk-side" },
      h("div", { class: "rk-side-h" }, ctx.icon ? ctx.icon("calendar", 18) : null, h("b", null, s ? `${t(L("Saison", "Season"))} ${s.n}` : t(L("Saison", "Season"))), s && s.rewards ? h("button", { type: "button", class: "rk-side-tag rk-rw-btn", "data-focus-key": "ranked/rewards", onclick: () => openRewards(s) }, ctx.icon ? ctx.icon("medal", 16) : null, t(L("Belohnungen", "Rewards"))) : s && s.end ? h("small", { class: "rk-side-tag" }, t(L("Soft Reset danach", "Soft reset after"))) : null),
      count,
      h(
        "div",
        { title: t(BONUS_HOW) },
        m.bonus ? kv(t(L("Serien-Bonus", "Streak bonus")), `+${m.bonus} MMR`, "gold") : kv(t(L("Serien-Bonus", "Streak bonus")), t(L("ab 3 Siegen in Folge", "from 3 wins in a row")), "faint")
      ),
      r
        ? h(
            "div",
            { class: "rk-side-reward", title: t(REWARD_HOW) },
            kv(
              r.tier != null ? t(L("Saison-Belohnung · {lvl}", "Season reward · {lvl}"), { lvl: levelName(r.tier) }) : t(L("Saison-Belohnung", "Season reward")),
              r.next != null ? `${r.wins} / ${r.of}` : t(L("Max", "Max"))
            ),
            h("div", { class: "rk-prog" }, h("i", { style: `width:${pct}%` })),
            r.next != null ? h("small", null, t(L("Siege bis {next}", "Wins to {next}"), { next: levelName(r.next) })) : null
          )
        : null
    );
  }

  /**
   * The season's rewards in a card (the button on the season card): every reward level with its emblem, what it
   * takes, the season title it gives and the colour it gives the tracker titles, shown on one of the user's own
   * trackers ("TORE: 72"); top 100 and #1 below. What is reached is marked.
   */
  function openRewards(s) {
    const rw = s && s.rewards;
    if (!rw) return;
    const TIER_OF = { gold: 6, diamond: 12, champion: 15, gc: 18, ssl: 21 };
    const paint = (x) => {
      const st = {};
      if (/^[0-9A-Fa-f]{6}$/.test(x.color || "")) st.color = "#" + x.color;
      if (/^[0-9A-Fa-f]{6}$/.test(x.glow || "") && x.glow !== "000000") st["--rw-glow"] = "#" + x.glow;
      return st;
    };
    const plate = (text, x, kind) => h("span", { class: ["rk-rw-plate", kind, x.glow && x.glow !== "000000" ? "glow" : ""], style: paint(x) }, text);
    const row = (r) =>
      h(
        "div",
        { class: ["rk-rw-row", r.got ? "got" : ""] },
        r.level != null ? emblem(TIER_OF[r.id], 44) : h("span", { class: "rk-rw-top" }, r.id === "top1" ? "#1" : r.id === "top10" ? "10" : "100"),
        h(
          "div",
          { class: "rk-rw-what" },
          h(
            "b",
            null,
            r.level != null ? levelName(TIER_OF[r.id]) : t(r.id === "top1" ? L("Nummer 1", "Number 1") : r.id === "top10" ? L("Top 10", "Top 10") : L("Top 100", "Top 100"))
          ),
          h("small", { class: "rk-faint" }, t(r.need))
        ),
        h(
          "div",
          { class: "rk-rw-gets" },
          r.title ? plate(r.title.text, r.title, "title") : null,
          r.tracker && rw.sample ? plate(rw.sample, r.tracker, "tracker") : null
        ),
        h("span", { class: "rk-rw-state" }, r.got ? t(L("Erreicht", "Reached")) : "")
      );
    ctx.ui.overlay({
      kind: "wide",
      kicker: L("Ranked", "Ranked"),
      title: { de: `Saison ${s.n} · Belohnungen`, en: `Season ${s.n} · Rewards` },
      dismiss: true,
      render: (body) =>
        body.append(
          h(
            "div",
            { class: "rk-rw" },
            h(
              "p",
              { class: "rk-note" },
              t(L("Wie in Rocket League: Siege in einem Rang bringen seine Stufe. Am Saisonende gibt es die Belohnungen der erreichten Stufe und deines Platzes: einen Titel und eine Farbe für alle deine Zähler-Titel. Danach Soft Reset.", "Like Rocket League: wins at a rank earn its level. At the season's end you get the rewards of the level you reached and of your place: a title and a colour for all your tracker titles. Then a soft reset."))
            ),
            h("div", { class: "rk-rw-list" }, rw.rows.map(row))
          )
        ),
    });
  }

  /**
   * In a friend's co-op party (this hub is the friend): the host searches, the numbers are the host's career's (the one
   * truth, so both screens show the same MMR). No search of our own here: it would be a game of this career alone.
   */
  function friendCenter(v) {
    const fp = v.coopFriend;
    const me = (fp.mates || []).find((x) => x.you) || null;
    const PH = {
      idle: L("Warte, bis {host} die Suche startet.", "Waiting for {host} to start the search."),
      searching: L("{host} sucht Gegner …", "{host} is looking for opponents …"),
      found: L("Match gefunden. Gleich geht es los.", "Match found. It starts in a moment."),
      starting: L("Das Match startet: Rocket League öffnet bei euch beiden.", "The match is starting: Rocket League opens for both of you."),
      playing: L("Ihr spielt in Rocket League.", "You are playing in Rocket League."),
      result: L("Das Spiel ist vorbei. Warte auf das nächste.", "The game is over. Waiting for the next one."),
    };
    const row = (x) =>
      h(
        "div",
        { class: ["rk-fp-row", x.you && "you"] },
        emblem(x.tier != null ? x.tier : -1, 34),
        h("b", null, x.name || "?"),
        h("small", { class: "rk-faint" }, [x.host ? "Host" : x.you ? t(L("Du", "You")) : null, x.mmr != null ? `${rankLabel(x.tier, x.div)} · ${nf(x.mmr)} MMR` : null].filter(Boolean).join(" · ")),
        h("span", { class: ["rk-fp-game", x.game === "ready" ? "ok" : ""] }, t(COOP_GAME[x.game] || COOP_GAME.off))
      );
    return h(
      "div",
      { class: "rk-center rk-fp" },
      h("div", { class: "rk-arc", "aria-hidden": "true" }),
      h("div", { class: "rk-center-e" }, emblem(me && me.tier != null ? me.tier : -1, 150)),
      h("div", { class: "rk-center-r" }, t(L("Party von {host} · {m}", "{host}'s party · {m}"), { host: fp.host || "?", m: fp.mode === 3 ? "3v3" : "2v2" })),
      me && me.mmr != null ? h("div", { class: "rk-center-m" }, h("b", null, nf(me.mmr)), " MMR") : null,
      h("div", { class: "rk-fp-list" }, (fp.mates || []).map(row)),
      h("small", { class: "rk-why" }, t(PH[fp.phase] || PH.idle, { host: fp.host || "?" })),
      h("small", { class: "rk-faint" }, t(L("Die MMR zählt in der Karriere von {host}: beide Bildschirme zeigen dieselben Zahlen.", "The MMR counts in {host}'s career: both screens show the same numbers."), { host: fp.host || "?" })),
      // your own Rocket League: the host's search waits for it; opened by the hub when you joined, else from here
      (fp.game && fp.game.state) !== "ready"
        ? h(
            "button",
            { class: "rk-go", "data-focus-key": "ranked/fp/game", disabled: (fp.game && fp.game.state) === "starting" || null, onclick: async () => (await ctx.invoke("coopGame").catch(() => null), refresh()) },
            ctx.icon ? ctx.icon("play", 18) : null,
            (fp.game && fp.game.state) === "starting" ? t(L("Rocket League startet …", "Rocket League is starting …")) : (fp.game && fp.game.state) === "failed" ? t(L("Rocket League nochmals öffnen", "Open Rocket League again")) : t(L("Rocket League öffnen", "Open Rocket League"))
          )
        : null,
      fp.game && fp.game.state === "failed" && fp.game.why ? h("small", { class: "rk-why" }, t(COOP_WHY[fp.game.why] || L("Rocket League ging nicht auf: {why}", "Rocket League did not open: {why}"), { why: fp.game.why })) : null,
      fp.game && fp.game.state === "busy" ? h("small", { class: "rk-why" }, t(L("Dein Rocket League ist noch in einem Spiel: geh ins Hauptmenü.", "Your Rocket League is still in a game: go to the main menu."))) : null,
      h("button", { class: "rk-sim", "data-focus-key": "ranked/fp/leave", onclick: async () => (await ctx.invoke("coopLeave").catch(() => null), refresh()) }, t(L("Party verlassen", "Leave the party")))
    );
  }

  /** the friend's own search in the host's career (its shared queue): a mode and "Search", like ranked anywhere;
   *  whoever of the career searches the same mode near your MMR may land in your match, with you or against you */
  let friendMode = 2;
  let queueClock = null;
  function friendQueue(fp) {
    const ready = (fp.game && fp.game.state) === "ready";
    const q = fp.queue;
    if (q && q.phase === "searching") {
      const secs = () => Math.max(0, Math.floor((Date.now() - (Number(q.since) || Date.now())) / 1000));
      const clock = h("b", { class: "rk-fp-clock" }, `${Math.floor(secs() / 60)}:${String(secs() % 60).padStart(2, "0")}`);
      if (queueClock) clearInterval(queueClock);
      queueClock = setInterval(() => {
        if (!clock.isConnected) return clearInterval(queueClock);
        clock.textContent = `${Math.floor(secs() / 60)}:${String(secs() % 60).padStart(2, "0")}`;
      }, 1000);
      return h(
        "div",
        { class: "rk-fp-search" },
        h("span", { class: "rk-fp-searching" }, t(L("Suche {m} läuft", "Searching {m}"), { m: `${q.mode}v${q.mode}` }), " ", clock),
        h("button", { class: "rk-vs-b", "data-focus-key": "ranked/fp/unqueue", onclick: async () => (await ctx.invoke("coopUnqueue").catch(() => null), refresh()) }, t(L("Abbrechen", "Cancel")))
      );
    }
    const pill = (m) => h("button", { class: ["rk-vs-b", m === friendMode && "on"], "data-focus-key": `ranked/fp/mode/${m}`, "aria-pressed": String(m === friendMode), onclick: () => ((friendMode = m), drawPlay()) }, `${m}v${m}`);
    return h(
      "div",
      { class: "rk-fp-search" },
      h("div", { class: "rk-vs" }, [1, 2, 3].map(pill)),
      h(
        "button",
        {
          class: "rk-go",
          "data-focus-key": "ranked/fp/queue",
          disabled: !ready || null,
          onclick: async () => {
            const r = await ctx.invoke("coopQueue", { mode: friendMode }).catch(() => null);
            if (!r || !r.ok) ctx.ui.toast(t(L("Die Suche ging nicht los.", "The search did not start.")), "error");
            refresh();
          },
        },
        ctx.icon ? ctx.icon("play", 18) : null,
        t(L("Suchen · {m}", "Queue · {m}"), { m: `${friendMode}v${friendMode}` })
      ),
      !ready ? h("small", { class: "rk-faint" }, t(L("Dein Rocket League muss bereit sein.", "Your Rocket League has to be ready."))) : null
    );
  }

  function stageCenter(v, mode) {
    if (v.coopFriend && v.coopFriend.kind !== "career") return friendCenter(v);
    const m = v.modes[mode] || {};
    const placed = m.placement && m.placement.done;
    const tier = placed ? m.tier : -1;
    const rl = (v.rl && v.rl[mode]) || { ok: false, why: "game" };
    const simsLeft = Math.max(0, (v.simCap || 0) - (v.sims || 0));
    // a co-op friend in the party: both play in Rocket League; the search waits until their game is ready
    const coopMates = v.party ? v.party.mates.filter((m) => m.coop) : [];
    // in a party 1v1 is closed (like the game: a party queues the team modes)
    const solo = !!v.party && (mode === 1 || (mode === 2 && v.party.size >= 3) || (mode === 3 && v.party.blocked3));
    const waitFor = coopMates.find((m) => !coopReady(m));
    const coopWait = !solo && waitFor ? t(L("Warte auf {name}: {state}", "Waiting for {name}: {state}"), { name: waitFor.name, state: coopLine(waitFor) }) : null;
    const why = solo ? errText(mode === 1 ? "party1" : mode === 3 ? "partyRanks" : "party2") : coopWait || (!rl.ok && !coopMates.length ? errText(rl.why) : null);
    return h(
      "div",
      { class: "rk-center" },
      h("div", { class: "rk-arc", "aria-hidden": "true" }),
      h("div", { class: "rk-center-e" }, emblem(tier, 190)),
      h("div", { class: "rk-center-r" }, placed ? rankLabel(m.tier, m.div) : m.mmr == null ? t(L("Noch nicht gespielt", "Not played yet")) : t(L("Platzierung {a}/{b}", "Placement {a}/{b}"), { a: m.placement.played, b: m.placement.of })),
      placed
        ? h("div", { class: "rk-center-m" }, h("b", null, nf(m.mmr)), " MMR")
        : m.mmr != null
        ? h("div", { class: "rk-pips" }, [...Array(m.placement.of).keys()].map((i) => h("i", { class: i < m.placement.played ? "on" : "" })))
        : h("div", { class: "rk-center-m" }, t(L("10 Platzierungsspiele bis zu deinem Rang", "10 placement matches to your rank"))),
      // how you play is chosen here, before the search (like the game: the button starts the search): in Rocket
      // League; the quick sim is the quiet link under it, with its daily cap
      h(
        "button",
        { class: "rk-go", "data-focus-key": `ranked/queue/${mode}`, disabled: (!rl.ok && !coopMates.length) || solo || !!waitFor, onclick: () => queue(mode, null, "rl") },
        ctx.icon ? ctx.icon(v.party && !solo ? "users" : "play", 18) : null,
        v.party && !solo ? t(L("Mit {name} suchen", "Queue with {name}"), { name: v.party.name }) : t(L("Matchmaking starten", "Start matchmaking"))
      ),
      coopMates.length
        ? h("small", { class: "rk-sim rk-faint" }, t(L("Mit {name} in Rocket League", "With {name} in Rocket League"), { name: coopMates.map((m) => m.name).join(" & ") }))
        : h("button", { class: "rk-sim", "data-focus-key": `ranked/sim/${mode}`, disabled: simsLeft <= 0 || solo, onclick: () => queue(mode, null, "sim") }, t(L("Simulieren ({n} übrig)", "Simulate ({n} left)"), { n: simsLeft })),
      why ? h("small", { class: "rk-why" }, why) : null,
      // in a friend's career party: ranked in their career, together or against them, started from here too
      v.coopFriend && v.coopFriend.kind === "career"
        ? h("div", { class: "rk-fp-career" }, h("small", { class: "rk-faint" }, t(L("Ranked in der Karriere von {host}", "Ranked in {host}'s career"), { host: v.coopFriend.host || "?" })), friendQueue(v.coopFriend))
        : null,
      v.warn ? h("small", { class: "rk-why warn" }, t(v.warn === "burnout" ? L("Burnout droht: mach eine Pause.", "Burnout ahead: take a break.") : L("Du bist müde: jedes weitere Spiel kostet mehr.", "You are tired: every further game costs more."))) : null
    );
  }

  /** the bar at the bottom when you are a friend in someone's co-op party: who is in it, its state, leave */
  function coopFriendBar(fp) {
    const mates = (fp.mates || []).filter((m) => !m.you);
    const host = mates.find((m) => m.host) || { name: fp.host || "?" };
    const phase = {
      idle: L("Wartet, bis {name} sucht", "Waiting for {name} to search"),
      searching: L("{name} sucht ein Match", "{name} is looking for a match"),
      found: L("Match gefunden", "Match found"),
      starting: L("Das Match startet", "The match is starting"),
      playing: L("Im Match", "In a match"),
      result: L("Spiel vorbei", "Game over"),
    }[fp.phase] || L("In der Party", "In the party");
    const kind = fp.kind === "career" ? L("Karriere von {name}", "{name}'s career") : L("Ranked", "Ranked");
    return h(
      "div",
      { class: ["rk-friends", "on"] },
      h("span", { class: "rk-friends-i" }, ctx.icon ? ctx.icon("users", 26) : null),
      h(
        "div",
        { class: "rk-friends-t" },
        h("b", null, mates.length >= 2 ? t(L("Party zu dritt", "Party of three")) : t(L("Party mit {name}", "Party with {name}"), { name: host.name })),
        h("small", null, `${t(kind, { name: host.name })} · ${t(phase, { name: host.name })}`)
      ),
      h(
        "div",
        { class: "rk-friends-r" },
        mates.map((m) => h("span", { class: ["rk-av", "in", "coop", m.game === "ready" || m.host ? "ready" : "wait"], title: `${m.name}${m.host ? " · Host" : ""}` }, initials(m.name))),
        h("span", { class: ["rk-av", "in", "coop", "ready"], title: t(L("Du", "You")) }, t(L("Du", "You"))),
        h("span", { class: "rk-friends-sep" }),
        h(
          "button",
          { class: "rk-ghost big", "data-focus-key": "ranked/coopparty/leave", onclick: async () => (await ctx.invoke("coopLeave").catch(() => null), refresh()) },
          ctx.icon ? ctx.icon("exit", 17) : null,
          t(L("Party verlassen", "Leave the party"))
        )
      )
    );
  }

  /** the bar when we host a co-op party for the career's matches: who is in it (managed in the Co-op panel) */
  function coopHostBar(cp) {
    const names = cp.mates.map((m) => m.name);
    return h(
      "div",
      { class: ["rk-friends", "on"] },
      h("span", { class: "rk-friends-i" }, ctx.icon ? ctx.icon("users", 26) : null),
      h(
        "div",
        { class: "rk-friends-t" },
        h("b", null, names.length >= 2 ? t(L("Party zu dritt", "Party of three")) : t(L("Party mit {name}", "Party with {name}"), { name: names[0] })),
        h("small", null, t(L("Eure Karriere-Spiele · du bist Host. Ranked suchst du hier mit ihnen, sobald du sie in die Ranked-Party holst.", "Your career's matches · you host. For ranked, bring them into the ranked party here.")))
      ),
      h(
        "div",
        { class: "rk-friends-r" },
        h("span", { class: ["rk-av", "in", "coop", "ready"], title: t(L("Du (Host)", "You (host)")) }, t(L("Du", "You"))),
        cp.mates.map((m) => h("span", { class: ["rk-av", "in", "coop", m.game === "ready" ? "ready" : "wait"], title: `${m.name}${m.online ? "" : " · offline"}` }, initials(m.name))),
        h("span", { class: "rk-friends-sep" }),
        h("button", { class: "rk-round", "data-focus-key": "ranked/party/add", title: t(L("Mate einladen", "Invite a mate")), onclick: () => openInvite(2) }, "+")
      )
    );
  }

  /** the bar at the bottom: queue with friends (the party, friends asking to play, invite, leave) */
  function friendsBar(v) {
    // in a friend's co-op party (ranked or their career): that party, not an empty "queue with friends" (ikwy:
    // in a party the bar showed nobody)
    if (v.coopFriend) return coopFriendBar(v.coopFriend);
    // our co-op party for the career's matches (no ranked party of ours): its friends in the bar
    if (!v.party && v.coopHost && v.coopHost.kind === "career") return coopHostBar(v.coopHost);
    const p = v.parties !== false ? v.party : null;
    // co-op friends are invited without the daily count
    const canAsk = !!(v.asks && v.asks.left > 0) || Number(v.coopFriends) > 0;
    const avatar = (name, extra) => h("span", { class: ["rk-av", extra && extra.cls], title: extra && extra.title }, initials(name));
    const invite = v.invites.length && !(p && p.size >= 3) ? v.invites[0] : null;
    let sub;
    if (p) sub = [p.g ? t(L("heute {w}-{l}", "today {w}-{l}"), { w: p.w, l: p.l }) : t(L("noch kein Spiel", "no game yet")), ...p.mates.map((m) => (m.coop ? `${m.name}: ${coopLine(m)}` : t(L("{name}: Chemie {n}", "{name}: chemistry {n}"), { name: m.name, n: `${m.chem > 0 ? "+" : ""}${Math.round(m.chem || 0)}` }))), t(L("Die Party endet mit dem Tag.", "The party ends with the day."))].join(" · ");
    else if (invite) sub = t(invite.why === "again" ? L("{name} fragt auf Y: heute wieder {m}?", "{name} asks on Y: {m} again today?") : L("{name} fragt auf Y, ob du {m} spielst.", "{name} asks on Y if you want to play {m}."), { name: invite.name, m: MODE[invite.mode || 2] });
    else sub = `${t(L("Lade deine Freunde ein oder erstelle eine Gruppe.", "Invite your friends or create a group."))}${v.asks ? ` ${t(L("{n} Einladungen übrig heute.", "{n} invites left today."), { n: v.asks.left })}` : ""}`;
    return h(
      "div",
      { class: ["rk-friends", p ? "on" : ""] },
      h("span", { class: "rk-friends-i" }, ctx.icon ? ctx.icon("users", 26) : null),
      h("div", { class: "rk-friends-t" }, h("b", null, p ? (p.size >= 3 ? t(L("Party zu dritt", "Party of three")) : t(L("Party mit {name}", "Party with {name}"), { name: p.name })) : t(L("Mit Freunden queuen", "Queue with friends"))), h("small", null, [v.clanPlayer, sub].filter(Boolean).join(" · "))),
      h(
        "div",
        { class: "rk-friends-r" },
        v.parties === false
          ? null
          : !p || p.size < 3
          ? h("button", { class: "rk-round", "data-focus-key": p ? "ranked/party/third" : "ranked/party/add", title: t(p ? L("Dritten einladen", "Invite a third") : L("Mate einladen", "Invite a mate")), disabled: !canAsk, onclick: () => openInvite(p ? 3 : 2) }, "+")
          : null,
        p ? p.mates.map((m) => avatar(m.name, { cls: ["in", m.coop ? (coopReady(m) ? "coop ready" : "coop wait") : ""].join(" "), title: m.coop ? `${m.name} · Co-op · ${coopLine(m)}` : `${m.name} · ${chemLabel(m.chem)}` })) : null,
        invite
          ? h(
              "button",
              {
                class: "rk-av ask",
                "data-focus-key": `ranked/invite/${invite.pid}`,
                title: t(L("{name}: zusammen spielen", "{name}: play together"), { name: invite.name }),
                onclick: async () => {
                  const a = await call("partyInvite", { pid: invite.pid, mode: invite.mode || 2 });
                  if (a && a.yes) ctx.ui.toast(t(L("Du bist mit {name} in einer Party.", "You are in a party with {name}."), { name: a.name }));
                  refresh();
                },
              },
              initials(invite.name)
            )
          : null,
        v.parties === false ? null : h("span", { class: "rk-friends-sep" }),
        v.parties === false
          ? null
          : p
          ? h(
              "button",
              {
                class: "rk-ghost big",
                "data-focus-key": "ranked/party/leave",
                onclick: async () => {
                  const r = await call("partyLeave");
                  if (r) refresh();
                },
              },
              ctx.icon ? ctx.icon("exit", 17) : null,
              t(L("Party verlassen", "Leave the party"))
            )
          : h("button", { class: "rk-ghost big", "data-focus-key": "ranked/party/open", disabled: !canAsk, onclick: () => openInvite(2) }, ctx.icon ? ctx.icon("users", 17) : null, t(L("Gruppe erstellen", "Create a group")))
      )
    );
  }

  /** everything that is not needed to play: the day, every mode's numbers, the recent games, the seasons */
  function showHistory(v) {
    const simsLeft = Math.max(0, (v.simCap || 0) - (v.sims || 0));
    const modeRow = (mode) => {
      const m = v.modes[mode] || {};
      if (m.mmr == null) return h("div", { class: "rk-hy-m" }, h("b", null, MODE[mode]), h("span", { class: "rk-faint" }, t(L("Noch nicht gespielt", "Not played yet"))));
      const placed = m.placement && m.placement.done;
      return h(
        "div",
        { class: "rk-hy-m" },
        h("b", null, MODE[mode]),
        h("span", null, placed ? `${fmt(m.mmr)} MMR` : t(L("Platzierung {a}/{b}", "Placement {a}/{b}"), { a: m.placement.played, b: m.placement.of })),
        placed ? h("span", null, `${pos(m.pos)} ${t(L("weltweit", "worldwide"))}${m.regionPos ? ` · ${pos(m.regionPos)} ${REGION[m.region] || ""}` : ""}`) : h("span"),
        h("span", null, `${m.w}-${m.l}${m.streak ? ` · ${m.streak > 0 ? t(L("{n} S in Folge", "{n} W in a row"), { n: m.streak }) : t(L("{n} N in Folge", "{n} L in a row"), { n: -m.streak })}` : ""}`),
        h("span", { class: "rk-faint" }, placed && m.peak ? t(L("Bestwert {n}", "Peak {n}"), { n: peakText(m.peak, m.peakRank) }) : ""),
        m.bonus ? bonusChip(m.bonus, L("+{n} Bonus", "+{n} bonus")) : h("span")
      );
    };
    ctx.ui.overlay({
      kind: "wide",
      kicker: L("Ranked", "Ranked"),
      title: L("Verlauf", "History"),
      dismiss: true,
      render: (body) =>
        body.append(
          h(
            "div",
            { class: "rk-hy" },
            h(
              "div",
              { class: "rk-hy-day" },
              t(L("Heute: {g} von {n} Spielen · {s} Simulationen übrig", "Today: {g} of {n} games · {s} sims left"), { g: v.games, n: v.limit, s: simsLeft }),
              v.fatigue != null ? ` · ${t(L("Müdigkeit {n}", "Fatigue {n}"), { n: v.fatigue })}` : ""
            ),
            h("div", { class: "rk-hy-modes" }, MODES.map(modeRow)),
            h("div", { class: "rk-hy-cols" }, logPanel(v), seasonsPanel(v))
          )
        ),
    });
  }

  // ------------------------------------------------------------------ party: queue with a mate

  /** a co-op match's start, step by step (coop plugin, match.js) */
  const COOP_STEPS = [
    ["game", L("Rocket League wird vorbereitet", "Getting Rocket League ready")],
    ["lobby", L("Lobby wird geöffnet", "Opening the lobby")],
    ["joining", L("Dein Freund tritt bei", "Your friend is joining")],
    ["bots", L("Die Bots kommen", "The bots are coming")],
    ["kickoff", L("Anstoss", "Kickoff")],
  ];
  const COOP_WHY = {
    normal: L("Rocket League läuft im normalen Modus (mit Anti-Cheat). Schliess es: Der Hub startet es dann richtig.", "Rocket League runs in normal mode (with anti-cheat). Close it: the hub then starts it the right way."),
    rlbot: L("RLBot fehlt in RL Career Hub (Setup).", "RLBot is missing in RL Career Hub (Setup)."),
    plugin: L("Das BoostHub-Plugin in BakkesMod antwortet nicht. Ist BakkesMod installiert und «Editor in Rocket League» an?", "The BoostHub plugin in BakkesMod does not answer. Is BakkesMod installed and \"Editor in Rocket League\" on?"),
    anticheat: L("Easy Anti-Cheat läuft noch. Schliess Rocket League ganz und versuch es nochmals.", "Easy Anti-Cheat is still running. Close Rocket League fully and try again."),
    open: L("Rocket League liess sich nicht öffnen.", "Rocket League could not be opened."),
    lobby: L("Die Lobby ging in Rocket League nicht auf.", "The lobby did not open in Rocket League."),
    joining: L("Dein Freund kam nicht in die Lobby. Läuft sein Hub und ist er online?", "Your friend did not get into the lobby. Is their hub running and are they online?"),
    bots: L("Die Bots kamen nicht ins Spiel.", "The bots did not get into the game."),
    kickoff: L("Der Anstoss kam nicht.", "The kickoff did not come."),
    cancelled: L("Du hast den Start abgebrochen.", "You stopped the start."),
    closed: L("Der Hub wurde während des Spiels geschlossen.", "The hub was closed during the game."),
    closedFound: L("Der Hub wurde geschlossen, bevor das Spiel begann.", "The hub was closed before the game began."),
  };
  const coopWhy = (why) => {
    const w = String(why || "");
    if (w.startsWith("friend:")) return t(L("Dein Freund konnte nicht beitreten ({why}).", "Your friend could not join ({why})."), { why: w.slice(7).trim() || "?" });
    if (w === "game: closed") return t(L("Rocket League wurde geschlossen oder ist abgestürzt. Bisher zählt nichts.", "Rocket League was closed or crashed. Nothing counts so far."));
    if (w.startsWith("game:")) return t(L("Rocket League hat das Spiel beendet ({why}).", "Rocket League ended the game ({why})."), { why: w.slice(5).trim() || "?" });
    return t(COOP_WHY[w] || L("Der gemeinsame Start hat nicht geklappt.", "Starting together did not work."));
  };
  /** a co-op mate's game, as a short line */
  const COOP_GAME = {
    ready: L("bereit", "ready"),
    starting: L("startet Rocket League …", "starting Rocket League …"),
    busy: L("ist noch in einem Spiel", "is still in a game"),
    failed: L("Rocket League ging nicht auf", "Rocket League did not open"),
    off: L("Rocket League ist zu", "Rocket League is closed"),
    normal: L("Rocket League läuft ohne BoostHub-Plugin: schliessen und über den Hub öffnen", "Rocket League runs without BoostHub's plugin: close it and open it from the hub"),
  };
  const coopLine = (m) => (!m.coop ? null : !m.coop.online || !m.coop.inParty ? t(L("offline", "offline")) : t(COOP_GAME[m.coop.game] || COOP_GAME.off));
  const coopReady = (m) => !m.coop || (m.coop.online && m.coop.inParty && m.coop.game === "ready");

  const PARTY_WHY = {
    offline: L("Offline.", "Offline."),
    invited: L("Eingeladen: Antwort kommt aus dem Hub deines Freundes.", "Invited: the answer comes from your friend's hub."),
    mode: L("Er spielt diesen Modus nicht.", "He does not play this mode."),
    gap: L("Ihr liegt zu weit auseinander.", "You are too far apart."),
    tired: L("Er ist zu müde.", "He is too tired."),
    match: L("Er hat heute noch ein offizielles Spiel.", "He still has an official match today."),
    rel: L("Er hat gerade keine Lust auf dich.", "He is not in the mood for you right now."),
    busy: L("Er hat heute schon was vor.", "He has other plans today."),
    asked: L("Hat heute schon abgesagt.", "Said no today."),
    done: L("Er macht für heute Schluss.", "He calls it a night."),
    tilt: L("Nach der Niederlagenserie hat er keine Lust mehr.", "After the losing run he has had enough."),
    gone: L("Er ist nicht mehr da.", "He is gone."),
  };
  /** a BoostHub crew member's icon next to his name, in his role's colour; the role as its tooltip (the crew plugin's badge) */
  const crewBadge = (b) => {
    if (!b || !b.icon) return null;
    const el = h("span", { class: ["crew-badge", `crew-${b.role}`], style: { color: b.color }, title: `${b.tag} · ${t(L(b.de, b.en))}` });
    el.innerHTML = b.icon;
    return el;
  };
  /** the win streak bonus: a gold chip ("+2 streak bonus") with what it is in the tooltip */
  const BONUS_HOW = L("Ab dem dritten Sieg in Folge gibt es MMR extra, mit der Serie wachsend (Einstellung «Bonus für Siegesserien»).", "From the third win in a row you get extra MMR, growing with the streak (setting “Win streak bonus”).");
  const bonusChip = (n, text) => h("span", { class: "rlc-chip gold rk-bonus", title: t(BONUS_HOW) }, t(text, { n }));
  const chemLabel = (c) => {
    const x = Number(c) || 0;
    return t(x >= 50 ? L("eng", "close") : x >= 20 ? L("gut", "good") : x > -20 ? L("neutral", "neutral") : x > -50 ? L("angespannt", "tense") : L("kaputt", "broken"));
  };
  const chemChip = (c) => {
    const x = Math.round(Number(c) || 0);
    return h("span", { class: ["rlc-chip", "rk-chem", x >= 20 ? "good" : x <= -20 ? "bad" : ""] }, t(L("Chemie {n} · {w}", "Chemistry {n} · {w}"), { n: x > 0 ? `+${x}` : String(x), w: chemLabel(x) }));
  };

  // ------------------------------------------------------------------ scrims

  const BO = (n) => `Bo${n}`;
  function scrimPanel(v) {
    const sc = v.scrims;
    const rows = [];
    for (const o of sc.offers) {
      rows.push(
        h(
          "div",
          { class: "rk-scrim" },
          h("span", null, t(L("{name} ({club}) schlägt ein Scrim vor: {m} {bo} am {d}.", "{name} ({club}) proposes a scrim: {m} {bo} on {d}."), { name: o.name, club: o.club, m: MODE[o.mode], bo: BO(o.bestOf), d: o.date })),
          h(
            "div",
            { class: "rk-actions" },
            h("button", { class: "rlc-btn small gold", "data-focus-key": `ranked/scrim/yes/${o.id}`, onclick: async () => (await call("scrimAnswer", { id: o.id, yes: true })) && refresh() }, t(L("Zusagen", "Accept"))),
            h("button", { class: "rlc-btn small", "data-focus-key": `ranked/scrim/no/${o.id}`, onclick: async () => (await call("scrimAnswer", { id: o.id, yes: false })) && refresh() }, t(L("Absagen", "Decline")))
          )
        )
      );
    }
    const n = sc.next;
    if (n) {
      const rl = (v.rl && v.rl[n.mode]) || { ok: false };
      rows.push(
        h(
          "div",
          { class: ["rk-scrim", "next", n.today ? "today" : ""] },
          h("span", null, n.today ? t(L("Heute: Scrim gegen {club}, {m} {bo}.", "Today: scrim against {club}, {m} {bo}."), { club: n.club, m: MODE[n.mode], bo: BO(n.bestOf) }) : t(L("Geplant: Scrim gegen {club} am {d}, {m} {bo}.", "Planned: scrim against {club} on {d}, {m} {bo}."), { club: n.club, d: n.date, m: MODE[n.mode], bo: BO(n.bestOf) })),
          n.today && !sc.live
            ? h(
                "div",
                { class: "rk-actions" },
                h("button", { class: "rlc-btn small gold", "data-focus-key": "ranked/scrim/rl", disabled: !rl.ok || !!v.pending, onclick: () => scrimGo("rl") }, ctx.icon ? ctx.icon("play", 14) : null, t(L("In Rocket League spielen", "Play in Rocket League"))),
                h("button", { class: "rlc-btn small", "data-focus-key": "ranked/scrim/sim", disabled: !!v.pending, onclick: () => scrimGo("sim") }, t(L("Simulieren", "Simulate")))
              )
            : sc.live
            ? h("span", { class: "rlc-chip gold" }, t(L("Läuft in Rocket League", "Live in Rocket League")))
            : null
        )
      );
    }
    const last = sc.log[0];
    if (last) rows.push(h("small", { class: "rk-faint" }, t(L("Letztes Scrim: {w}-{l} gegen {club} ({bo})", "Last scrim: {w}-{l} against {club} ({bo})"), { w: last.score[0], l: last.score[1], club: last.club, bo: BO(last.bestOf) })));
    return h("div", { class: "rlc-card rk-scrims" }, h("div", { class: "rk-party-t" }, h("b", null, ctx.icon ? ctx.icon("dumbbell", 16) : null, t(L("Scrims", "Scrims"))), h("small", { class: "rk-faint" }, t(L("Training gegen andere Teams: kein MMR, keine Statistik, aber Chemie und Vertrauen beim Coach.", "Practice against other teams: no MMR, no stats, but chemistry and the coach's trust.")))), rows);
  }
  async function scrimGo(how) {
    const r = await call("scrimPlay", { how });
    if (!r) return;
    if (r.started) ctx.ui.toast(t(L("Das Scrim startet in Rocket League.", "The scrim starts in Rocket League.")));
    else showScrim(r);
    refresh();
  }
  function showScrim(r) {
    if (!r || isCard()) return;
    if (typeof RLC !== "undefined" && RLC.ingame && RLC.ingame.duel)
      return RLC.ingame.duel({
        kicker: `${t(L("Scrim", "Scrim"))} · ${MODE[r.mode]} ${BO(r.bestOf)}`,
        won: r.won,
        theirs: r.club,
        score: r.score,
        games: r.games,
        lines: [((r.effects && r.effects.chem) || []).map((c) => t(L("Chemie mit {name} jetzt {n}", "Chemistry with {name} now {n}"), { name: c.name, n: (c.chem > 0 ? "+" : "") + Math.round(c.chem) })).join(" · "), L("Kein MMR, keine Statistik. Der Coach zählt es als Vorbereitung.", "No MMR, no stats. The coach counts it as preparation.")],
      });
    const lines = (r.games || []).map((g, i) => `${t(L("Spiel {n}", "Game {n}"), { n: i + 1 })}: ${g[0]}-${g[1]}${g[2] ? " OT" : ""}`);
    ctx.ui.overlay({
      kind: "popup",
      kicker: L("Scrim", "Scrim"),
      title: r.won ? L("Scrim gewonnen", "Scrim won") : L("Scrim verloren", "Scrim lost"),
      dismiss: true,
      render: (body) =>
        body.append(
          h(
            "div",
            { class: "rk-scrim-res" },
            h("div", { class: "rk-rs-mmr" }, `${r.score[0]} - ${r.score[1]}`),
            h("div", { class: "rk-faint" }, t(L("gegen {club} · {m} {bo}", "against {club} · {m} {bo}"), { club: r.club, m: MODE[r.mode], bo: BO(r.bestOf) })),
            lines.length ? h("div", { class: "rk-faint" }, lines.join(" · ")) : null,
            ((r.effects && r.effects.chem) || []).length ? h("div", { class: "rk-party-c" }, r.effects.chem.map((c) => h("span", null, `${c.name} `, chemChip(c.chem)))) : null,
            h("small", { class: "rk-faint" }, t(L("Kein MMR, keine Statistik. Der Coach zählt es als Vorbereitung.", "No MMR, no stats. The coach counts it as preparation.")))
          )
        ),
    });
  }

  /** the list of people to invite, for 2v2 or 3v3 */
  async function openInvite(mode) {
    const r = await call("party", { mode });
    if (!r) return;
    let cur = r;
    const o = ctx.ui.overlay({
      kind: "wide",
      kicker: L("Ranked-Party", "Ranked party"),
      title: L("Wen lädst du ein?", "Who do you invite?"),
      dismiss: true,
      render: (body) => {
        const draw = () => {
          body.textContent = "";
          body.append(invitePage(cur, async (pid) => {
            const a = await call("partyInvite", { pid, mode: cur.mode });
            if (!a) return;
            if (a.pending) {
              ctx.ui.toast(t(L("Einladung an {name} geschickt. Die Antwort kommt aus dem Hub deines Freundes.", "Invite sent to {name}. The answer comes from your friend's hub."), { name: a.name }));
              o.close(null);
              refresh();
              return;
            }
            if (a.yes) {
              ctx.ui.toast(t(L("{name} ist dabei. Ab in die Queue!", "{name} is in. Off to the queue!"), { name: a.name }));
              o.close(null);
              refresh();
              return;
            }
            ctx.ui.toast(`${t(L("{name} sagt ab.", "{name} says no."), { name: a.name })} ${t(PARTY_WHY[a.why] || PARTY_WHY.busy)}`, "error");
            const next = await call("party", { mode: cur.mode }, true);
            if (next) {
              cur = next;
              draw();
            }
          }, async (m) => {
            const next = await call("party", { mode: m }, true);
            if (next) {
              cur = next;
              draw();
            }
          }));
        };
        draw();
      },
    });
  }
  function invitePage(r, ask, switchMode) {
    const groups = [
      [L("Co-op-Freunde", "Co-op friends"), (x) => x.coop],
      [L("Dein Team", "Your team"), (x) => !x.coop && x.club],
      [L("Folgen dir auf Y", "Follow you on Y"), (x) => !x.coop && !x.club && x.follows],
      [L("Ranked-Freunde und Partner", "Ranked friends and partners"), (x) => !x.coop && !x.club && !x.follows],
    ];
    // a co-op friend: a real person in their own hub (online, their game), no daily invite count
    const coopRow = (x) => {
      const ok = x.status === "ok";
      return h(
        "div",
        { class: ["rk-pi", "coop", ok ? "" : "off"] },
        emblem(x.tier, 40),
        h("div", { class: "rk-pi-t" }, h("b", null, h("span", { class: ["rk-dot", x.online ? "on" : ""] }), x.name), h("small", { class: "rk-faint" }, [t(L("Co-op", "Co-op")), x.online ? t(L("online", "online")) : t(L("offline", "offline"))].join(" · "))),
        h("div", { class: "rk-pi-s" }, x.mmr != null ? h("span", null, `${fmt(x.mmr)} MMR`) : null),
        ok
          ? h("button", { class: "rlc-btn small gold", "data-focus-key": `ranked/party/ask/${x.id}`, onclick: () => ask(x.id) }, t(L("Einladen", "Invite")))
          : h("small", { class: "rk-pi-why" }, t(PARTY_WHY[x.status] || PARTY_WHY.busy))
      );
    };
    const row = (x) => {
      if (x.coop) return coopRow(x);
      const why = [x.club ? t(L("Teamkollege", "Team-mate")) : null, x.follows ? t(L("folgt dir", "follows you")) : null, x.friend ? t(L("Freund", "friend")) : null, x.pal ? t(L("zusammen {w}-{l}", "together {w}-{l}"), { w: x.pal.w, l: x.pal.l }) : null].filter(Boolean);
      const gap = x.gap == null ? null : x.gap === 0 ? "±0" : x.gap > 0 ? `+${x.gap}` : `−${Math.abs(x.gap)}`;
      const ok = x.status === "ok";
      return h(
        "div",
        { class: ["rk-pi", ok ? "" : "off"] },
        emblem(x.tier, 40),
        h("div", { class: "rk-pi-t" }, h("b", null, x.name, crewBadge(x.crew)), h("small", { class: "rk-faint" }, [x.org || t(L("Free Agent", "Free agent")), ...why].join(" · "))),
        h(
          "div",
          { class: "rk-pi-s" },
          x.mmr != null ? h("span", null, `${fmt(x.mmr)} MMR`, gap ? h("small", { class: "rk-faint" }, ` (${gap})`) : null) : null,
          chemChip(x.chem),
          x.official && ok ? h("small", { class: "rk-faint" }, t(L("hat heute ein Spiel", "has a match today"))) : null,
          x.far3 && ok ? h("small", { class: "rk-faint", title: t(L("Zu zweit im 3v3 höchstens 3 Ränge auseinander, wie in Rocket League.", "Two in 3v3 at most 3 ranks apart, as in Rocket League.")) }, t(L("3v3 nur zu dritt", "3v3 only as a trio"))) : null
        ),
        ok
          ? h("button", { class: "rlc-btn small gold", "data-focus-key": `ranked/party/ask/${x.id}`, disabled: !(r.asks && r.asks.left > 0), onclick: () => ask(x.id) }, t(L("Einladen", "Invite")))
          : h("small", { class: "rk-pi-why" }, t(PARTY_WHY[x.status] || PARTY_WHY.busy))
      );
    };
    const parts = groups
      .map(([title, f]) => [title, r.list.filter(f)])
      .filter(([, list]) => list.length)
      .map(([title, list]) => h("div", { class: "rk-pi-g" }, h("div", { class: "rk-kicker" }, t(title)), list.map(row)));
    return h(
      "div",
      { class: "rk-pinv" },
      h(
        "div",
        { class: "rk-pinv-h" },
        h("div", { class: "rk-chips" }, [2, 3].map((m) => h("button", { class: ["rlc-btn", "small", r.mode === m ? "gold" : ""], "data-focus-key": `ranked/party/mode/${m}`, onclick: () => r.mode !== m && switchMode(m) }, MODE[m]))),
        h("small", { class: "rk-faint" }, t(L("{n} Einladungen übrig heute. Wer absagt, fragst du morgen wieder.", "{n} invites left today. Who says no, you ask again tomorrow."), { n: r.asks ? r.asks.left : 0 }))
      ),
      parts.length ? parts : h("p", { class: "rk-note" }, t(L("Noch niemand. Spiel mit Profis im Ranked, bau dir Follower auf Y auf oder spiel mit deinem Team: dann kannst du sie einladen.", "Nobody yet. Play ranked with pros, grow your followers on Y or play with your team: then you can invite them.")))
    );
  }

  // ------------------------------------------------------------------ the match screen (ours, over the game's)
  //
  // Like real ranked: how you play (Rocket League or the quick sim) is chosen on the mode card, before the search.
  // searching (at least 5 s, the queue clock runs; the only step that can be left: button, Back, Esc, Circle) ->
  // match found (both sides: name, rank, MMR, region, org or free agent, win chance, +/- MMR; a countdown, then
  // it starts by itself; no way out any more) -> loading (the game's own progress, read from its window) -> live in
  // Rocket League -> our result screen. Loading and live have one button only, "Rocket League crashed?": it does
  // nothing while the game still runs (a controller mashed in the hub window cannot stop a match). The way out of a
  // found match is a real failure (the launch failed, the game ended without a result, Rocket League is gone): then
  // "start again" or, as a last resort, the sim (it counts). For that the game's own cancel (window.hub.cancelPlay)
  // runs inside.

  /** a card window of the game (the picture it renders for Rocket League): no screens of ours there */
  const isCard = () => typeof location !== "undefined" && /[?&]card=/.test(String(location.search || ""));
  const many = (n, one, more) => t(Number(n) === 1 ? one : more, { n });
  // noClub: free agents are out of ranked (the setting), so somebody without an org is an unknown or a real player
  const orgOf = (e) => (e.org ? e.org : t(e.noClub === "real" ? L("echter Spieler", "real player") : e.noClub ? L("unbekannt", "unknown") : L("Free Agent", "Free agent")));
  const regionOf = (e) => REGION[e.region] || "";

  let ms = null; // { o, stage, v, busy, t0, until, timer, refs, err, errAt, cdUntil, cdTotal, cancelling, locking, closing }
  // the buttons of the error screen only count a moment after it opened (a button pressed over and over, e.g. a
  // controller while Rocket League closes, never starts or simulates by accident)
  const ARM_MS = 1200;

  async function freshView() {
    try {
      const v = await ctx.invoke("view");
      playView = v;
      drawPlay();
      return v;
    } catch (e) {
      return null;
    }
  }

  const howOf = (p) => (p && p.how === "sim" ? "sim" : "rl");
  /** the countdown of the match-found screen: then Rocket League starts (or the sim runs) by itself */
  function armCountdown() {
    if (!ms) return;
    const v = ms.v || {};
    const p = v.pending;
    const secs = p ? Number(p.autoStart) || 0 : 0;
    const rl = p && v.rl && v.rl[p.mode];
    if (ms.stage === "found" && secs > 0 && p && !p.started && (howOf(p) === "sim" || (rl && rl.ok))) {
      ms.cdTotal = secs * 1000;
      ms.cdUntil = Date.now() + ms.cdTotal;
    } else ms.cdUntil = null;
  }
  /** the step a queued match is in (after a window reload, from the play page) */
  function stageOf(v) {
    const p = v && v.pending;
    if (!p) return null;
    if (p.started && p.coop) return p.coop.stage === "playing" ? "live" : "loading";
    if (p.started) return hubLoad().phase === "inmatch" ? "live" : "loading";
    if (p.failed) return "error";
    return p.found ? "found" : "search";
  }
  /** the search time of the queue: from the main part (the ladder position, the hour), at least 5 s */
  /**
   * Free play while the search runs (the menu inside Rocket League): it takes the time a real queue would, or nobody got
   * to touch the ball. Back in the menu before that, the match is there in a moment. @param {boolean} yes
   */
  function searchFree(yes) {
    if (!ms || ms.stage !== "search" || ms.locking) return;
    const now = Date.now();
    ms.until = yes ? Math.max(ms.until, now + 25000 + Math.random() * 20000) : Math.min(ms.until, now + 1500 + Math.random() * 2500);
  }
  const waitOf = (v) => Math.max(5000, Number(v && v.pending && v.pending.wait) || 5000 + Math.floor(Math.random() * 4000));
  /** another match is on: one of the career or a Kick Off in Rocket League, or the game's own match window is open */
  function elsewhere() {
    const c = (ctx.game.snapshot() || {}).career;
    if (c && c.pendingMatch != null) {
      const f = (c.fixtures || []).find((x) => x && x.id === c.pendingMatch);
      if (!f || !f.rlcRanked) return true;
    }
    return typeof document !== "undefined" && !!(document.querySelector && document.querySelector("#office-root .ow-preview, #office-root .ow-seriessim, #office-root .ow-fulltime"));
  }
  /** a match that was found and not started: it says so and waits, it never lies over what the player is doing */
  let told = null;
  function waiting(v) {
    const p = v.pending;
    if (told === p.id) return;
    told = p.id;
    const against = (p.opps || []).map((x) => x && x.name).filter(Boolean).join(", ");
    ctx.ui.notify({
      kicker: L("Ranked", "Ranked"),
      title: L("Dein Ranked-Match wartet noch", "Your ranked match is still waiting"),
      text: against ? t(L("Gegen {name}. Du findest es auch unter Ranked.", "Against {name}. You find it under Ranked too."), { name: against }) : L("Du findest es auch unter Ranked.", "You find it under Ranked too."),
      action: { label: L("Zum Match", "To the match"), run: () => back() },
    });
  }
  /** back to the queued match, when there is one that has not started. @returns {Promise<boolean>} */
  async function back() {
    const v = await freshView();
    const st = v && v.pending && !v.pending.started ? stageOf(v) : null;
    if (!st) return false;
    if (elsewhere()) return ctx.ui.toast(t(L("Beende zuerst dein anderes Match.", "Finish your other match first."))), true;
    openMatch(st, v);
    holdStart();
    return true;
  }
  function holdStart() {
    if (!ms || ms.stage !== "found" || !ms.cdUntil) return;
    ms.cdUntil = null;
    drawMatch();
  }
  function openMatch(stage, v, err) {
    if (isCard()) return;
    if (!ms && (stage === "search" || stage === "found") && elsewhere()) return v && v.pending && v.pending.found ? waiting(v) : undefined;
    if (ms) {
      const was = ms.stage;
      ms.stage = stage;
      if (v) ms.v = v;
      if (err !== undefined) ms.err = err;
      if (stage === "error" && was !== "error") ms.errAt = Date.now();
      if (stage !== "found") ms.cdUntil = null;
      else if (was === "search") armCountdown();
      // only the search can be left by "back": the screen is opened again without that way out when it ends
      if ((was === "search") !== (stage === "search")) mountOverlay();
      else drawMatch();
      return;
    }
    const now = Date.now();
    ms = { stage, v, busy: false, t0: now, until: now + waitOf(v), timer: null, refs: {}, err: err || null, errAt: stage === "error" ? now : 0 };
    armCountdown();
    mountOverlay();
    ms.timer = setInterval(tickMatch, 150);
  }
  /**
   * Our screen above everything. While searching it can be dismissed ("back", Esc, Circle, the X): that leaves
   * the queue. From "match found" on it cannot: back does nothing there.
   */
  function mountOverlay() {
    const self = ms;
    const old = self.o;
    const searching = self.stage === "search";
    const o = ctx.ui.overlay({
      kind: "full",
      className: "rk-ms-ov",
      // a guest (a co-op friend) may always hide the screen: it is the host's match, nothing of it is left by that
      dismiss: searching || !!self.guest,
      render: (body) => {
        drawMatchInto(body);
        // measured once it is on the page (the first draw comes before the overlay is mounted)
        fitMatch(body);
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => fitMatch(body));
      },
      onClose: () => {
        // an overlay that was swapped for a new one, or a screen that is already gone
        if (ms !== self || self.o !== o) return;
        if (self.timer) clearInterval(self.timer);
        ms = null;
        // a guest hid it: not again for this step (the next step opens it again)
        if (self.guest) guestHidden = self.guestKey || "";
        // "back" while searching: leave the queue
        else if (!self.closing && self.stage === "search" && !self.locking) leaveQueue();
      },
    });
    self.o = o;
    if (old) old.close(null);
  }
  /**
   * The match screen never scrolls: drawn at its full size first, then, when the window is lower than it, the whole
   * screen is zoomed down to fit (at most to half; the pictures already shrink with the window's height in the CSS).
   */
  function fitMatch(body) {
    const el = body && body.querySelector ? body.querySelector(".rk-ms") : null;
    if (!el || typeof window === "undefined") return;
    el.style.zoom = "";
    el.style.setProperty("--rk-fit", "1");
    const was = el.style.minHeight;
    el.style.minHeight = "0px";
    const need = el.scrollHeight;
    el.style.minHeight = was;
    const room = window.innerHeight || 0;
    if (!need || !room || need <= room) return;
    const k = Math.max(0.5, Math.floor((room / need) * 1000) / 1000);
    el.style.zoom = String(k);
    el.style.setProperty("--rk-fit", String(k));
  }
  if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("resize", () => ms && ms.o && fitMatch(ms.o.body));
  function closeMatch() {
    if (ms) {
      ms.closing = true;
      if (ms.o) ms.o.close(null);
      if (ms && ms.timer) clearInterval(ms.timer);
    }
    ms = null;
  }
  function drawMatch() {
    if (ms && ms.o) ms.o.update();
  }

  // Why a match did not start or broke off. The game keeps that status for a moment only (it clears it in the same step
  // it writes its line at the bottom), so looking every 150 ms never saw it: the screen stayed on "Loading the match" or
  // "Live in Rocket League" for good, over everything, and no other match could be started. So the line itself is read.
  /** @type {{ at: number, msg: string } | null} */
  let gameError = null;
  try {
    ctx.hooks.around("hub:setStatus", (next, phase, msg, ...rest) => {
      if (phase === "error") {
        gameError = { at: Date.now(), msg: String(msg || "") };
        // our own screen says it: not a second time at the bottom
        if (ms && !ms.guest && (ms.stage === "loading" || ms.stage === "live")) return next(null);
      }
      return next(phase, msg, ...rest);
    });
  } catch (e) {
    /* a game version without it: the plugin's place (watchWhere) and "Match stuck?" are left */
  }
  /** the game's own launch progress (its loading screen keeps counting under ours) */
  function hubLoad() {
    const g = ctx.game;
    const S = g.snapshot() || {};
    const st = S.matchStatus || null;
    let pct = null;
    let label = null;
    try {
      const lv = g.get("loadValue");
      const ln = g.get("loadNow");
      if (typeof lv === "function" && typeof ln === "function") pct = Number(lv(ln()));
    } catch (e) {
      pct = null;
    }
    try {
      const lb = g.get("loadBar");
      const steps = g.get("LOAD_STEPS");
      const tl = g.get("tl");
      const s = lb && steps ? steps[lb.step] : null;
      if (s) label = typeof tl === "function" ? tl(s.label) : s.label;
    } catch (e) {
      label = null;
    }
    return { phase: st ? st.phase : null, msg: st ? st.msg : null, pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null, label };
  }

  function tickMatch() {
    if (!ms) return;
    // a match of the career began meanwhile: this one steps aside
    if ((ms.stage === "search" || ms.stage === "found") && !ms.busy && !ms.locking && !ms.guest && elsewhere()) return closeMatch();
    const r = ms.refs;
    if (ms.stage === "search") {
      if (r.clock) r.clock.textContent = clock(Date.now() - ms.t0);
      if (Date.now() >= ms.until && !ms.locking) lockFound();
      return;
    }
    if (ms.stage === "found") {
      if (!ms.cdUntil || ms.busy) return;
      const left = ms.cdUntil - Date.now();
      if (r.cdNum) r.cdNum.textContent = String(Math.max(0, Math.ceil(left / 1000)));
      if (r.cdFill) r.cdFill.style.width = `${Math.max(0, Math.min(100, (left / ms.cdTotal) * 100)).toFixed(1)}%`;
      if (left <= 0) {
        ms.cdUntil = null;
        startNow();
      }
      return;
    }
    if (ms.stage !== "loading" && ms.stage !== "live") return;
    // together: the steps come from the coop plugin (pushes), not from the game's own loading
    if (ms.v && ms.v.pending && ms.v.pending.coop) return;
    const x = hubLoad();
    if (x.phase === "error" && !ms.busy) {
      openMatch("error", null, x.msg || t(L("Das Spiel konnte nicht starten.", "The game could not start.")));
      return;
    }
    const failed = gameError && gameError.at >= (ms.launchAt || ms.t0) ? gameError : null;
    if (failed && !ms.busy && !ms.cancelling) {
      // a match that ran: a forfeit's result may still be on its way for a moment
      if (ms.stage === "live" && Date.now() - failed.at < 4000) return;
      gameError = null;
      if (ms.stage === "live") endedWithoutResult(failed.msg);
      else openMatch("error", null, failed.msg || t(L("Das Spiel konnte nicht starten.", "The game could not start.")));
      return;
    }
    if (x.phase === "inmatch" && ms.stage === "loading") {
      openMatch("live");
      return;
    }
    watchWhere();
    if (ms.stage === "loading") {
      if (r.fill && x.pct != null) r.fill.style.width = `${x.pct.toFixed(1)}%`;
      if (r.pct && x.pct != null) r.pct.textContent = `${Math.floor(x.pct)}%`;
      if (r.step) r.step.textContent = x.label || t(L("Wird vorbereitet", "Getting ready"));
      if (r.msg) r.msg.textContent = x.msg || "";
    }
  }
  /**
   * While a ranked match is on: where Rocket League is (our BakkesMod plugin's status, every 2 s). Once the match
   * was seen running, back in the menu (or free play, training, online) for 6 s means it is over and the game
   * recorded no result (left after a forfeit, left the match): the screen ends by itself. The plugin gone for
   * 6 s (Rocket League closed or crashed) does what "Rocket League crashed?" does. Never in a co-op match.
   * "Seen running" is only what the game itself says about this match (r.match): right after a start Rocket League
   * still stands in the last match's arena, and the loading screen after it looks like the menu. Taken for a match
   * that was left, the game stopped recording, and a match played to the end had no result (PaLeRider).
   */
  const WHERE_EVERY = 2000;
  const WHERE_OUT = 3;
  /** loaded, but not every car was there yet: longer (the game itself gives up after 90 s and closes Rocket League) */
  const WHERE_OUT_LOADED = 15;
  /** "Match stuck?" while the match still loads: this long the answer is to wait */
  const LOAD_PATIENCE = 120000;
  const OUT_OF_MATCH = new Set(["menu", "freeplay", "training", "online"]);
  async function watchWhere() {
    const self = ms;
    if (!self || self.busy || self.cancelling) return;
    const watch = self.watch || (self.watch = {});
    if (watch.whereBusy) return;
    if (Date.now() - (watch.whereAt || 0) < WHERE_EVERY) return;
    watch.whereAt = Date.now();
    watch.whereBusy = true;
    let r = null;
    try {
      r = await ctx.invoke("liveWhere");
    } catch (e) {
      r = null;
    }
    watch.whereBusy = false;
    if (ms !== self || self.watch !== watch || self.cancelling || !r || r.coop || !r.started || (self.stage !== "loading" && self.stage !== "live")) return;
    if (r.plugin && r.where === "offline-match") {
      if (r.match) watch.seenIn = true;
      if (r.match === "live") watch.live = true;
      watch.outN = 0;
      watch.goneN = 0;
      return;
    }
    if (!watch.seenIn) return;
    watch.outN = r.plugin && OUT_OF_MATCH.has(r.where) ? (watch.outN || 0) + 1 : 0;
    watch.goneN = r.plugin ? 0 : (watch.goneN || 0) + 1;
    if ((watch.outN || 0) >= (watch.live ? WHERE_OUT : WHERE_OUT_LOADED)) {
      watch.outN = 0;
      endedWithoutResult();
    } else if ((watch.goneN || 0) >= WHERE_OUT) {
      watch.goneN = 0;
      crashed(true);
    }
  }
  /**
   * The match is over in Rocket League but the game recorded no result: our screen stops it the game's own way.
   * A forfeit counts from the plugin's report (the result screen comes); otherwise nothing counts so far and the
   * error screen offers to start it again or simulate it.
   */
  async function endedWithoutResult(why) {
    if (!ms || ms.busy || ms.cancelling) return;
    ms.cancelling = true;
    let ok = false;
    try {
      ok = await stopLive(true);
    } finally {
      if (ms) ms.cancelling = false;
    }
    const v = await freshView();
    if (!ms) return;
    if (!v || !v.pending) closeMatch();
    else if (ok && !v.pending.started) openMatch("error", v, why || t(L("Das Match wurde abgebrochen. Klicke auf «Erneut starten», um es neu zu laden.", "Match aborted. Click Start again to relaunch the match.")));
  }
  const clock = (ms0) => {
    const s = Math.max(0, Math.floor(ms0 / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  // the match-found screen is laid out like the game's Kick Off screen: you on the left, the opponents on the right,
  // two big cards with a few facts about each player, the VS and the stakes in the middle, a big start at the bottom
  const shortCount = (n) => (n >= 1e6 ? `${(Math.round(n / 1e5) / 10).toString()}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
  const recOf = (r) => (Array.isArray(r) && r[0] + r[1] > 0 ? `${r[0]}:${r[1]}` : "–");
  const streakShort = (n) => (!n ? "–" : n > 0 ? t(L("{n} S", "{n} W"), { n }) : t(L("{n} N", "{n} L"), { n: -n }));
  function statRow(items) {
    return h("div", { class: "rk-pb-stats" }, items.map(([k, v, cls, sub]) => h("div", { class: ["rk-pb-stat", cls || ""] }, h("small", null, k), h("b", null, v), sub ? h("small", { class: "rk-pb-sub" }, sub) : null)));
  }
  function playerBlock(e, role, big) {
    const placed = e.tier != null && e.tier >= 0;
    const rankText = placed ? rankLabel(e.tier, e.div) : e.placement ? t(L("Platzierung {a}/{b}", "Placement {a}/{b}"), { a: e.placement.played, b: e.placement.of }) : t(L("Nicht platziert", "Unranked"));
    const third =
      role === "me"
        ? [t(L("Serie", "Streak")), streakShort(e.streak), e.streak > 0 ? "up" : e.streak < 0 ? "down" : ""]
        : [role === "opp" ? t(L("Gegen dich", "Vs you")) : t(L("Zusammen", "Together")), recOf(e.rec)];
    const regLabel = regionOf(e);
    const worldLabel = e.worldPos == null ? null : t(L("#{w} weltweit", "#{w} world"), { w: fmt(e.worldPos) });
    const posSub =
      e.worldPos != null
        ? e.regionPos != null && regLabel
          ? h("span", { style: { display: "block", lineHeight: "1.25", textAlign: "center" } }, worldLabel, h("br"), `#${fmt(e.regionPos)} ${regLabel}`)
          : worldLabel
        : null;
    const stats = statRow([["MMR", fmt(e.mmr), "", posSub], [t(L("Bestwert", "Peak")), e.peak != null ? fmt(e.peak) : "–", "", e.peakRank ? rankLabel(e.peakRank.tier, e.peakRank.div) : null], third]);
    const tags = h(
      "div",
      { class: "rk-pb-tags" },
      regionOf(e) ? h("i", null, regionOf(e)) : null,
      h("i", { class: e.org ? "org" : "fa" }, orgOf(e)),
      e.kind === "p" && e.age ? h("i", null, t(L("{n} Jahre", "{n} yrs"), { n: e.age })) : null,
      e.kind === "c" && e.creator && e.creator.followers ? h("i", null, t(L("{n} Follower", "{n} followers"), { n: shortCount(e.creator.followers) })) : null,
      e.party ? h("i", { class: "party" }, t(L("Party", "Party"))) : null,
      e.tilt ? h("i", { class: "chem down" }, t(L("tilted", "tilted"))) : null,
      e.met ? h("i", { class: "party" }, t(L("wieder zusammen", "together again"))) : null,
      role === "mate" && e.chem != null && Math.abs(e.chem) >= 10 ? h("i", { class: e.chem > 0 ? "chem up" : "chem down" }, t(L("Chemie {n}", "Chemistry {n}"), { n: e.chem > 0 ? `+${Math.round(e.chem)}` : Math.round(e.chem) })) : null
    );
    let extra = null;
    if (role === "me" && Array.isArray(e.hist) && e.hist.length) extra = h("div", { class: "rk-pb-x" }, h("span", null, t(L("Form", "Form"))), h("span", { class: "rk-pb-form" }, e.hist.slice(0, 5).map((x) => h("i", { class: x ? "w" : "l" }))));
    else if (role !== "me" && e.trend) extra = h("div", { class: ["rk-pb-x", e.trend > 0 ? "up" : "down"] }, t(e.trend > 0 ? L("▲ {n} MMR zuletzt", "▲ {n} MMR lately") : L("▼ {n} MMR zuletzt", "▼ {n} MMR lately"), { n: Math.abs(e.trend) }));
    else if (role !== "me" && e.games != null) extra = h("div", { class: "rk-pb-x" }, many(e.games, L("{n} Spiel diese Saison", "{n} game this season"), L("{n} Spiele diese Saison", "{n} games this season")));
    return h(
      "div",
      { class: ["rk-pb", big ? "big" : "row", e.kind === "p" ? "pro" : e.kind === "c" ? "creator" : "", role] },
      h("div", { class: "rk-pb-e" }, emblem(placed ? e.tier : -1, big ? 124 : 56)),
      h("div", { class: "rk-pb-t" }, h("b", { class: "rk-pb-n" }, e.name || "?", crewBadge(e.crew)), h("span", { class: "rk-pb-r" }, rankText), tags),
      stats,
      extra
    );
  }
  function ghostBlock(big) {
    return h("div", { class: ["rk-pb", big ? "big" : "row", "ghost"] }, h("div", { class: "rk-pb-e" }, emblem(-1, big ? 124 : 76)), h("div", { class: "rk-pb-t" }, h("b", { class: "rk-pb-n" }, "?"), h("span", { class: "rk-pb-r" }, "···")));
  }
  function sideCard(side, title, sub, blocks) {
    return h("div", { class: ["rk-sd", side, blocks.length > 1 ? "team" : "solo"] }, h("div", { class: "rk-sd-h" }, h("b", null, title), sub ? h("small", null, sub) : null), h("div", { class: "rk-sd-b" }, blocks));
  }

  function vsBlock(p, hidden) {
    const me = p.me || { name: t(L("Du", "You")), mmr: p.userMmr, tier: -1, kind: "u" };
    const big = p.mode === 1;
    const avg = (list) => Math.round(list.reduce((a, e) => a + (Number(e.mmr) || 0), 0) / Math.max(1, list.length));
    const mineList = [me, ...p.mates];
    const mine = sideCard("mine", p.blueName || t(big ? L("Du", "You") : L("Dein Team", "Your team")), big ? null : t(L("Ø {n} MMR", "avg {n} MMR"), { n: fmt(avg(mineList)) }), [playerBlock(me, "me", big), ...p.mates.map((e) => playerBlock(e, "mate", big))]);
    const theirs = sideCard(
      "theirs",
      (!hidden && p.orangeName) || t(L("Gegner", "Opponents")),
      hidden || big ? null : t(L("Ø {n} MMR", "avg {n} MMR"), { n: fmt(avg(p.opps)) }),
      hidden ? p.opps.map(() => ghostBlock(big)) : p.opps.map((e) => playerBlock(e, "opp", big))
    );
    return h(
      "div",
      { class: ["rk-ms-vs", hidden ? "searching" : ""] },
      mine,
      h(
        "div",
        { class: "rk-ms-mid" },
        h("b", { class: "rk-ms-vs-t" }, "VS"),
        hidden
          ? null
          : [
              h("div", { class: "rk-ms-chance" }, h("span", null, t(L("Siegchance", "Win chance"))), h("b", null, `${p.chance}%`)),
              h("div", { class: "rk-ms-cbar" }, h("i", { style: { width: `${Math.max(4, Math.min(96, p.chance))}%` } })),
              h("div", { class: "rk-ms-stakes" }, h("span", { class: "up" }, `${sign(p.winGain)}`), h("small", null, "MMR"), h("span", { class: "down" }, `${sign(p.lossCost)}`)),
              p.party && p.party.mmr ? h("div", { class: "rk-ms-air", title: t(L("Gewichtet zum stärksten Spieler der Party, wie in Rocket League.", "Weighted towards the party's strongest player, as in Rocket League.")) }, t(L("Party-MMR {n}: danach wurde gesucht", "Party MMR {n}: the search went by it"), { n: fmt(p.party.mmr) })) : null,
              p.streakBonus ? h("div", { class: "rk-ms-bonus" }, bonusChip(p.streakBonus, L("davon +{n} Serien-Bonus", "incl. +{n} streak bonus"))) : null,
              p.air ? h("div", { class: "rk-ms-air" }, t(L("Dünne Luft an der Spitze: Siege bringen weniger, Niederlagen kosten mehr.", "Thin air at the top: wins bring less, losses cost more."))) : null,
              p.favourite ? h("div", { class: "rk-ms-air" }, t(L("Auf deiner Höhe sucht kaum jemand: ihr seid Favorit. Ein Sieg bringt wenig, eine Niederlage kostet mehr.", "Hardly anyone at your level is searching: you are the favourites. A win brings little, a loss costs more."))) : null,
            ],
        h("div", { class: "rk-ms-mode" }, `${MODE[p.mode]} · ${t(MODE_NAME[p.mode])}`)
      ),
      theirs
    );
  }

  /** the search radar: our picture, turning slowly (still in the performance mode); drawn rings without it */
  function radar(small) {
    const u = art("ranked/searching.png");
    if (u) return h("div", { class: ["rk-search-art", small ? "small" : ""] }, h("img", { src: u, alt: "", draggable: "false", decoding: "async" }));
    return h("div", { class: ["rk-radar", small ? "small" : ""] }, h("i"), h("i"), h("i"));
  }
  function drawMatchInto(body) {
    if (!ms) return;
    ms.refs = {};
    const v = ms.v || {};
    const p = v.pending;
    if (!p) {
      body.append(h("div", { class: "rk-ms" }, h("p", { class: "rk-note" }, t(L("Kein Spiel in der Queue.", "No game in the queue."))), h("div", { class: "rk-ms-actions" }, h("button", { class: "rlc-btn", "data-focus-key": "ranked/ms/close", onclick: () => closeMatch() }, t(L("Schliessen", "Close"))))));
      return;
    }
    const stage = ms.stage;
    const how = howOf(p);
    if (typeof RLC !== "undefined" && RLC.ingame && RLC.ingame.match && RLC.ingame.match(body, { stage, v, p, how, free: searchFree, t0: ms.t0, cdUntil: ms.cdUntil, cdTotal: ms.cdTotal, busy: !!ms.busy, guest: ms.guest ? { host: (p.guest && p.guest.host) || "Host", hide: () => closeMatch() } : null, coop: p.coop && !ms.guest ? { steps: COOP_STEPS, why: coopWhy, drop: coopDrop, stop: coopStop } : null, load: hubLoad, err: ms.err, go: () => startNow(), stuck: () => crashed(), again: (/** @type {string} */ x) => ms && Date.now() - (ms.errAt || 0) >= ARM_MS && recover(x) })) return;
    const titles = {
      search: L("Suche Gegner", "Searching for opponents"),
      found: L("Match gefunden", "Match found"),
      loading: L("Rocket League lädt", "Rocket League is loading"),
      live: L("Live in Rocket League", "Live in Rocket League"),
      error: L("Kein Ergebnis gewertet", "No result recorded"),
      restart: L("Einen Moment", "One moment"),
      simulating: L("Wird simuliert", "Simulating"),
    };
    const top = h(
      "div",
      { class: "rk-ms-top" },
      h("div", { class: "rk-kicker" }, `Ranked · ${MODE[p.mode]} · ${t(MODE_NAME[p.mode])}${how === "sim" ? ` · ${t(L("Simulation", "Simulation"))}` : ""}`),
      h("h2", { class: ["rk-ms-title", stage] }, stage === "live" ? h("span", { class: "rk-live-dot" }) : null, t(titles[stage] || titles.found)),
      p.group && stage !== "search"
        ? h("div", { class: "rk-ms-group" }, t(p.group.kind === "club" ? L("Bekanntes {k}: {names} von {club}", "Known {k}: {names} of {club}") : L("Bekanntes Duo: {names}, befreundet", "Known duo: {names}, friends"), { k: p.mode === 3 ? t(L("Trio", "trio")) : t(L("Duo", "duo")), names: p.group.names.join(" & "), club: p.group.club || "" }))
        : null
    );
    let mid = null;
    let acts = [];
    const rl = (v.rl && v.rl[p.mode]) || { ok: false, why: "game" };
    // no match found yet: the one step that can be left (the button, or back / Esc / Circle)
    if (stage === "search") {
      const clk = h("b", null, clock(Date.now() - ms.t0));
      ms.refs.clock = clk;
      mid = h("div", { class: "rk-ms-search" }, radar(false), h("div", { class: "rk-faint" }, t(L("Region {r} · Suche ", "Region {r} · searching "), { r: regionOf(p.me || {}) || "–" }), clk));
      acts = [h("button", { class: "rlc-btn", "data-focus-key": "ranked/ms/leave", onclick: () => leaveQueue() }, t(L("Suche abbrechen", "Cancel search")))];
    } else if (stage === "found") {
      // the countdown: it starts by itself when it runs out (setting "autoStart"; 0 = only by the button).
      // No way out here, like in the real game.
      const cdOn = !!ms.cdUntil;
      const cdNum = h("em", { class: "rk-cd-n" }, cdOn ? String(Math.max(0, Math.ceil((ms.cdUntil - Date.now()) / 1000))) : "");
      const cdFill = h("i", { style: { width: cdOn ? `${Math.max(0, Math.min(100, ((ms.cdUntil - Date.now()) / ms.cdTotal) * 100)).toFixed(1)}%` : "0%" } });
      ms.refs.cdNum = cdNum;
      ms.refs.cdFill = cdFill;
      const sim = how === "sim";
      acts = [
        h(
          "div",
          { class: ["rk-go", cdOn ? "counting" : ""] },
          h(
            "button",
            { class: "rlc-btn gold rk-go-btn", "data-focus-key": "ranked/ms/go", disabled: !!ms.busy, onclick: () => startNow() },
            ctx.icon ? ctx.icon(sim ? "forward" : "car", 22) : null,
            h("span", null, t(sim ? L("Jetzt simulieren", "Simulate now") : L("Jetzt starten", "Start now"))),
            cdOn ? cdNum : null
          ),
          h(
            "div",
            { class: "rk-cd" },
            cdOn ? h("div", { class: "rk-cd-track" }, cdFill) : null,
            h(
              "small",
              null,
              sim
                ? t(cdOn ? L("Das Spiel wird gleich simuliert.", "The game is simulated in a moment.") : L("Das Spiel wird simuliert, sobald du startest.", "The game is simulated when you start."))
                : t(cdOn ? L("Rocket League startet von selbst. Der erste Anstoss wartet, bis du im Spiel bist.", "Rocket League starts by itself. The first kickoff waits until you are in the game.") : L("Der erste Anstoss wartet, bis du im Spiel bist.", "The first kickoff waits until you are in the game."))
            ),
            p.coop ? null : h("small", { class: "rk-ms-lock" }, t(ERR.locked))
          )
        ),
      ];
      // together: the party can still leave before it is on (nothing counts); a friend who goes is noticed by itself
      if (p.coop) acts.push(h("button", { class: "rlc-btn", "data-focus-key": "ranked/ms/drop", disabled: !!ms.busy, onclick: () => coopDrop() }, t(L("Match verlassen (zählt nicht)", "Leave the match (does not count)"))));
    } else if (stage === "loading" || stage === "live" || stage === "restart" || stage === "simulating") {
      // no buttons at all: nothing to hit by accident while Rocket League starts or runs
      if (stage === "loading" && p.coop) {
        // together: the start's steps, the one running now lit, the game's own message under it
        const at = Math.max(0, COOP_STEPS.findIndex(([k]) => k === p.coop.stage));
        mid = h(
          "div",
          { class: "rk-ms-load rk-coop-steps" },
          COOP_STEPS.map(([k, label], i) => h("div", { class: ["rk-coop-step", i < at ? "done" : i === at ? "now" : ""] }, h("i"), h("span", null, t(label)), k === "joining" && p.coop.friends.length ? h("small", { class: "rk-faint" }, p.coop.friends.join(" & ")) : null)),
          p.coop.msg ? h("div", { class: "rk-faint rk-ms-msg" }, p.coop.msg) : null
        );
      } else if (stage === "loading") {
        const x = hubLoad();
        const fill = h("i", { style: { width: `${(x.pct || 0).toFixed(1)}%` } });
        const pct = h("b", null, `${Math.floor(x.pct || 0)}%`);
        const step = h("span", null, x.label || t(L("Wird vorbereitet", "Getting ready")));
        const msg = h("div", { class: "rk-faint rk-ms-msg" }, x.msg || "");
        ms.refs = { fill, pct, step, msg };
        mid = h("div", { class: "rk-ms-load" }, h("div", { class: "rk-ms-track" }, fill), h("div", { class: "rk-ms-lrow" }, step, pct), msg);
      } else if (stage === "live") {
        mid = h(
          "div",
          { class: "rk-ms-load" },
          h("p", { class: "rk-note" }, p.coop ? t(L("Ihr spielt zusammen in Rocket League. Das Ergebnis kommt hierher, sobald es vorbei ist, und zählt für euch beide.", "You are playing together in Rocket League. The result comes here the moment it ends and counts for both of you.")) : t(L("Das Spiel läuft in Rocket League. Das Ergebnis kommt hierher, sobald es vorbei ist.", "The game is on in Rocket League. The result comes here the moment it ends.")))
        );
      } else {
        mid = h("div", { class: "rk-ms-search" }, radar(true), h("p", { class: "rk-note" }, stage === "simulating" ? t(L("Das Spiel wird simuliert …", "Simulating the game …")) : t(L("Rocket League wird vorbereitet …", "Getting Rocket League ready …"))));
      }
      // Rocket League crashed (or hangs and was closed): the way out, only once the game is really gone
      if (stage === "loading" && p.coop) {
        // a start that hangs (a friend who does not come): it can be stopped, nothing counts
        acts = [h("button", { class: "rlc-btn small rk-ms-crash", "data-focus-key": "ranked/ms/stop", onclick: () => coopStop() }, t(L("Start abbrechen", "Stop the start")))];
      } else if (stage === "loading" || stage === "live") {
        acts = [h("button", { class: "rlc-btn small rk-ms-crash", "data-focus-key": "ranked/ms/crash", onclick: () => crashed() }, t(L("Hängt das Match?", "Match stuck?")))];
      }
      dropFocus();
    } else if (stage === "error" && p.coop) {
      // together: start it again, or give it up (nothing counts: a friend who could not come is no loss)
      const armed = () => ms && Date.now() - (ms.errAt || 0) >= ARM_MS;
      mid = h(
        "div",
        { class: "rk-ms-load" },
        h("p", { class: "rk-note rk-ms-err" }, ms.err || coopWhy(p.coop.why)),
        h("p", { class: "rk-faint" }, t(L("Bisher zählt nichts. Startet es nochmals zusammen, oder gebt das Spiel auf: Dann zählt es für niemanden.", "Nothing counts so far. Start it again together, or give the game up: then it counts for nobody.")))
      );
      acts = [
        h("button", { class: "rlc-btn gold", "data-focus-key": "ranked/ms/retry", disabled: !!ms.busy, onclick: () => armed() && recover("rl") }, ctx.icon ? ctx.icon("car", 16) : null, t(L("Nochmals starten", "Start again"))),
        h("button", { class: "rlc-btn", "data-focus-key": "ranked/ms/drop", disabled: !!ms.busy, onclick: () => armed() && coopDrop() }, t(L("Aufgeben (zählt nicht)", "Give up (does not count)"))),
      ];
    } else if (stage === "error") {
      // the only way out of a found match: start it again, or simulate it as a last resort (it counts)
      const armed = () => ms && Date.now() - (ms.errAt || 0) >= ARM_MS;
      mid = h(
        "div",
        { class: "rk-ms-load" },
        h("p", { class: "rk-note rk-ms-err" }, ms.err || t(L("Rocket League hat kein Ergebnis gemeldet.", "Rocket League reported no result."))),
        h("p", { class: "rk-faint" }, t(L("Bisher zählt nichts. Starte das Spiel nochmals in Rocket League. Geht das nicht, kannst du es simulieren: Das Ergebnis zählt dann wie jedes Spiel für dein MMR, auch wenn deine Simulationen für heute aufgebraucht sind.", "Nothing counts so far. Start the game again in Rocket League. If that does not work, simulate it: the result then counts for your MMR like any game, even with no quick sims left today."))),
        !rl.ok && rl.why !== "match" ? h("p", { class: "rk-note" }, errText(rl.why)) : null
      );
      acts = [
        h("button", { class: "rlc-btn gold", "data-focus-key": "ranked/ms/retry", disabled: !!ms.busy || (!rl.ok && rl.why !== "match"), onclick: () => armed() && recover("rl") }, ctx.icon ? ctx.icon("car", 16) : null, t(L("Nochmals starten", "Start again"))),
        h("button", { class: "rlc-btn", "data-focus-key": "ranked/ms/rescue", disabled: !!ms.busy, onclick: () => armed() && recover("sim") }, ctx.icon ? ctx.icon("forward", 16) : null, t(L("Simulieren (zählt)", "Simulate (counts)"))),
      ];
    }
    // a co-op friend's screen: the host's match as it is, no buttons that would steer it (only "hide")
    if (ms.guest) {
      const host = (p.guest && p.guest.host) || "Host";
      const note =
        stage === "search"
          ? L("{host} sucht ein Match. Die Suche startet und endet bei {host}.", "{host} is looking for a match. The search starts and ends with {host}.")
          : stage === "found"
          ? L("Match gefunden: {host} startet es gleich, ihr spielt zusammen in Rocket League.", "Match found: {host} starts it in a moment, you play together in Rocket League.")
          : stage === "loading"
          ? L("Das Match startet. Beim Anstoss kommt dein Rocket League nach vorne.", "The match is starting. At the kickoff your Rocket League comes to the front.")
          : L("Ihr spielt zusammen in Rocket League. Das Ergebnis kommt hierher und zählt für euch alle.", "You are playing together in Rocket League. The result comes here and counts for all of you.");
      const cd = stage === "found" && ms.cdUntil && ms.refs.cdFill ? h("div", { class: "rk-cd" }, h("div", { class: "rk-cd-track" }, ms.refs.cdFill)) : null;
      acts = [
        h("div", { class: "rk-go rk-guest" }, cd, h("small", { class: "rk-faint" }, t(note, { host }))),
        h("button", { class: "rlc-btn small", "data-focus-key": "ranked/guest/hide", onclick: () => closeMatch() }, t(L("Ausblenden", "Hide"))),
      ];
    }
    body.append(h("div", { class: ["rk-ms", stage] }, top, vsBlock(p, stage === "search"), mid, h("div", { class: "rk-ms-actions" }, acts)));
  }

  // ------------------------------------------------------------------ the co-op friend's guest screen
  // In a friend's co-op party (this hub is the friend) the host searches: this screen shows the host's match as it is
  // (coop: the host sends the view with the party), the search's clock, the opponents, the countdown, the start's
  // steps, live. It opens by itself for each step; "hide" keeps it closed until the next step.
  let guestHidden = "";
  function guestPending(fp) {
    const v = fp.view;
    const isYou = (e) => e.kind === "p" && v.you != null && e.id === v.you;
    // your own match from the host's queue (nobody of the career in it): you are its "me"
    if (v.me && v.you != null && v.me.id === v.you) {
      return {
        id: `guest:${fp.id}`,
        mode: v.mode,
        me: { ...v.me, kind: "u" },
        mates: v.mates,
        opps: v.opps,
        chance: v.chance,
        winGain: v.winGain,
        lossCost: v.lossCost,
        wait: v.wait,
        autoStart: v.autoStart,
        how: "rl",
        coop: { stage: (fp.match && fp.match.stage) || "game", msg: "", why: "", friends: [] },
        guest: { host: fp.host || "Host", at: Number(v.at) || Date.now(), own: true },
      };
    }
    // the host's queue put you among its opponents: your side is theirs and the host is on the other one
    const against = !v.mates.some(isYou) && v.opps.some(isYou);
    const own = against ? v.opps : v.mates;
    const you = own.find(isYou) || null;
    const others = own.filter((e) => e !== you);
    return {
      id: `guest:${fp.id}`,
      mode: v.mode,
      blueName:v.blueName, orangeName:v.orangeName,
      me: you ? { ...you, kind: "u" } : { name: t(L("Du", "You")), mmr: null, tier: -1, kind: "u" },
      mates: against ? others : [{ ...v.me, kind: "p" }, ...others],
      opps: against ? [{ ...v.me, kind: "p" }, ...v.mates] : v.opps,
      // the host's numbers turned round (close enough: a win for one is about the other's loss)
      chance: against ? 100 - v.chance : v.chance,
      winGain: against ? v.lossCost : v.winGain,
      lossCost: against ? v.winGain : v.lossCost,
      wait: v.wait,
      autoStart: v.autoStart,
      how: "rl",
      coop: { stage: (fp.match && fp.match.stage) || "game", msg: "", why: "", friends: [] },
      guest: { host: fp.host || "Host", at: Number(v.at) || Date.now() },
    };
  }
  function guestSync(fp) {
    if (isCard()) return;
    // the host's ranked search (also in a career party: the host may queue ranked with us)
    const live = fp && fp.view && ["searching", "found", "starting", "playing"].includes(fp.phase);
    if (!live) {
      if (ms && ms.guest) closeMatch();
      if (!fp || fp.phase === "idle" || fp.phase === "result") guestHidden = "";
      return;
    }
    if (ms && !ms.guest) return; // a screen of our own (never as a friend): it stays
    const stage = fp.phase === "searching" ? "search" : fp.phase === "found" ? "found" : fp.phase === "playing" || (fp.match && fp.match.stage === "playing") ? "live" : "loading";
    const p = guestPending(fp);
    const key = `${p.id}:${stage}`;
    if (guestHidden === key) return;
    const v = { pending: p, rl: {} };
    if (ms) {
      const was = ms.stage;
      ms.stage = stage;
      ms.v = v;
      ms.guestKey = key;
      if (stage === "found" && was !== "found") guestCountdown(p);
      if ((was === "search") !== (stage === "search")) mountOverlay();
      else drawMatch();
      return;
    }
    ms = { stage, v, busy: false, guest: true, guestKey: key, t0: p.guest.at, until: Infinity, timer: null, refs: {}, err: null, errAt: 0 };
    if (stage === "found") guestCountdown(p);
    mountOverlay();
    ms.timer = setInterval(tickMatch, 150);
  }
  /** the host's countdown on the guest's clock (the found view's birth plus the host's seconds) */
  function guestCountdown(p) {
    const secs = Number(p.autoStart) || 0;
    if (!ms || secs <= 0) return;
    ms.cdTotal = secs * 1000;
    ms.cdUntil = p.guest.at + ms.cdTotal;
  }
  async function guestLook() {
    if (isCard()) return;
    try {
      const r = await ctx.invoke("coopGuest");
      guestSync(r && r.fp);
    } catch (e) {
      /* the next push looks again */
    }
  }

  /** how: "rl" (Rocket League) or "sim" (the quick sim), chosen on the mode card before the search */
  async function queue(mode, withPid, how) {
    // one is waiting already: that one, not an error
    if (await back()) {
      const p = ms && ms.v && ms.v.pending;
      if (p && Number(p.mode) !== Number(mode)) ctx.ui.toast(t(L("Dein {m} wartet noch. Spiel oder simuliere es zuerst.", "Your {m} is still waiting. Play or simulate it first."), { m: MODE[p.mode] }));
      return;
    }
    const r = await call("queue", { mode, with: withPid, how: how === "sim" ? "sim" : "rl" });
    if (!r) return;
    const v = await freshView();
    if (v && v.pending) openMatch("search", v);
  }
  /** the search is over: the main part locks the match (no leaving from here on), then the found screen */
  async function lockFound() {
    if (!ms || ms.locking || ms.guest) return;
    const self = ms;
    self.locking = true;
    const r = await call("found", null, true);
    self.locking = false;
    if (!r) {
      // the queue is gone (a new day, the career closed)
      if (ms === self) closeMatch();
      loadPlay();
      return;
    }
    const v = await freshView();
    // the screen went in the same moment ("back" just as the search ended): the match is found, it comes back
    if (ms !== self) {
      if (!ms && v && v.pending) openMatch("found", v);
      return;
    }
    const p = v && v.pending;
    // a match for Rocket League that cannot start there any more (the bots went, the setting...): the way out of
    // a failure right away (start again, or simulate it as a last resort)
    const rl = p && v.rl && v.rl[p.mode];
    if (p && howOf(p) === "rl" && !(rl && rl.ok)) openMatch("error", v, errText(rl ? rl.why : "game"));
    else openMatch("found", v || undefined);
  }
  /** the countdown ran out, or "start now" */
  function startNow() {
    if (!ms || ms.busy || ms.stage !== "found" || ms.guest) return;
    const p = ms.v && ms.v.pending;
    if (howOf(p) === "sim") playSim(false);
    else playRL();
  }
  /** an error code of the main part (the toast of call() would say it too; here the error screen says it) */
  async function invokeCode(action, payload) {
    try {
      const r = await ctx.invoke(action, payload);
      return r && r.ok === false ? { error: r.error || "x" } : { r };
    } catch (e) {
      return { error: (e && e.message) || "x" };
    }
  }
  async function playRL() {
    if (!ms || ms.busy) return;
    ms.busy = true;
    ms.cdUntil = null;
    // Start again reuses the overlay. Only observations from this launch can end it.
    ms.watch = {};
    ms.err = null;
    ms.launchAt = Date.now();
    gameError = null;
    openMatch("loading");
    const { r, error } = await invokeCode("play", { how: "rl" });
    if (!ms || ms.cancelling) return;
    ms.busy = false;
    if (!r) {
      const v = await freshView();
      // called off (a co-op friend is not there any more): no match left, the "cancelled" push says why
      if (v && !v.pending) {
        closeMatch();
        loadPlay();
        return;
      }
      // it did not start: the match stays found, the error screen offers "start again" or the sim
      if (ms) openMatch("error", v || undefined, errText(error));
      return;
    }
    const v = await freshView();
    if (ms && v) {
      ms.v = v;
      if (!v.pending) closeMatch();
      // given up before it began (BakkesMod's setup, a drill that still runs): that came while the start was on its way
      else if (!v.pending.started && !v.pending.coop && ms.stage === "loading") {
        const why = gameError && gameError.msg;
        gameError = null;
        openMatch("error", v, why || t(L("Das Spiel konnte nicht starten.", "The game could not start.")));
      }
    }
  }
  /** rescue: the last resort after Rocket League failed (it counts, past the daily cap) */
  async function playSim(rescue) {
    if (!ms || ms.busy) return;
    ms.busy = true;
    ms.cdUntil = null;
    openMatch("simulating");
    const { r, error } = await invokeCode("play", { how: "sim", rescue: !!rescue });
    if (!ms) return;
    ms.busy = false;
    if (!r) {
      const v = await freshView();
      if (ms) openMatch("error", v || undefined, errText(error));
      return;
    }
    closeMatch();
    showResult(r);
    refresh();
  }
  /** leave the queue: only while searching (the main part refuses it once the match was found) */
  async function leaveQueue() {
    if (ms) {
      if (ms.stage !== "search" || ms.locking) return;
      ms.cdUntil = null;
    }
    const { r, error } = await invokeCode("cancel");
    if (r) {
      closeMatch();
      loadPlay();
      return;
    }
    // found in the very same moment: then it is played
    if (error === "locked") {
      const v = await freshView();
      const st = stageOf(v);
      if (st) openMatch(st, v);
    } else ctx.ui.toast(errText(error), "error");
  }
  /**
   * After a failure only: stop what the game still holds of the match (the game's own cancel, what its "Cancel
   * match" does) and keep the found match. Never offered as a button.
   */
  async function stopLive(soft = false) {
    let r = await call("cancel", { keep: true, soft: !!soft }, true);
    if (r && r.live) {
      const hub = typeof window !== "undefined" ? window.hub : null;
      if (hub && typeof hub.cancelPlay === "function") {
        try {
          const s = await hub.cancelPlay();
          if (s && typeof s === "object") ctx.game.set("S", s);
          const st = ctx.game.get("setStatus");
          if (typeof st === "function") st(null);
          ctx.game.render();
        } catch (e) {
          return false;
        }
      }
      r = await call("cancel", { keep: true }, true);
    }
    return !!r;
  }
  /**
   * "Rocket League crashed?": when the game is really gone, the match stops (nothing counts) and the error screen
   * offers to start it again or simulate it. While Rocket League still runs it says to finish or close it first, so a
   * lost match is never simply started over (in the real game a crash lets you rejoin; leaving is a loss).
   */
  async function crashed(auto) {
    if (!ms || ms.busy || ms.cancelling) return;
    let alive = true;
    try {
      const r = await ctx.invoke("alive");
      alive = !r || r.running !== false;
    } catch (e) {
      alive = true;
    }
    if (alive) {
      if (auto) return;
      // Rocket League runs, but not our match any more (back in the menu): over without a result
      let where = null;
      try {
        where = await ctx.invoke("liveWhere");
      } catch (e) {
        where = null;
      }
      if (!ms || ms.busy || ms.cancelling) return;
      // the match still loads (that looks like the menu): stopped now, it would be played without a result
      const loads = where && !where.match && !(ms.watch && ms.watch.seenIn) && Date.now() - (ms.launchAt || ms.t0) < LOAD_PATIENCE;
      if (!loads && where && where.plugin && OUT_OF_MATCH.has(where.where)) return endedWithoutResult();
      ctx.ui.toast(t(L("Rocket League läuft noch: Spiel das Match zu Ende. Hängt es, schliesse Rocket League und drücke dann nochmals hier.", "Rocket League is still running: finish the match. If it hangs, close Rocket League, then press here again.")));
      return;
    }
    ms.cancelling = true;
    let ok = false;
    try {
      ok = await stopLive();
    } finally {
      if (ms) ms.cancelling = false;
    }
    const v = await freshView();
    if (!ms) return;
    if (ms) ms.busy = false;
    if (ok && v && v.pending) openMatch("error", v, t(L("Rocket League wurde geschlossen oder ist abgestürzt. Bisher zählt nichts.", "Rocket League was closed or crashed. Nothing counts so far.")));
    else if (!v || !v.pending) closeMatch();
  }
  /** together: stop a start that hangs (nothing counts; the error screen offers to start again or give up) */
  async function coopStop() {
    if (!ms || ms.busy || ms.cancelling) return;
    ms.cancelling = true;
    const r = await call("cancel", { keep: true }, true);
    if (ms) ms.cancelling = false;
    const v = await freshView();
    if (!ms) return;
    if (r && v && v.pending) openMatch("error", v, coopWhy("cancelled"));
    else if (!v || !v.pending) closeMatch();
  }
  /** together: give the found match up after a failed start (no MMR change for anyone) */
  async function coopDrop() {
    if (!ms || ms.busy) return;
    ms.busy = true;
    const r = await call("coopDrop", null);
    if (ms) ms.busy = false;
    if (!r) {
      // refused: show what the match really is now
      const v = await freshView();
      const st = stageOf(v);
      if (!st) {
        closeMatch();
        loadPlay();
      } else if (ms) openMatch(st, v);
      return;
    }
    closeMatch();
    loadPlay();
  }
  /** the error screen: start it again in Rocket League, or simulate it (it counts) */
  async function recover(how) {
    if (!ms || ms.busy || ms.cancelling) return;
    ms.busy = true;
    ms.cancelling = true; // the "failed" push of our own stop is no news
    // what went wrong before is over: "the interrupted game does not count" next to the new result says the wrong thing
    if (ctx.game && ctx.game.has && ctx.game.has("setStatus")) ctx.game.get("setStatus")(null);
    openMatch("restart");
    let ok = false;
    try {
      ok = await stopLive();
    } finally {
      if (ms) ms.cancelling = false;
    }
    if (!ms) return;
    const v = await freshView();
    if (!ms) return;
    ms.busy = false;
    if (!ok || !v || !v.pending) {
      if (v && !v.pending) {
        closeMatch();
        loadPlay();
        return;
      }
      openMatch("error", v || undefined, t(L("Rocket League liess sich nicht schliessen. Versuch es nochmals.", "Could not close Rocket League. Please try again.")));
      return;
    }
    ms.v = v;
    if (how === "rl") playRL();
    else playSim(true);
  }
  /** loading and live have no buttons: the keyboard focus goes too (Enter or a pad press then hits nothing) */
  function dropFocus() {
    setTimeout(() => {
      try {
        const a = typeof document !== "undefined" ? document.activeElement : null;
        if (a && a !== document.body && typeof a.blur === "function") a.blur();
      } catch (e) {
        /* nothing focused */
      }
    }, 0);
  }

  /** the compact card on the Play page while a match is queued (the big screen is ours, above everything) */
  function matchPanel(v) {
    const p = v.pending;
    const st = stageOf(v);
    const kicker = {
      search: L("Suche läuft · {m}", "Searching · {m}"),
      found: L("Match gefunden · {m}", "Match found · {m}"),
      error: L("Nicht zustande gekommen · {m}", "Did not happen · {m}"),
      loading: L("Läuft in Rocket League · {m}", "Running in Rocket League · {m}"),
      live: L("Läuft in Rocket League · {m}", "Running in Rocket League · {m}"),
    };
    return h(
      "div",
      { class: "rlc-card rk-match" },
      h("div", { class: "rk-kicker" }, t(kicker[st] || kicker.found, { m: MODE[p.mode] })),
      st === "search"
        ? h("div", { class: "rk-match-mini" }, h("b", null, (p.me && p.me.name) || t(L("Du", "You"))), h("span", { class: "rk-faint" }, t(L("sucht Gegner …", "is looking for opponents …"))))
        : h("div", { class: "rk-match-mini" }, h("b", null, (p.me && p.me.name) || t(L("Du", "You"))), h("span", { class: "rk-faint" }, "vs"), h("b", null, p.opps.map((e) => e.name).join(", ")), h("span", { class: "rk-faint" }, t(L("Siegchance {n}%", "Win chance {n}%"), { n: p.chance }))),
      h(
        "div",
        { class: "rk-actions" },
        h("button", { class: "rlc-btn gold", "data-focus-key": "ranked/match/open", onclick: async () => (await back()) || openMatch(stageOf(v) || "found", v) }, t(L("Match-Bildschirm öffnen", "Open the match screen"))),
        st === "search" ? h("button", { class: "rlc-btn", "data-focus-key": "ranked/cancel", onclick: () => leaveQueue() }, t(L("Suche abbrechen", "Cancel search"))) : null
      )
    );
  }

  const LOG_ROWS = 10; // the history panel: the latest ten games
  function logPanel(v) {
    return h(
      "div",
      { class: "rk-log" },
      h("h3", null, t(L("Letzte Spiele", "Recent games"))),
      v.log.length
        ? v.log.slice(0, LOG_ROWS).map((g) =>
            h(
              "div",
              { class: ["rk-log-r", g.won ? "w" : "l"] },
              h("b", null, g.won ? t(L("S", "W")) : t(L("N", "L"))),
              h("span", null, MODE[g.mode]),
              h("span", null, Array.isArray(g.score) ? `${g.score[0]}-${g.score[1]}${g.ot ? " OT" : ""}` : ""),
              h("span", { class: "rk-log-o" }, g.opps.map((o) => o.name).join(", ")),
              // the MMR you played at (slipz): after the game, as a tracker shows it; "Placement" while placing
              h("span", { class: "rk-log-mmr" }, g.pl ? t(L("Platzierung", "Placement")) : g.mmr != null ? `${fmt(g.mmr)} MMR` : ""),
              h("span", { class: g.delta >= 0 ? "up" : "down", title: g.bonus ? t(L("davon +{n} Serien-Bonus", "incl. +{n} streak bonus"), { n: g.bonus }) : undefined }, sign(g.delta), g.bonus ? h("i", { class: "rk-log-bonus" }, ` +${g.bonus}`) : null),
              h("small", null, g.how === "sim" ? t(L("Sim", "Sim")) : g.ff ? "RL · FF" : "RL")
            )
          )
        : h("p", { class: "rk-note" }, t(L("Noch keine Spiele.", "No games yet.")))
    );
  }

  function seasonsPanel(v) {
    return h(
      "div",
      { class: "rk-seasons" },
      h("h3", null, t(L("Saisons", "Seasons"))),
      v.rewards.length
        ? h(
            "div",
            { class: "rk-rewards" },
            v.rewards.slice(0, 6).map((r) =>
              h(
                "span",
                { class: ["rk-badge", r.kind] },
                r.kind === "rank" || r.kind === "level" ? emblem(r.tier, 20) : ctx.icon ? ctx.icon("medal", 14) : null,
                r.kind === "level" ? `S${r.s} ` : `S${r.s} ${MODE[r.mode]} `,
                r.kind === "level" ? levelName(r.tier) : r.kind === "rank" ? rankLabel(r.tier, 0, false) : r.kind === "no1" ? "#1" : r.kind === "top10" ? "Top 10" : "Top 100"
              )
            )
          )
        : null,
      v.seasons.length
        ? v.seasons.slice(0, 3).map((s) =>
            h(
              "div",
              { class: "rk-season" },
              h("b", null, `${t(L("Saison", "Season"))} ${s.s}`),
              Object.entries(s.m).map(([mode, x]) => h("span", null, emblem(x[2], 18), `${MODE[mode]} ${x[2] >= 0 ? rankLabel(x[2], 0, false) : "–"}${x[3] ? ` ${pos(x[3])}` : ""}`))
            )
          )
        : h("p", { class: "rk-note" }, t(L("Die erste Saison läuft. An ihrem Ende kommen deine Endränge hierher.", "The first season is running. At its end your final ranks show here.")))
    );
  }

  // ------------------------------------------------------------------ the result screen (ours, no clubs)

  const shownResults = new Set();
  const rankedFx = new Set(); // fixtures of ours: the game's full-time screen never opens for them

  let openResult = null; // { r, el }: the result screen on show
  function showResult(r) {
    if (!r || isCard()) return;
    const key = String(r.id || "") + ":" + String(r.mmr);
    if (shownResults.has(key)) return;
    shownResults.add(key);
    if (r.fixtureId != null) rankedFx.add(Number(r.fixtureId));
    closeMatch();
    // the game's own full-time screen, if it opened anyway, goes away under ours
    const big = ctx.game.get("bigList");
    if (big === "fulltime" && r.fixtureId != null && Number(ctx.game.get("ftFx")) === Number(r.fixtureId)) {
      try {
        ctx.game.set("bigList", null);
        ctx.game.set("ftFx", null);
        ctx.game.render();
      } catch (e) {
        /* it stays below ours */
      }
    }
    ctx.ui.overlay({
      kind: "full",
      className: "rk-rs-ov",
      dismiss: true,
      render: (body, o) => {
        const el = (typeof RLC !== "undefined" && RLC.ingame && RLC.ingame.result && RLC.ingame.result(r, () => o.close(null), body)) || resultPage(r, () => o.close(null));
        openResult = { r, el };
        body.append(el);
      },
      onClose: () => {
        openResult = null;
        ctx.invoke("resultSeen").catch(() => {});
        refresh();
      },
    });
  }

  const frac = (mmr, lo, hi) => (hi == null || lo == null || hi <= lo ? 1 : Math.max(0, Math.min(1, (mmr - lo) / (hi - lo))));

  /** "nory hat aufgegeben" / "Gegner haben aufgegeben (2/2)" */
  /** the result's party line: the record of the day, the chemistry, and whether he stays */
  function partyLine(r) {
    const mates = Array.isArray(r.mates) && r.mates.length ? r.mates : [r];
    return h(
      "div",
      { class: "rk-rs-party" },
      h("span", null, t(L("Party heute: {w}-{l}", "Party today: {w}-{l}"), { w: r.w, l: r.l })),
      mates.map((x) => {
        const d = Math.round((x.chem || 0) - (x.chem0 || 0));
        return h(
          "span",
          { class: "rk-rs-pm" },
          h("b", null, x.name),
          chemChip(x.chem),
          d ? h("span", { class: d > 0 ? "up" : "down" }, `${d > 0 ? "▲" : "▼"} ${Math.abs(d)}`) : null,
          x.tilt && !x.left ? h("span", { class: "rlc-chip warn" }, t(L("tilted", "tilted"))) : null,
          x.left ? h("span", { class: "rlc-chip warn" }, `${t(L("{name} verlässt die Party.", "{name} leaves the party."), { name: x.name })} ${t(PARTY_WHY[x.left] || PARTY_WHY.done)}`) : null
        );
      })
    );
  }
  function forfeitText(r) {
    const f = r.forfeit || {};
    if (f.mine) return L("Du hast aufgegeben", "You forfeited");
    const n = Number(f.votes) || (r.opps || []).length || 1;
    if (n <= 1) return t(L("{name} hat aufgegeben", "{name} forfeited"), { name: (f.names && f.names[0]) || ((r.opps || [])[0] || {}).name || "?" });
    return t(L("Gegner haben aufgegeben ({n}/{n})", "Opponents forfeited ({n}/{n})"), { n });
  }
  /** "X hat aufgegeben", with the white flag */
  function forfeitChip(r) {
    const u = art("ranked/forfeit.png");
    return h("div", { class: "rk-rs-ff" }, u ? h("img", { class: "rk-rs-ff-img", src: u, alt: "", draggable: "false" }) : null, h("span", null, forfeitText(r)));
  }
  function resultPage(r, close) {
    const mode = r.mode;
    const ra = r.rankAfter || {};
    const rb = r.rankBefore || {};
    const tierChange = r.placed && !r.placedNow && ra.i !== rb.i;
    const up = ra.i > rb.i || (ra.i === rb.i && ra.div > rb.div);
    const down = ra.i < rb.i || (ra.i === rb.i && ra.div < rb.div);
    const score = Array.isArray(r.score) ? r.score : [0, 0];
    const opps = (r.opps || []).map((o) => o.name).join(", ");
    const mates = (r.mates || []).map((o) => o.name).join(", ");

    // the rank: emblem (changes at the end), name, chip, division bar or placement pips
    // a promotion (or the end of the placements): the rank-up light behind the emblem when it changes
    const burstUrl = (tierChange && up) || r.placedNow ? art("ranked/rank-up.png") : "";
    const burst = burstUrl ? h("img", { class: "rk-rs-burst", src: burstUrl, alt: "", draggable: "false" }) : null;
    const em = h("div", { class: ["rk-rs-emb", tierChange ? (up ? "rank-up" : "rank-down") : r.placedNow ? "rank-up" : ""] }, burst, emblem(r.placed ? (tierChange ? rb.i : ra.i) : -1, 128));
    const chip = r.placedNow
      ? h("span", { class: "rlc-chip gold" }, t(L("Platzierung abgeschlossen", "Placements done")))
      : !r.placed
      ? null
      : up && tierChange
      ? h("span", { class: "rlc-chip gold" }, t(L("Aufstieg!", "Rank up!")))
      : down && tierChange
      ? h("span", { class: "rlc-chip bad" }, t(L("Abstieg", "Rank down")))
      : up
      ? h("span", { class: "rlc-chip ok" }, t(L("Division hoch", "Division up")))
      : down
      ? h("span", { class: "rlc-chip warn" }, t(L("Division runter", "Division down")))
      : null;
    let progress = null;
    let barFill = null;
    let barFrom = 0;
    let barTo = 0;
    if (r.placed) {
      barTo = frac(r.mmr, ra.lo, ra.hi);
      barFrom = tierChange ? (up ? 0 : 1) : r.placedNow ? 0 : frac(r.before, ra.lo, ra.hi);
      barFill = h("i", { style: { width: `${(barFrom * 100).toFixed(1)}%` } });
      progress = h(
        "div",
        { class: "rk-rs-prog" },
        h("div", { class: "rk-rs-track" }, barFill, h("s", { style: { left: "25%" } }), h("s", { style: { left: "50%" } }), h("s", { style: { left: "75%" } })),
        h("div", { class: "rk-rs-prow" }, h("span", null, ra.hi == null ? t(L("Höchster Rang", "Top rank")) : `Div ${["I", "II", "III", "IV"][Math.max(0, (ra.div || 1) - 1)]}`), ra.hi != null ? h("span", { class: "rk-faint" }, t(L("{n} MMR bis zum nächsten Rang", "{n} MMR to the next rank"), { n: fmt(Math.max(0, ra.hi - r.mmr)) })) : null)
      );
    } else if (r.placement) {
      const pl = r.placement;
      progress = h(
        "div",
        { class: "rk-rs-prog" },
        h("div", { class: "rk-pips big" }, [...Array(pl.of).keys()].map((i) => h("i", { class: [i < pl.played ? "on" : "", i === pl.played - 1 ? "new" : "", i === pl.played - 1 ? (r.won ? "w" : "l") : ""] }))),
        h("div", { class: "rk-faint" }, t(L("Platzierung {a}/{b}: dein Rang zeigt sich nach dem letzten Spiel.", "Placement {a}/{b}: your rank shows after the last game."), { a: pl.played, b: pl.of }))
      );
    }
    const rankBlock = h(
      "div",
      { class: "rlc-card rk-rs-rank" },
      em,
      h("div", { class: "rk-rs-rname" }, r.placed ? rankLabel(ra.i, ra.div) : t(L("Platzierungsspiele", "Placement matches"))),
      chip,
      progress
    );

    // the MMR: counts from before to after
    const num = h("b", { class: "rk-rs-mmr" }, fmt(r.before));
    const mmrBlock = h(
      "div",
      { class: "rlc-card rk-rs-mmrbox" },
      h("div", { class: "rk-kicker" }, "MMR"),
      num,
      h("div", { class: ["rk-rs-delta", r.delta >= 0 ? "up" : "down"] }, `${sign(r.delta)} MMR`),
      r.bonus ? h("div", { class: "rk-rs-fact" }, bonusChip(r.bonus, L("davon +{n} Serien-Bonus", "incl. +{n} streak bonus"))) : null,
      r.won && r.nextBonus ? h("div", { class: "rk-rs-fact rk-faint" }, t(L("Nächster Sieg: +{n} Bonus", "Next win: +{n} bonus"), { n: r.nextBonus })) : null,
      r.placed && r.pos ? h("div", { class: "rk-rs-fact" }, t(L("Weltweit {p}", "Worldwide {p}"), { p: pos(r.pos) }), r.posBefore && r.posBefore !== r.pos ? h("span", { class: r.pos < r.posBefore ? "up" : "down" }, ` ${r.pos < r.posBefore ? "▲" : "▼"} ${fmt(Math.abs(r.posBefore - r.pos))}`) : null) : null,
      r.streak && Math.abs(r.streak) >= 2 ? h("div", { class: "rk-rs-fact" }, r.streak > 0 ? many(r.streak, L("{n} Sieg in Folge", "{n} win in a row"), L("{n} Siege in Folge", "{n} wins in a row")) : many(-r.streak, L("{n} Niederlage in Folge", "{n} loss in a row"), L("{n} Niederlagen in Folge", "{n} losses in a row"))) : null,
      (r.milestones || []).length ? h("div", { class: "rk-res-miles" }, r.milestones.map((m) => h("span", { class: "rlc-chip gold" }, mileLabel(m)))) : null,
      r.reward && r.reward.reached != null
        ? h("div", { class: "rk-res-miles" }, h("span", { class: "rlc-chip gold" }, t(L("Saison-Belohnungsstufe {lvl} erreicht", "Season reward level {lvl} reached"), { lvl: levelName(r.reward.reached >= 7 ? 21 : r.reward.reached * 3) })))
        : r.won && r.placed && r.reward && r.reward.wins
        ? h("div", { class: "rk-rs-fact rk-faint" }, t(L("Saison-Belohnung: {w}/{of} Siege", "Season reward: {w}/{of} wins"), { w: r.reward.wins, of: r.reward.of }))
        : null,
      r.party ? partyLine(r.party) : null,
      r.effects && r.effects.matchDay ? h("div", { class: "rk-rs-party" }, h("span", { class: ["rlc-chip", r.effects.matchDay === "warm" ? "gold" : "warn"] }, t(r.effects.matchDay === "warm" ? L("Aufgewärmt: Der Coach hat es gesehen", "Warmed up: the coach saw it") : L("Zu viel Ranked am Spieltag: Der Coach hat es gesehen", "Too much ranked on a match day: the coach saw it")))) : null,
      r.effects && (r.effects.fatigue || r.effects.followers)
        ? h(
            "div",
            { class: "rk-faint" },
            [r.effects.followers ? many(r.effects.followers, L("+{n} Follower", "+{n} follower"), L("+{n} Follower", "+{n} followers")) : null, r.effects.fatigue ? t(L("Müdigkeit +{n}", "Fatigue +{n}"), { n: r.effects.fatigue }) : null, r.effects.over ? t(L("über deiner Grind-Grenze", "over your grind limit")) : null].filter(Boolean).join(" · ")
          )
        : null
    );

    // the game: your side against theirs (stat lines from Rocket League; a quick sim has the score only)
    const lines = r.lines && (r.lines.mine || []).length ? r.lines : null;
    let stats = null;
    if (lines) {
      const sum = (list, k) => (list || []).reduce((a, x) => a + (Number(x[k]) || 0), 0);
      const row = (label, k) => {
        const a = sum(lines.mine, k);
        const b = sum(lines.theirs, k);
        const m = Math.max(a, b, 1);
        return h("div", { class: "rk-rs-row" }, h("span", { class: "rk-rs-n" }, String(a)), h("span", { class: "rk-rs-bar l" }, h("i", { style: { width: `${Math.round((a / m) * 100)}%` } })), h("span", { class: "rk-rs-k" }, t(label)), h("span", { class: "rk-rs-bar r" }, h("i", { style: { width: `${Math.round((b / m) * 100)}%` } })), h("span", { class: "rk-rs-n" }, String(b)));
      };
      const sheet = (list, mine) =>
        h(
          "div",
          { class: ["rk-rs-sheet", mine ? "mine" : ""] },
          h("div", { class: "rk-rs-sh head" }, h("span", null, mine ? r.blueName || t(L("Dein Team", "Your side")) : r.orangeName || t(L("Gegner", "Opponents"))), h("span", null, t(L("Pkt", "Pts"))), h("span", null, "G"), h("span", null, "A"), h("span", null, t(L("Par", "Sv"))), h("span", null, t(L("Sch", "Sh")))),
          (list || []).map((x) => h("div", { class: ["rk-rs-sh", x.me ? "me" : ""] }, h("b", null, x.name), h("span", null, String(x.score || 0)), h("span", null, String(x.goals)), h("span", null, String(x.assists)), h("span", null, String(x.saves)), h("span", null, String(x.shots))))
        );
      stats = h(
        "div",
        { class: "rlc-card rk-rs-stats" },
        row(L("Tore", "Goals"), "goals"),
        row(L("Vorlagen", "Assists"), "assists"),
        row(L("Paraden", "Saves"), "saves"),
        row(L("Schüsse", "Shots"), "shots"),
        h("div", { class: "rk-rs-sheets" }, sheet(lines.mine, true), sheet(lines.theirs, false))
      );
    } else if (r.line) {
      stats = h("div", { class: "rlc-card rk-rs-stats" }, h("div", { class: "rk-faint" }, t(L("Dein Spiel: {g} Tore · {a} Vorlagen · {s} Paraden · {sh} Schüsse", "Your game: {g} goals · {a} assists · {s} saves · {sh} shots"), { g: r.line.goals, a: r.line.assists, s: r.line.saves, sh: r.line.shots })));
    }

    const page = h(
      "div",
      { class: ["rk-rs", r.won ? "win" : "loss"] },
      h(
        "div",
        { class: "rk-rs-head" },
        h("div", { class: "rk-kicker" }, `Ranked · ${MODE[mode]} · ${t(MODE_NAME[mode])} · ${r.how === "sim" ? t(L("Simuliert", "Simulated")) : "Rocket League"}`),
        h("div", { class: "rk-rs-verdict" }, t(r.won ? L("Sieg", "Victory") : L("Niederlage", "Defeat"))),
        r.forfeit ? forfeitChip(r) : null,
        h("div", { class: "rk-rs-score" }, h("b", null, String(score[0])), h("span", null, ":"), h("b", null, String(score[1])), r.ot ? h("em", null, t(L("OT", "OT"))) : null),
        h("div", { class: "rk-rs-names" }, h("span", null, [r.playerName || t(L("Du", "You")), mates].filter(Boolean).join(", ")), h("small", null, "vs"), h("span", null, opps))
      ),
      h("div", { class: "rk-rs-grid" }, rankBlock, mmrBlock),
      stats,
      h("div", { class: "rk-ms-actions" }, h("button", { class: "rlc-btn gold", "data-focus-key": "ranked/result/close", onclick: () => close() }, ctx.icon ? ctx.icon("play", 16) : null, t(L("Weiter", "Continue"))))
    );

    // the count, the bar and the emblem change
    const from = Number(r.before) || 0;
    const to = Number(r.mmr) || 0;
    const t0 = Date.now();
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (f) => setTimeout(f, 16);
    const tick = () => {
      const k = Math.min(1, (Date.now() - t0) / 1200);
      const e = 1 - Math.pow(1 - k, 3);
      num.textContent = fmt(Math.round(from + (to - from) * e));
      if (barFill) barFill.style.width = `${((barFrom + (barTo - barFrom) * e) * 100).toFixed(1)}%`;
      if (k < 1) raf(tick);
      else if (tierChange || r.placedNow) {
        em.textContent = "";
        if (burst) em.append(burst);
        em.append(emblem(ra.i, 128));
        em.classList.add("done");
      }
    };
    setTimeout(() => raf(tick), 350);
    // behind it all: the win burst or the dark loss picture, darkened (the page keeps its own width)
    const bg = r.won
      ? artBg("ranked/win-burst.jpg", "linear-gradient(180deg, rgba(10,12,16,.72) 0%, rgba(10,12,16,.82) 45%, rgba(10,12,16,.95) 100%)")
      : artBg("ranked/loss-bg.jpg", "linear-gradient(180deg, rgba(10,12,16,.78) 0%, rgba(10,12,16,.88) 45%, rgba(10,12,16,.96) 100%)");
    return bg ? h("div", { class: ["rk-rs-bg", r.won ? "win" : "loss"], style: bg }, page) : page;
  }
  function mileLabel(m) {
    if (m.kind === "tier") return t(L("Erstmals {r} im {m}", "First {r} in {m}"), { r: m.tier === "ssl" ? "SSL" : m.tier === "gc" ? "Grand Champion" : "Champion", m: MODE[m.mode] });
    const k = { top1000: "Top 1000", top100: "Top 100", top10: "Top 10", no1: "#1" }[m.kind] || m.kind;
    return `${k} · ${MODE[m.mode]}`;
  }

  // ------------------------------------------------------------------ leaderboards

  let boardsHost = null;
  let boardsView = null;
  const q = { mode: 2, region: null, filter: "all" };
  function loadBoards() {
    if (!boardsHost) return;
    ctx.invoke("leaderboard", { ...q, limit: 100 }).then(
      (v) => {
        boardsView = v;
        drawBoards();
      },
      (e) => {
        boardsView = { error: e && e.message };
        drawBoards();
      }
    );
  }
  function drawBoards() {
    if (!boardsHost || !boardsHost.isConnected) return;
    ctx.dom.keepFocus(boardsHost, () => {
      boardsHost.textContent = "";
      boardsHost.append(boardsPage(boardsView));
    });
  }
  const setQ = (k, v) => {
    q[k] = v;
    loadBoards();
  };
  // real players: the pasted text per mode (kept while the page redraws) and whether the panel is open
  const realDraft = { 1: "", 2: "", 3: "" };
  let realOpen = false;
  let realBusy = false;
  async function realSend(mode, text) {
    if (realBusy) return;
    realBusy = true;
    drawBoards();
    const r = await call("realList", { mode, text });
    realBusy = false;
    if (r) {
      if (r.count) {
        realDraft[mode] = "";
        ctx.ui.toast(
          t(r.pros ? L("{n} echte Spieler im {m}, davon {p} Profis deiner Karriere.", "{n} real players in {m}, {p} of them pros of your career.") : L("{n} echte Spieler im {m}.", "{n} real players in {m}."), { n: r.count, m: MODE[mode], p: r.pros })
        );
      } else ctx.ui.toast(t(L("Die Liste im {m} ist entfernt; die Namen sind wieder die alten.", "The {m} list is removed; the names are the old ones again."), { m: MODE[mode] }));
    }
    loadBoards();
  }
  function realPanel(v) {
    const mode = q.mode;
    const real = v.real || { count: 0, on: true };
    return h(
      "div",
      { class: "rlc-card rk-real" },
      h("b", null, t(L("Echte Spieler im {m}", "Real players in {m}"), { m: MODE[mode] })),
      h(
        "p",
        { class: "rk-note" },
        t(
          L(
            "Öffne eine Rangliste im Browser (zum Beispiel eines Trackers), markiere die Tabelle, kopiere sie und füge sie hier ein. Platz, Name und MMR werden erkannt. Die echten Spieler übernehmen die Plätze unbekannter Spieler mit ähnlichem MMR und spielen ab dann mit; Profis deiner Karriere mit gleichem Namen werden erkannt. Es wird nichts aus dem Internet geladen.",
            "Open a leaderboard in your browser (a tracker's, for example), select the table, copy it and paste it here. Rank, name and MMR are recognised. The real players take over the places of unknown players with a similar MMR and keep playing from then on; pros of your career with the same name are recognised. Nothing is loaded from the internet."
          )
        )
      ),
      real.on ? null : h("p", { class: "rk-note rk-warn" }, t(L("Echte Spieler sind ausgeschaltet (Plugins → Ranked → Echte Spieler). Die Liste wird gespeichert und wirkt, sobald du sie einschaltest.", "Real players are off (Plugins → Ranked → Real players). The list is kept and works once you turn them on."))),
      h("textarea", {
        class: "rk-real-text",
        rows: 7,
        spellcheck: "false",
        placeholder: "1   PlayerName   Steam   2,650\n2   …",
        "data-focus-key": `ranked/real/text/${mode}`,
        oninput: (e) => {
          realDraft[mode] = e.target.value;
        },
      }, realDraft[mode]),
      h(
        "div",
        { class: "rk-real-acts" },
        h("button", { class: "rlc-btn gold small", "data-focus-key": "ranked/real/apply", disabled: realBusy, onclick: () => realDraft[mode].trim() && realSend(mode, realDraft[mode]) }, t(L("Übernehmen", "Apply"))),
        real.count ? h("button", { class: "rlc-btn small", "data-focus-key": "ranked/real/clear", disabled: realBusy, onclick: () => realSend(mode, "") }, t(L("Liste entfernen", "Remove the list"))) : null,
        h("span", { class: "rk-note" }, real.count ? t(L("{n} echte Spieler aus deiner Liste", "{n} real players from your list"), { n: real.count }) : t(L("Noch keine Liste für diesen Modus.", "No list for this mode yet.")))
      )
    );
  }
  function chip(label, on, key, run) {
    return h("button", { class: ["rk-tab", on ? "on" : ""], "data-focus-key": key, onclick: run }, label);
  }
  /** who the list shows: everyone, free agents, pros, unknown players; "real" opens the panel for a pasted list */
  // without free agents in ranked (the setting) their filter and the one of the unknown players go
  const lbShows = (v, k) => (k === "fa" ? !v || v.freeAgents !== false : k === "unknown" ? !v || (v.showRandoms !== false && v.freeAgents !== false) : k === "friends" ? !!(v && v.hasFriends) : true);
  const LB_FILTERS = [
    ["all", L("Alle", "All")],
    ["fa", L("Free Agents", "Free agents")],
    ["pros", L("Profis", "Pros")],
    ["unknown", L("Unbekannte", "Unknown")],
    ["friends", L("Freunde", "Friends")],
  ];
  function lbFilter(v) {
    const opts = LB_FILTERS.filter(([k]) => lbShows(v, k) || (k === "friends" && q.filter === "friends"));
    const realLabel = v && v.real && v.real.count ? t(L("Echte Spieler ({n}) …", "Real players ({n}) …"), { n: v.real.count }) : t(L("Echte Spieler einfügen …", "Paste real players …"));
    return h(
      "label",
      { class: "rk-dd" },
      h(
        "select",
        {
          "data-focus-key": "ranked/lb/filter",
          "aria-label": t(L("Filter", "Filter")),
          onchange: (e) => {
            const val = e.currentTarget.value;
            if (val === "real") {
              realOpen = !realOpen;
              drawBoards();
              return;
            }
            setQ("filter", val);
          },
        },
        opts.map(([k, label]) => h("option", { value: k, selected: q.filter === k }, t(label))),
        h("option", { value: "real" }, realLabel)
      ),
      ctx.icon ? ctx.icon("chevron", 16) : null
    );
  }
  function boardsHead(v) {
    return h(
      "div",
      { class: "rk-lb-head" },
      h("div", { class: "rk-head-t" }, h("div", { class: "rk-head-k" }, "Competitive"), h("h1", null, t(L("Ranglisten", "Leaderboards")))),
      h(
        "div",
        { class: "rk-lb-ctl" },
        h("div", { class: "rk-switch small", role: "tablist" }, MODES.map((m) => h("button", { class: ["rk-switch-b", q.mode === m ? "on" : ""], role: "tab", "aria-selected": String(q.mode === m), "data-focus-key": `ranked/lb/mode/${m}`, onclick: () => setQ("mode", m) }, MODE[m]))),
        h("span", { class: "rk-lb-sep" }),
        h(
          "div",
          { class: "rk-switch small regions", role: "tablist" },
          h("button", { class: ["rk-switch-b", !q.region ? "on" : ""], "data-focus-key": "ranked/lb/r/all", onclick: () => setQ("region", null) }, ctx.icon ? ctx.icon("globe", 16) : null, t(L("Welt", "World"))),
          Object.keys(REGION).map((r) => h("button", { class: ["rk-switch-b", q.region === r ? "on" : ""], "data-focus-key": `ranked/lb/r/${r}`, onclick: () => setQ("region", r) }, REGION[r]))
        )
      ),
      lbFilter(v)
    );
  }
  function boardsPage(v) {
    const head = boardsHead(v);
    if (!v) return h("div", { class: "rk-page rk-lb" }, head, h("p", { class: "rk-note" }, t(L("Lädt …", "Loading …"))));
    if (v.error) return h("div", { class: "rk-page rk-lb" }, head, h("p", { class: "rk-note" }, errText(v.error)));
    const me = v.me;
    // below the list's end: the players around you, and the co-op friends who are further down
    const tail = [...(me && me.around && !me.inList ? me.around : [])];
    for (const f of v.friends || []) if (!tail.some((x) => x.key === f.key)) tail.push(f);
    tail.sort((a, b) => b.mmr - a.mmr);
    return h(
      "div",
      { class: "rk-page rk-lb" },
      head,
      realOpen ? realPanel(v) : null,
      me
        ? h(
            "div",
            { class: "rk-lb-me" },
            h("span", { class: "rk-lb-me-e" }, emblem(me.pos ? me.tier : -1, 64)),
            h("div", { class: "rk-lb-me-p" }, h("small", null, t(L("Deine Position", "Your position"))), h("b", null, me.pos ? pos(me.pos) : "–")),
            h("span", { class: "rk-lb-me-sep" }),
            me.pos
              ? h("div", { class: "rk-lb-me-r" }, h("b", null, rankLabel(me.tier, me.div)), h("span", null, `${nf(me.mmr)} MMR`))
              : h("div", { class: "rk-lb-me-r" }, h("b", null, t(L("Noch nicht platziert", "Not placed yet"))), h("span", null, me.placement ? t(L("Nach den Platzierungsspielen ({a}/{b}) erscheinst du hier.", "You appear here after your placements ({a}/{b})."), { a: me.placement.played, b: me.placement.of }) : "")),
            h("span", { class: "rk-lb-streak", "aria-hidden": "true" })
          )
        : null,
      h(
        "div",
        { class: "rk-lb-table" },
        h("div", { class: "rk-row head" }, h("span", null, "#"), h("span", null, t(L("Rang", "Rank"))), h("span", null, "MMR"), h("span", null, t(L("Spieler", "Player"))), h("span", null, t(L("Org", "Org"))), h("span", null, t(L("Region", "Region"))), h("span", null, t(L("Trend", "Trend")))),
        h("div", { class: "rk-lb-rows" }, v.rows.map((r) => boardRow(r)), tail.length ? [h("div", { class: "rk-gap" }, "···"), tail.map((r) => boardRow(r))] : null)
      )
    );
  }
  /** the place: a crown for #1, silver 2 and bronze 3, the number for the rest */
  function placeMark(p) {
    if (p === 1) return h("span", { class: ["rk-place", "p1"], title: "#1" }, crownSvg());
    if (p === 2 || p === 3) return h("span", { class: ["rk-place", `p${p}`] }, String(p));
    return h("span", { class: "rk-pos" }, p ? nf(p) : "–");
  }
  function crownSvg() {
    const el = h("span", { class: "rk-crown" });
    el.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M3 8l4.5 3.5L12 5l4.5 6.5L21 8l-2 10H5z"/></svg>';
    return el;
  }
  function verifiedSvg(title) {
    const el = h("span", { class: "rk-verified", title });
    el.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#3b82f6"/><path d="M7.5 12.3l3 3 6-6.3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return el;
  }
  function boardRow(r) {
    return h(
      "button",
      { class: ["rk-row", r.kind === "u" ? "me" : "", r.kind === "p" && r.known ? "known" : ""], "data-focus-key": `ranked/lb/${r.key}`, onclick: () => openProfile(r.key) },
      placeMark(r.pos),
      h("span", { class: "rk-row-e" }, emblem(r.tier, 30)),
      h("span", { class: "rk-mmr" }, nf(r.mmr)),
      h(
        "span",
        { class: "rk-name" },
        h("b", null, r.name || "?"),
        crewBadge(r.crew),
        r.kind === "r" && r.real ? verifiedSvg(t(L("Echter Spieler aus deiner Liste", "A real player from your list"))) : null,
        r.kind === "r" && !r.real ? h("small", null, t(L("unbekannt", "unknown"))) : null,
        r.friend ? h("small", { class: "rk-real-tag" }, t(L("Freund", "Friend"))) : null
      ),
      h("span", { class: ["rk-org", r.fa ? "rk-fa" : ""] }, r.org || (r.fa ? t(L("Free Agent", "Free agent")) : "")),
      h("span", { class: "rk-reg" }, REGION[r.region] || ""),
      h("span", { class: ["rk-trend", r.trend > 0 ? "up" : r.trend < 0 ? "down" : ""] }, r.trend ? [h("i", null, r.trend > 0 ? "▲" : "▼"), ` ${Math.abs(r.trend)}`] : "–")
    );
  }

  // ------------------------------------------------------------------ profiles

  function press(action, attrs) {
    if (typeof document === "undefined") return;
    const b = document.createElement("button");
    b.type = "button";
    b.hidden = true;
    b.setAttribute("data-action", action);
    for (const [k, v] of Object.entries(attrs || {})) b.setAttribute(k, v);
    (document.querySelector("#office-root .xs") || document.getElementById("app") || document.body).appendChild(b);
    b.click();
    b.remove();
  }

  async function openProfile(key) {
    const p = await call("profile", { key });
    if (!p) return;
    const o = ctx.ui.overlay({
      kind: "wide",
      kicker: L("Ranked-Profil", "Ranked profile"),
      title: p.name || "?",
      dismiss: true,
      render: (body) => {
        const facts = [
          p.org ? p.org : p.kind === "u" || p.kind === "f" ? null : t(L("Free Agent", "Free agent")),
          REGION[p.region] || null,
          p.age != null ? t(L("{n} Jahre", "age {n}"), { n: Math.floor(p.age) }) : null,
          p.rating ? t(L("Rating {n}", "rating {n}"), { n: p.rating }) : null,
          p.followers ? t(p.followers === 1 ? L("{n} Follower", "{n} follower") : L("{n} Follower", "{n} followers"), { n: fmt(p.followers) }) : null,
          p.kind === "r" ? t(L("unbekannter Grinder", "unknown grinder")) : null,
          p.kind === "f" ? t(L("Co-op-Freund, Ränge aus der eigenen Karriere", "co-op friend, ranks from their own career")) : null,
          p.kind === "r" && p.phase ? t(p.phase === "rising" ? L("im Aufstieg", "on the rise") : p.phase === "falling" ? L("auf dem absteigenden Ast", "past his best") : L("in Bestform", "at his best")) : null,
          p.fromRanked ? t(L("kam über Ranked in die Szene", "came up through ranked")) : null,
        ].filter(Boolean);
        body.append(
          h(
            "div",
            { class: "rk-prof" },
            p.crew ? h("div", { class: "rk-prof-crew" }, crewBadge(p.crew), h("b", { style: { color: p.crew.color } }, p.crew.tag), h("span", null, t(L(p.crew.de, p.crew.en)))) : null,
            h("div", { class: "rk-faint" }, facts.join(" · ")),
            h(
              "div",
              { class: "rk-prof-modes" },
              MODES.map((m) => {
                const x = p.modes[m];
                return h(
                  "div",
                  { class: "rlc-card rk-prof-m" },
                  h("b", null, MODE[m]),
                  emblem(x ? x.tier : -1, 56),
                  x
                    ? [
                        h("div", null, rankLabel(x.tier, x.div)),
                        h("div", { class: "rk-faint" }, `${fmt(x.mmr)} MMR · ${pos(x.pos)}`),
                        h("div", { class: "rk-faint" }, t((x.games || 0) === 1 ? L("Bestwert {n} · {g} Spiel", "Peak {n} · {g} game") : L("Bestwert {n} · {g} Spiele", "Peak {n} · {g} games"), { n: peakText(x.peak, x.peakRank), g: x.games || 0 })),
                        x.trend ? h("div", { class: x.trend > 0 ? "up" : "down" }, `${x.trend > 0 ? "▲" : "▼"} ${Math.abs(x.trend)} ${t(L("diese Woche", "this week"))}`) : null,
                      ]
                    : h("div", { class: "rk-faint" }, t(p.kind === "f" ? L("Noch nicht platziert", "Not placed yet") : L("Spielt diesen Modus nicht", "Does not play this mode")))
                );
              })
            ),
            p.h2h || p.duo || p.rel || p.pal
              ? h(
                  "div",
                  { class: "rk-prof-you" },
                  p.h2h ? h("span", null, t(L("Gegen dich: {w}-{l}", "Against you: {w}-{l}"), { w: p.h2h[0], l: p.h2h[1] })) : null,
                  p.duo ? h("span", null, t(L("Mit dir: {w}-{l}", "With you: {w}-{l}"), { w: p.duo[0], l: p.duo[1] })) : null,
                  p.rel ? h("span", null, t(L("Beziehung {a} / {b}", "Relation {a} / {b}"), { a: p.rel.me, b: p.rel.him })) : null,
                  p.chem != null && (p.pal || p.club || Math.abs(p.chem) >= 5) ? chemChip(p.chem) : null,
                  p.pal ? h("span", null, t(p.pal.sessions === 1 ? L("Party: {w}-{l} in {s} Session", "Party: {w}-{l} in {s} session") : L("Party: {w}-{l} in {s} Sessions", "Party: {w}-{l} in {s} sessions"), { w: p.pal.w, l: p.pal.l, s: p.pal.sessions || 1 })) : null,
                  p.follows ? h("span", { class: "rk-faint" }, t(L("folgt dir auf Y", "follows you on Y"))) : null
                )
              : null,
            (p.hall || []).length
              ? h("div", { class: "rk-prof-hall" }, h("b", null, t(L("Saisons in den Top 100", "Seasons in the top 100"))), p.hall.filter((x) => Object.keys(x.m).length).map((x) => h("span", null, `S${x.s}: ${Object.entries(x.m).map(([m, v]) => `${MODE[m]} #${v[0]}`).join(", ")}`)))
              : null,
            (p.seasons || []).length ? h("div", { class: "rk-prof-hall" }, p.seasons.map((s) => h("span", null, `S${s.s}: ${Object.entries(s.m).map(([m, v]) => `${MODE[m]} ${v[2] >= 0 ? rankLabel(v[2], 0, false) : "–"}`).join(", ")}`))) : null,
            profileActions(p, () => o.close(null))
          )
        );
      },
    });
  }

  function profileActions(p, close) {
    const out = [];
    if (p.kind === "p" && p.id != null) {
      out.push(
        h("button", { class: "rlc-btn small", "data-focus-key": "ranked/prof/detail", onclick: () => (close(), press("player-detail", { "data-pid": String(p.id) })) }, ctx.icon ? ctx.icon("user", 14) : null, t(L("Spielerakte", "Player file")))
      );
      // a message to him (plugin "social": the conversation opens in the side panel)
      const social = window.RLC && window.RLC.plugins && window.RLC.plugins.has("social");
      if (social && !p.user)
        out.push(h("button", { class: "rlc-btn small", "data-focus-key": "ranked/prof/msg", onclick: () => (close(), ctx.events.emit("social:open", { pid: p.id })) }, ctx.icon ? ctx.icon("chat", 14) : null, t(L("Nachricht", "Message"))));
      if (p.career === "manager" && p.fa)
        out.push(h("button", { class: "rlc-btn small gold", "data-focus-key": "ranked/prof/scout", onclick: () => (close(), press("scout-player", { "data-pid": String(p.id) })) }, ctx.icon ? ctx.icon("target", 14) : null, t(L("Scouten", "Scout"))));
    }
    if (p.kind === "r" && p.career === "manager") {
      out.push(
        p.trial
          ? h("span", { class: "rlc-chip" }, t(L("Probetraining bis {d}", "Trial until {d}"), { d: p.trial.until }))
          : h(
              "button",
              {
                class: "rlc-btn small gold",
                "data-focus-key": "ranked/prof/trial",
                onclick: async () => {
                  const r = await call("trial", { key: p.key });
                  if (r) {
                    ctx.ui.toast(t(L("Eingeladen. Er antwortet in drei Tagen.", "Invited. He answers in three days.")));
                    close();
                  }
                },
              },
              t(L("Zum Probetraining einladen", "Invite to a trial"))
            )
      );
    }
    // parties (player career): invite him, or recommend a free agent partner to your club
    if (p.kind === "p" && p.career === "player") {
      if (p.inParty) out.push(h("span", { class: "rlc-chip gold" }, t(L("In deiner Party", "In your party"))));
      else if (p.invite === "ok")
        out.push(
          h(
            "button",
            {
              class: "rlc-btn small gold",
              "data-focus-key": "ranked/prof/party",
              onclick: async () => {
                const a = await call("partyInvite", { pid: p.id, mode: 2 });
                if (!a) return;
                if (a.yes) {
                  ctx.ui.toast(t(L("{name} ist dabei. Ab in die Queue!", "{name} is in. Off to the queue!"), { name: a.name }));
                  close();
                  ctx.ui.select(TAB_PLAY);
                  refresh();
                } else {
                  ctx.ui.toast(`${t(L("{name} sagt ab.", "{name} says no."), { name: a.name })} ${t(PARTY_WHY[a.why] || PARTY_WHY.busy)}`, "error");
                  close();
                }
              },
            },
            ctx.icon ? ctx.icon("users", 14) : null,
            t(L("Zur Party einladen", "Invite to a party"))
          )
        );
      else if (p.invite) out.push(h("small", { class: "rk-faint" }, t(PARTY_WHY[p.invite] || PARTY_WHY.busy)));
      if (p.recommend === "ok")
        out.push(
          h(
            "button",
            {
              class: "rlc-btn small",
              "data-focus-key": "ranked/prof/recommend",
              onclick: async () => {
                const a = await call("recommend", { pid: p.id });
                if (!a) return;
                ctx.ui.toast(a.yes ? t(L("{club} holt {name}!", "{club} sign {name}!"), { club: a.club, name: a.name }) : t(L("{club} verzichtet vorerst. Die Antwort ist in deinem Postfach.", "{club} pass for now. The answer is in your inbox."), { club: a.club }), a.yes ? undefined : "error");
                close();
                refresh();
              },
            },
            t(L("Deinem Verein empfehlen", "Recommend to your club"))
          )
        );
      else if (p.recommend) out.push(h("small", { class: "rk-faint" }, t(L("Empfehlen: {why}", "Recommend: {why}"), { why: errText(p.recommend) })));
      if (p.scrim === "ok")
        out.push(
          h(
            "button",
            {
              class: "rlc-btn small",
              "data-focus-key": "ranked/prof/scrim",
              onclick: async () => {
                let pick = { mode: 3, bestOf: 3 };
                if (typeof ctx.ui.choice === "function") {
                  const opts = [
                    { label: "3v3 Bo3", value: { mode: 3, bestOf: 3 }, primary: true },
                    { label: "3v3 Bo1", value: { mode: 3, bestOf: 1 } },
                    { label: "3v3 Bo5", value: { mode: 3, bestOf: 5 } },
                    { label: "2v2 Bo3", value: { mode: 2, bestOf: 3 } },
                  ];
                  pick = await ctx.ui.choice({ kicker: L("Scrim", "Scrim"), title: t(L("Scrim mit {club}", "Scrim with {club}"), { club: p.org || "?" }), options: opts, dismiss: true });
                  if (!pick) return;
                }
                const a = await call("scrimAsk", { pid: p.id, ...pick });
                if (!a) return;
                ctx.ui.toast(a.yes ? t(L("{name} sagt zu: Scrim am {d}.", "{name} says yes: scrim on {d}."), { name: a.name, d: a.scrim.date }) : `${t(L("{name} sagt ab.", "{name} says no."), { name: a.name })} ${t(PARTY_WHY[a.why] || PARTY_WHY.busy)}`, a.yes ? undefined : "error");
                close();
                refresh();
              },
            },
            t(L("Scrim anfragen", "Ask for a scrim"))
          )
        );
      else if (p.scrim === "busy") out.push(h("small", { class: "rk-faint" }, errText("scrimBusy")));
    }
    return out.length ? h("div", { class: "rk-actions" }, out) : null;
  }

  // ------------------------------------------------------------------ section, tabs, home card

  ctx.ui.addSection({ id: SECTION, title: L("Ranked", "Ranked"), icon: "medal", order: 35 });
  ctx.ui.addTab({
    id: TAB_PLAY,
    section: SECTION,
    title: L("Spielen", "Play"),
    order: 1,
    visible: () => isPlayer(),
    render(el) {
      playHost = el;
      // the play page draws its own head (Competitive · Ranked and the mode switch): the shell's title steps aside
      if (el.parentElement && el.parentElement.classList) el.parentElement.classList.add("rk-own-head");
      drawPlay();
      loadPlay();
      return () => {
        playHost = null;
      };
    },
  });
  ctx.ui.addTab({
    id: TAB_BOARDS,
    section: SECTION,
    title: L("Ranglisten", "Leaderboards"),
    order: 2,
    visible: () => !!compact(),
    render(el) {
      boardsHost = el;
      if (el.parentElement && el.parentElement.classList) el.parentElement.classList.add("rk-own-head");
      drawBoards();
      loadBoards();
      return () => {
        boardsHost = null;
      };
    },
  });

  ctx.ui.addHomeCard({
    id: "ranked.home",
    order: 32,
    title: L("Ranked", "Ranked"),
    icon: "medal",
    // a tile on Home (next to Training and the inbox): Ranked one press away, your ranks on it
    tile: {
      open: () => {
        const c = compact();
        ctx.ui.select(c && c.player ? TAB_PLAY : TAB_BOARDS);
      },
      // the Ranked page's own picture (the car on the podium), as on its page head
      get art() {
        return ctx.ui.asset ? ctx.ui.asset("sections/ranked.jpg") : null;
      },
    },
    visible: () => !!compact(),
    badge: () => {
      const c = compact();
      return c && c.invites ? c.invites : 0;
    },
    hint: () => {
      const c = compact();
      if (!c) return null;
      if (!c.player) return c.top ? t(L("Nummer 1 im 2v2: {n} ({m})", "#1 in 2v2: {n} ({m})"), { n: c.top.name, m: fmt(c.top.mmr) }) : null;
      if (!c.started) return t(L("Wähle deinen Start-Rang", "Pick your start rank"));
      const parts = MODES.filter((m) => c.modes[m]).map((m) => {
        const x = c.modes[m];
        return x.tier != null ? `${MODE[m]} ${rankLabel(x.tier, x.div)}${x.pos ? ` ${pos(x.pos)}` : ""}` : `${MODE[m]} ${x.placed}/${x.of}`;
      });
      return parts.join(" · ") || t(L("Noch nicht gespielt", "Not played yet"));
    },
    render(el) {
      const c = compact();
      if (!c) return;
      if (!c.player) {
        el.append(h("div", { class: "rk-hc" }, h("button", { class: "rlc-btn small", "data-focus-key": "home/ranked/boards", onclick: () => ctx.ui.select(TAB_BOARDS) }, t(L("Ranglisten ansehen", "View leaderboards")))));
        return;
      }
      el.append(
        h(
          "div",
          { class: "rk-hc" },
          h(
            "div",
            { class: "rk-hc-modes" },
            MODES.map((m) => {
              const x = c.modes[m];
              return h(
                "div",
                { class: "rk-hc-m" },
                emblem(x && x.tier != null ? x.tier : -1, 44),
                h("b", null, MODE[m]),
                h("small", null, x ? (x.tier != null ? rankLabel(x.tier, x.div) : t(L("Platzierung {a}/{b}", "Placement {a}/{b}"), { a: x.placed, b: x.of })) : "–"),
                x && x.pos ? h("small", { class: "rk-faint" }, pos(x.pos)) : null,
                x && x.bonus ? h("small", { class: "rk-hc-bonus", title: t(BONUS_HOW) }, t(L("{s} Siege in Folge · +{n} Bonus", "{s} wins in a row · +{n} bonus"), { s: x.streak, n: x.bonus })) : null
              );
            })
          ),
          c.games ? h("div", { class: "rk-faint" }, t(c.games === 1 ? L("{n} Spiel heute (Grenze {l})", "{n} game today (limit {l})") : L("{n} Spiele heute (Grenze {l})", "{n} games today (limit {l})"), { n: c.games, l: c.limit })) : null,
          c.party ? h("div", { class: "rk-faint" }, t(L("In der Party mit {name} · heute {w}-{l}", "In a party with {name} · today {w}-{l}"), { name: c.party.name, w: c.party.w, l: c.party.l })) : null,
          h(
            "div",
            { class: "rk-actions" },
            h("button", { class: "rlc-btn small gold", "data-focus-key": "home/ranked/play", onclick: () => ctx.ui.select(TAB_PLAY) }, t(L("Ranked spielen", "Play ranked"))),
            h("button", { class: "rlc-btn small", "data-focus-key": "home/ranked/boards", onclick: () => ctx.ui.select(TAB_BOARDS) }, t(L("Ranglisten", "Leaderboards")))
          )
        )
      );
    },
  });

  // ------------------------------------------------------------------ pushes and notices

  // a search started from inside Rocket League (held key after a ranked match): the search screen, as from the button
  ctx.on("nextQueued", async () => {
    if (isCard()) return;
    const v = await freshView();
    if (v && v.pending && !v.pending.started) openMatch(v.pending.found ? "found" : "search", v);
  });
  ctx.on("result", (r) => {
    if (r && r.ok !== false) showResult(r);
    refresh();
  });
  // the launch failed or the game ended without a result: the error screen (start again, or simulate it)
  ctx.on("failed", async () => {
    if (isCard()) return;
    // our own stop after a failure, or a start still on its way: no news
    const ours = () => !!(ms && (ms.cancelling || ms.busy));
    if (ours()) return;
    const v = await freshView();
    if (ours()) return;
    if (!v || !v.pending) {
      if (ms) closeMatch();
      return;
    }
    if (v.pending.started) {
      if (ms) ms.v = v;
      return;
    }
    if (ms) ms.busy = false;
    openMatch("error", v, v.pending.coop ? coopWhy(v.pending.coop.why) : t(L("Rocket League hat kein Ergebnis gemeldet: Das Spiel wurde beendet, bevor es fertig war.", "Rocket League reported no result: the game ended before it was over.")));
  });
  // the forfeit report came after the result: the screen on show says it now
  ctx.on("forfeit", (m) => {
    if (!m || !openResult || openResult.r.forfeit || Number(openResult.r.fixtureId) !== Number(m.fixtureId)) return;
    openResult.r.forfeit = m.forfeit;
    const v = openResult.el.querySelector(".rk-rs-verdict");
    if (v) v.after(forfeitChip(openResult.r));
  });
  ctx.on("scrim", (r) => {
    if (r && r.ok !== false) showScrim(r);
    refresh();
  });
  ctx.on("scrimFailed", () => {
    if (isCard()) return;
    ctx.ui.toast(t(L("Das Scrim kam nicht zustande. Du kannst es heute noch einmal starten oder simulieren.", "The scrim did not happen. You can start it again today or simulate it.")), "error");
    refresh();
  });
  // together: the start's step (the loading screen follows it)
  ctx.on("coopStage", (m) => {
    if (isCard() || !ms || !ms.v || !ms.v.pending || ms.v.pending.id !== m.id || !ms.v.pending.coop) return;
    ms.v.pending.coop.stage = m.stage;
    if (m.msg != null) ms.v.pending.coop.msg = m.msg;
    if (m.stage === "playing" && ms.stage === "loading") openMatch("live");
    else drawMatch();
  });
  // a co-op friend joined or left the party, or their game changed
  ctx.on("party", (m) => {
    if (isCard()) return;
    // our search in the host's queue ended without a match (the host's career said why)
    if (m && m.kind === "queue" && m.phase === "idle" && m.why && !["done", "cancelled", "called off", "left the search"].includes(m.why)) {
      const WHY = {
        off: L("Ranked ist in der Karriere des Hosts aus.", "Ranked is off in the host's career."),
        partyMode: L("Diesen Modus spielt dein Spieler dort nicht.", "Your player does not play this mode there."),
        party: L("Du bist nicht mehr in der Party.", "You are not in the party any more."),
      };
      ctx.ui.toast(t(L("Suche beendet: {why}", "Search ended: {why}"), { why: WHY[m.why] ? t(WHY[m.why]) : m.why }), "error");
    }
    refresh();
    // a co-op friend: the host's match on our guest screen (every page, not only Play)
    guestLook();
  });
  ctx.on("cancelled", (m) => {
    if (isCard()) return;
    if (ms && !ms.cancelling) closeMatch();
    loadPlay();
    // a co-op match called off by itself (the friend left the party or went offline): say who and why, once
    if (m && m.coop && m.why) {
      const who = m.name || t(L("Dein Co-op-Freund", "Your co-op friend"));
      const why = m.why === "offline" ? L("{name} ist offline gegangen.", "{name} went offline.") : L("{name} hat die Party verlassen.", "{name} left the party.");
      ctx.ui.toast(`${t(why, { name: who })} ${t(L("Das Match ist aufgelöst und zählt für niemanden.", "The match is called off and counts for nobody."))}`, "error");
    }
  });

  // the game's full-time screen is not for our fixtures (the main part hides them from the window too)
  try {
    ctx.hooks.around("hub:openFullTime", (next, id, ...rest) => (rankedFx.has(Number(id)) ? undefined : next(id, ...rest)));
  } catch (e) {
    /* a game version without it: the main part's filter is enough */
  }
  // "back" on our match screen: the core's overlay stack takes it first. While searching the screen is dismissable
  // (back leaves the queue, see mountOverlay); from "match found" on it is not, and back does nothing.
  /** after a window (re)load: a result that was not shown yet, or the screen of the queued or running match */
  async function resume() {
    if (isCard()) return;
    let v = null;
    try {
      v = await ctx.invoke("view");
    } catch (e) {
      return;
    }
    if (!v || v.career !== "player") return;
    if (v.last) showResult(v.last);
    else if (v.pending && !ms) {
      const st = stageOf(v);
      if (!st) return;
      // a match found earlier waits until the player goes to it: Rocket League never starts by itself
      if (st === "found") return waiting(v);
      openMatch(st, v);
    }
  }
  ctx.events.on("game:career-loaded", () => setTimeout(resume, 400));
  setTimeout(resume, 1200);

  const NOTE = {
    milestone: { title: L("Ranked-Meilenstein", "Ranked milestone"), action: L("Ansehen", "View"), tab: TAB_PLAY },
    invite: { title: L("{name} fragt auf Y nach {m}", "{name} asks on Y for {m}"), text: L("Zusammen spielen baut Chemie auf.", "Playing together builds chemistry."), action: L("Ansehen", "View"), tab: TAB_PLAY },
    signed: { title: L("{name} unterschreibt bei {club}", "{name} signs with {club}"), text: L("Von der Ranked-Rangliste zu den Profis.", "From the ranked ladder to the pros."), action: L("Ranglisten", "Leaderboards"), tab: TAB_BOARDS },
    creator: { title: L("{name} war im Gegnerteam", "{name} was on the other team"), text: L("Ein Content Creator der Szene. Mal sehen, ob das auf Y landet.", "A content creator of the scene. Let's see if it ends up on Y."), action: L("Ansehen", "View"), tab: TAB_PLAY },
    passed: { title: L("Du hast {name} überholt", "You passed {name}"), text: L("Auf der {m}-Rangliste stehst du jetzt vor ihm.", "On the {m} ladder you are ahead of him now."), action: L("Ranglisten", "Leaderboards"), tab: TAB_BOARDS },
    scrim: { title: L("{name} fragt nach einem Scrim", "{name} asks for a scrim"), text: L("{club} gegen dein Team, {bo}. Antworte im Ranked-Bereich.", "{club} against your team, {bo}. Answer in Ranked."), action: L("Ansehen", "View"), tab: TAB_PLAY },
    partyEnd: { title: L("{name} verlässt die Party", "{name} leaves the party"), text: L("{why} Heute zusammen: {w}-{l}.", "{why} Together today: {w}-{l}."), action: L("Ansehen", "View"), tab: TAB_PLAY },
    season: { title: L("Ranked-Saison {s} vorbei", "Ranked season {s} over"), text: L("Saison {next} beginnt mit neuen Platzierungsspielen. Endränge und Belohnungen sind im Verlauf.", "Season {next} starts with new placement matches. Final ranks and rewards are in the history."), action: L("Ansehen", "View"), tab: TAB_PLAY },
    reward: { title: L("Saison-Belohnungsstufe {lvl}", "Season reward level {lvl}"), text: L("Genug Siege in diesem Rang. Am Saisonende gehört die Stufe dir.", "Enough wins at this rank. At the season end the level is yours."), action: L("Ansehen", "View"), tab: TAB_PLAY },
  };
  const shown = new Set();
  function notify(list) {
    const fresh = (list || []).filter((n) => n && !shown.has(n.id));
    if (!fresh.length) return;
    for (const n of fresh) shown.add(n.id);
    ctx.invoke("seen", { ids: fresh.map((n) => n.id) }).catch(() => {});
    for (const n of fresh.slice(-2)) {
      const def = NOTE[n.kind];
      if (!def) continue;
      const vars = { name: n.name || "?", club: n.club || "", m: MODE[n.mode] || MODE[2], s: n.s || "", next: n.next || "", lvl: n.tier != null ? levelName(n.tier) : "", w: n.w || 0, l: n.l || 0, why: n.why && n.kind === "partyEnd" ? t(PARTY_WHY[n.why] || PARTY_WHY.done) : "", bo: n.bestOf ? `Bo${n.bestOf}` : "" };
      const text = n.kind === "milestone" ? (n.items || []).map(mileLabel).join(" · ") : t(def.text, vars);
      ctx.ui.notify({ kicker: L("Ranked", "Ranked"), icon: ctx.icon ? ctx.icon("medal", 16) : null, title: t(def.title, vars), text, action: { label: def.action, run: () => ctx.ui.select(def.tab) } });
    }
  }
  ctx.on("note", (n) => notify([n]));
  ctx
    .invoke("notes")
    .then((list) => notify(list))
    .catch(() => {});

  ctx.ui.addStyle(CSS);
  // the menu inside Rocket League draws Ranked its own way: the numbers and the steps come from here
  if (typeof RLC !== "undefined") RLC.ranked = {
    view: () => ctx.invoke("view"),
    start: async (/** @type {any} */ tier) => (await call("start", { tier })) && refresh(),
    queue, leaveQueue, startNow, openRewards, showHistory, openInvite, errText, emblem, rankLabel, levelName, rankOfMmr, seasonEnds, coopReady,
    bounds: (/** @type {number} */ mode) => (mode === 1 ? BOUNDS_SOLO : BOUNDS_TEAM),
    bits: { mileLabel, partyLine, forfeitText },
    invoke: (/** @type {string} */ action, /** @type {any} */ q) => ctx.invoke(action, q),
    call,
    party: {
      list: (/** @type {number} */ mode) => call("party", { mode }, true),
      why: (/** @type {string} */ x) => t(PARTY_WHY[x] || PARTY_WHY.busy),
      coopLine, chemLabel, coopWhy, scrim: scrimGo,
      coopGame: (/** @type {string} */ x) => t(COOP_GAME[x] || COOP_GAME.off),
    },
    // the leaderboards and a player's profile
    boards: {
      load: (/** @type {any} */ x) => ctx.invoke("leaderboard", Object.assign({ limit: 100 }, x)),
      profile: (/** @type {string} */ key) => call("profile", { key }),
      actions: profileActions,
      real: (/** @type {number} */ mode, /** @type {string} */ text) => call("realList", { mode, text }),
      filters: LB_FILTERS,
      shows: lbShows,
      REGION, crewBadge, peakText, dayOf,
    },
  };
};

const CSS = `
/* the friend's side of a co-op party: the host's party with the host's numbers */
.rk-fp .rk-fp-list { display: grid; gap: 6px; width: min(420px, 100%); margin: 6px 0 4px; }
.rk-fp .rk-fp-row { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; grid-template-rows: auto auto; column-gap: 10px; align-items: center; padding: 6px 10px; border-radius: 12px; background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.06); text-align: left; }
.rk-fp .rk-fp-row > :first-child { grid-row: 1 / 3; }
.rk-fp .rk-fp-row b { font-size: 14px; }
.rk-fp .rk-fp-row small { grid-column: 2; font-size: 12px; }
.rk-fp .rk-fp-row.you { border-color: rgba(229, 180, 83, 0.45); background: rgba(229, 180, 83, 0.08); }
.rk-fp .rk-fp-game { grid-column: 3; grid-row: 1 / 3; font-size: 11.5px; color: var(--rlc-text-faint, #8a8e96); }
.rk-fp .rk-fp-game.ok { color: var(--rlc-ok, #4fc883); }

/* full width and left-aligned, like every page of the shell */
.rk-page { display: grid; gap: 22px; padding: 18px 0 32px; width: 100%; margin: 0; box-sizing: border-box; }
/* the ranked home (Play): the shell's title steps aside, ours is drawn instead */
.rk-own-head > .rlc-page-title, .rk-own-head > .rlc-page-sub { display: none; }
.rk-page.rk-home { gap: clamp(14px, 2.6vh, 30px); padding: clamp(4px, 1.2vh, 16px) 0 8px; }
.rk-head { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 24px; }
.rk-head-k { color: var(--rlc-gold, #e5b453); font-size: 13px; font-weight: 650; letter-spacing: .28em; text-transform: uppercase; }
.rk-head h1 { margin: 4px 0 6px; font-size: clamp(40px, 5.4vh, 58px); font-weight: 800; letter-spacing: -.02em; line-height: 1.05; text-shadow: 0 2px 18px rgba(0,0,0,.6); }
.rk-head p { margin: 0; color: var(--rlc-text-dim); font-size: 15px; text-shadow: 0 1px 10px rgba(0,0,0,.7); }
.rk-head-r { justify-self: end; }
.rk-hist-b { display: inline-flex; gap: 10px; align-items: center; height: 52px; padding: 0 26px; border-radius: 999px; border: 1px solid rgba(240,199,104,.55); background: rgba(12,14,20,.88); color: var(--rlc-text); font: inherit; font-size: 17px; font-weight: 650; cursor: pointer; box-shadow: 0 8px 24px rgba(0,0,0,.35); backdrop-filter: blur(6px); }
.rk-hist-b .rlc-icon { color: var(--rlc-gold, #e5b453); }
.rk-hist-b:hover, .rk-hist-b:focus-visible { border-color: var(--rlc-gold, #e5b453); background: rgba(30,26,16,.92); }
.rk-switch { display: inline-flex; gap: 4px; padding: 5px; border-radius: 999px; background: rgba(12,14,20,.72); border: 1px solid rgba(255,255,255,.08); backdrop-filter: blur(6px); }
.rk-switch-b { min-width: 124px; height: 52px; border: 0; border-radius: 999px; background: transparent; color: var(--rlc-text); font: inherit; font-size: 20px; font-weight: 650; cursor: pointer; transition: background .15s, color .15s; }
.rk-switch-b:hover, .rk-switch-b:focus-visible { background: rgba(255,255,255,.06); }
.rk-switch-b.on { background: linear-gradient(180deg, #f0c768, #d9a943); color: #17130a; box-shadow: 0 6px 22px rgba(229,180,83,.28); }
.rk-ghost { display: inline-flex; gap: 8px; align-items: center; padding: 9px 16px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14); background: rgba(12,14,20,.55); color: var(--rlc-text); font: inherit; font-size: 14px; cursor: pointer; }
.rk-ghost:hover:not(:disabled), .rk-ghost:focus-visible { border-color: rgba(255,255,255,.3); background: rgba(255,255,255,.06); }
.rk-ghost:disabled { opacity: .45; cursor: default; }
.rk-ghost.big { padding: 14px 30px; font-size: 16px; }
.rk-stage { display: grid; grid-template-columns: minmax(0, 1fr) minmax(360px, 1.15fr) minmax(0, 1fr); align-items: center; gap: 28px; position: relative; }
.rk-side { display: grid; gap: 0; padding: 22px 30px 16px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); max-width: 430px; width: 100%; box-sizing: border-box; }
.rk-stage > .rk-side:first-child { justify-self: start; }
.rk-stage > .rk-side:last-child { justify-self: end; }
.rk-side-h { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
.rk-side-h b { font-size: 19px; }
.rk-side-h small { margin-left: auto; color: var(--rlc-text-faint); font-size: 13px; }
.rk-kv { display: flex; justify-content: space-between; align-items: baseline; gap: 14px; padding: 11px 0; border-bottom: 1px solid rgba(255,255,255,.07); font-size: 16px; color: var(--rlc-text-dim); }
.rk-side > .rk-kv:last-child, .rk-side-reward .rk-kv { border-bottom: 0; }
.rk-kv b { color: var(--rlc-text); font-size: 18px; font-family: var(--rlc-font-num); font-weight: 700; white-space: nowrap; }
.rk-kv b.up { color: var(--rlc-ok, #59c27a); }
.rk-kv b.down { color: var(--rlc-bad, #e8665f); }
.rk-kv b.gold { color: var(--rlc-gold, #e5b453); }
.rk-kv b.faint { color: var(--rlc-text-faint); font-size: 13.5px; font-family: inherit; font-weight: 500; }
.rk-side-reward { display: grid; gap: 0; padding-top: 2px; }
.rk-side-reward .rk-prog { height: 6px; margin: 2px 0 6px; }
.rk-side-tag { padding: 3px 9px; border-radius: 999px; background: rgba(240,199,104,.12); color: var(--rlc-gold, #e5b453) !important; font-size: 11.5px !important; font-weight: 650; }
.rk-count { display: grid; gap: 10px; padding: 4px 0 14px; border-bottom: 1px solid rgba(255,255,255,.07); }
.rk-count-n { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.rk-count-n b { font-size: 42px; line-height: 1; font-weight: 800; font-family: var(--rlc-font-num); color: var(--rlc-text); }
.rk-count-n b.small { font-size: 20px; font-family: inherit; }
.rk-count-n span { font-size: 17px; color: var(--rlc-text-dim); font-weight: 600; }
.rk-count-n small { margin-left: auto; color: var(--rlc-text-faint); font-size: 13.5px; }
.rk-prog.season { height: 6px; }
.rk-side-reward small { color: var(--rlc-text-faint); font-size: 12.5px; margin-top: -6px; }
.rk-prog { height: 10px; border-radius: 6px; background: rgba(255,255,255,.08); overflow: hidden; }
.rk-prog i { display: block; height: 100%; border-radius: 6px; background: linear-gradient(90deg, #d9a943, #f3cf6b); }
.rk-center { position: relative; display: grid; justify-items: center; gap: 10px; text-align: center; padding-top: 6px; }
.rk-arc { position: absolute; left: 50%; top: -14px; width: min(1180px, 66vw); height: 300px; transform: translateX(-50%); border-radius: 50%; border-top: 2px solid rgba(240,199,104,.75); box-shadow: 0 -10px 30px -12px rgba(240,199,104,.55); -webkit-mask-image: linear-gradient(90deg, transparent, #000 30%, #000 70%, transparent); mask-image: linear-gradient(90deg, transparent, #000 30%, #000 70%, transparent); pointer-events: none; z-index: -1; }
.rk-center::before { content: ""; position: absolute; left: 50%; top: 40px; width: 420px; height: 220px; transform: translateX(-50%); background: radial-gradient(ellipse at center, rgba(240,199,104,.16), transparent 65%); pointer-events: none; z-index: -1; }
.rk-center-e { line-height: 0; filter: drop-shadow(0 14px 30px rgba(0,0,0,.5)); }
.rk-center-e .rk-emb-img { width: clamp(130px, 17vh, 190px); height: clamp(130px, 17vh, 190px); }
.rk-center-r { font-size: clamp(28px, 3.6vh, 38px); font-weight: 800; letter-spacing: -.01em; }
.rk-center-m { color: var(--rlc-text-dim); font-size: 22px; }
.rk-center-m b { color: var(--rlc-text); font-size: 26px; font-family: var(--rlc-font-num); }
.rk-center .rk-pips { margin: 8px 0 6px; }
.rk-center .rk-pips i { width: 12px; height: 12px; }
.rk-center > .rk-go { margin-top: 14px; display: inline-flex; flex-direction: row; gap: 12px; align-items: center; justify-content: center; min-width: 420px; height: 66px; border: 0; border-radius: 16px; background: linear-gradient(180deg, #f3cd72, #d9a943); color: #17130a; font: inherit; font-size: 21px; font-weight: 750; cursor: pointer; box-shadow: 0 10px 34px rgba(229,180,83,.3), inset 0 1px 0 rgba(255,255,255,.4); transition: transform .12s, box-shadow .12s; }
.rk-go:hover:not(:disabled), .rk-go:focus-visible { transform: translateY(-1px); box-shadow: 0 14px 40px rgba(229,180,83,.42), inset 0 1px 0 rgba(255,255,255,.4); }
.rk-go:disabled { opacity: .45; cursor: default; box-shadow: none; }
.rk-fp-career { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,.07); }
.rk-fp-search { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; margin-top: 8px; }
.rk-fp-search .rk-vs { margin-top: 0; }
.rk-fp-search .rk-vs-b { min-width: 0; padding: 0 14px; }
.rk-fp-search > .rk-go { display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 20px; border: 0; border-radius: 12px; background: linear-gradient(180deg, #f3cd72, #d9a943); color: #17130a; font: inherit; font-size: 15px; font-weight: 750; cursor: pointer; box-shadow: 0 8px 24px rgba(229,180,83,.25); }
.rk-fp-search > .rk-go:hover:not(:disabled), .rk-fp-search > .rk-go:focus-visible { transform: translateY(-1px); }
.rk-fp-search > .rk-go:disabled { opacity: .45; cursor: default; box-shadow: none; }
.rk-fp-searching { color: var(--rlc-text); font-size: 14px; }
.rk-fp-clock { font-family: var(--rlc-font-num); color: var(--rlc-gold-2); margin-left: 4px; }
.rk-vs { display: inline-flex; gap: 4px; margin-top: 10px; padding: 4px; border-radius: 12px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.07); }
.rk-vs-b { min-width: 150px; height: 34px; padding: 0 16px; border: 0; border-radius: 9px; background: none; color: var(--rlc-text-dim); font: inherit; font-size: 13.5px; font-weight: 650; cursor: pointer; }
.rk-vs-b:hover, .rk-vs-b:focus-visible { color: var(--rlc-text); background: rgba(255,255,255,.05); }
.rk-vs-b.on { background: rgba(229,180,83,.16); color: var(--rlc-gold-2); }
.rk-sim { background: none; border: 0; color: var(--rlc-text-faint); font: inherit; font-size: 13.5px; cursor: pointer; padding: 4px 10px; border-radius: 8px; }
.rk-sim:hover:not(:disabled), .rk-sim:focus-visible { color: var(--rlc-text); background: rgba(255,255,255,.05); }
.rk-sim:disabled { opacity: .45; cursor: default; }
.rk-why { color: var(--rlc-text-faint); font-size: 13px; max-width: 460px; }
.rk-why.warn { color: var(--rlc-warn, #e6a23c); }
.rk-friends { display: flex; align-items: center; gap: 22px; padding: 18px 30px; border-radius: 24px; background: linear-gradient(180deg, rgba(22,25,33,.82), rgba(14,16,22,.82)); border: 1px solid rgba(255,255,255,.08); }
.rk-friends.on { border-color: rgba(240,199,104,.35); }
.rk-friends-i { line-height: 0; color: var(--rlc-text); opacity: .9; }
.rk-friends-t { display: grid; gap: 3px; min-width: 0; }
.rk-friends-t b { font-size: 18px; }
.rk-friends-t small { color: var(--rlc-text-dim); font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rk-friends-r { margin-left: auto; display: flex; align-items: center; gap: 14px; flex: 0 0 auto; }
.rk-round, .rk-av { display: inline-grid; place-items: center; width: 54px; height: 54px; border-radius: 50%; box-sizing: border-box; font: inherit; }
.rk-round { border: 1px solid rgba(255,255,255,.2); background: transparent; color: var(--rlc-text); font-size: 26px; font-weight: 300; cursor: pointer; }
.rk-round:hover:not(:disabled), .rk-round:focus-visible { border-color: rgba(255,255,255,.4); background: rgba(255,255,255,.06); }
.rk-round:disabled { opacity: .4; cursor: default; }
.rk-av { background: linear-gradient(160deg, #2b3242, #171b24); border: 2px solid rgba(255,255,255,.12); color: var(--rlc-text); font-size: 16px; font-weight: 750; letter-spacing: .02em; }
.rk-av.in { border-color: rgba(89,194,122,.75); }
button.rk-av.ask { border: 2px dashed rgba(240,199,104,.8); color: var(--rlc-gold, #e5b453); cursor: pointer; animation: rk-ask 1.8s ease-in-out infinite; }
@keyframes rk-ask { 50% { box-shadow: 0 0 0 6px rgba(240,199,104,.12); } }
.rk-friends-sep { width: 1px; height: 46px; background: rgba(255,255,255,.12); margin: 0 6px; }
@media (max-width: 1300px) { .rk-stage { grid-template-columns: 1fr 1fr; } .rk-center { grid-column: 1 / -1; order: -1; } .rk-go { min-width: 320px; } .rk-head { grid-template-columns: 1fr auto; } .rk-head-r { display: none; } }
@media (prefers-reduced-motion: reduce) { button.rk-av.ask { animation: none; } }
/* the leaderboards */
.rk-page.rk-lb { gap: 18px; padding: clamp(4px, 1.2vh, 16px) 0 8px; }
.rk-lb-head { display: flex; align-items: center; gap: 24px 36px; flex-wrap: wrap; }
.rk-lb-head .rk-head-t { flex: 0 0 auto; margin-right: 24px; }
.rk-lb-head h1 { margin: 2px 0 0; font-size: clamp(36px, 4.6vh, 50px); font-weight: 800; letter-spacing: -.02em; text-shadow: 0 2px 18px rgba(0,0,0,.6); }
.rk-lb-head .rk-head-k { font-size: 12.5px; letter-spacing: .12em; }
.rk-lb-ctl { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; }
.rk-lb-sep { width: 1px; height: 34px; background: rgba(255,255,255,.14); }
.rk-switch.small { padding: 4px; }
.rk-switch.small .rk-switch-b { min-width: 84px; height: 42px; font-size: 16px; display: inline-flex; gap: 8px; align-items: center; justify-content: center; }
.rk-switch.small.regions .rk-switch-b { min-width: 0; padding: 0 16px; font-size: 15px; }
.rk-dd { position: relative; margin-left: auto; display: inline-flex; align-items: center; }
.rk-dd select { appearance: none; -webkit-appearance: none; min-width: 190px; height: 50px; padding: 0 46px 0 22px; border-radius: 999px; border: 1px solid rgba(255,255,255,.12); background: rgba(12,14,20,.72); color: var(--rlc-text); font: inherit; font-size: 16px; cursor: pointer; }
.rk-dd select:focus-visible, .rk-dd select:hover { border-color: rgba(255,255,255,.3); }
.rk-dd .rlc-icon { position: absolute; right: 18px; pointer-events: none; transform: rotate(90deg); color: var(--rlc-text-dim); }
.rk-dd option { background: #12151c; color: var(--rlc-text); }
.rk-lb-me { position: relative; overflow: hidden; display: flex; align-items: center; gap: 26px; padding: 14px 36px; border-radius: 20px; background: linear-gradient(180deg, rgba(22,25,33,.9), rgba(14,16,22,.9)); border: 1px solid rgba(255,255,255,.08); }
.rk-lb-me-e { line-height: 0; filter: drop-shadow(0 8px 18px rgba(0,0,0,.5)); }
.rk-lb-me-p { display: grid; gap: 2px; }
.rk-lb-me-p small { color: var(--rlc-text-dim); font-size: 14px; }
.rk-lb-me-p b { font-size: 30px; font-weight: 800; font-family: var(--rlc-font-num); }
.rk-lb-me-sep { width: 1px; height: 44px; background: rgba(255,255,255,.12); }
.rk-lb-me-r { display: grid; gap: 3px; }
.rk-lb-me-r b { font-size: 19px; }
.rk-lb-me-r span { color: var(--rlc-text-dim); font-size: 15px; }
.rk-lb-streak { position: absolute; right: 2%; top: -10%; width: 42%; height: 130%; pointer-events: none; background: radial-gradient(ellipse 60% 6% at 60% 55%, rgba(255,214,120,.95), rgba(240,170,60,.5) 40%, transparent 70%); transform: rotate(-17deg); filter: blur(1px); opacity: .9; }
.rk-lb-streak::after { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse 70% 25% at 70% 55%, rgba(240,170,60,.22), transparent 70%); }
.rk-lb-table { display: grid; padding: 8px 22px 10px; border-radius: 20px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.07); }
.rk-lb-rows { display: grid; max-height: calc(100vh - 620px); min-height: 180px; overflow-y: auto; }
.rk-lb .rk-row { grid-template-columns: 70px 90px 90px minmax(0, 1fr) 140px 110px 90px; gap: 10px; padding: 7px 8px; border-top: 1px solid rgba(255,255,255,.05); font-size: 16px; }
.rk-lb .rk-row.head { padding: 12px 8px; font-size: 13px; letter-spacing: .08em; border-top: 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.rk-lb .rk-row > span:nth-child(-n+3), .rk-lb .rk-row > span:nth-child(n+6) { text-align: center; justify-self: center; }
.rk-lb .rk-row > span:nth-child(5) { justify-self: center; }
.rk-lb .rk-row-e { line-height: 0; }
.rk-lb .rk-mmr { font-weight: 650; }
.rk-lb .rk-name { display: inline-flex; gap: 8px; align-items: center; min-width: 0; }
.rk-lb .rk-name b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; }
.rk-lb .rk-name small { color: var(--rlc-text-faint); font-size: 13.5px; }
.rk-verified { line-height: 0; display: inline-flex; }
.rk-lb .rk-org { color: var(--rlc-text); }
.rk-lb .rk-org.rk-fa { color: var(--rlc-text-dim); }
.rk-lb .rk-reg { font-weight: 600; }
.rk-trend { font-weight: 700; }
.rk-trend i { font-style: normal; font-size: 13px; }
.rk-trend.up { color: var(--rlc-ok, #59c27a); }
.rk-trend.down { color: var(--rlc-bad, #e8665f); }
.rk-place { display: inline-grid; place-items: center; min-width: 32px; height: 22px; padding: 0 6px; border-radius: 7px; font-size: 13px; font-weight: 800; font-family: var(--rlc-font-num); }
.rk-place.p1 { background: linear-gradient(180deg, #f3cd72, #c9962f); color: #3a2a07; }
.rk-place.p2 { background: linear-gradient(180deg, #d6dbe2, #8e98a5); color: #1c2026; }
.rk-place.p3 { background: linear-gradient(180deg, #d9a273, #9a6238); color: #2a1709; }
.rk-crown { line-height: 0; }
@media (max-width: 1300px) { .rk-lb .rk-row { grid-template-columns: 56px 60px 80px minmax(0, 1fr) 110px 70px 70px; } .rk-dd { margin-left: 0; } }
/* the history panel */
.rk-hy { display: grid; gap: 16px; min-width: 0; }
.rk-hy-day { color: var(--rlc-text-dim); font-size: 13.5px; }
.rk-hy-modes { display: grid; gap: 2px; }
.rk-hy-m { display: grid; grid-template-columns: 44px minmax(0, 1.1fr) minmax(0, 1.6fr) minmax(0, 1.2fr) minmax(0, .9fr) auto; gap: 10px; align-items: center; padding: 6px 0; border-top: 1px solid var(--rlc-line); font-size: 13.5px; }
.rk-hy-cols { display: grid; grid-template-columns: 3fr 2fr; gap: 24px; }
.rk-hy h3 { margin: 0 0 6px; font-size: 12.5px; color: var(--rlc-text-dim); text-transform: uppercase; letter-spacing: .06em; }
.rk-note { color: var(--rlc-text-dim); margin: 0; }
.rk-faint { color: var(--rlc-text-faint); font-size: 13px; }
.rk-kicker { color: var(--rlc-gold); font-size: 12px; font-weight: 750; letter-spacing: .12em; text-transform: uppercase; }
.rk-emb { display: inline-grid; place-items: center; line-height: 0; filter: drop-shadow(0 3px 6px rgba(0,0,0,.35)); }
.rk-emb.none { opacity: .55; }
.rk-emb.art { display: inline-grid; justify-items: center; align-content: start; gap: 3px; }
.rk-emb.art.none { opacity: .9; }
.rk-emb-img { display: block; object-fit: contain; image-rendering: auto; }
.rk-emb-step { display: block; line-height: 0; filter: drop-shadow(0 1px 2px rgba(0,0,0,.7)); }
.rk-mode.art { position: relative; overflow: hidden; background-size: cover; background-position: 62% center; background-repeat: no-repeat; border-color: rgba(255,255,255,.1); }
.rk-season-bar { display: flex; flex-wrap: wrap; gap: 10px 28px; align-items: center; justify-content: space-between; padding: 12px 18px; margin: 10px 0; }
.rk-sb-head { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
.rk-sb-head small, .rk-sb-lvl small { color: var(--rlc-text-dim); text-transform: uppercase; letter-spacing: .06em; font-size: 11px; }
.rk-sb-head b { font-size: 18px; }
.rk-sb-reward { display: flex; gap: 10px; align-items: center; }
.rk-sb-lvl { display: flex; flex-direction: column; gap: 2px; }
.rk-sb-prog { display: inline-flex; gap: 8px; align-items: center; font-size: 12px; color: var(--rlc-text-dim); }
.rk-sb-bar { display: inline-block; width: 90px; height: 6px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; }
.rk-sb-bar i { display: block; height: 100%; background: var(--rlc-accent, #f3cf6b); }
.rk-day { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; justify-content: flex-start; }
.rk-day > .rk-day-v { padding: 8px 16px; border-radius: 999px; border: 1px solid var(--rlc-line); background: rgba(255,255,255,.03); font-size: 15px; }
.rk-day-v { display: inline-flex; gap: 6px; align-items: baseline; color: var(--rlc-text-dim); }
.rk-day-v b { color: var(--rlc-text); font-family: var(--rlc-font-num); font-size: 20px; }
.rk-day-v.warn, .rk-day-v.warn b { color: var(--rlc-warn, #e6a23c); }
.rk-modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; }
.rk-mode { display: grid; gap: 14px; justify-items: center; align-content: start; text-align: center; padding: 30px 26px 28px; border-radius: 22px; min-height: 430px; box-sizing: border-box; }
.rk-mode-h { display: flex; gap: 10px; align-items: baseline; }
.rk-mode-h b { font-size: 34px; font-weight: 800; }
.rk-mode-h small { color: var(--rlc-text-faint); font-size: 15px; }
.rk-mode-e { margin: 6px 0; filter: drop-shadow(0 10px 26px rgba(0,0,0,.45)); }
.rk-mode-r { font-weight: 800; font-size: 22px; }
.rk-mode .rk-bar { height: 8px; }
.rk-mode-s { display: flex; flex-wrap: wrap; gap: 6px 16px; justify-content: center; font-size: 15px; color: var(--rlc-text-dim); }
.rk-mode-go { margin-top: auto; display: grid; gap: 10px; justify-items: center; }
.rk-mode-go > .rlc-btn.gold { min-height: 50px; min-width: 200px; justify-content: center; font-size: 17px; display: inline-flex; gap: 10px; align-items: center; }
.rk-mode-go > .rk-mode-sim { display: inline-flex; gap: 6px; align-items: center; justify-content: center; min-width: 200px; font-size: 13.5px; }
.rk-mode-why { max-width: 280px; color: var(--rlc-text-faint); font-size: 12.5px; line-height: 1.35; }
.rk-mode-s b { color: var(--rlc-text); font-family: var(--rlc-font-num); }
.rk-bar { width: 80%; height: 6px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; }
.rk-bar i { display: block; height: 100%; background: var(--rlc-gold); }
.rk-pips { display: flex; gap: 4px; }
.rk-pips i { width: 10px; height: 10px; border-radius: 50%; background: rgba(255,255,255,.1); }
.rk-pips i.on { background: var(--rlc-gold); }
.up { color: var(--rlc-ok, #59c27a); }
.down { color: var(--rlc-bad, #e8665f); }
.rk-cols { display: grid; grid-template-columns: 3fr 2fr; gap: 22px; }
.rk-log h3, .rk-seasons h3 { margin: 0 0 8px; font-size: 15px; }
.rk-log-r { display: grid; grid-template-columns: 26px 42px 58px minmax(0, 1fr) max-content 52px max-content; gap: 8px; align-items: center; padding: 5px 0; border-top: 1px solid var(--rlc-line); font-size: 13.5px; }
.rk-log-r b { text-align: center; border-radius: 6px; }
.rk-log-r small { white-space: nowrap; color: var(--rlc-text-faint); }
.rk-log-mmr { white-space: nowrap; color: var(--rlc-text-dim, var(--rlc-text-faint)); font-variant-numeric: tabular-nums; }
.rk-pb-sub { display: block; margin-top: 2px; font-size: 9.5px; letter-spacing: 0.01em; color: var(--rlc-text-faint); white-space: nowrap; }
.rk-log-r.w b { color: var(--rlc-ok, #59c27a); }
.rk-log-r.l b { color: var(--rlc-bad, #e8665f); }
.rk-log-o { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--rlc-text-dim); }
.rk-season { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; padding: 6px 0; border-top: 1px solid var(--rlc-line); font-size: 13px; }
.rk-season span, .rk-badge { display: inline-flex; gap: 4px; align-items: center; }
.rk-rewards { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.rk-badge { padding: 3px 8px; border-radius: 999px; background: rgba(255,255,255,.05); border: 1px solid var(--rlc-line); font-size: 12px; }
.rk-badge.no1, .rk-badge.top10, .rk-badge.top100 { border-color: rgba(229,180,83,.5); color: var(--rlc-gold); }
.rk-invites .rk-inv { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.rk-mode-bonus { display: flex; justify-content: center; margin-top: 6px; }
.rk-bonus { font-weight: 700; }
.rk-ms-bonus { display: flex; justify-content: center; margin-top: 6px; }
.rk-log-bonus { font-style: normal; font-size: 11px; color: var(--rlc-gold); }
.rk-hc-bonus { color: var(--rlc-gold); font-weight: 700; }
.rk-party { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
.rk-party.on { border-color: rgba(243,207,107,.45); }
.rk-party-t { display: grid; gap: 2px; flex: 1 1 280px; }
.rk-party-t b { display: inline-flex; gap: 8px; align-items: center; font-size: 16px; }
.rk-party-c { display: inline-flex; gap: 10px; align-items: center; }
.rk-chem.good { color: #8fe6a0; }
.rk-chem.bad { color: #ff8a80; }
.rk-pinv { display: grid; gap: 16px; }
.rk-pinv-h { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; }
.rk-chips { display: inline-flex; gap: 8px; }
.rk-pi-g { display: grid; gap: 8px; }
.rk-side-h .rk-rw-btn { margin-left: auto; display: inline-flex; align-items: center; gap: 7px; padding: 7px 14px !important; border: 1px solid rgba(240,199,104,.45); cursor: pointer; font-family: inherit; font-size: 13.5px !important; font-weight: 700; }
.rk-rw-btn:hover, .rk-rw-btn:focus-visible { background: rgba(240,199,104,.22); outline: none; }
.rk-rw { display: flex; flex-direction: column; gap: 14px; }
.rk-rw-list { display: flex; flex-direction: column; gap: 8px; }
.rk-rw-row { display: grid; grid-template-columns: 52px minmax(180px, 1fr) auto 80px; gap: 14px; align-items: center; padding: 10px 14px; border: 1px solid var(--rlc-line); border-radius: 14px; background: rgba(255,255,255,.02); }
.rk-rw-row.got { border-color: rgba(79,200,131,.35); background: rgba(79,200,131,.05); }
.rk-rw-top { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: rgba(229,180,83,.12); color: var(--rlc-gold); font: 800 14px var(--rlc-font-num); }
.rk-rw-what { display: flex; flex-direction: column; gap: 2px; }
.rk-rw-what b { font-size: 15px; }
.rk-rw-gets { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.rk-rw-plate { padding: 5px 11px; border-radius: 8px; background: rgba(0,0,0,.4); border: 1px solid rgba(255,255,255,.06); color: #e8e8eb; font: 800 12.5px var(--rlc-font-num); letter-spacing: .06em; text-transform: uppercase; white-space: nowrap; }
.rk-rw-plate.glow { text-shadow: 0 0 8px var(--rw-glow), 0 0 2px var(--rw-glow); animation: rk-rw-glow 2.6s ease-in-out infinite; }
@keyframes rk-rw-glow { 50% { text-shadow: 0 0 14px var(--rw-glow), 0 0 4px var(--rw-glow); } }
@media (prefers-reduced-motion: reduce) { .rk-rw-plate.glow { animation: none; } }
.rk-rw-state { text-align: right; color: var(--rlc-ok); font-size: 12.5px; font-weight: 700; }
.rk-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 7px; vertical-align: middle; background: rgba(255,255,255,.2); }
.rk-dot.on { background: var(--rlc-ok); box-shadow: 0 0 6px rgba(79,200,131,.55); }
.rk-av.coop { position: relative; }
.rk-av.coop::after { content: ""; position: absolute; right: -1px; bottom: -1px; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--rlc-bg, #0d0f14); background: var(--rlc-warn, #e5b453); }
.rk-av.coop.ready::after { background: var(--rlc-ok); }
.rk-coop-steps { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; margin: 0 auto; }
.rk-coop-step { display: flex; align-items: center; gap: 12px; color: var(--rlc-text-faint); font-size: 15px; }
.rk-coop-step i { width: 12px; height: 12px; border-radius: 50%; border: 2px solid currentColor; flex: none; }
.rk-coop-step.done { color: var(--rlc-text-dim); }
.rk-coop-step.done i { background: var(--rlc-ok); border-color: var(--rlc-ok); }
.rk-coop-step.now { color: var(--rlc-text); font-weight: 600; }
.rk-coop-step.now i { border-color: var(--rlc-gold); box-shadow: 0 0 0 4px rgba(229,180,83,.18); animation: rk-coop-pulse 1.2s ease-in-out infinite; }
@keyframes rk-coop-pulse { 50% { box-shadow: 0 0 0 7px rgba(229,180,83,.06); } }
.rk-pi { display: grid; grid-template-columns: 44px 1fr auto auto; gap: 12px; align-items: center; padding: 8px 12px; border: 1px solid var(--rlc-line); border-radius: 12px; background: rgba(255,255,255,.02); }
.rk-pi.off { opacity: .6; }
.rk-pi-t { display: grid; gap: 2px; min-width: 0; }
.rk-pi-s { display: inline-flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-end; }
.rk-pi-why { color: var(--rlc-text-faint); max-width: 200px; text-align: right; }
.rk-pb-tags i.party { color: var(--rlc-gold); border-color: rgba(243,207,107,.5); }
.rk-pb-tags i.chem.up { color: #8fe6a0; }
.rk-pb-tags i.chem.down { color: #ff8a80; }
.crew-badge { display: inline-flex; width: 1em; height: 1em; margin-left: 0.3em; vertical-align: -0.12em; filter: drop-shadow(0 0 4px currentColor); }
.crew-badge svg { width: 100%; height: 100%; display: block; }
.rk-prof-crew { display: flex; align-items: baseline; gap: 4px 8px; flex-wrap: wrap; font-size: 15px; }
.rk-prof-crew > span:last-child { color: var(--rlc-text-dim); font-size: 13px; }
.rk-party-mmr { display: flex; flex-wrap: wrap; gap: 4px 14px; flex: 1 1 100%; color: var(--rlc-text-dim); font-size: 13px; }
.rk-party-ms { display: grid; gap: 8px; flex: 1 1 100%; }
.rk-party-m { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; }
.rk-rs-pm { display: inline-flex; gap: 6px; align-items: center; }
.rk-scrims { display: grid; gap: 10px; }
.rk-scrim { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; justify-content: space-between; }
.rk-scrim.today span:first-child { color: var(--rlc-gold); font-weight: 700; }
.rk-scrim-res { display: grid; gap: 8px; justify-items: center; text-align: center; }
.rk-ms-group { color: var(--rlc-gold); font-size: 14px; font-weight: 650; margin-top: 4px; }
.rk-rs-party { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; justify-content: center; font-size: 14px; }
.rk-inv span { display: inline-flex; gap: 8px; align-items: center; }
.rk-start { display: grid; gap: 8px; max-width: 640px; }
.rk-start h2 { margin: 0; }
.rk-start-opts { display: grid; gap: 10px; padding: 8px 0 0; }
/* the start choice is on the page, not in a dialog: its own look (the dialog's .rlc-ov-opt does not reach pages) */
.rk-start-opt { display: grid; gap: 4px; text-align: left; padding: 14px 18px; border-radius: 14px; border: 1px solid var(--rlc-line-2);
  background: rgba(255,255,255,.035); color: var(--rlc-text); font: inherit; cursor: pointer; transition: border-color var(--rlc-speed), background var(--rlc-speed); }
.rk-start-opt b { font-size: 15px; }
.rk-start-opt small { color: var(--rlc-text-dim); font-size: 13px; }
.rk-start-opt:hover, .rk-start-opt.gp-focus { border-color: var(--rlc-gold); background: var(--rlc-gold-soft); }
.rk-match { display: grid; gap: 16px; justify-items: center; text-align: center; padding: 30px; }
.rk-match .rk-actions .rlc-btn { min-height: 48px; }
.rk-vs { display: grid; grid-template-columns: 1fr auto 1fr; gap: 16px; align-items: center; }
.rk-side { display: grid; gap: 8px; }
.rk-side.theirs { text-align: right; }
.rk-vs-mid { display: grid; justify-items: center; gap: 4px; }
.rk-vs-mid b { font-size: 28px; color: var(--rlc-gold); }
.rk-vs-mid small { color: var(--rlc-text-dim); }
.rk-who { display: grid; gap: 2px; padding: 8px 12px; border-radius: 12px; background: rgba(255,255,255,.035); border: 1px solid var(--rlc-line); }
.rk-who.pro { border-color: rgba(229,180,83,.35); }
.rk-who small { color: var(--rlc-text-faint); }
.rk-who-m { display: inline-flex; gap: 6px; align-items: center; font-family: var(--rlc-font-num); font-size: 13px; color: var(--rlc-text-dim); }
.rk-side.theirs .rk-who-m { justify-content: flex-end; }
.rk-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.rk-actions .rlc-btn { display: inline-flex; gap: 8px; align-items: center; }
.rk-filters { display: grid; gap: 8px; }
.rk-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.rk-tab { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--rlc-line-2, var(--rlc-line)); background: rgba(255,255,255,.03); color: var(--rlc-text-dim); font: 600 13px var(--rlc-font); cursor: pointer; }
.rk-tab.on { background: var(--rlc-gold); border-color: transparent; color: var(--rlc-gold-ink, #111); }
.rk-tab:hover, .rk-tab.gp-focus { border-color: var(--rlc-gold); }
.rk-me { display: flex; gap: 12px; align-items: center; }
.rk-board { display: grid; padding: 6px 10px; }
.rk-row { display: grid; grid-template-columns: 56px 30px 70px minmax(0, 1fr) 110px 60px 70px; gap: 10px; align-items: center; padding: 6px 8px; border: 0; border-top: 1px solid var(--rlc-line);
  background: none; color: var(--rlc-text); font: 14px var(--rlc-font); text-align: left; cursor: pointer; border-radius: 8px; }
.rk-row.head { color: var(--rlc-text-faint); font-size: 12px; text-transform: uppercase; letter-spacing: .06em; border-top: 0; cursor: default; }
.rk-row:not(.head):hover, .rk-row.gp-focus { background: var(--rlc-gold-soft); }
.rk-row.me { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.rk-row.known .rk-name { font-weight: 700; }
.rk-pos, .rk-mmr { font-family: var(--rlc-font-num); }
.rk-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rk-name small { color: var(--rlc-text-faint); }
.rk-name small.rk-real-tag { color: var(--rlc-gold, #e5b453); font-weight: 600; }
.rk-real { display: grid; gap: 8px; }
.rk-real .rk-note { margin: 0; }
.rk-real .rk-warn { color: #f0b45a; }
.rk-real-text { width: 100%; box-sizing: border-box; resize: vertical; min-height: 120px; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.12); background: rgba(0,0,0,.25); color: inherit; font: 12px/1.45 ui-monospace, Consolas, monospace; }
.rk-real-text:focus { outline: none; border-color: var(--rlc-gold, #e5b453); }
.rk-real-acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.rk-fa { color: var(--rlc-text-faint); }
.rk-gap { text-align: center; color: var(--rlc-text-faint); padding: 4px; }
.rk-prof { display: grid; gap: 14px; }
.rk-prof-modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.rk-prof-m { display: grid; gap: 4px; justify-items: center; text-align: center; padding: 12px; }
.rk-prof-you, .rk-prof-hall { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13.5px; color: var(--rlc-text-dim); }
.rk-res { display: grid; gap: 10px; justify-items: center; text-align: center; padding: 6px 0 10px; }
.rk-res-name { font-size: 20px; font-weight: 800; }
.rk-res-r { display: grid; gap: 6px; justify-items: center; }
.rk-res-line { display: flex; gap: 10px; align-items: baseline; }
.rk-res-mmr { font-family: var(--rlc-font-num); font-size: 30px; }
.rk-res-miles { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
.rk-res-emb.rank-up .rk-emb { animation: rk-up 1.3s cubic-bezier(.2,.9,.3,1.2) both; }
.rk-res-emb.rank-down .rk-emb { animation: rk-down 1.1s ease-in-out both; }
@keyframes rk-up { 0% { transform: scale(.7); filter: brightness(.6); } 55% { transform: scale(1.18); filter: brightness(1.6) drop-shadow(0 0 22px rgba(229,180,83,.8)); } 100% { transform: scale(1); } }
@keyframes rk-down { 0% { transform: translateY(0); } 40% { transform: translateY(10px) scale(.94); filter: grayscale(.6); } 100% { transform: none; } }
.rk-hc { display: grid; gap: 10px; }
.rk-hc-modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.rk-hc-m { display: grid; gap: 2px; justify-items: center; text-align: center; font-size: 13px; }
.rk-hc-m small { color: var(--rlc-text-dim); }
@media (max-width: 1100px) { .rk-modes, .rk-prof-modes { grid-template-columns: 1fr; } .rk-cols, .rk-hy-cols { grid-template-columns: 1fr; } .rk-play .rk-mode { min-height: 0; } }
.rk-match-mini { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: baseline; font-size: 16px; }

/* the match screen: ours, full size, above the game's loading screen */
.rlc-ov.rk-ms-ov, .rlc-ov.rk-rs-ov { background: radial-gradient(1400px 700px at 50% -10%, rgba(229,180,83,.10), transparent 60%), radial-gradient(900px 600px at 0% 100%, rgba(47,116,216,.08), transparent 60%), radial-gradient(900px 600px at 100% 100%, rgba(224,123,44,.07), transparent 60%), #0b0d11; }
.rk-ms-ov .rlc-ov-body, .rk-rs-ov .rlc-ov-body { padding: 0; overflow: auto; }
/* the match screen never scrolls: it fits the window (fitMatch zooms it down; --rk-fit keeps it a full window high) */
.rk-ms-ov .rlc-ov-body { overflow: hidden; }
.rk-ms-ov .rk-ms { min-height: calc(100vh / var(--rk-fit, 1)); padding-bottom: calc(84px / var(--rk-fit, 1)) !important; }
.rk-ms .rk-pb.big .rk-pb-e .rk-emb-img, .rk-ms .rk-pb.big .rk-pb-e svg { width: clamp(64px, 11.5vh, 124px) !important; height: clamp(64px, 11.5vh, 124px) !important; }
.rk-ms .rk-pb.row .rk-pb-e .rk-emb-img, .rk-ms .rk-pb.row .rk-pb-e svg { width: clamp(36px, 5.6vh, 76px) !important; height: clamp(36px, 5.6vh, 76px) !important; }
.rk-ms { width: min(1640px, 100%) !important; gap: 20px !important; padding-top: calc(var(--rlc-ui-top, 0px) + 12px) !important; }
.rk-ms, .rk-rs { box-sizing: border-box; min-height: 100vh; width: min(1180px, 100%); margin: 0 auto; padding: calc(var(--rlc-ui-top, 0px) + 30px) 40px 84px; display: flex; flex-direction: column; gap: 26px; justify-content: safe center; }
/* the result screen covers the top bar, so it does not leave room for it: it sits in the middle of the whole window */
.rk-rs { padding-top: 44px; padding-bottom: 96px; gap: 22px; }
.rk-ms-top { display: grid; gap: 8px; justify-items: center; text-align: center; }
.rk-ms-title { margin: 0; display: inline-flex; align-items: center; gap: 12px; font-size: 40px; font-weight: 800; letter-spacing: -.01em; }
.rk-ms-title.found { color: var(--rlc-gold); }
.rk-ms-title.error { color: var(--rlc-bad, #e8665f); font-size: 30px; }
.rk-live-dot { width: 14px; height: 14px; border-radius: 50%; background: #e8665f; box-shadow: 0 0 0 0 rgba(232,102,95,.6); animation: rk-pulse 1.4s infinite; }
@keyframes rk-pulse { 0% { box-shadow: 0 0 0 0 rgba(232,102,95,.55); } 70% { box-shadow: 0 0 0 14px rgba(232,102,95,0); } 100% { box-shadow: 0 0 0 0 rgba(232,102,95,0); } }
.rk-ms-vs { display: grid; grid-template-columns: minmax(0, 1fr) clamp(120px, 16vw, 260px) minmax(0, 1fr); gap: clamp(14px, 2vw, 34px); align-items: stretch; }
.rk-ms-vs > .rk-ms-mid { align-self: center; }
/* the two big cards (like the game's Kick Off screen) */
.rk-sd { animation: rk-in .35s ease-out both; display: grid; grid-template-rows: auto 1fr; border-radius: 22px; border: 1px solid rgba(255,255,255,.08); background: linear-gradient(180deg, #181b22, #12141a); box-shadow: 0 24px 60px rgba(0,0,0,.4); overflow: hidden; }
.rk-sd.mine { border-color: rgba(229,180,83,.55); }
.rk-sd-h { display: grid; gap: 2px; justify-items: center; padding: 12px 18px 10px; border-bottom: 1px solid rgba(255,255,255,.06); background: rgba(255,255,255,.02); }
.rk-sd-h b { font-size: 34px; font-weight: 800; letter-spacing: -.01em; }
.rk-sd.mine .rk-sd-h b { color: var(--rlc-gold); }
.rk-sd-h small { color: var(--rlc-text-faint); font-size: 14px; font-family: var(--rlc-font-num, var(--rlc-font)); }
.rk-sd-b { display: grid; align-content: center; gap: 12px; padding: 18px; }
.rk-pb { display: grid; gap: 10px; }
.rk-pb.big { justify-items: center; text-align: center; padding: 4px 6px 8px; gap: 12px; }
.rk-pb.big .rk-pb-e { filter: drop-shadow(0 12px 30px rgba(0,0,0,.5)); }
.rk-pb.row { grid-template-columns: auto minmax(145px, 1fr) auto; align-items: center; gap: 6px 10px; padding: 10px 16px; border-radius: 16px; background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.05); }
.rk-pb.row .rk-pb-x { grid-column: 2 / 4; }
.rk-sd.mine .rk-pb.row { box-shadow: inset 4px 0 0 #2f74d8; }
.rk-sd.theirs .rk-pb.row { box-shadow: inset 4px 0 0 #e07b2c; }
.rk-pb.me.row { background: rgba(229,180,83,.06); }
.rk-pb-t { display: grid; gap: 4px; min-width: 0; }
.rk-pb.big .rk-pb-t { justify-items: center; }
.rk-pb-n { font-size: 24px; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rk-pb.big .rk-pb-n { font-size: 36px; letter-spacing: -.01em; }
.rk-pb.creator .rk-pb-n::after { content: "CREATOR"; margin-left: 10px; padding: 2px 7px; border-radius: 6px; background: rgba(145,110,255,.16); color: #b9a4ff; font-size: 11px; letter-spacing: .08em; vertical-align: middle; }
.rk-pb.pro .rk-pb-n::after { content: "PRO"; margin-left: 10px; padding: 2px 7px; border-radius: 6px; background: var(--rlc-gold-soft, rgba(229,180,83,.16)); color: var(--rlc-gold); font-size: 11px; letter-spacing: .08em; vertical-align: middle; }
.rk-pb-r { color: var(--rlc-text-dim); font-weight: 700; font-size: 15px; }
.rk-pb.big .rk-pb-r { font-size: 19px; }
.rk-pb-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.rk-pb.big .rk-pb-tags { justify-content: center; }
.rk-pb-tags i { font-style: normal; padding: 2px 10px; border-radius: 999px; border: 1px solid var(--rlc-line); font-size: 12.5px; color: var(--rlc-text-dim); }
.rk-pb-tags i.org { color: var(--rlc-text); }
.rk-pb-tags i.fa { color: var(--rlc-text-faint); }
.rk-pb-stats { display: flex; gap: 8px; justify-content: center; }
.rk-pb.row .rk-pb-n { font-size: 18px; }
.rk-pb.big .rk-pb-stats { gap: 46px; margin-top: 4px; }
.rk-pb-stat { display: grid; justify-items: center; gap: 2px; min-width: 52px; }
.rk-pb-stat small { color: var(--rlc-text-faint); font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.rk-pb-stat b { font: 800 19px var(--rlc-font-num, var(--rlc-font)); }
.rk-pb.big .rk-pb-stat b { font-size: 32px; }
.rk-pb-stat.up b { color: var(--rlc-ok, #59c27a); }
.rk-pb-stat.down b { color: var(--rlc-bad, #e8665f); }
.rk-pb-x { display: flex; gap: 8px; align-items: center; justify-content: center; color: var(--rlc-text-faint); font-size: 13px; }
.rk-pb.row .rk-pb-x { justify-content: flex-start; }
.rk-pb-x.up { color: var(--rlc-ok, #59c27a); }
.rk-pb-x.down { color: var(--rlc-bad, #e8665f); }
.rk-pb-form { display: inline-flex; gap: 4px; }
.rk-pb-form i { width: 10px; height: 10px; border-radius: 50%; }
.rk-pb-form i.w { background: #59c27a; }
.rk-pb-form i.l { background: #e8665f; }
.rk-pb.ghost { opacity: .45; animation: rk-breathe 1.6s ease-in-out infinite; }
.rk-ms-air { max-width: 240px; color: var(--rlc-warn, #e6a23c); font-size: 12.5px; }
.rk-ms-mode { margin-top: 8px; color: var(--rlc-text-dim); font-weight: 750; font-size: 16px; }
/* the big start with its countdown */
.rk-go { display: grid; gap: 10px; justify-items: center; flex-basis: 100%; }
.rk-go-btn { min-width: 440px; min-height: 68px !important; justify-content: center; font-size: 26px !important; font-weight: 800; border-radius: 16px !important; }
.rk-cd-n { font-style: normal; min-width: 44px; padding: 2px 10px; border-radius: 10px; background: rgba(0,0,0,.18); font-family: var(--rlc-font-num, var(--rlc-font)); }
.rk-cd { display: grid; gap: 6px; justify-items: center; width: 440px; }
.rk-cd-track { width: 100%; height: 6px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; }
.rk-cd-track i { display: block; height: 100%; background: linear-gradient(90deg, #a8781f, #f2cf83); transition: width .15s linear; }
.rk-cd small { color: var(--rlc-text-faint); font-size: 12.5px; }
.rk-rs-ff { margin-top: -2px; padding: 4px 14px; border-radius: 999px; background: rgba(229,180,83,.12); color: var(--rlc-gold); font-weight: 750; letter-spacing: .02em; display: inline-flex; gap: 8px; align-items: center; }
.rk-rs-ff-img { width: 26px; height: 26px; object-fit: contain; margin-left: -6px; }
.rk-rs-bg { min-height: 100vh; background-size: cover; background-position: center; background-repeat: no-repeat; }
.rk-rs-emb { position: relative; display: grid; place-items: center; }
.rk-rs-emb > .rk-emb { position: relative; z-index: 1; }
.rk-rs-burst { position: absolute; left: 50%; top: 50%; width: 240px; height: 240px; transform: translate(-50%, -50%); z-index: 0; pointer-events: none; opacity: 0; }
.rk-rs-emb.done .rk-rs-burst { opacity: .9; animation: rk-burst 1.4s ease-out both; }
@keyframes rk-burst { 0% { opacity: 0; transform: translate(-50%, -50%) scale(.6); } 60% { opacity: 1; } 100% { opacity: .9; transform: translate(-50%, -50%) scale(1); } }
.rk-ms-side { display: grid; gap: 12px; }
.rk-ms-mid { display: grid; gap: 10px; justify-items: center; text-align: center; }
.rk-ms-vs-t { font: italic 800 54px "Bahnschrift", var(--rlc-font); color: rgba(255,255,255,.85); text-shadow: 0 6px 30px rgba(0,0,0,.5); }
.rk-ms-vs.searching .rk-ms-vs-t { animation: rk-breathe 1.6s ease-in-out infinite; }
@keyframes rk-breathe { 50% { opacity: .45; transform: scale(.94); } }
.rk-ms-chance { display: grid; gap: 2px; }
.rk-ms-chance span { color: var(--rlc-text-faint); font-size: 12px; letter-spacing: .1em; text-transform: uppercase; }
.rk-ms-chance b { font: 800 30px var(--rlc-font-num, var(--rlc-font)); }
.rk-ms-cbar { width: 180px; height: 6px; border-radius: 3px; background: rgba(224,123,44,.55); overflow: hidden; }
.rk-ms-cbar i { display: block; height: 100%; background: linear-gradient(90deg, #2f74d8, #6aa4ff); }
.rk-ms-stakes { display: flex; gap: 10px; align-items: baseline; font: 700 17px var(--rlc-font-num, var(--rlc-font)); }
.rk-ms-stakes small { color: var(--rlc-text-faint); font-size: 11px; letter-spacing: .1em; }
@keyframes rk-in { from { opacity: 0; transform: translateY(10px); } }
.rk-ms-search { display: grid; gap: 14px; justify-items: center; }
.rk-search-art { width: clamp(90px, 16vh, 176px); height: clamp(90px, 16vh, 176px); animation: rk-pulse 2.6s ease-in-out infinite; }
.rk-search-art.small { width: clamp(60px, 9vh, 96px); height: clamp(60px, 9vh, 96px); }
.rk-search-art img { display: block; width: 100%; height: 100%; object-fit: contain; animation: rk-spin 9s linear infinite; }
@keyframes rk-spin { to { transform: rotate(360deg); } }
@keyframes rk-pulse { 0%, 100% { transform: scale(.97); opacity: .85; } 50% { transform: scale(1.03); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .rk-search-art, .rk-search-art img { animation: none; } }
:host(.lite) .rk-search-art, :host(.lite) .rk-search-art img, .rlc-lite .rk-search-art, .rlc-lite .rk-search-art img { animation: none !important; }
.rk-radar { position: relative; width: 120px; height: 120px; }
.rk-radar.small { width: 70px; height: 70px; }
.rk-radar i { position: absolute; inset: 0; border-radius: 50%; border: 2px solid rgba(229,180,83,.7); animation: rk-ring 2.1s ease-out infinite; }
.rk-radar i:nth-child(2) { animation-delay: .7s; }
.rk-radar i:nth-child(3) { animation-delay: 1.4s; }
@keyframes rk-ring { from { transform: scale(.15); opacity: 1; } to { transform: scale(1); opacity: 0; } }
.rk-ms-info, .rk-ms-load { display: grid; gap: 10px; justify-items: center; text-align: center; max-width: 760px; margin: 0 auto; width: 100%; }
.rk-ms-track { width: 100%; height: 12px; border-radius: 6px; background: rgba(255,255,255,.07); overflow: hidden; }
.rk-ms-track i { display: block; height: 100%; border-radius: 6px; background: linear-gradient(90deg, #a8781f, #f2cf83); transition: width .15s linear; }
.rk-ms-lrow { width: 100%; display: flex; justify-content: space-between; font-weight: 700; }
.rk-ms-lrow b { font-family: var(--rlc-font-num, var(--rlc-font)); color: var(--rlc-text-dim); }
.rk-ms-msg { min-height: 18px; }
.rk-ms-err { color: var(--rlc-bad, #e8665f); }
.rk-ms-actions { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; align-items: center; }
.rk-ms-actions .rlc-btn { display: inline-flex; gap: 8px; align-items: center; min-height: 44px; padding: 0 22px; }
.rk-cd .rk-ms-crash { opacity: .7; }
  .rk-ms-crash:hover { opacity: 1; }
  .rk-ms-lock { font-size: 12px; opacity: .8; }

/* the result screen */
.rk-rs-head { display: grid; gap: 6px; justify-items: center; text-align: center; }
.rk-rs-verdict { font-size: 46px; font-weight: 850; letter-spacing: .02em; text-transform: uppercase; }
.rk-rs.win .rk-rs-verdict { color: #f2cf83; text-shadow: 0 0 40px rgba(229,180,83,.35); }
.rk-rs.loss .rk-rs-verdict { color: #e8a19c; }
.rk-rs-score { display: flex; gap: 14px; align-items: center; font: 800 72px/1 "Bahnschrift", var(--rlc-font); font-variant-numeric: tabular-nums; }
.rk-rs-score span { color: rgba(255,255,255,.25); }
.rk-rs-score em { font: 700 14px var(--rlc-font); font-style: normal; padding: 3px 10px; border-radius: 999px; background: var(--rlc-gold-soft, rgba(229,180,83,.16)); color: var(--rlc-gold); }
.rk-rs-names { display: flex; gap: 10px; align-items: baseline; color: var(--rlc-text-dim); font-size: 16px; }
.rk-rs-names small { color: var(--rlc-text-faint); }
.rk-rs-grid { display: grid; grid-template-columns: 1.25fr 1fr; gap: 18px; }
.rk-rs-rank, .rk-rs-mmrbox { display: grid; gap: 10px; justify-items: center; align-content: center; text-align: center; padding: 22px; }
.rk-rs-rname { font-size: 24px; font-weight: 800; }
.rk-rs-emb.done.rank-up .rk-emb { animation: rk-up 1.3s cubic-bezier(.2,.9,.3,1.2) both; }
.rk-rs-emb.done.rank-down .rk-emb { animation: rk-down 1.1s ease-in-out both; }
.rk-rs-prog { width: min(420px, 100%); display: grid; gap: 8px; justify-items: center; }
.rk-rs-track { position: relative; width: 100%; height: 10px; border-radius: 5px; background: rgba(255,255,255,.08); overflow: hidden; }
.rk-rs-track i { display: block; height: 100%; background: linear-gradient(90deg, #a8781f, #f2cf83); }
.rk-rs-track s { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: rgba(11,13,17,.85); }
.rk-rs-prow { width: 100%; display: flex; justify-content: space-between; gap: 10px; font-size: 13px; font-weight: 650; }
.rk-pips.big i { width: 16px; height: 16px; }
.rk-pips i.new.w { background: #59c27a; animation: rk-pip .6s .4s ease-out both; }
.rk-pips i.new.l { background: #e8665f; animation: rk-pip .6s .4s ease-out both; }
@keyframes rk-pip { from { transform: scale(.2); opacity: 0; } 60% { transform: scale(1.4); } }
.rk-rs-mmr { font: 800 56px/1 var(--rlc-font-num, var(--rlc-font)); font-variant-numeric: tabular-nums; }
.rk-rs-delta { font: 800 20px var(--rlc-font-num, var(--rlc-font)); }
.rk-rs-fact { color: var(--rlc-text-dim); font-weight: 600; }
.rk-rs-stats { display: grid; gap: 8px; padding: 18px 22px; }
.rk-rs-row { display: grid; grid-template-columns: 40px minmax(0, 1fr) 110px minmax(0, 1fr) 40px; gap: 12px; align-items: center; }
.rk-rs-n { font: 700 16px var(--rlc-font-num, var(--rlc-font)); text-align: center; }
.rk-rs-k { color: var(--rlc-text-faint); font-size: 12px; letter-spacing: .08em; text-align: center; text-transform: uppercase; }
.rk-rs-bar { display: flex; height: 7px; border-radius: 4px; background: rgba(255,255,255,.07); overflow: hidden; }
.rk-rs-bar.l { justify-content: flex-end; }
.rk-rs-bar.l i { background: linear-gradient(90deg, #2f74d8, #6aa4ff); }
.rk-rs-bar.r i { background: linear-gradient(90deg, #f0a160, #e07b2c); }
.rk-rs-bar i { display: block; height: 100%; border-radius: 4px; }
.rk-rs-sheets { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 10px; }
.rk-rs-sheet { display: grid; gap: 2px; padding: 8px 10px; border-radius: 12px; background: rgba(255,255,255,.025); border: 1px solid var(--rlc-line); }
.rk-rs-sheet.mine { border-color: rgba(47,116,216,.4); }
.rk-rs-sh { display: grid; grid-template-columns: minmax(0, 1fr) 52px 30px 30px 36px 36px; gap: 6px; align-items: center; padding: 5px 8px; border-radius: 8px; font-size: 14px; font-variant-numeric: tabular-nums; }
.rk-rs-sh > span { text-align: center; color: var(--rlc-text-dim); }
.rk-rs-sh b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rk-rs-sh.head { color: var(--rlc-text-faint); font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase; }
.rk-rs-sh.head > span:first-child { text-align: left; color: var(--rlc-text-dim); }
.rk-rs-sh.me { background: rgba(229,180,83,.1); box-shadow: inset 3px 0 0 var(--rlc-gold); }
@media (max-width: 760px) { .rk-ms-vs { grid-template-columns: 1fr; } }
@media (max-width: 1100px) { .rk-go-btn, .rk-cd { min-width: 0; width: 100%; } .rk-rs-grid, .rk-rs-sheets { grid-template-columns: 1fr; } }
`;
