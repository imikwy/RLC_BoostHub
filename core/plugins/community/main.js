// @ts-check
"use strict";

/** The way to BoostHub's Discord server: the invite opens in the player's browser. The window never says which link. */

const { INVITE, NOW, inviteOf } = require("./invite");

/** the browser opens after this long at the latest, with the invite we have */
const ASK_MS = 2500;

/** the invite of today from the repository; ours without an answer. Asked only when the button is pressed */
async function today(get, ms = ASK_MS) {
  try {
    const r = await get(NOW, { signal: AbortSignal.timeout(ms), cache: "no-store" });
    return (r && r.ok && inviteOf((await r.text()).slice(0, 300))) || INVITE;
  } catch (e) {
    return INVITE;
  }
}

/** Electron's shell in the game's main process; null elsewhere (tests) */
function electronShell() {
  try {
    const e = /** @type {any} */ (require("electron"));
    return e && e.shell && typeof e.shell.openExternal === "function" ? e.shell : null;
  } catch (e) {
    return null;
  }
}

/** @param {any} ctx @param {{ shell?: any, get?: any }} [io] */
module.exports = function activate(ctx, io) {
  ctx.actions.register("join", async () => {
    const shell = (io && io.shell) || electronShell();
    const url = await today((io && io.get) || fetch);
    try {
      if (!shell) throw new Error("no browser here");
      await shell.openExternal(url);
      return { ok: true, url };
    } catch (e) {
      ctx.log.warn(`the invite did not open: ${(e && /** @type {any} */ (e).message) || e}`);
      return { ok: false, url };
    }
  });
};
