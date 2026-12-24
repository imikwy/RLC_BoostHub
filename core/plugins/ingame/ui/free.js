"use strict";

/**
 * While a match is searched: a calm sound, and free play on the side. The pages that show a search say so (ig.search);
 * when their screen goes, or a match is there, both end by themselves. In free play the menu steps aside in its own
 * arena (main.js "free", bakkesmod/src/ingame_game.cpp ingameFree): the search shows in a notice, a key held brings the
 * menu back, and so does the match that was found.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t } = ig;

  /** the search on the screen; free: told when the player goes to free play and back @type {{ mode: number, t0: number, el: any, gone: number, free?: (yes: boolean) => void } | null} */ let on = null;
  let free = false;
  let asking = false;

  /** a page shows a search; null: it is over (found, called off) @param {{ mode: number, t0: number, el: any, free?: (yes: boolean) => void } | null} x */
  ig.search = (x) => {
    if (!x) return end();
    on = { mode: Number(x.mode) || 2, t0: Number(x.t0) || Date.now(), el: x.el, gone: 0, free: x.free };
    ig.searching(!free);
  };
  function end() {
    const was = free;
    on = null;
    free = false;
    ig.searching(false);
    if (was) ctx.invoke("free", { on: false }).catch(() => {});
  }
  // a page is drawn again now and then: only a screen that stays away ends the search
  setInterval(() => {
    if (!on) return;
    if (on.el && on.el.isConnected) return void (on.gone = 0);
    if (!on.gone) on.gone = Date.now();
    else if (Date.now() - on.gone > 700) end();
  }, 250);

  /** the way back, as the game shows it while you drive */
  ig.freeBack = () => t(L("{keys} halten: zurück ins Menü", "Hold {keys}: back to the menu"));

  async function drive() {
    if (!on || free || asking) return;
    asking = true;
    const s = on;
    const ok = await ctx
      .invoke("free", { on: true, title: `RANKED ${s.mode}V${s.mode}`, sub: t(L("Du fährst, wir suchen", "You drive, we search")), back: ig.freeBack(), mode: s.mode, since: Date.now() - s.t0 })
      .catch(() => false);
    asking = false;
    if (!ok) return ctx.ui.toast(t(L("Rocket League ist gerade nicht bereit dafür", "Rocket League is not ready for that right now")), "error");
    // found or called off in the meantime: straight back
    if (!on) return void ctx.invoke("free", { on: false }).catch(() => {});
    free = true;
    ig.searching(false);
    if (on.free) on.free(true);
  }
  // back by the key in the game: the search goes on, and so does its sound
  ctx.on("free", () => {
    free = false;
    if (!on) return;
    ig.searching(true);
    if (on.free) on.free(false);
  });

  /** the button for a page's bar; big: for the match screen @param {boolean} [big] */
  ig.freeBtn = (big) => h("button", { class: big ? "v-go two g-glass" : "g-btn2", "data-focus-key": "search/free", onclick: drive }, big ? null : ig.keys("aux"), h(big ? "b" : "span", null, t(L("Freeplay", "Free play"))));
  // Square / X, wherever the search shows
  RLC.ui.onAction((/** @type {string} */ a) => {
    if (a !== "aux" || !on || free || !on.el || !on.el.isConnected || RLC.shell.contextHints.has("rlc.note")) return false;
    drive();
    return true;
  }, { first: true });
};
