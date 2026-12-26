"use strict";

const { EventBus } = require("../kernel/events");
const { HookRegistry } = require("../kernel/hooks");
const { createBridge } = require("./bridge");
const { createPast } = require("./past");
const { createSettings } = require("./window-settings");
const { createI18n } = require("./i18n");
const { setupLanguages, gameText } = require("./languages");
const dom = require("./dom");
const { icon } = require("./icons");
const { Shell, keyLabels } = require("./shell");
const { Input, adjust } = require("./input");
const { InputGuard, install: installInputGuard, screenOf } = require("./input-guard");
const { FocusNav, tabGroups, mainScroller, scrollerOf } = require("./focus");
const { registerSettingsPage } = require("./page-settings");
const { registerPluginsPage } = require("./page-plugins");
const { registerSystemPage } = require("./page-system");
const { Overlays } = require("./overlay");
const theme = require("./theme");
const { createFormat } = require("./format");
const { installHubTexts } = require("./hub-texts");
const { bannerKey } = require("./banners");
const { createKit } = require("./kit");
const { setupUpdatePill } = require("./update-pill");
const semver = require("../kernel/semver");
const skin = require("./ingame-skin");

/** the oldest RL Career Hub BoostHub is made for: older ones lack game parts (Y answers, 1v1/2v2 in Rocket League ...) */
const MIN_GAME = "0.2.0-beta.38";

/**
 * Starts the core inside the game window and builds window.RLC, the API plugins use here.
 *
 * @param {any} boot     data from the main process (versions, language, settings)
 * @param {Record<string, { get: () => any, set: (v: any) => void }>} globals  the game window's own names
 * @param {any[]} plugins renderer parts of the active plugins
 */
