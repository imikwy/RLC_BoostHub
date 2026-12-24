// @ts-check
"use strict";

const fs = require("fs");
const path = require("path");
const { fill } = require("./fill");
const { EventBus } = require("./events");
const { HookRegistry } = require("./hooks");
const { ServiceRegistry } = require("./services");
const { SettingsRegistry, SECRET_SET } = require("./settings");
const { PluginManager } = require("./plugins");
const { JsonFile, SaveStore } = require("./storage");
const { Career } = require("./career");

/**
 * The kernel: one object that owns every part of the system and hands each plugin its context.
 * It does not know Electron or the game: those are attached by the boot code (boot/main.js) and the
 * game adapter, so the kernel can be tested on its own.
 */

const CORE_SETTINGS = [
  {
    key: "openKey",
    type: "select",
    default: "F10",
    section: "controls",
    label: { de: "Taste für das BoostHub-Menü", en: "Key for the BoostHub menu" },
    options: ["F6", "F7", "F8", "F9", "F10", "F11"].map((k) => ({ value: k, label: k })),
  },
  {
    key: "lite",
    type: "boolean",
    default: false,
    section: "general",
    label: { de: "Leistungsmodus", en: "Performance mode" },
    description: {
      de: "Für schwächere PCs: ohne Unschärfe, Schatten und Animationen. Die Bots haben ihren eigenen Schalter (Bots › Leichte Bots); auf «Automatisch» werden sie mit dem Leistungsmodus mindestens leicht.",
      en: "For slower PCs: no blur, shadows or animations. The bots have their own switch (Bots › Light bots); on \"Automatic\" the performance mode makes them at least light.",
    },
  },
  {
    key: "launcherButton",
    type: "boolean",
    default: true,
    section: "controls",
    label: { de: "BoostHub-Knopf im Spiel anzeigen", en: "Show the BoostHub button in the game" },
  },
  {
    key: "gamepad",
    type: "boolean",
    default: true,
    section: "controls",
    label: { de: "Controller-Steuerung im Menü", en: "Controller support in the menu" },
    description: {
      de: "Stick/Steuerkreuz bewegt, ✕/A wählt, ○/B zurück, L1/R1 wechselt den Bereich, L2/R2 den Tab, Options/Start öffnet das Menü.",
      en: "Stick/D-pad moves, ✕/A selects, ○/B goes back, L1/R1 switch section, L2/R2 switch tab, Options/Start opens the menu.",
    },
  },
  {
    key: "autoUpdate",
    type: "boolean",
    default: true,
    section: "updates",
    label: { de: "Automatische Updates", en: "Automatic updates" },
    description: {
      de: "Schaut beim Start auf GitHub nach einer neuen BoostHub-Version, lädt nur die geänderten Teile (einzelne Plugins, Bilder, System) und spielt sie ein, bevor Rocket League öffnet. Spielstände und Einstellungen bleiben. Aus: BoostHub fragt GitHub nur, wenn du «Jetzt prüfen» drückst.",
      en: "Looks on GitHub for a new BoostHub version at the start, downloads only the parts that changed (single plugins, pictures, system) and puts them in before Rocket League opens. Saves and settings stay. Off: BoostHub only asks GitHub when you press \"Check now\".",
    },
  },
  {
    key: "updateBetas",
    type: "boolean",
    default: true,
    section: "updates",
    label: { de: "Auch Beta-Versionen", en: "Beta versions too" },
    description: {
      de: "Neue Sachen früher, dafür noch nicht ganz fertig. Aus: nur fertige Versionen.",
      en: "New things sooner, but not quite finished yet. Off: finished versions only.",
    },
  },
  {
    key: "updateCheck",
    type: "action",
    action: "selfUpdate.check",
    section: "updates",
    label: { de: "Nach Updates suchen", en: "Look for updates" },
    button: { de: "Jetzt prüfen", en: "Check now" },
  },
  {
    key: "updateAccess",
    type: "action",
    action: "selfUpdate.state",
    card: "access",
    section: "updates",
    label: { de: "Vorabzugang", en: "Early access" },
    description: {
      de: "Manche Versionen gibt es zuerst nur mit einem Zugangscode, zum Beispiel für Supporter. Einmal eingeben, danach kommen sie wie jedes andere Update.",
      en: "Some versions are first for people with an access code only, supporters for example. Enter it once, after that they come like any other update.",
    },
    button: { de: "Code eingeben", en: "Enter a code" },
  },
  {
    key: "debug",
    type: "boolean",
    default: false,
    section: "advanced",
    requiresRestart: true,
    label: { de: "Ausführliches Log", en: "Detailed log" },
  },
];

