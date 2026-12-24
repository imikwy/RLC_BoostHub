"use strict";

/**
 * Overlays: dialogs above everything (the game's own dialogs included), one look for every feature.
 *
 *   const o = RLC.ui.overlay({ kind: "popup", title, text, render(el), buttons: [...], onClose })
 *   const pick = await RLC.ui.choice({ title, text, options: [{ label, value, hint, primary }] })
 *
 * Overlays stack: the newest one has the controller focus, "back" closes it (unless dismiss: false)
 * and the one below gets the focus again. Plugin styles added with ctx.ui.addStyle reach overlays too.
 */
const { h } = require("./dom");

/** a click beside a window closes it, but not in its first moment */
const BESIDE_MS = 450;

const CSS = `
.rlc-ov { position: fixed; inset: 0; display: grid; place-items: center; pointer-events: auto; font-family: var(--rlc-font); color: var(--rlc-text);
  background: radial-gradient(1200px 700px at 50% 30%, rgba(229,180,83,.07), transparent 60%), rgba(6,7,10,.72); backdrop-filter: blur(6px);
  animation: rlc-ov-in var(--rlc-speed) ease-out both; }
.rlc-ov.full { place-items: stretch; background: var(--rlc-bg); backdrop-filter: none; }
.rlc-ov-box { position: relative; width: min(620px, calc(100vw - 80px)); max-height: calc(100vh - 120px); display: flex; flex-direction: column; border: 1px solid var(--rlc-line-2);
  border-radius: 18px; background: linear-gradient(180deg, #171a20, #111318); box-shadow: var(--rlc-shadow); overflow: hidden; animation: rlc-ov-pop 220ms cubic-bezier(.2,.9,.3,1.2) both; }
.rlc-ov.wide .rlc-ov-box { width: min(980px, calc(100vw - 80px)); }
.rlc-ov.full .rlc-ov-box { width: auto; max-height: none; border: 0; border-radius: 0; background: none; box-shadow: none; }
.rlc-ov-head { padding: 26px 64px 6px 30px; }
.rlc-ov-x { position: absolute; top: 14px; right: 14px; z-index: 2; width: 34px; height: 34px; display: grid; place-items: center; padding: 0;
  border-radius: 50%; border: 1px solid var(--rlc-line-2); background: rgba(255,255,255,.04); color: var(--rlc-text-dim); cursor: pointer;
  font: 400 20px/1 var(--rlc-font); transition: color var(--rlc-speed), border-color var(--rlc-speed), background var(--rlc-speed); }
.rlc-ov-x:hover { color: var(--rlc-text); border-color: var(--rlc-gold); background: var(--rlc-gold-soft); }
.rlc-ov.full .rlc-ov-x { position: fixed; top: calc(var(--rlc-ui-top, 0px) + 18px); right: 22px; }
.rlc-ov-kicker { font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--rlc-gold); font-weight: 700; }
.rlc-ov-title { margin: 6px 0 0; font-size: 26px; font-weight: 800; line-height: 1.15; }
.rlc-ov-text { margin: 10px 0 0; color: var(--rlc-text-dim); font-size: 15px; line-height: 1.5; white-space: pre-line; }
.rlc-ov-body { padding: 14px 30px; overflow: auto; min-height: 0; }
.rlc-ov-body:empty { display: none; }
.rlc-ov-foot { display: flex; gap: 10px; justify-content: flex-end; padding: 16px 30px 24px; }
.rlc-ov-foot:empty { display: none; }
.rlc-ov-opts { display: grid; gap: 10px; padding: 16px 30px 26px; overflow: auto; min-height: 0; }
.rlc-ov-opt { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 4px 14px; text-align: left; padding: 14px 18px; border-radius: 14px;
  border: 1px solid var(--rlc-line-2); background: rgba(255,255,255,.035); color: var(--rlc-text); font: inherit; }
.rlc-ov-opt b { font-size: 15px; }
.rlc-ov-opt small { grid-column: 1; color: var(--rlc-text-dim); font-size: 13px; }
.rlc-ov-opt .rlc-ov-tag { grid-row: 1 / span 2; grid-column: 2; font-size: 12px; font-weight: 700; color: var(--rlc-gold); }
.rlc-ov-opt:hover, .rlc-ov-opt.gp-focus { border-color: var(--rlc-gold); background: var(--rlc-gold-soft); }
.rlc-ov-opt.primary { border-color: rgba(229,180,83,.45); }
.rlc-ov-opt.danger b { color: var(--rlc-bad); }
/* notifications stay readable above an open dialog (they never take the focus) */
.rlc-notes { position: fixed; z-index: 2; right: 28px; top: calc(var(--rlc-ui-top, 0px) + 96px); display: grid; gap: 12px; width: 370px; }
.rlc-note { pointer-events: auto; padding: 16px 18px 14px; border-radius: 14px; background: rgba(21,24,30,.97); border: 1px solid rgba(229,180,83,.5);
  box-shadow: 0 18px 50px rgba(0,0,0,.55), inset 3px 0 0 var(--rlc-gold); animation: rlc-ov-pop .28s ease-out both; }
.rlc-note.bad { border-color: rgba(232,102,95,.55); box-shadow: 0 18px 50px rgba(0,0,0,.55), inset 3px 0 0 var(--rlc-bad); }
.rlc-note.bad .rlc-note-k { color: var(--rlc-bad); }
.rlc-note-k { display: flex; align-items: center; gap: 8px; color: var(--rlc-gold); font-size: 11.5px; font-weight: 750; letter-spacing: .1em; text-transform: uppercase; }
.rlc-note-t { margin: 6px 0 4px; font-size: 17px; font-weight: 750; }
.rlc-note-x { color: var(--rlc-text-dim); font-size: 13.5px; line-height: 1.45; white-space: pre-line; }
.rlc-note-b { display: flex; gap: 8px; margin-top: 12px; }
.rlc-note-b button { display: inline-flex; align-items: center; gap: 8px; padding: 7px 12px; border-radius: 9px; border: 1px solid var(--rlc-line-2); background: rgba(255,255,255,.05);
  color: var(--rlc-text); font: 600 13px var(--rlc-font); }
.rlc-note-b button.go { background: var(--rlc-gold); border-color: transparent; color: var(--rlc-gold-ink); }
.rlc-note-b .rlc-key { font-size: 11px; padding: 1px 6px; border-radius: 5px; background: rgba(0,0,0,.25); }
@keyframes rlc-ov-in { from { opacity: 0; } }
@keyframes rlc-ov-pop { from { opacity: 0; transform: translateY(12px) scale(.98); } }
`;

