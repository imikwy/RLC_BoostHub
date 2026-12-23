"use strict";

/**
 * Bots (game window): the "Bot presets" page in the settings.
 *
 *  - Overview: which preset plays for every bot, for your team and for the opponents; the presets (one per rank built
 *    in, your own from the bot-presets folder) with where each is used; new preset, paste a shared code, open the folder.
 *  - Bots & ranks: the eleven bots by strength with the rank each plays at by itself (an estimate), and how far the
 *    strongest is above a Supersonic Legend; the ranks with their level on the bot scale.
 *  - The editor (a sub-page): a simple view (strength from the save or a fixed rank, steady or with chance, the
 *    team-mates' behaviour as one style, chat) and an advanced one (every setting), the preset in plain words and
 *    where it applies (ranked takes the strength from the MMR), the quick test (a Kick Off match 1v1/2v2/3v3 with the preset
 *    as it is now, saved or not), then save, assign, share or delete. Work in progress is kept as a draft in the main
 *    part, so it is still there after the test match.
 */
module.exports = function activate(ctx) {
  const kit = ctx.ui.kit;
  const { h } = ctx.dom;
  const t = ctx.t;
  const L = (de, en) => ({ de, en });
  const TAB = "bot-tuning.presets";

  ctx.ui.addStyle(`
    .bp-rank { display: inline-flex; align-items: center; gap: 8px; }
    .bp-rank img { width: 28px; height: 28px; object-fit: contain; flex: none; }
    .bp-chips { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
    .bp-note { color: var(--rlc-text-dim); font-size: 13px; line-height: 1.45; margin: 4px 0 10px; }
    .bp-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
    .bp-sum { display: flex; align-items: center; gap: 12px; padding: 10px 0 4px; }
    .bp-sum b { font-size: 18px; }
    .bp-test-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .bp-dim { opacity: 0.55; }
    .bp-viewbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 0 0 16px; }
    .bp-viewbar .bp-note { margin: 0; }
    .bp-choice { flex-wrap: wrap; }
    .rlc-row.bp-stack { flex-direction: column; align-items: stretch; gap: 10px; }
    .rlc-row.bp-stack > .rlc-field-control { justify-content: flex-start; }
    .bp-row-rank { min-width: 150px; justify-content: flex-end; }
    .bp-wide { width: min(420px, 46vw) !important; }
    .bp-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px; align-items: start; }
    .bp-col { display: flex; flex-direction: column; gap: 22px; min-width: 0; }
    .bp-col > .rlc-card { margin: 0; }
    .bp-scroll { overflow: hidden auto; margin: 0 -12px; padding: 0 12px; max-height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 400px); }
    .bp-scroll.short { max-height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 620px); min-height: 180px; }
    .bp-scroll::-webkit-scrollbar { width: 8px; }
    .bp-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 4px; }
    @media (max-width: 1100px) { .bp-cols { grid-template-columns: minmax(0, 1fr); } .bp-scroll, .bp-scroll.short { max-height: none; } }
  `);

  // ------------------------------------------------------------------ data

  let st = null; // the main part's presets.state
  let loading = null;
  /** the preset being edited: { id (the one it came from, or null), preset, dirty } */
  let draft = null;
  let draftTimer = null;
  const test = { size: 1, sides: "opponents", minutes: 2, busy: false };

  function load(force) {
    if (loading && !force) return loading;
    loading = ctx.invoke("presets.state").then(
      (s) => {
        st = s;
        loading = null;
        if (!draft && s && s.draft && s.draft.preset) draft = { id: s.draft.id, from: s.draft.id, preset: s.draft.preset, dirty: true };
        return s;
      },
      (e) => {
        loading = null;
        throw e;
      }
    );
    return loading;
  }
  const reload = () => load(true).then(() => ctx.ui.refresh(), (e) => fail(e));
  /** install or remove a community bot; the list shows the download while it runs */
  function communityDo(action, id) {
    const run = ctx.invoke(action, { id }).then(
      (r) => {
        if (r && r.ok === false && r.why && r.why !== "busy") fail(new Error(r.why));
        return reload();
      },
      (e) => fail(e)
    );
    setTimeout(() => reload(), 400); // the "Downloading" state at once
    return run;
  }

  function fail(e) {
    const msg = String((e && e.message) || e || "");
    if (msg.startsWith("locked:")) ctx.ui.toast(L("Nicht während eines Matches", "Not during a match"), "error");
    else {
      ctx.log.warn("presets: " + msg);
      ctx.ui.toast(L("Das hat nicht geklappt", "That did not work"), "error");
    }
  }

  /** keep the draft in the main part (a short moment after the last change) */
  function keepDraft() {
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      draftTimer = null;
      ctx.invoke("presets.draft", draft && draft.dirty ? { id: draft.id, preset: draft.preset } : {}).catch(() => {});
    }, 400);
  }

  const nameOf = (p) => (p ? t(p.name) : "") || t(L("Ohne Namen", "Untitled"));
  const allPresets = () => (st ? [...st.builtin, ...st.own.filter((o) => o.preset && o.id)] : []);
  const presetById = (id) => allPresets().find((p) => p.id === id) || null;
  const rankById = (id) => (st ? st.ranks.find((r) => r.id === id) : null) || null;
  /** our own bot (BoostHub Brain): not one of the game's eleven, it plays any rank by its own profile */
  const BRAIN = { id: "brain", name: "BoostHub Brain", brain: true };
  /** on by its setting, or the career plays on it (bot system BH_BrainV1) */
  const brainOn = () => !!(st && st.brain && (st.brain.system || (st.brain.mode && st.brain.mode !== "off" && !st.original)));
  const botById = (id) => (id === BRAIN.id ? BRAIN : (st ? st.bots.list.find((b) => b.id === id) : null) || null);
  const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const signed = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : "±0");

  const TARGET = {
    all: L("Alle Bots", "Every bot"),
    mates: L("Mein Team", "My team"),
    opponents: L("Gegner", "Opponents"),
  };
  const TARGET_TEXT = {
    all: L("Gilt für jeden Bot, ausser eine Seite hat ihr eigenes Preset.", "For every bot, unless a side has its own preset."),
    mates: L("Deine Mitspieler. Geht vor «Alle Bots».", "Your team-mates. Goes before \"Every bot\"."),
    opponents: L("Das andere Team. Geht vor «Alle Bots».", "The other team. Goes before \"Every bot\"."),
  };
  const usedFor = (id) => (st ? ["all", "mates", "opponents"].filter((k) => st.assign[k] === id) : []);

  function rankPic(r) {
    if (!r) return null;
    const img = ctx.ui.picture ? ctx.ui.picture(r.icon) : null;
    return h("span", { class: "bp-rank" }, img, h("span", null, t(r.name)));
  }
  /** "Diamant II" for a preset with a fixed rank, "Spielstand +3" (or "Wie im Spielstand") for one that follows the save */
  function strengthWord(p) {
    if (p.ignoreSkill) {
      const r = rankById(p.rank);
      return `${r ? t(r.name) : p.rank}${p.fine ? ` ${signed(p.fine)}` : ""}`;
    }
    return p.offset ? `${t(L("Spielstand", "Save"))} ${signed(p.offset)}` : t(L("Wie im Spielstand", "As in the save"));
  }
  function botWord(p) {
    if (p.bot === "auto") return t(L("Bot automatisch", "Bot automatic"));
    const b = botById(p.bot);
    return b ? b.name : p.bot;
  }

  // ------------------------------------------------------------------ the page

  /** the home view's switch (in the page head): the presets or the bots and ranks */
  let homeView = "overview";
  const VIEWS = [
    { id: "overview", title: L("Presets", "Presets") },
    { id: "bots", title: L("Bots & Ränge", "Bots & ranks") },
  ];

  const nav = kit.subpages({
    tab: TAB,
    keep: true,
    home(body, _nav, api) {
      if (!st) {
        body.append(kit.empty({ size: "inline", text: L("Lädt …", "Loading …") }));
        load().then(() => ctx.ui.refresh(), (e) => fail(e));
        return;
      }
      const pills = kit.pills({
        items: VIEWS,
        value: homeView,
        key: "bot-tuning.presets.views",
        onSelect: (id) => {
          if (id === homeView) return;
          homeView = id;
          ctx.ui.refresh();
        },
      });
      if (pills.style) pills.style.margin = "0";
      // the head: the switch in the middle, "New preset" on the right (presets only), a waiting quick test as its line
      const newPreset = kit.button(L("Neues Preset", "New preset"), { kind: "secondary", className: "big", icon: "star", key: "bp/new", onClick: () => openEditor(null) });
      const head = { center: pills, action: homeView === "overview" ? newPreset : null };
      if (st.test) head.sub = t(L("Ein Schnelltest ist für das nächste Kick-Off-Match bereit.", "A quick test is ready for the next Kick Off match."));
      if (api && typeof api.head === "function") api.head(head);
      else body.append(h("div", { class: "bp-actions" }, pills, head.action));
      if (homeView === "bots") botsView(body);
      else overview(body);
    },
    pages: {
      edit: {
        title: () => (draft ? nameOf(draft.preset) : ""),
        render: (body, params) => editor(body, params),
      },
    },
  });

  ctx.ui.addTab({
    id: TAB,
    section: "settings",
    order: 15,
    title: L("Bot-Presets", "Bot presets"),
    subtitle: L("Wie die Bots spielen: für alle, dein Team oder die Gegner", "How the bots play: for everybody, your team or the opponents"),
    activate: () => {
      load(true).then(() => ctx.ui.refresh(), () => {});
    },
    render: nav.render,
  });

  // ------------------------------------------------------------------ overview: assignment and presets

  function overview(body) {
    if (draft && draft.dirty) {
      body.append(
        kit.banner(t(L("Ungespeicherte Änderungen an «{name}».", "Unsaved changes to \"{name}\"."), { name: nameOf(draft.preset) }), {
          icon: "info",
          actions: [kit.button(L("Weiter bearbeiten", "Keep editing"), { small: true, kind: "secondary", key: "bp/draft", onClick: () => nav.open("edit", { id: draft.id || "" }) })],
        })
      );
    }

    // the original bots, or the Brain for the whole career: say so, or the presets below look broken
    if (st.original) {
      body.append(
        kit.banner(t(L("Original-Bots sind an: Presets und alle anderen Bot-Einstellungen wirken nicht, nur der Schnelltest. Ausschalten: Einstellungen → Bots → «V1 bis V3 wie im Original».", "Original bots are on: presets and every other bot setting have no effect, only the quick test. Switch it off: Settings → Bots → \"V1 to V3 as in the original\".")), { icon: "info" })
      );
    } else if (st.brain && st.brain.system) {
      body.append(
        kit.banner(t(L("Diese Karriere spielt mit {name}: Presets bestimmen Stärke, Teamspiel und Quick-Chat; wählt eins einen bestimmten Bot, spielt der.", "This career plays on {name}: presets set the strength, team play and quick chat; where one picks a certain bot, that bot plays."), { name: st.brain.system }), { icon: "info" })
      );
    }

    // which preset plays where
    const options = [
      { value: "", label: L("Keins (normale Bot-Einstellungen)", "None (normal bot settings)") },
      ...allPresets().map((p) => ({ value: p.id, label: p.builtin ? `${t(p.preset.name)} · ${t(L("eingebaut", "built in"))}` : t(p.preset.name) })),
    ];
    // what a side plays by now: its own preset, else the one for every bot, else the normal bot settings
    const playsNow = (k) => {
      for (const id of [st.assign[k], st.assign.all]) {
        const p = id ? presetById(id) : null;
        if (p) return t(L("Spielt jetzt: «{name}» · {what}", "Plays now: \"{name}\" · {what}"), { name: nameOf(p.preset), what: strengthWord(p.preset) });
      }
      return t(L("Spielt jetzt: normale Bot-Einstellungen (Einstellungen → Bots)", "Plays now: the normal bot settings (Settings → Bots)"));
    };
    const rows = ["all", "mates", "opponents"].map((k) => {
      const id = st.assign[k] || "";
      const missing = id && !presetById(id);
      return kit.field({
        label: TARGET[k],
        text: missing
          ? t(L("Preset «{id}» fehlt im Ordner: es gelten die normalen Einstellungen.", "Preset \"{id}\" is missing from the folder: the normal settings apply."), { id })
          : k === "all"
            ? TARGET_TEXT[k]
            : `${t(TARGET_TEXT[k])} ${playsNow(k)}`,
        control: kit.select({
          value: missing ? "" : id,
          options,
          key: `bp/assign/${k}`,
          onChange: (v) => assign(k, v),
        }),
      });
    });
    const left = h("div", { class: "bp-col" }, kit.list(rows, { title: L("Wer spielt mit welchem Preset", "Which preset plays where") }));
    const right = h("div", { class: "bp-col" });
    body.append(h("div", { class: "bp-cols" }, left, right));

    // the presets
    const row = (p) => {
      const pr = p.preset;
      const used = usedFor(p.id);
      return kit.row({
        title: nameOf(pr),
        text: `${botWord(pr)} · ${strengthWord(pr)}${pr.manual.on ? ` · ${t(L("eigene Handicaps", "own handicaps"))}` : ""}`,
        key: `bp/preset/${p.id}`,
        right: h("div", { class: "bp-chips" }, used.map((k) => kit.chip(TARGET[k], "gold"))),
        onClick: () => openEditor(p.id),
      });
    };
    const own = st.own.filter((o) => o.preset && o.id);
    const broken = st.own.filter((o) => !o.preset || !o.id);
    left.append(
      kit.card({
        title: L("Deine Presets", "Your presets"),
        chip: own.length || null,
        body: [
          own.length
            ? h("div", null, own.map(row))
            : kit.empty({ size: "inline", text: L("Noch keine eigenen Presets. Öffne ein eingebautes und speichere es als eigenes, oder fang mit «Neues Preset» an.", "No presets of your own yet. Open a built-in one and save it as your own, or start with \"New preset\".") }),
          broken.length
            ? h(
                "p",
                { class: "bp-note" },
                t(L("Nicht lesbar im Ordner: {files}", "Not readable in the folder: {files}"), { files: broken.map((b) => b.file).join(", ") })
              )
            : null,
          h(
            "div",
            { class: "bp-actions" },
            kit.button(L("Code einfügen", "Paste a code"), { key: "bp/paste", onClick: paste, title: L("Ein geteiltes Preset aus der Zwischenablage", "A shared preset from the clipboard") }),
            kit.button(L("Ordner öffnen", "Open folder"), { key: "bp/folder", onClick: openFolder, title: st.folder || "" })
          ),
          st.folder ? h("p", { class: "bp-note" }, t(L("Presets teilen: Datei aus dem Ordner schicken, oder «Code kopieren» im Preset. Erhaltene Dateien einfach in den Ordner legen.", "To share a preset, send its file from the folder or use \"Copy code\" in the preset. Put files you get into the folder."))) : null,
        ],
      })
    );
    // where a preset counts (the question that comes up most)
    right.append(
      kit.list(
        [
          kit.row({ title: L("Karriere, Turniere, Kick Off", "Career, tournaments, Kick Off"), text: L("Das ganze Preset gilt: Stärke, Bot, Spielweise, Teamspiel und Chat.", "The whole preset applies: strength, bot, how they play, team play and chat."), right: kit.chip(L("Alles", "All"), "ok") }),
          kit.row({ title: L("Ranked", "Ranked"), text: L("Die Stärke kommt aus deinem MMR und der Schwierigkeit. Bot, Spielweise, Teamspiel und Chat kommen aus dem Preset.", "The strength comes from your MMR and the difficulty. The bot, how they play, team play and chat come from the preset."), right: kit.chip(L("Ohne Stärke", "No strength"), "warn") }),
          kit.row({ title: L("Ohne Preset", "Without a preset"), text: L("Es gelten Einstellungen → Bots, die Stärke kommt aus deinem Spielstand.", "Settings → Bots apply, the strength comes from your save.") }),
        ],
        { title: L("Wo ein Preset gilt", "Where a preset applies") }
      )
    );
    right.append(
      kit.card({
        title: L("Eingebaut", "Built in"),
        className: "rlc-list",
        body: [
          h("p", { class: "bp-note" }, t(L("Fertige Presets pro Rang (gleichmässige Bots auf diesem Niveau, egal welcher Spieler) und eins wie im Spiel. Zum Anpassen öffnen und als eigenes speichern.", "Ready presets per rank (steady bots at that level, whatever the player) and one as in the game. Open one to adjust it and save it as your own."))),
          h("div", { class: "bp-scroll short" }, st.builtin.map(row)),
        ],
      })
    );
  }

  function assign(target, id) {
    ctx.invoke("presets.assign", { target, id }).then(
      (r) => {
        if (st) st.assign = r.assign;
        ctx.ui.toast(id ? t(L("{target}: {name}", "{target}: {name}"), { target: t(TARGET[target]), name: nameOf((presetById(id) || {}).preset) }) : t(L("{target}: normale Einstellungen", "{target}: normal settings"), { target: t(TARGET[target]) }));
        ctx.ui.refresh();
      },
      (e) => fail(e)
    );
  }

  function paste() {
    ctx.invoke("presets.paste").then(
      (r) => {
        if (!r || !r.ok) {
          ctx.ui.toast(L("In der Zwischenablage ist kein Bot-Preset", "There is no bot preset on the clipboard"), "error");
          return;
        }
        ctx.ui.toast(t(L("«{name}» hinzugefügt", "\"{name}\" added"), { name: r.name }));
        reload();
      },
      (e) => fail(e)
    );
  }

  function openFolder() {
    ctx.invoke("presets.openFolder").catch((e) => fail(e));
  }

  // ------------------------------------------------------------------ bots and ranks

  function botsView(body) {
    const best = st.bots.best;
    const ssl = rankById("ssl");
    const left = h("div", { class: "bp-col" });
    const right = h("div", { class: "bp-col" });
    body.append(h("div", { class: "bp-cols" }, left, right));
    if (best) {
      const above = best.gap > 0;
      left.append(
        kit.card({
          title: L("Der stärkste Bot gegen einen SSL", "The strongest bot against an SSL"),
          body: [
            h(
              "div",
              { class: "bp-sum" },
              rankPic(ssl),
              h(
                "span",
                null,
                h("b", null, best.name),
                " · ",
                t(L("Bot-Stufe {a} gegen {b}", "bot level {a} against {b}"), { a: fmt1(best.native), b: fmt1(best.sslRating) })
              )
            ),
            h(
              "p",
              { class: "bp-note" },
              above
                ? t(
                    L(
                      "{name} liegt über dem Niveau, das wir einem Supersonic Legend geben: Bot gegen Bot träfe er etwa {x}-mal so oft wie ein Bot auf SSL-Niveau. Gegen Menschen ist das eine Schätzung: Bots lassen sich ausspielen, ein guter SSL schlägt auch ihn.",
                      "{name} is above the level we give a Supersonic Legend: bot against bot it would score about {x} times as often as a bot at SSL level. Against people this is an estimate: bots can be outplayed, and a good SSL beats it too."
                    ),
                    { name: best.name, x: String(best.goals).replace(".", t(L(",", "."))) }
                  )
                : t(L("{name} liegt etwa auf SSL-Niveau (Schätzung).", "{name} is about at SSL level (estimate)."), { name: best.name })
            ),
          ],
        })
      );
    }
    const botRows = st.bots.list.map((b) => {
      const r = rankById(b.rank);
      const bits = [`${t(L("Stufe", "Level"))} ${fmt1(b.native)}`];
      if (b.team) bits.push(t(L("Teamspiel gelernt", "learned team play")));
      if (b.style) bits.push(b.style.name);
      if (b.installed === false) bits.push(t(L("nicht installiert", "not installed")));
      return kit.row({
        title: b.name,
        text: bits.join(" · "),
        key: `bp/bot/${b.id}`,
        className: b.installed === false ? "bp-dim" : "",
        right: h("span", { class: "bp-rank bp-row-rank" }, rankPic(r), b.rank === "ssl" && b.above > 0.05 ? kit.chip("+", "gold") : null),
      });
    });
    left.append(
      kit.card({
        title: t(L("Die {n} Bots, stärkste zuerst", "The {n} bots, strongest first"), { n: st.bots.list.length }),
        className: "rlc-list",
        body: [
          h("div", { class: ["bp-scroll", best && "short"] }, botRows),
          h(
            "p",
            { class: "bp-note" },
            t(
              L(
                "Stufe: wie stark der Bot von sich aus spielt, auf der Skala des Spiels (Bot gegen Bot gemessen; Nexto ohne Bremse = 90). Der Rang daneben ist eine Schätzung, wie Menschen dieses Rangs ihn erleben. Nicht installierte Bots lädt RL Career Hub unter «Spieler-Bots» herunter.",
                "Level: how strong the bot plays by itself, on the game's scale (measured bot against bot; Nexto without handicap = 90). The rank beside it is an estimate of how people of that rank would find it. Bots that are not installed come with RL Career Hub's \"player bots\" download."
              )
            )
          ),
        ],
      })
    );
    // what each difficulty means: the rank the bots of your league play like there (weaker, middle, best)
    if (Array.isArray(st.difficulty) && st.difficulty.length) {
      const rankName = (r) => (r ? t(r.name) : "?");
      right.append(
        kit.card({
          title: L("Was die Schwierigkeit heisst", "What the difficulty means"),
          className: "rlc-list",
          body: [
            ...st.difficulty.map((d) =>
              kit.row({
                title: typeof d.name === "string" ? d.name : d.id,
                text: d.low && d.high ? t(L("Gegner spielen etwa wie {a} bis {b}", "Opponents play about like {a} to {b}"), { a: rankName(d.low), b: rankName(d.high) }) : "",
                key: `bp/diff/${d.id}`,
                className: d.id === st.difficultyNow ? "bp-now" : "",
                right: h("span", { class: "bp-rank bp-row-rank" }, d.mid ? rankPic(rankById(d.mid.id)) : null, d.id === st.difficultyNow ? kit.chip(t(L("Jetzt", "Now")), "gold") : null),
              })
            ),
            h(
              "p",
              { class: "bp-note" },
              t(
                L(
                  "Der Rang ist eine Schätzung für die Spieler deiner Liga: von den schwächeren (links) bis zu den besten (rechts), in der Mitte der typische Gegner. Für tiefere Ränge: Einstellungen → Bots → «Rocket Leagues eigene Bots für tiefe Ränge» (Beginner bis All-Star), oder ein Bot-Preset mit festem Rang.",
                  "The rank is an estimate for the players of your league: from the weaker ones (left) to the best (right), the typical opponent in the middle. For lower ranks: Settings → Bots → \"Rocket League's own bots for the lower ranks\" (Beginner to All-Star), or a bot preset with a fixed rank."
                )
              )
            ),
          ],
        })
      );
    }
    // community bots: install, remove, who made them (they come from the RLBot community, on this PC only)
    if (Array.isArray(st.community) && st.community.length) {
      const busyText = (b) => (b.busy && b.busy.error ? t(L("Fehler: {e}", "Failed: {e}"), { e: b.busy.error }) : b.busy && b.busy.stage === "packages" ? t(L("Lädt Python-Pakete …", "Loading Python packages …")) : b.busy ? t(L("Lädt …", "Downloading …")) : "");
      const sizeText = (b) => (b.sizes.length === 1 ? "1v1" : b.sizes.map((n) => `${n}v${n}`).join(", "));
      right.append(
        kit.card({
          title: L("Community-Bots", "Community bots"),
          className: "rlc-list",
          body: [
            ...st.community.map((b) =>
              kit.row({
                title: b.name,
                text: [
                  b.from && b.to ? t(L("Spielt etwa wie {a} bis {b}", "Plays about like {a} to {b}"), { a: t(b.from.name), b: t(b.to.name) }) : "",
                  sizeText(b),
                  t(L("von {by}", "by {by}"), { by: b.by }),
                  b.license,
                  busyText(b),
                ]
                  .filter(Boolean)
                  .join(" · "),
                key: `bp/cb/${b.id}`,
                right: h(
                  "span",
                  { class: "bp-chips" },
                  b.ready ? kit.chip(t(L("Installiert", "Installed")), "gold") : null,
                  b.busy && !b.busy.error
                    ? null
                    : b.ready
                      ? kit.button(L("Entfernen", "Remove"), { small: true, kind: "secondary", key: `bp/cb/rm/${b.id}`, onClick: () => communityDo("community.remove", b.id) })
                      : kit.button(L("Installieren", "Install"), { small: true, key: `bp/cb/in/${b.id}`, onClick: () => communityDo("community.install", b.id), title: b.link })
                ),
              })
            ),
            h(
              "p",
              { class: "bp-note" },
              t(
                L(
                  "Bots der RLBot-Community für die mittleren Ränge. Sie werden erst beim Installieren geladen (von GitHub, auf diesen PC; Kamael braucht dazu Python-Pakete) und spielen dann Gegner und Mitspieler, deren Stärke zu ihnen passt. Jeder Spieler behält seinen Bot. Die Ränge sind eine Schätzung. Ein- und ausschalten: Einstellungen → Bots → «Community-Bots für die mittleren Ränge».",
                  "Bots of the RLBot community for the middle ranks. They are downloaded only when you install them (from GitHub, onto this PC; Kamael needs Python packages for it) and then play opponents and team-mates whose strength fits them. Each player keeps their bot. The ranks are an estimate. On and off: Settings → Bots → \"Community bots for the middle ranks\"."
                )
              )
            ),
          ],
        })
      );
    }
    // our own bot: what it is, whether it is on, who designed it
    right.append(
      kit.card({
        title: L("BoostHub Brain", "BoostHub Brain"),
        className: "rlc-list",
        body: [
          kit.row({
            title: BRAIN.name,
            text: t(
              L(
                "Unser eigener Bot ohne maschinelles Lernen, jeder Spieler in seiner eigenen Spielweise (aggressiv, mechanisch, positionell, boosthungrig, Spielmacher). Experimentell: er ist für jeden Rang eingestellt, kommt bisher aber höchstens etwa auf Gold-Niveau und passt darum zu den tieferen Rängen. Schwächer heisst später, langsamer und ungenauer, nie zufällige Aussetzer.",
                "Our own bot without machine learning, each player in his own style (aggressive, mechanical, positional, boost-greedy, playmaker). Experimental: it is set for every rank, but so far it reaches about Gold level at most, so it suits the lower ranks. Weaker means later, slower and less precise, never random freezes."
              )
            ),
            key: "bp/brain",
            right: kit.chip(brainOn() ? L("An", "On") : L("Aus", "Off"), brainOn() ? "gold" : ""),
          }),
          h(
            "p",
            { class: "bp-note" },
            t(
              L(
                "Wo er spielt: Einstellungen → Bots → «BoostHub Brain» (aus, nur in Presets, Mitspieler, Gegner, alle), oder in der ganzen Karriere mit dem Bot-System BH_BrainV1 (Karriere-Einstellungen). Idee und Design: Mr Figg [DUCK].",
                "Where it plays: Settings → Bots → \"BoostHub Brain\" (off, only in presets, team-mates, opponents, everybody), or in the whole career with the bot system BH_BrainV1 (Career settings). Idea and design: Mr Figg [DUCK]."
              )
            )
          ),
        ],
      })
    );
    right.append(
      kit.card({
        title: L("Ränge auf der Bot-Skala (Schätzung)", "Ranks on the bot scale (estimate)"),
        className: "rlc-list",
        body: h(
          "div",
          { class: "bp-scroll" },
          st.ranks
            .slice()
            .reverse()
            .map((r) => h("div", { class: "rlc-row" }, h("div", { class: "label" }, rankPic(r)), h("span", { class: "rlc-value num" }, fmt1(r.rating))))
        ),
      })
    );
  }

  // ------------------------------------------------------------------ the editor

  function openEditor(id) {
    startDraft(id);
    nav.open("edit", { id: id || "" });
  }

  /** the draft for a preset (or a new one); unsaved changes to the same preset are kept */
  function startDraft(id) {
    const keep = draft && draft.dirty && (draft.from || null) === (id || null);
    if (!keep) {
      const src = id ? presetById(id) : null;
      const base = src ? JSON.parse(JSON.stringify(src.preset)) : blankPreset();
      if (src && src.builtin) {
        // a copy of a built-in one: its name as a start, no note (it would no longer say what the copy does)
        base.name = t(src.preset.name);
        base.note = "";
      }
      draft = { id: src && !src.builtin ? id : null, from: id || null, preset: base, dirty: false };
    }
  }

  function blankPreset() {
    const p = JSON.parse(JSON.stringify(st.builtin[0].preset));
    return Object.assign(p, { name: "", note: "", rank: "diamond-2" });
  }

  /** change the draft and draw again (the focus stays on the control that changed) */
  function change(fn) {
    fn(draft.preset);
    draft.dirty = true;
    keepDraft();
    ctx.ui.refresh();
  }

  // ------------------------------------------------------------------ the preset in plain words

  /**
   * The team-mates' behaviour as one choice in the simple view. Each style is a set of the team rules the advanced
   * view shows one by one; a preset whose rules match none of them shows "Own" (nothing is changed by looking).
   */
  const STYLES = [
    {
      id: "room",
      title: L("Lassen dir Platz", "Give you room"),
      text: L("Sie lassen dir den Ball schon, wenn du knapp vorne bist, weichen dir aus und lassen dir das grosse Boost-Pad.", "They leave you the ball when you are just ahead, steer around you and leave you the big boost pad."),
      team: { noBump: true, yieldBall: true, yieldWhen: "early", boostDiscipline: true, passHelp: true, teamwork: true },
    },
    {
      id: "balanced",
      title: L("Ausgewogen", "Balanced"),
      text: L("Bist du klar zuerst am Ball, lassen sie ihn dir, sonst spielen sie ihn selbst. Kein Rempeln, Flanken, wenn du frei stehst.", "When you are clearly first they leave you the ball, otherwise they play it. No bumping, a centre when you are open."),
      team: { noBump: true, yieldBall: true, yieldWhen: "normal", boostDiscipline: true, passHelp: true, teamwork: true },
    },
    {
      id: "active",
      title: L("Spielen aktiv", "Play actively"),
      text: L("Sie gehen selbst auf den Ball, auch wenn du oder ein anderer Bot nah dran seid. Kein Rempeln, Flanken, wenn du frei stehst.", "They go for the ball themselves, even when you or another bot are close. No bumping, a centre when you are open."),
      team: { noBump: true, yieldBall: false, yieldWhen: "normal", boostDiscipline: true, passHelp: true, teamwork: false },
    },
    {
      id: "game",
      title: L("Wie im Spiel", "As in the game"),
      text: L("Keine Teamspiel-Regeln: die Bots spielen so, wie sie es gelernt haben.", "No team play rules: the bots play the way they learned."),
      team: { noBump: false, yieldBall: false, yieldWhen: "normal", boostDiscipline: false, passHelp: false, teamwork: false },
    },
  ];
  const TEAM_KEYS = ["noBump", "yieldBall", "boostDiscipline", "passHelp", "teamwork"];
  const styleOf = (tm) => STYLES.find((s) => TEAM_KEYS.every((key) => !!tm[key] === s.team[key]) && (!tm.yieldBall || tm.yieldWhen === s.team.yieldWhen)) || null;

  /** how steady, as one choice in the simple view (the advanced view has the slider) */
  const FEELS = [
    { id: "steady", value: 100, title: L("Gleichmässig", "Steady"), text: L("Kein Zufall: ein schwächerer Bot reagiert etwas später, spielt aber jedes Mal gleich gut.", "No chance: a weaker bot reacts a little later but plays equally well every time.") },
    { id: "mixed", value: 50, title: L("Etwas Zufall", "Some chance"), text: L("Meist gleichmässig, ab und zu ein Aussetzer.", "Mostly steady, a slip now and then.") },
    { id: "game", value: 0, title: L("Wie im Spiel", "As in the game"), text: L("Wie RL Career Hub: zufällige Aussetzer, mal top, mal daneben.", "As RL Career Hub has it: random freezes, sometimes great, sometimes off.") },
  ];
  const feelOf = (p) => FEELS.find((f) => f.value === p.steady) || null;

  const CHATS = [
    { value: "off", label: L("Aus", "Off") },
    { value: "few", label: L("Wenig", "A little") },
    { value: "normal", label: L("Normal", "Normal") },
    { value: "many", label: L("Viel", "A lot") },
  ];
  const chatWord = (v) => t((CHATS.find((c) => c.value === v) || CHATS[2]).label);

  /** the strength steps as divisions: about 3 steps are one rank division (tuning.js withSteps) */
  function divisions(steps) {
    const d = Math.round((Math.abs(steps) / 3) * 10) / 10;
    const n = String(d).replace(".", t(L(",", ".")));
    return steps > 0 ? t(L("etwa {n} Div. stärker", "about {n} div. stronger"), { n }) : t(L("etwa {n} Div. schwächer", "about {n} div. weaker"), { n });
  }
  const stepsText = (v) => (v ? `${signed(v)} · ${divisions(v)}` : t(L("±0 · wie im Spielstand", "±0 · as in the save")));

  /** the preset in a few plain sentences: how strong, which bot, how they play, the team-mates and the chat */
  function sentences(p) {
    const out = [];
    if (p.ignoreSkill) {
      const r = rankById(p.rank);
      out.push([L("Stärke", "Strength"), t(L("wie {rank}{fine}, egal welche Schwierigkeit und welcher Spieler", "like {rank}{fine}, whatever the difficulty and the player"), { rank: r ? t(r.name) : p.rank, fine: p.fine ? ` (${signed(p.fine)})` : "" })]);
    } else {
      out.push([
        L("Stärke", "Strength"),
        p.offset
          ? t(L("wie in deinem Spielstand (Schwierigkeit, Rating und Form der Spieler), {d}", "as in your save (the difficulty, the players' rating and form), {d}"), { d: divisions(p.offset) })
          : t(L("wie in deinem Spielstand (Schwierigkeit, Rating und Form der Spieler)", "as in your save (the difficulty, the players' rating and form)")),
      ]);
    }
    const b = p.bot === "auto" ? null : botById(p.bot);
    out.push([L("Bot", "Bot"), b ? b.name : t(L("automatisch, der zur Stärke passt", "automatic, the one that suits the strength"))]);
    const m = p.manual;
    const f = feelOf(p);
    out.push([
      L("Spielweise", "How they play"),
      m.on
        ? t(L("eigene Handicaps: {r} ms Reaktion, {p} % Pausen, {f} % Aussetzer, {x} % Zufall", "own handicaps: {r} ms reaction, {p} % pauses, {f} % freezes, {x} % chance"), { r: m.reaction, p: m.pauses, f: m.freezes, x: m.random })
        : f
          ? `${t(f.title)} (${p.steady} %)`
          : t(L("{v} % gleichmässig", "{v} % steady"), { v: p.steady }),
    ]);
    const s = styleOf(p.team);
    out.push([L("Deine Mitspieler", "Your team-mates"), s ? t(s.title) : t(L("eigene Teamspiel-Regeln", "own team play rules"))]);
    out.push([L("Quick-Chat", "Quick chat"), chatWord(p.chat)]);
    return out;
  }

  /** where the preset counts: everything in the career, tournaments and Kick Off; in ranked the MMR decides the strength */
  function whereCard(p) {
    const used = draft.id ? usedFor(draft.id) : [];
    const rankedText = p.manual.on
      ? L("Die Stärke kommt aus deinem MMR und der Schwierigkeit, nicht aus dem Preset. Es gelten Bot, Gleichmässigkeit, Teamspiel und Chat (die eigenen Handicaps nicht).", "The strength comes from your MMR and the difficulty, not from the preset. The bot, steadiness, team play and chat apply (the own handicaps do not).")
      : L("Die Stärke kommt aus deinem MMR und der Schwierigkeit, nicht aus dem Preset. Es gelten Bot, Spielweise, Teamspiel und Chat.", "The strength comes from your MMR and the difficulty, not from the preset. The bot, how they play, team play and chat apply.");
    return kit.list(
      [
        kit.row({ title: L("Karriere, Turniere, Kick Off", "Career, tournaments, Kick Off"), text: L("Das ganze Preset gilt.", "The whole preset applies."), right: kit.chip(L("Alles", "All"), "ok") }),
        kit.row({ title: L("Ranked", "Ranked"), text: rankedText, right: kit.chip(L("Ohne Stärke", "No strength"), "warn") }),
        kit.row({
          title: L("Zugewiesen", "Assigned"),
          text: used.length ? null : draft.id ? L("Noch nirgends: unter «Presets» einer Seite zuweisen.", "Nowhere yet: assign it to a side under \"Presets\".") : L("Erst speichern, dann einer Seite zuweisen.", "Save it first, then assign it to a side."),
          right: used.length ? h("div", { class: "bp-chips" }, used.map((x) => kit.chip(TARGET[x], "gold"))) : null,
        }),
        h("p", { class: "bp-note" }, t(L("Das Verhalten der Mitspieler wirkt nur, wenn das Preset für dein Team spielt.", "The team-mates' behaviour only acts when the preset plays for your team."))),
      ],
      { title: L("Wo es gilt", "Where it applies") }
    );
  }

  // ------------------------------------------------------------------ the editor's page

  /** the editor's view: simple (the main choices) or advanced (every setting); kept while the game runs */
  let editView = "simple";
  const EDIT_VIEWS = [
    { id: "simple", title: L("Einfach", "Simple") },
    { id: "advanced", title: L("Erweitert", "Advanced") },
  ];

  function editor(body, params) {
    if (!st) {
      body.append(kit.empty({ size: "inline", text: L("Lädt …", "Loading …") }));
      load().then(() => ctx.ui.refresh(), (e) => fail(e));
      return;
    }
    if (!draft) startDraft(params && params.id ? params.id : null);
    const p = draft.preset;
    const k = (s) => `bp/ed/${s}`;
    const simple = editView === "simple";
    const sw = (key, label, text, get, set, disabled) =>
      kit.field({ label, text, disabled, control: kit.toggle({ value: get(), key: k(key), label, disabled, onChange: (v) => change(() => set(v)) }) });
    const sl = (key, label, text, value, min, max, step, format, set, disabled) =>
      kit.field({ label, text, disabled, control: disabled ? h("span", { class: "rlc-value num" }, format(value)) : kit.slider({ value, min, max, step, format, key: k(key), onChange: (v) => change(() => set(v)) }) });
    const wide = (el) => (el.classList.add("bp-wide"), el);
    const sel = (key, label, text, value, options, set) => kit.field({ label, text, control: kit.select({ value, options, key: k(key), onChange: (v) => change(() => set(v)) }) });
    // a choice of a few: the label and its text on top, the choices below them (the text has room to explain)
    const choose = (key, label, text, items, value, set) => {
      const f = kit.field({ label, text, control: kit.pills({ items, value, key: k(key), className: "bp-choice", onSelect: (id) => change(() => set(id)) }) });
      f.classList.add("bp-stack");
      return f;
    };

    // the view switch: the main choices or every setting (the same preset either way)
    body.append(
      h(
        "div",
        { class: "bp-viewbar" },
        kit.pills({ items: EDIT_VIEWS, value: editView, key: k("view"), onSelect: (id) => ((editView = id), ctx.ui.refresh()) }),
        h(
          "span",
          { class: "bp-note" },
          t(simple ? L("Die wichtigsten Einstellungen. Alles Weitere unter «Erweitert».", "The main settings. Everything else under \"Advanced\".") : L("Jede Einstellung des Presets einzeln.", "Every setting of the preset on its own."))
        )
      )
    );
    // two columns so the editor fits the screen: the settings (left), what it does, the test and save (right)
    const left = h("div", { class: "bp-col" });
    const right = h("div", { class: "bp-col" });
    body.append(h("div", { class: "bp-cols" }, left, right));

    // name (and in the advanced view the note and the bot)
    const nameField = kit.field({
      label: L("Name", "Name"),
      control: wide(kit.input({ value: typeof p.name === "string" ? p.name : t(p.name), maxLength: 40, placeholder: L("z. B. Diamant-Gegner", "e.g. Diamond opponents"), key: k("name"), onChange: (v) => change((x) => (x.name = v)) })),
    });
    const presetRows = [nameField];
    if (!simple) {
      presetRows.push(
        kit.field({
          label: L("Notiz", "Note"),
          control: wide(kit.input({ value: typeof p.note === "string" ? p.note : t(p.note), maxLength: 240, placeholder: L("Wofür ist es gedacht?", "What is it for?"), key: k("note"), onChange: (v) => change((x) => (x.note = v)) })),
        })
      );
      const botOptions = [
        { value: "auto", label: L("Automatisch (passend zur Stärke)", "Automatic (to suit the strength)") },
        ...st.bots.list.map((b) => {
          const r = rankById(b.rank);
          return { value: b.id, label: `${b.name} · ${fmt1(b.native)} · ~${r ? t(r.name) : ""}${b.installed === false ? ` · ${t(L("nicht installiert", "not installed"))}` : ""}` };
        }),
        { value: BRAIN.id, label: `${BRAIN.name} · ${t(L("unser eigener Bot, bisher für tiefere Ränge", "our own bot, for the lower ranks so far"))}${brainOn() ? "" : ` · ${t(L("aus", "off"))}`}` },
      ];
      const chosen = p.bot !== "auto" ? botById(p.bot) : null;
      presetRows.push(
        sel(
          "bot",
          L("Spielt mit", "Played by"),
          p.bot === BRAIN.id
            ? brainOn()
              ? L(
                  "BoostHub Brain spielt schwächere Ränge wie ein Mensch: später, langsamer und ungenauer statt mit Aussetzern, in der Spielweise des Spielers. Bisher kommt er höchstens etwa auf Gold-Niveau. Teamspiel und Quick-Chat gelten wie bei jedem Bot.",
                  "BoostHub Brain plays weaker ranks like a person: later, slower and less precise instead of with freezes, in the player's style. So far it reaches about Gold level at most. Team play and quick chat apply as for any bot."
                )
              : L("BoostHub Brain ist aus: erst unter Einstellungen → Bots → «BoostHub Brain» einschalten, bis dahin spielt der automatisch gewählte Bot.", "BoostHub Brain is off: switch it on under Settings → Bots → \"BoostHub Brain\" first; until then the automatic pick plays.")
            : chosen && chosen.installed === false
            ? L("Nicht installiert: es spielt der automatisch gewählte Bot.", "Not installed: the automatic pick plays instead.")
            : p.bot === "nexto"
              ? L("Nexto spielt höchstens auf seiner eigenen Stufe (90) und nicht schwächer als etwa Gold II.", "Nexto plays at most at its own level (90) and no weaker than about Gold II.")
              : p.bot === "auto"
                ? L("Automatisch: der Bot, der von sich aus knapp über der Stärke liegt, wenig gebremst.", "Automatic: the bot whose own level is just above the strength, held back a little.")
                : L("Dieser Bot spielt immer, auf die Stärke gebremst, wenn er stärker ist. Die Zahl ist seine eigene Stufe.", "This bot always plays, held back to the strength when it is stronger. The number is its own level."),
          p.bot,
          botOptions,
          (v) => (p.bot = v)
        )
      );
    }
    left.append(kit.list(presetRows, { title: L("Preset", "Preset") }));

    // strength: from the save (the difficulty, the players) or a fixed rank
    const r = rankById(p.rank);
    const sRows = [
      choose(
        "source",
        L("Stärke kommt von", "Strength comes from"),
        p.ignoreSkill
          ? L("Fester Rang: Schwierigkeit, Rating, Form und Teamchemie zählen nicht. Jeder Bot mit diesem Preset spielt so stark.", "A fixed rank: the difficulty, rating, form and team chemistry do not count. Every bot with this preset plays this strong.")
          : L("Dein Spielstand: wie ohne Preset, nach Schwierigkeit und den Spielern hinter den Bots (Rating, Form). Stärker oder schwächer stellst du darunter ein.", "Your save: as without a preset, by the difficulty and the players behind the bots (rating, form). Stronger or weaker is set below."),
        [
          { id: "save", title: L("Spielstand", "My save") },
          { id: "rank", title: L("Fester Rang", "Fixed rank") },
        ],
        p.ignoreSkill ? "rank" : "save",
        (id) => (p.ignoreSkill = id === "rank")
      ),
    ];
    if (p.ignoreSkill) {
      sRows.push(
        kit.field({
          label: L("Rang", "Rank"),
          text: r ? t(L("Bot-Stufe {v} (Schätzung)", "Bot level {v} (estimate)"), { v: fmt1(r.rating + p.fine) }) : "",
          control: [
            r && ctx.ui.picture ? h("span", { class: "bp-rank" }, ctx.ui.picture(r.icon)) : null,
            kit.select({
              value: p.rank,
              options: st.ranks.map((x) => ({ value: x.id, label: simple ? t(x.name) : `${t(x.name)} · ${fmt1(x.rating)}` })),
              key: k("rank"),
              onChange: (v) => change(() => (p.rank = v)),
            }),
          ],
        })
      );
      if (!simple) sRows.push(sl("fine", L("Feinjustierung", "Fine adjustment"), L("Punkte auf der Bot-Skala, etwa 3 sind spürbar.", "Points on the bot scale, about 3 are noticeable."), p.fine, -10, 10, 0.5, (v) => signed(v), (v) => (p.fine = v)));
    } else {
      sRows.push(sl("offset", L("Stärker oder schwächer", "Stronger or weaker"), L("Auf jeder Stärke gleich spürbar: 3 Stufen sind etwa eine Rang-Division.", "The same at every strength: 3 steps are about one rank division."), p.offset, -20, 20, 1, stepsText, (v) => (p.offset = v)));
      if (!simple) {
        sRows.push(
          sel(
            "form",
            L("Tagesform", "Form of the day"),
            L("Pro Match etwas besser oder schlechter, das ganze Match gleich.", "A little better or worse per match, the same all match."),
            p.form,
            [
              { value: "off", label: L("Aus", "Off") },
              { value: "light", label: L("Leicht", "Light") },
              { value: "normal", label: L("Normal", "Normal") },
              { value: "strong", label: L("Stark", "Strong") },
            ],
            (v) => (p.form = v)
          ),
          sw("chem", L("Teamchemie (Mitspieler)", "Team chemistry (team-mates)"), L("Gute Chemie: ruhiger und schärfer, schlechte: fahriger.", "Good chemistry: calmer and sharper, poor: more erratic."), () => p.chemistry, (v) => (p.chemistry = v)),
          sw("rival", L("Rivalen geben alles (Gegner)", "Rivals go all out (opponents)"), L("Spielt dein Rivale mit, spielt sein Team ohne Zufall.", "When your rival plays, his team plays without the randomness."), () => p.rival, (v) => (p.rival = v))
        );
      }
    }
    left.append(kit.list(sRows, { title: L("Wie stark?", "How strong?") }));

    // how they play: steady or with chance (simple), the slider and the own handicaps (advanced)
    const m = p.manual;
    if (simple) {
      const f = feelOf(p);
      const items = FEELS.map((x) => ({ id: x.id, title: x.title }));
      if (!f) items.push({ id: "own", title: t(L("Eigen ({v} %)", "Own ({v} %)"), { v: p.steady }) });
      left.append(
        kit.list(
          [
            m.on
              ? kit.field({
                  label: L("Eigene Handicaps sind an", "Own handicaps are on"),
                  text: L("Reaktionszeit, Pausen, Aussetzer und Zufall sind von Hand gesetzt. Ändern unter «Erweitert».", "Reaction time, pauses, freezes and chance are set by hand. Change them under \"Advanced\"."),
                  control: kit.button(L("Erweitert", "Advanced"), { small: true, key: k("toAdvanced"), onClick: () => ((editView = "advanced"), ctx.ui.refresh()) }),
                })
              : choose(
                  "feel",
                  L("Gleichmässig oder mit Zufall", "Steady or with chance"),
                  f ? f.text : L("Eigener Wert aus «Erweitert».", "Your own value from \"Advanced\"."),
                  items,
                  f ? f.id : "own",
                  (id) => {
                    const x = FEELS.find((y) => y.id === id);
                    if (x) p.steady = x.value;
                  }
                ),
          ],
          { title: L("Wie spielen sie?", "How do they play?") }
        )
      );
    } else {
      left.append(
        kit.list(
          [
            sl(
              "steady",
              L("Gleichmässig", "Steady"),
              m.on
                ? L("Aus, solange eigene Handicaps an sind (ausser in Ranked).", "Off while your own handicaps are on (except in ranked).")
                : L("100 %: kein Zufall, schwächer heisst später reagieren. 0 %: wie im Spiel, mit zufälligen Aussetzern.", "100 %: no chance, weaker means reacting later. 0 %: as in the game, with random freezes."),
              p.steady,
              0,
              100,
              5,
              (v) => `${v} %`,
              (v) => (p.steady = v),
              m.on
            ),
            sw(
              "manual",
              L("Eigene Handicaps", "Own handicaps"),
              L("Für Experten: Reaktionszeit, Pausen, Aussetzer und Zufall selbst setzen, statt sie aus der Stärke zu rechnen. Nicht in Ranked.", "For experts: set reaction time, pauses, freezes and randomness yourself instead of working them out from the strength. Not in ranked."),
              () => m.on,
              (v) => (m.on = v)
            ),
            ...(m.on
              ? [
                  sl("reaction", L("Reaktionszeit", "Reaction time"), L("So spät sieht der Bot Ball und Autos (0 = sofort).", "How late the bot sees the ball and the cars (0 = at once)."), m.reaction, 0, 500, 10, (v) => `${v} ms`, (v) => (m.reaction = v)),
                  sl("pauses", L("Gleichmässige Pausen", "Even pauses"), L("Anteil der Momente, in denen er seine Eingaben hält, gleichmässig verteilt.", "Share of moments in which he keeps his inputs, spread evenly."), m.pauses, 0, 90, 5, (v) => `${v} %`, (v) => (m.pauses = v)),
                  sl("freezes", L("Zufällige Aussetzer", "Random freezes"), L("Wie oben, aber zufällig verteilt: das «komische» Spielgefühl. Bei Nexto gleichmässig.", "As above but at random: the \"weird\" feel. Even for Nexto."), m.freezes, 0, 90, 5, (v) => `${v} %`, (v) => (m.freezes = v)),
                  sl("random", L("Zufällige Entscheidungen", "Random decisions"), L("Wie oft er würfelt statt das Beste zu tun (Nexto, Ripple; die anderen Bots haben das nicht).", "How often he rolls the dice instead of doing the best (Nexto, Ripple; the other bots have none)."), m.random, 0, 100, 5, (v) => `${v} %`, (v) => (m.random = v)),
                ]
              : []),
          ],
          { title: L("Wie spielen sie?", "How do they play?") }
        )
      );
    }

    // the team-mates and the chat: one style (simple) or every rule (advanced)
    const tm = p.team;
    if (simple) {
      const s = styleOf(tm);
      const items = STYLES.map((x) => ({ id: x.id, title: x.title }));
      if (!s) items.push({ id: "own", title: L("Eigen", "Own") });
      left.append(
        kit.list(
          [
            choose("style", L("Verhalten", "Behaviour"), s ? s.text : L("Eigene Regeln aus «Erweitert».", "Your own rules from \"Advanced\"."), items, s ? s.id : "own", (id) => {
              const x = STYLES.find((y) => y.id === id);
              if (x) Object.assign(tm, x.team);
            }),
            sel("chat", L("Quick-Chat", "Quick chat"), L("Wie oft sie etwas sagen.", "How often they say something."), p.chat, CHATS, (v) => (p.chat = v)),
          ],
          { title: L("Deine Mitspieler", "Your team-mates") }
        )
      );
    } else {
      left.append(
        kit.list(
          [
            sw("teamBots", L("Teamspieler als Mitspieler", "Team players as team-mates"), L("Bei «Automatisch» nur Bots, die Teamspiel gelernt haben (Ripple, Nexto, Seer).", "With \"Automatic\" only bots that learned team play (Ripple, Nexto, Seer)."), () => tm.teamBots, (v) => (tm.teamBots = v), p.bot !== "auto"),
            sw("noBump", L("Kein Rempeln", "No bumping"), L("Mitspieler weichen dir aus.", "Team-mates steer around you."), () => tm.noBump, (v) => (tm.noBump = v)),
            sw("yield", L("Ball lassen", "Leave you the ball"), L("Bist du klar zuerst am Ball, lässt er ihn dir.", "When you are clearly first, he leaves it to you."), () => tm.yieldBall, (v) => (tm.yieldBall = v)),
            ...(tm.yieldBall
              ? [
                  sel(
                    "yieldWhen",
                    L("Ball lassen ab", "Leave the ball from"),
                    null,
                    tm.yieldWhen,
                    [
                      { value: "early", label: L("Früh (knapp vorne)", "Early (just ahead)") },
                      { value: "normal", label: L("Normal", "Normal") },
                      { value: "late", label: L("Spät (klar vorne)", "Late (well ahead)") },
                    ],
                    (v) => (tm.yieldWhen = v)
                  ),
                ]
              : []),
            sw("boost", L("Boost-Disziplin", "Boost discipline"), L("Mit genug Boost lässt er dir das grosse Pad.", "With enough boost he leaves you the big pad."), () => tm.boostDiscipline, (v) => (tm.boostDiscipline = v)),
            sw("pass", L("Flanken", "Centring"), L("Stehst du frei, legt er eher in die Mitte.", "When you are open, he rather centres."), () => tm.passHelp, (v) => (tm.passHelp = v)),
            sw("teamwork", L("Bots unter sich", "Bots among themselves"), L("Zwei Bots im selben Team gehen nicht beide auf den Ball: der spätere bleibt hinten. Für beide Teams.", "Two bots in the same team don't both go for the ball: the later one stays back. For both teams."), () => tm.teamwork, (v) => (tm.teamwork = v)),
            sel("chat", L("Quick-Chat", "Quick chat"), L("Wie oft sie etwas sagen.", "How often they say something."), p.chat, CHATS, (v) => (p.chat = v)),
          ],
          { title: L("Teamspiel und Chat", "Team play and chat") }
        )
      );
    }

    // what the preset does, in plain words, and where it counts
    right.append(
      kit.card({
        title: L("Kurz gesagt", "In short"),
        icon: "info",
        body: kit.kv(sentences(p).map(([a, b]) => [a, b])),
      }),
      whereCard(p)
    );

    // the quick test
    const sizes = [1, 2, 3].map((n) => ({ id: String(n), title: `${n}v${n}` }));
    right.append(
      kit.card({
        title: L("Schnelltest", "Quick test"),
        icon: "play",
        body: [
          h(
            "p",
            { class: "bp-note" },
            t(
              st.inCareer
                ? L("Startet sofort ein kurzes Kick-Off-Match (Bo1) in Rocket League mit diesem Preset, auch ungespeichert. Deine Karriere wird vorher gespeichert und geschlossen. 1 und 2 Minuten brauchen unser BakkesMod-Plugin (sonst 5).", "Starts a short Kick Off match (Bo1) in Rocket League with this preset right away, saved or not. Your career is saved and closed first. 1 and 2 minutes need our BakkesMod plugin (else 5).")
                : L("Startet sofort ein kurzes Kick-Off-Match (Bo1) in Rocket League mit diesem Preset, auch ungespeichert. 1 und 2 Minuten brauchen unser BakkesMod-Plugin (sonst 5).", "Starts a short Kick Off match (Bo1) in Rocket League with this preset right away, saved or not. 1 and 2 minutes need our BakkesMod plugin (else 5).")
            )
          ),
          h(
            "div",
            { class: "bp-test-row" },
            kit.pills({ items: sizes, value: String(test.size), key: k("size"), onSelect: (id) => ((test.size = Number(id)), ctx.ui.refresh()) }),
            kit.select({
              value: test.sides,
              key: k("sides"),
              options: [
                { value: "opponents", label: L("Preset für die Gegner", "Preset for the opponents") },
                { value: "mates", label: L("Preset für dein Team", "Preset for your team") },
                { value: "both", label: L("Preset für beide Teams", "Preset for both teams") },
              ],
              onChange: (v) => {
                test.sides = v;
                ctx.ui.refresh();
              },
            }),
            kit.select({
              value: test.minutes,
              key: k("minutes"),
              options: [
                { value: 1, label: L("1 Minute", "1 minute") },
                { value: 2, label: L("2 Minuten", "2 minutes") },
                { value: 5, label: L("5 Minuten", "5 minutes") },
              ],
              onChange: (v) => {
                test.minutes = v;
                ctx.ui.refresh();
              },
            }),
            kit.button(L("Jetzt testen", "Test now"), { kind: "secondary", icon: "play", key: k("test"), disabled: test.busy || !st.kickoff, onClick: () => quickTest() })
          ),
          test.size === 1 && test.sides === "mates" ? h("p", { class: "bp-note" }, t(L("Im 1v1 hast du keine Mitspieler: wähle Gegner oder beide.", "In 1v1 you have no team-mates: pick opponents or both."))) : null,
        ],
      })
    );

    // save, assign, share, delete
    const own = !!draft.id;
    right.append(
      kit.card({
        title: L("Speichern und teilen", "Save and share"),
        chip: draft.dirty ? L("Ungespeichert", "Not saved") : L("Gespeichert", "Saved"),
        chipKind: draft.dirty ? "warn" : "ok",
        body: h(
          "div",
          { class: "bp-actions" },
          kit.button(own ? L("Speichern", "Save") : L("Als Preset speichern", "Save as preset"), { kind: "gold", icon: "save", key: k("save"), disabled: own && !draft.dirty, onClick: () => save(false) }),
          own ? kit.button(L("Als neues speichern", "Save as new"), { key: k("saveNew"), onClick: () => save(true) }) : null,
          own ? kit.button(L("Zuweisen …", "Assign …"), { key: k("assign"), disabled: draft.dirty, onClick: assignDraft }) : null,
          kit.button(L("Code kopieren", "Copy code"), { key: k("copy"), onClick: copy, title: L("Zum Teilen, z. B. auf Discord", "To share, e.g. on Discord") }),
          draft.dirty ? kit.button(L("Änderungen verwerfen", "Discard changes"), { key: k("discard"), onClick: discard }) : null,
          own ? kit.button(L("Löschen", "Delete"), { key: k("delete"), icon: "trash", onClick: remove }) : null
        ),
      })
    );
  }

  function save(asNew) {
    const p = draft.preset;
    const name = String(typeof p.name === "string" ? p.name : t(p.name)).trim();
    if (!name) {
      ctx.ui.toast(L("Gib dem Preset zuerst einen Namen", "Give the preset a name first"), "error");
      return;
    }
    p.name = name;
    if (typeof p.note !== "string") p.note = t(p.note);
    const id = asNew ? null : draft.id;
    ctx.invoke("presets.save", { preset: p, id }).then(
      (r) => {
        draft = { id: r.id, from: r.id, preset: p, dirty: false };
        keepDraft();
        ctx.ui.toast(t(L("«{name}» gespeichert", "\"{name}\" saved"), { name }));
        reload();
      },
      (e) => fail(e)
    );
  }

  async function assignDraft() {
    const target = await ctx.ui.choice({
      title: t(L("«{name}» zuweisen", "Assign \"{name}\""), { name: nameOf(draft.preset) }),
      options: ["all", "mates", "opponents"].map((k) => ({ label: TARGET[k], value: k, hint: TARGET_TEXT[k] })),
    });
    if (target) assign(target, draft.id);
  }

  function copy() {
    ctx.invoke("presets.copy", { preset: draft.preset }).then(
      () => ctx.ui.toast(L("Code kopiert: einfach in den Chat einfügen", "Code copied: just paste it into the chat")),
      (e) => fail(e)
    );
  }

  function discard() {
    const from = draft.from;
    draft = null;
    keepDraft();
    if (from && presetById(from)) {
      startDraft(from);
      ctx.ui.refresh();
    } else nav.back();
  }

  async function remove() {
    const name = nameOf(draft.preset);
    const ok = await kit.confirm({
      title: t(L("«{name}» löschen?", "Delete \"{name}\"?"), { name }),
      text: L("Die Datei wird aus dem Presets-Ordner gelöscht. Wo es zugewiesen war, gelten wieder die normalen Einstellungen.", "The file is deleted from the presets folder. Where it was assigned, the normal settings apply again."),
      yes: L("Löschen", "Delete"),
      danger: true,
    });
    if (!ok) return;
    ctx.invoke("presets.remove", { id: draft.id }).then(
      () => {
        draft = null;
        keepDraft();
        nav.back();
        reload();
      },
      (e) => fail(e)
    );
  }

  // ------------------------------------------------------------------ the quick test: the game's own Kick Off

  /** two clubs that each have enough players for the size, from one region */
  function pickClubs(setup, size) {
    const regions = Array.isArray(setup.regions) ? setup.regions : [];
    const ok = (c) => c && c.id !== setup.custom && !c.custom && Array.isArray(c.squad) && c.squad.length >= size;
    for (const r of regions) {
      const clubs = (r.clubs || []).filter(ok);
      if (clubs.length >= 2) {
        const a = Math.floor(Math.random() * clubs.length);
        let b = Math.floor(Math.random() * (clubs.length - 1));
        if (b >= a) b++;
        return [clubs[a], clubs[b]];
      }
    }
    return null;
  }

  async function quickTest() {
    if (test.busy) return;
    const hub = window.hub;
    if (!hub || typeof hub.kickoffStart !== "function" || typeof hub.kickoffSetup !== "function") {
      ctx.ui.toast(L("Diese Spielversion hat kein Kick Off", "This game version has no Kick Off"), "error");
      return;
    }
    const size = test.size;
    const sides = size === 1 && test.sides === "mates" ? "opponents" : test.sides;
    test.busy = true;
    ctx.ui.refresh();
    try {
      await load(true);
      if (st.inCareer) {
        const ok = await kit.confirm({
          title: L("Karriere für den Test schliessen?", "Close your career for the test?"),
          text: L("Kick Off läuft ausserhalb der Karriere. Sie wird jetzt gespeichert und geschlossen; danach lädst du sie wie gewohnt.", "Kick Off runs outside a career. It is saved and closed now; afterwards you load it as usual."),
          yes: L("Speichern und testen", "Save and test"),
        });
        if (!ok) return;
        await ctx.invoke("presets.saveCareer");
        const closed = await hub.closeCareer();
        if (!closed || closed.ok === false) throw new Error((closed && closed.error) || "closeCareer");
        ctx.game.set("S", closed);
      }
      const setup = await hub.kickoffSetup({});
      if (!setup || setup.ok === false) throw new Error((setup && setup.error) || "kickoffSetup");
      const clubs = pickClubs(setup, size);
      if (!clubs) throw new Error("no clubs");
      const [home, away] = clubs;
      const me = setup.prefs && setup.prefs.me && setup.prefs.me.name ? setup.prefs.me : null;
      const homeIds = home.squad.slice(0, me ? size - 1 : size).map((p) => p.id);
      const options = (withMe) => ({
        worldId: setup.worldId || null,
        rosterYear: setup.rosterYear,
        home: home.id,
        away: away.id,
        watch: false,
        lineups: { home: withMe ? ["me", ...homeIds] : home.squad.slice(0, size).map((p) => p.id), away: away.squad.slice(0, size).map((p) => p.id) },
        me: withMe ? me : null,
        control: withMe ? "me" : home.squad[0].id,
        kits: { home: null, away: null },
        teamSize: size,
        bestOf: 1,
        matchLength: (setup.matchLengths && setup.matchLengths[0]) || "FiveMinutes",
        boost: (setup.boosts && setup.boosts[0]) || "NormalBoost",
        difficulty: "professional",
        botSystem: "players",
        arena: null,
        prefs: setup.prefs || {},
      });
      await ctx.invoke("presets.test", { preset: draft.preset, sides, minutes: test.minutes });
      let r = await hub.kickoffStart(options(!!me));
      if (me && (!r || r.ok === false)) r = await hub.kickoffStart(options(false)); // your Kick Off player did not fit: play as a pro
      if (!r || r.ok === false) {
        ctx.invoke("presets.untest").catch(() => {});
        throw new Error((r && r.error) || "kickoffStart");
      }
      // what the game's own Kick Off screen does after its start (renderer/kickoff.js koStart)
      ctx.game.set("S", r);
      for (const [name, v] of [["bigList", null], ["officeOpen", false]]) {
        try {
          ctx.game.set(name, v);
        } catch (e) {
          // an older or newer game: the screen is drawn again below anyway
        }
      }
      try {
        const fx = r.career && Array.isArray(r.career.fixtures) ? r.career.fixtures[0] : null;
        if (fx) ctx.game.set("lastPlayFixtureId", fx.id);
      } catch (e) {
        // as above
      }
      ctx.log.info(`quick test: ${size}v${size}, ${test.minutes} min, ${home.name} vs ${away.name}, preset for ${sides}`);
      ctx.ui.close();
      ctx.game.render();
    } catch (e) {
      const msg = String((e && e.message) || e || "");
      ctx.log.warn("quick test: " + msg);
      if (msg.startsWith("locked:")) ctx.ui.toast(L("Nicht während eines Matches", "Not during a match"), "error");
      else ctx.ui.toast(msg && !/^(closeCareer|kickoffSetup|kickoffStart|no clubs)$/.test(msg) ? msg : t(L("Der Test konnte nicht starten", "The test could not start")), "error");
    } finally {
      test.busy = false;
      // the career may have changed: read everything again
      load(true).then(() => ctx.ui.refresh(), () => {});
    }
  }

  // the page is drawn from the main part's state: read it again when the menu opens on it
  ctx.events.on("settings:changed", (e) => {
    if (e && (e.owner === ctx.id || e.key === "botSystem") && st && ctx.ui.page === TAB) reload();
  });

  // for the menu inside Rocket League (ingame/ui/p-tools.js)
  if (typeof RLC !== "undefined")
    RLC.botTuning = {
      invoke: (action, q) => ctx.invoke(action, q),
      state: () => st,
      draft: () => draft,
      setDraft: (d) => ((draft = d), keepDraft()),
      load, fail, startDraft, change, save, copy, assign, paste, openFolder, communityDo, quickTest, test, sentences,
      nameOf, allPresets, presetById, rankById, botById, brainOn, usedFor, strengthWord, botWord, stepsText, fmt1, signed, styleOf, feelOf,
      BRAIN, TARGET, TARGET_TEXT, STYLES, FEELS, CHATS,
    };
};
