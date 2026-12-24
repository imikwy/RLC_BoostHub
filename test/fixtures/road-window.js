"use strict";

/** The Road to Pro window code on the stand-in for the page (sdk/testing/fake-dom), for the UI tests */

const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { install, byKey, text } = require("../../sdk/testing/fake-dom");
const { createKit } = require("../../core/renderer/kit");
const { icon } = require("../../core/renderer/icons");
const { h } = require("../../core/renderer/dom");

const DIR = path.join(__dirname, "..", "..", "core", "plugins", "road-to-pro");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(DIR, "plugin.json"), "utf8"));

/** the window half of the plugin, loaded file by file as the hub does it */
async function open(lab, lang) {
  const dom = install();
  const tabs = new Map(), toasts = [], dialogs = [], on = {}, hooks = {}, clicks = [];
  dom.document.addEventListener = (type, fn) => type === "click" && clicks.push(fn);
  const shown = { id: null };
  const t = (x) => (x == null ? "" : typeof x === "string" ? x : x[lang] ?? x.en ?? "");
  const ui = {
    addSection() {}, addStyle() {}, addHeaderItem: (d) => tabs.set("header", d), addHomeCard: (d) => tabs.set("card", d), addTab: (d) => tabs.set(d.id, d),
    select: (id) => ((shown.id = id), draw()), refresh: () => draw(), toast: (m, kind) => toasts.push([m, kind]), asset: (x) => "/plugin/" + x,
    overlay(def) {
      const body = dom.document.createElement("div");
      const o = { body, close: () => dialogs.splice(dialogs.indexOf(o), 1), update: () => ((body.textContent = ""), def.render?.(body, o)), def };
      dialogs.push(o);
      def.render?.(body, o);
      return o;
    },
  };
  const ctx = {
    ui, t, icon, dom: { h }, log: { warn() {}, error() {} }, i18n: { language: lang },
    hooks: { around() {}, after: (id, fn) => (hooks[id] = fn), before() {} }, events: { on() {} }, on: (name, fn) => (on[name] = fn),
    game: { state: () => lab.state(), snapshot: () => ({ career: lab.state() }), has: () => false }, settings: { get() {} },
    invoke: async (action, payload) => JSON.parse(JSON.stringify(action === "view" ? await lab.view() : (await lab.act(action, payload)) ?? null)),
  };
  ui.kit = createKit({ t, h, icon, choice: async () => true, log: { error: (e) => assert.fail(e) } });
  ui.kit.confirm = async () => true;
  const saved = { S: globalThis.S, ctx: globalThis.ctx };
  globalThis.S = { career: lab.state() };
  for (const f of MANIFEST.renderer) {
    const module = { exports: {} };
    new Function("module", "exports", "ctx", "require", fs.readFileSync(path.join(DIR, f), "utf8"))(module, module.exports, ctx, (id) => require(path.join(DIR, id)));
    if (typeof module.exports === "function") module.exports(ctx);
  }
  let page = null, head = {}, leave = null;
  function draw() {
    const def = tabs.get(shown.id);
    if (!def) return;
    leave?.();
    page = dom.document.createElement("div");
    head = {};
    leave = def.render(page, { head: (x) => Object.assign(head, x) }) || null;
  }
  await ctx.road.loadView();
  const settle = async () => {
    for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
  };
  return {
    road: ctx.road, tabs, toasts, dialogs, settle, hooks, clicks, shown,
    show(tab, view) {
      if (view) ctx.road.pageView[tab] = view;
      ui.select(ctx.road.TAB[tab]);
      return [text(page), t(head.sub), head.center ? text(head.center) : "", head.action ? text(head.action) : ""].join(" | ");
    },
    page: () => page,
    async press(key, where = page) {
      const el = byKey(where, key)[0];
      assert.ok(el, "button " + key);
      el.click();
      await settle();
    },
    close() {
      ctx.road.closeSixOverlay(); // its clock would keep the test alive
      dom.restore();
      Object.assign(globalThis, saved);
    },
  };
}

module.exports = { open };
