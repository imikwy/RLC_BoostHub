"use strict";

/**
 * Career history: the clubs of a career (player or manager), when and why each one ended,
 * the titles won there and the club's RLCS ranking season by season.
 *
 * Pure functions on the career state and this plugin's small data box, so they can be tested
 * without the game. Nothing here writes to the game's own fields.
 *
 * data (in the save, ctx.store):
 *   seeded      the history was built from the save once (for careers that started before the plugin)
 *   startClubId the first club of the career
 *   clubId      the club seen last (a different club now = a move)
 *   moves       [{ date, left?, season, fromId, from, toId, to, reason, fee? }]
 *               reason: "offer" | "sacked" (manager), "transfer" | "released" (player), "left" (unknown)
 *   seasons     { "<season>": { clubId, club, world, region, points, stats? } }  last seen state of each season
 *   release     { from, on } while a player is a free agent (the contract ran out)
 *   autoName    the save name this plugin gave the save last
 */

const EVENT_KINDS = ["open", "major", "lcq", "worlds"];
const STAT_KEYS = ["games", "wins", "losses", "goals", "assists", "saves", "shots", "mvps"];
const MAX_MOVES = 60;
const MAX_SEASONS = 80;

function defaults() {
  return { seeded: false, startClubId: null, clubId: null, moves: [], seasons: {}, release: null, autoName: null };
}

const isPlayerCareer = (state) => !!state && state.mode === "player";
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** a club by id: the live list first, then the clubs kept in the season history */
function clubOf(state, id) {
  if (id == null) return null;
  const live = (state.teams || []).find((t) => t && t.id === id);
  if (live) return live;
  for (const h of (state.seasonHistory || []).slice().reverse()) {
    const t = (h.teams || []).find((x) => x && x.id === id);
    if (t) return t;
  }
  return null;
}
const clubName = (state, id) => {
  const t = clubOf(state, id);
  return t ? t.name : null;
};
function clubIdByName(state, name) {
  if (!name) return null;
  const t = (state.teams || []).find((x) => x && x.name === name);
  return t ? t.id : null;
}
const userPlayer = (state) => (state.players || []).find((p) => p && p.id === state.userPlayerId) || null;
const regionName = (state, id) => ((state.regions || []).find((r) => r.id === id) || {}).name || (id ? String(id).toUpperCase() : "");

/** world and regional place of a club in a ranking ({ teamId: points }) */
function placeIn(ranking, teams, id) {
  const pts = (x) => num((ranking || {})[x]);
  const clubs = (teams || []).filter((t) => t && !t.national && !t.duelSide);
  const me = clubs.find((t) => t.id === id);
  if (!me || !clubs.some((t) => pts(t.id) > 0)) return { world: null, region: null, points: me ? pts(me.id) : 0 };
  const order = (list) => list.slice().sort((a, b) => pts(b.id) - pts(a.id) || a.id - b.id).map((t) => t.id);
  return {
    world: order(clubs).indexOf(id) + 1,
    region: order(clubs.filter((t) => t.region === me.region)).indexOf(id) + 1,
    points: pts(id),
  };
}

function statsOf(p) {
  if (!p || !p.season) return null;
  const out = {};
  for (const k of STAT_KEYS) out[k] = num(p.season[k]);
  return out;
}

/** the row of the season being played */
function liveSeasonRow(state) {
  const id = state.userTeamId;
  const row = { clubId: id, club: clubName(state, id), ...placeIn(state.ranking, state.teams, id) };
  if (isPlayerCareer(state)) row.stats = statsOf(userPlayer(state));
  return row;
}

// ------------------------------------------------------------------ tracking

/**
 * Bring the data up to date with the career: first run builds the history from the save,
 * then a club that differs from the last one seen is a move. Returns the new move, if any.
 */
function track(state, data) {
  if (!state || !Array.isArray(state.teams)) return null;
  if (!data.seeded) seed(state, data);
  // (a free agent may have no club for a while: that is not a move yet)
  const cur = state.userTeamId != null && state.userTeamId >= 0 && clubOf(state, state.userTeamId) ? state.userTeamId : null;
  if (state.freeAgency && !data.release) data.release = { from: state.freeAgency.from, on: state.freeAgency.on || state.currentDate };
  let move = null;
  if (cur != null && data.clubId != null && cur !== data.clubId) move = recordMove(state, data, { toId: cur, ...guessReason(state, data, cur) });
  if (data.clubId == null) data.clubId = cur;
  if (state.season != null && cur != null) data.seasons[state.season] = liveSeasonRow(state);
  const keys = Object.keys(data.seasons);
  if (keys.length > MAX_SEASONS) for (const k of keys.sort((a, b) => a - b).slice(0, keys.length - MAX_SEASONS)) delete data.seasons[k];
  return move;
}

