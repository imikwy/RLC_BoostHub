"use strict";

const { openAccessCard } = require("./access-card");

/**
 * The one settings page: the core's settings and every plugin's, drawn from their declarations.
 */
function registerSettingsPage(RLC) {
  const { h, t } = { h: RLC.dom.h, t: RLC.t };

  RLC.ui.addPage({
    id: "core.settings",
    section: "settings",
    order: 10,
    title: "page.settings",
    // the kicker already says SETTINGS: the title is this tab's own name
    pageTitle: { de: "Allgemein", en: "General" },
    subtitle: { de: "BoostHub und jedes Plugin: alle Einstellungen an einem Ort", en: "BoostHub and every plugin: every setting in one place" },
    render(el, api) {
      let alive = true;
      // banners, the search field (made once: it keeps its text and focus while the list below changes), the list
      const top = h("div");
      const list = h("div");
      let query = "";
      let last = [];
      const search = h("input", {
        class: "rlc-input rlc-settings-search",
        type: "search",
        // in the page head (right) it has no width of its own
        style: api && api.head ? "width:min(440px, 30vw)" : null,
        placeholder: t({ de: "Einstellungen suchen …", en: "Search settings …" }),
        "aria-label": t({ de: "Einstellungen suchen", en: "Search settings" }),
        "data-focus-key": "settings/search",
        oninput: (e) => {
          query = e.currentTarget.value;
          RLC.dom.keepFocus(list, () => drawList(last));
        },
      });
      el.textContent = "";
      // the search sits in the page head on the right (DESIGN.md §5); without a head API right above the list
      if (api && typeof api.head === "function") {
        api.head({ action: search });
        el.append(top, list);
      } else el.append(top, h("div", { class: "rlc-settings-searchbar" }, search), list);
      const draw = (groups) => {
        if (!alive) return;
        last = groups;
        RLC.dom.keepFocus(el, () => drawGroups(groups));
      };
      const drawGroups = (groups) => {
        top.textContent = "";
        if (RLC.state.update) top.append(updateBanner(RLC));
        const own = selfUpdateBanner(RLC);
        if (own) top.append(own);
        if (RLC.state.restartNeeded) top.append(restartBanner(RLC));
        drawList(groups);
      };
      // which plugins are open (slipz: "hooolyyy" - forty plugins one under the other). Closed by default, the
      // core's own open; a search opens everything it finds
      const open = new Set(["core"]);
      const drawList = (groups) => {
        list.textContent = "";
        // by topic (CATEGORIES), in each the core first, then the plugins in alphabetical order; a search shows only
        // what matches
        const named = (g) => groupName(RLC, g);
        const sorted = [...groups].sort((a, b) => (a.owner === "core" ? -1 : b.owner === "core" ? 1 : named(a).localeCompare(named(b))));
        const searching = !!query.trim();
        const shown = filterGroups(sorted, query, (g, s) => settingText(RLC, g, s)).filter((g) => g.settings.length);
        if (searching && !shown.length) {
          list.append(emptyLine(RLC, t({ de: "Keine Einstellung gefunden für «{q}».", en: "No setting found for \"{q}\"." }, { q: query.trim() })));
          return;
        }
        const cats = byCategory(shown);
        const heads = new Map();
        // the topics as a row to jump to (not while searching: the list is short then)
        if (!searching && cats.length > 1)
          list.append(
            h(
              "div",
              { class: "rlc-set-jump" },
              cats.map((c) =>
                h(
                  "button",
                  {
                    class: "rlc-chip rlc-set-jumpto",
                    "data-focus-key": `settings/jump/${c.id}`,
                    onclick: () => {
                      const el = heads.get(c.id);
                      if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "start" });
                    },
                  },
                  t(c.title)
                )
              )
            )
          );
        for (const c of cats) {
          const head = h("div", { class: "rlc-set-cat" }, h("h2", null, t(c.title)), c.hint ? h("small", null, t(c.hint)) : null);
          heads.set(c.id, head);
          list.append(head);
          for (const g of c.groups) {
            const isOpen = searching || open.has(g.owner);
            list.append(
              h(
                "button",
                {
                  class: ["rlc-set-group", isOpen ? "open" : ""],
                  "data-focus-key": `settings/group/${g.owner}`,
                  "aria-expanded": isOpen ? "true" : "false",
                  onclick: () => {
                    if (searching) return;
                    if (open.has(g.owner)) open.delete(g.owner);
                    else open.add(g.owner);
                    RLC.dom.keepFocus(list, () => drawList(last));
                  },
                },
                h("b", null, named(g)),
                h("small", null, t(g.settings.length === 1 ? { de: "1 Einstellung", en: "1 setting" } : { de: "{n} Einstellungen", en: "{n} settings" }, { n: g.settings.length })),
                h("i", { class: "rlc-set-chev", "aria-hidden": "true" }, isOpen ? "–" : "+")
              )
            );
            if (!isOpen) continue;
            const bySection = new Map();
            for (const s of g.settings) {
              // a section is a text or { de, en, ... }: same text, same card
              const key = !s.section ? "" : typeof s.section === "object" ? JSON.stringify(s.section) : String(s.section);
              if (!bySection.has(key)) bySection.set(key, { section: s.section, items: [] });
              bySection.get(key).items.push(s);
            }
            const body = h("div", { class: "rlc-set-body" });
            for (const { section, items } of bySection.values()) {
              const card = h("div", { class: "rlc-card" });
              if (section) card.append(h("h3", { style: "margin-bottom:8px" }, t(g.owner === "core" ? `settings.section.${section}` : section)));
              for (const s of items) card.append(settingRow(RLC, g.owner, s));
              body.append(card);
            }
            list.append(body);
          }
        }
      };
      RLC.settings.describe().then(draw, (e) => el.append(h("div", { class: "rlc-problem" }, t("core.error", { msg: e.message }))));
      const off = RLC.events.on("settings:changed", () => RLC.settings.describe().then(draw));
      // the updater's state changes the banner (available, ready)
      let phase = RLC.state.selfUpdate && RLC.state.selfUpdate.phase;
      const offUpd = RLC.events.on("core:selfUpdate", (s) => {
        if (!s || s.phase === phase) return;
        phase = s.phase;
        RLC.state.selfUpdate = s;
        RLC.settings.describe().then(draw);
      });
      return () => {
        alive = false;
        off();
        offUpd();
      };
    },
  });
}