class Kernel {
  /**
   * @param {{
   *   coreVersion: string,
   *   gameVersion?: string,
   *   dataDir: string,
   *   pluginDirs: { path: string, source: string }[],
   *   logger: import("./logger").Logger,
   * }} opts
   */
  constructor(opts) {
    this.version = opts.coreVersion;
    this.gameVersion = opts.gameVersion || "";
    this.dataDir = opts.dataDir;
    this.rootLog = opts.logger;
    this.log = opts.logger.child("core");

    this.events = new EventBus({ logger: this.rootLog.child("events") });
    this.hooks = new HookRegistry({ logger: this.rootLog.child("hooks") });
    this.services = new ServiceRegistry({ events: this.events });
    this.career = new Career(this);
    /** the game adapter, attached by the boot code; null in tests */
    this.game = null;
    /** the game's language (set by the boot); "en" until then and in tests */
    /** @type {(() => string)|null} */
    this.language = null;
    /** an English text in another language: language packs, core tables, the game's pack (set by the boot) */
    /** @type {((en: string, code: string) => string|null)|null} */
    this.lookup = null;

    this.settingsFile = new JsonFile(path.join(this.dataDir, "settings.json"), { values: {} });
    this.settings = new SettingsRegistry({
      file: this.settingsFile,
      events: this.events,
      getState: () => this.currentState(),
      logger: this.log,
    });
    this.settings.define("core", CORE_SETTINGS, { name: "BoostHub", core: true });

    /** @type {Map<string, Map<string, Function>>} target -> action -> handler */
    this.actions = new Map();
    /** @type {Map<string, Function>} hook prefix -> definer, e.g. "engine" -> define "engine:advance" */
    this.hookResolvers = new Map();

    this.plugins = new PluginManager({
      coreVersion: this.version,
      gameVersion: this.gameVersion,
      dirs: opts.pluginDirs,
      state: new JsonFile(path.join(this.dataDir, "plugins.json"), { enabled: {} }),
      logger: this.log,
      createContext: (rec) => this.createContext(rec),
      disposeOwner: (id) => this.disposeOwner(id),
    });

    this._registerCoreActions();
  }

  /** The career that is loaded right now (or null). */
  currentState() {
    return this.game ? this.game.state() : null;
  }

  /** "player" | "manager" | null @param {any} [state] */
  careerType(state) {
    return this.game ? this.game.careerType(state || this.currentState()) : null;
  }

  /**
   * Let a prefix define hook points on demand: "engine:advance" asks the "engine" resolver.
   * @param {string} prefix @param {(name: string) => import("./hooks").HookTarget|null} resolver
   */
  addHookResolver(prefix, resolver) {
    this.hookResolvers.set(prefix, resolver);
  }

  /** Make sure a hook point exists (defining it through its prefix if needed). @param {string} id */
  /**
   * One function can have two names (a game file's top-level function and the same function in its exports):
   * both names lead to one hook point, so a handler runs once for every caller.
   * @param {string} id
   */
  canonicalHook(id) {
    for (const fn of this.hookAliases || []) {
      const to = fn(id);
      if (to) return to;
    }
    return id;
  }

  /** @param {(id: string) => string | null} fn */
  addHookAlias(fn) {
    (this.hookAliases = this.hookAliases || []).push(fn);
  }

