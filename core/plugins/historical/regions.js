"use strict";

/**
 * Your region and the others. The season engine works on every region at once; the game (and every page and plugin
 * built on it) knows a career as: state.events = your region's and the international events, state.regionEvents = the
 * other regions', with results only. So between two steps of the season engine a historical career looks exactly like
 * that, and is put together only while the season engine works:
 *
 *   state.regionEvents[region]      the other regions' events
 *   state.historical.fixtures       the series of those that are still being played (gone once the event is over)
 */

const list = (x) => (Array.isArray(x) ? x : []);
const isWorld = (e) => !e.region || e.region === "world";

function userRegion(state) {
  const t = list(state.teams).find((x) => x.id === state.userTeamId);
  return (t && t.region) || state.userRegion;
}

/** everything together: state.events and state.fixtures of all regions, in the season's order */
function join(state) {
  const h = state.historical;
  if (h.joined) return false;
  const away = Object.values(state.regionEvents || {}).flatMap(list);
  if (away.length) state.events = [...list(state.events), ...away].sort((a, b) => (a.index || 0) - (b.index || 0) || a.id - b.id);
  if (list(h.fixtures).length) state.fixtures = [...list(state.fixtures), ...h.fixtures];
  h.fixtures = [];
  state.regionEvents = {};
  h.joined = true;
  return true;
}

function split(state) {
  const h = state.historical;
  const mine = userRegion(state);
  const away = {};
  const foreign = new Set();
  const own = [];
  for (const e of list(state.events)) {
    if (isWorld(e) || e.region === mine) {
      own.push(e);
      continue;
    }
    foreign.add(e.id);
    (away[e.region] = away[e.region] || []).push(e);
  }
  state.events = own;
  state.regionEvents = away;
  if (foreign.size) {
    const kept = [];
    const out = [];
    // (a match of yours stays a match of yours, wherever it is played)
    for (const f of list(state.fixtures)) (foreign.has(f.eventId) && f.homeId !== state.userTeamId && f.awayId !== state.userTeamId ? out : kept).push(f);
    state.fixtures = kept;
    h.fixtures = out;
  } else h.fixtures = [];
  delete h.joined;
}

/** run fn with every region together */
function together(state, fn) {
  if (!join(state)) return fn();
  try {
    return fn();
  } finally {
    split(state);
  }
}

module.exports = { join, split, together, userRegion, isWorld };
