// @ts-check
"use strict";

/**
 * The hub inside Rocket League, the hub's side: the window is drawn without being shown ("off-screen"), every
 * change of the page goes to our BakkesMod plugin, which draws it over the game (bakkesmod/src/ingame.h), and the
 * plugin sends the mouse, the keys and the controller back.
 *
 * It is the menu for everybody who has BakkesMod, unless they chose the window (a setting, in the game too).
 * While Rocket League opens, BoostHub's title lies over it (the cover) until the menu is there. Only when Rocket League
 * does not come up, a small window (the panel) says so.
 */

const fs = require("fs");
const path = require("path");

const net = require("net");

/** BOOSTHUB_TWIN: a second pair of hub and Rocket League on one PC, for co-op tests (bakkesmod/src/twin.h) */
const TWIN = String(process.env.BOOSTHUB_TWIN || "").replace(/[^a-z0-9]/g, "").slice(0, 8);
const VIEW = "\\\\.\\pipe\\boosthub-ingame-view" + (TWIN ? "-" + TWIN : "");
const INPUT = "\\\\.\\pipe\\boosthub-ingame-input" + (TWIN ? "-" + TWIN : "");
const MAGIC = 0x47494842; // "BHIG"
const COMMAND = 0x43494842; // "BHIC": the same head, then a JSON line of `x` bytes (camera, car)
const TEXTURE = 0x54494842; // "BHIT": the whole page as a texture on the graphics card: the head, then its handle (8 bytes)
const PROBE = 0x50494842; // "BHIP": can the game open the hub's textures? It answers {"t":"share","ok":...}
const HEAD = 40;
/** nobody sees the page (a match runs, Rocket League is not there yet): it is drawn this often, for its next moment */
const FPS_HIDDEN = 5;
const FPS = 60;
/** a slow PC whose pictures go through the memory: every one of them costs the hub and the game time */
const FPS_SLOW = 30;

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
function frameHead(r, pageW, pageH, seq, now, magic = MAGIC) {
  const b = Buffer.alloc(HEAD);
  [magic, r.x, r.y, r.width, r.height, pageW, pageH, seq >>> 0].forEach((v, i) => b.writeUInt32LE(v, i * 4));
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

/**
 * How the pictures go to the game. "shared": they stay on the graphics card and the game opens them there; copying
 * them through the processor took more than a whole core. It only works when hub and game draw on the same card, so it
 * is tried first (probe) and used from the next start on. That it works is kept; that it does not, for this version only.
 * @param {string} file @param {string} version @returns {"shared" | "copy" | "unknown"}
 */
function viewMode(file, version) {
  const forced = process.env.BOOSTHUB_INGAME_VIEW;
  if (forced === "shared" || forced === "copy") return forced;
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    if (j && (j.mode === "shared" || (j.mode === "copy" && j.version === version))) return j.mode;
  } catch (e) {
    /* not tried yet */
  }
  return "unknown";
}

/** XInput's button bits -> the browser's standard controller */
const PAD_BITS = [0x1000, 0x2000, 0x4000, 0x8000, 0x100, 0x200, 0, 0, 0x20, 0x10, 0x40, 0x80, 0x1, 0x2, 0x4, 0x8];
/** @param {any} e */
function padState(e) {
  if (e.own === true) return { own: true };
  if (typeof e.b !== "number") return null;
  const buttons = PAD_BITS.map((bit, i) => (i === 6 ? e.lt : i === 7 ? e.rt : e.b & bit ? 1 : 0));
  return { buttons, axes: Array.isArray(e.a) ? e.a : [0, 0, 0, 0] };
}

/**
 * Runs in the page before anything of ours: the class for the styles, and the controllers. An Xbox controller comes from
 * the plugin (XInput). Every other one (PlayStation, Switch) the page reads itself, but only while the plugin says that
 * the menu is in front ("own"); else it is there with nothing pressed. What is held down when the menu comes to the
 * front does not count until everything is let go.
 */
