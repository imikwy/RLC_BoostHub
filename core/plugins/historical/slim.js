"use strict";

/**
 * Keeps the save of a historical career small. A season has up to 6000 series, most of them open qualifiers in other
 * regions; with every player's line of every game sixteen seasons made a save of 230 MB, written after every day.
 *
 *  - an event that is over keeps its series, places and results. The players' lines per game stay where the game keeps
 *    them too: your region, the international events and your own matches. Everybody's season and career numbers are
 *    in the players themselves and miss nothing.
 *  - the pools of an open qualifier become a few numbers and your own pool
 *  - the made-up places of a qualifier ("slot 2") go once nobody needs them; people with matches or titles stay
 */

const MAX_POSTS = 1500;

const regionOf = (state) => ((state.teams || []).find((t) => t.id === state.userTeamId) || {}).region || state.userRegion;
const world = (e) => !e.region || e.region === "world";

/** a game without its players' lines, as the game keeps other regions' */
const bare = (g) => ({ simulated: true, homeGoals: g.homeGoals, awayGoals: g.awayGoals, overtime: !!g.overtime });

function slimFixture(f) {
  if (f.slim || !f.played) return;
  f.games = (f.games || []).map(bare);
  f.scorerIds = [];
  f.assistIds = [];
  f.slim = 1;
}

/** the pools of an open qualifier in short: how many, who came through, and your pool's matches */
function poolSummary(event, userTeamId) {
  const draws = [event.archivedDraw, ...Object.values(event.archivedExtraDraws || {})].filter(Boolean);
  if (!draws.length) return null;
  const mine = [];
  for (const d of draws) {
    const at = d.entries.findIndex((e) => e.teamId === userTeamId);
    if (at < 0) continue;
    (d.pools || []).forEach((p, i) => {
      for (const m of Object.values(p.matches || {})) if (m[0] === at || m[1] === at) mine.push({ pool: i + 1, stage: m[5], round: m[6], vs: d.entries[m[0] === at ? m[1] : m[0]].name, won: m[2] === at, score: m[0] === at ? [m[3], m[4]] : [m[4], m[3]] });
    });
  }
  const first = draws[0];
  const last = draws[draws.length - 1];
  const through = (last.pools || []).flatMap((p) => p.qualified || []).map((i) => last.entries[i] && last.entries[i].name).filter(Boolean);
  return { field: first.entries.length, pools: (first.pools || []).length, through: through.slice(0, 64), mine };
}

/** events that are over since the last time (the regions are together: regions.js); true when something was done */
function slimEvents(state, titleOf) {
  const over = (state.events || []).filter((e) => e.stage === "done" && !e.slim);
  if (!over.length) return false;
  const region = regionOf(state);
  const away = new Set();
  const strip = new Set();
  for (const e of over) {
    e.slim = 1;
    // a qualifier or a group stage: its winner has won no trophy (every page and plugin counts the kinds "open",
    // "major" and "worlds" as titles)
    if (!titleOf(e)) {
      e.noTitle = 1;
      e.kind = "lcq";
    }
    const s = poolSummary(e, state.userTeamId);
    if (s) e.open = s;
    for (const k of ["archivedDraw", "archivedExtraDraws", "sources", "source"]) delete e[k];
    if (!world(e) && e.region !== region) away.add(e.id);
    else if (e.qualifier) strip.add(e.id);
  }
  const mine = (f) => f.homeId === state.userTeamId || f.awayId === state.userTeamId;
  if (away.size) {
    // another region: the results go into the bracket, as the game keeps them, and the series themselves go
    const byId = new Map();
    state.fixtures = (state.fixtures || []).filter((f) => {
      if (!away.has(f.eventId) || mine(f)) return true;
      byId.set(f.id, f);
      return false;
    });
    for (const e of over) {
      if (!away.has(e.id)) continue;
      for (const slot of e.slots || []) {
        const all = (slot.seriesIds || [slot.fixtureId]).map((id) => byId.get(id)).filter(Boolean);
        if (!all.length || slot.winner == null) continue;
        // sets: the sets won, else the games won
        const won = (f, id) => (f.homeId === id ? f.homeWins > f.awayWins : f.awayWins > f.homeWins);
        const f = all[0];
        const a = all.length > 1 ? all.filter((x) => won(x, slot.winner)).length : f.homeId === slot.winner ? f.homeWins : f.awayWins;
        const b = all.length > 1 ? all.length - a : f.homeId === slot.winner ? f.awayWins : f.homeWins;
        slot.winsW = a;
        slot.winsL = b;
        slot.date = f.date;
        delete slot.fixtureId;
        delete slot.seriesIds;
      }
    }
  }
  for (const f of state.fixtures || []) if (strip.has(f.eventId) && !mine(f)) slimFixture(f);
  return true;
}

/** after a season: nobody's places, clubs only a qualifier knew, old posts */
function slimSeason(state) {
  const h = state.historical;
  const kept = new Set((state.teams || []).flatMap((t) => t.playerIds || []));
  const held = new Set([...(h.userTransfers || []), ...(state.pendingReplies || []).map((r) => r.data && r.data.playerId)]);
  const gone = new Set();
  state.players = (state.players || []).filter((p) => {
    if (p.isUser || kept.has(p.id) || held.has(p.id) || p.teamId >= 0 || !p.retired) return true;
    const nobody = p.archivalSlot || (!((p.career && p.career.games) || (p.season && p.season.games)) && !(p.titles || []).length);
    if (nobody) gone.add(p.id);
    return !nobody;
  });
  if (gone.size) {
    for (const t of h.inactive || []) {
      t.playerIds = (t.playerIds || []).filter((id) => !gone.has(id));
      t.lineup = (t.lineup || []).filter((id) => !gone.has(id));
    }
    h.inactive = (h.inactive || []).filter((t) => t.playerIds.length || !/:archive:/.test(String(t.historyKey)));
  }
  // the season just archived: its list of people without the made-up places
  for (const s of (state.seasonHistory || []).slice(-1)) if (Array.isArray(s.players)) s.players = s.players.filter((p) => !gone.has(p.id) && !(p.retired && p.season && !p.season.games));
  const soc = state.social;
  if (soc && Array.isArray(soc.archive) && soc.archive.length > MAX_POSTS) {
    const mine = (p) => p.authorId === state.userPlayerId || p.teamId === state.userTeamId || p.kind === "me";
    const own = soc.archive.filter(mine).slice(0, MAX_POSTS);
    soc.archive = [...own, ...soc.archive.filter((p) => !mine(p)).slice(0, MAX_POSTS - own.length)];
  }
  return gone.size;
}

module.exports = { slimEvents, slimSeason, poolSummary, slimFixture };
