"use strict";

/**
 * A very small DOM for tests of plugin window code under plain Node (no browser, no jsdom).
 * It knows what BoostHub's h(), the UI kit and normal plugin pages use: elements, text, attributes, classes,
 * styles, dataset, events and a few lookups. It does no layout and no CSS.
 *
 *   const { install } = require("./fake-dom");
 *   const dom = install();            // sets global document, Node, Event (call dom.restore() when done)
 */

class FakeNode {
  constructor() {
    /** @type {FakeElement|null} */
    this.parentNode = null;
  }
  get isConnected() {
    return true;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
}

class FakeText extends FakeNode {
  /** @param {any} text */
  constructor(text) {
    super();
    this.nodeType = 3;
    this.data = String(text);
  }
  get textContent() {
    return this.data;
  }
  set textContent(v) {
    this.data = String(v);
  }
}

class FakeClassList {
  /** @param {FakeElement} el */
  constructor(el) {
    this.el = el;
  }
  _set() {
    return new Set(String(this.el.className || "").split(/\s+/).filter(Boolean));
  }
  /** @param {string[]} names */
  add(...names) {
    const s = this._set();
    names.forEach((n) => s.add(n));
    this.el.className = [...s].join(" ");
  }
  /** @param {string[]} names */
  remove(...names) {
    const s = this._set();
    names.forEach((n) => s.delete(n));
    this.el.className = [...s].join(" ");
  }
  /** @param {string} name */
  contains(name) {
    return this._set().has(name);
  }
  /** @param {string} name @param {boolean} [on] */
  toggle(name, on) {
    const want = on === undefined ? !this.contains(name) : !!on;
    if (want) this.add(name);
    else this.remove(name);
    return want;
  }
}

class FakeElement extends FakeNode {
  /** a shadow root is a plain element here */
  attachShadow() {
    return (this.shadowRoot = new FakeElement("shadow-root"));
  }
  /** @param {string} tag */
  constructor(tag) {
    super();
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    /** @type {FakeNode[]} */
    this.children = [];
    /** @type {Record<string, string>} */
    this.attrs = {};
    /** @type {Record<string, any>} */
    this.style = { setProperty() {} };
    /** @type {Record<string, string>} */
    this.dataset = {};
    this.className = "";
    this.classList = new FakeClassList(this);
    /** @type {Record<string, Function[]>} */
    this.listeners = {};
    this.value = "";
    this.disabled = false;
    this.checked = false;
    this.selectedIndex = 0;
    this.type = "";
    this.scrollTop = 0;
  }
  get childNodes() {
    return this.children;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  get lastElementChild() {
    const els = this.children.filter((c) => c instanceof FakeElement);
    return els[els.length - 1] || null;
  }
  get options() {
    return this.children.filter((c) => c instanceof FakeElement && c.tagName === "OPTION");
  }
  get textContent() {
    return this.children.map((c) => /** @type {any} */ (c).textContent).join("");
  }
  set textContent(v) {
    this.children = [];
    if (v !== "" && v != null) this.appendChild(new FakeText(v));
  }
  /** @param {string} k @param {any} v */
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === "class") this.className = String(v);
    if (k === "value") this.value = String(v);
    if (k === "type") this.type = String(v);
    if (k.startsWith("data-")) this.dataset[k.slice(5).replace(/-(\w)/g, (_m, c) => c.toUpperCase())] = String(v);
  }
  /** @param {string} k */
  getAttribute(k) {
    if (k === "class") return this.className;
    return k in this.attrs ? this.attrs[k] : null;
  }
  /** @param {string} k */
  hasAttribute(k) {
    return k in this.attrs;
  }
  /** @param {string} k */
  removeAttribute(k) {
    delete this.attrs[k];
  }
  /** @param {FakeNode} c */
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  /** @param {any[]} cs */
  append(...cs) {
    for (const c of cs) this.appendChild(c instanceof FakeNode ? c : new FakeText(c));
  }
  /** @param {any[]} cs */
  prepend(...cs) {
    const nodes = cs.map((c) => (c instanceof FakeNode ? c : new FakeText(c)));
    for (const n of nodes) n.parentNode = this;
    this.children.unshift(...nodes);
  }
  /** @param {any[]} cs */
  replaceChildren(...cs) {
    this.children = [];
    this.append(...cs);
  }
  /** @param {FakeNode} c */
  removeChild(c) {
    this.children = this.children.filter((x) => x !== c);
    c.parentNode = null;
    return c;
  }
  /** @param {FakeNode} c @param {FakeNode|null} ref */
  insertBefore(c, ref) {
    if (!ref) return this.appendChild(c);
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    const i = this.children.indexOf(ref);
    this.children.splice(i < 0 ? this.children.length : i, 0, c);
    return c;
  }
  /** @param {FakeNode} other */
  contains(other) {
    for (let n = /** @type {any} */ (other); n; n = n.parentNode) if (n === this) return true;
    return false;
  }
  getRootNode() {
    /** @type {any} */
    let n = this;
    while (n.parentNode) n = n.parentNode;
    return n;
  }
  get activeElement() {
    return null;
  }
  /** @param {string} type @param {Function} fn */
  addEventListener(type, fn) {
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  }
  /** @param {string} type @param {Function} fn */
  removeEventListener(type, fn) {
    this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn);
  }
  /** @param {{ type: string }} event */
  dispatchEvent(event) {
    const e = /** @type {any} */ (event);
    if (!e.target) e.target = this;
    e.currentTarget = this;
    for (const fn of [...(this.listeners[e.type] || [])]) fn(e);
    return true;
  }
  click() {
    if (!this.disabled) this.dispatchEvent({ type: "click" });
  }
  focus() {}
  blur() {}
  scrollIntoView() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  getClientRects() {
    return [];
  }
  /** every element below this one, depth first */
  all() {
    /** @type {FakeElement[]} */
    const out = [];
    const walk = (/** @type {FakeElement} */ e) => {
      for (const c of e.children) {
        if (c instanceof FakeElement) {
          out.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return out;
  }
  /** a tiny selector subset: "tag", ".class", "[attr]", "[attr=value]", and lists joined by "," */
  /** @param {string} sel */
  querySelectorAll(sel) {
    const tests = String(sel)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(matcher);
    return this.all().filter((e) => tests.some((t) => t(e)));
  }
  /** @param {string} sel */
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  /** @param {string} sel */
  matches(sel) {
    return String(sel)
      .split(",")
      .map((s) => matcher(s.trim()))
      .some((t) => t(this));
  }
  /** @param {string} sel */
  closest(sel) {
    for (let n = /** @type {any} */ (this); n; n = n.parentNode) if (n instanceof FakeElement && n.matches(sel)) return n;
    return null;
  }
}

/** @param {string} sel */
function matcher(sel) {
  const parts = /^([a-zA-Z][\w-]*)?((?:\.[\w-]+)*)((?:\[[^\]]+\])*)$/.exec(sel.replace(/:not\([^)]*\)/g, ""));
  if (!parts) return () => false;
  const tag = parts[1] ? parts[1].toUpperCase() : null;
  const classes = (parts[2] || "").split(".").filter(Boolean);
  const attrs = [...(parts[3] || "").matchAll(/\[([^\]=]+)(?:=["']?([^"'\]]*)["']?)?\]/g)].map((m) => [m[1], m[2]]);
  return (/** @type {FakeElement} */ e) =>
    (!tag || e.tagName === tag) &&
    classes.every((c) => e.classList.contains(c)) &&
    attrs.every(([k, v]) => (v === undefined ? e.hasAttribute(k) : e.getAttribute(k) === v));
}