const PAGE = `(() => {
  if (window.__rlcIngame) return;
  const pad = { id: "Xbox controller (Rocket League)", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0,0,0,0], buttons: [] };
  let on = false, own = false, wait = false;
  const real = navigator.getGamepads.bind(navigator);
  const quiet = (p) => ({ id: p.id, index: p.index, connected: true, mapping: p.mapping, timestamp: p.timestamp, axes: p.axes.map(() => 0), buttons: p.buttons.map(() => ({ value: 0, pressed: false, touched: false })) });
  navigator.getGamepads = () => {
    if (on) return [pad, null, null, null];
    const list = [...real()].filter((p) => p && p.mapping === "standard");
    if (own && wait) wait = list.some((p) => p.buttons.some((b) => b.pressed));
    return own && !wait ? list : list.map(quiet);
  };
  window.__rlcIngame = { pad(s) {
    const was = on, mine = !!(s && s.own);
    if (mine && !own) wait = true;
    own = mine; on = !!s && !mine;
    if (on) { pad.axes = s.axes; pad.buttons = s.buttons.map((v) => ({ value: v, pressed: v > 0.35, touched: v > 0 })); pad.timestamp = performance.now(); }
    if (on !== was) { const ev = new Event(on ? "gamepadconnected" : "gamepaddisconnected"); ev.gamepad = pad; window.dispatchEvent(ev); }
  } };
  document.documentElement.classList.add("rlc-ingame");
})()`;

/**
 * Is the menu in Rocket League the one to use? It is for everybody, unless the player chose the window, or it could not
 * be seen on this PC: BakkesMod is not there, or the plugin that puts BoostHub's part into it is off. Then the window,
 * whose main menu leads here (plugins/ingame/ui/switch.js). Read before the kernel is up; BOOSTHUB_INGAME=1/0 decides
 * for a test.
 * @param {string} dataDir @param {string} [bakkes] BakkesMod's folder
 */
function wanted(dataDir, bakkes = path.join(process.env.APPDATA || "", "bakkesmod", "bakkesmod")) {
  if (process.env.BOOSTHUB_INGAME === "1") return true;
  if (process.env.BOOSTHUB_INGAME === "0") return false;
  let broken = false;
  const read = (/** @type {string} */ f) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8")) || {};
    } catch (e) {
      // not there yet is fine; one that cannot be read may hold "window"
      if (/** @type {any} */ (e).code !== "ENOENT") broken = true;
      return {};
    }
  };
  const on = read("plugins.json").enabled || {};
  const set = read("settings.json").values || {};
  if (broken || on.ingame === false || on["car-presets"] === false || (set["car-presets"] || {}).inGame === false) return false;
  return (set.ingame || {}).menu !== "window" && fs.existsSync(path.join(bakkes, "plugins"));
}

/** a page size for the game's screen: its shape, never above 2560 wide (more pixels cost time, not looks) @param {number} w @param {number} h */
function pageSize(w, h) {
  if (!(w >= 640 && h >= 360 && w <= 16384 && h <= 16384)) return null;
  const f = Math.min(1, 2560 / w, 1440 / h);
  return [Math.round(w * f), Math.round(h * f)];
}

/**
 * the panel's page (Rocket League runs without our plugin, or did not open): no scripts, its two buttons are links the
 * panel catches
 * @param {string} lang
 */
