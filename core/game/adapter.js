// @ts-check
"use strict";

const { objectTarget } = require("../kernel/hooks");
const { guardSaves } = require("./saves");
const { guardWalkovers } = require("./walkover");

/**
 * Everything the core knows about the game's main process lives here, and only here.
 * When a game update renames something, this is the one file to fix.
 *
 * Hook prefixes it offers to plugins:
 *   "engine:<name>"  a function exported by the game engine (engine/league.js), e.g. "engine:advance"
 *   "main:<name>"    a top-level function of the game's main.js, e.g. "main:playMatch"
 *   "league:<name>"  a top-level function inside engine/league.js (also changes the engine's own inner calls)
 *   "titles:<name>", "events:<name>", "world:<name>", "season-history:<name>"  the same for those engine files
 *
 * Game events it emits (payloads always carry `state`, the career):
 *   game:career-loaded   a career was loaded (or another one replaced it)
 *   game:career-closed   back to the main menu
 *   game:day-advanced    the calendar moved on
 *   game:match-starting  a match is about to be played in Rocket League
 *   game:match-finished  the match is over (payload.ok = false if it failed)
 *   game:snapshot        the game sends its state to the window: add your data to payload.snapshot
 */

/** The game parts the core relies on. `required: false` = the core works without it, with less. */
const PROBES = [
  { id: "engine:advance", required: true, what: "calendar advance" },
  { id: "main:snapshot", required: true, what: "state sent to the window" },
  { id: "main:playMatch", required: false, what: "match start" },
  { id: "main:writeSave", required: false, what: "save writing" },
];

class GameAdapter {
  /**
   * @param {{
   *   kernel: import("../kernel/kernel").Kernel,
   *   scopes: Record<string, ((code: string, value?: any) => any)|undefined>,
   *   engine: any,
   *   logger: any,
   * }} opts
   */
  constructor(opts) {
    this.kernel = opts.kernel;
    this.scopes = opts.scopes;
    this.engine = opts.engine;
    this.log = opts.logger;
    /** @type {any} */
    this.lastState = null;
    /** @type {Record<string, boolean>} */
    this.probes = {};
  }

  attach() {
    const k = this.kernel;
    k.game = this;
    k.addHookResolver("engine", (name) =>
      this.engine && typeof this.engine[name] === "function" ? objectTarget(this.engine, name, `engine ${name}`) : null
    );
    for (const scope of Object.keys(this.scopes).filter((s) => !!this.scopes[s])) {
      k.addHookResolver(scope, (name) => this.scopeTarget(scope, name));
    }
    // "engine:x" is the exported copy of league's top-level x: one function, one hook point ("league:x"),
    // which changes the inner calls and the exported copy together
    k.addHookAlias((id) => {
      if (!id.startsWith("engine:") || !this.scopes.league || !this.engine) return null;
      const name = id.slice(7);
      return this.linked("league", name) ? "league:" + name : null;
    });

    for (const p of PROBES) {
      let ok = false;
      try {
        ok = k.ensureHook(p.id);
      } catch (e) {
        ok = false;
      }
      this.probes[p.id] = ok;
      if (!ok) this.log[p.required ? "error" : "warn"](`game part not found: ${p.id} (${p.what})`);
    }
    this._wire();
    return this;
  }