/**
 * Write down a change of club. `reason` comes from whoever made the move (the club offers plugin),
 * else it is guessed from what the game left behind.
 */
function recordMove(state, data, m) {
  const fromId = m.fromId != null ? m.fromId : data.clubId;
  const toId = m.toId;
  if (toId == null || toId === fromId) return null;
  if (data.clubId === toId) return null; // already written down
  const move = {
    date: m.date || state.currentDate,
    season: m.season != null ? m.season : state.season,
    fromId,
    from: m.from || clubName(state, fromId),
    toId,
    to: m.to || clubName(state, toId),
    reason: m.reason || "left",
  };
  const left = m.left || (move.reason === "released" && data.release ? data.release.on : null);
  if (left && left !== move.date) move.left = left;
  if (m.fee) move.fee = m.fee;
  data.moves.push(move);
  if (data.moves.length > MAX_MOVES) data.moves.splice(0, data.moves.length - MAX_MOVES);
  if (data.startClubId == null) data.startClubId = fromId;
  data.clubId = toId;
  data.release = null;
  return move;
}

function guessReason(state, data, toId) {
  if (isPlayerCareer(state)) {
    const offers = ((state.careerMove && state.careerMove.offers) || []).filter((o) => o && o.status === "done" && o.clubId === toId);
    const offer = offers.sort((a, b) => cmp(b.date || "", a.date || ""))[0];
    if (offer && !data.release) return { reason: "transfer", fee: offer.fee || 0 };
    if (data.release) return { reason: "released" };
    return { reason: "left" };
  }
  // a manager: the old "Club offers" addon kept its own list
  const old = ((state.rlcJobs && state.rlcJobs.history) || []).filter((h) => h && (h.toId === toId || h.to === clubName(state, toId)));
  const last = old[old.length - 1];
  if (last) return { reason: last.sacked ? "sacked" : "offer" };
  return { reason: "left" };
}

/** Build the history of a career that was already running (read only: the save is not changed). */
function seed(state, data) {
  data.seeded = true;
  const cur = state.userTeamId;
  let moves = [];

  // 1) the old "Club offers" addon (manager careers)
  for (const h of (state.rlcJobs && state.rlcJobs.history) || []) {
    if (!h) continue;
    const fromId = h.fromId != null ? h.fromId : clubIdByName(state, h.from);
    const toId = h.toId != null ? h.toId : clubIdByName(state, h.to);
    if (toId == null) continue;
    moves.push({ date: h.date || null, season: h.season || null, fromId, from: h.from, toId, to: h.to, reason: h.sacked ? "sacked" : "offer" });
  }

  // 2) a player: the game's transfer news and the offers it accepted
  if (isPlayerCareer(state)) {
    const me = state.userPlayerId;
    const released = [];
    for (const n of state.news || []) {
      if (!n || n.playerId !== me || !n.data) continue;
      if (n.data.kind === "career-released") released.push({ on: n.date, from: n.teamId });
      if (n.category !== "transfer" || n.data.kind !== "signing" || n.teamId == null) continue;
      moves.push({
        date: n.date,
        fromId: n.fromTeamId != null ? n.fromTeamId : null,
        toId: n.teamId,
        reason: n.fromTeamId != null ? "transfer" : "released",
        fee: n.data.fee || 0,
      });
    }
    for (const o of (state.careerMove && state.careerMove.offers) || []) {
      if (!o || o.status !== "done") continue;
      const day = o.decideOn || o.date;
      if (moves.some((m) => m.toId === o.clubId && Math.abs(dayNo(m.date) - dayNo(day)) <= 7)) continue;
      moves.push({ date: day, fromId: null, toId: o.clubId, reason: "transfer", fee: o.fee || 0 });
    }
    for (const m of moves) {
      if (m.reason !== "released") continue;
      const r = released.filter((x) => x.on && m.date && x.on <= m.date).sort((a, b) => cmp(b.on, a.on))[0];
      if (r) {
        m.left = r.on;
        if (m.fromId == null) m.fromId = r.from;
      }
    }
  }
  moves.sort((a, b) => cmp(a.date || "", b.date || ""));

  // 3) the season history: the club at the end of each season
  const ends = seasonClubs(state);
  const chainAt = (season) => {
    let id = null;
    for (const m of moves) if (m.season != null ? m.season <= season : true) id = m.toId;
    return id;
  };
  for (let i = 1; i < ends.length; i++) {
    const a = ends[i - 1];
    const b = ends[i];
    if (a.clubId == null || b.clubId == null || a.clubId === b.clubId) continue;
    const between = moves.some((m) => m.toId === b.clubId && (!m.date || !a.endDate || m.date >= a.endDate) && (!m.date || !b.endDate || m.date <= b.endDate));
    if (!between && chainAt(b.season) !== b.clubId) moves.push({ date: a.endDate || null, season: a.season, fromId: a.clubId, toId: b.clubId, reason: "left" });
  }
  moves.sort((a, b) => cmp(a.date || "", b.date || ""));

  // link the chain: each move starts where the one before ended
  let at = null;
  if (moves.length && moves[0].fromId == null && ends.length) at = ends[0].clubId !== moves[0].toId ? ends[0].clubId : null;
  for (const m of moves) {
    if (m.fromId == null) m.fromId = at;
    at = m.toId;
  }
  moves = moves.filter((m) => m.fromId !== m.toId);
  if (moves.length && at !== cur && cur != null) {
    // the last link is not on record: at the latest after the last finished season
    const lastEnd = ends.length ? ends[ends.length - 1].endDate : null;
    const lastMove = moves[moves.length - 1].date;
    moves.push({ date: lastEnd && (!lastMove || lastEnd > lastMove) ? lastEnd : null, fromId: at, toId: cur, reason: "left" });
  }

  for (const m of moves) {
    if (m.season == null) m.season = seasonAt(state, m.date);
    if (!m.from) m.from = clubName(state, m.fromId);
    if (!m.to) m.to = clubName(state, m.toId);
  }
  data.moves = moves.slice(-MAX_MOVES);
  data.startClubId = moves.length ? moves[0].fromId : ends.length ? ends[0].clubId : cur;
  if (data.startClubId == null) data.startClubId = cur;
  data.clubId = cur;
}

