"use strict";

/**
 * The tools of the settings: the editor (players, teams, you) and the bot presets. Both are lists of values: left and
 * right change the selected one, L1/R1 take a big step where a page has no parts, a press opens the choice or a field.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.kit) return;
  const { h, L, t, text, safe } = ig;
  const { deep, face, crest, place, who, show, filter, choose } = ig.kit;

  const n0 = (n) => Number(n || 0).toLocaleString(ctx.i18n.language() === "de" ? "de-CH" : "en-US");
  const money = (n) => ctx.ui.money(n, { full: true });
  const chevron = () => ctx.icon("chevron", 24);
  const soft = (x) => h("em", { class: "tl-soft" }, text(x));
  const tag = (x) => h("em", { class: "st-you" }, text(x));

  // ------------------------------------------------------------------ values

  /**
   * @typedef {{ id: string, head?: any, label?: any, sub?: any, art?: any, about?: any, type?: "num"|"pick"|"switch"|"text"|"color"|"go", value?: any, set?: (v: any) => void,
   *   min?: number, max?: number, step?: number, jump?: number, amount?: boolean, fmt?: (v: any) => string, options?: { value: any, label: any }[], run?: () => void,
   *   side?: any, off?: boolean, more?: () => any, cls?: string, long?: number, hold?: any, find?: (q: string) => Promise<{ value: string, sub?: string }[]> }} Value
   */

  /** the selected value and the key of its row @type {{ x: Value, key: string } | null} */
  let now = null;
  let held = { key: "", at: 0, n: 0 };

  const labelOf = (x) => {
    const o = (x.options || []).find((y) => y.value === x.value);
    return o ? String(text(o.label)) : "–";
  };
  /** colours to walk through with left and right; any other one is typed */
  const swatch = (hex) => h("em", { class: "tl-paint", style: { background: hex } });
  const shown = (x) => (x.type === "color" ? String(x.value).toUpperCase() : x.type === "switch" ? t(x.value ? L("An", "On") : L("Aus", "Off")) : x.type === "pick" ? labelOf(x) : x.fmt ? x.fmt(x.value) : x.type === "text" ? String(x.value || "–") : n0(x.value));

  function step(x, n, big) {
    if (x.off) return;
    if (x.type === "switch") return x.value === n > 0 ? null : x.set(n > 0);
    if (x.type === "pick") {
      const i = x.options.findIndex((o) => o.value === x.value);
      return x.set(x.options[(i + n + x.options.length) % x.options.length].value);
    }
    if (x.type === "color") {
      const i = ig.PAINT.indexOf(String(x.value).toLowerCase());
      return x.set(ig.PAINT[(Math.max(i, n > 0 ? -1 : 0) + n + ig.PAINT.length) % ig.PAINT.length]);
    }
    if (x.type !== "num") return;
    // a held arrow gets faster on the big numbers
    const at = Date.now();
    held = held.key === x.id && at - held.at < 220 ? { key: x.id, at, n: held.n + 1 } : { key: x.id, at, n: 0 };
    const by = big ? x.jump || x.step || 1 : held.n > 12 && x.long ? x.long : x.step || 1;
    const v = Math.max(x.min, Math.min(x.max, Math.round((Number(x.value) + n * by) * 1000) / 1000));
    if (v !== x.value) x.set(v);
  }
  async function press(x) {
    if (x.off) return;
    if (x.type === "go") return x.run && x.run();
    if (x.type === "switch") return x.set(!x.value);
    if (x.type === "pick") {
      if (x.options.length <= 3) return step(x, 1);
      const v = await choose(x.label, x.options.map((o) => ({ id: o.value, title: o.label })), x.value);
      return v == null ? null : x.set(v);
    }
    if (x.type === "color") return ig.paint({ title: x.label, value: x.value, set: x.set });
    write(x);
  }
  /** a text or an exact number, typed in a small window; x.find: names that fit are offered below */
  function write(x) {
    const num = x.type === "num";
    const input = h("input", { class: "ig-in", type: num ? "number" : "text", maxlength: x.max && !num ? x.max : null, value: x.value == null ? "" : String(x.value), placeholder: x.hold ? t(x.hold) : "" });
    const save = () => {
      if (!num) return x.set(input.value.trim());
      const v = Number(input.value);
      if (input.value !== "" && Number.isFinite(v)) x.set(Math.max(x.min, Math.min(x.max, v)));
    };
    const offers = x.find ? h("div", { class: "g-cards g-rows tl-offers" }) : null;
    let asked = 0;
    const offer = () => {
      const mine = ++asked;
      const q = input.value.trim();
      setTimeout(async () => {
        if (mine !== asked) return;
        const list = q ? await x.find(q).catch(() => []) : [];
        if (mine === asked) offers.replaceChildren(...list.slice(0, 5).map((n, i) => ig.row({ key: "tl/offer/" + i, i, title: n.value, sub: n.sub, run: () => (x.set(n.value), o.close()) })));
      }, 200);
    };
    if (offers) input.addEventListener("input", offer);
    const o = ctx.ui.overlay({
      title: x.label,
      text: num ? t(L("Von {a} bis {b}", "From {a} to {b}"), { a: x.fmt ? x.fmt(x.min) : n0(x.min), b: x.fmt ? x.fmt(x.max) : n0(x.max) }) : x.about,
      render: (el) => el.append(h("div", { class: "ig-lay-in" }, input), offers || ""),
      buttons: [{ label: L("Übernehmen", "Apply"), kind: "primary", onClick: save }, { label: L("Abbrechen", "Cancel") }],
    });
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      save();
      o.close();
    });
    setTimeout(() => (input.focus(), input.select()), 60);
  }

  const share = (x) => (x.max > x.min ? (x.value - x.min) / (x.max - x.min) : 0);
  function knob(x) {
    if (x.side !== undefined) return x.side;
    if (x.type === "go") return chevron();
    if (x.type === "switch") return h("i", { class: ["s-switch", x.value && "on"] });
    if (x.type === "text") return h("span", { class: "s-pick" }, h("b", null, shown(x)), h("i", { class: "r" }));
    const arrows = (...c) => h("span", { class: "s-pick tl-val" }, h("i", { class: "l" }), c, h("i", { class: "r" }));
    if (x.type === "color") return arrows(swatch(x.value), h("b", { class: "tl-n" }, shown(x)));
    return x.type === "num" && !x.amount ? arrows(ig.track(share(x)), h("b", { class: "tl-n" }, shown(x))) : arrows(h("b", null, shown(x)));
  }
  /** what the selected value is and does */
  function about(x) {
    return ig.panel(
      null,
      h("div", { class: "tl-now" }, h("span", null, text(x.label)), h("b", { class: x.type === "num" || (x.type !== "text" && shown(x).length < 9) ? "" : "small" }, shown(x))),
      x.type === "num" && !x.amount ? h("div", { class: "tl-range" }, h("small", null, x.fmt ? x.fmt(x.min) : n0(x.min)), ig.track(share(x)), h("small", null, x.fmt ? x.fmt(x.max) : n0(x.max))) : null,
      x.type === "color" ? h("div", { class: "tl-big-paint", style: { background: x.value } }) : null,
      x.about ? h("p", { class: "s-text" }, text(x.about)) : null
    );
  }
  /** a list of values, and the panel that follows it @param {Value[]} items */
  function values(id, items, more, above) {
    const ld = ig.listDetail({
      id,
      items: items.filter(Boolean),
      key: (x) => x.id,
      head: (x) => x.head,
      onPick: (x) => (now = { x, key: `${id}/${x.id}` }),
      row: (x) => ({ title: x.label, sub: x.sub, art: x.art, side: knob(x), cls: ["tl-row", x.off && "s-off", x.cls].filter(Boolean).join(" "), run: () => press(x) }),
      detail: (x) => (x.more ? x.more() : about(x)),
    });
    return { left: { nodes: ig.scroll(id, ld.list) }, right: { nodes: above ? [h("div", { class: "tl-top" }, above), ld.detail] : [ld.detail, more || null] } };
  }
  /** left and right (and L1/R1 where they are free) on the selected value */
  function turn(a, page, jumps) {
    const el = ctx.focus.current;
    if (!now || !el || el.getAttribute("data-focus-key") !== now.key || page.v == null) return false;
    const x = now.x;
    if (a === "left" || a === "right") {
      if (!x.type || x.type === "go" || x.type === "text") return false;
      step(x, a === "right" ? 1 : -1);
      return true;
    }
    if (jumps && (a === "pagePrev" || a === "pageNext") && x.type === "num") {
      step(x, a === "pageNext" ? 1 : -1, true);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ the form of a club (editor and "My world")

  const PLACES = 5;
  /** an empty club, or one to change @param {any} [o] */
  const clubDraft = (o) => ({
    was: o ? o.name : null, name: (o && o.name) || "", tag: (o && o.tag) || "", region: (o && o.region) || "eu", coach: (o && o.coach) || "", also: false, url: null,
    c1: (o && o.colors && o.colors[0]) || "#3a7bd5", c2: (o && o.colors && o.colors[1]) || "#f2c14e",
    places: Array.from({ length: PLACES }, (_, i) => ((r) => ({ handle: r.handle || "", rating: r.rating == null ? null : r.rating, known: r.handle && !r.new ? {} : null }))((o && o.roster && o.roster[i]) || {})),
  });
  /** what the main part takes */
  const clubData = (d) => ({ name: d.name, tag: d.tag, region: d.region, colors: [d.c1, d.c2], coach: d.coach, roster: d.places.filter((p) => p.handle).map((p) => ({ handle: p.handle, rating: p.known ? null : p.rating })) });
  /**
   * @param {any} d the draft
   * @param {{ regions: { value: string, label: any }[], find: (q: string) => Promise<{ value: string, sub: string }[]>, top: number, draw: () => void }} o
   * @returns {any[]} values
   */
  function clubValues(d, o) {
    const put = (k) => (v) => ((d[k] = v), o.draw());
    const GUESS = 70;
    const player = (p, i) => {
      const n = i + 1;
      const fresh = p.handle && !p.known;
      return [
        {
          id: "p" + n, type: "text", max: 24, label: t(L("Spieler {n}", "Player {n}"), { n }), value: p.handle, find: o.find, hold: i < 3 ? L("Pflicht", "Required") : L("Optional", "Optional"),
          sub: p.handle ? (fresh ? L("Neuer Spieler", "New player") : (p.known && p.known.sub) || "") : i < 3 ? L("Pflicht", "Required") : L("Optional", "Optional"),
          about: L("Ein bekannter Name holt diesen Spieler in den Club, ein neuer Name wird ein neuer Spieler.", "A known name brings that player to the club, a new name becomes a new player."),
          set: async (v) => {
            p.handle = v;
            p.known = null;
            o.draw();
            const list = v ? await o.find(v).catch(() => []) : [];
            if (p.handle !== v) return;
            p.known = list.find((x) => x.value.toLowerCase() === v.toLowerCase()) || null;
            if (p.known) p.handle = p.known.value;
            o.draw();
          },
        },
        fresh ? { id: "r" + n, type: "num", min: 40, max: o.top, step: 1, jump: 5, label: t(L("Rating von {name}", "Rating of {name}"), { name: p.handle }), value: p.rating == null ? GUESS : p.rating, sub: p.rating == null ? L("Automatisch: das Spiel schätzt es", "Automatic: the game estimates it") : "", fmt: String, set: (v) => ((p.rating = v), o.draw()) } : null,
      ];
    };
    return [
      { id: "name", type: "text", max: 32, label: L("Name", "Name"), value: d.name, set: put("name") },
      { id: "tag", type: "text", max: 4, label: L("Kürzel", "Tag"), value: d.tag, hold: L("Leer: aus dem Namen", "Empty: from the name"), about: L("2 bis 4 Buchstaben oder Zahlen. Leer: aus dem Namen.", "2 to 4 letters or numbers. Empty: from the name."), set: (v) => put("tag")(v.toUpperCase()) },
      { id: "region", type: "pick", label: L("Region", "Region"), options: o.regions, value: d.region, set: put("region") },
      { id: "c1", type: "color", label: L("Farbe 1", "Colour 1"), value: d.c1, set: put("c1") },
      { id: "c2", type: "color", label: L("Farbe 2", "Colour 2"), value: d.c2, set: put("c2") },
      { id: "coach", type: "text", max: 24, label: L("Coach", "Coach"), value: d.coach, hold: L("Optional", "Optional"), sub: L("Optional", "Optional"), set: put("coach") },
      { id: "hp", head: L("Kader: 3 bis 5 Spieler", "Roster: 3 to 5 players") },
      ...d.places.flatMap(player),
    ];
  }
  // "My world" (p-world.js) is made of the same rows
  ig.tools = { values, turn, write, first, clubDraft, clubData, clubValues, chevron };

  /** the first data of a page: then its list is there, and the selection goes to it */
  async function first(page, load) {
    const fresh = page.v == null;
    const v = await load();
    if (fresh) setTimeout(() => page.start(), 30);
    return v;
  }

  // ------------------------------------------------------------------ the editor

  const ED = () => RLC.editor;
  /** what the editor knows; players live once in `people`, the lists hold their ids */
  const E = { teams: null, ranked: null, team: null, ids: [], found: null, q: "", people: new Map() };
  let rev = 0;
  let last = "";
  const waiting = new Map();

  function keep(p, extra) {
    const was = E.people.get(p.id) || {};
    E.people.set(p.id, Object.assign(was, p, extra));
    return p.id;
  }
  async function loadPlayers() {
    const id = E.team;
    const r = await ED().invoke("players", { teamId: id });
    if (id === E.team) E.ids = r && r.ok ? r.players.map((p) => keep(p)) : [];
  }
  async function loadEditor() {
    // a value on its way is newer than what comes back
    if (waiting.size) return E;
    const r = await ED().invoke("teams");
    if (!r || !r.ok) throw new Error("teams");
    const ranked = r.manager ? null : await ED().invoke("ranked").catch(() => null);
    if (waiting.size) return E;
    E.teams = r;
    E.ranked = ranked;
    if (r.user) keep(r.user);
    if (E.team == null || (E.team !== -1 && !r.teams.some((x) => x.id === E.team))) E.team = r.own != null ? r.own : r.teams[0] ? r.teams[0].id : -1;
    await loadPlayers();
    const s = JSON.stringify([r, ranked, E.ids.map((id) => E.people.get(id))]);
    if (s !== last) rev++;
    last = s;
    return E;
  }
  const drawEditor = () => (rev++, editor.draw());
  /** shows at once, is stored a moment later: a held arrow does not save twenty times */
  function later(key, run) {
    clearTimeout(waiting.get(key));
    const timer = setTimeout(async () => {
      let r = null;
      try {
        r = await run();
      } catch (e) {
        ctx.log.warn("editor: " + e.message);
      }
      const newest = waiting.get(key) === timer;
      if (newest) waiting.delete(key);
      if (!r || !r.ok) {
        ctx.ui.toast(t(L("Das ging nicht.", "That did not work.")), "error");
        return void editor.load();
      }
      if (newest) take(r);
      safe(() => ED().gameLater());
      drawEditor();
    }, 280);
    waiting.set(key, timer);
    drawEditor();
  }
  function take(r) {
    for (const k of ["trust", "strikes"]) if (r[k] != null) E.teams[k] = r[k];
    if (r.player) keep(r.player);
    if (r.team) Object.assign(E.teams.teams.find((x) => x.id === r.team.id) || {}, r.team);
    if (r.wallet != null) E.teams.wallet = r.wallet;
    if (r.mate && E.teams.mates) Object.assign(E.teams.mates.find((x) => x.id === r.mate.id) || {}, r.mate);
  }
  const store = (kind, id, field, value) => later([kind, id, field].join("/"), () => ED().invoke("set", { kind, id, field, value }));

  let typing = 0;
  let seq = 0;
  function search(q) {
    E.q = q;
    clearTimeout(typing);
    const mine = ++seq;
    typing = setTimeout(async () => {
      if (editor.part === "players" && q) {
        const r = await ED().invoke("search", { q }).catch(() => null);
        if (mine !== seq) return;
        E.found = r && r.ok ? r.players.map((p) => keep(p, { team: p.team })) : [];
      } else E.found = null;
      drawEditor();
      typeOn();
    }, 220);
  }
  function typeOn() {
    const f = ig.root.querySelector(".ig-screen:not(.out) .tl-find");
    if (!f) return;
    f.focus();
    f.setSelectionRange(f.value.length, f.value.length);
  }
  const finder = (hint) => h("input", { class: "ig-in st-find tl-find", type: "text", maxlength: 32, value: E.q, placeholder: t(hint), "data-focus-key": "ed/find", oninput: (e) => search(e.target.value.trim()) });

  const teamById = (id) => E.teams.teams.find((x) => x.id === id) || null;
  const teamName = (id) => (id === -1 || id == null ? t(L("Vereinslos", "Free agent")) : (teamById(id) || { name: "–" }).name);
  const signed = (v) => (v > 0 ? "+" + v : v < 0 ? "−" + Math.abs(v) : "0");
  const line = (p) => [teamName(p.teamId), t(L("{n} Jahre alt", "{n} years old"), { n: p.age })];

  /** a player's numbers in one look */
  const card = (p) =>
    ig.panel(
      null,
      who(face(p.id, p.isUser), p.name, line(p), h("div", { class: "st-rate" }, h("b", null, String(p.rating)), h("small", null, t(L("Rating", "Rating"))))),
      h("div", { class: "st-three" }, [
        [L("Potenzial", "Potential"), p.potential],
        [L("Form", "Form"), signed(p.form)],
        [L("Moral", "Morale"), p.morale],
      ].map(([a, b]) => h("div", null, h("small", null, t(a)), h("b", null, String(b))))),
      ig.kv([[L("Follower", "Followers"), n0(p.followers)]])
    );

  function playerValues(p) {
    const top = E.teams.manager ? 95 : 99;
    const one = (field, label, min, max, jump, text, fmt) => ({
      id: field, type: "num", label, about: text, min, max, step: 1, jump, fmt: fmt || String, value: p[field],
      set: (v) => {
        p[field] = v;
        // the game keeps the potential at least as high as the rating
        if (field === "rating" && p.potential < v) p.potential = v;
        if (field === "potential" && v < p.rating) p.potential = p.rating;
        store("player", p.id, field, v);
      },
    });
    const wallet = p.isUser && E.teams.wallet != null;
    return [
      {
        id: "club", type: "go", art: p.teamId === -1 ? ctx.icon("user", 30) : crest(p.teamId), label: L("Club wechseln", "Change club"), sub: teamName(p.teamId), run: () => move(p),
        more: () => ig.panel(null, show(p.teamId === -1 ? ctx.icon("user", 110) : crest(p.teamId), teamName(p.teamId), L("Ohne Ablöse, der Vertrag bleibt.", "No fee, the contract stays."))),
      },
      { id: "name", type: "text", max: 24, label: L("Name", "Name"), value: p.name, set: (v) => v && v !== p.name && change("player.change", { id: p.id, what: "name", value: v }) },
      { id: "nation", type: "go", art: flag(p.nation), label: L("Land", "Country"), sub: nationName(p.nation), run: () => pickNation(p.nation).then((v) => v && v !== p.nation && change("player.change", { id: p.id, what: "nation", value: v })), more: () => ig.panel(null, show(flag(p.nation), nationName(p.nation))) },
      { id: "hs", head: L("Stärke", "Strength") },
      one("rating", L("Rating", "Rating"), 40, top, 5, L("Die Stärke im Spiel und in Rocket League.", "The strength in the game and in Rocket League.")),
      one("potential", L("Potenzial", "Potential"), 40, top, 5, L("Bis wohin sich der Spieler entwickeln kann.", "How far the player can develop.")),
      one("age", L("Alter", "Age"), 16, 40, 5),
      p.xp == null ? null : one("xp", L("Erfahrung", "Experience"), 0, 999, 100, L("Bei 1000 steigt dein Rating um einen Punkt.", "At 1000 your rating goes up by one point.")),
      one("form", L("Form", "Form"), -5, 5, 2, null, signed),
      one("morale", L("Moral", "Morale"), 0, 100, 10),
      { ...one("out", L("Verletzt, Tage", "Injured, days"), 0, 180, 7, L("So lange fällt er aus. 0: er ist fit.", "This is how long he is out. 0: he is fit.")), set: (v) => ((p.out = v), later("out/" + p.id, () => ED().invoke("player.change", { id: p.id, what: "out", value: v }))) },
      { id: "hc", head: L("Vertrag und Geld", "Contract and money") },
      p.teamId === -1 ? null : one("contractSeasons", L("Vertrag, Saisons", "Contract, seasons"), 1, 6, 1),
      { ...one("wage", L("Lohn pro Woche", "Wage a week"), 0, 10000000, 1000, null, money), amount: true, step: 50, long: 500 },
      p.isUser ? null : { id: "role", type: "pick", amount: true, label: L("Rolle", "Role"), about: L("Ein Ersatzspieler ist nicht unzufrieden, wenn er nicht spielt.", "A substitute is not unhappy when he does not play."), options: [{ value: "starter", label: L("Will spielen", "Wants to play") }, { value: "sub", label: L("Ersatz", "Substitute") }], value: p.role, set: (v) => ((p.role = v), later("role/" + p.id, () => ED().invoke("player.change", { id: p.id, what: "role", value: v }))) },
      { ...one("followers", L("Follower", "Followers"), 0, 50000000, 100000, null, n0), amount: true, step: 1000, long: 10000 },
      wallet ? { id: "wallet", type: "num", label: L("Kontostand", "Balance"), amount: true, min: -1000000, max: 1000000000, step: 1000, long: 10000, jump: 100000, fmt: money, value: E.teams.wallet, set: (v) => ((E.teams.wallet = v), store("wallet", 0, "balance", v)) } : null,
      // another player's ranked MMR (your own is under "You")
      ...(p.ranked && !p.isUser
        ? [
            { id: "hmmr", head: L("Ranked-MMR", "Ranked MMR") },
            ...[1, 2, 3].map((mode) => {
              const m = p.ranked[mode] || {};
              const v = m.mmr == null ? 600 : m.mmr;
              return {
                id: "mmr" + mode, type: "num", art: rankPic(m), label: `${mode}v${mode}`, sub: rankText(m), min: 0, max: 3000, step: 5, long: 20, jump: 100, value: v, fmt: String,
                set: (x) => ((p.ranked[mode] = { ...m, mmr: x }), store("player", p.id, "mmr" + mode, x)),
                more: () => ig.panel(`${mode}v${mode}`, show(rankPic(m), rankText(m), `${v} MMR`), h("p", { class: "s-text tl-mid" }, t(L("So stark spielt er ab jetzt in Ranked. Sein Rating im Team bleibt, wie es ist.", "This is how strong he plays in ranked from now on. His rating in the team stays as it is.")))),
              };
            }),
          ]
        : []),
      ...["season", "career"].flatMap((box) => [
        { id: "h" + box, head: box === "season" ? L("Diese Saison", "This season") : L("Frühere Saisons", "Earlier seasons") },
        ...Object.keys(STAT).map((k) => ({
          id: `${box}.${k}`, type: "num", amount: true, label: STAT[k], min: 0, max: 99999, step: 1, long: 10, jump: 25, value: (p[box] || {})[k] || 0,
          set: (v) => ((p[box] = Object.assign(p[box] || {}, { [k]: v })), store("player", p.id, `${box}.${k}`, v)),
        })),
      ]),
      p.isUser ? null : { id: "hx", head: L("Aus der Karriere", "Out of the career") },
      p.isUser ? null : { id: "remove", type: "go", art: ctx.icon("trash", 30), label: L("Spieler entfernen", "Remove player"), sub: L("Alte Resultate bleiben, du kannst ihn zurückholen", "Old results stay, you can bring him back"), run: () => removePlayer(p), more: () => card(p) },
    ].filter(Boolean);
  }
  const STAT = { games: L("Spiele", "Games"), wins: L("Siege", "Wins"), losses: L("Niederlagen", "Losses"), goals: L("Tore", "Goals"), assists: L("Vorlagen", "Assists"), saves: L("Paraden", "Saves"), shots: L("Schüsse", "Shots"), mvps: L("MVPs", "MVPs") };
  const nationName = (n) => (n ? String(safe(() => ctx.game.get("nationText")(n), n) || n) : "–");
  function flag(n) {
    const src = n && ((ctx.game.snapshot() || {}).flags || {})[n];
    return src ? h("img", { src: "flags/" + encodeURI(src), alt: "" }) : ctx.icon("globe", 30);
  }
  const pickNation = (now) => pick(L("Welches Land?", "Which country?"), (E.teams.nations || []).map((n) => ({ id: n, title: nationName(n), find: n, art: () => flag(n) })).sort((a, b) => a.title.localeCompare(b.title)), { now, hint: L("Land suchen", "Search a country") });
  async function removePlayer(p) {
    if (!(await ig.more.ask(t(L("{name} entfernen?", "Remove {name}?"), { name: p.name }), t(L("Er spielt für niemanden mehr. Seine früheren Resultate bleiben, und du kannst ihn unter «Spieler» wieder zurückholen.", "He plays for nobody any more. His past results stay, and you can bring him back under \"Players\".")), t(L("Entfernen", "Remove")), true))) return;
    const r = await change("player.remove", { id: p.id });
    if (!r) return;
    ctx.ui.toast(t(L("{name} ist nicht mehr dabei.", "{name} is out of the career."), { name: p.name }) + signedOn(r), "success");
    editor.sub = null;
    drawEditor();
  }

  function playersView(page) {
    const searching = E.found != null && E.q;
    const ids = searching ? E.found : E.ids;
    const input = finder(L("Spieler suchen, alle Teams", "Search players, every team"));
    const gone = !searching && E.team === -1 ? E.teams.removed || [] : [];
    const tools = h("div", { class: "st-tools" }, h("button", { class: "g-btn2 st-filter", "data-focus-key": "ed/newplayer", onclick: () => newPlayer(page) }, ctx.icon("plus", 20), h("span", null, t(L("Neuer Spieler", "New player")))), filter("ed/team", "aux2", E.team === -1 ? L("Vereinslose", "Free agents") : teamName(E.team), () => pickTeam(page)));
    if (!ids.length && !gone.length) return { tools, left: { nodes: [input, ig.empty("users", searching ? L("Kein Spieler mit diesem Namen", "No player with that name") : L("Keine Spieler", "No players"))] } };
    const ld = ig.listDetail({
      id: "ed/players" + (searching ? "/find" : E.team),
      items: [...ids.map((id) => E.people.get(id)).filter(Boolean), ...(gone.length ? [{ id: "gone", head: L("Entfernte Spieler", "Removed players") }] : []), ...gone.map((x) => ({ ...x, gone: true }))],
      key: (p) => String(p.id),
      head: (p) => p.head,
      row: (p) => p.gone ? { art: face(p.id), title: p.name, side: soft(L("Zurückholen", "Bring back")) } : ({
        art: face(p.id, p.isUser),
        cls: p.isUser ? "st-me" : "",
        title: p.name,
        sub: [searching ? teamName(p.teamId) : "", t(L("Potenzial {p} · {a} Jahre", "Potential {p} · age {a}"), { p: p.potential, a: p.age })].filter(Boolean).join(" · "),
        side: [h("b", { class: "st-v" }, String(p.rating)), chevron()],
      }),
      detail: (p) => (p.gone ? ig.panel(null, show(face(p.id), p.name, L("Dieser Spieler ist nicht mehr dabei. Zurück kommt er als Free Agent.", "This player is out of the career. He comes back as a free agent."))) : card(p)),
      run: (p) => (p.gone ? change("player.back", { id: p.id }).then((r) => r && ctx.ui.toast(t(L("{name} ist zurück.", "{name} is back."), { name: p.name }), "success")) : page.open({ kind: "player", id: p.id })),
    });
    return { tools, left: { nodes: [input, h("div", { class: "st-short" }, ig.scroll("ed/players" + (searching ? "/find" : E.team), ld.list))] }, right: { nodes: ld.detail } };
  }
  async function pickTeam(page) {
    const id = await pickClub(L("Spieler von welchem Team?", "Players of which team?"), E.teams.teams, { now: E.team, free: t(L("Vereinslose ({n})", "Free agents ({n})"), { n: E.teams.free }) });
    if (id != null) toPlayers(page, id);
  }
  // ------------------------------------------------------------------ clubs: change, move a player, new, deleted

  /** the region the last choice was made in: the next one starts there */
  let lastGroup = "";
  /**
   * Choose from a long list: a search field, tabs (the regions) and the list, in one window.
   * @param {any} title @param {{ id: any, title: string, sub?: any, art?: () => any, side?: any, group?: string, find?: string }[]} items
   * @param {{ groups?: { id: string, title: any }[], now?: any, group?: string, hint?: any }} [o]
   * @returns {Promise<any>} the id, null when closed
   */
  function pick(title, items, o = {}) {
    return new Promise((resolve) => {
      const groups = o.groups && o.groups.length > 1 ? [{ id: "", title: L("Alle", "All") }, ...o.groups] : [];
      let at = groups.some((g) => g.id === (o.group == null ? lastGroup : o.group)) ? (o.group == null ? lastGroup : o.group) : "";
      let q = "";
      const list = h("div", { class: "g-cards g-rows tl-pick-list" });
      const tabs = h("div", { class: "ig-seg tl-pick-tabs" });
      const input = h("input", { class: "ig-in", type: "text", maxlength: 32, placeholder: t(o.hint || L("Suchen …", "Search …")), "data-focus-key": "tl/pick/find", oninput: () => ((q = plain(input.value)), draw()) });
      const plain = (/** @type {any} */ x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
      function draw() {
        tabs.replaceChildren(...groups.map((g) => h("button", { class: g.id === (q ? "" : at) ? "on" : "", "data-focus-key": "tl/pick/g/" + g.id, onclick: () => turnTo(g.id) }, text(g.title))));
        // a search looks everywhere: who types a name does not have to know the region
        const fits = items.filter((x) => (q ? plain(x.title).includes(q) || plain(x.find).includes(q) : !at || x.group === at || x.group === "*"));
        if (q) fits.sort((a, b) => Number(plain(b.title).startsWith(q)) - Number(plain(a.title).startsWith(q)));
        list.replaceChildren(...(fits.length ? fits.map((x, i) => ig.row({ key: "tl/pick/" + x.id, i, art: x.art ? x.art() : null, title: x.title, sub: x.sub, side: x.id === o.now ? tag(L("Aktuell", "Current")) : x.side, on: x.id === o.now, first: i === 0, run: () => win.close(x.id) })) : [ig.empty("info", L("Nichts gefunden", "Nothing found"))]));
        list.scrollTop = 0;
      }
      function turnTo(id) {
        at = id;
        if (o.group == null) lastGroup = id;
        input.value = q = "";
        draw();
        setTimeout(() => ctx.focus.ensure(), 0);
      }
      const win = ctx.ui.overlay({
        kind: "wide",
        title,
        className: "tl-pick",
        render: (el) => el.append(h("div", { class: "tl-pick-in" }, input, groups.length ? tabs : null, list)),
        onClose: (v) => {
          ig.layKeys = null;
          resolve(v == null ? null : v);
        },
      });
      // L1/R1: the next region
      ig.layKeys = (a) => {
        if (!groups.length || (a !== "prev" && a !== "next" && a !== "prevTab" && a !== "nextTab")) return false;
        const i = groups.findIndex((g) => g.id === at);
        turnTo(groups[(i + (/^next/.test(a) ? 1 : -1) + groups.length) % groups.length].id);
        return true;
      };
      draw();
      setTimeout(() => ctx.focus.ensure(), 0);
    });
  }
  /** the clubs of the career to choose from, by region @param {any} title @param {any[]} clubs @param {{ now?: any, free?: any }} o free: the line for "no club" */
  function pickClub(title, clubs, o) {
    const own = E.teams.own;
    const items = clubs
      .map((x) => ({ id: x.id, title: x.name, find: x.abbrev, sub: [t(region(x.region)), t(x.players === 1 ? L("1 Spieler", "1 player") : L("{n} Spieler", "{n} players"), { n: x.players })].filter(Boolean).join(" · "), art: () => crest(x.id), group: x.region || "", side: x.id === own ? tag(L("Dein Team", "Your team")) : null }))
      .sort((a, b) => Number(b.id === own) - Number(a.id === own) || a.title.localeCompare(b.title));
    if (o.free) items.unshift({ id: -1, title: t(o.free), art: () => ctx.icon("user", 30), group: "*" });
    return pick(title, items, { now: o.now, groups: (E.teams.regions || []).filter((r) => clubs.some((x) => x.region === r.id)).map((r) => ({ id: r.id, title: r.short || region(r.id) })), hint: L("Club suchen", "Search a club") });
  }

  /** one change of the clubs, then everything is read again @returns {Promise<any>} the answer, null when it did not work */
  async function change(action, q) {
    let r = null;
    try {
      r = await ED().invoke(action, q);
    } catch (e) {
      r = { ok: false, message: { de: e.message, en: e.message } };
    }
    if (!r || !r.ok) {
      ctx.ui.toast(r && r.message ? ctx.t(r.message, r.vars) : t(L("Das ging nicht.", "That did not work.")), "error");
      drawEditor();
      return null;
    }
    await ctx.game.refresh().catch(() => null);
    await loadEditor().catch(() => null);
    drawEditor();
    return r;
  }
  const signedOn = (r) => (r.signed && r.signed.length ? " " + t(L("Nachverpflichtet: {list}.", "Signed as a replacement: {list}."), { list: r.signed.join(", ") }) : "");
  const region = (id) => {
    const r = (E.teams.regions || []).find((x) => x.id === id);
    const names = RLC.worldPlus && RLC.worldPlus.REGION;
    return (names && names[id]) || (r && r.name) || id || "";
  };

  /** a picture of this PC, picked with the menu's own keys; use(url) gets it small */
  async function picture(use) {
    const r = await ED().invoke("pictures").catch(() => null);
    const list = (r && r.pictures) || [];
    const o = ctx.ui.overlay({
      kind: "wide",
      title: L("Bild wählen", "Choose a picture"),
      text: L("Deine neuesten Bilder aus Downloads, Desktop und Bilder", "Your newest pictures from Downloads, Desktop and Pictures"),
      render: (el) =>
        el.append(
          list.length
            ? h("div", { class: "tl-pictures" }, list.map((p, i) => h("button", { class: "tl-picture", "data-focus-key": "tl/pic/" + p.id, "data-focus-default": i ? null : "1", title: p.folder, onclick: () => take1(p) }, h("span", null, p.thumb ? h("img", { src: p.thumb, alt: "" }) : ctx.icon("news", 40)), h("small", null, p.name))))
            : ig.empty("info", L("Keine Bilder gefunden", "No pictures found"), L("Lege ein PNG oder JPG in den Ordner Downloads.", "Put a PNG or JPG into your Downloads folder."))
        ),
      buttons: [{ label: L("Anderer Ordner (Windows)", "Another folder (Windows)"), onClick: () => void ED().pickPicture(use) }, { label: L("Abbrechen", "Cancel") }],
    });
    async function take1(p) {
      o.close();
      try {
        const x = await ED().invoke("picture", { id: p.id });
        use(await ED().shrinkUrl(x.url));
      } catch (e) {
        ctx.ui.toast(t(L("Dieses Bild geht nicht.", "That picture does not work.")), "error");
      }
    }
  }
  async function logo(x) {
    const how = await ctx.ui.choice({
      title: L("Logo", "Logo"),
      options: [
        { label: L("Bild wählen", "Choose a picture"), hint: L("Von diesem PC", "From this PC"), value: "file" },
        E.teams.worldPlus ? { label: L("Wappen zeichnen", "Draw a crest"), hint: L("In den Farben des Clubs", "In the club's colours"), value: "crest" } : null,
      ].filter(Boolean),
    });
    if (how === "file") picture((url) => change("club.logo", { id: x.id, url }));
    if (how === "crest") change("club.logo", { id: x.id });
  }
  async function closeClub(x, page) {
    if (!(await ig.more.ask(t(L("{name} löschen?", "Delete {name}?"), { name: x.name }), t(L("Seine Spieler werden Free Agents und der Club spielt keine Events mehr. Frühere Resultate bleiben. Du kannst ihn hier wieder zurückholen.", "Its players become free agents and the club plays no more events. Past results stay. You can bring it back here.")), t(L("Löschen", "Delete")), true))) return;
    const r = await change("club.close", { id: x.id });
    if (!r) return;
    ctx.ui.toast(t(r.closed ? L("{name} ist gelöscht.", "{name} is deleted.") : r.waits ? L("{name} wird nach {event} gelöscht.", "{name} will be deleted after {event}.") : L("{name} wird nach seinem letzten Spiel gelöscht.", "{name} will be deleted after its last match."), { name: r.name || x.name, event: r.waits }));
    if (r.closed && page.sub) page.sub = null;
    drawEditor();
  }
  async function reopen(c) {
    if (!(await ig.more.ask(t(L("{name} zurückholen?", "Bring {name} back?"), { name: c.name }), "", t(L("Zurückholen", "Bring back"))))) return;
    const r = await change("club.reopen", { id: c.id });
    if (r) ctx.ui.toast(t(L("{name} ist zurück.", "{name} is back."), { name: r.name || c.name }) + signedOn(r), "success");
  }
  /** a player to another club, in one go: which one, who comes in return */
  async function move(p) {
    const clubs = E.teams.teams.filter((x) => x.id !== p.teamId);
    const to = await pickClub(t(L("Wohin wechselt {name}?", "Where does {name} go?"), { name: p.name }), clubs, { free: p.teamId !== -1 && !p.isUser ? L("Vereinslos", "Free agent") : null });
    if (to == null) return;
    const club = clubs.find((x) => x.id === to);
    let swap = null;
    if (club && !p.isUser && p.teamId !== -1) {
      const squad = await ED().invoke("club.squad", { id: to }).catch(() => null);
      const full = club.players >= E.teams.maxSquad;
      swap = await choose(full ? L("Der Kader ist voll: wer kommt dafür?", "The squad is full: who comes in return?") : L("Wer kommt im Tausch?", "Who comes in return?"), [...(full ? [] : [{ id: 0, title: L("Niemand", "Nobody") }]), ...((squad && squad.players) || []).map((x) => ({ id: x.id, title: `${x.name} (${x.rating})` }))], null);
      if (swap == null) return;
    }
    const r = await change("club.transfer", { playerId: p.id, to, swap: swap || null });
    if (!r) return;
    if (r.player) keep(r.player);
    ctx.ui.toast(t(r.to == null ? L("{name} ist jetzt Free Agent.", "{name} is a free agent now.") : r.swap ? L("{name} wechselt zu {to}, {swap} kommt dafür.", "{name} moves to {to}, {swap} comes in return.") : L("{name} wechselt zu {to}.", "{name} moves to {to}."), { name: p.name, to: r.to, swap: r.swap }) + signedOn(r), "success");
    drawEditor();
  }
  async function findPlayers(q) {
    const r = await ED().invoke("search", { q });
    return ((r && r.players) || []).filter((p) => !p.isUser).map((p) => ({ value: p.name, sub: `${p.team || t(L("Vereinslos", "Free agent"))}  ·  ${p.rating}` }));
  }
  function newPlayer(page) {
    page.open({ kind: "fresh", d: { name: "", rating: 75, potential: 85, age: 18, nation: (E.teams.user && E.teams.user.nation) || ((E.people.get(E.ids[0]) || {}).nation) || (E.teams.nations || [])[0] || null, teamId: E.team } });
    drawEditor();
  }
  async function createPlayer(d, page) {
    const r = await change("player.create", d);
    if (!r) return;
    ctx.ui.toast(t(L("{name} ist jetzt in deiner Karriere.", "{name} is in your career now."), { name: d.name }), "success");
    await toPlayers(page, d.teamId);
    if (r.player) (keep(r.player), page.open({ kind: "player", id: r.player.id }));
    drawEditor();
  }
  /** the regions: how strong they are, and all of their players stronger or weaker in one go */
  function regionsView() {
    const list = [...(E.teams.regions || [])].sort((a, b) => b.best - a.best);
    const pts = (n) => (n ? signed(n) : t(L("Wie im Spiel", "As in the game")));
    return values("ed/regions", list.map((r) => ({
      id: r.id, type: "num", label: region(r.id), sub: t(L("Beste Clubs {b} · Schnitt {a}", "Best clubs {b} · average {a}"), { b: r.best, a: r.avg }), min: -30, max: 30, step: 1, long: 2, jump: 5, value: r.shift, fmt: signed,
      set: (v) => {
        r.shift = v;
        later("region/" + r.id, async () => {
          const x = await ED().invoke("region.set", { region: r.id, value: v });
          if (x && x.ok) {
            E.teams.regions = x.regions;
            await loadPlayers();
          }
          return x;
        });
      },
      more: () => [
        ig.panel(region(r.id), h("div", { class: "tl-now" }, h("span", null, t(L("Alle Spieler", "Every player"))), h("b", { class: r.shift ? "" : "small" }, pts(r.shift))), h("div", { class: "tl-range" }, h("small", null, "−30"), ig.track((r.shift + 30) / 60), h("small", null, "+30")), ig.kv([[L("Clubs", "Clubs"), String(r.clubs)], [L("Die drei besten Clubs", "The three best clubs"), String(r.best)], [L("Schnitt aller Spieler", "Average of all players"), String(r.avg)]])),
        h("div", { class: "tl-note" }, ctx.icon("info", 22), h("span", null, t(L("Gilt für Rating und Potenzial, auch für neue Talente. Auf 0 ist alles wieder wie vorher. Dein eigener Spieler und von Hand geänderte Spieler bleiben, wie sie sind.", "Counts for rating and potential, for new talents too. At 0 everything is as before. Your own player and players changed by hand stay as they are.")))),
      ],
    })));
  }
  function newClub(page) {
    const own = teamById(E.teams.own);
    page.open({ kind: "new", d: Object.assign(clubDraft(), { region: (own && own.region) || (E.teams.regions[0] && E.teams.regions[0].id) }) });
    drawEditor();
  }
  async function createClub(d, page) {
    const r = await change("club.create", { ...clubData(d), url: d.url, also: d.also });
    if (!r) return;
    ctx.ui.toast(t(L("{name} ist jetzt in deiner Karriere.", "{name} is in your career now."), { name: r.name }) + signedOn(r), "success");
    if (d.also && r.also === false) ctx.ui.toast(t(L("In «Meine Welt» gibt es diesen Club schon oder der Name ist im Spiel vergeben.", "\"My world\" already has this club, or the game uses the name.")), "error");
    page.sub = null;
    if (r.teamId != null && teamById(r.teamId)) page.open({ kind: "team", id: r.teamId });
    drawEditor();
  }

  /** the players of a team @param {number} id */
  async function toPlayers(page, id) {
    E.team = id;
    E.q = "";
    E.found = null;
    await loadPlayers().catch(() => (E.ids = []));
    if (page.sub) page.sub = null;
    page.part = "players";
    drawEditor();
  }

  function teamsView(page) {
    const own = E.teams.own;
    const q = E.q.toLowerCase();
    const input = finder(L("Team suchen", "Search a team"));
    const tools = h("div", { class: "st-tools" }, filter("ed/new", "aux2", L("Neuer Club", "New club"), () => newClub(page)));
    const gone = (E.teams.closed || []).filter((c) => !q || c.name.toLowerCase().includes(q));
    const list = E.teams.teams.filter((x) => !q || x.name.toLowerCase().includes(q) || String(x.abbrev || "").toLowerCase().includes(q)).sort((a, b) => Number(b.id === own) - Number(a.id === own));
    if (!list.length && !gone.length) return { tools, left: { nodes: [input, ig.empty("shield", L("Kein Team mit diesem Namen", "No team with that name"))] } };
    const ld = ig.listDetail({
      id: "ed/teams" + (q ? "/find" : ""),
      items: [...list, ...(gone.length ? [{ id: "gone", head: L("Gelöschte Clubs", "Deleted clubs") }] : []), ...gone.map((c) => ({ ...c, gone: true }))],
      key: (x) => String(x.id),
      head: (x) => x.head,
      row: (x) => x.gone ? { art: crest(x.id), title: x.name, sub: region(x.region), side: soft(L("Zurückholen", "Bring back")) } : ({ art: crest(x.id), cls: x.id === own ? "st-me" : "", title: x.name, sub: t(x.players === 1 ? L("1 Spieler", "1 player") : L("{n} Spieler", "{n} players"), { n: x.players }), side: [h("b", { class: "tl-money" }, ctx.ui.money(x.budget)), chevron()] }),
      detail: (x) => (x.gone ? ig.panel(null, show(crest(x.id), x.name, L("Dieser Club ist gelöscht. Seine früheren Resultate bleiben.", "This club is deleted. Its past results stay."))) : teamCard(x)),
      run: (x) => (x.gone ? reopen(x) : page.open({ kind: "team", id: x.id })),
    });
    return { tools, left: { nodes: [input, h("div", { class: "st-short" }, ig.scroll("ed/teams", ld.list))] }, right: { nodes: ld.detail } };
  }
  const teamCard = (x) => ig.panel(null, h("div", { class: "st-crest" }, crest(x.id)), h("div", { class: "tl-name" }, x.name), ig.kv([[L("Budget", "Budget"), money(x.budget)], [L("Follower", "Followers"), n0(x.followers)], [L("Spieler", "Players"), String(x.players)]]));

  /** your own things: your player with the money, chemistry, ranked, your orgs and staff */
  function youView(page) {
    const v = E.teams;
    const me = v.user && E.people.get(v.user.id);
    const rk = E.ranked && E.ranked.modes ? E.ranked : null;
    return values("ed/you", [
      me ? { id: "me", type: "go", art: face(me.id, true), label: me.name, sub: v.wallet != null ? L("Dein Spieler und dein Geld", "Your player and your money") : L("Dein Spieler", "Your player"), run: () => page.open({ kind: "player", id: me.id }), more: () => [card(me), v.wallet != null ? ig.panel(null, ig.big([{ label: L("Kontostand", "Balance"), value: money(v.wallet), cls: "tl-gold" }])) : null] } : null,
      !v.manager && Array.isArray(v.mates)
        ? { id: "chem", type: "go", off: !v.mates.length, art: ctx.icon("users", 32), label: L("Chemie", "Chemistry"), sub: v.mates.length ? L("Mit jedem Mitspieler einzeln", "With each team-mate on their own") : L("Ohne Team keine Mitspieler", "No team, no team-mates"), run: () => page.open({ kind: "chem" }), more: () => ig.panel(L("Chemie mit deinen Mitspielern", "Chemistry with your team-mates"), v.mates.map((m) => ig.meter(m.name, (Math.round(m.chem) + 100) / 200, `${signed(Math.round(m.chem))} · ${chemWord(m.chem)}`))) }
        : null,
      v.trust != null ? { id: "trust", type: "num", art: ctx.icon("chat", 32), label: L("Vertrauen des Coachs", "The coach's trust"), about: L("Entscheidet mit, ob du spielst und was er dir erlaubt.", "Has a say in whether you play and what he lets you do."), min: 0, max: 100, step: 1, jump: 10, value: v.trust, fmt: String, set: (x) => ((v.trust = x), store("career", 0, "trust", x)) } : null,
      v.strikes != null ? { id: "strikes", type: "num", art: ctx.icon("alert", 32), label: L("Verwarnungen des Vorstands", "Warnings from the board"), about: L("Beim dritten Mal wirst du entlassen.", "The third one gets you sacked."), min: 0, max: 2, step: 1, value: v.strikes, fmt: String, set: (x) => ((v.strikes = x), store("career", 0, "strikes", x)) } : null,
      rk ? { id: "ranked", type: "go", art: ctx.icon("medal", 32), label: L("Ranked", "Ranked"), sub: L("Dein MMR und die Regeln der Saison", "Your MMR and the season's rules"), run: () => page.open({ kind: "ranked" }), more: () => ig.panel(L("Dein MMR", "Your MMR"), h("div", { class: "tl-ranks" }, [1, 2, 3].map((m) => h("div", null, rankPic(rk.modes[m]), h("b", null, rk.modes[m] && rk.modes[m].mmr != null ? String(rk.modes[m].mmr) : "–"), h("small", null, `${m}v${m}`))))) } : null,
      {
        id: "mine", type: "go", off: !v.worldPlus, art: ctx.icon("globe", 32), label: L("Eigene Orgs und Staff", "Your own orgs and staff"), sub: L("Für neue Karrieren", "For new careers"), run: () => ED().openMine(),
        more: () => ig.panel(null, show(ctx.icon("globe", 120), L("Eigene Orgs und Staff", "Your own orgs and staff"), v.worldPlus ? L("Neue Orgs, ohne eine zu ersetzen, dazu Coaches und Berater für neue Karrieren.", "New orgs without replacing one, plus coaches and advisors for new careers.") : L("Schalte dafür unter Plugins «Welt erweitern» ein.", "Switch on \"World plus\" under Plugins for this."))),
      },
    ]);
  }
  const chemWord = (c) => t(ED().CHEM[ED().chemTier(Math.round(c))]);
  const RANKS = ["bronze", "silver", "gold", "platinum", "diamond", "champion", "grand-champion"];
  function rankPic(m) {
    const tier = m && m.tier >= 0 ? m.tier : -1;
    const src = ig.rank(tier < 0 ? "unranked" : tier >= 21 ? "supersonic-legend" : `${RANKS[Math.floor(tier / 3)]}-${(tier % 3) + 1}`);
    return src ? h("img", { src, alt: "" }) : ctx.icon("medal", 60);
  }
  const rankText = (m) => (m && m.tier >= 0 ? ED().rankName(m.tier) + (m.tier < 21 && m.div ? ` · Div ${["I", "II", "III", "IV"][m.div - 1]}` : "") : t(L("Noch kein Rang", "No rank yet")));

  /** pages inside the editor */
  const INSIDE = {
    fresh(sub, page) {
      const d = sub.d;
      const put = (k) => (v) => ((d[k] = v), drawEditor());
      const max = E.teams.manager ? 95 : 99;
      const look = () => ig.panel(null, show(d.teamId === -1 ? ctx.icon("user", 110) : crest(d.teamId), d.name || L("Neuer Spieler", "New player"), `${teamName(d.teamId)} · ${d.rating}`));
      return {
        title: L("Neuer Spieler", "New player"),
        sub: teamName(d.teamId),
        ...values("ed/fresh", [
          { id: "name", type: "text", max: 24, label: L("Name", "Name"), value: d.name, hold: L("Pflicht", "Required"), sub: d.name ? "" : L("Pflicht", "Required"), set: put("name") },
          { id: "club", type: "go", art: d.teamId === -1 ? ctx.icon("user", 30) : crest(d.teamId), label: L("Club", "Club"), sub: teamName(d.teamId), run: () => pickClub(L("In welchen Club?", "Which club?"), E.teams.teams, { now: d.teamId, free: L("Vereinslos", "Free agent") }).then((id) => id != null && put("teamId")(id)), more: look },
          { id: "nation", type: "go", art: flag(d.nation), label: L("Land", "Country"), sub: nationName(d.nation), run: () => pickNation(d.nation).then((v) => v && put("nation")(v)), more: look },
          { id: "rating", type: "num", min: 40, max, step: 1, jump: 5, label: L("Rating", "Rating"), value: d.rating, fmt: String, set: (v) => ((d.rating = v), (d.potential = Math.max(v, d.potential)), drawEditor()) },
          { id: "potential", type: "num", min: 40, max: 99, step: 1, jump: 5, label: L("Potenzial", "Potential"), value: d.potential, fmt: String, set: (v) => ((d.potential = Math.max(v, d.rating)), drawEditor()) },
          { id: "age", type: "num", min: 16, max: 40, step: 1, jump: 5, label: L("Alter", "Age"), value: d.age, fmt: String, set: put("age") },
          { id: "go", type: "go", off: !d.name, art: ctx.icon("check", 30), label: L("Spieler erstellen", "Create player"), sub: d.name ? "" : L("Braucht einen Namen", "Needs a name"), run: () => createPlayer(d, page), more: look },
        ]),
      };
    },
    player(sub) {
      const p = E.people.get(sub.id);
      if (!p) return { left: { nodes: ig.empty("user", L("Diesen Spieler gibt es nicht mehr", "This player is gone")) } };
      return { title: p.name, sub: p.isUser ? t(L("Dein Spieler", "Your player")) : teamName(p.teamId), ...values("ed/p/" + p.id, playerValues(p), null, ig.panel(null, who(face(p.id, p.isUser), p.name, line(p)))) };
    },
    team(sub, page) {
      const x = teamById(sub.id);
      if (!x) return { left: { nodes: ig.empty("shield", L("Dieses Team gibt es nicht mehr", "This team is gone")) } };
      const one = (field, label, max, steps, fmt) => ({ id: field, type: "num", amount: true, label, min: 0, max, step: steps[0], long: steps[1], jump: steps[2], fmt, value: x[field], set: (v) => ((x[field] = v), store("team", x.id, field, v)) });
      return {
        title: x.name,
        sub: x.id === E.teams.own ? t(L("Dein Team", "Your team")) : t(L("Team", "Team")),
        ...values("ed/t/" + x.id, [
          x.closing ? { id: "keep", type: "go", art: ctx.icon("alert", 30), label: L("Doch behalten", "Keep it after all"), sub: x.closing.event ? t(L("Wird nach {event} gelöscht", "Will be deleted after {event}"), { event: x.closing.event }) : L("Wird nach dem letzten Spiel gelöscht", "Will be deleted after its last match"), run: () => change("club.keep", { id: x.id }), more: () => teamCard(x) } : null,
          { id: "name", type: "text", max: 32, label: L("Name", "Name"), value: x.name, set: (v) => v && v !== x.name && change("club.edit", { id: x.id, name: v }) },
          { id: "tag", type: "text", max: 4, label: L("Kürzel", "Tag"), value: x.abbrev || "", about: L("2 bis 4 Buchstaben oder Zahlen.", "2 to 4 letters or numbers."), set: (v) => v.toUpperCase() !== x.abbrev && change("club.edit", { id: x.id, tag: v }) },
          ...[0, 1].map((i) => ({
            id: "c" + (i + 1), type: "color", label: i ? L("Farbe 2", "Colour 2") : L("Farbe 1", "Colour 1"), value: x.colors[i] || (i ? "#f2c14e" : "#3a7bd5"),
            set: (v) => {
              x.colors = [x.colors[0] || "#3a7bd5", x.colors[1] || "#f2c14e"];
              x.colors[i] = v;
              later(["team", x.id, "colors"].join("/"), async () => {
                const r = await ED().invoke("club.edit", { id: x.id, colors: x.colors.slice() });
                if (r && r.ok) x.changed = true;
                return r;
              });
            },
          })),
          { id: "logo", type: "go", art: crest(x.id), label: L("Logo", "Logo"), sub: E.teams.worldPlus ? L("Eigenes Bild oder gezeichnetes Wappen", "A picture of your own or a drawn crest") : L("Eigenes Bild", "A picture of your own"), run: () => logo(x), more: () => teamCard(x) },
          x.changed ? { id: "reset", type: "go", art: ctx.icon("refresh", 30), label: L("Original", "Original"), sub: L("Name, Kürzel, Farben und Logo wie vorher", "Name, tag, colours and logo as before"), run: () => change("club.reset", { id: x.id }), more: () => teamCard(x) } : null,
          x.coach && !(E.teams.manager && x.id === E.teams.own) ? { id: "coach", type: "text", max: 24, label: L("Coach", "Coach"), value: x.coach, set: (v) => v && v !== x.coach && change("club.coach", { id: x.id, name: v }) } : null,
          one("budget", L("Budget", "Budget"), 1000000000, [10000, 100000, 1000000], money),
          one("wageBudget", L("Lohnbudget pro Woche", "Wage budget a week"), 100000000, [500, 5000, 50000], money),
          one("followers", L("Follower", "Followers"), 50000000, [1000, 10000, 100000], n0),
          { id: "players", type: "go", label: L("Spieler", "Players"), side: [soft(String(x.players)), chevron()], run: () => toPlayers(page, x.id), more: () => null },
          x.id === E.teams.own || x.closing ? null : { id: "close", type: "go", art: ctx.icon("trash", 30), label: L("Club löschen", "Delete club"), sub: L("Seine Spieler werden Free Agents", "Its players become free agents"), run: () => closeClub(x, page), more: () => teamCard(x) },
        ], null, ig.panel(null, who(crest(x.id), x.name, [t(x.players === 1 ? L("1 Spieler", "1 player") : L("{n} Spieler", "{n} players"), { n: x.players })]))),
      };
    },
    new(sub, page) {
      const d = sub.d;
      const ready = d.name && d.places.filter((p) => p.handle).length >= 3;
      const pic = () => (d.url ? h("img", { src: d.url, alt: "" }) : ctx.icon("shield", 110));
      return {
        title: L("Neuer Club", "New club"),
        sub: L("Spielt ab dem nächsten Event, das noch nicht ausgelost ist", "Plays from the next event that is not drawn yet"),
        ...values("ed/new", [
          ...clubValues(d, { regions: E.teams.regions.map((r) => ({ value: r.id, label: region(r.id) })), find: findPlayers, top: E.teams.manager ? 95 : 99, draw: drawEditor }),
          { id: "hx", head: L("Mehr", "More") },
          { id: "logo", type: "go", art: d.url ? h("img", { src: d.url, alt: "" }) : ctx.icon("shield", 30), label: L("Logo", "Logo"), sub: L("Optional, ein eigenes Bild", "Optional, a picture of your own"), run: () => picture((url) => ((d.url = url), drawEditor())), more: () => ig.panel(null, show(pic(), d.name || L("Neuer Club", "New club"), L("Ein Bild von diesem PC.", "A picture from this PC."))) },
          E.teams.worldPlus ? { id: "also", type: "switch", label: L("Auch für neue Karrieren", "For new careers too"), sub: L("Kommt zusätzlich in «Meine Welt»", "Also goes into \"My world\""), value: d.also, set: (v) => ((d.also = v), drawEditor()) } : null,
          { id: "go", type: "go", off: !ready, art: ctx.icon("check", 30), label: L("Club erstellen", "Create club"), sub: ready ? "" : L("Braucht einen Namen und 3 Spieler", "Needs a name and 3 players"), run: () => createClub(d, page), more: () => ig.panel(null, show(pic(), d.name || L("Neuer Club", "New club"), d.places.map((p) => p.handle).filter(Boolean).join(", "))) },
        ]),
      };
    },
    chem() {
      return {
        title: L("Chemie", "Chemistry"),
        sub: L("Mit jedem Mitspieler einzeln", "With each team-mate on their own"),
        ...values("ed/chem", (E.teams.mates || []).map((m) => {
          const c = Math.round(m.chem);
          return {
            id: String(m.id), type: "num", art: face(m.id), label: m.name, sub: chemWord(c), min: -100, max: 100, step: 1, long: 5, jump: 10, value: c, fmt: signed, set: (v) => ((m.chem = v), store("chem", m.id, "chemistry", v)),
            more: () => [ig.panel(null, who(face(m.id), m.name, [t(L("Rating {r}", "Rating {r}"), { r: m.rating })]), h("div", { class: "tl-now tl-under" }, h("span", null, chemWord(c)), h("b", null, signed(c))), h("div", { class: "tl-range" }, h("small", null, "−100"), ig.track((c + 100) / 200), h("small", null, "+100")), h("p", { class: "s-text" }, t(L("Wie gut ihr zusammen spielt: Bots, Form und die Stimmung im Team lesen diesen Wert.", "How well you play together: the bots, form and the team's mood read this value."))))],
          };
        })),
      };
    },
    ranked() {
      const rk = E.ranked;
      if (!rk || !rk.modes) return { left: { nodes: ig.empty("medal", L("Ranked ist aus", "Ranked is off")) } };
      const again = async (r) => {
        if (r && r.ok) E.ranked = (await ED().invoke("ranked").catch(() => null)) || E.ranked;
        return r;
      };
      const rule = (key, label, text, min, max) => {
        const v = rk.rules && rk.rules[key] != null ? rk.rules[key] : max;
        return { id: key, type: "num", label, about: text, min, max, step: 1, jump: 5, value: v, fmt: String, set: (x) => ((rk.rules = Object.assign(rk.rules || {}, { [key]: x })), later("rule/" + key, () => ED().invoke("rankedRule", { key, value: x }).then(again))) };
      };
      return {
        title: L("Ranked", "Ranked"),
        sub: L("Gilt ab dem nächsten Spiel", "Counts from the next game"),
        ...values("ed/ranked", [
          { id: "h1", head: L("Dein MMR", "Your MMR") },
          ...[1, 2, 3].map((mode) => {
            const m = rk.modes[mode] || {};
            const v = m.mmr == null ? 600 : m.mmr;
            return {
              id: "m" + mode, type: "num", art: rankPic(m), label: `${mode}v${mode}`, sub: rankText(m), min: 0, max: Math.min(rk.max || 3000, 3000), step: 5, long: 20, jump: 100, value: v, fmt: String, set: (x) => ((rk.modes[mode] = { ...m, mmr: x }), later("mmr/" + mode, () => ED().invoke("rankedSet", { mode, mmr: x }).then(again))),
              more: () => ig.panel(`${mode}v${mode}`, show(rankPic(m), rankText(m), `${v} MMR`), h("p", { class: "s-text tl-mid" }, t(L("Die Platzierungsspiele gelten dann als gespielt. Gegner und Mitspieler richten sich danach.", "The placement matches then count as played. Opponents and team-mates follow it.")))),
            };
          }),
          { id: "h2", head: L("Regeln der Saison", "The season's rules") },
          rule("rewardWins", L("Siege pro Belohnungsstufe", "Wins per reward level"), L("Siege in einem Rang für seine Saison-Stufe. Rocket League: 10.", "Wins at a rank for its season level. Rocket League: 10."), 1, 10),
          rule("placements", L("Platzierungsspiele", "Placement matches"), L("Spiele pro Modus und Saison bis zum Rang. Rocket League: 10.", "Games per mode and season before the rank shows. Rocket League: 10."), 1, 10),
          rule("partyAsks", L("Party-Einladungen pro Tag", "Party invites per day"), L("Einladungen an Spieler pro Tag. Co-op-Freunde zählen nie mit.", "Invites to players a day. Co-op friends never count."), 1, 30),
          rule("quickSims", L("Schnell simulieren pro Tag", "Quick sims per day"), L("Ranked-Spiele pro Tag, die du simulieren statt spielen kannst.", "Ranked games a day you can simulate instead of play."), 0, 30),
        ]),
      };
    },
  };

  const editor = deep(
    ig.own("editor.main", {
      place: "settings",
      mid: true,
      title: L("Editor", "Editor"),
      sub: L("Gilt sofort und wird mit der Karriere gespeichert", "Counts at once and is saved with the career"),
      when: () => !!ED() && ED().on(),
      every: 20000,
      load: () => first(editor, loadEditor),
      parts: () => (editor.sub ? [] : [{ id: "players", title: L("Spieler", "Players") }, { id: "teams", title: L("Teams", "Teams") }, { id: "regions", title: L("Regionen", "Regions") }, { id: "you", title: E.teams && E.teams.manager ? L("Mehr", "More") : L("Du", "You") }]),
      sig: () => [rev, E.team, E.q, editor.sub],
      view: (_, part, page) => (page.sub ? INSIDE[page.sub.kind](page.sub, page) : part === "teams" ? teamsView(page) : part === "regions" ? regionsView() : part === "you" ? youView(page) : playersView(page)),
      action(a, page) {
        if (turn(a, page, !!page.sub)) return true;
        if (page.sub) return false;
        if (a === "aux" && (page.part === "players" || page.part === "teams")) return typeOn(), true;
        if (a === "aux2" && page.part === "players") return pickTeam(page), true;
        if (a === "aux2" && page.part === "teams") return newClub(page), true;
        return false;
      },
      back() {
        if (!E.q) return false;
        E.q = "";
        E.found = null;
        drawEditor();
        return true;
      },
      hints: (_, part) => (editor.sub ? [["pages", L("Grosse Schritte", "Big steps")]] : part === "you" || part === "regions" ? [] : [["aux", L("Suchen", "Search"), () => typeOn()], ...(part === "players" ? [["aux2", L("Team", "Team"), () => pickTeam(editor)]] : [["aux2", L("Neuer Club", "New club"), () => newClub(editor)]])]),
    })
  );
  /** from a player's profile: straight to his values @param {number} id */
  ig.editPlayer = async (id) => {
    if (!ED() || !ED().on()) return;
    await loadEditor().catch(() => null);
    const r = await ED().invoke("player", { id }).catch(() => null);
    if (!r || !r.ok) return void ctx.ui.toast(t(L("Das ging nicht.", "That did not work.")), "error");
    keep(r.player);
    ig.openPage("editor.main");
    editor.part = "players";
    editor.open({ kind: "player", id });
    drawEditor();
  };
  const goEditor = editor.go;
  editor.go = (part) => {
    E.q = "";
    E.found = null;
    goEditor(part);
  };

  // ------------------------------------------------------------------ the bot presets

  const BT = () => RLC.botTuning;
  const picOf = (r) => (r && ctx.ui.picture ? safe(() => ctx.ui.picture(r.icon), null) : null) || ctx.icon("target", 32);
  const picFor = (p) => (p.ignoreSkill ? picOf(BT().rankById(p.rank)) : ctx.icon("target", 32));
  const SIDES = ["all", "mates", "opponents"];
  const draftOpen = () => {
    const d = BT().draft();
    return d && d.dirty ? d : null;
  };

  function openPreset(page, id) {
    BT().startDraft(id);
    page.open({ kind: "edit" });
  }
  let assigning = 0;
  /** shows at once; stored when the arrows rest */
  function assign(page, side, id) {
    BT().state().assign[side] = id;
    page.draw();
    clearTimeout(assigning);
    assigning = setTimeout(() => ((assigning = 0), BT().assign(side, id)), 500);
  }
  const inShort = (p) => ig.panel(L("Kurz gesagt", "In short"), h("div", { class: "tl-short" }, BT().sentences(p).map(([a, b]) => h("div", null, h("small", null, t(a)), h("b", null, t(b))))));

  function presetsView(page) {
    const st = BT().state();
    const all = BT().allPresets();
    const options = [{ value: "", label: L("Normale Einstellungen", "Normal settings") }, ...[...all].sort((a, b) => Number(!!a.builtin) - Number(!!b.builtin)).map((x) => ({ value: x.id, label: BT().nameOf(x.preset) }))];
    const plays = (side) => [st.assign[side], st.assign.all].map((id) => id && BT().presetById(id)).find(Boolean) || null;
    const side = (k) => {
      const id = st.assign[k] || "";
      const lost = !!id && !BT().presetById(id);
      const p = plays(k);
      return {
        id: "as/" + k, type: "pick", amount: true, label: BT().TARGET[k], value: lost ? "" : id, options, set: (v) => assign(page, k, v), art: ctx.icon(k === "all" ? "users" : k === "mates" ? "shield" : "target", 30),
        more: () => [
          ig.panel(BT().TARGET[k], show(p ? picFor(p.preset) : ctx.icon("gear", 110), p ? BT().nameOf(p.preset) : L("Normale Einstellungen", "Normal settings"), lost ? t(L("Das Preset «{id}» fehlt im Ordner.", "The preset \"{id}\" is missing from the folder."), { id }) : p ? BT().strengthWord(p.preset) : L("Einstellungen, Match & Bots", "Settings, Match & bots")), h("p", { class: "s-text tl-mid" }, t(BT().TARGET_TEXT[k]))),
          h("div", { class: "tl-note" }, ctx.icon("info", 22), h("span", null, t(L("In Ranked kommt die Stärke aus deinem MMR, der Rest aus dem Preset.", "In ranked the strength comes from your MMR, the rest from the preset.")))),
        ],
      };
    };
    const row = (x) => ({
      id: "p/" + x.id, type: "go", art: picFor(x.preset), label: BT().nameOf(x.preset), sub: `${BT().botWord(x.preset)} · ${BT().strengthWord(x.preset)}`, side: [...BT().usedFor(x.id).map((k) => tag(BT().TARGET[k])), chevron()], run: () => openPreset(page, x.id),
      more: () => [ig.panel(null, who(picFor(x.preset), BT().nameOf(x.preset), [x.builtin ? t(L("Eingebaut", "Built in")) : t(L("Dein Preset", "Your preset"))]), t(x.preset.note || "") ? h("p", { class: "s-text" }, t(x.preset.note)) : null), inShort(x.preset)],
    });
    const own = st.own.filter((o) => o.preset && o.id);
    const broken = st.own.filter((o) => !o.preset || !o.id);
    const d = draftOpen();
    const v = values("bp/list", [
      d ? { id: "draft", type: "go", art: ctx.icon("edit", 30), label: BT().nameOf(d.preset), sub: L("Noch nicht gespeichert, weiter bearbeiten", "Not saved yet, keep editing"), cls: "st-me", run: () => page.open({ kind: "edit" }), more: () => inShort(d.preset) } : null,
      { id: "h1", head: L("Wer spielt womit", "Who plays with what") },
      ...SIDES.map(side),
      own.length || broken.length ? { id: "h2", head: L("Deine Presets", "Your presets") } : null,
      ...own.map(row),
      broken.length ? { id: "broken", type: "go", art: ctx.icon("alert", 30), label: L("Nicht lesbar", "Not readable"), sub: broken.map((b) => b.file).join(", "), run: () => BT().openFolder(), more: () => ig.panel(L("Nicht lesbar im Ordner", "Not readable in the folder"), broken.map((b) => ig.line(b.file))) } : null,
      { id: "h3", head: L("Eingebaut", "Built in") },
      ...st.builtin.map(row),
    ]);
    return {
      ...v,
      bar: {
        say: st.test ? [t(L("Ein Schnelltest wartet auf das nächste Kick Off", "A quick test waits for the next Kick Off"))] : [t(own.length === 1 ? L("1 eigenes Preset", "1 preset of your own") : L("{n} eigene Presets", "{n} presets of your own"), { n: own.length })],
        more: [ig.btn2("bp/paste", "plus", L("Code einfügen", "Paste a code"), () => paste(page)), ig.btn2("bp/folder", "globe", L("Ordner", "Folder"), () => BT().openFolder())],
        cta: { key: "bp/new", icon: "plus", title: L("Neues Preset", "New preset"), run: () => openPreset(page, null) },
      },
    };
  }
  function paste(page) {
    BT().paste();
    setTimeout(() => page.load(), 700);
  }

  // ---- bots, ranks

  function botsView(page) {
    const st = BT().state();
    const best = st.bots.best;
    const working = (b) => (b.busy && b.busy.error ? t(L("Fehler: {e}", "Failed: {e}"), { e: b.busy.error }) : b.busy ? t(b.busy.stage === "packages" ? L("Lädt Python-Pakete …", "Loading Python packages …") : L("Lädt …", "Downloading …")) : "");
    const sizes = (b) => b.sizes.map((n) => `${n}v${n}`).join(", ");
    const community = async (b) => {
      if (b.busy && !b.busy.error) return;
      const yes = await ctx.ui.choice(
        b.ready
          ? { title: t(L("{n} entfernen?", "Remove {n}?"), { n: b.name }), options: [{ label: L("Entfernen", "Remove"), value: 1, kind: "danger" }, { label: L("Abbrechen", "Cancel"), value: 0 }] }
          : { title: t(L("{n} installieren?", "Install {n}?"), { n: b.name }), text: t(L("Lädt den Bot von {by} von GitHub auf diesen PC. Lizenz: {l}", "Downloads the bot by {by} from GitHub onto this PC. Licence: {l}"), { by: b.by, l: b.license }), options: [{ label: L("Installieren", "Install"), value: 1 }, { label: L("Abbrechen", "Cancel"), value: 0 }] }
      );
      if (!yes) return;
      BT().communityDo(b.ready ? "community.remove" : "community.install", b.id);
      setTimeout(() => page.load(), 600);
    };
    return values("bp/bots", [
      { id: "h1", head: L("Stärkste zuerst", "Strongest first") },
      ...st.bots.list.map((b, i) => {
        const r = BT().rankById(b.rank);
        const isBest = best && best.name === b.name && best.gap > 0;
        return {
          id: "b/" + b.id, art: place(i + 1), label: b.name, sub: b.installed === false ? L("Nicht installiert", "Not installed") : b.style ? b.style.name : b.team ? L("Teamspiel gelernt", "Learned team play") : "", cls: "tl-pics" + (b.installed === false ? " s-off" : ""), side: [soft(r ? t(r.name) + (b.rank === "ssl" && b.above > 0.05 ? " +" : "") : ""), picOf(r)], type: "go",
          more: () => [
            ig.panel(null, show(picOf(r), b.name, t(L("Spielt etwa wie {r}", "Plays about like {r}"), { r: r ? t(r.name) : "–" })), ig.kv([[L("Stufe auf der Bot-Skala", "Level on the bot scale"), BT().fmt1(b.native)], b.team ? [L("Teamspiel", "Team play"), t(L("Gelernt", "Learned"))] : null, b.style ? [L("Spielweise", "Style"), b.style.name] : null, b.installed === false ? [L("Installiert", "Installed"), t(L("Nein, kommt mit den Spieler-Bots", "No, comes with the player bots"))] : null])),
            isBest ? ig.panel(L("Gegen einen Supersonic Legend", "Against a Supersonic Legend"), ig.line(t(L("Bot gegen Bot träfe {n} etwa {x}-mal so oft wie ein Bot auf SSL-Niveau. Ein guter Mensch spielt ihn trotzdem aus.", "Bot against bot {n} would score about {x} times as often as a bot at SSL level. A good human still outplays it."), { n: best.name, x: String(best.goals).replace(".", t(L(",", "."))) }))) : null,
          ],
        };
      }),
      { id: "h2", head: L("Unser eigener", "Our own") },
      {
        id: "brain", type: "go", art: ctx.icon("star", 30), label: BT().BRAIN.name, sub: L("Jeder Rang von Bronze bis SSL", "Every rank from Bronze to SSL"), side: BT().brainOn() ? tag(L("An", "On")) : soft(L("Aus", "Off")), run: () => ig.openPage("core.settings"),
        more: () => ig.panel(BT().BRAIN.name, h("p", { class: "s-text" }, t(L("Ohne maschinelles Lernen: spielt wie ein Mensch dieses Rangs, jeder Spieler in seiner eigenen Spielweise. Schwächer heisst später, langsamer und ungenauer, nie zufällige Aussetzer.", "No machine learning: plays like a person of that rank, each player in their own style. Weaker means later, slower and less precise, never random freezes."))), ig.kv([[L("Ein und aus", "On and off"), t(L("Einstellungen, Match & Bots", "Settings, Match & bots"))], [L("Idee und Design", "Idea and design"), "Mr Figg [DUCK]"]])),
      },
      (st.community || []).length ? { id: "h3", head: L("Aus der Community", "From the community") } : null,
      ...(st.community || []).map((b) => ({
        id: "c/" + b.id, type: "go", art: ctx.icon("users", 30), label: b.name, sub: working(b) || (b.from && b.to ? `${t(b.from.name)} – ${t(b.to.name)}` : sizes(b)), side: b.ready ? tag(L("Installiert", "Installed")) : [soft(b.busy && !b.busy.error ? "…" : L("Installieren", "Install")), chevron()], run: () => community(b),
        more: () => ig.panel(b.name, ig.kv([b.from && b.to ? [L("Spielt etwa wie", "Plays about like"), `${t(b.from.name)} – ${t(b.to.name)}`] : null, [L("Modi", "Modes"), sizes(b)], [L("Von", "By"), b.by], [L("Lizenz", "Licence"), b.license], working(b) ? [L("Stand", "State"), working(b)] : null]), h("p", { class: "s-text" }, t(L("Wird erst beim Installieren geladen und spielt dann Spieler, deren Stärke zu ihm passt.", "Downloaded only when you install it; then it plays players whose strength fits it.")))),
      })),
    ]);
  }
  function ranksView() {
    const st = BT().state();
    const name = (r) => (r ? t(r.name) : "–");
    const top = Math.max(1, ...st.ranks.map((r) => r.rating));
    const diff = Array.isArray(st.difficulty) ? st.difficulty : [];
    return values("bp/ranks", [
      diff.length ? { id: "h1", head: L("Was die Schwierigkeit heisst", "What the difficulty means") } : null,
      ...diff.map((d) => ({
        id: "d/" + d.id, type: "go", label: typeof d.name === "string" ? d.name : d.id, art: d.mid ? picOf(BT().rankById(d.mid.id)) : null, sub: d.low && d.high ? `${name(d.low)} – ${name(d.high)}` : "", side: d.id === st.difficultyNow ? tag(L("Jetzt", "Now")) : "",
        more: () => ig.panel(typeof d.name === "string" ? d.name : d.id, h("div", { class: "tl-ranks" }, [[d.low, L("Schwächere", "Weaker")], [d.mid, L("Typisch", "Typical")], [d.high, L("Beste", "Best")]].map(([r, x]) => h("div", null, picOf(r && BT().rankById(r.id)), h("b", { class: "tl-rn" }, name(r)), h("small", null, t(x))))), h("p", { class: "s-text" }, t(L("So spielen die Gegner deiner Liga etwa, eine Schätzung.", "About how the opponents of your league play, an estimate.")))),
      })),
      { id: "h2", head: L("Ränge auf der Bot-Skala", "Ranks on the bot scale") },
      ...[...st.ranks].reverse().map((r) => ({
        id: "r/" + r.id, type: "go", label: name(r), art: picOf(r), side: h("span", { class: "s-num" }, ig.track(r.rating / top), h("b", null, BT().fmt1(r.rating))),
        more: () => ig.panel(null, show(picOf(r), name(r), t(L("Stufe {n}, eine Schätzung", "Level {n}, an estimate"), { n: BT().fmt1(r.rating) }))),
      })),
    ]);
  }

  // ---- one preset

  function edit(page, fn) {
    BT().change(fn);
    page.draw();
  }
  const nameNow = (p) => (typeof p.name === "string" ? p.name : t(p.name));
  function presetRows(page, p, part) {
    const B = BT();
    const st = B.state();
    const num = (id, label, about, value, min, max, step_, fmt, set, more) => ({ id, type: "num", label, about, value, min, max, step: step_, fmt, set: (v) => edit(page, () => set(v)), ...more });
    const sw = (id, label, about, value, set, off) => ({ id, type: "switch", label, about, value: !!value, off, set: (v) => edit(page, () => set(v)) });
    const pick = (id, label, about, value, options, set, more) => ({ id, type: "pick", label, about, value, options, set: (v) => edit(page, () => set(v)), ...more });
    const m = p.manual;
    const tm = p.team;
    const rank = B.rankById(p.rank);
    const adv = part === "advanced";
    const name = { id: "name", type: "text", label: L("Name", "Name"), about: L("Zum Beispiel Diamant-Gegner", "For example Diamond opponents"), max: 40, value: nameNow(p), set: (v) => edit(page, () => (p.name = v)) };
    const source = pick("source", L("Stärke kommt von", "Strength comes from"), p.ignoreSkill ? L("Fester Rang: Schwierigkeit, Rating, Form und Teamchemie zählen nicht.", "A fixed rank: the difficulty, rating, form and team chemistry do not count.") : L("Dein Spielstand: die Schwierigkeit und die Spieler hinter den Bots.", "Your save: the difficulty and the players behind the bots."), p.ignoreSkill ? "rank" : "save", [{ value: "save", label: L("Spielstand", "My save") }, { value: "rank", label: L("Fester Rang", "Fixed rank") }], (v) => (p.ignoreSkill = v === "rank"));
    const strength = p.ignoreSkill
      ? pick("rank", L("Rang", "Rank"), null, p.rank, st.ranks.map((x) => ({ value: x.id, label: x.name })), (v) => (p.rank = v), { more: () => ig.panel(L("Rang", "Rank"), show(picOf(rank), rank ? rank.name : p.rank, rank ? t(L("Bot-Stufe {v}, eine Schätzung", "Bot level {v}, an estimate"), { v: B.fmt1(rank.rating + p.fine) }) : "")) })
      : num("offset", L("Stärker oder schwächer", "Stronger or weaker"), `${B.stepsText(p.offset)}. ${t(L("3 Stufen sind etwa eine Division.", "3 steps are about one division."))}`, p.offset, -20, 20, 1, B.signed, (v) => (p.offset = v));
    const chat = pick("chat", L("Quick-Chat", "Quick chat"), L("Wie oft sie etwas sagen.", "How often they say something."), p.chat, B.CHATS, (v) => (p.chat = v));
    if (!adv) {
      const f = B.feelOf(p);
      const s = B.styleOf(tm);
      return [
        name,
        source,
        strength,
        m.on
          ? { id: "feel", type: "go", label: L("Wie sie spielen", "How they play"), side: [soft(L("Eigene Handicaps", "Own handicaps")), chevron()], about: L("Reaktion, Pausen und Zufall sind von Hand gesetzt, unter «Erweitert».", "Reaction, pauses and chance are set by hand, under \"Advanced\"."), run: () => page.go("advanced"), more: () => ig.panel(L("Wie sie spielen", "How they play"), h("p", { class: "s-text" }, t(L("Reaktion, Pausen und Zufall sind von Hand gesetzt, unter «Erweitert».", "Reaction, pauses and chance are set by hand, under \"Advanced\".")))) }
          : pick("feel", L("Wie sie spielen", "How they play"), f ? f.text : L("Dein eigener Wert aus «Erweitert».", "Your own value from \"Advanced\"."), f ? f.id : "own", [...B.FEELS.map((x) => ({ value: x.id, label: x.title })), ...(f ? [] : [{ value: "own", label: t(L("Eigen ({v} %)", "Own ({v} %)"), { v: p.steady }) }])], (id) => {
              const x = B.FEELS.find((y) => y.id === id);
              if (x) p.steady = x.value;
            }),
        pick("style", L("Deine Mitspieler", "Your team-mates"), s ? s.text : L("Eigene Regeln aus «Erweitert».", "Your own rules from \"Advanced\"."), s ? s.id : "own", [...B.STYLES.map((x) => ({ value: x.id, label: x.title })), ...(s ? [] : [{ value: "own", label: L("Eigen", "Own") }])], (id) => {
          const x = B.STYLES.find((y) => y.id === id);
          if (x) Object.assign(tm, x.team);
        }),
        chat,
      ];
    }
    const chosen = p.bot !== "auto" ? B.botById(p.bot) : null;
    const botText =
      p.bot === B.BRAIN.id
        ? B.brainOn() ? L("Spielt den Rang wie ein Mensch dieses Rangs, in der Spielweise des Spielers.", "Plays the rank like a person of that rank, in the player's style.") : L("Ist aus: bis du ihn unter Einstellungen, Match & Bots einschaltest, spielt der automatisch gewählte Bot.", "Is off: until you switch it on under Settings, Match & bots, the automatic pick plays.")
        : chosen && chosen.installed === false ? L("Nicht installiert: es spielt der automatisch gewählte Bot.", "Not installed: the automatic pick plays instead.")
        : p.bot === "nexto" ? L("Nexto spielt höchstens auf seiner eigenen Stufe (90) und nicht schwächer als etwa Gold II.", "Nexto plays at most at its own level (90) and no weaker than about Gold II.")
        : p.bot === "auto" ? L("Der Bot, der von sich aus knapp über der Stärke liegt, wenig gebremst.", "The bot whose own level is just above the strength, held back a little.")
        : L("Spielt immer, auf die Stärke gebremst, wenn er stärker ist.", "Always plays, held back to the strength when it is stronger.");
    const pc = (v) => `${v} %`;
    return [
      { id: "h0", head: L("Preset", "Preset") },
      name,
      { id: "note", type: "text", label: L("Notiz", "Note"), about: L("Wofür ist es gedacht?", "What is it for?"), max: 240, value: typeof p.note === "string" ? p.note : t(p.note), set: (v) => edit(page, () => (p.note = v)) },
      pick("bot", L("Spielt mit", "Played by"), botText, p.bot, [{ value: "auto", label: L("Automatisch", "Automatic") }, ...st.bots.list.map((b) => ({ value: b.id, label: { en: `${b.name} · ${B.fmt1(b.native)}` } })), { value: B.BRAIN.id, label: { en: B.BRAIN.name } }], (v) => (p.bot = v)),
      { id: "h1", head: L("Wie stark", "How strong") },
      source,
      strength,
      p.ignoreSkill ? num("fine", L("Feinjustierung", "Fine adjustment"), L("Punkte auf der Bot-Skala, etwa 3 sind spürbar.", "Points on the bot scale, about 3 are noticeable."), p.fine, -10, 10, 0.5, B.signed, (v) => (p.fine = v)) : null,
      ...(p.ignoreSkill
        ? []
        : [
            pick("form", L("Tagesform", "Form of the day"), L("Pro Match etwas besser oder schlechter, das ganze Match gleich.", "A little better or worse per match, the same all match."), p.form, [{ value: "off", label: L("Aus", "Off") }, { value: "light", label: L("Leicht", "Light") }, { value: "normal", label: L("Normal", "Normal") }, { value: "strong", label: L("Stark", "Strong") }], (v) => (p.form = v)),
            sw("chem", L("Teamchemie der Mitspieler", "Team chemistry of the team-mates"), L("Gute Chemie: ruhiger und schärfer. Schlechte: fahriger.", "Good chemistry: calmer and sharper. Poor: more erratic."), p.chemistry, (v) => (p.chemistry = v)),
            sw("rival", L("Rivalen geben alles", "Rivals go all out"), L("Spielt dein Rivale mit, spielt sein Team ohne Zufall.", "When your rival plays, their team plays without the randomness."), p.rival, (v) => (p.rival = v)),
          ]),
      { id: "h2", head: L("Wie sie spielen", "How they play") },
      num("steady", L("Gleichmässig", "Steady"), m.on ? L("Aus, solange eigene Handicaps an sind (ausser in Ranked).", "Off while your own handicaps are on (except in ranked).") : L("100 %: kein Zufall, schwächer heisst später reagieren. 0 %: wie im Spiel, mit zufälligen Aussetzern.", "100 %: no chance, weaker means reacting later. 0 %: as in the game, with random freezes."), p.steady, 0, 100, 5, pc, (v) => (p.steady = v), { off: m.on }),
      sw("manual", L("Eigene Handicaps", "Own handicaps"), L("Für Experten: Reaktion, Pausen, Aussetzer und Zufall selbst setzen. Nicht in Ranked.", "For experts: set reaction, pauses, freezes and randomness yourself. Not in ranked."), m.on, (v) => (m.on = v)),
      ...(m.on
        ? [
            num("reaction", L("Reaktionszeit", "Reaction time"), L("So spät sieht der Bot Ball und Autos.", "How late the bot sees the ball and the cars."), m.reaction, 0, 500, 10, (v) => `${v} ms`, (v) => (m.reaction = v)),
            num("pauses", L("Gleichmässige Pausen", "Even pauses"), L("Anteil der Momente, in denen der Bot seine Eingaben hält, gleichmässig verteilt.", "Share of moments in which the bot keeps its inputs, spread evenly."), m.pauses, 0, 90, 5, pc, (v) => (m.pauses = v)),
            num("freezes", L("Zufällige Aussetzer", "Random freezes"), L("Wie die Pausen, aber zufällig verteilt. Bei Nexto gleichmässig.", "Like the pauses, but at random. Even for Nexto."), m.freezes, 0, 90, 5, pc, (v) => (m.freezes = v)),
            num("random", L("Zufällige Entscheidungen", "Random decisions"), L("Wie oft der Bot würfelt statt das Beste zu tun (Nexto, Ripple).", "How often the bot rolls the dice instead of doing the best (Nexto, Ripple)."), m.random, 0, 100, 5, pc, (v) => (m.random = v)),
          ]
        : []),
      { id: "h3", head: L("Teamspiel und Chat", "Team play and chat") },
      sw("teamBots", L("Teamspieler als Mitspieler", "Team players as team-mates"), L("Bei «Automatisch» nur Bots, die Teamspiel gelernt haben (Ripple, Nexto, Seer).", "With \"Automatic\" only bots that learned team play (Ripple, Nexto, Seer)."), tm.teamBots, (v) => (tm.teamBots = v), p.bot !== "auto"),
      sw("noBump", L("Kein Rempeln", "No bumping"), L("Mitspieler weichen dir aus.", "Team-mates steer around you."), tm.noBump, (v) => (tm.noBump = v)),
      sw("yield", L("Ball lassen", "Leave you the ball"), L("Bist du klar zuerst am Ball, lassen sie ihn dir.", "When you are clearly first, they leave it to you."), tm.yieldBall, (v) => (tm.yieldBall = v)),
      tm.yieldBall ? pick("yieldWhen", L("Ball lassen ab", "Leave the ball from"), L("Wie weit du vorne sein musst.", "How far ahead you have to be."), tm.yieldWhen, [{ value: "early", label: L("Knapp vorne", "Just ahead") }, { value: "normal", label: L("Normal", "Normal") }, { value: "late", label: L("Klar vorne", "Well ahead") }], (v) => (tm.yieldWhen = v)) : null,
      sw("boost", L("Boost-Disziplin", "Boost discipline"), L("Mit genug Boost lassen sie dir das grosse Pad.", "With enough boost they leave you the big pad."), tm.boostDiscipline, (v) => (tm.boostDiscipline = v)),
      sw("pass", L("Flanken", "Centring"), L("Stehst du frei, legen sie eher in die Mitte.", "When you are open, they rather centre."), tm.passHelp, (v) => (tm.passHelp = v)),
      sw("teamwork", L("Bots unter sich", "Bots among themselves"), L("Zwei Bots im selben Team gehen nicht beide auf den Ball. Für beide Teams.", "Two bots in the same team don't both go for the ball. For both teams."), tm.teamwork, (v) => (tm.teamwork = v)),
      chat,
    ];
  }
  function testRows(page) {
    const T = BT().test;
    const pick = (id, label, value, options, set, about) => ({ id, type: "pick", label, about, value, options, set: (v) => (set(v), page.draw()) });
    return [
      pick("size", L("Modus", "Mode"), T.size, [1, 2, 3].map((n) => ({ value: n, label: { en: `${n}v${n}` } })), (v) => (T.size = v), T.size === 1 && T.sides === "mates" ? L("Im 1v1 hast du keine Mitspieler: das Preset spielt dann für die Gegner.", "In 1v1 you have no team-mates: the preset then plays for the opponents.") : null),
      pick("sides", L("Preset für", "Preset for"), T.sides, [{ value: "opponents", label: L("Gegner", "Opponents") }, { value: "mates", label: L("Dein Team", "Your team") }, { value: "both", label: L("Beide Teams", "Both teams") }], (v) => (T.sides = v)),
      pick("minutes", L("Länge", "Length"), T.minutes, [{ value: 1, label: L("1 Minute", "1 minute") }, { value: 2, label: L("2 Minuten", "2 minutes") }, { value: 5, label: L("5 Minuten", "5 minutes") }], (v) => (T.minutes = v), L("1 und 2 Minuten brauchen unser BakkesMod-Plugin, sonst sind es 5.", "1 and 2 minutes need our BakkesMod plugin, otherwise it is 5.")),
    ];
  }
  function editView(page, part) {
    if (!BT().draft()) BT().startDraft(null);
    const d = BT().draft();
    const p = d.preset;
    const used = d.id ? BT().usedFor(d.id) : [];
    const title = nameNow(p) || t(L("Neues Preset", "New preset"));
    if (part === "test") {
      const st = BT().state();
      return {
        title,
        sub: L("Schnelltest im Kick Off", "Quick test in Kick Off"),
        ...values("bp/test", testRows(page), ig.panel(L("Schnelltest", "Quick test"), h("p", { class: "s-text" }, t(L("Ein kurzes Match (Bo1) in Rocket League mit diesem Preset, auch ungespeichert.", "A short match (Bo1) in Rocket League with this preset, saved or not."))), st.inCareer ? h("div", { class: "ig-note" }, ctx.icon("info", 22), t(L("Deine Karriere wird vorher gespeichert und geschlossen.", "Your career is saved and closed first."))) : null)),
        bar: { say: [t(BT().TARGET[BT().test.sides] || L("Beide Teams", "Both teams")), h("strong", null, `${BT().test.size}v${BT().test.size}`)], cta: { key: "bp/go", icon: "play", title: L("Jetzt testen", "Test now"), busy: BT().test.busy, off: BT().test.busy || !st.kickoff, run: () => BT().quickTest() } },
      };
    }
    return {
      title,
      sub: used.length ? used.map((k) => t(BT().TARGET[k])).join(" · ") : d.id ? L("Spielt noch nirgends", "Plays nowhere yet") : L("Wird dein eigenes Preset", "Becomes your own preset"),
      ...values("bp/ed/" + part, presetRows(page, p, part), inShort(p)),
      bar: {
        say: [d.dirty ? h("strong", null, t(L("Nicht gespeichert", "Not saved"))) : d.id ? t(L("Gespeichert", "Saved")) : t(L("Noch nicht gespeichert", "Not saved yet"))],
        more: [ig.btn2("bp/more", "menu", L("Mehr", "More"), () => more(page)), d.id ? ig.btn2("bp/assign", "users", L("Zuweisen", "Assign"), () => give(page)) : null].filter(Boolean),
        cta: { key: "bp/save", icon: "save", title: L("Speichern", "Save"), off: !!d.id && !d.dirty, run: () => save(page, false) },
      },
    };
  }
  function save(page, asNew) {
    const p = BT().draft().preset;
    if (!nameNow(p).trim()) return write({ id: "name", type: "text", label: L("Wie soll es heissen?", "What should it be called?"), about: L("Zum Beispiel Diamant-Gegner", "For example Diamond opponents"), max: 40, value: "", set: (v) => v && (edit(page, () => (p.name = v)), save(page, asNew)) });
    BT().save(asNew);
    setTimeout(() => page.load(), 700);
  }
  async function give(page) {
    const d = BT().draft();
    if (d.dirty) return ctx.ui.toast(t(L("Speichere es zuerst", "Save it first")), "error");
    const k = await ctx.ui.choice({ title: t(L("«{name}» zuweisen", "Assign \"{name}\""), { name: nameNow(d.preset) }), options: SIDES.map((x) => ({ label: BT().TARGET[x], hint: BT().TARGET_TEXT[x], value: x })) });
    if (k) assign(page, k, d.id);
  }
  async function more(page) {
    const d = BT().draft();
    const what = await ctx.ui.choice({
      title: nameNow(d.preset) || L("Neues Preset", "New preset"),
      options: [
        { label: L("Code kopieren", "Copy code"), hint: L("Zum Teilen, zum Beispiel auf Discord", "To share, for example on Discord"), value: "copy" },
        d.id ? { label: L("Als neues speichern", "Save as new"), value: "new" } : null,
        d.dirty ? { label: L("Änderungen verwerfen", "Discard changes"), value: "drop" } : null,
        d.id ? { label: L("Löschen", "Delete"), value: "del", kind: "danger" } : null,
      ].filter(Boolean),
    });
    if (what === "copy") BT().copy();
    if (what === "new") save(page, true);
    if (what === "drop") {
      await forget();
      if (d.from && BT().presetById(d.from)) BT().startDraft(d.from);
      else page.sub = null;
      page.draw();
    }
    if (what === "del") {
      const yes = await ctx.ui.choice({ title: t(L("«{name}» löschen?", "Delete \"{name}\"?"), { name: nameNow(d.preset) }), text: L("Die Datei wird aus dem Presets-Ordner gelöscht. Wo es zugewiesen war, gelten wieder die normalen Einstellungen.", "The file is deleted from the presets folder. Where it was assigned, the normal settings apply again."), options: [{ label: L("Löschen", "Delete"), value: 1, kind: "danger" }, { label: L("Abbrechen", "Cancel"), value: 0 }] });
      if (!yes) return;
      await page.do(async () => {
        await BT().invoke("presets.remove", { id: d.id });
        await forget();
        page.sub = null;
      });
    }
  }
  /** the work in progress is gone, on both sides */
  async function forget() {
    BT().setDraft(null);
    await BT().invoke("presets.draft", {}).catch(() => {});
  }

  const presets = deep(
    ig.own("bot-tuning.presets", {
      place: "settings",
      mid: true,
      title: L("Bot-Presets", "Bot presets"),
      sub: (_, part) => (part === "presets" ? L("Wie die Bots spielen", "How the bots play") : L("Alle Ränge sind eine Schätzung", "All ranks are an estimate")),
      when: () => !!BT(),
      get every() {
        const st = BT() && BT().state();
        return st && (st.community || []).some((b) => b.busy && !b.busy.error) ? 1500 : 8000;
      },
      load: () => first(presets, async () => (assigning ? BT().state() : await BT().load(true))),
      parts: () =>
        presets.sub
          ? [{ id: "simple", title: L("Einfach", "Simple") }, { id: "advanced", title: L("Erweitert", "Advanced") }, { id: "test", title: L("Testen", "Test") }]
          : [{ id: "presets", title: L("Presets", "Presets") }, { id: "bots", title: L("Bots", "Bots") }, { id: "ranks", title: L("Ränge", "Ranks") }],
      sig: () => [BT().state(), BT().draft(), BT().test, presets.sub],
      view: (_, part, page) => (page.sub ? editView(page, part) : part === "bots" ? botsView(page) : part === "ranks" ? ranksView() : presetsView(page)),
      action(a, page) {
        if (turn(a, page, false)) return true;
        if (a !== "aux") return false;
        if (!page.sub && page.part === "presets") return openPreset(page, null), true;
        if (page.sub && page.part !== "test") return save(page, false), true;
        return false;
      },
      hints: (_, part) => (presets.sub ? (part === "test" ? [] : [["aux", L("Speichern", "Save"), () => save(presets, false)]]) : part === "presets" ? [["aux", L("Neues Preset", "New preset"), () => openPreset(presets, null)]] : []),
    })
  );
};
