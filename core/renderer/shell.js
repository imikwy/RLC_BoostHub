"use strict";

const { h, clear, keepFocus } = require("./dom");
const { icon } = require("./icons");
const theme = require("./theme");

/**
 * The core's screen frame, the base for every menu:
 *
 *   header   identity (left) · sections (centre) · header items + avatar menu (right)
 *   tabs     the tabs of the current section, as pills
 *   host     where core and plugin pages are drawn (game screens show through when it is closed)
 *   hints    the button bar at the bottom: what each button does right now
 *
 * Sections and tabs come from the core and from plugins:
 *
 *   RLC.ui.addSection({ id: "team", title: { de: "Team", en: "Team" }, icon: "users", order: 20 })
 *   RLC.ui.addTab({ id: "my.stats", section: "team", title: "Stats", render(el, api) { ... } })      // a page
 *   RLC.ui.addTab({ id: "hub.squad", section: "team", title: "Kader", activate() {...}, isActive() {...} }) // a screen of the game
 *   RLC.ui.addTab({ id: "my.socials", section: "career", replaces: "hub.socials", render(el) { ... } })  // instead of one
 *
 * The side panel (hold △, or Tab): a panel on the right with tabs of its own, shown as icons and switched with L1/R1:
 *
 *   RLC.ui.addSideTab({ id: "my.friends", icon: "users", title: { de: "Freunde", en: "Friends" }, order: 10,
 *                       badge() { return 3 }, render(el, api) { ... } })
 *
 * api: { id, h, icon, t, refresh, close, open(tabId), onBack(fn), focus(el) }. onBack(fn) takes "back" first while
 * this tab is drawn (a conversation goes back to the list); fn returns true when it handled it.
 *
 * A tab with `replaces` (a tab id or a list) takes the place of those tabs while it is visible: they leave the tab
 * row (select() still reaches them), it sits where the first of them sat, shows their badge when it has none of its
 * own, and counts as the active tab while one of those game screens is on.
 *
 * The frame lives in shadow roots, so the game's CSS and ours never mix.
 */
class Shell {
  constructor({ i18n, logger, ingame }) {
    this.i18n = i18n;
    /** drawn inside Rocket League: no header, no tabs, no button bar (the "ingame" plugin has its own frame) */
    this.ingame = !!ingame;
    this.log = logger;
    this.sections = new Map();
    this.tabs = new Map();
    this.headerItems = new Map();
    this.avatarBadges = new Map(); // id -> { order, render() -> { text, tone, title } | null }
    this.homeCardDefs = new Map();
    this.menuItems = new Map();
    this.identity = null;
    this.chrome = false;
    this.page = null; // id of the open page tab
    this.cleanup = null;
    this.lastTabOf = new Map(); // section -> last tab used
    this.navSeq = 0; // counts every select: a plugin can tell whether the player went somewhere since
    this.listeners = new Set();
    this.hintList = [];
    this.mode = "keyboard";
    this.onHint = null;
    this.contextHints = new Map();
    /** things that want "back" first (a game dropdown, a start screen): fn(source) returns true when it handled it */
    this.backHandlers = new Set();
    /** the side panel: its tabs, the tab on screen, what that tab cleans up and takes "back" with */
    this.sideTabs = new Map();
    /** rows at the foot of the quick navigation (hold L2): id -> { order, render(el, api) } */
    this.quickFoots = new Map();
    this.sideTab = null;
    this.sideCleanup = null;
    this.sideBack = null;
  }

  /** @param {(source: string) => boolean} fn */
  onBack(fn) {
    this.backHandlers.add(fn);
    return () => this.backHandlers.delete(fn);
  }

  runBack(source) {
    for (const fn of this.backHandlers) if (safe(() => fn(source), false, this.log)) return true;
    return false;
  }