  ensureHook(id) {
    id = this.canonicalHook(id);
    if (this.hooks.has(id)) return true;
    const i = id.indexOf(":");
    const resolver = i > 0 ? this.hookResolvers.get(id.slice(0, i)) : null;
    const target = resolver ? resolver(id.slice(i + 1)) : null;
    if (!target) return false;
    this.hooks.define(id, target);
    return true;
  }

  /** Discover, check and start the plugins. */
  start() {
    this.plugins.discover();
    this.plugins.resolve();
    this.plugins.activateAll();
    const list = this.plugins.list();
    const active = list.filter((p) => p.status === "active").length;
    const failed = list.filter((p) => p.status === "error");
    this.log.info(`core ${this.version} started: ${active} plugin(s) active, ${failed.length} with problems`);
    for (const p of failed) this.log.warn(`plugin "${p.id}": ${p.problems.join("; ")}`);
    this.events.emit("core:started", { plugins: list });
  }

  stop() {
    this.events.emit("core:stopping", {});
    this.plugins.deactivateAll();
    try {
      this.settingsFile.save();
    } catch (e) {
      this.log.error("could not write the settings:", e);
    }
  }

  /** Remove everything a plugin registered. @param {string} owner */
  disposeOwner(owner) {
    this.events.offOwner(owner);
    this.hooks.removeOwner(owner);
    this.services.removeOwner(owner);
    this.actions.delete(owner);
    this.career.removeOwner(owner);
  }

  /**
   * Register something the game window can ask for.
   * @param {string} target "core" or a plugin id
   * @param {string} name
   * @param {(payload: any) => any} fn
   */
  /**
   * @param {string} target @param {string} name @param {(payload: any) => any} fn
   * @param {{ duringMatch?: boolean, saves?: boolean }} [opts] duringMatch: may run while a match is being played;
   *   saves: it changes the career, which goes to disk once it worked (the game itself only saves with its own steps,
   *   and not when it is closed)
   */
  registerAction(target, name, fn, opts = {}) {
    const map = this.actions.get(target) || new Map();
    map.set(name, { fn, duringMatch: !!opts.duringMatch, saves: !!opts.saves });
    this.actions.set(target, map);
  }

  /** Is a match being played right now (the game locks the career meanwhile)? */
  matchRunning() {
    return !!(this.game && typeof this.game.matchRunning === "function" && this.game.matchRunning());
  }

  /**
   * Called by the bridge when the game window asks for something.
   * @param {string} target @param {string} name @param {any} payload
   */
  async invoke(target, name, payload) {
    const entry = this.actions.get(target)?.get(name);
    if (!entry) throw new Error(`unknown action ${target}.${name}`);
    // the game locks the career during a match: plugin actions wait for it, unless they are made for it
    if (!entry.duringMatch && this.matchRunning()) throw new Error(`locked: ${target}.${name} is not available during a match`);
    const out = await entry.fn(payload);
    if (entry.saves && out !== false && !(out && out.ok === false)) this.saveCareer();
    return out;
  }

  /** The career to disk, now: after something the user did. Not during a match (the game saves around it itself). */
  saveCareer() {
    try {
      if (!this.game || typeof this.game.save !== "function" || this.matchRunning() || !this.currentState()) return false;
      return this.game.save();
    } catch (e) {
      this.rootLog.write("warn", "core", ["the career could not be saved:", e]);
      return false;
    }
  }

  /** Send an event to the game window. @param {string} name @param {any} data */
  push(name, data) {
    this.events.emit("ui:push", { name, data });
  }

  /**
   * A text in the game's language, the same way the window's ctx.t works: a text with its languages
   * ({ de, en, ... }) or a plain string, {name} filled from vars. A language without its own entry is looked
   * up by the English text (language packs, the core's tables, the game's own pack: kernel.lookup, set by the
   * boot), else the English stays.
   * @param {any} text @param {Record<string, any>} [vars] @param {string} [lang] another language than the game's
   */
  t(text, vars, lang) {
    const code = lang || (typeof this.language === "function" ? this.language() : "en") || "en";
    let s;
    if (text && typeof text === "object") {
      const en = typeof text.en === "string" ? text.en : null;
      s = text[code] ?? (en != null && code !== "en" && this.lookup ? this.lookup(en, code) : null) ?? en ?? Object.values(text)[0] ?? "";
    } else s = text == null ? "" : String(text);
    return fill(s, vars);
  }