function start(boot, globals, plugins) {
  const bridge = createBridge();
  // the core always speaks the game's language (packs included); texts it lacks come from the game
  const i18n = createI18n((window.I18N && window.I18N.getLanguage && window.I18N.getLanguage()) || boot.language, { gameText });
  const log = makeLogger(bridge, "core");
  const events = new EventBus({ logger: log });
  const hooks = new HookRegistry({ logger: log });
  // inside Rocket League every style sheet goes through the in-game look (ingame-skin.js)
  const ingame = skin.active();
  /** @type {(css: string) => string} */
  const dress = ingame ? skin.recolour : (css) => css;
  if (ingame) skin.repaint(document);
  if (ingame) theme.css = skin.recolour(theme.css) + skin.CSS;
  const shell = new Shell({ i18n, logger: log, ingame });
  const input = new Input({ logger: log });

  const past = createPast({
    fetch: (season) => (window.hub && typeof window.hub.getSeasonHistory === "function" ? window.hub.getSeasonHistory(season) : Promise.resolve(null)),
    changed: () => events.emit("game:history", {}),
    log,
  });
  events.on("game:career-loaded", () => past.reset());

  // ---- the game window's globals ------------------------------------------------------------
  const game = {
    has: (name) => !!globals[name] && globals[name].get() !== undefined,
    get: (name) => (globals[name] ? globals[name].get() : undefined),
    set: (name, value) => {
      if (!globals[name]) throw new Error(`unknown game name "${name}"`);
      globals[name].set(value);
    },
    /** the snapshot the game window works with */
    snapshot: () => game.get("S"),
    /** the open career with its finished seasons whole (past.js); "game:history" on RLC.events when more of them came */
    history: () => past.career(game.get("S")),
    /** ask the game to draw its screen again */
    render: () => {
      const r = game.get("render");
      if (typeof r === "function") r();
    },
    /** press a key for the game (e.g. "Escape": the game's own "back") */
    sendKey: (key) => {
      const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
      for (const type of ["keydown", "keyup"]) target.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }));
    },
    names: () => Object.keys(globals),
    /** ask the main process for a fresh snapshot and draw the screen again (after a plugin changed the career) */
    refresh: async () => {
      const r = game.get("refresh");
      if (typeof r === "function") await r();
      else game.render();
    },
  };
  /** "hub:homeHtml" -> the game's homeHtml function */
  function ensureHook(id) {
    if (hooks.has(id)) return true;
    if (!id.startsWith("hub:")) return false;
    const name = id.slice(4);
    const acc = globals[name];
    if (!acc || typeof acc.get() !== "function") return false;
    hooks.define(id, { label: `window ${name}`, get: acc.get, set: acc.set });
    return true;
  }

  // ---- settings (cached here, the main process is the source of truth) ------------------------
  const settings = createSettings({ invoke: bridge.invoke, first: boot.settings });

  shell.version = boot.version;
  shell.mount();
  shell.watchBadges();
  const focus = new FocusNav({ shell });
  const overlays = new Overlays({ theme: theme.css, focus, shell, t: i18n.t, dress, extra: ingame ? skin.CSS : "" });
  focus.overlays = overlays;
  shell.overlays = overlays;

  const RLC = {
    __loaded: true,
    version: boot.version,
    gameVersion: boot.gameVersion,
    bridge,
    events,
    hooks: {
      ensure: ensureHook,
      around: (id, owner, fn, opts) => {
        if (!ensureHook(id)) throw new Error(`unknown hook "${id}"`);
        return hooks.around(id, owner, fn, opts);
      },
      list: () => hooks.list(),
    },
    game,
    dom,
    icon,
    t: i18n.t,
    i18n,
    input,
    focus,
    settings,
    state: { restartNeeded: false },
    invoke: (target, action, payload) => bridge.invoke(target, action, payload),
    ui: uiApi(shell, overlays, game, i18n, boot),
    log,
    plugins: new Map(),
    /** what each plugin's window part added: id → { tabs, cards, sections } (the plugins page shows it) */
    contrib: new Map(),
    shell,
  };
  window.RLC = RLC;
  /** @type {Set<(action: string, source: string, event: any) => any>} */
  const actionHandlers = new Set();
  /** before all others: the menu inside Rocket League, whose screens lie over the page of the hub that still listens */
  const firstHandlers = new Set();
  RLC.ui.onAction = (fn, opt) => {
    const set = opt && opt.first ? firstHandlers : actionHandlers;
    set.add(fn);
    return () => set.delete(fn);
  };

  // ---- languages: the game's, plus language packs ----------------------------------------------
  const languages = setupLanguages({
    boot,
    bridge,
    i18n,
    game,
    log,
    onChange: (code) => {
      i18n.setLanguage(code);
      shell.update();
      shell.refresh();
      events.emit("core:language", { code });
    },
  });
  RLC.languages = languages;
  RLC.hubTexts = installHubTexts(RLC);
  // the "empty garage" picture of the large empty state (theme.js), only when our pictures are reachable
  const emptyArt = RLC.ui.asset("misc/empty.png");
  if (emptyArt) {
    const st = document.documentElement.style;
    st.setProperty("--rlc-art-empty", `url("${emptyArt}")`);
    st.setProperty("--rlc-art-empty-show", "block");
    st.setProperty("--rlc-art-empty-icon", "none");
    // stand-ins where a team logo or a player photo is missing (classes rlc-ph-org / rlc-ph-player, theme.js)
    st.setProperty("--rlc-art-org", `url("${RLC.ui.asset("misc/org-placeholder.png")}")`);
    st.setProperty("--rlc-art-player", `url("${RLC.ui.asset("misc/player-silhouette.png")}")`);
  }
  // the header picture of each page (core/assets/sections)
  shell.bannerFor = (tab) => {
    // a plugin's own picture: banner: ctx.asset("banner.jpg") (a local file, never a web address)
    if (tab && !tab.full && typeof tab.banner === "string" && /^(file|data):/i.test(tab.banner)) return tab.banner;
    const key = bannerKey(tab);
    return key ? RLC.ui.asset(`sections/${key}.jpg`) : "";
  };
  /** texts of the game (or a plugin's mails) the German pack lacks: { "English {x}": "Deutsch {x}" } */
  RLC.ui.addGameTexts = (map) => RLC.hubTexts.add(map);

  // ---- core screens ---------------------------------------------------------------------------
  // not in the bar: the avatar menu (and F10 / Start outside a career) opens it; its tabs show once you are in
  shell.addSection({ id: "settings", title: { de: "Einstellungen", en: "Settings" }, icon: "gear", order: 90, nav: false });
  registerSettingsPage(RLC);
  registerPluginsPage(RLC);
  registerSystemPage(RLC);


  // ---- input ----------------------------------------------------------------------------------
  // plugins hear a button first (ctx.ui.onAction): returning true uses it. One that is asked first can also say
  // "core" (no other plugin, only the core) or "stop" (nobody at all)
  input.onAction((action, source, event) => {
    for (const fn of [...firstHandlers, ...actionHandlers]) {
      try {
        const r = fn(action, source, event);
        if (r === true) return true;
        if (r === "stop") return false;
        if (r === "core") break;
      } catch (e) {
        log.error("action handler failed:", e);
      }
    }
    return handleAction(RLC, shell, focus, action, source, event);
  });
  // held buttons: △ has its second meaning (the side panel) only when there is one and no dialog waits for an answer
  input.canHold = (action) => action === "prevTab" || (action === "aux2" && shell.sideAvailable && !overlays.open);
  input.onHold((e) => shell.showHold(e));
  shell.onHoldChip = (what) => handleAction(RLC, shell, focus, what, "mouse");
  shell.onSideFocus = (el) => focus.mark(el, true);
  shell.onSideDrawn = () => {
    if (input.pointer || !shell.sideOpen) return;
    const cur = focus.current;
    if (cur && cur.isConnected && shell.sidePanel.contains(cur)) return;
    const first = shell.sideFirst();
    if (first) focus.mark(first, true);
  };
  input.onMode((mode) => {
    shell.setInputMode(mode);
    document.documentElement.classList.toggle("rlc-pad", mode !== "keyboard");
  });
  // keys/pad: a see-through shield over the window takes the mouse, so a resting mouse pointer
  // does not keep "hovering" a button the pad is not on. Moving the mouse lifts it.
  const shield = document.createElement("div");
  shield.id = "rlc-mouse-shield";
  shield.style.cssText = "position:fixed;inset:0;z-index:2147482000;display:none;background:transparent;";
  shield.addEventListener("pointerdown", (e) => {
    input.setPointer(true);
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (under && under !== shield) under.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
    e.preventDefault();
  });
  shield.addEventListener("wheel", () => input.setPointer(true), { passive: true });
  document.documentElement.appendChild(shield);
  const applyPointer = (pointer) => {
    shield.style.display = pointer ? "none" : "block";
    document.documentElement.classList.toggle("rlc-keys", !pointer);
    for (const id of ["rlc-core-root", "rlc-core-side", "rlc-core-hud", "rlc-core-overlays"]) {
      const host = document.getElementById(id);
      if (host) host.classList.toggle("keys", !pointer);
    }
    focus.setPointer(pointer);
  };
  input.onPointer(applyPointer);
  applyPointer(input.pointer);
  // the screen changed: keep something selected
  let ensureQueued = false;
  const gameWindow = () => {
    const root = document.getElementById("office-root");
    return (root && [...root.children].find((c) => c.getClientRects().length && c.getBoundingClientRect().height > 20)) || null;
  };
  // leaving a window through the header: its own close button, else Escape
  shell.onLeaveOverlay = () => {
    const win = gameWindow();
    const close = win && win.querySelector(".ftr-back, .ib-close, [data-action='big-close'], .ow-close, [data-action='close-office']");
    if (close) close.click();
    else RLC.game.sendKey("Escape");
  };
  // a <select> list closed: the box itself is selected again
  shell.onPickerClosed = (sel) => focus.mark(sel, true);
  const queueEnsure = () => {
    if (ensureQueued) return;
    ensureQueued = true;
    requestAnimationFrame(() => {
      ensureQueued = false;
      const win = gameWindow();
      shell.setOverlay(!!win, !!(win && win.matches(".ow-training")));
      if (!input.pointer) focus.ensure();
      drawWindowKeys(shell, focus);
    });
  };
  new MutationObserver(queueEnsure).observe(document.body, { childList: true, subtree: true });
  shell.onChange(queueEnsure);

  shell.onHint = (action) => handleAction(RLC, shell, focus, action === "sections" ? "next" : action === "tabs" ? "nextTab" : action, "mouse");
  // presses given while a save loads (a double click, Enter once more) must not act on the career's first screen:
  // the guard's listeners go first on the window, the controller asks it too (input-guard.js)
  const guard = new InputGuard();
  input.guard = guard;
  const guardWatch = installInputGuard(window, guard, { screenKey: () => screenOf(game.snapshot()), log });
  // right when the game has drawn (before the input that piled up meanwhile is handled), not a frame later
  new MutationObserver(() => guardWatch.check()).observe(document.body, { childList: true, subtree: true });
  /** a plugin is about to change the screen (loads a save): input waits until it shows */
  RLC.ui.holdInput = () => guard.hold(performance.now());
  input.start();

  const drawHints = () => shell.setHints(hintsFor(shell));
  shell.onChange(drawHints);
  drawHints();

  const applyCore = () => {
    input.menuKey = settings.get("core", "openKey") || "F10";
    input.gamepadEnabled = settings.get("core", "gamepad") !== false;
    i18n.setLanguage(languages.current());
    const lite = settings.get("core", "lite") === true;
    document.documentElement.classList.toggle("rlc-lite", lite);
    for (const id of ["rlc-core-root", "rlc-core-side", "rlc-core-hud", "rlc-core-overlays"]) {
      const host = document.getElementById(id);
      if (host) host.classList.toggle("lite", lite);
    }
  };
  applyCore();

  // ---- events from the main process -----------------------------------------------------------
  bridge.subscribe((msg) => {
    if (!msg || typeof msg.name !== "string") return;
    events.emit(msg.name, msg.data);
  });
  events.on("settings:changed", () => {
    settings.describe().then(() => {
      applyCore();
      shell.update();
      drawHints();
    });
  });
  if (!bridge.available) log.error("bridge missing: the core preload was not loaded");

  // ---- plugins --------------------------------------------------------------------------------
  for (const p of plugins) runPlugin(RLC, p, { hooks, ensureHook, events });
  shell.update();
  log.info(`core UI ready (${plugins.length} plugin UI part(s))`);
  // plugins draw on the next frame: lift the start cover (boot/preload.js) the frame after
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add("rlc-ready")));
  events.emit("core:ui-ready", {});

  // an RL Career Hub older than BoostHub is made for: say it once per start, clearly (features miss game parts there)
  try {
    if (boot.gameVersion && semver.parse(boot.gameVersion) && semver.compare(boot.gameVersion, MIN_GAME) < 0) {
      setTimeout(
        () =>
          overlays.notify({
            kicker: "BoostHub",
            title: i18n.t("game.old.title", { version: boot.gameVersion }),
            text: i18n.t("game.old.text", { min: MIN_GAME }),
            kind: "bad",
            timeout: 600000, // ten minutes, or until it is closed: 30 seconds were over on the title screen, unread
          }),
        2500
      );
    }
  } catch (e) {
    log.error("game version check:", e);
  }

  // BoostHub's own updates: the notice at the bottom left (update-pill.js)
  RLC.accessCard = () => require("./access-card").openAccessCard(RLC);
  try {
    setupUpdatePill(RLC, shell, events);
  } catch (e) {
    log.error("update notice:", e);
  }

  // RL Career Hub was updated: offer to update the core's copy of the game
  bridge
    .invoke("core", "update.check")
    .then((u) => {
      if (!u || !u.available) return;
      RLC.state.update = u;
      shell.toast(i18n.t("update.available", { version: u.available }));
    })
    .catch(() => {});
}