function panelPage(lang, kind) {
  const de = lang === "de";
  const T = de
    ? { h: "Rocket League fehlt noch", s: "Rocket League antwortet nicht. Vielleicht läuft es ohne BakkesMod, oder BakkesMod wartet nach einem Update von Rocket League noch auf seine neue Version. Dieses Fenster geht von selbst zu, sobald das Menü im Spiel da ist.", a: "Rocket League öffnen", b: "Altes Menü im eigenen Fenster", c: "Dieses Fenster zu schliessen beendet den Hub." }
    : { h: "Rocket League is still missing", s: "Rocket League does not answer. It may run without BakkesMod, or BakkesMod is waiting for its new version after a Rocket League update. This window closes by itself as soon as the menu is there in the game.", a: "Open Rocket League", b: "Old menu in its own window", c: "Closing this window quits the hub." };
  // it runs, but with the plugin of an older BoostHub, or without BakkesMod: this menu cannot be seen in it
  if (kind === "restart")
    Object.assign(
      T,
      de
        ? { h: "Rocket League einmal neu starten", s: "BoostHub ist jetzt direkt in Rocket League. Damit das Menü dort erscheint, muss das Spiel einmal neu starten. Bist du gerade in einem Match? Spiel es in Ruhe fertig und drück dann hier.", a: "Rocket League neu starten" }
        : { h: "Restart Rocket League once", s: "BoostHub now lives right inside Rocket League. For the menu to appear there, the game has to start once more. Are you in a match? Finish it first, then press here.", a: "Restart Rocket League" }
    );
  const act = kind === "restart" ? "restart" : "open";
  return `<!doctype html><meta charset="utf-8"><title>BoostHub</title><style>
body{margin:0;padding:26px 28px;background:#101722;color:#eef3f9;font:14px/1.5 "Segoe UI",sans-serif;user-select:none}
h1{margin:0 0 8px;font-size:20px;font-weight:650}p{margin:0 0 18px;color:#b9c6d5}small{color:#8fa0b3}
a{display:block;margin:0 0 10px;padding:11px 14px;border-radius:7px;background:#223145;color:#fff;text-decoration:none;text-align:center;font-weight:600}
a:first-of-type{background:#c6453a}a:hover{filter:brightness(1.12)}a:focus-visible{outline:2px solid #fff;outline-offset:2px}</style>
<body><h1>${T.h}</h1><p>${T.s}</p><a href="boosthub:${act}">${T.a}</a><a href="boosthub:window">${T.b}</a><small>${T.c}</small>`;
}

class Ingame {
  /** @param {{ electron: any, scope: (code: string, value?: any) => any, logger: any, dataDir?: string, version?: string, language?: () => string }} o */
  constructor(o) {
    this.electron = o.electron;
    this.scope = o.scope;
    this.log = o.logger;
    this.language = o.language || (() => "en");
    /** @type {any} */ this.panel = null;
    /** @type {any} */ this.cover = null;
    this.coverSaid = "null";
    /** the "ingame" plugin listens: the hub wants to be seen (the game's own show / focus, a second start), a button of the panel */
    /** @type {{ show: Function | null, open: Function | null, window: Function | null, free: Function | null }} */ this.on = { show: null, open: null, window: null, free: null };
    /** @type {any} */ this.win = null;
    /** @type {any} */ this.view = null; // the plugin's connection for the pictures
    this.busy = false;
    /** @type {any} */ this.waiting = null;
    /** @type {any} */ this.last = null;
    this.seq = 0;
    this.file = o.dataDir ? path.join(o.dataDir, "ingame-view.json") : "";
    this.version = String(o.version || "");
    this.mode = this.file ? viewMode(this.file, this.version) : "copy";
    this.slow = false; // the plugin says when the arena is slow on this PC
    this.shown = true; // the plugin says when the page is not on the screen
    /** @type {Map<number, any>} */ this.out = new Map(); // textures the game has, by their number
    /** @type {any} */ this.next = null; // the newest one, while the game is not through with the ones before
    /** @type {any} */ this.probing = null;
    this.probes = 0;
    this.stats = { paints: 0, sent: 0, bytes: 0, joined: 0 };
  }