  /**
   * Everything a plugin gets. One object, the same shape for every plugin.
   * @param {import("./plugins").PluginRecord} rec
   */
  createContext(rec) {
    const kernel = this;
    const id = rec.id;
    const m = rec.manifest;
    const log = this.rootLog.child(id);
    if (m.settings.length) this.settings.define(id, m.settings, { name: m.name, title: m.title || null, version: m.version });
    else this.settings.owners.set(id, { name: m.name, title: m.title || null, version: m.version });

    /** may this plugin act on that career? */
    const runsFor = (/** @type {any} */ state) => {
      const type = kernel.careerType(state);
      return !type || m.careers.includes(type);
    };

    let defaultStore = /** @type {SaveStore|null} */ (null);
    let dataFile = /** @type {JsonFile|null} */ (null);

    const hookApi = (/** @type {"around"|"before"|"after"} */ kind) =>
      (/** @type {string} */ hookId, /** @type {Function} */ fn, /** @type {any} */ opts) => {
        hookId = kernel.canonicalHook(hookId);
        if (!kernel.ensureHook(hookId)) throw new Error(`unknown hook "${hookId}"`);
        // opts.anyCareer: also runs outside the plugin's careers (e.g. while a new career is being made)
        if (opts && opts.anyCareer) return kernel.hooks[kind](hookId, id, /** @type {any} */ (fn), opts);
        if (kind === "around") {
          return kernel.hooks.around(
            hookId,
            id,
            function (next, ...args) {
              // a manager-only plugin never touches a player career, and the other way round
              return runsFor(kernel.currentState()) ? fn.call(this, next, ...args) : next(...args);
            },
            opts
          );
        }
        const gated = function (/** @type {any[]} */ ...a) {
          // @ts-ignore
          if (runsFor(kernel.currentState())) return fn.apply(this, a);
        };
        return kernel.hooks[kind](hookId, id, gated, opts);
      };

    return {
      id,
      manifest: m,
      dir: rec.dir,
      /** a text in the game's language: ctx.t({ de, en }, { name }) (as in the window); lang: another language */
      t: (/** @type {any} */ text, /** @type {Record<string, any>} */ vars, /** @type {string} */ lang) => kernel.t(text, vars, lang),
      /** a folder for the plugin's own files, outside the install (data\rlc-core\plugins\<id>\), made when asked for */
      get filesDir() {
        const d = path.join(kernel.dataDir, "plugins", id);
        fs.mkdirSync(d, { recursive: true });
        return d;
      },
      version: m.version,
      core: { version: kernel.version, gameVersion: kernel.gameVersion },
      log,

      events: {
        on: (/** @type {string} */ name, /** @type {any} */ fn) => kernel.events.on(name, fn, { owner: id }),
        once: (/** @type {string} */ name, /** @type {any} */ fn) => kernel.events.once(name, fn, { owner: id }),
        emit: (/** @type {string} */ name, /** @type {any} */ payload) => kernel.events.emit(name, payload),
      },

      hooks: {
        around: hookApi("around"),
        before: hookApi("before"),
        after: hookApi("after"),
        has: (/** @type {string} */ hookId) => kernel.ensureHook(hookId),
        /** the hook point a name leads to ("engine:x" and "league:x" are one point when they are one function) */
        canonical: (/** @type {string} */ hookId) => kernel.canonicalHook(hookId),
      },

      settings: {
        get: (/** @type {string} */ key, /** @type {any} */ state) => kernel.settings.get(id, key, state),
        set: (/** @type {string} */ key, /** @type {any} */ value, /** @type {any} */ state) => kernel.settings.set(id, key, value, state),
        all: (/** @type {any} */ state) => kernel.settings.all(id, state),
        define: (/** @type {any[]} */ defs) => kernel.settings.define(id, defs),
        onChange: (/** @type {Function} */ fn) => kernel.events.on(`settings:changed:${id}`, /** @type {any} */ (fn), { owner: id }),
        /** a core setting, read only (e.g. "lite", the menu's performance mode) */
        core: (/** @type {string} */ key) => kernel.settings.get("core", key),
      },

      /** career data: ctx.store.get(state) is this plugin's box in the save */
      store: {
        define(/** @type {any} */ schema) {
          defaultStore = new SaveStore(id, schema, { logger: log });
          return defaultStore;
        },
        get(/** @type {any} */ state) {
          defaultStore = defaultStore || new SaveStore(id, {}, { logger: log });
          return defaultStore.get(state || kernel.currentState());
        },
        has(/** @type {any} */ state) {
          defaultStore = defaultStore || new SaveStore(id, {}, { logger: log });
          return defaultStore.has(state || kernel.currentState());
        },
      },

      /**
       * global data of the plugin (not tied to a career), saved as JSON in data\rlc-core\plugins\<id>.json:
       * get() (or load()) gives the object to change in place, save() writes it a moment later, saveNow() at once
       */
      get data() {
        dataFile = dataFile || new JsonFile(path.join(kernel.dataDir, "plugins", `${id}.json`), {});
        const file = /** @type {JsonFile} */ (dataFile);
        return {
          get: () => file.load(),
          load: () => file.load(),
          save: () => file.saveSoon(),
          saveNow: () => file.save(),
        };
      },

      services: {
        provide(/** @type {string} */ name, /** @type {any} */ impl) {
          if (!m.provides.includes(name)) throw new Error(`add "${name}" to "provides" in plugin.json first`);
          kernel.services.provide(name, id, impl);
        },
        get: (/** @type {string} */ name) => kernel.services.get(name),
        has: (/** @type {string} */ name) => kernel.services.has(name),
      },

      actions: {
        /** opts.duringMatch: the action may run while a match is played (it must not change the career then);
         *  opts.saves: the action changes the career, the core saves it when it worked */
        register: (/** @type {string} */ name, /** @type {(payload: any) => any} */ fn, /** @type {{ duringMatch?: boolean, saves?: boolean }} */ opts) =>
          kernel.registerAction(id, name, fn, opts),
      },

      ui: {
        push: (/** @type {string} */ name, /** @type {any} */ data) => kernel.push(`${id}:${name}`, data),
        /**
         * Give the game window a small, plain view of this plugin's data with every snapshot (the window reads it
         * with ctx.snapshot()). fn(state) runs each time the game sends its state to the window, only in the
         * plugin's careers; keep it small and fast. Returns a remover.
         */
        snapshot: (/** @type {(state: any) => any} */ fn) => {
          if (typeof fn !== "function") throw new TypeError("ctx.ui.snapshot needs a function");
          return kernel.events.on(
            "game:snapshot",
            (/** @type {any} */ p) => {
              const { state, core } = p || {};
              if (!state || !core || !core.plugins || !runsFor(state)) return;
              try {
                const v = fn(state);
                if (v !== undefined) core.plugins[id] = v;
              } catch (e) {
                log.warn("snapshot data failed:", e);
              }
            },
            { owner: id }
          );
        },
      },

      game: {
        state: () => kernel.currentState(),
        careerType: (/** @type {any} */ state) => kernel.careerType(state),
        runsFor,
        save: () => (kernel.game ? kernel.game.save() : false),
        /** a top-level value of a game file ("main", "league", "titles", "events", "world", "season-history") */
        get: (/** @type {string} */ scope, /** @type {string} */ name) => (kernel.game ? kernel.game.scopeGet(scope, name) : undefined),
        /** replace a top-level variable of a game file (prefer hooks for functions: they are undone when the plugin stops) */
        set: (/** @type {string} */ scope, /** @type {string} */ name, /** @type {any} */ value) => {
          if (!kernel.game) throw new Error("no game");
          kernel.game.scopeSet(scope, name, value);
        },
        scopes: () => (kernel.game ? Object.keys(kernel.game.scopes).filter((s) => !!kernel.game.scopes[s]) : []),
        /** the game's language ("de", "en", ... or a language pack's code) */
        language: () => (typeof kernel.language === "function" ? kernel.language() : "en"),
        /** is a match being played right now? */
        matchRunning: () => kernel.matchRunning(),
        /** saves in the folder of which nothing can be read any more: [{ id, why }] */
        unreadableSaves: () => (kernel.game && kernel.game.saves ? kernel.game.saves.unreadable() : []),
      },

      /** the career as one system: mail, news, posts, money, morale, player condition and shared modifiers */
      career: kernel.career.forPlugin(id, runsFor),
    };
  }

