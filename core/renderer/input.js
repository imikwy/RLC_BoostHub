"use strict";

const { EventBus } = require("../kernel/events");

/**
 * Keyboard and controller, turned into actions every screen understands:
 *
 *   up down left right   move          (stick, d-pad, arrow keys)
 *   confirm  back        ✕/A  ○/B      (Enter, Esc)
 *   aux  aux2            □/X  △/Y
 *   prev next            L1/R1 LB/RB   (Q, E)     sections
 *   prevTab nextTab      L2/R2 LT/RT   (1, 3)     tabs
 *   menu                 Options/Start (F10)
 *   quick                hold L2/LT    (hold 1)   the quick navigation (left)
 *   social               hold △/Y      (Tab)      the side panel (right): friends, messages, inbox ...
 *   scroll               right stick   (sent every frame while it is pushed, with { dx, dy } in pixels)
 *
 * Also knows what the player uses right now (mode: "ps", "xbox" or "keyboard"), so the button bar
 * shows the right symbols. The controller is only read while the game window has focus.
 */

const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const REPEAT_DELAY = 360;
/**
 * Buttons with a second meaning when held: a short press does what the button always does, holding it this long
 * does the other thing. While it is held the core draws a ring that fills (event "hold": start, end, fire).
 *   L2 (the 1 key)  short: one tab back     held: the quick navigation
 *   △               short: its usual action  held: the side panel (only when there is one, see `canHold`)
 *   □               only where a screen asks for it (`canHold`): "are you sure" by holding (delete a save)
 */
const HOLDS = { prevTab: { ms: 320, fire: "quick" }, aux2: { ms: 420, fire: "social" }, aux: { ms: 900, fire: "auxHold" } };
const REPEAT_EVERY = 95;
const STICK = 0.5;
const MOVES = new Set(["up", "down", "left", "right"]);
/** controller buttons that press something (the input guard holds them back right after a screen change) */
const PRESSES = new Set(["confirm", "aux", "aux2"]);

const KEYS = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Escape: "back",
  Enter: "confirm",
  q: "prev",
  e: "next",
  Q: "prev",
  E: "next",
  1: "prevTab",
  3: "nextTab",
  Tab: "social",
};

class Input {
  constructor({ logger }) {
    this.log = logger;
    this.events = new EventBus({ logger });
    this.gamepadEnabled = true;
    this.menuKey = "F10";
    this.held = new Map();
    /** Space went down and the screen used it: the browser must not press a button with it as well */
    this.spaceUsed = false;
    this.raf = 0;
    this.mode = "keyboard";
    this.padType = "ps";
    /** the input guard (input-guard.js), when the core set one */
    this.guard = null;
    /** true while the mouse is in use; false after a key or pad press (the start counts as keys) */
    this.pointer = false;
    /** the held buttons: action -> { timer, fired, since } */
    this.holds = new Map();
    /** may this button be held for its second meaning now? (aux2 only when a side panel is there) */
    this.canHold = (/** @type {string} */ action) => action === "prevTab";
  }

  /** fn({ action, phase: "start"|"end"|"fire", ms, source }) while a button with a second meaning is held */
  onHold(fn) {
    return this.events.on("hold", fn);
  }

  /** @param {(action: string, source: string, event?: KeyboardEvent) => boolean|void} fn return true when handled */
  onAction(fn) {
    return this.events.on("action", ({ action, source, event }) => fn(action, source, event));
  }

  onMode(fn) {
    return this.events.on("mode", fn);
  }

  /** @param {(pointer: boolean) => void} fn */
  onPointer(fn) {
    return this.events.on("pointer", fn);
  }

  setPointer(on) {
    if (this.pointer === on) return;
    this.pointer = on;
    this.events.emit("pointer", on);
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.events.emit("mode", mode);
  }

  emit(action, source, event) {
    return this.events.emit("action", { action, source: source || "code", event }).some(Boolean);
  }