/**
 * The settings by topic (slipz: the general settings "defo need some sections separation"). Each plugin has one
 * topic; a plugin not listed goes under "More". The order here is the order on the page.
 */
const CATEGORIES = [
  { id: "boosthub", title: { de: "BoostHub", en: "BoostHub" }, hint: { de: "Updates, Steuerung, Musik, Editor, Sprachen", en: "Updates, controls, music, editor, languages" }, plugins: ["core", "setup", "changelog", "community", "editor", "menu-music", "crew", "lang-ru", "lang-pl", "lang-pt", "lang-fr"] },
  { id: "rl", title: { de: "Rocket League & Bots", en: "Rocket League & bots" }, hint: { de: "Was im Spiel passiert: Autos, Tasten, Menüs, Titel, Bots", en: "What happens in the game: cars, keys, menus, titles, bots" }, plugins: ["keep-rl-open", "ingame", "car-presets", "bot-tuning", "titles", "clan-tag", "match-report", "commentator", "sim-rest"] },
  { id: "career", title: { de: "Deine Karriere", en: "Your career" }, hint: { de: "Spielstand, Training, Form, Geld und Leben", en: "Save, training, form, money and life" }, plugins: ["career-settings", "career-setup", "road-to-pro", "career-ui", "career-history", "save-backups", "play-as-pro", "training", "wellbeing", "lifestyle", "player-staff", "squad-voice", "club-offers", "agent-offers"] },
  { id: "club", title: { de: "Team & Verein", en: "Team & club" }, hint: { de: "Staff, Nachwuchs, Spielerkarten, Fotos, Finanzen", en: "Staff, youth, player cards, photos, finances" }, plugins: ["staff", "youth-academy", "club-business", "squad-cards", "player-photos"] },
  { id: "world", title: { de: "Turniere & Welt", en: "Tournaments & world" }, hint: { de: "Wettbewerbe, Rivalen, Rekorde, Archiv", en: "Competitions, rivals, records, archive" }, plugins: ["tournaments", "historical", "ewc", "nations", "duo-picks", "world-plus", "rivals", "records", "awards", "archives", "region-stats", "profiles"] },
  { id: "online", title: { de: "Ranked & Social", en: "Ranked & social" }, hint: { de: "Ranked, Co-op, Freunde, Y, Creator", en: "Ranked, co-op, friends, Y, creators" }, plugins: ["ranked", "coop", "together", "social", "y-social", "creator-hub"] },
];
const MORE = { id: "more", title: { de: "Mehr", en: "More" }, hint: null };
/** groups -> [{ id, title, hint, groups }] in the topics' order, empty topics left out */
function byCategory(groups) {
  const of = new Map();
  CATEGORIES.forEach((c) => c.plugins.forEach((p) => of.set(p, c.id)));
  const out = [...CATEGORIES, MORE].map((c) => ({ id: c.id, title: c.title, hint: c.hint, groups: [] }));
  const byId = new Map(out.map((c) => [c.id, c]));
  for (const g of groups) byId.get(of.get(g.owner) || "more").groups.push(g);
  return out.filter((c) => c.groups.length);
}