  /** the plugin list, with what each running plugin changes now: game functions, its actions, career effects */
  pluginsWithUse() {
    /** @type {Map<string, Set<string>>} */
    const hooked = new Map();
    for (const point of this.hooks.list()) {
      for (const h of point.handlers) {
        if (!hooked.has(h.owner)) hooked.set(h.owner, new Set());
        hooked.get(h.owner)?.add(point.id);
      }
    }
    /** @type {Map<string, { kind: string, label: string }[]>} */
    const effects = new Map();
    for (const [kind, list] of this.career ? this.career.mods : []) {
      for (const e of list) {
        if (!effects.has(e.owner)) effects.set(e.owner, []);
        effects.get(e.owner)?.push({ kind, label: e.label || "" });
      }
    }
    return this.plugins.list().map((p) => ({
      ...p,
      use: {
        hooks: [...(hooked.get(p.id) || [])].sort(),
        actions: [...(this.actions.get(p.id)?.keys() || [])].sort(),
        effects: effects.get(p.id) || [],
      },
    }));
  }

  _registerCoreActions() {
    // the core's own actions never touch a career: they work during a match too
    const a = (/** @type {string} */ name, /** @type {(p: any) => any} */ fn) => this.registerAction("core", name, fn, { duringMatch: true });

    a("overview", () => ({
      version: this.version,
      gameVersion: this.gameVersion,
      restartNeeded: this.plugins.restartNeeded,
      career: this.currentState() ? { type: this.careerType() } : null,
      plugins: this.plugins.list(),
      settings: this.settings.describe(),
      hooks: this.hooks.list(),
      services: this.services.list(),
      game: this.game ? this.game.status() : null,
    }));
    // for plugin authors: which top-level names a game file has (typeof each), e.g. { scope: "league", names: ["finishDuel"] }
    a("game.names", (p) => {
      const game = this.game;
      if (!game || !p || !Array.isArray(p.names)) return {};
      return Object.fromEntries(p.names.map((/** @type {string} */ n) => [n, typeof game.scopeGet(String(p.scope || "main"), n)]));
    });
    a("settings.describe", () => this.settings.describe());
    a("settings.set", (p) => {
      const v = this.settings.set(p.owner, p.key, p.value);
      if (this.settings.def(p.owner, p.key).scope === "save") this.saveCareer();
      return this.settings.def(p.owner, p.key).secret ? (v ? SECRET_SET : "") : v;
    });
    a("settings.reset", (p) => {
      const v = this.settings.reset(p.owner, p.key);
      if (this.settings.def(p.owner, p.key).scope === "save") this.saveCareer();
      return v;
    });
    a("plugins.list", () => this.pluginsWithUse());
    a("plugins.setEnabled", (p) => {
      const r = this.plugins.setEnabled(p.id, p.enabled);
      return { restartNeeded: true, alsoOn: r.alsoOn, alsoOff: r.alsoOff };
    });
    a("log.tail", (p) => this.rootLog.tail((p && p.n) || 200));
    a("log.write", (p) => {
      const lvl = ["debug", "info", "warn", "error"].includes(p && p.level) ? p.level : "info";
      this.rootLog.write(lvl, `ui/${(p && p.scope) || "core"}`, [String((p && p.msg) || "")]);
      return true;
    });
  }
}

module.exports = { Kernel, CORE_SETTINGS };