/** Install the fake DOM as globals; restore() puts the old ones back. */
function install() {
  const g = /** @type {any} */ (globalThis);
  const before = { document: g.document, Node: g.Node, Event: g.Event, KeyboardEvent: g.KeyboardEvent };
  const body = new FakeElement("body");
  const document = {
    body,
    documentElement: new FakeElement("html"),
    head: new FakeElement("head"),
    /** @param {string} tag */
    createElement: (tag) => new FakeElement(tag),
    /** @param {string} _ns @param {string} tag */
    createElementNS: (_ns, tag) => new FakeElement(tag),
    /** @param {any} text */
    createTextNode: (text) => new FakeText(text),
    activeElement: null,
    addEventListener() {},
    removeEventListener() {},
    /** @param {string} id */
    getElementById: (id) => body.all().find((e) => e.getAttribute("id") === id) || null,
    /** @param {string} sel */
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    /** @param {string} sel */
    querySelector: (sel) => body.querySelector(sel),
  };
  class Event {
    /** @param {string} type @param {any} [init] */
    constructor(type, init) {
      this.type = type;
      Object.assign(this, init || {});
    }
  }
  g.document = document;
  g.Node = FakeNode;
  g.Event = Event;
  g.KeyboardEvent = Event;
  return {
    document,
    restore() {
      for (const [k, v] of Object.entries(before)) {
        if (v === undefined) delete g[k];
        else g[k] = v;
      }
    },
  };
}

/** every element below `el` whose data-focus-key starts with `prefix` @param {FakeElement} el @param {string} prefix */
function byKey(el, prefix) {
  return el.all().filter((e) => String(e.getAttribute("data-focus-key") || "").startsWith(prefix));
}

/** the text of an element and everything in it, with spaces between blocks @param {any} el */
function text(el) {
  return String(el.textContent || "").replace(/\s+/g, " ").trim();
}

module.exports = { install, byKey, text, FakeElement, FakeNode, FakeText };
