// @ts-check
"use strict";

/**
 * One place that changes game functions.
 *
 * Other mods each wrap game functions on their own, so two mods wrapping the same function
 * stack up in a random order and break each other. Here a game function is wrapped exactly once
 * (by a dispatcher), and every plugin adds a handler to that dispatcher's chain:
 *
 *   hooks.around("engine.advance", "my-plugin", (next, state, ...rest) => {
 *     const result = next(state, ...rest);   // the game (and lower-priority handlers)
 *     return result;
 *   });
 *
 * - Higher priority runs first (outermost).
 * - A handler that throws is skipped: the chain goes on as if it was not there.
 * - When the last handler is removed, the original function is put back.
 *
 * A hook point is described by a target: how to read and write the function.
 * The game adapter defines targets for the game ("engine.advance", "main.snapshot", ...).
 */

/**
 * @typedef {{ get: () => any, set: (fn: any) => void, label?: string }} HookTarget
 * @typedef {{ owner: string, priority: number, seq: number, around: Function }} HookHandler
 */

class HookRegistry {
  /** @param {{ logger?: any }} [opts] */
  constructor(opts = {}) {
    this.log = opts.logger || null;
    /** @type {Map<string, { target: HookTarget, original: any, installed: boolean, handlers: HookHandler[] }>} */
    this.points = new Map();
    this.seq = 0;
  }

  /**
   * Make a function hookable under an id.
   * @param {string} id
   * @param {HookTarget} target
   */
  define(id, target) {
    if (this.points.has(id)) throw new Error(`hook "${id}" is already defined`);
    this.points.set(id, { target, original: null, installed: false, handlers: [] });
  }

  /** @param {string} id */
  has(id) {
    return this.points.has(id);
  }

  /** @returns {{ id: string, label: string, handlers: { owner: string, priority: number }[] }[]} */
  list() {
    return [...this.points].map(([id, p]) => ({
      id,
      label: p.target.label || id,
      handlers: p.handlers.map((h) => ({ owner: h.owner, priority: h.priority })),
    }));
  }

  /**
   * Wrap a hook point. The handler gets `next` (call it to run the rest of the chain) and the arguments.
   * @param {string} id
   * @param {string} owner
   * @param {(next: (...args: any[]) => any, ...args: any[]) => any} fn
   * @param {{ priority?: number }} [opts]
   * @returns {() => void} removes the handler
   */
  around(id, owner, fn, opts = {}) {
    const point = this.points.get(id);
    if (!point) throw new Error(`unknown hook "${id}"`);
    if (typeof fn !== "function") throw new TypeError("hook handler must be a function");
    const handler = { owner, priority: opts.priority || 0, seq: this.seq++, around: fn };
    point.handlers.push(handler);
    point.handlers.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
    this._install(id, point);
    return () => this._removeHandler(id, handler);
  }

  /**
   * Run something before the function. Returning nothing keeps the arguments.
   * @param {string} id @param {string} owner
   * @param {(...args: any[]) => void} fn
   * @param {{ priority?: number }} [opts]
   */
  before(id, owner, fn, opts) {
    return this.around(
      id,
      owner,
      function (next, ...args) {
        fn.apply(this, args);
        return next.apply(this, args);
      },
      opts
    );
  }

  /**
   * Run something after the function. `fn(result, args)`; returning a value other than undefined replaces the result.
   * Works with functions that return promises: `fn` then gets the resolved value.
   * @param {string} id @param {string} owner
   * @param {(result: any, args: any[]) => any} fn
   * @param {{ priority?: number }} [opts]
   */
  after(id, owner, fn, opts) {
    return this.around(
      id,
      owner,
      function (next, ...args) {
        const result = next.apply(this, args);
        if (result && typeof result.then === "function") {
          return result.then((value) => {
            const changed = fn(value, args);
            return changed === undefined ? value : changed;
          });
        }
        const changed = fn(result, args);
        return changed === undefined ? result : changed;
      },
      opts
    );
  }

  /** Remove every handler of an owner. @param {string} owner */
  removeOwner(owner) {
    for (const [id, point] of this.points) {
      for (const h of point.handlers.filter((x) => x.owner === owner)) this._removeHandler(id, h);
    }
  }

  /** The function as it was before any handler. @param {string} id */
  original(id) {
    const point = this.points.get(id);
    if (!point) return undefined;
    return point.installed ? point.original : point.target.get();
  }

  /** @param {string} id @param {HookHandler} handler */
  _removeHandler(id, handler) {
    const point = this.points.get(id);
    if (!point) return;
    const i = point.handlers.indexOf(handler);
    if (i >= 0) point.handlers.splice(i, 1);
    if (!point.handlers.length && point.installed) {
      point.target.set(point.original);
      point.installed = false;
      point.original = null;
    }
  }

  /** @param {string} id @param {any} point */
  _install(id, point) {
    if (point.installed) return;
    const original = point.target.get();
    if (typeof original !== "function") throw new Error(`hook "${id}": the game function is missing`);
    point.original = original;
    const registry = this;
    const dispatcher = function (/** @type {any[]} */ ...args) {
      // @ts-ignore - `this` is whatever the game calls the function with
      return registry._run(id, point, 0, this, args);
    };
    // keep the original's name and length so game code that inspects them is not surprised
    try {
      Object.defineProperty(dispatcher, "name", { value: original.name });
      Object.defineProperty(dispatcher, "length", { value: original.length });
    } catch (e) {
      /* ignore */
    }
    Object.defineProperty(dispatcher, "__rlcHook", { value: id });
    point.target.set(dispatcher);
    point.installed = true;
  }

  /**
   * @param {string} id
   * @param {any} point
   * @param {number} index
   * @param {any} self
   * @param {any[]} args
   * @returns {any}
   */
  _run(id, point, index, self, args) {
    const handlers = point.handlers;
    if (index >= handlers.length) return point.original.apply(self, args);
    const handler = handlers[index];
    let nextCalled = false;
    let nextResult;
    /** what the game's own function threw below us (boxed: any value can be thrown) @type {{ error: any }|null} */
    let below = null;
    const next = (/** @type {any[]} */ ...nextArgs) => {
      nextCalled = true;
      try {
        nextResult = this._run(id, point, index + 1, self, nextArgs.length ? nextArgs : args);
      } catch (e) {
        below = { error: e };
        throw e;
      }
      return nextResult;
    };
    const fail = (/** @type {any} */ e) => {
      // the game's function itself failed and the handler only let it through: the game gets its error as without us
      // (never "undefined" as if all was well), and the log does not blame the plugin
      if (below && below.error === e) throw e;
      if (this.log) this.log.error(`hook "${id}" handler of "${handler.owner}" failed, skipped:`, e);
      return nextCalled ? nextResult : this._run(id, point, index + 1, self, args);
    };
    try {
      const out = handler.around.call(self, next, ...args);
      if (out && typeof out.then === "function") return out.then(undefined, fail);
      return out;
    } catch (e) {
      return fail(e);
    }
  }
}

/**
 * Target for a property of an object: hooks.define("engine.advance", objectTarget(engine, "advance")).
 * @param {any} obj @param {string} key @param {string} [label]
 * @returns {HookTarget}
 */
function objectTarget(obj, key, label) {
  return {
    label,
    get: () => obj[key],
    set: (fn) => {
      obj[key] = fn;
    },
  };
}

module.exports = { HookRegistry, objectTarget };
