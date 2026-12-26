"use strict";

/**
 * Settings: one topic at a time (L1/R1). Each opens on the few things people really change; everything else waits one
 * press deeper, by feature. Left/right changes the value under the selection, the panel on the right explains it.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, text } = ig;

  /** what matters (owner/key), and the features whose settings belong to the topic */
  const TOPICS = [
    { id: "rl", title: L("Rocket League", "Rocket League"), top: ["ingame/menu", "ingame/arena", "ingame/titleScreen", "ingame/rumble", "ingame/sounds", "keep-rl-open/withHub", "keep-rl-open/enabled", "car-presets/inGame", "car-presets/gameMenu", "car-presets/noticePosition", "creator-hub/overlayPosition", "car-presets/scoreboard"], of: ["ingame", "keep-rl-open", "car-presets", "titles", "clan-tag", "match-report", "commentator"] },
    { id: "keys", title: L("Steuerung", "Controls"), top: ["car-presets/keySearchPad", "car-presets/keySearchKb", "car-presets/keyForfeitPad", "car-presets/keyForfeitKb", "car-presets/matchBinds", "car-presets/bindTacticUp", "car-presets/bindTacticDown", "car-presets/bindKickoffLeft", "car-presets/bindKickoffRight"], core: /input|pad|control|hint|key|hold/i, chat: true, of: [] },
    { id: "match", title: L("Match & Bots", "Match & bots"), top: ["career-settings/difficulty", "career-settings/matchLength", "career-settings/seriesLength", "bot-tuning/presetAll", "bot-tuning/humanBots", "bot-tuning/chatAmount", "career-settings/forfeitBots", "career-settings/forfeitMine", "career-settings/botSystem"], of: ["career-settings", "bot-tuning", "sim-rest"], links: ["bot-tuning.presets"] },
    { id: "career", title: L("Karriere", "Career"), top: ["career-ui/nextStop", "training/xp", "training/level", "wellbeing/strength", "lifestyle/strength", "road-to-pro/pace"], first: ["editor.main"], of: ["career-ui", "career-setup", "road-to-pro", "career-history", "play-as-pro", "training", "wellbeing", "lifestyle", "player-staff"] },
    { id: "team", title: L("Team", "Team"), top: ["squad-cards/enabled", "staff/difficulty", "youth-academy/growth", "squad-voice/openness", "club-offers/amount", "player-photos/pack"], of: ["staff", "youth-academy", "club-business", "club-offers", "squad-cards", "squad-voice", "player-photos"] },
    { id: "world", title: L("Welt", "World"), top: ["tournaments/circuit", "tournaments/money", "world-plus/mode", "world-plus/dropped", "rivals/frequency", "awards/ceremony"], of: ["world-plus", "tournaments", "ewc", "nations", "duo-picks", "rivals", "records", "awards", "archives", "region-stats"] },
    { id: "online", title: L("Ranked & Online", "Ranked & online"), top: ["ranked/freeAgents", "ranked/worldSize", "ranked/seasonCycle", "ranked/streakBonus", "ranked/mmrModel", "ranked/placements", "together/countdown", "coop/enabled", "coop/afterMatch", "social/enabled"], of: ["ranked", "coop", "together", "social", "y-social", "creator-hub"] },
    { id: "hub", title: L("BoostHub", "BoostHub"), top: ["menu-music/play", "menu-music/volume"], core: /./, of: ["menu-music", "setup", "changelog", "editor", "crew", "lang-ru", "lang-pl", "lang-pt", "lang-fr"], links: ["hub.setup", "core.plugins", "core.system"] },
  ];
  /** every pick of the quick chat wheels is a setting of its own: they get a line of their own under Controls */
  const isChat = (s) => /^qc/.test(s.key);

  let query = "";
  /** the topic the search was typed on: another one (L1/R1, a click) starts without it, or it would only show the same results */
  let askedOn = "";
  const onTopic = (/** @type {string} */ part) => {
    if (part !== askedOn) query = "";
    askedOn = part;
  };
  const nameOf = (g) => (g.owner === "core" ? "BoostHub" : t((g.info && g.info.title) || (g.info && g.info.name) || g.owner));

  /** what the setting says now @param {any} s */
  function valueOf(s) {
    if (s.type === "boolean") return t(s.value ? L("An", "On") : L("Aus", "Off"));
    if (s.type === "select") {
      const o = s.options.find((x) => x.value === s.value);
      return o ? t(o.label == null ? String(o.value) : o.label) : String(s.value);
    }
    if (s.type === "action") return t(s.button || L("Starten", "Run"));
    if (s.secret) return s.value ? "••••" : "–";
    return s.value == null || s.value === "" ? "–" : String(s.value);
  }
  function knob(s) {
    if (!s.available) return h("em", { class: "s-none" }, t(L("nur in einer Karriere", "only in a career")));
    if (s.type === "boolean") return h("i", { class: ["s-switch", s.value && "on"] });
    if (s.type === "number" && s.min !== undefined && s.max !== undefined) return h("span", { class: "s-num" }, ig.track((s.value - s.min) / (s.max - s.min || 1)), h("b", null, String(s.value)));
    if (s.type === "select") return h("span", { class: "s-pick" }, h("i", { class: "l" }), h("b", null, valueOf(s)), h("i", { class: "r" }));
    return h("span", { class: "s-pick" }, h("b", null, valueOf(s)), h("i", { class: "r" }));
  }

  let timer = 0;
  /** shows at once, is stored a moment later (a held arrow does not write twenty times) */
  function put(page, x, value) {
    const s = x.s;
    if (!s.available || s.locked || value === s.value) return;
    if (x.owner === "ingame" && s.key === "menu" && value === "window") return ig.toWindow(); // asks, stores it, restarts
    s.value = value;
    page.draw();
    clearTimeout(timer);
    const store = () =>
      RLC.settings.set(x.owner, s.key, value).then(
        () => s.requiresRestart && (RLC.state.restartNeeded = true),
        (e) => (ctx.ui.toast(e.message, "error"), page.load())
      );
    if (s.type === "number") timer = setTimeout(store, 260);
    else store().then(() => page.load());
  }
  function step(page, x, n) {
    const s = x.s;
    if (s.type === "boolean") return put(page, x, n > 0);
    if (s.type === "number") {
      const v = Math.round((Number(s.value) + n * (s.step || 1)) * 1000) / 1000;
      return put(page, x, Math.max(s.min == null ? -Infinity : s.min, Math.min(s.max == null ? Infinity : s.max, v)));
    }
    if (s.type === "select") {
      const i = s.options.findIndex((o) => o.value === s.value);
      return put(page, x, s.options[(i + n + s.options.length) % s.options.length].value);
    }
  }
  async function press(page, x) {
    const s = x.s;
    if (!s.available || s.locked) return;
    if (s.type === "boolean") return put(page, x, !s.value);
    if (s.type === "select") {
      if (s.options.length <= 3) return step(page, x, 1);
      const pick = await ctx.ui.choice({ title: s.label || s.key, options: s.options.map((o, i) => ({ label: o.label == null ? String(o.value) : o.label, tag: o.value === s.value ? L("Aktuell", "Current") : null, value: i + 1 })) });
      return pick ? put(page, x, s.options[pick - 1].value) : null;
    }
    if (s.type === "action") {
      if (s.card === "access") return RLC.accessCard();
      if (s.confirm && !(await ctx.ui.choice({ title: s.confirm.title || s.label, text: s.confirm.text, options: [{ label: s.confirm.yes || L("Ja", "Yes"), value: 1, kind: "danger" }, { label: L("Abbrechen", "Cancel"), value: 0 }] }))) return;
      return page.do(async () => {
        const r = await RLC.invoke(x.owner, s.action || s.key);
        if (r && r.toast != null) ctx.ui.toast(t(r.toast));
      });
    }
    write(page, x);
  }
  /** a text or a free number: typed in a small window */
  function write(page, x) {
    const s = x.s;
    const input = h("input", { class: "ig-in", type: s.secret ? "password" : s.type === "number" ? "number" : s.type === "color" ? "color" : "text", value: s.secret ? "" : s.value == null ? "" : String(s.value), placeholder: s.secret && s.value ? "••••" : "" });
    const o = ctx.ui.overlay({
      title: s.label || s.key,
      text: s.description,
      render: (el) => el.append(h("div", { class: "ig-lay-in" }, input)),
      buttons: [{ label: L("Speichern", "Save"), kind: "primary", onClick: () => put(page, x, s.type === "number" ? Number(input.value) : input.value) }, { label: L("Abbrechen", "Cancel") }],
    });
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      put(page, x, s.type === "number" ? Number(input.value) : input.value);
      o.close();
    });
    setTimeout(() => input.focus(), 60);
  }

  const settingItem = (g, s) => ({ kind: "set", id: g.owner + "/" + s.key, owner: g.owner, g, s });
  /** the panel on the right: what it does, and every choice there is */
  function detail(page, x) {
    if (x.kind === "go") return [ig.panel(null, h("div", { class: "s-what" }, ctx.icon(x.icon || "chevron", 64), h("b", null, text(x.title)), h("p", null, text(x.about || x.sub || ""))))];
    if (x.kind === "group") return [ig.panel(t(L("{n} Einstellungen", "{n} settings"), { n: x.g.settings.length }), h("div", { class: "s-list" }, x.g.settings.slice(0, 11).map((s) => h("span", null, text(s.label || s.key))), x.g.settings.length > 11 ? h("span", { class: "dim" }, "+ " + (x.g.settings.length - 11)) : null))];
    const s = x.s;
    const opts = s.type === "select" ? s.options : s.type === "boolean" ? [{ value: true, label: L("An", "On") }, { value: false, label: L("Aus", "Off") }] : [];
    return [
      ig.panel(
        nameOf(x.g),
        h("b", { class: "s-name" }, text(s.label || s.key)),
        s.description ? h("p", { class: "s-text" }, text(s.description)) : null,
        s.locked && s.lockNote ? h("div", { class: "ig-note" }, ctx.icon("info", 22), text(s.lockNote)) : null,
        s.requiresRestart ? h("div", { class: "ig-note" }, ctx.icon("info", 22), t(L("Gilt nach einem Neustart des Hubs", "Works after the hub restarts"))) : null,
        opts.length && opts.length <= 9 ? h("div", { class: "s-opts" }, opts.map((o) => h("button", { class: ["rlc-no-focus", o.value === s.value && "on"], tabindex: "-1", onclick: () => put(page, x, o.value) }, t(o.label == null ? String(o.value) : o.label)))) : null,
        s.type === "number" && s.min !== undefined ? h("div", { class: "g-big s-range" }, h("div", null, h("small", null, "Min"), h("b", null, String(s.min))), h("div", null, h("small", null, t(L("Jetzt", "Now"))), h("b", null, String(s.value))), h("div", null, h("small", null, "Max"), h("b", null, String(s.max)))) : null
      ),
    ];
  }

  function itemsOf(page, groups, topic) {
    const by = new Map(groups.map((g) => [g.owner, g]));
    const find = (id) => {
      const i = id.lastIndexOf("/");
      const g = by.get(id.slice(0, i));
      const s = g && g.settings.find((x) => x.key === id.slice(i + 1));
      return s ? settingItem(g, s) : null;
    };
    if (query) {
      const q = query.toLowerCase();
      const hits = [];
      for (const g of groups) for (const s of g.settings) if ([nameOf(g), t(s.label || s.key), t(s.description || "")].join(" ").toLowerCase().includes(q)) hits.push(settingItem(g, s));
      return [{ kind: "head", id: "h", title: t(L("{n} Treffer für «{q}»", "{n} results for \"{q}\""), { n: hits.length, q: query }) }, ...hits.slice(0, 60)];
    }
    if (page.sub) {
      const g = page.sub === "chat" ? null : by.get(page.sub);
      const list = page.sub === "chat" ? by.get("ranked").settings.filter(isChat) : g ? g.settings.filter((s) => !isChat(s)) : [];
      const out = [];
      let was = "";
      for (const s of list) {
        const sec = s.section ? t(page.sub === "core" ? `settings.section.${s.section}` : s.section) : "";
        if (sec && sec !== was) out.push({ kind: "head", id: "h" + out.length, title: sec });
        was = sec;
        out.push(settingItem(g || by.get("ranked"), s));
      }
      return out;
    }
    const out = [];
    if (topic.id === "rl") {
      out.push({ kind: "go", id: "rl-menu", icon: "gear", title: L("Einstellungen von Rocket League", "Rocket League's own settings"), sub: L("Kamera, Steuerung, Grafik, Ton", "Camera, controls, video, audio"), about: L("Öffnet das Menü von Rocket League. Schliesst du es, bist du wieder hier. Nichts wird dafür beendet.", "Opens Rocket League's own menu. Close it and you are back here. Nothing is shut down for it."), run: () => ig.rocketLeague() });
    }
    const link = (/** @type {string} */ id) => {
      const tab = RLC.shell.tabs.get(id);
      if (tab && !(tab.visible && !tab.visible())) out.push({ kind: "go", id, icon: id === "editor.main" ? "edit" : "chevron", title: ig.nameOf(tab), sub: ig.subOf(tab), run: () => ig.openPage(id) });
    };
    (topic.first || []).forEach(link);
    out.push(...topic.top.map(find).filter(Boolean));
    const core = by.get("core");
    if (topic.core && core) out.push(...core.settings.filter((s) => (topic.id === "keys" ? topic.core.test(s.key) : !TOPICS[1].core.test(s.key))).map((s) => settingItem(core, s)));
    (topic.links || []).forEach(link);
    const more = topic.of.map((o) => by.get(o)).filter((g) => g && g.owner !== "editor" && g.settings.some((s) => !isChat(s))); // (a second "Editor" with only its switch in it was taken for the editor itself)
    if (topic.chat && by.get("ranked")) more.push({ owner: "chat", title: L("Schnell-Chat", "Quick chat"), settings: by.get("ranked").settings.filter(isChat) });
    if (topic.id === "hub") for (const g of groups) if (!TOPICS.some((x) => x.of.includes(g.owner)) && g.owner !== "core") more.push(g);
    if (more.length) out.push({ kind: "head", id: "h-more", title: L("Alles nach Funktion", "Everything by feature") }, ...more.map((g) => ({ kind: "group", id: "g/" + g.owner, g })));
    return out;
  }

  let now = null;
  const settings = ig.own("core.settings", {
    place: "settings",
    alone: true,
    mid: 0.1,
    title: L("Einstellungen", "Settings"),
    when: () => true,
    every: 60000,
    load: () => RLC.settings.describe(),
    sig: (v, part) => (onTopic(part), [query, v.map((g) => g.settings.map((s) => s.value))]),
    parts: () => TOPICS.map(({ id, title }) => ({ id, title })),
    view(v, part, page) {
      onTopic(part);
      const topic = TOPICS.find((x) => x.id === part) || TOPICS[0];
      const items = itemsOf(page, v, topic);
      const ld = ig.listDetail({
        id: `set/${query ? "find" : page.sub || part}`,
        items,
        key: (x) => x.id,
        head: (x) => (x.kind === "head" ? x.title : null),
        onPick: (x) => (now = x),
        row: (x) =>
          x.kind === "go"
            ? { art: ctx.icon(x.icon, 30), title: x.title, sub: x.sub, side: ctx.icon("chevron", 24), run: x.run }
            : x.kind === "group"
              ? { title: x.g.owner === "chat" ? x.g.title : nameOf(x.g), side: [h("em", { class: "s-none" }, String(x.g.settings.length)), ctx.icon("chevron", 24)], run: () => page.open(x.g.owner) }
              : { title: x.s.label || x.s.key, side: knob(x.s), off: false, cls: (!x.s.available || x.s.locked) && "s-off", run: () => press(page, x) },
        detail: (x) => detail(page, x),
      });
      const restart = RLC.state.restartNeeded ? { say: [t(L("Einige Änderungen gelten nach einem Neustart", "Some changes work after a restart"))], cta: { key: "set/restart", icon: "forward", title: L("Hub neu starten", "Restart the hub"), run: () => RLC.invoke("core", "app.restart") } } : null;
      const find = h("input", { class: "ig-in s-find", type: "text", value: query, placeholder: t(L("Suchen …", "Search …")), "data-focus-key": "set/find", oninput: (e) => ((query = e.target.value.trim()), clearTimeout(timer), (timer = setTimeout(() => page.draw(), 220))) });
      const sub = page.sub && (page.sub === "chat" ? L("Schnell-Chat", "Quick chat") : nameOf(v.find((g) => g.owner === page.sub) || { owner: page.sub }));
      return { title: sub || null, tools: find, left: { nodes: ig.scroll("set/" + part + (page.sub || ""), ld.list) }, right: { nodes: ld.detail }, bar: restart };
    },
    action(a, page) {
      if (a === "aux") return refocus(), true;
      if (a === "back" && query) return (query = ""), page.draw(), true;
      if ((a !== "left" && a !== "right") || !now || now.kind !== "set") return false;
      const el = ctx.focus.current;
      if (!el || el.getAttribute("data-focus-key") !== `set/${query ? "find" : page.sub || page.part}/${now.id}`) return false;
      step(page, now, a === "right" ? 1 : -1);
      return true;
    },
    hints: () => [["aux", L("Suchen", "Search"), () => refocus()]],
  });
  function refocus() {
    const f = ig.root.querySelector(".ig-screen:not(.out) .s-find");
    if (!f || document.activeElement === f) return;
    f.focus();
    f.setSelectionRange(f.value.length, f.value.length);
  }
  RLC.events.on("settings:changed", () => ig.state.front === "tab/core.settings" && settings.load());

  /** Rocket League's own menu over the arena; this menu waits until it is closed */
  ig.rocketLeague = () => ctx.invoke("rocketLeague").then((ok) => ok || ctx.ui.toast(t(L("Rocket League antwortet gerade nicht", "Rocket League does not answer right now")), "error"), (e) => ctx.ui.toast(e.message, "error"));
};