/** The window API for screens. Plugins get the same through ctx.ui. */
function uiApi(shell, overlays, game, i18n, boot) {
  const fmt = createFormat((name) => (game && game.has(name) ? game.get(name) : null));
  const assetBase = (boot && boot.assets) || "";
  const api = {
    /**
     * the URL of one of our pictures in core/assets, e.g. asset("ranks/gold.png"); "" when unknown.
     * Folders: ranks, ranked, sections, awards, lifestyle, wellbeing, misc (see core/assets/README.md).
     */
    asset: (file) => (assetBase && file ? `${assetBase}/${String(file).replace(/^\/+/, "")}` : ""),
    /**
     * one of our pictures as an <img class="rlc-pic">, loaded lazily; null when the pictures are not reachable, so the
     * caller keeps its old look. { className, stage: true } puts it on the shared picture stage (theme.js .rlc-pic-stage).
     */
    picture: (file, opts) => {
      const src = assetBase && file ? `${assetBase}/${String(file).replace(/^\/+/, "")}` : "";
      if (!src) return null;
      const o = opts || {};
      const img = dom.h("img", { class: ["rlc-pic", o.className || ""], src, alt: o.alt || "", loading: "lazy", decoding: "async", draggable: "false" });
      // a missing file must not leave a broken-image box behind
      img.addEventListener("error", () => (o.stage && img.parentNode ? img.parentNode : img).remove(), { once: true });
      return o.stage ? dom.h("div", { class: ["rlc-pic-stage", o.stageClass || ""] }, img) : img;
    },
    /** money in the game's own style: "$15K", or with { full: true } "$1,300" */
    money: (n, opts) => fmt.money(n, opts),
    /** a count in the game's style: "1,437" */
    number: (n) => fmt.number(n),
    /**
     * the one empty state: { icon, title, text, actions: [elements], size: "small" | "inline" } -> element.
     * Texts may be {de,en} objects or plain strings.
     */
    empty: (def) => {
      const d = typeof def === "string" || (def && (def.de || def.en)) ? { text: def } : def || {};
      const tx = (v) => (v == null ? null : typeof v === "string" ? v : i18n.t(v));
      return dom.h(
        "div",
        { class: ["rlc-empty", d.size || "", d.className || ""].join(" ").trim() },
        d.icon && d.size !== "inline" ? dom.h("span", { class: "rlc-empty-icon" }, icon(d.icon, d.size === "small" ? 20 : 24)) : null,
        d.title ? dom.h("b", null, tx(d.title)) : null,
        d.text ? dom.h("span", null, tx(d.text)) : null,
        d.actions && d.actions.length ? dom.h("div", { class: "rlc-empty-actions" }, d.actions) : null
      );
    },
    /** a dialog above everything: { kind, kicker, title, text, render(body, o), buttons, dismiss, onClose } */
    overlay: (def) => overlays.show(def),
    /** ask for one answer: resolves with the picked option's value, or null on "back" */
    choice: (def) => overlays.choice(def),
    /** a notification card with an optional action (Y / V): { kicker, title, text, kind, action: { label, run } } */
    notify: (def) => overlays.notify(def),
    get overlayOpen() {
      return overlays.open;
    },
    /** a card on the career home: { id, order, title, icon, visible(), render(el) } */
    addHomeCard: (def) => shell.addHomeCard(def),
    homeCards: () => shell.homeCards(),
    addSection: (def) => shell.addSection(def),
    addTab: (def) => shell.addTab(def),
    addPage: (def) => shell.addPage(def),
    setIdentity: (fn) => shell.setIdentity(fn),
    setAvatar: (fn) => {
      shell.avatarUrl = fn;
      shell.update();
    },
    addHeaderItem: (def) => shell.addHeaderItem(def),
    addAvatarBadge: (def) => shell.addAvatarBadge(def),
    addMenuItem: (def) => shell.addMenuItem(def),
    /** a tab of the side panel (hold △ / Tab): { id, icon, title, order, badge(), visible(), render(el, api) } */
    addSideTab: (def) => shell.addSideTab(def),
    /** a row at the foot of the quick navigation (hold L2): { id, order, render(el, api) } */
    addQuickFoot: (def) => shell.addQuickFoot(def),
    /** a small live sign on the Navigation chip (hold L2), e.g. music playing: { kind: "music", title } or null */
    setNavNote: (note) => shell.setNavNote(note),
    /** open the side panel, on one of its tabs */
    openSide: (id) => {
      const first = shell.openSide(id);
      if (first && shell.onSideFocus) shell.onSideFocus(first);
      return !!first;
    },
    /** draw the side panel's open tab again (data changed) */
    refreshSide: () => shell.refreshSide(),
    /** close the side panel (before opening a window of the game from it) */
    closeSide: () => shell.closeMenu(),
    get sideOpen() {
      return shell.sideOpen;
    },
    get sideTab() {
      return shell.sideOpen ? shell.sideTab : null;
    },
    setChrome: (on) => shell.setChrome(on),
    /** fn(source) runs on "back" before the core's own back; return true when it handled it */
    onBack: (fn) => shell.onBack(fn),
    setContextHints: (source, list) => shell.setContextHints(source, list),
    select: (id) => shell.select(id),
    selectSection: (id) => shell.selectSection(id),
    open: (id) => shell.open(id),
    close: () => shell.close(),
    toggle: (id) => shell.toggle(id),
    update: () => shell.update(),
    refresh: () => shell.refresh(),
    toast: (msg, kind) => shell.toast(msg, kind),
    addStyle: (raw) => {
      const css = overlays.dress(raw);
      const a = shell.addStyle(css);
      const b = overlays.addStyle(css);
      return () => {
        a();
        b();
      };
    },
    get isOpen() {
      return shell.isOpen;
    },
    get page() {
      return shell.page;
    },
    activeTab: () => shell.activeTab(),
    /** a number that goes up with every page or tab the player opens */
    navSeq: () => shell.navSeq,
  };
  /** the building blocks of every page (kit.js): cards, rows, stats, pills, sub-tabs, sub-pages, form controls */
  api.kit = createKit({
    t: i18n.t,
    empty: (def) => api.empty(def),
    page: () => shell.page,
    select: (id) => shell.select(id),
    onBack: (fn) => shell.onBack(fn),
    choice: (def) => overlays.choice(def),
    log: shell.log,
  });
  return api;
}

