"use strict";

/**
 * Money & life (game window), player career only:
 *  - a section "Wealth" with the tabs Overview, Home, Investments, Betting, Luxury
 *  - a card "Net worth" on the career home: net worth, this week's change, the next salary
 *  - notifications: a big betting win, a price jump in a holding, unpaid home costs
 * The numbers come from main.js: the home card reads the snapshot, the pages ask for the full view.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (x, vars) => ctx.t(x, vars);
  const SECTION = "lifestyle";

  ctx.i18n.add({
    de: { "lifestyle.sec.home": "Zuhause", "lifestyle.sec.invest": "Investitionen", "lifestyle.sec.bets": "Wetten", "lifestyle.sec.notify": "Meldungen" },
    en: { "lifestyle.sec.home": "Home", "lifestyle.sec.invest": "Investments", "lifestyle.sec.bets": "Betting", "lifestyle.sec.notify": "Notifications" },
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
  const shown = () => isPlayer() && !!compact();
  const lang = () => (t(L("de", "en")) === "de" ? "de" : "en");

  // ------------------------------------------------------------------ formatting

  function money(n) {
    return ctx.ui.money(Math.round(Number(n) || 0));
  }
  const signedMoney = (n) => (n > 0 ? "+" : n < 0 ? "−" : "±") + money(Math.abs(n));
  const dec = (v, digits) => {
    const s = Number(v).toFixed(digits);
    return lang() === "de" ? s.replace(".", ",") : s;
  };
  const pct = (r) => {
    const v = Math.round(r * 1000) / 10;
    return (v > 0 ? "+" : v < 0 ? "−" : "±") + dec(Math.abs(v), 1) + (lang() === "de" ? " %" : "%");
  };
  const pts = (v) => {
    const n = Math.round(v * 10) / 10;
    return Number.isInteger(n) ? String(n) : dec(n, 1);
  };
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
  const upDown = (n) => (n > 0 ? "ls-up" : n < 0 ? "ls-down" : "");

  // ------------------------------------------------------------------ words

  const HOMES = {
    flat: { name: L("Stadtwohnung", "City flat"), text: L("Zwei Zimmer mitten in der Stadt. Klein, aber deins.", "Two rooms in the middle of town. Small, but yours.") },
    house: { name: L("Haus am Stadtrand", "House on the edge of town"), text: L("Garten, Keller und Platz für Gym und Studio.", "A garden, a basement and room for a gym and a studio.") },
    villa: { name: L("Villa am See", "Lakeside villa"), text: L("Viel Glas, viel Ruhe und Platz für alles, voll ausbaubar.", "Lots of glass, lots of calm and room for everything, fully upgradeable.") },
  };
  const ROOMS = {
    setup: { name: L("Gaming-Raum", "Gaming room"), icon: "play" },
    gym: { name: L("Gym", "Gym"), icon: "dumbbell" },
    sleep: { name: L("Schlafzimmer", "Bedroom"), icon: "home" },
    studio: { name: L("Streaming-Studio", "Streaming studio"), icon: "chat" },
    lounge: { name: L("Lounge", "Lounge"), icon: "star" },
  };
  /** one line per room: what it does, and how much at most with the level it has (or the first level) */
  function roomLine(key, level, fx) {
    const f = fx[key] || {};
    const n = Math.max(1, level);
    switch (key) {
      case "setup":
        return t(L("Dein Training wirkt etwas besser: bis +{n} %.", "Your training works a little better: up to +{n}%."), { n: pts(f.training * n * 100) });
      case "gym":
        return t(L("Hilft dir, wenn dein Körper angeschlagen ist: bis +{n}.", "Helps when your body is knocked: up to +{n}."), { n: pts(f.fitness * n) });
      case "sleep":
        return t(L("Hilft dir, wenn du müde bist: bis −{n} Belastung.", "Helps when you are tired: up to −{n} load."), { n: pts(f.fatigue * n) });
      case "studio":
        return t(L("Streams bringen dir jede Woche neue Follower.", "Streams bring you new followers every week."));
      case "lounge":
        return t(L("Hilft dir, wenn dein Kopf unten ist: bis +{n}.", "Helps when your head is down: up to +{n}."), { n: pts(f.mind * n) });
      default:
        return "";
    }
  }
  const PRODUCTS = {
    savings: { name: L("Sparkonto", "Savings account"), text: L("Sicher, wenig Zins: etwa 3 % im Jahr.", "Safe, low interest: about 3% a year.") },
    index: { name: L("Welt-Index-Fonds", "World Index Fund"), text: L("Breit gestreut. Schwankt, wächst auf lange Sicht etwa 7 % im Jahr.", "Broadly spread. It moves, and grows about 7% a year in the long run.") },
    startup: { name: L("Boostpad Labs", "Boostpad Labs"), text: L("Anteile an einem jungen RL-Startup. Kann sich vervielfachen oder einbrechen.", "Shares in a young RL startup. It may multiply or collapse.") },
    estate: { name: L("Anlagewohnungen", "Investment flats"), text: L("Wohnungen zum Vermieten: Miete jede Woche, der Wert ändert sich langsam.", "Flats to let: rent every week, the value changes slowly.") },
  };
  const CARS = {
    compact: { name: L("Kompakter Stadtflitzer", "Compact city car"), text: L("Wendig, sparsam, immer einen Parkplatz.", "Nimble, frugal, always a parking spot.") },
    coupe: { name: L("Sportcoupé", "Sports coupé"), text: L("Zwei Türen, viel Leistung. Die Fans sehen es.", "Two doors, lots of power. The fans notice.") },
    hyper: { name: L("Supersportwagen", "Hypercar"), text: L("Ein Auto für Titelfotos.", "A car for cover shots.") },
  };
  const WATCHES = {
    steel: { name: L("Stahluhr", "Steel watch"), text: L("Schlicht und solide.", "Plain and solid.") },
    gold: { name: L("Goldchronograph", "Gold chronograph"), text: L("Glänzt auf jedem Pressefoto.", "Shines in every press photo.") },
    haute: { name: L("Uhr der Haute Horlogerie", "Haute horlogerie watch"), text: L("Handarbeit, die ihren Wert behält.", "Handcrafted, and it keeps its value.") },
  };
  const TRIPS = {
    mountains: { name: L("Wochenende in den Bergen", "Weekend in the mountains") },
    beach: { name: L("Strandurlaub", "Beach holiday") },
    world: { name: L("Weltreise", "Trip around the world") },
  };
  const LOG = {
    rent: L("Miete", "Rent"),
    upkeep: L("Unterhalt Zuhause", "Home upkeep"),
    estate: L("Mieteinnahmen", "Rent income"),
    "home-bought": L("Zuhause gekauft", "Home bought"),
    "home-sold": L("Zuhause verkauft", "Home sold"),
    "home-left": L("Ausgezogen, Möbel verkauft", "Moved out, furniture sold"),
    "forced-sale": L("Zwangsverkauf", "Forced sale"),
    "lease-end": L("Mietvertrag beendet", "Lease ended"),
    room: L("Raum ausgebaut", "Room upgraded"),
    invest: L("Investiert", "Invested"),
    divest: L("Anlage verkauft", "Investment sold"),
    bet: L("Wetteinsatz", "Stake"),
    "bet-win": L("Wettgewinn", "Betting win"),
    "bet-void": L("Wette erstattet", "Bet refunded"),
    car: L("Auto gekauft", "Car bought"),
    "car-sold": L("Auto verkauft", "Car sold"),
    "car-upkeep": L("Auto: Versicherung und Service", "Car: insurance and service"),
    watch: L("Uhr gekauft", "Watch bought"),
    "watch-sold": L("Uhr verkauft", "Watch sold"),
    trip: L("Reise", "Trip"),
    pr: L("PR-Kampagne", "PR campaign"),
    donation: L("Spende", "Donation"),
    salary: L("Lohn vom Club", "Wage from the club"),
    platform: L("Auszahlung von Y", "Payout from Y"),
    prize: L("Anteil am Preisgeld", "Share of the prize money"),
    bonus: L("Bonus aus dem Vertrag", "Contract bonus"),
    mvp: L("MVP-Bonus", "MVP bonus"),
    media: L("Sponsor", "Sponsor deal"),
    drill: L("Übung gekauft", "Drill bought"),
    coach: L("Coach engagiert", "Coach hired"),
  };
  /** a line of another plugin's money (its note is English): the common ones in the user's language */
  const EXT = [
    [/^Staff: (.+) signs$/, L("Staff: {a}, Einstand", "Staff: {a}, signing")],
    [/^Staff: (.+) leaves$/, L("Staff: {a}, Abfindung", "Staff: {a}, severance")],
    [/^Staff: (.+) works with (.+)$/, L("Staff: {a} arbeitet mit {b}", "Staff: {a} works with {b}")],
    [/^Staff: (.+)$/, L("Lohn: {a}", "Wage: {a}")],
    [/^YouTube$/, L("YouTube-Auszahlung", "YouTube payout")],
    [/^Twitch$/, L("Twitch-Auszahlung", "Twitch payout")],
    [/^wellbeing: physio$/, L("Physio-Termin", "Physio session")],
    [/^wellbeing: psych$/, L("Mentaltraining", "Mental session")],
    [/^wellbeing: holiday$/, L("Kurzurlaub", "Short holiday")],
    [/^wellbeing: (.+)$/, L("Wohlbefinden: {a}", "Wellbeing: {a}")],
  ];
  function extText(/** @type {string} */ note) {
    for (const [re, text] of EXT) {
      const m = String(note || "").match(/** @type {RegExp} */ (re));
      if (m) return t(/** @type {any} */ (text), { a: m[1], b: m[2] || "" });
    }
    return String(note || "");
  }
  function logText(e) {
    if (e.k === "ext") return extText(e.x && e.x.t);
    const base = LOG[e.k] ? t(LOG[e.k]) : e.k;
    const x = e.x || {};
    if (x.h && HOMES[x.h]) return `${base} · ${t(HOMES[x.h].name)}`;
    if (x.r && ROOMS[x.r]) return `${base} · ${t(ROOMS[x.r].name)} ${x.l || ""}`.trim();
    if (x.p && PRODUCTS[x.p]) return `${base} · ${t(PRODUCTS[x.p].name)}`;
    if (x.i && (CARS[x.i] || WATCHES[x.i] || TRIPS[x.i])) return `${base} · ${t((CARS[x.i] || WATCHES[x.i] || TRIPS[x.i]).name)}`;
    if (x.t) return `${base} · ${x.t}`;
    return base;
  }
  const ERRORS = {
    money: L("Dafür reicht dein Geld nicht.", "You cannot afford that."),
    same: L("Das hast du schon.", "You already have that."),
    max: L("Voll ausgebaut.", "Fully upgraded."),
    room: L("Diesen Raum gibt es hier nicht.", "There is no such room here."),
    none: L("Da ist nichts.", "There is nothing there."),
    "own-team": L("Wetten auf dein eigenes Team sind verboten: Das wäre Spielmanipulation und kostet dich die Karriere.", "Betting on your own team is forbidden: that is match fixing and ends your career."),
    limit: L("Dein Wochenlimit für Wetten ist erreicht.", "You have reached your weekly betting limit."),
    paused: L("Du hast gerade eine Wettpause.", "You are taking a break from betting."),
    off: L("Wetten ist ausgeschaltet.", "Betting is switched off."),
    closed: L("Diese Serie läuft schon oder ist vorbei.", "This series has started or is over."),
    twice: L("Auf diese Serie hast du schon gesetzt.", "You already have a bet on this series."),
    stake: L("Ungültiger Einsatz.", "Invalid stake."),
    min: L("Das ist unter dem Mindestbetrag.", "That is below the minimum."),
    cooldown: L("Das geht erst wieder in ein paar Tagen.", "Not possible again for a few days."),
    match: L("In diesen Tagen spielt dein Team.", "Your team plays in those days."),
  };
  const ALERTS = {
    bigwin: { title: L("Grosser Wettgewinn", "Big betting win"), text: (a) => t(L("{money} mit {match}.", "{money} on {match}."), { money: money(a.payout), match: a.t || "" }), page: "bets" },
    streak: { title: L("Fünf Wetten in Folge verloren", "Five bets lost in a row"), text: () => t(L("Vielleicht Zeit für eine Pause? Unter Wetten kannst du eine einlegen.", "Maybe time for a break? You can take one under Betting.")), page: "bets", kind: "bad" },
    jump: {
      title: L("Kurssprung bei deinen Anlagen", "Price jump in your investments"),
      text: (a) => `${t((PRODUCTS[a.key] || { name: L("Anlage", "Investment") }).name)}: ${pct(a.r)}`,
      page: "invest",
      kind: (a) => (a.r < 0 ? "bad" : ""),
    },
    arrears: { title: L("Zahlung fürs Zuhause fehlt", "Home payment missing"), text: (a) => t(L("{cost} konnten nicht bezahlt werden. Nach vier Wochen ist das Zuhause weg.", "{cost} could not be paid. After four weeks the home is gone."), { cost: money(a.cost) }), page: "home", kind: "bad" },
    homeLost: { title: L("Zuhause verloren", "Home lost"), text: (a) => t(L("Vier Wochen nicht bezahlt. Zurück erhalten: {money}.", "Four weeks unpaid. You got back {money}."), { money: money(a.back) }), page: "home", kind: "bad" },
  };

  // ------------------------------------------------------------------ data and actions

  let V = null;
  let loading = false;
  let error = null;
  let busy = false;
  /** the page on screen: { el, id } */
  let host = null;
  let luxCat = "car"; // Luxury: the category on screen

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
    if (!host || !host.el.isConnected) return;
    const keep = ctx.dom.keepFocus || ((el, fn) => fn());
    // the head (core) lies outside the page: a focused switch there gets its focus back after the redraw
    const root = host.el.getRootNode ? host.el.getRootNode() : null;
    const active = root && root.activeElement;
    const holder = active && !host.el.contains(active) && active.closest ? active.closest("[data-focus-key]") : null;
    const headKey = holder ? holder.getAttribute("data-focus-key") : null;
    keep(host.el, () => {
      host.el.textContent = "";
      if (error && !V) {
        setHead({});
        host.el.append(h("div", { class: "rlc-problem" }, t(L("Konnte die Daten nicht laden: {msg}", "Could not load the data: {msg}"), { msg: error })));
        return;
      }
      if (!V) {
        setHead({ sub: L("Lädt …", "Loading …") });
        return;
      }
      const page = PAGES[host.id];
      if (page) host.el.append(page(V));
    });
    if (headKey && root && root.querySelector) {
      const again = [...root.querySelectorAll("[data-focus-key]")].find((x) => x.getAttribute("data-focus-key") === headKey);
      if (again && again !== root.activeElement && typeof again.focus === "function") again.focus();
    }
  }

  /** the core page head (DESIGN.md §5): the state line, a switch in the middle, one secondary button; all three set on every draw */
  function setHead(def) {
    const api = host && host.api;
    if (!api || typeof api.head !== "function") return;
    api.head({ sub: def.sub == null ? null : def.sub, center: def.center || null, action: def.action || null });
  }

  function refreshGame() {
    try {
      ctx.game.refresh();
    } catch (e) {
      /* the header money follows with the next snapshot */
    }
  }

  async function run(action, payload, done) {
    if (busy) return null;
    busy = true;
    let r = null;
    try {
      r = await ctx.invoke(action, payload);
      if (!r || !r.ok) {
        let msg = t(ERRORS[r && r.error] || L("Das ging nicht.", "That did not work."));
        if (r && r.error === "money" && r.need) msg += " " + t(L("Nötig: {money}.", "Needed: {money}."), { money: money(r.need) });
        if (r && r.error === "paused" && r.until) msg += " " + t(L("Bis {date}.", "Until {date}."), { date: day(r.until) });
        if (r && r.error === "cooldown" && r.left) msg = t(L("Wieder möglich in {n} Tag(en).", "Possible again in {n} day(s)."), { n: r.left });
        ctx.ui.toast(msg, "error");
      } else if (done) {
        ctx.ui.toast(done(r));
      }
    } catch (e) {
      ctx.ui.toast(e && e.message ? e.message : String(e), "error");
    }
    busy = false;
    refreshGame();
    load();
    return r;
  }

  const confirm = (def) => ctx.ui.choice(def);
  const yesNo = (label) => [
    { label, value: "yes", kind: "primary" },
    { label: L("Abbrechen", "Cancel"), value: null },
  ];

  // ------------------------------------------------------------------ small pieces

  const btn = (key, label, onclick, cls) => h("button", { class: `rlc-btn small ${cls || ""}`, "data-focus-key": key, onclick }, label);
  const pips = (level, max) => h("span", { class: "ls-pips", title: `${level}/${max}` }, Array.from({ length: max }, (_, i) => h("i", { class: i < level ? "on" : "" })));
  const risk = (n) => h("span", { class: "ls-risk" }, t(L("Risiko", "Risk")), pips(n, 3));
  const panel = (title, ...children) => h("div", { class: "ls-panel" }, title ? h("div", { class: "ls-panel-h" }, title) : null, ...children);
  const kv = (label, value, cls) => h("div", { class: "ls-kv" }, h("span", null, label), h("b", { class: `num ${cls || ""}` }, value));

  /** a line chart in gold; values over time, newest last */
  function lineChart(values, height) {
    const box = h("div", { class: "ls-chart", style: { height: (height || 90) + "px" } });
    const list = (values || []).filter((x) => typeof x === "number" && isFinite(x));
    if (list.length < 2) {
      // no frame for an empty chart: one faint line
      return h("p", { class: "ls-note ls-chart-empty" }, t(L("Der Verlauf füllt sich Woche für Woche.", "The history fills up week by week.")));
    }
    const W = 300;
    const H = 100;
    let lo = Math.min(...list);
    let hi = Math.max(...list);
    if (hi - lo < 1e-9) {
      hi += 1;
      lo -= 1;
    }
    const pad = (hi - lo) * 0.1;
    lo -= pad;
    hi += pad;
    const x = (i) => ((i / (list.length - 1)) * W).toFixed(1);
    const y = (v) => (H - ((v - lo) / (hi - lo)) * H).toFixed(1);
    const path = list.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ");
    const last = list.length - 1;
    box.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">` +
      [0.25, 0.5, 0.75].map((f) => `<line x1="0" x2="${W}" y1="${(H * f).toFixed(1)}" y2="${(H * f).toFixed(1)}" class="g"/>`).join("") +
      `<path d="${path} L${W},${H} L0,${H} Z" class="a"/><path d="${path}" class="m"/></svg>`;
    // the svg stretches to the card's width; the end dot sits outside it so it stays round
    box.append(h("i", { class: "ls-chart-dot", style: { top: ((Number(y(list[last])) / H) * 100).toFixed(2) + "%" } }));
    return box;
  }

  /** our picture of a thing (core/assets/lifestyle), on the shared stage or as a small thumb; null without pictures */
  const pic = (file, kind, cls) =>
    kind === "thumb" ? ctx.ui.picture(`lifestyle/${file}.png`, { className: `thumb ${cls || ""}` }) : ctx.ui.picture(`lifestyle/${file}.png`, { stage: true, stageClass: cls || "" });

  /** the picture of a home; without pictures a simple line drawing, lit windows show how far it is furnished */
  function homeArt(id, lit) {
    const photo = pic(`home-${id}`, "stage", "ls-art-pic");
    if (photo) return photo;
    const box = h("div", { class: "ls-art" });
    const win = (x, y, w, hh, on) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="2" class="${on ? "w on" : "w"}"/>`;
    let svg = "";
    if (id === "flat") {
      for (let row = 0; row < 5; row++) for (let col = 0; col < 4; col++) svg += win(104 + col * 30, 44 + row * 24, 18, 14, row === 2 && col < lit);
      svg = `<rect x="90" y="30" width="140" height="138" rx="3" class="s"/><line x1="90" x2="230" y1="38" y2="38" class="s thin"/>` + svg + `<rect x="148" y="146" width="24" height="22" class="s"/>`;
    } else if (id === "house") {
      const spots = [
        [96, 100, 34, 24],
        [190, 100, 34, 24],
        [96, 134, 34, 22],
        [190, 134, 34, 22],
        [152, 58, 16, 16],
      ];
      svg =
        `<polygon points="66,88 160,30 254,88" class="s roof"/><rect x="200" y="44" width="14" height="26" class="s"/>` +
        `<rect x="80" y="86" width="160" height="82" class="s"/><rect x="146" y="124" width="28" height="44" rx="2" class="s"/>` +
        spots.map(([a, b, c, d], k) => win(a, b, c, d, k < lit)).join("") +
        `<circle cx="284" cy="124" r="18" class="s thin"/><line x1="284" x2="284" y1="142" y2="168" class="s thin"/>`;
    } else {
      const lower = [0, 1, 2, 3, 4, 5].map((k) => win(52 + k * 37, 114, 28, 42, k < Math.ceil(lit * 1.2)));
      const upper = [0, 1, 2].map((k) => win(104 + k * 44, 68, 34, 22, k < lit - 3));
      svg =
        `<line x1="78" x2="252" y1="58" y2="58" class="s roof"/><rect x="90" y="58" width="150" height="42" class="s"/>` +
        `<line x1="30" x2="290" y1="100" y2="100" class="s roof"/><rect x="40" y="100" width="240" height="68" class="s"/>` +
        lower.join("") +
        upper.join("") +
        `<path d="M10 176 q10 -5 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0" class="wave"/>`;
    }
    box.innerHTML = `<svg viewBox="0 0 320 182" aria-hidden="true"><line x1="0" x2="320" y1="168" y2="168" class="ground"/>${svg}</svg>`;
    return box;
  }
  const litOf = (home) => (home ? home.rooms.filter((r) => r.level > 0).length : 0);

  // ------------------------------------------------------------------ Overview

  function overviewPage(v) {
    const w = v.worth;
    const parts = [
      { key: "cash", label: L("Bargeld", "Cash"), value: w.cash },
      { key: "home", label: L("Zuhause", "Home"), value: w.home },
      { key: "invest", label: L("Anlagen", "Investments"), value: w.invest },
      { key: "lux", label: L("Luxus", "Luxury"), value: w.lux },
    ];
    const total = Math.max(1, parts.reduce((a, p) => a + Math.max(0, p.value), 0));
    const next = [];
    if (v.next.salary) next.push(kv(t(L("Lohn am {date}", "Salary on {date}"), { date: day(v.next.salary.date) }), "+" + money(v.next.salary.amount), "ls-up"));
    if (v.next.week.amount) next.push(kv(t(L("Wochenbilanz am {date}", "Weekly balance on {date}"), { date: day(v.next.week.date) }), signedMoney(v.next.week.amount), upDown(v.next.week.amount)));
    if (v.bets.open.length) {
      const pot = v.bets.open.reduce((a, b) => a + Math.round(b.stake * b.odds), 0);
      const n = v.bets.open.length;
      next.push(kv(n === 1 ? t(L("Möglicher Gewinn aus 1 offenen Wette", "Possible return from 1 open bet")) : t(L("Möglicher Gewinn aus {n} offenen Wetten", "Possible return from {n} open bets"), { n }), money(pot)));
    }
    setHead({ sub: L("Was du besitzt, was reinkommt und was rausgeht.", "What you own, what comes in and what goes out.") });
    // left: the net worth (the big number, one bar, the parts as rows) with what is coming up under it;
    // right: the history and the transactions. Home, Investments, Betting and Luxury are the tabs: no tiles for them
    const worth = h(
      "div",
      { class: "ls-panel ls-worth" },
      h("div", { class: "ls-panel-h" }, ctx.icon ? ctx.icon("coin", 18) : null, t(L("Vermögen", "Net worth"))),
      h("b", { class: "ls-big num" }, money(w.total)),
      h("span", { class: `ls-change num ${upDown(v.change)}` }, t(L("{n} diese Woche", "{n} this week"), { n: signedMoney(v.change) })),
      h(
        "div",
        { class: "ls-split" },
        parts.map((p) => h("i", { class: `ls-split-${p.key}`, style: { width: (Math.max(0, p.value) / total) * 100 + "%" } }))
      ),
      h(
        "div",
        { class: "ls-kvs ls-parts" },
        parts.map((p) => h("div", { class: "ls-kv" }, h("span", null, h("i", { class: `ls-dot ls-split-${p.key}` }), t(p.label)), h("b", { class: "num" }, money(p.value))))
      ),
      h("div", { class: "ls-sec" }, t(L("Als Nächstes", "Coming up"))),
      next.length ? h("div", { class: "ls-kvs" }, next) : h("p", { class: "ls-note" }, t(L("Keine Zahlungen geplant.", "No payments planned.")))
    );
    const right = h(
      "div",
      { class: "ls-stack" },
      panel(t(L("Verlauf", "History")), lineChart(v.net.map((s) => s.v), 130)),
      panel(
        t(L("Bewegungen", "Transactions")),
        v.log.length
          ? h(
              "div",
              { class: "ls-log" },
              v.log.map((e) => h("div", { class: "ls-log-row" }, h("span", { class: "ls-log-d" }, day(e.d)), h("span", { class: "ls-log-w" }, logText(e)), h("b", { class: `num ${upDown(e.a)}` }, signedMoney(e.a))))
            )
          : h("p", { class: "ls-note" }, t(L("Noch nichts gekauft oder verkauft.", "Nothing bought or sold yet.")))
      )
    );
    return h("div", { class: "ls-root" }, h("div", { class: "ls-over" }, worth, right));
  }

  // ------------------------------------------------------------------ Zuhause

  function homePage(v) {
    const home = v.home;
    const out = [];
    // what a home does: one faint line at the foot of the page, the head carries the state
    const foot = h(
      "p",
      { class: "ls-note ls-foot" },
      t(
        L(
          "Dein Zuhause fängt dich auf, wenn Kopf, Körper oder Belastung nicht gut sind, mit höchstens ein paar Punkten. Geht es dir gut, wirkt es nicht: Siege, Form und Erholung zählen mehr.",
          "Your home cushions you when head, body or load are not good, with a few points at most. When you are fine it does nothing: wins, form and rest count for more."
        )
      )
    );
    if (home) {
      const def = HOMES[home.id];
      const facts = [
        kv(t(L("Wohnform", "Tenure")), home.mode === "own" ? t(L("Eigentum", "Owned")) : t(L("Miete", "Rented"))),
        home.mode === "own" ? kv(t(L("Marktwert", "Market value")), money(home.value)) : kv(t(L("Miete pro Woche", "Rent a week")), money(home.rent)),
        kv(t(L("Unterhalt pro Woche", "Upkeep a week")), money(home.upkeep)),
        kv(t(L("Seit", "Since")), day(home.since)),
        kv(home.mode === "own" ? t(L("Verkauf bringt", "A sale brings")) : t(L("Möbel bringen", "Furniture brings")), money(home.leave)),
      ];
      const lift = [];
      if (home.lift.mind >= 0.05) lift.push(t(L("Kopf +{n}", "Head +{n}"), { n: pts(home.lift.mind) }));
      if (home.lift.fitness >= 0.05) lift.push(t(L("Körper +{n}", "Body +{n}"), { n: pts(home.lift.fitness) }));
      if (home.lift.fatigue >= 0.05) lift.push(t(L("Belastung −{n}", "Load −{n}"), { n: pts(home.lift.fatigue) }));
      const buttons = [];
      const takeOwn = v.homes.find((x) => x.id === home.id);
      if (home.mode === "rent") buttons.push(btn("ls/home/buy-current", t(L("Kaufen für {money}", "Buy for {money}"), { money: money(takeOwn.price) }), () => askTake(v, takeOwn, "own")));
      buttons.push(btn("ls/home/leave", home.mode === "own" ? t(L("Verkaufen", "Sell")) : t(L("Ausziehen", "Move out")), () => askLeave(home)));
      // moving: the other homes in a dialog behind the head's one secondary button (the page stays one screen)
      const move = ctx.ui.kit.button(L("Umziehen", "Move"), {
        kind: "secondary",
        className: "big",
        icon: "home",
        key: "ls/home/move",
        onClick: () =>
          ctx.ui.overlay({
            kind: "wide",
            kicker: L("Zuhause", "Home"),
            title: L("Umziehen", "Move"),
            dismiss: true,
            render: (body) => body.append(h("div", { class: "ls-homes" }, v.homes.filter((x) => x.id !== home.id).map((x) => homeCard(v, x)))),
          }),
      });
      // the state line: what the home does for you right now
      setHead({
        sub: lift.length ? t(L("Gerade hilft es dir: {list}.", "Helping you right now: {list}."), { list: lift.join(" · ") }) : t(L("Gerade brauchst du keine Hilfe davon.", "You do not need its help right now.")),
        action: move,
      });
      out.push(
        h(
          "div",
          { class: "ls-house" },
          homeArt(home.id, litOf(home)),
          h(
            "div",
            { class: "ls-house-info" },
            h("h2", null, t(def.name)),
            h("p", { class: "ls-note" }, t(def.text)),
            h("div", { class: "ls-kvs" }, facts),
            home.missed ? h("p", { class: "ls-warn" }, t(L("{n} Woche(n) nicht bezahlt. Nach vier Wochen ist das Zuhause weg.", "{n} week(s) unpaid. After four weeks the home is gone."), { n: home.missed })) : null,
            h("div", { class: "ls-actions" }, buttons)
          )
        )
      );
      out.push(h("div", { class: "ls-sec" }, t(L("Räume", "Rooms"))));
      out.push(h("div", { class: "ls-rooms" }, Object.keys(ROOMS).map((key) => roomCard(v, home, key))));
      out.push(foot);
      return h("div", { class: "ls-root" }, out);
    }
    // no home yet: the state in the head, then the homes to choose from
    setHead({ sub: L("Noch kein eigenes Zuhause: miete für den Anfang oder spare auf ein Haus.", "No home of your own yet: rent to start with, or save up for a house.") });
    out.push(h("div", { class: "ls-homes" }, v.homes.map((x) => homeCard(v, x))));
    out.push(foot);
    return h("div", { class: "ls-root" }, out);
  }

  function roomCard(v, home, key) {
    const info = ROOMS[key];
    const r = home.rooms.find((x) => x.key === key);
    if (!r) {
      const where = v.homes.filter((x) => x.rooms.includes(key)).map((x) => t(HOMES[x.id].name));
      return h(
        "div",
        { class: "ls-room off" },
        h("div", { class: "ls-room-h" }, pic(`room-${key}`, "thumb", "dim") || (ctx.icon ? ctx.icon(info.icon, 18) : null), h("b", null, t(info.name))),
        h("p", { class: "ls-note" }, t(L("Kein Platz dafür. Gibt es in: {list}.", "No room for it. Available in: {list}."), { list: where.join(", ") }))
      );
    }
    return h(
      "div",
      { class: `ls-room ${r.level ? "" : "empty"}` },
      h("div", { class: "ls-room-h" }, pic(`room-${key}`, "thumb", r.level ? "" : "dim") || (ctx.icon ? ctx.icon(info.icon, 18) : null), h("b", null, t(info.name)), pips(r.level, r.max)),
      h("p", { class: "ls-room-x" }, roomLine(key, r.level, v.roomFx)),
      r.cost != null
        ? btn(`ls/room/${key}`, r.level ? t(L("Ausbauen: {money}", "Upgrade: {money}"), { money: money(r.cost) }) : t(L("Einrichten: {money}", "Furnish: {money}"), { money: money(r.cost) }), () => askRoom(v, key, r))
        : h("span", { class: "rlc-chip warn" }, t(L("Voll ausgebaut", "Fully upgraded")))
    );
  }

  function homeCard(v, x) {
    const def = HOMES[x.id];
    const cur = v.home && v.home.id === x.id;
    // a page of offers: quiet pills, no gold per card (DESIGN.md: one gold button per page at most)
    const buy = btn(`ls/homes/${x.id}/buy`, t(L("Kaufen", "Buy")), () => askTake(v, x, "own"));
    const rent = btn(`ls/homes/${x.id}/rent`, t(L("Mieten", "Rent")), () => askTake(v, x, "rent"));
    const share = Math.min(1, v.worth.cash / Math.max(1, x.price));
    return h(
      "div",
      { class: `ls-hcard ${cur ? "cur" : ""}` },
      homeArt(x.id, cur ? litOf(v.home) : 0),
      h("div", { class: "ls-hcard-h" }, h("b", null, t(def.name)), cur ? h("span", { class: "rlc-chip gold" }, t(L("Dein Zuhause", "Your home"))) : null),
      h("p", { class: "ls-note" }, t(def.text)),
      h(
        "div",
        { class: "ls-kvs" },
        kv(t(L("Kaufpreis", "Price")), money(x.price)),
        kv(t(L("Miete pro Woche", "Rent a week")), money(x.rent)),
        kv(t(L("Räume", "Rooms")), t(L("{n}, bis Stufe {max}", "{n}, up to level {max}"), { n: x.rooms.length, max: x.max }))
      ),
      !x.canBuy && !cur ? h("div", { class: "ls-goal" }, h("div", { class: "rlc-progress" }, h("i", { style: { width: Math.max(2, share * 100) + "%" } })), h("small", null, t(L("{n} % des Kaufpreises auf dem Konto", "{n}% of the price in the bank"), { n: Math.floor(share * 100) }))) : null,
      cur && v.home.mode === "own" ? null : h("div", { class: "ls-actions" }, cur && v.home.mode === "rent" ? [buy] : [buy, rent])
    );
  }

  async function askTake(v, x, mode) {
    const def = HOMES[x.id];
    if (mode === "own" ? !x.canBuy : !x.canRent) {
      ctx.ui.toast(
        mode === "own"
          ? t(L("Dafür reicht dein Geld nicht ({money}).", "You cannot afford it ({money})."), { money: money(x.price) })
          : t(L("Zum Mieten brauchst du vier Wochenmieten auf dem Konto ({money}).", "Renting needs four weeks of rent in the bank ({money})."), { money: money(x.rent * 4) }),
        "error"
      );
      return;
    }
    const lines = [];
    if (mode === "own") {
      lines.push(t(L("Kaufpreis: {money}. Unterhalt rund {up} pro Woche.", "Price: {money}. Upkeep about {up} a week."), { money: money(x.price), up: money(x.upkeep) }));
    } else {
      lines.push(t(L("Miete: {money} pro Woche, die erste Woche sofort.", "Rent: {money} a week, the first week now."), { money: money(x.rent) }));
    }
    if (v.home && v.home.id !== x.id) {
      lines.push(
        v.home.mode === "own"
          ? t(L("Deine {home} wird verkauft, Räume und Möbel inklusive: {money}.", "Your {home} is sold, rooms and furniture included: {money}."), { home: t(HOMES[v.home.id].name), money: money(v.home.leave) })
          : t(L("Du ziehst aus der {home} aus und verkaufst die Möbel: {money}.", "You move out of the {home} and sell the furniture: {money}."), { home: t(HOMES[v.home.id].name), money: money(v.home.leave) })
      );
    }
    if (v.home && v.home.id === x.id) lines.push(t(L("Deine Räume bleiben, wie sie sind.", "Your rooms stay as they are.")));
    const pick = await confirm({
      kicker: L("Zuhause", "Home"),
      title: mode === "own" ? t(L("{home} kaufen?", "Buy the {home}?"), { home: t(def.name) }) : t(L("{home} mieten?", "Rent the {home}?"), { home: t(def.name) }),
      text: lines.join("\n"),
      options: yesNo(mode === "own" ? t(L("Kaufen für {money}", "Buy for {money}"), { money: money(x.price) }) : t(L("Mieten für {money} pro Woche", "Rent for {money} a week"), { money: money(x.rent) })),
    });
    if (pick !== "yes") return;
    run("home.take", { id: x.id, mode }, () => (mode === "own" ? t(L("Willkommen zuhause: {home} gekauft.", "Welcome home: {home} bought."), { home: t(def.name) }) : t(L("{home} gemietet.", "{home} rented."), { home: t(def.name) })));
  }

  async function askLeave(home) {
    const own = home.mode === "own";
    const pick = await confirm({
      kicker: L("Zuhause", "Home"),
      title: own ? t(L("{home} verkaufen?", "Sell the {home}?"), { home: t(HOMES[home.id].name) }) : t(L("Aus der {home} ausziehen?", "Move out of the {home}?"), { home: t(HOMES[home.id].name) }),
      text: own
        ? t(L("Du erhältst {money} (Marktwert ohne 3 % Gebühren, dazu 40 % der Räume). Danach hast du kein Zuhause mehr.", "You get {money} (market value less 3% fees, plus 40% of the rooms). After that you have no home."), { money: money(home.leave) })
        : t(L("Die Möbel bringen {money}. Danach hast du kein Zuhause mehr.", "The furniture brings {money}. After that you have no home."), { money: money(home.leave) }),
      options: [
        { label: own ? L("Verkaufen", "Sell") : L("Ausziehen", "Move out"), value: "yes", kind: "danger" },
        { label: L("Abbrechen", "Cancel"), value: null },
      ],
    });
    if (pick !== "yes") return;
    run("home.leave", {}, (r) => t(L("Erledigt: {money} erhalten.", "Done: {money} received."), { money: money(r.back) }));
  }

  async function askRoom(v, key, r) {
    const pick = await confirm({
      kicker: L("Zuhause", "Home"),
      title: t(L("{room}: Stufe {n}", "{room}: level {n}"), { room: t(ROOMS[key].name), n: r.level + 1 }),
      text: [roomLine(key, r.level + 1, v.roomFx), t(L("Kosten: {money}. Räume kosten auch etwas Unterhalt.", "Cost: {money}. Rooms also cost a little upkeep."), { money: money(r.cost) })].join("\n"),
      options: yesNo(t(L("Ausbauen für {money}", "Upgrade for {money}"), { money: money(r.cost) })),
    });
    if (pick !== "yes") return;
    run("room.up", { room: key }, (x) => t(L("{room} ist jetzt auf Stufe {n}.", "{room} is now level {n}."), { room: t(ROOMS[key].name), n: x.level }));
  }

  // ------------------------------------------------------------------ Investitionen

  function investPage(v) {
    const held = v.products.filter((p) => p.held);
    const value = held.reduce((a, p) => a + p.held.value, 0);
    const gain = held.reduce((a, p) => a + p.held.gain, 0);
    const estate = v.products.find((p) => p.key === "estate");
    const flats = estate && estate.held ? estate.held.units : 0;
    // the totals as the head's state line (the money in the bank is in the top bar: not again here)
    if (held.length) {
      const parts = [t(L("Angelegt: {money}", "Invested: {money}"), { money: money(value) }), t(L("Gewinn / Verlust: {money}", "Gain / loss: {money}"), { money: signedMoney(gain) })];
      if (flats) parts.push(t(L("Mieten: {money} pro Woche", "Rent: {money} a week"), { money: money(flats * estate.rent) }));
      setHead({ sub: parts.join(" · ") });
    } else {
      setHead({ sub: L("Noch nichts angelegt: sicher sparen, breit streuen, auf ein Startup setzen oder Wohnungen vermieten.", "Nothing invested yet: save safely, spread wide, back a startup or let flats.") });
    }
    return h(
      "div",
      { class: "ls-root" },
      h("div", { class: "ls-products" }, v.products.map((p) => productCard(v, p))),
      !v.settings.events ? h("p", { class: "ls-note" }, t(L("Kurssprünge und Crashs sind in den Einstellungen ausgeschaltet.", "Price jumps and crashes are switched off in the settings."))) : null
    );
  }

  function productCard(v, p) {
    const info = PRODUCTS[p.key];
    const estate = p.key === "estate";
    const lines = [
      kv(t(L("Diese Woche", "This week")), pct(p.week), upDown(p.week)),
      kv(t(L("Seit Beginn der Aufzeichnung", "Since records began")), pct(p.year), upDown(p.year)),
    ];
    if (estate) lines.push(kv(t(L("Eine Wohnung", "One flat")), money(p.unit)), kv(t(L("Miete pro Wohnung und Woche", "Rent per flat a week")), money(p.rent)));
    else if (p.fee) lines.push(kv(t(L("Kaufgebühr", "Buying fee")), pct(p.fee).replace("+", "")));
    // your holding: one row with a gold line on the left, or one faint line (no box in the card)
    const mine = p.held
      ? h(
          "div",
          { class: "ls-held" },
          h("span", null, estate ? t(L("Du besitzt {n} Wohnung(en)", "You own {n} flat(s)"), { n: p.held.units }) : t(L("Dein Anteil", "Your holding"))),
          h("b", { class: "num" }, money(p.held.value)),
          h("span", { class: `num ${upDown(p.held.gain)}` }, signedMoney(p.held.gain))
        )
      : h("p", { class: "ls-note ls-held-none" }, t(L("Noch nichts angelegt.", "Nothing invested yet.")));
    const buttons = [
      btn(`ls/inv/${p.key}/buy`, estate ? t(L("Wohnung kaufen: {money}", "Buy a flat: {money}"), { money: money(p.unitBuy) }) : t(L("Kaufen", "Buy")), () => askBuy(v, p)),
      p.held ? btn(`ls/inv/${p.key}/sell`, estate ? t(L("Wohnung verkaufen", "Sell a flat")) : t(L("Verkaufen", "Sell")), () => askSell(p)) : null,
    ];
    return h(
      "div",
      { class: "ls-product" },
      h("div", { class: "ls-product-h" }, pic(`invest-${p.key}`, "thumb"), h("b", null, t(info.name)), risk(p.risk)),
      h("p", { class: "ls-note" }, t(info.text)),
      lineChart(p.hist, 56),
      h("div", { class: "ls-kvs" }, lines),
      mine,
      h("div", { class: "ls-actions" }, buttons)
    );
  }

  async function askBuy(v, p) {
    const name = t(PRODUCTS[p.key].name);
    if (p.key === "estate") {
      const pick = await confirm({
        kicker: L("Investitionen", "Investments"),
        title: t(L("Eine Anlagewohnung kaufen?", "Buy an investment flat?")),
        text: t(L("Preis mit Nebenkosten: {money}. Sie bringt rund {rent} Miete pro Woche. Beim Verkauf gehen 3 % ab.", "Price with fees: {money}. It brings about {rent} rent a week. Selling costs 3%."), { money: money(p.unitBuy), rent: money(p.rent) }),
        options: yesNo(t(L("Kaufen für {money}", "Buy for {money}"), { money: money(p.unitBuy) })),
      });
      if (pick === "yes") run("invest.buy", { key: p.key }, () => t(L("Anlagewohnung gekauft.", "Investment flat bought.")));
      return;
    }
    if (!p.options.length) {
      ctx.ui.toast(t(L("Dafür reicht dein Geld nicht (mindestens {money}).", "You cannot afford it (at least {money})."), { money: money(p.min) }), "error");
      return;
    }
    const amount = await confirm({
      kicker: L("Investitionen", "Investments"),
      title: t(L("Wie viel in {name}?", "How much into {name}?"), { name }),
      text: [t(PRODUCTS[p.key].text), p.fee ? t(L("Kaufgebühr: {fee}.", "Buying fee: {fee}."), { fee: pct(p.fee).replace("+", "") }) : null, t(L("Auf dem Konto: {money}.", "In the bank: {money}."), { money: money(v.worth.cash) })].filter(Boolean).join("\n"),
      options: p.options
        .map((a) => ({ label: money(a), value: a, hint: Math.round((a / Math.max(1, v.worth.cash)) * 100) + (lang() === "de" ? " % deines Geldes" : "% of your money") }))
        .concat([{ label: L("Abbrechen", "Cancel"), value: null }]),
    });
    if (!amount) return;
    run("invest.buy", { key: p.key, amount }, () => t(L("{money} in {name} angelegt.", "{money} invested in {name}."), { money: money(amount), name }));
  }

  async function askSell(p) {
    const name = t(PRODUCTS[p.key].name);
    if (p.key === "estate") {
      const pick = await confirm({
        kicker: L("Investitionen", "Investments"),
        title: t(L("Eine Anlagewohnung verkaufen?", "Sell an investment flat?")),
        text: t(L("Du erhältst {money} (Marktwert ohne 3 %).", "You get {money} (market value less 3%)."), { money: money(p.unitSell) }),
        options: yesNo(t(L("Verkaufen für {money}", "Sell for {money}"), { money: money(p.unitSell) })),
      });
      if (pick === "yes") run("invest.sell", { key: p.key }, (r) => t(L("Verkauft: {money}.", "Sold: {money}."), { money: money(r.back) }));
      return;
    }
    const share = await confirm({
      kicker: L("Investitionen", "Investments"),
      title: t(L("{name} verkaufen", "Sell {name}"), { name }),
      text: t(L("Wert jetzt: {money}, Gewinn/Verlust {gain}.", "Worth now: {money}, gain/loss {gain}."), { money: money(p.held.value), gain: signedMoney(p.held.gain) }),
      options: [
        { label: L("Ein Viertel", "A quarter"), hint: money(p.held.value * 0.25), value: 0.25 },
        { label: L("Die Hälfte", "Half"), hint: money(p.held.value * 0.5), value: 0.5 },
        { label: L("Alles", "Everything"), hint: money(p.held.value), value: 1, kind: "primary" },
        { label: L("Abbrechen", "Cancel"), value: null },
      ],
    });
    if (!share) return;
    run("invest.sell", { key: p.key, share }, (r) => t(L("Verkauft: {money}.", "Sold: {money}."), { money: money(r.back) }));
  }

  // ------------------------------------------------------------------ Wetten

  const oddsText = (o) => dec(o, 2);

  function betsPage(v) {
    const b = v.bets;
    if (!b.on) {
      setHead({});
      return h("div", { class: "ls-root" }, h("p", { class: "ls-intro" }, t(ERRORS.off)));
    }
    // the head: the responsibility line; the page: two even columns, the series and your bets in one card on the
    // left, the limits on the right (an empty part is one line, never a half-empty page)
    setHead({ sub: L("Wetten ist Unterhaltung, kein Einkommen. Setz nur, was du verlieren kannst.", "Betting is entertainment, not income. Only stake what you can lose.") });
    const rows = b.fixtures.map((f) => fixtureRow(v, f));
    const list = h(
      "div",
      { class: "ls-panel ls-betlist" },
      h("div", { class: "ls-panel-h" }, t(L("Offene Serien", "Open series"))),
      rows.length ? h("div", { class: "ls-fixtures" }, rows) : h("p", { class: "ls-note" }, t(L("Gerade ist keine Serie angesetzt. Neue kommen, sobald die nächsten Runden ausgelost sind.", "No series scheduled right now. New ones come once the next rounds are drawn."))),
      h("div", { class: "ls-sec" }, t(L("Deine Wetten", "Your bets"))),
      b.open.length || b.done.length
        ? h("div", { class: "ls-bets" }, b.open.map((x) => betRow(x)), b.done.map((x) => betRow(x)))
        : h("p", { class: "ls-note" }, t(L("Noch keine Wetten.", "No bets yet.")))
    );
    const used = b.limit ? Math.min(1, b.used / b.limit) : 0;
    const net = b.season.won - b.season.staked;
    const care = panel(
      h("span", { class: "ls-panel-t" }, pic("bets", "thumb"), t(L("Verantwortung", "Play responsibly"))),
      h("div", { class: "ls-limit" }, h("div", { class: "ls-kv" }, h("span", null, t(L("Wochenlimit", "Weekly limit"))), h("b", { class: "num" }, `${money(b.used)} / ${money(b.limit)}`)), h("div", { class: "rlc-progress" }, h("i", { style: { width: Math.max(2, used * 100) + "%" } }))),
      h(
        "div",
        { class: "ls-kvs" },
        kv(t(L("Einsätze diese Saison", "Staked this season")), money(b.season.staked)),
        kv(t(L("Auszahlungen", "Paid out")), money(b.season.won)),
        kv(t(L("Bilanz", "Balance")), signedMoney(net), upDown(net))
      ),
      b.streak <= -3 ? h("p", { class: "ls-warn" }, t(L("{n} Wetten in Folge verloren. Eine Pause tut gut.", "{n} bets lost in a row. A break does you good."), { n: -b.streak })) : null,
      b.paused
        ? h("p", { class: "ls-warn" }, t(L("Wettpause bis {date}.", "Betting break until {date}."), { date: day(b.paused) }))
        : h(
            "div",
            { class: "ls-actions" },
            btn("ls/bets/pause7", t(L("7 Tage Pause", "7 days' break")), () => askPause(7)),
            btn("ls/bets/pause30", t(L("30 Tage Pause", "30 days' break")), () => askPause(30))
          )
    );
    return h("div", { class: "ls-root" }, h("div", { class: "ls-betcols" }, list, care));
  }

  function fixtureRow(v, f) {
    const head = h("div", { class: "ls-fx-meta" }, h("span", null, day(f.date)), h("span", null, [f.ev, `Bo${f.bestOf}`].filter(Boolean).join(" · ")));
    if (f.own) {
      return h(
        "div",
        { class: "ls-fx own" },
        head,
        h("div", { class: "ls-fx-teams" }, h("b", null, f.home.name), h("span", null, "vs"), h("b", null, f.away.name)),
        h(
          "button",
          { class: "ls-fx-lock", "data-focus-key": `ls/fx/${f.id}/own`, onclick: () => ctx.ui.toast(t(ERRORS["own-team"]), "error") },
          t(L("Dein Team: keine Wetten. Das wäre Spielmanipulation.", "Your team: no bets. That would be match fixing."))
        )
      );
    }
    const pick = (side) => {
      const team = f[side];
      const chosen = f.mine && f.mine.pick === side;
      return h(
        "button",
        { class: `ls-odd ${chosen ? "ls-mine" : ""}`, "data-focus-key": `ls/fx/${f.id}/${side}`, onclick: () => askBet(v, f, side) },
        h("span", null, team.abbrev || team.name),
        h("b", { class: "num" }, oddsText(f.odds[side]))
      );
    };
    return h(
      "div",
      { class: "ls-fx" },
      head,
      h("div", { class: "ls-fx-teams" }, h("b", null, f.home.name), h("span", null, "vs"), h("b", null, f.away.name)),
      h("div", { class: "ls-fx-odds" }, pick("home"), pick("away")),
      f.mine ? h("span", { class: "rlc-chip warn" }, t(L("Dein Tipp: {money} zu {odds}", "Your bet: {money} at {odds}"), { money: money(f.mine.stake), odds: oddsText(f.mine.odds) })) : null
    );
  }

  function betRow(x) {
    const st = {
      open: { chip: "", text: L("Offen", "Open") },
      won: { chip: "ok", text: L("Gewonnen", "Won") },
      lost: { chip: "bad", text: L("Verloren", "Lost") },
      void: { chip: "", text: L("Erstattet", "Refunded") },
    }[x.status] || { chip: "", text: L("?", "?") };
    const team = x.pick === "home" ? x.hn : x.an;
    const result = x.status === "won" ? "+" + money(x.payout) : x.status === "lost" ? "−" + money(x.stake) : x.status === "void" ? money(x.stake) : t(L("bis {money}", "up to {money}"), { money: money(Math.round(x.stake * x.odds)) });
    return h(
      "div",
      { class: "ls-bet" },
      h("div", { class: "ls-bet-main" }, h("b", null, team), h("small", null, `${x.hn} – ${x.an}${x.score ? " · " + x.score : ""} · ${money(x.stake)} @ ${oddsText(x.odds)}`)),
      h("div", { class: "ls-bet-r" }, h("span", { class: `rlc-chip ${st.chip}` }, t(st.text)), h("b", { class: `num ${x.status === "won" ? "ls-up" : ""}` }, result))
    );
  }

  async function askBet(v, f, side) {
    const b = v.bets;
    if (b.paused) {
      ctx.ui.toast(t(L("Wettpause bis {date}.", "Betting break until {date}."), { date: day(b.paused) }), "error");
      return;
    }
    if (f.mine) {
      ctx.ui.toast(t(ERRORS.twice), "error");
      return;
    }
    if (!b.stakes.length) {
      ctx.ui.toast(t(b.left <= 0 ? ERRORS.limit : ERRORS.money), "error");
      return;
    }
    const odds = f.odds[side];
    const team = f[side].name;
    const stake = await confirm({
      kicker: L("Wetten", "Betting"),
      title: t(L("{team} gewinnt?", "{team} to win?"), { team }),
      text: t(L("{home} gegen {away}, Quote {odds}. Noch {left} in deinem Wochenlimit.", "{home} against {away}, odds {odds}. {left} left in your weekly limit."), { home: f.home.name, away: f.away.name, odds: oddsText(odds), left: money(b.left) }),
      options: b.stakes
        .map((s) => ({ label: money(s), value: s, hint: t(L("Möglicher Gewinn: {money}", "Possible return: {money}"), { money: money(Math.round(s * odds)) }) }))
        .concat([{ label: L("Abbrechen", "Cancel"), value: null }]),
    });
    if (!stake) return;
    run("bet", { fixture: f.id, pick: side, stake }, () => t(L("Wette platziert: {money} auf {team}.", "Bet placed: {money} on {team}."), { money: money(stake), team }));
  }

  async function askPause(days) {
    const pick = await confirm({
      kicker: L("Wetten", "Betting"),
      title: t(L("{n} Tage keine Wetten?", "No bets for {n} days?"), { n: days }),
      text: t(L("Die Pause lässt sich nicht vorzeitig beenden. Offene Wetten werden normal ausbezahlt.", "The break cannot be ended early. Open bets are paid out as usual.")),
      options: yesNo(t(L("Pause einlegen", "Take a break"))),
    });
    if (pick === "yes") run("bet.pause", { days }, (r) => t(L("Wettpause bis {date}.", "Betting break until {date}."), { date: day(r.until) }));
  }

  // ------------------------------------------------------------------ Luxus

  function luxPage(v) {
    const x = v.lux;
    const thing = (kind, list, words, owned) =>
      h(
        "div",
        { class: "ls-things" },
        list.map((it) => {
          const mine = owned === it.id;
          const first = !x.had.includes(it.id);
          return h(
            "div",
            { class: `ls-thing ${mine ? "cur" : ""}` },
            pic(`${kind}-${it.id}`, "stage", kind === "car" ? "wide" : ""),
            h("div", { class: "ls-thing-h" }, h("b", null, t(words[it.id].name)), mine ? h("span", { class: "rlc-chip gold" }, t(L("Deins", "Yours"))) : null),
            h("p", { class: "ls-note" }, t(words[it.id].text)),
            h(
              "div",
              { class: "ls-kvs" },
              kv(t(L("Preis", "Price")), money(it.price)),
              kv(t(L("Wiederverkauf", "Resale")), money(it.resale)),
              it.upkeep && v.settings.upkeep ? kv(t(L("Versicherung pro Woche", "Insurance a week")), money(it.upkeep)) : null
            ),
            h("p", { class: "ls-room-x" }, first ? t(L("Beim ersten Kauf: die Fans bemerken es, und ein kleiner Schub, wenn dein Kopf unten ist.", "On the first purchase: the fans notice, and a small lift if your head is down.")) : t(L("Schon einmal gehabt: kein Effekt mehr.", "Had one before: no effect any more."))),
            h(
              "div",
              { class: "ls-actions" },
              mine
                ? btn(`ls/lux/${kind}/sell`, t(L("Verkaufen: {money}", "Sell: {money}"), { money: money(it.resale) }), () => askSellThing(kind, it, words))
                : btn(`ls/lux/${kind}/${it.id}`, t(L("Kaufen", "Buy")), () => askThing(v, kind, it, words, list))
            )
          );
        })
      );
    const trips = h(
      "div",
      { class: "ls-things" },
      x.trips.map((tr) => {
        const fx = [t(L("Belastung −{n}", "Load −{n}"), { n: -tr.fatigue })];
        if (tr.mind) fx.push(t(L("Kopf bis +{n}", "Head up to +{n}"), { n: tr.mind }));
        if (tr.fitness) fx.push(t(L("Körper bis +{n}", "Body up to +{n}"), { n: tr.fitness }));
        const state = tr.left > 0 ? t(L("Wieder in {n} Tag(en)", "Again in {n} day(s)"), { n: tr.left }) : tr.match ? t(L("Dein Team spielt in diesen Tagen", "Your team plays in those days")) : null;
        return h(
          "div",
          { class: "ls-thing" },
          pic(`trip-${tr.id}`, "stage"),
          h("div", { class: "ls-thing-h" }, h("b", null, t(TRIPS[tr.id].name)), h("span", { class: "rlc-chip" }, t(L("{n} Tage", "{n} days"), { n: tr.days }))),
          h("div", { class: "ls-kvs" }, kv(t(L("Preis", "Price")), money(tr.price))),
          h("p", { class: "ls-room-x" }, fx.join(" · ")),
          state ? h("p", { class: "ls-note" }, state) : null,
          h("div", { class: "ls-actions" }, btn(`ls/trip/${tr.id}`, t(L("Buchen", "Book")), () => askTrip(tr)))
        );
      })
    );
    const giftPic = pic("donation", "stage", "ls-gift-pic");
    const gifts = panel(
      t(L("Spenden", "Donations")),
      giftPic,
      h("p", { class: "ls-note" }, t(L("Für Schulen und Vereine, die Jugendlichen den Einstieg ins Esports ermöglichen. Die Fans mögen das; die Wirkung zählt einmal in 30 Tagen.", "For schools and clubs that help young players get into esports. The fans like it; the effect counts once in 30 days."))),
      h(
        "div",
        { class: "ls-actions" },
        x.donations.map((g) => btn(`ls/gift/${g.index}`, money(g.amount), () => askGift(g)))
      ),
      h("div", { class: "ls-kvs" }, kv(t(L("Bisher gespendet", "Donated so far")), money(x.donated)), x.giftLeft ? kv(t(L("Nächste Wirkung in", "Next effect in")), t(L("{n} Tag(en)", "{n} day(s)"), { n: x.giftLeft })) : null)
    );
    if (giftPic) gifts.classList.add("ls-gifts");
    // one category at a time behind a switch (DESIGN.md), not four blocks under each other
    const CATS = [
      ["car", L("Auto", "Car"), () => thing("car", x.cars, CARS, x.car)],
      ["watch", L("Uhr", "Watch"), () => thing("watch", x.watches, WATCHES, x.watch)],
      ["trips", L("Reisen", "Trips"), () => trips],
      ["gifts", L("Gutes tun", "Do some good"), () => gifts],
    ];
    if (!CATS.some(([k]) => k === luxCat)) luxCat = "car";
    // the head: the one line, the category switch in the middle (the Ranked switch, kit.pills)
    setHead({
      sub: L("Schöne Dinge, ein kleines Extra. Kaufen macht dich nicht besser, aber es fängt dich auf, wenn es mal nicht läuft.", "Nice things, a small extra. Buying does not make you better, but it cushions you when things go wrong."),
      center: ctx.ui.kit.pills({
        items: CATS.map(([id, title]) => ({ id, title })),
        value: luxCat,
        key: "ls/lux/cat",
        className: "ls-headpills",
        onSelect: (k) => {
          if (k === luxCat) return;
          luxCat = k;
          draw();
        },
      }),
    });
    return h("div", { class: "ls-root" }, CATS.find(([k]) => k === luxCat)[2]());
  }

  async function askThing(v, kind, it, words, list) {
    const owned = kind === "car" ? v.lux.car : v.lux.watch;
    const old = owned ? list.find((x) => x.id === owned) : null;
    const lines = [t(L("Preis: {money}.", "Price: {money}."), { money: money(it.price) })];
    if (old) lines.push(t(L("Dein {old} wird für {money} verkauft.", "Your {old} is sold for {money}."), { old: t(words[old.id].name), money: money(old.resale) }));
    const pick = await confirm({ kicker: L("Luxus", "Luxury"), title: t(words[it.id].name), text: lines.join("\n"), options: yesNo(t(L("Kaufen für {money}", "Buy for {money}"), { money: money(it.price) })) });
    if (pick !== "yes") return;
    run("lux.buy", { kind, id: it.id }, () => t(L("Gekauft: {name}.", "Bought: {name}."), { name: t(words[it.id].name) }));
  }
  async function askSellThing(kind, it, words) {
    const pick = await confirm({
      kicker: L("Luxus", "Luxury"),
      title: t(L("{name} verkaufen?", "Sell the {name}?"), { name: t(words[it.id].name) }),
      text: t(L("Du erhältst {money}.", "You get {money}."), { money: money(it.resale) }),
      options: yesNo(t(L("Verkaufen", "Sell"))),
    });
    if (pick === "yes") run("lux.sell", { kind }, (r) => t(L("Verkauft: {money}.", "Sold: {money}."), { money: money(r.back) }));
  }
  async function askTrip(tr) {
    if (tr.left > 0) return ctx.ui.toast(t(L("Wieder möglich in {n} Tag(en).", "Possible again in {n} day(s)."), { n: tr.left }), "error");
    if (tr.match) return ctx.ui.toast(t(ERRORS.match), "error");
    const pick = await confirm({
      kicker: L("Reisen", "Trips"),
      title: t(TRIPS[tr.id].name),
      text: t(L("{n} Tage weg, ohne Spiel deines Teams. Kosten: {money}.", "{n} days away, with no match of your team. Cost: {money}."), { n: tr.days, money: money(tr.price) }),
      options: yesNo(t(L("Buchen für {money}", "Book for {money}"), { money: money(tr.price) })),
    });
    if (pick === "yes") run("trip", { id: tr.id }, () => t(L("Gute Reise!", "Have a good trip!")));
  }
  const PRS = {
    local: { name: L("Lokale Presse", "Local press"), text: L("Interviews und Autogramme in deiner Stadt", "Interviews and autographs in your town") },
    media: { name: L("Social-Media-Kampagne", "Social media campaign"), text: L("Clips von dir auf allen Kanälen", "Clips of you on every channel") },
    stars: { name: L("Grosse Bühne", "The big stage"), text: L("Dokumentation, Talkshow und Plakate", "A documentary, a talk show and posters") },
  };
  async function askPr(x, v) {
    if (v.on || v.rest) return ctx.ui.toast(t(L("Wieder möglich in {n} Tag(en).", "Possible again in {n} day(s)."), { n: v.on ? v.on.left : v.rest }), "error");
    const pick = await confirm({
      kicker: L("PR-Kampagne", "PR campaign"),
      title: t(PRS[x.id].name),
      text: t(L("{n} Tage lang, etwa {f} neue Follower. Kosten: {money}.", "For {n} days, about {f} new followers. Cost: {money}."), { n: x.days, f: x.gain.toLocaleString(ctx.i18n.locale()), money: money(x.price) }),
      options: yesNo(t(L("Buchen für {money}", "Book for {money}"), { money: money(x.price) })),
    });
    if (pick === "yes") run("pr", { id: x.id }, () => t(L("Die Kampagne läuft.", "The campaign is on.")));
  }
  async function askGift(g) {
    const pick = await confirm({
      kicker: L("Spenden", "Donations"),
      title: t(L("{money} spenden?", "Donate {money}?"), { money: money(g.amount) }),
      text: t(L("Das Geld geht an den Esports-Nachwuchs.", "The money goes to grassroots esports.")),
      options: yesNo(t(L("Spenden", "Donate"))),
    });
    if (pick === "yes") run("donate", { index: g.index }, (r) => (r.effect ? t(L("Danke! Die Fans haben es bemerkt.", "Thank you! The fans noticed.")) : t(L("Danke für die Spende.", "Thank you for the donation."))));
  }

  // ------------------------------------------------------------------ section, tabs, home card

  const PAGES = {
    "lifestyle.overview": overviewPage,
    "lifestyle.home": homePage,
    "lifestyle.invest": investPage,
    "lifestyle.bets": betsPage,
    "lifestyle.lux": luxPage,
  };

  ctx.ui.addSection({ id: SECTION, title: L("Vermögen", "Wealth"), icon: "coin", order: 15, visible: shown });
  const TABS = [
    ["lifestyle.overview", L("Übersicht", "Overview"), 0],
    ["lifestyle.home", L("Zuhause", "Home"), 10],
    ["lifestyle.invest", L("Investitionen", "Investments"), 20],
    ["lifestyle.bets", L("Wetten", "Betting"), 30],
    ["lifestyle.lux", L("Luxus", "Luxury"), 40],
  ];
  for (const [id, title, order] of TABS) {
    ctx.ui.addTab({
      id,
      section: SECTION,
      title,
      order,
      visible: () => shown() && (id !== "lifestyle.bets" || compact().betting !== false),
      badge: id === "lifestyle.bets" ? () => (compact() && compact().open) || 0 : undefined,
      render(el, api) {
        host = { el, id, api };
        draw();
        load();
        return () => {
          if (host && host.el === el) host = null;
        };
      },
    });
  }

  ctx.ui.addHomeCard({
    id: "lifestyle.card",
    order: 30,
    title: L("Vermögen", "Net worth"),
    icon: "coin",
    visible: shown,
    render(el) {
      const c = compact();
      if (!c) return;
      el.append(
        h(
          "div",
          { class: "ls-hc" },
          h(
            "div",
            { class: "ls-hc-top" },
            h("b", { class: "num" }, money(c.net)),
            h("span", { class: `num ${upDown(c.change)}` }, t(L("{n} diese Woche", "{n} this week"), { n: signedMoney(c.change) })),
            c.home ? pic(`home-${c.home.id}`, "thumb", "ls-hc-pic") : null
          ),
          h(
            "div",
            { class: "ls-kvs" },
            // the money in the bank is in the top bar on every page: not again here
            kv(t(L("Zuhause", "Home")), c.home ? t(HOMES[c.home.id].name) + (c.home.mode === "rent" ? " · " + t(L("Miete", "rented")) : "") : t(L("Noch keins", "None yet"))),
            c.salary ? kv(t(L("Nächster Lohn, {date}", "Next salary, {date}"), { date: day(c.salary.date) }), "+" + money(c.salary.amount), "ls-up") : null
          ),
          h("button", { class: "rlc-btn small ls-hc-go", "data-focus-key": "home/lifestyle", onclick: () => ctx.ui.select("lifestyle.overview") }, t(L("Geld und Leben", "Money and life")))
        )
      );
    },
  });

  // ------------------------------------------------------------------ notifications

  const seen = new Set();
  function notify(list) {
    const fresh = (list || []).filter((a) => a && ALERTS[a.kind] && !seen.has(a.id));
    if (!fresh.length) return;
    for (const a of fresh) seen.add(a.id);
    ctx.invoke("seen", { ids: fresh.map((a) => a.id) }).catch(() => {});
    if (ctx.settings.get("notify") === false) return;
    const a = fresh[fresh.length - 1];
    const def = ALERTS[a.kind];
    ctx.ui.notify({
      kicker: L("Vermögen", "Wealth"),
      icon: ctx.icon ? ctx.icon("coin", 16) : null,
      title: def.title,
      text: def.text(a),
      kind: typeof def.kind === "function" ? def.kind(a) : def.kind || "",
      action: { label: L("Ansehen", "View"), run: () => ctx.ui.select("lifestyle." + def.page) },
    });
  }
  ctx.on("alert", (a) => {
    notify([a]);
    if (host && host.el.isConnected) load();
  });
  ctx
    .invoke("alerts")
    .then((list) => notify(list))
    .catch(() => {});

  ctx.ui.addStyle(CSS);

  // the menu inside Rocket League draws this page its own way: data, words and steps come from here
  if (typeof RLC !== "undefined") RLC.lifestyle = {
    view: async () => (V = await ctx.invoke("view")),
    HOMES, ROOMS, PRODUCTS, CARS, WATCHES, TRIPS, PRS, askPr, ERRORS, money, signedMoney, pct, pts, day, logText, roomLine, oddsText,
    askTake, askLeave, askRoom, askBuy, askSell, askBet, askPause, askThing, askSellThing, askTrip, askGift, busy: () => busy, shown,
  };
};

const CSS = `
.ls-root { display: flex; flex-direction: column; gap: 22px; padding-bottom: 8px; }
.ls-intro { color: var(--rlc-text-dim); font-size: 15px; line-height: 1.5; margin: 0; max-width: 1100px; }
.ls-note { margin: 4px 0 0; color: var(--rlc-text-faint); font-size: 13.5px; line-height: 1.45; }
.ls-warn { margin: 8px 0 0; color: var(--rlc-bad); font-size: 13.5px; }
.ls-root .ls-up { color: var(--rlc-ok); }
.ls-root .ls-down, .ls-hc .ls-down { color: var(--rlc-bad); }
.ls-hc .ls-up { color: var(--rlc-gold-2); }
/* the card (DESIGN.md §6, .rk-side) and its head */
.ls-panel { min-width: 0; padding: 22px 30px 18px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ls-panel-h { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 19px; font-weight: 700; color: var(--rlc-text); }
.ls-panel-h > .rlc-icon { color: var(--rlc-gold); }
.ls-panel-t { display: inline-flex; align-items: center; gap: 12px; }
.ls-panel-t .rlc-pic.thumb { width: 38px; height: 38px; margin: -6px 0; }
/* a section head inside a card */
.ls-sec { margin: 18px 0 2px; font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; color: var(--rlc-text-dim); }
/* the switch in the core head (kit.pills): no space under it there */
.ls-headpills.rlc-pills { margin: 0; }
/* label / value rows (.rk-kv) */
.ls-kvs { display: flex; flex-direction: column; }
.ls-kv { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; min-height: 34px; padding: 6px 0; border-top: 1px solid var(--rlc-line); font-size: 14px; color: var(--rlc-text-dim); }
.ls-kvs .ls-kv:first-child { border-top: 0; }
.ls-kv b { font-size: 15.5px; font-weight: 700; color: var(--rlc-text); text-align: right; font-variant-numeric: tabular-nums; }
.ls-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.ls-pips { display: inline-flex; gap: 4px; margin-left: auto; }
.ls-pips i { width: 9px; height: 9px; border-radius: 50%; background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.14); }
.ls-pips i.on { background: var(--rlc-gold); border-color: var(--rlc-gold); }
.ls-risk { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--rlc-text-faint); }
.ls-risk .ls-pips { margin-left: 0; }