  mount() {
    const style = () => h("style", null, theme.css);

    // frame: below the game's dialogs (they use z-index 55-91), above its screens
    this.host = makeHost("rlc-core-root", 40);
    this.root = this.host.attachShadow({ mode: "open" });
    // typing in a field of a page (the settings search) stays in the field: the game's own key handlers on the
    // document see only the host, not the field, and would take Q, E or the arrows for their shortcuts
    for (const type of ["keydown", "keypress", "keyup"]) {
      this.root.addEventListener(type, (e) => {
        const el = typeof e.composedPath === "function" ? e.composedPath()[0] : null;
        if (el && el.tagName && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|range|button|submit|color)$/i.test(el.type)))) {
          if (e.key !== "Escape" && e.key !== "Tab") e.stopPropagation();
        }
      });
    }
    this.ident = h("div", { class: "rlc-ident-slot" });
    this.nav = h("nav", { class: "rlc-nav" });
    // L1 / R1 sit right beside the sections, L2 / R2 beside the tabs: the key is shown where it acts
    this.navPrev = h("button", { class: "rlc-bumper", tabindex: "-1", onclick: () => this.cycleSection(-1) });
    this.navNext = h("button", { class: "rlc-bumper", tabindex: "-1", onclick: () => this.cycleSection(1) });
    this.tabPrev = h("button", { class: "rlc-bumper", tabindex: "-1", onclick: () => this.cycleTab(-1) });
    this.tabNext = h("button", { class: "rlc-bumper", tabindex: "-1", onclick: () => this.cycleTab(1) });
    this.right = h("div", { class: "rlc-head-right" });
    // the two buttons with a second meaning when held: L2 (quick navigation, left) and △ (the side panel, right)
    this.holdNav = holdChip("nav", () => this.onHoldChip && this.onHoldChip("quick"));
    this.holdSocial = holdChip("social", () => this.onHoldChip && this.onHoldChip("social"));
    this.header = h("header", { class: "rlc-header" }, this.ident, this.holdNav.el, this.navPrev, this.nav, this.navNext, this.holdSocial.el, this.right);
    this.tabsBar = h("div", { class: "rlc-tabs" });
    this.tabsRow = h("div", { class: "rlc-tabs-row" }, this.tabPrev, this.tabsBar, this.tabNext);
    this.chromeEl = h("div", { class: "rlc-chrome hidden" }, this.header, this.tabsRow);
    this.pageEl = h("main", { class: "rlc-host hidden" });
    this.dropdown = h("div", { class: "rlc-dropdown hidden" });
    // quick navigation (hold L2): every tab of the career in one list
    this.quickList = h("div", { class: "rlc-quick-list" });
    this.quickKey = h("div", { class: "rlc-quick-key" });
    this.quickTitle = h("div", { class: "rlc-quick-title" });
    this.quickFoot = h("div", { class: "rlc-quick-foot" });
    this.quick = h(
      "div",
      { class: "rlc-quick hidden", onclick: (e) => e.target === this.quick && this.closeMenu() },
      h("aside", { class: "rlc-quick-panel" }, h("div", { class: "rlc-quick-head" }, this.quickTitle, this.quickKey), this.quickList, this.quickFoot)
    );
    // a list for <select> boxes: the controller picks with up/down and ✕ instead of changing the value with left/right
    this.picker = h("div", { class: "rlc-picker hidden", onclick: (e) => e.target === this.picker && this.closeMenu() });
    this.root.append(style(), this.chromeEl, this.pageEl, this.dropdown, this.quick, this.picker);

    // hud: above everything (the button bar must stay visible over the game's dialogs)
    this.hud = makeHost("rlc-core-hud", 2147483000);
    this.hudRoot = this.hud.attachShadow({ mode: "open" });
    this.hintsEl = h("div", { class: "rlc-hints" });
    this.toasts = h("div", { class: "rlc-toasts" });
    // the side panel has a layer of its own: over the game's own windows (z-index 55-91: Y, the office), below the
    // core's dialogs (96), so a dialog it opens (End co-op?) shows in front of it, and below the button bar
    this.sideHost = makeHost("rlc-core-side", 95);
    this.sideRoot = this.sideHost.attachShadow({ mode: "open" });
    this.sideTitle = h("div", { class: "rlc-side-title" });
    this.sideKey = h("div", { class: "rlc-side-key" });
    // the way out with the mouse: a conversation back to its list, then out of the panel (the same as ○ / Esc)
    this.sideOut = h("button", { class: "rlc-side-out rlc-no-focus", tabindex: "-1", onclick: () => this.leaveSide("mouse") });
    this.sideTabsEl = h("div", { class: "rlc-side-tabs" });
    this.sidePrev = h("button", { class: "rlc-bumper", tabindex: "-1", onclick: () => this.cycleSide(-1) });
    this.sideNext = h("button", { class: "rlc-bumper", tabindex: "-1", onclick: () => this.cycleSide(1) });
    this.sideBody = h("div", { class: "rlc-side-body" });
    this.sidePanel = h(
      "aside",
      { class: "rlc-side-panel" },
      h("div", { class: "rlc-side-head" }, this.sideTitle, h("div", { class: "rlc-side-end" }, this.sideOut, this.sideKey)),
      h("div", { class: "rlc-side-tabrow rlc-no-focus" }, this.sidePrev, this.sideTabsEl, this.sideNext),
      this.sideBody
    );
    this.side = h("div", { class: "rlc-side hidden", onclick: (e) => e.target === this.side && this.closeMenu() }, this.sidePanel);
    // the ring that fills while a button is held, when its button in the header is not on screen
    this.holdFloat = h("div", { class: "rlc-hold-float hidden" });
    this.sideRoot.append(style(), this.side);
    this.hudRoot.append(style(), this.hintsEl, this.toasts, this.holdFloat);

    document.addEventListener("pointerdown", (e) => {
      if (!this.dropdown.classList.contains("hidden") && !e.composedPath().includes(this.dropdown)) this.closeMenu();
      if (this.pickerOpen && !e.composedPath().includes(this.picker)) this.closeMenu();
    });
    this.update();
    return this;
  }

  // ---------------------------------------------------------------- registration

  addSection(def) {
    need(def, "id");
    this.sections.set(def.id, { order: 100, icon: "info", ...def });
    this.update();
    return () => {
      this.sections.delete(def.id);
      this.update();
    };
  }

  addTab(def) {
    need(def, "id");
    if (typeof def.render !== "function" && typeof def.activate !== "function") throw new Error(`tab "${def.id}" needs render() or activate()`);
    this.tabs.set(def.id, { order: 100, section: "settings", ...def });
    this.update();
    return () => {
      this.tabs.delete(def.id);
      if (this.page === def.id) this.closePage();
      this.update();
    };
  }

  /** older name: a page is a tab with render() */
  addPage(def) {
    return this.addTab(def);
  }

  /** @param {() => Node} render */
  setIdentity(render) {
    this.identity = render;
    this.update();
  }

  /**
   * A badge on the avatar at the top right ("LIVE" while you stream): { id, order, render() } where render gives
   * { text, tone: "live"|"info", title } or null. The first one with something to show (by order) is drawn.
   */
  addAvatarBadge(def) {
    need(def, "id");
    this.avatarBadges.set(def.id, { order: 100, ...def });
    this.update();
    return () => {
      this.avatarBadges.delete(def.id);
      this.update();
    };
  }

  addHeaderItem(def) {
    need(def, "id");
    this.headerItems.set(def.id, { order: 100, ...def });
    this.update();
    return () => {
      this.headerItems.delete(def.id);
      this.update();
    };
  }

  /** a card on the career home, drawn by the home screen: { id, order, title, icon, visible(), render(el) } */
  addHomeCard(def) {
    need(def, "id");
    if (typeof def.render !== "function") throw new Error('"render" is required');
    this.homeCardDefs.set(def.id, { order: 100, ...def });
    this.refreshHome();
    return () => {
      this.homeCardDefs.delete(def.id);
      this.refreshHome();
    };
  }

  /** the home cards to show now, in order */
  homeCards() {
    return [...this.homeCardDefs.values()].filter((c) => !c.visible || safe(() => c.visible(), false, this.log)).sort(byOrder);
  }

  refreshHome() {
    if (this.page && /home/.test(this.page)) this.refresh();
  }

  /** entries of the menu behind the avatar: { id, title, icon, order, danger, run } */
  addMenuItem(def) {
    need(def, "id");
    this.menuItems.set(def.id, { order: 100, ...def });
    return () => this.menuItems.delete(def.id);
  }

  /** show the in-game frame (header and tabs) */
  setChrome(on) {
    if (this.chrome === !!on) return;
    this.chrome = !!on;
    this.update();
  }

  addStyle(css) {
    const el = h("style", null, css);
    this.root.appendChild(el);
    // the side panel has its own layer: plugin styles reach it too
    const side = this.sideRoot ? h("style", null, css) : null;
    if (side) this.sideRoot.insertBefore(side, this.side || null);
    return () => {
      el.remove();
      if (side) side.remove();
    };
  }

  // ---------------------------------------------------------------- quick navigation: rows at its foot

  /**
   * A row at the foot of the quick navigation (hold L2), e.g. a music switch: { id, order, render(el, api) }.
   * api: { h, icon, t, refresh, close }; refresh draws the rows again. Returns a function that takes it away.
   */
  /** a small live sign on the Navigation chip: { kind: "music", title } (three moving bars, the title as its tip) or null */
  setNavNote(note) {
    const next = note && note.kind ? { kind: String(note.kind), title: note.title ? String(note.title) : "" } : null;
    if (JSON.stringify(next) === JSON.stringify(this.navNote || null)) return;
    this.navNote = next;
    this.update();
  }

  addQuickFoot(def) {
    need(def, "id");
    if (typeof def.render !== "function") throw new Error('"render" is required');
    this.quickFoots.set(def.id, { order: 100, ...def });
    if (this.quickOpen) this.drawQuickFoot();
    return () => {
      this.quickFoots.delete(def.id);
      if (this.quickOpen) this.drawQuickFoot();
    };
  }

  drawQuickFoot() {
    // a redraw keeps the controller's focus on the same row
    const was = this.quickFoot.querySelector(".gp-focus, :focus");
    const key = was && was.getAttribute("data-focus-key");
    clear(this.quickFoot);
    const api = { h, icon, t: this.t, refresh: () => this.drawQuickFoot(), close: () => this.closeMenu() };
    for (const def of [...this.quickFoots.values()].sort((a, b) => a.order - b.order)) {
      const el = h("div", { class: "rlc-quick-foot-row", "data-quick-foot": def.id });
      safe(() => def.render(el, api), null);
      if (el.childNodes.length) this.quickFoot.append(el);
    }
    this.quickFoot.classList.toggle("hidden", !this.quickFoot.childNodes.length);
    const again = key && [...this.quickFoot.querySelectorAll("[data-focus-key]")].find((x) => x.getAttribute("data-focus-key") === key);
    if (again && this.onSideFocus) safe(() => this.onSideFocus(again), null);
  }

  // ---------------------------------------------------------------- side panel (hold △)

  /** a tab of the side panel: { id, icon (or glyph: one or two letters), title, order, badge(), visible(), render(el, api) } */
  addSideTab(def) {
    need(def, "id");
    if (typeof def.render !== "function") throw new Error('"render" is required');
    this.sideTabs.set(def.id, { order: 100, icon: "info", ...def });
    this.update();
    if (this.sideOpen && this.sideTab === def.id) this.drawSide();
    return () => {
      this.sideTabs.delete(def.id);
      if (this.sideTab === def.id) this.sideTab = null;
      if (this.sideOpen) {
        if (this.visibleSideTabs().length) this.drawSide();
        else this.closeMenu();
      }
      this.update();
    };
  }

  visibleSideTabs() {
    return [...this.sideTabs.values()].filter((t) => safe(() => (t.visible ? t.visible() : true), false)).sort(byOrder);
  }

  /** a side tab's badge now (number, "dot" or 0) */
  sideBadge(/** @type {any} */ tab) {
    const b = tab && tab.badge ? safe(() => tab.badge(), 0) : 0;
    return b === "dot" || (typeof b === "number" && b > 0) ? b : 0;
  }

  /** all side tabs together: for the △ button in the header */
  sideBadgeTotal() {
    let n = 0;
    let dot = false;
    for (const t of this.visibleSideTabs()) {
      const b = this.sideBadge(t);
      if (b === "dot") dot = true;
      else n += b;
    }
    return n || (dot ? "dot" : 0);
  }

  /** can the side panel open now? (a career is loaded and a plugin gave it tabs) */
  get sideAvailable() {
    return !!this.chrome && this.visibleSideTabs().length > 0;
  }

  get sideOpen() {
    return !!this.side && !this.side.classList.contains("hidden");
  }

  /** open the side panel (on a tab, else the last one, else the first); returns the element to select first */
  openSide(tabId) {
    const tabs = this.visibleSideTabs();
    if (!tabs.length || !this.chrome) return null;
    this.dropdown.classList.add("hidden");
    this.quick.classList.add("hidden");
    const id = tabId && tabs.some((t) => t.id === tabId) ? tabId : tabs.some((t) => t.id === this.sideTab) ? this.sideTab : tabs[0].id;
    const fresh = !this.sideOpen;
    this.side.classList.remove("hidden");
    if (fresh) {
      // the slide-in plays once per opening, not on every redraw
      this.sidePanel.classList.remove("in");
      void this.sidePanel.offsetWidth;
      this.sidePanel.classList.add("in");
    }
    this.showSide(id);
    this.emitChange();
    return this.sideFirst();
  }

  /** the element to select on a tab: its data-focus-default, else the first button of the body */
  sideFirst() {
    return this.sideBody.querySelector("[data-focus-default]") || this.sideBody.querySelector("button:not([disabled]), [tabindex]:not([tabindex='-1'])") || this.sideTabsEl.querySelector(".active");
  }

  showSide(id) {
    const changed = this.sideTab !== id;
    this.sideTab = id;
    this.drawSide(!changed);
  }

  /** draw the open side tab again (data changed): the selection stays where it was */
  refreshSide() {
    if (this.sideOpen) this.drawSide(true);
  }

  drawSide(keep) {
    const tab = this.sideTabs.get(this.sideTab);
    if (!tab) return;
    const t = this.t;
    clear(this.sideTitle);
    this.sideTitle.append(h("b", null, t(typeof tab.title === "function" ? tab.title() : tab.title)));
    const sub = typeof tab.subtitle === "function" ? safe(() => tab.subtitle(), null) : tab.subtitle;
    if (sub) this.sideTitle.append(h("span", null, t(sub)));
    clear(this.sideKey);
    this.sideKey.append(...keys(this.mode, "aux2"));
    clear(this.sideTabsEl);
    const tabs = this.visibleSideTabs();
    for (const x of tabs) {
      const title = t(typeof x.title === "function" ? x.title() : x.title);
      this.sideTabsEl.append(
        h(
          "button",
          { class: ["rlc-side-tab", x.id === tab.id && "active"], tabindex: "-1", "aria-label": title, title, onclick: () => (x.id === this.sideTab && this.sideBackStep("mouse")) || this.showSide(x.id) },
          x.glyph ? h("span", { class: "rlc-side-glyph" }, String(x.glyph).slice(0, 2)) : icon(x.icon, 22),
          badgeEl(this.sideBadge(x)),
          h("span", { class: "rlc-side-tab-tip", "aria-hidden": "true" }, title)
        )
      );
    }
    this.sideTabsEl.classList.toggle("few", tabs.length <= 4); // room for their names
    const many = tabs.length > 1;
    this.sidePrev.classList.toggle("hidden", !many);
    this.sideNext.classList.toggle("hidden", !many);
    clear(this.sidePrev);
    this.sidePrev.append(keys(this.mode, "sections")[0]);
    clear(this.sideNext);
    this.sideNext.append(keys(this.mode, "sections")[1]);
    const draw = () => {
      if (this.sideCleanup) safe(() => this.sideCleanup(), null);
      this.sideCleanup = null;
      this.sideBack = null;
      clear(this.sideBody);
      const body = h("div", { class: "rlc-side-page", "data-side": tab.id });
      this.sideBody.append(body);
      try {
        const out = tab.render(body, this.sideApi(tab.id));
        if (typeof out === "function") this.sideCleanup = out;
      } catch (e) {
        this.log.error(`side tab "${tab.id}" failed:`, e);
        body.append(h("div", { class: "rlc-problem" }, this.t("core.error", { msg: e.message })));
      }
    };
    const scroll = keep ? this.sideBody.scrollTop : 0;
    if (keep) keepFocus(this.sideBody, draw);
    else draw();
    this.sideBody.scrollTop = scroll;
    this.drawSideOut();
    this.sideBadgeSig = this.sideSignature();
    // the selected control went away with the redraw (a message was sent): the tab's first one instead
    if (this.onSideDrawn) safe(() => this.onSideDrawn(), null, this.log);
    this.emitChange();
  }

  sideApi(id) {
    return {
      id,
      h,
      icon,
      t: this.i18n.t,
      refresh: () => this.sideTab === id && this.refreshSide(),
      close: () => this.closeMenu(),
      open: (tabId) => {
        const first = this.openSide(tabId);
        if (first && this.onSideFocus) this.onSideFocus(first);
      },
      onBack: (fn) => {
        if (this.sideTab === id) this.sideBack = fn;
      },
      focus: (el) => el && this.onSideFocus && this.onSideFocus(el),
      toast: (m, k) => this.toast(m, k),
    };
  }

  /** L1/R1 while the side panel is open */
  cycleSide(step) {
    const tabs = this.visibleSideTabs();
    if (tabs.length < 2) return null;
    const i = tabs.findIndex((x) => x.id === this.sideTab);
    this.showSide(tabs[(i + step + tabs.length) % tabs.length].id);
    this.emitChange();
    return this.sideFirst();
  }

  /** "back" inside the side panel: the tab's own back first (a conversation to its list) */
  sideBackStep(source) {
    if (!this.sideOpen || !this.sideBack) return false;
    return !!safe(() => this.sideBack(source), false, this.log);
  }

  /** one step out of the side panel: the tab's own back, else the panel closes */
  leaveSide(source) {
    return this.sideBackStep(source) || this.closeMenu();
  }

  /** the button at the top of the side panel says where it leads: "Back" in a conversation, else "Close" */
  drawSideOut() {
    clear(this.sideOut);
    this.sideOut.append(icon(this.sideBack ? "back" : "close", 16), ...keys(this.mode, "back"), h("span", null, this.t(this.sideBack ? "hint.back" : "hint.close")));
  }

  closeSide() {
    if (!this.sideOpen) return false;
    this.side.classList.add("hidden");
    if (this.sideCleanup) safe(() => this.sideCleanup(), null);
    this.sideCleanup = null;
    this.sideBack = null;
    clear(this.sideBody);
    return true;
  }

  sideSignature() {
    return this.visibleSideTabs()
      .map((x) => x.id + ":" + this.sideBadge(x))
      .join("|");
  }

  // ---------------------------------------------------------------- the ring of a held button

  /** a held button (input "hold" events): the ring around its key fills, in the header or near the panel's edge */
  showHold(e) {
    if (!e || !this.holdNav) return;
    const chip = e.action === "prevTab" ? this.holdNav : e.action === "aux2" ? this.holdSocial : null;
    if (!chip) return;
    const inHeader = !this.chromeEl.classList.contains("hidden") && !chip.el.classList.contains("hidden") && chip.el.getClientRects().length > 0;
    const target = inHeader ? chip.el : this.holdFloat;
    if (e.phase === "start") {
      if (!inHeader) {
        clear(this.holdFloat);
        const k = h("span", { class: "rlc-hold-key" }, ringSvg(), ...keys(this.mode, e.action === "prevTab" ? "tabs" : "aux2").slice(0, 1));
        this.holdFloat.append(k);
        this.holdFloat.classList.toggle("left", e.action === "prevTab");
        this.holdFloat.classList.remove("hidden");
      }
      target.style.setProperty("--hold-ms", `${e.ms}ms`);
      target.classList.remove("fired", "charging");
      void target.offsetWidth;
      target.classList.add("charging");
      return;
    }
    for (const el of [chip.el, this.holdFloat]) el.classList.remove("charging");
    if (e.phase === "fire") {
      target.classList.add("fired");
      setTimeout(() => target.classList.remove("fired"), 260);
    }
    if (!inHeader || e.phase !== "start") setTimeout(() => !this.holdFloat.classList.contains("charging") && this.holdFloat.classList.add("hidden"), e.phase === "fire" ? 260 : 120);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ---------------------------------------------------------------- state

  visibleSections() {
    return [...this.sections.values()]
      .filter((s) => safe(() => (s.visible ? s.visible() : true), false) && this.tabsOf(s.id).length > 0)
      .sort(byOrder);
  }

  /** the sections in the bar (and for L1/R1 and the quick list): a section with `nav: false` (Settings) is reached
   *  another way, through the avatar menu, and shows its tabs only once one of them is open */
  navSections() {
    return this.visibleSections().filter((s) => s.nav !== false);
  }

  tabsOf(sectionId) {
    const all = [...this.tabs.values()].filter((t) => t.section === sectionId && safe(() => (t.visible ? t.visible() : true), false));
    const gone = new Set(all.flatMap((t) => replacedIds(t)));
    // a replacing tab sits where the first tab it replaces sat
    const orderOf = (t) => {
      const first = replacedIds(t).map((id) => this.tabs.get(id)).find(Boolean);
      return first ? first.order : t.order;
    };
    return all
      .filter((t) => !gone.has(t.id))
      .sort((a, b) => orderOf(a) - orderOf(b) || String(a.id).localeCompare(String(b.id)));
  }

  /** the visible tab that replaces this one, or null */
  replacerOf(/** @type {string} */ id) {
    for (const t of this.tabs.values()) {
      if (replacedIds(t).includes(id) && safe(() => (t.visible ? t.visible() : true), false)) return t;
    }
    return null;
  }

  /** the tab on screen: the open page, else the game screen that says it is active */
  activeTab() {
    if (this.page && this.tabs.has(this.page)) return this.tabs.get(this.page);
    for (const s of this.visibleSections()) {
      for (const t of this.tabsOf(s.id)) if (!t.render && safe(() => t.isActive && t.isActive(), false)) return t;
    }
    // a game screen whose tab another one replaces: that one is active
    for (const t of this.tabs.values()) {
      if (t.render || !safe(() => t.isActive && t.isActive(), false)) continue;
      const r = this.replacerOf(t.id);
      if (r) return r;
    }
    return null;
  }

  get isOpen() {
    return !!this.page;
  }

  // ---------------------------------------------------------------- navigation

  select(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    this.closeMenu();
    this.navSeq++;
    // a tab with remember: false (a screen reached from the section, e.g. Team → Training) is not what the section
    // opens next time: Q/E and the top bar bring the section's own first screen
    if (tab.remember !== false) this.lastTabOf.set(tab.section, tab.id);
    if (tab.render) {
      if (typeof tab.activate === "function") safe(() => tab.activate(), null);
      this.showPage(tab.id);
    } else {
      this.closePage(true);
      safe(() => tab.activate(), null, this.log);
    }
    this.update();
  }

  selectSection(id) {
    const tabs = this.tabsOf(id);
    if (!tabs.length) return;
    const last = this.lastTabOf.get(id);
    this.select(tabs.some((t) => t.id === last) ? last : tabs[0].id);
  }

  /** L1/R1 */
  cycleSection(step) {
    const list = this.navSections();
    if (!list.length) return;
    const cur = this.activeTab();
    const i = cur ? list.findIndex((s) => s.id === cur.section) : -1;
    const next = list[(i + step + list.length) % list.length];
    this.selectSection(next.id);
  }

  /** L2/R2 */
  cycleTab(step) {
    const cur = this.activeTab();
    if (!cur) return;
    const list = this.tabsOf(cur.section);
    if (list.length < 2) return;
    const i = list.findIndex((t) => t.id === cur.id);
    this.select(list[(i + step + list.length) % list.length].id);
  }

  /** open a page (by tab id), or the settings */
  open(tabId) {
    const id = tabId && this.tabs.has(tabId) ? tabId : "core.settings";
    this.select(id);
  }

  toggle(tabId) {
    if (this.page) this.closePage();
    else this.open(tabId);
  }

  close() {
    this.closePage();
  }

  showPage(id, keepScroll) {
    const tab = this.tabs.get(id);
    if (!tab) return;
    const scroll = keepScroll ? this.pageEl.scrollTop : 0;
    const same = this.page === id;
    this.page = id;
    this.pageEl.classList.remove("hidden");
    this.pageEl.classList.toggle("full", !!tab.full);
    const draw = () => {
      this.runCleanup();
      clear(this.pageEl);
      const body = h("div", { class: "rlc-page" });
      if (tab.full) {
        this.pageEl.append(body);
      } else {
        const title = tab.pageTitle || tab.title;
        // the section's picture behind the title (core/assets/sections), when there is one
        const banner = this.bannerFor ? this.bannerFor(tab) : "";
        // the head of every page, after the Ranked page (DESIGN.md §5): the area as a gold kicker, the title, one
        // line under it; a switch in the middle and one secondary button on the right come from the page (api.head)
        const section = this.sections.get(tab.section);
        const kicker = tab.kicker === false ? null : tab.kicker || (section && section.id !== "home" ? section.title : null);
        const head = {
          kicker: h("div", { class: "rlc-page-kicker" }, kicker ? this.t(kicker) : ""),
          title: h("h1", { class: "rlc-page-title" }, this.t(title)),
          sub: h("p", { class: "rlc-page-sub" }, tab.subtitle ? this.t(tab.subtitle) : ""),
          center: h("div", { class: "rlc-page-head-c" }),
          right: h("div", { class: "rlc-page-head-r" }),
        };
        this.head = head;
        this.pageEl.append(
          h(
            "div",
            { class: ["rlc-page", banner ? "has-banner" : ""] },
            banner ? h("div", { class: "rlc-page-banner", "aria-hidden": "true", style: { backgroundImage: `url("${banner}")` } }) : null,
            h("div", { class: "rlc-page-head" }, h("div", { class: "rlc-page-head-t" }, head.kicker, head.title, head.sub), head.center, head.right)
          )
        );
        this.pageEl.firstChild.append(body);
      }
      // another page stands in for this one (the menu inside Rocket League): the hub's own is not drawn under it
      if (this.standIn && this.standIn(id)) return;
      try {
        const out = tab.render(body, this.pageApi(id));
        if (typeof out === "function") this.cleanup = out;
      } catch (e) {
        this.log.error(`page "${id}" failed:`, e);
        body.append(h("div", { class: "rlc-problem" }, this.t("core.error", { msg: e.message })));
      }
    };
    if (same && keepScroll) keepFocus(this.pageEl, draw);
    else draw();
    this.pageEl.scrollTop = scroll;
    this.emitChange();
  }

  /** @param {boolean} [silent] do not redraw the frame */
  closePage(silent) {
    if (!this.page) return;
    this.page = null;
    this.runCleanup();
    clear(this.pageEl);
    this.pageEl.classList.add("hidden");
    if (!silent) this.update();
  }

  /** draw the open page again (data changed) */
  refresh() {
    if (this.page) this.showPage(this.page, true);
  }

  runCleanup() {
    if (this.cleanup) {
      safe(() => this.cleanup(), null);
      this.cleanup = null;
    }
  }

  // ---------------------------------------------------------------- drawing

  /** re-sync with the game and redraw the frame */
  update() {
    if (!this.root) return;
    // an open page that belongs to a game screen closes when the game moved elsewhere
    if (this.page) {
      const t = this.tabs.get(this.page);
      if (!t || safe(() => (t.isActive ? !t.isActive() : false), false) || safe(() => (t.visible ? !t.visible() : false), false)) this.closePage(true);
    }
    // a full-screen game window (training) keeps the header, the others cover it
    const showChrome = (this.chrome || !!this.page) && (!this.overlay || !!this.overlayChrome);
    this.chromeEl.classList.toggle("hidden", !showChrome);
    // over a full-screen game window only the player, date, money and avatar stay: no sections to pick
    this.chromeEl.classList.toggle("rlc-chrome-min", !!(this.overlay && this.overlayChrome));
    const active = this.activeTab();
    // a game window on top (match preview, table...): no tabs until it is closed with "back"
    const tabs = active && !this.overlay ? this.tabsOf(active.section) : [];
    this.tabsRow.classList.toggle("hidden", tabs.length < 2);
    this.pageEl.classList.toggle("no-tabs", tabs.length < 2);
    keepFocus(this.chromeEl, () => this.drawChrome(active, tabs));
    const many = this.navSections().length > 1;
    this.navPrev.classList.toggle("hidden", !many);
    this.navNext.classList.toggle("hidden", !many);
    const glyph = (el, action, i) => {
      clear(el);
      el.append(keys(this.mode, action)[i]);
    };
    glyph(this.navPrev, "sections", 0);
    glyph(this.navNext, "sections", 1);
    glyph(this.tabPrev, "tabs", 0);
    glyph(this.tabNext, "tabs", 1);
    // the held buttons: L2 when there are sections to jump to, △ when a plugin gave the side panel tabs
    const navOn = this.chrome && this.navSections().length > 0;
    const sideOn = this.sideAvailable;
    this.holdNav.draw(this.mode, navOn, { key: keys(this.mode, "tabs")[0], label: this.t("hold.nav"), cap: this.t("hold.hold"), tip: this.t("hold.navTip"), icon: "menu", note: this.navNote });
    this.holdSocial.draw(this.mode, sideOn, {
      key: keys(this.mode, "aux2")[0],
      label: this.t("hold.social"),
      cap: this.t(this.mode === "keyboard" ? "hold.press" : "hold.hold"),
      tip: this.t("hold.socialTip"),
      icon: "chat",
      badge: sideOn ? this.sideBadgeTotal() : 0,
    });
    if (!sideOn && this.sideOpen) this.closeMenu();

    // the page below keeps its place while a game window covers it (no jump when the window closes);
    // the window itself uses the whole height, the header is hidden then
    const frame = this.chrome || !!this.page;
    const allTabs = active ? this.tabsOf(active.section) : [];
    const pageTop = frame ? (allTabs.length < 2 ? 84 : 84 + 66) : 0;
    const winTop = showChrome ? (tabs.length < 2 ? 84 : 84 + 66) : 0;
    const de = document.documentElement;
    de.style.setProperty("--rlc-ui-top", (this.ingame ? INGAME_TOP : pageTop) + "px");
    de.style.setProperty("--rlc-win-top", (this.ingame ? INGAME_TOP : winTop) + "px");
    de.style.setProperty("--rlc-ui-bottom", this.ingame ? "72px" : "50px");
    de.classList.add("rlc-hints-on");
    de.classList.toggle("rlc-chrome-on", frame);
    de.classList.toggle("rlc-frame-shown", showChrome);
    de.classList.toggle("rlc-page-open", !!this.page);
    de.classList.toggle("rlc-overlay", !!this.overlay);
    this.emitChange();
  }

  /** a game window covers the page: hide the tabs (true) or bring them back (false) */
  setOverlay(on, chrome) {
    on = !!on;
    chrome = on && !!chrome;
    if (on === !!this.overlay && chrome === !!this.overlayChrome) return;
    const was = !!this.overlay;
    this.overlayChrome = chrome;
    this.overlay = on;
    const root = document.getElementById("rlc-core-root");
    if (root) root.classList.toggle("rlc-over", on);
    if (on) this.closeMenu();
    // a game window closed over a game screen that a page replaces (out of Y, back to Socials): that page again,
    // not the game's old screen below it
    if (was && !on && !this.page) {
      const r = this.replacingScreen();
      if (r) {
        this.select(r.id);
        return;
      }
    }
    this.update();
  }

  /** the page that replaces the game screen on now (a page of its own, visible), or null */
  replacingScreen() {
    for (const t of this.tabs.values()) {
      if (t.render || !safe(() => t.isActive && t.isActive(), false)) continue;
      const r = this.replacerOf(t.id);
      if (r && r.render) return r;
    }
    return null;
  }

  drawChrome(active, tabs) {
    const t = this.t;
    clear(this.ident);
    if (this.identity) {
      const node = safe(() => this.identity(), null, this.log);
      if (node) this.ident.append(node);
    }
    if (!this.ident.firstChild) this.ident.append(h("div", { class: "rlc-brand" }, "RL ", h("b", null, "Career")));

    clear(this.nav);
    // icons only; the section you are in also shows its name (the others name themselves in a tip on hover/focus)
    for (const s of this.navSections()) {
      const title = t(s.title);
      this.nav.append(
        h(
          "button",
          { class: ["rlc-nav-item", active && active.section === s.id && "active"], "data-focus-key": "sec/" + s.id, "aria-label": title, onclick: () => {
              if (this.overlay && this.onLeaveOverlay) safe(() => this.onLeaveOverlay(), null);
              this.selectSection(s.id);
            },
          },
          icon(s.icon, 22),
          h("span", { class: "rlc-nav-label" }, title),
          badgeEl(this.sectionBadge(s.id)),
          h("span", { class: "rlc-nav-tip", "aria-hidden": "true" }, title)
        )
      );
    }

    clear(this.right);
    const items = [...this.headerItems.values()].sort(byOrder);
    items.forEach((it, i) => {
      const node = safe(() => it.render(), null, this.log);
      if (!node) return;
      if (i > 0 && it.separator) this.right.append(h("div", { class: "rlc-head-sep" }));
      this.right.append(node);
    });
    if (this.menuItems.size) {
      const av = this.avatarUrl ? safe(() => this.avatarUrl(), null) : null;
      let badge = null;
      for (const b of [...this.avatarBadges.values()].sort(byOrder)) {
        const r = safe(() => b.render(), null, this.log);
        if (r && r.text) {
          badge = r;
          break;
        }
      }
      const tone = badge && /^[a-z]+$/.test(String(badge.tone || "")) ? badge.tone : "info";
      this.right.append(
        h(
          "button",
          {
            class: ["rlc-avatar", badge && "badged", badge && "tone-" + tone],
            "data-focus-key": "avatar",
            title: badge && badge.title ? `${badge.title} · ${t("core.menu")}` : t("core.menu"),
            style: av ? { backgroundImage: `url("${av}")` } : null,
            onclick: (e) => {
              e.stopPropagation();
              this.toggleMenu();
            },
          },
          av ? null : icon("user", 22),
          badge ? h("span", { class: "rlc-avatar-badge" }, String(badge.text).slice(0, 8)) : null
        )
      );
    }

    clear(this.tabsBar);
    for (const tab of tabs) {
      const badge = tab.badge ? safe(() => tab.badge(), 0) : 0;
      this.tabsBar.append(
        h(
          "button",
          { class: ["rlc-tab", active && active.id === tab.id && "active"], "data-focus-key": "tab/" + tab.id, onclick: () => this.select(tab.id) },
          t(tab.title),
          badgeEl(badge)
        )
      );
    }
    this.badgeSig = this.badgeSignature();
  }

  /** a tab's badge now: a number, "dot" (something new without a count) or 0 */
  tabBadge(/** @type {any} */ tab) {
    let b = tab && tab.badge ? safe(() => tab.badge(), 0) : 0;
    // a replacing tab without a badge of its own shows the badge of what it replaces
    if (!b && tab && !tab.badge) {
      for (const id of replacedIds(tab)) {
        const old = this.tabs.get(id);
        const x = old && old.badge ? safe(() => old.badge(), 0) : 0;
        if (x) {
          b = x;
          break;
        }
      }
    }
    return b === "dot" || (typeof b === "number" && b > 0) ? b : 0;
  }

  /** a section's badge: the sum of its tabs, or a dot when one only has a dot */
  sectionBadge(/** @type {string} */ id) {
    let n = 0;
    let dot = false;
    for (const tab of this.tabsOf(id)) {
      const b = this.tabBadge(tab);
      if (b === "dot") dot = true;
      else n += b;
    }
    return n || (dot ? "dot" : 0);
  }

  badgeSignature() {
    return this.visibleSections()
      .map((s) => s.id + ":" + this.tabsOf(s.id).map((t) => this.tabBadge(t)).join(","))
      .join("|") + "#" + this.sideBadgeTotal();
  }

  /** badges change without the page changing (a new mail, a mention): redraw the header when they do */
  watchBadges() {
    if (this.badgeTimer) return;
    this.badgeTimer = setInterval(() => {
      if (!this.root) return;
      if (this.sideOpen) {
        const ss = safe(() => this.sideSignature(), "", this.log);
        if (ss !== this.sideBadgeSig) this.drawSide(true);
      }
      if (this.chromeEl.classList.contains("hidden")) return;
      const sig = safe(() => this.badgeSignature(), "", this.log);
      if (sig !== this.badgeSig) this.update();
    }, 1500);
  }

  // ---------------------------------------------------------------- avatar menu

  toggleMenu() {
    if (this.dropdown.classList.contains("hidden")) this.openMenu();
    else this.closeMenu();
  }

  openMenu() {
    this.closeSide();
    clear(this.dropdown);
    let lastDanger = false;
    for (const it of [...this.menuItems.values()].sort(byOrder)) {
      if (safe(() => (it.visible ? !it.visible() : false), false)) continue;
      if (it.danger && !lastDanger && this.dropdown.firstChild) this.dropdown.append(h("div", { class: "rlc-dd-sep" }));
      lastDanger = !!it.danger;
      this.dropdown.append(
        h(
          "button",
          {
            class: ["rlc-dd-item", it.danger && "danger"],
            onclick: () => {
              this.closeMenu();
              safe(() => it.run(), null, this.log);
            },
          },
          icon(it.icon || "chevron", 18),
          this.t(it.title)
        )
      );
    }
    this.dropdown.classList.remove("hidden");
    const first = this.dropdown.querySelector("button");
    if (first) first.focus();
    this.emitChange();
  }

  closeMenu() {
    if (this.dropdown.classList.contains("hidden") && this.quick.classList.contains("hidden") && !this.pickerOpen && !this.sideOpen) return false;
    this.closeSide();
    this.dropdown.classList.add("hidden");
    this.quick.classList.add("hidden");
    const sel = this.pickerOpen ? this.pickerFor : null;
    this.picker.classList.add("hidden");
    this.pickerFor = null;
    this.emitChange();
    if (sel && sel.isConnected && this.onPickerClosed) safe(() => this.onPickerClosed(sel), null);
    return true;
  }

  get menuOpen() {
    return !this.dropdown.classList.contains("hidden") || this.quickOpen || this.pickerOpen || this.sideOpen;
  }

  get pickerOpen() {
    return !this.picker.classList.contains("hidden");
  }

  /**
   * A <select> of the game or a page, as a list: up/down picks, ✕ takes it, ○ closes.
   * Returns the button to select first.
   * @param {HTMLSelectElement} select
   */
  openPicker(select) {
    if (!select || !select.options || !select.options.length) return null;
    this.closeSide();
    this.dropdown.classList.add("hidden");
    this.quick.classList.add("hidden");
    clear(this.picker);
    const r = select.getBoundingClientRect();
    const list = h("div", { class: "rlc-picker-list" });
    let current = null;
    [...select.options].forEach((o, i) => {
      if (o.hidden) return;
      const on = i === select.selectedIndex;
      const b = h(
        "button",
        {
          class: ["rlc-picker-item", on && "active"],
          disabled: o.disabled || null,
          "data-focus-key": "pick/" + i,
          onclick: () => {
            if (select.selectedIndex !== i) {
              select.selectedIndex = i;
              select.dispatchEvent(new Event("input", { bubbles: true }));
              select.dispatchEvent(new Event("change", { bubbles: true }));
            }
            this.closeMenu();
          },
        },
        h("span", null, o.textContent.trim()),
        on ? icon("check", 16) : null
      );
      if (on) current = b;
      list.append(b);
    });
    // below the box when there is room, else above; never off screen
    const width = Math.max(220, Math.round(r.width));
    const room = window.innerHeight - r.bottom - 70;
    // wider than the field: a field on the right side opens its list to the left, so it ends with the field
    const x = width > r.width && r.left > window.innerWidth / 2 ? r.right - width : r.left;
    const style = { left: Math.max(12, Math.min(window.innerWidth - width - 12, Math.round(x))) + "px", width: width + "px" };
    if (room > 240 || room > r.top - 20) {
      style.top = Math.round(r.bottom + 6) + "px";
      style.maxHeight = Math.max(160, room) + "px";
    } else {
      style.bottom = Math.round(window.innerHeight - r.top + 6) + "px";
      style.maxHeight = Math.max(160, r.top - 20) + "px";
    }
    Object.assign(list.style, style);
    this.picker.append(list);
    this.pickerFor = select;
    this.picker.classList.remove("hidden");
    this.emitChange();
    const first = current || list.querySelector("button:not([disabled])");
    if (first) first.scrollIntoView({ block: "nearest" });
    return first;
  }

  get quickOpen() {
    return !this.quick.classList.contains("hidden");
  }

  /** the element that holds the open menu */
  get menuEl() {
    if (this.pickerOpen) return this.picker;
    if (this.sideOpen) return this.sidePanel;
    return this.quickOpen ? this.quick : this.dropdown;
  }

  // ---------------------------------------------------------------- quick navigation (hold L2)

  /** true when it opened (only with sections to go to, i.e. in a career) */
  openQuick() {
    const inBar = this.navSections();
    if (!inBar.length || !this.chrome) return false;
    // every place of the menu, the ones that stay out of the bar too (Settings, behind the avatar): one list to
    // reach anything with the controller
    const sections = [...inBar, ...this.visibleSections().filter((s) => !inBar.includes(s))];
    this.dropdown.classList.add("hidden");
    this.closeSide();
    const t = this.t;
    const cur = this.activeTab();
    clear(this.quickTitle);
    this.quickTitle.append(h("b", null, t("quick.title")), h("span", null, t("quick.sub")));
    clear(this.quickKey);
    this.quickKey.append(...keys(this.mode, "tabs").slice(0, 1));
    clear(this.quickList);
    let focusEl = null;
    for (const s of sections) {
      const tabs = this.tabsOf(s.id);
      this.quickList.append(h("div", { class: "rlc-quick-sec" }, icon(s.icon, 16), t(s.title)));
      for (const tab of tabs) {
        const badge = this.tabBadge(tab);
        const on = cur && cur.id === tab.id;
        const b = h(
          "button",
          {
            class: ["rlc-quick-item", on && "active"],
            "data-focus-key": "quick/" + tab.id,
            onclick: () => {
              this.closeMenu();
              if (this.overlay && this.onLeaveOverlay) safe(() => this.onLeaveOverlay(), null);
              this.select(tab.id);
            },
          },
          h("span", { class: "name" }, t(tabs.length > 1 ? tab.title : s.title)),
          badgeEl(badge)
        );
        if (on) focusEl = b;
        this.quickList.append(b);
      }
    }
    this.drawQuickFoot();
    this.quick.classList.remove("hidden");
    this.emitChange();
    return focusEl || this.quickList.querySelector("button");
  }

  // ---------------------------------------------------------------- hints

  /** @param {{ action: string, label: any }[]} list */
  setHints(list, left) {
    this.hintList = list;
    this.hintLeft = left;
    this.drawHints();
  }

  /**
   * Hints that depend on what is on screen, for example "□ Load" on the game's save list.
   * @param {string} source who owns the list (replaces that source's earlier list)
   * @param {{ action: "aux"|"aux2", label: any, key?: string, run: Function }[]} list
   */
  setContextHints(source, list) {
    if (list && list.length) this.contextHints.set(source, list);
    else this.contextHints.delete(source);
    this.drawHints();
  }

  /** runs a context hint bound to aux/aux2; true when one did */
  runContextHint(action, space) {
    for (const list of this.contextHints.values()) {
      // Space means "aux" on the keyboard, but not what the hub's own window offers with another key ("V  To the match")
      const hint = list.find((x) => x.action === action && !(space && x.key && !this.ingame));
      if (hint) {
        safe(() => hint.run(), null);
        return true;
      }
    }
    return false;
  }

  setInputMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.update();
    this.drawHints();
    if (this.sideOpen) this.drawSideOut();
  }

  drawHints() {
    if (!this.hintsEl) return;
    clear(this.hintsEl);
    this.hintsEl.append(h("div", { class: "left" }, ...keys(this.mode, "move"), this.t(this.mode === "keyboard" ? "hint.moveKeys" : "hint.move")));
    const context = [...this.contextHints.values()].flat();
    for (const hint of context) {
      const glyphs = this.mode === "keyboard" && hint.key ? [h("span", { class: "rlc-key" }, hint.key)] : keys(this.mode, hint.action);
      this.hintsEl.append(h("button", { class: "rlc-hint context", tabindex: "-1", onclick: () => safe(() => hint.run(), null) }, ...glyphs, this.t(hint.label)));
    }
    for (const hint of this.hintList) {
      this.hintsEl.append(
        h(
          "button",
          { class: "rlc-hint", tabindex: "-1", onclick: () => this.onHint && this.onHint(hint.action) },
          ...keys(this.mode, hint.action),
          this.t(hint.label)
        )
      );
    }
  }

  // ---------------------------------------------------------------- misc

  get t() {
    return this.i18n.t;
  }

  /** what a page's render(el, api) gets as api: id = the tab id */
  pageApi(id) {
    return {
      id,
      h,
      icon,
      t: this.i18n.t,
      refresh: () => this.refresh(),
      toast: (m, k) => this.toast(m, k),
      close: () => this.closePage(),
      select: (id) => this.select(id),
      head: (def) => this.setHead(id, def),
    };
  }

  /**
   * Fill the page head (api.head): { sub, kicker, title, center, action }. sub/kicker/title are texts;
   * center (a switch) and action (one secondary button, or a list) are elements. Each key given replaces what
   * was there; null empties it. Only acts while that page is on screen.
   * @param {string} id @param {any} def
   */
  setHead(id, def) {
    const hd = this.head;
    if (!def || !hd || this.page !== id || !hd.title.isConnected) return;
    const text = (/** @type {any} */ el, /** @type {any} */ v) => {
      clear(el);
      if (v == null || v === false || v === "") return;
      el.append(v.nodeType ? v : this.t(v));
    };
    if ("kicker" in def) text(hd.kicker, def.kicker);
    if ("title" in def && def.title != null) text(hd.title, def.title);
    if ("sub" in def) text(hd.sub, def.sub);
    for (const [key, el] of [["center", hd.center], ["action", hd.right]]) {
      if (!(key in def)) continue;
      clear(el);
      const v = def[key];
      for (const n of Array.isArray(v) ? v : [v]) if (n && n.nodeType) el.append(n);
    }
  }

  /** @param {any} message a text, or { de, en } @param {string} [kind] */
  toast(message, kind) {
    const text = message && typeof message === "object" && !message.nodeType ? this.t(message) : message;
    const el = h("div", { class: ["rlc-toast", kind] }, text);
    this.toasts.append(el);
    setTimeout(() => el.remove(), kind === "error" ? 6000 : 3200);
  }

  emitChange() {
    for (const fn of this.listeners) safe(() => fn(), null);
  }
}

