// @ts-check
"use strict";

/**
 * The hub inside Rocket League, the hub's side: the window is drawn without being shown ("off-screen"), every
 * change of the page goes to our BakkesMod plugin, which draws it over the game (bakkesmod/src/ingame.h), and the
 * plugin sends the mouse, the keys and the controller back.
 *
 * A trial for now: only with the environment variable BOOSTHUB_INGAME=1. Without it nothing here runs.
 */

const net = require("net");

const VIEW = "\\\\.\\pipe\\boosthub-ingame-view";
const INPUT = "\\\\.\\pipe\\boosthub-ingame-input";
const MAGIC = 0x47494842; // "BHIG"
const HEAD = 40;

/** Windows' key numbers -> Electron's key names (what the hub listens to, and the text fields) */
const KEYS = { 8: "Backspace", 9: "Tab", 13: "Enter", 27: "Escape", 32: "Space", 33: "PageUp", 34: "PageDown", 35: "End", 36: "Home", 37: "Left", 38: "Up", 39: "Right", 40: "Down", 46: "Delete" };
/** @param {number} vk */
function keyName(vk) {
  if (KEYS[/** @type {keyof typeof KEYS} */ (vk)]) return KEYS[/** @type {keyof typeof KEYS} */ (vk)];
  if ((vk >= 48 && vk <= 57) || (vk >= 65 && vk <= 90)) return String.fromCharCode(vk);
  if (vk >= 112 && vk <= 123) return "F" + (vk - 111);
  return "";
}

/** the head of one picture part (FrameHead in ingame.h) @param {{x:number,y:number,width:number,height:number}} r */
function frameHead(r, pageW, pageH, seq, now) {
  const b = Buffer.alloc(HEAD);
  [MAGIC, r.x, r.y, r.width, r.height, pageW, pageH, seq >>> 0].forEach((v, i) => b.writeUInt32LE(v, i * 4));
  b.writeDoubleLE(now, 32);
  return b;
}

