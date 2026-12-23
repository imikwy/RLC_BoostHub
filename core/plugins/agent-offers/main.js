"use strict";

const logic = require("./logic");
const T = require("./texts");

/** Agent offers (main process, player careers): see logic.js. The window adds the answers to the agent's chat (ui.js). */
module.exports = function activate(ctx) {
  const store = ctx.store.define({ version: 1, defaults: logic.defaults });
  const isPlayer = (s) => !!s && Array.isArray(s.teams) && ctx.game.careerType(s) === "player";
  const fn = (name) => {
    const f = ctx.game.get("league", name);
    return typeof f === "function" ? f : null;
  };
  const setting = (k, s) => ctx.settings.get(k, s) !== false;
  const say = (x, vars) => ctx.t(x, vars);

  // the game's parts: without one of them the agent stays the game's own
  const NEEDED = ["agentMessage", "processCareerBids", "careerMoves", "careerSuitors", "careerCallers", "careerAppeal", "careerFee", "careerClubAsk", "agentMarket", "agentOf", "agentSearching", "chatSay", "agentSays", "transferWindow", "signedThisWindow", "playerById"];
  const missing = NEEDED.filter((n) => !fn(n) || !ctx.hooks.has(`league:${n}`));
  if (missing.length) {
    ctx.log.warn(`game parts missing, no offers from clubs the agent names: ${missing.join(", ")}`);
    return;
  }

  const userOf = (s) => fn("playerById")(s, s.userPlayerId);
  const g = {
    agent: (s) => fn("agentOf")(s),
    searching: (s) => fn("agentSearching")(s),
    window: (s) => fn("transferWindow")(s),
    signed: (s) => {
      const u = userOf(s);
      return !u || u.retired || u.teamId !== s.userTeamId || !!fn("signedThisWindow")(s, u);
    },
    offers: (s) => fn("careerMoves")(s).offers,
    rosterMax: () => Number(ctx.game.get("league", "ROSTER_MAX")) || 5,
    budget: (s, t) => Number(t.budget) || 0,
    /** the least a club bids for him (the game's fees start at 0.9 of his value) */
    lowest: (s) => {
      const u = userOf(s);
      const value = fn("playerValue");
      return u && value ? Math.round(value(s, u) * 0.9) : 0;
    },
    market: (s) => fn("agentMarket")(s).map((x) => x.t.id),
    rand: (key) => ctx.career.rand(`agent-offers:${key}`),
    text: (key) => say(T[key]),
    say(s, from, key, vars, unread) {
      if (from === "me") fn("chatSay")(s, "agent", "me", say(T[key], vars));
      else fn("agentSays")(s, say(T[key], vars), !!unread);
    },
  };

  // ---- the agent's chat: remember whom he names, take the request
  ctx.hooks.around("league:agentMessage", (next, s, msg, arg) => {
    if (!isPlayer(s) || !setting("enabled", s)) return next(s, msg, arg);
    if (msg === "rlc-offer") {
      const r = logic.ask(s, store.get(s), g, arg);
      if (r.ok) ctx.log.info(`asked the agent for an offer from club ${arg}`);
      return r;
    }
    const r = next(s, msg, arg);
    // the clubs of his answer: the same list, he works it out from the day (three by name for "market")
    if (r && r.ok && (msg === "market" || msg === "find") && g.window(s).open) logic.name(s, store.get(s), g.market(s).slice(0, msg === "market" ? 3 : 5));
    return r;
  });

  // ---- the bid: the game's own look for bids, with one club calling
  let calling = null; // the club, while that look runs for it
  let quiet = false; // no new bid today
  ctx.hooks.around("league:careerAppeal", (next, ...args) => (quiet ? 0 : calling == null ? next(...args) : 1000)); // the game caps the day's chance at 0.9
  ctx.hooks.around("league:careerCallers", (next, s, player, clubs) => {
    const t = calling == null ? null : s.teams.find((x) => x && x.id === calling);
    return t ? [t] : next(s, player, clubs);
  });
  ctx.hooks.around("league:careerFee", (next, s, player, rand) => {
    const fee = next(s, player, rand);
    const t = calling == null ? null : s.teams.find((x) => x && x.id === calling);
    if (!t) return fee;
    return logic.fairFee(fee, setting("fairFee", s) ? fn("careerClubAsk")(s, player) : 0, g.budget(s, t));
  });
  ctx.hooks.around("league:processCareerBids", (next, s) => {
    if (!isPlayer(s) || !setting("enabled", s)) return next(s);
    const bid = (clubId) => {
      const moves = fn("careerMoves")(s);
      const before = moves.nextId;
      const last = moves.lastBidOn;
      moves.lastBidOn = null; // two weeks between bids is for the ones nobody asked for
      calling = clubId;
      try {
        next(s);
      } finally {
        calling = null;
      }
      const offer = moves.offers.find((o) => o && o.id >= before) || null;
      if (!offer) moves.lastBidOn = last;
      else ctx.log.info(`offer ${offer.id} from club ${clubId} for ${offer.fee}`);
      return offer;
    };
    const plain = (noNew) => {
      quiet = !!noNew;
      try {
        return next(s);
      } finally {
        quiet = false;
      }
    };
    return logic.day(s, store.get(s), g, plain, bid, { keepWord: setting("keepWord", s) });
  });

  ctx.events.on("game:snapshot", ({ state, core }) => {
    if (!isPlayer(state) || !core) return;
    try {
      core.plugins[ctx.id] = { clubs: setting("enabled", state) ? logic.options(state, store.get(state), g) : [] };
    } catch (e) {
      ctx.log.error("agent offers view failed:", e);
    }
  });
};