class Overlays {
  /** @param {{ theme: string, focus: any, shell: any, t: (x: any, v?: any) => string, dress?: (css: string) => string, extra?: string }} opts */
  constructor(opts) {
    this.focus = opts.focus;
    this.shell = opts.shell;
    this.t = opts.t;
    /** the look of this window for a style sheet (inside Rocket League: ingame-skin.js) @type {(css: string) => string} */
    this.dress = opts.dress || ((css) => css);
    /** @type {{ el: HTMLElement, close: (v?: any) => void, dismiss: boolean }[]} */
    this.stack = [];
    /** the notifications up now, newest first @type {{ close: () => void, hint: any }[]} */
    this.noteList = [];
    /** is this a quiet moment? then new cards wait @type {(() => boolean) | null} */
    this.quiet = null;
    /** @type {{ def: any, handle: any, off: boolean }[]} */
    this.waiting = [];
    /** @type {HTMLElement|null} */
    this.notes = null;
    // above the game's dialogs (z-index 55-91) and the core frame
    const host = document.getElementById("rlc-core-overlays") || document.createElement("div");
    host.id = "rlc-core-overlays";
    host.style.cssText = "position:fixed;inset:0;z-index:96;pointer-events:none;";
    document.documentElement.appendChild(host);
    this.root = host.shadowRoot || host.attachShadow({ mode: "open" });
    this.root.append(h("style", null, opts.theme), h("style", null, this.dress(CSS)), opts.extra ? h("style", null, opts.extra) : "");
  }

  /** a stylesheet for overlay content (ctx.ui.addStyle sends plugin styles here too) */
  addStyle(/** @type {string} */ css) {
    const el = h("style", null, css);
    this.root.appendChild(el);
    return () => el.remove();
  }

  top() {
    const o = this.stack[this.stack.length - 1];
    return o ? o.el : null;
  }

  get open() {
    return this.stack.length > 0;
  }

  /** "back": close the newest overlay; true when one was there (a fixed one stays, the input is used anyway) */
  back() {
    const o = this.stack[this.stack.length - 1];
    if (!o) return false;
    if (o.dismiss) o.close(null);
    return true;
  }

