// @ts-check
"use strict";

const { coreBox } = require("./storage");

/**
 * Every setting of the core and of every plugin, declared in one format.
 * The settings page draws itself from these declarations: a plugin never builds its own settings screen.
 *
 *   { key: "volume", type: "number", default: 80, min: 0, max: 100, step: 5,
 *     label: { de: "Lautstärke", en: "Volume" }, scope: "global" }
 *
 * Types: boolean, number, select (options), text, color, action (a button that calls one of the plugin's actions;
 *        it stores nothing: { key: "rerun", type: "action", action: "open", button: { de, en } }; with
 *        confirm: { title, text, yes } (each { de, en }) the page asks before it calls the action).
 * Scope: "global" (one value for the whole game) or "save" (each career has its own value,
 *        stored in the career save).
 */

const TYPES = new Set(["boolean", "number", "select", "text", "color", "action"]);
/** an action name a button may call */
const ACTION_NAME = /^[A-Za-z][\w.-]{0,63}$/;

/**
 * @typedef {{
 *   key: string, type: string, default?: any, label?: any, description?: any,
 *   scope?: "global"|"save", options?: { value: any, label?: any }[],
 *   min?: number, max?: number, step?: number, section?: string,
 *   requiresRestart?: boolean, hidden?: boolean, secret?: boolean, action?: string, button?: any, confirm?: any, card?: string,
 *   showIf?: { key: string, is?: any },
 *   lockedBy?: { plugin: string, key: string, is?: any, whenValue?: any, unless?: { key: string, is?: any }, note?: any }
 * }} SettingDef
 * secret: a text the window never gets back (an API key): it shows a password field and only whether a value is set
 * action: (type "action") the plugin's action the button calls (default: the key); button: the button's label;
 *   confirm: { title, text, yes } the page asks first (for a button that changes something for good)
 * card: (type "action") the button opens a card of the core's window instead ("access": renderer/access-card.js)
 * showIf: the page lists this one only while the same owner's setting `key` is `is` (default true)
 * lockedBy: another plugin's setting overrides this one: while that plugin runs and its setting `key` is `is` (default
 *   true), and (with `whenValue`) this setting has that value, the page shows it dimmed and not changeable, with `note`
 *   beside it; not while that plugin's setting `unless.key` is `unless.is` (default true). The value stays as it is (switching the other setting off makes it count again).
 */

/** what the window sees instead of a secret that is set */
const SECRET_SET = "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022";

class SettingsRegistry {
  /**
   * @param {{ file: import("./storage").JsonFile, events?: import("./events").EventBus, getState?: () => any, logger?: any }} opts
   */
  constructor(opts) {
    this.file = opts.file;
    this.events = opts.events || null;
    this.getState = opts.getState || (() => null);
    this.log = opts.logger || null;
    /** @type {Map<string, Map<string, SettingDef>>} */
    this.defs = new Map();
    /** @type {Map<string, any>} owner -> display info */
    this.owners = new Map();
  }

  /**
   * Declare settings for an owner (the core, or a plugin id).
   * @param {string} owner
   * @param {SettingDef[]} defs
   * @param {any} [info] display info for the owner (name, ...)
   */
  define(owner, defs, info) {
    const map = this.defs.get(owner) || new Map();
    for (const raw of defs || []) {
      const def = normalise(raw);
      map.set(def.key, def);
    }
    this.defs.set(owner, map);
    if (info) this.owners.set(owner, info);
  }

  /** @param {string} owner */
  removeOwner(owner) {
    this.defs.delete(owner);
    this.owners.delete(owner);
  }

  /** @param {string} owner @param {string} key */
  def(owner, key) {
    const d = this.defs.get(owner)?.get(key);
    if (!d) throw new Error(`unknown setting ${owner}.${key}`);
    return d;
  }

  /**
   * Current value (or the default).
   * @param {string} owner @param {string} key @param {any} [state] career for "save" settings (default: the loaded one)
   */
  get(owner, key, state) {
    const d = this.def(owner, key);
    const stored = this._read(owner, d, state);
    return stored === undefined ? clone(d.default) : stored;
  }

  /** All values of an owner. @param {string} owner @param {any} [state] */
  all(owner, state) {
    const out = {};
    for (const [key, d] of this.defs.get(owner) || []) if (d.type !== "action") out[key] = this.get(owner, key, state);
    return out;
  }

  /**
   * Change a value. Invalid values are refused with an error.
   * @param {string} owner @param {string} key @param {any} value @param {any} [state]
   */
  set(owner, key, value, state) {
    const d = this.def(owner, key);
    const v = validate(d, value);
    const before = this.get(owner, key, state);
    if (d.scope === "save") {
      const box = coreBox(state || this.getState());
      if (!box) throw new Error(`"${key}" is a career setting: load a career first`);
      (box.settings[owner] = box.settings[owner] || {})[key] = v;
    } else {
      const data = this.file.load();
      data.values = data.values || {};
      (data.values[owner] = data.values[owner] || {})[key] = v;
      this.file.saveSoon();
    }
    if (this.events && JSON.stringify(before) !== JSON.stringify(v)) {
      // this one reaches the window: a secret goes out as "set" or not, never as the text
      const show = (/** @type {any} */ x) => (d.secret ? (x ? SECRET_SET : "") : x);
      this.events.emit("settings:changed", { owner, key, value: show(v), before: show(before), requiresRestart: !!d.requiresRestart });
      this.events.emit(`settings:changed:${owner}`, { key, value: v, before });
    }
    return v;
  }