/** What every button does. Returns true when the core used the input. */
function handleAction(RLC, shell, focus, action, source, event) {
  const frameShown = !shell.chromeEl.classList.contains("hidden");
  // △ again (a short press) closes the side panel
  if (action === "aux2" && shell.sideOpen) {
    shell.closeMenu();
    return true;
  }
  if ((action === "aux" || action === "aux2") && !shell.menuOpen && shell.runContextHint(action, source === "keyboard" && action === "aux")) return true;
  switch (action) {
    case "social": {
      if (shell.sideOpen) {
        shell.closeMenu();
        return true;
      }
      if (!shell.sideAvailable || (shell.overlays && shell.overlays.open)) return false;
      const first = shell.openSide();
      if (first) focus.mark(first, true);
      return true;
    }
    case "menu":
      if (shell.chrome) shell.toggleMenu();
      else shell.toggle("core.settings");
      return true;
    case "quick": {
      if (shell.quickOpen) {
        shell.closeMenu();
        return true;
      }
      const first = shell.openQuick();
      if (first) focus.mark ? focus.mark(first) : first.focus();
      return true;
    }
    case "prev":
    case "next":
      // L1/R1 switch the side panel's tabs while it is open (not the sections behind it)
      if (shell.sideOpen) {
        const first = shell.cycleSide(action === "next" ? 1 : -1);
        if (first) focus.mark(first, true);
        return true;
      }
      if (shell.menuOpen) return true;
      if (windowRoot(shell, focus)) {
        cycleWindowTabs(shell, focus, action);
        return true;
      }
      if (!frameShown) return false;
      shell.cycleSection(action === "next" ? 1 : -1);
      focus.unmark();
      return true;
    case "prevTab":
    case "nextTab":
      if (shell.menuOpen) return true;
      if (windowRoot(shell, focus)) {
        cycleWindowTabs(shell, focus, action);
        return true;
      }
      if (!frameShown) return false;
      shell.cycleTab(action === "nextTab" ? 1 : -1);
      focus.unmark();
      return true;
    case "up":
    case "down":
    case "left":
    case "right": {
      const el = focus.current;
      // sliders change with left/right; select boxes do not (they open a list with ✕)
      if ((action === "left" || action === "right") && el && el.isConnected && el.tagName !== "SELECT" && adjust(el, action)) return true;
      return focus.move(action);
    }
    case "confirm": {
      const cur = focus.current && focus.current.isConnected ? focus.current : deepActive();
      if (cur && cur.tagName === "SELECT" && !shell.pickerOpen) {
        const first = shell.openPicker(cur);
        if (first) focus.mark(first, true);
        return true;
      }
      if (source === "keyboard") {
        const a = deepActive();
        // a real button with focus: the browser clicks it itself
        if (a && a.matches && a.matches("button, a[href], input, textarea")) return false;
      }
      return focus.confirm();
    }
    case "scroll":
      return scrollWith(shell, focus, event);
    case "back":
      return back(RLC, shell, focus, source);
    default:
      return false;
  }
}