/** @param {any} a @param {any} b the smallest rectangle around both */
function union(a, b) {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** XInput's button bits -> the browser's standard controller */
const PAD_BITS = [0x1000, 0x2000, 0x4000, 0x8000, 0x100, 0x200, 0, 0, 0x20, 0x10, 0x40, 0x80, 0x1, 0x2, 0x4, 0x8];
/** @param {any} e */
function padState(e) {
  if (typeof e.b !== "number") return null;
  const buttons = PAD_BITS.map((bit, i) => (i === 6 ? e.lt : i === 7 ? e.rt : e.b & bit ? 1 : 0));
  return { buttons, axes: Array.isArray(e.a) ? e.a : [0, 0, 0, 0] };
}

/** runs in the page before anything of ours: the class for the styles, and the game's controller as a real one */
const PAGE = `(() => {
  if (window.__rlcIngame) return;
  const pad = { id: "Xbox controller (Rocket League)", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0,0,0,0], buttons: [] };
  let on = false;
  navigator.getGamepads = () => (on ? [pad, null, null, null] : [null, null, null, null]);
  window.__rlcIngame = { pad(s) {
    const was = on; on = !!s;
    if (s) { pad.axes = s.axes; pad.buttons = s.buttons.map((v) => ({ value: v, pressed: v > 0.35, touched: v > 0 })); pad.timestamp = performance.now(); }
    if (on !== was) { const ev = new Event(on ? "gamepadconnected" : "gamepaddisconnected"); ev.gamepad = pad; window.dispatchEvent(ev); }
  } };
  document.documentElement.classList.add("rlc-ingame");
})()`;

class Ingame {
  /** @param {{ electron: any, scope: (code: string, value?: any) => any, logger: any }} o */
  constructor(o) {
    this.electron = o.electron;
    this.scope = o.scope;
    this.log = o.logger;
    /** @type {any} */ this.win = null;
    /** @type {any} */ this.view = null; // the plugin's connection for the pictures
    this.busy = false;
    /** @type {any} */ this.waiting = null;
    /** @type {any} */ this.last = null;
    this.seq = 0;
    this.stats = { paints: 0, sent: 0, bytes: 0, joined: 0 };
  }

  attach() {
    const self = this;
    const { BrowserWindow } = this.electron;
    // the game's own window, made off-screen: same page, same preload, never shown
    class HubWindow extends BrowserWindow {
      constructor(/** @type {any} */ opts) {
        const [w, h] = (process.env.BOOSTHUB_INGAME_SIZE || "1920x1080").split("x").map(Number);
        super({
          ...opts, width: w, height: h, useContentSize: true, enableLargerThanScreen: true, minWidth: undefined, minHeight: undefined, fullscreen: false, frame: false, show: false, skipTaskbar: true,
          transparent: true, backgroundColor: "#00000000",
          webPreferences: { ...(opts.webPreferences || {}), offscreen: true, backgroundThrottling: false },
        });
        this.setContentSize(w, h);
        self.take(this);
      }
      show() {}
      showInactive() {}
      focus() {}
      setFullScreen() {}
      minimize() {}
      maximize() {}
      restore() {}
      moveTop() {}
      setAlwaysOnTop() {}
      setBackgroundColor() {}
      isVisible() { return true; }
      isMinimized() { return false; }
    }
    /** @type {any} */ (globalThis).__rlcHubWindow = HubWindow;
    const src = String(this.scope("createWindow"));
    const next = src.replace("new BrowserWindow(", "new globalThis.__rlcHubWindow(");
    if (next === src) throw new Error("the game's window is made in another way");
    this.scope(`createWindow = (${next})`);
    this.listen();
    this.log.info("the hub is drawn inside Rocket League");
  }

  listen() {
    net
      .createServer((s) => {
        this.log.info("ingame: the plugin takes the pictures");
        this.view = s;
        this.busy = false;
        const gone = () => {
          if (this.view === s) this.view = null;
        };
        s.on("error", gone);
        s.on("close", gone);
        if (this.last) this.push({ x: 0, y: 0, ...this.last.getSize() });
      })
      .on("error", (e) => this.log.error("ingame: pictures:", e))
      .listen(VIEW);
    net
      .createServer((s) => {
        let rest = "";
        s.setEncoding("utf8");
        s.on("error", () => {});
        s.on("data", (d) => {
          const lines = (rest + d).split("\n");
          rest = lines.pop() || "";
          for (const l of lines) {
            try {
              this.input(JSON.parse(l));
            } catch (e) {
              this.log.warn("ingame: input:", /** @type {Error} */ (e).message);
            }
          }
        });
      })
      .on("error", (e) => this.log.error("ingame: input:", e))
      .listen(INPUT);
  }

  /** @param {any} win */
  take(win) {
    this.win = win;
    const wc = win.webContents;
    wc.setFrameRate(60);
    wc.on("dom-ready", () => {
      wc.executeJavaScript(PAGE).catch(() => {});
      // an off-screen page never has the keyboard by itself: it is told it does (text fields, the controller)
      try {
        if (!wc.debugger.isAttached()) wc.debugger.attach("1.3");
        wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
      } catch (e) {
        this.log.warn("ingame: focus:", /** @type {Error} */ (e).message);
      }
      wc.focus();
    });
    wc.on("paint", (/** @type {any} */ _e, /** @type {any} */ dirty, /** @type {any} */ image) => {
      this.stats.paints++;
      this.last = image;
      this.push(dirty);
    });
  }

  /** what changed goes to the plugin; while the last part is still on its way the next ones are joined @param {any} rect */
  push(rect) {
    if (!this.view || !this.last) return;
    if (this.busy) {
      this.stats.joined++;
      this.waiting = union(this.waiting, rect);
      return;
    }
    const size = this.last.getSize();
    const x = Math.max(0, Math.min(size.width, rect.x));
    const y = Math.max(0, Math.min(size.height, rect.y));
    const r = { x, y, width: Math.min(size.width - x, rect.width), height: Math.min(size.height - y, rect.height) };
    if (r.width <= 0 || r.height <= 0) return;
    const whole = r.width === size.width && r.height === size.height;
    const pixels = (whole ? this.last : this.last.crop(r)).toBitmap();
    if (pixels.length !== r.width * r.height * 4) return this.log.warn(`ingame: a picture of ${pixels.length} bytes for ${r.width}x${r.height}`);
    this.busy = true;
    this.stats.sent++;
    this.stats.bytes += pixels.length;
    this.view.write(frameHead(r, size.width, size.height, this.seq++, Date.now()));
    this.view.write(pixels, () => {
      this.busy = false;
      const next = this.waiting;
      this.waiting = null;
      if (next) this.push(next);
    });
  }

  /** @param {any} e one event of the plugin */
  input(e) {
    if (!this.win || this.win.isDestroyed()) return;
    const wc = this.win.webContents;
    const [w, h] = this.win.getContentSize();
    const at = { x: Math.round((e.x || 0) * w), y: Math.round((e.y || 0) * h) };
    const button = ["left", "right", "middle"][e.b] || "left";
    if (e.t === "move") wc.sendInputEvent({ type: "mouseMove", ...at });
    else if (e.t === "button") wc.sendInputEvent({ type: e.down ? "mouseDown" : "mouseUp", button, clickCount: e.n || 1, ...at });
    else if (e.t === "wheel") wc.sendInputEvent({ type: "mouseWheel", deltaX: 0, deltaY: e.d * 120, canScroll: true, ...at });
    else if (e.t === "key") {
      const keyCode = keyName(e.k);
      const modifiers = [e.shift && "shift", e.ctrl && "control"].filter(Boolean);
      if (keyCode) wc.sendInputEvent({ type: e.down ? "keyDown" : "keyUp", keyCode, modifiers });
    } else if (e.t === "char") wc.sendInputEvent({ type: "char", keyCode: String.fromCodePoint(e.c) });
    else if (e.t === "pad") wc.executeJavaScript(`window.__rlcIngame && window.__rlcIngame.pad(${JSON.stringify(padState(e))})`).catch(() => {});
  }
}

module.exports = { Ingame, frameHead, union, keyName, padState, HEAD, MAGIC };