// --------------------------------------------------------------------------------------------

const GLYPHS = {
  ps: {
    confirm: [["✕", "round ps-cross"]],
    back: [["○", "round ps-circle"]],
    aux: [["□", "round ps-square"]],
    aux2: [["△", "round ps-triangle"]],
    sections: [["L1"], ["R1"]],
    tabs: [["L2"], ["R2"]],
    menu: [["≡", "round"]],
    move: [["@stick"], ["@dpad"]],
  },
  xbox: {
    confirm: [["A", "round xb-a"]],
    back: [["B", "round xb-b"]],
    aux: [["X", "round xb-x"]],
    aux2: [["Y", "round xb-y"]],
    sections: [["LB"], ["RB"]],
    tabs: [["LT"], ["RT"]],
    menu: [["≡", "round"]],
    move: [["@stick"], ["@dpad"]],
  },
  keyboard: {
    confirm: [["Enter"]],
    back: [["Esc"]],
    aux: [["Space"]],
    aux2: [["Tab"]],
    sections: [["Q"], ["E"]],
    tabs: [["1"], ["3"]],
    menu: [["F10"]],
    move: [["←"], ["↑"], ["↓"], ["→"]],
  },
};

/** where the pages begin inside Rocket League: below the title and the way back */
const INGAME_TOP = 146;

