"use strict";

/**
 * The button to BoostHub's Discord server. In the hub's own window it stands in the row under the main menu's cards
 * and in the menu behind the picture; in the menu inside Rocket League it is a card on the first screen
 * (plugins/ingame/ui/start.js, through RLC.community) and an entry of the game menu.
 */

/** Discord's own mark, 24 x 24 */
const MARK =
  "M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";

module.exports = function activate(ctx) {
  const L = (de, en) => ({ de, en });
  const t = ctx.t;
  const SAY = {
    title: L("Komm auf unseren Discord", "Join our Discord"),
    what: L("Neue Versionen, Ankündigungen und Fehler melden", "New versions, announcements and bug reports"),
    soon: L("Bald auch Codes für besondere Titel", "Soon also codes for special titles"),
  };

  let busy = false;
  async function join() {
    if (busy) return; // a second press while the browser opens is no second tab
    busy = true;
    try {
      const r = await ctx.invoke("join");
      if (r.ok) ctx.ui.toast(t(L("Die Einladung ist in deinem Browser offen. Nicht zu sehen? Alt + Tab.", "The invite is open in your browser. Can't see it? Alt + Tab.")));
      else ctx.ui.toast(t(L("Der Browser ging nicht auf. Hier ist der Link: {url}", "Your browser did not open. Here is the link: {url}"), { url: r.url }), "error");
    } catch (e) {
      ctx.ui.toast(e.message, "error");
    } finally {
      setTimeout(() => (busy = false), 1500);
    }
  }

  function mark(size) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "currentColor", "aria-hidden": "true" })) svg.setAttribute(k, String(v));
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", MARK);
    svg.append(p);
    return svg;
  }
  RLC.community = { say: SAY, mark, join };

  ctx.ui.addMenuItem({ id: "community.discord", title: L("Unser Discord", "Our Discord"), icon: "chat", order: 17, run: join });

  // ------------------------------------------------------------------ the main menu of the hub's own window

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  try {
    ctx.hooks.around("hub:langButtonHtml", (next, ...args) => {
      const tip = `${t(SAY.what)}. ${t(SAY.soon)}.`;
      return `<button class="btn ghost cm-btn" data-rlc-discord="1" data-focus-key="community/join" title="${esc(tip)}">${mark(17).outerHTML}${esc(t(SAY.title))}</button>${next(...args) || ""}`;
    });
  } catch (e) {
    ctx.log.warn("main menu: the language button was not found, no Discord button");
  }
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-rlc-discord]") : null;
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    join();
  });
};