  attach() {
    const self = this;
    const { BrowserWindow, app } = this.electron;
    // a laptop with two graphics cards runs Rocket League on the fast one and a program like this on the other: the
    // pictures could then only go through the memory, which costs a slow PC a whole core
    if (app && app.commandLine) app.commandLine.appendSwitch("force_high_performance_gpu");
    // the game's own window, made off-screen: same page, same preload, never shown
    class HubWindow extends BrowserWindow {
      constructor(/** @type {any} */ opts) {
        const [w, h] = (process.env.BOOSTHUB_INGAME_SIZE || "1920x1080").split("x").map(Number);
        super({
          ...opts, width: w, height: h, useContentSize: true, enableLargerThanScreen: true, minWidth: undefined, minHeight: undefined, fullscreen: false, frame: false, show: false, skipTaskbar: true,
          transparent: true, backgroundColor: "#00000000",
          webPreferences: { ...(opts.webPreferences || {}), offscreen: self.mode === "shared" ? { useSharedTexture: true } : true, backgroundThrottling: false },
        });
        this.setContentSize(w, h);
        self.take(this);
      }
      show() { self.call("show"); }
      showInactive() {}
      focus() { self.call("show"); }
      // "bring the hub to the front" works with the window's handle: this one must never cover the game
      getNativeWindowHandle() { return Buffer.alloc(8); }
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

  /** @param {"show"|"open"|"window"|"restart"|"again"|"skip"} what */
  call(what) {
    const f = this.on[what];
    if (f) f();
  }

  /** the small window on the desktop, only while Rocket League does not answer */
  /** Rocket League has to start once more: the player says when */
  askRestart() {
    if (this.panel) return;
    this.dropCover();
    this.openPanel("restart");
  }

  /** @param {string} [kind] */
  openPanel(kind) {
    const { BrowserWindow, app } = this.electron;
    const p = new BrowserWindow({ width: 420, height: kind === "restart" ? 410 : 350, useContentSize: true, resizable: false, maximizable: false, fullscreenable: false, autoHideMenuBar: true, backgroundColor: "#101722", title: "BoostHub", webPreferences: { javascript: false, contextIsolation: true, nodeIntegration: false, sandbox: true } });
    this.panel = p;
    p.webContents.on("will-navigate", (/** @type {any} */ e, /** @type {string} */ url) => {
      e.preventDefault();
      if (url === "boosthub:open") this.call("open");
      if (url === "boosthub:restart") this.call("restart");
      if (url === "boosthub:window") this.call("window");
    });
    p.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    p.on("closed", () => {
      this.panel = null;
      app.quit();
    });
    p.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(panelPage(this.language(), kind))).catch(() => {});
  }

  /**
   * BoostHub's title over the screen while Rocket League opens. It never takes the keyboard (the game that opens needs
   * it), and a button in the corner puts it away. Put in front once, never again: Rocket League's window comes over it
   * for its last seconds, and fighting for the place made the graphics driver reset (2026-12-23).
   */
  showCover() {
    if (this.cover || process.env.BOOSTHUB_INGAME === "1") return;
    const { BrowserWindow, screen } = this.electron;
    const b = screen.getPrimaryDisplay().bounds;
    const c = new BrowserWindow({ ...b, show: false, frame: false, focusable: false, skipTaskbar: true, resizable: false, movable: false, fullscreenable: false, hasShadow: false, roundedCorners: false, backgroundColor: "#070b18", title: "BoostHub", webPreferences: { javascript: false, contextIsolation: true, nodeIntegration: false, sandbox: true } });
    this.cover = c;
    this.coverSaid = "null";
    c.webContents.on("will-navigate", (/** @type {any} */ e, /** @type {string} */ url) => {
      e.preventDefault();
      if (/skip$/.test(String(url))) return this.call("skip");
      this.log.info("the title over Rocket League: put away by the player");
      this.dropCover();
    });
    c.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    c.on("closed", () => this.cover === c && (this.cover = null));
    c.once("ready-to-show", () => {
      if (this.cover !== c) return;
      c.setAlwaysOnTop(true, "screen-saver");
      c.showInactive();
    });
    c.loadFile(path.join(__dirname, "cover.html"), { hash: this.language() === "de" ? "de" : "en" }).catch(() => {});
  }

  /**
   * What the title says while an update goes in before Rocket League opens; null: nothing any more.
   * @param {{ text: string, share?: number | null, skip?: string } | null} o share: 0 to 1, how much is loaded
   */
  coverSay(o) {
    const c = this.cover;
    if (!c || c.isDestroyed()) return;
    const said = JSON.stringify(o || null);
    if (said === this.coverSaid) return;
    const js = `(() => { const d = ${said}; const $ = (s) => document.querySelector(s); if (!$(".say")) return false;
      document.body.classList.toggle("up", !!d); $(".say").textContent = d ? d.text : ""; $(".skip").textContent = (d && d.skip) || "";
      $(".line").classList.toggle("full", !!d && d.share != null); $(".line i").style.width = d && d.share != null ? Math.round(d.share * 100) + "%" : ""; return true; })()`;
    c.webContents.executeJavaScript(js).then((/** @type {any} */ ok) => ok && (this.coverSaid = said), () => {});
  }

  /** the menu is there (or the player wants to see the desktop): away softly */
  dropCover() {
    const c = this.cover;
    if (!c) return;
    this.cover = null;
    c.setIgnoreMouseEvents(true);
    let o = 1;
    const t = setInterval(() => {
      o -= 0.1;
      if (o > 0 && !c.isDestroyed()) return c.setOpacity(o);
      clearInterval(t);
      if (!c.isDestroyed()) c.destroy();
    }, 28);
  }

  /** does the plugin take the pictures? (then the page can be seen in the game) */
  watched() {
    return !!this.view;
  }

  /** Rocket League does not answer (the panel says so), or it does (the panel goes, the hub stays) @param {boolean} stuck */
  tell(stuck) {
    if (stuck === !!this.panel || (stuck && process.env.BOOSTHUB_INGAME === "1")) return;
    if (stuck) {
      this.dropCover();
      return this.openPanel();
    }
    const p = this.panel;
    this.panel = null;
    p.removeAllListeners("closed");
    p.destroy();
  }

  /**
   * One hub at a time: nothing shows until Rocket League is up, so BoostHub is easily started twice. The second one
   * ends and the first brings Rocket League. @returns {boolean} false: this is the second one
   */
  alone() {
    const { app } = this.electron;
    if (!app.requestSingleInstanceLock()) return false;
    app.on("second-instance", () => this.call("open"));
    return true;
  }

  listen() {
    net
      .createServer((s) => {
        this.log.info("ingame: the plugin takes the pictures");
        this.view = s;
        this.busy = false;
        const gone = () => {
          if (this.view !== s) return;
          this.view = null;
          this.takeBack();
          this.pace();
        };
        s.on("error", gone);
        s.on("close", gone);
        this.shown = true;
        this.pace();
        if (this.mode === "shared") this.win && !this.win.isDestroyed() && this.win.webContents.invalidate();
        else if (this.last) this.push({ x: 0, y: 0, ...this.last.getSize() });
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

  /** every screen shows the same layout: the page always counts 1080 points high */
  zoom() {
    const h = this.win.getContentSize()[1];
    this.win.webContents.setZoomFactor(Math.max(0.5, Math.min(3, h / 1080)));
  }

  /** @param {any} win */
  take(win) {
    this.win = win;
    const wc = win.webContents;
    wc.setFrameRate(FPS);
    this.pace();
    this.zoom();
    wc.on("dom-ready", () => {
      wc.executeJavaScript(PAGE).catch(() => {});
      if (this.slow) this.calm();
      this.zoom();
      // an off-screen page never has the keyboard by itself: it is told it does (text fields, the controller)
      try {
        if (!wc.debugger.isAttached()) wc.debugger.attach("1.3");
        wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
      } catch (e) {
        this.log.warn("ingame: focus:", /** @type {Error} */ (e).message);
      }
      wc.focus();
    });
    wc.on("paint", (/** @type {any} */ e, /** @type {any} */ dirty, /** @type {any} */ image) => {
      this.stats.paints++;
      if (e && e.texture) return this.share(e.texture);
      if (this.mode === "shared") return; // a paint without a picture
      this.last = image;
      this.push(dirty);
    });
  }

  /** the camera or the car: straight to the plugin, between two pictures @param {any} o */
  send(o) {
    if (!this.view) return false;
    const body = Buffer.from(JSON.stringify(o), "utf8");
    const head = Buffer.alloc(HEAD);
    head.writeUInt32LE(COMMAND, 0);
    head.writeUInt32LE(body.length, 4);
    this.view.write(Buffer.concat([head, body]));
    return true;
  }

  /** @param {boolean} on */
  setSlow(on) {
    if (on === this.slow) return;
    this.slow = on;
    this.pace();
    this.calm();
  }

  /** a slow PC: the page is only drawn when something happens on it (css/slow.css) */
  calm() {
    if (!this.win || this.win.isDestroyed() || !this.win.webContents.executeJavaScript) return;
    this.win.webContents.executeJavaScript(`document.documentElement.classList.toggle("ig-slow", ${this.slow})`).catch(() => {});
  }

  /** as many pictures as somebody sees */
  pace() {
    if (!this.win || this.win.isDestroyed()) return;
    const wc = this.win.webContents;
    const to = !this.view || !this.shown ? FPS_HIDDEN : this.slow && this.mode !== "shared" ? FPS_SLOW : FPS;
    if (process.env.BOOSTHUB_INGAME === "1" && !this.view) return; // a test without the game looks at the page itself
    if (this.fps === to) return;
    this.fps = to;
    wc.setFrameRate(to);
    if (to !== FPS_HIDDEN) wc.invalidate();
  }

  /**
   * A picture that stays on the graphics card. The game says when it is through with one ("done"); it gets two at most,
   * of all the others only the newest waits. Every texture has to go back, else the page is not drawn any more.
   * @param {any} texture
   */
  share(texture) {
    if (this.next) this.next.release();
    this.next = null;
    if (!this.view) return texture.release();
    if (this.out.size >= 2) {
      this.stats.joined++;
      this.next = texture;
      return;
    }
    const info = texture.textureInfo;
    const r = info.visibleRect || { x: 0, y: 0, ...info.codedSize };
    const seq = this.seq++ >>> 0;
    this.out.set(seq, texture);
    this.stats.sent++;
    this.view.write(Buffer.concat([frameHead({ x: 0, y: 0, width: r.width, height: r.height }, r.width, r.height, seq, Date.now(), TEXTURE), info.sharedTextureHandle]));
  }

  /** the game is gone: its textures are ours again */
  takeBack() {
    for (const t of this.out.values()) t.release();
    this.out.clear();
    if (this.next) this.next.release();
    this.next = null;
  }

  /** @param {"shared" | "copy"} mode what works on this PC, for the next start @param {string} why */
  keepMode(mode, why) {
    this.log.info(`ingame: the pictures go to the game ${mode === "shared" ? "on the graphics card from the next start on" : "through the processor"}${why ? ` (${why})` : ""}`);
    try {
      fs.writeFileSync(this.file, JSON.stringify({ version: this.version, mode, why }));
      return true;
    } catch (e) {
      this.log.warn("ingame: how the pictures go could not be kept:", /** @type {Error} */ (e).message);
      return false;
    }
  }

  /** one small picture on the graphics card, only to see whether the game can open it */
  probe() {
    if (this.probing || this.mode !== "unknown" || !this.view || !this.shown || this.probes >= 3) return;
    this.probes++;
    const { BrowserWindow } = this.electron;
    const w = new BrowserWindow({ width: 64, height: 64, show: false, frame: false, skipTaskbar: true, webPreferences: { offscreen: { useSharedTexture: true }, javascript: false, contextIsolation: true, nodeIntegration: false, sandbox: true } });
    const p = { win: w, texture: /** @type {any} */ (null), end: (/** @type {boolean | null} */ ok, /** @type {string} */ why) => {
      if (this.probing !== p) return;
      this.probing = null;
      clearTimeout(late);
      if (p.texture) p.texture.release();
      if (!w.isDestroyed()) w.destroy();
      if (ok === null) return; // no answer: tried again with the next start
      this.mode = "copy"; // for this start; the window is made for it
      this.keepMode(ok ? "shared" : "copy", why);
    } };
    this.probing = p;
    const late = setTimeout(() => p.end(null, ""), 8000);
    w.webContents.on("paint", (/** @type {any} */ e) => {
      if (!e || !e.texture) return;
      if (p.texture || this.probing !== p || !this.view) return e.texture.release();
      p.texture = e.texture;
      const { width, height } = e.texture.textureInfo.codedSize;
      this.view.write(Buffer.concat([frameHead({ x: 0, y: 0, width, height }, width, height, 0, Date.now(), PROBE), e.texture.textureInfo.sharedTextureHandle]));
    });
    w.loadURL("data:text/html,<body style='background:%23123'>").catch(() => p.end(null, ""));
  }

  /** the game's word on the shared pictures @param {any} e */
  shareAnswer(e) {
    const why = String(e.why || "").replace(/[^\w .-]/g, "").slice(0, 60);
    if (this.probing) return this.probing.end(!!e.ok, why);
    if (e.ok || this.mode !== "shared" || this.gaveUp) return;
    // it worked at some other time (another graphics card since): the old way, and that needs a new window
    this.gaveUp = true;
    if (this.keepMode("copy", why)) this.call("again");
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
    // a move says which buttons are down, else the page takes a drag for over (sliders, marking text)
    const down = this.buttons || (this.buttons = new Set());
    if (e.t === "move") wc.sendInputEvent({ type: "mouseMove", modifiers: [...down].map((b) => b + "ButtonDown"), ...at });
    else if (e.t === "button") {
      if (e.down) down.add(button);
      else down.delete(button);
      wc.sendInputEvent({ type: e.down ? "mouseDown" : "mouseUp", button, clickCount: e.n || 1, ...at });
    }
    else if (e.t === "done") {
      const t = this.out.get(e.n);
      if (!t) return;
      this.out.delete(e.n);
      t.release();
      const next = this.next;
      this.next = null;
      if (next) this.share(next);
    } else if (e.t === "share") this.shareAnswer(e);
    else if (e.t === "shown") {
      this.shown = e.on !== false;
      this.pace();
      if (this.mode === "unknown") this.probe();
    } else if (e.t === "size") {
      const to = process.env.BOOSTHUB_INGAME_SIZE ? null : pageSize(e.w, e.h);
      if (to && (to[0] !== w || to[1] !== h)) {
        this.win.setContentSize(to[0], to[1]);
        this.zoom();
      }
    } else if (e.t === "wheel") wc.sendInputEvent({ type: "mouseWheel", deltaX: 0, deltaY: e.d * 120, canScroll: true, ...at });
    else if (e.t === "key") {
      const keyCode = keyName(e.k);
      const modifiers = [e.shift && "shift", e.ctrl && "control"].filter(Boolean);
      if (keyCode) wc.sendInputEvent({ type: e.down ? "keyDown" : "keyUp", keyCode, modifiers });
    } else if (e.t === "char") wc.sendInputEvent({ type: "char", keyCode: String.fromCodePoint(e.c) });
    else if (e.t === "free") this.on.free && this.on.free(); // the player came back from free play (the search goes on)
    else if (e.t === "pad") wc.executeJavaScript(`window.__rlcIngame && window.__rlcIngame.pad(${JSON.stringify(padState(e))})`).catch(() => {});
  }
}

module.exports = { PAGE, COMMAND, TEXTURE, PROBE, FPS, FPS_SLOW, FPS_HIDDEN, Ingame, viewMode, wanted, pageSize, panelPage, frameHead, union, keyName, padState, HEAD, MAGIC };