function back(RLC, shell, focus, source) {
  if (shell.pickerOpen) return shell.closeMenu();
  if (shell.overlays && shell.overlays.back()) return true;
  // inside the side panel: its own step back first (a conversation back to the list), then it closes
  if (shell.sideBackStep(source)) {
    focus.ensure();
    return true;
  }
  if (shell.closeMenu()) return true;
  // a dropdown of the game, a start screen without its own way back...
  if (shell.runBack(source)) {
    focus.unmark();
    return true;
  }
  // the game's own dialogs and start screens handle "back" themselves
  const toGame = () => {
    if (source === "keyboard") return false; // a real Esc key just goes on to the game
    RLC.game.sendKey("Escape");
    return true;
  };
  if (focus.findModal && focus.findModal()) return toGame();
  const active = shell.activeTab();
  const home = shell.tabsOf("home")[0];
  if (shell.page && (!home || shell.page !== home.id)) {
    if (home) shell.select(home.id);
    else shell.closePage();
    focus.unmark();
    return true;
  }
  if (active && home && active.section !== "home") {
    shell.select(home.id);
    focus.unmark();
    return true;
  }
  return toGame();
}

/** the game's window (or dialog) that is open, if any */
function windowRoot(shell, focus) {
  const modal = focus.findModal ? focus.findModal() : null;
  return modal && !shell.menuOpen ? modal : null;
}

