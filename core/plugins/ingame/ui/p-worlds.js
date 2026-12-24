"use strict";

/**
 * "Your worlds" and the World editor before a career. The game's own pages are made for the mouse: with a controller the
 * selection jumped between the two columns, and the regions and tabs could not be reached. Here they are pages like all
 * the others. The world itself (window variables wEd, wTeam ...), its rules and its saving stay the game's: what is
 * changed here goes through the game's own functions.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.kit || !ig.tools || !ig.tools.pick) return;
  const { h, L, t, text, safe } = ig;
  const { show } = ig.kit;
  const T = ig.tools;
  const g = (/** @type {string} */ n) => ctx.game.get(n);
  const call = (/** @type {string} */ n, /** @type {any[]} */ ...a) => g(n)(...a);
  const app = () => document.querySelector("#app");

  /** one of the game's buttons, pressed for it (its page is under ours) @param {Record<string, any>} data */
  function act(data) {
    const b = h("button", { hidden: true });
    Object.assign(b.dataset, data);
    (app() || document.body).append(b);
    b.click();
    b.remove();
    setTimeout(ig.sync, 40);
  }
  const html = (/** @type {string} */ s) => {
    const el = document.createElement("template");
    el.innerHTML = s;
    return el.content.firstElementChild;
  };
  const tag = (/** @type {any} */ x) => h("em", { class: "st-you" }, text(x));
  const stars = (/** @type {number} */ n) => h("span", { class: "tl-stars" }, "★".repeat(Math.round(n || 0)));
  const crest = (/** @type {any} */ v, big = false) => (v ? (v.logo ? h("img", { src: call("logoSrc", v.logo), alt: "", loading: "lazy" }) : html(call("wCrest", v, big ? "wed-big" : "small"))) : ctx.icon("shield", big ? 90 : 30));
  const face = (/** @type {any} */ p, cls = "") => (p && p.face ? ig.photo(p.face, cls, `${p.x}% ${p.y}%`) : ig.photo(safe(() => ctx.ui.asset("misc/player-silhouette.png"), ""), [cls, "st-nobody"].filter(Boolean).join(" "), "50% 100%"));
  const flag = (/** @type {string} */ n) => {
    const f = n && safe(() => g("preFlags")[n], null);
    return f ? h("img", { src: "flags/" + encodeURI(f), alt: "" }) : ctx.icon("globe", 28);
  };
  const nation = (/** @type {string} */ n) => (n ? String(safe(() => call("nationText", n), n) || n) : t(L("Kein Land", "No country")));
  const years = (/** @type {any} */ y) => t(L("Kader {year}", "{year} rosters"), { year: y || 2026 });

  // ------------------------------------------------------------------ which of the two shows

  const before = ig.preFront;
  const mine = () => (document.querySelector("#app .wed") && safe(() => g("wEd"), null) ? "tab/worlds.edit" : document.querySelector("#app .pl-screen") && g("preStep") === "worlds" ? "tab/worlds.list" : "");
  ig.preFront = () => {
    const f = (before ? before() : "") || mine();
    // the steps of a new career have no place here
    document.documentElement.classList.toggle("ig-worlds", f.startsWith("tab/worlds."));
    return f;
  };

  // ------------------------------------------------------------------ your worlds

  const worlds = () => g("worldsList");
  const when = (/** @type {any} */ x) => (x ? String(safe(() => call("saveStampText", x), "")).replace(/<[^>]*>/g, "") : "–");
  async function create() {
    const list = (safe(() => g("preRosterYears"), []) || []).slice();
    let year = safe(() => call("newWorldYear"), null);
    if (list.length > 1) {
      const i = await ctx.ui.choice({ title: L("Neue Welt", "New world"), text: L("Mit welchen Kadern fängt sie an?", "Which rosters does it start with?"), options: list.map((/** @type {number} */ y, /** @type {number} */ k) => ({ label: years(y), value: k + 1, tag: y === year ? L("Vorschlag", "Suggested") : null })) });
      if (!i) return;
      year = list[i - 1];
      act({ action: "w-year", year });
    }
    act({ action: "w-new" });
    // a name first, as with every other new thing
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (ig.state.front === "tab/worlds.edit") return void rename();
    }
  }
  async function remove(/** @type {any} */ w) {
    if (!(await ig.more.ask(t(L("{name} löschen?", "Delete {name}?"), { name: w.name }), t(L("Karrieren, die du damit begonnen hast, gehen weiter.", "Careers you started from it keep going.")), t(L("Löschen", "Delete")), true))) return;
    // the game asks twice with the same button
    act({ action: "w-delete", id: w.id });
    act({ action: "w-delete", id: w.id });
    setTimeout(ig.sync, 300);
  }
  ig.own("worlds.list", {
    over: true,
    place: "page",
    title: L("Eigene Welten", "Your worlds"),
    sub: L("Die Liga, mit der eine Karriere beginnt", "The league a career starts from"),
    load: () => ({}),
    sig: () => worlds(),
    back: () => (ig.preBack(), setTimeout(ig.sync, 40), true),
    view() {
      const list = worlds();
      const items = [
        { id: "new", icon: "plus", title: L("Neue Welt", "New world"), about: L("Setze eigene Clubs ein, erstelle Spieler und verschiebe sie zwischen den Kadern. Wähle die Welt danach beim Start einer neuen Karriere.", "Put your own clubs in, make players and move them between squads. Then pick the world when you start a new career."), run: create },
        { id: "import", icon: "inbox", title: L("Welt importieren", "Import a world"), about: L("Eine Welt, die dir jemand als Datei geschickt hat. Lege sie in deinen Ordner Downloads.", "A world somebody sent you as a file. Put it into your Downloads folder."), run: () => act({ action: "w-import" }) },
        list && list.length ? { id: "h", head: L("Deine Welten", "Your worlds") } : null,
        ...(list || []).map((/** @type {any} */ w) => ({ id: "w:" + w.id, w })),
      ].filter(Boolean);
      const ld = ig.listDetail({
        id: "worlds",
        items,
        key: (x) => x.id,
        head: (x) => x.head,
        row: (x) => (x.w ? { art: ctx.icon("globe", 30), title: x.w.name, sub: call("worldChangesText", x.w), side: years(x.w.rosterYear) } : { art: ctx.icon(x.icon, 28), title: x.title }),
        run: (x) => (x.w ? act({ action: "w-open", id: x.w.id }) : x.run()),
        detail: (x) =>
          x.w
            ? [
                ig.panel(x.w.name, ig.kv([[L("Kader", "Rosters"), x.w.rosterYear || "–"], [L("Eigene Clubs", "Clubs of your own"), x.w.clubs || 0], [L("Eigene Spieler", "Players made"), x.w.players || 0], [L("Geänderte Kader", "Squads changed"), x.w.squads || 0], [L("Zuletzt geändert", "Last modified"), when(x.w.updated)]])),
                h("div", { class: "g-btns" }, ig.btn2("worlds/open", "edit", L("Bearbeiten", "Edit"), () => act({ action: "w-open", id: x.w.id })), ig.btn2("worlds/export", "save", L("Exportieren", "Export"), () => act({ action: "w-export", id: x.w.id })), ig.btn2("worlds/delete", "trash", L("Löschen", "Delete"), () => remove(x.w))),
              ]
            : ig.panel(x.title, h("p", { class: "s-text" }, text(x.about))),
      });
      return { left: { nodes: ig.scroll("worlds", ld.list) }, right: { nodes: ld.detail } };
    },
  });

  // ------------------------------------------------------------------ the World editor

  const W = () => g("wEd");
  let rev = 0;
  const draw = () => (rev++, page.draw());
  /** something in the world changed: saved by the game a moment later */
  const changed = () => (call("wSaveSoon"), draw());
  const viewOf = (/** @type {string} */ name) => call("wTeamView", name);
  const nameOf = (/** @type {string} */ name) => (viewOf(name) || {}).name || t(L("Club ohne Namen", "Unnamed club"));
  const shortOf = (/** @type {any} */ r) => r.short || r.name;
  const groups = () => W().base.map((/** @type {any} */ r) => ({ id: r.id, title: shortOf(r) }));
  const lineOf = (/** @type {any} */ p) => [p.rating != null ? p.rating : null, p.age ? t(L("{n} Jahre", "{n} years old"), { n: p.age }) : null, p.nation ? nation(p.nation) : null].filter((x) => x != null).join(" · ");
  const rename = () => T.write({ id: "world", type: "text", max: 40, label: L("Name der Welt", "World name"), value: W().world.name, set: (/** @type {string} */ v) => v && ((W().world.name = v), changed()) });
  const isPlayer = () => page.part === "players";

  async function findClub() {
    const items = W().base.flatMap((/** @type {any} */ r) => r.teams.map((/** @type {any} */ b) => ((v) => ({ id: b.name, title: v.name || b.name, find: `${b.name} ${v.abbrev} ${b.players.map((/** @type {any} */ p) => p.name).join(" ")}`, sub: r.name, group: r.id, art: () => crest(v), side: v.custom ? tag(L("Eigener", "Yours")) : null }))(viewOf(b.name))));
    const id = await T.pick(L("Club suchen", "Search a club"), items, { groups: groups(), group: isPlayer() ? "" : page.part, hint: L("Club oder Spieler suchen", "Search a club or a player") });
    if (id != null) toClub(id);
  }
  function toClub(/** @type {string} */ name) {
    const r = W().base.find((/** @type {any} */ x) => x.teams.some((/** @type {any} */ b) => b.name === name));
    if (r) page.part = r.id;
    ig.pick("we/" + (r ? r.id : ""), name);
    page.open({ kind: "club", name });
  }

  /** a player for a squad: from another one, a free agent, one of your own or a new one @param {string} name @param {number} [slot] none: one more */
  async function choosePlayer(name, slot) {
    const add = slot == null;
    const w = W();
    const at = call("wPlacement");
    const old = add ? null : call("wRoster", name)[slot];
    const leaves = old && call("wPlayerView", old);
    const refs = [
      ...w.world.players.map((/** @type {any} */ p) => ["c:" + p.id, "mine"]),
      ...w.base.flatMap((/** @type {any} */ r) => r.teams.flatMap((/** @type {any} */ b) => b.players.map((/** @type {any} */ p) => [p.ref, r.id]))),
      ...(w.freeAgents || []).map((/** @type {any} */ p) => [p.ref, "free"]),
    ];
    const items = refs
      .filter(([ref]) => ref !== old && !(add && at.has(ref) && at.get(ref).team === name))
      .map(([ref, group]) => {
        const p = call("wPlayerView", ref);
        const now = at.get(ref);
        return p && { id: ref, title: p.name, group, sub: () => [lineOf(p), now ? nameOf(now.team) : t(L("Free Agent", "Free agent"))].join(" · "), art: () => face(p) };
      })
      .filter(Boolean);
    items.unshift({ id: "new", title: t(L("Neuer Spieler", "New player")), group: "*", sub: "", art: () => ctx.icon("plus", 26) });
    const id = await T.pick(add ? t(L("Wer kommt zu {club}?", "Who joins {club}?"), { club: nameOf(name) }) : t(L("Wer spielt statt {name}?", "Who plays instead of {name}?"), { name: leaves ? leaves.name : "?" }), items, {
      groups: [...groups(), { id: "free", title: L("Free Agents", "Free agents") }, ...(w.world.players.length ? [{ id: "mine", title: L("Eigene", "Yours") }] : [])],
      hint: L("Spieler suchen", "Search a player"),
    });
    if (id == null) return;
    const made = id === "new" ? call("wNewPlayer") : null;
    if (id === "new" && !made) return;
    const ref = made ? "c:" + made.id : id;
    if (!add) call("wAssign", name, slot, ref);
    else if (call("wAdd", name, ref) === "short") {
      const from = call("wPlacement").get(ref);
      return void ctx.ui.toast(t(L("{club} hat nur noch {n} Spieler, da kann niemand weg.", "{club} only has {n} players left, so nobody can leave it."), { club: from ? nameOf(from.team) : "", n: call("wSquadMin") }), "error");
    }
    if (made) page.open({ kind: "player", id: made.id, from: { kind: "club", name } });
    changed();
    if (made) nameIt(made);
  }
  const nameIt = (/** @type {any} */ p) => T.write({ id: "pn", type: "text", max: 24, label: L("Name des Spielers", "Player name"), value: p.name, set: (/** @type {string} */ v) => ((p.name = v), changed()) });

  /** the club goes to another place of the league (its region, its events, its budget) */
  async function moveClub(/** @type {string} */ name) {
    const items = W().base.flatMap((/** @type {any} */ r) => r.teams.filter((/** @type {any} */ b) => !W().world.teams[b.name]).map((/** @type {any} */ b) => ({ id: b.name, title: b.name, sub: r.name, group: r.id, art: () => crest(viewOf(b.name)), side: stars(b.stars) })));
    const to = await T.pick(t(L("Wessen Platz nimmt {club} ein?", "Whose place does {club} take?"), { club: nameOf(name) }), items, { groups: groups(), group: "", hint: L("Club suchen", "Search a club") });
    if (to == null || !call("wMoveClub", name, to)) return;
    page.sub = null;
    toClub(to);
    changed();
  }
  async function logo(/** @type {string} */ name, /** @type {any} */ own) {
    const has = own.logo ? await ctx.ui.choice({ title: L("Logo", "Logo"), options: [{ label: L("Bild wählen", "Choose a picture"), value: 1 }, { label: L("Logo entfernen", "Remove the logo"), value: 2 }] }) : 1;
    if (has === 2) return (own.logo = own.logoLum = null), changed();
    if (has !== 1) return;
    ctx.game.set("wTeam", name);
    await call("wUpload", "logo");
    draw();
  }
  function official(/** @type {string} */ name) {
    // what the game's own button does
    const list = call("wOfficialRoster", name);
    list.forEach((/** @type {string} */ ref, /** @type {number} */ i) => (i < call("wRoster", name).length ? call("wAssign", name, i, ref) : call("wAdd", name, ref)));
    const now = call("wRoster", name);
    if (now.length > list.length) call("wSetRoster", name, now.slice(0, Math.max(list.length, call("wSquadMin"))));
    changed();
  }

  function clubView(/** @type {string} */ name) {
    const w = W();
    const base = call("wBaseTeam", name);
    const v = viewOf(name);
    const own = w.world.teams[name];
    const roster = call("wRoster", name);
    const put = (/** @type {string} */ k) => (/** @type {any} */ x) => ((own[k] = x), changed());
    const paint = (/** @type {number} */ i) => (/** @type {string} */ x) => ((own.colors[i] = x), changed());
    const min = call("wSquadMin");
    const items = [
      !own
        ? {
            id: "own", type: "go", art: ctx.icon("edit", 28), label: L("Eigener Club statt diesem", "Replace with a club of your own"),
            about: t(L("Dein Club nimmt den Platz von {club} ein: Region, Events, Budget und die Ziele des Vorstands.", "Your club takes {club}'s place: its region, its events, its budget and what its board expects."), { club: name }),
            run: () => {
              const c = (base.colors || []).filter((/** @type {string} */ x) => /^#[0-9a-f]{6}$/i.test(x));
              const mine = (w.world.teams[name] = { name: "", abbrev: "", colors: [c[0] || "#3a6ea5", c[1] || "#101010"], logo: null, logoLum: null });
              changed();
              T.write({ id: "cn", type: "text", max: 32, label: L("Name deines Clubs", "Name of your club"), value: "", set: (/** @type {string} */ x) => ((mine.name = x), changed()) });
            },
          }
        : null,
      ...(own
        ? [
            { id: "name", type: "text", max: 32, label: L("Name", "Name"), value: own.name, set: put("name") },
            { id: "tag", type: "text", max: 4, label: L("Kürzel", "Tag"), value: own.abbrev || v.abbrev, about: L("2 bis 4 Buchstaben oder Zahlen. Leer: aus dem Namen.", "2 to 4 letters or numbers. Empty: from the name."), set: (/** @type {string} */ x) => put("abbrev")(x.toUpperCase().replace(/[^A-Z0-9]/g, "")) },
            { id: "logo", type: "go", art: crest(v), label: L("Logo", "Logo"), sub: own.logo ? "" : L("Kein Bild: das Kürzel auf den Farben", "No picture: the tag on the colours"), about: L("Am besten ein PNG mit durchsichtigem Hintergrund.", "A PNG with a see-through background looks best."), run: () => logo(name, own) },
            { id: "c1", type: "color", label: L("Farbe 1", "Colour 1"), value: own.colors[0], set: paint(0) },
            { id: "c2", type: "color", label: L("Farbe 2", "Colour 2"), value: own.colors[1], set: paint(1) },
          ]
        : []),
      { id: "hs", head: t(L("Kader: {n} von {max}, die ersten drei spielen", "Squad: {n} of {max}, the first three start"), { n: roster.length, max: call("wSquadMax") }) },
      ...roster.map((/** @type {string} */ ref, /** @type {number} */ i) => {
        const p = call("wPlayerView", ref) || { name: "?" };
        return {
          id: "s" + i, type: "go", art: face(p), label: p.name, sub: lineOf(p), side: p.made ? tag(L("Eigener", "Yours")) : undefined,
          more: () => ig.panel(null, show(face(p), p.name, lineOf(p))),
          run: async () => {
            const k = await ctx.ui.choice({ title: p.name, text: lineOf(p), options: [{ label: L("Ersetzen", "Replace"), value: 1 }, p.made ? { label: L("Bearbeiten", "Edit"), value: 2 } : null, roster.length > min ? { label: L("Aus dem Kader nehmen", "Take out of the squad"), value: 3 } : null].filter(Boolean) });
            if (k === 1) return choosePlayer(name, i);
            if (k === 2) return page.open({ kind: "player", id: ref.slice(2), from: { kind: "club", name } });
            if (k === 3 && call("wDrop", name, i)) changed();
          },
        };
      }),
      roster.length < call("wSquadMax") ? { id: "add", type: "go", art: ctx.icon("plus", 28), label: L("Spieler hinzufügen", "Add player"), about: L("Aus einem anderen Kader, ein Free Agent oder ein neuer Spieler.", "From another squad, a free agent or a new player."), run: () => choosePlayer(name) } : null,
      w.world.rosters[name] ? { id: "off", type: "go", art: ctx.icon("refresh", 26), label: L("Offizieller Kader zurück", "Put the official squad back"), about: "", run: () => official(name) } : null,
      ...(own
        ? [
            { id: "hp", head: L("Platz in der Liga", "Place in the league") },
            { id: "move", type: "go", art: ctx.icon("swap", 28), label: L("Platz eines anderen Clubs nehmen", "Move to another club's place"), about: L("Dein Club zieht mit seinem Kader um: andere Region, andere Events, anderes Budget.", "Your club moves with its squad: another region, other events, another budget."), run: () => moveClub(name) },
            {
              id: "back", type: "go", art: ctx.icon("trash", 26), label: t(L("{club} zurückholen", "Put {club} back"), { club: name }), about: L("Dein Club verschwindet aus dieser Welt.", "Your club leaves this world."),
              run: async () => {
                if (!(await ig.more.ask(t(L("{club} zurückholen?", "Put {club} back?"), { club: name }), t(L("Dein Club verschwindet aus dieser Welt.", "Your club leaves this world.")), t(L("Zurückholen", "Put back"))))) return;
                delete w.world.teams[name];
                changed();
              },
            },
          ]
        : []),
    ];
    const r = w.base.find((/** @type {any} */ x) => x.teams.includes(base)) || {};
    return { title: v.name || t(L("Club ohne Namen", "Unnamed club")), sub: [r.name, own ? t(L("Statt {club}", "In place of {club}"), { club: name }) : ""].filter(Boolean).join(" · "), ...T.values("we/club", items, null, ig.panel(null, h("div", { class: "wd-club" }, h("span", null, crest(v, true)), h("div", null, h("b", null, v.name || "–"), stars(base.stars))))) };
  }

  function playerView(/** @type {string} */ id) {
    const w = W();
    const p = call("wMade", id);
    if (!p) return null;
    const put = (/** @type {string} */ k) => (/** @type {any} */ v) => ((p[k] = v), changed());
    const at = call("wPlacement").get("c:" + id);
    const bots = ((w.bots && w.bots.choices) || []).filter((/** @type {any} */ b) => b.style);
    const auto = safe(() => call("wBotChoice", call("wRandomBot", p.name)), null);
    const v = call("wPlayerView", "c:" + id);
    const items = [
      { id: "name", type: "text", max: 24, label: L("Name", "Name"), value: p.name, set: put("name") },
      {
        id: "nation", type: "go", art: flag(p.nation), label: L("Land", "Country"), sub: nation(p.nation),
        run: async () => {
          const n = await T.pick(L("Welches Land?", "Which country?"), [{ id: "", title: nation(""), group: "*" }, ...Object.keys(g("preFlags") || {}).map((n) => ({ id: n, title: nation(n), find: n, art: () => flag(n) })).sort((a, b) => a.title.localeCompare(b.title))], { now: p.nation || "", hint: L("Land suchen", "Search a country") });
          if (n != null) put("nation")(n || null);
        },
      },
      { id: "age", type: "num", min: 15, max: 40, step: 1, jump: 5, label: L("Alter", "Age"), value: p.age, fmt: String, set: put("age") },
      { id: "rating", type: "num", min: 40, max: 99, step: 1, jump: 5, label: L("Rating", "Rating"), value: p.rating, fmt: String, set: (/** @type {number} */ n) => ((p.rating = n), p.potential != null && p.potential < n && (p.potential = n), changed()) },
      { id: "pot", type: "num", min: p.rating, max: 99, step: 1, jump: 5, label: L("Potenzial", "Potential"), value: p.potential == null ? p.rating : p.potential, sub: p.potential == null ? L("Automatisch: das Spiel schätzt es", "Automatic: the game estimates it") : "", fmt: (/** @type {number} */ n) => (p.potential == null ? "–" : String(n)), set: put("potential") },
      bots.length ? { id: "bot", type: "pick", label: L("Spielstil", "Playstyle"), about: L("Wie er im Match spielt.", "How he plays in a match."), value: p.bot || "", options: [{ value: "", label: t(L("Zufällig: {style}", "Random: {style}"), { style: auto ? call("wStyleText", auto.style) : "–" }) }, ...bots.map((/** @type {any} */ b) => ({ value: b.id, label: `${call("wStyleText", b.style)} · ${b.name}` }))], set: (/** @type {string} */ x) => (x ? (p.bot = x) : delete p.bot, changed()) } : null,
      {
        id: "photo", type: "go", art: face(v), label: L("Bild", "Picture"), sub: p.photo ? "" : L("Kein Bild", "No picture"),
        run: async () => {
          const k = p.photo ? await ctx.ui.choice({ title: L("Bild", "Picture"), options: [{ label: L("Bild wählen", "Choose a picture"), value: 1 }, { label: L("Bild entfernen", "Remove the picture"), value: 2 }] }) : 1;
          if (k === 2) return put("photo")(null);
          if (k !== 1) return;
          ctx.game.set("wPlayer", id);
          await call("wUpload", "face");
          draw();
        },
      },
      {
        id: "del", type: "go", art: ctx.icon("trash", 26), label: L("Spieler löschen", "Delete player"), off: !!at, about: at ? t(L("Er spielt für {club}. Ersetze ihn dort zuerst.", "He plays for {club}. Replace him there first."), { club: nameOf(at.team) }) : "",
        run: async () => {
          if (!(await ig.more.ask(t(L("{name} löschen?", "Delete {name}?"), { name: p.name || t(L("Spieler", "Player")) }), "", t(L("Löschen", "Delete")), true))) return;
          w.world.players.splice(w.world.players.indexOf(p), 1);
          ctx.game.set("wMadeIx", null);
          page.sub = null;
          changed();
        },
      },
    ];
    return { title: p.name || t(L("Neuer Spieler", "New player")), sub: at ? t(L("Spielt für {club}", "Plays for {club}"), { club: nameOf(at.team) }) : t(L("Free Agent", "Free agent")), ...T.values("we/player", items, null, ig.panel(null, show(face(v), p.name || "–", lineOf(v)))) };
  }

  const note = () => {
    const e = W().errors || [];
    return e.length ? h("div", { class: "tl-note" }, ctx.icon("info", 22), h("span", null, e.slice(0, 3).join(" "))) : null;
  };
  function clubsView(/** @type {any} */ r) {
    const ld = ig.listDetail({
      id: "we/" + r.id,
      items: r.teams,
      key: (b) => b.name,
      row: (b) => {
        const v = viewOf(b.name);
        return { art: crest(v), title: v.name || t(L("Club ohne Namen", "Unnamed club")), sub: v.custom ? t(L("Statt {club}", "In place of {club}"), { club: b.name }) : W().world.rosters[b.name] ? L("Kader geändert", "Squad changed") : "", side: v.custom ? tag(L("Eigener", "Yours")) : stars(b.stars) };
      },
      detail: (b) => {
        const v = viewOf(b.name);
        return [ig.panel(null, h("div", { class: "wd-club" }, h("span", null, crest(v, true)), h("div", null, h("b", null, v.name || "–"), stars(b.stars))), h("div", { class: "g-rows wd-squad" }, call("wRoster", b.name).map((/** @type {string} */ ref, /** @type {number} */ i) => ((p) => p && ig.row({ i, art: face(p), title: p.name, sub: lineOf(p) }))(call("wPlayerView", ref))))), note()];
      },
      run: (b) => page.open({ kind: "club", name: b.name }),
    });
    return { left: { nodes: ig.scroll("we/" + r.id, ld.list) }, right: { nodes: ld.detail } };
  }
  function madeView() {
    const at = call("wPlacement");
    const fresh = () => {
      const p = call("wNewPlayer");
      if (!p) return;
      page.open({ kind: "player", id: p.id });
      changed();
      nameIt(p);
    };
    const ld = ig.listDetail({
      id: "we/players",
      items: [{ id: "new" }, ...W().world.players],
      key: (p) => p.id,
      row: (p) => (p.id === "new" ? { art: ctx.icon("plus", 28), title: L("Neuer Spieler", "New player") } : { art: face(call("wPlayerView", "c:" + p.id)), title: p.name || t(L("Neuer Spieler", "New player")), sub: at.get("c:" + p.id) ? nameOf(at.get("c:" + p.id).team) : L("Free Agent", "Free agent"), side: h("b", { class: "st-v" }, String(p.rating)) }),
      detail: (p) => (p.id === "new" ? [ig.panel(L("Eigene Spieler", "Your players"), h("p", { class: "s-text" }, t(L("Ein neuer Spieler ist Free Agent, bis du ihn bei einem Club in den Kader nimmst.", "A new player is a free agent until you put him into a club's squad.")))), note()] : ig.panel(null, show(face(call("wPlayerView", "c:" + p.id)), p.name || "–", lineOf(call("wPlayerView", "c:" + p.id))))),
      run: (p) => (p.id === "new" ? fresh() : page.open({ kind: "player", id: p.id })),
    });
    return { left: { nodes: ig.scroll("we/players", ld.list) }, right: { nodes: ld.detail } };
  }

  const page = ig.own("worlds.edit", {
    over: true,
    place: "page",
    title: () => W().world.name || t(L("Eigene Welt", "Your world")),
    sub: () => years(W().world.rosterYear),
    load: () => ({}),
    sig: () => [rev, W() && W().id, (W() && W().errors) || [], sub],
    parts: () => (!W() || sub ? [] : [...groups(), { id: "players", title: L("Eigene Spieler", "Your players"), badge: W().world.players.length || null }]),
    view(_, part) {
      if (!W()) return null;
      const out = sub && sub.kind === "club" ? clubView(sub.name) : sub && sub.kind === "player" ? playerView(sub.id) : null;
      if (out) return out;
      if (part === "players") return madeView();
      return clubsView(W().base.find((/** @type {any} */ r) => r.id === part) || W().base[0]);
    },
    back: () => (act({ action: "w-close" }), setTimeout(ig.sync, 300), true),
    action(a) {
      if (T.turn(a, page, !!sub)) return true;
      if (sub) return false;
      if (a === "aux") return void findClub(), true;
      if (a === "aux2") return void rename(), true;
      return false;
    },
    hints: () => (sub ? [["pages", L("Grosse Schritte", "Big steps")]] : [["aux", L("Suchen", "Search"), () => findClub()], ["aux2", L("Welt umbenennen", "Rename the world"), () => rename()]]),
  });
  /** a player opened from a club leads back to it */
  /** @type {any} */ let sub = null;
  Object.defineProperty(page, "sub", { get: () => sub, set: (v) => (sub = v || (sub && sub.from) || null) });
};