/** the gold badge on a section, a tab or a quick-list entry */
function badgeEl(/** @type {any} */ b) {
  if (!b) return null;
  if (b === "dot") return h("span", { class: "badge dot" });
  return h("span", { class: "badge" }, b > 99 ? "99+" : String(b));
}

function keys(mode, action) {
  const set = GLYPHS[mode] || GLYPHS.keyboard;
  return (set[action] || [["?"]]).map(([label, cls]) => (label[0] === "@" ? pictureKey(label.slice(1)) : h("span", { class: ["rlc-key", cls] }, label)));
}

/* drawn controls: the left stick (a thumbstick seen from above, "L" on the cap) and the d-pad */
const PICTURES = {
  stick:
    '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">' +
    '<circle cx="16" cy="16" r="15" fill="rgba(20,23,29,.82)" stroke="rgba(255,255,255,.22)" stroke-width="1"/>' +
    '<circle cx="16" cy="16" r="12.2" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="1"/>' +
    '<circle cx="16" cy="16.8" r="10" fill="rgba(0,0,0,.45)"/>' +
    '<circle cx="16" cy="15.6" r="9.6" fill="#2b3039" stroke="rgba(255,255,255,.38)" stroke-width="1.1"/>' +
    '<circle cx="16" cy="15.6" r="6.8" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="1"/>' +
    '<text x="16" y="19.4" text-anchor="middle" font-size="10.5" font-weight="800" fill="#f3f3f5" font-family="Bahnschrift, Segoe UI, sans-serif">L</text>' +
    "</svg>",
  dpad:
    '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">' +
    '<circle cx="16" cy="16" r="15" fill="rgba(20,23,29,.82)" stroke="rgba(255,255,255,.22)" stroke-width="1"/>' +
    '<path d="M12.6 5.5h6.8a.9.9 0 0 1 .9.9v5.3h5.3a.9.9 0 0 1 .9.9v6.8a.9.9 0 0 1-.9.9h-5.3v5.3a.9.9 0 0 1-.9.9h-6.8a.9.9 0 0 1-.9-.9v-5.3H6.4a.9.9 0 0 1-.9-.9v-6.8a.9.9 0 0 1 .9-.9h5.3V6.4a.9.9 0 0 1 .9-.9z" fill="#2b3039" stroke="rgba(255,255,255,.38)" stroke-width="1"/>' +
    '<path d="M16 7.6l2 2.6h-4zM16 24.4l2-2.6h-4zM7.6 16l2.6-2v4zM24.4 16l-2.6-2v4z" fill="rgba(243,243,245,.75)"/>' +
    "</svg>",
};

