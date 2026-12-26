"use strict";

/**
 * The way to BoostHub's Discord server (core/plugins/community): only the one invite is ever opened, the link is
 * written down in one place, and the menu inside Rocket League starts on its list, not on the card.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { validateManifest } = require("../core/kernel/manifest");
const activate = require("../core/plugins/community/main");
const { INVITE, NOW, inviteOf } = require("../core/plugins/community/invite");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

/** the plugin's actions with a stand-in for Electron's shell */
function start(shell, get = async () => { throw new Error("no internet"); }) {
  const actions = {};
  const warned = [];
  activate({ actions: { register: (id, fn) => (actions[id] = fn) }, log: { warn: (m) => warned.push(m) } }, { shell, get });
  return { actions, warned };
}

test("discord: the plugin is valid and its link is a Discord invite", () => {
  assert.deepEqual(validateManifest(JSON.parse(read("core/plugins/community/plugin.json"))).errors, []);
  assert.match(INVITE, /^https:\/\/discord\.gg\/[A-Za-z0-9-]+$/);
});

test("discord: joining opens the invite and nothing the window may ask for", async () => {
  const opened = [];
  const { actions } = start({ openExternal: async (u) => void opened.push(u) });
  assert.deepEqual(await actions.join({ url: "https://example.com" }), { ok: true, url: INVITE });
  assert.deepEqual(opened, [INVITE]);
});

test("discord: a new invite in the repository is opened, anything else there is not", async () => {
  const opened = [];
  const asked = [];
  const go = async (text, ok = true) => {
    const { actions } = start({ openExternal: async (u) => void opened.push(u) }, async (u) => (asked.push(u), { ok, text: async () => text }));
    await actions.join();
    return opened.pop();
  };
  assert.equal(await go("https://discord.gg/newOne42\n"), "https://discord.gg/newOne42");
  assert.equal(asked[0], NOW);
  for (const bad of ["", "404: Not Found", "https://example.com/discord.gg/abc", "https://discord.gg/abc https://evil.example", "javascript:alert(1)", "https://discord.gg/abc/../x"]) assert.equal(await go(bad), INVITE, bad);
  assert.equal(await go("https://discord.gg/newOne42", false), INVITE, "no such file");
  assert.equal(inviteOf(read("docs/discord-invite.txt")), INVITE, "the file on main starts with ours");
});

test("discord: a browser that does not open gives the link back, to be shown", async () => {
  const { actions, warned } = start({ openExternal: async () => { throw new Error("no program"); } });
  assert.deepEqual(await actions.join(), { ok: false, url: INVITE });
  assert.equal(warned.length, 1);
});

test("discord: the link stands in one place of the app, and README.md has the same one", () => {
  const ui = read("core/plugins/community/ui.js");
  const start = read("core/plugins/ingame/ui/start.js");
  for (const src of [ui, start]) assert.ok(!src.includes("discord.gg"));
  const inReadme = read("README.md").match(/https:\/\/discord\.gg\/[A-Za-z0-9-]+/g) || [];
  assert.ok(inReadme.length >= 1);
  for (const l of inReadme) assert.equal(l, INVITE);
});

test("discord: the menu inside Rocket League starts on its list and works without the plugin", () => {
  const src = read("core/plugins/ingame/ui/start.js");
  assert.match(src, /items\[0\]\.on = true/, "else the topmost thing is selected first: the card");
  assert.match(src, /const dc = extras \? null : RLC\.community;\s+if \(dc\)/, "switched off: no card");
});
