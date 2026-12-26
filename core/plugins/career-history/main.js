"use strict";

const logic = require("./logic");

/**
 * My career (main process): keeps the list of clubs of the career up to date and gives the page its summary.
 *
 *  - a different club than the one seen last is a move (player transfers, free agency, manager job changes);
 *    the club offers plugin tells the reason of a manager's move with the event "club-offers:moved"
 *  - a manager's save takes the name of the new club, unless the player named it (setting "renameSave")
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({ version: 1, defaults: logic.defaults });
  const isCareer = (state) => !!state && typeof state === "object" && Array.isArray(state.teams);

  function tick(state) {
    if (!isCareer(state)) return null;
    try {
      const data = store.get(state);
      const move = logic.track(state, data);
      if (move) afterMove(state, data, move);
      return data;
    } catch (e) {
      ctx.log.error("could not update the career history:", e);
      return null;
    }
  }

  function afterMove(state, data, move) {
    ctx.log.info(`club change: ${move.from} -> ${move.to} (${move.reason})`);
    if (ctx.game.careerType(state) !== "manager") return;
    if (ctx.settings.get("renameSave", state) === false) return;
    try {
      const current = ctx.game.get("main", "saveName");
      const next = logic.renameTarget(current, data, move, logic.clubName(state, data.startClubId));
      if (!next) return;
      ctx.game.set("main", "saveName", next);
      data.autoName = next;
      ctx.log.info(`save renamed: ${next}`);
    } catch (e) {
      ctx.log.warn("could not rename the save:", e);
    }
  }

  ctx.events.on("game:career-loaded", ({ state }) => tick(state));
  ctx.events.on("game:day-advanced", ({ state }) => tick(state));

  // a move made by the club offers plugin, with its reason ("offer" or "sacked")
  ctx.events.on("club-offers:moved", (p) => {
    const state = (p && p.state) || ctx.game.state();
    if (!isCareer(state) || !p) return;
    try {
      const data = store.get(state);
      if (!data.seeded) logic.seed(state, data);
      const move = logic.recordMove(state, data, p);
      if (move) afterMove(state, data, move);
    } catch (e) {
      ctx.log.error("could not record the club change:", e);
    }
  });

  ctx.actions.register("summary", () => {
    const state = ctx.game.state();
    const data = tick(state);
    if (!data) return null;
    // the tournaments plugin's finished events (the circuit, your own): their wins are titles too
    let tours = [];
    try {
      const svc = ctx.services.has("tournaments") ? ctx.services.get("tournaments") : null;
      tours = svc && typeof svc.finished === "function" ? svc.finished(state) || [] : [];
    } catch (e) {
      tours = [];
    }
    const past = ctx.services.has("historical-career") ? ctx.services.get("historical-career") : null;
    return logic.summarize(state, data, { countOpens: ctx.settings.get("countOpens", state) !== false, tours, ...(past && past.typeOf ? { typeOf: past.typeOf } : {}) });
  });
};
