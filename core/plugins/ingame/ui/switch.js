"use strict";

/**
 * For testers, in the hub's own window: the answer to their code, and the way to the menu inside Rocket League (the same
 * as its setting, but it asks and restarts the hub at once). It is a button in the game's main menu (the window opens
 * there), an entry in the menu behind the picture, and a button on the access card, where "your code is active" stands
 * (RLC.ingameMenu): a tester who had gone back to the window did not find the way again (Super Shad, 2026-12-24). No
 * button in the top bar: the game's own sound button lies over that place. The way back to the window is in that menu:
 * its settings and its game menu (ui/home.js, toWindow).
 */
module.exports = function activate(ctx) {
  if (document.documentElement.classList.contains("rlc-ingame")) return;
  const L = (de, en) => ({ de, en });

  const NEEDS = {
    plugin: L("Dafür muss das Plugin «Auto-Presets» an sein: Es bringt BoostHubs Teil in BakkesMod.", "This needs the \"Car presets\" plugin: it puts BoostHub's part into BakkesMod."),
    bakkesmod: L("Dafür brauchst du BakkesMod. Unter Einstellungen → Setup siehst du, wie du es bekommst.", "This needs BakkesMod. Settings → Setup shows how to get it."),
  };

  /** asks, stores the choice and restarts the hub; true when it switches */
  async function toGame() {
    const s = await ctx.invoke("state").catch(() => null);
    if (s && s.needs) {
      ctx.ui.toast(NEEDS[/** @type {keyof typeof NEEDS} */ (s.needs)], "error");
      return false;
    }
    const ok = await ctx.ui.choice({
      title: L("Zum Menü in Rocket League wechseln?", "Switch to the menu in Rocket League?"),
      text: L("Der Hub startet kurz neu, öffnet Rocket League und zeigt sich dort. Zurück geht es jederzeit in den Einstellungen im Spiel.", "The hub restarts for a moment, opens Rocket League and shows there. The settings in the game bring you back at any time."),
      options: [{ label: L("Wechseln", "Switch"), value: true, kind: "primary" }, { label: L("Hier bleiben", "Stay here"), value: false }],
    });
    if (!ok) return false;
    await RLC.settings.set("ingame", "menu", "ingame");
    await RLC.invoke("core", "app.restart");
    return true;
  }

  let tester = false;
  const look = () =>
    ctx.invoke("state").then(
      (s) => {
        const was = tester;
        tester = !!(s && s.tester);
        if (was !== tester) ctx.ui.refresh(); // the button in the main menu
      },
      () => {}
    );
  look();
  ctx.on("code", (m) => {
    look();
    ctx.ui.toast(m && m.ok ? L("Freigeschaltet: das Menü in Rocket League.", "Unlocked: the menu in Rocket League.") : L("Dieser Code stimmt nicht.", "That code is not right."), m && m.ok ? "ok" : "error");
    ctx.ui.refresh();
    // it is the menu from now on: at once, or the window stays the player's choice
    if (m && m.ok) toGame().then((went) => (went ? null : RLC.settings.set("ingame", "menu", "window"))).catch((e) => ctx.ui.toast(e.message, "error"));
  });
  const go = () => void toGame().catch((e) => ctx.ui.toast(e.message, "error"));
  const TITLE = L("Menü in Rocket League", "Menu in Rocket League");
  ctx.ui.addMenuItem({ id: "ingame.switch", title: TITLE, icon: "globe", order: 25, visible: () => tester, run: go });
  // the game's main menu has no top bar: there the button stands first in the row under the three cards
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  try {
    ctx.hooks.around("hub:langButtonHtml", (next, ...args) => `${tester ? `<button class="btn" data-rlc-ingame-switch="1" data-focus-key="ingame/switch-menu">${esc(ctx.t(TITLE))}</button>` : ""}${next(...args) || ""}`);
  } catch (e) {
    ctx.log.warn("main menu: the language button was not found, no button to the menu in Rocket League there");
  }
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-rlc-ingame-switch]") : null;
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    go();
  });
  /** for the access card of the settings (core/renderer/access-card.js) */
  RLC.ingameMenu = { tester: () => tester, title: TITLE, toGame: go };
};
