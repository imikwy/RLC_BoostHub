"use strict";

/**
 * Keeps the save of a historical career small: a season has thousands of series, most of them qualifiers.
 *
 *  - an event that is over keeps its series, places and results. The players' lines per game stay where the game keeps
 *    them too: your region, the international events and your own matches. Everybody's season and career numbers are
 *    in the players themselves and miss nothing.
 *  - a qualifier of another region keeps its final order, the crowded first stage of an Open its number of clubs, who
 *    came through and your matches
 *  - people without a match or title go once their season is over
 */

const { isQualifier } = require("./view");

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

/** the crowded first stage of an event in short: how many, who came through, and your matches */
function openSummary(event, teams, userTeamId) {
  const st = (event.stages || [])[0];
  const field = st && (st.parts || []).length === 1 ? st.parts[0].seeds.length : 0;
  if (!["de", "se"].includes(st && st.t) || field <= 16) return null;
  const name = new Map(teams.map((t) => [t.id, t.name]));
  const mine = (event.slots || []).filter((m) => m.k === st.key && !m.bye && (m.teamA === userTeamId || m.teamB === userTeamId));
  return { field, through: (st.out || []).slice(0, 32).map((id) => name.get(id)).filter(Boolean), mine: mine.map((m) => ({ vs: name.get(m.teamA === userTeamId ? m.teamB : m.teamA) || "?", won: m.winner === userTeamId })) };
}

/** events that are over since the last time (the regions are together: regions.js); true when something was done */
function slimEvents(state) {
  const over = (state.events || []).filter((e) => e.stage === "done" && !e.slim);
  if (!over.length) return false;
  const region = regionOf(state);
  const away = new Set();
  const strip = new Set();
  for (const e of over) {
    e.slim = 1;
    const s = openSummary(e, state.teams || [], state.userTeamId);
    if (s) e.open = s;
    const foreign = !world(e) && e.region !== region;
    const st = (e.stages || [])[0];
    if (foreign) {
      away.add(e.id);
      if (isQualifier(e)) e.slots = [];
      else if (s) e.slots = e.slots.filter((m) => m.k !== st.key);
      e.standings = (e.standings || []).slice(0, 32);
    } else if (isQualifier(e)) strip.add(e.id);
    for (const m of e.slots) for (const k of ["a", "b", "day", "internal", "allGames"]) delete m[k];
    for (const x of e.stages || []) {
      delete x.out;
      if (foreign || x === st) delete x.parts;
    }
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

/** after a season: people who never played, old posts */
function slimSeason(state) {
  const h = state.historical;
  const kept = new Set((state.teams || []).flatMap((t) => t.playerIds || []));
  const held = new Set([...(state.pendingReplies || []).map((r) => r.data && r.data.playerId)]);
  const gone = new Set();
  state.players = (state.players || []).filter((p) => {
    if (p.isUser || kept.has(p.id) || held.has(p.id) || p.teamId >= 0 || !p.retired) return true;
    const nobody = !p.historyKey || (!((p.career && p.career.games) || (p.season && p.season.games)) && !(p.titles || []).length);
    if (nobody) gone.add(p.id);
    return !nobody;
  });
  // (a club without a budget worth keeping comes back from the records: only its id and look stay)
  h.inactive = (h.inactive || []).map((t) => ({ ...t, playerIds: [], lineup: [] }));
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

module.exports = { slimEvents, slimSeason, openSummary, slimFixture };
