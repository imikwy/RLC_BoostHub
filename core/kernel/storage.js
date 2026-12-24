// @ts-check
"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Storage has exactly two homes, so data never ends up duplicated in random places:
 *
 * 1. Global data (settings, things that are not about one career): JSON files in the core's data folder.
 *    JsonFile writes atomically (temp file + rename), so a crash never leaves a half-written file.
 *
 * 2. Career data: inside the career save, under one key, `state.rlcCore`:
 *
 *      state.rlcCore = {
 *        v: 1,
 *        settings: { "<owner>": { key: value } },          // settings with scope "save"
 *        plugins:  { "<plugin-id>": { v: 2, data: {...} } } // each plugin's own data
 *      }
 *
 *    The game writes the save, so plugin data is saved and loaded with the career for free.
 *    Every plugin gets only its own box, with a schema version and migrations.
 */

const SAVE_KEY = "rlcCore";
const SAVE_SCHEMA = 1;

/** Windows says no for a moment when a virus scanner or a sync tool has the file open */
const HELD = new Set(["EPERM", "EBUSY", "EACCES"]);

/** do a write, and again a moment later when the file was held @template T @param {() => T} fn @param {number} [tries] @returns {T} */
function again(fn, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (i >= tries || !HELD.has(/** @type {any} */ (e).code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * i);
    }
  }
}

class JsonFile {
  /** @param {string} file @param {any} [defaults] */
  constructor(file, defaults = {}) {
    this.file = file;
    this.defaults = defaults;
    /** @type {any} */
    this.data = null;
    /** @type {NodeJS.Timeout|null} */
    this.timer = null;
    /** the file on the disk is damaged: it never becomes the backup */
    this.damaged = false;
  }

  load() {
    if (this.data) return this.data;
    let data = null;
    for (const f of [this.file, this.file + ".bak"]) {
      let text = null;
      try {
        text = fs.readFileSync(f, "utf8");
        const v = JSON.parse(text.replace(/^\uFEFF/, ""));
        if (v && typeof v === "object" && !Array.isArray(v)) {
          data = v;
          break;
        }
      } catch (e) {
        /* try the backup, then the defaults */
      }
      if (f === this.file && text !== null) this.damaged = true;
    }
    if (this.damaged) {
      try {
        // whoever wants to rescue something by hand still can
        fs.copyFileSync(this.file, this.file + ".damaged");
      } catch (e) {
        /* a copy for the curious only */
      }
    }
    // a box the callers rely on and that is something else now starts empty
    for (const [k, v] of Object.entries(this.defaults || {})) if (data && v && typeof v === "object" && (!data[k] || typeof data[k] !== "object" || Array.isArray(data[k]) !== Array.isArray(v))) data[k] = clone(v);
    this.data = data || clone(this.defaults);
    return this.data;
  }

  /** Write now. */
  save() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.data) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    const text = JSON.stringify(this.data, null, 2);
    again(() => {
      // on the disk before it takes the old one's place: a power cut leaves zeros otherwise
      const fd = fs.openSync(tmp, "w");
      try {
        fs.writeSync(fd, text);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    });
    if (!this.damaged && fs.existsSync(this.file)) {
      try {
        fs.copyFileSync(this.file, this.file + ".bak");
      } catch (e) {
        /* ignore */
      }
    }
    again(() => fs.renameSync(tmp, this.file));
    this.damaged = false;
  }

  /** Write a little later; several changes in a row make one write. @param {number} [ms] */
  saveSoon(ms = 250) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      try {
        this.save();
      } catch (e) {
        /* reported by the next explicit save */
      }
    }, ms);
    if (this.timer.unref) this.timer.unref();
  }
}

/**
 * The `state.rlcCore` box of a career save.
 * @param {any} state
 * @param {boolean} [create]
 */
function coreBox(state, create = true) {
  if (!state || typeof state !== "object") return null;
  let box = state[SAVE_KEY];
  if (!box || typeof box !== "object") {
    if (!create) return null;
    box = state[SAVE_KEY] = { v: SAVE_SCHEMA, settings: {}, plugins: {} };
  }
  if (!box.settings || typeof box.settings !== "object") box.settings = {};
  if (!box.plugins || typeof box.plugins !== "object") box.plugins = {};
  return box;
}

/**
 * A plugin's data inside career saves, with a version and migrations.
 *
 *   const store = new SaveStore("my-plugin", {
 *     version: 2,
 *     defaults: () => ({ wins: 0, streak: 0 }),
 *     migrations: { 2: (data) => ({ ...data, streak: 0 }) },
 *   });
 *   store.get(state).wins++;
 */
class SaveStore {
  /**
   * @param {string} owner
   * @param {{ version?: number, defaults?: () => any, migrations?: Record<number, (data: any) => any> }} [schema]
   * @param {{ logger?: any }} [opts]
   */
  constructor(owner, schema = {}, opts = {}) {
    this.owner = owner;
    this.version = schema.version || 1;
    this.defaults = schema.defaults || (() => ({}));
    this.migrations = schema.migrations || {};
    this.log = opts.logger || null;
  }

  /** Does this career already have data of this plugin? @param {any} state */
  has(state) {
    const box = coreBox(state, false);
    return !!(box && box.plugins[this.owner]);
  }

  /**
   * The plugin's data object for this career (created and migrated if needed). Change it in place.
   * @param {any} state
   */
  get(state) {
    const box = coreBox(state);
    if (!box) throw new Error("no career loaded");
    let slot = box.plugins[this.owner];
    if (!slot || typeof slot !== "object" || !("data" in slot)) {
      slot = box.plugins[this.owner] = { v: this.version, data: this.defaults() };
      return slot.data;
    }
    if ((slot.v || 1) < this.version) this._migrate(slot);
    return slot.data;
  }

  /** Replace the whole data object. @param {any} state @param {any} data */
  set(state, data) {
    const box = coreBox(state);
    if (!box) throw new Error("no career loaded");
    box.plugins[this.owner] = { v: this.version, data };
  }

  /** Forget this plugin's data for a career. @param {any} state */
  clear(state) {
    const box = coreBox(state, false);
    if (box) delete box.plugins[this.owner];
  }

  /** @param {{ v: number, data: any }} slot */
  _migrate(slot) {
    const from = slot.v || 1;
    for (let v = from + 1; v <= this.version; v++) {
      const step = this.migrations[v];
      if (!step) continue;
      try {
        const out = step(slot.data);
        if (out !== undefined) slot.data = out;
      } catch (e) {
        if (this.log) this.log.error(`migration of "${this.owner}" to v${v} failed:`, e);
        throw e;
      }
    }
    slot.v = this.version;
  }
}

/** @param {any} v */
function clone(v) {
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

module.exports = { JsonFile, again, SaveStore, coreBox, SAVE_KEY, SAVE_SCHEMA, clone };
