"use strict";

/**
 * RLCS History inside Rocket League: starting a career in one of the recorded seasons (season, club, your player), and
 * the events of such a career with their groups, Swiss tables and brackets. The data and the start are the plugin
 * "historical" (RLC.historical); the bracket, the match boxes and the matches' own pages are the season's (ig.comp).
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.kit || !ig.tools) return;
  const { h, L, t, g, safe } = ig;
  const H = () => RLC.historical;
  const day = (/** @type {string} */ iso) => (iso ? safe(() => g("fmtDate")(iso), iso) : "–");
  const crest = (/** @type {any} */ x) => (x && x.logo ? H().crestImg(x.logo) : ctx.icon("shield", 34));

  // ------------------------------------------------------------------ a new career

  let step = "season";
  /** @type {any} */ let info = null;
  /** @type {any} */ let f = null;
  /** @type {any[]} */ let clubs = [];
  let rev = 0;
  let making = false;
  const seasonOf = () => info.seasons.find((/** @type {any} */ x) => x.key === f.era) || info.seasons[0];
  const region = (/** @type {string} */ r) => H().text.REGION[r] || r;
  const draw = () => (rev++, page.draw());

  async function toClubs() {
    const s = seasonOf();
    if (!s.regions.includes(f.region)) f.region = s.regions[0];
    clubs = [];
    step = "club";
    ctx.focus.unmark();
    draw();
    await loadClubs();
  }
  async function loadClubs() {
    const want = f.era + f.region;
    const list = await H().call("clubs", { era: f.era, region: f.region }).catch(() => []);
    if (want !== f.era + f.region) return;
    clubs = list;
    draw();
  }
  async function start() {
    if (making) return;
    making = true;
    draw();
    const r = await H().create(f);
    making = false;
    if (!r) return draw();
    ig.leaveOver();
    ig.openSave(r.id);
  }
  /** the crests and photos of the time: loaded from the ZIP the player has */
  async function pictures() {
    const p = info.pictures;
    const r = await H().bringPictures(!(p && p.found));
    if (r && r.ok) info.pictures = r;
    if (step === "club") await loadClubs();
    draw();
  }
  const picturesLeft = () => info.pictures && info.pictures.have < info.pictures.all * 0.9;
  const pictureBtn = () => (picturesLeft() ? ig.btn2("hist/pics", "save", info.pictures.found ? L("Logos und Fotos der Zeit laden", "Load crests and photos of the time") : L("ZIP mit Logos und Fotos wählen", "Pick the ZIP with crests and photos"), pictures) : null);

  const seasonView = () => {
    const ld = ig.listDetail({
      id: "hist/season",
      items: info.seasons,
      key: (x) => x.key,
      onPick: (x) => (f.era = x.key),
      row: (x) => ({ art: h("b", { class: "hs-yr" }, x.start.slice(2, 4)), title: x.label, sub: x.regions.map((/** @type {string} */ r) => r.toUpperCase()).join(" · "), side: t(L("Wählen", "Select")) }),
      run: (x) => ((f.era = x.key), toClubs()),
      detail: (x) => [
        ig.panel(x.label, ig.line(H().text.ABOUT[x.key]), ig.kv([[L("Beginn", "Starts"), day(x.start)], [L("Ende", "Ends"), day(x.end)], [L("Regionen", "Regions"), x.regions.length], [L("Events", "Events"), x.events], x.rivals ? ["Rival Series", t(L("Ja, mit Auf- und Abstieg", "Yes, with promotion"))] : null])),
        picturesLeft() ? ig.panel(L("Logos und Fotos der Zeit", "Crests and photos of the time"), ig.line(info.pictures.found ? L("Deine ZIP von RLCS Historical Career liegt bereit.", "Your RLCS Historical Career ZIP is ready.") : L("Sie kommen aus der ZIP von RLCS Historical Career. Ohne sie zeichnet BoostHub Wappen in den Farben der Clubs.", "They come from the RLCS Historical Career ZIP. Without it BoostHub draws crests in the clubs' colours."), "dim"), h("div", { class: "g-btns" }, pictureBtn())) : null,
      ],
    });
    return { left: { title: L("Mit welcher Saison fängst du an?", "Which season do you start with?"), nodes: ig.scroll("hist/season", ld.list) }, right: { nodes: ld.detail } };
  };

  const clubView = () => {
    const items = clubs.map((c) => ({ ...c }));
    if (!items.length) return { left: { nodes: ig.empty("shield", L("Clubs werden geladen …", "Loading the clubs …")) } };
    const ld = ig.listDetail({
      id: "hist/club/" + f.era + f.region,
      items,
      key: (c) => c.key,
      onPick: (c) => (f.club = c.key),
      row: (c) => ({ art: crest(c), title: c.name, sub: c.players.slice(0, 3).map((/** @type {any} */ p) => p.name).join(", "), side: h("b", null, String(c.strength)) }),
      run: (c) => ((f.club = c.key), (step = "form"), ctx.focus.unmark(), draw()),
      detail: (c) => ig.panel(null, h("div", { class: "hs-club" }, crest(c), h("div", null, h("b", null, c.name), h("small", null, `${t(region(f.region))} · ${seasonOf().label}`))), ig.kv(c.players.map((/** @type {any} */ p) => [p.name + (p.age ? ` (${p.age})` : ""), String(p.rating)])), c.qualifier ? ig.line(L("Startet in den offenen Qualifikationen.", "Starts in the open qualifiers."), "dim") : null),
    });
    return { left: { nodes: ig.scroll("hist/club", ld.list) }, right: { nodes: ld.detail } };
  };

  const formView = () => {
    const o = H().options(info);
    const c = clubs.find((x) => x.key === f.club) || {};
    const set = (/** @type {string} */ k) => (/** @type {any} */ v) => ((f[k] = v), draw());
    const nations = Object.keys(safe(() => g("preFlags"), null) || {}).sort();
    const nat = (/** @type {string} */ n) => String(safe(() => g("nationText")(n), n) || n);
    const player = f.mode === "player";
    const v = ig.tools.values("hist/form", [
      { id: "mode", type: "pick", label: L("Karriere", "Career"), value: f.mode, options: o.mode, set: set("mode"), about: player ? L("Du bist selbst einer der Spieler des Clubs.", "You are one of the club's players yourself.") : L("Du führst den Club: Kader, Transfers, Aufstellung.", "You run the club: squad, transfers, line-up.") },
      { id: "name", type: "text", max: 24, label: L("Dein Name", "Your name"), value: f.playerName, set: set("playerName"), hold: player ? L("Du", "You") : L("Manager", "Manager") },
      nations.length ? { id: "nation", type: "pick", label: L("Land", "Country"), value: f.playerNation, options: [{ value: "", label: L("Keine Angabe", "Not set") }, ...nations.map((n) => ({ value: n, label: nat(n) }))], set: set("playerNation") } : null,
      player ? { id: "age", type: "num", label: L("Alter", "Age"), min: 15, max: 30, step: 1, value: f.playerAge, set: set("playerAge") } : null,
      player ? { id: "rating", type: "num", label: L("Startstärke", "Starting rating"), min: info.rating.min, max: info.rating.max, step: 1, jump: 5, value: f.playerRating, set: set("playerRating"), about: c.strength ? t(L("Dein Club spielt etwa auf {n}.", "Your club plays at about {n}."), { n: c.strength }) : null } : null,
      { id: "len", type: "pick", label: L("Serienlänge", "Series length"), value: f.seriesLength, options: o.seriesLength, set: set("seriesLength"), about: L("«Wie damals»: jede Runde so lang wie in der echten Saison.", "\"As it was\": every round as long as in the real season.") },
      { id: "diff", type: "pick", label: L("Schwierigkeit", "Difficulty"), value: f.difficulty, options: o.difficulty, set: set("difficulty") },
      { id: "bots", type: "pick", label: L("Bots", "Bots"), value: f.eraBots, options: o.eraBots, set: set("eraBots"), about: L("«Niveau der Zeit»: in den frühen Saisons spielen die Bots schwächer und werden von Saison zu Saison besser.", "\"Level of the time\": the bots play weaker in the early seasons and get better from season to season.") },
      { id: "min", type: "pick", label: L("Spiellänge", "Match length"), value: f.matchLength, options: o.matchLength, set: set("matchLength") },
    ]);
    return { ...v, bar: { say: [[t(L("Club: ", "Club: ")), h("strong", null, c.name || "")], [t(L("Start: ", "Start: ")), h("strong", null, seasonOf().label)]], cta: { key: "hist/go", icon: "play", title: L("Karriere starten", "Start the career"), busy: making, off: making, run: start } } };
  };

  const page = ig.own("over.history", {
    over: true,
    place: "page",
    title: () => (step === "club" ? L("Club wählen", "Choose a club") : step === "form" ? L("Deine Karriere", "Your career") : "RLCS History"),
    sub: () => (step === "season" ? L("Eine Karriere durch die echte RLCS", "A career through the real RLCS") : seasonOf() ? seasonOf().label : ""),
    load: async () => {
      if (!info) {
        info = await H().call("seasons");
        f = f || H().defaults(info);
      }
      return { ok: true };
    },
    every: 600000,
    sig: () => [step, rev, making],
    parts: () => (info && step === "club" ? seasonOf().regions.map((/** @type {string} */ r) => ({ id: r, title: r.toUpperCase() })) : []),
    view: (v, part) => {
      if (step === "club" && part && part !== f.region) {
        f.region = part;
        clubs = [];
        loadClubs();
      }
      return step === "club" ? clubView() : step === "form" ? formView() : seasonView();
    },
    back: () => {
      if (step === "season") return false;
      step = step === "form" ? "club" : "season";
      ctx.focus.unmark();
      draw();
      return true;
    },
    action: (a, p) => (step === "form" ? ig.tools.turn(a, p) : false),
  });
  // the steps of the game's own new career have no place here
  const before = ig.preFront;
  ig.preFront = () => {
    document.documentElement.classList.toggle("ig-history", !!ig.over && ig.over === "tab/over.history");
    return before ? before() : "";
  };
  RLC.ingame = Object.assign(RLC.ingame || {}, {
    historyNew: () => {
      step = "season";
      info = null;
      page.show();
    },
  });

  // ------------------------------------------------------------------ an event of such a career

  const X = () => ig.comp;
  /** is this one of the recorded events (they have a key of their own) */
  const is = (/** @type {any} */ e) => !!(e && e.key && H() && !e.duel && !e.rlcEvent);
  const roundName = (/** @type {any} */ col, /** @type {number} */ i) => t(H().text.ROUND[col.key] || H().text.ROUND.round, { n: i + 1 });

  /**
   * The pages of an event: a part for every stage, then the standings.
   * @param {any} p the season's page @param {any} e the event
   * @param {{ fixtures: any[], team: (id: number) => any, me: any, events: any[], now?: () => any }} src where it is looked up (this season or an earlier one)
   */
  function eventPage(p, e, src2) {
    const ev = () => (src2.now && src2.now()) || e;
    const fixtures = () => (typeof src2.fixtures === "function" ? src2.fixtures() : src2.fixtures);
    const stages = () => H().stages(ev(), fixtures());
    const word = (/** @type {any} */ s, /** @type {number} */ i, /** @type {any[]} */ all) => {
      const same = all.filter((x) => x.kind === s.kind);
      return t(H().text.STAGE[s.kind]) + (same.length > 1 ? " " + (same.indexOf(s) + 1) : "");
    };
    const box = (/** @type {any} */ m) => {
      const side = (/** @type {any} */ id, /** @type {number} */ k) => ({ team: id == null ? null : src2.team(id), me: id != null && id === src2.me ? id : null, label: "–", score: m.score ? m.score[k] : null, win: m.winner != null && m.winner === id });
      const fx = m.fixtureId == null ? null : fixtures().find((/** @type {any} */ x) => x.id === m.fixtureId);
      return { key: "comp/hm/" + m.id, id: m.id, from: m.from || [], done: m.winner != null, a: side(m.a, 0), b: side(m.b, 1), meta: [m.sets ? t(L("Sätze", "Sets")) : `Bo${m.bestOf || 5}`, m.date ? X().day(m.date) : null].filter(Boolean).join(" · "), run: fx && fx.played ? () => p.open(X().matchPage(fx)) : null };
    };
    const table = (/** @type {any[]} */ rows, /** @type {boolean} */ short) =>
      ig.table(
        [{ label: "#", w: "34px" }, { label: L("Team", "Team"), left: true, w: "1fr" }, { label: L("Serien", "Series"), w: "84px" }, ...(short ? [] : [{ label: L("Spiele", "Games"), w: "84px" }])],
        rows.map((r, i) => {
          const x = src2.team(r.id) || {};
          return { me: r.id === src2.me, first: r.id === src2.me, key: "comp/hg/" + r.id, run: () => X().showClub(r.id), cells: [i + 1, h("span", null, X().mark(x), X().nameOf(x)), `${r.w}:${r.l}`, ...(short ? [] : [`${r.gw}:${r.gl}`])] };
        })
      );
    const mine = (/** @type {any[]} */ list) => list.filter((m) => m.a === src2.me || m.b === src2.me);
    return {
      title: e.name,
      parts: () => {
        const all = stages();
        return [...all.map((s, i) => ({ id: s.key, title: word(s, i, all) })), (ev().standings || []).length || (ev().field || []).length ? { id: "table", title: ev().stage === "done" ? L("Endstand", "Final standings") : L("Teilnehmer", "Field") } : null].filter(Boolean);
      },
      part: (() => {
        const all = stages();
        const s = all.find((x) => x.live) || all.find((x) => !x.done) || all[all.length - 1];
        return s ? s.key : "table";
      })(),
      view: (/** @type {any} */ v, /** @type {string} */ part) => {
        const now = ev();
        const sub = X().days(now.startDate, now.endDate);
        const s = stages().find((x) => x.key === part);
        if (part === "table" || !s) {
          if (!(now.standings || []).length && !(now.field || []).length) return { title: e.name, sub, left: { nodes: [ig.empty("bracket", L("Noch nicht ausgelost", "Not drawn yet"), sub)] }, right: { nodes: about(now, src2) } };
          return { title: e.name, sub, left: { nodes: [ig.scroll("comp/ev/table", X().standing(now, src2.team, src2.me))] }, right: { nodes: about(now, src2) } };
        }
        if (s.kind === "groups") {
          const n = s.groups.length;
          const own = mine(s.groups.flatMap((/** @type {any} */ x) => x.matches));
          return { title: e.name, sub, full: [ig.scroll("comp/hg/" + part, h("div", { class: ["c-groups", n > 2 && "four"] }, s.groups.map((/** @type {any} */ x) => ig.panel(n > 1 ? t(L("Gruppe {g}", "Group {g}"), { g: x.name }) : null, table(x.table, n > 2)))), own.length ? h("div", { class: "c-mine mv" }, h("span", { class: "g-k" }, t(L("Deine Spiele", "Your matches"))), h("div", null, own.slice(0, 7).map((m) => X().match(box(m))))) : null)] };
        }
        if (s.kind === "swiss") {
          const own = mine(s.rounds.flatMap((/** @type {any} */ r) => r.list));
          return { title: e.name, sub, wide: true, left: { nodes: [ig.scroll("comp/hs/" + part, ig.panel(null, table(s.table, false)))] }, right: { nodes: own.length ? [h("div", { class: "c-mine hs-own mv" }, h("span", { class: "g-k" }, t(L("Deine Spiele", "Your matches"))), h("div", null, own.map((m) => X().match(box(m)))))] : [] } };
        }
        const cols = s.cols.map((/** @type {any} */ c, /** @type {number} */ i) => ({ title: roundName(c, i), list: c.list.map(box) }));
        return { title: e.name, sub, full: [cols.length > 6 ? long(part, cols) : X().bracket({ id: "comp/htree/" + e.id + part, cols })] };
      },
    };
  }
  /** a qualifier has up to fourteen rounds: shown six at a time, the one that is played now first */
  const from = new Map();
  function long(/** @type {string} */ key, /** @type {any[]} */ cols) {
    const live = cols.findIndex((c) => c.list.some((/** @type {any} */ m) => !m.done));
    const start = from.has(key) ? from.get(key) : live < 0 ? cols.length - 6 : live - 1;
    const at = Math.max(0, Math.min(cols.length - 6, start));
    const go = (/** @type {number} */ n) => (from.set(key, Math.max(0, Math.min(cols.length - 6, at + n))), ig.redraw());
    return [
      h("div", { class: "g-btns hs-turn" }, at > 0 ? ig.btn2("comp/hl/prev", "back", L("Frühere Runden", "Earlier rounds"), () => go(-5)) : null, at < cols.length - 6 ? ig.btn2("comp/hl/next", "chevron", L("Spätere Runden", "Later rounds"), () => go(5)) : null),
      X().bracket({ id: "comp/hlong/" + key + at, cols: cols.slice(at, at + 6) }),
    ];
  }
  /** what an event leads to, and how big its qualifier was */
  function about(/** @type {any} */ e, /** @type {any} */ src2) {
    const go = H().leadsTo(e, src2.events);
    return [
      e.championId != null ? ig.panel(e.noTitle ? L("Platz 1", "First place") : L("Sieger", "Champion"), h("div", { class: "c-champ" }, X().mark(src2.team(e.championId)), h("b", null, X().nameOf(src2.team(e.championId))))) : null,
      H().realWinner(src2.season, e) ? ig.panel(L("So war es damals", "Back then"), ig.line(H().realWinner(src2.season, e))) : null,
      go.length || e.open ? ig.panel(go.length ? L("Wie es weitergeht", "Where it leads") : null, ig.kv([...go.map((x) => [x.name, x.take ? `Top ${x.take}` : t(L("Punkte", "Points"))]), e.open ? [L("Angemeldete Teams", "Teams entered"), String(e.open.field)] : null])) : null,
    ].filter(Boolean);
  }

  ig.history = { is, eventPage, about, on: () => !!(ig.career() && ig.career().historical && H()) };
};