  /** Put a setting back to its default. @param {string} owner @param {string} key @param {any} [state] */
  reset(owner, key, state) {
    return this.set(owner, key, this.def(owner, key).default, state);
  }

  /**
   * Everything the settings page needs, in one serialisable object.
   * @param {any} [state]
   */
  describe(state) {
    const hasCareer = !!(state || this.getState());
    return [...this.defs].map(([owner, map]) => ({
      owner,
      info: this.owners.get(owner) || { name: owner },
      settings: [...map.values()]
        .filter((d) => !d.hidden && this._shown(owner, map, d, state))
        .map((d) => ({
          ...d,
          value: d.scope === "save" && !hasCareer ? undefined : d.secret ? (this.get(owner, d.key, state) ? SECRET_SET : "") : this.get(owner, d.key, state),
          available: d.scope !== "save" || hasCareer,
          ...this._lock(owner, d, state),
        })),
    }));
  }

  /** showIf: does the settings page list it now? */
  _shown(owner, map, d, state) {
    const on = d.showIf;
    if (!on || typeof on !== "object" || !map.has(on.key)) return true;
    return this.get(owner, on.key, state) === (on.is === undefined ? true : on.is);
  }

  /** { locked, lockNote } while another plugin's setting overrides this one (lockedBy), else {} */
  _lock(owner, d, state) {
    const by = d.lockedBy;
    if (!by || typeof by !== "object" || !this.defs.has(by.plugin) || !this.defs.get(by.plugin).has(by.key)) return {};
    try {
      if (d.scope === "save" && !(state || this.getState())) return {};
      const want = by.is === undefined ? true : by.is;
      if (this.get(by.plugin, by.key, state) !== want) return {};
      const but = by.unless;
      if (but && this.defs.get(by.plugin).has(but.key) && this.get(by.plugin, but.key, state) === (but.is === undefined ? true : but.is)) return {};
      if (by.whenValue !== undefined && this.get(owner, d.key, state) !== by.whenValue) return {};
      return { locked: true, lockNote: by.note || null };
    } catch (e) {
      return {};
    }
  }

  /** @param {string} owner @param {SettingDef} d @param {any} state */
  _read(owner, d, state) {
    if (d.scope === "save") {
      const box = coreBox(state || this.getState(), false);
      return box?.settings?.[owner]?.[d.key];
    }
    return this.file.load().values?.[owner]?.[d.key];
  }
}

/** @param {SettingDef} raw @returns {SettingDef} */
function normalise(raw) {
  if (!raw || typeof raw.key !== "string" || !/^[a-zA-Z][\w.-]*$/.test(raw.key)) {
    throw new Error(`a setting needs a key made of letters, digits, "_", "-" or ".": ${JSON.stringify(raw)}`);
  }
  if (!TYPES.has(raw.type)) throw new Error(`setting "${raw.key}": unknown type "${raw.type}"`);
  const def = { scope: "global", section: "", ...raw };
  if (def.scope !== "global" && def.scope !== "save") throw new Error(`setting "${raw.key}": scope must be global or save`);
  if (def.type === "action") {
    // a button: it calls the plugin's action `action` (default: the key) and stores nothing
    def.action = def.action === undefined ? def.key : def.action;
    if (typeof def.action !== "string" || !ACTION_NAME.test(def.action)) throw new Error(`setting "${raw.key}": "action" must be the name of one of your actions`);
    if (def.scope !== "global") throw new Error(`setting "${raw.key}": a button has no career scope`);
    def.default = null;
    return def;
  }
  if (def.type === "select" && (!Array.isArray(def.options) || !def.options.length)) {
    throw new Error(`setting "${raw.key}": a select needs options`);
  }
  if (def.default === undefined) {
    def.default =
      def.type === "boolean" ? false
      : def.type === "number" ? def.min ?? 0
      : def.type === "select" ? /** @type {any[]} */ (def.options)[0].value
      : def.type === "color" ? "#ffffff"
      : "";
  }
  def.default = validate(def, def.default);
  return def;
}

/** @param {SettingDef} d @param {any} value */
function validate(d, value) {
  switch (d.type) {
    case "boolean":
      if (typeof value !== "boolean") throw new Error(`${d.key}: expected true or false`);
      return value;
    case "number": {
      const n = typeof value === "string" ? Number(value) : value;
      if (typeof n !== "number" || !Number.isFinite(n)) throw new Error(`${d.key}: expected a number`);
      if (d.min !== undefined && n < d.min) throw new Error(`${d.key}: at least ${d.min}`);
      if (d.max !== undefined && n > d.max) throw new Error(`${d.key}: at most ${d.max}`);
      return n;
    }
    case "select":
      if (!(d.options || []).some((o) => o.value === value)) throw new Error(`${d.key}: not one of the options`);
      return value;
    case "color":
      if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error(`${d.key}: expected a colour like #1a2b3c`);
      return value.toLowerCase();
    case "action":
      throw new Error(`${d.key}: a button has no value`);
    default:
      if (typeof value !== "string") throw new Error(`${d.key}: expected text`);
      return value;
  }
}

/** @param {any} v */
function clone(v) {
  return v === undefined || v === null || typeof v !== "object" ? v : JSON.parse(JSON.stringify(v));
}

module.exports = { SettingsRegistry, validate, normalise, SECRET_SET };
