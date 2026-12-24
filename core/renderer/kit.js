"use strict";

/**
 * The UI kit: the building blocks of BoostHub's pages, for the core and for every plugin (`ctx.ui.kit`, `RLC.ui.kit`).
 *
 * Each function returns an element drawn with the core's own classes (theme.js), so a plugin page looks like the
 * rest of the menu without CSS of its own, follows the performance mode and works with the controller.
 *
 * - Texts can be plain strings, keys added with `ctx.i18n.add`, or `{ de: "...", en: "..." }` objects.
 * - Every control takes `key`: its `data-focus-key`, so the controller focus stays on it when the page is drawn again.
 * - Nothing here keeps a reference to a plugin: a page that is closed is simply gone.
 *
 * Stable public API (documented in sdk/docs/ui-kit.md): card, grid, row, list, stat, stats, chip, button, title,
 * progress, toggle, select, input, slider, field, kv, banner, empty, pills, views, subpages, confirm, badge.
 */

const dom = require("./dom");
const icons = require("./icons");

/**
 * @param {{
 *   t: (text: any, vars?: any) => string,
 *   h?: Function, icon?: Function, keepFocus?: Function,
 *   empty?: (def: any) => any,
 *   page?: () => string | null,
 *   select?: (tabId: string) => void,
 *   onBack?: (fn: (source: string) => boolean) => () => void,
 *   choice?: (def: any) => Promise<any>,
 *   log?: { error: Function },
 * }} deps
 */