/** the ring that fills around a key while it is held (stroke-dashoffset runs from full to 0, theme.js) */
function ringSvg() {
  const wrap = document.createElement("span");
  wrap.className = "rlc-hold-ring";
  wrap.innerHTML =
    '<svg viewBox="0 0 40 40" aria-hidden="true"><circle class="track" cx="20" cy="20" r="17"/><circle class="fill" cx="20" cy="20" r="17" pathLength="100"/></svg>';
  return wrap;
}

/** a held button in the header: its key in a ring, a caption ("Halten") and what it opens; click opens it too */
function holdChip(kind, onClick) {
  const el = h("button", { class: ["rlc-hold", kind, "hidden"], tabindex: "-1", onclick: (e) => (e.stopPropagation(), onClick()) });
  let sig = "";
  return {
    el,
    draw(mode, on, o) {
      el.classList.toggle("hidden", !on);
      if (!on) return;
      const badge = o.badge || 0;
      const note = o.note || null;
      const next = [mode, o.label, o.cap, o.tip, badge, note ? note.kind + ":" + note.title : ""].join("|");
      if (next === sig) return; // the same: keep the element as it is (a ring that fills goes on filling)
      sig = next;
      el.title = o.tip;
      el.setAttribute("aria-label", o.tip);
      clear(el);
      el.append(
        h("span", { class: "rlc-hold-key" }, ringSvg(), o.key),
        h("span", { class: "rlc-hold-mini" }, icon(o.icon, 18)),
        h("span", { class: "rlc-hold-text" }, h("small", null, o.cap), h("b", null, icon(o.icon, 15), o.label))
      );
      const b = badgeEl(badge);
      if (b) el.append(b);
      // something live behind the quick navigation (music playing): three small bars that move
      if (note) {
        el.append(h("span", { class: ["rlc-hold-note", note.kind], title: note.title || null, "aria-hidden": "true" }, h("i"), h("i"), h("i")));
        if (note.title) el.title = `${o.tip} · ${note.title}`;
      }
    },
  };
}