/** the user's club at the end of every finished season */
function seasonClubs(state) {
  return (state.seasonHistory || [])
    .filter((h) => h && h.season != null)
    .sort((a, b) => a.season - b.season)
    .map((h) => ({ season: h.season, endDate: h.endDate || null, clubId: historyClub(h) }));
}
function historyClub(h) {
  if (h.userTeamId != null && h.userTeamId >= 0) return h.userTeamId;
  const me = (h.players || []).find((p) => p && (p.isUser || p.id === h.userPlayerId));
  return me && me.teamId != null && me.teamId >= 0 ? me.teamId : null;
}
function seasonAt(state, date) {
  if (!date) return state.season;
  for (const h of (state.seasonHistory || []).slice().sort((a, b) => a.season - b.season)) if (h.endDate && date <= h.endDate) return h.season;
  return state.season;
}
function dayNo(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : 0;
}

// ------------------------------------------------------------------ save name

/**
 * The save of a manager is called after their club, unless the player gave it a name of their own.
 * Returns the new name, or null to keep the current one.
 */
function renameTarget(currentName, data, move, startName) {
  if (!move || !move.to || typeof currentName !== "string") return null;
  if (currentName === move.to) return null;
  const known = new Set([data.autoName, startName, move.from]);
  for (const m of data.moves || []) {
    known.add(m.from);
    known.add(m.to);
  }
  known.delete(null);
  known.delete(undefined);
  if (!known.has(currentName)) return null;
  return String(move.to).slice(0, 40);
}

// ------------------------------------------------------------------ summary for the page

