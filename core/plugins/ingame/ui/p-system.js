"use strict";

/** What the settings lead to: the plugins, the system page and the game's setup inside a career. */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t } = ig;
  const rt = (/** @type {any} */ k, /** @type {any} */ p) => RLC.t(k, p);

  // ------------------------------------------------------------------ plugins

  const brings = (id) => {
    const c = RLC.contrib && RLC.contrib.get(id);
    if (!c) return [];
    const sec = (s) => {
      const x = RLC.shell.sections.get(s);
      return x ? rt(x.title) : s;
    };
    return [...[...c.tabs.values()].map((x) => [sec(x.section), rt(x.title || x.id)]), ...[...c.cards.values()].map((x) => [rt("plugins.whereHome"), rt(x.title || x.id)])];
  };
  const own = (p) => p.source === "builtin";
  const state = (p) => (p.status === "error" ? ["plugins.error", "g-down"] : p.status === "active" && !p.enabled ? ["plugins.stopping", "g-warn"] : p.status === "active" ? ["plugins.on", "g-up"] : p.enabled ? ["plugins.pending", "g-warn"] : ["plugins.off", ""]);
  const knob = (on) => h("i", { class: ["s-switch", on && "on"] });
  /** @param {any} page @param {any} p */
  const toggle = (page, p) =>
    page.do(async () => {
      const r = (await RLC.invoke("core", "plugins.setEnabled", { id: p.id, enabled: !p.enabled })) || {};
      RLC.state.restartNeeded = true;
      const names = (ids) => ids.map((id) => ((page.v || []).find((x) => x.id === id) || {}).name || id).join(", ");
      if (r.alsoOn && r.alsoOn.length) ctx.ui.toast(rt("plugins.alsoOn", { names: names(r.alsoOn) }));
      if (r.alsoOff && r.alsoOff.length) ctx.ui.toast(rt("plugins.alsoOff", { names: names(r.alsoOff) }));
      return r;
    });
  const restart = () =>
    RLC.state.restartNeeded ? { say: [t(L("Änderungen gelten nach einem Neustart", "Changes work after a restart"))], cta: { key: "sys/restart", icon: "forward", title: L("Hub neu starten", "Restart the hub"), run: () => RLC.invoke("core", "app.restart") } } : null;

  ig.own("core.plugins", {
    place: "settings",
    alone: true,
    mid: 0.1,
    title: L("Plugins", "Plugins"),
    sub: (v) => (v ? rt("plugins.count", { on: v.filter((p) => p.enabled).length, all: v.length }) : ""),
    when: () => true,
    load: async () => ((await RLC.invoke("core", "plugins.list")) || []).map((p) => (p.title && typeof p.title === "object" ? { ...p, name: String(rt(p.title) || p.name) } : p)),
    sig: (v) => v.map((p) => [p.id, p.enabled, p.status]),
    view(v, _part, page) {
      const ld = ig.listDetail({
        id: "plugins",
        items: v,
        key: (p) => p.id,
        row: (p) => ({ title: p.name, sub: [own(p) ? null : rt("plugins.community"), p.features.length ? rt("plugins.nFeatures", { n: p.features.length }) : null].filter(Boolean).join(" · "), side: knob(p.enabled), cls: !p.enabled && "s-off", run: () => toggle(page, p) }),
        detail: (p) => {
          const [word, cls] = state(p);
          const use = p.use || { hooks: [], effects: [] };
          const facts = [
            [rt("plugins.careers"), (p.careers.length ? p.careers : ["player", "manager"]).map((x) => rt("career." + x)).join(", ")],
            p.settings ? [rt("plugins.settings"), String(p.settings)] : null,
            Object.keys(p.dependsOn || {}).length ? [rt("plugins.needs"), Object.keys(p.dependsOn).join(", ")] : null,
            use.hooks.length ? [rt("plugins.changes"), rt("plugins.hooks", { n: use.hooks.length })] : null,
            ...use.effects.map((e) => ["", rt("plugins.effect." + e.kind, { what: e.label || p.name })]),
          ];
          return [
            h(
              "div",
              { class: "g-panel g-glass mv" },
              h("div", { class: "y-top" }, h("h2", null, p.name), h("span", { class: ["g-tag", cls] }, rt(word))),
              ig.line([`v${p.version}`, p.author ? rt("plugins.by", { author: p.author }) : null, rt(own(p) ? "plugins.builtin" : "plugins.community"), p.license].filter(Boolean).join(" · "), "dim"),
              p.description ? ig.line(rt(p.description)) : null,
              own(p) ? null : ig.line(rt("plugins.communityWarn"), "g-warn"),
              p.problems.map((x) => ig.line(x, "g-down")),
              p.warnings.map((x) => ig.line(x, "g-warn")),
              h("div", { class: "g-scroll", "data-scroll": "plugin/" + p.id }, p.features.length ? h("ul", { class: "y-feats" }, p.features.map((f) => h("li", null, rt(f)))) : null, ig.kv([...brings(p.id), ...facts]))
            ),
          ];
        },
      });
      return {
        left: { nodes: ig.scroll("plugins", ld.list) },
        right: { nodes: [ld.detail, h("div", { class: "g-btns mv" }, ig.btn2("sys/folder", "plug", L("Plugin-Ordner öffnen", "Open the plugin folder"), () => RLC.invoke("core", "openFolder", { which: "plugins" })))] },
        bar: restart(),
      };
    },
  });

  // ------------------------------------------------------------------ system

  ig.own("core.system", {
    place: "settings",
    alone: true,
    title: L("System", "System"),
    when: () => true,
    every: 15000,
    load: async () => {
      const [o, log] = await Promise.all([RLC.invoke("core", "overview"), RLC.invoke("core", "log.tail", { n: 150 })]);
      return { o, log };
    },
    parts: [
      { id: "info", title: L("Übersicht", "Overview") },
      { id: "hooks", title: L("Eingriffe ins Spiel", "Changes to the game") },
      { id: "log", title: L("Protokoll", "Log") },
    ],
    sub: (v) => {
      const probes = (v && v.o.game && v.o.game.probes) || [];
      const gone = probes.filter((p) => !p.ok).length;
      return !probes.length ? "" : gone ? t(L("{n} Teile der Spiel-Anbindung fehlen", "{n} parts of the game link are missing"), { n: gone }) : L("Mit dem Spiel verbunden", "Linked to the game");
    },
    sig: (v) => [v.log.length, v.log[v.log.length - 1]],
    view({ o, log }, part) {
      const tools = h("div", { class: "y-tools" }, ig.btn2("sys/logs", "news", rt("system.openLogs"), () => RLC.invoke("core", "openFolder", { which: "logs" })));
      if (part === "log") return { tools, full: h("div", { class: "g-panel g-glass y-log" }, h("div", { class: "g-scroll", "data-scroll": "sys/log" }, [...log].reverse().map((e) => h("div", { class: e.level }, h("small", null, e.t.slice(11, 19)), h("b", null, e.scope), h("span", null, e.msg))))) };
      if (part === "hooks")
        return {
          tools,
          left: { nodes: ig.scroll("sys/hooks", ig.panel(rt("system.hooks"), ig.kv(o.hooks.map((x) => [x.id, x.handlers.map((d) => d.owner).join(", ") || rt("system.nobody")])))) },
          right: { nodes: ig.scroll("sys/serv", ig.panel(rt("system.services"), ig.kv(o.services.map((s) => [s.name, s.owner])))) },
        };
      return {
        tools,
        left: { nodes: [ig.panel("BoostHub", ig.kv([[rt("system.core"), "v" + o.version], [rt("system.game"), "RL Career Hub " + o.gameVersion], [rt("system.career"), o.career ? rt("career." + o.career.type) : rt("system.noCareer")]]), ig.line(rt("system.about"), "dim"), ig.line(rt("system.feedback", { url: "github.com/imikwy/RLC_BoostHub/issues" }), "dim"))] },
        right: { nodes: ig.panel(rt("system.parts"), ig.kv(((o.game && o.game.probes) || []).map((p) => [p.what || p.id, rt(p.ok ? "system.found" : "system.missing"), p.ok ? "good" : "bad"]))) },
      };
    },
  });

  // ------------------------------------------------------------------ the game's setup page, the same as before a career

  ig.own("hub.setup", {
    place: "settings",
    mid: 0.1,
    title: L("Einrichtung", "Setup"),
    when: () => true,
    sub: () => ig.setupState(),
    sig: () => ig.setupSig(),
    view() {
      const { list, detail, run } = ig.setupList();
      return { left: { nodes: ig.scroll("setup", list) }, right: { nodes: [run, detail] } };
    },
  });
};