/**
 * In a game window the rows of tabs take the shoulder buttons: the top row L2/R2, the row below it L1/R1
 * (with one row, both). Returns the rows with the buttons they use.
 */
function windowTabs(shell, focus) {
  const root = windowRoot(shell, focus);
  if (!root) return [];
  const groups = tabGroups(root);
  if (!groups.length) return [];
  if (groups.length === 1) return [{ group: groups[0], keys: "sections", actions: ["prev", "next", "prevTab", "nextTab"] }];
  return [
    { group: groups[0], keys: "tabs", actions: ["prevTab", "nextTab"] },
    { group: groups[1], keys: "sections", actions: ["prev", "next"] },
  ];
}

function cycleWindowTabs(shell, focus, action) {
  const row = windowTabs(shell, focus).find((x) => x.actions.includes(action));
  if (!row) return false;
  const { items, index } = row.group;
  const step = action === "next" || action === "nextTab" ? 1 : -1;
  const next = items[(index + step + items.length) % items.length];
  if (!next) return false;
  next.click();
  focus.unmark();
  return true;
}

/** small L1/R1 (L2/R2) keys at both ends of a row of tabs in a game window */
function drawWindowKeys(shell, focus) {
  const rows = windowTabs(shell, focus);
  for (const old of document.querySelectorAll(".rlc-inline-key")) {
    const row = rows.find((r) => r.group.el === old.parentElement);
    if (!row || old.dataset.mode !== shell.mode || old.dataset.keys !== row.keys) old.remove();
  }
  for (const r of rows) {
    const el = r.group.el;
    if (el.querySelector(":scope > .rlc-inline-key")) continue;
    const [a, b] = keyLabels(shell.mode, r.keys);
    const mk = (label, side) => {
      const k = document.createElement("span");
      k.className = "rlc-inline-key " + side;
      k.dataset.mode = shell.mode;
      k.dataset.keys = r.keys;
      k.textContent = label;
      return k;
    };
    el.insertBefore(mk(a, "first"), el.firstChild);
    el.appendChild(mk(b, "last"));
  }
}

