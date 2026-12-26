"use strict";

/**
 * Statistics: your numbers, your clubs, the archive, the awards, the record book and the world's leaderboards.
 * Every page is a list on the left and what is selected on the right. Players, clubs, events and records open as a page
 * inside the page from wherever their name stands, and Back leads the same way out again.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, text, safe } = ig;
  const S = () => ctx.game.snapshot() || {};
  const n0 = (n) => (n == null ? "–" : ctx.ui.number(n));
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + " %" : "–");
  const SEASON = (n) => ig.seasonName(n);

  // ------------------------------------------------------------------ pages inside pages

  /** until when what is drawn may move: a part or a page inside the page was just opened */
  let fresh = 0;
  const moving = () => !ig.lite && (Date.now() < fresh || !!(ig.state.el && ig.state.el.classList.contains("in")));
  const stacks = new Map();
  /** a page whose pages inside can open more pages: each keeps its own part, Back goes one step */
  function deep(page) {
    /** @type {{ x: any, part: string, from: string }[]} */
    const st = [];
    let base = "";
    const top = () => st[st.length - 1];
    /** draw it moving, then select where the page starts, or what had opened the page that was just closed */
    const slide = (to) => {
      fresh = Date.now() + 120;
      requestAnimationFrame(() => {
        const s = ig.state.front === "tab/" + page.id && ig.state.el;
        if (!s || ctx.input.pointer) return;
        const el = (to && s.querySelector(`[data-focus-key="${CSS.escape(to)}"]`)) || s.querySelector("[data-focus-default]") || s.querySelector(".g-left [data-focus-key], .g-right [data-focus-key]");
        if (!el) return;
        ctx.focus.mark(el, true, true);
        el.scrollIntoView({ block: "nearest" });
      });
      const el = ig.state.front === "tab/" + page.id && ig.state.el;
      if (!el || ig.lite) return;
      el.classList.remove("st-in");
      void el.offsetWidth;
      el.classList.add("st-in");
      setTimeout(() => el.classList.remove("st-in"), 700);
    };
    Object.defineProperty(page, "sub", {
      get: () => (st.length ? top().x : null),
      set: (x) => {
        const at = ig.state.el && ig.state.el.querySelector(".rlc-gp-focus");
        const gone = x == null ? st.pop() : null;
        if (x != null) st.push({ x, part: "", from: (at && at.getAttribute("data-focus-key")) || "" });
        slide(gone && gone.from);
      },
    });
    Object.defineProperty(page, "part", { get: () => (st.length ? top().part : base), set: (v) => (st.length ? (top().part = v) : (base = v)) });
    page.go = (part) => {
      if (part === page.part) return;
      page.part = part;
      slide();
      page.draw();
    };
    /** select where the page starts (after its first data came) */
    page.start = () => slide();
    stacks.set(page.id, st);
    return page;
  }
  let shown = "";
  const watch = () => {
    const now = RLC.shell.activeTab();
    const id = (now && now.id) || "";
    // left for another page: next time it starts at its beginning
    for (const [k, st] of stacks) if (st.length && k !== id && ig.over !== "tab/" + k) st.length = 0;
    if (id === shown) return;
    shown = id;
    // back on a page: its list shows what is still selected
    if (stacks.has(id)) setTimeout(() => {
      const el = ig.state.front === "tab/" + id && ig.state.el && ig.state.el.querySelector(".g-scroll [data-focus-key].on, .g-scroll .rlc-gp-focus");
      if (el) el.scrollIntoView({ block: "nearest" });
    }, 60);
  };
  RLC.shell.onChange(watch);
  setInterval(watch, 1000);

  /** the parts of a page inside the page, or the page's own */
  const partsOf = (get, own) => (v) => {
    const sub = get().sub;
    if (!sub) return own(v);
    return SUBS[sub.kind].parts ? SUBS[sub.kind].parts(sub) : [];
  };
  const viewOf = (own) => (v, part, page) => (page.sub ? SUBS[page.sub.kind].view(page.sub, part, page) : own(v, part, page));

  /** the first time a list is shown it starts here, not at its top */
  const begun = new Set();
  function startAt(ld, id, key) {
    if (begun.has(id) || key == null) return ld;
    begun.add(id);
    const all = [...ld.list.querySelectorAll("[data-focus-key]")];
    const to = all.find((x) => x.getAttribute("data-focus-key") === `${id}/${key}`);
    if (!to) return ld;
    for (const x of all) x.removeAttribute("data-focus-default");
    to.setAttribute("data-focus-default", "1");
    to.dispatchEvent(new Event("focus"));
    requestAnimationFrame(() => to.isConnected && to.scrollIntoView({ block: "center" }));
    return ld;
  }

  // ------------------------------------------------------------------ small pieces

  /** a number that counts up when it comes on screen */
  function count(n, fmt) {
    const f = fmt || n0;
    const el = h("span", { class: "st-n" }, f(n));
    if (!moving() || !(n > 0)) return el;
    const t0 = performance.now() + 120;
    const step = (now) => {
      const p = Math.max(0, Math.min(1, (now - t0) / 620));
      el.textContent = f(p < 1 ? n * (1 - Math.pow(1 - p, 3)) : n);
      if (p < 1 && (el.isConnected || now - t0 < 60)) requestAnimationFrame(step);
    };
    el.textContent = f(0);
    requestAnimationFrame(step);
    return el;
  }
  const whole = (n) => n0(Math.round(n));

  /** the photo of a player: your own picture, the pro's photo, else a silhouette */
  function face(pid, me, cls) {
    const s = S();
    const c = s.career || {};
    if (me || (pid != null && pid === c.userPlayerId)) {
      const a = (s.social && s.social.profile && s.social.profile.avatar) || (c.profile && c.profile.avatar);
      if (a) return ig.photo(a, cls);
    }
    const ph = pid != null && s.photoById ? s.photoById[pid] : null;
    const src = ph && (ph.src || (ph.file ? "players/" + encodeURI(ph.file) : ""));
    if (src) return ig.photo(src, cls, `${ph.x == null ? 50 : ph.x}% ${ph.y == null ? 50 : ph.y}%`);
    const none = safe(() => ctx.ui.asset("misc/player-silhouette.png"), "");
    return ig.photo(none, [cls, "st-nobody"].filter(Boolean).join(" "), "50% 100%");
  }
  /** a club's crest, from anything that has a logo or a club id */
  function crest(x) {
    const c = ig.career();
    const club = x && typeof x === "object" ? x : ig.team(c, x);
    return ig.crest(ig.logo(club), club.abbrev || club.name || "?");
  }
  const pic = (path, cls) => {
    const src = safe(() => ctx.ui.asset(path), "");
    return src ? h("img", { class: cls, src, alt: "" }) : ctx.icon("trophy", 60);
  };
  const award = (key, cls) => pic(`awards/${key}.png`, cls);
  /** the cup of an event or a title */
  function cup(kind, cls) {
    const k = String(kind || "");
    const which = /worlds|finals/.test(k) ? "worlds" : /major/.test(k) ? "major" : /open|regional/.test(k) ? "regional" : "";
    return which ? pic(`misc/trophy-${which}.png`, cls) : null;
  }
  const place = (n) => h("i", { class: ["st-place", n >= 1 && n <= 3 && "p" + n] }, n == null ? "–" : String(n));
  const you = () => h("em", { class: "st-you" }, t(L("Du", "You")));
  const chevron = () => ctx.icon("chevron", 22);
  /** picture, name and a line: the head of the panel on the right */
  const who = (art, name, line, side, cls) => h("div", { class: ["st-who", cls] }, h("span", { class: "st-pic" }, art), h("span", { class: "st-t" }, h("b", null, name), (Array.isArray(line) ? line : [line]).filter(Boolean).map((x) => h("small", null, x))), side || null);
  const show = (art, title, sub, ...more) => h("div", { class: "st-show" }, h("span", { class: "st-stand" }, art), h("b", null, text(title)), sub ? h("p", null, text(sub)) : null, more);
  const btns = (...x) => h("div", { class: "g-btns" }, x.filter(Boolean));
  /** a filter above the list: the button that opens it, what it says now */
  const filter = (key, action, value, run) => h("button", { class: "g-btn2 st-filter", "data-focus-key": key, onclick: run }, action ? ig.keys(action) : null, h("span", null, text(value)), h("i"));
  /** choose from a list @param {{ id: any, title: any }[]} list */
  async function choose(title, list, now) {
    const i = await ctx.ui.choice({ title, options: list.map((x, k) => ({ label: x.title, tag: x.id === now ? L("Aktuell", "Current") : null, value: k + 1 })) });
    return i ? list[i - 1].id : null;
  }
  /** bars side by side: [{ label, value, show, est, now }] */
  function bars(list) {
    const max = Math.max(1e-9, ...list.map((x) => x.value));
    return h("div", { class: "st-bars" }, list.map((x, i) => h("div", { class: x.now ? "now" : "" }, h("b", null, x.show), h("span", null, h("i", { style: { height: Math.max(1.5, (100 * x.value) / max) + "%", "--i": i } })), h("small", null, x.label))));
  }
  // the editor and the bot presets (p-tools.js) are built from the same pieces
  ig.kit = { deep, face, crest, place, who, show, filter, choose };
  const waiting = () => ({ left: { nodes: ig.empty("info", L("Das liess sich nicht laden", "This could not be loaded")) } });

  // ------------------------------------------------------------------ a player's numbers

  const RS = () => RLC.regionStats;
  const LONG = { goals: L("Tore", "Goals"), assists: L("Vorlagen", "Assists"), saves: L("Paraden", "Saves"), shots: L("Schüsse", "Shots"), mvps: L("MVPs", "MVPs"), games: L("Spiele", "Games"), wins: L("Siege", "Wins"), rate: L("Siegquote", "Win rate"), acc: L("Trefferquote", "Shot accuracy") };
  const TILES = ["goals", "assists", "saves", "shots", "mvps", "games", "wins", "rate", "acc"];
  /** the value of a tile from one line of numbers */
  function valueOf(line, id) {
    if (id === "rate") return line.wins + line.losses ? line.wins / (line.wins + line.losses) : 0;
    if (id === "acc") return line.shots ? line.goals / line.shots : 0;
    return Number(line[id]) || 0;
  }
  const isRate = (id) => id === "rate" || id === "acc";
  const showOf = (id, v) => (isRate(id) ? Math.round(v * 100) + " %" : whole(v));
  /** the leaderboard a tile belongs to */
  const boardQ = (id, period) => ({ region: "all", period, view: id === "rate" ? "pergame" : "total", stat: id === "rate" ? "wins" : id === "acc" ? "goals" : id });

  let tileNow = "goals";
  /** nine numbers to walk over; the panel on the right explains the selected one */
  function numbers(p, period, page, key) {
    const line = p[period];
    const box = h("div", { class: "g-detail" });
    const nodes = [];
    const pick = (i) => {
      tileNow = TILES[i];
      nodes.forEach((x, k) => x.classList.toggle("on", k === i));
      box.replaceChildren(...explain(p, period, tileNow, page).filter(Boolean));
    };
    const subOf = (id) => {
      if (id === "wins") return t(line.losses === 1 ? L("1 Niederlage", "1 loss") : L("{n} Niederlagen", "{n} losses"), { n: n0(line.losses) });
      if (id === "rate") return t(L("{n} Serien", "{n} series"), { n: n0(line.wins + line.losses) });
      if (id === "acc") return t(L("Tore pro Schuss", "Goals per shot"));
      if (id === "games") return t(period === "season" ? L("diese Saison", "this season") : L("insgesamt", "in total"));
      return t(L("{n} pro Spiel", "{n} per game"), { n: line.games ? (line[id] / line.games).toFixed(2) : "0" });
    };
    TILES.forEach((id, i) => {
      const v = valueOf(line, id);
      const none = isRate(id) && !(id === "rate" ? line.wins + line.losses : line.shots);
      const el = h(
        "button",
        { class: ["st-num g-glass mv", i < 3 && "main"], style: { "--i": i }, "data-focus-key": `${key}/${id}`, "data-focus-default": id === tileNow ? "1" : null, onclick: () => (nodes[i].classList.contains("on") || !ctx.input.pointer ? RS() && openBoard(boardQ(id, period)) : pick(i)), onfocus: () => pick(i), onmouseenter: () => ctx.input.pointer && pick(i) },
        h("small", null, t(LONG[id])),
        h("b", null, none ? "–" : count(v, (x) => showOf(id, x))),
        h("span", null, subOf(id))
      );
      nodes.push(el);
    });
    pick(Math.max(0, TILES.indexOf(tileNow)));
    return { left: h("div", { class: "st-nums" }, nodes), right: box };
  }
  function explain(p, period, id, page) {
    const d = RS() && RS().data();
    const known = d && d.players.find((x) => x.id === p.id);
    const rank = (region) => {
      if (!known || id === "acc") return null;
      const b = RS().board({ ...boardQ(id, period), region: region || "all" });
      const r = b && b.rows.find((x) => x.p.id === p.id);
      return r ? r.rank : null;
    };
    const reg = known && d.regions.find((r) => r.id === known.region);
    const world = rank();
    const home = reg ? rank(reg.id) : null;
    const years = (known ? known.years : []).slice(-9);
    const est = known ? (period === "season" ? known.estSeason : known.estCareer) : 0;
    return [
      ig.panel(
        t(LONG[id]) + " · " + t(period === "season" ? L("Diese Saison", "This season") : L("Karriere", "Career")),
        ig.big([
          { label: L("Weltweit", "Worldwide"), value: world ? "#" + n0(world) : "–", cls: world && world <= 3 ? "st-top" : "" },
          { label: reg ? reg.short : L("Region", "Region"), value: home ? "#" + n0(home) : "–", cls: home && home <= 3 ? "st-top" : "" },
          { label: isRate(id) ? L("Quote", "Rate") : L("Pro Spiel", "Per game"), value: isRate(id) ? showOf(id, valueOf(p[period], id)) : id === "games" || id === "wins" ? "–" : p[period].games ? (p[period][id] / p[period].games).toFixed(2) : "–" },
        ].filter((x, i) => i < 2 || (id !== "games" && id !== "wins")))
      ),
      ig.panel(
        L("Saison für Saison", "Season by season"),
        years.length
          ? bars(years.map((y) => {
              const all = {};
              for (const k of Object.keys(y.real)) all[k] = y.real[k] + ((y.est && y.est[k]) || 0);
              const v = valueOf(all, id);
              return { label: y.label, value: v, show: showOf(id, v), now: y.current };
            }))
          : ig.line(L("Noch keine Spiele.", "No games yet."), "dim")
      ),
      est ? h("div", { class: "st-notes" }, t(L("≈ {n} von {all} Spielen sind aus Resultaten geschätzt.", "≈ {n} of {all} games are estimated from results."), { n: n0(est), all: n0(p[period].games) })) : null,
    ];
  }

  // what a player has won, set and reached: from the world stats, the awards, the record book and Ranked
  const extras = new Map();
  function extrasOf(pid, page) {
    const hit = extras.get(pid);
    if (hit && Date.now() - hit.at < 60000) return hit.x;
    extras.set(pid, { at: Date.now(), x: hit ? hit.x : null });
    if (RS()) RS().extras(pid).then((x) => (extras.set(pid, { at: Date.now(), x: x || {} }), page.draw()), () => extras.set(pid, { at: Date.now(), x: {} }));
    return hit ? hit.x : null;
  }
  const human = (k) => String(k || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  function honours(p, page, id) {
    const x = extrasOf(p.id, page) || {};
    const items = [];
    const head = (title) => items.push({ kind: "head", id: "h" + items.length, title });
    // the golden awards stand under "Awards" below, with their season: not a second time among the titles
    const ach = RS() ? RS().lib.achievements(p.titles).filter((a) => !(x.awards || []).length || !a.k.startsWith("awards_")) : [];
    if (ach.length) head(L("Titel", "Titles"));
    for (const a of ach) items.push({ kind: "title", id: "t/" + a.k, a, title: RS().titleLabel(a.k), art: (c) => cup(a.k, c) || ctx.icon("medal", 34), n: a.n, line: a.years.join(" · "), gold: RS().GOLD_TITLES.has(a.k) });
    const aw = (x.awards || []).map((a, i) => ({ kind: "award", id: "a/" + i, title: a.label ? t(a.label) : a.c, art: (c) => award(a.c, c), line: String(a.year || SEASON(a.season)), gold: true }));
    const mvp = (p.awards || []).map((a, i) => ({ kind: "award", id: "m/" + i, title: a.kind === "mvp" ? "MVP" : human(a.kind), art: () => ctx.icon("medal", 34), line: a.event || "" }));
    if (aw.length || mvp.length) head(L("Auszeichnungen", "Awards"));
    items.push(...aw, ...mvp);
    if ((x.records || []).length) head(L("Rekordbuch", "Record book"));
    for (const r of x.records || []) items.push({ kind: "record", id: "r/" + r.id, r, title: r.label ? t(r.label) : r.id, art: () => place(r.place), line: `${n0(r.v)} ${r.unit ? t(r.unit) : ""}`, gold: r.place === 1 });
    const modes = [1, 2, 3].filter((m) => x.ranked && x.ranked[m]);
    if (modes.length) head("Ranked");
    for (const m of modes) items.push({ kind: "ranked", id: "q/" + m, title: `${m}v${m}`, art: () => (RLC.ranked ? RLC.ranked.emblem(x.ranked[m].tier, 48) : ctx.icon("medal", 34)), q: x.ranked[m], line: x.ranked[m].name ? t(x.ranked[m].name) : "" });
    if (!items.length) return { left: ig.empty("trophy", L("Noch keine Titel", "No titles yet"), p.isUser ? L("Gewinne ein Turnier, dann steht dein erster Titel hier.", "Win a tournament and your first title shows here.") : null) };
    const ld = ig.listDetail({
      id,
      items,
      key: (i) => i.id,
      head: (i) => (i.kind === "head" ? i.title : null),
      row: (i) => ({ art: i.art("sm"), title: i.title, sub: i.line, side: i.n > 1 ? h("b", { class: "st-x" }, i.n + "×") : i.kind === "record" ? chevron() : i.q ? n0(i.q.mmr) + " MMR" : null }),
      detail: (i) => [
        ig.panel(
          null,
          show(i.kind === "record" ? h("b", { class: "st-huge" }, "#" + i.r.place) : i.art("lg"), i.title, i.kind === "title" ? null : i.line),
          i.kind === "title" ? ig.kv([[L("Gewonnen", "Won"), i.n + "×"], i.line ? [L("Jahre", "Years"), i.line] : null]) : null,
          i.q ? ig.kv([["MMR", n0(i.q.mmr)], i.q.pos ? [L("Weltweit", "Worldwide"), "#" + n0(i.q.pos)] : null]) : null
        ),
      ],
      run: (i) => i.kind === "record" && page.open({ kind: "record", id: i.r.id }),
    });
    return { left: ig.scroll(id, ld.list), right: ld.detail };
  }
  const PLAYER_PARTS = (n) => [{ id: "season", title: n ? SEASON(n) : L("Diese Saison", "This season") }, { id: "career", title: L("Karriere", "Career") }, { id: "honours", title: L("Titel & Preise", "Titles & awards") }, ...(ig.past && ig.past.on() ? [{ id: "path", title: ig.past.title }] : [])];
  function playerCard(p, d) {
    const club = p.teamId != null ? d.teams[p.teamId] : null;
    const reg = d.regions.find((r) => r.id === p.region);
    return who(
      face(p.id, p.isUser),
      p.name,
      [club ? club.name : t(p.retired ? L("Zurückgetreten", "Retired") : L("Vereinslos", "Free agent")), [p.nation ? t({ en: p.nation }) : "", p.age != null ? t(L("{n} Jahre", "{n} years old"), { n: p.age }) : "", reg ? reg.short : ""].filter(Boolean).join(" · ")],
      p.rating != null ? h("span", { class: "st-rate" }, h("b", null, ig.rated(p)), h("small", null, t(L("Wertung", "Rating")))) : null
    );
  }
  function playerView(sub, part, page) {
    const d = RS() && RS().data();
    const p = d && d.players.find((x) => x.id === sub.id);
    if (!p) return { title: sub.name || L("Spieler", "Player"), left: { nodes: ig.empty("user", L("Zu diesem Spieler gibt es keine Zahlen", "There are no numbers for this player")) } };
    const club = p.teamId != null ? d.teams[p.teamId] : null;
    if (part === "path") return { title: p.name, sub: club ? club.name : "", ...ig.past.player(p.id, page, "ply/past" + p.id) };
    const a = part === "honours" ? honours(p, page, "ply/" + p.id) : numbers(p, part, page, "ply/" + p.id + part);
    const card = ig.panel(null, playerCard(p, d), club ? btns(ig.btn2("ply/club", "users", L("Zum Club", "Club page"), () => page.open({ kind: "team", id: club.id }))) : null);
    return { title: p.name, sub: club ? club.name : t(p.retired ? L("Zurückgetreten", "Retired") : L("Vereinslos", "Free agent")), left: { nodes: a.left }, right: { nodes: [card, h("div", { class: "st-under" }, a.right || "")] } };
  }

  // ------------------------------------------------------------------ your numbers

  function me() {
    const c = ig.career();
    if (!c || c.mode === "manager") return null;
    const p = ig.list(c.players).find((x) => x && (x.id === c.userPlayerId || x.isUser));
    if (!p) return null;
    const season = {};
    const career = {};
    for (const k of ["games", "wins", "losses", "goals", "assists", "saves", "shots", "mvps"]) {
      season[k] = Number((p.season || {})[k]) || 0;
      career[k] = season[k] + (Number((p.career || {})[k]) || 0);
    }
    return { id: p.id, name: p.name, isUser: true, season, career, titles: p.titles || [], awards: p.awards || [] };
  }
  const mine = deep(
    ig.own("stats.me", {
      place: "stats",
      title: L("Deine Statistik", "Your stats"),
      sub: () => safe(() => [ig.facts().club, SEASON(ig.facts().season)].join(" · "), ""),
      when: () => !!me(),
      load: () => me(),
      parts: partsOf(() => mine, () => PLAYER_PARTS((ig.career() || {}).season)),
      sig: (v) => [v, tick(v)],
      view: viewOf((p, part, page) => {
        if (part === "path") return ig.past.player(p.id, page, "me/past");
        const a = part === "honours" ? honours(p, page, "me/hon") : numbers(p, part, page, "me/" + part);
        const more = part === "honours" ? null : btns(RLC.careerHistory ? ig.btn2("me/path", "calendar", L("Laufbahn", "Career path"), () => ig.openPage("career-history.main")) : null, RS() ? ig.btn2("me/world", "globe", L("Bestenliste", "Leaderboard"), () => openBoard(boardQ(tileNow, part))) : null);
        return { left: { nodes: a.left }, right: a.right ? { nodes: [a.right, more] } : null };
      }),
    })
  );
  const tick = (v) => {
    const x = v && extras.get(v.id);
    return x && x.x ? 1 : 0;
  };

  // ------------------------------------------------------------------ the world's leaderboards

  const STATS = ["goals", "assists", "saves", "shots", "mvps", "games", "wins"];
  const F = { region: "all", period: "season", view: "total", query: "", limit: 100 };
  function openBoard(q) {
    Object.assign(F, { region: q.region || "all", period: q.period, view: q.view, query: "", limit: 100 });
    world.part = q.stat;
    if (ig.state.front === "tab/region-stats.main") return world.draw();
    ig.openPage("region-stats.main");
  }
  /** the rows of the board; with a search also players without games */
  function rowsOf(d, b, stat) {
    const lib = RS().lib;
    if (!F.query) return b.rows;
    const found = lib.search(b.rows, F.query, d.teams);
    const on = new Set(found.map((r) => r.p.id));
    const rest = d.players.filter((p) => !on.has(p.id) && (F.region === "all" || p.region === F.region)).map((p) => ({ p, games: p[F.period].games, value: lib.valueOf(p[F.period], stat, F.view === "pergame"), rank: null, est: 0 }));
    // whoever is called exactly that comes first, then the names that begin with it
    const q = F.query.trim().toLowerCase();
    const near = (r) => (r.p.name.toLowerCase() === q ? 0 : r.p.name.toLowerCase().startsWith(q) ? 1 : 2);
    return found
      .concat(lib.search(rest, F.query, d.teams).sort((x, y) => y.value - x.value || x.p.name.localeCompare(y.p.name)))
      .map((r, i) => ({ r, i }))
      .sort((x, y) => near(x.r) - near(y.r) || x.i - y.i)
      .map((x) => x.r);
  }
  let typing = 0;
  const world = deep(
    ig.own("region-stats.main", {
      place: "stats",
      title: L("Weltstatistik", "World stats"),
      sub: () => safe(() => {
        const d = RS().data();
        const r = d.regions.find((x) => x.id === F.region);
        const active = r ? r.active : d.regions.reduce((n, x) => n + x.active, 0);
        return [r ? t({ en: r.name }) : t(L("Alle Regionen", "All regions")), t(L("{n} Spieler unter Vertrag", "{n} players with a club"), { n: n0(active) })].join(" · ");
      }, ""),
      when: () => !!RS() && !!ig.career(),
      load: () => RS().data(),
      parts: partsOf(() => world, () => STATS.map((id) => ({ id, title: LONG[id] }))),
      sig: (v) => [F, ig.career() && ig.career().currentDate, v.players.length, v.estimate, world.sub && tick(world.sub)],
      view: viewOf((d, stat, page) => {
        const b = RS().board({ region: F.region, period: F.period, view: F.view, stat });
        const per = F.view === "pergame";
        const rows = rowsOf(d, b, stat);
        const items = rows.slice(0, F.limit).map((r) => ({ id: r.p.id, r }));
        if (rows.length > items.length) items.push({ id: "more", more: Math.min(100, rows.length - items.length) });
        const value = (r) => (r.est ? "≈ " : "") + RS().fmtValue(r.value, stat, per);
        const regions = [{ id: "all", title: L("Alle Regionen", "All regions") }, ...d.regions.map((r) => ({ id: r.id, title: { en: r.name } }))];
        const reg = regions.find((r) => r.id === F.region) || regions[0];
        const input = h("input", { class: "ig-in st-find", type: "text", maxlength: 32, value: F.query, placeholder: t(L("Spieler, Club, Nation", "Player, club, nation")), "data-focus-key": "ws/find", oninput: (e) => ((F.query = e.target.value.trim()), clearTimeout(typing), (typing = setTimeout(() => (page.draw(), find()), 240))) });
        const tools = h("div", { class: "st-tools" }, filter("ws/region", "aux2", reg.title, () => region(page)), filter("ws/period", null, F.period === "season" ? L("Saison", "Season") : L("Karriere", "Career"), () => set(page, { period: F.period === "season" ? "career" : "season" })), filter("ws/view", null, per ? L("Pro Spiel", "Per game") : L("Total", "Totals"), () => set(page, { view: per ? "total" : "pergame" })));
        if (!items.length) return { tools, left: { nodes: [input, ig.empty("search", F.query ? L("Niemand gefunden", "Nobody found") : L("Hier hat noch niemand gespielt", "Nobody has played here yet"))] } };
        const ld = ig.listDetail({
          id: "ws/" + stat,
          items,
          key: (x) => String(x.id),
          row: ({ r, more }) =>
            more
              ? { title: t(L("Weitere {n} zeigen", "Show {n} more"), { n: more }), side: ctx.icon("chevron", 24) }
              : { art: [place(r.rank), face(r.p.id, r.p.isUser)], cls: ["st-two", r.p.isUser && "st-me"].filter(Boolean).join(" "), title: r.p.name, sub: r.p.teamId != null && d.teams[r.p.teamId] ? d.teams[r.p.teamId].name : t(r.p.retired ? L("Zurückgetreten", "Retired") : L("Vereinslos", "Free agent")), side: h("b", { class: "st-v" }, value(r)) },
          detail: ({ r, more }) => (more ? [ig.panel(null, ig.line(t(L("{n} Spieler in dieser Liste", "{n} players in this list"), { n: n0(rows.length) })))] : profile(r, d, page)),
          run: (x) => {
            if (!x.more) return page.open({ kind: "player", id: x.r.p.id, name: x.r.p.name });
            F.limit += 100;
            page.draw();
          },
        });
        const notes = [b.minGames ? t(L("Pro Spiel zählt ab {n} Spielen.", "Per game counts from {n} games."), { n: b.minGames }) : null, d.estimate && d.regions.some((x) => x.estimated) ? h("button", { class: "st-link", "data-focus-key": "ws/est", onclick: () => explainEst(d) }, t(L("≈ Was ist geschätzt?", "≈ What is estimated?"))) : null].filter(Boolean);
        return { tools, left: { nodes: [input, h("div", { class: "st-short" }, ig.scroll("ws/" + stat + F.region + F.period + F.view, ld.list))] }, right: { nodes: [ld.detail, notes.length ? h("div", { class: "st-notes" }, notes) : null] } };
      }),
      action(a, page) {
        if (page.sub) return false;
        if (a === "aux") return find(true), true;
        if (a === "aux2") return region(page), true;
        return false;
      },
      back: (page) => {
        if (!F.query) return false;
        F.query = "";
        page.draw();
        return true;
      },
      hints: () => (world.sub ? [] : [["aux", L("Suchen", "Search"), () => find(true)], ["aux2", L("Region", "Region"), () => region(world)]]),
    })
  );
  const set = (page, x) => {
    Object.assign(F, x, { limit: 100 });
    page.draw();
  };
  function find() {
    const f = ig.root.querySelector(".ig-screen:not(.out) .st-find");
    if (!f || document.activeElement === f) return;
    f.focus();
    f.setSelectionRange(f.value.length, f.value.length);
  }
  async function region(page) {
    const d = RS().data();
    const to = await choose(L("Region", "Region"), [{ id: "all", title: L("Alle Regionen", "All regions") }, ...d.regions.map((r) => ({ id: r.id, title: { en: r.name } }))], F.region);
    if (to) set(page, { region: to });
  }
  const explainEst = (d) =>
    ctx.ui.overlay({
      title: L("Was ist geschätzt?", "What is estimated?"),
      dismiss: true,
      text: t(
        L(
          "Das Spiel zählt Tore, Paraden und MVPs nur für deine Region und die internationalen Turniere. Von den anderen Regionen kennt es nur die Resultate. Daraus und aus der Wertung der Spieler werden diese Zahlen geschätzt, immer gleich.\n\nAbschalten kannst du das in den Einstellungen unter Welt.",
          "The game counts goals, saves and MVPs only for your region and the international events. Of the other regions it knows only the results. From those and the players' ratings these numbers are estimated, always the same.\n\nYou can turn it off in the settings under World."
        )
      ) + (d.unknownRegion ? "\n\n" + t(L("{n} Spieler ohne bekannte Region stehen nur unter «Alle Regionen».", "{n} players without a known region show only under \"All regions\"."), { n: d.unknownRegion }) : ""),
    });
  /** the selected player of a leaderboard */
  function profile(r, d, page) {
    const p = r.p;
    const line = p[F.period];
    const best = (id) => {
      const b = RS().board({ region: "all", period: F.period, view: "total", stat: id });
      const x = b.rows.find((y) => y.p.id === p.id);
      return x ? "#" + n0(x.rank) : "";
    };
    return [
      ig.panel(
        null,
        playerCard(p, d),
        h("div", { class: "st-three" }, ["goals", "assists", "saves", "shots", "mvps", "wins"].map((id) => h("div", null, h("small", null, t(LONG[id])), h("b", null, n0(line[id])), h("em", null, best(id))))),
        btns(ig.btn2("ws/open", "chart", L("Profil", "Profile"), () => page.open({ kind: "player", id: p.id, name: p.name })), p.teamId != null ? ig.btn2("ws/club", "users", L("Club", "Club"), () => page.open({ kind: "team", id: p.teamId })) : null)
      ),
    ];
  }

  // ------------------------------------------------------------------ the archive

  const AR = () => RLC.archives;
  const A = { season: null, region: null };
  const STAGE_CLS = { done: "", live: "live", pending: "", skipped: "off" };
  const shaped = (n) => AR().shaped(n);
  const sideOf = (d, id) => AR().lib.who(d, id);
  /** the club behind a side of an event (1v1 and 2v2 are played by people) */
  const clubOf = (d, id) => {
    const x = sideOf(d, id);
    return !x ? null : x.duel ? (x.club != null ? d.teams[x.club] : null) : x;
  };
  const toTeam = (page, id) => id != null && page.open({ kind: "team", id });
  const stage = (ev) => t(AR().STAGE[ev.stage] || AR().STAGE.pending);
  const nameOf = (d, ev, id, name) => (ev.mode === 3 ? (sideOf(d, id) || {}).name : name || (sideOf(d, id) || {}).name) || "?";
  const crestOf = (d, id) => {
    const x = clubOf(d, id) || sideOf(d, id);
    return x ? ig.crest(ig.logo(x), x.abbrev || x.name) : ig.crest("", "?");
  };

  const arc = deep(
    ig.own("archives.main", {
      place: "cups",
      title: L("Archiv", "Archive"),
      sub: () => safe(() => {
        const s = AR().seasonList().find((x) => x.season === A.season) || {};
        return [SEASON(A.season), s.years, s.current ? t(L("läuft", "in progress")) : ""].filter(Boolean).join(" · ");
      }, ""),
      when: () => !!AR() && !!ig.career(),
      load() {
        const c = ig.career();
        if (A.season == null || !AR().seasonList().some((x) => x.season === A.season)) A.season = c.season;
        if (A.region == null) {
          A.region = AR().setting("region", "all") === "mine" ? c.userRegion : "all";
          const first = AR().setting("startView", "events");
          if (first !== "events") arc.part = first;
        }
        return { at: c.currentDate };
      },
      sig: (v) => [v, A, safe(() => shaped(A.season).events.filter((e) => e.stage === "done").length, 0)],
      parts: partsOf(() => arc, () => [{ id: "events", title: L("Turniere", "Events") }, { id: "ranking", title: L("RLCS-Ranking", "RLCS ranking") }, { id: "teams", title: L("Clubs", "Clubs") }]),
      view: viewOf((v, part, page) => {
        const d = shaped(A.season);
        if (!d) return waiting();
        const reg = regionsOf(d, part).find((x) => x.id === A.region) || regionsOf(d, part)[0];
        const tools = h("div", { class: "st-tools" }, filter("arc/region", "aux2", reg.title, () => arcRegion(page)), filter("arc/season", "aux", SEASON(A.season), () => arcSeason(page)));
        const out = part === "ranking" ? ranking(d, reg.id, page) : part === "teams" ? clubs(d, reg.id, page) : events(d, reg.id, page);
        return { ...out, tools };
      }),
      action(a, page) {
        if (page.sub) return false;
        if (a === "aux") return arcSeason(page), true;
        if (a === "aux2") return arcRegion(page), true;
        return false;
      },
      hints: () => (arc.sub ? [] : [["aux", L("Saison", "Season"), () => arcSeason(arc)], ["aux2", L("Region", "Region"), () => arcRegion(arc)]]),
    })
  );
  const regionsOf = (d, part) => [{ id: "all", title: part === "events" ? L("Alle Regionen", "All regions") : L("Welt", "World") }, ...(part === "events" ? [{ id: "intl", title: L("International", "International") }] : []), ...d.regions.map((r) => ({ id: r.id, title: { en: r.name } }))];
  async function arcRegion(page) {
    const to = await choose(L("Region", "Region"), regionsOf(shaped(A.season), page.part), A.region);
    if (to) (A.region = to), page.draw();
  }
  async function arcSeason(page) {
    const all = AR().seasonList();
    if (all.length < 2) return ctx.ui.toast(t(L("Das ist deine erste Saison", "This is your first season")), "info");
    const to = await choose(L("Saison", "Season"), all.map((x) => ({ id: x.season, title: SEASON(x.season) + (x.years ? " · " + x.years : "") })), A.season);
    if (to) (A.season = to), page.draw();
  }

  /** played first, the latest on top; what is still to come after that */
  function events(d, region, page) {
    const all = AR().lib.filterEvents(d, region, { duels: AR().duelsOn() });
    if (!all.length) return { left: { nodes: ig.empty("trophy", L("Hier gibt es noch kein Turnier", "No event here yet")) } };
    const live = all.filter((e) => e.stage === "live");
    const done = all.filter((e) => e.stage === "done").reverse();
    const next = all.filter((e) => e.stage !== "live" && e.stage !== "done");
    const items = [];
    for (const [title, list] of [[L("Läuft gerade", "On now"), live], [L("Gespielt", "Played"), done], [L("Kommt noch", "Still to come"), next]]) if (list.length) items.push({ key: "h" + items.length, head: title }, ...list);
    const ld = ig.listDetail({
      id: "arc/ev/" + d.season + region,
      items,
      key: (e) => e.key,
      head: (e) => e.head,
      row: (e) => ({
        art: e.champion != null ? crestOf(d, e.champion) : cup(e.kind) || ctx.icon("bracket", 32),
        cls: STAGE_CLS[e.stage] === "live" ? "st-live" : "",
        title: AR().evName(e.name),
        sub: [AR().range(e.start, e.end), AR().regionShort(d, e.region)].join(" · "),
        side: e.champion != null ? h("span", { class: "st-champ" }, ctx.icon("trophy", 20), e.mode === 3 ? (sideOf(d, e.champion) || {}).abbrev || nameOf(d, e, e.champion) : nameOf(d, e, e.champion, e.championName)) : e.stage === "pending" ? null : stage(e),
      }),
      detail: (e) => eventPanel(d, e),
      run: (e) => page.open({ kind: "event", season: d.season, key: e.key }),
    });
    return { left: { nodes: ig.scroll("arc/ev/" + d.season + region, ld.list) }, right: { nodes: ld.detail } };
  }
  function factsOf(d, e) {
    return [
      [L("Datum", "Date"), AR().range(e.start, e.end)],
      [L("Region", "Region"), AR().regionName(d, e.region)],
      e.size ? [e.mode === 3 ? L("Teams", "Teams") : L("Teilnehmer", "Entrants"), n0(e.size)] : null,
      e.type === "tour" && (e.lan || e.city) ? [L("Ort", "Venue"), [e.lan ? "LAN" : "Online", e.city].filter(Boolean).join(" · ")] : null,
      e.host ? [L("Veranstalter", "Host"), e.host] : null,
      e.prize ? [L("Preisgeld", "Prize money"), ctx.ui.money(e.prize)] : null,
      e.stage === "skipped" ? [L("Status", "Status"), stage(e)] : null,
    ].filter(Boolean);
  }
  function eventPanel(d, e) {
    const art = cup(e.kind) || (e.champion != null ? crestOf(d, e.champion) : ctx.icon("bracket", 90));
    const top = e.standings.slice(0, 4);
    return [
      ig.panel(
        [AR().kindLabel(e), AR().regionShort(d, e.region)].join(" · "),
        e.champion != null ? show(art, nameOf(d, e, e.champion, e.championName), L("Sieger", "Champion")) : show(art, AR().evName(e.name), e.stage === "live" ? L("Läuft gerade", "On now") : t(L("Beginnt am {d}", "Starts on {d}"), { d: AR().day(e.start, true) })),
        top.length > 1 ? h("div", { class: "st-lines" }, top.slice(1).map((p) => h("div", null, place(p.from), crestOf(d, p.teamId), h("b", null, nameOf(d, e, p.teamId, p.name)), h("span", null, p.prize ? ctx.ui.money(p.prize) : "")))) : ig.kv(factsOf(d, e).slice(e.champion != null ? 0 : 1))
      ),
    ];
  }
  function eventView(sub, part, page) {
    const d = shaped(sub.season);
    const e = d && d.events.find((x) => x.key === sub.key);
    if (!e) return { title: L("Turnier", "Event"), ...waiting() };
    const title = AR().evName(e.name);
    const line = [AR().range(e.start, e.end), AR().regionName(d, e.region), e.size ? t(e.mode === 3 ? L("{n} Teams", "{n} teams") : L("{n} Teilnehmer", "{n} entrants"), { n: e.size }) : ""].filter(Boolean).join(" · ");
    const tour = e.type === "tour" && RLC.shell.tabs.has("tournaments.main") ? ig.btn2("ev/tour", "bracket", L("Zum Turnier", "Open the tournament"), () => ig.openPage("tournaments.main")) : null;
    const pts = e.standings.some((p) => p.points);
    const money = e.standings.some((p) => p.prize);
    const table = e.standings.length
      ? ig.panel(
          null,
          ig.table(
            [{ label: "#", w: "62px" }, { label: e.mode === 3 ? L("Club", "Club") : L("Spieler", "Players"), w: "minmax(0, 1fr)", left: true }, ...(pts ? [{ label: L("Punkte", "Points"), w: "86px" }] : []), ...(money ? [{ label: L("Preisgeld", "Prize"), w: "124px" }] : [])],
            e.standings.map((p, i) => ({
              key: "ev/st/" + i,
              first: !i,
              me: (clubOf(d, p.teamId) || {}).id === d.userTeamId,
              run: () => toTeam(page, (clubOf(d, p.teamId) || {}).id),
              cells: [p.from <= 3 ? place(p.from) : p.label, h("span", { class: "st-cell" }, crestOf(d, p.teamId), nameOf(d, e, p.teamId, p.name)), ...(pts ? [p.points || ""] : []), ...(money ? [p.prize ? ctx.ui.money(p.prize) : ""] : [])],
            }))
          )
        )
      : ig.empty("trophy", e.stage === "pending" ? t(L("Beginnt am {d}", "Starts on {d}"), { d: AR().day(e.start, true) }) : L("Der Endstand folgt am Ende", "The final standings follow at the end"));
    const series = [];
    let was = "";
    e.series.slice().reverse().forEach((x, i) => {
      const round = AR().roundLabel(x);
      if (round !== was) series.push(h("div", { class: "g-hd" }, round));
      was = round;
      const side = (id, cls) => h("span", { class: ["st-side", cls, x.winner === id && "won"] }, crestOf(d, id), h("b", null, (sideOf(d, id) || {}).name || "?"));
      series.push(
        h("button", { class: "g-row st-series", style: { "--i": Math.min(i, 14) }, "data-focus-key": "ev/se/" + x.id, onclick: () => bothSides(d, x, page) }, side(x.a, "a"), h("i", null, x.wa == null ? "–" : `${x.wa} : ${x.wb}`), side(x.b, "b"))
      );
    });
    // still running: the series are the main thing
    if (!e.standings.length && series.length) return { title, sub: line, left: { title: L("Serien", "Series"), nodes: ig.scroll("ev/se/" + e.key, h("div", { class: "g-cards g-rows" }, series)) }, right: { title: L("Turnier", "Event"), nodes: eventPanel(d, e) } };
    const right = e.type === "tour" || !series.length
      ? { nodes: ig.panel(L("Turnier", "Event"), ig.kv(factsOf(d, e)), tour ? h("div", { class: "g-btns st-one" }, tour) : null) }
      : { title: t(L("{n} Serien", "{n} series"), { n: e.series.length }), nodes: ig.scroll("ev/se/" + e.key, h("div", { class: "g-cards g-rows" }, series)) };
    return { title, sub: line, left: { title: L("Endstand", "Final standings"), nodes: ig.scroll("ev/st/" + e.key, table) }, right };
  }
  async function bothSides(d, x, page) {
    const list = [x.a, x.b].map((id) => clubOf(d, id)).filter(Boolean);
    if (!list.length) return;
    toTeam(page, await choose(L("Clubseite öffnen", "Open a club page"), list.map((c) => ({ id: c.id, title: { en: c.name } }))));
  }

  /** a club's season at a glance */
  function seasonPanel(d, id, page) {
    const tm = d.teams[id];
    const r = d.ranking.find((x) => x.teamId === id) || {};
    const res = d.events.filter((e) => e.mode === 3).map((e) => ({ e, p: e.standings.find((x) => x.teamId === id) })).filter((x) => x.p).reverse();
    return [
      ig.panel(
        null,
        who(crest(tm), tm.name, [AR().regionName(d, tm.region)]),
        ig.big([{ label: L("Punkte", "Points"), value: n0(r.points || 0) }, { label: L("Region", "Region"), value: r.regionRank ? "#" + r.regionRank : "–" }, { label: L("Welt", "World"), value: r.worldRank ? "#" + r.worldRank : "–" }, { label: L("Titel", "Titles"), value: n0(r.titles || 0), cls: r.titles ? "st-top" : "" }])
      ),
      ig.panel(
        L("Resultate der Saison", "Results of the season"),
        res.length ? h("div", { class: "st-lines" }, res.slice(0, 5).map(({ e, p }) => h("div", null, place(p.from), h("b", null, AR().evName(e.name)), h("span", null, p.prize ? ctx.ui.money(p.prize) : AR().day(e.start))))) : ig.line(L("Noch keine Resultate.", "No results yet."), "dim")
      ),
    ];
  }
  function ranking(d, region, page) {
    const rows = d.ranking.filter((r) => region === "all" || r.region === region);
    if (!rows.length) return { left: { nodes: ig.empty("chart", L("Keine Clubs in dieser Region", "No clubs in this region")) } };
    const id = "arc/rank/" + d.season + region;
    const ld = ig.listDetail({
      id,
      items: rows,
      key: (r) => String(r.teamId),
      row: (r, i) => ({
        art: [place(i + 1), crest(d.teams[r.teamId])],
        cls: ["st-two", r.teamId === d.userTeamId && "st-me"].filter(Boolean).join(" "),
        title: d.teams[r.teamId].name,
        sub: AR().regionShort(d, r.region) + (region === "all" ? "" : ` · #${r.worldRank} ${t(L("Welt", "world"))}`),
        side: [r.titles ? h("span", { class: "st-champ" }, ctx.icon("trophy", 20), String(r.titles)) : null, h("b", { class: "st-v" }, n0(r.points))],
      }),
      detail: (r) => seasonPanel(d, r.teamId, page),
      run: (r) => toTeam(page, r.teamId),
    });
    startAt(ld, id, rows.some((r) => r.teamId === d.userTeamId) ? d.userTeamId : null);
    return { left: { nodes: ig.scroll(id, ld.list) }, right: { nodes: ld.detail } };
  }
  const teamOver = (id) => safe(() => AR().lib.team(ig.career(), id, AR().shaped), null);
  let clubNow = null;
  function clubs(d, region, page) {
    const titles = AR().lib.allTitles(ig.career(), AR().shaped);
    const list = Object.values(d.teams).filter((x) => region === "all" || x.region === region).sort((a, b) => (titles[b.id] || 0) - (titles[a.id] || 0) || a.name.localeCompare(b.name));
    if (!list.length) return { left: { nodes: ig.empty("users", L("Keine Clubs in dieser Region", "No clubs in this region")) } };
    const box = h("div", { class: "g-detail" });
    const nodes = [];
    const pick = (i) => {
      clubNow = list[i].id;
      nodes.forEach((x, k) => x.classList.toggle("on", k === i));
      const past = teamOver(clubNow);
      box.replaceChildren(ig.panel(null, who(crest(list[i]), list[i].name, [AR().regionName(d, list[i].region)]), past ? clubKv(past) : null));
    };
    const at = Math.max(0, list.findIndex((x) => x.id === (clubNow == null ? d.userTeamId : clubNow)));
    list.forEach((x, i) => {
      const el = ig.tile({ key: "arc/club/" + x.id, i, first: i === at, art: ig.crest(ig.logo(x), x.abbrev || x.name), title: x.abbrev || x.name, sub: titles[x.id] ? h("span", { class: "st-champ" }, ctx.icon("trophy", 17), String(titles[x.id])) : AR().regionShort(d, x.region), run: () => toTeam(page, x.id), cls: x.id === d.userTeamId ? "st-me" : "" });
      el.addEventListener("focus", () => pick(i));
      el.addEventListener("mouseenter", () => ctx.input.pointer && pick(i));
      nodes.push(el);
    });
    pick(at);
    if (moving()) requestAnimationFrame(() => nodes[at].isConnected && nodes[at].scrollIntoView({ block: "center" }));
    return { left: { nodes: ig.scroll("arc/clubs" + region, ig.grid(5, nodes, "st-clubs")) }, right: { nodes: box } };
  }
  const KINDS = { worlds: "Worlds", major: "Major", open: "Open" };
  const clubKv = (x) => [
    ig.big([{ label: L("Titel", "Titles"), value: n0(x.titles), cls: x.titles ? "st-top" : "" }, { label: L("Finals", "Finals"), value: n0(x.finals) }, { label: L("Bester Rang", "Best rank"), value: x.bestWorldRank ? "#" + x.bestWorldRank : "–" }, { label: L("Saisons", "Seasons"), value: n0(x.seasons.length) }]),
    x.titles || x.duelTitles ? h("div", { class: "st-cups" }, Object.keys(KINDS).filter((k) => x.titleKinds[k]).map((k) => h("div", null, cup(k), h("b", null, x.titleKinds[k] + "×"), h("small", null, KINDS[k]))), x.duelTitles ? h("div", null, ctx.icon("medal", 60), h("b", null, x.duelTitles + "×"), h("small", null, "1v1 / 2v2")) : null) : null,
  ];
  function teamView(sub, part, page) {
    const x = AR() && teamOver(sub.id);
    const d = AR() && shaped(null);
    if (!x || !x.seasons.length) return { title: L("Club", "Club"), left: { nodes: ig.empty("info", L("Zu diesem Club steht nichts im Archiv", "Nothing about this club in the archive")) } };
    const rows = [];
    let i = 0;
    for (const s of x.seasons) {
      rows.push(h("div", { class: "g-hd st-year" }, h("b", null, SEASON(s.season) + (s.name !== x.name ? " · " + s.name : "")), h("span", null, [t(L("{n} Punkte", "{n} points"), { n: n0(s.points) }), s.regionRank ? `#${s.regionRank} ${t(L("Region", "region"))}` : "", s.worldRank ? `#${s.worldRank} ${t(L("Welt", "world"))}` : ""].filter(Boolean).join(" · "))));
      const y = shaped(s.season);
      for (const r of s.results.slice().reverse())
        rows.push(ig.row({ key: `tm/${s.season}/${r.key}/${i}`, i: i++, first: i === 1, art: r.place ? place(r.place) : ctx.icon("bracket", 28), title: AR().evName(r.name), sub: [r.mode !== 3 ? r.mode + "v" + r.mode : KINDS[r.kind] || "", r.names, AR().day(r.start, true)].filter(Boolean).join(" · "), side: [r.prize ? ctx.ui.money(r.prize) : r.place ? null : t(L("läuft", "on now")), chevron()], cls: r.place === 1 ? "st-won" : "", run: () => y && page.open({ kind: "event", season: s.season, key: r.key }) }));
      if (!s.results.length) rows.push(ig.line(L("Noch keine Resultate.", "No results yet."), "dim"));
    }
    const c = ig.career();
    const squad = d && d.current ? ig.list(c.players).filter((p) => p && p.teamId === sub.id && !p.retired).slice(0, 4) : [];
    const moved = ig.past && ig.past.on() ? ig.past.transfers(sub.id, page, "tm/" + sub.id) : null;
    return {
      title: x.name,
      sub: [AR().regionName(d, x.region), sub.id === c.userTeamId ? t(L("Dein Club", "Your club")) : ""].filter(Boolean).join(" · "),
      left: { title: L("Resultate", "Results"), nodes: ig.scroll("tm/" + sub.id, h("div", { class: "g-cards g-rows" }, rows)) },
      right: {
        title: L("Der Club", "The club"),
        nodes: ig.scroll(
          "tm/r" + sub.id,
          ig.panel(null, h("div", { class: "st-crest" }, crest(x)), clubKv(x)),
          squad.length && RS() ? h("div", { class: "g-panel g-glass mv st-squad" }, squad.map((p) => h("button", { class: "g-who", "data-focus-key": "tm/p/" + p.id, onclick: () => page.open({ kind: "player", id: p.id, name: p.name }) }, face(p.id, p.isUser), h("span", null, h("b", null, p.name), h("small", null, p.rating != null ? ig.rated(p) : ""))))) : null,
          moved
        ),
      },
    };
  }

  // ------------------------------------------------------------------ the record book

  const RB = () => RLC.records;
  let book = null;
  const askBook = async () => {
    const d = await RB().view();
    if (!d) throw new Error("no record book");
    return (book = d);
  };
  const isMine = (e) => !!book && ((e.pid != null && e.pid === book.userPlayerId) || (e.pid == null && e.tid != null && e.tid === book.userTeamId));
  const holderArt = (e, cls) => (e.pid != null || e.name ? face(e.pid, isMine(e), cls) : crest((book.teams || {})[e.tid] || e.tid));
  const holderRun = (e, page) => (e.pid != null && RS() ? () => page.open({ kind: "player", id: e.pid, name: e.name }) : e.tid != null && AR() ? () => toTeam(page, e.tid) : null);
  const records = deep(
    ig.own("records.main", {
      place: "career",
      title: L("Rekorde", "Records"),
      sub: (v) => (v ? t(L("{n} Spiele im Buch", "{n} games in the book"), { n: n0(v.games) }) : ""),
      when: () => !!RB() && !!ig.career(),
      load: askBook,
      every: 20000,
      sig: (v) => [v.games, v.books],
      parts: partsOf(() => records, () => RB().lib.GROUPS.map((g) => ({ id: g.id, title: g.label }))),
      view: viewOf((v, part, page) => {
        const items = RB().lib.CATS.filter((c) => c.group === part);
        const ld = ig.listDetail({
          id: "rec/" + part,
          items,
          key: (c) => c.id,
          row: (c) => {
            const top = (v.books[c.id] || [])[0];
            return { cls: ["st-tall", top && isMine(top) && "st-me"].filter(Boolean).join(" "), art: top ? holderArt(top) : ctx.icon("trophy", 34), title: t(c.label).replace(/ \((Karriere|career|Saison|season)\)$/i, ""), sub: top ? [RB().holderName(top), top.name && top.team].filter(Boolean).join(" · ") : L("Noch kein Rekord", "No record yet"), side: h("b", { class: "st-v big" }, top ? count(top.v, whole) : "–") };
          },
          detail: (c) => recordPanel(c, v.books[c.id] || [], page),
          run: (c) => (v.books[c.id] || []).length && page.open({ kind: "record", id: c.id }),
        });
        return { left: { nodes: ig.scroll("rec/" + part, ld.list) }, right: { nodes: ld.detail } };
      }),
    })
  );
  function recordPanel(c, list) {
    const top = list[0];
    if (!top) return [ig.panel(null, show(ctx.icon("trophy", 90), L("Noch frei", "Still open"), L("Noch niemand hat diesen Rekord aufgestellt.", "Nobody has set this record yet.")))];
    return [
      ig.panel(null, who(holderArt(top), RB().holderName(top), [RB().holderSub(top), RB().context(c, top)], null, "wrap"), h("div", { class: "st-record" }, h("b", null, n0(top.v)), h("span", null, t(c.unit)))),
      list.length > 1 ? ig.panel(L("Dahinter", "Behind"), h("div", { class: "st-lines" }, list.slice(1, 6).map((e, i) => h("div", { class: isMine(e) ? "me" : "" }, place(i + 2), holderArt(e), h("b", null, RB().holderName(e)), h("span", null, n0(e.v)))))) : null,
    ];
  }
  const NOTE = {
    game: L("Zählt die Serien deiner Region und der internationalen Turniere, ohne 1v1, 2v2 und WM.", "Counts the series of your region and the international events, without 1v1, 2v2 and the World Cup."),
    season: L("Zählt alle Spieler aller Regionen, auch zurückgetretene.", "Counts every player of every region, retired ones too."),
    team: L("Zählt alle Regionen: Serien, Titel und RLCS-Punkte.", "Counts every region: series, titles and RLCS points."),
  };
  function recordView(sub, part, page) {
    if (!book) {
      if (RB()) askBook().then(page.draw, () => {});
      return { title: L("Rekord", "Record"), left: { nodes: [] } };
    }
    const c = RB().lib.catById.get(sub.id);
    const list = book.books[sub.id] || [];
    const first = Math.max(0, list.findIndex((e, i) => sub.at === i));
    return {
      wide: true,
      title: t(c.label),
      sub: t(L("Die besten {n}", "The best {n}"), { n: list.length }),
      left: {
        nodes: ig.scroll(
          "rec/top/" + sub.id,
          h(
            "div",
            { class: "g-cards g-rows" },
            list.map((e, i) => ig.row({ key: "rec/top/" + i, i, first: i === first, art: [place(i + 1), holderArt(e)], cls: ["st-two st-slim", isMine(e) && "st-me"].filter(Boolean).join(" "), title: [RB().holderName(e), RB().holderSub(e)].filter(Boolean).join(" · "), sub: RB().context(c, e), side: [h("b", { class: "st-v" }, n0(e.v)), holderRun(e, page) ? chevron() : null], run: () => ((sub.at = i), (holderRun(e, page) || (() => {}))()) }))
          )
        ),
      },
      right: { nodes: list[0] ? ig.panel(null, show(holderArt(list[0]), RB().holderName(list[0]), RB().holderSub(list[0])), h("div", { class: "st-record" }, h("b", null, count(list[0].v, whole)), h("span", null, t(c.unit))), h("p", { class: "g-line dim st-note" }, t(NOTE[c.group === "match" ? "game" : c.group === "career" ? "season" : c.group]))) : ig.empty("trophy", L("Noch frei", "Still open")) },
    };
  }

  // ------------------------------------------------------------------ the awards

  const AW = () => RLC.awards;
  let awSeason = null;
  const awards = deep(
    ig.own("awards.history", {
      place: "won",
      title: L("Awards", "Awards"),
      sub: (v, part) => (!v ? "" : part === "decade" ? t(L("Saison {a} bis {b}", "Season {a} to {b}"), { a: v.rankings.decade.start, b: v.rankings.decade.end }) : part === "alltime" ? t(L("Alle Saisons", "All seasons")) : awSeason != null ? SEASON(awSeason) : SEASON(v.season)),
      when: () => !!AW() && !!ig.career(),
      load: () => AW().view(),
      every: 8000,
      sig: (v) => [v.season, v.pending, v.seasonOver, v.hasCurrent, v.seasons.length, awSeason],
      parts: partsOf(() => awards, () => [{ id: "seasons", title: L("Gewinner", "Winners") }, { id: "alltime", title: L("Ewige Rangliste", "All-time ranking") }, { id: "decade", title: L("Super Wheel d'Or", "Super Wheel d'Or") }]),
      view: viewOf((v, part, page) => {
        if (awSeason == null || !v.seasons.some((s) => s.season === awSeason)) awSeason = v.seasons.length ? v.seasons[0].season : null;
        const out = part === "alltime" ? allTime(v, page) : part === "decade" ? decade(v, page) : winners(v, page);
        const tools = part === "seasons" && v.seasons.length > 1 ? h("div", { class: "st-tools" }, filter("aw/season", "aux2", SEASON(awSeason), () => pickSeason(page))) : null;
        return { tools, ...out, bar: awardBar(v, part, page) };
      }),
      action(a, page) {
        if (a !== "aux2" || page.sub || page.part !== "seasons" || !page.v || page.v.seasons.length < 2) return false;
        pickSeason(page);
        return true;
      },
      hints: (v, part) => (!awards.sub && part === "seasons" && v.seasons.length > 1 ? [["aux2", L("Saison", "Season"), () => pickSeason(awards)]] : []),
    })
  );
  async function pickSeason(page) {
    const to = await choose(L("Saison", "Season"), page.v.seasons.map((s) => ({ id: s.season, title: SEASON(s.season) + (s.year ? " · " + s.year : "") + (s.winners.some((w) => w.u) ? " · " + t(L("mit dir", "with you")) : "") })), awSeason);
    if (to != null) (awSeason = to), page.draw();
  }
  /** the ceremony: the one that waits, the awards that are due, or the season on screen once more */
  function awardBar(v, part, page) {
    const say = (x) => [[x]];
    if (v.pending != null) return { say: say(t(L("Die Zeremonie wartet auf dich", "The ceremony is waiting for you"))), cta: { key: "aw/go", icon: "play", title: L("Zeremonie", "Ceremony"), sub: SEASON(v.pending), first: true, run: () => AW().openCeremony(v.pending) } };
    if (v.seasonOver && !v.hasCurrent)
      return {
        say: say(t(L("Die Saison ist vorbei", "The season is over"))),
        cta: { key: "aw/go", icon: "trophy", title: L("Awards vergeben", "Hand out awards"), sub: SEASON(v.season), first: true, run: () => page.do(async () => {
          const r = await AW().start();
          if (r && r.season != null && AW().ceremonyOn()) AW().openCeremony(r.season);
          return r;
        }) },
      };
    if (part !== "seasons" || awSeason == null) return null;
    return { say: say(t(L("Den Abend noch einmal erleben", "Live the evening once more"))), cta: { key: "aw/go", icon: "play", title: L("Zeremonie", "Ceremony"), sub: SEASON(awSeason), run: () => AW().openCeremony(awSeason) } };
  }
  const isWheel = (k) => k === "wheel" || k === "superwheel";
  function winners(v, page) {
    const s = v.seasons.find((x) => x.season === awSeason);
    const cats = v.cats.slice().sort((a, b) => Number(isWheel(b.key)) - Number(isWheel(a.key)) || (b.weight || 0) - (a.weight || 0));
    // nothing handed out yet: what there is to win
    if (!s) {
      const ld = ig.listDetail({
        id: "aw/cats",
        items: cats,
        key: (c) => c.key,
        row: (c) => ({ art: award(c.key), title: c.label, sub: c.desc }),
        detail: (c) => [ig.panel(null, show(award(c.key, "lg"), c.label, c.desc)), ig.panel(null, ig.line(L("Vergeben wird am Ende der Saison, wenn die Worlds und alle anderen Turniere vorbei sind.", "Handed out at the end of the season, once Worlds and every other event are over."), "dim"))],
      });
      return { left: { nodes: ig.scroll("aw/cats", ld.list) }, right: { nodes: ld.detail } };
    }
    const items = [];
    for (const c of cats) for (const w of s.winners.filter((x) => x.c === c.key)) items.push({ id: c.key + "/" + (w.r || ""), c, w });
    const line = (x) => (x.c.key === "regional" ? t(x.c.one || x.c.label) + " · " + AW().regionName(s, x.w) : t(x.c.label));
    const ld = ig.listDetail({
      id: "aw/win/" + s.season,
      items,
      key: (x) => x.id,
      row: (x) => ({ art: award(x.c.key), cls: x.w.u ? "st-me" : "", title: x.w.n, sub: line(x), side: x.c.key === "squad" ? crest(x.w.t) : x.w.p != null ? face(x.w.p, x.w.u) : null }),
      detail: (x) => [
        ig.panel(
          line(x),
          h("div", { class: "st-award" }, award(x.c.key, "lg"), x.c.key === "squad" ? crest(x.w.t) : face(x.w.p, x.w.u, "xl")),
          who(x.w.t != null ? crest(x.w.t) : ctx.icon("user", 30), x.w.n, [x.c.key === "squad" ? t(x.c.desc) : x.w.tm || ""], x.w.u ? you() : null, "flat"),
          h("p", { class: "g-line dim" }, x.c.key === "squad" ? "" : x.c.key === "rookie" && !s.imported && !v.seasons.some((q) => q.season < s.season) ? t(L("Erste Saison der Karriere: Spieler bis 21 Jahre", "First season of the career: players up to 21")) : t(x.c.desc), s.imported ? " · First Touch Awards" : "")
        ),
      ],
      run: (x) => (x.c.key === "squad" ? AR() && toTeam(page, x.w.t) : x.w.p != null && RS() && page.open({ kind: "player", id: x.w.p, name: x.w.n })),
    });
    return { left: { nodes: ig.scroll("aw/win/" + s.season, ld.list) }, right: { nodes: ld.detail } };
  }
  function allTime(v, page) {
    const r = v.rankings;
    const cat = Object.fromEntries(v.cats.map((c) => [c.key, c]));
    if (!r.allTime.length && !r.squads.length) return { left: { nodes: ig.empty("trophy", L("Noch keine Awards vergeben", "No awards handed out yet"), L("Die erste Rangliste gibt es nach der ersten Zeremonie.", "The first ranking comes with the first ceremony.")) } };
    const items = [...r.allTime.map((x, i) => ({ id: "p" + x.p, x, i })), ...(r.squads.length ? [{ id: "h", head: L("Team der Saison", "Squad of the Year") }, ...r.squads.map((x, i) => ({ id: "s" + x.t, x, i, squad: true }))] : [])];
    const best = [[L("Meiste Wheel d'Or", "Most Wheel d'Or"), r.records.wheel], [L("Meiste Golden Awards", "Most Golden awards"), r.records.golden], [L("Meiste Awards", "Most awards"), r.records.total]].filter((x) => x[1]);
    const ld = ig.listDetail({
      id: "aw/all",
      items,
      key: (x) => x.id,
      head: (x) => x.head,
      row: ({ x, i, squad }) => ({ art: [place(i + 1), squad ? crest(x.t) : face(x.p, x.u)], cls: ["st-two", x.u && "st-me"].filter(Boolean).join(" "), title: x.n, sub: squad ? "" : x.tm, side: h("b", { class: "st-v" }, squad ? x.wins + "×" : n0(x.pts)) }),
      detail: ({ x, squad }) => [
        ig.panel(
          null,
          who(squad ? crest(x.t) : face(x.p, x.u), x.n, [squad ? t(L("Team der Saison", "Squad of the Year")) : x.tm], h("span", { class: "st-rate" }, h("b", null, squad ? x.wins + "×" : n0(x.pts)), h("small", null, squad ? "" : t(L("Punkte", "Points"))))),
          squad ? null : h("div", { class: "st-cups" }, Object.entries(x.wins).sort((a, b) => ((cat[b[0]] || {}).weight || 0) - ((cat[a[0]] || {}).weight || 0)).slice(0, 8).map(([k, n]) => h("div", null, award(k), h("b", null, n + "×"), h("small", null, t((cat[k] && (cat[k].one || cat[k].label)) || k)))))
        ),
        best.length ? ig.panel(L("Bestmarken", "Best marks"), ig.kv(best.map(([l, b]) => [l, `${b.n} · ${b.v}×`]))) : null,
      ],
      run: ({ x, squad }) => (squad ? AR() && toTeam(page, x.t) : RS() && page.open({ kind: "player", id: x.p, name: x.n })),
    });
    return { left: { nodes: ig.scroll("aw/all", ld.list) }, right: { nodes: ld.detail } };
  }
  function decade(v, page) {
    const d = v.rankings.decade;
    const left = Math.max(0, d.end - d.season);
    const top = d.rows[0] ? d.rows[0].pts : 0;
    const info = ig.panel(
      null,
      show(award("superwheel", "lg"), L("Super Wheel d'Or", "Super Wheel d'Or"), L("Der Spieler des Jahrzehnts", "The player of the decade")),
      ig.meter(t(L("Saison {a} bis {b}", "Season {a} to {b}"), { a: d.start, b: d.end }), (d.season - d.start + 1) / (d.end - d.start + 1), left ? t(left === 1 ? L("Noch 1 Saison", "1 season to go") : L("Noch {n} Saisons", "{n} seasons to go"), { n: left }) : t(L("Vergabe diese Saison", "Handed out this season")), true)
    );
    if (!d.rows.length) return { left: { nodes: ig.empty("medal", L("Noch führt niemand", "Nobody leads yet"), L("Wer in diesem Jahrzehnt die meisten Awards holt, gewinnt.", "Whoever wins the most awards this decade takes it.")) }, right: { nodes: info } };
    const rows = d.rows.map((x, i) => ig.row({ key: "aw/dec/" + x.p, i, first: !i, art: [place(i + 1), face(x.p, x.u)], cls: ["st-two", x.u && "st-me"].filter(Boolean).join(" "), title: x.n, sub: x.tm, side: h("span", { class: "st-race" }, ig.track(top ? x.pts / top : 0, !i), h("b", { class: "st-v" }, n0(x.pts))), run: () => RS() && page.open({ kind: "player", id: x.p, name: x.n }) }));
    return { left: { nodes: ig.scroll("aw/dec", h("div", { class: "g-cards g-rows" }, rows)) }, right: { nodes: info } };
  }

  // ------------------------------------------------------------------ your way through the clubs

  const CH = () => RLC.careerHistory;
  const WHY = { current: L("Aktuell", "Current"), "sacked-now": L("Entlassen", "Sacked"), sacked: L("Entlassen", "Sacked"), offer: L("Angebot", "Offer"), transfer: L("Transfer", "Transfer"), released: L("Vertragsende", "Contract end"), left: L("Gewechselt", "Moved on") };
  const titles = (n) => (n === 0 ? t(L("Kein Titel", "No title")) : n === 1 ? t(L("1 Titel", "1 title")) : t(L("{n} Titel", "{n} titles"), { n }));
  const path = deep(
    ig.own("career-history.main", {
      place: "career",
      title: L("Laufbahn", "Career path"),
      sub: (v) => (v ? [t(v.clubs === 1 ? L("1 Club", "1 club") : L("{n} Clubs", "{n} clubs"), { n: v.clubs }), titles(v.titles), t(v.seasons.length === 1 ? L("1 Saison", "1 season") : L("{n} Saisons", "{n} seasons"), { n: v.seasons.length })].join(" · ") : ""),
      when: () => !!CH() && !!ig.career(),
      load: async () => (await CH().view()) || { stints: [], seasons: [], clubs: 0, titles: 0 },
      parts: partsOf(() => path, (v) => (v.stints.length ? [{ id: "clubs", title: L("Clubs", "Clubs") }, { id: "seasons", title: L("Saison für Saison", "Season by season") }] : [])),
      view: viewOf((v, part, page) => {
        if (!v.stints.length) return { left: { nodes: ig.empty("calendar", L("Deine Laufbahn beginnt hier", "Your career path starts here")) } };
        return part === "seasons" ? seasons(v, page) : stints(v, page);
      }),
    })
  );
  // an earlier season came from the game (it gives the window only its number first)
  RLC.events.on("game:history", () => {
    for (const p of [safe(() => mine), safe(() => world), safe(() => arc)]) if (p && ig.state.front === "tab/" + p.id) p.draw();
  });
  const sumOf = (s, k) => (s.record || []).reduce((n, r) => n + (Number(r[k]) || 0), 0);
  function stints(v, page) {
    const ld = ig.listDetail({
      id: "ch/club",
      card: true,
      items: v.stints.map((s, i) => ({ s, i })),
      key: (x) => String(x.i),
      row: ({ s }) => ({ art: crest(s), title: s.name, lines: [CH().dates(s), titles(s.titles.length)], side: s.reason === "current" ? ig.tag(WHY.current) : t(WHY[s.reason] || WHY.left), cls: ["st-club", s.reason === "current" ? "now" : "past"].join(" ") }),
      detail: ({ s }) => stintPanel(v, s),
      run: ({ i }) => page.open({ kind: "stint", i }),
    });
    return { left: { nodes: ig.scroll("ch/club", ld.list) }, right: { nodes: ld.detail } };
  }
  const bestOf = (s) => (CH().BEST || ["worlds", "major", "lcq", "open"]).filter((k) => s.best[k]).map((k) => ({ k, b: s.best[k] }));
  function stintPanel(v, s) {
    const best = bestOf(s);
    return [
      ig.panel(
        s.reason === "current" ? L("Dein Club", "Your club") : CH().reasonText(s),
        s.record && s.record.length
          ? ig.big([{ label: L("Serien", "Series"), value: n0(sumOf(s, "played")) }, { label: L("Gewonnen", "Won"), value: n0(sumOf(s, "won")) }, { label: L("Tore", "Goals"), value: n0(sumOf(s, "goals")) }, { label: "MVPs", value: n0(sumOf(s, "mvps")) }])
          : ig.big([{ label: L("Titel", "Titles"), value: n0(s.titles.length), cls: s.titles.length ? "st-top" : "" }, { label: L("Saisons", "Seasons"), value: n0(s.seasons.length) }])
      ),
      ig.panel(
        L("Titel", "Titles"),
        s.titles.length
          ? h("div", { class: "st-lines" }, s.titles.slice(-4).reverse().map((x) => h("div", null, h("span", { class: "st-mini" }, cup(x.kind) || ctx.icon("trophy", 26)), h("b", null, t({ en: x.name })), h("span", null, SEASON(x.season)))), s.titles.length > 4 ? h("div", { class: "dim" }, h("i"), h("b", null, t(L("und {n} weitere", "and {n} more"), { n: s.titles.length - 4 }))) : null)
          : ig.line(L("Noch keiner mit diesem Club.", "None with this club yet."), "dim")
      ),
      best.length ? ig.panel(L("Beste Resultate", "Best results"), ig.kv(best.slice(0, 3).map(({ k, b }) => [CH().kindName(k), CH().ordinal(b.place) + (b.times > 1 ? " · " + b.times + "×" : "")]))) : null,
    ];
  }
  function stintView(sub, part, page) {
    const v = path.v || { stints: [] };
    const s = v.stints[sub.i];
    if (!s) return { title: L("Club", "Club"), ...waiting() };
    const rows = [];
    let i = 0;
    const add = (o) => rows.push(ig.row({ ...o, i, first: !i, key: "ch/one/" + i++, run: o.run || (() => {}) }));
    rows.push(h("div", { class: "g-hd" }, t(L("Titel", "Titles"))));
    if (!s.titles.length) rows.push(ig.line(L("Noch keiner mit diesem Club.", "None with this club yet."), "dim"));
    for (const x of s.titles.slice().reverse()) add({ art: cup(x.kind) || ctx.icon("trophy", 30), cls: "st-won", title: t({ en: x.name }), sub: CH().kindName(x.type || x.kind), side: SEASON(x.season) });
    const best = bestOf(s);
    if (best.length) rows.push(h("div", { class: "g-hd" }, t(L("Beste Resultate", "Best results"))));
    for (const { k, b } of best) add({ art: place(b.place), title: CH().kindName(k), sub: t(L("{n}× gespielt", "played {n}×"), { n: b.played }), side: b.times > 1 ? b.times + "×" : "" });
    if (s.seasons.length) rows.push(h("div", { class: "g-hd" }, t(L("Saisons", "Seasons"))));
    for (const r of s.seasons) add(seasonRow(r, false));
    return {
      title: s.name,
      sub: [s.regionName, CH().dates(s)].filter(Boolean).join(" · "),
      left: { nodes: ig.scroll("ch/one/" + sub.i, h("div", { class: "g-cards g-rows" }, rows)) },
      right: {
        nodes: [
          ig.panel(
            null,
            h("div", { class: "st-crest" }, crest(s)),
            h("p", { class: "g-line st-mid" }, CH().reasonText(s)),
            s.record && s.record.length ? h("div", { class: "st-three" }, [["played", L("Serien", "Series")], ["won", L("Gewonnen", "Won")], ["goals", L("Tore", "Goals")], ["assists", L("Vorlagen", "Assists")], ["mvps", "MVPs"]].map(([k, l]) => h("div", null, h("small", null, text(l)), h("b", null, count(sumOf(s, k), whole))))) : null,
            AR() ? h("div", { class: "g-btns st-one" }, ig.btn2("ch/team", "users", L("Club im Archiv", "Club in the archive"), () => toTeam(page, s.clubId))) : null
          ),
        ],
      },
    };
  }
  const seasonRow = (r, club) => ({ art: club ? crest(r.clubId != null ? r.clubId : { name: r.club }) : ctx.icon("calendar", 28), title: SEASON(r.season), sub: [club ? r.club : "", r.done ? "" : t(L("läuft", "in progress"))].filter(Boolean).join(" · "), side: [h("span", { class: "st-soft" }, r.world ? `#${r.world} ${t(L("Welt", "world"))}` : ""), h("b", { class: "st-v" }, t(L("{n} Pkt.", "{n} pts"), { n: n0(r.points || 0) }))] });
  function seasons(v, page) {
    const ld = ig.listDetail({
      id: "ch/season",
      items: v.seasons,
      key: (r) => String(r.season) + (r.clubId || ""),
      row: (r) => ({ ...seasonRow(r, true), cls: r.done ? "" : "st-live" }),
      detail: (r) => {
        const st = r.stats;
        return [
          ig.panel(null, who(crest(r.clubId != null ? r.clubId : { name: r.club }), r.club || "–", [SEASON(r.season)]), ig.big([{ label: L("Welt", "World"), value: r.world ? "#" + r.world : "–", cls: r.world && r.world <= 3 ? "st-top" : "" }, { label: L("Region", "Region"), value: r.region ? "#" + r.region : "–", cls: r.region && r.region <= 3 ? "st-top" : "" }, { label: L("Punkte", "Points"), value: n0(r.points || 0) }])),
          v.type === "player" && st ? ig.panel(L("Deine Zahlen", "Your numbers"), h("div", { class: "st-three" }, ["games", "wins", "goals", "assists", "saves", "mvps"].map((k) => h("div", null, h("small", null, t(LONG[k])), h("b", null, n0(st[k] || 0)))))) : null,
        ];
      },
      run: (r) => AR() && r.clubId != null && toTeam(page, r.clubId),
    });
    return { left: { nodes: ig.scroll("ch/season", ld.list) }, right: { nodes: ld.detail } };
  }

  // the pages inside the pages
  const SUBS = {
    player: { view: playerView, parts: () => PLAYER_PARTS() },
    team: { view: teamView },
    event: { view: eventView },
    record: { view: recordView },
    stint: { view: stintView },
  };
};