/** every finished tournament with standings: past seasons and this one, all regions */
function finishedEvents(state) {
  const out = [];
  const seen = new Set();
  const add = (season, list, regionId) => {
    for (const e of list || []) {
      if (!e || !EVENT_KINDS.includes(e.kind) || !Array.isArray(e.standings) || !e.standings.length) continue;
      if (e.stage && e.stage !== "done") continue;
      const key = `${season}|${e.kind}|${e.name}|${e.startDate}|${e.regionId || regionId || ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ season, name: e.name, kind: e.kind, ...(e.key ? { key: e.key } : {}), endDate: e.endDate || e.startDate || null, standings: e.standings });
    }
  };
  for (const h of state.seasonHistory || []) {
    add(h.season, h.events);
    for (const [r, list] of Object.entries(h.regionEvents || {})) add(h.season, list, r);
  }
  add(state.season, state.events);
  for (const [r, list] of Object.entries(state.regionEvents || {})) add(state.season, list, r);
  return out;
}

/** the tournaments plugin's finished events (its service's finished()) in the shape of finishedEvents */
function tourEvents(list) {
  return (Array.isArray(list) ? list : [])
    .filter((t) => t && Array.isArray(t.placings) && t.placings.length)
    .map((t) => ({ season: t.season, name: t.name, kind: t.tier || "region", endDate: t.endDate || t.startDate || null, standings: t.placings.map((p) => ({ teamId: p.teamId, placement: p.place })) }));
}

/** all seasons: finished ones from the game's history (or what this plugin saw), then the one being played */
function seasonRows(state, data) {
  const rows = new Map();
  for (const [k, row] of Object.entries(data.seasons || {})) {
    const season = Number(k);
    if (season < state.season) rows.set(season, { season, ...row, done: true });
  }
  for (const h of state.seasonHistory || []) {
    if (!h || h.season == null) continue;
    const clubId = historyClub(h);
    const t = (h.teams || []).find((x) => x.id === clubId);
    const row = { season: h.season, clubId, club: t ? t.name : clubName(state, clubId), ...placeIn(h.ranking, h.teams, clubId), done: true, endDate: h.endDate || null };
    if (isPlayerCareer(state)) {
      const me = (h.players || []).find((p) => p && (p.isUser || p.id === h.userPlayerId));
      row.stats = statsOf(me) || (rows.get(h.season) || {}).stats || null;
    }
    rows.set(h.season, row);
  }
  rows.set(state.season, { season: state.season, ...liveSeasonRow(state), done: false });
  return [...rows.values()].sort((a, b) => a.season - b.season);
}

/**
 * Everything the page shows.
 * @param {any} state @param {any} data @param {{ countOpens?: boolean, tours?: any[], typeOf?: (ev: any) => string }} [opts]
 */
function summarize(state, data, opts = {}) {
  const player = isPlayerCareer(state);
  const cur = state.userTeamId;
  const moves = (data.moves || []).slice(); // in the order they happened (a move may have no date)
  const stints = [];
  let s = { clubId: data.startClubId != null ? data.startClubId : moves.length ? moves[0].fromId : cur, start: state.startDate || null, startSeason: 1 };
  for (const m of moves) {
    stints.push({ ...s, end: m.left || m.date || null, endSeason: m.season || null, reason: m.reason, toId: m.toId, to: m.to, fee: m.fee || 0 });
    s = { clubId: m.toId, start: m.date || null, startSeason: m.season || null };
  }
  stints.push({ ...s, clubId: cur, end: null, endSeason: null, reason: state.sacked ? "sacked-now" : "current" });

  // the tournaments plugin's events count too: the RLCS LANs it plays (Kick-Off, Club Championship) like the game's
  // big ones, the circuit's cups, LANs and invitationals and your own tournaments like the Opens
  const kinds = opts.countOpens === false ? ["major", "lcq", "worlds", "rlcs-top"] : [...EVENT_KINDS, "rlcs-top", "rlcs", "intl", "region", "own"];
  const events = finishedEvents(state).concat(tourEvents(opts.tours));
  const seasons = seasonRows(state, data);
  const records = player && state.standing && Array.isArray(state.standing.record) ? state.standing.record : [];

  for (const st of stints) {
    const t = clubOf(state, st.clubId);
    st.name = t ? t.name : clubName(state, st.clubId) || "?";
    st.logo = t && t.logo ? t.logo : null;
    st.colors = t && t.colors ? t.colors : null;
    st.region = t ? t.region || null : null;
    st.regionName = regionName(state, st.region);
    const inside = (d) => !!d && (!st.start || d >= st.start) && (!st.end || d <= st.end);
    const titles = [];
    const best = {};
    for (const e of events) {
      if (!inside(e.endDate)) continue;
      const row = e.standings.find((x) => x && x.teamId === st.clubId);
      if (!row || !row.placement) continue;
      if (row.placement === 1 && kinds.includes(e.kind)) titles.push({ season: e.season, name: e.name, kind: e.kind, ...(e.key && opts.typeOf ? { type: opts.typeOf(e) } : {}), date: e.endDate });
      // (a recorded season: league play, Rival Series and qualifiers each have a line of their own)
      const what = e.key && opts.typeOf ? opts.typeOf(e) : e.kind;
      const b = best[what] || (best[what] = { place: 0, times: 0, played: 0 });
      b.played++;
      if (!b.place || row.placement < b.place) {
        b.place = row.placement;
        b.times = 1;
      } else if (row.placement === b.place) b.times++;
    }
    st.titles = titles.sort((a, b) => cmp(a.date || "", b.date || ""));
    st.best = best;
    const from = st.startSeason || 1;
    const to = st.endSeason || state.season;
    st.seasons = seasons.filter((r) => r.clubId === st.clubId && r.season >= from && r.season <= to);
    if (player) st.record = records.filter((r) => r && r.clubId === st.clubId).map((r) => ({ ...r }));
  }

  const titles = stints.reduce((n, x) => n + x.titles.length, 0);
  return {
    type: player ? "player" : "manager",
    season: state.season,
    startDate: state.startDate || null,
    today: state.currentDate || null,
    clubs: new Set(stints.map((x) => x.clubId)).size,
    titles,
    stints: stints.reverse(),
    seasons: seasons.reverse(),
  };
}

module.exports = { defaults, track, recordMove, seed, summarize, renameTarget, placeIn, finishedEvents, tourEvents, seasonRows, clubName, EVENT_KINDS, STAT_KEYS };
