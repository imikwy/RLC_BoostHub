"use strict";

/**
 * What makes the menu feel like a game's own with a controller: a keyboard on the screen for every text field, a light
 * knock in the hands and quiet sounds for what a press does. Everything hangs on the core's input (core/renderer/
 * input.js), before any page hears the button; with a keyboard or the mouse nothing of the first two is there.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t } = ig;
  const input = ctx.input;
  const on = (key) => ctx.settings.get(key) !== false;

  // ------------------------------------------------------------------ in the hands

  /** strength of the big and the small motor (0..1) and how long */
  const KNOCK = { confirm: [0, 0.22, 28], back: [0, 0.12, 20], error: [0.25, 0.3, 110], found: [0.65, 0.5, 420], won: [0.5, 0.7, 520], lost: [0.35, 0, 260] };
  function knock(kind) {
    const k = KNOCK[/** @type {keyof typeof KNOCK} */ (kind)];
    if (!k || input.mode === "keyboard" || !on("rumble")) return;
    // an Xbox controller is read by the plugin inside Rocket League: only that one can shake it
    if (input.mode === "xbox") return void ctx.invoke("rumble", { big: k[0], small: k[1], ms: k[2] }).catch(() => {});
    for (const p of input.pads()) {
      const m = /** @type {any} */ (p).vibrationActuator;
      if (m && m.playEffect) m.playEffect("dual-rumble", { duration: k[2], strongMagnitude: k[0], weakMagnitude: k[1] }).catch(() => {});
    }
  }

  // ------------------------------------------------------------------ in the ears

  // Small clicks made here, no files: a short knock of noise (the click itself) with a soft tone under it. All of them
  // go through one volume and a limiter, so nothing ever jumps out.
  /** @type {AudioContext | null} */ let au = null;
  /** @type {GainNode | null} */ let out = null;
  /** @type {AudioBuffer | null} */ let hiss = null;
  const LEVEL = { low: 0.6, normal: 1.3, high: 2.2 };
  const level = () => LEVEL[/** @type {keyof typeof LEVEL} */ (String(ctx.settings.get("soundLevel")))] || 1;
  function ears() {
    if (!au) {
      au = new AudioContext({ latencyHint: "interactive" });
      out = au.createGain();
      const top = au.createDynamicsCompressor();
      top.threshold.value = -10;
      top.ratio.value = 12;
      out.connect(top).connect(au.destination);
      hiss = au.createBuffer(1, Math.round(au.sampleRate * 0.25), au.sampleRate);
      const d = hiss.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (au.state === "suspended") au.resume();
    /** @type {GainNode} */ (out).gain.value = level();
    return au;
  }
  /** a gain that comes at once and dies away @param {number} at @param {number} v @param {number} ms @param {number} [rise] */
  function fade(at, v, ms, rise = 0.002) {
    const g = /** @type {AudioContext} */ (au).createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(v, at + rise);
    g.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
    return g;
  }
  /** one soft tone, from one height to another @param {{ f: number, to?: number, ms: number, v: number, at?: number, wave?: any, rise?: number }} o @param {AudioNode} [into] */
  function tone(o, into) {
    if (!au || !out) return;
    const at = au.currentTime + (o.at || 0) / 1000;
    const osc = au.createOscillator();
    osc.type = o.wave || "sine";
    osc.frequency.setValueAtTime(o.f, at);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, at + o.ms / 1000);
    osc.connect(fade(at, o.v, o.ms, o.rise)).connect(into || out);
    osc.start(at);
    osc.stop(at + o.ms / 1000 + 0.02);
  }
  /** the click: noise through a narrow window @param {{ f: number, to?: number, q?: number, ms: number, v: number, at?: number }} o */
  function click(o) {
    if (!au || !out || !hiss) return;
    const at = au.currentTime + (o.at || 0) / 1000;
    const src = au.createBufferSource();
    const band = au.createBiquadFilter();
    src.buffer = hiss;
    band.type = "bandpass";
    band.Q.value = o.q || 1.4;
    band.frequency.setValueAtTime(o.f, at);
    if (o.to) band.frequency.exponentialRampToValueAtTime(o.to, at + o.ms / 1000);
    src.connect(band).connect(fade(at, o.v, o.ms, 0.001)).connect(out);
    src.start(at, Math.random() * 0.1);
    src.stop(at + o.ms / 1000 + 0.02);
  }
  /** click: the knock(s), tone: what sounds under it @type {Record<string, { click?: any[], tone?: any[] }>} */
  const SOUND = {
    move: { click: [{ f: 3400, ms: 16, v: 0.16 }], tone: [{ f: 1180, to: 900, ms: 26, v: 0.028, wave: "triangle" }] },
    hover: { click: [{ f: 3800, ms: 12, v: 0.09 }] },
    tab: { click: [{ f: 1500, to: 3600, q: 1, ms: 60, v: 0.12 }], tone: [{ f: 700, to: 980, ms: 62, v: 0.035, wave: "triangle" }] },
    confirm: { click: [{ f: 2300, ms: 20, v: 0.24 }], tone: [{ f: 523, ms: 80, v: 0.07, wave: "triangle" }, { f: 784, ms: 150, v: 0.065, at: 46 }] },
    back: { click: [{ f: 1700, ms: 20, v: 0.18 }], tone: [{ f: 520, to: 330, ms: 110, v: 0.06, wave: "triangle" }] },
    error: { click: [{ f: 700, ms: 26, v: 0.2 }], tone: [{ f: 196, ms: 90, v: 0.07, wave: "triangle" }, { f: 165, ms: 160, v: 0.07, wave: "triangle", at: 100 }] },
    search: { click: [{ f: 900, to: 4200, q: 0.8, ms: 260, v: 0.1 }], tone: [{ f: 392, ms: 160, v: 0.06, wave: "triangle" }, { f: 587, ms: 260, v: 0.06, at: 90 }] },
    found: { tone: [{ f: 392, ms: 200, v: 0.09 }, { f: 587, ms: 220, v: 0.09, at: 110 }, { f: 784, ms: 520, v: 0.1, at: 220 }, { f: 1175, ms: 620, v: 0.035, at: 230 }] },
    won: { tone: [{ f: 523, ms: 180, v: 0.08 }, { f: 659, ms: 180, v: 0.08, at: 120 }, { f: 784, ms: 200, v: 0.08, at: 240 }, { f: 1047, ms: 560, v: 0.09, at: 360 }] },
    lost: { tone: [{ f: 392, to: 370, ms: 260, v: 0.07 }, { f: 294, to: 277, ms: 480, v: 0.07, at: 220 }] },
  };
  let lastAt = 0;
  function sound(kind) {
    const s = SOUND[kind];
    if (!s || !on("sounds")) return;
    const now = performance.now();
    const small = kind === "move" || kind === "hover";
    if (small && now - lastAt < 45) return;
    lastAt = now;
    try {
      ears();
      for (const o of s.click || []) click(o);
      for (const o of s.tone || []) tone(o);
    } catch (e) {
      /* no sound card: no sounds */
    }
  }

  // ---- the search: a calm pad that breathes, and a far ping every bar. It comes and goes softly
  const BAR_MS = 2400;
  /** @type {{ vol: GainNode, stop: () => void } | null} */ let humming = null;
  function hum() {
    const a = ears();
    const now = a.currentTime;
    const vol = a.createGain();
    vol.gain.setValueAtTime(0.0001, now);
    vol.gain.exponentialRampToValueAtTime(1, now + 1.4);
    vol.connect(/** @type {GainNode} */ (out));
    const soft = a.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 520;
    soft.connect(vol);
    // the breath: the filter opens and closes once a bar
    const breath = a.createOscillator();
    const deep = a.createGain();
    breath.frequency.value = 1000 / BAR_MS;
    deep.gain.value = 240;
    breath.connect(deep).connect(soft.frequency);
    const nodes = /** @type {OscillatorNode[]} */ ([breath]);
    for (const [f, v, d] of [[110, 0.024, -3], [110, 0.024, 4], [164.8, 0.016, 2], [246.9, 0.009, -4]]) {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = "triangle";
      o.frequency.value = f;
      o.detune.value = d;
      g.gain.value = v;
      o.connect(g).connect(soft);
      nodes.push(o);
    }
    // the ping, with its echo
    const echo = a.createDelay(1);
    const again = a.createGain();
    echo.delayTime.value = 0.3;
    again.gain.value = 0.34;
    echo.connect(again).connect(echo);
    echo.connect(vol);
    const bus = a.createGain();
    bus.connect(vol);
    bus.connect(echo);
    let n = 0;
    const ping = () => tone({ f: [659.3, 587.3, 659.3, 493.9][n++ % 4], ms: 620, v: 0.022, rise: 0.012 }, bus);
    const timer = setInterval(ping, BAR_MS);
    const first = setTimeout(ping, 500);
    nodes.forEach((o) => o.start(now));
    return {
      vol,
      stop() {
        clearInterval(timer);
        clearTimeout(first);
        const t0 = a.currentTime;
        vol.gain.cancelScheduledValues(t0);
        vol.gain.setValueAtTime(Math.max(0.0001, vol.gain.value), t0);
        vol.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
        nodes.forEach((o) => o.stop(t0 + 0.5));
        setTimeout(() => vol.disconnect(), 1400);
      },
    };
  }
  /** the search's sound on or off @param {boolean} yes */
  ig.searching = (yes) => {
    const want = !!yes && on("sounds") && ctx.settings.get("searchSound") !== false;
    if (want === !!humming) return;
    try {
      if (want) sound("search"), (humming = hum());
      else if (humming) humming.stop(), (humming = null);
    } catch (e) {
      humming = null;
    }
  };
  // ---- the mouse: a click sounds like a press, a button under the pointer like a step
  const PRESS = "button, [data-action], [role=button], .ig-item, select, input[type=checkbox]";
  const buttonOf = (/** @type {any} */ e) => e.composedPath().find((/** @type {any} */ x) => x.matches && x.matches(PRESS)) || null;
  let under = /** @type {any} */ (null);
  document.addEventListener("pointerover", (e) => {
    if (!e.isTrusted || e.pointerType !== "mouse") return;
    const b = buttonOf(e);
    if (b === under) return;
    under = b;
    if (b && !b.disabled) sound("hover");
  }, true);
  document.addEventListener("pointerdown", (e) => {
    if (!e.isTrusted || e.button !== 0) return;
    const b = buttonOf(e);
    if (b && !b.disabled) sound(b.closest(".g-back, .rlc-back") ? "back" : "confirm");
  }, true);

  /** what just happened: confirm, back, error, found (a match), won, lost */
  ig.feel = (kind) => (sound(kind), knock(kind));
  const toast = ctx.ui.toast;
  ctx.ui.toast = (/** @type {any} */ x, /** @type {any} */ kind) => {
    if (kind === "error") ig.feel("error");
    return toast.call(ctx.ui, x, kind);
  };

  // ------------------------------------------------------------------ the keyboard on the screen

  const DE = () => ctx.i18n.language() === "de";
  const PAGES = {
    abc: () => (DE() ? ["1234567890", "qwertzuiopü", "asdfghjklöä", "yxcvbnm.-_"] : ["1234567890", "qwertyuiop", "asdfghjkl'", "zxcvbnm.-_"]),
    sym: () => ["!?@#%&*/+=", "()[]{}<>|~", ":;,.\"'«»€$", "éèàçñßøåæœ", "ąćęłńóśźżš"],
    num: () => ["123", "456", "789", "-0."],
  };
  const TEXT = /^(text|search|number|url|email|tel|password|)$/;
  const isText = (el) => !!el && !el.disabled && !el.readOnly && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && TEXT.test(el.getAttribute("type") || "")));
  const active = () => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  };
  /** @type {{ el: any, key: string, box: HTMLElement, shown: HTMLElement, page: "abc"|"sym"|"num", shift: boolean, row: number, col: number } | null} */
  let kb = null;

  function open(el) {
    if (ctx.settings.get("screenKeys") !== true) return; // off by itself (settings): the field waits for the real keyboard
    if (kb && kb.el === el) return;
    close();
    const box = h("div", { class: "ig-kb", role: "dialog" });
    kb = { el, key: el.getAttribute("data-focus-key") || "", box, shown: h("div", { class: "ig-kb-text" }), page: el.type === "number" ? "num" : "abc", shift: el.type !== "number" && !el.value, row: 1, col: 0 };
    if (el.type !== "number") el.setSelectionRange(el.value.length, el.value.length);
    RLC.shell.overlays.root.append(box);
    // a window with the field goes up: what it offers while you write stays in sight
    const win = el.closest(".rlc-ov-box");
    if (win) win.classList.add("ig-kb-above");
    draw();
  }
  function close() {
    if (!kb) return;
    const { box } = kb;
    kb = null;
    for (const w of RLC.shell.overlays.root.querySelectorAll(".ig-kb-above")) w.classList.remove("ig-kb-above");
    box.classList.add("out");
    setTimeout(() => box.remove(), 180);
  }
  /** the field; a page that was drawn again has a new one with the same name */
  function field() {
    if (kb.el.isConnected) return kb.el;
    const a = active();
    if (isText(a) && (!kb.key || a.getAttribute("data-focus-key") === kb.key)) return (kb.el = a);
    const again = kb.key && ig.root.querySelector(`[data-focus-key="${CSS.escape(kb.key)}"]`);
    return isText(again) ? (again.focus(), (kb.el = again)) : null;
  }
  const caret = (el) => (el.type === "number" ? el.value.length : el.selectionStart == null ? el.value.length : el.selectionStart);
  function write(value, at) {
    const el = field();
    if (!el) return close();
    if (el.maxLength > 0 && value.length > el.maxLength) return ig.feel("error");
    el.value = value;
    if (el.type !== "number") el.setSelectionRange(at, at);
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    show();
  }
  function put(s) {
    const el = field();
    if (!el) return close();
    const at = caret(el);
    write(el.value.slice(0, at) + s + el.value.slice(at), at + s.length);
    if (kb && kb.shift && kb.page === "abc") (kb.shift = false), draw();
  }
  function rub() {
    const el = field();
    if (!el) return close();
    const at = caret(el);
    if (at > 0) write(el.value.slice(0, at - 1) + el.value.slice(at), at - 1);
  }
  function step(n) {
    const el = field();
    if (!el || el.type === "number") return;
    const at = Math.max(0, Math.min(el.value.length, caret(el) + n));
    el.setSelectionRange(at, at);
    show();
  }
  /** Enter in the field, as with a real keyboard: a window takes the text, a chat sends it */
  function done() {
    const el = field();
    close();
    if (!el) return;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true, cancelable: true }));
  }
  async function paste() {
    const s = await navigator.clipboard.readText().catch(() => "");
    if (kb && s) put(s.replace(/[\r\n]+/g, " ").trim());
  }

  /** the rows as they are now: [{ label, run, wide }] */
  function rows() {
    const chars = PAGES[kb.page]().map((r) => [...r].map((c) => ((x) => ({ label: x, run: () => put(x) }))(kb.shift && kb.page === "abc" ? c.toUpperCase() : c)));
    const last = [
      kb.page === "num" ? null : { label: kb.page === "abc" ? "#+=" : "ABC", wide: 1.5, run: () => ((kb.page = kb.page === "abc" ? "sym" : "abc"), draw()) },
      kb.page === "abc" ? { label: t(L("Gross", "Shift")), on: kb.shift, wide: 1.7, run: () => ((kb.shift = !kb.shift), draw()) } : null,
      kb.page === "num" ? null : { label: t(L("Leerzeichen", "Space")), wide: 3.4, run: () => put(" ") },
      { label: t(L("Einfügen", "Paste")), wide: 1.8, run: paste },
      { label: t(L("Löschen", "Delete")), wide: 1.8, run: rub },
      { label: t(L("Fertig", "Done")), wide: 1.9, go: true, run: done },
    ].filter(Boolean);
    return [...chars, last];
  }
  function show() {
    if (!kb) return;
    const el = field();
    if (!el) return;
    const at = caret(el);
    const v = el.type === "password" ? "•".repeat(el.value.length) : el.value;
    // what is typed around the cursor; an empty field shows what belongs in it
    kb.shown.replaceChildren(h("span", null, v.slice(0, at)), h("i"), h("span", { class: v ? "" : "dim" }, v ? v.slice(at) : el.placeholder || ""));
    const mark = kb.shown.querySelector("i");
    if (mark) mark.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function draw() {
    const all = rows();
    kb.row = Math.max(0, Math.min(all.length - 1, kb.row));
    kb.col = Math.max(0, Math.min(all[kb.row].length - 1, kb.col));
    kb.box.classList.toggle("num", kb.page === "num");
    const hint = (a, x) => h("span", { class: "ig-kb-h" }, ig.keys(a), h("span", null, t(x)));
    kb.box.replaceChildren(
      kb.shown,
      ...all.map((r, y) => h("div", { class: "ig-kb-row" }, r.map((k, x) => h("button", { class: ["ig-kb-k rlc-no-focus", y === kb.row && x === kb.col && "at", k.on && "on", k.go && "go"], tabindex: "-1", style: { flexGrow: String(k.wide || 1) }, onpointerdown: (/** @type {Event} */ e) => e.preventDefault(), onclick: () => k.run() }, k.label)))),
      h("div", { class: "ig-kb-foot" }, hint("aux", L("Löschen", "Delete")), hint("aux2", L("Leerzeichen", "Space")), hint("pages", L("Cursor", "Cursor")), hint("menuL", L("Gross", "Shift")), hint("options", L("Fertig", "Done")), hint("back", L("Schliessen", "Close")))
    );
    show();
  }
  /** a button while the keyboard is up; the rows are of different lengths: the place across is kept */
  function press(a) {
    const all = rows();
    if (a === "up" || a === "down") {
      const n = all[kb.row].length;
      const centre = kb.box.querySelector(".ig-kb-k.at").getBoundingClientRect();
      kb.row = (kb.row + (a === "down" ? 1 : -1) + all.length) % all.length;
      const line = kb.box.querySelectorAll(".ig-kb-row")[kb.row];
      const mid = centre.left + centre.width / 2;
      const gap = (/** @type {Element} */ e) => ((r) => (mid < r.left ? r.left - mid : mid > r.right ? mid - r.right : 0))(e.getBoundingClientRect());
      const keys = [...line.children];
      kb.col = keys.length === n ? kb.col : keys.reduce((best, e, i) => (gap(e) < gap(keys[best]) ? i : best), 0);
    } else if (a === "left" || a === "right") kb.col = (kb.col + (a === "right" ? 1 : -1) + all[kb.row].length) % all[kb.row].length;
    else if (a === "confirm") return all[kb.row][kb.col].run();
    else if (a === "aux") return rub();
    else if (a === "aux2") return put(" ");
    else if (a === "prev") return step(-1);
    else if (a === "next") return step(1);
    else if (a === "prevTab" || a === "quick") kb.shift = !kb.shift;
    else if (a === "menu") return done();
    else if (a === "back") return close();
    else return;
    draw();
  }

  // Y opens on its first post, not on the button that closes it
  // a quiet timeline: its menu, never the X (Enter would close the site right away)
  ctx.focus.preferStart("#office-root .xs-nav");
  ctx.focus.preferStart('[data-focus-key^="ypost/"]');

  // ------------------------------------------------------------------ from the list to its panel and back

  /**
   * The core only goes sideways to what is at the same height. Here a list stands left and the panel of what is
   * selected right: "right" always reaches the panel's nearest button, "left" always the selected line of the list. Up and down stay in their column.
   */
  /** what scrolls up and down inside an element, the biggest one; or the element itself @param {Element | null} el */
  const scrolls = (el) => {
    let best = null;
    let most = 0;
    for (const x of el ? [el, ...el.querySelectorAll("*")] : []) {
      if (x.scrollHeight <= x.clientHeight + 4 || !/(auto|scroll)/.test(getComputedStyle(x).overflowY)) continue;
      const area = x.clientWidth * x.clientHeight;
      if (area > most) (most = area), (best = x);
    }
    return best;
  };
  /**
   * What the right stick moves on a screen of this menu. The list itself follows the selection, so beside a list the
   * panel with the long text comes first; then what is around the selection; then whatever scrolls here.
   */
  function scroller() {
    const root = ctx.focus.findFront ? ctx.focus.findFront() : null;
    if (!root) return null;
    const cur = ctx.focus.current && root.contains(ctx.focus.current) ? ctx.focus.current : null;
    const left = cur && cur.closest(".g-left");
    const panel = left && left.parentElement && scrolls(left.parentElement.querySelector(":scope > .g-right"));
    if (panel) return panel;
    for (let x = cur; x && x !== root; x = x.parentElement) if (x.scrollHeight > x.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(x).overflowY)) return x;
    return scrolls(cur && cur.closest(".g-left, .g-right")) || scrolls(root);
  }
  ig.scrollBy = (/** @type {number} */ dx, /** @type {number} */ dy) => {
    const el = scroller();
    if (!el) return false;
    el.scrollBy(dx, dy);
    return true;
  };
  /** up and down where nothing (more) can be selected: a list to read moves on by itself */
  function readOn(/** @type {string} */ dir) {
    const front = ctx.focus.findFront ? ctx.focus.findFront() : null;
    const areas = ctx.focus.areas();
    if (!front || areas.length !== 1 || areas[0] !== front) return false;
    const cur = ctx.focus.current && front.contains(ctx.focus.current) ? ctx.focus.current : null;
    const el = scrolls(cur ? cur.closest(".g-left, .g-right") : front);
    if (!el) return false;
    const down = dir === "down";
    if (down ? el.scrollTop >= el.scrollHeight - el.clientHeight - 1 : el.scrollTop <= 0) return false;
    el.scrollBy({ top: (down ? 1 : -1) * Math.max(120, el.clientHeight * 0.45), behavior: "smooth" });
    return true;
  }

  /**
   * Y's timeline: up and down go from post to post, not through every name and link on the way. The author is one step
   * to the left of the text, the translation one to the right. An open answer box is walked through as it stands.
   * @param {string} dir
   */
  function alongPosts(dir) {
    const cur = ctx.focus.current;
    const post = cur && cur.isConnected ? cur.closest("#office-root .xs-feed .x-post") : null;
    if (!post || post.querySelector(".x-reply-box")) return false;
    const mainOf = (/** @type {Element} */ p) => p.querySelector('[data-focus-key^="ypost/"]');
    const mine = mainOf(post);
    let to = null;
    if (dir === "up" || dir === "down") {
      const all = [...post.parentElement.querySelectorAll(":scope > .x-post")].filter((p) => mainOf(p) && p.getClientRects().length);
      const next = all[all.indexOf(post) + (dir === "down" ? 1 : -1)];
      to = next && mainOf(next);
    } else if (cur === mine) to = post.querySelector(dir === "left" ? ".x-name[data-action]" : ".x-translate button, .x-reply-btn");
    else if ((dir === "right" && cur.matches(".x-name")) || (dir === "left" && !cur.matches(".x-name"))) to = mine;
    // further left the places of Y, wherever the post stands
    if (!to && dir === "left") to = document.querySelector("#office-root .xs-rail .xs-nav.on");
    if (!to) return false;
    ctx.focus.mark(to, true);
    return true;
  }

  /** @type {Element | null} */ let beside = null;
  const candidates = ctx.focus.candidates.bind(ctx.focus);
  ctx.focus.candidates = () => (beside ? candidates().filter((/** @type {Element} */ e) => !beside.contains(e)) : candidates());
  const move = ctx.focus.move.bind(ctx.focus);
  ctx.focus.move = (/** @type {string} */ dir) => {
    if (alongPosts(dir)) return true;
    const was = ctx.focus.current;
    const column = was && was.isConnected && (dir === "up" || dir === "down") && was.closest(".g-left, .g-right");
    beside = column && column.parentElement ? column.parentElement.querySelector(column.classList.contains("g-left") ? ":scope > .g-right" : ":scope > .g-left") : null;
    let moved = false;
    try {
      moved = move(dir);
    } finally {
      beside = null;
    }
    if (dir === "up" || dir === "down") return moved || readOn(dir);
    if (ctx.focus.current !== was) return moved;
    const from = was && was.isConnected && was.closest(dir === "right" ? ".g-left" : ".g-right");
    const to = from && from.parentElement && from.parentElement.querySelector(dir === "right" ? ":scope > .g-right" : ":scope > .g-left");
    if (!to) return moved;
    const there = ctx.focus.candidates().filter((/** @type {Element} */ e) => to.contains(e));
    if (!there.length) return moved;
    const y = (/** @type {Element} */ e) => ((r) => r.top + r.height / 2)(e.getBoundingClientRect());
    const mine = y(was);
    const near = there.reduce((/** @type {any} */ a, /** @type {any} */ b) => (Math.abs(y(b) - mine) < Math.abs(y(a) - mine) ? b : a));
    ctx.focus.mark((dir === "left" && there.find((/** @type {Element} */ e) => e.classList.contains("on"))) || near, true);
    return true;
  };

  // ------------------------------------------------------------------ first in line for every button

  const TAB = new Set(["prev", "next", "prevTab", "nextTab", "quick", "social"]);
  const MOVE = new Set(["up", "down", "left", "right"]);
  let confirmedAt = 0;
  const emit = input.emit.bind(input);
  input.emit = (/** @type {string} */ action, /** @type {string} */ source, /** @type {any} */ event) => {
    const pad = source === "gamepad";
    if (kb && pad) {
      if (action === "scroll") return true;
      sound(action === "confirm" ? "move" : MOVE.has(action) ? "move" : action === "back" ? "back" : "tab");
      press(action);
      return true;
    }
    // a real key: the player types with a keyboard again
    if (kb && source === "keyboard" && action !== "back") close();
    if (kb && action === "back") return close(), true;
    if (pad && action === "confirm") {
      const at = [ctx.focus.current, active()].find(isText);
      if (at) {
        sound("confirm");
        at.focus();
        open(at);
        return true;
      }
      confirmedAt = performance.now();
    }
    const was = ctx.focus.current;
    const used = emit(action, source, event);
    if (action === "scroll" || (source !== "gamepad" && source !== "keyboard")) return used;
    if (MOVE.has(action)) {
      if (ctx.focus.current !== was || (used && ctx.focus.current && ctx.focus.current.isConnected === false)) sound("move");
    } else if (!used) return used;
    else if (action === "confirm") ig.feel("confirm");
    else if (action === "back") ig.feel("back");
    else if (TAB.has(action)) sound("tab");
    else sound("confirm");
    return used;
  };
  // a window that asks for text starts in its field: with a controller the keyboard is there at once
  document.addEventListener(
    "focusin",
    (e) => {
      const el = e.composedPath()[0];
      if (!isText(el) || input.mode === "keyboard" || input.pointer) return;
      if (performance.now() - confirmedAt < 700) open(el);
    },
    true
  );
  const canHold = input.canHold;
  input.canHold = (/** @type {string} */ a) => (kb ? false : canHold(a));
  // the field went away with its window: so does the keyboard; the real keyboard or the mouse takes over
  setInterval(() => kb && !field() && close(), 400);
  input.onPointer((/** @type {boolean} */ p) => p && kb && !kb.box.matches(":hover") && close());
};