.ls-chart { position: relative; margin: 8px 0 4px; }
.ls-chart svg { display: block; width: 100%; height: 100%; overflow: visible; }
.ls-chart .g { stroke: rgba(255,255,255,.06); stroke-width: 1; vector-effect: non-scaling-stroke; }
.ls-chart .a { fill: rgba(229,180,83,.08); stroke: none; }
.ls-chart .m { fill: none; stroke: var(--rlc-gold); stroke-width: 2.2; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.ls-chart-dot { position: absolute; left: 100%; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 50%; background: var(--rlc-gold); box-shadow: 0 0 0 3px rgba(229,180,83,.18); }
.ls-chart-empty { margin: 8px 0 6px; }

/* overview: the net worth left, history and transactions right */
.ls-over { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); gap: 24px; align-items: start; }
.ls-stack { display: flex; flex-direction: column; gap: 22px; min-width: 0; }
.ls-big { display: block; margin-top: 6px; font-size: 54px; line-height: 1.05; font-weight: 800; font-family: var(--rlc-font-num); font-variant-numeric: tabular-nums; color: var(--rlc-text); text-shadow: 0 2px 18px rgba(0,0,0,.5); }
.ls-change { display: block; margin-top: 4px; font-size: 14px; color: var(--rlc-text-dim); }
.ls-split { display: flex; height: 8px; margin: 16px 0 8px; border-radius: 6px; overflow: hidden; background: rgba(255,255,255,.06); }
.ls-split i { display: block; }
.ls-split-cash { background: var(--rlc-gold); }
.ls-split-home { background: rgba(229,180,83,.68); }
.ls-split-invest { background: rgba(229,180,83,.42); }
.ls-split-lux { background: rgba(229,180,83,.22); }
.ls-parts .ls-kv > span { display: inline-flex; align-items: center; gap: 10px; }
.ls-dot { display: block; flex: none; width: 10px; height: 10px; border-radius: 3px; }
.ls-log { display: flex; flex-direction: column; max-height: calc(100vh - 740px); min-height: 150px; overflow: auto; padding-right: 4px; }
.ls-log-row { display: grid; grid-template-columns: 64px minmax(0, 1fr) auto; align-items: center; gap: 10px; min-height: 36px; border-top: 1px solid var(--rlc-line); font-size: 14px; }
.ls-log-row:first-child { border-top: 0; }
.ls-log-d { color: var(--rlc-text-faint); }
.ls-log-w { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ls-log-row b { font-variant-numeric: tabular-nums; }

/* home */
.ls-art { width: 100%; max-width: 360px; }
.ls-art svg { display: block; width: 100%; height: auto; }
.ls-art .s { fill: rgba(255,255,255,.025); stroke: rgba(255,255,255,.34); stroke-width: 1.6; stroke-linejoin: round; }
.ls-art .s.thin { stroke-width: 1.2; fill: none; }
.ls-art .s.roof { stroke: var(--rlc-gold); stroke-width: 2; fill: rgba(229,180,83,.05); }
.ls-art .w { fill: rgba(255,255,255,.05); stroke: rgba(255,255,255,.2); stroke-width: 1; }
.ls-art .w.on { fill: rgba(242,207,131,.85); stroke: var(--rlc-gold); }
.ls-art .ground { stroke: rgba(255,255,255,.18); stroke-width: 1.4; }
.ls-art .wave { fill: none; stroke: rgba(229,180,83,.5); stroke-width: 1.4; }
.ls-house > .ls-art-pic { --rlc-pic-h: clamp(130px, 18vh, 200px); margin: -10px 0; }
.ls-hcard > .ls-art-pic { --rlc-pic-h: clamp(96px, 13vh, 150px); margin: -6px 0 0; }
.ls-thing > .rlc-pic-stage { --rlc-pic-h: clamp(100px, 14vh, 160px); margin: -6px 0 2px; }
.ls-room-h .rlc-pic.thumb { width: 40px; height: 40px; }
.ls-product-h .rlc-pic.thumb { width: 44px; height: 44px; }
.ls-gifts { display: grid; grid-template-columns: 132px minmax(0, 1fr); column-gap: 22px; align-items: start; }
.ls-gifts > .ls-panel-h, .ls-gifts > .ls-gift-pic { grid-column: 1 / -1; }
.ls-gifts > .ls-gift-pic { grid-column: 1; grid-row: 2 / span 3; --rlc-pic-h: 120px; margin: 0; }
.ls-gifts > :not(.ls-panel-h):not(.ls-gift-pic) { grid-column: 2; }
.ls-hc-pic.thumb { width: 54px; height: 54px; margin: -8px 0 -8px auto; align-self: center; }
.ls-house { display: grid; grid-template-columns: minmax(220px, 320px) minmax(0, 1fr); gap: 28px; align-items: center; padding: 20px 30px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ls-house h2 { margin: 0 0 2px; font-size: 26px; font-weight: 800; letter-spacing: -.01em; }
.ls-house-info .ls-kvs { margin-top: 10px; max-width: 560px; }
.ls-root > .ls-sec { margin: 0 0 -10px; }
.ls-rooms { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }
/* a room: a quiet tile beside the others (not inside a card) */
.ls-room { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 14px 18px; border-radius: 18px; background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.07); }
.ls-room.off { opacity: .55; }
.ls-room-h { display: flex; align-items: center; gap: 8px; }
.ls-room-h b { font-size: 15px; }
.ls-room-h .rlc-icon { color: var(--rlc-gold); }
.ls-room-x { margin: 0; flex: 1; color: var(--rlc-text-dim); font-size: 13.5px; line-height: 1.45; }
.ls-room .rlc-btn, .ls-room .rlc-chip { align-self: flex-start; }
.ls-homes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; }
.ls-hcard { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 18px 26px 18px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ls-hcard.cur { border-color: rgba(229,180,83,.45); }
.ls-hcard .ls-art { max-width: 240px; margin: 0 auto 4px; }
.ls-hcard-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ls-hcard-h b { font-size: 18px; font-weight: 700; }
.ls-hcard .ls-kvs { margin-top: 4px; }
.ls-hcard > .ls-actions { margin-top: auto; padding-top: 12px; }
.ls-goal { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
.ls-goal small { color: var(--rlc-text-faint); font-size: 12.5px; }
.ls-foot { max-width: 1100px; margin: 0; }

/* investments: four funds in one row, Buy at the foot of each */
.ls-products { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 22px; align-items: stretch; }
.ls-product { display: flex; flex-direction: column; min-width: 0; padding: 20px 24px 18px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ls-product-h { display: flex; align-items: center; gap: 10px; }
.ls-product-h b { font-size: 18px; font-weight: 700; }
.ls-product > .ls-actions { margin-top: auto; padding-top: 14px; }
/* your holding: a row with a gold line on the left, no box */
.ls-held { display: flex; align-items: baseline; gap: 12px; margin-top: 6px; padding: 8px 0 8px 12px; border-top: 1px solid var(--rlc-line); box-shadow: inset 3px 0 0 var(--rlc-gold); font-size: 14px; color: var(--rlc-text-dim); }
.ls-held b { margin-left: auto; font-size: 17px; color: var(--rlc-text); font-variant-numeric: tabular-nums; }
.ls-held-none { margin: 8px 0 0; }

/* betting: two even columns, the series and your bets left, the limits right */
.ls-betcols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; align-items: start; }
.ls-betlist { display: flex; flex-direction: column; max-height: calc(100vh - 430px); min-height: 0; }
.ls-betlist > .ls-panel-h, .ls-betlist > .ls-sec, .ls-betlist > .ls-note { flex: none; }
.ls-fixtures, .ls-bets { flex: 0 1 auto; min-height: 96px; overflow: auto; padding-right: 4px; }
.ls-fx { display: grid; grid-template-columns: 110px minmax(0, 1fr) auto; grid-template-areas: "meta teams odds" "meta mine mine"; align-items: center; gap: 4px 16px; padding: 10px 0; border-top: 1px solid var(--rlc-line); }
.ls-fx:first-child { border-top: 0; }
.ls-fx-meta { grid-area: meta; display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; color: var(--rlc-text-faint); }
.ls-fx-meta span:first-child { color: var(--rlc-text-dim); font-weight: 600; }
.ls-fx-teams { grid-area: teams; display: flex; align-items: baseline; gap: 10px; min-width: 0; font-size: 15px; }
.ls-fx-teams b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.ls-fx-teams span { color: var(--rlc-text-faint); font-size: 12px; }
.ls-fx-odds { grid-area: odds; display: flex; gap: 8px; }
.ls-fx .rlc-chip { grid-area: mine; justify-self: start; }
.ls-odd { display: flex; flex-direction: column; align-items: center; min-width: 86px; padding: 6px 12px; border-radius: 14px; border: 1px solid rgba(255,255,255,.14); background: rgba(12,14,20,.55); color: var(--rlc-text); transition: border-color var(--rlc-speed), background var(--rlc-speed); }
.ls-odd span { font-size: 11.5px; color: var(--rlc-text-dim); max-width: 120px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ls-odd b { font-size: 16px; font-family: var(--rlc-font-num); }
.ls-odd:hover, .ls-odd.gp-focus { border-color: rgba(229,180,83,.6); background: var(--rlc-gold-soft); }
.ls-odd.ls-mine { background: var(--rlc-gold-soft); border-color: var(--rlc-gold); }
.ls-fx.own { opacity: .8; }
.ls-fx-lock { grid-area: odds; max-width: 260px; padding: 7px 12px; border-radius: 14px; border: 1px solid transparent; background: transparent; color: var(--rlc-text-faint); font-size: 12.5px; text-align: left; }
.ls-fx-lock:hover, .ls-fx-lock.gp-focus { background: rgba(255,255,255,.04); border-color: var(--rlc-line-2); }
.ls-limit { display: flex; flex-direction: column; gap: 6px; margin: 6px 0 8px; }
.ls-limit .ls-kv { border-top: 0; }
.ls-bet { display: flex; align-items: center; gap: 12px; min-height: 46px; padding: 6px 0; border-top: 1px solid var(--rlc-line); }
.ls-bet:first-child { border-top: 0; }
.ls-bet-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ls-bet-main b { font-size: 14.5px; }
.ls-bet-main small { color: var(--rlc-text-faint); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ls-bet-r { display: flex; align-items: center; gap: 10px; }
.ls-bet-r b { min-width: 64px; text-align: right; font-size: 14.5px; font-variant-numeric: tabular-nums; }

.ls-log::-webkit-scrollbar, .ls-fixtures::-webkit-scrollbar, .ls-bets::-webkit-scrollbar { width: 8px; }
.ls-log::-webkit-scrollbar-thumb, .ls-fixtures::-webkit-scrollbar-thumb, .ls-bets::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 4px; }
.ls-log::-webkit-scrollbar-track, .ls-fixtures::-webkit-scrollbar-track, .ls-bets::-webkit-scrollbar-track { background: transparent; }

/* luxury */
.ls-things { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; }
.ls-thing { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 18px 26px 18px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ls-thing.cur { border-color: rgba(229,180,83,.45); }
.ls-thing-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ls-thing-h b { font-size: 18px; font-weight: 700; }
.ls-thing .ls-kvs { margin: 6px 0; }
.ls-thing > .ls-actions { margin-top: auto; padding-top: 10px; }

/* home card */
.ls-hc { display: flex; flex-direction: column; gap: 10px; }
.ls-hc-top { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.ls-hc-top b { font-size: 30px; font-weight: 750; }
.ls-hc-top span { font-size: 13px; color: var(--rlc-text-dim); }
.ls-hc .ls-kvs { display: flex; flex-direction: column; }
.ls-hc .ls-kv { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; border-top: 1px solid var(--rlc-line); font-size: 13.5px; color: var(--rlc-text-dim); }
.ls-hc .ls-kv:first-child { border-top: 0; }
.ls-hc .ls-kv b { color: var(--rlc-text); }
.ls-hc-go { align-self: flex-start; }

@media (max-width: 1350px) {
  .ls-rooms { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ls-products { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ls-over, .ls-betcols { grid-template-columns: minmax(0, 1fr); }
  .ls-betlist { max-height: none; }
  .ls-fixtures, .ls-bets { max-height: 460px; }
}
@media (max-width: 1050px) {
  .ls-homes, .ls-things, .ls-products { grid-template-columns: minmax(0, 1fr); }
  .ls-house { grid-template-columns: minmax(0, 1fr); }
}
`;