function createKit(deps) {
  const h = deps.h || dom.h;
  const icon = deps.icon || icons.icon;
  const keepFocus = deps.keepFocus || dom.keepFocus;
  const t = deps.t;
  const log = deps.log || { error: (...a) => console.error("[rlc-core:kit]", ...a) };

  /** a text in the current language ("" for nothing) */
  const tx = (/** @type {any} */ v, /** @type {any} */ vars) => (v == null || v === false ? "" : t(v, vars));
  /** a list of children: one node, a text, an array, or nothing */
  const kids = (/** @type {any} */ v) => (v == null || v === false ? [] : Array.isArray(v) ? v : [v]);
  const safe = (/** @type {Function} */ fn, /** @type {any} */ fallback) => {
    try {
      return fn();
    } catch (e) {
      log.error(e);
      return fallback;
    }
  };
  const iconOf = (/** @type {any} */ v, /** @type {number} */ size) => (!v ? null : typeof v === "string" ? icon(v, size) : v);

  /** the gold badge of tabs and pills: a number or "dot" */
  function badge(/** @type {any} */ b) {
    if (!b) return null;
    if (b === "dot") return h("span", { class: "badge dot" });
    const n = Number(b);
    if (!(n > 0)) return null;
    return h("span", { class: "badge" }, n > 99 ? "99+" : String(n));
  }

  /**
   * A card: the main block of every page.
   * @param {{ title?: any, kicker?: any, icon?: any, chip?: any, chipKind?: string, body?: any, actions?: any[],
   *   className?: string, key?: string, onClick?: () => void }} [def]
   */
  function card(def = {}) {
    const head =
      def.title || def.icon || def.chip
        ? h(
            "div",
            { class: "rlc-card-head" },
            iconOf(def.icon, 20),
            h("h3", null, tx(def.title)),
            def.chip != null && def.chip !== "" ? chip(def.chip, def.chipKind) : null
          )
        : null;
    const clickable = typeof def.onClick === "function";
    return h(
      "div",
      {
        class: ["rlc-card", clickable && "clickable", def.className],
        role: clickable ? "button" : null,
        tabindex: clickable ? "0" : null,
        "data-focus-key": def.key,
        onclick: clickable ? () => /** @type {Function} */ (def.onClick)() : null,
      },
      def.kicker ? h("div", { class: "rlc-card-kicker" }, tx(def.kicker)) : null,
      head,
      ...kids(def.body),
      def.actions && def.actions.length ? h("div", { class: "rlc-card-actions" }, def.actions) : null
    );
  }

  /** cards side by side, as many as fit (each at least `min` px wide) @param {any[]} children @param {{ min?: number, className?: string }} [opts] */
  function grid(children, opts = {}) {
    return h("div", { class: ["rlc-grid", opts.className], style: { gridTemplateColumns: `repeat(auto-fill, minmax(${Number(opts.min) || 260}px, 1fr))` } }, children);
  }

  /**
   * One line of a list: a title, a short line below it, something on the right. With onClick it is a button
   * (the controller can reach it) with a chevron.
   * @param {{ title: any, text?: any, icon?: any, right?: any, onClick?: () => void, key?: string, disabled?: boolean, className?: string }} def
   */
  function row(def) {
    const clickable = typeof def.onClick === "function";
    return h(
      clickable ? "button" : "div",
      {
        class: ["rlc-row", clickable && "rlc-row-btn", def.disabled && "disabled", def.className],
        "data-focus-key": def.key,
        disabled: clickable && def.disabled ? true : null,
        onclick: clickable ? () => /** @type {Function} */ (def.onClick)() : null,
      },
      iconOf(def.icon, 20),
      h("div", { class: "label" }, h("b", null, tx(def.title)), def.text ? h("span", null, tx(def.text)) : null),
      ...kids(def.right),
      clickable ? h("span", { class: "rlc-row-go" }, icon("chevron", 18)) : null
    );
  }

  /** rows inside one card @param {any[]} rows @param {{ title?: any, className?: string }} [opts] */
  function list(rows, opts = {}) {
    return card({ title: opts.title, className: ["rlc-list", opts.className].filter(Boolean).join(" "), body: rows });
  }

  /**
   * A number with a label: "Wins 12". tone: "ok" | "bad" | "gold".
   * @param {{ label: any, value: any, sub?: any, tone?: string, className?: string }} def
   */
  function stat(def) {
    return h(
      "div",
      { class: ["rlc-stat", def.tone, def.className] },
      h("span", null, tx(def.label)),
      h("b", { class: "num" }, def.value == null ? "–" : String(def.value)),
      def.sub ? h("small", null, tx(def.sub)) : null
    );
  }

  /** several stats in a row @param {any[]} list */
  function stats(list) {
    return h("div", { class: "rlc-stats" }, (list || []).map((s) => (s && s.nodeType ? s : stat(s))));
  }

  /** a small label: kind "ok" | "warn" | "bad" | "gold" | "" @param {any} text @param {string} [kind] */
  function chip(text, kind) {
    return h("span", { class: ["rlc-chip", kind] }, tx(text));
  }

  /**
   * A button in the menu's style. kind: "" (quiet), "primary" (light), "gold" (the one main action of a page).
   * @param {any} label
   * @param {{ kind?: string, small?: boolean, icon?: any, onClick?: () => any, key?: string, disabled?: boolean, title?: any, className?: string }} [opts]
   */
  function button(label, opts = {}) {
    return h(
      "button",
      {
        class: ["rlc-btn", opts.kind, opts.small && "small", opts.className],
        "data-focus-key": opts.key,
        disabled: opts.disabled ? true : null,
        title: opts.title ? tx(opts.title) : null,
        onclick: opts.onClick ? () => /** @type {Function} */ (opts.onClick)() : null,
      },
      iconOf(opts.icon, 18),
      label == null ? null : tx(label)
    );
  }

  /** a small uppercase heading between blocks @param {any} text */
  function title(text) {
    return h("div", { class: "rlc-section-title" }, tx(text));
  }

  /** a bar from 0 to 1 @param {number} value @param {{ className?: string }} [opts] */
  function progress(value, opts = {}) {
    const v = Math.max(0, Math.min(1, Number(value) || 0));
    return h("div", { class: ["rlc-progress", opts.className], role: "progressbar", "aria-valuenow": String(Math.round(v * 100)) }, h("i", { style: { width: `${v * 100}%` } }));
  }

  /** an on/off switch @param {{ value: boolean, onChange?: (on: boolean) => void, key?: string, label?: any, disabled?: boolean }} def */
  function toggle(def) {
    let on = !!def.value;
    const b = h("button", {
      class: ["rlc-toggle", on && "on"],
      role: "switch",
      "aria-checked": String(on),
      "aria-label": def.label ? tx(def.label) : null,
      "data-focus-key": def.key,
      disabled: def.disabled ? true : null,
      onclick: () => {
        on = !on;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", String(on));
        if (def.onChange) def.onChange(on);
      },
    });
    return b;
  }

  /**
   * A drop-down. On a controller ✕ opens the core's list, so it is as easy as on a mouse.
   * @param {{ value: any, options: { value: any, label?: any }[], onChange?: (value: any) => void, key?: string, disabled?: boolean }} def
   */
  function select(def) {
    const options = def.options || [];
    const s = h("select", {
      class: "rlc-select",
      "data-focus-key": def.key,
      disabled: def.disabled ? true : null,
      onchange: () => {
        const o = options[Number(s.value)];
        if (o && def.onChange) def.onChange(o.value);
      },
    });
    let index = 0;
    options.forEach((o, i) => {
      if (o.value === def.value) index = i;
      s.append(h("option", { value: String(i) }, tx(o.label == null ? String(o.value) : o.label)));
    });
    s.selectedIndex = index;
    return s;
  }

  /**
   * A text field. onChange runs when the field is left (or Enter), onInput on every key.
   * @param {{ value?: any, placeholder?: any, type?: string, maxLength?: number, onChange?: (v: string) => void, onInput?: (v: string) => void, key?: string, disabled?: boolean }} [def]
   */
  function input(def = {}) {
    const el = h("input", {
      class: "rlc-input",
      type: def.type || "text",
      value: def.value == null ? "" : String(def.value),
      placeholder: def.placeholder ? tx(def.placeholder) : null,
      maxlength: def.maxLength ? String(def.maxLength) : null,
      "data-focus-key": def.key,
      disabled: def.disabled ? true : null,
    });
    el.addEventListener("change", () => def.onChange && def.onChange(el.value));
    if (def.onInput) el.addEventListener("input", () => /** @type {Function} */ (def.onInput)(el.value));
    return el;
  }

  /**
   * A slider with its value beside it. Left/right on a controller move it.
   * @param {{ value: number, min?: number, max?: number, step?: number, format?: (v: number) => string, onChange?: (v: number) => void, key?: string }} def
   */
  function slider(def) {
    const fmt = (/** @type {number} */ v) => (def.format ? def.format(v) : String(v));
    const out = h("span", { class: "rlc-value num" }, fmt(Number(def.value) || 0));
    const r = h("input", {
      class: "rlc-range",
      type: "range",
      min: String(def.min ?? 0),
      max: String(def.max ?? 100),
      step: String(def.step ?? 1),
      value: String(def.value ?? 0),
      "data-focus-key": def.key,
    });
    r.addEventListener("input", () => (out.textContent = fmt(Number(r.value))));
    r.addEventListener("change", () => def.onChange && def.onChange(Number(r.value)));
    return h("span", { class: "rlc-field-control" }, r, out);
  }

  /** a labelled control, like a row of the settings page @param {{ label: any, text?: any, control: any, disabled?: boolean }} def */
  function field(def) {
    return h(
      "div",
      { class: ["rlc-row", def.disabled && "disabled"] },
      h("div", { class: "label" }, h("b", null, tx(def.label)), def.text ? h("span", null, tx(def.text)) : null),
      h("div", { class: "rlc-field-control" }, kids(def.control))
    );
  }

  /** label / value pairs @param {[any, any][]} pairs */
  function kv(pairs) {
    return h(
      "dl",
      { class: "rlc-kv" },
      (pairs || []).filter(Boolean).map(([k, v]) => [h("dt", null, tx(k)), h("dd", null, v && v.nodeType ? v : String(v == null ? "–" : v))])
    );
  }

  /** a gold note across the page (something to know or do now) @param {any} text @param {{ actions?: any[], icon?: any }} [opts] */
  function banner(text, opts = {}) {
    return h("div", { class: "rlc-banner" }, iconOf(opts.icon, 20), h("span", { class: "grow" }, tx(text)), opts.actions || null);
  }

  /** the one empty state (same as ctx.ui.empty) */
  function empty(/** @type {any} */ def) {
    if (deps.empty) return deps.empty(def);
    return h("div", { class: "rlc-empty" }, tx(def && def.text != null ? def.text : def));
  }

  /**
   * A row of pills: the sub-tabs inside a page.
   * @param {{ items: { id: string, title: any, badge?: any }[], value?: string, onSelect?: (id: string) => void, key?: string, className?: string }} def
   */
  function pills(def) {
    return h(
      "div",
      { class: ["rlc-pills", def.className], role: "tablist" },
      (def.items || []).map((it) => {
        const on = it.id === def.value;
        const b = typeof it.badge === "function" ? safe(it.badge, 0) : it.badge;
        return h(
          "button",
          {
            class: ["rlc-pill", on && "active"],
            role: "tab",
            "aria-selected": String(on),
            "data-focus-key": `${def.key || "pills"}/${it.id}`,
            onclick: () => def.onSelect && def.onSelect(it.id),
          },
          tx(it.title),
          badge(b)
        );
      })
    );
  }

  /** the last view of each views() block, so it stays when the page is drawn again */
  const lastView = new Map();

  /**
   * Sub-tabs with their own content: pills on top, the chosen view below. The choice is remembered (per `id`)
   * while the game runs. Return `ctl.dispose` from your page's render so the view's own cleanup runs.
   * @param {any} el where to draw
   * @param {{ id: string, views: { id: string, title: any, badge?: any, visible?: () => boolean, render: (body: any, ctl: any) => any }[],
   *   value?: string, onChange?: (id: string) => void }} def
   */
  function views(el, def) {
    if (!def || typeof def.id !== "string" || !def.id) throw new Error('views: "id" is required');
    const all = () => (def.views || []).filter((v) => !v.visible || safe(v.visible, false));
    let current = def.value || lastView.get(def.id) || "";
    let cleanup = /** @type {Function|null} */ (null);
    const bar = h("div", { class: "rlc-views-bar" });
    const body = h("div", { class: "rlc-view" });
    const runCleanup = () => {
      if (cleanup) safe(cleanup, null);
      cleanup = null;
    };
    const draw = () => {
      const list = all();
      if (!list.some((v) => v.id === current)) current = list.length ? list[0].id : "";
      while (bar.firstChild) bar.removeChild(bar.firstChild);
      bar.append(pills({ items: list, value: current, key: def.id, onSelect: (id) => ctl.select(id) }));
      runCleanup();
      while (body.firstChild) body.removeChild(body.firstChild);
      const view = list.find((v) => v.id === current);
      if (view) {
        const out = view.render(body, ctl);
        if (typeof out === "function") cleanup = out;
      }
    };
    const ctl = {
      get current() {
        return current;
      },
      /** show another view */
      select(/** @type {string} */ id) {
        if (!all().some((v) => v.id === id)) return;
        current = id;
        lastView.set(def.id, id);
        if (def.onChange) safe(() => /** @type {Function} */ (def.onChange)(id), null);
        keepFocus(el, draw);
      },
      /** draw the pills and the current view again (data changed) */
      refresh: () => keepFocus(el, draw),
      dispose: runCleanup,
    };
    el.append(bar, body);
    draw();
    return ctl;
  }

  /**
   * Sub-pages inside one tab: a home view and deeper pages (a team, a player, a tournament) with a back button.
   * ○ / Esc / B goes back one page before it leaves the tab. Leaving the tab starts at the home view next time
   * (unless keep: true).
   *
   *   const nav = ctx.ui.kit.subpages({
   *     tab: "my-plugin.teams",
   *     home(body, nav) { body.append(kit.row({ title: "Team A", onClick: () => nav.open("team", { id: 1 }) })); },
   *     pages: { team: { title: (p) => "Team " + p.id, render(body, p, nav) { ... } } },
   *   });
   *   ctx.ui.addTab({ id: "my-plugin.teams", section: "my-plugin", title: "Teams", render: nav.render });
   *
   * @param {{ tab: string, home: (body: any, nav: any, api: any) => any,
   *   pages: Record<string, { title: any | ((params: any) => any), render: (body: any, params: any, nav: any, api: any) => any, actions?: (params: any, nav: any) => any[] }>,
   *   keep?: boolean }} def
   */
  function subpages(def) {
    if (!def || typeof def.tab !== "string" || !def.tab) throw new Error('subpages: "tab" (the tab id) is required');
    if (typeof def.home !== "function") throw new Error('subpages: "home" is required');
    const pages = def.pages || {};
    /** @type {{ page: string, params: any }[]} */
    const stack = [];
    const here = () => !!deps.page && deps.page() === def.tab;
    const go = () => {
      if (deps.select) deps.select(def.tab);
    };
    const nav = {
      tab: def.tab,
      /** how deep we are: 0 = the home view */
      get depth() {
        return stack.length;
      },
      /** the open sub-page ({ page, params }) or null on the home view */
      current: () => (stack.length ? { ...stack[stack.length - 1] } : null),
      /** open a sub-page (also from elsewhere, e.g. a notification: it switches to the tab) */
      open(/** @type {string} */ page, /** @type {any} */ params) {
        if (!Object.prototype.hasOwnProperty.call(pages, page)) throw new Error(`unknown sub-page "${page}"`);
        stack.push({ page, params: params == null ? {} : params });
        go();
      },
      /** one page back; false on the home view */
      back() {
        if (!stack.length) return false;
        stack.pop();
        go();
        return true;
      },
      /** straight back to the home view */
      home() {
        stack.length = 0;
        go();
      },
      /** use as the tab's render: ctx.ui.addTab({ ..., render: nav.render }) */
      render(/** @type {any} */ el, /** @type {any} */ api) {
        const top = stack[stack.length - 1];
        let out;
        if (!top) out = def.home(el, nav, api);
        else {
          const page = pages[top.page];
          const name = typeof page.title === "function" ? safe(() => page.title(top.params), "") : page.title;
          const actions = page.actions ? safe(() => /** @type {Function} */ (page.actions)(top.params, nav), null) : null;
          const body = h("div", { class: "rlc-subpage" });
          const back = h("button", { class: "rlc-btn secondary big rlc-subhead-back", "data-focus-key": `${def.tab}/sub/back`, onclick: () => nav.back() }, icon("back", 18), tx("core.back"));
          if (api && typeof api.head === "function") {
            // the sub-page's name in the page head (the kicker keeps the area), back and its actions on the right
            api.head({ title: name, sub: null, action: [...(actions && actions.length ? actions : []), back] });
            el.append(body);
          } else {
            el.append(
              h(
                "div",
                { class: "rlc-subhead" },
                back,
                h("h2", { class: "rlc-subhead-title" }, tx(name)),
                actions && actions.length ? h("div", { class: "rlc-subhead-actions" }, actions) : null
              ),
              body
            );
          }
          out = page.render(body, top.params, nav, api);
        }
        return () => {
          if (typeof out === "function") safe(out, null);
          // the tab was left (another page, or the menu closed): next time it starts at home
          if (!def.keep && !here()) stack.length = 0;
        };
      },
      /** stop listening to "back" (only needed if you throw the navigator away) */
      dispose: () => {},
    };
    if (deps.onBack) {
      nav.dispose = deps.onBack(() => {
        if (!stack.length || !here()) return false;
        nav.back();
        return true;
      });
    }
    return nav;
  }

  /**
   * Ask yes or no in the menu's own dialog (never use the browser's confirm()). Resolves true or false.
   * @param {{ kicker?: any, title: any, text?: any, yes?: any, no?: any, danger?: boolean }} def
   */
  async function confirm(def) {
    if (!deps.choice) return false;
    const v = await deps.choice({
      kicker: def.kicker,
      title: def.title,
      text: def.text,
      options: [
        { label: def.yes || { de: "Ja", en: "Yes" }, value: true, kind: def.danger ? "danger" : "primary" },
        { label: def.no || { de: "Abbrechen", en: "Cancel" }, value: false, first: !!def.danger }, // pressing twice must not delete anything
      ],
    });
    return v === true;
  }

  return { card, grid, row, list, stat, stats, chip, button, title, progress, toggle, select, input, slider, field, kv, banner, empty, pills, views, subpages, confirm, badge };
}

module.exports = { createKit };