/** right stick: scroll the list around the selection, or the biggest scrolling area on screen */
function scrollWith(shell, focus, delta) {
  if (!delta) return false;
  let el = null;
  if (shell.menuOpen) el = scrollerOf(focus.current) || mainScroller(shell.menuEl);
  else {
    // the selected thing scrolls itself (a panel with a long list), or the list it sits in
    if (focus.current && focus.current.isConnected) el = mainScroller(focus.current) || scrollerOf(focus.current);
    if (!el) {
      const root = windowRoot(shell, focus) || (shell.page ? shell.pageEl : document.getElementById("app"));
      el = mainScroller(root);
    }
  }
  if (!el) return false;
  el.scrollBy(delta.dx || 0, delta.dy || 0);
  return true;
}

function hintsFor(shell) {
  if (shell.sideOpen) {
    const list = [{ action: "confirm", label: "hint.select" }, { action: "back", label: shell.sideBack ? "hint.back" : "hint.close" }];
    if (shell.visibleSideTabs().length > 1) list.push({ action: "sections", label: "hint.sideTabs" });
    return list;
  }
  if (shell.menuOpen) return [{ action: "confirm", label: "hint.select" }, { action: "back", label: "hint.close" }];
  const frame = !shell.chromeEl.classList.contains("hidden");
  const list = [{ action: "confirm", label: "hint.select" }, { action: "back", label: "hint.back" }];
  if (shell.overlay) return list;
  list.push({ action: "menu", label: "hint.menu" });
  return list;
}

function deepActive() {
  let a = document.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  return a;
}