  _wire() {
    const k = this.kernel;
    if (this.probes["engine:advance"]) {
      // A day the game itself fails on: its window swallows the error and stays on the same date, so without this
      // line nobody could tell why ("it won't let me advance"). The game still gets its error.
      k.hooks.around(k.canonicalHook("engine:advance"), "core", (next, ...args) => {
        const from = args[0] && args[0].currentDate;
        try {
          return next(...args);
        } catch (e) {
          this.log.error(`advance failed: the day after ${from} could not be worked out (now ${args[0] && args[0].currentDate}):`, e);
          throw e;
        }
      }, { priority: 1e6 });
      k.hooks.after(k.canonicalHook("engine:advance"), "core", (_result, args) => {
        const state = args[0];
        // a calendar step that stops on the same day is hard to see from outside: say why, and which fixture holds it
        try {
          const r = /** @type {any} */ (_result);
          if (r && r.stopped && r.stopped !== "day") {
            const f = r.fixtureId != null && state && Array.isArray(state.fixtures) ? state.fixtures.find((x) => x && x.id === r.fixtureId) : null;
            const what = f ? ` fixture ${f.id} ${f.date} ${f.homeId}-${f.awayId} kind ${f.kind || "-"} event ${f.eventId == null ? "-" : f.eventId} played ${!!f.played}` : "";
            this.log.info(`advance stopped: ${r.stopped} on ${state && state.currentDate}${what}`);
          }
        } catch (e) {
          /* a log line only */
        }
        if (state && typeof state === "object") k.events.emit("game:day-advanced", { state });
      }, { priority: -1000 });
    }
    if (this.probes["main:snapshot"]) {
      // a career that was just loaded is announced before its first picture is taken: what the plugins bring along
      // (the names on Y, for one) is in it then, and not only in the next one
      k.hooks.before("main:snapshot", "core", () => this._checkCareer(), { priority: 1e6 });
      // runs last (lowest priority) so it sees the snapshot after every plugin
      k.hooks.after("main:snapshot", "core", (snapshot) => {
        this._checkCareer();
        if (snapshot && typeof snapshot === "object") {
          const state = this.state();
          const extra = { version: k.version, career: state ? { type: this.careerType(state) } : null, plugins: {} };
          k.events.emit("game:snapshot", { snapshot, state, core: extra });
          snapshot.rlcCore = extra;
        }
        return snapshot;
      }, { priority: -1000 });
    }
    if (this.probes["main:playMatch"]) {
      k.hooks.around("main:playMatch", "core", (next, ...args) => {
        const state = this.state();
        k.events.emit("game:match-starting", { state, args });
        let out;
        try {
          out = next(...args);
        } catch (e) {
          k.events.emit("game:match-finished", { state, ok: false, error: String(e) });
          throw e;
        }
        Promise.resolve(out).then(
          (result) => k.events.emit("game:match-finished", { state: this.state(), ok: true, result }),
          (e) => k.events.emit("game:match-finished", { state: this.state(), ok: false, error: String(e) })
        );
        return out;
      }, { priority: 1000 });
    }
    if (this.scopes.league && !guardWalkovers(k, (name) => this.scopeGet("league", name), this.log)) this.log.debug("the game's match simulation was not found: a team without players may stop a day");
    this.saves = guardSaves(k, (name) => this.scopeGet("main", name), this.log);
    if (!this.sponsorsForPlayers()) this.log.debug("the game's sponsor call was not found: a player may not be able to accept offers");
  }

  /** Notice when the loaded career changes. */
  _checkCareer() {
    const state = this.state();
    if (state === this.lastState) return;
    const before = this.lastState;
    this.lastState = state;
    if (state) this.kernel.events.emit("game:career-loaded", { state, type: this.careerType(state) });
    else if (before) this.kernel.events.emit("game:career-closed", {});
  }

  /**
   * The game writes sponsor offers to a player and its engine pays the fee into their own wallet, but the window call
   * in front of it turns every player away ("That is the manager's call."). This one asks the engine for both.
   */
  sponsorsForPlayers() {
    const ipc = this.scopeGet("main", "ipcMain");
    const accept = this.engine && this.engine.acceptMediaOffer;
    if (!ipc || typeof ipc.removeHandler !== "function" || typeof accept !== "function") return false;
    ipc.removeHandler("accept-media-offer");
    ipc.handle("accept-media-offer", (/** @type {any} */ _event, /** @type {any} */ msg) => {
      const state = this.state();
      const snapshot = this.scopeGet("main", "snapshot");
      if (!state) return { ok: false, error: "No career." };
      // (looked up now: a plugin may have hooked it since)
      const r = this.engine.acceptMediaOffer(state, Number(msg && msg.id));
      if (r && r.ok) this.save();
      return { ...r, ...(typeof snapshot === "function" ? snapshot() : null) };
    });
    return true;
  }