  /**
   * @param {{ kind?: "popup"|"wide"|"full", kicker?: string, title?: any, text?: any, className?: string,
   *   render?: (body: HTMLElement, o: any) => void, buttons?: { label: any, value?: any, kind?: string, onClick?: () => any }[],
   *   dismiss?: boolean, onClose?: (value: any) => void }} def
   */
  show(def = {}) {
    const t = (/** @type {any} */ x) => (x == null ? "" : typeof x === "string" ? x : this.t(x));
    const body = h("div", { class: "rlc-ov-body" });
    const foot = h("div", { class: "rlc-ov-foot" });
    const head =
      def.title || def.text || def.kicker
        ? h(
            "div",
            { class: "rlc-ov-head" },
            def.kicker ? h("div", { class: "rlc-ov-kicker" }, t(def.kicker)) : null,
            def.title ? h("h2", { class: "rlc-ov-title" }, t(def.title)) : null,
            def.text ? h("p", { class: "rlc-ov-text" }, t(def.text)) : null
          )
        : null;
    const dismiss = def.dismiss !== false;
    // the mouse way out: an X in the corner (the pad uses "back"; the X is not a focus stop) and a click beside the box
    const x = dismiss
      ? h(
          "button",
          {
            class: "rlc-ov-x rlc-no-focus",
            tabindex: "-1",
            "aria-label": t({ de: "Schliessen", en: "Close", fr: "Fermer", es: "Cerrar", pt: "Fechar", it: "Chiudi", pl: "Zamknij" }),
            title: t({ de: "Schliessen", en: "Close", fr: "Fermer", es: "Cerrar", pt: "Fechar", it: "Chiudi", pl: "Zamknij" }),
            onclick: () => handle.close(null),
          },
          "\u2715"
        )
      : null;
    const box = h("div", { class: "rlc-ov-box", role: "dialog", "aria-modal": "true" }, x, head, body, foot);
    const el = h("div", { class: `rlc-ov ${def.kind || "popup"} ${def.className || ""}` }, box);
    if (dismiss && def.kind !== "full") {
      // a click beside the box closes it, but never throws away what was typed (Esc and the X still do)
      let typed = false;
      const born = Date.now(); // the second half of a double click on what opened it is no click beside it
      body.addEventListener("input", (e) => {
        const i = /** @type {any} */ (e.composedPath ? e.composedPath()[0] : e.target);
        if (i && (i.tagName === "TEXTAREA" || (i.tagName === "INPUT" && !/^(range|checkbox|radio|color|button)$/.test(i.type)))) typed = String(i.value || "").length > 0 || typed;
      });
      el.addEventListener("mousedown", (e) => {
        if (e.target === el && !typed && Date.now() - born > BESIDE_MS) handle.close(null);
      });
    }
    let answering = false; // a button whose answer takes a moment counts once
    let closed = false;
    // Enter in a field sends it and closes the window: the same press must not go on to the button that has the focus
    // now, the one that opened the window (it opened again right away)
    el.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
      if (!closed || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      e.stopPropagation();
    });
    const handle = {
      el,
      box,
      body,
      foot,
      /** @param {any} [value] */
      close: (value) => {
        if (closed) return;
        closed = true;
        el.remove();
        this.stack = this.stack.filter((x) => x !== entry);
        this.focus.unmark();
        this.shell.update && this.shell.update();
        if (def.onClose) {
          try {
            def.onClose(value === undefined ? null : value);
          } catch (e) {
            console.error("[rlc-core] overlay onClose failed:", e);
          }
        }
        if (this.top()) setTimeout(() => this.focus.ensure(), 0);
      },
      /** draw the body again */
      update: () => {
        body.textContent = "";
        if (def.render) def.render(body, handle);
        setTimeout(() => this.focus.ensure(), 0);
      },
    };
    const entry = { el, close: handle.close, dismiss };
    for (const b of def.buttons || []) {
      foot.append(
        h(
          "button",
          {
            class: `rlc-btn ${b.kind || ""}`,
            onclick: async () => {
              if (answering) return;
              answering = true;
              try {
                const r = b.onClick ? await b.onClick() : undefined;
                if (r !== false) handle.close(b.value !== undefined ? b.value : r);
              } finally {
                answering = false;
              }
            },
          },
          t(b.label)
        )
      );
    }
    if (def.render) def.render(body, handle);
    this.root.appendChild(el);
    this.stack.push(entry);
    this.focus.unmark();
    setTimeout(() => this.focus.ensure(), 0);
    return handle;
  }

  /**
   * A notification card at the top right; it does not take the focus. The newest one's action runs with the "aux"
   * button (Y on a pad, V on the keyboard) while it is up. At most three are up: a fourth closes the oldest.
   * @param {{ kicker?: any, title: any, text?: any, kind?: "bad", icon?: Node, timeout?: number, action?: { label: any, run: () => void } }} def
   */
  notify(def) {
    const plain = !!def.plain; // a short message: no buttons, gone by itself, and never held back
    // a moment that belongs to one thing (the locker room, a training): the cards wait, the newest three come after it
    if (!plain && this.isQuiet()) {
      const later = { def, handle: /** @type {any} */ (null), off: false };
      this.waiting = [...(this.waiting || []), later].slice(-3);
      if (!this.releaser) {
        this.releaser = setInterval(() => {
          this.release();
          if (this.waiting && this.waiting.length) return;
          clearInterval(this.releaser);
          this.releaser = 0;
        }, 900);
        if (this.releaser && this.releaser.unref) this.releaser.unref(); // (only in the tests)
      }
      return { close: () => ((later.off = true), later.handle && later.handle.close()) };
    }
    const t = (/** @type {any} */ x) => (x == null ? "" : typeof x === "string" ? x : this.t(x));
    if (!this.notes) {
      this.notes = h("div", { class: "rlc-notes" });
      this.root.appendChild(this.notes);
    }
    let timer = 0;
    const close = () => {
      clearTimeout(timer);
      el.remove();
      this.noteList = this.noteList.filter((n) => n !== note);
      this._noteHint();
    };
    const run = () => {
      close();
      if (def.action) def.action.run();
    };
    const el = h(
      "div",
      { class: `rlc-note ${def.kind || ""}${plain ? " plain" : ""}` },
      plain && !def.kicker ? null : h("div", { class: "rlc-note-k" }, def.icon || null, t(def.kicker || "")),
      h("div", { class: "rlc-note-t" }, t(def.title)),
      def.text ? h("div", { class: "rlc-note-x" }, t(def.text)) : null,
      plain ? null : h(
        "div",
        { class: "rlc-note-b" },
        def.action ? h("button", { class: "go", onclick: run }, h("span", { class: "rlc-key" }, "V"), t(def.action.label)) : null,
        h("button", { onclick: close }, t({ de: "Schliessen", en: "Close", fr: "Fermer", es: "Cerrar", pt: "Fechar", it: "Chiudi", pl: "Zamknij" }))
      )
    );
    const note = { close, hint: def.action ? { action: "aux", key: "V", label: def.action.label, run } : null };
    this.notes.prepend(el);
    this.noteList.unshift(note);
    for (const old of this.noteList.slice(3)) old.close();
    this._noteHint();
    timer = setTimeout(close, def.timeout || 9000);
    return { close };
  }

  /**
   * Do cards wait now? A series that is simulated game by game is worked out before its first kickoff: what the world
   * writes about it ("lost to polska gurom") told its end in the middle of game 2.
   */
  isQuiet() {
    if (this.quiet && this.quiet()) return true;
    return typeof document !== "undefined" && !!document.querySelector && !!document.querySelector(".ow-seriessim");
  }

  /** the quiet moment is over: the cards that waited, one after the other */
  release() {
    if (!this.waiting || !this.waiting.length || this.isQuiet()) return;
    const x = /** @type {any} */ (this.waiting.shift());
    if (!x.off) x.handle = this.notify(x.def);
  }

  /** the button bar shows one notification's action, the newest one's: the button can only run one */
  _noteHint() {
    const first = this.noteList.find((n) => n.hint);
    this.shell.setContextHints("rlc.note", first && first.hint ? [first.hint] : []);
  }

  /**
   * Ask the player to pick one answer. Resolves with the option's value, or null when closed with "back".
   * @param {{ kicker?: any, title: any, text?: any, options: { label: any, hint?: any, tag?: any, value: any, kind?: string, first?: boolean }[], dismiss?: boolean }} def
   *   first: selected when the dialog opens (else the first option is)
   */
  choice(def) {
    const t = (/** @type {any} */ x) => (x == null ? "" : typeof x === "string" ? x : this.t(x));
    return new Promise((resolve) => {
      const o = this.show({
        kicker: def.kicker,
        title: def.title,
        text: def.text,
        dismiss: def.dismiss,
        onClose: (v) => resolve(v),
        render: (body) => {
          body.className = "rlc-ov-opts";
          for (const opt of def.options || []) {
            body.append(
              h(
                "button",
                { class: `rlc-ov-opt ${opt.kind || ""}`, "data-focus-default": opt.first ? "1" : null, onclick: () => o.close(opt.value) },
                h("b", null, t(opt.label)),
                opt.hint ? h("small", null, t(opt.hint)) : null,
                opt.tag ? h("span", { class: "rlc-ov-tag" }, t(opt.tag)) : null
              )
            );
          }
        },
      });
    });
  }
}

module.exports = { Overlays, OVERLAY_CSS: CSS };