/** one quiet line (the kit's inline empty state) */
function emptyLine(RLC, text) {
  const kit = RLC.ui && RLC.ui.kit;
  if (kit && typeof kit.empty === "function") return kit.empty({ size: "inline", text });
  return RLC.dom.h("div", { class: "rlc-empty inline" }, text);
}

function settingRow(RLC, owner, s) {
  const { h, t } = { h: RLC.dom.h, t: RLC.t };
  const save = async (value) => {
    try {
      await RLC.settings.set(owner, s.key, value);
      if (s.requiresRestart) {
        RLC.state.restartNeeded = true;
        RLC.ui.refresh();
      }
    } catch (e) {
      RLC.ui.toast(t("core.error", { msg: e.message }), "error");
      RLC.ui.refresh();
    }
  };

  let control;
  if (!s.available) {
    control = h("span", { class: "rlc-chip" }, t("settings.careerOnly"));
  } else if (s.type === "action") {
    // a button: calls the plugin's action (main part); it stores nothing. A text answer is shown as a toast.
    control = h(
      "button",
      {
        class: "rlc-btn small",
        onclick: async (e) => {
          const b = e.currentTarget;
          if (s.card === "access") return void openAccessCard(RLC);
          // a button with "confirm" asks first, in the menu's own dialog
          if (s.confirm && !(await RLC.ui.kit.confirm({ title: s.confirm.title || s.label, text: s.confirm.text, yes: s.confirm.yes, danger: true }))) return;
          b.disabled = true;
          try {
            const r = await RLC.invoke(owner, s.action || s.key);
            if (r && typeof r.toast !== "undefined") RLC.ui.toast(t(r.toast));
          } catch (err) {
            RLC.ui.toast(t("core.error", { msg: err.message }), "error");
          } finally {
            b.disabled = false;
          }
        },
      },
      t(s.button || { de: "Starten", en: "Run" })
    );
  } else if (s.type === "boolean") {
    control = h("button", {
      class: ["rlc-toggle", s.value && "on"],
      role: "switch",
      "aria-checked": String(!!s.value),
      onclick: (e) => {
        const on = !e.currentTarget.classList.contains("on");
        e.currentTarget.classList.toggle("on", on);
        save(on);
      },
    });
  } else if (s.type === "select") {
    control = h(
      "select",
      { class: "rlc-select", onchange: (e) => save(s.options[e.currentTarget.selectedIndex].value) },
      s.options.map((o) => h("option", { selected: o.value === s.value }, t(o.label ?? String(o.value))))
    );
  } else if (s.type === "number" && s.min !== undefined && s.max !== undefined) {
    const out = h("span", { class: "rlc-value" }, String(s.value));
    control = h(
      "span",
      { style: "display:flex;align-items:center;gap:10px" },
      h("input", {
        class: "rlc-range",
        type: "range",
        min: String(s.min),
        max: String(s.max),
        step: String(s.step || 1),
        value: String(s.value),
        oninput: (e) => (out.textContent = e.currentTarget.value),
        onchange: (e) => save(Number(e.currentTarget.value)),
      }),
      out
    );
  } else if (s.type === "number") {
    control = h("input", { class: "rlc-input", type: "number", value: String(s.value), onchange: (e) => save(Number(e.currentTarget.value)) });
  } else if (s.type === "color") {
    control = h("input", { class: "rlc-input", type: "color", value: s.value, style: "min-width:0;width:60px;padding:2px", onchange: (e) => save(e.currentTarget.value) });
  } else if (s.secret) {
    // never shown again: empty field, a dot row says it is set; typing replaces it, emptying it clears it
    control = h("input", {
      class: "rlc-input",
      type: "password",
      autocomplete: "off",
      value: "",
      placeholder: s.value ? s.value : "",
      onchange: (e) => save(e.currentTarget.value),
    });
  } else {
    control = h("input", { class: "rlc-input", type: "text", value: s.value ?? "", onchange: (e) => save(e.currentTarget.value) });
  }

  control.setAttribute("data-focus-key", `${owner}/${s.key}`);
  // another plugin's setting overrides this one (lockedBy): dimmed, not changeable, the reason beside it
  if (s.locked) {
    for (const el of [control, ...control.querySelectorAll("input, select, button, textarea")]) {
      if ("disabled" in el) el.disabled = true;
      el.setAttribute("tabindex", "-1");
    }
    control = h(
      "div",
      { class: "rlc-locked" },
      s.lockNote ? h("span", { class: "rlc-lock-note" }, t(s.lockNote)) : null,
      h("div", { class: "rlc-locked-control" }, control)
    );
  }
  return h(
    "div",
    { class: ["rlc-row", (!s.available || s.locked) && "disabled", s.locked && "locked"] },
    h("div", { class: "label" }, h("b", null, t(s.label ?? s.key)), s.description ? h("span", null, t(s.description)) : null),
    control
  );
}