  /** Is a match being played? The game then refuses window calls (its MATCH_SAFE list) and so does the core. */
  matchRunning() {
    const s = this.state();
    return !!(s && s.pendingMatch != null);
  }

  /**
   * Let a window channel through the game's match lock; the core then decides per action.
   * @param {string} channel
   */
  allowDuringMatch(channel) {
    const safe = this.scopeGet("main", "MATCH_SAFE");
    if (safe && typeof safe.add === "function") {
      safe.add(channel);
      return true;
    }
    this.log.warn("the game's match lock was not found: window calls may fail during a match");
    return false;
  }

  /** The loaded career, or null. */
  state() {
    try {
      const s = this.scopes.main ? this.scopes.main("typeof state === 'undefined' ? null : state") : null;
      return s && typeof s === "object" ? s : null;
    } catch (e) {
      return null;
    }
  }

  /** @param {any} state */
  careerType(state) {
    if (!state || typeof state !== "object") return null;
    return state.mode === "player" ? "player" : "manager";
  }

  /** Ask the game to write the loaded career to disk. */
  save() {
    const fn = this.scopeGet("main", "saveState");
    if (typeof fn !== "function") return false;
    fn();
    return true;
  }

  /**
   * A hook target for a top-level function inside a game file.
   * @param {string} scope @param {string} name
   */
  scopeTarget(scope, name) {
    if (!/^[A-Za-z_$][\w$]*$/.test(name)) return null;
    if (typeof this.scopeGet(scope, name) !== "function") return null;
    // (a scope name may contain "-": hook ids are "<scope>:<name>")
    return {
      label: `${scope} ${name}`,
      get: () => this.scopeGet(scope, name),
      set: (/** @type {any} */ fn) => this.scopeSet(scope, name, fn),
    };
  }

  /** @param {string} scope @param {string} name */
  scopeGet(scope, name) {
    const run = this.scopes[scope];
    if (!run || !/^[A-Za-z_$][\w$]*$/.test(name)) return undefined;
    try {
      return run(`typeof ${name} === 'undefined' ? undefined : ${name}`);
    } catch (e) {
      return undefined;
    }
  }

  /**
   * Replace a top-level variable of a game file. A function that the file also exports is replaced there
   * too (other game files call it through the exports), so every caller sees the same thing.
   * @param {string} scope @param {string} name @param {any} value
   */
  scopeSet(scope, name, value) {
    const run = this.scopes[scope];
    if (!run || !/^[A-Za-z_$][\w$]*$/.test(name)) throw new Error(`can't change ${scope}.${name}`);
    const linked = this.linked(scope, name);
    run(`${name} = __v`, value);
    if (linked) {
      const exp = this.exportsOf(scope);
      if (exp) exp[name] = value;
    }
  }

  /** the exports object of a game file (league: the engine) */
  exportsOf(/** @type {string} */ scope) {
    if (scope === "league" && this.engine) return this.engine;
    const run = this.scopes[scope];
    if (!run || scope === "main") return null;
    try {
      const exp = run("typeof module === 'object' && module ? module.exports : undefined");
      return exp && typeof exp === "object" ? exp : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Does the file export its top-level function under the same name? Decided the first time it is asked
   * (before anything is wrapped) and remembered.
   * @param {string} scope @param {string} name
   */
  linked(scope, name) {
    this.links = this.links || new Map();
    const key = scope + ":" + name;
    if (!this.links.has(key)) {
      const exp = this.exportsOf(scope);
      const fn = this.scopeGet(scope, name);
      this.links.set(key, !!(exp && typeof fn === "function" && Object.prototype.hasOwnProperty.call(exp, name) && exp[name] === fn));
    }
    return /** @type {boolean} */ (this.links.get(key));
  }

  status() {
    return {
      probes: PROBES.map((p) => ({ ...p, ok: !!this.probes[p.id] })),
      scopes: Object.keys(this.scopes).filter((s) => !!this.scopes[s]),
      engine: !!this.engine,
      career: this.state() ? this.careerType(this.state()) : null,
    };
  }
}

module.exports = { GameAdapter, PROBES };
