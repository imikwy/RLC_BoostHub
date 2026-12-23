"use strict";

/**
 * Agent offers (window): "Get me an offer from {club}" among the answers of the game's agent chat, for every club he
 * named. The answers are the game's own kind of button (data-action "cc-send"), so the game sends them, and whoever
 * shows the agent's answers (career-ui's menu, the social panel) has them too.
 */
module.exports = function activate(ctx) {
  const clubs = () => {
    const s = ctx.game.snapshot();
    const v = s && s.rlcCore && s.rlcCore.plugins && s.rlcCore.plugins[ctx.id];
    return v && Array.isArray(v.clubs) ? v.clubs : [];
  };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const button = (c) =>
    `<button class="pc-opt" data-action="cc-send" data-to="agent" data-msg="rlc-offer" data-arg="${esc(c.clubId)}" data-cat="market">` +
    `<span class="pc-opt-label">${esc(ctx.t({ de: "Hol mir ein Angebot von {club}", en: "Get me an offer from {club}" }, { club: c.name }))}</span>` +
    `<span class="pc-opt-detail">${esc(ctx.t({ de: "Dein Agent ruft sie an. Das Angebot kommt in ein paar Tagen, dann entscheidet dein Club.", en: "Your agent calls them. The offer comes in a few days, then your club decides." }))}</span></button>`;

  try {
    ctx.hooks.after("hub:ccAgentHtml", (html) => {
      if (typeof html !== "string") return html;
      // after "How is the market looking?"; not there: the agent is typing, or there is none
      const at = html.indexOf('data-msg="market"');
      const end = at < 0 ? -1 : html.indexOf("</button>", at);
      const list = end < 0 ? [] : clubs();
      if (!list.length) return html;
      const cut = end + "</button>".length;
      return html.slice(0, cut) + list.map(button).join("") + html.slice(cut);
    });
  } catch (e) {
    ctx.log.warn("the game's agent chat was not found:", e && e.message);
  }
};