  start() {
    window.addEventListener("keydown", (e) => this.onKey(e), true);
    window.addEventListener(
      "keyup",
      (e) => {
        // (the browser presses the selected button when Space comes up)
        if (e.isTrusted && e.key === " " && this.spaceUsed) {
          this.spaceUsed = false;
          e.preventDefault();
          e.stopPropagation();
        }
        if (e.isTrusted && KEYS[e.key] === "prevTab" && this.holds.has("prevTab")) {
          e.preventDefault();
          e.stopPropagation();
          this.holdEnd("prevTab", "key");
        }
      },
      true
    );
    window.addEventListener("mousemove", (e) => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) {
        this.setMode("keyboard");
        this.setPointer(true);
      }
    }, { passive: true });
    window.addEventListener("gamepadconnected", (e) => {
      this.log.info(`controller connected: ${e.gamepad.id}`);
      this.loop();
    });
    if (this.pads().length) this.loop();
  }

  onKey(e) {
    if (!e.isTrusted) return; // our own synthetic keys (sent to the game) are not input
    if (e.key === this.menuKey) {
      e.preventDefault();
      e.stopPropagation();
      this.setMode("keyboard");
      this.emit("menu", "keyboard", e);
      return;
    }
    if (e.key === " ") return this.onSpace(e);
    const action = KEYS[e.key];
    if (!action || e.ctrlKey || e.altKey || e.metaKey) return;
    // letters, digits and arrows belong to text fields (inside the core's shadow DOM e.target is only its host:
    // the field itself is the first thing on the event's path)
    const typedIn = (typeof e.composedPath === "function" && e.composedPath()[0]) || e.target;
    if ((isTyping(typedIn) || isTyping(e.target)) && action !== "back") return;
    this.setMode("keyboard");
    this.setPointer(false);
    if (action === "prevTab") {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) this.holdStart("prevTab", "key");
      return;
    }
    // Tab opens and closes the side panel at once (keys need no hold); the browser's own Tab is not used here
    if (action === "social") {
      if (e.shiftKey || e.repeat) return;
      if (this.emit("social", "keyboard", e)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (this.emit(action, "keyboard", e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  /**
   * Space is the keyboard's □ ("aux"): what the screen offers with it ("Space  Season"). Where nothing is offered it
   * stays what it is in every window, a press on the selected button.
   */
  onSpace(e) {
    const typedIn = (typeof e.composedPath === "function" && e.composedPath()[0]) || e.target;
    if (e.ctrlKey || e.altKey || e.metaKey || isTyping(typedIn) || isTyping(e.target)) return;
    if (!e.repeat) {
      this.setMode("keyboard");
      this.setPointer(false);
      this.spaceUsed = this.emit("aux", "keyboard", e);
    }
    if (!this.spaceUsed) return;
    e.preventDefault();
    e.stopPropagation();
  }

  /** a button with a second meaning went down (L2, the 1 key, △): short = its action, held = HOLDS[action].fire */
  holdStart(action, source) {
    const def = HOLDS[action];
    if (!def) return;
    this.holdCancel(action);
    const src = source === "key" ? "keyboard" : "gamepad";
    const h = { fired: false, since: performance.now(), timer: 0 };
    h.timer = setTimeout(() => {
      if (this.holds.get(action) !== h) return;
      h.fired = true;
      this.events.emit("hold", { action, phase: "fire", ms: def.ms, source: src });
      this.emit(def.fire, src);
    }, def.ms);
    this.holds.set(action, h);
    this.events.emit("hold", { action, phase: "start", ms: def.ms, source: src });
  }

  holdEnd(action, source) {
    const h = this.holds.get(action);
    if (!h) return;
    this.holds.delete(action);
    clearTimeout(h.timer);
    const src = source === "key" ? "keyboard" : "gamepad";
    if (h.fired) return;
    this.events.emit("hold", { action, phase: "end", ms: HOLDS[action].ms, source: src });
    // let go early: the button's usual action (a press button waits while a new screen settles, input-guard.js)
    if (PRESSES.has(action) && this.guard && !this.guard.allows(h.since, performance.now())) return;
    this.emit(action, src);
  }

  /** forget a hold without acting (the controller was let go of while the window had no focus) */
  holdCancel(action) {
    const h = this.holds.get(action);
    if (!h) return;
    this.holds.delete(action);
    clearTimeout(h.timer);
    if (!h.fired) this.events.emit("hold", { action, phase: "end", ms: HOLDS[action].ms, source: "gamepad" });
  }

  pads() {
    try {
      // headsets and other devices that call themselves "gamepads" are left out
      return [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter((p) => p && (p.mapping === "standard" || (p.buttons.length >= 10 && p.axes.length >= 2)));
    } catch (err) {
      return [];
    }
  }

  loop() {
    if (this.raf) return;
    const tick = () => {
      this.raf = 0;
      const pads = this.pads();
      if (!pads.length) return; // started again by "gamepadconnected"
      if (this.gamepadEnabled && document.hasFocus()) for (const p of pads) this.readPad(p);
      else {
        this.held.clear();
        for (const a of [...this.holds.keys()]) this.holdCancel(a);
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  readPad(pad) {
    const now = performance.now();
    const b = (i) => !!(pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.6));
    const ax = pad.axes[0] || 0;
    const ay = pad.axes[1] || 0;
    const state = {
      up: b(PAD.UP) || ay < -STICK,
      down: b(PAD.DOWN) || ay > STICK,
      left: b(PAD.LEFT) || ax < -STICK,
      right: b(PAD.RIGHT) || ax > STICK,
      confirm: b(PAD.A),
      back: b(PAD.B),
      aux: b(PAD.X),
      aux2: b(PAD.Y),
      prev: b(PAD.LB),
      next: b(PAD.RB),
      prevTab: b(PAD.LT),
      nextTab: b(PAD.RT),
      menu: b(PAD.START),
    };
    const key = pad.index + ":";
    // right stick: smooth scrolling, faster the further it is pushed
    const rx = deadzone(pad.axes[2] || 0);
    const ry = deadzone(pad.axes[3] || 0);
    if (rx || ry) {
      if (!this.held.has(key + "scroll")) {
        this.held.set(key + "scroll", { since: now, last: now });
        this.padType = padType(pad.id);
        this.setMode(this.padType);
        this.setPointer(false);
      }
      this.emit("scroll", "gamepad", { dx: Math.round(rx * 26), dy: Math.round(ry * 26) });
    } else this.held.delete(key + "scroll");
    for (const [action, down] of Object.entries(state)) {
      const id = key + action;
      const hold = this.held.get(id);
      if (!down) {
        if (hold && hold.holding) this.holdEnd(action, "pad");
        this.held.delete(id);
        continue;
      }
      if (!hold) {
        const holding = !!HOLDS[action] && safeCall(() => this.canHold(action));
        this.held.set(id, { since: now, last: now, holding });
        this.padType = padType(pad.id);
        this.setMode(this.padType);
        this.setPointer(false);
        if (holding) this.holdStart(action, "pad");
        // right after a screen change (a save just loaded) the press buttons wait (input-guard.js)
        else if (PRESSES.has(action) && this.guard && !this.guard.allows(now, now)) continue;
        else this.emit(action, "gamepad");
      } else if (MOVES.has(action) && now - hold.since > REPEAT_DELAY && now - hold.last > REPEAT_EVERY) {
        hold.last = now;
        this.emit(action, "gamepad");
      }
    }
  }
}

function safeCall(fn) {
  try {
    return !!fn();
  } catch (e) {
    return false;
  }
}

/** 0 inside the dead zone, then rising gently to ±1 */
function deadzone(v) {
  const a = Math.abs(v);
  if (a < 0.22) return 0;
  const x = (a - 0.22) / 0.78;
  return Math.sign(v) * x * x * 1.0 + Math.sign(v) * x * 0.4;
}

function padType(id) {
  if (/xbox|xinput|045e/i.test(id)) return "xbox";
  return "ps"; // PlayStation pads and everything unknown
}

function isTyping(el) {
  if (!el || !el.tagName) return false;
  // a shadow host whose focused element is a text field (a page of the core)
  if (el.shadowRoot && el.shadowRoot.activeElement && el.shadowRoot.activeElement !== el) return isTyping(el.shadowRoot.activeElement);
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && !/^(checkbox|radio|range|button|submit|color)$/i.test(el.type);
}

/** Left/right on a select or slider changes its value; returns true when it did. */
function adjust(el, direction) {
  if (!el) return false;
  const step = direction === "left" ? -1 : 1;
  if (el.tagName === "SELECT") {
    const i = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + step));
    if (i !== el.selectedIndex) {
      el.selectedIndex = i;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return true;
  }
  if (el.tagName === "INPUT" && el.type === "range") {
    const s = Number(el.step) || 1;
    const v = Math.max(Number(el.min), Math.min(Number(el.max), Number(el.value) + step * s));
    el.value = String(v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  return false;
}

module.exports = { Input, adjust, isTyping, PAD, HOLDS };
