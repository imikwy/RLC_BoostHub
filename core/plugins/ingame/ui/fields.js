"use strict";

/**
 * Lists to choose from, sliders and colours, for every field of the app at once (pages, windows, the game's own forms).
 * The browser's own lists and colour windows are drawn by the system: in a picture inside Rocket League they do not
 * close and look foreign. Its sliders lose the thumb as soon as the mouse is faster than the page. Here a list is the
 * menu's own (shell.openPicker, brought in front), a colour opens a window that closes like every other one, and a
 * slider follows the mouse wherever it is until the button is let go.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t } = ig;
  const shell = RLC.shell;
  const roots = [document, shell.root, shell.overlays.root, shell.sideHost && shell.sideHost.shadowRoot].filter(Boolean);
  const target = (/** @type {Event} */ e) => /** @type {any} */ (e.composedPath()[0]);
  const isRange = (/** @type {any} */ el) => !!el && el.tagName === "INPUT" && el.type === "range";
  const say = (/** @type {any} */ el, /** @type {string} */ type) => el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));

  // ------------------------------------------------------------------ lists

  // in front of everything, windows too (it was under the menu: with a controller nothing was to be seen)
  shell.overlays.root.append(shell.picker);
  // the mouse chose: nothing stays lit behind it
  shell.onPickerClosed = (/** @type {any} */ el) => (ctx.input.pointer ? el.focus({ preventScroll: true }) : ctx.focus.mark(el, true));

  window.addEventListener("mousedown", (e) => {
    const el = target(e);
    if (!el || !el.tagName) return;
    // the system's list and thumb never start; a click opens ours
    if (el.tagName === "SELECT" || el.tagName === "OPTION" || isRange(el)) e.preventDefault();
  }, true);
  window.addEventListener("click", (e) => {
    const el = target(e);
    if (!el || el.disabled) return;
    if (el.tagName === "SELECT") {
      e.preventDefault();
      shell.openPicker(el);
    } else if (el.tagName === "INPUT" && el.type === "color") {
      e.preventDefault();
      const box = el.closest("label");
      const name = el.getAttribute("aria-label") || (box && box.querySelector("span") ? box.querySelector("span").textContent.trim() : "");
      ig.paint({ title: name || L("Farbe", "Colour"), value: el.value, from: el, set: (/** @type {string} */ v) => ((el.value = v), say(el, "input"), say(el, "change")) });
    }
  }, true);
  window.addEventListener("keydown", (e) => {
    const el = target(e);
    if (!el || el.tagName !== "SELECT" || (e.key !== " " && e.key !== "F4")) return;
    e.preventDefault();
    const first = shell.openPicker(el);
    if (first) ctx.focus.mark(first, true);
  }, true);

  // ------------------------------------------------------------------ sliders

  /** how full it is, for the coloured part of its line */
  const fill = (/** @type {any} */ el) => {
    const min = Number(el.min || 0);
    el.style.setProperty("--p", String((Number(el.value) - min) / (Number(el.max || 100) - min || 1)));
  };
  for (const r of roots) {
    r.addEventListener("input", (/** @type {Event} */ e) => isRange(target(e)) && fill(target(e)), true);
    // a slider that was just drawn (css/fields.css starts this on every one)
    r.addEventListener("animationstart", (/** @type {any} */ e) => e.animationName === "ig-range" && isRange(target(e)) && fill(target(e)), true);
  }

  /** the value of a slider at a place on its line @param {number} share @param {any} el */
  ig.valueAt = (share, el) => {
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const step = Number(el.step) || 1;
    const v = min + Math.round((Math.max(0, Math.min(1, share)) * (max - min)) / step) * step;
    return String(Number(Math.min(max, v).toFixed(4)));
  };
  /** @type {{ el: any, key: string, root: any, left: number, width: number, x: number, raf: number, was: string } | null} */
  let drag = null;
  const THUMB = 26;
  /** the slider; what drew it may have drawn it again meanwhile */
  const held = () => {
    if (!drag) return null;
    if (drag.el.isConnected || !drag.key) return drag.el;
    return (drag.el = drag.root.querySelector(`[data-focus-key="${CSS.escape(drag.key)}"]`) || drag.el);
  };
  function follow() {
    if (!drag) return;
    drag.raf = 0;
    const el = held();
    const v = ig.valueAt((drag.x - drag.left) / drag.width, el);
    if (v === el.value) return;
    el.value = v;
    say(el, "input");
  }
  function drop() {
    if (!drag) return;
    cancelAnimationFrame(drag.raf);
    follow();
    const el = held();
    const changed = drag && el.value !== drag.was;
    drag = null;
    ig.dragging = false;
    if (changed) say(el, "change");
    setTimeout(ig.sync, 40);
  }
  window.addEventListener("pointerdown", (e) => {
    const el = target(e);
    if (e.button !== 0 || !isRange(el) || el.disabled) return;
    drop();
    const r = el.getBoundingClientRect();
    const thumb = THUMB * (el.currentCSSZoom || 1);
    drag = { el, key: el.getAttribute("data-focus-key") || "", root: el.getRootNode(), left: r.left + thumb / 2, width: Math.max(1, r.width - thumb), x: e.clientX, raf: 0, was: el.value };
    ig.dragging = true; // the page waits with drawing itself again (ui/frame.js)
    el.focus({ preventScroll: true });
    follow();
  }, true);
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!(e.buttons & 1)) return drop(); // let go where nobody saw it
    drag.x = e.clientX;
    if (!drag.raf) drag.raf = requestAnimationFrame(follow);
  }, true);
  window.addEventListener("pointerup", (e) => {
    if (!drag || e.button !== 0) return;
    drag.x = e.clientX;
    drop();
  }, true);
  window.addEventListener("pointercancel", drop, true);

  // ------------------------------------------------------------------ colours

  const PAINT = ["#d7263d", "#ff4b3e", "#ff7a1a", "#f2a516", "#f2c14e", "#ffe34d", "#b6e02e", "#4cc24a", "#1f8a4c", "#0f6b5c", "#17b8a6", "#35d0e8", "#2fa4ff", "#3a7bd5", "#2451c6", "#1b2a6b", "#5a3fd6", "#8b45e0", "#c04be0", "#f255b1", "#ff8fb8", "#7a4a2b", "#ffffff", "#c3ccd6", "#7c8894", "#38424d", "#101418"];
  ig.PAINT = PAINT;
  /** "#3a7bd5" as hue (0..360), saturation and brightness (0..100) @param {string} hex */
  ig.toHsv = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    const hue = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [Math.round(hue * 60), Math.round(max ? (d / max) * 100 : 0), Math.round(max * 100)];
  };
  /** @param {number[]} hsv */
  ig.toHex = ([hue, sat, val]) => {
    const f = (/** @type {number} */ n) => {
      const k = (n + hue / 60) % 6;
      const x = (val / 100) * (1 - (sat / 100) * Math.max(0, Math.min(k, 4 - k, 1)));
      return Math.round(x * 255).toString(16).padStart(2, "0");
    };
    return "#" + f(5) + f(3) + f(1);
  };
  /**
   * A colour: one of the usual ones with one press, or any other with three sliders or its code.
   * @param {{ title: any, value: string, set: (hex: string) => void, from?: any }} o  from: the field that is selected again afterwards
   */
  ig.paint = (o) => {
    let now = /^#[0-9a-f]{6}$/i.test(o.value || "") ? String(o.value).toLowerCase() : "#3a7bd5";
    const hsv = ig.toHsv(now);
    const big = h("div", { class: "fd-now" });
    const code = h("input", { class: "ig-in", type: "text", maxlength: 7, "data-focus-key": "fd/code", "aria-label": "HEX" });
    const parts = [L("Farbton", "Hue"), L("Sättigung", "Saturation"), L("Helligkeit", "Brightness")];
    const lines = parts.map((name, i) => h("input", { type: "range", min: "0", max: i ? "100" : "360", step: "1", value: String(hsv[i]), class: "fd-" + "hsv"[i], "data-focus-key": "fd/" + i, "aria-label": t(name), oninput: (/** @type {any} */ e) => ((hsv[i] = Number(e.target.value)), (now = ig.toHex(hsv)), show(true)) }));
    const show = (/** @type {boolean} */ text) => {
      big.style.background = now;
      for (const x of lines) {
        x.style.setProperty("--hue", ig.toHex([hsv[0], 100, 100]));
        x.style.setProperty("--dull", ig.toHex([hsv[0], 0, hsv[2]]));
        x.style.setProperty("--full", ig.toHex([hsv[0], 100, hsv[2]]));
        x.style.setProperty("--light", ig.toHex([hsv[0], hsv[1], 100]));
      }
      if (text) code.value = now.toUpperCase();
    };
    code.addEventListener("input", () => {
      const v = code.value.trim().replace(/^#?/, "#").toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(v)) return;
      now = v;
      ig.toHsv(v).forEach((/** @type {number} */ n, /** @type {number} */ i) => ((hsv[i] = n), (lines[i].value = String(n)), fill(lines[i])));
      show(false);
    });
    const take = () => {
      const v = code.value.trim().replace(/^#?/, "#").toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(v)) return ctx.ui.toast(t(L("Eine Farbe hat sechs Zeichen, zum Beispiel #3A7BD5", "A colour has six characters, for example #3A7BD5")), "error"), false;
      if (v !== o.value) o.set(v);
    };
    code.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => e.key === "Enter" && take() !== false && win.close());
    show(true);
    const win = ctx.ui.overlay({
      title: o.title,
      className: "ig-colour",
      render: (/** @type {HTMLElement} */ el) =>
        el.append(
          h("div", { class: "gr-colors" }, PAINT.map((hex) => h("button", { class: ["gr-paint", hex === now && "on"], "data-focus-key": "tl/paint/" + hex, "data-focus-default": hex === now ? "1" : null, title: hex.toUpperCase(), style: { background: hex }, onclick: () => (o.set(hex), win.close()) }))),
          h("div", { class: "ig-fd" }, h("div", { class: "fd-lines" }, lines.map((x, i) => h("label", null, h("span", null, t(parts[i])), x))), h("div", { class: "fd-side" }, big, code))
        ),
      buttons: [{ label: L("Abbrechen", "Cancel") }, { label: L("Übernehmen", "Apply"), kind: "primary", onClick: take }],
      onClose: () => o.from && o.from.isConnected && !ctx.input.pointer && ctx.focus.mark(o.from, true),
    });
  };
};