function runPlugin(RLC, p, inner) {
  const log = makeLogger(RLC.bridge, p.id);
  const ctx = {
    id: p.id,
    info: p.info,
    log,
    t: RLC.t,
    dom: RLC.dom,
    icon: RLC.icon,
    game: RLC.game,
    input: RLC.input,
    focus: RLC.focus,
    events: {
      on: (name, fn) => inner.events.on(name, fn, { owner: p.id }),
      emit: (name, data) => inner.events.emit(name, data),
    },
    /** events this plugin's main part sends with ctx.ui.push(name, data) */
    on: (name, fn) => inner.events.on(`${p.id}:${name}`, fn, { owner: p.id }),
    invoke: (action, payload) => RLC.bridge.invoke(p.id, action, payload),
    /**
     * the URL of a file in this plugin's own folder, e.g. ctx.asset("img/banner.jpg") (for <img>, CSS, a tab's banner);
     * "" when unknown. Only files inside the folder.
     */
    asset: (file) => {
      const base = p.info && p.info.base;
      const rel = String(file || "").replace(/\\/g, "/").replace(/^\/+/, "");
      if (!base || !rel || rel.split("/").some((s) => s === ".." || s === ".")) return "";
      return `${base.replace(/\/+$/, "")}/${rel.split("/").map(encodeURIComponent).join("/")}`;
    },
    /** this plugin's part of the game's snapshot: what its main part gives with ctx.ui.snapshot(fn); null when none */
    snapshot: () => {
      const s = RLC.game.snapshot();
      const box = s && s.rlcCore && s.rlcCore.plugins;
      return box && box[p.id] !== undefined ? box[p.id] : null;
    },
    hooks: {
      around: (id, fn, opts) => {
        if (!inner.ensureHook(id)) throw new Error(`unknown hook "${id}"`);
        return inner.hooks.around(id, p.id, fn, opts);
      },
      after: (id, fn, opts) => {
        if (!inner.ensureHook(id)) throw new Error(`unknown hook "${id}"`);
        return inner.hooks.after(id, p.id, fn, opts);
      },
      before: (id, fn, opts) => {
        if (!inner.ensureHook(id)) throw new Error(`unknown hook "${id}"`);
        return inner.hooks.before(id, p.id, fn, opts);
      },
    },
    settings: { get: (key) => RLC.settings.get(p.id, key), set: (key, value) => RLC.settings.set(p.id, key, value) },
    ui: ownedUi(RLC, p.id),
    i18n: {
      add: (d) => RLC.i18n.add(d),
      /** the language the game shows now ("de", "en", ... or a language pack's code) */
      language: () => (RLC.languages && RLC.languages.current ? RLC.languages.current() : "en"),
      /**
       * the locale for dates and numbers (Intl, toLocaleString) in the game's language: own picks per language
       * win ({ de: "de-CH", en: "en-US" }), every other language takes the game's locale for it (pt-BR, ru-RU ...)
       */
      locale: (own) => {
        const code = RLC.languages && RLC.languages.current ? RLC.languages.current() : "en";
        if (own && own[code]) return own[code];
        const I18N = window.I18N;
        return (I18N && typeof I18N.localeOf === "function" && I18N.localeOf(code)) || "en-GB";
      },
      /** runs when the player picks another language */
      onChange: (fn) => inner.events.on("core:language", (e) => fn(e && e.code), { owner: p.id }),
    },
  };

  // the menu inside Rocket League is only drawn there. In the hub's own window its style sheets would only hit the
  // game's pages: its `.r` (a result screen) painted a dark layer over everything the game itself calls "r"
  const styles = p.id === "ingame" && !skin.active() ? [] : p.styles || [];
  for (const css of styles) {
    const el = document.createElement("style");
    el.dataset.rlcPlugin = p.id;
    el.dataset.rlcStyle = p.id;
    el.textContent = p.id === "ingame" ? css : RLC.shell.overlays.dress(css);
    document.head.appendChild(el);
    // overlays live in a shadow root of their own: the in-game menu draws whole screens there (a found match)
    if (p.id === "ingame") RLC.shell.overlays.addStyle(css);
  }
  for (const f of p.files) {
    try {
      const module = { exports: {} };
      f.run(module, module.exports, ctx, RLC);
      const entry = typeof module.exports === "function" ? module.exports : module.exports && module.exports.activate;
      if (typeof entry === "function") entry(ctx);
    } catch (e) {
      log.error(`${f.name} failed:`, e);
    }
  }
  RLC.plugins.set(p.id, { info: p.info, ctx });
}

/** RLC.ui for one plugin: the same, but the core notes the pages, home cards and sections it adds */
function ownedUi(RLC, id) {
  if (!RLC.contrib.has(id)) RLC.contrib.set(id, { tabs: new Map(), cards: new Map(), sections: new Map() });
  const own = RLC.contrib.get(id);
  const track = (kind, add) => (def) => {
    const off = add(def);
    if (def && def.id) own[kind].set(def.id, { id: def.id, title: def.title, section: def.section });
    return () => {
      if (def && def.id) own[kind].delete(def.id);
      return off && off();
    };
  };
  return Object.create(RLC.ui, {
    addTab: { value: track("tabs", (d) => RLC.ui.addTab(d)) },
    addPage: { value: track("tabs", (d) => RLC.ui.addPage(d)) },
    addHomeCard: { value: track("cards", (d) => RLC.ui.addHomeCard(d)) },
    addSection: { value: track("sections", (d) => RLC.ui.addSection(d)) },
  });
}

function makeLogger(bridge, scope) {
  const send = (level, parts) => {
    const msg = parts.map((p) => (p instanceof Error ? p.stack || p.message : typeof p === "string" ? p : safeJson(p))).join(" ");
    (level === "error" ? console.error : console.log)(`[rlc-core:${scope}] ${msg}`);
    if (bridge.available) bridge.invoke("core", "log.write", { level, scope, msg }).catch(() => {});
  };
  return {
    debug: (...p) => send("debug", p),
    info: (...p) => send("info", p),
    warn: (...p) => send("warn", p),
    error: (...p) => send("error", p),
  };
}

function safeJson(v) {
  try {
    return JSON.stringify(v);
  } catch (e) {
    return String(v);
  }
}

module.exports = { start };
