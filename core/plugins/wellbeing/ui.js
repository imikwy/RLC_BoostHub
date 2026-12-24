"use strict";

/**
 * Player condition (game window):
 *  - a card "Your condition" on the career home (player career): body, head and load with a word and the trend
 *  - the page Career › Condition: the last 30 days, the reasons, "why is my rating like this", the team with
 *    each mate's condition and chemistry, and the help the user can book
 *  - a notification when something crosses a line (burnout, head at the bottom, risk of injury)
 * The numbers come from main.js: the home card reads the snapshot, the page asks for the full view.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (x, vars) => ctx.t(x, vars);
  const TAB = "wellbeing.main";

  ctx.i18n.add({
    de: { "wellbeing.sec.effects": "Auswirkungen", "wellbeing.sec.help": "Hilfe", "wellbeing.sec.notify": "Meldungen" },
    en: { "wellbeing.sec.effects": "Effects", "wellbeing.sec.help": "Help", "wellbeing.sec.notify": "Notifications" },
  });

  const snap = () => ctx.game.snapshot() || {};
  const career = () => {
    const c = snap().career;
    return c && Array.isArray(c.teams) ? c : null;
  };
  const isPlayer = () => {
    const c = career();
    return !!c && c.mode === "player";
  };
  const compact = () => {
    const s = snap();
    return (s.rlcCore && s.rlcCore.plugins && s.rlcCore.plugins[ctx.id]) || null;
  };
  const lang = () => (t(L("de", "en")) === "de" ? "de" : "en");

  // ------------------------------------------------------------------ words

  const PART = {
    f: { key: "fitness", label: L("Körper", "Body") },
    m: { key: "mind", label: L("Kopf", "Head") },
    x: { key: "fatigue", label: L("Belastung", "Load") },
  };
  const WORDS = {
    f: [
      [85, L("Topfit", "In top shape")],
      [65, L("Fit", "Fit")],
      [45, L("Angeschlagen", "Knocked")],
      [25, L("Schwach", "Weak")],
      [-1, L("Am Limit", "At the limit")],
    ],
    m: [
      [85, L("Obenauf", "Flying")],
      [65, L("Gut drauf", "In a good place")],
      [45, L("Ausgeglichen", "Steady")],
      [30, L("Gedrückt", "Low")],
      [-1, L("Am Boden", "Rock bottom")],
    ],
    x: [
      [85, L("Am Anschlag", "Maxed out")],
      [70, L("Sehr hoch", "Very high")],
      [50, L("Hoch", "High")],
      [25, L("Normal", "Normal")],
      [-1, L("Frisch", "Fresh")],
    ],
  };
  const word = (k, v) => t(WORDS[k].find(([min]) => v >= min)[1]);
  const critical = (k, v) => (k === "x" ? v >= 85 : k === "f" ? v < 35 : v < 30);
  const good = (k, v) => (k === "x" ? v < 50 : v >= 65);

  const FOCUS = {
    burnout: L("Burnout. Bring die Belastung runter, sonst bringt Training kaum etwas.", "Burnout. Bring the load down, training hardly works until then."),
    burnoutSoon: L("Du bist seit Tagen am Anschlag. Gönn dir Ruhe, sonst droht ein Burnout.", "You have been maxed out for days. Rest, or a burnout is coming."),
    body: L("Dein Körper ist am Limit. Physio buchen, sonst spielst du schwächer.", "Your body is at its limit. Book the physio, or you play worse."),
    tired: L("Du bist sehr müde. Ein Ruhetag hilft.", "You are very tired. A rest day helps."),
    head: L("Dein Kopf ist unten und zieht das Team mit. Sportpsychologe oder ein paar Siege helfen.", "Your head is down and drags the team with it. A sports psychologist or a few wins help."),
    load: L("Die Belastung steigt. Plane Pausen ein.", "The load is rising. Plan some breaks."),
    bodyCare: L("Dein Körper ist nicht ganz fit. Weniger Belastung oder Physio.", "Your body is not quite fit. Less load or the physio."),
    flying: L("Du bist obenauf, das zieht das Team mit.", "You are flying, and the team goes with you."),
    fine: L("Alles im grünen Bereich.", "All good."),
  };

  const WHY = {
    "series load": L("Serie gespielt", "Series played"),
    "series won": L("Serie gewonnen", "Series won"),
    "series lost": L("Serie verloren", "Series lost"),
    "final won": L("Finale gewonnen", "Final won"),
    "final lost": L("Finale verloren", "Final lost"),
    daily: L("Tagesverlauf", "Day by day"),
    drill: L("Training (Drill)", "Training (drill)"),
    training: L("Training", "Training"),
    benched: L("Auf der Bank", "On the bench"),
    "back in the team": L("Zurück im Team", "Back in the team"),
    "dropped from the starting line-up": L("Aus der Startaufstellung", "Dropped from the line-up"),
    "back in the starting line-up": L("Zurück in der Startaufstellung", "Back in the line-up"),
    "title won": L("Titel gewonnen", "Title won"),
    "rest day": L("Ruhetag", "Rest day"),
    physio: L("Physio", "Physio"),
    "sports psychologist": L("Sportpsychologe", "Sports psychologist"),
    "short holiday": L("Kurzurlaub", "Short holiday"),
    "won together": L("Zusammen gewonnen", "Won together"),
    "lost together": L("Zusammen verloren", "Lost together"),
    // other plugins (their reasons are saved in English, the words are shown here)
    home: L("Zuhause", "Home"),
    "lost the home": L("Zuhause verloren", "Lost the home"),
    "big betting win": L("Grosser Wettgewinn", "Big betting win"),
    "betting losing streak": L("Wetten: Pechsträhne", "Betting losing streak"),
    "new car": L("Neues Auto", "New car"),
    "new watch": L("Neue Uhr", "New watch"),
    trip: L("Reise", "Trip"),
    "charity donation": L("Spende", "Charity donation"),
    "ranked win": L("Ranked gewonnen", "Ranked win"),
    "ranked loss": L("Ranked verloren", "Ranked loss"),
    "too much grind": L("Zu viel Ranked", "Too much grind"),
    "good form": L("Gute Form", "Good form"),
    "poor form": L("Schwache Form", "Poor form"),
    "beat your nemesis": L("Erzfeind geschlagen", "Beat your nemesis"),
    "beat the nemesis": L("Erzfeind geschlagen", "Beat the nemesis"),
    "beat your rival": L("Rivalen geschlagen", "Beat your rival"),
    "lost to your nemesis": L("Gegen den Erzfeind verloren", "Lost to your nemesis"),
    "lost to your rival": L("Gegen den Rivalen verloren", "Lost to your rival"),
    "lost the grudge match": L("Duell verloren", "Lost the grudge match"),
    "pressure: nemesis match": L("Druck: Spiel gegen den Erzfeind", "Pressure: nemesis match"),
    "pressure: rival match": L("Druck: Spiel gegen den Rivalen", "Pressure: rival match"),
    "showmatch won": L("Showmatch gewonnen", "Showmatch won"),
    "showmatch lost": L("Showmatch verloren", "Showmatch lost"),
    "showmatch lost (salty)": L("Showmatch verloren (verärgert)", "Showmatch lost (salty)"),
    "showmatch lost (gg)": L("Showmatch verloren (GG)", "Showmatch lost (GG)"),
    "declined a 1v1": L("1v1 abgelehnt", "Declined a 1v1"),
    "ignored a 1v1": L("1v1 ignoriert", "Ignored a 1v1"),
    snub: L("Abfuhr", "Snub"),
    "respect after a showmatch": L("Respekt nach dem Showmatch", "Respect after a showmatch"),
    "trash talk after a showmatch": L("Trash Talk nach dem Showmatch", "Trash talk after a showmatch"),
    "silence after a showmatch": L("Schweigen nach dem Showmatch", "Silence after a showmatch"),
    "hosting and playing at once": L("Gastgeber und Spieler zugleich", "Hosting and playing at once"),
    "won the own tournament": L("Eigenes Turnier gewonnen", "Won the own tournament"),
    record: L("Rekord", "Record"),
    award: L("Award", "Award"),
    "called out": L("Öffentlich kritisiert", "Called out"),
    "called out by the user": L("Von dir öffentlich kritisiert", "Called out by you"),
    "praised by the user": L("Von dir gelobt", "Praised by you"),
  };
  /** where a reason comes from: the prefix other plugins put in front ("y: ...", "rivals: ...") */
  const FROM = { y: "Y", rivals: L("Rivalen", "Rivals"), tournaments: L("Turniere", "Tournaments"), ranked: "Ranked", training: L("Training", "Training"), "creator-hub": L("Socials", "Socials"), "player-staff": L("Staff", "Staff"), editor: L("Editor", "Editor") };
  /** what other plugins write after their prefix, in plain words */
  const FROM_WHAT = {
    "training: Heatseeker": L("Heatseeker", "Heatseeker"),
    "training: free play": L("Freeplay", "Free play"),
    "training: an own drill": L("eigene Übung", "own drill"),
    "creator-hub: filmed a video": L("Video gedreht", "Filmed a video"),
    "creator-hub: streamed": L("Gestreamt", "Streamed"),
    "tournaments: hosting and playing at once": L("Gastgeber und Spieler zugleich", "Hosting and playing at once"),
    "tournaments: won the own tournament": L("Eigenes Turnier gewonnen", "Won your own tournament"),
    "ranked: tilted in a party": L("In der Party getiltet", "Tilted in a party"),
    "player-staff: physio and mental coach": L("Physio und Mentalcoach", "Physio and mental coach"),
    "editor: set by hand": L("Von Hand gesetzt", "Set by hand"),
  };
  const Y_TONE = { warm: L("freundlich", "friendly"), neutral: L("neutral", "neutral"), salty: L("spitz", "salty"), hostile: L("feindselig", "hostile") };
  function why(text, by, n) {
    const s = String(text || "");
    const m = /^daily \((\d+) days\)$/.exec(s);
    if (m || (s === "daily" && n > 1)) return t(L("Tagesverlauf ({n} Tage)", "Day by day ({n} days)"), { n: m ? m[1] : n });
    if (WHY[s]) return t(WHY[s]);
    const home = /^home \((\d+) days\)$/.exec(s);
    if (home) return t(L("Zuhause ({n} Tage)", "Home ({n} days)"), { n: home[1] });
    if (FROM_WHAT[s]) {
      const p = s.split(": ")[0];
      return `${t(typeof FROM[p] === "string" ? { de: FROM[p], en: FROM[p] } : FROM[p])}: ${t(FROM_WHAT[s])}`;
    }
    const staff = /^player-staff: (?:\w+ of .+|.+'s (\w+))$/.exec(s);
    if (staff) return t(L("Staff: Arbeit mit dir", "Staff: working with you"));
    const pre = /^(y|rivals|tournaments|ranked): (.+)$/.exec(s);
    if (pre) {
      const from = FROM[pre[1]];
      const rest = pre[2];
      let what = WHY[rest] ? t(WHY[rest]) : null;
      if (!what && pre[1] === "y") {
        let x;
        if (/ reply$/.test(rest)) what = t(L("deine Antwort", "your reply"));
        else if (/ in public$/.test(rest)) what = t(L("deine Antwort vor allen", "your reply in public"));
        else if (/^own post\b/.test(rest)) what = t(L("dein Post", "your post"));
        else if ((x = /^won (.+)$/.exec(rest))) what = t(L("{name} gewonnen", "Won {name}"), { name: x[1] });
        else if ((x = /^\w+ by (.+)$/.exec(rest))) what = t(L("Post von {name}", "Post by {name}"), { name: x[1] });
        else if ((x = /^\w+ \((\w+)\)$/.exec(rest))) what = Y_TONE[x[1]] ? t(L("Post über dich ({tone})", "Post about you ({tone})"), { tone: t(Y_TONE[x[1]]) }) : t(L("Post über dich", "Post about you"));
        else what = t(L("Post", "Post"));
      }
      if (what) return `${typeof from === "string" ? from : t(from)}: ${what}`;
    }
    // another plugin's text: its prefix in plain words, never the plugin id twice
    const any = /^([a-z][a-z-]*): (.+)$/.exec(s);
    if (any) return `${FROM[any[1]] ? t(typeof FROM[any[1]] === "string" ? { de: FROM[any[1]], en: FROM[any[1]] } : FROM[any[1]]) : any[1]}: ${any[2]}`;
    return s;
  }

  const MOD = {
    fatigue: L("Belastung", "Load"),
    fitness: L("Körper", "Body"),
    mind: L("Kopf", "Head"),
    "team mood": L("Stimmung im Team", "Team mood"),
    chemistry: L("Chemie", "Chemistry"),
  };

  const CHEM = [
    [50, L("Eng", "Close")],
    [20, L("Gut", "Good")],
    [-20, L("Neutral", "Neutral")],
    [-50, L("Kühl", "Cool")],
    [-101, L("Feindselig", "Hostile")],
  ];
  const chemWord = (v) => t(CHEM.find(([min]) => v >= min)[1]);

  const HELP = {
    rest: {
      name: L("Ruhetag", "Rest day"),
      text: L("Belastung −10 sofort. Heute kein Training, du erholst dich fast doppelt so schnell.", "Load −10 now. No training today, you recover almost twice as fast."),
    },
    physio: {
      name: L("Physio", "Physio"),
      text: L("Körper +10 sofort und drei Tage lang etwas schneller fit. Belastung −4.", "Body +10 now and a little fitter for three days. Load −4."),
    },
    psych: {
      name: L("Sportpsychologe", "Sports psychologist"),
      text: L("Kopf +3 sofort und fünf Tage lang +2 pro Tag.", "Head +3 now and +2 a day for five days."),
    },
    holiday: {
      name: L("Kurzurlaub", "Short holiday"),
      text: L("Drei Tage weg: Belastung −8 sofort und 2,5-mal schnellere Erholung, Kopf +6, Körper +4. Kein Training.", "Three days away: load −8 now and recovery 2.5 times as fast, head +6, body +4. No training."),
    },
  };
  const ERRORS = {
    money: L("Dafür reicht dein Geld nicht.", "You cannot afford that."),
    cooldown: L("Das geht erst wieder in ein paar Tagen.", "Not possible again for a few days."),
    matchday: L("Heute ist Spieltag.", "It is match day."),
    "player-only": L("Nur in einer Spielerkarriere.", "Only in a player career."),
  };

  const ALERTS = {
    burnout: { kind: "bad", title: L("Burnout", "Burnout"), text: L("Seit einer Woche am Anschlag. Training bringt kaum etwas, bis die Belastung wieder tief ist.", "Maxed out for a week. Training hardly works until the load is low again.") },
    burnoutSoon: { kind: "", title: L("Burnout droht", "Burnout ahead"), text: L("Du bist seit Tagen am Anschlag. Ein Ruhetag oder ein Kurzurlaub hilft.", "You have been maxed out for days. A rest day or a short holiday helps.") },
    lowMind: { kind: "bad", title: L("Kopf ganz unten", "Head at the bottom"), text: L("Das zieht auch deine Mitspieler runter. Ein Sportpsychologe hilft.", "It drags your teammates down too. A sports psychologist helps.") },
    risk: { kind: "bad", title: L("Verletzungsgefahr", "Risk of injury"), text: L("Dein Körper ist am Limit. Physio buchen und die Belastung senken.", "Your body is at its limit. Book the physio and lower the load.") },
    recovered: { kind: "", title: L("Burnout überstanden", "Burnout over"), text: L("Du bist wieder frisch. Training wirkt wieder voll.", "You are fresh again. Training works fully again.") },
  };

  // ------------------------------------------------------------------ helpers

  const MONTHS = {
    de: ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."],
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  };
  function day(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return "";
    const mo = MONTHS[lang()][+m[2] - 1];
    return lang() === "de" ? `${+m[3]}. ${mo}` : `${+m[3]} ${mo}`;
  }
  const signed = (v) => {
    const n = Math.abs(v) < 1 ? Math.round(v * 10) / 10 : Math.round(v);
    const s = String(Math.abs(n)).replace(".", lang() === "de" ? "," : ".");
    return (n > 0 ? "+" : n < 0 ? "−" : "±") + s;
  };
  const ARROW = { 1: "↑", 0: "→", "-1": "↓" };
  function trendEl(k, dir) {
    const better = k === "x" ? dir < 0 : dir > 0;
    const label = dir === 0 ? L("gleich", "steady") : dir > 0 ? L("steigt", "rising") : L("sinkt", "falling");
    return h("span", { class: `wb-trend ${dir === 0 ? "" : better ? "up" : "down"}` }, ARROW[dir] + " " + t(label));
  }
  function bar(k, v, small) {
    return h("div", { class: `wb-bar ${small ? "small" : ""} ${critical(k, v) ? "crit" : ""}` }, h("i", { style: { width: Math.max(2, Math.min(100, v)) + "%" } }));
  }

  /** a 30-day line in gold, the other two values in grey behind it */
  function chart(hist, k) {
    const box = h("div", { class: "wb-chart" });
    const list = (hist || []).slice(-30);
    if (list.length < 2) {
      box.append(h("div", { class: "wb-chart-empty" }, t(L("Der Verlauf füllt sich Tag für Tag.", "The history fills up day by day."))));
      return box;
    }
    const W = 300;
    const H = 80;
    const x = (i) => ((i / (list.length - 1)) * W).toFixed(1);
    const y = (v) => (H - 4 - (Math.max(0, Math.min(100, v)) / 100) * (H - 8)).toFixed(1);
    const path = (key) => list.map((s, i) => `${i ? "L" : "M"}${x(i)},${y(s[key])}`).join(" ");
    const grid = [25, 50, 75].map((v) => `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="g"/>`).join("");
    const others = Object.keys(PART)
      .filter((o) => o !== k)
      .map((o) => `<path d="${path(o)}" class="o"/>`)
      .join("");
    const last = list[list.length - 1];
    // the svg stretches to the card's width; the dot at the end is drawn outside it so it stays round
    const plot = h("div", { class: "wb-chart-plot" });
    plot.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${grid}${others}` +
      `<path d="${path(k)} L${W},${H} L0,${H} Z" class="a"/><path d="${path(k)}" class="m"/></svg>`;
    plot.append(h("i", { class: "wb-chart-dot", style: { top: ((Number(y(last[k])) / H) * 100).toFixed(2) + "%" } }));
    box.append(plot, h("div", { class: "wb-chart-x" }, h("span", null, day(list[0].d)), h("span", null, day(last.d))));
    return box;
  }

  // ------------------------------------------------------------------ home card

  ctx.ui.addHomeCard({
    id: "wellbeing.home",
    order: 20,
    title: L("Dein Zustand", "Your condition"),
    icon: "user",
    // a gold dot on the home icon when something needs you: burnout or a value in the red
    badge: () => {
      const v = compact();
      const me = v && v.me;
      if (!me) return 0;
      return me.burnout || Object.keys(PART).some((k) => critical(k, me.c[k])) ? "dot" : 0;
    },
    hint: () => {
      const v = compact();
      const me = v && v.me;
      return me ? `${t(PART.f.label)} ${me.c.f} · ${t(PART.m.label)} ${me.c.m} · ${t(PART.x.label)} ${me.c.x}` : null;
    },
    visible: () => isPlayer() && !!compact(),
    render(el) {
      const v = compact();
      const me = v && v.me;
      if (!me) {
        el.append(h("div", { class: "wb-hc-note" }, t(L("Nach dem nächsten Tag siehst du hier deinen Zustand.", "Your condition shows here after the next day."))));
        return;
      }
      const rows = Object.keys(PART).map((k) =>
        h(
          "div",
          { class: "wb-hc-row" },
          h("span", { class: "wb-hc-label" }, t(PART[k].label)),
          bar(k, me.c[k]),
          h("b", { class: "num" }, String(me.c[k])),
          h("span", { class: `wb-hc-word ${critical(k, me.c[k]) ? "crit" : good(k, me.c[k]) ? "good" : ""}` }, word(k, me.c[k])),
          trendEl(k, me.t[k])
        )
      );
      el.append(
        ...[
          h("div", { class: "wb-hc" }, rows),
          me.burnout ? h("div", { class: "wb-hc-warn" }, ctx.ui.picture("wellbeing/burnout.png", { className: "thumb wb-hc-pic" }), h("span", { class: "rlc-chip bad" }, "Burnout"), t(L("Training wirkt kaum, bis du wieder frisch bist.", "Training hardly works until you are fresh again."))) : null,
          me.rest ? h("div", { class: "wb-hc-warn" }, t(me.rest === "holiday" ? L("Du bist im Kurzurlaub.", "You are on a short holiday.") : L("Heute ist Ruhetag.", "Today is a rest day."))) : null,
          h("div", { class: "wb-hc-focus" }, t(FOCUS[me.focus] || FOCUS.fine)),
          h(
            "button",
            { class: "rlc-btn small wb-hc-go", "data-focus-key": "home/wellbeing", onclick: () => ctx.ui.select(TAB) },
            t(L("Zustand und Hilfe", "Condition and help"))
          ),
        ].filter(Boolean)
      );
    },
  });

  // ------------------------------------------------------------------ page

  let host = null;
  let api = null;
  let V = null;
  let loading = false;
  let error = null;

  function load() {
    if (loading) return;
    loading = true;
    ctx
      .invoke("view")
      .then(
        (v) => {
          V = v;
          error = null;
        },
        (e) => {
          error = e && e.message ? e.message : String(e);
        }
      )
      .then(() => {
        loading = false;
        draw();
      });
  }

  function draw() {
    if (!host || !host.isConnected) return;
    const keep = ctx.dom.keepFocus || ((el, fn) => fn());
    keep(host, () => {
      host.textContent = "";
      if (error && !V) {
        setHead({ sub: null, action: null });
        host.append(h("div", { class: "rlc-problem" }, t(L("Konnte den Zustand nicht laden: {msg}", "Could not load the condition: {msg}"), { msg: error })));
        return;
      }
      if (!V) {
        setHead({ sub: L("Lädt …", "Loading …"), action: null });
        return;
      }
      host.append(V.player ? playerPage(V) : managerPage(V));
    });
  }

  /** the core page head (DESIGN.md §5): the state line under the title, the one secondary button on the right */
  function setHead(def) {
    if (api && typeof api.head === "function") api.head(def);
  }

  function playerPage(v) {
    const me = v.me;
    const meters = h(
      "div",
      { class: "wb-meters" },
      Object.keys(PART).map((k) =>
        h(
          "div",
          { class: `wb-meter ${critical(k, me.c[k]) ? "crit" : ""}` },
          h(
            "div",
            { class: "wb-meter-h" },
            h("span", { class: "wb-eyebrow" }, t(PART[k].label)),
            h("span", { class: `rlc-chip ${critical(k, me.c[k]) ? "bad" : good(k, me.c[k]) ? "warn" : ""}` }, word(k, me.c[k]))
          ),
          h("div", { class: "wb-meter-v" }, h("b", { class: "num" }, String(me.c[k])), h("small", null, "/ 100"), trendEl(k, me.t[k])),
          chart(me.hist, k)
        )
      )
    );

    // the head: what matters now in one sentence, the history behind the one secondary button (like Ranked's History)
    setHead({
      sub: t(FOCUS[me.focus] || FOCUS.fine),
      action: ctx.ui.kit.button(L("Verlauf", "History"), { kind: "secondary", className: "big", icon: "chart", key: "wellbeing/history", onClick: () => showHistory(v) }),
    });
    // what else is going on: one quiet line each, only when it is true
    const notes = [
      me.burnout
        ? burnLine(h("span", null, h("span", { class: "rlc-chip bad" }, "Burnout"), " ", t(L("seit {date}, vorbei, sobald die Belastung unter 40 ist.", "since {date}, over once the load is below 40."), { date: day(me.since) })))
        : me.high > 0
        ? burnLine(t(L("{n} Tag(e) am Anschlag. Nach 7 Tagen folgt ein Burnout.", "{n} day(s) maxed out. After 7 days comes a burnout."), { n: me.high }))
        : null,
      me.rest ? h("p", { class: "wb-note" }, t(me.rest === "holiday" ? L("Du bist im Kurzurlaub.", "You are on a short holiday.") : L("Heute ist Ruhetag.", "Today is a rest day."))) : null,
      !v.effects ? h("p", { class: "wb-note" }, t(L("Die Auswirkungen sind in den Einstellungen ausgeschaltet.", "The effects are switched off in the settings."))) : null,
    ].filter(Boolean);
    return h(
      "div",
      { class: "wb-root" },
      notes.length ? h("div", { class: "wb-notes" }, notes) : null,
      meters,
      h("div", { class: "wb-cols" }, explainPanel(v), helpPanel(v))
    );
  }

  /** what changed your condition, day by day (the dialog's left column) */
  function logList(me) {
    return me.log.length
        ? h(
            "div",
            { class: "wb-log" },
            me.log.map((e) =>
              h(
                "div",
                { class: "wb-log-row" },
                h("span", { class: "wb-log-d" }, day(e.d)),
                h("span", { class: "wb-log-w" }, why(e.why, e.by, e.n)),
                h(
                  "span",
                  { class: "wb-log-c" },
                  Object.entries(e.ch)
                    .filter(([, d]) => Math.abs(d) >= 0.1)
                    .map(([k, d]) => {
                    const key = k === "fitness" ? "f" : k === "mind" ? "m" : "x";
                    const better = key === "x" ? d < 0 : d > 0;
                    return h("span", { class: `wb-delta ${better ? "up" : "down"}` }, `${t(PART[key].label)} ${signed(d)}`);
                  })
                )
              )
            )
          )
        : h("p", { class: "wb-note" }, t(L("Noch nichts passiert.", "Nothing has happened yet.")));
  }

  /** the history: the reasons (left) and the team (right), in one dialog */
  function showHistory(v) {
    ctx.ui.overlay({
      kind: "wide",
      kicker: L("Zustand", "Condition"),
      title: L("Verlauf", "History"),
      dismiss: true,
      render: (body) =>
        body.append(
          h(
            "div",
            { class: "wb-hy" },
            h("div", { class: "wb-hy-col" }, h("h3", null, t(L("Gründe", "Reasons"))), logList(v.me)),
            h("div", { class: "wb-hy-col" }, h("h3", null, t(L("Dein Team", "Your team"))), teamList(v, true, true))
          )
        ),
    });
  }

  function explainPanel(v) {
    const me = v.me;
    const ex = me.explain;
    const lines = [];
    if (ex.base != null) lines.push(h("div", { class: "wb-ex-row" }, h("span", null, t(L("Grundwert", "Base"))), h("b", { class: "num" }, String(Math.round(ex.base)))));
    if (ex.morale) lines.push(h("div", { class: "wb-ex-row" }, h("span", null, t(L("Moral", "Morale"))), h("b", { class: `num ${ex.morale > 0 ? "wb-up" : "wb-down"}` }, signed(ex.morale))));
    for (const m of ex.mods) {
      const label = m.mine && MOD[m.label] ? t(MOD[m.label]) : m.label + (m.mine ? "" : ` · ${m.owner}`);
      lines.push(h("div", { class: "wb-ex-row" }, h("span", null, label), h("b", { class: `num ${m.delta > 0 ? "wb-up" : "wb-down"}` }, signed(m.delta))));
    }
    return h(
      "div",
      { class: "wb-panel" },
      h("div", { class: "wb-panel-h" }, t(L("Dein Rating im Spiel", "Your rating in a match"))),
      h("div", { class: "wb-ex" }, lines),
      !ex.mods.length && !ex.morale ? h("p", { class: "wb-note" }, t(L("Gerade drückt und hebt nichts dein Rating.", "Nothing pushes your rating up or down right now."))) : null,
      ex.final != null
        ? h("div", { class: "wb-ex-row total" }, h("span", null, t(L("Im Spiel", "In a match"))), h("b", { class: "num" }, String(Math.round(ex.final))))
        : null,
      me.teamPull
        ? h(
            "p",
            { class: "wb-note" },
            me.teamPull < 0
              ? t(L("Dein Kopf zieht das Team runter: jeder Mitspieler −1.", "Your head drags the team down: every teammate −1."))
              : t(L("Du ziehst das Team mit: jeder Mitspieler +1.", "You lift the team: every teammate +1."))
          )
        : null
    );
  }

  function helpPanel(v) {
    return h(
      "div",
      { class: "wb-panel" },
      // no wallet here: the money is in the top bar on every page
      h("div", { class: "wb-panel-h" }, t(L("Hilfe", "Help"))),
      h("div", { class: "wb-help" }, v.help.map((x) => helpButton(x)))
    );
  }

  /** the burnout warning, with our picture (core/assets/wellbeing) when it is there */
  function burnLine(content) {
    const art = ctx.ui.picture("wellbeing/burnout.png", { className: "thumb" });
    return art ? h("div", { class: "wb-burn has-pic" }, art, h("p", null, content)) : h("p", { class: "wb-burn" }, content);
  }

  function helpStatus(x) {
    if (x.active) return { ok: false, text: t(L("Läuft bis {date}", "Until {date}"), { date: day(x.until) }) };
    if (x.left > 0) return { ok: false, text: t(L("Wieder in {n} Tag(en)", "Again in {n} day(s)"), { n: x.left }) };
    if (x.blocked) return { ok: false, text: t(ERRORS[x.blocked] || L("Nicht möglich", "Not possible")) };
    return { ok: true, text: x.cost ? x.costText : x.own ? t(L("Gratis: {name} macht es", "Free: {name} does it"), { name: x.own }) : t(L("Gratis", "Free")) };
  }

  function helpButton(x) {
    const info = HELP[x.key];
    const st = helpStatus(x);
    return h(
      "button",
      { class: `wb-help-btn ${st.ok ? "" : "off"}`, "data-focus-key": `wellbeing/help/${x.key}`, onclick: () => askHelp(x) },
      ctx.ui.picture(`wellbeing/help-${x.key}.png`, { className: "thumb wb-help-pic" }),
      h("div", { class: "wb-help-main" }, h("b", null, t(info.name)), h("small", null, t(info.text))),
      h("span", { class: `wb-help-st ${st.ok ? "go" : ""}` }, st.text)
    );
  }

  async function askHelp(x) {
    const info = HELP[x.key];
    const st = helpStatus(x);
    if (!st.ok) {
      ctx.ui.toast(st.text);
      return;
    }
    const lines = [t(info.text)];
    if (x.cost) lines.push(t(L("Kosten: {cost}", "Cost: {cost}"), { cost: x.costText }));
    if (x.key === "holiday" && x.matchSoon) lines.push(t(L("Bald steht ein Spiel an. Der Trainer findet das nicht gut: sein Vertrauen in dich sinkt.", "A match is coming up. The coach will not like it: his trust in you drops.")));
    lines.push(t(L("Wieder möglich nach {n} Tagen.", "Possible again after {n} days."), { n: x.cooldown }));
    const pick = await ctx.ui.choice({
      kicker: L("Hilfe", "Help"),
      title: info.name,
      text: lines.join("\n"),
      options: [
        { label: x.cost ? t(L("Buchen für {cost}", "Book for {cost}"), { cost: x.costText }) : t(L("Machen", "Do it")), value: "yes", kind: "primary" },
        { label: L("Abbrechen", "Cancel"), value: null },
      ],
    });
    if (pick !== "yes") return;
    try {
      const r = await ctx.invoke("help", { key: x.key });
      if (!r || !r.ok) {
        ctx.ui.toast(t(ERRORS[r && r.error] || L("Das ging nicht.", "That did not work.")), "error");
      } else {
        ctx.ui.toast(t(L("{name}: gebucht.", "{name}: booked."), { name: t(info.name) }));
        if (r.coach) ctx.ui.toast(t(L("Der Trainer ist nicht begeistert.", "The coach is not pleased.")));
        try {
          ctx.game.refresh();
        } catch (e) {
          /* the header money updates with the next snapshot */
        }
      }
    } catch (e) {
      ctx.ui.toast(e && e.message ? e.message : String(e), "error");
    }
    load();
  }

  function teamPanel(v, player) {
    return h(
      "div",
      { class: "wb-panel wb-team" },
      h("div", { class: "wb-panel-h" }, player ? t(L("Dein Team", "Your team")) : t(L("Kader", "Squad"))),
      teamList(v, player, false)
    );
  }
  function teamList(v, player, compact) {
    const rows = v.team.map((p) =>
      h(
        "div",
        { class: "wb-mate" },
        h(
          "div",
          { class: "wb-mate-name" },
          h("b", null, p.name),
          h(
            "span",
            null,
            h("span", { class: "num" }, String(p.rating)),
            p.burnout ? h("span", { class: "rlc-chip bad" }, "Burnout") : null,
            p.away ? h("span", { class: "rlc-chip" }, t(L("Fällt aus", "Out"))) : null
          )
        ),
        Object.keys(PART).map((k) => h("div", { class: "wb-mate-v" }, h("span", null, t(PART[k].label)), bar(k, p.c[k], true), h("b", { class: "num" }, String(p.c[k])))),
        player
          ? h(
              "div",
              { class: "wb-mate-chem" },
              h("span", null, t(L("Chemie", "Chemistry"))),
              h("b", { class: `num ${p.chem >= 20 ? "wb-up" : p.chem <= -20 ? "wb-down" : ""}` }, signed(p.chem || 0)),
              h("small", null, chemWord(p.chem || 0) + (p.why && p.why[0] ? " · " + why(p.why[0].why) : ""))
            )
          : null
      )
    );
    return rows.length ? h("div", { class: `wb-mates ${player ? "" : "nochem"} ${compact ? "compact" : ""}` }, rows) : h("p", { class: "wb-note" }, t(L("Keine Mitspieler.", "No teammates.")));
  }

  function managerPage(v) {
    setHead({
      sub: L("Körper, Kopf und Belastung deiner Spieler. Wer lange am Anschlag ist, brennt aus und spielt schwächer.", "Body, head and load of your players. Whoever stays maxed out for long burns out and plays worse."),
      action: null,
    });
    return h("div", { class: "wb-root" }, teamPanel(v, false));
  }

  ctx.ui.addTab({
    id: TAB,
    section: "career",
    title: L("Zustand", "Condition"),
    order: 8,
    visible: () => !!career(),
    render(el, pageApi) {
      host = el;
      api = pageApi || null;
      draw();
      load();
      return () => {
        host = null;
        api = null;
      };
    },
  });

  // ------------------------------------------------------------------ notifications

  const shown = new Set();
  function notify(list) {
    const fresh = (list || []).filter((a) => a && ALERTS[a.kind] && !shown.has(a.id));
    if (!fresh.length) return;
    for (const a of fresh) shown.add(a.id);
    ctx.invoke("seen", { ids: fresh.map((a) => a.id) }).catch(() => {});
    if (ctx.settings.get("notify") === false) return;
    const a = fresh[fresh.length - 1];
    const def = ALERTS[a.kind];
    ctx.ui.notify({
      kicker: L("Zustand", "Condition"),
      icon: ctx.icon ? ctx.icon("pulse", 16) : null,
      title: def.title,
      text: def.text,
      kind: def.kind,
      action: { label: L("Zustand ansehen", "View condition"), run: () => ctx.ui.select(TAB) },
    });
  }
  ctx.on("alert", (a) => {
    notify([a]);
    if (host && host.isConnected) load();
  });
  ctx
    .invoke("alerts")
    .then((list) => notify(list))
    .catch(() => {});

  ctx.ui.addStyle(CSS);

  // the menu inside Rocket League draws this page its own way: data, words and steps come from here
  if (typeof RLC !== "undefined") RLC.wellbeing = {
    view: () => ctx.invoke("view"),
    PART, FOCUS, MOD, HELP, FROM, word, critical, good, why, chemWord, helpStatus, askHelp, day, signed, isPlayer,
  };
};

const CSS = `
/* ---- home card ---- */
.wb-hc { display: flex; flex-direction: column; gap: 9px; }
.wb-hc-row { display: grid; grid-template-columns: 82px minmax(60px, 1fr) 30px minmax(86px, auto) 74px; align-items: center; gap: 10px; font-size: 13.5px; }
.wb-hc-label { color: var(--rlc-text-dim); font-weight: 600; }
.wb-hc-row b { text-align: right; font-size: 15px; }
.wb-hc-word { color: var(--rlc-text-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wb-hc-word.good { color: var(--rlc-gold-2); }
.wb-hc-word.crit { color: var(--rlc-bad); }
.wb-hc-focus { color: var(--rlc-text); font-size: 13.5px; line-height: 1.45; }
.wb-hc-warn { display: flex; align-items: center; gap: 10px; color: var(--rlc-text-dim); font-size: 13px; }
.wb-hc-note { color: var(--rlc-text-dim); font-size: 13.5px; }
.wb-hc-go { align-self: flex-start; }

.wb-bar { position: relative; height: 8px; border-radius: 5px; background: rgba(255,255,255,.07); overflow: hidden; }
.wb-bar.small { height: 6px; }
.wb-bar > i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 5px; background: linear-gradient(90deg, #c99a3e, var(--rlc-gold)); }
.wb-bar.crit > i { background: var(--rlc-bad); }
.wb-trend { white-space: nowrap; font-size: 12.5px; color: var(--rlc-text-faint); }
.wb-trend.up { color: var(--rlc-gold-2); }
.wb-trend.down { color: var(--rlc-text-dim); }

/* ---- page ---- */
.wb-root { display: flex; flex-direction: column; gap: clamp(14px, 2.2vh, 24px); padding-bottom: 8px; }
/* under the core head: burnout, rest day, effects off (one line each, only when true) */
.wb-notes { display: flex; flex-direction: column; gap: 6px; margin-top: -6px; }
.wb-notes .wb-burn, .wb-notes .wb-note { margin: 0; }
/* the history dialog */
.wb-hy { display: grid; grid-template-columns: 3fr 2fr; gap: 24px; min-width: 0; }
.wb-hy-col { min-width: 0; }
.wb-hy h3 { margin: 0 0 6px; font-size: 12.5px; color: var(--rlc-text-dim); text-transform: uppercase; letter-spacing: .06em; }
.wb-hy .wb-log { max-height: 56vh; }
.wb-mates.compact .wb-mate { grid-template-columns: minmax(0, 1fr) repeat(3, 70px); gap: 12px; min-height: 0; padding: 8px 0; }
.wb-mates.compact .wb-mate-chem { grid-column: 1 / -1; }
.wb-meters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
.wb-meter { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 18px 26px 14px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.wb-meter.crit { border-color: rgba(232,102,95,.45); }
.wb-meter-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.wb-eyebrow { font-size: 12px; font-weight: 750; letter-spacing: .1em; text-transform: uppercase; color: var(--rlc-text-dim); }
.wb-meter-v { display: flex; align-items: baseline; gap: 8px; }
.wb-meter-v b { font-size: 42px; line-height: 1; font-weight: 800; font-family: var(--rlc-font-num); color: var(--rlc-text); }
.wb-meter-v small { color: var(--rlc-text-faint); font-size: 13px; }
.wb-meter-v .wb-trend { margin-left: auto; font-size: 13px; }
.wb-chart { position: relative; }
.wb-chart svg { display: block; width: 100%; height: clamp(44px, 6vh, 70px); overflow: visible; }
.wb-chart .g { stroke: rgba(255,255,255,.06); stroke-width: 1; vector-effect: non-scaling-stroke; }
.wb-chart .o { fill: none; stroke: rgba(255,255,255,.16); stroke-width: 1.3; vector-effect: non-scaling-stroke; }
.wb-chart .a { fill: rgba(229,180,83,.09); stroke: none; }
.wb-chart .m { fill: none; stroke: var(--rlc-gold); stroke-width: 2.2; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.wb-chart-plot { position: relative; }
.wb-chart-dot { position: absolute; left: 100%; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 50%; background: var(--rlc-gold); box-shadow: 0 0 0 3px rgba(229,180,83,.18); }
.wb-chart-x { display: flex; justify-content: space-between; margin-top: 4px; font-size: 11.5px; color: var(--rlc-text-faint); }
.wb-chart-empty { display: flex; align-items: center; height: 80px; color: var(--rlc-text-faint); font-size: 13px; }

.wb-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 22px; align-items: start; }
.wb-panel { min-width: 0; padding: 20px 28px 18px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.wb-team.wb-panel { padding: 16px 22px; }
.wb-panel-h { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 19px; font-weight: 700; color: var(--rlc-text); }
.wb-focus { margin: 0 0 8px; font-size: 16px; line-height: 1.45; font-weight: 600; color: var(--rlc-text); }
.wb-burn { margin: 0 0 8px; color: var(--rlc-text-dim); font-size: 13.5px; }
.wb-burn.has-pic { display: flex; align-items: center; gap: 12px; padding: 8px 12px 8px 8px; border-radius: 12px; background: rgba(232,102,95,.07); border: 1px solid rgba(232,102,95,.22); }
.wb-burn.has-pic p { margin: 0; }
.wb-burn .rlc-pic.thumb { width: 52px; height: 52px; }
.wb-help-pic.thumb { width: 56px; height: 56px; margin: -8px -4px -8px -6px; }
.wb-hc-pic.thumb { width: 32px; height: 32px; }
.wb-note { margin: 6px 0 0; color: var(--rlc-text-faint); font-size: 13px; line-height: 1.45; }
.wb-sub { margin: 14px 0 6px; font-size: 11.5px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; color: var(--rlc-text-faint); }
.wb-log { display: flex; flex-direction: column; max-height: 300px; overflow: auto; padding-right: 4px; }
.wb-log-row { display: grid; grid-template-columns: 62px minmax(0, 1fr) auto; align-items: center; gap: 10px; min-height: 34px; padding: 4px 0; border-top: 1px solid var(--rlc-line); font-size: 13px; }
.wb-log-row:first-child { border-top: 0; }
.wb-log-d { color: var(--rlc-text-faint); }
.wb-log-w { color: var(--rlc-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-log-c { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.wb-delta { padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 650; white-space: nowrap; background: rgba(255,255,255,.06); color: var(--rlc-text-dim); }
.wb-delta.up { background: var(--rlc-gold-soft); color: var(--rlc-gold-2); }

.wb-ex { display: flex; flex-direction: column; }
.wb-ex-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 40px; border-top: 1px solid rgba(255,255,255,.07); font-size: 16px; color: var(--rlc-text-dim); }
.wb-ex .wb-ex-row:first-child { border-top: 0; }
.wb-ex-row b { font-size: 18px; font-family: var(--rlc-font-num); color: var(--rlc-text); }
.wb-ex-row.total { margin-top: 6px; border-top: 1px solid var(--rlc-line-2); color: var(--rlc-text); font-weight: 650; }
.wb-ex-row.total b { font-size: 26px; color: var(--rlc-gold); }
.wb-root .wb-up, .wb-hy .wb-up { color: var(--rlc-ok); }
.wb-root .wb-down, .wb-hy .wb-down { color: var(--rlc-bad); }

.wb-help { display: flex; flex-direction: column; gap: 8px; }
.wb-help { gap: 0; }
.wb-help-btn { display: flex; align-items: center; gap: 14px; width: 100%; padding: 10px 6px; border: 0; border-top: 1px solid rgba(255,255,255,.07); border-radius: 10px; background: none; color: var(--rlc-text); text-align: left; font: inherit; cursor: pointer; }
.wb-help .wb-help-btn:first-child { border-top: 0; }
.wb-help-btn:hover { background: var(--rlc-gold-soft); }
.wb-help-btn.off { opacity: .62; }
.wb-help-btn.gp-focus { background: var(--rlc-gold-soft); box-shadow: none !important; }
.wb-help-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.wb-help-main b { font-size: 14.5px; font-weight: 650; }
.wb-help-main small { color: var(--rlc-text-dim); font-size: 12.5px; line-height: 1.4; }
.wb-help-st { flex: none; max-width: 42%; text-align: right; font-size: 12.5px; font-weight: 650; color: var(--rlc-text-faint); }
.wb-help-st.go { padding: 4px 12px; border-radius: 999px; border: 1px solid rgba(240,199,104,.55); color: var(--rlc-gold); }

.wb-mates { display: flex; flex-direction: column; }
.wb-mate { display: grid; grid-template-columns: minmax(130px, 1.1fr) repeat(3, minmax(110px, 1fr)) minmax(150px, 1.1fr); align-items: center; gap: 18px; min-height: 58px; padding: 6px 0; border-top: 1px solid var(--rlc-line); }
.wb-mates.nochem .wb-mate { grid-template-columns: minmax(130px, 1.1fr) repeat(3, minmax(110px, 1fr)); }
.wb-mate:first-child { border-top: 0; }
.wb-mate-name { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.wb-mate-name b { font-size: 15px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wb-mate-name > span { display: flex; align-items: center; gap: 8px; color: var(--rlc-text-dim); font-size: 13px; }
.wb-mate-v { display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto; gap: 4px 8px; align-items: center; font-size: 12px; color: var(--rlc-text-faint); }
.wb-mate-v .wb-bar { grid-column: 1 / -1; }
.wb-mate-v b { justify-self: end; grid-row: 1; grid-column: 2; font-size: 13px; color: var(--rlc-text); }
.wb-mate-chem { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; align-items: baseline; font-size: 12px; color: var(--rlc-text-faint); }
.wb-mate-chem b { justify-self: end; font-size: 16px; }
.wb-mate-chem small { grid-column: 1 / -1; color: var(--rlc-text-dim); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

@media (max-width: 1350px) {
  .wb-hy { grid-template-columns: 1fr; }
  .wb-mate { grid-template-columns: minmax(120px, 1fr) repeat(3, minmax(90px, 1fr)); }
  .wb-mate-chem { grid-column: 1 / -1; grid-template-columns: auto auto 1fr; }
  .wb-mate-chem small { grid-column: auto; }
}
`;