function restartBanner(RLC) {
  const { h, t } = { h: RLC.dom.h, t: RLC.t };
  return h(
    "div",
    { class: "rlc-banner" },
    h("span", { class: "grow" }, t("core.restartNeeded")),
    h("button", { class: "rlc-btn primary small", "data-focus-key": "restart", onclick: () => RLC.invoke("core", "app.restart") }, t("core.restart"))
  );
}

function updateBanner(RLC) {
  const { h, t } = { h: RLC.dom.h, t: RLC.t };
  const u = RLC.state.update;
  return h(
    "div",
    { class: "rlc-banner" },
    h("span", { class: "grow" }, t("update.banner", { version: u.available, current: u.current })),
    h(
      "button",
      {
        class: "rlc-btn primary small",
        onclick: () => RLC.invoke("core", "update.run").catch((e) => RLC.ui.toast(t("core.error", { msg: e.message }), "error")),
      },
      t("update.run")
    )
  );
}

/** BoostHub's own update: found (download) or downloaded (restart); null otherwise. Reachable with the controller. */
function selfUpdateBanner(RLC) {
  const { h, t } = { h: RLC.dom.h, t: RLC.t };
  const s = RLC.state.selfUpdate;
  if (!s || (s.phase !== "available" && s.phase !== "ready")) return null;
  const ready = s.phase === "ready";
  const text = ready
    ? { de: `BoostHub ${s.version} ist geladen und kommt beim nächsten Start.`, en: `BoostHub ${s.version} is downloaded and goes in at the next start.` }
    : { de: `BoostHub ${s.version} ist da (du hast ${s.current}).`, en: `BoostHub ${s.version} is out (you have ${s.current}).` };
  return h(
    "div",
    { class: "rlc-banner" },
    h("span", { class: "grow" }, t(text)),
    h(
      "button",
      {
        class: "rlc-btn primary small",
        "data-focus-key": "self-update",
        onclick: () =>
          RLC.invoke("core", ready ? "selfUpdate.restart" : "selfUpdate.download").catch((e) =>
            RLC.ui.toast(t("core.error", { msg: String(e.message || e).replace(/^locked:\s*/, "") }), "error")
          ),
      },
      t(ready ? { de: "Jetzt neu starten", en: "Restart now" } : { de: "Herunterladen", en: "Download" })
    )
  );
}

/** lower case, without accents and umlauts (ä -> a, ß -> ss), so "schwierigkeit" finds "Schwierigkeit" */
function fold(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** every text of a value: a plain text, or all languages of { de, en, ... } */
function allLanguages(v) {
  if (v == null) return "";
  if (typeof v === "object") return Object.values(v).map(allLanguages).join(" ");
  return String(v);
}

/** a group's heading: "BoostHub" for the core, a plugin's title in the window's language, else its plain name */
function groupName(RLC, g) {
  if (g.owner === "core") return "BoostHub";
  const info = g.info || {};
  if (info.title && typeof info.title === "object" && RLC && typeof RLC.t === "function") return String(RLC.t(info.title) || info.name || g.owner);
  return String(info.name || g.owner);
}

/** what a setting can be found by: its plugin, section, label, description and choices, in every language */
function settingText(RLC, g, s) {
  const parts = [g.owner === "core" ? "BoostHub" : g.info && g.info.name, g.info && allLanguages(g.info.title), g.owner, s.key, allLanguages(s.label), allLanguages(s.description), allLanguages(s.button)];
  if (s.section) parts.push(g.owner === "core" && RLC ? RLC.t(`settings.section.${s.section}`) : allLanguages(s.section));
  for (const o of s.options || []) parts.push(allLanguages(o.label), String(o.value));
  return parts.filter(Boolean).join(" ");
}

/**
 * The groups with only the settings that match the search: every word of it somewhere in the setting's texts
 * (in any order, any language). An empty search keeps everything.
 */
function filterGroups(groups, query, textOf) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  const out = [];
  for (const g of groups) {
    const settings = (g.settings || []).filter((s) => {
      const text = fold(textOf(g, s));
      return words.every((w) => text.includes(w));
    });
    if (settings.length) out.push({ ...g, settings });
  }
  return out;
}

module.exports = { registerSettingsPage, restartBanner, updateBanner, selfUpdateBanner, filterGroups, settingText, groupName, fold, byCategory, CATEGORIES };