function pictureKey(name) {
  const el = h("span", { class: "rlc-key picture" });
  el.innerHTML = PICTURES[name] || "";
  return el;
}

function makeHost(id, z) {
  const old = document.getElementById(id);
  if (old) old.remove();
  const host = document.createElement("div");
  host.id = id;
  host.style.cssText = `position:fixed;inset:0;z-index:${z};pointer-events:none;`;
  document.documentElement.appendChild(host);
  return host;
}

function need(def, key) {
  if (!def || typeof def[key] !== "string" || !def[key]) throw new Error(`"${key}" is required`);
}

/** the ids a tab replaces (its `replaces`: one id or a list) */
function replacedIds(/** @type {any} */ t) {
  const r = t && t.replaces;
  return Array.isArray(r) ? r.map(String) : r ? [String(r)] : [];
}

function byOrder(a, b) {
  return a.order - b.order || String(a.id).localeCompare(String(b.id));
}

function safe(fn, fallback, log) {
  try {
    return fn();
  } catch (e) {
    if (log) log.error(e);
    return fallback;
  }
}

/** the plain labels of a button, e.g. ["L1", "R1"] (for keys drawn in the game's own screens) */
function keyLabels(mode, action) {
  const set = GLYPHS[mode] || GLYPHS.keyboard;
  return (set[action] || []).map(([label]) => label);
}

module.exports = { Shell, GLYPHS, keyLabels };
