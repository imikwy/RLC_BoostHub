"use strict";
/**
 * Match report (main process): our BakkesMod plugin sends a report at full time of every match played in Rocket
 * League ("bm:match-report" from car-presets: every player's numbers, the user's heatmap and numbers). The last
 * reports are kept (global, not in a save: they belong to the game played, whichever career) and the window is told,
 * which shows the report screen.
 */
const KEEP = 10;

module.exports = function activate(ctx) {
  const data = () => {
    const d = ctx.data.get();
    if (!Array.isArray(d.reports)) d.reports = [];
    return d;
  };
  /** the career's view of the match: the user's name and team in it (to label "you" when the game knows better) */
  function careerSide(r) {
    try {
      const s = ctx.game.state();
      const u = s && Array.isArray(s.players) ? s.players.find((p) => p && p.id === s.userPlayerId) : null;
      const t = s && Array.isArray(s.teams) && u ? s.teams.find((x) => x && x.id === u.teamId) : null;
      const fixtures = s && Array.isArray(s.fixtures) ? s.fixtures : [];
      // a 6Mans series or a Road cup leaves the career the same way; road-to-pro keeps the last one for a moment
      const road = ctx.services && ctx.services.has("road-to-pro") ? ctx.services.get("road-to-pro") : null;
      const recentRoad = s && s.pendingMatch == null && road && typeof road.recentLive === "function" ? road.recentLive() : null;
      const fx =
        recentRoad ||
        (s && s.pendingMatch != null ? fixtures.find((f) => f && f.id === s.pendingMatch) : null) ||
        (fixtures.length ? fixtures[fixtures.length - 1] : null);
      const ranked = !!(fx && (fx.rlcRanked || fx.rlcSixMans));
      const roadCup = !ranked && !!(fx && fx.rlcRoadCup);
      // a showmatch (the rivals plugin) is two players, not the user's club: its title names the winner, as ranked's.
      // Its fixture leaves the career as soon as the series is counted, before this report arrives: rivals says so.
      const rv = ctx.services && ctx.services.has("rivals") ? ctx.services.get("rivals") : null;
      const recentShow = !!(s && s.pendingMatch == null && rv && typeof rv.recentLive === "function" && rv.recentLive());
      const show = !ranked && !roadCup && (!!(fx && fx.rlcShow) || recentShow);
      let team = roadCup ? (fx.rlcRoadCup.myTeam || (u && u.name) || null) : (t && !t.rlcFreeAgent ? t.name : (u && u.name) || (t && t.name) || null);
      if ((ranked || show || (roadCup && fx.rlcRoadCup.mySolo)) && r && Array.isArray(r.players) && Array.isArray(r.score)) {
        const winTeam = r.score[1] > r.score[0] ? 1 : 0;
        const winners = r.players
          .filter((p) => p && p.team === winTeam)
          .map((p) => (p.you && u && u.name ? u.name : p.name))
          .filter(Boolean);
        if (winners.length) team = `${winners.join(" / ")} ${winners.length === 1 ? "wins" : "win"}!`;
      }
      return { name: (u && u.name) || null, team, ranked, date: (s && s.currentDate) || null };
    } catch (e) {
      return {};
    }
  }
  ctx.events.on("bm:match-report", (r) => {
    try {
      const rep = { ...r, career: careerSide(r), id: `mr${Date.now()}` };
      // Rocket League did not say which player is the user: the one person with the career's name (a clan tag in front or not)
      const list = Array.isArray(rep.players) ? rep.players : [];
      if (rep.career.name && !list.some((p) => p && p.you)) {
        const own = list.filter((p) => p && !p.bot && String(p.name || "").replace(/^\[[^\]]*\]\s*/, "") === rep.career.name);
        if (own.length === 1) (own[0].you = true), (rep.career = careerSide(rep));
      }
      const d = data();
      d.reports.unshift(rep);
      d.reports = d.reports.slice(0, KEEP);
      ctx.data.save();
      const mine = rep.team === 1 ? rep.score[1] - rep.score[0] : rep.score[0] - rep.score[1];
      ctx.log.info(`match report: ${rep.score[0]}:${rep.score[1]}${rep.overtime ? " OT" : ""} (${mine > 0 ? "won" : mine < 0 ? "lost" : "draw"}), ${rep.heat && rep.heat.samples} samples`);
      ctx.ui.push("report", { id: rep.id, auto: ctx.settings.get("autoOpen") !== false });
    } catch (e) {
      ctx.log.warn("match report not kept:", e);
    }
  });
  /** an example report (the settings' preview; also how the screen is checked without a match) */
  ctx.actions.register("example", () => {
    const cols = 24, rows = 32, grid = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const dx = (c - 11.5) / 6, dy1 = (r - 6) / 4, dy2 = (r - 24) / 5;
      grid.push(Math.round(30 * Math.exp(-(dx * dx + dy1 * dy1)) + 18 * Math.exp(-((dx + 0.8) ** 2 + dy2 * dy2)) + 4 * Math.exp(-(dx * dx) / 3)));
    }
    const rep = {
      id: `mr-example-${Date.now()}`, team: 0, score: [3, 2], overtime: true, online: false, at: Date.now(), career: careerSide(),
      players: [
        { name: (careerSide().name || "You"), team: 0, bot: false, you: true, score: 612, goals: 2, assists: 1, saves: 2, shots: 5 },
        { name: "Pluvo", team: 0, bot: true, you: false, score: 455, goals: 1, assists: 1, saves: 3, shots: 3 },
        { name: "Khiernan", team: 1, bot: true, you: false, score: 501, goals: 1, assists: 0, saves: 4, shots: 6 },
        { name: "turbovortex", team: 1, bot: true, you: false, score: 388, goals: 1, assists: 1, saves: 1, shots: 4 },
      ],
      heat: { cols, rows, grid, samples: 1500, avgSpeed: 1420, supersonicPct: 18, groundPct: 71, airPct: 29, boostAvg: 46, thirds: [38, 34, 28] },
    };
    const d = data();
    d.reports.unshift(rep);
    d.reports = d.reports.slice(0, KEEP);
    ctx.data.save();
    ctx.ui.push("report", { id: rep.id, auto: true });
    return { ok: true };
  });
  ctx.actions.register("last", () => data().reports[0] || null, { duringMatch: true });
  ctx.actions.register("get", (q) => data().reports.find((x) => x.id === (q && q.id)) || null, { duringMatch: true });
  ctx.actions.register("list", () => data().reports.map((x) => ({ id: x.id, at: x.at, score: x.score, team: x.team, overtime: x.overtime })), { duringMatch: true });
  ctx.log.info("ready");
  return {};
};
