"use strict";

/**
 * For testers, in the hub's own window: the answer to their code, and an entry in the menu behind the picture that
 * switches to the menu inside Rocket League (the same as its setting, but it asks and restarts the hub at once). The way
 * back is in that menu: its settings and its game menu (ui/home.js, toWindow).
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
  const look = () => ctx.invoke("state").then((s) => (tester = !!(s && s.tester)), () => {});
  look();
  ctx.on("code", (m) => {
    look();
    ctx.ui.toast(m && m.ok ? L("Freigeschaltet: das Menü in Rocket League.", "Unlocked: the menu in Rocket League.") : L("Dieser Code stimmt nicht.", "That code is not right."), m && m.ok ? "ok" : "error");
    ctx.ui.refresh();
    // it is the menu from now on: at once, or the window stays the player's choice
    if (m && m.ok) toGame().then((went) => (went ? null : RLC.settings.set("ingame", "menu", "window"))).catch((e) => ctx.ui.toast(e.message, "error"));
  });
  ctx.ui.addMenuItem({ id: "ingame.switch", title: L("Menü in Rocket League", "Menu in Rocket League"), icon: "globe", order: 25, visible: () => tester, run: () => void toGame().catch((e) => ctx.ui.toast(e.message, "error")) });
};
